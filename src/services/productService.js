import { pool, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { getVipaymentGameServices, getVipaymentPrepaidServices } from './vipayment.js';

const VIPAYMENT_UPSERT_BATCH_SIZE = 250;

export async function syncProductsFromVipayment() {
  const [prepaidRes, gameRes] = await Promise.all([
    getVipaymentPrepaidServices(),
    getVipaymentGameServices(),
  ]);
  if (!Array.isArray(prepaidRes?.data) || !Array.isArray(gameRes?.data)) {
    throw new Error('Jawaban katalog VIPayment tidak dikenal');
  }
  const prepaidItems = prepaidRes.data;
  const gameItems = gameRes.data;

  const products = [];
  let hidden = 0;
  for (const item of [...prepaidItems, ...gameItems]) {
    const code = String(item.code || '').trim();
    if (!code) continue;
    const basePrice = Number(item.price?.basic ?? item.price?.premium ?? item.price?.special ?? 0);
    if (!(basePrice > 0)) continue;
    const isGame = Boolean(item.game);
    const brand = String(isGame ? item.game || 'Game Lainnya' : item.brand || 'Lainnya').slice(0, 80);
    const sourceText = `${brand} ${item.name || ''}`;
    let category = isGame ? 'Game' : String(item.category || 'Umum').slice(0, 80);
    if (!isGame) {
      if (/E-?Book/i.test(sourceText)) category = 'E-Book';
      else if (/Aplikasi Premium|Bstation|Alight Motion|Canva|CapCut|Amazon Prime|Netflix|Spotify|YouTube|Prime Video|Disney|ChatGPT|Adobe|Grammarly|Viu|Wetv|Vidio|Viki|Zoom|Duolingo|Loklok|IQIYI|Picsart|HBO|Wink/i.test(sourceText)) category = 'Aplikasi Premium';
      else if (/Google Play|Steam Wallet|Garena.*(Shell|Voucher)|Alfamart|Point Blank|Megaxus|Zepetto|PlayStation|PSN|Razer Gold|Voucher/i.test(sourceText)) category = 'Voucher';
      else if (/Telkomsel|XL\b|Indosat|Axis|Smartfren|By\.?U|Tri\b|Pulsa|Paket Data/i.test(sourceText)) category = 'Pulsa';
      else if (/Go ?Pay|OVO|DANA|Link ?Aja|Shopee ?Pay/i.test(sourceText)) category = 'E-Money';
    }
    if (isGame) {
      if (/Aplikasi Premium|Bstation|Alight Motion|Canva|CapCut|Amazon Prime|Netflix|Spotify|YouTube|Prime Video|Disney|ChatGPT|Adobe|Grammarly|Viu|Wetv|Vidio|Viki|Zoom|Duolingo|Loklok|IQIYI|Picsart|HBO|Wink/i.test(sourceText)) {
         category = 'Aplikasi Premium';
      } else if (/Google Play|Roblox.*Voucher|Voucher|Steam Wallet|Garena.*(Shell|Voucher)|Alfamart|Point Blank|Megaxus|Zepetto|PlayStation|PSN|Razer Gold/i.test(sourceText)) {
         category = 'Voucher';
      } else if (/Telkomsel|XL\b|Indosat|Axis|Smartfren|By\.?U|Pulsa|Paket Data/i.test(sourceText)) {
         category = 'Pulsa';
      }
    }
    const regionMatch = isGame ? brand.match(/\(([^)]+)\)$/) : null;
    const region = regionMatch ? regionMatch[1].trim() : '';
    const productName = isGame && region
      ? `${String(item.name || code).slice(0, 150)} — ${region}`
      : String(item.name || code).slice(0, 180);
    products.push({
      code,
      productName,
      category,
      brand,
      basePrice,
      available: item.status ? item.status === 'available' : true,
      description: `${isGame ? '[vipayment-game] ' : ''}${String(item.description || item.note || '').slice(0, 3980)}`.trim() || null,
    });
  }

  const productsByCode = new Map(products.map((product) => [product.code, product]));
  const uniqueProducts = [...productsByCode.values()];
  const syncedCodes = uniqueProducts.map((product) => product.code);
  await withTransaction(async (client) => {
    for (let offset = 0; offset < uniqueProducts.length; offset += VIPAYMENT_UPSERT_BATCH_SIZE) {
      const batch = uniqueProducts.slice(offset, offset + VIPAYMENT_UPSERT_BATCH_SIZE);
      await client.query(
         `INSERT INTO products (
            buyer_sku_code, product_name, category, brand, product_type,
            seller_name, base_price, markup_price, supplier,
            buyer_product_status, seller_product_status, description, updated_at
          )
          SELECT code, product_name, category, brand, 'prepaid', 'VIPayment',
                 base_price, $8, 'vipayment', available, available, description, NOW()
          FROM unnest(
            $1::text[], $2::text[], $3::text[], $4::text[],
            $5::numeric[], $6::boolean[], $7::text[]
          ) AS item(code, product_name, category, brand, base_price, available, description)
          ON CONFLICT (buyer_sku_code) DO UPDATE SET
            product_name = EXCLUDED.product_name,
            category = EXCLUDED.category,
            brand = EXCLUDED.brand,
            product_type = 'prepaid',
            seller_name = EXCLUDED.seller_name,
            base_price = EXCLUDED.base_price,
            markup_price = EXCLUDED.markup_price,
            supplier = 'vipayment',
            buyer_product_status = EXCLUDED.buyer_product_status,
            seller_product_status = EXCLUDED.seller_product_status,
            description = EXCLUDED.description,
            updated_at = NOW()`,
         [
           batch.map((product) => product.code),
           batch.map((product) => product.productName),
           batch.map((product) => product.category),
           batch.map((product) => product.brand),
           batch.map((product) => product.basePrice),
           batch.map((product) => product.available),
           batch.map((product) => product.description),
           env.defaultMarkupIdr,
         ]
      );
    }
    const unavailable = await client.query(
      `UPDATE products SET seller_product_status = FALSE, updated_at = NOW()
       WHERE supplier = 'vipayment' AND seller_product_status
         AND NOT (buyer_sku_code = ANY($1::text[]))
       RETURNING buyer_sku_code`,
      [syncedCodes]
    );
    hidden = unavailable.rows.length;
  });

  return {
    synced: products.length,
    hidden,
    prepaidCount: prepaidItems.length,
    gameCount: gameItems.length,
  };
}

export async function listActiveProducts({ type, category, search, offset = 0 } = {}) {
  const conditions = ["supplier IN ('vipayment','premiumkita')", "product_type = 'prepaid'", 'shop_active'];
  const params = [];

  if (type && ['prepaid', 'postpaid'].includes(type)) {
    params.push(type);
    conditions.push(`product_type = $${params.length}`);
  }
  if (category) {
    params.push(category);
    conditions.push(`category = $${params.length}`);
  }
  if (search) {
    params.push(`%${search}%`);
    conditions.push(`(product_name ILIKE $${params.length} OR brand ILIKE $${params.length} OR buyer_sku_code ILIKE $${params.length})`);
  }
  params.push(Math.max(0, Math.trunc(Number(offset)) || 0));

  const sql = `
    SELECT buyer_sku_code, product_name, category, brand, product_type,
           sell_price, description,
           buyer_product_status AND seller_product_status AS available
    FROM products
    WHERE ${conditions.join(' AND ')}
    ORDER BY category ASC, brand ASC, sell_price ASC, buyer_sku_code ASC
    LIMIT 250 OFFSET $${params.length}
  `;
  const { rows } = await pool.query(sql, params);
  return rows;
}

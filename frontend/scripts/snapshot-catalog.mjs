import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const api = new URL(process.env.CATALOG_API_URL || 'http://localhost:3000/api/products');
const categories = [
  'Aplikasi Premium', 'E-Book', 'Pulsa', 'Data', 'PLN', 'Game', 'Games', 'Voucher',
  'E-Money', 'Streaming', 'TV', 'Paket SMS & Telpon', 'Masa Aktif',
  'Aktivasi Voucher', 'Aktivasi Perdana', 'Gas',
];
const gameSearches = [
  'Mobile Legends', 'Free Fire', 'PUBG', 'Call of Duty', 'Arena of Valor',
  'Genshin Impact', 'Honor of Kings', 'Valorant', 'Roblox', 'Honkai',
];

async function fetchProducts(filter) {
  const url = new URL(api);
  for (const [key, value] of Object.entries(filter)) url.searchParams.set(key, value);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Gagal membaca katalog ${url}: HTTP ${response.status}`);
  const result = await response.json();
  if (!result.ok || !Array.isArray(result.data)) throw new Error(`Respons katalog tidak valid dari ${url}`);
  return result.data;
}

const initial = await fetchProducts({ type: 'prepaid' });
const catalogParts = await Promise.all([
  ...[...new Set([...categories, ...initial.map(row => row.category)])]
    .map(category => fetchProducts({ type: 'prepaid', category })),
  ...gameSearches.map(search => fetchProducts({ type: 'prepaid', search })),
  fetchProducts({ type: 'postpaid' }),
]);
const rows = new Map([...initial, ...catalogParts.flat()].map(row => [row.buyer_sku_code, {
  buyer_sku_code: row.buyer_sku_code,
  product_name: row.product_name,
  category: row.category,
  brand: row.brand,
  product_type: row.product_type,
  sell_price: row.sell_price,
  description: null,
}]));

if (!rows.size) throw new Error('Katalog lokal kosong; snapshot tidak dibuat.');
const target = resolve(dirname(fileURLToPath(import.meta.url)), '../public/presentation-products.json');
await mkdir(dirname(target), { recursive: true });
await writeFile(target, `${JSON.stringify([...rows.values()])}\n`, 'utf8');
console.log(`Snapshot ${rows.size} produk disimpan ke ${target}`);

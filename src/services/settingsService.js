import { pool } from '../config/db.js';
import { PublicError, isEmail } from '../utils/input.js';
import { env } from '../config/env.js';

async function read(key) {
  const { rows } = await pool.query('SELECT value FROM settings WHERE key = $1', [key]);
  return rows[0]?.value ?? null;
}

/** value null menghapus pengaturan. */
export async function saveSetting(key, value, client = pool) {
  if (value === null) return client.query('DELETE FROM settings WHERE key = $1', [key]);
  return client.query(
    `INSERT INTO settings (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [key, String(value)]
  );
}

/** Nomor WhatsApp toko dalam bentuk 628xx, atau null. */
export const readWhatsapp = () => read('whatsapp');

// Hanya URL publik widget. Jangan simpan skrip, kunci, parameter pengunjung, atau URL bebas.
function tawkUrl(input) {
  if (typeof input !== 'string' || input.length > 256) return null;
  const ids = /^https:\/\/(?:tawk\.to\/chat|embed\.tawk\.to)\/([a-f0-9]{24})\/([a-z0-9_-]{1,64})\/?(?:\?layout=(?:modern|legacy))?$/i.exec(input.trim());
  return ids ? 'https://tawk.to/chat/' + ids[1] + '/' + ids[2] : null;
}

export const canEnableChat = () => env.mode === 'production' && !env.adminOnly;

export async function readChat() {
  const value = await read('tawk_chat');
  const config = value ? JSON.parse(value) : null;
  const link = tawkUrl(config?.link);
  return { link: link || '', enabled: Boolean(link && config.enabled === true) };
}

export async function publicChatLink() {
  if (!canEnableChat()) return null;
  const chat = await readChat();
  return chat.enabled ? chat.link : null;
}

export async function saveChat({ link, enabled }) {
  if (typeof link !== 'string' || typeof enabled !== 'boolean') throw new PublicError('Pengaturan chat tidak lengkap');
  if (!link.trim() && !enabled) return saveSetting('tawk_chat', null);
  const url = tawkUrl(link);
  if (!url) throw new PublicError('Tempel Direct Chat Link dari tawk.to tanpa kode skrip atau parameter tambahan.');
  if (enabled && !canEnableChat()) throw new PublicError('Live chat hanya bisa diaktifkan saat toko dibuka untuk pembeli di mode production.', 409);
  await saveSetting('tawk_chat', JSON.stringify({ link: url, enabled }));
}

/** Margin untuk produk PremiumKita yang baru masuk katalog. */
export const readPremiumMarkup = async () => Number((await read('premium_markup')) ?? env.premiumkita.markupIdr);

/** Kontak yang ditampilkan ke pembeli. */
export async function readSupport() {
  const number = await readWhatsapp();
  if (!number) return null;
  const local = `0${number.slice(2)}`;
  return { label: `WhatsApp ${local.replace(/^(\d{4})(\d{4})(\d+)$/, '$1-$2-$3')}`, href: `https://wa.me/${number}` };
}

// Hanya profil toko yang boleh menjadi tautan eksternal di footer.
const domains = {
  discord: ['discord.gg', 'discord.com'],
  facebook: ['facebook.com', 'fb.com'],
  x: ['x.com', 'twitter.com'],
  tiktok: ['tiktok.com'],
  instagram: ['instagram.com'],
};

export async function readFooter() {
  return JSON.parse(await read('store_footer') || '{}');
}

export async function saveFooter(input) {
  const fields = {};
  for (const key of ['email', ...Object.keys(domains)]) {
    if (!Object.hasOwn(input, key)) continue;
    if (typeof input[key] !== 'string') throw new PublicError('Isian kontak harus berupa teks');
    const text = input[key].trim();
    if (!text) continue;
    if (key === 'email') {
      if (!isEmail(text) || /[?#%&,;<>]/.test(text)) throw new PublicError('Periksa alamat email toko');
      fields.email = text;
      continue;
    }
    const invalid = new PublicError('Gunakan tautan profil https yang sesuai untuk ' + key);
    if (text.length > 500 || /\s/.test(text)) throw invalid;
    let url;
    try { url = new URL(text); } catch { throw invalid; }
    const host = url.hostname.replace(/^www\./, '');
    if (url.protocol !== 'https:' || !domains[key].includes(host) || url.port ||
        url.username || url.password || url.pathname === '/') throw invalid;
    fields[key] = url.href;
  }
  await saveSetting('store_footer', Object.keys(fields).length ? JSON.stringify(fields) : null);
}

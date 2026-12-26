// Alamat pengunjung, dan batas jumlah permintaan per alamat. Catatannya hilang saat server dijalankan ulang.
import { isIPv6 } from 'node:net';
import { env } from '../config/env.js';

const MAX_ADDRESSES = 10_000;

/** Satu pelanggan IPv6 memegang satu blok /64, jadi seluruh blok itu dihitung sebagai satu alamat. */
function network(address) {
  const plain = address.replace(/^::ffff:(?=\d+\.)/i, '').split('%')[0];
  if (!isIPv6(plain)) return plain;
  const [left, right] = plain.split('::').map((part) => part.split(':').filter(Boolean));
  const full = right ? [...left, ...Array(8 - left.length - right.length).fill('0'), ...right] : left;
  return full.slice(0, 4).map((part) => parseInt(part, 16).toString(16)).join(':');
}

/**
 * Server ini sendiri hanya melayani http. Bila alamat toko memakai https, pasti ada proxy di depannya.
 * Tiap proxy menambah satu entri di akhir X-Forwarded-For, jadi entri ke-PROXY_HOPS dari belakang tidak bisa dipalsukan.
 */
export function clientAddress(c) {
  const direct = c.env?.incoming?.socket?.remoteAddress ?? 'lokal';
  if (!env.appBaseUrl.startsWith('https://')) return network(direct);
  const hops = (c.req.header('x-forwarded-for') ?? '').split(',').map((part) => part.trim()).filter(Boolean);
  return network(hops.at(-env.proxyHops) ?? hops[0] ?? direct);
}

/** Penghitung per alamat dalam jangka waktu tetap. */
export function counter(max, minutes) {
  const entries = new Map();
  const drop = (now) => {
    // Semua entri berumur sama, jadi yang paling lama selalu di depan
    for (const [key, { until }] of entries) {
      if (until > now && entries.size < MAX_ADDRESSES) break;
      entries.delete(key);
    }
  };
  return {
    /** Menit yang harus ditunggu, atau 0 bila belum mencapai batas. */
    wait(key) {
      const entry = entries.get(key);
      const left = entry ? entry.until - Date.now() : 0;
      return left > 0 && entry.count >= max ? Math.ceil(left / 60_000) : 0;
    },
    add(key) {
      const now = Date.now();
      drop(now);
      const entry = entries.get(key) ?? { count: 0, until: now + minutes * 60_000 };
      entries.set(key, { ...entry, count: entry.count + 1 });
    },
    clear: (key) => entries.delete(key),
  };
}

/** Pelanggan seluler sering berbagi satu alamat, jadi batasnya jangan terlalu kecil. */
export function limitVisits(max, minutes) {
  const visits = counter(max, minutes);
  return async (c, next) => {
    const address = clientAddress(c);
    const wait = visits.wait(address);
    if (wait) return c.json({ ok: false, error: `Terlalu banyak permintaan. Coba lagi ${wait} menit lagi` }, 429);
    visits.add(address);
    return next();
  };
}

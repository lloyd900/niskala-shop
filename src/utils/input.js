/** Penolakan yang pesannya aman ditampilkan. Galat lain hanya dicatat di server, supaya isinya tidak bocor ke pengunjung. */
export class PublicError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** Isi permintaan selalu objek JSON. */
export async function readBody(c) {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new PublicError('Isian tidak terbaca');
  return body;
}

/** Panjangnya dibatasi dulu, karena pola ini sangat lambat untuk teks yang panjang dan server hanya punya satu antrean. */
export const isEmail = (value, max = 254) => value.length <= max && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

/** Catatan admin atas satu keputusan. */
export function readNote(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length < 3 || text.length > 300) throw new PublicError('Isi catatan, 3 sampai 300 huruf');
  return text;
}

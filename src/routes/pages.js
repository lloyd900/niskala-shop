import { readFile } from 'node:fs/promises';
import { Hono } from 'hono';

// Hasil build frontend/. Berkas lain di public/ adalah antarmuka lama dan tidak disajikan.
const PAGE = new URL('../../public/desain/index.html', import.meta.url);

export const pagesRoute = new Hono();

pagesRoute.get('/', async (c) => c.html(await readFile(PAGE, 'utf8')));

// Tautan dari antarmuka lama tetap sampai ke halaman yang benar
pagesRoute.get('/invoice.html', (c) => {
  const ref = c.req.query('ref');
  return c.redirect(ref ? `/#invoice/${encodeURIComponent(ref)}` : '/#transaksi');
});
for (const old of ['/index.html', '/desain', '/desain/*']) pagesRoute.get(old, (c) => c.redirect('/'));

import { readFile } from 'node:fs/promises';
import { Hono } from 'hono';

// Hasil build frontend/. Berkas lain di public/ adalah antarmuka lama dan tidak disajikan.
const PAGE = new URL('../../public/desain/index.html', import.meta.url);

export const pagesRoute = new Hono();

pagesRoute.get('/', async (c) => c.html(await readFile(PAGE, 'utf8')));

const logoTypes = {webp:'image/webp',png:'image/png',jpg:'image/jpeg',svg:'image/svg+xml'};
pagesRoute.get('/logos/:file', async c => {
  const file = c.req.param('file');
  const match = /^[A-Za-z0-9_-]+\.(png|jpg|webp|svg)$/.exec(file);
  if (!match) return c.notFound();
  try {
    const bytes = await readFile(new URL('logos/'+file, PAGE));
    return c.body(bytes,200,{'Content-Type':logoTypes[match[1]],'Cache-Control':'public, max-age=31536000, immutable'});
  } catch (error) {
    if (error.code==='ENOENT') return c.notFound();
    throw error;
  }
});

// Tautan dari antarmuka lama tetap sampai ke halaman yang benar
pagesRoute.get('/invoice.html', (c) => {
  const ref = c.req.query('ref');
  return c.redirect(ref ? `/#invoice/${encodeURIComponent(ref)}` : '/#transaksi');
});
for (const old of ['/index.html', '/desain', '/desain/*']) pagesRoute.get(old, (c) => c.redirect('/'));

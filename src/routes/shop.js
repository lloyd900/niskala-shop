import { Hono } from 'hono';
import { publicChatLink, readFooter, readSupport } from '../services/settingsService.js';

export const shopRoute = new Hono();

// Informasi toko yang boleh dilihat semua orang
shopRoute.get('/', async (c) => {
  c.header('Cache-Control', 'no-store');
  const [support, footer, chat_url] = await Promise.all([readSupport(), readFooter(), publicChatLink()]);
  return c.json({ ok: true, data: { support, footer, chat_url } });
});

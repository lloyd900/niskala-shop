import 'dotenv/config';
import { randomBytes } from 'node:crypto';

const mode = (process.env.APP_MODE || 'development').toLowerCase();

const defaultMarkupIdr = Number(process.env.DEFAULT_MARKUP_IDR || 1500);
const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;

export const env = {
  port: Number(process.env.PORT || 3000),
  appBaseUrl: (process.env.APP_BASE_URL || (vercelHost ? `https://${vercelHost}` : 'http://localhost:3000')).replace(/\/+$/, ''),
  // Jumlah proxy di depan server, misalnya 2 bila memakai Cloudflare dan proxy hosting
  proxyHops: Math.max(1, Number(process.env.PROXY_HOPS) || 1),
  adminApiToken: process.env.ADMIN_API_TOKEN || '',
  adminSessionSecret: process.env.ADMIN_SESSION_SECRET?.trim() || (mode === 'production' ? '' : randomBytes(32).toString('hex')),
  customerSessionSecret: process.env.CUSTOMER_SESSION_SECRET?.trim() || (mode === 'production' ? '' : randomBytes(32).toString('hex')),
  bootstrapOnly: mode === 'production',
  adminOnly: process.env.ADMIN_ONLY_MODE === 'true',
  earlyAccess: process.env.EARLY_ACCESS_MODE === 'true',
  databaseUrl: process.env.DATABASE_URL_POOLED || process.env.DATABASE_URL || '',
  defaultMarkupIdr,
  minMarginIdr: Number(process.env.MIN_MARGIN_IDR || 500),
  meldapay: {
    apiKey: (process.env.MELDAPAY_API_KEY || '').trim(),
    webhookSecret: (process.env.MELDAPAY_WEBHOOK_SECRET || '').trim(),
    // Jarak antar permintaan. Batas MeldaPay 2 permintaan per detik
    gapMs: 600,
  },
  premiumkita: {
    idUser: process.env.PREMIUMKITA_ID_USER || '',
    keyUser: process.env.PREMIUMKITA_KEY_USER || '',
    markupIdr: Number(process.env.PREMIUMKITA_MARKUP_IDR || defaultMarkupIdr),
  },
  mode,
  vipayment: {
    baseUrl: 'https://vip-reseller.co.id/api',
    apiId: (process.env.VIPAYMENT_API_ID || '').trim(),
    apiKey: (process.env.VIPAYMENT_API_KEY || '').trim(),
    callbackUrl: (process.env.VIPAYMENT_CALLBACK_URL || '').trim(),
  },
};

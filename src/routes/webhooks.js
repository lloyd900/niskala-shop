import { Hono } from 'hono';
import { pool } from '../config/db.js';
import { verifyMeldaSignature } from '../services/meldapay.js';
import { applyVipaymentWebhook } from '../services/orderService.js';
import { verifyVipaymentWebhookSignature } from '../services/vipayment.js';
import { applyPaymentResult } from '../services/paymentService.js';

export const webhooksRoute = new Hono();

webhooksRoute.post('/vipayment', async (c) => {
  const rawBody = await c.req.text();
  if (!verifyVipaymentWebhookSignature(rawBody, c.req.header('x-client-signature') || '')) {
    return c.json({ ok: false, error: 'Invalid X-Client-Signature' }, 401);
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return c.json({ ok: false, error: 'Invalid JSON payload' }, 400);
  }

  const data = event?.data && typeof event.data === 'object' && !Array.isArray(event.data)
    ? event.data
    : event;
  const trxId = String(data?.trxid || '').slice(0, 80) || null;
  await pool.query(
    `INSERT INTO webhook_logs (source, event_name, signature_valid, ref_id, payload)
     VALUES ('vipayment', $1, TRUE, $2, $3)`,
    [String(data?.status || '').slice(0, 60) || null, trxId, JSON.stringify(event)]
  );

  const updated = await applyVipaymentWebhook(event);
  return c.json({ ok: true, processed: Boolean(updated) });
});

// MeldaPay bisa mengirim kabar yang sama lebih dari sekali. Bila gagal disimpan, jawaban 500 membuatnya dikirim ulang.
webhooksRoute.post('/meldapay', async (c) => {
  const rawBody = await c.req.text();
  if (!verifyMeldaSignature(rawBody, c.req.header('x-signature'))) {
    return c.json({ ok: false, error: 'Signature tidak valid' }, 401);
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return c.json({ ok: false, error: 'Invalid JSON payload' }, 400);
  }
  // Kabar penarikan saldo memuat nomor rekening pemilik toko, dan tidak dipakai di sini
  if (event?.event !== 'deposit.paid' || !event.data) return c.json({ ok: true, processed: false });

  await pool.query(
    `INSERT INTO webhook_logs (source, event_name, signature_valid, ref_id, payload)
     VALUES ('meldapay', 'deposit.paid', TRUE, $1, $2)`,
    [String(event.data.invoice_id || '').slice(0, 80) || null, JSON.stringify(event)]
  );
  const payment = await applyPaymentResult(event.data);
  return c.json({ ok: true, processed: Boolean(payment) });
});

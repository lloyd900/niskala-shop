import { env } from '../config/env.js';
import { md5, safeEqual } from '../utils/crypto.js';

const TIMEOUT_MS = 45_000;

function assertCredentials() {
  if (!env.vipayment.apiId || !env.vipayment.apiKey) {
    throw new Error('Kredensial VIPayment (VIPAYMENT_API_ID / VIPAYMENT_API_KEY) belum diatur');
  }
}

function sign() {
  const { apiId, apiKey } = env.vipayment;
  return md5(apiId + apiKey);
}

async function post(path, payload) {
  assertCredentials();
  const response = await fetch(`${env.vipayment.baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(payload),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`VIPayment HTTP ${response.status}: ${JSON.stringify(data)}`);
  }
  return data;
}

export async function cekSaldoVipayment() {
  return post('/profile', {
    key: env.vipayment.apiKey,
    sign: sign(),
  });
}

export async function getVipaymentPrepaidServices() {
  return post('/prepaid', {
    key: env.vipayment.apiKey,
    sign: sign(),
    type: 'services',
  });
}

export async function getVipaymentGameServices() {
  return post('/game-feature', {
    key: env.vipayment.apiKey,
    sign: sign(),
    type: 'services',
  });
}

export async function topupVipayment({ serviceCode, customerNo, zone = '' }) {
  const payload = {
    key: env.vipayment.apiKey,
    sign: sign(),
    type: 'order',
    service: serviceCode,
    data_no: customerNo,
  };
  if (zone) payload.data_zone = zone;
  return post('/prepaid', payload);
}

export async function topupVipaymentGame({ serviceCode, customerNo, zone = '', additionalData = '' }) {
  const payload = {
    key: env.vipayment.apiKey,
    sign: sign(),
    type: 'order',
    service: serviceCode,
    data_no: customerNo,
  };
  if (zone) payload.data_zone = zone;
  if (additionalData) payload.post_additional_data = additionalData;
  return post('/game-feature', payload);
}

export async function statusVipayment({ trxId, category = 'prepaid' }) {
  return post(category === 'game' ? '/game-feature' : '/prepaid', {
    key: env.vipayment.apiKey,
    sign: sign(),
    type: 'status',
    trxid: trxId,
  });
}

export function verifyVipaymentWebhookSignature(rawBody, signatureHeader) {
  if (!env.vipayment.apiId || !env.vipayment.apiKey || !signatureHeader) return false;
  const expected = sign();
  return safeEqual(expected, String(signatureHeader).trim());
}

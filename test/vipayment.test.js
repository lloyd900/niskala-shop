import test from 'node:test';
import assert from 'node:assert/strict';
import { md5 } from '../src/utils/crypto.js';

process.env.VIPAYMENT_API_ID = 'vip-uji';
process.env.VIPAYMENT_API_KEY = 'kunci-vip-uji';

const service = await import('../src/services/vipayment.js');

test('VIPayment memakai sign md5(API ID + API KEY)', async () => {
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(url, 'https://vip-reseller.co.id/api/prepaid');
      const body = Object.fromEntries(new URLSearchParams(options.body));
      assert.equal(body.key, 'kunci-vip-uji');
      assert.equal(body.sign, md5('vip-ujikunci-vip-uji'));
      assert.equal(body.type, 'order');
      assert.equal(body.service, 'XLDHR3');
      assert.equal(body.data_no, '087800001233');
      return Response.json({
        result: true,
        data: { trxid: 'VPTEST123', status: 'waiting', price: 48225 },
        message: 'Pesanan berhasil',
      });
    };

    const reply = await service.topupVipayment({
      serviceCode: 'XLDHR3',
      customerNo: '087800001233',
    });
    assert.equal(reply.result, true);
    assert.equal(reply.data.trxid, 'VPTEST123');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('VIPayment memverifikasi X-Client-Signature dengan timing-safe', () => {
  const expected = md5('vip-uji' + 'kunci-vip-uji');
  assert.equal(service.verifyVipaymentWebhookSignature('{}', expected), true);
  assert.equal(service.verifyVipaymentWebhookSignature('{}', 'sign-salah'), false);
});

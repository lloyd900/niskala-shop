import { test } from 'node:test';
import assert from 'node:assert/strict';
import { app, env, query } from './support/shop.js';

async function send(path,body,cookie='') {
  const response = await app.request('/api/'+path,{headers:{cookie},...(body && {method:'POST',body:JSON.stringify(body)})},{incoming:{socket:{remoteAddress:body?.email||'127.0.0.1'}}});
  const result = await response.json();
  return { ...result,status:response.status,cookie:response.headers.get('set-cookie')?.split(';')[0] };
}
const auth = {email:'owner@example.test',password:'NiskalaTest123!',bootstrap:true,create:true,token:env.adminApiToken};
async function enroll(input) {
  const first = await send('team/login',input);
  assert.equal(first.status,200,first.error);
  assert.ok(first.cookie);
  return first;
}

test('Owner password menutup token lama dan sesi lama dicabut',async()=>{
  const {cookie} = await enroll(auth);
  const plain = {email:auth.email,password:auth.password};
  assert.equal((await send('team/login',auth)).status,401);
  assert.equal((await send('admin/login',{token:env.adminApiToken})).status,403);
  assert.equal((await send('admin/dashboard',null,cookie)).status,200);
  const relogin = await enroll(plain);
  assert.equal((await send('team/overview',null,cookie)).status,401);
  assert.equal((await send('team/logout',{},relogin.cookie)).status,200);
  assert.equal((await send('admin/dashboard',null,relogin.cookie)).status,401);
});

test('Owner mengatur peran, CS hanya mencari invoice persis, Finance menyetujui sekali dan sesi bisa dicabut',async()=>{
  const owner = (await enroll(auth)).cookie;
  const staff = async role => {
    const input = {name:'Staf',email:role+'@example.test',password:auth.password};
    const member = await send('account/register',input);
    const id = member.data.id;
    const change = {id,role,version:0,action:'assign'};
    assert.equal((await send('team/users',{...change,role:'owner'},owner)).status,400);
    const invite = await send('team/users',change,owner);
    assert.equal(invite.status,200,invite.error);
    assert.equal((await send('team/users',change,owner)).status,409);
    assert.equal((await send('team/login',input)).status,401);
    const {cookie} = await enroll({...input,invite:invite.data.invite});
    assert.equal((await send('team/users',null,cookie)).status,403);
    assert.equal((await send('admin/dashboard',null,cookie)).status,401);
    return {cookie,id};
  };
  const cs = await staff('mod');
  const finance = await staff('finance');
  const admin = await staff('admin');
  const dev = await staff('developer');
  assert.equal((await send('team/settings',{action:'pause',value:true},dev.cookie)).status,403);
  assert.equal((await send('team/settings',{action:'request',note:'Periksa layanan'},dev.cookie)).status,200);
  assert.equal((await send('team/settings',{action:'pause',value:true},owner)).status,200);
  const purchase={buyer_sku_code:'tsel20',customer_no:'08123456789'};
  assert.equal((await send('orders/prepaid',purchase)).status,503);
  assert.equal((await send('team/settings',{action:'pause',value:false},owner)).status,200);
  const adjustment={customer:'1',delta:1000,note:'Koreksi uji'};
  const review={id:1,decision:'approved'};
  assert.equal((await send('team/adjustments',adjustment,admin.cookie)).status,403);
  assert.equal((await send('team/adjustments',adjustment,finance.cookie)).status,200);
  assert.equal((await send('team/adjustments/review',review,finance.cookie)).status,403);
  assert.equal((await send('team/adjustments/review',review,owner)).status,200);
  assert.equal((await send('team/adjustments/review',review,owner)).status,409);
  assert.equal((await query('SELECT balance::int AS value FROM wallets WHERE user_id=1')).rows[0].value,251000);
  assert.equal((await query('SELECT * FROM wallet_mutations WHERE user_id=1')).rows.length,1);
  const reseller={name:'Partner',email:'reseller@example.test',password:auth.password};
  const buyer=await send('account/register',reseller);
  assert.equal((await send('team/users',{id:buyer.data.id,role:'reseller',version:0,action:'assign'},owner)).status,200);
  assert.equal((await send('team/settings',{action:'discount',value:900},owner)).status,200);
  const partner=await send('account/login',reseller);
  const prices=await send('products',null,partner.cookie);
  const product=prices.data.find(p=>p.buyer_sku_code==='tsel20');
  assert.equal(Number(product.sell_price),20500);
  assert.ok(!('base_price' in product));
  assert.equal(Number((await send('orders/prepaid',purchase,partner.cookie)).data.sell_price),20500);
  assert.equal((await send('admin/products',null,admin.cookie)).status,200);
  assert.equal((await send('admin/products',null,cs.cookie)).status,401);
  assert.equal((await send('admin/orders',null,dev.cookie)).status,401);
  assert.equal((await send('admin/products',null,finance.cookie)).status,401);
  await query(`INSERT INTO transactions(ref_id,buyer_sku_code,product_type,customer_no,base_price,sell_price,payment_method,status,paid_at,payment_ref,supplier)
    VALUES ('ABC-001','tsel20','prepaid','08123456789',20000,21000,'direct','success',NOW(),'pay-test','vipayment')`);
  assert.equal((await send('admin/orders?search=ABC',null,cs.cookie)).data.total,0);
  const order = (await send('admin/orders?search=ABC-001',null,cs.cookie)).data.items[0];
  assert.equal(order.customer_no,'***789');
  assert.equal(order.payment_ref,null);
  const body = {ref_id:'ABC-001',amount:21000,note:'Uji pengajuan'};
  assert.equal((await send('team/requests',body,cs.cookie)).status,200);
  assert.equal((await send('admin/refunds',body,owner)).status,403);
  const decision = {id:1,decision:'approved'};
  assert.equal((await send('team/review',decision,cs.cookie)).status,403);
  assert.equal((await send('team/review',{...decision,decision:'rejected'},finance.cookie)).status,200);
  assert.equal((await send('team/requests',body,finance.cookie)).status,200);
  decision.id=2;
  assert.equal((await send('team/review',decision,finance.cookie)).status,409);
  assert.equal((await send('team/review',decision,owner)).status,200);
  assert.equal((await send('team/review',decision,owner)).status,409);
  assert.equal((await send('team/users',{id:cs.id,role:'user',version:2,action:'assign'},owner)).status,200);
  assert.equal((await send('team/overview',null,cs.cookie)).status,401);
  const dashboard = await send('team/overview',null,owner);
  assert.equal(dashboard.status,200,dashboard.error);
  assert.ok(dashboard.data.events.some(e=>e.action==='Setujui refund'));
  assert.ok(!JSON.stringify(dashboard.data).includes('08123456789'));
});

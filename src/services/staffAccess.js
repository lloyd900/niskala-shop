import { teamActor } from '../utils/teamSession.js';

const grants = new Map([
  ['admin',new Set(['GET /api/admin/products','POST /api/admin/products','GET /api/admin/orders'])],
  ['mod',new Set(['GET /api/admin/orders'])],
  ['finance',new Set(['GET /api/admin/orders'])],
]);

export async function staffAccess(c) {
  const actor = await teamActor(c);
  return grants.get(actor?.role)?.has(c.req.method+' '+c.req.path) === true;
}

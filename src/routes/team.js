import { Hono } from 'hono';
import { env } from '../config/env.js';
import { PublicError, readBody } from '../utils/input.js';
import { tryAdminToken } from '../utils/adminSession.js';
import { limitVisits, sharedLimit } from '../utils/visitor.js';
import { audit, endTeam, ownerExists, teamActor, teamCookie } from '../utils/teamSession.js';
import { authenticate, directory, assign, changeTeamPassword } from '../services/teamService.js';
import { configure, proposeAdjustment, reviewAdjustment } from '../services/teamControls.js';
import { decide, requestRefund, overview } from '../services/teamOperations.js';

export const teamRoute = new Hono();
const ok = (c,data={}) => c.json({ok:true,data});

teamRoute.get('/status',async c => {
  const setup = !await ownerExists();
  return ok(c,{setup,legacy:setup && !env.bootstrapOnly});
});
teamRoute.post('/login',limitVisits(15,15),async c => {
  const input = await readBody(c);
  await sharedLimit('team-account',String(input.email).trim().toLowerCase(),10,15);
  const bootstrap = input.bootstrap === true;
  if (bootstrap && (await ownerExists() || !tryAdminToken(c,input.token).ok)) throw new PublicError('Aktivasi Owner ditolak.',401);
  const result = await authenticate(input,bootstrap);
  if (!result.token) return ok(c,result);
  teamCookie(c,result.token);
  return ok(c,{});
});

teamRoute.use('*',async(c,next)=>{
  const actor = await teamActor(c);
  if (!actor) throw new PublicError('Masuk dengan akun tim',401);
  return next();
});
teamRoute.get('/overview',async c => ok(c,await overview(c.get('actor'))));
teamRoute.post('/password',limitVisits(8,15),async c => {
  await changeTeamPassword(c.get('actor'),await readBody(c));
  teamCookie(c,null);
  return ok(c);
});
teamRoute.post('/logout',async c => {
  const actor = c.get('actor');
  await endTeam(c,actor);
  await audit(actor,'Keluar');
  return ok(c);
});
teamRoute.post('/settings',limitVisits(20,15),async c=>{
  await configure(c.get('actor'),await readBody(c));
  return ok(c);
});
teamRoute.post('/adjustments',limitVisits(20,15),async c=>{
  await proposeAdjustment(c.get('actor'),await readBody(c));
  return ok(c);
});
teamRoute.post('/adjustments/review',limitVisits(20,15),async c=>{
  await reviewAdjustment(c.get('actor'),await readBody(c));
  return ok(c);
});
teamRoute.post('/requests',limitVisits(30,15),async c => {
  const actor = c.get('actor');
  if (!['finance','admin','mod','owner'].includes(actor.role)) throw new PublicError('Akses ditolak',403);
  await requestRefund(actor,await readBody(c));
  return ok(c);
});
teamRoute.post('/review',async c => {
  const actor = c.get('actor');
  if (!['finance','owner'].includes(actor.role)) throw new PublicError('Akses ditolak',403);
  await decide(actor,await readBody(c));
  return ok(c);
});
teamRoute.use('*',async(c,next)=>{
  if (c.get('actor').role!=='owner') throw new PublicError('Khusus Owner',403);
  return next();
});
teamRoute.get('/users',async c => ok(c,await directory(c.req.query())));
teamRoute.post('/users',limitVisits(30,15),async c => ok(c,await assign(c.get('actor'),await readBody(c))));

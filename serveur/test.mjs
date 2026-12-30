// Test du serveur, avec un faux Stripe et un faux Resend. Usage : node serveur/test.mjs (wrangler doit être installé, voir WRANGLER)
import { spawn, execFileSync } from 'node:child_process';
import http from 'node:http';
import { createHmac } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const W = process.env.WRANGLER || 'wrangler', ICI = fileURLToPath(new URL('.', import.meta.url)), ETAT = mkdtempSync(tmpdir() + '/trace-');
const CFG = ['-c', ICI + 'wrangler.test.jsonc'], base = ['--persist-to', ETAT];
execFileSync(W, ['d1', 'execute', 'trace-sticker-test', '--local', ...base, ...CFG, '--file', ICI + 'schema.sql'], { stdio: 'pipe' });
const sql = q => JSON.parse(execFileSync(W, ['d1', 'execute', 'trace-sticker-test', '--local', '--json', ...base, ...CFG, '--command', q], { stdio: 'pipe' }).toString())[0].results;

const S = {}, mails = []; let creees = 0;
const faux = http.createServer((q, r) => { let b = ''; q.on('data', x => b += x).on('end', () => {
  r.setHeader('Content-Type', 'application/json');
  if (q.url === '/emails') { mails.push(JSON.parse(b)); return r.end('{}') }
  if (q.method === 'POST') { const f = Object.fromEntries(new URLSearchParams(b)), id = 'cs_test_' + ++creees;
    S[id] = { id, f, metadata: { compte: f['metadata[compte]'] }, amount_total: +f['line_items[0][price_data][unit_amount]'], currency: f['line_items[0][price_data][currency]'], payment_status: 'unpaid', payment_intent: 'pi_' + creees, url: 'https://checkout.test/' + id };
    return r.end(JSON.stringify(S[id])) }
  const s = S[q.url.split('/').pop()]; r.statusCode = s ? 200 : 404; r.end(JSON.stringify(s || { error: {} })) }) }).listen(8899);

const procs = [];
async function serveur(port, vars) {
  const p = spawn(W, ['dev', ...CFG, ...base, '--port', port, '--inspector-port', port + 1000, ...Object.entries({ POIVRE: 'poivre', ...vars }).flatMap(([k, v]) => ['--var', `${k}:${v}`])], { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let log = ''; p.stdout.on('data', d => log += d); p.stderr.on('data', d => log += d); procs.push(p);
  for (let i = 0; i < 80; i++) { try { await fetch(`http://localhost:${port}/compte`); break } catch { if (i === 79) throw new Error(log); await new Promise(r => setTimeout(r, 500)) } }
  const o = `http://localhost:${port}`;
  return () => { let c = ''; const pots = {}; const f = async (nom, d, h = {}) => {
    const r = await fetch(`${o}/api/${nom}`, { method: 'POST', headers: { Origin: o, 'Content-Type': 'application/json', Cookie: c, ...h }, body: JSON.stringify(d || {}) });
    const k = r.headers.get('set-cookie'); if (k) { const [n, v] = k.split(';')[0].split('='); pots[n] = v; c = Object.entries(pots).map(x => x.join('=')).join('; ') } return { s: r.status, k, ...(await r.json()) } };
    f.page = async p => (await fetch(o + p, { headers: { Cookie: c }, redirect: 'manual' })); f.o = o; return f };
}
const K = 'k'.repeat(43), K2 = 'z'.repeat(43), AN = 365 * 86400, t0 = () => Date.now() / 1000;
const presque = (a, b) => assert(Math.abs(a - b) < 2 * 86400 + 60, `${a} ≠ ${b}`);
let n = 0; const ok = m => console.log(`ok ${++n} ${m}`);
try {
  const [sim, str, reel, relle2] = await Promise.all([serveur(8801, {}), serveur(8802, { STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec', STRIPE_API: 'http://localhost:8899', RESEND_API_KEY: 're', RESEND_API: 'http://localhost:8899' }), serveur(8803, { STRIPE_SECRET_KEY: 'sk_live_x', STRIPE_API: 'http://localhost:8899' }), serveur(8804, { MODE_TEST: 'non', GRATUITS: '0' })]);

  const a = sim();
  assert.equal((await a('moi')).compte, null);
  assert.equal((await a('inscription', { email: 'pas-un-email', cle: K })).s, 400);
  assert.equal((await a('inscription', { email: 'a@ex.fr', cle: 'court' })).s, 400);
  let r = await a('inscription', { email: ' A@Ex.fr ', cle: K }); assert.equal(r.s, 200); assert.equal(r.compte.email, 'a@ex.fr'); assert.equal(r.compte.actif, false);
  assert.match(r.k, /HttpOnly; Secure; SameSite=Lax/);
  assert.equal((await sim()('inscription', { email: 'a@ex.fr', cle: K2 })).s, 409); ok('inscription, doublon refusé');
  const b = sim(); assert.equal((await b('connexion', { email: 'a@ex.fr', cle: K2 })).s, 401); assert.equal((await b('connexion', { email: 'inconnu@ex.fr', cle: K })).s, 401);
  assert.equal((await b('connexion', { email: 'A@ex.fr', cle: K })).s, 200); ok('connexion');
  assert.equal((await a('moi', {}, { Origin: 'https://mechant.fr' })).s, 403); assert.equal((await a('constructor')).s, 404); ok('origine et route');
  assert(!JSON.stringify(sql('SELECT * FROM comptes')).includes(K)); assert.equal(sql('SELECT * FROM sessions').length, 2); ok('clé absente de la base');

  assert.match(await (await a.page('/')).text(), /ACCES=\{"actif":false,"reste":2,"gratuits":2,"ancien":false\}/);
  for (const p of ['/index.html', '/index', '/%69ndex.html', '//', '/index.html/']) { const q = await a.page(p); if (q.status === 200) assert.match(await q.text(), /"actif":false/, p) }
  assert.equal((await a.page('/serveur/worker.js')).status, 404); assert.equal((await a.page('/icon-192.png')).status, 200); ok('éditeur contrôlé, code du serveur non servi');
  assert.equal((await a('payer', {})).s, 400); assert.equal((await sim()('payer', { accord: true })).s, 401);
  assert.equal((await a('payer', { accord: true })).url, '/compte?simulation=1');
  r = await a('simuler', { action: 'payer' }); assert(r.compte.actif); presque(r.compte.fin, t0() + AN);
  assert.match(await (await a.page('/')).text(), /"actif":true/);
  r = await a('simuler', { action: 'payer' }); presque(r.compte.fin, t0() + 2 * AN); ok('paiement simulé, un an, puis prolongation');
  r = await a('simuler', { action: 'expirer' }); assert.equal(r.compte.actif, false); assert.match(await (await a.page('/')).text(), /"actif":false/); ok('accès expiré');

  // stickers gratuits
  const g = sim(), g2 = sim(), res = async f => +(await (await f.page('/')).text()).match(/"reste":(\d+)/)[1];
  assert.equal((await g('telecharger')).reste, 1); assert.equal(await res(g), 1); assert.equal((await g('telecharger')).reste, 0); assert.equal((await g('telecharger')).reste, 0); assert.equal(await res(g), 0);
  await g('inscription', { email: 'g@ex.fr', cle: K }); assert.equal(await res(g), 0); ok('deux gratuits, puis plus rien, même avec un nouveau compte');
  await g2('inscription', { email: 'g2@ex.fr', cle: K }); await g2('telecharger'); await g2('telecharger'); const g3 = sim(); await g3('connexion', { email: 'g2@ex.fr', cle: K }); assert.equal(await res(g3), 0); ok('la limite suit le compte sur un autre appareil');
  await g3('simuler', { action: 'payer' }); assert.equal((await g3('telecharger')).reste, null); await g3('simuler', { action: 'expirer' }); assert.equal(await res(g3), 0); assert.equal(await res(a), 0); ok('payé : illimité ; terminé : bloqué');

  // Stripe
  const c = str(), d = str(); await c('inscription', { email: 'c@ex.fr', cle: K }); await d('inscription', { email: 'd@ex.fr', cle: K });
  assert.equal((await c('simuler', { action: 'payer' })).s, 404); ok('simulation fermée quand Stripe est branché');
  r = await c('payer', { accord: true }); assert.equal(r.url, 'https://checkout.test/cs_test_1'); const s = S.cs_test_1;
  assert.equal(s.f['line_items[0][price_data][unit_amount]'], '999'); assert.equal(s.f.mode, 'payment'); assert.equal(s.f.success_url, c.o + '/compte?paiement={CHECKOUT_SESSION_ID}');
  r = await c('verifier', { id: s.id }); assert.equal(r.paye, false); assert.equal(r.compte.actif, false); ok('non payé : pas d’accès');
  const hook = async (ev, sec = 'whsec', t = Math.floor(t0())) => { const corps = JSON.stringify(ev);
    return (await fetch(c.o + '/stripe/webhook', { method: 'POST', body: corps, headers: { 'Stripe-Signature': `t=${t},v1=${createHmac('sha256', sec).update(t + '.' + corps).digest('hex')}` } })).status };
  s.payment_status = 'paid'; const ev = { type: 'checkout.session.completed', livemode: false, data: { object: { id: s.id, metadata: s.metadata } } };
  assert.equal(await hook(ev, 'faux'), 400); assert.equal(await hook(ev, 'whsec', Math.floor(t0()) - 1000), 400); assert.equal((await c('moi')).compte.actif, false); ok('webhook non signé ou ancien refusé');
  assert.equal((await d('verifier', { id: s.id })).s, 404); ok('paiement d’un autre refusé');
  assert.deepEqual(await Promise.all([hook(ev), hook(ev), hook(ev)]), [200, 200, 200]); r = await c('verifier', { id: s.id }); assert(r.paye); presque(r.compte.fin, t0() + AN); ok('webhook répété : une seule année');
  await d('payer', { accord: true }); Object.assign(S.cs_test_2, { payment_status: 'paid', amount_total: 1 }); assert.equal((await d('verifier', { id: 'cs_test_2' })).s, 409); assert.equal((await d('moi')).compte.actif, false); ok('mauvais montant refusé');
  assert.equal(await hook({ type: 'checkout.session.completed', data: { object: { id: 'cs_autre', metadata: {} } } }), 200);
  const rb = { type: 'charge.refunded', livemode: false, data: { object: { refunded: true, payment_intent: s.payment_intent } } };
  assert.equal(await hook(rb), 200); assert.equal(await hook(rb), 200); r = await c('moi'); assert.equal(r.compte.actif, false); assert(r.compte.fin > t0() - 3 * 86400); ok('remboursement : accès retiré une seule fois');

  // mot de passe oublié
  assert.equal((await str()('oubli', { email: 'inconnu@ex.fr' })).ok, true); assert.equal(mails.length, 0);
  await str()('oubli', { email: 'c@ex.fr' }); assert.equal(mails.length, 1); const j = mails[0].text.match(/jeton=([\w-]+)/)[1];
  assert.equal((await str()('nouveau', { jeton: j, cle: K2 })).s, 200); assert.equal((await str()('nouveau', { jeton: j, cle: K })).s, 400);
  assert.equal((await c('moi')).compte, null); assert.equal((await str()('connexion', { email: 'c@ex.fr', cle: K })).s, 401); assert.equal((await c('connexion', { email: 'c@ex.fr', cle: K2 })).s, 200); ok('mot de passe oublié, lien à usage unique, sessions fermées');
  for (let i = 0; i < 6; i++) await str()('connexion', { email: 'c@ex.fr', cle: K2 });
  assert.equal((await c('moi')).compte, null); ok('cinq appareils au plus');
  assert.equal((await d('supprimer', { cle: K2 })).s, 401); assert.equal((await d('supprimer', { cle: K })).s, 200); assert.equal((await str()('connexion', { email: 'd@ex.fr', cle: K })).s, 401); ok('suppression du compte');
  let st; for (let i = 0; i < 12; i++) st = (await sim()('connexion', { email: 'a@ex.fr', cle: K2 })).s; assert.equal(st, 429); ok('tentatives limitées');

  const l = reel(); await l('inscription', { email: 'l@ex.fr', cle: K }); assert.equal((await l('payer', { accord: true })).s, 503); assert.equal((await l('simuler', { action: 'payer' })).s, 404); ok('clé Stripe réelle refusée en mode test');
  const m = relle2(); await m('inscription', { email: 'm@ex.fr', cle: K }); assert.equal((await m('payer', { accord: true })).s, 503); assert.equal((await m('simuler', { action: 'payer' })).s, 404); assert.match(await (await m.page('/')).text(), /"reste":0/); ok('hors mode test : pas de simulation ; zéro gratuit possible');
  console.log('TOUT EST BON');
} catch (e) { console.error(e); process.exitCode = 1 } finally { for (const p of procs) { try { process.kill(-p.pid) } catch {} } faux.close(); process.exit() }

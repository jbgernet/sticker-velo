// Comptes, accès d'un an et paiement. Sert aussi l'app (fichiers à la racine du dépôt).
// Secrets, jamais dans le dépôt : POIVRE, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, RESEND_API_KEY.
import COMPTE_HTML from './compte.html';

const PRIX = 999; // centimes
const COOKIE = '__Host-trace', APPAREIL = '__Host-appareil';
const JOUR = 86400, DUREE_SESSION = 60 * JOUR, MAX_APPAREILS = 5;
const now = () => Math.floor(Date.now() / 1000);
const enc = new TextEncoder();

class Refus extends Error { constructor(statut, message) { super(message); this.statut = statut } }

// ---------- outils ----------
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const alea = n => b64(crypto.getRandomValues(new Uint8Array(n)));
const sha = async t => b64(await crypto.subtle.digest('SHA-256', enc.encode(t)));
async function hmac(cle, texte) {
  const k = await crypto.subtle.importKey('raw', enc.encode(cle), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', k, enc.encode(texte));
}
function egal(a, b) { // comparaison à durée constante
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const json = (o, statut = 200, entetes = {}) => new Response(JSON.stringify(o), { status: statut, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...entetes } });
const cookie = (v, age, nom = COOKIE) => `${nom}=${v}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const lireCookie = (req, nom = COOKIE) => ((req.headers.get('Cookie') || '').match(new RegExp(`(?:^|;\\s*)${nom}=([\\w-]+)`)) || [])[1];
const modeTest = env => env.MODE_TEST === 'oui';

function stripeActif(env) {
  const k = env.STRIPE_SECRET_KEY;
  if (!k) return false;
  // garde-fou : une clé réelle est refusée tant que les vrais paiements ne sont pas ouverts exprès
  if (!/^(sk|rk)_test_/.test(k) && (modeTest(env) || env.PAIEMENTS_REELS !== 'oui')) throw new Refus(503, 'Le paiement n’est pas encore ouvert.');
  return true;
}
const simulation = env => modeTest(env) && !env.STRIPE_SECRET_KEY;

// ---------- tentatives ----------
async function limiter(env, nom, qui, max, duree) {
  const t = now(), cle = await sha(`${env.POIVRE}|${nom}|${qui}`);
  const r = await env.DB.prepare(`INSERT INTO essais (cle,n,expire) VALUES (?1,1,?2)
    ON CONFLICT(cle) DO UPDATE SET n=CASE WHEN expire<=?3 THEN 1 ELSE n+1 END, expire=CASE WHEN expire<=?3 THEN ?2 ELSE expire END RETURNING n`)
    .bind(cle, t + duree, t).first();
  if (r.n > max) throw new Refus(429, 'Trop de tentatives. Réessaie dans un moment.');
}
const ip = req => req.headers.get('CF-Connecting-IP') || 'local';

// ---------- comptes ----------
// Le navigateur étire le mot de passe (PBKDF2, 600 000 tours) et n'envoie que le résultat, « cle ».
// Le serveur ne garde que HMAC(POIVRE, sel + cle) : ni le mot de passe ni « cle » ne sont stockés.
function lireEmail(v) {
  const e = String(v || '').trim().toLowerCase();
  if (e.length > 200 || !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(e)) throw new Refus(400, 'Cette adresse e-mail n’est pas valide.');
  return e;
}
function lireCle(v) {
  if (typeof v !== 'string' || !/^[\w-]{43}$/.test(v)) throw new Refus(400, 'Mot de passe illisible. Recharge la page et réessaie.');
  return v;
}
const hacher = async (env, sel, cle) => b64(await hmac(env.POIVRE, `${sel}.${cle}`));

async function lireSession(req, env) {
  const j = lireCookie(req); if (!j) return null;
  return env.DB.prepare('SELECT c.* FROM sessions s JOIN comptes c ON c.id=s.compte WHERE s.hache=? AND s.expire>?').bind(await sha(j), now()).first();
}
async function ouvrirSession(env, compte) {
  const j = alea(32), t = now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expire<=?').bind(t),
    env.DB.prepare('INSERT INTO sessions (hache,compte,cree,expire) VALUES (?,?,?,?)').bind(await sha(j), compte, t, t + DUREE_SESSION),
    // au-delà de 5 appareils, le plus ancien est déconnecté
    env.DB.prepare('DELETE FROM sessions WHERE compte=?1 AND hache NOT IN (SELECT hache FROM sessions WHERE compte=?1 ORDER BY cree DESC, rowid DESC LIMIT ?2)').bind(compte, MAX_APPAREILS),
  ]);
  return { 'Set-Cookie': cookie(j, DUREE_SESSION) };
}
const actif = c => !!c && c.acces_fin > now();
const etat = (c, env) => ({
  compte: c ? { email: c.email, actif: actif(c), fin: c.acces_fin } : null,
  prix: PRIX, test: modeTest(env), simulation: simulation(env), courriel: !!env.RESEND_API_KEY,
});
async function exiger(req, env) { const c = await lireSession(req, env); if (!c) throw new Refus(401, 'Connecte-toi d’abord.'); return c }
// ---------- stickers gratuits ----------
// Comptés par appareil (cookie) et, si la personne est connectée, par compte : le plus élevé des deux fait foi.
const gratuits = env => Math.max(0, parseInt(env.GRATUITS ?? '2', 10) || 0);
async function clesGratuits(req, c) {
  const a = lireCookie(req, APPAREIL);
  return [a && 'a:' + await sha(a), c && 'c:' + c.id].filter(Boolean);
}
async function reste(env, cles, c) {
  if (c && c.acces_fin) return 0; // ancien client : plus d'essai
  if (!cles.length) return gratuits(env);
  const r = await env.DB.prepare(`SELECT MAX(n) AS n FROM gratuits WHERE cle IN (${cles.map(() => '?').join()})`).bind(...cles).first();
  return Math.max(0, gratuits(env) - (r.n || 0));
}
const relire = (env, id) => env.DB.prepare('SELECT * FROM comptes WHERE id=?').bind(id).first();

// ---------- paiement ----------
async function stripe(env, chemin, corps) {
  const r = await fetch((env.STRIPE_API || 'https://api.stripe.com') + '/v1/' + chemin, {
    method: corps ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + env.STRIPE_SECRET_KEY }, body: corps && new URLSearchParams(corps) });
  const o = await r.json();
  if (!r.ok) { console.error('stripe', r.status, o.error && o.error.type, o.error && o.error.code); throw new Refus(502, 'Le service de paiement ne répond pas. Réessaie dans un moment.') }
  return o;
}
// Peut être appelé plusieurs fois pour le même paiement (webhook + retour du client) : l'année n'est ajoutée qu'une fois.
async function crediter(env, id, compte, centimes, intention) {
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO paiements (id,compte,intention,centimes,cree) VALUES (?,?,?,?,?)').bind(id, compte, intention, centimes, now()),
    env.DB.prepare(`UPDATE comptes SET acces_fin=CAST(strftime('%s',datetime(MAX(COALESCE(acces_fin,0),?1),'unixepoch','+1 year')) AS INTEGER)
      WHERE id=?2 AND EXISTS (SELECT 1 FROM paiements WHERE id=?3 AND compte=?2 AND applique=0)`).bind(now(), compte, id),
    env.DB.prepare('UPDATE paiements SET applique=1 WHERE id=?').bind(id),
  ]);
}
async function honorer(env, idSession, compteAttendu) {
  if (!/^cs_[\w]+$/.test(idSession)) throw new Refus(400, 'Paiement inconnu.');
  const s = await stripe(env, 'checkout/sessions/' + idSession);
  const compte = s.metadata && s.metadata.compte;
  if (!compte || (compteAttendu && compte !== compteAttendu)) throw new Refus(404, 'Paiement inconnu.');
  if (s.payment_status !== 'paid') return false;
  if (s.amount_total !== PRIX || s.currency !== 'eur') { console.error('montant inattendu', idSession); throw new Refus(409, 'Le montant du paiement ne correspond pas.') }
  await crediter(env, s.id, compte, s.amount_total, s.payment_intent || null);
  return true;
}
async function rembourser(env, intention) {
  const p = 'SELECT 1 FROM paiements WHERE intention=?1 AND applique=1 AND rembourse=0 AND compte=comptes.id';
  await env.DB.batch([
    env.DB.prepare(`UPDATE comptes SET acces_fin=CAST(strftime('%s',datetime(acces_fin,'unixepoch','-1 year')) AS INTEGER) WHERE EXISTS (${p})`).bind(intention),
    env.DB.prepare('UPDATE paiements SET rembourse=1 WHERE intention=? AND applique=1').bind(intention),
  ]);
}
async function webhook(req, env) {
  if (!env.STRIPE_WEBHOOK_SECRET || !stripeActif(env)) return new Response('non configuré', { status: 503 });
  const corps = await req.text(), entete = req.headers.get('Stripe-Signature') || '';
  const parts = entete.split(',').map(x => x.split('=')), t = (parts.find(p => p[0] === 't') || [])[1];
  const attendu = hex(await hmac(env.STRIPE_WEBHOOK_SECRET, `${t}.${corps}`));
  if (!t || Math.abs(now() - +t) > 300 || !parts.some(p => p[0] === 'v1' && egal(p[1] || '', attendu))) return new Response('signature refusée', { status: 400 });
  const ev = JSON.parse(corps), o = ev.data.object;
  if (ev.livemode && modeTest(env)) return new Response('ignoré');
  if (ev.type === 'checkout.session.completed' || ev.type === 'checkout.session.async_payment_succeeded') {
    // une session d'un autre produit du même compte Stripe n'a pas notre métadonnée : on l'ignore
    if (o.metadata && o.metadata.compte) await honorer(env, o.id);
  } else if (ev.type === 'charge.refunded' && o.refunded && o.payment_intent) await rembourser(env, o.payment_intent);
  return new Response('ok');
}

// ---------- API (tout en POST : le service worker de l'app ne met pas ces réponses en cache) ----------
const API = {
  moi: async (req, env) => json(etat(await lireSession(req, env), env)),

  async inscription(req, env, d) {
    const email = lireEmail(d.email), cle = lireCle(d.cle);
    await limiter(env, 'inscription', ip(req), 10, 3600);
    const id = crypto.randomUUID(), sel = alea(16);
    const r = await env.DB.prepare('INSERT OR IGNORE INTO comptes (id,email,sel,hache,cree) VALUES (?,?,?,?,?)').bind(id, email, sel, await hacher(env, sel, cle), now()).run();
    if (!r.meta.changes) throw new Refus(409, 'Un compte existe déjà avec cette adresse. Connecte-toi.');
    return json(etat(await relire(env, id), env), 200, await ouvrirSession(env, id));
  },

  async connexion(req, env, d) {
    const email = lireEmail(d.email), cle = lireCle(d.cle);
    await limiter(env, 'connexion-ip', ip(req), 60, 900);
    await limiter(env, 'connexion', email + '|' + ip(req), 10, 900);
    const c = await env.DB.prepare('SELECT * FROM comptes WHERE email=?').bind(email).first();
    const h = await hacher(env, c ? c.sel : 'x', cle);
    if (!c || !egal(h, c.hache)) throw new Refus(401, 'E-mail ou mot de passe incorrect.');
    return json(etat(c, env), 200, await ouvrirSession(env, c.id));
  },

  async deconnexion(req, env) {
    const j = lireCookie(req);
    if (j) await env.DB.prepare('DELETE FROM sessions WHERE hache=?').bind(await sha(j)).run();
    return json(etat(null, env), 200, { 'Set-Cookie': cookie('', 0) });
  },

  async oubli(req, env, d) {
    const email = lireEmail(d.email);
    if (!env.RESEND_API_KEY) throw new Refus(503, 'L’envoi d’e-mails n’est pas encore branché sur cette version.');
    await limiter(env, 'oubli-ip', ip(req), 10, 3600);
    await limiter(env, 'oubli', email, 3, 3600);
    const c = await env.DB.prepare('SELECT id FROM comptes WHERE email=?').bind(email).first();
    if (c) {
      const j = alea(32), t = now(), lien = `${new URL(req.url).origin}/compte#jeton=${j}&email=${encodeURIComponent(email)}`;
      await env.DB.batch([
        env.DB.prepare('DELETE FROM jetons WHERE compte=? OR expire<=?').bind(c.id, t),
        env.DB.prepare('INSERT INTO jetons (hache,compte,expire) VALUES (?,?,?)').bind(await sha(j), c.id, t + 3600),
      ]);
      const r = await fetch((env.RESEND_API || 'https://api.resend.com') + '/emails', { method: 'POST',
        headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: env.EMAIL_DE, to: [email], subject: 'Choisis un nouveau mot de passe',
          text: `Bonjour,\n\nPour choisir un nouveau mot de passe Trace Sticker Story, ouvre ce lien. Il est valable une heure :\n${lien}\n\nSi tu n’as rien demandé, ignore cet e-mail : ton mot de passe ne change pas.` }) });
      if (!r.ok) console.error('resend', r.status);
    }
    return json({ ok: true }); // même réponse, que le compte existe ou non
  },

  async nouveau(req, env, d) {
    const cle = lireCle(d.cle), h = await sha(String(d.jeton || ''));
    await limiter(env, 'nouveau', ip(req), 20, 3600);
    const j = await env.DB.prepare('DELETE FROM jetons WHERE hache=? AND expire>? RETURNING compte').bind(h, now()).first();
    if (!j) throw new Refus(400, 'Ce lien n’est plus valable. Demande un nouvel e-mail.');
    const sel = alea(16);
    await env.DB.batch([
      env.DB.prepare('UPDATE comptes SET sel=?, hache=? WHERE id=?').bind(sel, await hacher(env, sel, cle), j.compte),
      env.DB.prepare('DELETE FROM sessions WHERE compte=?').bind(j.compte), // déconnecte tous les appareils
    ]);
    return json(etat(await relire(env, j.compte), env), 200, await ouvrirSession(env, j.compte));
  },

  async telecharger(req, env) {
    const c = await lireSession(req, env);
    if (actif(c)) return json({ reste: null });
    let cles = await clesGratuits(req, c), entetes = {};
    if (!lireCookie(req, APPAREIL)) {
      await limiter(env, 'appareil', ip(req), 100, 3600);
      const a = alea(16); cles.push('a:' + await sha(a)); entetes = { 'Set-Cookie': cookie(a, 400 * JOUR, APPAREIL) };
    }
    await env.DB.batch(cles.map(k => env.DB.prepare('INSERT INTO gratuits (cle,n) VALUES (?,1) ON CONFLICT(cle) DO UPDATE SET n=n+1').bind(k)));
    return json({ reste: await reste(env, cles, c) }, 200, entetes);
  },

  async supprimer(req, env, d) {
    const c = await exiger(req, env);
    await limiter(env, 'supprimer', c.id, 10, 900);
    if (!egal(await hacher(env, c.sel, lireCle(d.cle)), c.hache)) throw new Refus(401, 'Mot de passe incorrect.');
    await env.DB.batch(["DELETE FROM gratuits WHERE cle='c:'||?", 'DELETE FROM sessions WHERE compte=?', 'DELETE FROM jetons WHERE compte=?', 'DELETE FROM comptes WHERE id=?'].map(q => env.DB.prepare(q).bind(c.id)));
    return json(etat(null, env), 200, { 'Set-Cookie': cookie('', 0) });
  },

  async payer(req, env, d) {
    const c = await exiger(req, env), o = new URL(req.url).origin;
    if (d.accord !== true) throw new Refus(400, 'Coche la case avant de payer.');
    await limiter(env, 'payer', c.id, 20, 3600);
    if (stripeActif(env)) {
      const s = await stripe(env, 'checkout/sessions', {
        mode: 'payment', locale: 'fr', customer_email: c.email, client_reference_id: c.id,
        'metadata[compte]': c.id, 'metadata[accord_acces_immediat]': new Date().toISOString(),
        'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': 'eur', 'line_items[0][price_data][unit_amount]': String(PRIX),
        'line_items[0][price_data][product_data][name]': 'Trace Sticker Story, accès 1 an',
        success_url: `${o}/compte?paiement={CHECKOUT_SESSION_ID}`, cancel_url: `${o}/compte?annule=1` });
      return json({ url: s.url });
    }
    if (simulation(env)) return json({ url: '/compte?simulation=1' });
    throw new Refus(503, 'Le paiement n’est pas encore ouvert.');
  },

  async verifier(req, env, d) { // retour de la page de paiement
    const c = await exiger(req, env);
    if (!stripeActif(env)) throw new Refus(404, 'Paiement inconnu.');
    const paye = await honorer(env, String(d.id || ''), c.id);
    return json({ ...etat(await relire(env, c.id), env), paye });
  },

  // version test seulement
  async simuler(req, env, d) {
    if (!simulation(env)) throw new Refus(404, 'Introuvable.');
    const c = await exiger(req, env);
    if (d.action === 'payer') await crediter(env, 'sim_' + crypto.randomUUID(), c.id, PRIX, null);
    else if (d.action === 'expirer') await env.DB.prepare('UPDATE comptes SET acces_fin=? WHERE id=? AND acces_fin>?').bind(now() - 60, c.id, now()).run();
    else throw new Refus(400, 'Action inconnue.');
    return json(etat(await relire(env, c.id), env));
  },
};

async function api(req, env, nom) {
  try {
    if (!Object.hasOwn(API, nom)) throw new Refus(404, 'Introuvable.');
    if (req.method !== 'POST') throw new Refus(405, 'Méthode refusée.');
    if (req.headers.get('Origin') !== new URL(req.url).origin) throw new Refus(403, 'Origine refusée.');
    if (!env.POIVRE) throw new Error('POIVRE manquant');
    const brut = await req.text(); if (brut.length > 4000) throw new Refus(413, 'Demande trop longue.');
    let d; try { d = JSON.parse(brut || '{}') } catch { d = null }
    if (!d || typeof d !== 'object') throw new Refus(400, 'Demande illisible.');
    return await API[nom](req, env, d);
  } catch (e) {
    if (e instanceof Refus) return json({ erreur: e.message }, e.statut);
    console.error(e); return json({ erreur: 'Un problème est survenu. Réessaie dans un moment.' }, 500);
  }
}

// ---------- pages ----------
// Sans accès actif : GRATUITS téléchargements (2 par défaut) avec la mention de l'app, puis l'aperçu seulement.
async function editeur(req, env) {
  const c = await lireSession(req, env), ok = actif(c);
  const acces = ok ? { actif: true } : { actif: false, reste: await reste(env, await clesGratuits(req, c), c), gratuits: gratuits(env), ancien: !!(c && c.acces_fin) };
  const r = await env.ASSETS.fetch(new Request(new URL('/', req.url)));
  const page = new Response(r.body, { status: r.status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' } });
  const rw = new HTMLRewriter()
    .on('head', { element(e) { e.append(`<script>window.ACCES=${JSON.stringify(acces)}</script>`, { html: true }) } })
    .on('.top .wrap', { element(e) { e.append(`<a href="/compte" style="margin-left:auto;color:inherit;font-weight:600;padding:8px 0">${c ? 'Mon compte' : 'Connexion'}</a>`, { html: true }) } });
  if (!ok) rw.on('#msg', { element(e) { e.before('<p class="msg" id="offre"></p>', { html: true }) } });
  return rw.transform(page);
}

async function repondre(req, env) {
  const { pathname: p } = new URL(req.url);
  if (p === '/stripe/webhook' && req.method === 'POST') {
    try { return await webhook(req, env) } catch (e) { console.error(e); return new Response('erreur', { status: 500 }) } // Stripe réessaiera
  }
  if (p.startsWith('/api/')) return api(req, env, p.slice(5));
  if (p === '/' || p === '/index' || p === '/index.html') return editeur(req, env);
  if (p === '/compte') return new Response(COMPTE_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
  const r = await env.ASSETS.fetch(req);
  // l'éditeur ne sort jamais sans contrôle, même par une adresse détournée (/%69ndex.html…)
  return (r.headers.get('Content-Type') || '').includes('text/html') ? editeur(req, env) : r;
}

export default {
  async fetch(req, env) {
    const r = await repondre(req, env), h = new Headers(r.headers);
    h.set('X-Content-Type-Options', 'nosniff'); h.set('X-Frame-Options', 'DENY'); h.set('Referrer-Policy', 'same-origin');
    if (modeTest(env)) h.set('X-Robots-Tag', 'noindex');
    return new Response(r.body, { status: r.status, headers: h });
  },
};

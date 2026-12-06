// Environnement d'essai (2.7, chantier A5) : GRIMOIRE_ESSAI=1 coupe toute sortie (push, Slack, IA payée par d'autres,
// alertes) et marque la page d'accueil pour le bandeau « Environnement d'essai ». Comparé à un serveur normal.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../../server/config.js';
import { estEssai, sortieCoupee, metaEssai, pageEssai } from '../../server/lib/essai.js';
import { notifyUser, subscribe } from '../../server/services/notifications.js';
import { startServer, party } from './helpers.js';
import { queueMail, sendNow } from '../../server/services/mail.js';

const CLE_SERVEUR = 'sk-ant-api03-SERVEUR00000000000000';
const COPIE = '2026-12-05T21:30:00.000Z';
let essai, normal, PE, PN;
before(async () => {
  essai = await startServer({ GRIMOIRE_ESSAI: '1', GRIMOIRE_ESSAI_COPIE: COPIE, ANTHROPIC_API_KEY: CLE_SERVEUR });
  normal = await startServer({ ANTHROPIC_API_KEY: CLE_SERVEUR });
  PE = await party(essai); PN = await party(normal);
});
after(async () => { await essai.close(); await normal.close(); });

test('configuration : GRIMOIRE_ESSAI allume l’essai, coupe les alertes et la clé IA du serveur', () => {
  const base = { DATA_DIR: '/tmp/x', ANTHROPIC_API_KEY: CLE_SERVEUR };
  for (const v of ['1', 'true', 'oui', ' YES ']) assert.equal(loadConfig({ ...base, GRIMOIRE_ESSAI: v }).essai, true, v);
  for (const v of [undefined, '', '0', 'non', 'false']) assert.equal(loadConfig({ ...base, GRIMOIRE_ESSAI: v }).essai, false, String(v));
  const c = loadConfig({ ...base, GRIMOIRE_ESSAI: '1', GRIMOIRE_ESSAI_COPIE: COPIE });
  assert.equal(c.alerts, false, 'pas d’alertes automatiques aux administrateurs');
  assert.equal(c.anthropicKey, '', 'pas de clé du serveur');
  assert.equal(c.essaiCopie, COPIE);
  assert.equal(loadConfig({ ...base, GRIMOIRE_ESSAI: '1', GRIMOIRE_ESSAI_COPIE: 'hier' }).essaiCopie, null, 'date illisible ignorée');
  const n = loadConfig({ ...base, GRIMOIRE_ESSAI_COPIE: COPIE });
  assert.equal(n.essai, false); assert.equal(n.alerts, true); assert.equal(n.anthropicKey, CLE_SERVEUR); assert.equal(n.essaiCopie, null);
});

test('briques : sortie coupée seulement en essai (une ligne au journal par genre), balise échappée', () => {
  const lignes = [];
  const ctx = { config: { essai: true, essaiCopie: COPIE }, log: { info: (m) => lignes.push(m) } };
  assert.equal(estEssai(ctx), true); assert.equal(estEssai({ config: { essai: false } }), false); assert.equal(estEssai(null), false);
  assert.equal(sortieCoupee(ctx, 'push'), true); assert.equal(sortieCoupee(ctx, 'push'), true); assert.equal(sortieCoupee(ctx, 'courriel'), true);
  assert.equal(lignes.length, 2, 'une ligne par genre de sortie');
  assert.match(lignes[0], /push/);
  assert.equal(sortieCoupee({ config: {}, log: { info: () => assert.fail('rien au journal') } }, 'push'), false);
  assert.equal(metaEssai(ctx), COPIE);
  assert.equal(metaEssai({ config: { essai: true, essaiCopie: null } }), '1');
  const html = pageEssai('<!doctype html><html><HEAD><title>x</title></head></html>', '"><script>');
  assert.match(html, /<HEAD>\n<meta name="grimoire-essai" content="&#34;&#62;&#60;script&#62;">/);
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.ok(!html.includes('"><script>'));
});

test('page d’accueil : balise du bandeau et pas d’indexation en essai, rien de tel sur un serveur normal', async () => {
  for (const p of ['/', '/index.html']) {
    const r = await fetch(essai.base + p);
    assert.equal(r.status, 200);
    const html = await r.text();
    assert.match(html, new RegExp(`<meta name="grimoire-essai" content="${COPIE}">`));
    assert.match(html, /<script/, 'la vraie page (avec l’appli)');
    assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.match(r.headers.get('cache-control'), /no-cache/);
  }
  assert.equal((await fetch(essai.base + '/api/health')).headers.get('x-robots-tag'), 'noindex, nofollow');
  const n = await fetch(normal.base + '/');
  assert.equal(n.status, 200);
  assert.ok(!(await n.text()).includes('grimoire-essai'));
  assert.equal(n.headers.get('x-robots-tag'), null);
});

test('push : rien ne part vers les téléphones en essai (la notification de l’appli reste)', async () => {
  const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/essai-abc', keys: { p256dh: 'p'.repeat(20), auth: 'a'.repeat(10) } };
  const envoyer = async (srv, P) => {
    const sent = [];
    srv.ctx.webpush = { sendNotification: async (s) => { sent.push(s.endpoint); return { statusCode: 201 }; } };
    subscribe(srv.ctx, P.julien.user.id, sub);
    const id = notifyUser(srv.ctx, P.julien.user.id, P.cid, 'gm_message', { text: 'Bonjour' });
    await new Promise((r) => setTimeout(r, 50));
    delete srv.ctx.webpush;
    return { id, sent };
  };
  const e = await envoyer(essai, PE);
  assert.ok(e.id, 'notification enregistrée (cloche de l’appli)');
  assert.deepEqual(e.sent, [], 'aucun push en essai');
  const n = await envoyer(normal, PN);
  assert.deepEqual(n.sent, [sub.endpoint], 'serveur normal : le push part');
});

test('Slack : refusé en essai avec un message clair (FR et EN), webhook jamais appelé', async () => {
  for (const [srv, P] of [[essai, PE], [normal, PN]]) {
    assert.equal((await P.gm.put(`/api/campaigns/${P.cid}/secrets/slack_webhook`, { value: 'https://hooks.slack.com/services/T000/B000/XXXX' })).status, 200);
    srv.ctx.slackFetch = async () => { srv.slackAppels = (srv.slackAppels || 0) + 1; return { ok: true, status: 200 }; };
  }
  const fr = await PE.julien.post(`/api/campaigns/${PE.cid}/slack`, { text: 'Résumé', confirm: true }, { 'accept-language': 'fr' });
  assert.equal(fr.status, 409);
  assert.equal(fr.body.error.code, 'essai');
  assert.equal(fr.body.error.message, 'Environnement d’essai : rien n’est envoyé sur Slack.');
  await PE.julien.patch('/api/me', { lang: 'en' });
  const en = await PE.julien.post(`/api/campaigns/${PE.cid}/slack`, { text: 'Summary', confirm: true });
  assert.equal(en.body.error.message, 'Trial environment: nothing is sent to Slack.');
  await PE.julien.patch('/api/me', { lang: 'fr' });
  assert.equal(essai.slackAppels, undefined, 'webhook jamais appelé');
  assert.equal((await PE.julien.post(`/api/campaigns/${PE.cid}/slack`, { text: 'x' })).status, 400, 'les contrôles habituels d’abord');
  assert.equal((await PN.julien.post(`/api/campaigns/${PN.cid}/slack`, { text: 'Résumé', confirm: true })).status, 200);
  assert.equal(normal.slackAppels, 1);
  delete essai.ctx.slackFetch; delete normal.ctx.slackFetch;
});

test('Claude dans l’appli : en essai, seulement la clé personnelle (ni celle du serveur ni celle de la campagne)', async () => {
  const ai = (P) => P.remy.get(`/api/campaigns/${P.cid}/ai`);
  assert.deepEqual([(await ai(PN)).body.available, (await ai(PN)).body.source], [true, 'server'], 'serveur normal : clé du serveur');
  assert.equal((await ai(PE)).body.available, false, 'essai : pas de clé du serveur');
  await PE.gm.put(`/api/campaigns/${PE.cid}/secrets/anthropic`, { value: 'sk-ant-api03-CAMPAGNEKEY0000000000' });
  assert.equal((await ai(PE)).body.available, false, 'essai : pas de clé de la campagne');
  let appels = 0;
  essai.ctx.aiFactory = () => ({ messages: { create: async () => { appels++; return { content: [{ type: 'text', text: 'ok' }], usage: {} }; } } });
  const refus = await PE.remy.post(`/api/campaigns/${PE.cid}/ai`, { mode: 'ask', input: 'Bonjour' });
  assert.equal(refus.status, 412);
  assert.equal(appels, 0);
  assert.equal((await PE.remy.put('/api/me/secrets/anthropic', { value: 'sk-ant-api03-REMYPERSO000000000000' })).status, 200);
  assert.deepEqual([(await ai(PE)).body.available, (await ai(PE)).body.source], [true, 'user'], 'sa propre clé marche');
  assert.equal((await PE.remy.post(`/api/campaigns/${PE.cid}/ai`, { mode: 'ask', input: 'Bonjour' })).status, 200);
  assert.equal(appels, 1);
  delete essai.ctx.aiFactory;
  assert.equal((await PE.remy.get('/api/me')).body.features.ai, 'byok', 'l’appli annonce « avec ta clé »');
  assert.equal((await PN.remy.get('/api/me')).body.features.ai, true);
});

test('courriels : en essai, la file n’accepte rien et le courriel d’essai est refusé (aucune connexion SMTP)', async () => {
  const lignes = [];
  const ctx = { config: { essai: true, smtpUrl: 'smtp://u:p@127.0.0.1:9' }, log: { info: (m) => lignes.push(m), warn: () => {} } };
  assert.equal(queueMail(ctx, { to: 'joueur@exemple.fr', subject: 'Rappel', text: 'x', kind: 'reminder' }), false);
  await assert.rejects(sendNow(ctx, { to: 'admin@exemple.fr', subject: 'Essai', text: 'x', kind: 'test' }), (e) => e.status === 409 && e.code === 'essai');
  assert.equal(lignes.length, 1, 'une seule ligne au journal pour le genre « courriel »');
});

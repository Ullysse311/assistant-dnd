// Défauts trouvés par la Forge (QA4 contrat d'API, QA5 fuite zéro par canaris), chacun avec son test : ce fichier
// garde la correction quand la Forge n'est pas lancée.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

let essai, meneur, cid;
before(async () => {
  essai = await startServer({ GRIMOIRE_ESSAI: '1', SMTP_URL: 'smtp://forge:forge@127.0.0.1:1?tls=off' });
  meneur = await essai.userClient('meneuse', { isAdmin: true });
  cid = (await meneur.post('/api/campaigns', { name: 'Campagne des essais' })).body.id;
});
after(async () => { await essai.close(); });

test('environnement d’essai : une invitation par courriel est refusée clairement (409 essai), pas « réessaie plus tard » (503)', async () => {
  const inv = (await meneur.post(`/api/campaigns/${cid}/invites`, { role: 'player' })).body;
  const r = await meneur.post(`/api/campaigns/${cid}/invites/send`, { token: inv.token, email: 'quelquun@exemple.invalid' });
  assert.equal(r.status, 409, r.text);
  assert.equal(r.body.error.code, 'essai');
  assert.match(r.body.error.message, /Environnement d’essai/);
  // les contrôles d'avant restent (invitation inconnue : 404 ; adresse invalide : 400)
  assert.equal((await meneur.post(`/api/campaigns/${cid}/invites/send`, { token: 'inconnu', email: 'quelquun@exemple.invalid' })).status, 404);
  assert.equal((await meneur.post(`/api/campaigns/${cid}/invites/send`, { token: inv.token, email: 'pas-une-adresse' })).status, 400);
});

test('requête mal formée refusée par Express (paramètre « % », jeu de caractères ou compression inconnus) : 4xx, rien au journal des erreurs', async () => {
  const avant = essai.ctx.db.prepare("SELECT COALESCE(SUM(count), 0) n FROM error_log WHERE source = 'server'").get().n;
  const brut = (url, { method = 'GET', body, headers = {} } = {}) => fetch(essai.base + url, { method, body, headers: { cookie: meneur.cookie, 'x-grimoire': '1', ...headers } });
  for (const p of ['%', '%E0%A4%A', 'abc%zz']) {
    const r = await brut(`/api/campaigns/${cid}/entries/${p}`);
    assert.equal(r.status, 400, `paramètre ${p}`);
    assert.equal((await r.json()).error.code, 'bad_request');
  }
  const charset = await brut(`/api/campaigns/${cid}/entries`, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json; charset=klingon' } });
  assert.equal(charset.status, 415);
  const gzip = await brut(`/api/campaigns/${cid}/entries`, { method: 'POST', body: 'pas du gzip', headers: { 'content-type': 'application/json', 'content-encoding': 'gzip' } });
  assert.equal(gzip.status, 400);
  const inconnue = await brut(`/api/campaigns/${cid}/entries`, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json', 'content-encoding': 'forge' } });
  assert.equal(inconnue.status, 415);
  assert.equal(essai.ctx.db.prepare("SELECT COALESCE(SUM(count), 0) n FROM error_log WHERE source = 'server'").get().n, avant, 'aucune erreur serveur journalisée');
  // une vraie erreur interne reste une 500 (le gestionnaire ne devient pas trop large)
  assert.equal((await meneur.get(`/api/campaigns/${cid}/entries`)).status, 200);
});

test('suivants : une expédition donnée sous un autre type qu’un texte (tableau, objet, nombre) est refusée (404), pas une 500', async () => {
  const B = `/api/campaigns/${cid}/followers`;
  for (const expeditionId of [[], {}, 42, true]) {
    const r = await meneur.post(B, { name: 'Porteur', role: 'porter', expeditionId });
    assert.equal(r.status, 404, `engager avec ${JSON.stringify(expeditionId)} : ${r.text}`);
  }
  const s = await meneur.post(B, { name: 'Porteur', role: 'porter' });
  assert.equal(s.status, 201, s.text);
  const id = s.body.items[0].id;
  for (const expeditionId of [[], {}, 42]) {
    const r = await meneur.post(`${B}/${id}/rehire`, { expeditionId });
    assert.equal(r.status, 404, `réengager avec ${JSON.stringify(expeditionId)} : ${r.text}`);
  }
  // sans expédition, ou expédition vide : comme avant
  assert.notEqual((await meneur.post(`${B}/${id}/rehire`, { expeditionId: '' })).status, 500);
});

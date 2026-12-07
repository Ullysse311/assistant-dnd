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

// Mode « une main » (3.0, UX15, chantier palette-annuler) : préférences du compte oneHand et oneHandSide, nettoyées
// par le serveur (booléen ; côté droite ou gauche, droite pour toute autre valeur).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';

let srv, P;
before(async () => { srv = await startServer(); P = await party(srv); });
after(async () => { await srv.close(); });

test('une main : réglage du compte, côté gauche gardé, valeurs inconnues ramenées à la valeur sûre', async () => {
  const { julien, remy } = P;
  const r = await julien.patch('/api/me', { prefs: { oneHand: true, oneHandSide: 'left' } });
  assert.equal(r.status, 200);
  let prefs = (await julien.get('/api/me')).body.user.prefs;
  assert.equal(prefs.oneHand, true); assert.equal(prefs.oneHandSide, 'left');
  // les autres préférences sont gardées (fusion)
  await julien.patch('/api/me', { prefs: { textSize: 'l' } });
  prefs = (await julien.get('/api/me')).body.user.prefs;
  assert.equal(prefs.oneHand, true); assert.equal(prefs.textSize, 'l');
  // valeurs inconnues : « oui » n'est pas vrai, un côté inconnu revient à droite
  await julien.patch('/api/me', { prefs: { oneHand: 'oui', oneHandSide: '<b>haut</b>' } });
  prefs = (await julien.get('/api/me')).body.user.prefs;
  assert.equal(prefs.oneHand, false); assert.equal(prefs.oneHandSide, 'right');
  // le réglage est celui du compte : un autre joueur n'en hérite pas
  assert.equal((await remy.get('/api/me')).body.user.prefs.oneHand, undefined);
});

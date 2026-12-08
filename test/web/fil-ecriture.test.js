// Lot 3 (UX2) : l'écriture regroupée des récents (web/src/core/fil.js, flushNav) n'envoie que ses propres clés de
// préférences de campagne (recents, hubSeen, navAt) : une disposition réglée ailleurs (autre appareil, API) n'est
// jamais écrasée par tout l'objet gardé dans l'onglet, et la copie locale des préférences n'est pas réécrite.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.document ??= { documentElement: { lang: '' }, visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
globalThis.location ??= { hash: '', pathname: '/', search: '' };
globalThis.window ??= { addEventListener() {}, removeEventListener() {} };
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k),
};
// la relance périodique de la file d'écritures (api.js) ne doit pas retenir le processus de test
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...a) => { const h = realInterval(...a); h.unref?.(); return h; };
const sent = [];
globalThis.fetch = async (url, o = {}) => {
  sent.push({ url, method: o.method, body: o.body ? JSON.parse(o.body) : null });
  return { status: 200, headers: { get: () => 'application/json' }, json: async () => ({}) };
};

const { store } = await import('../../web/src/core/store.js');
const { setMe, cprefsPath } = await import('../../web/src/core/prefs.js');
const { noteVisit, flushNav, navState } = await import('../../web/src/core/fil.js');

test('récents : flushNav envoie seulement recents, hubSeen et navAt ; la disposition et sa date restent', async () => {
  setMe({ id: 'u1', username: 'joueur' });
  const dashboard = { views: [{ id: 'v1', name: 'Combat', layout: 'free' }], active: 'v1' };
  store.set(cprefsPath('c1'), { dashboard, activeCharacter: 'p1', _at: 5 });
  noteVisit({ cid: 'c1', me: { id: 'u1' }, role: 'player', view: { id: 'quetes' }, route: { hash: '#/c/c1/quetes' } }, null);
  assert.equal(navState('c1').recents[0].v, 'quetes', 'copie locale de navigation tout de suite');
  assert.equal(sent.length, 0, 'écriture regroupée : rien n’est encore parti');

  flushNav('c1');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].method, 'PATCH');
  assert.equal(sent[0].url, '/api/campaigns/c1/prefs');
  assert.deepEqual(Object.keys(sent[0].body).sort(), ['hubSeen', 'navAt', 'recents'], 'jamais tout l’objet des préférences');
  assert.equal(sent[0].body.recents[0].v, 'quetes');

  const cur = store.get(cprefsPath('c1'));
  assert.deepEqual(cur.dashboard, dashboard, 'disposition gardée dans la copie en mémoire');
  assert.equal(cur._at, 5, 'date des préférences inchangée : une version plus récente venue du serveur garde la main');
  assert.equal(cur.recents[0].v, 'quetes');
  assert.ok(![...mem.keys()].some((k) => k.startsWith('gdg.cprefs.')), 'copie locale des préférences non réécrite');

  flushNav(); // en quittant la page : seulement les campagnes dont l'écriture attend encore
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(sent.length, 1, 'rien ne repart : l’état a déjà été envoyé');
});

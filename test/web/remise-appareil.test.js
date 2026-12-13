// 4.0.1 (demande du 13 déc. 2026 : tout le monde sur Atlas) : une fois par appareil, le thème et l'apparence gardés pour
// l'écran de connexion, l'ambiance de nuit et les copies locales des préférences des comptes sont effacés ; les
// préférences du compte (remises sur Atlas par le serveur) font foi. Le reste de l'appareil ne bouge pas.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.document ??= { documentElement: { lang: '' }, visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
globalThis.location ??= { hash: '', pathname: '/', search: '' };
globalThis.window ??= { addEventListener() {}, removeEventListener() {} };
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k),
  key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; },
};
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...a) => { const h = realInterval(...a); h.unref?.(); return h; };

const { remiseAppareil, setMe, userPrefs } = await import('../../web/src/core/prefs.js');
const { REMISE_APPARENCE } = await import('../../shared/apparences.js');

test('remiseAppareil : une fois, apparence de l’appareil et copies locales effacées, le reste gardé', () => {
  mem.set('gdg.device', JSON.stringify({ theme: 'forge', look: { jour: 'enseigne', mode: 'nuit' }, textSize: 'l', motion: 'reduced' }));
  mem.set('gdg.ambient', 'night');
  mem.set('gdg.uprefs.u1', JSON.stringify({ theme: 'forge', look: { jour: 'enseigne' }, _at: 9e15 }));
  mem.set('gdg.uprefs.anon', JSON.stringify({ theme: 'nuit-noire' }));
  mem.set('gdg.cprefs.u1.c1', JSON.stringify({ dashboard: null }));
  mem.set('gdg.lang', '"fr"');
  assert.equal(remiseAppareil(), true);
  assert.deepEqual(JSON.parse(mem.get('gdg.device')), { textSize: 'l', motion: 'reduced' }, 'affichage de l’appareil gardé');
  assert.equal(mem.has('gdg.ambient'), false);
  assert.equal(mem.has('gdg.uprefs.u1'), false);
  assert.equal(mem.has('gdg.uprefs.anon'), false);
  assert.equal(mem.get('gdg.cprefs.u1.c1'), JSON.stringify({ dashboard: null }), 'préférences de campagne gardées');
  assert.equal(mem.get('gdg.lang'), '"fr"');
  assert.equal(Number(mem.get('gdg.remise')), REMISE_APPARENCE);
  // les préférences du compte (serveur) font foi, même face à une copie locale plus « récente » écrite ensuite
  setMe({ id: 'u1', prefs: { look: { jour: 'topo', nuit: 'topo', mode: 'systeme', accent: 'prusse' }, theme: 'auto', _at: 5 } });
  assert.equal(userPrefs().look.jour, 'topo');
  // une seule fois : un réglage choisi après la remise reste
  mem.set('gdg.ambient', 'night');
  assert.equal(remiseAppareil(), false);
  assert.equal(mem.get('gdg.ambient'), 'night');
});

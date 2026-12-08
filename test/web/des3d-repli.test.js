// Dés 3D (3.0, VP4, VP23) : repli sur les dés dessinés et rythme des grands moments.
// - wants3d (views/_des-logic.js) : réglage « Dés en 3D », animations de l'appli, vrais dés ;
// - etat() (core/des3d/index.js) : pas de WebGL 2 → 'absent' ; appareil mesuré trop lent → 'lent' pendant 30 jours ;
//   « Réessayer la 3D » (oublierLenteur) → 'ok' ;
// - momentDe : grand moment au plus un par minute et par personne, réglage « un simple éclat », animations coupées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wants3d, momentDe, MOMENT_GAP_MS } from '../../web/src/views/_des-logic.js';

test('repli : les dés 3D seulement avec le réglage, des animations normales et un jet tiré par l’appli', () => {
  assert.equal(wants3d({}, { motion: 'normal', roll: {} }), true, 'par défaut : 3D');
  assert.equal(wants3d(), true, 'sans argument : réglages par défaut');
  assert.equal(wants3d({ dice3d: false }, { motion: 'normal' }), false, 'réglage « Dés en 3D » coupé');
  assert.equal(wants3d({ diceAnim: false }, { motion: 'normal' }), false, 'animation des dés coupée');
  for (const motion of ['reduced', 'none']) assert.equal(wants3d({}, { motion }), false, `animations ${motion} : dés dessinés`);
  assert.equal(wants3d({}, { motion: 'normal', roll: { physical: true } }), false, 'vrais dés : rien ne roule en 3D');
});

/** Charge un exemplaire neuf du lecteur 3D (son état « WebGL 2 présent ? » est gardé une fois par module). */
async function lecteurNeuf(webgl2) {
  const stock = new Map();
  globalThis.localStorage = { getItem: (k) => (stock.has(k) ? stock.get(k) : null), setItem: (k, v) => stock.set(k, String(v)), removeItem: (k) => stock.delete(k) };
  globalThis.document = { createElement: () => ({ getContext: (t) => (t === 'webgl2' && webgl2 ? { getExtension: () => null } : null) }) };
  const m = await import(`../../web/src/core/des3d/index.js?essai=${Math.random()}`);
  return { m, stock };
}

test('repli : sans WebGL 2, « absent » ; appareil jugé lent, « lent » pendant 30 jours, puis de nouveau la 3D', async (t) => {
  const avant = { document: globalThis.document, localStorage: globalThis.localStorage };
  t.after(() => { globalThis.document = avant.document; globalThis.localStorage = avant.localStorage; });
  {
    const { m } = await lecteurNeuf(false);
    assert.equal(m.etat(), 'absent');
  }
  const { m, stock } = await lecteurNeuf(true);
  assert.equal(m.etat(), 'ok');
  stock.set('gdg.des3d.lent', String(Date.now() - 2 * 86400000));
  assert.equal(m.etat(), 'lent', 'mesuré lent il y a deux jours : dés dessinés');
  m.oublierLenteur();
  assert.equal(m.etat(), 'ok', '« Réessayer la 3D »');
  stock.set('gdg.des3d.lent', String(Date.now() - 31 * 86400000));
  assert.equal(m.etat(), 'ok', 'au bout de 30 jours, la 3D est retentée');
  // un jet sans graine (ancien jet, vrais dés) ne roule pas : la carte dessinée garde la main
  assert.equal(m.jouer({ id: 'x', faces: [] }), null);
  assert.equal(m.rejouer('inconnu', { chercher: () => null }), null);
});

test('grands moments : critique en grand, au plus un par minute et par personne, sinon un simple éclat', () => {
  const now = 1_000_000_000;
  assert.equal(momentDe({ crit: true }, { now, lastAt: 0 }), 'full');
  assert.equal(momentDe({ fumble: true }, { now, lastAt: 0 }), 'full', 'l’échec critique a aussi le sien');
  assert.equal(momentDe({ crit: true }, { now, lastAt: now - MOMENT_GAP_MS + 1000 }), 'flash', 'moins d’une minute après le précédent');
  assert.equal(momentDe({ crit: true }, { now, lastAt: now - MOMENT_GAP_MS }), 'full', 'une minute pile après');
  assert.equal(momentDe({ crit: true }, { now, prefs: { diceMoments: 'flash' } }), 'flash', 'réglage « Un simple éclat »');
  assert.equal(momentDe({ crit: true }, { now, motion: 'none' }), 'none', 'animations coupées : rien (la phrase reste)');
  assert.equal(momentDe({ crit: true }, { now, motion: 'reduced' }), 'full', 'animations réduites : la version figée du grand moment');
  assert.equal(momentDe({ nat20: true }, { now }), 'flash', '20 naturel hors attaque : un éclat');
  assert.equal(momentDe({ nat1: true }, { now }), 'flash');
  assert.equal(momentDe({}, { now }), 'none');
});

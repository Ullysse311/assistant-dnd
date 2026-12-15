// 4.3 (cure du socle) : ce qui n'agit que dans une campagne quitte le socle pour le noyau de campagne (src/noyau.js) ; le
// socle garde des points d'extension qui ne font rien sans lui. Effets visuels des gestes (core/motion-retours.js),
// version de règles de la campagne (shell.hooks.regles), en-têtes des écrans publics (views/_entree.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { feedback, setEffets, afterRender, setVibrate } from '../../web/src/core/motion.js';
import { effet, hpChanges, installRetours } from '../../web/src/core/motion-retours.js';

const src = (f) => fs.readFileSync(new URL(`../../web/src/${f}`, import.meta.url), 'utf8');

/** Faux élément de PV : compte les animations Web lancées dessus. */
const pv = (id, v) => ({ dataset: { mvtHp: id, mvtV: String(v) }, n: 0, animate() { this.n++; return null; } });
/** Faux document : réglage « Animations » et éléments [data-mvt-hp] rendus. */
function fauxDocument(motion, els) {
  return { documentElement: { dataset: { motion } }, querySelectorAll: (sel) => (sel === '[data-mvt-hp]' ? els : []), querySelector: () => null };
}

test('feedback (4.3) : vibration et son au socle, effet visuel confié au noyau (setEffets), rien sans lui', () => {
  setVibrate(false);
  const vus = [];
  setEffets(null);
  assert.doesNotThrow(() => feedback('seal', { sound: false }));
  setEffets((kind, o) => vus.push([kind, o.el]));
  const el = {};
  feedback('damage', { el, sound: false });
  feedback('rest', { sound: false });
  assert.deepEqual(vus, [['damage', el], ['rest', undefined]]);
  setEffets('pas une fonction');
  feedback('heal', { el, sound: false });
  assert.equal(vus.length, 2);
  setEffets(null);
});

test('motion-retours : PV qui baissent → secousse et lueur, qui montent → halo ; rien au premier rendu ni sans animations', () => {
  const avant = globalThis.document;
  try {
    const a = pv('perso-1', 10);
    globalThis.document = fauxDocument('reduced', [a]);
    hpChanges(globalThis.document); // premier rendu : valeur retenue, aucun effet
    assert.equal(a.n, 0);
    const b = pv('perso-1', 7);
    globalThis.document = fauxDocument('reduced', [b]);
    hpChanges(globalThis.document); // baisse : lueur rouge (version réduite : sans secousse)
    assert.equal(b.n, 1);
    const c = pv('perso-1', 9);
    hpChanges(fauxDocument('reduced', [c])); // hausse : halo vert (version réduite : un fondu)
    assert.equal(c.n, 1);
    const d = pv('perso-1', 2);
    globalThis.document = fauxDocument('none', [d]);
    hpChanges(globalThis.document); // « Animations : aucune » : rien
    assert.equal(d.n, 0);
    // effet direct : un geste sans élément visé ne fait rien (et ne lève pas)
    assert.doesNotThrow(() => { effet('damage', {}); effet('heal', {}); effet('seal', {}); effet('inconnu', {}); });
  } finally { globalThis.document = avant; }
});

test('installRetours : une seule fois, branche feedback et la passe des PV après chaque rendu', () => {
  const avant = globalThis.document;
  try {
    setVibrate(false);
    installRetours();
    installRetours();
    const e1 = pv('pnj-9', 20);
    globalThis.document = fauxDocument('reduced', [e1]);
    afterRender(globalThis.document);
    const e2 = pv('pnj-9', 12);
    globalThis.document = fauxDocument('reduced', [e2]);
    afterRender(globalThis.document);
    assert.equal(e2.n, 1, 'une seule passe des PV (installée une fois)');
    const cible = pv('x', 0);
    feedback('damage', { el: cible, sound: false });
    assert.equal(cible.n, 1, 'feedback passe par les effets du noyau');
  } finally { globalThis.document = avant; setEffets(null); }
});

test('frontières du socle (4.3) : présence, bandeau, effets de campagne et version de règles posés par le noyau', () => {
  const main = src('main.js'), noyau = src('noyau.js'), app = src('core/app.js'), shell = src('core/shell.js'), motion = src('core/motion.js');
  assert.doesNotMatch(main, /import '\.\/views\/_presence\.js'/);
  assert.match(noyau, /import '\.\/views\/_presence\.js'/);
  // le socle n'importe plus ces modules : il passe par des points d'extension que le noyau remplit
  assert.doesNotMatch(shell, /from '\.\/hud\.js'/);
  assert.doesNotMatch(app, /from '\.\/ruleset\.js'|from '\.\/motion-lumiere\.js'/);
  assert.doesNotMatch(motion, /from '\.\/motion-(lumiere|encre|tableau|retours)\.js'/);
  assert.match(shell, /hud: null, regles: null \}/);
  assert.match(app, /shell\.hooks\.regles\?\.campagne\(camp\?\.data\?\.settings, cid\)/);
  assert.match(noyau, /shellHooks\.hud = \{ html: hudHtml, character: hudCharacter, spaces: hudSpaces, ligne: hudLigne \}/);
  assert.match(noyau, /shellHooks\.regles = \{ campagne: setCampaignRuleset, resolveur: refResolver \}/);
  for (const f of ['installLight()', 'installTableau()', 'installRetours()', 'onAfterRender(() => relight())', 'onAfterRender((root) => inkPass(root))']) assert.ok(noyau.includes(f), f);
  // écrans publics : en-têtes de views/_entree.js, sans tirer views/_shared.js (thèmes, listes, formulaires)
  for (const v of ['login', 'invite', 'reset', 'oubli', 'courriel', 'desinscription']) {
    const s = src(`views/${v}.js`);
    assert.doesNotMatch(s, /from '\.\/_shared\.js'/, v);
  }
  assert.doesNotMatch(src('views/_entree.js'), /from '\.\/_shared\.js'/);
  assert.match(src('views/_shared.js'), /export \{ langSeg, authHead \} from '\.\/_entree\.js'/);
});

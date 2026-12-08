// 3.0 (lot 3, chantier gestes-panneaux : UX5 gestes tactiles, UX17 panneau latéral) : reconnaissance des gestes par des
// suites d'événements de pointeur simulées (seuils, annulation, conflit avec le défilement, appui long), tirer pour
// actualiser, onglet voisin, entrées du menu contextuel ; feuille de style rangée avec le noyau ; textes FR/EN.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  SEUILS, resister, seuilGlisser, creerReconnaisseur, tirage, ongletVoisin, seuilOnglets, auBord, itemsMenu, glisseAttrs,
} from '../../web/src/core/gestes-logique.js';
import parts from '../../web/src/i18n/parts/gestes-panneaux.js';

/** Joue une suite d'événements ; rend les décisions non nulles. */
const jouer = (rec, evs) => evs.map((e) => rec.feed(e)).filter(Boolean);
const glisser = (dxs, { y = 0, dt = 16, t0 = 0 } = {}) => [
  { type: 'down', x: 200, y: 100, t: t0 },
  ...dxs.map((d, i) => ({ type: 'move', x: 200 + d, y: 100 + (typeof y === 'function' ? y(i) : y), t: t0 + dt * (i + 1) })),
];

test('glisser une ligne : sous le seuil la ligne revient, au-delà l’action est validée', () => {
  const rec = creerReconnaisseur({ gauche: true, droite: true, largeur: 360 });
  const d1 = jouer(rec, [...glisser([-6, -14, -30, -50], { dt: 40 }), { type: 'up', x: 150, y: 100, t: 400 }]);
  assert.equal(d1[0].action, 'debut');
  assert.equal(d1[0].sens, 'gauche');
  assert.equal(d1.at(-1).action, 'retour', '50 px lentement : pas assez');
  const rec2 = creerReconnaisseur({ gauche: true, droite: true, largeur: 360 });
  const d2 = jouer(rec2, [...glisser([-12, -40, -80, -100], { dt: 60 }), { type: 'up', x: 100, y: 100, t: 400 }]);
  const suivis = d2.filter((d) => d.action === 'suivre');
  assert.ok(suivis.some((d) => d.franchi), 'le seuil est signalé une fois (vibration, bande « prête »)');
  assert.equal(suivis.filter((d) => d.franchi).length, 1);
  assert.deepEqual({ a: d2.at(-1).action, s: d2.at(-1).sens }, { a: 'valider', s: 'gauche' });
});

test('glisser rapide : validé même court ; sens sans geste : la ligne reste à zéro', () => {
  const rec = creerReconnaisseur({ droite: true, largeur: 360 });
  const d = jouer(rec, [...glisser([12, 30, 48], { dt: 16 }), { type: 'up', x: 250, y: 100, t: 64 }]);
  assert.equal(d.at(-1).action, 'valider', '50 px en 64 ms');
  assert.equal(d.at(-1).sens, 'droite');
  const r2 = creerReconnaisseur({ droite: true, largeur: 360 });
  const e = jouer(r2, [...glisser([14, 40, -20, -90], { dt: 50 }), { type: 'up', x: 110, y: 100, t: 300 }]);
  const last = e.filter((x) => x.action === 'suivre').at(-1);
  assert.equal(last.dx, 0, 'vers la gauche, rien n’est permis : la ligne ne part pas');
  assert.equal(e.at(-1).action, 'retour');
  // un côté non permis ne démarre jamais un glisser
  const r3 = creerReconnaisseur({ droite: true });
  assert.equal(jouer(r3, glisser([-20]))[0].action, 'abandon');
});

test('conflit avec le défilement : un geste vertical est rendu au navigateur', () => {
  const rec = creerReconnaisseur({ gauche: true, droite: true, appuiLong: true });
  const d = jouer(rec, glisser([3, 4], { y: (i) => (i + 1) * 12 }));
  assert.equal(d[0].action, 'armer');
  assert.equal(d.at(-1).action, 'abandon');
  assert.equal(rec.etat, 'defile');
  assert.equal(rec.feed({ type: 'timer' }), null, 'plus d’appui long après un défilement');
  assert.equal(rec.feed({ type: 'move', x: 100, y: 100, t: 200 }), null, 'plus rien ensuite');
  // en diagonale proche de 45° : défilement aussi (ratio 1,4)
  const r2 = creerReconnaisseur({ gauche: true, droite: true });
  assert.equal(jouer(r2, glisser([-15], { y: 12 }))[0].action, 'abandon');
  // tremblement sous la pente : rien n'est décidé
  const r3 = creerReconnaisseur({ gauche: true, droite: true });
  assert.deepEqual(jouer(r3, glisser([4, -5, 6], { y: 3 })), []);
  assert.equal(r3.etat, 'attente');
});

test('annulation (pointercancel) : la ligne revient, rien n’est lancé', () => {
  const rec = creerReconnaisseur({ gauche: true });
  jouer(rec, glisser([-20, -90]));
  assert.equal(rec.feed({ type: 'cancel' }).action, 'retour');
  const r2 = creerReconnaisseur({ gauche: true, appuiLong: true });
  r2.feed({ type: 'down', x: 0, y: 0, t: 0 });
  assert.equal(r2.feed({ type: 'cancel' }).action, 'abandon');
});

test('appui long : après la minuterie sans mouvement ; le clic qui suit est absorbé ; un simple toucher passe', () => {
  const rec = creerReconnaisseur({ appuiLong: true });
  const arm = rec.feed({ type: 'down', x: 10, y: 10, t: 0 });
  assert.deepEqual(arm, { action: 'armer', delai: SEUILS.appuiLong });
  assert.equal(rec.feed({ type: 'move', x: 14, y: 12, t: 100 }), null, 'sous la pente');
  assert.equal(rec.feed({ type: 'timer' }).action, 'appui-long');
  assert.equal(rec.feed({ type: 'up', x: 14, y: 12, t: 600 }).action, 'avaler');
  const tap = creerReconnaisseur({ appuiLong: true });
  tap.feed({ type: 'down', x: 0, y: 0, t: 0 });
  assert.equal(tap.feed({ type: 'up', x: 0, y: 0, t: 90 }).action, 'tap');
  // sans appui long permis : pas de minuterie
  assert.equal(creerReconnaisseur({ gauche: true }).feed({ type: 'down', x: 0, y: 0, t: 0 }), null);
  assert.ok(SEUILS.appuiLong > 480, 'l’aperçu des règles (480 ms) garde la priorité sur ses cibles');
});

test('élastique, seuils, tirer pour actualiser', () => {
  assert.equal(resister(100), 100);
  assert.ok(resister(400) < 210 && resister(400) > 140);
  assert.equal(resister(-400), -resister(400));
  assert.ok(resister(1e6) <= SEUILS.course * 1.5);
  assert.equal(seuilGlisser(360), 72);
  assert.equal(seuilGlisser(150), 52.5);
  assert.equal(seuilGlisser(50), 40);
  assert.equal(seuilGlisser(0), 40);
  assert.deepEqual(tirage(0), { y: 0, pret: false, part: 0 });
  assert.equal(tirage(40).pret, false);
  const t = tirage(140);
  assert.equal(t.pret, true);
  assert.equal(t.part, 1);
  assert.ok(tirage(5000).y <= SEUILS.tirerMax);
  assert.ok(tirage(-50).y === 0);
});

test('onglets : voisin, bords, seuil, bord de l’écran', () => {
  assert.equal(ongletVoisin(4, 1, 'gauche'), 2, 'le doigt part vers la gauche : l’onglet suivant');
  assert.equal(ongletVoisin(4, 1, 'droite'), 0);
  assert.equal(ongletVoisin(4, 3, 'gauche'), null, 'dernier onglet');
  assert.equal(ongletVoisin(4, 0, 'droite'), null);
  assert.equal(ongletVoisin(1, 0, 'gauche'), null);
  assert.equal(ongletVoisin(4, -1, 'gauche'), null, 'pas d’onglet courant');
  assert.equal(seuilOnglets(390), 98);
  assert.equal(seuilOnglets(200), SEUILS.onglets);
  assert.equal(auBord(10, 390), true);
  assert.equal(auBord(380, 390), true);
  assert.equal(auBord(200, 390), false);
  // glisser entre onglets avec le même reconnaisseur (seuil imposé)
  const rec = creerReconnaisseur({ gauche: true, droite: false, seuil: seuilOnglets(390) });
  const d = jouer(rec, [...glisser([-20, -60, -110], { dt: 60 }), { type: 'up', x: 90, y: 100, t: 300 }]);
  assert.equal(d.at(-1).action, 'valider');
});

test('menu contextuel : sans doublon, borné, « toujours » gardé à la fin', () => {
  const base = [{ label: 'Dégâts' }, { label: '  dégâts ' }, { label: '' }, { label: 'Soins' }, { label: 'Annuler : PV', toujours: true }];
  assert.deepEqual(itemsMenu(base).map((x) => x.label), ['Dégâts', 'Soins', 'Annuler : PV']);
  const many = Array.from({ length: 20 }, (_, i) => ({ label: `E${i}` }));
  const out = itemsMenu([...many, { label: 'Annuler', toujours: true }]);
  assert.equal(out.length, SEUILS.menuMax);
  assert.equal(out.at(-1).label, 'Annuler');
  assert.equal(out[0].label, 'E0');
  assert.deepEqual(itemsMenu(null), []);
});

test('attributs d’une ligne glissable : échappés, côtés facultatifs', () => {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const a = glisseAttrs(esc, { g: { a: 'cb-glisse-dmg', lib: 'Dégâts "x"', ic: 'sword', ton: 'bad' } });
  assert.match(a, /data-glisse-g="cb-glisse-dmg"/);
  assert.match(a, /data-glisse-g-lib="Dégâts &quot;x&quot;"/);
  assert.match(a, /data-glisse-g-ton="bad"/);
  assert.ok(!a.includes('data-glisse-d'));
  assert.equal(glisseAttrs(esc, {}), '');
  assert.equal(glisseAttrs(esc, { d: { lib: 'sans action' } }), '');
});

test('textes : mêmes clés en français et en anglais, aucune vide, glossaire', () => {
  const fr = Object.keys(parts.fr).sort();
  assert.deepEqual(fr, Object.keys(parts.en).sort());
  for (const k of fr) { assert.ok(parts.fr[k].trim() && parts.en[k].trim(), k); }
  const tout = Object.values(parts.fr).join(' ');
  assert.ok(!/séance|soirée/i.test(tout), 'glossaire : « session »');
  for (const k of ['gp.menu.beside', 'gp.menu.window', 'gp.menu.copyLink', 'gp.wiki.publish']) assert.ok(parts.fr[k].length <= 40, k);
});

test('feuille de style : chaque règle vise une classe gp-… (rangée avec le noyau, le socle ne grossit pas)', () => {
  const css = fs.readFileSync(new URL('../../web/src/styles/gestes.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@keyframes[^{]+\{(?:[^{}]*\{[^}]*\})*\s*\}/g, '').replace(/@(media|supports)[^{]+\{/g, '');
  const sels = [...css.matchAll(/([^{}@;]+)\{/g)].map((m) => m[1].trim()).filter((s) => s && !s.startsWith('@') && !/^(from|to|\d+%)/.test(s));
  assert.ok(sels.length > 20);
  for (const s of sels) for (const part of s.split(',')) assert.match(part, /\.gp-[\w-]+/, part.trim());
  assert.ok(!/#[0-9a-f]{3,8}\b/i.test(css), 'aucune couleur en dur');
});

/* 4.3 (plans-peuples) : logique pure de « Peupler ce donjon » (shared/peuplement.js) et de « Remplir les Marches »
   (shared/points-interet.js) : gabarits originaux bilingues (six à dix par milieu, anglais sans français), tirages
   déterministes pour une graine, rencontres dans le budget du groupe pour chaque version de règles, chambres d'une grotte
   sur le sol et sans chevauchement, lieux sous le brouillard, loin des repères posés et des villages. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { frenchLeaks } from '../server/mcp-helpers.js';
import { NOMS, DETAILS, SALLES, PHRASES, CARDINAUX, DIRECTIONS, TERRAINS, LIEUX, GENRES_LIEU, MILIEUX } from '../../shared/peuplement-gabarits.js';
import { peupler, retirerSalle, poolMilieu, chambresGrotte, salleValide, texteTresor, lignesDe, bilan, milieuDefaut, PEUPLE_LIMITS } from '../../shared/peuplement.js';
import { proposerPoints, secteur, POINTS_LIMITS } from '../../shared/points-interet.js';
import { generate } from '../../shared/mapgen.js';
import { roomCells, isWalk, featMask, FEAT, cellDistance } from '../../shared/mapdata.js';
import { budgetTable, partyBudget } from '../../shared/encounters.js';
import { regionOf } from '../../shared/region.js';
import { trapsOf } from '../../shared/traps.js';
import { RULESETS } from '../../shared/rulesets.js';

const read = (dir, f) => JSON.parse(fs.readFileSync(new URL(`../../web/data/${dir ? `${dir}/` : ''}${f}`, import.meta.url), 'utf8'));
const table = budgetTable(read('', 'srd-regles.json'));
const monstres = read('', 'srd-monstres.json');
const objets = read('', 'srd-objets.json');
const pieges = trapsOf('2024').map((t) => ({ ...t, ref: `srd:${t.id}` }));
const donjon = generate({ type: 'dungeon', cols: 40, rows: 30, seed: 'essai' });
const base = (o = {}) => ({ salles: donjon.rooms, milieu: 'crypte', graine: 'g1', lang: 'fr', niveaux: [3, 3, 4, 3], table, monstres, objets, pieges, ...o });
const ACCENTS = /[àâäçéèêëîïôöùûüœæ«»]/i;

test('gabarits : originaux, bilingues, six à dix salles par milieu, sept lieux par genre, anglais sans français', () => {
  assert.deepEqual(MILIEUX, ['crypte', 'grotte', 'repaire', 'ruine']);
  const paires = [];
  const paire = (p, ou) => { assert.ok(Array.isArray(p) && p.length === 2 && p[0] && p[1], ou); paires.push([p, ou]); };
  for (const m of MILIEUX) {
    assert.ok(SALLES[m].length >= 6 && SALLES[m].length <= 10, `${m} : ${SALLES[m].length} gabarits`);
    assert.equal(NOMS[m].length, 6);
    for (const t of SALLES[m]) {
      for (const k of ['nom', 'lire', 'note']) paire(t[k], `${m}.${k}`);
      assert.ok(['odeur', 'bruit', 'trace'].includes(t.slot));
    }
    assert.equal(new Set(SALLES[m].map((t) => t.nom[0])).size, SALLES[m].length, `${m} : noms distincts`);
    for (const p of NOMS[m]) paire(p, `${m}.donjon`);
    for (const k of ['odeur', 'bruit', 'trace']) { assert.equal(DETAILS[m][k].length, 6); for (const p of DETAILS[m][k]) paire(p, `${m}.${k}`); }
  }
  for (const k of Object.keys(PHRASES)) { paire(PHRASES[k], `phrase.${k}`); assert.ok(PHRASES[k].every((x) => x.includes(`{${k}}`))); }
  for (const p of Object.values(CARDINAUX)) paire(p, 'cardinal');
  assert.equal(DIRECTIONS.length, 8);
  for (const p of DIRECTIONS) paire(p, 'direction');
  for (const p of Object.values(TERRAINS)) paire(p, 'terrain');
  for (const k of GENRES_LIEU) {
    assert.equal(LIEUX[k].length, 7, k);
    for (const l of LIEUX[k]) {
      for (const f of ['nom', 'desc', 'secret', 'rumeur']) paire(l[f], `${k}.${f}`);
      assert.ok(l.desc.every((x) => x.includes('{terrain}')), `${k} : {terrain}`);
      assert.ok(l.rumeur.every((x) => x.includes('{dir}')), `${k} : {dir}`);
    }
  }
  for (const [[fr, en], ou] of paires) {
    assert.ok(!ACCENTS.test(en), `${ou} : accent dans l’anglais « ${en} »`);
    assert.deepEqual(frenchLeaks(en), [], `${ou} : français dans l’anglais « ${en} »`);
    if (fr.includes(' ')) assert.notEqual(fr, en, `${ou} : traduit`); // un mot seul peut être le même (Columbarium)
  }
});

test('monstres d’un milieu : au moins six pour chaque version de règles, jamais de fiche masquée', () => {
  for (const rs of Object.values(RULESETS)) {
    const mons = read(rs.data, 'srd-monstres.json');
    for (const m of MILIEUX) assert.ok(poolMilieu(mons, m).length >= 6, `${rs.id} ${m} : ${poolMilieu(mons, m).length}`);
  }
  assert.ok(poolMilieu(monstres, 'crypte').every((m) => /undead/i.test(m.ty)), 'crypte : morts-vivants');
  assert.ok(poolMilieu(monstres, 'repaire').some((m) => /goblin/i.test(m.n)), 'repaire : gobelins');
  const cache = monstres.map((m) => ({ ...m, statsHidden: true }));
  assert.equal(poolMilieu(cache, 'crypte').length, 0);
  assert.equal(milieuDefaut({ type: 'cave' }), 'grotte');
  assert.equal(milieuDefaut({ type: 'dungeon' }), 'crypte');
  assert.equal(milieuDefaut(undefined), 'crypte');
});

test('peupler : déterministe, entrée calme, fond gardé, noms uniques, rencontres dans le budget', () => {
  const a = peupler(base());
  assert.deepEqual(peupler(base()), a, 'même graine, même proposition');
  assert.notDeepEqual(peupler(base({ graine: 'g2' })).salles.map((s) => s.nom), a.salles.map((s) => s.nom));
  assert.notDeepEqual(peupler(base({ milieu: 'ruine' })).salles.map((s) => s.nom), a.salles.map((s) => s.nom));
  assert.equal(a.salles.length, donjon.rooms.length);
  assert.ok(NOMS.crypte.some((p) => p[0] === a.nom));
  assert.equal(a.salles[0].role, 'entree');
  assert.ok(!a.salles[0].rencontre && !a.salles[0].piege);
  const fond = a.salles.find((s) => s.role === 'fond');
  assert.ok(fond && fond.rencontre && fond.tresor?.kind === 'hoard');
  assert.equal(new Set(a.salles.map((s) => s.nom)).size, a.salles.length);
  const budget = partyBudget(table, [3, 3, 4, 3]);
  for (const s of a.salles) {
    assert.ok(s.nom.length <= PEUPLE_LIMITS.nom && s.lire.length <= PEUPLE_LIMITS.texte);
    assert.ok(!/\{(odeur|bruit|trace)\}/.test(s.lire), 'emplacements remplis');
    if (s.rencontre) {
      assert.ok(s.rencontre.xp <= budget.high, `${s.rencontre.xp} XP au plus le budget élevé`);
      assert.deepEqual(bilan(s.rencontre.lignes, budget), { xp: s.rencontre.xp, diff: s.rencontre.diff });
    }
    if (s.piege) assert.ok(pieges.some((t) => t.ref === s.piege.ref) && Number.isInteger(s.piege.tier));
  }
  // en anglais : rien de français dans les textes (noms de monstres et d'objets anglais compris)
  const en = peupler(base({ lang: 'en', milieu: 'repaire' }));
  for (const s of en.salles) {
    const t = [s.nom, s.lire, s.note, s.tresor?.texte || '', ...(s.rencontre?.lignes || []).map((l) => l.name)].join(' ');
    assert.ok(!ACCENTS.test(t), t);
  }
  // options : sans rencontre, sans piège, sans trésor
  const vide = peupler(base({ options: { rencontres: false, pieges: false, tresors: false } }));
  assert.ok(vide.salles.every((s) => !s.rencontre && !s.piege && !s.tresor));
  // une salle « gardée » (fiche déjà remplie) reste telle quelle
  const garde = peupler(base({ salles: donjon.rooms.map((r, k) => (k === 2 ? { ...r, garde: true } : r)) }));
  assert.deepEqual(Object.keys(garde.salles[2]).sort(), ['garde', 'geo', 'k', 'room', 'tour']);
});

test('noms répétés : orientés (nord, sud…) quand il y a plus de salles que de gabarits', () => {
  const salles = [];
  for (let i = 0; i < 24; i++) salles.push({ x: (i % 6) * 6, y: Math.floor(i / 6) * 6, w: 4, h: 4 });
  const p = peupler(base({ salles }));
  assert.equal(new Set(p.salles.map((s) => s.nom)).size, 24);
  assert.ok(p.salles.some((s) => / (nord|sud|est|ouest)( \(\d+\))?$/.test(s.nom)), 'suffixe cardinal');
  const en = peupler(base({ salles, lang: 'en' }));
  assert.ok(en.salles.some((s) => /^(North|South|East|West) /.test(s.nom)));
});

test('retirer une salle : nouveau tour, textes gardés, déterministe', () => {
  const a = peupler(base());
  const pool = poolMilieu(monstres, 'crypte');
  const c = { pool, parId: new Map(pool.map((m) => [m.id, m])), budget: partyBudget(table, [3, 3, 4, 3]), niveau: 3, objets, pieges, lang: 'fr' };
  const k = a.salles[3].k;
  const r1 = retirerSalle(a, k, c);
  assert.equal(r1.tour, 1);
  assert.deepEqual([r1.nom, r1.lire, r1.note], [a.salles[3].nom, a.salles[3].lire, a.salles[3].note]);
  assert.deepEqual(retirerSalle(a, k, c), r1);
  assert.equal(retirerSalle(a, 999, c), null);
});

test('lignes et trésor : noms dans la langue, bornes, pièces françaises', () => {
  const parId = new Map(monstres.map((m) => [m.id, m]));
  const gob = monstres.find((m) => m.n === 'Goblin Warrior') || monstres.find((m) => /goblin/i.test(m.n));
  const l = lignesDe([{ srd: gob.id, count: 99 }, { srd: 'inconnu', count: 1 }], parId, 'fr');
  assert.equal(l.length, 1);
  assert.equal(l[0].count, PEUPLE_LIMITS.compte);
  assert.equal(l[0].name, gob.fr || gob.n);
  assert.equal(lignesDe([{ srd: gob.id }], parId, 'en')[0].name, gob.n);
  const t = { coins: { gp: 12, sp: 30 }, gems: [], art: [], magic: [{ n: 'Potion of Healing', fr: 'Potion de soins' }], total: 15 };
  assert.equal(texteTresor(t, 'fr'), '12 po, 30 pa · Potion of Healing (Potion de soins)');
  assert.equal(texteTresor(t, 'en'), '12 gp, 30 sp · Potion of Healing');
});

test('grotte : chambres sur le sol, sans chevauchement, l’entrée sur l’escalier, déterministes', () => {
  const gg = generate({ type: 'cave', cols: 40, rows: 30, seed: 'essai' }); // le modèle porte sa grille (gridInfo)
  const plan = gg.cells;
  const ch = chambresGrotte(gg, plan, { graine: 'antre' });
  assert.ok(ch.length >= 3 && ch.length <= 16, String(ch.length));
  assert.deepEqual(chambresGrotte(gg, plan, { graine: 'antre' }), ch);
  for (const [i, a] of ch.entries()) {
    assert.ok(a.w <= 5 && a.h <= 5);
    assert.ok(salleValide(gg, plan, a), 'sur le sol');
    for (const b of ch.slice(i + 1)) assert.ok(!(a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y), 'sans chevauchement');
  }
  assert.ok(roomCells(gg, ch[0]).some((i) => isWalk(plan[i])));
  assert.equal(salleValide(gg, plan, { x: 0, y: 0, w: 0, h: 1 }), false);
  assert.deepEqual(chambresGrotte(gg, '#'.repeat(gg.n), {}), []);
});

test('secteur : huit directions sans trigonométrie', () => {
  assert.deepEqual([[0, -5], [4, -4], [5, 0], [4, 4], [0, 5], [-4, 4], [-5, 0], [-4, -4], [0, 0]].map(([x, y]) => secteur(x, y)), [0, 1, 2, 3, 4, 5, 6, 7, 0]);
  assert.equal(secteur(10, -1), 2, 'presque à l’est');
});

test('Remplir les Marches : lieux sous le brouillard, sur la terre ferme, hors village et loin des repères', () => {
  const gg = generate({ type: 'hex', cols: 12, rows: 10, seed: 'marches' });
  const { cells, feat } = gg;
  assert.equal(feat.length, gg.n);
  const rev = 'h'.repeat(gg.n).split('');
  for (let i = 0; i < 12; i++) rev[i] = 'r'; // première ligne déjà explorée
  const reg = regionOf({}, gg.n);
  const o = { g: gg, cells, feat, rev: rev.join(''), reg, graine: 'm1', nombre: 5, lang: 'fr', niveaux: [3, 3, 3], table, monstres, objets, pris: new Set([60]), ext: { w: 600, h: 400 } };
  const pts = proposerPoints(o);
  assert.deepEqual(proposerPoints(o), pts, 'déterministe');
  assert.ok(pts.length >= 3 && pts.length <= POINTS_LIMITS.nombre);
  for (const p of pts) {
    assert.ok('pfhms'.includes(cells[p.i]), `terre ferme : ${cells[p.i]}`);
    assert.notEqual(rev[p.i], 'r', 'sous le brouillard');
    assert.ok(!(featMask(feat[p.i]) & FEAT.village), 'hors village');
    assert.ok(cellDistance(gg, p.i, 60) > 1, 'loin du repère posé');
    assert.ok(GENRES_LIEU.includes(p.genre));
    assert.ok(!/\{(terrain|dir)\}/.test(`${p.desc} ${p.rumeur}`));
    if (p.genre === 'antre') assert.ok(p.rencontre?.lignes.length, 'un antre a ses habitants');
    if (p.genre === 'sanctuaire') assert.equal(p.tresor, undefined);
  }
  for (const [i, a] of pts.entries()) for (const b of pts.slice(i + 1)) assert.ok(cellDistance(gg, a.i, b.i) >= POINTS_LIMITS.ecart, 'écartés');
  assert.equal(new Set(pts.map((p) => p.genre)).size, Math.min(3, pts.length), 'genres variés');
  const en = proposerPoints({ ...o, lang: 'en' });
  assert.deepEqual(en.map((p) => p.i), pts.map((p) => p.i), 'mêmes cases dans les deux langues');
  for (const p of en) assert.deepEqual(frenchLeaks(`${p.nom} ${p.desc} ${p.secret} ${p.rumeur}`), []);
  // tout exploré : rien à proposer
  assert.deepEqual(proposerPoints({ ...o, rev: 'r'.repeat(gg.n) }), []);
});

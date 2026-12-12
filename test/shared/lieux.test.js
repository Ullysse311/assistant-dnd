// 4.0 (chantier lieux-batiments) : générateur de bâtiments (shared/lieux.js) : reproductible par graine, chaque case
// libre atteignable depuis l'entrée, portes sur des murs (jamais au bord ni dans la roche), aucun meuble devant une porte,
// niveaux reliés par des passages alignés, limites du plan, durée ; branchement dans generate() et regenMerge() de
// shared/mapgen.js (nouvelle génération qui garde les retouches et les liens entre niveaux) ; cases de l'entrée.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { genererBatiment, genererEtage, genDe, relierEtages, verifierNiveau, casesEntree, caseRepere, fusionnerPlan, TYPES_BATIMENT, VARIANTES, TAILLES, OPTIONS_TYPE, DUREE_MAX_MS } from '../../shared/lieux.js';
import { generate, modelToData, regenMerge } from '../../shared/mapgen.js';
import { decodeMap, validateMapData, projectMapData } from '../../shared/mapdata.js';
import { PLAN_LIMITS, MOBILIER, decodePlan, validatePlan, edgeBlocksMove } from '../../shared/plan.js';

const tous = () => TYPES_BATIMENT.flatMap((type) => VARIANTES[type].flatMap((variante) => TAILLES.map((taille) => ({ type, variante, taille }))));
const boite = (it) => {
  const d = MOBILIER[it.t] || { w: 1, h: 1 };
  const w = it.w || d.w || 1, h = it.h || d.h || 1;
  return (it.rot === 90 || it.rot === 270) ? { c: it.c, r: it.r, w: h, h: w } : { c: it.c, r: it.r, w, h };
};

test('lieux : même graine, même bâtiment ; autre graine, autre plan', () => {
  for (const p of [{ type: 'taverne', variante: 'auberge', taille: 'l' }, { type: 'boutique', variante: 'forge', taille: 's' }, { type: 'temple', variante: 'temple', taille: 'm' }]) {
    const a = genererBatiment({ ...p, graine: 'grimoire', b: 'b1' });
    const b = genererBatiment({ ...p, graine: 'grimoire', b: 'b1' });
    assert.deepEqual(a, b, `${p.type}/${p.variante} : reproductible`);
    const c = genererBatiment({ ...p, graine: 'autre', b: 'b1' });
    assert.notDeepEqual(c.niveaux.map((x) => x.model.plan), a.niveaux.map((x) => x.model.plan), 'autre graine → autre plan');
  }
});

test('lieux : chaque type, variante et taille, options par défaut puis toutes : plans jouables et valides', () => {
  let n = 0;
  for (const p of tous()) {
    for (const opts of [undefined, Object.fromEntries(OPTIONS_TYPE[p.type].map((k) => [k, true]))]) {
      for (const graine of ['1', '2', 'tour-de-garde']) {
        const res = genererBatiment({ ...p, options: opts, graine, lang: n % 2 ? 'en' : 'fr' });
        const lbl = `${p.type}/${p.variante}/${p.taille}/${graine}${opts ? '/tout' : ''}`;
        assert.ok(res.niveaux.some((x) => x.n === 0), `${lbl} : un rez-de-chaussée`);
        for (const nv of res.niveaux) {
          const m = nv.model;
          // toute case libre est atteignable depuis le départ ; portes sur des murs ; aucun meuble devant une porte
          assert.deepEqual(verifierNiveau(m, nv.depart), [], `${lbl} niveau ${nv.n}`);
          // limites du plan, données de carte valides, projection joueur sans clé du MJ
          assert.ok(m.plan.items.length <= PLAN_LIMITS.items && m.plan.lights.length <= PLAN_LIMITS.lights, `${lbl} : limites du plan`);
          const data = modelToData(m, { fog: true });
          validateMapData(data);
          validatePlan(data.plan, m);
          const pl = decodePlan(data.plan, m);
          assert.equal(pl.items.length, m.plan.items.length, `${lbl} : plan enregistré en entier`);
          const vue = projectMapData(data, { gm: false });
          assert.ok(!('gen' in vue) && !('rooms' in vue), `${lbl} : générateur et salles réservés au MJ`);
          assert.equal(m.plan.etage.n, nv.n);
          assert.equal(m.gen.type, 'building');
          // chaque porte sépare deux cases praticables, dont une au moins dans une pièce
          for (const [o, s] of [['h', m.plan.eh], ['v', m.plan.ev]]) for (let k = 0; k < s.length; k++) {
            if (!'dls'.includes(s[k]) || s[k] === '_') continue;
            assert.ok(edgeBlocksMove(s[k]) || s[k] === 'o', `${lbl} : une porte fermée arrête le passage (${o}${k})`);
          }
        }
        n++;
      }
    }
  }
  assert.ok(n >= 140, `${n} bâtiments vérifiés`);
});

test('lieux : les niveaux sont reliés (escalier, échelle, trappe alignés) et `to` mène à la carte de l’autre niveau', () => {
  const res = genererBatiment({ type: 'taverne', variante: 'auberge', taille: 'm', options: { cave: true, etage: true, cour: true }, graine: 'escaliers', b: 'bx' });
  assert.deepEqual(res.niveaux.map((x) => x.n), [-1, 0, 1]);
  const par = Object.fromEntries(res.niveaux.map((x) => [x.n, x]));
  for (const [a, b] of [[0, -1], [-1, 0], [0, 1], [1, 0]]) {
    const it = par[a].model.plan.items.find((x) => x.id === `vers${b}`);
    assert.ok(it, `niveau ${a} : passage vers ${b}`);
    const ret = par[b].model.plan.items.find((x) => x.id === `vers${a}`);
    const A = boite(it), B = boite(ret);
    const recouvre = A.c < B.c + B.w && B.c < A.c + A.w && A.r < B.r + B.h && B.r < A.r + A.h;
    assert.ok(recouvre, `passage ${a} ↔ ${b} aligné`);
  }
  relierEtages(res.niveaux, { '-1': 'carteCave', 0: 'carteRdc', 1: 'carteEtage' });
  assert.equal(par[0].model.plan.items.find((x) => x.id === 'vers-1').to, 'carteCave');
  assert.equal(par[0].model.plan.items.find((x) => x.id === 'vers1').to, 'carteEtage');
  assert.equal(par[-1].model.plan.items.find((x) => x.id === 'vers0').to, 'carteRdc');
  // même bâtiment : identifiant commun, genre noté pour le dessin
  assert.ok(res.niveaux.every((x) => x.model.plan.etage.b === 'bx' && x.model.plan.etage.bat === 'taverne'));
});

test('lieux : une génération complète (le plus grand bâtiment, tous niveaux) tient sous la limite', () => {
  const p = { type: 'taverne', variante: 'auberge', taille: 'l', options: { cave: true, etage: true, cour: true } };
  genererBatiment({ ...p, graine: 'chauffe' });
  const durees = [];
  for (let k = 0; k < 7; k++) { const t0 = performance.now(); genererBatiment({ ...p, graine: `mesure-${k}` }); durees.push(performance.now() - t0); }
  durees.sort((a, b) => a - b);
  assert.ok(durees[3] < DUREE_MAX_MS, `médiane ${durees[3].toFixed(1)} ms (limite ${DUREE_MAX_MS} ms)`);
});

test('lieux : generate({ type: building }) rend le niveau demandé, sans changer les autres générateurs', () => {
  const res = genererBatiment({ type: 'boutique', variante: 'apothicaire', taille: 'm', options: { etage: true }, graine: 'g', b: 'bb', lang: 'en' });
  for (const nv of res.niveaux) {
    const m = generate(genDe(res, nv.n));
    assert.deepEqual(m, nv.model, `niveau ${nv.n} : même modèle par generate()`);
    assert.deepEqual(genererEtage(genDe(res, nv.n)), nv.model);
  }
  assert.equal(generate({ type: 'dungeon', cols: 30, rows: 20, seed: 's' }).gen.type, 'dungeon');
});

test('lieux : nouvelle génération qui garde un meuble ajouté à la main et les liens entre niveaux', () => {
  const res = genererBatiment({ type: 'taverne', variante: 'auberge', taille: 'm', graine: 'avant', b: 'bk' });
  relierEtages(res.niveaux, { '-1': 'cave1', 0: 'rdc1', 1: 'etage1' });
  const rdc = decodeMap(modelToData(res.niveaux.find((x) => x.n === 0).model));
  // le MJ pose un tonneau dans la rue (case libre), renomme l'étage
  const libre = casesEntree(rdc, res.entree, 30).at(-1);
  const c = libre % rdc.cols, r = (libre - c) / rdc.cols;
  rdc.plan.items.push({ id: 'o-mj', t: 'tonneau', c, r, nom: 'Tonneau du MJ' });
  rdc.plan.etage = { ...rdc.plan.etage, nom: 'Salle basse' };
  const next = generate({ ...rdc.gen, seed: 'apres' });
  const { m, kept } = regenMerge(rdc, next, 'items');
  assert.ok(m.plan.items.some((it) => it.id === 'o-mj' && it.c === c && it.r === r), 'meuble du MJ gardé');
  assert.equal(kept.items, 1);
  assert.equal(m.plan.items.find((it) => it.id === 'vers-1')?.to, 'cave1', 'lien vers la cave gardé');
  assert.equal(m.plan.items.find((it) => it.id === 'vers1')?.to, 'etage1', 'lien vers l’étage gardé');
  assert.equal(m.plan.etage.b, 'bk');
  assert.equal(m.plan.etage.nom, 'Salle basse');
  assert.equal(m.gen.seed, 'apres');
  // « tout remplacer » : seuls les liens entre niveaux restent
  const tout = regenMerge(rdc, next, 'none').m;
  assert.ok(!tout.plan.items.some((it) => it.id === 'o-mj'));
  assert.equal(tout.plan.items.find((it) => it.id === 'vers-1')?.to, 'cave1');
  // retouches des murs gardées avec « cases » (même grille)
  const mur = rdc.plan.eh.indexOf('_');
  const cur2 = { ...rdc, plan: { ...rdc.plan, eh: rdc.plan.eh.slice(0, mur) + 'w' + rdc.plan.eh.slice(mur + 1) } };
  const f = fusionnerPlan(cur2.plan, generate(rdc.gen).plan, next.plan, { cells: true, cols: rdc.cols, rows: rdc.rows });
  assert.equal(f.plan.eh[mur], 'w', 'mur ajouté à la main gardé');
  assert.ok(f.edges >= 1);
});

test('lieux : les jetons du groupe se posent dans la rue, devant l’entrée, sans franchir de porte', () => {
  for (const p of tous().filter((x, k) => k % 3 === 0)) {
    const res = genererBatiment({ ...p, graine: 'entree' });
    const m = res.niveaux.find((x) => x.n === 0).model;
    const cs = casesEntree(m, res.entree, 6);
    assert.equal(cs.length, 6, `${p.type}/${p.variante}/${p.taille} : six places`);
    assert.equal(cs[0], res.entree.r * m.cols + res.entree.c, 'la première est la case de l’entrée');
    const rooms = m.rooms;
    for (const i of cs) {
      const c = i % m.cols, r = (i - c) / m.cols;
      assert.notEqual(m.cells[i], '#');
      assert.ok(!rooms.some((x) => c >= x.x && c < x.x + x.w && r >= x.y && r < x.y + x.h && /^(Salle|Boutique|Common|Shop|Nef|Nave|Entrée|Hall)/.test(x.name) && r < res.entree.r - 1), `${i} dehors`);
    }
    // en rang sur la ligne de l'entrée, une case sur deux, à gauche puis à droite (les noms ne se chevauchent pas)
    const pos = cs.slice(0, 3).map((i) => [i % m.cols - res.entree.c, Math.floor(i / m.cols) - res.entree.r]);
    const dit = `${p.type}/${p.variante}/${p.taille} : ${JSON.stringify(pos)}`;
    assert.ok(pos.every(([dc, dr]) => dr === 0 && dc % 2 === 0), dit);
    assert.ok(pos.every(([dc], k) => !k || Math.abs(dc) >= Math.abs(pos[k - 1][0])), dit);
  }
});

test('lieux : le repère du lieu se pose dans la pièce d’entrée, sur une case libre, à côté du nom de la pièce (jamais dessus)', () => {
  for (const p of tous().filter((x, k) => k % 2 === 0)) {
    const res = genererBatiment({ ...p, graine: 'repere' });
    const m = res.niveaux.find((x) => x.n === 0).model;
    assert.ok(Number.isFinite(m.width) && Number.isFinite(m.height), 'dimensions de la carte');
    const i = caseRepere(m, res.entree);
    const dit = `${p.type}/${p.variante}/${p.taille}`;
    assert.ok(i >= 0, `${dit} : une case`);
    const c = i % m.cols, r = (i - c) / m.cols;
    // pièce d'entrée : celle qui est deux cases au-dessus de l'entrée ; château (pont, douves) : la première en remontant
    let salle = null;
    for (let rr = res.entree.r - 2; !salle && rr >= 0; rr--) salle = m.rooms.find((x) => res.entree.c >= x.x && res.entree.c < x.x + x.w && rr >= x.y && rr < x.y + x.h);
    assert.ok(c >= salle.x && c < salle.x + salle.w && r >= salle.y && r < salle.y + salle.h, `${dit} : dans la pièce d’entrée`);
    assert.ok(!m.plan.items.some((it) => MOBILIER[it.t]?.forme !== 'flat' && c >= boite(it).c && c < boite(it).c + boite(it).w && r >= boite(it).r && r < boite(it).r + boite(it).h), `${dit} : case libre`);
    const nom = m.labels.find((l) => l.k === 'p' && l.text === salle.name);
    if (nom) assert.ok(Math.abs((c + 0.5) * m.cell - nom.x) >= (nom.lw / 2) * m.cell || Math.abs((r + 0.5) * m.cell - nom.y) >= (nom.lh / 2) * m.cell, `${dit} : pas sur le nom`);
  }
});

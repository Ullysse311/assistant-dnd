// 4.0 (chantier lieux-chateau) : le château du générateur de bâtiments (shared/lieux-chateau.js branché dans
// shared/lieux.js), son contenu (views/_lieu-chateau.js), son dessin (views/_carte-chateau.js) et « Entrer » depuis une
// ville (views/_lieu-entrer.js presetBatiment). Reproductible ; chaque case libre atteignable ; niveaux reliés par des
// passages alignés et tous joignables depuis le rez-de-chaussée sans passage du MJ ; portes fermées, verrouillées et
// secrètes, meurtrières, herse, maçonnerie épaisse ; la vue des joueurs s'arrête aux portes fermées et ne trouve pas le
// passage secret ; limites, durée ; les autres types tirent exactement les mêmes plans qu'avant.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { genererBatiment, verifierNiveau, VARIANTES, TAILLES, DUREE_MAX_CHATEAU_MS } from '../../shared/lieux.js';
import { modelToData } from '../../shared/mapgen.js';
import { decodeMap, gridInfo, projectMapData, validateMapData, cellCenter } from '../../shared/mapdata.js';
import { PLAN_LIMITS, MOBILIER, MOBILIER_CATS, validatePlan } from '../../shared/plan.js';
import { computeSight } from '../../shared/vision.js';
import { srdTrap } from '../../shared/traps.js';
import { RULESETS } from '../../shared/rulesets.js';
import { encreDe, toutesEncres } from '../../shared/encres.js';
import { mapSvg } from '../../web/src/views/_carte-render.js';
import { contenuLieu, corpsLieu } from '../../web/src/views/_lieu-contenu.js';
import { CREATURES_CHATEAU, garnisonChateau, nomChateau, nomCreature } from '../../web/src/views/_lieu-chateau.js';
import { seeded } from '../../web/src/views/_mj-tables.js';
import partsChateau from '../../web/src/i18n/parts/lieux-chateau.js';
import partsVision from '../../web/src/i18n/parts/vision.js';

const TOUT = { cave: true, etage: true, cour: true };
const RIEN = { cave: false, etage: false, cour: false };
const boite = (it) => {
  const d = MOBILIER[it.t] || { w: 1, h: 1 };
  const w = it.w || d.w || 1, h = it.h || d.h || 1;
  return (it.rot === 90 || it.rot === 270) ? { c: it.c, r: it.r, w: h, h: w } : { c: it.c, r: it.r, w, h };
};
const recouvre = (A, B) => A.c < B.c + B.w && B.c < A.c + A.w && A.r < B.r + B.h && B.r < A.r + A.h;
const VERS = /^vers(-?\d+)[a-z]?$/;
const aretes = (m) => [...m.plan.eh, ...m.plan.ev].join('');

test('château : même graine, même château ; autre graine, autre plan', () => {
  for (const variante of VARIANTES.chateau) {
    const a = genererBatiment({ type: 'chateau', variante, taille: 'm', graine: 'grimoire', b: 'b1', options: TOUT });
    assert.deepEqual(genererBatiment({ type: 'chateau', variante, taille: 'm', graine: 'grimoire', b: 'b1', options: TOUT }), a, `${variante} : reproductible`);
    const c = genererBatiment({ type: 'chateau', variante, taille: 'm', graine: 'autre', b: 'b1', options: TOUT });
    assert.notDeepEqual(c.niveaux.map((x) => x.model.plan), a.niveaux.map((x) => x.model.plan), `${variante} : autre graine, autre plan`);
  }
});

test('château : trois variantes, trois tailles, trois jeux d’options : plans jouables, niveaux reliés et tous joignables', () => {
  let n = 0;
  for (const variante of VARIANTES.chateau) for (const taille of TAILLES) for (const options of [undefined, TOUT, RIEN]) for (const graine of ['1', 'grimoire', 'x9']) {
    const res = genererBatiment({ type: 'chateau', variante, taille, graine, options, lang: n % 2 ? 'en' : 'fr' });
    const lbl = `${variante}/${taille}/${graine}/${JSON.stringify(options || 'défaut')}`;
    const par = Object.fromEntries(res.niveaux.map((x) => [x.n, x]));
    assert.ok(par[0], `${lbl} : un rez-de-chaussée`);
    if (options === TOUT) {
      assert.ok(par[-1] && par[1], `${lbl} : souterrains et étage`);
      if (variante !== 'citadelle') assert.ok(par[2], `${lbl} : sommet du donjon (ou de la tour)`);
    }
    if (options === RIEN) assert.deepEqual(res.niveaux.map((x) => x.n), [0], `${lbl} : un seul niveau`);
    const vers = {};
    for (const nv of res.niveaux) {
      const m = nv.model;
      assert.deepEqual(verifierNiveau(m, nv.depart), [], `${lbl} niveau ${nv.n} : tout atteignable, portes sur des murs, rien devant une porte`);
      assert.ok(m.plan.items.length <= PLAN_LIMITS.items && m.plan.lights.length <= PLAN_LIMITS.lights, `${lbl} : limites du plan`);
      const data = modelToData(m, { fog: true });
      validateMapData(data);
      validatePlan(data.plan, m);
      assert.equal(m.plan.etage.bat, 'chateau');
      assert.equal(m.plan.etage.enc?.length, 4, `${lbl} : enceinte notée pour le dessin`);
      // passages : chacun a son pendant aligné sur l'autre niveau
      for (const it of m.plan.items) {
        const k = VERS.exec(String(it.id || ''));
        if (!k) continue;
        const b = Number(k[1]);
        assert.ok(par[b], `${lbl} : ${it.id} mène à un niveau qui existe`);
        const ret = par[b].model.plan.items.find((x) => VERS.exec(String(x.id || ''))?.[1] === String(nv.n) && recouvre(boite(it), boite(x)));
        assert.ok(ret, `${lbl} : ${it.id} (niveau ${nv.n}) a son pendant aligné au niveau ${b}`);
        if (!it.gm) (vers[nv.n] ||= new Set()).add(b);
      }
    }
    // tous les niveaux joignables depuis le rez-de-chaussée sans la trappe cachée du MJ
    const vu = new Set([0]), q = [0];
    while (q.length) { const a = q.shift(); for (const b of vers[a] || []) if (!vu.has(b)) { vu.add(b); q.push(b); } }
    assert.deepEqual([...vu].sort(), res.niveaux.map((x) => x.n).sort(), `${lbl} : chaque niveau joignable`);
    // château fort et citadelle : herse ; tous : meurtrières, portes fermées, maçonnerie épaisse (cases « # » de pierre)
    const rdc = par[0].model;
    if (variante !== 'manoir') assert.ok(rdc.plan.items.some((it) => it.t === 'herse'), `${lbl} : une herse à la porte`);
    assert.ok(aretes(rdc).includes('n'), `${lbl} : des meurtrières ou fenêtres`);
    assert.ok(/[dl]/.test(aretes(rdc)), `${lbl} : des portes fermées`);
    const pierre = [...rdc.cells].filter((ch, i) => ch === '#' && 'kv'.includes(rdc.plan.sol[i])).length;
    assert.ok(pierre >= 40, `${lbl} : murs épais (${pierre} cases de maçonnerie)`);
    if (options === TOUT) {
      const tous = res.niveaux.map((x) => aretes(x.model)).join('');
      assert.ok(tous.includes('l') && tous.includes('s'), `${lbl} : portes verrouillées et passage secret`);
    }
    n++;
  }
  assert.equal(n, 81);
});

test('château : le plus grand se génère sous la limite', () => {
  for (const variante of VARIANTES.chateau) {
    const p = { type: 'chateau', variante, taille: 'l', options: TOUT };
    genererBatiment({ ...p, graine: 'chauffe' });
    const durees = [];
    for (let k = 0; k < 5; k++) { const t0 = performance.now(); genererBatiment({ ...p, graine: `mesure-${k}` }); durees.push(performance.now() - t0); }
    durees.sort((a, b) => a - b);
    assert.ok(durees[2] < DUREE_MAX_CHATEAU_MS, `${variante} : médiane ${durees[2].toFixed(1)} ms (limite ${DUREE_MAX_CHATEAU_MS} ms)`);
  }
});

test('autres types : exactement les mêmes plans qu’avant le château (empreinte prise sur integration/v4 6cdd897)', () => {
  // Si un changement voulu du générateur de taverne, boutique, maison ou temple change cette empreinte, la recalculer
  // en le disant dans les notes du chantier.
  const h = createHash('sha1');
  const types = { taverne: ['taverne', 'auberge'], boutique: ['general', 'forge', 'apothicaire', 'curiosites', 'armurier', 'libraire'], maison: ['modeste', 'aisee'], temple: ['sanctuaire', 'temple'] };
  for (const [type, vs] of Object.entries(types)) for (const variante of vs) for (const taille of TAILLES) for (const graine of ['1', 'grimoire']) for (const options of [undefined, TOUT]) {
    h.update(JSON.stringify(genererBatiment({ type, variante, taille, graine, options, lang: graine === '1' ? 'en' : 'fr', b: 'bref' })));
  }
  assert.equal(h.digest('hex'), 'deed655dce60273f41d35ce712c440334459abd0');
  // le contenu des autres types garde sa forme (pas de garnison ni de salles)
  const c = contenuLieu({ type: 'taverne', variante: 'auberge', taille: 'm', graine: 'x', lang: 'fr' });
  assert.ok(!('garnison' in c) && !('salles' in c));
});

test('vision : la vue des joueurs s’arrête aux portes fermées et ne trouve pas le passage secret', () => {
  const res = genererBatiment({ type: 'chateau', variante: 'chateau', taille: 'm', graine: 'vision', options: TOUT });
  const voir = (nv, c, r) => {
    const data = projectMapData(modelToData(nv.model, { fog: false }), { gm: false });
    const m = decodeMap(data);
    const g = gridInfo(data.grid);
    const [x, y] = cellCenter(g, r * g.cols + c);
    return { m, lv: computeSight({ g, cells: m.cells, vision: { on: true, ambient: 'bright', lights: [] }, tokens: [{ id: 'pj', k: 'pc', x, y, size: 'M' }], ft: 5, plan: m.plan }).level };
  };
  const dans = (p, lv, cols) => { let n = 0; for (let r = p.y; r < p.y + p.h; r++) for (let c = p.x; c < p.x + p.w; c++) n += lv[r * cols + c] ? 1 : 0; return n; };
  // devant la porte fermée du château : ni la cour, ni la grande salle, ni la chapelle
  const rdc = res.niveaux.find((x) => x.n === 0);
  const { m, lv } = voir(rdc, res.entree.c, res.entree.r);
  assert.ok(!/s/.test(aretes(m)), 'aucune porte secrète dans la vue des joueurs (un mur)');
  assert.ok(lv[res.entree.r * m.cols + res.entree.c] > 0, 'le personnage voit sa case');
  for (const role of ['grandeSalle', 'chapelle', 'caserne']) {
    const p = res.pieces.find((x) => x.n === 0 && x.role === role);
    if (p) assert.equal(dans(p, lv, m.cols), 0, `${role} : rien de vu derrière la porte fermée`);
  }
  // dans les souterrains, au pied de l'escalier : ni les cachots (verrouillés), ni le passage secret
  const sous = res.niveaux.find((x) => x.n === -1);
  const d = sous.depart;
  const v2 = voir(sous, d.c, d.r);
  const cachettes = res.pieces.filter((x) => x.n === -1 && (x.role === 'cachot' || x.role === 'tresor'));
  assert.ok(cachettes.length >= 2);
  for (const p of cachettes) assert.equal(dans(p, v2.lv, v2.m.cols), 0, `${p.nom} : rien de vu derrière la porte verrouillée`);
  const tunnel = sous.model.plan.items.find((it) => it.id === 'vers0b');
  assert.ok(tunnel, 'le passage secret débouche sur une échelle');
  assert.equal(v2.lv[tunnel.r * v2.m.cols + tunnel.c], 0, 'le passage secret reste invisible');
});

test('contenu : nom original, seigneur, capitaine, intendant, garnison, salles notables, rumeurs ; français et anglais natifs', () => {
  const monstres = JSON.parse(fs.readFileSync(new URL('../../web/data/srd-monstres.json', import.meta.url), 'utf8'));
  const parId = new Map(monstres.map((x) => [x.id, x]));
  for (const [id, [en, fr]] of Object.entries(CREATURES_CHATEAU)) {
    const x = parId.get(id);
    assert.ok(x, `${id} : créature du SRD 5.2.1`);
    assert.equal(x.n, en, `${id} : nom anglais`);
    assert.equal(x.fr, fr, `${id} : nom français`);
  }
  for (const variante of VARIANTES.chateau) for (const taille of TAILLES) {
    // les noms des pièces suivent la langue du MJ à la génération, comme le contenu
    const res = genererBatiment({ type: 'chateau', variante, taille, graine: 'contenu', options: TOUT, lang: 'fr' });
    const resEn = genererBatiment({ type: 'chateau', variante, taille, graine: 'contenu', options: TOUT, lang: 'en' });
    const o = { type: 'chateau', variante, taille, graine: 'contenu', options: res.options, pieces: res.pieces };
    const fr = contenuLieu({ ...o, lang: 'fr' }), en = contenuLieu({ ...o, pieces: resEn.pieces, lang: 'en' });
    assert.deepEqual(contenuLieu({ ...o, lang: 'fr' }), fr, 'reproductible');
    assert.equal(fr.personnel.length, 3);
    assert.ok(fr.personnel[0].chef && fr.personnel.every((p) => p.nom && p.role && p.trait && p.accroche && CREATURES_CHATEAU[p.srd]));
    assert.ok(fr.rumeurs.length >= 2 && fr.rumeurs.length <= 3);
    assert.deepEqual(fr.garnison, garnisonChateau(variante, taille));
    assert.ok(fr.garnison.every((g) => CREATURES_CHATEAU[g.id] && g.n > 0));
    assert.ok(fr.salles.length >= 3, `${variante}/${taille} : des salles notables`);
    for (const s of fr.salles) {
      assert.ok(res.pieces.some((p) => p.n === s.n && p.id === s.id && p.role === s.role), `${s.nom} : une pièce du plan`);
      assert.ok(s.rencontre.length || s.piege, `${s.nom} : une rencontre ou un piège`);
      assert.ok(s.rencontre.every((x) => CREATURES_CHATEAU[x.id]));
      if (s.piege) assert.ok(srdTrap('2024', s.piege), `${s.piege} : piège du SRD 5.2.1`);
    }
    assert.equal(fr.attribution, RULESETS.srd52.attributionFr);
    assert.equal(en.attribution, RULESETS.srd52.attribution);
    const texteEn = `${en.nom} ${en.personnel.map((p) => `${p.role} ${p.trait} ${p.accroche}`).join(' ')} ${en.rumeurs.join(' ')} ${en.salles.map((s) => s.nom).join(' ')}`;
    assert.ok(!/[éèêàçù]|\b(le|la|les|des|du|une|qui)\b/i.test(texteEn), `anglais natif : ${texteEn.slice(0, 120)}`);
  }
  // noms : toponymes composés, sans voyelle doublée en français
  for (let k = 0; k < 30; k++) {
    assert.match(nomChateau('chateau', 'fr', seeded(k)), /^(Château|Forteresse) de [A-Z][a-zé]+$/);
    assert.ok(!/([aeiou])\1/.test(nomChateau('manoir', 'fr', seeded(k))));
  }
  assert.equal(nomCreature('guard', 'en'), 'Guard');
});

test('fiche du château : garnison, salles notables liées à la carte de leur niveau, profils, attribution ; sans tableau ni HTML', () => {
  const res = genererBatiment({ type: 'chateau', variante: 'chateau', taille: 'm', graine: 'fiche', options: TOUT });
  const c = contenuLieu({ type: 'chateau', variante: 'chateau', taille: 'm', graine: 'fiche', options: res.options, pieces: res.pieces, lang: 'fr' });
  const D = partsChateau.fr;
  const t = (k) => D[k] || `«${k}»`;
  const md = corpsLieu(c, t, { cartes: res.niveaux.map((nv) => ({ id: `carte0000${nv.n + 1}`, nom: `Niveau ${nv.n}`, n: nv.n })) });
  assert.match(md, /## Garnison\n- \d+ × Guard \(Garde\)/);
  assert.match(md, /## Salles notables\n- \*\*[^*]+\*\* \(\[\[entry:carte0000\d\|Niveau -?\d\]\]\) — (Rencontre|Piège) :/);
  assert.match(md, /_Profil suggéré :_ (Noble|Guard Captain \(Capitaine de la garde\))\./);
  assert.ok(md.includes(RULESETS.srd52.attributionFr));
  assert.ok(!/\|\s*---|<\w/.test(md), 'ni tableau ni HTML');
});

test('dessin : chaque variante et chaque niveau dans les cinq encres, jour et nuit : maçonnerie, créneaux, meurtrières, herse, toits ; reproductible, sans NaN', () => {
  const modeles = [];
  for (const variante of VARIANTES.chateau) {
    const res = genererBatiment({ type: 'chateau', variante, taille: 's', graine: 'dessin', options: TOUT });
    for (const nv of res.niveaux) modeles.push({ v: variante, n: nv.n, m: decodeMap(modelToData(nv.model, { fog: false })) });
  }
  for (const { encre: e } of toutesEncres()) {
    for (const [k, { v, n, m }] of modeles.entries()) {
      const a = mapSvg(m, { key: `ch-${k}`, view: 'full', encre: e, showGm: true });
      const dit = `${e.cle} ${v} niveau ${n}`;
      assert.ok(!/NaN|undefined/.test(a), `${dit} : pas de NaN`);
      if (n >= 0) assert.match(a, /class="bt-(cerne|merlon)/, `${dit} : maçonnerie cernée ou parapet crénelé`);
      if (n === 0) assert.match(a, /class="bt-meurtr/, `${dit} : meurtrières`);
      // château fort et citadelle : courtines crénelées, herse (le manoir fortifié n'a qu'un mur bas et une porterie)
      if (n === 0 && v !== 'manoir') {
        assert.match(a, /class="bt-merlon/, `${dit} : créneaux`);
        assert.match(a, /class="bt-fer/, `${dit} : herse`);
      }
      if (n >= 1) assert.match(a, /class="bt-toit/, `${dit} : toits vus d'en haut`);
      assert.equal(mapSvg(m, { key: `ch2-${k}`, view: 'full', encre: e, showGm: true }).replaceAll('ch2-', 'ch-'), a, `${dit} : même dessin`);
    }
  }
  // un château se dessine vite (le plus grand rez-de-chaussée)
  const res = genererBatiment({ type: 'chateau', variante: 'citadelle', taille: 'l', graine: 'mesure', options: TOUT });
  const m = decodeMap(modelToData(res.niveaux.find((x) => x.n === 0).model, { fog: false }));
  const e = encreDe('taille-douce', 'nuit');
  mapSvg(m, { key: 'chauffe-ch', encre: e });
  const durees = [];
  for (let k = 0; k < 5; k++) { const m2 = { ...m, labels: m.labels.map((l) => ({ ...l, id: `${l.id}${k}` })) }; const t0 = performance.now(); mapSvg(m2, { key: `perf-ch${k}`, encre: e }); durees.push(performance.now() - t0); }
  durees.sort((a, b) => a - b);
  assert.ok(durees[2] < 250, `médiane ${durees[2].toFixed(1)} ms`);
});

test('mobilier du château : catégorie « Château », chaque objet nommé en français et en anglais', () => {
  assert.ok(MOBILIER_CATS.includes('chateau'));
  const ids = Object.keys(MOBILIER).filter((k) => MOBILIER[k].cat === 'chateau');
  assert.deepEqual(ids.sort(), ['baliste', 'chaines', 'cible', 'herse', 'pont-levis', 'potager', 'ratelier', 'treuil']);
  for (const k of ids) assert.ok(MOBILIER[k].fr && MOBILIER[k].en, k);
  assert.ok(partsChateau.fr['plan.cat.chateau'] && partsChateau.en['plan.cat.chateau']);
});

test('textes : mêmes clés en français et en anglais ; ligne de vision du joueur sans parenthèses doublées', () => {
  assert.deepEqual(Object.keys(partsChateau.fr).sort(), Object.keys(partsChateau.en).sort());
  for (const lang of ['fr', 'en']) {
    const ligne = partsVision[lang]['vis.playerLine'].replace('{light}', lang === 'fr' ? 'Dim Light (Lumière faible)' : 'Dim Light');
    assert.ok(!/\([^)]*\(/.test(ligne), ligne);
  }
});

test('ville : « Entrer » sur le château d’une ville règle « Générer un lieu » sur lui (manoir, citadelle ; même graine)', async () => {
  // le module du client lit l'adresse de la page au chargement : un navigateur minimal suffit (comme lieux-ville.test.js)
  globalThis.location ??= { hash: '', pathname: '/', search: '' };
  globalThis.document ??= { documentElement: { lang: '' }, visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
  globalThis.window ??= { addEventListener() {}, removeEventListener() {} };
  const relance = globalThis.setInterval;
  globalThis.setInterval = (...a) => { const h = relance(...a); h.unref?.(); return h; };
  const { presetBatiment } = await import('../../web/src/views/_lieu-entrer.js');
  const { TYPES_BATIMENT } = await import('../../shared/lieux.js');
  const pin = (variante, taille) => ({ id: 'p1', title: 'Fort e2e', data: { x: 0.5, y: 0.5, entryId: null, lieu: { type: 'chateau', variante, taille, graine: 'g-ville', nom: 'Fort e2e' } } });
  assert.deepEqual(presetBatiment(pin('manoir', 'grande'), TYPES_BATIMENT, VARIANTES), { type: 'chateau', variante: 'manoir', taille: 'l', graine: 'g-ville', nom: 'Fort e2e' });
  assert.deepEqual(presetBatiment(pin('citadelle', 'petite'), TYPES_BATIMENT, VARIANTES), { type: 'chateau', variante: 'citadelle', taille: 's', graine: 'g-ville', nom: 'Fort e2e' });
  const lie = pin('manoir', 'moyenne');
  lie.data.entryId = 'carte000001';
  assert.equal(presetBatiment(lie, TYPES_BATIMENT, VARIANTES), null, 'déjà relié : il mène à sa carte');
});

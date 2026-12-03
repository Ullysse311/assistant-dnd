/* Cohérence des données web/data et des tables du moteur avec le PDF officiel du SRD 5.2.1 (anglais).
   Le texte du PDF est lu par pdftotext (scripts/srd/srd-text.mjs) ; le test est ignoré si le PDF ou pdftotext manquent
   (variable SRD_PDF pour indiquer le chemin). Les mêmes parseurs servent à scripts/srd/fix-data.mjs. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { srdPdfPath, hasPdftotext, loadSrd, keyOf } from '../../scripts/srd/srd-text.mjs';
import * as P from '../../scripts/srd/parse.mjs';
import * as R from '../../shared/rules/index.js';

const pdf = srdPdfPath();
const skip = !pdf || !hasPdftotext() ? 'PDF du SRD 5.2.1 ou pdftotext absent (SRD_PDF)' : false;
const data = (f) => JSON.parse(fs.readFileSync(new URL(`../../web/data/${f}`, import.meta.url), 'utf8'));
const L = skip ? [] : loadSrd(pdf).lines;
const costStr = (c) => (c ? `${c.q} ${c.u}` : null);

test('équipement : table Weapons (dégâts, propriétés et leurs paramètres, botte, poids, prix, portée)', { skip }, () => {
  const eq = data('srd-equipement.json');
  const weapons = P.parseWeapons(L);
  assert.equal(weapons.length, 38);
  for (const w of weapons) {
    const x = eq.find((e) => keyOf(e.n) === keyOf(w.name));
    assert.ok(x, `arme absente : ${w.name}`);
    assert.equal(x.dmg, w.dmg, `${w.name} dégâts`);
    assert.deepEqual(x.pr, w.props, `${w.name} propriétés`);
    assert.equal(x.ma, w.mastery, `${w.name} botte`);
    assert.equal(x.w, w.w, `${w.name} poids`);
    assert.equal(`${x.q} ${x.u}`, costStr(w.cost), `${w.name} prix`);
    assert.equal(x.rg, P.weaponRange(w.props), `${w.name} portée`);
  }
  // audit D12 : quelques valeurs qui étaient fausses
  const g = (id) => eq.find((e) => e.id === id);
  assert.equal(g('sling').dmg, '1d4 Bludgeoning'); assert.equal(g('trident').dmg, '1d8 Piercing'); assert.equal(g('pike').w, 18);
  assert.equal(`${g('longbow').q} ${g('longbow').u}`, '50 gp'); assert.equal(`${g('dart').q} ${g('dart').u}`, '5 cp');
});

test('équipement : table Armor (CA, Force, Discrétion, poids, prix)', { skip }, () => {
  const eq = data('srd-equipement.json');
  const armor = P.parseArmor(L);
  assert.equal(armor.length, 13);
  for (const a of armor) {
    const x = eq.find((e) => keyOf(e.n) === keyOf(a.name));
    assert.ok(x, `armure absente : ${a.name}`);
    assert.equal(x.ca, a.ac, `${a.name} CA`); assert.equal(x.w, a.w, `${a.name} poids`); assert.equal(`${x.q} ${x.u}`, costStr(a.cost), `${a.name} prix`);
    assert.equal(x.str ?? null, a.str, `${a.name} Force`); assert.equal(!!x.stealth, a.stealth, `${a.name} Discrétion`);
    // tables du moteur (character.js ARMORS) : même CA de base
    const k = Object.values(R.ARMORS).find((y) => keyOf(y.en.replace('Half-Plate', 'Half Plate')) === keyOf(a.name));
    if (k) assert.equal(k.base, Number(a.ac.split(' ')[0]), `${a.name} CA du moteur`);
  }
});

test('équipement : table Adventuring Gear, munitions et outils (poids, prix, caractéristique)', { skip }, () => {
  const eq = data('srd-equipement.json');
  const gear = P.parseGearTable(L);
  assert.ok(gear.length >= 80, `lignes lues : ${gear.length}`);
  let n = 0;
  for (const g of gear) {
    const x = eq.find((e) => keyOf(e.n) === keyOf(g.name));
    if (!x) continue;
    n++;
    if (g.w !== null) assert.equal(x.w, g.w, `${g.name} poids`);
    if (g.cost) assert.equal(`${x.q} ${x.u}`, costStr(g.cost), `${g.name} prix`);
  }
  assert.ok(n >= 75, `objets comparés : ${n}`);
  for (const m of P.parseAmmo(L)) { const x = eq.find((e) => keyOf(e.n) === keyOf(m.name)); assert.ok(x, m.name); assert.equal(x.w, m.w, m.name); }
  const entries = P.parseGearEntries(L);
  for (const [k, e] of entries) {
    if (!e.ability) continue;
    const x = eq.find((y) => keyOf(y.n) === k);
    if (!x) continue;
    assert.equal(x.ab, e.ability, `${e.name} caractéristique`);
    if (e.cost) assert.equal(`${x.q} ${x.u}`, costStr(e.cost), `${e.name} prix`);
  }
  // QA B-28 : textes abîmés
  const txt = eq.map((x) => x.d).join('\n');
  for (const bad of ['11/2 pints', '15- foot', '10-footsquare', 'Lamp (5 SP)']) assert.ok(!txt.includes(bad), bad);
  assert.equal(eq.find((x) => x.id === 'entertainers-pack').w, 58.5);
});

test('tables de classe : aptitudes par niveau, bonus de maîtrise, colonnes, sorts mineurs, sorts préparés, emplacements', { skip }, () => {
  const tables = P.parseClassTables(L);
  for (const [id, rows] of Object.entries(tables)) {
    assert.equal(rows.length, 20, `${id} : 20 niveaux`);
    const prog = R.classProgression(id);
    for (const r of rows) {
      const lv = r.level, p = prog.rows[lv - 1];
      assert.equal(r.pb, p.pb, `${id} ${lv} maîtrise`);
      assert.equal(r.features.replace(/[’]/g, "'").replace(/ ,/g, ','), R.CLASS_TABLE[id][lv - 1], `${id} ${lv} aptitudes`);
      // colonnes : d'abord celles de la classe, puis sorts mineurs, sorts préparés, emplacements
      const want = [...prog.columns.map((c) => String(p.values[c.key])), ...(p.cantrips !== undefined ? [String(p.cantrips)] : []), ...(p.prepared !== undefined ? [String(p.prepared)] : []),
        ...(p.pact ? [String(p.pact.count), String(p.pact.level)] : []), ...(p.slots ? Array.from({ length: id === 'paladin' || id === 'ranger' ? 5 : 9 }, (_, i) => String(p.slots[i] || '—')) : [])];
      const got = r.cols.map((c) => c.replace(/^0$/, '—'));
      // colonnes d'avant les sorts mineurs dans le PDF (Channel Divinity…) : même ordre que le moteur
      assert.deepEqual(got.map((c) => c.replace(/^D(\d+)$/, 'D$1')), want.map((c) => (c === '0' ? '—' : c)), `${id} ${lv} colonnes`);
    }
  }
});

test('sorts : en-têtes des 339 sorts (niveau, école, classes, incantation, rituel, portée, composantes, durée, concentration)', { skip }, () => {
  const sorts = data('srd-sorts.json');
  const pdfSpells = P.parseSpells(L);
  assert.equal(pdfSpells.size, 339);
  assert.equal(sorts.length, 339);
  for (const s of sorts) {
    const p = pdfSpells.get(keyOf(s.n));
    assert.ok(p, `sort absent du PDF : ${s.n}`);
    for (const k of ['lvl', 'sch', 'ct', 'rit', 'rng', 'cmp', 'mat', 'dur', 'conc']) assert.deepEqual(s[k], p[k], `${s.n} ${k}`);
    assert.deepEqual([...s.cls].sort(), [...p.cls].sort(), `${s.n} classes`);
  }
  const g = (id) => sorts.find((s) => s.id === id);
  assert.equal(g('protection-from-evil-and-good').conc, true, 'D10');
  assert.equal(g('guidance').rng, 'Touch', 'D9');
  for (const s of sorts) assert.ok(!/Component:/.test(s.rng) && !/,,|\(/.test(s.mat.slice(0, 1)), `${s.n} : composantes`);
});

test('sorts : listes de classe et sorts recommandés du moteur présents dans les données', () => {
  const sorts = data('srd-sorts.json');
  const ids = new Set(sorts.map((s) => s.id));
  for (const [cls, sc] of Object.entries(R.SPELLCASTING)) {
    for (const id of [...sc.recommended.cantrips, ...sc.recommended.spells]) assert.ok(ids.has(id), `${cls} : ${id}`);
    for (const id of sc.recommended.cantrips) assert.equal(sorts.find((s) => s.id === id).lvl, 0, `${id} sort mineur`);
    for (const id of sc.recommended.spells) assert.ok(sorts.find((s) => s.id === id).cls.includes(sc.list), `${id} sur la liste ${sc.list}`);
  }
  for (const [key, rows] of Object.entries(R.ALWAYS_PREPARED)) for (const [, list] of rows) for (const id of list) assert.ok(ids.has(id), `${key} : ${id}`);
  for (const sp of [...R.ELVEN_LINEAGES, ...R.GNOMISH_LINEAGES, ...R.FIENDISH_LEGACIES]) for (const id of [...(sp.cantrips || []), ...Object.values(sp.spells || {}), ...(sp.always || [])]) assert.ok(ids.has(id), `${sp.id} : ${id}`);
});

test('créatures : blocs de statistiques (CA, initiative, PV, FP, XP, caractéristiques, capacités, sorts, actions légendaires)', { skip }, () => {
  const mons = data('srd-monstres.json');
  const pdfMons = P.parseMonsters(L);
  assert.ok(pdfMons.length >= 330, `blocs lus : ${pdfMons.length}`);
  let n = 0;
  for (const p of pdfMons) {
    const x = mons.find((m) => keyOf(m.n) === keyOf(p.name) && !m.legacy);
    if (p.name === 'Avatar of Death') continue;
    assert.ok(x, `créature absente : ${p.name}`);
    n++;
    for (const [k, v] of [['ac', p.ac], ['hp', p.hp], ['xp', p.xp], ['pb', p.pb], ['init', p.init], ['initScore', p.initScore]]) assert.equal(x[k], v, `${p.name} ${k}`);
    assert.deepEqual(x.ab, p.ab, `${p.name} caractéristiques`);
    assert.equal(x.xpLair ?? null, p.xpLair, `${p.name} XP de repaire`);
    assert.deepEqual(x.lu ?? null, p.lu, `${p.name} actions légendaires`);
    for (const k of ['tr', 'ac_', 'ba', 're', 'la']) assert.deepEqual((x[k] || []).map((e) => keyOf(e[0])), (p.sections[k] || []).map((e) => keyOf(e[0])), `${p.name} ${k}`);
  }
  assert.ok(n >= 330);
  // audit D1 : aucune liste de sorts tronquée ; D2 : recharges et X/Day gardées ; D3 : vol stationnaire
  for (const m of mons.filter((x) => !x.legacy)) for (const k of ['tr', 'ac_', 'ba', 're', 'la']) for (const [nm, t] of m[k] || []) assert.ok(!/:$/.test(t.trim()), `${m.n} ${nm} tronqué`);
  const all = mons.flatMap((m) => ['tr', 'ac_', 'ba', 're', 'la'].flatMap((k) => (m[k] || []).map((e) => e[0])));
  assert.ok(all.filter((n0) => /\(Recharge/.test(n0)).length >= 80, 'Recharge');
  assert.ok(all.filter((n0) => /\/Day/.test(n0)).length >= 55, 'X/Day');
  assert.ok(!mons.some((m) => !m.legacy && /hover True/.test(m.spd)), 'hover');
  assert.ok(mons.find((m) => m.id === 'octopus'), 'Octopus');
  assert.equal(mons.find((m) => m.id === 'lich').ac_.find((e) => e[0] === 'Spellcasting')[1].includes('1/Day Each: Chain Lightning'), true);
});

test('objets magiques : tous les objets du SRD, rareté et harmonisation, textes sans débris', { skip }, () => {
  const items = data('srd-objets.json');
  const pdfItems = P.parseMagicItems(L, () => 'text');
  assert.ok(pdfItems.length >= 255, `objets lus : ${pdfItems.length}`);
  for (const p of pdfItems) {
    const x = items.find((i) => keyOf(i.n) === keyOf(p.name));
    assert.ok(x, `objet absent : ${p.name}`);
    assert.equal(x.rar, p.rar, `${p.name} rareté`);
    assert.equal(x.att, p.att, `${p.name} harmonisation`);
    assert.equal(x.d.split('\n')[0], p.catLine, `${p.name} catégorie`);
  }
  for (const x of items) {
    assert.ok(x.rarfr && !/\b(Uncommon|Very|Legendary|Varies|Requires|Silver|Brass|Iron)\b/.test(x.rarfr), `${x.n} rareté FR : ${x.rarfr}`);
    for (const bad of ['1d6 1 levels', '1d20 1 cards', 'wouldappear', "can'tbe", 'intospell', 'Kwalish', 'Quaal']) assert.ok(!x.d.includes(bad) && !x.fr.includes(bad), `${x.n} : ${bad}`);
  }
  const g = (id) => items.find((i) => i.id === id);
  assert.ok(g('potion-of-gaseous-form').d.includes('Gaseous Form spell'), 'D6');
  assert.ok(g('potions-of-healing').d.includes('10d4 + 20'), 'D6 Supreme');
  assert.ok(!g('potion-of-flying').d.includes('Giant Strength'), 'D6 Flying');
});

test('dons, espèces, historiques : textes et choix de création conformes au SRD', { skip }, () => {
  const c = data('srd-classes.json');
  const boon = c.feats.find((f) => f.id === 'boon-of-irresistible-offense');
  assert.ok(boon.d.includes('Increase your Strength or Dexterity score by 1'), 'D18');
  assert.equal(c.feats.find((f) => f.id === 'grappler').prereq, 'Level 4+, Strength or Dexterity 13+');
  assert.deepEqual(c.species.find((s) => s.id === 'dragonborn').tr.map((t) => t.n.replace(/ \(.*\)$/, '')), ['Draconic Ancestry', 'Breath Weapon', 'Damage Resistance', 'Darkvision', 'Draconic Flight']);
  for (const id of ['human', 'tiefling']) assert.equal(c.species.find((s) => s.id === id).sz, 'Medium or Small');
  // historiques (p. 83) et équipement de départ des classes (tables Core … Traits)
  const txt = L.map((l) => l.t).join('\n');
  for (const bg of Object.values(R.BACKGROUNDS)) {
    const i = txt.indexOf(`\n${bg.en}\nAbility Scores: `);
    assert.ok(i > 0, bg.en);
    const block = txt.slice(i, i + 600);
    const names = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
    assert.ok(block.includes(`Ability Scores: ${bg.abilities.map((a) => names[a]).join(', ')}`), `${bg.en} caractéristiques`);
    assert.ok(block.includes(`${bg.equipment.A.gp} GP; or (B) 50 GP`), `${bg.en} équipement`);
  }
  for (const [id, st] of Object.entries(R.CLASS_START)) {
    const name = id[0].toUpperCase() + id.slice(1);
    const i = txt.indexOf(`Core ${name} Traits`);
    const block = txt.slice(i, i + 1400).replace(/\n/g, ' ').replace(/- /g, '');
    assert.ok(block.includes(st.skills.from === 'any' ? 'Choose any 3 skills' : `Choose ${st.skills.n}:`), `${id} compétences`);
    for (const [opt, e] of Object.entries(st.equipment)) assert.ok(new RegExp(`\\(${opt}\\)(?:(?!\\([A-C]\\)).)*?\\b${e.gp} ?GP`).test(block), `${id} équipement ${opt} (${e.gp} po)`);
  }
});

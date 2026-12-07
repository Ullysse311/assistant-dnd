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

// revue 2.10 (règles et données) : la fiche elle-même (newSheet puis « advance » niveau par niveau, valeurs de derive),
// pas seulement les tables du moteur, comparée aux tables du PDF : PV (Level 1 Hit Points by Class, Fixed Hit Points by
// Class), dés de vie, bonus de maîtrise, colonnes de classe (ressources, dés, vitesse), sorts mineurs, sorts préparés,
// emplacements et magie de pacte.
test('fiche 2024 : montée de niveau 1 → 20 des 12 classes, la fiche suit les tables de classe et de PV du PDF', { skip }, () => {
  const tableAfter = (title, stop) => {
    const i0 = L.findIndex((l) => l.t === title);
    const out = {};
    const txt = L.slice(i0 + 2, L.findIndex((l, i) => i > i0 && stop.test(l.t))).map((l) => l.t).join(' ');
    for (const m of txt.matchAll(/([A-Z][A-Za-z, ]+?)\s+(\d+) \+ Con\. modifier/g)) for (const n of m[1].split(/,?\s+or\s+|,\s*/)) if (n.trim()) out[n.trim().toLowerCase()] = Number(m[2]);
    return out;
  };
  const first = tableAfter('Level 1 Hit Points by Class', /^The character sheet/);
  const fixed = tableAfter('Fixed Hit Points by Class', /^3: Record/);
  assert.equal(Object.keys(first).length, 12, 'PV du niveau 1 des 12 classes');
  assert.equal(Object.keys(fixed).length, 12, 'PV fixes des 12 classes');
  const tables = P.parseClassTables(L);
  const SUBS = { barbarian: 'path-of-the-berserker', bard: 'college-of-lore', cleric: 'life-domain', druid: 'circle-of-the-land', fighter: 'champion', monk: 'warrior-of-the-open-hand',
    paladin: 'oath-of-devotion', ranger: 'hunter', rogue: 'thief', sorcerer: 'draconic-sorcery', warlock: 'fiend-patron', wizard: 'evoker' };
  // colonne du PDF → valeur de la fiche
  const res = (d, id) => d.resources.find((r) => r.id === id)?.max ?? 0;
  const COLS = {
    rages: (d) => res(d, 'rage'), rageDamage: (d) => `+${d.classStats.barbarian.rageDamage}`, weaponMastery: (d, id) => d.classStats[id].weaponMastery,
    bardicDie: (d) => d.classStats.bard.inspirationDie.toUpperCase(), channelDivinity: (d, id) => res(d, id === 'paladin' ? 'channel-divinity-paladin' : 'channel-divinity'),
    wildShape: (d) => res(d, 'wild-shape'), secondWind: (d) => res(d, 'second-wind'), martialArts: (d) => `1${d.classStats.monk.martialArts}`,
    focusPoints: (d) => res(d, 'focus'), unarmoredMovement: (d) => d.breakdown.speed.find((p) => p.en === 'Unarmored Movement')?.value ?? 0,
    favoredEnemy: (d) => res(d, 'favored-enemy'), sneakAttack: (d) => d.classStats.rogue.sneakAttack, sorceryPoints: (d) => res(d, 'sorcery-points'),
    invocations: (d) => d.classStats.warlock.invocations,
  };
  const pdfVal = (v) => (v === '—' ? 0 : /^\+\d+ ft\.$/.test(v) ? Number(v.slice(1, -4)) : /^\d+$/.test(v) ? Number(v) : v);
  const ap = (s, a, args) => R.apply(s, a, args, { lang: 'fr', now: '2026-12-02T20:00:00.000Z' });
  for (const c of R.CLASS_LIST) {
    const rows = tables[c.id];
    const prog = R.classProgression(c.id);
    let s = R.newSheet({ name: 'Essai', classes: [{ id: c.id, level: 1 }], abilities: { str: 14, dex: 14, con: 14, int: 14, wis: 14, cha: 14 } });
    for (let l = 1; l <= 20; l++) {
      if (l > 1) s = ap(s, 'advance', { hp: 'fixed', ...(l === 3 ? { subclass: SUBS[c.id] } : {}) }).sheet;
      const d = R.derive(s), r = rows[l - 1], at = `${c.id} ${l}`;
      assert.equal(d.level, l, `${at} niveau`);
      assert.equal(d.pb, r.pb, `${at} bonus de maîtrise`);
      const con = d.mods.con, draco = c.id === 'sorcerer' && l >= 3 ? l : 0; // Draconic Resilience : +3 au niveau 3, +1 ensuite
      assert.equal(d.hp.max, first[c.id] + (l - 1) * fixed[c.id] + l * con + draco, `${at} PV max`);
      assert.deepEqual(d.hitDice.map((h) => [h.die, h.max]), [[`d${c.hd}`, l]], `${at} dés de vie`);
      const cols = [...r.cols];
      for (const col of prog.columns) assert.deepEqual(COLS[col.key](d, c.id), pdfVal(cols.shift()), `${at} ${col.en}`);
      const st = R.spellStatus(s, { derived: d }).find((x) => x.classId === c.id);
      const p = prog.rows[l - 1];
      if (p.cantrips !== undefined) assert.equal(st.cantrips.max, pdfVal(cols.shift()), `${at} sorts mineurs`);
      if (p.prepared !== undefined) assert.equal(st.prepared.max, pdfVal(cols.shift()), `${at} sorts préparés`);
      if (c.id === 'warlock') assert.deepEqual([d.pact.max, d.pact.level], [pdfVal(cols.shift()), pdfVal(cols.shift())], `${at} magie de pacte`);
      else if (p.slots) assert.deepEqual(Array.from({ length: cols.length }, (_, i) => d.slots.find((x) => x.level === i + 1)?.max || 0), cols.map(pdfVal), `${at} emplacements`);
      else assert.equal(d.slots.length, 0, `${at} pas d'emplacements`);
      if (!p.slots || c.id === 'warlock') assert.deepEqual(cols, [], `${at} toutes les colonnes du PDF vérifiées`);
    }
  }
});

test('fiche 2024 : multiclassage, table Multiclass Spellcaster et exemples du PDF (emplacements, sorts préparés, maîtrise, dés de vie, PV)', { skip }, () => {
  const i0 = L.findIndex((l) => l.t === 'Spell Slots per Spell Level');
  const rows = L.slice(i0 + 2, i0 + 22).map((l) => l.t.split(' '));
  assert.equal(rows.length, 20);
  rows.forEach((r, i) => {
    assert.equal(Number(r[0]), i + 1, `niveau ${i + 1}`);
    assert.deepEqual(r.slice(1).map((v) => (v === '—' ? 0 : Number(v))), Array.from({ length: 9 }, (_, k) => R.FULL_CASTER_SLOTS[i + 1][k] || 0), `niveau de lanceur ${i + 1}`);
  });
  const ap = (s, a, args) => R.apply(s, a, args, { lang: 'fr', now: '2026-12-02T20:00:00.000Z' });
  const build = (plan) => plan.slice(1).reduce((s, id) => ap(s, 'advance', { hp: 'fixed', classId: id }).sheet,
    R.newSheet({ name: 'Essai', classes: [{ id: plan[0], level: 1 }], abilities: { str: 14, dex: 14, con: 14, int: 14, wis: 14, cha: 14 } }));
  // « level 4 Ranger / level 3 Sorcerer … count as a level 5 character … four level 1 spell slots, three level 2 slots, and two
  // level 3 slots » ; « you can prepare five level 1 Ranger spells, and … six Sorcerer spells … (as well as four Sorcerer cantrips) »
  const rs = build(['ranger', 'ranger', 'ranger', 'ranger', 'sorcerer', 'sorcerer', 'sorcerer']);
  const d = R.derive(rs);
  assert.deepEqual(rs.classes.map((e) => [e.id, e.level]), [['ranger', 4], ['sorcerer', 3]]);
  assert.equal(d.casterLevel, 5);
  assert.deepEqual(d.slots.map((x) => x.max), [4, 3, 2]);
  const st = Object.fromEntries(R.spellStatus(rs, { derived: d }).map((x) => [x.classId, x]));
  assert.deepEqual([st.ranger.prepared.max, st.sorcerer.prepared.max, st.sorcerer.cantrips.max], [5, 6, 4]);
  // « a level 3 Fighter / level 2 Rogue, you have the Proficiency Bonus of a level 5 character, which is +3 »
  assert.equal(R.derive(build(['fighter', 'fighter', 'fighter', 'rogue', 'rogue'])).pb, 3);
  // « a level 5 Cleric / level 5 Paladin … five d8 Hit Dice and five d10 Hit Dice » ; PV du niveau 1 seulement pour la première classe
  const cp = R.derive(build(['cleric', 'cleric', 'cleric', 'cleric', 'cleric', 'paladin', 'paladin', 'paladin', 'paladin', 'paladin']));
  assert.deepEqual(cp.hitDice.map((h) => [h.die, h.max]).sort(), [['d10', 5], ['d8', 5]]);
  assert.equal(cp.hp.max, (8 + 2) + 4 * (5 + 2) + 5 * (6 + 2));
  assert.equal(cp.casterLevel, 5 + 3, 'moitié des niveaux de paladin arrondie au supérieur');
});

test('salaires des employés : table « Hirelings » du PDF = valeurs par défaut des intermèdes et des suivants en 2024 (revue 2.10)', { skip }, async () => {
  const { dtDefaults, DT_SOURCES } = await import('../../shared/downtime.js');
  const { wagePresets } = await import('../../shared/followers.js');
  const i0 = L.findIndex((l, i) => l.t === 'Hirelings' && L[i + 1]?.t === 'Service Cost');
  assert.ok(i0 > 0, 'table Hirelings du PDF');
  const row = (name) => /(\d+) (GP|SP|CP) per day$/.exec(L.slice(i0, i0 + 6).find((l) => l.t.startsWith(name)).t);
  const cp = (m) => Number(m[1]) * { GP: 100, SP: 10, CP: 1 }[m[2]];
  const want = { skilled: cp(row('Skilled hireling')), untrained: cp(row('Untrained hireling')) };
  assert.deepEqual(want, { skilled: 200, untrained: 20 });
  assert.deepEqual([dtDefaults('2024').skilledCp, dtDefaults('2024').untrainedCp], [want.skilled, want.untrained]);
  assert.deepEqual([DT_SOURCES[2024].skilledCp, DT_SOURCES[2024].untrainedCp], ['rules', 'rules']);
  assert.deepEqual(wagePresets({}), { ...want, src: 'rules' });
});

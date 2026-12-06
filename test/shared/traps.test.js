// 2.4 (lot 4, M8) pièges : chaque valeur des tables est vérifiée contre le texte du SRD de son édition (SRD 5.2.1
// « Example Traps », SRD 5.1 « Sample Traps »), dans les deux sens (le texte ne cite aucun DD ni dégât absent des tables).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ABILITIES, SKILLS, DAMAGE_TYPES, CONDITIONS } from '../../shared/i18n-terms.js';
import {
  TRAPS_2024, TRAPS_2014, trapsOf, srdTrap, trapText, tierIndex, tierOf, checkDc, checkRequest, damageExpr, mainType, triggerPlan,
  partyLevel, resetsAfter, normalizeTrap, isTrapError, homebrewTrap, normalizePlaced, validRef,
} from '../../shared/traps.js';

const rules24 = JSON.parse(readFileSync(new URL('../../web/data/srd-regles.json', import.meta.url)));
const rules14 = JSON.parse(readFileSync(new URL('../../web/data/rulesets/srd51/srd-regles.json', import.meta.url)));
const rule = (list, id) => list.find((x) => x.id === id);
const flat = (s) => String(s).replace(/\s+/g, ' ');
const AB = Object.fromEntries(ABILITIES.map((a) => [a.id, a.en]));
const SK = Object.fromEntries(SKILLS.map((x) => [x.id, x.en]));
const DT = Object.fromEntries(DAMAGE_TYPES.map((x) => [x.id, x.en]));
const SEV = { deadly: 'Deadly', nuisance: 'Nuisance' };

test('SRD 5.2.1 : les 8 pièges d’« Example Traps », dans l’ordre du texte', () => {
  const d = rule(rules24, 't-example-traps').d;
  const names = [...d.matchAll(/\*\*([A-Z][A-Za-z-]+(?: [A-Z][A-Za-z-]+)*)\*\* (?:Deadly|Nuisance) Trap/g)].map((m) => m[1]);
  assert.deepEqual(names, TRAPS_2024.map((t) => t.en));
  assert.deepEqual(names, ['Collapsing Roof', 'Falling Net', 'Fire-Casting Statue', 'Hidden Pit', 'Poisoned Darts', 'Poisoned Needle', 'Rolling Stone', 'Spiked Pit']);
  assert.equal(new Set(TRAPS_2024.map((t) => t.fr)).size, 8, 'noms français distincts');
});

test('SRD 5.2.1 : gravité, niveaux, déclencheur, durée, tests, sauvegarde, dégâts et tranches lus dans le texte', () => {
  const d = rule(rules24, 't-example-traps').d;
  for (const t of TRAPS_2024) {
    const seg = trapText(d, t);
    const f = flat(seg);
    assert.ok(seg.startsWith(`**${t.en}** `), t.id);
    // gravité et niveaux de chaque tranche annoncée en tête ; les tranches couvrent 1-20 sans trou (rocher : 11-20)
    const head = seg.split('\n')[0];
    const declared = [...head.matchAll(/(Deadly|Nuisance) Trap \(Levels (\d+)–(\d+)\)/g)].map((m) => [m[1], Number(m[2]), Number(m[3])]);
    assert.ok(declared.length >= 1, t.id);
    for (const [sev, a, b] of declared) assert.ok(t.tiers.some((x) => SEV[x.sev] === sev && x.lv[0] === a && x.lv[1] === b), `${t.id} ${sev} ${a}-${b}`);
    for (let i = 1; i < t.tiers.length; i++) assert.equal(t.tiers[i].lv[0], t.tiers[i - 1].lv[1] + 1, `${t.id} tranches contiguës`);
    assert.equal(t.tiers.at(-1).lv[1], 20, t.id);
    assert.ok(seg.includes(`**Trigger:** ${t.trigger.en}\n`), `${t.id} déclencheur`);
    assert.ok(seg.includes(`**Duration:** ${t.duration.en} `), `${t.id} durée`);
    assert.equal(!!t.resets, /resets at the start of the next turn/.test(t.duration.en), `${t.id} réarmement`);
    if (t.resets === 'turn3') assert.match(t.duration.en, /fewer than three times/);
    // tests : chaque test de la table est dans le texte (DD, caractéristique, compétence, action)…
    for (const c of t.checks) {
      if (c.none) { assert.ok(c.what.en && c.what.fr, `${t.id} ${c.k}`); continue; }
      const ab = AB[c.ab]; const sk = c.skill ? ` (${SK[c.skill]})` : '';
      assert.ok(f.includes(`DC ${c.dc} ${ab}${sk} check`), `${t.id} : DC ${c.dc} ${ab}${sk}`);
      if (c.act === 'search') assert.ok(f.includes('As a Search action'), t.id);
      if (c.act === 'study') assert.ok(f.includes('Study action'), t.id);
      if (c.tools) assert.ok(f.includes('Thieves’ Tools'), t.id);
      if (c.fail) assert.ok(f.includes('On a failed check, the creature triggers the trap'), t.id);
      if (c.skill) assert.equal(SKILLS.find((x) => x.id === c.skill).ab, c.ab, `${t.id} compétence et caractéristique`);
    }
    // … et le texte ne cite aucun test absent de la table (DD des tranches supérieures compris)
    for (const m of f.matchAll(/DC (\d+) (\w+)(?: \(([^)]+)\))? check/g)) {
      const dc = Number(m[1]);
      const ok = t.checks.some((c) => !c.none && AB[c.ab] === m[2] && (m[3] ? SK[c.skill] === m[3] : !c.skill) && (c.dc === dc || t.tiers.some((_, i) => checkDc(t, c, i) === dc)));
      assert.ok(ok, `${t.id} : ${m[0]} absent de la table`);
    }
    // sauvegarde et dégâts de la première tranche
    const t0 = t.tiers[0];
    const saves = [...f.matchAll(/DC (\d+) (\w+) saving throw/g)];
    if (t0.save) {
      assert.equal(saves.length, 1, t.id);
      assert.equal(Number(saves[0][1]), t0.save.dc, t.id); assert.equal(saves[0][2], AB[t0.save.ab], t.id);
    } else assert.equal(saves.length, 0, t.id);
    for (const x of t0.dmg) assert.ok(f.includes(`${x.avg} (${x.dice}) ${DT[x.type]} damage`), `${t.id} : ${x.avg} (${x.dice}) ${DT[x.type]}`);
    assert.equal(/half as much damage/.test(f), t.onSave === 'half', `${t.id} moitié`);
    if (t.per) assert.ok(f.includes(`struck by ${t.per.dice} darts`), t.id);
    if (t0.depth) assert.ok(f.includes(`${t0.depth}-foot-deep pit`), t.id);
    if (t0.area) assert.ok(f.includes(t0.area.en), t.id);
    if (t.init) assert.ok(f.includes(`+${t.init} bonus on its Initiative roll`), t.id);
    assert.equal(t.magic, /magical flame|Detect Magic/.test(f), `${t.id} magique`);
    for (const c of t.conds) {
      const en = CONDITIONS.find((x) => x.id === c.id).en;
      assert.ok(f.includes(`${en} condition${c.dur ? ` for ${c.dur.en}` : ''}`), `${t.id} ${c.id}`);
    }
    // tranches supérieures : la ligne de la table « At Higher Levels » de chaque tranche
    for (const x of t.tiers.slice(1)) {
      const lv = `${x.lv[0]}–${x.lv[1]}`;
      const [a, b] = x.dmg;
      const row = {
        'collapsing-roof': () => `${lv} ${a.avg} (${a.dice}) ${x.save.dc}`,
        'poisoned-needle': () => `${lv} ${a.avg} (${a.dice}) ${x.save.dc}`,
        'fire-casting-statue': () => `${lv} ${a.avg} (${a.dice}) ${x.area.en}`,
        'hidden-pit': () => `${lv} ${x.depth} feet ${a.avg} (${a.dice})`,
        'spiked-pit': () => `${lv} ${x.depth} feet ${a.avg} (${a.dice}) ${DT[a.type]} plus ${b.avg} (${b.dice}) ${DT[b.type]}`,
        'poisoned-darts': () => `${a.avg} (${a.dice}) at levels ${lv}`,
        'falling-net': () => `DC ${x.save.dc} at levels ${lv}`,
        'rolling-stone': () => null,
      }[t.id]();
      if (row) assert.ok(f.includes(row), `${t.id} tranche ${lv} : ${row}`);
      if (t.id === 'falling-net') assert.equal(x.esc, x.save.dc, 'le filet : même DD pour la sauvegarde et l’Athlétisme');
      if (['fire-casting-statue', 'poisoned-darts', 'rolling-stone'].includes(t.id)) assert.deepEqual(x.save, t0.save, `${t.id} : DD inchangé`);
      if (['falling-net', 'rolling-stone'].includes(t.id)) assert.deepEqual(x.dmg, t0.dmg, t.id);
    }
    // aucun dégât du texte absent de la table
    for (const m of f.matchAll(/(\d+) \((\d+d\d+)\)/g)) {
      const ok = t.tiers.some((x) => x.dmg.some((y) => y.avg === Number(m[1]) && y.dice === m[2]));
      assert.ok(ok, `${t.id} : ${m[0]} absent de la table`);
    }
    // moyennes cohérentes avec les dés (arrondi inférieur, comme le SRD)
    for (const x of t.tiers) for (const y of x.dmg) {
      const [n, faces] = y.dice.split('d').map(Number);
      assert.ok(Math.abs(y.avg - Math.floor(n * (faces + 1) / 2)) <= 2, `${t.id} ${y.dice}`); // le SRD écrit 57 (13d8)
    }
  }
});

test('SRD 5.1 : les pièges d’exemple, leurs DD et dégâts lus dans le texte', () => {
  const sample = rule(rules14, 'r-traps-sample-traps');
  assert.ok(sample, 'section Sample Traps');
  const pits = rule(rules14, 'r-traps-pits').d;
  const segs = [...pits.matchAll(/\*\*_([A-Za-z ]+)_\*\*/g)].map((m) => m[1]);
  assert.deepEqual(segs, ['Simple Pit', 'Hidden Pit', 'Locking Pit', 'Spiked Pit']);
  const ruleIds = rules14.filter((x) => /^r-traps-/.test(x.id) && x.d.startsWith('_')).map((x) => x.id);
  assert.deepEqual([...new Set(TRAPS_2014.map((t) => t.rule))].sort(), ruleIds.sort(), 'chaque piège d’exemple du SRD 5.1');
  const falling = flat(rule(rules14, 'r-environment-falling').d);
  assert.ok(falling.includes('1d6 bludgeoning damage for every 10 feet it fell'), 'règle de chute');
  const general = flat(rule(rules14, 'r-traps-detecting-and-disabling-a-trap').d);
  for (const t of TRAPS_2014) {
    const whole = rule(rules14, t.rule).d;
    const own = flat(trapText(whole, t));
    assert.ok(own.length > 50, t.id);
    const f = t.like ? `${own} ${flat(trapText(whole, { ...t, seg: t.like }))}` : own;
    assert.equal(t.magic, whole.startsWith('_Magic trap_'), `${t.id} magique`);
    assert.equal(t.tiers.length, 1, `${t.id} : pas de tranche en 5.1`);
    for (const c of t.checks) {
      if (c.none) { if (c.spell) assert.ok(f.includes(`_${c.spell}_ (DC ${c.dc})`), `${t.id} ${c.spell}`); continue; }
      if (c.magicRule) { assert.ok(general.includes('Intelligence (Arcana) check to detect or disarm a magic trap'), t.id); continue; }
      const ab = AB[c.ab];
      const ok = c.skill === 'perception' && !f.includes('Wisdom (Perception)')
        ? new RegExp(`DC (?:to spot[^.]* is|is) ${c.dc}\\b`).test(f) && general.includes('Wisdom (Perception) check against the trap\'s DC')
        : c.tools ? f.includes(`DC ${c.dc} Dexterity check using thieves' tools`)
          : f.includes(`DC ${c.dc} ${ab}${c.skill ? ` (${SK[c.skill]})` : ''} check`);
      assert.ok(ok, `${t.id} : ${c.k} DC ${c.dc} ${ab}`);
    }
    const t0 = t.tiers[0];
    if (t0.save) assert.ok(f.includes(`DC ${t0.save.dc} ${AB[t0.save.ab]} saving throw`), `${t.id} sauvegarde`);
    for (const x of t0.dmg) {
      if (t.fall && x.type === 'bludgeoning' && x.dice === '1d6') { assert.equal(t0.depth, 10); continue; } // règle de chute
      const txt = x.dice ? `${x.avg} (${x.dice}) ${DT[x.type].toLowerCase()} damage` : `${x.avg} ${DT[x.type].toLowerCase()} damage`;
      assert.ok(f.includes(txt), `${t.id} : ${txt}`);
    }
    assert.equal(/half as much damage/.test(f) && t.onSave === 'half', t.onSave === 'half', `${t.id} moitié`);
    if (t0.area) assert.ok(f.includes(t0.area.en), t.id);
    if (t.init) assert.ok(f.includes(`initiative with a +${t.init} bonus`), t.id);
    if (t.atk) { assert.ok(f.includes(`+${t.atk.bonus} bonus`) && f.includes('four darts'), t.id); assert.equal(t.atk.n, 4); assert.ok(f.includes('2 (1d4) piercing damage'), t.id); }
    for (const c of t.conds) assert.ok(f.includes({ restrained: 'restrained', prone: 'knocked prone', poisoned: 'poisoned for 1 hour' }[c.id]), `${t.id} ${c.id}`);
    // aucun DD ni dégât du texte absent de la table (sauf la variante empoisonnée de la fosse à pieux, dans fx)
    const variant = t.id === 'spiked-pit' ? [13, 22] : [];
    for (const m of own.matchAll(/DC (?:is |to spot[^.]* is )?(\d+)/g)) {
      const dc = Number(m[1]);
      const ok = variant.includes(dc) || t.checks.some((c) => c.dc === dc) || t0.save?.dc === dc;
      assert.ok(ok, `${t.id} : ${m[0]} absent de la table`);
    }
    for (const m of own.matchAll(/(\d+) \((\d+d\d+)\)/g)) {
      const ok = variant.includes(Number(m[1])) || t0.dmg.some((y) => y.avg === Number(m[1]) && y.dice === m[2]) || t.atk?.dmg.some((y) => y.avg === Number(m[1]) && y.dice === m[2]);
      assert.ok(ok, `${t.id} : ${m[0]} absent de la table`);
    }
    if (variant.length) assert.match(t.fx.en, /DC 13 Constitution save, 22 \(4d10\) poison/);
  }
});

test('tranches : niveau de groupe, tranche choisie, DD par tranche', () => {
  const roof = srdTrap('2024', 'collapsing-roof');
  assert.equal(partyLevel([]), 1); assert.equal(partyLevel([3, 4, 6]), 4); assert.equal(partyLevel([20, 20, 30]), 20);
  assert.equal(tierIndex(roof, 1), 0); assert.equal(tierIndex(roof, 5), 1); assert.equal(tierIndex(roof, 16), 2); assert.equal(tierIndex(roof, 20), 3);
  const stone = srdTrap('2024', 'rolling-stone');
  assert.equal(tierIndex(stone, 3), 0, 'sous la première tranche : la première'); assert.equal(tierIndex(stone, 18), 1);
  assert.equal(tierIndex(srdTrap('2014', 'collapsing-roof'), 12), 0);
  assert.equal(tierOf(roof, 9).lv[0], 1, 'index borné');
  const net = srdTrap('2024', 'falling-net');
  const esc = net.checks.find((c) => c.k === 'escape');
  assert.deepEqual([0, 1, 2, 3].map((i) => checkDc(net, esc, i)), [10, 12, 14, 16]);
  assert.deepEqual(checkRequest(net.checks[0]), { type: 'skill', id: 'perception' });
  assert.equal(checkRequest(net.checks[1]), null, 'désamorçage sans jet');
  assert.deepEqual(checkRequest(srdTrap('2014', 'falling-net').checks[2]), { type: 'ability', id: 'str' });
  assert.equal(srdTrap('2024', 'nope'), null);
  assert.equal(trapsOf('2014'), TRAPS_2014);
});

test('déclenchement : expression de dés, type principal, réussite, réarmement', () => {
  const spiked = srdTrap('2024', 'spiked-pit');
  assert.equal(damageExpr(spiked.tiers[0].dmg), '1d6+2d8');
  assert.equal(mainType(spiked.tiers[0].dmg), 'piercing');
  assert.deepEqual(triggerPlan(spiked, 0), { ab: '', dc: null, expr: '1d6+2d8', type: 'piercing', onSave: 'full', half: false, conds: [], parts: 2 });
  const darts = srdTrap('2024', 'poisoned-darts');
  assert.equal(triggerPlan(darts, 1, { darts: 3 }).expr, '6d6', 'trois fléchettes de 2d6');
  assert.equal(triggerPlan(darts, 1, { darts: 3 }).onSave, 'none');
  const needle = srdTrap('2014', 'poison-needle');
  assert.equal(triggerPlan(needle, 0).expr, '1+2d10');
  assert.equal(triggerPlan(needle, 0).onSave, 'full');
  assert.equal(triggerPlan(srdTrap('2024', 'collapsing-roof'), 2).dc, 17);
  assert.equal(triggerPlan(srdTrap('2024', 'collapsing-roof'), 2).half, true);
  assert.equal(resetsAfter(srdTrap('2024', 'fire-casting-statue'), 9), true);
  assert.equal(resetsAfter(darts, 2), true); assert.equal(resetsAfter(darts, 3), false);
  assert.equal(resetsAfter(spiked, 1), false);
});

test('texte du SRD : passage d’un piège seulement', () => {
  const d = rule(rules24, 't-example-traps').d;
  const seg = trapText(d, srdTrap('2024', 'hidden-pit'));
  assert.ok(seg.startsWith('**Hidden Pit** Nuisance Trap'));
  assert.ok(!seg.includes('Poisoned Darts'));
  assert.ok(trapText(d, srdTrap('2024', 'spiked-pit')).endsWith('Piercing'));
  const pit = trapText(rule(rules14, 'r-traps-pits').d, srdTrap('2014', 'locking-pit'));
  assert.ok(pit.startsWith('**_Locking Pit_**') && !pit.includes('Spiked Pit'));
  assert.equal(trapText('', srdTrap('2024', 'hidden-pit')), '');
});

test('piège maison : validé, borné, à la forme des pièges du SRD', () => {
  const t = normalizeTrap({
    name: '  Dalle glissante ', trigger: 'Marcher sur la dalle', fx: 'Glisse.', magic: 1, bogus: 'x',
    checks: [{ k: 'detect', skill: 'perception', dc: 12, act: 'search', what: 'la dalle' }, { k: 'disarm', none: true, what: 'sable' }],
    tiers: [{ lv: [1, 4], sev: 'nuisance', save: { ab: 'dex', dc: 12 }, dmg: [{ dice: '2D6 ', type: 'bludgeoning' }] }],
    onSave: 'none', conds: [{ id: 'prone' }, { id: 'nope' }],
  });
  assert.equal(t.name, 'Dalle glissante'); assert.equal(t.magic, true); assert.equal(t.bogus, undefined);
  assert.deepEqual(t.checks[0], { k: 'detect', ab: 'wis', skill: 'perception', dc: 12, act: 'search', what: { en: 'la dalle', fr: 'la dalle' } });
  assert.equal(t.checks[1].none, true);
  assert.deepEqual(t.tiers[0].dmg, [{ avg: 7, dice: '2d6', type: 'bludgeoning' }]);
  assert.deepEqual(t.conds, [{ id: 'prone', when: 'fail' }]);
  assert.equal(t.onSave, 'none');
  const hb = homebrewTrap('abc', t);
  assert.equal(hb.id, 'hb:abc'); assert.equal(triggerPlan(hb, 0).expr, '2d6');
  assert.deepEqual(normalizeTrap({ name: 'x' }).tiers, [{ lv: null, sev: null, save: null, dmg: [] }]);
  for (const bad of [{}, { name: 'x', tiers: [{ dmg: [{ dice: 'beaucoup', type: 'fire' }] }] }, { name: 'x', tiers: [{ dmg: [{ dice: '1d6', type: 'nope' }] }] },
    { name: 'x', checks: [{ skill: 'perception', dc: 99 }] }, { name: 'x', tiers: [{ lv: [5, 2] }] }, { name: 'x', tiers: [{}, {}, {}, {}, {}] }]) {
    assert.throws(() => normalizeTrap(bad), (e) => isTrapError(e), JSON.stringify(bad));
  }
});

test('piège posé : référence, état, journal bornés', () => {
  assert.equal(validRef('srd:hidden-pit'), true); assert.equal(validRef('hb:01ABC'), true); assert.equal(validRef('x:1'), false);
  assert.equal(normalizePlaced({ id: 't1', ref: 'bad' }), null);
  const p = normalizePlaced({ id: 't1', ref: 'srd:hidden-pit', tier: 9, st: 'zzz', room: 'r00002', tok: 'k1', name: 'a'.repeat(200), log: Array.from({ length: 10 }, (_, i) => ({ k: 'search', at: `t${i}`, req: 'r1', dc: 15 })), junk: 1 });
  assert.equal(p.tier, 0); assert.equal(p.st, 'armed'); assert.equal(p.room, 'r00002'); assert.equal(p.tok, 'k1');
  assert.equal(p.name.length, 80); assert.equal(p.log.length, 6); assert.equal(p.log.at(-1).at, 't9'); assert.equal(p.junk, undefined);
});

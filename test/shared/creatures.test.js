// 2.5 (J3) « Créatures du personnage » : modèle pur (shared/creatures.js) et actions de fiche (shared/rules/creatures.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as R from '../../shared/rules/index.js';
import {
  parseAttack, blockAttacks, creatureStats, steedStats, wildShapeRules, eligible, normalizeCreatures, normalizeCreature,
  creatureHpOp, creatureHpState, attackExpr, damageExpr, wildFormOf, fightable, parseSpeeds, nextCreatureName,
  creatureKey, parseCreatureKey, CREATURE_LIMITS, creatureSummary, creatureInitMod, creatureName,
} from '../../shared/creatures.js';

const load = (rs = '') => JSON.parse(fs.readFileSync(new URL(`../../web/data/${rs}srd-monstres.json`, import.meta.url), 'utf8'));
const MON = load();
const mon = (id) => MON.find((m) => m.id === id);
const druid = (level) => R.newSheet({ name: 'Brin', species: 'elf', classes: [{ id: 'druid', level }] });
const paladin = () => R.newSheet({ name: 'Ser', species: 'human', classes: [{ id: 'paladin', level: 5 }] });
const apply = (s, action, args, lang = 'fr') => R.apply(s, action, args, { lang, now: '2026-12-06T20:00:00.000Z' });

test('attaques : toutes les attaques des blocs de toutes les versions de règles se lisent (bonus, dégâts)', () => {
  for (const rs of ['', 'rulesets/srd51/', 'rulesets/a5e/', 'rulesets/bfrd/']) {
    let n = 0;
    for (const m of load(rs)) {
      for (const [name, text] of m.ac_ || []) {
        if (!/(Melee|Ranged)[^:]*Attack/.test(text)) continue;
        n++;
        const a = parseAttack(name, text);
        assert.ok(a, `${rs}${m.id} ${name}`);
        assert.ok(Number.isFinite(a.hit), `${rs}${m.id} ${name} : bonus`);
        if (/Hit:_?\s*\d+/.test(text)) assert.ok(a.dmg, `${rs}${m.id} ${name} : dégâts`);
        if (a.dmg) assert.doesNotThrow(() => R.parseDice(damageExpr(a)), `${rs}${m.id} ${name} : ${damageExpr(a)}`);
      }
    }
    assert.ok(n > 400, `${rs} : ${n} attaques`);
  }
  const bite = parseAttack('Bite', 'Melee Attack Roll: +4, reach 5 ft. Hit: 1 Piercing damage plus 2 (1d4) Poison damage.');
  assert.deepEqual([bite.k, bite.hit, bite.reach, bite.dmg, bite.type, bite.plus[0].dmg, bite.plus[0].type], ['melee', 4, 5, '1', 'piercing', '1d4', 'poison']);
  const bow = blockAttacks(mon('skeleton'))[1];
  assert.deepEqual([bow.n, bow.k, bow.range, bow.dmg], ['Shortbow', 'ranged', '80/320', '1d6+3']);
  const old = parseAttack('Claws', 'Melee Weapon Attack: +0 to hit, reach 5 ft., one target. Hit: 1 slashing damage.');
  assert.deepEqual([old.hit, old.dmg, old.type], [0, '1', 'slashing']);
  // un bonus sous condition (charge du cheval de guerre) reste dans le texte, pas dans les dégâts
  assert.deepEqual(blockAttacks(mon('warhorse'))[0].plus, []);
  assert.equal(parseAttack('Dash', 'The cat moves.'), null);
});

test('bloc figé : CA, PV, vitesses, caractéristiques, initiative, attaques, traits', () => {
  const cat = creatureStats(mon('cat'));
  assert.equal(cat.ref, 'cat'); assert.equal(cat.n, 'Cat'); assert.equal(cat.fr, 'Chat');
  assert.deepEqual([cat.ac, cat.hp, cat.init, cat.cr, cat.ty, cat.sz], [12, 2, 2, 0, 'beast', 'Tiny']);
  assert.deepEqual(cat.speeds, { walk: 40, climb: 40 });
  assert.equal(cat.atk[0].n, 'Scratch'); assert.equal(cat.tr[0][0], 'Jumper');
  const bear = creatureStats(mon('brown-bear'));
  assert.deepEqual(bear.atk.map((a) => a.n), ['Bite', 'Claw']);
  assert.deepEqual(bear.acts.map((a) => a[0]), ['Multiattack']);
  assert.deepEqual(parseSpeeds('5 ft., Fly 60 ft. (hover)'), { walk: 5, fly: 60, hover: true });
  assert.ok(JSON.stringify(creatureStats(mon('ancient-red-dragon'))).length < 6000, 'bloc borné');
});

test('Find Steed : bloc du sort selon le niveau et le type', () => {
  const s2 = steedStats(2, 'fey'), s4 = steedStats(4, 'fiend');
  assert.deepEqual([s2.ac, s2.hp, s2.speeds.fly, s2.atk[0].dmg, s2.atk[0].type, s2.atk[0].hitFrom], [12, 25, undefined, '1d8+2', 'psychic', 'spell']);
  assert.deepEqual([s4.ac, s4.hp, s4.speeds.fly, s4.atk[0].type], [14, 45, 60, 'necrotic']);
  assert.match(s4.ba[0][0], /Fell Glare/);
  assert.equal(attackExpr(s2.atk[0], { spellAttack: 5 }), '1d20+5');
  assert.equal(attackExpr(s2.atk[0]), null);
});

test('Wild Shape : table « Beast Shapes », formes permises (proposées, jamais imposées)', () => {
  assert.equal(wildShapeRules(1), null);
  assert.deepEqual(wildShapeRules(2), { forms: 4, maxCr: 0.25, fly: false });
  assert.deepEqual(wildShapeRules(5), { forms: 6, maxCr: 0.5, fly: false });
  assert.deepEqual(wildShapeRules(8), { forms: 8, maxCr: 1, fly: true });
  assert.deepEqual(eligible('wildshape', mon('wolf'), { druidLevel: 2 }), { ok: true, why: [] });
  assert.deepEqual(eligible('wildshape', mon('brown-bear'), { druidLevel: 2 }).why, ['cr']);
  assert.deepEqual(eligible('wildshape', mon('owl'), { druidLevel: 2 }).why, ['fly']);
  assert.ok(eligible('wildshape', mon('owl'), { druidLevel: 8 }).ok);
  assert.deepEqual(eligible('wildshape', mon('skeleton'), { druidLevel: 8 }).why, ['not-beast']);
  assert.ok(eligible('familiar', mon('cat')).ok);
  assert.deepEqual(eligible('familiar', mon('wolf')).why, ['cr']);
  assert.ok(eligible('undead', mon('zombie')).ok);
  assert.deepEqual(eligible('undead', mon('ghoul')).why, ['not-animate-dead']);
});

test('normalisation : genres, identifiants, bornes, liste de 24 au plus ; forme sauvage sans PV', () => {
  assert.equal(normalizeCreature({ id: 'x', kind: 'dragon' }), null);
  assert.equal(normalizeCreature({ id: '../x', kind: 'other' }), null);
  const c = normalizeCreature({ id: 'a', kind: 'other', name: 'x'.repeat(200), hp: { current: 99, max: 10 }, conditions: ['prone', 'prone', 'x'.repeat(90)], ac: 99, stats: { atk: [{ n: 'Bite', hit: 99, dmg: 'rm -rf' }] } });
  assert.equal(c.name.length, CREATURE_LIMITS.name); assert.deepEqual(c.hp, { current: 10, max: 10, temp: 0 });
  assert.deepEqual(c.conditions.length, 2); assert.equal(c.ac, 40);
  assert.equal(c.stats.atk[0].hit, 30); assert.equal(c.stats.atk[0].dmg, '');
  const w = normalizeCreature({ id: 'w', kind: 'wildshape', hp: { current: 3, max: 5 }, stats: creatureStats(mon('wolf')) });
  assert.equal(w.hp, undefined); assert.equal(w.ac, 12);
  const many = normalizeCreatures(Array.from({ length: 40 }, (_, i) => ({ id: `c${i}`, kind: 'undead', name: `S${i}` })).concat([{ id: 'c1', kind: 'other' }]));
  assert.equal(many.length, CREATURE_LIMITS.list);
  assert.equal(nextCreatureName('Skeleton', ['Skeleton', 'Skeleton 2']), 'Skeleton 3');
  assert.deepEqual(parseCreatureKey(creatureKey('abc', 'cr1')), { charId: 'abc', id: 'cr1' });
  assert.equal(parseCreatureKey('a:b:c'), null);
});

test('PV : dégâts sur les PV temporaires d’abord, soins plafonnés, état de santé', () => {
  const c = normalizeCreature({ id: 'a', kind: 'other', name: 'Loup', hp: { current: 11, max: 11, temp: 3 } });
  assert.deepEqual(creatureHpOp(c, 'damage', 5), { before: 11, after: 9, taken: 5, healed: 0, temp: -3 });
  assert.equal(creatureHpState(c), 'hurt');
  creatureHpOp(c, 'damage', 50); assert.equal(c.hp.current, 0); assert.equal(creatureHpState(c), 'down');
  creatureHpOp(c, 'heal', 100); assert.equal(c.hp.current, 11);
  creatureHpOp(c, 'temp', 2); creatureHpOp(c, 'temp', 1); assert.equal(c.hp.temp, 2);
  assert.equal(damageExpr({ dmg: '1d6+2', plus: [{ dmg: '1d4' }] }, { crit: true }), '2d6+2+2d4');
  assert.equal(creatureInitMod({ stats: { ab: [10, 16, 10, 10, 10, 10] } }), 3);
  assert.deepEqual(creatureSummary(c), { id: 'a', kind: 'other', name: 'Loup', active: true, hpState: 'unhurt', conditions: [] });
});

test('moteur : familier (un seul, nouvelle forme), règles du sort, bilingue', () => {
  let s = R.newSheet({ name: 'Mage', classes: [{ id: 'wizard', level: 3 }] });
  let r = apply(s, 'creatureAdd', { kind: 'familiar', ref: 'cat', block: mon('cat'), name: 'Moustache', type: 'fey' });
  s = r.sheet;
  assert.equal(s.creatures.length, 1);
  const cat = s.creatures[0];
  assert.deepEqual([cat.kind, cat.name, cat.type, cat.ref, cat.hp.max, cat.ac, cat.active], ['familiar', 'Moustache', 'fey', 'cat', 2, 12, true]);
  assert.match(r.q, /Familier ajouté : Moustache/);
  assert.ok(r.msgs.some((m) => m.code === 'familiar-rules'));
  assert.equal(R.apply(s, 'creatureAdd', { kind: 'familiar', block: mon('cat') }, { lang: 'en' }).msgs.length > 0, true);
  // relancer le sort : même familier, nouvelle forme
  r = apply(s, 'creatureAdd', { kind: 'familiar', ref: 'owl', block: mon('owl') });
  assert.equal(r.sheet.creatures.length, 1);
  assert.equal(r.sheet.creatures[0].id, cat.id); assert.equal(r.sheet.creatures[0].name, 'Moustache'); assert.equal(r.sheet.creatures[0].ref, 'owl'); assert.equal(r.sheet.creatures[0].type, 'fey');
  assert.ok(r.msgs.some((m) => m.code === 'creature-replaced'));
  // forme hors des règles du sort : signalée, pas refusée
  r = apply(s, 'creatureAdd', { kind: 'familiar', ref: 'wolf', block: mon('wolf') });
  assert.ok(r.msgs.some((m) => m.code === 'creature-eligible' && m.params.why.includes('cr')));
  // en anglais : libellés anglais seuls
  const en = R.apply(R.newSheet({ name: 'X' }), 'creatureAdd', { kind: 'familiar', block: mon('cat') }, { lang: 'en' });
  assert.match(en.q, /^Familiar added: Cat$/);
  // sans nom donné, la fiche ne dépend pas de la langue : le nom affiché vient du bloc
  assert.equal(en.sheet.creatures[0].name, '');
  assert.equal(creatureName(en.sheet.creatures[0], 'en'), 'Cat');
  assert.equal(creatureName(apply(R.newSheet({ name: 'X' }), 'creatureAdd', { kind: 'familiar', block: mon('cat') }).sheet.creatures[0], 'fr'), 'Chat');
});

test('moteur : destrier (bloc du sort, remplacé, niveau recalculé), morts-vivants numérotés', () => {
  let s = paladin();
  s = apply(s, 'creatureAdd', { kind: 'steed', level: 2, type: 'celestial', name: 'Aube' }).sheet;
  let st = s.creatures[0];
  assert.deepEqual([st.ac, st.hp.max, st.level, st.stats.atk[0].type], [12, 25, 2, 'radiant']);
  s = apply(s, 'creatureHp', { id: st.id, op: 'damage', amount: 5 }).sheet;
  s = apply(s, 'creatureSet', { id: st.id, level: 4 }).sheet;
  st = s.creatures[0];
  assert.deepEqual([st.ac, st.hp.max, st.hp.current, st.stats.speeds.fly], [14, 45, 40, 60]);
  const r = apply(s, 'creatureAdd', { kind: 'steed', level: 3, type: 'fiend' });
  assert.equal(r.sheet.creatures.length, 1); assert.equal(r.sheet.creatures[0].hp.current, 35); assert.equal(r.sheet.creatures[0].name, 'Aube');
  let n = R.newSheet({ name: 'Nécro', classes: [{ id: 'wizard', level: 5 }] });
  n = apply(n, 'creatureAdd', { kind: 'undead', ref: 'skeleton', block: mon('skeleton'), count: 2 }).sheet;
  n = apply(n, 'creatureAdd', { kind: 'undead', ref: 'zombie', block: mon('zombie') }).sheet;
  assert.deepEqual(n.creatures.map((c) => creatureName(c, 'fr')), ['Squelette', 'Squelette 2', 'Zombi']);
  assert.deepEqual(n.creatures.map((c) => creatureName(c, 'en')), ['Skeleton', 'Skeleton 2', 'Zombie']);
  assert.equal(n.creatures[0].since, '2026-12-06T20:00:00.000Z');
  n = apply(n, 'creatureAdd', { kind: 'undead', block: mon('skeleton'), count: 13 }).sheet;
  assert.equal(n.creatures.length, 16);
  assert.throws(() => apply(n, 'creatureAdd', { kind: 'undead', block: mon('skeleton'), count: 13 }), (e) => e.code === 'creature-limit');
});

test('moteur : PV et états ; à 0 PV, ce que dit le SRD est proposé (jamais appliqué)', () => {
  let s = R.newSheet({ name: 'Mage', classes: [{ id: 'wizard', level: 5 }] });
  s = apply(s, 'creatureAdd', { kind: 'familiar', block: mon('cat') }).sheet;
  s = apply(s, 'creatureAdd', { kind: 'undead', block: mon('zombie') }).sheet;
  const [cat, zombie] = s.creatures;
  let r = apply(s, 'creatureHp', { id: cat.id, op: 'damage', amount: 5 });
  assert.equal(r.sheet.creatures[0].hp.current, 0);
  assert.equal(r.sheet.creatures[0].active, true, 'pas retiré tout seul');
  const off = r.msgs.find((m) => m.code === 'creature-gone');
  assert.deepEqual(off.offer, { action: 'creatureSet', args: { id: cat.id, active: false } });
  r = apply(s, 'creatureHp', { id: zombie.id, op: 'damage', amount: 20 });
  assert.deepEqual(r.msgs.find((m) => m.code === 'undead-fortitude').offer, { action: 'creatureHp', args: { id: zombie.id, op: 'set', amount: 1 } });
  assert.equal(r.msgs.find((m) => m.code === 'undead-fortitude').params.dc, 25);
  assert.ok(r.msgs.some((m) => m.code === 'creature-down' && m.offer.action === 'creatureRemove'));
  r = apply(s, 'creatureCond', { id: cat.id, conditions: ['Prone', 'à terre', 'poisoned'] });
  assert.deepEqual(r.sheet.creatures[0].conditions, ['prone', 'poisoned']);
  assert.match(r.d, /Prone \(À terre\)/);
  r = apply(r.sheet, 'creatureCond', { id: cat.id, cond: 'prone', on: false });
  assert.deepEqual(r.sheet.creatures[0].conditions, ['poisoned']);
  assert.throws(() => apply(s, 'creatureHp', { id: 'nope', op: 'damage', amount: 1 }), (e) => e.code === 'creature-not-found');
  assert.throws(() => apply(s, 'creatureHp', { id: cat.id, op: 'damage', amount: -3 }), (e) => e.code === 'invalid-number');
  r = apply(s, 'creatureSet', { id: cat.id, active: false });
  assert.equal(r.sheet.creatures[0].active, false);
  assert.deepEqual(fightable(r.sheet).map((c) => c.id), [zombie.id]);
  r = apply(r.sheet, 'creatureRemove', { id: cat.id });
  assert.deepEqual(r.sheet.creatures.map((c) => c.id), [zombie.id]);
});

test('moteur : Forme sauvage — formes connues sans PV, la forme prise est liée à l’effet, la carte suit l’effet', () => {
  let s = druid(2);
  s = apply(s, 'creatureAdd', { kind: 'wildshape', ref: 'wolf', block: mon('wolf') }).sheet;
  assert.throws(() => apply(s, 'creatureAdd', { kind: 'wildshape', ref: 'wolf', block: mon('wolf') }), (e) => e.code === 'creature-known');
  const r = apply(s, 'creatureAdd', { kind: 'wildshape', ref: 'owl', block: mon('owl') });
  assert.ok(r.msgs.some((m) => m.code === 'creature-eligible' && m.params.why.includes('fly')));
  for (const id of ['rat', 'spider', 'riding-horse']) s = apply(s, 'creatureAdd', { kind: 'wildshape', ref: id, block: mon(id) }).sheet;
  assert.ok(apply(s, 'creatureAdd', { kind: 'wildshape', ref: 'cat', block: mon('cat') }).msgs.some((m) => m.code === 'wild-shape-forms'));
  const wolf = s.creatures.find((c) => c.ref === 'wolf');
  assert.equal(wolf.hp, undefined);
  assert.throws(() => apply(s, 'creatureHp', { id: wolf.id, op: 'damage', amount: 1 }), (e) => e.code === 'creature-no-hp');
  assert.equal(wildFormOf(s), null);
  assert.throws(() => apply(s, 'feature', { id: 'wild-shape', creature: 'nope' }), (e) => e.code === 'wild-form-unknown');
  const w = apply(s, 'feature', { id: 'wild-shape', creature: wolf.id });
  assert.equal(w.sheet.hp.temp, 2, 'PV temporaires = niveau de druide (inchangé)');
  const f = wildFormOf(w.sheet);
  assert.equal(f.creature.id, wolf.id); assert.equal(f.effect.name, 'Wild Shape: Wolf (Forme sauvage : Loup)'); assert.equal(f.effect.nameEn, 'Wild Shape: Wolf');
  assert.match(w.d, /Loup : CA 12/);
  const out = apply(w.sheet, 'effectRemove', { id: f.effect.id });
  assert.equal(wildFormOf(out.sheet), null);
  // sans forme choisie : comme avant
  assert.equal(wildFormOf(apply(s, 'feature', { id: 'wild-shape' }).sheet).creature, null);
});

test('plateau : jeton d’une créature (cr) gardé, déplacé par son joueur, visible sous le brouillard comme son personnage', async () => {
  const { projectBoard, applyBoardOp, tokenFromCombatant, combatantsInTemplate, playerColor } = await import('../../shared/board.js');
  const { generate, modelToData } = await import('../../shared/mapgen.js');
  const { cellCenter, gridInfo } = await import('../../shared/mapdata.js');
  const ally = { id: 'cmbA', kind: 'ally', name: 'Chat', ownerId: 'u1', creature: { charId: 'ch1', id: 'cr9' } };
  const t = tokenFromCombatant(ally, { id: 'tk1', x: 5, y: 5, size: 'T' });
  assert.deepEqual([t.k, t.cr, t.ctrl, t.color, t.combatantId, t.size], ['npc', 'ch1:cr9', 'u1', playerColor('u1'), 'cmbA', 'T']);
  const m = generate({ type: 'dungeon', cols: 20, rows: 16, seed: 'cr' });
  const data = modelToData(m, { fog: true });
  const [x9, y9] = cellCenter(m, 99);
  const board = { tokens: [{ ...t, x: x9, y: y9 }, { id: 'tk2', k: 'npc', name: 'PNJ', x: x9, y: y9 }], playersMove: true };
  assert.deepEqual(projectBoard(board, { mapData: data }).tokens.map((x) => x.id), ['tk1'], 'la créature d’un joueur reste visible sous le brouillard');
  const moved = applyBoardOp(board, { op: 'move', id: 'tk1', x: x9 + 10, y: y9 }, { full: false, userId: 'u1', canWrite: true });
  assert.equal(moved.tokens[0].cr, 'ch1:cr9');
  assert.throws(() => applyBoardOp(board, { op: 'move', id: 'tk1', x: x9 + 10, y: y9 }, { full: false, userId: 'u2', canWrite: true }));
  const up = applyBoardOp(board, { op: 'update', id: 'tk2', patch: { cr: 'ch1:cr9' } }, { full: true });
  assert.equal(up.tokens[1].cr, 'ch1:cr9');
  const g = gridInfo(data.grid);
  assert.deepEqual(combatantsInTemplate(g, { shape: 'sphere', x: x9, y: y9, size: 5 }, [{ id: 'tk3', k: 'npc', name: 'x', x: x9, y: y9, size: 'M', cr: 'ch1:cr9' }], [ally]), ['cmbA']);
});

test('annulation : seules les créatures changées par le geste annulé reviennent en arrière', async () => {
  const { undoCreatures } = await import('../../shared/creatures.js');
  const a = { id: 'a', hp: { current: 5 } }, b = { id: 'b', hp: { current: 9 } };
  // le joueur a ajouté c ; le MJ a ensuite blessé b : annuler retire c, garde la blessure de b
  const before = [a, b], after = [a, b, { id: 'c' }], current = [a, { id: 'b', hp: { current: 2 } }, { id: 'c' }];
  assert.deepEqual(undoCreatures(before, after, current), [a, { id: 'b', hp: { current: 2 } }]);
  // le joueur a retiré a : il revient à sa place
  assert.deepEqual(undoCreatures([a, b], [b], [{ id: 'b', hp: { current: 1 } }]).map((x) => x.id), ['a', 'b']);
  // le geste annulé ne touchait pas aux créatures : l'état actuel reste
  assert.equal(undoCreatures([a], [a], current), current);
});

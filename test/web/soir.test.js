// 2.0 (chantier F) « Soirée » : logique pure de « Mon tour », des rappels, du bilan, des dés physiques et du résumé
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as R from '../../shared/rules/index.js';
import { myFeatures } from '../../shared/phrases.js';
import { commonPhrases } from '../../shared/phrases.js';
import {
  TURN_ACTIONS, turnFlags, turnFeatures, turnReminders, hasHealingPotion, roundsOf, EFFECT_SUGGESTIONS, combatBilan, defeatedXp,
  momentOf, pauseOf, inPlay, isUrgent, givenFields, readGivenValues, recapTemplate, logEntry,
} from '../../web/src/views/_soiree-logic.js';

const srd = JSON.parse(fs.readFileSync(new URL('../../web/data/srd-classes.json', import.meta.url)));
const spells = JSON.parse(fs.readFileSync(new URL('../../web/data/srd-sorts.json', import.meta.url)));
const sheetOf = (o) => R.newSheet({ name: 'X', hp: 30, ...o });
const T = (k, v) => `${k}${v ? JSON.stringify(v) : ''}`;

test('« Mon tour » : les 12 actions du glossaire SRD, avec leur nom français', () => {
  assert.deepEqual(TURN_ACTIONS, ['attack', 'dash', 'disengage', 'dodge', 'help', 'hide', 'influence', 'magic', 'ready', 'search', 'study', 'utilize']);
  const common = commonPhrases();
  // chaque action a sa phrase « à dire » dans le socle commun (shared/phrases.js)
  for (const a of TURN_ACTIONS) assert.ok(common.some((p) => p.id === 'c-' + a), `phrase c-${a}`);
});

test('« Mon tour » : action bonus et réaction tirées de la fiche (roublard, moine, guerrier), sans rien inventer', () => {
  const rogue = sheetOf({ class: 'rogue', species: 'halfling', level: 5 });
  const d = R.derive(rogue);
  const f = turnFeatures(d, myFeatures(rogue, { srd, derived: d }));
  assert.ok(f.bonus.some((x) => x.en === 'Cunning Action'), JSON.stringify(f.bonus.map((x) => x.en)));
  assert.ok(f.reaction.some((x) => x.en === 'Uncanny Dodge'), JSON.stringify(f.reaction.map((x) => x.en)));
  assert.ok(f.reaction.some((x) => x.en === 'Opportunity Attack'), 'réaction de tout le monde');
  assert.ok(!f.bonus.some((x) => /Flurry/.test(x.en)), 'pas de technique de moine chez un roublard');
  const monk = sheetOf({ class: 'monk', species: 'orc', level: 4 });
  const dm = R.derive(monk);
  const fm = turnFeatures(dm, myFeatures(monk, { srd, derived: dm }));
  const flurry = fm.bonus.find((x) => x.en === 'Flurry of Blows');
  assert.ok(flurry, JSON.stringify(fm.bonus.map((x) => x.en)));
  assert.equal(flurry.feature, 'flurry-of-blows', 'aptitude en un geste (action feature du moteur)');
  assert.deepEqual(flurry.uses, { value: 4, max: 4 });
  assert.ok(fm.bonus.some((x) => x.option === 'martial-arts-bonus'), 'frappe bonus d’Arts martiaux');
  assert.ok(fm.bonus.some((x) => x.en === 'Adrenaline Rush'), 'trait d’espèce (orc)');
  assert.equal(new Set(fm.bonus.map((x) => x.en.toLowerCase())).size, fm.bonus.length, 'aucun doublon');
  const fighter = sheetOf({ class: 'fighter', species: 'human', level: 3 });
  const df = R.derive(fighter);
  assert.ok(turnFeatures(df, myFeatures(fighter, { srd, derived: df })).bonus.some((x) => x.feature === 'second-wind'));
  // potion de soins : action bonus seulement si le sac en contient une
  assert.equal(hasHealingPotion(fighter), false);
  assert.ok(!turnFeatures(df, [], { potion: false }).bonus.some((x) => x.key === 'potion'));
  fighter.inventory.push({ id: 'p1', name: 'Potion de soins', qty: 2 });
  assert.equal(hasHealingPotion(fighter), true);
  assert.ok(turnFeatures(df, [], { potion: true }).bonus.some((x) => x.key === 'potion'));
});

test('« Mon tour » : cases lues sur le suivi de combat de la fiche (moteur combatFlag), décochées hors combat', () => {
  let s = sheetOf({ class: 'rogue', species: 'halfling', level: 3 });
  assert.deepEqual(turnFlags(s), { move: false, action: false, bonus: false, reaction: false, acts: [], extra: false, savage: false, sneak: false });
  s = R.apply(s, 'combatStart', { init: 15 }).sheet;
  s = R.apply(s, 'combatFlag', { key: 'act.dash', on: true }).sheet;
  s = R.apply(s, 'combatFlag', { key: 'reaction', on: true }).sheet;
  const f = turnFlags(s);
  assert.equal(f.action, true); assert.deepEqual(f.acts, ['dash']); assert.equal(f.reaction, true); assert.equal(f.bonus, false);
  // début du tour suivant (combatRound) : tout revient, la réaction comprise (SRD p. 10)
  s = R.apply(s, 'combatRound', {}).sheet;
  assert.deepEqual(turnFlags(s).acts, []); assert.equal(turnFlags(s).reaction, false);
  // fin du combat : plus rien de coché, bilan compté
  s = R.apply(s, 'combatFlag', { key: 'act.attack', on: true }).sheet;
  s = R.apply(s, 'combatEnd', { recover: false }).sheet;
  assert.equal(turnFlags(s).action, false);
  assert.equal(s.combat.last.flags['act.dash'], 1);
  assert.equal(s.combat.last.flags['act.attack'], 1);
});

test('rappels générés depuis la fiche : action bonus disponible, réaction prête, PV bas, ressource de repos court, états', () => {
  let s = sheetOf({ class: 'monk', species: 'orc', level: 4, hp: 31 });
  let d = R.derive(s);
  const feats = turnFeatures(d, myFeatures(s, { srd, derived: d }));
  let rem = turnReminders(d, { flags: turnFlags(s), feats, myTurn: true, inCombat: true });
  const ids = rem.map((r) => r.id);
  assert.ok(ids.includes('bonus') && ids.includes('reaction') && ids.includes('shortRest'), ids.join(','));
  assert.ok(rem.find((r) => r.id === 'shortRest').vars.list.some((x) => x.id === 'focus'), 'points de crédo jamais entamés');
  // hors de mon tour : pas de rappel d'action bonus ; hors combat : ni action bonus ni réaction
  assert.ok(!turnReminders(d, { feats, myTurn: false, inCombat: true }).some((r) => r.id === 'bonus'));
  assert.ok(!turnReminders(d, { feats, myTurn: false, inCombat: false }).some((r) => r.id === 'reaction'));
  // PV bas (En péril : la moitié ou moins), à terre, états avec leur aide SRD, vitesse 0
  s = R.apply(s, 'damage', { amount: 20 }).sheet;
  s = R.apply(s, 'condition', { id: 'grappled' }).sheet;
  d = R.derive(s);
  rem = turnReminders(d, { feats, myTurn: true, inCombat: true });
  assert.ok(rem.some((r) => r.id === 'bloodied' && r.vars.cur === 11));
  assert.ok(rem.some((r) => r.id === 'cond' && r.vars.cond.id === 'grappled'));
  assert.ok(rem.some((r) => r.id === 'speedZero'));
  // action bonus déjà prise : plus de rappel
  s = R.apply(s, 'combatStart', {}).sheet;
  s = R.apply(s, 'combatFlag', { key: 'bonus', on: true }).sheet;
  assert.ok(!turnReminders(R.derive(s), { flags: turnFlags(s), feats, myTurn: true, inCombat: true }).some((r) => r.id === 'bonus'));
  s = R.apply(s, 'damage', { amount: 50 }).sheet;
  assert.ok(turnReminders(R.derive(s), { feats, inCombat: true }).some((r) => r.id === 'down'));
});

test('effets en cours : durées SRD en rounds (1 minute = 10 rounds), suggestions tirées des données', () => {
  assert.equal(roundsOf('up to 1 minute'), 10);
  assert.equal(roundsOf('up to 10 minutes'), 100);
  assert.equal(roundsOf('1 round'), 1);
  assert.equal(roundsOf('up to 1 hour'), 600);
  assert.equal(roundsOf('Instantaneous'), 0);
  for (const id of EFFECT_SUGGESTIONS) assert.ok(spells.some((x) => x.id === id), `sort ${id} absent des données SRD`);
  assert.equal(roundsOf(spells.find((x) => x.id === 'bless').dur), 10);
});

test('bilan de combat (R15) : résumé du moteur, ressources dépensées, jets et 20 naturels ; XP SRD des vaincus', () => {
  let s = sheetOf({ class: 'monk', species: 'orc', level: 4, hp: 31 });
  const start = Object.fromEntries(R.derive(s).resources.map((r) => [r.id, r.used || 0]));
  s = R.apply(s, 'combatStart', { init: 12 }, { now: '2026-12-03T20:00:00.000Z' }).sheet;
  s = R.apply(s, 'feature', { id: 'flurry-of-blows' }).sheet;
  s = R.apply(s, 'damage', { amount: 7 }).sheet;
  s = R.apply(s, 'combatRound', {}).sheet;
  s = R.apply(s, 'combatEnd', { recover: false }, { now: '2026-12-03T20:10:00.000Z' }).sheet;
  const rolls = [
    { createdAt: '2026-12-03T20:01:00.000Z', result: { nat: 20, crit: true } }, { createdAt: '2026-12-03T20:02:00.000Z', result: { nat: 1 } },
    { createdAt: '2026-12-03T20:03:00.000Z', result: { nat: null } }, { createdAt: '2026-12-03T19:00:00.000Z', result: { nat: 20 } },
  ];
  const b = combatBilan(s.combat.last, { resStart: start, resources: R.derive(s).resources, rolls });
  assert.equal(b.taken, 7); assert.equal(b.turns, 2, 'début de combat puis un début de tour : deux tours'); assert.equal(b.bonus, 1);
  assert.deepEqual(b.spent.map((x) => [x.id, x.n]), [['focus', 1]]);
  assert.equal(b.rolls, 3, 'seulement les jets pendant le combat'); assert.equal(b.nat20, 1); assert.equal(b.nat1, 1); assert.equal(b.crits, 1);
  const monsters = new Map([['goblin-warrior', { xp: 50 }], ['goblin-boss', { xp: 200 }]]);
  const xp = defeatedXp([
    { kind: 'npc', name: 'Goblin Warrior 1', hpState: 'dead', srd: { id: 'goblin-warrior' } }, { kind: 'npc', name: 'Goblin Warrior 2', hpState: 'down', srd: { id: 'goblin-warrior' } },
    { kind: 'npc', name: 'Goblin Boss', hpState: 'hurt', srd: { id: 'goblin-boss' } }, { kind: 'pc', name: 'Tobin', hpState: 'down' }, { kind: 'npc', name: 'Rat', hpState: 'dead' },
  ], monsters);
  assert.equal(xp.total, 100);
  assert.deepEqual(xp.list.map((x) => [x.name, x.n, x.xp, x.known]), [['Goblin Warrior', 2, 100, true], ['Rat', 1, 0, false]]);
});

test('moment de la soirée, pause, avis urgents', () => {
  const now = Date.parse('2026-12-05T12:00:00Z');
  assert.equal(momentOf({ live: { id: 's' }, now }), 'live');
  assert.equal(momentOf({ lastEnded: { data: { endedAt: '2026-12-04T23:00:00Z' } }, now }), 'after');
  assert.equal(momentOf({ lastEnded: { data: { endedAt: '2026-11-20T23:00:00Z' } }, now }), 'before');
  assert.equal(momentOf({ now }), 'before');
  const s = { data: { status: 'live', present: ['u1'], pause: null } };
  assert.equal(inPlay(s, 'u1'), true); assert.equal(inPlay(s, 'u2'), false);
  assert.equal(pauseOf(s), null);
  s.data.pause = { at: '2026-12-05T21:00:00Z' };
  assert.equal(inPlay(s, 'u1'), false); assert.ok(pauseOf(s));
  assert.ok(isUrgent({ kind: 'your_turn' }) && isUrgent({ kind: 'init_call' }) && !isUrgent({ kind: 'comment' }));
  assert.deepEqual(logEntry({ code: 'call', p: {} }), { code: 'initCall' });
});

test('dés physiques : champs demandés (deux d20 en avantage ou désavantage), valeurs vérifiées, tout ou rien pour les autres dés', () => {
  assert.deepEqual(givenFields('1d20+5'), { d20: 1, dice: [] });
  assert.deepEqual(givenFields('1d20+5', { adv: true }), { d20: 2, dice: [] });
  assert.deepEqual(givenFields('1d20+5', { adv: true, dis: true }), { d20: 1, dice: [] }, 'avantage et désavantage s’annulent');
  assert.deepEqual(givenFields('2d6+1d8+3'), { d20: 0, dice: [{ f: 6, i: 0 }, { f: 6, i: 1 }, { f: 8, i: 2 }] });
  assert.equal(givenFields('n’importe quoi'), null);
  const f = givenFields('1d20+5', { dis: true });
  assert.deepEqual(readGivenValues({ g0: '4', g1: '15' }, f), { ok: true, given: [4, 15] });
  assert.equal(readGivenValues({ g0: '21', g1: '3' }, f).error, 'd20');
  assert.equal(readGivenValues({ g0: '' }, givenFields('1d20')).error, 'd20');
  const g = givenFields('2d6+1');
  assert.deepEqual(readGivenValues({ dv0: '3', dv1: '6' }, g), { ok: true, dice: [3, 6] });
  assert.equal(readGivenValues({ dv0: '3', dv1: '' }, g).error, 'partial');
  assert.equal(readGivenValues({ dv0: '3', dv1: '7' }, g).error, 'die');
  // le moteur accepte ce que la feuille renvoie : bonus ajoutés, 20 naturel signalé
  const r = R.roll('1d20+5', { dis: true, given: [4, 15] });
  assert.equal(r.total, 9); assert.equal(r.nat, 4);
});

test('QA B-17 : résumé — « 1 sur 3 » vaincus, dégâts hors combat dans le récit, pas dans « Combat »', () => {
  const t = (k, v) => ({
    'soiree.recap.untitled': 'Untitled', 'table.recap.combat': 'Combat', 'table.recap.rounds': `${v?.n} rounds`, 'table.recap.defeated': `defeated: ${v?.list}`,
    'table.recap.sep': '; ', 'table.recap.taken': `Damage taken: ${v?.list}`, 'soir.recap.of': `${v?.n} of ${v?.of}`, 'soir.recap.takenOut': `Damage taken outside combat: ${v?.list}`,
    'soiree.recap.sec.story': 'Story', 'soiree.recap.sec.open': 'Open questions', 'table.recap.fight': `${v?.name}: ${v?.details}`,
  }[k] ?? T(k, v));
  const out = recapTemplate({ session: { title: 'S13', data: {} }, t, digest: { combats: [{ name: 'Cave', rounds: 1, defeated: [{ name: 'Goblin Boss', n: 1, of: 3 }], foes: 3 }], damage: [], damageOut: [{ name: 'Mass Baf’', taken: 4 }] } });
  assert.match(out, /defeated: Goblin Boss \(1 of 3\)/);
  const combat = out.split('## Combat')[1].split('##')[0];
  assert.ok(!combat.includes('Mass Baf'), 'les dégâts hors combat ne sont pas dans « Combat »');
  assert.match(out, /## Story\n- Damage taken outside combat: Mass Baf’ 4/);
});

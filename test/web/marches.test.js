// MJ et Marches (chantier H, 2.0) : groupe du soir (QA B-13), suivi léger (B-18), proposition d'XP SRD (information
// seulement), équité des sorties, rotation du chroniqueur, brouillon du rapport (rien que la matière fournie),
// cibles de bonus, fiche « objet » structurée (lecture tolérante, accord avec G1), notifications, textes FR/EN.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  progressionOf, isLightSheet, partyFor, groupByPlayer, levelsOf, defeatedXp, equity, priorityIds, proposeChronicler, reportDraft,
  bonusTargets, targetName, deFr, marchesNotif, marchesTarget, MARCHES_NOTIFS,
} from '../../web/src/views/_marches-logic.js';
import { itemOf, hasItemData, RARITIES } from '../../web/src/views/_objet.js';
import { difficulty } from '../../web/src/views/_mj-enc.js';
import { SKILLS, DAMAGE_TYPES } from '../../shared/i18n-terms.js';
import parts from '../../web/src/i18n/parts/marches.js';

const GM = 'g1';
const C = (id, ownerId, o = {}) => ({ id, ownerId, ownerName: ownerId.toUpperCase(), name: id, status: 'active', level: 3, updatedAt: '2026-11-01T10:00:00Z', ...o });
const chars = [
  C('tobin', 'lea', { updatedAt: '2026-11-20T10:00:00Z' }), C('tobin2', 'lea', { updatedAt: '2026-10-01T10:00:00Z' }), C('ysolde', 'lea', { updatedAt: '2026-09-01T10:00:00Z' }),
  C('mass', 'remy', { level: 5 }), C('saz', 'sarah'), C('pnj', GM), C('old', 'remy', { status: 'retired' }),
];

test('progression : xp par défaut, jalons explicites seulement', () => {
  assert.equal(progressionOf(undefined), 'xp');
  assert.equal(progressionOf({}), 'xp');
  assert.equal(progressionOf({ progression: 'bizarre' }), 'xp');
  assert.equal(progressionOf({ progression: 'milestones' }), 'milestones');
});

test('B-18 : une fiche en suivi léger n’a ni Perception ni Intuition calculées', () => {
  assert.equal(isLightSheet({ tracking: 'light', classes: [{ id: 'rogue', level: 2 }] }), true);
  assert.equal(isLightSheet({ hp: { current: 27, max: 27 }, ac: 14 }), true, 'fiche légère 1.x (sans classe)');
  assert.equal(isLightSheet({ classes: [{ id: 'rogue', level: 2 }] }), false);
  assert.equal(isLightSheet({ tracking: 'full' }), false);
});

test('B-13 : groupe du soir = présents, sinon choix du MJ, sinon un personnage par joueur (le plus récent)', () => {
  const gms = new Set([GM]);
  const def = partyFor({ chars, gmIds: gms });
  assert.equal(def.source, 'default');
  assert.deepEqual(def.list.map((c) => c.id).sort(), ['mass', 'saz', 'tobin']);
  assert.deepEqual(def.others.map((c) => c.id).sort(), ['tobin2', 'ysolde'], 'les autres personnages actifs restent accessibles');
  assert.ok(!def.list.concat(def.others).some((c) => c.id === 'pnj' || c.id === 'old'), 'ni le MJ ni un personnage retiré');
  const sel = partyFor({ chars, gmIds: gms, selection: ['ysolde', 'mass', 'inconnu', 'pnj'] });
  assert.equal(sel.source, 'selected');
  assert.deepEqual(sel.list.map((c) => c.id), ['ysolde', 'mass']);
  const live = { data: { status: 'live', characters: ['tobin2', 'saz'] } };
  const pres = partyFor({ chars, gmIds: gms, live, selection: ['mass'] });
  assert.equal(pres.source, 'present');
  assert.deepEqual(pres.list.map((c) => c.id), ['tobin2', 'saz']);
  // une soirée lancée sans personnage déclaré : on retombe sur le choix du MJ
  assert.equal(partyFor({ chars, gmIds: gms, live: { data: { status: 'live', characters: [] } }, selection: ['mass'] }).source, 'selected');
  assert.equal(partyFor({ chars: [], gmIds: gms }).source, 'none');
  // le combat en cours compte aussi : ses personnages joueurs sont présents
  const fight = { status: 'active', order: [{ kind: 'pc', characterId: 'ysolde' }, { kind: 'npc', name: 'Gobelin' }] };
  const pc = partyFor({ chars, gmIds: gms, combat: fight, live });
  assert.deepEqual(pc.list.map((c) => c.id), ['tobin2', 'saz', 'ysolde']);
  assert.equal(partyFor({ chars, gmIds: gms, combat: { ...fight, status: 'ended' } }).source, 'default');
  const groups = groupByPlayer(def.list.concat(def.others));
  assert.deepEqual(groups.map((g) => [g.ownerId, g.chars.length]), [['lea', 3], ['remy', 1], ['sarah', 1]]);
  assert.deepEqual(levelsOf([{ level: 5 }, { level: 0 }, { level: 30 }]), [5, 1, 20]);
});

test('audit B7 : trois difficultés du SRD seulement (pas de « anodine »)', () => {
  const b = { low: 100, moderate: 200, high: 300 };
  assert.deepEqual([0, 100, 101, 200, 201, 300, 301].map((x) => difficulty(x, b)), ['low', 'low', 'moderate', 'moderate', 'high', 'high', 'beyond']);
});

test('proposition d’XP : créatures vaincues seulement, XP des blocs SRD ou d’un PNJ maison, rien d’inventé', () => {
  const byId = new Map([['goblin-warrior', { id: 'goblin-warrior', xp: 50 }], ['wolf', { id: 'wolf', xp: 50 }]]);
  const combat = { name: 'Moulin', order: [
    { kind: 'npc', name: 'Goblin Warrior 1', srd: { id: 'goblin-warrior' }, hp: { current: 0, max: 10 } },
    { kind: 'npc', name: 'Goblin Warrior 2', srd: { id: 'goblin-warrior' }, hp: { current: 0, max: 10 } },
    { kind: 'npc', name: 'Goblin Warrior 3', srd: { id: 'goblin-warrior' }, hp: { current: 4, max: 10 } },
    { kind: 'npc', name: 'Chef bandit', hp: { current: 0, max: 30 } },
    { kind: 'npc', name: 'Mystère', hpState: 'down' },
    { kind: 'pc', name: 'Tobin', hpState: 'down' },
  ] };
  const enc = { data: { monsters: [{ srd: null, name: 'Chef bandit', xp: 200 }] } };
  const p = defeatedXp(combat, byId, enc);
  assert.equal(p.total, 50 * 2 + 200);
  assert.deepEqual(p.lines.map((l) => [l.name, l.n, l.xp]), [['Goblin Warrior', 2, 50], ['Chef bandit', 1, 200], ['Mystère', 1, 0]]);
  assert.equal(p.unknown, 1, 'créature sans XP connue : signalée, comptée 0');
  assert.equal(defeatedXp({ order: [] }, byId).total, 0);
});

test('équité des sorties : expéditions terminées seulement, prioritaires = ceux qui ont le moins joué', () => {
  const ex = (id, status, date, ids) => ({ id, data: { status, date, signups: ids.map(([u, c]) => ({ userId: u, characterId: c })) } });
  const exps = [
    ex('e1', 'done', '2026-10-01', [['lea', 'tobin'], ['remy', 'mass']]),
    ex('e2', 'done', '2026-11-01', [['remy', 'mass']]),
    ex('e3', 'scheduled', '2026-12-10', [['sarah', 'saz']]),
    ex('e4', 'cancelled', '2026-09-01', [['sarah', 'saz']]),
  ];
  const rows = equity(exps, chars.filter((c) => ['tobin', 'mass', 'saz', 'pnj'].includes(c.id)), new Set([GM]));
  const by = Object.fromEntries(rows.map((r) => [r.characterId, r]));
  assert.deepEqual([by.mass.outings, by.tobin.outings, by.saz.outings], [2, 1, 0]);
  assert.equal(by.mass.last, '2026-11-01');
  // terminée avant la date prévue : la date réelle compte
  assert.equal(equity([ex('e9', 'done', '2026-12-30', [['lea', 'tobin']])].map((x) => ({ ...x, data: { ...x.data, doneAt: '2026-12-02T22:00:00Z' } })), chars, new Set([GM])).find((r) => r.characterId === 'tobin').last, '2026-12-02');
  assert.equal(by.saz.last, null);
  assert.deepEqual(rows.filter((r) => r.priority).map((r) => r.characterId), ['saz']);
  assert.equal(rows[0].characterId, 'saz', 'les prioritaires d’abord');
  assert.ok(!by.pnj, 'pas de personnage du MJ');
  assert.deepEqual([...priorityIds(rows)], ['saz']);
  // tout le monde à égalité : personne n'est mis en avant
  assert.ok(equity([], chars, new Set([GM])).every((r) => !r.priority));
});

test('chroniqueur : rotation (le moins de rapports, puis le plus ancien), jamais le MJ', () => {
  const exp = { id: 'x', data: { signups: [{ userId: 'lea' }, { userId: 'remy' }, { userId: GM }, { userId: 'sarah' }] } };
  const done = (id, u, at) => ({ id, data: { status: 'done', chronicler: { userId: u, at } } });
  assert.equal(proposeChronicler(exp, [], new Set([GM])), 'lea', 'personne n’a écrit : ordre d’inscription');
  assert.equal(proposeChronicler(exp, [done('a', 'lea', '2026-01-01')], new Set([GM])), 'remy');
  assert.equal(proposeChronicler(exp, [done('a', 'lea', '2026-01-01'), done('b', 'remy', '2026-02-01'), done('c', 'sarah', '2026-03-01')], new Set([GM])), 'lea', 'à égalité : le plus ancien rapport');
  assert.equal(proposeChronicler({ id: 'y', data: { signups: [{ userId: GM }] } }, [], new Set([GM])), null);
  assert.equal(proposeChronicler(exp, [{ ...done('x', 'lea', '2026-05-01') }], new Set([GM])), 'lea', 'l’expédition elle-même ne compte pas');
});

const T = (lang) => (key, vars = {}) => {
  let v = parts[lang][key];
  assert.ok(v !== undefined, `clé manquante : ${key}`);
  if (typeof v === 'object') v = Number(vars.n) === 1 ? v.one : v.other;
  return v.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
};
const material = {
  expedition: { id: 'EXP1', title: 'Le moulin hanté', goal: 'Chasser les gobelins', place: 'Moulin', placeId: 'PL1', date: '2026-11-20', party: [{ player: 'Léa', character: 'Tobin' }, { player: 'Rémy', character: '' }] },
  session: { id: 'S1', title: 'Soirée 6' },
  feed: [{ at: '2026-11-20T20:10:00Z', text: 'On a trouvé la meule\nfendue', by: 'Léa' }, { at: '2026-11-20T20:30:00Z', text: '   ' }],
  digest: { combats: [{ name: 'Gobelins', rounds: 3, defeated: [{ name: 'Gobelin', n: 2 }] }], loot: [{ id: 'L1', title: 'Coffre', coins: { gp: 12 }, items: [{ name: 'Clé', qty: 1 }, { name: 'Flèche', qty: 20 }] }], revealed: [{ id: 'D1', title: 'Lettre' }] },
  maps: [{ id: 'M1', title: 'Moulin', count: 2, cells: ['B1', 'B2'] }],
};

test('rapport : brouillon pré-rempli avec la seule matière fournie, liens vers l’expédition, la soirée, le butin ; FR et EN', () => {
  const fr = reportDraft(material, { t: T('fr'), chroniclerName: 'Léa', coins: (c) => `${c.gp} po`, fmtTime: () => '21:10' });
  assert.equal(fr.title, 'Rapport : Le moulin hanté');
  for (const s of ['[[entry:EXP1|Le moulin hanté]]', '[[entry:S1|Soirée 6]]', 'chronique de Léa', 'Tobin (Léa), Rémy', '## Objectif', 'Chasser les gobelins — [[entry:PL1|Moulin]]',
    '- 21:10 — On a trouvé la meule fendue *(Léa)*', '- Gobelins : 3 rounds ; vaincus : Gobelin ×2', '- [[entry:L1|Coffre]] : 12 po ; Clé, Flèche ×20',
    '- [[entry:M1|Moulin]] : 2 cases révélées (B1, B2)', '- [[entry:D1|Lettre]]', '## Notes du chroniqueur']) assert.ok(fr.body.includes(s), `manque : ${s}\n${fr.body}`);
  assert.ok(!/\n- 21:10 — \s*\n/.test(fr.body), 'ligne vide du fil ignorée');
  const en = reportDraft(material, { t: T('en'), chroniclerName: 'Lea', coins: (c) => `${c.gp} gp`, fmtTime: () => '9:10 PM' });
  assert.equal(en.title, 'Report: Le moulin hanté');
  for (const s of ['Expedition: [[entry:EXP1|', 'chronicle by Lea', '## Goal', '- Gobelins: 3 rounds; defeated: Gobelin ×2', '- [[entry:L1|Coffre]]: 12 gp; Clé, Flèche ×20', '2 cells revealed']) assert.ok(en.body.includes(s), `missing: ${s}`);
  assert.ok(!/ : |Rapport|Objectif|révélées/.test(en.body.replace(/Le moulin hanté|Soirée 6|On a trouvé la meule fendue|Gobelins?|Coffre|Clé|Flèche|Moulin|Lettre|Chasser les gobelins|Léa|Rémy/g, 'X')), en.body);
  // matière vide : un brouillon quand même, sans section inventée
  const empty = reportDraft({ expedition: { id: 'E', title: 'X' } }, { t: T('fr') });
  assert.ok(empty.body.includes('Le fil commun de la session est vide'));
  assert.ok(!/## Combats|## Butin|## Découvertes/.test(empty.body));
  // un titre avec des crochets ne casse pas le lien
  assert.ok(reportDraft({ expedition: { id: 'E', title: 'A [b] | c' } }, { t: T('fr') }).body.includes('[[entry:E|A  b    c]]'));
});

test('cibles de bonus : MJ (vitesses, sans résistance) et objets (résistances) ; élision française (B-22)', () => {
  const gm = bonusTargets('gm', { skills: SKILLS, damageTypes: DAMAGE_TYPES });
  const item = bonusTargets('item', { skills: SKILLS, damageTypes: DAMAGE_TYPES });
  assert.ok(gm.some((x) => x.id === 'speed.fly') && !gm.some((x) => x.id.startsWith('resist.')));
  assert.ok(item.some((x) => x.id === 'resist.fire') && !item.some((x) => x.id === 'speed.fly'));
  // toutes les cibles « MJ » sont acceptées par l'endpoint du chantier C
  const src = fs.readFileSync(new URL('../../server/services/bonuses.js', import.meta.url), 'utf8');
  assert.ok(/climb/.test(src) && /investigation/.test(src));
  assert.equal(targetName('save.int', gm).fr, 'Jet de sauvegarde d’Intelligence');
  assert.equal(targetName('save.str', gm).fr, 'Jet de sauvegarde de Force');
  assert.equal(targetName('skill.insight', gm).en, 'Insight');
  assert.equal(targetName('inconnue', gm).en, 'inconnue');
  assert.equal(deFr('Arcanes'), 'd’Arcanes');
  assert.ok(gm.every((x) => x.en && x.fr && !/[éèàç]/.test(x.en)), 'anglais 100 % anglais');
});

test('fiche « objet » : lecture tolérante (data.item ou à plat), formes des objets v2, valeurs hors liste ignorées', () => {
  assert.deepEqual(itemOf({ data: { holder: 'Tobin', magic: true } }), {}, 'fiche 1.x : rien de structuré');
  assert.equal(hasItemData(itemOf({ data: {} })), false);
  const it = itemOf({ data: { item: {
    cat: 'magic', type: 'weapon', rarity: 'rare', attunement: true, attunementNote: 'par un paladin', weight: '3', value: 500,
    charges: { max: 3, reset: 'long', note: 'à l’aube' }, weapon: { die: '1d8', versatile: '1d10', dmgType: 'slashing', props: ['versatile', 'magique'], category: 'martial', kind: 'melee', mastery: 'sap', magic: 1 },
    armor: { type: 'robe' }, bonuses: [{ target: 'save.wis', value: 1, requires: { attuned: true } }, { target: 'ac', value: 0 }],
  } } });
  assert.deepEqual(it, {
    cat: 'magic', type: 'weapon', rarity: 'rare', attunement: true, attunementNote: 'par un paladin', weight: 3, value: 500,
    charges: { max: 3, reset: 'long', note: 'à l’aube' },
    weapon: { die: '1d8', versatile: '1d10', dmgType: 'slashing', props: ['versatile'], category: 'martial', kind: 'melee', mastery: 'sap', magic: 1 },
    bonuses: [{ target: 'save.wis', value: 1, requires: { attuned: true } }],
  });
  const flat = itemOf({ data: { rarity: 'uncommon', armor: { type: 'medium', base: 14, maxDex: 2, magic: 1, stealth: true }, charges: { max: 0 } } });
  assert.deepEqual(flat, { rarity: 'uncommon', armor: { type: 'medium', base: 14, maxDex: 2, magic: 1, stealth: true } });
  assert.deepEqual(itemOf({ data: { item: { armor: { type: 'shield' } } } }).armor, { type: 'shield', base: 2 });
  // raretés : identifiants du moteur (shared/rules/items.js)
  const engine = fs.readFileSync(new URL('../../shared/rules/items.js', import.meta.url), 'utf8');
  for (const [id] of RARITIES) assert.ok(engine.includes(`'${id}'`), id);
});

test('notifications « Marches » : textes FR/EN et destinations', () => {
  for (const lang of ['fr', 'en']) {
    const t = T(lang);
    assert.ok(marchesNotif({ kind: 'xp_award', payload: { title: 'x', levelUpAvailable: true } }, t).title);
    assert.ok(marchesNotif({ kind: 'chronicle', payload: { action: 'published', title: 'R', by: 'Léa' } }, t).body.includes('Léa'));
  }
  assert.equal(marchesNotif({ kind: 'xp_award', payload: { action: 'removed' } }, T('en')).title, 'XP removed by the GM');
  assert.equal(marchesNotif({ kind: 'other' }, T('fr')), null);
  assert.deepEqual(marchesTarget({ kind: 'xp_award', payload: { characterId: 'c1' } }), { view: 'fiche', id: 'c1' });
  assert.deepEqual(marchesTarget({ kind: 'chronicle', payload: { action: 'designated', entryId: 'e' } }), { view: 'expeditions', id: null });
  assert.deepEqual(marchesTarget({ kind: 'chronicle', payload: { action: 'published', entryId: 'r' } }), { view: 'wiki', id: 'r' });
  assert.deepEqual(MARCHES_NOTIFS, ['xp_award', 'milestone', 'chronicle', 'gm_bonus']);
});

test('textes : mêmes clés FR/EN, anglais sans français, aucune marque', () => {
  assert.deepEqual(Object.keys(parts.fr).sort(), Object.keys(parts.en).sort());
  const FRENCH = /[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|du|aux|joueur|personnage|soirée)\b/i;
  for (const [k, v] of Object.entries(parts.en)) {
    for (const s of typeof v === 'object' ? Object.values(v) : [v]) assert.ok(!FRENCH.test(s), `${k} : ${s}`);
  }
  const all = JSON.stringify(parts);
  assert.ok(!/D&D|Dungeons|Donjons/.test(all));
  for (const [k, v] of Object.entries(parts.fr)) for (const s of typeof v === 'object' ? Object.values(v) : [v]) assert.ok(!/[^ ]:|[^ ];/.test(s.replace(/https?:/g, '')) || /\{|·/.test(s) || k === 'marches.rep.line', `${k} : ponctuation française (espace avant « : »)`);
});

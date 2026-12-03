// Équipe « Soirée et combat » : logique pure (sans navigateur) de web/src/views/_soiree-logic.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import parts from '../../web/src/i18n/parts/soiree.js';
import {
  pickLive, pickLastEnded, recapTemplate, splitBilingual, slackText, toSlack, groupCombatants, baseName, monsterInitMod, monsterName,
  encounterCombatants, parseLog, currentTurn, notifText, notifTarget, findRations, describeDate, addDays, gameDate,
  upcomingFestivals, parseSse, diceBadges, FEED_KINDS, tidyRecap,
} from '../../web/src/views/_soiree-logic.js';

// t() minimal : dictionnaire de l'équipe, {var} remplacé, pluriels { one, other }
const mkT = (lang) => (key, vars = {}) => {
  let v = parts[lang][key];
  if (v == null) return key;
  if (typeof v === 'object') v = Number(vars.n) === 1 ? v.one : v.other;
  return v.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
};
const tFr = mkT('fr'), tEn = mkT('en');

test('session en cours : la plus récente ; dernière terminée', () => {
  const a = { id: 'a', type: 'session', data: { status: 'live', startedAt: '2026-01-01T20:00:00Z' } };
  const b = { id: 'b', type: 'session', data: { status: 'live', startedAt: '2026-02-01T20:00:00Z' } };
  const c = { id: 'c', type: 'session', data: { status: 'ended', endedAt: '2026-03-01T23:00:00Z' } };
  const d = { id: 'd', type: 'session', data: { status: 'ended', endedAt: '2026-01-10T23:00:00Z' } };
  assert.equal(pickLive([a, b, c]).id, 'b');
  assert.equal(pickLive([c]), null);
  assert.equal(pickLastEnded([d, a, c]).id, 'c');
});

test('modèle de résumé sans IA : sections par type, lignes privées exclues, deux langues', () => {
  const session = { title: 'Session 3', data: { date: '2026-12-02', present: ['u1', 'u2'], characters: ['c1'] } };
  const feed = [
    { type: 'event', visibility: 'group', body: 'On entre dans la crypte.', data: { kind: 'note' }, ownerName: 'Julien' },
    { type: 'event', visibility: 'group', body: '40 po et une clé', data: { kind: 'loot' }, ownerName: 'Rémy' },
    { type: 'event', visibility: 'private', body: 'SECRET de Julien', data: { kind: 'clue' }, ownerName: 'Julien' },
    { type: 'event', visibility: 'gm', body: 'Pour le MJ seulement', data: { kind: 'note' }, ownerName: 'Julien' },
    { type: 'event', visibility: 'group', body: 'They had a bowl of mush', data: { kind: 'quote' }, ownerName: 'Sarah' },
    { type: 'event', visibility: 'group', body: 'Chef gobelin', data: { kind: 'kill' }, ownerName: 'Rémy' },
  ];
  const fr = recapTemplate({ session, feed, t: tFr, names: { u1: 'Julien', u2: 'Rémy' }, chars: { c1: 'Tobin' } });
  assert.match(fr, /^# Session 3/);
  assert.match(fr, /Présents : Julien, Rémy \(Tobin\)/);
  assert.match(fr, /## Ce qui s’est passé\n- On entre dans la crypte\./);
  assert.match(fr, /## Butin\n- 40 po et une clé/);
  assert.match(fr, /## Ennemis vaincus\n- Chef gobelin/);
  assert.match(fr, /« They had a bowl of mush » \(Sarah\)/);
  assert.ok(!fr.includes('SECRET'), 'ligne privée exclue du résumé publié');
  assert.ok(!fr.includes('MJ seulement'), 'ligne « MJ » exclue du résumé publié');
  assert.match(fr, /## Questions ouvertes/);
  const en = recapTemplate({ session, feed, t: tEn });
  assert.match(en, /## What happened/);
  assert.match(en, /## Enemies defeated/);
  assert.match(en, /“They had a bowl of mush” \(Sarah\)/);
  assert.ok(!/Présents|Butin|Ce qui|Ennemis|Questions ouvertes|«/.test(en), en);
});

test('résumé bilingue et texte Slack', () => {
  const p = splitBilingual('# Résumé\n- a\n\n---\n\n# Summary\n- a');
  assert.equal(p.first, '# Résumé\n- a');
  assert.equal(p.second, '# Summary\n- a');
  assert.deepEqual(splitBilingual('texte seul'), { first: 'texte seul', second: '' });
  assert.equal(slackText({ title: 'Session 3' }, ' Résumé '), '*Session 3*\n\nRésumé');
  assert.equal(slackText({ title: 'Session 3' }, '# Session 3 · 2 déc.\n\n## Butin\n- 40 **po**\n- voir [[entry:abcd1234efgh|Lionel]]'), '*Session 3 · 2 déc.*\n\n*Butin*\n• 40 *po*\n• voir Lionel');
});

test('groupes de monstres « Gobelin ×4 » et noms de base', () => {
  assert.equal(baseName('Goblin Warrior 12'), 'Goblin Warrior');
  const order = [
    { id: 'p1', name: 'Tobin', kind: 'pc', init: 18 },
    { id: 'g1', name: 'Goblin 1', kind: 'npc', init: 14 },
    { id: 'g2', name: 'Goblin 2', kind: 'npc', init: 14 },
    { id: 'g3', name: 'Goblin 3', kind: 'npc', init: 14 },
    { id: 'w1', name: 'Wolf', kind: 'npc', init: 14 },
    { id: 'g4', name: 'Goblin 4', kind: 'npc', init: 9 },
  ];
  const g = groupCombatants(order);
  assert.deepEqual(g.map((x) => [x.name, x.members.length]), [['Tobin', 1], ['Goblin', 3], ['Wolf', 1], ['Goblin 4', 1]]);
  assert.equal(g[1].single, false);
});

test('rencontre préparée → combattants (PV/CA du SRD, initiative par groupe, cachés)', () => {
  const srd = new Map([['goblin-warrior', { id: 'goblin-warrior', n: 'Goblin Warrior', fr: 'Gobelin combattant', hp: 10, ac: 15, ab: [8, 15, 10, 10, 8, 8] }]]);
  assert.equal(monsterInitMod(srd.get('goblin-warrior')), 2);
  assert.equal(monsterName(srd.get('goblin-warrior'), 'fr'), 'Gobelin combattant');
  const list = encounterCombatants([{ srd: 'goblin-warrior', count: 4, hidden: true }, { name: 'Bandit chief', hp: 30, ac: 14, init: 11 }, { name: '' }], { srd, lang: 'en', rng: () => 10 });
  assert.equal(list.length, 5);
  assert.deepEqual(list.slice(0, 4).map((c) => c.name), ['Goblin Warrior 1', 'Goblin Warrior 2', 'Goblin Warrior 3', 'Goblin Warrior 4']);
  assert.ok(list.slice(0, 4).every((c) => c.init === 12 && c.hidden && c.hp.max === 10 && c.ac === 15 && c.srd.id === 'goblin-warrior' && c.kind === 'npc'));
  assert.deepEqual(list[4], { kind: 'npc', name: 'Bandit chief', init: 11, hidden: false, hp: { current: 30, max: 30 }, ac: 14 });
  assert.equal(encounterCombatants([{ srd: { kind: 'monstre', id: 'goblin-warrior' }, count: 1 }], { srd, lang: 'fr', rng: () => 1 })[0].name, 'Gobelin combattant');
});

test('journal du combat : lignes du serveur reconnues pour être traduites', () => {
  assert.deepEqual(parseLog('Combat lancé'), { code: 'started' });
  assert.deepEqual(parseLog('Tobin rejoint le combat (init 17)'), { code: 'joinedInit', name: 'Tobin', n: 17 });
  assert.deepEqual(parseLog('Goblin 2 : -5 PV'), { code: 'damage', name: 'Goblin 2', n: 5 });
  assert.deepEqual(parseLog('Goblin 2 : +3 PV'), { code: 'heal', name: 'Goblin 2', n: 3 });
  assert.deepEqual(parseLog('Tour de Saz'), { code: 'turn', name: 'Saz' });
  assert.deepEqual(parseLog('4 combattant(s) ajouté(s)'), { code: 'added', n: 4 });
  assert.deepEqual(parseLog('Wolf : initiative 12'), { code: 'init', name: 'Wolf', n: 12 });
  assert.equal(parseLog('Ogre apparaît').code, 'revealed');
  assert.equal(parseLog('Ogre quitte le combat').code, 'left');
  assert.equal(parseLog('autre chose').code, 'raw');
  assert.equal(currentTurn({ turnId: 'b', order: [{ id: 'a' }, { id: 'b', name: 'B' }] }).name, 'B');
  assert.equal(currentTurn({ turnId: null, order: [] }), null);
  for (const code of ['started', 'ended', 'reopened', 'joined', 'joinedInit', 'added', 'turn', 'init', 'damage', 'heal', 'revealed', 'left']) {
    assert.ok(parts.fr['soiree.log.' + code] && parts.en['soiree.log.' + code], code);
  }
});

test('notifications : textes FR/EN par type, sans le « commence » du serveur, et destination', () => {
  const n = { kind: 'session', payload: { entryId: 'e1', title: 'Session 4 commence' } };
  assert.deepEqual(notifText(n, tEn), { title: 'A session is starting', body: 'Session 4' });
  assert.equal(notifText({ kind: 'your_turn', payload: { name: 'Tobin', round: 2 } }, tFr).title, 'À toi de jouer !');
  assert.equal(notifText({ kind: 'your_turn', payload: { name: 'Tobin', round: 2 } }, tEn).body, 'Tobin · round 2');
  assert.equal(notifText({ kind: 'mention', payload: { by: 'Rémy', title: 'Note' } }, tEn).title, 'Rémy mentioned you');
  assert.equal(notifText({ kind: 'bizarre', payload: {} }, tEn).title, 'Notification');
  assert.deepEqual(notifTarget(n), { view: 'session', id: null });
  assert.deepEqual(notifTarget({ kind: 'comment', payload: { entryId: 'x' } }), { view: 'wiki', id: 'x' });
  assert.deepEqual(notifTarget({ kind: 'your_turn', payload: {} }), { view: 'combat', id: null });
});

test('rations sur la fiche, date en jeu localisée, fêtes', () => {
  assert.equal(findRations({ inventory: [{ name: 'Corde' }, { name: 'Rations (jours)', nameEn: 'Rations', qty: 5, id: 'r' }] }).id, 'r');
  assert.equal(findRations({ inventory: [{ name: 'Corde', qty: 1 }] }), null);
  assert.equal(gameDate({}), null);
  assert.deepEqual(gameDate({ gameDate: { year: '1492', dayOfYear: 3 } }), { year: 1492, dayOfYear: 3 });
  const st = { gameDate: { year: 1492, dayOfYear: 31 } };
  assert.equal(describeDate(st.gameDate, st, tEn).text, '1 Month 2, year 1492');
  assert.equal(describeDate(st.gameDate, st, tFr).text, '1 Mois 2, an 1492');
  assert.ok(!/Mois|jour/.test(describeDate(st.gameDate, st, tEn).weekday), 'jours par défaut traduits');
  assert.deepEqual(addDays({ year: 1492, dayOfYear: 360 }, 3, st), { year: 1493, dayOfYear: 3 });
  const cal = { months: [{ name: 'Hammer', days: 30 }, { name: 'Alturiak', days: 30 }], weekdays: ['A', 'B'], festivals: [{ name: 'Midwinter', afterMonth: 0, days: 1 }] };
  const s2 = { calendar: cal, gameDate: { year: 1, dayOfYear: 28 } };
  assert.deepEqual(upcomingFestivals(s2.gameDate, s2), [{ name: 'Midwinter', inDays: 3 }]);
  assert.equal(describeDate({ year: 1, dayOfYear: 31 }, s2, tEn).text, 'Midwinter (day 1), year 1');
  assert.equal(describeDate({ year: 1, dayOfYear: 32 }, s2, tEn).text, '1 Alturiak, year 1');
});

test('flux SSE de l’IA : événements complets, reste du tampon', () => {
  const { events, rest } = parseSse('event: text\ndata: {"d":"Bon"}\n\nevent: text\ndata: {"d":"jour"}\n\nevent: do');
  assert.deepEqual(events, [{ event: 'text', data: { d: 'Bon' } }, { event: 'text', data: { d: 'jour' } }]);
  assert.equal(rest, 'event: do');
  assert.deepEqual(parseSse('event: done\r\ndata: {"text":"x"}\r\n\r\n').events, [{ event: 'done', data: { text: 'x' } }]);
});

test('format Slack', () => {
  assert.equal(toSlack('### Titre\n* point\n  - sous-point'), '*Titre*\n• point\n  • sous-point');
});

test('dé maudit et dé béni', () => {
  assert.deepEqual(diceBadges({ cursed: { userId: 'a', name: 'A', avg: 8.1 }, blessed: { userId: 'b', name: 'B', avg: 12 } }).map((x) => x.kind), ['cursed', 'blessed']);
  assert.deepEqual(diceBadges({ cursed: null, blessed: null }), []);
});

test('traductions de l’équipe : chaque type du fil a son libellé et son exemple', () => {
  for (const k of FEED_KINDS) {
    for (const L of ['fr', 'en']) {
      assert.ok(parts[L]['soiree.kind.' + k], `${L} soiree.kind.${k}`);
      assert.ok(parts[L]['soiree.feed.ph.' + k], `${L} soiree.feed.ph.${k}`);
    }
  }
});

// ------------------------------------------------------------ équipe « Table de jeu »
import tableParts from '../../web/src/i18n/parts/table.js';
import { lootFromLine, onDeckFor, myCombatant, bonusActionFeatures, coinsText } from '../../web/src/views/_soiree-logic.js';
import { keyValue, preview, hpAction } from '../../web/src/core/hppad.js';

const mkT2 = (lang) => (key, vars = {}) => {
  let v = tableParts[lang][key] ?? parts[lang][key];
  if (v == null) return key;
  if (typeof v === 'object') v = Number(vars.n) === 1 ? v.one : v.other;
  return v.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
};

test('table : pavé de PV (touches, aperçu avec PV temporaires, action du moteur)', () => {
  assert.equal(keyValue('', '7'), 7);
  assert.equal(keyValue('7', '3'), 3, 'un chiffre remplace');
  assert.equal(keyValue('3', '+10'), 13, '+10 ajoute');
  assert.equal(keyValue('995', '+10'), 999);
  assert.equal(keyValue('12', 'C'), 0);
  assert.deepEqual(preview({ current: 28, max: 35, temp: 3 }, 'damage', 7), { current: 24, temp: 0, max: 35 });
  assert.deepEqual(preview({ current: 30, max: 35, temp: 0 }, 'heal', 9), { current: 35, temp: 0, max: 35 });
  assert.deepEqual(preview({ current: 30, max: 35, temp: 5 }, 'temp', 3), { current: 30, temp: 5, max: 35 }, 'les PV temporaires ne s’additionnent pas');
  assert.deepEqual(hpAction({ mode: 'damage', n: 7, crit: true }), ['damage', { amount: 7, crit: true }]);
  assert.deepEqual(hpAction({ mode: 'temp', n: 4 }), ['tempHp', { amount: 4 }]);
  assert.deepEqual(hpAction({ mode: 'heal', n: 2 }), ['heal', { amount: 2 }]);
});

test('table : « Tu es le prochain » et mon combattant', () => {
  const combat = { turnId: 'a', order: [{ id: 'a', ownerId: null, kind: 'npc' }, { id: 'b', ownerId: 'u1', kind: 'pc', characterId: 'c1' }, { id: 'c', ownerId: 'u2', kind: 'pc', characterId: 'c2' }] };
  assert.equal(onDeckFor(combat, 'u1').id, 'b');
  assert.equal(onDeckFor(combat, 'u2'), null);
  assert.equal(onDeckFor({ ...combat, turnId: 'c' }, 'u2'), null, 'pas « prochain » pendant son propre tour');
  assert.equal(onDeckFor({ ...combat, turnId: 'c' }, 'u3'), null);
  assert.equal(onDeckFor({ ...combat, turnId: null }, 'u1'), null, 'tour caché : rien à annoncer');
  assert.equal(onDeckFor({ turnId: 'c', order: [{ id: 'b', ownerId: 'u1' }, { id: 'c', ownerId: 'u2' }] }, 'u1').id, 'b', 'ordre circulaire');
  assert.equal(myCombatant(combat, 'u1').id, 'b');
  assert.equal(myCombatant(combat, 'u1', 'cX').id, 'b');
  assert.equal(myCombatant(combat, 'u9'), null);
});

test('table : butin pré-rempli depuis une ligne du fil', () => {
  assert.deepEqual(lootFromLine('40 po et 2 potions de soins'), { coins: { gp: 40 }, items: [{ name: 'potions de soins', qty: 2 }] });
  assert.deepEqual(lootFromLine('15 gp, 3 sp and a rusty key'), { coins: { gp: 15, sp: 3 }, items: [{ name: 'a rusty key', qty: 1 }] });
  // l'étiquette « Loot: » / « Butin : » (exemple du guide) n'est pas un objet
  assert.deepEqual(lootFromLine('Loot: 30 gp and a silver dagger'), { coins: { gp: 30 }, items: [{ name: 'a silver dagger', qty: 1 }] });
  assert.deepEqual(lootFromLine('Butin : 12 po, une gemme'), { coins: { gp: 12 }, items: [{ name: 'une gemme', qty: 1 }] });
  assert.deepEqual(lootFromLine('Quarante po et une clé rouillée').coins, {});
  assert.deepEqual(lootFromLine('12 pièces d’or').coins, { gp: 12 });
  assert.equal(coinsText({ gp: 40, sp: 3 }, mkT2('fr')), '40 po, 3 pa');
  assert.equal(coinsText({ gp: 40 }, mkT2('en')), '40 gp');
});

test('table : rappel des actions bonus d’après les données SRD (classe, niveau, sous-classe)', () => {
  const data = { classes: [{ id: 'rogue', f: [
    { n: 'Sneak Attack', lv: 1, d: 'Once per turn…' },
    { n: 'Cunning Action', fr: 'Ruse', lv: 2, d: 'You can take a Bonus Action on each of your turns to take only the Dash, Disengage, or Hide action.' },
    { n: 'Fast Hands', lv: 3, sub: 'Thief', d: 'As a Bonus Action, you can…' },
    { n: 'Devious Strikes', lv: 14, d: 'Bonus Action…' },
  ] }] };
  const f = bonusActionFeatures(data, [{ id: 'rogue', level: 4, subclassEn: 'Thief' }]);
  assert.deepEqual(f.map((x) => x.n), ['Cunning Action', 'Fast Hands']);
  assert.equal(f[0].fr, 'Ruse');
  assert.deepEqual(bonusActionFeatures(data, [{ id: 'rogue', level: 4, subclassEn: 'Assassin' }]).map((x) => x.n), ['Cunning Action']);
  assert.deepEqual(bonusActionFeatures(data, []), []);
});

test('table : résumé sans IA avec le bilan (combat, dégâts subis, butin publié, documents) dans la langue du contenu', () => {
  const session = { title: 'Marsh night', data: { date: '2026-12-02', present: ['u1'] } };
  const feed = [{ type: 'event', visibility: 'group', body: '40 po et une clé', data: { kind: 'loot' }, id: 'e1' }];
  const digest = {
    combats: [{ name: 'Bridge', rounds: 3, defeated: [{ name: 'Goblin', n: 2 }, { name: 'Wolf', n: 1 }], dealt: 21, foes: 3 }, { name: '', rounds: 1, defeated: [], dealt: 0, foes: 0 }],
    damage: [{ name: 'Tobin', taken: 12 }],
    loot: [{ id: 'l1', title: '40 po et une clé', coins: { gp: 40 }, items: [{ name: 'clé', qty: 1 }], visibility: 'group' }, { id: 'l2', title: 'Coffre', coins: { sp: 5 }, items: [], visibility: 'group' }, { id: 'l3', title: 'Secret', coins: {}, items: [], visibility: 'private' }],
    revealed: [{ id: 'h1', title: 'Map of the marsh', type: 'handout' }],
  };
  const en = recapTemplate({ session, feed, t: mkT2('en'), names: { u1: 'Julien' }, digest });
  assert.match(en, /## Combat\n- Bridge: 3 rounds; defeated: Goblin ×2, Wolf; damage dealt: 21\n- Damage taken: Tobin 12/);
  assert.match(en, /## Loot\n- 40 po et une clé\n- Coffre \(5 sp\)/, 'butin du fil non répété, butin publié ajouté');
  assert.ok(!en.includes('Secret'), 'butin privé absent du résumé publié');
  assert.match(en, /## Documents revealed\n- \[\[entry:h1\|Map of the marsh\]\]/);
  assert.ok(!/Dégâts|vaincus|Documents révélés|Butin/.test(en), en);
  const fr = recapTemplate({ session, feed, t: mkT2('fr'), digest });
  assert.match(fr, /- Bridge : 3 rounds ; vaincus : Goblin ×2, Wolf ; dégâts infligés : 21/);
  assert.match(fr, /Dégâts subis : Tobin 12/);
  assert.match(fr, /## Documents révélés/);
});

test('table : notifications « tu es le prochain » et réponse du MJ avec le début de la réponse', () => {
  assert.deepEqual(notifText({ kind: 'on_deck', payload: { name: 'Tobin', round: 2 } }, mkT2('en')), { title: 'You’re up next', body: 'Tobin · get your action ready' });
  assert.equal(notifTarget({ kind: 'on_deck', payload: {} }).view, 'combat');
  const n = { kind: 'gm_answer', payload: { title: 'Relance ?', answer: 'Oui, un dé.' } };
  assert.equal(notifText(n, mkT2('fr')).body, '« Oui, un dé. »');
  assert.equal(notifText({ kind: 'gm_answer', payload: { title: 'Relance ?' } }, mkT2('fr')).body, 'Relance ?');
});

test('tidyRecap : ni puce vide ni section vide publiées', () => {
  const t = '# Séance 3\n\n## Butin\n- 12 po\n\n## Questions en suspens\n- \n';
  assert.equal(tidyRecap(t), '# Séance 3\n\n## Butin\n- 12 po');
  assert.equal(tidyRecap('# T\n\n## A\n\n## B\n- x'), '# T\n\n## B\n- x');
  assert.equal(tidyRecap('# T\n\n## Questions\n- Qui est Zed ?'), '# T\n\n## Questions\n- Qui est Zed ?');
});

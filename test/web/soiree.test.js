// Équipe « Soirée et combat » : logique pure (sans navigateur) de web/src/views/_soiree-logic.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import parts from '../../web/src/i18n/parts/soiree.js';
import {
  pickLive, pickLastEnded, recapTemplate, splitBilingual, slackText, toSlack, groupCombatants, baseName, monsterInitMod, monsterName,
  encounterCombatants, parseLog, currentTurn, notifText, notifTarget, findRations, describeDate, addDays, gameDate,
  upcomingFestivals, parseSse, diceBadges, FEED_KINDS,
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

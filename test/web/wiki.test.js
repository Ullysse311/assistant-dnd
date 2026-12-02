// Base commune : logique pure (différences, fusion à trois voies, surlignage, regroupements, montants)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  diffLines, diffStats, diffHunks, merge3, hasConflictMarkers, mergeData, markHtml, queryWords, dayKey, groupByDay, relativeDay,
  sinceIndex, sortSessions, gameDateParts, attitude, attitudeTone, toCp, parseTags, voteScore, sortByVotes, titleFrom, mentionedIds,
  insertAt, magicItems,
} from '../../web/src/views/_wikilib.js';
import { describe as calDescribe, DEFAULT as CAL } from '../../shared/calendar.js';
import { split, totalCp, cpToCoins, formatCoins, balances } from '../../shared/loot.js';

const ops = (a, b) => diffLines(a, b).map((o) => o.op + o.text);

test('diffLines : identique, ajout, suppression, remplacement', () => {
  assert.deepEqual(ops('a\nb', 'a\nb'), ['=a', '=b']);
  assert.deepEqual(ops('a\nc', 'a\nb\nc'), ['=a', '+b', '=c']);
  assert.deepEqual(ops('a\nb\nc', 'a\nc'), ['=a', '-b', '=c']);
  assert.deepEqual(ops('a\nb\nc', 'a\nB\nc'), ['=a', '-b', '+B', '=c']);
  assert.deepEqual(ops('', 'x'), ['+x']);
  assert.deepEqual(ops('x', ''), ['-x']);
  assert.deepEqual(ops(null, undefined), []);
  // fins de ligne Windows
  assert.deepEqual(ops('a\r\nb', 'a\nb'), ['=a', '=b']);
});

test('diffLines : numéros de ligne et statistiques', () => {
  const d = diffLines('un\ndeux\ntrois', 'un\n2\ntrois\nquatre');
  assert.deepEqual(diffStats(d), { add: 2, del: 1, same: false });
  assert.equal(d.find((o) => o.op === '+' && o.text === 'quatre').b, 4);
  assert.equal(d.find((o) => o.op === '-').a, 2);
  assert.ok(diffStats(diffLines('x', 'x')).same);
});

test('diffLines : texte long (repli sans sous-suite du milieu)', () => {
  const a = Array.from({ length: 3000 }, (_, i) => 'l' + i).join('\n');
  const b = a.replace('l1500', 'L1500');
  const s = diffStats(diffLines(a, b));
  assert.deepEqual([s.add, s.del], [1, 1]);
});

test('diffHunks : replie les longues parties inchangées', () => {
  const a = Array.from({ length: 20 }, (_, i) => 'l' + i).join('\n');
  const h = diffHunks(diffLines(a, a.replace('l10', 'X')), 2);
  assert.deepEqual(h.map((x) => x.op), ['skip', '=', '=', '-', '+', '=', '=', 'skip']);
  assert.equal(h[0].n, 8);
  assert.equal(h.at(-1).n, 7);
});

test('merge3 : modifications sur des lignes différentes → fusion sans conflit', () => {
  const base = 'Lionel\nMoine\nBeregost';
  const mine = 'Lionel Windwalker\nMoine\nBeregost';
  const theirs = 'Lionel\nMoine\nBeregost\nChef de guilde';
  const r = merge3(base, mine, theirs);
  assert.equal(r.conflicts, 0);
  assert.equal(r.text, 'Lionel Windwalker\nMoine\nBeregost\nChef de guilde');
});

test('merge3 : même changement des deux côtés, ou un seul côté', () => {
  assert.deepEqual(merge3('a\nb', 'a\nB', 'a\nB'), { text: 'a\nB', conflicts: 0 });
  assert.deepEqual(merge3('a\nb', 'a\nb', 'a\nB'), { text: 'a\nB', conflicts: 0 });
  assert.deepEqual(merge3('a\nb', 'a\nB', 'a\nb'), { text: 'a\nB', conflicts: 0 });
  assert.deepEqual(merge3('', 'x', ''), { text: 'x', conflicts: 0 });
});

test('merge3 : conflit sur la même ligne → marqueurs avec libellés', () => {
  const r = merge3('a\nb\nc', 'a\nMOI\nc', 'a\nEUX\nc', { mineLabel: 'ma version', theirsLabel: 'leur version' });
  assert.equal(r.conflicts, 1);
  assert.equal(r.text, 'a\n<<<<<<< ma version\nMOI\n=======\nEUX\n>>>>>>> leur version\nc');
  assert.ok(hasConflictMarkers(r.text));
  assert.ok(!hasConflictMarkers('a\n== titre ==\nb'));
});

test('mergeData : mes clés changées l’emportent, le reste suit la version actuelle', () => {
  const base = { tags: ['a'], role: 'moine', alive: true };
  const mine = { tags: ['a', 'b'], role: 'moine', alive: true };
  const theirs = { tags: ['a'], role: 'chef', alive: true, place: 'Beregost' };
  assert.deepEqual(mergeData(base, mine, theirs), { tags: ['a', 'b'], role: 'chef', alive: true, place: 'Beregost' });
  assert.deepEqual(mergeData({ x: 1 }, {}, { x: 1, y: 2 }), { y: 2 }, 'clé retirée de mon côté');
});

test('markHtml : surligne sans casser les entités ni les balises', () => {
  assert.equal(markHtml('Lionel &amp; Bluegon', 'bluegon'), 'Lionel &amp; <mark>Bluegon</mark>');
  assert.equal(markHtml('a &amp; b', 'amp'), 'a &amp; b');
  assert.equal(markHtml('&lt;script&gt; x', 'script'), '&lt;<mark>script</mark>&gt; x');
  assert.equal(markHtml('abc', ''), 'abc');
  assert.equal(markHtml('Prix (2 po)', '(2'), 'Prix (2 po)', 'mot d’un seul caractère ignoré');
  assert.deepEqual(queryWords('Le dragon  DRAGON bleu'), ['dragon', 'bleu', 'le']);
});

test('dayKey, groupByDay, relativeDay, sinceIndex', () => {
  const now = new Date();
  const iso = (h) => new Date(now.getTime() - h * 3600e3).toISOString();
  const items = [{ createdAt: iso(0) }, { createdAt: iso(1) }, { createdAt: iso(50) }];
  const g = groupByDay(items);
  assert.ok(g.length >= 2);
  assert.equal(g.reduce((s, x) => s + x.items.length, 0), 3);
  assert.equal(relativeDay(dayKey(now.toISOString()), now), 'today');
  assert.equal(relativeDay(dayKey(new Date(now.getTime() - 864e5).toISOString()), now), 'yesterday');
  assert.equal(relativeDay('2001-01-01', now), null);
  assert.equal(sinceIndex(items, iso(10)), 2);
  assert.equal(sinceIndex(items, iso(100)), -1);
  assert.equal(sinceIndex(items, null), -1);
  assert.equal(dayKey('pas une date'), '');
});

test('sortSessions : numéro, puis date', () => {
  const s = sortSessions([{ id: 'c', data: { number: '10' } }, { id: 'a', data: { number: 2 } }, { id: 'b', data: { date: '2026-01-01' }, createdAt: '2026-01-01' }]);
  assert.deepEqual(s.map((x) => x.id), ['a', 'c', 'b']);
  const d = sortSessions([{ id: 'y', data: { date: '2026-02-01' } }, { id: 'x', data: { date: '2026-01-01' } }]);
  assert.deepEqual(d.map((x) => x.id), ['x', 'y']);
});

test('gameDateParts : texte libre, jour du calendrier, fête', () => {
  assert.deepEqual(gameDateParts('3 Mirtul', CAL, calDescribe), { kind: 'text', text: '3 Mirtul' });
  assert.equal(gameDateParts(null, CAL, calDescribe), null);
  const d = gameDateParts({ year: 1492, dayOfYear: 35 }, CAL, calDescribe);
  assert.deepEqual(d, { kind: 'day', day: 5, month: 1, monthName: 'Mois 2', year: 1492 });
  const cal = { ...CAL, festivals: [{ name: 'Midwinter', afterMonth: 0, days: 1 }] };
  assert.deepEqual(gameDateParts({ year: 1, dayOfYear: 31 }, cal, calDescribe), { kind: 'festival', name: 'Midwinter', day: 1, year: 1 });
});

test('attitude, montants, étiquettes, votes, titres, liens, insertion', () => {
  assert.equal(attitude('2'), 2); assert.equal(attitude(9), 3); assert.equal(attitude(-7), -3); assert.equal(attitude(''), null); assert.equal(attitude('x'), null);
  assert.deepEqual([-3, -1, 0, 2].map(attitudeTone), ['bad', 'warn', '', 'ok']);
  assert.equal(toCp('5', 'gp'), 500); assert.equal(toCp('2,5', 'gp'), 250); assert.equal(toCp(3, 'sp'), 30); assert.equal(toCp('-1'), null); assert.equal(toCp('abc'), null);
  assert.deepEqual(parseTags('guilde, #Beregost; guilde\n  ,'), ['guilde', 'Beregost']);
  assert.equal(voteScore({ up: 3, down: 1 }), 2);
  const v = { a: { up: 1 }, b: { up: 4, down: 1 }, c: {} };
  assert.deepEqual(sortByVotes([{ id: 'a' }, { id: 'b' }, { id: 'c' }], (x) => v[x.id]).map((x) => x.id), ['b', 'a', 'c']);
  assert.equal(titleFrom('\n  Première ligne\nsuite'), 'Première ligne');
  assert.equal(titleFrom('x'.repeat(100), 10).length, 10);
  assert.deepEqual([...mentionedIds('voir [[entry:abcdefghijkl|Lionel]] et [[entry:ZYX987654321]]')], ['abcdefghijkl', 'ZYX987654321']);
  assert.deepEqual(insertAt('ab', 1, 1, 'X'), { value: 'aXb', caret: 2 });
  assert.deepEqual(insertAt('abc', 0, 3, 'Z'), { value: 'Z', caret: 1 });
});

test('butin : partage HAAG (dîme de 10 %, reliquat à la guilde), objets magiques, dettes', () => {
  const loot = { coins: { gp: 15 }, items: [{ name: 'Lingot de platine', value: 200, qty: 4 }, { name: 'Épée', value: 50, keep: true, magic: true, carrier: 'c1', attuned: 'c1' }] };
  assert.equal(totalCp(loot), 81500);
  const s = split(loot, ['julien', 'remy'], { tithe: 0.1 });
  assert.equal(s.titheCp, 8150);
  assert.equal(s.shareCp, 36675);
  assert.equal(s.titheCp + s.shareCp * 2, s.totalCp);
  assert.equal(formatCoins(cpToCoins(s.shareCp), 'fr'), '366 po 7 pa 5 pc');
  assert.equal(formatCoins(cpToCoins(s.shareCp), 'en'), '366 gp 7 sp 5 cp');
  const s3 = split({ coins: { cp: 100 } }, ['a', 'b', 'c'], { tithe: 0.1 });
  assert.equal(s3.titheCp + s3.shareCp * 3, 100, 'reliquat à la guilde');
  const m = magicItems([{ id: 'L1', title: 'Butin', data: loot }]);
  assert.deepEqual(m.map((x) => [x.name, x.carrier, x.attuned, x.lootId]), [['Épée', 'c1', 'c1', 'L1']]);
  assert.deepEqual(balances([{ from: 'remy', to: 'julien', cp: 500 }, { from: 'julien', to: 'remy', cp: 200 }, { from: 'a', to: 'b', cp: 1, settled: true }]), [{ from: 'remy', to: 'julien', cp: 300 }]);
});

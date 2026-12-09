// 3.2 (lot 9, VP13) livre feuilletable : chapitres par session, suite des pages dans l'ordre du document, pages visées
// au clavier, page d'après le défilement, enluminures générées (déterministes, au trait, sans rien d'extérieur).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sessionsJouees, chapitres, pagesDuLivre, pageVisee, pageDuDefilement, enluminureSvg, graine } from '../../web/src/views/_livre-logic.js';

test('chapitres : un par session, dans l’ordre du livre, numérotés depuis 1', () => {
  const c = chapitres([
    { id: 's1', title: 'La plage', data: { date: '2026-11-02' } },
    { id: 's2', title: '  ', createdAt: '2026-11-09T19:00:00Z' },
    null,
    { title: 'sans identifiant' },
    { id: 's3', title: 'Le gué' },
  ]);
  assert.deepEqual(c.map((x) => [x.n, x.id, x.titre, x.date]), [[1, 's1', 'La plage', '2026-11-02'], [2, 's2', '', '2026-11-09'], [3, 's3', 'Le gué', '']]);
  assert.deepEqual(chapitres(null), []);
});

test('sessions du livre : celles qui ont eu lieu, pas celles encore planifiées', () => {
  const s = sessionsJouees([{ id: 'a', data: { status: 'ended' } }, { id: 'b', data: { status: 'planned' } }, { id: 'c', data: { status: 'live' } }, { id: 'd' }, null]);
  assert.deepEqual(s.map((x) => x.id), ['a', 'c', 'd']);
  assert.deepEqual(sessionsJouees(undefined), []);
});

test('pages : couverture, sommaire, intertitres, chapitres, wiki, chroniques, fin (ordre de lecture)', () => {
  const p = pagesDuLivre({ sessions: [{ id: 'a' }, { id: 'b' }], wikiTypes: ['npc', 'place'], chroniques: ['c1'] });
  assert.deepEqual(p.map((x) => x.id), ['cover', 'toc', 'part-sessions', 'ou-b-a', 'ou-b-b', 'part-wiki', 'ou-bw-npc', 'ou-bw-place', 'part-chron', 'ou-bc-c1', 'end']);
  assert.deepEqual(pagesDuLivre().map((x) => x.kind), ['cover', 'toc', 'part', 'end']);
});

test('page visée : flèches, Page préc./suiv., Début, Fin, bornes', () => {
  assert.equal(pageVisee(0, 5, 'ArrowRight'), 1);
  assert.equal(pageVisee(0, 5, 'PageDown'), 1);
  assert.equal(pageVisee(3, 5, 'ArrowLeft'), 2);
  assert.equal(pageVisee(3, 5, 'PageUp'), 2);
  assert.equal(pageVisee(0, 5, 'ArrowLeft'), 0);
  assert.equal(pageVisee(4, 5, 'next'), 4);
  assert.equal(pageVisee(2, 5, 'Home'), 0);
  assert.equal(pageVisee(2, 5, 'End'), 4);
  assert.equal(pageVisee(2, 5, 'Enter'), null);
  assert.equal(pageVisee(0, 0, 'ArrowRight'), null);
});

test('page d’après le défilement (pages de même largeur, défilement de droite à gauche compris)', () => {
  assert.equal(pageDuDefilement(0, 800, 6), 0);
  assert.equal(pageDuDefilement(790, 800, 6), 1);
  assert.equal(pageDuDefilement(-1600, 800, 6), 2);
  assert.equal(pageDuDefilement(99999, 800, 6), 5);
  assert.equal(pageDuDefilement(100, 0, 6), 0);
});

test('enluminure : générée, déterministe, différente d’une session à l’autre, au trait, rien d’extérieur', () => {
  const a = enluminureSvg('session-a');
  assert.equal(a, enluminureSvg('session-a'));
  assert.notEqual(a, enluminureSvg('session-b'));
  assert.match(a, /^<svg class="lv-enlu" viewBox="0 0 320 32" aria-hidden="true" focusable="false">/);
  assert.ok(!/href|url\(|<image|<text|<script/i.test(a), 'aucune image, aucun lien, aucun texte');
  assert.ok(a.length < 2500, `léger (${a.length} octets)`);
  assert.equal(graine('x'), graine('x'));
  assert.notEqual(graine('x'), graine('y'));
});

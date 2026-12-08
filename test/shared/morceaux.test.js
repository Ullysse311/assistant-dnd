// 3.1 (lot 6, MJ10) documents à révéler par morceaux : logique pure (réponse normalisée, découpe d'une lettre, grille
// d'une carte, énigme jamais transmise, données tenues par le serveur).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normaliser, decouper, grille, sansSecret, garderSecret, MORCEAUX_LIMITS } from '../../shared/morceaux.js';

test('réponse normalisée : casse, accents, ponctuation, article de tête', () => {
  assert.equal(normaliser('  Le Trou !'), 'trou');
  assert.equal(normaliser('L’Écho'), 'echo');
  assert.equal(normaliser("l'ECHO"), 'echo');
  assert.equal(normaliser('The   Silence.'), 'silence');
  assert.equal(normaliser('une ombre, la nuit'), 'ombre la nuit');
  assert.equal(normaliser('Lune'), 'lune', 'un mot qui commence comme un article reste entier');
  assert.equal(normaliser('Anneau'), 'anneau');
  assert.equal(normaliser('!!'), '');
  assert.equal(normaliser(null), '');
  assert.ok(normaliser('x'.repeat(500)).length <= MORCEAUX_LIMITS.answer);
});

test('lettre déchirée : n morceaux voisins, aux limites des mots, rien de perdu', () => {
  const t = 'Rendez-vous à minuit sous le vieux pont, apportez la clé et ne dites rien à personne.';
  for (const n of [2, 3, 4, 5]) {
    const m = decouper(t, n);
    assert.equal(m.length, n);
    assert.equal(m.join(' ').replace(/\s+/g, ' '), t);
    for (const x of m) assert.ok(!x.startsWith(' ') && !x.endsWith(' '));
  }
  const m3 = decouper(t, 3);
  const L = m3.map((x) => x.length);
  assert.ok(Math.max(...L) - Math.min(...L) < 20, L.join());
  assert.deepEqual(decouper('', 3), ['', '', '']);
  assert.deepEqual(decouper('un', 2), ['un', '']);
  assert.equal(decouper(t, 99).length, MORCEAUX_LIMITS.pieces);
});

test('carte en fragments : grille presque carrée', () => {
  assert.deepEqual(grille(2), { cols: 2, rows: 1 });
  assert.deepEqual(grille(4), { cols: 2, rows: 2 });
  assert.deepEqual(grille(6), { cols: 3, rows: 2 });
  assert.deepEqual(grille(9), { cols: 3, rows: 3 });
  assert.deepEqual(grille(5), { cols: 3, rows: 2 });
  assert.deepEqual(grille(1), { cols: 1, rows: 1 });
});

test('énigme : empreintes et sel jamais transmis ; tenus par le serveur à l’écriture', () => {
  const d = { kind: 'riddle', pieces: { n: 1 }, riddle: { answers: ['ab12'], salt: 'cd34', tries: 2, solved: null } };
  const out = sansSecret(d);
  assert.deepEqual(out.riddle, { tries: 2, solved: null, answered: true });
  assert.equal(JSON.stringify(out).includes('ab12') || JSON.stringify(out).includes('cd34'), false);
  assert.equal(d.riddle.answers[0], 'ab12', 'la donnée d’origine n’est pas touchée');
  assert.deepEqual(sansSecret({ kind: 'letter' }), { kind: 'letter' });
  // écriture d'une copie client (projetée) : le serveur garde ses clés
  const w = garderSecret(d, { ...out, riddle: { ...out.riddle, answers: ['x'], salt: 'y', solved: { by: 'moi' } }, pieces: { n: 9 } });
  assert.deepEqual(w.riddle, { answers: ['ab12'], salt: 'cd34', tries: 2, solved: null });
  assert.deepEqual(w.pieces, { n: 1 });
  // création ordinaire : ni énigme, ni morceau inventés
  assert.deepEqual(garderSecret(null, { kind: 'riddle', riddle: { answers: ['x'] }, piece: { i: 0 }, revealAt: '2026-01-01' }), { kind: 'riddle', revealAt: '2026-01-01' });
});

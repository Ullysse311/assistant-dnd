// Bureau des scribes (4.3) : logique pure de l'écran Travaux (web/src/views/_travaux-logic.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GENRES, rangerTravaux, etatTravail, avantApres, estOuvert } from '../../web/src/views/_travaux-logic.js';

const j = (id, status, o = {}) => ({ id, status, kind: 'translate', updatedAt: `2026-12-0${o.d || 1}T10:00:00Z`, ...o });

test('genres : liste fermée, dans l’ordre du formulaire', () => {
  assert.deepEqual([...GENRES], ['recap', 'translate']);
  assert.ok(Object.isFrozen(GENRES));
});

test('ranger : à relire, dans la file (ordre de la file), finis du plus récent au plus ancien', () => {
  const r = rangerTravaux([j('a', 'pending'), j('b', 'proposed'), j('c', 'accepted', { decidedAt: '2026-12-02T00:00:00Z' }), j('d', 'taken'), j('e', 'refused', { decidedAt: '2026-12-05T00:00:00Z' })]);
  assert.deepEqual(r.relire.map((x) => x.id), ['b']);
  assert.deepEqual(r.attente.map((x) => x.id), ['a', 'd']);
  assert.deepEqual(r.finis.map((x) => x.id), ['e', 'c']);
  assert.deepEqual(rangerTravaux(null), { relire: [], attente: [], finis: [] });
});

test('état : clé de texte, ton de la pastille, nom cité', () => {
  assert.deepEqual(etatTravail(j('a', 'pending')), { cle: 'trv.st.pending', ton: 'line', nom: '' });
  assert.deepEqual(etatTravail(j('a', 'taken', { takenByName: 'Rémy' })), { cle: 'trv.st.taken', ton: 'line', nom: 'Rémy' });
  assert.equal(etatTravail(j('a', 'proposed', { takenByName: 'Noah' })).ton, 'warn');
  assert.deepEqual(etatTravail(j('a', 'accepted', { decidedByName: 'Julien' })), { cle: 'trv.st.accepted', ton: 'ok', nom: 'Julien' });
  assert.equal(etatTravail(j('a', 'refused')).nom, '?');
  assert.equal(etatTravail(null).cle, 'trv.st.pending');
  assert.ok(estOuvert(j('a', 'taken')) && !estOuvert(j('a', 'accepted')));
});

test('avant et après : texte de la session pour un résumé, titre et texte de la traduction', () => {
  assert.equal(avantApres({ kind: 'recap', proposal: null }), null);
  assert.deepEqual(avantApres({ kind: 'recap', current: { title: null, body: 'Ancien' }, proposal: { title: null, body: 'Nouveau' } }),
    { titre: null, texte: { avant: 'Ancien', apres: 'Nouveau' } });
  assert.deepEqual(avantApres({ kind: 'translate', current: { title: '', body: '' }, proposal: { title: 'Ren the smith', body: 'Smith.' } }),
    { titre: { avant: '', apres: 'Ren the smith' }, texte: { avant: '', apres: 'Smith.' } });
  assert.deepEqual(avantApres({ kind: 'translate', proposal: { body: 'x' } }).titre, { avant: '', apres: '' });
});

// 2.3 (J5) « Prêt pour ce soir ? » : prochaine séance planifiée et points à régler (web/src/views/_pret-logic.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextPlanned, readyChecks, daysUntil, READY_DAYS } from '../../web/src/views/_pret-logic.js';
import * as R from '../../shared/rules/index.js';
import parts from '../../web/src/i18n/parts/pret.js';

const ses = (id, date, extra = {}) => ({ id, type: 'session', title: `S ${id}`, data: { status: 'planned', date, ...extra } });
const exp = (id, date, signups, status = 'scheduled') => ({ id, type: 'expedition', title: `E ${id}`, data: { status, date, signups } });

test('nextPlanned : séance datée dans les 7 jours (présents : j’en suis) ou expédition validée où je suis inscrit, la plus proche', () => {
  const today = '2026-12-06';
  assert.equal(nextPlanned({ sessions: [], expeditions: [], userId: 'u1', today }), null);
  assert.equal(nextPlanned({ sessions: [ses('a', '2026-12-20')], userId: 'u1', today }), null, 'trop loin');
  assert.equal(nextPlanned({ sessions: [ses('a', '2026-12-05')], userId: 'u1', today }), null, 'passée');
  assert.equal(nextPlanned({ sessions: [ses('a', '2026-12-08', { present: ['u2'] })], userId: 'u1', today }), null, 'pas dans les présents');
  assert.equal(nextPlanned({ sessions: [{ ...ses('a', '2026-12-08'), data: { status: 'ended', date: '2026-12-08' } }], userId: 'u1', today }), null);
  assert.equal(nextPlanned({ expeditions: [exp('e', '2026-12-07', [{ userId: 'u2' }])], userId: 'u1', today }), null, 'pas inscrit');
  assert.equal(nextPlanned({ expeditions: [exp('e', '2026-12-07', [{ userId: 'u1' }], 'proposed')], userId: 'u1', today }), null, 'pas encore validée');
  const n = nextPlanned({ sessions: [ses('a', '2026-12-10'), ses('b', '2026-12-08', { present: ['u1'], time: '20:30' })], expeditions: [exp('e', '2026-12-09', [{ userId: 'u1', characterId: 'c' }])], userId: 'u1', today });
  assert.deepEqual(n, { kind: 'session', id: 'b', title: 'S b', date: '2026-12-08', time: '20:30' });
  assert.equal(nextPlanned({ sessions: [ses('a', '2026-12-06')], userId: 'u1', today }).id, 'a', 'ce soir compte');
  assert.equal(nextPlanned({ sessions: [ses('a', '2026-12-13')], userId: 'u1', today }).id, 'a', `${READY_DAYS} jours compris`);
  assert.equal(daysUntil('2026-12-06', today), 0); assert.equal(daysUntil('2026-12-07', today), 1); assert.equal(daysUntil('x', today), null);
});

test('readyChecks : niveau en attente, sorts à préparer, repos oublié, effets, surcharge, réponses du MJ ; rien sur une fiche prête', () => {
  const fresh = R.newSheet({ name: 'Mass Baf', species: 'human', classes: [{ id: 'fighter', level: 3 }], abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 } });
  assert.deepEqual(readyChecks(fresh), []);
  assert.deepEqual(readyChecks(null), []);
  const cleric = R.newSheet({ name: 'Sœur Ada', species: 'human', classes: [{ id: 'cleric', level: 3 }], abilities: { str: 10, dex: 12, con: 14, int: 10, wis: 16, cha: 10 } });
  cleric.xp = 2700; // assez pour le niveau 4
  cleric.hp.current = 5;
  cleric.slots = { ...(cleric.slots || {}), 1: { used: 2 } };
  cleric.effects = [{ id: 'e1', name: 'Bénédiction', nameEn: 'Bless', rounds: 3 }];
  cleric.inventory = [{ id: 'i1', name: 'Enclume', qty: 1, weight: 900 }];
  const items = readyChecks(cleric, { answers: 2 });
  const ids = items.map((x) => x.id);
  assert.deepEqual(ids, ['level', 'spells-cleric', 'rest', 'effects', 'carry', 'answers']);
  assert.equal(items[0].level, 4); assert.equal(items[0].view, 'fiche');
  assert.equal(items[1].view, 'sorts'); assert.ok(items[1].prep > 0 && items[1].cantrips > 0);
  assert.deepEqual(items[2].hp, { cur: 5, max: R.derive(cleric).hp.max });
  assert.deepEqual(items[3].names, [{ fr: 'Bénédiction', en: 'Bless' }]);
  assert.equal(items[4].view, 'sac'); assert.ok(items[4].weight > items[4].capacity);
  assert.deepEqual(items[5], { id: 'answers', view: 'boite', n: 2 });
});

test('textes FR/EN : mêmes clés, pluriels', () => {
  assert.deepEqual(Object.keys(parts.fr).sort(), Object.keys(parts.en).sort());
  for (const k of ['pret.spellsPrep', 'pret.restSlots', 'pret.effects', 'pret.answers']) { assert.ok(parts.fr[k].one && parts.fr[k].other); assert.ok(parts.en[k].one && parts.en[k].other); }
});

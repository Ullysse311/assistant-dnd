// 3.1 (lot 6, MJ4) « pendant ce temps… » : proposition déterministe d'après les horloges (rythme, faction, quête), les
// événements datés et les fêtes du calendrier ; rien de secret dans le texte proposé.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proposer, texte, titre, gain, paceOf, PREMIERE_FENETRE } from '../../shared/pendant.js';
import { DAY } from '../../shared/gametime.js';

const fac = [{ id: 'f1', title: 'Les Cultistes de la Lune', visibility: 'group' }, { id: 'f2', title: 'La Main Noire', visibility: 'gm' }];
const quests = [{ id: 'q1', title: 'Le temple englouti', visibility: 'group' }];
const clocks = [
  { id: 'c1', title: 'Le rituel s’achève', visibility: 'group', data: { segments: 6, filled: 4, faction: 'f1', quest: 'q1', pace: { per: 'session', n: 2 }, consequence: 'La lune devient rouge.' } },
  { id: 'c2', title: 'Les cultistes recrutent', visibility: 'gm', data: { segments: 8, filled: 1, faction: 'f1', pace: { per: 'days', n: 1, every: 3 } } },
  { id: 'c3', title: 'La Main Noire infiltre la garde', visibility: 'gm', data: { segments: 4, filled: 0, faction: 'f2', pace: { per: 'session', n: 1 } } },
  { id: 'c4', title: 'La tempête', visibility: 'group', data: { segments: 4, filled: 1 } }, // sans rythme : n'avance pas
  { id: 'c5', title: 'Le pont s’effondre', visibility: 'group', data: { segments: 4, filled: 2, pace: { per: 'days', n: 1, every: 2 } } },
];
const events = [
  { id: 'e1', title: 'La caravane arrive', visibility: 'gm', data: { gameAt: 43 * DAY + 600 } },
  { id: 'e2', title: 'Le duc meurt', visibility: 'gm', data: { gameAt: 50 * DAY } },
  { id: 'e3', title: 'Bien plus tard', visibility: 'gm', data: { gameAt: 90 * DAY } },
];
const settings = { clock: { day: 46, minute: 480 } };

test('rythme et gain : par session, par jours écoulés, borné par l’horloge', () => {
  assert.equal(paceOf({}), null);
  assert.deepEqual(paceOf({ pace: { per: 'days', n: 99, every: 0 } }), { per: 'days', n: 8, every: 1 });
  assert.equal(gain({ segments: 6, filled: 4, pace: { per: 'session', n: 3 } }, 0), 2, 'borné au reste');
  assert.equal(gain({ segments: 8, filled: 1, pace: { per: 'days', n: 1, every: 3 } }, 7), 2);
  assert.equal(gain({ segments: 8, filled: 1, pace: { per: 'days', n: 1, every: 3 } }, 2), 0);
  assert.equal(gain({ segments: 4, filled: 1 }, 30), 0);
});

test('proposition : horloges qui avancent, événements atteints, à venir, fenêtre depuis la dernière publication', () => {
  const to = 46 * DAY + 480;
  const p = proposer({ clocks, factions: fac, quests, events, settings, from: 40 * DAY + 480, to });
  assert.equal(p.jours, 6);
  assert.deepEqual(p.avances.map((a) => [a.id, a.de, a.a]), [['c3', 0, 1], ['c1', 4, 6], ['c2', 1, 3], ['c5', 2, 4]]);
  assert.ok(p.avances.find((a) => a.id === 'c1').plein);
  assert.deepEqual(p.evenements.map((e) => e.id), ['e1']);
  assert.deepEqual(p.aVenir.map((e) => e.id), ['e2']);
  // premier « pendant ce temps… » : la semaine écoulée
  assert.equal(proposer({ clocks, settings, to }).jours, PREMIERE_FENETRE);
});

test('déterministe : mêmes données (dans n’importe quel ordre), même proposition, même texte', () => {
  const to = 46 * DAY + 480;
  const a = proposer({ clocks, factions: fac, quests, events, settings, from: 40 * DAY, to });
  const b = proposer({ clocks: [...clocks].reverse(), factions: [...fac].reverse(), quests, events: [...events].reverse(), settings, from: 40 * DAY, to });
  assert.deepEqual(a, b);
  assert.equal(texte(a, settings, 'fr'), texte(b, settings, 'fr'));
  assert.equal(texte(a, settings, 'en'), texte(b, settings, 'en'));
});

test('texte proposé : rien de secret (horloge cachée, faction cachée, événement à venir)', () => {
  const p = proposer({ clocks, factions: fac, quests, events, settings, from: 40 * DAY, to: 46 * DAY + 480 });
  const fr = texte(p, settings, 'fr');
  assert.match(fr, /Les Cultistes de la Lune/);
  assert.match(fr, /« Le rituel s’achève » est arrivé à son terme\. La lune devient rouge\. Quête liée : Le temple englouti\./);
  assert.match(fr, /Les Cultistes de la Lune\*\* avance ses plans/);
  assert.doesNotMatch(fr, /recrutent|Main Noire|infiltre|Le duc meurt|Bien plus tard/);
  assert.match(fr, /jour 43 : La caravane arrive/);
  assert.match(fr, /« Le pont s’effondre » avance \(2 → 4 sur 4\)|Le pont s’effondre/);
  const en = texte(p, settings, 'en');
  assert.match(en, /days have passed/); assert.doesNotMatch(en, /Main Noire|recrutent/);
  assert.match(titre(p, settings, 'fr'), /^Pendant ce temps… \(jour 46\)$/);
  // rien à dire
  assert.match(texte(proposer({ clocks: [], settings, to: 10 * DAY }), settings, 'fr'), /Rien de notable/);
});

test('fêtes du calendrier dans la fenêtre', () => {
  const st = { gameDate: { year: 2, dayOfYear: 28 }, clock: { day: 0, minute: 480 }, calendar: { months: [{ name: 'Givre', days: 30 }, { name: 'Dégel', days: 30 }], festivals: [{ name: 'Nuit des lanternes', afterMonth: 0, days: 1 }], weekdays: ['A', 'B'] } };
  const yl = 61;
  const to = (2 * yl + 33) * DAY + 480;
  const p = proposer({ clocks: [], settings: st, from: (2 * yl + 28) * DAY + 480, to });
  assert.deepEqual(p.fetes.map((f) => f.name), ['Nuit des lanternes']);
  assert.match(texte(p, st, 'fr'), /Au calendrier[\s\S]*Nuit des lanternes/);
});

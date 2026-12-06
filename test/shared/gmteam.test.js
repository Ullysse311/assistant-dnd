// 2.6 (M13) Plusieurs MJ par campagne : logique pure (MJ d'une sortie, période du MJ invité, passation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leadOf, handoverOf, tzOf, localToday, addDays, daysBetween, inPeriod, guestActive, defaultPeriod, checkPeriod, cleanHandover, handoverBody, handoverTitle, signupDiff, activeLead, isMyOuting, GUEST_MAX_DAYS, HANDOVER_LIMITS, GM_KEYS } from '../../shared/gmteam.js';

test('data.gm et data.handover normalisés ; clés réservées', () => {
  assert.equal(leadOf({}), null);
  assert.equal(leadOf({ gm: { userId: '' } }), null);
  assert.equal(leadOf({ gm: 'u1' }), null);
  assert.deepEqual(leadOf({ gm: { userId: 'u1', guest: 'oui', from: '2026-13-01', until: '2026-12-10', extra: 1 } }), { userId: 'u1', guest: false, from: null, until: '2026-12-10', by: null, at: null });
  assert.equal(handoverOf({ handover: { id: 'n1', by: 'u1' } }).id, 'n1');
  assert.equal(handoverOf({ handover: {} }), null);
  assert.deepEqual([...GM_KEYS], ['gm', 'handover']);
});

test('fuseau, date du jour et calcul de dates', () => {
  assert.equal(tzOf({ timezone: 'America/Montreal' }), 'America/Montreal');
  assert.equal(tzOf({ timezone: 'Mars/Olympus' }), 'Europe/Paris');
  assert.equal(tzOf({ timezone: '../../etc' }), 'Europe/Paris');
  assert.equal(tzOf(null), 'Europe/Paris');
  // 23 h 30 UTC le 6 décembre : déjà le 7 à Paris, encore le 6 à Montréal
  const t = Date.parse('2026-12-06T23:30:00Z');
  assert.equal(localToday('Europe/Paris', t), '2026-12-07');
  assert.equal(localToday('America/Montreal', t), '2026-12-06');
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(daysBetween('2026-12-01', '2027-01-01'), 31);
});

test('période du MJ invité : bornes comprises, fin obligatoire', () => {
  const g = { userId: 'u', guest: true, from: '2026-12-05', until: '2026-12-08' };
  assert.equal(inPeriod(g, '2026-12-04'), false);
  assert.equal(inPeriod(g, '2026-12-05'), true);
  assert.equal(inPeriod(g, '2026-12-08'), true);
  assert.equal(inPeriod(g, '2026-12-09'), false);
  assert.equal(inPeriod({ ...g, from: null }, '2026-01-01'), true, 'sans début : dès la désignation');
  assert.equal(inPeriod({ ...g, until: null }, '2026-12-06'), false, 'sans fin : jamais');
  assert.equal(guestActive({ gm: g, status: 'scheduled' }, '2026-12-06'), true);
  assert.equal(guestActive({ gm: g, status: 'cancelled' }, '2026-12-06'), false, 'annulée');
  assert.equal(guestActive({ gm: g }, '2026-12-06', { deleted: true }), false, 'supprimée');
  assert.equal(guestActive({ gm: { ...g, guest: false } }, '2026-12-06'), false, 'un MJ de la campagne n’a pas de portée');
});

test('période proposée et vérifiée', () => {
  assert.deepEqual(defaultPeriod('2026-12-10', '2026-12-06'), { from: '2026-12-06', until: '2026-12-13' });
  assert.deepEqual(defaultPeriod(null, '2026-12-06'), { from: '2026-12-06', until: '2026-12-20' });
  assert.deepEqual(defaultPeriod('2026-11-01', '2026-12-06'), { from: '2026-12-06', until: '2026-12-20' }, 'date passée');
  const today = '2026-12-06';
  assert.deepEqual(checkPeriod({ until: '2026-12-09' }, today), { from: today, until: '2026-12-09' });
  assert.deepEqual(checkPeriod({ from: '2026-12-08', until: '2026-12-09' }, today), { from: '2026-12-08', until: '2026-12-09' });
  assert.equal(checkPeriod({}, today).error, 'period_bad');
  assert.equal(checkPeriod({ until: '09/12/2026' }, today).error, 'period_bad');
  assert.equal(checkPeriod({ until: '2026-02-30' }, today).error, 'period_bad');
  assert.equal(checkPeriod({ from: '2026-12-10', until: '2026-12-09' }, today).error, 'period_order');
  assert.equal(checkPeriod({ from: '2026-12-01', until: '2026-12-05' }, today).error, 'period_past');
  assert.equal(checkPeriod({ until: addDays(today, GUEST_MAX_DAYS) }, today).until, addDays(today, GUEST_MAX_DAYS));
  assert.equal(checkPeriod({ until: addDays(today, GUEST_MAX_DAYS + 1) }, today).error, 'period_long');
});

test('passation : listes nettoyées et bornées, texte Markdown dans la langue de l’auteur', () => {
  const c = cleanHandover({ text: '  Fuite par la cascade.\r\n', threads: ['- Le contremaître', '', '  * La carte  '], secrets: 'Un passage\n• Une clé' });
  assert.deepEqual(c, { text: 'Fuite par la cascade.', threads: ['Le contremaître', 'La carte'], secrets: ['Un passage', 'Une clé'] });
  const many = cleanHandover({ threads: Array.from({ length: 40 }, (_, i) => `fil ${i} ${'x'.repeat(400)}`) });
  assert.equal(many.threads.length, HANDOVER_LIMITS.items);
  assert.equal(many.threads[0].length, HANDOVER_LIMITS.item);
  assert.equal(cleanHandover({ text: 'y'.repeat(30000) }).text.length, HANDOVER_LIMITS.text);
  assert.equal(handoverBody(c, 'fr'), 'Fuite par la cascade.\n\n## Fils laissés ouverts\n\n- Le contremaître\n- La carte\n\n## Secrets découverts\n\n- Un passage\n- Une clé');
  const en = handoverBody(c, 'en');
  assert.match(en, /## Loose threads/);
  assert.match(en, /## Secrets uncovered/);
  assert.equal(handoverBody({}, 'en'), 'Nothing noted on the GM side.');
  assert.equal(handoverBody({ threads: ['a'] }, 'fr'), '## Fils laissés ouverts\n\n- a');
  assert.equal(handoverTitle('La mine', 'fr'), 'Passation : La mine');
  assert.equal(handoverTitle('The mine', 'en'), 'Handover: The mine');
});

test('inscriptions ajoutées et retirées', () => {
  assert.deepEqual(signupDiff([{ userId: 'a' }, { userId: 'b' }], [{ userId: 'b' }, { userId: 'c' }, null]), { added: ['c'], removed: ['a'] });
  assert.deepEqual(signupDiff(undefined, [{ userId: 'a' }]), { added: ['a'], removed: [] });
});

test('qui mène la sortie aujourd’hui ; « mes sorties »', () => {
  const roles = { g1: 'gm', p1: 'player', i1: 'guest' };
  const roleOf = (u) => roles[u] || null;
  const today = '2026-12-06';
  assert.equal(activeLead({ gm: { userId: 'g1' } }, today, roleOf), 'g1');
  assert.equal(activeLead({ gm: { userId: 'p1', guest: false } }, today, roleOf), null, 'MJ désigné puis repassé joueur');
  assert.equal(activeLead({ gm: { userId: 'p1', guest: true, until: '2026-12-07' } }, today, roleOf), 'p1');
  assert.equal(activeLead({ gm: { userId: 'i1', guest: true, until: '2026-12-05' } }, today, roleOf), null, 'période échue');
  assert.equal(activeLead({ gm: { userId: 'g1', guest: true, until: '2026-12-01' } }, today, roleOf), 'g1', 'invité devenu MJ : il mène toujours');
  assert.equal(activeLead({ gm: { userId: 'x9', guest: true, until: '2026-12-07' } }, today, roleOf), null, 'plus membre');
  assert.equal(activeLead({ gm: { userId: 'g1' }, status: 'cancelled' }, today, roleOf), null);
  assert.equal(isMyOuting({ data: { gm: { userId: 'g1' } } }, 'g1'), true);
  assert.equal(isMyOuting({ data: {} }, 'g1'), false);
  assert.equal(isMyOuting({ data: { gm: { userId: 'g1' } } }, ''), false);
});

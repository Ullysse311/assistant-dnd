// 2.6 (M13) Plusieurs MJ par campagne : logique pure du client (qui mène une sortie, « mes sorties », sorties à venir,
// bandeau du MJ invité, avis « exp_gm » et « handover »), et parité des textes FR/EN (préfixe gmt.*).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leadNow, leadState, outingFilter, upcomingOutings, myGuestOutings, gmtNotif, gmtTarget, GMT_NOTIFS, dayLabel, roleFinder, campaignToday } from '../../web/src/views/_equipe-mj-logic.js';
import { notifText, notifTarget } from '../../web/src/views/_soiree-logic.js';
import parts from '../../web/src/i18n/parts/equipe-mj.js';

const members = [{ id: 'gm1', role: 'gm' }, { id: 'gm2', role: 'gm' }, { id: 'p1', role: 'player' }, { id: 'g1', role: 'guest' }];
const today = '2026-12-06';
const exp = (id, data = {}, extra = {}) => ({ id, title: `Sortie ${id}`, data: { status: 'proposed', ...data }, ...extra });
const tr = (dict) => (k, vars = {}) => String(dict[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => String(vars[n] ?? ''));

test('qui mène la sortie : MJ désigné, MJ invité dans sa période seulement, annulée ou supprimée : personne', () => {
  assert.equal(leadNow(exp('a'), { members, today }), null);
  assert.equal(leadNow(exp('a', { gm: { userId: 'gm2', guest: false } }), { members, today }), 'gm2');
  const guest = { userId: 'p1', guest: true, from: '2026-12-01', until: '2026-12-10' };
  assert.equal(leadNow(exp('a', { gm: guest }), { members, today }), 'p1');
  assert.equal(leadNow(exp('a', { gm: { ...guest, until: '2026-12-05' } }), { members, today }), null, 'période finie');
  assert.equal(leadNow(exp('a', { gm: { ...guest, from: '2026-12-07' } }), { members, today }), null, 'période pas commencée');
  assert.equal(leadNow(exp('a', { gm: guest, status: 'cancelled' }), { members, today }), null, 'annulée');
  assert.equal(leadNow(exp('a', { gm: guest }, { deletedAt: '2026-12-06T10:00:00Z' }), { members, today }), null, 'supprimée');
  assert.equal(leadNow(exp('a', { gm: { userId: 'x', guest: true, until: '2026-12-10' } }), { members, today }), null, 'membre parti');
  assert.equal(leadNow(exp('a', { gm: { userId: 'p1', guest: false } }), { members, today }), null, 'MJ repassé joueur');
  assert.equal(roleFinder(members)('g1'), 'guest');
  assert.match(campaignToday({ timezone: 'Europe/Paris' }), /^\d{4}-\d{2}-\d{2}$/);
});

test('état de la carte : mine, guestMine (jamais pour un MJ de la campagne)', () => {
  const e = exp('a', { gm: { userId: 'p1', guest: true, until: '2026-12-10' } });
  assert.deepEqual(
    (({ mine, guestMine, guest }) => ({ mine, guestMine, guest }))(leadState(e, { members, today, userId: 'p1', role: 'player' })),
    { mine: true, guestMine: true, guest: true },
  );
  assert.equal(leadState(e, { members, today, userId: 'gm1', role: 'gm' }).mine, false);
  const g = exp('b', { gm: { userId: 'gm1', guest: false } });
  const st = leadState(g, { members, today, userId: 'gm1', role: 'gm' });
  assert.equal(st.mine, true);
  assert.equal(st.guestMine, false);
});

test('« mes sorties », sorties à venir et bandeau du MJ invité', () => {
  const items = [
    exp('a', { gm: { userId: 'gm1' }, date: '2026-12-20' }),
    exp('b', { gm: { userId: 'gm2' }, date: '2026-12-08', status: 'scheduled' }),
    exp('c', { date: '2026-12-01' }), // passée
    exp('d', { status: 'done', gm: { userId: 'gm1' } }),
    exp('e', {}), // sans date : à venir
    exp('f', { gm: { userId: 'p1', guest: true, until: '2026-12-10' }, date: '2026-12-09' }),
  ];
  assert.deepEqual(outingFilter(items, { mine: true, userId: 'gm1' }).map((e) => e.id), ['a', 'd']);
  assert.equal(outingFilter(items, { mine: false, userId: 'gm1' }).length, items.length);
  assert.deepEqual(upcomingOutings(items, { today }).map((e) => e.id), ['b', 'f', 'a', 'e']);
  assert.deepEqual(upcomingOutings(items, { today, mine: true, userId: 'gm1' }).map((e) => e.id), ['a']);
  assert.deepEqual(upcomingOutings(items, { today, limit: 2 }).map((e) => e.id), ['b', 'f']);
  assert.deepEqual(myGuestOutings(items, { members, today, userId: 'p1', role: 'player' }).map((e) => e.id), ['f']);
  assert.deepEqual(myGuestOutings(items, { members, today, userId: 'gm1', role: 'gm' }), []);
});

test('avis « exp_gm » et « handover » : textes FR et EN, destinations', () => {
  assert.deepEqual(GMT_NOTIFS, ['exp_gm', 'handover']);
  const fr = tr({ ...parts.fr, 'gift.lang': 'fr' });
  const en = tr({ ...parts.en, 'gift.lang': 'en' });
  const n = (kind, payload) => ({ kind, payload });
  assert.deepEqual(gmtNotif(n('exp_gm', { action: 'assigned', guest: true, until: '2026-12-20', title: 'La tour' }), fr), { title: 'Tu es MJ invité d’une expédition', body: 'La tour · jusqu’au 20 décembre' });
  assert.deepEqual(gmtNotif(n('exp_gm', { action: 'assigned', guest: true, until: '2026-12-20', title: 'The tower' }), en), { title: 'You are the guest GM of an expedition', body: 'The tower · until 20 December' });
  assert.equal(gmtNotif(n('exp_gm', { action: 'assigned', title: 'X' }), fr).title, 'Tu mènes une expédition');
  assert.equal(gmtNotif(n('exp_gm', { action: 'removed', title: 'X' }), en).title, 'You are no longer running this expedition');
  assert.equal(gmtNotif(n('exp_gm', { action: 'signup', by: 'Remy', title: 'X' }), fr).title, 'Inscription : Remy');
  assert.equal(gmtNotif(n('exp_gm', { action: 'signoff', by: 'Remy', title: 'X' }), en).title, 'Dropped out: Remy');
  assert.deepEqual(gmtNotif(n('handover', { by: 'Remy', title: 'La tour', entryId: 'h1' }), fr), { title: 'Passation de Remy', body: 'La tour' });
  assert.equal(gmtNotif(n('xp_award', {}), fr), null);
  assert.deepEqual(gmtTarget(n('handover', { entryId: 'h1' })), { view: 'wiki', id: 'h1' });
  assert.deepEqual(gmtTarget(n('exp_gm', { entryId: 'e1' })), { view: 'expeditions', id: null });
  assert.equal(gmtTarget(n('session', {})), null);
  // branché dans le texte commun des avis (cloche, notifications)
  assert.equal(notifText(n('handover', { by: 'Noah', title: 'T' }), en).title, 'Handover from Noah');
  assert.deepEqual(notifTarget(n('exp_gm', { entryId: 'e1' })), { view: 'expeditions', id: null });
  assert.equal(dayLabel('pas une date'), 'pas une date');
});

test('textes gmt.* : mêmes clés en français et en anglais, anglais sans mot français, variables identiques', () => {
  const kf = Object.keys(parts.fr).sort();
  assert.deepEqual(kf, Object.keys(parts.en).sort());
  assert.ok(kf.every((k) => k.startsWith('gmt.')));
  const vars = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
  for (const k of kf) {
    assert.ok(parts.fr[k] && parts.en[k], k);
    assert.equal(vars(parts.fr[k]), vars(parts.en[k]), `variables de ${k}`);
    assert.doesNotMatch(parts.en[k], /[àâçéèêëîïôûùüÿœ]|\b(le|la|les|des|une|sortie|MJ)\b/i, `anglais de ${k}`);
  }
});

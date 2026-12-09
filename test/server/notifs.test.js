// Notifications repensées (3.2, lot 10, UX8) : regroupement par soirée puis par sujet, « pendant ton absence »,
// réglage par sujet (dans l'appli, par courriel, coupé), courriel des notifications (faux SMTP local), et QA5 : une
// notification ne porte jamais un secret du MJ ni une note privée (cloche, temps réel, courriel).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { startFakeSmtp, parseMail } from './fake-smtp.js';
import { flushMail } from '../../server/services/mail.js';
import { runNotifMails, NOTIF_MAIL_DELAY_MS, NOTIF_MAIL_EVERY_MS } from '../../server/services/maildigest.js';
import { notifyUser } from '../../server/services/notifications.js';
import { ecrireEtat } from '../../server/lib/taches.js';
import { NOTIF_TOPICS, cleanTopics, channelOf, topicOf, subjectKey, groupNotifs, absenceSummary, isAbsence, ABSENCE_MS } from '../../shared/notifs.js';
import * as R from '../../shared/rules/index.js';
import { readFileSync } from 'node:fs';

const PW = 'motdepasse-solide';
const MIN = 60 * 1000;
let smtp, srv, P, B;

before(async () => {
  smtp = await startFakeSmtp();
  srv = await startServer({ SMTP_URL: smtp.url(), MAIL_FROM: 'Grimoire de la Guilde <grimoire@exemple.fr>' });
  srv.ctx.config.mailRetryMs = [30, 30];
  P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
});
after(async () => { await srv.close(); await smtp.close(); });

const flush = () => flushMail(srv.ctx);
const mails = () => smtp.messages.map((m) => ({ ...parseMail(m.raw), env: m }));
const mailsTo = (addr) => mails().filter((m) => m.env.to.includes(addr));
const tokenIn = (text, kind) => new RegExp(`#/${kind}/([A-Za-z0-9._-]+)`).exec(text)?.[1];
const notifs = async (c) => (await c.get(`/api/notifications?campaign=${P.cid}&limit=200`)).body.items;
/** Notification « arrivée » à un instant simulé (la passe du courriel avance l'horloge, pas la base). */
const arrivedAt = (id, ms) => srv.ctx.db.prepare('UPDATE notifications SET created_at = ? WHERE id = ?').run(new Date(ms).toISOString(), id);
const uid = async (c) => (await c.get('/api/me')).body.user?.id || (await c.get('/api/me')).body.id;

async function verify(c, email) {
  const r = await c.post('/api/me/mail/address', { email, password: PW });
  assert.equal(r.status, 200, r.text);
  await flush();
  const tok = tokenIn(mailsTo(email).at(-1).text, 'courriel');
  assert.ok(tok, 'lien de vérification reçu');
  assert.equal((await srv.client().post('/api/mail/verify', { token: tok })).status, 200);
}

// ------------------------------------------------------------ logique pure (shared/notifs.js)
test('sujets : chaque genre de notification du serveur a un sujet, un seul', () => {
  const seen = new Map();
  for (const t of NOTIF_TOPICS) for (const k of t.kinds) { assert.ok(!seen.has(k), `${k} dans ${seen.get(k)} et ${t.id}`); seen.set(k, t.id); }
  // les genres rendus par services/notifications.js (render) ont tous un sujet explicite
  const src = readFileSync(new URL('../../server/services/notifications.js', import.meta.url), 'utf8');
  const fr = src.slice(src.indexOf('const TEXT'), src.indexOf('en: {', src.indexOf('const TEXT')));
  const kinds = [...fr.matchAll(/^\s{4}([a-z_]+):/gm)].map((m) => m[1]);
  assert.ok(kinds.length > 25, `genres lus : ${kinds.length}`);
  for (const k of kinds) assert.ok(seen.has(k), `genre sans sujet : ${k}`);
  assert.equal(topicOf('inconnu'), 'soirees');
});

test('réglage : forme fixe, canaux permis, table sans courriel, compte jamais coupé, carte X jamais coupée', () => {
  assert.deepEqual(cleanTopics(null), {});
  assert.deepEqual(cleanTopics([1, 2]), {});
  assert.deepEqual(cleanTopics({ dons: 'off', sondages: 'mail', discussions: 'app', inconnu: 'off', mj: 'fax', table: 'mail', compte: 'off', __proto__: { x: 1 } }),
    { dons: 'off', sondages: 'mail' });
  assert.deepEqual(cleanTopics({ table: 'off' }), { table: 'off' });
  const prefs = { notifTopics: { dons: 'off', sondages: 'mail', table: 'off', compte: 'off' } };
  assert.equal(channelOf(prefs, 'gift'), 'off');
  assert.equal(channelOf(prefs, 'follower'), 'off');
  assert.equal(channelOf(prefs, 'poll'), 'mail');
  assert.equal(channelOf(prefs, 'comment'), 'app');
  assert.equal(channelOf(prefs, 'your_turn'), 'off');
  assert.equal(channelOf(prefs, 'safety_x'), 'app', 'la carte X arrive toujours');
  assert.equal(channelOf(prefs, 'mfa_reset'), 'app', 'sécurité du compte : jamais coupée');
  assert.equal(channelOf({ notifTopics: { table: 'mail' } }, 'your_turn'), 'app', 'pas de courriel pour la table');
  assert.equal(channelOf(undefined, 'gift'), 'app');
});

test('regroupement : par soirée (30 min avant, 2 h après) ou par jour, puis par sujet', () => {
  const at = (h, m = 0) => new Date(Date.UTC(2026, 11, 5, h, m)).toISOString();
  const n = (id, kind, createdAt, payload = {}, readAt = null) => ({ id, kind, createdAt, payload, readAt });
  const items = [
    n('a', 'gift', at(8), { giftId: 'g1', action: 'offered' }),
    n('b', 'comment', at(19, 40), { entryId: 'e1' }),
    n('c', 'comment', at(20, 10), { entryId: 'e1' }, at(21)),
    n('d', 'poll', at(23, 30), { entryId: 'p1' }),
    n('e', 'gift', at(23, 45), { giftId: 'g1', action: 'accepted' }),
    n('f', 'session', new Date(Date.UTC(2026, 11, 6, 3)).toISOString(), {}),
    { kind: 'x' }, null,
  ];
  const sessions = [{ id: 's1', title: 'Session 12', from: at(20), to: at(22) }];
  const g = groupNotifs(items, { sessions, now: Date.UTC(2026, 11, 7) });
  assert.deepEqual(g.map((x) => x.key), ['d:2026-12-06', 's:s1', 'd:2026-12-05']);
  const s = g[1];
  assert.deepEqual(s.seance, { id: 's1', title: 'Session 12' });
  assert.equal(s.unread, 3);
  // e1 (deux commentaires) : une ligne, 2 notifications dont une non lue ; g1 : don proposé puis accepté hors soirée ? non : 23:45 < 22:00 + 2 h
  assert.deepEqual(s.subjects.map((x) => [x.key, x.count, x.unread, x.topic]), [['gift:g1', 1, 1, 'dons'], ['poll:p1', 1, 1, 'sondages'], ['e:e1', 2, 1, 'discussions']]);
  assert.equal(s.subjects[2].latest.id, 'c', 'la plus récente en tête du sujet');
  assert.deepEqual(g[2].subjects.map((x) => x.key), ['gift:g1']);
  assert.equal(g[2].seance, null);
  // soirée en cours (to null) : la fenêtre va jusqu'à maintenant + 2 h
  const live = groupNotifs([n('z', 'comment', at(23), { entryId: 'e9' })], { sessions: [{ id: 's2', from: at(22) , to: null }], now: Date.parse(at(23, 5)) });
  assert.equal(live[0].key, 's:s2');
  assert.equal(subjectKey({ id: 'q', kind: 'roll_request', payload: { requestId: 'r1' } }), 'rq:r1');
  assert.equal(subjectKey({ id: 'q', kind: 'xp_award', payload: { entryId: 'e1' } }), 'n:q');
});

test('pendant ton absence : depuis la dernière visite, par sujet ; seulement après une vraie absence', () => {
  const items = [
    { id: '1', kind: 'gift', createdAt: '2026-12-05T10:00:00.000Z' },
    { id: '2', kind: 'poll', createdAt: '2026-12-05T12:00:00.000Z', readAt: '2026-12-05T12:30:00.000Z' },
    { id: '3', kind: 'comment', createdAt: '2026-12-05T13:00:00.000Z' },
    { id: '4', kind: 'comment', createdAt: '2026-12-05T08:00:00.000Z' },
  ];
  const r = absenceSummary(items, '2026-12-05T09:00:00.000Z');
  assert.equal(r.count, 3);
  assert.equal(r.unread, 2);
  assert.deepEqual(r.byTopic, { dons: 1, sondages: 1, discussions: 1 });
  assert.equal(absenceSummary(items, null).count, 0);
  assert.equal(absenceSummary(items, 'pas une date').count, 0);
  const now = Date.parse('2026-12-05T14:00:00.000Z');
  assert.equal(isAbsence('2026-12-05T09:00:00.000Z', now), true);
  assert.equal(isAbsence(new Date(now - ABSENCE_MS + MIN).toISOString(), now), false);
  assert.equal(isAbsence(null, now), false);
});

// ------------------------------------------------------------ serveur : réglage et canal
test('PATCH /api/me : réglage par sujet nettoyé ; « coupé » ne crée rien, l’action reste possible ; la carte X arrive toujours', async () => {
  const r = await P.remy.patch('/api/me', { prefs: { notifTopics: { dons: 'off', table: 'mail', compte: 'off', inconnu: 'off', sondages: 'mail' } } });
  assert.equal(r.status, 200, r.text);
  const me = (await P.remy.get('/api/me')).body;
  assert.deepEqual((me.user || me).prefs.notifTopics, { dons: 'off', sondages: 'mail' });
  const sheet = (name) => R.newSheet({ name, species: 'human', classes: [{ id: 'fighter', level: 1 }] });
  const tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', sheet: sheet('Tobin') })).body.id;
  const mass = (await P.remy.post(`${B}/characters`, { name: 'Mass Baf', sheet: sheet('Mass Baf') })).body.id;
  await P.julien.post(`${B}/characters/${tobin}/actions`, { action: 'itemAdd', args: { id: 'corde', name: 'Corde', nameEn: 'Rope', qty: 2, cat: 'gear' } });
  const before = (await notifs(P.remy)).length;
  const g = await P.julien.post(`${B}/gifts`, { characterId: tobin, to: mass, itemId: 'corde', qty: 1 });
  assert.equal(g.status, 201, g.text);
  assert.equal((await notifs(P.remy)).length, before, 'don coupé : pas de notification');
  assert.equal((await P.remy.get(`${B}/gifts`)).body.items.length, 1, 'le don reste à accepter');
  assert.equal((await P.remy.post(`${B}/gifts/${g.body.gift.id}/accept`)).status, 200);
  // julien n'a rien coupé : il apprend que le don est accepté
  assert.ok((await notifs(P.julien)).some((n) => n.kind === 'gift' && n.payload.action === 'accepted'));
  // carte X (temps réel seulement) : arrive même si la table est coupée
  await P.remy.patch('/api/me', { prefs: { notifTopics: { table: 'off', dons: 'off', sondages: 'mail' } } });
  const events = [];
  const pub = srv.ctx.hub.publish.bind(srv.ctx.hub);
  srv.ctx.hub.publish = (cid, payload, allow) => { events.push(payload); return pub(cid, payload, allow); };
  try {
    const remyId = await uid(P.remy);
    assert.ok(notifyUser(srv.ctx, remyId, P.cid, 'safety_x', { paused: false }, { store: false }));
    assert.equal(notifyUser(srv.ctx, remyId, P.cid, 'your_turn', { name: 'Mass Baf' }, { store: false }), null, 'table coupée');
    assert.deepEqual(events.filter((e) => e.kind === 'notification').map((e) => e.notification.kind), ['safety_x']);
  } finally { srv.ctx.hub.publish = pub; }
});

test('« par courriel » : dans la cloche, sans push', async () => {
  const sent = [];
  srv.ctx.webpush = { sendNotification: async (s) => { sent.push(s.endpoint); return { statusCode: 201 }; } };
  try {
    assert.equal((await P.remy.post('/api/push/subscribe', { endpoint: 'https://fcm.googleapis.com/fcm/send/notifs-test', keys: { p256dh: 'p', auth: 'a' } })).status, 200);
    const remyId = await uid(P.remy);
    notifyUser(srv.ctx, remyId, P.cid, 'poll', { entryId: 'p0', title: 'Quel jour ?', by: 'Noah' });
    notifyUser(srv.ctx, remyId, P.cid, 'comment', { entryId: 'e0', title: 'Taverne', by: 'Noah' });
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(sent.length, 1, 'seul le commentaire (dans l’appli) part en push');
    const kinds = (await notifs(P.remy)).map((n) => n.kind);
    assert.ok(kinds.includes('poll') && kinds.includes('comment'), 'les deux dans la cloche');
  } finally {
    delete srv.ctx.webpush;
    await P.remy.post('/api/push/unsubscribe', { endpoint: 'https://fcm.googleapis.com/fcm/send/notifs-test' });
  }
});

// ------------------------------------------------------------ courriel des notifications
test('courriel des notifications : adresse vérifiée, 10 minutes d’attente, non lues seulement, au plus un par heure, désinscription', async () => {
  const { julien } = P;
  await verify(julien, 'julien-notifs@exemple.fr');
  const jid = await uid(julien);
  await julien.patch('/api/me', { prefs: { notifTopics: { discussions: 'mail' } } });
  const page = (await julien.post(`${B}/entries`, { type: 'note', title: 'Carnet de route', visibility: 'group' })).body;
  const t0 = Date.now();
  await P.remy.post(`${B}/entries/${page.id}/comments`, { body: 'Bien vu pour la crypte' });
  await P.gm.post(`${B}/entries/${page.id}/comments`, { body: 'Notez la porte.' });
  // une notification lue n'est pas reprise ; un autre sujet (dans l'appli) non plus
  notifyUser(srv.ctx, jid, P.cid, 'comment', { entryId: 'lu', title: 'Déjà lue', by: 'Rémy' });
  const lue = (await notifs(julien)).find((n) => n.payload.title === 'Déjà lue');
  await julien.post('/api/notifications/read', { ids: [lue.id] });
  notifyUser(srv.ctx, jid, P.cid, 'xp_award', { title: 'Hors courriel' });
  // une campagne dont julien n'est pas membre : jamais dans le courriel
  const autre = (await P.gm.post('/api/campaigns', { name: 'Autre table' })).body.id;
  notifyUser(srv.ctx, jid, autre, 'comment', { entryId: 'x', title: 'Pas membre', by: 'Noah' });

  const before = mailsTo('julien-notifs@exemple.fr').length;
  assert.equal(runNotifMails(srv.ctx, t0), 0, 'trop tôt : le temps de les lire dans l’appli');
  assert.equal(runNotifMails(srv.ctx, t0 + NOTIF_MAIL_DELAY_MS + MIN), 1);
  await flush();
  const m = mailsTo('julien-notifs@exemple.fr').slice(before);
  assert.equal(m.length, 1);
  assert.match(m[0].subject, /2 notifications t’attendent/);
  assert.match(m[0].text, /Carnet de route/);
  assert.match(m[0].text, /Mages de Toulouse/i);
  for (const absent of ['Déjà lue', 'Hors courriel', 'Pas membre', 'Autre table']) assert.ok(!m[0].text.includes(absent), absent);
  assert.match(m[0].headers['list-unsubscribe'], /desinscription/);
  // au plus un par heure ; rien de neuf : rien
  const comment = (title, at) => arrivedAt(notifyUser(srv.ctx, jid, P.cid, 'comment', { entryId: page.id, title, by: 'remy' }), at);
  comment('Et la clé ?', t0 + 30 * MIN);
  assert.equal(runNotifMails(srv.ctx, t0 + NOTIF_MAIL_DELAY_MS + 20 * MIN), 0, 'moins d’une heure après le précédent');
  assert.equal(runNotifMails(srv.ctx, t0 + NOTIF_MAIL_DELAY_MS + NOTIF_MAIL_EVERY_MS + 2 * MIN), 1, 'le suivant, avec la nouvelle seulement');
  await flush();
  const m2 = mailsTo('julien-notifs@exemple.fr').at(-1);
  assert.match(m2.subject, /Une notification t’attend/);
  assert.match(m2.text, /Et la clé \?/);
  assert.ok(!m2.text.includes('Notez la porte') && !m2.text.includes('Noah a commenté'), 'pas deux fois la même');
  assert.equal(runNotifMails(srv.ctx, t0 + NOTIF_MAIL_DELAY_MS + 3 * NOTIF_MAIL_EVERY_MS), 0, 'rien de neuf');
  // anglais
  await julien.patch('/api/me', { lang: 'en' });
  comment('One more', t0 + 4 * NOTIF_MAIL_EVERY_MS);
  assert.equal(runNotifMails(srv.ctx, t0 + NOTIF_MAIL_DELAY_MS + 5 * NOTIF_MAIL_EVERY_MS), 1);
  await flush();
  const en = mailsTo('julien-notifs@exemple.fr').at(-1);
  assert.match(en.subject, /A notification is waiting for you/);
  assert.match(en.text, /commented — One more/);
  await julien.patch('/api/me', { lang: 'fr' });
  // désinscription sans connexion : le sujet revient « dans l'appli », rien d'autre ne change
  const tok = tokenIn(m2.text, 'desinscription');
  const anon = srv.client();
  assert.deepEqual((await anon.get(`/api/mail/unsubscribe/${tok}`)).body, { what: 'notifs' });
  assert.equal((await anon.post('/api/mail/unsubscribe', { token: tok })).status, 200);
  const me = (await julien.get('/api/me')).body;
  assert.deepEqual((me.user || me).prefs.notifTopics, {});
  comment('Après désinscription', t0 + 8 * NOTIF_MAIL_EVERY_MS);
  assert.equal(runNotifMails(srv.ctx, t0 + NOTIF_MAIL_DELAY_MS + 9 * NOTIF_MAIL_EVERY_MS), 0);
});

// ------------------------------------------------------------ QA5 : ni secret du MJ, ni note privée
test('QA5 : une notification (cloche, temps réel, courriel) ne porte jamais un secret du MJ ni une note privée', async () => {
  const { gm, julien, remy, guest } = P;
  const CANARI_MJ = 'CANARI-MJ-7f3a';
  const CANARI_NOTE = 'CANARI-NOTE-91c2';
  const events = [];
  const pub = srv.ctx.hub.publish.bind(srv.ctx.hub);
  srv.ctx.hub.publish = (cid, payload, allow) => { events.push(payload); return pub(cid, payload, allow); };
  await julien.patch('/api/me', { prefs: { notifTopics: { discussions: 'mail', mj: 'mail', soirees: 'mail' } } });
  const t0 = Date.now();
  try {
    // secret du MJ : page réservée au MJ qui mentionne les joueurs, commentée par le MJ
    const secret = (await gm.post(`${B}/entries`, { type: 'npc', title: `Le traître ${CANARI_MJ}`, body: `@julien @remy @invite ${CANARI_MJ}`, visibility: 'gm' })).body;
    await gm.post(`${B}/entries/${secret.id}/comments`, { body: `Rappel ${CANARI_MJ}` });
    await gm.patch(`${B}/entries/${secret.id}`, { body: `@julien @remy ${CANARI_MJ} (bis)` });
    // demande de jet avec DD caché et note du MJ
    const sheet = R.newSheet({ name: 'Tobin2', species: 'halfling', classes: [{ id: 'rogue', level: 1 }] });
    await julien.post(`${B}/characters`, { name: 'Tobin2', sheet, shareGroup: 'full' });
    const rq = await gm.post(`${B}/roll-requests`, { check: { type: 'skill', id: 'perception' }, dc: 17, note: CANARI_MJ, secret: true });
    assert.equal(rq.status, 201, rq.text);
    // note privée d'un joueur qui mentionne un autre joueur et le MJ
    const note = (await julien.post(`${B}/entries`, { type: 'note', title: `Mes soupçons ${CANARI_NOTE}`, body: `@remy @noah ${CANARI_NOTE}` })).body;
    assert.equal(note.visibility, 'private');
    await julien.post(`${B}/entries/${note.id}/comments`, { body: CANARI_NOTE });
    // page partagée : le joueur la lit, la notification ne porte que le titre
    const pub2 = (await gm.post(`${B}/entries`, { type: 'place', title: 'Taverne du Pendu', body: 'Ouverte à tous', visibility: 'group', announce: true })).body;
    assert.ok(pub2.id);
    // une notification ordinaire, reprise par le courriel (le contrôle du courriel ne doit pas être vide)
    const page = (await julien.post(`${B}/entries`, { type: 'note', title: 'Journal commun', visibility: 'group' })).body;
    await gm.post(`${B}/entries/${page.id}/comments`, { body: 'Belle page' });
  } finally { srv.ctx.hub.publish = pub; }
  const all = [];
  for (const c of [julien, remy, guest]) all.push(...(await notifs(c)));
  const gmSeen = JSON.stringify(await notifs(gm));
  assert.ok(all.some((n) => n.payload?.title === 'Taverne du Pendu'), 'la page partagée est bien annoncée');
  const blob = JSON.stringify(all);
  assert.ok(!blob.includes(CANARI_MJ), 'secret du MJ dans la cloche d’un joueur');
  assert.ok(!blob.includes(CANARI_NOTE), 'note privée dans la cloche d’un autre');
  assert.ok(!gmSeen.includes(CANARI_NOTE), 'note privée dans la cloche du MJ');
  const live = events.filter((e) => e.kind === 'notification');
  assert.ok(live.length > 0);
  for (const e of live) {
    const s = JSON.stringify(e.notification);
    assert.ok(!s.includes(CANARI_NOTE), `temps réel : ${s}`);
    if (e.notification.kind === 'roll_request') { assert.equal(e.notification.payload.dc, null, 'DD caché'); assert.ok(!s.includes(CANARI_MJ)); }
  }
  // le courriel des notifications reprend le même texte : rien de plus
  const before = mailsTo('julien-notifs@exemple.fr').length;
  ecrireEtat(srv.ctx, 'notifs-courriel', await uid(julien), {});
  assert.equal(runNotifMails(srv.ctx, t0 + NOTIF_MAIL_DELAY_MS + MIN), 1);
  await flush();
  const sent = mailsTo('julien-notifs@exemple.fr').slice(before);
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /Journal commun/);
  for (const m of sent) {
    assert.ok(!m.text.includes(CANARI_MJ) && !m.text.includes(CANARI_NOTE), m.text);
    assert.ok(!(m.html || '').includes(CANARI_MJ) && !(m.html || '').includes(CANARI_NOTE));
  }
});

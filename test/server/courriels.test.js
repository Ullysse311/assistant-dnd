// Courriels facultatifs (2.7, A6) : sans SMTP_URL rien ne change ; avec un faux serveur SMTP local : adresse vérifiée,
// mot de passe oublié (réponse identique, limites), invitation par courriel, résumé de la semaine (droits de lecture,
// modules, archives), rappels par courriel (sans push), désinscription, courriel d'essai, nouvel essai, bilan de santé.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { startFakeSmtp, parseMail } from './fake-smtp.js';
import { flushMail, queueMail, mailState } from '../../server/services/mail.js';
import { runDigests, runMailReminders, digestSlot, digestDue } from '../../server/services/maildigest.js';
import { localDate, zonedToUtc } from '../../server/services/reminders.js';
import { healthReport } from '../../server/services/health.js';

const DAY = 864e5;
const PW = 'motdepasse-solide';
let smtp, srv, P, off;

before(async () => {
  smtp = await startFakeSmtp();
  srv = await startServer({ SMTP_URL: smtp.url(), MAIL_FROM: 'Grimoire de la Guilde <grimoire@exemple.fr>' });
  srv.ctx.config.mailRetryMs = [30, 30];
  P = await party(srv);
  off = await startServer();
});
after(async () => { await srv.close(); await off.close(); await smtp.close(); });

const flush = () => flushMail(srv.ctx);
const mails = () => smtp.messages.map((m) => ({ ...parseMail(m.raw), env: m }));
const lastTo = (addr) => mails().filter((m) => m.env.to.includes(addr)).at(-1);
const tokenIn = (text, kind) => new RegExp(`#/${kind}/([A-Za-z0-9._-]+)`).exec(text)?.[1];

/** Adresse vérifiée par le vrai chemin : saisie (mot de passe), lien reçu, ouverture du lien. */
async function verify(c, email) {
  const r = await c.post('/api/me/mail/address', { email, password: PW });
  assert.equal(r.status, 200, r.text);
  await flush();
  const tok = tokenIn(lastTo(email).text, 'courriel');
  assert.ok(tok, 'lien de vérification reçu');
  const v = await srv.client().post('/api/mail/verify', { token: tok });
  assert.equal(v.status, 200, v.text);
  return tok;
}

test('sans SMTP_URL : aucune route de courriel, fonction absente, bilan « non réglé »', async () => {
  const c = await off.userClient('solo');
  assert.deepEqual((await off.client().get('/api/mail/status')).body, { enabled: false });
  assert.equal((await c.get('/api/me')).body.features.mail, false);
  for (const [m, u] of [['get', '/api/me/mail'], ['post', '/api/me/mail/address'], ['post', '/api/auth/forgot'], ['post', '/api/mail/verify'], ['post', '/api/admin/mail/test']]) {
    assert.equal((await c[m](u, m === 'get' ? undefined : {})).status, 404, `${m} ${u}`);
  }
  const h = healthReport(off.ctx).checks.find((x) => x.id === 'mail');
  assert.equal(h.level, 'ok');
  assert.match(h.text, /non réglés/);
  assert.equal(queueMail(off.ctx, { to: 'a@exemple.fr', subject: 's', text: 't' }), false, 'rien ne part');
});

test('adresse : mot de passe redemandé, lien de vérification à usage unique, jamais montrée aux autres membres', async () => {
  const { julien, remy, gm, cid } = P;
  assert.deepEqual((await srv.client().get('/api/mail/status')).body, { enabled: true });
  assert.equal((await julien.get('/api/me')).body.features.mail, true);
  assert.equal((await julien.post('/api/me/mail/address', { email: 'julien@exemple.fr', password: 'faux' })).status, 400);
  assert.equal((await julien.post('/api/me/mail/address', { email: 'pas-une-adresse', password: PW })).body.error.code, 'bad_email');
  const r = await julien.post('/api/me/mail/address', { email: 'julien@exemple.fr', password: PW });
  assert.equal(r.status, 200);
  assert.equal(r.body.verified, false);
  assert.equal(r.body.pending.email, 'julien@exemple.fr');
  await flush();
  const m = lastTo('julien@exemple.fr');
  assert.match(m.subject, /Confirme ton adresse/);
  assert.equal(m.from, '"Grimoire de la Guilde" <grimoire@exemple.fr>');
  const tok = tokenIn(m.text, 'courriel');
  assert.ok(m.html.includes(`#/courriel/${tok}`));
  // le jeton n'est gardé que haché
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM email_verifications WHERE token_hash = ?').get(tok).n, 0);
  // avant l'ouverture du lien, l'adresse du compte ne change pas
  assert.equal((await julien.get('/api/me')).body.user.email, null);
  assert.equal((await srv.client().post('/api/mail/verify', { token: 'faux' })).status, 404);
  const v = await srv.client().post('/api/mail/verify', { token: tok });
  assert.equal(v.status, 200);
  assert.equal(v.body.email, 'julien@exemple.fr');
  assert.equal((await srv.client().post('/api/mail/verify', { token: tok })).status, 404, 'usage unique');
  const info = (await julien.get('/api/me/mail')).body;
  assert.equal(info.verified, true);
  assert.equal(info.email, 'julien@exemple.fr');
  // jamais montrée aux autres membres ; l'administrateur la voit (vérifiée)
  const members = JSON.stringify((await remy.get(`/api/campaigns/${cid}/members`)).body);
  assert.ok(!members.includes('julien@exemple.fr'));
  const camp = JSON.stringify((await remy.get(`/api/campaigns/${cid}`)).body);
  assert.ok(!camp.includes('julien@exemple.fr'));
  const adm = (await gm.get('/api/admin/users')).body.items.find((u) => u.username === 'julien');
  assert.equal(adm.email, 'julien@exemple.fr');
  assert.equal(adm.emailVerified, true);
  // l'ancienne route du profil qui changerait l'adresse sans lien : l'adresse n'est plus vérifiée
  await remy.patch('/api/me', { email: 'remy@ailleurs.fr' });
  assert.equal((await remy.get('/api/me/mail')).body.verified, false);
});

test('préférences : adresse vérifiée exigée ; retirer l’adresse coupe tout', async () => {
  const { julien, remy } = P;
  const no = await remy.patch('/api/me/mail/prefs', { digest: true });
  assert.equal(no.status, 400);
  assert.equal(no.body.error.code, 'email_unverified');
  const ok = await julien.patch('/api/me/mail/prefs', { digest: true, reminders: true });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.digest, true);
  assert.equal(ok.body.reminders, true);
  await verify(remy, 'remy@exemple.fr');
  assert.equal((await remy.patch('/api/me/mail/prefs', { reminders: true })).body.reminders, true);
  const gone = await remy.del('/api/me/mail/address');
  assert.equal(gone.body.email, null);
  assert.equal(gone.body.reminders, false);
  assert.equal(srv.ctx.db.prepare('SELECT reminders FROM mail_prefs WHERE user_id = ?').get(remy.user.id).reminders, 0);
});

test('mot de passe oublié : même réponse partout, lien du mécanisme existant, limites, journal sans jeton', async () => {
  const { julien, gm } = P;
  smtp.reset();
  const anon = srv.client();
  const a = await anon.post('/api/auth/forgot', { login: 'julien' });
  const b = await anon.post('/api/auth/forgot', { login: 'personne' });
  const c = await anon.post('/api/auth/forgot', { login: 'remy' }); // compte sans adresse vérifiée
  for (const r of [a, b, c]) { assert.equal(r.status, 200); assert.deepEqual(r.body, { ok: true }); }
  await flush();
  assert.equal(smtp.messages.length, 1, 'un seul courriel : julien');
  const m = lastTo('julien@exemple.fr');
  assert.match(m.subject, /Mot de passe oublié/);
  assert.match(m.headers['list-unsubscribe'], /^<http:\/\/127\.0\.0\.1:\d+\/#\/desinscription\/[^>]+>$/);
  const tok = tokenIn(m.text, 'reset');
  // un lien d'administrateur en attente n'est pas remplacé par la demande du membre
  const adminRes = await gm.post(`/api/admin/users/${julien.user.id}/reset-link`, { confirm: true });
  assert.equal(adminRes.status, 201, adminRes.text);
  const adminLink = adminRes.body;
  await anon.post('/api/auth/forgot', { login: 'JULIEN@exemple.fr' }); // par adresse, sans casse
  await flush();
  const tok2 = tokenIn(lastTo('julien@exemple.fr').text, 'reset');
  assert.notEqual(tok2, tok);
  assert.equal((await anon.get(`/api/reset/${adminLink.token}`)).status, 200, 'lien de l’administrateur toujours valable');
  assert.equal((await anon.get(`/api/reset/${tok}`)).status, 404, 'le lien demandé précédemment est remplacé');
  const peek = await anon.get(`/api/reset/${tok2}`);
  assert.equal(peek.body.username, 'julien');
  // journal : la demande est notée, jamais le jeton
  const audit = srv.ctx.db.prepare("SELECT * FROM admin_audit WHERE action = 'user_reset_requested'").all();
  assert.ok(audit.length >= 2);
  assert.ok(!JSON.stringify(audit).includes(tok2));
  // limite par compte : au plus 3 liens par heure (au-delà : rien n'est envoyé, réponse inchangée)
  const clearIp = () => { for (const k of [...srv.ctx.mailLimits.keys()]) if (k.startsWith('forgot-ip|')) srv.ctx.mailLimits.delete(k); };
  clearIp();
  smtp.reset();
  const r4 = await anon.post('/api/auth/forgot', { login: 'julien' });
  assert.deepEqual(r4.body, { ok: true });
  await flush();
  assert.equal(smtp.messages.length, 1, 'troisième lien de l’heure');
  const tok3 = tokenIn(lastTo('julien@exemple.fr').text, 'reset');
  assert.equal((await anon.get(`/api/reset/${tok2}`)).status, 404, 'un nouveau lien demandé remplace le précédent');
  smtp.reset();
  const r5 = await anon.post('/api/auth/forgot', { login: 'julien' });
  assert.equal(r5.status, 200);
  assert.deepEqual(r5.body, { ok: true });
  await flush();
  assert.equal(smtp.messages.length, 0, 'quatrième : rien');
  assert.equal((await anon.get(`/api/reset/${tok3}`)).status, 200, 'le troisième lien reste valable');
  // limite par adresse IP : 5 demandes par quart d'heure, puis 429 pour tout le monde
  clearIp();
  for (let i = 0; i < 5; i++) assert.equal((await anon.post('/api/auth/forgot', { login: `personne${i}` })).status, 200);
  const r6 = await anon.post('/api/auth/forgot', { login: 'personne' });
  assert.equal(r6.status, 429);
  assert.equal(r6.body.error.message, 'Trop de demandes. Réessaie dans quelques minutes.');
  assert.equal((await anon.post('/api/auth/forgot', { login: 'julien' })).status, 429);
  srv.ctx.mailLimits.clear();
  // le lien sert : nouveau mot de passe, puis connexion
  const used = await anon.post(`/api/reset/${tok3}`, { password: 'nouveau-mot-de-passe' });
  assert.equal(used.status, 200);
  const relog = await srv.client().post('/api/auth/login', { username: 'julien', password: 'nouveau-mot-de-passe' });
  assert.equal(relog.status, 200);
  P.julien.cookie = relog.headers.getSetCookie().map((x) => x.split(';')[0]).find((x) => x.startsWith('gdg_session=')) || P.julien.cookie;
  // remet le mot de passe des autres tests
  srv.ctx.db.prepare('UPDATE users SET pass_hash = (SELECT pass_hash FROM users WHERE username = ?) WHERE username = ?').run('remy', 'julien');
});

test('invitation par courriel : MJ seulement, lien valable, adresse jamais gardée', async () => {
  const { gm, julien, cid } = P;
  smtp.reset();
  const inv = (await gm.post(`/api/campaigns/${cid}/invites`, { role: 'player', days: 7 })).body;
  assert.equal((await julien.post(`/api/campaigns/${cid}/invites/send`, { token: inv.token, email: 'ami@exemple.fr' })).status, 403);
  assert.equal((await gm.post(`/api/campaigns/${cid}/invites/send`, { token: 'faux', email: 'ami@exemple.fr' })).status, 404);
  assert.equal((await gm.post(`/api/campaigns/${cid}/invites/send`, { token: inv.token, email: 'ami' })).status, 400);
  const r = await gm.post(`/api/campaigns/${cid}/invites/send`, { token: inv.token, email: 'ami@exemple.fr', message: 'On joue jeudi !' });
  assert.equal(r.status, 200, r.text);
  await flush();
  const m = lastTo('ami@exemple.fr');
  assert.match(m.subject, /Noah t’invite dans « Mages de Toulouse »/);
  assert.ok(m.text.includes(`#/invite/${inv.token}`));
  assert.match(m.text, /On joue jeudi !/);
  assert.match(m.text, /ne la garde pas/);
  // l'adresse n'est écrite nulle part dans la base
  const dump = srv.ctx.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => JSON.stringify(srv.ctx.db.prepare(`SELECT * FROM "${t.name}"`).all())).join('');
  assert.ok(!dump.includes('ami@exemple.fr'));
  // 3 envois par jour vers une même adresse
  await gm.post(`/api/campaigns/${cid}/invites/send`, { token: inv.token, email: 'ami@exemple.fr' });
  await gm.post(`/api/campaigns/${cid}/invites/send`, { token: inv.token, email: 'ami@exemple.fr' });
  assert.equal((await gm.post(`/api/campaigns/${cid}/invites/send`, { token: inv.token, email: 'ami@exemple.fr' })).status, 429);
  await flush();
});

test('résumé de la semaine : le lundi à 8 h, ce que le membre peut lire, sans campagne archivée ni module éteint', async () => {
  const { gm, julien, remy, cid } = P;
  const B = `/api/campaigns/${cid}`;
  assert.equal((await julien.patch('/api/me/mail/prefs', { digest: true })).status, 200);
  // un mardi après-midi, le dernier créneau est le lundi précédent à 8 h (heure de Paris)
  const tue = Date.parse('2026-12-08T15:00:00Z');
  assert.equal(new Date(digestSlot(tue, 'Europe/Paris')).toISOString(), '2026-12-07T07:00:00.000Z');
  assert.equal(new Date(digestSlot(Date.parse('2026-12-07T06:30:00Z'), 'Europe/Paris')).toISOString(), '2026-11-30T07:00:00.000Z', 'lundi avant 8 h : la semaine d’avant');
  assert.equal(digestDue('2026-12-07T07:30:00Z', tue, 'Europe/Paris'), false);
  assert.equal(digestDue('2026-12-06T07:30:00Z', tue, 'Europe/Paris'), true);
  // activité de la semaine
  await gm.post(`${B}/entries`, { type: 'npc', title: 'Aldric le passeur', visibility: 'group' });
  await gm.post(`${B}/entries`, { type: 'note', title: 'Secret du MJ', visibility: 'gm' });
  await remy.post(`${B}/entries`, { type: 'note', title: 'Note privée de Rémy', visibility: 'private' });
  await julien.post(`${B}/entries`, { type: 'note', title: 'Ma propre page', visibility: 'group' });
  await gm.post(`${B}/entries`, { type: 'rumor', title: 'Rumeur du port', visibility: 'group' });
  const now = digestSlot(Date.now() + 7 * DAY, 'Europe/Paris') + 3600e3; // lundi prochain, 9 h
  await gm.post(`${B}/entries`, { type: 'session', title: 'Séance 12', visibility: 'group', data: { status: 'planned', date: localDate(now + 2 * DAY, 'Europe/Paris'), time: '20:00' } });
  // le MJ éteint les rumeurs : elles quittent le résumé
  const st = (await gm.get(B)).body.settings;
  await gm.patch(B, { settings: { modules: { ...(st.modules || {}), off: ['rumeurs'] } } });
  // une autre campagne, archivée : rien
  const other = (await gm.post('/api/campaigns', { name: 'Vieille campagne' })).body;
  const inv = (await gm.post(`/api/campaigns/${other.id}/invites`, { role: 'player' })).body;
  await julien.post(`/api/invites/${inv.token}/accept`, {});
  await gm.post(`/api/campaigns/${other.id}/entries`, { type: 'npc', title: 'PNJ de la vieille campagne', visibility: 'group' });
  await gm.post(`/api/campaigns/${other.id}/lifecycle/archive`, { confirm: true });
  smtp.reset();
  assert.equal(runDigests(srv.ctx, now), 1);
  await flush();
  const m = lastTo('julien@exemple.fr');
  assert.equal(m.subject, 'Ta semaine dans le Grimoire');
  assert.match(m.text, /MAGES DE TOULOUSE/);
  assert.match(m.text, /Noah a créé « Aldric le passeur »/);
  assert.match(m.text, /Session : Séance 12/);
  for (const hidden of ['Secret du MJ', 'Note privée de Rémy', 'Ma propre page', 'Rumeur du port', 'Vieille campagne', 'PNJ de la vieille']) assert.ok(!m.text.includes(hidden), hidden);
  assert.match(m.headers['list-unsubscribe'], /desinscription/);
  assert.equal(runDigests(srv.ctx, now + 3600e3), 0, 'une fois par semaine');
  // désinscription par le lien du courriel : sans connexion
  const tok = tokenIn(m.text, 'desinscription');
  const anon = srv.client();
  assert.deepEqual((await anon.get(`/api/mail/unsubscribe/${tok}`)).body, { what: 'digest' });
  // (4.0, finitions-c) jeton modifié à coup sûr : le dernier caractère remplacé par un autre (« …xx » pouvait être le jeton
  // lui-même, une fois sur 4 096 : échec vu une fois dans la suite)
  const modifie = `${tok.slice(0, -1)}${tok.endsWith('x') ? 'y' : 'x'}`;
  assert.notEqual(modifie, tok);
  assert.equal((await anon.post('/api/mail/unsubscribe', { token: modifie })).status, 404, 'lien modifié');
  assert.equal((await anon.post('/api/mail/unsubscribe', { token: tok })).status, 200);
  const info = (await julien.get('/api/me/mail')).body;
  assert.equal(info.digest, false);
  assert.equal(info.reminders, true, 'seul le résumé est coupé');
  await gm.patch(B, { settings: { modules: { ...(st.modules || {}), off: [] } } });
});

test('rappels par courriel : la veille, une fois, seulement sans notification push active', async () => {
  const { gm, julien, cid } = P;
  const B = `/api/campaigns/${cid}`;
  const tz = 'Europe/Paris';
  const start = Date.now() + 30 * 3600e3;
  const date = localDate(start, tz);
  const ex = (await julien.post(`${B}/entries`, { type: 'expedition', title: 'La tour noyée', visibility: 'group', collab: true, data: { status: 'proposed', signups: [{ userId: julien.user.id }] } })).body;
  await gm.patch(`${B}/entries/${ex.id}`, { data: { status: 'scheduled', gmApproved: true, date, time: '19:00', signups: [{ userId: julien.user.id }] } });
  const startMs = zonedToUtc(date, '19:00', tz);
  const eve = startMs - 20 * 3600e3;
  smtp.reset();
  assert.equal(runMailReminders(srv.ctx, eve), 1, 'julien seulement (le MJ n’a pas coché)');
  await flush();
  const m = lastTo('julien@exemple.fr');
  assert.match(m.subject, /^Expédition demain à 19:00 : La tour noyée$/);
  assert.match(m.text, /aucune notification n’est active/);
  assert.equal(runMailReminders(srv.ctx, eve + 3600e3), 0, 'une seule fois');
  // une notification push active : plus de courriel (la push s'en charge)
  const ex2 = (await julien.post(`${B}/entries`, { type: 'expedition', title: 'Le gué', visibility: 'group', collab: true, data: { status: 'proposed', signups: [{ userId: julien.user.id }] } })).body;
  await gm.patch(`${B}/entries/${ex2.id}`, { data: { status: 'scheduled', gmApproved: true, date, time: '19:00', signups: [{ userId: julien.user.id }] } });
  srv.ctx.db.prepare('INSERT INTO push_subscriptions (endpoint, user_id, keys, created_at) VALUES (?, ?, ?, ?)').run('https://fcm.googleapis.com/x', julien.user.id, '{}', new Date().toISOString());
  assert.equal(runMailReminders(srv.ctx, eve), 0);
  srv.ctx.db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').run(julien.user.id);
  // séance prévue : la veille aussi
  await gm.post(`${B}/entries`, { type: 'session', title: 'Séance 13', visibility: 'group', data: { status: 'planned', date, time: '19:00', present: [julien.user.id] } });
  smtp.reset();
  assert.equal(runMailReminders(srv.ctx, eve), 2, 'le gué (plus de push) et la séance');
  await flush();
  assert.ok(mails().some((x) => /^Session demain à 19:00 : Séance 13$/.test(x.subject)));
});

test('courriel d’essai de l’administrateur, nouvel essai après un refus passager, bilan de santé', async () => {
  const { gm, julien } = P;
  assert.equal((await julien.post('/api/admin/mail/test', { confirm: true })).status, 403);
  assert.equal((await gm.post('/api/admin/mail/test', {})).status, 400, 'confirmation exigée');
  const none = await gm.post('/api/admin/mail/test', { confirm: true });
  assert.equal(none.body.error.code, 'email_missing');
  await verify(gm, 'noah@exemple.fr');
  smtp.reset();
  const ok = await gm.post('/api/admin/mail/test', { confirm: true });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.body.to, 'noah@exemple.fr');
  assert.equal(smtp.messages.length, 1);
  assert.match(lastTo('noah@exemple.fr').subject, /Courriel d’essai/);
  assert.ok(srv.ctx.db.prepare("SELECT 1 FROM admin_audit WHERE action = 'mail_test'").get());
  let h = healthReport(srv.ctx).checks.find((x) => x.id === 'mail');
  assert.equal(h.level, 'ok');
  assert.match(h.text, /smtp:\/\/127\.0\.0\.1:\d+, expéditeur grimoire@exemple\.fr/);
  // refus passager (451) : nouvel essai, le courriel part
  const flaky = await startFakeSmtp({ failData: 1 });
  srv.ctx.config.smtpUrl = flaky.url();
  queueMail(srv.ctx, { to: 'remy@exemple.fr', subject: 'Essai', text: 'x', kind: 'test' });
  await flush();
  assert.equal(flaky.messages.length, 1, 'parti au deuxième essai');
  // serveur injoignable : erreur 502 lisible (en anglais pour un compte anglais) et point « à regarder » du bilan
  await flaky.close();
  const en = await gm.post('/api/admin/mail/test', { confirm: true }, { 'accept-language': 'en' });
  assert.equal(en.status, 502);
  assert.match(en.body.error.message, /^Le courriel n’est pas parti : Connexion impossible|^The email was not sent: Cannot connect/);
  h = healthReport(srv.ctx).checks.find((x) => x.id === 'mail');
  assert.equal(h.level, 'warn');
  assert.match(h.text, /Dernier envoi de courriel en échec/);
  assert.ok(mailState(srv.ctx).failed >= 1);
  srv.ctx.config.smtpUrl = smtp.url();
});

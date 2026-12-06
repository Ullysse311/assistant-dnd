// Double authentification et clés d'accès (2.7, A4) : activation, connexion en deux temps, codes de secours, obligation,
// administration, clés d'accès (faux authentificateur), page /authorize du connecteur, lien de réinitialisation, CLI.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './helpers.js';
import { fakeAuthenticator } from './webauthn-fake.js';
import { browser, hiddenFields, registerClient, authorizePath, pkce, exchange, connectAs } from './mcp-helpers.js';
import { totp, base32Decode } from '../../server/lib/totp.js';
import { createResetLink } from '../../server/services/admin.js';
import { createCampaign } from '../../server/services/campaigns.js';

const PW = 'motdepasse-solide';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let srv, admin;
before(async () => { srv = await startServer(); admin = await srv.userClient('julien', { isAdmin: true }); });
after(async () => { await srv.close(); });

const db = () => srv.ctx.db;
/** Code de l'appli au pas courant (+ offset pas de 30 s). */
const code = (secret, offset = 0) => totp(base32Decode(secret), { time: Date.now() + offset * 30_000 });
/** Oublie le dernier pas utilisé (pour enchaîner plusieurs connexions dans la même demi-minute). */
const forgetStep = (uid) => db().prepare('UPDATE user_totp SET last_step = NULL WHERE user_id = ?').run(uid);
const origin = () => srv.base.replace('127.0.0.1', 'localhost');
const key = (kind) => fakeAuthenticator({ kind, rpId: 'localhost', origin: origin() });

async function enableTotp(c, password = PW) {
  const s = await c.post('/api/me/2fa/totp/start', { password });
  assert.equal(s.status, 200, s.text);
  const r = await c.post('/api/me/2fa/totp/confirm', { code: code(s.body.secret) });
  assert.equal(r.status, 200, r.text);
  return { secret: s.body.secret, backupCodes: r.body.backupCodes };
}
async function passwordStep(username, password = PW) {
  const c = srv.client();
  const r = await c.post('/api/auth/login', { username, password });
  return { c, r };
}
async function addPasskey(c, k, name = 'Téléphone') {
  const o = await c.post('/api/me/2fa/passkeys/options', { password: PW });
  assert.equal(o.status, 200, o.text);
  const r = await c.post('/api/me/2fa/passkeys', { credential: k.create(o.body.publicKey), name });
  assert.equal(r.status, 201, r.text);
  return r.body;
}

// ------------------------------------------------------------ appli d'authentification

test('activation : mot de passe redemandé, QR code (otpauth://) puis premier code ; 10 codes de secours ; rien en clair dans la base', async () => {
  const c = await srv.userClient('lea');
  let st = (await c.get('/api/me/2fa')).body;
  assert.deepEqual({ enabled: st.enabled, required: st.required, totp: st.totp.enabled, backup: st.backupLeft, keys: st.passkeys.length }, { enabled: false, required: false, totp: false, backup: 0, keys: 0 });
  assert.equal(st.passkeysAvailable, true, 'BASE_URL 127.0.0.1 : site « localhost »');
  assert.equal((await c.post('/api/me/2fa/totp/start', { password: 'faux' })).body.error.code, 'bad_password');
  assert.equal((await c.post('/api/me/2fa/totp/confirm', { code: '123456' })).body.error.code, 'mfa_no_pending');
  const s = await c.post('/api/me/2fa/totp/start', { password: PW });
  assert.equal(s.status, 200);
  assert.match(s.body.secret, /^[A-Z2-7]{32}$/);
  assert.ok(s.body.uri.startsWith('otpauth://totp/Grimoire%20de%20la%20Guilde:lea?secret=' + s.body.secret));
  assert.equal(s.body.digits, 6);
  assert.equal(s.body.period, 30);
  st = (await c.get('/api/me/2fa')).body;
  assert.equal(st.totp.pending, true);
  assert.equal(st.enabled, false, 'pas encore active avant le premier code');
  // code faux
  const wrong = await c.post('/api/me/2fa/totp/confirm', { code: String((Number(code(s.body.secret)) + 1) % 1e6).padStart(6, '0') });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.error.code, 'bad_code');
  const ok = await c.post('/api/me/2fa/totp/confirm', { code: code(s.body.secret) });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.backupCodes.length, 10);
  for (const b of ok.body.backupCodes) assert.match(b, /^[a-z2-9]{5}-[a-z2-9]{5}$/);
  assert.equal(new Set(ok.body.backupCodes).size, 10);
  st = (await c.get('/api/me/2fa')).body;
  assert.equal(st.enabled, true);
  assert.equal(st.backupLeft, 10);
  assert.equal((await c.get('/api/me')).body.user.mfa.enabled, true);
  assert.equal((await c.post('/api/me/2fa/totp/start', { password: PW })).status, 409, 'déjà activée');
  // ni secret ni code de secours en clair dans la base
  const row = db().prepare('SELECT * FROM user_totp WHERE user_id = ?').get(c.user.id);
  assert.ok(!JSON.stringify(row).includes(s.body.secret));
  const hashes = db().prepare('SELECT code_hash FROM user_backup_codes WHERE user_id = ?').all(c.user.id).map((r) => r.code_hash);
  assert.equal(hashes.length, 10);
  for (const b of ok.body.backupCodes) for (const h of hashes) { assert.ok(!h.includes(b.replace('-', ''))); }
  const dump = JSON.stringify(db().prepare('SELECT * FROM admin_audit').all()) + JSON.stringify(db().prepare('SELECT * FROM idempotency').all());
  assert.ok(!dump.includes(s.body.secret));
});

test('connexion en deux temps : étape sans session, code de l’appli, code rejoué refusé, 5 essais au plus', async () => {
  const c0 = await srv.userClient('marc');
  const { secret } = await enableTotp(c0);
  const { c, r } = await passwordStep('marc');
  assert.equal(r.status, 200);
  assert.ok(r.body.mfa && !r.body.user, 'code demandé, pas de compte');
  assert.deepEqual(r.body.mfa.methods, ['totp', 'backup']);
  assert.equal(r.body.mfa.expiresIn, 300);
  assert.ok(!c.cookie, 'aucune session avant le 2e temps');
  assert.equal((await c.get('/api/me')).status, 401);
  // le code de l'activation (même pas de 30 s) ne resservira pas
  const replay = await c.post('/api/auth/login/2fa', { token: r.body.mfa.token, code: code(secret) });
  assert.equal(replay.status, 401);
  assert.equal(replay.body.error.code, 'bad_code');
  assert.equal(replay.body.error.triesLeft, 4);
  const good = await c.post('/api/auth/login/2fa', { token: r.body.mfa.token, code: code(secret, 1) });
  assert.equal(good.status, 200, good.text);
  assert.equal(good.body.user.username, 'marc');
  assert.equal(good.body.user.mfa.enabled, true);
  assert.ok(c.cookie);
  assert.equal((await c.get('/api/me')).status, 200);
  // l'étape ne sert qu'une fois
  assert.equal((await c.post('/api/auth/login/2fa', { token: r.body.mfa.token, code: code(secret) })).body.error.code, 'mfa_step_expired');
  // 5 essais : le 5e ferme l'étape
  const s2 = await passwordStep('marc');
  for (let i = 1; i <= 5; i++) {
    const x = await s2.c.post('/api/auth/login/2fa', { token: s2.r.body.mfa.token, code: '000000' });
    assert.equal(x.status, 401);
    assert.equal(x.body.error.code, 'bad_code');
  }
  const closed = await s2.c.post('/api/auth/login/2fa', { token: s2.r.body.mfa.token, code: code(secret) });
  assert.equal(closed.body.error.code, 'mfa_step_expired');
  assert.equal((await srv.client().post('/api/auth/login/2fa', { token: 'pas-un-jeton-valable-du-tout', code: '123456' })).body.error.code, 'mfa_step_expired');
});

test('codes de secours : usage unique, tirets et majuscules tolérés ; nouveaux codes : les anciens ne valent plus rien', async () => {
  const c0 = await srv.userClient('nina');
  const { backupCodes } = await enableTotp(c0);
  const s = await passwordStep('nina');
  const ok = await s.c.post('/api/auth/login/2fa', { token: s.r.body.mfa.token, code: ` ${backupCodes[0].toUpperCase()} ` });
  assert.equal(ok.status, 200, ok.text);
  assert.equal((await s.c.get('/api/me/2fa')).body.backupLeft, 9);
  const again = await passwordStep('nina');
  const used = await again.c.post('/api/auth/login/2fa', { token: again.r.body.mfa.token, code: backupCodes[0] });
  assert.equal(used.body.error.code, 'bad_code', 'déjà utilisé');
  const noDash = await again.c.post('/api/auth/login/2fa', { token: again.r.body.mfa.token, code: backupCodes[1].replace('-', '') });
  assert.equal(noDash.status, 200);
  // nouveaux codes
  assert.equal((await again.c.post('/api/me/2fa/backup-codes', { password: 'faux' })).body.error.code, 'bad_password');
  const fresh = await again.c.post('/api/me/2fa/backup-codes', { password: PW });
  assert.equal(fresh.body.backupCodes.length, 10);
  const third = await passwordStep('nina');
  assert.equal((await third.c.post('/api/auth/login/2fa', { token: third.r.body.mfa.token, code: backupCodes[2] })).body.error.code, 'bad_code');
  assert.equal((await third.c.post('/api/auth/login/2fa', { token: third.r.body.mfa.token, code: fresh.body.backupCodes[9] })).status, 200);
});

test('désactivation : mot de passe + code ; les codes de secours partent avec ; le changement de mot de passe ne désactive rien', async () => {
  const c = await srv.userClient('oscar');
  const { secret } = await enableTotp(c);
  assert.equal((await c.post('/api/me/password', { current: PW, next: 'nouveau-mot-de-passe' })).status, 200);
  assert.equal((await c.get('/api/me/2fa')).body.enabled, true, 'toujours active après le changement de mot de passe');
  const PW2 = 'nouveau-mot-de-passe';
  assert.equal((await c.post('/api/me/2fa/totp/disable', { password: PW, code: code(secret, 1) })).body.error.code, 'bad_password');
  assert.equal((await c.post('/api/me/2fa/totp/disable', { password: PW2, code: '000000' })).body.error.code, 'bad_code');
  const off = await c.post('/api/me/2fa/totp/disable', { password: PW2, code: code(secret, 1) });
  assert.equal(off.status, 200, off.text);
  const st = (await c.get('/api/me/2fa')).body;
  assert.equal(st.enabled, false);
  assert.equal(st.backupLeft, 0);
  const s = await passwordStep('oscar', PW2);
  assert.ok(s.r.body.user, 'connexion directe sans double authentification');
});

test('rejeu (Idempotency-Key) : jamais de réponse gardée pour /api/me/2fa (secret, codes de secours)', async () => {
  const c = await srv.userClient('pablo');
  const s = await c.post('/api/me/2fa/totp/start', { password: PW }, { 'idempotency-key': 'cle-2fa-1' });
  assert.equal(s.status, 200);
  const r = await c.post('/api/me/2fa/totp/confirm', { code: code(s.body.secret) }, { 'idempotency-key': 'cle-2fa-2' });
  assert.equal(r.status, 200);
  const rows = db().prepare('SELECT body FROM idempotency WHERE user_id = ?').all(c.user.id);
  assert.equal(rows.length, 0);
  assert.ok(!JSON.stringify(rows).includes(r.body.backupCodes[0]));
});

// ------------------------------------------------------------ obligation et administration

test('obligation : administrateurs, MJ ; compte sans double authentification limité à l’activation ; dernier facteur protégé', async () => {
  const gm = await srv.userClient('quentin');
  createCampaign(srv.ctx, { id: gm.user.id, isAdmin: true }, { name: 'Les Sentiers' }); // MJ de sa campagne (sans être administrateur)
  const player = await srv.userClient('rose');
  // l'obligation exige confirm: true et un administrateur
  assert.equal((await admin.put('/api/admin/mfa/policy', { gms: true })).status, 400);
  assert.equal((await gm.put('/api/admin/mfa/policy', { gms: true, confirm: true })).status, 403);
  const set = await admin.put('/api/admin/mfa/policy', { gms: true, confirm: true });
  assert.equal(set.status, 200, set.text);
  assert.deepEqual(set.body.policy, { admins: false, gms: true });
  const log = db().prepare("SELECT * FROM admin_audit WHERE action = 'mfa_policy' ORDER BY id DESC").get();
  assert.deepEqual(JSON.parse(log.detail), { admins: false, gms: true });
  try {
    const me = (await gm.get('/api/me')).body.user;
    assert.equal(me.mfa.required, true);
    assert.equal(me.mfa.mustEnroll, true);
    const blocked = await gm.get('/api/campaigns');
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.error.code, 'mfa_required');
    for (const [m, u] of [['get', '/api/me/2fa'], ['get', '/api/me/sessions']]) assert.equal((await gm[m](u)).status, 200, u);
    assert.equal((await gm.post('/api/client-errors', { message: 'essai', where: 'test' })).status < 400, true);
    // les joueurs : facultatif
    assert.equal((await player.get('/api/campaigns')).status, 200);
    assert.equal((await player.get('/api/me')).body.user.mfa.required, false);
    // activation → accès rendu
    const { secret } = await enableTotp(gm);
    assert.equal((await gm.get('/api/campaigns')).status, 200);
    // dernier facteur d'un compte obligé : pas de désactivation
    const no = await gm.post('/api/me/2fa/totp/disable', { password: PW, code: code(secret, 1) });
    assert.equal(no.status, 403);
    // une clé d'accès en plus : la désactivation de l'appli passe, la dernière clé ne part pas
    const k = key('es256');
    const added = await addPasskey(gm, k);
    assert.equal(added.backupCodes, null, 'codes de secours déjà là');
    assert.equal((await gm.post('/api/me/2fa/totp/disable', { password: PW, code: code(secret, 1) })).status, 200);
    const st = (await gm.get('/api/me/2fa')).body;
    assert.equal(st.enabled, true);
    assert.equal(st.backupLeft, 10, 'codes gardés tant qu’une clé reste');
    assert.equal((await gm.post(`/api/me/2fa/passkeys/${added.passkey.id}/remove`, { password: PW })).status, 403);
    // le panneau d'administration voit l'état de chacun (sans secret)
    const ov = await admin.get('/api/admin/mfa');
    assert.equal(ov.status, 200);
    const row = (id) => ov.body.items.find((x) => x.id === id);
    const g = row(gm.user.id);
    assert.deepEqual({ totp: g.totp, passkeys: g.passkeys, backupLeft: g.backupLeft, enabled: g.enabled, required: g.required, isGm: g.isGm }, { totp: false, passkeys: 1, backupLeft: 10, enabled: true, required: true, isGm: true });
    assert.equal(g.username, gm.user.username);
    assert.equal(row(player.user.id).required, false);
    assert.ok(!JSON.stringify(ov.body).match(/secret|hash|credential/i), 'aucun secret dans l’état');
    assert.equal((await gm.get('/api/admin/mfa')).status, 403);
  } finally {
    await admin.put('/api/admin/mfa/policy', { gms: false, admins: false, confirm: true });
  }
  assert.equal((await gm.get('/api/campaigns')).status, 200);
});

test('obligation des administrateurs : l’administrateur qui l’active sans 2FA est conduit à l’activation', async () => {
  const a2 = await srv.userClient('sacha', { isAdmin: true });
  try {
    assert.equal((await a2.put('/api/admin/mfa/policy', { admins: true, confirm: true })).status, 200);
    assert.equal((await a2.get('/api/admin/users')).body.error.code, 'mfa_required');
    assert.equal((await a2.get('/api/me')).body.user.mfa.mustEnroll, true);
    await enableTotp(a2);
    assert.equal((await a2.get('/api/admin/users')).status, 200);
  } finally {
    db().prepare("UPDATE auth_policy SET value = '0'").run();
  }
});

test('réinitialisation par l’administrateur : appli, codes et clés retirés ; journal et notification ; pas sur soi-même', async () => {
  const c = await srv.userClient('tom');
  await enableTotp(c);
  await addPasskey(c, key('eddsa'), 'Clé USB');
  assert.equal((await c.post('/api/admin/users/' + c.user.id + '/2fa/reset', { confirm: true })).status, 403, 'pas administrateur');
  assert.equal((await admin.post(`/api/admin/users/${c.user.id}/2fa/reset`, {})).status, 400, 'confirm exigé');
  const r = await admin.post(`/api/admin/users/${c.user.id}/2fa/reset`, { confirm: true });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body, { ok: true, totp: 1, passkeys: 1, backupCodes: 10 });
  const st = (await c.get('/api/me/2fa')).body;
  assert.equal(st.enabled, false);
  assert.equal(st.backupLeft, 0);
  assert.equal(st.passkeys.length, 0);
  const log = db().prepare("SELECT * FROM admin_audit WHERE action = 'user_2fa_reset' ORDER BY id DESC").get();
  assert.equal(log.actor_id, admin.user.id);
  assert.equal(log.target_user_id, c.user.id);
  assert.deepEqual(JSON.parse(log.detail), { targetName: 'Tom', targetUsername: 'tom', totp: 1, passkeys: 1, backupCodes: 10 });
  const n = db().prepare("SELECT * FROM notifications WHERE user_id = ? AND kind = 'mfa_reset'").get(c.user.id);
  assert.ok(n);
  assert.equal(JSON.parse(n.payload).by, 'Julien');
  // journal lisible depuis l'administration
  const audit = await admin.get('/api/admin/audit');
  assert.ok(JSON.stringify(audit.body).includes('user_2fa_reset'));
  // connexion directe ensuite
  assert.ok((await passwordStep('tom')).r.body.user);
  // pas sur son propre compte depuis l'appli ; compte inconnu
  assert.equal((await admin.post(`/api/admin/users/${admin.user.id}/2fa/reset`, { confirm: true })).status, 403);
  assert.equal((await admin.post('/api/admin/users/inconnu/2fa/reset', { confirm: true })).status, 404);
});

// ------------------------------------------------------------ clés d'accès

test('clés d’accès (P-256, RSA, Ed25519) : ajout, connexion sans mot de passe, second facteur, renommer, retirer', async () => {
  const c = await srv.userClient('ugo');
  assert.equal((await c.post('/api/me/2fa/passkeys/options', { password: 'faux' })).body.error.code, 'bad_password');
  const o = (await c.post('/api/me/2fa/passkeys/options', { password: PW })).body.publicKey;
  assert.equal(o.rp.id, 'localhost');
  assert.equal(o.attestation, 'none');
  assert.deepEqual(o.pubKeyCredParams.map((p) => p.alg), [-7, -8, -257]);
  assert.equal(o.authenticatorSelection.residentKey, 'required');
  assert.equal(o.authenticatorSelection.userVerification, 'required');
  assert.equal(Buffer.from(o.user.id, 'base64url').toString('utf8'), c.user.id);
  const k1 = key('es256');
  const first = await c.post('/api/me/2fa/passkeys', { credential: k1.create(o), name: 'Téléphone' });
  assert.equal(first.status, 201, first.text);
  assert.equal(first.body.backupCodes.length, 10, 'premiers codes de secours avec la première clé');
  assert.equal(first.body.passkey.name, 'Téléphone');
  // le même challenge ne resert pas ; la même clé ne s'enregistre pas deux fois
  assert.equal((await c.post('/api/me/2fa/passkeys', { credential: k1.create(o) })).body.error.code, 'passkey_refused');
  const o2 = (await c.post('/api/me/2fa/passkeys/options', { password: PW })).body.publicKey;
  assert.deepEqual(o2.excludeCredentials.map((x) => x.id), [k1.id]);
  assert.equal((await c.post('/api/me/2fa/passkeys', { credential: k1.create(o2) })).status, 409);
  const k2 = key('rs256');
  const k3 = key('eddsa');
  await addPasskey(c, k2, 'PC');
  const third = await addPasskey(c, k3, 'Clé USB');
  assert.equal(third.backupCodes, null);
  assert.equal((await c.get('/api/me/2fa')).body.passkeys.length, 3);
  // la clé publique seule est gardée
  const row = db().prepare('SELECT * FROM user_passkeys WHERE credential_id = ?').get(k1.id);
  assert.ok(row.public_key && row.alg === -7 && row.sign_count === 0);
  // connexion sans identifiant ni mot de passe, avec chacune des clés
  for (const k of [k1, k2, k3]) {
    const b = srv.client();
    const lo = await b.post('/api/auth/passkey/options', {});
    assert.equal(lo.status, 200);
    assert.deepEqual(lo.body.publicKey.allowCredentials, []);
    assert.equal(lo.body.publicKey.userVerification, 'required');
    const r = await b.post('/api/auth/passkey/login', { credential: k.get(lo.body.publicKey) });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.body.user.username, 'ugo');
    assert.equal((await b.get('/api/me')).status, 200);
  }
  assert.ok(db().prepare('SELECT last_used_at FROM user_passkeys WHERE credential_id = ?').get(k1.id).last_used_at);
  // second facteur après le mot de passe
  const s = await passwordStep('ugo');
  assert.deepEqual(s.r.body.mfa.methods, ['backup', 'passkey']);
  const so = await s.c.post('/api/auth/passkey/options', { token: s.r.body.mfa.token });
  assert.deepEqual(so.body.publicKey.allowCredentials.map((x) => x.id).sort(), [k1.id, k2.id, k3.id].sort());
  const sr = await s.c.post('/api/auth/login/2fa', { token: s.r.body.mfa.token, credential: k2.get(so.body.publicKey) });
  assert.equal(sr.status, 200, sr.text);
  // renommer (sans mot de passe), retirer (avec)
  const id1 = first.body.passkey.id;
  assert.equal((await c.patch(`/api/me/2fa/passkeys/${id1}`, { name: 'Téléphone de Ugo' })).body.passkey.name, 'Téléphone de Ugo');
  assert.equal((await c.patch(`/api/me/2fa/passkeys/${id1}`, { name: '' })).status, 400);
  assert.equal((await c.post(`/api/me/2fa/passkeys/${id1}/remove`, { password: 'faux' })).body.error.code, 'bad_password');
  assert.equal((await c.post(`/api/me/2fa/passkeys/${id1}/remove`, { password: PW })).status, 200);
  const b = srv.client();
  const lo = (await b.post('/api/auth/passkey/options', {})).body.publicKey;
  assert.equal((await b.post('/api/auth/passkey/login', { credential: k1.get(lo) })).body.error.code, 'bad_passkey', 'clé retirée');
  // un autre compte ne touche pas aux clés de Ugo
  const other = await srv.userClient('vera');
  assert.equal((await other.patch(`/api/me/2fa/passkeys/${third.passkey.id}`, { name: 'À moi' })).status, 404);
});

test('clés d’accès : refus (challenge, origine, site, compteur qui recule, signature, compte bloqué, autre compte)', async () => {
  const c = await srv.userClient('william');
  const k = key('es256');
  // enregistrement : mauvaise origine, mauvais site, challenge d'un autre compte
  let o = (await c.post('/api/me/2fa/passkeys/options', { password: PW })).body.publicKey;
  assert.equal((await c.post('/api/me/2fa/passkeys', { credential: k.create(o, { origin: 'https://evil.example' }) })).body.error.code, 'passkey_refused');
  o = (await c.post('/api/me/2fa/passkeys/options', { password: PW })).body.publicKey;
  assert.equal((await c.post('/api/me/2fa/passkeys', { credential: k.create(o, { rpId: 'evil.example' }) })).body.error.code, 'passkey_refused');
  const x = await srv.userClient('xavier');
  const ox = (await x.post('/api/me/2fa/passkeys/options', { password: PW })).body.publicKey;
  assert.equal((await c.post('/api/me/2fa/passkeys', { credential: k.create(ox) })).body.error.code, 'passkey_refused', 'challenge d’un autre compte');
  assert.equal((await c.post('/api/me/2fa/passkeys', { credential: { id: 'x', response: {} } })).body.error.code, 'passkey_refused');
  await addPasskey(c, k);
  const login = async (opts = {}, cred) => {
    const b = srv.client();
    const lo = (await b.post('/api/auth/passkey/options', {})).body.publicKey;
    return b.post('/api/auth/passkey/login', { credential: cred ? cred(lo) : k.get(lo, opts) });
  };
  assert.equal((await login()).status, 200);
  for (const opts of [{ origin: 'https://evil.example' }, { rpId: 'evil.example' }, { challenge: 'AAAA' }, { type: 'webauthn.create' }, { badSignature: true }, { count: 0 }]) {
    const r = await login(opts);
    assert.equal(r.status, 401, JSON.stringify(opts));
    assert.equal(r.body.error.code, 'bad_passkey');
  }
  // challenge réutilisé
  const b = srv.client();
  const lo = (await b.post('/api/auth/passkey/options', {})).body.publicKey;
  assert.equal((await b.post('/api/auth/passkey/login', { credential: k.get(lo) })).status, 200);
  assert.equal((await b.post('/api/auth/passkey/login', { credential: k.get(lo) })).status, 401);
  // clé d'un compte utilisée comme second facteur d'un autre compte
  await enableTotp(x);
  const sx = await passwordStep('xavier');
  assert.ok(!sx.r.body.mfa.methods.includes('passkey'));
  assert.equal((await sx.c.post('/api/auth/passkey/options', { token: sx.r.body.mfa.token })).status, 400, 'aucune clé sur ce compte');
  const ol = (await sx.c.post('/api/auth/passkey/options', {})).body.publicKey;
  const cross = await sx.c.post('/api/auth/login/2fa', { token: sx.r.body.mfa.token, credential: k.get(ol) });
  assert.equal(cross.body.error.code, 'bad_passkey');
  // compte bloqué
  db().prepare('UPDATE users SET disabled = 1 WHERE id = ?').run(c.user.id);
  const blocked = await login();
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.error.code, 'account_disabled');
  db().prepare('UPDATE users SET disabled = 0 WHERE id = ?').run(c.user.id);
});

test('clés d’accès indisponibles sans HTTPS ni nom de domaine (adresse IP, HTTP public)', async () => {
  const s2 = await startServer();
  try {
    const c = await s2.userClient('yann');
    for (const base of ['http://192.168.1.20:3000', 'http://grimoire.example', 'https://203.0.113.5']) {
      s2.ctx.config.baseUrl = base;
      assert.equal((await c.get('/api/me/2fa')).body.passkeysAvailable, false, base);
      assert.equal((await c.get('/api/auth/methods')).body.passkeys, false);
      assert.equal((await c.post('/api/me/2fa/passkeys/options', { password: PW })).body.error.code, 'passkeys_unavailable');
    }
    s2.ctx.config.baseUrl = 'https://grimoire.example';
    const o = (await c.post('/api/me/2fa/passkeys/options', { password: PW })).body.publicKey;
    assert.equal(o.rp.id, 'grimoire.example');
  } finally { await s2.close(); }
});

// ------------------------------------------------------------ lien de réinitialisation, /authorize, limites

test('lien de réinitialisation du mot de passe : le mot de passe change, la connexion demande encore le code', async () => {
  const c = await srv.userClient('zoe');
  const { secret } = await enableTotp(c);
  const link = createResetLink(srv.ctx, null, c.user.id, {});
  const token = new URL(link.url.replace('/#/', '/')).pathname.split('/').pop();
  const b = srv.client();
  const r = await b.post(`/api/reset/${token}`, { password: 'encore-un-mot-de-passe' });
  assert.equal(r.status, 200, r.text);
  assert.ok(r.body.mfa && !r.body.user);
  assert.ok(!b.cookie);
  const ok = await b.post('/api/auth/login/2fa', { token: r.body.mfa.token, code: code(secret, 1) });
  assert.equal(ok.status, 200);
  assert.equal((await b.get('/api/me/2fa')).body.enabled, true, 'toujours active');
});

test('/authorize du connecteur Claude : mot de passe, puis page du code, puis consentement ; compte obligé sans 2FA refusé', async () => {
  const c = await srv.userClient('alix');
  const { secret } = await enableTotp(c);
  const client = await registerClient(srv.base, { client_name: 'Claude' });
  const p = pkce();
  const b = browser(srv.base);
  let r = await b.go(authorizePath({ clientId: client.client_id, challenge: p.challenge }));
  assert.ok(r.text.includes('/#/login?authorize='), 'lien « clé d’accès » vers l’appli');
  r = await b.go('/authorize', { method: 'POST', form: { ...hiddenFields(r.text), action: 'login', username: 'alix', password: PW } });
  assert.equal(r.status, 200);
  assert.ok(r.text.includes('name="code"'), 'page du code');
  assert.ok(r.text.includes('autocomplete="one-time-code"'));
  assert.ok(!/<script/i.test(r.text));
  assert.ok(!b.jar.has('gdg_session'), 'pas de session avant le code');
  const fields = hiddenFields(r.text);
  assert.ok(fields.mfa_token);
  // code faux : la page revient avec l'erreur
  let x = await b.go('/authorize', { method: 'POST', form: { ...fields, action: 'mfa', code: '000000' } });
  assert.equal(x.status, 401);
  assert.ok(x.text.includes('name="code"'));
  assert.ok(x.text.includes('incorrect'));
  // jeton CSRF d'une autre étape refusé
  const forged = await b.go('/authorize', { method: 'POST', form: { ...fields, csrf: `${Date.now()}.AAAA`, action: 'mfa', code: code(secret, 1) } });
  assert.equal(forged.status, 403);
  x = await b.go('/authorize', { method: 'POST', form: { ...hiddenFields(x.text), action: 'mfa', code: code(secret, 1) } });
  assert.equal(x.status, 303, x.text);
  assert.ok(b.jar.has('gdg_session'));
  r = await b.go(x.location);
  assert.ok(r.text.includes('value="allow"'), 'consentement');
  const consent = await b.go('/authorize', { method: 'POST', form: { ...hiddenFields(r.text), action: 'allow' } });
  assert.equal(consent.status, 302);
  const t = await exchange(srv, { client, code: new URL(consent.location).searchParams.get('code'), verifier: p.verifier, redirectUri: client.redirect_uris[0] });
  assert.equal(t.status, 200);
  // étape expirée (code juste mais jeton inconnu) : retour à la page de connexion
  const b2 = browser(srv.base);
  const p2 = pkce();
  let y = await b2.go(authorizePath({ clientId: client.client_id, challenge: p2.challenge }));
  y = await b2.go('/authorize', { method: 'POST', form: { ...hiddenFields(y.text), action: 'login', username: 'alix', password: PW } });
  forgetStep(c.user.id);
  const f2 = hiddenFields(y.text);
  y = await b2.go('/authorize', { method: 'POST', form: { ...f2, mfa_token: 'x'.repeat(32), action: 'mfa', code: code(secret) } });
  assert.equal(y.status, 401);
  assert.ok(y.text.includes('name="password"'));
  // anglais
  const b3 = browser(srv.base);
  let z = await b3.go(authorizePath({ clientId: client.client_id, challenge: pkce().challenge, extra: { ui_lang: 'en' } }));
  z = await b3.go('/authorize', { method: 'POST', form: { ...hiddenFields(z.text), action: 'login', username: 'alix', password: PW } });
  assert.ok(/code/i.test(z.text) && !z.text.includes('Saisis'), 'page du code en anglais');
  // compte obligé sans double authentification : pas d'accès pour Claude (ni nouvelle autorisation, ni jeton déjà donné)
  const gm = await srv.userClient('bruno', { isAdmin: true });
  const { tokens } = await connectAs(srv, 'bruno', { client });
  const mcpPing = () => fetch(`${srv.base}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${tokens.access_token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }) });
  assert.notEqual((await mcpPing()).status, 403, 'avant l’obligation : le jeton sert');
  db().prepare("INSERT INTO auth_policy (key, value, updated_at) VALUES ('mfa.require.admins', '1', 'x') ON CONFLICT(key) DO UPDATE SET value = '1'").run();
  try {
    const refused = await mcpPing();
    assert.equal(refused.status, 403);
    assert.equal((await refused.json()).error, 'mfa_required');
    const bg = browser(srv.base);
    const pg = pkce();
    let g = await bg.go(authorizePath({ clientId: client.client_id, challenge: pg.challenge }));
    g = await bg.go('/authorize', { method: 'POST', form: { ...hiddenFields(g.text), action: 'login', username: 'bruno', password: PW } });
    assert.equal(g.status, 303);
    g = await bg.go(g.location);
    assert.equal(g.status, 403);
    assert.ok(g.text.includes('/#/double-auth'));
    assert.ok(!g.text.includes('value="allow"'));
  } finally { db().prepare("UPDATE auth_policy SET value = '0'").run(); }
  assert.ok(gm);
});

test('limites : codes devinés depuis plusieurs étapes ralentis par compte et par adresse ; options WebAuthn plafonnées', async () => {
  const s2 = await startServer();
  try {
    const c = await s2.userClient('dora');
    const s = await c.post('/api/me/2fa/totp/start', { password: PW });
    await c.post('/api/me/2fa/totp/confirm', { code: code(s.body.secret) });
    // 5 étapes × 1 essai faux : le couple (compte, adresse) attend ensuite (429)
    let last;
    for (let i = 0; i < 7; i++) {
      const b = s2.client();
      const st = await b.post('/api/auth/login', { username: 'dora', password: PW });
      last = await b.post('/api/auth/login/2fa', { token: st.body.mfa.token, code: '000000' });
      if (last.status === 429) break;
    }
    assert.equal(last.status, 429);
    assert.equal(last.body.error.code, 'rate_limited');
    // options WebAuthn (cérémonie gardée en mémoire) : 60 par minute
    const b = s2.client();
    const codes = [];
    for (let i = 0; i < 61; i++) codes.push((await b.post('/api/auth/passkey/options', {})).status);
    assert.deepEqual([codes[0], codes[59], codes[60]], [200, 200, 429]);
  } finally { await s2.close(); }
});

test('ligne de commande : 2fa-reset (journal « ligne de commande ») et 2fa-obligation', async () => {
  const c = await srv.userClient('elsa');
  await enableTotp(c);
  const env = { ...process.env, DATA_DIR: srv.dir, BASE_URL: srv.base, LOG_LEVEL: 'silent' };
  const cli = (args) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'admin.mjs'), ...args], { cwd: ROOT, env, encoding: 'utf8', timeout: 30_000 });
  let r = cli(['2fa-obligation', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).policy, { admins: false, gms: false });
  r = cli(['2fa-obligation', '--admins', 'oui']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /obligatoire pour les administrateurs/);
  assert.equal((await admin.get('/api/admin/mfa')).body.error?.code, 'mfa_required', 'relu à chaque requête');
  assert.equal(cli(['2fa-obligation', '--gms', 'peut-être']).status, 2);
  r = cli(['2fa-obligation', '--admins', 'non', '--json']);
  assert.deepEqual(JSON.parse(r.stdout).policy, { admins: false, gms: false });
  r = cli(['2fa-reset', 'elsa', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { ok: true, username: 'elsa', totp: 1, passkeys: 0, backupCodes: 10 });
  const log = db().prepare("SELECT * FROM admin_audit WHERE action = 'user_2fa_reset' AND target_user_id = ?").get(c.user.id);
  assert.equal(log.actor_id, null);
  assert.equal((await c.get('/api/me/2fa')).body.enabled, false);
  assert.equal(cli(['2fa-reset', 'personne']).status, 1);
});

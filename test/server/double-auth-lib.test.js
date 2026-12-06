// 2.7 (A4) : briques de la double authentification, sans serveur. TOTP (vecteurs de la RFC 6238, fenêtre, rejeu),
// base32, adresse otpauth:// ; WebAuthn (CBOR, données de l'authentificateur, COSE → JWK, enregistrement et connexion
// avec une vraie clé générée ici, refus : challenge, origine, site, présence, vérification, compteur, signature).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { base32Encode, base32Decode, hotp, totp, verifyTotp, normalizeCode, otpauthUri, stepOf } from '../../server/lib/totp.js';
import { cborDecode, cborDecodeAll, parseAuthData, coseToJwk, verifyRegistration, verifyAssertion, decodeResponse, challengeOf, WebAuthnError } from '../../server/lib/webauthn.js';
import { cbor, fakeAuthenticator } from './webauthn-fake.js';

test('TOTP : vecteurs de la RFC 6238 (SHA-1, SHA-256, SHA-512, 8 chiffres)', () => {
  const k1 = Buffer.from('12345678901234567890');
  const k256 = Buffer.from('12345678901234567890123456789012');
  const k512 = Buffer.from('1234567890123456789012345678901234567890123456789012345678901234');
  const rows = [
    [59, '94287082', '46119246', '90693936'],
    [1111111109, '07081804', '68084774', '25091201'],
    [1111111111, '14050471', '67062674', '99943326'],
    [1234567890, '89005924', '91819424', '93441116'],
    [2000000000, '69279037', '90698825', '38618901'],
    [20000000000, '65353130', '77737706', '47863826'],
  ];
  for (const [t, a, b, c] of rows) {
    assert.equal(totp(k1, { time: t * 1000, digits: 8 }), a, `SHA-1 ${t}`);
    assert.equal(totp(k256, { time: t * 1000, digits: 8, algorithm: 'sha256' }), b, `SHA-256 ${t}`);
    assert.equal(totp(k512, { time: t * 1000, digits: 8, algorithm: 'sha512' }), c, `SHA-512 ${t}`);
  }
  // RFC 4226, annexe D : HOTP à 6 chiffres
  assert.deepEqual([0, 1, 2, 9].map((c) => hotp(k1, c)), ['755224', '287082', '359152', '520489']);
});

test('TOTP : fenêtre de ±1 pas, code rejoué refusé, forme du code', () => {
  const key = Buffer.from('12345678901234567890');
  const t = 1111111111 * 1000;
  const s = stepOf(t);
  const code = totp(key, { time: t });
  assert.equal(verifyTotp(key, code, { time: t }), s);
  assert.equal(verifyTotp(key, code, { time: t + 30_000 }), s, 'un pas plus tard : accepté');
  assert.equal(verifyTotp(key, code, { time: t - 30_000 }), s, 'un pas plus tôt : accepté');
  assert.equal(verifyTotp(key, code, { time: t + 61_000 }), null, 'deux pas plus tard : refusé');
  assert.equal(verifyTotp(key, code, { time: t, lastStep: s }), null, 'pas déjà utilisé : refusé (rejeu)');
  assert.equal(verifyTotp(key, totp(key, { time: t + 30_000 }), { time: t, lastStep: s }), s + 1, 'le pas suivant reste utilisable');
  assert.equal(verifyTotp(key, `${code.slice(0, 3)} ${code.slice(3)}`, { time: t }), s, 'espace toléré');
  assert.equal(normalizeCode('12a456'), null); assert.equal(normalizeCode('12345'), null); assert.equal(normalizeCode('123-456'), '123456');
  assert.equal(verifyTotp(key, '000000', { time: t }) === null || totp(key, { time: t }) === '000000', true);
});

test('base32 (RFC 4648) et adresse otpauth://', () => {
  assert.equal(base32Encode(Buffer.from('foobar')), 'MZXW6YTBOI');
  assert.equal(base32Encode(Buffer.from('f')), 'MY');
  assert.equal(base32Decode('mzxw 6ytb-oi======').toString(), 'foobar');
  assert.equal(base32Decode('MZ1W'), null, 'caractère invalide');
  const k = Buffer.from('12345678901234567890');
  assert.equal(base32Decode(base32Encode(k)).toString(), k.toString());
  const uri = otpauthUri({ secret: k, account: 'julien', issuer: 'Grimoire de la Guilde' });
  assert.equal(uri, `otpauth://totp/Grimoire%20de%20la%20Guilde:julien?secret=${base32Encode(k)}&issuer=Grimoire%20de%20la%20Guilde&algorithm=SHA1&digits=6&period=30`);
});

test('CBOR : entiers, négatifs, octets, texte, tableaux, dictionnaires ; refus des formes absentes de WebAuthn', () => {
  const v = cborDecodeAll(cbor(new Map([[1, 2], [3, -7], [-2, Buffer.from([1, 2, 3])], ['fmt', 'none'], ['a', [1, 'x', true, null]]])));
  assert.equal(v.get(1), 2); assert.equal(v.get(3), -7); assert.deepEqual([...v.get(-2)], [1, 2, 3]); assert.equal(v.get('fmt'), 'none');
  assert.deepEqual(v.get('a'), [1, 'x', true, null]);
  assert.equal(cborDecode(Buffer.from([0x19, 0x01, 0x00])).value, 256);
  assert.equal(cborDecode(Buffer.from([0x38, 0x63])).value, -100);
  assert.equal(cborDecode(Buffer.from([0xf9, 0x3c, 0x00])).value, 1, 'demi-flottant');
  assert.throws(() => cborDecode(Buffer.from([0x5f])), (e) => e instanceof WebAuthnError && e.code === 'cbor_indefinite');
  assert.throws(() => cborDecode(Buffer.from([0x42, 0x01])), (e) => e.code === 'cbor_truncated');
  assert.throws(() => cborDecode(Buffer.from([0xc2, 0x40])), (e) => e.code === 'cbor_tag');
  assert.throws(() => cborDecodeAll(Buffer.from([0x01, 0x02])), (e) => e.code === 'cbor_trailing');
  let deep = Buffer.from([0x01]); for (let i = 0; i < 20; i++) deep = Buffer.concat([Buffer.from([0x81]), deep]);
  assert.throws(() => cborDecode(deep), (e) => e.code === 'cbor_depth');
});

const RP = 'grimoire.example';
const ORIGIN = 'https://grimoire.example';
const opts = (challenge) => ({ challenge, user: { id: Buffer.from('u_julien0000').toString('base64url') } });
const reg = (a, challenge, o = {}) => {
  const r = decodeResponse(a.create(opts(challenge), o), ['clientDataJSON', 'attestationObject']);
  return verifyRegistration(r, { challenge, origins: [ORIGIN], rpId: RP });
};
const login = (a, cred, challenge, o = {}, uvNeeded = true) => {
  const r = decodeResponse(a.get({ challenge }, o), ['clientDataJSON', 'authenticatorData', 'signature', 'userHandle']);
  return verifyAssertion(r, cred, { challenge, origins: [ORIGIN], rpId: RP, requireUV: uvNeeded });
};
const code = (fn) => { try { fn(); } catch (e) { return e.code; } return 'ok'; };

test('WebAuthn : clés P-256, RSA et Ed25519 : enregistrement puis connexion, compteur qui avance', () => {
  for (const kind of ['es256', 'rs256', 'eddsa']) {
    const a = fakeAuthenticator({ kind, rpId: RP, origin: ORIGIN });
    const cred = reg(a, 'Y2hhbGxlbmdlLXVu');
    assert.equal(cred.credentialId, a.id, kind);
    assert.equal(cred.alg, { es256: -7, rs256: -257, eddsa: -8 }[kind]);
    assert.equal(cred.fmt, 'none'); assert.equal(cred.signCount, 0); assert.equal(cred.uv, true); assert.equal(cred.backupEligible, true);
    const r1 = login(a, cred, 'Y2hhbGxlbmdlLWRldXg');
    assert.equal(r1.signCount, 1, kind);
    const r2 = login(a, { ...cred, signCount: r1.signCount }, 'Y2hhbGxlbmdlLXRyb2lz');
    assert.equal(r2.signCount, 2);
  }
  // authentificateur sans compteur (toujours 0, cas des clés d'accès synchronisées) : accepté
  const z = fakeAuthenticator({ rpId: RP, origin: ORIGIN });
  const cz = reg(z, 'eg');
  assert.equal(login(z, cz, 'eh', { count: 0 }).signCount, 0);
  assert.equal(login(z, cz, 'ei', { count: 0 }).signCount, 0);
});

test('WebAuthn : refus (challenge, origine, type, site, présence, vérification, compteur qui recule, signature, autre clé)', () => {
  const a = fakeAuthenticator({ rpId: RP, origin: ORIGIN });
  assert.equal(code(() => verifyRegistration(decodeResponse(a.create(opts('Ym9u')), ['clientDataJSON', 'attestationObject']), { challenge: 'YXV0cmU', origins: [ORIGIN], rpId: RP })), 'bad_challenge');
  assert.equal(code(() => reg(a, 'Ym9u', { origin: 'https://evil.example' })), 'bad_origin');
  assert.equal(code(() => reg(a, 'Ym9u', { type: 'webauthn.get' })), 'bad_type');
  assert.equal(code(() => reg(a, 'Ym9u', { rpId: 'evil.example' })), 'bad_rp');
  const cred = reg(a, 'Ym9u');
  assert.equal(code(() => login(a, cred, 'Y2g', { challenge: 'YXV0cmU' })), 'bad_challenge');
  assert.equal(code(() => login(a, cred, 'Y2g', { origin: 'http://grimoire.example' })), 'bad_origin');
  assert.equal(code(() => login(a, cred, 'Y2g', { rpId: 'evil.example' })), 'bad_rp');
  assert.equal(code(() => login(a, cred, 'Y2g', { badSignature: true })), 'bad_signature');
  const used = login(a, cred, 'Y2g');
  assert.equal(code(() => login(a, { ...cred, signCount: used.signCount }, 'Y2h', { count: used.signCount })), 'counter', 'même compteur : clé clonée probable');
  assert.equal(code(() => login(a, { ...cred, signCount: 10 }, 'Y2i', { count: 3 })), 'counter', 'compteur qui recule');
  // une autre clé (même identifiant prétendu, autre clé privée) : signature invalide
  const b = fakeAuthenticator({ rpId: RP, origin: ORIGIN });
  assert.equal(code(() => login(b, cred, 'Y2j')), 'bad_signature');
  // présence et vérification de l'utilisateur
  a.state.uv = false;
  assert.equal(code(() => login(a, { ...cred, signCount: 99 }, 'Y2k', { count: 100 })), 'no_verification');
  assert.equal(login(a, { ...cred, signCount: 99 }, 'Y2l', { count: 100 }, false).signCount, 100, 'sans UV exigée : accepté');
  a.state.uv = true; a.state.up = false;
  assert.equal(code(() => login(a, { ...cred, signCount: 200 }, 'Y2m', { count: 201 })), 'no_presence');
  assert.equal(code(() => reg(a, 'Ym9v')), 'no_presence');
});

test('WebAuthn : données de l’authentificateur et clés COSE refusées', () => {
  assert.throws(() => parseAuthData(Buffer.alloc(36)), (e) => e.code === 'authdata_short');
  const bad = new Map([[1, 2], [3, -7], [-1, 2], [-2, Buffer.alloc(32)], [-3, Buffer.alloc(32)]]);
  assert.throws(() => coseToJwk(bad), (e) => e.code === 'cose_curve', 'P-384 refusée');
  assert.throws(() => coseToJwk(new Map([[1, 2], [3, -35]])), (e) => e.code === 'cose_alg', 'ES384 refusé');
  assert.throws(() => coseToJwk(new Map([[1, 3], [3, -257], [-1, Buffer.alloc(64)], [-2, Buffer.from([1, 0, 1])]])), (e) => e.code === 'cose_bad', 'RSA trop court');
  assert.throws(() => decodeResponse({ id: 'x', response: { clientDataJSON: 'pas du base64url !' } }, ['clientDataJSON']), (e) => e.code === 'bad_encoding');
  assert.throws(() => decodeResponse(null, ['clientDataJSON']), (e) => e.code === 'bad_response');
  assert.equal(challengeOf(Buffer.from('{"challenge":"abc"}')), 'abc');
  assert.equal(challengeOf(Buffer.from('n’importe quoi')), null);
});

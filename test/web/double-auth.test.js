// Double authentification et clés d'accès (2.7, A4), côté client et sans navigateur : conversions WebAuthn (base64url ↔
// octets, aller-retour vérifié par le serveur), forme d'un code, secret groupé, fichier des codes de secours, retour
// vers /authorize (jamais une autre adresse), clés d'accès selon l'adresse ouverte, textes à parité.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bufToB64u, b64uToBuf, creationOptions, requestOptions, credentialJson, passkeysUsable, codeKind, groupSecret, backupText, authorizeTarget, factorState } from '../../web/src/views/_double-auth-logic.js';
import { fakeAuthenticator } from '../server/webauthn-fake.js';
import { decodeResponse, verifyRegistration, verifyAssertion } from '../../server/lib/webauthn.js';
import parts from '../../web/src/i18n/parts/double-auth.js';

test('base64url ↔ octets', () => {
  const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
  const s = bufToB64u(bytes);
  assert.equal(s, Buffer.from(bytes).toString('base64url'));
  assert.deepEqual([...new Uint8Array(b64uToBuf(s))], [...bytes]);
  assert.equal(bufToB64u(bytes.buffer), s, 'ArrayBuffer accepté');
  assert.equal(bufToB64u(new Uint8Array(0)), '');
  assert.deepEqual([...new Uint8Array(b64uToBuf('-_8'))], [0xfb, 0xff]);
});

test('options du serveur → objets du navigateur (challenge, compte, clés exclues ou permises)', () => {
  const c = creationOptions({ publicKey: { challenge: 'AAEC', rp: { id: 'localhost', name: 'G' }, user: { id: 'dV8x', name: 'lea', displayName: 'Léa' }, excludeCredentials: [{ type: 'public-key', id: 'qrs', transports: ['internal'] }], attestation: 'none' } });
  assert.ok(c.challenge instanceof ArrayBuffer);
  assert.deepEqual([...new Uint8Array(c.challenge)], [0, 1, 2]);
  assert.equal(Buffer.from(c.user.id).toString(), 'u_1');
  assert.equal(c.user.name, 'lea');
  assert.ok(c.excludeCredentials[0].id instanceof ArrayBuffer);
  assert.deepEqual(c.excludeCredentials[0].transports, ['internal']);
  assert.equal(c.attestation, 'none');
  const r = requestOptions({ publicKey: { challenge: 'AAEC', rpId: 'localhost', allowCredentials: [] } });
  assert.deepEqual(r.allowCredentials, []);
  assert.equal(r.rpId, 'localhost');
});

/** Réponse du navigateur simulée : les champs du faux authentificateur repassés en octets, comme PublicKeyCredential. */
const asBrowser = (json, transports) => ({
  id: json.id, rawId: b64uToBuf(json.rawId), type: 'public-key',
  response: { ...Object.fromEntries(Object.entries(json.response).filter(([k]) => k !== 'transports').map(([k, v]) => [k, v == null ? null : b64uToBuf(v)])), ...(transports ? { getTransports: () => transports } : {}) },
});

test('aller-retour : la réponse convertie par le client est acceptée par la vérification du serveur', () => {
  const rpId = 'grimoire.example', origin = 'https://grimoire.example';
  const a = fakeAuthenticator({ rpId, origin });
  const challenge = bufToB64u(new Uint8Array(32).fill(7));
  const created = credentialJson(asBrowser(a.create({ challenge, user: { id: bufToB64u(Buffer.from('u_lea')) } }), ['internal', 'hybrid']));
  assert.deepEqual(created.response.transports, ['internal', 'hybrid']);
  assert.equal(created.rawId, a.id);
  const cred = verifyRegistration(decodeResponse(created, ['clientDataJSON', 'attestationObject']), { challenge, origins: [origin], rpId });
  assert.equal(cred.credentialId, a.id);
  const ch2 = bufToB64u(new Uint8Array(32).fill(9));
  const got = credentialJson(asBrowser(a.get({ challenge: ch2 })));
  assert.equal(Buffer.from(got.response.userHandle, 'base64url').toString(), 'u_lea');
  const v = verifyAssertion(decodeResponse(got, ['clientDataJSON', 'authenticatorData', 'signature', 'userHandle']), cred, { challenge: ch2, origins: [origin], rpId });
  assert.equal(v.signCount, 1);
});

test('clés d’accès selon l’adresse ouverte (localhost ≠ 127.0.0.1, sous-domaine accepté)', () => {
  assert.equal(passkeysUsable('localhost', 'localhost', true), true);
  assert.equal(passkeysUsable('localhost', '127.0.0.1', true), false);
  assert.equal(passkeysUsable('grimoire.example', 'grimoire.example', true), true);
  assert.equal(passkeysUsable('grimoire.example', 'jeu.grimoire.example', true), true);
  assert.equal(passkeysUsable('grimoire.example', 'evilgrimoire.example', true), false);
  assert.equal(passkeysUsable('grimoire.example', 'grimoire.example', false), false, 'navigateur sans l’API');
  assert.equal(passkeysUsable(null, 'localhost', true), false, 'serveur sans HTTPS ni domaine');
});

test('forme d’un code, secret groupé, état d’un compte', () => {
  assert.equal(codeKind('123456'), 'totp');
  assert.equal(codeKind(' 123 456 '), 'totp');
  assert.equal(codeKind('abcde-23456'), 'backup');
  assert.equal(codeKind('ABCDE23456'), 'backup');
  assert.equal(codeKind('12345'), null);
  assert.equal(codeKind(''), null);
  assert.equal(groupSecret('ABCDEFGHIJKLMNOP'), 'ABCD EFGH IJKL MNOP');
  assert.equal(groupSecret('ABCDEF'), 'ABCD EF');
  assert.equal(factorState({ totp: { enabled: true }, passkeys: [{}] }), 'both');
  assert.equal(factorState({ totp: { enabled: false }, passkeys: [] }), 'off');
  assert.equal(factorState({ totp: true, passkeys: 0 }), 'app', 'forme du panneau d’administration');
  assert.equal(factorState({ totp: false, passkeys: 2 }), 'keys');
});

test('fichier des codes de secours : titre, compte, date, codes numérotés, note', () => {
  const s = backupText(['aaaaa-bbbbb', 'ccccc-ddddd'], { title: 'Codes', account: 'Léa (@lea)', date: '6 déc. 2026', note: 'Une fois chacun.' });
  assert.equal(s, 'Codes\nLéa (@lea)\n6 déc. 2026\n\n 1. aaaaa-bbbbb\n 2. ccccc-ddddd\n\nUne fois chacun.\n');
});

test('retour vers /authorize : paramètres connus seulement, jamais une autre adresse', () => {
  const q = new URLSearchParams({ response_type: 'code', client_id: 'abc', redirect_uri: 'https://claude.ai/api/mcp/auth_callback', state: 's', code_challenge: 'x', code_challenge_method: 'S256', scope: 'grimoire', evil: 'https://evil.example' }).toString();
  const t = authorizeTarget(q);
  assert.ok(t.startsWith('/authorize?'));
  const back = new URLSearchParams(t.slice('/authorize?'.length));
  assert.equal(back.get('client_id'), 'abc');
  assert.equal(back.get('redirect_uri'), 'https://claude.ai/api/mcp/auth_callback');
  assert.equal(back.get('evil'), null);
  assert.equal(authorizeTarget('redirect_uri=https://evil.example'), null, 'sans client_id : rien');
  assert.equal(authorizeTarget(''), null);
  assert.equal(authorizeTarget(null), null);
  assert.equal(authorizeTarget('x'.repeat(5000)), null);
  assert.equal(authorizeTarget('//evil.example?client_id=a'), null, 'une adresse déguisée n’est pas une demande');
  assert.equal(authorizeTarget('client_id=a&redirect_uri=//evil.example'), '/authorize?client_id=a&redirect_uri=%2F%2Fevil.example', 'le chemin reste /authorize (le serveur valide l’adresse de retour)');
});

test('textes : mêmes clés en français et en anglais, anglais sans mot français', () => {
  assert.deepEqual(Object.keys(parts.fr).sort(), Object.keys(parts.en).sort());
  const FR = /[éèêàùçôîœ]|\b(le|la|les|des|une|pour|avec|clé|appli|code de secours)\b/i;
  for (const [k, v] of Object.entries(parts.en)) assert.ok(!FR.test(typeof v === 'object' ? Object.values(v).join(' ') : v), `${k} : ${JSON.stringify(v)}`);
  for (const k of ['mfa.step.title', 'mfa.totp.start', 'mfa.pk.add', 'mfa.adm.reset', 'outils.s.connexion', 'adm.log.user_2fa_reset']) assert.ok(parts.fr[k] && parts.en[k], k);
});

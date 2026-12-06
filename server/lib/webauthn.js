// Clés d'accès (WebAuthn niveau 2) vérifiées sans bibliothèque (2.7, A4) : décodeur CBOR minimal, données de
// l'authentificateur, clé publique COSE → JWK (ES256 / P-256, RS256, EdDSA / Ed25519), vérification de clientDataJSON
// (type, challenge, origine), du hachage de l'identifiant du site (rpIdHash), des drapeaux UP/UV, du compteur de
// signature et de la signature. Attestation : « none » demandée ; quel que soit le format reçu, la chaîne
// d'attestation n'est PAS vérifiée (on ne restreint pas les modèles d'authentificateur), seulement la clé et la signature.
import crypto from 'node:crypto';

export const ALGS = { ES256: -7, RS256: -257, EdDSA: -8 };
export const SUPPORTED_ALGS = [ALGS.ES256, ALGS.EdDSA, ALGS.RS256];
const FLAG = { UP: 0x01, UV: 0x04, BE: 0x08, BS: 0x10, AT: 0x40, ED: 0x80 };

export class WebAuthnError extends Error {
  constructor(code, message) { super(message || code); this.code = code; }
}
const fail = (code) => { throw new WebAuthnError(code); };

export const b64u = (buf) => Buffer.from(buf).toString('base64url');
export const fromB64u = (s) => {
  if (typeof s !== 'string' || !/^[A-Za-z0-9_-]*={0,2}$/.test(s)) fail('bad_encoding');
  return Buffer.from(s, 'base64url');
};
export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest();

// ------------------------------------------------------------ CBOR (RFC 8949), sous-ensemble utile à WebAuthn

/**
 * Décode UN élément CBOR à partir de `offset`. Renvoie { value, offset } (fin de l'élément). Types : entiers (0, 1),
 * octets (2), texte (3), tableaux (4), dictionnaires (5 : Map, clés entières ou texte), simples false/true/null/undefined
 * et flottants (7). Pas de longueur indéfinie ni d'étiquette (absentes de WebAuthn) ; profondeur et tailles bornées.
 */
export function cborDecode(input, offset = 0, depth = 0) {
  const buf = Buffer.from(input);
  if (depth > 16) fail('cbor_depth');
  const need = (n) => { if (offset + n > buf.length) fail('cbor_truncated'); };
  need(1);
  const ib = buf[offset++];
  const major = ib >> 5, info = ib & 31;
  let len;
  if (info < 24) len = info;
  else if (info === 24) { need(1); len = buf[offset]; offset += 1; }
  else if (info === 25) { need(2); len = buf.readUInt16BE(offset); offset += 2; }
  else if (info === 26) { need(4); len = buf.readUInt32BE(offset); offset += 4; }
  else if (info === 27) {
    need(8);
    const big = buf.readBigUInt64BE(offset); offset += 8;
    if (major === 7) { len = big; } else if (big > BigInt(Number.MAX_SAFE_INTEGER)) fail('cbor_int'); else len = Number(big);
  } else fail('cbor_indefinite');
  switch (major) {
    case 0: return { value: len, offset };
    case 1: return { value: -1 - len, offset };
    case 2: need(len); return { value: buf.subarray(offset, offset + len), offset: offset + len };
    case 3: need(len); return { value: buf.subarray(offset, offset + len).toString('utf8'), offset: offset + len };
    case 4: {
      if (len > 1000) fail('cbor_size');
      const arr = [];
      for (let i = 0; i < len; i++) { const r = cborDecode(buf, offset, depth + 1); arr.push(r.value); offset = r.offset; }
      return { value: arr, offset };
    }
    case 5: {
      if (len > 1000) fail('cbor_size');
      const map = new Map();
      for (let i = 0; i < len; i++) {
        const k = cborDecode(buf, offset, depth + 1);
        if (typeof k.value !== 'number' && typeof k.value !== 'string') fail('cbor_key');
        const v = cborDecode(buf, k.offset, depth + 1);
        map.set(k.value, v.value); offset = v.offset;
      }
      return { value: map, offset };
    }
    case 7: {
      if (info === 20) return { value: false, offset };
      if (info === 21) return { value: true, offset };
      if (info === 22) return { value: null, offset };
      if (info === 23) return { value: undefined, offset };
      if (info === 25) return { value: halfFloat(len), offset };
      if (info === 26) { const b = Buffer.alloc(4); b.writeUInt32BE(len); return { value: b.readFloatBE(0), offset }; }
      if (info === 27) { const b = Buffer.alloc(8); b.writeBigUInt64BE(len); return { value: b.readDoubleBE(0), offset }; }
      return fail('cbor_simple');
    }
    default: return fail('cbor_tag');
  }
}
function halfFloat(h) {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 0x1f, f = h & 0x3ff;
  if (e === 0) return s * 2 ** -14 * (f / 1024);
  if (e === 31) return f ? NaN : s * Infinity;
  return s * 2 ** (e - 15) * (1 + f / 1024);
}
/** Un seul élément CBOR qui occupe tout le tampon. */
export function cborDecodeAll(input) {
  const r = cborDecode(input, 0);
  if (r.offset !== Buffer.from(input).length) fail('cbor_trailing');
  return r.value;
}

// ------------------------------------------------------------ données de l'authentificateur

/** authenticatorData → { rpIdHash, flags, up, uv, be, bs, signCount, aaguid?, credentialId?, cose? } */
export function parseAuthData(input) {
  const buf = Buffer.from(input);
  if (buf.length < 37) fail('authdata_short');
  const flags = buf[32];
  const out = {
    rpIdHash: buf.subarray(0, 32), flags, signCount: buf.readUInt32BE(33),
    up: !!(flags & FLAG.UP), uv: !!(flags & FLAG.UV), be: !!(flags & FLAG.BE), bs: !!(flags & FLAG.BS), at: !!(flags & FLAG.AT), ed: !!(flags & FLAG.ED),
  };
  let off = 37;
  if (out.at) {
    if (buf.length < off + 18) fail('authdata_short');
    out.aaguid = buf.subarray(off, off + 16); off += 16;
    const n = buf.readUInt16BE(off); off += 2;
    if (n < 1 || n > 1023 || buf.length < off + n) fail('authdata_credid');
    out.credentialId = buf.subarray(off, off + n); off += n;
    const k = cborDecode(buf, off);
    if (!(k.value instanceof Map)) fail('authdata_key');
    out.cose = k.value; off = k.offset;
  }
  if (out.ed) { const x = cborDecode(buf, off); out.extensions = x.value; off = x.offset; }
  if (off !== buf.length) fail('authdata_trailing');
  return out;
}

// ------------------------------------------------------------ clé publique COSE (RFC 9053) → JWK → KeyObject

/** Dictionnaire COSE → { alg, jwk }. Refuse ce qui n'est pas ES256 (P-256), RS256 ou EdDSA (Ed25519). */
export function coseToJwk(cose) {
  if (!(cose instanceof Map)) fail('cose_bad');
  const kty = cose.get(1), alg = cose.get(3);
  const bytes = (k) => { const v = cose.get(k); if (!Buffer.isBuffer(v) && !(v instanceof Uint8Array)) fail('cose_bad'); return Buffer.from(v); };
  if (kty === 2 && alg === ALGS.ES256) {
    if (cose.get(-1) !== 1) fail('cose_curve');
    const x = bytes(-2), y = bytes(-3);
    if (x.length !== 32 || y.length !== 32) fail('cose_bad');
    return { alg, jwk: { kty: 'EC', crv: 'P-256', x: b64u(x), y: b64u(y) } };
  }
  if (kty === 3 && alg === ALGS.RS256) {
    const n = bytes(-1), e = bytes(-2);
    if (n.length < 256 || n.length > 1024 || e.length < 1 || e.length > 8) fail('cose_bad');
    return { alg, jwk: { kty: 'RSA', n: b64u(n), e: b64u(e) } };
  }
  if (kty === 1 && alg === ALGS.EdDSA) {
    if (cose.get(-1) !== 6) fail('cose_curve');
    const x = bytes(-2);
    if (x.length !== 32) fail('cose_bad');
    return { alg, jwk: { kty: 'OKP', crv: 'Ed25519', x: b64u(x) } };
  }
  return fail('cose_alg');
}
/** JWK → clé publique (SPKI DER en base64url, forme gardée en base). */
export function jwkToSpki(jwk) {
  try { return b64u(crypto.createPublicKey({ key: jwk, format: 'jwk' }).export({ type: 'spki', format: 'der' })); } catch { return fail('cose_bad'); }
}
const keyOf = (spki) => crypto.createPublicKey({ key: fromB64u(spki), format: 'der', type: 'spki' });

/** Vérifie une signature WebAuthn (ES256 : DER ; RS256 : PKCS#1 v1.5 ; EdDSA : brute). */
export function verifySignature(alg, spki, data, signature) {
  try {
    const key = keyOf(spki);
    if (alg === ALGS.ES256) return crypto.verify('sha256', data, { key, dsaEncoding: 'der' }, signature);
    if (alg === ALGS.RS256) return crypto.verify('sha256', data, key, signature);
    if (alg === ALGS.EdDSA) return crypto.verify(null, data, key, signature);
  } catch { /* clé ou signature illisible */ }
  return false;
}

// ------------------------------------------------------------ cérémonies

/** clientDataJSON → objet vérifié (type attendu, challenge, origine parmi celles du serveur, pas d'appel croisé). */
export function checkClientData(clientDataJSON, { type, challenge, origins }) {
  let cd;
  try { cd = JSON.parse(Buffer.from(clientDataJSON).toString('utf8')); } catch { return fail('client_data'); }
  if (!cd || typeof cd !== 'object') fail('client_data');
  if (cd.type !== type) fail('bad_type');
  const got = Buffer.from(String(cd.challenge || '')), want = Buffer.from(String(challenge || ''));
  if (!want.length || got.length !== want.length || !crypto.timingSafeEqual(got, want)) fail('bad_challenge');
  if (!origins.includes(cd.origin)) fail('bad_origin');
  if (cd.crossOrigin === true) fail('cross_origin');
  return cd;
}
/** Challenge contenu dans un clientDataJSON (pour retrouver la cérémonie en cours), sans rien vérifier d'autre. */
export function challengeOf(clientDataJSON) {
  try { const c = JSON.parse(Buffer.from(clientDataJSON).toString('utf8'))?.challenge; return typeof c === 'string' && c.length <= 200 ? c : null; } catch { return null; }
}

/**
 * Enregistrement d'une clé : vérifie la réponse de navigator.credentials.create(). r : { clientDataJSON,
 * attestationObject } (octets). Renvoie la clé à garder : { credentialId, publicKey (SPKI), alg, signCount, aaguid,
 * backupEligible, backedUp, uv, fmt }.
 */
export function verifyRegistration(r, { challenge, origins, rpId, requireUV = true }) {
  checkClientData(r.clientDataJSON, { type: 'webauthn.create', challenge, origins });
  const att = cborDecodeAll(r.attestationObject);
  if (!(att instanceof Map) || typeof att.get('fmt') !== 'string' || !Buffer.isBuffer(att.get('authData'))) fail('attestation');
  const ad = parseAuthData(att.get('authData'));
  if (!crypto.timingSafeEqual(ad.rpIdHash, sha256(Buffer.from(rpId)))) fail('bad_rp');
  if (!ad.up) fail('no_presence');
  if (requireUV && !ad.uv) fail('no_verification');
  if (!ad.at || !ad.credentialId) fail('no_credential');
  const { alg, jwk } = coseToJwk(ad.cose);
  return {
    credentialId: b64u(ad.credentialId), publicKey: jwkToSpki(jwk), alg, signCount: ad.signCount,
    aaguid: ad.aaguid.toString('hex'), backupEligible: ad.be, backedUp: ad.bs, uv: ad.uv, fmt: att.get('fmt'),
  };
}

/**
 * Connexion : vérifie la réponse de navigator.credentials.get() pour la clé `cred` ({ publicKey, alg, signCount }).
 * r : { clientDataJSON, authenticatorData, signature } (octets). Compteur : s'il est utilisé (l'un des deux non nul),
 * il doit augmenter ; sinon (clé clonée probable) refus. Renvoie { signCount, uv, backedUp }.
 */
export function verifyAssertion(r, cred, { challenge, origins, rpId, requireUV = true }) {
  checkClientData(r.clientDataJSON, { type: 'webauthn.get', challenge, origins });
  const ad = parseAuthData(r.authenticatorData);
  if (!crypto.timingSafeEqual(ad.rpIdHash, sha256(Buffer.from(rpId)))) fail('bad_rp');
  if (!ad.up) fail('no_presence');
  if (requireUV && !ad.uv) fail('no_verification');
  const data = Buffer.concat([Buffer.from(r.authenticatorData), sha256(Buffer.from(r.clientDataJSON))]);
  if (!verifySignature(cred.alg, cred.publicKey, data, Buffer.from(r.signature))) fail('bad_signature');
  const before = Number(cred.signCount) || 0;
  if ((ad.signCount !== 0 || before !== 0) && ad.signCount <= before) fail('counter');
  return { signCount: ad.signCount, uv: ad.uv, backedUp: ad.bs };
}

/** Réponse JSON du navigateur (champs en base64url) → octets, avec des tailles bornées. */
export function decodeResponse(credential, fields) {
  const resp = credential?.response;
  if (!credential || typeof credential !== 'object' || !resp || typeof resp !== 'object') fail('bad_response');
  if (typeof credential.id !== 'string' || credential.id.length > 1400) fail('bad_response');
  const out = { id: credential.id };
  for (const f of fields) {
    const v = resp[f];
    if (v == null) { out[f] = null; continue; }
    if (typeof v !== 'string' || v.length > 16384) fail('bad_response');
    out[f] = fromB64u(v);
  }
  return out;
}

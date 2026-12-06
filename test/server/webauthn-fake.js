// Faux authentificateur WebAuthn pour les tests (2.7, A4) : une vraie paire de clés (P-256, RSA ou Ed25519) fabrique
// attestationObject, authenticatorData, clientDataJSON et signature comme le ferait un téléphone ou une clé de sécurité,
// avec un petit encodeur CBOR. Sortie au format JSON du navigateur (champs en base64url), comme l'envoie le client.
import crypto from 'node:crypto';

const b64u = (b) => Buffer.from(b).toString('base64url');

/** Encodeur CBOR minimal : entiers, octets, texte, tableaux, Map (clés dans l'ordre d'insertion), objets simples. */
export function cbor(v) {
  const head = (major, n) => {
    if (n < 24) return Buffer.from([(major << 5) | n]);
    if (n < 256) return Buffer.from([(major << 5) | 24, n]);
    if (n < 65536) { const b = Buffer.alloc(3); b[0] = (major << 5) | 25; b.writeUInt16BE(n, 1); return b; }
    const b = Buffer.alloc(5); b[0] = (major << 5) | 26; b.writeUInt32BE(n, 1); return b;
  };
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return Buffer.concat([head(2, v.length), Buffer.from(v)]);
  if (typeof v === 'string') { const s = Buffer.from(v, 'utf8'); return Buffer.concat([head(3, s.length), s]); }
  if (Array.isArray(v)) return Buffer.concat([head(4, v.length), ...v.map(cbor)]);
  if (v === true) return Buffer.from([0xf5]);
  if (v === false) return Buffer.from([0xf4]);
  if (v === null) return Buffer.from([0xf6]);
  const entries = v instanceof Map ? [...v.entries()] : Object.entries(v);
  return Buffer.concat([head(5, entries.length), ...entries.flatMap(([k, x]) => [cbor(k), cbor(x)])]);
}

/**
 * Authentificateur : kind 'es256' (défaut), 'rs256' ou 'eddsa'. rpId et origin : ceux du serveur testé.
 * userHandle : identifiant de compte gardé avec la clé (clé résidente).
 */
export function fakeAuthenticator({ kind = 'es256', rpId, origin, counter = 0, uv = true, up = true } = {}) {
  const pair = kind === 'rs256' ? crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
    : kind === 'eddsa' ? crypto.generateKeyPairSync('ed25519') : crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = pair.publicKey.export({ format: 'jwk' });
  const cose = new Map();
  if (kind === 'rs256') { cose.set(1, 3); cose.set(3, -257); cose.set(-1, Buffer.from(jwk.n, 'base64url')); cose.set(-2, Buffer.from(jwk.e, 'base64url')); }
  else if (kind === 'eddsa') { cose.set(1, 1); cose.set(3, -8); cose.set(-1, 6); cose.set(-2, Buffer.from(jwk.x, 'base64url')); }
  else { cose.set(1, 2); cose.set(3, -7); cose.set(-1, 1); cose.set(-2, Buffer.from(jwk.x, 'base64url')); cose.set(-3, Buffer.from(jwk.y, 'base64url')); }
  const credId = crypto.randomBytes(32);
  const state = { counter, userHandle: null, uv, up };
  const flags = (at) => (state.up ? 0x01 : 0) | (state.uv ? 0x04 : 0) | 0x08 | 0x10 | (at ? 0x40 : 0);
  const authData = (at, { rp = rpId, count = state.counter } = {}) => {
    const c = Buffer.alloc(4); c.writeUInt32BE(count >>> 0);
    const parts = [crypto.createHash('sha256').update(rp).digest(), Buffer.from([flags(at)]), c];
    if (at) { const n = Buffer.alloc(2); n.writeUInt16BE(credId.length); parts.push(Buffer.alloc(16), n, credId, cbor(cose)); }
    return Buffer.concat(parts);
  };
  const clientData = (type, challenge, o = {}) => Buffer.from(JSON.stringify({ type, challenge, origin: o.origin || origin, crossOrigin: false }));
  const sign = (data) => (kind === 'eddsa' ? crypto.sign(null, data, pair.privateKey) : crypto.sign('sha256', data, pair.privateKey));
  return {
    id: b64u(credId), state, kind,
    /** Réponse de navigator.credentials.create() sous forme JSON. o : { origin, rpId, type, fmt } pour fabriquer des refus. */
    create(options, o = {}) {
      state.userHandle = options.user?.id || null;
      const att = new Map([['fmt', o.fmt || 'none'], ['attStmt', new Map()], ['authData', authData(true, { rp: o.rpId || rpId })]]);
      return { id: b64u(credId), rawId: b64u(credId), type: 'public-key', response: { clientDataJSON: b64u(clientData(o.type || 'webauthn.create', o.challenge || options.challenge, o)), attestationObject: b64u(cbor(att)), transports: ['internal'] } };
    },
    /** Réponse de navigator.credentials.get() sous forme JSON. o : { origin, rpId, count, challenge, type } pour les refus. */
    get(options, o = {}) {
      if (o.count == null) state.counter += 1;
      const ad = authData(false, { rp: o.rpId || rpId, count: o.count ?? state.counter });
      const cd = clientData(o.type || 'webauthn.get', o.challenge || options.challenge, o);
      const sig = sign(Buffer.concat([ad, crypto.createHash('sha256').update(cd).digest()]));
      return { id: b64u(credId), rawId: b64u(credId), type: 'public-key', response: { clientDataJSON: b64u(cd), authenticatorData: b64u(ad), signature: b64u(o.badSignature ? Buffer.alloc(sig.length, 1) : sig), userHandle: o.userHandle ?? state.userHandle } };
    },
  };
}

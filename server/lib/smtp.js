// Client SMTP maison (2.7, A6) : aucune dépendance, node:net et node:tls seulement.
// SMTP_URL : smtp://utilisateur:motdepasse@hôte:587 (STARTTLS) ou smtps://utilisateur:motdepasse@hôte:465 (TLS dès
// la connexion). Le nom d'utilisateur et le mot de passe sont encodés comme dans une adresse web (@ → %40).
// Règles de sûreté :
//   - smtp:// passe en STARTTLS dès que le serveur le propose ; s'il ne le propose pas, la suite en clair n'est
//     acceptée que vers la machine elle-même (127.0.0.1, ::1, localhost) ou avec ?tls=off (relais local choisi par
//     l'administrateur) : jamais d'identifiants envoyés en clair par défaut ;
//   - certificat du serveur vérifié (pas d'option pour s'en passer) ;
//   - délai d'attente sur chaque échange (20 s par défaut) ;
//   - en-têtes nettoyés (aucun retour à la ligne ne passe d'une donnée à un en-tête), adresses vérifiées.
// buildMessage() produit un message texte + HTML (multipart/alternative, quoted-printable, en-têtes RFC 2047,
// Date et Message-ID) ; sendMail() le remet au serveur.
import net from 'node:net';
import tls from 'node:tls';
import crypto from 'node:crypto';

/** Adresse acceptée : partie locale ASCII sans espace ni chevron, domaine à points (pas d'adresse IP nue). */
const LOCAL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}$/;
const LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
export function validEmail(s) {
  const v = String(s ?? '').trim();
  if (!v || v.length > 200 || /[\r\n\s]/.test(v)) return false;
  const at = v.lastIndexOf('@');
  if (at < 1) return false;
  const local = v.slice(0, at), domain = v.slice(at + 1);
  if (!LOCAL.test(local) || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  const labels = domain.split('.');
  return labels.length >= 2 && labels.every((l) => LABEL.test(l)) && /[A-Za-z]/.test(labels.at(-1));
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '[::1]', 'localhost']);

/**
 * Lit SMTP_URL. Rend { secure, host, port, user, pass, tlsOff } ou lève une erreur lisible (sans le mot de passe).
 */
export function parseSmtpUrl(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { throw new Error('SMTP_URL illisible (attendu : smtp://utilisateur:motdepasse@hôte:587 ou smtps://…:465).'); }
  if (u.protocol !== 'smtp:' && u.protocol !== 'smtps:') throw new Error('SMTP_URL doit commencer par smtp:// ou smtps://.');
  if (!u.hostname) throw new Error('SMTP_URL : hôte manquant.');
  const secure = u.protocol === 'smtps:';
  const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
  const tlsOpt = (u.searchParams.get('tls') || '').toLowerCase();
  return {
    secure,
    host: u.hostname.replace(/^\[|\]$/g, ''),
    port: Number(u.port) || (secure ? 465 : 587),
    user: dec(u.username || ''),
    pass: dec(u.password || ''),
    tlsOff: !secure && ['off', 'none', 'no', '0'].includes(tlsOpt),
  };
}
/** SMTP_URL sans mot de passe (affichage, journal). */
export function describeSmtp(raw) {
  try {
    const s = parseSmtpUrl(raw);
    return `${s.secure ? 'smtps' : 'smtp'}://${s.user ? `${s.user}@` : ''}${s.host}:${s.port}${s.tlsOff ? ' (sans chiffrement)' : ''}`;
  } catch (e) { return e.message; }
}
export const isLoopback = (host) => LOOPBACK.has(String(host || '').toLowerCase());

// ------------------------------------------------------------ message
/** Retire tout ce qui pourrait couper un en-tête (retours à la ligne, caractères de contrôle). */
// eslint-disable-next-line no-control-regex
const clean = (s) => String(s ?? '').replace(/[\r\n\t\0-\x1f\x7f]+/g, ' ').trim();
const ascii = (s) => /^[\x20-\x7e]*$/.test(s);

/** Mot encodé RFC 2047 (UTF-8, base64), coupé en morceaux d'au plus 75 caractères, sans couper un caractère. */
export function encodeWord(s) {
  const v = clean(s);
  if (ascii(v) && v.length <= 900) return v;
  const words = [];
  let cur = '';
  for (const ch of v) {
    if (Buffer.byteLength(cur + ch, 'utf8') > 45) { words.push(cur); cur = ''; }
    cur += ch;
  }
  if (cur) words.push(cur);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w, 'utf8').toString('base64')}?=`).join('\r\n ');
}
/** « Nom <adresse> » : nom encodé si besoin et entre guillemets, adresse vérifiée. */
export function formatAddress(addr, name = '') {
  const a = clean(addr);
  if (!validEmail(a)) throw new Error('Adresse invalide.');
  const n = clean(name);
  if (!n) return a;
  if (ascii(n)) return `"${n.replace(/["\\]/g, '')}" <${a}>`;
  return `${encodeWord(n)} <${a}>`;
}
/** « Grimoire <grimoire@exemple.fr> » ou « grimoire@exemple.fr » → { name, address }. */
export function parseFrom(s) {
  const v = clean(s);
  const m = /^(.*?)\s*<([^<>]+)>$/.exec(v);
  if (m) return { name: m[1].replace(/^"|"$/g, '').trim(), address: m[2].trim() };
  return { name: '', address: v };
}

/** Quoted-printable (RFC 2045) : lignes de 76 caractères au plus, fins de ligne CRLF, UTF-8. */
export function quotedPrintable(str) {
  return String(str ?? '').replace(/\r\n?/g, '\n').split('\n').map((line) => {
    const bytes = Buffer.from(line, 'utf8');
    let out = '', cur = '';
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      const last = i === bytes.length - 1;
      const tok = (b >= 33 && b <= 126 && b !== 61) || ((b === 32 || b === 9) && !last) ? String.fromCharCode(b) : `=${b.toString(16).toUpperCase().padStart(2, '0')}`;
      if (cur.length + tok.length > 75) { out += `${cur}=\r\n`; cur = ''; }
      cur += tok;
    }
    return out + cur;
  }).join('\r\n');
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Date au format RFC 5322 (UTC) : « Sun, 06 Dec 2026 09:30:00 +0000 ». */
export function rfcDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${DAYS[d.getUTCDay()]}, ${p(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} +0000`;
}

/**
 * Message complet (texte CRLF) : { from: { name, address }, to, subject, text, html?, headers?: { Nom: valeur } }.
 * Rend { raw, messageId, envelope: { from, to } }.
 */
export function buildMessage({ from, to, subject, text, html, headers = {}, date = new Date() }) {
  const sender = typeof from === 'string' ? parseFrom(from) : from;
  if (!validEmail(sender?.address)) throw new Error('Adresse d’expéditeur invalide (MAIL_FROM).');
  const rcpt = clean(to);
  if (!validEmail(rcpt)) throw new Error('Adresse invalide.');
  const domain = sender.address.split('@')[1];
  const messageId = `<${crypto.randomBytes(12).toString('hex')}.${Date.now().toString(36)}@${domain}>`;
  const head = [
    ['From', formatAddress(sender.address, sender.name)],
    ['To', rcpt],
    ['Subject', encodeWord(subject || '')],
    ['Date', rfcDate(date)],
    ['Message-ID', messageId],
    ['MIME-Version', '1.0'],
  ];
  for (const [k, v] of Object.entries(headers)) {
    if (!/^[A-Za-z][A-Za-z0-9-]{0,60}$/.test(k) || v == null || v === '') continue;
    head.push([k, clean(v)]);
  }
  const part = (type, body) => [`Content-Type: ${type}; charset=utf-8`, 'Content-Transfer-Encoding: quoted-printable', '', quotedPrintable(body)].join('\r\n');
  let body;
  if (html) {
    const boundary = `=_gdg_${crypto.randomBytes(10).toString('hex')}`;
    head.push(['Content-Type', `multipart/alternative; boundary="${boundary}"`]);
    body = [`--${boundary}`, part('text/plain', text || ''), `--${boundary}`, part('text/html', html), `--${boundary}--`, ''].join('\r\n');
  } else {
    head.push(['Content-Type', 'text/plain; charset=utf-8'], ['Content-Transfer-Encoding', 'quoted-printable']);
    body = quotedPrintable(text || '');
  }
  const raw = `${head.map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n${body}`;
  return { raw, messageId, envelope: { from: sender.address, to: rcpt } };
}

// ------------------------------------------------------------ dialogue SMTP
export class SmtpError extends Error {
  constructor(message, { code = 0, permanent = false } = {}) { super(message); this.name = 'SmtpError'; this.code = code; this.permanent = permanent; }
}
/** Réponse du serveur, raccourcie (jamais d'identifiant : le serveur ne les répète pas, mais on borne). */
const shortReply = (lines) => clean(lines.join(' ')).slice(0, 200);

/** Lecteur de réponses SMTP sur une socket (réponses sur plusieurs lignes « 250-… » puis « 250 … »). */
function reader(sock) {
  let buf = '';
  let lines = [];
  const ready = [];
  const waiting = [];
  let failure = null;
  const onData = (chunk) => {
    buf += chunk.toString('utf8');
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, '');
      buf = buf.slice(i + 1);
      const m = /^(\d{3})([ -])(.*)$/.exec(line);
      if (!m) { lines.push(line); continue; }
      lines.push(m[3]);
      if (m[2] === ' ') {
        const rep = { code: Number(m[1]), lines };
        lines = [];
        const w = waiting.shift();
        if (w) w.resolve(rep); else ready.push(rep);
      }
    }
  };
  const fail = (e) => { failure = failure || e; while (waiting.length) waiting.shift().reject(failure); };
  const attach = (s) => { s.on('data', onData); s.on('error', fail); s.on('close', () => fail(new SmtpError('Connexion fermée par le serveur de courriel.'))); };
  attach(sock);
  return {
    next() {
      if (ready.length) return Promise.resolve(ready.shift());
      if (failure) return Promise.reject(failure);
      return new Promise((resolve, reject) => waiting.push({ resolve, reject }));
    },
    /** Avant STARTTLS : plus rien n'est lu sur la socket en clair (la poignée de main TLS ne passe pas par ici). */
    detach() { sock.removeListener('data', onData); buf = ''; lines = []; },
    /** Après STARTTLS : la lecture continue sur la socket chiffrée. */
    rebind(newSock) { attach(newSock); sock = newSock; },
    fail,
  };
}

function connect(opts, timeoutMs, tlsOptions) {
  return new Promise((resolve, reject) => {
    const onErr = (e) => reject(new SmtpError(`Connexion impossible au serveur de courriel (${e.code || e.message}).`));
    const sock = opts.secure
      ? tls.connect({ host: opts.host, port: opts.port, servername: net.isIP(opts.host) ? undefined : opts.host, ...tlsOptions }, () => resolve(sock))
      : net.connect({ host: opts.host, port: opts.port }, () => resolve(sock));
    sock.setTimeout(timeoutMs, () => { sock.destroy(new SmtpError('Le serveur de courriel ne répond pas (délai dépassé).')); });
    sock.once('error', onErr);
  });
}

/**
 * Remet un message au serveur. opts : parseSmtpUrl(…) ; message : buildMessage(…).
 * options : { timeoutMs = 20000, name (nom annoncé par EHLO), tlsOptions (tests : { ca }) }.
 * Rend { accepted: true, reply } ou lève SmtpError (permanent = refus définitif 5xx).
 */
export async function sendMail(opts, message, { timeoutMs = 20000, name = 'localhost', tlsOptions = {} } = {}) {
  let sock = await connect(opts, timeoutMs, tlsOptions);
  const rd = reader(sock);
  const deadline = setTimeout(() => { try { sock.destroy(new SmtpError('Envoi trop long : abandonné.')); } catch { /* */ } }, timeoutMs * 3);
  const write = (s) => /** @type {Promise<void>} */ (new Promise((resolve, reject) => sock.write(s, (e) => (e ? reject(e) : resolve()))));
  const expect = async (want, what) => {
    const rep = await rd.next();
    if (!want.includes(rep.code)) throw new SmtpError(`${what} : ${rep.code} ${shortReply(rep.lines)}`, { code: rep.code, permanent: rep.code >= 500 });
    return rep;
  };
  const cmd = async (line, want, what) => { await write(`${line}\r\n`); return expect(want, what); };
  try {
    await expect([220], 'Accueil du serveur');
    const ehloName = String(name || 'localhost').replace(/[^A-Za-z0-9.-]/g, '') || 'localhost';
    let ehlo = await cmd(`EHLO ${ehloName}`, [250], 'EHLO');
    const has = (rep, word) => rep.lines.some((l) => l.toUpperCase().split(/[\s=]/)[0] === word);
    if (!opts.secure && !opts.tlsOff) {
      if (has(ehlo, 'STARTTLS')) {
        await cmd('STARTTLS', [220], 'STARTTLS');
        rd.detach();
        const plain = sock;
        sock = await new Promise((resolve, reject) => {
          const s = tls.connect({ socket: plain, servername: net.isIP(opts.host) ? undefined : opts.host, ...tlsOptions }, () => resolve(s));
          s.once('error', (e) => reject(new SmtpError(`Chiffrement refusé (${e.code || e.message}).`)));
        });
        sock.setTimeout(timeoutMs, () => { sock.destroy(new SmtpError('Le serveur de courriel ne répond pas (délai dépassé).')); });
        rd.rebind(sock);
        ehlo = await cmd(`EHLO ${ehloName}`, [250], 'EHLO');
      } else if (!isLoopback(opts.host)) {
        throw new SmtpError('Le serveur de courriel ne propose pas STARTTLS : utilise smtps:// (port 465), ou ajoute ?tls=off pour un relais local sans chiffrement.', { permanent: true });
      }
    }
    if (opts.user) {
      const authLine = ehlo.lines.find((l) => /^AUTH[\s=]/i.test(l)) || '';
      const mechs = authLine.toUpperCase().split(/[\s=]+/).slice(1);
      if (mechs.includes('PLAIN') || !mechs.includes('LOGIN')) {
        await cmd(`AUTH PLAIN ${Buffer.from(`\0${opts.user}\0${opts.pass}`, 'utf8').toString('base64')}`, [235], 'Authentification');
      } else {
        await cmd('AUTH LOGIN', [334], 'Authentification');
        await cmd(Buffer.from(opts.user, 'utf8').toString('base64'), [334], 'Authentification');
        await cmd(Buffer.from(opts.pass, 'utf8').toString('base64'), [235], 'Authentification');
      }
    }
    await cmd(`MAIL FROM:<${message.envelope.from}>`, [250], 'Expéditeur refusé');
    await cmd(`RCPT TO:<${message.envelope.to}>`, [250, 251], 'Destinataire refusé');
    await cmd('DATA', [354], 'DATA');
    // point en début de ligne doublé (RFC 5321, 4.5.2), fin par une ligne « . »
    const data = message.raw.replace(/\r?\n/g, '\r\n').split('\r\n').map((l) => (l.startsWith('.') ? `.${l}` : l)).join('\r\n');
    const done = await cmd(`${data}\r\n.`, [250], 'Message refusé');
    try { await write('QUIT\r\n'); } catch { /* le message est déjà accepté */ }
    return { accepted: true, reply: shortReply(done.lines) };
  } finally {
    clearTimeout(deadline);
    setTimeout(() => { try { sock.end(); sock.destroy(); } catch { /* */ } }, 50).unref?.();
  }
}

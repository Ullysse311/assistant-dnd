// Client SMTP maison (2.7, A6) : adresses, SMTP_URL, message MIME (RFC 2047, quoted-printable, Date, Message-ID),
// dialogue avec un faux serveur local (sans authentification, AUTH PLAIN, AUTH LOGIN, STARTTLS, refus, délai).
// Aucune requête réseau réelle : tout passe par 127.0.0.1.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { validEmail, parseSmtpUrl, describeSmtp, encodeWord, quotedPrintable, buildMessage, sendMail, rfcDate, parseFrom, SmtpError } from '../../server/lib/smtp.js';
import { startFakeSmtp, parseMail } from './fake-smtp.js';

const servers = [];
after(async () => { for (const s of servers) await s.close(); });
const fake = async (o) => { const s = await startFakeSmtp(o); servers.push(s); return s; };
const msg = (over = {}) => buildMessage({ from: { name: 'Grimoire de la Guilde', address: 'grimoire@exemple.fr' }, to: 'remy@exemple.fr', subject: 'Bonjour', text: 'Texte', html: '<p>Texte</p>', ...over });

test('adresses : forme simple acceptée, injections et domaines sans point refusés', () => {
  for (const ok of ['remy@exemple.fr', 'a.b+tag@sous.domaine.example', "o'neil@exemple.org"]) assert.ok(validEmail(ok), ok);
  for (const ko of ['', 'remy', 'remy@', '@exemple.fr', 'remy@localhost', 'remy@exemple.fr\r\nBcc: x@y.z', 'a b@exemple.fr', '<x@y.fr>', 'x@-y.fr', 'x..y@exemple.fr', `${'a'.repeat(65)}@exemple.fr`, 'é@exemple.fr']) assert.ok(!validEmail(ko), ko);
});

test('SMTP_URL : ports par défaut, STARTTLS ou TLS direct, identifiants décodés, ?tls=off, description sans mot de passe', () => {
  assert.deepEqual(parseSmtpUrl('smtp://moi%40exemple.fr:s%C3%A9cret@mail.exemple.fr'), { secure: false, host: 'mail.exemple.fr', port: 587, user: 'moi@exemple.fr', pass: 'sécret', tlsOff: false });
  assert.equal(parseSmtpUrl('smtps://u:p@mail.exemple.fr').port, 465);
  assert.equal(parseSmtpUrl('smtps://u:p@mail.exemple.fr').secure, true);
  assert.equal(parseSmtpUrl('smtp://relais:25?tls=off').tlsOff, true);
  assert.equal(parseSmtpUrl('smtps://relais?tls=off').tlsOff, false, 'smtps reste chiffré');
  assert.throws(() => parseSmtpUrl('http://x'), /smtp:\/\//);
  assert.throws(() => parseSmtpUrl('pas une adresse'), /illisible/);
  const d = describeSmtp('smtp://moi%40exemple.fr:motdepasse@mail.exemple.fr:2525');
  assert.equal(d, 'smtp://moi@exemple.fr@mail.exemple.fr:2525');
  assert.ok(!d.includes('motdepasse'));
});

test('message : en-têtes encodés (RFC 2047), quoted-printable, Date, Message-ID, aucune injection d’en-tête', () => {
  const m = msg({ subject: 'Ta semaine dans le Grimoire — « Les Mages » ✨\r\nBcc: espion@exemple.fr', text: `Ligne accentuée : été, Noël.\n.point en tête\n${'x'.repeat(200)}`, headers: { 'List-Unsubscribe': '<https://g.exemple/#/desinscription/abc>', 'Bad Header': 'non', 'X-Evil': 'a\r\nBcc: b@c.d' } });
  const lines = m.raw.split('\r\n');
  const headEnd = lines.indexOf('');
  const head = lines.slice(0, headEnd);
  assert.ok(head.every((l) => l.length <= 998), 'lignes d’en-tête bornées');
  assert.ok(!head.some((l) => /^Bcc:/i.test(l)), 'pas d’en-tête Bcc injecté');
  assert.ok(head.some((l) => /^Date: \w{3}, \d{2} \w{3} \d{4} \d{2}:\d{2}:\d{2} \+0000$/.test(l)));
  assert.match(m.messageId, /^<[0-9a-f]{24}\.[0-9a-z]+@exemple\.fr>$/);
  assert.ok(m.raw.includes(`Message-ID: ${m.messageId}`));
  assert.ok(m.raw.includes('MIME-Version: 1.0'));
  assert.ok(!m.raw.includes('Bad Header'));
  const p = parseMail(m.raw);
  assert.equal(p.subject, 'Ta semaine dans le Grimoire — « Les Mages » ✨ Bcc: espion@exemple.fr');
  assert.equal(p.from, '"Grimoire de la Guilde" <grimoire@exemple.fr>');
  assert.match(p.text, /Ligne accentuée : été, Noël\./);
  assert.ok(p.text.includes('x'.repeat(200)), 'lignes longues recollées');
  assert.equal(p.html, '<p>Texte</p>');
  assert.equal(p.headers['list-unsubscribe'], '<https://g.exemple/#/desinscription/abc>');
  assert.equal(p.headers['x-evil'], 'a Bcc: b@c.d');
  // quoted-printable : 76 caractères au plus par ligne, = et espaces finaux encodés
  for (const l of quotedPrintable(`${'é'.repeat(80)} = fin `).split('\r\n')) assert.ok(l.length <= 76, l);
  assert.ok(quotedPrintable('a = b ').endsWith('=20'));
  assert.ok(quotedPrintable('a=b').includes('=3D'));
  // mots encodés coupés sans couper un caractère
  for (const w of encodeWord('é'.repeat(100)).split('\r\n ')) assert.ok(w.length <= 75 && Buffer.from(w.slice(10, -2), 'base64').toString('utf8').split('').every((c) => c === 'é'));
  assert.equal(encodeWord('Simple ASCII'), 'Simple ASCII');
  assert.deepEqual(parseFrom('Grimoire <g@exemple.fr>'), { name: 'Grimoire', address: 'g@exemple.fr' });
  assert.deepEqual(parseFrom('g@exemple.fr'), { name: '', address: 'g@exemple.fr' });
  assert.equal(rfcDate(new Date('2026-12-06T09:05:03Z')), 'Sun, 06 Dec 2026 09:05:03 +0000');
  assert.throws(() => msg({ to: 'x@y.z\r\nBcc: a@b.c' }), /invalide/);
  assert.throws(() => buildMessage({ from: 'pas-une-adresse', to: 'a@exemple.fr', subject: 's', text: 't' }), /MAIL_FROM/);
});

test('envoi en clair vers la machine elle-même (sans identifiants), point en début de ligne doublé', async () => {
  const s = await fake();
  const m = msg({ text: '.ligne qui commence par un point\nfin' });
  const r = await sendMail(parseSmtpUrl(s.url()), m, { name: 'grimoire.exemple.fr' });
  assert.equal(r.accepted, true);
  assert.equal(s.messages.length, 1);
  assert.equal(s.messages[0].from, 'grimoire@exemple.fr');
  assert.deepEqual(s.messages[0].to, ['remy@exemple.fr']);
  assert.equal(s.messages[0].ehlo, 'grimoire.exemple.fr');
  assert.match(parseMail(s.messages[0].raw).text, /^\.ligne qui commence par un point/m);
});

test('AUTH PLAIN, AUTH LOGIN seul proposé, mauvais mot de passe : refus définitif', async () => {
  const auth = { user: 'moi@exemple.fr', pass: 'p@ss:wörd' };
  const s = await fake({ auth });
  await sendMail(parseSmtpUrl(s.url()), msg());
  assert.deepEqual(s.messages[0].auth, { user: 'moi@exemple.fr', mech: 'PLAIN' });
  const l = await fake({ auth, mechs: ['LOGIN'] });
  await sendMail(parseSmtpUrl(l.url()), msg());
  assert.deepEqual(l.messages[0].auth, { user: 'moi@exemple.fr', mech: 'LOGIN' });
  await assert.rejects(sendMail(parseSmtpUrl(s.url({ user: 'moi@exemple.fr', pass: 'faux' })), msg()), (e) => e instanceof SmtpError && e.code === 535 && e.permanent && !e.message.includes('faux'));
  const r = await fake({ rejectRcpt: true });
  await assert.rejects(sendMail(parseSmtpUrl(r.url()), msg()), (e) => e.code === 550 && /Destinataire refusé/.test(e.message));
});

test('délai d’attente : un serveur muet est abandonné', async () => {
  const s = await fake({ mute: true });
  const t0 = Date.now();
  await assert.rejects(sendMail(parseSmtpUrl(s.url()), msg(), { timeoutMs: 300 }), (e) => e instanceof SmtpError && /délai/.test(e.message) && !e.permanent);
  assert.ok(Date.now() - t0 < 3000);
});

test('connexion refusée : erreur passagère (un nouvel essai est permis)', async () => {
  const s = await fake();
  const url = s.url();
  await s.close();
  servers.splice(servers.indexOf(s), 1);
  await assert.rejects(sendMail(parseSmtpUrl(url), msg(), { timeoutMs: 1000 }), (e) => e instanceof SmtpError && /Connexion impossible/.test(e.message) && !e.permanent);
});

// certificat autosigné créé pour le test (openssl) : STARTTLS vérifié avec ce certificat comme autorité
function selfSigned() {
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gdg-smtp-'));
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(dir, 'k.pem'), '-out', path.join(dir, 'c.pem'), '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'], { stdio: 'ignore' });
    const out = { key: fs.readFileSync(path.join(dir, 'k.pem')), cert: fs.readFileSync(path.join(dir, 'c.pem')) };
    fs.rmSync(dir, { recursive: true, force: true });
    return out;
  } catch { return null; }
}
const cert = selfSigned();

test('STARTTLS : chiffrement avant l’authentification, certificat vérifié', { skip: !cert && 'openssl absent' }, async () => {
  const auth = { user: 'moi', pass: 'secret' };
  const s = await fake({ tls: cert, auth });
  const opts = { ...parseSmtpUrl(s.url()), host: 'localhost' };
  await sendMail(opts, msg(), { tlsOptions: { ca: cert.cert } });
  assert.equal(s.messages.length, 1);
  assert.equal(s.messages[0].tls, true, 'message reçu après STARTTLS');
  assert.equal(s.messages[0].auth.user, 'moi');
  // sans l'autorité : le certificat autosigné est refusé (jamais de vérification coupée)
  await assert.rejects(sendMail(opts, msg(), { timeoutMs: 2000 }), (e) => /Chiffrement refusé|certificate/i.test(e.message));
});

test('sans STARTTLS vers une autre machine : refus (jamais d’identifiants en clair), sauf ?tls=off', async (t) => {
  // 127.0.0.2 n'est pas « la machine elle-même » pour le client (seuls 127.0.0.1, ::1, localhost) : il exige STARTTLS
  const s = await startFakeSmtp({ host: '127.0.0.2', auth: { user: 'moi', pass: 'secret' } }).catch(() => null);
  if (!s) return t.skip('127.0.0.2 indisponible ici');
  servers.push(s);
  await assert.rejects(sendMail(parseSmtpUrl(s.url()), msg()), (e) => /STARTTLS/.test(e.message) && e.permanent);
  assert.equal(s.sessions[0]?.auth ?? null, null, 'aucune authentification tentée en clair');
  assert.equal(s.messages.length, 0);
  // relais choisi par l'administrateur, sans chiffrement : ?tls=off
  await sendMail(parseSmtpUrl(`${s.url()}?tls=off`), msg());
  assert.equal(s.messages.length, 1);
});

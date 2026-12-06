// Faux serveur SMTP local pour les tests (2.7, A6) : aucune requête réseau réelle. Parle juste assez de SMTP pour le
// client maison (EHLO, STARTTLS facultatif, AUTH PLAIN/LOGIN, MAIL, RCPT, DATA, QUIT) et garde les messages reçus.
// Options : { tls: { key, cert } (STARTTLS proposé), auth: { user, pass } (AUTH exigée), mechs: ['PLAIN', 'LOGIN'],
// failData: n (n premiers DATA refusés en 451), rejectRcpt: true (550), mute: true (n'accueille jamais : délai) }.
import net from 'node:net';
import tls from 'node:tls';

export async function startFakeSmtp(opts = {}) {
  const messages = [];
  const sessions = [];
  let failData = Number(opts.failData) || 0;
  const server = net.createServer((raw) => {
    const s = { auth: null, tls: false, from: null, to: [], ehlo: null };
    sessions.push(s);
    let sock = raw;
    let buf = '';
    let mode = 'cmd';
    let data = [];
    let loginStep = 0;
    let loginUser = '';
    const send = (line) => { try { sock.write(`${line}\r\n`); } catch { /* fermé */ } };
    const caps = () => [`250-fake.smtp`, ...(opts.tls && !s.tls ? ['250-STARTTLS'] : []), ...(opts.auth ? [`250-AUTH ${(opts.mechs || ['PLAIN', 'LOGIN']).join(' ')}`] : []), '250-8BITMIME', '250 SMTPUTF8'];
    const onLine = (line) => {
      if (mode === 'data') {
        if (line === '.') {
          mode = 'cmd';
          if (failData > 0) { failData--; send('451 4.3.0 essai plus tard'); data = []; return; }
          const body = data.map((l) => (l.startsWith('..') ? l.slice(1) : l)).join('\r\n');
          messages.push({ from: s.from, to: [...s.to], raw: body, auth: s.auth, tls: s.tls, ehlo: s.ehlo });
          data = [];
          send('250 2.0.0 OK reçu');
          return;
        }
        data.push(line);
        return;
      }
      if (loginStep === 1) { loginUser = Buffer.from(line, 'base64').toString(); loginStep = 2; send('334 UGFzc3dvcmQ6'); return; }
      if (loginStep === 2) {
        const pass = Buffer.from(line, 'base64').toString();
        loginStep = 0;
        if (loginUser === opts.auth.user && pass === opts.auth.pass) { s.auth = { user: loginUser, mech: 'LOGIN' }; send('235 2.7.0 OK'); } else send('535 5.7.8 refusé');
        return;
      }
      const [verb, ...rest] = line.split(' ');
      const arg = rest.join(' ');
      switch (verb.toUpperCase()) {
        case 'EHLO': s.ehlo = arg; for (const c of caps()) send(c); break;
        case 'HELO': send('250 fake.smtp'); break;
        case 'STARTTLS':
          if (!opts.tls || s.tls) { send('454 non'); break; }
          send('220 2.0.0 prêt');
          raw.removeAllListeners('data');
          sock = new tls.TLSSocket(raw, { isServer: true, key: opts.tls.key, cert: opts.tls.cert });
          s.tls = true;
          buf = '';
          sock.on('data', onData);
          sock.on('error', () => {});
          break;
        case 'AUTH': {
          const [mech, initial] = arg.split(' ');
          if (mech.toUpperCase() === 'PLAIN') {
            const [, u, p] = Buffer.from(initial || '', 'base64').toString().split('\0');
            if (opts.auth && u === opts.auth.user && p === opts.auth.pass) { s.auth = { user: u, mech: 'PLAIN' }; send('235 2.7.0 OK'); } else send('535 5.7.8 refusé');
          } else if (mech.toUpperCase() === 'LOGIN') { loginStep = 1; send('334 VXNlcm5hbWU6'); } else send('504 mécanisme inconnu');
          break;
        }
        case 'MAIL':
          if (opts.auth && !s.auth) { send('530 5.7.0 authentification requise'); break; }
          s.from = /<([^>]*)>/.exec(arg)?.[1] ?? null; s.to = []; send('250 OK'); break;
        case 'RCPT':
          if (opts.rejectRcpt) { send('550 5.1.1 inconnu'); break; }
          s.to.push(/<([^>]*)>/.exec(arg)?.[1] ?? ''); send('250 OK'); break;
        case 'DATA': mode = 'data'; data = []; send('354 vas-y'); break;
        case 'RSET': s.from = null; s.to = []; send('250 OK'); break;
        case 'NOOP': send('250 OK'); break;
        case 'QUIT': send('221 au revoir'); sock.end(); break;
        default: send('500 inconnu');
      }
    };
    const onData = (chunk) => {
      buf += chunk.toString('utf8');
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 2); onLine(line); }
    };
    raw.on('data', onData);
    raw.on('error', () => {});
    if (!opts.mute) send('220 fake.smtp ESMTP prêt');
  });
  const host = opts.host || '127.0.0.1';
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, host, resolve); });
  const port = server.address().port;
  return {
    port, messages, sessions,
    url: (auth = opts.auth) => `smtp://${auth ? `${encodeURIComponent(auth.user)}:${encodeURIComponent(auth.pass)}@` : ''}${host}:${port}`,
    reset() { messages.length = 0; sessions.length = 0; },
    close: () => new Promise((r) => { server.close(() => r()); setTimeout(r, 200).unref?.(); }),
  };
}

/** Décode un message reçu : en-têtes (mots encodés RFC 2047 lus), texte et HTML (quoted-printable lu). */
export function parseMail(raw) {
  const [head, ...rest] = raw.split('\r\n\r\n');
  const body = rest.join('\r\n\r\n');
  const headers = {};
  for (const line of head.replace(/\r\n[ \t]+/g, ' ').split('\r\n')) {
    const i = line.indexOf(':');
    if (i > 0) headers[line.slice(0, i).toLowerCase()] = line.slice(i + 1).trim();
  }
  const words = (v) => String(v || '').replace(/=\?UTF-8\?B\?([^?]+)\?=\s*/gi, (_, b) => Buffer.from(b, 'base64').toString('utf8')).trim();
  const qp = (s) => Buffer.from(s.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8');
  const parts = {};
  const b = /boundary="([^"]+)"/.exec(headers['content-type'] || '')?.[1];
  if (b) {
    for (const p of body.split(`--${b}`)) {
      const m = /Content-Type: (text\/(?:plain|html))[^\r\n]*\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n([\s\S]*)/.exec(p);
      if (m) parts[m[1] === 'text/html' ? 'html' : 'text'] = qp(m[2].replace(/\r\n$/, ''));
    }
  } else parts.text = qp(body);
  return { headers, subject: words(headers.subject), from: words(headers.from), to: headers.to, text: parts.text || '', html: parts.html || '' };
}

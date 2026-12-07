// SV1 (2.13) : retrait de la version remplacée pendant une bascule sans coupure (server/lib/relais.js, server/index.js).
// SIGUSR2 : flux temps réel fermés (les navigateurs se reconnectent à la nouvelle version), minuteries suspendues, le
// serveur répond toujours ; SIGHUP (commande de retour) : minuteries relancées ; SIGTERM : arrêt normal.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { installerRetrait } from '../../server/lib/relais.js';
import { makeClient } from './helpers.js';

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('installerRetrait : retrait une seule fois, reprise seulement après un retrait, erreurs journalisées', () => {
  const p = new EventEmitter();
  const vu = [];
  const log = { info: (m) => vu.push(`info ${m.split(' ')[0]}`), warn: (m) => vu.push(`warn ${m}`) };
  const r = installerRetrait({ log, processus: p, fermerFlux: () => vu.push('flux'), arreter: () => vu.push('arret'), reprendre: () => vu.push('reprise') });
  p.emit('SIGHUP');
  assert.deepEqual(vu, [], 'reprise sans retrait : rien');
  p.emit('SIGUSR2'); p.emit('SIGUSR2');
  assert.deepEqual(vu, ['info Retrait', 'arret', 'flux']);
  assert.equal(r.retire(), true);
  p.emit('SIGHUP');
  assert.deepEqual(vu.slice(3), ['info Reprise', 'reprise']);
  assert.equal(r.retire(), false);
  const q = new EventEmitter();
  const w = [];
  installerRetrait({ log: { info() {}, warn: (m) => w.push(m) }, processus: q, fermerFlux: () => { throw new Error('x'); }, arreter: () => { throw new Error('y'); }, reprendre() {} });
  q.emit('SIGUSR2');
  assert.deepEqual(w, ['retrait : minuteries', 'retrait : flux']);
});

const portLibre = () => new Promise((ok, ko) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = /** @type {any} */ (s.address()); s.close(() => ok(port)); }).on('error', ko); });
const attendre = async (f, ms = 15_000, quoi = 'condition') => {
  const fin = Date.now() + ms;
  for (;;) { const v = await f(); if (v) return v; if (Date.now() > fin) throw new Error(`délai dépassé : ${quoi}`); await new Promise((r) => setTimeout(r, 100)); }
};
/** Flux SSE : promesse du premier « hello » et de la fin du flux. */
function flux(base, url, cookie) {
  let recu = '';
  let surHello, surFin;
  const hello = new Promise((r) => { surHello = r; });
  const fin = new Promise((r) => { surFin = r; });
  const req = http.get(base + url, { headers: { cookie, accept: 'text/event-stream' } }, (res) => {
    res.setEncoding('utf8');
    res.on('data', (d) => { recu += d; if (recu.includes('event: hello')) surHello(true); });
    res.on('end', () => surFin(true));
    res.on('error', () => surFin(true));
  });
  req.on('error', () => surFin(true));
  return { hello, fin, fermer: () => req.destroy() };
}

test('vrai serveur : SIGUSR2 ferme les flux et garde le serveur en service, SIGHUP relance, SIGTERM arrête', { timeout: 60_000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-relais-'));
  let enfant = null;
  try {
    const seed = spawnSync(process.execPath, ['scripts/dev-seed.mjs', '--reset'], { cwd: racine, env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8' });
    assert.equal(seed.status, 0, seed.stderr);
    const port = await portLibre();
    const base = `http://127.0.0.1:${port}`;
    let journal = '';
    enfant = spawn(process.execPath, ['server/index.js'], { cwd: racine, env: { ...process.env, DATA_DIR: dir, PORT: String(port), BASE_URL: base, LOG_LEVEL: 'info', VAPID_AUTO: '0', ALERTS: '0', NODE_ENV: 'test' }, stdio: ['ignore', 'pipe', 'pipe'] });
    enfant.stdout.on('data', (d) => { journal += d; });
    enfant.stderr.on('data', (d) => { journal += d; });
    const sante = async () => { try { return (await fetch(`${base}/api/health`)).ok; } catch { return false; } };
    await attendre(sante, 20_000, 'santé');
    const c = makeClient(base);
    assert.equal((await c.post('/api/auth/login', { username: 'julien', password: 'grimoire-demo' })).status, 200);
    const cid = (await c.get('/api/campaigns')).body.items[0].id;
    const f1 = flux(base, `/api/campaigns/${cid}/events`, c.cookie);
    await f1.hello;
    enfant.kill('SIGUSR2');
    await attendre(() => f1.fin, 5000, 'flux fermé par le retrait');
    await attendre(() => journal.includes('Retrait'), 5000, 'journal du retrait');
    assert.ok(await sante(), 'le serveur répond toujours (retour instantané possible)');
    const f2 = flux(base, `/api/campaigns/${cid}/events`, c.cookie);
    await f2.hello; // une connexion qui arrive encore (Caddy redémarré, retour) est servie
    f2.fermer();
    enfant.kill('SIGHUP');
    await attendre(() => journal.includes('Reprise'), 5000, 'journal de la reprise');
    assert.ok(await sante(), 'SIGHUP n’arrête plus le serveur');
    const code = new Promise((r) => enfant.on('exit', (c) => r(c)));
    enfant.kill('SIGTERM');
    assert.equal(await code, 0);
    enfant = null;
  } finally {
    enfant?.kill('SIGKILL');
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

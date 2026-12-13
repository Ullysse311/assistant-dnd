// 4.0.1 (demande du 13 déc. 2026) : chacun voit la nouvelle interface dès son prochain accès et passe sur Atlas.
// - /sw.js porte l'empreinte du build en tête (self.GDG_BUILD), quelle que soit l'adresse d'enregistrement : le contrôle de
//   mise à jour du navigateur trouve un nouveau service worker même sous l'adresse d'une ancienne version ;
// - au démarrage, une fois par base, tous les comptes passent sur l'apparence par défaut (Atlas) ; une base neuve est
//   seulement marquée (les comptes créés ensuite gardent leurs réglages).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { startServer } from './helpers.js';
import { openDb, migrate, parseJson } from '../../server/db/index.js';
import { remettreApparences, createUser } from '../../server/services/users.js';
import { remiseApparence, REMISE_APPARENCE, APPARENCE_DEFAUT, resoudre } from '../../shared/apparences.js';

let srv, dist;
before(async () => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-remise-'));
  fs.writeFileSync(path.join(dist, 'build.json'), JSON.stringify({ version: 'abc123def456' }));
  srv = await startServer({ WEB_DIST: dist });
});
after(async () => { await srv.close(); fs.rmSync(dist, { recursive: true, force: true }); });

test('/sw.js : empreinte du build en tête, même corps sous toutes les adresses, jamais gardé en cache', async () => {
  const source = fs.readFileSync(new URL('../../web/sw.js', import.meta.url), 'utf8');
  const a = await fetch(`${srv.base}/sw.js?v=ancienne-4-0-0`);
  assert.equal(a.status, 200);
  const corps = await a.text();
  assert.equal(corps, `self.GDG_BUILD = "abc123def456";\n${source}`);
  assert.match(a.headers.get('content-type'), /javascript/);
  assert.equal(a.headers.get('cache-control'), 'no-cache');
  const etag = a.headers.get('etag');
  assert.ok(etag, 'ETag');
  const b = await fetch(`${srv.base}/sw.js?v=abc123def456`);
  assert.equal(await b.text(), corps, 'même programme quelle que soit l’adresse d’enregistrement');
  // requête conditionnelle brute (fetch() ajoute « Cache-Control: no-cache » à une requête conditionnelle)
  const u = new URL(srv.base);
  const r304 = await new Promise((ok, ko) => http.get({ host: u.hostname, port: u.port, path: '/sw.js?v=x', headers: { 'if-none-match': etag } }, (res) => { res.resume(); res.on('end', () => ok(res.statusCode)); }).on('error', ko));
  assert.equal(r304, 304);
  // nouvelle version sur le serveur : autre corps, autre ETag
  fs.writeFileSync(path.join(dist, 'build.json'), JSON.stringify({ version: 'fedcba654321' }));
  const t = new Date(Date.now() + 2000); fs.utimesSync(path.join(dist, 'build.json'), t, t);
  const d = await fetch(`${srv.base}/sw.js?v=ancienne-4-0-0`);
  const corps2 = await d.text();
  assert.ok(corps2.startsWith('self.GDG_BUILD = "fedcba654321";\n'));
  assert.notEqual(d.headers.get('etag'), etag);
  // une empreinte illisible n'est pas recopiée dans le programme
  fs.writeFileSync(path.join(dist, 'build.json'), JSON.stringify({ version: '"; alert(1); "' }));
  const t2 = new Date(Date.now() + 4000); fs.utimesSync(path.join(dist, 'build.json'), t2, t2);
  assert.equal(await (await fetch(`${srv.base}/sw.js`)).text(), source);
});

test('le service worker lit l’empreinte écrite par le serveur, sinon celle de son adresse', () => {
  const sw = fs.readFileSync(new URL('../../web/sw.js', import.meta.url), 'utf8');
  assert.match(sw, /const VERSION = \(typeof self\.GDG_BUILD === 'string' && \/\^\[\\w\.-\]\{1,40\}\$\/\.test\(self\.GDG_BUILD\) && self\.GDG_BUILD\) \|\| new URL\(self\.location\.href\)\.searchParams\.get\('v'\) \|\| 'dev';/);
  assert.match(sw, /await self\.skipWaiting\(\);/, 'actif dès qu’il est installé');
  assert.match(sw, /u\.searchParams\.set\('maj', VERSION\); \} catch \(e\) \{ continue; \}\n\s+w\.navigate\(u\.href\)\.catch/, 'onglets ouverts rechargés (adresse différente : un # seul ne recharge pas)');
  assert.match(sw, /event\.waitUntil\(fin\);\n[\s\S]{0,400}fin\.then\(\(maj\) => \(maj \? rechargerOnglets\(\) : null\)\)/, 'rechargement hors de l’activation (sinon interblocage)');
  assert.match(sw, /type: 'gdg-recharger'/, 'repli : la page se recharge elle-même');
  // la remise garde le compte et la langue notés par la page (la page ne note le compte qu'à la connexion)
  assert.match(sw, /const NOTES = new Set\(\['\/__gdg-owner', '\/__gdg-lang'\]\);/);
  assert.match(sw, /if \(k !== SHELL && k !== DATA\) await caches\.delete\(k\);/, 'le cache des notes n’est pas effacé en entier');
  assert.match(sw, /if \(!NOTES\.has\(new URL\(r\.url\)\.pathname\)\) await d\.delete\(r\);/);
  const main = fs.readFileSync(new URL('../../web/src/main.js', import.meta.url), 'utf8');
  assert.match(main, /e\.data\?\.type === 'gdg-recharger'\) rechargerUneFois\(\)/);
});

test('remiseApparence : Atlas de jour et de nuit, mode du système, accent par défaut ; densité, contraste et heures gardés', () => {
  const avant = { theme: 'forge', themeFollowsCharacter: true, textSize: 'l', look: { jour: 'enseigne', nuit: 'carnet', mode: 'nuit', accent: 'etain', densite: 'compacte', contraste: 'fort', heures: [21, 6] }, _at: 1000 };
  const p = remiseApparence(avant, 5000);
  assert.deepEqual(p.look, { jour: APPARENCE_DEFAUT, nuit: APPARENCE_DEFAUT, mode: 'systeme', accent: 'prusse', matiere: 0, densite: 'compacte', contraste: 'fort', ecritures: true, heures: [21, 6] });
  assert.equal(p.theme, 'auto');
  assert.equal(p.themeFollowsCharacter, false);
  assert.equal(p.textSize, 'l', 'les autres réglages ne bougent pas');
  assert.equal(p.remiseApparence, REMISE_APPARENCE);
  assert.deepEqual(p.avantRemise, { look: avant.look, theme: 'forge', themeFollowsCharacter: true });
  assert.equal(p._at, 5000);
  assert.equal(remiseApparence(p), null, 'une seule fois');
  // ancienne préférence (theme seul) : la densité compacte est gardée ; horloge en retard : _at avance quand même
  const q = remiseApparence({ theme: 'nuit-noire', density: 'compact', _at: 9000 }, 5000);
  assert.equal(q.look.densite, 'compacte');
  assert.equal(q._at, 9001);
  // rien d'enregistré
  const r = remiseApparence(null, 7);
  assert.equal(r.look.jour, APPARENCE_DEFAUT);
  assert.deepEqual(r.avantRemise, { look: null, theme: null, themeFollowsCharacter: null });
  // l'apparence effective est bien Atlas, de jour comme de nuit, même avec un personnage à thème
  const vue = resoudre(p, { theme: 'forge' }, { sombre: true });
  assert.equal(vue.apparence, APPARENCE_DEFAUT);
  assert.equal(vue.accent, 'prusse');
});

test('remettreApparences : tous les comptes d’une base existante, une seule fois', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-remise-db-'));
  try {
    const db = openDb(path.join(dir, 'g.sqlite'));
    migrate(db);
    const ctx = /** @type {any} */ ({ db });
    const a = createUser(ctx, { username: 'aline', password: 'motdepasse-solide' });
    const b = createUser(ctx, { username: 'bruno', password: 'motdepasse-solide' });
    db.prepare('UPDATE users SET prefs = ? WHERE id = ?').run(JSON.stringify({ theme: 'forge', look: { jour: 'enseigne', mode: 'nuit' }, sounds: true, _at: 10 }), a.id);
    assert.equal(remettreApparences(db, 50_000), 2);
    const pa = parseJson(db.prepare('SELECT prefs FROM users WHERE id = ?').get(a.id).prefs);
    assert.equal(pa.look.jour, APPARENCE_DEFAUT);
    assert.equal(pa.look.mode, 'systeme');
    assert.equal(pa.theme, 'auto');
    assert.equal(pa.sounds, true);
    assert.equal(pa.avantRemise.theme, 'forge');
    assert.equal(pa._at, 50_000);
    const pb = parseJson(db.prepare('SELECT prefs FROM users WHERE id = ?').get(b.id).prefs);
    assert.equal(pb.remiseApparence, REMISE_APPARENCE);
    // marque posée : plus rien au démarrage suivant, même pour un compte choisi entre-temps
    db.prepare('UPDATE users SET prefs = ? WHERE id = ?').run(JSON.stringify({ look: { jour: 'enseigne' } }), b.id);
    assert.equal(remettreApparences(db, 60_000), 0);
    assert.equal(parseJson(db.prepare('SELECT prefs FROM users WHERE id = ?').get(b.id).prefs).look.jour, 'enseigne');
    db.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('base neuve : marquée au démarrage, les comptes créés ensuite gardent leurs réglages', async () => {
  const marque = srv.ctx.db.prepare("SELECT value FROM durable_state WHERE scope = 'remise' AND key = 'apparence'").get();
  assert.equal(JSON.parse(marque.value), REMISE_APPARENCE);
  const c = await srv.userClient('camille');
  const r = await c.patch('/api/me', { prefs: { look: { jour: 'enseigne', nuit: 'enseigne', mode: 'jour' } } });
  assert.equal(r.status, 200);
  const me = await c.get('/api/me');
  assert.equal(me.body.user.prefs.look.jour, 'enseigne');
});

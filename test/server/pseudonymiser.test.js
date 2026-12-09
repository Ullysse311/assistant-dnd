// SV6 (3.2) : préproduction pseudonymisée. Une vraie base (comptes, campagne, notes privées et partagées, commentaire,
// sessions) est copiée puis pseudonymisée : aucun nom ni texte privé d'origine ne reste (ni dans les tables, ni dans les
// index de recherche, ni dans les octets du fichier), le résultat est le même avec la même clé, différent avec une autre,
// la clé n'est jamais dans la copie, et le Grimoire démarre sur la copie.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import Database from 'better-sqlite3';
import { startServer } from './helpers.js';
import {
  pseudonymiser, pseudonymes, texteFactice, jsonFactice, remplaceurNoms, main, MOT_DE_PASSE_INUTILISABLE, TABLES_VIDEES,
} from '../../scripts/pseudonymiser.mjs';
import { verifyPassword } from '../../server/lib/crypto.js';
import { loadConfig } from '../../server/config.js';
import { createContext, createApp } from '../../server/app.js';
import { arreterTaches } from '../../server/lib/taches.js';

const ORIGINAUX = ['aldebert', 'gwendoline', 'brisefer', 'gwen.brisefer', 'courriel-test.invalid', 'lilas', 'quimperl', '4471', 'coffre', 'secret de'];

test('texte factice : même forme (mots, chiffres, Markdown), déterministe, dépend de la clé ; noms remplacés mot entier', () => {
  const cle = crypto.randomBytes(32);
  const t = '## Journal\n- Code **4471**, rue des Lilas !';
  const f = texteFactice(cle, 'g', t);
  assert.equal(f.length, t.length);
  assert.equal(f.replace(/\p{L}/gu, 'x').replace(/\d/g, '9'), t.replace(/\p{L}/gu, 'x').replace(/\d/g, '9'));
  assert.ok(!/Lilas|Journal|4471/.test(f));
  assert.equal(texteFactice(cle, 'g', t), f);
  assert.notEqual(texteFactice(crypto.randomBytes(32), 'g', t), f);
  assert.notEqual(texteFactice(cle, 'autre', t), f);
  const j = JSON.parse(jsonFactice(cle, 'g', JSON.stringify({ note: 'Coffre caché', n: 3, l: ['Lilas'] })));
  assert.equal(j.n, 3);
  assert.ok(!/Coffre|Lilas/.test(JSON.stringify(j)) && j.note.length === 'Coffre caché'.length);
  const r = remplaceurNoms([['Gwendoline', 'Flore'], ['al', 'trop-court']]);
  assert.equal(r.remplacer('GWENDOLINE et gwendolinette, al'), 'Flore et gwendolinette, al');
  const p = pseudonymes(cle, 'u1');
  assert.deepEqual(pseudonymes(cle, 'u1'), p);
  assert.match(p.username, /^joueur-[0-9a-f]{8}$/);
  assert.match(p.email, /@essai\.invalid$/);
});

test('copie de production pseudonymisée : rien ne reste, déterministe, irréversible, le Grimoire démarre dessus', async () => {
  const srv = await startServer();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-pseudo-'));
  try {
    // une vraie base, par l'API
    const mj = await srv.userClient('aldebert', { isAdmin: true });
    const cid = (await mj.post('/api/campaigns', { name: 'Les Brumes' })).body.id;
    const inv = (await mj.post(`/api/campaigns/${cid}/invites`, { role: 'player' })).body;
    const joueuse = srv.client();
    assert.equal((await joueuse.post(`/api/invites/${inv.token}/accept`, { username: 'gwendoline', password: 'motdepasse-solide', displayName: 'Gwendoline Brisefer' })).status, 201);
    srv.ctx.db.prepare("UPDATE users SET email = 'gwen.brisefer@courriel-test.invalid' WHERE username = 'gwendoline'").run();
    const E = `/api/campaigns/${cid}/entries`;
    // fichiers : une photo gardée pour soi (citée par la note privée), une image « privée » citée par une carte partagée
    // (image des joueurs d'une carte sous brouillard), une image partagée
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const envoyer = async (qui, nom, visibility) => {
      const fd = new FormData();
      fd.append('file', new Blob([png], { type: 'image/png' }), nom);
      fd.append('visibility', visibility);
      const r = await fetch(`${srv.base}/api/campaigns/${cid}/assets`, { method: 'POST', headers: { cookie: qui.cookie, 'x-grimoire': '1' }, body: fd });
      assert.equal(r.status, 201);
      return (await r.json()).id;
    };
    const photo = await envoyer(joueuse, 'coffre-lilas.png', 'private');
    const masquee = await envoyer(mj, 'carte-masquee.png', 'private');
    const partagee = await envoyer(mj, 'taverne.png', 'group');
    fs.writeFileSync(path.join(srv.ctx.config.uploadsDir, `${photo}.flou`), 'flou');
    assert.equal((await mj.post(E, { type: 'map', title: 'Les Marches', visibility: 'group', data: { image: partagee, playerImage: masquee, width: 400, height: 300 } })).status, 201);
    const prive = (await joueuse.post(E, { type: 'note', title: 'Journal secret de Gwendoline', body: `Mon adresse : 12 rue des Lilas, Quimperlé. Code du coffre 4471. Aldebert ne doit rien savoir. ![](/api/campaigns/${cid}/assets/${photo})`, visibility: 'private' })).body;
    assert.ok(prive.id);
    // une seconde version : l'ancienne part dans entry_revisions, privée elle aussi
    assert.equal((await joueuse.patch(`${E}/${prive.id}`, { title: 'Journal secret de Gwendoline', body: 'Mon adresse : 12 rue des Lilas, Quimperlé. Code du coffre 4471 (changé).' })).status, 200);
    const groupe = (await mj.post(E, { type: 'note', title: 'Taverne du Sanglier', body: 'Gwendoline Brisefer a payé la tournée.', visibility: 'group' })).body;
    assert.equal((await mj.post(`${E}/${groupe.id}/comments`, { body: 'Merci gwendoline !' })).status, 201);
    const prod = path.join(dir, 'prod.db');
    await srv.ctx.db.backup(prod);
    const avant = new Database(prod, { readonly: true });
    assert.ok(avant.prepare('SELECT COUNT(*) n FROM auth_sessions').get().n >= 2, 'des sessions existent avant');
    const nbEntrees = avant.prepare('SELECT COUNT(*) n FROM entries').get().n;
    assert.ok(avant.prepare('SELECT COUNT(*) n FROM entry_revisions WHERE entry_id = ?').get(prive.id).n >= 1, 'une version privée existe avant');
    avant.close();

    const cleA = crypto.randomBytes(32);
    const copie = (nom) => { const f = path.join(dir, nom); fs.copyFileSync(prod, f); return f; };
    const a = copie('a.db'), b = copie('b.db'), c = copie('c.db');
    const fichiers = path.join(dir, 'uploads');
    fs.cpSync(srv.ctx.config.uploadsDir, fichiers, { recursive: true });
    const bilan = pseudonymiser(a, cleA, { fichiers });
    pseudonymiser(b, cleA);
    pseudonymiser(c, crypto.randomBytes(32));
    assert.equal(bilan.ok, true);
    assert.equal(bilan.comptes, 2);
    assert.equal(bilan.administrateurs.length, 1);
    assert.match(bilan.administrateurs[0], /^joueur-[0-9a-f]{8}$/);
    assert.ok(bilan.textesPrives >= 2, JSON.stringify(bilan));
    // fichier gardé pour soi : retiré de la copie (et son image floue), nom remplacé ; fichiers cités ou partagés : gardés
    assert.equal(bilan.fichiersPrives, 1, JSON.stringify(bilan));
    assert.equal(fs.existsSync(path.join(fichiers, photo)), false, 'photo privée retirée de la copie');
    assert.equal(fs.existsSync(path.join(fichiers, `${photo}.flou`)), false, 'image floue retirée');
    assert.equal(fs.existsSync(path.join(fichiers, masquee)), true, 'image des joueurs d’une carte partagée gardée');
    assert.equal(fs.existsSync(path.join(fichiers, partagee)), true, 'image partagée gardée');
    assert.equal(fs.existsSync(path.join(srv.ctx.config.uploadsDir, photo)), true, 'les fichiers de la production ne sont pas touchés');

    // 1. aucun nom ni texte d'origine : ni dans les octets du fichier…
    const octets = fs.readFileSync(a).toString('latin1').toLowerCase();
    const utf8 = fs.readFileSync(a).toString('utf8').toLowerCase();
    for (const o of ORIGINAUX) assert.ok(!octets.includes(o) && !utf8.includes(o), `« ${o} » reste dans le fichier`);
    // … ni dans les index de recherche
    const db = new Database(a, { readonly: true });
    for (const mot of ['lilas', 'coffre', 'gwendoline', 'brisefer', 'aldebert', 'quimperle']) {
      assert.equal(db.prepare('SELECT COUNT(*) n FROM entries_fts WHERE entries_fts MATCH ?').get(mot).n, 0, `entries_fts : ${mot}`);
      assert.equal(db.prepare('SELECT COUNT(*) n FROM search_fts WHERE search_fts MATCH ?').get(mot).n, 0, `search_fts : ${mot}`);
    }
    // 2. secrets et sessions vidés, mots de passe inutilisables
    for (const t of TABLES_VIDEES) {
      const existe = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
      if (existe) assert.equal(db.prepare(`SELECT COUNT(*) n FROM "${t}"`).get().n, 0, `${t} vidée`);
    }
    const users = db.prepare('SELECT id, username, display_name, email, pass_hash FROM users ORDER BY id').all();
    for (const u of users) {
      assert.match(u.username, /^joueur-[0-9a-f]{8}$/);
      assert.equal(u.pass_hash, MOT_DE_PASSE_INUTILISABLE);
      assert.equal(verifyPassword('motdepasse-solide', u.pass_hash), false);
      assert.ok(u.email === null || u.email.endsWith('@essai.invalid'));
    }
    // 3. textes partagés gardés (volumes réels), noms remplacés ; textes privés remplacés, forme gardée
    const noms = Object.fromEntries(db.prepare('SELECT id, name FROM assets').all().map((x) => [x.id, x.name]));
    assert.equal(noms[photo].length, 'coffre-lilas.png'.length);
    assert.notEqual(noms[photo], 'coffre-lilas.png');
    assert.equal(noms[masquee], 'carte-masquee.png');
    assert.equal(noms[partagee], 'taverne.png');
    const g = db.prepare('SELECT title, body FROM entries WHERE id = ?').get(groupe.id);
    assert.equal(g.title, 'Taverne du Sanglier');
    const gwen = users.find((u) => g.body.includes(u.display_name));
    assert.ok(gwen, `nom affiché pseudonyme dans le texte partagé : ${g.body}`);
    assert.match(g.body, / a payé la tournée\.$/);
    const p = db.prepare('SELECT title, body FROM entries WHERE id = ?').get(prive.id);
    assert.equal(p.body.length, 'Mon adresse : 12 rue des Lilas, Quimperlé. Code du coffre 4471 (changé).'.length);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM entries').get().n, nbEntrees);
    // 4. déterministe : même clé, même résultat ; irréversible : autre clé, autres pseudonymes, clé absente de la copie
    const vue = (f) => {
      const d = new Database(f, { readonly: true });
      try {
        return JSON.stringify([
          d.prepare('SELECT id, username, display_name, email FROM users ORDER BY id').all(),
          d.prepare('SELECT id, title, body, data FROM entries ORDER BY id').all(),
          d.prepare('SELECT id, body FROM comments ORDER BY id').all(),
        ]);
      } finally { d.close(); }
    };
    assert.equal(vue(a), vue(b));
    assert.notEqual(vue(a), vue(c));
    const brut = fs.readFileSync(a);
    assert.ok(!brut.includes(cleA) && !brut.includes(Buffer.from(cleA.toString('base64'))), 'la clé n’est pas dans la copie');
    db.close();

    // 5. le Grimoire démarre sur la copie pseudonymisée
    const data = path.join(dir, 'essai');
    fs.mkdirSync(data);
    fs.copyFileSync(a, path.join(data, 'grimoire.db'));
    const ctx = createContext(loadConfig({ DATA_DIR: data, PORT: '0', LOG_LEVEL: 'silent', BASE_URL: 'http://127.0.0.1:0', VAPID_AUTO: '0' }));
    const app = await createApp(ctx);
    const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const h = await fetch(`http://127.0.0.1:${server.address().port}/api/health`);
      assert.equal(h.status, 200);
    } finally {
      arreterTaches(ctx); ctx.hub.closeAll(); await new Promise((r) => server.close(r)); server.closeAllConnections?.(); ctx.db.close();
    }

    // 6. ligne de commande : clé créée (600) si demandé, bilan JSON, refus sans clé
    const d = copie('d.db');
    const lignes = [];
    const sortie = { log: (l) => lignes.push(l), error: (l) => lignes.push(l) };
    assert.equal(main(['--base', d, '--cle', path.join(dir, 'absente')], sortie), 1);
    assert.match(lignes.pop(), /introuvable/);
    assert.equal(main(['--base', d, '--cle', path.join(dir, 'cle'), '--creer-cle'], sortie), 0);
    assert.equal(JSON.parse(lignes.pop()).ok, true);
    assert.equal(fs.statSync(path.join(dir, 'cle')).mode & 0o777, 0o600);
  } finally {
    await srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('essai --pseudonymiser : copie pseudonymisée avant tout démarrage, sans le secret ; échec → copie effacée, rien de démarré',
  { skip: process.platform === 'win32' && 'bash (Linux) indisponible', timeout: 60_000 }, async () => {
    const { scriptEssai, shq } = await import('../../scripts/serveur.mjs');
    const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-essai-pseudo-'));
    try {
      const R = path.join(t, 'racine'), E = path.join(t, 'essai'), B = path.join(t, 'sauvegardes'), bin = path.join(t, 'bin');
      const trace = path.join(t, 'trace'), K = path.join(t, 'cles', 'cle');
      for (const d of [path.join(R, 'deploy', 'data'), path.join(B, 'quotidienne'), bin]) fs.mkdirSync(d, { recursive: true });
      const uid = process.getuid?.() ?? 1000, gid = process.getgid?.() ?? 1000;
      fs.writeFileSync(path.join(R, 'deploy', '.env'), `DOMAIN=grimoire.exemple.fr\nBACKUP_DIR=${B}\nAPP_UID=${uid}\nAPP_GID=${gid}\n`);
      fs.writeFileSync(path.join(R, 'deploy', 'Caddyfile'), '{$DOMAIN} {\n}\n');
      fs.writeFileSync(path.join(R, 'deploy', 'lib.sh'), [
        'info() { echo "==> $*"; }', 'ok() { echo "OK   $*"; }', 'warn() { echo "ATTENTION $*" >&2; }', 'die() { echo "ERREUR $*" >&2; exit 1; }',
        'detect_mode() { MODE=docker; }', 'take_lock() { :; }',
        'env_get() { local v; v=$(sed -n "s/^$1=//p" "$R/deploy/.env" | tail -n 1); printf \'%s\' "${v:-${2-}}"; }',
        `compose() { echo "compose $*" >>${shq(trace)}; return 0; }`, '',
      ].join('\n'));
      // faux docker : « run » joue le vrai scripts/pseudonymiser.mjs sur les dossiers montés (/data, /cle)
      fs.writeFileSync(path.join(bin, 'docker'), `#!/bin/bash
echo "docker $*" >>${shq(trace)}
if [[ $1 == run ]]; then
  data='' cle=''
  while (($#)); do
    case $1 in -v) case $2 in *:/data) data=\${2%:/data} ;; *:/cle:ro) cle=\${2%:/cle:ro} ;; esac; shift 2 ;; *) shift ;; esac
  done
  exec node ${shq(path.join(ROOT, 'scripts', 'pseudonymiser.mjs'))} --base "$data/grimoire.db" --cle "$cle" --fichiers "$data/uploads"
fi
[[ $1 == inspect ]] && echo healthy
exit 0
`, { mode: 0o755 });
      // version essayée (3.2 : sait pseudonymiser) et sauvegarde de la production (vraie base SQLite)
      const code = path.join(t, 'v', 'grimoire-v3.2.0');
      for (const d of ['deploy', 'server/lib', 'scripts']) fs.mkdirSync(path.join(code, d), { recursive: true });
      fs.writeFileSync(path.join(code, 'deploy', 'Dockerfile'), 'FROM node\n');
      fs.writeFileSync(path.join(code, 'server', 'lib', 'essai.js'), 'export {};\n');
      fs.writeFileSync(path.join(code, 'scripts', 'pseudonymiser.mjs'), '// présent\n');
      const archive = path.join(t, 'grimoire-v3.2.0.tar.gz');
      assert.equal(spawnSync('tar', ['-czf', archive, '-C', path.join(t, 'v'), 'grimoire-v3.2.0']).status, 0);
      const s = path.join(t, 's');
      fs.mkdirSync(s);
      const db = new Database(path.join(s, 'grimoire.db'));
      db.exec("CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, email TEXT, pass_hash TEXT NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0); INSERT INTO users VALUES ('u1', 'gwendoline', 'Gwendoline Brisefer', 'gwen.brisefer@courriel-test.invalid', 'scrypt$x', 1)");
      db.close();
      fs.writeFileSync(path.join(s, 'secret'), 'secret-de-la-production');
      const sauvegarde = path.join(B, 'quotidienne', 'grimoire-20261209-033000.tar.gz');
      assert.equal(spawnSync('tar', ['-czf', sauvegarde, '-C', s, 'grimoire.db', 'secret']).status, 0);
      const opts = { racine: R, archive, profondeur: 1, adresse: 'essai.grimoire.exemple.fr', version: '3.2.0', dossier: E, pseudo: true };
      const jouer = (texte) => { fs.writeFileSync(trace, ''); return spawnSync('bash', ['-s'], { input: texte, encoding: 'utf8', timeout: 30_000, env: { ...process.env, GRIMOIRE_PSEUDO_CLE: K, PATH: [bin, process.env.PATH].join(path.delimiter) } }); };

      const r = jouer(scriptEssai(opts));
      assert.equal(r.status, 0, r.stderr + r.stdout);
      const bilan = JSON.parse(/^@@ESSAI_PSEUDO (.*)$/m.exec(r.stdout)[1]);
      assert.equal(bilan.ok, true);
      assert.equal(bilan.comptes, 1);
      assert.equal(fs.existsSync(path.join(E, 'data', 'secret')), false, 'le secret de la production n’est pas copié');
      const copie = fs.readFileSync(path.join(E, 'data', 'grimoire.db')).toString('latin1').toLowerCase();
      for (const o of ['gwendoline', 'brisefer', 'courriel-test']) assert.ok(!copie.includes(o), o);
      assert.equal(fs.statSync(K).mode & 0o777, 0o600, 'clé créée sur l’hôte, root seulement');
      assert.match(fs.readFileSync(path.join(E, 'essai.env'), 'utf8'), /^GRIMOIRE_ESSAI_PSEUDO=1$/m);
      const appels = fs.readFileSync(trace, 'utf8').trim().split('\n');
      const iRun = appels.findIndex((l) => l.startsWith('docker run --rm --network none'));
      const iUp = appels.findIndex((l) => l.endsWith('up -d --force-recreate'));
      assert.ok(iRun >= 0 && iUp > iRun, `pseudonymisation avant le démarrage :\n${appels.join('\n')}`);
      assert.ok(appels[iRun].includes(`-v ${K}:/cle:ro`), 'clé montée en lecture seule');
      assert.ok(appels[iRun].includes('--fichiers /data/uploads'), 'fichiers privés retirés de la copie');
      // même clé la fois suivante : mêmes pseudonymes
      const premier = new Database(path.join(E, 'data', 'grimoire.db'), { readonly: true }).prepare('SELECT username FROM users').get().username;
      assert.equal(jouer(scriptEssai(opts)).status, 0);
      assert.equal(new Database(path.join(E, 'data', 'grimoire.db'), { readonly: true }).prepare('SELECT username FROM users').get().username, premier);

      // une base illisible : la copie est effacée, l'essai n'est pas démarré
      fs.writeFileSync(path.join(s, 'grimoire.db'), 'PAS UNE BASE SQLITE');
      assert.equal(spawnSync('tar', ['-czf', sauvegarde, '-C', s, 'grimoire.db']).status, 0);
      const ko = jouer(scriptEssai(opts));
      assert.equal(ko.status, 1);
      assert.match(ko.stderr, /pseudonymisation a échoué/);
      assert.equal(fs.existsSync(path.join(E, 'data')), false, 'copie effacée');
      assert.ok(!fs.readFileSync(trace, 'utf8').includes('up -d'), 'rien de démarré');
      // sans --pseudonymiser, rien ne change (secret copié comme avant) ; une version sans le script est refusée
      assert.doesNotMatch(scriptEssai({ ...opts, pseudo: false }), /^PSEUDO=1$/m);
      fs.rmSync(path.join(code, 'scripts', 'pseudonymiser.mjs'));
      assert.equal(spawnSync('tar', ['-czf', archive, '-C', path.join(t, 'v'), 'grimoire-v3.2.0']).status, 0);
      const ancienne = jouer(scriptEssai(opts));
      assert.equal(ancienne.status, 1);
      assert.match(ancienne.stderr, /ne sait pas pseudonymiser/);
    } finally { fs.rmSync(t, { recursive: true, force: true }); }
  });

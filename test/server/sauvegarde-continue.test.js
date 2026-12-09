// SV2 (3.2) : sauvegarde continue (journal WAL relevé chaque minute, restauration à la minute) et chiffrement des
// copies hors serveur (AES-256-GCM). Joué sur une vraie base SQLite en mode WAL (better-sqlite3), comme l'application.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import Database from 'better-sqlite3';
import {
  enteteWal, tramesValidees, encoderSegment, decoderSegment, releve, faireBase, restaurer, chaines, couverture,
  lireDate, horodatageUtc, instantDe,
} from '../../scripts/continu.mjs';
import {
  nouvelleCle, lireCle, empreinteTexte, chiffrerTampon, dechiffrerTampon, chiffrerFichier, dechiffrerFichier, ErreurChiffre, estChiffre,
} from '../../scripts/chiffre.mjs';

/** Base « de l'application » : mode WAL, sans point de contrôle automatique (les tests le déclenchent exprès). */
function appli() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-continu-'));
  const dbFile = path.join(dir, 'grimoire.db');
  const db = new Database(dbFile);
  db.pragma('journal_mode = WAL');
  db.pragma('wal_autocheckpoint = 0');
  db.exec('CREATE TABLE notes (id INTEGER PRIMARY KEY, texte TEXT)');
  const ajouter = (n, mot) => { const st = db.prepare('INSERT INTO notes (texte) VALUES (?)'); db.transaction(() => { for (let i = 0; i < n; i++) st.run(`${mot} ${i} ${'x'.repeat(200)}`); })(); };
  return { dir, dbFile, db, ajouter, fin: () => { try { db.close(); } catch { /* déjà fermée */ } fs.rmSync(dir, { recursive: true, force: true }); } };
}

/** Ce que fait deploy/continu.sh : copie de départ gzippée dans une chaîne, segments nommés par l'heure du relevé. */
function journal(a) {
  const racine = path.join(a.dir, 'continu');
  let chaine = null;
  let etat = null;
  return {
    racine,
    async base(ms) {
      const b = await faireBase({ dbFile: a.dbFile, destDir: path.join(a.dir, 'backups') });
      chaine = horodatageUtc(ms);
      fs.mkdirSync(path.join(racine, chaine), { recursive: true });
      fs.writeFileSync(path.join(racine, chaine, 'base.db.gz'), zlib.gzipSync(fs.readFileSync(b.file)));
      fs.rmSync(b.file);
      etat = { sel: b.sel, fin: b.fin, mtime: b.mtime };
      return b;
    },
    releve(ms) {
      const r = releve({ dbFile: a.dbFile, etat, maintenant: ms, chaine });
      if (r.rupture) return r;
      if (r.trames.length) fs.writeFileSync(path.join(racine, chaine, `seg-${horodatageUtc(ms)}.gdgw`), encoderSegment(r.meta, r.trames));
      etat = { sel: r.meta.sel, fin: r.meta.fin, mtime: r.meta.mtime };
      return r;
    },
  };
}
const compter = (f) => { const d = new Database(f, { readonly: true }); try { return d.prepare('SELECT COUNT(*) AS n FROM notes').get().n; } finally { d.close(); } };
const T0 = Date.UTC(2026, 11, 9, 13, 0, 0);
const MIN = 60_000;

test('dates : heure du serveur, ISO avec fuseau, horodatage UTC ; date sans heure refusée', () => {
  assert.equal(lireDate('20261209-140500'), Date.UTC(2026, 11, 9, 14, 5, 0));
  assert.equal(lireDate('2026-12-09T14:05:00Z'), Date.UTC(2026, 11, 9, 14, 5, 0));
  assert.equal(lireDate('2026-12-09 15:05+01:00'), Date.UTC(2026, 11, 9, 14, 5, 0));
  assert.equal(lireDate('2026-12-09 14:05'), new Date(2026, 11, 9, 14, 5, 0).getTime());
  assert.throws(() => lireDate('2026-12-09'), /illisible/);
  assert.equal(instantDe(horodatageUtc(T0)), T0);
});

test('journal WAL : en-tête et sommes de contrôle vérifiés, seulement les transactions validées, trame abîmée = arrêt', () => {
  const a = appli();
  try {
    a.ajouter(5, 'un');
    a.ajouter(5, 'deux');
    const wal = fs.readFileSync(`${a.dbFile}-wal`);
    const e = enteteWal(wal);
    assert.ok(e && e.page >= 512);
    const r = tramesValidees(wal);
    assert.ok(r.trames.length >= 2 && r.fin > 32 && r.fin <= wal.length);
    assert.ok(r.trames.at(-1).commit > 0, 'la dernière trame gardée valide une transaction');
    // trame du milieu abîmée : on s'arrête à la dernière transaction intacte avant elle
    const abime = Buffer.from(wal);
    abime[r.fin - 100] ^= 0xff;
    const r2 = tramesValidees(abime);
    assert.ok(r2.fin < r.fin);
    // autre génération (sels) : rupture
    assert.match(tramesValidees(wal, { sel: [e.sel[0] + 1, e.sel[1]], depuis: 32 }).rupture, /recommencé/);
    assert.match(tramesValidees(wal, { sel: e.sel, depuis: wal.length + 4096 + 24 }).rupture, /impossible|plus court/);
    assert.equal(enteteWal(Buffer.alloc(10)), null);
    // segment : aller-retour
    const seg = encoderSegment({ v: 1, page: e.page, depuis: 32, fin: r.fin }, r.trames);
    const d = decoderSegment(seg);
    assert.equal(d.meta.n, r.trames.length);
    assert.deepEqual(d.trames.map((f) => f.pgno), r.trames.map((f) => f.pgno));
    assert.throws(() => decoderSegment(seg.subarray(0, seg.length - 10)), /tronqué/);
  } finally { a.fin(); }
});

test('relevé chaque minute puis restauration à la minute près : chaque date redonne exactement la base de ce moment', async () => {
  const a = appli();
  try {
    a.ajouter(3, 'avant');
    const j = journal(a);
    await j.base(T0);
    const attendu = [[T0, 3]];
    let n = 3;
    for (let m = 1; m <= 5; m++) {
      a.ajouter(m * 7, `minute${m}`);
      n += m * 7;
      if (m === 3) a.db.prepare("UPDATE notes SET texte = 'modifiée' WHERE id = 1").run();
      if (m === 4) { a.db.prepare('DELETE FROM notes WHERE id <= 2').run(); n -= 2; }
      const r = j.releve(T0 + m * MIN);
      assert.ok(!r.rupture, r.rupture);
      attendu.push([T0 + m * MIN, n]);
    }
    // minute sans écriture : aucun segment
    assert.equal(j.releve(T0 + 6 * MIN).trames.length, 0);
    const [c] = chaines(j.racine);
    assert.equal(c.segments.length, 5);
    assert.deepEqual(couverture(j.racine), { chaines: 1, debut: new Date(T0).toISOString(), fin: new Date(T0 + 5 * MIN).toISOString(), segments: 5 });
    for (const [ms, nb] of attendu) {
      const vers = path.join(a.dir, `r-${ms}.db`);
      const r = await restaurer({ dossier: j.racine, a: ms + 30_000, vers });
      assert.equal(r.integrity, 'ok');
      assert.equal(compter(vers), nb, `à ${new Date(ms).toISOString()}`);
      assert.equal(r.jusqua, new Date(ms).toISOString());
    }
    // la dernière restauration est identique, ligne à ligne, à la base vivante
    const vers = path.join(a.dir, 'r-fin.db');
    await restaurer({ dossier: j.racine, a: T0 + 10 * MIN, vers });
    const lignes = (f) => { const d = new Database(f, { readonly: true }); try { return d.prepare('SELECT id, texte FROM notes ORDER BY id').all(); } finally { d.close(); } };
    assert.deepEqual(lignes(vers), a.db.prepare('SELECT id, texte FROM notes ORDER BY id').all());
    await assert.rejects(restaurer({ dossier: j.racine, a: T0 - MIN, vers: path.join(a.dir, 'trop-tot.db') }), /Aucun journal continu/);
    // segment manquant : restauration arrêtée au dernier point continu, et dit pourquoi
    fs.rmSync(c.segments[2].fichier);
    const r = await restaurer({ dossier: j.racine, a: T0 + 10 * MIN, vers: path.join(a.dir, 'trou.db') });
    assert.match(r.arret, /segment manquant/);
    assert.equal(r.jusqua, new Date(T0 + 2 * MIN).toISOString());
  } finally { a.fin(); }
});

test('point de contrôle de SQLite (journal recommencé ou vidé) : rupture, puis nouvelle chaîne qui reprend tout', async () => {
  const a = appli();
  try {
    const j = journal(a);
    a.ajouter(4, 'a');
    await j.base(T0);
    a.ajouter(4, 'b');
    assert.ok(!j.releve(T0 + MIN).rupture);
    a.ajouter(4, 'c');
    a.db.pragma('wal_checkpoint(TRUNCATE)');
    a.ajouter(4, 'd');
    const r = j.releve(T0 + 2 * MIN);
    assert.ok(r.rupture, 'les lignes « c » ont été reportées dans la base sans être relevées');
    await j.base(T0 + 2 * MIN);
    a.ajouter(4, 'e');
    assert.ok(!j.releve(T0 + 3 * MIN).rupture);
    assert.equal(chaines(j.racine).length, 2);
    const vers = path.join(a.dir, 'r.db');
    assert.equal((await restaurer({ dossier: j.racine, a: T0 + MIN + 1, vers })).chaine, horodatageUtc(T0));
    assert.equal(compter(vers), 8);
    assert.equal((await restaurer({ dossier: j.racine, a: T0 + 3 * MIN, vers })).chaine, horodatageUtc(T0 + 2 * MIN));
    assert.equal(compter(vers), 20);
    // journal vidé par un point de contrôle qui a écrit dans la base : nouvelle chaîne, par prudence
    a.db.pragma('wal_checkpoint(TRUNCATE)');
    const r2 = j.releve(T0 + 4 * MIN);
    assert.ok(r2.rupture, 'le point de contrôle a écrit les dernières pages relevées dans la base : prudence, nouvelle chaîne');
    await j.base(T0 + 4 * MIN);
    assert.equal(j.releve(T0 + 5 * MIN).trames.length, 0);
    a.ajouter(2, 'f');
    assert.ok(!j.releve(T0 + 6 * MIN).rupture, 'journal recréé sans point de contrôle entre-temps : suite de la chaîne');
    assert.equal((await restaurer({ dossier: j.racine, a: T0 + 6 * MIN, vers })).segments, 1);
    assert.equal(compter(vers), 22);
  } finally { a.fin(); }
});

test('chiffrement AES-256-GCM : aller-retour, mauvaise clé refusée, fichier modifié refusé, clé jamais dans le fichier', async () => {
  const cle = lireCle(nouvelleCle());
  assert.equal(cle.length, 32);
  assert.deepEqual(lireCle(cle.toString('hex')), cle);
  assert.throws(() => lireCle('trop-court'), ErreurChiffre);
  const clair = crypto.randomBytes(100_000);
  const c = chiffrerTampon(clair, cle);
  assert.ok(estChiffre(c));
  assert.deepEqual(dechiffrerTampon(c, cle), clair);
  assert.ok(!c.includes(cle) && !c.includes(Buffer.from(cle.toString('base64'))), 'la clé n’est pas dans la copie');
  const autre = lireCle(nouvelleCle());
  assert.throws(() => dechiffrerTampon(c, autre), (e) => e instanceof ErreurChiffre && e.message.includes(empreinteTexte(autre)) && !e.message.includes(cle.toString('base64')));
  const modifie = Buffer.from(c);
  modifie[100] ^= 1;
  assert.throws(() => dechiffrerTampon(modifie, cle), /abîmée ou modifiée/);
  // en flux (archives volumineuses), y compris un fichier vide
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-chiffre-'));
  try {
    for (const taille of [0, 1, 3 * 1024 * 1024 + 7]) {
      const src = path.join(dir, `a-${taille}`);
      const donnees = crypto.randomBytes(taille);
      fs.writeFileSync(src, donnees);
      await chiffrerFichier(src, `${src}.chiffre`, cle);
      assert.deepEqual(dechiffrerTampon(fs.readFileSync(`${src}.chiffre`), cle), donnees);
      await dechiffrerFichier(`${src}.chiffre`, `${src}.clair`, cle);
      assert.deepEqual(fs.readFileSync(`${src}.clair`), donnees);
      await assert.rejects(dechiffrerFichier(`${src}.chiffre`, `${src}.faux`, autre), ErreurChiffre);
      assert.ok(!fs.existsSync(`${src}.faux`) && !fs.existsSync(`${src}.faux.part`), 'rien n’est gardé avec une mauvaise clé');
    }
    const gros = path.join(dir, `a-${3 * 1024 * 1024 + 7}.chiffre`);
    const t = fs.readFileSync(gros);
    t[t.length - 1000] ^= 1;
    fs.writeFileSync(gros, t);
    await assert.rejects(dechiffrerFichier(gros, path.join(dir, 'x'), cle), /abîmée ou modifiée/);
    assert.ok(!fs.existsSync(path.join(dir, 'x')));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('chiffre.mjs dechiffrer (ligne de commande) : bonne clé, mauvaise clé, fichier existant jamais écrasé', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-dechiffrer-'));
  try {
    const cleTexte = nouvelleCle();
    fs.writeFileSync(path.join(dir, 'cle'), `${cleTexte}\n`, { mode: 0o600 });
    fs.writeFileSync(path.join(dir, 'autre'), `${nouvelleCle()}\n`, { mode: 0o600 });
    const donnees = crypto.randomBytes(70000);
    const src = path.join(dir, 'grimoire-20261209-033000.tar.gz');
    fs.writeFileSync(src, donnees);
    await chiffrerFichier(src, `${src}.chiffre`, lireCle(cleTexte));
    fs.rmSync(src);
    const { main } = await import('../../scripts/chiffre.mjs');
    const sortie = () => { const o = { lignes: [], log: (l) => o.lignes.push(l), error: (l) => o.lignes.push(l) }; return o; };
    let s = sortie();
    assert.equal(await main(['dechiffrer', `${src}.chiffre`, '--cle', path.join(dir, 'autre')], s), 1);
    assert.match(s.lignes.join(' '), /autre clé/);
    assert.ok(!fs.existsSync(src), 'rien n’est écrit avec une mauvaise clé');
    s = sortie();
    assert.equal(await main(['dechiffrer', `${src}.chiffre`, '--cle', path.join(dir, 'cle')], s), 0, s.lignes.join(' '));
    assert.deepEqual(fs.readFileSync(src), donnees);
    assert.ok(!s.lignes.join(' ').includes(cleTexte), 'la clé n’est jamais affichée');
    s = sortie();
    assert.equal(await main(['dechiffrer', `${src}.chiffre`, '--cle', path.join(dir, 'cle')], s), 2, 'un fichier existant n’est pas écrasé');
    assert.equal(await main(['dechiffrer'], sortie()), 2);
    assert.equal(await main(['dechiffrer', path.join(dir, 'absent.chiffre'), '--cle', path.join(dir, 'cle')], sortie()), 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('journal continu chiffré sur l’ordinateur : restauration avec la clé, refusée sans elle', async () => {
  const a = appli();
  try {
    const j = journal(a);
    a.ajouter(3, 'a');
    await j.base(T0);
    a.ajouter(3, 'b');
    j.releve(T0 + MIN);
    const cle = lireCle(nouvelleCle());
    for (const c of chaines(j.racine)) {
      for (const f of [c.base, ...c.segments.map((s) => s.fichier)]) { fs.writeFileSync(`${f}.chiffre`, chiffrerTampon(fs.readFileSync(f), cle)); fs.rmSync(f); }
    }
    const vers = path.join(a.dir, 'r.db');
    await assert.rejects(restaurer({ dossier: j.racine, a: T0 + MIN, vers }), /clé/);
    const r = await restaurer({ dossier: j.racine, a: T0 + MIN, vers, cle });
    assert.equal(r.segments, 1);
    assert.equal(compter(vers), 6);
  } finally { a.fin(); }
});

test('ouvrirSauvegarde (point de contact AD3) : archive, base gzippée, copie chiffrée ; lecture seule, original intact, tout effacé à la fermeture', async () => {
  const { ouvrirSauvegarde } = await import('../../server/services/backups.js');
  const { writeTarGz } = await import('../../server/lib/tar.js');
  const a = appli();
  try {
    a.ajouter(25, 'archive');
    const b = await faireBase({ dbFile: a.dbFile, destDir: path.join(a.dir, 'backups') });
    assert.ok(b.ok, JSON.stringify(b));
    const tarGz = path.join(a.dir, 'grimoire-20261209-020000.tar.gz');
    await writeTarGz(tarGz, [{ name: 'MANIFEST.txt', data: 'essai\n' }, { name: 'grimoire.db', file: b.file }, { name: 'secret', data: 'ne-pas-lire' }]);
    const dbGz = path.join(a.dir, 'grimoire-20261209-020000.db.gz');
    fs.writeFileSync(dbGz, zlib.gzipSync(fs.readFileSync(b.file)));
    const cle = nouvelleCle();
    await chiffrerFichier(tarGz, `${tarGz}.chiffre`, lireCle(cle));
    const empreinte = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
    const avant = [tarGz, dbGz, `${tarGz}.chiffre`].map(empreinte);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-ouvrir-'));
    for (const [f, o] of [[tarGz, {}], [dbGz, {}], [b.file, {}], [`${tarGz}.chiffre`, { cle }]]) {
      const s = await ouvrirSauvegarde(f, { ...o, dossierTemp: tmp });
      assert.equal(s.db.prepare('SELECT count(*) AS n FROM notes').get().n, 25, f);
      assert.throws(() => s.db.prepare('DELETE FROM notes').run(), /readonly/i, 'lecture seule');
      s.fermer();
      assert.deepEqual(fs.readdirSync(tmp), [], 'rien ne reste après fermer()');
    }
    await assert.rejects(ouvrirSauvegarde(`${tarGz}.chiffre`, { dossierTemp: tmp }), /clé/);
    await assert.rejects(ouvrirSauvegarde(`${tarGz}.chiffre`, { cle: nouvelleCle(), dossierTemp: tmp }));
    const sansBase = path.join(a.dir, 'grimoire-20261209-030000.tar.gz');
    await writeTarGz(sansBase, [{ name: 'MANIFEST.txt', data: 'x' }]);
    await assert.rejects(ouvrirSauvegarde(sansBase, { dossierTemp: tmp }), /sans grimoire\.db/);
    assert.deepEqual(fs.readdirSync(tmp), [], 'rien ne reste après un échec');
    assert.deepEqual([tarGz, dbGz, `${tarGz}.chiffre`].map(empreinte), avant, 'fichiers d’origine intacts');
    fs.rmSync(tmp, { recursive: true, force: true });
  } finally { a.fin(); }
});

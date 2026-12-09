// AD2 (3.2) : page « Mise à jour » de l'administration, côté serveur (server/services/maj.js) : repère de deploy/update.sh
// nettoyé, notes de version lues dans le vrai docs/CHANGELOG*.md, mise à jour en cours, fenêtre de retour, commandes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanMajEtat, writeMajEtat, readMajEtat, sectionVersion, comparerVersions, overview } from '../../server/services/maj.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('repère de mise à jour : nettoyé (phase connue, chemins et versions contrôlés, rien d’autre gardé)', () => {
  assert.throws(() => cleanMajEtat({ phase: 'debut' }), /illisible/);
  assert.throws(() => cleanMajEtat({ date: '2026-12-09T03:00:00Z', phase: 'rm -rf' }), /illisible/);
  const m = cleanMajEtat({
    date: '2026-12-09T03:00:00Z', phase: 'fenetre', racine: '/opt/grimoire', versionAvant: '3.1.0', versionNouvelle: '3.2.0<script>',
    fin: 1796786400, sauvegarde: '/var/backups/grimoire/manuelle/../../etc/shadow', archive: '/home/x/grimoire-v3.2.0.tar.gz', secret: 'non',
  });
  assert.equal(m.racine, '/opt/grimoire');
  assert.equal(m.versionAvant, '3.1.0');
  assert.equal(m.versionNouvelle, null, 'version inattendue jetée');
  assert.equal(m.sauvegarde, null, 'chemin avec « .. » jeté');
  assert.equal(m.archive, 'grimoire-v3.2.0.tar.gz', 'seulement le nom');
  assert.equal(m.fin, new Date(1796786400 * 1000).toISOString());
  assert.ok(!('secret' in m));
});

test('notes de version : section du vrai journal des changements (FR et EN), version absente → null', () => {
  const fr = fs.readFileSync(path.join(ROOT, 'docs', 'CHANGELOG.md'), 'utf8');
  const en = fs.readFileSync(path.join(ROOT, 'docs', 'CHANGELOG.en.md'), 'utf8');
  const s = sectionVersion(fr, '3.1.0');
  assert.match(s, /^## 3\.1\.0 \(/);
  assert.ok(!s.includes('## 3.0.1'), 's’arrête à la version précédente');
  assert.match(sectionVersion(en, '3.0.1'), /^## 3\.0\.1 \(8 December 2026\)/);
  assert.equal(sectionVersion(fr, '9.9.9'), null);
  assert.equal(sectionVersion(fr, '3.1'), null, 'pas de correspondance partielle');
  assert.equal(comparerVersions('3.10.0', '3.9.9'), 1);
  assert.equal(comparerVersions('3.2.0', '3.2.0'), 0);
  assert.equal(comparerVersions('3.1.9', '3.2.0'), -1);
});

test('page : mise à jour en cours, fenêtre de retour (commande de retour), terminée ; commandes exactes ; chemins Docker', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-maj-'));
  try {
    const docker = { config: { dataDir: '/data', backupsDir: path.join(d, 'backups') }, version: '3.1.0' };
    let o = overview(docker);
    assert.equal(o.etat, null);
    assert.deepEqual(o.archives, []);
    assert.equal(o.depot, '/opt/grimoire/deploy/data/maj', 'données vues de l’hôte avec Docker');
    assert.equal(o.commandes.retour, 'sudo /opt/grimoire/deploy/update.sh --retour');
    assert.equal(o.commandes.restaurer, null);
    const maintenant = Date.now();
    writeMajEtat(docker.config, { date: new Date(maintenant - 60_000).toISOString(), phase: 'construction', racine: '/srv/grimoire', versionAvant: '3.1.0', versionNouvelle: '3.2.0', sauvegarde: '/var/backups/grimoire/manuelle/grimoire-20261209-030000.tar.gz' });
    o = overview(docker);
    assert.equal(o.etat.phase, 'construction');
    assert.equal(o.etat.enCours, true);
    assert.equal(o.etat.fenetre, false);
    assert.equal(o.depot, '/srv/grimoire/deploy/data/maj', 'racine lue dans le repère');
    assert.equal(o.commandes.restaurer, 'sudo /srv/grimoire/deploy/restore.sh /var/backups/grimoire/manuelle/grimoire-20261209-030000.tar.gz');
    writeMajEtat(docker.config, { date: new Date(maintenant).toISOString(), phase: 'fenetre', racine: '/srv/grimoire', fin: Math.floor(maintenant / 1000) + 600 });
    o = overview(docker);
    assert.equal(o.etat.fenetre, true);
    assert.equal(o.commandes.retour, 'sudo /srv/grimoire/deploy/update.sh --retour');
    writeMajEtat(docker.config, { date: new Date(maintenant).toISOString(), phase: 'termine', racine: '/srv/grimoire' });
    o = overview(docker);
    assert.equal(o.etat.enCours, false);
    assert.equal(o.etat.fenetre, false);
    // repère abîmé : ignoré
    fs.writeFileSync(path.join(d, 'backups', 'maj-etat.json'), '{"phase":');
    assert.equal(readMajEtat(docker.config), null);
    const natif = overview({ config: { dataDir: path.join(d, 'donnees'), backupsDir: path.join(d, 'backups') }, version: '3.1.0' });
    assert.equal(natif.depot, `${path.join(d, 'donnees')}/maj`);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('GET /api/admin/maj (administrateur seulement) et point « hôte » du bilan de santé après un durcir --verifier', async () => {
  const { startServer, party } = await import('./helpers.js');
  const { writeHote } = await import('../../server/services/hote.js');
  const { writeTarGz } = await import('../../server/lib/tar.js');
  const srv = await startServer();
  try {
    const P = await party(srv);
    assert.equal((await srv.client().get('/api/admin/maj')).status, 401);
    assert.equal((await P.julien.get('/api/admin/maj')).status, 403, 'un joueur ne voit pas la page');
    let r = await P.gm.get('/api/admin/maj');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.archives, []);
    assert.equal(r.body.enService, srv.ctx.version || null);
    // une archive déposée (comme « serveur.mjs deposer ») : version, notes, commande
    const dir = path.join(srv.ctx.config.dataDir, 'maj');
    fs.mkdirSync(dir, { recursive: true });
    await writeTarGz(path.join(dir, 'grimoire-v9.0.0.tar.gz'), [
      { name: 'grimoire-v9.0.0/package.json', data: JSON.stringify({ name: 'grimoire-de-la-guilde', version: '9.0.0' }) },
      { name: 'grimoire-v9.0.0/docs/CHANGELOG.md', data: '# Journal\n\n## 9.0.0 (1er janvier 2027)\n\n- Nouveauté <img src=x onerror=alert(1)>.\n' },
    ]);
    r = await P.gm.get('/api/admin/maj');
    assert.equal(r.body.archives.length, 1);
    assert.equal(r.body.archives[0].version, '9.0.0');
    assert.match(r.body.archives[0].commande, /^sudo \/opt\/grimoire\/deploy\/update\.sh --archive .*\/maj\/grimoire-v9\.0\.0\.tar\.gz$/);
    assert.match(r.body.archives[0].notes, /Nouveauté/, 'texte brut : échappé par le client');
    // bilan de santé : rien tant que durcir n'a pas tourné, puis le point « hôte »
    let h = await P.gm.get('/api/admin/health');
    assert.ok(!h.body.checks.some((c) => c.id === 'hote'));
    writeHote(srv.ctx.config, { date: new Date().toISOString(), majAuto: 1, pareFeu: 0, pareFeuEnTrop: '', sshProtection: 1, motDePasseSsh: 'no', imageAgeJours: 3, redemarrageRequis: 0, imageHebdo: 0, aCorriger: 1 });
    h = await P.gm.get('/api/admin/health');
    const p = h.body.checks.find((c) => c.id === 'hote');
    assert.equal(p.level, 'warn');
    assert.match(p.text, /pare-feu/);
    assert.match(p.fix, /durcir/);
  } finally { await srv.close(); }
});

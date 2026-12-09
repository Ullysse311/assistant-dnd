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

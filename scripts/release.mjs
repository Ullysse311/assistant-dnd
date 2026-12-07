#!/usr/bin/env node
// Prépare le dossier d'une version stable (<dossier>/vX.Y/) à partir d'une étiquette git :
//   node scripts/release.mjs v1.2.0 [--out dossier] [--notes NOTES.md]   (dossier par défaut : grimoire-versions dans le dossier temporaire)
// Contenu : grimoire-vX.Y.Z-source.zip et grimoire-vX.Y.Z.tar.gz (git archive ; le .tar.gz pour update.sh --archive), grimoire-historique.bundle (tout l'historique),
// guides/ (déploiement, joueur, connecteur Claude, FR et EN) et NOTES_DE_VERSION.md (fourni, sinon la section
// correspondante de docs/CHANGELOG.md). N'écrit rien dans le dépôt.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { RULESETS } from '../shared/rulesets.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GUIDES = ['GUIDE_DEPLOIEMENT.md', 'DEPLOYMENT_GUIDE.en.md', 'CONNECTEUR_CLAUDE.md', 'CONNECTOR_CLAUDE.en.md', 'GUIDE_JOUEUR.md', 'PLAYER_GUIDE.en.md', 'GUIDE_MJ.md', 'GM_GUIDE.en.md'];

const { values: o, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' }, notes: { type: 'string' } } });
const tag = positionals[0];
if (!/^v\d+\.\d+\.\d+$/.test(tag || '')) { console.error('Utilisation : node scripts/release.mjs vX.Y.Z [--out dossier] [--notes fichier]'); process.exit(2); }
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
try { git('rev-parse', '--verify', `${tag}^{commit}`); } catch { console.error(`Étiquette ${tag} introuvable (git tag ${tag}).`); process.exit(1); }
const version = tag.slice(1);
const short = tag.replace(/\.\d+$/, '');
const dir = path.join(path.resolve(o.out || path.join(os.tmpdir(), 'grimoire-versions')), short);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(path.join(dir, 'guides'), { recursive: true });

git('archive', '--format=zip', `--prefix=grimoire-v${version}/`, '-o', path.join(dir, `grimoire-v${version}-source.zip`), tag);
// la même chose en .tar.gz : c'est ce que prend la mise à jour du serveur (deploy/update.sh --archive)
git('archive', '--format=tar.gz', `--prefix=grimoire-v${version}/`, '-o', path.join(dir, `grimoire-v${version}.tar.gz`), tag);
git('bundle', 'create', path.join(dir, 'grimoire-historique.bundle'), '--all');
for (const g of GUIDES) {
  const txt = git('show', `${tag}:docs/${g}`);
  fs.writeFileSync(path.join(dir, 'guides', g), txt + '\n');
}
// attribution officielle de chaque version de règles livrée, mot pour mot (jamais une autre mention de l'éditeur)
const REGLES = Object.values(RULESETS).map((r) => `- ${r.short} (${r.license}) : ${String(r.attribution).replace(/\s*\n\s*\n\s*/g, ' ')}`).join('\n');
let notes;
if (o.notes) notes = fs.readFileSync(path.resolve(o.notes), 'utf8');
else {
  const log = git('show', `${tag}:docs/CHANGELOG.md`);
  const m = new RegExp(`^## ${version.replace(/\./g, '\\.')}[^\\n]*\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm').exec(log);
  notes = `# Grimoire de la Guilde — v${version}\n\n${m ? m[1].trim() : '(voir docs/CHANGELOG.md)'}\n\n## Contenu du dossier\n- \`grimoire-v${version}-source.zip\` : le code de cette version.\n- \`grimoire-v${version}.tar.gz\` : le même code, pour la mise à jour du serveur (\`sudo deploy/update.sh --archive grimoire-v${version}.tar.gz\`).\n- \`grimoire-historique.bundle\` : tout l'historique git (\`git clone grimoire-historique.bundle grimoire\`).\n- \`guides/\` : déploiement, guide du joueur, guide du MJ, connecteur Claude (FR et EN).\n\nContenu de règles (attributions officielles, en anglais) :\n${REGLES}\n\nAucune marque, aucun logo ni illustration de l'éditeur.\n`;
}
fs.writeFileSync(path.join(dir, 'NOTES_DE_VERSION.md'), notes);
const list = [];
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else list.push(`${String(fs.statSync(p).size).padStart(9)}  ${path.relative(dir, p)}`); } };
walk(dir);
console.log(`Version ${version} prête dans ${dir}\n${list.join('\n')}`);

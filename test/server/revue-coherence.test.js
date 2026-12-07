// Revue serveur (2.10) : listes de types tenues à la main dans plusieurs fichiers, alignées sur services/entries.js
// (un type ajouté sans y penser finissait dans « Divers » de l'export Markdown ou sans nom dans le connecteur).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TYPES } from '../../server/services/entries.js';
import { FOLDERS_FR, FOLDERS_EN } from '../../server/services/exporter.js';
import { TEXT } from '../../server/mcp/i18n.js';

test('chaque type d’entrée a son dossier dans l’export Markdown (fr, en) et son nom dans le connecteur', () => {
  for (const t of TYPES) {
    assert.ok(FOLDERS_FR[t], `dossier fr manquant : ${t}`);
    assert.ok(FOLDERS_EN[t], `dossier en manquant : ${t}`);
    assert.ok(TEXT.fr.types[t], `nom fr manquant (connecteur) : ${t}`);
    assert.ok(TEXT.en.types[t], `nom en manquant (connecteur) : ${t}`);
  }
  for (const m of [FOLDERS_FR, FOLDERS_EN, TEXT.fr.types, TEXT.en.types]) {
    for (const k of Object.keys(m)) assert.ok(TYPES.includes(k), `type inconnu : ${k}`);
  }
});

test('chaque avis envoyé par le serveur a son titre en français et en anglais ; ceux des modules existent', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { render } = await import('../../server/services/notifications.js');
  const { MODULES } = await import('../../shared/modules.js');
  const root = path.resolve(import.meta.dirname, '../../server');
  const kinds = new Set();
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (f.name.endsWith('.js')) for (const m of fs.readFileSync(p, 'utf8').matchAll(/notify(?:User|Members)\([^;]*?'([a-z_]+)'/g)) kinds.add(m[1]); } };
  walk(root);
  assert.ok(kinds.size > 20, `${kinds.size} avis trouvés`);
  for (const m of MODULES) for (const k of m.notifs) kinds.add(k);
  for (const k of kinds) for (const lang of ['fr', 'en']) assert.notEqual(render(k, {}, lang).title, 'Grimoire', `${k} (${lang})`);
});

test('chaque outil rangé dans un module du catalogue existe dans le connecteur', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { MODULES } = await import('../../shared/modules.js');
  const dir = path.resolve(import.meta.dirname, '../../server/mcp');
  const src = fs.readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  const tools = new Set([...src.matchAll(/\btool\('([a-z_]+)'/g)].map((m) => m[1]));
  assert.ok(tools.size > 40, `${tools.size} outils`);
  for (const m of MODULES) for (const t of m.tools) assert.ok(tools.has(t), `${m.id} : outil ${t} inconnu du connecteur`);
});

// Documentation des développeurs (revue docs, 2.10) : docs/ARCHITECTURE.md, docs/API.md et CLAUDE.md suivent le code
// (types d'entrées, types réservés au MJ, migrations, prochaine migration libre).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TYPES } from '../../server/services/entries.js';
import { GM_ONLY_TYPES } from '../../server/lib/perms.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const ARCHI = read('docs/ARCHITECTURE.md');
const MIGRATIONS = fs.readdirSync(path.join(ROOT, 'server/db/migrations')).filter((f) => /^\d{3}_.+\.sql$/.test(f)).sort();
const num = (f) => f.slice(0, 3);

test('ARCHITECTURE.md et API.md : la liste des types d’entrées est celle du serveur, types réservés au MJ compris', () => {
  const m = ARCHI.match(/^\s*- types : `([^`]+)`/m);
  assert.ok(m, 'ligne « - types : `…` » du modèle de données');
  assert.deepEqual(m[1].split(/,\s*/), TYPES);
  for (const t of GM_ONLY_TYPES) assert.match(ARCHI, new RegExp(`\`${t}\``), `type réservé au MJ ${t}`);
  assert.match(ARCHI, /GM_ONLY_TYPES/);
  const api = read('docs/API.md').match(/^Types : `([^`]+)`/m);
  assert.ok(api, 'ligne « Types : `…` » de docs/API.md');
  assert.deepEqual(api[1].split(/,\s*/), TYPES, 'docs/API.md, section Entrées');
});

test('ARCHITECTURE.md cite chaque migration ; CLAUDE.md donne la dernière et la prochaine libre', () => {
  for (const f of MIGRATIONS.slice(1)) assert.match(ARCHI, new RegExp(`(?<!\\d)${num(f)}(?!\\d)`), `migration ${f} absente de docs/ARCHITECTURE.md`);
  const last = num(MIGRATIONS.at(-1));
  const next = String(Number(last) + 1).padStart(3, '0');
  const claude = read('CLAUDE.md');
  assert.match(claude, new RegExp(`migrations 001 à ${last} existent`), `CLAUDE.md : « Les migrations 001 à ${last} existent »`);
  assert.match(claude, new RegExp(`prochaine libre est \`${next}\``), `CLAUDE.md : « la prochaine libre est \`${next}\` »`);
});

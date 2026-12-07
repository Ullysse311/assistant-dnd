// Documentation des réglages (revue docs, 2.10) : chaque variable d'environnement lue par le serveur est décrite dans
// docs/ARCHITECTURE.md, dans les deux guides de déploiement et dans deploy/.env.example ; chaque réglage de
// deploy/.env.example est dans les deux guides ; les valeurs par défaut écrites dans les tableaux sont celles du code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../../server/config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const DOCS = {
  'docs/ARCHITECTURE.md': read('docs/ARCHITECTURE.md'),
  'docs/GUIDE_DEPLOIEMENT.md': read('docs/GUIDE_DEPLOIEMENT.md'),
  'docs/DEPLOYMENT_GUIDE.en.md': read('docs/DEPLOYMENT_GUIDE.en.md'),
};
const ENV_EXAMPLE = read('deploy/.env.example');

/** Variables lues par le serveur : env.NOM (server/config.js) et process.env.NOM (ailleurs dans server/). */
function serverVars() {
  const out = new Set();
  for (const f of walk(path.join(ROOT, 'server')).filter((x) => x.endsWith('.js'))) {
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/\benv\.([A-Z][A-Z0-9_]{2,})\b/g)) out.add(m[1]);
  }
  return [...out].sort();
}
/** Réglages de deploy/.env.example (lignes « NOM=… », commentées ou non). */
const exampleVars = () => [...new Set([...ENV_EXAMPLE.matchAll(/^#?\s?([A-Z][A-Z0-9_]{2,})=/gm)].map((m) => m[1]))].sort();
const mentions = (text, name) => new RegExp('`' + name + '[`=]').test(text);

test('chaque variable lue par le serveur est décrite dans ARCHITECTURE.md, les guides de déploiement et .env.example', () => {
  const vars = serverVars();
  assert.ok(vars.length >= 25 && vars.includes('SMTP_URL') && vars.includes('AI_PER_HOUR'), `variables trouvées : ${vars.join(', ')}`);
  const examples = new Set(exampleVars());
  for (const v of vars) {
    for (const [file, text] of Object.entries(DOCS)) assert.ok(mentions(text, v), `${v} absent de ${file}`);
    assert.ok(examples.has(v), `${v} absent de deploy/.env.example`);
  }
});

test('chaque réglage de deploy/.env.example est décrit dans les deux guides de déploiement', () => {
  const vars = exampleVars();
  assert.ok(vars.includes('DOMAIN') && vars.includes('HEALTHCHECK_PING_URL'));
  for (const v of vars) {
    for (const file of ['docs/GUIDE_DEPLOIEMENT.md', 'docs/DEPLOYMENT_GUIDE.en.md']) assert.ok(mentions(DOCS[file], v), `${v} absent de ${file}`);
  }
});

test('valeurs par défaut des tableaux de réglages = valeurs du code', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gdg-envdoc-'));
  try {
    const c = loadConfig({ DATA_DIR: dir, VAPID_AUTO: '0' });
    const defaults = {
      PORT: c.port, MAX_UPLOAD_MB: c.maxUploadMb, MAX_AUDIO_MB: c.maxAudioMb, MAX_CAMPAIGN_IMPORT_MB: c.campaignImportMaxMb,
      SESSION_DAYS: c.sessionDays, LOGIN_RATE_LIMIT: c.loginRateLimit, LOGIN_ACCOUNT_LIMIT: c.loginAccountLimit,
      LOGIN_ACCOUNT_SPACING: c.loginAccountSpacing, KEEP_APP_BACKUPS: c.appBackupsKeep, ALERTS_EVERY_MIN: c.alertsEveryMin,
      AI_MODEL: c.aiModel, AI_MODEL_FAST: c.aiModelFast,
    };
    for (const [file, text] of Object.entries(DOCS)) {
      // lignes de tableau « | `A` / `B` | va / vb | … » : chaque variable reçoit sa valeur
      const table = new Map();
      for (const line of text.split('\n')) {
        const m = /^\|\s*((?:`[A-Z0-9_]+`(?:\s*\/\s*)?)+)\s*\|\s*([^|]+?)\s*\|/.exec(line);
        if (!m) continue;
        const names = [...m[1].matchAll(/`([A-Z0-9_]+)`/g)].map((x) => x[1]);
        const vals = m[2].split(/\s+\/\s+/).map((x) => x.replace(/`/g, '').trim());
        names.forEach((n, i) => { if (!table.has(n)) table.set(n, vals.length === names.length ? vals[i] : null); });
      }
      for (const [name, value] of Object.entries(defaults)) {
        if (!table.has(name) || table.get(name) == null) continue;
        assert.equal(table.get(name), String(value), `${file} : défaut de ${name}`);
      }
      if (file !== 'docs/ARCHITECTURE.md') for (const name of ['MAX_AUDIO_MB', 'KEEP_APP_BACKUPS', 'SESSION_DAYS', 'AI_PER_HOUR']) assert.ok(table.has(name), `${file} : ${name} dans le tableau des réglages`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

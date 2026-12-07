// BK10 (2.13) : moteur de règles incrémental sur la VRAIE base de démo (scripts/dev-seed.mjs) : chaque fiche de la base,
// puis une suite de gestes appliqués par le serveur (characters.applyAction, comme à la table) : après chacun, la fiche
// enregistrée donne exactement le même résultat avec la mémoire (derive) et par le calcul complet (deriveDirect).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../../server/config.js';
import { createContext } from '../../server/app.js';
import * as characters from '../../server/services/characters.js';
import { actorFor } from '../../server/lib/perms.js';
import * as R from '../../shared/rules/index.js';

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('base de démo : chaque fiche, puis des gestes appliqués par le serveur — mémoire = calcul complet', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-moteur-'));
  try {
    const seed = spawnSync(process.execPath, ['scripts/dev-seed.mjs', '--reset'], { cwd: racine, env: { ...process.env, DATA_DIR: dir, LOG_LEVEL: 'silent' }, encoding: 'utf8' });
    assert.equal(seed.status, 0, seed.stderr);
    const ctx = createContext(loadConfig({ DATA_DIR: dir, LOG_LEVEL: 'silent', PORT: '0', BASE_URL: 'http://127.0.0.1:0', VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '' }));
    try {
      const lire = (id) => JSON.parse(ctx.db.prepare('SELECT sheet FROM characters WHERE id = ?').get(id).sheet);
      const meme = (sheet, quoi) => {
        const ref = R.deriveDirect(sheet);
        const a = R.derive(sheet);
        assert.deepStrictEqual(a, ref, quoi);
        assert.equal(JSON.stringify(a), JSON.stringify(ref), `${quoi} (ordre des clés)`);
        assert.deepStrictEqual(R.derive(sheet), ref, `${quoi} (repris)`);
      };
      const persos = ctx.db.prepare('SELECT id, name, owner_id, campaign_id FROM characters ORDER BY name').all();
      assert.ok(persos.length >= 3, `${persos.length} personnages dans la démo`);
      const gestes = [
        ['damage', { amount: 6 }], ['condition', { id: 'frightened' }], ['tempHp', { amount: 4 }], ['heal', { amount: 3 }],
        ['money', { amount: 12, unit: 'gp' }], ['itemAdd', { name: 'Torche', nameEn: 'Torch', qty: 2 }], ['useSlot', { level: 1 }],
        ['condition', { id: 'frightened', on: false }], ['shortRest', { count: 1 }], ['xp', { amount: 150, reason: 'essai' }],
        ['exhaustion', { delta: 1 }], ['longRest', {}],
      ];
      let appliques = 0;
      for (const p of persos) {
        meme(lire(p.id), p.name);
        const owner = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(p.owner_id);
        const acteur = actorFor(ctx, { ...owner, id: owner.id }, p.campaign_id);
        for (const [action, args] of gestes) {
          try { await characters.applyAction(ctx, acteur, p.id, action, args); } catch (e) { if (/** @type {any} */ (e).status === 400) continue; throw e; }
          appliques++;
          meme(lire(p.id), `${p.name} après ${action}`);
        }
      }
      assert.ok(appliques >= persos.length * 8, `${appliques} gestes appliqués`);
    } finally { ctx.hub?.closeAll?.(); ctx.db.close(); }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

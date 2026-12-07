// La Forge (docs/FORGE.md) : l'inventaire des éléments du code (test/forge/lib/inventaire.mjs) trouve ce que le code déclare.
// Les planchers sont les chiffres de la version 2.11.0 ; un élément retiré exprès fait baisser le plancher dans ce fichier.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inventaire, GENRES, genreDe } from '../forge/lib/inventaire.mjs';
import { TYPES } from '../../server/services/entries.js';
import { MODULES } from '../../shared/modules.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PLANCHERS = { route: 330, outil: 59, prompt: 5, ecran: 56, action: 71, type: 39, module: 19, aide: 82 };
let inv;
before(async () => { inv = await inventaire(ROOT); });

test('inventaire : chaque genre d’élément au moins aux chiffres connus, clés uniques et bien formées', () => {
  assert.deepEqual(Object.keys(inv.chiffres), GENRES);
  for (const g of GENRES) assert.ok(inv.chiffres[g] >= PLANCHERS[g], `${g} : ${inv.chiffres[g]} trouvés, ${PLANCHERS[g]} attendus au moins`);
  assert.equal(inv.elements.length, GENRES.reduce((s, g) => s + inv.chiffres[g], 0));
  assert.equal(new Set(inv.elements.map((e) => e.cle)).size, inv.elements.length);
  for (const e of inv.elements) {
    assert.equal(genreDe(e.cle), e.genre);
    assert.equal(e.cle, `${e.genre}:${e.id}`);
  }
});

test('inventaire : des éléments connus de chaque genre', () => {
  const cles = new Set(inv.elements.map((e) => e.cle));
  for (const k of ['route:GET /me', 'route:POST /auth/login', 'route:GET /campaigns/:cid/entries/:id', 'route:POST /campaigns/:cid/characters/:id/actions',
    'outil:roll_dice', 'outil:get_character', 'outil:whoami', 'ecran:fiche', 'ecran:wiki', 'ecran:aide', 'type:npc', 'type:poll', 'module:expeditions',
    'aide:tv', 'aide:fiche']) assert.ok(cles.has(k), `${k} absent de l’inventaire`);
  assert.ok(inv.elements.some((e) => e.genre === 'ecran' && e.info.aLaDemande), 'les vues à la demande sont comptées');
  assert.ok(inv.elements.some((e) => e.genre === 'ecran' && !e.info.aLaDemande), 'les vues du socle sont comptées');
});

test('inventaire : mêmes types d’entrée et mêmes modules que le serveur, chaque route écrite en toutes lettres est trouvée', () => {
  assert.deepEqual(inv.parGenre.type, TYPES.map((t) => `type:${t}`));
  assert.deepEqual(inv.parGenre.module, MODULES.map((m) => `module:${m.id}`));
  const cles = new Set(inv.parGenre.route);
  let n = 0;
  for (const f of fs.readdirSync(path.join(ROOT, 'server', 'routes')).filter((x) => x.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(ROOT, 'server', 'routes', f), 'utf8');
    for (const m of src.matchAll(/\brouter\.(get|post|put|patch|delete)\(\s*'([^']+)'/g)) {
      n++;
      assert.ok(cles.has(`route:${m[1].toUpperCase()} ${m[2]}`), `${f} : ${m[1].toUpperCase()} ${m[2]} absent de l’inventaire`);
    }
  }
  assert.ok(n > 200, `routes écrites en toutes lettres : ${n}`);
});

test('inventaire : le nombre d’outils est celui qu’annoncent les guides du connecteur', () => {
  for (const f of ['docs/CONNECTEUR_CLAUDE.md', 'docs/CONNECTOR_CLAUDE.en.md']) {
    const md = fs.readFileSync(path.join(ROOT, f), 'utf8');
    const annonces = [...md.matchAll(/(\d+)\** (?:outils|tools)\b/g)].map((m) => Number(m[1]));
    assert.ok(annonces.length, `${f} annonce un nombre d’outils`);
    for (const n of annonces) assert.equal(n, inv.chiffres.outil, `${f} : ${n} outils annoncés, ${inv.chiffres.outil} dans l’inventaire`);
  }
});

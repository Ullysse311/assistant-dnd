// Traductions (4.2) : couverture des tables et générateurs fournis par l'appli dans les deux langues.
// - chaque paire { fr, en } exportée par un module de shared/ (tables, générateurs, termes, modules, pièges…) a ses deux
//   langues, non vides, et l'anglais n'a pas d'accent français ;
// - les noms de lieux générés (villes, villages, rivières, rues, marchés) sont écrits nativement dans chaque langue.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SHARED = new URL('../../shared/', import.meta.url);
const ACC = /[éèêàùçôîœ]/;

/** Paires { fr, en } d'une valeur exportée (parcours en profondeur, sans les fonctions). */
function paires(v, where, out, seen = new WeakSet()) {
  if (!v || typeof v !== 'object' || seen.has(v)) return out;
  seen.add(v);
  if (!Array.isArray(v) && (Object.hasOwn(v, 'fr') || Object.hasOwn(v, 'en'))) out.push([where, v]);
  for (const [k, x] of Object.entries(v)) if (x && typeof x === 'object') paires(x, `${where}.${k}`, out, seen);
  return out;
}

test('modules partagés : chaque paire { fr, en } exportée a ses deux langues, l’anglais sans accent français', async () => {
  const manque = [];
  let n = 0;
  for (const f of fs.readdirSync(SHARED).filter((x) => x.endsWith('.js')).sort()) {
    const m = await import(new URL(f, SHARED));
    for (const [k, v] of Object.entries(m)) {
      for (const [where, p] of paires(v, `${f} ${k}`, [])) {
        n++;
        const str = (x) => typeof x === 'string' || (Array.isArray(x) && x.every((y) => typeof y === 'string'));
        if (!Object.hasOwn(p, 'fr') || !Object.hasOwn(p, 'en')) { manque.push(`${where} : une langue manque`); continue; }
        if (!str(p.fr) || !str(p.en)) continue; // paire de structures (tables par langue) : leurs feuilles sont vues plus bas
        const F = [].concat(p.fr), E = [].concat(p.en);
        if (F.length !== E.length) manque.push(`${where} : ${F.length} lignes en français, ${E.length} en anglais`);
        E.forEach((e, i) => { if (!e && F[i]) manque.push(`${where} : anglais vide (${F[i]})`); if (e && ACC.test(e) && e !== F[i]) manque.push(`${where} : accent dans l’anglais (${e})`); });
        F.forEach((x, i) => { if (!x && E[i]) manque.push(`${where} : français vide (${E[i]})`); });
      }
    }
  }
  assert.deepEqual(manque, []);
  assert.ok(n >= 600, `${n} paires lues`);
});

test('noms de lieux générés : anglais et français natifs (villes, villages, rivières, rues, marchés, portes)', async () => {
  const V = await import('../../shared/ville-noms.js');
  let s = 7;
  const R = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const noms = { fr: [], en: [] };
  for (let i = 0; i < 60; i++) {
    for (const l of ['fr', 'en']) {
      const rues = V.nomsRues(R, l);
      const dest = V.nomVillage(R, l);
      noms[l].push(V.nomVille(R, l), dest, V.nomRiviere(R, l), rues.grande(), rues.vers(dest), rues.pont(), rues.port(), rues.temple(), rues.remparts(), rues.metier(),
        V.nomMarche(l, 'ville'), V.nomMarche(l, 'hameau'), V.nomParvis(l), V.nomPorte(l, dest), V.nomVers(l, dest), V.nomPort(l));
    }
  }
  const FR = /\b(rue|place|pont|porte|vers|parvis|montée|grand-rue|de la|des|du|aux)\b/i;
  const EN = /\b(street|lane|road|bridge|gate|market|harbour|temple close|high street|row)\b/i;
  const en = noms.en.filter(Boolean), fr = noms.fr.filter(Boolean);
  assert.deepEqual(en.filter((x) => FR.test(x) || ACC.test(x)), [], 'aucun nom français dans la version anglaise');
  assert.deepEqual(fr.filter((x) => EN.test(x)), [], 'aucun nom anglais dans la version française');
  assert.ok(en.length > 600 && fr.length > 600);
});

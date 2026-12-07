// La Forge, contrôle des frontières des domaines (BK5, sous-contrôle « domaines » de QA2 ; aussi lancé par
// test/server/domaines.test.js) : chaque service de server/services appartient à un domaine du manifeste
// server/domaines.js, et un service n'utilise d'un service d'un AUTRE domaine que ce que l'interface publique de ce
// domaine déclare. Les routes, le connecteur (server/mcp) et server/lib sont des adaptateurs, hors domaines.
//
// Analyse sur l'arbre syntaxique (espree, l'analyseur d'ESLint) :
//  - import nommé `import { a, b as c } from './x.js'` → a, b ;
//  - import par défaut → « default » ;
//  - espace de noms `import * as x from './x.js'` → chaque `x.nom` du fichier ; un autre usage de `x` (accès calculé
//    `x[k]`, `x` passé tel quel) est refusé à travers une frontière : on ne saurait pas ce qui est utilisé ;
//  - réexportation `export { a } from './x.js'` / `export * from './x.js'` → comme un import (et `*` refusé à travers
//    une frontière) ;
//  - `import('./x.js')` dynamique vers un service d'un autre domaine : refusé (même raison).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

/** @typedef {{ message: string, ou?: string }} Probleme */
/** @typedef {{ nom: Record<string, string>, role: string, services: string[], interface: Record<string, string[]> }} Domaine */

const SERVICE_RELATIF = /^\.\/([\w-]+)\.js$/;

/** Parcourt un nœud de l'arbre et ses enfants (avec le parent). */
function parcourir(noeud, visite, parent = null) {
  if (!noeud || typeof noeud.type !== 'string') return;
  visite(noeud, parent);
  for (const k of Object.keys(noeud)) {
    if (k === 'parent') continue;
    const v = noeud[k];
    if (Array.isArray(v)) { for (const e of v) if (e && typeof e.type === 'string') parcourir(e, visite, noeud); }
    else if (v && typeof v.type === 'string') parcourir(v, visite, noeud);
  }
}

/**
 * Ce qu'un fichier de service utilise des autres services : { utilise: { cible: { noms: Set, lignes: Map<nom, ligne> } },
 * opaques: [{ cible, ligne, raison }], exports: Set<nom> }.
 * @param {string} source
 * @param {any} espree
 */
export function analyserService(source, espree) {
  const ast = espree.parse(source, { ecmaVersion: 'latest', sourceType: 'module', loc: true });
  /** @type {Record<string, { noms: Set<string>, lignes: Map<string, number> }>} */
  const utilise = {};
  /** @type {{ cible: string, ligne: number, raison: string }[]} */
  const opaques = [];
  /** @type {Set<string>} */
  const exports = new Set();
  /** @type {Record<string, string>} espace de noms local → service */
  const espaces = {};
  const noter = (cible, nom, ligne) => {
    utilise[cible] ??= { noms: new Set(), lignes: new Map() };
    utilise[cible].noms.add(nom);
    if (!(utilise[cible].lignes.get(nom) <= ligne)) utilise[cible].lignes.set(nom, ligne); // première ligne du fichier
  };
  for (const n of ast.body) {
    const src = n.source && typeof n.source.value === 'string' ? SERVICE_RELATIF.exec(n.source.value)?.[1] : null;
    if (n.type === 'ImportDeclaration' && src) {
      if (!n.specifiers.length) noter(src, '(effet de bord)', n.loc.start.line);
      for (const s of n.specifiers) {
        if (s.type === 'ImportSpecifier') noter(src, s.imported.name ?? s.imported.value, s.loc.start.line);
        else if (s.type === 'ImportDefaultSpecifier') noter(src, 'default', s.loc.start.line);
        else { espaces[s.local.name] = src; utilise[src] ??= { noms: new Set(), lignes: new Map() }; }
      }
    }
    if (n.type === 'ExportNamedDeclaration') {
      if (src) for (const s of n.specifiers) noter(src, s.local.name ?? s.local.value, s.loc.start.line);
      if (n.declaration?.declarations) for (const d of n.declaration.declarations) if (d.id?.type === 'Identifier') exports.add(d.id.name);
      if (n.declaration?.id?.name) exports.add(n.declaration.id.name);
      for (const s of n.specifiers || []) exports.add(s.exported.name ?? s.exported.value);
    }
    if (n.type === 'ExportAllDeclaration' && src) opaques.push({ cible: src, ligne: n.loc.start.line, raison: '« export * from » réexporte tout le service' });
    if (n.type === 'ExportDefaultDeclaration') exports.add('default');
  }
  parcourir(ast, (n, parent) => {
    if (n.type === 'ImportExpression') {
      const v = n.source.type === 'Literal' ? String(n.source.value) : null;
      const cible = v ? SERVICE_RELATIF.exec(v)?.[1] : null;
      if (cible || (!v && n.source.type !== 'Literal')) opaques.push({ cible: cible || '?', ligne: n.loc.start.line, raison: 'import dynamique d’un service' });
      return;
    }
    if (n.type !== 'Identifier' || !Object.hasOwn(espaces, n.name)) return;
    // déclaration de l'import elle-même
    if (parent?.type === 'ImportNamespaceSpecifier') return;
    if (parent?.type === 'MemberExpression' && parent.object === n) {
      if (!parent.computed && parent.property.type === 'Identifier') noter(espaces[n.name], parent.property.name, n.loc.start.line);
      else opaques.push({ cible: espaces[n.name], ligne: n.loc.start.line, raison: `accès calculé ${n.name}[…]` });
      return;
    }
    // propriété d'un objet (`{ entries: 1 }`) ou d'un accès (`x.entries`) : pas l'espace de noms
    if (parent?.type === 'MemberExpression' && parent.property === n && !parent.computed) return;
    if (parent?.type === 'Property' && parent.key === n && !parent.computed && !parent.shorthand) return;
    opaques.push({ cible: espaces[n.name], ligne: n.loc.start.line, raison: `l’espace de noms « ${n.name} » est utilisé tel quel` });
  });
  return { utilise, opaques, exports };
}

/**
 * Vérifie le manifeste et les imports entre services.
 * @param {string} racine
 * @param {{ manifeste?: Record<string, Domaine> }} [options]
 * @returns {Promise<{ ok: boolean, chiffres: Record<string, number>, problemes: Probleme[], traversees: { de: string, vers: string, nom: string }[] }>}
 */
export async function verifierDomaines(racine, { manifeste } = {}) {
  const require = createRequire(path.join(racine, 'package.json'));
  const espree = require('espree');
  const dossier = path.join(racine, 'server', 'services');
  const DOMAINES = manifeste || (await import(pathToFileURL(path.join(racine, 'server', 'domaines.js')).href)).DOMAINES;
  /** @type {Probleme[]} */
  const problemes = [];
  const fichiers = fs.readdirSync(dossier).filter((f) => f.endsWith('.js')).map((f) => f.slice(0, -3)).sort();
  const presents = new Set(fichiers);
  /** @type {Map<string, string>} service → domaine */
  const domaineDe = new Map();
  for (const [d, def] of Object.entries(DOMAINES)) {
    for (const s of def.services || []) {
      if (domaineDe.has(s)) problemes.push({ message: `le service « ${s} » est rangé dans deux domaines (${domaineDe.get(s)} et ${d})`, ou: 'server/domaines.js' });
      else domaineDe.set(s, d);
      if (!presents.has(s)) problemes.push({ message: `le manifeste range « ${s} » dans le domaine ${d}, mais server/services/${s}.js n’existe pas`, ou: 'server/domaines.js' });
    }
    for (const s of Object.keys(def.interface || {})) {
      if (!(def.services || []).includes(s)) problemes.push({ message: `l’interface du domaine ${d} cite « ${s} », qui n’est pas un de ses services`, ou: 'server/domaines.js' });
    }
  }
  for (const s of fichiers) {
    if (!domaineDe.has(s)) problemes.push({ message: `server/services/${s}.js n’est rangé dans aucun domaine : ajoute « '${s}' » aux services d’un domaine de server/domaines.js (et son interface si d’autres domaines l’appellent)`, ou: `server/services/${s}.js` });
  }
  /** @type {Map<string, ReturnType<typeof analyserService>>} */
  const analyses = new Map();
  for (const s of fichiers) {
    try { analyses.set(s, analyserService(fs.readFileSync(path.join(dossier, `${s}.js`), 'utf8'), espree)); }
    catch (e) { problemes.push({ message: `analyse impossible : ${e.message}`, ou: `server/services/${s}.js` }); }
  }
  // l'interface ne cite que ce que le service exporte vraiment
  for (const [d, def] of Object.entries(DOMAINES)) {
    for (const [s, noms] of Object.entries(def.interface || {})) {
      const a = analyses.get(s);
      if (!a) continue;
      for (const nom of noms) if (!a.exports.has(nom)) problemes.push({ message: `l’interface du domaine ${d} cite ${s}.${nom}, que server/services/${s}.js n’exporte pas`, ou: 'server/domaines.js' });
    }
  }
  /** @type {{ de: string, vers: string, nom: string }[]} */
  const traversees = [];
  let imports = 0;
  for (const [s, a] of analyses) {
    const dS = domaineDe.get(s);
    for (const [cible, { noms, lignes }] of Object.entries(a.utilise)) {
      imports += noms.size;
      if (!presents.has(cible)) continue; // import cassé : le lint et les tests le voient
      const dC = domaineDe.get(cible);
      if (!dS || !dC || dS === dC) continue;
      const permis = new Set(DOMAINES[dC].interface?.[cible] || []);
      for (const nom of noms) {
        traversees.push({ de: s, vers: cible, nom });
        if (!permis.has(nom)) {
          problemes.push({
            message: `${s} (domaine ${dS}) utilise ${cible}.${nom} (domaine ${dC}) hors de l’interface publique de ${dC} : passe par une fonction déclarée, ou déclare « ${nom} » dans DOMAINES.${dC}.interface.${cible} si l’appel est légitime`,
            ou: `server/services/${s}.js:${lignes.get(nom)}`,
          });
        }
      }
    }
    for (const o of a.opaques) {
      const dC = domaineDe.get(o.cible);
      if (o.cible !== '?' && (!dS || !dC || dS === dC)) continue;
      problemes.push({ message: `${s} : ${o.raison} (${o.cible === '?' ? 'chemin calculé' : `${o.cible}, domaine ${dC}`}) : à travers une frontière, n’utilise que des noms déclarés`, ou: `server/services/${s}.js:${o.ligne}` });
    }
  }
  const chiffres = {
    domaines: Object.keys(DOMAINES).length,
    services: fichiers.length,
    ranges: [...domaineDe.keys()].filter((s) => presents.has(s)).length,
    imports,
    traversees: traversees.length,
    interface: Object.values(DOMAINES).reduce((n, d) => n + Object.values(d.interface || {}).reduce((m, l) => m + l.length, 0), 0),
  };
  return { ok: problemes.length === 0, chiffres, problemes, traversees };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = await verifierDomaines(process.cwd());
  console.log(JSON.stringify(r.chiffres));
  for (const p of r.problemes) console.log(`✗ ${p.message} (${p.ou})`);
  process.exit(r.ok ? 0 : 1);
}

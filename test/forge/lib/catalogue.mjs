// La Forge (QA1) : chargement et vérification du catalogue des cas d'usage (test/forge/catalogue/<domaine>.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { GENRES } from './inventaire.mjs';
import { COUCHES_PREVUES } from './couches-prevues.mjs';

export const ACTEURS_CAS = ['anonyme', 'invite', 'joueur', 'autre-joueur', 'mj', 'second-mj', 'mj-sortie', 'admin', 'ecran-table', 'connecteur', 'bloque', 'ancien'];
const HORS_CAS = new Set(['dimensions.mjs']);

/** Cas de tous les domaines : [{ …cas, domaine, fichier }] (dans l'ordre des fichiers). */
export async function chargerCatalogue(racine, dossier = path.join(racine, 'test', 'forge', 'catalogue')) {
  const out = [];
  const domaines = [];
  for (const f of fs.readdirSync(dossier).filter((x) => x.endsWith('.mjs') && !HORS_CAS.has(x)).sort()) {
    const m = await import(pathToFileURL(path.join(dossier, f)).href);
    if (!Array.isArray(m.cas)) throw new Error(`catalogue/${f} : « export const cas = [ … ] » manquant`);
    const dom = m.domaine?.id || f.replace(/\.mjs$/, '');
    domaines.push({ id: dom, titre: m.domaine?.titre?.fr || dom, fichier: f, cas: m.cas.length });
    for (const c of m.cas) out.push({ ...c, domaine: dom, fichier: `test/forge/catalogue/${f}` });
  }
  return { cas: out, domaines };
}

/**
 * Vérifie le catalogue contre l'inventaire et calcule la couverture.
 * @param {object} o
 * @param {{ cas: object[] }} o.catalogue
 * @param {{ elements: { cle: string, genre: string }[] }} o.inventaire
 * @param {(ref: string) => boolean} o.existe            un fichier de test cité existe-t-il ?
 * @param {Set<string>} o.couchesPresentes               codes des couches trouvées dans test/forge/couches
 * @param {Map<string, Set<string>>} o.traces            référence de test → clés qu'il touche
 * @param {Record<string, string[]>} [o.couvertures]     code de couche → clés vérifiées (`couvre`)
 */
export function verifierCatalogue({ catalogue, inventaire, existe, couchesPresentes, traces, couvertures = {} }) {
  const problemes = [];
  const avert = [];
  const P = (message, ou) => problemes.push({ message, ou });
  const A = (message, ou) => avert.push({ message, ou });
  const connus = new Map(inventaire.elements.map((e) => [e.cle, e]));
  const couv = Object.fromEntries(Object.entries(couvertures).map(([k, v]) => [k, new Set(v)]));
  const ids = new Set();
  const casDe = new Map(); // clé → ids de cas
  const preuves = new Map(); // clé → références qui la vérifient réellement
  const absentes = new Set();
  for (const c of catalogue.cas) {
    const ou = `${c.fichier || 'catalogue'} · ${c.id || '?'}`;
    if (typeof c.id !== 'string' || !/^[a-z0-9-]+\.[a-z0-9-]+$/.test(c.id)) P(`identifiant de cas invalide (« domaine.nom » attendu) : ${c.id}`, ou);
    else if (ids.has(c.id)) P(`cas en double : ${c.id}`, ou);
    ids.add(c.id);
    if (!c.titre?.fr || typeof c.titre.fr !== 'string') P('titre.fr manquant', ou);
    if (!ACTEURS_CAS.includes(c.acteur)) P(`acteur inconnu : ${c.acteur} (attendu : ${ACTEURS_CAS.join(', ')})`, ou);
    if (!Array.isArray(c.etapes) || !c.etapes.length || c.etapes.some((e) => typeof e !== 'string' || !e.trim())) P('etapes : liste de phrases non vide attendue', ou);
    if (typeof c.attendu !== 'string' || !c.attendu.trim()) P('attendu manquant', ou);
    if (!Array.isArray(c.elements)) P('elements : liste attendue', ou);
    if (!Array.isArray(c.verifie_par)) P('verifie_par : liste attendue', ou);
    const attente = c.etat === 'en-attente';
    if (c.etat !== undefined && !attente) P(`etat inconnu : ${c.etat} (seul « en-attente » existe)`, ou);
    if (attente && (typeof c.question !== 'string' || !c.question.trim())) P('cas en attente sans sa question', ou);
    for (const k of c.elements || []) {
      if (!connus.has(k)) { P(`élément inconnu du code : ${k}`, ou); continue; }
      if (!casDe.has(k)) casDe.set(k, []);
      casDe.get(k).push(c.id);
    }
    for (const ref of c.verifie_par || []) {
      if (/^QA\d+$/.test(ref)) {
        if (!COUCHES_PREVUES[ref]) P(`couche inconnue : ${ref}`, ou);
        else if (!couchesPresentes.has(ref)) absentes.add(ref);
        continue;
      }
      if (!/^(unit|e2e):/.test(ref)) { P(`référence illisible : ${ref} (QA…, unit:<fichier>, e2e:<scénario>)`, ou); continue; }
      if (!existe(ref)) { P(`référence cassée : ${ref} n’existe pas`, ou); continue; }
      if (!attente && (c.elements || []).length && !(c.elements || []).some((k) => traces.get(ref)?.has(k))) A(`${ref} ne touche aucun élément de ce cas`, ou);
    }
    if (attente) continue;
    for (const k of c.elements || []) {
      for (const ref of c.verifie_par || []) {
        const ok = /^QA\d+$/.test(ref) ? couv[ref]?.has(k) : traces.get(ref)?.has(k);
        if (ok) { if (!preuves.has(k)) preuves.set(k, new Set()); preuves.get(k).add(ref); }
      }
    }
  }
  for (const e of inventaire.elements) if (!casDe.has(e.cle)) P(`élément du code sans cas d’usage : ${e.cle}`, e.source || '');
  for (const code of [...absentes].sort()) A(`couche citée mais absente : ${code} (${COUCHES_PREVUES[code].fr})`, 'verifie_par');

  const parGenre = {};
  for (const g of GENRES) {
    const els = inventaire.elements.filter((e) => e.genre === g);
    const casG = new Set(els.flatMap((e) => casDe.get(e.cle) || []));
    const couverts = els.filter((e) => preuves.has(e.cle)).length;
    parGenre[g] = { elements: els.length, cas: casG.size, couverts, nonCouverts: els.length - couverts };
  }
  const enAttente = catalogue.cas.filter((c) => c.etat === 'en-attente');
  const nonCouverts = inventaire.elements.filter((e) => !preuves.has(e.cle)).map((e) => ({ cle: e.cle, cas: casDe.get(e.cle) || [] }));
  const parCouche = {};
  for (const s of preuves.values()) for (const r of s) { const k = /^QA/.test(r) ? r : r.split(':')[0]; parCouche[k] = (parCouche[k] || 0) + 1; }
  return { problemes, avertissements: avert, parGenre, nonCouverts, enAttente, preuves, parCouche, nbCas: catalogue.cas.length };
}

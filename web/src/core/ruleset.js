/* Version de règles de la campagne affichée (settings.ruleset, shared/rulesets.js) côté client.
   - Données de référence (compendium « Règles », monstres, rencontres, combat) : celles de la version de la campagne,
     refUrl('srd-monstres.json') → /data/… ou /data/rulesets/<id>/… ; la clé de cache suit l'adresse (refKey).
   - Données du moteur de règles (fiche, création guidée, montée de niveau, sorts de la fiche) : toujours celles du
     SRD 5.2.1 (/data/…), le moteur suivant les règles 2024. */
import { dataUrl, rulesetId, RULESETS } from '../../../shared/rulesets.js';

let current = rulesetId(null);
let campaignId = null;
let onlyKinds = [];
let hidden = new Map();
let hiddenSrc = null;

/**
 * Fiches de la version de règles masquées par le MJ (settings.hiddenRefs = { genre: [ids] }) → Map genre → Set(ids).
 * Réglage absent ou illisible : aucune.
 */
export function hiddenMapOf(v) {
  const m = new Map();
  if (!v || typeof v !== 'object' || Array.isArray(v)) return m;
  for (const [k, ids] of Object.entries(v)) if (Array.isArray(ids) && ids.length) m.set(k, new Set(ids.map(String)));
  return m;
}
/** Appelé à chaque rendu avec les réglages de la campagne affichée (aucune campagne : SRD 5.2.1). */
export function setCampaignRuleset(settings, cid = null) {
  current = rulesetId(settings?.ruleset);
  campaignId = cid || null;
  onlyKinds = Array.isArray(settings?.homebrewOnly) ? settings.homebrewOnly : [];
  // même objet de réglage : même Map (les mémos des listes et des info-bulles restent valables)
  if (settings?.hiddenRefs !== hiddenSrc) { hiddenSrc = settings?.hiddenRefs; hidden = hiddenMapOf(hiddenSrc); }
}
/** Genres pour lesquels la campagne n'affiche que son contenu maison (version personnalisée). */
export const homebrewOnly = () => onlyKinds;
/** Fiches masquées par le MJ dans la campagne affichée : Map genre → Set(ids). */
export const hiddenRefs = () => hidden;
/** Cette fiche de la version de règles est-elle masquée par le MJ (settings.hiddenRefs) ? */
export const isRefHidden = (kind, id) => !!hidden.get(kind)?.has(String(id));
export const currentCampaignId = () => campaignId;
export const currentRuleset = () => current;
export const currentRulesetInfo = () => RULESETS[current];
/** Adresse d'un fichier de référence pour la version de la campagne affichée. */
export const refUrl = (file, rs = current) => dataUrl(rs, file);
/** Clé de cache d'un fichier de référence (même forme que les autres données : data:/data/…). */
export const refKey = (file, rs = current) => `data:${refUrl(file, rs)}`;
/**
 * Adresse de l'API de référence pour la campagne affichée : srdApi('/monstre/goblin'). Dans une campagne, la référence
 * de la campagne (version de règles + contenu maison : /api/campaigns/<cid>/reference…) ; sinon /api/srd….
 */
export function srdApi(p, rs = current) {
  if (campaignId) return `/api/campaigns/${encodeURIComponent(campaignId)}/reference${p}`;
  const url = `/api/srd${p}`;
  return rs === 'srd52' ? url : `${url}${url.includes('?') ? '&' : '?'}ruleset=${encodeURIComponent(rs)}`;
}

let resolver = null;
/**
 * Résolution d'un « [[Nom]] » resté sans fiche vers la règle du même nom : fournie par views/_peek.js (index de la
 * version de la campagne et contenu maison). resolver(ctx, nom) → { kind, id } | null.
 */
export function setRefResolver(fn) { resolver = typeof fn === 'function' ? fn : null; }
export const refResolver = () => resolver;

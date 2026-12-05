/* Version de règles de la campagne affichée (settings.ruleset, shared/rulesets.js) côté client.
   - Données de référence (compendium « Règles », monstres, rencontres, combat) : celles de la version de la campagne,
     refUrl('srd-monstres.json') → /data/… ou /data/rulesets/<id>/… ; la clé de cache suit l'adresse (refKey).
   - Données du moteur de règles (fiche, création guidée, montée de niveau, sorts de la fiche) : toujours celles du
     SRD 5.2.1 (/data/…), le moteur suivant les règles 2024. */
import { dataUrl, rulesetId, RULESETS } from '../../../shared/rulesets.js';

let current = rulesetId(null);

/** Appelé à chaque rendu avec les réglages de la campagne affichée (aucune campagne : SRD 5.2.1). */
export function setCampaignRuleset(settings) { current = rulesetId(settings?.ruleset); }
export const currentRuleset = () => current;
export const currentRulesetInfo = () => RULESETS[current];
/** Adresse d'un fichier de référence pour la version de la campagne affichée. */
export const refUrl = (file, rs = current) => dataUrl(rs, file);
/** Clé de cache d'un fichier de référence (même forme que les autres données : data:/data/…). */
export const refKey = (file, rs = current) => `data:${refUrl(file, rs)}`;
/** Adresse de l'API de référence (/api/srd…) pour la version de la campagne : srdApi('/monstre/goblin'). */
export function srdApi(p, rs = current) {
  const url = `/api/srd${p}`;
  return rs === 'srd52' ? url : `${url}${url.includes('?') ? '&' : '?'}ruleset=${encodeURIComponent(rs)}`;
}

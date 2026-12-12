/* 4.0 (chantier immersion-cartes) : vie des cartes, partie pure côté appareil (aucun DOM, testée sous Node) : mode
   animé ou fixe, qualités du calque animé et décision après une mesure d'images par seconde (même logique que le fond
   vivant). Petit module à part : Réglages l'utilise sans charger le dessin des cartes. */
import { decision as decisionFond, IPS_MIN } from './fond-vivant-logique.js';

/** Réglage « Vie des cartes » de l'appareil : auto (si l'appareil tient le rythme), on, off. */
export const REGLAGES_VIE = Object.freeze(['auto', 'on', 'off']);
/**
 * Mode du calque : 'anime' (une boucle d'animation) ou 'fixe' (version fixe : nuit, lumières, pluie en hachures
 * immobiles ; rien ne bouge). o : { motion ('normal' | 'reduced' | 'none'), reglage, lent (appareil mesuré trop lent),
 * eco (économie d'énergie ou de données) }. Réglage coupé, animations réduites, appareil lent, économie : version fixe.
 * @param {{ motion?: string, reglage?: string, lent?: boolean, eco?: boolean }} o
 */
export function modeVie(o = {}) {
  const r = REGLAGES_VIE.includes(o.reglage) ? o.reglage : 'auto';
  if (r === 'off') return 'fixe';
  if (o.motion && o.motion !== 'normal') return 'fixe';
  if (o.eco) return 'fixe';
  if (r === 'auto' && o.lent) return 'fixe';
  return 'anime';
}
/** Qualités du calque animé : pixels du canevas par pixel d'écran (CSS), part des particules. */
export const QUALITES_VIE = Object.freeze([{ px: 1, part: 1 }, { px: 0.7, part: 0.6 }]);
/**
 * Intervalle entre deux images du calque animé (ms) : 30 images par seconde au téléphone (pointeur grossier) et pour
 * ce qui bouge lentement (feux, eau, fumées, brume) ; 60 pour la pluie et la neige sur un ordinateur.
 * @param {{ vif: boolean, tactile: boolean }} o
 */
export const intervalleVie = (o) => (o.vif && !o.tactile ? 0 : 30);
/**
 * Décision après une mesure d'images par seconde (même logique que le fond vivant, fond-vivant-logique.js) :
 * 'garder' | 'baisser' | 'arreter' (appareil trop lent : version fixe, réglage « Automatique »).
 * @param {number} ips @param {number} qualite
 */
export const decisionVie = (ips, qualite) => decisionFond(ips, Math.min(qualite, QUALITES_VIE.length - 1));
export { IPS_MIN };
/**
 * L'animation doit-elle tourner maintenant ? (page visible, carte à l'écran, quelque chose qui bouge, mode animé)
 * @param {{ mode: string, cachee?: boolean, horsEcran?: boolean, effets: string[] }} o
 */
export const doitTourner = (o) => o.mode === 'anime' && !o.cachee && !o.horsEcran && o.effets.length > 0;

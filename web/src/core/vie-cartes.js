/* 4.0 (chantier immersion-cartes) : réglage « Vie des cartes » de cet appareil (Réglages → Apparence), comme le fond
   animé : 'auto' (la vie s'anime si l'appareil tient le rythme, sinon version fixe), 'on' (toujours animée, sauf
   animations réduites), 'off' (version fixe : la nuit, la pluie et les fenêtres allumées restent, rien ne bouge).
   Un appareil mesuré trop lent (moins de 50 images par seconde même en qualité réduite) passe en version fixe pour
   30 jours (réglage « Automatique » seulement). Rien n'est envoyé au serveur : c'est l'appareil qui décide. */
import { motionLevel } from './theme.js';
import { modeVie, REGLAGES_VIE } from './vie-cartes-logique.js';

const CLE = 'gdg.carte.vie';
const CLE_LENT = 'gdg.carte.vie.lent';
const LENT_JOURS = 30;
const lire = (k) => { try { return globalThis.localStorage?.getItem(k) ?? null; } catch (e) { return null; } };
const ecrire = (k, v) => { try { if (v === null) globalThis.localStorage?.removeItem(k); else globalThis.localStorage?.setItem(k, v); } catch (e) { /* stockage refusé */ } };

export { REGLAGES_VIE };
/** Réglage de l'appareil : 'auto' | 'on' | 'off'. */
export const vieReglage = () => { const v = lire(CLE); return REGLAGES_VIE.includes(v) ? v : 'auto'; };
/** Change le réglage (un autre que « Coupée » oublie la mesure de lenteur : on réessaie). */
export function setVieReglage(v) {
  ecrire(CLE, REGLAGES_VIE.includes(v) && v !== 'auto' ? v : null);
  if (v !== 'off') ecrire(CLE_LENT, null);
  try { globalThis.dispatchEvent?.(new CustomEvent('gdg:vie-cartes', { detail: vieReglage() })); } catch (e) { /* ancien navigateur */ }
}
/** Appareil mesuré trop lent pour la vie animée des cartes (30 jours). */
export function vieLente() { const at = Number(lire(CLE_LENT)); return !!at && Date.now() - at < LENT_JOURS * 86400000; }
export const marquerVieLente = () => ecrire(CLE_LENT, String(Date.now()));

let batterieFaible = false;
let suivie = false;
function suivreBatterie() {
  if (suivie) return;
  suivie = true;
  try { /** @type {any} */ (navigator).getBattery?.().then((b) => { const v = () => { batterieFaible = !b.charging && b.level < 0.2; }; v(); b.addEventListener('levelchange', v); b.addEventListener('chargingchange', v); }).catch(() => {}); } catch (e) { /* pas de batterie lisible */ }
}
/** Économie d'énergie ou de données demandée par l'appareil. */
export function economieVie() {
  if (typeof navigator === 'undefined') return false;
  suivreBatterie();
  return !!(/** @type {any} */ (navigator).connection?.saveData) || batterieFaible;
}

/**
 * Mode de la vie des cartes sur cet appareil, maintenant : 'anime' | 'fixe'. Tests de bout en bout (?e2e, ?mock) :
 * version fixe, sauf demande (?vie), pour que rien ne bouge sous les autres scénarios.
 */
export function modeVieAppareil() {
  if (typeof document === 'undefined') return 'fixe';
  if (/[?&](e2e|mock)\b/.test(location.search) && !/[?&]vie\b/.test(location.search)) return 'fixe';
  return modeVie({ motion: motionLevel(), reglage: vieReglage(), lent: vieLente(), eco: economieVie() });
}

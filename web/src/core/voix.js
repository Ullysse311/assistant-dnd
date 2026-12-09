/* Commandes vocales de la palette (3.2, lot 10, UX14) : état de la reconnaissance sur l'appareil (gardé pour la page),
   installation sur un geste, écoute d'une phrase. La logique (disponibilité, écoute locale, nombres) est dans
   core/voix-logic.js ; la palette (core/palette.js) et les réglages (views/settings.js) l'habillent.
   Rien ne passe par le réseau du Grimoire : la voix reste dans le navigateur, reconnue sur l'appareil, et n'est jamais
   confiée au service en ligne du navigateur (pas de repli). */
import { getLang } from './i18n.js';
import { LANGUE, GRISES, disponibilite, installer, ecouter } from './voix-logic.js';

const SR = () => (typeof window === 'undefined' ? null : window.SpeechRecognition || window.webkitSpeechRecognition || null);
/** Micro permis à la page (en-tête Permissions-Policy) ? */
function micro() {
  if (typeof document === 'undefined') return false;
  const pp = document.permissionsPolicy || document.featurePolicy;
  try { return pp?.allowsFeature ? pp.allowsFeature('microphone') !== false : true; } catch (e) { return true; }
}

let etat = 'verif';
let langue = '';
const abonnes = new Set();
const prevenir = () => { for (const f of abonnes) { try { f(etat); } catch (e) { console.error(e); } } };

/** Suit les changements d'état (vérification finie, installation) ; renvoie de quoi se désabonner. */
export function surEtatVoix(fn) { abonnes.add(fn); return () => abonnes.delete(fn); }

/** Revérifie la disponibilité (langue de l'interface). */
export async function verifierVoix(lang = getLang()) {
  const l = LANGUE(lang);
  langue = l;
  const e = await disponibilite(SR(), l, { micro: micro() });
  if (l !== langue) return etat;
  if (e !== etat) { etat = e; prevenir(); }
  return etat;
}

/** État connu pour la langue de l'interface : 'verif' le temps de la première vérification (lancée ici). */
export function etatVoix(lang = getLang()) {
  if (langue !== LANGUE(lang)) { langue = LANGUE(lang); etat = 'verif'; verifierVoix(lang); }
  return etat;
}

/** Commandes vocales grisées (raison affichée) ? */
export const voixGrisee = (e = etat) => GRISES.includes(e);

/** Installe la reconnaissance sur l'appareil : seulement depuis un geste (bouton), jamais de soi-même. */
export async function installerVoix() {
  if (etat !== 'downloadable') return false;
  etat = 'downloading';
  prevenir();
  const ok = await installer(SR(), langue);
  await verifierVoix();
  if (!ok && etat === 'downloading') { etat = 'downloadable'; prevenir(); }
  return ok;
}

/** Écoute une phrase (état « available » seulement ; sinon rien). o : { onTexte, onFin, onErreur }. */
export function ecouterVoix(o) {
  if (etat !== 'available') return null;
  return ecouter(SR(), langue, o);
}

/**
 * Icône de la ligne d'état (raison, installation). Le texte (« voix.etat.<état> », « voix.installer ») est écrit par la
 * palette et par les réglages eux-mêmes : chaque écran charge ainsi ses propres textes (scripts/decoupage.mjs).
 */
export const iconeEtatVoix = (e = etat) => (e === 'available' ? 'check' : e === 'downloadable' || e === 'downloading' ? 'refresh' : e === 'verif' ? 'hourglass' : 'x');

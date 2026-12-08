/* Grands moments de la fiche, du sac et des sorts (3.1, lot 5, chantier fiche-sac-sorts) : objet révélé (JO1), sort
   lancé en plein écran (JO2). Tous passent par le compteur commun de l'appareil (localStorage['gdg.moment.at'] et
   gateMoment de shared/cinema.js : un grand moment au plus par minute, « un simple éclat » sinon ou si le joueur a
   réglé « Grands moments : un simple éclat ») ; « Animations : Aucune » ne joue rien (la phrase est dite). */
import { gateMoment } from '../../../shared/cinema.js';
import { userPrefs } from '../core/prefs.js';
import { motionLevel } from '../core/theme.js';

export const MOMENT_KEY = 'gdg.moment.at';
const dernier = () => { try { const v = Number(localStorage.getItem(MOMENT_KEY)); return v > 0 ? v : null; } catch (e) { return null; } };
const marquer = () => { try { localStorage.setItem(MOMENT_KEY, String(Date.now())); } catch (e) { /* stockage refusé */ } };

/** Ce que l'appareil peut jouer maintenant : 'none' | 'flash' | 'big' ; un 'big' est compté (marqué) aussitôt. */
export function sorteMoment() {
  const motion = motionLevel();
  if (motion === 'none') return 'none';
  let reduce = motion === 'reduced';
  try { reduce = reduce || userPrefs().diceMoments === 'flash'; } catch (e) { /* préférences absentes */ }
  const sorte = gateMoment(dernier(), Date.now(), { reduce });
  if (sorte === 'big') marquer();
  return sorte;
}

/** Phrase dite au lecteur d'écran (zone vivante commune #fss-live). */
export function dire(texte) {
  let lr = document.getElementById('fss-live');
  if (!lr) { lr = document.createElement('div'); lr.id = 'fss-live'; lr.className = 'sr'; lr.setAttribute('aria-live', 'polite'); document.body.appendChild(lr); }
  lr.textContent = '';
  setTimeout(() => { lr.textContent = texte; }, 30);
}

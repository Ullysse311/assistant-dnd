/* 4.0 premium (premium-coquille) : règles pures de la coquille, sans DOM (testées par test/web/premium-coquille.test.js).
   - disposition(prefs, pc, large) : 'tel' (< 900 px : en-tête, pilules, barre du bas), 'compacte' (rail de 72 px) ou
     'ouverte' (barre latérale de 256 px). Le réglage navReplie vaut null (automatique : ouverte dès 1000 px, compacte
     entre 900 et 999 px), true (toujours compacte) ou false (toujours ouverte au PC) ; le bouton du pied de la barre
     l'écrit (action rail-toggle).
   - ICONES_ESPACES : icône Lucide de chaque espace (outil : trait de 1,75 ; game-icons reste pour le monde).
   « À la table » (noyau) : core/coquille-table-regles.js. */

/** @param {any} prefs @param {boolean} pc @param {boolean} large @returns {'tel'|'compacte'|'ouverte'} */
export function disposition(prefs, pc, large) {
  if (!pc) return 'tel';
  const r = prefs?.navReplie;
  if (r === true) return 'compacte';
  if (r === false) return 'ouverte';
  return large ? 'ouverte' : 'compacte';
}

/** @type {Record<string, string>} */
export const ICONES_ESPACES = { soir: 'flame', perso: 'user-round', compagnie: 'book-open', marches: 'map', mj: 'drama', plus: 'ellipsis' };

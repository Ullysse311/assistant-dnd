/* Morceaux d'interface des écrans d'entrée (connexion, invitation, mot de passe oublié, liens des courriels) et du menu
   de la coquille : sélecteur de langue, en-tête d'accueil. Fichier « _ » : non enregistré comme vue.
   4.3 (cure du socle) : sortis de views/_shared.js, qui reste avec les écrans de campagne (noyau) : le socle n'emporte
   plus la grille des thèmes, le récapitulatif de séance ni leurs textes. views/_shared.js les réexporte. */
import { th, LANGS, getLang } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { emblem } from '../core/icons.js';
import { themeInfo } from '../core/theme.js';

/** Sélecteur de langue (radios, action set-lang) ; chaque langue dite dans sa langue, marquée comme telle (lang, 2.10). */
export function langSeg({ action = 'set-lang', label = true } = {}) {
  const cur = getLang();
  return `<span class="seg sm" role="radiogroup" aria-label="${th('settings.lang')}">${LANGS.map((l) => `<label><input type="radio" name="lang" value="${l}" data-a="${action}"${l === cur ? ' checked' : ''}><span lang="${l}">${label ? th('lang.' + l) : esc(l.toUpperCase())}</span></label>`).join('')}</span>`;
}

/** En-tête des écrans d'accueil (emblème du thème courant, titre, sous-titre). */
export function authHead(theme, title, sub) {
  return `<header class="auth-h" data-key="auth-h">${emblem(themeInfo(theme).motif, 'xl')}<h1>${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</header>`;
}

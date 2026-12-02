/* Morceaux d'interface partagés par les écrans de base (fichier « _ » : non enregistré comme vue). */
import { THEMES, GROUPS, themeInfo } from '../core/theme.js';
import { th } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { emblem, icon } from '../core/icons.js';
import { LANGS, getLang } from '../core/i18n.js';

/**
 * Grille d'aperçus de thèmes (radios name=theme). Chaque carte porte la classe theme-<id> : elle montre
 * l'en-tête, la texture, une carte, un bouton et une puce du thème, avec ses polices.
 * o : { value, compact, withAuto, action }
 */
export function themePicker({ value = 'auto', compact = false, withAuto = true, action = 'set-theme', name = 'theme' } = {}) {
  const card = (x) => `<label class="tcard theme-${x.id}" data-key="t-${x.id}">
      <input type="radio" name="${name}" value="${x.id}" data-a="${action}"${value === x.id ? ' checked' : ''}>
      <span class="tc-ok" aria-hidden="true">${icon('check')}</span>
      <span class="tc-h">${emblem(x.motif)}<b>${th('theme.' + x.id)}</b></span>
      <span class="tc-b"><span class="tc-card">${compact ? '' : `<i>${th('theme.' + x.id + '.desc')}</i>`}<span class="tc-btns"><span class="tc-btn">${th('ui.ok')}</span><span class="tc-chip">${th('vis.group')}</span></span></span></span>
    </label>`;
  const auto = withAuto ? `<label class="check" data-key="auto"><input type="radio" name="${name}" value="auto" data-a="${action}"${value === 'auto' ? ' checked' : ''}><span>${th('settings.theme.auto')}<small>${th('settings.theme.autoHint')}</small></span></label>` : '';
  return `${auto}${GROUPS.map((g) => `<p class="tgroup" data-key="g-${g}">${th('theme.group.' + g)}</p><div class="tgrid${compact ? ' compact' : ''}" role="radiogroup" aria-label="${th('theme.group.' + g)}" data-key="tg-${g}">${THEMES.filter((x) => x.group === g).map(card).join('')}</div>`).join('')}`;
}

/** Sélecteur de langue (radios, action set-lang). */
export function langSeg({ action = 'set-lang', label = true } = {}) {
  const cur = getLang();
  return `<span class="seg sm" role="radiogroup" aria-label="${th('settings.lang')}">${LANGS.map((l) => `<label><input type="radio" name="lang" value="${l}" data-a="${action}"${l === cur ? ' checked' : ''}><span>${label ? th('lang.' + l) : esc(l.toUpperCase())}</span></label>`).join('')}</span>`;
}

/** En-tête des écrans d'accueil (emblème du thème courant, titre, sous-titre). */
export function authHead(theme, title, sub) {
  return `<header class="auth-h" data-key="auth-h">${emblem(themeInfo(theme).motif, 'xl')}<h1>${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</header>`;
}

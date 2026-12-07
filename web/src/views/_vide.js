// États vides et erreurs utiles (3.0, UX16 ; styles/c-vide.css, docs/DIRECTION_ARTISTIQUE.md § États vides et erreurs).
// État vide : illustration (celle de l'espace, ou celle du sujet), une phrase, un exemple (« Par exemple… »), une action.
// Erreur : cause + remède + action (core/erreurs-aide.js). Les anciennes aides (_wiki.js emptyHtml/errHtml, _mj.js
// emptyBox/errBox, _espace.js errorBox) passent par ici et gardent leurs classes, clés et boutons.
import { esc } from '../core/util.js';
import { t, th, has } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { erreurAide } from '../core/erreurs-aide.js';

const ICONE = { offline: 'wifioff', unauthorized: 'lock', forbidden: 'lock', mfa_required: 'lock', not_found: 'search', module_off: 'sliders', archived: 'lock' };

/** Exemple d'un texte d'état vide : la clé « <clé>.ex » si elle existe. */
export const exempleDe = (key, vars) => (key && has(`${key}.ex`) ? t(`${key}.ex`, vars) : '');

/**
 * État vide. texte, exemple : textes bruts (échappés ici) ; action : HTML déjà échappé (bouton ou lien) ;
 * sujet : illustration (notes, wiki, soir, carte, mj ; sinon celle de l'espace) ; cls : classes en plus ;
 * carte : false pour un vide dans une carte existante.
 */
export function videHtml({ texte, exemple = '', action = '', sujet = '', cls = '', key = 'empty', carte = true } = {}) {
  return `<div class="${carte ? 'card ' : ''}empty c-vide${cls ? ` ${esc(cls)}` : ''}"${key ? ` data-key="${esc(key)}"` : ''}${sujet ? ` data-sujet="${esc(sujet)}"` : ''}>`
    + `<p class="c-vide-t">${esc(texte)}</p>${exemple ? `<p class="c-vide-ex">${esc(exemple)}</p>` : ''}${action}</div>`;
}

/** Boutons d'une erreur selon l'action proposée. retry : attributs du bouton « Réessayer » (data-a, data-k…). */
function actions(a, retry) {
  const out = [];
  if (retry && a !== 'login') {
    const attrs = Object.entries(retry).filter(([, v]) => v != null).map(([k, v]) => ` data-${esc(k)}="${esc(v)}"`).join('');
    out.push(`<button type="button" class="btn sm"${attrs}>${icon('refresh')}<span>${th('ui.retry')}</span></button>`);
  }
  if (a === 'login') out.push(`<a class="btn sm primary" href="#/login">${th('err.aide.login')}</a>`);
  if (a === 'home') out.push(`<a class="btn sm ghost" href="#/">${th('err.aide.home')}</a>`);
  return out.length ? `<div class="c-erreur-a">${out.join('')}</div>` : '';
}

/**
 * Erreur utile. forme : 'carte' (bloc à la place du contenu) ou 'bandeau' (au-dessus) ; retry : { a: 'wk-retry', k: … }
 * pour le bouton « Réessayer » (omis si l'erreur ne se règle pas en réessayant) ; cls, key : classes et clé gardées.
 */
export function erreurHtml(e, { forme = 'carte', retry = null, cls = '', key = 'err' } = {}) {
  const x = erreurAide(e);
  const keep = x.action === 'retry' || x.action === 'none' ? retry : null;
  const body = `<p class="c-erreur-cause">${esc(x.cause)}</p><p class="c-erreur-remede">${esc(x.remede)}</p>${x.detail ? `<details><summary>${th('err.aide.detail')}</summary><p>${esc(x.detail)}</p></details>` : ''}${actions(x.action, x.action === 'none' ? null : keep)}`;
  const k = key ? ` data-key="${esc(key)}"` : '';
  if (forme === 'bandeau') return `<div class="banner bad c-erreur${cls ? ` ${esc(cls)}` : ''}" role="alert"${k} data-code="${esc(x.code)}">${icon(ICONE[x.code] || 'x')}<div class="grow">${body}</div></div>`;
  return `<div class="card c-erreur${cls ? ` ${esc(cls)}` : ''}" role="alert"${k} data-code="${esc(x.code)}">${icon(ICONE[x.code] || 'x')}<div>${body}</div></div>`;
}

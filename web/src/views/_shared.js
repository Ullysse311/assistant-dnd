/* Morceaux d'interface partagés par les écrans de base (fichier « _ » : non enregistré comme vue). */
import { THEMES, FAMILLES, themeInfo, preloadThemes } from '../core/theme.js';
import { th } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { emblem, icon } from '../core/icons.js';
import { LANGS, getLang } from '../core/i18n.js';
import { store } from '../core/store.js';

/**
 * Grille d'aperçus de thèmes (radios name=theme), rangés par famille (3.0). Chaque carte porte la classe theme-<id> : elle
 * montre l'en-tête, la matière, une carte, un bouton et une puce du thème, avec ses polices.
 * o : { value, compact, withAuto, action }
 */
export function themePicker({ value = 'auto', compact = false, withAuto = true, action = 'set-theme', name = 'theme' } = {}) {
  preloadThemes(); // 3.0 (UX13) : les aperçus prennent leurs couleurs dès que les feuilles des thèmes arrivent
  const card = (x) => `<label class="tcard theme-${x.id}" data-key="t-${x.id}">
      <input type="radio" name="${name}" value="${x.id}" data-a="${action}"${value === x.id ? ' checked' : ''}>
      <span class="tc-ok" aria-hidden="true">${icon('check')}</span>
      <span class="tc-h">${emblem(x.motif)}<b>${th('theme.' + x.id)}</b></span>
      <span class="tc-b"><span class="tc-card">${compact ? '' : `<i>${th('theme.' + x.id + '.desc')}</i>`}<span class="tc-btns" aria-hidden="true"><span class="tc-btn">${th('ui.ok')}</span><span class="tc-chip">${th('vis.group')}</span></span></span></span>
    </label>`;
  const auto = withAuto ? `<label class="check" data-key="auto"><input type="radio" name="${name}" value="auto" data-a="${action}"${value === 'auto' ? ' checked' : ''}><span>${th('settings.theme.auto')}<small>${th('settings.theme.autoHint')}</small></span></label>` : '';
  // 3.0 : un groupe par famille (nom et matière de la famille), puis ses thèmes, chacun avec sa couleur d'accent
  return `${auto}${FAMILLES.map((g) => `<p class="tgroup" data-key="g-${g}"><span>${th('theme.famille.' + g)}</span>${compact ? '' : `<small>${th('theme.famille.' + g + '.desc')}</small>`}</p><div class="tgrid${compact ? ' compact' : ''}" role="radiogroup" aria-label="${th('theme.famille.' + g)}" data-key="tg-${g}">${THEMES.filter((x) => x.famille === g).map(card).join('')}</div>`).join('')}`;
}

/** Sélecteur de langue (radios, action set-lang) ; chaque langue dite dans sa langue, marquée comme telle (lang, 2.10). */
export function langSeg({ action = 'set-lang', label = true } = {}) {
  const cur = getLang();
  return `<span class="seg sm" role="radiogroup" aria-label="${th('settings.lang')}">${LANGS.map((l) => `<label><input type="radio" name="lang" value="${l}" data-a="${action}"${l === cur ? ' checked' : ''}><span lang="${l}">${label ? th('lang.' + l) : esc(l.toUpperCase())}</span></label>`).join('')}</span>`;
}

/** En-tête des écrans d'accueil (emblème du thème courant, titre, sous-titre). */
export function authHead(theme, title, sub) {
  return `<header class="auth-h" data-key="auth-h">${emblem(themeInfo(theme).motif, 'xl')}<h1>${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</header>`;
}

// ------------------------------------------------------------ titres des fiches liées (md : [[entry:ID]] sans libellé)
const TITLES = new Map();
/** Types des fiches vers lesquelles pointent les liens automatiques (même liste que le serveur). */
export const LINKABLE = ['npc', 'place', 'faction', 'item', 'quest', 'creature', 'clue'];
/** Retient les titres d'entrées déjà affichées (listes, recherches) pour nommer les liens sans libellé. */
export function rememberTitles(list) { for (const e of list || []) if (e?.id && e.title) TITLES.set(e.id, e.title); return list; }
/**
 * Fonction titleOf(id) à passer à ctx.md(texte, { titleOf }) : liens et rétroliens de l'entrée affichée, entrées déjà vues,
 * fiche en cache ; à défaut, l'index des fiches liables (un seul chargement par campagne, mis en cache). '' si inconnu.
 */
export function titleOfFor(ctx, entry) {
  return (id) => {
    for (const l of [...(entry?.links || []), ...(entry?.backlinks || []), ...(entry?.children || [])]) if (l?.id === id && l.title) return l.title;
    if (TITLES.has(id)) return TITLES.get(id);
    if (!ctx?.cid) return '';
    const one = store.get(ctx.path(`/entries/${id}`));
    if (one?.title) return one.title;
    const idx = ctx.use(ctx.path(`/entries?type=${LINKABLE.join(',')}&withChildren=1&limit=500&sort=title`));
    rememberTitles(idx.data?.items);
    return TITLES.get(id) || '';
  };
}
/** Markdown d'une entrée avec les vrais titres de ses liens. */
export const mdEntry = (ctx, entry, text = entry?.body) => ctx.md(text || '', { titleOf: titleOfFor(ctx, entry) });

// ------------------------------------------------------------ « Précédemment… » (accueil, invité)
/** Dernière session terminée publiée au groupe (data.status === 'ended') : { entry, loading, error }. */
export function lastEndedSession(ctx) {
  const q = ctx.use(ctx.path('/entries?type=session&visibility=group&status=ended&full=1&limit=10&sort=created'));
  const when = (e) => String(e.data?.endedAt || e.data?.date || e.createdAt || '');
  const items = (q.data?.items || []).filter((e) => e.data?.status === 'ended').sort((a, b) => when(b).localeCompare(when(a)));
  return { entry: items[0] || null, loading: q.loading, error: q.error };
}
/** Résumé d'une session (titre, date, corps Markdown avec les vrais titres des liens). */
export function sessionRecapHtml(ctx, e) {
  const text = String(e.body || e.data?.recap || '').trim(); // corps d'abord : un résumé corrigé (2.11) l'emporte
  const date = e.data?.date ? ctx.fmtDate(e.data.date + 'T12:00:00', 'long') : e.data?.endedAt ? ctx.fmtDate(e.data.endedAt, 'long') : '';
  return `<article class="card inner liens-recap" data-key="recap-${esc(e.id)}"><h3>${esc(e.title || '')}</h3>${date ? `<p class="small muted">${esc(date)}</p>` : ''}
    ${text ? `<div class="prose">${mdEntry(ctx, e, text.slice(0, 2000))}</div>` : `<p class="muted small">${th('liens.prev.noRecap')}</p>`}</article>`;
}

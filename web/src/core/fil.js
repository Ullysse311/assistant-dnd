/* Fil d'Ariane, « Récents » et dernières visites des rubriques (3.0, UX2). Chargé avec le noyau de campagne (src/noyau.js) :
   la coquille (socle) l'appelle par ses points d'extension (hooks.crumbs, hooks.visit, hooks.recentsMenu), rien n'alourdit
   le socle.
   - Fil d'Ariane sous l'en-tête : Espace › Onglet (s'il réunit plusieurs écrans) › Écran › Fiche ouverte ; le premier
     maillon mène au hub de l'espace (Compagnie, MJ) ou à son premier écran. Au téléphone, il n'apparaît que lorsqu'une
     fiche ou un écran de second rang est ouvert (trois maillons ou plus) ; au PC, dès deux maillons.
   - Récents : les huit derniers écrans ou fiches ouverts (préférence de campagne `recents`), dans le menu de l'en-tête.
   - Dernières visites (`hubSeen`) : date de la dernière ouverture de chaque rubrique d'un hub (« nouveau depuis ta visite »).
   Copie locale immédiate (repli hors ligne, lue par le hub), écriture dans les préférences de campagne regroupée (au plus
   une toutes les 15 s, et en quittant la page) pour ne pas écrire à chaque changement d'écran. */
import { esc, ls } from './util.js';
import { t, th } from './i18n.js';
import { icon } from './icons.js';
import { href } from './router.js';
import { api } from './api.js';
import { store } from './store.js';
import { getMe, campaignPrefs, cprefsPath } from './prefs.js';
import { hooks, viewLabel, spacesOf, spaceMemory } from './shell.js';
import { tabLanding } from './spaces.js';
import { shownTabs } from './epingles.js';
import { HUB_RUBRICS, pushRecent, cleanRecents, cleanHubSeen, RECENTS_MAX } from '../../../shared/hubs.js';

const viewHref = (ctx, id, extra = {}) => href({ cid: ctx.cid, view: id === 'dashboard' ? '' : id, ...extra });
const tabLabel = (tab) => (tab.views.length > 1 || tab.id !== tab.views[0].id ? t('fd.tab.' + tab.id) : viewLabel(tab.views[0]));

// ------------------------------------------------------------ fil d'Ariane
/** Nom de la fiche ouverte (entrée du wiki, personnage…) donné par la vue (`crumb(ctx)`), ou null. */
function itemLabel(ctx) {
  if (!ctx.route?.id || typeof ctx.view?.crumb !== 'function') return null;
  try { const l = ctx.view.crumb(ctx); return typeof l === 'string' && l.trim() ? l.trim().slice(0, 80) : null; } catch (e) { return null; }
}
/**
 * Maillons du fil : [{ label, href? }] (le dernier, l'écran affiché, sans lien). here : { space, tab } de locate().
 * Logique sans DOM (testée sous Node avec un contexte simulé).
 */
export function crumbsOf(ctx, here) {
  if (!ctx?.cid || !here?.space || !ctx.view) return [];
  const s = here.space;
  const onHub = s.hub && ctx.view.id === s.id;
  const out = [{ label: t('fd.space.' + s.id), href: s.hub ? viewHref(ctx, s.id) : viewHref(ctx, s.tabs[0].views[0].id), hub: !!s.hub }];
  if (!onHub) {
    const tab = here.tab;
    // onglet qui réunit plusieurs écrans (Salle des trophées) : son nom, puis l'écran
    if (tab && tab.views.length > 1) out.push({ label: tabLabel(tab), href: viewHref(ctx, tabLanding(tab, spaceMemory(ctx.cid))) });
    // écran attaché sans onglet à lui (#/c/…/e/<id>) : l'écran de son onglet (Wiki)
    const screen = tab && !tab.views.some((v) => v.id === ctx.view.id) ? tab.views[0] : ctx.view;
    out.push({ label: viewLabel(screen), href: viewHref(ctx, screen.id) });
    const item = itemLabel(ctx);
    if (item) out.push({ label: item, href: null });
  }
  out[out.length - 1].href = null;
  return out;
}
/** HTML du fil (liste ordonnée dans un repère « Fil d'Ariane ») ; '' s'il n'a qu'un maillon. */
export function crumbsHtml(ctx, crumbs) {
  if (!crumbs || crumbs.length < 2) return '';
  const items = crumbs.map((c, i) => {
    const last = i === crumbs.length - 1;
    const inner = c.href && !last ? `<a href="${esc(c.href)}">${esc(c.label)}</a>` : `<span${last ? ' aria-current="page"' : ''}>${esc(c.label)}</span>`;
    return `<li data-key="cr-${i}">${i ? `<span class="crumb-sep" aria-hidden="true">${icon('chev')}</span>` : ''}${inner}</li>`;
  }).join('');
  // data-hub : le premier maillon est un hub (c-fil.css : au PC, deux maillons ne se montrent que vers un hub, ailleurs
  // ils répéteraient la barre des espaces et les onglets)
  return `<nav class="crumbs" data-key="crumbs" data-depth="${crumbs.length}"${crumbs[0].hub ? ' data-hub="1"' : ''} aria-label="${th('nav.crumbs')}"><ol>${items}</ol></nav>`;
}

// ------------------------------------------------------------ récents et dernières visites
const navKey = (cid) => `gdg.nav.${getMe()?.id || 'anon'}.${cid}`;
/** État de navigation d'une campagne : { recents, hubSeen, navAt } (la plus récente, copie locale ou préférences). */
export function navState(cid) {
  if (!cid) return { recents: [], hubSeen: {}, navAt: 0 };
  const local = ls.get(navKey(cid), null);
  const cp = campaignPrefs(cid) || {};
  const server = { recents: cleanRecents(cp.recents) || [], hubSeen: cleanHubSeen(cp.hubSeen) || {}, navAt: Number(cp.navAt) || 0 };
  if (!local || (server.navAt > (Number(local.navAt) || 0))) return server;
  return { recents: cleanRecents(local.recents) || [], hubSeen: cleanHubSeen(local.hubSeen) || {}, navAt: Number(local.navAt) || 0 };
}
const pending = new Map(); // cid → minuterie d'écriture
const FLUSH_MS = 15000;
function saveNav(cid, next) {
  ls.set(navKey(cid), next);
  if (pending.has(cid)) return;
  pending.set(cid, setTimeout(() => flushNav(cid), FLUSH_MS));
}
/** Écrit tout de suite l'état de navigation dans les préférences de campagne (en quittant la page). */
export function flushNav(cid) {
  const ids = cid ? [cid] : [...pending.keys()];
  for (const id of ids) {
    clearTimeout(pending.get(id));
    pending.delete(id);
    const st = ls.get(navKey(id), null);
    if (!st || !getMe()) continue;
    // seulement les clés de navigation (le serveur fusionne) : jamais tout l'objet, pour ne pas écraser une
    // disposition ou un réglage changé ailleurs (autre appareil, autre onglet) ; la copie en mémoire suit sans
    // changer sa date (_at) et la copie locale des préférences n'est pas réécrite
    const patch = { recents: st.recents, hubSeen: st.hubSeen, navAt: st.navAt };
    const cur = store.get(cprefsPath(id));
    if (cur) store.set(cprefsPath(id), { ...cur, ...patch });
    api.patch(cprefsPath(id), patch, { label: 'prefs', collapse: true }).catch(() => {});
  }
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => flushNav());

let lastHash = null;
/**
 * Appelé après chaque rendu d'un écran de campagne (hooks.visit) : un nouvel écran entre en tête des récents (son titre
 * suit quand la fiche arrive) ; une rubrique d'un hub ouverte note la date de la visite.
 */
export function noteVisit(ctx, here) {
  if (!ctx?.cid || !ctx.view || !ctx.me || !ctx.role) return;
  const v = ctx.view.id;
  if (v === 'notfound') return;
  const id = ctx.route?.id && /^[A-Za-z0-9_-]{1,40}$/.test(ctx.route.id) ? ctx.route.id : null;
  const title = itemLabel(ctx);
  const st = navState(ctx.cid);
  const now = new Date().toISOString();
  if (ctx.route.hash !== lastHash) {
    lastHash = ctx.route.hash;
    const next = { ...st, recents: pushRecent(st.recents, { v, id, t: title }, now), navAt: Date.now() };
    // rubrique d'un hub : sa dernière visite (au plus une écriture par minute et par rubrique)
    const rub = here?.space?.hub && here.tab ? here.tab.id : null;
    if (rub && HUB_RUBRICS[here.space.id]?.[rub]) {
      const prev = Date.parse(st.hubSeen[rub] || '') || 0;
      if (Date.now() - prev > 60000) next.hubSeen = { ...st.hubSeen, [rub]: now.replace(/\.\d+Z$/, 'Z') };
    }
    saveNav(ctx.cid, next);
    return;
  }
  // même écran : le titre de la fiche est arrivé après le premier rendu
  const head = st.recents[0];
  if (title && head && head.v === v && (head.id || null) === id && head.t !== title) saveNav(ctx.cid, { ...st, recents: pushRecent(st.recents, { v, id, t: title }, head.at || now), navAt: Date.now() });
}

/** Section « Récents » du menu de l'en-tête (les écrans ouverts avant celui-ci) ; '' s'il n'y en a pas. */
export function recentsMenuHtml(ctx) {
  if (!ctx?.cid) return '';
  const all = new Map(spacesOf(ctx).flatMap((s) => [...(s.hub ? [[s.id, { id: s.id, icon: s.icon, hubOf: s.id }]] : []), ...s.tabs.flatMap((tab) => tab.views.map((v) => [v.id, v]))]));
  const curKey = `${ctx.view?.id}/${ctx.route?.id || ''}`;
  const list = navState(ctx.cid).recents.filter((r) => `${r.v}/${r.id || ''}` !== curKey && (all.has(r.v) || r.v === 'e' || r.v === 'wiki')).slice(0, RECENTS_MAX);
  if (!list.length) return '';
  const label = (r) => {
    const v = all.get(r.v);
    const base = v?.hubOf ? t('fd.space.' + v.hubOf) : v ? viewLabel(v) : t('nav.wiki');
    return r.t ? { main: r.t, sub: base } : { main: base, sub: '' };
  };
  return `<section class="menu-sec" aria-labelledby="menu-r"><h3 class="nav-more-h" id="menu-r">${icon('clock')}<span>${th('nav.recents')}</span></h3><ul class="list nav-recents" data-key="nav-recents">${list.map((r, i) => {
    const l = label(r);
    const v = all.get(r.v);
    return `<li data-key="rc-${i}"><a class="li-link" href="${esc(viewHref(ctx, r.v, r.id ? { id: r.id } : {}))}">${icon(v?.icon || 'book')}<span class="grow"><span class="t">${esc(l.main)}</span>${l.sub ? `<span class="s">${esc(l.sub)}</span>` : ''}</span></a></li>`;
  }).join('')}</ul></section>`;
}

// points d'extension de la coquille
hooks.crumbs = (ctx, here) => crumbsHtml(ctx, crumbsOf(ctx, here));
hooks.visit = noteVisit;
hooks.recentsMenu = recentsMenuHtml;
// onglets d'un espace à hub : les épinglés (et l'onglet courant), puis « Tout », dernier, qui mène au hub
hooks.tabs = (ctx, s, here) => shownTabs(s, ctx.cprefs?.hubPins, here?.tab?.id).map(({ tab }) => tab);
hooks.tabsTail = (ctx, s, here, rail) => {
  const on = !here?.tab;
  const cur = on ? ' aria-current="page"' : '';
  return rail
    ? `<a class="rail-s rail-s-tout${on ? ' on' : ''}" data-key="rst-tout" href="${esc(viewHref(ctx, s.id))}"${cur}>${icon('grid')}<span>${th('hub.all')}</span></a>`
    : `<a class="stab stab-tout${on ? ' on' : ''}" data-key="st-tout" href="${esc(viewHref(ctx, s.id))}"${cur}>${icon('grid')}<span>${th('hub.all')}</span></a>`;
};

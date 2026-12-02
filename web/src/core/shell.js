/* Coquille : en-tête (emblème, titre, synchro, annulation, Claude), rail de navigation à gauche (PC ≥ 900 px)
   et barre d'onglets en bas (téléphone). Les onglets sont les vues « nav » de la campagne, filtrées par rôle
   et par la préférence « onglets visibles » (cprefs.tabs). */
import { esc } from './util.js';
import { t, th, fmtNum } from './i18n.js';
import { icon, emblem } from './icons.js';
import { morph } from './dom.js';
import { href } from './router.js';
import { api } from './api.js';
import { themeInfo, currentTheme } from './theme.js';
import { canUndo, lastUndoLabel, onUndo } from './undo.js';
import { store } from './store.js';

let lastCtx = null;
/**
 * Points d'extension posés par les écrans (évite les imports circulaires cœur ↔ vues) :
 * - bell(ctx) → HTML de la cloche ;
 * - banner(ctx) → HTML d'un bandeau fixe sous l'en-tête (« C'est à toi », « Tu es le prochain »), '' sinon ;
 * - liveCombat(ctx) → vrai pendant un combat actif : l'onglet « Ce soir » du téléphone devient « Combat » (pastille).
 * Les données lues par banner et liveCombat sont suivies : la coquille se redessine quand elles changent.
 */
export const hooks = { bell: null, banner: null, liveCombat: null };
const MAX_TABS = 5;
let shellDeps = new Set();
store.onChange((key) => { if (lastCtx && (key === '*' || shellDeps.has(key))) lastCtx.render?.(); });

/** Groupes de navigation (rail sur PC, feuille « Plus » sur téléphone). Une vue peut déclarer navGroup. */
export const NAV_GROUPS = [
  { id: 'jouer', views: ['dashboard', 'session', 'combat', 'des', 'voyage'] },
  { id: 'espace', views: ['moi', 'fiche', 'carnet', 'sac', 'collections', 'objectifs'] },
  { id: 'commune', views: ['wiki', 'quetes', 'chronologie', 'butin', 'recherche', 'activite', 'rumeurs', 'citations', 'relations'] },
  { id: 'organiser', views: ['expeditions', 'dispos', 'carte', 'documents', 'boite'] },
  { id: 'mj', views: ['ecran-mj', 'preparation', 'rencontres', 'generateurs'] },
  { id: 'outils', views: ['claude', 'regles', 'succes', 'pantheon', 'armoiries', 'livre', 'aide', 'settings'] },
];
const groupOf = (v) => v.navGroup || NAV_GROUPS.find((g) => g.views.includes(v.id))?.id || 'outils';
/** Onglets du téléphone par défaut (avant tout réglage personnel) : l'essentiel de la table. */
export const DEFAULT_TABS = { player: ['dashboard', 'moi', 'session', 'wiki'], gm: ['dashboard', 'ecran-mj', 'session', 'wiki'], guest: ['dashboard', 'wiki', 'chronologie', 'regles'] };

/** Vues de navigation de la campagne, dans l'ordre (toutes, puis visibles). */
export function navViews(ctx) {
  const all = appViews().filter((v) => v.nav && v.scope !== 'global' && (!v.roles || v.roles.includes(ctx.role))).sort((a, b) => a.order - b.order);
  return all;
}
/** Vues regroupées pour le rail et la feuille « Plus » : [{ id, views }]. */
export function groupedViews(ctx, all = navViews(ctx)) {
  return NAV_GROUPS.map((g) => ({ id: g.id, views: all.filter((v) => groupOf(v) === g.id).sort((a, b) => { const ia = g.views.indexOf(a.id), ib = g.views.indexOf(b.id); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.order - b.order; }) })).filter((g) => g.views.length);
}
export function visibleTabs(ctx, all) {
  const pref = ctx.prefs?.tabs;
  const byId = new Map(all.map((v) => [v.id, v]));
  if (!Array.isArray(pref) || !pref.length) {
    // sans réglage : les onglets essentiels du rôle d'abord, puis le reste (rangé dans « Plus » sur téléphone)
    const first = (DEFAULT_TABS[ctx.role] || DEFAULT_TABS.player).map((id) => byId.get(id)).filter(Boolean);
    return [...first, ...all.filter((v) => !first.includes(v))];
  }
  const list = pref.map((id) => byId.get(id)).filter(Boolean);
  for (const v of all) if (v.pinned && !list.includes(v)) list.push(v); // les réglages restent toujours accessibles
  return list;
}

function syncHtml() {
  const s = api.sync.get();
  const short = t('sync.short.' + s.state, { n: s.pending });
  const long = t('sync.' + s.state, { n: s.pending });
  // nom accessible = texte visible d'abord (commande vocale), puis le détail
  const label = long.toLowerCase().startsWith(short.toLowerCase()) ? long : `${short} — ${long}`;
  return `<button type="button" class="sync" id="sync" data-a="sync-info" data-state="${s.state}" aria-label="${esc(label)}" title="${esc(long)}"><i aria-hidden="true"></i><b>${esc(t('sync.short.' + s.state, { n: s.pending }))}</b></button>`;
}
/** Met à jour seulement l'indicateur de synchro. */
export function renderSync() {
  const el = document.getElementById('sync');
  if (!el) return;
  const tpl = document.createElement('template');
  tpl.innerHTML = syncHtml();
  el.replaceWith(tpl.content.firstChild);
}

/** Dessine l'en-tête, le rail et les onglets pour le contexte de rendu courant. */
export function render(ctx) {
  lastCtx = ctx;
  const info = themeInfo(currentTheme());
  const all = navViews(ctx);
  const tabs = ctx.cid ? visibleTabs(ctx, all) : [];
  // en-tête : la campagne (ou l'appli) en titre, l'écran en sous-titre ; le vrai titre de page (h1) est dans la vue
  const viewTitle = t(ctx.view?.title || 'app.name');
  const main = ctx.campaign?.name || t('app.name');
  const undoLabel = canUndo() ? t('undo.label', { label: lastUndoLabel() }) : t('undo.none');
  // points d'extension des écrans : bandeau de tour et combat en cours (lectures suivies pour se redessiner)
  const ext = store.track(() => {
    let banner = '', live = false;
    if (ctx.cid && ctx.me) {
      try { banner = hooks.banner ? hooks.banner(ctx) || '' : ''; } catch (e) { console.error(e); banner = ''; }
      try { live = !!(hooks.liveCombat && hooks.liveCombat(ctx)); } catch (e) { console.error(e); live = false; }
    }
    return { banner, live };
  });
  shellDeps = ext.deps;
  const { banner, live } = ext.result;
  const topEl = document.getElementById('top');
  topEl.classList.toggle('has-banner', !!banner);

  morph(topEl, `
    ${emblem(info.motif)}
    <div class="top-t"><b>${esc(main)}</b><small>${esc(viewTitle)}</small></div>
    <div class="top-r">
      ${ctx.bellHtml || ''}
      ${syncHtml()}
 ${ctx.cid && ctx.role !== 'guest' ? `<button type="button" class="iconbtn hide-sm" data-a="cmd-open" aria-label="${th('nav.command')} (Ctrl+K)" title="${th('nav.command')} (Ctrl+K)">${icon('terminal')}</button>` : ''}
      <button type="button" class="iconbtn" data-a="undo" aria-label="${esc(undoLabel)}" title="${esc(undoLabel)}"${canUndo() ? '' : ' disabled'}>${icon('undo')}</button>
      <button type="button" class="btn ghost sm btn-claude" data-a="claude" aria-label="${th('claude.open')}">${icon('spark')}<span>${th('claude.name')}</span></button>
    </div>${banner ? `<div class="top-banner" data-key="top-banner">${banner}</div>` : ''}`);

  const cur = ctx.view?.id;
  const item = (v, cls2) => {
    const on = v.id === cur;
    // pastille « combat en cours » sur l'onglet Combat (texte pour les lecteurs d'écran)
    const dot = live && v.id === 'combat' ? `<i class="tab-dot" aria-hidden="true"></i><span class="sr"> · ${th('table.tab.live')}</span>` : '';
    return `<a class="${cls2}${dot ? ' tab-live' : ''}" data-key="n-${esc(v.id)}" href="${esc(href({ cid: ctx.cid, view: v.id === 'dashboard' ? '' : v.id }))}"${on ? ' aria-current="page"' : ''}>${icon(v.icon || 'grid')}<span>${th(v.navTitle || v.title)}</span>${dot}</a>`;
  };

  const me = ctx.me;
  morph(document.getElementById('rail'), `
    <a class="rail-brand" href="${ctx.cid ? esc(href({ cid: ctx.cid })) : '#/campaigns'}" data-key="brand">${emblem(info.motif)}<span><b>${th('app.name')}</b>${ctx.campaign ? `<small>${esc(ctx.campaign.name)}</small>` : ''}</span></a>
    <nav class="stack tight" aria-label="${th('nav.main')}" data-key="railnav">${ctx.cid ? railGroups(ctx, tabs, item) : `<a class="rail-i" href="#/campaigns"${ctx.view?.id === 'campaigns' ? ' aria-current="page"' : ''}>${icon('castle')}<span>${th('nav.campaigns')}</span></a><a class="rail-i" href="#/settings"${ctx.view?.id === 'settings' ? ' aria-current="page"' : ''}>${icon('gear')}<span>${th('nav.settings')}</span></a>`}</nav>
    <div class="rail-sep" data-key="sep"></div>
    ${ctx.cid ? `<a class="rail-i" data-key="camps" href="#/campaigns">${icon('castle')}<span>${th('nav.switchCampaign')}</span></a>` : ''}
    ${me ? `<div class="rail-user" data-key="user">${icon('user')}<span class="grow">${esc(me.displayName || me.username)}</span><button type="button" class="iconbtn sm" data-a="logout" aria-label="${th('auth.logout')}" title="${th('auth.logout')}">${icon('logout')}</button></div>` : ''}`);

  const { bar, more, overflow } = splitTabs(tabs, all, live);
  const tabsEl = document.getElementById('tabs');
  tabsEl.setAttribute('aria-label', t('nav.main'));
  morph(tabsEl, ctx.cid ? bar.map((v) => item(v, 'tab')).join('') + (more ? `<button type="button" class="tab" data-key="more" data-a="nav-more"${overflow.some((v) => v.id === cur) ? ' aria-current="page"' : ''}>${icon('more')}<span>${th('nav.more')}</span></button>` : '')
    : `<a class="tab" href="#/campaigns"${cur === 'campaigns' ? ' aria-current="page"' : ''}>${icon('castle')}<span>${th('nav.campaigns')}</span></a><a class="tab" href="#/settings"${cur === 'settings' ? ' aria-current="page"' : ''}>${icon('gear')}<span>${th('nav.settings')}</span></a>`);
}

/** Rail du PC : groupes repliables (le groupe de l'écran courant est toujours ouvert). */
function railGroups(ctx, tabs, item) {
  const visible = new Set(tabs.map((v) => v.id));
  const groups = groupedViews(ctx).map((g) => ({ ...g, views: g.views.filter((v) => visible.has(v.id)) })).filter((g) => g.views.length);
  const closed = new Set(Array.isArray(ctx.prefs?.railClosed) ? ctx.prefs.railClosed : []);
  return groups.map((g) => {
    const hasCur = g.views.some((v) => v.id === ctx.view?.id);
    const open = hasCur || !closed.has(g.id);
    return `<div class="rail-g" data-key="rg-${g.id}"><button type="button" class="rail-gh" data-a="rail-group" data-g="${g.id}" aria-expanded="${open}">${th('nav.group.' + g.id)}${icon(open ? 'chevron-down' : 'chevron-right')}</button>${open ? `<div class="stack tight">${g.views.map((v) => item(v, 'rail-i')).join('')}</div>` : ''}</div>`;
  }).join('');
}

let viewsGetter = () => [];
/** Branché par main.js : liste des vues enregistrées. */
export function setViewsGetter(fn) { viewsGetter = fn; }
const appViews = () => viewsGetter();
export const lastShellCtx = () => lastCtx;

/**
 * Barre d'onglets du téléphone : { bar, more, overflow }. Pendant un combat actif (live), l'onglet « Ce soir »
 * devient « Combat » s'il n'est pas déjà dans la barre ; « Ce soir » passe alors dans « Plus ».
 */
function splitTabs(tabs, all, live) {
  let bar = tabs;
  let more = false;
  if (bar.length > MAX_TABS) { bar = tabs.slice(0, MAX_TABS - 1); more = true; }
  if (live && !bar.some((v) => v.id === 'combat')) {
    const combat = all.find((v) => v.id === 'combat');
    const i = bar.findIndex((v) => v.id === 'session');
    if (combat && i >= 0) {
      bar = bar.map((v, k) => (k === i ? combat : v));
      if (!more) { more = true; if (bar.length >= MAX_TABS) bar = bar.slice(0, MAX_TABS - 1); }
    }
  }
  return { bar, more, overflow: tabs.filter((v) => !bar.includes(v)) };
}
/** Onglets en trop (bouton « Plus »). */
export function overflowTabs(ctx) {
  const all = navViews(ctx);
  let live = false;
  try { live = !!(ctx.cid && ctx.me && hooks.liveCombat && hooks.liveCombat(ctx)); } catch (e) { live = false; }
  return splitTabs(visibleTabs(ctx, all), all, live).overflow;
}

/** Détails de la synchro (feuille). */
export function syncDetails() {
  const s = api.sync.get();
  const q = api.queue.list();
  return `<p>${th('sync.' + s.state, { n: s.pending })}</p>${q.length ? `<ul class="list">${q.map((x) => `<li data-key="${esc(x.id)}"><span><span class="t">${esc(x.label ? t('sync.kind.' + x.label) : x.method)}</span><br><span class="s">${esc(x.method)} ${esc(x.url)}</span></span></li>`).join('')}</ul>` : ''}<p class="hint">${th('sync.help', { n: fmtNum(q.length) })}</p>`;
}

onUndo(() => { if (lastCtx) { const b = document.querySelector('#top [data-a="undo"]'); if (b) { const can = canUndo(); b.disabled = !can; const l = can ? t('undo.label', { label: lastUndoLabel() }) : t('undo.none'); b.setAttribute('aria-label', l); b.title = l; } } });

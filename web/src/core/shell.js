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

let lastCtx = null;
const MAX_TABS = 5;

/** Vues de navigation de la campagne, dans l'ordre (toutes, puis visibles). */
export function navViews(ctx) {
  const all = appViews().filter((v) => v.nav && v.scope !== 'global' && (!v.roles || v.roles.includes(ctx.role))).sort((a, b) => a.order - b.order);
  return all;
}
export function visibleTabs(ctx, all) {
  const pref = ctx.prefs?.tabs;
  if (!Array.isArray(pref) || !pref.length) return all;
  const byId = new Map(all.map((v) => [v.id, v]));
  const list = pref.map((id) => byId.get(id)).filter(Boolean);
  for (const v of all) if (v.pinned && !list.includes(v)) list.push(v); // les réglages restent toujours accessibles
  return list;
}

function syncHtml() {
  const s = api.sync.get();
  const label = t('sync.' + s.state, { n: s.pending });
  return `<button type="button" class="sync" id="sync" data-a="sync-info" data-state="${s.state}" aria-label="${esc(label)}" title="${esc(label)}"><i aria-hidden="true"></i><b>${esc(t('sync.short.' + s.state, { n: s.pending }))}</b></button>`;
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

  morph(document.getElementById('top'), `
    ${emblem(info.motif)}
    <div class="top-t"><b>${esc(main)}</b><small>${esc(viewTitle)}</small></div>
    <div class="top-r">
      ${syncHtml()}
      <button type="button" class="iconbtn" data-a="undo" aria-label="${esc(undoLabel)}" title="${esc(undoLabel)}"${canUndo() ? '' : ' disabled'}>${icon('undo')}</button>
      <button type="button" class="btn ghost sm btn-claude" data-a="claude" aria-label="${th('claude.open')}">${icon('spark')}<span>${th('claude.name')}</span></button>
    </div>`);

  const cur = ctx.view?.id;
  const item = (v, cls2) => {
    const on = v.id === cur;
    return `<a class="${cls2}" data-key="n-${esc(v.id)}" href="${esc(href({ cid: ctx.cid, view: v.id === 'dashboard' ? '' : v.id }))}"${on ? ' aria-current="page"' : ''}>${icon(v.icon || 'grid')}<span>${th(v.navTitle || v.title)}</span></a>`;
  };

  const me = ctx.me;
  morph(document.getElementById('rail'), `
    <a class="rail-brand" href="${ctx.cid ? esc(href({ cid: ctx.cid })) : '#/campaigns'}" data-key="brand">${emblem(info.motif)}<span><b>${th('app.name')}</b>${ctx.campaign ? `<small>${esc(ctx.campaign.name)}</small>` : ''}</span></a>
    <nav class="stack tight" aria-label="${th('nav.main')}" data-key="railnav">${ctx.cid ? tabs.map((v) => item(v, 'rail-i')).join('') : `<a class="rail-i" href="#/campaigns"${ctx.view?.id === 'campaigns' ? ' aria-current="page"' : ''}>${icon('castle')}<span>${th('nav.campaigns')}</span></a><a class="rail-i" href="#/settings"${ctx.view?.id === 'settings' ? ' aria-current="page"' : ''}>${icon('gear')}<span>${th('nav.settings')}</span></a>`}</nav>
    <div class="rail-sep" data-key="sep"></div>
    ${ctx.cid ? `<a class="rail-i" data-key="camps" href="#/campaigns">${icon('castle')}<span>${th('nav.switchCampaign')}</span></a>` : ''}
    ${me ? `<div class="rail-user" data-key="user">${icon('user')}<span class="grow">${esc(me.displayName || me.username)}</span><button type="button" class="iconbtn sm" data-a="logout" aria-label="${th('auth.logout')}" title="${th('auth.logout')}">${icon('logout')}</button></div>` : ''}`);

  let bar = tabs;
  let more = false;
  if (bar.length > MAX_TABS) { bar = tabs.slice(0, MAX_TABS - 1); more = true; }
  const tabsEl = document.getElementById('tabs');
  tabsEl.setAttribute('aria-label', t('nav.main'));
  morph(tabsEl, ctx.cid ? bar.map((v) => item(v, 'tab')).join('') + (more ? `<button type="button" class="tab" data-key="more" data-a="nav-more"${tabs.slice(MAX_TABS - 1).some((v) => v.id === cur) ? ' aria-current="page"' : ''}>${icon('more')}<span>${th('nav.more')}</span></button>` : '')
    : `<a class="tab" href="#/campaigns"${cur === 'campaigns' ? ' aria-current="page"' : ''}>${icon('castle')}<span>${th('nav.campaigns')}</span></a><a class="tab" href="#/settings"${cur === 'settings' ? ' aria-current="page"' : ''}>${icon('gear')}<span>${th('nav.settings')}</span></a>`);
}

let viewsGetter = () => [];
/** Branché par main.js : liste des vues enregistrées. */
export function setViewsGetter(fn) { viewsGetter = fn; }
const appViews = () => viewsGetter();
export const lastShellCtx = () => lastCtx;

/** Onglets en trop (bouton « Plus »). */
export function overflowTabs(ctx) {
  const tabs = visibleTabs(ctx, navViews(ctx));
  return tabs.length > MAX_TABS ? tabs.slice(MAX_TABS - 1) : [];
}

/** Détails de la synchro (feuille). */
export function syncDetails() {
  const s = api.sync.get();
  const q = api.queue.list();
  return `<p>${th('sync.' + s.state, { n: s.pending })}</p>${q.length ? `<ul class="list">${q.map((x) => `<li data-key="${esc(x.id)}"><span><span class="t">${esc(x.label ? t('sync.kind.' + x.label) : x.method)}</span><br><span class="s">${esc(x.method)} ${esc(x.url)}</span></span></li>`).join('')}</ul>` : ''}<p class="hint">${th('sync.help', { n: fmtNum(q.length) })}</p>`;
}

onUndo(() => { if (lastCtx) { const b = document.querySelector('#top [data-a="undo"]'); if (b) { const can = canUndo(); b.disabled = !can; const l = can ? t('undo.label', { label: lastUndoLabel() }) : t('undo.none'); b.setAttribute('aria-label', l); b.title = l; } } });

/* Coquille 2.0 : en-tête (sceau et synchro, campagne, cloche, recherche, menu), bandeau du personnage (HUD) sous
   l'en-tête, onglets de l'espace courant (#subnav), barre de cinq espaces en bas (téléphone) et rail compact à
   gauche (PC ≥ 900 px, 72 px, dépliable à 248 px). Les espaces et leurs onglets viennent de core/spaces.js, filtrés
   par rôle et par le réglage « écrans masqués » (prefs.hiddenTabs, ou l'ancien prefs.tabs relu). */
import { esc, ls } from './util.js';
import { t, th, fmtNum, has } from './i18n.js';
import { icon, emblem } from './icons.js';
import { morph } from './dom.js';
import { href } from './router.js';
import { api } from './api.js';
import { themeInfo, currentTheme } from './theme.js';
import { canUndo, lastUndoLabel, onUndo } from './undo.js';
import { store } from './store.js';
import { visibleSpaces, locate, landingView, tabLanding, barSpaces, isSpace, SPACES } from './spaces.js';
import { hudHtml, hudCharacter, hudSpaces } from './hud.js';
import { cleanIdList, LIMITS } from '../../../shared/listes.js';
import { offViewIds } from './modules.js';
import { noticeHtml } from './notices.js';

let lastCtx = null;
/**
 * Points d'extension posés par les écrans (évite les imports circulaires cœur ↔ vues) :
 * - bell(ctx) → HTML de la cloche ;
 * - banner(ctx) → HTML d'un bandeau fixe sous l'en-tête (« C'est à toi », « Tu es le prochain »), '' sinon ;
 * - pills(ctx) → HTML de pastilles posées dans l'en-tête (4.0 : sondage ouvert, qui ouvre une feuille), '' sinon ;
 * - liveCombat(ctx) → vrai pendant un combat actif : l'espace « Ce soir » devient « Combat » (pastille) ;
 * - hudCharacter(ctx) → personnage montré par le bandeau (la fiche affichée), sinon le personnage actif ;
 * - afterRender(ctx, { bare }) → appelé après chaque rendu d'écran (bulle des tutoriels, views/_aide.js) ;
 * - moduleOff(ctx, view) → HTML de l'écran d'un module éteint par le MJ (2.6, views/_modules.js) ;
 * - crumbs(ctx, here) → HTML du fil d'Ariane ; visit(ctx, here) → écran ouvert (récents, visites des rubriques) ;
 *   recentsMenu(ctx) → section « Récents » du menu ; tabs(ctx, space, here) → onglets montrés (espace à hub : les
 *   épinglés et le courant) ; tabsTail(ctx, space, here, rail) → lien « Tout » d'un espace à hub (3.0, UX2 :
 *   core/fil.js, chargé avec le noyau de campagne).
 * Les données lues par ces fonctions sont suivies : la coquille se redessine quand elles changent.
 */
export const hooks = { bell: null, banner: null, pills: null, liveCombat: null, hudCharacter: null, afterRender: null, moduleOff: null, crumbs: null, visit: null, recentsMenu: null, tabs: null, tabsTail: null };
let shellDeps = new Set();
store.onChange((key) => { if (lastCtx && (key === '*' || shellDeps.has(key))) lastCtx.render?.(); });

let viewsGetter = () => [];
/** Branché par main.js : liste des vues enregistrées. */
export function setViewsGetter(fn) { viewsGetter = fn; }
const appViews = () => viewsGetter();
export const lastShellCtx = () => lastCtx;

/** Vues de navigation de la campagne (toutes celles qu'un rôle peut ouvrir), dans l'ordre des espaces. */
export function navViews(ctx) {
  const out = [];
  for (const s of visibleSpaces({ views: appViews(), role: ctx.role, prefs: {}, off: offViewIds() })) for (const tab of s.tabs) out.push(...tab.views);
  return out;
}
/** Espaces visibles de la campagne courante (rôle + écrans masqués). */
export function spacesOf(ctx) {
  return ctx?.cid ? visibleSpaces({ views: appViews(), role: ctx.role, prefs: ctx.prefs || {}, off: offViewIds() }) : [];
}
/** Compatibilité 1.x : groupes de navigation = espaces ({ id, views }). */
export function groupedViews(ctx) {
  return spacesOf(ctx).map((s) => ({ id: s.id, views: s.tabs.flatMap((tab) => tab.views) }));
}

// ------------------------------------------------------------ mémoire des espaces (dernier écran ouvert)
const memKey = (cid) => `gdg.spaces.${cid}`;
export const spaceMemory = (cid) => (cid ? ls.get(memKey(cid), {}) || {} : {});
/** Retient le dernier écran ouvert de chaque espace (et de chaque onglet à plusieurs écrans). */
export function rememberView(ctx) {
  const id = ctx?.view?.id;
  if (!ctx?.cid || !id) return;
  const at = locate(spacesOf(ctx), id);
  if (!at?.tab) return;
  const mem = spaceMemory(ctx.cid);
  const key = 'tab:' + at.tab.id;
  if (mem[at.space.id] === id && (at.tab.views.length < 2 || mem[key] === id)) return;
  mem[at.space.id] = id;
  if (at.tab.views.length > 1) mem[key] = id;
  ls.set(memKey(ctx.cid), mem);
}
/** Adresse d'un espace : #/c/<cid>/<espace> mène au dernier écran ouvert (ou au premier). Renvoie l'id de vue ou null. */
export function spaceLanding(ctx, spaceId) {
  const s = spacesOf(ctx).find((x) => x.id === spaceId);
  return s ? landingView(s, spaceMemory(ctx.cid)) : null;
}
export { isSpace };

const viewHref = (ctx, id) => href({ cid: ctx.cid, view: id === 'dashboard' ? '' : id });
/** Libellé d'un écran dans son espace (« Ce soir » est l'espace : l'écran de séance s'y appelle « Séance »). */
export const viewLabel = (v) => (['dashboard', 'session', 'moi'].includes(v.id) ? t('fd.tab.' + v.id) : t(v.navTitle || v.title));
/**
 * Écrans épinglés (2.2, préférence de campagne `navPins`) : raccourcis dans le rail du PC et en tête du menu ☰.
 * Seuls les écrans encore permis au rôle sont gardés, dans l'ordre choisi.
 */
export function pinnedViews(ctx) {
  const pins = cleanIdList(ctx?.cprefs?.navPins, LIMITS.pins);
  if (!pins.length || !ctx.cid) return [];
  const all = new Map(navViews(ctx).map((v) => [v.id, v]));
  return pins.map((id) => all.get(id)).filter(Boolean);
}
/** Feuille « Écrans épinglés » : tous les écrans du rôle par espace, case « Épinglé », ordre des épinglés. */
export function pinsSheetBody(ctx) {
  const pins = pinnedViews(ctx);
  const ids = pins.map((v) => v.id);
  const full = ids.length >= LIMITS.pins;
  const order = pins.length ? `<h3 class="nav-more-h">${th('pin.order')}</h3><ul class="list pin-list" data-key="pin-order">${pins.map((v, i) => `<li data-key="po-${esc(v.id)}">${icon(v.icon || 'grid')}<span class="grow">${esc(viewLabel(v))}</span>
      <button type="button" class="iconbtn sm" data-a="pin-move" data-id="${esc(v.id)}" data-d="-1" aria-label="${th('dash.moveUp', { title: viewLabel(v) })}"${i === 0 ? ' disabled' : ''}>${icon('up')}</button>
      <button type="button" class="iconbtn sm" data-a="pin-move" data-id="${esc(v.id)}" data-d="1" aria-label="${th('dash.moveDown', { title: viewLabel(v) })}"${i === pins.length - 1 ? ' disabled' : ''}>${icon('down')}</button></li>`).join('')}</ul>` : '';
  const groups = visibleSpaces({ views: appViews(), role: ctx.role, prefs: {}, off: offViewIds() }).map((s) => `<section data-key="pg-${s.id}"><h3 class="nav-more-h">${icon(s.icon)}<span>${esc(spaceLabel(s.id))}</span></h3><ul class="list pin-list">${s.tabs.flatMap((tab) => tab.views).map((v) => {
    const on = ids.includes(v.id);
    return `<li data-key="pv-${esc(v.id)}"><label class="check"><input type="checkbox" data-a="pin-toggle" value="${esc(v.id)}"${on ? ' checked' : ''}${!on && full ? ' disabled' : ''}><span>${icon(v.icon || 'grid')} ${esc(viewLabel(v))}</span></label></li>`;
  }).join('')}</ul></section>`).join('');
  return `<p class="muted small">${th('pin.intro', { n: LIMITS.pins })}</p>${full ? `<p class="hint small">${th('pin.full', { n: LIMITS.pins })}</p>` : ''}${order}${groups}`;
}
/** Raccourcis épinglés du menu ☰ (pastilles), avec « Épingler… ». */
export function pinsMenuHtml(ctx) {
  const pins = pinnedViews(ctx);
  const cur = ctx.view?.id;
  return `<div class="nav-pins" data-key="nav-pins">${pins.map((v) => `<a href="${esc(viewHref(ctx, v.id))}"${v.id === cur ? ' aria-current="page"' : ''}>${icon(v.icon || 'grid')}<span>${esc(viewLabel(v))}</span></a>`).join('')}
    <button type="button" class="btn ghost sm" data-a="pins-edit">${icon('pin')}<span>${th(pins.length ? 'pin.edit' : 'pin.add')}</span></button></div>`;
}
const tabLabel = (ctx, tab) => (tab.views.length > 1 || tab.id !== tab.views[0].id ? t('fd.tab.' + tab.id) : viewLabel(tab.views[0]));
const spaceLabel = (id) => t('fd.space.' + id);

// ------------------------------------------------------------ synchro (dans le sceau sur téléphone)
function syncHtml() {
  const s = api.sync.get();
  const short = t('sync.short.' + s.state, { n: s.pending });
  const long = t('sync.' + s.state, { n: s.pending });
  // nom accessible = texte visible d'abord (commande vocale), puis le détail
  const label = long.toLowerCase().startsWith(short.toLowerCase()) ? long : `${short} — ${long}`;
  const info = themeInfo(currentTheme());
  return `<button type="button" class="sync" id="sync" data-a="sync-info" data-state="${s.state}" aria-label="${esc(label)}" title="${esc(long)}">${emblem(info.motif)}<i aria-hidden="true"></i><b>${esc(short)}</b></button>`;
}
/** Met à jour seulement l'indicateur de synchro. */
export function renderSync() {
  const el = document.getElementById('sync');
  if (!el) return;
  const tpl = document.createElement('template');
  tpl.innerHTML = syncHtml();
  el.replaceWith(tpl.content.firstChild);
}

// ------------------------------------------------------------ campagne archivée (2.6, A8)
/** Lecture seule pour tous : bandeau permanent, avant ceux des écrans ; le MJ la désarchive dans Réglages → Campagne. */
function archivedBanner(ctx) {
  if (!ctx.cid || !ctx.campaign?.archivedAt) return '';
  const manage = ctx.role === 'gm' && ctx.view?.id !== 'settings' ? `<div class="tb-acts"><a class="btn tb-btn" data-key="cv-arch-go" href="${esc(href({ cid: ctx.cid, view: 'settings', id: 'campagne' }))}">${th('cv.archived.manage')}</a></div>` : '';
  return `<section class="tb-turn cv-archbar" data-key="cv-archbar" aria-labelledby="cv-archbar-t"><div class="tb-txt">${icon('lock')}<b id="cv-archbar-t">${th('cv.archived.banner')}</b><span>${th('cv.archived.sub')}</span></div>${manage}</section>`;
}

// ------------------------------------------------------------ rendu
/** Dessine l'en-tête, le bandeau, les onglets de l'espace, la barre et le rail pour le contexte courant. */
export function render(ctx) {
  lastCtx = ctx;
  const info = themeInfo(currentTheme());
  const spaces = spacesOf(ctx);
  const here = ctx.cid ? locate(spaces, ctx.view?.id) : null;
  const mem = spaceMemory(ctx.cid);
  // points d'extension des écrans : bandeau de tour, combat en cours, bandeau du personnage (lectures suivies)
  const ext = store.track(() => {
    let banner = '', live = false, hud = '', notice = '', pills = '';
    // message à tous (2.7, A7) : partout, dans une campagne ou non
    if (ctx.me) { try { notice = noticeHtml(ctx); } catch (e) { console.error(e); notice = ''; } }
    if (ctx.cid && ctx.me) {
      try { banner = hooks.banner ? hooks.banner(ctx) || '' : ''; } catch (e) { console.error(e); banner = ''; }
      try { pills = hooks.pills ? hooks.pills(ctx) || '' : ''; } catch (e) { console.error(e); pills = ''; }
      try { live = !!(hooks.liveCombat && hooks.liveCombat(ctx)); } catch (e) { console.error(e); live = false; }
      if (here && hudSpaces.includes(here.space.id)) {
        try { const c = hudCharacter(ctx, hooks.hudCharacter); hud = c ? hudHtml(ctx, c) : ''; } catch (e) { console.error(e); hud = ''; }
      }
    }
    return { banner, live, hud, notice, pills };
  });
  shellDeps = ext.deps;
  const { live, hud, pills } = ext.result;
  const banner = ext.result.notice + archivedBanner(ctx) + ext.result.banner;
  const root = document.getElementById('app');
  root?.classList.toggle('rail-wide', !!ctx.prefs?.railWide);
  if (root) root.dataset.space = here?.space.id || '';

  // ---------------- en-tête : la campagne en titre, l'écran en sous-titre (le vrai titre de page, h1, est dans la vue)
  const topEl = document.getElementById('top');
  topEl.classList.toggle('has-banner', !!banner);
  topEl.classList.toggle('has-hud', !!hud);
  const viewTitle = t(ctx.view?.title || 'app.name');
  const main = ctx.campaign?.name || t('app.name');
  const undoLabel = canUndo() ? t('undo.label', { label: lastUndoLabel() }) : t('undo.none');
  const search = ctx.cid && appViews().some((v) => v.id === 'recherche');
  // « ? » à côté du nom de l'écran : aide de l'écran affiché (action globale help-here, views/_aide.js ; touche ?)
  const helpBtn = ctx.cid && ctx.me && ctx.view && ctx.view.id !== 'aide' && appViews().some((v) => v.id === 'aide')
    ? `<button type="button" class="top-help" data-key="help" data-a="help-here" aria-label="${esc(t('aide.here.btn', { view: viewTitle }))} (?)" title="${esc(t('aide.here.btn', { view: viewTitle }))} (?)">${icon('question')}</button>` : '';
  // 4.0 (socle-v4) : une seule barre de contexte. Le bandeau du personnage (écrans de jeu) et les pastilles (sondage)
  // sont dans la rangée de l'en-tête : à côté du titre à l'ordinateur, en seconde ligne de l'en-tête au téléphone
  // (CSS : grille de .top-row) ; la première ligne (48 px) se replie au défilement (installRepli)
  topEl.classList.toggle('has-pills', !!pills);
  morph(topEl, `
    <div class="top-row" data-key="top-row">
      ${syncHtml()}
      <div class="top-t"><b>${esc(main)}</b><span class="top-sub"><small>${esc(viewTitle)}</small>${helpBtn}</span></div>
      ${hud ? `<div class="top-hud" data-key="top-hud">${hud}</div>` : ''}
      ${pills ? `<div class="top-pills" data-key="top-pills">${pills}</div>` : ''}
      <div class="top-r">
        ${ctx.bellHtml || ''}
        ${search ? `<a class="iconbtn" data-key="find" href="${esc(href({ cid: ctx.cid, view: 'recherche' }))}" data-a="palette-open" data-prevent="1" aria-label="${th('fd.top.search')} (/)" title="${th('fd.top.search')} (/)">${icon('search')}</a>` : ''}
        ${ctx.cid && ctx.role !== 'guest' && !ctx.campaign?.archivedAt ? `<button type="button" class="iconbtn hide-sm" data-key="cmd" data-a="cmd-open" aria-label="${th('nav.command')} (Ctrl+K)" title="${th('nav.command')} (Ctrl+K)">${icon('terminal')}</button>` : ''}
        <button type="button" class="iconbtn" data-key="undo" data-a="undo" aria-label="${esc(undoLabel)}" title="${esc(undoLabel)}"${canUndo() ? '' : ' disabled'}>${icon('undo')}</button>
        <button type="button" class="btn ghost sm btn-claude hide-md" data-key="claude" data-a="claude" aria-label="${th('claude.open')}">${icon('spark')}<span>${th('claude.name')}</span></button>
        ${ctx.me ? `<button type="button" class="iconbtn" data-key="menu" data-a="menu-open" aria-label="${th('fd.top.menu')}" title="${th('fd.top.menu')}">${icon('menu')}</button>` : ''}
      </div>
    </div>${banner ? `<div class="top-banner" data-key="top-banner">${banner}</div>` : ''}`);
  installRepli();

  // ---------------- onglets de l'espace courant (et second rang pour un onglet à plusieurs écrans)
  const sub = document.getElementById('subnav');
  if (sub) {
    // 3.0 (UX2) : fil d'Ariane sous l'en-tête (core/fil.js) ; au téléphone, seulement à partir de trois maillons (CSS)
    let crumbs = '';
    if (here && hooks.crumbs) { try { crumbs = hooks.crumbs(ctx, here) || ''; } catch (e) { console.error(e); crumbs = ''; } }
    const tabsOn = !!(here && here.space.tabs.length > 1 || here?.tab?.views.length > 1);
    const showSub = tabsOn || !!crumbs;
    sub.hidden = !showSub;
    sub.classList.toggle('crumbs-only', !tabsOn);
    if (!tabsOn && showSub) morph(sub, `<div class="subnav-in" data-key="sn-crumbs">${crumbs}</div>`);
    else if (showSub) {
      const cur = ctx.view?.id;
      const s = here.space;
      // 3.0 (UX2) : espace à hub (Compagnie, MJ) : les onglets épinglés, l'onglet courant, puis « Tout » (le hub)
      const stabs = shownOf(ctx, s, here).map((tab) => {
        const on = here.tab && tab.id === here.tab.id;
        const to = on ? tab.views[0].id : tabLanding(tab, mem);
        const dot = live && tab.views.some((v) => v.id === 'combat') ? `<i class="tab-dot" aria-hidden="true"></i><span class="sr"> · ${th('table.tab.live')}</span>` : '';
        return `<a class="stab${on ? ' on' : ''}" data-key="st-${esc(tab.id)}" href="${esc(viewHref(ctx, to))}"${on ? ` aria-current="${tab.views.length > 1 && cur !== tab.views[0].id ? 'true' : 'page'}"` : ''}><span>${esc(tabLabel(ctx, tab))}</span>${dot}</a>`;
      }).join('') + tailOf(ctx, s, here, false);
      const group = here.tab && here.tab.views.length > 1
        ? `<div class="subnav-seg" data-key="sg-${esc(here.tab.id)}" role="group" aria-label="${esc(t('fd.nav.groupOf', { tab: tabLabel(ctx, here.tab) }))}">${here.tab.views.map((v) => `<a class="sseg${v.id === cur ? ' on' : ''}" data-key="sv-${esc(v.id)}" href="${esc(viewHref(ctx, v.id))}"${v.id === cur ? ' aria-current="page"' : ''}>${icon(v.icon || 'grid')}<span>${th(v.navTitle || v.title)}</span></a>`).join('')}</div>` : '';
      morph(sub, `<div class="subnav-in" data-key="sn-${esc(s.id)}">${crumbs}<div class="subnav-tabs" data-key="tabs">${stabs}</div>${group}</div>`);
      sub.setAttribute('aria-label', t('fd.nav.tabsOf', { space: spaceLabel(s.id) }));
      // l'onglet courant reste visible dans la bande qui défile
      requestAnimationFrame(() => { const on = sub.querySelector('.stab.on'); const row = sub.querySelector('.subnav-tabs'); if (on && row && (on.offsetLeft < row.scrollLeft || on.offsetLeft + on.offsetWidth > row.scrollLeft + row.clientWidth)) row.scrollLeft = on.offsetLeft - 16; });
    } else morph(sub, '');
  }

  // ---------------- barre du téléphone et rail du PC : les espaces
  const spaceItem = (s, cls2) => {
    const on = here?.space.id === s.id;
    // l'espace courant ramène à son premier écran ; un autre espace rouvre son dernier écran
    let to = on ? (s.hub ? s.id : s.tabs[0].views[0].id) : landingView(s, mem);
    let label = spaceLabel(s.id);
    let dot = '';
    if (s.id === 'soir' && live) {
      const combat = s.tabs.find((tab) => tab.views.some((v) => v.id === 'combat'));
      if (combat) { to = 'combat'; label = t('nav.combat'); dot = `<i class="tab-dot" aria-hidden="true"></i><span class="sr"> · ${th('table.tab.live')}</span>`; }
    }
    // rail compact (72 px) : libellé court (« Perso »), le nom complet en infobulle ; déplié ou barre : nom complet
    const short = cls2 === 'rail-i' && !ctx.prefs?.railWide && !dot ? t('fd.space.' + s.id + '.short') : label;
    return `<a class="${cls2}${dot ? ' tab-live' : ''}${on ? ' on' : ''}" data-key="sp-${s.id}" data-space="${s.id}" href="${esc(viewHref(ctx, to))}"${on ? ' aria-current="page"' : ''}${short !== label ? ` title="${esc(label)}"` : ''}>${icon(s.icon)}<span>${esc(short)}</span>${dot}</a>`;
  };
  const tabsEl = document.getElementById('tabs');
  tabsEl.setAttribute('aria-label', t('nav.main'));
  morph(tabsEl, ctx.cid ? barSpaces(spaces).map((s) => spaceItem(s, 'tab')).join('')
    : `<a class="tab" href="#/campaigns"${ctx.view?.id === 'campaigns' ? ' aria-current="page"' : ''}>${icon('castle')}<span>${th('nav.campaigns')}</span></a><a class="tab" href="#/settings"${ctx.view?.id === 'settings' ? ' aria-current="page"' : ''}>${icon('gear')}<span>${th('nav.settings')}</span></a>`);

  const me = ctx.me;
  const wide = !!ctx.prefs?.railWide;
  const railSub = (s) => (wide && here?.space.id === s.id && s.tabs.length > 1
    ? `<div class="rail-sub" data-key="rs-${s.id}">${shownOf(ctx, s, here).map((tab) => { const on = here.tab && tab.id === here.tab.id; return `<a class="rail-s${on ? ' on' : ''}" data-key="rst-${esc(tab.id)}" href="${esc(viewHref(ctx, on ? tab.views[0].id : tabLanding(tab, mem)))}"${on ? ' aria-current="true"' : ''}>${esc(tabLabel(ctx, tab))}</a>`; }).join('')}${tailOf(ctx, s, here, true)}</div>` : '');
  morph(document.getElementById('rail'), `
    <a class="rail-brand" href="${ctx.cid ? esc(href({ cid: ctx.cid })) : '#/campaigns'}" data-key="brand" aria-label="${esc(ctx.campaign?.name || t('app.name'))}">${emblem(info.motif)}<span><b>${th('app.name')}</b>${ctx.campaign ? `<small>${esc(ctx.campaign.name)}</small>` : ''}</span></a>
    <nav class="rail-nav" aria-label="${th('nav.main')}" data-key="railnav">${ctx.cid ? spaces.map((s) => spaceItem(s, 'rail-i') + railSub(s)).join('') + railPins(ctx)
      : `<a class="rail-i" href="#/campaigns"${ctx.view?.id === 'campaigns' ? ' aria-current="page"' : ''}>${icon('castle')}<span>${th('nav.campaigns')}</span></a><a class="rail-i" href="#/settings"${ctx.view?.id === 'settings' ? ' aria-current="page"' : ''}>${icon('gear')}<span>${th('nav.settings')}</span></a>`}</nav>
    <div class="rail-sep" data-key="sep"></div>
    <button type="button" class="rail-i rail-toggle" data-key="rtog" data-a="rail-toggle" aria-expanded="${wide}" aria-label="${th(wide ? 'fd.rail.collapse' : 'fd.rail.expand')}" title="${th(wide ? 'fd.rail.collapse' : 'fd.rail.expand')}">${icon(wide ? 'chevl' : 'chev')}<span>${th(wide ? 'fd.rail.collapse' : 'fd.rail.expand')}</span></button>
    ${ctx.cid ? `<a class="rail-i" data-key="camps" href="#/campaigns" title="${th('nav.switchCampaign')}">${icon('castle')}<span>${th('nav.switchCampaign')}</span></a>` : ''}
    ${me ? `<div class="rail-user" data-key="user">${icon('user')}<span class="grow">${esc(me.displayName || me.username)}</span><button type="button" class="iconbtn sm" data-a="logout" aria-label="${th('auth.logout')}" title="${th('auth.logout')}">${icon('logout')}</button></div>` : ''}`);
  // 3.0 (UX2) : écran ouvert → récents et dernière visite de la rubrique (core/fil.js)
  if (ctx.cid && here && hooks.visit) { try { hooks.visit(ctx, here); } catch (e) { console.error(e); } }
}

/** 4.0 (socle-v4) : au téléphone, la première ligne de l'en-tête (48 px) se replie quand on descend et revient dès qu'on
    remonte (data-replie sur #top) ; le bandeau du personnage et les pastilles restent. Une écoute passive. */
let repli = false;
function installRepli() {
  if (repli || typeof window === 'undefined') return;
  repli = true;
  let y0 = window.scrollY, frame = 0;
  window.addEventListener('scroll', () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const top = document.getElementById('top');
      const y = window.scrollY;
      if (!top) return;
      if (y < 64 || y < y0 - 8) top.removeAttribute('data-replie');
      else if (y > y0 + 8) top.setAttribute('data-replie', '');
      if (Math.abs(y - y0) > 8) y0 = y;
    });
  }, { passive: true });
}

/** Onglets montrés d'un espace (3.0 : hooks.tabs pour un espace à hub), et le lien « Tout » qui les suit. */
const shownOf = (ctx, s, here) => (s.hub && hooks.tabs ? hooks.tabs(ctx, s, here) : s.tabs);
const tailOf = (ctx, s, here, rail) => (s.hub && hooks.tabsTail ? hooks.tabsTail(ctx, s, here, rail) : '');

/** Écrans épinglés dans le rail du PC (sous les espaces). */
function railPins(ctx) {
  const pins = pinnedViews(ctx);
  if (!pins.length) return '';
  const wide = !!ctx.prefs?.railWide;
  return `<div class="rail-pins" data-key="rail-pins" role="group" aria-label="${th('pin.title')}"><span class="rail-pins-h" aria-hidden="true">${th(wide ? 'pin.title' : 'pin.short')}</span>${pins.map((v) => `<a class="rail-i rail-pin${ctx.view?.id === v.id ? ' on' : ''}" data-key="rp-${esc(v.id)}" href="${esc(viewHref(ctx, v.id))}" title="${esc(viewLabel(v))}">${icon(v.icon || 'grid')}<span>${esc(viewLabel(v))}</span></a>`).join('')}</div>`;
}

/** Écrans « en trop » (1.x) : sans objet en 2.0, gardé pour compatibilité. */
export function overflowTabs() { return []; }
export { SPACES };

/** Détails de la synchro (feuille). */
export function syncDetails() {
  const s = api.sync.get();
  const q = api.queue.list();
  return `<p>${th('sync.' + s.state, { n: s.pending })}</p>${q.length ? `<ul class="list">${q.map((x) => `<li data-key="${esc(x.id)}"><span><span class="t">${esc(x.label && has('sync.kind.' + x.label) ? t('sync.kind.' + x.label) : x.method)}</span><br><span class="s">${esc(x.method)} ${esc(x.url)}</span></span></li>`).join('')}</ul>` : ''}<p class="hint">${th('sync.help', { n: fmtNum(q.length) })}</p>`;
}

/** Plan de la campagne (menu de l'en-tête) : tous les espaces et leurs écrans, pour y aller d'un geste. */
export function siteMapHtml(ctx) {
  const cur = ctx.view?.id;
  return spacesOf(ctx).map((s) => `<section class="nav-more-s" data-key="nm-${s.id}"><h3 class="nav-more-h">${icon(s.icon)}<span>${esc(spaceLabel(s.id))}</span></h3><div class="nav-more-g">${s.tabs.flatMap((tab) => tab.views).map((v) => `<a class="nav-more-i" href="${esc(viewHref(ctx, v.id))}"${v.id === cur ? ' aria-current="page"' : ''}>${icon(v.icon || 'grid')}<span>${esc(viewLabel(v))}</span></a>`).join('')}</div></section>`).join('');
}

onUndo(() => {
  if (!lastCtx) return;
  const b = document.querySelector('#top [data-a="undo"]');
  if (b) { const can = canUndo(); b.disabled = !can; const l = can ? t('undo.label', { label: lastUndoLabel() }) : t('undo.none'); b.setAttribute('aria-label', l); b.title = l; }
});

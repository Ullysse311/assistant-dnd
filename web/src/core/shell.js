/* Coquille (4.0 premium, design/premium/contrat.md § 5) : barre latérale du PC (256 px dès 1000 px, repliable en rail
   de 72 px ; campagne, recherche, espaces, épinglés, « À la table », carte « moi »), en-tête givré (fil d'Ariane,
   onglets de l'espace courant #subnav, actions, menu « … »), et au téléphone en-tête, pilules et barre de cinq espaces
   en bas. Les espaces et leurs onglets viennent de core/spaces.js, filtrés par rôle et par le réglage « écrans
   masqués » (prefs.hiddenTabs, ou l'ancien prefs.tabs relu) ; les règles pures sont dans core/coquille.js. */
import { esc, ls } from './util.js';
import { t, th, fmtNum, has } from './i18n.js';
import { icon, emblem, lucide } from './icons.js';
import { morph } from './dom.js';
import { href } from './router.js';
import { api } from './api.js';
import { themeInfo, currentTheme } from './theme.js';
import { canUndo, lastUndoLabel, onUndo } from './undo.js';
import { store } from './store.js';
import { visibleSpaces, locate, landingView, tabLanding, barSpaces, isSpace, SPACES } from './spaces.js';
import { cleanIdList, LIMITS } from '../../../shared/listes.js';
import { offViewIds, typeCampagne } from './modules.js';
import { noticeHtml } from './notices.js';
import { disposition, ICONES_ESPACES } from './coquille.js';
import { TIER_SETTLE_MS } from './mise-en-page.js';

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
 *   core/fil.js, chargé avec le noyau de campagne) ;
 * - 4.0 premium (core/coquille-table.js, noyau) : table(ctx) → section « À la table » de la barre latérale ;
 *   portrait(ctx, c) → portrait de la carte « moi » ; enJeu(ctx) → vrai pendant une session en cours (pastille) ;
 * - 4.3 (cure du socle) : hud → bandeau du personnage (core/hud.js : { html, character, spaces, ligne }), posé par le
 *   noyau de campagne (il n'est montré que dans une campagne, qui ne s'affiche qu'avec lui).
 * - 4.3 (cure du socle) : regles → version de règles de la campagne affichée (core/ruleset.js : { campagne(settings, cid),
 *   resolveur() }), posé par le noyau de campagne ; core/app.js l'appelle à chaque rendu (sans noyau : aucune campagne).
 * Les données lues par ces fonctions sont suivies : la coquille se redessine quand elles changent.
 */
export const hooks = { bell: null, banner: null, pills: null, liveCombat: null, hudCharacter: null, afterRender: null, moduleOff: null, crumbs: null, visit: null, recentsMenu: null, tabs: null, tabsTail: null, table: null, portrait: null, enJeu: null, hud: null, regles: null };
// 4.3 (cure du socle) : bandeau du personnage (core/hud.js), posé par le noyau de campagne (hooks.hud) ; sans lui, rien
const hudCharacter = (ctx, pick) => (hooks.hud ? hooks.hud.character(ctx, pick) : null);
const hudHtml = (ctx, c, o) => (hooks.hud ? hooks.hud.html(ctx, c, o) : '');
const hudLigne = (ctx, c) => (hooks.hud ? hooks.hud.ligne(ctx, c) : null);
const hudSpaces = () => hooks.hud?.spaces || [];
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
 * Écrans épinglés (2.2, préférence de campagne `navPins`) : raccourcis dans la barre latérale du PC et en tête du menu « … ».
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
/** Raccourcis épinglés du menu « … » (pastilles), avec « Épingler… ». */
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

// ------------------------------------------------------------ disposition (4.0 premium)
const mq = (q) => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(q) : null);
const MQ_PC = mq('(min-width: 900px)');
const MQ_LARGE = mq('(min-width: 1000px)');
/** Disposition du dernier rendu de la coquille. */
let dispoRendue = null;
let dispoAttente = 0;
/**
 * Fenêtre qui passe un palier de la coquille (900 ou 1000 px) : on redessine une fois la largeur stable, et seulement si
 * la disposition a vraiment changé (une capture pleine page passe un instant par 1 × 1 px ; une fenêtre qu'on
 * redimensionne revient souvent au même palier), comme core/mise-en-page.js watchTier. Un formulaire de l'écran en
 * cours de saisie (data-saisie) n'est pas redessiné : seule la coquille l'est, ses listes et ses cases gardent la saisie.
 */
const surPalier = () => {
  clearTimeout(dispoAttente);
  dispoAttente = setTimeout(() => {
    const ctx = lastCtx;
    if (!ctx || navDisposition(ctx.prefs) === dispoRendue) return;
    if (document.querySelector('#view form[data-saisie]')) render(ctx);
    else ctx.render?.();
  }, TIER_SETTLE_MS);
};
for (const m of [MQ_PC, MQ_LARGE]) m?.addEventListener?.('change', surPalier);
/** Disposition de la coquille pour ces préférences et la fenêtre : 'tel', 'compacte' (rail de 72 px) ou 'ouverte' (256 px). */
export const navDisposition = (prefs) => disposition(prefs, !!MQ_PC?.matches, !!MQ_LARGE?.matches);
const spaceIcon = (s) => (ICONES_ESPACES[s.id] ? lucide(ICONES_ESPACES[s.id]) : icon(s.icon));
const roleKey = (ctx) => (ctx.role === 'gm' ? 'gm' : ctx.role === 'guest' ? 'guest' : 'player');

// ------------------------------------------------------------ rendu
/**
 * Dessine la coquille pour le contexte courant (4.0 premium, design/premium/contrat.md § 5) :
 * - téléphone (< 900 px) : en-tête (sceau et synchro, écran et campagne, deux actions — annuler s'il y a quelque chose à
 *   annuler, sinon la recherche — puis la cloche, et le menu « … »), pilules de l'espace (#subnav) puis bandeau du
 *   personnage dans l'en-tête, barre de cinq espaces en bas (#tabs) ;
 * - PC : barre latérale (#rail : campagne et son type, recherche, espaces, épinglés, « À la table », carte « moi » en une
 *   ligne « PV, CA », synchro et repli) ou rail compact de 72 px ; en-tête givré : fil d'Ariane, onglets segmentés, aide
 *   de l'écran, pastilles, puis jour/nuit, annuler, cloche, Claude et menu « … » (la barre de commande y est rangée) ;
 *   sur Ce soir et Personnage, le bandeau du personnage (au besoin en seconde ligne, core/coquille.css).
 */
export function render(ctx) {
  lastCtx = ctx;
  const info = themeInfo(currentTheme());
  const spaces = spacesOf(ctx);
  const here = ctx.cid ? locate(spaces, ctx.view?.id) : null;
  const mem = spaceMemory(ctx.cid);
  const dispo = navDisposition(ctx.prefs);
  const tel = dispo === 'tel', ouverte = dispo === 'ouverte';
  dispoRendue = dispo;
  // points d'extension des écrans : bandeau de tour, combat en cours, bandeau du personnage (lectures suivies)
  const ext = store.track(() => {
    let banner = '', live = false, hud = '', notice = '', pills = '', table = '', moi = null, enJeu = false;
    // message à tous (2.7, A7) : partout, dans une campagne ou non
    if (ctx.me) { try { notice = noticeHtml(ctx); } catch (e) { console.error(e); notice = ''; } }
    if (ctx.cid && ctx.me) {
      try { banner = hooks.banner ? hooks.banner(ctx) || '' : ''; } catch (e) { console.error(e); banner = ''; }
      try { pills = hooks.pills ? hooks.pills(ctx) || '' : ''; } catch (e) { console.error(e); pills = ''; }
      try { live = !!(hooks.liveCombat && hooks.liveCombat(ctx)); } catch (e) { console.error(e); live = false; }
      try { enJeu = !!(hooks.enJeu && hooks.enJeu(ctx)); } catch (e) { console.error(e); enJeu = false; }
      try { moi = hudCharacter(ctx, hooks.hudCharacter); } catch (e) { console.error(e); moi = null; }
      // le bandeau : dans l'en-tête des espaces de jeu (Ce soir, Personnage), au téléphone comme au PC ; la carte « moi »
      // de la barre latérale ouverte n'en garde qu'une ligne (PV, CA), comme le prototype (4.0, premium-finitions)
      if (moi && here && hudSpaces().includes(here.space.id)) {
        try { hud = hudHtml(ctx, moi, { key: 'hud', nuit: tel }); } catch (e) { console.error(e); hud = ''; }
      }
      if (ouverte && hooks.table) { try { table = hooks.table(ctx) || ''; } catch (e) { console.error(e); table = ''; } }
    }
    return { banner, live, hud, notice, pills, table, moi, enJeu };
  });
  shellDeps = ext.deps;
  const { live, hud, pills, table, moi, enJeu } = ext.result;
  const banner = ext.result.notice + archivedBanner(ctx) + ext.result.banner;
  const root = document.getElementById('app');
  root?.classList.toggle('rail-wide', ouverte);
  if (root) { root.dataset.space = here?.space.id || ''; root.dataset.nav = dispo; }

  // ---------------- en-tête
  const topEl = document.getElementById('top');
  const viewTitle = t(ctx.view?.title || 'app.name');
  const main = ctx.campaign?.name || t('app.name');
  const undoLabel = canUndo() ? t('undo.label', { label: lastUndoLabel() }) : t('undo.none');
  const search = ctx.cid && appViews().some((v) => v.id === 'recherche');
  // « ? » à côté du nom de l'écran : aide de l'écran affiché (action globale help-here, views/_aide.js ; touche ?)
  const helpLabel = `${esc(t('aide.here.btn', { view: viewTitle }))} (?)`;
  const helpBtn = ctx.cid && ctx.me && ctx.view && ctx.view.id !== 'aide' && appViews().some((v) => v.id === 'aide')
    ? `<button type="button" class="top-help" data-key="help" data-a="help-here" aria-label="${helpLabel}" title="${helpLabel}">${lucide('circle-help')}</button>` : '';
  const sub = subnavHtml(ctx, here, mem, live);
  const hudTop = hud;
  const night = document.documentElement.dataset.ambient === 'night';
  const bell = (ctx.bellHtml || '').replace(icon('bell'), lucide('bell'));
  // un bouton d'icône de l'en-tête : nom accessible et infobulle identiques
  const ib = (key, a, label, ic, more = '') => `<button type="button" class="iconbtn" data-key="${key}" data-a="${a}" aria-label="${label}" title="${label}"${more}>${lucide(ic)}</button>`;
  const findBtn = search ? `<a class="iconbtn" data-key="find" href="${esc(href({ cid: ctx.cid, view: 'recherche' }))}" data-a="palette-open" data-prevent="1" aria-label="${th('fd.top.search')} (/)" title="${th('fd.top.search')} (/)">${lucide('search')}</a>` : '';
  const undoBtn = ib('undo', 'undo', esc(undoLabel), 'undo-2', canUndo() ? '' : ' disabled');
  topEl.classList.toggle('has-banner', !!banner);
  topEl.classList.toggle('has-hud', !!hudTop);
  topEl.classList.toggle('has-pills', !!pills);
  topEl.classList.toggle('has-sub', !!sub.html);
  topEl.classList.toggle('sans-onglets', !sub.tabs);
  morph(topEl, `<div class="top-row" data-key="top-row">${tel ? syncHtml() : ''}<div class="top-t" data-key="titre"><b>${esc(viewTitle)}</b><small>${esc(main)}</small></div>${sub.html}${helpBtn}`
    + (pills ? `<div class="top-pills" data-key="top-pills">${pills}</div>` : '')
    + (hudTop ? `<div class="top-hud" data-key="top-hud">${hudTop}</div>` : '')
    + `<div class="top-r" data-key="top-r">`
    + (tel
      // téléphone : deux actions, comme le prototype (4.0, premium-finitions) : « Annuler » quand il y a quelque chose à
      // annuler, sinon la loupe (la recherche est aussi dans le menu « … »), puis la cloche
      ? (canUndo() ? undoBtn : findBtn) + bell
      // PC : la recherche est dans la barre latérale (ouverte ou compacte)
      : ib('night', 'ambient-toggle', th('fd.top.night'), 'sun-moon', ` aria-pressed="${night}"`) + undoBtn + bell)
    + (tel ? '' : `<button type="button" class="btn-claude" data-key="claude" data-a="claude" aria-label="${th('claude.open')}">${lucide('sparkles')}<span>${th('claude.name')}</span></button>`)
    + (ctx.me ? ib('menu', 'menu-open', th('fd.top.menu'), 'ellipsis') : '')
    + `</div></div>${banner ? `<div class="top-banner" data-key="top-banner">${banner}</div>` : ''}`);
  const subEl = document.getElementById('subnav');
  if (subEl) {
    // l'onglet courant reste visible dans la bande qui défile
    // (positions à l'écran : au PC, la bande suit le fil d'Ariane, offsetLeft compterait sa largeur)
    requestAnimationFrame(() => { const on = subEl.querySelector('.stab.on'), row = subEl.querySelector('.subnav-tabs'); if (!on || !row) return; const r = row.getBoundingClientRect(), o = on.getBoundingClientRect(); if (o.left < r.left || o.right > r.right) row.scrollLeft += o.left - r.left - 16; });
  }
  placerEntete();
  installRepli();

  // ---------------- barre du téléphone et barre latérale du PC : les espaces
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
    // rail compact (72 px) : libellé court (« Perso »), le nom complet en infobulle ; barre latérale ou barre : nom complet
    const short = cls2 === 'rail-i' && !ouverte && !dot ? t('fd.space.' + s.id + '.short') : label;
    // session en cours : pastille « En jeu » sur Ce soir (barre latérale ouverte) ; ailleurs, un point vert (l'accueil le dit)
    const pastille = s.id === 'soir' && enJeu && !dot
      ? (cls2 === 'rail-i' && ouverte ? `<span class="pastille"><i class="point" aria-hidden="true"></i>${th('coq.live')}</span>` : '<i class="tab-dot en-jeu" aria-hidden="true"></i>') : '';
    return `<a class="${cls2}${dot ? ' tab-live' : ''}${on ? ' on' : ''}" data-key="sp-${s.id}" data-space="${s.id}" href="${esc(viewHref(ctx, to))}"${on ? ' aria-current="page"' : ''}${short !== label ? ` title="${esc(label)}"` : ''}>${spaceIcon(s)}<span>${esc(short)}</span>${dot}${pastille}</a>`;
  };
  // hors campagne : liste des campagnes et réglages du compte
  const horsCampagne = (cls2) => `<a class="${cls2}" href="#/campaigns"${ctx.view?.id === 'campaigns' ? ' aria-current="page"' : ''}>${lucide('castle')}<span>${th('nav.campaigns')}</span></a><a class="${cls2}" href="#/settings"${ctx.view?.id === 'settings' ? ' aria-current="page"' : ''}>${lucide('settings')}<span>${th('nav.settings')}</span></a>`;
  const tabsEl = document.getElementById('tabs');
  tabsEl.setAttribute('aria-label', t('nav.main'));
  morph(tabsEl, ctx.cid ? barSpaces(spaces).map((s) => spaceItem(s, 'tab')).join('') : horsCampagne('tab'));

  const me = ctx.me;
  const railEl = document.getElementById('rail');
  railEl.setAttribute('aria-label', t(ctx.cid ? 'coq.side' : 'coq.side.app'));
  const role = th('role.' + roleKey(ctx));
  // sous le nom de la campagne, son type (West Marches, campagne classique, entre joueurs), comme le prototype ; le rôle
  // est lu avec (4.0, premium-finitions)
  const typeC = ctx.cid ? typeCampagne() : null;
  const sousCamp = typeC === 'wm' ? th('pf.camp.wm') : typeC === 'joueurs' ? th('pf.camp.joueurs') : typeC === 'classic' ? th('pf.camp.classic') : '';
  const camp = `<a class="rail-camp" data-key="camp" href="#/campaigns"${ctx.cid ? ` title="${th('nav.switchCampaign')}"` : ''}>${emblem(info.motif)}<span class="rail-camp-t">`
    + (ctx.cid ? `<b>${esc(main)}</b><small>${sousCamp || role}</small></span>${lucide('chevrons-up-down', 'rail-chev')}<span class="sr">${sousCamp ? ` (${role})` : ''} — ${th('nav.switchCampaign')}</span></a>`
      : `<b>${th('app.name')}</b>${me ? `<small>${esc(me.displayName || me.username)}</small>` : ''}</span></a>`);
  const find = search ? `<button type="button" class="rail-find" data-key="rfind" data-a="palette-open" title="${th('coq.find.long')}">${lucide('search')}<span>${th('fd.top.search')}</span><kbd aria-hidden="true">Ctrl K</kbd></button>` : '';
  // carte « moi » (barre latérale ouverte) : portrait, nom (vers la fiche) et une ligne « PV, CA » avec sa mini-barre,
  // comme le prototype, puis les réglages ; le bandeau complet est dans l'en-tête de Ce soir et de Personnage
  // (4.0, premium-finitions)
  let ligne = null;
  if (ouverte && moi) { try { ligne = hudLigne(ctx, moi); } catch (e) { console.error(e); ligne = null; } }
  const ton = ligne?.ton === 'bad' ? ' bas' : ligne?.ton === 'warn' ? ' moyen' : '';
  const moiHtml = ouverte && ctx.cid && me ? `<div class="rail-moi" data-key="moi" role="group" aria-label="${th('table.me.title')}"><div class="rail-moi-h">`
    + (moi && hooks.portrait ? hooks.portrait(ctx, moi) : `<span class="rail-moi-av" aria-hidden="true">${lucide('user-round')}</span>`)
    + (moi ? `<a class="rail-moi-t" href="${esc(href({ cid: ctx.cid, view: 'fiche', id: moi.id }))}" title="${esc(t('coq.moi.sheet', { name: moi.name }))}"><b>${esc(moi.name)}</b><small class="num">${ligne ? esc(ligne.texte) : th('table.me.title')}</small>`
      + (ligne ? `<span class="mini-pv${ton}" aria-hidden="true"><i style="width:${ligne.pct}%"></i></span>` : '') + '</a>'
      : `<span class="rail-moi-t"><b>${esc(me.displayName || me.username)}</b><small>${role}</small></span>`)
    + `<a class="iconbtn rail-reg" data-key="reg" href="${esc(href({ cid: ctx.cid, view: 'settings' }))}" aria-label="${th('nav.settings')}" title="${th('nav.settings')}">${lucide('settings')}</a></div></div>` : '';
  const replier = th(ouverte ? 'fd.rail.collapse' : 'fd.rail.expand');
  morph(railEl, `${camp}${find}<nav class="rail-nav" aria-label="${th('nav.main')}" data-key="railnav">${ctx.cid ? spaces.map((s) => spaceItem(s, 'rail-i')).join('') + railPins(ctx, ouverte) : horsCampagne('rail-i')}</nav>`
    + `${table}<div class="rail-sep" data-key="sep"></div>${moiHtml}<div class="rail-pied" data-key="pied">${tel ? '' : syncHtml()}`
    + `<button type="button" class="rail-toggle" data-key="rtog" data-a="rail-toggle" aria-expanded="${ouverte}" aria-label="${replier}" title="${replier}">${lucide('panel-left')}</button></div>`);
  // 3.0 (UX2) : écran ouvert → récents et dernière visite de la rubrique (core/fil.js)
  if (ctx.cid && here && hooks.visit) { try { hooks.visit(ctx, here); } catch (e) { console.error(e); } }
}

/**
 * Onglets de l'espace courant (#subnav, dans l'en-tête) : fil d'Ariane, onglets (pilules au téléphone, contrôle
 * segmenté au PC) et second rang d'un onglet à plusieurs écrans. Renvoie { html, tabs }.
 */
function subnavHtml(ctx, here, mem, live) {
  // 3.0 (UX2) : fil d'Ariane (core/fil.js) ; au téléphone, seulement à partir de trois maillons (CSS)
  let crumbs = '';
  if (here && hooks.crumbs) { try { crumbs = hooks.crumbs(ctx, here) || ''; } catch (e) { console.error(e); crumbs = ''; } }
  const tabsOn = !!((here && here.space.tabs.length > 1) || here?.tab?.views.length > 1);
  if (!tabsOn && !crumbs) return { html: '', tabs: false };
  if (!tabsOn) return { html: `<nav class="subnav crumbs-only" id="subnav" data-key="subnav"><div class="subnav-in" data-key="sn-crumbs">${crumbs}</div></nav>`, tabs: false };
  const cur = ctx.view?.id;
  const s = here.space;
  // 3.0 (UX2) : espace à hub (Compagnie, MJ) : les onglets épinglés, l'onglet courant, puis « Tout » (le hub)
  const stabs = shownOf(ctx, s, here).map((tab) => {
    const on = here.tab && tab.id === here.tab.id;
    const to = on ? tab.views[0].id : tabLanding(tab, mem);
    const dot = live && tab.views.some((v) => v.id === 'combat') ? `<i class="tab-dot" aria-hidden="true"></i><span class="sr"> · ${th('table.tab.live')}</span>` : '';
    return `<a class="stab${on ? ' on' : ''}" data-key="st-${esc(tab.id)}" href="${esc(viewHref(ctx, to))}"${on ? ` aria-current="${tab.views.length > 1 && cur !== tab.views[0].id ? 'true' : 'page'}"` : ''}><span>${esc(tabLabel(ctx, tab))}</span>${dot}</a>`;
  }).join('') + tailOf(ctx, s, here);
  const group = here.tab && here.tab.views.length > 1
    ? `<div class="subnav-seg" data-key="sg-${esc(here.tab.id)}" role="group" aria-label="${esc(t('fd.nav.groupOf', { tab: tabLabel(ctx, here.tab) }))}">${here.tab.views.map((v) => `<a class="sseg${v.id === cur ? ' on' : ''}" data-key="sv-${esc(v.id)}" href="${esc(viewHref(ctx, v.id))}"${v.id === cur ? ' aria-current="page"' : ''}>${icon(v.icon || 'grid')}<span>${th(v.navTitle || v.title)}</span></a>`).join('')}</div>` : '';
  return { html: `<nav class="subnav" id="subnav" data-key="subnav" aria-label="${esc(t('fd.nav.tabsOf', { space: spaceLabel(s.id) }))}"><div class="subnav-in" data-key="sn-${esc(s.id)}">${crumbs}<div class="subnav-tabs" data-key="tabs">${stabs}</div>${group}</div></nav>`, tabs: true };
}

/**
 * 4.0 (premium-finitions) : au PC, place les onglets et le bandeau du personnage dans l'en-tête selon la place, pour que
 * rien ne soit coupé ni ne passe sous les actions (core/coquille.css) :
 * - data-onglets="dessous" : le fil d'Ariane et les onglets ne tiennent pas avec l'aide, les pastilles et les actions
 *   (rail compact de 900 à 999 px, barre latérale ouverte sur un petit PC) : ils passent en seconde ligne, entiers, et le
 *   nom de l'écran revient en tête ;
 * - data-bandeau="dessous" : le bandeau ne tient pas dans la première ligne, ou il a des états à montrer : il passe dessous ;
 * - data-fil="dessous" : les onglets tiennent, mais pas avec le fil d'Ariane, qui s'efface à l'œil (il redirait l'onglet
 *   courant ; toujours lu par un lecteur d'écran).
 * revue-ecrans (4.0.2) : les vues groupées d'un onglet (.subnav-seg) comptent avec les onglets ; le fil, s'il tient en
 * partie (FIL_MIN), est borné au reste de la ligne (--fil-max) et se tronque, sans quoi la ligne passait à la ligne et
 * renvoyait les actions dessous ; onglets dessous, il s'efface aussi quand leur ligne ne lui laisse pas FIL_MIN.
 * Seules des largeurs naturelles (indépendantes de la disposition retenue) sont mesurées : aucune oscillation.
 */
let filMesure = { texte: '', l: 0, tete: 0 };
const FIL_MIN = 120; // en dessous, un fil tronqué ne se lit plus (« C › S › P… ») : il s'efface
/**
 * Largeurs du fil d'Ariane, maillons entiers (un maillon tronqué compte sa largeur pleine) : l, le fil entier ; tete, ce
 * qu'il lui faut au moins pour se lire (les premiers maillons entiers, le dernier tronqué à FIL_FIN px).
 */
const FIL_FIN = 56;
function largeurFil(fil) {
  let l = 0, n = 0, fin = 0;
  const kids = fil.querySelectorAll('li > *');
  kids.forEach((x, i) => { const w = x instanceof HTMLElement ? x.scrollWidth : 0; l += w; n++; if (i === kids.length - 1) fin = w; });
  const tout = Math.ceil(l + 2 * Math.max(0, n - 1) + 4);
  return { l: tout, tete: Math.min(tout, tout - fin + FIL_FIN) };
}
function placerEntete() {
  const top = document.getElementById('top');
  const row = top?.querySelector(':scope > .top-row');
  if (!top || !(row instanceof HTMLElement)) return;
  if (enteteObs && !enteteObs.vu) { enteteObs.vu = true; enteteObs.obs.observe(top); }
  const pose = (k, v) => { if (v) { if (top.dataset[k] !== 'dessous') top.dataset[k] = 'dessous'; } else if (k in top.dataset) delete top.dataset[k]; };
  if (!MQ_PC?.matches) { pose('onglets', false); pose('bandeau', false); pose('fil', false); top.style.removeProperty('--fil-max'); return; }
  const GAP = 8;
  const el = (sel) => { const e = row.querySelector(sel); return e instanceof HTMLElement && e.getClientRects().length ? e : null; };
  const larg = (sel) => { const e = el(sel); return e ? e.offsetWidth + GAP : 0; };
  const dispo = row.clientWidth - 4;
  const actions = larg(':scope > .top-help') + larg(':scope > .top-pills') + larg(':scope > .top-r');
  const tabs = el(':scope > #subnav .subnav-tabs');
  const fil = el(':scope > #subnav .crumbs');
  // revue-ecrans : les vues groupées d'un onglet (Panthéon, Succès, Armoiries) restent entières avec les onglets : comptées
  const seg = tabs ? el(':scope > #subnav .subnav-seg') : null;
  const IN = 12; // écart entre fil, onglets et vues groupées (#subnav .subnav-in, var(--s-3))
  // le fil d'Ariane cède d'abord (tronqué, puis caché : les onglets, « Tout » et la barre latérale mènent aux mêmes
  // écrans), puis les onglets passent dessous, avec lui
  const seuls = tabs ? tabs.scrollWidth + GAP + (seg ? seg.scrollWidth + IN : 0) : 0;
  // largeur naturelle du fil (maillons entiers, même s'il est tronqué) : mesurée quand il est visible ; effacé, celle de
  // son dernier texte (sinon 160 px)
  const filTexte = fil?.textContent || '';
  if (fil && top.dataset.fil !== 'dessous') filMesure = { texte: filTexte, ...largeurFil(fil) };
  const connu = filMesure.texte === filTexte;
  const filL = !fil ? 0 : connu ? filMesure.l : 160;
  const filTete = !fil ? 0 : connu ? Math.max(filMesure.tete, Math.min(filL, FIL_MIN)) : Math.min(filL, FIL_MIN); // place minimale lisible
  const filCompte = Math.min(filL, 160); // ce que le fil coûte au moins sur la ligne (il se tronque au-delà)
  const ongletsDessous = !!tabs && seuls + actions > dispo;
  const hud = el(':scope > .top-hud .hud-main');
  const titre = el(':scope > .top-t');
  const nom = titre ? Math.min(titre.scrollWidth, 240) + GAP : 0;
  const tete = ongletsDessous ? nom : tabs ? seuls + (fil ? filCompte + IN : 0) : nom + (fil ? filCompte + GAP : 0);
  const bandeauDessous = !!hud && (!!el(':scope > .top-hud .hud-states') || tete + actions + hud.offsetWidth + GAP > dispo);
  // place du fil sur la première ligne : le reste, une fois onglets, bandeau et actions posés ; trop peu, il s'efface. La
  // ligne passe à la ligne avant de rétrécir (flex-wrap) : sa largeur est bornée ici (--fil-max) pour qu'il se tronque
  const reste = Math.floor(dispo - seuls - actions - IN - (hud && !bandeauDessous ? hud.offsetWidth + GAP : 0));
  // onglets dessous : le fil partage leur ligne ; trop étroit là aussi, il s'efface (le nom de l'écran est revenu en tête)
  const resteDessous = Math.floor(dispo - seuls + GAP - IN);
  const filCache = !!tabs && !!fil && (ongletsDessous ? resteDessous : reste) < filTete;
  const place = ongletsDessous ? resteDessous : reste;
  if (tabs && fil && !filCache && place < filL) top.style.setProperty('--fil-max', `${Math.max(place, 0)}px`);
  else top.style.removeProperty('--fil-max');
  pose('onglets', ongletsDessous);
  pose('bandeau', bandeauDessous);
  pose('fil', filCache);
}
/** Suivi de la largeur de l'en-tête (fenêtre redimensionnée, barre latérale repliée) : on replace, à l'image suivante :
    replacer change la hauteur de l'en-tête observé, ce qui, fait pendant la notification, donnerait l'erreur « ResizeObserver
    loop completed with undelivered notifications ». */
const enteteObs = typeof ResizeObserver === 'function' ? (() => {
  let largeur = 0, image = 0;
  return { vu: false, obs: new ResizeObserver((entries) => {
    const w = Math.round(entries[0]?.contentRect?.width || 0);
    if (w === largeur) return;
    largeur = w;
    if (!image) image = requestAnimationFrame(() => { image = 0; placerEntete(); });
  }) };
})() : null;

/** 4.0 (socle-v4, premium) : au téléphone, l'en-tête se replie quand on descend et revient dès qu'on remonte
    (data-replie sur #top) : la première ligne et les pilules s'effacent, le bandeau du personnage (ou le bandeau de
    tour) reste ; sans eux, tout l'en-tête s'efface. Le décalage est mesuré (--repli). Une écoute passive. */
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
      else if (y > y0 + 8 && !top.hasAttribute('data-replie')) {
        const reste = top.querySelector(':scope > .top-row > .top-hud') || top.querySelector(':scope > .top-banner');
        top.style.setProperty('--repli', `${-(reste instanceof HTMLElement ? reste.offsetTop : top.offsetHeight)}px`);
        top.setAttribute('data-replie', '');
      }
      if (Math.abs(y - y0) > 8) y0 = y;
    });
  }, { passive: true });
}

/** Onglets montrés d'un espace (3.0 : hooks.tabs pour un espace à hub), et le lien « Tout » qui les suit. */
const shownOf = (ctx, s, here) => (s.hub && hooks.tabs ? hooks.tabs(ctx, s, here) : s.tabs);
const tailOf = (ctx, s, here) => (s.hub && hooks.tabsTail ? hooks.tabsTail(ctx, s, here) : '');

/** Écrans épinglés dans la barre latérale du PC (sous les espaces). */
function railPins(ctx, ouverte) {
  const pins = pinnedViews(ctx);
  if (!pins.length) return '';
  return `<div class="rail-pins" data-key="rail-pins" role="group" aria-label="${th('pin.title')}"><span class="rail-pins-h" aria-hidden="true">${th(ouverte ? 'pin.title' : 'pin.short')}</span>${pins.map((v) => `<a class="rail-i rail-pin${ctx.view?.id === v.id ? ' on' : ''}" data-key="rp-${esc(v.id)}" href="${esc(viewHref(ctx, v.id))}" title="${esc(viewLabel(v))}">${icon(v.icon || 'grid')}<span>${esc(viewLabel(v))}</span></a>`).join('')}</div>`;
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

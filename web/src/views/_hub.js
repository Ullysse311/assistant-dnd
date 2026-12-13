/* Hubs de navigation (3.0, UX2) : la page d'accueil des espaces Compagnie (#/c/<cid>/compagnie) et MJ (#/c/<cid>/mj).
   Chaque rubrique (onglet de l'espace) est une carte : icône, nom, ce qu'on y trouve, son compteur et ses nouveautés
   depuis ta dernière visite (un seul appel : GET …/hubs/:space, compté côté serveur avec tes droits), et une épingle :
   quatre rubriques épinglées restent dans les onglets de l'espace, les autres sont ici (« Tout »). Une rubrique qui
   réunit plusieurs écrans (Salle des trophées) mène à chacun. « Reprendre » rouvre le dernier écran ouvert dans l'espace
   (la mémoire des espaces de la 2.0 n'est pas perdue). Les adresses de chaque écran ne changent pas. */
import { spacesOf, spaceMemory, viewLabel } from '../core/shell.js';
import { tabLanding } from '../core/spaces.js';
import { pinnedTabIds, togglePin, PINS_MAX } from '../core/epingles.js';
import { navState } from '../core/fil.js';
import { seenParam } from '../../../shared/hubs.js';
import { has } from '../core/i18n.js';
import { horsCarte } from './_table-joueurs.js'; // 4.0 (table-joueurs)

const tabLabel = (ctx, tab) => (tab.views.length > 1 || tab.id !== tab.views[0].id ? ctx.t('fd.tab.' + tab.id) : viewLabel(tab.views[0]));
const tabIcon = (tab) => (tab.id === 'trophees' ? 'star' : tab.views[0].icon || 'grid');
const hubKey = (ctx, space) => ctx.path(`/hubs/${space}?seen=${encodeURIComponent(seenParam(space, navState(ctx.cid).hubSeen))}`);

/** Espace affiché par le hub (null : pas pour ce rôle, ou tous ses écrans éteints). */
export const hubSpace = (ctx, id) => spacesOf(ctx).find((s) => s.id === id && s.hub) || null;

function cardHtml(ctx, s, tab, { pinned, full, item }) {
  const { esc, th, icon } = ctx;
  const name = tabLabel(ctx, tab);
  const to = tabLanding(tab, spaceMemory(ctx.cid));
  const desc = has('hub.d.' + tab.id) ? ctx.t('hub.d.' + tab.id) : '';
  const count = item && typeof item.count === 'number' ? `<span class="pill line hub-n" title="${th('hub.count', { n: item.count })}"><b class="num">${ctx.fmtNum(item.count)}</b><span class="sr"> ${th('hub.count', { n: item.count })}</span></span>` : '';
  const fresh = item?.fresh ? `<span class="pill brand hub-new" title="${th('hub.freshLong', { n: item.fresh })}">${th('hub.fresh', { n: item.fresh })}<span class="sr"> · ${th('hub.freshLong', { n: item.fresh })}</span></span>` : '';
  const subs = tab.views.length > 1 ? `<div class="chips hub-subs" role="group" aria-label="${esc(name)}">${tab.views.map((v) => `<a class="chip" href="${esc(ctx.href({ cid: ctx.cid, view: v.id }))}">${icon(v.icon || 'grid')}<span>${esc(viewLabel(v))}</span></a>`).join('')}</div>` : '';
  const pinLabel = th(pinned ? 'hub.unpin' : 'hub.pin', { name });
  return `<li class="hub-i${pinned ? ' pinned' : ''}" data-key="h-${esc(tab.id)}" data-tab="${esc(tab.id)}"><article class="card hub-card" aria-labelledby="hc-${esc(tab.id)}">
    <a class="hub-link" href="${esc(ctx.href({ cid: ctx.cid, view: to }))}" data-vt="hub-${esc(tab.id)}"><span class="hub-ic" aria-hidden="true">${icon(tabIcon(tab))}</span>
      <span class="hub-txt"><span class="hub-t" id="hc-${esc(tab.id)}">${esc(name)}</span>${desc ? `<span class="hub-d">${esc(desc)}</span>` : ''}</span></a>
    <div class="hub-meta">${count}${fresh}</div>${subs}
    <button type="button" class="iconbtn bordered hub-pin${pinned ? ' on' : ''}" data-a="hub-pin" data-space="${esc(s.id)}" data-id="${esc(tab.id)}" aria-pressed="${pinned}" aria-label="${pinLabel}" title="${!pinned && full ? th('hub.pinFull') : pinLabel}"${!pinned && full ? ' data-full="1"' : ''}>${icon('pin')}</button>
  </article></li>`;
}

/** Rendu du hub d'un espace. */
export function hubRender(ctx, spaceId) {
  const { th, esc, icon } = ctx;
  const title = ctx.t('fd.space.' + spaceId);
  const head = `<header class="view-h hub-h" data-key="head"><div><h1>${esc(title)}</h1><p>${th('hub.intro.' + spaceId)}</p></div></header>`;
  if (!ctx.campaign) return `${head}<div class="card"><span class="skel" style="width:40%"></span><span class="skel"></span></div>`;
  const s = hubSpace(ctx, spaceId);
  // revue-ecrans : l'espace du MJ ouvert par un joueur (ancienne adresse, lien collé) dit « Réservé au MJ », comme ses écrans
  if (!s && spaceId === 'mj' && ctx.role !== 'gm') return `<header class="view-h hub-h" data-key="head"><div><h1>${esc(title)}</h1></div></header><div class="card empty" data-key="gm-only"><p>${icon('lock')}</p><p><b>${th('mj.gmOnly')}</b></p><p class="muted">${th('mj.gmOnly.hint')}</p><a class="btn primary" href="${esc(ctx.href({ cid: ctx.cid }))}">${icon('home')}<span>${th('nav.dashboard')}</span></a></div>`;
  if (!s) return `${head}<div class="card empty"><p>${th('app.notFound')}</p></div>`;
  const q = ctx.use(hubKey(ctx, spaceId));
  const items = q.data?.items || {};
  const pins = pinnedTabIds(s, ctx.cprefs?.hubPins);
  const full = pins.length >= PINS_MAX;
  const last = spaceMemory(ctx.cid)[s.id];
  const lastView = last && s.tabs.flatMap((tab) => tab.views).find((v) => v.id === last);
  const resume = lastView ? `<a class="card hub-resume" data-key="resume" href="${esc(ctx.href({ cid: ctx.cid, view: lastView.id }))}">${icon('undo')}<span class="grow"><b>${th('hub.resume')} · ${esc(viewLabel(lastView))}</b><small>${th('hub.resumeHint')}</small></span>${icon('chev')}</a>` : '';
  const custom = Array.isArray(ctx.cprefs?.hubPins?.[spaceId]);
  const bar = `<div class="row between hub-bar" data-key="bar"><p class="small muted hub-count" aria-live="polite">${icon('pin')} ${th('hub.pins', { n: pins.length, max: PINS_MAX })}</p>${custom ? `<button type="button" class="btn ghost sm" data-a="hub-pins-reset" data-space="${esc(spaceId)}">${icon('refresh')}<span>${th('hub.pinReset')}</span></button>` : ''}</div>`;
  const cards = s.tabs.map((tab) => cardHtml(ctx, s, tab, { pinned: pins.includes(tab.id), full, item: items[tab.id] })).join('');
  // 4.0 (table-joueurs) : la Compagnie présente aussi les personnages hors Grimoire de la table
  const tj = spaceId === 'compagnie' ? horsCarte(ctx) : '';
  return `${head}${resume}${bar}<ul class="hub-grid" data-key="grid-${esc(spaceId)}" aria-label="${esc(title)}">${cards}</ul>${tj}`;
}

function savePins(ctx, spaceId, next, msg) {
  const prev = ctx.cprefs?.hubPins ?? null;
  ctx.setCampaignPrefs({ hubPins: { ...(prev || {}), [spaceId]: next } });
  ctx.pushUndo(ctx.t('hub.undo.pin'), () => ctx.setCampaignPrefs({ hubPins: prev }));
  if (msg) ctx.announce(msg);
}

export const hubActions = {
  'hub-pin': (el, ctx) => {
    const s = hubSpace(ctx, el.dataset.space);
    if (!s) return;
    const tab = s.tabs.find((x) => x.id === el.dataset.id);
    if (!tab) return;
    const name = tabLabel(ctx, tab);
    const was = pinnedTabIds(s, ctx.cprefs?.hubPins).includes(tab.id);
    const next = togglePin(s, ctx.cprefs?.hubPins, tab.id);
    if (!next) { ctx.toast(ctx.t('hub.pinFull'), { type: 'warn' }); return; }
    savePins(ctx, s.id, next, ctx.t(was ? 'hub.unpinned' : 'hub.pinned', { name }));
    // le focus reste sur l'épingle de la même carte après le rendu
    ctx.render();
    requestAnimationFrame(() => document.querySelector(`.hub-grid [data-a="hub-pin"][data-id="${CSS.escape(tab.id)}"]`)?.focus());
  },
  'hub-pins-reset': (el, ctx) => {
    const prev = ctx.cprefs?.hubPins ?? null;
    const next = { ...(prev || {}) };
    delete next[el.dataset.space];
    ctx.setCampaignPrefs({ hubPins: next });
    ctx.pushUndo(ctx.t('hub.undo.pin'), () => ctx.setCampaignPrefs({ hubPins: prev }));
    ctx.announce(ctx.t('hub.pins', { n: PINS_MAX, max: PINS_MAX }));
  },
};

/* Chronologie : les sessions dans l'ordre (date réelle et date en jeu selon le calendrier de la campagne),
   présents, résumé (corps de l'entrée « session »), fil de la session dépliable, butin de la session ;
   « Précédemment… » en tête : le résumé de la dernière session. Depuis la 2.11, le résumé et les lignes du fil se
   corrigent sur place (_notes-seance.js) ; ?corriger=<id> ouvre le résumé de cette soirée à corriger. */
import { describe as calDescribe, DEFAULT as CAL } from '../../../shared/calendar.js';
import { split, totalCp } from '../../../shared/loot.js';
import { t } from '../core/i18n.js';
import * as W from './_wiki.js';
import { sortSessions, sessionDate, gameDateParts } from './_wikilib.js';
import * as NS from './_notes-seance.js';

export const sessKey = (ctx) => ctx.path('/entries?type=session&limit=300&full=1');
export const lootKey = (ctx) => ctx.path('/entries?type=loot&limit=300&full=1');
const FEED_ICON = { note: 'note', loot: 'coin', kill: 'sword', quote: 'wkQuote', clue: 'search', npc: 'user', place: 'pin', death: 'flame', level: 'star', rest: 'moon', other: 'more' };

/** Date en jeu lisible, sans texte figé dans une langue (les noms de mois viennent du calendrier du MJ). */
export function gameDateText(ctx, gd) {
  const cal = ctx.campaign?.settings?.calendar;
  const custom = cal && Array.isArray(cal.months) && cal.months.length;
  const p = gameDateParts(gd, custom ? cal : CAL, calDescribe);
  if (!p) return '';
  const era = custom && cal.era ? ` ${cal.era}` : '';
  if (p.kind === 'text') return p.text;
  if (p.kind === 'festival') return t('wiki.cal.festival', { name: p.name, day: p.day, year: p.year }) + era;
  return t('wiki.cal.date', { day: p.day, month: custom ? p.monthName : t('wiki.cal.month', { n: p.month + 1 }), year: p.year }) + era;
}
/** Résumé d'une session : son corps (corrigé, 2.11), sinon le résumé validé en fin de soirée (données d'avant la 2.11). */
export const recapOf = (s) => String(s?.body || s?.data?.recap || '').trim();
/** Sessions lisibles, de la plus ancienne à la plus récente. */
export const sessionsOf = (items) => sortSessions((items || []).filter((s) => !s.deletedAt));
/** La dernière session terminée qui a un résumé (sinon la dernière session tout court). */
export function lastRecap(sessions) {
  const done = [...sessions].reverse();
  return done.find((s) => s.data?.status !== 'live' && s.data?.status !== 'planned' && recapOf(s)) || done.find((s) => recapOf(s)) || null;
}
export const lootOfSession = (loots, s) => (loots || []).filter((l) => l.sessionId === s.id || l.data?.sessionId === s.id);

function statusPill(ctx, s) {
  const st = s.data?.status;
  if (st === 'live') return `<span class="pill ok">${ctx.icon('bolt')}<span>${ctx.th('wiki.chrono.live')}</span></span>`;
  if (st === 'planned') return `<span class="pill line">${ctx.th('wiki.chrono.planned')}</span>`;
  return '';
}

function feedHtml(ctx, s) {
  const { th, esc, icon } = ctx;
  const key = ctx.path(`/sessions/${s.id}/feed`);
  const q = ctx.use(key);
  if (q.loading) return `<div class="wk-feed">${W.skel(3)}</div>`;
  if (q.error) return W.errHtml(ctx, q.error, key);
  const items = (q.data?.items || []).filter((x) => x.id !== s.id);
  if (!items.length) return `<p class="small muted wk-feed">${th('wiki.chrono.feedEmpty')}</p>`;
  return `<ol class="wk-feed">${items.map((x) => {
    const k = x.data?.kind || (x.type === 'event' ? 'note' : 'other');
    const at = x.data?.at || x.createdAt;
    const text = NS.editing(ctx, 'line', x.id) ? NS.lineEditor(ctx, x) : `<div class="prose">${ctx.md(x.body || x.title)}</div>`;
    return `<li data-key="f-${esc(x.id)}"><span class="wk-feed-i" aria-hidden="true">${icon(x.type === 'event' ? (FEED_ICON[k] || 'note') : W.typeIcon(x.type))}</span>
      <div class="grow">${text}<small class="muted">${esc(x.ownerName || '?')}${at ? ` · ${esc(ctx.fmtDate(at, /T\d/.test(at) ? 'time' : 'medium'))}` : ''}${NS.editedMark(ctx, x)}${x.type !== 'event' ? ` · <a href="${esc(W.entryHref(ctx, x.id))}">${esc(W.typeLabel(x.type))}</a>` : ''}</small></div>${NS.lineButton(ctx, x)}</li>`;
  }).join('')}</ol>`;
}

function sessionCard(ctx, s, loots, { open }) {
  const { th, esc, icon } = ctx;
  const d = s.data || {};
  const date = sessionDate(s);
  const gd = gameDateText(ctx, d.gameDate);
  const present = (Array.isArray(d.present) ? d.present : []).map((x) => W.memberName(ctx, x)).filter(Boolean);
  const chars = (Array.isArray(d.characters) ? d.characters : []).map((x) => W.charName(ctx, x)).filter(Boolean);
  const recap = recapOf(s);
  const myLoot = lootOfSession(loots, s);
  const lootHtml = myLoot.length ? `<div class="wk-sloot"><h3 class="wk-h3">${icon('coin')} ${th('wiki.chrono.loot')}</h3><ul class="list">${myLoot.map((l) => {
    const sp = split(l.data || {}, l.data?.participants || [], { tithe: W.titheRate(ctx, l.data) });
    return `<li data-key="sl-${esc(l.id)}"><a class="li-link" href="${esc(W.viewHref(ctx, 'butin', { loot: l.id }))}"><span class="t">${esc(l.title)}</span><span class="s">${esc(W.coins(ctx, totalCp(l.data || {})))}${sp.shares.length ? ` · ${th('wiki.loot.eachShort', { amount: W.coins(ctx, sp.shareCp) })}` : ''}</span></a>${l.data?.settled ? `<span class="pill ok">${th('wiki.loot.settled')}</span>` : ''}</li>`;
  }).join('')}</ul></div>` : '';
  const num = d.number != null && d.number !== '' ? esc(d.number) : '·';
  return `<li class="wk-tl-i" data-key="s-${esc(s.id)}"><span class="wk-tl-dot" aria-hidden="true">${num}</span>
    <article class="card wk-sess" aria-labelledby="sh-${esc(s.id)}">
      <header class="wk-sess-h"><div class="row between"><h2 id="sh-${esc(s.id)}"><a href="${esc(W.entryHref(ctx, s.id))}">${esc(s.title || t('wiki.chrono.session', { n: d.number ?? '' }))}</a></h2><span class="row nowrap">${statusPill(ctx, s)}${s.visibility !== 'group' ? W.visChip(ctx, s) : ''}</span></div>
        <p class="wk-sess-m small">${date ? `<span>${icon('calendar')} ${esc(ctx.fmtDate(date, 'long'))}</span>` : ''}${gd ? `<span>${icon('moon')} ${th('wiki.chrono.inGame', { date: gd })}</span>` : ''}</p>
        ${present.length || chars.length ? `<p class="small wk-sess-p">${icon('users')} ${present.length ? th('wiki.chrono.present', { names: present.join(', ') }) : ''}${chars.length ? `${present.length ? ' · ' : ''}${esc(chars.join(', '))}` : ''}</p>` : ''}
      </header>
      ${NS.editing(ctx, 'sum', s.id) ? NS.summaryEditor(ctx, s, recap, W.entryHref(ctx, s.id))
    : recap ? `<div class="prose wk-recap">${ctx.md(recap)}</div>${NS.summaryButton(ctx, s)}`
      : `<p class="small muted">${th('wiki.chrono.noRecap')}</p>${NS.summaryButton(ctx, s, { has: false })}`}
      ${lootHtml}
      <button type="button" class="btn ghost sm wk-feedbtn" data-a="wk-feed" data-id="${esc(s.id)}" aria-expanded="${open}" aria-controls="feed-${esc(s.id)}">${icon(open ? 'chevu' : 'chevd')}<span>${th(open ? 'wiki.chrono.hideFeed' : 'wiki.chrono.showFeed')}</span></button>
      <div id="feed-${esc(s.id)}"${open ? '' : ' hidden'}>${open ? feedHtml(ctx, s) : ''}</div>
    </article></li>`;
}

export default {
  id: 'chronologie', title: 'nav.chronologie', icon: 'calendar', nav: true, order: 24,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const q = ctx.use(sessKey(ctx));
    const loots = ctx.use(lootKey(ctx)).data?.items || [];
    const head = `<header class="view-h" data-key="head"><div><h1>${th('nav.chronologie')}</h1><p>${th('wiki.chrono.intro')}</p></div></header>`;
    if (q.loading) return head + W.subnav(ctx, 'chronologie') + W.skelCards(3);
    if (q.error) return head + W.subnav(ctx, 'chronologie') + W.errHtml(ctx, q.error, sessKey(ctx));
    const sessions = sessionsOf(q.data?.items);
    if (!sessions.length) return head + W.subnav(ctx, 'chronologie') + W.emptyHtml(ctx, ctx.t('wiki.chrono.empty'), '', ctx.t('wiki.chrono.empty.ex'));
    // « Corriger le résumé » depuis « Précédemment… » : l'éditeur de cette soirée s'ouvre une fois à l'arrivée
    const ask = ctx.route.params.get('corriger');
    if (ask && ctx.ui.nsAsked !== ask) {
      ctx.ui.nsAsked = ask;
      const target = sessions.find((x) => x.id === ask);
      if (target && NS.canFix(ctx, target)) setTimeout(() => NS.open(ctx, 'sum', ask, target.version), 0);
    }
    const asc = ctx.ui.order === 'asc';
    const ordered = asc ? sessions : [...sessions].reverse();
    const open = ctx.ui.open || {};
    const prev = lastRecap(sessions);
    const live = sessions.filter((s) => s.data?.status === 'live');
    const previously = prev ? `<section class="card wk-prev" aria-labelledby="wk-prev-h" data-key="prev"><div class="card-h"><h2 id="wk-prev-h">${icon('scroll')}${th('wiki.chrono.previously')}</h2><a class="btn ghost sm" href="${esc(W.entryHref(ctx, prev.id))}">${esc(prev.title)}</a></div>
        <div class="prose wk-recap">${ctx.md(recapOf(prev))}</div></section>` : '';
    const liveBanner = live.length ? `<div class="banner ok" data-key="live">${icon('bolt')}<span>${th('wiki.chrono.liveNow', { title: live.map((s) => s.title).join(', ') })}</span></div>` : '';
    const tools = `<div class="row between" data-key="order"><p class="small muted">${th('wiki.chrono.count', { n: sessions.length })}</p>
      <span class="seg sm" role="radiogroup" aria-label="${th('wiki.chrono.order')}"><label><input type="radio" name="wkord" value="desc" data-a="wk-order"${asc ? '' : ' checked'}><span>${th('wiki.chrono.newest')}</span></label><label><input type="radio" name="wkord" value="asc" data-a="wk-order"${asc ? ' checked' : ''}><span>${th('wiki.chrono.oldest')}</span></label></span></div>`;
    return `${head}${W.subnav(ctx, 'chronologie')}${liveBanner}${previously}${tools}<ol class="wk-tl" data-key="tl">${ordered.map((s) => sessionCard(ctx, s, loots, { open: !!open[s.id] })).join('')}</ol>`;
  },
  actions: {
    ...W.SHARED_ACTIONS,
    ...NS.ACTIONS,
    'wk-order': (el, ctx) => ctx.set({ order: el.value }),
    'wk-feed': (el, ctx) => { const open = { ...(ctx.ui.open || {}) }; open[el.dataset.id] = !open[el.dataset.id]; ctx.set({ open }); },
  },
  forms: { ...NS.FORMS },
};

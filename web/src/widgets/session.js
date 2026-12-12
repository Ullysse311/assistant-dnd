/* Module « Ce soir » (id session) : lancer ou rejoindre la session en cours, dernières lignes du fil commun
   (temps réel) et saisie rapide d'une ligne (type + visibilité) sans quitter le tableau de bord. */
import * as S from '../views/_soiree.js';
import { startSession, joinSession, leaveSession, postFeed, feedKey, feedItem } from '../views/session.js';
import { FEED_KINDS, pauseOf } from '../views/_soiree-logic.js';

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'session', title: 'soiree.w.session.title', desc: 'soiree.w.session.desc', icon: 'campfire', sizes: ['s', 'm', 'l'], size: 'm' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const live = S.useLive(ctx);
    const open = `<a class="btn ghost sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'session' }))}">${icon('right')}<span>${th('soiree.w.open')}</span></a>`;
    if (live.loading) return S.skel(3);
    if (live.error) return `<p class="wd-err">${esc(live.error.message)}</p>`;
    const s = live.session;
    if (!s) {
      return `<div class="empty so-wempty"><p>${th('soiree.session.none')}</p>${S.isGuest(ctx) ? '' : `<button type="button" class="btn primary" data-a="ws-start">${icon('flame')}<span>${th('soiree.session.start')}</span></button>`}
        <p><a href="${esc(ctx.href({ cid: ctx.cid, view: 'session', id: 'brief' }))}">${th('soiree.brief.title')}</a></p></div>`;
    }
    const here = (s.data?.present || []).includes(ctx.me?.id);
    const head = `<div class="row between so-wsh"><span><b>${esc(s.title)}</b><br><span class="small muted">${th('soiree.w.session.present', { n: (s.data?.present || []).length })} · ${pauseOf(s) ? th('soir.mode.paused', { t: ctx.fmtDate(pauseOf(s).at, 'time') }) : th('soiree.session.liveSince', { t: ctx.fmtDate(s.data?.startedAt || s.createdAt, 'time') })}</span></span>
      ${S.isGuest(ctx) ? '' : here ? `<button type="button" class="btn ghost sm" data-a="ws-leave">${icon('logout')}<span>${th('soiree.session.leave')}</span></button>` : `<button type="button" class="btn primary sm" data-a="ws-join">${icon('user')}<span>${th('soiree.session.join')}</span></button>`}</div>`;
    if (ctx.size === 's') return { body: head, tools: open };
    const fq = ctx.use(feedKey(ctx, s.id));
    const items = (fq.data?.items || []).slice(-(ctx.size === 'l' ? 6 : 3)).reverse();
    const kind = FEED_KINDS.includes(ctx.ui[`wskind:${ctx.wid}`]) ? ctx.ui[`wskind:${ctx.wid}`] : 'note';
    const vis = S.VIS.includes(ctx.ui[`wsvis:${ctx.wid}`]) ? ctx.ui[`wsvis:${ctx.wid}`] : 'group';
    const form = S.isGuest(ctx) ? '' : `<form class="so-wquick" data-form="ws-feed" autocomplete="off">
      <div class="row nowrap"><label class="sr" for="wsk-${esc(ctx.wid)}">${th('soiree.feed.kind')}</label><select id="wsk-${esc(ctx.wid)}" name="kind" data-a="ws-kind" class="so-wkind">${FEED_KINDS.map((k) => `<option value="${k}"${k === kind ? ' selected' : ''}>${th('soiree.kind.' + k)}</option>`).join('')}</select>
      <label class="sr" for="wsi-${esc(ctx.wid)}">${th('soiree.feed.line')}</label><input id="wsi-${esc(ctx.wid)}" name="body" type="text" maxlength="1000" enterkeyhint="send" placeholder="${th('soiree.feed.ph.' + kind)}" data-keep="1">
      <button type="submit" class="btn primary" aria-label="${th('soiree.feed.add')}">${icon('send')}</button></div>
      ${S.visSeg(ctx, { name: 'visibility', value: vis, action: 'ws-vis', label: ctx.t('soiree.feed.who') })}</form>`;
    const list = fq.loading ? S.skel(2) : items.length ? `<ol class="so-feed so-wfeed">${items.map((e) => feedItem(ctx, e, { tools: false })).join('')}</ol>` : `<p class="muted small">${th('soiree.feed.empty')}</p>`;
    return { body: head + form + list, tools: open };
  },
  actions: {
    'ws-start': async (el, ctx) => { el.disabled = true; try { await startSession(ctx); } finally { el.disabled = false; } },
    'ws-join': async (el, ctx) => { el.disabled = true; try { await joinSession(ctx); } finally { el.disabled = false; } },
    'ws-leave': (el, ctx) => leaveSession(ctx),
    'ws-kind': (el, ctx) => { ctx.ui[`wskind:${ctx.wid}`] = el.value; ctx.render(); },
    'ws-vis': (el, ctx) => { ctx.ui[`wsvis:${ctx.wid}`] = el.value; },
  },
  forms: {
    'ws-feed': (form, ctx, values) => postFeed(ctx, form, values),
  },
};

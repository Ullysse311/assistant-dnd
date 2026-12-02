/* Vue « Ce soir » (id session) : la session en cours (lancer, rejoindre avec son personnage, partir), le fil commun
   en temps réel (une ligne + un type en un geste, ligne privée possible), la fin de session (résumé proposé par l'IA
   en flux, ou modèle pré-rempli sans IA, relu puis validé et publié au groupe, envoi Slack confirmé ou copie) et
   « Précédemment… » (#/c/<cid>/session/brief) : dernier résumé, quêtes ouvertes, PNJ récents, version IA. */
import * as S from './_soiree.js';
import { FEED_KINDS, FEED_ICONS, feedKind, recapTemplate, splitBilingual, slackText, pickLastEnded } from './_soiree-logic.js';

const feedKey = (ctx, sid) => ctx.path(`/sessions/${sid}/feed`);
const QUESTS = '/entries?type=quest&limit=40';
const OPEN = ['open', 'active', 'personal'];

function present(s) { return Array.isArray(s?.data?.present) ? s.data.present : []; }
function canEnd(ctx, s) { return !S.isGuest(ctx) && (S.isGm(ctx) || s.ownerId === ctx.me?.id || present(s).includes(ctx.me?.id)); }
const charNames = (ctx) => Object.fromEntries(S.useChars(ctx).list.map((c) => [c.id, c.name]));
const memberNames = (ctx) => Object.fromEntries((ctx.campaign?.members || []).map((m) => [m.id, m.displayName || m.username]));

function tabs(ctx, brief) {
  const a = (id, key, on) => `<a class="ptab" data-key="st-${id}" href="${ctx.esc(ctx.href({ cid: ctx.cid, view: 'session', id: id === 'now' ? null : id }))}"${on ? ' aria-current="page"' : ''}>${ctx.th(key)}</a>`;
  return `<nav class="ptabs so-tabs" aria-label="${ctx.th('soiree.session.tabs')}" data-key="stabs">${a('now', 'soiree.session.tabNow', !brief)}${a('brief', 'soiree.brief.title', brief)}</nav>`;
}

// ------------------------------------------------------------ session en cours
function presentHtml(ctx, s) {
  const { esc, th, icon } = ctx;
  const chars = S.useChars(ctx).list;
  const ids = present(s);
  if (!ids.length) return `<p class="muted small">${th('soiree.session.nobody')}</p>`;
  return `<ul class="so-present" aria-label="${th('soiree.session.present')}">${ids.map((u) => {
    const mine = chars.filter((c) => c.ownerId === u && (s.data?.characters || []).includes(c.id)).map((c) => c.name);
    return `<li class="pill${u === ctx.me?.id ? ' brand' : ''}" data-key="p-${esc(u)}">${icon('user')}${esc(S.memberName(ctx, u) || '?')}${mine.length ? ` · ${esc(mine.join(', '))}` : ''}</li>`;
  }).join('')}</ul>`;
}

function joinHtml(ctx, s) {
  const { th, esc, icon } = ctx;
  if (S.isGuest(ctx)) return `<p class="hint">${th('soiree.session.guest')}</p>`;
  const mine = S.myChars(ctx);
  const here = present(s).includes(ctx.me.id);
  const pick = ctx.ui.joinChar && mine.some((c) => c.id === ctx.ui.joinChar) ? ctx.ui.joinChar : ctx.character?.id || mine[0]?.id || '';
  const pickName = mine.find((c) => c.id === pick)?.name;
  const select = mine.length > 1 ? `<label class="sr" for="so-joinchar">${th('soiree.session.withChar')}</label><select id="so-joinchar" class="so-select" data-a="so-char">${mine.map((c) => `<option value="${esc(c.id)}"${c.id === pick ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>` : '';
  if (!here) {
    return `<div class="row so-join" data-key="join"><button type="button" class="btn primary lg" data-a="so-join">${icon('user')}<span>${pickName ? th('soiree.session.joinAs', { name: pickName }) : th('soiree.session.join')}</span></button>${select}</div>`;
  }
  const charIn = pick && (s.data?.characters || []).includes(pick);
  return `<div class="row so-join" data-key="join"><span class="pill ok">${icon('check')}${th('soiree.session.youreIn')}</span>
    ${pick && !charIn ? `${select}<button type="button" class="btn sm" data-a="so-join">${icon('plus')}<span>${th('soiree.session.addChar', { name: pickName || '' })}</span></button>` : ''}
    <button type="button" class="btn ghost sm" data-a="so-leave">${icon('logout')}<span>${th('soiree.session.leave')}</span></button></div>`;
}

function feedItem(ctx, e, { tools = true } = {}) {
  const { esc, th, icon } = ctx;
  const k = feedKind(e);
  const vis = e.visibility || 'group';
  return `<li class="so-fi so-k-${k}${vis !== 'group' ? ' priv' : ''}${e.pending ? ' so-pending' : ''}" data-key="f-${esc(e.id)}">
    <span class="so-fi-ic" aria-hidden="true">${icon(FEED_ICONS[k] || 'note')}</span>
    <div class="grow"><div class="prose">${ctx.md(e.body || e.title || '')}</div>
      <small class="so-meta"><b>${th('soiree.kind.' + (k === 'other' ? 'note' : k))}</b> · ${esc(e.ownerName || '')} · ${esc(ctx.fmtDate(e.createdAt || e.data?.at, 'time'))}${e.pending ? ' · ' + th('sync.pendingOne') : ''} ${S.visBadge(vis)}</small></div>
    ${tools && e.mine && !e.pending && !String(e.id).startsWith('tmp-') ? `<button type="button" class="iconbtn sm" data-a="so-feed-del" data-id="${esc(e.id)}" aria-label="${th('soiree.feed.delete')}">${icon('trash')}</button>` : ''}
  </li>`;
}

function feedForm(ctx) {
  const { th, icon } = ctx;
  const kind = FEED_KINDS.includes(ctx.ui.kind) ? ctx.ui.kind : 'note';
  const vis = S.VIS.includes(ctx.ui.vis) ? ctx.ui.vis : 'group';
  return `<form class="so-quick" data-form="so-feed" data-key="feedform" autocomplete="off">
    <div class="so-kinds" role="radiogroup" aria-label="${th('soiree.feed.kind')}">${FEED_KINDS.map((k) => `<label class="so-kind" data-key="k-${k}"><input type="radio" name="kind" value="${k}" data-a="so-kind"${k === kind ? ' checked' : ''}><span>${icon(FEED_ICONS[k])}<b>${th('soiree.kind.' + k)}</b></span></label>`).join('')}</div>
    <div class="so-line"><label class="sr" for="so-feed-in">${th('soiree.feed.line')}</label>
      <input id="so-feed-in" name="body" type="text" maxlength="1000" enterkeyhint="send" placeholder="${th('soiree.feed.ph.' + kind)}" data-keep="1" autocomplete="off">
      <button type="submit" class="btn primary" aria-label="${th('soiree.feed.add')}">${icon('send')}<span class="so-hide-sm">${th('soiree.feed.add')}</span></button></div>
    <div class="row between">${S.visSeg(ctx, { name: 'visibility', value: vis, action: 'so-vis', label: ctx.t('soiree.feed.who') })}<span class="hint">${th('soiree.feed.visHint.' + vis)}</span></div>
  </form>`;
}

function liveHtml(ctx, s) {
  const { th, esc, icon } = ctx;
  const fq = ctx.use(feedKey(ctx, s.id));
  const items = (fq.data?.items || []).slice().reverse();
  const n = ctx.ui.feedAll ? items.length : 40;
  let list;
  if (fq.loading) list = S.skel(3);
  else if (fq.error) list = S.errBox(ctx, fq.error);
  else list = items.length ? `<ol class="so-feed" aria-label="${th('soiree.feed.title')}" aria-live="polite">${items.slice(0, n).map((e) => feedItem(ctx, e)).join('')}</ol>${items.length > n ? `<button type="button" class="btn ghost sm" data-a="so-feed-all">${th('soiree.feed.more', { n: items.length - n })}</button>` : ''}`
    : `<div class="empty"><p>${th('soiree.feed.empty')}</p></div>`;
  const since = s.data?.startedAt || s.createdAt;
  return `<section class="card so-live" data-key="live" aria-labelledby="so-live-h">
      <div class="card-h"><h2 id="so-live-h">${icon('campfire')}<span>${esc(s.title)}</span></h2><span class="pill ok so-livepill">${th('soiree.session.liveSince', { t: ctx.fmtDate(since, 'time') })}</span></div>
      ${presentHtml(ctx, s)}${joinHtml(ctx, s)}
    </section>
    ${ctx.ui.ending === s.id ? endHtml(ctx) : `<section class="card" data-key="feed" aria-labelledby="so-feed-h">
      <div class="card-h"><h2 id="so-feed-h">${icon('scroll')}<span>${th('soiree.feed.title')}</span></h2><span class="hint">${th('soiree.feed.realtime')}</span></div>
      ${S.isGuest(ctx) ? '' : feedForm(ctx)}${list}
    </section>
    <div class="row so-endbar" data-key="endbar">
      <a class="btn" href="${esc(ctx.href({ cid: ctx.cid, view: 'combat' }))}">${icon('sword')}<span>${th('soiree.session.toCombat')}</span></a>
      ${canEnd(ctx, s) ? `<button type="button" class="btn ghost danger" data-a="so-end-start">${icon('flag')}<span>${th('soiree.session.end')}</span></button>` : ''}
    </div>`}`;
}

/** Autres sessions encore ouvertes (oubliées) : le MJ ou leur lanceur peut les clore sans résumé. */
function othersHtml(ctx, live, s) {
  const { th, icon, esc } = ctx;
  const others = (live.raw.data?.items || []).filter((x) => x.id !== s.id && x.data?.status === 'live');
  if (!others.length) return '';
  return `<div class="banner warn so-others" data-key="others">${icon('clock')}<div class="grow">${others.map((o) => `<p data-key="o-${esc(o.id)}">${th('soiree.session.other', { title: o.title, date: ctx.fmtDate(o.data?.startedAt || o.createdAt, 'datetime') })}
    ${!S.isGuest(ctx) && (S.isGm(ctx) || o.ownerId === ctx.me?.id || present(o).includes(ctx.me?.id)) ? `<button type="button" class="btn sm" data-a="so-close-other" data-id="${esc(o.id)}">${icon('flag')}<span>${th('soiree.session.closeOther')}</span></button>` : ''}</p>`).join('')}</div></div>`;
}

// ------------------------------------------------------------ fin de session
function inspiReminder(ctx, withButton) {
  const { th, icon } = ctx;
  const c = ctx.character;
  const has = !!c?.sheet?.inspiration;
  const btn = withButton && c?.sheet && !S.isGuest(ctx)
    ? (has ? `<span class="pill ok">${icon('check')}${th('soiree.inspi.has', { name: c.name })}</span>` : `<button type="button" class="btn sm" data-a="so-inspi">${icon('star')}<span>${th('soiree.inspi.take', { name: c.name })}</span></button>`)
    : '';
  return `<div class="banner ok so-inspi" data-key="inspi">${icon('star')}<div class="grow"><p>${th('soiree.inspi.reminder1')} ${ctx.term('Heroic Inspiration', 'Inspiration héroïque')} ${th('soiree.inspi.reminder2')}</p>${btn}</div></div>`;
}

function endHtml(ctx) {
  const { th, icon, esc } = ctx;
  const ai = S.useAi(ctx);
  const busy = !!ctx.ui.aiBusy;
  const aiBlock = ai.available
    ? `<div class="row"><button type="button" class="btn" data-a="so-ai-recap"${busy ? ' disabled' : ''}>${icon('spark')}<span>${th(busy ? 'soiree.ai.writing' : 'soiree.end.aiPropose')}</span></button>${busy ? `<button type="button" class="btn ghost sm" data-a="so-ai-stop">${th('soiree.ai.stop')}</button>` : ''}<span class="hint">${th('soiree.end.aiHint')}</span></div>`
    : `<div class="banner" data-key="noai">${icon('feather')}<p>${th(ai.loading ? 'soiree.ai.checking' : 'soiree.end.noAi')}</p></div>`;
  return `<section class="card so-end" data-key="end" aria-labelledby="so-end-h">
    <div class="card-h"><h2 id="so-end-h">${icon('scroll')}<span>${th('soiree.end.title')}</span></h2></div>
    <p class="hint">${th('soiree.end.intro')}</p>
    ${aiBlock}
    ${ctx.ui.aiError ? `<div class="banner warn" role="alert">${icon('x')}<p>${esc(ctx.ui.aiError)}</p></div>` : ''}
    <form class="stack tight" data-form="so-end">
      <label for="so-sum" class="so-lab">${th('soiree.end.summary')}</label>
      <textarea id="so-sum" name="summary" rows="14" data-keep="1" data-bind="endText" aria-busy="${busy}">${esc(ctx.ui.endText || '')}</textarea>
      ${inspiReminder(ctx, false)}
      <div class="row end"><button type="button" class="btn ghost" data-a="so-end-cancel">${th('ui.cancel')}</button>
        <button type="submit" class="btn primary lg"${busy ? ' disabled' : ''}>${icon('check')}<span>${th('soiree.end.validate')}</span></button></div>
    </form></section>`;
}

function doneHtml(ctx) {
  const { th, icon, esc } = ctx;
  const q = ctx.use(ctx.path('/entries/' + ctx.ui.ended));
  if (q.loading) return `<section class="card" data-key="done">${S.skel(4)}</section>`;
  if (q.error) return `<section class="card" data-key="done">${S.errBox(ctx, q.error)}</section>`;
  const s = q.data;
  const slack = S.useSlack(ctx);
  const share = slack.configured
    ? `<button type="button" class="btn primary" data-a="so-slack">${icon('send')}<span>${th('soiree.slack.button')}</span></button>`
    : `<button type="button" class="btn primary" data-a="so-copy">${icon('copy')}<span>${th('soiree.done.copy')}</span></button>${slack.loading ? '' : `<span class="hint">${th('soiree.done.noSlack')}</span>`}`;
  return `<section class="card so-done" data-key="done" aria-labelledby="so-done-h">
    <div class="card-h"><h2 id="so-done-h">${icon('check')}<span>${th('soiree.done.title')}</span></h2><span class="pill ok">${icon('users')}${th('soiree.done.published')}</span></div>
    <p class="hint">${th('soiree.done.by', { title: s.title, name: s.ownerName || '' })}</p>
    <div class="prose so-recap">${s.body ? ctx.md(s.body) : `<p class="muted">${th('soiree.done.empty')}</p>`}</div>
    <div class="row">${share}${ctx.ui.slackSent ? `<span class="pill ok">${icon('check')}${th('soiree.slack.sentPill')}</span>` : ''}</div>
    ${inspiReminder(ctx, true)}
    <div class="row end"><a class="btn ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'session', id: 'brief' }))}">${icon('book')}<span>${th('soiree.brief.title')}</span></a><button type="button" class="btn ghost" data-a="so-done-close">${th('ui.close')}</button></div>
  </section>`;
}

// ------------------------------------------------------------ « Précédemment… »
function briefHtml(ctx) {
  const { th, icon, esc } = ctx;
  const sq = ctx.use(ctx.path('/entries?type=session&limit=8&full=1&sort=created'));
  const qq = ctx.use(ctx.path(QUESTS));
  const nq = ctx.use(ctx.path('/entries?type=npc&limit=6'));
  const ai = S.useAi(ctx);
  const last = pickLastEnded(sq.data?.items);
  const quests = (qq.data?.items || []).filter((e) => OPEN.includes(e.data?.status || 'open')).slice(0, 8);
  const npcs = nq.data?.items || [];
  const link = (e) => esc(ctx.href({ cid: ctx.cid, view: 'wiki', id: e.id }));
  const lastHtml = sq.loading ? S.skel(4) : sq.error ? S.errBox(ctx, sq.error) : last
    ? `<h3>${esc(last.title)}</h3><p class="hint">${th('soiree.brief.endedOn', { date: ctx.fmtDate(last.data?.endedAt || last.updatedAt, 'medium') })}</p><div class="prose">${last.body ? ctx.md(last.body) : `<p class="muted">${th('soiree.done.empty')}</p>`}</div>`
    : `<div class="empty"><p>${th('soiree.brief.noSession')}</p></div>`;
  const busy = !!ctx.ui.briefBusy;
  const aiCard = ai.available ? `<section class="card so-briefai" data-key="bai" aria-labelledby="so-bai-h"><div class="card-h"><h2 id="so-bai-h">${icon('spark')}<span>${th('soiree.brief.ai')}</span></h2>
      <button type="button" class="btn sm" data-a="so-brief-ai"${busy ? ' disabled' : ''}>${icon('spark')}<span>${th(busy ? 'soiree.ai.writing' : ctx.ui.briefAi ? 'soiree.brief.aiAgain' : 'soiree.brief.aiGo')}</span></button></div>
      ${ctx.ui.briefErr ? `<div class="banner warn" role="alert">${icon('x')}<p>${esc(ctx.ui.briefErr)}</p></div>` : ''}
      ${ctx.ui.briefAi ? `<div class="prose" aria-live="polite" aria-busy="${busy}">${ctx.md(ctx.ui.briefAi)}</div>` : `<p class="hint">${th('soiree.brief.aiHint')}</p>`}</section>` : '';
  return `<div class="so-brief" data-key="brief">
    <section class="card" data-key="blast" aria-labelledby="so-blast-h"><div class="card-h"><h2 id="so-blast-h">${icon('scroll')}<span>${th('soiree.brief.last')}</span></h2></div>${lastHtml}</section>
    <section class="card" data-key="bq" aria-labelledby="so-bq-h"><div class="card-h"><h2 id="so-bq-h">${icon('quest')}<span>${th('soiree.brief.quests')}</span></h2></div>
      ${qq.loading ? S.skel(3) : quests.length ? `<ul class="list">${quests.map((e) => `<li data-key="q-${esc(e.id)}"><a class="li-link" href="${link(e)}"><span class="t">${esc(e.title)}</span><span class="s">${esc(e.data?.summary || e.excerpt || '')}</span></a></li>`).join('')}</ul>` : `<p class="muted">${th('soiree.brief.noQuest')}</p>`}</section>
    <section class="card" data-key="bn" aria-labelledby="so-bn-h"><div class="card-h"><h2 id="so-bn-h">${icon('users')}<span>${th('soiree.brief.npcs')}</span></h2></div>
      ${nq.loading ? S.skel(3) : npcs.length ? `<ul class="list">${npcs.map((e) => `<li data-key="n-${esc(e.id)}"><a class="li-link" href="${link(e)}"><span class="t">${esc(e.title)}</span><span class="s">${esc(e.excerpt || '')}</span></a></li>`).join('')}</ul>` : `<p class="muted">${th('soiree.brief.noNpc')}</p>`}</section>
    ${aiCard}
  </div>`;
}

// ------------------------------------------------------------ actions
async function refreshLive(ctx) {
  ctx.store.invalidate(ctx.path('/sessions'));
  try { await ctx.store.fetch(ctx.path('/sessions/live'), { force: true }); } catch (e) { /* le rendu montrera l'erreur */ }
}

// ------------------------------------------------------------ gestes réutilisés (vue et module « session »)
/** Lance la session (POST …/sessions) et y entre avec mon personnage actif (sauf le MJ). */
export async function startSession(ctx) {
  const s = await ctx.api.post(ctx.path('/sessions'), {}, { queue: false });
  const c = ctx.character;
  if (c && !S.isGm(ctx)) await ctx.api.post(ctx.path(`/sessions/${s.id}/join`), { characterId: c.id }, { queue: false }).catch(() => {});
  ctx.set({ ended: null, ending: null });
  await refreshLive(ctx);
  ctx.toast(ctx.t('soiree.session.started', { title: s.title }), { type: 'ok' });
  ctx.play('ok');
  return s;
}
/** Je suis là (présence), avec le personnage choisi (sinon mon personnage actif). */
export async function joinSession(ctx, charId) {
  const s = S.useLive(ctx).session; if (!s) return;
  const mine = S.myChars(ctx);
  const pick = charId && mine.some((c) => c.id === charId) ? charId : ctx.character?.id || mine[0]?.id || null;
  await ctx.api.post(ctx.path(`/sessions/${s.id}/join`), pick ? { characterId: pick } : {}, { queue: false });
  await refreshLive(ctx);
  const name = mine.find((c) => c.id === pick)?.name;
  ctx.toast(name ? ctx.t('soiree.session.joinedAs', { name }) : ctx.t('soiree.session.joined'), { type: 'ok' });
  if (pick && pick !== ctx.cprefs?.activeCharacter) ctx.setCampaignPrefs({ activeCharacter: pick });
  ctx.play('ok');
}
/** Je pars (annulable). */
export async function leaveSession(ctx) {
  const s = S.useLive(ctx).session; if (!s) return;
  await ctx.api.post(ctx.path(`/sessions/${s.id}/leave`), {}, { queue: false });
  await refreshLive(ctx);
  ctx.toast(ctx.t('soiree.session.left'));
  ctx.pushUndo(ctx.t('soiree.session.undoLeave'), async () => { await ctx.api.post(ctx.path(`/sessions/${s.id}/join`), {}, { queue: false }); await refreshLive(ctx); });
}
/**
 * Ajoute une ligne au fil (optimiste, file hors ligne). form : le formulaire (son champ texte est vidé et garde le focus),
 * values : { body, kind, visibility } ; le groupe est la visibilité par défaut du fil commun (confirmée la première fois).
 */
export async function postFeed(ctx, form, values) {
  const s = S.useLive(ctx).session; if (!s) return;
  const input = form.querySelector('input[name="body"], textarea[name="body"]');
  const body = String(values.body || '').trim();
  if (!body) { input?.focus(); return; }
  const kind = FEED_KINDS.includes(values.kind) ? values.kind : 'note';
  const visibility = S.VIS.includes(values.visibility) ? values.visibility : 'group';
  if (visibility === 'group' && !(await S.confirmGroupOnce(ctx))) { input?.focus(); return; }
  const key = feedKey(ctx, s.id);
  const temp = { id: 'tmp-' + Date.now(), type: 'event', body, title: body, data: { kind }, visibility, mine: true, pending: true, ownerName: ctx.me.displayName || ctx.me.username, createdAt: new Date().toISOString() };
  ctx.store.patch(key, (d) => ({ ...(d || {}), items: [...(d?.items || []), temp] }));
  if (input) { input.value = ''; input.focus(); }
  try {
    const res = await ctx.api.post(ctx.path(`/sessions/${s.id}/feed`), { body, kind, visibility }, { label: 'note' });
    if (res.queued) { ctx.toast(ctx.t('sync.queuedToast'), { type: 'warn' }); return; }
    ctx.store.patch(key, (d) => ({ ...(d || {}), items: (d?.items || []).map((x) => (x.id === temp.id ? { ...res, pending: false } : x)) }));
    ctx.announce(ctx.t('soiree.feed.added'));
    ctx.play('tap');
  } catch (e) {
    ctx.store.patch(key, (d) => ({ ...(d || {}), items: (d?.items || []).filter((x) => x.id !== temp.id) }));
    if (input) input.value = body;
    throw e;
  }
}
export { feedKey, feedItem };

let aiCtl = null;

const view = {
  id: 'session', scope: 'campaign', title: 'nav.session', icon: 'campfire', nav: true, order: 5,

  render(ctx) {
    const { th, icon, esc } = ctx;
    const brief = ctx.route.id === 'brief';
    const live = S.useLive(ctx);
    const s = live.session;
    const sub = brief ? th('soiree.brief.sub') : s ? th('soiree.session.subLive') : th('soiree.session.sub');
    const head = `<header class="view-h" data-key="head"><div><h1>${th(brief ? 'soiree.brief.title' : 'soiree.session.title')}</h1><p>${sub}</p></div>${S.headTools(ctx)}</header>${tabs(ctx, brief)}`;
    if (brief) return head + briefHtml(ctx);
    if (ctx.ui.ended) return head + doneHtml(ctx);
    if (live.loading) return `${head}<section class="card" data-key="load">${S.skel(4)}</section>`;
    if (live.error) return `${head}<section class="card" data-key="err">${S.errBox(ctx, live.error)}</section>`;
    if (s) return head + othersHtml(ctx, live, s) + liveHtml(ctx, s);
    return `${head}<section class="card empty so-none" data-key="none">
      <p class="so-big">${icon('campfire')}</p><p>${th('soiree.session.none')}</p>
      ${S.isGuest(ctx) ? `<p class="hint">${th('soiree.session.guest')}</p>` : `<button type="button" class="btn primary lg" data-a="so-start">${icon('flame')}<span>${th('soiree.session.start')}</span></button><p class="hint">${th('soiree.session.startHint')}</p>`}
      <a class="btn ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'session', id: 'brief' }))}">${icon('book')}<span>${th('soiree.brief.title')}</span></a>
    </section>`;
  },

  onLeave() { if (aiCtl) { aiCtl.abort(); aiCtl = null; } },

  actions: {
    'so-retry': (el, ctx) => { ctx.store.invalidate(ctx.path('')); ctx.render(); },
    'so-start': async (el, ctx) => {
      el.disabled = true;
      try { await startSession(ctx); setTimeout(() => document.getElementById('so-feed-in')?.focus(), 60); } finally { el.disabled = false; }
    },
    'so-close-other': async (el, ctx) => {
      if (!(await ctx.confirm(ctx.t('soiree.session.closeOtherQ'), { ok: ctx.t('soiree.session.closeOther') }))) return;
      await ctx.api.post(ctx.path(`/sessions/${el.dataset.id}/end`), {}, { queue: false });
      await refreshLive(ctx);
      ctx.toast(ctx.t('soiree.session.closedOther'), { type: 'ok' });
    },
    'so-char': (el, ctx) => { ctx.set({ joinChar: el.value }); },
    'so-join': async (el, ctx) => {
      el.disabled = true;
      try { await joinSession(ctx, ctx.ui.joinChar); } finally { el.disabled = false; }
    },
    'so-leave': (el, ctx) => leaveSession(ctx),
    'so-kind': (el, ctx) => {
      ctx.ui.kind = el.value;
      ctx.render();
      setTimeout(() => document.getElementById('so-feed-in')?.focus({ preventScroll: true }), 30);
    },
    'so-vis': (el, ctx) => { ctx.set({ vis: el.value }); },
    'so-feed-all': (el, ctx) => ctx.set({ feedAll: true }),
    'so-feed-del': async (el, ctx) => {
      const s = S.useLive(ctx).session; if (!s) return;
      const id = el.dataset.id;
      if (!(await ctx.confirm(ctx.t('soiree.feed.deleteQ'), { danger: true, ok: ctx.t('soiree.feed.delete') }))) return;
      await ctx.api.del(ctx.path(`/entries/${id}`), { queue: false });
      ctx.store.invalidate(feedKey(ctx, s.id));
      ctx.toast(ctx.t('soiree.feed.deleted'), { action: { label: ctx.t('undo.short'), run: async () => { await ctx.api.post(ctx.path(`/entries/${id}/restore`), {}, { queue: false }); ctx.store.invalidate(feedKey(ctx, s.id)); } } });
      ctx.pushUndo(ctx.t('soiree.feed.undoDelete'), async () => { await ctx.api.post(ctx.path(`/entries/${id}/restore`), {}, { queue: false }); ctx.store.invalidate(feedKey(ctx, s.id)); });
    },
    'so-end-start': async (el, ctx) => {
      const s = S.useLive(ctx).session; if (!s) return;
      let feed = ctx.store.get(feedKey(ctx, s.id))?.items;
      if (!feed) { try { feed = (await ctx.store.fetch(feedKey(ctx, s.id)))?.items || []; } catch (e) { feed = []; } }
      const text = recapTemplate({ session: s, feed, t: ctx.t, fmtDate: (d) => ctx.fmtDate(d, 'long'), names: memberNames(ctx), chars: charNames(ctx) });
      ctx.set({ ending: s.id, endText: text, endBase: text, aiError: '' });
      setTimeout(() => { const ta = document.getElementById('so-sum'); if (ta) { ta.focus({ preventScroll: true }); ta.scrollIntoView({ block: 'center' }); } }, 60);
    },
    'so-end-cancel': (el, ctx) => { if (aiCtl) { aiCtl.abort(); aiCtl = null; } ctx.set({ ending: null, aiBusy: false }); },
    'so-ai-stop': (el, ctx) => { if (aiCtl) { aiCtl.abort(); aiCtl = null; } ctx.set({ aiBusy: false }); },
    'so-ai-recap': async (el, ctx) => {
      const s = S.useLive(ctx).session; if (!s) return;
      const ta = document.getElementById('so-sum');
      if (ta && ta.value.trim() && ta.value !== ctx.ui.endBase && !(await ctx.confirm(ctx.t('soiree.end.aiReplaceQ'), { ok: ctx.t('soiree.end.aiReplace') }))) return;
      aiCtl = new AbortController();
      ctx.set({ aiBusy: true, aiError: '' });
      try {
        const text = await S.streamAi(ctx, { mode: 'recap', sessionId: s.id }, {
          signal: aiCtl.signal,
          onText: (full) => { ctx.ui.endText = full; const t2 = document.getElementById('so-sum'); if (t2) { t2.value = full; t2.scrollTop = t2.scrollHeight; } },
        });
        ctx.ui.endText = text; ctx.ui.endBase = text;
        const t2 = document.getElementById('so-sum'); if (t2) t2.value = text;
        ctx.announce(ctx.t('soiree.ai.done'));
      } catch (e) {
        if (e.name !== 'AbortError') ctx.ui.aiError = e.code === 'ai_unavailable' ? ctx.t('soiree.end.noAi') : e.message;
        if (e.code === 'ai_unavailable') ctx.store.invalidate(ctx.path('/ai'));
      } finally { aiCtl = null; ctx.set({ aiBusy: false }); }
    },
    'so-copy': async (el, ctx) => {
      const s = ctx.store.get(ctx.path('/entries/' + ctx.ui.ended));
      if (s) await S.copy(slackText(s, s.body));
    },
    'so-slack': async (el, ctx) => {
      const s = ctx.store.get(ctx.path('/entries/' + ctx.ui.ended));
      if (!s) return;
      const parts = splitBilingual(s.body);
      const variants = parts.second
        ? [{ id: 'second', label: ctx.t('soiree.slack.second'), text: slackText(s, parts.second) }, { id: 'all', label: ctx.t('soiree.slack.all'), text: slackText(s, s.body) }, { id: 'first', label: ctx.t('soiree.slack.first'), text: slackText(s, parts.first) }]
        : [{ id: 'all', label: ctx.t('soiree.slack.all'), text: slackText(s, s.body) }];
      if (await S.confirmSlack(ctx, variants)) ctx.set({ slackSent: true });
    },
    'so-done-close': (el, ctx) => ctx.set({ ended: null, slackSent: false }),
    'so-inspi': async (el, ctx) => {
      const c = ctx.character; if (!c) return;
      el.disabled = true;
      try {
        const res = await ctx.api.post(ctx.path(`/characters/${c.id}/actions`), { action: 'inspiration', args: { on: true } }, { label: 'character' });
        if (res.queued) { ctx.toast(ctx.t('sync.queuedToast'), { type: 'warn' }); return; }
        if (res.character) ctx.store.patch(ctx.path('/characters'), (d) => d && ({ ...d, items: d.items.map((x) => (x.id === c.id ? res.character : x)) }));
        ctx.toast(ctx.t('soiree.inspi.done', { name: c.name }), { type: 'ok' });
        ctx.pushUndo(ctx.t('soiree.inspi.undo'), async () => {
          const r = await ctx.api.post(ctx.path(`/characters/${c.id}/undo`), {}, { queue: false });
          if (r.character) ctx.store.patch(ctx.path('/characters'), (d) => d && ({ ...d, items: d.items.map((x) => (x.id === c.id ? r.character : x)) }));
        });
        ctx.play('ok');
      } finally { el.disabled = false; }
    },
    'so-brief-ai': async (el, ctx) => {
      ctx.set({ briefBusy: true, briefErr: '', briefAi: '' });
      aiCtl = new AbortController();
      try {
        const text = await S.streamAi(ctx, { mode: 'briefing' }, { signal: aiCtl.signal, onText: (full) => { ctx.ui.briefAi = full; ctx.render(); } });
        ctx.ui.briefAi = text;
      } catch (e) {
        if (e.name !== 'AbortError') ctx.ui.briefErr = e.code === 'ai_unavailable' ? ctx.t('soiree.brief.aiOff') : e.message;
      } finally { aiCtl = null; ctx.set({ briefBusy: false }); }
    },
  },

  forms: {
    'so-feed': (form, ctx, values) => postFeed(ctx, form, values),
    'so-end': async (form, ctx, values) => {
      const s = S.useLive(ctx).session; if (!s) return;
      const summary = String(form.querySelector('#so-sum')?.value ?? values.summary ?? '').trim();
      if (!summary) { ctx.toast(ctx.t('soiree.end.emptySummary'), { type: 'warn' }); form.querySelector('#so-sum')?.focus(); return; }
      if (!(await ctx.confirm(ctx.t('soiree.end.confirm'), { ok: ctx.t('soiree.end.validate') }))) return;
      const res = await ctx.api.post(ctx.path(`/sessions/${s.id}/end`), { summary }, { queue: false });
      ctx.store.set(ctx.path('/entries/' + s.id), res);
      ctx.set({ ending: null, ended: s.id, endText: '', slackSent: false });
      await refreshLive(ctx);
      ctx.store.invalidate(ctx.path('/entries'));
      ctx.toast(ctx.t('soiree.end.done'), { type: 'ok' });
      ctx.play('ok');
      window.scrollTo(0, 0);
    },
  },
};

export default view;

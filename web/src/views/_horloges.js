/* Horloges et événements programmés (2.4, lot 3, M7).
   - Horloges : entrées « clock » { segments: 4 | 6 | 8, filled } ; le MJ les crée et les avance dans Écran du MJ →
     Outils → Horloges ; privées aux MJ (visibilité « gm ») ou montrées à la table (« group » : carte « Horloges » de
     l'accueil et du mode Soirée, pour tous).
   - Événements programmés : rappels datés dans le temps de jeu (entrée « reminder » avec data.gameAt, instant absolu
     en minutes, voir shared/gametime.js) ; quand le MJ fait passer le temps, le serveur prévient les MJ
     (services/gameevents.js) et l'événement passe « atteint ». Ils apparaissent aussi dans Objectifs → Rappels.
   Logique pure dans shared/clocks.js et shared/gametime.js. */
import { esc } from '../core/util.js';
import { t, th, getLang } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { toast, announce } from '../core/dom.js';
import { play } from '../core/sound.js';
import { CLOCK_SIZES, CLOCK_LIMITS, clockState, stepClock, clockSvg, splitEvents, untilParts } from '../../../shared/clocks.js';
import { DAY, gameNow, hasGameTime, usesCalendar, settingsCal, dateOfDay, absDay } from '../../../shared/gametime.js';
import { describe as calDescribe, fromMonthDay } from '../../../shared/calendar.js';
import { fmtTime, fmtSpan } from './_temps-logic.js';
import { gameDateText } from './_date-jeu.js'; // 4.0 (poids-3) : l'écran Chronologie est à la demande
import { createEntry, refreshEntries, remember } from './_espace.js';
import { clockLinksText, editClockLinks, pendantGmHtml, pendantActions } from './_pendant.js'; // 3.1 (lot 6, MJ4)

export const CLOCKS_KEY = (ctx) => ctx.path('/entries?type=clock&limit=100&full=1');
export const EVENTS_KEY = (ctx) => ctx.path('/entries?type=reminder&limit=200&full=1');
const LOCAL = new Map(); // id → remplissage affiché tout de suite (envoyé un peu après, les touchers rapides se regroupent)
const TIMERS = new Map();

const settings = (ctx) => ctx.campaign?.settings || {};
const stateOf = (e) => clockState({ ...(e.data || {}), ...(LOCAL.has(e.id) ? { filled: LOCAL.get(e.id) } : {}) });
const clockLabel = (e, s) => t('clk.aria', { title: e.title, n: s.filled, max: s.segments });

/** Instant de jeu lisible : « 3 Flamerule, an 1492 · 10 h 00 » ou « Jour 45 · 10 h 00 ». */
export function gameWhenText(ctx, at) {
  const st = settings(ctx);
  const day = Math.floor(Number(at) / DAY), minute = ((Number(at) % DAY) + DAY) % DAY;
  const date = usesCalendar(st) ? gameDateText(ctx, dateOfDay(day, settingsCal(st))) : t('clk.dayN', { n: day });
  return `${date} · ${fmtTime(minute, getLang())}`;
}
/** « dans 2 j 3 h », « il y a 5 h », « maintenant ». */
function untilText(now, at) {
  const u = untilParts(now, at);
  const m = u.days * DAY + u.minutes;
  if (!m) return t('clk.now');
  return t(u.past ? 'clk.ago' : 'clk.in', { v: fmtSpan(m, getLang()) });
}

// ------------------------------------------------------------ horloges
function clockRow(ctx, e, { gm = false } = {}) {
  remember(e);
  const s = stateOf(e);
  const shown = e.visibility === 'group';
  const ctl = gm && e.canWrite !== false ? `<span class="clk-c"><button type="button" class="iconbtn bordered" data-a="clk-step" data-id="${esc(e.id)}" data-d="-1"${s.filled ? '' : ' disabled'} aria-label="${th('clk.less', { title: e.title })}">${icon('minus')}</button><b class="num" aria-live="polite">${s.filled}/${s.segments}</b><button type="button" class="iconbtn bordered" data-a="clk-step" data-id="${esc(e.id)}" data-d="1"${s.full ? ' disabled' : ''} aria-label="${th('clk.more', { title: e.title })}">${icon('plus')}</button></span>
      <span class="row nowrap"><button type="button" class="iconbtn sm" data-a="clk-edit" data-id="${esc(e.id)}" aria-label="${th('monde.clk.edit', { title: e.title })}" title="${th('monde.clk.edit', { title: e.title })}">${icon('link')}</button><button type="button" class="iconbtn sm${shown ? ' on' : ''}" data-a="clk-vis" data-id="${esc(e.id)}" aria-pressed="${shown}" aria-label="${th(shown ? 'clk.hide' : 'clk.show', { title: e.title })}" title="${th(shown ? 'clk.hide' : 'clk.show', { title: e.title })}">${icon(shown ? 'eye' : 'eyeoff')}</button><button type="button" class="iconbtn sm" data-a="clk-del" data-id="${esc(e.id)}" aria-label="${th('clk.del', { title: e.title })}">${icon('trash')}</button></span>` : `<b class="num">${s.filled}/${s.segments}</b>`;
  return `<li class="clk-li${s.full ? ' clk-full' : ''}" data-key="clk-${esc(e.id)}">${clockSvg(s.segments, s.filled, { size: gm ? 48 : 44, label: clockLabel(e, s) })}<span class="grow clk-t">${esc(e.title)}${gm ? `<small class="muted">${th(shown ? 'clk.shownTag' : 'clk.privateTag')}${clockLinksText(ctx, e) ? ` · ${esc(clockLinksText(ctx, e))}` : ''}</small>` : ''}${s.full ? `<small class="clk-done">${th('clk.fullTag')}</small>` : ''}</span>${ctl}</li>`;
}

function clocksSection(ctx) {
  const q = ctx.use(CLOCKS_KEY(ctx));
  let list;
  if (q.loading && !q.data) list = '<span class="skel"></span>';
  else if (q.error) list = `<p class="bad small">${esc(q.error.message)}</p>`;
  else {
    const items = (q.data?.items || []).filter((e) => !e.deletedAt);
    list = items.length ? `<ul class="list clk-list">${items.map((e) => clockRow(ctx, e, { gm: true })).join('')}</ul>` : `<p class="muted small" data-key="clk-none">${th('clk.none')}</p>`;
  }
  return `<section class="clk-sec" data-key="clk-sec" aria-labelledby="clk-h"><h3 id="clk-h" class="g1-h3">${th('clk.title')}</h3>${list}
    <form class="row wrap clk-add" data-form="clk-new">
      <div class="field grow"><label for="clk-title">${th('clk.name')}</label><input id="clk-title" name="title" type="text" maxlength="${CLOCK_LIMITS.title}" placeholder="${th('clk.namePh')}" autocomplete="off" data-keep="1" required></div>
      <fieldset class="field"><legend>${th('clk.segments')}</legend><div class="seg">${CLOCK_SIZES.map((n) => `<label><input type="radio" name="segments" value="${n}"${n === 4 ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div></fieldset>
      <label class="check"><input type="checkbox" name="shown"><span>${th('clk.showNew')}</span></label>
      <button type="submit" class="btn">${icon('plus')}<span>${th('dash.add')}</span></button>
    </form><p class="xsmall muted">${th('clk.hint')}</p></section>`;
}

/** Carte « Horloges » de la table (accueil, mode Soirée) : les horloges montrées par le MJ ; rien s'il n'y en a pas. */
export function tableClocksHtml(ctx, { key = 'tbl-clocks' } = {}) {
  if (ctx.role === 'guest') return '';
  const q = ctx.use(CLOCKS_KEY(ctx));
  const items = (q.data?.items || []).filter((e) => !e.deletedAt && e.visibility === 'group');
  if (!items.length) return '';
  return `<section class="card clk-card" data-key="${esc(key)}" aria-labelledby="${esc(key)}-h"><div class="card-h"><h2 id="${esc(key)}-h">${icon('clock')}${th('clk.tableTitle')}</h2></div><ul class="list clk-list clk-table">${items.map((e) => clockRow(ctx, e)).join('')}</ul></section>`;
}

// ------------------------------------------------------------ événements programmés
function eventsSection(ctx) {
  const st = settings(ctx);
  if (!hasGameTime(st)) return `<section class="clk-sec" data-key="ev-sec"><h3 class="g1-h3">${th('clk.ev.title')}</h3><p class="muted small">${th('clk.ev.noTime')}</p></section>`;
  const now = gameNow(st);
  const q = ctx.use(EVENTS_KEY(ctx));
  const { upcoming, past } = splitEvents((q.data?.items || []), now);
  const row = (e, done) => `<li data-key="ev-${esc(e.id)}" class="${done ? 'done' : ''}"><span class="grow"><b>${esc(e.title)}</b><br><small class="muted">${esc(gameWhenText(ctx, e.data.gameAt))} · ${esc(e.data.done ? t('clk.ev.doneTag') : untilText(now, e.data.gameAt))}</small></span>
    ${done ? '' : `<button type="button" class="iconbtn sm" data-a="ev-done" data-id="${esc(e.id)}" aria-label="${th('clk.ev.markDone', { title: e.title })}" title="${th('clk.ev.markDone', { title: e.title })}">${icon('check')}</button>`}<button type="button" class="iconbtn sm" data-a="ev-del" data-id="${esc(e.id)}" aria-label="${th('clk.ev.del', { title: e.title })}">${icon('trash')}</button></li>`;
  const list = upcoming.length ? `<ul class="list ev-list">${upcoming.map((e) => row(e, false)).join('')}</ul>` : `<p class="muted small" data-key="ev-none">${th('clk.ev.none')}</p>`;
  const old = past.length ? `<details class="ev-past" data-key="ev-past"><summary>${th('clk.ev.past', { n: past.length })}</summary><ul class="list ev-list">${past.slice(0, 20).map((e) => row(e, true)).join('')}</ul></details>` : '';
  return `<section class="clk-sec" data-key="ev-sec" aria-labelledby="ev-h"><h3 id="ev-h" class="g1-h3">${th('clk.ev.title')}</h3>
    <p class="small">${th('clk.ev.nowIs', { when: gameWhenText(ctx, now) })}</p>${list}${old}
    <button type="button" class="btn" data-a="ev-new">${icon('plus')}<span>${th('clk.ev.new')}</span></button>
    <p class="xsmall muted">${th('clk.ev.hint')}</p></section>`;
}

/** Onglet « Horloges » des outils de l'écran du MJ. */
export function clocksTab(ctx) {
  return `<div class="clk-tab" data-key="mjt-clocks">${clocksSection(ctx)}${eventsSection(ctx)}${pendantGmHtml(ctx)}</div>`;
}

/** Feuille « Nouvel événement » : date (calendrier de la campagne, ou jour du compteur), heure, texte. */
async function newEvent(ctx) {
  const st = settings(ctx);
  const now = gameNow(st);
  const cal = settingsCal(st);
  const cal1 = usesCalendar(st);
  const today = Math.floor(now / DAY) + 1; // demain par défaut
  const d0 = dateOfDay(today, cal);
  const x = cal1 ? calDescribe(d0, cal) : null;
  const custom = Array.isArray(st.calendar?.months) && st.calendar.months.length;
  const months = cal.months.map((m, i) => [String(i), custom ? m.name : t('wiki.cal.month', { n: i + 1 })]);
  const fields = [
    { id: 'title', label: t('clk.ev.text'), type: 'text', maxlength: 200, required: true, placeholder: t('clk.ev.textPh'), autofocus: true },
    ...(cal1 ? [
      { id: 'month', label: t('clk.ev.month'), type: 'select', options: months, value: String(x?.month ?? 0) },
      { id: 'day', label: t('clk.ev.day'), type: 'number', min: 1, max: 400, value: x?.day || 1, required: true },
      { id: 'year', label: t('clk.ev.year'), type: 'number', value: d0.year, required: true },
    ] : [{ id: 'day', label: t('clk.ev.dayCounter'), type: 'number', min: 0, value: today, required: true, hint: t('clk.ev.dayHint', { n: Math.floor(now / DAY) }) }]),
    { id: 'time', label: t('clk.ev.time'), type: 'time', value: '' },
  ];
  const v = await ctx.form({
    title: t('clk.ev.new'), fields, ok: t('dash.add'),
    intro: `<p class="hint">${th('clk.ev.intro', { when: gameWhenText(ctx, now) })}</p>`,
    validate: (y) => (!String(y.title || '').trim() ? t('ui.required', { label: t('clk.ev.text') }) : !Number.isInteger(Number(y.day)) ? t('clk.ev.badDate') : ''),
  });
  if (!v) return;
  const tm = /^(\d{1,2}):(\d{2})$/.exec(String(v.time || ''));
  const minute = tm ? Math.min(23, Number(tm[1])) * 60 + Math.min(59, Number(tm[2])) : 0;
  const day = cal1 ? absDay(fromMonthDay(Number(v.year), Number(v.month), Number(v.day), cal), cal) : Number(v.day);
  const gameAt = day * DAY + minute;
  const res = await createEntry(ctx, { type: 'reminder', title: String(v.title).trim().slice(0, 200), body: '', data: { gameAt, done: false } }, { visibility: 'gm', label: 'note' });
  if (res?.id) {
    store.invalidate(EVENTS_KEY(ctx), { exact: true });
    if (gameAt <= now) toast(t('clk.ev.pastWarn'), { type: 'warn' });
  }
}

// ------------------------------------------------------------ gestes
const findIn = (ctx, key, id) => (ctx.store.get(key(ctx))?.items || []).find((x) => x.id === id);
function stepLater(ctx, e, filled) {
  LOCAL.set(e.id, filled);
  ctx.render();
  play('tap');
  clearTimeout(TIMERS.get(e.id));
  TIMERS.set(e.id, setTimeout(async () => {
    try { await api.patch(ctx.path(`/entries/${e.id}`), { data: stepClock({ ...e.data, filled }, 0) }, { label: 'note', collapse: true }); } catch (err) { toast(err.message, { type: 'warn' }); }
    LOCAL.delete(e.id);
    store.invalidate(CLOCKS_KEY(ctx), { exact: true });
  }, 400));
}
export const clocksActions = {
  ...pendantActions,
  // 3.1 (lot 6, MJ4) : faction, quête, rythme entre deux sessions et conséquence d'une horloge
  'clk-edit': (el, ctx) => { const e = findIn(ctx, CLOCKS_KEY, el.dataset.id); if (e) editClockLinks(ctx, e); },
  'clk-step': (el, ctx) => {
    const e = findIn(ctx, CLOCKS_KEY, el.dataset.id);
    if (!e) return;
    const s = stateOf(e);
    const next = stepClock({ ...e.data, filled: s.filled }, Number(el.dataset.d) || 0);
    stepLater(ctx, e, next.filled);
    if (next.filled === s.segments && s.filled !== s.segments) announce(t('clk.fullToast', { title: e.title }));
  },
  'clk-vis': async (el, ctx) => {
    const e = findIn(ctx, CLOCKS_KEY, el.dataset.id);
    if (!e) return;
    const to = e.visibility === 'group' ? 'gm' : 'group';
    await api.patch(ctx.path(`/entries/${e.id}`), { visibility: to }, { queue: false });
    store.invalidate(CLOCKS_KEY(ctx), { exact: true });
    toast(t(to === 'group' ? 'clk.shownToast' : 'clk.hiddenToast', { title: e.title }), { type: 'ok' });
  },
  'clk-del': async (el, ctx) => {
    const e = findIn(ctx, CLOCKS_KEY, el.dataset.id);
    if (!e) return;
    await api.del(ctx.path(`/entries/${e.id}`), { queue: false });
    store.invalidate(CLOCKS_KEY(ctx), { exact: true }); refreshEntries(ctx);
    toast(t('clk.deleted', { title: e.title }), { action: { label: t('undo.short'), run: async () => { await api.post(ctx.path(`/entries/${e.id}/restore`), {}, { queue: false }); store.invalidate(CLOCKS_KEY(ctx), { exact: true }); } } });
  },
  'ev-new': (el, ctx) => newEvent(ctx),
  'ev-done': async (el, ctx) => {
    const e = findIn(ctx, EVENTS_KEY, el.dataset.id);
    if (!e) return;
    await api.patch(ctx.path(`/entries/${e.id}`), { data: { ...e.data, done: true } }, { queue: false });
    store.invalidate(EVENTS_KEY(ctx), { exact: true }); refreshEntries(ctx);
  },
  'ev-del': async (el, ctx) => {
    const e = findIn(ctx, EVENTS_KEY, el.dataset.id);
    if (!e) return;
    await api.del(ctx.path(`/entries/${e.id}`), { queue: false });
    store.invalidate(EVENTS_KEY(ctx), { exact: true }); refreshEntries(ctx);
    toast(t('clk.ev.deleted', { title: e.title }), { action: { label: t('undo.short'), run: async () => { await api.post(ctx.path(`/entries/${e.id}/restore`), {}, { queue: false }); store.invalidate(EVENTS_KEY(ctx), { exact: true }); } } });
  },
};
export const clocksForms = {
  'clk-new': async (form, ctx, v) => {
    const title = String(v.title || '').trim();
    if (!title) return;
    const segments = CLOCK_SIZES.includes(Number(v.segments)) ? Number(v.segments) : 4;
    const res = await createEntry(ctx, { type: 'clock', title: title.slice(0, CLOCK_LIMITS.title), body: '', data: { segments, filled: 0 } }, { visibility: v.shown ? 'group' : 'gm', label: 'note' });
    if (res?.id) { store.invalidate(CLOCKS_KEY(ctx), { exact: true }); form.reset(); form.querySelector('#clk-title')?.focus(); }
  },
};

// ------------------------------------------------------------ temps réel : un événement atteint
api.events.on((evt) => {
  const n = evt?.kind === 'notification' ? evt.notification : null;
  if (n?.kind !== 'game_event') return;
  play('ok');
  toast(t('clk.ev.reached', { title: n.payload?.title || '' }), { type: 'warn', ms: 12000 });
  if (evt.cid) store.invalidate(`/api/campaigns/${evt.cid}/entries?type=reminder&limit=200&full=1`, { exact: true });
});

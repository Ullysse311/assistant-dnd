/* Vue « Voyage » (id voyage) : préparer un trajet (distance, rythme et ses effets, heures de marche par jour,
   voyageurs et montures → jours, rations, eau, marche forcée ; règles de voyage du SRD 5.2.1 via shared/travel.js),
   manger ses rations en un geste (action itemUse sur la fiche, annulable), le calendrier en jeu (date de la
   campagne, fêtes ; le MJ avance les jours : PATCH /api/campaigns/:cid { settings: { gameDate } }) et le temps qui
   passe (heure, lumière, météo, torches et sorts : _temps.js ; avancer le calendrier fait aussi passer l'horloge). */
import * as S from './_soiree.js';
import { plan, PACES } from '../../../shared/travel.js';
import { findRations, gameDate, describeDate, addDays, upcomingFestivals, campaignCalendar } from './_soiree-logic.js';
import { fromMonthDay } from '../../../shared/calendar.js';
import { tempsCard, tempsActions, clockLine, daysPatch } from './_temps.js';
import { commeMj } from './_table-joueurs.js'; // 4.0 (table-joueurs)
// 4.0 (table-joueurs) : dans une campagne entre joueurs, tout joueur avance la date en jeu
const peutDater = (ctx) => S.isGm(ctx) || commeMj(ctx, 'date');

const SIZES = ['small', 'medium', 'large', 'huge'];
const SIZE_TERMS = { small: ['Small', 'Petite'], medium: ['Medium', 'Moyenne'], large: ['Large', 'Grande'], huge: ['Huge', 'Très grande'] };
const num = (v, def, min, max) => { const n = Number(v); return Number.isFinite(n) && v !== '' && v != null ? Math.max(min, Math.min(max, n)) : def; };

/** Paramètres du trajet (état d'interface, mémorisés sur l'appareil). */
export function travelInput(ctx, over = {}) {
  const saved = S.memo.get(ctx, 'travel', {}) || {};
  const u = { ...saved, ...ctx.ui.travel, ...Object.fromEntries(Object.entries(over).filter(([, v]) => v !== undefined)) };
  const live = S.useLive(ctx).session;
  const defTravelers = Math.max(1, (live?.data?.characters || []).length || S.useChars(ctx).list.filter((c) => c.status === 'active').length || 1);
  return {
    miles: num(u.miles, 24, 0, 100000),
    pace: PACES[u.pace] ? u.pace : 'normal',
    hours: num(u.hours, 8, 1, 24),
    travelers: Math.trunc(num(u.travelers, defTravelers, 1, 60)),
    mounts: Math.trunc(num(u.mounts, 0, 0, 60)),
    mountSize: SIZES.includes(u.mountSize) ? u.mountSize : 'large',
  };
}
export function travelPlan(inp) {
  return plan({ miles: inp.miles, pace: inp.pace, hoursPerDay: inp.hours, travelers: Array.from({ length: inp.travelers }, () => ({ size: 'medium' })), mounts: Array.from({ length: inp.mounts }, () => ({ size: inp.mountSize })) });
}

/** Mange des rations pour mon personnage (itemUse), avec toast et annulation. */
export async function eatRations(ctx, n) {
  const c = ctx.character;
  const it = findRations(c?.sheet);
  if (!c || !it) { ctx.toast(ctx.t('soiree.travel.noRations'), { type: 'warn' }); return; }
  const k = Math.max(1, Math.min(Number(it.qty) || 0, n));
  if (!k) { ctx.toast(ctx.t('soiree.travel.noRations'), { type: 'warn' }); return; }
  const res = await ctx.api.post(ctx.path(`/characters/${c.id}/actions`), { action: 'itemUse', args: { id: it.id, n: k, reason: ctx.t('soiree.travel.eatReason') } }, { label: 'character' });
  if (res.queued) { ctx.toast(ctx.t('sync.queuedToast'), { type: 'warn' }); return; }
  if (res.character) ctx.store.patch(ctx.path('/characters'), (d) => d && ({ ...d, items: d.items.map((x) => (x.id === c.id ? res.character : x)) }));
  const left = findRations(res.character?.sheet)?.qty ?? 0;
  const warn = (res.msgs || []).map((m) => m.m).filter(Boolean).join(' ');
  ctx.toast(ctx.t('soiree.travel.ate', { name: c.name, n: k, left }) + (warn ? ' ' + warn : ''), { type: 'ok' });
  ctx.pushUndo(ctx.t('soiree.travel.undoEat', { n: k }), async () => {
    const r = await ctx.api.post(ctx.path(`/characters/${c.id}/undo`), {}, { queue: false });
    if (r.character) ctx.store.patch(ctx.path('/characters'), (d) => d && ({ ...d, items: d.items.map((x) => (x.id === c.id ? r.character : x)) }));
  });
  ctx.play('ok');
}

/** Avance (ou recule) la date en jeu de n jours : MJ seulement. */
export async function advanceDays(ctx, n) {
  const st = ctx.campaign?.settings || {};
  const cur = gameDate(st);
  if (!cur) return;
  const next = addDays(cur, n, st);
  // horloge de la campagne : les jours passent aussi pour elle (météo des nouveaux jours, torches et sorts terminés)
  const clk = daysPatch(st, n);
  const patch = clk ? { gameDate: clk.gameDate, clock: clk.clock } : { gameDate: next };
  const before = clk ? { gameDate: cur, clock: st.clock } : { gameDate: cur };
  const key = ctx.path('');
  const prev = ctx.store.get(key);
  if (prev) ctx.store.set(key, { ...prev, settings: { ...prev.settings, ...patch } });
  try {
    const res = await ctx.api.patch(key, { settings: patch }, { queue: false });
    if (res?.settings) ctx.store.set(key, res);
  } catch (e) { if (prev) ctx.store.set(key, prev); throw e; }
  const ended = clk?.ended?.length ? ` ${ctx.t('tm.endedN', { n: clk.ended.length })}` : '';
  ctx.toast(ctx.t('soiree.cal.moved', { n: Math.abs(n), date: describeDate(next, st, ctx.t).text, sign: n >= 0 ? '+' : '−' }) + ended, { type: 'ok' });
  ctx.pushUndo(ctx.t('soiree.cal.undo'), async () => { const r = await ctx.api.patch(key, { settings: before }, { queue: false }); if (r?.settings) ctx.store.set(key, r); });
}

/** Carte du calendrier (aussi utilisée par le module « calendrier »). */
export function calendarHtml(ctx, { compact = false } = {}) {
  const { th, esc, icon } = ctx;
  const st = ctx.campaign?.settings || {};
  const date = gameDate(st);
  const gm = peutDater(ctx);
  if (!date) {
    return `<div class="so-cal empty" data-key="cal-none"><p>${th('soiree.cal.none')}</p>${gm ? `<button type="button" class="btn primary" data-a="cal-set">${icon('calendar')}<span>${th('soiree.cal.set')}</span></button>` : `<p class="hint">${th(ctx.campaign?.settings?.tenue === 'joueurs' ? 'rv.cal.noneHint' : 'soiree.cal.noneHint')}</p>`}</div>`;
  }
  const x = describeDate(date, st, ctx.t);
  const fests = upcomingFestivals(date, st, compact ? 1 : 3);
  return `<div class="so-cal" data-key="cal">
    <p class="so-caldate"><span class="so-wd">${esc(x.weekday)}</span><b>${esc(x.text)}</b></p>
    ${clockLine(ctx)}
    ${x.festival ? `<p><span class="pill brand">${icon('star')}${th('soiree.cal.festivalToday', { name: x.festival })}</span></p>` : ''}
    ${fests.length ? `<ul class="so-fests">${fests.map((f) => `<li data-key="f-${esc(f.name)}">${icon('star')}${th('soiree.cal.festivalIn', { name: f.name, n: f.inDays })}</li>`).join('')}</ul>` : ''}
    ${gm ? `<div class="row so-calbtns"><button type="button" class="btn sm" data-a="cal-add" data-n="-1" aria-label="${th('soiree.cal.back1')}">${icon('chevl')}<span>${th('soiree.cal.minus1')}</span></button><button type="button" class="btn sm primary" data-a="cal-add" data-n="1">${icon('chev')}<span>${th('soiree.cal.plus1')}</span></button>${compact ? '' : `<button type="button" class="btn sm" data-a="cal-addn">${icon('plus')}<span>${th('soiree.cal.plusN')}</span></button><button type="button" class="btn sm ghost" data-a="cal-set">${icon('edit')}<span>${th('soiree.cal.change')}</span></button>`}</div>` : ''}
  </div>`;
}

function resultHtml(ctx, inp, p) {
  const { th, esc, icon } = ctx;
  const P = PACES[inp.pace];
  const c = ctx.character;
  const rations = findRations(c?.sheet);
  const gm = peutDater(ctx) && gameDate(ctx.campaign?.settings);
  return `<div class="so-tres" data-key="tres" aria-live="polite">
    <div class="kv so-kv4"><div><span>${th('soiree.travel.days')}</span><b class="num">${esc(ctx.fmtNum(p.days))}</b></div><div><span>${th('soiree.travel.perDay')}</span><b class="num">${esc(ctx.fmtNum(p.milesPerDay))} mi</b></div>
      <div><span>${th('soiree.travel.rations')}</span><b class="num">${esc(ctx.fmtNum(p.rations))}</b></div><div><span>${th('soiree.travel.water')}</span><b class="num">${esc(ctx.fmtNum(p.waterGal))} gal</b></div></div>
    <p class="small">${th('soiree.travel.detail', { last: ctx.fmtNum(p.lastDayMiles), food: ctx.fmtNum(p.foodLb), km: ctx.fmtNum(Math.round(inp.miles * 1.609)) })}</p>
    <p class="banner">${icon('boot')}<span><b>${ctx.term(P.en + ' Pace', 'Rythme ' + P.fr.toLowerCase())}</b> · ${esc(P.effect[ctx.lang === 'en' ? 'en' : 'fr'])}</span></p>
    ${p.forcedMarch.length ? `<div class="banner warn" data-key="forced">${icon('flame')}<div><p><b>${th('soiree.travel.forced')}</b> ${th('soiree.travel.forcedHint')}</p><p class="small">${p.forcedMarch.map((f) => th('soiree.travel.forcedRow', { h: f.hour, dc: f.dc })).join(' · ')}</p></div></div>` : ''}
    <div class="row">
      ${c && !S.isGuest(ctx) ? (rations ? `<button type="button" class="btn primary" data-a="tr-eat" data-n="${Math.max(1, p.days)}"${Number(rations.qty) < 1 ? ' disabled' : ''}>${icon('bag')}<span>${th('soiree.travel.eat', { n: Math.max(1, Math.min(p.days || 1, Number(rations.qty) || 0)), name: c.name })}</span></button><button type="button" class="btn" data-a="tr-eat" data-n="1"${Number(rations.qty) < 1 ? ' disabled' : ''}>${th('soiree.travel.eatOne')}</button><span class="hint">${th('soiree.travel.left', { n: rations.qty })}</span>` : `<span class="hint">${th('soiree.travel.noRations')}</span>`) : ''}
      ${gm && p.days ? `<button type="button" class="btn" data-a="cal-add" data-n="${p.days}">${icon('calendar')}<span>${th('soiree.travel.advance', { n: p.days })}</span></button>` : ''}
    </div>
    <p class="xsmall muted">${th('settings.srd')}</p>
  </div>`;
}

function plannerHtml(ctx) {
  const { th, esc, icon } = ctx;
  const inp = travelInput(ctx);
  const p = travelPlan(inp);
  const f = (id, label, value, o = {}) => `<div class="field"><label for="tr-${id}">${esc(label)}</label><input id="tr-${id}" type="number" inputmode="decimal" data-bind="tr:${id}" value="${esc(value)}" min="${o.min ?? 0}" max="${o.max ?? 9999}" step="${o.step ?? 1}"></div>`;
  return `<section class="card so-travel" data-key="travel" aria-labelledby="so-tr-h">
    <div class="card-h"><h2 id="so-tr-h">${icon('map')}<span>${th('soiree.travel.title')}</span></h2></div>
    <div class="so-fields">
      ${f('miles', ctx.t('soiree.travel.miles'), inp.miles, { max: 100000, step: 0.5 })}
      ${f('hours', ctx.t('soiree.travel.hours'), inp.hours, { min: 1, max: 24 })}
      ${f('travelers', ctx.t('soiree.travel.travelers'), inp.travelers, { min: 1, max: 60 })}
      ${f('mounts', ctx.t('soiree.travel.mounts'), inp.mounts, { min: 0, max: 60 })}
    </div>
    <fieldset class="field"><legend>${th('soiree.travel.pace')}</legend><span class="seg full" role="radiogroup" aria-label="${th('soiree.travel.pace')}">${Object.keys(PACES).map((k) => `<label><input type="radio" name="tr-pace" value="${k}" data-a="tr-pace"${k === inp.pace ? ' checked' : ''}><span>${esc(ctx.termText(PACES[k].en, PACES[k].fr))}</span></label>`).join('')}</span></fieldset>
    ${inp.mounts ? `<div class="field"><label for="tr-msize">${th('soiree.travel.mountSize')}</label><select id="tr-msize" data-a="tr-msize">${SIZES.map((s) => `<option value="${s}"${s === inp.mountSize ? ' selected' : ''}>${esc(ctx.termText(...SIZE_TERMS[s]))}</option>`).join('')}</select></div>` : ''}
    ${resultHtml(ctx, inp, p)}
  </section>`;
}

const saveTravel = (ctx, patch) => {
  const next = { ...(ctx.ui.travel || {}), ...patch };
  ctx.ui.travel = next;
  S.memo.set(ctx, 'travel', { ...S.memo.get(ctx, 'travel', {}), ...next });
};

export const lazy = { id: 'voyage', scope: 'campaign', title: 'nav.voyage', icon: 'map', nav: true, order: 60 };
export default {
  ...lazy,

  render(ctx) {
    const { th, icon } = ctx;
    const { custom, cal } = campaignCalendar(ctx.campaign?.settings);
    return `<header class="view-h" data-key="head"><div><h1>${th('soiree.travel.viewTitle')}</h1><p>${th('soiree.travel.sub')}</p></div>${S.headTools(ctx)}</header>
      <div class="so-grid2">
        <section class="card" data-key="calcard" aria-labelledby="so-cal-h"><div class="card-h"><h2 id="so-cal-h">${icon('calendar')}<span>${th('soiree.cal.title')}</span></h2>${custom && cal.name ? `<span class="pill line">${ctx.esc(cal.name)}</span>` : ''}</div>
          ${calendarHtml(ctx)}${peutDater(ctx) ? '' : `<p class="hint">${th(ctx.campaign?.settings?.tenue === 'joueurs' ? 'rv.cal.gmOnly' : 'soiree.cal.gmOnly')}</p>`}</section>
        <section class="card" data-key="tmcard" aria-labelledby="tm-h"><div class="card-h"><h2 id="tm-h">${icon('clock')}<span>${th('tm.title')}</span></h2></div>${tempsCard(ctx, { eat: true })}</section>
        ${plannerHtml(ctx)}
      </div>`;
  },

  binds: {
    'tr:miles': (v, ctx) => saveTravel(ctx, { miles: v }),
    'tr:hours': (v, ctx) => saveTravel(ctx, { hours: v }),
    'tr:travelers': (v, ctx) => saveTravel(ctx, { travelers: v }),
    'tr:mounts': (v, ctx) => saveTravel(ctx, { mounts: v }),
  },

  actions: {
    ...tempsActions,
    'tr-pace': (el, ctx) => { saveTravel(ctx, { pace: el.value }); ctx.render(); },
    'tr-msize': (el, ctx) => { saveTravel(ctx, { mountSize: el.value }); ctx.render(); },
    'tr-eat': (el, ctx) => eatRations(ctx, Number(el.dataset.n) || 1),
    'cal-add': (el, ctx) => advanceDays(ctx, Number(el.dataset.n) || 0),
    'cal-addn': async (el, ctx) => {
      const v = await ctx.form({ title: ctx.t('soiree.cal.plusN'), fields: [{ id: 'n', label: ctx.t('soiree.cal.howMany'), type: 'number', min: -3650, max: 3650, value: 7, required: true, autofocus: true }], ok: ctx.t('soiree.cal.go') });
      if (v && Number(v.n)) await advanceDays(ctx, Math.trunc(Number(v.n)));
    },
    'cal-set': (el, ctx) => setDate(ctx),
  },
};

/** Le MJ fixe la date en jeu (année, mois, jour). */
export async function setDate(ctx) {
  const st = ctx.campaign?.settings || {};
  const { cal, custom } = campaignCalendar(st);
  const cur = gameDate(st);
  const x = cur ? describeDate(cur, st, ctx.t) : null;
  const v = await ctx.form({
    title: ctx.t('soiree.cal.set'),
    fields: [
      { id: 'year', label: ctx.t('soiree.cal.year'), type: 'number', min: -9999, max: 99999, value: cur?.year ?? 1, required: true },
      { id: 'month', label: ctx.t('soiree.cal.month'), type: 'select', options: cal.months.map((m, i) => [String(i), custom ? m.name : ctx.t('soiree.cal.monthN', { n: i + 1 })]), value: String(x?.month ?? 0) },
      { id: 'day', label: ctx.t('soiree.cal.day'), type: 'number', min: 1, max: 60, value: x?.day ?? 1, required: true, autofocus: true },
    ],
    ok: ctx.t('ui.save'),
  });
  if (!v) return;
  const next = fromMonthDay(Math.trunc(v.year), Number(v.month), Math.trunc(v.day), cal);
  const res = await ctx.api.patch(ctx.path(''), { settings: { gameDate: next } }, { queue: false });
  if (res?.settings) ctx.store.set(ctx.path(''), res);
  ctx.toast(ctx.t('soiree.cal.saved', { date: describeDate(next, st, ctx.t).text }), { type: 'ok' });
}

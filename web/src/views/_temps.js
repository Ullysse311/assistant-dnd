/* Temps qui passe et météo (Voyage, écran du MJ, module « Calendrier ») : heure du jour, lumière dehors, météo selon
   le climat et la saison, et durées suivies (torches, bougies, lampes, lanternes, sorts, autre). Le MJ fait passer le
   temps (+10 min, +1 h, repos long…) : PATCH /campaigns/:cid { settings: { clock, gameDate } } ; minuit franchi, la date
   en jeu avance, la météo du jour est tirée et ce qui se termine est annoncé. La table voit tout (réglages publics).
   Logique pure dans _temps-logic.js. */
import {
  DAY, CLIMATES, SEASONS, TEMP_RANGES, LIGHTS, MAX_TRACKERS,
  clockOf, nowAbs, currentDay, advance, setMinute, phaseOf, lightOf, fmtTime, fmtSpan, seasonOf, rollWeather,
  weatherRules, putsOutFlames, spellMinutes, newTracker, trackersLeft,
} from './_temps-logic.js';
import { parseDuration } from './_mj-outils-logic.js';
import { gameDate, campaignCalendar } from './_soiree-logic.js';
import { useRefData } from './_outils.js';
import { refKey } from '../core/ruleset.js';
import { resolveRule, srdRef } from './_peek.js';
import { usesFeet } from '../core/units.js';
import { esc } from '../core/util.js';
import { commeMj } from './_table-joueurs.js'; // 4.0 (table-joueurs)

const RULE_FR = { 'Extreme Cold': 'Froid extrême', 'Extreme Heat': 'Chaleur extrême', 'Heavy Precipitation': 'Fortes précipitations', 'Strong Wind': 'Vent violent', 'Lightly Obscured': 'Visibilité réduite', 'Bright Light': 'Lumière vive', 'Dim Light': 'Lumière faible', Darkness: 'Ténèbres' };
const LIGHT_RULE = { bright: 'Bright Light', dim: 'Dim Light', darkness: 'Darkness' };
const LIGHT_NAMES = { torch: ['Torch', 'Torche'], candle: ['Candle', 'Bougie'], lamp: ['Lamp', 'Lampe'], lantern: ['Lantern', 'Lanterne'] };
const PHASE_ICON = { night: 'night', evening: 'night', dawn: 'sun', dusk: 'sun', morning: 'sun', midday: 'sun', afternoon: 'sun' };
// 4.0 (table-joueurs) : dans une campagne entre joueurs, tout joueur règle l'heure et la date en jeu
const isGm = (ctx) => ctx.role === 'gm' || commeMj(ctx, 'date');

/** État du temps de la campagne affichée. */
export function timeState(ctx) {
  const st = ctx.campaign?.settings || {};
  const { cal } = campaignCalendar(st);
  const date = gameDate(st);
  const clock = clockOf(st);
  return { st, cal, date, clock, now: clock ? nowAbs(clock, date, cal) : 0, today: clock ? currentDay(clock, date, cal) : 0 };
}

/** Règle liée (nom anglais), résolue dans la version de règles de la campagne ; sinon le nom seul. */
function ruleLink(ctx, en) {
  const label = ctx.srdTerm({ n: en, fr: RULE_FR[en] || '' }, { bold: false });
  const r = resolveRule(ctx, en);
  return r ? srdRef(ctx, r.kind, r.id, label) : label;
}
function tempRange(ctx, temp) {
  const f = usesFeet(ctx.lang);
  const [a, b] = TEMP_RANGES[temp][f ? 'f' : 'c'];
  const u = f ? '°F' : '°C';
  const n = (x) => String(x).replace('-', '−');
  if (a === null) return ctx.t('tm.temp.below', { v: `${n(b)} ${u}` });
  if (b === null) return ctx.t('tm.temp.above', { v: `${n(a)} ${u}` });
  return ctx.t('tm.temp.range', { a: n(a), b: n(b), u });
}
/** Météo lisible : « Doux (15 à 24 °C) · Couvert · Pluie forte · Venteux ». */
export function weatherText(ctx, w) {
  if (!w) return '';
  const temp = ctx.t('tm.temp.' + ['frigid', 'freezing', 'cold', 'cool', 'mild', 'warm', 'hot'][w.temp]);
  return [`${temp} (${tempRange(ctx, ['frigid', 'freezing', 'cold', 'cool', 'mild', 'warm', 'hot'][w.temp])})`, ctx.t('tm.sky.' + w.sky),
    w.precip ? ctx.t(`tm.precip.${w.precip.kind}.${w.precip.level}`) : '', ctx.t('tm.wind.' + w.wind)].filter(Boolean).join(' · ');
}

/** Ligne compacte (carte du calendrier, module « Calendrier ») : heure, moment, météo. */
export function clockLine(ctx) {
  const s = timeState(ctx);
  if (!s.clock) return '';
  const w = s.clock.weather && s.clock.weather.day === s.today ? s.clock.weather : null;
  const ph = phaseOf(s.clock.minute);
  return `<p class="tm-line small" data-key="tm-line">${ctx.icon(PHASE_ICON[ph])}<b>${esc(fmtTime(s.clock.minute, ctx.lang))}</b> · ${ctx.th('tm.phase.' + ph)}${w ? ` · ${esc(weatherText(ctx, w))}` : ''}</p>`;
}

function trackerName(ctx, x) {
  const base = LIGHTS[x.kind] ? ctx.termText(...LIGHT_NAMES[x.kind]) : x.label || ctx.t('tm.kind.custom');
  return x.kind === 'spell' || x.kind === 'custom' ? x.label || base : base;
}
function trackerHtml(ctx, x, w, gm) {
  const { th, icon } = ctx;
  const ended = x.left <= 0;
  const exposed = !ended && LIGHTS[x.kind]?.open && putsOutFlames(w);
  const name = x.kind === 'spell' && x.ref ? srdRef(ctx, 'sort', x.ref, esc(trackerName(ctx, x))) : esc(trackerName(ctx, x));
  return `<li data-key="tk-${esc(x.id)}" class="tm-tk${ended ? ' ended' : ''}${x.left > 0 && x.left <= 10 ? ' low' : ''}"><span class="grow">${icon(LIGHTS[x.kind] ? 'flame' : x.kind === 'spell' ? 'spark' : 'hourglass')}<b>${name}</b>${x.who ? ` <span class="muted">(${esc(x.who)})</span>` : ''}${x.conc ? ` <span class="pill line small">${th('tm.conc')}</span>` : ''}
      ${exposed ? `<span class="small warn-t tm-exposed">${th('tm.exposed')}</span>` : ''}</span>
    <span class="small tm-left" data-key="tkl-${esc(x.id)}">${ended ? th(LIGHTS[x.kind] ? 'tm.out' : 'tm.over') : th('tm.left', { v: fmtSpan(x.left, ctx.lang) })}</span>
    ${gm ? `<button type="button" class="iconbtn sm" data-a="tm-rm" data-id="${esc(x.id)}" aria-label="${th('tm.rm', { name: trackerName(ctx, x) })}">${icon('x')}</button>` : ''}</li>`;
}

/** Carte complète : heure, lumière, météo, durées ; commandes du MJ. o.eat : bouton « Manger une ration » (Voyage). */
export function tempsCard(ctx, { eat = false } = {}) {
  const { th, icon } = ctx;
  const s = timeState(ctx);
  const gm = isGm(ctx);
  if (!s.clock) {
    return `<div class="tm-card empty" data-key="tm-none"><p class="muted">${th(gm ? 'tm.noneGm' : 'tm.none')}</p>${gm ? `<button type="button" class="btn primary" data-a="tm-start">${icon('clock')}<span>${th('tm.start')}</span></button>` : ''}</div>`;
  }
  const c = s.clock;
  const ph = phaseOf(c.minute);
  const light = lightOf(c.minute);
  const w = c.weather && c.weather.day === s.today ? c.weather : null;
  const season = seasonOf(c, s.date, s.cal);
  const rules = weatherRules(w);
  const tks = trackersLeft(c, s.now);
  const opt = (v, l, cur) => `<option value="${v}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`;
  if (gm) useRefData(ctx, 'srd-sorts.json'); // sorts de la version, pour « Sort » (durées)
  const lights = Object.keys(LIGHTS).map((k) => `<button type="button" class="btn sm" data-a="tm-light" data-kind="${k}">${icon('flame')}<span>${esc(ctx.termText(...LIGHT_NAMES[k]))}</span></button>`).join('');
  return `<div class="tm-card" data-key="tm-card">
    <div class="tm-now">
      <span class="tm-ic" aria-hidden="true">${icon(PHASE_ICON[ph])}</span>
      <div class="grow"><b class="tm-time num" data-key="tm-time">${esc(fmtTime(c.minute, ctx.lang))}</b> <span class="tm-phase" data-key="tm-phase">${th('tm.phase.' + ph)}</span>
        <p class="small muted">${th('tm.lightOut')} ${ruleLink(ctx, LIGHT_RULE[light])}</p></div>
    </div>
    ${gm ? `<div class="row wrap tm-btns" role="group" aria-label="${th('tm.pass')}">
      <button type="button" class="btn sm" data-a="tm-add" data-min="10">+10 min</button>
      <button type="button" class="btn sm" data-a="tm-add" data-min="60">+1 h</button>
      <button type="button" class="btn sm" data-a="tm-add" data-min="60" data-rest="short">${th('tm.short')}</button>
      <button type="button" class="btn sm" data-a="tm-add" data-min="480" data-rest="long">${th('tm.long')}</button>
      <button type="button" class="btn sm ghost" data-a="tm-addn">${icon('hourglass')}<span>${th('tm.addN')}</span></button>
      <button type="button" class="btn sm ghost" data-a="tm-set">${icon('clock')}<span>${th('tm.setTime')}</span></button></div>` : ''}
    <div class="tm-weather" data-key="tm-weather">
      <h3 class="tm-sub">${icon('sun')}${th('tm.weather')} <span class="muted small">${th('tm.season.' + season)}${c.climate ? ` · ${th('tm.climate.' + c.climate)}` : ''}</span></h3>
      ${w ? `<p data-key="tm-wtext">${esc(weatherText(ctx, w))}</p>${rules.length ? `<p class="small tm-rules">${th('tm.rules')} ${rules.map((r) => ruleLink(ctx, r)).join(', ')}</p>` : ''}${putsOutFlames(w) ? `<p class="small warn-t" data-key="tm-flames">${th('tm.flames')}</p>` : ''}`
        : `<p class="muted small" data-key="tm-noweather">${th(c.climate ? (gm ? 'tm.noWeatherGm' : 'tm.noWeather') : (gm ? 'tm.noClimateGm' : 'tm.noWeather'))}</p>`}
      ${gm ? `<div class="row wrap tm-wopts">
        <div class="field"><label for="tm-climate">${th('tm.climateL')}</label><select id="tm-climate" data-a="tm-climate">${opt('', ctx.t('tm.climate.none'), c.climate)}${CLIMATES.map((k) => opt(k, ctx.t('tm.climate.' + k), c.climate)).join('')}</select></div>
        <div class="field"><label for="tm-season">${th('tm.seasonL')}</label><select id="tm-season" data-a="tm-season">${opt('auto', ctx.t(s.date ? 'tm.season.auto' : 'tm.season.autoNoDate'), c.season)}${SEASONS.map((k) => opt(k, ctx.t('tm.season.' + k), c.season)).join('')}</select></div>
        <button type="button" class="btn sm" data-a="tm-roll"${c.climate ? '' : ' disabled'}>${icon('dice')}<span>${th(w ? 'tm.reroll' : 'tm.roll')}</span></button>
        <button type="button" class="btn sm ghost" data-a="tm-choose">${icon('edit')}<span>${th('monde.tm.choose')}</span></button></div>` : ''}
    </div>
    <div class="tm-trackers" data-key="tm-trackers">
      <h3 class="tm-sub">${icon('flame')}${th('tm.trackers')}</h3>
      ${tks.length ? `<ul class="list tight">${tks.map((x) => trackerHtml(ctx, x, w, gm)).join('')}</ul>` : `<p class="muted small" data-key="tm-notk">${th('tm.noTrackers')}</p>`}
      ${gm ? `<div class="row wrap tm-adds">${lights}<button type="button" class="btn sm" data-a="tm-spell">${icon('spark')}<span>${th('tm.kind.spell')}</span></button><button type="button" class="btn sm ghost" data-a="tm-custom">${icon('plus')}<span>${th('tm.kind.custom')}</span></button>${tks.some((x) => x.left <= 0) ? `<button type="button" class="btn sm ghost" data-a="tm-clear">${th('tm.clear')}</button>` : ''}</div>` : ''}
    </div>
    ${eat && ctx.character && ctx.role !== 'guest' ? `<p class="row wrap"><button type="button" class="btn sm" data-a="tr-eat" data-n="1">${icon('bag')}<span>${th('tm.eat')}</span></button><span class="small muted">${th('tm.eatHint')}</span></p>` : ''}
    <p class="xsmall muted">${th(gm ? 'tm.hintGm' : 'tm.hint')}</p>
  </div>`;
}

// ------------------------------------------------------------ écriture (MJ)
/** Enregistre l'horloge (et la date) : affichage immédiat, annulation possible. */
async function save(ctx, patch, { undo } = {}) {
  const key = ctx.path('');
  const prev = ctx.store.get(key);
  const before = { clock: prev?.settings?.clock ?? null, ...(patch.gameDate !== undefined ? { gameDate: prev?.settings?.gameDate ?? null } : {}) };
  if (prev) ctx.store.set(key, { ...prev, settings: { ...prev.settings, ...patch } });
  try {
    const res = await ctx.api.patch(key, { settings: patch }, { queue: false });
    if (res?.settings) ctx.store.set(key, res);
  } catch (e) { if (prev) ctx.store.set(key, prev); throw e; }
  if (undo) ctx.pushUndo(undo, async () => { const r = await ctx.api.patch(key, { settings: before }, { queue: false }); if (r?.settings) ctx.store.set(key, r); });
}
/** Fait passer le temps (minutes), date et météo comprises ; annonce ce qui se termine et le temps du nouveau jour. */
export async function passTime(ctx, minutes, { rest = '' } = {}) {
  const s = timeState(ctx);
  if (!s.clock) return;
  const r = advance({ clock: s.clock, date: s.date, cal: s.cal, minutes });
  await save(ctx, { clock: r.clock, ...(s.date ? { gameDate: r.date } : {}) }, { undo: ctx.t('tm.undo') });
  const ended = r.ended.map((x) => (LIGHTS[x.kind] ? ctx.t('tm.endedLight', { name: trackerName(ctx, x), who: x.who ? ` (${x.who})` : '' }) : ctx.t('tm.endedOther', { name: trackerName(ctx, x), who: x.who ? ` (${x.who})` : '' })));
  const head = rest ? ctx.t('tm.rest.' + rest, { time: fmtTime(r.clock.minute, ctx.lang) }) : ctx.t('tm.passed', { v: fmtSpan(minutes, ctx.lang), time: fmtTime(r.clock.minute, ctx.lang) });
  const day = r.days ? ` ${ctx.t('tm.newDay', { n: r.days })}${r.clock.weather && r.clock.climate ? ` ${weatherText(ctx, r.clock.weather)}.` : ''}` : '';
  ctx.toast(`${head}${day}${ended.length ? ` ${ended.join(' ')}` : ''}`, { type: ended.length ? 'warn' : 'ok', ms: ended.length || r.days ? 9000 : 0 });
}
/** Calendrier (+N jours depuis Voyage) : le temps passe aussi pour l'horloge. Renvoie le patch des réglages ou null. */
export function daysPatch(settings, n) {
  const clock = clockOf(settings);
  const { cal } = campaignCalendar(settings);
  const date = gameDate(settings);
  if (!clock || !date || !(n > 0)) return null;
  const r = advance({ clock, date, cal, minutes: n * DAY });
  return { clock: r.clock, gameDate: r.date, ended: r.ended };
}
const withClock = (ctx, f) => { const s = timeState(ctx); return s.clock ? f(s) : null; };
/**
 * Nouveau suivi (torche, sort…) : son identifiant, ou null (pas d'horloge, trop de suivis). Aussi appelé par le plateau
 * (vision et lumière, 2.5) : une lumière reliée à ce suivi s'éteint quand il se termine.
 */
export async function startTracker(ctx, t) {
  let id = null;
  await withClock(ctx, async (s) => {
    if (s.clock.trackers.length >= MAX_TRACKERS) { ctx.toast(ctx.t('tm.tooMany', { n: MAX_TRACKERS }), { type: 'warn' }); return; }
    const x = newTracker({ ...t, now: s.now });
    await save(ctx, { clock: { ...s.clock, trackers: [...s.clock.trackers, x] } }, { undo: ctx.t('tm.undoAdd') });
    ctx.play('tap');
    id = x.id;
  });
  return id;
}
const addTracker = (ctx, t) => startTracker(ctx, t);
const whoField = (ctx) => ({ id: 'who', label: ctx.t('tm.who'), type: 'text', maxlength: 60, placeholder: ctx.t('tm.whoPh') });

export const tempsActions = {
  'tm-start': async (el, ctx) => {
    const v = await ctx.form({ title: ctx.t('tm.start'), intro: `<p class="hint">${esc(ctx.t('tm.startIntro'))}</p>`, ok: ctx.t('tm.startOk'), fields: [
      { id: 'time', label: ctx.t('tm.timeL'), type: 'time', value: '08:00', required: true },
      { id: 'climate', label: ctx.t('tm.climateL'), type: 'select', value: 'temperate', options: [['', ctx.t('tm.climate.none')], ...CLIMATES.map((k) => [k, ctx.t('tm.climate.' + k)])] }] });
    if (!v) return;
    const [h, m] = String(v.time || '8:00').split(':').map(Number);
    const s = timeState(ctx);
    const clock = { minute: (h || 0) * 60 + (m || 0), day: 0, climate: CLIMATES.includes(v.climate) ? v.climate : '', season: 'auto', weather: null, trackers: [] };
    if (clock.climate) clock.weather = { day: s.date ? currentDay(clock, s.date, s.cal) : 0, ...rollWeather({ climate: clock.climate, season: seasonOf(clock, s.date, s.cal) }) };
    await save(ctx, { clock });
    ctx.toast(ctx.t('tm.started', { time: fmtTime(clock.minute, ctx.lang) }), { type: 'ok' });
  },
  'tm-add': (el, ctx) => passTime(ctx, Number(el.dataset.min) || 10, { rest: el.dataset.rest || '' }),
  'tm-addn': async (el, ctx) => {
    const v = await ctx.form({ title: ctx.t('tm.addN'), ok: ctx.t('tm.go'), fields: [{ id: 'dur', label: ctx.t('tm.howLong'), type: 'text', placeholder: ctx.t('tm.howLongPh'), required: true, autofocus: true }],
      validate: (x) => (parseDuration(x.dur) ? '' : ctx.t('tm.durBad')) });
    if (v) await passTime(ctx, Math.round(parseDuration(v.dur) / 60000));
  },
  'tm-set': async (el, ctx) => withClock(ctx, async (s) => {
    const cur = `${String(Math.floor(s.clock.minute / 60)).padStart(2, '0')}:${String(s.clock.minute % 60).padStart(2, '0')}`;
    const v = await ctx.form({ title: ctx.t('tm.setTime'), intro: `<p class="hint">${esc(ctx.t('tm.setIntro'))}</p>`, fields: [{ id: 'time', label: ctx.t('tm.timeL'), type: 'time', value: cur, required: true, autofocus: true }] });
    if (!v) return;
    const [h, m] = String(v.time || '').split(':').map(Number);
    if (!Number.isFinite(h)) return;
    await save(ctx, { clock: setMinute(s.clock, h * 60 + (m || 0)) }, { undo: ctx.t('tm.undo') });
  }),
  'tm-climate': (el, ctx) => withClock(ctx, async (s) => {
    const climate = CLIMATES.includes(el.value) ? el.value : '';
    const clock = { ...s.clock, climate };
    if (climate && !(s.clock.weather && s.clock.weather.day === s.today)) clock.weather = { day: s.today, ...rollWeather({ climate, season: seasonOf(clock, s.date, s.cal) }) };
    await save(ctx, { clock });
  }),
  'tm-season': (el, ctx) => withClock(ctx, (s) => save(ctx, { clock: { ...s.clock, season: SEASONS.includes(el.value) ? el.value : 'auto' } })),
  'tm-roll': (el, ctx) => withClock(ctx, async (s) => {
    if (!s.clock.climate) return;
    // nouveau tirage du jour : la suite part de la veille
    const yesterday = s.clock.weather && s.clock.weather.day === s.today - 1 ? s.clock.weather : null;
    const w = { day: s.today, ...rollWeather({ climate: s.clock.climate, season: seasonOf(s.clock, s.date, s.cal), prev: yesterday }) };
    await save(ctx, { clock: { ...s.clock, weather: w } }, { undo: ctx.t('tm.undoWeather') });
    ctx.play('dice');
    ctx.announce(weatherText(ctx, w));
  }),
  // 3.1 (lot 6, VP12) : le MJ choisit le temps du jour (au lieu de le tirer) ; la table le voit sur l'accueil et l'écran
  'tm-choose': (el, ctx) => withClock(ctx, async (s) => {
    const cur = s.clock.weather && s.clock.weather.day === s.today ? s.clock.weather : { temp: 3, sky: 'clear', precip: null, wind: 'calm' };
    const PRECIPS = [['', ctx.t('monde.tm.precipNone')], ...['rain', 'storm', 'snow', 'sleet'].flatMap((k) => ['light', 'moderate', 'heavy'].map((l) => [`${k}:${l}`, ctx.t(`tm.precip.${k}.${l}`)]))];
    const v = await ctx.form({ title: ctx.t('monde.tm.choose'), intro: `<p class="hint">${esc(ctx.t('monde.tm.chooseIntro'))}</p>`, fields: [
      { id: 'sky', label: ctx.t('monde.tm.sky'), type: 'select', value: cur.sky, options: ['clear', 'cloudy', 'overcast', 'fog'].map((k) => [k, ctx.t('tm.sky.' + k)]) },
      { id: 'precip', label: ctx.t('monde.tm.precip'), type: 'select', value: cur.precip ? `${cur.precip.kind}:${cur.precip.level}` : '', options: PRECIPS },
      { id: 'wind', label: ctx.t('monde.tm.wind'), type: 'select', value: cur.wind, options: ['calm', 'breeze', 'windy', 'strong'].map((k) => [k, ctx.t('tm.wind.' + k)]) },
      { id: 'temp', label: ctx.t('monde.tm.temp'), type: 'select', value: String(cur.temp ?? 3), options: ['frigid', 'freezing', 'cold', 'cool', 'mild', 'warm', 'hot'].map((k, i) => [String(i), ctx.t('tm.temp.' + k)]) }] });
    if (!v) return;
    const [kind, level] = String(v.precip || '').split(':');
    const precip = kind && level ? { kind, level } : null;
    const w = { day: s.today, temp: Math.max(0, Math.min(6, Number(v.temp) || 0)), sky: precip ? 'overcast' : ['clear', 'cloudy', 'overcast', 'fog'].includes(v.sky) ? v.sky : 'clear', precip, wind: ['calm', 'breeze', 'windy', 'strong'].includes(v.wind) ? v.wind : 'calm', chosen: true };
    await save(ctx, { clock: { ...s.clock, weather: w } }, { undo: ctx.t('monde.tm.undo') });
    ctx.announce(ctx.t('monde.tm.chosen', { w: weatherText(ctx, w) }));
  }),
  'tm-light': async (el, ctx) => {
    const kind = el.dataset.kind;
    if (!LIGHTS[kind]) return;
    const v = await ctx.form({ title: ctx.t('tm.lightTitle', { name: ctx.termText(...LIGHT_NAMES[kind]), v: fmtSpan(LIGHTS[kind].min, ctx.lang) }), ok: ctx.t('tm.lightOk'), fields: [{ ...whoField(ctx), autofocus: true }] });
    if (v) await addTracker(ctx, { kind, who: v.who, min: LIGHTS[kind].min });
  },
  'tm-spell': async (el, ctx) => {
    const data = ctx.store.get(refKey('srd-sorts.json')) || [];
    const hb = (ctx.store.get(ctx.path('/homebrew'))?.items || []).filter((x) => x.kind === 'sort' && x.published).map((x) => ({ ...x.data, id: x.data?.id || x.id }));
    const spells = [...hb, ...(Array.isArray(data) ? data : data?.items || [])].map((x) => ({ ...x, d: spellMinutes(x.dur, x.conc) })).filter((x) => x.d);
    const label = (x) => ctx.termText(x.n, x.fr);
    const v = await ctx.form({ title: ctx.t('tm.spellTitle'), ok: ctx.t('tm.lightOk'), fields: [
      { id: 'spell', label: ctx.t('tm.spellL'), type: 'text', required: true, autofocus: true, placeholder: ctx.t('tm.spellPh'), hint: ctx.t('tm.spellHint') }, whoField(ctx)],
      onMount: (sh) => {
        const input = (sh?.el || sh)?.querySelector?.('#f-spell');
        if (!input) return;
        const dl = document.createElement('datalist');
        dl.id = 'tm-spells';
        dl.innerHTML = spells.map((x) => `<option value="${esc(label(x))}"></option>`).join('');
        input.setAttribute('list', 'tm-spells');
        input.after(dl);
      },
      validate: (x) => (findSpell(spells, x.spell, label) ? '' : ctx.t('tm.spellBad')) });
    if (!v) return;
    const sp = findSpell(spells, v.spell, label);
    if (sp) await addTracker(ctx, { kind: 'spell', label: label(sp), ref: sp.id, conc: sp.d.conc, who: v.who, min: sp.d.min });
  },
  'tm-custom': async (el, ctx) => {
    const v = await ctx.form({ title: ctx.t('tm.customTitle'), ok: ctx.t('tm.lightOk'), fields: [
      { id: 'label', label: ctx.t('tm.customL'), type: 'text', maxlength: 80, required: true, autofocus: true, placeholder: ctx.t('tm.customPh') },
      { id: 'dur', label: ctx.t('tm.howLong'), type: 'text', required: true, placeholder: ctx.t('tm.howLongPh') }, whoField(ctx)],
      validate: (x) => (parseDuration(x.dur) ? '' : ctx.t('tm.durBad')) });
    if (v) await addTracker(ctx, { kind: 'custom', label: v.label, who: v.who, min: Math.max(1, Math.round(parseDuration(v.dur) / 60000)) });
  },
  'tm-rm': (el, ctx) => withClock(ctx, (s) => save(ctx, { clock: { ...s.clock, trackers: s.clock.trackers.filter((x) => x.id !== el.dataset.id) } }, { undo: ctx.t('tm.undoRm') })),
  'tm-clear': (el, ctx) => withClock(ctx, (s) => save(ctx, { clock: { ...s.clock, trackers: s.clock.trackers.filter((x) => Number(x.end) > s.now) } }, { undo: ctx.t('tm.undoRm') })),
};

// ------------------------------------------------------------ sorts de la version (durées)
const norm = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
function findSpell(spells, q, label) {
  const k = norm(q);
  if (!k) return null;
  return spells.find((x) => norm(label(x)) === k || norm(x.n) === k || norm(x.fr) === k) || null;
}

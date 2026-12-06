/* Outils de table de l'écran du MJ (panneau « Outils ») : minuteur, monnaie, compteurs.
   - Minuteur : un par campagne, gardé dans ce navigateur (localStorage « gdg.mjTimer.<campagne> ») ; il continue quand le
     MJ change d'écran ou recharge la page et sonne à la fin (message, son si « Sonnerie » est cochée, même quand les sons
     de l'appli sont coupés, vibration). L'horloge se met à jour seule, sans redessiner l'écran.
   - Monnaie : total d'un tas de pièces, valeur dans chaque pièce, le moins de pièces, partage entre les joueurs du soir,
     poids. Rien n'est enregistré.
   - Horloges (2.4, M7) : horloges à segments et événements programmés dans le temps de jeu (_horloges.js).
   - Compteurs : les compteurs du MJ (entrées « counter » privées, les mêmes que Objectifs → Compteurs) : − / +, remise à
     la valeur de départ, suppression annulable.
   Logique pure dans _mj-outils-logic.js. */
import {
  COINS, cleanCoins, coinsCp, coinWeightLb, inCoin, breakdown, split,
  TIMER_PRESETS, newTimer, remainingMs, isRunning, isDone, startTimer, pauseTimer, addTime, resetTimer, progress, fmtClock, parseDuration,
} from './_mj-outils-logic.js';
import { cpStr, moneyStr } from '../../../shared/rules/index.js';
import { COINS as COIN_TERMS } from '../../../shared/i18n-terms.js';
import { fmtWeight } from './_g1-logic.js';
import { remember, createEntry, counterStep, counterValue, refreshEntries } from './_espace.js';
import { useParty } from './_mj-pj.js';
import { app } from '../core/app.js';
import { toast } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { play } from '../core/sound.js';
import { esc } from '../core/util.js';
import { clocksTab, clocksActions, clocksForms } from './_horloges.js'; // 2.4 (M7) : horloges et événements programmés

const TABS = ['timer', 'coins', 'counters', 'clocks'];
const TAB_ICON = { timer: 'hourglass', coins: 'coin', counters: 'tally', clocks: 'clock' };

// ------------------------------------------------------------ minuteur (état local, sonnerie planifiée)
const PREFIX = 'gdg.mjTimer.';
const TIMERS = new Map(); // cid → minuteur
const ENDS = new Map(); // cid → setTimeout de la sonnerie
const hasStorage = () => typeof localStorage !== 'undefined';
function load(cid) {
  if (!TIMERS.has(cid)) {
    let v = null;
    try { v = hasStorage() ? JSON.parse(localStorage.getItem(PREFIX + cid) || 'null') : null; } catch (e) { v = null; }
    TIMERS.set(cid, v && typeof v === 'object' && Number(v.dur) > 0 ? v : null);
  }
  return TIMERS.get(cid);
}
function save(cid, tm) {
  TIMERS.set(cid, tm);
  try { if (hasStorage()) { if (tm) localStorage.setItem(PREFIX + cid, JSON.stringify(tm)); else localStorage.removeItem(PREFIX + cid); } } catch (e) { /* stockage plein ou interdit */ }
  schedule(cid);
}
function schedule(cid) {
  clearTimeout(ENDS.get(cid));
  ENDS.delete(cid);
  const tm = load(cid);
  if (isRunning(tm)) ENDS.set(cid, setTimeout(() => ring(cid), Math.min(remainingMs(tm), 2 ** 31 - 1) + 30));
}
function ring(cid, quiet = false) {
  ENDS.delete(cid);
  const tm = load(cid);
  if (!tm || !isDone(tm) || tm.rang === tm.end) return;
  save(cid, { ...tm, rang: tm.end });
  if (!quiet) {
    if (tm.sound !== false) play('bell', { force: true });
    try { navigator.vibrate?.([220, 120, 220]); } catch (e) { /* pas de vibreur */ }
    toast(tm.label ? t('mjt.doneL', { label: tm.label }) : t('mjt.done'), { type: 'warn', ms: 15000 });
  }
  app.render?.();
}
// au chargement : minuteurs restés en marche (page rechargée) ; fini depuis plus d'une minute, il ne sonne plus
if (hasStorage()) {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(PREFIX)) continue;
      const cid = k.slice(PREFIX.length);
      const tm = load(cid);
      if (isRunning(tm)) schedule(cid);
      else if (tm?.end && tm.rang !== tm.end) setTimeout(() => ring(cid, Date.now() - tm.end > 60000), 1500);
    }
  } catch (e) { /* stockage interdit */ }
}
let tick = null;
/** Horloge et barre mises à jour quatre fois par seconde tant que le minuteur tourne et reste affiché. */
function ensureTick() {
  if (tick || typeof document === 'undefined') return;
  tick = setInterval(() => {
    const el = document.querySelector('[data-mjt-clock]');
    const tm = el ? load(el.dataset.mjtClock) : null;
    if (!el || !isRunning(tm)) { clearInterval(tick); tick = null; if (el) app.render?.(); return; }
    const now = Date.now();
    el.textContent = fmtClock(remainingMs(tm, now));
    const bar = document.querySelector('[data-mjt-bar]');
    if (bar) bar.style.width = `${Math.round(progress(tm, now) * 1000) / 10}%`;
  }, 250);
}

function timerHtml(ctx) {
  const { th, icon } = ctx;
  const tm = load(ctx.cid);
  const now = Date.now();
  const run = isRunning(tm, now), done = isDone(tm, now);
  if (run) queueMicrotask(ensureTick);
  const go = !tm ? '' : run ? ['pause', 'mjt.pause'] : done ? ['refresh', 'mjt.again'] : remainingMs(tm, now) < tm.dur ? ['play', 'mjt.resume'] : ['play', 'mjt.start'];
  const presets = TIMER_PRESETS.map((s) => `<button type="button" class="chip" data-a="mjt-set" data-ms="${s * 1000}">${th(s < 60 ? 'mjt.sec' : 'mjt.min', { n: s < 60 ? s : s / 60 })}</button>`).join('');
  return `<div class="mjt-timer" data-key="mjt-timer">
    <div class="mjt-face${run ? ' run' : ''}${done ? ' done' : ''}">
      <b class="mjt-clock num" role="timer" data-mjt-clock="${esc(ctx.cid)}" data-key="mjt-clock">${fmtClock(remainingMs(tm, now))}</b>
      <span class="mjt-state small muted" data-key="mjt-state">${tm?.label ? esc(tm.label) + ' · ' : ''}${th(!tm ? 'mjt.unset' : run ? 'mjt.running' : done ? 'mjt.over' : 'mjt.paused')}</span>
      <span class="mjt-bar" aria-hidden="true"><i data-mjt-bar style="width:${Math.round(progress(tm, now) * 1000) / 10}%"></i></span>
    </div>
    <div class="row wrap mjt-btns">
      ${go ? `<button type="button" class="btn primary" data-a="mjt-go">${icon(go[0])}<span>${th(go[1])}</span></button>` : ''}
      <button type="button" class="btn" data-a="mjt-add" data-ms="60000"${tm ? '' : ' disabled'}>${icon('plus')}<span>${th('mjt.plus1')}</span></button>
      <button type="button" class="btn ghost" data-a="mjt-reset"${tm ? '' : ' disabled'}>${icon('undo')}<span>${th('mjt.reset')}</span></button>
    </div>
    <div class="row wrap mjt-presets" role="group" aria-label="${th('mjt.presets')}">${presets}</div>
    <form class="row wrap mjt-custom" data-form="mjt-custom" novalidate>
      <div class="field"><label for="mjt-dur">${th('mjt.dur')}</label><input id="mjt-dur" name="dur" type="text" inputmode="text" maxlength="20" placeholder="${th('mjt.durPh')}" autocomplete="off" data-keep="1" required></div>
      <div class="field grow"><label for="mjt-label">${th('mjt.label')}</label><input id="mjt-label" name="label" type="text" maxlength="80" placeholder="${th('mjt.labelPh')}" autocomplete="off" data-keep="1"></div>
      <button type="submit" class="btn">${icon('hourglass')}<span>${th('mjt.launch')}</span></button>
    </form>
    <label class="check small"><input type="checkbox" data-a="mjt-sound"${(tm?.sound ?? ctx.ui.mjtSound) === false ? '' : ' checked'}><span>${th('mjt.sound')}</span></label>
  </div>`;
}

// ------------------------------------------------------------ monnaie
const abbr = (ctx, c) => COIN_TERMS.find((x) => x.id === c)?.[ctx.lang === 'en' ? 'en' : 'fr'] || c;
const coinName = (ctx, c) => COIN_TERMS.find((x) => x.id === c)?.name?.[ctx.lang === 'en' ? 'en' : 'fr'] || c;
const num = (ctx, v) => ctx.fmtNum(v);
function coinsHtml(ctx) {
  const { th, icon } = ctx;
  const party = useParty(ctx).list || [];
  const raw = Object.fromEntries(COINS.map((c) => [c, ctx.ui['mjtc_' + c] ?? '']));
  const pile = cleanCoins(raw);
  const total = coinsCp(pile);
  const n = Math.max(1, Math.min(100, Math.floor(Number(ctx.ui.mjtc_n || party.length || 1)) || 1));
  const share = split(total, n);
  const lang = ctx.lang === 'en' ? 'en' : 'fr';
  const inputs = COINS.map((c) => `<div class="field mjt-coin"><label for="mjtc-${c}" title="${esc(coinName(ctx, c))}">${esc(abbr(ctx, c))}</label><input id="mjtc-${c}" type="number" min="0" step="1" inputmode="numeric" data-bind="mjtc_${c}" value="${esc(raw[c])}" aria-label="${esc(coinName(ctx, c))}"></div>`).join('');
  const each = COINS.filter((c) => c !== 'ep').map((c) => `<span class="pill line" data-key="mjtc-in-${c}">${esc(num(ctx, inCoin(total, c)))} ${esc(abbr(ctx, c))}</span>`).join('');
  const res = total ? `<dl class="mjt-res" data-key="mjtc-res" aria-live="polite">
      <dt>${th('mjt.c.total')}</dt><dd><b data-key="mjtc-total">${esc(cpStr(total, lang))}</b></dd>
      <dt>${th('mjt.c.fewest')}</dt><dd data-key="mjtc-fewest">${esc(moneyStr(breakdown(total), lang))}</dd>
      <dt>${th('mjt.c.inEach')}</dt><dd class="row wrap">${each}</dd>
      ${share.n > 1 ? `<dt>${th('mjt.c.share', { n: share.n })}</dt><dd data-key="mjtc-share">${th('mjt.c.each', { v: cpStr(share.each, lang) })}${share.rest ? ` · ${th('mjt.c.rest', { v: cpStr(share.rest, lang) })}` : ''}</dd>` : ''}
      <dt>${th('mjt.c.weight')}</dt><dd data-key="mjtc-weight">${esc(fmtWeight(coinWeightLb(pile), lang))}</dd>
    </dl>` : `<p class="muted small">${th('mjt.c.empty')}</p>`;
  return `<div class="mjt-coins" data-key="mjt-coins">
    <div class="mjt-coin-in">${inputs}</div>
    <div class="row wrap mjt-coin-opts"><div class="field mjt-n"><label for="mjtc-n">${th('mjt.c.splitL')}</label><input id="mjtc-n" type="number" min="1" max="100" step="1" inputmode="numeric" data-bind="mjtc_n" value="${esc(ctx.ui.mjtc_n ?? (party.length || 1))}"></div>
      <button type="button" class="btn ghost sm" data-a="mjtc-clear"${total ? '' : ' disabled'}>${icon('x')}<span>${th('mjt.c.clear')}</span></button></div>
    ${res}
    <p class="xsmall muted">${th('mjt.c.hint')}</p>
  </div>`;
}

// ------------------------------------------------------------ compteurs
export const COUNTERS_KEY = (ctx) => ctx.path('/entries?type=counter&owner=me&limit=100');
const startOf = (e) => (Number.isFinite(Number(e.data?.start)) ? Number(e.data.start) : 0);
function countersHtml(ctx) {
  const { th, icon } = ctx;
  const q = ctx.use(COUNTERS_KEY(ctx));
  let list = '';
  if (q.loading && !q.data) list = '<span class="skel"></span>';
  else if (q.error) list = `<p class="bad small">${esc(q.error.message)}</p>`;
  else {
    const items = (q.data?.items || []).filter((e) => !e.deletedAt);
    list = items.length ? `<ul class="list mjt-counters">${items.map((e) => {
      remember(e);
      const v = counterValue(e);
      const step = Number(e.data?.step) || 1;
      return `<li data-key="mjc-${esc(e.id)}"><span class="grow mjt-ct">${esc(e.title)}${step > 1 ? ` <small class="muted">${th('espace.counter.step', { n: step })}</small>` : ''}</span>
        <span class="mjt-cc"><button type="button" class="iconbtn bordered" data-a="esp-counter" data-id="${esc(e.id)}" data-d="-1" aria-label="${th('espace.counter.less', { title: e.title })}">${icon('minus')}</button>
        <b class="num mjt-cv" aria-live="polite" data-key="mjcv-${esc(e.id)}">${num(ctx, v)}</b>
        <button type="button" class="iconbtn bordered" data-a="esp-counter" data-id="${esc(e.id)}" data-d="1" aria-label="${th('espace.counter.more', { title: e.title })}">${icon('plus')}</button></span>
        <span class="row nowrap"><button type="button" class="iconbtn sm" data-a="mjc-reset" data-id="${esc(e.id)}" aria-label="${th('mjt.k.reset', { title: e.title, n: startOf(e) })}" title="${th('mjt.k.reset', { title: e.title, n: startOf(e) })}"${v === startOf(e) ? ' disabled' : ''}>${icon('undo')}</button>
        <button type="button" class="iconbtn sm" data-a="mjc-del" data-id="${esc(e.id)}" aria-label="${th('mjt.k.del', { title: e.title })}">${icon('trash')}</button></span></li>`;
    }).join('')}</ul>` : `<p class="muted small" data-key="mjc-none">${th('mjt.k.none')}</p>`;
  }
  return `<div class="mjt-kounters" data-key="mjt-counters">${list}
    <form class="row wrap mjt-cadd" data-form="mjc-new">
      <div class="field grow"><label for="mjc-title">${th('espace.counter.name')}</label><input id="mjc-title" name="title" type="text" maxlength="120" placeholder="${th('mjt.k.namePh')}" autocomplete="off" data-keep="1" required></div>
      <div class="field mjt-n"><label for="mjc-start">${th('espace.counter.start')}</label><input id="mjc-start" name="value" type="number" inputmode="numeric" value="0" step="1"></div>
      <div class="field mjt-n"><label for="mjc-step">${th('espace.counter.stepLabel')}</label><input id="mjc-step" name="step" type="number" inputmode="numeric" min="1" value="1" step="1"></div>
      <button type="submit" class="btn">${icon('plus')}<span>${th('dash.add')}</span></button>
    </form>
    <p class="xsmall muted">${th('mjt.k.hint')}</p></div>`;
}

// ------------------------------------------------------------ panneau
export function outilsBody(ctx) {
  const { th, icon } = ctx;
  const tab = TABS.includes(ctx.ui.mjtTab) ? ctx.ui.mjtTab : 'timer';
  const seg = `<div class="mjt-tabs-w"><div class="seg full mjt-tabs" role="radiogroup" aria-label="${th('mjt.title')}" data-key="mjt-tabs">${TABS.map((x) => `<label><input type="radio" name="mjt-tab" value="${x}" data-a="mjt-tab"${x === tab ? ' checked' : ''}><span>${icon(TAB_ICON[x])}${th('mjt.tab.' + x)}</span></label>`).join('')}</div></div>`;
  return `${seg}${tab === 'coins' ? coinsHtml(ctx) : tab === 'counters' ? countersHtml(ctx) : tab === 'clocks' ? clocksTab(ctx) : timerHtml(ctx)}`;
}

const setTimer = (ctx, f) => { const tm = f(load(ctx.cid)); save(ctx.cid, tm); ctx.render(); };
/** Sonnerie voulue : réglage du minuteur en cours, sinon la case cochée (cochée par défaut). */
const soundOn = (ctx) => (load(ctx.cid)?.sound ?? ctx.ui.mjtSound) !== false;
export const outilsActions = {
  ...clocksActions,
  'mjt-tab': (el, ctx) => ctx.set({ mjtTab: el.value }),
  'mjt-set': (el, ctx) => {
    const sound = soundOn(ctx);
    setTimer(ctx, () => startTimer({ ...newTimer(Number(el.dataset.ms)), sound }));
    ctx.play('tap');
  },
  'mjt-go': (el, ctx) => {
    const tm = load(ctx.cid);
    if (!tm) return;
    setTimer(ctx, (x) => (isRunning(x) ? pauseTimer(x) : startTimer(isDone(x) ? resetTimer(x) : x)));
    ctx.play('tap');
  },
  'mjt-add': (el, ctx) => setTimer(ctx, (x) => addTime(x, Number(el.dataset.ms) || 60000)),
  'mjt-reset': (el, ctx) => setTimer(ctx, (x) => resetTimer(x)),
  'mjt-sound': (el, ctx) => {
    ctx.ui.mjtSound = el.checked;
    const tm = load(ctx.cid);
    if (tm) save(ctx.cid, { ...tm, sound: el.checked });
  },
  'mjtc-clear': (el, ctx) => {
    for (const c of COINS) ctx.ui['mjtc_' + c] = '';
    for (const input of document.querySelectorAll('.mjt-coin input')) input.value = '';
    ctx.render();
    document.getElementById('mjtc-pp')?.focus();
  },
  'mjc-reset': async (el, ctx) => {
    const e = (ctx.store.get(COUNTERS_KEY(ctx))?.items || []).find((x) => x.id === el.dataset.id);
    if (e) counterStep(ctx, e, 0, { to: startOf(e) });
  },
  'mjc-del': async (el, ctx) => {
    const e = (ctx.store.get(COUNTERS_KEY(ctx))?.items || []).find((x) => x.id === el.dataset.id);
    if (!e) return;
    await ctx.api.del(ctx.path(`/entries/${e.id}`), { queue: false });
    ctx.store.invalidate(COUNTERS_KEY(ctx));
    refreshEntries(ctx);
    ctx.toast(ctx.t('mjt.k.deleted', { title: e.title }), { action: { label: ctx.t('undo.short'), run: async () => { await ctx.api.post(ctx.path(`/entries/${e.id}/restore`), {}, { queue: false }); ctx.store.invalidate(COUNTERS_KEY(ctx)); refreshEntries(ctx); } } });
  },
};
export const outilsForms = {
  ...clocksForms,
  'mjt-custom': (form, ctx, v) => {
    const ms = parseDuration(v.dur);
    if (!ms) { ctx.toast(ctx.t('mjt.durBad'), { type: 'warn' }); form.querySelector('#mjt-dur')?.focus(); return; }
    const sound = soundOn(ctx);
    setTimer(ctx, () => startTimer({ ...newTimer(ms, String(v.label || '').trim()), sound }));
    form.reset();
    ctx.play('tap');
  },
  'mjc-new': async (form, ctx, v) => {
    const title = String(v.title || '').trim();
    if (!title) return;
    const value = Math.round(Number(v.value) || 0);
    const res = await createEntry(ctx, { type: 'counter', title, body: '', data: { value, step: Math.max(1, Math.round(Number(v.step) || 1)), start: value } }, { visibility: 'private' });
    if (res?.id) { ctx.store.invalidate(COUNTERS_KEY(ctx)); form.reset(); form.querySelector('#mjc-title')?.focus(); }
  },
};

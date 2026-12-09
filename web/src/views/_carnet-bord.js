/* Carnet de bord du MJ (3.2, lot 10, MJ7) et alerte douce des projecteurs (MJ8) côté client : panneau « Carnet de
   bord » de l'écran du MJ (chronomètre de la session, marques rapides, promesse à un joueur, « a brillé »), bloc « Du
   carnet de bord » du plan de session (marques ouvertes des sessions passées : ajouter au plan, fait).
   Le serveur garde le carnet pour les MJ de la campagne seulement (services/carnetbord.js) ; rien n'est montré aux
   joueurs ni à l'écran de table. */
import { esc } from '../core/util.js';
import { t, th } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { store } from '../core/store.js';
import { registerGlobalActions } from '../core/actions.js';
import { isGm } from './_mj.js'; // et les icônes du MJ (mjLogbook, mjSpot)
import { LOG_LIMITS, CARRIED_KINDS, clockText, carriedItems } from '../../../shared/carnet-bord.js';

export const logbookKey = (ctx) => ctx.path('/logbook');
export const spotKey = (ctx, n = 4) => ctx.path(`/spotlight?sessions=${n}`);
const QUICK = ['resume', 'idea', 'promise', 'shine'];
const KIND_ICON = { resume: 'undo', idea: 'spark', promise: 'heart', shine: 'star', note: 'note' };

// ------------------------------------------------------------ chronomètre (une horloge par page, chaque seconde)
/** Dernier relevé du serveur par session : { elapsed, server, seenAt } (le temps qui passe est compté ici). */
const seen = new Map();
function clockNow(v) {
  if (!v?.clock || !v.session) return null;
  const k = v.session.id;
  const prev = seen.get(k);
  if (!prev || prev.server !== v.now) seen.set(k, { elapsed: v.clock.elapsed, server: v.now, seenAt: Date.now() });
  const s = seen.get(k);
  return v.clock.running ? s.elapsed + Math.max(0, Math.round((Date.now() - s.seenAt) / 1000)) : v.clock.elapsed;
}
let ticking = false;
function startTicker() {
  if (ticking || typeof document === 'undefined') return;
  ticking = true;
  setInterval(() => {
    for (const el of document.querySelectorAll('[data-lgb-clock]')) {
      const s = seen.get(el.dataset.lgbClock);
      if (!s || el.dataset.lgbRunning !== '1') continue;
      el.textContent = clockText(s.elapsed + Math.max(0, Math.round((Date.now() - s.seenAt) / 1000)));
    }
  }, 1000);
}

// ------------------------------------------------------------ morceaux
const kindLabel = (k) => t('lgb.k.' + k);
function itemLine(ctx, x, { plan = null } = {}) {
  const id = esc(x.id);
  const label = x.text || kindLabel(x.kind);
  const who = x.userName ? `<span class="small">${th('lgb.for', { name: x.characterName ? `${x.characterName} (${x.userName})` : x.userName })}</span>` : '';
  const when = x.elapsed != null ? `<span class="small muted num">${th('lgb.at', { t: clockText(x.elapsed) })}</span>` : '';
  const from = plan && x.sessionTitle ? `<span class="small muted">${th('lgb.fromSession', { title: x.sessionTitle })}</span>` : '';
  const inPlan = plan && x.planId === plan.id ? `<span class="pill ok">${th('lgb.inPlan')}</span>` : '';
  const open = x.status === 'open';
  const acts = [
    plan && open && x.planId !== plan.id ? `<button type="button" class="btn sm" data-a="lgb-to-plan" data-id="${id}" data-plan="${esc(plan.id)}" aria-label="${esc(t('lgb.toPlanA', { text: label }))}">${icon('plus')}<span>${th('lgb.toPlan')}</span></button>` : '',
    open && x.kind !== 'shine' && x.kind !== 'note' ? `<button type="button" class="btn sm ghost" data-a="lgb-done" data-id="${id}" aria-label="${esc(t('lgb.doneA', { text: label }))}">${icon('check')}<span>${th('lgb.done')}</span></button>` : '',
    !open && (x.kind === 'resume' || x.kind === 'idea' || x.kind === 'promise') ? `<button type="button" class="btn sm ghost" data-a="lgb-reopen" data-id="${id}">${icon('undo')}<span>${th('lgb.reopen')}</span></button>` : '',
    `<button type="button" class="iconbtn" data-a="lgb-del" data-id="${id}" aria-label="${esc(t('lgb.delA', { text: label }))}">${icon('trash')}</button>`,
  ].join('');
  return `<li class="lgb-item lgb-${esc(x.kind)}${open || !CARRIED_KINDS.includes(x.kind) ? '' : ' lgb-closed'}" data-key="lg-${id}">
    <span class="lgb-k" title="${esc(kindLabel(x.kind))}">${icon(KIND_ICON[x.kind] || 'note')}<span class="sr">${th('lgb.k.' + x.kind)}</span></span>
    <span class="grow lgb-body"><span class="t">${x.text ? esc(x.text) : th('lgb.k.' + x.kind)}</span><span class="lgb-meta">${[who, when, from, inPlan].filter(Boolean).join(' ')}</span></span>
    <span class="row nowrap lgb-acts">${acts}</span></li>`;
}

/** Ligne d'alerte douce des projecteurs (MJ seulement ; rien sans alerte). */
export function spotAlertHtml(ctx) {
  const q = ctx.use(spotKey(ctx));
  const alerts = q.data?.alerts || [];
  if (!alerts.length) return '';
  return `<div class="banner lgb-spot" data-key="spot-alert" role="note">${icon('mjSpot')}<span class="grow">${alerts.map((a) => th('spot.alert', { name: a.name, n: a.streak })).join('<br>')}</span><a class="btn sm ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'projecteurs' }))}">${th('spot.see')}</a></div>`;
}

/** Panneau « Carnet de bord » (écran du MJ). */
export function logbookPanel(ctx) {
  if (!isGm(ctx)) return '';
  const q = ctx.use(logbookKey(ctx));
  if (q.loading && !q.data) return '<span class="skel"></span><span class="skel"></span>';
  if (q.error) return `<p class="bad">${esc(q.error.message)}</p>`;
  const v = q.data;
  startTicker();
  const s = v.session;
  const live = s?.status === 'live';
  const sec = clockNow(v);
  const clock = s ? `<p class="lgb-clock row between nowrap" data-key="clock"><span class="grow lgb-st">${esc(s.title)}${live ? '' : ` <span class="pill line">${th('lgb.ended')}</span>`}${v.clock?.paused ? ` <span class="pill warn">${th('lgb.paused')}</span>` : ''}</span>
      <span class="num lgb-time" role="timer" aria-label="${th('lgb.clockA')}" data-lgb-clock="${esc(s.id)}" data-lgb-running="${v.clock?.running ? 1 : 0}">${sec == null ? '—' : esc(clockText(sec))}</span></p>` : '';
  const archived = !!ctx.campaign?.archivedAt;
  const players = v.players || [];
  const form = archived ? '' : `<div class="lgb-form" data-key="form">
      <label class="field full"><span class="sr">${th('lgb.text')}</span><input type="text" name="lgb-text" maxlength="${LOG_LIMITS.text}" placeholder="${esc(t('lgb.textPh'))}" aria-label="${esc(t('lgb.text'))}" autocomplete="off"></label>
      ${players.length ? `<label class="field full lgb-who"><span class="small">${th('lgb.who')}</span><select name="lgb-who"><option value="">${th('lgb.nobody')}</option>${players.map((p) => `<option value="u:${esc(p.id)}">${esc(p.name)}</option>${(p.characters || []).map((c) => `<option value="c:${esc(c.id)}">— ${esc(c.name)} (${esc(p.name)})</option>`).join('')}`).join('')}</select></label>` : ''}
      <div class="lgb-quick" role="group" aria-label="${th('lgb.quick')}">${QUICK.map((k) => `<button type="button" class="btn sm lgb-b-${k}" data-a="lgb-add" data-kind="${k}">${icon(KIND_ICON[k])}<span>${th('lgb.k.' + k)}</span></button>`).join('')}</div></div>`;
  const items = v.items || [];
  const list = items.length ? `<ul class="list lgb-list" data-key="items" aria-label="${th('lgb.items')}">${items.slice(0, 8).map((x) => itemLine(ctx, x)).join('')}</ul>` : `<p class="small muted" data-key="none">${th(s ? 'lgb.none' : 'lgb.noSession')}</p>`;
  const carried = carriedItems(v.carried || [], s?.id || null);
  const carriedLine = carried.length ? `<p class="small lgb-carried" data-key="carried">${icon('undo')} <a href="${esc(ctx.href({ cid: ctx.cid, view: 'scenes' }))}">${th('lgb.carriedN', { n: carried.length })}</a></p>` : '';
  return `<div class="lgb" data-key="lgb">${spotAlertHtml(ctx)}${clock}${form}${list}${carriedLine}<p class="hint small">${icon('lock')} ${th('lgb.private')}</p></div>`;
}

/** Bloc « Du carnet de bord » d'un plan de session : marques ouvertes reprises (ajouter au plan, fait). */
export function carriedBlock(ctx, plan) {
  if (!isGm(ctx) || !plan) return '';
  const q = ctx.use(logbookKey(ctx));
  if (!q.data) return '';
  const list = carriedItems(q.data.carried || [], plan.session?.id || null);
  if (!list.length) return '';
  return `<section class="card lgb-plan" data-key="lgb-carried" aria-labelledby="lgb-carried-h">
    <h2 class="mj-sub" id="lgb-carried-h">${icon('mjLogbook')}${th('lgb.carriedH')}</h2>
    <p class="hint small">${th('lgb.carriedIntro')}</p>
    <ul class="list lgb-list">${list.map((x) => itemLine(ctx, x, { plan })).join('')}</ul></section>`;
}

/** Relit le carnet et les projecteurs (l'avis temps réel suivra aussi : services/carnetbord.js, aux MJ seulement). */
export const refreshLogbook = (ctx) => { store.invalidate(logbookKey(ctx)); store.invalidate(ctx.path('/spotlight')); };

registerGlobalActions({
  'lgb-add': async (el, ctx) => {
    const box = el.closest('.lgb');
    const input = box?.querySelector('input[name="lgb-text"]');
    const who = box?.querySelector('select[name="lgb-who"]')?.value || '';
    const kind = el.dataset.kind;
    const text = (input?.value || '').trim();
    if (kind === 'shine' && !who) { ctx.toast(t('lgb.needWho'), { type: 'warn' }); box?.querySelector('select[name="lgb-who"]')?.focus(); return; }
    if (kind !== 'shine' && !text) { ctx.toast(t('lgb.needText'), { type: 'warn' }); input?.focus(); return; }
    const body = { kind, text };
    if (who.startsWith('u:')) body.userId = who.slice(2);
    if (who.startsWith('c:')) body.characterId = who.slice(2);
    el.disabled = true;
    try {
      await ctx.api.post(logbookKey(ctx), body, { queue: false, label: 'logbook' });
      if (input) input.value = '';
      const sel = box?.querySelector('select[name="lgb-who"]');
      if (sel) sel.value = '';
      refreshLogbook(ctx);
      ctx.announce(t('lgb.added', { kind: kindLabel(kind) }));
    } finally { if (el.isConnected) el.disabled = false; }
  },
  'lgb-done': async (el, ctx) => { await ctx.api.patch(ctx.path(`/logbook/${encodeURIComponent(el.dataset.id)}`), { status: 'done' }, { queue: false, label: 'logbook' }); refreshLogbook(ctx); },
  'lgb-reopen': async (el, ctx) => { await ctx.api.patch(ctx.path(`/logbook/${encodeURIComponent(el.dataset.id)}`), { status: 'open' }, { queue: false, label: 'logbook' }); refreshLogbook(ctx); },
  'lgb-del': async (el, ctx) => {
    await ctx.api.del(ctx.path(`/logbook/${encodeURIComponent(el.dataset.id)}`), { queue: false, label: 'logbook' });
    refreshLogbook(ctx);
    ctx.toast(t('lgb.deleted'));
  },
});

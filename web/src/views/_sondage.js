/* Sondage éclair à la table (2.8, J8) : « Le pont ou la forêt ? », vote d'un toucher, résultat sur l'écran de table.
   - Poser (tout membre sauf un invité, pendant la soirée en cours) : feuille « Poser un sondage » (question, 2 à 6
     réponses, « Oui / Non » d'un geste, durée 30 s / 1 min / 2 min / à la main, vote secret ou à main levée).
   - Voter : grosses réponses dans la carte du sondage (mode Soirée, accueil pendant la soirée, écran du MJ, fil de la
     séance) et bandeau « Sondage » partout ailleurs dans la campagne tant que l'on n'a pas voté ; vote modifiable
     jusqu'à la fin, résultats en direct (temps réel des entrées), compte à rebours.
   - Fermer avant l'heure, retirer : l'auteur ou le MJ. Le sondage fermé reste dans le fil de la séance.
   Le serveur décide de tout (services/polls.js, services/pollview.js) : droits, durée, vote unique, fermeture, et
   aucun nom pour un vote secret. Fichier « _ » : pas une vue.
   3.2 (lot 9, JO10) : sondage entre deux soirées (« Où va-t-on la prochaine fois ? ») : la même feuille, avec une date de
   fin au lieu d'une durée (seul choix sans soirée en cours) ; carte « Sondages entre deux sessions » de l'accueil
   (betweenCardHtml), ligne « Poser un sondage » de la carte « Avant / Après la session » ; date de fin au lieu du compte
   à rebours. */
import { esc } from '../core/util.js';
import { t, th, fmtDate } from '../core/i18n.js';
import { sheet, toast, announce, confirm } from '../core/dom.js';
import { icon, P } from '../core/icons.js';
import { registerGlobalActions } from '../core/actions.js';
import { api } from '../core/api.js';
import { app } from '../core/app.js';
import { store } from '../core/store.js';
import { play } from '../core/sound.js';
import { pickLive } from './_soiree-logic.js';
import { POLL_LIMITS, DURATIONS, DEFAULT_DURATION, remainingS, clockText, BETWEEN } from '../../../shared/polls.js';
import { pollSummary, presetOptions, POLL_ICONS } from './_sondage-logic.js';
import { hooks as shellHooks } from '../core/shell.js';

Object.assign(P, POLL_ICONS); // barres d'un sondage, QR code d'une invitation

/** Clé du sondage du moment (GET …/polls/current : l'ouvert, sinon le dernier fermé il y a moins de deux minutes). */
export const pollKey = (ctx) => ctx.path('/polls/current');
const pollsBase = (cid) => `/api/campaigns/${cid}/polls`;
const liveOf = (ctx) => pickLive(ctx.use(ctx.path('/sessions/live')).data?.items);
const isGuest = (ctx) => ctx.role === 'guest' || !ctx.role;

/** Sondage du moment de la soirée en cours (null sans soirée ni sondage). */
export function usePoll(ctx) {
  if (!liveOf(ctx)) return null;
  return ctx.use(pollKey(ctx)).data?.poll || null;
}
/** Peut-on poser un sondage ici ? (soirée en cours, pas un invité) */
export const canAsk = (ctx) => !isGuest(ctx) && !!liveOf(ctx);

// ------------------------------------------------------------ compte à rebours (un seul minuteur pour la page)
// Décalage d'horloge : l'heure du serveur (p.now) moins celle de l'appareil, noté à la réception de chaque réponse.
const skews = new WeakMap();
const skewOf = (p) => {
  if (!p || typeof p !== 'object') return 0;
  if (!skews.has(p)) { const s = Date.parse(p.now || '') - Date.now(); skews.set(p, Number.isFinite(s) && Math.abs(s) < 864e5 ? s : 0); }
  return skews.get(p);
};
let ticker = null;
function tick() {
  const els = typeof document !== 'undefined' ? document.querySelectorAll('[data-poll-end], [data-poll-gone]') : [];
  if (!els.length) { clearInterval(ticker); ticker = null; return; }
  for (const el of els) {
    const now = Date.now() + (Number(el.dataset.pollSkew) || 0);
    if (el.dataset.pollEnd) {
      const s = remainingS(el.dataset.pollEnd, now) ?? 0;
      const txt = clockText(s);
      if (el.textContent !== txt) el.textContent = txt;
      el.classList.toggle('pl-soon', s <= 10);
      // l'heure est passée : le serveur ferme (minuterie) et prévient ; relecture de secours un peu après
      if (s === 0 && !el.dataset.pollAsked) { el.dataset.pollAsked = '1'; const k = el.dataset.pollKey; if (k) setTimeout(() => store.invalidate(k, { exact: true }), 1500); }
    }
    if (el.dataset.pollGone && !el.dataset.pollAsked && now >= Date.parse(el.dataset.pollGone)) {
      // sondage fermé depuis deux minutes : il quitte la tête du mode Soirée et l'écran de table
      el.dataset.pollAsked = '1';
      const k = el.dataset.pollKey; if (k) store.invalidate(k, { exact: true });
    }
  }
}
/** Lance le minuteur des comptes à rebours (après le rendu : il s'arrête seul quand il n'y en a plus). */
export function ensureTicker() { if (!ticker && typeof setInterval === 'function') ticker = setInterval(tick, 500); }
/** Attributs du compte à rebours d'un sondage ouvert, ou de sa disparition s'il est fermé. */
function timerAttrs(p, storeKey) {
  const sk = skewOf(p);
  const k = storeKey ? ` data-poll-key="${esc(storeKey)}"` : '';
  setTimeout(ensureTicker, 0);
  if (p.open && p.endsAt) return ` data-poll-end="${esc(p.endsAt)}" data-poll-skew="${sk}"${k}`;
  if (!p.open && p.closedAt) return ` data-poll-gone="${esc(new Date(Date.parse(p.closedAt) + POLL_LIMITS.recentS * 1000).toISOString())}" data-poll-skew="${sk}"${k}`;
  return '';
}
/** Texte du compte à rebours à l'instant (m:ss), '' pour un sondage fermé à la main. */
export function clockNow(p) { return p?.open && p.endsAt ? clockText(remainingS(p.endsAt, Date.now() + skewOf(p))) : ''; }
/** Attributs de minuterie pour l'écran de table (même minuteur). */
export const tvTimerAttrs = (p, storeKey) => timerAttrs(p, storeKey);

// ------------------------------------------------------------ carte du sondage
const labelOf = (p, n) => p.options.find((o) => o.n === n)?.label || '';
/** Ligne d'état : votes, mon vote, résultat. */
function statusHtml(ctx, p) {
  const votes = th('pl.votes', { n: p.total });
  if (p.open) {
    const mine = p.mine ? `${th('pl.mine', { label: labelOf(p, p.mine) })} · ${th('pl.change')}` : p.canVote ? th('pl.tapToVote') : isGuest(ctx) ? th('pl.watch') : '';
    return `${votes}${mine ? ` · ${mine}` : ''}`;
  }
  return `${th('pl.closed')} · ${votes} · ${esc(pollSummary(p, t))}`;
}
/** Réponses : boutons (ouvert, je peux voter) ou barres de résultat. */
function optionsHtml(ctx, p, { key }) {
  const vote = p.open && p.canVote;
  const win = new Set(p.open ? [] : p.winners || []);
  return `<ul class="pl-opts" role="list">${p.options.map((o) => {
    const on = p.mine === o.n;
    const cls = `pl-opt${on ? ' on' : ''}${win.has(o.n) ? ' pl-win' : ''}`;
    const inner = `<span class="pl-lbl">${on ? icon('check') : win.has(o.n) ? icon('star') : ''}<span>${esc(o.label)}</span></span><span class="pl-num num">${th('pl.count', { n: o.count, pct: o.pct })}</span>`;
    const voters = o.voters?.length ? `<p class="pl-voters xsmall" aria-label="${th('pl.voters', { label: o.label, list: o.voters.join(', ') })}">${esc(o.voters.join(', '))}</p>` : '';
    // 4.0 (socle-v4) : nom accessible = texte visible (réponse et compte) puis le geste, en texte masqué (axe)
    return `<li data-key="${esc(key)}-o${o.n}">${vote
      ? `<button type="button" class="${cls}" style="--pct:${Number(o.pct) || 0}%" data-a="pl-vote" data-id="${esc(p.id)}" data-n="${o.n}" aria-pressed="${on}">${inner}<span class="sr"> — ${th('pl.voteFor', { label: o.label })}</span></button>`
      : `<div class="${cls}" style="--pct:${Number(o.pct) || 0}%">${inner}</div>`}${voters}</li>`;
  }).join('')}</ul>`;
}
/** En-tête : vote secret ou à main levée, compte à rebours ou « fermé ». */
function tagsHtml(ctx, p, storeKey) {
  const mode = `<span class="pill line">${icon(p.secret ? 'eyeoff' : 'users')}${th(p.secret ? 'pl.tag.secret' : 'pl.tag.hands')}</span>`;
  // entre deux soirées (JO10) : la date de fin, pas un compte à rebours de plusieurs jours
  if (p.between) return `<span class="row pl-tags">${mode}<span class="pill${p.open ? ' brand' : ''}" data-key="pl-until">${p.open ? th('jp.pl.until', { date: fmtDate(p.endsAt, { dateStyle: 'medium', timeStyle: 'short' }) }) : th('pl.closed')}</span></span>`;
  const clock = p.open
    ? (p.endsAt ? `<span class="pill brand pl-clock num" role="timer" aria-label="${th('pl.timeLeft')}"${timerAttrs(p, storeKey)}>${esc(clockNow(p))}</span>` : `<span class="pill line">${th('pl.tag.manual')}</span>`)
    : `<span class="pill" data-key="pl-closed"${timerAttrs(p, storeKey)}>${th('pl.closed')}</span>`;
  return `<span class="row pl-tags">${mode}${clock}</span>`;
}
/**
 * Carte d'un sondage (mode Soirée, accueil, écran du MJ). o : { key (data-key), storeKey (clé à relire à la fin),
 * card (true : section .card ; false : bloc à poser dans un panneau) }.
 */
export function pollCardHtml(ctx, p, { key = 'pl-card', storeKey = '', card = true } = {}) {
  if (!p) return '';
  const tools = [
    p.canClose ? `<button type="button" class="btn sm" data-a="pl-close" data-id="${esc(p.id)}">${icon('lock')}<span>${th('pl.close')}</span></button>` : '',
    p.canRemove ? `<button type="button" class="btn sm ghost danger" data-a="pl-remove" data-id="${esc(p.id)}">${icon('trash')}<span>${th('pl.remove')}</span></button>` : '',
  ].join('');
  const body = `<p class="pl-q" id="${esc(key)}-q">${esc(p.question)}</p>${optionsHtml(ctx, p, { key })}
    <p class="small pl-status" aria-live="polite">${statusHtml(ctx, p)}</p>
    <div class="row between pl-foot"><span class="xsmall muted">${th('pl.by', { name: p.by?.name || '?' })}</span>${tools ? `<span class="row">${tools}</span>` : ''}</div>`;
  if (!card) return `<div class="pl-block${p.open ? '' : ' pl-done'}" data-key="${esc(key)}" role="group" aria-labelledby="${esc(key)}-q"><div class="row between pl-h"><b>${icon('plPoll')} ${th('pl.title')}</b>${tagsHtml(ctx, p, storeKey)}</div>${body}</div>`;
  return `<section class="card sv-card pl-card${p.open ? '' : ' pl-done'}" data-key="${esc(key)}" aria-labelledby="${esc(key)}-h">
    <div class="card-h"><h2 id="${esc(key)}-h">${icon('plPoll')}<span>${th(p.open ? 'pl.title' : 'pl.result')}</span></h2>${tagsHtml(ctx, p, storeKey)}</div>${body}</section>`;
}
/** Carte du sondage du moment ('' sans sondage). */
export function pollSlotHtml(ctx, o = {}) {
  const p = usePoll(ctx);
  return p ? pollCardHtml(ctx, p, { storeKey: pollKey(ctx), ...o }) : '';
}
/** Bouton « Sondage » (mode Soirée, accueil, écran du MJ) ; '' si l'on ne peut pas en poser ici. */
export function askButton(ctx, { cls = 'btn', short = false } = {}) {
  if (!canAsk(ctx) || usePoll(ctx)?.open) return ''; // un seul sondage ouvert à la fois par soirée
  return `<button type="button" class="${cls}" data-a="pl-ask">${icon('plPoll')}<span>${th(short ? 'pl.askShort' : 'pl.ask')}</span></button>`;
}

// ------------------------------------------------------------ entre deux soirées (3.2, JO10)
/** Clé des sondages entre deux soirées de l'accueil (ouverts, puis fermés depuis moins de 3 jours). */
export const betweenKey = (ctx) => ctx.path('/polls?scope=between');
/** Peut-on poser un sondage entre deux soirées ? (pas un invité, campagne non archivée) */
export const canAskBetween = (ctx) => !isGuest(ctx) && !ctx.campaign?.archivedAt;
/** Bouton « Poser un sondage » pour la prochaine fois ('' pour un invité). */
export function askBetweenButton(ctx, { cls = 'btn sm' } = {}) {
  return canAskBetween(ctx) ? `<button type="button" class="${cls}" data-a="pl-ask-between">${icon('plPoll')}<span>${th('jp.pl.ask')}</span></button>` : '';
}
/** Carte « Sondages entre deux sessions » de l'accueil ('' sans sondage ouvert ni tout juste clos). */
export function betweenCardHtml(ctx) {
  const items = ctx.use(betweenKey(ctx)).data?.items || [];
  if (!items.length) return '';
  const open = items.filter((p) => p.open).length;
  const ask = open < BETWEEN.maxOpen ? askBetweenButton(ctx) : '';
  return `<section class="card sv-card pl-between" data-key="pl-between" aria-labelledby="pl-between-h">
    <div class="card-h"><h2 id="pl-between-h">${icon('plPoll')}<span>${th('jp.pl.title')}</span></h2>${ask}</div>
    ${items.map((p) => pollCardHtml(ctx, p, { key: `plb-${p.id}`, card: false })).join('')}</section>`;
}

/** Bloc « Sondage » du panneau des demandes de jet de l'écran du MJ ('' sans soirée en cours). */
export function pollPanelHtml(ctx) {
  if (!liveOf(ctx)) return '';
  const p = usePoll(ctx);
  const ask = askButton(ctx, { cls: 'btn sm' });
  return `<div class="pl-gm" data-key="pl-gm">${p ? pollCardHtml(ctx, p, { key: 'mj-poll', storeKey: pollKey(ctx), card: false }) : ''}${ask ? `<div class="row pl-gmask">${ask}</div>` : ''}</div>`;
}

/** Ligne du fil de la séance : le sondage, ses réponses (votables tant qu'il est ouvert) et son résultat. */
export function pollFeedItem(ctx, e) {
  const p = e.poll;
  if (!p) return '';
  return `<li class="so-fi so-k-poll" data-key="f-${esc(e.id)}"><span class="so-fi-ic" aria-hidden="true">${icon('plPoll')}</span>
    <div class="grow">${pollCardHtml(ctx, p, { key: `fp-${e.id}`, card: false })}
      <small class="so-meta"><b>${th(p.open ? 'pl.feedOpen' : 'pl.feedClosed')}</b> · ${esc(e.ownerName || p.by?.name || '')} · ${esc(ctx.fmtDate(e.createdAt, 'time'))}</small></div></li>`;
}

/** Bandeau « Sondage » (partout dans la campagne, sauf là où la carte est déjà montrée) tant que je n'ai pas voté. */
const later = new Set();
const CARD_VIEWS = new Set(['dashboard', 'ecran-mj', 'session', 'tv']);
export function pollBanner(ctx) {
  if (isGuest(ctx) || ctx.campaign?.archivedAt || CARD_VIEWS.has(ctx.view?.id)) return ''; // archivée : lecture seule (2.10)
  const p = usePoll(ctx);
  if (!p || !p.open || !p.canVote || p.mine || later.has(p.id)) return '';
  const clock = p.endsAt ? ` · <span class="num" role="timer"${timerAttrs(p, pollKey(ctx))}>${esc(clockNow(p))}</span>` : '';
  return `<section class="tb-turn pl-bar" data-key="pl-bar-${esc(p.id)}" aria-labelledby="pl-bar-${esc(p.id)}-t">
    <div class="tb-txt">${icon('plPoll')}<b id="pl-bar-${esc(p.id)}-t">${th('pl.banner')}${t('ui.colon')}${esc(p.question)}</b><span>${th('pl.by', { name: p.by?.name || '?' })}${clock}</span></div>
    <div class="tb-acts">${p.options.map((o) => `<button type="button" class="btn tb-btn tb-main" data-a="pl-vote" data-id="${esc(p.id)}" data-n="${o.n}" aria-label="${th('pl.voteFor', { label: o.label })}">${esc(o.label)}</button>`).join('')}
      <button type="button" class="btn tb-btn" data-a="pl-later" data-id="${esc(p.id)}">${th('soir.init.later')}</button></div></section>`;
}

/** 4.0 (socle-v4) : sondage ouvert en pastille dans l'en-tête (plus de bandeau permanent) ; elle ouvre une feuille avec
    la carte du sondage (voter, « Plus tard »). Mêmes conditions que l'ancien bandeau. */
export function pollPill(ctx) {
  if (isGuest(ctx) || ctx.campaign?.archivedAt || CARD_VIEWS.has(ctx.view?.id)) return '';
  const p = usePoll(ctx);
  if (!p || !p.open || !p.canVote || p.mine || later.has(p.id)) return '';
  const clock = p.endsAt ? `<span class="num" role="timer"${timerAttrs(p, pollKey(ctx))}>${esc(clockNow(p))}</span>` : '';
  return `<button type="button" class="top-pill pl-pill" data-key="pl-pill-${esc(p.id)}" data-a="pl-sheet" data-id="${esc(p.id)}" aria-haspopup="dialog" aria-label="${esc(`${t('pl.banner')}${t('ui.colon')}${p.question}`)}">${icon('plPoll')}<span>${th('pl.banner')}</span>${clock}</button>`;
}
shellHooks.pills = (ctx) => pollPill(ctx);

// ------------------------------------------------------------ poser un sondage
function optionRow(i, value = '') {
  const ph = i === 0 ? t('pl.optionPh1') : i === 1 ? t('pl.optionPh2') : '';
  return `<li class="pl-optrow" data-i="${i}"><label class="sr" for="pl-o-${i}">${th('pl.option', { n: i + 1 })}</label>
    <input id="pl-o-${i}" name="pl-opt" maxlength="${POLL_LIMITS.option}" value="${esc(value)}" placeholder="${esc(ph)}" autocomplete="off" enterkeyhint="next">
    <button type="button" class="iconbtn" data-pl-del="${i}" aria-label="${th('pl.removeOption', { n: i + 1 })}"${i < POLL_LIMITS.minOptions ? ' hidden' : ''}>${icon('x')}</button></li>`;
}
/** Valeur d'un champ datetime-local (heure de l'appareil) pour un instant donné. */
function localInput(ms) {
  const d = new Date(ms);
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
}
/** Date de fin proposée : dans BETWEEN.defaultDays jours, à l'heure pile. */
function defaultEnd() { const d = new Date(Date.now() + BETWEEN.defaultDays * 86400000); d.setMinutes(0, 0, 0); return d.getTime(); }
/**
 * Feuille « Poser un sondage » ; o = { question, options } pour préremplir ; o.between (3.2, JO10) : entre deux soirées,
 * avec une date de fin (seul choix sans soirée en cours). Renvoie le sondage posé (ou null).
 */
export function openAsk(ctx, o = {}) {
  const opts = (o.options && o.options.length >= 2 ? o.options : ['', '']).slice(0, POLL_LIMITS.maxOptions);
  const live = !!liveOf(ctx);
  const between = !!o.between || !live;
  const seg = (name, values, cur, label) => `<span class="seg" role="radiogroup" aria-label="${esc(label)}">${values.map(([v, txt]) => `<label><input type="radio" name="${name}" value="${esc(v)}"${String(v) === String(cur) ? ' checked' : ''}><span>${esc(txt)}</span></label>`).join('')}</span>`;
  const now = Date.now();
  const endField = `<div class="field pl-endf" data-key="pl-endf"${between ? '' : ' hidden'}><label for="pl-end">${th('jp.pl.ends')}</label>
      <input id="pl-end" name="endsAt" type="datetime-local" value="${esc(localInput(defaultEnd()))}" min="${esc(localInput(now + BETWEEN.minMin * 60000))}" max="${esc(localInput(now + BETWEEN.maxDays * 86400000))}" required>
      <p class="hint">${th('jp.pl.endsHint', { days: BETWEEN.maxDays })}</p></div>`;
  const durField = between ? '' : `<div class="field pl-durf"><span class="lbl" id="pl-dur-l">${th('pl.duration')}</span>${seg('duration', [...DURATIONS.map((d) => [d, t('pl.dur.' + d)]), ['date', t('jp.pl.durDate')]], DEFAULT_DURATION, t('pl.duration'))}<p class="hint">${th('pl.durHint')}</p></div>`;
  const body = `<form class="stack pl-form" novalidate data-key="plf">
    <p class="hint">${th(between ? 'jp.pl.askHint' : 'pl.askHint')}</p>
    <div class="field"><label for="pl-q">${th('pl.question')}</label><input id="pl-q" name="question" maxlength="${POLL_LIMITS.question}" value="${esc(o.question || '')}" placeholder="${th('pl.questionPh')}" autocomplete="off" autofocus enterkeyhint="next"></div>
    <fieldset class="field pl-optset"><legend>${th('pl.options')}</legend>
      <div class="chips pl-presets" role="group" aria-label="${th('pl.presets')}"><button type="button" class="chip" data-pl-preset="yesno">${th('pl.yesNo')}</button></div>
      <ol class="pl-optlist">${opts.map((v, i) => optionRow(i, v)).join('')}</ol>
      <button type="button" class="btn sm ghost" data-pl-add${opts.length >= POLL_LIMITS.maxOptions ? ' hidden' : ''}>${icon('plus')}<span>${th('pl.addOption')}</span></button></fieldset>
    ${durField}${endField}
    <div class="field"><span class="lbl">${th('pl.mode')}</span>${seg('mode', [['secret', t('pl.secret')], ['hands', t('pl.hands')]], 'secret', t('pl.mode'))}<p class="hint">${th('pl.modeHint')}</p></div>
    <div class="form-err" role="alert"></div></form>`;
  return new Promise((res) => {
    let result = null;
    const s = sheet({
      title: `${icon('plPoll')} ${th(between ? 'jp.pl.ask' : 'pl.ask')}`, body, cls: 'pl-sheet',
      foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${icon('send')}<span>${th('pl.send')}</span></button>`,
      onClose: () => res(result),
    });
    const list = s.el.querySelector('.pl-optlist');
    const add = s.el.querySelector('[data-pl-add]');
    const values = () => Array.from(list.querySelectorAll('input[name="pl-opt"]')).map((x) => x.value);
    const redraw = (vals, focus = -1) => {
      list.innerHTML = vals.map((v, i) => optionRow(i, v)).join('');
      add.hidden = vals.length >= POLL_LIMITS.maxOptions;
      if (focus >= 0) list.querySelector(`#pl-o-${focus}`)?.focus();
    };
    add.addEventListener('click', () => { const v = values(); if (v.length < POLL_LIMITS.maxOptions) redraw([...v, ''], v.length); });
    list.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-pl-del]');
      if (!b) return;
      const v = values(); v.splice(Number(b.dataset.plDel), 1);
      redraw(v.length >= 2 ? v : [...v, ''], Math.min(Number(b.dataset.plDel), v.length - 1));
    });
    // Entrée dans une réponse : la suivante (ou une nouvelle) ; dans la dernière remplie, poser le sondage
    list.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' || !ev.target.matches('input')) return;
      ev.preventDefault();
      const i = Number(ev.target.closest('[data-i]')?.dataset.i);
      const v = values();
      if (i < v.length - 1) list.querySelector(`#pl-o-${i + 1}`)?.focus();
      else if (ev.target.value.trim() && v.length < POLL_LIMITS.maxOptions) redraw([...v, ''], v.length);
      else s.el.querySelector('[data-ok]').click();
    });
    s.el.querySelector('#pl-q').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); list.querySelector('#pl-o-0')?.focus(); } });
    s.el.querySelector('[data-pl-preset="yesno"]').addEventListener('click', () => redraw(presetOptions('yesno', t)));
    // « Jusqu'à une date » pendant la soirée : la date de fin remplace la durée (sondage entre deux soirées)
    const endf = s.el.querySelector('.pl-endf');
    s.el.querySelectorAll('[name="duration"]').forEach((r) => r.addEventListener('change', () => { endf.hidden = s.el.querySelector('[name="duration"]:checked')?.value !== 'date'; }));
    const ok = s.el.querySelector('[data-ok]');
    ok.onclick = async () => {
      const err = (m) => { s.el.querySelector('.form-err').textContent = m; };
      const question = s.el.querySelector('#pl-q').value.trim();
      const options = values().map((v) => v.trim()).filter(Boolean);
      if (!question) { err(t('pl.needQuestion')); s.el.querySelector('#pl-q').focus(); return; }
      if (new Set(options.map((v) => v.toLowerCase())).size < POLL_LIMITS.minOptions) { err(t('pl.needOptions')); return; }
      const dur = s.el.querySelector('[name="duration"]:checked')?.value ?? String(DEFAULT_DURATION);
      const secret = s.el.querySelector('[name="mode"]:checked')?.value !== 'hands';
      const byDate = between || dur === 'date';
      let payload = { question, options, duration: Number(dur), secret };
      if (byDate) {
        const end = Date.parse(s.el.querySelector('#pl-end').value || ''); // heure de l'appareil
        if (!Number.isFinite(end) || end < Date.now() + BETWEEN.minMin * 60000 || end > Date.now() + BETWEEN.maxDays * 86400000) { err(t('jp.pl.badEnd', { days: BETWEEN.maxDays })); s.el.querySelector('#pl-end').focus(); return; }
        payload = { question, options, secret, endsAt: new Date(end).toISOString() };
      }
      ok.disabled = true;
      try {
        const r = await ctx.api.post(ctx.path('/polls'), payload, { queue: false, label: 'poll' });
        result = r;
        if (r.between) store.invalidate(pollsBase(ctx.cid)); else putPoll(ctx.cid, r);
        s.close(true);
        play('ok');
        toast(t('pl.sent', { q: r.question }), { type: 'ok' });
      } catch (e) { ok.disabled = false; err(e.message); }
    };
  });
}

// ------------------------------------------------------------ gestes
/** Met à jour le sondage du moment dans le cache (réponse d'un geste), sans attendre le temps réel. */
function putPoll(cid, p) {
  const k = `${pollsBase(cid)}/current`;
  const cur = store.get(k);
  if (p && (!cur || !cur.poll || cur.poll.id === p.id || p.open)) store.set(k, { ...(cur || {}), poll: p, sessionId: p.sessionId, now: p.now });
}
registerGlobalActions({
  'pl-ask': (el, ctx) => openAsk(ctx),
  'pl-ask-between': (el, ctx) => openAsk(ctx, { between: true }), // 3.2 (JO10)
  'pl-vote': async (el, ctx) => {
    if (el.getAttribute('aria-pressed') === 'true' || el.disabled) return;
    const id = el.dataset.id;
    const n = Number(el.dataset.n);
    const label = el.querySelector('.pl-lbl')?.textContent?.trim() || el.textContent.trim();
    el.disabled = true;
    try {
      const r = await ctx.api.post(ctx.path(`/polls/${encodeURIComponent(id)}/vote`), { choice: n }, { queue: false, label: 'poll' });
      if (r.between) store.invalidate(pollsBase(ctx.cid)); else putPoll(ctx.cid, r);
      play('tap');
      announce(t('pl.voted', { label }));
    } catch (e) {
      if (e.status === 409 || e.status === 404) { toast(e.message || t('pl.gone'), { type: 'warn' }); store.invalidate(pollsBase(ctx.cid)); } else throw e;
    } finally { if (el.isConnected) el.disabled = false; }
  },
  'pl-later': (el, ctx) => { later.add(el.dataset.id); el.closest('dialog.sheet')?.querySelector('[data-close]')?.click(); ctx.set({}); },
  // 4.0 (socle-v4) : la pastille de l'en-tête ouvre le sondage dans une feuille ; un vote la referme
  'pl-sheet': (el, ctx) => {
    const p = usePoll(ctx);
    if (!p) return;
    const s = sheet({
      title: `${icon('plPoll')} ${th('pl.title')}`, cls: 'pl-sheet',
      body: pollCardHtml(ctx, p, { key: 'pl-sh', storeKey: pollKey(ctx), card: false }),
      foot: `<button type="button" class="btn ghost" data-a="pl-later" data-id="${esc(p.id)}">${th('soir.init.later')}</button>`,
    });
    s.el.addEventListener('click', (e) => { if (e.target.closest('[data-a="pl-vote"]')) setTimeout(() => s.close(true), 450); });
  },
  'pl-close': async (el, ctx) => {
    el.disabled = true;
    try {
      const r = await ctx.api.post(ctx.path(`/polls/${encodeURIComponent(el.dataset.id)}/close`), {}, { queue: false });
      if (r.between) store.invalidate(pollsBase(ctx.cid)); else putPoll(ctx.cid, r);
      toast(t('pl.closedToast'), { type: 'ok' });
    } finally { if (el.isConnected) el.disabled = false; }
  },
  'pl-remove': async (el, ctx) => {
    if (!(await confirm(t('pl.removeQ'), { danger: true, ok: t('pl.remove') }))) return;
    await ctx.api.del(ctx.path(`/polls/${encodeURIComponent(el.dataset.id)}`), { queue: false });
    store.invalidate(pollsBase(ctx.cid));
    store.invalidate(`/api/campaigns/${ctx.cid}/sessions`);
    toast(t('pl.removed'), { type: 'ok' });
  },
});

// ------------------------------------------------------------ temps réel
// Un sondage posé, un vote, une fermeture : le sondage du moment et le fil de la séance se relisent ; un sondage qui
// s'ouvre fait un petit son et est annoncé au lecteur d'écran (sauf pour son auteur).
api.events.on((evt) => {
  if (!evt || !evt.cid || evt.kind !== 'entry' || evt.type !== 'poll') return;
  store.invalidate(pollsBase(evt.cid));
  store.invalidate(`/api/campaigns/${evt.cid}/sessions`);
  if (evt.action === 'created') {
    store.fetch(`${pollsBase(evt.cid)}/current`, { force: true }).then((d) => {
      const p = d?.poll;
      if (p && p.open && p.canVote && !p.mine && p.by?.id !== app.me?.id) { play('ok'); announce(t('pl.notif', { q: p.question }), { urgent: true }); }
    }).catch(() => {});
  }
});

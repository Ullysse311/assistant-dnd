/* Aide intégrée, interface : index des guides (GET /api/help, déjà filtré selon le compte), rendu d'une section,
   aide de l'écran affiché (« ? » de l'en-tête et touche ?), tutoriels pas à pas (bulle posée hors de #app : le
   rendu des écrans n'y touche pas ; état gardé pour la session de l'onglet), premiers pas (GET …/first-steps) et
   nouveautés proposées une fois après une mise à jour (point d'extension de core/tour.js). Logique pure :
   _aide-logic.js. */
import { app, views } from '../core/app.js';
import { registerGlobalActions } from '../core/actions.js';
import { hooks as shellHooks, viewLabel } from '../core/shell.js';
import { setNewsHook } from '../core/tour.js';
import { t, th } from '../core/i18n.js';
import { esc, ls } from '../core/util.js';
import { icon } from '../core/icons.js';
import { morph, sheet, toast, announce, copy, topSheet } from '../core/dom.js';
import { go, href, route } from '../core/router.js';
import { store } from '../core/store.js';
import { setUserPrefs } from '../core/prefs.js';
import { motionLevel } from '../core/theme.js';
import { mdPrep } from './_outils-logic.js';
import { richMd } from './_outils.js';
import {
  NEWS_ID, JOURNAL_ID, TUTOS, tutoById, tutoSteps, tutoForView, stepKey, stepInfo, stepLabelKey, stepsProgress, chipsFor,
  helpHash, sectionRef, guideOrder, helpKeysOf, sectionForKeys, rewriteDocLinks,
} from './_aide-logic.js';
import { viewOn } from '../core/modules.js';

// ------------------------------------------------------------ index des guides
export const helpKey = (lang) => `/api/help?lang=${lang === 'en' ? 'en' : 'fr'}`;
const HELP_TTL = 30 * 60 * 1000;
/** Lecture réactive de l'index (dans un rendu). */
export const useHelp = (ctx) => ctx.use(helpKey(ctx.lang), { ttl: HELP_TTL });
/** Index en cache, sinon chargé (hors rendu). */
async function loadHelp(lang) {
  const k = helpKey(lang);
  return store.get(k) || store.fetch(k);
}

/** L'écran existe-t-il, et le rôle peut-il l'ouvrir ? */
export function canView(ctx, id) {
  const v = views.get(id);
  return !!v && v.scope !== 'global' && (!v.roles || v.roles.includes(ctx.role));
}
/** Nom d'un écran (« Réglages · Campagne » pour une section des réglages). */
export function viewName(id, sec = null) {
  if (id === 'settings') return sec ? `${t('nav.settings')} · ${t('outils.s.' + sec)}` : t('nav.settings');
  const v = views.get(id);
  return v ? viewLabel(v) : id;
}
export const viewHref = (ctx, id, sec = null, params = null) => href({ cid: ctx.cid, view: id, id: sec, params });

/** Adresse d'un guide cité dans un autre (lien Markdown vers un .md) : centre d'aide si le compte peut le lire ; le
    journal des versions (CHANGELOG*.md) mène au journal complet (2.10). */
const docHref = (ctx, index) => (g, sec) => (g === NEWS_ID || g === JOURNAL_ID ? helpHash(ctx.cid, g) : (index?.guides || []).some((x) => x.id === g) ? helpHash(ctx.cid, g, sec) : null);
/** Texte d'une section, rendu par le mini-Markdown sûr (tableaux en listes, liens entre guides vers l'appli). */
export const sectionBody = (ctx, index, s) => richMd(ctx, mdPrep(rewriteDocLinks(s.md, docHref(ctx, index))));
export const introBody = (ctx, index, md) => richMd(ctx, mdPrep(rewriteDocLinks(md, docHref(ctx, index))));

/** Boutons « Ouvrir : … » d'une section (écrans tirés de ses clés d'aide, selon le rôle). */
export function chipsHtml(ctx, section, { except = null } = {}) {
  const list = chipsFor(section.keys, { role: ctx.role, isAdmin: !!ctx.me?.isAdmin, has: (id) => canView(ctx, id) && id !== except });
  if (!list.length) return '';
  return `<div class="row wrap aide-chips">${list.map((c) => `<a class="btn sm ghost" href="${esc(viewHref(ctx, c.view, c.id))}">${icon('right')}<span>${esc(t('aide.sec.open', { name: viewName(c.view, c.id) }))}</span></a>`).join('')}</div>`;
}

// ------------------------------------------------------------ aide de l'écran affiché
/** Aide de l'écran : { body, foot } (le pied de la feuille garde le tutoriel et le lien vers le guide en vue). */
function contextParts(ctx, index, keys) {
  const tuto = tutoForView(ctx.view?.id, ctx.role);
  const tutoBtn = tuto ? `<button type="button" class="btn sm primary" data-a="tuto-start" data-id="${esc(tuto.id)}">${icon('tour')}<span>${esc(t('aide.here.tuto', { title: t(`aide.tuto.${tuto.id}.title`) }))}</span></button>` : '';
  const hit = sectionForKeys(guideOrder(index?.guides || [], ctx.role), keys);
  if (!hit) {
    return { body: `<p>${th('aide.here.none')}</p>`, foot: `${tutoBtn}<a class="btn sm" href="${esc(helpHash(ctx.cid))}">${icon('question')}<span>${th('aide.here.center')}</span></a>` };
  }
  const { guide, section } = hit;
  const subs = guide.sections.filter((x) => x.parent === section.id);
  const body = `<p class="small muted aide-from">${esc(t('aide.here.from', { guide: t(`aide.guide.${guide.id}`), section: section.title }))}</p>
    ${section.md ? `<div class="prose aide-prose">${sectionBody(ctx, index, section)}</div>` : ''}
    ${subs.length ? `<p class="small aide-subs-h"><b>${th('aide.sec.subs')}</b></p><ul class="aide-subs">${subs.map((x) => `<li><a href="${esc(helpHash(ctx.cid, guide.id, sectionRef(x)))}">${esc(x.title)}</a></li>`).join('')}</ul>` : ''}
    ${chipsHtml(ctx, section, { except: ctx.view?.id })}`;
  return { body, foot: `${tutoBtn}<a class="btn sm" href="${esc(helpHash(ctx.cid, guide.id, sectionRef(section)))}">${icon('book')}<span>${th('aide.here.more')}</span></a>` };
}

let hereSheet = null;
/** Ouvre l'aide de l'écran affiché (section du guide liée à l'écran, et son tutoriel s'il y en a un). */
export async function openContextHelp(ctx) {
  if (!ctx?.cid || !ctx.me) return;
  if (hereSheet) { hereSheet.close(null); hereSheet = null; }
  const v = ctx.view;
  if (v?.id === 'aide') { document.getElementById('aide-q')?.focus(); return; }
  const keys = helpKeysOf(v?.id, ctx.route?.id);
  const label = v?.id === 'settings' && ctx.route?.id ? viewName('settings', ctx.route.id) : v ? viewLabel(v) : '';
  const s = sheet({
    title: `${icon('question')} ${esc(t('aide.here.title', { view: label }))}`, cls: 'aide-here-sheet',
    body: `<div aria-busy="true"><span class="skel" style="width:40%"></span><span class="skel"></span><span class="skel" style="width:80%"></span></div>`,
    foot: `<a class="btn sm" href="${esc(helpHash(ctx.cid))}">${icon('question')}<span>${th('aide.here.center')}</span></a>`,
    onClose: () => { if (hereSheet === s) hereSheet = null; },
  });
  hereSheet = s;
  // un lien ou un bouton (tutoriel, centre d'aide, écran) ferme la feuille
  s.el.addEventListener('click', (e) => { const el = e.target.closest('.sheet-b a[href], .sheet-f a[href], .sheet-b [data-a], .sheet-f [data-a]'); if (el) s.close(null); }, true);
  let index;
  try { index = await loadHelp(ctx.lang); } catch (e) { s.setBody(`<p class="bad">${th('aide.guide.loadError')}</p>`); return; }
  if (hereSheet !== s) return;
  const { body, foot } = contextParts(ctx, index, keys);
  s.setBody(body);
  const f = s.el.querySelector('.sheet-f');
  if (f) morph(f, foot);
}

// ------------------------------------------------------------ premiers pas
const fsKey = (ctx) => ctx.path('/first-steps');
const hasSteps = (ctx) => !!ctx.cid && (ctx.role === 'gm' || ctx.role === 'player');
/** Lecture réactive des premiers pas ({ role, steps }), null pour un invité. */
export function useFirstSteps(ctx) {
  return hasSteps(ctx) ? ctx.use(fsKey(ctx), { ttl: 60 * 1000 }) : null;
}
const stepLabel = (ctx, id) => t(stepLabelKey(ctx.role, id));
function showBtn(ctx, id, cls = 'btn sm primary') {
  const info = stepInfo(ctx.role, id);
  if (!info) return '';
  const label = stepLabel(ctx, id);
  return `<button type="button" class="${cls}" data-a="tuto-start" data-id="${esc(info.tuto)}" aria-label="${esc(t('aide.steps.showSr', { label }))}">${icon('tour')}<span>${th('aide.steps.show')}</span></button>`;
}
const bar = (p) => `<span class="aide-bar" aria-hidden="true"><i style="width:${Math.round((100 * p.done) / Math.max(1, p.total))}%"></i></span>`;

/** Carte courte « Premiers pas » (accueil de Ce soir pour un joueur, écran du MJ) : tant qu'il reste une étape. */
const allDoneKey = (ctx) => `gdg.steps.${ctx.me?.id || 'anon'}.${ctx.cid}.${ctx.role}`;
export function firstStepsMini(ctx) {
  // rangée, ou tout est fait (retenu sur l'appareil : plus de requête ensuite)
  if (!hasSteps(ctx) || ctx.cprefs?.firstSteps === 'hidden' || ls.get(allDoneKey(ctx), false)) return '';
  const q = useFirstSteps(ctx);
  const steps = q?.data?.steps;
  if (!Array.isArray(steps) || !steps.length) return '';
  const p = stepsProgress(steps);
  if (!p.next) { ls.set(allDoneKey(ctx), true); return ''; }
  return `<section class="card aide-mini" data-key="aide-mini" aria-labelledby="aide-mini-h">
    <div class="aide-mini-h"><h2 id="aide-mini-h">${icon('check')}<span>${th('aide.steps.title')}</span></h2>
      <span class="pill" aria-label="${esc(t('aide.steps.progressSr', p))}">${th('aide.steps.progress', p)}</span>
      <button type="button" class="iconbtn sm aide-mini-x" data-a="steps-hide" aria-label="${th('aide.steps.hide')}" title="${th('aide.steps.hide')}">${icon('x')}</button></div>
    ${bar(p)}
    <p class="aide-mini-next"><span class="muted">${th('aide.steps.next')}</span> <b>${esc(stepLabel(ctx, p.next))}</b></p>
    <div class="row wrap">${showBtn(ctx, p.next)}<a class="btn sm ghost" href="${esc(helpHash(ctx.cid))}">${icon('question')}<span>${th('aide.steps.all')}</span></a></div></section>`;
}

/** Premiers pas encore en route (sans réponse) : le centre d'aide attend pour tout montrer d'un bloc. */
export function stepsEnAttente(ctx) {
  const q = useFirstSteps(ctx);
  return !!q && !!q.loading && !q.data && !q.error;
}

/** Liste complète des premiers pas (centre d'aide). */
export function firstStepsCard(ctx) {
  if (!hasSteps(ctx)) return '';
  const q = useFirstSteps(ctx);
  const head = (extra = '') => `<div class="card-h"><h2 id="aide-steps-h">${icon('check')}${th('aide.steps.title')}</h2>${extra}</div>`;
  if (q.loading) return `<section class="card aide-steps" data-key="steps" aria-labelledby="aide-steps-h">${head()}<span class="skel"></span><span class="skel" style="width:70%"></span></section>`;
  const steps = q.data?.steps;
  if (q.error || !Array.isArray(steps) || !steps.length) return '';
  const p = stepsProgress(steps);
  const hidden = ctx.cprefs?.firstSteps === 'hidden';
  const role = ctx.role === 'gm' ? 'gm' : 'player';
  const items = steps.map((s) => {
    const info = stepInfo(ctx.role, s.id);
    const label = stepLabel(ctx, s.id);
    const open = info && canView(ctx, info.view) ? `<a class="btn sm ghost" href="${esc(viewHref(ctx, info.view, info.id))}" aria-label="${esc(`${t('aide.steps.open')} : ${label}`)}">${icon('right')}<span>${th('aide.steps.open')}</span></a>` : '';
    return `<li class="aide-step${s.done ? ' done' : ''}" data-key="st-${esc(s.id)}" data-step="${esc(s.id)}">
      <span class="aide-check" aria-hidden="true">${s.done ? icon('check') : ''}</span>
      <span class="aide-step-t"><span>${esc(label)}</span><span class="sr"> (${th(s.done ? 'aide.steps.doneSr' : 'aide.steps.todoSr')})</span></span>
      ${s.done ? '' : `<span class="row wrap aide-step-b">${showBtn(ctx, s.id, 'btn sm')}${open}</span>`}</li>`;
  }).join('');
  const toggle = hidden
    ? `<button type="button" class="btn sm ghost" data-a="steps-unhide">${icon('eye')}<span>${th('aide.steps.unhide')}</span></button>`
    : `<button type="button" class="btn sm ghost" data-a="steps-hide">${icon('eyeoff')}<span>${th('aide.steps.hide')}</span></button>`;
  return `<section class="card aide-steps" data-key="steps" aria-labelledby="aide-steps-h">${head(`<span class="pill${p.next ? '' : ' ok'}" aria-label="${esc(t('aide.steps.progressSr', p))}">${th('aide.steps.progress', p)}</span>`)}
    ${bar(p)}
    <p class="hint">${th(p.next ? 'aide.steps.intro' : 'aide.steps.allDone')}</p>
    <ol class="aide-steps-l">${items}</ol>
    <div class="row wrap aide-steps-f">${p.next ? toggle : ''}<span class="small muted">${p.next ? th(`aide.steps.${hidden ? 'hiddenHint' : 'shownHint'}.${role}`) : ''}</span></div></section>`;
}

// ------------------------------------------------------------ tutoriels (bulle « coach »)
const COACH_KEY = 'gdg.coach';
const doneKey = () => `gdg.tutos.${app.me?.id || 'anon'}`;
/** Tutoriels terminés sur cet appareil (par compte). */
export const tutosDone = () => new Set(ls.get(doneKey(), []) || []);
function coachState() {
  try { const v = JSON.parse(sessionStorage.getItem(COACH_KEY) || 'null'); return v && typeof v === 'object' ? v : null; } catch (e) { return null; }
}
function saveCoach(st) {
  try { if (st) sessionStorage.setItem(COACH_KEY, JSON.stringify(st)); else sessionStorage.removeItem(COACH_KEY); } catch (e) { /* stockage indisponible */ }
}
let coachEl = null;
let ringEl = null;
let ringTarget = null;
let ringTimer = null;
let focusCoach = false;
let scrolledFor = '';
export const coachActive = () => !!coachState();

/** Démarre un tutoriel : la bulle s'ouvre et mène au premier écran. */
export function startTuto(ctx, id) {
  const tuto = tutoById(id);
  if (!tuto || !ctx.cid) return;
  saveCoach({ id, i: 0, cid: ctx.cid });
  scrolledFor = '';
  focusCoach = true;
  gotoStep(ctx, 0);
  renderCoach();
}
function stepsOf(ctx, st) {
  const tuto = tutoById(st?.id);
  // étapes d'un écran éteint par le MJ (2.6, A14) sautées
  return tuto ? tutoSteps(tuto, { isAdmin: !!ctx.me?.isAdmin }).filter((s) => viewOn(s.view)) : [];
}
function stepHref(ctx, step) {
  return viewHref(ctx, step.view === 'dashboard' ? '' : step.view, step.id || null, step.params || null);
}
/** Va à l'écran de l'étape i si on n'y est pas (et si le rôle l'a). */
function gotoStep(ctx, i) {
  const st = coachState();
  const step = stepsOf(ctx, st)[i];
  if (!step || !canView(ctx, step.view)) return;
  if (ctx.view?.id === step.view && (!step.id || ctx.route?.id === step.id)) return;
  go(stepHref(ctx, step));
}
function closeCoach(finished = false) {
  const st = coachState();
  saveCoach(null);
  if (finished && st) {
    const done = tutosDone(); done.add(st.id); ls.set(doneKey(), [...done]);
    const msg = t('aide.coach.finished', { title: t(`aide.tuto.${st.id}.title`) });
    toast(msg, { type: 'ok' });
  }
  renderCoach();
  if (finished) app.render();
}
function findTarget(sel) {
  if (!sel) return null;
  const root = document.getElementById('view');
  if (!root) return null;
  try { return [...root.querySelectorAll(sel)].find((el) => el.getClientRects().length) || null; } catch (e) { return null; }
}
function placeRing() {
  if (!ringEl) return;
  const el = ringTarget && ringTarget.isConnected ? ringTarget : null;
  if (!el || coachEl?.classList.contains('min')) { ringEl.hidden = true; return; }
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) { ringEl.hidden = true; return; }
  const pad = 6;
  ringEl.hidden = false;
  Object.assign(ringEl.style, { left: `${Math.round(r.left - pad)}px`, top: `${Math.round(r.top - pad)}px`, width: `${Math.round(r.width + pad * 2)}px`, height: `${Math.round(r.height + pad * 2)}px` });
}
const onMove = () => requestAnimationFrame(placeRing);
function showTarget(el, smooth = true) {
  if (!el) return;
  el.scrollIntoView({ block: 'center', behavior: smooth && motionLevel() === 'normal' ? 'smooth' : 'auto' });
  if (ringEl) { ringEl.classList.remove('pulse'); void ringEl.offsetWidth; ringEl.classList.add('pulse'); }
  setTimeout(placeRing, 400);
}

/** Dessine (ou retire) la bulle du tutoriel en cours, et l'anneau autour de l'élément à toucher. */
export function renderCoach(ctxIn, { bare = false } = {}) {
  const ctx = ctxIn || app.ctx();
  const st = coachState();
  const steps = !bare && st && ctx?.me && ctx.cid && (!st.cid || st.cid === ctx.cid) ? stepsOf(ctx, st) : [];
  if (!steps.length) {
    if (st && ctx?.me && ctx.cid && st.cid && st.cid !== ctx.cid) saveCoach(null); // autre campagne : le tutoriel s'arrête
    coachEl?.remove(); ringEl?.remove(); coachEl = null; ringEl = null; ringTarget = null;
    document.body.classList.remove('coach-on');
    if (ringTimer) { clearInterval(ringTimer); ringTimer = null; window.removeEventListener('scroll', onMove, true); window.removeEventListener('resize', onMove); }
    return;
  }
  if (!coachEl) {
    coachEl = document.createElement('section');
    coachEl.id = 'coach';
    coachEl.className = 'coach';
    coachEl.setAttribute('aria-labelledby', 'coach-t');
    coachEl.addEventListener('click', onCoachClick);
    coachEl.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeCoach(false); } });
    ringEl = document.createElement('div');
    ringEl.className = 'coach-ring';
    ringEl.setAttribute('aria-hidden', 'true');
    ringEl.hidden = true;
    document.body.append(ringEl, coachEl);
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    ringTimer = setInterval(placeRing, 500);
  }
  const i = Math.max(0, Math.min(steps.length - 1, Number(st.i) || 0));
  const step = steps[i];
  const tuto = tutoById(st.id);
  const allowed = canView(ctx, step.view);
  const here = ctx.view?.id === step.view;
  const target = allowed && here ? findTarget(step.target) : null;
  ringTarget = target;
  const last = i === steps.length - 1;
  const min = !!st.min;
  coachEl.classList.toggle('min', min);
  const k = stepKey(tuto, step);
  const name = viewName(step.view, step.id);
  const note = !allowed ? th('aide.coach.notForRole') : here && step.target && !target ? th('aide.coach.missing') : '';
  morph(coachEl, `<div class="coach-h" data-key="h">
      <span class="coach-k">${icon('tour')}<span>${th('aide.coach.label')} · ${th('aide.coach.step', { i: i + 1, n: steps.length })}</span></span>
      <button type="button" class="iconbtn sm" data-coach="min" aria-expanded="${!min}" aria-label="${th(min ? 'aide.coach.max' : 'aide.coach.min')}" title="${th(min ? 'aide.coach.max' : 'aide.coach.min')}">${icon(min ? 'chevu' : 'chevd')}</button>
      <button type="button" class="iconbtn sm" data-coach="close" aria-label="${th('aide.coach.close')}" title="${th('aide.coach.close')}">${icon('x')}</button></div>
    <p class="coach-tuto small muted" data-key="tt">${esc(t(`aide.tuto.${tuto.id}.title`))}</p>
    <h2 class="coach-t" id="coach-t" tabindex="-1" data-key="t">${esc(t(k + '.t'))}</h2>
    ${min ? '' : `<p class="coach-b" data-key="b">${esc(t(k + '.b'))}</p>${note ? `<p class="coach-note small" data-key="note">${note}</p>` : ''}`}
    <div class="coach-f" data-key="f">
      ${!min && allowed && !here ? `<button type="button" class="btn sm primary" data-coach="open">${icon('right')}<span>${esc(t('aide.coach.open', { name }))}</span></button>` : ''}
      ${!min && target ? `<button type="button" class="btn sm" data-coach="where">${icon('eye')}<span>${th('aide.coach.where')}</span></button>` : ''}
      <span class="grow"></span>
      ${i > 0 && !min ? `<button type="button" class="btn sm ghost" data-coach="prev">${icon('chevl')}<span>${th('aide.coach.prev')}</span></button>` : ''}
      <button type="button" class="btn sm${here || !allowed || min ? ' primary' : ''}" data-coach="${last ? 'done' : 'next'}">${last ? `${icon('check')}<span>${th('aide.coach.done')}</span>` : `<span>${th('aide.coach.next')}</span>${icon('chev')}`}</button></div>`);
  placeRing();
  // la page garde la place de la bulle en bas (téléphone) : son dernier bouton reste atteignable
  document.body.classList.add('coach-on');
  document.documentElement.style.setProperty('--coach-h', `${Math.ceil(coachEl.getBoundingClientRect().height) + 16}px`);
  // arrivée sur l'écran de l'étape : l'élément est amené en vue (les réglages défilent d'abord jusqu'à leur section)
  const sk = `${st.id}:${i}:${ctx.route?.hash}`;
  if (target && scrolledFor !== sk) {
    scrolledFor = sk;
    setTimeout(() => { const el = findTarget(step.target); if (el && coachState()) showTarget(el); }, step.view === 'settings' ? 1700 : 350);
  }
  if (focusCoach) { focusCoach = false; requestAnimationFrame(() => coachEl?.querySelector('#coach-t')?.focus({ preventScroll: true })); }
}

function onCoachClick(e) {
  const b = e.target.closest('[data-coach]');
  if (!b) return;
  const ctx = app.ctx();
  const st = coachState();
  if (!st) return;
  const steps = stepsOf(ctx, st);
  const a = b.dataset.coach;
  if (a === 'close') { closeCoach(false); announce(t('aide.coach.close')); return; }
  if (a === 'done') { closeCoach(true); return; }
  if (a === 'min') { saveCoach({ ...st, min: !st.min }); renderCoach(ctx); return; }
  if (a === 'where') { showTarget(findTarget(steps[st.i]?.target)); return; }
  if (a === 'open') { gotoStep(ctx, st.i); focusCoach = true; return; }
  const i = Math.max(0, Math.min(steps.length - 1, (Number(st.i) || 0) + (a === 'next' ? 1 : -1)));
  saveCoach({ ...st, i, min: false });
  focusCoach = true;
  gotoStep(ctx, i);
  renderCoach(ctx);
}

// ------------------------------------------------------------ nouveautés (une fois après une mise à jour)
/*
 * 2.7 (A7) : « Quoi de neuf dans la X.Y », ce qui change pour les rôles du compte (joueur, MJ, administrateur) depuis
 * la dernière version vue (GET /api/help/news : puces du journal des versions, étiquetées par rôle). Fermée (ou
 * « Tout lire »), la fenêtre ne revient plus : la version est mémorisée par compte (préférence seenVersion).
 */
export function newsBody(n, { again = true, lead = false } = {}) {
  const intro = (lead ? th('news.lead', { v: n.version }) + ' ' : '') + (n.since && n.versions?.length > 1 ? th('news.introSince', { since: n.since }) : th('news.intro'));
  const solo = n.groups.length === 1 && n.groups[0].role === 'all';
  const groups = n.groups.map((g) => `<section class="aide-news-g" data-role="${esc(g.role)}" data-key="ng-${esc(g.role)}">${solo ? '' : `<h3>${th('news.group.' + g.role)}</h3>`}
    <ul class="aide-news-l">${g.items.map((h) => `<li>${icon('check')}<span>${esc(h)}</span></li>`).join('')}</ul></section>`).join('');
  return `<p>${intro}</p>${groups}${again ? `<p class="hint">${th('aide.news.again')}</p>` : ''}`;
}
async function maybeNews() {
  const ctx = app.ctx(); // contexte du moment (l'écran a pu changer depuis le rendu qui a demandé les nouveautés)
  const v = ctx.features?.version;
  if (!v || !ctx.cid || !ctx.me) return;
  const mark = () => setUserPrefs({ seenVersion: v });
  const since = ctx.prefs?.seenVersion;
  let res;
  try { res = await store.fetch(`/api/help/news?lang=${ctx.lang === 'en' ? 'en' : 'fr'}${since ? `&since=${encodeURIComponent(since)}` : ''}`); } catch (e) { return; }
  const n = res?.news;
  if (!n || !n.groups?.length) { mark(); return; }
  if (topSheet() || document.querySelector('dialog[open]')) return;
  const s = sheet({
    title: `${icon('star')} ${esc(t('news.title', { v: n.short }))}`, cls: 'aide-news-sheet',
    // 2.10 : lien vers le journal de toutes les versions
    body: `${newsBody(n, { lead: true })}<p class="aide-news-jr"><a class="btn sm ghost" href="${esc(helpHash(ctx.cid, JOURNAL_ID))}" data-news-journal>${icon('scroll')}<span>${th('jr.open')}</span></a></p>`,
    foot: `<button type="button" class="btn ghost" data-close>${th('aide.news.later')}</button><a class="btn primary" href="${esc(helpHash(ctx.cid, NEWS_ID))}" data-news-all>${icon('book')}<span>${th('aide.news.readAll')}</span></a>`,
    onClose: mark,
  });
  for (const a of s.el.querySelectorAll('[data-news-all], [data-news-journal]')) a.addEventListener('click', () => s.close(null));
}
setNewsHook(maybeNews);

// ------------------------------------------------------------ branchements
shellHooks.afterRender = (ctx, o) => renderCoach(ctx, o);

registerGlobalActions({
  'help-here': (el, ctx) => openContextHelp(ctx),
  'tuto-start': (el, ctx) => startTuto(ctx, el.dataset.id),
  'steps-hide': (el, ctx) => { ctx.setCampaignPrefs({ firstSteps: 'hidden' }); toast(t('aide.steps.hidden')); },
  'steps-unhide': (el, ctx) => { ctx.setCampaignPrefs({ firstSteps: null }); },
  'aide-copy': (el) => copy(new URL(el.dataset.href, location.href).href),
});

// touche « ? » : aide de l'écran affiché (hors saisie, sans feuille ouverte, dans une campagne)
if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== '?' || ev.ctrlKey || ev.metaKey || ev.altKey || ev.defaultPrevented) return;
    const a = document.activeElement;
    if (a && (['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName) || a.isContentEditable)) return;
    if (topSheet() || document.querySelector('dialog[open]')) return;
    if (route().name !== 'campaign') return;
    ev.preventDefault();
    openContextHelp(app.ctx());
  });
}

export { TUTOS };

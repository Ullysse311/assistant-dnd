/* Scènes (2.9, M10) : plan de séance d'une soirée à venir (ou d'une sortie), scène par scène.
   Adresses : #/c/<cid>/scenes (les plans), #/c/<cid>/scenes/<plan> (un plan), #/c/<cid>/scenes/live (ce soir),
   #/c/<cid>/scenes/clues (indices à placer) ; ?exp=<sortie> : les plans d'une sortie (espace MJ de la sortie).
   Chaque scène : titre, accroche, lieu, PNJ, rencontres préparées, documents à révéler, indices à placer, notes du MJ,
   durée prévue. Les fiches sont reliées (rien n'est recopié) ; l'ordre se change en glissant la poignée ou au clavier
   (flèches sur la poignée), ou avec les boutons Monter / Descendre. Plan « Moi seul » ou « Tous les MJ » ; MJ invité
   d'une sortie : les plans de sa sortie. Jamais visible d'un joueur ni de l'écran de table (services/scenes.js). */
import { esc } from '../core/util.js';
import { t } from '../core/i18n.js';
import { sheet } from '../core/dom.js';
import { app } from '../core/app.js';
import { installDrag } from '../core/dashboard.js';
import { head, skel, errBox, gmOnly, emptyBox, memberName, findByTitle, refreshEntries } from './_mj.js';
import { plansKey, planKey, cluesKey, refreshScenes, planHref, sceneStatus, planStatus, visPill, refChip, spentTxt, planWhen, clockHtml } from './_scenes-ui.js';
import { planLive, currentBody, liveActions, planOp, openSlip } from './_scenes-live.js';
import { LIMITS } from '../../../shared/scenes.js';
import { moduleOn } from '../core/modules.js'; // 3.0 (lot 4, MJ11) : ambiance d'une scène
import { carriedBlock, logbookKey, refreshLogbook } from './_carnet-bord.js'; // 3.2 (lot 10, MJ7) : carnet de bord
import { draftButton } from './_brouillon.js'; // 3.2 (lot 10, MJ3) : brouillon de session avec Claude
import { parseMusicLink, musicLink } from '../../../shared/musique.js'; // 4.0 (musique) : musique d'une scène
import { illustrationField, wireIllustration } from './_scene-illustration.js'; // 4.0 (immersion-scenes) : scène illustrée

const TABS = [['plans', 'scn.tab.plans', 'mjChecklist'], ['live', 'scn.tab.live', 'flame'], ['clues', 'scn.tab.clues', 'search']];
const tabOf = (ctx) => (ctx.route.id === 'live' || ctx.route.id === 'clues' ? ctx.route.id : ctx.route.id ? 'plan' : 'plans');
const expOf = (ctx) => ctx.route.params.get('exp') || '';
/** Refus du serveur (pas MJ, pas MJ invité) : l'écran réservé au MJ, sans rien charger d'autre. */
const denied = (q) => q.error && q.error.status === 403 && q.error.code !== 'module_off';

function tabs(ctx, on) {
  const exp = expOf(ctx);
  return `<nav class="chips sc-tabs" aria-label="${ctx.th('scn.tabs')}" data-key="tabs">${TABS.map(([id, k, ic]) => `<a class="chip${on === id ? ' on' : ''}" href="${esc(ctx.href({ cid: ctx.cid, view: 'scenes', id: id === 'plans' ? undefined : id, params: exp ? { exp } : undefined }))}"${on === id ? ' aria-current="page"' : ''} data-key="t-${id}">${ctx.icon(ic)}<span>${ctx.th(k)}</span></a>`).join('')}</nav>`;
}

// ------------------------------------------------------------ liste des plans
function planCard(ctx, p) {
  const { th } = ctx;
  const tot = p.totals;
  return `<article class="card sc-plan" data-key="p-${esc(p.id)}" aria-labelledby="pt-${esc(p.id)}">
    <div class="row between nowrap"><h3 id="pt-${esc(p.id)}" class="sc-plan-t"><a href="${esc(planHref(ctx, p.id))}">${esc(p.title)}</a></h3>${planStatus(ctx, p.status)}</div>
    ${planWhen(ctx, p)}
    <p class="small muted">${th('scn.nScenes', { n: tot.count })}${tot.planned ? ` · ${th('scn.plannedTotal', { t: spentTxt(tot.planned * 60) })}` : ''}${tot.played ? ` · ${th('scn.playedN', { n: tot.played })}` : ''}${p.unplayed && p.status !== 'draft' ? ` · ${th('scn.unplayedN', { n: p.unplayed })}` : ''}</p>
    ${p.current ? `<p class="small">${ctx.icon('flame')} ${th('scn.currentIs', { title: p.current.title })}</p>` : ''}
    <div class="row between wrap"><span class="row wrap">${visPill(ctx, p)}${p.mine ? '' : `<span class="small muted">${th('gmt.by', { name: p.ownerName || memberName(ctx, p.ownerId) })}</span>`}</span><a class="btn sm" href="${esc(planHref(ctx, p.id))}">${th('scn.open')}${ctx.icon('chev')}</a></div>
  </article>`;
}
function listPage(ctx) {
  const { th } = ctx;
  const all = ctx.ui.scAll === true;
  const q = ctx.use(plansKey(ctx, all));
  if (denied(q)) return gmOnly(ctx);
  const btn = `<button type="button" class="btn primary" data-a="sc-new">${ctx.icon('plus')}<span>${th('scn.new')}</span></button>`;
  const draft = draftButton(ctx);
  const top = `${head(ctx, 'nav.scenes', 'scn.intro', btn + draft.btn)}${draft.why}${tabs(ctx, 'plans')}`;
  if (q.loading && !q.data) return top + skel(3);
  if (q.error) return top + errBox(ctx, q.error);
  const d = q.data;
  const exp = expOf(ctx);
  const items = (d.items || []).filter((p) => !exp || p.expedition?.id === exp);
  const open = items.filter((p) => p.status !== 'closed');
  const closed = items.filter((p) => p.status === 'closed');
  const expInfo = exp ? (d.expeditions || []).find((x) => x.id === exp) || items.find((p) => p.expedition?.id === exp)?.expedition : null;
  const expBanner = exp ? `<p class="banner" data-key="expb">${ctx.icon('map')}<span class="grow">${th('scn.expOnly', { title: expInfo?.title || '…' })}</span><a class="btn sm ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'scenes' }))}">${th('scn.allPlans')}</a></p>` : '';
  // soirées planifiées sans plan : « Préparer le plan » en un geste
  const planned = new Set((d.items || []).flatMap((p) => [p.session?.id, p.planned]).filter(Boolean));
  const free = exp ? [] : (d.sessions || []).filter((s) => s.status === 'planned' && !planned.has(s.id)).slice(0, 4);
  const freeHtml = free.length ? `<section class="card sc-free" data-key="free" aria-labelledby="sc-free-h"><h2 id="sc-free-h" class="mj-sub">${ctx.icon('calendar')}${th('scn.freeSessions')}</h2><ul class="list">${free.map((s) => `<li data-key="fs-${esc(s.id)}"><span class="grow"><span class="t">${esc(s.title)}</span>${s.date ? `<span class="s">${esc(ctx.fmtDate(`${s.date}T${s.time || '12:00'}:00`, { weekday: 'short', day: 'numeric', month: 'short' }))}${s.time ? ` · ${esc(s.time)}` : ''}</span>` : ''}</span><button type="button" class="btn sm" data-a="sc-new-for" data-session="${esc(s.id)}" data-title="${esc(s.title)}">${ctx.icon('plus')}<span>${th('scn.prepare')}</span></button></li>`).join('')}</ul></section>` : '';
  // un titre (lu seulement) entre le h1 de la page et les h3 des plans : pas de saut de niveau (QA9)
  const list = open.length ? `<h2 class="sr" data-key="open-h">${th('scn.plansH')}</h2><div class="sc-plans" data-key="open">${open.map((p) => planCard(ctx, p)).join('')}</div>`
    : emptyBox(ctx, exp ? 'scn.emptyExp' : 'scn.empty', btn);
  const closedHtml = closed.length ? `<details class="sc-closed" data-key="closed"><summary>${th('scn.closedN', { n: exp ? closed.length : d.closedCount })}</summary><div class="sc-plans">${closed.map((p) => planCard(ctx, p)).join('')}</div>${!all && d.closedCount > closed.length ? `<button type="button" class="btn sm ghost" data-a="sc-all">${th('scn.showAll')}</button>` : ''}</details>` : '';
  return `${top}${expBanner}${freeHtml}${list}${closedHtml}`;
}

// ------------------------------------------------------------ page d'un plan
function sceneCard(ctx, plan, s, i, n) {
  const { th } = ctx;
  const sid = esc(s.id);
  const refs = [s.place ? refChip(ctx, s.place, 'place') : '', ...s.npcs.map((r) => refChip(ctx, r, 'npcs')), ...s.encounters.map((r) => refChip(ctx, r, 'encounters')), ...s.handouts.map((r) => refChip(ctx, r, 'handouts')), ...s.clues.map((r) => refChip(ctx, r, 'clues'))].filter(Boolean).join('');
  const slipped = s.status === 'slipped';
  const time = s.status === 'live' || s.spent ? `<span class="small num">${ctx.icon('clock')} ${clockHtml(s)}${s.minutes ? ` / ${th('scn.minutes', { n: s.minutes })}` : ''}</span>` : s.minutes ? `<span class="small muted">${th('scn.minutes', { n: s.minutes })}</span>` : '';
  return `<li class="card sc-scene sc-s-${esc(s.status)}" data-w="${sid}" data-key="s-${sid}" aria-labelledby="st-${sid}">
    <div class="row nowrap sc-scene-h">
      <button type="button" class="wd-grip iconbtn sc-grip" data-keys="sc-move" aria-label="${th('scn.moveOf', { title: s.title, pos: i + 1, n })}" title="${th('scn.moveHint')}">${ctx.icon('grip')}</button>
      <span class="sc-num num" aria-hidden="true">${i + 1}</span>
      <h3 id="st-${sid}" class="grow sc-scene-t">${esc(s.title)}</h3>
      ${sceneStatus(ctx, s.status)}
    </div>
    ${s.hook ? `<p class="sc-hook small">${esc(s.hook)}</p>` : ''}
    ${refs ? `<div class="sc-refs">${refs}</div>` : ''}
    ${slipped && s.to ? `<p class="small">${ctx.icon('chevron-right')} <a href="${esc(planHref(ctx, s.to.id))}">${th('scn.slippedTo', { title: s.to.title })}</a></p>` : ''}
    ${s.from ? `<p class="small muted">${th('scn.from', { title: s.from.title })}</p>` : ''}
    <div class="row between wrap sc-scene-f">${time || '<span></span>'}<span class="row nowrap">
      <button type="button" class="iconbtn sm bordered" data-a="sc-up" data-id="${sid}"${i === 0 ? ' disabled' : ''} aria-label="${th('scn.upOf', { title: s.title })}" title="${th('scn.up')}">${ctx.icon('chevu')}</button>
      <button type="button" class="iconbtn sm bordered" data-a="sc-down" data-id="${sid}"${i === n - 1 ? ' disabled' : ''} aria-label="${th('scn.downOf', { title: s.title })}" title="${th('scn.down')}">${ctx.icon('chevd')}</button>
      ${['played', 'skipped'].includes(s.status) && plan.status !== 'closed' ? `<button type="button" class="iconbtn sm bordered" data-a="sc-op" data-op="reset" data-plan="${esc(plan.id)}" data-scene="${sid}" aria-label="${th('scn.resetOf', { title: s.title })}" title="${th('scn.reset')}">${ctx.icon('undo')}</button>` : ''}
      <button type="button" class="iconbtn sm bordered" data-a="sc-del" data-id="${sid}" aria-label="${th('scn.delOf', { title: s.title })}" title="${th('scn.del')}">${ctx.icon('trash')}</button>
      ${slipped ? '' : `<button type="button" class="btn sm" data-a="sc-edit" data-id="${sid}">${ctx.icon('edit')}<span>${th('mj.edit')}</span></button>`}
    </span></div>
  </li>`;
}
function planPage(ctx) {
  const { th } = ctx;
  const id = ctx.route.id;
  const q = ctx.use(planKey(ctx, id));
  if (denied(q)) return gmOnly(ctx);
  const back = `<div class="row" data-key="back"><a class="btn ghost sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'scenes' }))}">${ctx.icon('chevl')}<span>${th('scn.allPlans')}</span></a></div>`;
  if (q.loading && !q.data) return back + skel(4);
  if (q.error) return `${back}${q.error.status === 404 ? `<div class="card empty" data-key="gone"><p>${th('scn.gone')}</p></div>` : errBox(ctx, q.error)}`;
  const p = q.data;
  const tot = p.totals;
  const n = p.scenes.length;
  const closed = p.status === 'closed';
  const live = p.status === 'live' || p.session?.status === 'live';
  const tools = `<button type="button" class="btn" data-a="sc-plan-edit">${ctx.icon('edit')}<span>${th('scn.editPlan')}</span></button>`;
  const header = `<header class="view-h sc-plan-head" data-key="head"><div><h1>${esc(p.title)}</h1>
      <div class="row wrap">${planStatus(ctx, p.status)}${visPill(ctx, p)}${p.mine ? '' : `<span class="small muted">${th('gmt.by', { name: p.ownerName || memberName(ctx, p.ownerId) })}</span>`}</div>${planWhen(ctx, p)}
      <p class="small muted num" data-key="tot">${th('scn.nScenes', { n: tot.count })}${tot.planned ? ` · ${th('scn.plannedTotal', { t: spentTxt(tot.planned * 60) })}` : ''}${tot.played ? ` · ${th('scn.playedN', { n: tot.played })}` : ''}${tot.spent ? ` · ${th('scn.spentTotal', { t: spentTxt(tot.spent) })}` : ''}</p>
      ${p.from ? `<p class="small">${th('scn.planFrom', { title: p.from.title })} <a href="${esc(planHref(ctx, p.from.id))}">${th('scn.open')}</a></p>` : ''}
      ${p.to ? `<p class="small">${ctx.icon('chevron-right')} <a href="${esc(planHref(ctx, p.to.id))}">${th('scn.planTo', { title: p.to.title })}</a></p>` : ''}
    </div><div class="row">${tools}</div></header>`;
  const conduct = live && !closed ? `<section class="card sc-conduct" data-key="conduct" aria-labelledby="sc-c-h"><h2 id="sc-c-h" class="mj-sub">${ctx.icon('flame')}${th('scn.conduct')}</h2>${planLive(ctx, p)}</section>` : '';
  const scenes = n ? `<ol class="sc-list" data-lay-edit="1" data-flow="col" data-key="scenes" aria-label="${th('scn.scenes')}">${p.scenes.map((s, i) => sceneCard(ctx, p, s, i, n)).join('')}</ol>`
    : emptyBox(ctx, 'scn.noScenes');
  const add = n < LIMITS.scenes ? `<div class="row"><button type="button" class="btn primary" data-a="sc-add">${ctx.icon('plus')}<span>${th('scn.addScene')}</span></button></div>` : '';
  const clues = `<section class="card sc-pclues" data-key="pclues" aria-labelledby="sc-pc-h"><div class="card-h"><h2 id="sc-pc-h">${ctx.icon('search')}${th('scn.planClues')}</h2><button type="button" class="btn sm" data-a="sc-plan-clues">${ctx.icon('edit')}<span>${th('mj.edit')}</span></button></div>
    <p class="hint">${th('scn.planCluesHint')}</p>${p.clues.length ? `<div class="sc-refs">${p.clues.map((r) => refChip(ctx, r, 'clues')).join('')}</div>` : `<p class="muted small">${th('scn.planCluesNone')}</p>`}</section>`;
  const notes = p.body ? `<section class="card" data-key="notes" aria-labelledby="sc-n-h"><h2 id="sc-n-h" class="mj-sub">${ctx.icon('note')}${th('scn.f.planNotes')}</h2><div class="prose small">${ctx.md(p.body)}</div></section>` : '';
  const unplayed = p.scenes.filter((s) => ['todo', 'live', 'skipped'].includes(s.status)).length;
  const foot = `<div class="row wrap sc-plan-foot" data-key="foot">
      ${!closed && unplayed && p.status !== 'draft' ? `<button type="button" class="btn" data-a="sc-slip" data-plan="${esc(p.id)}">${ctx.icon('chevron-right')}<span>${th('scn.slip.open')}</span></button>` : ''}
      ${!closed && p.status === 'draft' ? `<button type="button" class="btn" data-a="sc-op" data-op="next" data-plan="${esc(p.id)}">${ctx.icon('flame')}<span>${th('scn.playNow')}</span></button>` : ''}
      ${closed ? `<button type="button" class="btn" data-a="sc-op" data-op="reopen" data-plan="${esc(p.id)}">${ctx.icon('undo')}<span>${th('scn.reopen')}</span></button>` : `<button type="button" class="btn ghost" data-a="sc-close">${ctx.icon('check')}<span>${th('scn.close')}</span></button>`}
      ${p.mine ? `<button type="button" class="btn ghost danger" data-a="sc-plan-del">${ctx.icon('trash')}<span>${th('scn.delPlan')}</span></button>` : ''}
    </div>`;
  // 3.2 (lot 10, MJ7) : marques ouvertes du carnet de bord (sessions passées), à ajouter au plan
  const carried = closed ? '' : carriedBlock(ctx, p);
  return `${back}${header}${conduct}<section class="stack tight" data-key="scs" aria-labelledby="sc-s-h"><div class="row between"><h2 id="sc-s-h" class="mj-h2">${th('scn.scenes')}</h2>${n > 1 ? `<span class="small muted">${th('scn.reorderHint')}</span>` : ''}</div>${scenes}${add}</section>${carried}${clues}${notes}${foot}`;
}

// ------------------------------------------------------------ indices à placer
function cluesPage(ctx) {
  const { th } = ctx;
  const q = ctx.use(cluesKey(ctx));
  if (denied(q)) return gmOnly(ctx);
  const top = `${head(ctx, 'scn.clues.title', 'scn.clues.intro')}${tabs(ctx, 'clues')}`;
  if (q.loading && !q.data) return top + skel(3);
  if (q.error) return top + errBox(ctx, q.error);
  const items = q.data.items || [];
  const row = (c) => `<li class="sc-clue" data-key="c-${esc(c.id)}"><div class="grow"><a class="t" href="${esc(ctx.href({ cid: ctx.cid, view: 'wiki', id: c.id }))}">${esc(c.title)}</a>${c.excerpt ? `<span class="s">${esc(c.excerpt)}</span>` : ''}
      ${c.places.length ? `<ul class="sc-places">${c.places.map((pl) => `<li><a href="${esc(planHref(ctx, pl.plan))}">${esc(pl.planTitle)}</a>${pl.sceneTitle ? ` › ${esc(pl.sceneTitle)}` : ` › ${th('scn.clues.planLevel')}`}</li>`).join('')}</ul>` : ''}</div>
    <span class="row nowrap">${c.found ? `<span class="pill ok">${ctx.icon('check')}<span>${th('scn.clue.found')}</span></span>` : ''}<button type="button" class="btn sm" data-a="sc-place" data-id="${esc(c.id)}">${ctx.icon('pin')}<span>${th('scn.clues.place')}</span></button></span></li>`;
  const groups = [
    ['todo', 'scn.clues.unplaced', items.filter((c) => !c.found && !c.places.length)],
    ['placed', 'scn.clues.placed', items.filter((c) => !c.found && c.places.length)],
    ['found', 'scn.clues.found', items.filter((c) => c.found)],
  ];
  const body = items.length ? groups.filter(([, , l]) => l.length).map(([id, k, l]) => `<section class="card" data-key="g-${id}" aria-labelledby="sc-g-${id}"><h2 id="sc-g-${id}" class="mj-sub">${th(k, { n: l.length })}</h2><ul class="list sc-clues">${l.map(row).join('')}</ul></section>`).join('')
    : `<div class="card empty" data-key="none"><p>${th('scn.clues.none')}</p></div>`;
  return `${top}${body}`;
}

// ------------------------------------------------------------ éditeurs
/** Données d'entrée d'une scène (identifiants seulement) à partir de la scène lue. */
const rawScene = (s) => ({ id: s.id, title: s.title, hook: s.hook, place: s.place?.id || null, npcs: s.npcs.map((r) => r.id), encounters: s.encounters.map((r) => r.id), handouts: s.handouts.map((r) => r.id), clues: s.clues.map((r) => r.id), notes: s.notes, minutes: s.minutes, ambiance: s.ambiance?.id || null, music: s.music || null, image: s.image || null, caption: s.caption || '' });
const curPlan = (ctx) => ctx.store.get(planKey(ctx, ctx.route.id));
async function savePlan(ctx, plan, body) {
  try {
    const r = await ctx.api.put(planKey(ctx, plan.id), { ...body, ifVersion: plan.version }, { queue: false, label: 'scenes' });
    ctx.store.set(planKey(ctx, plan.id), r);
    refreshScenes(ctx);
    return r;
  } catch (x) {
    if (x.status === 409) { ctx.store.invalidate(planKey(ctx, plan.id), { exact: true }); throw new Error(t('scn.conflict')); }
    throw x;
  }
}
const listOf = async (ctx, path) => { const k = ctx.path(path); return (ctx.store.get(k) || await ctx.api.get(k)).items || []; };

/** Sélecteur de fiches d'une scène (pastilles retirables, champ avec suggestions). */
function pickerHtml(ctx, kind, label, items, picked, { single = false, create = false } = {}) {
  const dl = `sc-dl-${kind}`;
  return `<div class="field full sc-pick" data-pick="${kind}"${single ? ' data-single="1"' : ''}${create ? ' data-create="1"' : ''}>
    <label for="sc-in-${kind}">${ctx.th(label)}</label>
    <div class="chips sc-picked" aria-live="polite">${picked.map((r) => chipHtml(ctx, r)).join('')}</div>
    <div class="row nowrap"><input id="sc-in-${kind}" list="${dl}" autocomplete="off" placeholder="${ctx.th(create ? 'scn.pick.phCreate' : 'scn.pick.ph')}"><button type="button" class="btn" data-add aria-label="${ctx.th('scn.pick.addOf', { what: ctx.t(label) })}">${ctx.icon('plus')}</button></div>
    <datalist id="${dl}">${items.map((e) => `<option value="${esc(e.title)}"></option>`).join('')}</datalist></div>`;
}
const chipHtml = (ctx, r) => `<span class="chip sc-pk" data-id="${esc(r.id || '')}" data-title="${esc(r.title || '')}"><span>${r.missing ? ctx.th('scn.ref.missing') : esc(r.title)}${r.id ? '' : ` <small>(${ctx.th('scn.pick.new')})</small>`}</span><button type="button" class="iconbtn sm" data-rm aria-label="${ctx.th('scn.pick.rmOf', { title: r.missing ? ctx.t('scn.ref.missing') : r.title })}">${ctx.icon('x')}</button></span>`;
/** Branche les sélecteurs d'un formulaire ; renvoie read(kind) → [{ id, title }]. */
function wirePickers(ctx, root, lists) {
  for (const box of root.querySelectorAll('[data-pick]')) {
    const kind = box.dataset.pick;
    const input = box.querySelector('input');
    const picked = box.querySelector('.sc-picked');
    const err = root.querySelector('.form-err');
    const add = () => {
      const v = input.value.trim();
      if (!v) return;
      const hit = findByTitle(lists[kind], v);
      if (!hit && !box.dataset.create) { err.textContent = t('scn.pick.unknown', { title: v }); return; }
      err.textContent = '';
      const ids = Array.from(picked.querySelectorAll('[data-title]')).map((x) => (x.dataset.id || x.dataset.title).toLowerCase());
      if (ids.includes((hit?.id || v).toLowerCase())) { input.value = ''; return; }
      if (box.dataset.single) picked.innerHTML = '';
      picked.insertAdjacentHTML('beforeend', chipHtml(ctx, hit ? { id: hit.id, title: hit.title } : { id: '', title: v }));
      input.value = '';
      input.focus();
    };
    box.querySelector('[data-add]').onclick = add;
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); add(); } });
    input.addEventListener('change', () => { if (findByTitle(lists[kind], input.value)) add(); });
    picked.addEventListener('click', (ev) => { const b = ev.target.closest('[data-rm]'); if (b) { b.closest('.sc-pk').remove(); input.focus(); } });
  }
  return (kind) => Array.from(root.querySelectorAll(`[data-pick="${kind}"] .sc-pk`)).map((x) => ({ id: x.dataset.id || null, title: x.dataset.title }));
}
/** Indices nouveaux (titre sans fiche) : créés comme fiches « indice » réservées aux MJ (ou au MJ seul, plan « Moi seul »). */
async function createClues(ctx, plan, list) {
  const out = [];
  for (const c of list) {
    if (c.id) { out.push(c.id); continue; }
    const e = await ctx.api.post(ctx.path('/entries'), { type: 'clue', title: c.title.slice(0, 200), visibility: plan.visibility === 'gm' ? 'gm' : 'private', ...(plan.expedition?.id ? { parentId: plan.expedition.id } : {}) }, { queue: false, label: 'clue' });
    out.push(e.id);
  }
  if (list.some((c) => !c.id)) refreshEntries(ctx);
  return out;
}
async function sceneLists(ctx) {
  const [people, encounters, handouts, clues, ambiances, musique] = await Promise.all([
    listOf(ctx, '/entries?type=npc,place&limit=300&sort=title'),
    listOf(ctx, '/entries?type=encounter&limit=100'),
    listOf(ctx, '/entries?type=handout&limit=100'),
    listOf(ctx, '/entries?type=clue&limit=300&sort=title'),
    // 3.0 (lot 4, MJ11) : ambiances du MJ (module « Ambiance sonore » éteint : aucune)
    moduleOn('ambiance') ? ctx.api.get(ctx.path('/ambiance')).then((r) => r?.items || []).catch(() => []) : Promise.resolve([]),
    // 4.0 (musique) : playlist de la campagne du MJ (proposée comme musique de scène) ; module éteint : rien
    moduleOn('ambiance') ? ctx.api.get(ctx.path('/musique')).catch(() => null) : Promise.resolve(null),
  ]);
  return { place: people.filter((e) => e.type === 'place'), npcs: people.filter((e) => e.type === 'npc'), encounters, handouts, clues, ambiances, musique };
}

/** 4.0 (musique) : champ « Musique de la scène » (lien Spotify ou YouTube, playlist de la campagne, lancement auto). */
function musicField(ctx, s, mu) {
  const { th } = ctx;
  const pl = mu.spotify?.playlist;
  return `<div class="field full sc-music" data-key="sc-music"><label for="sc-f-mu">${th('mu.scene.label')}</label>
    <div class="row nowrap"><input id="sc-f-mu" name="music" type="url" inputmode="url" maxlength="500" value="${esc(musicLink(s.music))}" placeholder="${th('mu.scene.ph')}" autocomplete="off">
    ${pl ? `<button type="button" class="btn sm" data-mu-pl="${esc(pl.url)}">${ctx.icon('volume')}<span>${th('mu.scene.usePl')}</span></button>` : ''}</div>
    <span class="hint">${th('mu.scene.hint')}</span>
    <label class="check"><input type="checkbox" name="musicAuto"${s.music?.auto ? ' checked' : ''}><span>${th('mu.scene.auto')}</span></label></div>`;
}
/** Musique lue dans le formulaire : null (aucune), false (lien invalide) ou { kind, …, title, auto }. */
function readMusic(f, scene) {
  const input = f.querySelector('[name="music"]');
  if (!input) return scene?.music || null;
  const v = input.value.trim();
  if (!v) return null;
  const m = parseMusicLink(v);
  if (!m) return false;
  const same = scene?.music && musicLink(scene.music) === musicLink({ ...m });
  return { ...m, title: same ? scene.music.title || '' : '', auto: !!f.querySelector('[name="musicAuto"]')?.checked };
}

/** Éditeur d'une scène (nouvelle ou existante). */
async function sceneEditor(ctx, plan, scene = null) {
  const lists = await sceneLists(ctx);
  const s = scene || { title: '', hook: '', place: null, npcs: [], encounters: [], handouts: [], clues: [], notes: '', minutes: 0 };
  const { th } = ctx;
  const body = `<form class="form sc-scenef" novalidate>
    <div class="field full"><label for="sc-f-title">${th('scn.f.title')} <span class="req" aria-hidden="true">*</span></label><input id="sc-f-title" name="title" maxlength="${LIMITS.title}" required value="${esc(s.title)}" autocomplete="off"></div>
    <div class="field full"><label for="sc-f-hook">${th('scn.f.hook')}</label><textarea id="sc-f-hook" name="hook" rows="2" maxlength="${LIMITS.hook}" placeholder="${th('scn.f.hookPh')}">${esc(s.hook)}</textarea></div>
    ${pickerHtml(ctx, 'place', 'scn.f.place', lists.place, s.place ? [s.place] : [], { single: true })}
    ${pickerHtml(ctx, 'npcs', 'scn.f.npcs', lists.npcs, s.npcs)}
    ${pickerHtml(ctx, 'encounters', 'scn.f.encounters', lists.encounters, s.encounters)}
    ${pickerHtml(ctx, 'handouts', 'scn.f.handouts', lists.handouts, s.handouts)}
    ${pickerHtml(ctx, 'clues', 'scn.f.clues', lists.clues, s.clues, { create: true })}
    ${lists.ambiances.length ? `<div class="field"><label for="sc-f-amb">${th('cin.amb.scene')}</label><select id="sc-f-amb" name="ambiance"><option value="">${th('cin.amb.sceneNone')}</option>${lists.ambiances.map((a) => `<option value="${esc(a.id)}"${s.ambiance?.id === a.id ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select><span class="hint">${th('cin.amb.sceneHint')}</span></div>` : ''}
    ${lists.musique ? musicField(ctx, s, lists.musique) : ''}
    ${illustrationField(ctx, s)}
    <div class="field"><label for="sc-f-min">${th('scn.f.minutes')}</label><input id="sc-f-min" name="minutes" type="number" inputmode="numeric" min="0" max="${LIMITS.minutes}" step="5" value="${s.minutes || ''}"></div>
    <div class="field full"><label for="sc-f-notes">${th('scn.f.notes')}</label><textarea id="sc-f-notes" name="notes" rows="5" maxlength="${LIMITS.notes}" placeholder="${th('scn.f.notesPh')}">${esc(s.notes)}</textarea><span class="hint">${th('scn.f.notesHint')}</span></div>
    <div class="form-err" role="alert"></div><button type="submit" hidden></button></form>`;
  const sh = sheet({
    title: `${ctx.icon('mjChecklist')} ${th(scene ? 'scn.editScene' : 'scn.addScene')}`, body, wide: true,
    foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${ctx.icon('check')}<span>${th('ui.save')}</span></button>`,
  });
  const f = sh.el.querySelector('form');
  const read = wirePickers(ctx, f, lists);
  const ill = wireIllustration(ctx, f, s); // 4.0 (immersion-scenes)
  f.querySelector('[data-mu-pl]')?.addEventListener('click', (ev) => { const i = f.querySelector('[name="music"]'); if (i) { i.value = ev.currentTarget.dataset.muPl; i.focus(); } });
  setTimeout(() => f.querySelector('[name="title"]')?.focus(), 40);
  const ok = sh.el.querySelector('[data-ok]');
  const save = async (ev) => {
    ev?.preventDefault();
    const err = f.querySelector('.form-err');
    err.textContent = ''; // une erreur d'un essai précédent (titre, lien de musique) ne bloque pas le suivant
    const title = f.querySelector('[name="title"]').value.trim();
    if (!title) { err.textContent = ctx.t('ui.required', { label: ctx.t('scn.f.title') }); return; }
    // une saisie restée dans un champ de fiche compte (le MJ n'a pas forcément touché « + »)
    for (const box of f.querySelectorAll('[data-pick]')) if (box.querySelector('input').value.trim()) box.querySelector('[data-add]').click();
    if (err.textContent) return;
    // 4.0 (musique) : lien Spotify ou YouTube de la scène
    const mu = readMusic(f, scene);
    if (mu === false) { err.textContent = ctx.t('mu.scene.bad'); return; }
    if (ill.busy()) { err.textContent = ctx.t('imm.ed.wait'); return; }
    ok.disabled = true;
    try {
      const cur = ctx.store.get(planKey(ctx, plan.id)) || plan;
      const clueIds = await createClues(ctx, cur, read('clues'));
      const ids = (k) => read(k).map((x) => x.id).filter(Boolean);
      const next = { ...(scene ? { id: scene.id } : {}), title, hook: f.querySelector('[name="hook"]').value, place: ids('place')[0] || null, npcs: ids('npcs'), encounters: ids('encounters'), handouts: ids('handouts'), clues: clueIds, notes: f.querySelector('[name="notes"]').value, minutes: Number(f.querySelector('[name="minutes"]').value) || 0,
        ambiance: f.querySelector('[name="ambiance"]') ? f.querySelector('[name="ambiance"]').value || null : scene?.ambiance?.id || null,
        music: mu, ...ill() };
      const scenes = scene ? cur.scenes.map((x) => (x.id === scene.id ? next : rawScene(x))) : [...cur.scenes.map(rawScene), next];
      await savePlan(ctx, cur, { scenes });
      sh.close(true);
      ctx.toast(ctx.t('ui.saved'), { type: 'ok' });
    } catch (x) { ok.disabled = false; err.textContent = x.message; }
  };
  f.addEventListener('submit', save);
  ok.onclick = save;
}

/** Nouveau plan, ou titre, soirée, sortie, partage et notes d'un plan. */
async function planEditor(ctx, plan = null, preset = {}) {
  const list = ctx.store.get(plansKey(ctx)) || await ctx.api.get(plansKey(ctx));
  const { th } = ctx;
  const sessions = [...(list.sessions || [])];
  if (plan?.session && !plan.session.missing && !sessions.some((s) => s.id === plan.session.id)) sessions.unshift(plan.session);
  const exps = [...(list.expeditions || [])];
  if (plan?.expedition && !plan.expedition.missing && !exps.some((x) => x.id === plan.expedition.id)) exps.unshift(plan.expedition);
  const sid0 = plan ? plan.session?.id || '' : preset.sessionId || '';
  const xid0 = plan ? plan.expedition?.id || '' : preset.expeditionId || '';
  const canVis = !plan || plan.mine;
  const vis0 = plan?.visibility === 'gm' ? 'gm' : 'private';
  // MJ invité : une sortie (la sienne) est obligatoire ; seul un MJ de la campagne détache un plan de sa sortie
  const guest = !list.gm;
  const body = `<form class="form" novalidate>
    <div class="field full"><label for="sc-p-title">${th('scn.f.planTitle')} <span class="req" aria-hidden="true">*</span></label><input id="sc-p-title" name="title" maxlength="${LIMITS.title}" required value="${esc(plan?.title ?? preset.title ?? '')}" autocomplete="off" placeholder="${th('scn.f.planTitlePh')}"></div>
    <div class="field full"><label for="sc-p-ses">${th('scn.f.session')}</label><select id="sc-p-ses" name="sessionId"><option value="">${th('scn.f.sessionNone')}</option>${sessions.map((s) => `<option value="${esc(s.id)}"${s.id === sid0 ? ' selected' : ''}>${esc(s.title)}${s.date ? ` · ${esc(ctx.fmtDate(s.date, 'short'))}` : ''}${s.status === 'live' ? ` · ${ctx.th('scn.sessionLive')}` : ''}</option>`).join('')}</select><span class="hint">${th('scn.f.sessionHint')}</span></div>
    ${exps.length ? `<div class="field full"><label for="sc-p-exp">${th('scn.f.expedition')}</label><select id="sc-p-exp" name="expeditionId"${guest && plan ? ' disabled' : ''}>${guest ? '' : `<option value="">${th('scn.f.expeditionNone')}</option>`}${exps.map((x) => `<option value="${esc(x.id)}"${x.id === xid0 ? ' selected' : ''}>${esc(x.title)}${x.date ? ` · ${esc(ctx.fmtDate(x.date, 'short'))}` : ''}</option>`).join('')}</select></div>` : ''}
    ${canVis ? `<fieldset class="field full"><legend>${th('gmt.vis.who')}</legend><div class="seg">${[['private', 'gmt.vis.me'], ['gm', 'gmt.vis.gm']].map(([v, k]) => `<label><input type="radio" name="vis" value="${v}"${v === vis0 ? ' checked' : ''}><span>${th(k)}</span></label>`).join('')}</div><div class="hint">${th('scn.f.visHint')}</div></fieldset>` : `<p class="small muted">${th('scn.f.visOther')}</p>`}
    <div class="field full"><label for="sc-p-body">${th('scn.f.planNotes')}</label><textarea id="sc-p-body" name="body" rows="4" maxlength="${LIMITS.body}" placeholder="${th('scn.f.planNotesPh')}">${esc(plan?.body || '')}</textarea></div>
    <div class="form-err" role="alert"></div><button type="submit" hidden></button></form>`;
  const sh = sheet({
    title: `${ctx.icon('mjChecklist')} ${th(plan ? 'scn.editPlan' : 'scn.new')}`, body, wide: true,
    foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${ctx.icon('check')}<span>${th(plan ? 'ui.save' : 'scn.create')}</span></button>`,
  });
  const f = sh.el.querySelector('form');
  setTimeout(() => f.querySelector('[name="title"]')?.focus(), 40);
  const ok = sh.el.querySelector('[data-ok]');
  const save = async (ev) => {
    ev?.preventDefault();
    const err = f.querySelector('.form-err');
    const title = f.querySelector('[name="title"]').value.trim();
    if (!title) { err.textContent = ctx.t('ui.required', { label: ctx.t('scn.f.planTitle') }); return; }
    const input = { title, body: f.querySelector('[name="body"]').value, sessionId: f.querySelector('[name="sessionId"]').value || null };
    const xs = f.querySelector('[name="expeditionId"]');
    if (xs && !xs.disabled) input.expeditionId = xs.value || null;
    if (canVis) input.visibility = f.querySelector('[name="vis"]:checked')?.value === 'gm' ? 'gm' : 'private';
    ok.disabled = true;
    try {
      if (plan) await savePlan(ctx, plan, input);
      else {
        const r = await ctx.api.post(ctx.path('/scenes'), input, { queue: false, label: 'scenes' });
        ctx.store.set(planKey(ctx, r.id), r);
        refreshScenes(ctx);
        sh.close(true);
        ctx.go(planHref(ctx, r.id));
        return;
      }
      sh.close(true);
      ctx.toast(ctx.t('ui.saved'), { type: 'ok' });
    } catch (x) { ok.disabled = false; err.textContent = x.message; }
  };
  f.addEventListener('submit', save);
  ok.onclick = save;
}

/** Indices à placer d'un plan (sans scène précise). */
async function planCluesEditor(ctx, plan) {
  const lists = await sceneLists(ctx);
  const body = `<form class="form" novalidate>${pickerHtml(ctx, 'clues', 'scn.planClues', lists.clues, plan.clues, { create: true })}<p class="hint">${ctx.th('scn.planCluesHint')}</p><div class="form-err" role="alert"></div></form>`;
  const sh = sheet({
    title: `${ctx.icon('search')} ${ctx.th('scn.planClues')}`, body,
    foot: `<button type="button" class="btn ghost" data-close>${ctx.th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${ctx.icon('check')}<span>${ctx.th('ui.save')}</span></button>`,
  });
  const f = sh.el.querySelector('form');
  const read = wirePickers(ctx, f, lists);
  const ok = sh.el.querySelector('[data-ok]');
  ok.onclick = async () => {
    const box = f.querySelector('[data-pick]');
    if (box.querySelector('input').value.trim()) box.querySelector('[data-add]').click();
    ok.disabled = true;
    try {
      const cur = ctx.store.get(planKey(ctx, plan.id)) || plan;
      await savePlan(ctx, cur, { clues: await createClues(ctx, cur, read('clues')) });
      sh.close(true);
      ctx.toast(ctx.t('ui.saved'), { type: 'ok' });
    } catch (x) { ok.disabled = false; f.querySelector('.form-err').textContent = x.message; }
  };
}

/** « Placer… » un indice : dans une ou plusieurs scènes des plans ouverts, ou parmi les indices d'un plan. */
function placeSheet(ctx, clue) {
  const data = ctx.store.get(cluesKey(ctx));
  const plans = data?.plans || [];
  const on = new Set(clue.places.map((p) => `${p.plan}:${p.scene || ''}`));
  const { th } = ctx;
  const body = plans.length ? `<form class="form sc-placef" novalidate><p class="small">${th('scn.clues.placeIntro', { title: clue.title })}</p>${plans.map((p) => `<fieldset class="field full" data-key="pp-${esc(p.id)}"><legend>${esc(p.title)}${p.session && !p.session.missing ? ` · ${esc(p.session.title)}` : ''}</legend>
      <label class="check"><input type="checkbox" name="pl" value="${esc(p.id)}:"${on.has(`${p.id}:`) ? ' checked' : ''}><span>${th('scn.clues.planLevel')}</span></label>
      ${p.scenes.map((s) => `<label class="check"><input type="checkbox" name="pl" value="${esc(p.id)}:${esc(s.id)}"${on.has(`${p.id}:${s.id}`) ? ' checked' : ''}><span>${esc(s.title)}<small>${ctx.t('scn.st.' + s.status)}</small></span></label>`).join('')}</fieldset>`).join('')}<div class="form-err" role="alert"></div></form>`
    : `<p class="muted">${th('scn.clues.noPlans')}</p>`;
  const sh = sheet({
    title: `${ctx.icon('pin')} ${th('scn.clues.placeTitle', { title: clue.title })}`, body, wide: true,
    foot: plans.length ? `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${ctx.icon('check')}<span>${th('ui.save')}</span></button>` : `<button type="button" class="btn primary" data-close>${th('ui.ok')}</button>`,
  });
  const ok = sh.el.querySelector('[data-ok]');
  if (!ok) return;
  ok.onclick = async () => {
    const places = Array.from(sh.el.querySelectorAll('[name="pl"]:checked')).map((x) => { const [plan, scene] = x.value.split(':'); return { plan, scene: scene || null }; });
    ok.disabled = true;
    try {
      const r = await ctx.api.put(ctx.path(`/scenes/clues/${encodeURIComponent(clue.id)}`), { places }, { queue: false, label: 'scenes' });
      ctx.store.set(cluesKey(ctx), r);
      refreshScenes(ctx);
      sh.close(true);
      ctx.toast(ctx.t('ui.saved'), { type: 'ok' });
    } catch (x) { ok.disabled = false; sh.el.querySelector('.form-err').textContent = x.message; }
  };
}

/** Déplace une scène (bouton, clavier ou glisser) : geste « move » du serveur, annulable. */
async function moveScene(ctx, planId, sceneId, to) {
  const plan = ctx.store.get(planKey(ctx, planId));
  const from = plan ? plan.scenes.findIndex((s) => s.id === sceneId) : -1;
  if (from < 0 || to === from || to < 0 || to >= plan.scenes.length) return;
  await planOp(ctx, planId, 'move', { scene: sceneId, to });
  ctx.announce(ctx.t('scn.moved', { pos: to + 1, n: plan.scenes.length }));
  ctx.pushUndo(ctx.t('scn.undoMove'), () => planOp(ctx, planId, 'move', { scene: sceneId, to: from }));
  setTimeout(() => document.querySelector(`.sc-list [data-w="${CSS.escape(sceneId)}"] .wd-grip`)?.focus(), 60);
}
let dragOn = false;

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'scenes', scope: 'campaign', title: 'nav.scenes', icon: 'mjChecklist', nav: true, order: 61, roles: ['gm'], space: 'mj', spaceAfter: 'preparation' };
export default {
  ...lazy,
  onEnter() {
    if (dragOn) return;
    dragOn = true;
    installDrag((sceneId, to) => {
      const ctx = app.ctx();
      if (ctx.view?.id !== 'scenes' || !ctx.route.id) return;
      moveScene(ctx, ctx.route.id, sceneId, to).catch((x) => ctx.toast(x.message, { type: 'bad' }));
    }, (grid) => grid.classList.contains('sc-list'));
  },
  render(ctx) {
    if (!ctx.campaign) return skel(3);
    const tab = tabOf(ctx);
    if (tab === 'plan') return planPage(ctx);
    if (tab === 'clues') return cluesPage(ctx);
    if (tab === 'live') {
      return `${head(ctx, 'scn.tab.liveTitle', 'scn.liveIntro')}${tabs(ctx, 'live')}<section class="card sc-tonight" data-key="tonight">${currentBody(ctx, { panel: false })}</section>`;
    }
    return listPage(ctx);
  },
  keys: {
    'sc-move': (ev, el, ctx) => {
      const delta = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[ev.key];
      const plan = curPlan(ctx);
      const sceneId = el.closest('[data-w]')?.dataset.w;
      if (!plan || !sceneId) return false;
      const i = plan.scenes.findIndex((s) => s.id === sceneId);
      let to;
      if (delta) to = i + delta; else if (ev.key === 'Home') to = 0; else if (ev.key === 'End') to = plan.scenes.length - 1; else return false;
      moveScene(ctx, plan.id, sceneId, to).catch((x) => ctx.toast(x.message, { type: 'bad' }));
      return true;
    },
  },
  actions: {
    ...liveActions,
    'sc-new': (el, ctx) => planEditor(ctx, null, { expeditionId: expOf(ctx) || undefined }),
    'sc-new-for': (el, ctx) => planEditor(ctx, null, { sessionId: el.dataset.session, title: el.dataset.title }),
    'sc-all': (el, ctx) => ctx.set({ scAll: true }),
    'sc-plan-edit': (el, ctx) => { const p = curPlan(ctx); if (p) planEditor(ctx, p); },
    'sc-plan-clues': (el, ctx) => { const p = curPlan(ctx); if (p) planCluesEditor(ctx, p); },
    'sc-add': (el, ctx) => { const p = curPlan(ctx); if (p) sceneEditor(ctx, p); },
    'sc-edit': (el, ctx) => { const p = curPlan(ctx); const s = p?.scenes.find((x) => x.id === el.dataset.id); if (s) sceneEditor(ctx, p, s); },
    'sc-up': (el, ctx) => { const p = curPlan(ctx); const i = p ? p.scenes.findIndex((s) => s.id === el.dataset.id) : -1; if (i > 0) return moveScene(ctx, p.id, el.dataset.id, i - 1); },
    'sc-down': (el, ctx) => { const p = curPlan(ctx); const i = p ? p.scenes.findIndex((s) => s.id === el.dataset.id) : -1; if (p && i >= 0 && i < p.scenes.length - 1) return moveScene(ctx, p.id, el.dataset.id, i + 1); },
    'sc-del': async (el, ctx) => {
      const p = curPlan(ctx);
      const s = p?.scenes.find((x) => x.id === el.dataset.id);
      if (!s || !(await ctx.confirm(ctx.t('scn.delQ', { title: s.title }), { danger: true, ok: ctx.t('scn.del') }))) return;
      const before = p.scenes.map(rawScene);
      const r = await savePlan(ctx, p, { scenes: before.filter((x) => x.id !== s.id) });
      ctx.toast(ctx.t('scn.deleted', { title: s.title }), { action: { label: ctx.t('mj.undo'), run: async () => { const cur = ctx.store.get(planKey(ctx, p.id)) || r; await savePlan(ctx, cur, { scenes: before }); } } });
    },
    'sc-close': async (el, ctx) => {
      const p = curPlan(ctx);
      if (!p) return;
      const left = p.scenes.filter((s) => ['todo', 'live'].includes(s.status)).length;
      if (left && !(await ctx.confirm(ctx.t('scn.closeQ', { n: left }), { ok: ctx.t('scn.close') }))) return;
      await planOp(ctx, p.id, 'close');
      ctx.pushUndo(ctx.t('scn.undoClose'), () => planOp(ctx, p.id, 'reopen'));
    },
    'sc-plan-del': async (el, ctx) => {
      const p = curPlan(ctx);
      if (!p || !p.mine || !(await ctx.confirm(ctx.t('scn.delPlanQ', { title: p.title }), { danger: true, ok: ctx.t('scn.delPlan') }))) return;
      await ctx.api.del(ctx.path(`/entries/${encodeURIComponent(p.id)}`), { queue: false, label: 'scenes' });
      refreshScenes(ctx);
      ctx.go(ctx.href({ cid: ctx.cid, view: 'scenes' }));
      const restore = async () => { await ctx.api.post(ctx.path(`/entries/${encodeURIComponent(p.id)}/restore`), {}, { queue: false }); refreshScenes(ctx); };
      ctx.pushUndo(ctx.t('scn.planDeleted'), restore);
      ctx.toast(ctx.t('scn.planDeleted'), { action: { label: ctx.t('mj.undo'), run: restore } });
    },
    'sc-place': (el, ctx) => { const c = (ctx.store.get(cluesKey(ctx))?.items || []).find((x) => x.id === el.dataset.id); if (c) placeSheet(ctx, c); },
    'sc-slip': (el, ctx) => openSlip(ctx, el.dataset.plan),
    // 3.2 (lot 10, MJ7) : une marque du carnet de bord devient une scène du plan (la marque reste ouverte, « dans ce plan »)
    'lgb-to-plan': async (el, ctx) => {
      const p = curPlan(ctx);
      const x = (ctx.store.get(logbookKey(ctx))?.carried || []).find((i) => i.id === el.dataset.id);
      if (!p || !x || p.scenes.length >= LIMITS.scenes) return;
      const kind = ctx.t('lgb.k.' + x.kind);
      const title = (x.text || kind).slice(0, LIMITS.title);
      const notes = `${ctx.t('lgb.sceneNote', { kind })}${x.userName ? ` ${ctx.t('lgb.for', { name: x.characterName || x.userName })}` : ''}`;
      el.disabled = true;
      try {
        await savePlan(ctx, p, { scenes: [...p.scenes.map(rawScene), { title, hook: '', place: null, npcs: [], encounters: [], handouts: [], clues: [], notes, minutes: 0, ambiance: null }] });
        await ctx.api.patch(ctx.path(`/logbook/${encodeURIComponent(x.id)}`), { planId: p.id }, { queue: false, label: 'logbook' });
        refreshLogbook(ctx);
        ctx.toast(ctx.t('lgb.toPlanDone', { title }), { type: 'ok' });
      } finally { if (el.isConnected) el.disabled = false; }
    },
  },
};

/* Conduite de séance en scènes (2.9, M10) : la scène en cours, commune au panneau « Scène en cours » de l'écran du MJ
   et à la page d'un plan (vue Scènes). Gestes d'un toucher : scène suivante, jouée, passée, révéler un document,
   lancer une rencontre, montrer un lieu ou un PNJ sur l'écran de table, marquer un indice trouvé ; en fin de soirée,
   faire glisser ce qui n'a pas été joué vers la soirée suivante (sur proposition, jamais tout seul).
   Tout passe par /api/campaigns/:cid/scenes (services/scenes.js vérifie les droits) ; révéler un document et lancer une
   rencontre réutilisent les gestes existants (views/_mj-flows.js). */
import { esc } from '../core/util.js';
import { t } from '../core/i18n.js';
import { sheet } from '../core/dom.js';
import { revealHandout, launchEncounter } from './_mj-flows.js';
import { skelLines, errBox, refreshEntries } from './_mj.js';
import { plansKey, planKey, currentKey, cluesKey, refreshScenes, planHref, refChip, clockHtml, startClock, spentTxt } from './_scenes-ui.js';
import { sceneMusicButton } from './_musique.js'; // 4.0 (musique) : musique de la scène d'un toucher

const post = (ctx, path, body) => ctx.api.post(ctx.path(path), body, { queue: false, label: 'scenes' });
/** Geste de conduite (services/scenes.js op) ; le plan renvoyé remplace celui du cache, le reste est relu. */
export async function planOp(ctx, planId, op, args = {}) {
  const r = await post(ctx, `/scenes/${encodeURIComponent(planId)}/ops`, { op, args });
  ctx.store.set(planKey(ctx, planId), r);
  for (const k of [currentKey(ctx), plansKey(ctx), cluesKey(ctx)]) ctx.store.invalidate(k, { exact: true });
  ctx.store.invalidate(ctx.path('/scenes/session'));
  return r;
}
/** Plan connu du cache (page du plan, ou plan de la soirée en cours). */
export function cachedPlan(ctx, id) {
  const p = ctx.store.get(planKey(ctx, id));
  if (p) return p;
  const c = ctx.store.get(currentKey(ctx))?.plan;
  return c && c.id === id ? c : null;
}
const sceneOf = (plan, id) => (plan?.scenes || []).find((s) => s.id === id) || null;

// ------------------------------------------------------------ scène en cours
function tvBtn(ctx, plan, r) {
  if (!plan.canTv || !r || r.missing) return '';
  const on = plan.tv?.id === r.id;
  return on
    ? `<button type="button" class="iconbtn sm bordered on sc-tvbtn" data-a="sc-tv" data-plan="${esc(plan.id)}" data-id="" aria-pressed="true" aria-label="${ctx.th('scn.tv.offOf', { title: r.title })}" title="${ctx.th('scn.tv.offOf', { title: r.title })}">${ctx.icon('mjScreen')}</button>`
    : `<button type="button" class="iconbtn sm bordered sc-tvbtn" data-a="sc-tv" data-plan="${esc(plan.id)}" data-id="${esc(r.id)}" aria-pressed="false" aria-label="${ctx.th('scn.tv.showOf', { title: r.title })}" title="${ctx.th('scn.tv.showOf', { title: r.title })}">${ctx.icon('mjScreen')}</button>`;
}
/** Fiches de la scène, avec leur geste : écran de table (lieu, PNJ), révéler, lancer, trouvé. */
function sceneLinks(ctx, plan, s) {
  const { th } = ctx;
  const found = new Set((plan.found || []).map((f) => f.id));
  const rows = [];
  if (s.place || s.npcs.length) {
    rows.push(`<div class="sc-refs" data-key="who">${s.place ? refChip(ctx, s.place, 'place', tvBtn(ctx, plan, s.place)) : ''}${s.npcs.map((r) => refChip(ctx, r, 'npcs', tvBtn(ctx, plan, r))).join('')}</div>`);
  }
  if (s.encounters.length) {
    rows.push(`<ul class="sc-acts" data-key="enc">${s.encounters.map((r) => `<li data-key="e-${esc(r.id)}">${refChip(ctx, r, 'encounters')}${r.missing ? '' : r.used ? `<span class="pill line">${th('scn.enc.used')}</span>` : `<button type="button" class="btn sm" data-a="sc-launch" data-id="${esc(r.id)}">${ctx.icon('mjSwords')}<span>${th('mj.enc.launch')}</span></button>`}</li>`).join('')}</ul>`);
  }
  if (s.handouts.length) {
    rows.push(`<ul class="sc-acts" data-key="doc">${s.handouts.map((r) => `<li data-key="h-${esc(r.id)}">${refChip(ctx, r, 'handouts')}${r.missing ? '' : r.revealed ? `<span class="pill ok">${ctx.icon('eye')}<span>${th('scn.ref.revealed')}</span></span>` : `<button type="button" class="btn sm" data-a="sc-reveal" data-id="${esc(r.id)}">${ctx.icon('eye')}<span>${th('mj.doc.reveal')}</span></button>`}</li>`).join('')}</ul>`);
  }
  if (s.clues.length) {
    rows.push(`<ul class="sc-acts" data-key="clue">${s.clues.map((r) => {
      if (r.missing) return `<li data-key="c-${esc(r.id)}">${refChip(ctx, r, 'clues')}</li>`;
      const on = found.has(r.id);
      return `<li data-key="c-${esc(r.id)}">${refChip(ctx, r, 'clues')}<button type="button" class="btn sm${on ? ' on' : ''}" data-a="sc-found" data-plan="${esc(plan.id)}" data-scene="${esc(s.id)}" data-id="${esc(r.id)}" aria-pressed="${on}">${ctx.icon(on ? 'check' : 'search')}<span>${th(on ? 'scn.clue.found' : 'scn.clue.markFound')}</span></button></li>`;
    }).join('')}</ul>`);
  }
  return rows.join('');
}
/** Bloc de la scène en cours (ou la prochaine à jouer), et les scènes suivantes. */
export function planLive(ctx, plan, { panel = false } = {}) {
  startClock();
  const { th } = ctx;
  const cur = plan.current ? sceneOf(plan, plan.current) : null;
  const todo = plan.scenes.filter((s) => s.status === 'todo');
  const idx = cur ? plan.scenes.indexOf(cur) + 1 : 0;
  const counted = plan.scenes.filter((s) => s.status !== 'slipped').length;
  const closed = plan.status === 'closed';
  const head = `<div class="row between wrap sc-live-h" data-key="lh"><a class="sc-live-plan" href="${esc(planHref(ctx, plan.id))}">${ctx.icon('mjChecklist')}<span>${esc(plan.title)}</span></a><span class="small muted num">${th('scn.live.progress', { played: plan.totals.played, total: counted })} · ${esc(spentTxt(plan.totals.spent))}</span></div>`;
  let body;
  if (cur) {
    const over = cur.minutes && cur.spentNow > cur.minutes * 60;
    body = `<article class="sc-now" data-key="now-${esc(cur.id)}" aria-labelledby="sc-now-t">
      <p class="small muted sc-now-n">${th('scn.live.sceneN', { n: idx, total: counted })}</p>
      <h3 id="sc-now-t" class="sc-now-t">${esc(cur.title)}</h3>
      ${cur.hook ? `<p class="sc-hook">${esc(cur.hook)}</p>` : ''}
      <p class="small sc-time${over ? ' warn' : ''}">${ctx.icon('clock')} <span>${th('scn.live.spent')}</span> ${clockHtml(cur)}${cur.minutes ? ` <span class="muted">/ ${th('scn.minutes', { n: cur.minutes })}</span>` : ''}</p>
      ${sceneLinks(ctx, plan, cur)}
      ${cur.notes ? `<details class="sc-notes"${panel ? '' : ' open'}><summary>${th('scn.f.notes')}</summary><div class="prose small">${ctx.md(cur.notes)}</div></details>` : ''}
    </article>`;
  } else if (closed) {
    body = `<p class="muted" data-key="closed">${th('scn.live.closed')}</p>`;
  } else if (todo.length) {
    body = `<p class="muted" data-key="ready">${th(plan.totals.played ? 'scn.live.between' : 'scn.live.ready', { title: todo[0].title })}</p>`;
  } else {
    body = `<p class="muted" data-key="done">${th('scn.live.allDone')}</p>`;
  }
  const nextTitle = cur ? todo.find((s) => plan.scenes.indexOf(s) > plan.scenes.indexOf(cur))?.title || todo[0]?.title : todo[0]?.title;
  const btns = closed ? '' : `<div class="row wrap sc-live-btns" data-key="lb">
      ${cur || todo.length ? `<button type="button" class="btn primary sc-next" data-a="sc-op" data-op="next" data-plan="${esc(plan.id)}">${ctx.icon('mjNext')}<span>${cur ? (nextTitle ? th('scn.live.next') : th('scn.live.finish')) : th('scn.live.start')}</span></button>` : ''}
      ${cur ? `<button type="button" class="btn" data-a="sc-op" data-op="skip" data-plan="${esc(plan.id)}" data-scene="${esc(cur.id)}">${ctx.icon('right')}<span>${th('scn.live.skip')}</span></button>` : ''}
      ${cur ? sceneMusicButton(ctx, cur) : ''}
    </div>${cur && nextTitle ? `<p class="small muted sc-then">${th('scn.live.then', { title: nextTitle })}</p>` : ''}`;
  // les scènes à venir (jouer tout de suite une autre scène que la suivante : un toucher)
  const rest = todo.filter((s) => s !== cur).slice(0, panel ? 3 : 6);
  const upcoming = rest.length && !closed ? `<details class="sc-upcoming" data-key="up"${panel ? '' : ' open'}><summary>${th('scn.live.upcoming', { n: todo.length - (cur && cur.status === 'todo' ? 1 : 0) })}</summary><ul class="list">${rest.map((s) => `<li data-key="u-${esc(s.id)}"><span class="grow"><span class="t">${esc(s.title)}</span>${s.minutes ? `<span class="s">${th('scn.minutes', { n: s.minutes })}</span>` : ''}</span><button type="button" class="btn sm ghost" data-a="sc-op" data-op="start" data-plan="${esc(plan.id)}" data-scene="${esc(s.id)}" aria-label="${th('scn.live.playNowOf', { title: s.title })}">${ctx.icon('flame')}<span>${th('scn.live.playNow')}</span></button></li>`).join('')}</ul></details>` : '';
  const tv = plan.tv?.ref && !plan.tv.ref.missing ? `<p class="banner sc-tvon" data-key="tvon">${ctx.icon('mjScreen')}<span class="grow">${th('scn.tv.onScreen', { title: plan.tv.ref.title })}</span>${plan.canTv ? `<button type="button" class="btn sm" data-a="sc-tv" data-plan="${esc(plan.id)}" data-id="">${th('scn.tv.off')}</button>` : ''}</p>` : '';
  return `<div class="sc-live" data-key="live-${esc(plan.id)}">${head}${tv}${body}${btns}${upcoming}</div>`;
}

/** Corps du panneau « Scène en cours » (et de l'onglet « Ce soir » de la vue Scènes). */
export function currentBody(ctx, { panel = true } = {}) {
  const { th } = ctx;
  const q = ctx.use(currentKey(ctx));
  if (q.loading && !q.data) return skelLines(3);
  if (q.error) return errBox(ctx, q.error);
  const c = q.data || {};
  const slip = (c.toSlip || []).map((p) => `<div class="banner warn sc-slipq" data-key="slip-${esc(p.id)}">${ctx.icon('chevron-right')}<div class="grow"><p>${th('scn.slip.q', { title: p.title, n: p.unplayed })}</p>
    <div class="row wrap"><button type="button" class="btn sm primary" data-a="sc-slip" data-plan="${esc(p.id)}">${th('scn.slip.go')}</button><a class="btn sm ghost" href="${esc(planHref(ctx, p.id))}">${th('scn.open')}</a></div></div></div>`).join('');
  let main;
  if (c.plan) main = planLive(ctx, c.plan, { panel });
  else if (c.session) {
    main = `<p class="small" data-key="sess">${ctx.icon('flame')} ${th('scn.live.sessionNoPlan', { title: c.session.title })}</p>
      ${(c.candidates || []).length ? `<ul class="list sc-cands" data-key="cands">${c.candidates.map((p) => `<li data-key="cd-${esc(p.id)}"><span class="grow"><span class="t">${esc(p.title)}</span><span class="s">${th('scn.nScenes', { n: p.totals.count })}${p.session && !p.session.missing ? ` · ${esc(p.session.title)}` : ''}</span></span><button type="button" class="btn sm primary" data-a="sc-op" data-op="next" data-plan="${esc(p.id)}">${ctx.icon('flame')}<span>${th('scn.live.playThis')}</span></button></li>`).join('')}</ul>`
        : `<p class="muted small">${th('scn.live.noPlans')}</p>`}`;
  } else {
    main = `<p class="muted small" data-key="idle">${th('scn.live.idle')}</p>${(c.upcoming || []).length ? `<ul class="list" data-key="ups">${c.upcoming.map((p) => `<li data-key="up-${esc(p.id)}"><a class="li-link" href="${esc(planHref(ctx, p.id))}"><span class="t">${esc(p.title)}</span><span class="s">${th('scn.nScenes', { n: p.totals.count })}${p.session && !p.session.missing && p.session.date ? ` · ${esc(ctx.fmtDate(p.session.date, 'short'))}` : ''}</span></a></li>`).join('')}</ul>` : ''}`;
  }
  return `${slip}${main}${panel ? `<div class="row sc-panel-foot"><a class="btn sm ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'scenes' }))}">${th('scn.allPlans')}${ctx.icon('chev')}</a></div>` : ''}`;
}

// ------------------------------------------------------------ faire glisser vers la soirée suivante
/**
 * Feuille « Faire glisser » : scènes à reporter (cochées : à jouer et en cours), indices pas encore trouvés, plan
 * d'arrivée (un plan ouvert, ou un nouveau plan pour une soirée planifiée). Rien ne part sans ce geste.
 */
export async function openSlip(ctx, planId) {
  const plan = cachedPlan(ctx, planId) || await ctx.api.get(planKey(ctx, planId));
  const list = ctx.store.get(plansKey(ctx)) || await ctx.api.get(plansKey(ctx));
  const { th } = ctx;
  const cands = plan.scenes.filter((s) => ['todo', 'live', 'skipped'].includes(s.status));
  const targets = (list.items || []).filter((p) => p.id !== plan.id && p.status !== 'closed');
  const sessions = (list.sessions || []).filter((s) => s.status === 'planned' && s.id !== plan.session?.id);
  const body = `<form class="form sc-slipf" novalidate>
    <p class="small">${th('scn.slip.intro')}</p>
    <fieldset class="field full"><legend>${th('scn.slip.scenes')}</legend>${cands.length ? cands.map((s) => `<label class="check"><input type="checkbox" name="sc" value="${esc(s.id)}"${s.status !== 'skipped' ? ' checked' : ''}><span>${esc(s.title)}<small>${ctx.t('scn.st.' + s.status)}</small></span></label>`).join('') : `<p class="muted small">${th('scn.slip.noScenes')}</p>`}</fieldset>
    <label class="check"><input type="checkbox" name="clues" checked><span>${th('scn.slip.clues')}<small>${th('scn.slip.cluesHint')}</small></span></label>
    <fieldset class="field full"><legend>${th('scn.slip.to')}</legend>
      <div class="seg"><label><input type="radio" name="dest" value="new"${targets.length ? '' : ' checked'}><span>${th('scn.slip.toNew')}</span></label>${targets.length ? `<label><input type="radio" name="dest" value="old" checked><span>${th('scn.slip.toOld')}</span></label>` : ''}</div></fieldset>
    ${targets.length ? `<div class="field full" data-dest="old"><label for="sc-sl-to">${th('scn.slip.plan')}</label><select id="sc-sl-to" name="to">${targets.map((p) => `<option value="${esc(p.id)}">${esc(p.title)}${p.session && !p.session.missing ? ` · ${esc(p.session.title)}` : ''}</option>`).join('')}</select></div>` : ''}
    <div class="field full" data-dest="new"${targets.length ? ' hidden' : ''}><label for="sc-sl-title">${th('scn.f.planTitle')}</label><input id="sc-sl-title" name="title" maxlength="120" value="${esc(t('scn.slip.newTitle', { title: plan.title }).slice(0, 120))}" autocomplete="off"></div>
    ${sessions.length ? `<div class="field full" data-dest="new"${targets.length ? ' hidden' : ''}><label for="sc-sl-ses">${th('scn.f.session')}</label><select id="sc-sl-ses" name="sessionId"><option value="">${th('scn.f.sessionNone')}</option>${sessions.map((s) => `<option value="${esc(s.id)}">${esc(s.title)}${s.date ? ` · ${esc(ctx.fmtDate(s.date, 'short'))}` : ''}</option>`).join('')}</select></div>` : ''}
    <div class="form-err" role="alert"></div></form>`;
  const s = sheet({
    title: `${ctx.icon('chevron-right')} ${th('scn.slip.title', { title: plan.title })}`, body, wide: true,
    foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${ctx.icon('check')}<span>${th('scn.slip.go')}</span></button>`,
  });
  const f = s.el.querySelector('form');
  const sync = () => { const v = f.querySelector('[name="dest"]:checked')?.value || 'new'; for (const el of f.querySelectorAll('[data-dest]')) el.hidden = el.dataset.dest !== v; };
  for (const r of f.querySelectorAll('[name="dest"]')) r.onchange = sync;
  const ok = s.el.querySelector('[data-ok]');
  ok.onclick = async () => {
    const dest = f.querySelector('[name="dest"]:checked')?.value || 'new';
    const body2 = {
      scenes: Array.from(f.querySelectorAll('[name="sc"]:checked')).map((x) => x.value),
      clues: f.querySelector('[name="clues"]').checked,
      ...(dest === 'old' ? { to: f.querySelector('[name="to"]').value } : { title: f.querySelector('[name="title"]').value.trim() || plan.title, sessionId: f.querySelector('[name="sessionId"]')?.value || undefined, expeditionId: plan.expedition?.id || undefined }),
    };
    ok.disabled = true;
    try {
      const r = await post(ctx, `/scenes/${encodeURIComponent(plan.id)}/slip`, body2);
      ctx.store.set(planKey(ctx, plan.id), r.source);
      ctx.store.set(planKey(ctx, r.target.id), r.target);
      refreshScenes(ctx);
      s.close(true);
      ctx.toast(t('scn.slip.done', { n: r.moved, title: r.target.title }), { type: 'ok', ms: 9000, action: { label: t('scn.open'), run: () => ctx.go(planHref(ctx, r.target.id)) } });
      ctx.play('ok');
    } catch (x) { ok.disabled = false; f.querySelector('.form-err').textContent = x.message; }
  };
}

// ------------------------------------------------------------ gestes
async function fullEntry(ctx, id) { return ctx.api.get(ctx.path(`/entries/${encodeURIComponent(id)}`)); }
/** Publier puis montrer : une seule confirmation (seul l'auteur publie une fiche ; le serveur le vérifie). */
async function showOnTv(ctx, planId, id) {
  const plan = cachedPlan(ctx, planId);
  if (!id) { await post(ctx, `/scenes/${encodeURIComponent(planId)}/tv`, { entryId: null }); refreshScenes(ctx); ctx.toast(t('scn.tv.gone')); return; }
  const ref = plan ? plan.scenes.flatMap((s) => [s.place, ...s.npcs]).find((r) => r && r.id === id) : null;
  if (ref && !ref.revealed) {
    if (!(await ctx.confirm(t('scn.tv.publishQ', { title: ref.title }), { title: t('scn.tv.show'), ok: t('scn.tv.publishOk') }))) return;
    await ctx.api.post(ctx.path(`/entries/${encodeURIComponent(id)}/visibility`), { visibility: 'group' }, { queue: false, label: 'reveal' });
    refreshEntries(ctx);
  }
  await post(ctx, `/scenes/${encodeURIComponent(planId)}/tv`, { entryId: id });
  refreshScenes(ctx);
  ctx.toast(t('scn.tv.shown', { title: ref?.title || '' }), { type: 'ok' });
  ctx.play('ok');
}

export const liveActions = {
  'sc-op': async (el, ctx) => {
    const planId = el.dataset.plan;
    const before = cachedPlan(ctx, planId);
    el.disabled = true;
    try {
      const r = await planOp(ctx, planId, el.dataset.op, el.dataset.scene ? { scene: el.dataset.scene } : {});
      ctx.play('tap');
      // « scène suivante » annulable : la scène d'avant reprend, celle qui commençait redevient à jouer
      if (el.dataset.op === 'next' && before && r.current !== before.current) {
        const prev = before.current;
        const started = r.current;
        ctx.pushUndo(t('scn.live.undoNext'), async () => {
          if (prev) await planOp(ctx, planId, 'start', { scene: prev });
          if (started) await planOp(ctx, planId, 'reset', { scene: started });
        });
      } else if (el.dataset.op === 'skip' && el.dataset.scene) {
        ctx.pushUndo(t('scn.live.undoSkip'), () => planOp(ctx, planId, 'reset', { scene: el.dataset.scene }));
      }
    } finally { el.disabled = false; }
  },
  'sc-found': async (el, ctx) => {
    const planId = el.dataset.plan;
    const on = el.getAttribute('aria-pressed') !== 'true';
    const r = await planOp(ctx, planId, 'found', { clue: el.dataset.id, scene: el.dataset.scene, on });
    ctx.play('tap');
    if (!on) return;
    const ref = r.scenes.flatMap((s) => s.clues).concat(r.clues).find((x) => x && x.id === el.dataset.id);
    const undo = () => planOp(ctx, planId, 'found', { clue: el.dataset.id, on: false });
    ctx.pushUndo(t('scn.clue.undo'), undo);
    // publier l'indice au groupe : proposé, jamais fait tout seul (seul son auteur le publie)
    if (ref && !ref.revealed && ref.mine) {
      ctx.toast(t('scn.clue.foundToast', { title: ref.title }), { type: 'ok', ms: 9000, action: { label: t('scn.clue.publish'), run: async () => {
        try {
          await ctx.api.post(ctx.path(`/entries/${encodeURIComponent(ref.id)}/visibility`), { visibility: 'group' }, { queue: false, label: 'reveal' });
          refreshEntries(ctx); refreshScenes(ctx);
          ctx.toast(t('scn.clue.published', { title: ref.title }), { type: 'ok' });
        } catch (x) { ctx.toast(x.message, { type: 'bad' }); }
      } } });
    } else ctx.toast(t('scn.clue.foundToast', { title: ref?.title || '' }), { type: 'ok' });
  },
  'sc-reveal': async (el, ctx) => {
    const e = await fullEntry(ctx, el.dataset.id);
    if (await revealHandout(ctx, e)) refreshScenes(ctx);
  },
  'sc-launch': async (el, ctx) => {
    const e = await fullEntry(ctx, el.dataset.id);
    if (await launchEncounter(ctx, e)) refreshScenes(ctx);
  },
  'sc-tv': (el, ctx) => showOnTv(ctx, el.dataset.plan, el.dataset.id || null),
  'sc-slip': (el, ctx) => openSlip(ctx, el.dataset.plan),
};

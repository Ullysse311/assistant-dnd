/* « Demander un jet » (2.3, lot « Soirée de jeu », M1).
   MJ : feuille « Demander un jet » (jet, personnages, DD montré ou caché, avantage, secret, précision), suivi des
   réponses en direct (écran du MJ, mode Soirée), « Lancer pour lui » pour un joueur absent, « Qui remarque ? »
   (Perception passive du groupe du soir contre un DD, sans rien envoyer).
   Joueur : bandeau « Le MJ demande un jet » partout dans la campagne, un bouton par personnage visé ; le jet part
   avec les dés de l'appli ou les vrais dés (« J'ai lancé : __ »), la fiche ajoute ses bonus.
   Le serveur décide de tout (services/rollrequests.js) : qui peut demander, qui répond, le calcul du jet d'après la
   fiche, sa visibilité (secrète : au MJ), la réussite ; l'interface ne fait que proposer.
   4.3 (table-joueurs-complete) : dans une campagne entre joueurs, un organisateur « annonce un jet » (même feuille,
   sans « secret » ni « montrer le DD » : le serveur montre toujours le DD d'un jet annoncé et ne le rend jamais secret) ;
   le bandeau des joueurs dit « Jet annoncé » ; « Lancer pour lui » reste au MJ. */
import { esc } from '../core/util.js';
import { t, th, term, termText, getLang } from '../core/i18n.js';
import { sheet, toast, announce } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { registerGlobalActions } from '../core/actions.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { play } from '../core/sound.js';
import { userPrefs } from '../core/prefs.js';
import { derive } from '../../../shared/rules/character.js';
import { checkTerm, checkRoll, d20Expr, tally, REQ_LIMITS } from '../../../shared/rollrequest.js';
import { QUICK_CHECKS, checkValue, parseCheckValue, checkOptions, pendingFor, noticeList } from './_jets-logic.js';
import { rollDice } from './_espace.js';
import { physicalDice } from './_soiree-des.js';
import { useParty, charsKey } from './_mj-pj.js';
import { gmIds, memberName } from './_mj.js';
import { isLightSheet, partyFor } from './_marches-logic.js';

/** Clé du cache des demandes (GET …/roll-requests : le MJ voit tout, un joueur ce qui vise ses personnages). */
export const rqKey = (ctx) => ctx.path('/roll-requests');
const termOf = (c) => checkTerm(c) || { en: '?', fr: '?' };
const checkHtml = (c) => { const x = termOf(c); return term(x.en, x.fr); };
const checkText = (c) => { const x = termOf(c); return termText(x.en, x.fr); };
const safeDerive = (s) => { try { return derive(s); } catch (e) { return null; } };

// ------------------------------------------------------------ MJ : demander
/** Personnages que le MJ peut viser : groupe du soir d'abord, puis les autres personnages actifs des joueurs. */
async function partyChars(ctx) {
  const chars = ctx.store.get(charsKey(ctx))?.items || (await ctx.api.get(charsKey(ctx))).items || [];
  const gms = gmIds(ctx);
  const active = chars.filter((c) => c.status === 'active' && !gms.has(c.ownerId));
  let first = [];
  try {
    const live = (ctx.store.get(ctx.path('/sessions/live'))?.items || [])[0] || null;
    const combat = ctx.store.get(ctx.path('/combat'))?.current || null;
    first = partyFor({ chars, gmIds: gms, live, combat, selection: ctx.cprefs?.mjParty || null }).list;
  } catch (e) { first = []; }
  const ids = new Set(first.map((c) => c.id));
  return { first: first.length ? first : active, rest: first.length ? active.filter((c) => !ids.has(c.id)) : [] };
}

/** Feuille « Demander un jet » : o = { check, dc, targets } pour préremplir (« Qui remarque ? », jets d'un geste). */
export async function openAsk(ctx, o = {}) {
  const annonce = ctx.role !== 'gm'; // 4.3 : organisateur d'une campagne entre joueurs (le serveur le vérifie)
  const { first, rest } = await partyChars(ctx);
  const opts = checkOptions(getLang());
  const cur = checkValue(o.check || QUICK_CHECKS[0]);
  const pre = new Set(o.targets || first.map((c) => c.id));
  const opt = (x) => `<option value="${esc(x.value)}"${x.value === cur ? ' selected' : ''}>${esc(termText(x.en, x.fr))}</option>`;
  const row = (c) => `<li data-key="rqt-${esc(c.id)}"><label class="check"><input type="checkbox" name="rq-pc" value="${esc(c.id)}"${pre.has(c.id) ? ' checked' : ''}><span>${esc(c.name)}<small>${esc(c.ownerName || memberName(ctx, c.ownerId) || '')}</small></span></label></li>`;
  const quick = QUICK_CHECKS.map((c) => `<button type="button" class="chip${checkValue(c) === cur ? ' on' : ''}" data-rq-quick="${esc(checkValue(c))}" aria-pressed="${checkValue(c) === cur}">${esc(checkText(c))}</button>`).join('');
  const body = `<form class="stack rq-form" novalidate data-key="rqf">
    <div class="field"><label for="rq-check">${th('rq.check')}</label><select id="rq-check" name="check">
      <optgroup label="${th('rq.group.skills')}">${opts.skills.map(opt).join('')}</optgroup>
      <optgroup label="${th('rq.group.saves')}">${opts.saves.map(opt).join('')}</optgroup>
      <optgroup label="${th('rq.group.checks')}">${opts.checks.map(opt).join('')}</optgroup></select></div>
    <div class="chips rq-quick" role="group" aria-label="${th('rq.quick')}">${quick}</div>
    <fieldset class="rq-who"><legend>${th('rq.who')}</legend>
      ${first.length ? `<ul class="list rq-targets">${first.map(row).join('')}</ul>` : `<p class="muted small">${th('mj.screen.noChars')}</p>`}
      ${rest.length ? `<details class="rq-more"><summary>${th('marches.party.others', { n: rest.length })}</summary><ul class="list rq-targets">${rest.map(row).join('')}</ul></details>` : ''}</fieldset>
    <div class="form"><div class="field"><label for="rq-dc">${th('rq.dc')}</label><input id="rq-dc" name="dc" type="number" inputmode="numeric" min="${REQ_LIMITS.dcMin}" max="${REQ_LIMITS.dcMax}" step="1" value="${esc(o.dc ?? '')}" autocomplete="off"></div>
      ${annonce ? `<p class="hint rq-showdc">${th('tjc.rq.open')}</p>` : `<label class="check rq-showdc"><input type="checkbox" name="showDc"${o.showDc ? ' checked' : ''}><span>${th('rq.showDc')}</span></label>`}</div>
    <div class="field"><span class="lbl" id="rq-mode-l">${th('rq.modeLabel')}</span><span class="seg sm" role="radiogroup" aria-labelledby="rq-mode-l">${['normal', 'adv', 'dis'].map((m) => `<label><input type="radio" name="mode" value="${m}"${m === (o.mode || 'normal') ? ' checked' : ''}><span>${th('soiree.dice.' + m)}</span></label>`).join('')}</span></div>
    ${annonce ? '' : `<label class="check"><input type="checkbox" name="secret"${o.secret ? ' checked' : ''}><span>${th('rq.secret')}</span></label>`}
    <div class="field"><label for="rq-note">${th('rq.note')}</label><input id="rq-note" name="note" maxlength="${REQ_LIMITS.note}" value="${esc(o.note || '')}" placeholder="${th('rq.notePh')}" autocomplete="off"></div>
    <div class="form-err" role="alert"></div></form>`;
  return new Promise((res) => {
    let result = null;
    const s = sheet({
      title: `${icon('d20')} ${th(annonce ? 'tjc.rq.ask' : 'rq.ask')}`, body, wide: true, cls: 'rq-sheet',
      foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${icon('check')}<span>${th(annonce ? 'tjc.rq.send' : 'rq.send')}</span></button>`,
      onClose: () => res(result),
    });
    const sel = s.el.querySelector('#rq-check');
    const syncQuick = () => { for (const b of s.el.querySelectorAll('[data-rq-quick]')) { const on = b.dataset.rqQuick === sel.value; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); } };
    sel.addEventListener('change', syncQuick);
    for (const b of s.el.querySelectorAll('[data-rq-quick]')) b.addEventListener('click', () => { sel.value = b.dataset.rqQuick; syncQuick(); s.el.querySelector('#rq-dc')?.focus(); });
    // le DD saisi : « Montrer » se coche seul la première fois (le plus courant à la table), décochable
    const dc = s.el.querySelector('#rq-dc');
    const show = s.el.querySelector('[name="showDc"]');
    let touched = !!o.showDc;
    show?.addEventListener('change', () => { touched = true; });
    dc.addEventListener('input', () => { if (!touched && show) show.checked = dc.value !== ''; });
    dc.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); s.el.querySelector('[data-ok]').click(); } });
    if (o.dc == null) setTimeout(() => dc.focus({ preventScroll: true }), 60);
    const ok = s.el.querySelector('[data-ok]');
    ok.onclick = async () => {
      const err = (m) => { s.el.querySelector('.form-err').textContent = m; };
      const check = parseCheckValue(sel.value);
      const targets = Array.from(s.el.querySelectorAll('input[name="rq-pc"]:checked')).map((x) => x.value);
      if (!targets.length) { err(t('rq.needOne')); return; }
      const dcv = dc.value === '' ? null : Math.trunc(Number(dc.value));
      if (dcv != null && !(dcv >= REQ_LIMITS.dcMin && dcv <= REQ_LIMITS.dcMax)) { err(t('rq.badDc', { min: REQ_LIMITS.dcMin, max: REQ_LIMITS.dcMax })); return; }
      const mode = s.el.querySelector('[name="mode"]:checked')?.value;
      ok.disabled = true;
      try {
        const r = await ctx.api.post(rqKey(ctx), { check, targets, dc: dcv, showDc: dcv != null && (annonce || show.checked), mode: mode === 'adv' || mode === 'dis' ? mode : undefined, secret: !annonce && s.el.querySelector('[name="secret"]').checked, note: s.el.querySelector('#rq-note').value.trim() }, { queue: false, label: 'rq' });
        result = r;
        ctx.store.invalidate(rqKey(ctx), { exact: true });
        s.close(true);
        ctx.play?.('ok');
        toast(t(annonce ? 'tjc.rq.sent' : 'rq.sent', { check: checkText(check), list: r.targets.map((x) => x.name).join(', ') }), { type: 'ok' });
      } catch (e) { ok.disabled = false; err(e.message); }
    };
  });
}

// ------------------------------------------------------------ MJ : suivre les réponses
function answerHtml(ctx, r, tg) {
  const a = (r.answers || []).find((x) => x.characterId === tg.characterId);
  const name = `<span class="grow">${esc(tg.name)}</span>`;
  if (!a) {
    return `<li data-key="rqa-${esc(tg.characterId)}" class="rq-wait">${name}<span class="muted small">${th('rq.waiting')}</span>${r.open && ctx.role === 'gm' ? `<button type="button" class="iconbtn sm bordered" data-a="rq-gmroll" data-req="${esc(r.id)}" data-char="${esc(tg.characterId)}" aria-label="${th('rq.rollFor', { name: tg.name })}" title="${th('rq.rollFor', { name: tg.name })}">${icon('d20')}</button>` : ''}</li>`;
  }
  const tone = a.success === true ? 'ok' : a.success === false ? 'bad' : '';
  const verdict = a.success === true ? th('rq.success') : a.success === false ? th('rq.failure') : '';
  return `<li data-key="rqa-${esc(tg.characterId)}" class="rq-done">${name}<b class="num rq-total">${esc(a.total)}</b>${a.nat != null ? `<small class="muted">(${th('rq.nat', { n: a.nat })})</small>` : ''}${verdict ? `<span class="pill ${tone}">${verdict}</span>` : ''}</li>`;
}
function requestHtml(ctx, r) {
  const n = tally(r);
  const tags = [
    r.dc != null ? `<span class="pill${r.showDc ? '' : ' line'}" title="${th(r.showDc ? 'rq.dcShown' : 'rq.dcHidden')}">${th('rq.dcTag', { n: r.dc })}${r.showDc ? '' : ` ${icon('eyeoff')}`}</span>` : '',
    r.mode ? `<span class="pill">${th('soiree.dice.' + r.mode)}</span>` : '',
    r.secret ? `<span class="pill warn">${icon('eyeoff')}${th('rq.secretTag')}</span>` : '',
  ].join('');
  const sum = [th('rq.answered', { a: n.answered, n: n.asked }), r.dc != null && n.answered ? th('rq.okKo', { ok: n.success, ko: n.failure }) : ''].filter(Boolean).join(' · ');
  return `<li class="rq-item${r.open ? '' : ' closed'}" data-key="rq-${esc(r.id)}"><div class="row between nowrap rq-ih"><span class="grow"><b>${checkHtml(r.check)}</b> ${tags}</span>
      ${r.open ? `<button type="button" class="btn sm" data-a="rq-close" data-id="${esc(r.id)}" aria-label="${th('rq.closeOf', { name: checkText(r.check) })}">${th('rq.close')}</button>` : `<span class="pill line">${th('rq.closed')}</span>`}</div>
    ${r.note ? `<p class="small rq-note">${esc(r.note)}</p>` : ''}<p class="xsmall muted" aria-live="polite">${sum}</p>
    <ul class="rq-ans">${(r.targets || []).map((tg) => answerHtml(ctx, r, tg)).join('')}</ul></li>`;
}
/** Demandes en cours (et closes depuis peu) avec les réponses ; boutons « Demander un jet » et jets d'un geste. */
export function gmRequestsHtml(ctx, { quick = true, limitClosed = 2 } = {}) {
  const q = ctx.use(rqKey(ctx));
  const items = q.data?.items || [];
  const open = items.filter((r) => r.open);
  const closed = items.filter((r) => !r.open).slice(0, limitClosed);
  const quickRow = quick ? `<div class="chips rq-quick" role="group" aria-label="${th('rq.quick')}">${QUICK_CHECKS.slice(0, 5).map((c) => `<button type="button" class="chip" data-a="rq-ask" data-check="${esc(checkValue(c))}">${esc(checkText(c))}</button>`).join('')}</div>` : '';
  const list = [...open, ...closed];
  const annonce = ctx.role !== 'gm'; // 4.3 : organisateur d'une campagne entre joueurs
  return `<div class="rq-gm" data-key="rq-gm"><div class="row wrap rq-gmh"><button type="button" class="btn sm primary" data-a="rq-ask">${icon('d20')}<span>${th(annonce ? 'tjc.rq.ask' : 'rq.ask')}</span></button></div>${quickRow}
    ${q.loading && !q.data ? '' : list.length ? `<ul class="rq-list">${list.map((r) => requestHtml(ctx, r)).join('')}</ul>` : `<p class="muted small" data-key="rq-none">${th(annonce ? 'tjc.rq.none' : 'rq.none')}</p>`}</div>`;
}

/** « Qui remarque ? » : Perception passive du groupe du soir contre un DD (rien n'est envoyé aux joueurs). */
export function noticeHtml(ctx) {
  const dc = ctx.ui.rqNotice;
  const party = useParty(ctx);
  const passiveOf = (c) => { if (!c.sheet || isLightSheet(c.sheet)) return null; const d = safeDerive(c.sheet); return d?.passive?.perception ?? null; };
  const rows = dc ? noticeList(party.list, dc, passiveOf) : [];
  const unknown = rows.filter((r) => r.ok == null).map((r) => r.id);
  const out = dc ? `<ul class="rq-ans rq-notice-out" aria-live="polite">${rows.map((r) => `<li data-key="rqn-${esc(r.id)}"><span class="grow">${esc(r.name)}</span>${r.passive != null ? `<b class="num">${r.passive}</b>` : ''}<span class="pill ${r.ok === true ? 'ok' : r.ok === false ? '' : 'line'}">${th(r.ok === true ? 'rq.noticeYes' : r.ok === false ? 'rq.noticeNo' : 'rq.noticeHidden')}</span></li>`).join('') || `<li class="muted">${th('mj.screen.noChars')}</li>`}</ul>
    ${rows.length ? `<button type="button" class="btn sm ghost" data-a="rq-ask" data-check="skill:perception" data-dc="${esc(dc)}"${unknown.length ? ` data-targets="${esc(unknown.join(','))}"` : ''}>${icon('d20')}<span>${th(unknown.length ? 'rq.noticeAskHidden' : 'rq.noticeAsk')}</span></button>` : ''}` : '';
  return `<details class="rq-notice" data-key="rq-notice"${dc ? ' open' : ''}><summary>${icon('eye')}<span>${th('rq.notice')}</span></summary>
    <form class="row nowrap rq-noticef" data-form="rq-notice" novalidate><label for="rq-ndc">${th('rq.noticeDc')}</label><input id="rq-ndc" name="dc" type="number" inputmode="numeric" min="1" max="40" step="1" value="${esc(dc || '')}" autocomplete="off"><button type="submit" class="btn sm">${th('rq.noticeGo')}</button></form>
    <p class="xsmall muted">${th('rq.noticeHint')}</p>${out}</details>`;
}
/** Formulaire de « Qui remarque ? » (à déclarer dans les forms des vues qui l'affichent). */
export const jetsForms = {
  'rq-notice': (form, ctx, v) => { const n = Math.trunc(Number(v.dc)); ctx.set({ rqNotice: n >= 1 && n <= 40 ? n : null }); },
};

// ------------------------------------------------------------ joueur : répondre
/** Mes personnages (fiche complète, à moi) visés par une demande ouverte, sans réponse. */
function myPending(ctx, items) {
  const mine = (store.get(ctx.path('/characters'))?.items || []).filter((c) => c.mine && c.sheet);
  const ids = mine.map((c) => c.id);
  return (items || []).map((r) => ({ r, chars: pendingFor(r, ids).map((tg) => mine.find((c) => c.id === tg.characterId)).filter(Boolean) })).filter((x) => x.chars.length);
}
const laterSet = new Set();
/** Bandeau « Le MJ demande un jet » (joueur), sous l'en-tête, partout dans la campagne. */
export function requestBanner(ctx) {
  if (ctx.role !== 'player') return '';
  const q = ctx.use(rqKey(ctx));
  ctx.use(ctx.path('/characters'));
  const list = myPending(ctx, q.data?.items).filter((x) => !laterSet.has(x.r.id));
  if (!list.length) return '';
  const phys = physicalDice(ctx);
  return list.slice(0, 2).map(({ r, chars }) => {
    const sub = [r.dc != null ? th('rq.dcTag', { n: r.dc }) : '', r.mode ? th('soiree.dice.' + r.mode) : '', r.secret ? th('rq.secretTag') : ''].filter(Boolean).join(' · ');
    return `<section class="tb-turn rq-bar" data-key="rq-bar-${esc(r.id)}" aria-labelledby="rq-bar-${esc(r.id)}-t">
      <div class="tb-txt">${icon('d20')}<b id="rq-bar-${esc(r.id)}-t">${th(r.annonce ? 'tjc.rq.banner' : 'rq.banner')}${t('ui.colon')}${checkHtml(r.check)}</b><span>${[sub, r.note ? esc(r.note) : ''].filter(Boolean).join(' — ')}</span></div>
      <div class="tb-acts">${chars.map((c) => `<button type="button" class="btn tb-btn tb-main" data-a="rq-answer" data-req="${esc(r.id)}" data-char="${esc(c.id)}">${icon('d20')}<span>${chars.length > 1 ? th(phys ? 'rq.rolledFor' : 'rq.rollFor', { name: c.name }) : th(phys ? 'soir.init.rolled' : 'rq.roll')}</span></button>`).join('')}
        <button type="button" class="btn tb-btn" data-a="rq-later" data-id="${esc(r.id)}">${th('soir.init.later')}</button></div></section>`;
  }).join('');
}

/**
 * 3.2 (lot 10, UX8) : demandes de jet en attente, en lignes du centre de notifications (« À faire ») : même action
 * (rq-answer), même route et mêmes droits que le bandeau. Lit les caches (sans s'y abonner).
 */
export function requestTodoItems(ctx) {
  if (ctx.role !== 'player') return [];
  const phys = physicalDice(ctx);
  return myPending(ctx, store.get(rqKey(ctx))?.items).map(({ r, chars }) => {
    const sub = [r.dc != null ? th('rq.dcTag', { n: r.dc }) : '', r.mode ? th('soiree.dice.' + r.mode) : '', r.secret ? th('rq.secretTag') : '', r.note ? esc(r.note) : ''].filter(Boolean).join(' · ');
    return `<li class="nc-todo-li" data-key="nc-rq-${esc(r.id)}"><span class="grow">${icon('d20')} <b>${th(r.annonce ? 'tjc.rq.banner' : 'rq.banner')}${t('ui.colon')}${checkHtml(r.check)}</b>${sub ? `<br><small class="muted">${sub}</small>` : ''}</span>
      <span class="row nowrap">${chars.map((c) => `<button type="button" class="btn sm primary" data-a="rq-answer" data-req="${esc(r.id)}" data-char="${esc(c.id)}">${icon('d20')}<span>${chars.length > 1 ? th(phys ? 'rq.rolledFor' : 'rq.rollFor', { name: c.name }) : th(phys ? 'soir.init.rolled' : 'rq.roll')}</span></button>`).join('')}</span></li>`;
  });
}

/** Répond à une demande : la fiche calcule le jet ; le serveur le refait d'après la fiche et impose la visibilité. */
async function answer(ctx, req, char, { gm = false } = {}) {
  const d = char?.sheet ? safeDerive(char.sheet) : null;
  const cr = d ? checkRoll(d, req.check) : null;
  const label = `${checkText(req.check)}${gm || !char ? ` · ${char?.name || ''}` : ''}`.trim();
  const o = { characterId: char?.id || null, requestId: req.id, visibility: req.secret ? 'gm' : 'group', adv: req.mode === 'adv', dis: req.mode === 'dis', noOffline: true };
  // fiche lisible (le joueur, ou le MJ qui la voit) : mêmes effets que la fiche (états, Chance halfeline) pour l'affichage
  const r = await rollDice(ctx, cr ? d20Expr(cr.bonus) : '1d20', label, cr ? { ...o, kind: cr.kind, sheet: char.sheet, ability: cr.ability, skill: cr.skill, proficient: cr.proficient, nature: cr.nature } : { ...o, kind: req.check.type === 'save' ? 'save' : 'check' });
  return r;
}
async function freshRequests(ctx) {
  try { return (await ctx.api.get(rqKey(ctx))).items || []; } catch (e) { return ctx.store.get(rqKey(ctx))?.items || []; }
}

registerGlobalActions({
  'rq-ask': (el, ctx) => openAsk(ctx, { check: parseCheckValue(el.dataset.check) || undefined, dc: el.dataset.dc ? Number(el.dataset.dc) : undefined, showDc: false, targets: el.dataset.targets ? el.dataset.targets.split(',') : undefined }),
  'rq-close': async (el, ctx) => {
    el.disabled = true;
    try { await ctx.api.post(ctx.path(`/roll-requests/${el.dataset.id}/close`), {}, { queue: false }); ctx.store.invalidate(rqKey(ctx), { exact: true }); } finally { el.disabled = false; }
  },
  'rq-later': (el, ctx) => { laterSet.add(el.dataset.id); ctx.set({}); },
  'rq-answer': async (el, ctx) => {
    const req = (ctx.store.get(rqKey(ctx))?.items || []).find((x) => x.id === el.dataset.req) || (await freshRequests(ctx)).find((x) => x.id === el.dataset.req);
    const char = (ctx.store.get(ctx.path('/characters'))?.items || []).find((c) => c.id === el.dataset.char && c.mine);
    if (!req || !char) { toast(t('rq.gone'), { type: 'warn' }); ctx.store.invalidate(rqKey(ctx), { exact: true }); return; }
    el.disabled = true;
    try {
      const r = await answer(ctx, req, char);
      if (!r) return; // « J'ai lancé » refermé
      const a = r.answer || {};
      const msg = req.secret ? 'rq.result.secret' : a.success === true ? 'rq.result.ok' : a.success === false ? 'rq.result.ko' : 'rq.result.plain';
      toast(t(msg, { check: checkText(req.check), total: r.total, name: char.name }), { type: a.success === false ? 'warn' : 'ok', ms: 8000 });
    } catch (e) {
      if (e.status === 409 || e.status === 404) toast(e.message || t('rq.gone'), { type: 'warn' }); else throw e;
    } finally {
      el.disabled = false;
      ctx.store.invalidate(rqKey(ctx), { exact: true });
    }
  },
  // le MJ lance pour un joueur absent (fiche vue par le MJ si elle est montrée ; sinon le serveur fait le calcul)
  'rq-gmroll': async (el, ctx) => {
    const req = (ctx.store.get(rqKey(ctx))?.items || []).find((x) => x.id === el.dataset.req);
    if (!req) return;
    const char = (ctx.store.get(charsKey(ctx))?.items || []).find((c) => c.id === el.dataset.char) || { id: el.dataset.char, name: req.targets.find((x) => x.characterId === el.dataset.char)?.name || '' };
    el.disabled = true;
    try { await answer(ctx, req, char, { gm: true }); } catch (e) { if (e.status === 409) toast(e.message, { type: 'warn' }); else throw e; } finally { el.disabled = false; ctx.store.invalidate(rqKey(ctx), { exact: true }); }
  },
});

// ------------------------------------------------------------ temps réel
api.events.on((evt) => {
  if (!evt || !evt.cid) return;
  const key = `/api/campaigns/${evt.cid}/roll-requests`;
  if (evt.kind === 'rollreq') {
    store.invalidate(key, { exact: true });
    // une réponse peut débloquer des dégâts de zone (2.3, M3) : la vue du combat les recalcule
    if (evt.action === 'answered') store.invalidate(`/api/campaigns/${evt.cid}/combat`, { exact: true });
  }
  const n = evt.kind === 'notification' ? evt.notification : null;
  if (n?.kind === 'roll_request') {
    store.invalidate(key, { exact: true });
    const c = n.payload?.check || {};
    play('ok');
    if (userPrefs()?.vibrate !== false) { try { navigator.vibrate?.([100, 50, 100]); } catch (e) { /* vibration non permise */ } }
    announce(t(n.payload?.by ? 'tjc.rq.notif' : 'rq.notif', { check: termText(c.en || '', c.fr || '') }), { urgent: true });
  }
});

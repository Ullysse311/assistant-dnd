/* Vue « Objectifs » (id objectifs) : mes quêtes personnelles et buts secrets (quest, data.personal, privées par
   défaut), mes rappels (reminder : due, done) et mes compteurs personnalisés (counter : value, step).
   ?tab=quetes|rappels|compteurs */
import { gameWhenText } from './_horloges.js'; // 2.4 (M7) : rappels datés dans le temps de jeu
import {
  espNav, skel, visChip, remember, entryById, createEntry, savePatch, refreshEntries, counterValue,
} from './_espace.js';
import { dueState } from './_espace-logic.js';

const TABS = ['quetes', 'rappels', 'compteurs'];
const KEY = (ctx) => ctx.path('/entries?type=quest,reminder,counter&owner=me&full=1&limit=200');
const STATUSES = ['active', 'done', 'abandoned'];
const tabOf = (ctx) => (TABS.includes(ctx.ui.tab) ? ctx.ui.tab : TABS.includes(ctx.route?.params?.get('tab')) ? ctx.route.params.get('tab') : 'quetes');

function quests(ctx, items) {
  const { th, esc, icon } = ctx;
  const list = items.filter((e) => e.type === 'quest').sort((a, b) => (STATUSES.indexOf(a.data?.status === 'personal' ? 'active' : a.data?.status) - STATUSES.indexOf(b.data?.status === 'personal' ? 'active' : b.data?.status)) || String(b.updatedAt).localeCompare(String(a.updatedAt)));
  const status = (e) => (e.data?.status === 'personal' || e.data?.status === 'open' || !e.data?.status ? 'active' : e.data.status);
  return `<form class="esp-qadd card" data-form="o-quest" data-key="qform"><label class="sr" for="o-q">${th('espace.goal.questNew')}</label><input id="o-q" name="title" type="text" maxlength="200" placeholder="${th('espace.goal.questPh')}" autocomplete="off" data-keep="1" enterkeyhint="done">
      <label class="check esp-secret"><input type="checkbox" name="secret" value="1"><span>${icon('lock')}${th('espace.goal.secret')}</span></label>
      <button type="submit" class="btn primary">${icon('plus')}<span>${th('dash.add')}</span></button></form>
    ${list.length ? `<ul class="esp-goals">${list.map((e) => `<li class="card esp-goal${status(e) !== 'active' ? ' done' : ''}${e.visibility === 'private' ? ' priv' : ''}" data-key="q-${esc(e.id)}">
      <div class="esp-note-h"><b class="grow">${esc(e.title)}</b>${e.data?.secret ? `<span class="pill">${icon('lock')}${th('espace.goal.secretPill')}</span>` : ''}${visChip(ctx, e)}</div>
      ${e.body ? `<div class="prose">${ctx.md(e.body)}</div>` : ''}
      <div class="row between"><span class="seg sm" role="radiogroup" aria-label="${th('espace.goal.status')}">${STATUSES.map((s) => `<label><input type="radio" name="st-${esc(e.id)}" value="${s}" data-a="o-status" data-id="${esc(e.id)}"${status(e) === s ? ' checked' : ''}><span>${th('espace.goal.st.' + s)}</span></label>`).join('')}</span>
        <span class="row nowrap"><button type="button" class="iconbtn sm" data-a="o-edit" data-id="${esc(e.id)}" aria-label="${th('dash.edit')}">${icon('edit')}</button><button type="button" class="iconbtn sm" data-a="o-del" data-id="${esc(e.id)}" aria-label="${th('espace.note.trash')}">${icon('trash')}</button></span></div></li>`).join('')}</ul>`
    : `<div class="card empty c-vide" data-key="qnone"><p>${icon('quest')}</p><p class="c-vide-t">${th('espace.goal.questNone')}</p><p class="c-vide-ex">${th('espace.goal.questNone.ex')}</p></div>`}`;
}

function reminders(ctx, items) {
  const { th, esc, icon } = ctx;
  const list = items.filter((e) => e.type === 'reminder').sort((a, b) => (!!a.data?.done - !!b.data?.done) || String(a.data?.due || '9999').localeCompare(String(b.data?.due || '9999')));
  return `<form class="esp-qadd card" data-form="o-rem" data-key="rform"><label class="sr" for="o-r">${th('espace.goal.remNew')}</label><input id="o-r" name="title" type="text" maxlength="200" placeholder="${th('espace.goal.remPh')}" autocomplete="off" data-keep="1" enterkeyhint="done">
      <label class="sr" for="o-rd">${th('espace.goal.due')}</label><input id="o-rd" name="due" type="date" class="esp-date" aria-label="${th('espace.goal.due')}">
      <button type="submit" class="btn primary">${icon('plus')}<span>${th('dash.add')}</span></button></form>
    ${list.length ? `<ul class="list card esp-rems">${list.map((e) => { const s = dueState(e.data); return `<li data-key="r-${esc(e.id)}" class="${e.data?.done ? 'done' : ''}">
      <label class="check grow"><input type="checkbox" data-a="o-done" data-id="${esc(e.id)}"${e.data?.done ? ' checked' : ''}><span>${esc(e.title)}${e.data?.due ? `<small class="${s === 'late' ? 'bad' : ''}">${esc(ctx.fmtDate(e.data.due, String(e.data.due).length > 10 ? 'datetime' : 'long'))}</small>` : ''}${e.data?.gameAt != null ? `<small>${icon('clock')} ${esc(gameWhenText(ctx, e.data.gameAt))}${e.data.firedAt ? ` · ${th('clk.ev.reachedTag')}` : ''}</small>` : ''}</span></label>
      ${s !== 'none' && s !== 'done' ? `<span class="pill ${s === 'late' ? 'bad' : s === 'today' ? 'warn' : 'line'}">${th('espace.due.' + s)}</span>` : ''}
      <button type="button" class="iconbtn sm" data-a="o-del" data-id="${esc(e.id)}" aria-label="${th('espace.note.trash')}">${icon('trash')}</button></li>`; }).join('')}</ul>`
    : `<div class="card empty" data-key="rnone"><p>${icon('bell')}</p><p>${th('espace.goal.remNone')}</p></div>`}`;
}

export function counterCard(ctx, e, { big = true } = {}) {
  const { th, esc, icon } = ctx;
  const v = counterValue(e);
  return `<div class="esp-counter${big ? '' : ' sm'}" data-key="c-${esc(e.id)}"><span class="esp-counter-t">${esc(e.title)}</span>
    <div class="esp-counter-c"><button type="button" class="btn lg chipbtn" data-a="esp-counter" data-id="${esc(e.id)}" data-d="-1" aria-label="${th('espace.counter.less', { title: e.title })}">${icon('minus')}</button>
    <b class="num esp-counter-v" aria-live="polite">${ctx.fmtNum(v)}</b>
    <button type="button" class="btn lg primary" data-a="esp-counter" data-id="${esc(e.id)}" data-d="1" aria-label="${th('espace.counter.more', { title: e.title })}">${icon('plus')}</button></div>
    ${Number(e.data?.step) > 1 ? `<small class="muted">${th('espace.counter.step', { n: e.data.step })}</small>` : ''}</div>`;
}

function counters(ctx, items) {
  const { th, esc, icon } = ctx;
  const list = items.filter((e) => e.type === 'counter');
  return `<form class="esp-qadd card" data-form="o-counter" data-key="cform"><label class="sr" for="o-c">${th('espace.counter.name')}</label><input id="o-c" name="title" type="text" maxlength="120" placeholder="${th('espace.counter.namePh')}" autocomplete="off" data-keep="1" enterkeyhint="done">
      <label class="sr" for="o-cs">${th('espace.counter.start')}</label><input id="o-cs" name="value" type="number" inputmode="numeric" value="0" class="esp-num" aria-label="${th('espace.counter.start')}">
      <label class="sr" for="o-cst">${th('espace.counter.stepLabel')}</label><input id="o-cst" name="step" type="number" inputmode="numeric" min="1" value="1" class="esp-num" aria-label="${th('espace.counter.stepLabel')}">
      <button type="submit" class="btn primary">${icon('plus')}<span>${th('dash.add')}</span></button></form>
    ${list.length ? `<div class="esp-counters">${list.map((e) => `<div class="card" data-key="cc-${esc(e.id)}">${counterCard(ctx, remember(e))}<div class="row between">${visChip(ctx, e)}<button type="button" class="iconbtn sm" data-a="o-del" data-id="${esc(e.id)}" aria-label="${th('espace.note.trash')}">${icon('trash')}</button></div></div>`).join('')}</div>`
    : `<div class="card empty" data-key="cnone"><p>${icon('tally')}</p><p>${th('espace.counter.none')}</p></div>`}`;
}

export const lazy = { id: 'objectifs', scope: 'campaign', title: 'espace.nav.objectifs', navTitle: 'espace.nav.objectifs', icon: 'quest', nav: false, order: 15, roles: ['gm', 'player'] };
export default {
  ...lazy,
  onEnter(ctx) { const p = ctx.route?.params?.get('tab'); if (TABS.includes(p)) ctx.ui.tab = p; },
  render(ctx) {
    const { th, esc, icon } = ctx;
    const tab = tabOf(ctx);
    const q = ctx.use(KEY(ctx));
    const items = (q.data?.items || []).map(remember);
    const head = `<header class="view-h" data-key="head"><div><h1>${th('espace.nav.objectifs')}</h1><p>${th('espace.goal.intro')}</p></div></header>`;
    if (ctx.role === 'guest') return `${head}<div class="card empty"><p>${th('espace.moi.guest')}</p></div>`;
    const count = (type) => items.filter((e) => e.type === type && !(type === 'reminder' && e.data?.done) && !(type === 'quest' && ['done', 'abandoned'].includes(e.data?.status))).length;
    const tabs = `<div class="ptabs" role="tablist" aria-label="${th('espace.nav.objectifs')}" data-key="tabs">${TABS.map((x) => `<button type="button" role="tab" class="ptab" aria-selected="${tab === x}" data-a="o-tab" data-t="${x}" data-key="tab-${x}">${icon(x === 'quetes' ? 'quest' : x === 'rappels' ? 'bell' : 'tally')} ${th('espace.goal.tab.' + x)} <small>${count(x === 'quetes' ? 'quest' : x === 'rappels' ? 'reminder' : 'counter')}</small></button>`).join('')}</div>`;
    const body = q.loading ? `<div class="card">${skel(3)}</div>` : q.error ? `<div class="banner bad"><p>${esc(q.error.message)}</p></div>`
      : tab === 'rappels' ? reminders(ctx, items) : tab === 'compteurs' ? counters(ctx, items) : quests(ctx, items);
    return `${head}${espNav(ctx, 'objectifs')}${tabs}<div class="stack esp-goalsview" role="tabpanel" data-key="panel-${tab}">${body}</div>`;
  },
  actions: {
    'o-tab': (el, ctx) => ctx.set({ tab: el.dataset.t }),
    'o-status': async (el, ctx) => {
      const e = await entryById(ctx, el.dataset.id);
      const res = await savePatch(ctx, e, { data: { ...(e.data || {}), status: el.value, personal: true } });
      if (res) ctx.toast(ctx.t('espace.goal.statusNow', { title: e.title, st: ctx.t('espace.goal.st.' + el.value) }), { type: el.value === 'done' ? 'ok' : '' });
    },
    'o-done': async (el, ctx) => {
      const e = await entryById(ctx, el.dataset.id);
      const res = await savePatch(ctx, e, { data: { ...(e.data || {}), done: el.checked } });
      if (res && el.checked) { ctx.toast(ctx.t('espace.goal.remDone', { title: e.title }), { type: 'ok' }); ctx.play('ok'); }
    },
    'o-edit': async (el, ctx) => {
      const e = await entryById(ctx, el.dataset.id);
      const v = await ctx.form({ title: ctx.t('dash.edit'), wide: true, fields: [{ id: 'title', label: ctx.t('espace.goal.questTitle'), value: e.title, required: true, autofocus: true, maxlength: 200, full: true }, { id: 'body', label: ctx.t('espace.note.text'), type: 'textarea', rows: 5, value: e.body || '', full: true }, { id: 'secret', label: ctx.t('espace.goal.secret'), type: 'checkbox', value: !!e.data?.secret }] });
      if (v) await savePatch(ctx, e, { title: v.title, body: v.body, data: { ...(e.data || {}), secret: v.secret, personal: true } });
    },
    'o-del': async (el, ctx) => {
      const id = el.dataset.id;
      await ctx.api.del(ctx.path(`/entries/${id}`), { label: 'note' });
      refreshEntries(ctx);
      const restore = async () => { await ctx.api.post(ctx.path(`/entries/${id}/restore`), {}, { queue: false }); refreshEntries(ctx); };
      const again = async () => { await ctx.api.del(ctx.path(`/entries/${id}`), { queue: false }); refreshEntries(ctx); };
      // 3.0 (UX6) : pile commune (« Annuler » ajouté au message, puis « Annulé · Rétablir »), rétablissable
      ctx.pushUndo(ctx.t('espace.note.trashUndo'), restore, { redo: again });
      ctx.toast(ctx.t('espace.note.trashed'));
    },
  },
  forms: {
    'o-quest': async (form, ctx, v) => {
      const title = String(v.title || '').trim();
      const input = form.querySelector('[name="title"]');
      if (!title) { input?.focus(); return; }
      const res = await createEntry(ctx, { type: 'quest', title, body: '', data: { personal: true, status: 'active', ...(v.secret ? { secret: true } : {}) }, characterId: ctx.character?.id || null }, { visibility: 'private', undoLabel: ctx.t('espace.undo.create', { title }) });
      if (res?.id) { input.value = ''; form.querySelector('[name="secret"]').checked = false; ctx.toast(ctx.t('espace.goal.questAdded', { title }), { type: 'ok' }); }
      input.focus();
    },
    'o-rem': async (form, ctx, v) => {
      const title = String(v.title || '').trim();
      const input = form.querySelector('[name="title"]');
      if (!title) { input?.focus(); return; }
      const res = await createEntry(ctx, { type: 'reminder', title, body: '', data: { due: v.due || null, done: false } }, { visibility: 'private', undoLabel: ctx.t('espace.undo.create', { title }) });
      if (res?.id) { input.value = ''; form.querySelector('[name="due"]').value = ''; ctx.toast(ctx.t('espace.goal.remAdded', { title }), { type: 'ok' }); }
      input.focus();
    },
    'o-counter': async (form, ctx, v) => {
      const title = String(v.title || '').trim();
      const input = form.querySelector('[name="title"]');
      if (!title) { input?.focus(); return; }
      const res = await createEntry(ctx, { type: 'counter', title, body: '', data: { value: Number(v.value) || 0, step: Math.max(1, Number(v.step) || 1) } }, { visibility: 'private', undoLabel: ctx.t('espace.undo.create', { title }) });
      if (res?.id) { input.value = ''; ctx.toast(ctx.t('espace.counter.added', { title }), { type: 'ok' }); }
      input.focus();
    },
  },
};

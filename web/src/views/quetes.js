/* Quêtes du groupe : colonnes « ouvertes / en cours / terminées / abandonnées » (glisser-déposer sur PC,
   sélecteur d'état partout, une colonne à la fois sur téléphone), participants (« je participe »), donneur
   (lien vers la fiche du PNJ), récompense, « qui y a participé », filtres. Les quêtes personnelles
   (data.personal) restent dans « Mon espace ». */
import { has } from '../core/i18n.js';
import { app } from '../core/app.js';
import * as W from './_wiki.js';
import { parseTags } from './_wikilib.js';
import { nouvellesQuetesFaites } from './_souvenirs-moments-logic.js';

const STATUS = ['open', 'active', 'done', 'abandoned'];
const ICON = { open: 'quest', active: 'flame', done: 'check', abandoned: 'x' };
const listKey = (ctx) => ctx.path('/entries?type=quest&limit=300&full=1');
const npcKey = (ctx) => ctx.path('/entries?type=npc&visibility=group&limit=300&sort=title');
const isPersonal = (e) => !!e.data?.personal || e.data?.status === 'personal';
export const questStatus = (e) => (STATUS.includes(e?.data?.status) ? e.data.status : 'open');
const groupQuests = (items) => (items || []).filter((e) => !isPersonal(e) && (e.visibility === 'group' || e.mine));

// 3.2 (VP26) : quête accomplie (views/_souvenirs-moments.js, chargé au geste). Joué pour qui la termine, et pour ses
// participants qui ont l'écran ouvert quand le MJ la termine (statuts vus d'un rendu à l'autre ; rien au premier rendu).
const vus = new Map(); // cid → Map(id quête → statut vu)
const joues = new Set(); // quêtes déjà jouées sur cet écran
function quetesVues(ctx, items) {
  if (!vus.has(ctx.cid)) vus.set(ctx.cid, new Map());
  for (const e of nouvellesQuetesFaites(vus.get(ctx.cid), items, ctx.me?.id)) if (!joues.has(e.id)) { joues.add(e.id); setTimeout(() => accomplie(ctx, e), 60); }
}
async function accomplie(ctx, e) {
  try {
    const m = await import('./_souvenirs-moments.js');
    m.jouerQuete(e, { names: (ids) => ids.map((u) => W.memberName(ctx, u)), campaign: ctx.campaign?.name || '' });
  } catch (err) { /* le statut est déjà enregistré : le moment n'est qu'un plus */ }
}

let dndReady = false;
function installDnd() {
  if (dndReady) return;
  dndReady = true;
  const clear = () => { for (const el of document.querySelectorAll('.wk-col.drop')) el.classList.remove('drop'); };
  document.addEventListener('dragstart', (ev) => {
    const c = ev.target.closest?.('.wk-qcard[draggable="true"]');
    if (!c) return;
    ev.dataTransfer.setData('text/x-wk-quest', c.dataset.qid);
    ev.dataTransfer.effectAllowed = 'move';
    c.classList.add('dragging');
  });
  document.addEventListener('dragend', (ev) => { ev.target.closest?.('.wk-qcard')?.classList.remove('dragging'); clear(); });
  document.addEventListener('dragover', (ev) => {
    const col = ev.target.closest?.('.wk-col[data-status]');
    if (!col || !Array.from(ev.dataTransfer?.types || []).includes('text/x-wk-quest')) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = 'move';
    if (!col.classList.contains('drop')) { clear(); col.classList.add('drop'); }
  });
  document.addEventListener('drop', (ev) => {
    const col = ev.target.closest?.('.wk-col[data-status]');
    const id = ev.dataTransfer?.getData('text/x-wk-quest');
    clear();
    if (!col || !id) return;
    ev.preventDefault();
    const ctx = app.ctx();
    if (ctx.view?.id !== 'quetes') return;
    setStatus(ctx, id, col.dataset.status).catch((e) => ctx.toast(ctx.t('app.actionError', { msg: e.message }), { type: 'error' }));
  });
}

async function setStatus(ctx, id, status) {
  const e = (ctx.store.get(listKey(ctx))?.items || []).find((x) => x.id === id);
  if (!e || !STATUS.includes(status) || questStatus(e) === status || !e.canWrite) return;
  const prev = questStatus(e);
  const key = listKey(ctx);
  ctx.store.patch(key, (d) => d && ({ ...d, items: d.items.map((x) => (x.id === id ? { ...x, data: { ...x.data, status } } : x)) }));
  try {
    const res = await W.mutateData(ctx, e, (d) => ({ ...d, status }));
    ctx.toast(ctx.t('wiki.q.moved', { title: e.title, status: ctx.t('w.quetes.status.' + status) }), { type: 'ok' });
    ctx.announce(ctx.t('wiki.q.moved', { title: e.title, status: ctx.t('w.quetes.status.' + status) }));
    if (status === 'done') { joues.add(id); accomplie(ctx, { ...e, ...res, data: { ...(e.data || {}), ...(res?.data || {}), status } }); } else ctx.play('tap');
    ctx.pushUndo(ctx.t('wiki.q.undoStatus', { title: e.title }), () => W.mutateData(ctx, res, (d) => ({ ...d, status: prev })));
  } catch (err) {
    ctx.store.invalidate(key);
    throw err;
  }
}

function cardHtml(ctx, e, npcs) {
  const { th, esc, icon } = ctx;
  const d = e.data || {};
  const st = questStatus(e);
  const me = ctx.me?.id;
  const parts = Array.isArray(d.participants) ? d.participants : [];
  const joined = parts.includes(me);
  const can = e.canWrite && W.canCreate(ctx);
  const giverNpc = d.giver ? npcs.find((n) => n.id === d.giver) : null;
  const giver = d.giver ? (giverNpc ? `<a href="${esc(W.entryHref(ctx, giverNpc.id))}">${esc(giverNpc.title)}</a>` : (/^[A-Za-z0-9]{12}$/.test(d.giver) ? `<a href="${esc(W.entryHref(ctx, d.giver))}">${th('ui.entryLink')}</a>` : esc(d.giver))) : '';
  const sub = d.summary || e.excerpt || (e.body ? String(e.body).slice(0, 180) : '');
  const statusSel = can ? `<label class="wk-qstatus"><span class="sr">${th('wiki.q.statusFor', { title: e.title })}</span><select data-a="wk-q-status" data-id="${esc(e.id)}">${STATUS.map((s) => `<option value="${s}"${s === st ? ' selected' : ''}>${th('w.quetes.status.' + s)}</option>`).join('')}</select></label>` : `<span class="pill">${th('w.quetes.status.' + st)}</span>`;
  return `<li class="wk-qcard card" data-key="q-${esc(e.id)}" data-qid="${esc(e.id)}"${can ? ' draggable="true"' : ''}>
    <div class="wk-qhead"><a class="wk-qtitle" href="${esc(W.entryHref(ctx, e.id))}">${esc(e.title || ctx.t('wiki.untitled'))}</a>${e.visibility !== 'group' ? W.visChip(ctx, e) : ''}</div>
    ${sub ? `<p class="small wk-clamp">${esc(sub)}</p>` : ''}
    ${giver || d.reward ? `<dl class="wk-qmeta">${giver ? `<div><dt>${th('wiki.f.giver')}</dt><dd>${giver}</dd></div>` : ''}${d.reward ? `<div><dt>${th('wiki.f.reward')}</dt><dd>${esc(d.reward)}</dd></div>` : ''}</dl>` : ''}
    <div class="wk-qparts"><span class="small muted">${th(st === 'done' || st === 'abandoned' ? 'wiki.q.took' : 'wiki.q.with')}</span>${parts.length ? parts.map((u) => `<span class="pill${u === me ? ' brand' : ''}">${esc(W.memberName(ctx, u))}</span>`).join('') : `<span class="small muted">${th('wiki.q.nobody')}</span>`}</div>
    <div class="wk-qfoot">${statusSel}${W.canCreate(ctx) && e.visibility === 'group' && (e.canWrite) ? `<button type="button" class="btn sm${joined ? '' : ' chipbtn'}" data-a="wk-q-join" data-id="${esc(e.id)}" aria-pressed="${joined}">${icon(joined ? 'check' : 'plus')}<span>${th(joined ? 'wiki.q.joined' : 'wiki.q.join')}</span></button>` : ''}</div>
  </li>`;
}

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'quetes', title: 'nav.quetes', icon: 'quest', nav: true, order: 22 };
export default {
  ...lazy,
  onEnter() { installDnd(); },
  render(ctx) {
    const { th, esc, icon, t } = ctx;
    installDnd();
    const q = ctx.use(listKey(ctx));
    const npcs = ctx.use(npcKey(ctx)).data?.items || [];
    const flavor = `theme.${ctx.theme}.quests`;
    const title = has(flavor) ? t(flavor) : t('nav.quetes');
    const canNew = W.canCreate(ctx);
    const head = `<header class="view-h" data-key="head"><div><h1>${esc(title)}</h1><p>${th('wiki.q.intro')}</p></div>
      ${canNew ? `<button type="button" class="btn primary" data-a="wk-q-new">${icon('plus')}<span>${th('wiki.q.new')}</span></button>` : ''}</header>`;
    if (q.loading) return head + W.subnav(ctx, 'quetes') + W.skelCards(3);
    if (q.error) return head + W.subnav(ctx, 'quetes') + W.errHtml(ctx, q.error, listKey(ctx));
    const u = ctx.ui;
    const me = ctx.me?.id;
    quetesVues(ctx, q.data?.items);
    let list = groupQuests(q.data?.items);
    const total = list.length;
    if (u.mineOnly) list = list.filter((e) => (e.data?.participants || []).includes(me));
    if (u.who) list = list.filter((e) => (e.data?.participants || []).includes(u.who));
    const needle = String(u.qq || '').trim().toLowerCase();
    if (needle) list = list.filter((e) => `${e.title} ${e.data?.summary || ''} ${e.body || ''} ${e.data?.reward || ''}`.toLowerCase().includes(needle));
    const by = Object.fromEntries(STATUS.map((s) => [s, list.filter((e) => questStatus(e) === s)]));
    const col = STATUS.includes(u.col) ? u.col : (by.active.length ? 'active' : 'open');
    const people = W.players(ctx);
    const filters = `<section class="card wk-tools" aria-label="${th('wiki.filters')}" data-key="tools">
        <div class="wk-filters">
          <div class="wk-search grow"><label class="sr" for="wk-qq">${th('wiki.q.search')}</label>${icon('search')}<input id="wk-qq" type="search" data-bind="qq" value="${esc(u.qq || '')}" placeholder="${th('wiki.q.search')}" autocomplete="off"></div>
          ${canNew ? `<button type="button" class="chip${u.mineOnly ? ' on' : ''}" data-a="wk-q-mine" aria-pressed="${!!u.mineOnly}">${icon('user')}<span>${th('wiki.q.mine')}</span></button>` : ''}
          <label class="wk-sel"><span>${th('wiki.q.participant')}</span><select data-a="wk-q-who"><option value="">${th('wiki.filter.anyone')}</option>${people.map((m) => `<option value="${esc(m.id)}"${u.who === m.id ? ' selected' : ''}>${esc(m.displayName || m.username)}</option>`).join('')}</select></label>
        </div></section>`;
    if (!total) {
      return head + W.subnav(ctx, 'quetes') + W.emptyHtml(ctx, t('wiki.q.empty'), canNew ? `<button type="button" class="btn primary" data-a="wk-q-new">${icon('plus')}<span>${th('wiki.q.new')}</span></button>` : '', t('wiki.q.empty.ex'));
    }
    const seg = `<div class="seg full wk-colseg" role="radiogroup" aria-label="${th('wiki.q.columns')}" data-key="colseg">${STATUS.map((s) => `<label><input type="radio" name="wkcol" value="${s}" data-a="wk-q-col"${s === col ? ' checked' : ''}><span>${th('w.quetes.status.' + s)} <b class="num">${by[s].length}</b></span></label>`).join('')}</div>`;
    const cols = STATUS.map((s) => `<section class="wk-col${s === col ? ' on' : ''}" data-status="${s}" aria-labelledby="wk-col-${s}" data-key="col-${s}">
        <h2 id="wk-col-${s}" class="wk-colh">${icon(ICON[s])}<span>${th('w.quetes.status.' + s)}</span><span class="pill line">${by[s].length}</span></h2>
        ${by[s].length ? `<ul class="wk-qlist">${by[s].map((e) => cardHtml(ctx, e, npcs)).join('')}</ul>` : `<p class="small muted wk-colempty">${th('wiki.q.colEmpty')}</p>`}</section>`).join('');
    const hint = canNew ? `<p class="small muted wk-dndhint" data-key="dnd">${icon('grip')} ${th('wiki.q.dndHint')}</p>` : '';
    const noMatch = !list.length ? `<p class="muted center" data-key="nomatch">${th('wiki.empty.filtered')}</p>` : '';
    return `${head}${W.subnav(ctx, 'quetes')}${filters}${seg}${noMatch}<div class="wk-board" data-key="board">${cols}</div>${hint}`;
  },
  actions: {
    ...W.SHARED_ACTIONS,
    'wk-q-col': (el, ctx) => ctx.set({ col: el.value }),
    'wk-q-mine': (el, ctx) => ctx.set({ mineOnly: !ctx.ui.mineOnly }),
    'wk-q-who': (el, ctx) => ctx.set({ who: el.value }),
    'wk-q-status': (el, ctx) => setStatus(ctx, el.dataset.id, el.value),
    'wk-q-join': async (el, ctx) => {
      const e = (ctx.store.get(listKey(ctx))?.items || []).find((x) => x.id === el.dataset.id);
      if (!e) return;
      const me = ctx.me.id;
      const joined = (e.data?.participants || []).includes(me);
      const res = await W.mutateData(ctx, e, (d) => {
        const p = new Set(Array.isArray(d.participants) ? d.participants : []);
        if (joined) p.delete(me); else p.add(me);
        return { ...d, participants: [...p] };
      });
      ctx.toast(ctx.t(joined ? 'wiki.q.left' : 'wiki.q.joinedToast', { title: e.title }), { type: 'ok' });
      ctx.pushUndo(ctx.t('wiki.q.undoJoin'), () => W.mutateData(ctx, res, (d) => {
        const p = new Set(d.participants || []);
        if (joined) p.add(me); else p.delete(me);
        return { ...d, participants: [...p] };
      }));
    },
    'wk-q-new': async (el, ctx) => {
      const { t } = ctx;
      const npcs = ctx.store.get(npcKey(ctx))?.items || [];
      const v = await ctx.form({
        title: t('wiki.q.new'), ok: t('wiki.new.create'), wide: true,
        fields: [
          { id: 'title', label: t('wiki.f.title'), required: true, autofocus: true, maxlength: 300, full: true },
          { id: 'summary', label: t('wiki.f.summary'), maxlength: 240, full: true, hint: t('wiki.f.summaryHint') },
          { id: 'giver', label: t('wiki.f.giver'), type: 'select', value: '', options: [['', t('wiki.q.noGiver')], ...npcs.map((n) => [n.id, n.title])] },
          { id: 'reward', label: t('wiki.f.reward'), maxlength: 200 },
          { id: 'status', label: t('wiki.f.status'), type: 'seg', value: 'open', options: [['open', t('w.quetes.status.open')], ['active', t('w.quetes.status.active')]] },
          { id: 'join', label: t('wiki.q.joinMe'), type: 'checkbox', value: true },
          { id: 'body', label: t('wiki.f.body'), type: 'textarea', rows: 4, full: true },
          { id: 'tags', label: t('wiki.f.tags'), maxlength: 400, full: true, hint: t('wiki.f.tagsHint') },
          { id: 'visibility', label: t('wiki.vis.who'), type: 'seg', value: W.newVis(ctx), options: W.newVisOptions(ctx), full: true, hint: t(W.isGm(ctx) ? 'wiki.new.visHintGm' : 'wiki.new.visHint') },
        ],
      });
      if (!v) return;
      const vis = await W.resolveNewVis(ctx, v.visibility, v.title);
      if (!vis) return;
      const data = { status: v.status === 'active' ? 'active' : 'open', personal: false, participants: v.join ? [ctx.me.id] : [] };
      if (v.summary) data.summary = v.summary;
      if (v.giver) data.giver = v.giver;
      if (v.reward) data.reward = v.reward;
      const tags = parseTags(v.tags); if (tags.length) data.tags = tags;
      const res = await W.createEntry(ctx, { type: 'quest', title: v.title, body: v.body || '', data, ...vis });
      if (res.id && v.giver) ctx.api.post(ctx.path(`/entries/${res.id}/links`), { to: v.giver, kind: 'giver' }, { queue: false }).then(() => W.afterWrite(ctx)).catch(() => {});
      ctx.set({ col: data.status });
      if (!res.queued) ctx.toast(ctx.t('wiki.q.created', { title: v.title }), { type: 'ok' });
      ctx.play('ok');
    },
  },
};

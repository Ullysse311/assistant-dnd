/* Vue « Carnet » (id carnet) : le carnet personnel. Notes rapides horodatées (une ligne + Entrée), dictée
   (Web Speech API si disponible), mots-clés #tag, liens @Nom / #lieu vers une fiche existante (recherche) ou
   créée au passage (PNJ ou lieu, privée), filtres, recherche, épinglage, corbeille (restaurer, purger).
   Publier : visibilité de chaque note d'un geste (Privé / Au MJ / Groupe / Choisis…), publier un passage (la note
   reste privée), dépublier ; un PNJ ou un lieu déjà présent dans la base commune devient un témoignage.
   « Partagées avec moi » : les notes que la table m'a ouvertes, avec mes notes privées rattachées. */
import { app } from '../core/app.js';
import { debounce } from '../core/util.js';
import {
  espNav, skel, visChip, remember, entryById, quickNote, savePatch, setVisibility, createEntry, findTwin, addTestimony,
  confirmFirstGroup, refreshEntries, privateNotesPanel, flavor, visLabel, errorBox, writable,
} from './_espace.js';
import { noteTitle, extractTags, findTrigger, replaceToken, applyLinks, paragraphs, normTitle } from './_espace-logic.js';
import { mdEntry, rememberTitles } from './_shared.js';

const PAGE = 30;
const FILTERS = ['all', 'pinned', 'private', 'shared', 'withme', 'trash'];
const SR = () => (typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null);
/** Le micro est-il permis sur cette page (en-tête Permissions-Policy) ? Sans API pour le savoir : oui. */
export function micAllowed() {
  if (typeof document === 'undefined') return false;
  const pp = document.permissionsPolicy || document.featurePolicy;
  try { return pp?.allowsFeature ? pp.allowsFeature('microphone') !== false : true; } catch (e) { return true; }
}
/** Visibilité par défaut d'une note (préférence : privé, au MJ ou groupe). */
export const defaultVis = (ctx) => (['private', 'gm', 'group'].includes(ctx.prefs?.defaultVisibility) ? ctx.prefs.defaultVisibility : 'private');

function listKey(ctx) {
  const f = ctx.ui.filter || 'all';
  if (f === 'trash') return ctx.path(`/entries?trash=1&withChildren=1&full=1&limit=100`);
  const p = new URLSearchParams({ type: 'note', withChildren: '1', full: '1', limit: String(PAGE) });
  if (f !== 'withme') p.set('owner', 'me');
  if (f === 'pinned') p.set('pinned', '1');
  if (f === 'private') p.set('visibility', 'private');
  if (ctx.ui.tag) p.set('tag', ctx.ui.tag);
  if (ctx.ui.q && String(ctx.ui.q).trim().length >= 2) p.set('q', String(ctx.ui.q).trim());
  return ctx.path('/entries?' + p.toString());
}

/** Mots-clés cliquables dans le rendu Markdown d'une note. */
function withTags(ctx, html) {
  return html.replace(/(^|[\s>(])#([\p{L}\p{N}][\p{L}\p{N}_-]{1,39})/gu, (m, pre, tag) => `${pre}<button type="button" class="esp-tagchip" data-a="c-tag" data-t="${ctx.esc(tag.toLowerCase())}">#${tag}</button>`);
}

// ------------------------------------------------------------ suggestions @Nom / #lieu
/**
 * Suggestions sous la saisie : fiches existantes (la correspondance exacte d'abord), membres (« @identifiant » :
 * mention), créer la fiche, garder le mot-clé (« # »). La première est choisie par Entrée ou Tab.
 */
function suggOptions(ctx) {
  const s = ctx.ui.sugg;
  if (!s) return [];
  const type = s.kind === '@' ? 'npc' : 'place';
  const q = normTitle(s.query);
  const links = (s.items || []).slice(0, 6).map((e) => ({ k: 'link', id: e.id, title: e.title, type: e.type, vis: e.visibility, mine: e.mine }))
    .sort((a, b) => (normTitle(b.title) === q) - (normTitle(a.title) === q));
  const members = s.kind === '@' ? (ctx.campaign?.members || []).filter((m) => m.id !== ctx.me?.id && q && (normTitle(m.username).startsWith(q) || normTitle(m.displayName).startsWith(q)))
    .slice(0, 3).map((m) => ({ k: 'member', title: m.displayName || m.username, username: m.username })) : [];
  const exactMember = members.some((m) => normTitle(m.username) === q);
  const out = exactMember ? [...members, ...links] : [...links, ...members];
  const tag = s.kind === '#' ? [{ k: 'tag', title: s.query }] : [];
  const create = s.query.length >= 2 && !links.some((o) => normTitle(o.title) === q) && !exactMember ? [{ k: 'create', type, title: s.query }] : [];
  // « # » sert surtout aux mots-clés : sans lieu existant, Entrée garde le mot-clé plutôt que de créer un lieu
  return s.kind === '#' ? [...out, ...tag, ...create] : [...out, ...create];
}
async function loadSugg(tr) {
  const ctx = app.ctx();
  if (!ctx.ui.sugg || ctx.ui.sugg.query !== tr.query) return;
  try {
    const res = await ctx.api.get(ctx.path(`/entries?type=${tr.kind === '@' ? 'npc' : 'place'}&limit=6&q=${encodeURIComponent(tr.query)}`));
    if (ctx.ui.sugg && ctx.ui.sugg.query === tr.query) { ctx.ui.sugg.items = rememberTitles(res.items || []); ctx.ui.sugg.loaded = tr.query; app.render(); }
  } catch (e) { if (ctx.ui.sugg && ctx.ui.sugg.query === tr.query) ctx.ui.sugg.loaded = tr.query; /* recherche indisponible : on garde « créer » et « mot-clé » */ }
}
const fetchSugg = debounce(loadSugg, 180);
/** Entrée ou Tab, menu ouvert : la suggestion surlignée (la première par défaut), après la recherche en cours. */
async function pickActive(ctx) {
  const s = ctx.ui.sugg;
  if (!s) return;
  if (s.loaded !== s.query) { fetchSugg.cancel(); await loadSugg({ kind: s.kind, query: s.query }); }
  const opts = suggOptions(ctx);
  if (!opts.length) return;
  await pickSugg(ctx, opts[Math.max(0, Math.min(opts.length - 1, ctx.ui.sugg?.active ?? 0))]);
}

async function pickSugg(ctx, opt) {
  const input = document.getElementById('carnet-in');
  const s = ctx.ui.sugg;
  if (!input || !s || !opt) return;
  const tr = findTrigger(input.value, input.selectionStart ?? input.value.length) || s;
  ctx.ui.links = ctx.ui.links || {};
  let label = opt.title;
  if (opt.k === 'create') {
    const res = await createEntry(ctx, { type: opt.type, title: opt.title, body: '', data: {} }, { visibility: 'private', undo: false });
    if (!res?.id) return;
    ctx.toast(ctx.t(opt.type === 'npc' ? 'espace.link.npcCreated' : 'espace.link.placeCreated', { title: res.title }), { type: 'ok' });
    ctx.ui.links[`${s.kind}${res.title}`] = res.id;
    label = res.title;
  } else if (opt.k === 'link') ctx.ui.links[`${s.kind}${opt.title}`] = opt.id;
  else if (opt.k === 'member') label = opt.username;
  const r = replaceToken(input.value, tr.start, tr.end, `${s.kind}${label} `);
  input.value = r.text;
  ctx.ui.draft = r.text;
  ctx.ui.sugg = null;
  ctx.render();
  setTimeout(() => { input.focus(); try { input.setSelectionRange(r.caret, r.caret); } catch (e) { /* */ } }, 20);
}

// ------------------------------------------------------------ dictée
let rec = null;
function dictate(ctx) {
  const Ctor = SR();
  const input = document.getElementById('carnet-in');
  if (!Ctor || !input) return;
  if (rec) { rec.stop(); return; }
  try {
    rec = new Ctor();
    rec.lang = ctx.lang === 'en' ? 'en-GB' : 'fr-FR';
    rec.interimResults = true;
    rec.continuous = false;
    const base = input.value ? input.value.replace(/\s*$/, ' ') : '';
    rec.onresult = (ev) => { let txt = ''; for (const r of ev.results) txt += r[0].transcript; input.value = base + txt; ctx.ui.draft = input.value; };
    rec.onerror = (ev) => { if (ev.error !== 'aborted' && ev.error !== 'no-speech') ctx.toast(ctx.t('espace.dict.error'), { type: 'warn' }); };
    rec.onend = () => { rec = null; const c2 = app.ctx(); c2.set({ listening: false }); input.focus(); };
    rec.start();
    ctx.set({ listening: true });
    ctx.announce(ctx.t('espace.dict.listening'));
  } catch (e) { rec = null; ctx.toast(ctx.t('espace.dict.error'), { type: 'warn' }); }
}

// ------------------------------------------------------------ rendu
function composer(ctx) {
  const { th, esc, icon } = ctx;
  const vis = ctx.ui.vis || defaultVis(ctx);
  const opts = suggOptions(ctx);
  const active = opts.length ? Math.max(0, Math.min(opts.length - 1, ctx.ui.sugg?.active ?? 0)) : -1;
  const mic = SR() && ctx.prefs.dictation !== false && micAllowed();
  const sugg = opts.length ? `<ul class="esp-sugg" id="carnet-sugg" role="listbox" aria-label="${th('espace.link.suggestions')}" data-key="sugg">${opts.map((o, i) => `<li role="option" id="sg-${i}" aria-selected="${i === active}" data-key="sg-${i}"><button type="button" class="esp-sugg-b${i === active ? ' on' : ''}" data-a="c-sugg" data-i="${i}" tabindex="-1">${o.k === 'link' ? `${icon(o.type === 'npc' ? 'user' : 'pin')}<span>${esc(o.title)}</span>${o.vis === 'private' ? `<small>${th('vis.private')}</small>` : ''}`
      : o.k === 'member' ? `${icon('users')}<span>${esc(o.title)}</span><small>${th('liens.sugg.mention', { user: o.username })}</small>`
      : o.k === 'create' ? `${icon('plus')}<span>${th(o.type === 'npc' ? 'espace.link.createNpc' : 'espace.link.createPlace', { title: o.title })}</span>`
      : `${icon('tag')}<span>${th('espace.link.keepTag', { tag: o.title })}</span>`}</button></li>`).join('')}</ul>` : '';
  return `<form class="esp-composer card" data-form="c-add" data-key="composer" autocomplete="off">
    <div class="esp-compose-row">
      <label class="sr" for="carnet-in">${th('w.notes.new')}</label>
      <input id="carnet-in" name="body" type="text" maxlength="4000" data-bind="draft" data-draft="carnet" data-keys="composer" data-keep="1" enterkeyhint="send" placeholder="${th('espace.note.quickPh')}" role="combobox" aria-autocomplete="list" aria-expanded="${opts.length ? 'true' : 'false'}"${opts.length ? ' aria-controls="carnet-sugg"' : ''}${active >= 0 ? ` aria-activedescendant="sg-${active}"` : ''} aria-describedby="carnet-help">
      ${mic ? `<button type="button" class="iconbtn bordered esp-mic${ctx.ui.listening ? ' on' : ''}" data-a="c-mic" aria-pressed="${!!ctx.ui.listening}" aria-label="${th(ctx.ui.listening ? 'espace.dict.stop' : 'espace.dict.start')}" title="${th(ctx.ui.listening ? 'espace.dict.stop' : 'espace.dict.start')}">${icon('mic')}</button>` : ''}
      <button type="button" class="iconbtn bordered" data-a="c-big" aria-label="${th('espace.note.bigEditor')}" title="${th('espace.note.bigEditor')}">${icon('expand')}</button>
      <button type="submit" class="btn primary">${icon('plus')}<span>${th('w.notes.add')}</span></button>
    </div>${sugg}
    <div class="row between"><span class="seg sm" role="radiogroup" aria-label="${th('w.notes.visibility')}">${['private', 'gm', 'group'].map((v) => `<label><input type="radio" name="vis" value="${v}" data-a="c-vis"${v === vis ? ' checked' : ''}><span>${icon(v === 'private' ? 'lock' : v === 'gm' ? 'eye' : 'users')}${esc(visLabel(v))}</span></label>`).join('')}</span>
    <small class="hint" id="carnet-help">${th('espace.note.help')}</small></div></form>`;
}

function filters(ctx, items) {
  const { th, esc, icon } = ctx;
  const f = ctx.ui.filter || 'all';
  const tags = new Map();
  for (const e of items) for (const tg of e.data?.tags || []) tags.set(tg, (tags.get(tg) || 0) + 1);
  const top = [...tags.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  return `<div class="esp-filters" data-key="filters">
    <div class="chips" role="group" aria-label="${th('espace.note.filters')}">${FILTERS.map((x) => `<button type="button" class="chip${f === x ? ' on' : ''}" aria-pressed="${f === x}" data-a="c-filter" data-f="${x}">${icon({ all: 'note', pinned: 'pin', private: 'lock', shared: 'users', withme: 'chat', trash: 'trash' }[x])}<span>${th('espace.note.f.' + x)}</span></button>`).join('')}</div>
    ${f !== 'trash' ? `<div class="row"><label class="sr" for="carnet-q">${th('espace.note.search')}</label><input id="carnet-q" class="esp-search" type="search" data-bind="q" value="${esc(ctx.ui.q || '')}" placeholder="${th('espace.note.search')}" autocomplete="off">
      ${ctx.ui.tag ? `<button type="button" class="chip on" data-a="c-tag" data-t="">#${esc(ctx.ui.tag)} ${icon('x')}<span class="sr">${th('espace.note.clearTag')}</span></button>` : top.map(([tg, n]) => `<button type="button" class="chip esp-sm esp-tagf" data-a="c-tag" data-t="${esc(tg)}">#${esc(tg)} <small>${n}</small></button>`).join('')}</div>` : ''}</div>`;
}

function noteItem(ctx, e) {
  const { th, esc, icon } = ctx;
  remember(e);
  const mine = e.mine;
  const shared = e.visibility !== 'private';
  const pnOpen = ctx.ui.pnOpen === e.id;
  const body = String(e.body || '');
  const long = body.length > 420 || body.split('\n').length > 8;
  const open = !!ctx.ui.expanded?.[e.id];
  return `<li class="esp-note card${e.visibility === 'private' ? ' priv' : ''}${e.pinned ? ' pinned' : ''}" data-key="n-${esc(e.id)}" data-note="${esc(e.id)}">
    <div class="esp-note-h">
      ${mine ? `<button type="button" class="iconbtn sm esp-pin${e.pinned ? ' on' : ''}" data-a="c-pin" data-id="${esc(e.id)}" aria-pressed="${!!e.pinned}" aria-label="${th(e.pinned ? 'espace.note.unpin' : 'espace.note.pin')}" title="${th(e.pinned ? 'espace.note.unpin' : 'espace.note.pin')}">${icon('pin')}</button>` : ''}
      <small class="muted" title="${esc(ctx.fmtDate(e.createdAt, 'datetime'))}">${esc(ctx.fmtDate(e.createdAt, 'datetime'))}${e.updatedAt !== e.createdAt ? ` · ${th('espace.note.edited', { when: ctx.fmtRel(e.updatedAt) })}` : ''}</small>
      ${e.data?.testimony ? `<span class="pill line">${th('espace.testimony.pill')}</span>` : ''}${e.data?.passage ? `<span class="pill line">${th('espace.passage.pill')}</span>` : ''}${e.visibility === 'group' ? `<span class="pill line esp-inwiki">${icon('book')}<span>${th('espace.note.inWiki')}</span></span>` : ''}
      <span class="grow"></span>${visChip(ctx, e)}</div>
    <div class="prose esp-note-b${long && !open ? ' esp-clamp' : ''}" data-note-body="${esc(e.id)}" id="nb-${esc(e.id)}">${withTags(ctx, mdEntry(ctx, e, e.body || e.title))}</div>
    ${long ? `<button type="button" class="btn ghost sm esp-more" data-a="c-expand" data-id="${esc(e.id)}" aria-expanded="${open}" aria-controls="nb-${esc(e.id)}">${icon(open ? 'chevu' : 'chevd')}<span>${th(open ? 'espace.note.less' : 'espace.note.readMore')}</span></button>` : ''}
    ${mine && writable(ctx) ? `<div class="row esp-note-a">
      <button type="button" class="btn ghost sm" data-a="c-edit" data-id="${esc(e.id)}" title="${th('dash.edit')}">${icon('edit')}<span>${th('dash.edit')}</span></button>
      <button type="button" class="btn ghost sm" data-a="c-passage" data-id="${esc(e.id)}" title="${th('espace.passage.publish')}">${icon('send')}<span>${th('espace.passage.publish')}</span></button>
      ${shared ? `<button type="button" class="btn ghost sm" data-a="c-unpub" data-id="${esc(e.id)}" title="${th('espace.note.unpublish')}">${icon('lock')}<span>${th('espace.note.unpublish')}</span></button>` : ''}
      <button type="button" class="btn ghost sm danger" data-a="c-trash" data-id="${esc(e.id)}" title="${th('espace.note.trash')}">${icon('trash')}<span>${th('espace.note.trash')}</span></button></div>`
    : !mine ? `<div class="row esp-note-a"><button type="button" class="btn ghost sm" data-a="c-pn" data-id="${esc(e.id)}" aria-expanded="${pnOpen}">${icon('lock')}<span>${esc(flavor(ctx, 'priv', 'espace.pn.title'))}</span></button></div>${pnOpen ? privateNotesPanel(ctx, e.id) : ''}` : ''}
  </li>`;
}

function trashItem(ctx, e) {
  const { th, esc, icon } = ctx;
  return `<li class="esp-note card" data-key="t-${esc(e.id)}"><div class="esp-note-h"><span class="pill line">${esc(ctx.t('espace.type.' + e.type) === 'espace.type.' + e.type ? e.type : ctx.t('espace.type.' + e.type))}</span><b>${esc(e.title || '—')}</b><span class="grow"></span><small class="muted">${th('espace.trash.when', { when: ctx.fmtRel(e.deletedAt || e.updatedAt) })}</small></div>
    ${e.body ? `<div class="prose esp-note-b">${mdEntry(ctx, e, String(e.body).slice(0, 400))}</div>` : ''}
    <div class="row esp-note-a"><button type="button" class="btn sm" data-a="c-restore" data-id="${esc(e.id)}">${icon('restore')}<span>${th('espace.trash.restore')}</span></button><button type="button" class="btn ghost danger sm" data-a="c-purge" data-id="${esc(e.id)}">${icon('trash')}<span>${th('espace.trash.purge')}</span></button></div></li>`;
}

function render(ctx) {
  const { th, esc, icon } = ctx;
  const f = ctx.ui.filter || 'all';
  const key = listKey(ctx);
  const q = ctx.use(key);
  const extra = ctx.ui.extra?.key === key ? ctx.ui.extra : null;
  let items = [...(q.data?.items || []), ...(extra?.items || [])].filter((e, i, a) => a.findIndex((x) => x.id === e.id) === i);
  rememberTitles(items);
  if (f === 'shared') items = items.filter((e) => e.visibility !== 'private');
  if (f === 'withme') items = items.filter((e) => !e.mine);
  const next = extra ? extra.next : q.data?.next;
  const title = flavor(ctx, 'notes', 'espace.nav.carnet');
  const head = `<header class="view-h" data-key="head"><div><h1>${esc(title)}</h1><p>${th('espace.carnet.intro')}</p></div></header>`;
  let list;
  if (q.loading) list = `<div class="card">${skel(4)}</div>`;
  else if (q.error) list = errorBox(ctx, q.error, key);
  else if (!items.length) {
    const emptyKey = f === 'trash' ? 'espace.trash.empty' : f === 'withme' ? 'espace.note.noneWithMe' : ctx.ui.q || ctx.ui.tag || f !== 'all' ? 'espace.note.noMatch' : ctx.role === 'guest' ? 'espace.moi.guest' : ctx.campaign?.archivedAt ? 'cv.archived.sub' : 'espace.note.none';
    // 3.0 (UX16) : illustration du carnet, la phrase, un exemple, l'action
    list = `<div class="card empty c-vide" data-key="empty" data-sujet="notes"><p>${icon(f === 'trash' ? 'trash' : 'feather')}</p><p class="c-vide-t">${th(emptyKey)}</p>${emptyKey === 'espace.note.none' ? `<p class="c-vide-ex">${th('espace.note.none.ex')}</p>` : ''}
      ${f === 'all' && !ctx.ui.q && !ctx.ui.tag && writable(ctx) ? `<button type="button" class="btn primary" data-a="c-focus">${icon('plus')}<span>${th('espace.note.first')}</span></button>` : ''}</div>`;
  } else {
    list = `<ul class="esp-notes" data-key="list-${esc(f)}">${items.map((e) => (f === 'trash' ? trashItem(ctx, e) : noteItem(ctx, e))).join('')}</ul>
      ${next && f !== 'trash' ? `<div class="row" style="justify-content:center"><button type="button" class="btn ghost" data-a="c-more" data-next="${esc(next)}">${icon('down')}<span>${th('espace.note.more')}</span></button></div>` : ''}`;
  }
  // 3.0 (UX6) : le filtre « corbeille » du carnet garde ses notes ; la corbeille unique de la campagne réunit le reste
  const allTrash = f === 'trash' && ctx.role !== 'guest' ? `<p class="row" data-key="trash-all"><a class="btn ghost sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'corbeille' }))}">${icon('trash')}<span>${th('trash.seeAll')}</span></a></p>` : '';
  return `${head}${espNav(ctx, 'carnet')}${writable(ctx) ? composer(ctx) : ''}${filters(ctx, q.data?.items || [])}${f === 'all' ? pendingNotes(ctx) : ''}${allTrash}${list}`;
}

/** Notes écrites hors ligne, encore dans la file d'envoi : visibles (grisées) pour ne pas être retapées. */
function pendingNotes(ctx) {
  let items = [];
  try { items = (ctx.api.queue?.list?.() || []).filter((x) => x.method === 'POST' && x.url === ctx.path('/entries') && (!x.body?.type || x.body.type === 'note')); } catch (e) { items = []; }
  if (!items.length) return '';
  return `<ul class="esp-notes esp-pending" data-key="pending" aria-label="${ctx.th('espace.pending.list')}">${items.map((x) => `<li class="esp-note card" data-key="q-${ctx.esc(x.id)}" aria-disabled="true" style="opacity:.7">
    <div class="esp-note-h"><span class="pill warn">${ctx.icon('clock')}${ctx.th('espace.pending.one')}</span><b>${ctx.esc(x.body?.title || '')}</b></div>
    ${x.body?.body ? `<div class="prose esp-note-b">${ctx.md(String(x.body.body).slice(0, 600))}</div>` : ''}</li>`).join('')}</ul>`;
}

// ------------------------------------------------------------ édition, passage
async function editNote(ctx, e) {
  const v = await ctx.form({
    title: ctx.t('espace.note.editTitle'), wide: true,
    fields: [{ id: 'body', label: ctx.t('espace.note.text'), type: 'textarea', rows: 10, value: e.body || '', full: true, autofocus: true, hint: ctx.t('espace.note.mdHint') }],
    ok: ctx.t('ui.save'),
    onMount: (s) => { const ta = s.el.querySelector('textarea'); ta?.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); s.el.querySelector('[data-ok]').click(); } }); },
  });
  if (!v || v.body === e.body) return;
  const res = await savePatch(ctx, e, { body: v.body, title: noteTitle(v.body) || e.title, data: { ...(e.data || {}), tags: extractTags(v.body) } });
  if (res) ctx.toast(ctx.t('ui.saved'), { type: 'ok' });
}

/** Publier un passage : un paragraphe (ou la sélection) devient une nouvelle entrée publiée ; la note reste privée. */
async function publishPassage(ctx, e) {
  const sel = (() => {
    const s = window.getSelection?.();
    const box = document.querySelector(`[data-note-body="${CSS.escape(e.id)}"]`);
    if (!s || s.isCollapsed || !box || !box.contains(s.anchorNode)) return '';
    return String(s.toString() || '').trim();
  })();
  const paras = paragraphs(e.body || '');
  const choices = [...(sel ? [sel] : []), ...paras];
  if (!choices.length) return;
  // présélection : la sélection, sinon le premier vrai paragraphe (pas un titre ni une ligne de quelques mots)
  const isHeading = (p) => /^#{1,6}\s/.test(p) || (!/[.!?:…]$/.test(p.trim()) && p.trim().split(/\s+/).length <= 8 && !p.includes('\n'));
  const pre = sel ? 0 : Math.max(0, choices.findIndex((p) => !isHeading(p)));
  const TYPES = [['note', ctx.t('espace.type.note')], ['npc', ctx.t('espace.type.npc')], ['place', ctx.t('espace.type.place')], ['clue', ctx.t('espace.type.clue')], ['rumor', ctx.t('espace.type.rumor')]];
  const v = await new Promise((resolve) => {
    const s = ctx.sheet({
      title: `${ctx.icon('send')} ${ctx.th('espace.passage.title')}`, wide: true,
      body: `<p class="muted">${ctx.th('espace.passage.intro')}</p>
        <fieldset class="field"><legend>${ctx.th('espace.passage.which')}</legend><div class="stack tight esp-passages">${choices.map((p, i) => `<label class="esp-passage"><input type="radio" name="pp" value="${i}"${i === pre ? ' checked' : ''}><span>${i === 0 && sel ? `<small class="pill line">${ctx.th('espace.passage.selection')}</small>` : ''}<span class="prose">${ctx.md(p)}</span></span></label>`).join('')}</div></fieldset>
        <div class="form">
          <div class="field full"><label for="pp-title">${ctx.th('espace.passage.titleLabel')}</label><input id="pp-title" name="title" type="text" maxlength="200" value="${ctx.esc(noteTitle(choices[pre]))}"></div>
          <fieldset class="field"><legend>${ctx.th('espace.passage.type')}</legend><select name="type" aria-label="${ctx.th('espace.passage.type')}">${TYPES.map(([id, l]) => `<option value="${id}">${ctx.esc(l)}</option>`).join('')}</select></fieldset>
          <fieldset class="field"><legend>${ctx.th('espace.passage.to')}</legend><span class="seg">${['group', 'gm'].map((x, i) => `<label><input type="radio" name="pvis" value="${x}"${i === 0 ? ' checked' : ''}><span>${ctx.esc(visLabel(x))}</span></label>`).join('')}</span></fieldset>
        </div>`,
      foot: `<button type="button" class="btn ghost" data-close>${ctx.th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${ctx.icon('send')}<span>${ctx.th('espace.passage.go')}</span></button>`,
      onClose: (x) => resolve(x && typeof x === 'object' ? x : null),
    });
    const title = s.el.querySelector('#pp-title');
    let touched = false;
    title.addEventListener('input', () => { touched = true; });
    s.el.addEventListener('change', (ev) => { if (ev.target.name === 'pp' && !touched) title.value = noteTitle(choices[Number(ev.target.value)]); });
    s.el.querySelector('[data-ok]').onclick = () => s.close({ body: choices[Number(s.el.querySelector('input[name="pp"]:checked')?.value || 0)], title: title.value.trim(), type: s.el.querySelector('select[name="type"]').value, vis: s.el.querySelector('input[name="pvis"]:checked')?.value || 'group' });
  });
  if (!v) return;
  const title = v.title || noteTitle(v.body);
  if (v.vis === 'group' && !(await confirmFirstGroup(ctx, { title }))) return;
  if (v.vis === 'group') {
    const twin = await findTwin(ctx, v.type, title);
    if (twin) {
      const pick = await new Promise((resolve) => {
        const s = ctx.sheet({
          title: ctx.esc(ctx.t('espace.testimony.title')),
          body: `<p class="lead">${ctx.th('espace.testimony.found', { title: twin.title, name: twin.ownerName || '?' })}</p>`,
          foot: `<button type="button" class="btn ghost" data-close>${ctx.th('ui.cancel')}</button><button type="button" class="btn" data-dup>${ctx.th('espace.testimony.publishAnyway')}</button><button type="button" class="btn primary" data-tm autofocus>${ctx.th('espace.testimony.add')}</button>`,
          onClose: (x) => resolve(typeof x === 'string' ? x : null),
        });
        s.el.querySelector('[data-tm]').onclick = () => s.close('testimony');
        s.el.querySelector('[data-dup]').onclick = () => s.close('dup');
      });
      if (!pick) return;
      if (pick === 'testimony') { await addTestimony(ctx, twin, { title, body: v.body }); return; }
    }
  }
  const res = await createEntry(ctx, { type: v.type, title, body: v.body, data: { tags: extractTags(v.body), passage: true } }, { visibility: v.vis, undoLabel: ctx.t('espace.passage.undo', { title }) });
  if (res?.id) ctx.toast(ctx.t('espace.passage.done', { title, vis: visLabel(v.vis) }), { type: 'ok', action: v.type !== 'note' ? { label: ctx.t('espace.open'), run: () => ctx.go(ctx.href({ cid: ctx.cid, view: 'wiki', id: res.id })) } : undefined });
}

async function bigEditor(ctx) {
  const input = document.getElementById('carnet-in');
  const v = await ctx.form({
    title: ctx.t('w.notes.new'), wide: true,
    fields: [{ id: 'body', label: ctx.t('espace.note.text'), type: 'textarea', rows: 10, value: input?.value || '', full: true, autofocus: true, hint: ctx.t('espace.note.mdHint') }],
    ok: ctx.t('w.notes.add'),
    onMount: (s) => { const ta = s.el.querySelector('textarea'); ta?.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); s.el.querySelector('[data-ok]').click(); } }); },
  });
  if (!v || !v.body.trim()) return;
  const vis = ctx.ui.vis || defaultVis(ctx);
  const res = await quickNote(ctx, applyLinks(v.body, ctx.ui.links || {}), { visibility: vis });
  if (res) { if (input) input.value = ''; ctx.ui.draft = ''; ctx.ui.links = {}; }
}

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'carnet', scope: 'campaign', title: 'espace.nav.carnet', navTitle: 'espace.nav.carnet', icon: 'feather', nav: true, order: 12, roles: ['gm', 'player'] };
export default {
  ...lazy,
  render,
  onLeave() { if (rec) { try { rec.abort(); } catch (e) { /* */ } rec = null; } },
  binds: {
    draft(val, ctx, el) {
      const tr = findTrigger(el.value, el.selectionStart ?? el.value.length);
      if (!tr) { ctx.ui.sugg = null; return; }
      const same = ctx.ui.sugg && ctx.ui.sugg.kind === tr.kind && ctx.ui.sugg.query === tr.query;
      ctx.ui.sugg = { ...tr, items: same ? ctx.ui.sugg.items : [], active: same ? ctx.ui.sugg.active : 0, loaded: same ? ctx.ui.sugg.loaded : null };
      if (!same) fetchSugg(tr);
    },
    q(val, ctx) { ctx.ui.extra = null; },
  },
  keys: {
    composer(ev, el, ctx) {
      const opts = suggOptions(ctx);
      // seulement quand le menu est affiché : une saisie rapide « @Jacob » + Entrée part telle quelle (le serveur lie le nom exact)
      if (!ctx.ui.sugg || !opts.length || !document.getElementById('carnet-sugg') || ev.isComposing) return false;
      const s = ctx.ui.sugg;
      const cur = Math.max(0, Math.min(opts.length - 1, s.active ?? 0));
      if (ev.key === 'ArrowDown') { s.active = (cur + 1) % opts.length; ctx.render(); return true; }
      if (ev.key === 'ArrowUp') { s.active = cur <= 0 ? opts.length - 1 : cur - 1; ctx.render(); return true; }
      if (ev.key === 'Escape') { ctx.ui.sugg = null; ctx.render(); return true; }
      if ((ev.key === 'Enter' && !ev.shiftKey) || (ev.key === 'Tab' && !ev.shiftKey)) { s.active = cur; pickActive(ctx).catch((e) => ctx.toast(e.message, { type: 'error' })); return true; }
      return false;
    },
  },
  actions: {
    'c-vis': (el, ctx) => { ctx.ui.vis = el.value; },
    'c-sugg': (el, ctx) => pickSugg(ctx, suggOptions(ctx)[Number(el.dataset.i)]),
    'c-mic': (el, ctx) => dictate(ctx),
    'c-big': (el, ctx) => bigEditor(ctx),
    'c-focus': () => document.getElementById('carnet-in')?.focus(),
    'c-filter': (el, ctx) => ctx.set({ filter: el.dataset.f, extra: null, pnOpen: null }),
    'c-tag': (el, ctx) => ctx.set({ tag: el.dataset.t || null, extra: null, filter: (ctx.ui.filter === 'trash' || ctx.ui.filter === 'withme') ? 'all' : ctx.ui.filter }),
    'c-expand': (el, ctx) => ctx.set({ expanded: { ...(ctx.ui.expanded || {}), [el.dataset.id]: !ctx.ui.expanded?.[el.dataset.id] } }),
    'c-pn': (el, ctx) => ctx.set({ pnOpen: ctx.ui.pnOpen === el.dataset.id ? null : el.dataset.id }),
    'c-more': async (el, ctx) => {
      const key = listKey(ctx);
      const res = await ctx.api.get(`${key}&cursor=${encodeURIComponent(el.dataset.next)}`);
      const prev = ctx.ui.extra?.key === key ? ctx.ui.extra.items : [];
      ctx.set({ extra: { key, items: [...prev, ...(res.items || [])], next: res.next } });
    },
    'c-pin': async (el, ctx) => {
      const e = await entryById(ctx, el.dataset.id);
      const res = await savePatch(ctx, e, { pinned: !e.pinned });
      if (res) ctx.toast(ctx.t(res.pinned ? 'espace.note.pinned' : 'espace.note.unpinned'));
    },
    'c-edit': async (el, ctx) => editNote(ctx, await entryById(ctx, el.dataset.id)),
    'c-passage': async (el, ctx) => publishPassage(ctx, await entryById(ctx, el.dataset.id)),
    'c-unpub': async (el, ctx) => setVisibility(ctx, await entryById(ctx, el.dataset.id), 'private'),
    'c-trash': async (el, ctx) => {
      const id = el.dataset.id;
      await ctx.api.del(ctx.path(`/entries/${id}`), { label: 'note' });
      refreshEntries(ctx);
      const restore = async () => { await ctx.api.post(ctx.path(`/entries/${id}/restore`), {}, { queue: false }); refreshEntries(ctx); };
      const again = async () => { await ctx.api.del(ctx.path(`/entries/${id}`), { queue: false }); refreshEntries(ctx); };
      // 3.0 (UX6) : pile commune (« Annuler » ajouté au message, puis « Annulé · Rétablir »), rétablissable
      ctx.pushUndo(ctx.t('espace.note.trashUndo'), restore, { redo: again });
      ctx.toast(ctx.t('espace.note.trashed'));
    },
    'c-restore': async (el, ctx) => {
      await ctx.api.post(ctx.path(`/entries/${el.dataset.id}/restore`), {}, { queue: false });
      refreshEntries(ctx);
      ctx.toast(ctx.t('espace.trash.restored'), { type: 'ok' });
    },
    'c-purge': async (el, ctx) => {
      if (!(await ctx.confirm(ctx.t('espace.trash.purgeQ'), { danger: true, ok: ctx.t('espace.trash.purge') }))) return;
      await ctx.api.del(ctx.path(`/entries/${el.dataset.id}/purge`), { queue: false });
      refreshEntries(ctx);
      ctx.toast(ctx.t('espace.trash.purged'));
    },
  },
  forms: {
    'c-add': async (form, ctx, v) => {
      const input = form.querySelector('#carnet-in');
      const raw = String(input?.value || v.body || '').trim();
      if (!raw) { input?.focus(); return; }
      const vis = ['private', 'gm', 'group'].includes(v.vis) ? v.vis : defaultVis(ctx);
      const body = applyLinks(raw, ctx.ui.links || {});
      if (input) input.value = '';
      ctx.ui.draft = ''; ctx.ui.sugg = null;
      const res = await quickNote(ctx, body, { visibility: vis });
      if (!res) { if (input && !input.value) input.value = raw; return; }
      ctx.ui.links = {};
      input?.focus();
    },
  },
};

if (typeof document !== 'undefined' && !globalThis.__carnetSuggTouch) {
  globalThis.__carnetSuggTouch = true;
  const keep = (ev) => { if (ev.target.closest?.('.esp-sugg-b')) ev.preventDefault(); };
  document.addEventListener('pointerdown', keep, true);
  document.addEventListener('mousedown', keep, true);
}

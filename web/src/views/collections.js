/* Vue « Collections » (id collections) : collections personnelles (entrée collection + pièces collection_item
   filles, champs définis par le joueur). Modèles prêts : Registre des chaussures gauches (le gag de Lefty),
   trophées de chasse, cicatrices, baguettes mangées, ou collection vide. Ajout d'une pièce en 5 secondes,
   tri, filtre, recherche, compteur ; une collection se publie au groupe d'un geste (avec ses pièces).
   #/c/<cid>/collections : la liste ; #/c/<cid>/collections/<id> : une collection. */
import {
  espNav, skel, visChip, remember, createEntry, savePatch, pickVisibility, setVisibility, refreshEntries, addCollectionItem, entryById, choose,
} from './_espace.js';
import {
  COLLECTION_TEMPLATES, FIELD_TYPES, fieldDefs, mainField, templateData, sortItems, matchItem, matchOption, fieldKey, normTitle,
} from './_espace-logic.js';
import { hash } from '../core/util.js';
import { has } from '../core/i18n.js';

const TPL_ICON = Object.fromEntries(COLLECTION_TEMPLATES.map((x) => [x.id, x.icon]));
const colIcon = (col) => TPL_ICON[col?.data?.template] || col?.data?.icon || (Array.isArray(col?.data?.fields) && col.data.fields.includes('piece') ? 'boot' : 'star');
const listMine = (ctx) => ctx.path('/entries?type=collection&owner=me&limit=100');
const listAll = (ctx) => ctx.path('/entries?type=collection&limit=100');
const itemsMine = (ctx) => ctx.path('/entries?type=collection_item&owner=me&withChildren=1&limit=500');
const detailKey = (ctx, id) => ctx.path(`/entries/${id}`);

/** Libellé d'un champ : saisi par le joueur, sinon traduit (champs des modèles). */
export function fieldLabel(ctx, f) {
  if (f.label) return f.label;
  return has('espace.col.f.' + f.key) ? ctx.t('espace.col.f.' + f.key) : f.key;
}
const optLabel = (ctx, f, o) => (has(`espace.col.o.${f.key}.${o}`) ? ctx.t(`espace.col.o.${f.key}.${o}`) : o);
/** Valeur lisible d'un champ d'une pièce. */
function fieldValue(ctx, f, v) {
  if (v === undefined || v === null || v === '') return '';
  if (f.type === 'rating') return '';
  if (f.type === 'select') { const o = matchOption(v, f.options || [], {}); return o ? optLabel(ctx, f, o) : String(v); }
  if (f.type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(String(v))) return ctx.fmtDate(v);
  if (f.type === 'number') return ctx.fmtNum(v);
  return String(v);
}
const rating = (ctx, f, n) => `<span class="esp-rating" role="img" aria-label="${ctx.th('espace.col.ratingOf', { label: fieldLabel(ctx, f), n: Number(n) || 0, max: f.max || 5 })}">${Array.from({ length: f.max || 5 }, (_, i) => `<i class="${i < (Number(n) || 0) ? 'on' : ''}"></i>`).join('')}</span>`;

/** Dessin original d'une pièce (chaussure, botte, chaussette) teinté par le thème. */
function pieceArt(ctx, col, it, big = false) {
  const tpl = col?.data?.template || (colIcon(col) === 'boot' ? 'lefty' : '');
  const pct = 35 + (hash(it.title + (it.data?.n || '')) % 50);
  const fill = `color-mix(in srgb, var(--brand) ${pct}%, var(--surface2))`;
  if (tpl !== 'lefty') return `<span class="esp-art${big ? ' big' : ''}" aria-hidden="true" style="--art:${fill}">${ctx.icon(colIcon(col))}</span>`;
  const txt = normTitle(`${it.title} ${it.data?.kind || ''}`);
  const kind = /chaussette|sock|bas\b/.test(txt) ? 'sock' : /botte|boot/.test(txt) ? 'boot' : /sandale|sandal/.test(txt) ? 'sandal' : 'shoe';
  const P = {
    shoe: 'M104 46 L66 43 Q58 30 44 33 L24 44 Q10 50 10 61 L10 69 L108 69 L108 53 Q108 47 104 46 Z',
    boot: 'M100 8 L70 8 L70 44 L36 51 Q12 56 12 66 L12 72 L106 72 L106 14 Q106 8 100 8 Z',
    sock: 'M96 6 L68 6 L68 42 L36 47 Q14 51 14 63 Q14 75 30 75 L80 73 Q98 71 98 53 L98 8 Z',
    sandal: 'M108 64 L12 64 Q6 64 8 70 L10 72 L108 72 Z',
  };
  const extra = kind === 'sandal' ? `<path d="M30 64 Q44 42 62 50 M66 64 Q76 44 96 48" fill="none" stroke="${fill}" stroke-width="6" stroke-linecap="round"/>`
    : kind === 'sock' ? '<path d="M68 14 H98 M68 21 H98" class="seam"/>' : kind === 'boot' ? '<path d="M70 20 H106 M70 30 H106" class="seam"/>' : '<path d="M46 39 L60 45 M52 35 L64 42" class="seam"/>';
  return `<svg class="esp-boot${big ? ' big' : ''}" viewBox="0 0 120 84" aria-hidden="true" focusable="false"><path d="${P[kind]}" style="fill:${kind === 'sandal' ? 'none' : fill}"/>${kind === 'sock' || kind === 'sandal' ? '' : '<rect x="8" y="69" width="102" height="6" rx="3" class="sole"/>'}${extra}</svg>`;
}

// ------------------------------------------------------------ liste des collections
function renderList(ctx) {
  const { th, esc, icon } = ctx;
  const mine = ctx.use(listMine(ctx));
  const counts = ctx.use(itemsMine(ctx));
  const all = ctx.use(listAll(ctx));
  const n = new Map();
  for (const it of counts.data?.items || []) n.set(it.parentId, (n.get(it.parentId) || 0) + 1);
  const cols = (mine.data?.items || []).map(remember);
  const others = (all.data?.items || []).filter((c) => !c.mine).map(remember);
  const card = (c, own) => `<li data-key="col-${esc(c.id)}"><a class="card esp-colcard" href="${esc(ctx.href({ cid: ctx.cid, view: 'collections', id: c.id }))}">
      <span class="esp-colicon" aria-hidden="true">${icon(colIcon(c))}</span><span class="grow"><b>${esc(c.title)}</b><small>${own ? th('espace.col.count', { n: n.get(c.id) || 0 }) : th('espace.vis.by', { name: c.ownerName || '?' })}</small></span></a>
      ${own ? `<span class="esp-colvis">${visChip(ctx, c)}</span>` : ''}</li>`;
  const list = mine.loading ? `<div class="card">${skel(3)}</div>` : mine.error ? `<p class="bad">${esc(mine.error.message)}</p>`
    : cols.length ? `<ul class="esp-cols">${cols.map((c) => card(c, true)).join('')}</ul>`
    : `<div class="card empty" data-key="empty"><p>${icon('boot')}</p><p>${th('espace.col.none')}</p>${ctx.role === 'guest' ? '' : `<button type="button" class="btn primary" data-a="col-new" data-tpl="lefty">${icon('boot')}<span>${th('espace.col.startLefty')}</span></button>`}</div>`;
  return `<header class="view-h" data-key="head"><div><h1>${th('espace.nav.collections')}</h1><p>${th('espace.col.intro')}</p></div>
      ${ctx.role === 'guest' ? '' : `<button type="button" class="btn primary" data-a="col-new">${icon('plus')}<span>${th('espace.col.new')}</span></button>`}</header>
    ${espNav(ctx, 'collections')}
    <section aria-labelledby="cm-h" data-key="mine"><h2 id="cm-h" class="esp-h2">${th('espace.col.mine')}</h2>${list}</section>
    ${others.length ? `<section aria-labelledby="co-h" data-key="others"><h2 id="co-h" class="esp-h2">${th('espace.col.table')}</h2><ul class="esp-cols">${others.map((c) => card(c, false)).join('')}</ul></section>` : ''}`;
}

// ------------------------------------------------------------ une collection
function itemCard(ctx, col, defs, it) {
  const { esc } = ctx;
  const main = mainField(defs);
  const shown = defs.filter((f) => f.key !== main.key && f.type !== 'longtext').slice(0, 3);
  const ratings = defs.filter((f) => f.type === 'rating' && it.data?.[f.key]);
  return `<li data-key="it-${esc(it.id)}"><button type="button" class="esp-piece" data-a="col-item" data-id="${esc(it.id)}">
    <span class="esp-piece-art">${pieceArt(ctx, col, it)}${it.data?.n ? `<span class="esp-n">${ctx.th('espace.col.num', { n: it.data.n })}</span>` : ''}</span>
    <span class="esp-piece-b"><b>${esc(it.title)}</b>${shown.map((f) => { const v = fieldValue(ctx, f, it.data?.[f.key]); return v ? `<small>${esc(v)}</small>` : ''; }).join('')}
    ${ratings.map((f) => rating(ctx, f, it.data[f.key])).join('')}${it.visibility !== col.visibility && col.mine ? `<small class="muted">${ctx.icon(it.visibility === 'private' ? 'lock' : 'users')}</small>` : ''}</span></button></li>`;
}

function renderDetail(ctx, id) {
  const { th, esc, icon } = ctx;
  const q = ctx.use(detailKey(ctx, id));
  const back = `<a class="btn ghost sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'collections' }))}">${icon('chevl')}<span>${th('espace.nav.collections')}</span></a>`;
  if (q.loading) return `${back}<div class="card">${skel(4)}</div>`;
  if (q.error) return `${back}<div class="card empty"><p>${esc(q.error.status === 404 ? ctx.t('espace.col.notFound') : q.error.message)}</p></div>`;
  const col = remember(q.data);
  if (col.type !== 'collection') return `${back}<div class="card empty"><p>${th('espace.col.notFound')}</p></div>`;
  const defs = fieldDefs(col);
  const main = mainField(defs);
  const all = (col.children || []).filter((x) => x.type === 'collection_item' && !x.deletedAt).map(remember);
  const own = col.mine && ctx.role !== 'guest';
  const selects = defs.filter((f) => f.type === 'select');
  const fk = ctx.ui.filterKey, fv = ctx.ui.filterVal;
  let items = all.filter((it) => matchItem(it, ctx.ui.q || ''));
  if (fk && fv) { const f = defs.find((x) => x.key === fk); items = items.filter((it) => matchOption(it.data?.[fk], f?.options || [], {}) === fv || it.data?.[fk] === fv); }
  items = sortItems(items, ctx.ui.sort || 'recent', defs);
  const sorts = [['recent', ctx.t('espace.col.sort.recent')], ['number', ctx.t('espace.col.sort.number')], ['title', ctx.t('espace.col.sort.title')], ...defs.filter((f) => f.type === 'rating' || f.type === 'number').map((f) => [f.key, fieldLabel(ctx, f)])];
  const head = `<header class="view-h esp-colhead" data-key="head"><div class="esp-colhead-t"><span class="esp-colicon lg" aria-hidden="true">${icon(colIcon(col))}</span><div><h1>${esc(col.title)}</h1><p><span class="pill brand esp-count" aria-live="polite">${th('espace.col.count', { n: all.length })}</span>${col.mine ? '' : ` · ${th('espace.vis.by', { name: col.ownerName || '?' })}`}</p></div></div>
    <div class="row">${own ? `<button type="button" class="esp-vis esp-vis-${esc(col.visibility)}" data-a="col-vis" aria-label="${th('espace.vis.change', { vis: ctx.t(col.visibility === 'gm' ? 'espace.vis.gm' : col.visibility === 'custom' ? 'espace.vis.custom' : 'vis.' + col.visibility) })}">${icon(col.visibility === 'private' ? 'lock' : col.visibility === 'group' ? 'users' : 'eye')}<span>${esc(ctx.t(col.visibility === 'gm' ? 'espace.vis.gm' : col.visibility === 'custom' ? 'espace.vis.custom' : 'vis.' + col.visibility))}</span></button>
      <button type="button" class="iconbtn bordered" data-a="col-fields" aria-label="${th('espace.col.fields')}" title="${th('espace.col.fields')}">${icon('sliders')}</button>
      <button type="button" class="iconbtn bordered" data-a="col-rename" aria-label="${th('espace.col.rename')}" title="${th('espace.col.rename')}">${icon('edit')}</button>
      <button type="button" class="iconbtn bordered" data-a="col-del" aria-label="${th('espace.col.delete')}" title="${th('espace.col.delete')}">${icon('trash')}</button>` : ''}</div></header>`;
  const add = own ? `<form class="esp-qadd card esp-coladd" data-form="col-add" data-key="add"><label class="sr" for="col-in">${esc(fieldLabel(ctx, main))}</label>
      <input id="col-in" name="title" type="text" maxlength="200" placeholder="${th('espace.col.addPh', { label: fieldLabel(ctx, main) })}" autocomplete="off" data-keep="1" enterkeyhint="done" autofocus>
      <button type="submit" class="btn primary">${icon('plus')}<span>${th('dash.add')}</span></button>
      <button type="button" class="btn ghost" data-a="col-add-full">${icon('sliders')}<span>${th('espace.col.addFull')}</span></button></form>` : '';
  const tools = all.length > 1 ? `<div class="row esp-coltools" data-key="tools"><label class="sr" for="col-q">${th('espace.col.search')}</label><input id="col-q" class="esp-search" type="search" data-bind="q" value="${esc(ctx.ui.q || '')}" placeholder="${th('espace.col.search')}" autocomplete="off">
      <label class="sr" for="col-sort">${th('espace.col.sortBy')}</label><select id="col-sort" data-a="col-sort" aria-label="${th('espace.col.sortBy')}">${sorts.map(([v, l]) => `<option value="${esc(v)}"${(ctx.ui.sort || 'recent') === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>
      ${selects.slice(0, 1).map((f) => `<label class="sr" for="col-f">${esc(fieldLabel(ctx, f))}</label><select id="col-f" data-a="col-filter" data-k="${esc(f.key)}" aria-label="${esc(fieldLabel(ctx, f))}"><option value="">${th('espace.col.allValues', { label: fieldLabel(ctx, f) })}</option>${(f.options || []).map((o) => `<option value="${esc(o)}"${fk === f.key && fv === o ? ' selected' : ''}>${esc(optLabel(ctx, f, o))}</option>`).join('')}</select>`).join('')}</div>` : '';
  const grid = items.length ? `<ul class="esp-pieces" data-key="pieces">${items.map((it) => itemCard(ctx, col, defs, it)).join('')}</ul>`
    : `<div class="card empty" data-key="noitems"><p>${pieceArt(ctx, col, { title: '', data: {} }, true)}</p><p>${th(all.length ? 'espace.col.noMatch' : col.data?.template === 'lefty' || colIcon(col) === 'boot' ? 'espace.col.emptyLefty' : 'espace.col.empty')}</p></div>`;
  return `${back}${head}${col.body ? `<div class="prose esp-coldesc">${ctx.md(col.body)}</div>` : ''}${add}${tools}${grid}`;
}

// ------------------------------------------------------------ feuilles
function itemFields(ctx, defs, data = {}) {
  return defs.map((f) => {
    const v = data[f.key];
    if (f.type === 'rating') return { id: 'f_' + f.key, label: fieldLabel(ctx, f), type: 'seg', value: String(Number(v) || 0), options: [['0', '—'], ...Array.from({ length: f.max || 5 }, (_, i) => [String(i + 1), String(i + 1)])], full: true };
    if (f.type === 'select') {
      const o = matchOption(v, f.options || [], {});
      const opts = [['', '—'], ...(f.options || []).map((x) => [x, optLabel(ctx, f, x)])];
      if (v && !o) opts.push([String(v), String(v)]);
      return { id: 'f_' + f.key, label: fieldLabel(ctx, f), type: 'select', value: o || v || '', options: opts };
    }
    if (f.type === 'longtext') return { id: 'f_' + f.key, label: fieldLabel(ctx, f), type: 'textarea', rows: 3, value: v ?? '', full: true };
    return { id: 'f_' + f.key, label: fieldLabel(ctx, f), type: f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text', value: v ?? '', required: !!f.main, autofocus: !!f.main, maxlength: f.type === 'text' ? 200 : undefined, full: !!f.main };
  });
}
function readItem(defs, v) {
  const data = {};
  for (const f of defs) {
    let x = v['f_' + f.key];
    if (f.type === 'rating') x = Number(x) || 0;
    if (f.type === 'number') x = x === '' ? '' : Number(x);
    if (x !== '' && x !== 0) data[f.key] = x;
  }
  return data;
}

async function newCollection(ctx, tplId) {
  const tpls = COLLECTION_TEMPLATES;
  const pick = tplId || await new Promise((res) => {
    const s = ctx.sheet({
      title: `${ctx.icon('plus')} ${ctx.th('espace.col.new')}`, wide: true,
      body: `<p class="muted">${ctx.th('espace.col.tplIntro')}</p><div class="tpls">${tpls.map((x) => `<button type="button" class="card tpl" data-tpl="${x.id}"><b>${ctx.icon(x.icon)}${ctx.th('espace.col.tpl.' + x.id)}</b><span>${ctx.th('espace.col.tpl.' + x.id + '.desc')}</span><span class="esp-tplfields">${x.fields.slice(0, 6).map((f) => ctx.esc(fieldLabel(ctx, f))).join(' · ')}</span></button>`).join('')}</div>`,
      onClose: (v) => res(typeof v === 'string' ? v : null),
    });
    s.el.addEventListener('click', (ev) => { const b = ev.target.closest('[data-tpl]'); if (b) s.close(b.dataset.tpl); });
  });
  if (!pick) return;
  const v = await ctx.form({ title: ctx.t('espace.col.name'), fields: [{ id: 'title', label: ctx.t('espace.col.name'), value: ctx.t('espace.col.tpl.' + pick), required: true, autofocus: true, maxlength: 120 }], ok: ctx.t('espace.col.create') });
  if (!v) return;
  const res = await createEntry(ctx, { type: 'collection', title: v.title, body: '', data: templateData(pick) }, { visibility: 'private', undoLabel: ctx.t('espace.col.undoCreate', { title: v.title }) });
  if (res?.id) { ctx.toast(ctx.t('espace.col.created', { title: res.title }), { type: 'ok' }); ctx.go(ctx.href({ cid: ctx.cid, view: 'collections', id: res.id })); }
}

async function itemSheet(ctx, col, it) {
  const defs = fieldDefs(col);
  const own = it.mine && ctx.role !== 'guest';
  if (!own) {
    ctx.sheet({
      title: ctx.esc(it.title), wide: true,
      body: `<div class="esp-piece-view">${pieceArt(ctx, col, it, true)}<dl class="esp-dl">${defs.map((f) => { const v = it.data?.[f.key]; if (v === undefined || v === '' || v === null) return ''; return `<div><dt>${ctx.esc(fieldLabel(ctx, f))}</dt><dd>${f.type === 'rating' ? rating(ctx, f, v) : ctx.esc(fieldValue(ctx, f, v))}</dd></div>`; }).join('')}</dl></div>${it.body ? `<div class="prose">${ctx.md(it.body)}</div>` : ''}<p class="small muted">${ctx.th('espace.vis.by', { name: it.ownerName || '?' })}</p>`,
    });
    return;
  }
  const v = await ctx.form({
    title: `${ctx.t('espace.col.num', { n: it.data?.n || '?' })} · ${it.title}`, wide: true,
    fields: [...itemFields(ctx, defs, it.data), { id: 'body', label: ctx.t('espace.col.notes'), type: 'textarea', rows: 3, value: it.body || '', full: true }],
    ok: ctx.t('ui.save'),
    intro: `<div class="row between esp-itemhead">${pieceArt(ctx, col, it, true)}<span class="row">${visChip(ctx, it)}<button type="button" class="btn ghost danger sm" data-a="col-item-del" data-id="${ctx.esc(it.id)}">${ctx.icon('trash')}<span>${ctx.th('espace.note.trash')}</span></button></span></div>`,
  });
  if (!v) return;
  const data = { ...(it.data || {}), ...readItem(defs, v) };
  for (const f of defs) if (readItem([f], v)[f.key] === undefined) delete data[f.key];
  data.n = it.data?.n;
  const main = mainField(defs);
  const res = await savePatch(ctx, it, { title: String(data[main.key] || it.title), body: v.body, data });
  if (res) ctx.toast(ctx.t('ui.saved'), { type: 'ok' });
}

async function fieldsEditor(ctx, col) {
  let defs = fieldDefs(col).map((f) => ({ ...f }));
  const row = (f, i) => `<li class="esp-fieldrow" data-i="${i}" data-key="fr-${i}"><label class="sr" for="fl-${i}">${ctx.th('espace.col.fieldLabel')}</label><input id="fl-${i}" name="label" value="${ctx.esc(fieldLabel(ctx, f))}" maxlength="40">
      <label class="sr" for="ft-${i}">${ctx.th('espace.col.fieldType')}</label><select id="ft-${i}" name="type">${FIELD_TYPES.map((x) => `<option value="${x}"${f.type === x ? ' selected' : ''}>${ctx.esc(ctx.t('espace.col.type.' + x))}</option>`).join('')}</select>
      <label class="check" title="${ctx.th('espace.col.main')}"><input type="radio" name="main" value="${i}"${f.main ? ' checked' : ''}><span class="sr">${ctx.th('espace.col.main')}</span>${ctx.icon('star')}</label>
      <button type="button" class="iconbtn sm" data-rm="${i}" aria-label="${ctx.th('espace.col.fieldRemove')}"${defs.length < 2 ? ' disabled' : ''}>${ctx.icon('trash')}</button></li>`;
  const body = () => `<p class="muted">${ctx.th('espace.col.fieldsIntro')}</p><ul class="esp-fields">${defs.map(row).join('')}</ul><button type="button" class="btn ghost sm" data-addf>${ctx.icon('plus')}<span>${ctx.th('espace.col.fieldAdd')}</span></button>`;
  const read = (s) => {
    const rows = Array.from(s.el.querySelectorAll('.esp-fieldrow'));
    const mainI = Number(s.el.querySelector('input[name="main"]:checked')?.value ?? 0);
    defs = rows.map((r, i) => {
      const f = defs[Number(r.dataset.i)] || {};
      const label = r.querySelector('[name="label"]').value.trim();
      const known = !f.label && label === fieldLabel(ctx, f);
      const type = r.querySelector('[name="type"]').value;
      return { ...f, key: f.key || fieldKey(label), ...(known ? {} : { label }), type, main: i === mainI, ...(type === 'select' && !f.options ? { options: [] } : {}) };
    }).filter((f) => f.label || f.key);
  };
  const v = await new Promise((res) => {
    const s = ctx.sheet({ title: `${ctx.icon('sliders')} ${ctx.th('espace.col.fields')}`, wide: true, body: body(), foot: `<button type="button" class="btn ghost" data-close>${ctx.th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${ctx.th('ui.save')}</button>`, onClose: (x) => res(Array.isArray(x) ? x : null) });
    s.el.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-addf]')) { read(s); defs.push({ key: '', label: ctx.t('espace.col.newField', { n: defs.length + 1 }), type: 'text' }); s.setBody(body()); s.el.querySelector('.esp-fieldrow:last-child input')?.select(); }
      const rm = ev.target.closest('[data-rm]');
      if (rm) { read(s); defs.splice(Number(rm.dataset.rm), 1); if (!defs.some((f) => f.main) && defs[0]) defs[0].main = true; s.setBody(body()); }
    });
    s.el.querySelector('[data-ok]').onclick = () => { read(s); s.close(defs); };
  });
  if (!v) return;
  const used = new Set();
  const schema = v.map((f) => { let k = f.key || fieldKey(f.label); while (used.has(k)) k += '_'; used.add(k); return { ...f, key: k }; });
  await savePatch(ctx, col, { data: { ...(col.data || {}), schema, fields: schema.map((f) => f.key) } });
  ctx.toast(ctx.t('espace.col.fieldsSaved'), { type: 'ok' });
}

/** Publie (ou dépublie) une collection et toutes ses pièces. */
async function collectionVisibility(ctx, col) {
  const v = await pickVisibility(ctx, col);
  if (!v) return;
  const res = await setVisibility(ctx, col, v.vis, v.acl);
  if (!res || res.queued || res.type !== 'collection') return;
  const items = (col.children || []).filter((x) => x.type === 'collection_item' && x.mine && x.visibility !== v.vis);
  for (const it of items) {
    await ctx.api.post(ctx.path(`/entries/${it.id}/visibility`), { visibility: v.vis, ...(v.vis === 'custom' ? { acl: v.acl } : {}) }, { label: 'note' });
  }
  if (items.length) ctx.toast(ctx.t('espace.col.cascade', { n: items.length }), { type: 'ok' });
  refreshEntries(ctx);
}

export default {
  id: 'collections', scope: 'campaign', title: 'espace.nav.collections', navTitle: 'espace.nav.collections', icon: 'boot', nav: false, order: 14, roles: ['gm', 'player'],
  render(ctx) { return ctx.route?.id ? renderDetail(ctx, ctx.route.id) : renderList(ctx); },
  onEnter(ctx) { ctx.ui.q = ''; ctx.ui.filterKey = null; ctx.ui.filterVal = null; },
  actions: {
    'col-new': (el, ctx) => newCollection(ctx, el.dataset.tpl),
    'col-sort': (el, ctx) => ctx.set({ sort: el.value }),
    'col-filter': (el, ctx) => ctx.set({ filterKey: el.dataset.k, filterVal: el.value || null }),
    'col-item': async (el, ctx) => { const col = await entryById(ctx, ctx.route.id); const it = await entryById(ctx, el.dataset.id); if (col && it) itemSheet(ctx, col, it); },
    'col-item-del': async (el, ctx) => {
      el.closest('dialog')?.querySelector('[data-close]')?.click();
      const id = el.dataset.id;
      await ctx.api.del(ctx.path(`/entries/${id}`), { label: 'note' });
      refreshEntries(ctx);
      const restore = async () => { await ctx.api.post(ctx.path(`/entries/${id}/restore`), {}, { queue: false }); refreshEntries(ctx); };
      ctx.pushUndo(ctx.t('espace.note.trashUndo'), restore);
      ctx.toast(ctx.t('espace.note.trashed'), { action: { label: ctx.t('undo.short'), run: restore } });
    },
    'col-add-full': async (el, ctx) => {
      const col = await entryById(ctx, ctx.route.id);
      const defs = fieldDefs(col);
      const input = document.getElementById('col-in');
      const main = mainField(defs);
      const v = await ctx.form({ title: ctx.t('espace.col.addFull'), wide: true, fields: [...itemFields(ctx, defs, { [main.key]: input?.value || '' }), { id: 'body', label: ctx.t('espace.col.notes'), type: 'textarea', rows: 3, full: true }], ok: ctx.t('dash.add') });
      if (!v) return;
      const res = await addCollectionItem(ctx, col, readItem(defs, v), { items: col.children || [], body: v.body });
      if (res && input) input.value = '';
    },
    'col-vis': async (el, ctx) => collectionVisibility(ctx, await entryById(ctx, ctx.route.id)),
    'col-fields': async (el, ctx) => fieldsEditor(ctx, await entryById(ctx, ctx.route.id)),
    'col-rename': async (el, ctx) => {
      const col = await entryById(ctx, ctx.route.id);
      const v = await ctx.form({ title: ctx.t('espace.col.rename'), fields: [{ id: 'title', label: ctx.t('espace.col.name'), value: col.title, required: true, autofocus: true, maxlength: 120 }, { id: 'body', label: ctx.t('espace.col.desc'), type: 'textarea', rows: 3, value: col.body || '' }] });
      if (v) await savePatch(ctx, col, { title: v.title, body: v.body });
    },
    'col-del': async (el, ctx) => {
      const col = await entryById(ctx, ctx.route.id);
      const pick = await choose(ctx, { title: ctx.t('espace.col.delete'), text: ctx.t('espace.col.deleteQ', { title: col.title }), options: [['ok', ctx.t('espace.col.delete'), 'danger']] });
      if (pick !== 'ok') return;
      await ctx.api.del(ctx.path(`/entries/${col.id}`), { label: 'note' });
      refreshEntries(ctx);
      ctx.toast(ctx.t('espace.col.deleted', { title: col.title }), { action: { label: ctx.t('undo.short'), run: async () => { await ctx.api.post(ctx.path(`/entries/${col.id}/restore`), {}, { queue: false }); refreshEntries(ctx); } } });
      ctx.go(ctx.href({ cid: ctx.cid, view: 'collections' }));
    },
  },
  forms: {
    'col-add': async (form, ctx, v) => {
      const title = String(v.title || '').trim();
      const input = form.querySelector('#col-in');
      if (!title) { input?.focus(); return; }
      const col = await entryById(ctx, ctx.route.id);
      const main = mainField(fieldDefs(col));
      input.value = '';
      const res = await addCollectionItem(ctx, col, { [main.key]: title }, { items: ctx.store.get(detailKey(ctx, col.id))?.children || col.children || [] });
      if (!res) input.value = title;
      input.focus();
    },
  },
};

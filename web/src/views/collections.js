/* Vue « Collections » (id collections) : registres personnels (entrée collection + pièces collection_item filles,
   champs définis par le joueur). v2 (chantier E, R7) : types de champ « fiche de la base commune », « personne »,
   note en demi-étoiles, quantité, montant, choix en segments ; synthèse en tête (nombre, somme, moyenne, meilleur) ;
   regroupement par champ (« par adresse » : moyenne, visites, dernière date) et fiche d'un groupe ; registres liés ;
   lien facultatif avec une réserve du personnage (une visite ajoute N, un don retire N : _registres-logic.js).
   Modèles : Registre des chaussures gauches, carnet des boulangeries (+ dons liés), dons, trophées, cicatrices, vide.
   Ajout d'une pièce en 5 secondes, tri, filtre, recherche ; une collection se publie au groupe d'un geste (avec ses pièces).
   #/c/<cid>/collections : la liste ; #/c/<cid>/collections/<id> : une collection. */
import {
  espNav, skel, visChip, remember, createEntry, savePatch, pickVisibility, setVisibility, refreshEntries, addCollectionItem, entryById, choose, act,
} from './_espace.js';
import {
  COLLECTION_TEMPLATES, FIELD_TYPES, OPTION_TYPES, fieldDefs, mainField, templateData, sortItems, matchItem, matchOption, fieldKey, normTitle, isNumeric,
} from './_espace-logic.js';
import {
  parseMoney, moneyText, stars, entryValue, resolveEntry, summaryConfig, summarize, groupItems, knownValues, uniqNames, stockLink, stockQty, stockAction, stockCandidates, optionOf,
  suggestStock,
} from './_registres-logic.js';
import { hash } from '../core/util.js';
import { has } from '../core/i18n.js';
import { store } from '../core/store.js';


const TPL_ICON = Object.fromEntries(COLLECTION_TEMPLATES.map((x) => [x.id, x.icon]));
const TPL = (id) => COLLECTION_TEMPLATES.find((x) => x.id === id) || null;
const colIcon = (col) => TPL_ICON[col?.data?.template] || col?.data?.icon || (Array.isArray(col?.data?.fields) && col.data.fields.includes('piece') ? 'boot' : 'star');
const listMine = (ctx) => ctx.path('/entries?type=collection&owner=me&limit=100');
const listAll = (ctx) => ctx.path('/entries?type=collection&limit=100');
const itemsMine = (ctx) => ctx.path('/entries?type=collection_item&owner=me&withChildren=1&limit=500');
const detailKey = (ctx, id) => ctx.path(`/entries/${id}`);
const tplOf = (col) => col?.data?.template || '';
/** Texte propre à un modèle (reg.<clé>.<modèle>), sinon le texte générique. */
const tk = (ctx, key, col, vars) => (has(`${key}.${tplOf(col)}`) ? ctx.t(`${key}.${tplOf(col)}`, vars) : ctx.t(key, vars));

/** « 3 pièces » (Registre de Lefty, anciennes collections), « 3 visites », « 3 entrées »… */
const countText = (ctx, col, n) => (!tplOf(col) || ['lefty', 'baguettes'].includes(tplOf(col)) ? ctx.t('espace.col.count', { n }) : tk(ctx, 'reg.group.count', col, { n }));
/** Libellé d'un champ : saisi par le joueur, sinon traduit (champs des modèles). */
export function fieldLabel(ctx, f) {
  if (f.label) return f.label;
  return has('espace.col.f.' + f.key) ? ctx.t('espace.col.f.' + f.key) : f.key;
}
const optLabel = (ctx, f, o) => (has(`espace.col.o.${f.key}.${o}`) ? ctx.t(`espace.col.o.${f.key}.${o}`) : o);
const fieldHint = (ctx, f) => (!f.label && has('espace.col.h.' + f.key) ? ctx.t('espace.col.h.' + f.key) : '');
/** Valeur lisible d'un champ d'une pièce (les notes s'affichent en étoiles, à part). */
function fieldValue(ctx, f, v) {
  if (v === undefined || v === null || v === '') return '';
  if (f.type === 'rating') return '';
  if (OPTION_TYPES.has(f.type)) { const o = matchOption(v, f.options || [], {}); return o ? optLabel(ctx, f, o) : String(v); }
  if (f.type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(String(v))) return ctx.fmtDate(v);
  if (f.type === 'number' || f.type === 'qty') return Number.isFinite(Number(v)) ? ctx.fmtNum(Number(v)) : String(v);
  if (f.type === 'money') return typeof v === 'number' ? moneyText(v, ctx.lang) : String(v);
  if (f.type === 'entry') return entryValue(v)?.title || '';
  return typeof v === 'object' ? String(v.title || '') : String(v);
}
const numText = (ctx, n) => ctx.fmtNum(Math.round(Number(n) * 10) / 10);
/** Étoiles (demi-étoiles comprises) ; aria-label « Note : 3,5 sur 5 ». */
function rating(ctx, f, n, label) {
  const max = f.max || 5;
  return `<span class="esp-rating" role="img" aria-label="${ctx.th('espace.col.ratingOf', { label: label || fieldLabel(ctx, f), n: numText(ctx, Number(n) || 0), max })}">${stars(n, max).map((c) => `<i class="${c}"></i>`).join('')}</span>`;
}

/** Dessin original d'une pièce (chaussure, botte, chaussette) teinté par le thème. */
function pieceArt(ctx, col, it, big = false) {
  const tpl = col?.data?.template || (colIcon(col) === 'boot' ? 'lefty' : '');
  const pct = 35 + (hash(it.title + (it.data?.n || '')) % 50);
  const fill = `color-mix(in srgb, var(--brand) ${pct}%, var(--surface2))`;
  if (tpl !== 'lefty') return `<span class="esp-art${big ? ' big' : ''}" aria-hidden="true" style="--art:${fill}">${ctx.icon(colIcon(col))}</span>`;
  const txt = normTitle(`${it.title} ${it.data?.kind || ''}`);
  const kind = /chaussette|sock|bas\b/.test(txt) ? 'sock' : /botte|boot/.test(txt) ? 'boot' : /sandale|sandal/.test(txt) ? 'sandal' : 'shoe';
  const PATH = {
    shoe: 'M104 46 L66 43 Q58 30 44 33 L24 44 Q10 50 10 61 L10 69 L108 69 L108 53 Q108 47 104 46 Z',
    boot: 'M100 8 L70 8 L70 44 L36 51 Q12 56 12 66 L12 72 L106 72 L106 14 Q106 8 100 8 Z',
    sock: 'M96 6 L68 6 L68 42 L36 47 Q14 51 14 63 Q14 75 30 75 L80 73 Q98 71 98 53 L98 8 Z',
    sandal: 'M108 64 L12 64 Q6 64 8 70 L10 72 L108 72 Z',
  };
  const extra = kind === 'sandal' ? `<path d="M30 64 Q44 42 62 50 M66 64 Q76 44 96 48" fill="none" stroke="${fill}" stroke-width="6" stroke-linecap="round"/>`
    : kind === 'sock' ? '<path d="M68 14 H98 M68 21 H98" class="seam"/>' : kind === 'boot' ? '<path d="M70 20 H106 M70 30 H106" class="seam"/>' : '<path d="M46 39 L60 45 M52 35 L64 42" class="seam"/>';
  return `<svg class="esp-boot${big ? ' big' : ''}" viewBox="0 0 120 84" aria-hidden="true" focusable="false"><path d="${PATH[kind]}" style="fill:${kind === 'sandal' ? 'none' : fill}"/>${kind === 'sock' || kind === 'sandal' ? '' : '<rect x="8" y="69" width="102" height="6" rx="3" class="sole"/>'}${extra}</svg>`;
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
      <span class="esp-colicon" aria-hidden="true">${icon(colIcon(c))}</span><span class="grow"><b>${esc(c.title)}</b><small>${own ? esc(countText(ctx, c, n.get(c.id) || 0)) : th('espace.vis.by', { name: c.ownerName || '?' })}</small></span></a>
      ${own ? `<span class="esp-colvis">${visChip(ctx, c)}</span>` : ''}</li>`;
  const list = mine.loading ? `<div class="card">${skel(3)}</div>` : mine.error ? `<p class="bad">${esc(mine.error.message)}</p>`
    : cols.length ? `<ul class="esp-cols">${cols.map((c) => card(c, true)).join('')}</ul>`
    // J-12 : état vide neutre (le Registre des chaussures gauches est l'un des modèles proposés, pas le seul)
    : `<div class="card empty" data-key="empty"><p>${icon('star')}</p><p>${th('espace.col.none')}</p>${ctx.role === 'guest' ? '' : `<button type="button" class="btn primary" data-a="col-new">${icon('plus')}<span>${th('espace.col.new')}</span></button>`}</div>`;
  return `<header class="view-h" data-key="head"><div><h1>${th('espace.nav.collections')}</h1><p>${th('reg.intro')}</p></div>
      ${ctx.role === 'guest' ? '' : `<button type="button" class="btn primary" data-a="col-new">${icon('plus')}<span>${th('espace.col.new')}</span></button>`}</header>
    ${espNav(ctx, 'collections')}
    <section aria-labelledby="cm-h" data-key="mine"><h2 id="cm-h" class="esp-h2">${th('espace.col.mine')}</h2>${list}</section>
    ${others.length ? `<section aria-labelledby="co-h" data-key="others"><h2 id="co-h" class="esp-h2">${th('espace.col.table')}</h2><ul class="esp-cols">${others.map((c) => card(c, false)).join('')}</ul></section>` : ''}`;
}

// ------------------------------------------------------------ une collection
function itemCard(ctx, col, defs, it) {
  const { esc } = ctx;
  const main = mainField(defs);
  const filled = (f) => { const v = it.data?.[f.key]; return v !== undefined && v !== null && v !== ''; };
  const shown = defs.filter((f) => f.key !== main.key && f.type !== 'longtext' && f.type !== 'rating' && filled(f)).slice(0, 3);
  const ratings = defs.filter((f) => f.type === 'rating' && it.data?.[f.key]).slice(0, 2);
  return `<li data-key="it-${esc(it.id)}"><button type="button" class="esp-piece" data-a="col-item" data-id="${esc(it.id)}">
    <span class="esp-piece-art">${pieceArt(ctx, col, it)}${it.data?.n ? `<span class="esp-n">${ctx.th('espace.col.num', { n: it.data.n })}</span>` : ''}</span>
    <span class="esp-piece-b"><b>${esc(it.title)}</b>${shown.map((f) => { const v = fieldValue(ctx, f, it.data?.[f.key]); return v ? `<small>${esc(v)}</small>` : ''; }).join('')}
    ${ratings.map((f) => rating(ctx, f, it.data[f.key])).join('')}${it.visibility !== col.visibility && col.mine ? `<small class="muted">${ctx.icon(it.visibility === 'private' ? 'lock' : 'users')}</small>` : ''}</span></button></li>`;
}

/** Synthèse en tête : tuiles (nombre, groupes, somme, moyenne, meilleur). */
function summaryHtml(ctx, col, defs, items, cfg) {
  const { esc } = ctx;
  if (!items.length) return '';
  const s = summarize(items, defs, cfg);
  const f = (k) => defs.find((x) => x.key === k);
  const tile = (key, big, cap) => `<li class="reg-tile" data-key="tile-${key}"><b class="num">${big}</b><span>${esc(cap)}</span></li>`;
  const tiles = [tile('count', ctx.fmtNum(s.count), tk(ctx, 'reg.tile.count', col))];
  if (s.groups !== null && cfg.groupBy) tiles.push(tile('groups', ctx.fmtNum(s.groups), has(`reg.tile.groups.${tplOf(col)}`) ? ctx.t(`reg.tile.groups.${tplOf(col)}`) : ctx.t('reg.tile.groups', { label: fieldLabel(ctx, f(cfg.groupBy)) })));
  if (s.sum) tiles.push(tile('sum', esc(f(s.sum.key)?.type === 'money' ? moneyText(s.sum.value, ctx.lang) : ctx.fmtNum(s.sum.value)), has(`reg.tile.sum.${tplOf(col)}`) ? ctx.t(`reg.tile.sum.${tplOf(col)}`) : fieldLabel(ctx, f(s.sum.key))));
  if (s.avg) {
    const fa = f(s.avg.key);
    tiles.push(`<li class="reg-tile" data-key="tile-avg"><b class="num">${fa?.type === 'rating' ? rating(ctx, fa, s.avg.value, ctx.t('reg.tile.avgOf', { label: fieldLabel(ctx, fa) })) : ''}<span>${numText(ctx, s.avg.value)}</span></b><span>${ctx.th('reg.tile.avgOf', { label: fieldLabel(ctx, fa) })}</span></li>`);
  }
  if (s.best) tiles.push(`<li class="reg-tile reg-best" data-key="tile-best"><b>${esc(s.best.title)}</b><span>${esc(has(`reg.tile.best.${tplOf(col)}`) ? ctx.t(`reg.tile.best.${tplOf(col)}`) : ctx.t('reg.tile.best', { label: fieldLabel(ctx, f(cfg.best)) }))}</span></li>`);
  return `<ul class="reg-tiles" aria-label="${ctx.th('reg.summary')}" data-key="summary">${tiles.join('')}</ul>`;
}

/** Une carte de groupe (« par adresse »). */
function groupCard(ctx, col, defs, cfg, g) {
  const { esc, th } = ctx;
  const f = (k) => defs.find((x) => x.key === k);
  const ev = entryValue(g.value);
  const bits = [`<small>${esc(tk(ctx, 'reg.group.count', col, { n: g.count }))}</small>`];
  if (g.sum !== null && cfg.sum) bits.push(`<small>${esc(f(cfg.sum)?.type === 'money' ? moneyText(g.sum, ctx.lang) : ctx.fmtNum(g.sum))} · ${esc(fieldLabel(ctx, f(cfg.sum)))}</small>`);
  if (g.last) bits.push(`<small>${th('reg.group.last', { date: ctx.fmtDate(g.last) })}</small>`);
  return `<li data-key="g-${esc(g.key)}"><button type="button" class="esp-piece reg-group" data-a="col-group" data-g="${esc(g.key)}">
    <span class="esp-piece-art"><span class="esp-art" aria-hidden="true">${ctx.icon(ev?.id ? 'link' : colIcon(col))}</span></span>
    <span class="esp-piece-b"><b>${esc(g.label)}</b>${bits.join('')}${g.avg !== null && cfg.avg && f(cfg.avg)?.type === 'rating' ? rating(ctx, f(cfg.avg), g.avg) : ''}</span></button></li>`;
}

/** Registres liés (dans les deux sens) et réserve liée. */
function linksHtml(ctx, col, defs) {
  const { esc, th, icon } = ctx;
  const all = [...(store.get(listAll(ctx))?.items || []), ...(store.get(listMine(ctx))?.items || [])];
  const ids = new Set(Array.isArray(col.data?.related) ? col.data.related : []);
  for (const c of all) if (Array.isArray(c.data?.related) && c.data.related.includes(col.id)) ids.add(c.id);
  ids.delete(col.id);
  const rel = [...ids].map((id) => all.find((c) => c.id === id)).filter(Boolean);
  const link = stockLink(col, defs);
  const chars = store.get(ctx.path('/characters'))?.items || [];
  const ch = link ? chars.find((c) => c.id === link.characterId) : null;
  const r = ch?.sheet?.resources?.[link?.resource];
  const parts = [];
  if (rel.length) parts.push(`<span class="small muted">${th('reg.related')}</span>${rel.map((c) => `<a class="chip" href="${esc(ctx.href({ cid: ctx.cid, view: 'collections', id: c.id }))}">${icon(colIcon(c))}<span>${esc(c.title)}</span></a>`).join('')}`);
  if (link && ch && r) {
    const left = r.kind === 'stock' ? Number(r.value) || 0 : Math.max(0, (Number(r.max) || 0) - (Number(r.used) || 0)); // une réserve peut dépasser son plafond (8/6)
    parts.push(`<span class="pill line reg-stockpill">${icon('bag')}<span>${th(link.sign > 0 ? 'reg.stock.pillAdd' : 'reg.stock.pillRemove', { res: r.name || r.nameEn || link.resource, name: ch.name, n: left, max: r.max })}</span></span>`);
  }
  return parts.length ? `<div class="row reg-links" data-key="links">${parts.join('')}</div>` : '';
}

function renderDetail(ctx, id) {
  const { th, esc, icon } = ctx;
  const q = ctx.use(detailKey(ctx, id));
  ctx.use(listMine(ctx)); ctx.use(listAll(ctx));
  const back = `<a class="btn ghost sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'collections' }))}">${icon('chevl')}<span>${th('espace.nav.collections')}</span></a>`;
  if (q.loading) return `${back}<div class="card">${skel(4)}</div>`;
  if (q.error) return `${back}<div class="card empty"><p>${esc(q.error.status === 404 ? ctx.t('espace.col.notFound') : q.error.message)}</p></div>`;
  const col = remember(q.data);
  if (col.type !== 'collection') return `${back}<div class="card empty"><p>${th('espace.col.notFound')}</p></div>`;
  const defs = fieldDefs(col);
  if (stockLink(col, defs)) ctx.use(ctx.path('/characters'));
  const main = mainField(defs);
  const cfg = summaryConfig(col, defs);
  const all = (col.children || []).filter((x) => x.type === 'collection_item' && !x.deletedAt).map(remember);
  const own = col.mine && ctx.role !== 'guest';
  const filterable = defs.filter((f) => OPTION_TYPES.has(f.type));
  const fk = ctx.ui.filterKey, fv = ctx.ui.filterVal;
  let items = all.filter((it) => matchItem(it, ctx.ui.q || ''));
  if (fk && fv) { const f = defs.find((x) => x.key === fk); items = items.filter((it) => optionOf(f, it.data?.[fk]) === fv); }
  items = sortItems(items, ctx.ui.sort || 'recent', defs);
  const grouped = !!cfg.groupBy && ctx.ui.regView === 'groups';
  const sorts = [['recent', ctx.t('espace.col.sort.recent')], ['number', ctx.t('espace.col.sort.number')], ['title', ctx.t('espace.col.sort.title')], ...defs.filter((f) => isNumeric(f) || f.type === 'date').map((f) => [f.key, fieldLabel(ctx, f)])];
  const head = `<header class="view-h esp-colhead" data-key="head"><div class="esp-colhead-t"><span class="esp-colicon lg" aria-hidden="true">${icon(colIcon(col))}</span><div><h1>${esc(col.title)}</h1><p><span class="pill brand esp-count" aria-live="polite">${esc(countText(ctx, col, all.length))}</span>${col.mine ? '' : ` · ${th('espace.vis.by', { name: col.ownerName || '?' })}`}</p></div></div>
    <div class="row">${own ? `<button type="button" class="esp-vis esp-vis-${esc(col.visibility)}" data-a="col-vis" aria-label="${th('espace.vis.change', { vis: ctx.t(col.visibility === 'gm' ? 'espace.vis.gm' : col.visibility === 'custom' ? 'espace.vis.custom' : 'vis.' + col.visibility) })}">${icon(col.visibility === 'private' ? 'lock' : col.visibility === 'group' ? 'users' : 'eye')}<span>${esc(ctx.t(col.visibility === 'gm' ? 'espace.vis.gm' : col.visibility === 'custom' ? 'espace.vis.custom' : 'vis.' + col.visibility))}</span></button>
      <button type="button" class="iconbtn bordered" data-a="col-fields" aria-label="${th('espace.col.fields')}" title="${th('espace.col.fields')}">${icon('sliders')}</button>
      <button type="button" class="iconbtn bordered" data-a="col-settings" aria-label="${th('reg.settings')}" title="${th('reg.settings')}">${icon('gear')}</button>
      <button type="button" class="iconbtn bordered" data-a="col-rename" aria-label="${th('espace.col.rename')}" title="${th('espace.col.rename')}">${icon('edit')}</button>
      <button type="button" class="iconbtn bordered" data-a="col-del" aria-label="${th('espace.col.delete')}" title="${th('espace.col.delete')}">${icon('trash')}</button>` : ''}</div></header>`;
  const add = own ? `<form class="esp-qadd card esp-coladd" data-form="col-add" data-key="add"><label class="sr" for="col-in">${esc(fieldLabel(ctx, main))}</label>
      <input id="col-in" name="title" type="text" maxlength="200" placeholder="${th('espace.col.addPh', { label: fieldLabel(ctx, main) })}" autocomplete="off" data-keep="1" enterkeyhint="done" autofocus>
      <button type="submit" class="btn primary">${icon('plus')}<span>${th('dash.add')}</span></button>
      <button type="button" class="btn ghost" data-a="col-add-full">${icon('sliders')}<span>${th('espace.col.addFull')}</span></button></form>` : '';
  const viewSeg = cfg.groupBy && all.length ? `<div class="seg reg-viewseg" role="radiogroup" aria-label="${th('reg.view')}" data-key="viewseg">${[['items', ctx.t('reg.view.items')], ['groups', tk(ctx, 'reg.view.groups', col, { label: fieldLabel(ctx, defs.find((f) => f.key === cfg.groupBy)) })]].map(([v, l]) => `<label><input type="radio" name="regview" value="${v}" data-a="reg-view"${(grouped ? 'groups' : 'items') === v ? ' checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>` : '';
  const searchLabel = esc(!tplOf(col) || ['lefty', 'baguettes'].includes(tplOf(col)) ? ctx.t('espace.col.search') : ctx.t('reg.search'));
  const tools = all.length > 1 ? `<div class="row esp-coltools" data-key="tools"><label class="sr" for="col-q">${searchLabel}</label><input id="col-q" class="esp-search" type="search" data-bind="q" value="${esc(ctx.ui.q || '')}" placeholder="${searchLabel}" autocomplete="off">
      ${grouped ? '' : `<label class="sr" for="col-sort">${th('espace.col.sortBy')}</label><select id="col-sort" data-a="col-sort" aria-label="${th('espace.col.sortBy')}">${sorts.map(([v, l]) => `<option value="${esc(v)}"${(ctx.ui.sort || 'recent') === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`}
      ${filterable.slice(0, 2).map((f, i) => `<label class="sr" for="col-f${i ? i : ''}">${esc(fieldLabel(ctx, f))}</label><select id="col-f${i ? i : ''}" data-a="col-filter" data-k="${esc(f.key)}" aria-label="${esc(fieldLabel(ctx, f))}"><option value="">${th('espace.col.allValues', { label: fieldLabel(ctx, f) })}</option>${(f.options || []).map((o) => `<option value="${esc(o)}"${fk === f.key && fv === o ? ' selected' : ''}>${esc(optLabel(ctx, f, o))}</option>`).join('')}</select>`).join('')}</div>` : '';
  let grid;
  if (grouped) {
    const groups = groupItems(items, defs, cfg);
    grid = groups.length ? `<ul class="esp-pieces reg-groups" data-key="groups">${groups.map((g) => groupCard(ctx, col, defs, cfg, g)).join('')}</ul>` : `<div class="card empty" data-key="nogroups"><p>${th('espace.col.noMatch')}</p></div>`;
  } else {
    grid = items.length ? `<ul class="esp-pieces" data-key="pieces">${items.map((it) => itemCard(ctx, col, defs, it)).join('')}</ul>`
      : `<div class="card empty" data-key="noitems"><p>${pieceArt(ctx, col, { title: '', data: {} }, true)}</p><p>${all.length ? th('espace.col.noMatch') : col.data?.template === 'lefty' || colIcon(col) === 'boot' ? th('espace.col.emptyLefty') : !tplOf(col) || tplOf(col) === 'baguettes' ? th('espace.col.empty') : ctx.esc(tk(ctx, 'q1.col.empty', col))}</p></div>`;
  }
  return `${back}${head}${col.body ? `<div class="prose esp-coldesc">${ctx.md(col.body)}</div>` : ''}${linksHtml(ctx, col, defs)}${summaryHtml(ctx, col, defs, all, cfg)}${add}${viewSeg}${tools}${grid}`;
}

// ------------------------------------------------------------ feuilles
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Suggestions pour les champs « fiche », « personne » et le champ de regroupement : chargées avant d'ouvrir un formulaire. */
async function loadSuggestions(ctx, col, defs) {
  const out = { entries: [], people: [], known: {} };
  const needEntries = defs.some((f) => f.type === 'entry' || f.type === 'person');
  if (needEntries) {
    try { out.entries = (await ctx.api.get(ctx.path('/entries?type=place,npc,creature,faction&limit=200'))).items || []; } catch (e) { out.entries = []; }
  }
  const relIds = Array.isArray(col.data?.related) ? col.data.related : [];
  const lists = [(col.children || []).filter((x) => x.type === 'collection_item')];
  for (const id of relIds.slice(0, 4)) { const r = store.get(detailKey(ctx, id)); if (r?.children) lists.push(r.children); }
  for (const f of defs) if (['person', 'text', 'entry'].includes(f.type)) out.known[f.key] = knownValues(lists, f.key);
  if (defs.some((f) => f.type === 'person')) {
    let chars = store.get(ctx.path('/characters'))?.items;
    if (!chars) { try { chars = (await ctx.api.get(ctx.path('/characters'))).items || []; } catch (e) { chars = []; } }
    out.people = uniqNames((chars || []).map((c) => c.name), out.entries.filter((e) => e.type === 'npc').map((e) => e.title), (ctx.campaign?.members || []).map((m) => m.displayName || m.username));
  }
  return out;
}

function itemFields(ctx, defs, data = {}, { sugg, isNew = false, cfg } = {}) {
  return defs.map((f) => {
    const v = data[f.key];
    const label = fieldLabel(ctx, f);
    const hint = fieldHint(ctx, f) || undefined;
    if (f.type === 'rating') {
      if (f.half) return { id: 'f_' + f.key, label, type: 'range', min: 0, max: f.max || 5, step: 0.5, value: String(Number(v) || 0), full: true, hint, reg: 'stars' };
      return { id: 'f_' + f.key, label, type: 'seg', value: String(Number(v) || 0), options: [['0', '—'], ...Array.from({ length: f.max || 5 }, (_, i) => [String(i + 1), String(i + 1)])], full: true, hint };
    }
    if (f.type === 'choice') {
      const o = matchOption(v, f.options || [], {});
      const opts = [['', '—'], ...(f.options || []).map((x) => [x, optLabel(ctx, f, x)])];
      if (v && !o) opts.push([String(v), String(v)]);
      return { id: 'f_' + f.key, label, type: 'seg', value: o || v || '', options: opts, full: true, hint };
    }
    if (f.type === 'select') {
      const o = matchOption(v, f.options || [], {});
      const opts = [['', '—'], ...(f.options || []).map((x) => [x, optLabel(ctx, f, x)])];
      if (v && !o) opts.push([String(v), String(v)]);
      return { id: 'f_' + f.key, label, type: 'select', value: o || v || '', options: opts, hint };
    }
    if (f.type === 'longtext') return { id: 'f_' + f.key, label, type: 'textarea', rows: 3, value: v ?? '', full: true, hint };
    if (f.type === 'number') return { id: 'f_' + f.key, label, type: 'number', value: v ?? '', hint };
    if (f.type === 'qty') return { id: 'f_' + f.key, label, type: 'number', min: 0, step: 1, value: v ?? '', hint };
    if (f.type === 'money') return { id: 'f_' + f.key, label, value: typeof v === 'number' ? moneyText(v, ctx.lang) : (v ?? ''), placeholder: ctx.t('reg.money.ph'), hint: hint || ctx.t('reg.money.hint'), maxlength: 40 };
    if (f.type === 'date') return { id: 'f_' + f.key, label, type: 'date', value: v ?? (isNew ? today() : ''), hint };
    const list = f.type === 'entry' ? uniqNames((sugg?.entries || []).filter((e) => !f.kinds?.length || f.kinds.includes(e.type)).map((e) => e.title), sugg?.known?.[f.key])
      : f.type === 'person' ? uniqNames(sugg?.known?.[f.key], sugg?.people)
      : (f.main || f.key === cfg?.groupBy) ? sugg?.known?.[f.key] || [] : [];
    return { id: 'f_' + f.key, label, type: 'text', value: f.type === 'entry' ? entryValue(v)?.title || '' : (typeof v === 'object' && v ? v.title || '' : v ?? ''), required: !!f.main, autofocus: !!f.main, maxlength: 200, full: !!f.main, hint: hint || (f.type === 'entry' ? ctx.t('reg.entry.hint') : undefined), list };
  });
}
/** Après ouverture d'un formulaire : listes de suggestions (datalist) et aperçu en étoiles des notes en demi-étoiles. */
function mountFields(ctx, s, fields) {
  for (const f of fields) {
    const el = s.el.querySelector(`#f-${CSS.escape(f.id)}`);
    if (!el) continue;
    if (f.list?.length) {
      const dl = document.createElement('datalist');
      dl.id = `dl-${f.id}`;
      dl.innerHTML = f.list.slice(0, 80).map((x) => `<option value="${ctx.esc(x)}"></option>`).join('');
      el.after(dl);
      el.setAttribute('list', dl.id);
    }
    if (f.reg === 'stars') {
      const out = document.createElement('output');
      out.className = 'reg-starsout';
      out.setAttribute('for', el.id);
      const draw = () => { const n = Number(el.value) || 0; out.innerHTML = `<span class="esp-rating" aria-hidden="true">${stars(n, Number(f.max) || 5).map((c) => `<i class="${c}"></i>`).join('')}</span><b>${n ? ctx.esc(numText(ctx, n)) : '—'}</b>`; el.setAttribute('aria-valuetext', n ? ctx.t('espace.col.ratingOf', { label: f.label, n: numText(ctx, n), max: f.max || 5 }) : '—'); };
      el.addEventListener('input', draw);
      el.classList.add('reg-range');
      el.before(out);
      draw();
    }
  }
}
function readItem(defs, v, sugg) {
  const data = {};
  for (const f of defs) {
    let x = v['f_' + f.key];
    if (x === undefined) continue;
    if (f.type === 'rating') x = Math.max(0, Math.min(f.max || 5, Number(x) || 0));
    else if (f.type === 'number') x = x === '' ? '' : Number(x);
    else if (f.type === 'qty') x = x === '' ? '' : Math.max(0, Math.round(Number(x) || 0));
    else if (f.type === 'money') { const t = String(x).trim(); x = t ? (parseMoney(t) ?? t) : ''; }
    else if (f.type === 'entry') x = resolveEntry(x, sugg?.entries || [], f.kinds);
    if (x !== '' && x !== 0 && x !== null && !(typeof x === 'number' && Number.isNaN(x))) data[f.key] = x;
  }
  return data;
}
/** Contrôle des montants : un texte illisible est refusé avec un exemple. */
const validateMoney = (ctx, defs) => (v) => {
  for (const f of defs) if (f.type === 'money' && String(v['f_' + f.key] || '').trim() && parseMoney(v['f_' + f.key]) === null) return ctx.t('reg.money.bad', { label: fieldLabel(ctx, f) });
  return '';
};

async function newCollection(ctx, tplId) {
  const tpls = COLLECTION_TEMPLATES.filter((x) => !x.legacy);
  const pick = tplId || await new Promise((res) => {
    const s = ctx.sheet({
      title: `${ctx.icon('plus')} ${ctx.th('espace.col.new')}`, wide: true,
      body: `<p class="muted">${ctx.th('espace.col.tplIntro')}</p><div class="tpls">${tpls.map((x) => `<button type="button" class="card tpl" data-tpl="${x.id}"><b>${ctx.icon(x.icon)}${ctx.th('espace.col.tpl.' + x.id)}</b><span>${ctx.th('espace.col.tpl.' + x.id + '.desc')}</span><span class="esp-tplfields">${x.fields.slice(0, 6).map((f) => ctx.esc(fieldLabel(ctx, f))).join(' · ')}</span></button>`).join('')}</div>`,
      onClose: (v) => res(typeof v === 'string' ? v : null),
    });
    s.el.addEventListener('click', (ev) => { const b = ev.target.closest('[data-tpl]'); if (b) s.close(b.dataset.tpl); });
  });
  if (!pick) return;
  const tpl = TPL(pick);
  const comp = tpl?.companion ? TPL(tpl.companion) : null;
  const fields = [{ id: 'title', label: ctx.t('espace.col.name'), value: ctx.t('espace.col.tpl.' + pick), required: true, autofocus: true, maxlength: 120 }];
  if (comp) fields.push({ id: 'companion', label: ctx.t('reg.companion.ask', { title: ctx.t(`reg.companion.${pick}`) }), type: 'checkbox', value: true, hint: ctx.t('reg.companion.hint') });
  // J-10 : un modèle qui se relie à une réserve (boulangeries, dons) propose tout de suite les réserves de mes fiches,
  // la réserve « Pain » présélectionnée si elle existe ; « Aucune » reste possible
  let stockPairs = [];
  if (tpl?.stock) {
    let chars = store.get(ctx.path('/characters'))?.items;
    if (!chars) { try { chars = (await ctx.api.get(ctx.path('/characters'))).items || []; } catch (e) { chars = []; } }
    const mineC = (chars || []).filter((c) => c.mine && c.sheet && c.status !== 'dead');
    stockPairs = stockOptions(mineC);
    if (stockPairs.length) {
      const sug = suggestStock(tpl, mineC, ctx.character?.id);
      fields.push({ id: 'stock', label: ctx.t('reg.set.stock'), type: 'select', value: sug ? `${sug.characterId}|${sug.resource}` : '', options: [['', ctx.t('reg.noneF')], ...stockPairs], full: true, hint: ctx.t('q1.reg.stockAtCreate') });
    }
  }
  const v = await ctx.form({ title: ctx.t('espace.col.name'), fields, ok: ctx.t('espace.col.create') });
  if (!v) return;
  const linkFor = (t) => { if (!v.stock || !t?.stock) return {}; const [characterId, resource] = v.stock.split('|'); return { stock: { characterId, resource, field: t.stock.field, sign: t.stock.sign } }; };
  const res = await createEntry(ctx, { type: 'collection', title: v.title, body: '', data: { ...templateData(pick), ...linkFor(tpl) } }, { visibility: 'private', undoLabel: ctx.t('espace.col.undoCreate', { title: v.title }) });
  if (!res?.id) return;
  if (comp && v.companion) {
    const title2 = ctx.t(`reg.companion.${pick}`);
    const res2 = await createEntry(ctx, { type: 'collection', title: title2, body: '', data: { ...templateData(comp.id), ...linkFor(comp), related: [res.id] } }, { visibility: 'private', undo: false });
    if (res2?.id) await savePatch(ctx, res, { data: { ...(res.data || {}), related: [res2.id] } });
  }
  ctx.toast(ctx.t('espace.col.created', { title: res.title }), { type: 'ok' });
  ctx.go(ctx.href({ cid: ctx.cid, view: 'collections', id: res.id }));
}

/** J-10 : entrée qui ne va pas dans la réserve (modèle : stockSkip, ex. boulangeries « Obtenu = Repas sur place »). */
const stockSkipped = (col, data) => Object.entries(TPL(tplOf(col))?.stockSkip || {}).some(([k, v]) => data?.[k] === v);
/** Dans le formulaire d'ajout : la case « Ajouter à la réserve » se décoche quand l'entrée ne va pas dans la réserve
    (repas sur place) et se recoche sinon ; le joueur peut toujours la changer à la main ensuite. */
function mountStockSkip(col, s) {
  const skip = TPL(tplOf(col))?.stockSkip;
  const box = s.el.querySelector('input[name="f__stock"]');
  if (!skip || !box) return;
  s.el.addEventListener('change', (e) => {
    const key = String(e.target?.name || '').replace(/^f_/, '');
    if (!(key in skip)) return;
    const data = {};
    for (const k of Object.keys(skip)) data[k] = s.el.querySelector(`[name="f_${CSS.escape(k)}"]:checked, select[name="f_${CSS.escape(k)}"]`)?.value;
    box.checked = !stockSkipped(col, data);
  });
}
/** Report d'une nouvelle pièce sur la réserve liée (act : moteur, serveur, toast, « Annuler »). */
async function applyStock(ctx, col, defs, data) {
  const link = stockLink(col, defs);
  const n = stockQty(link, data);
  if (!link || !n) return;
  let chars = store.get(ctx.path('/characters'))?.items;
  if (!chars) { try { chars = (await ctx.api.get(ctx.path('/characters'))).items || []; } catch (e) { chars = []; } }
  const c = chars.find((x) => x.id === link.characterId);
  const a = stockAction(link, link.sign * n);
  if (!c || !a) { ctx.toast(ctx.t('reg.stock.missing'), { type: 'warn' }); return; }
  await act(ctx, c, a.action, a.args);
}
function stockField(ctx, col, defs) {
  const link = stockLink(col, defs);
  if (!link) return null;
  const c = (store.get(ctx.path('/characters'))?.items || []).find((x) => x.id === link.characterId);
  const r = c?.sheet?.resources?.[link.resource];
  if (!c || !r) return null;
  return { id: 'f__stock', label: ctx.t(link.sign > 0 ? 'reg.stock.add' : 'reg.stock.remove', { label: fieldLabel(ctx, defs.find((f) => f.key === link.field)), res: r.name || r.nameEn || link.resource, name: c.name }), type: 'checkbox', value: true, full: true };
}

async function itemSheet(ctx, col, it) {
  const defs = fieldDefs(col);
  const own = it.mine && ctx.role !== 'guest';
  if (!own) {
    ctx.sheet({
      title: ctx.esc(it.title), wide: true,
      body: `<div class="esp-piece-view">${pieceArt(ctx, col, it, true)}<dl class="esp-dl">${defs.map((f) => { const v = it.data?.[f.key]; if (v === undefined || v === '' || v === null) return ''; const ev = f.type === 'entry' ? entryValue(v) : null; return `<div><dt>${ctx.esc(fieldLabel(ctx, f))}</dt><dd>${f.type === 'rating' ? rating(ctx, f, v) : ev?.id ? `<a href="${ctx.esc(ctx.href({ cid: ctx.cid, view: 'wiki', id: ev.id }))}">${ctx.esc(ev.title)}</a>` : ctx.esc(fieldValue(ctx, f, v))}</dd></div>`; }).join('')}</dl></div>${it.body ? `<div class="prose">${ctx.md(it.body)}</div>` : ''}<p class="small muted">${ctx.th('espace.vis.by', { name: it.ownerName || '?' })}</p>`,
    });
    return;
  }
  const sugg = await loadSuggestions(ctx, col, defs);
  const fields = [...itemFields(ctx, defs, it.data, { sugg, cfg: summaryConfig(col, defs) }), { id: 'body', label: ctx.t('espace.col.notes'), type: 'textarea', rows: 3, value: it.body || '', full: true }];
  const links = defs.filter((f) => f.type === 'entry' && entryValue(it.data?.[f.key])?.id).map((f) => { const ev = entryValue(it.data[f.key]); return `<a class="chip" href="${ctx.esc(ctx.href({ cid: ctx.cid, view: 'wiki', id: ev.id }))}">${ctx.icon('link')}<span>${ctx.esc(ev.title)}</span></a>`; }).join('');
  const v = await ctx.form({
    title: `${ctx.t('espace.col.num', { n: it.data?.n || '?' })} · ${it.title}`, wide: true,
    fields, ok: ctx.t('ui.save'), validate: validateMoney(ctx, defs), onMount: (s) => mountFields(ctx, s, fields),
    intro: `<div class="row between esp-itemhead">${pieceArt(ctx, col, it, true)}<span class="row">${visChip(ctx, it)}<button type="button" class="btn ghost danger sm" data-a="col-item-del" data-id="${ctx.esc(it.id)}">${ctx.icon('trash')}<span>${ctx.th('espace.note.trash')}</span></button></span></div>${links ? `<div class="row reg-links">${links}</div>` : ''}`,
  });
  if (!v) return;
  const read = readItem(defs, v, sugg);
  const data = { ...(it.data || {}), ...read };
  for (const f of defs) if (read[f.key] === undefined && v['f_' + f.key] !== undefined) delete data[f.key];
  data.n = it.data?.n;
  const main = mainField(defs);
  const res = await savePatch(ctx, it, { title: String(typeof data[main.key] === 'object' ? data[main.key]?.title : data[main.key] || it.title), body: v.body, data });
  if (!res) return;
  ctx.toast(ctx.t('ui.saved'), { type: 'ok' });
  // 3.0 (UX6) : la pièce du registre revient d'un Ctrl+Z (valeurs d'avant) et se rétablit ; relue avant d'écrire
  const fresh = () => ctx.api.get(ctx.path(`/entries/${it.id}`));
  const before = { title: it.title, body: it.body || '', data: it.data || {} };
  const after = { title: res.title, body: res.body ?? v.body, data: res.data || data };
  ctx.pushUndo(ctx.t('reg.undo.edit', { title: it.title }), async () => savePatch(ctx, await fresh(), before), { redo: async () => savePatch(ctx, await fresh(), after) });
}

/** Formulaire « Avec détails » (prérempli : saisie rapide, ou valeur du groupe ouvert). */
async function addFull(ctx, col, prefill = {}) {
  const defs = fieldDefs(col);
  const sugg = await loadSuggestions(ctx, col, defs);
  const sf = stockField(ctx, col, defs);
  const fields = [...itemFields(ctx, defs, prefill, { sugg, isNew: true, cfg: summaryConfig(col, defs) }), { id: 'body', label: ctx.t('espace.col.notes'), type: 'textarea', rows: 3, full: true }, ...(sf ? [sf] : [])];
  // J-12 : titre propre au modèle (« Nouvelle visite », « Nouveau don »…) ; J-10 : la case de report suit « Obtenu »
  const v = await ctx.form({ title: tk(ctx, 'reg.group.add', col), wide: true, fields, ok: ctx.t('dash.add'), validate: validateMoney(ctx, defs), onMount: (s) => { mountFields(ctx, s, fields); if (sf) mountStockSkip(col, s); } });
  if (!v) return null;
  const data = readItem(defs, v, sugg);
  const main = mainField(defs);
  if (typeof data[main.key] === 'object') data[main.key] = data[main.key].title;
  const res = await addCollectionItem(ctx, col, data, { items: ctx.store.get(detailKey(ctx, col.id))?.children || col.children || [], body: v.body });
  if (res?.id && v.f__stock) await applyStock(ctx, col, defs, data);
  return res;
}

/** Fiche d'un groupe (« une adresse ») : toutes ses entrées, moyenne, lien vers la fiche liée, « Nouvelle entrée ». */
function groupSheet(ctx, col, key) {
  const { esc, th } = ctx;
  const defs = fieldDefs(col);
  const cfg = summaryConfig(col, defs);
  const all = (ctx.store.get(detailKey(ctx, col.id))?.children || col.children || []).filter((x) => x.type === 'collection_item' && !x.deletedAt);
  const g = groupItems(all, defs, cfg).find((x) => x.key === key);
  if (!g) return;
  const f = (k) => defs.find((x) => x.key === k);
  const ev = entryValue(g.value);
  const own = col.mine && ctx.role !== 'guest';
  const dateKey = defs.find((x) => x.type === 'date')?.key;
  const rank = (x) => (x.type === 'rating' ? 0 : ['qty', 'money', 'number'].includes(x.type) ? 1 : 2);
  const shown = defs.filter((x) => x.key !== cfg.groupBy && !x.main && x.key !== dateKey && x.type !== 'longtext').sort((a, b) => rank(a) - rank(b));
  const lines = sortItems(g.items, dateKey || 'recent', defs).map((it) => {
    const vals = shown.filter((x) => { const v = it.data?.[x.key]; return v !== undefined && v !== null && v !== ''; }).slice(0, 5)
      .map((x) => (x.type === 'rating' ? rating(ctx, x, it.data[x.key]) : `<span>${esc(fieldValue(ctx, x, it.data[x.key]))}</span>`));
    const when = dateKey && it.data?.[dateKey] ? ctx.fmtDate(it.data[dateKey]) : it.title;
    return `<li data-key="gi-${esc(it.id)}"><button type="button" class="li-link btn ghost block" data-gi="${esc(it.id)}"><span class="t">${esc(it.data?.n ? `${ctx.t('espace.col.num', { n: it.data.n })} · ${when}` : when)}</span>
      <span class="s">${vals.join('<span aria-hidden="true">·</span>')}</span></button></li>`;
  }).join('');
  const s = ctx.sheet({
    title: `${ctx.icon(ev?.id ? 'link' : colIcon(col))} ${esc(g.label)}`, wide: true,
    body: `<div class="row reg-gsum">${g.avg !== null && cfg.avg ? `<span class="pill line">${f(cfg.avg)?.type === 'rating' ? rating(ctx, f(cfg.avg), g.avg) : ''} <b>${esc(numText(ctx, g.avg))}</b></span>` : ''}<span class="pill line">${esc(tk(ctx, 'reg.group.count', col, { n: g.count }))}</span>${g.sum !== null && cfg.sum ? `<span class="pill line">${esc(f(cfg.sum)?.type === 'money' ? moneyText(g.sum, ctx.lang) : ctx.fmtNum(g.sum))} · ${esc(fieldLabel(ctx, f(cfg.sum)))}</span>` : ''}${g.last ? `<span class="pill line">${th('reg.group.last', { date: ctx.fmtDate(g.last) })}</span>` : ''}</div>
      ${ev?.id ? `<p><a class="btn ghost sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'wiki', id: ev.id }))}">${ctx.icon('link')}<span>${th('reg.group.openEntry', { title: ev.title })}</span></a></p>` : ''}
      <ul class="list reg-glist">${lines}</ul>`,
    foot: own ? `<button type="button" class="btn ghost" data-close>${th('ui.close')}</button><button type="button" class="btn primary" data-gadd>${ctx.icon('plus')}<span>${esc(tk(ctx, 'reg.group.add', col))}</span></button>` : '',
  });
  s.el.addEventListener('click', async (ev2) => {
    const b = ev2.target.closest('[data-gi]');
    if (b) { const it = all.find((x) => x.id === b.dataset.gi); s.close(); if (it) itemSheet(ctx, col, it); return; }
    if (ev2.target.closest('[data-gadd]')) { s.close(); await addFull(ctx, col, { [cfg.groupBy]: g.value }); }
  });
}

/** Éditeur des champs : nom, type, champ principal, options (listes et segments), demi-étoiles. */
async function fieldsEditor(ctx, col) {
  let defs = fieldDefs(col).map((f) => ({ ...f }));
  const optText = (f) => (f.options || []).map((o) => optLabel(ctx, f, o)).join(', ');
  const row = (f, i) => `<li class="esp-fieldrow" data-i="${i}" data-key="fr-${i}"><label class="sr" for="fl-${i}">${ctx.th('espace.col.fieldLabel')}</label><input id="fl-${i}" name="label" value="${ctx.esc(fieldLabel(ctx, f))}" maxlength="40">
      <label class="sr" for="ft-${i}">${ctx.th('espace.col.fieldType')}</label><select id="ft-${i}" name="type">${FIELD_TYPES.map((x) => `<option value="${x}"${f.type === x ? ' selected' : ''}>${ctx.esc(ctx.t('espace.col.type.' + x))}</option>`).join('')}</select>
      <label class="check" title="${ctx.th('espace.col.main')}"><input type="radio" name="main" value="${i}"${f.main ? ' checked' : ''}><span class="sr">${ctx.th('espace.col.main')}</span>${ctx.icon('star')}</label>
      <button type="button" class="iconbtn sm" data-rm="${i}" aria-label="${ctx.th('espace.col.fieldRemove')}"${defs.length < 2 ? ' disabled' : ''}>${ctx.icon('trash')}</button>
      ${OPTION_TYPES.has(f.type) ? `<span class="reg-fopts"><label for="fo-${i}">${ctx.th('reg.field.options')}</label><input id="fo-${i}" name="opts" value="${ctx.esc(optText(f))}" maxlength="400" placeholder="${ctx.th('reg.field.optionsPh')}"></span>` : ''}
      ${f.type === 'rating' ? `<label class="check reg-fhalf"><input type="checkbox" name="half"${f.half ? ' checked' : ''}><span>${ctx.th('reg.field.half')}</span></label>` : ''}</li>`;
  const body = () => `<p class="muted">${ctx.th('espace.col.fieldsIntro')}</p><ul class="esp-fields">${defs.map(row).join('')}</ul><button type="button" class="btn ghost sm" data-addf>${ctx.icon('plus')}<span>${ctx.th('espace.col.fieldAdd')}</span></button>`;
  const read = (s) => {
    const rows = Array.from(s.el.querySelectorAll('.esp-fieldrow'));
    const mainI = Number(s.el.querySelector('input[name="main"]:checked')?.value ?? 0);
    defs = rows.map((r, i) => {
      const f = defs[Number(r.dataset.i)] || {};
      const label = r.querySelector('[name="label"]').value.trim();
      const known = !f.label && label === fieldLabel(ctx, f);
      const type = r.querySelector('[name="type"]').value;
      const o = { ...f, key: f.key || fieldKey(label), ...(known ? {} : { label }), type, main: i === mainI };
      if (OPTION_TYPES.has(type)) {
        const el = r.querySelector('[name="opts"]');
        if (el) {
          const typed = [...new Set(el.value.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean))].slice(0, 20);
          o.options = typed.map((x) => (f.options || []).find((id) => optLabel(ctx, f, id) === x || id === x) || x);
        } else if (!Array.isArray(o.options)) o.options = [];
      } else delete o.options;
      if (type === 'rating') { const h = r.querySelector('[name="half"]'); if (h) o.half = h.checked; } else delete o.half;
      return o;
    }).filter((f) => f.label || f.key);
  };
  const v = await new Promise((res) => {
    const s = ctx.sheet({ title: `${ctx.icon('sliders')} ${ctx.th('espace.col.fields')}`, wide: true, body: body(), foot: `<button type="button" class="btn ghost" data-close>${ctx.th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${ctx.th('ui.save')}</button>`, onClose: (x) => res(Array.isArray(x) ? x : null) });
    s.el.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-addf]')) { read(s); defs.push({ key: '', label: ctx.t('espace.col.newField', { n: defs.length + 1 }), type: 'text' }); s.setBody(body()); s.el.querySelector('.esp-fieldrow:last-child input')?.select(); }
      const rm = ev.target.closest('[data-rm]');
      if (rm) { read(s); defs.splice(Number(rm.dataset.rm), 1); if (!defs.some((f) => f.main) && defs[0]) defs[0].main = true; s.setBody(body()); }
    });
    // un changement de type montre (ou cache) les options et les demi-étoiles
    s.el.addEventListener('change', (ev) => { const sel = ev.target.closest('select[name="type"]'); if (sel) { const id = sel.id; read(s); s.setBody(body()); s.el.querySelector('#' + CSS.escape(id))?.focus(); } });
    s.el.querySelector('[data-ok]').onclick = () => { read(s); s.close(defs); };
  });
  if (!v) return;
  const used = new Set();
  const schema = v.map((f) => { let k = f.key || fieldKey(f.label); while (used.has(k)) k += '_'; used.add(k); return { ...f, key: k }; });
  await savePatch(ctx, col, { data: { ...(col.data || {}), schema, fields: schema.map((f) => f.key) } });
  ctx.toast(ctx.t('espace.col.fieldsSaved'), { type: 'ok' });
}

/** Choix « personnage · réserve (valeur/max) » : les réserves seulement (J-10), plus la ressource déjà liée. */
function stockOptions(chars, link = {}) {
  return chars.flatMap((c) => stockCandidates(Object.entries(c.sheet?.resources || {}).map(([id, r]) => ({ id, ...r })), { keep: c.id === link.characterId ? link.resource : null })
    .map((r) => [`${c.id}|${r.id}`, `${c.name} · ${r.name || r.nameEn || r.id} (${r.kind === 'stock' ? Number(r.value) || 0 : Math.max(0, (Number(r.max) || 0) - (Number(r.used) || 0))}/${r.max})`]));
}

/** Réglages du registre : regroupement, synthèse, réserve liée, registres liés. */
async function settingsSheet(ctx, col) {
  const defs = fieldDefs(col);
  const cfg = summaryConfig(col, defs);
  const t = ctx.t;
  const opt = (list, none = true) => [...(none ? [['', t('reg.none')]] : []), ...list.map((f) => [f.key, fieldLabel(ctx, f)])];
  let chars = [];
  try { chars = ((store.get(ctx.path('/characters')) || (await ctx.api.get(ctx.path('/characters'))))?.items || []).filter((c) => c.mine && c.sheet); } catch (e) { chars = []; }
  const link = stockLink(col, defs) || {};
  const pairs = stockOptions(chars, link);
  const qtyFields = defs.filter((f) => ['qty', 'number'].includes(f.type));
  const mine = (store.get(listMine(ctx))?.items || []).filter((c) => c.id !== col.id);
  const related = new Set(Array.isArray(col.data?.related) ? col.data.related : []);
  const fields = [
    { id: 'groupBy', label: t('reg.set.groupBy'), type: 'select', value: cfg.groupBy || '', options: opt(defs), hint: t('reg.set.groupByHint') },
    { id: 'sum', label: t('reg.set.sum'), type: 'select', value: cfg.sum || '', options: opt(defs.filter((f) => ['qty', 'number', 'money'].includes(f.type))) },
    { id: 'avg', label: t('reg.set.avg'), type: 'select', value: cfg.avg || '', options: opt(defs.filter((f) => f.type === 'rating' || f.type === 'number')) },
    { id: 'best', label: t('reg.set.best'), type: 'select', value: cfg.best || '', options: opt(defs.filter(isNumeric)) },
    { id: 'stock', label: t('reg.set.stock'), type: 'select', value: link.characterId ? `${link.characterId}|${link.resource}` : '', options: [['', t('reg.noneF')], ...pairs], full: true, hint: t(pairs.length ? 'reg.set.stockHint' : 'reg.set.stockNone') },
    ...(qtyFields.length ? [{ id: 'stockField', label: t('reg.set.stockField'), type: 'select', value: link.field || qtyFields[0].key, options: opt(qtyFields, false) },
      { id: 'stockSign', label: t('reg.set.stockSign'), type: 'seg', value: String((link.sign ?? TPL(tplOf(col))?.stock?.sign ?? 1) < 0 ? -1 : 1), options: [['1', t('reg.set.stockPlus')], ['-1', t('reg.set.stockMinus')]] }] : []),
    ...mine.map((c) => ({ id: 'rel_' + c.id, label: t('reg.set.relatedTo', { title: c.title }), type: 'checkbox', value: related.has(c.id) })),
  ];
  const v = await ctx.form({ title: `${t('reg.settings')} · ${col.title}`, wide: true, fields, intro: `<p class="hint">${ctx.th('reg.set.intro')}</p>`,
    validate: (x) => (x.stock && !qtyFields.length ? t('reg.set.needQty') : '') });
  if (!v) return;
  const data = { ...(col.data || {}) };
  if (v.groupBy) data.groupBy = v.groupBy; else delete data.groupBy;
  data.summary = { sum: v.sum || null, avg: v.avg || null, best: v.best || null };
  if (v.stock) { const [characterId, resource] = v.stock.split('|'); data.stock = { characterId, resource, field: v.stockField || qtyFields[0]?.key, sign: Number(v.stockSign) < 0 ? -1 : 1 }; } else delete data.stock;
  data.related = mine.filter((c) => v['rel_' + c.id]).map((c) => c.id);
  const res = await savePatch(ctx, col, { data });
  if (res) ctx.toast(t('reg.set.saved'), { type: 'ok' });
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

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'collections', scope: 'campaign', title: 'espace.nav.collections', navTitle: 'espace.nav.collections', icon: 'boot', nav: false, order: 14, roles: ['gm', 'player'] };
export default {
  ...lazy,
  render(ctx) { return ctx.route?.id ? renderDetail(ctx, ctx.route.id) : renderList(ctx); },
  onEnter(ctx) { ctx.ui.q = ''; ctx.ui.filterKey = null; ctx.ui.filterVal = null; },
  actions: {
    'col-new': (el, ctx) => newCollection(ctx, el.dataset.tpl),
    'col-sort': (el, ctx) => ctx.set({ sort: el.value }),
    'col-filter': (el, ctx) => ctx.set({ filterKey: el.dataset.k, filterVal: el.value || null }),
    'reg-view': (el, ctx) => ctx.set({ regView: el.value }),
    'col-item': async (el, ctx) => { const col = await entryById(ctx, ctx.route.id); const it = await entryById(ctx, el.dataset.id); if (col && it) itemSheet(ctx, col, it); },
    'col-group': async (el, ctx) => { const col = ctx.store.get(detailKey(ctx, ctx.route.id)) || await entryById(ctx, ctx.route.id); if (col) groupSheet(ctx, col, el.dataset.g); },
    'col-item-del': async (el, ctx) => {
      el.closest('dialog')?.querySelector('[data-close]')?.click();
      const id = el.dataset.id;
      await ctx.api.del(ctx.path(`/entries/${id}`), { label: 'note' });
      refreshEntries(ctx);
      const restore = async () => { await ctx.api.post(ctx.path(`/entries/${id}/restore`), {}, { queue: false }); refreshEntries(ctx); };
      const again = async () => { await ctx.api.del(ctx.path(`/entries/${id}`), { queue: false }); refreshEntries(ctx); };
      // 3.0 (UX6) : pile commune (« Annuler » ajouté au message, puis « Annulé · Rétablir »), rétablissable
      ctx.pushUndo(ctx.t('espace.note.trashUndo'), restore, { redo: again });
      ctx.toast(ctx.t('espace.note.trashed'));
    },
    'col-add-full': async (el, ctx) => {
      const col = ctx.store.get(detailKey(ctx, ctx.route.id)) || await entryById(ctx, ctx.route.id);
      const input = document.getElementById('col-in');
      const main = mainField(fieldDefs(col));
      const res = await addFull(ctx, col, { [main.key]: input?.value || '' });
      if (res && input) input.value = '';
    },
    'col-vis': async (el, ctx) => collectionVisibility(ctx, await entryById(ctx, ctx.route.id)),
    'col-fields': async (el, ctx) => fieldsEditor(ctx, ctx.store.get(detailKey(ctx, ctx.route.id)) || await entryById(ctx, ctx.route.id)),
    'col-settings': async (el, ctx) => settingsSheet(ctx, ctx.store.get(detailKey(ctx, ctx.route.id)) || await entryById(ctx, ctx.route.id)),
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
      // 3.0 (UX6) : pile commune, rétablissable
      ctx.pushUndo(ctx.t('espace.note.trashUndo'), async () => { await ctx.api.post(ctx.path(`/entries/${col.id}/restore`), {}, { queue: false }); refreshEntries(ctx); },
        { redo: async () => { await ctx.api.del(ctx.path(`/entries/${col.id}`), { queue: false }); refreshEntries(ctx); } });
      ctx.toast(ctx.t('espace.col.deleted', { title: col.title }));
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

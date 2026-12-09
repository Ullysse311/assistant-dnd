/* Vues personnalisées (2.2) : interface commune des écrans disposables, le tableau de bord (préférence `dashboard`) et
   l'écran du MJ (`ecranMj`). Chacun y crée, nomme, duplique, supprime et réinitialise ses vues ; une vue range des
   panneaux (ordre, taille, masqué) en grille ou en colonnes. Mode « Personnaliser » : glisser-déposer, boutons
   monter / descendre, clavier sur la poignée, aperçu immédiat et « Annuler » (pile commune). Sélecteur de vue rapide.
   Le MJ propose une vue au groupe (copiée par chacun, jamais imposée) ; export et import d'une vue en JSON, vérifiée
   par le serveur (POST …/layouts/import), et sur l'appareil hors ligne (même validation, shared/layouts.js). */
import { app, widgets } from '../core/app.js';
import {
  normalize, activePage, addWidget, removeWidget, resizeWidget, moveWidget, toggleWidget, collapseWidget, addPage, renamePage,
  removePage, setActive, duplicatePage, setPageLayout, replaceWidgets, exportView, parseView, canAddPage, LIMITS, pageLabel,
  originWidgets, installDrag, setStart, startPageId, togglePeek,
} from '../core/dashboard.js';
import { canUndo, undo } from '../core/undo.js';
import { closeAllSheets, copy } from '../core/dom.js';
import { ECRAN_MJ_PANELS } from '../../../shared/layouts.js';
import { widgetOn, panelOn } from '../core/modules.js';
import { toFree, flowOrder, moveBy, resizeBy, settle } from '../../../shared/grille-libre.js';
import { tier } from '../core/mise-en-page.js';

// ------------------------------------------------------------ surfaces
/** Panneaux de l'écran du MJ : icône et titre (clés existantes des panneaux). */
const MJ_PANELS = {
  init: ['mjSwords', 'mj.screen.initiative'], party: ['users', 'mj.screen.party'], rolls: ['d20', 'rq.title'], tools: ['hourglass', 'mjt.title'],
  time: ['clock', 'tm.title'], inbox: ['mjInbox', 'mj.screen.inbox'], reveals: ['mjLetter', 'mj.screen.reveals'],
  enc: ['mjSwords', 'mj.screen.encounters'], prep: ['scroll', 'mj.screen.prep'], tv: ['mjScreen', 'marches.tv.title'],
  regie: ['mjScreen', 'cin.rg.title'], // 3.0 (lot 4, MJ1) : régie de l'écran de table
  srd: ['book', 'mj.screen.compendium'],
  scene: ['mjChecklist', 'scn.panel'], // 2.9 (M10) : scène en cours du plan de séance
  log: ['mjLogbook', 'lgb.panel'], // 3.2 (lot 10, MJ7) : carnet de bord de la session
};
/** Écran du MJ par défaut : tous les panneaux, en petit (trois colonnes au PC, deux sur tablette, une au téléphone). */
export const mjDefault = () => ({ v: 2, active: 'pdef', pages: [{ id: 'pdef', name: '', def: true, from: 'default', layout: 'grid', cols: 3, widgets: ECRAN_MJ_PANELS.map((id) => ({ id: `w-${id}`, type: id, size: 's' })) }] });

/**
 * Description d'une surface : key (préférence de campagne), item(ctx, type) → { id, title, desc, icon, sizes, size } ou
 * null (inconnu ou pas pour ce rôle), catalog(ctx), unique (un panneau d'un type au plus), removable, virtual() (vue par
 * défaut quand rien n'est enregistré), proposable (le MJ peut proposer la vue au groupe), root (sélecteur de la liste).
 */
export const DASH = {
  key: 'dashboard', unique: false, removable: true, proposable: true, root: '#dash-grid', virtual: null,
  item(ctx, type) {
    const w = widgets.get(type);
    // module d'un outil éteint par le MJ (2.6) : hors du catalogue
    if (!w || (w.roles && !w.roles.includes(ctx.role)) || !widgetOn(type)) return null;
    return { id: w.id, title: ctx.t(w.title), desc: ctx.t(w.desc || w.title), icon: w.icon || 'grid', sizes: w.sizes, size: w.size || 'm' };
  },
  catalog: (ctx) => Array.from(widgets.keys()).map((id) => DASH.item(ctx, id)).filter(Boolean),
};
export const MJ = {
  key: 'ecranMj', unique: true, removable: false, proposable: false, root: '#mj-screen', virtual: mjDefault, free: true,
  item(ctx, type) {
    const p = MJ_PANELS[type];
    return p && panelOn(type) ? { id: type, title: ctx.t(p[1]), desc: ctx.t('lay.mj.' + type), icon: p[0], sizes: ['s', 'm', 'l'], size: 's' } : null;
  },
  catalog: (ctx) => ECRAN_MJ_PANELS.map((id) => MJ.item(ctx, id)).filter(Boolean),
};

/** Surfaces où le membre a déjà ouvert ou réglé une vue pendant cette visite (la vue de départ ne s'impose plus). */
const touched = new Set();
/**
 * Disposition affichée : celle du membre, sinon la vue par défaut de la surface (écran du MJ), sinon null. En arrivant
 * sur l'écran, la vue de départ choisie (start) s'ouvre ; ensuite, celle que le membre ouvre.
 */
export function layoutOf(ctx, S) {
  const d = normalize(ctx.cprefs?.[S.key]) || (S.virtual ? S.virtual() : null);
  if (d?.start && !touched.has(S.key)) d.active = startPageId(d);
  return d;
}
/** Enregistre une disposition (aperçu immédiat, copie locale, envoi différé) et rend l'ancienne restaurable. */
export function saveLayout(ctx, S, next, label) {
  touched.add(S.key);
  const prev = ctx.cprefs?.[S.key] ?? null;
  ctx.setCampaignPrefs({ [S.key]: next });
  ctx.pushUndo(label, () => ctx.setCampaignPrefs({ [S.key]: prev }));
}
/** Vues proposées par le MJ pour cette surface ([] tant qu'elles chargent ou hors ligne). */
export function gmTemplates(ctx, S = DASH) {
  if (!ctx.cid || !ctx.me) return [];
  const q = ctx.use(ctx.path('/layouts/templates'));
  return (q.data?.items || []).filter((x) => x.surface === S.key);
}
const copiedFrom = (d, tpl) => !!d?.pages.some((p) => p.from === `gm:${tpl.id}`);
/** Vues proposées par le MJ que le membre n'a pas encore copiées. */
export const freshTemplates = (ctx, S, d) => (ctx.role === 'gm' ? [] : gmTemplates(ctx, S).filter((x) => !copiedFrom(d, x)));
/** Panneaux utilisables d'une liste (vue proposée, import) : types connus et permis au rôle, un seul par type si unique. */
function usable(ctx, S, list) {
  const seen = new Set();
  return list.filter((w) => {
    if (!S.item(ctx, w.type)) return false;
    if (S.unique && seen.has(w.type)) return false;
    seen.add(w.type);
    return true;
  });
}

// ------------------------------------------------------------ rendu
/** Boutons d'en-tête : sélecteur de vues (s'il y a de quoi choisir) et « Personnaliser » / « Terminé ». */
export function headButtons(ctx, S, d, { editing }) {
  const { th, icon, esc } = ctx;
  const page = activePage(d);
  const fresh = d ? freshTemplates(ctx, S, d).length : 0;
  const views = d && (d.pages.length > 1 || fresh) && !editing
    ? `<button type="button" class="btn lay-views-btn" data-a="views-open" aria-haspopup="dialog" aria-label="${th('lay.views.btn', { name: pageLabel(page) })}">${icon('layout')}<span class="lay-vname">${esc(pageLabel(page))}</span>${fresh ? `<span class="pill brand" aria-hidden="true">${fresh}</span><span class="sr"> · ${th('lay.views.fresh', { n: fresh })}</span>` : ''}${icon('chevd')}</button>` : '';
  return `${views}${d ? `<button type="button" class="btn ${editing ? 'primary' : ''}" data-a="dash-edit" aria-pressed="${editing}">${icon(editing ? 'check' : 'sliders')}<span>${th(editing ? 'dash.done' : 'lay.customize')}</span></button>` : ''}`;
}
/** Onglets des vues (sélecteur rapide) : dès deux vues, et toujours en mode « Personnaliser » (comme en 2.1). */
export function viewTabs(ctx, S, d, { editing = false } = {}) {
  const { th, esc, icon } = ctx;
  if (!d || (d.pages.length < 2 && !editing)) return '';
  const page = activePage(d);
  return `<div class="ptabs" role="tablist" aria-label="${th('dash.pages')}" data-key="ptabs-${S.key}">${d.pages.map((p) => `<button type="button" role="tab" class="ptab${p.def ? ' def' : ''}" data-key="pt-${esc(p.id)}" data-a="page-go" data-id="${esc(p.id)}" aria-selected="${p.id === page.id}">${p.def ? icon('home') : ''}${esc(pageLabel(p))}</button>`).join('')}</div>`;
}
/** Barre du mode « Personnaliser » : panneaux, vue (nouvelle, dupliquer, renommer, supprimer, réinitialiser, exporter,
    importer, proposer au groupe), disposition. Au téléphone, les gestes de la vue sont des icônes (nom accessible gardé). */
export function editBar(ctx, S, d, { templates = false } = {}) {
  const { th, icon } = ctx;
  const page = activePage(d);
  const more = canAddPage(d);
  const fresh = freshTemplates(ctx, S, d).length;
  const ib = (a, ic, key, extra = '', vars) => `<button type="button" class="btn ghost sm lay-ib${a === 'page-del' ? ' danger' : ''}" data-a="${a}" aria-label="${th(key, vars)}" title="${th(key, vars)}"${extra}>${icon(ic)}<span class="lay-lbl" aria-hidden="true">${th(key, vars)}</span></button>`;
  const cols = page.layout === 'columns' ? `<span class="seg sm" role="radiogroup" aria-label="${th('lay.cols')}">${[1, 2, 3].map((n) => `<label><input type="radio" name="lay-cols-${S.key}" value="${n}" data-a="view-cols"${page.cols === n ? ' checked' : ''}><span>${n}<span class="sr"> ${th('lay.colsN', { n })}</span></span></label>`).join('')}</span>` : '';
  return `<div class="dash-bar lay-bar" data-key="bar-${S.key}">
    <div class="row lay-row"><button type="button" class="btn primary" data-a="w-add-open">${icon('plus')}<span>${th(S.removable ? 'dash.addWidget' : 'lay.addPanel')}</span></button>
      ${templates ? `<button type="button" class="btn lay-ib" data-a="tpl-open" aria-label="${th('dash.templates')}">${icon('layout')}<span class="lay-lbl" aria-hidden="true">${th('dash.templates')}</span></button>` : ''}
      ${ib('undo', 'undo', 'lay.undo', canUndo() ? '' : ' disabled')}</div>
    <div class="row lay-row" role="group" aria-label="${th('lay.viewOf', { name: pageLabel(page) })}">
      ${ib('page-add', 'plus', 'dash.addPage', more ? '' : ' disabled')}${ib('view-dup', 'copy', 'lay.duplicate', more ? '' : ' disabled')}
      ${page.def ? '' : ib('page-rename', 'edit', 'dash.renamePage') + ib('page-del', 'trash', 'dash.removePage')}
      ${ib('view-reset', 'refresh', 'lay.reset')}${ib('view-export', 'download', 'lay.export')}${ib('view-import', 'upload', 'lay.import', more ? '' : ' disabled')}
      ${S.proposable && ctx.role === 'gm' ? ib('view-propose', 'send', 'lay.propose') : ''}
      <button type="button" class="btn ghost sm lay-ib" data-a="views-open" aria-label="${th('lay.views.all')}${fresh ? ` · ${th('lay.views.fresh', { n: fresh })}` : ''}" title="${th('lay.views.all')}">${icon('layout')}<span class="lay-lbl" aria-hidden="true">${th('lay.views.all')}</span>${fresh ? `<span class="pill brand" aria-hidden="true">${fresh}</span>` : ''}</button></div>
    <div class="row lay-row lay-disp" role="group" aria-label="${th('lay.layout')}">
      <span class="seg sm" role="radiogroup" aria-label="${th('lay.layout')}">${['grid', 'columns', ...(S.free ? ['free'] : [])].map((l) => `<label><input type="radio" name="lay-mode-${S.key}" value="${l}" data-a="view-layout"${page.layout === l ? ' checked' : ''}><span>${icon(l === 'grid' ? 'grid' : l === 'free' ? 'grip' : 'layout')}${th('lay.layout.' + l)}</span></label>`).join('')}</span>${cols}</div>
    ${page.layout === 'free' ? `<p class="hint small lay-free-hint">${th(tier() === 'pc' ? 'lay.free.hint' : 'lay.free.narrow')}</p>` : ''}
    ${d.pages.length >= LIMITS.views ? `<p class="hint small">${th('lay.views.max', { n: LIMITS.views })}</p>` : ''}
  </div>`;
}
/** Sous-titre du mode « Personnaliser » : la vue en cours de réglage. */
export const editingLine = (ctx, d) => `<p class="lay-editing">${ctx.icon('sliders')}<span>${ctx.th('lay.editingView', { name: pageLabel(activePage(d)) })}</span></p>`;
/** Paragraphe d'aide de la poignée (lu par les lecteurs d'écran) ; 3.0 : celui de la grille libre. */
export const gripHelp = (ctx) => `<p id="dash-help" class="sr" data-key="help">${ctx.th('dash.help')}</p><p id="free-help" class="sr" data-key="free-help">${ctx.th('lay.free.help')}</p>`;

/** Feuille « Mes vues » : ouvrir, dupliquer, supprimer ; vues proposées par le MJ (copier ; le MJ : retirer). */
function viewsSheetBody(ctx, S) {
  const { th, icon, esc } = ctx;
  const d = layoutOf(ctx, S);
  const page = activePage(d);
  const tpls = gmTemplates(ctx, S);
  const mine = d ? `<ul class="list lay-vlist">${d.pages.map((p) => `<li data-key="vl-${esc(p.id)}"${p.id === page.id ? ' class="on"' : ''}>
      <button type="button" class="li-link lay-vopen" data-a="page-go" data-id="${esc(p.id)}" aria-current="${p.id === page.id}"><span class="t">${p.def ? icon('home') : icon('layout')}${esc(pageLabel(p))}</span><span class="s">${th('lay.views.count', { n: p.widgets.filter((w) => !w.hidden).length })}${p.def ? ` · ${th('lay.default.hint')}` : ''}${d.start === p.id ? ` · ${th('lay.start.badge')}` : ''}</span></button>
      <span class="row nowrap"><button type="button" class="iconbtn sm" data-a="view-dup" data-id="${esc(p.id)}" aria-label="${th('lay.duplicateOf', { name: pageLabel(p) })}" title="${th('lay.duplicate')}"${canAddPage(d) ? '' : ' disabled'}>${icon('copy')}</button>
      ${p.def ? '' : `<button type="button" class="iconbtn sm" data-a="page-del" data-id="${esc(p.id)}" aria-label="${th('lay.removeOf', { name: pageLabel(p) })}" title="${th('dash.removePage')}">${icon('trash')}</button>`}</span></li>`).join('')}</ul>` : '';
  const gm = ctx.role === 'gm';
  const prop = tpls.length || (gm && S.proposable) ? `<section class="lay-tpls" data-key="vl-gm" aria-labelledby="vl-gm-h"><h3 id="vl-gm-h" class="nav-more-h">${th(gm ? 'lay.gm.mine' : 'lay.gm.title')}</h3>
      ${tpls.length ? `<ul class="list">${tpls.map((x) => `<li data-key="gt-${esc(x.id)}"><span class="grow"><span class="t">${esc(x.name)}</span><br><span class="s">${esc([x.note, th('lay.views.count', { n: x.view.widgets.filter((w) => !w.hidden).length }), gm ? '' : th('lay.gm.by', { name: x.byName || ctx.t('lay.gm.gm') })].filter(Boolean).join(' · '))}${copiedFrom(d, x) ? ` · ${th('lay.gm.copied')}` : ''}</span></span>
        ${gm ? `<button type="button" class="btn sm ghost danger" data-a="view-gm-remove" data-id="${esc(x.id)}">${icon('trash')}<span>${th('lay.gm.remove')}</span></button>` : `<button type="button" class="btn sm primary" data-a="view-copy-gm" data-id="${esc(x.id)}"${canAddPage(d) ? '' : ' disabled'}>${icon('copy')}<span>${th('lay.gm.copy')}<span class="sr"> ${esc(x.name)}</span></span></button>`}</li>`).join('')}</ul>`
        : `<p class="muted small">${th('lay.gm.none')}</p>`}
      <p class="hint small">${th(gm ? 'lay.gm.hintGm' : 'lay.gm.hint')}</p></section>` : '';
  // vue ouverte à l'arrivée sur l'écran : la dernière ouverte, ou une vue choisie
  const start = d && d.pages.length > 1 ? `<fieldset class="lay-start" data-key="vl-start"><legend class="nav-more-h">${icon('home')}<span>${th('lay.start.title')}</span></legend>
      ${[{ id: '', label: th('lay.start.last') }, ...d.pages.map((p) => ({ id: p.id, label: esc(pageLabel(p)) }))].map((o) => `<label class="check"><input type="radio" name="lay-start-${S.key}" value="${esc(o.id)}" data-a="view-start"${(d.start || '') === o.id ? ' checked' : ''}><span>${o.label}</span></label>`).join('')}
      <p class="hint small">${th('lay.start.hint')}</p></fieldset>` : '';
  return `<p class="muted small">${th('lay.views.intro')}</p>${mine}${start}${prop}
    <div class="row lay-vfoot"><button type="button" class="btn ghost sm" data-a="view-import"${!d || canAddPage(d) ? '' : ' disabled'}>${icon('upload')}<span>${th('lay.import')}</span></button>
    ${d && ctx.cprefs?.[S.key] ? `<button type="button" class="btn ghost danger sm" data-a="view-reset-all">${icon('refresh')}<span>${th('lay.resetAll')}</span></button>` : ''}</div>`;
}
function openViewsSheet(ctx, S) {
  const s = ctx.sheet({ title: `${ctx.icon('layout')} ${ctx.th('lay.views.title')}`, body: viewsSheetBody(ctx, S), cls: 'lay-sheet' });
  // ouvrir une vue ferme la feuille ; les autres gestes la redessinent
  s.el.addEventListener('click', (e) => { if (e.target.closest('[data-a="page-go"]')) setTimeout(() => s.close(null), 60); });
  const off = ctx.store.onChange(() => { if (s.el.isConnected) s.setBody(viewsSheetBody(app.ctx(), S)); else off?.(); });
  return s;
}

// ------------------------------------------------------------ import / export
function exportSheet(ctx, S, page) {
  const json = JSON.stringify(exportView(page, S.key), null, 2);
  const name = `${(pageLabel(page) || 'vue').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'vue'}.json`;
  const s = ctx.sheet({
    title: `${ctx.icon('download')} ${ctx.th('lay.export.title', { name: pageLabel(page) })}`,
    body: `<p class="muted small">${ctx.th('lay.export.intro')}</p><label class="field full"><span>${ctx.th('lay.export.json')}</span><textarea class="lay-json" rows="10" readonly spellcheck="false">${ctx.esc(json)}</textarea></label>`,
    foot: `<button type="button" class="btn ghost" data-close>${ctx.th('ui.close')}</button><button type="button" class="btn" data-lay-copy>${ctx.icon('copy')}<span>${ctx.th('lay.export.copy')}</span></button><button type="button" class="btn primary" data-lay-dl>${ctx.icon('download')}<span>${ctx.th('lay.export.download')}</span></button>`,
  });
  s.el.querySelector('[data-lay-copy]').onclick = () => copy(json);
  s.el.querySelector('[data-lay-dl]').onclick = () => {
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
}
/** Vérifie une vue importée : le serveur d'abord (bornes, messages traduits), l'appareil s'il est injoignable. */
async function checkImport(ctx, S, text) {
  try {
    const r = await ctx.api.post(ctx.path('/layouts/import'), { surface: S.key, json: text }, { queue: false, label: 'prefs' });
    return { view: r.view };
  } catch (e) {
    if (e.status && e.status < 500) return { error: e.message };
    const r = parseView(text, { surface: S.key });
    return r.error ? { error: ctx.t('lay.err.' + r.error, { n: r.max || '' }) } : r;
  }
}
function importSheet(ctx, S) {
  const s = ctx.sheet({
    title: `${ctx.icon('upload')} ${ctx.th('lay.import.title')}`,
    body: `<form class="form lay-import" novalidate><p class="muted small">${ctx.th('lay.import.intro')}</p>
      <label class="btn ghost ou-file">${ctx.icon('upload')}<span>${ctx.th('lay.import.file')}</span><input type="file" class="sr" accept=".json,application/json" data-lay-file aria-label="${ctx.th('lay.import.file')}"></label>
      <label class="field full"><span>${ctx.th('lay.import.paste')}</span><textarea name="json" class="lay-json" rows="8" spellcheck="false" maxlength="${LIMITS.bytes}" placeholder='{"kind":"grimoire-view", …}'></textarea></label>
      <label class="field full"><span>${ctx.th('dash.pageName')}</span><input name="name" maxlength="${LIMITS.name}" autocomplete="off"></label>
      <div class="form-err" role="alert"></div><button type="submit" hidden></button></form>`,
    foot: `<button type="button" class="btn ghost" data-close>${ctx.th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${ctx.icon('upload')}<span>${ctx.th('lay.import.go')}</span></button>`,
  });
  const f = s.el.querySelector('form');
  const ta = f.querySelector('textarea');
  const err = f.querySelector('.form-err');
  f.querySelector('[data-lay-file]').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > LIMITS.bytes) { err.textContent = ctx.t('lay.err.big', { n: LIMITS.bytes }); return; }
    ta.value = await file.text();
    try { const o = JSON.parse(ta.value); if (o?.name && !f.name.value) f.name.value = String(o.name).slice(0, LIMITS.name); } catch (e2) { /* lu tel quel */ }
  });
  ta.addEventListener('input', () => { err.textContent = ''; });
  const go = async (e) => {
    e?.preventDefault();
    const text = ta.value.trim();
    if (!text) { err.textContent = ctx.t('lay.err.kind'); ta.focus(); return; }
    const btn = s.el.querySelector('[data-ok]');
    btn.disabled = true;
    const r = await checkImport(ctx, S, text);
    btn.disabled = false;
    if (r.error) { err.textContent = r.error; return; }
    const c = app.ctx();
    const widgetsOk = usable(c, S, r.view.widgets);
    if (!widgetsOk.length) { err.textContent = ctx.t('lay.err.none'); return; }
    const d = layoutOf(c, S);
    const name = f.name.value.trim() || r.view.name || ctx.t('lay.imported');
    saveLayout(c, S, addPage(d, name, widgetsOk, { layout: r.view.layout, cols: r.view.cols, from: 'import' }), ctx.t('lay.undo.import'));
    s.close(null);
    const dropped = r.view.widgets.length - widgetsOk.length;
    ctx.toast(ctx.t(dropped ? 'lay.import.doneSome' : 'lay.import.done', { name, n: dropped }), { type: 'ok' });
  };
  f.addEventListener('submit', go);
  s.el.querySelector('[data-ok]').onclick = go;
}

// ------------------------------------------------------------ actions
const wOf = (el) => el.closest('[data-w]')?.dataset.w;
const focusIn = (S, sel) => { app.renderNow(); document.querySelector(`${S.root} ${sel}`)?.focus(); };

/** Actions communes d'une surface (mêmes noms sur le tableau de bord et l'écran du MJ ; chaque vue a les siennes). */
export function layoutActions(S) {
  const cur = (ctx) => layoutOf(ctx, S);
  const title = (ctx, el) => { const card = el.closest('[data-w]'); const type = card?.dataset.wType || card?.dataset.layType; return S.item(ctx, type)?.title || type || ''; };
  const pageOf = (ctx, el) => { const d = cur(ctx); return d && (el.dataset.id ? d.pages.find((p) => p.id === el.dataset.id) : activePage(d)); };
  return {
    'dash-edit': (el, ctx) => { ctx.set({ editing: !ctx.ui.editing }); ctx.announce(ctx.t(ctx.ui.editing ? 'dash.editOn' : 'dash.editOff')); },
    'w-noop': () => {},
    'w-move': (el, ctx) => {
      const d = cur(ctx); if (!d) return;
      const wid = wOf(el);
      const page = activePage(d);
      const i = page.widgets.findIndex((w) => w.id === wid);
      const to = i + Number(el.dataset.d);
      if (i < 0 || to < 0 || to >= page.widgets.length) return;
      saveLayout(ctx, S, moveWidget(d, wid, to), ctx.t('dash.undo.move'));
      app.renderNow();
      const again = document.querySelector(`${S.root} [data-w="${wid}"] [data-a="w-move"][data-d="${el.dataset.d}"]`);
      (again && !again.disabled ? again : document.querySelector(`${S.root} [data-w="${wid}"] .wd-grip`))?.focus();
      ctx.announce(ctx.t('dash.moved', { pos: to + 1, n: page.widgets.length }));
    },
    'w-fold': (el, ctx) => {
      const d = cur(ctx); if (!d) return;
      const wid = wOf(el);
      const w = activePage(d).widgets.find((x) => x.id === wid);
      const name = title(ctx, el);
      saveLayout(ctx, S, collapseWidget(d, wid), ctx.t(w?.collapsed ? 'lay.undo.unfold' : 'lay.undo.fold', { title: name }));
      focusIn(S, `[data-w="${wid}"] [data-a="w-fold"]`);
      ctx.announce(ctx.t(w?.collapsed ? 'lay.unfoldedSay' : 'lay.foldedSayOf', { title: name }));
    },
    // panneau replié : coup d'œil le temps de la visite (la vue enregistrée ne change pas)
    'w-peek': (el, ctx) => {
      const wid = wOf(el); if (!wid) return;
      const open = togglePeek(wid);
      focusIn(S, `[data-w="${wid}"] [data-a="w-peek"]`);
      ctx.announce(ctx.t(open ? 'lay.peekOpen' : 'lay.peekClose', { title: title(ctx, el) }));
    },
    'w-size': (el, ctx) => { const d = cur(ctx); if (d) saveLayout(ctx, S, resizeWidget(d, wOf(el), el.value), ctx.t('dash.undo.size')); },
    'w-hide': (el, ctx) => {
      const d = cur(ctx); if (!d) return;
      const wid = wOf(el);
      const w = activePage(d).widgets.find((x) => x.id === wid);
      const name = title(ctx, el);
      saveLayout(ctx, S, toggleWidget(d, wid), ctx.t(w?.hidden ? 'lay.undo.show' : 'lay.undo.hide', { title: name }));
      focusIn(S, `[data-w="${wid}"] [data-a="w-hide"]`);
      ctx.announce(ctx.t(w?.hidden ? 'lay.shown' : 'lay.hiddenSay', { title: name }));
    },
    'w-remove': (el, ctx) => {
      const d = cur(ctx); if (!d || !S.removable) return;
      const name = title(ctx, el);
      saveLayout(ctx, S, removeWidget(d, wOf(el)), ctx.t('dash.undo.remove', { title: name }));
      ctx.toast(ctx.t('dash.removed', { title: name }), { action: { label: ctx.t('undo.short'), run: () => undo().then(() => app.render()) } });
      document.querySelector('[data-a="w-add-open"]')?.focus();
    },
    'w-add-open': (el, ctx) => {
      const d = cur(ctx);
      const on = new Set((activePage(d)?.widgets || []).map((w) => w.type));
      const list = S.catalog(ctx).filter((x) => !S.unique || !on.has(x.id));
      ctx.sheet({
        title: `${ctx.icon('plus')} ${ctx.th(S.removable ? 'dash.catalog' : 'lay.catalog')}`, wide: true,
        body: `<p class="muted">${ctx.th(S.removable ? 'dash.catalog.intro' : 'lay.catalog.intro')}</p>${list.length ? `<ul class="cat">${list.map((w) => `<li data-key="c-${ctx.esc(w.id)}"><b>${ctx.icon(w.icon)}${ctx.esc(w.title)}</b><span>${ctx.esc(w.desc)}</span>
          <button type="button" class="btn sm primary" data-a="w-add" data-type="${ctx.esc(w.id)}">${ctx.icon('plus')}<span>${ctx.th('dash.add')}<span class="sr"> ${ctx.esc(w.title)}</span></span></button></li>`).join('')}</ul>` : `<p class="hint">${ctx.th('lay.catalog.all')}</p>`}`,
      });
    },
    'w-add': (el, ctx) => {
      const def = S.item(ctx, el.dataset.type);
      if (!def) return;
      const d = cur(ctx) || addPage(null, '');
      if (activePage(d).widgets.length >= LIMITS.panels) { ctx.toast(ctx.t('lay.panels.max', { n: LIMITS.panels }), { type: 'warn' }); return; }
      const next = addWidget(d, def.id, def.size || 'm');
      saveLayout(ctx, S, next, ctx.t('dash.undo.add'));
      el.closest('dialog')?.querySelector('[data-close]')?.click();
      ctx.toast(ctx.t('dash.added', { title: def.title }), { type: 'ok' });
      const added = activePage(next).widgets.at(-1);
      app.renderNow();
      document.querySelector(`${S.root} [data-w="${added.id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    },
    'page-go': (el, ctx) => {
      const d = cur(ctx); if (!d) return;
      const next = setActive(d, el.dataset.id);
      touched.add(S.key);
      if (ctx.cprefs?.[S.key]) ctx.setCampaignPrefs({ [S.key]: next }); else saveLayout(ctx, S, next, ctx.t('dash.undo.page'));
      ctx.announce(ctx.t('lay.opened', { name: pageLabel(activePage(next)) }));
    },
    'page-add': async (el, ctx) => {
      const v = await ctx.form({ title: ctx.t('dash.addPage'), intro: ctx.th('lay.new.intro'), fields: [{ id: 'name', label: ctx.t('dash.pageName'), required: true, autofocus: true, maxlength: LIMITS.name }], ok: ctx.t('dash.add') });
      if (!v) return;
      const c = app.ctx();
      saveLayout(c, S, addPage(cur(c), v.name), ctx.t('dash.undo.page'));
      c.set({ editing: true });
    },
    'view-dup': async (el, ctx) => {
      const d = cur(ctx); const p = pageOf(ctx, el); if (!d || !p) return;
      const v = await ctx.form({ title: ctx.t('lay.duplicateOf', { name: pageLabel(p) }), fields: [{ id: 'name', label: ctx.t('dash.pageName'), value: ctx.t('lay.copyName', { name: pageLabel(p) }).slice(0, LIMITS.name), required: true, autofocus: true, maxlength: LIMITS.name }], ok: ctx.t('lay.duplicate') });
      if (!v) return;
      const c = app.ctx();
      saveLayout(c, S, duplicatePage(cur(c), p.id, v.name), ctx.t('dash.undo.page'));
      ctx.toast(ctx.t('lay.duplicated', { name: v.name }), { type: 'ok' });
    },
    'page-rename': async (el, ctx) => {
      const d = cur(ctx); const p = pageOf(ctx, el); if (!d || !p || p.def) return;
      const v = await ctx.form({ title: ctx.t('dash.renamePage'), fields: [{ id: 'name', label: ctx.t('dash.pageName'), value: p.name, required: true, autofocus: true, maxlength: LIMITS.name }] });
      if (v) saveLayout(app.ctx(), S, renamePage(cur(app.ctx()), p.id, v.name), ctx.t('dash.undo.page'));
    },
    'page-del': async (el, ctx) => {
      const d = cur(ctx); const p = pageOf(ctx, el); if (!d || !p || p.def) return;
      if (!(await ctx.confirm(ctx.t('dash.removePageQ', { name: pageLabel(p) }), { danger: true, ok: ctx.t('dash.removePage') }))) return;
      const c = app.ctx();
      saveLayout(c, S, removePage(cur(c), p.id), ctx.t('dash.undo.page'));
      ctx.toast(ctx.t('lay.removed', { name: pageLabel(p) }), { action: { label: ctx.t('undo.short'), run: () => undo().then(() => app.render()) } });
    },
    'view-reset': async (el, ctx) => {
      const d = cur(ctx); const p = pageOf(ctx, el); if (!d || !p) return;
      const origin = S.virtual && p.def ? S.virtual().pages[0].widgets : originWidgets(p, { role: ctx.role, gmTemplates: gmTemplates(ctx, S) });
      const empty = !origin || !origin.length;
      if (!(await ctx.confirm(ctx.t(empty ? 'lay.reset.qEmpty' : 'lay.reset.q', { name: pageLabel(p) }), { ok: ctx.t('lay.reset') }))) return;
      const c = app.ctx();
      const base = S.virtual && p.def ? S.virtual().pages[0] : { layout: 'grid', cols: 2 };
      saveLayout(c, S, replaceWidgets(cur(c), p.id, usable(c, S, (origin || []).map((x) => (Array.isArray(x) ? { type: x[0], size: x[1] } : x))), { layout: base.layout, cols: base.cols }), ctx.t('lay.undo.reset'));
      ctx.toast(ctx.t('lay.reset.done', { name: pageLabel(p) }), { action: { label: ctx.t('undo.short'), run: () => undo().then(() => app.render()) } });
    },
    'view-reset-all': async (el, ctx) => {
      if (!(await ctx.confirm(ctx.t('lay.resetAll.q'), { danger: true, ok: ctx.t('lay.resetAll') }))) return;
      closeAllSheets();
      const c = app.ctx();
      saveLayout(c, S, null, ctx.t('lay.undo.reset'));
      c.set({ editing: false });
      ctx.toast(ctx.t('lay.resetAll.done'), { action: { label: ctx.t('undo.short'), run: () => undo().then(() => app.render()) } });
    },
    'view-layout': (el, ctx) => {
      const d = cur(ctx); if (!d) return;
      const before = activePage(d);
      const next = setPageLayout(d, d.active, el.value);
      const p = activePage(next);
      // 3.0 (UX3) : vers la grille libre, chaque panneau prend la place qu'il avait (conversion de la vue) ; en revenant,
      // l'ordre suit les places (de haut en bas, de gauche à droite)
      if (el.value === 'free') p.widgets = toFree(before);
      else if (before.layout === 'free') p.widgets = flowOrder(before.widgets);
      saveLayout(ctx, S, next, ctx.t('lay.undo.layout'));
    },
    'view-cols': (el, ctx) => { const d = cur(ctx); if (d) saveLayout(ctx, S, setPageLayout(d, d.active, 'columns', Number(el.value)), ctx.t('lay.undo.layout')); },
    'views-open': (el, ctx) => openViewsSheet(ctx, S),
    'view-start': (el, ctx) => {
      const d = cur(ctx); if (!d) return;
      saveLayout(ctx, S, setStart(d, el.value || null), ctx.t('lay.undo.start'));
      const p = d.pages.find((x) => x.id === el.value);
      ctx.toast(p ? ctx.t('lay.start.done', { name: pageLabel(p) }) : ctx.t('lay.start.doneLast'), { type: 'ok' });
    },
    'view-export': (el, ctx) => { const p = pageOf(ctx, el); if (p) exportSheet(ctx, S, p); },
    'view-import': (el, ctx) => { closeAllSheets(); importSheet(ctx, S); },
    'view-propose': async (el, ctx) => {
      const d = cur(ctx); const p = activePage(d); if (!p || ctx.role !== 'gm') return;
      const shown = p.widgets.filter((w) => !w.hidden);
      if (!shown.length) { ctx.toast(ctx.t('lay.err.empty'), { type: 'warn' }); return; }
      const v = await ctx.form({ title: ctx.t('lay.propose.title'), intro: ctx.th('lay.propose.intro'), ok: ctx.t('lay.propose.go'), fields: [
        { id: 'name', label: ctx.t('dash.pageName'), value: p.def ? '' : p.name, required: true, autofocus: true, maxlength: LIMITS.name },
        { id: 'note', label: ctx.t('lay.propose.note'), maxlength: 200, placeholder: ctx.t('lay.propose.notePh') },
      ] });
      if (!v) return;
      await ctx.api.post(ctx.path('/layouts/templates'), { surface: S.key, name: v.name, note: v.note || '', view: exportView(p, S.key) }, { queue: false, label: 'prefs' });
      ctx.store.invalidate(ctx.path('/layouts/templates'));
      ctx.toast(ctx.t('lay.propose.done', { name: v.name }), { type: 'ok' });
    },
    'view-copy-gm': (el, ctx) => {
      const tpl = gmTemplates(ctx, S).find((x) => x.id === el.dataset.id);
      if (!tpl) return;
      const list = usable(ctx, S, tpl.view.widgets);
      if (!list.length) { ctx.toast(ctx.t('lay.err.none'), { type: 'warn' }); return; }
      saveLayout(ctx, S, addPage(cur(ctx), tpl.name, list, { layout: tpl.view.layout, cols: tpl.view.cols, from: `gm:${tpl.id}` }), ctx.t('lay.undo.copy'));
      closeAllSheets();
      ctx.toast(ctx.t('lay.gm.copiedToast', { name: tpl.name }), { type: 'ok' });
    },
    'view-gm-remove': async (el, ctx) => {
      if (!(await ctx.confirm(ctx.t('lay.gm.removeQ'), { danger: true, ok: ctx.t('lay.gm.remove') }))) return;
      await ctx.api.del(ctx.path(`/layouts/templates/${el.dataset.id}`), { queue: false, label: 'prefs' });
      ctx.store.invalidate(ctx.path('/layouts/templates'));
    },
  };
}

/** Clavier sur la poignée : flèches, Début, Fin. */
export function layoutKeys(S) {
  return {
    grip(ev, el, ctx) {
      const d = layoutOf(ctx, S); if (!d) return false;
      const wid = wOf(el);
      const page = activePage(d);
      if (page.layout === 'free' && tier() === 'pc') return freeKey(S, ctx, d, wid, ev, ev.shiftKey ? 'resize' : 'move', '.wd-grip');
      const i = page.widgets.findIndex((w) => w.id === wid);
      const n = page.widgets.length;
      const delta = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[ev.key];
      let to;
      if (delta) to = i + delta; else if (ev.key === 'Home') to = 0; else if (ev.key === 'End') to = n - 1; else return false;
      if (i < 0 || to < 0 || to >= n || to === i) return true;
      saveLayout(ctx, S, moveWidget(d, wid, to), ctx.t('dash.undo.move'));
      focusIn(S, `[data-w="${wid}"] .wd-grip`);
      ctx.announce(ctx.t('dash.moved', { pos: to + 1, n }));
      return true;
    },
    // poignée d'angle de la grille libre : les flèches agrandissent ou rétrécissent
    rs(ev, el, ctx) {
      const d = layoutOf(ctx, S); if (!d) return false;
      return freeKey(S, ctx, d, wOf(el), ev, 'resize', '.lay-rs');
    },
  };
}
/**
 * Grille libre au clavier (3.0, UX3) : flèches = une case ; mode 'move' (poignée) ou 'resize' (Maj + flèches, ou
 * poignée d'angle). La place est enregistrée (Annuler la rétablit) et annoncée.
 */
function freeKey(S, ctx, d, wid, ev, mode, sel) {
  const delta = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[ev.key];
  if (!delta || !wid) return false;
  const page = activePage(d);
  const before = settle(page.widgets).find((w) => w.id === wid);
  const widgets = mode === 'resize' ? resizeBy(page.widgets, wid, delta[0], delta[1]) : moveBy(page.widgets, wid, delta[0], delta[1]);
  const after = widgets.find((w) => w.id === wid);
  if (!after || !before || ['x', 'y', 'w', 'h'].every((k) => after[k] === before[k])) return true;
  saveLayout(ctx, S, replaceFree(d, widgets), ctx.t(mode === 'resize' ? 'dash.undo.size' : 'dash.undo.move'));
  focusIn(S, `[data-w="${wid}"] ${sel}`);
  const title = S.item(ctx, after.type)?.title || after.type;
  ctx.announce(ctx.t(mode === 'resize' ? 'lay.free.resized' : 'lay.free.moved', { title, x: after.x + 1, y: after.y + 1, w: after.w, h: after.h }));
  return true;
}
/** Disposition où la vue active prend ces panneaux placés (grille libre). */
export function replaceFree(d, widgets) {
  const n = JSON.parse(JSON.stringify(d));
  const p = activePage(n);
  if (p) p.widgets = widgets;
  return n;
}

/** Glisser-déposer d'une surface (une fois par surface). */
const dragReady = new Set();
export function installLayoutDrag(S) {
  if (dragReady.has(S.key)) return;
  dragReady.add(S.key);
  installDrag((wid, to) => {
    const ctx = app.ctx();
    const d = layoutOf(ctx, S);
    if (!d) return;
    saveLayout(ctx, S, moveWidget(d, wid, to), ctx.t('dash.undo.move'));
    ctx.announce(ctx.t('dash.moved', { pos: to + 1, n: activePage(d).widgets.length }));
  }, (grid) => grid.matches(S.root));
}

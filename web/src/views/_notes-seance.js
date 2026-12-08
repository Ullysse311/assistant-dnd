/* Notes de séance modifiables (2.11) : corriger après coup le résumé d'une soirée et les lignes de son fil.
   - Résumé : dans la Chronologie (bouton « Corriger le résumé » sur chaque soirée), ouvert aussi depuis « Précédemment… »
     (#/c/<cid>/chronologie?corriger=<id>). Le serveur fait suivre data.recap (services/entries.js) ; l'historique des
     versions de l'entrée garde chaque état, avec qui l'a changé.
   - Lignes du fil : chacun corrige les siennes, le MJ celles du groupe (droits du serveur : canWrite de l'entrée), dans
     la Chronologie et dans le fil de la soirée en cours. Le type de la ligne et sa visibilité ne changent pas.
   Un seul éditeur ouvert à la fois : ctx.ui.nsEdit = { kind: 'sum' | 'line', id, version }. La version est celle du
   texte montré à l'ouverture : si quelqu'un d'autre l'a changé entre-temps, le serveur refuse (409), le texte saisi
   reste là, et un second « Enregistrer » remplace sa version (qui reste dans l'historique de l'entrée). */
import { titleFrom } from './_wikilib.js';

const archived = (ctx) => !!ctx.campaign?.archivedAt;
/** Peut corriger cette entrée (résumé ou ligne) : droit du serveur, pas invité, campagne pas archivée, ligne réelle. */
export function canFix(ctx, e) {
  if (!e || !e.canWrite || ctx.role === 'guest' || archived(ctx)) return false;
  return !e.pending && !String(e.id).startsWith('tmp-') && (e.type === 'session' || e.type === 'event');
}
export const editing = (ctx, kind, id) => ctx.ui.nsEdit?.kind === kind && ctx.ui.nsEdit?.id === id;

/** Une ligne corrigée après coup (au moins une seconde après son écriture) : « modifiée ». */
export function editedMark(ctx, e) {
  const a = Date.parse(e?.createdAt || ''); const b = Date.parse(e?.updatedAt || '');
  return e?.type === 'event' && a && b && b - a > 1000 ? ` · <span class="ns-edited" data-key="edited">${ctx.th('ns.edited')}</span>` : '';
}

export function lineButton(ctx, e) {
  if (!canFix(ctx, e) || editing(ctx, 'line', e.id)) return '';
  return `<button type="button" class="iconbtn sm" data-a="ns-line-edit" data-id="${ctx.esc(e.id)}" data-version="${Number(e.version) || ''}" aria-label="${ctx.th('ns.line.edit')}" title="${ctx.th('ns.line.edit')}">${ctx.icon('edit')}</button>`;
}

function editor(ctx, { form, id, label, value, rows, max, hint }) {
  const { esc, th, icon } = ctx;
  const busy = !!ctx.ui.nsBusy;
  return `<form class="ns-form" data-form="${form}" data-id="${esc(id)}" data-key="ns-${form}-${esc(id)}" novalidate>
    <label class="wk-lbl" for="ns-${esc(id)}">${esc(label)}</label>
    <textarea id="ns-${esc(id)}" name="body" rows="${rows}" maxlength="${max}" data-keep="1"${hint ? ` aria-describedby="ns-h-${esc(id)}"` : ''}>${esc(value)}</textarea>
    ${hint ? `<p class="hint" id="ns-h-${esc(id)}">${hint}</p>` : ''}
    ${ctx.ui.nsError ? `<p class="bad small" role="alert">${esc(ctx.ui.nsError)}</p>` : ''}
    <div class="row end"><button type="button" class="btn ghost" data-a="ns-cancel">${th('ui.cancel')}</button>
      <button type="submit" class="btn primary"${busy ? ' disabled aria-busy="true"' : ''}>${icon('check')}<span>${th('ui.save')}</span></button></div>
  </form>`;
}

/** Éditeur d'une ligne du fil, à la place de son texte. */
export function lineEditor(ctx, e) {
  return editor(ctx, { form: 'ns-line-save', id: e.id, label: ctx.t('ns.line.label'), value: e.body || e.title || '', rows: 3, max: 5000 });
}

/** Bouton « Corriger le résumé » d'une soirée (ou « Écrire le résumé » s'il n'y en a pas). */
export function summaryButton(ctx, s, { has = true } = {}) {
  if (!canFix(ctx, s) || editing(ctx, 'sum', s.id)) return '';
  return `<button type="button" class="btn ghost sm" data-a="ns-sum-edit" data-id="${ctx.esc(s.id)}" data-version="${Number(s.version) || ''}">${ctx.icon('edit')}<span>${ctx.th(has ? 'ns.sum.edit' : 'wiki.chrono.writeRecap')}</span></button>`;
}
/** Éditeur du résumé d'une soirée ; le lien vers la page de l'entrée mène à son historique. */
export function summaryEditor(ctx, s, text, historyHref) {
  const hint = `${ctx.th('ns.sum.hint')}${historyHref ? ` <a href="${ctx.esc(historyHref)}">${ctx.th('ns.sum.history')}</a>` : ''}`;
  return editor(ctx, { form: 'ns-sum-save', id: s.id, label: ctx.t('ns.sum.label', { title: s.title || '' }), value: text, rows: 12, max: 100000, hint });
}

/** Ouvre l'éditeur et y place le curseur (fin du texte). */
export function open(ctx, kind, id, version) {
  ctx.set({ nsEdit: { kind, id, version: Number(version) || null }, nsError: '', nsBusy: false });
  setTimeout(() => {
    const ta = document.getElementById('ns-' + id);
    if (!ta) return;
    ta.focus({ preventScroll: true });
    ta.setSelectionRange?.(ta.value.length, ta.value.length);
    ta.scrollIntoView?.({ block: 'nearest' });
  }, 30);
}

/** Entrée à corriger, relue si l'éditeur ne connaît pas encore sa version. */
async function current(ctx, id) {
  try { return await ctx.api.get(ctx.path(`/entries/${id}`)); } catch (e) { return null; }
}

async function save(ctx, form, values, kind) {
  const id = form.dataset.id;
  const ta = form.querySelector('[name="body"]');
  const body = String(ta?.value ?? values.body ?? '');
  if (kind === 'line' && !body.trim()) { ctx.set({ nsError: ctx.t('ns.line.empty') }); ta?.focus(); return; }
  const ed = ctx.ui.nsEdit?.id === id ? ctx.ui.nsEdit : null;
  if (ed && !ed.retry && ta && body === ta.defaultValue) { ctx.set({ nsEdit: null, nsError: '' }); return; } // rien de changé
  let version = ed?.version;
  if (!version) {
    const base = await current(ctx, id);
    if (!base) { ctx.set({ nsEdit: null }); ctx.toast(ctx.t('ns.gone'), { type: 'warn' }); invalidate(ctx); return; }
    version = base.version;
  }
  const patch = kind === 'line' ? { body, title: titleFrom(body, 120) || ctx.t('ns.line.label') } : { body };
  ctx.set({ nsBusy: true, nsError: '' });
  try {
    await ctx.api.patch(ctx.path(`/entries/${id}`), { ...patch, ifVersion: version }, { queue: false });
  } catch (e) {
    // quelqu'un d'autre l'a changée entre-temps : le texte saisi reste, on prévient ; « Enregistrer » à nouveau remplace
    // sa version (gardée dans l'historique), « Annuler » garde la sienne
    if (e.status === 409 && e.current?.version && ed) { ed.version = e.current.version; ed.retry = true; }
    ctx.set({ nsBusy: false, nsError: e.status === 409 ? ctx.t('ns.conflict') : e.status === 404 ? ctx.t('ns.gone') : e.offline ? ctx.t('wiki.edit.offline') : e.message });
    return;
  }
  ctx.ui.nsBusy = false;
  ctx.set({ nsEdit: null });
  invalidate(ctx);
  ctx.toast(ctx.t(kind === 'line' ? 'ns.line.saved' : 'ns.sum.saved'), { type: 'ok' });
  // 3.0 (UX6) : la correction s'annule (texte d'avant) et se rétablit ; l'entrée est relue avant d'écrire
  const prev = ta?.defaultValue;
  if (prev === undefined || prev === body) return;
  const put = (b) => async () => {
    const cur = await current(ctx, id);
    if (!cur) return;
    await ctx.api.patch(ctx.path(`/entries/${id}`), { ...(kind === 'line' ? { body: b, title: titleFrom(b, 120) || ctx.t('ns.line.label') } : { body: b }), ifVersion: cur.version }, { queue: false });
    invalidate(ctx);
  };
  ctx.pushUndo(ctx.t(kind === 'line' ? 'ns.undo.line' : 'ns.undo.sum'), put(prev), { redo: put(body) });
}

/** Après une correction : listes des soirées, fils (Chronologie, soirée en cours) et pages d'entrée se rechargent. */
function invalidate(ctx) {
  ctx.store.invalidate(ctx.path('/entries'));
  ctx.store.invalidate(ctx.path('/sessions'));
}

/** Actions et formulaires à étaler dans une vue (Chronologie, « Ce soir »). */
export const ACTIONS = {
  'ns-line-edit': (el, ctx) => open(ctx, 'line', el.dataset.id, el.dataset.version),
  'ns-sum-edit': (el, ctx) => open(ctx, 'sum', el.dataset.id, el.dataset.version),
  'ns-cancel': (el, ctx) => ctx.set({ nsEdit: null, nsError: '', nsBusy: false }),
};
export const FORMS = {
  'ns-line-save': (form, ctx, values) => save(ctx, form, values, 'line'),
  'ns-sum-save': (form, ctx, values) => save(ctx, form, values, 'sum'),
};

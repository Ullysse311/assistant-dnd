/* Corbeille unique de la campagne (3.0, UX6 « Annuler partout », chantier palette-annuler) : GET …/trash. Ce que j'ai
   supprimé (pages du wiki, notes, objets, cartes, rencontres, tables…, et ce que le MJ a masqué parmi mes publications),
   et pour un MJ ce qui était montré au groupe ; restaurable 30 jours, puis effacé par le serveur (tâche de nuit). Les
   droits sont ceux du serveur (server/services/corbeille.js) : la vue montre les boutons qu'il permet (canRestore,
   canPurge). Restaurer pousse son annulation dans la pile commune (remettre à la corbeille), et se rétablit.
   Ancienne adresse : #/c/<cid>/wiki?trash=1 (corbeille du wiki) y mène. Les actions gardent les noms de l'ancienne
   corbeille du wiki (wk-restore, wk-purge) : les scénarios s'y accrochent. */
import * as W from './_wiki.js';
import { videHtml } from './_vide.js';

export const lazy = { id: 'corbeille', scope: 'campaign', title: 'trash.title', icon: 'trash', nav: false, roles: ['gm', 'player'] };

const trashKey = (ctx) => ctx.path('/trash?limit=200');
const entriesPath = (ctx, id) => ctx.path(`/entries/${encodeURIComponent(id)}`);
const DAY = 86400000;

/** Jours qui restent avant l'effacement (au moins 0). */
export function daysLeft(expiresAt, at = Date.now()) {
  const ms = Date.parse(expiresAt) - at;
  return Number.isFinite(ms) ? Math.max(0, Math.ceil(ms / DAY)) : 0;
}

function itemHtml(ctx, e) {
  const { esc, icon, th } = ctx;
  const n = daysLeft(e.expiresAt);
  const who = !e.mine ? th('trash.byOwner', { name: e.ownerName || '?' }) : e.hiddenByGm ? th('trash.hiddenBy', { name: e.deletedByName || '?' }) : '';
  const meta = [esc(W.typeLabel(e.type)), th('wiki.trash.when', { when: ctx.fmtRel(e.deletedAt) }), who, n <= 1 ? th('trash.lastDay') : th('trash.left', { n })].filter(Boolean).join(' · ');
  const title = esc(e.title || ctx.t('wiki.untitled'));
  return `<li class="tr-item" data-key="t-${esc(e.id)}"><span class="tr-i" aria-hidden="true">${icon(W.typeIcon(e.type))}</span><span class="grow"><span class="t">${title}</span>
    ${e.excerpt ? `<span class="s tr-ex">${esc(e.excerpt)}</span>` : ''}<span class="small muted">${meta}</span></span>
    <span class="row nowrap tr-a">${e.canRestore ? `<button type="button" class="btn sm" data-a="wk-restore" data-id="${esc(e.id)}" aria-label="${th('trash.restoreOne', { title: e.title || ctx.t('wiki.untitled') })}">${icon('restore')}<span>${th('wiki.restore')}</span></button>` : ''}
    ${e.canPurge ? `<button type="button" class="btn ghost danger sm" data-a="wk-purge" data-id="${esc(e.id)}" aria-label="${th('wiki.purgeOne', { title: e.title || ctx.t('wiki.untitled') })}">${icon('trash')}</button>` : ''}</span></li>`;
}

export default {
  ...lazy,
  // relue à chaque entrée dans l'écran (une suppression faite ailleurs y apparaît tout de suite)
  onEnter(ctx) { ctx.store.invalidate(trashKey(ctx), { exact: true }); },
  render(ctx) {
    const { th, icon } = ctx;
    const head = `<header class="view-h" data-key="head"><div><h1>${th('trash.title')}</h1><p>${th(W.isGm(ctx) ? 'trash.introGm' : ctx.campaign?.settings?.tenue === 'joueurs' ? 'rv.trash.intro' : 'trash.intro')}</p></div></header>`;
    if (!W.canCreate(ctx) && !ctx.campaign?.archivedAt) return head + videHtml({ texte: ctx.t('wiki.trash.empty'), sujet: 'notes' });
    const q = ctx.use(trashKey(ctx));
    if (q.loading) return head + W.skelCards(2);
    if (q.error) return head + W.errHtml(ctx, q.error, ctx.path('/trash'));
    const items = q.data?.items || [];
    if (!items.length) return head + videHtml({ texte: ctx.t('wiki.trash.empty'), exemple: ctx.t('trash.emptyEx'), sujet: 'notes' });
    const mine = items.filter((e) => e.mine);
    const others = items.filter((e) => !e.mine);
    const section = (id, title, list) => (list.length ? `<section class="tr-sec" aria-labelledby="tr-h-${id}" data-key="sec-${id}"><h2 class="wk-h3" id="tr-h-${id}">${title} <span class="pill line">${list.length}</span></h2>
      <ul class="list card tr-list" data-key="trash-${id}">${list.map((e) => itemHtml(ctx, e)).join('')}</ul></section>` : '');
    const emptyMine = mine.length && W.canCreate(ctx) ? `<div class="row tr-tools" data-key="tools"><button type="button" class="btn ghost danger sm" data-a="tr-empty">${icon('trash')}<span>${th('trash.emptyMine')}</span></button></div>` : '';
    return `${head}<p class="small muted" data-key="keep">${icon('clock')} ${th('trash.keep', { n: q.data?.keepDays || 30 })}</p>${emptyMine}
      ${section('mine', th('trash.mine'), mine)}${section('group', th('trash.group'), others)}`;
  },
  actions: {
    ...W.SHARED_ACTIONS,
    'wk-restore': async (el, ctx) => {
      const id = el.dataset.id;
      const item = (ctx.store.get(trashKey(ctx))?.items || []).find((x) => x.id === id);
      const r = await ctx.api.post(ctx.path(`/trash/${encodeURIComponent(id)}/restore`), {}, { queue: false });
      W.afterWrite(ctx);
      ctx.store.invalidate(ctx.path('/trash'));
      const label = ctx.t('trash.restored', { title: r?.title || item?.title || '' });
      // annuler = remettre à la corbeille ; rétablir = restaurer de nouveau
      const again = async () => { await ctx.api.post(ctx.path(`/trash/${encodeURIComponent(id)}/restore`), {}, { queue: false }); W.afterWrite(ctx); ctx.store.invalidate(ctx.path('/trash')); };
      ctx.pushUndo(label, async () => { await ctx.api.del(entriesPath(ctx, id), { queue: false }); W.afterWrite(ctx); ctx.store.invalidate(ctx.path('/trash')); }, { redo: again });
      ctx.toast(label, { type: 'ok' });
    },
    'wk-purge': async (el, ctx) => {
      if (!(await ctx.confirm(ctx.t('espace.trash.purgeQ'), { danger: true, ok: ctx.t('espace.trash.purge') }))) return;
      await ctx.api.del(ctx.path(`/trash/${encodeURIComponent(el.dataset.id)}`), { queue: false });
      ctx.store.invalidate(ctx.path('/trash'));
      W.afterWrite(ctx);
      ctx.toast(ctx.t('espace.trash.purged'));
    },
    'tr-empty': async (el, ctx) => {
      if (!(await ctx.confirm(ctx.t('trash.emptyQ'), { danger: true, ok: ctx.t('trash.emptyMine') }))) return;
      const r = await ctx.api.post(ctx.path('/trash/empty'), { confirm: true }, { queue: false });
      ctx.store.invalidate(ctx.path('/trash'));
      W.afterWrite(ctx);
      ctx.toast(ctx.t('trash.emptied', { n: r?.purged || 0 }));
    },
  },
};

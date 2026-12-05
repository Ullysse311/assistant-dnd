/* Fiches précises de la version de règles masquées par le MJ (settings.hiddenRefs) : bouton « Masquer pour la
   campagne » / « Ré-afficher » d'une fiche du compendium (regles.js) et liste des fiches masquées dans Réglages →
   Campagne → Contenu maison (_maison.js). Le serveur valide et applique (services/homebrew.js : MJ seulement) ;
   la logique pure est dans _masquer-logic.js. */
import { hiddenRefs } from '../core/ruleset.js';
import { useRefData, buildIndex } from './_outils.js';
import { hiddenList, hiddenCount } from './_masquer-logic.js';
import { PRIORITY } from './_peek-logic.js';

/** Réglage reçu du serveur : la campagne en cache le reprend (rendu suivant : listes, info-bulles, compendium). */
function applySettings(ctx, hiddenRefsValue) {
  const cur = ctx.store.get(ctx.path('')) || ctx.campaign || {};
  ctx.store.set(ctx.path(''), { ...cur, settings: { ...(cur.settings || {}), hiddenRefs: hiddenRefsValue } });
  ctx.store.invalidate(ctx.path('/reference'));
  ctx.store.invalidate(ctx.path('/search'));
}

/** Masquer (on) ou ré-afficher une fiche ; « Annuler » dans le message. */
export async function toggleHidden(ctx, kind, id, on, name = id) {
  const res = await ctx.api.put(ctx.path(`/reference/${encodeURIComponent(kind)}/${encodeURIComponent(id)}/hidden`), { hidden: !!on }, { queue: false });
  applySettings(ctx, res.hiddenRefs);
  ctx.announce?.(ctx.t(on ? 'hid.done' : 'hid.undone', { name }));
  ctx.toast(ctx.t(on ? 'hid.done' : 'hid.undone', { name }), { type: 'ok', action: { label: ctx.t('hid.undo'), run: () => toggleHidden(ctx, kind, id, !on, name) } });
}

/** Panneau du MJ : fiches masquées (nom, lien vers la fiche, « Ré-afficher »), « Tout ré-afficher ». */
export function hiddenPanel(ctx) {
  const { th, esc, icon } = ctx;
  const map = hiddenRefs();
  const n = hiddenCount(map);
  const head = `<legend>${th('hid.title')}</legend><p class="hint">${th('hid.hint')}</p>`;
  if (!n) return `<fieldset class="field full hid-set" data-key="hid-set">${head}<p class="muted small" data-key="hid-none">${th('hid.none')}</p></fieldset>`;
  const raw = useRefData(ctx, 'srd-index.json');
  const cls = useRefData(ctx, 'srd-classes.json');
  const rows = raw.data ? buildIndex(raw.data, cls.data) : [];
  const list = hiddenList(map, rows, { order: PRIORITY, lang: ctx.lang });
  const li = (x) => `<li data-key="hid-${esc(x.kind)}-${esc(x.id)}"><span class="grow"><span class="t">${x.known ? `<a href="${esc(ctx.href({ cid: ctx.cid, view: 'regles', id: x.kind, rest: [x.id] }))}">${ctx.srdTerm({ n: x.en, fr: x.fr }, { bold: false })}</a>` : `<code>${esc(x.id)}</code>`}</span>
      <span class="s">${esc(ctx.t('outils.srd.k.' + x.kind))}${x.known ? '' : ` · ${esc(ctx.t('hid.unknown'))}`}</span></span>
    <button type="button" class="btn sm" data-a="hid-show" data-kind="${esc(x.kind)}" data-id="${esc(x.id)}" data-name="${esc(ctx.lang === 'fr' && x.fr ? x.fr : x.en)}">${icon('eye')}<span>${th('hid.show')}</span></button></li>`;
  return `<fieldset class="field full hid-set" data-key="hid-set">${head}
    <ul class="list hid-list" aria-label="${th('hid.count', { n })}">${list.map(li).join('')}</ul>
    ${n > 1 ? `<div class="row"><button type="button" class="btn sm ghost" data-a="hid-clear">${icon('eye')}<span>${th('hid.clear', { n })}</span></button></div>` : ''}</fieldset>`;
}

export const hiddenActions = {
  'hid-show': (el, ctx) => toggleHidden(ctx, el.dataset.kind, el.dataset.id, false, el.dataset.name),
  'hid-clear': async (el, ctx) => {
    const n = hiddenCount(hiddenRefs());
    if (!n || !(await ctx.confirm(ctx.t('hid.clearQ', { n }), { ok: ctx.t('hid.clearOk') }))) return;
    const prev = ctx.campaign?.settings?.hiddenRefs || {};
    const res = await ctx.api.patch(ctx.path(''), { settings: { hiddenRefs: {} } }, { queue: false });
    applySettings(ctx, res?.settings?.hiddenRefs || {});
    ctx.toast(ctx.t('hid.cleared', { n }), {
      type: 'ok',
      action: { label: ctx.t('hid.undo'), run: async () => { const r = await ctx.api.patch(ctx.path(''), { settings: { hiddenRefs: prev } }, { queue: false }); applySettings(ctx, r?.settings?.hiddenRefs || prev); } },
    });
  },
};

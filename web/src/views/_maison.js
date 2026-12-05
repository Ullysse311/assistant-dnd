/* Contenu maison de la campagne (version de règles personnalisée) : panneau du MJ dans Réglages → Campagne.
   Liste par genre, création et modification par formulaire (champs du genre), brouillon ou publié, suppression,
   import et export d'un fichier JSON, et « contenu maison seulement » par genre (settings.homebrewOnly).
   Le serveur valide tout (services/homebrew.js) ; ici, seulement la saisie. */
import { HB_KINDS, SCHOOLS, RARITIES, SIZES, CRS, ITEM_CATS, toForm, fromForm, readImport } from './_maison-logic.js';

const KEY = (ctx) => ctx.path('/homebrew');
const ABIL = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

/** Champs du formulaire d'un genre (après nom, nom français ; description et publication à la fin). */
function kindFields(ctx, kind, v) {
  const { t } = ctx;
  const F = (id, o = {}) => ({ id, label: t(`hb.f.${id}`), value: v[id], ...o });
  const blocks = (id) => F(id, { type: 'textarea', rows: 4, full: true, hint: t('hb.blocksHint') });
  switch (kind) {
    case 'sort': return [F('lvl', { type: 'select', options: Array.from({ length: 10 }, (_, i) => [String(i), i ? t('outils.srd.level', { n: i }) : t('outils.srd.cantrip')]) }),
      F('sch', { type: 'select', options: SCHOOLS.map(([en, fr]) => [en, ctx.lang === 'en' ? en : fr]) }), F('ct', { maxlength: 160 }), F('rng', { maxlength: 80 }), F('cmp', { maxlength: 20 }), F('mat', { maxlength: 300 }),
      F('dur', { maxlength: 80 }), F('cls', { maxlength: 300, hint: t('hb.listHint') }), F('conc', { type: 'checkbox' }), F('rit', { type: 'checkbox' }), F('hl', { type: 'textarea', rows: 2, full: true })];
    case 'monstre': return [F('sz', { type: 'select', options: SIZES }), F('ty', { maxlength: 60 }), F('al', { maxlength: 60 }), F('ac', { type: 'number', min: 0, max: 50 }), F('hp', { type: 'number', min: 1, max: 10000 }),
      F('hd', { maxlength: 40 }), F('spd', { maxlength: 160 }), F('cr', { type: 'select', options: CRS }), ...ABIL.map((a) => F(a, { type: 'number', min: 1, max: 30 })),
      F('sv', { maxlength: 300 }), F('sk', { maxlength: 300 }), F('sen', { maxlength: 300 }), F('lng', { maxlength: 300 }), F('res', { maxlength: 300 }), F('imm', { maxlength: 300 }), F('ci', { maxlength: 300 }), F('vul', { maxlength: 300 }),
      blocks('tr'), blocks('ac_'), blocks('ba'), blocks('re'), blocks('la')];
    case 'objet': return [F('cat', { type: 'select', options: ITEM_CATS }), F('rar', { type: 'select', options: RARITIES.map(([en, fr]) => [en, ctx.lang === 'en' ? en : fr]) }), F('att', { type: 'checkbox' })];
    case 'equipement': return [F('cat', { maxlength: 200, hint: t('hb.listHint') }), F('q', { type: 'number', min: 0, step: 'any' }), F('u', { type: 'select', options: ['cp', 'sp', 'ep', 'gp', 'pp'] }), F('w', { type: 'number', min: 0, step: 'any' }),
      F('dmg', { maxlength: 60 }), F('pr', { maxlength: 300, hint: t('hb.listHint') }), F('rg', { maxlength: 20 }), F('ca', { maxlength: 60 })];
    case 'classe': return [F('hd', { type: 'select', options: ['6', '8', '10', '12'] }), F('f', { type: 'textarea', rows: 6, full: true, hint: t('hb.featHint') })];
    case 'sousclasse': return [F('cls', { maxlength: 60 }), F('sum', { maxlength: 200 }), F('f', { type: 'textarea', rows: 6, full: true, hint: t('hb.featHint') })];
    case 'don': return [F('ty', { maxlength: 40 }), F('pre', { maxlength: 200 })];
    case 'espece': return [F('sz', { type: 'select', options: SIZES }), F('spd', { type: 'number', min: 0, max: 200 }), blocks('tr')];
    case 'historique': return [blocks('tr')];
    case 'regle': return [F('tag', { maxlength: 80 })];
    default: return [];
  }
}

/** Formulaire complet d'une fiche ; résout la fiche au format SRD et la publication, ou null. */
async function editForm(ctx, kind, rec = null) {
  const { t } = ctx;
  const v = { ...toForm(kind, rec?.data || {}), published: rec ? rec.published : true };
  const fields = [
    { id: 'n', label: t('hb.f.n'), value: v.n, required: true, maxlength: 120, autofocus: true },
    { id: 'fr', label: t('hb.f.fr'), value: v.fr, maxlength: 120 },
    ...kindFields(ctx, kind, v),
    { id: 'd', label: t('hb.f.d'), value: v.d, type: 'textarea', rows: 6, full: true, hint: t('hb.mdHint') },
    { id: 'published', label: t('hb.f.published'), value: v.published, type: 'checkbox', full: true, hint: t('hb.publishedHint') },
  ];
  const out = await ctx.form({ title: t(rec ? 'hb.editT' : 'hb.newT', { kind: t('outils.srd.k.' + kind) }), fields, ok: t('ui.save'), wide: true });
  return out ? { data: fromForm(kind, out), published: !!out.published } : null;
}

/** Panneau « Contenu maison » (MJ). */
export function maisonPanel(ctx) {
  const { th, esc, icon, t } = ctx;
  const q = ctx.use(KEY(ctx));
  if (q.loading) return '<span class="skel"></span>';
  if (q.error) return `<p class="bad">${esc(q.error.message)}</p>`;
  const items = q.data?.items || [];
  const only = new Set(ctx.campaign?.settings?.homebrewOnly || []);
  const byKind = HB_KINDS.map((k) => [k, items.filter((x) => x.kind === k)]).filter(([, l]) => l.length);
  const listHtml = byKind.length ? byKind.map(([k, l]) => `<h4 class="ou-h4" data-key="hbk-${k}">${th('outils.srd.k.' + k)} <span class="muted small">(${ctx.fmtNum(l.length)})</span></h4>
    <ul class="list hb-list">${l.map((x) => `<li data-key="hb-${esc(x.id)}"><span class="grow"><span class="t">${ctx.srdTerm({ n: x.data.n, fr: x.data.fr }, { bold: false })}</span>${x.published ? '' : ` <span class="pill warn">${th('hb.draft')}</span>`}</span>
      <a class="btn sm ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'regles', id: x.kind, rest: [x.ref] }))}">${icon('book')}<span>${th('hb.see')}</span></a>
      <button type="button" class="btn sm" data-a="hb-edit" data-id="${esc(x.id)}">${icon('edit')}<span>${th('hb.edit')}</span></button>
      <button type="button" class="btn sm ghost" data-a="hb-del" data-id="${esc(x.id)}" data-name="${esc(x.data.n)}" aria-label="${esc(t('hb.delA', { name: x.data.n }))}">${icon('trash')}</button></li>`).join('')}</ul>`).join('')
    : `<p class="muted">${th('hb.none')}</p>`;
  const onlyHtml = `<fieldset class="field full hb-only" data-key="hb-only"><legend>${th('hb.onlyTitle')}</legend><p class="hint">${th('hb.onlyHint')}</p>
    <div class="chips">${HB_KINDS.map((k) => `<label class="chip check-chip"><input type="checkbox" data-a="hb-only" value="${k}"${only.has(k) ? ' checked' : ''}><span>${th('outils.srd.k.' + k)}</span></label>`).join('')}</div></fieldset>`;
  return `<p class="hint">${th('hb.intro')}</p>
    <div class="row wrap" data-key="hb-actions"><button type="button" class="btn primary" data-a="hb-new">${icon('plus')}<span>${th('hb.new')}</span></button>
      <label class="btn"><input type="file" accept="application/json,.json" data-a="hb-import" class="sr">${icon('mjUpload')}<span>${th('hb.import')}</span></label>
      <a class="btn ghost" href="${esc(ctx.path('/homebrew/export'))}" download="contenu-maison.json">${icon('mjDownload')}<span>${th('hb.export')}</span></a></div>
    ${listHtml}${onlyHtml}`;
}

const refresh = (ctx) => { ctx.store.invalidate(KEY(ctx)); ctx.store.invalidate(ctx.path('/reference')); };

export const maisonActions = {
  'hb-new': async (el, ctx) => {
    const { t } = ctx;
    const pick = await ctx.form({ title: t('hb.newKindT'), fields: [{ id: 'kind', label: t('hb.f.kind'), type: 'select', value: 'sort', options: HB_KINDS.map((k) => [k, t('outils.srd.k.' + k)]) }], ok: t('hb.next') });
    if (!pick?.kind || !HB_KINDS.includes(pick.kind)) return;
    const r = await editForm(ctx, pick.kind);
    if (!r) return;
    const res = await ctx.api.post(KEY(ctx), { kind: pick.kind, ...r }, { queue: false });
    refresh(ctx);
    ctx.toast(t('hb.created', { name: res.data.n }), { type: 'ok' });
  },
  'hb-edit': async (el, ctx) => {
    const rec = (ctx.store.get(KEY(ctx))?.items || []).find((x) => x.id === el.dataset.id);
    if (!rec) return;
    const r = await editForm(ctx, rec.kind, rec);
    if (!r) return;
    await ctx.api.patch(ctx.path(`/homebrew/${rec.id}`), { ...r, ifVersion: rec.version }, { queue: false });
    refresh(ctx);
    ctx.toast(ctx.t('hb.saved', { name: r.data.n }), { type: 'ok' });
  },
  'hb-del': async (el, ctx) => {
    if (!(await ctx.confirm(ctx.t('hb.delQ', { name: el.dataset.name }), { careful: true, ok: ctx.t('hb.delOk') }))) return;
    await ctx.api.del(ctx.path(`/homebrew/${el.dataset.id}`), { queue: false });
    refresh(ctx);
    ctx.toast(ctx.t('hb.deleted', { name: el.dataset.name }));
  },
  'hb-import': async (el, ctx) => {
    const file = el.files?.[0];
    el.value = '';
    if (!file) return;
    let items;
    try { items = readImport(await file.text()); } catch (e) { ctx.toast(ctx.t(e.code === 'json' ? 'hb.importJson' : 'hb.importFormat'), { type: 'bad' }); return; }
    const choice = await ctx.form({ title: ctx.t('hb.importT', { n: items.length }), fields: [{ id: 'mode', label: ctx.t('hb.importMode'), type: 'seg', value: 'add', options: [['add', ctx.t('hb.mode.add')], ['replace', ctx.t('hb.mode.replace')]] }], ok: ctx.t('hb.import') });
    if (!choice) return;
    const res = await ctx.api.post(ctx.path('/homebrew/import'), { items, mode: choice.mode === 'replace' ? 'replace' : 'add' }, { queue: false });
    refresh(ctx);
    ctx.toast(ctx.t('hb.imported', { created: res.created, replaced: res.replaced }), { type: 'ok' });
  },
  'hb-only': async (el, ctx) => {
    const boxes = [...document.querySelectorAll('input[data-a="hb-only"]')];
    const homebrewOnly = boxes.filter((b) => b.checked).map((b) => b.value).filter((k) => HB_KINDS.includes(k));
    const res = await ctx.api.patch(ctx.path(''), { settings: { homebrewOnly } }, { queue: false });
    ctx.store.set(ctx.path(''), { ...(ctx.campaign || {}), ...res });
    refresh(ctx);
    ctx.toast(ctx.t('hb.onlySaved'), { type: 'ok' });
  },
};

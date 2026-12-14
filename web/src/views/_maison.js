/* Contenu maison de la campagne (version de règles personnalisée) : panneau du MJ dans Réglages → Campagne.
   Liste par genre, création et modification par formulaire (champs du genre), brouillon ou publié, suppression,
   import et export d'un fichier JSON, « contenu maison seulement » par genre (settings.homebrewOnly), fiches précises
   de la version masquées (settings.hiddenRefs, _masquer.js), et collage d'un bloc de texte (monstre ou sort,
   _coller-logic.js) qui remplit le formulaire à vérifier.
   Le serveur valide tout (services/homebrew.js) ; ici, seulement la saisie. */
import { sendButton } from './_bibliotheque.js'; // 3.2 (MJ6) : monstre et objet maison → bibliothèque du MJ
import { HB_KINDS, SCHOOLS, RARITIES, SIZES, CRS, ITEM_CATS, toForm, fromForm, readImport, tradToForm, tradFromForm, TRAD_FORM_LIST } from './_maison-logic.js';
import { parseBlock, formKeys, IMPORTANT, MAX_PASTE } from './_coller-logic.js';
import { hiddenPanel } from './_masquer.js';
import { CLASS_LIST, ABILITIES } from '../../../shared/rules/index.js';
import { atelierButton, atelierActions } from './_import.js'; // 4.0 (atelier-import) : atelier d'import (collage de plusieurs fiches)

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
    // 4.0 (atelier-import) : classe choisie dans la liste (le moteur s'en sert), ressources et sorts toujours préparés
    case 'sousclasse': return [F('cls', { type: 'select', label: t('ai.f.cls'), options: [['', '—'], ...CLASS_LIST.map((c) => [c.en, ctx.termText(c.en, c.fr)]), ...(v.cls && !CLASS_LIST.some((c) => c.en === v.cls) ? [[v.cls, v.cls]] : [])] }), F('sum', { maxlength: 200 }),
      F('f', { type: 'textarea', rows: 6, full: true, hint: t('hb.featHint') }),
      F('res', { type: 'textarea', rows: 3, full: true, label: t('ai.f.res'), hint: t('ai.f.resHint') }), F('sp', { type: 'textarea', rows: 3, full: true, label: t('ai.f.sp'), hint: t('ai.f.spHint') }),
      F('cast', { type: 'select', label: t('ai.f.cast'), options: [['', t('ai.f.castNone')], ['third', t('ai.f.castThird')], ['half', t('ai.f.castHalf')], ['full', t('ai.f.castFull')], ['pact', t('ai.f.castPact')]] }),
      F('ab', { type: 'select', label: t('ai.f.ab'), options: [['', '—'], ...ABIL.map((a) => [a, ctx.termText(ABILITIES.find((x) => x.id === a).en, ABILITIES.find((x) => x.id === a).fr)])] })];
    case 'don': return [F('ty', { maxlength: 40 }), F('pre', { maxlength: 200 })];
    case 'espece': return [F('sz', { type: 'select', options: SIZES }), F('spd', { type: 'number', min: 0, max: 200 }), blocks('tr')];
    case 'historique': return [blocks('tr')];
    case 'regle': return [F('tag', { maxlength: 80 })];
    default: return [];
  }
}

// ------------------------------------------------------------ collage d'un bloc de texte
const PASTABLE = ['monstre', 'sort'];
// 4.0 (atelier-import) : les champs propres à la sous-classe maison ont leur libellé (« res » d'un monstre = résistances)
const SUB_FIELDS = ['cls', 'res', 'sp', 'cast', 'ab'];
const fieldLabel = (ctx, k, kind) => (kind === 'sousclasse' && SUB_FIELDS.includes(k) ? ctx.t('ai.f.' + k) : k === 'ab' ? ctx.t('hbp.abilities') : ctx.t(`hb.f.${k}`));
/** Résumé d'une lecture : genre, langue, champs remplis, champs importants absents, lignes non reconnues. */
function reportHtml(ctx, r) {
  const { t, esc, icon } = ctx;
  const keys = r.found;
  const list = (ks) => ks.map((k) => fieldLabel(ctx, k, r.kind)).join(', ');
  const parts = [`<p><b>${esc(t('hbp.read', { kind: t('outils.srd.k.' + r.kind), lang: t('hbp.lang.' + r.lang) }))}</b> ${esc(keys.length ? t('hbp.found', { n: keys.length, list: list(keys) }) : t('hbp.nothing'))}</p>`];
  if (r.missing.length) parts.push(`<p data-hbp="missing">${esc(t('hbp.missing', { list: list(r.missing) }))}</p>`);
  if (r.unknown?.length) parts.push(`<p class="small">${esc(t('hbp.unread', { n: r.unknown.length, line: r.unknown[0].slice(0, 80) }))}</p>`);
  if (r.lang === 'fr') parts.push(`<p class="small">${esc(t('hbp.frNote.' + r.kind))}</p>`);
  parts.push(`<p class="small">${esc(t('hbp.check.' + r.kind))}</p>`);
  return `<div class="banner ${r.missing.length ? 'warn' : 'ok'} hbp-report" role="status" data-key="hbp-report">${icon(r.missing.length ? 'question' : 'check')}<div>${parts.join('')}</div></div>`;
}
/** Zone repliée « Coller un bloc de texte » en tête du formulaire d'un monstre ou d'un sort. */
function pasteBox(ctx) {
  const { th } = ctx;
  return `<details class="hbp-box" data-key="hbp-box"><summary>${th('hbp.box')}</summary>
    <label class="sr" for="hbp-text">${th('hbp.text')}</label><textarea id="hbp-text" rows="8" maxlength="${MAX_PASTE}" placeholder="${th('hbp.ph')}" spellcheck="false"></textarea>
    <div class="row wrap"><button type="button" class="btn" data-hbp="fill">${ctx.icon('copy')}<span>${th('hbp.fill')}</span></button></div>
    <div class="hbp-out" data-hbp="out" aria-live="polite"></div></details>`;
}
/** Marque les champs remplis (et les importants absents) ; la marque s'efface à la première saisie. */
function markFields(root, kind, r) {
  root.querySelectorAll('.hbp-filled, .hbp-missing').forEach((x) => x.classList.remove('hbp-filled', 'hbp-missing'));
  const wrap = (id) => root.querySelector(`[name="${id}"]`)?.closest('.field, .check');
  for (const id of formKeys(kind, r.found)) wrap(id)?.classList.add('hbp-filled');
  for (const id of formKeys(kind, r.missing.filter((k) => IMPORTANT[kind].includes(k)))) wrap(id)?.classList.add('hbp-missing');
}
/** Remplit les champs du formulaire avec ce qui a été lu (les autres champs gardent leur valeur). */
function fillForm(root, kind, r) {
  const v = toForm(kind, r.data);
  for (const id of formKeys(kind, r.found)) {
    const el = root.querySelector(`[name="${id}"]`);
    if (!el || v[id] === undefined) continue;
    if (el.type === 'checkbox') el.checked = !!v[id];
    else if (el.tagName === 'SELECT') { if ([...el.options].some((o) => o.value === String(v[id]))) el.value = String(v[id]); }
    else el.value = String(v[id] ?? '');
  }
}
function wirePaste(ctx, kind, sh, first) {
  const root = sh?.el || sh;
  if (!root) return;
  if (first) markFields(root, kind, first);
  root.addEventListener('input', (e) => { e.target.closest?.('.hbp-filled, .hbp-missing')?.classList.remove('hbp-filled', 'hbp-missing'); });
  root.querySelector('[data-hbp="fill"]')?.addEventListener('click', () => {
    const out = root.querySelector('[data-hbp="out"]');
    const text = root.querySelector('#hbp-text')?.value || '';
    const auto = parseBlock(text);
    if (auto.kind && auto.kind !== kind) { out.innerHTML = `<p class="banner warn" role="alert">${ctx.esc(ctx.t('hbp.mismatch', { kind: ctx.t('outils.srd.k.' + auto.kind) }))}</p>`; return; }
    const r = parseBlock(text, { kind });
    if (!r.kind || !r.found.length) { out.innerHTML = `<p class="banner warn" role="alert">${ctx.esc(ctx.t(r.error === 'empty' ? 'hbp.empty' : 'hbp.unknown'))}</p>`; return; }
    fillForm(root, kind, r);
    markFields(root, kind, r);
    out.innerHTML = reportHtml(ctx, r);
    ctx.announce?.(ctx.t('hbp.filled', { n: r.found.length }));
  });
}

/** Formulaire complet d'une fiche ; résout la fiche au format SRD et la publication, ou null. o.prefill : lecture d'un bloc collé. */
export async function editForm(ctx, kind, rec = null, { prefill = null, player = false, guide = false } = {}) {
  const { t } = ctx;
  const src = prefill ? prefill.data : rec?.data || {};
  const v = { ...toForm(kind, src), published: rec ? rec.published : true };
  // 4.2 (contenu-bilingue) : traduction de la fiche dans l'autre langue (vf : français, ven : anglais)
  const tv = tradToForm(kind, src);
  const lst = TRAD_FORM_LIST[kind];
  const fields = [
    { id: 'n', label: t('hb.f.n'), value: v.n, required: true, maxlength: 120, autofocus: true },
    { id: 'fr', label: t('hb.f.fr'), value: v.fr, maxlength: 120 },
    ...kindFields(ctx, kind, v),
    { id: 'd', label: t('hb.f.d'), value: v.d, type: 'textarea', rows: 6, full: true, hint: t('hb.mdHint') },
    { id: 'tl', label: t('cb.hb.lang'), type: 'select', value: tv.tl, options: [['', t('cb.hb.none')], ['fr', t('lang.fr')], ['en', t('lang.en')]], full: true, hint: t('cb.hb.hint') },
    { id: 'tn', label: t('cb.hb.n'), value: tv.tn, maxlength: 120 },
    { id: 'td', label: t('cb.hb.d'), value: tv.td, type: 'textarea', rows: 4, full: true },
    ...(kind === 'sort' ? [{ id: 'thl', label: t('cb.hb.hl'), value: tv.thl, type: 'textarea', rows: 2, full: true }] : []),
    ...(lst ? [{ id: 'tl2', label: t(lst === 'f' ? 'cb.hb.f' : 'cb.hb.tr'), value: tv.tl2, type: 'textarea', rows: 6, full: true, hint: t('cb.hb.listHint') }] : []),
    // 4.1 : la fiche d'un joueur est toujours publiée (le serveur l'impose), pas de case « publiée »
    ...(player ? [] : [{ id: 'published', label: t('hb.f.published'), value: v.published, type: 'checkbox', full: true, hint: t('hb.publishedHint') }]),
  ];
  const pastable = PASTABLE.includes(kind);
  // 4.1 (contenu manquant) : quelques mots pour remplir le formulaire sans connaître le format, selon le genre
  const help = guide ? `<p class="banner small mq-guide" data-key="mq-guide">${ctx.icon('spark')}<span>${ctx.th('mq.guide.' + kind)}</span></p>` : '';
  const intro = `${help}${prefill && (prefill.found?.length || prefill.missing?.length) ? reportHtml(ctx, prefill) : ''}${pastable ? pasteBox(ctx) : ''}`;
  const out = await ctx.form({ title: t(rec ? 'hb.editT' : 'hb.newT', { kind: t('outils.srd.k.' + kind) }), fields, ok: t('ui.save'), wide: true, intro, onMount: pastable ? (sh) => wirePaste(ctx, kind, sh, prefill) : undefined });
  if (!out) return null;
  const data = fromForm(kind, out);
  const tr = tradFromForm(kind, out, src);
  if (tr) data[tr.key] = tr.value;
  return { data, published: player ? true : !!out.published };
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
    <ul class="list hb-list">${l.map((x) => `<li data-key="hb-${esc(x.id)}"><span class="grow"><span class="t">${ctx.srdTerm({ n: x.data.n, fr: x.data.fr }, { bold: false })}</span>${x.published ? '' : ` <span class="pill warn">${th('hb.draft')}</span>`}${x.byName && x.createdBy !== ctx.me?.id ? ` <small class="muted" data-key="hb-by">${th('mq.by', { name: x.byName })}</small>` : ''}</span>
      <a class="btn sm ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'regles', id: x.kind, rest: [x.ref] }))}">${icon('book')}<span>${th('hb.see')}</span></a>
      <button type="button" class="btn sm" data-a="hb-edit" data-id="${esc(x.id)}">${icon('edit')}<span>${th('hb.edit')}</span></button>
      ${sendButton(ctx, x.kind, x.id, ctx.termText(x.data.n, x.data.fr))}
      <button type="button" class="btn sm ghost" data-a="hb-del" data-id="${esc(x.id)}" data-name="${esc(x.data.n)}" aria-label="${esc(t('hb.delA', { name: x.data.n }))}">${icon('trash')}</button></li>`).join('')}</ul>`).join('')
    : `<p class="muted">${th('hb.none')}</p>`;
  const onlyHtml = `<fieldset class="field full hb-only" data-key="hb-only"><legend>${th('hb.onlyTitle')}</legend><p class="hint">${th('hb.onlyHint')}</p>
    <div class="chips">${HB_KINDS.map((k) => `<label class="chip check-chip"><input type="checkbox" data-a="hb-only" value="${k}"${only.has(k) ? ' checked' : ''}><span>${th('outils.srd.k.' + k)}</span></label>`).join('')}</div></fieldset>`;
  // 4.1 : les joueurs ajoutent ce qui manque à leur personnage (settings.maisonJoueurs, oui par défaut)
  const playersHtml = `<label class="check full" data-key="hb-players"><input type="checkbox" data-a="hb-players"${ctx.campaign?.settings?.maisonJoueurs === false ? '' : ' checked'}><span>${th('mq.set.label')}<small class="hint">${th('mq.set.hint')}</small></span></label>`;
  return `<p class="hint">${th('hb.intro')}</p>
    <div class="row wrap" data-key="hb-actions"><button type="button" class="btn primary" data-a="hb-new">${icon('plus')}<span>${th('hb.new')}</span></button>
      ${atelierButton(ctx)}
      <button type="button" class="btn" data-a="hb-paste">${icon('copy')}<span>${th('hbp.paste')}</span></button>
      <label class="btn"><input type="file" accept="application/json,.json" data-a="hb-import" class="sr">${icon('mjUpload')}<span>${th('hb.import')}</span></label>
      <a class="btn ghost" href="${esc(ctx.path('/homebrew/export'))}" download="contenu-maison.json">${icon('mjDownload')}<span>${th('hb.export')}</span></a></div>
    ${listHtml}${onlyHtml}${playersHtml}${hiddenPanel(ctx)}`;
}

const refresh = (ctx) => { ctx.store.invalidate(KEY(ctx)); ctx.store.invalidate(ctx.path('/reference')); };

export const maisonActions = {
  ...atelierActions,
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
  'hb-paste': async (el, ctx) => {
    const { t } = ctx;
    const v = await ctx.form({
      title: t('hbp.title'), wide: true, ok: t('hbp.fill'),
      intro: `<p class="hint">${ctx.esc(t('hbp.intro'))}</p>`,
      fields: [
        { id: 'text', label: t('hbp.text'), type: 'textarea', rows: 12, full: true, maxlength: MAX_PASTE, required: true, autofocus: true, placeholder: t('hbp.ph') },
        { id: 'kind', label: t('hbp.kind'), type: 'seg', value: 'auto', full: true, options: [['auto', t('hbp.auto')], ['monstre', t('outils.srd.k.monstre')], ['sort', t('outils.srd.k.sort')]] },
      ],
      validate: (x) => { const r = parseBlock(x.text, { kind: x.kind }); return r.kind && r.found.length ? '' : t(r.error === 'empty' ? 'hbp.empty' : 'hbp.unknown'); },
    });
    if (!v) return;
    const r = parseBlock(v.text, { kind: v.kind });
    if (!r.kind) return;
    const out = await editForm(ctx, r.kind, null, { prefill: r });
    if (!out) return;
    const res = await ctx.api.post(KEY(ctx), { kind: r.kind, ...out }, { queue: false });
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
  'hb-players': async (el, ctx) => {
    const res = await ctx.api.patch(ctx.path(''), { settings: { maisonJoueurs: !!el.checked } }, { queue: false });
    ctx.store.set(ctx.path(''), { ...(ctx.campaign || {}), ...res });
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

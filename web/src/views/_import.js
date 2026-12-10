/* 4.0 (chantier atelier-import) : atelier d'import du MJ (Réglages → Campagne → Contenu maison).
   Le MJ colle le texte d'une ou plusieurs fiches de ses propres livres (sous-classe, sort, monstre, don, historique, espèce,
   objet magique), en français ou en anglais ; l'atelier les lit (_import-logic.js), montre un aperçu par fiche (reconnu, à
   vérifier, erreur), chaque fiche se corrige champ par champ dans le formulaire du contenu maison, un sort cité mais
   introuvable se crée en un geste, puis tout s'enregistre par lot (POST …/homebrew/import, tout ou rien, validé par le
   serveur). Le contenu reste privé à la campagne : l'avertissement le dit avant le collage. */
import { readSheets, unknownSpells, importItems, ATELIER_KINDS } from './_import-logic.js';
import { MAX_PASTE } from './_coller-logic.js';
import { flowSheet, seg, srdData } from './_perso-ui.js';
import { editForm } from './_maison.js';

const KEY = (ctx) => ctx.path('/homebrew');
const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’']/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

/** Bouton du panneau « Contenu maison ». */
export const atelierButton = (ctx) => `<button type="button" class="btn primary" data-a="ai-open">${ctx.icon('copy')}<span>${ctx.th('ai.open')}</span></button>`;

/** Résumé d'une fiche lue (HTML). */
function cardHtml(ctx, s, i, unknown) {
  const { t, th, esc, icon } = ctx;
  if (s.error === 'unknown' || !s.kind) {
    return `<li class="card ai-card bad" data-key="ai-${i}"><p class="banner warn small">${icon('question')}<span>${th('ai.unknown')}</span></p><pre class="ai-raw small">${esc(String(s.raw || '').slice(0, 300))}</pre></li>`;
  }
  const d = s.data || {};
  const name = ctx.termText(d.n || '?', d.fr || d.n || '?');
  const bits = [];
  if (s.kind === 'sousclasse') {
    bits.push(d.cls ? th('ai.c.cls', { cls: esc(d.cls) }) : `<b class="bad">${th('ai.w.no-class')}</b>`);
    bits.push(th('ai.c.feats', { n: (d.f || []).length, list: esc((d.f || []).map((f) => `${f.lv} · ${f.fr || f.n}`).join(', ')) }));
    if ((d.res || []).length) bits.push(th('ai.c.res', { list: esc(d.res.map((r) => `${r.fr || r.n} (${r.max}, ${t('ai.rec.' + r.rec)})`).join(', ')) }));
    if ((d.sp || []).length) bits.push(th('ai.c.sp', { list: esc(d.sp.map((r) => `${r.lv} : ${r.l.join(', ')}`).join(' · ')) }));
  } else if (s.kind === 'sort') bits.push(esc(t('ai.c.spell', { lvl: d.lvl ?? '?', sch: d.sch || '?' })));
  else if (s.kind === 'monstre') bits.push(esc(t('ai.c.monster', { cr: d.cr ?? '?', ty: d.ty || '?' })));
  const warn = (s.warnings || []).map((w) => (w.startsWith('missing:') ? t('ai.w.missing', { field: t(w.slice(8) === 'ab' ? 'hbp.abilities' : `hb.f.${w.slice(8)}`) }) : t(`ai.w.${w}`)));
  const miss = unknown.filter((u) => u.sheet === i);
  const status = s.keep === false ? `<span class="pill">${th('ai.st.skipped')}</span>` : warn.length || miss.length ? `<span class="pill warn">${th('ai.st.check')}</span>` : `<span class="pill ok">${th('ai.st.ok')}</span>`;
  return `<li class="card ai-card${s.keep === false ? ' muted' : ''}" data-key="ai-${i}">
    <div class="row between wrap"><span><b>${esc(name)}</b> <small class="muted">${th('outils.srd.k.' + s.kind)} · ${th('hbp.lang.' + (s.lang === 'fr' ? 'fr' : 'en'))}</small></span>${status}</div>
    <ul class="ai-bits small">${bits.map((b) => `<li>${b}</li>`).join('')}</ul>
    ${warn.length ? `<p class="hint ai-warn">${esc(warn.join(' · '))}</p>` : ''}
    ${miss.length ? `<div class="ai-miss" data-key="ai-miss-${i}"><p class="small">${th('ai.c.missing')}</p><div class="chips">${miss.map((u) => `<button type="button" class="chip" data-sa="newspell" data-name="${esc(u.name)}">${icon('plus')}<span>${esc(t('ai.c.create', { name: u.name }))}</span></button>`).join('')}</div></div>` : ''}
    <div class="row wrap"><button type="button" class="btn sm" data-sa="edit" data-i="${i}">${icon('edit')}<span>${th('ai.edit')}</span></button>
      <button type="button" class="btn sm ghost" data-sa="skip" data-i="${i}" aria-pressed="${s.keep === false}">${icon(s.keep === false ? 'plus' : 'x')}<span>${th(s.keep === false ? 'ai.keep' : 'ai.skip')}</span></button></div></li>`;
}

/** Atelier d'import : feuille en deux étapes (collage, aperçu par lot). */
export async function openAtelier(ctx) {
  const { t, th, esc, icon } = ctx;
  const st = { step: 'paste', text: '', kind: 'auto', sheets: [], mode: 'add', published: true, busy: false, error: '' };
  const spells = await srdData('srd-sorts.json');
  const hbItems = ctx.store.get(KEY(ctx))?.items || [];
  const known = new Set([...spells.flatMap((r) => [r.n, r.fr]), ...hbItems.filter((x) => x.kind === 'sort').flatMap((x) => [x.data?.n, x.data?.fr])].filter(Boolean).map(fold));
  const unknown = () => unknownSpells(st.sheets, (n) => known.has(fold(n)));
  const render = () => {
    if (st.step === 'paste') {
      return `<p class="banner warn small ai-notice" data-key="ai-notice">${icon('lock')}<span>${th('ai.notice')}</span></p>
        <p class="hint">${th('ai.intro')}</p>
        <div class="field full"><label for="ai-text">${th('ai.text')}</label><textarea id="ai-text" rows="12" maxlength="${MAX_PASTE}" spellcheck="false" placeholder="${th('ai.ph')}" data-si="text" data-keep="1" data-autofocus>${esc(st.text)}</textarea></div>
        <div class="field full"><span class="label">${th('ai.kind')}</span>${seg('ai-kind', [['auto', t('hbp.auto')], ...ATELIER_KINDS.map((k) => [k, t('outils.srd.k.' + k)])], st.kind, t('ai.kind'), { sc: 'kind' })}</div>
        ${st.error ? `<p class="form-err" role="alert">${esc(st.error)}</p>` : ''}
        <div class="row between esp-wiz-f"><span></span><button type="button" class="btn primary" data-sa="read">${icon('chev')}<span>${th('ai.read')}</span></button></div>`;
    }
    const n = importItems(st.sheets).length;
    const un = unknown();
    return `<p class="hint" role="status" data-key="ai-sum">${th('ai.summary', { n: st.sheets.length, ok: n })}</p>
      <ol class="stack ai-list" data-key="ai-list">${st.sheets.map((s, i) => cardHtml(ctx, s, i, un)).join('')}</ol>
      <div class="field"><span class="label">${th('hb.importMode')}</span>${seg('ai-mode', [['add', t('hb.mode.add')], ['replace', t('hb.mode.replace')]], st.mode, t('hb.importMode'), { sc: 'mode' })}</div>
      <label class="check"><input type="checkbox" data-sc="pub"${st.published ? ' checked' : ''}><span>${th('ai.published')}</span></label>
      ${st.error ? `<p class="form-err" role="alert">${esc(st.error)}</p>` : ''}
      <div class="row between esp-wiz-f"><button type="button" class="btn ghost" data-sa="back">${icon('chevl')}<span>${th('g2.back')}</span></button>
        <button type="button" class="btn primary" data-sa="save"${n && !st.busy ? '' : ' disabled'}>${icon('check')}<span>${th('ai.save', { n })}</span></button></div>`;
  };
  const sh = flowSheet({
    title: `${icon('copy')} ${th('ai.title')}`, wide: true, cls: 'ai-sheet', render,
    handlers: {
      text: (el) => { st.text = el.value; },
      kind: (el, s2) => { st.kind = el.value; s2.redraw(); },
      mode: (el) => { st.mode = el.value === 'replace' ? 'replace' : 'add'; },
      pub: (el) => { st.published = !!el.checked; },
      read: (b, s2) => {
        st.text = s2.el.querySelector('#ai-text')?.value || st.text;
        const sheets = readSheets(st.text, { kind: st.kind });
        if (!sheets.length) { st.error = t('hbp.empty'); s2.redraw(); return; }
        st.sheets = sheets; st.step = 'preview'; st.error = '';
        s2.redraw();
        ctx.announce?.(t('ai.summary', { n: sheets.length, ok: importItems(sheets).length }));
      },
      back: (b, s2) => { st.step = 'paste'; st.error = ''; s2.redraw(); },
      skip: (b, s2) => { const s = st.sheets[Number(b.dataset.i)]; if (s) s.keep = s.keep === false; s2.redraw(); },
      edit: async (b, s2) => {
        const s = st.sheets[Number(b.dataset.i)];
        if (!s?.kind) return;
        const r = await editForm(ctx, s.kind, null, { prefill: { kind: s.kind, lang: s.lang, data: s.data, found: s.found || [], missing: [], unknown: [] } });
        if (!r) return;
        Object.assign(s, { data: r.data, warnings: [], error: r.data.n ? undefined : 'no-name', keep: true });
        if (s.kind === 'sousclasse' && !r.data.cls) s.warnings = ['no-class'];
        s2.redraw();
      },
      newspell: async (b, s2) => {
        const name = b.dataset.name || '';
        const r = await editForm(ctx, 'sort', null, { prefill: { kind: 'sort', lang: ctx.lang === 'en' ? 'en' : 'fr', data: { n: name, ...(ctx.lang === 'en' ? {} : { fr: name }), lvl: 1 }, found: ['n'], missing: ['lvl', 'sch', 'd'], unknown: [] } });
        if (!r) return;
        st.sheets.push({ kind: 'sort', lang: ctx.lang === 'en' ? 'en' : 'fr', data: r.data, found: ['n'], warnings: [] });
        known.add(fold(r.data.n)); if (r.data.fr) known.add(fold(r.data.fr)); known.add(fold(name));
        s2.redraw();
      },
      save: async (b, s2) => {
        const items = importItems(st.sheets, st.published);
        if (!items.length) return;
        st.busy = true; st.error = ''; s2.redraw();
        try {
          const res = await ctx.api.post(ctx.path('/homebrew/import'), { items, mode: st.mode }, { queue: false });
          ctx.store.invalidate(KEY(ctx)); ctx.store.invalidate(ctx.path('/reference'));
          s2.close(true);
          ctx.toast(t('ai.saved', { created: res.created, replaced: res.replaced }) + (res.linked ? ` ${t('ai.linked', { n: res.linked })}` : ''), { type: 'ok' });
        } catch (e) { st.busy = false; st.error = e.message; s2.redraw(); }
      },
    },
  });
  return sh;
}

export const atelierActions = {
  'ai-open': (el, ctx) => openAtelier(ctx),
};

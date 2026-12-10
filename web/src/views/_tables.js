/* Tables aléatoires du MJ (Générateurs, onglet « Mes tables ») : le MJ écrit ses tables (une ligne par résultat, plages
   « 1-3 | texte », dés « 2d6 », tables imbriquées « [[Autre table]] »), les lance, annonce le résultat dans le fil de
   la soirée en cours ou le garde en note privée ; import et export JSON. Une table est une entrée privée de type
   « table » (data.rows) ; la logique est dans _tables-logic.js. */
import { parseRows, formatRows, ranges, dieOf, rollTable, exportTables, readTables, MAX_ROWS } from './_tables-logic.js';
import { refreshEntries } from './_mj.js';
import { useLive, confirmGroupOnce } from './_soiree.js';
import { esc } from '../core/util.js';
import { trinketCard } from './_babioles.js'; // 4.0 (atelier-import) : babioles du SRD et du MJ

const KEY = (ctx) => ctx.path('/entries?type=table&owner=me&limit=200&full=1');
const results = new Map(); // id de table → dernier tirage (pendant la session)

function download(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function editForm(ctx, t = null) {
  const v = await ctx.form({
    title: ctx.t(t ? 'tbl.editT' : 'tbl.newT'), wide: true, ok: ctx.t('ui.save'),
    fields: [
      { id: 'title', label: ctx.t('tbl.f.title'), value: t?.title || '', required: true, maxlength: 200, autofocus: true },
      { id: 'rows', label: ctx.t('tbl.f.rows'), value: formatRows(t?.data?.rows || []), type: 'textarea', rows: 12, full: true, required: true, hint: ctx.t('tbl.f.rowsHint', { max: MAX_ROWS }) },
    ],
  });
  if (!v) return null;
  const rows = parseRows(v.rows);
  if (!rows.length) { ctx.toast(ctx.t('tbl.empty'), { type: 'bad' }); return null; }
  return { title: String(v.title).trim(), rows };
}

function card(ctx, t) {
  const { th, icon } = ctx;
  const rows = t.data?.rows || [];
  const r = results.get(t.id);
  const live = !!useLive(ctx).session;
  return `<article class="card inner tbl-card" data-key="tb-${esc(t.id)}" aria-labelledby="tbh-${esc(t.id)}">
    <div class="row between wrap"><h3 id="tbh-${esc(t.id)}">${esc(t.title)}</h3><span class="pill line">${th('tbl.die', { n: dieOf(rows), rows: rows.length })}</span></div>
    <details class="tbl-rows"><summary>${th('tbl.show')}</summary><ol class="small tbl-ol">${ranges(rows).map((x) => `<li><span class="muted">${x.from === x.to ? x.from : `${x.from}–${x.to}`}</span> ${esc(x.text)}</li>`).join('')}</ol></details>
    ${r ? `<div class="card inner tbl-result" data-key="tr-${esc(t.id)}" aria-live="polite"><p class="small muted">${th('tbl.rolled', { roll: r.roll, die: r.die })}</p><div class="prose">${ctx.md(r.text)}</div>
      <div class="row wrap">${live ? `<button type="button" class="btn sm" data-a="tbl-feed" data-id="${esc(t.id)}"${r.posted ? ' disabled' : ''}>${icon(r.posted ? 'check' : 'chat')}<span>${th(r.posted ? 'tbl.posted' : 'tbl.feed')}</span></button>` : ''}
        <button type="button" class="btn sm" data-a="tbl-note" data-id="${esc(t.id)}"${r.saved ? ' disabled' : ''}>${icon(r.saved ? 'check' : 'lock')}<span>${th(r.saved ? 'mj.gen.saved' : 'mj.gen.save')}</span></button></div></div>` : ''}
    <div class="row end"><button type="button" class="iconbtn sm" data-a="tbl-del" data-id="${esc(t.id)}" aria-label="${esc(ctx.t('tbl.delA', { title: t.title }))}">${icon('trash')}</button>
      <button type="button" class="btn sm" data-a="tbl-edit" data-id="${esc(t.id)}">${icon('edit')}<span>${th('mj.edit')}</span></button>
      <button type="button" class="btn sm primary" data-a="tbl-roll" data-id="${esc(t.id)}">${icon('dice')}<span>${th('tbl.roll')}</span></button></div>
  </article>`;
}

export function tablesPanel(ctx) {
  const { th, icon } = ctx;
  const q = ctx.use(KEY(ctx));
  const items = (q.data?.items || []).slice().sort((a, b) => a.title.localeCompare(b.title, ctx.lang));
  const body = q.loading ? '<span class="skel"></span>' : q.error ? `<p class="bad">${esc(q.error.message)}</p>`
    : items.length ? `<div class="stack tbl-list">${items.map((t) => card(ctx, t)).join('')}</div>` : `<p class="muted" data-key="tbl-none">${th('tbl.none')}</p>`;
  return `<section class="card" data-key="panel-tables" role="tabpanel" aria-label="${th('tbl.title')}">
    <div class="card-h"><h2>${icon('mjChecklist')}${th('tbl.title')}</h2><div class="row wrap">
      <button type="button" class="btn primary" data-a="tbl-new">${icon('plus')}<span>${th('tbl.new')}</span></button>
      <label class="btn"><input type="file" accept="application/json,.json" data-a="tbl-import" class="sr">${icon('mjUpload')}<span>${th('tbl.import')}</span></label>
      ${items.length ? `<button type="button" class="btn ghost" data-a="tbl-export">${icon('mjDownload')}<span>${th('tbl.export')}</span></button>` : ''}</div></div>
    <p class="hint">${th('tbl.hint')}</p>
    ${trinketCard(ctx)}
    ${body}
  </section>`;
}

const list = (ctx) => ctx.store.get(KEY(ctx))?.items || [];
const find = (ctx, id) => list(ctx).find((x) => x.id === id);

export const tablesActions = {
  'tbl-new': async (el, ctx) => {
    const v = await editForm(ctx);
    if (!v) return;
    const res = await ctx.api.post(ctx.path('/entries'), { type: 'table', title: v.title, body: '', visibility: 'private', data: { rows: v.rows } }, { label: 'note' });
    refreshEntries(ctx);
    ctx.toast(res.queued ? ctx.t('sync.queuedToast') : ctx.t('tbl.created', { title: v.title }), { type: res.queued ? 'warn' : 'ok' });
  },
  'tbl-edit': async (el, ctx) => {
    const t = find(ctx, el.dataset.id);
    if (!t) return;
    const v = await editForm(ctx, t);
    if (!v) return;
    await ctx.api.patch(ctx.path(`/entries/${t.id}`), { title: v.title, data: { ...(t.data || {}), rows: v.rows }, ifVersion: t.version }, { queue: false, label: 'note' });
    results.delete(t.id);
    refreshEntries(ctx);
    ctx.toast(ctx.t('tbl.saved', { title: v.title }), { type: 'ok' });
  },
  'tbl-del': async (el, ctx) => {
    const t = find(ctx, el.dataset.id);
    if (!t || !(await ctx.confirm(ctx.t('tbl.delQ', { title: t.title }), { danger: true, ok: ctx.t('mj.delete') }))) return;
    await ctx.api.del(ctx.path(`/entries/${t.id}`), { label: 'note' });
    refreshEntries(ctx);
    const restore = async () => { await ctx.api.post(ctx.path(`/entries/${t.id}/restore`), {}, { queue: false }); refreshEntries(ctx); };
    ctx.toast(ctx.t('tbl.deleted', { title: t.title }), { action: { label: ctx.t('mj.undo'), run: restore } });
  },
  'tbl-roll': (el, ctx) => {
    const t = find(ctx, el.dataset.id);
    if (!t) return;
    const r = rollTable(t, { tables: list(ctx) });
    if (!r) return;
    results.set(t.id, r);
    ctx.render();
    ctx.play('dice');
    ctx.announce(ctx.t('tbl.rolledA', { roll: r.roll, text: r.text.replace(/\*\*/g, '') }));
  },
  'tbl-feed': async (el, ctx) => {
    const t = find(ctx, el.dataset.id);
    const r = t && results.get(t.id);
    const s = useLive(ctx).session;
    if (!r || !s || r.posted) return;
    if (!(await confirmGroupOnce(ctx))) return;
    el.disabled = true;
    const body = `${t.title} : ${r.text}`.slice(0, 2000);
    const res = await ctx.api.post(ctx.path(`/sessions/${s.id}/feed`), { body, kind: 'note', visibility: 'group' }, { label: 'note' });
    r.posted = true;
    ctx.render();
    ctx.toast(res.queued ? ctx.t('sync.queuedToast') : ctx.t('tbl.postedToast'), { type: res.queued ? 'warn' : 'ok' });
  },
  'tbl-note': async (el, ctx) => {
    const t = find(ctx, el.dataset.id);
    const r = t && results.get(t.id);
    if (!r || r.saved) return;
    el.disabled = true;
    await ctx.api.post(ctx.path('/entries'), { type: 'note', title: `${t.title} : ${r.text.replace(/\*\*/g, '')}`.slice(0, 200), body: r.text, visibility: 'private', data: { tags: ['generated', 'table'] } }, { label: 'note' });
    r.saved = true;
    refreshEntries(ctx);
    ctx.render();
    ctx.toast(ctx.t('mj.gen.savedToast', { title: t.title }), { type: 'ok' });
  },
  'tbl-export': (el, ctx) => {
    download('tables-aleatoires.json', new Blob([JSON.stringify(exportTables(list(ctx)), null, 2)], { type: 'application/json' }));
  },
  'tbl-import': async (el, ctx) => {
    const file = el.files?.[0];
    el.value = '';
    if (!file) return;
    let tables;
    try { tables = readTables(await file.text()); } catch (e) { ctx.toast(ctx.t(e.code === 'json' ? 'tbl.importJson' : 'tbl.importFormat'), { type: 'bad' }); return; }
    for (const t of tables) await ctx.api.post(ctx.path('/entries'), { type: 'table', title: t.title, body: '', visibility: 'private', data: { rows: t.rows } }, { label: 'note' });
    refreshEntries(ctx);
    ctx.toast(ctx.t('tbl.imported', { n: tables.length }), { type: 'ok' });
  },
};

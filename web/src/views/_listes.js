/* Listes de fiches de règles dans le compendium (Règles → filtre « Listes ») : sorts préparés, achats prévus, monstres
   de la soirée… Une liste est une entrée de type « list » (privée à la création) : on la partage avec le MJ ou la table
   par la pastille de visibilité, on peut laisser la table la modifier, et on l'exporte en Markdown ou en CSV.
   « Ajouter à une liste » sur chaque fiche ; logique pure dans _listes-logic.js. */
import { listItems, addItem, removeItem, setNote, hasItem, writableLists, listsWith, toMarkdown, toCsv, fileName, LIST_MAX, NOTE_MAX } from './_listes-logic.js';
import { srdSub, skel } from './_outils.js';
import * as W from './_wiki.js';
import { patchData } from './_mj.js';
import { copy } from '../core/dom.js';
import { has } from '../core/i18n.js';
import { isRefHidden } from '../core/ruleset.js';
import { printBtn } from './_imprimer-logic.js';
import { vignetteHtml, visuelsParFiche } from './_visuels-icones.js'; // 4.0 (chantier visuels) : vignettes

export const LISTS_KEY = (ctx) => ctx.path('/entries?type=list&limit=200&sort=title');
export function useLists(ctx) {
  if (!ctx.cid || !ctx.role) return { items: [] };
  const q = ctx.use(LISTS_KEY(ctx));
  return { loading: q.loading && !q.data, error: q.error, items: (q.data?.items || []).filter((l) => !l.deletedAt) };
}
const refresh = (ctx) => { ctx.store.invalidate(LISTS_KEY(ctx)); W.afterWrite(ctx); };
const findList = (ctx, id) => useLists(ctx).items.find((l) => l.id === id);
const rulesHref = (ctx, k, id) => ctx.href({ cid: ctx.cid, view: 'regles', id: k, rest: [id] });

/** Sous-titre d'un élément d'après l'index du compendium (dans la langue de l'interface), ou '' s'il n'y est plus. */
function subOf(ctx, byKey, it) {
  const r = byKey?.get(`${it.k}:${it.id}`);
  return r ? srdSub(r, ctx.lang) : '';
}
const indexMap = (idx) => new Map((idx?.list || []).map((r) => [`${r.kind}:${r.id}`, r]));
const name = (ctx, it) => ctx.srdTerm({ n: it.n || it.fr || it.id, fr: it.fr });

// ------------------------------------------------------------ panneau « Listes » du compendium
export function listsPanel(ctx, idx) {
  const { th, esc, icon } = ctx;
  const L = useLists(ctx);
  if (L.loading) return `<div class="ls-panel" data-key="ls">${skel(3)}</div>`;
  if (L.error) return `<p class="bad" data-key="ls">${th('outils.loadError')}</p>`;
  const open = ctx.ui.list && L.items.find((l) => l.id === ctx.ui.list);
  if (open) return listDetail(ctx, idx, open);
  const q = String(ctx.ui.q || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const lists = L.items.filter((l) => !q || String(l.title).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().includes(q));
  const mine = lists.filter((l) => l.mine);
  const shared = lists.filter((l) => !l.mine);
  const li = (l) => {
    const n = listItems(l).length;
    const who = l.mine ? '' : ` · ${th('ls.by', { name: l.ownerName || '?' })}`;
    return `<li data-key="ls-${esc(l.id)}"><button type="button" class="li-link" data-a="ls-open" data-id="${esc(l.id)}"><span class="t">${esc(l.title || th('ls.untitled'))}</span><span class="s">${th('ls.count', { n })}${who}</span></button>${W.visChip(ctx, l)}</li>`;
  };
  const favs = Array.isArray(ctx.prefs.srdFavs) ? ctx.prefs.srdFavs : [];
  const tools = W.canCreate(ctx) ? `<div class="row wrap ls-tools" data-key="ls-tools"><button type="button" class="btn sm primary" data-a="ls-new">${icon('plus')}<span>${th('ls.new')}</span></button>${favs.length ? `<button type="button" class="btn sm" data-a="ls-from-favs">${icon('star')}<span>${th('ls.fromFavs')}</span></button>` : ''}</div>` : '';
  const sec = (key, title, arr) => (arr.length ? `<h3 class="ls-h" data-key="lsh-${key}">${title}</h3><ul class="list ls-lists" data-key="lsl-${key}">${arr.map(li).join('')}</ul>` : '');
  const empty = !L.items.length ? `<div class="empty" data-key="ls-empty"><p>${th(W.canCreate(ctx) ? 'ls.empty' : 'ls.emptyGuest')}</p></div>`
    : !lists.length ? `<div class="empty" data-key="ls-none"><p>${th('outils.srd.none', { q: ctx.ui.q })}</p></div>` : '';
  return `<div class="ls-panel" data-key="ls">${tools}<p class="hint">${th('ls.hint')}</p>${empty}${sec('mine', th('ls.mine'), mine)}${sec('shared', th('ls.shared'), shared)}</div>`;
}

function listDetail(ctx, idx, l) {
  const { th, esc, icon } = ctx;
  const items = listItems(l);
  const byKey = indexMap(idx);
  const q = String(ctx.ui.q || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const shown = q ? items.filter((it) => `${it.n} ${it.fr}`.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().includes(q)) : items;
  const can = l.canWrite;
  const ic = ctx.cid && ctx.role ? ctx.use(ctx.path('/visuels/icones'), { ttl: 24 * 3600 * 1000 }).data : null;
  const vis = visuelsParFiche(ctx.cid && ctx.role ? ctx.use(ctx.path('/visuels')).data : null);
  const rows = shown.map((it) => {
    const sub = subOf(ctx, byKey, it);
    const missing = !byKey.has(`${it.k}:${it.id}`);
    // fiche masquée par le MJ (settings.hiddenRefs) : un joueur la garde dans sa liste, signalée comme telle
    const hid = missing && ctx.role !== 'gm' && isRefHidden(it.k, it.id);
    return `<li data-key="lsi-${esc(it.k)}-${esc(it.id)}" class="ls-item"><a class="li-link vis-li" href="${esc(rulesHref(ctx, it.k, it.id))}">${vignetteHtml(ic, vis, it.k, it.id)}<span class="vis-li-t"><span class="t">${name(ctx, it)}</span>
      <span class="s">${esc(ctx.t('outils.srd.k.' + it.k))}${sub ? ` · ${esc(sub)}` : ''}${missing ? ` · <span class="warn-t">${th(hid ? 'hid.inList' : 'ls.missing')}</span>` : ''}</span>${it.note ? `<span class="ls-note">${esc(it.note)}</span>` : ''}</span></a>
      ${can ? `<span class="ls-item-tools"><button type="button" class="iconbtn sm" data-a="ls-note" data-k="${esc(it.k)}" data-id="${esc(it.id)}" aria-label="${th('ls.noteOf', { name: it.fr && ctx.lang === 'fr' ? it.fr : it.n })}" title="${th('ls.note')}">${icon('edit')}</button><button type="button" class="iconbtn sm" data-a="ls-rm" data-k="${esc(it.k)}" data-id="${esc(it.id)}" aria-label="${th('ls.removeOf', { name: it.fr && ctx.lang === 'fr' ? it.fr : it.n })}" title="${th('ls.remove')}">${icon('x')}</button></span>` : ''}</li>`;
  }).join('');
  const owner = l.mine ? '' : `<p class="s ls-owner">${th('ls.by', { name: l.ownerName || '?' })}${l.collab ? ` · ${th('ls.collabOn')}` : ''}</p>`;
  const collab = l.mine && l.visibility !== 'private' ? `<label class="check ls-collab" data-key="ls-collab"><input type="checkbox" data-a="ls-collab" data-id="${esc(l.id)}"${l.collab ? ' checked' : ''}><span>${th('ls.collab')}</span></label>` : '';
  const exp = items.length ? `<div class="row wrap ls-export" role="group" aria-label="${th('ls.export')}" data-key="ls-export"><span class="small muted">${th('ls.export')}</span>
      <button type="button" class="btn sm" data-a="ls-md" data-id="${esc(l.id)}">${icon('note')}<span>Markdown</span></button>
      <button type="button" class="btn sm" data-a="ls-csv" data-id="${esc(l.id)}">${icon('layout')}<span>CSV</span></button>
      <button type="button" class="btn sm" data-a="ls-copy" data-id="${esc(l.id)}">${icon('copy')}<span>${th('ls.copy')}</span></button>
      ${items.some((it) => it.k === 'sort' || it.k === 'monstre') ? printBtn(ctx, 'liste', l.id, ctx.t('pr.btn.list')) : ''}</div>` : '';
  const manage = l.mine ? `<div class="row wrap ls-manage" data-key="ls-manage"><button type="button" class="btn sm ghost" data-a="ls-rename" data-id="${esc(l.id)}">${icon('edit')}<span>${th('ls.rename')}</span></button><button type="button" class="btn sm ghost danger" data-a="ls-del" data-id="${esc(l.id)}">${icon('trash')}<span>${th('ls.delete')}</span></button></div>` : '';
  return `<div class="ls-panel ls-detail" data-key="lsd-${esc(l.id)}">
    <div class="row between ls-top"><button type="button" class="btn sm ghost" data-a="ls-back">${icon('chevl')}<span>${th('ls.all')}</span></button>${W.visChip(ctx, l)}</div>
    <h3 class="ls-title" id="ls-title" tabindex="-1">${esc(l.title || th('ls.untitled'))}</h3>${owner}
    <p class="small muted" data-key="ls-n">${th('ls.count', { n: items.length })}</p>
    ${collab}${exp}
    ${items.length ? `<ul class="list ls-items" data-key="ls-items">${rows || `<li class="muted">${th('outils.srd.none', { q: ctx.ui.q })}</li>`}</ul>` : `<div class="empty" data-key="ls-noitems"><p>${th(can ? 'ls.noItems' : 'ls.noItemsRO')}</p></div>`}
    ${manage}</div>`;
}

// ------------------------------------------------------------ bouton « Ajouter à une liste » d'une fiche
export function addToListBtn(ctx, kind, id, x) {
  if (!ctx.cid || !W.canCreate(ctx)) return '';
  const L = useLists(ctx);
  const n = listsWith(L.items, kind, id).length;
  return `<button type="button" class="btn sm${n ? ' primary' : ''}" data-a="ls-add" data-kind="${ctx.esc(kind)}" data-id="${ctx.esc(id)}" data-n="${ctx.esc(x?.n || x?.name || '')}" data-fr="${ctx.esc(x?.fr || '')}" aria-haspopup="dialog">${ctx.icon('note')}<span>${n ? ctx.th('ls.inN', { n }) : ctx.th('ls.addTo')}</span></button>`;
}

async function createList(ctx, title, items = []) {
  const res = await W.createEntry(ctx, { type: 'list', title: String(title).slice(0, 200), body: '', visibility: 'private', data: { items } });
  refresh(ctx);
  return res;
}
/** Options d'export : titres de groupe au pluriel (« Sorts ») en Markdown, genre au singulier (« Sort ») en CSV. */
const exportOpts = (ctx, idx, l, { plural = true } = {}) => {
  const byKey = indexMap(idx);
  return {
    title: l.title, lang: ctx.lang,
    kindLabel: (k) => (plural && has('outils.srd.f.' + k) ? ctx.t('outils.srd.f.' + k) : has('outils.srd.k.' + k) ? ctx.t('outils.srd.k.' + k) : k),
    sub: (it) => subOf(ctx, byKey, it),
    meta: ctx.t('ls.mdMeta', { n: listItems(l).length, date: ctx.fmtDate(new Date(), 'medium') }),
  };
};
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Actions des listes, à étaler dans celles de la vue Règles. useIdx(ctx) : index du compendium (sous-titres). */
export function listActions(useIdx) {
  return {
    'ls-open': (el, ctx) => { ctx.set({ list: el.dataset.id }); setTimeout(() => document.getElementById('ls-title')?.focus(), 60); },
    'ls-back': (el, ctx) => { const id = ctx.ui.list; ctx.set({ list: null }); setTimeout(() => document.querySelector(`[data-a="ls-open"][data-id="${CSS.escape(id || '')}"]`)?.focus(), 60); },
    'ls-new': async (el, ctx) => {
      const v = await ctx.form({ title: ctx.t('ls.new'), ok: ctx.t('ls.create'), fields: [{ id: 'title', label: ctx.t('ls.name'), required: true, maxlength: 200, placeholder: ctx.t('ls.namePh'), autofocus: true }] });
      if (!v) return;
      const res = await createList(ctx, v.title);
      if (res?.id) { ctx.set({ filter: 'lists', list: res.id }); ctx.toast(ctx.t('ls.created', { title: v.title }), { type: 'ok' }); }
    },
    'ls-from-favs': async (el, ctx) => {
      const byKey = indexMap(useIdx(ctx));
      const items = (ctx.prefs.srdFavs || []).map((k) => byKey.get(k)).filter(Boolean).slice(0, LIST_MAX).map((r) => ({ k: r.kind, id: r.id, n: r.en, fr: r.fr || '' }));
      const res = await createList(ctx, ctx.t('ls.favsTitle'), items);
      if (res?.id) { ctx.set({ filter: 'lists', list: res.id }); ctx.toast(ctx.t('ls.created', { title: ctx.t('ls.favsTitle') }), { type: 'ok' }); }
    },
    'ls-add': async (el, ctx) => {
      const { kind, id } = el.dataset;
      const it = { k: kind, id, n: el.dataset.n, fr: el.dataset.fr };
      const all = writableLists(useLists(ctx).items);
      const label = ctx.lang === 'fr' && it.fr ? it.fr : it.n;
      const choice = await new Promise((resolve) => {
        const boxes = all.map((l) => `<label class="check" data-key="lsa-${ctx.esc(l.id)}"><input type="checkbox" name="ls" value="${ctx.esc(l.id)}"${hasItem(listItems(l), kind, id) ? ' checked' : ''}><span>${ctx.esc(l.title || ctx.t('ls.untitled'))}<small>${ctx.th('ls.count', { n: listItems(l).length })}${l.mine ? '' : ` · ${ctx.th('ls.by', { name: l.ownerName || '?' })}`}</small></span></label>`).join('');
        const s = ctx.sheet({
          title: `${ctx.icon('note')} ${ctx.th('ls.addTitle', { name: label })}`,
          body: `${all.length ? `<fieldset class="stack tight ls-pick"><legend class="small muted">${ctx.th('ls.pick')}</legend>${boxes}</fieldset>` : `<p class="muted">${ctx.th('ls.none')}</p>`}
            <div class="field"><label for="ls-newname">${ctx.th('ls.newNamed')}</label><input id="ls-newname" type="text" maxlength="200" placeholder="${ctx.th('ls.namePh')}" autocomplete="off"></div>`,
          foot: `<button type="button" class="btn ghost" data-close>${ctx.th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${ctx.th('ui.save')}</button>`,
          onClose: (v) => resolve(v || null),
        });
        const ok = () => s.close({ on: new Set([...s.el.querySelectorAll('input[name="ls"]:checked')].map((x) => x.value)), fresh: s.el.querySelector('#ls-newname').value.trim() });
        s.el.querySelector('[data-ok]').onclick = ok;
        s.el.querySelector('#ls-newname').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
      });
      if (!choice) return;
      const touched = [];
      let full = false;
      for (const l of all) {
        const had = hasItem(listItems(l), kind, id);
        const want = choice.on.has(l.id);
        if (had === want) continue;
        await patchData(ctx, l, (d) => {
          const cur = listItems({ items: d.items });
          const next = want ? addItem(cur, it) : removeItem(cur, kind, id);
          if (!next) { full = true; return d; }
          return { ...d, items: next };
        }, { label: 'note' });
        touched.push(l.title);
      }
      if (choice.fresh) { await createList(ctx, choice.fresh, [addItem([], it)[0]]); touched.push(choice.fresh); }
      refresh(ctx);
      if (full) ctx.toast(ctx.t('ls.full', { n: LIST_MAX }), { type: 'warn' });
      else if (touched.length) ctx.toast(touched.length === 1 ? ctx.t('ls.saved1', { title: touched[0] }) : ctx.t('ls.savedN', { n: touched.length }), { type: 'ok' });
    },
    'ls-rm': async (el, ctx) => {
      const l = findList(ctx, ctx.ui.list);
      if (!l) return;
      const { k, id } = el.dataset;
      const before = listItems(l);
      const gone = before.find((it) => it.k === k && it.id === id);
      await patchData(ctx, l, (d) => ({ ...d, items: removeItem(listItems({ items: d.items }), k, id) }), { label: 'note' });
      refresh(ctx);
      const nm = gone ? (ctx.lang === 'fr' && gone.fr ? gone.fr : gone.n) : '';
      ctx.toast(ctx.t('ls.removed', { name: nm }), {
        action: { label: ctx.t('undo.short'), run: async () => { const cur = findList(ctx, l.id) || l; await patchData(ctx, cur, (d) => ({ ...d, items: addItem(listItems({ items: d.items }), gone) || d.items })); refresh(ctx); } },
      });
    },
    'ls-note': async (el, ctx) => {
      const l = findList(ctx, ctx.ui.list);
      if (!l) return;
      const { k, id } = el.dataset;
      const it = listItems(l).find((x) => x.k === k && x.id === id);
      const v = await ctx.form({ title: ctx.t('ls.noteOf', { name: ctx.lang === 'fr' && it?.fr ? it.fr : it?.n }), fields: [{ id: 'note', label: ctx.t('ls.note'), value: it?.note || '', maxlength: NOTE_MAX, placeholder: ctx.t('ls.notePh'), autofocus: true }] });
      if (!v) return;
      await patchData(ctx, l, (d) => ({ ...d, items: setNote(listItems({ items: d.items }), k, id, v.note) }), { label: 'note' });
      refresh(ctx);
    },
    'ls-collab': async (el, ctx) => {
      const l = findList(ctx, el.dataset.id);
      if (!l) return;
      await ctx.api.patch(ctx.path(`/entries/${l.id}`), { collab: el.checked, ifVersion: l.version }, { queue: false });
      refresh(ctx);
      ctx.toast(ctx.t(el.checked ? 'ls.collabSaved' : 'ls.collabOff'), { type: 'ok' });
    },
    'ls-rename': async (el, ctx) => {
      const l = findList(ctx, el.dataset.id);
      if (!l) return;
      const v = await ctx.form({ title: ctx.t('ls.rename'), fields: [{ id: 'title', label: ctx.t('ls.name'), value: l.title, required: true, maxlength: 200, autofocus: true }] });
      if (!v || v.title === l.title) return;
      await ctx.api.patch(ctx.path(`/entries/${l.id}`), { title: v.title, ifVersion: l.version }, { queue: false });
      refresh(ctx);
    },
    'ls-del': async (el, ctx) => {
      const l = findList(ctx, el.dataset.id);
      if (!l || !(await ctx.confirm(ctx.t('ls.deleteQ', { title: l.title }), { danger: true, ok: ctx.t('ls.delete') }))) return;
      await ctx.api.del(ctx.path(`/entries/${l.id}`), { queue: false });
      ctx.set({ list: null });
      refresh(ctx);
      ctx.toast(ctx.t('ls.deleted', { title: l.title }), { action: { label: ctx.t('undo.short'), run: async () => { await ctx.api.post(ctx.path(`/entries/${l.id}/restore`), {}, { queue: false }); refresh(ctx); } } });
    },
    'ls-md': (el, ctx) => { const l = findList(ctx, el.dataset.id); if (l) download(fileName(l.title, 'md'), toMarkdown(listItems(l), exportOpts(ctx, useIdx(ctx), l)), 'text/markdown;charset=utf-8'); },
    'ls-csv': (el, ctx) => { const l = findList(ctx, el.dataset.id); if (l) download(fileName(l.title, 'csv'), toCsv(listItems(l), exportOpts(ctx, useIdx(ctx), l, { plural: false })), 'text/csv;charset=utf-8'); },
    'ls-copy': (el, ctx) => { const l = findList(ctx, el.dataset.id); if (l) copy(toMarkdown(listItems(l), exportOpts(ctx, useIdx(ctx), l))); },
  };
}

/** Éléments d'une liste sur sa page générique (recherche, liens) : liens vers les règles et lien vers le compendium. */
export function listEntryHtml(ctx, e, srdRef) {
  const items = listItems(e);
  const href = ctx.href({ cid: ctx.cid, view: 'regles', params: { list: e.id } });
  return `<section class="ls-entry" data-key="ls-entry"><p class="small muted">${ctx.th('ls.count', { n: items.length })}</p>
    <ul class="list ls-items">${items.map((it) => `<li data-key="lse-${ctx.esc(it.k)}-${ctx.esc(it.id)}">${srdRef(ctx, it.k, it.id, name(ctx, it))}${it.note ? ` <span class="ls-note">${ctx.esc(it.note)}</span>` : ''}</li>`).join('')}</ul>
    <a class="btn sm" href="${ctx.esc(href)}">${ctx.icon('book')}<span>${ctx.th('ls.openRules')}</span></a></section>`;
}

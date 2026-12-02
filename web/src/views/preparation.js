/* Préparation (MJ) : notes privées liées aux fiches du wiki (entrée privée dont parentId = la fiche : elle apparaît
   sous la fiche pour le MJ seul), liste de la prochaine session, révélations prévues (documents prêts, repères cachés
   de la carte, prochaine session planifiée). Rien ne sort de l'antre tant que le MJ ne le révèle pas. */
import { isGm, gmOnly, head, skel, skelLines, errBox, emptyBox, refreshEntries, askConflict, patchData, entryHref, WIKI_TYPES, datalist, findByTitle, fmtSlot, todayIso } from './_mj.js';
import { checklistKey, checklistHtml, checklistToggle, checklistAdd, revealHandout, CHECK_TAG } from './_mj-flows.js';
import { esc } from '../core/util.js';
import { sheet } from '../core/dom.js';

const notesKey = (ctx, all) => ctx.path(all ? '/entries?type=note&owner=me&visibility=private&withChildren=1&limit=100&full=1' : '/entries?type=note&owner=me&tag=prep&withChildren=1&limit=100&full=1');
const wikiKey = (ctx) => ctx.path(`/entries?type=${WIKI_TYPES}&limit=300&sort=title`);
const handoutsKey = (ctx) => ctx.path('/entries?type=handout&owner=me&visibility=gm&limit=50');
const pinsKey = (ctx) => ctx.path('/entries?type=pin&owner=me&visibility=gm&withChildren=1&limit=200');
const sessionsKey = (ctx) => ctx.path('/entries?type=session&status=planned&limit=20');

function noteCard(ctx, e, wiki, focus) {
  const { th, icon } = ctx;
  const linkId = e.parentId || e.data?.linked;
  const linked = linkId ? wiki.find((x) => x.id === linkId) : null;
  return `<article class="card mj-note${focus ? ' mj-focus' : ''}" data-key="n-${esc(e.id)}" id="n-${esc(e.id)}" aria-labelledby="nt-${esc(e.id)}">
    <div class="row between"><h3 id="nt-${esc(e.id)}">${esc(e.title || th('mj.untitled'))}</h3><span class="pill line">${icon('lock')}${th('vis.private')}</span></div>
    ${linked ? `<p class="small">${icon('link')} <a href="${esc(entryHref(ctx, linked.id))}">${esc(linked.title)}</a></p>` : ''}
    <div class="prose small mj-clamp-6">${ctx.md(e.body || '')}</div>
    <div class="row between"><span class="small muted">${esc(ctx.fmtRel(e.updatedAt))}</span><span class="row"><button type="button" class="iconbtn sm" data-a="prep-del" data-id="${esc(e.id)}" aria-label="${th('mj.prep.delete', { title: e.title })}">${icon('trash')}</button><button type="button" class="btn sm" data-a="prep-edit" data-id="${esc(e.id)}">${icon('edit')}<span>${th('mj.edit')}</span></button></span></div>
  </article>`;
}

/** Éditeur de note de préparation (nouvelle ou existante), avec conflit garder / prendre / fusionner. */
function editor(ctx, e = null, preset = null) {
  const wiki = ctx.store.get(wikiKey(ctx))?.items || [];
  const linkId = e?.parentId || e?.data?.linked;
  const linked = linkId ? wiki.find((x) => x.id === linkId) : null;
  const s = sheet({
    title: `${ctx.icon('scroll')} ${ctx.th(e ? 'mj.prep.editTitle' : 'mj.prep.new')}`, wide: true,
    body: `<form class="form" novalidate>
      <div class="field full"><label for="pn-title">${ctx.th('mj.titleField')} <span class="req" aria-hidden="true">*</span></label><input id="pn-title" name="title" maxlength="200" required value="${esc(preset?.title ?? e?.title ?? '')}" autocomplete="off"></div>
      <div class="field full"><label for="pn-link">${ctx.th('mj.prep.link')}</label><input id="pn-link" name="link" list="pn-wiki" value="${esc(linked?.title || '')}" placeholder="${ctx.th('mj.prep.linkPh')}" autocomplete="off">${datalist(ctx, 'pn-wiki', wiki)}<span class="hint">${ctx.th('mj.prep.linkHint')}</span></div>
      <div class="field full"><label for="pn-body">${ctx.th('mj.textField')}</label><textarea id="pn-body" name="body" rows="10" maxlength="100000">${esc(preset?.body ?? e?.body ?? '')}</textarea></div>
      <div class="form-err" role="alert"></div><button type="submit" hidden></button></form>`,
    foot: `<span class="pill line">${ctx.icon('lock')}${ctx.th('vis.long.private')}</span><button type="button" class="btn ghost" data-close>${ctx.th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${ctx.icon('check')}<span>${ctx.th('ui.save')}</span></button>`,
  });
  const f = s.el.querySelector('form');
  const el = (n) => f.querySelector(`[name="${n}"]`);
  setTimeout(() => el(e ? 'body' : 'title')?.focus(), 40);
  const ok = s.el.querySelector('[data-ok]');
  const save = async (ev) => {
    ev?.preventDefault();
    const title = el('title').value.trim();
    if (!title) { f.querySelector('.form-err').textContent = ctx.t('ui.required', { label: ctx.t('mj.titleField') }); return; }
    const linkTitle = el('link').value.trim();
    const target = linkTitle ? findByTitle(wiki, linkTitle) : null;
    if (linkTitle && !target) { f.querySelector('.form-err').textContent = ctx.t('mj.prep.linkUnknown'); return; }
    const body = el('body').value;
    const data = { ...(e?.data || {}), tags: Array.from(new Set([...(e?.data?.tags || []), 'prep'])), linked: target?.id || null };
    ok.disabled = true;
    try {
      if (e) await ctx.api.patch(ctx.path(`/entries/${e.id}`), { title, body, data, parentId: target?.id || null, ifVersion: e.version }, { queue: false, label: 'note' });
      else await ctx.api.post(ctx.path('/entries'), { type: 'note', title, body, visibility: 'private', parentId: target?.id || undefined, data }, { label: 'note' });
      refreshEntries(ctx);
      s.close(true);
      ctx.toast(ctx.t('ui.saved'), { type: 'ok' });
    } catch (x) {
      ok.disabled = false;
      if (x.status === 409 && x.current) {
        const choice = await askConflict(ctx, body, x.current.body || '');
        if (choice === 'mine') { await ctx.api.patch(ctx.path(`/entries/${e.id}`), { title, body, data, parentId: target?.id || null, ifVersion: x.current.version }, { queue: false }); refreshEntries(ctx); s.close(true); ctx.toast(ctx.t('ui.saved'), { type: 'ok' }); }
        else if (choice === 'theirs') { refreshEntries(ctx); s.close(true); }
        else if (choice === 'merge') { s.close(true); editor(ctx, x.current, { title, body: `${x.current.body || ''}\n\n---\n\n${body}` }); }
        return;
      }
      f.querySelector('.form-err').textContent = x.message;
    }
  };
  f.addEventListener('submit', save);
  ok.onclick = save;
}

function revealsSection(ctx) {
  const { th, icon } = ctx;
  const h = ctx.use(handoutsKey(ctx));
  const pins = ctx.use(pinsKey(ctx));
  const ses = ctx.use(sessionsKey(ctx));
  const today = todayIso();
  const docs = h.loading ? skelLines(2) : h.error ? errBox(ctx, h.error) : (h.data?.items || []).length
    ? `<ul class="list">${h.data.items.slice().sort((a, b) => String(a.data?.revealAt || '9999').localeCompare(String(b.data?.revealAt || '9999'))).map((e) => `<li data-key="h-${esc(e.id)}"><span class="grow"><span class="t">${esc(e.title)}</span><br><span class="s">${e.data?.revealAt ? `${e.data.revealAt <= today ? `<b class="warn">${th('mj.doc.due')}</b> · ` : ''}${esc(ctx.fmtDate(e.data.revealAt, 'medium'))}` : th('mj.doc.noDate')}</span></span><button type="button" class="btn sm primary" data-a="prep-reveal" data-id="${esc(e.id)}">${icon('eye')}<span>${th('mj.doc.reveal')}</span></button></li>`).join('')}</ul>`
    : `<p class="muted small">${th('mj.screen.noReveals')}</p>`;
  const hidden = (pins.data?.items || []).length;
  const next = (ses.data?.items || []).filter((x) => !x.data?.date || x.data.date >= today).sort((a, b) => String(a.data?.date || '').localeCompare(String(b.data?.date || '')))[0];
  return `<section class="card" data-key="reveals" aria-labelledby="pr-rev-h"><div class="card-h"><h2 id="pr-rev-h">${icon('eye')}${th('mj.prep.reveals')}</h2><a class="btn sm ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'documents' }))}">${th('nav.documents')}${icon('chev')}</a></div>
    ${next ? `<p class="banner">${icon('calendar')}<span>${th('mj.prep.nextSession', { title: next.title, when: fmtSlot(ctx, next.data?.date, next.data?.time) })}</span></p>` : ''}
    ${docs}
    <p class="small">${icon('pin')} ${th('mj.prep.hiddenPins', { n: hidden })} <a href="${esc(ctx.href({ cid: ctx.cid, view: 'carte' }))}">${th('nav.carte')}</a></p></section>`;
}

export default {
  id: 'preparation', title: 'nav.preparation', icon: 'scroll', nav: true, order: 60, roles: ['gm'],
  onEnter(ctx) {
    const n = ctx.route.params.get('n');
    if (n) setTimeout(() => document.getElementById('n-' + n)?.scrollIntoView({ block: 'center' }), 300);
  },
  render(ctx) {
    if (!ctx.campaign) return skel(3);
    if (!isGm(ctx)) return gmOnly(ctx);
    const { th, icon } = ctx;
    const all = ctx.ui.all === true;
    const q = ctx.use(notesKey(ctx, all));
    const wiki = ctx.use(wikiKey(ctx)).data?.items || [];
    const ck = ctx.use(checklistKey(ctx));
    const entry = ck.data?.items?.[0] || null;
    const focus = ctx.route.params.get('n');
    const notes = q.loading ? skel(3) : q.error ? errBox(ctx, q.error) : (() => {
      const items = (q.data?.items || []).filter((e) => !(e.data?.tags || []).includes(CHECK_TAG));
      return items.length ? `<div class="mj-notes">${items.map((e) => noteCard(ctx, e, wiki, focus === e.id)).join('')}</div>`
        : emptyBox(ctx, 'mj.prep.empty', `<button type="button" class="btn primary" data-a="prep-new">${icon('plus')}<span>${th('mj.prep.new')}</span></button>`);
    })();
    const filter = `<div class="seg sm" role="radiogroup" aria-label="${th('mj.prep.filter')}"><label><input type="radio" name="pf" value="prep" data-a="prep-filter"${all ? '' : ' checked'}><span>${th('mj.prep.filter.prep')}</span></label><label><input type="radio" name="pf" value="all" data-a="prep-filter"${all ? ' checked' : ''}><span>${th('mj.prep.filter.all')}</span></label></div>`;
    const done = (entry?.data?.items || []).filter((x) => x.done).length;
    return `${head(ctx, 'nav.preparation', 'mj.prep.intro', `<button type="button" class="btn primary" data-a="prep-new">${icon('plus')}<span>${th('mj.prep.new')}</span></button>`)}
      <div class="mj-prep" data-key="prep">
        <section class="stack tight" data-key="notes" aria-labelledby="pr-notes-h"><div class="row between"><h2 id="pr-notes-h" class="mj-h2">${th('mj.prep.notes')}</h2>${filter}</div>${notes}</section>
        <div class="stack">
          <section class="card" data-key="check" aria-labelledby="pr-ck-h"><div class="card-h"><h2 id="pr-ck-h">${icon('mjChecklist')}${th('mj.prep.checklist')}</h2>${done ? `<button type="button" class="btn sm ghost" data-a="prep-clear">${th('mj.prep.clearDone', { n: done })}</button>` : ''}</div>
            ${ck.loading ? skelLines(2) : checklistHtml(ctx, entry)}
            <form class="row nowrap mj-add" data-form="prep-check-add"><label class="sr" for="pr-ck-new">${th('mj.prep.checkAdd')}</label><input id="pr-ck-new" name="text" maxlength="300" placeholder="${th('mj.prep.checkPh')}" data-keep="1" required><button type="submit" class="btn primary" aria-label="${th('mj.prep.checkAdd')}">${icon('plus')}</button></form></section>
          ${revealsSection(ctx)}
        </div>
      </div>`;
  },
  actions: {
    'prep-new': (el, ctx) => editor(ctx),
    'prep-edit': (el, ctx) => {
      const e = (ctx.store.get(notesKey(ctx, ctx.ui.all === true))?.items || []).find((x) => x.id === el.dataset.id);
      if (e) editor(ctx, e);
    },
    'prep-filter': (el, ctx) => ctx.set({ all: el.value === 'all' }),
    'prep-del': async (el, ctx) => {
      const e = (ctx.store.get(notesKey(ctx, ctx.ui.all === true))?.items || []).find((x) => x.id === el.dataset.id);
      if (!e || !(await ctx.confirm(ctx.t('mj.prep.deleteQ', { title: e.title }), { danger: true, ok: ctx.t('mj.delete') }))) return;
      await ctx.api.del(ctx.path(`/entries/${e.id}`), { label: 'note' });
      refreshEntries(ctx);
      const restore = async () => { await ctx.api.post(ctx.path(`/entries/${e.id}/restore`), {}, { queue: false }); refreshEntries(ctx); };
      ctx.pushUndo(ctx.t('mj.prep.deleted'), restore);
      ctx.toast(ctx.t('mj.prep.deleted'), { action: { label: ctx.t('mj.undo'), run: restore } });
    },
    'mj-check': async (el, ctx) => { const entry = ctx.store.get(checklistKey(ctx))?.items?.[0]; if (entry) await checklistToggle(ctx, entry, el.dataset.id); },
    'mj-check-del': async (el, ctx) => {
      const entry = ctx.store.get(checklistKey(ctx))?.items?.[0];
      if (!entry) return;
      const removed = (entry.data?.items || []).find((x) => x.id === el.dataset.id);
      await patchData(ctx, entry, (d) => { d.items = (d.items || []).filter((x) => x.id !== el.dataset.id); return d; });
      if (removed) ctx.pushUndo(ctx.t('mj.prep.checkRemoved'), async () => { const cur = ctx.store.get(checklistKey(ctx))?.items?.[0] || (await ctx.api.get(checklistKey(ctx))).items[0]; await patchData(ctx, cur, (d) => { d.items = [...(d.items || []), removed]; return d; }); });
    },
    'prep-clear': async (el, ctx) => {
      const entry = ctx.store.get(checklistKey(ctx))?.items?.[0];
      if (!entry) return;
      const before = entry.data?.items || [];
      await patchData(ctx, entry, (d) => { d.items = (d.items || []).filter((x) => !x.done); return d; });
      ctx.pushUndo(ctx.t('mj.prep.cleared'), async () => { const cur = (await ctx.api.get(checklistKey(ctx))).items[0]; await patchData(ctx, cur, (d) => { d.items = before; return d; }); });
    },
    'prep-reveal': async (el, ctx) => { const e = (ctx.store.get(handoutsKey(ctx))?.items || []).find((x) => x.id === el.dataset.id); if (e) await revealHandout(ctx, e); },
  },
  forms: {
    'prep-check-add': async (form, ctx, v) => {
      const text = String(v.text || '').trim();
      if (!text) return;
      await checklistAdd(ctx, ctx.store.get(checklistKey(ctx))?.items?.[0] || null, text);
      form.reset();
      form.querySelector('input')?.focus();
    },
  },
};

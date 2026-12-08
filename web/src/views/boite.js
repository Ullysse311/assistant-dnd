/* Boîte « Au MJ » : un des trois gestes qui font circuler l'information (publier, écrire au MJ, révéler).
   Joueur : « Écrire au MJ » (question, passif secret, demande d'objet → entrée question en visibilité gm) et suivi de
   ses questions avec la réponse du MJ (dernier commentaire d'un MJ), marquer résolue (data.resolved, data.answer).
   MJ : les questions de tous, réponse privée (commentaire : le joueur est notifié) ou publiée (entrée publique liée,
   après confirmation), classer / rouvrir (état propre au MJ, gardé dans ses réglages de campagne). */
import { isGm, canCreate, head, skel, errBox, emptyBox, memberName, refreshEntries, patchData, confirmPublish, charName } from './_mj.js';
import { boxState, setBoxState, qOpen, qUnread, markSeen, lastGmAnswer, Q_KINDS } from './_mj-flows.js';
import { esc } from '../core/util.js';
import { sheet } from '../core/dom.js';
import { mdEntry } from './_shared.js';

const listAll = (ctx) => ctx.path('/entries?type=question&limit=100&full=1');
const listMine = (ctx) => ctx.path('/entries?type=question&owner=me&limit=50&full=1');
const detailKey = (ctx, id) => ctx.path(`/entries/${id}`);
const notifKey = (ctx) => `/api/notifications?campaign=${encodeURIComponent(ctx.cid)}&unread=1`;
const KIND_ICON = { question: 'question', secret: 'eye', item: 'bag' };

function kindPill(ctx, e) {
  const k = Q_KINDS.includes(e.data?.kind) ? e.data.kind : 'question';
  return `<span class="pill line">${ctx.icon(KIND_ICON[k])}${ctx.th('mj.box.kind.' + k)}</span>`;
}

// ------------------------------------------------------------ joueur
function writeForm(ctx) {
  const { th, icon } = ctx;
  const mine = (ctx.use(ctx.path('/characters'))?.data?.items || []).filter((c) => c.mine && c.status === 'active');
  const kind = ctx.ui.kind || 'question';
  return `<section class="card mj-write" data-key="write" aria-labelledby="mj-write-h">
    <div class="card-h"><h2 id="mj-write-h">${icon('send')}${th('mj.box.write')}</h2><span class="pill line">${icon('eye')}${th('vis.long.gm')}</span></div>
    <form class="stack tight" data-form="box-write">
      <div class="seg" role="radiogroup" aria-label="${th('mj.box.kindLabel')}">${Q_KINDS.map((k) => `<label><input type="radio" name="kind" value="${k}" data-a="box-kind"${k === kind ? ' checked' : ''}><span>${icon(KIND_ICON[k])}${th('mj.box.kind.' + k)}</span></label>`).join('')}</div>
      <div class="field"><label for="mj-q-title">${th('mj.box.titleLabel')}</label><input id="mj-q-title" name="title" maxlength="200" required data-keep="1" data-draft="box-title" placeholder="${th('mj.box.ph.' + kind)}" autocomplete="off"></div>
      <div class="field"><label for="mj-q-body">${th('mj.box.bodyLabel')}</label><textarea id="mj-q-body" name="body" rows="3" maxlength="4000" data-keep="1" data-draft="box-body" placeholder="${th('mj.box.bodyPh')}"></textarea></div>
      ${mine.length > 1 ? `<div class="field"><label for="mj-q-char">${th('mj.box.character')}</label><select id="mj-q-char" name="characterId">${mine.map((c) => `<option value="${esc(c.id)}"${c.id === ctx.character?.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>` : mine.length ? `<input type="hidden" name="characterId" value="${esc(mine[0].id)}">` : ''}
      <div class="row between"><span class="hint">${th('mj.box.privacy')}</span><button type="submit" class="btn primary">${icon('send')}<span>${th('mj.box.send')}</span></button></div>
    </form></section>`;
}

function answerBlock(ctx, e) {
  const { th } = ctx;
  if (e.data?.resolved && e.data?.answer) return `<div class="mj-answer"><b>${th('mj.box.answer')}</b><div class="prose">${ctx.md(e.data.answer)}</div></div>`;
  const d = ctx.use(detailKey(ctx, e.id));
  if (d.loading) return '<span class="skel"></span>';
  if (d.error) return '';
  const a = lastGmAnswer(ctx, d.data);
  const others = (d.data?.comments || []).filter((c) => c !== a);
  return `${a ? `<div class="mj-answer" data-key="ans-${esc(e.id)}"><b>${th('mj.box.answerFrom', { name: a.authorName })}</b> <span class="small muted">${esc(ctx.fmtRel(a.createdAt))}</span><div class="prose">${ctx.md(a.body)}</div></div>` : ''}
    ${others.length ? `<details class="mj-thread"><summary>${th('mj.box.thread', { n: others.length })}</summary>${others.map((c) => `<p class="small"><b>${esc(c.authorName)}</b> · ${esc(ctx.fmtRel(c.createdAt))}<br>${esc(c.body)}</p>`).join('')}</details>` : ''}`;
}
/** Statut côté joueur : brouillon (question privée jamais envoyée, ex. importée de Tobin HQ), en attente, répondu, résolu. */
function statusOf(ctx, e, detail) {
  if (e.data?.resolved) return 'resolved';
  if (e.visibility === 'private') return 'draft';
  return lastGmAnswer(ctx, detail) ? 'answered' : 'pending';
}
const STATUS_PILL = { draft: 'line', pending: 'line', answered: 'ok', resolved: '' };
const RANK = { answered: 0, pending: 1, draft: 2, resolved: 3 };

function playerRender(ctx) {
  const { th, esc, icon } = ctx;
  const q = ctx.use(listMine(ctx));
  const notes = ctx.use(notifKey(ctx));
  const answers = (notes.data?.items || []).filter((n) => n.kind === 'gm_answer');
  const chars = ctx.use(ctx.path('/characters')).data?.items || [];
  let list;
  if (q.loading) list = skel(3);
  else if (q.error) list = errBox(ctx, q.error);
  else {
    // le fil (commentaires du MJ) n'est chargé que pour les questions envoyées et ouvertes (8 au plus)
    const sent = (q.data?.items || []).filter((e) => e.visibility === 'gm' && !e.data?.resolved).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 8);
    const details = new Map(sent.map((e) => [e.id, ctx.use(detailKey(ctx, e.id)).data]));
    const items = (q.data?.items || []).map((e) => ({ e, st: statusOf(ctx, e, details.get(e.id)) }))
      .sort((a, b) => RANK[a.st] - RANK[b.st] || String(b.e.createdAt).localeCompare(String(a.e.createdAt)));
    list = items.length ? `<div class="stack tight mj-qlist">${items.map(({ e, st }) => {
      const withThread = details.has(e.id) || e.data?.resolved;
      return `<article class="card mj-q mj-q-${st}" data-key="q-${esc(e.id)}" id="q-${esc(e.id)}" aria-labelledby="qt-${esc(e.id)}">
        <div class="row between"><div class="row">${kindPill(ctx, e)}<span class="pill ${STATUS_PILL[st]}">${th('mj.box.status.' + st)}</span></div><span class="small muted">${esc(ctx.fmtRel(e.createdAt))}</span></div>
        <h3 id="qt-${esc(e.id)}">${esc(e.title)}</h3>${e.body ? `<div class="prose small">${mdEntry(ctx, e)}</div>` : ''}
        ${e.characterId ? `<p class="small muted">${icon('user')} ${esc(charName(chars, e.characterId))}</p>` : ''}
        ${st === 'draft' ? `<p class="small muted">${icon('lock')} ${th('mj.box.draftHint')}</p>` : withThread ? answerBlock(ctx, e) : ''}
        <div class="row end">${e.canWrite ? `${st === 'draft' ? `<button type="button" class="btn sm primary" data-a="box-senddraft" data-id="${esc(e.id)}">${icon('send')}<span>${th('mj.box.send')}</span></button>` : `<button type="button" class="btn sm ghost" data-a="box-more" data-id="${esc(e.id)}">${icon('chat')}<span>${th('mj.box.addMore')}</span></button>`}
          ${e.data?.resolved ? `<button type="button" class="btn sm" data-a="box-reopen" data-id="${esc(e.id)}">${icon('undo')}<span>${th('mj.box.reopen')}</span></button>` : st === 'draft' ? '' : `<button type="button" class="btn sm" data-a="box-resolve" data-id="${esc(e.id)}">${icon('check')}<span>${th('mj.box.resolve')}</span></button>`}
          <button type="button" class="iconbtn sm" data-a="box-delete" data-id="${esc(e.id)}" aria-label="${th('mj.box.delete', { title: e.title })}">${icon('trash')}</button>` : ''}</div>
      </article>`;
    }).join('')}</div>` : emptyBox(ctx, 'mj.box.mineEmpty');
  }
  const banner = answers.length ? `<div class="banner ok mj-notice" data-key="notice" role="status">${icon('mjBell')}<div class="grow"><b>${th('mj.box.newAnswers', { n: answers.length })}</b><div class="small mj-notice-l">${answers.slice(0, 3).map((n) => `<button type="button" class="mj-linkbtn" data-a="box-goto" data-id="${esc(n.payload?.entryId || '')}">${icon('chev')}<span>${esc(n.payload?.title || '')}</span></button>`).join('')}</div></div><button type="button" class="btn sm" data-a="box-seen">${icon('check')}<span>${th('mj.box.markRead')}</span></button></div>` : '';
  return `${head(ctx, 'nav.boite', 'mj.box.intro', '', '')}${banner}${canCreate(ctx) ? writeForm(ctx) : `<p class="banner">${icon('lock')}${th(ctx.campaign?.archivedAt ? 'cv.archived.sub' : 'mj.guest')}</p>`}
    <section aria-labelledby="mj-mine-h" data-key="mine"><h2 id="mj-mine-h" class="mj-h2">${th('mj.box.mine')}</h2>${list}</section>`;
}

// ------------------------------------------------------------ MJ
function gmRender(ctx) {
  const { th, esc, icon } = ctx;
  const q = ctx.use(listAll(ctx));
  const chars = ctx.use(ctx.path('/characters')).data?.items || [];
  const filter = ctx.ui.filter || 'open';
  if (q.loading) return `${head(ctx, 'nav.boite', 'mj.box.gmIntro')}${skel(4)}`;
  if (q.error) return `${head(ctx, 'nav.boite', 'mj.box.gmIntro')}${errBox(ctx, q.error)}`;
  const st = boxState(ctx);
  const all = (q.data?.items || []).filter((e) => !e.mine);
  const open = all.filter((e) => qOpen(ctx, e, st));
  const items = (filter === 'open' ? open : all).slice().sort((a, b) => (qUnread(ctx, b, st) ? 1 : 0) - (qUnread(ctx, a, st) ? 1 : 0) || String(b.createdAt).localeCompare(String(a.createdAt)));
  const focus = ctx.route.params.get('q');
  const tabs = `<div class="seg" role="radiogroup" aria-label="${th('mj.box.filter')}"><label><input type="radio" name="bf" value="open" data-a="box-filter"${filter === 'open' ? ' checked' : ''}><span>${th('mj.box.filter.open', { n: open.length })}</span></label><label><input type="radio" name="bf" value="all" data-a="box-filter"${filter === 'all' ? ' checked' : ''}><span>${th('mj.box.filter.all', { n: all.length })}</span></label></div>`;
  const list = items.length ? `<h2 class="sr" data-key="list-h">${th('mj.box.listH')}</h2><div class="stack tight mj-qlist">${items.map((e) => {
    const unread = qUnread(ctx, e, st);
    const done = !qOpen(ctx, e, st);
    return `<article class="card mj-q${unread ? ' mj-unread' : ''}${focus === e.id ? ' mj-focus' : ''}" data-key="q-${esc(e.id)}" id="q-${esc(e.id)}" aria-labelledby="qt-${esc(e.id)}">
      <div class="row between"><div class="row">${unread ? `<span class="mj-dot" aria-hidden="true"></span><span class="sr">${th('mj.unread')}</span>` : ''}${kindPill(ctx, e)}${e.data?.resolved ? `<span class="pill">${th('mj.box.status.resolved')}</span>` : st.done[e.id] ? `<span class="pill">${th('mj.box.filed')}</span>` : ''}</div><span class="small muted">${esc(ctx.fmtRel(e.createdAt))}</span></div>
      <h3 id="qt-${esc(e.id)}">${esc(e.title)}</h3>
      <p class="small muted">${th('mj.box.from', { name: e.ownerName || memberName(ctx, e.ownerId) })}${e.characterId && charName(chars, e.characterId) ? ` · ${icon('user')} ${esc(charName(chars, e.characterId))}` : ''}</p>
      ${e.body ? `<div class="prose small">${mdEntry(ctx, e)}</div>` : ''}
      ${e.data?.resolved && e.data?.answer ? `<div class="mj-answer"><b>${th('mj.box.answer')}</b><div class="prose small">${ctx.md(e.data.answer)}</div></div>` : ''}
      <div class="row end">${unread ? `<button type="button" class="btn sm ghost" data-a="box-markseen" data-id="${esc(e.id)}">${icon('check')}<span>${th('mj.box.markRead')}</span></button>` : ''}
        ${done ? (st.done[e.id] ? `<button type="button" class="btn sm" data-a="box-unfile" data-id="${esc(e.id)}">${icon('undo')}<span>${th('mj.box.reopen')}</span></button>` : '') : `<button type="button" class="btn sm" data-a="box-file" data-id="${esc(e.id)}">${icon('check')}<span>${th('mj.box.file')}</span></button>`}
        <button type="button" class="btn sm primary" data-a="box-answer" data-id="${esc(e.id)}">${icon('chat')}<span>${th('mj.box.reply')}</span></button></div>
    </article>`;
  }).join('')}</div>` : emptyBox(ctx, filter === 'open' ? 'mj.box.gmEmpty' : 'mj.box.gmNone');
  return `${head(ctx, 'nav.boite', 'mj.box.gmIntro', '', '')}<div class="row between" data-key="bar">${tabs}</div>${list}`;
}

/** Feuille de réponse du MJ : fil, réponse privée (commentaire) ou publiée (entrée publique + commentaire). */
async function answerSheet(ctx, e) {
  markSeen(ctx, e);
  const s = sheet({
    title: `${ctx.icon('chat')} ${esc(e.title)}`, wide: true, cls: 'mj-answer-sheet',
    body: '<span class="skel"></span><span class="skel"></span>',
    foot: `<button type="button" class="btn ghost" data-close>${ctx.th('ui.cancel')}</button><button type="button" class="btn" data-publish>${ctx.icon('users')}<span>${ctx.th('mj.box.publishAnswer')}</span></button><button type="button" class="btn primary" data-private>${ctx.icon('send')}<span>${ctx.th('mj.box.privateAnswer')}</span></button>`,
  });
  let detail = null;
  try { detail = await ctx.api.get(ctx.path(`/entries/${e.id}`)); } catch (err) { s.setBody(`<p class="bad">${esc(err.message)}</p>`); return; }
  const thread = (detail.comments || []).map((c) => `<li><b>${esc(c.authorName)}</b> <span class="small muted">${esc(ctx.fmtRel(c.createdAt))}</span><div class="prose small">${ctx.md(c.body)}</div></li>`).join('');
  s.setBody(`<p class="small muted">${ctx.th('mj.box.from', { name: e.ownerName })} · ${ctx.th('mj.box.kind.' + (e.data?.kind || 'question'))}</p>${e.body ? `<div class="prose card inner">${ctx.md(e.body)}</div>` : ''}
    ${thread ? `<h3 class="mj-sub">${ctx.th('mj.box.threadTitle')}</h3><ul class="mj-comments">${thread}</ul>` : ''}
    <div class="field"><label for="mj-ans">${ctx.th('mj.box.yourAnswer')}</label><textarea id="mj-ans" rows="5" maxlength="5000" placeholder="${ctx.th('mj.box.answerPh')}"></textarea><p class="hint">${ctx.th('mj.box.answerHint', { name: e.ownerName })}</p></div><div class="form-err" role="alert"></div>`);
  const ta = s.el.querySelector('#mj-ans');
  setTimeout(() => ta?.focus(), 40);
  const err = (m) => { s.el.querySelector('.form-err').textContent = m; };
  s.el.querySelector('[data-private]').onclick = async (ev) => {
    const btn = ev.currentTarget;
    const body = ta.value.trim();
    if (!body) { err(ctx.t('mj.box.answerEmpty')); ta.focus(); return; }
    btn.disabled = true;
    try {
      await ctx.api.post(ctx.path(`/entries/${e.id}/comments`), { body }, { queue: false, label: 'comment' });
      ctx.store.invalidate(ctx.path(`/entries/${e.id}`));
      s.close(true);
      ctx.toast(ctx.t('mj.box.answered', { name: e.ownerName }), { type: 'ok' });
    } catch (x) { btn.disabled = false; err(x.message); }
  };
  s.el.querySelector('[data-publish]').onclick = async () => {
    const body = ta.value.trim();
    if (!body) { err(ctx.t('mj.box.answerEmpty')); ta.focus(); return; }
    const v = await ctx.form({
      title: ctx.t('mj.box.publishTitle'),
      intro: `<p>${ctx.th('mj.box.publishIntro')}</p>`,
      fields: [{ id: 'title', label: ctx.t('mj.titleField'), value: e.title, required: true, maxlength: 200 }, { id: 'body', label: ctx.t('mj.textField'), type: 'textarea', rows: 6, value: body, required: true }],
      ok: ctx.t('mj.box.publishOk'),
    });
    if (!v || !(await confirmPublish(ctx, ctx.t('mj.box.publishConfirm')))) return;
    try {
      const pub = await ctx.api.post(ctx.path('/entries'), { type: 'note', title: v.title, body: v.body, visibility: 'group', data: { tags: ['gm-answer'], question: e.id } }, { queue: false, label: 'note' });
      await ctx.api.post(ctx.path(`/entries/${e.id}/comments`), { body: `${body}\n\n${ctx.t('mj.box.publishedAs')} [[entry:${pub.id}|${v.title.replace(/[\]|]/g, ' ')}]]` }, { queue: false, label: 'comment' });
      refreshEntries(ctx);
      s.close(true);
      ctx.toast(ctx.t('mj.box.published'), { type: 'ok' });
    } catch (x) { err(x.message); }
  };
}

function findQ(ctx, id) {
  return (ctx.store.get(listAll(ctx))?.items || []).concat(ctx.store.get(listMine(ctx))?.items || []).find((x) => x.id === id);
}

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'boite', title: 'nav.boite', icon: 'mjInbox', nav: true, order: 30, roles: ['gm', 'player'] };
export default {
  ...lazy,
  onEnter(ctx) {
    if (ctx.route.params.get('new') === '1') setTimeout(() => document.getElementById('mj-q-title')?.focus(), 80);
    const q = ctx.route.params.get('q');
    if (q) setTimeout(() => document.getElementById('q-' + q)?.scrollIntoView({ block: 'center' }), 300);
  },
  render(ctx) { if (!ctx.campaign) return skel(3); return isGm(ctx) ? gmRender(ctx) : playerRender(ctx); },
  actions: {
    'box-kind': (el, ctx) => ctx.set({ kind: el.value }),
    'box-filter': (el, ctx) => ctx.set({ filter: el.value }),
    'box-answer': (el, ctx) => { const e = findQ(ctx, el.dataset.id); if (e) return answerSheet(ctx, e); return null; },
    'box-markseen': (el, ctx) => { const e = findQ(ctx, el.dataset.id); if (e) markSeen(ctx, e); },
    'box-file': (el, ctx) => {
      const id = el.dataset.id;
      setBoxState(ctx, (s) => { s.done[id] = true; s.seen[id] = new Date().toISOString(); return s; });
      ctx.toast(ctx.t('mj.box.filedToast'));
      ctx.pushUndo(ctx.t('mj.box.file'), () => setBoxState(ctx, (s) => { delete s.done[id]; return s; }));
    },
    'box-unfile': (el, ctx) => setBoxState(ctx, (s) => { delete s.done[el.dataset.id]; return s; }),
    'box-seen': async (el, ctx) => {
      const ids = (ctx.store.get(notifKey(ctx))?.items || []).filter((n) => n.kind === 'gm_answer').map((n) => n.id);
      if (ids.length) await ctx.api.post('/api/notifications/read', { ids }, { label: 'prefs' });
      ctx.store.invalidate('/api/notifications');
    },
    'box-goto': (el) => {
      const card = document.getElementById('q-' + el.dataset.id);
      if (card) { card.scrollIntoView({ block: 'center', behavior: 'smooth' }); card.classList.add('mj-focus'); setTimeout(() => card.classList.remove('mj-focus'), 2000); }
    },
    'box-senddraft': async (el, ctx) => {
      const e = findQ(ctx, el.dataset.id);
      if (!e) return;
      await ctx.api.post(ctx.path(`/entries/${e.id}/visibility`), { visibility: 'gm' }, { queue: false, label: 'note' });
      refreshEntries(ctx);
      ctx.toast(ctx.t('mj.box.sent'), { type: 'ok' });
      ctx.pushUndo(ctx.t('mj.box.send'), async () => { await ctx.api.post(ctx.path(`/entries/${e.id}/visibility`), { visibility: 'private' }, { queue: false }); refreshEntries(ctx); });
    },
    'box-resolve': async (el, ctx) => {
      const e = findQ(ctx, el.dataset.id);
      if (!e) return;
      const detail = ctx.store.get(detailKey(ctx, e.id)) || await ctx.api.get(detailKey(ctx, e.id));
      const a = lastGmAnswer(ctx, detail);
      await patchData(ctx, e, (d) => { d.resolved = true; if (a) d.answer = a.body; d.resolvedAt = new Date().toISOString(); return d; });
      ctx.toast(ctx.t('mj.box.resolvedToast'), { type: 'ok' });
      ctx.pushUndo(ctx.t('mj.box.resolve'), async () => { const cur = await ctx.api.get(detailKey(ctx, e.id)); await patchData(ctx, cur, (d) => { d.resolved = false; return d; }); });
    },
    'box-reopen': async (el, ctx) => { const e = findQ(ctx, el.dataset.id); if (e) await patchData(ctx, e, (d) => { d.resolved = false; return d; }); },
    'box-more': async (el, ctx) => {
      const e = findQ(ctx, el.dataset.id);
      if (!e) return;
      const v = await ctx.form({ title: ctx.t('mj.box.addMore'), fields: [{ id: 'body', label: ctx.t('mj.box.moreLabel'), type: 'textarea', rows: 4, required: true, autofocus: true, maxlength: 4000 }], ok: ctx.t('mj.box.send') });
      if (!v) return;
      const res = await ctx.api.post(ctx.path(`/entries/${e.id}/comments`), { body: v.body }, { label: 'comment' });
      // un commentaire ne change pas la date de l'entrée : on la touche pour que le MJ la voie de nouveau « non lue »
      if (!res.queued) await patchData(ctx, e, (d) => ({ ...d, followUpAt: new Date().toISOString() })).catch(() => {});
      ctx.store.invalidate(detailKey(ctx, e.id));
      ctx.toast(ctx.t('mj.box.sentMore'), { type: 'ok' });
    },
    'box-delete': async (el, ctx) => {
      const e = findQ(ctx, el.dataset.id);
      if (!e || !(await ctx.confirm(ctx.t('mj.box.deleteQ', { title: e.title }), { danger: true, ok: ctx.t('mj.delete') }))) return;
      await ctx.api.del(ctx.path(`/entries/${e.id}`), { label: 'note' });
      refreshEntries(ctx);
      ctx.pushUndo(ctx.t('mj.box.deleted'), async () => { await ctx.api.post(ctx.path(`/entries/${e.id}/restore`), {}, { queue: false }); refreshEntries(ctx); });
      ctx.toast(ctx.t('mj.box.deleted'), { action: { label: ctx.t('mj.undo'), run: async () => { await ctx.api.post(ctx.path(`/entries/${e.id}/restore`), {}, { queue: false }); refreshEntries(ctx); } } });
    },
  },
  forms: {
    'box-write': async (form, ctx, v) => {
      const title = String(v.title || '').trim();
      if (!title) { form.querySelector('[name="title"]')?.focus(); ctx.toast(ctx.t('ui.required', { label: ctx.t('mj.box.titleLabel') }), { type: 'warn' }); return; }
      const kind = Q_KINDS.includes(v.kind) ? v.kind : 'question';
      const res = await ctx.api.post(ctx.path('/entries'), { type: 'question', title, body: String(v.body || '').trim(), visibility: 'gm', characterId: v.characterId || undefined, data: { kind, resolved: false } }, { label: 'note' });
      form.reset();
      ctx.set({ kind: 'question' });
      if (res.queued) ctx.toast(ctx.t('sync.queuedToast'), { type: 'warn' });
      else { ctx.toast(ctx.t('mj.box.sent'), { type: 'ok' }); ctx.play('ok'); }
      refreshEntries(ctx);
    },
  },
};

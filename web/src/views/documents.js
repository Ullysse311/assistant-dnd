/* Documents révélés (handouts). MJ : préparer lettres, cartes, images, PDF (fichier en visibilité gm, entrée handout
   en visibilité gm avec data.assetId, data.revealAt facultatif), puis Révéler (confirmation → le fichier et l'entrée
   passent au groupe ; le serveur notifie tout le monde). Joueurs : galerie des documents révélés, visionneuse plein
   écran (zoom au doigt, à la molette, aux boutons), PDF en lien. Les nouveautés arrivent en temps réel.
   3.1 (lot 6, MJ10) : documents à révéler par morceaux (lettre déchirée, carte en fragments, énigme) : _morceaux.js ;
   un joueur voit aussi les documents qu'on lui a donnés à lui seul (visibilité « choisie »). */
import { isGm, canCreate, head, skel, errBox, emptyBox, byline, assetUrl, uploadFile, imageSize, MAX_MB, refreshEntries, viewer, pzAction, pzKeys, installPanZoom, todayIso } from './_mj.js';
import { revealHandout, hideHandout } from './_mj-flows.js';
import { esc } from '../core/util.js';
import { sheet } from '../core/dom.js';
import * as MX from './_morceaux.js';

const KINDS = ['letter', 'map', 'image', 'other'];
const KIND_ICON = { letter: 'mjLetter', map: 'map', image: 'mjImage', other: 'mjFile' };
const prepKey = (ctx) => ctx.path('/entries?type=handout&owner=me&visibility=shared&limit=100&full=1'); // filtrés : gm et choisis
const pubKey = (ctx) => ctx.path('/entries?type=handout&visibility=group&limit=100&full=1');
// joueur : aussi les documents donnés à lui seul (3.1, MJ10)
const mineKey = (ctx) => ctx.path('/entries?type=handout&visibility=shared&limit=100&full=1');
const known = new Map(); // cid → ensemble des documents révélés déjà vus (pour signaler les nouveaux)

function thumb(ctx, e, { big = false } = {}) {
  const mime = e.data?.mime || '';
  if (e.data?.assetId && /^image\//.test(mime)) return `<img class="mj-thumb${big ? ' big' : ''}" src="${esc(assetUrl(ctx, e.data.assetId))}" alt="" loading="lazy" decoding="async">`;
  const k = KINDS.includes(e.data?.kind) ? e.data.kind : mime === 'application/pdf' ? 'other' : 'letter';
  return `<span class="mj-thumb mj-thumb-ic${big ? ' big' : ''}" aria-hidden="true">${ctx.icon(mime === 'application/pdf' ? 'mjFile' : KIND_ICON[k])}${mime === 'application/pdf' ? '<b>PDF</b>' : ''}</span>`;
}

function card(ctx, e, { gm = false } = {}) {
  const { th, icon } = ctx;
  const today = todayIso();
  const due = gm && e.data?.revealAt && e.data.revealAt <= today;
  const kind = KINDS.includes(e.data?.kind) ? e.data.kind : 'other';
  if (MX.estEnMorceaux(e)) return MX.carteHtml(ctx, e, { gm });
  return `<article class="card mj-doc${e.visibility === 'group' ? ' revealed' : ''}" data-key="d-${esc(e.id)}" aria-labelledby="dt-${esc(e.id)}">
    <button type="button" class="mj-doc-open" data-a="doc-open" data-id="${esc(e.id)}" aria-label="${th('mj.doc.openLabel', { title: e.title })}">${thumb(ctx, e)}</button>
    <div class="mj-doc-b"><h3 id="dt-${esc(e.id)}">${esc(e.title)}</h3>
      <div class="row"><span class="pill line">${icon(KIND_ICON[kind])}${th('mj.doc.kind.' + kind)}</span>${gm ? (e.data?.revealAt ? `<span class="pill ${due ? 'warn' : 'line'}">${icon('calendar')}${due ? th('mj.doc.due') : esc(ctx.fmtDate(e.data.revealAt, 'medium'))}</span>` : '') : ''}</div>
      ${e.body ? `<p class="small muted mj-clamp">${esc(e.body.slice(0, 160))}</p>` : ''}
      ${e.visibility === 'group' ? byline(ctx, e, { verb: 'revealed' }) : `<span class="small muted">${icon('eyeoff')} ${th('mj.doc.secret')}</span>`}
      ${gm ? `<div class="row end">${e.visibility === 'group' ? `<button type="button" class="btn sm ghost" data-a="doc-hide" data-id="${esc(e.id)}">${icon('eyeoff')}<span>${th('mj.doc.hide')}</span></button>`
        : `<button type="button" class="iconbtn sm" data-a="doc-edit" data-id="${esc(e.id)}" aria-label="${th('mj.doc.edit', { title: e.title })}">${icon('edit')}</button><button type="button" class="iconbtn sm" data-a="doc-delete" data-id="${esc(e.id)}" aria-label="${th('mj.doc.delete', { title: e.title })}">${icon('trash')}</button><button type="button" class="btn sm primary" data-a="doc-reveal" data-id="${esc(e.id)}">${icon('eye')}<span>${th('mj.doc.reveal')}</span></button>`}</div>` : ''}
    </div></article>`;
}

/** Signale (toast) les documents révélés arrivés pendant qu'on regarde. */
function noticeNew(ctx, items) {
  const set = known.get(ctx.cid);
  const ids = items.map((e) => e.id);
  if (!set) { known.set(ctx.cid, new Set(ids)); return; }
  const fresh = items.filter((e) => !set.has(e.id) && !e.mine);
  for (const id of ids) set.add(id);
  if (fresh.length) setTimeout(() => { ctx.toast(ctx.t('mj.doc.newToast', { title: fresh[0].title }), { type: 'ok' }); ctx.announce(ctx.t('mj.doc.newToast', { title: fresh[0].title })); ctx.play('ok'); }, 0);
}

function gallery(ctx, q, gm) {
  if (q.loading) return skel(3);
  if (q.error) return errBox(ctx, q.error);
  const items = q.data?.items || [];
  noticeNew(ctx, items);
  if (!items.length) return emptyBox(ctx, gm ? 'mj.doc.noneRevealedGm' : ctx.campaign?.settings?.tenue === 'joueurs' ? 'rv.doc.none' : 'mj.doc.noneRevealed');
  return `<div class="mj-docs">${items.map((e) => card(ctx, e, { gm: gm && e.mine })).join('')}</div>`;
}

/** Feuille « Préparer un document » / « Modifier » (fichier facultatif ; tout reste secret jusqu'à la révélation). */
function docSheet(ctx, e = null) {
  const kind = e?.data?.kind || 'letter';
  const body = `<form class="form" novalidate>
    <div class="field full"><label for="doc-title">${ctx.th('mj.titleField')} <span class="req" aria-hidden="true">*</span></label><input id="doc-title" name="title" maxlength="200" required value="${esc(e?.title || '')}" autocomplete="off"></div>
    <fieldset class="field full"><legend>${ctx.th('mj.doc.kindLabel')}</legend><div class="seg">${KINDS.map((k) => `<label><input type="radio" name="kind" value="${k}"${k === kind ? ' checked' : ''}><span>${ctx.icon(KIND_ICON[k])}${ctx.th('mj.doc.kind.' + k)}</span></label>`).join('')}</div></fieldset>
    <div class="field full"><label for="doc-body">${ctx.th('mj.doc.text')}</label><textarea id="doc-body" name="body" rows="5" maxlength="20000" placeholder="${ctx.th('mj.doc.textPh')}">${esc(e?.body || '')}</textarea></div>
    ${e ? '' : `<div class="field full"><label for="doc-file">${ctx.th('mj.doc.file')}</label><input id="doc-file" name="file" type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif,application/pdf"><span class="hint">${ctx.th('mj.doc.fileHint', { n: MAX_MB })}</span></div>`}
    <div class="field"><label for="doc-at">${ctx.th('mj.doc.revealAt')}</label><input id="doc-at" name="revealAt" type="date" value="${esc(e?.data?.revealAt || '')}"><span class="hint">${ctx.th('mj.doc.revealAtHint')}</span></div>
    <div class="form-err" role="alert"></div><button type="submit" hidden></button></form>`;
  const s = sheet({
    title: `${ctx.icon('mjLetter')} ${ctx.th(e ? 'mj.doc.editTitle' : 'mj.doc.new')}`, body, wide: true,
    foot: `<span class="pill line">${ctx.icon('eye')}${ctx.th('mj.doc.secret')}</span><button type="button" class="btn ghost" data-close>${ctx.th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${ctx.icon('check')}<span>${ctx.th(e ? 'ui.save' : 'mj.doc.prepare')}</span></button>`,
  });
  const f = s.el.querySelector('form');
  const err = (m) => { f.querySelector('.form-err').textContent = m; };
  const el = (n) => f.querySelector(`[name="${n}"]`);
  setTimeout(() => el('title')?.focus(), 40);
  const ok = s.el.querySelector('[data-ok]');
  const submit = async (ev) => {
    ev?.preventDefault();
    const title = el('title').value.trim();
    if (!title) { err(ctx.t('ui.required', { label: ctx.t('mj.titleField') })); el('title').focus(); return; }
    const file = el('file')?.files?.[0] || null;
    if (file && file.size > MAX_MB * 1024 * 1024) { err(ctx.t('mj.doc.tooBig', { n: MAX_MB })); return; }
    const data = { ...(e?.data || {}), kind: f.querySelector('input[name="kind"]:checked')?.value || 'letter', revealAt: el('revealAt').value || null };
    ok.disabled = true;
    try {
      if (e) {
        await ctx.api.patch(ctx.path(`/entries/${e.id}`), { title, body: el('body').value, data, ifVersion: e.version }, { queue: false, label: 'note' });
      } else {
        if (file) {
          const size = await imageSize(file);
          const a = await uploadFile(ctx, file, 'gm');
          Object.assign(data, { assetId: a.id, mime: a.mime, ...(size || {}) });
        }
        await ctx.api.post(ctx.path('/entries'), { type: 'handout', title, body: el('body').value, visibility: 'gm', data }, { queue: false, label: 'note' });
      }
      refreshEntries(ctx);
      s.close(true);
      ctx.toast(ctx.t(e ? 'ui.saved' : 'mj.doc.prepared', { title }), { type: 'ok' });
    } catch (x) {
      ok.disabled = false;
      err(x.status === 409 ? ctx.t('mj.err.conflict') : x.message);
    }
  };
  f.addEventListener('submit', submit);
  ok.onclick = submit;
}

function findDoc(ctx, id) { return [...(ctx.store.get(prepKey(ctx))?.items || []), ...(ctx.store.get(pubKey(ctx))?.items || []), ...(ctx.store.get(mineKey(ctx))?.items || [])].find((x) => x.id === id); }

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'documents', title: 'nav.documents', icon: 'mjLetter', nav: true, order: 35 };
export default {
  ...lazy,
  onEnter() { installPanZoom(); },
  render(ctx) {
    const gm = isGm(ctx);
    if (!gm) {
      const pub = ctx.use(mineKey(ctx));
      return `${head(ctx, 'nav.documents', ctx.campaign?.settings?.tenue === 'joueurs' ? 'rv.doc.intro' : 'mj.doc.intro')}${MX.sectionHtml(ctx)}<section data-key="gal" aria-label="${ctx.th('mj.doc.revealedList')}">${gallery(ctx, pub, false)}</section>`;
    }
    const pub = ctx.use(pubKey(ctx));
    const prep = ctx.use(prepKey(ctx));
    const prepItems = (prep.data?.items || []).filter((e) => e.visibility === 'gm' || e.visibility === 'custom');
    const tools = canCreate(ctx) ? `<button type="button" class="btn" data-a="mx-new">${ctx.icon('mxPiece')}<span>${ctx.th('monde.mx.new')}</span></button><button type="button" class="btn primary" data-a="doc-new">${ctx.icon('plus')}<span>${ctx.th('mj.doc.new')}</span></button>` : '';
    const ready = prep.loading ? skel(2) : prep.error ? errBox(ctx, prep.error) : prepItems.length
      ? `<div class="mj-docs">${prepItems.slice().sort((a, b) => String(a.data?.revealAt || '9999').localeCompare(String(b.data?.revealAt || '9999'))).map((e) => card(ctx, e, { gm: true })).join('')}</div>`
      : emptyBox(ctx, 'mj.doc.noneReady', `<button type="button" class="btn primary" data-a="doc-new">${ctx.icon('plus')}<span>${ctx.th('mj.doc.new')}</span></button>`);
    return `${head(ctx, 'nav.documents', 'mj.doc.gmIntro', tools)}${MX.sectionHtml(ctx)}
      <section class="stack tight" data-key="ready" aria-labelledby="doc-ready-h"><h2 id="doc-ready-h" class="mj-h2">${ctx.icon('eyeoff')} ${ctx.th('mj.doc.ready')}</h2>${ready}</section>
      <section class="stack tight" data-key="gal" aria-labelledby="doc-pub-h"><h2 id="doc-pub-h" class="mj-h2">${ctx.icon('eye')} ${ctx.th('mj.doc.revealedList')}</h2>${gallery(ctx, pub, true)}</section>`;
  },
  keys: { pz: (ev, el) => pzKeys(ev, el) },
  forms: { ...MX.morceauxForms },
  actions: {
    ...MX.morceauxActions,
    'doc-new': (el, ctx) => docSheet(ctx),
    'doc-edit': (el, ctx) => { const e = findDoc(ctx, el.dataset.id); if (e) docSheet(ctx, e); },
    'doc-reveal': async (el, ctx) => { const e = findDoc(ctx, el.dataset.id); if (e) await revealHandout(ctx, e); },
    'doc-hide': async (el, ctx) => { const e = findDoc(ctx, el.dataset.id); if (e) await hideHandout(ctx, e); },
    'doc-delete': async (el, ctx) => {
      const e = findDoc(ctx, el.dataset.id);
      if (!e || !(await ctx.confirm(ctx.t('mj.doc.deleteQ', { title: e.title }), { danger: true, ok: ctx.t('mj.delete') }))) return;
      await ctx.api.del(ctx.path(`/entries/${e.id}`), { queue: false });
      refreshEntries(ctx);
      const restore = async () => { await ctx.api.post(ctx.path(`/entries/${e.id}/restore`), {}, { queue: false }); refreshEntries(ctx); };
      ctx.pushUndo(ctx.t('mj.doc.deleted', { title: e.title }), restore);
      ctx.toast(ctx.t('mj.doc.deleted', { title: e.title }), { action: { label: ctx.t('mj.undo'), run: restore } });
    },
    'doc-open': (el, ctx) => {
      const e = findDoc(ctx, el.dataset.id);
      if (!e) return;
      viewer(ctx, { title: e.title, body: e.body, url: e.data?.assetId ? assetUrl(ctx, e.data.assetId) : '', mime: e.data?.mime || '', by: e.visibility === 'group' ? byline(ctx, e, { verb: 'revealed' }) : '' });
    },
    'mj-pz': (el) => pzAction(el),
  },
};

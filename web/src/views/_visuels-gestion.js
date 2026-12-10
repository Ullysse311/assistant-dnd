/* Gestes des visuels des fiches de règles (4.0, lot B, chantier visuels), chargés à la demande depuis _visuels.js :
   envoi d'une image (recadrage et réduction dans le navigateur, Canvas, aucune bibliothèque ; ou choix d'un fichier de la
   campagne pour le MJ), crédit, « montrer aux joueurs », retrait, propositions des joueurs (accepter, refuser avec
   motif), réglage « acceptées d'office », historique. Le serveur vérifie tout (services/visuels.js). */
import { recadrage, nettoyerCredit, IMAGE_LICENSES } from '../../../shared/visuels.js';

const IMAGES = 'image/png,image/jpeg,image/webp,image/gif,image/avif';
const MAX = 1024;

const enBlob = (c, type, q) => new Promise((ok) => {
  if (typeof c.convertToBlob === 'function') c.convertToBlob({ type, quality: q }).then(ok, () => ok(null));
  else c.toBlob((b) => ok(b), type, q);
});
const toile = (w, h) => (typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }));

/**
 * Image prête à l'envoi : recadrée (carré centré ou entière), réduite à 1024 px au plus et réencodée (WebP, sinon PNG) ;
 * les métadonnées de la photo (lieu, appareil) ne partent pas. Navigateur sans Canvas : le fichier d'origine.
 */
export async function preparer(file, cadre) {
  if (typeof createImageBitmap !== 'function') return file;
  let bmp = null;
  try {
    bmp = await createImageBitmap(file);
    const r = recadrage(bmp.width, bmp.height, { cadre, max: MAX });
    const c = toile(r.w, r.h);
    const g = c.getContext('2d');
    if (!g) return file;
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, r.sx, r.sy, r.sw, r.sh, 0, 0, r.w, r.h);
    let blob = await enBlob(c, 'image/webp', 0.86);
    if (!blob || blob.type !== 'image/webp') blob = await enBlob(c, 'image/png');
    if (!blob) return file;
    return new File([blob], blob.type === 'image/webp' ? 'visuel.webp' : 'visuel.png', { type: blob.type, lastModified: Date.now() });
  } catch {
    return file;
  } finally { bmp?.close?.(); }
}
/** Aperçu du recadrage dans la feuille (petit canvas). */
async function apercu(box, file, cadre) {
  if (!box) return;
  if (!file || typeof createImageBitmap !== 'function') { box.replaceChildren(); return; }
  try {
    const bmp = await createImageBitmap(file);
    const r = recadrage(bmp.width, bmp.height, { cadre, max: 240 });
    const c = Object.assign(document.createElement('canvas'), { width: r.w, height: r.h });
    c.className = 'vis-prev-c';
    c.getContext('2d')?.drawImage(bmp, r.sx, r.sy, r.sw, r.sh, 0, 0, r.w, r.h);
    bmp.close?.();
    box.replaceChildren(c);
  } catch { box.replaceChildren(); }
}

const refresh = (ctx) => { ctx.store.invalidate(ctx.path('/visuels')); ctx.render?.(); };

/**
 * Ajouter ou remplacer (MJ), ou proposer (joueur) le visuel d'une fiche : image à envoyer (ou fichier de la campagne pour
 * le MJ), cadre, texte alternatif, crédit, source, licence, « montrer aux joueurs » (MJ).
 */
export async function envoyer(ctx, { kind, id, name }, { proposer = false } = {}) {
  const { t } = ctx;
  const lib = proposer ? [] : ((await ctx.api.get(ctx.path('/assets')).catch(() => null))?.items || []).filter((a) => String(a.mime).startsWith('image/')).slice(0, 100);
  let file = null;
  const fields = [
    { id: 'file', label: t('visu.file'), type: 'file', hint: t(proposer ? 'visu.fileHintPlayer' : 'visu.fileHint'), full: true },
    ...(lib.length ? [{ id: 'asset', label: t('visu.fromLibrary'), type: 'select', value: '', options: [['', t('visu.fromLibraryNone')], ...lib.map((a) => [a.id, a.name || a.id])], full: true }] : []),
    { id: 'cadre', label: t('visu.frame'), type: 'seg', value: 'entier', options: [['entier', t('visu.frame.entier')], ['carre', t('visu.frame.carre')]] },
    { id: 'alt', label: t('reg.img.alt'), value: name || '', maxlength: 300, full: true, hint: t('reg.img.altHint') },
    { id: 'credit', label: t('reg.img.creditLabel'), value: '', maxlength: 300, full: true, hint: t('reg.img.creditHint') },
    { id: 'source', label: t('reg.img.sourceLabel'), type: 'url', value: '', maxlength: 500, full: true, placeholder: 'https://', hint: t('reg.img.sourceHint') },
    { id: 'license', label: t('reg.img.license'), type: 'select', value: '', options: [['', '—'], ...IMAGE_LICENSES.map((x) => [x, t('reg.lic.' + x)])] },
    ...(proposer ? [] : [{ id: 'showPlayers', label: t('visu.showPlayers'), type: 'checkbox', value: true, hint: t('visu.showPlayersHint') }]),
  ];
  const v = await ctx.form({
    title: t(proposer ? 'visu.proposeTitle' : 'visu.addTitle', { name: name || '' }), wide: true, ok: t(proposer ? 'visu.proposeOk' : 'visu.addOk'),
    intro: `<p class="hint">${ctx.th(proposer ? 'visu.proposeIntro' : 'visu.addIntro')}</p><div class="vis-prev" aria-hidden="true"></div>`,
    fields,
    onMount: (s) => {
      const root = s?.el || document.querySelector('dialog.sheet:last-of-type');
      const inp = root?.querySelector('#f-file');
      if (inp) { inp.setAttribute('accept', IMAGES); inp.removeAttribute('data-keep'); }
      const box = root?.querySelector('.vis-prev');
      const cadre = () => root?.querySelector('[name="cadre"]:checked')?.value || 'entier';
      inp?.addEventListener('change', () => { file = inp.files?.[0] || null; apercu(box, file, cadre()); });
      root?.querySelectorAll('[name="cadre"]').forEach((r) => r.addEventListener('change', () => apercu(box, file, cadre())));
    },
    validate: (x) => {
      if (!file && !x.asset) return t('visu.err.file');
      if (file && !String(file.type).startsWith('image/')) return t('visu.err.type');
      const r = nettoyerCredit(x);
      return r.error ? t('reg.img.err.' + r.error) : '';
    },
  });
  if (!v) return null;
  const { data } = nettoyerCredit(v);
  let assetId = v.asset || null;
  if (file) {
    ctx.toast(t('visu.uploading'));
    const ready = await preparer(file, v.cadre === 'carre' ? 'carre' : 'entier');
    const fd = new FormData();
    fd.append('file', ready);
    fd.append('name', String(name || 'visuel').slice(0, 120));
    fd.append('visibility', 'gm');
    assetId = (await ctx.api.post(ctx.path('/assets'), fd, { queue: false }))?.id;
  }
  if (!assetId) return null;
  const res = await ctx.api.post(ctx.path('/visuels'), { kind, ref: id, assetId, ...data, ...(proposer ? {} : { showPlayers: !!v.showPlayers }) }, { queue: false });
  refresh(ctx);
  ctx.toast(t(res?.status === 'pending' ? 'visu.proposed' : 'visu.saved', { name: name || '' }), { type: 'ok' });
  return res;
}

/** Crédit d'un visuel affiché (MJ). */
export async function credit(ctx, vid) {
  const { t } = ctx;
  const cur = ((await ctx.api.get(ctx.path('/visuels')))?.items || []).find((x) => x.id === vid);
  if (!cur) return null;
  const v = await ctx.form({
    title: t('reg.img.credit'), wide: true, intro: `<p class="hint">${ctx.th('reg.img.intro')}</p>`,
    fields: [
      { id: 'alt', label: t('reg.img.alt'), value: cur.alt || '', maxlength: 300, full: true, hint: t('reg.img.altHint') },
      { id: 'credit', label: t('reg.img.creditLabel'), value: cur.credit || '', maxlength: 300, full: true, hint: t('reg.img.creditHint') },
      { id: 'source', label: t('reg.img.sourceLabel'), type: 'url', value: cur.source || '', maxlength: 500, full: true, placeholder: 'https://', hint: t('reg.img.sourceHint') },
      { id: 'license', label: t('reg.img.license'), type: 'select', value: cur.license || '', options: [['', '—'], ...IMAGE_LICENSES.map((x) => [x, t('reg.lic.' + x)])] },
    ],
    validate: (x) => { const r = nettoyerCredit(x); return r.error ? t('reg.img.err.' + r.error) : ''; },
  });
  if (!v) return null;
  const res = await ctx.api.patch(ctx.path(`/visuels/${encodeURIComponent(vid)}`), nettoyerCredit(v).data, { queue: false });
  refresh(ctx);
  ctx.toast(t('reg.img.saved'), { type: 'ok' });
  return res;
}

/** « Montrer aux joueurs » (MJ). */
export async function montrer(ctx, vid, on) {
  await ctx.api.patch(ctx.path(`/visuels/${encodeURIComponent(vid)}`), { showPlayers: !!on }, { queue: false });
  refresh(ctx);
  ctx.toast(ctx.t(on ? 'visu.shown' : 'visu.hidden'), { type: 'ok' });
}

/** Retirer le visuel (MJ) : l'icône revient. */
export async function retirer(ctx, vid, name) {
  if (!(await ctx.confirm(ctx.t('visu.removeQ', { name: name || '' }), { ok: ctx.t('visu.remove'), danger: true }))) return;
  await ctx.api.del(ctx.path(`/visuels/${encodeURIComponent(vid)}`), { queue: false });
  refresh(ctx);
  ctx.toast(ctx.t('visu.removed'), { type: 'ok' });
}

/** Accepter ou refuser (avec motif) une proposition (MJ). */
export async function decider(ctx, vid, accept) {
  let reason = '';
  if (!accept) {
    const v = await ctx.form({ title: ctx.t('visu.refuseTitle'), ok: ctx.t('visu.refuse'), fields: [{ id: 'reason', label: ctx.t('visu.reason'), type: 'textarea', maxlength: 500, full: true, hint: ctx.t('visu.reasonHint') }] });
    if (!v) return null;
    reason = v.reason;
  }
  const res = await ctx.api.post(ctx.path(`/visuels/${encodeURIComponent(vid)}/decision`), { accept: !!accept, reason }, { queue: false });
  ctx.store.invalidate(ctx.path('/visuels'));
  ctx.render?.();
  ctx.toast(ctx.t(accept ? 'visu.accepted' : 'visu.refused'), { type: 'ok' });
  return res;
}

const ficheHref = (ctx, p) => ctx.href({ cid: ctx.cid, view: 'regles', id: p.kind, rest: [p.ref] });
const nomDe = (ctx, p) => ctx.srdTerm({ n: p.name?.en || p.ref, fr: p.name?.fr || '' }, { bold: false });
/** Feuille des propositions : à examiner et réglage « acceptées d'office » (MJ), historique (MJ : toutes ; joueur : les siennes). */
export async function file(ctx) {
  const { th, t, esc, icon } = ctx;
  const s = ctx.sheet({ title: `${icon('wkImage')} ${th('visu.queueTitle')}`, wide: true, body: `<p class="muted">${th('visu.loading')}</p>` });
  const draw = async () => {
    const [h, l] = await Promise.all([ctx.api.get(ctx.path('/visuels/propositions')), ctx.api.get(ctx.path('/visuels'))]);
    const gm = !!l?.canManage;
    const items = h?.items || [];
    const pending = items.filter((p) => p.status === 'pending');
    const li = (p, tools) => `<li data-key="vq-${esc(p.id)}"><span class="vis-thumb vis-img" aria-hidden="true"><img src="${esc(p.url)}" alt="" loading="lazy"></span>
      <span class="grow"><a href="${esc(ficheHref(ctx, p))}" data-vq="go">${nomDe(ctx, p)}</a><br><span class="s">${esc(t('outils.srd.k.' + p.kind))}${gm && p.proposedByName ? ` · ${esc(p.proposedByName)}` : ''}${p.credit ? ` · ${esc(p.credit)}` : ''}</span>
      ${p.status === 'refused' && p.reason ? `<br><span class="s">${th('visu.reasonIs', { reason: p.reason })}</span>` : ''}</span>${tools}</li>`;
    const pill = (p) => `<span class="pill${p.status === 'refused' ? ' bad' : p.status === 'pending' ? ' warn' : p.status === 'active' ? ' ok' : ' line'}">${th('visu.st.' + p.status)}</span>`;
    const body = `${gm ? `<label class="check vis-auto"><input type="checkbox" data-vq="auto"${l.autoAccept ? ' checked' : ''}><span>${th('visu.auto')}<small>${th('visu.autoHint')}</small></span></label>
      <h3>${th('visu.pendingTitle', { n: pending.length })}</h3>
      ${pending.length ? `<ul class="list vis-plist">${pending.map((p) => li(p, `<button type="button" class="btn sm primary" data-vq="accept" data-vid="${esc(p.id)}">${icon('check')}<span>${th('visu.accept')}</span></button><button type="button" class="btn sm ghost" data-vq="refuse" data-vid="${esc(p.id)}">${icon('x')}<span>${th('visu.refuse')}</span></button>`)).join('')}</ul>` : `<p class="muted">${th('visu.noPending')}</p>`}` : `<p class="hint">${th('visu.mineHint')}</p>`}
      <h3>${th('visu.history')}</h3>
      ${items.length ? `<ul class="list vis-plist">${items.filter((p) => gm ? p.status !== 'pending' : true).slice(0, 100).map((p) => li(p, pill(p))).join('')}</ul>` : `<p class="muted">${th('visu.noHistory')}</p>`}`;
    s.setBody(body);
  };
  s.el.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-vq]');
    if (!b) return;
    if (b.dataset.vq === 'go') { s.close(null); return; }
    if (b.dataset.vq === 'accept' || b.dataset.vq === 'refuse') { if (await decider(ctx, b.dataset.vid, b.dataset.vq === 'accept')) await draw(); }
  });
  s.el.addEventListener('change', async (ev) => {
    const b = ev.target.closest('[data-vq="auto"]');
    if (!b) return;
    await ctx.api.put(ctx.path('/visuels/reglage'), { autoAccept: !!b.checked }, { queue: false });
    ctx.store.invalidate(ctx.path('/visuels'));
    ctx.toast(t(b.checked ? 'visu.autoOn' : 'visu.autoOff'), { type: 'ok' });
  });
  await draw().catch(() => s.setBody(`<p class="bad">${th('outils.loadError')}</p>`));
}

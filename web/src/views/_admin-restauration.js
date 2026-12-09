/* 3.2 (lot 8, AD3) : restauration ciblée, sous Réglages → Administration → Sauvegardes. « Restaurer… » sur une
   sauvegarde ouvre ce qu'elle permet de rendre (entrées supprimées depuis, fiches supprimées ou modifiées depuis,
   campagnes) ; chaque geste montre d'abord l'aperçu des différences (le serveur n'écrit rien), puis, confirmé, le
   serveur fait une sauvegarde automatique juste avant et note le geste au journal d'administration. Une fiche peut
   aussi revenir à une date de son journal (sans sauvegarde). Une campagne revient comme une NOUVELLE campagne. */
import { registerGlobalActions } from '../core/actions.js';
import { t, th, fmtDate, fmtRel } from '../core/i18n.js';
import { icon, P } from '../core/icons.js';
import { esc } from '../core/util.js';
import { toast, form } from '../core/dom.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { skel, loadError } from './_outils.js';

// icône propre (celle de la corbeille vit dans une vue chargée à part)
Object.assign(P, { adrRestore: 'M4.5 12a7.5 7.5 0 1 0 2.6-5.7M4.5 4v4h4' });

const INV = (name) => `/api/admin/restore/${encodeURIComponent(name)}`;

/**
 * Section « Restauration ciblée » (sous Sauvegardes) : choix de la sauvegarde, puis ce qu'elle permet de rendre.
 * La liste des sauvegardes est celle de la section Sauvegardes (même requête, même cache).
 */
export function restoreSection(ctx) {
  const q = ctx.use('/api/admin/backups', { ttl: 20000 });
  if (q.loading) return skel(1);
  if (q.error) return loadError(q.error, '/api/admin/backups');
  const items = q.data?.items || [];
  if (!items.length) return `<p class="hint">${th('adr.rs.intro')}</p><p class="muted">${th('adr.rs.noBackup')}</p>`;
  const pick = items.some((x) => x.name === ctx.ui.adrRestorePick) ? ctx.ui.adrRestorePick : items[0].name;
  return `<p class="hint">${th('adr.rs.intro')}</p>
    <div class="row"><label class="field grow"><span>${th('adr.rs.pick')}</span><select data-bind="adrRestorePick" name="adr-rs-pick">${items.map((x) => `<option value="${esc(x.name)}"${x.name === pick ? ' selected' : ''}>${esc(fmtDate(x.createdAt, 'medium'))} · ${esc(x.name)}</option>`).join('')}</select></label>
      <button type="button" class="btn" data-a="adr-rs-open" data-name="${esc(pick)}">${icon('adrRestore')}<span>${th('adr.rs.open')}</span></button></div>
    ${restorePanel(ctx)}`;
}

const etat = (now) => `<span class="pill${now === 'missing' ? ' bad' : ''}">${th(`adr.rs.now.${now}`)}</span>`;

/** Ce qu'une sauvegarde permet de rendre (sous la liste des sauvegardes, quand « Restaurer… » a été choisi). */
export function restorePanel(ctx) {
  const name = ctx.ui.adrRestore;
  if (!name) return '';
  const url = INV(name);
  const q = ctx.use(url, { ttl: 60000 });
  const head = `<div class="row"><h4 class="grow">${icon('adrRestore')} ${th('adr.rs.title', { name })}</h4><button type="button" class="btn ghost sm" data-a="adr-rs-close">${icon('x')}<span>${th('ui.close')}</span></button></div>`;
  if (q.loading) return `<section class="adr-restore" data-key="adr-restore">${head}${skel(3)}</section>`;
  if (q.error) return `<section class="adr-restore" data-key="adr-restore">${head}${loadError(q.error, url)}</section>`;
  const d = q.data || {};
  const camps = new Map((d.campaigns || []).map((c) => [c.id, c]));
  const filtre = ctx.ui.adrRestoreCamp || '';
  const passe = (x) => !filtre || x.campaignId === filtre;
  const campName = (id) => esc(camps.get(id)?.name || '?');
  const entries = (d.entries || []).filter(passe);
  const chars = (d.characters || []).filter(passe);
  const select = (d.campaigns || []).length > 1
    ? `<label class="field"><span>${th('adr.rs.filter')}</span><select data-bind="adrRestoreCamp"><option value="">${th('adr.rs.allCamps')}</option>${d.campaigns.map((c) => `<option value="${esc(c.id)}"${c.id === filtre ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>` : '';
  const lE = entries.length
    ? `<ul class="list">${entries.map((e) => `<li data-key="rs-e-${esc(e.id)}"><span class="grow"><span class="t">${esc(e.title || t('wiki.untitled'))} ${etat(e.now)}</span><br><span class="s">${campName(e.campaignId)} · ${esc(e.type)} · ${esc(e.ownerName || '')} · ${esc(fmtRel(e.updatedAt))}</span></span>
        <button type="button" class="btn sm" data-a="adr-rs-preview" data-kind="entry" data-id="${esc(e.id)}" aria-label="${th('adr.rs.previewOf', { title: e.title || '' })}">${icon('eye')}<span>${th('adr.rs.preview')}</span></button></li>`).join('')}</ul>`
    : `<p class="muted small">${th('adr.rs.noEntries')}</p>`;
  const lC = chars.length
    ? `<ul class="list">${chars.map((h) => `<li data-key="rs-c-${esc(h.id)}"><span class="grow"><span class="t">${esc(h.name)} ${etat(h.now)}</span><br><span class="s">${campName(h.campaignId)} · ${esc(h.ownerName || '')}</span></span>
        <button type="button" class="btn sm" data-a="adr-rs-preview" data-kind="character" data-id="${esc(h.id)}" aria-label="${th('adr.rs.previewOf', { title: h.name })}">${icon('eye')}<span>${th('adr.rs.preview')}</span></button>
        ${h.now === 'changed' ? `<button type="button" class="btn ghost sm" data-a="adr-rs-journal" data-id="${esc(h.id)}" aria-label="${th('adr.rs.journalOf', { title: h.name })}">${icon('clock')}<span>${th('adr.rs.journal')}</span></button>` : ''}</li>`).join('')}</ul>`
    : `<p class="muted small">${th('adr.rs.noChars')}</p>`;
  const lK = (d.campaigns || []).filter(passe).map((c) => `<li data-key="rs-k-${esc(c.id)}"><span class="grow"><span class="t">${esc(c.name)}${c.existsNow ? '' : ` <span class="pill bad">${th('adr.rs.now.missing')}</span>`}</span><br><span class="s">${th('adr.rs.campCounts', { e: c.entries, c: c.characters })}</span></span>
      <button type="button" class="btn sm" data-a="adr-rs-preview" data-kind="campaign" data-id="${esc(c.id)}" aria-label="${th('adr.rs.campOf', { title: c.name })}">${icon('castle')}<span>${th('adr.rs.camp')}</span></button></li>`).join('');
  return `<section class="adr-restore card" data-key="adr-restore">${head}
    <p class="hint">${th('adr.rs.hint', { date: fmtDate(d.at, 'medium') })}</p>${select}
    <h5>${th('adr.rs.entries')}</h5>${lE}
    <h5>${th('adr.rs.chars')}</h5>${lC}
    <h5>${th('adr.rs.camps')}</h5>${lK ? `<ul class="list">${lK}</ul>` : `<p class="muted small">${th('adr.rs.noCamps')}</p>`}
  </section>`;
}

const valeur = (v) => (v == null || v === '' ? `<i>${th('adr.rs.empty')}</i>` : esc(typeof v === 'object' ? JSON.stringify(v) : String(v)));
/** Aperçu rendu en HTML : différences champ par champ (avant → après). */
function apercuHtml(p) {
  const lignes = (p.changes || []).map((c) => `<tr><th scope="row">${esc(c.field)}</th><td>${valeur(c.before)}</td><td>${valeur(c.after)}</td></tr>`).join('');
  const quoi = p.kind === 'campaign'
    ? `<p>${th('adr.rs.pvCamp', { name: p.campaign?.name || '', newName: p.newName || '' })}</p><p class="small">${th('adr.rs.campCounts', { e: p.counts?.entries ?? 0, c: p.counts?.characters ?? 0 })}${(p.people || []).some((x) => !x.matched) ? ` ${th('adr.rs.pvNewPeople', { n: p.people.filter((x) => !x.matched).length })}` : ''}</p>`
    : `<p>${th(p.exists ? (p.trashed ? 'adr.rs.pvTrashed' : 'adr.rs.pvChanged') : 'adr.rs.pvMissing', { title: p.title || '' })}${p.attached ? ` ${th('adr.rs.pvAttached', { n: p.attached })}` : ''}</p>`;
  const table = lignes ? `<table class="tbl small"><thead><tr><th>${th('adr.rs.field')}</th><th>${th('adr.rs.before')}</th><th>${th('adr.rs.after')}</th></tr></thead><tbody>${lignes}</tbody></table>` : (p.kind === 'campaign' ? '' : `<p class="muted small">${th(p.changed ? 'adr.rs.pvOther' : 'adr.rs.pvSame', { n: p.changed || 0 })}</p>`);
  return `${quoi}${table}<p class="banner small">${icon('shield')}<span>${th('adr.rs.pvSafe')}</span></p>`;
}

async function appliquer(ctx, body) {
  try {
    const r = await api.post('/api/admin/restore/apply', { ...body, confirm: true }, { queue: false });
    toast(r.kind === 'campaign' ? t('adr.rs.doneCamp', { name: r.campaign?.name || '' }) : t('adr.rs.done'), { type: 'ok' });
    store.invalidate('/api/admin/restore/');
    store.invalidate('/api/admin/backups', { exact: true });
    store.invalidate('/api/admin/audit');
    if (r.kind === 'campaign') { store.invalidate('/api/admin/campaigns'); store.invalidate('/api/campaigns'); }
  } catch (e) { toast(e.message, { type: 'error' }); }
  ctx.render();
}

registerGlobalActions({
  'adr-rs-open': (el, ctx) => { ctx.ui.adrRestore = ctx.ui.adrRestorePick || el.dataset.name; ctx.ui.adrRestoreCamp = ''; ctx.render(); },
  'adr-rs-close': (el, ctx) => { ctx.ui.adrRestore = null; ctx.render(); },
  'adr-rs-preview': async (el, ctx) => {
    const name = ctx.ui.adrRestore;
    const body = { name, kind: el.dataset.kind, id: el.dataset.id };
    el.disabled = true;
    let p;
    try { p = await api.post('/api/admin/restore/preview', body, { queue: false }); } catch (e) { toast(e.message, { type: 'error' }); return; } finally { el.disabled = false; }
    const fields = p.kind === 'campaign' ? [{ id: 'newName', label: t('adr.rs.newName'), value: p.newName, required: true, maxlength: 120, full: true }] : [];
    const v = await form({ title: t('adr.rs.pvTitle'), intro: apercuHtml(p), fields, ok: t('adr.rs.apply') });
    if (!v) return;
    await appliquer(ctx, { ...body, ...(v.newName ? { newName: v.newName } : {}) });
  },
  'adr-rs-journal': async (el, ctx) => {
    const v = await form({
      title: t('adr.rs.journalTitle'),
      intro: `<p class="small">${th('adr.rs.journalHint')}</p>`,
      fields: [{ id: 'at', label: t('adr.rs.journalAt'), type: 'datetime-local', required: true, full: true }],
      ok: t('adr.rs.preview'),
    });
    if (!v?.at) return;
    const body = { kind: 'character', source: 'journal', id: el.dataset.id, at: new Date(v.at).toISOString() };
    let p;
    try { p = await api.post('/api/admin/restore/preview', body, { queue: false }); } catch (e) { toast(e.message, { type: 'error' }); return; }
    const ok = await form({ title: t('adr.rs.pvTitle'), intro: apercuHtml(p), fields: [], ok: t('adr.rs.apply') });
    if (!ok) return;
    await appliquer(ctx, body);
  },
});

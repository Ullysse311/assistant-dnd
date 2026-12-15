/* Retours de la table sur l'appli (4.3, rail, boucle de retours ; serveur : services/retours.js, routes/retours.js).
   Module chargé au geste (chargerAuGeste) : ni le socle ni l'écran des Réglages ne le portent.
   - ouvrirSignalement(ctx) : « Signaler un souci » du menu « … » : un texte ; l'écran ouvert (sans identifiant), la
     version et les dernières erreurs du navigateur (lues par le serveur dans son journal) sont joints, rien d'autre ;
   - retoursPanel(ctx) : Réglages → Administration → Retours de la table (administrateur complet ; le serveur le
     vérifie) : réponses d'après session et soucis signalés, signés, « Lu », « Tout marquer lu », « Supprimer », copie. */
import { registerGlobalActions } from '../core/actions.js';
import { t, th, fmtDate, fmtRel } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc } from '../core/util.js';
import { sheet, toast, confirm } from '../core/dom.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { skel, loadError, copyBtn } from './_outils.js';

/* global __BUILD__ */
const BUILD = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';
export const RETOURS = '/api/admin/app-feedback';
const MAX = 1000;

/** Écran ouvert, sans identifiant ni paramètre (le serveur le nettoie aussi : errorlog.normalizePlace). */
export function ecranOuvert(hash = '') {
  const [p] = String(hash || '#/').split('?');
  return p.split('/').map((s) => (/^[A-Za-z0-9_-]{16,}$/.test(s) || (/^[A-Za-z0-9_-]{10,}$/.test(s) && /[A-Z0-9]/.test(s)) ? ':id' : s)).join('/').slice(0, 200) || '#/';
}

/** Feuille « Signaler un souci ». */
export function ouvrirSignalement(ctx) {
  const place = ecranOuvert(location.hash);
  const version = ctx.features?.version || '—';
  const body = `<div class="form" data-key="souci">
      <p class="hint">${th('retours.sheet.intro')}</p>
      <label class="field full"><span>${th('retours.sheet.label')}</span><textarea id="souci-texte" rows="5" maxlength="${MAX}" placeholder="${th('retours.sheet.ph')}" data-keep="1"></textarea></label>
      <p class="small muted">${icon('lock')} ${th('retours.sheet.joint', { place, version })}</p></div>`;
  const s = sheet({
    title: esc(t('retours.sheet.title')), body,
    foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-envoyer>${icon('send')}<span>${th('retours.sheet.send')}</span></button>`,
  });
  const champ = s.el.querySelector('#souci-texte');
  champ?.focus();
  const bouton = s.el.querySelector('[data-envoyer]');
  bouton.onclick = async () => {
    const text = String(champ?.value || '').trim();
    if (!text) { toast(t('retours.sheet.empty'), { type: 'warn' }); champ?.focus(); return; }
    bouton.disabled = true;
    try {
      await api.post('/api/app-feedback/report', { text, place: location.hash, version: BUILD, campaignId: ctx.cid || undefined }, { queue: false });
      s.close(true);
      toast(t('retours.sheet.sent'), { type: 'ok' });
    } catch (e) { toast(e.message, { type: 'error' }); bouton.disabled = false; }
  };
  return s;
}

/** Texte d'un retour, à copier (pour Claude ou qui maintient l'appli). */
export function retourTexte(r) {
  const l = [`${t(`retours.adm.kind.${r.kind}`)} · ${r.userName || t('retours.adm.gone')} · ${r.createdAt}`];
  if (r.campaignName) l.push(r.sessionTitle ? `${r.campaignName} · ${r.sessionTitle}` : r.campaignName);
  if (r.helped) l.push(`${t('retours.adm.helped')} : ${r.helped}`);
  if (r.bothered) l.push(`${t('retours.adm.bothered')} : ${r.bothered}`);
  if (r.body) l.push(r.body);
  if (r.place || r.version) l.push(t('retours.adm.where', { place: r.place || '—', version: r.version || '—' }));
  for (const e of r.errors || []) l.push(`- ${e.message}${e.place ? ` (${e.place})` : ''}${e.count > 1 ? ` ×${e.count}` : ''}`);
  return l.join('\n');
}

/** Réglages → Administration → Retours de la table. */
export function retoursPanel(ctx) {
  const q = ctx.use(RETOURS, { ttl: 30000 });
  if (q.loading) return skel(2);
  if (q.error) return loadError(q.error, RETOURS);
  const d = q.data || {};
  const items = d.items || [];
  if (!items.length) return `<p class="hint">${th('retours.adm.hint')}</p><p class="small" data-key="rt-none">${icon('check')} ${th('retours.adm.none')}</p>`;
  const li = (r) => {
    const qui = th('retours.adm.by', { name: r.userName || t('retours.adm.gone'), when: fmtRel(r.createdAt) });
    const ou = [r.campaignName, r.sessionTitle].filter(Boolean).map(esc).join(' · ');
    const corps = r.kind === 'session'
      ? `${r.helped ? `<p><b>${th('retours.adm.helped')}</b> ${esc(r.helped)}</p>` : ''}${r.bothered ? `<p><b>${th('retours.adm.bothered')}</b> ${esc(r.bothered)}</p>` : ''}`
      : `<p class="rt-body">${esc(r.body || '')}</p><p class="small muted">${th('retours.adm.where', { place: r.place || '—', version: r.version || '—' })}</p>
        ${r.errors?.length ? `<p class="small">${th('retours.adm.errors', { n: r.errors.length })}</p><ul class="small adm-stack">${r.errors.map((e) => `<li><code>${esc(e.message)}</code>${e.place ? ` · ${esc(e.place)}` : ''}${e.count > 1 ? ` ×${e.count}` : ''}</li>`).join('')}</ul>` : ''}`;
    return `<li data-key="rt-${esc(r.id)}" class="${r.seenAt ? '' : 'so-unread'}"><details${r.seenAt ? '' : ' open'}><summary>
        <span class="pill ${r.kind === 'report' ? 'warn' : ''}">${th(`retours.adm.kind.${r.kind}`)}</span>
        ${r.seenAt ? '' : `<span class="so-dot" aria-hidden="true"></span><span class="sr">${th('soiree.notif.new')} </span>`}<span class="t">${qui}</span>${ou ? `<span class="s"> · ${ou}</span>` : ''}</summary>
        ${corps}
        <p class="small muted">${esc(fmtDate(r.createdAt, 'medium'))}</p>
        <div class="row">${copyBtn(retourTexte(r), t('retours.adm.copy'))}${r.seenAt ? '' : `<button type="button" class="btn sm" data-a="adm-rt-seen" data-id="${esc(r.id)}">${icon('check')}<span>${th('retours.adm.seen')}</span></button>`}
          <button type="button" class="btn sm ghost danger" data-a="adm-rt-remove" data-id="${esc(r.id)}">${icon('trash')}<span>${th('retours.adm.remove')}</span></button></div>
      </details></li>`;
  };
  return `<p class="hint">${th('retours.adm.hint')}</p>
    <div class="row"><span class="pill ${d.unseen ? 'warn' : 'ok'}" role="status" data-key="rt-count">${d.unseen ? th('retours.adm.unseen', { n: d.unseen }) : th('retours.adm.allSeenPill')}</span><span class="grow"></span>
      ${d.unseen ? `<button type="button" class="btn sm" data-a="adm-rt-seen-all">${icon('check')}<span>${th('retours.adm.seenAll')}</span></button>` : ''}</div>
    <ul class="list adm-retours">${items.map(li).join('')}</ul>`;
}

registerGlobalActions({
  'adm-rt-seen': async (el) => {
    try { await api.post(`${RETOURS}/seen`, { ids: [el.dataset.id] }, { queue: false }); store.invalidate(RETOURS); } catch (e) { toast(e.message, { type: 'error' }); }
  },
  'adm-rt-seen-all': async () => {
    try { await api.post(`${RETOURS}/seen`, { ids: 'all' }, { queue: false }); store.invalidate(RETOURS); } catch (e) { toast(e.message, { type: 'error' }); }
  },
  'adm-rt-remove': async (el) => {
    if (!(await confirm(t('retours.adm.removeQ'), { danger: true, ok: t('retours.adm.remove') }))) return;
    try {
      await api.post(`${RETOURS}/${encodeURIComponent(el.dataset.id)}/remove`, {}, { queue: false });
      store.invalidate(RETOURS);
      toast(t('retours.adm.removed'), { type: 'ok' });
    } catch (e) { toast(e.message, { type: 'error' }); }
  },
});

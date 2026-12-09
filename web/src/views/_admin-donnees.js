/* 3.2 (lot 8, AD8) : données personnelles.
   - Réglages → Confidentialité → Tes données : « Télécharger toutes mes données » (GET /api/me/export, fichier JSON :
     ce que le compte a écrit ou possède, jamais le contenu des autres) ;
   - Réglages → Administration → Données personnelles (administrateur complet) : registre des traitements et politique
     de confidentialité types (FR et EN, à relire, pas un avis juridique), délai de purge des comptes supprimés, contact. */
import { registerGlobalActions } from '../core/actions.js';
import { t, th } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc } from '../core/util.js';
import { toast, form } from '../core/dom.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { skel, loadError } from './_outils.js';

export const PRIVACY = '/api/admin/privacy';

/** Lien de téléchargement de toutes les données du compte (Tes données). */
export function accountExportLink() {
  return `<div class="row" data-key="cpt-all"><a class="btn primary" href="/api/me/export" download>${icon('download')}<span>${th('adr.pv.mine')}</span></a></div>
    <p class="hint">${th('adr.pv.mineHint')}</p>`;
}

const DOCS = [['registre', 'adr.pv.registre'], ['politique', 'adr.pv.politique']];

/** Panneau de l'administrateur complet : réglages, documents à relire et à télécharger. */
export function privacyPanel(ctx) {
  const q = ctx.use(PRIVACY, { ttl: 60000 });
  if (q.loading) return skel(2);
  if (q.error) return loadError(q.error, PRIVACY);
  const d = q.data || {};
  const s = d.settings || {};
  // 3.2 (intégration du lot 8) : le texte se relit dans la langue de l'écran ; l'autre langue se télécharge seulement
  // (un écran en anglais ne montre aucun texte français, et l'inverse)
  const ici = ctx.lang === 'en' ? 'en' : 'fr', autre = ici === 'en' ? 'fr' : 'en';
  const dl = (lg, k) => `<button type="button" class="btn sm" data-a="adr-pv-dl" data-lang="${lg}" data-doc="${k}">${icon('download')}<span>${th('adr.pv.download')} · ${esc(lg.toUpperCase())}</span></button>`;
  const docs = DOCS.map(([k, label]) => `<details class="adr-doc" data-key="pv-${ici}-${k}"><summary>${th(label)}</summary>
      <div class="row">${dl(ici, k)}${dl(autre, k)}</div>
      <pre class="adr-doc-txt" lang="${ici}">${esc(d[ici]?.[k] || '')}</pre></details>`).join('');
  return `<p class="hint">${th('adr.pv.hint')}</p>
    <p class="banner warn small" data-key="pv-legal">${icon('question')}<span>${th('adr.pv.legal')}</span></p>
    <p data-key="pv-settings">${th('adr.pv.settings', { n: s.purgeDays ?? 30 })} ${s.contact ? th('adr.pv.contactIs', { c: s.contact }) : th('adr.pv.contactNone')}</p>
    <div class="row"><button type="button" class="btn" data-a="adr-pv-edit">${icon('edit')}<span>${th('adr.pv.edit')}</span></button></div>
    ${docs}`;
}

registerGlobalActions({
  'adr-pv-dl': (el) => {
    const d = store.get(PRIVACY);
    const lg = el.dataset.lang, k = el.dataset.doc;
    const txt = d?.[lg]?.[k];
    if (!txt) return;
    const url = URL.createObjectURL(new Blob([txt], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `${k === 'registre' ? (lg === 'en' ? 'record-of-processing' : 'registre-des-traitements') : (lg === 'en' ? 'privacy-policy' : 'politique-de-confidentialite')}.md`; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  },
  'adr-pv-edit': async (el, ctx) => {
    const s = store.get(PRIVACY)?.settings || {};
    const v = await form({
      title: t('adr.pv.edit'),
      fields: [
        { id: 'purgeDays', label: t('adr.pv.purgeDays'), type: 'number', min: 7, max: 365, value: String(s.purgeDays ?? 30), required: true, hint: t('adr.pv.purgeHint') },
        { id: 'contact', label: t('adr.pv.contact'), value: s.contact || '', maxlength: 200, full: true, hint: t('adr.pv.contactHint') },
      ],
      ok: t('ui.save'),
    });
    if (!v) return;
    try {
      await api.put(PRIVACY, { confirm: true, purgeDays: Number(v.purgeDays), contact: v.contact }, { queue: false });
      toast(t('adr.pv.saved'), { type: 'ok' });
      store.invalidate(PRIVACY, { exact: true });
      store.invalidate('/api/admin/audit');
    } catch (e) { toast(e.message, { type: 'error' }); }
    ctx.render();
  },
});

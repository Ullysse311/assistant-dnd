/* Réglages → Administration (2.2.1, lot « Serveur serein ») :
   - Alertes automatiques : le bilan de santé tourne chaque heure ; l'écran montre les problèmes en cours, le dernier
     passage, « Vérifier maintenant » et « M'envoyer une alerte d'essai » (cloche et push de cet appareil) ;
   - Journal des erreurs : erreurs du serveur et du navigateur regroupées (combien de fois, où, quand, quelle version),
     « Copier le rapport » (à coller à Claude ou à qui maintient l'appli) et « Marquer comme vues ».
   Rien ne part hors du serveur : ni courriel ni service de suivi d'erreurs. */
import { registerGlobalActions } from '../core/actions.js';
import { t, th, fmtDate, fmtRel } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc } from '../core/util.js';
import { toast } from '../core/dom.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { skel, loadError, copyBtn } from './_outils.js';
import { errorReport } from './_surveillance-logic.js';

export const ALERTS = '/api/admin/alerts';
export const ERRORS = '/api/admin/errors?limit=100';

export function alertsPanel(ctx) {
  const q = ctx.use(ALERTS, { ttl: 30000 });
  if (q.loading) return skel(2);
  if (q.error) return loadError(q.error, ALERTS);
  const d = q.data || {};
  const items = d.items || [];
  const state = !d.enabled ? `<p class="banner warn small">${icon('question')}<span>${th('alert.off')}</span></p>` : '';
  const last = d.lastRun ? th('alert.lastRun', { when: fmtRel(d.lastRun) }) : th('alert.notYet');
  const list = items.length
    ? `<ul class="list adm-alerts">${items.map((a) => `<li data-key="al-${esc(a.check)}"><span class="pill ${a.level === 'error' ? 'bad' : 'warn'}">${th('sante.level.' + (a.level === 'error' ? 'error' : 'warn'))}</span>
        <span class="grow"><span class="t">${esc(a.label)}</span><br><span class="s">${th('alert.since', { when: fmtDate(a.since, 'medium') })} · ${th('alert.notified', { when: fmtRel(a.notifiedAt) })}</span></span></li>`).join('')}</ul>`
    : `<p class="small" data-key="al-none">${icon('check')} ${th('alert.none')}</p>`;
  return `<p class="hint">${th('alert.hint', { n: d.everyMin || 60 })}</p>${state}
    ${list}
    <p class="small muted" data-key="al-last">${icon('clock')} ${last}</p>
    <div class="row"><button type="button" class="btn" data-a="adm-al-run"${ctx.ui.admAlBusy ? ' disabled aria-busy="true"' : ''}>${icon('refresh')}<span>${th('alert.run')}</span></button>
      <button type="button" class="btn" data-a="adm-al-test">${icon('bell')}<span>${th('alert.test')}</span></button></div>`;
}

export function errorsPanel(ctx) {
  const q = ctx.use(ERRORS, { ttl: 30000 });
  if (q.loading) return skel(2);
  if (q.error) return loadError(q.error, ERRORS);
  const d = q.data || {};
  const items = d.items || [];
  if (!items.length) return `<p class="hint">${th('errlog.hint')}</p><p class="small" data-key="el-none">${icon('check')} ${th('errlog.none')}</p>`;
  const version = ctx.features?.version || '';
  const li = (e) => `<li data-key="el-${esc(e.id)}" class="${e.seenAt ? '' : 'so-unread'}"><details><summary>
      <span class="pill ${e.source === 'server' ? 'bad' : 'warn'}">${th('errlog.src.' + (e.source === 'server' ? 'server' : 'client'))}</span>
      ${e.seenAt ? '' : `<span class="so-dot" aria-hidden="true"></span><span class="sr">${th('soiree.notif.new')} </span>`}<span class="t">${esc(e.message)}</span>
      <span class="s">${th('errlog.count', { n: e.count })} · ${esc(fmtRel(e.lastAt))}${e.place ? ` · <code>${esc(e.place)}</code>` : ''}</span></summary>
      <p class="small">${th('errlog.first', { when: fmtDate(e.firstAt, 'medium') })} · ${th('errlog.last', { when: fmtDate(e.lastAt, 'medium') })}${e.version ? ` · ${th('errlog.version', { v: e.version })}` : ''}${e.userName ? ` · ${th('errlog.user', { name: e.userName })}` : ''}</p>
      ${e.stack ? `<pre class="small adm-stack">${esc(e.stack)}</pre>` : ''}
      <div class="row">${copyBtn(errorReport(e, { version }), t('errlog.copy'))}${e.seenAt ? '' : `<button type="button" class="btn sm" data-a="adm-el-seen" data-id="${esc(e.id)}">${icon('check')}<span>${th('errlog.seen')}</span></button>`}</div>
    </details></li>`;
  return `<p class="hint">${th('errlog.hint')}</p>
    <div class="row"><span class="pill ${d.unseen ? 'warn' : 'ok'}" role="status">${d.unseen ? th('errlog.unseen', { n: d.unseen }) : th('errlog.allSeen')}</span><span class="grow"></span>
      ${d.unseen ? `<button type="button" class="btn sm" data-a="adm-el-seen-all">${icon('check')}<span>${th('errlog.seenAll')}</span></button>` : ''}
      ${copyBtn(items.slice(0, 20).map((e) => errorReport(e, { version })).join('\n\n---\n\n'), t('errlog.copyAll'))}</div>
    <ul class="list adm-errors">${items.map(li).join('')}</ul>
    <p class="small muted">${icon('lock')} ${th('errlog.privacy')}</p>`;
}

registerGlobalActions({
  'adm-al-run': async (el, ctx) => {
    ctx.ui.admAlBusy = true; ctx.render();
    try {
      const d = await api.post(`${ALERTS}/run`, {}, { queue: false });
      store.set(ALERTS, d);
      toast(d.items?.length ? t('alert.runOpen', { n: d.items.length }) : t('alert.runOk'), { type: d.items?.length ? '' : 'ok' });
      store.invalidate('/api/notifications');
    } catch (e) { toast(e.message, { type: 'error' }); } finally { ctx.ui.admAlBusy = false; ctx.render(); }
  },
  'adm-al-test': async () => {
    try {
      await api.post(`${ALERTS}/test`, {}, { queue: false });
      store.invalidate('/api/notifications');
    } catch (e) { toast(e.message, { type: 'error' }); }
  },
  'adm-el-seen': async (el) => {
    try {
      await api.post('/api/admin/errors/seen', { ids: [el.dataset.id] }, { queue: false });
      store.invalidate('/api/admin/errors');
    } catch (e) { toast(e.message, { type: 'error' }); }
  },
  'adm-el-seen-all': async () => {
    try {
      await api.post('/api/admin/errors/seen', { ids: 'all' }, { queue: false });
      store.invalidate('/api/admin/errors');
      toast(t('errlog.seenAllDone'), { type: 'ok' });
    } catch (e) { toast(e.message, { type: 'error' }); }
  },
});

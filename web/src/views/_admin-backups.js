/* Réglages → Administration → Sauvegardes (QA 2.0 MJ-25) : « Sauvegarder maintenant » (archive au format de
   deploy/backup.sh, faite par le serveur dans DATA_DIR/backups, rotation), liste avec date et taille, téléchargement
   (mot de passe redemandé : l'archive contient toutes les données et le secret du serveur), dernier passage de la
   sauvegarde quotidienne du serveur. La restauration reste en ligne de commande (deploy/restore.sh) : l'écran le dit. */
import { registerGlobalActions } from '../core/actions.js';
import { t, th, fmtDate, fmtRel, getLang as lang } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc } from '../core/util.js';
import { toast, confirm, form } from '../core/dom.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { skel, loadError } from './_outils.js';
import { bytesText, restoreCommands } from './_q2-logic.js';

export const BACKUPS = '/api/admin/backups';

export { bytesText };

export function backupsPanel(ctx) {
  const q = ctx.use(BACKUPS, { ttl: 20000 });
  if (q.loading) return skel(2);
  if (q.error) return loadError(q.error, BACKUPS);
  const d = q.data || {};
  const items = d.items || [];
  const lg = lang();
  const busy = !!ctx.ui.admBkBusy || d.running;
  const srv = d.server;
  const daily = srv
    ? th('adm.bk.daily', { date: fmtDate(srv.date, 'medium'), when: fmtRel(srv.date) }) + (srv.offsite === false ? ` ${th('adm.bk.offsiteFailed')}` : '')
    : th('adm.bk.dailyNone');
  // copie quotidienne vers l'ordinateur de l'administrateur (2.2.1) et dernier test de restauration
  const off = d.offsite;
  const rt = off?.restoreTest;
  const offsite = off
    ? `<p class="small muted" data-key="bk-offsite">${icon('mjDownload')} ${th('adm.bk.offsite', { date: fmtDate(off.date, 'medium'), when: fmtRel(off.date) })}${rt ? ` ${rt.ok ? th('adm.bk.restoreOk', { when: fmtRel(rt.date) }) : `<span class="pill bad">${th('adm.bk.restoreFailed', { when: fmtRel(rt.date) })}</span>`}` : ''}</p>`
    : `<p class="small muted" data-key="bk-offsite">${icon('question')} ${th('adm.bk.offsiteNone')}</p>`;
  const list = items.length
    ? `<ul class="list adm-backups">${items.map((x, i) => `<li data-key="bk-${esc(x.name)}"><span class="grow"><span class="t">${esc(fmtDate(x.createdAt, 'medium'))}${i === 0 ? ` <span class="pill ok">${th('adm.bk.latest')}</span>` : ''}</span><br><span class="s"><code>${esc(x.name)}</code> · ${esc(bytesText(x.bytes, lg))} · ${esc(fmtRel(x.createdAt))}</span></span>
        <button type="button" class="btn sm" data-a="adm-bk-dl" data-name="${esc(x.name)}" aria-label="${th('adm.bk.downloadOf', { name: x.name })}">${icon('mjDownload')}<span>${th('adm.bk.download')}</span></button></li>`).join('')}</ul>`
    : `<p class="muted">${th('adm.bk.none')}</p>`;
  const cmds = restoreCommands(items[0]?.name || (lg === 'en' ? 'grimoire-YYYYMMDD-HHMMSS.tar.gz' : 'grimoire-AAAAMMJJ-HHMMSS.tar.gz'));
  return `<p class="hint">${th('adm.bk.hint', { n: d.keep || 5 })}</p>
    <div class="row"><button type="button" class="btn primary" data-a="adm-bk-now"${busy ? ' disabled aria-busy="true"' : ''}>${icon('mjDownload')}<span>${th(busy ? 'adm.bk.running' : 'adm.bk.now')}</span></button></div>
    <p class="small muted" data-key="bk-daily">${icon('clock')} ${daily}</p>
    ${srv?.offsite === true && !off ? '' : offsite}
    ${list}
    <details class="adm-bk-restore" data-key="bk-restore"><summary>${th('adm.bk.restoreTitle')}</summary>
      <p class="small">${th('adm.bk.restoreText')}</p>
      <p class="small"><b>${th('adm.bk.restoreDocker')}</b><br><code>${esc(cmds[0])}</code></p>
      <p class="small"><b>${th('adm.bk.restoreNative')}</b><br><code>${esc(cmds[1])}</code></p>
      <p class="small muted">${th('adm.bk.restoreAfter')}</p></details>
    <p class="small muted">${icon('lock')} ${th('adm.bk.privacy')}</p>`;
}

/** Téléchargement : POST (mot de passe, anti-CSRF), puis le fichier reçu est enregistré par le navigateur. */
async function download(name, password) {
  const res = await fetch(`${BACKUPS}/${encodeURIComponent(name)}/download`, {
    method: 'POST', credentials: 'same-origin',
    headers: { 'content-type': 'application/json', 'x-grimoire': '1', accept: 'application/gzip, application/json' },
    body: JSON.stringify({ confirm: true, password }),
  });
  if (!res.ok) {
    let msg = '';
    try { msg = (await res.json())?.error?.message || ''; } catch (e) { msg = ''; }
    const err = new Error(msg || t('api.err.error'));
    err.status = res.status;
    throw err;
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return blob.size;
}

registerGlobalActions({
  'adm-bk-now': async (el, ctx) => {
    if (!(await confirm(t('adm.bk.nowQ'), { ok: t('adm.bk.now') }))) return;
    ctx.ui.admBkBusy = true; ctx.render();
    try {
      const r = await api.post(BACKUPS, { confirm: true }, { queue: false });
      toast(t('adm.bk.done', { name: r.name, size: bytesText(r.bytes, lang()) }), { type: 'ok' });
      if (r.removed?.length) toast(t('adm.bk.rotated', { n: r.removed.length }));
    } catch (e) { toast(e.message, { type: 'error' }); } finally {
      ctx.ui.admBkBusy = false;
      store.invalidate(BACKUPS, { exact: true });
      store.invalidate('/api/admin/audit');
      ctx.render();
    }
  },
  'adm-bk-dl': async (el) => {
    const name = el.dataset.name;
    const v = await form({
      title: t('adm.bk.dlTitle'),
      intro: `<p class="banner warn small">${icon('lock')}<span>${th('adm.bk.dlWarn', { name })}</span></p>`,
      fields: [{ id: 'password', label: t('adm.bk.dlPassword'), type: 'password', required: true, autofocus: true, autocomplete: 'current-password', full: true }],
      ok: t('adm.bk.download'),
    });
    if (!v) return;
    el.disabled = true;
    try {
      const n = await download(name, v.password);
      toast(t('adm.bk.downloaded', { name, size: bytesText(n, lang()) }), { type: 'ok' });
      store.invalidate('/api/admin/audit');
    } catch (e) { toast(e.message, { type: 'error' }); } finally { el.disabled = false; }
  },
});


/* Réglages → Administration (2.2.1, lot « Serveur serein ») :
   - Alertes automatiques : le bilan de santé tourne chaque heure ; l'écran montre les problèmes en cours, le dernier
     passage, « Vérifier maintenant » et « M'envoyer une alerte d'essai » (cloche et push de cet appareil) ;
   - Journal des erreurs : erreurs du serveur et du navigateur regroupées (combien de fois, où, quand, quelle version),
     « Copier le rapport » (à coller à Claude ou à qui maintient l'appli) et « Marquer comme vues ».
   Rien ne part hors du serveur : ni courriel ni service de suivi d'erreurs.
   3.2 (lot 8, supervision-usage) : six panneaux de plus, tous lus et écrits par des routes gardées par la garde
   d'administration du serveur (server/routes/supervision.js) ; chaque écriture est confirmée et journalisée :
   - Serveur en direct (AD1) : connectés, sessions, temps de réponse, erreurs, disque, base, mémoire ; courbes sur 30 jours
     dessinées à la main en SVG (_surveillance-logic.js), chacune avec son tableau ;
   - Mesures d'usage (AD9) : écrans les plus ouverts, temps de chargement réels, erreurs par version ; agrégées par jour,
     sans contenu ni compte ; l'administrateur les coupe ici, chaque membre les refuse dans Confidentialité ;
   - Chercher dans le journal (AD5) : filtres qui, quoi, quand, texte ; export CSV ; durée de conservation ;
   - Santé des comptes (AD6) : comptes inactifs, sans double authentification, adresse non vérifiée, vieilles connexions ;
     gestes groupés confirmés (déconnecter, rappel par courriel si les courriels sont réglés) ;
   - Limites (SV10) : seuils par minute et taille des réponses (lus), place maximale par membre (réglable) ;
   - Sonde de production (QA11) : éteinte par défaut ; allumée, elle passe après chaque démarrage puis chaque heure. */
import { registerGlobalActions } from '../core/actions.js';
import { t, th, has, fmtDate, fmtRel } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc } from '../core/util.js';
import { toast } from '../core/dom.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { views } from '../core/app.js';
import { skel, loadError, copyBtn } from './_outils.js';
import { fieldHtml } from '../core/dom.js';
import { bytesText } from './_q2-logic.js';
import {
  errorReport, courbe, seriesServeur, jourCourt, dureeTexte, adresseJournal, GROUPES_JOURNAL, comptesFiltres, selectionValide, nomEcran,
} from './_surveillance-logic.js';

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

// ============================================================ 3.2 (lot 8, supervision-usage)
export const METRICS = '/api/admin/metrics';
export const HISTORY = '/api/admin/metrics/history?days=30';
export const USAGE = '/api/admin/usage?days=30';
export const AUDIT = '/api/admin/audit/search';
export const AUDIT_CSV = '/api/admin/audit/csv';
export const ACCOUNTS = '/api/admin/accounts/health';
export const LIMITS = '/api/admin/limits';
export const PROBE = '/api/admin/probe';

const lg = (ctx) => (ctx.lang === 'en' ? 'en' : 'fr');
const nombre = (ctx, n) => (Number.isFinite(n) ? new Intl.NumberFormat(lg(ctx) === 'en' ? 'en-US' : 'fr-FR').format(n) : '—');
const tuile = (key, label, value, sub = '', level = '') => `<div class="sv-tile${level ? ` ${level}` : ''}" data-key="${key}"><span class="sv-tile-l">${label}</span><b class="sv-tile-v">${value}</b>${sub ? `<span class="sv-tile-s">${sub}</span>` : ''}</div>`;

/** Serveur en direct (AD1) : instantané (actualisé toutes les 15 s à l'ouverture) et courbes sur 30 jours. */
export function livePanel(ctx) {
  const q = ctx.use(METRICS, { ttl: 15000 });
  if (q.loading) return skel(3);
  if (q.error) return loadError(q.error, METRICS);
  const m = q.data || {};
  const L = lg(ctx);
  const rec = m.http?.recent || {};
  const errPct = rec.n ? Math.round((rec.erreurs / rec.n) * 1000) / 10 : 0;
  const disk = m.disque || {};
  const tiles = [
    tuile('sv-live', th('sv.live.users'), esc(nombre(ctx, m.live?.users)), th('sv.live.conns', { n: m.live?.connections ?? 0 })),
    tuile('sv-sessions', th('sv.live.sessions'), esc(nombre(ctx, m.live?.sessions)), th('sv.live.campaigns', { n: m.live?.campaigns ?? 0 })),
    tuile('sv-p95', th('sv.live.p95'), esc(dureeTexte(rec.p95, L)), th('sv.live.p50', { v: dureeTexte(rec.p50, L), n: rec.n ?? 0 }), rec.p95 >= 1000 ? 'warn' : ''),
    tuile('sv-err', th('sv.live.errors'), esc(nombre(ctx, rec.erreurs ?? 0)), th('sv.live.errorsPct', { v: String(errPct).replace('.', L === 'en' ? '.' : ',') }), rec.erreurs ? 'warn' : ''),
    tuile('sv-disk', th('sv.live.disk'), disk.usedPct != null ? `${esc(disk.usedPct)} %` : '—', disk.free != null ? th('sv.live.diskFree', { v: bytesText(disk.free, L) }) : '', disk.usedPct >= 80 ? 'warn' : ''),
    tuile('sv-db', th('sv.live.db'), esc(bytesText(m.base?.bytes || 0, L)), m.base?.wal ? th('sv.live.wal', { v: bytesText(m.base.wal, L) }) : ''),
    tuile('sv-mem', th('sv.live.mem'), esc(bytesText(m.memoire?.rss || 0, L)), th('sv.live.uptime', { v: dureeTexte((m.uptimeSec || 0) * 1000, L) })),
    tuile('sv-tasks', th('sv.live.tasks'), esc(nombre(ctx, m.taches?.pending ?? 0)), m.taches ? th('sv.live.tasksLate', { late: m.taches.late ?? 0, failed: m.taches.failed24h ?? 0 }) : '', m.taches?.failed24h ? 'warn' : ''),
  ].join('');
  const lentes = (m.lentes || []).slice(0, 5);
  const slow = lentes.length
    ? `<details class="ou-details" data-key="sv-slow"><summary>${th('sv.live.slow')}</summary><ul class="list sv-routes">${lentes.map((r) => `<li><code class="grow" lang="zxx" translate="no">${esc(r.route)}</code><span class="s">${th('sv.live.route', { p95: dureeTexte(r.p95, L), n: r.n })}</span></li>`).join('')}</ul></details>`
    : '';
  return `<p class="hint">${th('sv.live.hint')}</p>
    <div class="sv-tiles" role="list">${tiles.replace(/<div class="sv-tile/g, '<div role="listitem" class="sv-tile')}</div>
    <div class="row"><span class="small muted grow">${th('sv.live.at', { when: fmtDate(m.at, 'time') })}</span><button type="button" class="btn sm" data-a="sv-refresh">${icon('refresh')}<span>${th('sv.refresh')}</span></button></div>
    ${slow}
    <h4 class="ou-h4">${th('sv.hist.title')}</h4>${historyCharts(ctx)}`;
}

/** Six courbes sur 30 jours, chacune avec « Voir en tableau ». */
function historyCharts(ctx) {
  const q = ctx.use(HISTORY, { ttl: 300000 });
  if (q.loading) return skel(2);
  if (q.error) return loadError(q.error, HISTORY);
  const L = lg(ctx);
  const items = q.data?.items || [];
  const fmt = {
    requests: (v) => nombre(ctx, v), users: (v) => nombre(ctx, v), errors: (v) => nombre(ctx, v),
    p95: (v) => dureeTexte(v, L), db: (v) => bytesText(v, L), disk: (v) => `${v} %`,
  };
  const charts = seriesServeur(items).map((s) => {
    const titre = t(`sv.hist.${s.id}`);
    const pts = s.values.map((x) => ({ label: jourCourt(x.day, L), value: x.value }));
    const rows = s.values.filter((x) => x.value != null);
    return `<figure class="sv-fig" data-key="svc-${s.id}"><figcaption>${esc(titre)}</figcaption>${courbe(pts, { titre, fmt: fmt[s.id], id: `svc-${s.id}` })}
      <details class="ou-details sv-table"><summary>${th('sv.hist.table')}</summary>${rows.length
        ? `<table><thead><tr><th scope="col">${th('sv.hist.day')}</th><th scope="col">${esc(titre)}</th></tr></thead><tbody>${rows.map((x) => `<tr><th scope="row">${esc(fmtDate(`${x.day}T12:00:00Z`, 'date'))}</th><td>${esc(fmt[s.id](x.value))}</td></tr>`).join('')}</tbody></table>`
        : `<p class="small muted">${th('sv.hist.empty')}</p>`}</details></figure>`;
  }).join('');
  return `<p class="small muted">${th('sv.hist.hint')}</p><div class="sv-charts">${charts}</div>`;
}

/** Mesures d'usage (AD9) : écrans, chargements réels, erreurs par version ; interrupteur de l'administrateur. */
export function usagePanel(ctx) {
  const q = ctx.use(USAGE, { ttl: 60000 });
  if (q.loading) return skel(3);
  if (q.error) return loadError(q.error, USAGE);
  const u = q.data || {};
  const L = lg(ctx);
  const sw = `<label class="check"><input type="checkbox" data-a="sv-usage-toggle"${u.enabled ? ' checked' : ''}><span>${th('sv.usage.on')}<small>${th('sv.usage.onHint')}</small></span></label>`;
  const screens = (u.screens || []).slice(0, 10);
  const top = screens.length ? Math.max(...screens.map((s) => s.n)) : 1;
  const ecrans = screens.length
    ? `<ol class="sv-bars" data-key="sv-screens">${screens.map((s) => `<li><span class="sv-bar-l">${esc(nomEcran(s.key, { views, has, t }))}</span><span class="sv-bar" style="--w:${Math.max(2, Math.round((s.n / top) * 100))}%" aria-hidden="true"></span><span class="sv-bar-v">${esc(nombre(ctx, s.n))}</span></li>`).join('')}</ol>`
    : `<p class="small muted" data-key="sv-screens">${th('sv.usage.none')}</p>`;
  const lo = u.loads || {};
  const ligne = (k) => (lo[k]?.n ? th('sv.usage.load', { p50: dureeTexte(lo[k].p50, L), p95: dureeTexte(lo[k].p95, L), n: lo[k].n }) : th('sv.usage.noLoad'));
  const errs = (u.errors || []).length
    ? `<table class="sv-tmini" data-key="sv-errv"><thead><tr><th scope="col">${th('sv.usage.version')}</th><th scope="col">${th('sv.usage.errClient')}</th><th scope="col">${th('sv.usage.errServer')}</th></tr></thead><tbody>${u.errors.map((e) => `<tr><th scope="row">${esc(e.version || '?')}</th><td>${esc(nombre(ctx, e.client))}</td><td>${esc(nombre(ctx, e.server))}</td></tr>`).join('')}</tbody></table>`
    : `<p class="small muted" data-key="sv-errv">${th('sv.usage.noErrors')}</p>`;
  const parJour = (lo.byDay || []).map((d) => ({ label: jourCourt(d.day, L), value: d.p50 }));
  return `<p class="hint">${th('sv.usage.hint', { days: u.days || 30 })}</p>${sw}
    <h4 class="ou-h4">${th('sv.usage.screens')}</h4>${ecrans}
    <h4 class="ou-h4">${th('sv.usage.loads')}</h4>
    <ul class="list sv-loads"><li data-key="sv-boot"><span class="grow"><span class="t">${th('sv.usage.boot')}</span><br><span class="s">${ligne('boot')}</span></span></li>
      <li data-key="sv-view"><span class="grow"><span class="t">${th('sv.usage.view')}</span><br><span class="s">${ligne('view')}</span></span></li></ul>
    ${parJour.length > 1 ? `<figure class="sv-fig" data-key="svc-boot"><figcaption>${th('sv.usage.bootDay')}</figcaption>${courbe(parJour, { titre: t('sv.usage.bootDay'), fmt: (v) => dureeTexte(v, L), id: 'svc-boot' })}</figure>` : ''}
    <h4 class="ou-h4">${th('sv.usage.errors')}</h4>${errs}
    <p class="small muted">${icon('lock')} ${th('sv.usage.privacy')}</p>`;
}

/** Chercher dans le journal (AD5) : filtres, résultats lisibles, export CSV des mêmes lignes, durée de conservation. */
export function auditSearchPanel(ctx, { line = (a) => a.action } = {}) {
  const f = ctx.ui.svAudit || {};
  const opts = [['', t('sv.audit.allActions')], ...GROUPES_JOURNAL.map((g) => [g, t(`sv.audit.g.${g.replace(/_$/, '')}`)])];
  const form = `<form class="form sv-audit-f" data-form="sv-audit" data-key="f-sv-audit" novalidate>
      ${fieldHtml({ id: 'svWho', label: t('sv.audit.who'), value: f.who || '', placeholder: t('sv.audit.whoPh'), maxlength: 80, keep: false })}
      ${fieldHtml({ id: 'svAction', label: t('sv.audit.what'), type: 'select', value: f.action || '', options: opts })}
      ${fieldHtml({ id: 'svFrom', label: t('sv.audit.from'), type: 'date', value: f.from || '', keep: false })}
      ${fieldHtml({ id: 'svTo', label: t('sv.audit.to'), type: 'date', value: f.to || '', keep: false })}
      ${fieldHtml({ id: 'svQ', label: t('sv.audit.text'), value: f.q || '', maxlength: 120, keep: false, full: true })}
      <div class="row full"><button type="submit" class="btn primary">${icon('search')}<span>${th('sv.audit.search')}</span></button>
        ${Object.values(f).some(Boolean) ? `<button type="button" class="btn ghost" data-a="sv-audit-clear">${icon('x')}<span>${th('sv.audit.clear')}</span></button>` : ''}
        <span class="grow"></span><a class="btn" data-key="sv-csv" href="${esc(adresseJournal(AUDIT_CSV, f))}" download>${icon('down')}<span>${th('sv.audit.csv')}</span></a></div></form>`;
  const key = adresseJournal(AUDIT, { ...f, limit: Number(ctx.ui.svAuditLimit) || 50 });
  const q = ctx.use(key, { ttl: 20000 });
  let res;
  if (q.loading) res = skel(3);
  else if (q.error) res = loadError(q.error, key);
  else {
    const items = q.data?.items || [];
    res = items.length
      ? `<p class="small muted" role="status" data-key="sv-audit-n">${th('sv.audit.count', { n: items.length })}</p><ul class="list adm-audit sv-audit-r">${items.map((a) => `<li data-key="sa-${esc(a.id)}"><span class="grow"><span class="t">${esc(line(ctx, a))}</span><br><span class="s"><time datetime="${esc(a.createdAt)}">${esc(fmtDate(a.createdAt, 'medium'))}</time> · <code>${esc(a.action)}</code></span></span></li>`).join('')}</ul>
        ${q.data?.next && (Number(ctx.ui.svAuditLimit) || 50) < 200 ? `<div class="row"><button type="button" class="btn sm ghost" data-a="sv-audit-more">${icon('down')}<span>${th('adm.audit.more')}</span></button></div>` : ''}`
      : `<p class="small muted" role="status" data-key="sv-audit-n">${th('sv.audit.none')}</p>`;
  }
  const keep = q.data?.keepDays ?? ctx.ui.svKeepDays ?? 0;
  const retention = `<form class="form sv-keep" data-form="sv-keep" data-key="f-sv-keep" novalidate>
      ${fieldHtml({ id: 'svKeep', label: t('sv.audit.keep'), type: 'number', value: String(keep || 0), min: 0, max: 3650, step: 1, hint: t('sv.audit.keepHint'), keep: false })}
      <div class="row full"><span class="pill" data-key="sv-keep-now">${keep ? th('sv.audit.keepN', { n: keep }) : th('sv.audit.keepAll')}</span><span class="grow"></span><button type="submit" class="btn">${icon('check')}<span>${th('sv.audit.keepSave')}</span></button></div></form>`;
  return `<p class="hint">${th('sv.audit.hint')}</p>${form}<div data-key="sv-audit-res">${res}</div>
    <h4 class="ou-h4">${th('sv.audit.keepTitle')}</h4>${retention}
    <p class="small muted">${icon('lock')} ${th('sv.audit.privacy')}</p>`;
}

const FLAGS = ['inactive', 'no2fa', 'unverified', 'oldSessions'];

/** Santé des comptes (AD6) : comptes à regarder, cases à cocher, gestes groupés confirmés. */
export function accountsPanel(ctx) {
  const q = ctx.use(ACCOUNTS, { ttl: 60000 });
  if (q.loading) return skel(3);
  if (q.error) return loadError(q.error, ACCOUNTS);
  const d = q.data || {};
  const filtre = FLAGS.includes(ctx.ui.svFlag) ? ctx.ui.svFlag : 'all';
  const shown = comptesFiltres(d.items, filtre);
  const sel = new Set(selectionValide(ctx.ui.svSel, shown));
  const chips = `<div class="seg sv-flags" role="radiogroup" aria-label="${th('sv.acc.filter')}">${['all', ...FLAGS].map((k) => `<label><input type="radio" name="sv-flag" value="${k}" data-a="sv-flag"${k === filtre ? ' checked' : ''}><span>${th('sv.acc.f.' + k)} <b>${esc(k === 'all' ? d.counts?.total ?? 0 : d.counts?.[k] ?? 0)}</b></span></label>`).join('')}</div>`;
  const pill = (f) => `<span class="pill warn sm">${th('sv.acc.flag.' + f)}</span>`;
  const list = shown.length
    ? `<ul class="list sv-accounts">${shown.map((u) => `<li data-key="sh-${esc(u.id)}"><label class="check sv-acc"><input type="checkbox" data-a="sv-pick" data-id="${esc(u.id)}"${sel.has(u.id) ? ' checked' : ''}><span><span class="t">${esc(u.displayName)} <span class="muted">@${esc(u.username)}</span>${u.isAdmin ? ` <span class="pill sm">${th('sv.acc.admin')}</span>` : ''}</span>
        <small>${u.lastSeenAt ? th('sv.acc.seen', { when: fmtRel(u.lastSeenAt) }) : th('sv.acc.never')} · ${th('sv.acc.sessions', { n: u.sessions })}</small><span class="sv-pills">${(u.flags || []).map(pill).join('')}</span></span></label></li>`).join('')}</ul>`
    : `<p class="small" data-key="sh-none">${icon('check')} ${th('sv.acc.none')}</p>`;
  const n = sel.size;
  const actions = shown.length ? `<div class="row sv-bulk" data-key="sv-bulk"><label class="check"><input type="checkbox" data-a="sv-pick-all"${n && n === shown.length ? ' checked' : ''}><span>${th('sv.acc.all')}</span></label><span class="grow small muted" role="status">${th('sv.acc.selected', { n })}</span>
      <button type="button" class="btn sm" data-a="sv-bulk" data-action="signout"${n ? '' : ' disabled'}>${icon('logout')}<span>${th('sv.acc.signout')}</span></button>
      ${d.mail ? `<button type="button" class="btn sm" data-a="sv-bulk" data-action="remind"${n ? '' : ' disabled'}>${icon('mail')}<span>${th('sv.acc.remind')}</span></button>` : ''}</div>
      ${d.mail ? '' : `<p class="small muted">${th('sv.acc.noMail')}</p>`}` : '';
  return `<p class="hint">${th('sv.acc.hint', { days: d.inactiveDays || 90, old: d.sessionDays || 30 })}</p>${chips}${actions}${list}`;
}

/** Limites (SV10) : seuils lus, place maximale par membre réglable. */
export function limitsPanel(ctx) {
  const q = ctx.use(LIMITS, { ttl: 60000 });
  if (q.loading) return skel(2);
  if (q.error) return loadError(q.error, LIMITS);
  const d = q.data || {};
  const pm = d.perMinute || {};
  const lignes = ['ecriture', 'recherche', 'export', 'lecture'].map((k) => `<li><span class="grow">${th('sv.lim.' + k)}</span><b>${esc(th('sv.lim.perMin', { n: pm[k] ?? '—' }))}</b></li>`).join('');
  return `<p class="hint">${th('sv.lim.hint')}</p>
    <ul class="list sv-limits" data-key="sv-limits">${lignes}<li><span class="grow">${th('sv.lim.response')}</span><b>${esc(th('sv.lim.mb', { n: d.maxResponseMb ?? 32 }))}</b></li>
      <li><span class="grow">${th('sv.lim.massRead')}</span><b>${esc(th('sv.lim.massReadV', { pages: d.massRead?.pages ?? 600, min: d.massRead?.fenetreMin ?? 10 }))}</b></li></ul>
    <form class="form sv-place" data-form="sv-limits" data-key="f-sv-limits" novalidate>
      ${fieldHtml({ id: 'svPlace', label: t('sv.lim.place'), type: 'number', value: String(d.userStorageMb || 0), min: 0, max: 1000000, step: 1, hint: t('sv.lim.placeHint'), keep: false })}
      <div class="row full"><span class="pill" data-key="sv-place-now">${d.userStorageMb ? th('sv.lim.placeN', { n: d.userStorageMb }) : th('sv.lim.placeNone')}</span><span class="grow"></span><button type="submit" class="btn">${icon('check')}<span>${th('sv.lim.save')}</span></button></div></form>`;
}

/** Sonde de production (QA11) : éteinte par défaut ; état, dernier passage, étapes. */
export function probePanel(ctx) {
  const q = ctx.use(PROBE, { ttl: 30000 });
  if (q.loading) return skel(2);
  if (q.error) return loadError(q.error, PROBE);
  const d = q.data || {};
  const last = d.last;
  const etat = !d.enabled ? `<span class="pill" data-key="sp-state">${th('sv.probe.off')}</span>`
    : !last ? `<span class="pill warn" data-key="sp-state">${th('sv.probe.pending')}</span>`
      : `<span class="pill ${last.ok ? 'ok' : 'bad'}" data-key="sp-state">${th(last.ok ? 'sv.probe.ok' : 'sv.probe.fail')}</span>`;
  const steps = last ? `<ul class="list sv-steps" data-key="sp-steps">${(last.steps || []).map((s) => `<li data-key="sp-${esc(s.id)}"><span class="pill ${s.ok ? 'ok' : 'bad'} sm">${icon(s.ok ? 'check' : 'x')}<span class="sr">${th(s.ok ? 'sv.probe.stepOk' : 'sv.probe.stepFail')}</span></span><span class="grow">${th('sv.probe.step.' + s.id)}${s.error ? ` <span class="small muted">${esc(s.error)}</span>` : ''}</span><span class="s">${esc(dureeTexte(s.ms, lg(ctx)))}</span></li>`).join('')}</ul>
    <p class="small muted">${th('sv.probe.lastAt', { when: fmtDate(last.at, 'medium'), v: last.version || '?' })}</p>` : '';
  const acct = d.account ? `<p class="small sv-probe-acct">${th('sv.probe.account', { user: d.account.username, campaign: d.account.campaignName })}</p>` : '';
  const busy = ctx.ui.svProbeBusy ? ' disabled aria-busy="true"' : '';
  const btns = d.enabled
    ? `<button type="button" class="btn" data-a="sv-probe-run"${busy}>${icon('refresh')}<span>${th(ctx.ui.svProbeBusy ? 'sv.probe.running' : 'sv.probe.run')}</span></button><button type="button" class="btn ghost" data-a="sv-probe" data-on="0"${busy}>${icon('x')}<span>${th('sv.probe.disable')}</span></button>`
    : `<button type="button" class="btn primary" data-a="sv-probe" data-on="1"${busy}>${icon('check')}<span>${th('sv.probe.enable')}</span></button>`;
  return `<p class="hint">${th('sv.probe.hint')}</p><div class="row">${etat}<span class="grow"></span></div>${acct}${steps}<div class="row">${btns}</div>
    <p class="small muted">${icon('lock')} ${th('sv.probe.privacy')}</p>`;
}

/** Les six panneaux, dans l'ordre de la page d'administration (sub : enveloppe de section des réglages). */
export function supervisionPanels(ctx, sub, { auditLine, can = () => true, full = true } = {}) {
  // 3.2 (intégration du lot 8) : chaque panneau suit la portée de ses routes (lib/roles-admin.js) ; limites et sonde
  // sont des réglages du serveur, réservés à l'administrateur complet
  return `${can('surveillance') ? sub(th('sv.live.title'), livePanel(ctx), 'ad-live') : ''}
    ${can('surveillance') ? sub(th('sv.usage.title'), usagePanel(ctx), 'ad-usage') : ''}
    ${can('surveillance') ? sub(th('sv.audit.title'), auditSearchPanel(ctx, { line: auditLine }), 'ad-auditx') : ''}
    ${can('comptes') ? sub(th('sv.acc.title'), accountsPanel(ctx), 'ad-accounts') : ''}
    ${full ? sub(th('sv.lim.title'), limitsPanel(ctx), 'ad-limits') : ''}
    ${full ? sub(th('sv.probe.title'), probePanel(ctx), 'ad-probe') : ''}`;
}

// ------------------------------------------------------------ envoi des formulaires (Réglages : forms de la vue)
const filtresDuFormulaire = (v) => ({ who: String(v.svWho || '').trim(), action: String(v.svAction || ''), from: String(v.svFrom || ''), to: String(v.svTo || ''), q: String(v.svQ || '').trim() });

export const supervisionForms = {
  async 'sv-audit'(form, ctx, v) {
    ctx.ui.svAudit = filtresDuFormulaire(v);
    ctx.ui.svAuditLimit = 50;
    ctx.render();
  },
  async 'sv-keep'(form, ctx, v) {
    const n = Math.round(Number(v.svKeep || 0));
    if (!Number.isInteger(n) || n < 0 || (n && (n < 30 || n > 3650))) { toast(t('sv.audit.keepBad'), { type: 'warn' }); return; }
    if (!(await ctx.confirm(n ? t('sv.audit.keepQ', { n }) : t('sv.audit.keepAllQ'), { ok: t('sv.audit.keepSave'), danger: !!n }))) return;
    try {
      const r = await api.put('/api/admin/audit/retention', { keepDays: n, confirm: true }, { queue: false });
      ctx.ui.svKeepDays = r.keepDays;
      store.invalidate(AUDIT); store.invalidate('/api/admin/audit');
      toast(r.purged ? t('sv.audit.keepPurged', { n: r.purged }) : t('ui.saved'), { type: 'ok' });
    } catch (e) { toast(e.message, { type: 'error' }); }
  },
  async 'sv-limits'(form, ctx, v) {
    const n = Math.round(Number(v.svPlace || 0));
    if (!Number.isInteger(n) || n < 0) { toast(t('sv.lim.bad'), { type: 'warn' }); return; }
    if (!(await ctx.confirm(n ? t('sv.lim.placeQ', { n }) : t('sv.lim.placeNoneQ'), { ok: t('sv.lim.save') }))) return;
    try {
      const r = await api.put(LIMITS, { userStorageMb: n, confirm: true }, { queue: false });
      store.set(LIMITS, r);
      store.invalidate('/api/admin/audit');
      toast(t('ui.saved'), { type: 'ok' });
    } catch (e) { toast(e.message, { type: 'error' }); }
  },
};

registerGlobalActions({
  'sv-refresh': () => { store.invalidate(METRICS); store.invalidate(HISTORY); },
  'sv-usage-toggle': async (el, ctx) => {
    const on = el.checked;
    if (!(await ctx.confirm(t(on ? 'sv.usage.onQ' : 'sv.usage.offQ'), { ok: t(on ? 'sv.usage.onGo' : 'sv.usage.offGo'), danger: false }))) { el.checked = !on; return; }
    try {
      await api.put('/api/admin/usage/policy', { enabled: on, confirm: true }, { queue: false });
      store.invalidate(USAGE); store.invalidate('/api/admin/audit');
      toast(t(on ? 'sv.usage.onDone' : 'sv.usage.offDone'), { type: 'ok' });
    } catch (e) { el.checked = !on; toast(e.message, { type: 'error' }); }
  },
  'sv-audit-more': (el, ctx) => { ctx.ui.svAuditLimit = Math.min(200, (Number(ctx.ui.svAuditLimit) || 50) + 50); ctx.render(); },
  'sv-audit-clear': (el, ctx) => { ctx.ui.svAudit = {}; ctx.ui.svAuditLimit = 50; ctx.render(); },
  'sv-flag': (el, ctx) => { ctx.ui.svFlag = el.value; ctx.ui.svSel = []; ctx.render(); },
  'sv-pick': (el, ctx) => {
    const s = new Set(ctx.ui.svSel || []);
    if (el.checked) s.add(el.dataset.id); else s.delete(el.dataset.id);
    ctx.ui.svSel = [...s]; ctx.render();
  },
  'sv-pick-all': (el, ctx) => {
    const d = store.get(ACCOUNTS);
    ctx.ui.svSel = el.checked ? comptesFiltres(d?.items, FLAGS.includes(ctx.ui.svFlag) ? ctx.ui.svFlag : 'all').map((u) => u.id) : [];
    ctx.render();
  },
  'sv-bulk': async (el, ctx) => {
    const d = store.get(ACCOUNTS);
    const ids = selectionValide(ctx.ui.svSel, comptesFiltres(d?.items, FLAGS.includes(ctx.ui.svFlag) ? ctx.ui.svFlag : 'all'));
    if (!ids.length) return;
    const action = el.dataset.action === 'remind' ? 'remind' : 'signout';
    const ok = await ctx.confirm(t(action === 'remind' ? 'sv.acc.remindQ' : 'sv.acc.signoutQ', { n: ids.length }), { title: t(action === 'remind' ? 'sv.acc.remind' : 'sv.acc.signout'), ok: t(action === 'remind' ? 'sv.acc.remindGo' : 'sv.acc.signoutGo'), danger: action === 'signout' });
    if (!ok) return;
    try {
      const r = await api.post('/api/admin/accounts/bulk', { action, ids, confirm: true }, { queue: false });
      ctx.ui.svSel = [];
      store.invalidate(ACCOUNTS); store.invalidate('/api/admin/audit'); store.invalidate('/api/admin/users');
      toast(t(action === 'remind' ? 'sv.acc.remindDone' : 'sv.acc.signoutDone', { n: r.done }), { type: 'ok' });
    } catch (e) { toast(e.message, { type: 'error' }); }
  },
  'sv-probe': async (el, ctx) => {
    const on = el.dataset.on === '1';
    if (!(await ctx.confirm(t(on ? 'sv.probe.enableQ' : 'sv.probe.disableQ'), { title: t('sv.probe.title'), ok: t(on ? 'sv.probe.enable' : 'sv.probe.disable'), danger: false }))) return;
    ctx.ui.svProbeBusy = true; ctx.render();
    try {
      const d = await api.post(`${PROBE}/${on ? 'enable' : 'disable'}`, { confirm: true }, { queue: false });
      store.set(PROBE, d); store.invalidate('/api/admin/audit');
      toast(t(on ? 'sv.probe.enabled' : 'sv.probe.disabled'), { type: 'ok' });
    } catch (e) { toast(e.message, { type: 'error' }); } finally { ctx.ui.svProbeBusy = false; ctx.render(); }
  },
  'sv-probe-run': async (el, ctx) => {
    ctx.ui.svProbeBusy = true; ctx.render();
    try {
      const d = await api.post(`${PROBE}/run`, { confirm: true }, { queue: false });
      store.set(PROBE, d);
      toast(t(d.last?.ok ? 'sv.probe.ok' : 'sv.probe.fail'), { type: d.last?.ok ? 'ok' : 'error' });
    } catch (e) { toast(e.message, { type: 'error' }); } finally { ctx.ui.svProbeBusy = false; ctx.render(); }
  },
});

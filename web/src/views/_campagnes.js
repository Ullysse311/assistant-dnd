/* Campagnes : MJ autonomes, quotas et cycle de vie (2.6, lot 5, A13 + A8) — interface.
   - Réglages → Campagne (MJ) : place et IA consommées avec les quotas, cloner comme modèle, transmettre, exporter
     vers un autre serveur, archiver / désarchiver ;
   - Réglages → Confidentialité (tout membre) : accord pour que ses données privées partent dans un export ;
   - Réglages → Administration : campagnes du serveur (consommation, quotas, archivage, transmission, export), MJ
     autonomes (droit de créer des campagnes), import d'une archive venue d'un autre Grimoire ;
   - écran des campagnes : « Créer ma campagne » pour un compte qui en a le droit, campagnes archivées à part.
   Le serveur vérifie chaque droit (routes/lifecycle.js) : cette interface ne fait que les refléter. */
import { registerGlobalActions } from '../core/actions.js';
import { t, th, fmtDate, getLang as lang } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc } from '../core/util.js';
import { toast, confirm, form } from '../core/dom.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { go, href } from '../core/router.js';
import { app } from '../core/app.js';
import { skel, loadError } from './_outils.js';
import { sizeText, usageState, AI_PERIODS, GRANT_DEFAULTS, QUOTA_LIMITS } from '../../../shared/campagnes.js';
import { campaignFactsLine, asleepPill, campaignAiLine, quotaCostField, quotaCostValue } from './_compte-campagnes.js'; // 2.8 (A9 + A12)
import { accessRequestBlock } from './_admin-roles.js'; // 3.2 (lot 8, AD7)

export const RIGHTS = '/api/me/campaign-rights';
export const ADMIN_CAMPAIGNS = '/api/admin/campaigns';
export const GRANTS = '/api/admin/campaign-rights';
const lifeKey = (cid) => `/api/campaigns/${cid}/lifecycle`;
const AUDIT = '/api/admin/audit';

// ------------------------------------------------------------ petits morceaux

/** Jauge d'une consommation : libellé, texte « 12,5 Mo sur 200 Mo », barre (rien sans limite). */
function meter(label, text, used, max, key) {
  const u = usageState(used, max);
  const bar = u.state === 'none' ? ''
    : `<div class="cv-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${u.pct}" aria-label="${esc(t('cv.usage.barOf', { what: label, pct: u.pct }))}"><i style="width:${u.pct}%"></i></div>`;
  const pill = u.state === 'full' ? ` <span class="pill bad">${th('cv.usage.full')}</span>` : u.state === 'warn' ? ` <span class="pill warn">${th('cv.usage.warn')}</span>` : '';
  return `<div class="cv-meter" data-state="${u.state}" data-key="${esc(key)}"><div class="cv-meter-h"><span>${esc(label)}</span><b>${esc(text)}${pill}</b></div>${bar}</div>`;
}
/** Place et requêtes IA d'une campagne (forme de quotas.usage côté serveur). */
export function usageHtml(usage, key = 'u') {
  if (!usage) return '';
  const lg = lang();
  const s = usage.storage || {};
  const a = usage.ai || {};
  const per = AI_PERIODS.includes(a.period) ? a.period : 'month';
  const sText = s.max == null ? t('cv.usage.noLimit', { used: sizeText(s.used, lg) }) : t('cv.usage.of', { used: sizeText(s.used, lg), max: sizeText(s.max, lg) });
  const aText = a.max == null ? t(`cv.usage.aiNone.${per}`, { used: a.used || 0 }) : a.max === 0 ? t('cv.usage.aiClosed') : t(`cv.usage.aiOf.${per}`, { used: a.used || 0, max: a.max });
  return `<div class="cv-meters">${meter(t('cv.usage.files'), sText, s.used || 0, s.max, `${key}-files`)}${meter(t('cv.usage.ai'), aText, a.used || 0, a.max === 0 ? null : a.max, `${key}-ai`)}</div>`;
}
/** Quotas en une ligne : « 200 Mo · 300 requêtes IA par mois ». */
export function quotaText(q) {
  if (!q) return '';
  const st = q.storageMb == null ? t('cv.quota.storageNone') : t('cv.quota.storage', { n: q.storageMb });
  const ai = q.aiCalls == null ? t('cv.quota.aiNone') : q.aiCalls === 0 ? t('cv.quota.aiClosed') : t(`cv.quota.ai.${q.aiPeriod === 'day' ? 'day' : 'month'}`, { n: q.aiCalls });
  return `${st} · ${ai}`;
}
const sub = (title, body, key) => `<div class="sec" data-key="${key}"><h3>${title}</h3>${body}</div>`;
const names = (list) => list.map((m) => m.displayName).join(', ');
/** Valeur de quota saisie : vide → null (sans limite), sinon entier borné. */
const numOrNull = (v) => (v === '' || v == null ? null : Math.max(0, Math.floor(Number(v)) || 0));

/** Téléchargement d'une archive : POST (mot de passe, anti-CSRF), le fichier reçu est enregistré par le navigateur. */
async function downloadArchive(url, body) {
  const res = await fetch(url, {
    method: 'POST', credentials: 'same-origin',
    headers: { 'content-type': 'application/json', 'x-grimoire': '1', accept: 'application/gzip, application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let msg = '';
    try { msg = (await res.json())?.error?.message || ''; } catch (e) { msg = ''; }
    throw new Error(msg || t('api.err.error'));
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || 'grimoire-campagne.tar.gz';
  const blob = await res.blob();
  const a = document.createElement('a');
  const u = URL.createObjectURL(blob);
  a.href = u; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
  return { name, size: blob.size };
}
async function exportFlow(url, extra = {}) {
  const v = await form({
    title: t('cv.export.dlTitle'),
    intro: `<p class="banner warn small">${icon('lock')}<span>${th('cv.export.warn')}</span></p>`,
    fields: [{ id: 'password', label: t('cv.export.password'), type: 'password', required: true, autofocus: true, autocomplete: 'current-password', full: true }],
    ok: t('cv.export.btn').replace('…', ''),
  });
  if (!v) return;
  toast(t('cv.export.busy'));
  try {
    const r = await downloadArchive(url, { ...extra, password: v.password });
    toast(t('cv.export.done', { name: r.name, size: sizeText(r.size, lang()) }), { type: 'ok' });
    store.invalidate(AUDIT);
  } catch (e) { toast(e.message, { type: 'error' }); }
}
const refreshCampaign = (cid) => {
  store.invalidate(`/api/campaigns/${cid}`, { exact: true });
  store.invalidate(lifeKey(cid), { exact: true });
  store.invalidate('/api/campaigns', { exact: true });
  store.invalidate(ADMIN_CAMPAIGNS, { exact: true });
  store.invalidate(RIGHTS, { exact: true });
  store.invalidate(AUDIT);
};

// ------------------------------------------------------------ Réglages → Campagne (MJ)

/**
 * Morceaux de la section « Campagne » du MJ : top (campagne archivée : bandeau et « Désarchiver », en tête de la
 * section) et subs (place et IA, puis cycle de vie, en fin de section).
 */
export function campagneVie(ctx) {
  const key = lifeKey(ctx.cid);
  const q = ctx.use(key, { ttl: 30000 });
  if (q.loading) return { top: '', subs: sub(th('cv.title'), skel(3), 'k-vie') };
  if (q.error) return { top: '', subs: sub(th('cv.title'), loadError(q.error, key), 'k-vie') };
  const d = q.data || {};
  const archived = !!d.archivedAt;
  const since = archived ? t('cv.archived.since', { date: fmtDate(d.archivedAt, 'medium'), by: d.archivedByName ? t('cv.archived.by', { name: d.archivedByName }) : '' }) : '';
  const top = archived ? `<div class="banner warn cv-archived" data-key="cv-archived" role="status">${icon('lock')}<div class="grow"><b>${th('cv.archived.banner')}</b><p class="small">${esc(since)} ${th('cv.archived.settingsHint')}</p>
      <div class="row"><button type="button" class="btn primary" data-a="cv-unarchive" data-cid="${esc(ctx.cid)}">${icon('refresh')}<span>${th('cv.unarchive.btn')}</span></button></div></div></div>` : '';
  const others = (d.members || []).filter((m) => m.id !== ctx.me?.id);
  const r = d.rights || {};
  const canClone = !!r.can;
  const cloneWhy = canClone ? (r.admin ? '' : th('cv.clone.left', { n: r.left })) : r.max ? th('cv.clone.limit', { n: r.active, max: r.max }) : th('cv.clone.noRight');
  const given = (d.members || []).filter((m) => m.consent || m.id === ctx.me?.id);
  const missing = (d.members || []).filter((m) => !m.consent && m.id !== ctx.me?.id);
  const usage = sub(th('cv.usage.title'), `<p class="hint">${th('cv.usage.hint')}</p>${usageHtml(d.usage, 'k')}`, 'k-usage');
  // 4.0 (table-joueurs) : campagne tenue par les joueurs : l'organisateur archive ; cloner, transmettre (remplacé par la
  // bascule, views/_table-joueurs.js) et exporter restent au MJ et à l'administrateur
  const pj = !!ctx.campaign?.tenue?.joueurs;
  const life = sub(th('cv.title'), `${pj ? '' : `
    <div class="cv-act" data-key="cv-clone"><h4 class="ou-h4">${icon('copy')} ${th('cv.clone.title')}</h4>
      <p class="hint">${th('cv.clone.hint', { n: d.clone?.entries || 0, hb: d.clone?.homebrew || 0, files: d.clone?.files || 0 })}</p>
      ${cloneWhy ? `<p class="small muted" id="cv-clone-why">${cloneWhy}</p>` : ''}
      <div class="row"><button type="button" class="btn" data-a="cv-clone" data-cid="${esc(ctx.cid)}" data-name="${esc(d.name || '')}"${canClone ? '' : ' disabled aria-describedby="cv-clone-why"'}>${icon('copy')}<span>${th('cv.clone.btn')}</span></button></div></div>
    <div class="cv-act" data-key="cv-transfer"><h4 class="ou-h4">${icon('users')} ${th('cv.transfer.title')}</h4>
      <p class="hint">${th('cv.transfer.hint')}</p>
      ${others.length ? `<div class="row"><button type="button" class="btn" data-a="cv-transfer" data-cid="${esc(ctx.cid)}">${icon('users')}<span>${th('cv.transfer.btn')}</span></button></div>` : `<p class="small muted">${th('cv.transfer.none')}</p>`}</div>
    <div class="cv-act" data-key="cv-export"><h4 class="ou-h4">${icon('download')} ${th('cv.export.title')}</h4>
      <p class="hint">${th('cv.export.hint')}</p>
      <ul class="ou-ul small" data-key="cv-consents">${missing.length ? `<li>${th('cv.export.given', { names: names(given) })}</li><li>${th('cv.export.missing', { names: names(missing) })}</li>` : `<li>${th('cv.export.allGiven')}</li>`}</ul>
      <div class="row"><button type="button" class="btn" data-a="cv-export" data-cid="${esc(ctx.cid)}">${icon('download')}<span>${th('cv.export.btn')}</span></button></div></div>`}
    <div class="cv-act" data-key="cv-archive"><h4 class="ou-h4">${icon('lock')} ${th(archived ? 'cv.archived.banner' : 'cv.archive.title')}</h4>
      <p class="hint">${archived ? esc(since) : th('cv.archive.hint')}</p>
      <div class="row">${archived
    ? `<button type="button" class="btn" data-a="cv-unarchive" data-cid="${esc(ctx.cid)}">${icon('refresh')}<span>${th('cv.unarchive.btn')}</span></button>`
    : `<button type="button" class="btn ghost danger" data-a="cv-archive" data-cid="${esc(ctx.cid)}" data-name="${esc(d.name || '')}">${icon('lock')}<span>${th('cv.archive.btn')}</span></button>`}</div></div>`, 'k-vie');
  return { top, subs: usage + life };
}

// ------------------------------------------------------------ Réglages → Confidentialité (tout membre)

export function consentBlock(ctx) {
  if (!ctx.cid) return '';
  const key = `/api/campaigns/${ctx.cid}/lifecycle/consent`;
  const q = ctx.use(key, { ttl: 60000 });
  const body = q.loading ? skel(1) : q.error ? loadError(q.error, key)
    : `<label class="check" data-key="cv-consent"><input type="checkbox" data-a="cv-consent" data-cid="${esc(ctx.cid)}"${q.data?.consent ? ' checked' : ''}><span>${th('cv.consent.on')}<small>${th('cv.consent.hint')}</small></span></label>`;
  return sub(th('cv.consent.title'), body, 'c-export');
}

// ------------------------------------------------------------ écran des campagnes

/** Bouton « Créer ma campagne » (compte qui a le droit, sans être administrateur) ; '' sinon. */
export function createButton(ctx, cls = 'btn primary') {
  if (!ctx.me || ctx.me.isAdmin) return '';
  const q = ctx.use(RIGHTS, { ttl: 60000 });
  const r = q.data;
  // 3.2 (AD7) : sans le droit de créer, « Demander à héberger ma campagne » (ou l'état de la demande)
  if (!r || (!r.can && !r.max)) return r ? accessRequestBlock(ctx, cls) : '';
  if (!r.can) return `<p class="small cv-limit" data-key="cv-limit">${th('cv.clone.limit', { n: r.active, max: r.max })}</p>`;
  return `<button type="button" class="${cls}" data-a="cv-create">${icon('castle')}<span>${th('cv.create.btn')}</span></button>`;
}

// ------------------------------------------------------------ Réglages → Administration

/** Campagnes du serveur : consommation et quotas, archivage, transmission, export. */
export function adminCampaignsPanel(ctx) {
  const q = ctx.use(ADMIN_CAMPAIGNS, { ttl: 20000 });
  if (q.loading) return skel(3);
  if (q.error) return loadError(q.error, ADMIN_CAMPAIGNS);
  const items = q.data?.items || [];
  if (!items.length) return `<p class="muted">${th('cv.adm.camps.none')}</p>`;
  const lg = lang();
  return `<p class="hint">${th('cv.adm.camps.hint')}</p><ul class="list cv-camps">${items.map((c) => {
    const gms = (c.members || []).filter((m) => m.role === 'gm');
    const s = c.usage?.storage || {};
    const short = `${sizeText(s.used || 0, lg)}${s.max != null ? ` / ${sizeText(s.max, lg)}` : ''}`;
    const st = usageState(s.used || 0, s.max);
    return `<li data-key="cc-${esc(c.id)}" class="cv-camp${c.archivedAt ? ' off' : ''}"><details data-key="ccd-${esc(c.id)}">
      <summary><span class="grow"><span class="t">${esc(c.name)}</span>${c.archivedAt ? ` <span class="pill">${icon('lock')}${th('cv.list.archivedPill')}</span>` : ''}${st.state === 'full' ? ` <span class="pill bad">${th('cv.usage.full')}</span>` : st.state === 'warn' ? ` <span class="pill warn">${th('cv.usage.warn')}</span>` : ''}${asleepPill(c)}<br>
        <span class="s">${gms.length ? th('cv.adm.gms', { names: names(gms) }) : ''}${c.createdByName ? ` · ${th('cv.adm.createdBy', { name: c.createdByName })}` : ''}</span><br>
        <span class="s">${th('cv.adm.counts', { p: c.players || 0, g: c.guests || 0, c: c.characters || 0 })} · ${esc(short)}</span><br>
        <span class="s" data-key="cc-facts">${campaignFactsLine(c)}</span></span></summary>
      <div class="adm-u-b">
        ${c.archivedAt ? `<p class="small muted">${esc(t('cv.archived.since', { date: fmtDate(c.archivedAt, 'medium'), by: '' }))}</p>` : ''}
        ${usageHtml(c.usage, `cc-${c.id}`)}
        ${campaignAiLine(c)}
        <div class="row adm-acts">
          <button type="button" class="btn sm" data-a="cv-adm-quota" data-cid="${esc(c.id)}">${icon('gear')}<span>${th('cv.adm.quota.btn')}</span></button>
          ${c.archivedAt
    ? `<button type="button" class="btn sm" data-a="cv-adm-unarchive" data-cid="${esc(c.id)}" data-name="${esc(c.name)}">${icon('refresh')}<span>${th('cv.unarchive.btn')}</span></button>`
    : `<button type="button" class="btn sm ghost" data-a="cv-adm-archive" data-cid="${esc(c.id)}" data-name="${esc(c.name)}">${icon('lock')}<span>${th('cv.archive.btn')}</span></button>`}
          <button type="button" class="btn sm ghost" data-a="cv-adm-transfer" data-cid="${esc(c.id)}">${icon('users')}<span>${th('cv.transfer.btn')}</span></button>
          <button type="button" class="btn sm ghost" data-a="cv-adm-export" data-cid="${esc(c.id)}">${icon('download')}<span>${th('cv.export.btn')}</span></button>
        </div>
      </div></details></li>`;
  }).join('')}</ul>`;
}

/** MJ autonomes : comptes qui ont le droit de créer des campagnes. */
export function adminCreatorsPanel(ctx) {
  const q = ctx.use(GRANTS, { ttl: 20000 });
  if (q.loading) return skel(2);
  if (q.error) return loadError(q.error, GRANTS);
  const items = q.data?.items || [];
  const list = items.length ? `<ul class="list cv-grants">${items.map((g) => `<li data-key="g-${esc(g.userId)}"><span class="grow"><span class="t">${esc(g.displayName)}</span> <span class="s">@${esc(g.username)}</span>${g.disabled ? ` <span class="pill bad">${th('adm.u.blocked')}</span>` : ''}<br>
      <span class="s">${th('cv.adm.creators.line', { active: g.active, max: g.maxCampaigns })} · ${esc(quotaText(g))}</span><br>
      <span class="s">${th('cv.adm.creators.by', { name: g.grantedByName || '?', date: fmtDate(g.grantedAt, 'medium') })}</span></span>
      <span class="cv-grant-acts"><button type="button" class="btn sm" data-a="cv-adm-grant" data-uid="${esc(g.userId)}" aria-label="${th('cv.adm.creators.editOf', { name: g.displayName })}">${icon('edit')}<span>${th('cv.adm.creators.edit')}</span></button>
      <button type="button" class="btn sm ghost danger" data-a="cv-adm-revoke" data-uid="${esc(g.userId)}" data-name="${esc(g.displayName)}" aria-label="${th('cv.adm.creators.revokeOf', { name: g.displayName })}">${icon('x')}<span>${th('cv.adm.creators.revoke')}</span></button></span></li>`).join('')}</ul>`
    : `<p class="muted">${th('cv.adm.creators.none')}</p>`;
  return `<p class="hint">${th('cv.adm.creators.hint')}</p>${list}
    <div class="row"><button type="button" class="btn primary" data-a="cv-adm-grant">${icon('plus')}<span>${th('cv.adm.creators.grant')}</span></button></div>`;
}

// ---- import (état gardé dans le module : l'envoi continue si l'écran se redessine)
const imp = { busy: false, pct: 0, token: null, preview: null, result: null, error: null, fileName: '' };
const CHUNK = 4 * 1024 * 1024;

export function adminImportPanel() {
  if (imp.result) {
    const r = imp.result;
    return `<div class="banner ok" data-key="cv-imp-done" role="status">${icon('check')}<div class="grow"><b>${th('cv.imp.done', { name: r.name })}</b>
      ${r.created?.length ? `<p class="small">${th('cv.imp.created', { list: r.created.map((u) => `${u.displayName} (@${u.username})`).join(', ') })}</p>` : ''}
      <div class="row"><button type="button" class="btn sm ghost" data-a="cv-imp-reset">${icon('upload')}<span>${th('cv.imp.again')}</span></button></div></div></div>`;
  }
  if (imp.preview) {
    const p = imp.preview;
    const c = p.counts || {};
    const rows = (p.people || []).map((x) => {
      const opts = [`<option value="new"${x.match ? '' : ' selected'}>${th('cv.imp.new', { username: x.username })}</option>`]
        .concat((imp.users || []).map((u) => `<option value="${esc(u.id)}"${x.match?.id === u.id ? ' selected' : ''}>${esc(`${u.displayName} (@${u.username})`)}</option>`)).join('');
      return `<li data-key="ip-${esc(x.ref)}"><span class="grow"><span class="t">${esc(x.displayName)}</span> <span class="s">@${esc(x.username)}${x.role ? ` · ${th('role.' + x.role)}` : ''}${x.consent ? ` · ${th('cv.imp.consent')}` : ''}</span></span>
        <label class="sr" for="cv-ip-${esc(x.ref)}">${th('cv.imp.accountOf', { name: x.displayName })}</label><select id="cv-ip-${esc(x.ref)}" class="cv-ip" data-ref="${esc(x.ref)}">${opts}</select></li>`;
    }).join('');
    return `<div class="card inner cv-imp" data-key="cv-imp-prev">
      <p><b>${esc(p.campaign?.name || '')}</b>${p.campaign?.archivedAt ? ` <span class="pill">${th('cv.list.archivedPill')}</span>` : ''}<br><span class="small muted">${th('cv.imp.from', { date: p.exportedAt ? fmtDate(p.exportedAt, 'medium') : '?', name: p.exportedBy || '?', version: p.version || '?' })}</span></p>
      <p class="small">${th('cv.imp.counts', { entries: c.entries || 0, characters: c.characters || 0, homebrew: c.homebrew || 0, files: c.files || 0, members: c.members || 0 })}</p>
      ${p.consentMissing?.length ? `<p class="small muted">${th('cv.imp.missing', { names: p.consentMissing.join(', ') })}</p>` : ''}
      ${p.warnings?.length ? `<p class="banner warn small">${icon('question')}<span>${th('cv.imp.warnings', { n: p.warnings.length })}</span></p>` : ''}
      <div class="field"><label for="cv-imp-name">${th('cv.imp.name')}</label><input id="cv-imp-name" maxlength="120" value="${esc(p.campaign?.name || '')}" data-keep="1" autocomplete="off"></div>
      <h4 class="ou-h4">${th('cv.imp.people')}</h4><p class="hint">${th('cv.imp.peopleHint')}</p>
      <ul class="list cv-people">${rows}</ul>
      <div class="row"><button type="button" class="btn primary" data-a="cv-imp-go"${imp.busy ? ' disabled aria-busy="true"' : ''}>${icon('upload')}<span>${th('cv.imp.go')}</span></button>
      <button type="button" class="btn ghost" data-a="cv-imp-cancel">${th('ui.cancel')}</button></div></div>`;
  }
  const prog = imp.busy ? `<div class="cv-meter" data-state="ok" data-key="cv-imp-prog"><div class="cv-meter-h"><span>${esc(imp.fileName)}</span><b>${imp.pct < 100 ? th('cv.imp.sending', { pct: imp.pct }) : th('cv.imp.reading')}</b></div>
      <div class="cv-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${imp.pct}" aria-label="${esc(t('cv.imp.sending', { pct: imp.pct }))}"><i style="width:${imp.pct}%"></i></div></div>` : '';
  return `<p class="hint">${th('cv.imp.hint')}</p>${imp.error ? `<p class="banner bad small" role="alert">${esc(imp.error)}</p>` : ''}${prog}
    <label class="btn ou-file" data-key="cv-imp-pick"${imp.busy ? ' aria-disabled="true"' : ''}>${icon('upload')}<span>${th('cv.imp.pick')}</span><input type="file" class="sr" accept=".gz,.tgz,application/gzip" data-a="cv-imp-file" aria-label="${th('cv.imp.pick')}"${imp.busy ? ' disabled' : ''}></label>`;
}

async function sendArchive(file) {
  const start = await api.post('/api/admin/campaign-imports', { confirm: true, size: file.size }, { queue: false });
  imp.token = start.token;
  const step = Number(start.chunk) || CHUNK;
  for (let off = 0; off < file.size; off += step) {
    const res = await fetch(`/api/admin/campaign-imports/${encodeURIComponent(start.token)}?offset=${off}`, {
      method: 'PUT', credentials: 'same-origin', headers: { 'content-type': 'application/octet-stream', 'x-grimoire': '1' }, body: file.slice(off, off + step),
    });
    if (!res.ok) {
      let msg = ''; try { msg = (await res.json())?.error?.message || ''; } catch (e) { msg = ''; }
      throw new Error(msg || t('api.err.error'));
    }
    imp.pct = Math.min(100, Math.round(((off + step) / file.size) * 100));
    app.render();
  }
  return start.token;
}

// ------------------------------------------------------------ actions

/** Choix d'un membre de la campagne : liste du MJ (vue d'ensemble) ou de l'administrateur (toutes les campagnes). */
function membersOf(cid) {
  const life = store.get(lifeKey(cid));
  if (life?.members) return life.members;
  return (store.get(ADMIN_CAMPAIGNS)?.items || []).find((c) => c.id === cid)?.members || [];
}

async function transferFlow(ctx, cid, { admin = false } = {}) {
  const me = ctx.me?.id;
  const list = membersOf(cid).filter((m) => m.id !== me && !m.disabled);
  if (!list.length) { toast(t('cv.transfer.none'), { type: 'warn' }); return; }
  const v = await form({
    title: t('cv.transfer.title'),
    intro: `<p class="small">${th('cv.transfer.hint')}</p>`,
    fields: [
      { id: 'userId', label: t('cv.transfer.to'), type: 'select', value: list.find((m) => m.role !== 'gm')?.id || list[0].id, options: list.map((m) => [m.id, `${m.displayName}${m.role ? ` · ${t('role.' + m.role)}` : ''}`]), full: true },
      admin ? { id: 'demoteOthers', label: t('cv.adm.transfer.demote'), type: 'checkbox', value: false, full: true } : { id: 'keepGm', label: t('cv.transfer.keep'), type: 'checkbox', value: true, hint: t('cv.transfer.keepHint'), full: true },
    ],
    ok: t('cv.transfer.btn').replace('…', ''),
  });
  if (!v) return;
  const who = list.find((m) => m.id === v.userId);
  const leave = !admin && !v.keepGm;
  const camp = ctx.campaign?.id === cid ? ctx.campaign.name : (store.get(ADMIN_CAMPAIGNS)?.items || []).find((c) => c.id === cid)?.name || '';
  if (!(await confirm(t(leave ? 'cv.transfer.qLeave' : 'cv.transfer.q', { name: who?.displayName || '', campaign: camp }), { careful: true, ok: t('cv.transfer.btn').replace('…', '') }))) return;
  try {
    const url = admin ? `/api/admin/campaigns/${encodeURIComponent(cid)}/transfer` : `${lifeKey(cid)}/transfer`;
    await api.post(url, admin ? { confirm: true, userId: v.userId, demoteOthers: !!v.demoteOthers } : { userId: v.userId, keepGm: !!v.keepGm }, { queue: false });
    toast(t('cv.transfer.done', { name: who?.displayName || '' }), { type: 'ok' });
    refreshCampaign(cid);
    store.invalidate(`/api/campaigns/${cid}/members`, { exact: true });
  } catch (e) { toast(e.message, { type: 'error' }); }
}

async function grantForm(ctx, uid) {
  const data = store.get(GRANTS) || {};
  const cur = uid ? (data.items || []).find((g) => g.userId === uid) : null;
  let users = [];
  if (!cur) {
    try { users = (await store.fetch('/api/admin/users'))?.items || []; } catch (e) { users = []; }
    const has = new Set((data.items || []).map((g) => g.userId));
    users = users.filter((u) => !u.isAdmin && !u.disabled && !has.has(u.id));
    if (!users.length) { toast(t('cv.adm.creators.noUser'), { type: 'warn' }); return; }
  }
  const d = cur || { ...(data.defaults || GRANT_DEFAULTS) };
  const v = await form({
    title: cur ? t('cv.adm.creators.editOf', { name: cur.displayName }) : t('cv.adm.creators.formTitle'),
    intro: `<p class="small">${th('cv.adm.quota.blank')}</p>`,
    fields: [
      ...(cur ? [] : [{ id: 'userId', label: t('cv.adm.creators.user'), type: 'select', value: users[0].id, options: users.map((u) => [u.id, `${u.displayName} (@${u.username})`]), full: true }]),
      { id: 'maxCampaigns', label: t('cv.adm.creators.max'), type: 'number', min: 1, max: QUOTA_LIMITS.maxCampaigns, value: d.maxCampaigns ?? 1, required: true },
      { id: 'storageMb', label: t('cv.adm.quota.storage'), type: 'number', min: 0, max: QUOTA_LIMITS.storageMb, value: d.storageMb ?? '' },
      { id: 'aiCalls', label: t('cv.adm.quota.ai'), type: 'number', min: 0, max: QUOTA_LIMITS.aiCalls, value: d.aiCalls ?? '' },
      { id: 'aiPeriod', label: t('cv.adm.quota.period'), type: 'seg', value: d.aiPeriod || 'month', options: AI_PERIODS.map((p) => [p, t('cv.adm.quota.' + p)]) },
    ],
    ok: t('ui.save'),
  });
  if (!v) return;
  const id = cur ? cur.userId : v.userId;
  try {
    await api.post(`${GRANTS}/${encodeURIComponent(id)}`, { confirm: true, maxCampaigns: Number(v.maxCampaigns) || 1, storageMb: numOrNull(v.storageMb), aiCalls: numOrNull(v.aiCalls), aiPeriod: v.aiPeriod }, { queue: false });
    const name = cur?.displayName || users.find((u) => u.id === id)?.displayName || '';
    toast(t('cv.adm.creators.done', { name }), { type: 'ok' });
    store.invalidate(GRANTS, { exact: true });
    store.invalidate(AUDIT);
  } catch (e) { toast(e.message, { type: 'error' }); }
}

registerGlobalActions({
  // ---- MJ
  'cv-archive': async (el) => {
    if (!(await confirm(t('cv.archive.q', { name: el.dataset.name || '' }), { danger: true, ok: t('cv.archive.btn').replace('…', '') }))) return;
    el.disabled = true;
    try { await api.post(`${lifeKey(el.dataset.cid)}/archive`, {}, { queue: false }); toast(t('cv.archive.done'), { type: 'ok' }); refreshCampaign(el.dataset.cid); } catch (e) { toast(e.message, { type: 'error' }); } finally { el.disabled = false; }
  },
  'cv-unarchive': async (el) => {
    el.disabled = true;
    try { await api.post(`${lifeKey(el.dataset.cid)}/unarchive`, {}, { queue: false }); toast(t('cv.unarchive.done'), { type: 'ok' }); refreshCampaign(el.dataset.cid); } catch (e) { toast(e.message, { type: 'error' }); } finally { el.disabled = false; }
  },
  'cv-clone': async (el) => {
    const v = await form({
      title: t('cv.clone.title'),
      intro: `<p class="small">${th('cv.clone.formHint')}</p>`,
      fields: [{ id: 'name', label: t('cv.clone.name'), value: t('cv.clone.defaultName', { name: el.dataset.name || '' }).slice(0, 120), required: true, maxlength: 120, autofocus: true, full: true }],
      ok: t('cv.clone.btn').replace('…', ''),
    });
    if (!v) return;
    el.disabled = true;
    try {
      const r = await api.post(`${lifeKey(el.dataset.cid)}/clone`, { name: v.name }, { queue: false });
      toast(t('cv.clone.done', { name: r.name, n: r.entries }), { type: 'ok', action: { label: t('cv.clone.open'), run: () => go(href({ cid: r.id, view: 'settings', id: 'campagne' })) } });
      refreshCampaign(el.dataset.cid);
    } catch (e) { toast(e.message, { type: 'error' }); } finally { el.disabled = false; }
  },
  'cv-transfer': (el, ctx) => transferFlow(ctx, el.dataset.cid),
  'cv-export': (el) => exportFlow(`${lifeKey(el.dataset.cid)}/export`),
  // ---- membre : accord pour l'export
  'cv-consent': async (el) => {
    const on = !!el.checked;
    try {
      await api.put(`${lifeKey(el.dataset.cid)}/consent`, { consent: on }, { queue: false });
      toast(t(on ? 'cv.consent.saved.on' : 'cv.consent.saved.off'), { type: 'ok' });
      store.invalidate(`${lifeKey(el.dataset.cid)}/consent`, { exact: true });
      store.invalidate(lifeKey(el.dataset.cid), { exact: true });
    } catch (e) { el.checked = !on; toast(e.message, { type: 'error' }); }
  },
  // ---- écran des campagnes : créer la sienne
  'cv-create': async () => {
    const r = store.get(RIGHTS) || {};
    const v = await form({
      title: t('cv.create.title'),
      intro: `<p class="small">${th('cv.create.hint', { quota: quotaText(r.quota) })} ${th('cv.clone.left', { n: r.left ?? 0 })}</p>`,
      fields: [
        { id: 'name', label: t('outils.camp.name'), required: true, maxlength: 120, autofocus: true, full: true },
        { id: 'lang', label: t('outils.camp.lang'), type: 'seg', value: lang(), options: [['fr', t('lang.fr')], ['en', t('lang.en')]] },
      ],
      ok: t('cv.create.btn'),
    });
    if (!v) return;
    try {
      const c = await api.post('/api/campaigns', { name: v.name, settings: { lang: v.lang === 'en' ? 'en' : 'fr', tithe: 0.1 } }, { queue: false });
      toast(t('cv.create.done', { name: c.name }), { type: 'ok' });
      store.invalidate('/api/campaigns', { exact: true });
      store.invalidate(RIGHTS, { exact: true });
      go(href({ cid: c.id, view: 'settings', id: 'campagne' }));
    } catch (e) { toast(e.message, { type: 'error' }); }
  },
  // ---- administrateur : campagnes
  'cv-adm-quota': async (el) => {
    const c = (store.get(ADMIN_CAMPAIGNS)?.items || []).find((x) => x.id === el.dataset.cid);
    if (!c) return;
    const u = c.usage || {};
    const v = await form({
      title: t('cv.adm.quota.title', { name: c.name }),
      intro: `<p class="small">${th('cv.adm.quota.blank')}</p>`,
      fields: [
        { id: 'storageMb', label: t('cv.adm.quota.storage'), type: 'number', min: 0, max: QUOTA_LIMITS.storageMb, value: u.storage?.maxMb ?? '' },
        { id: 'aiCalls', label: t('cv.adm.quota.ai'), type: 'number', min: 0, max: QUOTA_LIMITS.aiCalls, value: u.ai?.max ?? '' },
        { id: 'aiPeriod', label: t('cv.adm.quota.period'), type: 'seg', value: u.ai?.period || 'month', options: AI_PERIODS.map((p) => [p, t('cv.adm.quota.' + p)]) },
        quotaCostField(u), // 2.8 (A9) : plafond mensuel en coût estimé
      ],
      validate: (x) => (Number.isNaN(quotaCostValue(x.aiCostCents)) ? t('cpt.ai.cap.badCost') : ''),
      ok: t('ui.save'),
    });
    if (!v) return;
    try {
      await api.post(`${ADMIN_CAMPAIGNS}/${encodeURIComponent(c.id)}/quota`, { confirm: true, storageMb: numOrNull(v.storageMb), aiCalls: numOrNull(v.aiCalls), aiPeriod: v.aiPeriod, aiCostCents: quotaCostValue(v.aiCostCents) }, { queue: false });
      toast(t('cv.adm.quota.done'), { type: 'ok' });
      refreshCampaign(c.id);
    } catch (e) { toast(e.message, { type: 'error' }); }
  },
  'cv-adm-archive': async (el) => {
    if (!(await confirm(t('cv.archive.q', { name: el.dataset.name || '' }), { danger: true, ok: t('cv.archive.btn').replace('…', '') }))) return;
    try { await api.post(`${ADMIN_CAMPAIGNS}/${encodeURIComponent(el.dataset.cid)}/archive`, { confirm: true }, { queue: false }); toast(t('cv.archive.done'), { type: 'ok' }); refreshCampaign(el.dataset.cid); } catch (e) { toast(e.message, { type: 'error' }); }
  },
  'cv-adm-unarchive': async (el) => {
    try { await api.post(`${ADMIN_CAMPAIGNS}/${encodeURIComponent(el.dataset.cid)}/unarchive`, { confirm: true }, { queue: false }); toast(t('cv.unarchive.done'), { type: 'ok' }); refreshCampaign(el.dataset.cid); } catch (e) { toast(e.message, { type: 'error' }); }
  },
  'cv-adm-transfer': (el, ctx) => transferFlow(ctx, el.dataset.cid, { admin: true }),
  'cv-adm-export': (el) => exportFlow(`${ADMIN_CAMPAIGNS}/${encodeURIComponent(el.dataset.cid)}/export`, { confirm: true }),
  // ---- administrateur : MJ autonomes
  'cv-adm-grant': (el, ctx) => grantForm(ctx, el.dataset.uid || null),
  'cv-adm-revoke': async (el) => {
    const name = el.dataset.name || '';
    if (!(await confirm(t('cv.adm.creators.revokeQ', { name }), { danger: true, ok: t('cv.adm.creators.revoke') }))) return;
    try {
      await api.post(`${GRANTS}/${encodeURIComponent(el.dataset.uid)}/remove`, { confirm: true }, { queue: false });
      toast(t('cv.adm.creators.revoked', { name }), { type: 'ok' });
      store.invalidate(GRANTS, { exact: true });
      store.invalidate(AUDIT);
    } catch (e) { toast(e.message, { type: 'error' }); }
  },
  // ---- administrateur : import
  'cv-imp-file': async (el) => {
    const file = el.files?.[0];
    el.value = '';
    if (!file || imp.busy) return;
    Object.assign(imp, { busy: true, pct: 0, error: null, preview: null, result: null, fileName: file.name });
    app.render();
    try {
      const token = await sendArchive(file);
      imp.pct = 100; app.render();
      imp.preview = await api.post(`/api/admin/campaign-imports/${encodeURIComponent(token)}/preview`, { confirm: true }, { queue: false });
      imp.users = ((await store.fetch('/api/admin/users'))?.items || []).filter((u) => !u.disabled);
    } catch (e) {
      imp.error = e.message;
      if (imp.token) api.post(`/api/admin/campaign-imports/${encodeURIComponent(imp.token)}/cancel`, {}, { queue: false }).catch(() => {});
      imp.token = null;
    } finally { imp.busy = false; app.render(); }
  },
  'cv-imp-go': async (el) => {
    if (!imp.token || imp.busy) return;
    const people = {};
    for (const s of document.querySelectorAll('select.cv-ip')) people[s.dataset.ref] = s.value;
    const name = document.getElementById('cv-imp-name')?.value || '';
    imp.busy = true; app.render();
    try {
      imp.result = await api.post(`/api/admin/campaign-imports/${encodeURIComponent(imp.token)}/apply`, { confirm: true, people, name }, { queue: false });
      imp.preview = null; imp.token = null;
      store.invalidate(ADMIN_CAMPAIGNS, { exact: true });
      store.invalidate('/api/admin/users', { exact: true });
      store.invalidate('/api/campaigns', { exact: true });
      store.invalidate(AUDIT);
    } catch (e) { toast(e.message, { type: 'error' }); } finally { imp.busy = false; app.render(); el.disabled = false; }
  },
  'cv-imp-cancel': () => {
    if (imp.token) api.post(`/api/admin/campaign-imports/${encodeURIComponent(imp.token)}/cancel`, {}, { queue: false }).catch(() => {});
    Object.assign(imp, { token: null, preview: null, error: null, result: null, pct: 0 });
    app.render();
  },
  'cv-imp-reset': () => { Object.assign(imp, { token: null, preview: null, error: null, result: null, pct: 0 }); app.render(); },
});

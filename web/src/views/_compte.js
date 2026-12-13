/* Compte et administration (2.8, lot 7, A9 + A10 + A12) — interface (fichier « _ » : pas une vue).
   - Réglages → Confidentialité et partage : « Tes données » (ce qui est gardé, qui le voit, combien de temps, ce que
     devient chaque partie à la suppression ; export par campagne) et « Supprimer mon compte » ;
   - Réglages → IA dans l'appli : ta consommation (toutes clés) ; pour le MJ, celle de la campagne sur les clés partagées,
     par membre et par mois, avec son plafond mensuel ;
   - Réglages → Administration : tableau de bord (lecture seule), IA du serveur et table des prix, suppression du compte
     d'un autre, compléments de « Campagnes du serveur » (dernière soirée, activité, en sommeil, IA du mois).
   Le serveur décide de tout (services/aiusage.js, account.js, dashboard.js) : cette interface ne fait que le refléter. */
import { registerGlobalActions } from '../core/actions.js';
import { accountExportLink } from './_admin-donnees.js'; // 3.2 (AD8)
import { t, th, fmtDate, getLang as lang } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc } from '../core/util.js';
import { fieldHtml, toast, confirm, form, announce } from '../core/dom.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { app, signOut } from '../core/app.js';
import { skel, loadError } from './_outils.js';
import { getPasskey, passkeyReady, METHODS } from './_double-auth-connexion.js';
import { DATA_CATEGORIES, confirmMatches } from '../../../shared/compte.js';
import { usdText, centsText, parseUsd, tokensText, CAP_LIMITS, PRICE_MAX } from '../../../shared/aicost.js';
import { sizeText } from '../../../shared/campagnes.js';
import { LOCALE, monthLabel, countText, keepText } from './_compte-logic.js';
import { centsField } from './_compte-campagnes.js';

export const DATA = '/api/me/data';
export const AI_MINE = '/api/me/ai-usage?months=6';
export const DASH = '/api/admin/dashboard';
export const AI_SERVER = '/api/admin/ai-usage?months=6';
export const PRICES = '/api/admin/ai-prices';
const campUsage = (cid) => `/api/campaigns/${cid}/ai-usage?months=6`;
const delInfo = (uid) => `/api/admin/users/${uid}/deletion`;
const sub = (title, body, key) => `<div class="sec" data-key="${key}"><h3>${title}</h3>${body}</div>`;
/** Deux-points selon la langue (« Ta clé : » / « Your key: »). */
const colon = () => (lang() === 'en' ? ': ' : ' : ');
const usd = (x) => usdText(x, lang());
const cents = (x) => centsText(x, lang());
const numOrNull = (v) => (String(v ?? '').trim() === '' ? null : Number(v));

// ------------------------------------------------------------ Tes données

const FATE_CLS = { erased: 'bad', kept: 'ok', mixed: 'warn' };

/** Réglages → Confidentialité et partage → Tes données. */
export function tesDonnees(ctx) {
  const q = ctx.use(DATA);
  let body;
  if (q.loading) body = skel(4);
  else if (q.error) body = loadError(q.error, DATA);
  else {
    const d = q.data || {};
    const cats = DATA_CATEGORIES.map((c) => `<li class="cpt-cat" data-key="cat-${c.id}" data-fate="${c.fate}">
        <span class="cpt-ic" aria-hidden="true">${icon(c.icon)}</span>
        <span class="grow"><span class="t">${th('cpt.cat.' + c.id)}</span> <span class="s cpt-n">${esc(countText(c.id, d))}</span>
        <span class="s cpt-line">${th('cpt.data.who', { who: t(`cpt.cat.${c.id}.who`) })}</span>
        <span class="s cpt-line">${th('cpt.data.keep', { keep: keepText(c.id, d) })}</span>
        <span class="pill ${FATE_CLS[c.fate]} cpt-fate">${th('cpt.fate.' + c.fate)}</span></span></li>`).join('');
    const camps = d.campaigns || [];
    const link = (c, format, ic, label) => `<a class="btn sm" href="${esc(`/api/campaigns/${encodeURIComponent(c.id)}/export?format=${format}&scope=mine`)}" download data-key="ex-${esc(c.id)}-${format}" aria-label="${esc(t('cpt.data.exportOf', { what: t(label), name: c.name }))}">${icon(ic)}<span>${th(label)}</span></a>`;
    const exp = camps.length ? `<ul class="list cpt-exports">${camps.map((c) => `<li data-key="exc-${esc(c.id)}"><span class="grow t">${esc(c.name)}${c.archived ? ` <span class="pill">${icon('lock')}${th('cv.list.archivedPill')}</span>` : ''}</span>
        <span class="cpt-ex">${link(c, 'json', 'download', 'cpt.data.json')}${link(c, 'md', 'download', 'cpt.data.md')}</span></li>`).join('')}</ul>` : `<p class="muted">${th('cpt.data.exportNone')}</p>`;
    body = `<p class="small muted" data-key="cpt-since">${th('cpt.data.since', { date: fmtDate(d.account?.createdAt, 'medium') })}</p>
      <ul class="list cpt-cats">${cats}</ul>
      <p class="hint" data-key="cpt-backups">${th('cpt.data.backups', { n: d.retention?.backups ?? 5 })}</p>
      <h4 class="ou-h4">${icon('download')} ${th('adr.pv.mineTitle')}</h4>${accountExportLink()}
      <h4 class="ou-h4">${icon('download')} ${th('cpt.data.export')}</h4><p class="hint">${th('cpt.data.exportHint')}</p>${exp}`;
  }
  return sub(th('cpt.data.title'), `<p class="hint">${th('cpt.data.hint')}</p>${body}`, 'c-data');
}

/** Ce qui empêche la suppression (soi : liens vers les réglages de la campagne ; administrateur : texte seul). */
function blockersHtml(ctx, blockers, { admin = false } = {}) {
  const items = blockers.map((b) => {
    if (b.kind === 'last_admin') return `<li data-key="blk-admin">${th(admin ? 'cpt.adm.lastAdmin' : 'cpt.del.lastAdmin')}</li>`;
    const go = admin ? '' : ` <a class="btn sm" href="${esc(`#/c/${encodeURIComponent(b.campaignId)}/settings/campagne`)}">${icon('castle')}<span>${th('cpt.del.onlyGmLink', { name: b.name })}</span></a>`;
    return `<li data-key="blk-${esc(b.campaignId)}">${th(admin ? 'cpt.adm.onlyGm' : 'cpt.del.onlyGm', { name: b.name })}${go}</li>`;
  }).join('');
  return `<div class="banner warn cpt-blocked" role="status" data-key="cpt-blocked">${icon('lock')}<div class="grow"><b>${th('cpt.del.blocked')}</b><ul class="ou-ul">${items}</ul></div></div>`;
}
/** Champs d'identité redemandée : mot de passe, code (si appli ou codes de secours), clé d'accès (si possible ici). */
function reauthFields(ctx, mfa, { prefix, admin = false, username }) {
  const methods = ctx.use(METHODS, { ttl: 300000 }).data;
  const pk = !!(mfa?.passkeys && passkeyReady(methods?.rpId));
  const code = mfa?.enabled && (mfa.totp || mfa.backup);
  return `${fieldHtml({ id: `${prefix}Pw`, label: t(admin ? 'cpt.adm.password' : 'cpt.del.password'), type: 'password', autocomplete: 'current-password', required: true, maxlength: 200, keep: false })}
    ${code ? fieldHtml({ id: `${prefix}Code`, label: t(admin ? 'cpt.adm.code' : 'cpt.del.code'), autocomplete: 'one-time-code', maxlength: 20, keep: false, hint: pk ? t('cpt.del.codeHint') : '' }) : ''}
    ${fieldHtml({ id: `${prefix}Confirm`, label: t(admin ? 'cpt.adm.confirm' : 'cpt.del.confirm', { username }), autocomplete: 'off', maxlength: 100, required: true, keep: false })}
    ${pk ? `<div class="row full"><button type="button" class="btn" data-a="${prefix === 'cptDel' ? 'cpt-del-passkey' : 'cpt-adm-passkey'}">${icon('fingerprint')}<span>${th('cpt.del.passkey')}</span></button></div>` : ''}`;
}

/** Réglages → Confidentialité et partage → Supprimer mon compte. */
export function deleteBlock(ctx) {
  const d = ctx.use(DATA).data;
  if (!d?.deletion) return '';
  const del = d.deletion;
  let body;
  if (!del.allowed) body = blockersHtml(ctx, del.blockers);
  else if (!ctx.ui.cptDel) body = `<div class="row"><button type="button" class="btn ghost danger" data-a="cpt-del-open" data-on="1">${icon('trash')}<span>${th('cpt.del.open')}</span></button></div>`;
  else {
    body = `<form class="form cpt-del" data-form="cpt-delete" data-key="f-cpt-del" novalidate>
      ${reauthFields(ctx, del.mfa, { prefix: 'cptDel', username: del.username })}
      <div class="form-err full" role="alert" data-key="cpt-del-err">${esc(ctx.ui.cptDelError || '')}</div>
      <div class="row full"><button type="submit" class="btn danger"${ctx.ui.cptDelBusy ? ' disabled aria-busy="true"' : ''}>${icon('trash')}<span>${th('cpt.del.submit')}</span></button>
      <button type="button" class="btn ghost" data-a="cpt-del-open" data-on="0">${th('ui.cancel')}</button></div></form>`;
  }
  return sub(th('cpt.del.title'), `<p class="hint">${th('cpt.del.hint')}</p>${body}`, 'c-delete');
}

async function deleteMine(ctx, body) {
  ctx.set({ cptDelBusy: true, cptDelError: '' });
  try {
    await api.post('/api/me/delete', body, { queue: false });
  } catch (e) {
    ctx.ui.cptDelBusy = false;
    ctx.set({ cptDelError: e.message });
    const pw = document.getElementById('f-cptDelPw');
    if (pw) { pw.value = ''; pw.focus(); }
    return;
  }
  ctx.ui.cptDelBusy = false;
  ctx.ui.cptDel = false;
  toast(t('cpt.del.done'), { type: 'ok' });
  announce(t('cpt.del.done'));
  // le compte n'existe plus : les saisies en attente n'ont plus de destinataire (pas de question à la déconnexion)
  if (ctx.me?.id) api.queue.clearFor(ctx.me.id);
  await signOut();
}
/** Lit et vérifie le formulaire de suppression ; null (erreur affichée) si quelque chose manque. */
function readDelete(ctx, f, { prefix, username, errKey }) {
  const v = Object.fromEntries(new FormData(f).entries());
  const err = (k, field) => { ctx.set({ [errKey]: t(k) }); document.getElementById(`f-${prefix}${field}`)?.focus(); return null; };
  const password = String(v[`${prefix}Pw`] || '');
  if (!password) return err('cpt.del.needPw', 'Pw');
  if (!confirmMatches(v[`${prefix}Confirm`], username)) return err('cpt.del.needConfirm', 'Confirm');
  return { password, code: String(v[`${prefix}Code`] || '').trim() || undefined, confirmText: String(v[`${prefix}Confirm`] || '') };
}

// ------------------------------------------------------------ administration : supprimer le compte d'un autre

/** Bouton de la fiche d'un compte (Réglages → Administration → Comptes). '' pour son propre compte. */
export function adminDeleteButton(ctx, u) {
  if (u.id === ctx.me?.id) return '';
  return `<button type="button" class="btn sm ghost danger" data-a="cpt-adm-open" data-uid="${esc(u.id)}">${icon('trash')}<span>${th('cpt.adm.btn')}</span></button>`;
}
/** Formulaire de suppression dans la fiche d'un compte (ouvert par le bouton ci-dessus). */
export function adminDeleteBlock(ctx, u) {
  if (ctx.ui.cptAdmDel !== u.id) return '';
  const name = u.displayName || u.username;
  const q = ctx.use(delInfo(u.id));
  let body;
  if (q.loading) body = skel(2);
  else if (q.error) body = loadError(q.error, delInfo(u.id));
  else if (!q.data.allowed) body = `${blockersHtml(ctx, q.data.blockers, { admin: true })}<div class="row"><button type="button" class="btn ghost" data-a="cpt-adm-open" data-uid="">${th('ui.cancel')}</button></div>`;
  else {
    body = `<form class="form cpt-del" data-form="cpt-adm-delete" data-uid="${esc(u.id)}" data-name="${esc(name)}" data-username="${esc(u.username)}" data-key="f-cpt-adm-${esc(u.id)}" novalidate>
      ${reauthFields(ctx, q.data.adminMfa, { prefix: 'cptAdm', admin: true, username: u.username })}
      <div class="form-err full" role="alert">${esc(ctx.ui.cptAdmError || '')}</div>
      <div class="row full"><button type="submit" class="btn danger"${ctx.ui.cptAdmBusy ? ' disabled aria-busy="true"' : ''}>${icon('trash')}<span>${th('cpt.adm.submit')}</span></button>
      <button type="button" class="btn ghost" data-a="cpt-adm-open" data-uid="">${th('ui.cancel')}</button></div></form>`;
  }
  return `<div class="card inner cpt-adm-del" data-key="cpt-adm-del-${esc(u.id)}"><h4 class="ou-h4">${icon('trash')} ${th('cpt.adm.title', { name })}</h4><p class="hint">${th('cpt.adm.hint')}</p>${body}</div>`;
}
async function deleteOther(ctx, uid, name, body) {
  ctx.set({ cptAdmBusy: true, cptAdmError: '' });
  try {
    await api.post(`/api/admin/users/${encodeURIComponent(uid)}/delete`, { ...body, confirm: true }, { queue: false });
  } catch (e) {
    ctx.ui.cptAdmBusy = false;
    ctx.set({ cptAdmError: e.message });
    const pw = document.getElementById('f-cptAdmPw');
    if (pw) { pw.value = ''; pw.focus(); }
    return;
  }
  ctx.ui.cptAdmBusy = false;
  ctx.ui.cptAdmDel = null;
  for (const k of ['/api/admin/users', '/api/admin/audit', '/api/admin/campaigns', DASH, '/api/admin/mfa']) store.invalidate(k);
  toast(t('cpt.adm.done', { name }), { type: 'ok' });
  announce(t('cpt.adm.done', { name }));
  app.render();
}

// ------------------------------------------------------------ IA : consommation

/** Lignes d'un mois : requêtes, coût estimé, et le détail sous la ligne. */
function monthRow(m, extra = '') {
  return `<li data-key="m-${esc(m.month)}"><span class="grow"><span class="t">${esc(monthLabel(m.month, 'long'))}</span>${extra ? `<br><span class="s">${extra}</span>` : ''}</span>
    <span class="cpt-num"><b>${esc(t('cpt.n.calls', { n: m.calls || 0 }))}</b><span class="s" title="${esc(t('cpt.ai.tokens'))}${colon()}${esc(tokensText(m.input, lang()))} / ${esc(tokensText(m.output, lang()))}">${esc(usd(m.usd))}</span></span></li>`;
}
const estimateNote = (d) => `<p class="hint small" data-key="cpt-estimate">${th('cpt.ai.estimate', { date: monthLabel(d.asOf, 'long') })}</p>`;

/** Réglages → IA dans l'appli → Ta consommation (toutes campagnes, toutes clés). */
export function aiMine(ctx) {
  const q = ctx.use(AI_MINE, { ttl: 60000 });
  let body;
  if (q.loading) body = skel(2);
  else if (q.error) body = loadError(q.error, AI_MINE);
  else {
    const d = q.data || {};
    const rows = (d.months || []).filter((m) => m.calls);
    body = rows.length ? `<ul class="list cpt-months">${rows.map((m) => monthRow(m, `${esc(t('cpt.ai.own'))}${colon()}${esc(t('cpt.n.calls', { n: m.own.calls }))}, ${esc(usd(m.own.usd))} · ${esc(t('cpt.ai.shared'))}${colon()}${esc(t('cpt.n.calls', { n: m.shared.calls }))}, ${esc(usd(m.shared.usd))}`)).join('')}</ul>
      ${(d.campaigns || []).length > 1 ? `<h4 class="ou-h4">${th('cpt.ai.byCampaign')}</h4><ul class="list cpt-months">${d.campaigns.map((c) => `<li data-key="mc-${esc(c.id)}"><span class="grow t">${esc(c.name)}</span><span class="cpt-num"><b>${esc(t('cpt.n.calls', { n: c.calls }))}</b><span class="s">${esc(usd(c.usd))}</span></span></li>`).join('')}</ul>` : ''}
      ${estimateNote(d)}`
      : `<p class="muted" data-key="cpt-ai-none">${th('cpt.ai.none')}</p>`;
  }
  return sub(th('cpt.ai.mine.title'), `<p class="hint">${th('cpt.ai.mine.hint')}</p>${body}`, 'ia-mine');
}

/** Réglages → IA dans l'appli → Consommation de la campagne (MJ) : clés partagées, par membre et par mois ; plafond. */
export function aiCampaign(ctx) {
  if (!ctx.cid || ctx.role !== 'gm') return '';
  const key = campUsage(ctx.cid);
  const q = ctx.use(key, { ttl: 60000 });
  let body;
  if (q.loading) body = skel(3);
  else if (q.error) body = loadError(q.error, key);
  else {
    const d = q.data || {};
    const cur = d.current || {};
    const caps = d.caps || {};
    const capLines = [
      caps.gmCalls != null ? t('cpt.ai.cap.used', { used: t('cpt.n.calls', { n: cur.calls || 0 }), max: caps.gmCalls }) : '',
      caps.costCap != null ? t('cpt.ai.cap.used', { used: cents(cur.cents || 0), max: cents(caps.costCap) }) : '',
      caps.adminCents != null ? t('cpt.ai.cap.admin', { cost: cents(caps.adminCents) }) : '',
      caps.quotaCalls != null ? t(caps.quotaPeriod === 'day' ? 'cpt.ai.cap.quota.day' : 'cpt.ai.cap.quota.month', { n: caps.quotaCalls }) : '',
    ].filter(Boolean);
    const members = (d.members || []).length ? `<h4 class="ou-h4">${th('cpt.ai.member')}</h4><ul class="list cpt-months">${d.members.map((m, i) => {
      const now = m.months?.[d.month];
      return `<li data-key="mm-${esc(m.userId || 'x' + i)}"><span class="grow"><span class="t">${esc(m.name)}</span><br><span class="s">${esc(t('cpt.ai.thisMonth'))}${colon()}${esc(t('cpt.n.calls', { n: now?.calls || 0 }))}, ${esc(usd(now?.usd || 0))}</span></span>
        <span class="cpt-num"><b>${esc(t('cpt.n.calls', { n: m.total.calls }))}</b><span class="s">${esc(usd(m.total.usd))}</span></span></li>`;
    }).join('')}</ul>` : '';
    const months = (d.months || []).filter((m) => m.calls);
    const archived = !!ctx.campaign?.archivedAt;
    const capForm = archived ? '' : `<h4 class="ou-h4">${th('cpt.ai.cap.title')}</h4><p class="hint">${th('cpt.ai.cap.hint')}</p>
      <form class="form cpt-cap" data-form="cpt-cap" data-key="f-cpt-cap" novalidate>
        ${fieldHtml({ id: 'cptCapCalls', label: t('cpt.ai.cap.calls'), type: 'number', min: 0, max: CAP_LIMITS.calls, value: caps.gmCalls ?? '' })}
        ${fieldHtml({ id: 'cptCapCost', label: t('cpt.ai.cap.cost'), value: centsField(caps.gmCents), maxlength: 12, placeholder: lang() === 'en' ? '5.00' : '5,00' })}
        <div class="form-err full" role="alert">${esc(ctx.ui.cptCapError || '')}</div>
        <div class="row full"><button type="submit" class="btn primary">${icon('check')}<span>${th('cpt.ai.cap.save')}</span></button></div></form>`;
    body = `<p data-key="cpt-cur"><b>${esc(t('cpt.ai.camp.month', { calls: t('cpt.n.calls', { n: cur.calls || 0 }), cost: usd(cur.usd || 0) }))}</b></p>
      ${capLines.length ? `<ul class="ou-ul small" data-key="cpt-caps">${capLines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
      <p class="small muted" data-key="cpt-paid">${th('cpt.ai.paid.' + (d.paidBy || 'none'))}</p>
      ${members}
      ${months.length ? `<h4 class="ou-h4">${th('cpt.ai.month')}</h4><ul class="list cpt-months">${months.map((m) => monthRow(m)).join('')}</ul>` : ''}
      ${estimateNote(d)}${capForm}`;
  }
  return sub(th('cpt.ai.camp.title'), `<p class="hint">${th('cpt.ai.camp.hint')}</p>${body}`, 'ia-camp');
}

// ------------------------------------------------------------ administration : IA du serveur, table des prix

/** Réglages → Administration → IA du serveur : par mois, par campagne, et la table des prix. */
export function adminAiPanel(ctx) {
  const q = ctx.use(AI_SERVER, { ttl: 30000 });
  let usage;
  if (q.loading) usage = skel(2);
  else if (q.error) usage = loadError(q.error, AI_SERVER);
  else {
    const d = q.data || {};
    const months = (d.months || []).filter((m) => m.calls);
    usage = months.length ? `<ul class="list cpt-months">${months.map((m) => monthRow(m, `${esc(t('cpt.ai.campaign'))}${colon()}${esc(usd(m.campaign.usd))} · ${esc(t('cpt.ai.server'))}${colon()}${esc(usd(m.server.usd))}`)).join('')}</ul>
      <h4 class="ou-h4">${th('cpt.ai.byCampaign')}</h4><ul class="list cpt-months">${(d.campaigns || []).map((c) => `<li data-key="ac-${esc(c.id)}"><span class="grow"><span class="t">${esc(c.name)}</span>${c.archived ? ` <span class="pill">${th('cv.list.archivedPill')}</span>` : ''}<br>
        <span class="s">${esc(t('cpt.ai.thisMonth'))}${colon()}${esc(t('cpt.n.calls', { n: c.current.calls }))}, ${esc(usd(c.current.usd))}${costCap(c.caps) != null ? ` · ${esc(t('cpt.camp.aiCap', { cost: cents(costCap(c.caps)) }))}` : ''}</span></span>
        <span class="cpt-num"><b>${esc(t('cpt.n.calls', { n: c.total.calls }))}</b><span class="s">${esc(usd(c.total.usd))}</span></span></li>`).join('')}</ul>${estimateNote(d)}`
      : `<p class="muted">${th('cpt.ai.none')}</p>`;
  }
  return `<p class="hint">${th('cpt.adm.ai.hint')}</p>${usage}<h4 class="ou-h4">${icon('gear')} ${th('cpt.adm.prices.title')}</h4>${pricesPanel(ctx)}`;
}
const costCap = (caps = {}) => { const l = [caps.adminCents, caps.gmCents].filter((x) => x != null); return l.length ? Math.min(...l) : null; };

function priceRow(p) {
  const tags = [p.configured ? t('cpt.adm.prices.configured') : '', p.seen ? t('cpt.adm.prices.seen') : '', p.custom ? t('cpt.adm.prices.custom') : '', p.known ? '' : t('cpt.adm.prices.unknown')].filter(Boolean);
  return `<li data-key="pr-${esc(p.model)}"><span class="grow"><code class="cpt-model">${esc(p.model)}</code><br>
      <span class="s"><b>${esc(usd(p.input))} / ${esc(usd(p.output))}</b>${p.custom ? ` · ${esc(t('cpt.adm.prices.default', { input: usd(p.defaultInput), output: usd(p.defaultOutput) }))}` : ''}</span>
      ${tags.length ? `<br><span class="s">${tags.map((x) => `<span class="pill line">${esc(x)}</span>`).join(' ')}</span>` : ''}</span>
    <span class="cpt-acts"><button type="button" class="btn sm" data-a="cpt-price" data-model="${esc(p.model)}" aria-label="${esc(t('cpt.adm.prices.editOf', { model: p.model }))}">${icon('edit')}<span>${th('cpt.adm.prices.edit')}</span></button>
    ${p.custom ? `<button type="button" class="btn sm ghost" data-a="cpt-price-reset" data-model="${esc(p.model)}" aria-label="${esc(t('cpt.adm.prices.resetOf', { model: p.model }))}">${icon('refresh')}<span>${th('cpt.adm.prices.reset')}</span></button>` : ''}</span></li>`;
}
function pricesPanel(ctx) {
  const q = ctx.use(PRICES, { ttl: 60000 });
  if (q.loading) return skel(2);
  if (q.error) return loadError(q.error, PRICES);
  const d = q.data || {};
  const items = d.items || [];
  const main = items.filter((p) => p.configured || p.seen || p.custom);
  const rest = items.filter((p) => !(p.configured || p.seen || p.custom));
  return `<p class="hint">${th('cpt.adm.prices.hint', { date: monthLabel(d.asOf, 'long') })}</p>
    <ul class="list cpt-prices">${main.map(priceRow).join('')}</ul>
    ${rest.length ? `<details class="ou-details" data-key="cpt-prices-more"><summary>${th('cpt.adm.prices.more', { n: rest.length })}</summary><ul class="list cpt-prices">${rest.map(priceRow).join('')}</ul></details>` : ''}`;
}

// ------------------------------------------------------------ administration : tableau de bord

const tile = (label, value, foot = '', key = '') => `<div class="cpt-tile" data-key="${esc(key)}"><span class="cpt-tile-v">${esc(value)}</span><span class="cpt-tile-l">${esc(label)}</span>${foot ? `<span class="cpt-tile-f">${esc(foot)}</span>` : ''}</div>`;
/** Barres d'une série mensuelle (une seule série : pas de légende, le titre la nomme ; tableau à côté). */
function bars(series, { title, fmt, key }) {
  const list = series || [];
  const peak = list.reduce((a, x) => (x.n > (a?.n ?? 0) ? x : a), null);
  const cur = list.at(-1)?.month;
  const tip = (x) => t('cpt.dash.tip', { month: monthLabel(x.month, 'long'), value: fmt(x.n) });
  return `<figure class="cpt-chart" data-key="${esc(key)}"><figcaption>${esc(title)}</figcaption>
    <ol class="cpt-bars" aria-hidden="true">${list.map((x) => `<li class="cpt-bar${x.month === cur ? ' cur' : ''}" data-tip="${esc(tip(x))}" title="${esc(tip(x))}"><span class="cpt-bar-track"><span class="cpt-bar-v" style="height:${x.n ? Math.max(3, x.pct) : 0}%"></span></span><span class="cpt-bar-m">${esc(monthLabel(x.month, 'narrow'))}</span></li>`).join('')}</ol>
    <p class="small muted cpt-peak">${peak ? esc(t('cpt.dash.peak', { value: fmt(peak.n), month: monthLabel(peak.month, 'long') })) : th('cpt.dash.empty')}</p>
    <details class="ou-details cpt-table" data-key="${esc(key)}-t"><summary>${th('cpt.dash.table')}</summary>
      <table><thead><tr><th scope="col">${th('cpt.ai.month')}</th><th scope="col">${th('cpt.dash.value')}</th></tr></thead>
      <tbody>${list.map((x) => `<tr><th scope="row">${esc(monthLabel(x.month, 'long'))}</th><td>${esc(fmt(x.n))}</td></tr>`).join('')}</tbody></table></details></figure>`;
}

/** Réglages → Administration → Tableau de bord (lecture seule). */
export function adminDashboard(ctx) {
  const q = ctx.use(DASH, { ttl: 60000 });
  if (q.loading) return skel(4);
  if (q.error) return loadError(q.error, DASH);
  const d = q.data || {};
  const a = d.accounts || {};
  const s = d.storage || {};
  const c = d.campaigns || {};
  const lg = lang();
  const n = (x) => new Intl.NumberFormat(LOCALE()).format(x || 0);
  const foot = [t('cpt.n.accounts', { n: a.total || 0 }), t('cpt.n.admins', { n: a.admins || 0 }), a.blocked ? t('cpt.n.blocked', { n: a.blocked }) : '', a.deleted ? t('cpt.n.deleted', { n: a.deleted }) : ''].filter(Boolean).join(' · ');
  return `<p class="hint">${th('cpt.dash.hint')}</p>
    <div class="row cpt-dash-h"><span class="small muted grow" data-key="cpt-dash-at">${th('cpt.dash.at', { time: fmtDate(d.at, 'time') })}</span>
      <button type="button" class="btn sm ghost" data-a="cpt-dash-refresh">${icon('refresh')}<span>${th('cpt.dash.refresh')}</span></button></div>
    <h4 class="ou-h4">${icon('users')} ${th('cpt.dash.accounts')}</h4>
    <div class="cpt-tiles" data-key="cpt-accounts">${tile(t('cpt.dash.active'), n(a.active), '', 'ta')}${tile(t('cpt.dash.quiet'), n(a.quiet), '', 'tq')}${tile(t('cpt.dash.dormant'), n(a.dormant), '', 'td')}${tile(t('cpt.dash.never'), n(a.never), '', 'tn')}</div>
    <p class="small muted" data-key="cpt-acc-foot">${esc(foot)}</p>
    <h4 class="ou-h4">${icon('castle')} ${th('cpt.dash.campaigns')}</h4>
    <div class="cpt-tiles three" data-key="cpt-camps">${tile(t('cpt.dash.cActive'), n(c.active), '', 'ca')}${tile(t('cpt.dash.cAsleep'), n(c.asleep), '', 'cs')}${tile(t('cpt.dash.cArchived'), n(c.archived), '', 'cr')}</div>
    <h4 class="ou-h4">${icon('database')} ${th('cpt.dash.storage')}</h4>
    <div class="cpt-tiles three" data-key="cpt-storage">${tile(t('cpt.dash.db'), sizeText((s.db || 0) + (s.wal || 0), lg), s.wal ? t('cpt.dash.wal', { size: sizeText(s.wal, lg) }) : '', 'sdb')}${tile(t('cpt.dash.uploads'), sizeText(s.uploads || 0, lg), t('cpt.n.files', { n: s.uploadsFiles || 0 }), 'sup')}${tile(t('cpt.dash.backups'), sizeText(s.backups || 0, lg), t('cpt.n.files', { n: s.backupsFiles || 0 }), 'sbk')}</div>
    <h4 class="ou-h4">${icon('sparkle')} ${th('cpt.dash.trends')}</h4>
    <div class="cpt-charts">${bars(d.trends?.sessions, { title: t('cpt.dash.sessions'), fmt: (x) => n(x), key: 'ch-sessions' })}${bars(d.trends?.aiCents, { title: t('cpt.dash.aiCost'), fmt: (x) => cents(x), key: 'ch-ai' })}</div>`;
}

// ------------------------------------------------------------ gestes

registerGlobalActions({
  'cpt-del-open': (el, ctx) => ctx.set({ cptDel: el.dataset.on === '1', cptDelError: '' }),
  'cpt-del-passkey': async (el, ctx) => {
    const d = store.get(DATA);
    const f = el.closest('form');
    if (!d || !f) return;
    const body = readDelete(ctx, f, { prefix: 'cptDel', username: d.account.username, errKey: 'cptDelError' });
    if (!body) return;
    if (!(await confirm(t('cpt.del.askQ'), { danger: true, ok: t('cpt.del.ok') }))) return;
    const opts = await api.post('/api/me/delete/passkey-options', {}, { queue: false });
    const credential = await getPasskey(opts);
    if (!credential) return;
    await deleteMine(ctx, { password: body.password, credential, confirmText: body.confirmText });
  },
  'cpt-adm-open': (el, ctx) => ctx.set({ cptAdmDel: el.dataset.uid || null, cptAdmError: '' }),
  'cpt-adm-passkey': async (el, ctx) => {
    const f = el.closest('form');
    if (!f) return;
    const body = readDelete(ctx, f, { prefix: 'cptAdm', username: f.dataset.username, errKey: 'cptAdmError' });
    if (!body) return;
    if (!(await confirm(t('cpt.adm.askQ', { name: f.dataset.name }), { danger: true, ok: t('cpt.adm.btn') }))) return;
    const opts = await api.post(`/api/admin/users/${encodeURIComponent(f.dataset.uid)}/delete/passkey-options`, {}, { queue: false });
    const credential = await getPasskey(opts);
    if (!credential) return;
    await deleteOther(ctx, f.dataset.uid, f.dataset.name, { password: body.password, credential, confirmText: body.confirmText });
  },
  'cpt-dash-refresh': () => { store.invalidate(DASH); app.render(); },
  'cpt-price': async (el) => {
    const p = (store.get(PRICES)?.items || []).find((x) => x.model === el.dataset.model);
    if (!p) return;
    const num = (s) => Number(String(s ?? '').trim().replace(',', '.'));
    const okNum = (s) => String(s ?? '').trim() !== '' && Number.isFinite(num(s)) && num(s) >= 0 && num(s) <= PRICE_MAX;
    const fmtIn = (x) => (lang() === 'en' ? String(x) : String(x).replace('.', ','));
    const v = await form({
      title: t('cpt.adm.prices.form', { model: p.model }),
      intro: `<p class="small">${th('cpt.adm.prices.formIntro')}</p>`,
      fields: [
        { id: 'input', label: t('cpt.adm.prices.inputLabel'), value: fmtIn(p.input), maxlength: 12, required: true },
        { id: 'output', label: t('cpt.adm.prices.outputLabel'), value: fmtIn(p.output), maxlength: 12, required: true },
      ],
      validate: (x) => (okNum(x.input) && okNum(x.output) ? '' : t('cpt.adm.prices.bad')),
      ok: t('ui.save'),
    });
    if (!v) return;
    const res = await api.put(`${PRICES}/${encodeURIComponent(p.model)}`, { input: num(v.input), output: num(v.output), confirm: true }, { queue: false });
    store.set(PRICES, res);
    for (const k of [AI_SERVER, DASH, '/api/admin/audit', '/api/admin/campaigns']) store.invalidate(k);
    toast(t('cpt.adm.prices.saved'), { type: 'ok' });
    app.render();
  },
  'cpt-price-reset': async (el) => {
    const model = el.dataset.model;
    const res = await api.post(`${PRICES}/${encodeURIComponent(model)}/reset`, { confirm: true }, { queue: false });
    store.set(PRICES, res);
    for (const k of [AI_SERVER, DASH, '/api/admin/audit', '/api/admin/campaigns']) store.invalidate(k);
    toast(t('cpt.adm.prices.resetDone'), { type: 'ok' });
    app.render();
  },
});

/** Formulaires (branchés dans la vue des réglages). */
export const compteForms = {
  async 'cpt-delete'(f, ctx) {
    const d = store.get(DATA);
    if (!d) return;
    const body = readDelete(ctx, f, { prefix: 'cptDel', username: d.account.username, errKey: 'cptDelError' });
    if (!body) return;
    if (!(await confirm(t('cpt.del.askQ'), { danger: true, ok: t('cpt.del.ok') }))) return;
    await deleteMine(ctx, body);
  },
  async 'cpt-adm-delete'(f, ctx) {
    const body = readDelete(ctx, f, { prefix: 'cptAdm', username: f.dataset.username, errKey: 'cptAdmError' });
    if (!body) return;
    if (!(await confirm(t('cpt.adm.askQ', { name: f.dataset.name }), { danger: true, ok: t('cpt.adm.btn') }))) return;
    await deleteOther(ctx, f.dataset.uid, f.dataset.name, body);
  },
  async 'cpt-cap'(f, ctx, v) {
    const callsRaw = String(v.cptCapCalls ?? '').trim();
    const calls = numOrNull(callsRaw);
    if (calls != null && (!Number.isInteger(calls) || calls < 0 || calls > CAP_LIMITS.calls)) { ctx.set({ cptCapError: t('cpt.ai.cap.badCalls') }); return; }
    const costCents = parseUsd(v.cptCapCost);
    if (Number.isNaN(costCents) || (costCents != null && costCents > CAP_LIMITS.costCents)) { ctx.set({ cptCapError: t('cpt.ai.cap.badCost') }); return; }
    const res = await api.put(ctx.path('/ai-cap'), { calls, costCents }, { queue: false });
    store.set(campUsage(ctx.cid), res);
    ctx.ui.cptCapError = '';
    toast(t('cpt.ai.cap.saved'), { type: 'ok' });
    app.render();
  },
};

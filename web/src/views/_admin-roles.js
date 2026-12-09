/* 3.2 (lot 8, chantier administration-deleguee) : rôles délégués (AD4) et demandes d'accès des MJ (AD7), interface.
   - Réglages → Administration : chaque panneau n'apparaît que pour la portée qui le permet (adminCan) ; l'administrateur
     complet voit tout, et le panneau « Rôles délégués » (co-administrateurs, modérateurs de campagne) ;
   - panneau « Demandes d'accès » (portée campagnes) : accepter avec les quotas en un geste, refuser avec un mot ;
   - écran des campagnes : « Demander à héberger ma campagne » pour un compte qui n'a pas le droit de créer.
   Le serveur vérifie chaque droit (lib/roles-admin.js, services/demandes-acces.js) : l'interface ne fait que refléter. */
import { registerGlobalActions } from '../core/actions.js';
import { t, th, fmtDate } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc } from '../core/util.js';
import { toast, confirm, form } from '../core/dom.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { app } from '../core/app.js';
import { skel, loadError } from './_outils.js';
import { AI_PERIODS, GRANT_DEFAULTS, QUOTA_LIMITS } from '../../../shared/campagnes.js';

export const ROLES = '/api/admin/roles';
export const REQUESTS = '/api/admin/access-requests';
export const MY_REQUEST = '/api/me/access-request';
const AUDIT = '/api/admin/audit';
export const PORTEES = ['comptes', 'campagnes', 'sauvegardes', 'surveillance'];

/**
 * Le compte connecté voit-il cette partie de l'administration ? Administrateur complet : tout ; délégué : sa portée ;
 * 'moderation' : un modérateur de campagne (ou la portée campagnes) ; 'complet' : administrateur complet seulement.
 */
export function adminCan(ctx, portee) {
  const me = ctx.me;
  if (!me) return false;
  if (me.isAdmin) return true;
  const r = me.adminRoles;
  if (!r || portee === 'complet') return false;
  if (portee === 'moderation') return r.portees.includes('campagnes') || r.campagnes.length > 0;
  return r.portees.includes(portee);
}
/** Section Administration visible : administrateur complet ou n'importe quel rôle délégué. */
export const hasAdminSection = (ctx) => !!ctx.me?.isAdmin || !!(ctx.me?.adminRoles && (ctx.me.adminRoles.portees.length || ctx.me.adminRoles.campagnes.length));

/** Bandeau d'un délégué : ce qu'il peut faire ici (rien pour l'administrateur complet). */
export function delegueBanner(ctx) {
  const r = ctx.me?.adminRoles;
  if (ctx.me?.isAdmin || !r) return '';
  const parts = [...r.portees.map((p) => t('adr.p.' + p)), ...r.campagnes.map((c) => t('adr.modOf', { name: c.name }))];
  return `<p class="banner info small" data-key="adr-banner" role="status">${icon('key')}<span>${th('adr.banner', { list: parts.join(', ') })}</span></p>`;
}

// ------------------------------------------------------------ rôles délégués (administrateur complet)

const rolesText = (x) => [...x.portees.map((p) => t('adr.p.' + p)), ...x.campagnes.map((c) => t('adr.modOf', { name: c.name }))].join(' · ');

export function rolesPanel(ctx) {
  const q = ctx.use(ROLES, { ttl: 20000 });
  if (q.loading) return skel(2);
  if (q.error) return loadError(q.error, ROLES);
  const items = q.data?.items || [];
  const list = items.length ? `<ul class="list adr-roles">${items.map((x) => `<li data-key="r-${esc(x.userId)}"><span class="grow"><span class="t">${esc(x.displayName)}</span> <span class="s">@${esc(x.username)}</span>${x.disabled ? ` <span class="pill bad">${th('adm.u.blocked')}</span>` : ''}<br>
      <span class="s" data-key="r-what">${esc(rolesText(x))}</span></span>
      <span class="row"><button type="button" class="btn sm" data-a="adr-edit" data-uid="${esc(x.userId)}" aria-label="${th('adr.editOf', { name: x.displayName })}">${icon('edit')}<span>${th('adr.edit')}</span></button>
      <button type="button" class="btn sm ghost danger" data-a="adr-remove" data-uid="${esc(x.userId)}" data-name="${esc(x.displayName)}" aria-label="${th('adr.removeOf', { name: x.displayName })}">${icon('x')}<span>${th('adr.remove')}</span></button></span></li>`).join('')}</ul>`
    : `<p class="muted">${th('adr.none')}</p>`;
  return `<p class="hint">${th('adr.hint')}</p>${list}
    <div class="row"><button type="button" class="btn primary" data-a="adr-edit">${icon('plus')}<span>${th('adr.give')}</span></button></div>`;
}

async function rolesForm(uid) {
  const data = store.get(ROLES) || {};
  const cur = uid ? (data.items || []).find((x) => x.userId === uid) : null;
  let users = [];
  let camps = [];
  try { users = (await store.fetch('/api/admin/users'))?.items || []; } catch { users = []; }
  try { camps = (await store.fetch('/api/admin/campaigns'))?.items || []; } catch { camps = []; }
  if (!cur) {
    const has = new Set((data.items || []).map((x) => x.userId));
    users = users.filter((u) => !u.isAdmin && !u.disabled && !has.has(u.id) && u.id !== app.ctx()?.me?.id);
    if (!users.length) { toast(t('adr.noUser'), { type: 'warn' }); return; }
  }
  const mods = new Set((cur?.campagnes || []).map((c) => c.id));
  const v = await form({
    title: cur ? t('adr.editOf', { name: cur.displayName }) : t('adr.give'),
    intro: `<p class="small">${th('adr.formHint')}</p>`,
    fields: [
      ...(cur ? [] : [{ id: 'userId', label: t('adr.user'), type: 'select', value: users[0].id, options: users.map((u) => [u.id, `${u.displayName} (@${u.username})`]), full: true }]),
      ...PORTEES.map((p) => ({ id: `p_${p}`, label: t('adr.p.' + p), hint: t('adr.ph.' + p), type: 'checkbox', value: !!cur?.portees.includes(p), full: true })),
      ...camps.filter((c) => !c.archivedAt).map((c) => ({ id: `c_${c.id}`, label: t('adr.modOf', { name: c.name }), type: 'checkbox', value: mods.has(c.id), full: true })),
    ],
    ok: t('ui.save'),
  });
  if (!v) return;
  const id = cur ? cur.userId : v.userId;
  const portees = PORTEES.filter((p) => v[`p_${p}`]);
  const campagnes = camps.filter((c) => v[`c_${c.id}`]).map((c) => c.id);
  try {
    await api.post(`${ROLES}/${encodeURIComponent(id)}`, { confirm: true, portees, campagnes }, { queue: false });
    toast(t('adr.saved'), { type: 'ok' });
    store.invalidate(ROLES, { exact: true });
    store.invalidate(AUDIT);
  } catch (e) { toast(e.message, { type: 'error' }); }
}

// ------------------------------------------------------------ demandes d'accès (portée campagnes)

const quotaLine = (q) => (q ? t('adr.req.quotas', { max: q.maxCampaigns, storage: q.storageMb ?? '∞', ai: q.aiCalls ?? '∞' }) : '');

export function demandesPanel(ctx) {
  const q = ctx.use(REQUESTS, { ttl: 20000 });
  if (q.loading) return skel(2);
  if (q.error) return loadError(q.error, REQUESTS);
  const pending = q.data?.pending || [];
  const done = (q.data?.done || []).slice(0, 10);
  const one = (r) => `<li data-key="rq-${esc(r.id)}"><span class="grow"><span class="t">${esc(r.campaignName)}</span> <span class="s">${th('adr.req.by', { name: r.displayName, username: r.username })}</span><br>
      <span class="s">${r.players ? `${th('adr.req.players', { n: r.players })} · ` : ''}${esc(fmtDate(r.createdAt, 'medium'))}</span>${r.message ? `<br><span class="s adr-msg">${esc(r.message)}</span>` : ''}</span>
      <span class="row"><button type="button" class="btn sm primary" data-a="adr-accept" data-id="${esc(r.id)}" aria-label="${th('adr.req.acceptOf', { name: r.displayName })}">${icon('check')}<span>${th('adr.req.accept')}</span></button>
      <button type="button" class="btn sm ghost danger" data-a="adr-refuse" data-id="${esc(r.id)}" aria-label="${th('adr.req.refuseOf', { name: r.displayName })}">${icon('x')}<span>${th('adr.req.refuse')}</span></button></span></li>`;
  const old = (r) => `<li data-key="rqd-${esc(r.id)}"><span class="grow"><span class="t">${esc(r.campaignName)}</span> <span class="s">${th('adr.req.by', { name: r.displayName, username: r.username })}</span><br>
      <span class="s"><span class="pill${r.status === 'accepted' ? ' ok' : r.status === 'refused' ? ' bad' : ''}">${th('adr.req.st.' + r.status)}</span> ${r.decidedByName ? th('adr.req.decided', { name: r.decidedByName, date: fmtDate(r.decidedAt, 'medium') }) : ''} ${esc(quotaLine(r.quotas))}</span></span></li>`;
  return `<p class="hint">${th('adr.req.hint')}</p>
    ${pending.length ? `<ul class="list adr-reqs" data-key="adr-pending">${pending.map(one).join('')}</ul>` : `<p class="muted" data-key="adr-nopending">${th('adr.req.none')}</p>`}
    ${done.length ? `<details class="adr-done"><summary>${th('adr.req.history', { n: done.length })}</summary><ul class="list">${done.map(old).join('')}</ul></details>` : ''}`;
}

async function acceptForm(id) {
  const data = store.get(REQUESTS) || {};
  const r = (data.pending || []).find((x) => x.id === id);
  if (!r) return;
  const d = data.defaults || GRANT_DEFAULTS;
  const v = await form({
    title: t('adr.req.acceptOf', { name: r.displayName }),
    intro: `<p class="small">${th('adr.req.acceptHint', { campaign: r.campaignName })}</p>`,
    fields: [
      { id: 'maxCampaigns', label: t('cv.adm.creators.max'), type: 'number', min: 1, max: QUOTA_LIMITS.maxCampaigns, value: d.maxCampaigns ?? 1, required: true },
      { id: 'storageMb', label: t('cv.adm.quota.storage'), type: 'number', min: 0, max: QUOTA_LIMITS.storageMb, value: d.storageMb ?? '' },
      { id: 'aiCalls', label: t('cv.adm.quota.ai'), type: 'number', min: 0, max: QUOTA_LIMITS.aiCalls, value: d.aiCalls ?? '' },
      { id: 'aiPeriod', label: t('cv.adm.quota.period'), type: 'seg', value: d.aiPeriod || 'month', options: AI_PERIODS.map((p) => [p, t('cv.adm.quota.' + p)]) },
      { id: 'reply', label: t('adr.req.reply'), type: 'textarea', value: '', maxlength: 500, full: true },
    ],
    ok: t('adr.req.accept'),
  });
  if (!v) return;
  const num = (x) => (x === '' || x === null || x === undefined ? null : Number(x));
  try {
    await api.post(`${REQUESTS}/${encodeURIComponent(id)}/accept`, { confirm: true, maxCampaigns: Number(v.maxCampaigns) || 1, storageMb: num(v.storageMb), aiCalls: num(v.aiCalls), aiPeriod: v.aiPeriod, reply: v.reply || '' }, { queue: false });
    toast(t('adr.req.accepted', { name: r.displayName }), { type: 'ok' });
    store.invalidate(REQUESTS, { exact: true }); store.invalidate('/api/admin/campaign-rights', { exact: true }); store.invalidate(AUDIT);
  } catch (e) { toast(e.message, { type: 'error' }); }
}

async function refuseForm(id) {
  const r = (store.get(REQUESTS)?.pending || []).find((x) => x.id === id);
  if (!r) return;
  const v = await form({
    title: t('adr.req.refuseOf', { name: r.displayName }),
    fields: [{ id: 'reply', label: t('adr.req.replyWhy'), type: 'textarea', value: '', maxlength: 500, required: true, full: true }],
    ok: t('adr.req.refuse'),
  });
  if (!v || !String(v.reply || '').trim()) return;
  try {
    await api.post(`${REQUESTS}/${encodeURIComponent(id)}/refuse`, { confirm: true, reply: v.reply }, { queue: false });
    toast(t('adr.req.refused'), { type: 'ok' });
    store.invalidate(REQUESTS, { exact: true }); store.invalidate(AUDIT);
  } catch (e) { toast(e.message, { type: 'error' }); }
}

// ------------------------------------------------------------ modérateur de campagne

const MEMBER_ROLES = ['player', 'gm', 'guest'];
/** Campagnes modérées (liste filtrée par le serveur) : rôles et retrait des membres (actions adm-role, adm-remove). */
export function moderationPanel(ctx) {
  const q = ctx.use('/api/admin/campaigns', { ttl: 20000 });
  if (q.loading) return skel(2);
  if (q.error) return loadError(q.error, '/api/admin/campaigns');
  const items = q.data?.items || [];
  if (!items.length) return `<p class="muted">${th('cv.adm.camps.none')}</p>`;
  return `<p class="hint">${th('adr.mod.hint')}</p>${items.map((c) => `<div class="card inner" data-key="mod-${esc(c.id)}"><h4 class="ou-h4">${esc(c.name)}</h4>
    <ul class="list adm-camps">${(c.members || []).map((m) => `<li data-key="mm-${esc(m.id)}"><span class="grow"><span class="t">${esc(m.displayName)}</span> <span class="s">@${esc(m.username)}</span></span>
      <label class="sr" for="mod-r-${esc(c.id)}-${esc(m.id)}">${th('adm.u.campaigns')}</label>
      <select id="mod-r-${esc(c.id)}-${esc(m.id)}" data-a="adm-role" data-uid="${esc(m.id)}" data-cid="${esc(c.id)}" data-cur="${esc(m.role)}" data-name="${esc(m.displayName)}" data-camp="${esc(c.name)}">${MEMBER_ROLES.map((r) => `<option value="${r}"${m.role === r ? ' selected' : ''}>${th('role.' + r)}</option>`).join('')}</select>
      <button type="button" class="iconbtn sm" data-a="adm-remove" data-uid="${esc(m.id)}" data-cid="${esc(c.id)}" data-name="${esc(m.displayName)}" data-camp="${esc(c.name)}" aria-label="${th('adm.u.removeFrom', { name: m.displayName, campaign: c.name })}" title="${th('adm.u.removeFrom', { name: m.displayName, campaign: c.name })}">${icon('trash')}</button></li>`).join('')}</ul>
    <div class="row"><button type="button" class="btn sm" data-a="adr-mod-invite" data-cid="${esc(c.id)}" data-name="${esc(c.name)}">${icon('plus')}<span>${th('adr.mod.invite')}</span></button></div></div>`).join('')}
    ${modInvite ? `<div class="banner ok" data-key="adr-mod-inv" role="status">${icon('key')}<div class="grow"><b>${th('adr.mod.ready', { name: modInvite.name })}</b><div class="ou-copybox"><code class="grow">${esc(modInvite.url)}</code></div></div></div>` : ''}`;
}
let modInvite = null;

// ------------------------------------------------------------ demandeur (écran des campagnes)

/** « Demander à héberger ma campagne », ou l'état de la demande ; '' pour qui ne peut rien demander. */
export function accessRequestBlock(ctx, cls = 'btn primary') {
  if (!ctx.me || ctx.me.isAdmin) return '';
  const q = ctx.use(MY_REQUEST, { ttl: 60000 });
  const s = q.data;
  if (!s || s.granted) return '';
  const r = s.request;
  if (r?.status === 'pending') {
    return `<div class="banner info small adr-mine" data-key="adr-mine" role="status">${icon('clock')}<span class="grow">${th('adr.mine.pending', { name: r.campaignName })}</span>
      <button type="button" class="btn sm ghost" data-a="adr-cancel" data-id="${esc(r.id)}">${th('adr.mine.cancel')}</button></div>`;
  }
  const refused = r?.status === 'refused' ? `<p class="banner warn small" data-key="adr-refused" role="status">${icon('question')}<span>${th('adr.mine.refused', { name: r.campaignName })}${r.reply ? ` ${th('adr.mine.word', { text: r.reply })}` : ''}</span></p>` : '';
  if (!s.canAsk) return refused;
  return `${refused}<button type="button" class="${cls}" data-a="adr-ask">${icon('castle')}<span>${th('adr.mine.ask')}</span></button>`;
}

registerGlobalActions({
  'adr-edit': (el) => rolesForm(el.dataset.uid || null),
  'adr-remove': async (el) => {
    const name = el.dataset.name || '';
    if (!(await confirm(t('adr.removeQ', { name }), { danger: true, ok: t('adr.remove') }))) return;
    try {
      await api.post(`${ROLES}/${encodeURIComponent(el.dataset.uid)}`, { confirm: true, portees: [], campagnes: [] }, { queue: false });
      toast(t('adr.removed', { name }), { type: 'ok' });
      store.invalidate(ROLES, { exact: true }); store.invalidate(AUDIT);
    } catch (e) { toast(e.message, { type: 'error' }); }
  },
  'adr-mod-invite': async (el) => {
    const v = await form({
      title: t('adr.mod.inviteTo', { name: el.dataset.name || '' }),
      fields: [{ id: 'role', label: t('adr.mod.role'), type: 'seg', value: 'player', options: MEMBER_ROLES.map((r) => [r, t('role.' + r)]) }],
      ok: t('adr.mod.invite'),
    });
    if (!v) return;
    try {
      const res = await api.post('/api/admin/invites', { campaignId: el.dataset.cid, role: v.role || 'player' }, { queue: false });
      modInvite = { url: res.url, name: el.dataset.name || '' };
      store.invalidate('/api/admin/invites', { exact: true });
      app.render();
    } catch (e) { toast(e.message, { type: 'error' }); }
  },
  'adr-accept': (el) => acceptForm(el.dataset.id),
  'adr-refuse': (el) => refuseForm(el.dataset.id),
  'adr-ask': async () => {
    const v = await form({
      title: t('adr.mine.ask'),
      intro: `<p class="small">${th('adr.mine.hint')}</p>`,
      fields: [
        { id: 'campaignName', label: t('adr.mine.name'), required: true, maxlength: 120, full: true },
        { id: 'players', label: t('adr.mine.players'), type: 'number', min: 1, max: 50, value: '' },
        { id: 'message', label: t('adr.mine.message'), type: 'textarea', maxlength: 1000, full: true },
      ],
      ok: t('adr.mine.send'),
    });
    if (!v || !String(v.campaignName || '').trim()) return;
    try {
      await api.post(MY_REQUEST, { campaignName: v.campaignName, players: v.players === '' ? null : v.players, message: v.message || '' }, { queue: false });
      toast(t('adr.mine.sent'), { type: 'ok' });
      store.invalidate(MY_REQUEST, { exact: true });
    } catch (e) { toast(e.message, { type: 'error' }); }
  },
  'adr-cancel': async (el) => {
    if (!(await confirm(t('adr.mine.cancelQ'), { ok: t('adr.mine.cancel') }))) return;
    try {
      await api.post(`${MY_REQUEST}/${encodeURIComponent(el.dataset.id)}/cancel`, {}, { queue: false });
      store.invalidate(MY_REQUEST, { exact: true });
    } catch (e) { toast(e.message, { type: 'error' }); }
  },
});

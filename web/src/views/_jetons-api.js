/* Jetons d'API personnels (3.1, lot 7, BK6) : morceaux d'interface de Réglages (fichier « _ » : pas une vue).
   - Réglages → Jetons d'API (jetonsSection) : créer un jeton (nom, portées, campagne, durée, mot de passe), le voir UNE
     fois (copie, exemple d'appel), la liste de ses jetons (fin, dernière utilisation, appels), révoquer.
   - Réglages → Administration (adminJetonsPanel) : tous les jetons du serveur, en révoquer un, les couper tous.
   Le serveur décide de tout (services/apitokens.js) ; le jeton en clair ne vit qu'en mémoire, lié au compte affiché,
   jusqu'à « C'est noté » (ou 10 minutes) : jamais dans le stockage du navigateur ni dans la file hors ligne. */
import { registerGlobalActions } from '../core/actions.js';
import { fieldHtml } from '../core/dom.js';
import { t, th } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { icon, P } from '../core/icons.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { getMe } from '../core/prefs.js';
import { app } from '../core/app.js';
import { copyBtn, skel, loadError } from './_outils.js';
import { etatJeton, MAX_NOM, DUREE_DEFAUT } from '../../../shared/jetons-api.js';
import { PORTEES, DUREES, exempleCurl, baseV1, porteesChoisies, jetonsTries, comptesJetons, peutCreer, finProche } from './_jetons-api-logic.js';

// icône de Réglages → Jetons d'API (dessin original, 24×24, trait : deux chevrons et une barre)
Object.assign(P, { apiCode: 'M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 4.5l-3 15' });

export const MINE = '/api/me/api-tokens';
export const ADMIN = '/api/admin/api-tokens';

// ------------------------------------------------------------ jeton montré une fois (mémoire seule, lié au compte)
const TTL = 10 * 60_000;
let montre = null; // { owner, token, item, at }
const visible = () => (montre && montre.owner === getMe()?.id && Date.now() - montre.at < TTL ? montre : null);
const oublier = () => { montre = null; app.render(); };

const origine = () => (typeof location !== 'undefined' ? location.origin : '');
/** Clé de texte d'une portée (« entries:write » → apiv1.scope.entries_write). */
export const clePortee = (p) => `apiv1.scope.${String(p).replace(':', '_')}`;
const quand = (ctx, d) => (d ? ctx.fmtDate(d, 'medium') : '—');
const nomCampagne = (ctx, j, cle = 'apiv1.allCampaigns') => (j.campaignId ? (j.campaignName || j.campaignId) : t(cle));
const pillsPortees = (scopes) => (scopes || []).map((p) => `<span class="pill line" data-key="sc-${esc(p)}">${th(clePortee(p))}</span>`).join(' ');
const pillEtat = (j) => {
  const e = etatJeton(j);
  if (e === 'active') return `<span class="pill ok">${th('apiv1.state.active')}</span>`;
  if (e === 'expired') return `<span class="pill line">${th('apiv1.state.expired')}</span>`;
  return `<span class="pill bad">${th(j.revokedByAdmin ? 'apiv1.state.revokedAdmin' : 'apiv1.state.revoked')}</span>`;
};
const usage = (ctx, j) => (j.lastUsedAt ? th('apiv1.used', { when: ctx.fmtRel(j.lastUsedAt), n: j.uses || 0 }) : th('apiv1.never'));
const fin = (ctx, j) => (j.revokedAt ? th('apiv1.revokedOn', { date: quand(ctx, j.revokedAt) }) : j.expiresAt ? th(etatJeton(j) === 'expired' ? 'apiv1.expiredOn' : 'apiv1.until', { date: quand(ctx, j.expiresAt) }) : th('apiv1.noEnd'));

// ------------------------------------------------------------ jeton tout neuf
function nouveauHtml(ctx, m) {
  const ex = exempleCurl(origine(), m.token);
  return `<div class="banner ok api-new" role="status" data-key="api-new">${icon('key')}<div class="grow">
      <b>${th('apiv1.new.title', { name: m.item?.name || '' })}</b>
      <p class="hint">${th('apiv1.new.once')}</p>
      <div class="ou-copybox"><code class="grow api-token" data-key="api-token">${esc(m.token)}</code>${copyBtn(m.token, t('apiv1.new.copy'))}</div>
      <p class="hint small">${th('apiv1.new.try')}</p>
      <div class="ou-copybox"><code class="grow api-curl" data-key="api-curl">${esc(ex)}</code>${copyBtn(ex)}</div>
      <div class="row"><button type="button" class="btn primary" data-a="api-new-done">${icon('check')}<span>${th('apiv1.new.done')}</span></button></div></div></div>`;
}

// ------------------------------------------------------------ formulaire de création
/** Choix du formulaire gardés entre deux rendus (un rendu remet cases et listes à ce qu'il dessine). */
const brouillon = (ctx) => ctx.ui.apiDraft || { scopes: ['read'], campaign: '', days: String(DUREE_DEFAUT) };
/** Lit les choix du formulaire (cases, campagne, durée) dans ctx.ui.apiDraft. */
function lireBrouillon(form, ctx) {
  const fd = new FormData(form);
  ctx.ui.apiDraft = { scopes: porteesChoisies(fd.getAll('scope')), campaign: String(fd.get('apiCampaign') || ''), days: String(fd.get('apiDays') ?? DUREE_DEFAUT) };
  return ctx.ui.apiDraft;
}
const choix = (id, label, value, options, hint = '') => `<div class="field"><label for="f-${id}">${esc(label)}</label><select id="f-${id}" name="${id}" data-a="api-draft"${hint ? ` aria-describedby="f-${id}-h"` : ''}>${options.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(value) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>${hint ? `<div class="hint" id="f-${id}-h">${esc(hint)}</div>` : ''}</div>`;

function formulaire(ctx, d) {
  const camps = ctx.use('/api/campaigns').data?.items || [];
  const b = brouillon(ctx);
  const portee = (p) => `<label class="check" data-key="ps-${esc(p)}"><input type="checkbox" name="scope" value="${esc(p)}" data-a="api-draft"${b.scopes.includes(p) || p === 'read' ? ' checked' : ''}${p === 'read' ? ' disabled' : ''}><span>${th(clePortee(p))}<small>${th(`${clePortee(p)}.h`)}</small></span></label>`;
  const duree = (n) => [String(n), n ? t('apiv1.days', { n }) : t('apiv1.noEndOpt')];
  return `<form class="form" data-form="api-token-new" data-key="f-api-new" novalidate>
      ${fieldHtml({ id: 'apiName', label: t('apiv1.f.name'), required: true, maxlength: MAX_NOM, hint: t('apiv1.f.nameHint'), autocomplete: 'off', full: true })}
      <fieldset class="field full" data-key="api-scopes"><legend>${th('apiv1.f.scopes')}</legend>${PORTEES.map(portee).join('')}<p class="hint">${th('apiv1.f.scopesHint')}</p></fieldset>
      ${choix('apiCampaign', t('apiv1.f.campaign'), b.campaign, [['', t('apiv1.allCampaigns')], ...camps.map((c) => [c.id, c.name])], t('apiv1.f.campaignHint'))}
      ${choix('apiDays', t('apiv1.f.days'), b.days, DUREES.map(duree))}
      ${fieldHtml({ id: 'apiPassword', label: t('apiv1.f.password'), type: 'password', required: true, autocomplete: 'current-password', maxlength: 200, hint: t('apiv1.f.passwordHint'), full: true })}
      <div class="form-err full" role="alert">${esc(ctx.ui.apiErr || '')}</div>
      <div class="row full"><button type="submit" class="btn primary"${d.busy ? ' disabled aria-busy="true"' : ''}>${icon('plus')}<span>${th('apiv1.f.create')}</span></button></div>
    </form>`;
}

// ------------------------------------------------------------ liste des jetons du compte
function ligne(ctx, j) {
  const actif = etatJeton(j) === 'active';
  return `<li data-key="tok-${esc(j.id)}" class="api-tok${actif ? '' : ' off'}"><span class="grow">
      <span class="t">${icon('apiCode')} ${esc(j.name)}</span> ${pillEtat(j)} <code class="small">…${esc(j.hint)}</code>${finProche(j) ? ` <span class="pill warn">${th('apiv1.soon')}</span>` : ''}<br>
      <span class="s">${pillsPortees(j.scopes)}</span><br>
      <span class="s">${esc(nomCampagne(ctx, j))} · ${th('apiv1.created', { date: quand(ctx, j.createdAt) })} · ${fin(ctx, j)} · ${usage(ctx, j)}</span></span>
      ${actif ? `<button type="button" class="btn sm ghost danger" data-a="api-revoke" data-id="${esc(j.id)}" data-name="${esc(j.name)}">${icon('x')}<span>${th('apiv1.revoke')}<span class="sr"> ${esc(j.name)}</span></span></button>` : ''}</li>`;
}

/** Réglages → Jetons d'API. */
export function jetonsSection(ctx) {
  const lien = `${baseV1(origine())}/openapi.json?lang=${ctx.lang === 'en' ? 'en' : 'fr'}`;
  const intro = `<p>${th('apiv1.intro')}</p><p class="hint">${th('apiv1.rights')}</p>`;
  if (ctx.api.mock.enabled) return `${intro}<p class="hint">${th('apiv1.mock')}</p>`;
  const q = ctx.use(MINE);
  if (q.loading) return intro + skel(3);
  if (q.error) return intro + loadError(q.error, MINE);
  const d = q.data || {};
  const items = jetonsTries(d.items || []);
  const n = comptesJetons(items);
  const m = visible();
  const coupe = d.enabled === false ? `<p class="banner warn" role="status" data-key="api-off">${icon('lock')} ${th('apiv1.off')}</p>` : '';
  const creer = d.enabled === false ? '' : peutCreer(items, d.max) ? formulaire(ctx, { busy: !!ctx.ui.apiBusy }) : `<p class="hint" data-key="api-max">${th('apiv1.max', { n: d.max || 20 })}</p>`;
  const liste = items.length ? `<ul class="list api-toks" data-key="api-list">${items.map((j) => ligne(ctx, j)).join('')}</ul>` : `<p class="muted" data-key="api-none">${th('apiv1.none')}</p>`;
  return `${intro}${coupe}${m ? nouveauHtml(ctx, m) : ''}
    <div class="sec" data-key="api-create"><h3>${th('apiv1.create')}</h3>${creer}</div>
    <div class="sec" data-key="api-mine"><h3>${th('apiv1.mine')}</h3><p class="small muted" role="status" data-key="api-count">${th('apiv1.count', { n: n.active, max: d.max || 20 })}</p>${liste}</div>
    <div class="sec" data-key="api-doc"><h3>${th('apiv1.doc')}</h3><p class="hint">${th('apiv1.docHint', { url: `${baseV1(origine())}` })}</p>
      <p><a class="btn sm ghost" href="${esc(lien)}" target="_blank" rel="noopener">${icon('book')}<span>${th('apiv1.openapi')}</span></a></p></div>`;
}

// ------------------------------------------------------------ administration
/** Réglages → Administration → Jetons d'API. */
export function adminJetonsPanel(ctx) {
  const q = ctx.use(ADMIN, { ttl: 20000 });
  if (q.loading) return skel(2);
  if (q.error) return loadError(q.error, ADMIN);
  const { enabled = true, items = [] } = q.data || {};
  const n = comptesJetons(items);
  const row = (j) => {
    const nom = j.displayName || j.username || '?';
    const actif = etatJeton(j) === 'active';
    return `<li data-key="at-${esc(j.id)}"><span class="grow"><span class="t">${esc(j.name)}</span> ${pillEtat(j)} <code class="small">…${esc(j.hint)}</code><br>
        <span class="s">${esc(nom)} (@${esc(j.username || '')}) · ${esc(nomCampagne(ctx, j, 'apiv1.adm.allCampaigns'))} · ${usage(ctx, j)}</span><br><span class="s">${pillsPortees(j.scopes)}</span></span>
        ${actif ? `<button type="button" class="btn sm ghost danger" data-a="adm-api-revoke" data-id="${esc(j.id)}" data-name="${esc(j.name)}" data-owner="${esc(nom)}">${icon('x')}<span>${th('apiv1.revoke')}<span class="sr"> ${esc(j.name)} (${esc(nom)})</span></span></button>` : ''}</li>`;
  };
  return `<p class="hint">${th('apiv1.adm.hint')}</p>
    <label class="check" data-key="api-policy"><input type="checkbox" data-a="adm-api-policy"${enabled ? ' checked' : ''}><span>${th('apiv1.adm.enabled')}<small>${th('apiv1.adm.enabledHint')}</small></span></label>
    ${enabled ? '' : `<p class="banner warn" role="status" data-key="api-adm-off">${th('apiv1.adm.offNow')}</p>`}
    <p class="small muted" role="status" data-key="api-adm-count">${th('apiv1.adm.count', { n: n.active })}</p>
    ${items.length ? `<ul class="list api-adm" data-key="api-adm-list">${items.map(row).join('')}</ul>` : `<p class="muted">${th('apiv1.adm.none')}</p>`}`;
}

// ------------------------------------------------------------ envoi du formulaire (Réglages : forms de la vue)
export const jetonsForms = {
  async 'api-token-new'(form, ctx, v) {
    if (ctx.ui.apiBusy) return;
    const name = String(v.apiName || '').trim();
    if (!name) { ctx.set({ apiErr: t('ui.required', { label: t('apiv1.f.name') }) }); form.querySelector('#f-apiName')?.focus(); return; }
    if (!v.apiPassword) { ctx.set({ apiErr: t('ui.required', { label: t('apiv1.f.password') }) }); form.querySelector('#f-apiPassword')?.focus(); return; }
    const b = lireBrouillon(form, ctx);
    const body = { name, scopes: b.scopes, days: Number(b.days), password: v.apiPassword };
    if (b.campaign) body.campaignId = b.campaign;
    ctx.set({ apiBusy: true, apiErr: '' });
    try {
      // jamais mis en file hors ligne : la réponse porte le jeton en clair (une seule fois)
      const r = await api.post(MINE, body, { queue: false });
      montre = { owner: getMe()?.id, token: r.token, item: r.item, at: Date.now() };
      form.reset();
      ctx.ui.apiDraft = null;
      store.invalidate(MINE, { exact: true });
      ctx.set({ apiBusy: false, apiErr: '' });
      ctx.toast(t('apiv1.new.toast'), { type: 'ok' });
      setTimeout(() => document.querySelector('[data-key="api-new"]')?.scrollIntoView({ block: 'center', behavior: 'auto' }), 80);
    } catch (e) {
      ctx.set({ apiBusy: false, apiErr: e?.offline ? t('api.err.offline') : e?.message || t('api.err.error') });
      const pw = document.getElementById('f-apiPassword');
      if (pw && e?.code === 'bad_password') { pw.value = ''; pw.focus(); }
    }
  },
};

// ------------------------------------------------------------ actions (globales)
registerGlobalActions({
  'api-new-done': () => oublier(),
  'api-draft': (el, ctx) => { const f = el.closest('form'); if (f) lireBrouillon(f, ctx); },
  'api-revoke': async (el, ctx) => {
    const name = el.dataset.name || '';
    if (!(await ctx.confirm(t('apiv1.revokeQ', { name }), { title: t('apiv1.revoke'), danger: true, ok: t('apiv1.revoke') }))) return;
    await api.del(`${MINE}/${encodeURIComponent(el.dataset.id)}`, { queue: false });
    if (montre?.item?.id === el.dataset.id) montre = null;
    store.invalidate(MINE, { exact: true });
    ctx.toast(t('apiv1.revoked', { name }), { type: 'ok' });
  },
  'adm-api-revoke': async (el, ctx) => {
    const name = el.dataset.name || '', owner = el.dataset.owner || '';
    if (!(await ctx.confirm(t('apiv1.adm.revokeQ', { name, owner }), { title: t('apiv1.revoke'), danger: true, ok: t('apiv1.revoke') }))) return;
    await api.post(`${ADMIN}/${encodeURIComponent(el.dataset.id)}/revoke`, { confirm: true }, { queue: false });
    store.invalidate(ADMIN, { exact: true });
    store.invalidate(MINE, { exact: true });
    store.invalidate('/api/admin/audit');
    ctx.toast(t('apiv1.revoked', { name }), { type: 'ok' });
  },
  'adm-api-policy': async (el, ctx) => {
    const on = el.checked;
    if (!(await ctx.confirm(t(on ? 'apiv1.adm.onQ' : 'apiv1.adm.offQ'), { danger: !on, ok: t(on ? 'apiv1.adm.onGo' : 'apiv1.adm.offGo') }))) { el.checked = !on; return; }
    try {
      await api.put(`${ADMIN}/policy`, { enabled: on, confirm: true }, { queue: false });
    } catch (e) { el.checked = !on; throw e; }
    store.invalidate(ADMIN, { exact: true });
    store.invalidate(MINE, { exact: true });
    store.invalidate('/api/admin/audit');
    ctx.toast(t(on ? 'apiv1.adm.onDone' : 'apiv1.adm.offDone'), { type: 'ok' });
  },
});

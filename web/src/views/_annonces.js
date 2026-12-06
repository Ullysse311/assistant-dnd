/* Message à tous (2.7, lot 6, A7) — panneaux de publication. Le bandeau lui-même est dans le cœur (core/notices.js).
   - Réglages → Administration : message du serveur (tous les comptes), confirmé et journalisé par le serveur ;
   - Réglages → Campagne (MJ) : message de la campagne (ses seuls membres).
   Texte d'une ligne (280 caractères), niveau info ou alerte, fin facultative ; publier remplace le message en cours.
   Le serveur vérifie les droits (routes/annonces.js). */
import { registerGlobalActions } from '../core/actions.js';
import { t, th, fmtDate } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc } from '../core/util.js';
import { fieldHtml, toast, confirm, announce } from '../core/dom.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { app } from '../core/app.js';
import { skel, loadError } from './_outils.js';
import { noticesKey, NOTICES } from '../core/notices.js';

export const TEXT_MAX = 280;
const sub = (title, body, key) => `<div class="sec" data-key="${key}"><h3>${title}</h3>${body}</div>`;

/** Valeur d'un champ datetime-local (heure de l'appareil) → ISO ; '' → null. */
export function localToIso(v) {
  const s = String(v || '').trim();
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
/** Valeur minimale du champ de fin : maintenant (heure locale, à la minute). */
function nowLocal() {
  const d = new Date(Date.now() + 60_000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Panneau commun : message en cours (s'il y en a un) et formulaire. scope 'all' (administrateur) ou 'campaign' (MJ). */
function panel(ctx, scope) {
  const key = noticesKey(scope === 'campaign' ? ctx.cid : null);
  const q = ctx.use(key, { ttl: 60_000 });
  let current;
  if (q.loading) current = skel(1);
  else if (q.error) current = loadError(q.error, key);
  else {
    const n = (q.data?.items || []).find((x) => x.scope === scope && (!x.endsAt || Date.parse(x.endsAt) > Date.now()));
    current = n ? `<div class="ann-cur${n.level === 'warn' ? ' warn' : ''}" data-key="ann-cur-${esc(scope)}"><p class="small muted">${th('ann.current')}${n.endsAt ? ` · ${esc(t('ann.until', { date: fmtDate(n.endsAt, 'datetime') }))}` : ''}</p>
        <p class="ann-cur-t">${icon('megaphone')} <b>${esc(n.text)}</b> <span class="pill${n.level === 'warn' ? ' warn' : ''}">${th('ann.level.' + n.level)}</span></p>
        <div class="row"><button type="button" class="btn sm ghost danger" data-a="ann-remove" data-scope="${esc(scope)}" data-id="${esc(n.id)}">${icon('x')}<span>${th('ann.remove')}</span></button></div></div>`
      : `<p class="muted" data-key="ann-none-${esc(scope)}">${th('ann.none')}</p>`;
  }
  const level = ctx.ui[`annLevel_${scope}`] || 'info';
  const form = `<form class="form" data-form="ann-post" data-scope="${esc(scope)}" data-key="f-ann-${esc(scope)}" novalidate>
      ${fieldHtml({ id: `annText_${scope}`, label: t('ann.text'), type: 'textarea', rows: 2, maxlength: TEXT_MAX, required: true, placeholder: t(scope === 'campaign' ? 'ann.textPhCamp' : 'ann.textPh'), full: true })}
      <fieldset class="field"><legend>${th('ann.level')}</legend><span class="seg" role="radiogroup" aria-label="${th('ann.level')}">${['info', 'warn'].map((l) => `<label><input type="radio" name="annLevel_${esc(scope)}" value="${l}"${l === level ? ' checked' : ''}><span>${th('ann.level.' + l)}</span></label>`).join('')}</span></fieldset>
      <div class="field"><label for="f-annEnds_${esc(scope)}">${th('ann.ends')}</label><input id="f-annEnds_${esc(scope)}" name="annEnds_${esc(scope)}" type="datetime-local" min="${nowLocal()}" data-keep="1" aria-describedby="f-annEnds_${esc(scope)}-h"><div class="hint" id="f-annEnds_${esc(scope)}-h">${th('ann.endsHint')}</div></div>
      <div class="row full"><button type="submit" class="btn primary"${ctx.ui.annBusy ? ' disabled aria-busy="true"' : ''}>${icon('megaphone')}<span>${th('ann.post')}</span></button></div></form>`;
  return `${current}${form}`;
}

/** Réglages → Administration : message à tous les comptes. */
export function annoncesAdminPanel(ctx) {
  if (!ctx.me?.isAdmin) return '';
  return sub(`${icon('megaphone')} ${th('ann.adm.title')}`, `<p class="hint">${th('ann.adm.hint')}</p>${panel(ctx, 'all')}`, 'ad-ann');
}
/** Réglages → Campagne (MJ) : message aux membres de la campagne. */
export function annoncesCampaignPanel(ctx) {
  if (!ctx.cid || ctx.role !== 'gm' || ctx.campaign?.archivedAt) return '';
  return sub(`${icon('megaphone')} ${th('ann.camp.title')}`, `<p class="hint">${th('ann.camp.hint')}</p>${panel(ctx, 'campaign')}`, 'k-ann');
}

const reload = () => store.invalidate(NOTICES);

registerGlobalActions({
  'ann-remove': async (el, ctx) => {
    if (!(await confirm(t('ann.removeQ'), { danger: true, ok: t('ann.remove') }))) return;
    const id = encodeURIComponent(el.dataset.id || '');
    if (el.dataset.scope === 'campaign') await api.del(ctx.path(`/announcements/${id}`), { queue: false });
    else { await api.post(`/api/admin/announcements/${id}/remove`, { confirm: true }, { queue: false }); store.invalidate('/api/admin/audit'); }
    reload();
    toast(t('ann.removed'), { type: 'ok' });
  },
});

/** Formulaire (branché dans la vue des réglages). */
export const annoncesForms = {
  async 'ann-post'(form, ctx, v) {
    const scope = form.dataset.scope === 'campaign' ? 'campaign' : 'all';
    const text = String(v[`annText_${scope}`] || '').replace(/\s+/g, ' ').trim();
    if (!text) { toast(t('ann.empty'), { type: 'warn' }); document.getElementById(`f-annText_${scope}`)?.focus(); return; }
    const level = form.querySelector(`[name="annLevel_${scope}"]:checked`)?.value === 'warn' ? 'warn' : 'info';
    const endsAt = localToIso(v[`annEnds_${scope}`]);
    // texte exact montré avant l'envoi : il part tout de suite chez tout le monde
    const quoted = ctx.lang === 'en' ? `“${text}”` : `« ${text} »`;
    if (!(await confirm(`${t(scope === 'campaign' ? 'ann.postCampQ' : 'ann.postQ')} ${quoted}`, { careful: true, ok: t('ann.post') }))) return;
    ctx.set({ annBusy: true });
    try {
      const body = { text, level, endsAt };
      if (scope === 'campaign') await api.post(ctx.path('/announcements'), body, { queue: false });
      else { await api.post('/api/admin/announcements', { ...body, confirm: true }, { queue: false }); store.invalidate('/api/admin/audit'); }
      form.reset();
      ctx.ui[`annLevel_${scope}`] = 'info';
      reload();
      toast(t('ann.posted'), { type: 'ok' });
      announce(t('ann.posted'));
    } finally { ctx.ui.annBusy = false; app.render(); }
  },
};

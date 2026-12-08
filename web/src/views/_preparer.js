/* Préparer l'expédition (2.4, lot 3, J2) : sur une expédition validée, la liste commune des inscrits.
   Bouton « Préparatifs » de la carte (avec le nombre de manques, calculé sur l'entrée) ; il ouvre la liste : besoins du
   groupe (rations et outres pour la durée prévue, lumière, soins, corde, lignes ajoutées), qui apporte quoi, ce qui
   manque, et les manques du groupe tirés des synergies (calculés par le serveur sur les fiches des inscrits).
   « J'apporte… » : la promesse de mon personnage inscrit, préremplie depuis son sac. « Modifier la liste » : durée et
   besoins, pour l'organisateur et le MJ. Le rappel de la veille dit ce qui reste à apporter (services/reminders.js). */
import { esc } from '../core/util.js';
import { t, th, getLang } from '../core/i18n.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { play } from '../core/sound.js';
import { PACK_BASE, PACK_LIMITS, packStatus, packingOf, prefill, bagCount } from '../../../shared/packing.js';
import { charsKey } from './_espace.js';
import { fmtWeight } from './_g1-logic.js';
import { dist } from '../core/units.js';
import { TORCH } from '../../../shared/followers.js';

export const packKey = (ctx, id) => ctx.path(`/expeditions/${id}/packing`);
const L = () => (getLang() === 'en' ? 'en' : 'fr');
const signupsOf = (e) => (Array.isArray(e.data?.signups) ? e.data.signups : []);
const OPEN = new Set();

/** Bouton et liste des préparatifs d'une expédition validée. */
export function packingHtml(ctx, e) {
  const status = packStatus(e.data, signupsOf(e));
  const missing = status.filter((x) => x.missing > 0).length;
  const open = OPEN.has(e.id);
  const btn = `<button type="button" class="btn sm${open ? ' on' : ''}" data-a="pk-toggle" data-id="${esc(e.id)}" aria-expanded="${open}"${open ? ` aria-controls="pk-${esc(e.id)}"` : ''}>${ctx.icon('bag')}<span>${th('pack.title')}</span>${missing ? `<span class="pill warn">${th('pack.missingN', { n: missing })}</span>` : `<span class="pill ok">${th('pack.ready')}</span>`}</button>`;
  return `<div class="pk" data-key="pk-${esc(e.id)}">${btn}${open ? panel(ctx, e) : ''}</div>`;
}

function panel(ctx, e) {
  const q = ctx.use(packKey(ctx, e.id));
  if (q.loading && !q.data) return `<div class="pk-panel" id="pk-${esc(e.id)}"><span class="skel"></span><span class="skel"></span></div>`;
  if (q.error) return `<div class="pk-panel" id="pk-${esc(e.id)}"><p class="banner bad">${esc(q.error.message)}</p></div>`;
  const v = q.data;
  const rows = v.items.map((x) => `<li class="pk-row${x.missing ? ' pk-miss' : ''}" data-key="pk-${esc(e.id)}-${esc(x.id)}">
      <span class="pk-l">${esc(x.label[L()] || x.label.fr)}</span>
      <b class="pk-n">${x.have}/${x.need}</b>
      ${x.missing ? `<span class="pill warn">${th('pack.lacks', { n: x.missing })}</span>` : `<span class="pill ok">${ctx.icon('check')}<span class="sr">${th('pack.okSr')}</span></span>`}
      ${x.who.length ? `<small class="pk-who">${x.who.map((w) => `${esc(w.name)} ${w.qty}`).join(' · ')}</small>` : ''}
    </li>`).join('');
  const gaps = v.gaps.length ? `<div class="pk-gaps"><p><b>${th('pack.gapsTitle')}</b></p><ul>${v.gaps.map((g) => `<li>${esc(g[L()])}</li>`).join('')}</ul><p class="hint">${th('pack.gapsHint')}</p></div>` : '';
  const btns = [
    v.mine.length ? `<button type="button" class="btn sm primary" data-a="pk-pledge" data-id="${esc(e.id)}">${ctx.icon('bag')}<span>${th('pack.bring')}</span></button>` : '',
    v.canEdit ? `<button type="button" class="btn sm" data-a="pk-setup" data-id="${esc(e.id)}">${ctx.icon('edit')}<span>${th('pack.edit')}</span></button>` : '',
  ].filter(Boolean).join('');
  return `<div class="pk-panel" id="pk-${esc(e.id)}">
    <p class="small muted">${th('pack.for', { n: v.people, days: v.days })}</p>
    ${v.people ? `<ul class="pk-list">${rows}</ul>` : `<p class="small muted">${th('pack.noParty')}</p>`}
    ${gaps}${followersHtml(ctx, e, v.followers)}
    ${btns ? `<div class="row wrap pk-btns">${btns}</div>` : ''}
  </div>`;
}

/**
 * Suivants de la sortie (2.9, M12 ; services/followers.js packingSummary, null si le module est éteint) : la charge des
 * porteurs s'ajoute à celle du groupe, les porte-torches et les guides sont rappelés (lumière, éclaireur).
 */
function followersHtml(ctx, e, fl) {
  if (!fl || !fl.list?.length) return '';
  const lb = (n) => fmtWeight(n, L());
  const lines = [];
  if (fl.carry > 0) lines.push(fl.party ? th('fl.pack.carryParty', { add: lb(fl.carry), w: lb(fl.party.weight), cap: lb(fl.party.capacity + fl.carry) }) : th('fl.pack.carry', { add: lb(fl.carry) }));
  if (fl.torches) lines.push(th('fl.pack.torches', { n: fl.torches, bright: dist(TORCH.bright), dim: dist(TORCH.dim) }));
  if (fl.guides) lines.push(th('fl.pack.guides', { n: fl.guides }));
  return `<div class="pk-fl" data-key="pk-fl-${esc(e.id)}"><p><b>${ctx.icon('users')} ${th('fl.pack.title', { n: fl.list.length })}</b> <a href="${esc(ctx.href({ cid: ctx.cid, view: 'suivants', id: e.id }))}">${th('fl.pack.see')}</a></p>
    <p class="small">${fl.list.map((x) => esc(x.name)).join(' · ')}</p>${lines.length ? `<ul class="small">${lines.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}</div>`;
}

async function refresh(ctx, id, data) {
  if (data) store.set(packKey(ctx, id), data);
  store.invalidate(ctx.path('/entries?type=expedition&limit=100&full=1'), { exact: true });
}

export const packingActions = {
  'pk-toggle': (el, ctx) => { const id = el.dataset.id; if (OPEN.has(id)) OPEN.delete(id); else OPEN.add(id); ctx.set({}); },
  'pk-pledge': async (el, ctx) => {
    const id = el.dataset.id;
    const v = store.get(packKey(ctx, id));
    if (!v?.mine?.length) return;
    const mine = v.mine[0];
    const sheet = (store.get(charsKey(ctx))?.items || []).find((c) => c.id === mine.characterId)?.sheet;
    const fresh = !Object.keys(mine.items || {}).length;
    const pre = fresh ? prefill(sheet?.inventory, v.items) : mine.items;
    const fields = v.items.map((x) => {
      const inBag = x.custom ? null : bagCount(sheet?.inventory, x.id);
      return { id: x.id, label: `${x.label[L()] || x.label.fr} · ${t('pack.needOf', { n: x.need })}`, type: 'number', min: 0, max: PACK_LIMITS.qty, value: pre[x.id] || 0, hint: inBag !== null ? t('pack.inBag', { n: inBag }) : '' };
    });
    const r = await ctx.form({ title: t('pack.bringTitle', { name: mine.name }), ok: t('ui.save'), intro: `<p class="hint">${th(fresh ? 'pack.bringIntroFresh' : 'pack.bringIntro')}</p>`, fields });
    if (!r) return;
    const items = Object.fromEntries(v.items.map((x) => [x.id, Math.max(0, Math.trunc(Number(r[x.id]) || 0))]).filter(([, q]) => q > 0));
    try {
      const res = await api.post(ctx.path(`/expeditions/${id}/packing/pledge`), { characterId: mine.characterId, items }, { queue: false });
      await refresh(ctx, id, res);
      play('ok'); ctx.toast(t('pack.saved'), { type: 'ok' });
    } catch (err) { ctx.toast(err.message, { type: 'warn' }); }
  },
  'pk-setup': async (el, ctx) => {
    const id = el.dataset.id;
    const v = store.get(packKey(ctx, id));
    if (!v) return;
    const fields = [
      { id: 'days', label: t('pack.days'), type: 'number', min: 1, max: PACK_LIMITS.days, value: v.days, required: true, hint: t('pack.daysHint') },
      ...PACK_BASE.map((b) => ({ id: `on-${b.id}`, label: b[L()], type: 'checkbox', value: !v.off.includes(b.id) })),
      { id: 'custom', label: t('pack.custom'), type: 'textarea', rows: 3, full: true, value: v.custom.map((c) => `${c.label}${c.need > 1 ? ` ×${c.need}` : ''}`).join('\n'), hint: t('pack.customHint') },
    ];
    const r = await ctx.form({ title: t('pack.editTitle'), ok: t('ui.save'), fields, validate: (x) => (Number.isInteger(x.days) && x.days >= 1 && x.days <= PACK_LIMITS.days ? '' : t('pack.err.days')) });
    if (!r) return;
    const custom = String(r.custom || '').split('\n').map((line) => line.trim()).filter(Boolean).slice(0, PACK_LIMITS.custom).map((line) => {
      const m = /^(.*?)\s*[×x*]\s*(\d+)$/i.exec(line);
      return m && m[1] ? { label: m[1].trim(), need: Number(m[2]) } : { label: line, need: 1 };
    });
    try {
      const res = await api.post(ctx.path(`/expeditions/${id}/packing/setup`), { days: r.days, off: PACK_BASE.filter((b) => !r[`on-${b.id}`]).map((b) => b.id), custom }, { queue: false });
      await refresh(ctx, id, res);
      play('ok'); ctx.toast(t('pack.listSaved'), { type: 'ok' });
    } catch (err) { ctx.toast(err.message, { type: 'warn' }); }
  },
};

/** Durée prévue lisible (pour l'annonce ou la carte). */
export const packDays = (e) => packingOf(e.data).days;

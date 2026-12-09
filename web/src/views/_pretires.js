/* Personnages prétirés (3.2, lot 9, JO8) : carte « Prétirés » de l'accueil.
   - Joueur sans personnage ou invité : les prétirés libres (nom, espèce, classe, niveau, accroche) et « Prendre » ;
     celui qu'il joue : lien vers la fiche et « Rendre ».
   - MJ : ses prétirés (libres, ou « joué par … depuis … ») : « Reprendre », « Reprendre et remettre à neuf », « Donner
     pour de bon » ; « Proposer comme prétiré » un de ses personnages, avec une phrase d'accroche.
   Le serveur décide de tout (services/pretires.js) : droits, un seul preneur, rôle de l'invité inchangé.
   Fichier « _ » : pas une vue. */
import { esc } from '../core/util.js';
import { t, th, fmtDate, termText } from '../core/i18n.js';
import { toast, confirm, form } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { registerGlobalActions } from '../core/actions.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { PRETIRE } from '../../../shared/pretires.js';

/** Clé de la liste des prétirés (GET …/pregens). */
export const pregensKey = (ctx) => ctx.path('/pregens');
const base = (cid) => `/api/campaigns/${cid}/pregens`;

/** « Guerrier 3 · Nain » : classes et niveau, espèce (résumé que tout le monde voit). */
function lineOf(ctx, c) {
  const L = c.labels || {};
  const cls = (L.classes || c.classes || []).map((k) => `${k.en ? termText(k.en, k.fr) : k.id || ''}${k.level ? ` ${k.level}` : ''}`).filter((x) => x.trim()).join(' / ');
  const sp = L.species ? termText(L.species.en, L.species.fr) : typeof c.species === 'string' ? c.species : c.species?.name || '';
  return [cls, sp].filter(Boolean).join(' · ');
}
function rowHtml(ctx, c, acts, extra = '') {
  return `<li data-key="pt-${esc(c.id)}" class="pt-row"><span class="grow"><span class="t">${icon('user')} ${esc(c.name)}</span>
    <span class="s">${esc(lineOf(ctx, c))}${c.pregen?.pitch ? ` — ${esc(c.pregen.pitch)}` : ''}${extra}</span></span><span class="row pt-acts">${acts}</span></li>`;
}
const btn = (a, id, label, cls = 'btn sm', ic = '') => `<button type="button" class="${cls}" data-a="${a}" data-id="${esc(id)}">${ic ? icon(ic) : ''}<span>${label}</span></button>`;

/** Carte « Prétirés » ('' quand il n'y a rien à montrer à ce membre). */
export function pretiresCardHtml(ctx) {
  if (!ctx.cid || !ctx.role) return '';
  const d = ctx.use(pregensKey(ctx)).data;
  if (!d) return '';
  const archived = !!ctx.campaign?.archivedAt;
  const card = (body, extra = '') => `<section class="card sv-card pt-card" data-key="pt-card" aria-labelledby="pt-card-h"><div class="card-h"><h2 id="pt-card-h">${icon('users')}<span>${th('jp.pt.title')}</span></h2>${extra}</div>${body}</section>`;
  if (ctx.role === 'gm') {
    const mine = (ctx.use(ctx.path('/characters')).data?.items || []).filter((c) => c.mine && !c.pregen && c.status === 'active');
    const free = d.available || [];
    const held = d.held || [];
    if (!free.length && !held.length && !mine.length) return '';
    const rows = [
      ...held.map((c) => rowHtml(ctx, c, archived ? '' : btn('pt-release', c.id, th('jp.pt.release'), 'btn sm primary', 'undo') + btn('pt-reset', c.id, th('jp.pt.reset'), 'btn sm ghost') + btn('pt-give', c.id, th('jp.pt.give'), 'btn sm ghost'),
        ` · <b>${th('jp.pt.playedBy', { name: c.ownerName || '?', t: c.pregen?.since ? fmtDate(c.pregen.since, 'time') : '' })}</b>`)),
      ...free.map((c) => rowHtml(ctx, c, archived ? '' : btn('pt-unmark', c.id, th('jp.pt.unmark'), 'btn sm ghost'), ` · ${th('jp.pt.free')}${(c.pregen?.played || []).length ? ` · ${th('jp.pt.lastPlayed', { list: c.pregen.played.map((x) => x.name).join(', ') })}` : ''}`)),
    ];
    const pick = !archived && mine.length ? `<div class="row pt-mark"><button type="button" class="btn sm" data-a="pt-mark">${icon('plus')}<span>${th('jp.pt.mark')}</span></button></div>` : '';
    return card(`${rows.length ? `<ul class="list pt-list">${rows.join('')}</ul>` : `<p class="hint">${th('jp.pt.gmEmpty')}</p>`}${pick}<p class="hint xsmall">${th('jp.pt.gmHint')}</p>`);
  }
  // joueur ou invité
  const playing = (d.mine || [])[0];
  if (playing) {
    const href = esc(ctx.href({ cid: ctx.cid, view: 'fiche', id: playing.id }));
    return card(`<ul class="list pt-list">${rowHtml(ctx, playing, `<a class="btn sm primary" href="${href}">${icon('paper')}<span>${th('jp.pt.open')}</span></a>${archived ? '' : btn('pt-release', playing.id, th('jp.pt.giveBack'), 'btn sm ghost', 'undo')}`, ` · <b>${th('jp.pt.youPlay')}</b>`)}</ul>`);
  }
  const ownChars = (ctx.use(ctx.path('/characters')).data?.items || []).some((c) => c.mine && c.status === 'active');
  if (archived || !d.canTake || !(d.available || []).length || (ctx.role !== 'guest' && ownChars)) return '';
  return card(`<p class="hint">${th(ctx.role === 'guest' ? 'jp.pt.guestHint' : 'jp.pt.playerHint')}</p><ul class="list pt-list">${d.available.map((c) => rowHtml(ctx, c, btn('pt-take', c.id, th('jp.pt.take'), 'btn sm primary', 'check'))).join('')}</ul>`);
}

// ------------------------------------------------------------ gestes
async function gesture(el, ctx, path, body, okKey) {
  el.disabled = true;
  try {
    const r = await ctx.api.post(ctx.path(`/pregens/${encodeURIComponent(el.dataset.id)}/${path}`), body, { queue: false });
    store.invalidate(base(ctx.cid));
    store.invalidate(`/api/campaigns/${ctx.cid}/characters`);
    toast(t(okKey, { name: r?.name || '' }), { type: 'ok' });
    return r;
  } catch (e) {
    toast(e.message, { type: 'warn' });
    store.invalidate(base(ctx.cid));
    return null;
  } finally { if (el.isConnected) el.disabled = false; }
}
registerGlobalActions({
  'pt-take': async (el, ctx) => {
    const r = await gesture(el, ctx, 'take', {}, 'jp.pt.taken');
    if (r?.id) { ctx.setCampaignPrefs({ activeCharacter: r.id }); ctx.go(ctx.href({ cid: ctx.cid, view: 'fiche', id: r.id })); }
  },
  'pt-release': async (el, ctx) => {
    if (!(await confirm(t(ctx.role === 'gm' ? 'jp.pt.releaseQ' : 'jp.pt.giveBackQ'), { ok: t(ctx.role === 'gm' ? 'jp.pt.release' : 'jp.pt.giveBack') }))) return;
    await gesture(el, ctx, 'release', {}, 'jp.pt.released');
  },
  'pt-reset': async (el, ctx) => {
    if (!(await confirm(t('jp.pt.resetQ'), { ok: t('jp.pt.reset') }))) return;
    await gesture(el, ctx, 'release', { reset: true }, 'jp.pt.released');
  },
  'pt-give': async (el, ctx) => {
    if (!(await confirm(t('jp.pt.giveQ'), { ok: t('jp.pt.give') }))) return;
    await gesture(el, ctx, 'give', {}, 'jp.pt.given');
  },
  'pt-unmark': async (el, ctx) => { await gesture(el, ctx, 'mark', { on: false }, 'jp.pt.unmarked'); },
  'pt-mark': async (el, ctx) => {
    const mine = (store.get(`/api/campaigns/${ctx.cid}/characters`)?.items || []).filter((c) => c.mine && !c.pregen && c.status === 'active');
    if (!mine.length) return;
    const v = await form({
      title: t('jp.pt.mark'), ok: t('jp.pt.markOk'), intro: esc(t('jp.pt.markIntro')),
      fields: [
        { id: 'who', label: t('jp.pt.markWhich'), type: 'select', options: mine.map((c) => [c.id, c.name]), value: mine[0].id },
        { id: 'pitch', label: t('jp.pt.pitch'), placeholder: t('jp.pt.pitchPh'), maxlength: PRETIRE.pitch },
      ],
    });
    if (!v?.who) return;
    el.dataset.id = v.who;
    await gesture(el, ctx, 'mark', { pitch: v.pitch || '' }, 'jp.pt.marked');
  },
});

// ------------------------------------------------------------ temps réel
// un personnage change (pris, repris, donné, marqué) : la liste des prétirés se relit
api.events.on((evt) => {
  if (evt?.cid && evt.kind === 'character') store.invalidate(base(evt.cid), { exact: true });
});

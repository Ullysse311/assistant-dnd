/* Bilans de soirée : le bilan d'une soirée (récapitulatif calculé par le serveur) et les statistiques de la compagnie.
   Adresses : #/c/<cid>/bilan (le plus récent), #/c/<cid>/bilan/<session> (une soirée), #/c/<cid>/bilan/stats.
   MJ : le brouillon calculé à l'instant (ce que le groupe verrait), des lignes à retirer d'un toucher, l'écran de table
   et la publication d'un geste dans le journal (une note modifiable ensuite). Joueur : seulement les bilans publiés.
   4.2 (bilan-fiche) : dans une campagne tenue par les joueurs, chaque joueur tient le bilan comme le MJ (tientBilan) ;
   les scènes jouées restent au vrai MJ.
   Les permissions sont vérifiées par le serveur (services/recap.js) ; cette vue ne fait que les montrer. */
import { recapsKey, statsKey, useRecap, recapKey, recapBody, recapHead, recapGmBar, statsHtml, tientBilan, bilanEntreJoueurs } from './_bilan.js';
import { pickSession, toggleHidden } from './_bilan-logic.js';
import { scenesPlayedHtml } from './_scenes-ui.js'; // 2.9 (M10) : scènes jouées de la soirée (MJ)
import { hasView } from './_mj.js';

const isGm = (ctx) => ctx.role === 'gm'; // le vrai MJ (scènes jouées)
const skel = (n = 3) => `<div class="card" aria-busy="true">${Array.from({ length: n }, (_, i) => `<span class="skel" style="width:${[80, 60, 90][i % 3]}%"></span>`).join('')}</div>`;
const errHtml = (ctx, e) => `<div class="banner bad" role="alert">${ctx.icon('x')}<div class="grow"><p>${ctx.esc(e?.message || ctx.t('api.err.error'))}</p><button type="button" class="btn sm" data-a="rc-refresh">${ctx.icon('refresh')}<span>${ctx.th('ui.retry')}</span></button></div></div>`;

function tabs(ctx, on) {
  const { th, esc, icon } = ctx;
  const item = (id, k, ic, href) => `<a class="chip${on === id ? ' on' : ''}" href="${esc(href)}"${on === id ? ' aria-current="page"' : ''} data-key="tab-${id}">${icon(ic)}<span>${th(k)}</span></a>`;
  return `<nav class="rc-tabs" aria-label="${th('recap.tabs')}" data-key="tabs">${item('recap', 'recap.tab.recapShort', 'rcLaurel', ctx.href({ cid: ctx.cid, view: 'bilan' }))}${item('stats', 'recap.tab.statsShort', 'rcChart', ctx.href({ cid: ctx.cid, view: 'bilan', id: 'stats' }))}${item('saison', 'ss.tab', 'star', ctx.href({ cid: ctx.cid, view: 'saison' }))}</nav>`; // 3.2 (VP14) : rétrospective « La saison »
}

function recapPage(ctx) {
  const { th, esc } = ctx;
  const gm = tientBilan(ctx);
  const tj = bilanEntreJoueurs(ctx);
  const lq = ctx.use(recapsKey(ctx));
  if (lq.loading && !lq.data) return skel(4);
  if (lq.error) return errHtml(ctx, lq.error);
  const items = lq.data?.items || [];
  const cur = pickSession(items, ctx.route.id);
  if (!cur) return `<div class="card empty" data-key="rc-none"><p>${th(gm ? 'recap.none.gm' : tj ? 'bf.recap.none' : 'recap.none.player')}</p></div>`;
  const label = (x) => `${x.title}${x.startedAt ? ` · ${ctx.fmtDate(x.startedAt, 'medium')}` : ''}${gm && !x.published ? ` · ${ctx.t('recap.state.draft')}` : ''}`;
  const picker = items.length > 1 ? `<label class="rc-pick" data-key="rc-pick"><span>${th('recap.pick')}</span><select data-a="rc-pick">${items.map((x) => `<option value="${esc(x.sessionId)}"${x.sessionId === cur.sessionId ? ' selected' : ''}>${esc(label(x))}</option>`).join('')}</select></label>` : '';
  const q = useRecap(ctx, cur.sessionId);
  if (q.loading && !q.data) return picker + skel(5);
  if (q.error) return picker + (q.error.status === 404 ? `<div class="card empty" data-key="rc-unpub"><p>${th(tj ? 'bf.recap.unpublished' : 'recap.unpublished')}</p></div>` : errHtml(ctx, q.error));
  const r = q.data;
  const canEdit = gm && r.canEdit;
  // 2.9 (M10) : MJ seulement, les scènes du plan de séance de cette soirée (jouées, passées, reportées)
  const scenes = isGm(ctx) && hasView('scenes') ? scenesPlayedHtml(ctx, cur.sessionId) : '';
  return `${picker}<article class="rc-recap${canEdit ? ' rc-gmview' : ''}" data-key="rc-${esc(cur.sessionId)}" aria-labelledby="rc-title">${recapHead(ctx, r, { gm: canEdit })}${canEdit ? recapGmBar(ctx, r) : ''}${recapBody(ctx, r, { gm: canEdit })}</article>${scenes}`;
}

function statsPage(ctx) {
  const q = ctx.use(statsKey(ctx));
  if (q.loading && !q.data) return skel(4);
  if (q.error) return errHtml(ctx, q.error);
  return statsHtml(ctx, q.data);
}

/** Écrit les lignes retirées ou l'écran de table (MJ) ; le bilan renvoyé remplace celui du cache. */
async function putCard(ctx, sid, body) {
  ctx.set({ rcBusy: true });
  try {
    const r = await ctx.api.put(ctx.path(`/sessions/${encodeURIComponent(sid)}/recap`), body);
    ctx.store.set(recapKey(ctx, sid), r);
    ctx.store.invalidate(recapsKey(ctx), { exact: true });
    return r;
  } finally { ctx.set({ rcBusy: false }); }
}
const currentSid = (ctx) => pickSession(ctx.store.get(recapsKey(ctx))?.items, ctx.route.id)?.sessionId || null;

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'bilan', scope: 'campaign', title: 'nav.bilan', icon: 'rcLaurel', nav: true, order: 43, space: 'compagnie', spaceAfter: 'citations' };
export default {
  ...lazy,
  render(ctx) {
    const { th } = ctx;
    const stats = ctx.route.id === 'stats';
    const head = `<header class="view-h" data-key="head"><div><h1>${th(stats ? 'recap.tab.stats' : 'recap.tab.recap')}</h1><p>${th(stats ? 'recap.stats.intro' : 'recap.intro')}</p></div></header>`;
    return `${head}${tabs(ctx, stats ? 'stats' : 'recap')}<div class="rc-page" data-key="${stats ? 'stats' : 'recap'}">${stats ? statsPage(ctx) : recapPage(ctx)}</div>`;
  },
  actions: {
    'rc-pick': (el, ctx) => ctx.go(ctx.href({ cid: ctx.cid, view: 'bilan', id: el.value })),
    'rc-refresh': (el, ctx) => {
      ctx.store.invalidate(recapsKey(ctx), { exact: true });
      ctx.store.invalidate(statsKey(ctx), { exact: true });
      const sid = currentSid(ctx);
      if (sid) ctx.store.invalidate(recapKey(ctx, sid), { exact: true });
    },
    'rc-line': async (el, ctx) => {
      const sid = currentSid(ctx);
      const r = sid && ctx.store.get(recapKey(ctx, sid));
      if (!r) return;
      const hidden = toggleHidden(r.hidden, el.dataset.k);
      ctx.store.set(recapKey(ctx, sid), { ...r, hidden }); // tout de suite à l'écran ; le serveur confirme
      try { await putCard(ctx, sid, { hidden }); ctx.play('tap'); } catch (e) { ctx.store.set(recapKey(ctx, sid), r); ctx.toast(e.message, { type: 'bad' }); }
    },
    'rc-showall': async (el, ctx) => {
      const sid = currentSid(ctx);
      if (!sid) return;
      try { await putCard(ctx, sid, { hidden: [] }); } catch (e) { ctx.toast(e.message, { type: 'bad' }); }
    },
    'rc-tv': async (el, ctx) => {
      const sid = currentSid(ctx);
      if (!sid) return;
      const on = el.dataset.on === '1';
      try {
        await putCard(ctx, sid, { tv: on });
        ctx.toast(ctx.t(on ? 'recap.gm.tvSent' : 'recap.gm.tvGone'), { type: 'ok' });
      } catch (e) { ctx.toast(e.message, { type: 'bad' }); }
    },
    'rc-publish': async (el, ctx) => {
      const sid = currentSid(ctx);
      if (!sid || ctx.ui.rcBusy) return;
      const was = !!ctx.store.get(recapKey(ctx, sid))?.published;
      ctx.set({ rcBusy: true });
      try {
        const out = await ctx.api.post(ctx.path(`/sessions/${encodeURIComponent(sid)}/recap/publish`), {});
        ctx.store.set(recapKey(ctx, sid), out.recap);
        ctx.store.invalidate(recapsKey(ctx), { exact: true });
        ctx.store.invalidate(ctx.path('/entries'));
        const href = ctx.href({ cid: ctx.cid, view: 'wiki', id: out.entry.id });
        ctx.toast(ctx.t(out.bodyKept ? 'recap.gm.kept' : was ? 'recap.gm.updated' : bilanEntreJoueurs(ctx) ? 'bf.recap.published' : 'recap.gm.published'), { type: 'ok', ms: 9000, action: { label: ctx.t('recap.gm.openEntry'), run: () => ctx.go(href) } });
        ctx.play('ok');
      } catch (e) { ctx.toast(e.message, { type: 'bad' }); } finally { ctx.set({ rcBusy: false }); }
    },
    'rc-share-dice': async (el, ctx) => {
      const v = !!el.checked;
      ctx.setPrefs({ diceStats: v });
      try { await ctx.api.patch('/api/me', { prefs: { diceStats: v } }, { queue: false }); } catch (e) { /* la préférence suivra par la file */ }
      ctx.store.invalidate(statsKey(ctx), { exact: true });
      ctx.store.invalidate(recapsKey(ctx), { exact: true });
      ctx.toast(ctx.t(v ? 'recap.stats.shareOn' : 'recap.stats.shareOff'), { type: 'ok' });
    },
  },
};

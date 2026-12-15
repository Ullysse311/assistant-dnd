/* Bureau des scribes (4.3) : écran « Travaux » (espace Plus), la file des travaux d'écriture de la campagne
   (GET …/scribes, server/services/scribes.js).
   - Demander un travail sur une page commune : le résumé de session d'une session commencée, ou la traduction d'une
     page du wiki dans l'autre langue (liste fermée, aucune consigne libre : la consigne est écrite par le Grimoire) ;
   - suivre son état (en attente, pris par le Claude d'un membre, proposition rendue, accepté, refusé) ;
   - relire une proposition, différences à l'appui, puis Accepter (le serveur l'applique avec les droits de qui accepte,
     par services/entries.js) ou Refuser. Rien ne change dans la campagne avant « Accepter ».
   Rien ne part tout seul : un membre dit à son Claude « fais les travaux du Grimoire » (connecteur Claude), l'écran le
   dit et propose le pack de compétences Claude (GET /api/help/skills/:id). Temps réel : avis « scribe » du serveur. */
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { P } from '../core/icons.js';
import * as W from './_wiki.js';
import { GENRES, rangerTravaux, etatTravail, avantApres } from './_travaux-logic.js';

export const lazy = { id: 'travaux', scope: 'campaign', title: 'trv.title', icon: 'scroll', nav: true, order: 61, roles: ['gm', 'player'], space: 'plus', spaceAfter: 'claude' };

const listKey = (ctx) => ctx.path('/scribes');
const targetsKey = (ctx, kind) => ctx.path(`/scribes/targets?kind=${encodeURIComponent(kind)}`);
const jobKey = (ctx, id) => ctx.path(`/scribes/${encodeURIComponent(id)}`);
const skillHref = (id, lang) => `/api/help/skills/${id}?lang=${lang === 'en' ? 'en' : 'fr'}`;
const KIND_ICON = { recap: 'scroll', translate: 'globe' };
// flèche de téléchargement : même dessin que views/_outils.js, qui n'est peut-être pas encore chargé
P.download ??= 'M12 4v11M7 10l5 5 5-5M5 20h14';

// temps réel : un travail demandé, pris, rendu ou tranché ailleurs (avis « scribe » de services/scribes.js)
api.events.on((evt) => {
  if (evt?.kind === 'scribe' && evt.cid) store.invalidate(`/api/campaigns/${evt.cid}/scribes`);
});

function honestHtml(ctx) {
  const { th, icon, esc } = ctx;
  return `<aside class="card trv-honest" data-key="honest" aria-labelledby="trv-hn-h">
    <h2 class="trv-h2" id="trv-hn-h">${icon('spark')}<span>${th('trv.honest.title')}</span></h2>
    <p class="trv-p">${th('trv.honest.text')}</p>
    <p class="small muted trv-p">${th('trv.honest.how')}</p>
    <div class="row wrap trv-skills"><a class="btn sm" href="${esc(skillHref('jobs', ctx.lang))}" download>${icon('download')}<span>${th('trv.skill.jobs')}</span></a>
    <a class="btn ghost sm" href="${esc(skillHref('turn', ctx.lang))}" download>${icon('download')}<span>${th('trv.skill.turn')}</span></a></div></aside>`;
}

function askHtml(ctx) {
  const { th, t, esc, icon } = ctx;
  const kind = GENRES.includes(ctx.ui.kind) ? ctx.ui.kind : 'recap';
  const q = ctx.use(targetsKey(ctx, kind));
  const items = q.data?.items || [];
  const langL = (l) => t(l === 'en' ? 'trv.lang.en' : 'trv.lang.fr');
  const options = items.map((x) => `<option value="${esc(x.id)}"${x.queued ? ' disabled' : ''}>${esc(x.title || t('wiki.untitled'))} · ${esc(langL(x.lang))}${x.queued ? ` · ${esc(t('trv.ask.queued'))}` : x.hasTrad ? ` · ${esc(t('trv.ask.hasTrad'))}` : ''}</option>`).join('');
  const libres = items.filter((x) => !x.queued).length;
  const select = q.loading ? `<p class="small muted" data-key="ask-load">${th('trv.ask.loading')}</p>`
    : !libres ? `<p class="small muted trv-p" data-key="ask-none">${th('trv.ask.none.' + kind)}</p>`
      : `<label class="field trv-field" for="trv-page"><span>${th('trv.ask.page')}</span><select id="trv-page" name="entryId" required>${options}</select></label>
        <button type="submit" class="btn primary">${icon('plus')}<span>${th('trv.ask.send')}</span></button>`;
  return `<form class="card trv-ask" data-form="trv-ask" data-key="ask" aria-labelledby="trv-ask-h">
    <h2 class="trv-h2" id="trv-ask-h">${icon('plus')}<span>${th('trv.ask.title')}</span></h2>
    <span class="seg sm" role="radiogroup" aria-label="${th('trv.ask.kind')}">${GENRES.map((k) => `<label><input type="radio" name="kind" value="${k}" data-a="trv-kind"${k === kind ? ' checked' : ''}><span>${ctx.icon(KIND_ICON[k])}${th('trv.kind.' + k)}</span></label>`).join('')}</span>
    <p class="small muted trv-p">${th('trv.ask.hint.' + kind)}</p>${select}</form>`;
}

function detailHtml(ctx, j) {
  const { th, t, esc, icon } = ctx;
  const q = ctx.use(jobKey(ctx, j.id));
  if (q.loading) return `<div class="trv-detail" data-key="d-${esc(j.id)}">${W.skelCards(1)}</div>`;
  if (q.error) return `<div class="trv-detail" data-key="d-${esc(j.id)}">${W.errHtml(ctx, q.error, jobKey(ctx, j.id))}</div>`;
  const d = q.data || {};
  const ch = avantApres(d);
  if (!ch) return `<div class="trv-detail" data-key="d-${esc(j.id)}"><p class="small muted">${th('trv.detail.none')}</p></div>`;
  const labels = [t('trv.diff.before'), t('trv.diff.after')];
  const titre = ch.titre ? `<p class="trv-p"><span class="muted">${th('trv.detail.original')}</span> ${esc(d.original?.title || '')}</p>
    <p class="trv-p"><span class="muted">${th('trv.detail.title')}</span> <b>${esc(ch.titre.apres)}</b>${ch.titre.avant && ch.titre.avant !== ch.titre.apres ? ` <span class="small muted">(${th('trv.detail.was', { title: ch.titre.avant })})</span>` : ''}</p>` : '';
  const btns = j.canAccept ? `<div class="row wrap trv-btns"><button type="button" class="btn primary" data-a="trv-accept" data-id="${esc(j.id)}" data-v="${esc(String(d.entryVersion ?? ''))}">${icon('check')}<span>${th('trv.accept')}</span></button>
    <button type="button" class="btn ghost danger" data-a="trv-refuse" data-id="${esc(j.id)}">${icon('x')}<span>${th('trv.refuse')}</span></button></div>` : '';
  return `<div class="trv-detail" data-key="d-${esc(j.id)}">
    ${d.stale ? `<p class="trv-stale" role="note">${icon('clock')}<span>${th('trv.detail.stale')}</span></p>` : ''}
    ${titre}<h3 class="trv-h3">${th(d.kind === 'recap' ? 'trv.detail.diffRecap' : 'trv.detail.diffTrad')}</h3>${W.diffHtml(ctx, ch.texte.avant, ch.texte.apres, { labels })}
    <details class="trv-read"><summary>${th('trv.detail.read')}</summary><div class="prose">${ctx.md(ch.texte.apres)}</div></details>
    <p class="small muted trv-p">${th('trv.detail.rights')}</p>${btns}</div>`;
}

function jobHtml(ctx, j, open) {
  const { th, t, esc, icon } = ctx;
  const st = etatTravail(j);
  const meta = [th('trv.meta.by', { name: j.requestedByName || '?' }), esc(ctx.fmtRel(j.createdAt)), j.kind === 'translate' ? th(j.lang === 'en' ? 'trv.into.en' : 'trv.into.fr') : ''].filter(Boolean).join(' · ');
  const relire = j.status === 'proposed';
  const ouvrir = relire ? `<button type="button" class="btn sm${j.canAccept ? ' primary' : ''}" data-a="trv-open" data-id="${esc(j.id)}" aria-expanded="${open}">${icon('eye')}<span>${th(open ? 'trv.close' : 'trv.review')}</span></button>` : '';
  const retirer = j.canRefuse && !relire ? `<button type="button" class="btn ghost sm" data-a="trv-refuse" data-id="${esc(j.id)}" data-retire="1">${icon('x')}<span>${th('trv.withdraw')}</span></button>` : '';
  return `<li class="trv-job" data-key="j-${esc(j.id)}">
    <div class="row wrap trv-top"><span class="pill">${icon(KIND_ICON[j.kind] || 'scroll')}<span>${th('trv.kind.' + j.kind)}</span></span><span class="pill ${st.ton}">${th(st.cle, { name: st.nom })}</span>${j.stale ? `<span class="pill warn">${th('trv.stalePill')}</span>` : ''}</div>
    <a class="trv-t" href="${esc(W.entryHref(ctx, j.entryId))}">${esc(j.entryTitle || t('wiki.untitled'))}</a>
    <p class="small muted trv-p">${meta}</p>
    ${ouvrir || retirer ? `<div class="row wrap trv-btns">${ouvrir}${retirer}</div>` : ''}
    ${open && relire ? detailHtml(ctx, j) : ''}</li>`;
}

const section = (ctx, id, title, list, open, extra = '') => (list.length ? `<section class="trv-sec" aria-labelledby="trv-h-${id}" data-key="sec-${id}">
  <h2 class="trv-h2" id="trv-h-${id}">${title} <span class="pill line">${list.length}</span></h2>${extra}
  <ul class="trv-list card">${list.map((j) => jobHtml(ctx, j, open === j.id)).join('')}</ul></section>` : '');

export default {
  ...lazy,
  onEnter(ctx) { ctx.store.invalidate(listKey(ctx), { exact: true }); },
  render(ctx) {
    const { th } = ctx;
    const head = `<header class="view-h" data-key="head"><div><h1>${th('trv.h1')}</h1><p>${th('trv.intro')}</p></div></header>`;
    const q = ctx.use(listKey(ctx));
    if (q.loading) return head + honestHtml(ctx) + W.skelCards(2);
    if (q.error) return head + honestHtml(ctx) + W.errHtml(ctx, q.error, listKey(ctx));
    const { relire, attente, finis } = rangerTravaux(q.data?.items);
    const ask = q.data?.canRequest && !ctx.campaign?.archivedAt ? askHtml(ctx) : '';
    const vide = !relire.length && !attente.length ? `<p class="muted trv-empty" data-key="empty">${th('trv.empty')}</p>` : '';
    const open = ctx.ui.open || null;
    const fins = finis.length ? `<details class="trv-sec trv-done" data-key="sec-done"><summary class="trv-h2">${th('trv.sec.done')} <span class="pill line">${finis.length}</span></summary>
      <ul class="trv-list card">${finis.map((j) => jobHtml(ctx, j, false)).join('')}</ul></details>` : '';
    return `${head}${honestHtml(ctx)}${ask}${vide}
      ${section(ctx, 'review', th('trv.sec.review'), relire, open)}${section(ctx, 'queue', th('trv.sec.queue'), attente, open)}${fins}`;
  },
  actions: {
    ...W.SHARED_ACTIONS,
    'trv-kind': (el, ctx) => ctx.set({ kind: el.value }),
    'trv-open': (el, ctx) => ctx.set({ open: ctx.ui.open === el.dataset.id ? null : el.dataset.id }),
    'trv-accept': async (el, ctx) => {
      const id = el.dataset.id;
      const v = Number(el.dataset.v);
      try {
        await ctx.api.post(ctx.path(`/scribes/${encodeURIComponent(id)}/accept`), Number.isFinite(v) && el.dataset.v !== '' ? { version: v } : {}, { queue: false });
      } catch (e) {
        ctx.store.invalidate(listKey(ctx));
        ctx.toast(e?.status === 409 ? ctx.t('trv.accept.changed') : e?.message || String(e), { type: 'warn' });
        return;
      }
      ctx.store.invalidate(listKey(ctx));
      W.afterWrite(ctx);
      ctx.set({ open: null });
      ctx.toast(ctx.t('trv.accepted'), { type: 'ok' });
    },
    'trv-refuse': async (el, ctx) => {
      const retire = !!el.dataset.retire;
      if (!(await ctx.confirm(ctx.t(retire ? 'trv.withdrawQ' : 'trv.refuseQ'), { danger: true, ok: ctx.t(retire ? 'trv.withdraw' : 'trv.refuse') }))) return;
      let ok = true;
      try { await ctx.api.post(ctx.path(`/scribes/${encodeURIComponent(el.dataset.id)}/refuse`), {}, { queue: false }); } catch (e) { ok = false; ctx.toast(e?.message || String(e), { type: 'warn' }); }
      ctx.store.invalidate(listKey(ctx));
      ctx.set({ open: null });
      if (!ok) return;
      ctx.toast(ctx.t(retire ? 'trv.withdrawn' : 'trv.refused'));
    },
  },
  forms: {
    'trv-ask': async (form, ctx, values) => {
      const kind = GENRES.includes(values.kind) ? values.kind : 'recap';
      const entryId = String(values.entryId || '');
      if (!entryId) return;
      try { await ctx.api.post(ctx.path('/scribes'), { kind, entryId }, { queue: false }); } catch (e) { ctx.toast(e?.message || String(e), { type: 'warn' }); return; }
      ctx.store.invalidate(listKey(ctx));
      ctx.toast(ctx.t('trv.asked'), { type: 'ok' });
    },
  },
};

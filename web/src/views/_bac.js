/* Premiers pas en bac à sable (3.2, lot 10, UX7) — interface. Chaque compte peut ouvrir UNE campagne d'essai privée
   (services/bacasable.js) : un personnage, un PNJ, une carte avec ses jetons et un faux combat, guidés pas à pas selon le
   rôle choisi (joueur ou MJ). Logique pure partagée : shared/bacasable.js.
   - hall des campagnes (views/campaigns.js) : offre « Essayer sans risque » (joueur ou MJ), ou la campagne d'essai en
     cours (reprendre, supprimer d'un geste) ; elle n'est jamais rangée avec les vraies campagnes ;
   - dans la campagne d'essai : bandeau du guide dans l'en-tête (point d'extension hooks.banner de la coquille, chaîné
     avec le bandeau de tour) : l'étape du moment, « Y aller » (l'écran de l'étape), « C'est fait », et à la fin
     « Supprimer l'essai » ou « Garder pour plus tard ».
   Le serveur décide de tout (seul compte, aucune invitation, quotas) : cette interface ne fait que le refléter. */
import { registerGlobalActions } from '../core/actions.js';
import { t, th } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc } from '../core/util.js';
import { toast, confirm, announce } from '../core/dom.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { go, href } from '../core/router.js';
import { hooks as shellHooks } from '../core/shell.js';
import { bacDe, avancement, BAC_ROLES } from '../../../shared/bacasable.js';

const ME = '/api/me/sandbox';
const LISTE = '/api/campaigns';

/** Campagne d'essai du compte dans une liste de campagnes (GET /api/campaigns), ou null. */
export const bacDansListe = (list, me) => (list || []).find((c) => bacDe(c.settings)?.owner === me?.id) || null;
/** Les vraies campagnes seulement (le hall range l'essai à part). */
export const sansBac = (list) => (list || []).filter((c) => !bacDe(c.settings));

// ------------------------------------------------------------ hall des campagnes

/**
 * Bloc du hall : offre d'essai (aucune campagne d'essai), ou l'essai en cours. `seul` : le compte n'a aucune vraie
 * campagne (l'offre est alors dépliée et mise en avant). 4.0.2 (accueil-campagnes) : `plein` (par défaut `seul`) : le
 * bouton plein de l'essai ; jamais à côté de vraies campagnes (leurs cartes sont le premier geste de l'écran) ni quand
 * l'écran a déjà « Créer une campagne » en bouton plein.
 */
export function bacHall(ctx, list, { seul = false, plein = seul } = {}) {
  if (!ctx.me) return '';
  const c = bacDansListe(list, ctx.me);
  if (c) {
    const a = avancement(bacDe(c.settings));
    const etat = a.fini ? th('bac.hall.done') : th('bac.hall.step', { n: a.faites + 1, total: a.total, title: t(`bac.step.${a.courante.id}`) });
    return `<section class="card bac-hall" data-key="bac-hall" aria-labelledby="bac-hall-t">
      <h2 id="bac-hall-t">${icon('tour')}<span>${th('bac.hall.mine')}</span></h2>
      <p class="bac-etat"><span>${th(`bac.role.${a.role}`)}</span><span>${etat}</span></p>
      <p class="small muted">${th('bac.hall.private')}</p>
      <div class="row"><a class="btn${plein ? ' primary' : ''}" data-key="bac-resume" href="${esc(href({ cid: c.id }))}">${icon('right')}<span>${th('bac.hall.resume')}</span></a>
        <button type="button" class="btn ghost" data-a="bac-del">${icon('trash')}<span>${th('bac.del.btn')}</span></button></div></section>`;
  }
  const boutons = BAC_ROLES.map((r) => `<button type="button" class="btn${r === 'player' && plein ? ' primary' : ''}" data-a="bac-open" data-role="${r}">${icon(r === 'gm' ? 'castle' : 'shield')}<span>${th(`bac.open.${r}`)}</span></button>`).join('');
  const corps = `<p>${th('bac.offer.text')}</p><p class="small muted">${th('bac.offer.private')}</p><div class="row bac-roles">${boutons}</div>`;
  return seul
    ? `<section class="card bac-hall bac-offer" data-key="bac-offer" aria-labelledby="bac-offer-t"><h2 id="bac-offer-t">${icon('tour')}<span>${th('bac.offer.title')}</span></h2>${corps}</section>`
    : `<details class="card bac-hall bac-offer" data-key="bac-offer"><summary>${icon('tour')}<span>${th('bac.offer.title')}</span></summary>${corps}</details>`;
}

// ------------------------------------------------------------ bandeau du guide (dans la campagne d'essai)

/** Écran de l'étape (lien « Y aller »), avec sa cible (PNJ, carte, personnage d'exemple) si elle existe encore. */
function cibleHref(ctx, etape, cibles) {
  if (!etape?.vue) return null;
  const id = etape.cible ? cibles?.[etape.cible] || null : null;
  if (etape.vue === 'e' && !id) return href({ cid: ctx.cid, view: 'wiki' });
  return href({ cid: ctx.cid, view: etape.vue, id: id || undefined });
}
/** L'utilisateur est-il déjà sur l'écran de l'étape ? */
function surPlace(ctx, etape, cibles) {
  if (!etape?.vue || ctx.view?.id !== etape.vue) return false;
  const id = etape.cible ? cibles?.[etape.cible] : null;
  return !id || !ctx.route?.id || ctx.route.id === id;
}

/** Bandeau du guide pas à pas : seulement dans SA campagne d'essai. */
export function bacBanner(ctx) {
  const b = bacDe(ctx.campaign?.settings);
  if (!b || b.owner !== ctx.me?.id) return '';
  const a = avancement(b);
  if (a.fini) return '';
  const e = a.courante;
  const cibles = store.use(ME, { ttl: 60000 }).data?.sandbox?.cibles || null;
  const titre = t('bac.banner.title', { n: a.faites + 1, total: a.total });
  const ici = surPlace(ctx, e, cibles);
  const lien = cibleHref(ctx, e, cibles);
  let acts;
  if (e.id === 'fin') {
    acts = `<button type="button" class="btn tb-btn" data-a="bac-del">${icon('trash')}<span>${th('bac.del.btn')}</span></button>
      <button type="button" class="btn tb-btn tb-main" data-a="bac-done" data-step="fin">${icon('check')}<span>${th('bac.banner.keep')}</span></button>`;
  } else {
    acts = `${lien && !ici ? `<a class="btn tb-btn" data-key="bac-go" href="${esc(lien)}">${icon('right')}<span>${th('bac.banner.go')}</span></a>` : ''}
      <button type="button" class="btn tb-btn tb-main" data-a="bac-done" data-step="${esc(e.id)}">${icon('check')}<span>${th('bac.banner.done')}</span></button>`;
  }
  const points = `<ol class="bac-dots" aria-label="${esc(t('bac.banner.progress', { n: a.faites, total: a.total }))}">${a.etapes.map((x) => `<li class="${x.fait ? 'on' : x.id === e.id ? 'cur' : ''}"><span class="sr">${th(`bac.step.${x.id}`)}${x.fait ? ` (${th('bac.banner.doneMark')})` : ''}</span></li>`).join('')}</ol>`;
  return `<section class="tb-turn bac-guide" data-key="bac-guide" data-step="${esc(e.id)}" aria-labelledby="bac-guide-t">
    <div class="tb-txt">${icon('tour')}<b id="bac-guide-t">${esc(titre)} · ${th(`bac.step.${e.id}`)}</b>${points}<span>${ici ? `${th('bac.banner.here')} ` : ''}${th(`bac.do.${a.role}.${e.id}`)}</span></div>
    <div class="tb-acts">${acts}</div></section>`;
}

/** Branche le bandeau du guide sur la coquille, devant le bandeau de tour (appelé une fois par le noyau). */
export function installerGuideBac() {
  const avant = shellHooks.banner;
  shellHooks.banner = (ctx) => {
    let g = '';
    try { g = bacBanner(ctx); } catch (e) { console.error(e); }
    return g + (avant ? avant(ctx) || '' : '');
  };
}

// ------------------------------------------------------------ gestes

registerGlobalActions({
  'bac-open': async (el) => {
    const role = el.dataset.role === 'gm' ? 'gm' : 'player';
    el.disabled = true;
    try {
      const r = await api.post(ME, { role }, { queue: false });
      store.invalidate(LISTE, { exact: true });
      store.invalidate(ME, { exact: true });
      announce(t('bac.open.done')); // le bandeau du guide dit le reste (pas de message : rien à annuler ici)
      go(href({ cid: r.campaignId }));
    } catch (e) {
      // déjà une campagne d'essai (un autre onglet) : on y va
      const deja = e.data?.error?.campaignId;
      if (e.code === 'sandbox_exists' && deja) { store.invalidate(LISTE, { exact: true }); go(href({ cid: deja })); return; }
      toast(e.message, { type: 'error' });
    } finally { el.disabled = false; }
  },
  'bac-del': async (el, ctx) => {
    if (!(await confirm(t('bac.del.confirm'), { title: t('bac.del.title'), ok: t('bac.del.ok'), danger: true }))) return;
    try {
      await api.del(ME, { queue: false });
      toast(t('bac.del.done'), { type: 'ok' });
      store.invalidate(LISTE, { exact: true });
      store.invalidate(ME, { exact: true });
      if (ctx?.cid && bacDe(ctx.campaign?.settings)) go('#/campaigns');
    } catch (e) { toast(e.message, { type: 'error' }); }
  },
  'bac-done': async (el, ctx) => {
    const b = bacDe(ctx?.campaign?.settings);
    if (!b || !ctx.cid) return;
    const fait = [...(b.fait || []), el.dataset.step];
    el.disabled = true;
    try {
      await api.put(`/api/campaigns/${ctx.cid}/sandbox`, { fait }, { queue: false });
      store.invalidate(`/api/campaigns/${ctx.cid}`, { exact: true });
      store.invalidate(ME, { exact: true });
      store.invalidate(LISTE, { exact: true });
    } catch (e) { toast(e.message, { type: 'error' }); el.disabled = false; }
  },
});

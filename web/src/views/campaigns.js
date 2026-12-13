/* Choix de la campagne (le « hall de la guilde »). 2.6 (A13 + A8) : « Créer ma campagne » pour un compte qui en a le
   droit, campagnes archivées rangées à part (lecture seule). 3.2 (VP44) : chaque carte porte data-vt="camp-<id>", comme la
   couverture de la campagne (views/_couverture.js) : la carte vole jusqu'à la couverture pendant le voyage. 3.2 (UX7) :
   la campagne d'essai du compte est rangée à part, avec l'offre « Essayer sans risque » (views/_bac.js). 4.0
   (table-joueurs) : « Créer une campagne entre joueurs » (views/_table-joueurs.js), même droit.
   4.0.2 (accueil-campagnes) : l'écran est habillé (views/_hall.js, styles/hall.css) : en-tête qui salue selon l'heure,
   une carte illustrée par campagne (couverture, mes personnages, la table, la prochaine session), dans l'ordre de
   GET /api/me/hall (en direct, puis la prochaine session, puis l'activité) ; un compte sans campagne voit ce qu'est le
   Grimoire et ses deux chemins ; « Une autre table » regroupe créer et rejoindre, à côté de la campagne d'essai ; les
   réglages et la déconnexion passent en pied de page, discrets. */
import { createButton } from './_campagnes.js';
import { signOut } from '../core/app.js';
import { noticeHtml } from '../core/notices.js';
import { bacHall, sansBac } from './_bac.js'; // 3.2 (lot 10, UX7)
import { entreJoueursButton } from './_table-joueurs.js'; // 4.0 (table-joueurs) : « Créer une campagne entre joueurs »
import { HALL, enTeteHtml, carteHtml, carteAttenteHtml, videHtml, rejoindre } from './_hall.js'; // 4.0.2 (accueil-campagnes)

/** Les campagnes actives dans l'ordre du serveur (celles qu'il ne connaît pas encore, à la fin), avec leur résumé. */
function ordonner(actives, items) {
  const l = items || [];
  const rang = new Map(l.map((h, i) => [h.id, i]));
  return actives.map((c, i) => ({ c, h: rang.has(c.id) ? l[rang.get(c.id)] : null, r: rang.has(c.id) ? rang.get(c.id) : 1e6 + i }))
    .sort((a, b) => a.r - b.r);
}

export default {
  id: 'campaigns', scope: 'global', layout: 'bare', title: 'nav.campaigns',
  render(ctx) {
    const { th, esc, icon, t } = ctx;
    const q = ctx.use('/api/campaigns');
    const hq = ctx.use(HALL, { ttl: 30000 });
    const name = ctx.me?.displayName || ctx.me?.username || '';
    const tout = q.data?.items || [];
    const list = sansBac(tout);
    const actives = list.filter((c) => !c.archivedAt);
    const archived = list.filter((c) => c.archivedAt);
    const rangees = ordonner(actives, hq.data?.items);
    const duJour = rangees.filter((x) => x.h).map((x) => ({ ...x.h, name: x.c.name }));
    const creer = ctx.me?.isAdmin ? `<a class="btn" href="#/settings/admin?new=campaign" data-key="hl-creer">${icon('castle')}<span>${th('camp.create')}</span></a>` : createButton(ctx, 'btn');
    const entre = entreJoueursButton(ctx, 'btn');
    // sans campagne : « Créer une campagne » est le bouton plein de l'écran (s'il est permis), sinon l'essai
    const creerVide = ctx.me?.isAdmin ? creer.replace('class="btn"', 'class="btn primary"') : createButton(ctx, 'btn primary');
    let body;
    if (q.loading && !q.data) body = `<div class="clist" data-key="hl-liste">${carteAttenteHtml(1)}${carteAttenteHtml(2)}</div>`;
    else if (q.error && !q.data) body = `<div class="card" data-key="hl-erreur"><p class="bad">${esc(q.error.message)}</p><button type="button" class="btn" data-a="camp-retry">${th('ui.retry')}</button></div>`;
    else {
      // le résumé de l'accueil arrive avec la liste (attente du premier écran) ; sinon des cartes d'attente de même
      // couverture, puis les cartes ; s'il manque (erreur), des cartes simples : sceau, nom, la table
      const attente = hq.loading && !hq.data && !hq.error;
      const cartes = attente ? actives.slice(0, 4).map((c, i) => carteAttenteHtml(i + 1)).join('') : rangees.map((x) => carteHtml(ctx, x.c, x.h)).join('');
      body = actives.length ? `<div class="clist" data-key="hl-liste">${cartes}</div>` : videHtml(ctx, `${creerVide}${entre}`);
      if (archived.length) body += `<details class="cv-archlist" data-key="cv-arch"${actives.length ? '' : ' open'}><summary>${th('cv.list.archived', { n: archived.length })}</summary><div class="clist">${archived.map((c) => carteHtml(ctx, c, null)).join('')}</div></details>`;
      if (actives.length) {
        const autres = `${creer}${entre}<button type="button" class="btn" data-a="hl-join-open" data-key="hl-join-open">${icon('link')}<span>${th('hl.join.open')}</span></button>`;
        body += `<div class="hl-suite" data-key="hl-suite"><section class="card hl-autre" data-key="hl-autre" aria-labelledby="hl-autre-t"><h2 id="hl-autre-t">${th('hl.more.title')}</h2><p>${th(creer || entre ? 'hl.more.text' : 'hl.more.join')}</p><div class="hl-boutons">${autres}</div></section>${bacHall(ctx, tout, { seul: false })}</div>`;
      } else body += bacHall(ctx, tout, { seul: true, plein: !creerVide });
    }
    // message à tous (2.7, A7) : cet écran sans en-tête le montre lui-même
    const notice = noticeHtml(ctx);
    return `<div class="auth wide-auth hl">${notice ? `<div class="gdg-notices" data-key="notices">${notice}</div>` : ''}${enTeteHtml(ctx, name, duJour, { vide: !!q.data && !actives.length })}${body}
      <nav class="hl-compte" data-key="hl-compte" aria-label="${esc(t('hl.account'))}"><a class="btn ghost sm" href="#/settings">${icon('gear')}<span>${th('nav.settings')}</span></a>
      <button type="button" class="btn ghost sm" data-a="camp-logout">${icon('logout')}<span>${th('auth.logout')}</span></button></nav></div>`;
  },
  actions: {
    'camp-retry': (el, ctx) => { ctx.store.invalidate('/api/campaigns'); ctx.store.invalidate(HALL, { exact: true }); },
    'camp-logout': () => signOut(),
  },
  forms: {
    // état vide : « Rejoindre » avec le lien ou le code collé (le compte connecté rejoint la campagne)
    'hl-join': async (form, ctx, values) => { if (await rejoindre(values?.lien)) form.reset(); },
  },
};

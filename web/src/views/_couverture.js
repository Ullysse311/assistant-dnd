/* Couverture de campagne (3.2, lot 9, VP10, chantier couverture-livre) : l'en-tête de l'accueil d'une campagne prend
   l'allure d'une couverture de livre : titre, carte de région ou illustration publiée en fond, compte à rebours de la
   prochaine session, derniers événements en frise, citation publiée. Tout vient de GET …/couverture (services/couverture.js :
   seulement ce qui est publié à la table, même pour le MJ). Les boutons de l'en-tête (Personnaliser…) et les modules du
   tableau de bord restent en dessous, à portée. Le compte à rebours se met à jour chaque demi-minute sans redessiner
   l'écran. La citation est gardée sur l'appareil pour le chargement suivant (VP44, amorce de scripts/decoupage.mjs). */
import { compteRebours } from '../../../shared/couverture.js';
import { themeInfo } from '../core/theme.js';
import { emblem } from '../core/icons.js';
import { views } from '../core/app.js';
import { tenueLigne } from './_table-joueurs.js'; // 4.0 (table-joueurs)

const EVENT_ICON = { loot: 'coin', kill: 'sword', quote: 'chat', clue: 'search', npc: 'user', place: 'map', death: 'x', level: 'star', rest: 'moon', session: 'campfire' };
export const CITATION_KEY = 'gdg.citation';

export const couvKey = (ctx) => ctx.path('/couverture');

/** Texte du compte à rebours (sans HTML). */
export function reboursTexte(t, soiree, { now = Date.now(), today = '' } = {}) {
  const c = compteRebours(soiree, { now, today });
  switch (c.etat) {
    case 'jours': return soiree?.time && c.jours < 7 ? t('couv.cd.daysHours', { d: c.jours, h: c.heures }) : t('couv.cd.days', { n: c.jours });
    case 'heures': return c.heures ? t('couv.cd.hours', { h: c.heures, m: c.minutes }) : t('couv.cd.minutes', { n: c.minutes });
    case 'maintenant': return t('couv.cd.now');
    case 'aujourdhui': return t('couv.cd.today');
    default: return '';
  }
}

/** Garde la citation de la campagne sur l'appareil (montrée par l'amorce si le chargement suivant traîne). */
function retenirCitation(t, cid, citation) {
  try {
    // q : la citation déjà mise entre guillemets de la langue (l'amorce n'a pas les textes)
    const v = citation ? JSON.stringify({ cid, q: t('couv.quote', { text: citation.text }), author: citation.author || '' }) : null;
    if (v === localStorage.getItem(CITATION_KEY)) return;
    if (v) localStorage.setItem(CITATION_KEY, v); else localStorage.removeItem(CITATION_KEY);
  } catch (e) { /* stockage indisponible */ }
}

let tic = null;
/** Compte à rebours vivant : une écriture de texte toutes les 30 s tant qu'une couverture est affichée. */
function animerRebours(t, today) {
  if (tic || typeof document === 'undefined') return;
  tic = setInterval(() => {
    const el = document.querySelector('.couv [data-rebours]');
    if (!el) { clearInterval(tic); tic = null; return; }
    try {
      const s = JSON.parse(el.dataset.rebours);
      const txt = reboursTexte(t, s, { today });
      if (txt && el.textContent !== txt) el.textContent = txt;
    } catch (e) { /* attribut illisible : le prochain rendu le refera */ }
  }, 30000);
}

/* .couv-m : texte écrit par les membres (titres, lignes du fil, citation), une donnée affichée telle quelle dans sa
   langue : les contrôles « aucun mot français » des tests en anglais l'écartent comme .prose. */
function prochaineHtml(ctx, b) {
  const { th, esc, icon } = ctx;
  if (b.enCours) {
    const href = views.has('session') ? ctx.href({ cid: ctx.cid, view: 'session' }) : '';
    return `<div class="couv-next couv-live" data-key="couv-next"><span class="couv-next-k c-sc">${th('couv.live')}</span>
      <b class="couv-next-v couv-m">${esc(b.enCours.title || '')}</b>${href && ctx.role !== 'guest' ? `<a class="btn sm" href="${esc(href)}">${icon('campfire')}<span>${th('couv.live.open')}</span></a>` : ''}</div>`;
  }
  const p = b.prochaine;
  if (!p) return `<div class="couv-next couv-none" data-key="couv-next"><span class="couv-next-k c-sc">${th('couv.next')}</span><span class="couv-next-w">${th(ctx.role === 'gm' ? 'couv.next.noneGm' : ctx.campaign?.tenue?.joueurs ? 'tj2.couv.next.none' : 'couv.next.none')}</span></div>`;
  const when = p.time ? ctx.t('couv.next.at', { date: ctx.fmtDate(p.date + 'T12:00:00', 'long'), time: p.time }) : ctx.fmtDate(p.date + 'T12:00:00', 'long');
  const txt = reboursTexte(ctx.t, p, { today: b.today });
  return `<div class="couv-next" data-key="couv-next" role="group" aria-labelledby="couv-next-k"><span class="couv-next-k c-sc" id="couv-next-k">${th('couv.next')}</span>
    <b class="couv-next-v c-grave" data-rebours="${esc(JSON.stringify({ at: p.at, date: p.date, time: p.time }))}">${esc(txt)}</b>
    <span class="couv-next-w"><span class="couv-next-t couv-m">${esc(p.title)}</span> · <time datetime="${esc(p.at)}">${esc(when)}</time></span></div>`;
}

function friseHtml(ctx, b) {
  const { th, esc, icon } = ctx;
  const items = b.frise || [];
  const book = views.has('livre') ? `<a class="btn ghost sm couv-book" href="${esc(ctx.href({ cid: ctx.cid, view: 'livre' }))}">${icon('scroll')}<span>${th('couv.book')}</span></a>` : '';
  return `<section class="couv-frise-w" data-key="couv-frise" aria-labelledby="couv-frise-h"><div class="couv-frise-h"><h2 id="couv-frise-h" class="c-sc">${th('couv.frise')}</h2>${book}</div>
    ${items.length ? `<ol class="couv-frise" tabindex="0" aria-labelledby="couv-frise-h">${items.map((x) => `<li data-key="couvf-${esc(x.id)}">${icon(EVENT_ICON[x.kind] || 'feather')}<span class="couv-frise-t couv-m">${esc(x.text)}</span><time datetime="${esc(x.at)}">${esc(ctx.fmtRel(x.at))}</time></li>`).join('')}</ol>`
      : `<p class="couv-frise-none">${th('couv.frise.none')}</p>`}</section>`;
}

/**
 * En-tête « couverture » de l'accueil. sous : sous-titre (nom du personnage, salut du thème) ; boutons : HTML des boutons
 * de l'en-tête (Personnaliser, vues…), gardés tels quels.
 */
export function couvertureHtml(ctx, { sous = '', greet = '', boutons = '' } = {}) {
  const { esc, th } = ctx;
  const q = ctx.use(couvKey(ctx), { ttl: 60000 });
  const b = q.data || {};
  const name = b.name || ctx.campaign?.name || '';
  const tj = tenueLigne(ctx); // 4.0 (table-joueurs) : tenue par les joueurs, MJ hors Grimoire
  if (q.data) { retenirCitation(ctx.t, ctx.cid, b.citation); if (b.prochaine) animerRebours(ctx.t, b.today); }
  const fond = b.fond?.assetId ? `<img class="couv-img" src="${esc(ctx.path('/assets/' + b.fond.assetId))}" alt="" decoding="async" data-fond="${esc(b.fond.entryId)}">` : emblem(themeInfo(ctx.theme).motif, 'xl');
  const cit = b.citation ? `<blockquote class="couv-cit couv-m"><p>${th('couv.quote', { text: b.citation.text })}</p>${b.citation.author ? `<footer>${esc(b.citation.author)}</footer>` : ''}</blockquote>` : '';
  const body = q.loading && !q.data ? `<span class="skel" style="width:60%"></span>` : `${prochaineHtml(ctx, b)}${friseHtml(ctx, b)}`;
  return `<header class="view-h couv${b.fond ? ' couv-a-fond' : ''}" data-key="head" data-vt="camp-${esc(ctx.cid)}" aria-label="${th('couv.label')}">
    <div class="couv-fond" aria-hidden="true">${fond}</div>
    <div class="couv-tete"><div class="couv-titre"><p class="couv-k c-sc">${esc(sous || ctx.t('couv.kicker'))}</p><h1>${esc(name)}</h1>${greet ? `<p class="greet">${esc(greet)}</p>` : ''}${tj ? `<p class="greet couv-tenue" data-key="couv-tenue">${esc(tj)}</p>` : ''}${cit}</div>
      ${boutons ? `<div class="row couv-btns">${boutons}</div>` : ''}</div>
    <div class="couv-bas">${body}</div></header>`;
}

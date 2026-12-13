/* Couverture de campagne (3.2, lot 9, VP10, chantier couverture-livre ; 4.0 premium, chantier premium-ecrans) : l'accueil
   d'une campagne (« Ce soir ») : titre de la campagne en serif et citation publiée, puis la carte héroïque (la carte du
   monde dessinée par le moteur des cartes, cadrée sur la compagnie, ou l'illustration publiée : _soir-heros.js) et son
   panneau givré (session en cours et ses gestes, sinon compte à rebours de la prochaine session), puis les derniers
   événements et la colonne des cartes du moment (sondage, absences…). Tout vient de GET …/couverture
   (services/couverture.js : seulement ce qui est publié à la table, même pour le MJ). Les boutons de l'en-tête
   (Personnaliser…) restent dans l'en-tête. Le compte à rebours se met à jour chaque demi-minute sans redessiner
   l'écran. La citation est gardée sur l'appareil pour le chargement suivant (VP44, amorce de scripts/decoupage.mjs). */
import { compteRebours } from '../../../shared/couverture.js';
import { portraitHtml as corePortrait } from '../core/portrait.js';
import { carteHeros, cartesEnRoute } from './_soir-heros.js'; // 4.0 premium : carte héroïque dessinée par le moteur des cartes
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

/** Portraits des personnages présents à la session en cours (quatre au plus, puis « +n »). */
function presentsHtml(ctx, list) {
  if (!list?.length) return '';
  const vus = list.slice(0, 4);
  const noms = list.map((c) => c.name).join(', ');
  return `<span class="couv-presents" role="img" aria-label="${ctx.esc(ctx.t('pe.live.present', { names: noms }))}">${vus.map((c) => corePortrait(c, { taille: 's', cid: ctx.cid, cadre: false })).join('')}${list.length > vus.length ? `<b class="couv-presents-n">+${list.length - vus.length}</b>` : ''}</span>`;
}

/**
 * Panneau givré posé sur la carte héroïque (4.0 premium) : la session en cours (statut, titre, gestes : ceux de la carte
 * « Une session est en cours », d'où data-key="sv-moment"), sinon le compte à rebours de la prochaine session, sinon
 * « aucune session planifiée ». live : session en cours vue par l'accueil (_soiree-mode.js liveHeros), sinon celle publiée.
 */
function prochaineHtml(ctx, b, live) {
  const { th, esc, icon } = ctx;
  const ouvrir = views.has('session') && ctx.role !== 'guest' ? `<a class="btn couv-ouvrir" href="${esc(ctx.href({ cid: ctx.cid, view: 'session' }))}">${icon('campfire')}<span>${th('couv.live.open')}</span></a>` : '';
  if (live) {
    const depuis = live.depuis ? ctx.fmtDate(live.depuis, 'time') : '';
    return `<section class="couv-next couv-live" data-key="sv-moment" aria-labelledby="sv-moment-h"><div class="couv-next-tete"><p class="couv-next-k couv-etat${live.pause ? ' couv-pause' : ''}"><span class="couv-point" aria-hidden="true"></span><span>${th('couv.live')}</span>${depuis ? `<span class="couv-depuis">${th(live.pause ? 'pe.live.paused' : 'pe.live.since', { t: depuis })}</span>` : ''}</p>${ouvrir.replace('class="btn couv-ouvrir"', 'class="couv-ouvrir couv-lien"')}</div>
      <h2 class="couv-next-v couv-m" id="sv-moment-h">${esc(live.titre || '')}</h2>${live.texte ? `<p class="couv-next-w">${live.texte}</p>` : ''}
      <div class="couv-actes sv-gmbtns">${live.actions}${presentsHtml(ctx, live.presents)}</div></section>`;
  }
  if (b.enCours) {
    return `<section class="couv-next couv-live" data-key="couv-next" aria-labelledby="couv-next-h"><p class="couv-next-k couv-etat"><span class="couv-point" aria-hidden="true"></span><span>${th('couv.live')}</span></p>
      <h2 class="couv-next-v couv-m" id="couv-next-h">${esc(b.enCours.title || '')}</h2>${ouvrir ? `<div class="couv-actes">${ouvrir.replace('class="btn couv-ouvrir"', 'class="btn primary couv-ouvrir"')}</div>` : ''}</section>`;
  }
  const p = b.prochaine;
  if (!p) return `<section class="couv-next couv-none" data-key="couv-next" aria-labelledby="couv-next-k"><p class="couv-next-k" id="couv-next-k">${th('couv.next')}</p><p class="couv-next-w">${th(ctx.role === 'gm' ? 'couv.next.noneGm' : ctx.campaign?.tenue?.joueurs ? 'tj2.couv.next.none' : 'couv.next.none')}</p></section>`;
  const when = p.time ? ctx.t('couv.next.at', { date: ctx.fmtDate(p.date + 'T12:00:00', 'long'), time: p.time }) : ctx.fmtDate(p.date + 'T12:00:00', 'long');
  const txt = reboursTexte(ctx.t, p, { today: b.today });
  return `<section class="couv-next" data-key="couv-next" aria-labelledby="couv-next-k"><p class="couv-next-k" id="couv-next-k">${th('couv.next')}</p>
    <h2 class="couv-next-v" data-rebours="${esc(JSON.stringify({ at: p.at, date: p.date, time: p.time }))}">${esc(txt)}</h2>
    <p class="couv-next-w"><span class="couv-next-t couv-m">${esc(p.title)}</span> · <time datetime="${esc(p.at)}">${esc(when)}</time></p></section>`;
}

/** Derniers événements publiés (lignes du fil, sessions), du plus récent au plus ancien, et le livre de la campagne. */
function friseHtml(ctx, b) {
  const { th, esc, icon } = ctx;
  const items = [...(b.frise || [])].reverse();
  const book = views.has('livre') ? `<a class="couv-book" href="${esc(ctx.href({ cid: ctx.cid, view: 'livre' }))}">${icon('scroll')}<span>${th('couv.book')}</span></a>` : '';
  return `<section class="couv-frise-w" data-key="couv-frise" aria-labelledby="couv-frise-h"><div class="couv-frise-h"><h2 id="couv-frise-h">${th('couv.frise')}</h2>${book}</div>
    ${items.length ? `<ol class="couv-frise" aria-labelledby="couv-frise-h">${items.map((x) => `<li data-key="couvf-${esc(x.id)}" data-genre="${esc(x.kind || 'note')}"><span class="couv-frise-ic" aria-hidden="true">${icon(EVENT_ICON[x.kind] || 'feather')}</span><span class="couv-frise-t couv-m">${esc(x.text)}</span><time datetime="${esc(x.at)}">${esc(ctx.fmtRel(x.at))}</time></li>`).join('')}</ol>`
      : `<p class="couv-frise-none">${th('couv.frise.none')}</p>`}</section>`;
}

/** Repère de la compagnie posé sur la carte (bulle, tige, pied à la couleur de la marque). */
function repereHtml(ctx) {
  const moi = ctx.character;
  return `<span class="couv-repere" aria-hidden="true"><span class="couv-bulle">${moi ? corePortrait(moi, { taille: 's', cid: ctx.cid, cadre: false }) : ''}<span>${ctx.th('pe.heros.party')}</span></span><span class="couv-tige"></span><span class="couv-pied"></span></span>`;
}

/**
 * revue-ecrans : l'accueil attend-il encore sa couverture ou la liste des cartes ? Tant que oui, il ne montre que l'en-tête
 * et le squelette du panneau : le reste (derniers événements, colonne, modules du tableau de bord) arrive d'un bloc, sans
 * rien pousser (saut de mise en page au premier affichage).
 */
export function couvEnAttente(ctx) {
  const q = ctx.use(couvKey(ctx), { ttl: 60000 });
  return (q.loading && !q.data) || (!!q.data && cartesEnRoute(ctx, q.data));
}

/**
 * Accueil « couverture » (4.0 premium : titre en serif, citation, carte héroïque et panneau givré de la session, puis
 * derniers événements et colonne des cartes du moment). sous : sous-titre (nom du personnage) ; greet : salut ;
 * boutons : HTML des boutons de l'en-tête (Personnaliser, vues…), gardés tels quels ; live : session en cours vue par
 * l'accueil (_soiree-mode.js liveHeros) ; colonne : cartes posées à droite des derniers événements (sondage…).
 */
export function couvertureHtml(ctx, { sous = '', greet = '', boutons = '', live = null, colonne = '' } = {}) {
  const { esc, th, icon } = ctx;
  const q = ctx.use(couvKey(ctx), { ttl: 60000 });
  const b = q.data || {};
  const name = b.name || ctx.campaign?.name || '';
  const tj = tenueLigne(ctx); // 4.0 (table-joueurs) : tenue par les joueurs, MJ hors Grimoire
  if (q.data) { retenirCitation(ctx.t, ctx.cid, b.citation); if (b.prochaine) animerRebours(ctx.t, b.today); }
  const heros0 = q.data ? carteHeros(ctx, b) : null;
  // revue-ecrans : tant que la couverture ou la liste des cartes arrive, un seul état d'attente (squelette du panneau) et
  // rien dessous : la suite (derniers événements, colonne) arrive d'un coup, sans rien pousser (saut au premier affichage)
  const attente = couvEnAttente(ctx) || !!heros0?.liste;
  const carte = heros0?.liste ? null : heros0;
  const cit = b.citation ? `<blockquote class="couv-cit couv-m"><p>${th('couv.quote', { text: b.citation.text })}</p>${b.citation.author ? `<footer>${esc(b.citation.author)}</footer>` : ''}</blockquote>` : '';
  const panneau = attente ? `<section class="couv-next couv-attente" data-key="couv-next"><span class="skel" style="width:60%"></span><span class="skel" style="width:80%"></span></section>` : prochaineHtml(ctx, b, live);
  const lien = carte?.id && views.has('carte') ? `<a class="couv-carte-lien" href="${esc(ctx.href({ cid: ctx.cid, view: 'carte', id: carte.id }))}">${icon('map')}<span class="couv-m">${esc(carte.titre)}</span><span class="sr"> · ${th('pe.heros.open')}</span></a>` : '';
  const heros = carte
    ? `<section class="couv-heros${carte.image ? ' couv-heros-img' : ''}${carte.attente ? ' couv-heros-attente' : ''}" data-key="couv-heros" aria-label="${th('pe.heros.label')}"${carte.style ? ` style="${carte.style}"` : ''}>
        <div class="couv-fond couv-m" aria-hidden="true">${carte.html}${carte.compagnie && !carte.attente ? repereHtml(ctx) : ''}</div>${lien}${panneau}</section>`
    : `<section class="couv-heros couv-heros-vide" data-key="couv-heros" aria-label="${th('pe.heros.label')}">${panneau}</section>`;
  // data-vt sur tout l'accueil : la carte de la campagne du hall s'y transforme (transition de voyage, core/app.js)
  return `<div class="couv${b.fond || carte ? ' couv-a-fond' : ''}" data-key="couv" data-vt="camp-${esc(ctx.cid)}">
    <header class="view-h couv-tete" data-key="head" aria-label="${th('couv.label')}">
      <div class="couv-titre"><p class="couv-k">${esc(sous || ctx.t('couv.kicker'))}</p><h1>${esc(name)}</h1>${greet ? `<p class="greet">${esc(greet)}</p>` : ''}${tj ? `<p class="greet couv-tenue" data-key="couv-tenue">${esc(tj)}</p>` : ''}${cit}</div>
      ${boutons ? `<div class="row couv-btns">${boutons}</div>` : ''}</header>
    ${heros}
    ${attente ? '' : `<div class="couv-suite${colonne.trim() ? '' : ' couv-suite-seule'}">${friseHtml(ctx, b)}${colonne.trim() ? `<div class="couv-col stack" data-key="couv-col">${colonne}</div>` : ''}</div>`}</div>`;
}

/* Écran de table : document montré en grand, avec sa matière (4.0, lot E, chantier immersion-scenes). Fichier « _ ».
   Lettre, carte au trésor, avis de recherche, portrait d'un PNJ, vue d'un lieu (shared/immersion.js docForme) : papier,
   bords déchirés (clipDechire, reproductibles), sceau de cire pour une lettre ; tout vient des jetons de l'apparence
   (feuille document-grand.css : --doc-*). Le texte est du vrai texte (sélectionnable, lu par les lecteurs d'écran),
   jamais une image de texte ; il est mis à l'échelle de l'écran (lisible à 3 m) selon sa longueur.
   Entrée soignée, une fois par document et par écran : le document se pose (léger angle, pose()), le sceau se brise ;
   chaque morceau d'une lettre en morceaux qui arrive se recolle aux autres (services/morceaux.js pourEcran). Animations
   réduites (appareil ou appli) ou mouvements coupés par la campagne : simple fondu, sceau déjà brisé. */
import { docForme, scellee, clipDechire, pose, mouvementsPermis } from '../../../shared/immersion.js';
import { motionLevel } from '../core/theme.js';
import { esc } from '../core/util.js';
import { t, th } from '../core/i18n.js';
import { icon } from '../core/icons.js';

const VUS_KEY = 'gdg.dg.vus';
// décision prise au premier rendu de chaque document sur cette page : une entrée animée ne se rejoue pas à chaque relecture
const decides = new Map();
function vus() { try { return new Set(JSON.parse(sessionStorage.getItem(VUS_KEY) || '[]')); } catch (e) { return new Set(); } }
function noterVu(key) {
  try {
    const v = [...vus(), key].slice(-60);
    sessionStorage.setItem(VUS_KEY, JSON.stringify(v));
  } catch (e) { /* stockage refusé : l'entrée se rejouera au prochain chargement */ }
}
/** Première fois que cet écran montre ce document (ou ce morceau) ? Décidé une fois par page. */
function premiere(key) {
  if (decides.has(key)) return decides.get(key);
  const neuf = !vus().has(key);
  decides.set(key, neuf);
  if (neuf) noterVu(key);
  return neuf;
}

const KICKER = { lettre: 'imm.doc.lettre', carte: 'imm.doc.carte', affiche: 'imm.doc.affiche', portrait: 'imm.doc.portrait', vue: 'imm.doc.vue' };
const ICONE = { handout: 'scroll', place: 'pin', npc: 'user' };
/** Taille du texte selon sa longueur (court : plus grand ; long : deux colonnes sur grand écran). */
const longueur = (n) => (n <= 280 ? 'dg-court' : n <= 700 ? 'dg-moyen' : 'dg-long');

/** Sceau de cire en deux moitiés (dessin seulement : la couleur vient de --doc-cire). */
const sceau = (brise, joue) => `<span class="dg-sceau${brise ? ' dg-brise' : ''}${joue ? ' dg-brise-joue' : ''}" aria-hidden="true"><svg viewBox="0 0 100 100" focusable="false">
  <g class="dg-sceau-g"><path class="dg-cire" d="M50 6c-8 0-12 6-20 7S12 18 10 27s4 15 2 23-6 15-2 23 12 10 18 14 12 8 22 7V6z"/><path class="dg-empreinte" d="M50 28a22 22 0 0 0 0 44"/></g>
  <g class="dg-sceau-d"><path class="dg-cire" d="M50 6c8 0 12 6 20 7s18 5 20 14-4 15-2 23 6 15 2 23-12 10-18 14-12 8-22 7V6z"/><path class="dg-empreinte" d="M50 28a22 22 0 0 1 0 44"/></g>
  <path class="dg-faille" d="M50 4l-4 18 6 12-5 16 6 14-4 18 2 14"/></svg></span>`;

/**
 * Document montré en grand (lettre, carte, affiche, portrait, vue) ; '' pour ce qui n'est pas un document (carte de
 * combat, carte révélée : views/tv.js revealedHtml). r : document révélé ou montré (state.revealed) ; s : état de l'écran.
 * @param {any} ctx @param {any} r @param {any} [s]
 */
export function docGrandHtml(ctx, r, s = null) {
  const forme = docForme(r);
  if (!forme) return '';
  const mv = mouvementsPermis({ motion: motionLevel(), tv: true, campagne: { tvMouvement: s?.immersion?.mouvement !== false } });
  const key = `${r.id}:${r.revealedAt || ''}`;
  const neuf = premiere(`doc:${r.id}`);
  const entre = neuf && premiere(`entre:${key}`);
  const p = pose(r.id);
  const body = String(r.body || '').trim();
  const texte = (txt, max = 1200) => (txt ? `<div class="dg-texte prose ${longueur(Math.min(txt.length, max))}">${ctx.md(txt.slice(0, max))}</div>` : '');
  const img = r.image ? `<img class="dg-img" src="${esc(r.image)}" alt="${esc(r.title)}" decoding="async">` : '';
  let inner = '';
  if (forme === 'lettre' && r.morceaux?.n > 1) {
    const m = r.morceaux;
    const recolle = m.last >= 0 && premiere(`morceau:${r.id}:${m.last}:${m.parts.filter(Boolean).length}`);
    const recus = m.parts.filter((x) => x != null).length;
    inner = `<h3 class="dg-titre">${esc(r.title)}</h3><p class="dg-note">${th('imm.doc.pieces', { n: recus, of: m.n })}</p>
      <ol class="dg-morceaux ${longueur(m.parts.join('').length)}">${m.parts.map((x, i) => (x == null
    ? `<li class="dg-morceau dg-manque" data-key="dgm-${i}"><span>${th('imm.doc.missing')}</span></li>`
    : `<li class="dg-morceau${i === m.last && recolle && mv.entrees ? ' dg-rejoint' : ''}" data-key="dgm-${i}" style="clip-path:${clipDechire(`${r.id}:${i}`, { cotes: 'tb', amp: 3, k: 14 })}"><div class="prose">${ctx.md(x.slice(0, 600))}</div></li>`)).join('')}</ol>`;
  } else if (forme === 'lettre') inner = `<h3 class="dg-titre">${esc(r.title)}</h3>${img ? `<div class="dg-vignette">${img}</div>` : ''}${texte(body)}`;
  else if (forme === 'carte') inner = `${img}<h3 class="dg-titre dg-cartouche">${esc(r.title)}</h3>${body ? `<p class="dg-legende">${esc(body.slice(0, 140))}</p>` : ''}`;
  else if (forme === 'affiche') inner = `<h3 class="dg-titre dg-manchette">${esc(r.title)}</h3><div class="dg-cadre">${img}</div>${texte(body, 600)}`;
  else if (forme === 'portrait') inner = `<figure class="dg-portrait"><div class="dg-cadre">${img}</div><figcaption class="dg-plaque">${esc(r.title)}</figcaption></figure>${texte(body, 700)}`;
  else inner = `<figure class="dg-vue"><div class="dg-cadre">${img}</div><figcaption class="dg-titre">${esc(r.title)}</figcaption></figure>${texte(body, 700)}`;
  const dechire = forme === 'lettre' && !(r.morceaux?.n > 1) ? clipDechire(r.id, { cotes: 'tb', amp: 1.1, k: 22 }) : forme === 'affiche' ? clipDechire(r.id, { cotes: 'b', amp: 1.4, k: 16 }) : forme === 'carte' ? clipDechire(r.id, { cotes: 'tlbr', amp: 1, k: 16 }) : '';
  const seal = scellee(forme) && !(r.morceaux?.n > 1) ? sceau(true, entre && mv.entrees) : '';
  const [ic, k] = [ICONE[r.type] || 'scroll', KICKER[forme]];
  return `<section class="tv-panel tv-rev tv-rev-${esc(r.type)} dg-zone dg-zone-${forme}" aria-labelledby="dg-h" data-key="dg-${esc(r.id)}">
    <h2 id="dg-h">${icon(ic)}${th(k)}</h2>
    <div class="dg-table">
      <article class="dg-doc dg-${forme}${entre ? (mv.entrees ? ' dg-entre' : ' dg-fondu') : ''}" data-key="dgd-${esc(key)}" style="--dg-rot:${p.rot}deg;--dg-x:${p.x}px;--dg-y:${p.y}px">
        <div class="dg-feuille"${dechire ? ` style="clip-path:${dechire}"` : ''}>${inner}</div>${seal}
      </article>
    </div>
    ${entre && seal && mv.entrees ? `<p class="sr" aria-live="polite">${esc(t('imm.doc.sealSr'))}</p>` : ''}
  </section>`;
}

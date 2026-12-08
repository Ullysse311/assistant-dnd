/* Portrait et vitrine des écrans du chantier heros-prestige (3.1) : montée de niveau (VP22), stèle du Panthéon (VP24),
   vitrine (VP39), carte de héros (VP40).
   - portrait(perso, { taille, cadre, cid, alt, cls, src }) : même signature que portraitHtml de web/src/core/portrait.js
     (chantier fiche-sac-sorts, VP3). Ce module charge ce portrait par un import facultatif dès qu'il existe
     (chargerPortrait) ; d'ici là, un remplaçant minimal : la photo du personnage ou ses initiales, et le métal du cadre
     selon le niveau (bronze 1-4, argent 5-10, or 11-16, enluminé 17-20, comme cadreDuNiveau de VP3).
   - Cadres et auras gagnés (VP39) : dessins originaux, tracés ici (aucun motif repris d'ailleurs, rien de la marque de
     l'éditeur), posés autour du portrait ; aura : halo doux, immobile quand les animations sont réduites.
   - Titres : textes du catalogue (i18n hp.t.*) ou titre maison du MJ (titleText). */
import { esc, initials } from '../core/util.js';
import { lireVitrine, TITRE_MJ } from '../../../shared/prestige.js';

/** @type {any} */
let vrai = null; // module core/portrait.js (VP3) une fois chargé
/** @type {Promise<void>|null} */
let charge = null;
/**
 * Charge le portrait de VP3 s'il existe (module vide sinon) ; onReady est appelé une fois, s'il est arrivé.
 * @param {() => void} [onReady]
 */
export function chargerPortrait(onReady) {
  if (vrai) return Promise.resolve();
  if (!charge) {
    charge = import('../core/portrait.js?optionnel').then((m) => {
      if (typeof m?.portraitHtml === 'function') { vrai = m; onReady?.(); }
    }).catch(() => {});
  }
  return charge;
}

export const TAILLES = { xs: 28, s: 36, m: 52, l: 64, xl: 112 };
/** Métal du cadre selon le niveau (comme cadreDuNiveau de VP3). */
export function cadreDuNiveau(n) {
  const l = Number(n) || 1;
  return l >= 17 ? 'enlumine' : l >= 11 ? 'or' : l >= 5 ? 'argent' : 'bronze';
}

/**
 * Portrait d'un personnage (projection du serveur : id, name, level, portrait…). Une projection « nom seul » n'a ni
 * niveau ni classe : initiales, cadre de bronze.
 * @param {any} perso
 * @param {{ taille?: string, cadre?: boolean|string, cid?: string, alt?: string, cls?: string, src?: string }} [o]
 */
export function portrait(perso, { taille = 'm', cadre = true, cid = '', alt = '', cls = '', src = '' } = {}) {
  if (vrai) return vrai.portraitHtml(perso, { taille, cadre, cid, alt, cls, src });
  const px = TAILLES[taille] || TAILLES.m;
  const url = src || (perso?.portrait && cid ? `/api/campaigns/${encodeURIComponent(cid)}/assets/${encodeURIComponent(perso.portrait)}` : '');
  const metal = cadre === true ? cadreDuNiveau(perso?.level) : typeof cadre === 'string' ? cadre : '';
  const a11y = alt ? ` role="img" aria-label="${esc(alt)}"` : ' aria-hidden="true"';
  return `<span class="hr-pt hr-pt-${esc(taille)}${cls ? ` ${esc(cls)}` : ''}" style="--hr-pt:${px}px"${metal ? ` data-cadre="${esc(metal)}"` : ''}${perso?.level ? ` data-niveau="${Number(perso.level) || ''}"` : ''}${a11y}>`
    + (url ? `<img class="hr-pt-img" src="${esc(url)}" alt="" loading="lazy" decoding="async">` : `<span class="hr-pt-ini">${esc(initials(perso?.name || '?'))}</span>`)
    + '</span>';
}

// ------------------------------------------------------------ cadres gagnés (dessins originaux, boîte 0..100)
const r2 = (n) => Math.round(n * 10) / 10;
/** Un motif (chemin dessiné autour de (0,0), pointe vers le haut) répété n fois sur le cercle de rayon R. */
function autour(n, R, motif, { depart = 0 } = {}) {
  let d = '';
  for (let i = 0; i < n; i++) {
    const a = depart + (i * 2 * Math.PI) / n;
    const cx = 50 + Math.sin(a) * R, cy = 50 - Math.cos(a) * R;
    d += motif(cx, cy, a);
  }
  return d;
}
/** Point (x, y) tourné de a autour de (cx, cy). */
const tourne = (cx, cy, a, x, y) => [r2(cx + x * Math.cos(a) - y * Math.sin(a)), r2(cy + x * Math.sin(a) + y * Math.cos(a))];
const feuille = (L, W) => (cx, cy, a) => {
  const [x1, y1] = tourne(cx, cy, a, 0, -L / 2), [x2, y2] = tourne(cx, cy, a, 0, L / 2);
  const [c1x, c1y] = tourne(cx, cy, a, W, 0), [c2x, c2y] = tourne(cx, cy, a, -W, 0);
  return `M${x1} ${y1} Q${c1x} ${c1y} ${x2} ${y2} Q${c2x} ${c2y} ${x1} ${y1} Z`;
};
const pointe = (h, w) => (cx, cy, a) => {
  const [x1, y1] = tourne(cx, cy, a, -w, h / 2), [x2, y2] = tourne(cx, cy, a, w, h / 2), [x3, y3] = tourne(cx, cy, a, 0, -h / 2);
  return `M${x1} ${y1} L${x3} ${y3} L${x2} ${y2} Z`;
};
const etoile4 = (r) => (cx, cy) => `M${r2(cx)} ${r2(cy - r)} L${r2(cx + r * 0.28)} ${r2(cy - r * 0.28)} L${r2(cx + r)} ${r2(cy)} L${r2(cx + r * 0.28)} ${r2(cy + r * 0.28)} L${r2(cx)} ${r2(cy + r)} L${r2(cx - r * 0.28)} ${r2(cy + r * 0.28)} L${r2(cx - r)} ${r2(cy)} L${r2(cx - r * 0.28)} ${r2(cy - r * 0.28)} Z`;
const ecaille = (r) => (cx, cy, a) => {
  const [x1, y1] = tourne(cx, cy, a, -r, 0), [x2, y2] = tourne(cx, cy, a, r, 0), [c1x, c1y] = tourne(cx, cy, a, 0, -r * 1.6);
  return `M${x1} ${y1} Q${c1x} ${c1y} ${x2} ${y2} Z`;
};
const runeTrait = (cx, cy, a, i) => {
  // petits signes de trois traits, différents d'un rang à l'autre (aucun alphabet réel)
  const f = [[[-2, -3, 2, 3], [2, -3, 2, 3], [-2, 0, 2, -2]], [[0, -3, 0, 3], [-2, -1, 2, -3], [-2, 2, 2, 0]], [[-2, -3, -2, 3], [-2, -3, 2, 0], [2, 0, -2, 3]]][i % 3];
  return f.map(([a1, b1, a2, b2]) => { const [x1, y1] = tourne(cx, cy, a, a1, b1), [x2, y2] = tourne(cx, cy, a, a2, b2); return `M${x1} ${y1} L${x2} ${y2}`; }).join(' ');
};

/** Dessins des cadres gagnés : { anneau : épaisseur du cercle, plein : motifs remplis, trait : motifs tracés }. */
const CADRES = {
  lierre: () => ({ anneau: 1.4, plein: (() => { let d = ''; for (let i = 0; i < 16; i++) { const a = (i * Math.PI) / 8 + 0.1, o = i % 2 ? 1 : -1; d += feuille(9, 4.6)(50 + Math.sin(a) * (47 + o * 2.2), 50 - Math.cos(a) * (47 + o * 2.2), a + Math.PI / 2 + o * 0.75); } return d; })() }),
  lauriers: () => ({ anneau: 1.2, plein: [-1, 1].map((s) => { let d = ''; for (let i = 0; i < 8; i++) { const a = Math.PI + s * (0.28 + i * 0.33); for (const o of [1, -1]) d += feuille(10, 3.2)(50 + Math.sin(a) * (46 + o * 3), 50 - Math.cos(a) * (46 + o * 3), a + s * (Math.PI / 2 - o * 0.55)); } return d; }).join('') }),
  runes: () => ({ anneau: 3, trait: (() => { let d = ''; for (let i = 0; i < 12; i++) { const a = (i * Math.PI) / 6; d += runeTrait(50 + Math.sin(a) * 46.5, 50 - Math.cos(a) * 46.5, a, i) + ' '; } return d; })() }),
  astres: () => ({ anneau: 1.5, plein: autour(8, 47, etoile4(4.6)) + autour(8, 47, etoile4(2.2), { depart: Math.PI / 8 }) }),
  sceau: () => ({ anneau: 4, plein: autour(24, 48, (cx, cy) => `M${r2(cx - 2.4)} ${r2(cy)} A2.4 2.4 0 1 0 ${r2(cx + 2.4)} ${r2(cy)} A2.4 2.4 0 1 0 ${r2(cx - 2.4)} ${r2(cy)} Z`) }),
  ecailles: () => ({ anneau: 1.5, plein: autour(20, 47, ecaille(4.2)) }),
  crocs: () => ({ anneau: 2.5, plein: autour(16, 45.5, (cx, cy, a) => pointe(7, 2.2)(cx, cy, a + Math.PI)) }),
  boussole: () => ({ anneau: 2, plein: autour(4, 46, pointe(12, 3.5)) + autour(4, 47, pointe(7, 2.2), { depart: Math.PI / 4 }) }),
};
export const CADRES_IDS = Object.keys(CADRES);

/** Cadre gagné posé sur le portrait (SVG décoratif), ou '' pour un identifiant inconnu. */
export function cadreGagne(id) {
  const c = CADRES[id]?.();
  if (!c) return '';
  return `<svg class="hr-frame hr-frame-${esc(id)}" viewBox="-4 -4 108 108" aria-hidden="true" focusable="false">`
    + `<circle cx="50" cy="50" r="46" fill="none" stroke="currentColor" stroke-width="${c.anneau}"/>`
    + (c.plein ? `<path d="${c.plein}" fill="currentColor"/>` : '')
    + (c.trait ? `<path d="${c.trait}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>` : '')
    + '</svg>';
}

/** Texte d'un titre de la vitrine : catalogue (hp.t.<id>) ou titre maison du MJ. */
export function titreTexte(ctx, v) {
  if (!v?.title) return '';
  if (v.title.startsWith(TITRE_MJ)) return v.titleText || '';
  return ctx.t('hp.t.' + v.title);
}

/**
 * Portrait avec la vitrine du personnage (cadre gagné, aura) : pour la vitrine, la carte de héros, la stèle et la montée
 * de niveau. vitrine : celle de la projection (perso.vitrine), ou une autre (aperçu d'un choix).
 * @param {any} ctx @param {any} perso @param {{ taille?: string, vitrine?: any, cls?: string, alt?: string, cadre?: boolean|string }} [o]
 */
export function portraitVitrine(ctx, perso, { taille = 'l', vitrine, cls = '', alt = '', cadre = true } = {}) {
  const v = lireVitrine(vitrine === undefined ? perso?.vitrine : vitrine);
  const aura = v?.aura ? ` data-aura="${esc(v.aura)}"` : '';
  return `<span class="hr-vit${cls ? ` ${esc(cls)}` : ''}" style="--hr-pt:${TAILLES[taille] || TAILLES.l}px"${aura}>`
    + `${v?.aura ? '<span class="hr-aura" aria-hidden="true"></span>' : ''}${portrait(perso, { taille, cadre, cid: ctx.cid, alt })}${v?.frame ? cadreGagne(v.frame) : ''}</span>`;
}

/* 4.0 premium (chantier premium-ecrans) : la carte héroïque de l'accueil (« Ce soir »). La carte du monde à bord perdu,
   dessinée par le vrai moteur des cartes (mapSvg de _carte-render.js : encre de l'apparence, relief, noms de lieux),
   cadrée sur la position de la compagnie (carte de région, GET …/entries/:id/region).
   Ce qui se montre : seulement une carte publiée à toute la table (visibility « group »), toujours en vue des joueurs,
   même pour le MJ (la couverture peut passer à l'écran de table ou en partage d'écran) : données projetées sous le
   brouillard (projectMapData, projectRegion ; le serveur l'a déjà fait pour un joueur, on le refait pour le MJ, qui reçoit
   tout), dessin « player » (brouillard opaque, ni étiquettes ni symboles du MJ), position de la compagnie seulement sur
   une case révélée. Ordre : l'image publiée choisie par le serveur (couverture.fond, inchangé), sinon une carte de
   région (puis du monde) dessinée ; sans carte, rien (le panneau de la session reste, posé sur la page).
   Le cadrage se fait en CSS (styles/couverture.css : unités de conteneur, --ar, --n, --px, --py), sans mesure : la
   même carte se recadre au téléphone. Le dessin, coûteux sur une grande région, est calculé juste après le premier
   affichage puis gardé (carte, version, encre, langue) : l'accueil s'affiche sans l'attendre. */
import { app } from '../core/app.js';
import { mapSvg } from './_carte-render.js';
import { encreActive } from './_carte-encre.js';
import { projectMapData, decodeMap, hasGrid, cellCenter, UNKNOWN } from '../../../shared/mapdata.js';
import { regionOf, projectRegion } from '../../../shared/region.js';
import { niveauDe } from '../../../shared/atlas.js';

/** Cartes publiées lues pour la carte héroïque (seulement sans image de fond). */
const listeKey = (ctx) => ctx.path('/entries?type=map&visibility=group&limit=12');
const RANG = { region: 0, world: 1 };

/** Carte de région ou du monde publiée, avec une grille de terrains, la plus récente d'abord ; null sinon. */
export function choisirCarte(items) {
  const ok = (Array.isArray(items) ? items : []).filter((e) => e && e.visibility === 'group' && hasGrid(e.data) && !e.data.image
    && RANG[niveauDe(e.data)] !== undefined && /[pfhmws]/.test(String(e.data.grid.cells || '')));
  ok.sort((a, b) => RANG[niveauDe(a.data)] - RANG[niveauDe(b.data)] || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) || String(a.id).localeCompare(String(b.id)));
  return ok[0] || null;
}

const modeles = new Map(); // clé (id, version, date) → modèle projeté en vue des joueurs
/** Modèle de la carte tel que les joueurs la reçoivent (projection refaite : le MJ reçoit la carte entière). */
export function modeleJoueurs(entry) {
  if (!hasGrid(entry?.data)) return null;
  const k = `${entry.id}|${entry.version}|${entry.updatedAt}`;
  if (modeles.has(k)) return modeles.get(k);
  let m = null;
  try { m = decodeMap(projectMapData(entry.data)); } catch { m = null; }
  if (modeles.size > 6) modeles.delete(modeles.keys().next().value);
  modeles.set(k, m);
  return m;
}

/**
 * Cadrage : point visé (fractions de la carte). Sur la compagnie si la carte de région est active et sa case révélée ;
 * sinon au milieu des cases révélées ; sinon au centre. (Le zoom se fait en CSS : une colonne de cases prend
 * 1/36 de la largeur du cadre, entre 24 et 44 px.)
 * @returns {{ px: number, py: number, compagnie: boolean }}
 */
export function cadrage(m, region) {
  const W = m.width || 1, H = m.height || 1;
  const vue = (i) => m.cells[i] !== UNKNOWN && (!m.fogOn || m.rev[i] === 'r');
  let r = null;
  if (region) {
    try { r = projectRegion(regionOf({ region }, m.n), { full: false, rev: m.fogOn ? m.rev : null }); } catch { r = null; }
  }
  const borne = (v) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
  if (r?.on && Number.isInteger(r.party) && vue(r.party)) {
    const [x, y] = cellCenter(m, r.party);
    return { px: borne(x / W), py: borne(y / H), compagnie: true };
  }
  let sx = 0, sy = 0, n = 0;
  if (m.fogOn) {
    for (let i = 0; i < m.n; i++) if (vue(i)) { const [x, y] = cellCenter(m, i); sx += x; sy += y; n++; }
  }
  return n ? { px: borne(sx / n / W), py: borne(sy / n / H), compagnie: false } : { px: 0.5, py: 0.5, compagnie: false };
}

const dessins = new Map(); // clé → SVG
const enCours = new Set();
/** SVG de la carte (gardé) ; null tant qu'il se calcule (rendu suivant). */
function dessin(cle, faire) {
  if (dessins.has(cle)) return dessins.get(cle);
  if (!enCours.has(cle)) {
    enCours.add(cle);
    setTimeout(() => {
      let svg = '';
      try { svg = faire(); } catch (e) { console.error(e); svg = ''; }
      if (dessins.size > 4) dessins.delete(dessins.keys().next().value);
      dessins.set(cle, svg);
      enCours.delete(cle);
      app.render();
    }, 0);
  }
  return null;
}

/**
 * Carte héroïque : { html (fond), style (variables de cadrage), compagnie (repère à poser), titre, id, image } ou null.
 * b : réponse de GET …/couverture.
 */
export function carteHeros(ctx, b) {
  // 1. l'image publiée choisie par le serveur (carte ou illustration) : cadrée au milieu, telle qu'avant
  if (b?.fond?.assetId) {
    return { html: `<img class="couv-img" src="${ctx.esc(ctx.path('/assets/' + b.fond.assetId))}" alt="" decoding="async" data-fond="${ctx.esc(b.fond.entryId)}">`, style: '', compagnie: false, titre: b.fond.title || '', id: b.fond.kind === 'map' ? b.fond.entryId : '', image: true };
  }
  // 2. une carte de région (ou du monde) publiée, dessinée par le moteur
  const q = ctx.use(listeKey(ctx), { ttl: 60000 });
  const carte = choisirCarte(q.data?.items);
  if (!carte) return q.loading ? { html: '', style: '', compagnie: false, titre: '', id: '', image: false, attente: true } : null;
  const m = modeleJoueurs(carte);
  if (!m || !m.cells || ![...m.cells].some((ch, i) => ch !== UNKNOWN && (!m.fogOn || m.rev[i] === 'r'))) return null;
  const rq = ctx.use(ctx.path(`/entries/${carte.id}/region`), { ttl: 30000 });
  if (rq.loading && !rq.data) return { html: '', style: '', compagnie: false, titre: carte.title, id: carte.id, image: false, attente: true };
  const c = cadrage(m, rq.data?.region || null);
  const e = encreActive();
  const cle = `${carte.id}|${carte.version}|${carte.updatedAt}|${e.cle}|${ctx.lang}`;
  const svg = dessin(cle, () => mapSvg(m, { key: 'couv-h', view: 'player', showGm: false, encre: e, lang: ctx.lang, t: ctx.t, echelle: false, cadre: false, cls: 'couv-svg' }));
  const ar = Math.round((m.width / (m.height || 1)) * 1000) / 1000;
  return {
    html: svg || '', style: `--ar:${ar};--n:${m.cols || 1};--px:${c.px};--py:${c.py}`,
    compagnie: c.compagnie, titre: carte.title, id: carte.id, image: false, attente: !svg,
  };
}

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/**
 * Encart de carte d'une page du wiki (4.0 premium : la carte situe le lieu ou le PNJ, prototype planche 03). nom : le
 * titre d'un lieu, ou le lieu d'un PNJ. Cherché parmi les noms posés sur une carte publiée à toute la table, en vue des
 * joueurs (projectMapData : ni nom du MJ, ni nom sous le brouillard) : rien si personne ne peut le voir sur une carte.
 * Même dessin et même cadrage en CSS que la carte héroïque (styles/couverture.css .couv-fond, centré sur le nom).
 */
export function encartCarte(ctx, nom) {
  const n = norm(nom);
  if (n.length < 2) return '';
  const q = ctx.use(listeKey(ctx), { ttl: 60000 });
  const cartes = (Array.isArray(q.data?.items) ? q.data.items : []).filter((e) => e?.visibility === 'group' && hasGrid(e.data) && !e.data.image);
  for (const carte of cartes) {
    const m = modeleJoueurs(carte);
    const l = (m?.labels || []).find((x) => norm(x.text) === n);
    if (!l) continue;
    const e = encreActive();
    const svg = dessin(`enc|${carte.id}|${carte.version}|${carte.updatedAt}|${e.cle}|${ctx.lang}`, () => mapSvg(m, { key: 'wk-enc', view: 'player', showGm: false, encre: e, lang: ctx.lang, t: ctx.t, echelle: false, cadre: false, cls: 'couv-svg' }));
    const ar = Math.round((m.width / (m.height || 1)) * 1000) / 1000;
    const borne = (v) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
    const style = `--ar:${ar};--n:${m.cols || 1};--px:${borne(l.x / (m.width || 1))};--py:${borne(l.y / (m.height || 1))}`;
    const lien = `<a class="wk-encart-lien" href="${ctx.esc(ctx.href({ cid: ctx.cid, view: 'carte', id: carte.id }))}">${ctx.icon('map')}<span>${ctx.th('pe.encart.voir')}</span><span class="sr"> · ${ctx.esc(carte.title || '')}</span></a>`;
    return `<figure class="wk-encart${svg ? '' : ' wk-encart-attente'}" data-key="wk-encart" style="${style}"><div class="couv-fond couv-m" aria-hidden="true">${svg || ''}<span class="wk-encart-pied"></span></div><figcaption>${lien}</figcaption></figure>`;
  }
  return '';
}

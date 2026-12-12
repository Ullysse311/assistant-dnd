/* 4.0 (chantier immersion-cartes) : la VIE des cartes, partie fixe et branchements.
   - Calque fixe, DANS le SVG de la carte (mapSvg, option vie), sous les symboles, les noms, le brouillard et le cadre :
     voile de la nuit (et de l'aube, du crépuscule) sur le dehors seulement, fenêtres et lanternes allumées, lumières
     des villages, soleil qui entre par les fenêtres, ciel bas de la pluie, voile de la brume ; en version fixe
     (animations réduites, réglage coupé, appareil lent, économie d'énergie) la pluie, la neige et la brume dessinées
     immobiles, à la manière de l'encre. Au soleil, les ombres des murs (déjà dessinées à l'encre) tournent avec l'heure.
   - Calque animé (_carte-vie-anim.js, chargé à la demande) : un seul canevas par carte, une seule boucle pour toute la
     page, posé sous les jetons ; arrêté hors de l'écran, page cachée, version fixe.
   La partie pure (ce qui se voit selon la carte, la météo, le moment, l'encre) : _carte-vie-logique.js. */
import { sceneVie, effetsAnimes, maniereVie, voileNuit, casesDehors, natureCarte, meteoPossible } from './_carte-vie-logique.js';
import { cellsContour } from './_carte-modele.js';
import { esc } from '../core/util.js';

const f = (v) => String(Math.round(v * 10) / 10);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const coul = (c) => String(c || '').replace(/[^\w#(). ,%-]/g, '');
const h01 = (n) => { let x = (n | 0) ^ 0x9e3779b9; x = Math.imul(x ^ (x >>> 16), 0x85ebca6b); x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };

// ------------------------------------------------------------ styles (une fois)
const STYLES = `
.cvie-hote{position:absolute;inset:0;pointer-events:none;z-index:0;overflow:hidden;contain:strict}
.cvie-hote>canvas{position:absolute;left:0;top:0;pointer-events:none;will-change:transform}
.tv-map:has(>.cvie-hote){position:relative}
.cvie-nuit,.cvie-ciel{mix-blend-mode:multiply;pointer-events:none}
.cvie *{pointer-events:none}
.ct-svg.cvie-soleil .vl-ombre,.ct-svg.cvie-soleil .vl-mur-o,.ct-svg.cvie-soleil .vl-tour-o,.ct-svg.cvie-soleil .vl-pont-o{translate:var(--cvie-vx) var(--cvie-vy);opacity:var(--cvie-of,1)}
.ct-svg.cvie-soleil path.bt-ombre[transform],.ct-svg.cvie-soleil path[fill*="-bt-hach)"][transform]{translate:var(--cvie-bx) var(--cvie-by);opacity:var(--cvie-of,1)}
@media (forced-colors:active){.cvie,.cvie-hote{display:none}}
`;
let style = false;
function injecter() {
  if (style || typeof document === 'undefined') return;
  style = true;
  const st = document.createElement('style');
  st.dataset.cvie = '1';
  st.textContent = STYLES;
  document.head.appendChild(st);
}

// ------------------------------------------------------------ préparation (scène gardée d'un rendu à l'autre)
const SCENES = new WeakMap(); // modèle → Map(clé → scène)
const cleLumiere = (l) => (l ? `${l.actif ? 1 : 0}|${l.phase}|${Math.round((l.soleil ?? 1) * 40)}|${Math.round((l.minute || 0) / 10)}|${l.effet?.genre || ''}|${l.effet?.force ?? ''}|${l.effet?.vent ?? ''}|${l.temps?.ciel || ''}|${l.temps?.temp ?? ''}` : '-');
const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };

/**
 * Prépare la vie d'une carte pour un rendu : null si la carte n'a rien à montrer (image importée, pas de cases).
 * o : { lumiere (lumière du monde vue par l'appareil), board (plateau projeté : meteo, vision), vus (Uint8Array des
 * cases vues, vision active, sinon null), mode ('anime' | 'fixe'), overlay (une image est dessous) }.
 * Renvoie { scene, mode, effets, svg(e, key) → { svg, style, cls } (pour mapSvg, option vie) }.
 * @param {any} m @param {{ lumiere?: any, board?: any, vus?: Uint8Array | null, sight?: string, mode?: string, overlay?: boolean }} o
 */
export function preparerVie(m, o = {}) {
  if (!m?.cells || !m.n || o.overlay) return null;
  const coupe = o.board?.meteo === false;
  const k = `${cleLumiere(o.lumiere)}|${coupe ? 1 : 0}|${o.vus ? hashStr(o.sight || '') : '-'}`;
  let par = SCENES.get(m);
  if (!par) { par = new Map(); SCENES.set(m, par); }
  let scene = par.get(k);
  if (!scene) {
    if (par.size > 6) par.clear();
    scene = sceneVie(m, { lumiere: o.lumiere, coupe, vus: o.vus || null });
    par.set(k, scene);
  }
  const mode = o.mode === 'anime' ? 'anime' : 'fixe';
  const effets = effetsAnimes(scene);
  const rien = !scene.moment && !scene.ciel && !scene.feux.length && !scene.eau.length && !scene.fumees.length && !effets.length;
  if (rien) return null;
  if (typeof globalThis !== 'undefined') {
    const g = /** @type {any} */ (globalThis);
    g.__carteVie = g.__carteVie || {};
    g.__carteVie.derniere = { nature: scene.nature, ciel: scene.ciel?.genre || '', moment: scene.moment?.phase || '', nuit: scene.nuit, coupe: scene.coupe, mode, effets };
  }
  return { scene, mode, effets, svg: (e, key) => vieSvg(m, scene, e, { key, mode }) };
}

// ------------------------------------------------------------ calque fixe (dans le SVG de la carte)
const SVGS = new WeakMap(); // scène → Map(clé → rendu)
/**
 * Calque fixe d'une scène, à l'encre e : { svg, style (variables du soleil, sur le <svg>), cls }.
 * @param {any} m @param {any} s scène (sceneVie) @param {any} e encre @param {{ key: string, mode: string }} o
 */
export function vieSvg(m, s, e, o) {
  const k = `${e?.cle || e?.id || ''}|${o.key}|${o.mode}`;
  let par = SVGS.get(s);
  if (!par) { par = new Map(); SVGS.set(s, par); }
  let r = par.get(k);
  if (!r) {
    if (par.size > 4) par.clear();
    injecter();
    r = dessiner(m, s, maniereVie(e), o);
    par.set(k, r);
  }
  return r;
}

function dessiner(m, s, man, { key, mode }) {
  const S = m.cell, W = m.width, H = m.height;
  const id = (n) => `${String(key).replace(/[^\w-]/g, '')}-cvie-${n}`;
  const C = man.couleurs;
  const defs = [], parts = [];
  const plan = s.nature === 'batiment' || s.nature === 'dehors';
  // le dehors : toute la feuille (région, monde, ville : le brouillard et le cadre passent par-dessus), ou les cases du
  // dehors d'un plan (rue, cour), jamais les pièces
  let dehorsD = '';
  if (s.dehors) {
    if (!plan) dehorsD = `M0 0H${f(W)}V${f(H)}H0Z`;
    else { const d = casesDehors(m, s.nature); dehorsD = cellsContour(m, (i) => d[i] === 1); }
  }
  const nuit = s.moment ? s.nuit : 0;
  const gl = clamp((nuit - 0.3) / 0.4, 0, 1); // lumières allumées (fenêtres, lanternes), de plus en plus franches
  // 1. ciel bas (pluie, orage, neige fondue : jour gris) et brume (voile clair) ; neige : un rien de blanc
  const ciel = s.ciel && s.dehors ? s.ciel : null;
  if (ciel && dehorsD) {
    const g = ciel.genre, F = ciel.force;
    if (g === 'pluie' || g === 'orage' || g === 'neige-fondue') parts.push(`<path class="cvie-ciel" fill="#5A6672" fill-opacity="${(g === 'orage' ? 0.2 : 0.1) * (0.6 + 0.4 * F) * (man.nuitEncre ? 0.6 : 1)}" d="${dehorsD}"/>`);
    if (g === 'brume') parts.push(`<path class="cvie-brume" fill="${coul(C.brume)}" fill-opacity="${Math.round(man.alpha.brume * (0.35 + 0.35 * F) * 100) / 100}" d="${dehorsD}"/>`);
    if (g === 'neige') parts.push(`<path class="cvie-brume" fill="#FFFFFF" fill-opacity="${man.nuitEncre ? 0.05 : 0.1}" d="${dehorsD}"/>`);
  }
  // 2. nuit (et aube, crépuscule) : voile « multiplier » sur le dehors, à la manière de l'encre
  const v = s.dehors && dehorsD ? voileNuit(s.moment, man) : null;
  if (v) {
    const c = `rgb(${Math.round(v.r)},${Math.round(v.g)},${Math.round(v.b)})`;
    const forte = man.nuit === 'hachure' || man.nuit === 'craie';
    parts.push(`<path class="cvie-nuit" fill="${c}" fill-opacity="${Math.round(v.a * (forte ? 0.7 : 1) * 1000) / 1000}" d="${dehorsD}"/>`);
    const T = clamp(Math.max(W, H) / 90, S * 0.5, S * 3);
    if (man.nuit === 'hachure' && nuit > 0.25) {
      // taille-douce : la nuit se grave (hachures croisées de plus en plus serrées)
      defs.push(`<pattern id="${id('nh')}" width="${f(T * 0.5)}" height="${f(T * 0.5)}" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)"><path d="M0 0V${f(T * 0.5)}" stroke="${coul(C.trait)}" stroke-width="${f(T * 0.045)}"/></pattern>`);
      parts.push(`<path fill="url(#${id('nh')})" fill-opacity="${Math.round(clamp(nuit * 0.4, 0, 0.3) * 100) / 100}" d="${dehorsD}"/>`);
    } else if (man.nuit === 'craie' && nuit > 0.25) {
      // enseigne : un grain de craie effacée
      const pts = []; for (let q = 0; q < 9; q++) pts.push(`M${f(h01(q * 3 + 1) * T)} ${f(h01(q * 3 + 2) * T)}h${f(T * 0.04)}`);
      defs.push(`<pattern id="${id('nc')}" width="${f(T)}" height="${f(T)}" patternUnits="userSpaceOnUse"><path d="${pts.join('')}" stroke="${coul(C.trait)}" stroke-width="${f(T * 0.05)}" stroke-linecap="round"/></pattern>`);
      parts.push(`<path fill="url(#${id('nc')})" fill-opacity="${Math.round(clamp(nuit * 0.45, 0, 0.35) * 100) / 100}" d="${dehorsD}"/>`);
    } else if (man.nuit === 'lavis' && nuit > 0.25) {
      // carnet : un lavis inégal (taches plus sombres)
      defs.push(`<radialGradient id="${id('nl')}"><stop offset="0" stop-color="${c}" stop-opacity=".55"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`);
      const R = Math.max(W, H) / 6;
      const taches = []; for (let q = 0; q < 7; q++) taches.push(`<circle cx="${f(h01(q * 5 + 11) * W)}" cy="${f(h01(q * 5 + 12) * H)}" r="${f(R * (0.6 + h01(q * 5 + 13) * 0.6))}"/>`);
      parts.push(`<g class="cvie-nuit" fill="url(#${id('nl')})" opacity="${Math.round(v.a * 0.6 * 1000) / 1000}">${taches.join('')}</g>`);
    }
  }
  // 3. lumières de la nuit : fenêtres allumées (flaque de lumière dehors, carreau chaud), lanternes, villages
  if (gl > 0) {
    defs.push(`<radialGradient id="${id('g')}"><stop offset="0" stop-color="${C.coeur}" stop-opacity=".9"/><stop offset=".35" stop-color="${C.feu}" stop-opacity=".45"/><stop offset="1" stop-color="${C.feu}" stop-opacity="0"/></radialGradient>`);
    const flaques = [], carreaux = [];
    const ville = s.nature === 'ville';
    for (const w of s.fenetresAllumees.slice(0, 420)) {
      const R = ville ? S * 0.75 : S * 1.05, o = ville ? S * 0.4 : S * 0.55;
      if (s.dehors) flaques.push(`<circle cx="${f(w.x + w.nx * o)}" cy="${f(w.y + w.ny * o)}" r="${f(R)}"/>`);
      const l = w.l * (ville ? 0.42 : 0.34);
      carreaux.push(`M${f(w.x - w.ny * l)} ${f(w.y + w.nx * l)}L${f(w.x + w.ny * l)} ${f(w.y - w.nx * l)}`);
    }
    if (flaques.length) parts.push(`<g class="cvie-lum" fill="url(#${id('g')})" opacity="${Math.round((0.38 + 0.32 * gl) * 100) / 100}">${flaques.join('')}</g>`);
    // carreau allumé : vitre chaude dans un cadre à l'encre (lisible de près comme de loin)
    if (carreaux.length) {
      const d = carreaux.join('');
      parts.push(`<path class="cvie-carreau" d="${d}" stroke="${coul(C.trait)}" stroke-opacity=".75" stroke-width="${f(S * (ville ? 0.15 : 0.12))}" fill="none"/><path d="${d}" stroke="#FFD27A" stroke-opacity="${Math.round((0.6 + 0.4 * gl) * 100) / 100}" stroke-width="${f(S * (ville ? 0.09 : 0.075))}" fill="none"/>`);
    }
    const lan = s.lanternes.map((l) => `<circle cx="${f(l.x)}" cy="${f(l.y)}" r="${f(S * (mode === 'anime' ? 0.8 : 1.1))}"/>`);
    const vil = s.villages.map((p) => `<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${f(S * 0.3)}"/>`);
    if (lan.length || vil.length) parts.push(`<g class="cvie-lum" fill="url(#${id('g')})" opacity="${Math.round((0.45 + 0.35 * gl) * 100) / 100}">${lan.join('')}${vil.join('')}</g>`);
    const points = s.lanternes.map((l) => `M${f(l.x)} ${f(l.y)}h.01`).concat(s.villages.map((p) => `M${f(p.x)} ${f(p.y)}h.01`));
    if (points.length) parts.push(`<path class="cvie-lanterne" d="${points.join('')}" stroke="#FFE7A8" stroke-width="${f(S * 0.2)}" stroke-linecap="round" fill="none"/>`);
  }
  // 4. le soleil entre par les fenêtres d'un plan : une tache de lumière au sol, dans la pièce (aube et soir : dorée)
  if (s.rayons && s.fenetres.length && m.plan && !m.ville) {
    const r = s.rayons, L = Math.min(r.long, 1.5) * S * 0.85;
    const vx = (r.dx / (r.long || 1)) * L, vy = (r.dy / (r.long || 1)) * L;
    const d = [];
    for (const w of s.fenetres) {
      if (vx * w.nx + vy * w.ny >= -0.05 * L) continue; // le soleil n'entre que par les fenêtres tournées vers lui
      const hl = w.l * 0.42, ax = w.x - w.ny * hl, ay = w.y + w.nx * hl, bx = w.x + w.ny * hl, by = w.y - w.nx * hl;
      d.push(`M${f(ax)} ${f(ay)}L${f(bx)} ${f(by)}L${f(bx + vx)} ${f(by + vy)}L${f(ax + vx)} ${f(ay + vy)}Z`);
    }
    if (d.length) {
      // papier clair : la tache dore le sol (multiplier) ; encre de nuit : elle l'éclaire (superposition)
      const chaud = clamp(1 - (s.moment?.soleil ?? 1), 0, 1);
      const sombre = man.nuitEncre;
      const c = sombre ? (chaud > 0.2 ? '#7A5226' : '#6E6440') : chaud > 0.2 ? '#FFC870' : '#FFE49A';
      parts.push(`<path class="cvie-rayon" style="mix-blend-mode:${sombre ? 'screen' : 'multiply'}" d="${d.join('')}" fill="${c}" fill-opacity="${Math.round(clamp(0.4 + 0.35 * r.force, 0, 0.75) * 100) / 100}"/>`);
    }
  }
  // 5. version fixe : la pluie, la neige et la brume dessinées immobiles (à la manière de l'encre), les feux qui luisent
  if (mode !== 'anime') {
    if (ciel && dehorsD) parts.push(meteoFixe(ciel, man, { W, H, S, id, dehorsD, defs }));
    const feux = s.feux.filter((x) => x.src === 'symbole'); // les feux d'un plan ont déjà leur lueur dessinée
    if (feux.length) {
      defs.push(`<radialGradient id="${id('f')}"><stop offset="0" stop-color="${C.coeur}" stop-opacity=".7"/><stop offset=".4" stop-color="${C.feu}" stop-opacity=".3"/><stop offset="1" stop-color="${C.feu}" stop-opacity="0"/></radialGradient>`);
      parts.push(`<g class="cvie-feu" fill="url(#${id('f')})" opacity=".55">${feux.map((x) => `<circle cx="${f(x.x)}" cy="${f(x.y)}" r="${f(x.r * 1.3)}"/>`).join('')}</g>`);
    }
  }
  const attrs = `data-vie="${esc(s.nature)}" data-ciel="${esc(s.ciel?.genre || '')}" data-moment="${esc(s.moment?.phase || '')}" data-mode="${mode}"${s.coupe ? ' data-coupe="1"' : ''}${s.ombre ? ' data-soleil="1"' : ''}`;
  const svg = `<g class="cvie" ${attrs} aria-hidden="true">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${parts.join('')}</g>`;
  // ombres des murs au soleil : les ombres déjà dessinées (à l'encre) glissent du côté opposé au soleil
  let st = '', cls = '';
  if (s.ombre && (s.nature === 'ville' || plan)) {
    const k = s.nature === 'ville' ? 0.42 : 0.62;
    const vx = s.ombre.dx * k * S, vy = s.ombre.dy * k * S;
    st = `--cvie-vx:${f(vx - 0.2 * S)}px;--cvie-vy:${f(vy - 0.26 * S)}px;--cvie-bx:${f(vx - 0.16 * S)}px;--cvie-by:${f(vy - 0.22 * S)}px;--cvie-of:${Math.round((0.55 + 0.45 * s.ombre.force) * 100) / 100}`;
    cls = 'cvie-soleil';
  }
  return { svg, style: st, cls };
}

/** Pluie, neige, brume dessinées immobiles (version fixe), découpées au dehors, à la manière de l'encre. */
function meteoFixe(ciel, man, { W, H, S, id, dehorsD, defs }) {
  const C = man.couleurs, A = man.alpha;
  const T = clamp(Math.max(W, H) / 70, S * 1.1, S * 5);
  const g = ciel.genre, F = ciel.force;
  const rot = Math.round(10 + ciel.vent * 28);
  const out = [];
  const motif = (n, contenu, t = T, r = 0) => { defs.push(`<pattern id="${id(n)}" width="${f(t)}" height="${f(t)}" patternUnits="userSpaceOnUse"${r ? ` patternTransform="rotate(${r})"` : ''}>${contenu}</pattern>`); return `url(#${id(n)})`; };
  if (g === 'pluie' || g === 'orage' || g === 'neige-fondue') {
    const sw = { fil: 0.02, hachure: 0.024, craie: 0.034, lavis: 0.07, plume: 0.016 }[man.pluie] || 0.02;
    const traits = man.pluie === 'hachure'
      ? [[0.1, 0.02, 0.62], [0.35, 0.3, 0.6], [0.6, 0.08, 0.5], [0.85, 0.42, 0.55]]
      : [[0.18, 0.08, 0.3], [0.68, 0.48, 0.3], [0.44, 0.74, 0.22], [0.86, 0.12, 0.2]].slice(0, F > 0.6 ? 4 : 3);
    const d = traits.map(([x, y, l]) => `M${f(x * T)} ${f(y * T)}v${f(l * T)}`).join('');
    const plume = man.pluie === 'plume' ? traits.map(([x, y, l]) => `M${f(x * T)} ${f((y + l) * T + T * 0.04)}h.01`).join('') : '';
    const dash = man.pluie === 'craie' ? ` stroke-dasharray="${f(T * 0.07)} ${f(T * 0.05)}"` : '';
    const fill = motif('p', `<path d="${d}${plume}" stroke="${coul(C.pluie)}" stroke-width="${f(T * sw)}" stroke-linecap="round"${dash} fill="none"/>`, T, rot);
    out.push(`<path class="cvie-pluie" fill="${fill}" fill-opacity="${Math.round(A.pluie * (0.7 + 0.3 * F) * 100) / 100}" d="${dehorsD}"/>`);
  }
  if (g === 'neige' || g === 'neige-fondue') {
    const P = [[0.15, 0.2], [0.62, 0.12], [0.4, 0.55], [0.85, 0.66], [0.2, 0.84], [0.7, 0.9]].slice(0, F > 0.5 ? 6 : 4);
    const r = T * (man.neige === 'tache' ? 0.05 : 0.026);
    let c = '';
    if (man.neige === 'croix') c = `<path d="${P.map(([x, y]) => `M${f(x * T - r)} ${f(y * T - r)}l${f(2 * r)} ${f(2 * r)}M${f(x * T + r)} ${f(y * T - r)}l${f(-2 * r)} ${f(2 * r)}`).join('')}" stroke="${coul(C.neige)}" stroke-width="${f(T * 0.014)}"/>`;
    else if (man.neige === 'etoile') c = `<path d="${P.map(([x, y]) => `M${f(x * T - r)} ${f(y * T)}h${f(2 * r)}M${f(x * T - r / 2)} ${f(y * T - r * 0.87)}l${f(r)} ${f(r * 1.73)}M${f(x * T + r / 2)} ${f(y * T - r * 0.87)}l${f(-r)} ${f(r * 1.73)}`).join('')}" stroke="${coul(C.neige)}" stroke-width="${f(T * 0.012)}"/>`;
    else c = P.map(([x, y], q) => `<circle cx="${f(x * T)}" cy="${f(y * T)}" r="${f(r * (man.neige === 'craie' ? 0.7 + h01(q + 40) * 0.6 : 1))}" fill="${coul(C.neige)}"/>`).join('');
    const fill = motif('n', c, T, rot);
    out.push(`<path class="cvie-neige" fill="${fill}" fill-opacity="${Math.round(A.neige * 100) / 100}" d="${dehorsD}"/>`);
  }
  if (g === 'brume') {
    // des bancs de brume qui traînent (dégradés), ou des hachures horizontales (taille-douce), ou un grain de craie
    if (man.brume === 'hachure') {
      const fill = motif('b', `<path d="M0 ${f(T * 0.25)}h${f(T * 0.7)}M${f(T * 0.4)} ${f(T * 0.62)}h${f(T * 0.55)}" stroke="${coul(C.brume)}" stroke-width="${f(T * 0.02)}"/>`);
      out.push(`<path class="cvie-brume" fill="${fill}" fill-opacity="${Math.round(A.brume * 1.6 * 100) / 100}" d="${dehorsD}"/>`);
    }
    defs.push(`<radialGradient id="${id('bb')}"><stop offset="0" stop-color="${coul(C.brume)}" stop-opacity=".8"/><stop offset="1" stop-color="${coul(C.brume)}" stop-opacity="0"/></radialGradient>`);
    const R = Math.max(W, H) / 5;
    const bancs = []; for (let q = 0; q < 8; q++) bancs.push(`<ellipse cx="${f(h01(q * 7 + 1) * W)}" cy="${f(h01(q * 7 + 2) * H)}" rx="${f(R * (0.8 + h01(q * 7 + 3) * 0.6))}" ry="${f(R * (0.35 + h01(q * 7 + 4) * 0.25))}"/>`);
    defs.push(`<clipPath id="${id('bc')}"><path d="${dehorsD}"/></clipPath>`);
    out.push(`<g class="cvie-brume" clip-path="url(#${id('bc')})" fill="url(#${id('bb')})" opacity="${Math.round(A.brume * (0.5 + 0.5 * F) * 100) / 100}">${bancs.join('')}</g>`);
  }
  return out.join('');
}

// ------------------------------------------------------------ calque animé : hôte et branchement
/** Hôte du canevas animé (posé dans le calque de la carte, sous les jetons ; son contenu n'est jamais redessiné). */
export const hoteVie = (cle) => `<div class="cvie-hote" data-key="cvie-${esc(cle)}" data-own aria-hidden="true"></div>`;

let anim = null;
/**
 * Branche (ou arrête) le calque animé d'une carte après le rendu. o : { cle, hote (élément), ref (() → élément SVG dont
 * les unités sont celles de la carte), calque (élément transformé par le zoom : vue de la carte), cadre (élément qui
 * découpe la vue), relief, tv, prep (preparerVie), m, encre, jetons (() → éléments : trous sur l'écran de table),
 * surLent (appareil trop lent : version fixe) }.
 * @param {any} o
 */
export function brancherVie(o) {
  if (!o?.prep || o.prep.mode !== 'anime' || !o.prep.effets.length || !o.hote) { if (anim && o?.cle) anim.arreter(o.cle); return; }
  injecter();
  import('./_carte-vie-anim.js').then((A) => { anim = A; A.brancher({ ...o, scene: o.prep.scene, effets: o.prep.effets, man: maniereVie(o.encre) }); }).catch(() => { /* hors ligne : la version fixe reste */ });
}
/** Arrête le calque animé d'une carte (vue quittée, carte changée). */
export function arreterVie(cle) { if (anim) anim.arreter(cle); }
export { natureCarte, meteoPossible };

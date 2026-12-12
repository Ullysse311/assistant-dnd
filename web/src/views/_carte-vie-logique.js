/* 4.0 (chantier immersion-cartes) : la VIE des cartes, partie pure (aucun DOM, testée sous Node : test/web/carte-vie.test.js).
   Ce qu'une carte montre de la météo du jour et du moment (aube, jour, crépuscule, nuit), et ce qui y vit (feux qui
   vacillent, eau qui bouge, fumées, fenêtres et lanternes allumées, ombres des murs au soleil), selon :
   - la NATURE de la carte : dehors (région, monde, ville, rue et cour d'un bâtiment au rez-de-chaussée) ou dedans
     (souterrain, grotte, pièces, étages, caves). Dedans : ni météo ni nuit, sauf par les fenêtres (rayon de soleil,
     pluie sur les vitres) ; les feux et l'eau y vivent toujours ;
   - la lumière du monde (shared/lumiere.js lumiereDuMonde, vue de l'appareil : « Lumière du monde » coupée = inactive) ;
   - le réglage du MJ pour cette carte (board.meteo === false : ni météo ni heure) ;
   - l'encre (shared/encres.js) : chaque effet prend sa manière (hachures fines en taille-douce, craie en enseigne, lavis
     en carnet, plume et or en codex, trait net du relevé en topo), de jour comme de nuit.
   Le serveur décide de ce que voit le lecteur (carte projetée : brouillard, plan, ville) ; rien ici n'éclaire une case
   que le serveur laisse dans le noir : les feux ne vivent que sur les cases vues (quand la vision est active). */
import { SQ, HEX, UNKNOWN, palOf, cellCenter, cellAt, FEAT, featMask } from '../../../shared/mapdata.js';
import { MOBILIER, itemBox } from '../../../shared/plan.js';
import { h01, graine } from '../../../shared/cartographie.js';
import { melange } from '../../../shared/encres.js';

export const VIE_V = 1;
/** Natures d'une carte : où il y a un dehors (la météo et l'heure s'y voient) et où il n'y en a pas. */
export const NATURES = Object.freeze(['region', 'monde', 'ville', 'batiment', 'dehors', 'interieur', 'aucune']);
/** Sols d'un plan qui sont dehors (pavés, terre battue, herbe, sable, eau d'une mare) ; « _ » : sol de la carte. */
const SOLS_DEHORS = 'vthse';
/** Sols d'un plan qui sont dedans (parquet, pierre, carreaux, marbre, paille, tapis) : comme _carte-batiment.js. */
const SOLS_DEDANS = 'pkcmya';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const r1 = (v) => Math.round(v * 10) / 10;

// ------------------------------------------------------------ nature de la carte
/** Un bâtiment généré (lieux-batiments) ou un plan de lieu dessiné à la main. */
const aPlan = (m) => !!m && m.kind === 'square' && !m.ville && !!m.plan && typeof m.plan.sol === 'string' && m.plan.sol.length === m.n; // (une ville décodée a un plan vide)
/** Étage d'un plan (0 : rez-de-chaussée ; négatif : cave ; positif : étage). */
export const etageDe = (m) => Math.trunc(num(m?.plan?.etage?.n ?? (m?.gen?.type === 'building' ? m.gen.n : 0), 0));

/**
 * Nature d'une carte décodée (modèle de decodeMap, tel que le lecteur le reçoit) :
 * ville (générée), region (terrain en hexagones ou en cases), monde (atlas), batiment (plan au rez-de-chaussée avec une
 * rue ou une cour), dehors (carte de terrain en cases avec un plan dedans), interieur (souterrain, grotte, étage, cave,
 * plan sans dehors), aucune (pas de cases).
 * @param {any} m
 */
export function natureCarte(m) {
  if (!m || typeof m.cells !== 'string' || !m.n) return 'aucune';
  if (m.ville && m.kind === 'square') return 'ville';
  const terrain = palOf(m) === 'terrain';
  if (aPlan(m)) {
    if (etageDe(m) !== 0) return 'interieur';
    const d = dedansDe(m);
    for (let i = 0; i < m.n; i++) if (!d[i] && estDehorsPlan(m, i, terrain)) return terrain ? 'dehors' : 'batiment';
    return 'interieur';
  }
  if (terrain) return m.gen?.type === 'world' ? 'monde' : 'region';
  return 'interieur';
}
/** La carte a-t-elle un dehors où la météo et l'heure se voient ? */
export const aDehors = (nature) => nature === 'region' || nature === 'monde' || nature === 'ville' || nature === 'batiment' || nature === 'dehors';

const POSSIBLE = new WeakMap();
/** La météo et l'heure peuvent-elles se voir sur cette carte (un dehors, ou des fenêtres) ? Réglage du MJ par carte. */
export function meteoPossible(m) {
  if (!m || typeof m !== 'object') return false;
  if (!POSSIBLE.has(m)) POSSIBLE.set(m, aDehors(natureCarte(m)) || fenetresDe(m).length > 0);
  return POSSIBLE.get(m);
}

/** Cases dedans d'un plan : pièces nommées et sols d'intérieur (jamais une case pleine « # »). */
export function dedansDe(m) {
  const d = new Uint8Array(m.n);
  if (!aPlan(m)) return d;
  for (const r of m.rooms || []) {
    for (let y = num(r.y); y < num(r.y) + num(r.h); y++) for (let x = num(r.x); x < num(r.x) + num(r.w); x++) if (x >= 0 && y >= 0 && x < m.cols && y < m.rows) d[y * m.cols + x] = 1;
  }
  for (let i = 0; i < m.n; i++) {
    if (m.cells[i] === SQ.rock) d[i] = 0;
    else if (SOLS_DEDANS.includes(m.plan.sol[i])) d[i] = 1;
  }
  if (etageDe(m) !== 0) for (let i = 0; i < m.n; i++) if (m.cells[i] !== SQ.rock && m.cells[i] !== UNKNOWN) d[i] = 1;
  return d;
}
function estDehorsPlan(m, i, terrain) {
  const ch = m.cells[i];
  if (ch === UNKNOWN || ch === SQ.rock) return false;
  const s = m.plan.sol[i];
  return SOLS_DEHORS.includes(s) || (terrain && s === '_');
}

/**
 * Cases où la météo et la nuit se voient (1) : le dehors connu du lecteur et révélé (jamais sous le brouillard, même
 * pour le MJ : la feuille non levée ne vit pas). Rien pour une carte d'intérieur.
 * @param {any} m @param {string} [nature]
 */
export function casesDehors(m, nature = natureCarte(m)) {
  const out = new Uint8Array(m?.n || 0);
  if (!aDehors(nature)) return out;
  const plan = nature === 'batiment' || nature === 'dehors';
  const d = plan ? dedansDe(m) : null;
  const terrain = palOf(m) === 'terrain';
  for (let i = 0; i < m.n; i++) {
    if (!casePermise(m, i)) continue;
    if (plan && (d[i] || !estDehorsPlan(m, i, terrain))) continue;
    out[i] = 1;
  }
  return out;
}
/** Case connue et révélée (hors du brouillard). */
export const casePermise = (m, i) => m.cells[i] !== UNKNOWN && (!m.fogOn || !m.rev || m.rev[i] === 'r');

/** Cases d'eau (bassins, rivières en cases, lacs, mer, mares d'un plan), connues et révélées. */
export function casesEau(m) {
  const out = [];
  if (!m?.cells) return out;
  const plan = aPlan(m);
  for (let i = 0; i < m.n; i++) {
    if (!casePermise(m, i)) continue;
    const ch = m.cells[i];
    if (ch === SQ.water || ch === HEX.water || (plan && m.plan.sol[i] === 'e')) out.push(i);
  }
  return out;
}

// ------------------------------------------------------------ feux, lanternes, fenêtres, fumées
const TYPES_FEU = new Set(Object.keys(MOBILIER).filter((k) => MOBILIER[k].lum));
/**
 * Feux qui vacillent : objets allumés d'un plan (cheminée, brasero, four, forge, chandelier, feu de camp), lampes et
 * lanternes du plan, brasiers des souterrains (symbole « feu »), campements d'une région. { x, y, r (portée de la
 * lueur, unités de carte), k: 'foyer' | 'lampe' | 'camp', t (objet), w, h, rot, i (case), src: 'plan' | 'symbole' }.
 * @param {any} m
 */
export function feuxDe(m) {
  const out = [];
  if (!m?.cells) return out;
  const S = m.cell;
  if (aPlan(m)) {
    for (const it of m.plan.items || []) {
      if (!TYPES_FEU.has(it.t) || it.off) continue;
      const d = MOBILIER[it.t];
      const b = itemBox(it);
      const i = (b.r + Math.floor(b.h / 2)) * m.cols + b.c + Math.floor(b.w / 2);
      if (i < 0 || i >= m.n || !casePermise(m, i)) continue;
      out.push({ x: r1(m.ox + (b.c + b.w / 2) * S), y: r1(m.oy + (b.r + b.h / 2) * S), r: r1(S * (0.9 + d.lum[0] / 10)), k: 'foyer', t: it.t, w: b.w, h: b.h, rot: num(it.rot), i, src: 'plan' });
    }
    for (const l of m.plan.lights || []) {
      const i = cellAt(m, num(l.x), num(l.y));
      if (i < 0 || !casePermise(m, i)) continue;
      out.push({ x: r1(num(l.x)), y: r1(num(l.y)), r: r1(S * (0.8 + num(l.bright) / 12)), k: 'lampe', t: 'lampe', w: 1, h: 1, rot: 0, i, src: 'plan' });
    }
  }
  for (const s of m.symbols || []) {
    if ((s.s !== 'fire' && s.s !== 'camp') || !(s.i >= 0 && s.i < m.n) || !casePermise(m, s.i)) continue;
    const [x, y] = cellCenter(m, s.i);
    out.push({ x: r1(x), y: r1(y), r: r1(S * (s.s === 'camp' ? 1.1 : 1.4)), k: s.s === 'camp' ? 'camp' : 'foyer', t: s.s === 'camp' ? 'feu-de-camp' : 'brasero', w: 1, h: 1, rot: 0, i: s.i, src: 'symbole' });
  }
  return out;
}

/** Points d'un polygone à plat [x0, y0, x1, y1…] (format de la ville). */
const pts = (flat) => { const o = []; for (let k = 0; k + 1 < (flat?.length || 0); k += 2) o.push([num(flat[k]), num(flat[k + 1])]); return o; };
const centre = (p) => { let x = 0, y = 0; for (const q of p) { x += q[0]; y += q[1]; } return [x / p.length, y / p.length]; };
/** Le bâtiment d'une ville est-il debout et connu du lecteur (case du centre bâtie, révélée) ? */
function batDebout(m, P) {
  const [x, y] = centre(P);
  const i = cellAt(m, x, y);
  return i >= 0 && casePermise(m, i) && m.cells[i] === SQ.rock;
}

/**
 * Fenêtres : { x, y (milieu), nx, ny (vers le dehors), l (longueur), i (case du dedans), j (case du dehors, -1 hors de
 * la carte), h (hasard 0..1 : allumée ou non selon l'heure) }.
 * - plan : arêtes « fenêtre » (n) entre une case du dedans et une case qui n'en est pas (rue, cour, vide d'un étage) ;
 * - ville : une ou deux fenêtres sur la façade de chaque maison (côté rue), vers le dehors.
 * @param {any} m
 */
export function fenetresDe(m) {
  const out = [];
  if (!m?.cells) return out;
  const S = m.cell;
  if (aPlan(m)) {
    const d = dedansDe(m);
    const { eh, ev } = m.plan;
    const C = m.cols, R = m.rows;
    const ok = (c, r) => c >= 0 && r >= 0 && c < C && r < R;
    const pousser = (a, b, x, y, nx, ny, k) => {
      // a : case du dedans (révélée), b : l'autre côté (pas du dedans)
      if (a < 0 || !d[a] || !casePermise(m, a) || (b >= 0 && d[b])) return;
      out.push({ x: r1(x), y: r1(y), nx, ny, l: S, i: a, j: b, h: h01(k * 2654435761 + 7) });
    };
    for (let r = 0; r <= R; r++) for (let c = 0; c < C; c++) {
      if (eh[r * C + c] !== 'n') continue;
      const up = ok(c, r - 1) ? (r - 1) * C + c : -1, dn = ok(c, r) ? r * C + c : -1;
      const x = m.ox + (c + 0.5) * S, y = m.oy + r * S;
      if (dn >= 0 && d[dn] && !(up >= 0 && d[up])) pousser(dn, up, x, y, 0, -1, r * C + c);
      else if (up >= 0 && d[up] && !(dn >= 0 && d[dn])) pousser(up, dn, x, y, 0, 1, r * C + c);
    }
    for (let r = 0; r < R; r++) for (let c = 0; c <= C; c++) {
      if (ev[r * (C + 1) + c] !== 'n') continue;
      const lf = ok(c - 1, r) ? r * C + c - 1 : -1, rt = ok(c, r) ? r * C + c : -1;
      const x = m.ox + c * S, y = m.oy + (r + 0.5) * S;
      if (rt >= 0 && d[rt] && !(lf >= 0 && d[lf])) pousser(rt, lf, x, y, -1, 0, 900001 + r * (C + 1) + c);
      else if (lf >= 0 && d[lf] && !(rt >= 0 && d[rt])) pousser(lf, rt, x, y, 1, 0, 900001 + r * (C + 1) + c);
    }
    return out;
  }
  if (m.ville && m.kind === 'square') {
    const V = m.ville;
    (V.bat || []).forEach((b, k) => {
      if (b.t && b.t !== 'logis') return;
      const P = pts(b.p);
      if (P.length !== 4 || !batDebout(m, P)) return;
      const [a, bb] = P, g = centre(P);
      const L = Math.hypot(bb[0] - a[0], bb[1] - a[1]) || 1;
      let nx = -(bb[1] - a[1]) / L, ny = (bb[0] - a[0]) / L;
      const mx = (a[0] + bb[0]) / 2, my = (a[1] + bb[1]) / 2;
      if ((mx - g[0]) * nx + (my - g[1]) * ny < 0) { nx = -nx; ny = -ny; }
      const n = L > S * 2.2 ? 2 : 1;
      for (let q = 0; q < n; q++) {
        const t = n === 1 ? 0.5 : 0.3 + 0.4 * q;
        const x = a[0] + (bb[0] - a[0]) * t, y = a[1] + (bb[1] - a[1]) * t;
        const i = cellAt(m, x - nx * S * 0.3, y - ny * S * 0.3);
        out.push({ x: r1(x), y: r1(y), nx: r1(nx * 100) / 100, ny: r1(ny * 100) / 100, l: S * 0.5, i, j: cellAt(m, x + nx * S * 0.5, y + ny * S * 0.5), h: h01(k * 7919 + q * 104729 + 3) });
      }
    });
  }
  return out;
}

/**
 * Lanternes d'une ville : le long des grandes rues et des rues (un pas régulier, de part et d'autre), aux coins de la
 * place du marché, de chaque côté des portes de l'enceinte. { x, y, h }. Au plus 90.
 * @param {any} m
 */
export function lanternesDe(m) {
  const out = [];
  const V = m?.ville;
  if (!V || m.kind !== 'square') return out;
  const S = m.cell;
  const ok = (x, y) => { const i = cellAt(m, x, y); return i >= 0 && casePermise(m, i) && m.cells[i] !== SQ.water && m.cells[i] !== SQ.rock; };
  const proche = (x, y, d) => out.some((l) => Math.hypot(l.x - x, l.y - y) < d);
  for (const g of V.portes || []) {
    const L = Math.hypot(num(g.dx), num(g.dy)) || 1, nx = -num(g.dy) / L, ny = num(g.dx) / L, hw = num(g.w, S * 2) / 2 + S * 0.5;
    for (const s of [-1, 1]) { const x = num(g.x) + nx * hw * s, y = num(g.y) + ny * hw * s; const i = cellAt(m, num(g.x), num(g.y)); if (i >= 0 && casePermise(m, i)) out.push({ x: r1(x), y: r1(y), h: h01(out.length * 31 + 5), porte: true }); }
  }
  for (const pl of V.places || []) {
    if (pl.k !== 'marche') continue;
    const P = pts(pl.p), g = centre(P);
    for (const q of P) { const x = q[0] + (g[0] - q[0]) * 0.12, y = q[1] + (g[1] - q[1]) * 0.12; if (ok(x, y) && !proche(x, y, S * 3)) out.push({ x: r1(x), y: r1(y), h: h01(out.length * 31 + 5) }); }
  }
  const rues = (V.rues || []).filter((r) => r.k === 2 || r.k === 3).sort((a, b) => a.k - b.k);
  for (const r of rues) {
    const P = pts(r.p);
    const pas = S * (r.k === 2 ? 6 : 9);
    let reste = pas * 0.5, cote = 1;
    for (let k = 1; k < P.length && out.length < 90; k++) {
      const [x0, y0] = P[k - 1], [x1, y1] = P[k];
      const L = Math.hypot(x1 - x0, y1 - y0);
      if (!L) continue;
      const nx = -(y1 - y0) / L, ny = (x1 - x0) / L, off = num(r.w, S) / 2 * 0.72;
      let t = reste;
      while (t < L && out.length < 90) {
        const x = x0 + ((x1 - x0) * t) / L + nx * off * cote, y = y0 + ((y1 - y0) * t) / L + ny * off * cote;
        if (ok(x, y) && !proche(x, y, S * 3.5)) { out.push({ x: r1(x), y: r1(y), h: h01(out.length * 31 + 5) }); cote = -cote; }
        t += pas;
      }
      reste = t - L;
    }
  }
  return out.slice(0, 90);
}

/**
 * Cheminées qui fument (ville) : au faîtage de quelques maisons (plus quand il fait froid ou qu'il neige), au plus 28.
 * { x, y, h }.
 * @param {any} m @param {{ froid?: boolean }} [o]
 */
export function fumeesDe(m, o = {}) {
  const out = [];
  const V = m?.ville;
  if (!V || m.kind !== 'square') return out;
  const part = o.froid ? 0.2 : 0.09;
  const sd = graine(`${m.gen?.seed || ''}|fumees`);
  (V.bat || []).forEach((b, k) => {
    if (out.length >= 28 || (b.t && b.t !== 'logis')) return;
    if (h01(sd + k * 2246822519) > part) return;
    const P = pts(b.p);
    if (P.length < 3 || !batDebout(m, P)) return;
    const [x, y] = centre(P);
    out.push({ x: r1(x), y: r1(y), h: h01(sd + k * 3266489917 + 1) });
  });
  return out;
}

/** Villages d'une région (route et village des hexagones) : de petites fenêtres allumées la nuit. { x, y, h }. */
export function villagesDe(m) {
  const out = [];
  if (!m?.feat || m.feat.length !== m.n || palOf(m) !== 'terrain') return out;
  const R = m.kind === 'square' ? m.cell * 0.55 : m.cell;
  for (let i = 0; i < m.n; i++) {
    if (!casePermise(m, i) || !(featMask(m.feat[i]) & FEAT.village)) continue;
    const [x, y] = cellCenter(m, i);
    for (const [dx, dy, k] of [[-0.18, 0.12, 0], [0.2, -0.02, 1]]) out.push({ x: r1(x + dx * R), y: r1(y + dy * R), h: h01(i * 13 + k) });
  }
  return out;
}

// ------------------------------------------------------------ soleil, nuit
/**
 * Ombre des murs au soleil (dehors, horloge réglée, ciel assez clair) : { dx, dy } en cases (direction opposée au
 * soleil : à l'ouest le matin, au nord à midi, à l'est le soir ; longue quand le soleil est bas), force 0..1 ; null la
 * nuit, sous un ciel couvert, dans la brume ou sous la pluie (lumière diffuse : l'ombre conventionnelle reste).
 * @param {any} l lumière du monde (lumiereDuMonde)
 */
export function ombreSoleil(l) {
  if (!l?.actif || !(num(l.soleil) > 0.2)) return null;
  const ciel = l.temps?.ciel || 'clear';
  if (l.effet?.genre || ciel === 'overcast' || ciel === 'fog') return null;
  // le soleil se lève à l'est, passe au sud à midi (60° au plus haut), se couche à l'ouest ; un mur d'une demi-case
  // porte une ombre de 0,5 / tan(hauteur) cases, à l'opposé du soleil
  const t = clamp((num(l.minute) - 330) / (1110 - 330), 0, 1);
  const a = Math.PI * t;
  const hauteur = (Math.PI / 3) * Math.max(Math.sin(a), 0.12);
  const long = clamp(0.5 / Math.tan(hauteur), 0.3, 2.2);
  const force = Math.round(clamp(num(l.soleil), 0, 1) * (ciel === 'cloudy' ? 0.6 : 1) * 100) / 100;
  return { dx: Math.round(-Math.cos(a) * long * 1000) / 1000, dy: Math.round(-Math.sin(a) * long * 1000) / 1000, long: Math.round(long * 100) / 100, force };
}

/**
 * La scène de vie d'une carte : ce qui s'y voit et ce qui y bouge. o : { lumiere (lumière du monde vue par l'appareil),
 * coupe (MJ : ni météo ni heure sur cette carte), vus (Uint8Array : cases vues quand la vision est active, sinon null) }.
 * Renvoie { nature, dehors, ciel: null | { genre, force, vent }, moment: null | { phase, moment, soleil, nuit, voile },
 * nuit (0..1), ombre (soleil dehors), rayons (soleil par les fenêtres), feux, fenetres, fenetresAllumees, lanternes,
 * fumees, villages, eau (cases), cle }.
 * @param {any} m @param {{ lumiere?: any, coupe?: boolean, vus?: Uint8Array | null }} [o]
 */
export function sceneVie(m, o = {}) {
  const nature = natureCarte(m);
  const dehors = aDehors(nature);
  const l = o.lumiere && typeof o.lumiere === 'object' ? o.lumiere : null;
  const coupe = !!o.coupe;
  const effet = l?.effet?.genre ? l.effet : null;
  // la météo tombe dehors ; dedans, elle ne se voit que par les fenêtres
  const ciel = !coupe && effet ? { genre: effet.genre, force: clamp(num(effet.force, 0.5), 0.2, 1), vent: clamp(num(effet.vent), 0, 1) } : null;
  const moment = !coupe && l?.actif ? { phase: l.phase, moment: l.moment, soleil: clamp(num(l.soleil, 1), 0, 1), nuit: Math.round((1 - clamp(num(l.soleil, 1), 0, 1)) * 1000) / 1000, voile: l.voile || null } : null;
  const nuit = moment ? moment.nuit : 0;
  const vu = (i) => !o.vus || (i >= 0 && o.vus[i] > 0);
  const feux = m?.cells ? feuxDe(m).filter((x) => vu(x.i)) : [];
  const fen = m?.cells ? fenetresDe(m) : [];
  const ville = nature === 'ville';
  const froid = ciel?.genre === 'neige' || ciel?.genre === 'neige-fondue' || (l?.temps?.temp != null && l.temps.temp <= 1);
  const out = {
    v: VIE_V, nature, dehors, coupe,
    ciel: dehors || fen.length ? ciel : null,
    moment: dehors || fen.length ? moment : null,
    nuit,
    ombre: dehors && !coupe && (ville || nature === 'batiment' || nature === 'dehors') ? ombreSoleil(l) : null,
    // le soleil entre par les fenêtres (tache de lumière au sol, dans la pièce), au rez-de-chaussée comme à l'étage
    rayons: !coupe && fen.length ? ombreSoleil(l) : null,
    feux,
    fenetres: fen,
    // fenêtres allumées : à la tombée de la nuit, de plus en plus ; tard dans la nuit, moins (les gens dorment)
    // (un lieu qu'on visite, au plan, garde toutes les siennes allumées)
    fenetresAllumees: nuit > 0.3 ? fen.filter((w) => !ville || w.h < (l?.phase === 'night' ? 0.45 : 0.75) * clamp((nuit - 0.25) / 0.45, 0, 1)) : [],
    lanternes: ville && nuit > 0.45 ? lanternesDe(m) : [],
    fumees: ville ? fumeesDe(m, { froid }) : [],
    villages: (nature === 'region' || nature === 'monde') && nuit > 0.45 ? villagesDe(m) : [],
    eau: m?.cells ? casesEau(m) : [],
  };
  // seulement les fenêtres dont le dedans est vu (vision active), et dehors seulement si la carte en a un
  out.fenetres = out.fenetres.filter((w) => vu(w.i));
  out.fenetresAllumees = out.fenetresAllumees.filter((w) => vu(w.i));
  out.cle = cleScene(out);
  return out;
}
/** Clé courte d'une scène (pour savoir si le calque fixe doit être refait). */
export function cleScene(s) {
  return [s.nature, s.coupe ? 1 : 0, s.ciel ? `${s.ciel.genre}:${s.ciel.force}:${s.ciel.vent}` : '-', s.moment ? `${s.moment.phase}:${Math.round(s.nuit * 20)}` : '-',
    s.ombre ? `${Math.round(s.ombre.dx * 10)}:${Math.round(s.ombre.dy * 10)}:${Math.round(s.ombre.force * 10)}` : '-', s.rayons ? `${Math.round(s.rayons.dx * 10)}:${Math.round(s.rayons.dy * 10)}` : '-', s.feux.length, s.fenetres.length, s.fenetresAllumees.length, s.lanternes.length, s.fumees.length, s.villages.length, s.eau.length].join('|');
}

/**
 * Ce qui bouge dans une scène (calque animé) : pluie, neige, brume, éclairs, feux, eau, fumées, lanternes. Rien dedans
 * sauf feux et eau (et la pluie sur les vitres).
 * @param {ReturnType<typeof sceneVie>} s
 */
export function effetsAnimes(s) {
  const out = [];
  if (s.dehors && s.ciel) {
    const g = s.ciel.genre;
    if (g === 'pluie' || g === 'orage' || g === 'neige-fondue') out.push('pluie');
    if (g === 'neige' || g === 'neige-fondue') out.push('neige');
    if (g === 'brume') out.push('brume');
    if (g === 'orage') out.push('eclair');
  }
  if (!s.dehors && s.ciel && (s.ciel.genre === 'pluie' || s.ciel.genre === 'orage') && s.fenetres.length) out.push('vitres');
  if (s.feux.length) out.push('feux');
  if (s.lanternes.length || s.villages.length) out.push('lanternes');
  if (s.eau.length || s.nature === 'region' || s.nature === 'monde') out.push('eau'); // rivières : relevées sur le dessin
  if (s.fumees.length) out.push('fumee');
  return out;
}

// ------------------------------------------------------------ appareil : animé, fixe (core/vie-cartes-logique.js)
export { REGLAGES_VIE, modeVie, QUALITES_VIE, decisionVie, IPS_MIN, doitTourner, intervalleVie } from '../core/vie-cartes-logique.js';

// ------------------------------------------------------------ manières de l'encre
/**
 * Manière de chaque effet dans une encre (jour ou nuit) : traits et couleurs dérivés des couleurs de l'encre (aucune
 * couleur propre, sauf la flamme : la lumière d'un feu est la même partout, comme celle du voile de vision).
 * pluie : fil (trait net) | hachure (taille-douce) | craie (tirets poudreux) | lavis (traînées larges et pâles) | plume ;
 * neige : point | croix | craie | tache | etoile ; brume : voile | hachure | craie | lavis ; nuit : voile | hachure | lavis
 * | craie | enlumine ; ombre : aplat | hachure | estompe | lavis | sepia ; feu : halo | rayons ; eau : reflet | hachure |
 * craie | lavis | or ; fumee : voile | trait | craie | lavis | volute.
 * @param {any} e encre (shared/encres.js)
 */
export function maniereVie(e) {
  const id = e?.id || 'topo';
  const nuitEncre = e?.mode === 'nuit';
  const papier = e?.papier?.fond || '#F3F6F8', trait = e?.trait?.couleur || '#111A22', eauT = e?.sols?.eauTrait || '#2A6F90', or = e?.dessin?.dore || '#C8102E';
  const base = {
    topo: { pluie: 'fil', neige: 'point', brume: 'voile', nuit: 'voile', ombre: 'aplat', feu: 'halo', eau: 'reflet', fumee: 'voile' },
    'taille-douce': { pluie: 'hachure', neige: 'croix', brume: 'hachure', nuit: 'hachure', ombre: 'hachure', feu: 'rayons', eau: 'hachure', fumee: 'trait' },
    enseigne: { pluie: 'craie', neige: 'craie', brume: 'craie', nuit: 'craie', ombre: 'estompe', feu: 'halo', eau: 'craie', fumee: 'craie' },
    carnet: { pluie: 'lavis', neige: 'tache', brume: 'lavis', nuit: 'lavis', ombre: 'lavis', feu: 'halo', eau: 'lavis', fumee: 'lavis' },
    codex: { pluie: 'plume', neige: 'etoile', brume: 'voile', nuit: 'enlumine', ombre: 'sepia', feu: 'halo', eau: 'or', fumee: 'volute' },
  }[id] || null;
  const b = base || { pluie: 'fil', neige: 'point', brume: 'voile', nuit: 'voile', ombre: 'aplat', feu: 'halo', eau: 'reflet', fumee: 'voile' };
  // couleurs : la pluie au trait de l'eau (encre de jour) ou claire (encre de nuit) ; la gravure et la craie au trait
  const pluie = b.pluie === 'hachure' || b.pluie === 'craie' ? trait : nuitEncre ? melange(eauT, '#FFFFFF', 0.25) : melange(eauT, trait, 0.35);
  const neige = nuitEncre || b.neige === 'craie' ? melange(trait, '#FFFFFF', 0.4) : melange(eauT, papier, 0.35);
  const brume = nuitEncre ? melange(trait, papier, 0.45) : b.brume === 'hachure' ? trait : '#FFFFFF';
  const ombre = b.ombre === 'sepia' ? trait : nuitEncre ? '#000000' : b.ombre === 'lavis' ? melange(eauT, trait, 0.5) : trait;
  const reflet = b.eau === 'or' ? or : b.eau === 'hachure' ? eauT : nuitEncre ? melange(eauT, '#FFFFFF', 0.55) : '#FFFFFF';
  const fumee = b.fumee === 'trait' || b.fumee === 'volute' ? trait : nuitEncre ? melange(trait, papier, 0.35) : melange(trait, papier, 0.62);
  return {
    id, nuitEncre, ...b,
    couleurs: { pluie, neige, brume, ombre, reflet, fumee, trait, papier, or, feu: '#FFB75A', coeur: '#FFF1C8', vitre: melange(eauT, papier, 0.4) },
    // opacités les plus fortes : discrètes, la carte reste lisible (les noms ne sont jamais dessous)
    alpha: {
      pluie: b.pluie === 'lavis' ? 0.28 : b.pluie === 'craie' ? 0.6 : nuitEncre ? 0.6 : 0.55,
      neige: nuitEncre ? 0.85 : 0.75,
      brume: b.brume === 'hachure' ? 0.26 : nuitEncre ? 0.26 : 0.42,
      ombre: nuitEncre ? 0.34 : b.ombre === 'lavis' ? 0.2 : b.ombre === 'hachure' ? 0.55 : 0.2,
      nuit: nuitEncre ? 0.45 : 1,
      reflet: b.eau === 'or' ? 0.7 : 0.55,
      fumee: b.fumee === 'trait' || b.fumee === 'volute' ? 0.42 : 0.3,
    },
    // épaisseur des traits (pixels d'écran) : jamais de filet fin en taille-douce (1,5 px au moins)
    trait: { pluie: b.pluie === 'hachure' ? 1.5 : b.pluie === 'lavis' ? 3.2 : b.pluie === 'craie' ? 1.8 : 1.3, neige: b.neige === 'tache' ? 2.6 : 1.6 },
  };
}

/**
 * Voile de la nuit (et de l'aube, du crépuscule) sur le dehors, pour une encre : { r, g, b, a } (sRGB, mélange
 * « multiplier »), plus léger sur une encre de nuit (déjà sombre) ; null en plein jour.
 * @param {any} moment @param {ReturnType<typeof maniereVie>} man
 */
export function voileNuit(moment, man) {
  const v = moment?.voile;
  if (!v || !(num(v.a) > 0.005)) return null;
  // sur la carte, la nuit est plus profonde que la teinte de l'interface (les fenêtres et les lanternes s'y voient)
  const k = { night: 1.55, evening: 1.45, dusk: 1.2, dawn: 1.2 }[moment.phase] || 1;
  const a = Math.round(clamp(num(v.a) * k * man.alpha.nuit * (man.nuit === 'lavis' ? 0.85 : 1), 0, 0.62) * 1000) / 1000;
  return a > 0.005 ? { r: num(v.r), g: num(v.g), b: num(v.b), a } : null;
}

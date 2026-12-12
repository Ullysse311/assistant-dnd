/* 4.0 (chantier lieux-chateau) : GÉNÉRATEUR DE CHÂTEAUX — manoir fortifié, château, fort ou citadelle ; trois tailles ;
   souterrains, rez-de-chaussée, étage (chemin de ronde, appartements, salle d'armes) et sommet du donjon. Branché dans
   le moteur des bâtiments (shared/lieux.js : genererBatiment({ type: 'chateau', … }), même sortie, mêmes contrôles) ; les
   outils de construction (pièces, murs, portes, mobilier, passages, étiquettes) sont ceux des autres bâtiments, prêtés
   par lieux.js (OUTILS) : ce module ne l'importe pas (pas de cycle). Logique pure, reproductible par graine.

   Conventions propres au château (lues par le dessin, views/_carte-batiment.js) :
   - MAÇONNERIE : une case « # » dont le sol vaut « k » (pierre de taille : courtines, tours, donjon, châtelet, bastions)
     ou « v » (mur bas en moellons du manoir). Elle arrête le passage et la vue (règle des cases « # »). Au sous-sol, « # »
     reste la roche. Aux étages, une case « # » de sol « _ » est le VIDE (air libre au-dessus de la cour ou des toits).
   - PARAPET CRÉNELÉ : une arête « w » entre une maçonnerie haute et le dehors (rez-de-chaussée), ou entre un sol à l'air
     libre (chemin de ronde, sommet, plate-forme de bastion : sol « k ») et le vide (étages). Le côté de la cour d'un
     chemin de ronde n'a pas de mur (« _ » : le vide arrête déjà le passage).
   - MEURTRIÈRE : une fenêtre « n » entre une pièce et la maçonnerie (dessinée en fente qui traverse le mur).
   - Plusieurs passages vers un même niveau : `vers<n>` puis `vers<n>a`, `vers<n>b`… (relierEtages les relie tous).
   Seules opérations utilisées pour décider : + − × ÷, plancher (comme mapgen.js et lieux.js). */

export const VARIANTES_CHATEAU = Object.freeze(['manoir', 'chateau', 'citadelle']);
/** Options par défaut : souterrains (cave), étages (etage), douves et pont-levis (cour). */
export function optionsChateau(variante, taille) {
  if (variante === 'manoir') return { cave: taille === 'l', etage: true, cour: false };
  if (variante === 'citadelle') return { cave: true, etage: true, cour: true };
  return { cave: true, etage: true, cour: taille !== 's' };
}

// ------------------------------------------------------------ noms des pièces (langue du MJ à la génération)
export const NOMS_CHATEAU = {
  fr: {
    porche: 'Passage de la porte', corpsGarde: 'Garde', tour: 'Tour', tourNO: 'Tour nord-ouest', tourNE: 'Tour nord-est', tourSO: 'Tour sud-ouest', tourSE: 'Tour sud-est',
    salleBasse: 'Salle basse', celDonjon: 'Réserve du donjon', grandeSalle: 'Grande salle', cuisine: 'Cuisines', chapelle: 'Chapelle', ecurie: 'Écuries',
    forge: 'Forge', caserne: 'Logis de la garnison', grenier: 'Grenier', magasin: 'Magasin aux vivres', cour: 'Cour', jardin: 'Potager', douves: 'Douves', lice: 'Lice',
    ronde: 'Chemin de ronde', salleArmes: 'Salle d’armes', salleHerse: 'Salle de la herse', chambreSeigneur: 'Chambre du seigneur', cabinet: 'Cabinet du seigneur',
    salleTir: 'Salle de tir', sommet: 'Sommet du donjon', sommetTour: 'Sommet de la tour', gardesSout: 'Salle des gardes', couloirCachots: 'Couloir des cachots', cachot: 'Cachot',
    cellier: 'Cellier', tunnel: 'Passage secret', tresor: 'Trésor', logis: 'Logis', vestibule: 'Vestibule', chambre: 'Chambre', oratoire: 'Oratoire', bibliotheque: 'Bibliothèque',
    cave: 'Cave', cache: 'Cachette', casemate: 'Casemate', bastion: 'Bastion', dortoir: 'Dortoir', refectoire: 'Réfectoire', arsenal: 'Arsenal', commandant: 'Logis du commandant',
    bureauCdt: 'Bureau du commandant', placeArmes: 'Place d’armes', citerne: 'Citerne', poudre: 'Magasin souterrain', fosse: 'Fossé', etage: 'Étage', souterrains: 'Souterrains',
    sommetN: 'Sommet', etageN: 'Étage et chemin de ronde', remparts: 'Remparts', porterie: 'Porterie',
  },
  en: {
    porche: 'Gate passage', corpsGarde: 'Guards', tour: 'Tower', tourNO: 'North-west tower', tourNE: 'North-east tower', tourSO: 'South-west tower', tourSE: 'South-east tower',
    salleBasse: 'Lower hall', celDonjon: 'Keep storeroom', grandeSalle: 'Great hall', cuisine: 'Kitchens', chapelle: 'Chapel', ecurie: 'Stables',
    forge: 'Smithy', caserne: 'Garrison quarters', grenier: 'Granary', magasin: 'Victual store', cour: 'Bailey', jardin: 'Kitchen garden', douves: 'Moat', lice: 'Lists',
    ronde: 'Wall walk', salleArmes: 'Armoury', salleHerse: 'Portcullis chamber', chambreSeigneur: 'Lord’s chamber', cabinet: 'Lord’s study',
    salleTir: 'Archers’ room', sommet: 'Keep roof', sommetTour: 'Tower roof', gardesSout: 'Guard post', couloirCachots: 'Cell block', cachot: 'Cell',
    cellier: 'Cellar', tunnel: 'Secret passage', tresor: 'Treasury', logis: 'Manor house', vestibule: 'Entrance hall', chambre: 'Bedchamber', oratoire: 'Oratory', bibliotheque: 'Library',
    cave: 'Cellar', cache: 'Hiding place', casemate: 'Casemate', bastion: 'Bastion', dortoir: 'Barracks', refectoire: 'Mess hall', arsenal: 'Arsenal', commandant: 'Commander’s house',
    bureauCdt: 'Commander’s office', placeArmes: 'Parade ground', citerne: 'Cistern', poudre: 'Underground store', fosse: 'Ditch', etage: 'Upper floor', souterrains: 'Undercroft',
    sommetN: 'Roof', etageN: 'Upper floor and wall walk', remparts: 'Ramparts', porterie: 'Gatehouse',
  },
};

// ------------------------------------------------------------ tailles
/** Enceinte (cases de 5 pieds, murs compris) : [largeur, profondeur]. */
const ENCEINTE = {
  manoir: { s: [18, 14], m: [22, 17], l: [26, 20] },
  chateau: { s: [24, 20], m: [28, 23], l: [34, 27] },
  citadelle: { s: [26, 22], m: [28, 24], l: [34, 28] },
};
/** Côté du donjon (château), des bastions (citadelle). */
const DONJON = { s: 7, m: 9, l: 11 };
const BASTION = 7;
const DOUVES = { s: 2, m: 3, l: 3 };
const varDe = (v) => (VARIANTES_CHATEAU.includes(v) ? v : 'chateau');

/** Cadre du plan : la grille, l'enceinte (F) et ses marges (tour ou bastion, lice, douves, contrescarpe, approche). */
export function cadreChateau(variante, taille, opt = {}) {
  const v = varDe(variante);
  const [W, H] = ENCEINTE[v][taille] || ENCEINTE[v].m;
  const sail = v === 'citadelle' ? 3 : 2;
  const dw = opt.cour ? DOUVES[taille] || 3 : 0;
  const e1 = sail + 1, e2 = e1 + dw;
  const marge = e2 + 2;
  const bas = 2;
  return { cols: W + 2 * marge, rows: H + 2 * marge + bas, F: { x: marge, y: marge, w: W, h: H }, rue: 0, X: { W, H, sail, dw, e1, e2, marge } };
}

// ------------------------------------------------------------ outils propres au château
/** Maçonnerie (case « # » et sol de pierre) sur un rectangle. */
function macon(L, O, x, y, w, h, sol = 'k') {
  for (let r = y; r < y + h; r++) for (let c = x; c < x + w; c++) {
    if (!O.dedans(L, c, r)) continue;
    const i = O.idx(L, c, r);
    L.cells[i] = '#'; L.sol[i] = sol; L.pieceDe[i] = -1;
  }
}
/** Une case de maçonnerie percée (embrasure, débouché) rattachée à une pièce. */
function percer(L, O, p, c, r) {
  if (!O.dedans(L, c, r)) return;
  const i = O.idx(L, c, r);
  L.cells[i] = '.'; L.sol[i] = p.sol; L.pieceDe[i] = p.k;
}
/** Porte posée à un endroit précis (arête entre deux cases), cases de part et d'autre gardées libres. */
function porteIci(L, O, p, c1, r1, c2, r2, code = 'd') {
  O.ecrireArete(L, O.arete(L, c1, r1, c2, r2), code);
  O.garderAutour(L, c1, r1, c2, r2);
  if (p) p.portes.push({ c: c1, r: r1, c2, r2, code });
}
/**
 * Porte d'une pièce vers une case du dehors qui passe `test` (cour, lice : jamais la maçonnerie). score : le plus petit
 * gagne. Évite les angles et les arêtes voisines d'une autre ouverture. Renvoie la porte ou null.
 */
function porteVers(L, O, p, test, code, score) {
  const mur = O.murCommun(L, p, null).filter((x) => O.lireArete(L, x.e) === 'w' && O.dedans(L, x.c2, x.r2) && L.cells[O.idx(L, x.c2, x.r2)] !== '#' && test(x.c2, x.r2));
  const libre = (x) => !L.occ[O.idx(L, x.c, x.r)] && !L.occ[O.idx(L, x.c2, x.r2)] && !L.plat[O.idx(L, x.c, x.r)];
  const ouvert = (c, r, c2, r2) => O.dedans(L, c, r) && O.dedans(L, c2, r2) && !'w_'.includes(O.lireArete(L, O.arete(L, c, r, c2, r2)));
  const voisine = (x) => (x.r === x.r2 ? [[0, 1], [0, -1]] : [[1, 0], [-1, 0]]).some(([dc, dr]) => ouvert(x.c + dc, x.r + dr, x.c2 + dc, x.r2 + dr));
  const angle = (x) => (x.r === x.r2 ? [[0, 1], [0, -1]] : [[1, 0], [-1, 0]]).some(([dc, dr]) => !O.dedans(L, x.c + dc, x.r + dr) || L.pieceDe[O.idx(L, x.c + dc, x.r + dr)] !== p.k || !O.dedans(L, x.c2 + dc, x.r2 + dr) || L.cells[O.idx(L, x.c2 + dc, x.r2 + dr)] === '#');
  let cand = mur.filter((x) => libre(x) && !voisine(x) && !angle(x));
  if (!cand.length) cand = mur.filter((x) => libre(x) && !voisine(x));
  if (!cand.length) cand = mur.filter(libre);
  if (!cand.length) return null;
  const x = cand.slice().sort((a, b) => score(a) - score(b) || a.e[1] - b.e[1])[0];
  porteIci(L, O, p, x.c, x.r, x.c2, x.r2, code);
  return x;
}
/** Porte entre deux pièces (mur commun), au plus près de `vers` (c, r) s'il est donné, sinon au milieu. */
function porteEntre(L, O, R, a, b, code = 'd', vers = null) {
  if (!vers) return O.porte(L, R, a, b, code, 'milieu');
  return O.porte(L, R, a, b, code, (x) => Math.abs(x.c - vers.c) + Math.abs(x.r - vers.r));
}
/** Escalier, échelle ou trappe vers un autre niveau, identifiant donné (vers1, vers1a…). */
function monter(L, O, p, t, c, r, rot, id, nom, o = {}) {
  const it = O.poser(L, p, t, c, r, rot, { id, nom, libre: true, passage: true, ...(o.gm ? { gm: true } : {}) });
  if (it) { const b = O.boite(it); for (let y = b.r; y < b.r + b.h; y++) for (let x = b.c; x < b.c + b.w; x++) L.garde[O.idx(L, x, y)] = 1; }
  return it;
}
/** Premier emplacement qui convient parmi des candidats [c, r, rot] (l'autre niveau reprend celui-là). */
function monterSur(L, O, p, t, cands, id, nom) {
  for (const [c, r, rot] of cands) { const it = monter(L, O, p, t, c, r, rot, id, nom); if (it) return it; }
  return null;
}
/** Meurtrières : une fente au milieu de chaque côté demandé (deux sur un long côté) quand la pièce y touche la maçonnerie. */
function meurtrieres(L, O, p, cotes) {
  for (const s of cotes) {
    const list = [];
    if (s === 'n' || s === 's') { const r = s === 'n' ? p.y : p.y + p.h - 1, r2 = s === 'n' ? r - 1 : r + 1; for (let c = p.x; c < p.x + p.w; c++) list.push([c, r, c, r2]); } else { const c = s === 'w' ? p.x : p.x + p.w - 1, c2 = s === 'w' ? c - 1 : c + 1; for (let r = p.y; r < p.y + p.h; r++) list.push([c, r, c2, r]); }
    const at = list.length >= 6 ? [Math.floor(list.length / 3), Math.floor((2 * list.length) / 3)] : [Math.floor((list.length - 1) / 2)];
    for (const k of at) {
      const [c, r, c2, r2] = list[k];
      if (!O.dedans(L, c2, r2) || L.cells[O.idx(L, c2, r2)] !== '#' || L.pieceDe[O.idx(L, c, r)] !== p.k) continue;
      const e = O.arete(L, c, r, c2, r2);
      if (O.lireArete(L, e) === 'w') O.ecrireArete(L, e, 'n');
    }
  }
}
/** Parapets du rez-de-chaussée : arête « w » entre la maçonnerie haute et le dehors (sol d'extérieur, hors des pièces). */
function parapets0(L, O) {
  const DEHORS = 'hteps';
  for (let r = 0; r < L.rows; r++) for (let c = 0; c < L.cols; c++) {
    const i = O.idx(L, c, r);
    if (L.cells[i] !== '#' || L.sol[i] !== 'k') continue;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const c2 = c + dc, r2 = r + dr;
      if (!O.dedans(L, c2, r2)) continue;
      const j = O.idx(L, c2, r2);
      if (L.cells[j] === '#' || L.pieceDe[j] >= 0 || !DEHORS.includes(L.sol[j])) continue;
      const e = O.arete(L, c, r, c2, r2);
      if (O.lireArete(L, e) === '_') O.ecrireArete(L, e, 'w');
    }
  }
}
/** Étiquette d'un lieu du dehors (cour, potager, douves) au centre d'un rectangle libre, petite. */
function etiquetteDehors(L, ctx, id, txt, c, r, w = 4, size = 1) {
  const s = ctx.cell;
  if (c && typeof c === 'object') { w = c.w; r = c.r; c = c.c; }
  L.labels.push({ id, x: Math.round((c + 0.5) * s * 10) / 10, y: Math.round((r + 0.5) * s * 10) / 10, text: txt.slice(0, 120), size, k: 'p', lw: w, lh: 1 });
}
/**
 * Place libre pour un nom du dehors : une suite de w cases libres sur une ligne (ni mur, ni pièce, ni meuble, ni objet à
 * plat) qui passe `dans`, la plus proche de (c, r). Renvoie { c (milieu), r, w } ou, faute de place, la position donnée.
 */
function placeLibre(L, O, c, r, w, dans) {
  const ok = (x, y) => { if (!O.dedans(L, x, y) || !dans(x, y)) return false; const i = O.idx(L, x, y); return L.cells[i] !== '#' && L.pieceDe[i] === -1 && !L.occ[i] && !L.plat[i]; };
  let best = null;
  for (let y = 0; y < L.rows; y++) for (let x = 0; x + w <= L.cols; x++) {
    let tout = true;
    for (let k = 0; k < w && tout; k++) if (!ok(x + k, y)) tout = false;
    if (!tout) continue;
    const d = Math.abs(x + w / 2 - 0.5 - c) + Math.abs(y - r) * 1.5;
    if (!best || d < best.d) best = { c: x + w / 2 - 0.5, r: y, w, d };
  }
  return best || { c, r, w };
}
/** Arbres, buissons et rochers dehors, loin des murs, des douves, de l'approche et des cases réservées. */
function semerDehors(L, O, R, n, interdit) {
  let pose = 0;
  for (let k = 0; k < n * 12 && pose < n; k++) {
    const c = Math.floor(R() * L.cols), r = Math.floor(R() * L.rows);
    if (interdit(c, r)) continue;
    let ok = true;
    for (let dr = -1; dr <= 1 && ok; dr++) for (let dc = -1; dc <= 1; dc++) {
      const cc = c + dc, rr = r + dr;
      if (!O.dedans(L, cc, rr)) continue;
      const j = O.idx(L, cc, rr);
      if (L.cells[j] === '#' || L.pieceDe[j] !== -1 || L.garde[j] || L.occ[j] || L.sol[j] === 'e' || L.sol[j] === 'p') { ok = false; break; }
    }
    if (!ok) continue;
    if (O.poser(L, null, R() < 0.8 ? 'arbre' : 'plante', c, r)) pose++;
  }
}
/** Poches de dehors qu'aucune porte ne relie au départ : une porte vers une pièce voisine atteinte, sinon de la maçonnerie. */
function fermerPoches(L, O) {
  for (let tour = 0; tour < 8; tour++) {
    const vu = atteint(L, O);
    let reste = -1;
    for (let i = 0; i < L.N; i++) if (L.cells[i] !== '#' && !vu[i] && L.pieceDe[i] === -1) { reste = i; break; }
    if (reste < 0) return;
    // composante de la poche
    const comp = [reste], dans = new Uint8Array(L.N);
    dans[reste] = 1;
    for (let k = 0; k < comp.length; k++) {
      const i = comp[k], c = i % L.cols, r = (i - c) / L.cols;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const c2 = c + dc, r2 = r + dr;
        if (!O.dedans(L, c2, r2)) continue;
        const j = O.idx(L, c2, r2);
        if (dans[j] || L.cells[j] === '#' || L.pieceDe[j] !== -1 || O.lireArete(L, O.arete(L, c, r, c2, r2)) !== '_') continue;
        dans[j] = 1; comp.push(j);
      }
    }
    let fait = false;
    for (const i of comp) {
      const c = i % L.cols, r = (i - c) / L.cols;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const c2 = c + dc, r2 = r + dr;
        if (!O.dedans(L, c2, r2)) continue;
        const j = O.idx(L, c2, r2);
        if (L.pieceDe[j] < 0 || !vu[j] || L.occ[j]) continue;
        porteIci(L, O, L.pieces[L.pieceDe[j]], c2, r2, c, r, 'd');
        fait = true; break;
      }
      if (fait) break;
    }
    if (!fait) for (const i of comp) { L.cells[i] = '#'; L.sol[i] = 'k'; }
  }
}
/** Cases atteintes depuis le départ (portes franchies, murs et fenêtres non). */
function atteint(L, O) {
  const vu = new Uint8Array(L.N);
  if (L.depart < 0) return vu;
  vu[L.depart] = 1;
  const q = [L.depart];
  for (let k = 0; k < q.length; k++) {
    const i = q[k], c = i % L.cols, r = (i - c) / L.cols;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const c2 = c + dc, r2 = r + dr;
      if (!O.dedans(L, c2, r2)) continue;
      const j = O.idx(L, c2, r2);
      if (vu[j] || L.cells[j] === '#') continue;
      const ch = O.lireArete(L, O.arete(L, c, r, c2, r2));
      if (ch === 'w' || ch === 'n') continue;
      vu[j] = 1; q.push(j);
    }
  }
  return vu;
}
/** Un niveau d'étage : tout est vide (« # », sol « _ »). */
function niveauHaut(O, K, n, nom) {
  const L = O.niveau(K.cols, K.rows, n, '#');
  L.nomNiveau = nom;
  return L;
}

// ------------------------------------------------------------ dehors du rez-de-chaussée : herbe, douves, lice, approche
/**
 * Sol du dehors : herbe ; douves (eau) entre e1 et e2 cases de l'enceinte (angles arrondis) ; route d'approche en terre
 * battue de la porte au bas de la carte, pont de bois sur les douves. Renvoie { gc, pont }.
 */
function abords(ctx, L, O, gc, largeurPorte = 2) {
  const { K } = ctx;
  const { W, H, e1, e2, dw } = K.X;
  const x0 = K.F.x, y0 = K.F.y, x1 = x0 + W - 1, y1 = y0 + H - 1;
  for (let r = 0; r < L.rows; r++) for (let c = 0; c < L.cols; c++) {
    const i = O.idx(L, c, r);
    if (L.cells[i] === '#' || L.pieceDe[i] >= 0) continue;
    const dx = c < x0 ? x0 - c : c > x1 ? c - x1 : 0, dy = r < y0 ? y0 - r : r > y1 ? r - y1 : 0;
    const d = dx && dy ? Math.sqrt(dx * dx + dy * dy) : Math.max(dx, dy);
    if (!dx && !dy) continue; // dans l'enceinte : la cour (posée à part)
    L.sol[i] = dw && d > e1 + 0.5 && d <= e2 + 0.5 ? 'e' : 'h';
  }
  // approche : de la porte au bas de la carte (terre battue), pont de bois sur les douves
  const pont = [];
  for (let r = y1 + 1; r < L.rows; r++) for (let c = gc - (r > y1 + e2 ? 1 : 0); c < gc + largeurPorte + (r > y1 + e2 ? 1 : 0); c++) {
    if (!O.dedans(L, c, r)) continue;
    const i = O.idx(L, c, r);
    if (L.cells[i] === '#' || L.pieceDe[i] >= 0) continue;
    if (L.sol[i] === 'e' || (r > y1 + e1 && r <= y1 + e2)) { L.sol[i] = 'p'; pont.push(i); } else L.sol[i] = 't';
  }
  return { pont };
}

// ------------------------------------------------------------ CHÂTEAU
/**
 * Tour d'angle carrée (5 × 5, centrée sur l'angle de l'enceinte) : maçonnerie et salle de 3 × 3. Renvoie la boîte et la
 * pièce (le débouché vers la cour est percé plus tard).
 */
function tourAngle(L, O, cx, cy, nom, sol = 'k') {
  macon(L, O, cx - 2, cy - 2, 5, 5);
  return O.piece(L, 'tour', cx - 1, cy - 1, 3, 3, sol, { nom });
}

function planChateauFort(ctx, O, T) {
  const { P, R, K } = ctx;
  const { W, H, dw, e1, e2 } = K.X;
  const x0 = K.F.x, y0 = K.F.y, x1 = x0 + W - 1, y1 = y0 + H - 1;
  const m = ctx.miroir; // donjon au nord-ouest (sinon au nord-est)
  const S = P.taille;
  const L = O.niveau(K.cols, K.rows, 0, '.');
  ctx.niveaux[0] = L;
  const D = { s: 5, m: 6, l: 7 }[S], Dw = { s: 4, m: 5, l: 5 }[S], Ds = { s: 3, m: 3, l: 4 }[S];
  const KD = DONJON[S];
  const gc = x0 + Math.floor(W / 2) - 1; // première colonne du passage de la porte (2 de large)
  // 1. cour et enceinte
  for (let r = y0 + 1; r < y1; r++) for (let c = x0 + 1; c < x1; c++) L.sol[O.idx(L, c, r)] = 'v';
  macon(L, O, x0, y0, W, 1); macon(L, O, x0, y1, W, 1); macon(L, O, x0, y0, 1, H); macon(L, O, x1, y0, 1, H);
  // 2. tours d'angle et donjon d'angle (côté du miroir)
  const tours = {};
  const coinD = m ? 'NO' : 'NE';
  for (const [k, cx, cy, nom] of [['NO', x0, y0, T.tourNO], ['NE', x1, y0, T.tourNE], ['SO', x0, y1, T.tourSO], ['SE', x1, y1, T.tourSE]]) {
    if (k === coinD) continue;
    tours[k] = { cx, cy, p: tourAngle(L, O, cx, cy, nom) };
  }
  const bx = m ? x0 - 2 : x1 - KD + 3, by = y0 - 2;
  macon(L, O, bx, by, KD, KD);
  const I = { x: bx + 1, y: by + 1, w: KD - 2, h: KD - 2 };
  const hb = Math.max(2, Math.floor(I.h / 2) - 1);
  const resDonjon = O.piece(L, 'celDonjon', I.x, I.y, I.w, hb, 'k', { nom: T.celDonjon });
  const salleBasse = O.piece(L, 'salleBasse', I.x, I.y + hb, I.w, I.h - hb, 'k', { nom: T.salleBasse });
  // 3. châtelet : deux tours de garde, le passage, la herse
  const gb = { x: gc - 3, y: y1 - 2, w: 8, h: 5 };
  macon(L, O, gb.x, gb.y, gb.w, gb.h);
  const garde1 = O.piece(L, 'corpsGarde', gc - 2, y1 - 1, 2, 3, 'k', { nom: T.corpsGarde });
  const garde2 = O.piece(L, 'corpsGarde', gc + 2, y1 - 1, 2, 3, 'k', { nom: T.corpsGarde });
  const porche = O.piece(L, 'porche', gc, y1 - 2, 2, 5, 'k', { nom: T.porche });
  // 4. bâtiments adossés : bande nord (cuisines, grande salle), bande sous le donjon (chapelle, garnison), bande ouest
  //    (écuries, forge), bande sud (grenier ou potager) ; des ruelles d'une case les séparent des tours
  const xn0 = m ? bx + KD + 1 : x0 + 3, xn1 = m ? x1 - 3 : bx - 2; // bande nord, entre la tour et le donjon (ruelle)
  const wn = xn1 - xn0 + 1;
  const wc = Math.max(4, Math.round(wn * 0.34));
  const cuisine = O.piece(L, 'cuisine', m ? xn1 - wc + 1 : xn0, y0 + 1, wc, D, 'c', { nom: T.cuisine });
  const grande = O.piece(L, 'grandeSalle', m ? xn0 : xn0 + wc, y0 + 1, wn - wc, D, 'k', { nom: T.grandeSalle });
  // bande côté donjon : sous le donjon, de la ruelle du donjon à la ruelle de la tour du sud
  const xd = m ? x0 + 1 : x1 - Dw;
  const yd0 = by + KD + 1, yd1 = y1 - 5;
  const hd = yd1 - yd0 + 1;
  const hch = Math.max(4, Math.round(hd * 0.45));
  const chapelle = hd >= 7 ? O.piece(L, 'chapelle', xd, yd0, Dw, hch, 'm', { nom: T.chapelle }) : null;
  const caserne = O.piece(L, 'caserne', xd, chapelle ? yd0 + hch : yd0, Dw, chapelle ? hd - hch : hd, 'p', { nom: T.caserne });
  // bande opposée : écuries puis forge
  const xo = m ? x1 - Dw : x0 + 1;
  const yo0 = y0 + D + 2, yo1 = y1 - 5;
  const ho = yo1 - yo0 + 1;
  const hf = ho >= 9 ? 4 : 0;
  const ecurie = O.piece(L, 'ecurie', xo, yo0, Dw, ho - hf, 'y', { nom: T.ecurie });
  const forge = hf ? O.piece(L, 'forge', xo, yo0 + ho - hf, Dw, hf, 'k', { nom: T.forge }) : null;
  // bande sud : à gauche et à droite du châtelet, contre la courtine ; grenier d'un côté, potager de l'autre
  const ys = y1 - Ds;
  const sudG = { x: x0 + 3, w: gb.x - 1 - (x0 + 3) }, sudD = { x: gb.x + gb.w + 1, w: x1 - 3 - (gb.x + gb.w + 1) };
  const jardinAGauche = R() < 0.5;
  const zg = jardinAGauche ? sudD : sudG, zj = jardinAGauche ? sudG : sudD;
  const grenier = zg.w >= 3 ? O.piece(L, 'grenier', zg.x, ys, zg.w, Ds, 'p', { nom: T.grenier }) : null;
  // 5. dehors : herbe, douves, lice, approche et pont
  const { pont } = abords(ctx, L, O, gc);
  // potager : terre et carrés, dans la bande sud (dehors, sans mur)
  for (let r = ys; r < y1; r++) for (let c = zj.x; c < zj.x + zj.w; c++) L.sol[O.idx(L, c, r)] = 'h';
  // 6. murs, débouchés des tours, portes
  // débouchés : la tour s'ouvre côté cour (case de maçonnerie percée), la porte sur la case suivante
  const debouche = (t, dirs) => {
    for (const [dc, dr] of dirs) {
      const c = t.cx + dc * 2, r = t.cy + dr * 2; // case de l'anneau au milieu du côté… décalée vers la cour
      const cc = dc ? c : t.cx + (t.cx === x0 ? 1 : -1), rr = dr ? r : t.cy + (t.cy === y0 ? 1 : -1);
      const nc = cc + dc, nr = rr + dr;
      if (!O.dedans(L, nc, nr) || L.cells[O.idx(L, nc, nr)] === '#') continue;
      percer(L, O, t.p, cc, rr);
      t.dc = [cc, rr, nc, nr];
      return true;
    }
    return false;
  };
  for (const [k, t] of Object.entries(tours)) {
    const sx = t.cx === x0 ? 1 : -1, sy = t.cy === y0 ? 1 : -1;
    // vers la cour : d'abord le côté vertical (ruelle le long de la courtine), puis l'autre
    debouche(t, [[0, sy], [sx, 0]]) || debouche(t, [[sx, 0]]);
    t.k = k;
  }
  // donjon : la salle basse s'ouvre au sud, à travers le mur épais (embrasure percée), sur la ruelle de la cour
  const kd = I.x + Math.floor(I.w / 2), kr = by + KD - 1;
  percer(L, O, salleBasse, kd, kr);
  O.murer(L);
  parapets0(L, O);
  for (const t of Object.values(tours)) if (t.dc) porteIci(L, O, t.p, ...t.dc, 'd');
  porteIci(L, O, salleBasse, kd, kr, kd, kr + 1, 'd');
  const dPorte = { c: kd, r: kr, c2: kd, r2: kr + 1 };
  porteEntre(L, O, R, resDonjon, salleBasse, 'l');
  // châtelet : herse (porte fermée) au dehors, vantaux ouverts sur la cour, portes des corps de garde
  for (let c = gc; c < gc + 2; c++) { porteIci(L, O, porche, c, y1 + 2, c, y1 + 3, 'd'); porteIci(L, O, porche, c, y1 - 2, c, y1 - 3, 'o'); }
  porteIci(L, O, porche, gc, y1 + 1, gc - 1, y1 + 1, 'd');
  porteIci(L, O, porche, gc + 1, y1 + 1, gc + 2, y1 + 1, 'd');
  // bâtiments : portes sur la cour (côté opposé à la courtine)
  const cour = (c, r) => c > x0 && c < x1 && r > y0 && r < y1;
  const versCour = (p, cote) => (x) => (cote === 's' ? (x.r2 > x.r ? 0 : 50) : cote === 'e' ? (x.c2 > x.c ? 0 : 50) : cote === 'w' ? (x.c2 < x.c ? 0 : 50) : (x.r2 < x.r ? 0 : 50));
  const milieu = (p, cote, f = 0.5) => (x) => versCour(p, cote)(x) + (cote === 's' || cote === 'n' ? Math.abs(x.c - (p.x + (p.w - 1) * f)) : Math.abs(x.r - (p.y + (p.h - 1) * f)));
  porteVers(L, O, grande, cour, 'd', milieu(grande, 's', m ? 0.35 : 0.65));
  porteEntre(L, O, R, cuisine, grande, 'd');
  porteVers(L, O, cuisine, cour, 'd', milieu(cuisine, 's', 0.5));
  const cDon = m ? 'e' : 'w', cOpp = m ? 'w' : 'e';
  if (chapelle) porteVers(L, O, chapelle, cour, 'd', milieu(chapelle, cDon, 0.7));
  porteVers(L, O, caserne, cour, 'd', milieu(caserne, cDon, 0.4));
  // écuries : grande porte double ouverte
  const eP = porteVers(L, O, ecurie, cour, 'o', milieu(ecurie, cOpp, 0.5));
  if (eP) { const c2 = eP.c, r2 = eP.r + 1; if (O.lireArete(L, O.arete(L, c2, r2, eP.c2, eP.r2 + 1)) === 'w') porteIci(L, O, ecurie, c2, r2, eP.c2, eP.r2 + 1, 'o'); }
  if (forge) { const fP = porteVers(L, O, forge, cour, 'o', milieu(forge, cOpp, 0.5)); if (fP) { const r2 = fP.r + 1; if (O.dedans(L, fP.c, r2) && L.pieceDe[O.idx(L, fP.c, r2)] === forge.k && O.lireArete(L, O.arete(L, fP.c, r2, fP.c2, r2)) === 'w') porteIci(L, O, forge, fP.c, r2, fP.c2, r2, 'o'); } }
  if (grenier) porteVers(L, O, grenier, cour, 'd', milieu(grenier, 'n', 0.5));
  // départ : devant le pont (ou la porte), sur l'approche
  const er = y1 + e2 + 2;
  ctx.entree = { c: gc, r: Math.min(L.rows - 1, er) };
  O.depart(L, gc, Math.min(L.rows - 1, er));
  fermerPoches(L, O);
  // 7. passages entre niveaux (avant le mobilier : leurs cases restent libres)
  const etage = P.options.etage, cave = P.options.cave;
  const esc = {};
  // donjon : escalier vers l'étage contre le mur de la ruelle, vers les souterrains à l'autre bout
  const exUp = m ? I.x + I.w - 1 : I.x, exDn = m ? I.x : I.x + I.w - 1;
  if (etage) esc.donjon = monter(L, O, salleBasse, 'escalier', exUp, I.y + I.h - 2, 0, 'vers1', T.etage);
  if (cave) esc.cave = monter(L, O, salleBasse, 'escalier', exDn, I.y + I.h - 2, 0, 'vers-1', T.souterrains);
  // tours : escalier dans l'angle opposé au débouché ; châtelet : dans le corps de garde
  const lettres = 'abcdefg';
  let nl = 0;
  if (etage) {
    for (const t of Object.values(tours)) {
      const sx = t.cx === x0 ? 1 : -1;
      const c = sx > 0 ? t.cx - 1 : t.cx + 1;
      t.esc = monter(L, O, t.p, 'escalier', c, t.cy - 1, 0, `vers1${lettres[nl]}`, T.etage);
      if (t.esc) { t.id = lettres[nl]; nl++; }
    }
    // couché sur la rangée du fond : jamais devant la porte du passage ici, ni devant celle du chemin de ronde à l'étage
    esc.garde = monterSur(L, O, garde1, 'escalier', [[gc - 2, y1 - 1, 90], [gc - 2, y1 + 1, 90]], `vers1${lettres[nl]}`, T.salleArmes);
    if (esc.garde) { esc.gardeId = lettres[nl]; nl++; }
  }
  // 8. mobilier
  const lgS = grande.w;
  // grande salle : trône sur l'estrade au bout opposé aux cuisines, longues tables et bancs, cheminée, bannières
  const bout = m ? grande.x : grande.x + grande.w - 1;
  const ty = grande.y + Math.floor((grande.h - 1) / 2);
  O.poser(L, grande, 'tapis', m ? bout : bout - 1, ty - 1, 0, { w: 2, h: 3, surGarde: true, nom: P.lang === 'en' ? 'Dais' : 'Estrade' });
  O.poser(L, grande, 'trone', m ? bout : bout, ty, m ? 90 : 270);
  O.poser(L, grande, 'banniere', bout, grande.y, 0);
  O.poser(L, grande, 'banniere', bout, grande.y + grande.h - 1, 0);
  O.contreMur(L, grande, 'cheminee', 'n', Math.max(1, Math.floor(lgS / 2) - 1)) || O.garnir(L, R, grande, ['cheminee'], 'n');
  const lt = Math.max(3, Math.min(6, lgS - 6));
  const tx0 = m ? grande.x + 3 : grande.x + 1;
  for (const ry of [grande.y + 2, grande.y + grande.h - 3]) {
    if (ry - 1 <= grande.y || ry + 1 >= grande.y + grande.h) continue;
    if (O.poser(L, grande, 'table', tx0, ry, 0, { w: lt, libre: true })) {
      O.poser(L, grande, 'banc', tx0, ry - 1, 0, { w: lt, libre: true });
      O.poser(L, grande, 'banc', tx0, ry + 1, 180, { w: lt, libre: true });
      if (!O.toutAtteignable(L, L.depart)) { L.items.splice(-3); for (const yy of [ry - 1, ry, ry + 1]) for (let c = tx0; c < tx0 + lt; c++) L.occ[O.idx(L, c, yy)] = 0; }
    }
  }
  for (const [c, r] of [[grande.x, grande.y], [grande.x + grande.w - 1, grande.y], [grande.x, grande.y + grande.h - 1], [grande.x + grande.w - 1, grande.y + grande.h - 1]]) O.poser(L, grande, 'chandelier', c, r);
  O.lanterne(L, ctx, grande.x + Math.floor(grande.w / 3), ty, 15, 15);
  O.lanterne(L, ctx, grande.x + Math.floor((2 * grande.w) / 3), ty, 15, 15);
  // cuisines
  O.garnir(L, R, cuisine, ['cheminee', 'four', 'four', 'etagere', 'tonneau', 'tonneau', 'caisse', 'chaudron'], 'nwe'.replace(m ? 'w' : 'e', ''));
  O.poser(L, cuisine, 'table', cuisine.x + Math.floor((cuisine.w - 2) / 2), cuisine.y + Math.floor(cuisine.h / 2), 0, { w: 2 });
  // chapelle : autel au fond, bancs, chandeliers
  if (chapelle) {
    const ax = chapelle.x + Math.floor((chapelle.w - 2) / 2);
    O.poser(L, chapelle, 'autel', ax, chapelle.y, 0);
    O.poser(L, chapelle, 'chandelier', ax - 1, chapelle.y);
    O.poser(L, chapelle, 'chandelier', ax + 2, chapelle.y);
    for (let r = chapelle.y + 2; r < chapelle.y + chapelle.h - 1; r += 2) O.poser(L, chapelle, 'banc', m ? chapelle.x + 1 : chapelle.x + chapelle.w - 3, r, 0, { w: 2 });
    O.poser(L, chapelle, 'statue', m ? chapelle.x : chapelle.x + chapelle.w - 1, chapelle.y);
  }
  // garnison : lits superposés le long de la courtine, coffres, table, râtelier
  O.garnir(L, R, caserne, ['lits-superposes', 'lits-superposes', 'lits-superposes', 'lits-superposes', 'ratelier', 'coffre', 'coffre'], m ? 'wns' : 'ens');
  O.poser(L, caserne, 'table', caserne.x + Math.floor((caserne.w - 2) / 2), caserne.y + Math.floor(caserne.h / 2), 0) && O.garnir(L, R, caserne, ['tabouret', 'tabouret', 'brasero'], 'nesw');
  // écuries : stalles (foin), tonneau, sellerie
  for (let r = ecurie.y; r < ecurie.y + ecurie.h; r += 2) O.poser(L, ecurie, 'botte-de-foin', m ? ecurie.x + ecurie.w - 1 : ecurie.x, r);
  O.garnir(L, R, ecurie, ['tonneau', 'sac', 'coffre'], m ? 'e' : 'w');
  O.lanterne(L, ctx, ecurie.x + Math.floor(ecurie.w / 2), ecurie.y + 1, 10, 10);
  if (forge) { O.garnir(L, R, forge, ['forge', 'enclume', 'tonneau', 'ratelier', 'caisse'], m ? 'nse' : 'nsw'); }
  if (grenier) O.garnir(L, R, grenier, ['sac', 'sac', 'tonneau', 'caisse', 'sac', 'tonneau', 'caisse', 'sac'], 'nsew');
  // potager : carrés en rangs, un arbre fruitier
  for (let r = ys; r < y1 - 1; r += 2) for (let c = zj.x + 1; c + 2 <= zj.x + zj.w - 1; c += 3) O.poser(L, null, 'potager', c, r, 0);
  // donjon
  O.garnir(L, R, resDonjon, ['tonneau', 'tonneau', 'caisse', 'caisse', 'sac', 'coffre', 'etagere'], 'nsew');
  O.garnir(L, R, salleBasse, ['ratelier', 'tonneau', 'brasero'], 'nsew');
  // tours : tonneaux et caisses (munitions), un brasero ; corps de garde : table, tabourets, râtelier
  for (const t of Object.values(tours)) O.garnir(L, R, t.p, ['tonneau', 'caisse'], 'nsew');
  for (const g of [garde1, garde2]) O.garnir(L, R, g, ['ratelier', 'tabouret', 'brasero'], 'nsew');
  // porte : herse et pont-levis ; treuil à l'étage
  O.poser(L, porche, 'herse', gc, y1 + 2, 0, { surGarde: true });
  if (dw && pont.length) O.poser(L, null, 'pont-levis', gc, y1 + e1 + 1, 0, { w: 2, h: dw, surGarde: true });
  O.lanterne(L, ctx, gc - 1, y1 + 3, 15, 15);
  O.lanterne(L, ctx, gc + 2, y1 + 3, 15, 15);
  // cour : puits, abreuvoir, cible et mannequin (lice d'entraînement)
  const cx = x0 + Math.floor(W / 2), cy = y0 + D + 2 + Math.floor((y1 - Ds - (y0 + D + 2)) / 2);
  O.poser(L, null, 'puits', cx + (m ? -3 : 2), cy - 1) || O.poser(L, null, 'puits', cx, cy);
  O.poser(L, null, 'mannequin', cx + (m ? 3 : -3), cy + 1);
  O.poser(L, null, 'cible', cx + (m ? 4 : -4), cy - 2);
  O.lanterne(L, ctx, cx, cy, 15, 15);
  // dehors : arbres sur les berges, loin de l'approche et des douves
  semerDehors(L, O, R, 6 + Math.floor(R() * 4), (c, r) => (Math.abs(c - gc) < 5 && r > y1) || (c >= x0 - 3 && c <= x1 + 3 && r >= y0 - 3 && r <= y1 + 3));
  // 9. fenêtres et meurtrières
  for (const t of Object.values(tours)) meurtrieres(L, O, t.p, t.cx === x0 ? (t.cy === y0 ? 'nw' : 'sw') : t.cy === y0 ? 'ne' : 'se');
  meurtrieres(L, O, resDonjon, m ? 'nw' : 'ne');
  meurtrieres(L, O, salleBasse, m ? 'w' : 'e');
  meurtrieres(L, O, garde1, 'sw');
  meurtrieres(L, O, garde2, 'se');
  O.fenetres(L, grande, 3, 's');
  O.fenetres(L, cuisine, 3, 's');
  if (chapelle) O.fenetres(L, chapelle, 2, cDon);
  O.fenetres(L, caserne, 3, cDon);
  meurtrieres(L, O, grande, 'n');
  // 10. noms
  for (const p of L.pieces) O.etiqueter(L, p, ctx.cell, p.nom);
  const dansCour = (c, r) => c > x0 && c < x1 && r > y0 && r < y1;
  etiquetteDehors(L, ctx, 'ncour', T.cour, placeLibre(L, O, cx, cy + 1, 5, dansCour), 0, 0, 2);
  etiquetteDehors(L, ctx, 'njardin', T.jardin, placeLibre(L, O, zj.x + (zj.w - 1) / 2, y1 - 1, Math.min(5, zj.w), (c, r) => c >= zj.x && c < zj.x + zj.w && r >= ys && r < y1), 0, 0, 1);
  if (dw) etiquetteDehors(L, ctx, 'ndouves', T.douves, x0 + Math.floor(W / 4), y1 + e1 + 1 + Math.floor(dw / 2), 6);
  ctx.chateau = { tours, esc, I, bx, by, KD, gc, gb, grande, cuisine, chapelle, caserne, ecurie, forge, garde1, garde2, porche, salleBasse, resDonjon, nl, dPorte };
  if (etage) etageChateau(ctx, O, T);
  if (etage) sommetDonjon(ctx, O, T);
  if (cave) souterrainsChateau(ctx, O, T);
}

/** Étage du château : chemin de ronde sur les courtines, salles de tir des tours, salle d'armes du châtelet, appartements. */
function etageChateau(ctx, O, T) {
  const { R, K } = ctx;
  const { W, H } = K.X;
  const x0 = K.F.x, y0 = K.F.y, x1 = x0 + W - 1, y1 = y0 + H - 1;
  const C = ctx.chateau;
  const m = ctx.miroir;
  const L = niveauHaut(O, K, 1, T.etageN);
  ctx.niveaux[1] = L;
  const { I, bx, by, KD, gc, gb } = C;
  // maçonnerie qui monte : tours, donjon, châtelet
  for (const t of Object.values(C.tours)) macon(L, O, t.cx - 2, t.cy - 2, 5, 5);
  macon(L, O, bx, by, KD, KD);
  macon(L, O, gb.x, gb.y, gb.w, gb.h);
  // pièces : salles de tir des tours, salle d'armes au-dessus du passage, appartements du seigneur dans le donjon
  for (const t of Object.values(C.tours)) t.p1 = O.piece(L, 'salleTir', t.cx - 1, t.cy - 1, 3, 3, 'k', { nom: T.salleTir });
  const armes = O.piece(L, 'salleArmes', gc - 2, y1 - 1, 6, 3, 'k', { nom: T.salleArmes });
  const hb = Math.max(3, Math.floor(I.h / 2) + 1);
  const chambre = O.piece(L, 'chambreSeigneur', I.x, I.y, I.w, hb, 'a', { nom: T.chambreSeigneur });
  const cabinet = O.piece(L, 'cabinet', I.x, I.y + hb, I.w, I.h - hb, 'p', { nom: T.cabinet });
  // chemin de ronde : un tronçon par courtine, d'un ouvrage à l'autre (les cases de l'anneau des ouvrages, débouchés)
  const segs = [];
  const tN = m ? [bx + KD - 1, x1 - 2] : [x0 + 2, bx];
  const tW = [y0 + (m ? KD - 2 : 2), y1 - 2];
  const tE = [y0 + (m ? 2 : KD - 2), y1 - 2];
  segs.push(O.piece(L, 'ronde', tN[0], y0, tN[1] - tN[0] + 1, 1, 'k', { nom: T.ronde }));
  segs.push(O.piece(L, 'ronde', x0, tW[0], 1, tW[1] - tW[0] + 1, 'k', { nom: T.ronde }));
  segs.push(O.piece(L, 'ronde', x1, tE[0], 1, tE[1] - tE[0] + 1, 'k', { nom: T.ronde }));
  segs.push(O.piece(L, 'ronde', x0 + 2, y1, gb.x - (x0 + 2) + 1, 1, 'k', { nom: T.ronde }));
  segs.push(O.piece(L, 'ronde', gb.x + gb.w - 1, y1, x1 - 2 - (gb.x + gb.w - 1) + 1, 1, 'k', { nom: T.ronde }));
  // côté cour du chemin de ronde : un mur bas (arête « w », que le dessin trace en garde-corps léger)
  O.murer(L);
  // portes entre le chemin de ronde et les ouvrages (au bout de chaque tronçon, vers l'intérieur de l'ouvrage)
  const relie = (seg, piece2) => {
    for (const x of O.murCommun(L, seg, piece2)) { porteIci(L, O, seg, x.c, x.r, x.c2, x.r2, 'd'); return true; }
    return false;
  };
  for (const s of segs) for (const p of [...Object.values(C.tours).map((t) => t.p1), armes, chambre, cabinet]) relie(s, p);
  porteEntre(L, O, R, chambre, cabinet, 'l');
  // départ : la salle d'armes (au-dessus du passage), ou le premier tronçon
  O.depart(L, gc, y1);
  // passages : alignés sur ceux du rez-de-chaussée
  const esc0 = C.esc;
  const exUp = m ? I.x + I.w - 1 : I.x;
  if (esc0.donjon) monter(L, O, cabinet, 'escalier', exUp, I.y + I.h - 2, 0, 'vers0', T.salleBasse);
  monter(L, O, cabinet, 'escalier', m ? I.x : I.x + I.w - 1, I.y + I.h - 2, 0, 'vers2', T.sommet);
  for (const t of Object.values(C.tours)) if (t.esc) monter(L, O, t.p1, 'escalier', t.esc.c, t.esc.r, 0, `vers0${t.id}`, T.cour);
  if (esc0.garde) monter(L, O, armes, 'escalier', esc0.garde.c, esc0.garde.r, esc0.garde.rot || 0, `vers0${esc0.gardeId}`, T.corpsGarde);
  // mobilier : appartements (lit, cheminée, tapis, armoire, coffre), cabinet (bureau, bibliothèque, coffre du trésor)
  const lit = O.leLong(L, chambre, 'lit', 'n', O.ordreBord(chambre.w, 1, !m).slice(1));
  O.contreMur(L, chambre, 'cheminee', m ? 'w' : 'e', 1) || O.garnir(L, R, chambre, ['cheminee'], 'nsew');
  O.poser(L, chambre, 'tapis', chambre.x + Math.floor((chambre.w - 2) / 2), chambre.y + 1, 0, { w: 2, h: 2, surGarde: true });
  O.garnir(L, R, chambre, ['armoire', 'coffre', 'fauteuil', 'chandelier', 'baignoire'], 'nsew');
  if (lit) O.poser(L, chambre, 'coffre', lit.c, lit.r + 2, 180);
  O.garnir(L, R, cabinet, ['bureau', 'bibliotheque', 'coffre', 'chandelier', 'fauteuil'], 'nsew');
  O.garnir(L, R, armes, ['ratelier', 'ratelier', 'mannequin', 'coffre'], 'nsew');
  O.poser(L, armes, 'treuil', gc, y1 + 1, 0) || O.poser(L, armes, 'treuil', gc, y1, 0);
  for (const t of Object.values(C.tours)) O.garnir(L, R, t.p1, ['tonneau', 'brasero'], 'nsew');
  for (const s of segs) if (s.w >= 8 || s.h >= 8) O.lanterne(L, ctx, s.x + Math.floor(s.w / 2), s.y + Math.floor(s.h / 2), 10, 10);
  // meurtrières
  for (const t of Object.values(C.tours)) meurtrieres(L, O, t.p1, t.cx === x0 ? (t.cy === y0 ? 'nw' : 'sw') : t.cy === y0 ? 'ne' : 'se');
  meurtrieres(L, O, chambre, m ? 'nw' : 'ne');
  meurtrieres(L, O, cabinet, m ? 'w' : 'e');
  meurtrieres(L, O, armes, 's');
  // noms (un seul « Chemin de ronde » : sur le plus long tronçon)
  const long = segs.slice().sort((a, b) => b.w * b.h - a.w * a.h)[0];
  for (const p of L.pieces) if (p.role !== 'ronde' || p === long) O.etiqueter(L, p, ctx.cell, p.nom);
  ctx.chateau.etage = { armes, chambre, cabinet, segs };
}

/** Sommet du donjon : plate-forme crénelée, escalier, baliste, feu de signal, étendard. */
function sommetDonjon(ctx, O, T) {
  const { R, K } = ctx;
  const C = ctx.chateau;
  const m = ctx.miroir;
  const L = niveauHaut(O, K, 2, T.sommetN);
  ctx.niveaux[2] = L;
  const { I, bx, by, KD } = C;
  const top = O.piece(L, 'sommet', bx, by, KD, KD, 'k', { nom: T.sommet });
  O.murer(L);
  const ex = m ? I.x : I.x + I.w - 1;
  O.depart(L, m ? ex + 1 : ex - 1, I.y + I.h - 1);
  monter(L, O, top, 'escalier', ex, I.y + I.h - 2, 0, 'vers1', T.cabinet);
  O.poser(L, top, 'baliste', bx + 2, by + 2, 0) || O.poser(L, top, 'baliste', bx + 1, by + 1, 0);
  O.poser(L, top, 'brasero', bx + KD - 3, by + 2);
  O.poser(L, top, 'banniere', bx + Math.floor(KD / 2), by + Math.floor(KD / 2), 0, { nom: ctx.P.lang === 'en' ? 'Standard' : 'Étendard' });
  O.garnir(L, R, top, ['tonneau', 'caisse'], 'nsew');
  O.etiqueter(L, top, ctx.cell, top.nom);
}

/** Souterrains : salle des gardes sous le donjon, cellier, couloir des cachots, passage secret vers la contrescarpe. */
function souterrainsChateau(ctx, O, T) {
  const { R, K, P } = ctx;
  const { e2 } = K.X;
  const y0 = K.F.y;
  const C = ctx.chateau;
  const m = ctx.miroir;
  const L = O.niveau(K.cols, K.rows, -1, '#');
  L.nomNiveau = T.souterrains;
  ctx.niveaux[-1] = L;
  const { I } = C;
  const a = Math.max(3, Math.ceil(I.h / 2));
  const gardes = O.piece(L, 'gardesSout', I.x, I.y, I.w, a, 'k', { nom: T.gardesSout });
  const cellier = O.piece(L, 'cellier', I.x, I.y + a, I.w, I.h - a, 't', { nom: T.cellier });
  // couloir des cachots : vers l'intérieur de l'enceinte (sous la bande nord), deux cases de large
  const Lc = { s: 7, m: 10, l: 12 }[P.taille];
  const cy = I.y + a - 2;
  const corrX = m ? I.x + I.w : I.x - Lc;
  const couloir = O.piece(L, 'couloirCachots', corrX, cy, Lc, 2, 'k', { nom: T.couloirCachots });
  const cachots = [];
  let num = 1;
  for (let k = 0; k + 3 <= Lc - 1; k += 3) {
    const cx = m ? corrX + 1 + k : corrX + Lc - 1 - k - 3;
    for (const [yy, hh] of [[cy - 2, 2], [cy + 2, 2]]) cachots.push(O.piece(L, 'cachot', cx, yy, 3, hh, 't', { nom: `${T.cachot} ${num++}` }));
  }
  // chambre du trésor au bout du couloir (porte verrouillée)
  const tx = m ? corrX + Lc : corrX - 4;
  const tresor = O.piece(L, 'tresor', tx, cy - 1, 4, 4, 'k', { nom: T.tresor });
  // passage secret : de la salle des gardes vers la contrescarpe, hors des douves
  const ye = y0 - e2 - 1;
  const tc = m ? I.x + 1 : I.x + I.w - 2;
  const tunnel = O.piece(L, 'tunnel', tc, ye, 1, I.y - ye, 't', { nom: T.tunnel, gm: true });
  O.murer(L);
  porteEntre(L, O, R, gardes, cellier, 'd');
  porteEntre(L, O, R, couloir, gardes, 'd', { c: m ? I.x + I.w - 1 : I.x, r: cy + 1 });
  for (const c of cachots) porteEntre(L, O, R, c, couloir, 'l');
  porteEntre(L, O, R, tresor, couloir, 'l');
  porteIci(L, O, tunnel, tc, I.y - 1, tc, I.y, 's');
  const exDn = m ? I.x : I.x + I.w - 1;
  O.depart(L, m ? exDn + 1 : exDn - 1, I.y + I.h - 2);
  // l'escalier arrive dans le cellier (aligné sur celui de la salle basse)
  const pEsc = L.pieceDe[O.idx(L, exDn, I.y + I.h - 2)] === cellier.k ? cellier : gardes;
  monter(L, O, pEsc, 'escalier', exDn, I.y + I.h - 2, 0, 'vers0', T.salleBasse);
  // sortie du passage : échelle sous une trappe cachée dans l'herbe de la contrescarpe
  monter(L, O, tunnel, 'echelle', tc, ye, 0, 'vers0b', T.tunnel);
  const L0 = ctx.niveaux[0];
  monter(L0, O, null, 'trappe', tc, ye, 0, 'vers-1b', T.tunnel, { gm: true });
  // mobilier : cachots (chaînes, paille), gardes (table, brasero, râtelier), cellier (tonneaux), trésor (coffres)
  for (const c of cachots) { O.poser(L, c, 'chaines', c.x + 1, c.y + (c.y < cy ? 0 : c.h - 1), 0); O.poser(L, c, 'botte-de-foin', c.x + (R() < 0.5 ? 0 : 2), c.y + (c.y < cy ? 0 : c.h - 1)); }
  O.garnir(L, R, gardes, ['ratelier', 'coffre', 'tabouret'], 'nsew');
  O.poser(L, gardes, 'table', gardes.x + Math.floor((gardes.w - 2) / 2), gardes.y + 1, 0);
  O.poser(L, gardes, 'brasero', m ? gardes.x + gardes.w - 1 : gardes.x, gardes.y);
  O.garnir(L, R, cellier, ['tonneau', 'tonneau', 'tonneau', 'caisse', 'sac', 'tonneau', 'etagere', 'caisse'], 'nsew');
  O.garnir(L, R, tresor, ['coffre', 'coffre', 'coffre', 'statue', 'caisse'], 'nsew');
  O.poser(L, couloir, 'brasero', m ? corrX + Lc - 1 : corrX, cy, 0, { off: true });
  for (const p of L.pieces) O.etiqueter(L, p, ctx.cell, p.nom);
  ctx.chateau.cave = { cachots, tresor, tunnel, gardes, cellier, couloir };
}

// ------------------------------------------------------------ MANOIR FORTIFIÉ
function planManoir(ctx, O, T) {
  const { P, R, K } = ctx;
  const { W, H, dw, e1 } = K.X;
  const x0 = K.F.x, y0 = K.F.y, x1 = x0 + W - 1, y1 = y0 + H - 1;
  const m = ctx.miroir; // petite tour au nord-ouest (sinon au nord-est)
  const S = P.taille;
  const L = O.niveau(K.cols, K.rows, 0, '.');
  ctx.niveaux[0] = L;
  const D = { s: 6, m: 7, l: 8 }[S];
  const gc = x0 + Math.floor(W / 2) - 1;
  for (let r = y0 + 1; r < y1; r++) for (let c = x0 + 1; c < x1; c++) L.sol[O.idx(L, c, r)] = 'v';
  // mur bas (moellons), petite tour carrée à un angle nord, porche au sud
  macon(L, O, x0, y0, W, 1, 'v'); macon(L, O, x0, y1, W, 1, 'v'); macon(L, O, x0, y0, 1, H, 'v'); macon(L, O, x1, y0, 1, H, 'v');
  const tcx = m ? x0 : x1, tcy = y0;
  const tour = { cx: tcx, cy: tcy, p: tourAngle(L, O, tcx, tcy, T.tour) };
  // porterie : un petit châtelet de pierre dans le mur bas, passage de 2 × 3
  macon(L, O, gc - 1, y1 - 2, 4, 3);
  const porche = O.piece(L, 'porche', gc, y1 - 2, 2, 3, 'k', { nom: T.porterie });
  // logis : le long de la courtine nord, de la tour à la ruelle de l'autre angle
  const lx0 = m ? x0 + 3 : x0 + 1, lx1 = m ? x1 - 1 : x1 - 3;
  const lw = lx1 - lx0 + 1;
  const wv = 3, wcu = Math.max(4, Math.round(lw * 0.3));
  const cuisine = O.piece(L, 'cuisine', m ? lx1 - wcu + 1 : lx0, y0 + 1, wcu, D, 'c', { nom: T.cuisine });
  const vest = O.piece(L, 'vestibule', m ? lx1 - wcu - wv + 1 : lx0 + wcu, y0 + 1, wv, D, 'm', { nom: T.vestibule });
  const salle = O.piece(L, 'grandeSalle', m ? lx0 : lx0 + wcu + wv, y0 + 1, lw - wcu - wv, D, 'p', { nom: T.grandeSalle });
  // dépendances : écurie et grange le long d'un côté, potager de l'autre
  const Dw = 4;
  const xe = m ? x1 - Dw : x0 + 1;
  const ye0 = y0 + D + 2, ye1 = y1 - 3;
  const ecurie = ye1 - ye0 + 1 >= 4 ? O.piece(L, 'ecurie', xe, ye0, Dw, ye1 - ye0 + 1, 'y', { nom: T.ecurie }) : null;
  const xj = m ? x0 + 1 : x1 - 5;
  abords(ctx, L, O, gc);
  for (let r = y0 + D + 3; r < y1 - 1; r++) for (let c = xj; c < xj + 5; c++) L.sol[O.idx(L, c, r)] = 'h';
  // débouché de la tour dans la grande salle (ou la cuisine)
  const dc = m ? 1 : -1;
  percer(L, O, tour.p, tcx + 2 * dc, tcy + 1);
  O.murer(L);
  // porterie : vantaux fermés sur le dehors, ouverts sur la cour
  for (let c = gc; c < gc + 2; c++) { porteIci(L, O, porche, c, y1, c, y1 + 1, 'd'); porteIci(L, O, porche, c, y1 - 2, c, y1 - 3, 'o'); }
  const cour = (c, r) => c > x0 && c < x1 && r > y0 && r < y1;
  porteIci(L, O, tour.p, tcx + 2 * dc, tcy + 1, tcx + 3 * dc, tcy + 1, 'd');
  porteVers(L, O, vest, cour, 'd', (x) => (x.r2 > x.r ? 0 : 50) + Math.abs(x.c - (vest.x + 1)));
  porteEntre(L, O, R, salle, vest, 'd');
  porteEntre(L, O, R, cuisine, vest, 'd');
  porteVers(L, O, cuisine, cour, 'd', (x) => (x.r2 > x.r ? 0 : 50) + Math.abs(x.c - (cuisine.x + cuisine.w / 2)));
  if (ecurie) { const eP = porteVers(L, O, ecurie, cour, 'o', (x) => ((m ? x.c2 < x.c : x.c2 > x.c) ? 0 : 50) + Math.abs(x.r - (ecurie.y + ecurie.h / 2))); if (eP && O.dedans(L, eP.c, eP.r + 1) && L.pieceDe[O.idx(L, eP.c, eP.r + 1)] === ecurie.k && O.lireArete(L, O.arete(L, eP.c, eP.r + 1, eP.c2, eP.r2 + 1)) === 'w') porteIci(L, O, ecurie, eP.c, eP.r + 1, eP.c2, eP.r2 + 1, 'o'); }
  ctx.entree = { c: gc, r: Math.min(L.rows - 1, y1 + K.X.e2 + 2) };
  O.depart(L, ctx.entree.c, ctx.entree.r);
  fermerPoches(L, O);
  const etage = P.options.etage, cave = P.options.cave;
  const esc = {};
  // la tour est l'escalier du manoir (escalier à vis) ; la trappe de la cave dans la cuisine
  if (etage) esc.tour = monter(L, O, tour.p, 'escalier', tcx - dc, tcy - 1, 0, 'vers1', T.etage);
  if (cave) esc.cave = monter(L, O, cuisine, 'trappe', m ? cuisine.x + cuisine.w - 1 : cuisine.x, cuisine.y, 0, 'vers-1', T.cave);
  // mobilier
  const bout = m ? salle.x : salle.x + salle.w - 1;
  O.contreMur(L, salle, 'cheminee', 'n', Math.max(0, Math.floor(salle.w / 2) - 1));
  O.poser(L, salle, 'trone', bout, salle.y + Math.floor(salle.h / 2), m ? 90 : 270) || O.poser(L, salle, 'fauteuil', bout, salle.y + 1, m ? 90 : 270);
  const lt = Math.max(2, Math.min(5, salle.w - 4));
  const tx = salle.x + Math.floor((salle.w - lt) / 2);
  const ty = salle.y + Math.floor(salle.h / 2);
  if (O.poser(L, salle, 'table', tx, ty, 0, { w: lt, libre: true })) { O.poser(L, salle, 'banc', tx, ty - 1, 0, { w: lt, libre: true }); O.poser(L, salle, 'banc', tx, ty + 1, 180, { w: lt, libre: true }); if (!O.toutAtteignable(L, L.depart)) { L.items.splice(-3); for (const yy of [ty - 1, ty, ty + 1]) for (let c = tx; c < tx + lt; c++) L.occ[O.idx(L, c, yy)] = 0; } }
  O.garnir(L, R, salle, ['banniere', 'chandelier', 'chandelier', 'coffre', 'armoire'], 'nsew');
  O.garnir(L, R, cuisine, ['four', 'chaudron', 'etagere', 'tonneau', 'caisse', 'tonneau'], 'nsew');
  O.poser(L, cuisine, 'table', cuisine.x + 1, cuisine.y + Math.floor(cuisine.h / 2), 0);
  O.garnir(L, R, vest, ['statue', 'plante'], 'ew');
  if (ecurie) { for (let r = ecurie.y; r < ecurie.y + ecurie.h; r += 2) O.poser(L, ecurie, 'botte-de-foin', m ? ecurie.x + ecurie.w - 1 : ecurie.x, r); O.garnir(L, R, ecurie, ['tonneau', 'sac'], 'nsew'); }
  O.garnir(L, R, tour.p, ['tonneau', 'coffre'], 'nsew');
  for (let r = y0 + D + 3; r < y1 - 2; r += 2) for (const c of [xj, xj + 3]) O.poser(L, null, 'potager', c, r, 0);
  const cx = x0 + Math.floor(W / 2), cy = y0 + D + 3 + Math.floor((y1 - y0 - D - 4) / 2);
  O.poser(L, null, 'puits', cx + (m ? 1 : -2), cy);
  O.lanterne(L, ctx, gc - 1, y1 + 1, 15, 15);
  O.lanterne(L, ctx, cx, cy - 2, 10, 10);
  semerDehors(L, O, R, 6 + Math.floor(R() * 4), (c, r) => (Math.abs(c - gc) < 5 && r > y1) || (c >= x0 - 3 && c <= x1 + 3 && r >= y0 - 3 && r <= y1 + 3));
  meurtrieres(L, O, tour.p, m ? 'nw' : 'ne');
  O.fenetres(L, salle, 3, 's');
  O.fenetres(L, cuisine, 3, 's');
  for (const p of L.pieces) O.etiqueter(L, p, ctx.cell, p.nom);
  const dansCour = (c, r) => c > x0 && c < x1 && r > y0 && r < y1;
  etiquetteDehors(L, ctx, 'ncour', T.cour, placeLibre(L, O, cx, cy, 4, (c, r) => dansCour(c, r) && (c < xj || c >= xj + 5)), 0, 0, 2);
  etiquetteDehors(L, ctx, 'njardin', T.jardin, placeLibre(L, O, xj + 2, y1 - 1, 5, (c, r) => c >= xj && c < xj + 5 && r > y0 + D && r < y1), 0, 0, 1);
  void dw; void e1;
  ctx.chateau = { tour, esc, salle, cuisine, vest, ecurie, porche, gc };
  if (etage) etageManoir(ctx, O, T);
  if (cave) caveManoir(ctx, O, T);
}
/** Étage du manoir : chambres et appartements au-dessus du logis, salle de la tour, sommet de la tour. */
function etageManoir(ctx, O, T) {
  const { R, K } = ctx;
  const C = ctx.chateau;
  const m = ctx.miroir;
  const L = niveauHaut(O, K, 1, T.etage);
  ctx.niveaux[1] = L;
  const { tour, salle, cuisine, vest } = C;
  macon(L, O, tour.cx - 2, tour.cy - 2, 5, 5);
  const t1 = O.piece(L, 'bibliotheque', tour.cx - 1, tour.cy - 1, 3, 3, 'p', { nom: T.bibliotheque });
  const x = Math.min(salle.x, cuisine.x, vest.x), w = salle.w + cuisine.w + vest.w, y = salle.y, h = salle.h;
  const hc = Math.max(3, h - 3);
  const couloir = O.piece(L, 'vestibule', x, y + hc, w, h - hc, 'p', { nom: T.vestibule });
  const n = w >= 16 ? 3 : 2;
  const parts = O.decouper(w, Array.from({ length: n }, () => 0.8 + R() * 0.4), 4);
  const chambres = parts.map(([at, len], k) => O.piece(L, k === 0 ? (m ? 'chambreSeigneur' : 'chambre') : k === n - 1 ? (m ? 'chambre' : 'chambreSeigneur') : 'oratoire', x + at, y, len, hc, k === n - 1 || k === 0 ? 'a' : 'p', { nom: '' }));
  const seigneur = m ? chambres[0] : chambres[n - 1];
  let num = 1;
  for (const c of chambres) c.nom = c === seigneur ? T.chambreSeigneur : c.role === 'oratoire' ? T.oratoire : `${T.chambre} ${num++}`;
  const dc = m ? 1 : -1;
  percer(L, O, t1, tour.cx + 2 * dc, tour.cy + 1);
  O.murer(L);
  porteIci(L, O, t1, tour.cx + 2 * dc, tour.cy + 1, tour.cx + 3 * dc, tour.cy + 1, 'd');
  for (const c of chambres) porteEntre(L, O, R, c, couloir, c === seigneur ? 'l' : 'd');
  O.depart(L, tour.cx, tour.cy);
  monter(L, O, t1, 'escalier', tour.cx - dc, tour.cy - 1, 0, 'vers0', T.vestibule);
  monter(L, O, t1, 'escalier', tour.cx + dc, tour.cy - 1, 0, 'vers2', T.sommetTour);
  O.garnir(L, R, t1, ['bibliotheque', 'chandelier'], 'nsew');
  O.garnir(L, R, seigneur, ['lit', 'cheminee', 'armoire', 'coffre', 'tapis', 'fauteuil', 'chandelier'], 'nsew');
  for (const c of chambres) if (c !== seigneur) O.garnir(L, R, c, c.role === 'oratoire' ? ['autel', 'banc', 'chandelier'] : ['lit', 'coffre', 'chandelier', 'chaise'], 'nsew');
  O.garnir(L, R, couloir, ['banc', 'plante'], 'nsew');
  O.lanterne(L, ctx, x + Math.floor(w / 2), y + hc, 10, 10);
  meurtrieres(L, O, t1, m ? 'nw' : 'ne');
  for (const c of chambres) O.fenetres(L, c, 3, 'n');
  O.fenetres(L, couloir, 3, 's');
  for (const p of L.pieces) O.etiqueter(L, p, ctx.cell, p.nom);
  // sommet de la tour
  const L2 = niveauHaut(O, K, 2, T.sommetN);
  ctx.niveaux[2] = L2;
  const top = O.piece(L2, 'sommet', tour.cx - 2, tour.cy - 2, 5, 5, 'k', { nom: T.sommetTour });
  O.murer(L2);
  O.depart(L2, tour.cx, tour.cy);
  monter(L2, O, top, 'escalier', tour.cx + dc, tour.cy - 1, 0, 'vers1', T.bibliotheque);
  O.poser(L2, top, 'banniere', tour.cx - dc, tour.cy + 1, 0, { nom: ctx.P.lang === 'en' ? 'Standard' : 'Étendard' });
  O.poser(L2, top, 'brasero', tour.cx - 2 * dc, tour.cy - 2);
  O.etiqueter(L2, top, ctx.cell, top.nom);
}
/** Cave du manoir : cave voûtée sous la cuisine et le vestibule, cellier, cachette derrière une porte secrète. */
function caveManoir(ctx, O, T) {
  const { R, K } = ctx;
  const C = ctx.chateau;
  const m = ctx.miroir;
  const L = O.niveau(K.cols, K.rows, -1, '#');
  L.nomNiveau = T.cave;
  ctx.niveaux[-1] = L;
  const { cuisine, vest, salle } = C;
  const x = Math.min(cuisine.x, vest.x), w = cuisine.w + vest.w;
  const cave = O.piece(L, 'cave', x, cuisine.y, w, cuisine.h - 2, 't', { nom: T.cave });
  const cellier = O.piece(L, 'cellier', x, cuisine.y + cuisine.h - 2, w, 2, 'k', { nom: T.cellier });
  const cx = m ? salle.x + salle.w - 4 : salle.x;
  const cache = O.piece(L, 'cache', cx, salle.y + 1, 4, 3, 't', { nom: T.cache, gm: true });
  O.murer(L);
  porteEntre(L, O, R, cellier, cave, 'd');
  porteEntre(L, O, R, cache, cave, 's');
  const tc = m ? cuisine.x + cuisine.w - 1 : cuisine.x;
  O.depart(L, tc + (m ? -1 : 1), cuisine.y);
  monter(L, O, cave, 'echelle', tc, cuisine.y, 0, 'vers0', T.cuisine);
  O.garnir(L, R, cave, ['tonneau', 'tonneau', 'tonneau', 'caisse', 'etagere', 'tonneau', 'sac'], 'nsew');
  O.garnir(L, R, cellier, ['sac', 'caisse', 'tonneau'], 'nsew');
  O.garnir(L, R, cache, ['coffre', 'coffre', 'caisse'], 'nsew');
  for (const p of L.pieces) O.etiqueter(L, p, ctx.cell, p.nom);
  ctx.chateau.cave = { cache, cave, cellier };
}

// ------------------------------------------------------------ FORT OU CITADELLE
function planCitadelle(ctx, O, T) {
  const { P, R, K } = ctx;
  const { W, H, dw, e1, e2 } = K.X;
  const x0 = K.F.x, y0 = K.F.y, x1 = x0 + W - 1, y1 = y0 + H - 1;
  const m = ctx.miroir;
  const S = P.taille;
  const L = O.niveau(K.cols, K.rows, 0, '.');
  ctx.niveaux[0] = L;
  const gc = x0 + Math.floor(W / 2) - 1;
  const h3 = Math.floor(BASTION / 2);
  for (let r = y0 + 1; r < y1; r++) for (let c = x0 + 1; c < x1; c++) L.sol[O.idx(L, c, r)] = 'v';
  macon(L, O, x0, y0, W, 1); macon(L, O, x0, y1, W, 1); macon(L, O, x0, y0, 1, H); macon(L, O, x1, y0, 1, H);
  // bastions carrés aux quatre angles : casemate voûtée au rez-de-chaussée
  const bastions = [];
  for (const [k, cx, cy] of [['NO', x0, y0], ['NE', x1, y0], ['SO', x0, y1], ['SE', x1, y1]]) {
    macon(L, O, cx - h3, cy - h3, BASTION, BASTION);
    const p = O.piece(L, 'casemate', cx - h3 + 1, cy - h3 + 1, BASTION - 2, BASTION - 2, 'k', { nom: T.casemate });
    bastions.push({ k, cx, cy, p });
  }
  // porte : passage dans la courtine sud, deux corps de garde dedans
  const gb = { x: gc - 3, y: y1 - 3, w: 8, h: 4 };
  macon(L, O, gb.x, gb.y, gb.w, gb.h);
  const garde1 = O.piece(L, 'corpsGarde', gc - 2, y1 - 2, 2, 2, 'k', { nom: T.corpsGarde });
  const garde2 = O.piece(L, 'corpsGarde', gc + 2, y1 - 2, 2, 2, 'k', { nom: T.corpsGarde });
  const porche = O.piece(L, 'porche', gc, y1 - 3, 2, 4, 'k', { nom: T.porche });
  // plan régulier : casernement à l'ouest, arsenal et magasin à l'est, logis du commandant et chapelle au nord
  const Dw = { s: 4, m: 5, l: 5 }[S];
  const yb0 = y0 + h3 + 2, yb1 = y1 - h3 - 2;
  const hb = yb1 - yb0 + 1;
  const xw = m ? x1 - Dw : x0 + 1, xe = m ? x0 + 1 : x1 - Dw;
  const hr = Math.max(3, Math.round(hb * 0.35));
  const dortoir = O.piece(L, 'dortoir', xw, yb0, Dw, hb - hr, 'p', { nom: T.dortoir });
  const refect = O.piece(L, 'refectoire', xw, yb0 + hb - hr, Dw, hr, 'p', { nom: T.refectoire });
  const ha = Math.max(4, Math.round(hb * 0.55));
  const arsenal = O.piece(L, 'arsenal', xe, yb0, Dw, ha, 'k', { nom: T.arsenal });
  const magasin = O.piece(L, 'magasin', xe, yb0 + ha, Dw, hb - ha, 'p', { nom: T.magasin });
  const xn0 = x0 + h3 + 2, xn1 = x1 - h3 - 2, Dn = { s: 4, m: 5, l: 6 }[S];
  const wn = xn1 - xn0 + 1;
  const wch = Math.max(4, Math.round(wn * 0.3));
  const cdt = O.piece(L, 'commandant', m ? xn0 + wch : xn0, y0 + 1, wn - wch, Dn, 'p', { nom: T.commandant });
  const chapelle = O.piece(L, 'chapelle', m ? xn0 : xn1 - wch + 1, y0 + 1, wch, Dn, 'm', { nom: T.chapelle });
  const ecurie = O.piece(L, 'ecurie', m ? gb.x + gb.w + 1 : x0 + h3 + 2, y1 - 3, Math.max(4, gb.x - 1 - (x0 + h3 + 2) + 1 - 1), 3, 'y', { nom: T.ecurie });
  const forge = O.piece(L, 'forge', m ? x0 + h3 + 2 : gb.x + gb.w + 1, y1 - 3, Math.max(4, x1 - h3 - 2 - (gb.x + gb.w + 1)), 3, 'k', { nom: T.forge });
  abords(ctx, L, O, gc);
  // débouchés des casemates vers la cour (case de l'anneau côté cour, sur la diagonale intérieure)
  for (const b of bastions) {
    const sx = b.cx === x0 ? 1 : -1;
    percer(L, O, b.p, b.cx + sx * h3, b.cy + (b.cy === y0 ? 1 : -1) * (h3 - 1));
    b.dc = [b.cx + sx * h3, b.cy + (b.cy === y0 ? 1 : -1) * (h3 - 1), b.cx + sx * (h3 + 1), b.cy + (b.cy === y0 ? 1 : -1) * (h3 - 1)];
  }
  O.murer(L);
  parapets0(L, O);
  for (const b of bastions) porteIci(L, O, b.p, ...b.dc, 'd');
  for (let c = gc; c < gc + 2; c++) { porteIci(L, O, porche, c, y1, c, y1 + 1, 'd'); porteIci(L, O, porche, c, y1 - 3, c, y1 - 4, 'o'); }
  porteIci(L, O, porche, gc, y1 - 1, gc - 1, y1 - 1, 'd');
  porteIci(L, O, porche, gc + 1, y1 - 1, gc + 2, y1 - 1, 'd');
  const cour = (c, r) => c > x0 && c < x1 && r > y0 && r < y1;
  const face = (p, cote, f = 0.5) => (x) => (cote === 's' ? (x.r2 > x.r ? 0 : 50) : cote === 'n' ? (x.r2 < x.r ? 0 : 50) : cote === 'e' ? (x.c2 > x.c ? 0 : 50) : (x.c2 < x.c ? 0 : 50)) + (cote === 's' || cote === 'n' ? Math.abs(x.c - (p.x + (p.w - 1) * f)) : Math.abs(x.r - (p.y + (p.h - 1) * f)));
  const cW = m ? 'w' : 'e', cE = m ? 'e' : 'w';
  porteVers(L, O, dortoir, cour, 'd', face(dortoir, cW));
  porteVers(L, O, refect, cour, 'd', face(refect, cW));
  porteEntre(L, O, R, dortoir, refect, 'd');
  porteVers(L, O, arsenal, cour, 'l', face(arsenal, cE));
  porteVers(L, O, magasin, cour, 'd', face(magasin, cE));
  porteVers(L, O, cdt, cour, 'd', face(cdt, 's', 0.5));
  porteVers(L, O, chapelle, cour, 'd', face(chapelle, 's', 0.5));
  porteVers(L, O, ecurie, cour, 'o', face(ecurie, 'n', 0.5));
  porteVers(L, O, forge, cour, 'o', face(forge, 'n', 0.5));
  ctx.entree = { c: gc, r: Math.min(L.rows - 1, y1 + e2 + 2) };
  O.depart(L, ctx.entree.c, ctx.entree.r);
  fermerPoches(L, O);
  const etage = P.options.etage, cave = P.options.cave;
  const esc = {};
  // escaliers : rampe de chaque casemate vers la plate-forme du bastion ; corps de garde vers la salle de la herse
  const lettres = 'abcdefg';
  let nl = 0;
  if (etage) {
    for (const b of bastions) {
      const sx = b.cx === x0 ? -1 : 1, sy = b.cy === y0 ? -1 : 1;
      b.esc = monter(L, O, b.p, 'escalier', b.cx + sx, b.cy + (sy < 0 ? -2 : 1), 0, `vers1${lettres[nl]}`, T.bastion);
      if (b.esc) { b.id = lettres[nl]; nl++; }
    }
    esc.garde = monter(L, O, garde1, 'escalier', gc - 2, y1 - 2, 0, 'vers1', T.salleHerse);
  }
  if (cave) {
    // dans un angle du fond du logis (pas devant sa porte) ; le magasin souterrain le reprend au même endroit
    const xa = m ? cdt.x + cdt.w - 1 : cdt.x, xb = m ? cdt.x : cdt.x + cdt.w - 1;
    esc.cave = monterSur(L, O, cdt, 'escalier', [[xa, cdt.y, 0], [xb, cdt.y, 0], [xa, cdt.y + 1, 0], [xb, cdt.y + 1, 0]], 'vers-1', T.souterrains);
  }
  // mobilier
  for (let r = dortoir.y; r + 2 <= dortoir.y + dortoir.h; r += 2) { O.poser(L, dortoir, 'lits-superposes', m ? dortoir.x + dortoir.w - 1 : dortoir.x, r); O.poser(L, dortoir, 'coffre', m ? dortoir.x + dortoir.w - 2 : dortoir.x + 1, r); }
  O.garnir(L, R, dortoir, ['ratelier', 'brasero'], 'ns');
  const tlen = Math.max(2, refect.w - 2);
  if (O.poser(L, refect, 'table', refect.x + 1, refect.y + 1, 0, { w: tlen, libre: true })) { O.poser(L, refect, 'banc', refect.x + 1, refect.y, 0, { w: tlen, libre: true }); O.poser(L, refect, 'banc', refect.x + 1, refect.y + 2, 180, { w: tlen, libre: true }); if (!O.toutAtteignable(L, L.depart)) { L.items.splice(-3); for (const yy of [refect.y, refect.y + 1, refect.y + 2]) for (let c = refect.x + 1; c < refect.x + 1 + tlen; c++) L.occ[O.idx(L, c, yy)] = 0; } }
  O.garnir(L, R, refect, ['chaudron', 'tonneau'], 'nsew');
  O.garnir(L, R, arsenal, ['ratelier', 'ratelier', 'ratelier', 'mannequin', 'caisse', 'caisse', 'tonneau', 'coffre'], 'nsew');
  O.garnir(L, R, magasin, ['sac', 'sac', 'tonneau', 'tonneau', 'caisse', 'sac'], 'nsew');
  O.garnir(L, R, cdt, ['bureau', 'bibliotheque', 'lit', 'coffre', 'cheminee', 'fauteuil', 'chandelier', 'armoire'], 'nsew');
  const ax = chapelle.x + Math.floor((chapelle.w - 2) / 2);
  O.poser(L, chapelle, 'autel', ax, chapelle.y, 0); O.poser(L, chapelle, 'banc', chapelle.x + 1, chapelle.y + 2, 0, { w: 2 }); O.garnir(L, R, chapelle, ['chandelier', 'chandelier'], 'n');
  for (let c = ecurie.x; c < ecurie.x + ecurie.w; c += 2) O.poser(L, ecurie, 'botte-de-foin', c, ecurie.y + ecurie.h - 1);
  O.garnir(L, R, forge, ['forge', 'enclume', 'tonneau', 'ratelier'], 'se');
  for (const b of bastions) O.garnir(L, R, b.p, ['tonneau', 'tonneau', 'caisse', 'caisse', 'sac'], 'nsew');
  for (const g of [garde1, garde2]) O.garnir(L, R, g, ['tabouret', 'brasero', 'ratelier'], 'nsew');
  O.poser(L, porche, 'herse', gc, y1, 0, { surGarde: true });
  if (dw) O.poser(L, null, 'pont-levis', gc, y1 + e1 + 1, 0, { w: 2, h: dw, surGarde: true });
  // place d'armes : mât et étendard au centre, puits, cibles et mannequins alignés
  const cx = x0 + Math.floor(W / 2), cy = y0 + Math.floor(H / 2);
  O.poser(L, null, 'banniere', cx - 1, cy - 1, 0, { nom: P.lang === 'en' ? 'Standard' : 'Étendard' });
  O.poser(L, null, 'puits', cx + 1, cy - 3);
  for (let k = -2; k <= 2; k += 2) O.poser(L, null, 'cible', cx + k, cy + 3);
  O.poser(L, null, 'mannequin', cx - 3, cy + 1); O.poser(L, null, 'mannequin', cx + 3, cy + 1);
  for (const [lx, ly] of [[cx - 4, cy - 3], [cx + 4, cy - 3], [cx - 4, cy + 4], [cx + 4, cy + 4]]) O.lanterne(L, ctx, lx, ly, 10, 10);
  O.lanterne(L, ctx, gc - 1, y1 + 2, 15, 15);
  semerDehors(L, O, R, 5 + Math.floor(R() * 4), (c, r) => (Math.abs(c - gc) < 5 && r > y1) || (c >= x0 - 4 && c <= x1 + 4 && r >= y0 - 4 && r <= y1 + 4));
  for (const b of bastions) meurtrieres(L, O, b.p, b.cx === x0 ? (b.cy === y0 ? 'nw' : 'sw') : b.cy === y0 ? 'ne' : 'se');
  meurtrieres(L, O, garde1, 'w'); meurtrieres(L, O, garde2, 'e');
  O.fenetres(L, cdt, 3, 's'); O.fenetres(L, chapelle, 2, 's'); O.fenetres(L, dortoir, 3, cW); O.fenetres(L, refect, 3, cW);
  for (const p of L.pieces) O.etiqueter(L, p, ctx.cell, p.nom);
  etiquetteDehors(L, ctx, 'ncour', T.placeArmes, placeLibre(L, O, cx, cy + 1, 6, (c, r) => c > x0 && c < x1 && r > y0 && r < y1), 0, 0, 2);
  if (dw) etiquetteDehors(L, ctx, 'ndouves', T.fosse, x0 + Math.floor(W / 4), y1 + e1 + 1 + Math.floor(dw / 2), 6);
  void e2;
  ctx.chateau = { bastions, esc, gc, gb, cdt, chapelle, dortoir, refect, arsenal, magasin, ecurie, forge, garde1, garde2, porche, nl };
  if (etage) etageCitadelle(ctx, O, T);
  if (cave) souterrainsCitadelle(ctx, O, T);
}
/** Étage de la citadelle : remparts (chemin de ronde), plates-formes des bastions, salle de la herse. */
function etageCitadelle(ctx, O, T) {
  const { R, K } = ctx;
  const { W, H } = K.X;
  const x0 = K.F.x, y0 = K.F.y, x1 = x0 + W - 1, y1 = y0 + H - 1;
  const C = ctx.chateau;
  const L = niveauHaut(O, K, 1, T.remparts);
  ctx.niveaux[1] = L;
  const h3 = Math.floor(BASTION / 2);
  const { gc, gb } = C;
  macon(L, O, gb.x, gb.y, gb.w, gb.h);
  const herse = O.piece(L, 'salleHerse', gb.x + 1, y1 - 2, gb.w - 2, 3, 'p', { nom: T.salleHerse });
  for (const b of C.bastions) b.p1 = O.piece(L, 'bastion', b.cx - h3, b.cy - h3, BASTION, BASTION, 'k', { nom: T.bastion });
  const segs = [
    O.piece(L, 'ronde', x0 + h3 + 1, y0, W - 2 * h3 - 2, 1, 'k', { nom: T.ronde }),
    O.piece(L, 'ronde', x0, y0 + h3 + 1, 1, H - 2 * h3 - 2, 'k', { nom: T.ronde }),
    O.piece(L, 'ronde', x1, y0 + h3 + 1, 1, H - 2 * h3 - 2, 'k', { nom: T.ronde }),
    O.piece(L, 'ronde', x0 + h3 + 1, y1, gb.x - (x0 + h3 + 1), 1, 'k', { nom: T.ronde }),
    O.piece(L, 'ronde', gb.x + gb.w, y1, x1 - h3 - (gb.x + gb.w), 1, 'k', { nom: T.ronde }),
  ];
  // remparts et plates-formes : à l'air libre, d'un seul tenant (pas de mur entre eux) ; la salle de la herse ouvre
  // sur les deux tronçons du sud (embrasures percées dans le mur du châtelet)
  for (const s of segs) for (const b of C.bastions) O.ouvrir(L, s, b.p1);
  percer(L, O, herse, gb.x, y1); percer(L, O, herse, gb.x + gb.w - 1, y1);
  O.murer(L);
  porteIci(L, O, herse, gb.x, y1, gb.x - 1, y1, 'd');
  porteIci(L, O, herse, gb.x + gb.w - 1, y1, gb.x + gb.w, y1, 'd');
  O.depart(L, gc, y1 - 1);
  for (const b of C.bastions) if (b.esc) monter(L, O, b.p1, 'escalier', b.esc.c, b.esc.r, 0, `vers0${b.id}`, T.casemate);
  if (C.esc.garde) monter(L, O, herse, 'escalier', gc - 2, y1 - 2, 0, 'vers0', T.corpsGarde);
  O.poser(L, herse, 'treuil', gc, y1, 0);
  O.garnir(L, R, herse, ['ratelier', 'chaudron'], 'nsew');
  for (const b of C.bastions) {
    O.poser(L, b.p1, 'baliste', b.cx - 1, b.cy - 1, 0);
    O.garnir(L, R, b.p1, ['tonneau', 'caisse', 'brasero'], 'nsew');
  }
  for (const s of segs) if (s.w >= 8 || s.h >= 8) O.lanterne(L, ctx, s.x + Math.floor(s.w / 2), s.y + Math.floor(s.h / 2), 10, 10);
  meurtrieres(L, O, herse, 's');
  const long = segs.slice().sort((a, b) => b.w * b.h - a.w * a.h)[0];
  for (const p of L.pieces) if ((p.role !== 'ronde' || p === long) && (p.role !== 'bastion' || p === C.bastions[0].p1)) O.etiqueter(L, p, ctx.cell, p.nom);
}
/** Souterrains de la citadelle : magasin voûté sous le logis du commandant, citerne, cachots, passage secret. */
function souterrainsCitadelle(ctx, O, T) {
  const { R, K } = ctx;
  const { e2 } = K.X;
  const y0 = K.F.y;
  const C = ctx.chateau;
  const m = ctx.miroir;
  const L = O.niveau(K.cols, K.rows, -1, '#');
  L.nomNiveau = T.souterrains;
  ctx.niveaux[-1] = L;
  const { cdt } = C;
  const mag = O.piece(L, 'poudre', cdt.x, cdt.y, cdt.w, Math.max(3, cdt.h - 1), 'k', { nom: T.poudre });
  const citerne = O.piece(L, 'citerne', cdt.x + 1, cdt.y + mag.h, Math.max(3, Math.floor(cdt.w / 2) - 1), 3, 'e', { nom: T.citerne });
  const cachots = [];
  const cx0 = citerne.x + citerne.w + 1;
  const couloir = O.piece(L, 'couloirCachots', cx0 - 1, cdt.y + mag.h, Math.max(4, cdt.x + cdt.w - cx0 + 1), 1, 'k', { nom: T.couloirCachots });
  for (let c = couloir.x + 1; c + 2 <= couloir.x + couloir.w; c += 3) cachots.push(O.piece(L, 'cachot', c, couloir.y + 1, 2, 2, 't', { nom: `${T.cachot} ${cachots.length + 1}` }));
  const ye = y0 - e2 - 1;
  const tc = m ? cdt.x + cdt.w - 2 : cdt.x + 1;
  const tunnel = O.piece(L, 'tunnel', tc, ye, 1, cdt.y - ye, 't', { nom: T.tunnel, gm: true });
  O.murer(L);
  porteEntre(L, O, R, couloir, mag, 'd');
  porteEntre(L, O, R, citerne, couloir, 'd') || porteEntre(L, O, R, citerne, mag, 'd');
  for (const c of cachots) porteEntre(L, O, R, c, couloir, 'l');
  porteIci(L, O, tunnel, tc, cdt.y - 1, tc, cdt.y, 's');
  const sc = C.esc.cave || { c: m ? cdt.x + cdt.w - 1 : cdt.x, r: cdt.y };
  O.depart(L, sc.c > cdt.x ? sc.c - 1 : sc.c + 1, sc.r);
  monter(L, O, mag, 'escalier', sc.c, sc.r, 0, 'vers0', T.commandant);
  monter(L, O, tunnel, 'echelle', tc, ye, 0, 'vers0b', T.tunnel);
  monter(ctx.niveaux[0], O, null, 'trappe', tc, ye, 0, 'vers-1b', T.tunnel, { gm: true });
  O.garnir(L, R, mag, ['tonneau', 'tonneau', 'tonneau', 'caisse', 'caisse', 'caisse', 'sac', 'tonneau', 'coffre'], 'nsew');
  for (const c of cachots) { O.poser(L, c, 'chaines', c.x, c.y + 1, 0); O.poser(L, c, 'botte-de-foin', c.x + 1, c.y + 1); }
  O.poser(L, couloir, 'brasero', couloir.x + couloir.w - 1, couloir.y, 0, { off: true });
  for (const p of L.pieces) O.etiqueter(L, p, ctx.cell, p.nom);
  ctx.chateau.cave = { cachots, tunnel, mag, citerne, couloir };
}

/** Pièces à l'air libre (chemin de ronde, plates-formes) : vues d'en haut, elles montrent leur dallage, pas un toit. */
const A_L_AIR = ['ronde', 'bastion', 'sommet', 'sommetTour'];
/** Pièces d'un ouvrage de pierre (tour, châtelet) : toit d'ardoise vu d'en haut. */
const OUVRAGES = ['tour', 'salleTir', 'salleArmes', 'salleHerse', 'bibliotheque', 'corpsGarde', 'porche', 'casemate'];
/**
 * Aux étages, le sol des cases de vide (« # ») dit ce qu'on voit en contrebas : la cour (v), l'herbe, l'eau des douves,
 * l'approche (h, e, t, p), un toit de tuiles (c, logis), de chaume (y, écuries) ou d'ardoise (m, tours et ouvrages de
 * pierre). Le dessin s'en sert (vue plongeante, toits) ; rien d'autre ne lit le sol d'une case « # ».
 */
function vueDessous(ctx) {
  const L0 = ctx.niveaux[0];
  const toit = (role) => (role === 'ecurie' ? 'y' : OUVRAGES.includes(role) ? 'm' : 'c');
  let bas = L0.sol.map((s, i) => {
    if (L0.pieceDe[i] >= 0) return toit(L0.pieces[L0.pieceDe[i]].role);
    if (L0.cells[i] === '#') return s === 'v' ? 'v' : 'm';
    return s;
  });
  for (let n = 1; ctx.niveaux[n]; n++) {
    const L = ctx.niveaux[n];
    for (let i = 0; i < L.N; i++) if (L.cells[i] === '#' && L.sol[i] === '_') L.sol[i] = bas[i] === '_' ? 'h' : bas[i];
    bas = L.sol.map((s, i) => {
      if (L.pieceDe[i] >= 0) { const role = L.pieces[L.pieceDe[i]].role; return A_L_AIR.includes(role) ? 'v' : toit(role); }
      if (L.cells[i] === '#') return s === 'k' ? 'm' : s;
      return s;
    });
  }
}

/**
 * Filet de sécurité : un escalier, une échelle ou une trappe (`vers<n>…`) sans passage qui lui réponde sur l'autre
 * niveau (`vers<ce niveau>…`, cases communes) est retiré : jamais un escalier qui ne mène nulle part.
 */
function apparier(ctx, O) {
  const recouvre = (A, B) => A.c < B.c + B.w && B.c < A.c + A.w && A.r < B.r + B.h && B.r < A.r + A.h;
  const vers = (it) => /^vers(-?\d+)[a-z]?$/.exec(String(it.id || ''));
  for (const [n, L] of Object.entries(ctx.niveaux)) {
    L.items = L.items.filter((it) => {
      const m = vers(it);
      if (!m) return true;
      const autre = ctx.niveaux[m[1]];
      return !!autre && autre.items.some((x) => { const k = vers(x); return k && k[1] === String(n) && recouvre(O.boite(it), O.boite(x)); });
    });
  }
}

/** Plan d'un château (appelé par genererBatiment de shared/lieux.js avec ses outils). */
export function planChateau(ctx, O) {
  const T = NOMS_CHATEAU[ctx.P.lang === 'en' ? 'en' : 'fr'];
  const v = varDe(ctx.P.variante);
  if (v === 'manoir') planManoir(ctx, O, T);
  else if (v === 'citadelle') planCitadelle(ctx, O, T);
  else planChateauFort(ctx, O, T);
  apparier(ctx, O);
  vueDessous(ctx);
  // enceinte (dans plan.etage.enc) : le dessin y lit le dedans (cour) et le dehors (créneaux, parapets)
  const { K } = ctx;
  for (const L of Object.values(ctx.niveaux)) L.enc = [K.F.x, K.F.y, K.X.W, K.X.H];
}

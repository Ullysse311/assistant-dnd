/* 4.3 (chantier cartographes) : logique pure de l'écran « Carte des joueurs » (views/carte-joueurs.js), sans DOM :
   cartes où l'on trace, signature d'un tracé, tracé touché du doigt, centre de la vue, geste inverse (« Annuler »).
   Testée par test/web/carte-joueurs.test.js. Fichier « _ » : pas une vue. */

/** Initiales d'un nom (signature sur la carte) : « Rémy Duval » → « RD ». */
export const initiales = (nom) => String(nom || '?').trim().split(/\s+/).slice(0, 2).map((m) => m[0] || '').join('').toUpperCase() || '?';
/** Points d'un tracé (0..1) pour un SVG de 100 × 100. */
export const pts100 = (pts) => pts.map(([x, y]) => `${(x * 100).toFixed(2)},${(y * 100).toFixed(2)}`).join(' ');
/** Point qui porte la signature d'un tracé (son milieu). */
export const milieu = (e) => e.pts[Math.floor(e.pts.length / 2)];
const borne = (v) => Math.min(1, Math.max(0, v));

/**
 * Cartes où l'on trace : les cartes des joueurs seules (data.joueurs), celles que la table lit (au groupe, partagées)
 * et celle que l'adresse désigne. Une carte privée ou gardée par le MJ n'a pas de carte des joueurs.
 * @param {any[]} items
 * @param {string} [routeId]
 */
export const cartesJoueurs = (items, routeId = '') => (items || []).filter((m) => m?.data?.joueurs === true || m?.visibility === 'group' || m?.visibility === 'custom' || (!!routeId && m?.id === routeId));

/** Longueur d'un trait à l'écran (pixels), le calque mesurant w × h. */
export function longueurPx(pts, w, h) {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot((pts[i][0] - pts[i - 1][0]) * w, (pts[i][1] - pts[i - 1][1]) * h);
  return l;
}

/** Tracé le plus proche d'un point relatif, à `seuil` pixels près à l'écran (calque de w × h pixels), ou null. */
export function traceProche(items, pt, w, h, seuil = 24) {
  if (!w || !h) return null;
  const P = [pt.x * w, pt.y * h];
  let best = null, min = seuil;
  for (const e of items || []) {
    if (e?.k !== 't' || !Array.isArray(e.pts)) continue;
    for (let i = 1; i < e.pts.length; i++) {
      const a = [e.pts[i - 1][0] * w, e.pts[i - 1][1] * h], b = [e.pts[i][0] * w, e.pts[i][1] * h];
      const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((P[0] - a[0]) * dx + (P[1] - a[1]) * dy) / l2)) : 0;
      const d = Math.hypot(P[0] - a[0] - t * dx, P[1] - a[1] - t * dy);
      if (d < min) { min = d; best = e; }
    }
  }
  return best;
}

/**
 * Point relatif au centre de ce que montre la scène : b, la boîte du cadre (_carte-stage.js boite : fw, fh, lx, ly, lw,
 * lh) ; p, l'état du zoom (x, y, s). Sert à poser un repère au clavier.
 */
export function centreRelatif(b, p) {
  const s = p?.s || 1;
  return { x: borne((b.fw / 2 - b.lx - (p?.x || 0)) / (b.lw * s)), y: borne((b.fh / 2 - b.ly - (p?.y || 0)) / (b.lh * s)) };
}

/**
 * Geste inverse d'une écriture (« Annuler » du message qui suit) : un ajout se retire, un retrait se remet, un masque se
 * lève, une correction revient aux valeurs d'avant. null si rien à défaire.
 * @param {Record<string, any>} body opération envoyée
 * @param {{ item?: string }} res réponse du serveur (item : élément touché)
 * @param {Record<string, any>|null} [avant] élément tel qu'il était (correction)
 */
export function inverse(body, res, avant = null) {
  if (body.op === 'add') return res?.item ? { op: 'remove', id: res.item } : null;
  if (body.op === 'remove') return { op: 'restore', id: body.id };
  if (body.op === 'mask') return { op: 'mask', on: !body.on };
  if (body.op === 'edit' && avant) {
    const out = { op: 'edit', id: body.id };
    for (const k of ['nom', 'note', 'sur', 'g', 'x', 'y', 'pts']) if (k in body && k in avant) out[k] = avant[k];
    if ('nom' in body && !('nom' in avant)) out.nom = '';
    if ('note' in body && !('note' in avant)) out.note = '';
    return out;
  }
  return null;
}

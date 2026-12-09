/* Personnages prétirés (3.2, lot 9, JO8) : logique pure partagée par le serveur (services/pretires.js,
   services/characters.js) et le client (views/_pretires.js). Aucun DOM, aucun accès à Node.

   L'état d'un prétiré est la clé `sheet.pretire` de sa fiche, écrite seulement par services/pretires.js :
   { gm, pitch, at, since?, sessionId?, played: [{ userId, name, from, to }] }. Libre : le personnage
   appartient au MJ `gm` ; pris : il appartient à qui le joue. */

export const PRETIRE = Object.freeze({ pitch: 200, played: 30 });

/** État du prétiré d'une fiche, ou null pour un personnage ordinaire. */
export function pretireOf(sheet) {
  const p = sheet && typeof sheet === 'object' ? sheet.pretire : null;
  return p && typeof p === 'object' && !Array.isArray(p) && typeof p.gm === 'string' && p.gm ? p : null;
}
/** Le prétiré est-il libre (il appartient à son MJ) ? ownerId : propriétaire actuel du personnage. */
export const isFree = (ownerId, p) => !!p && ownerId === p.gm;

/**
 * Garde l'état du prétiré de la fiche enregistrée (`stored`) dans une fiche écrite par un autre chemin (`next` : fiche
 * envoyée par le joueur, révision restaurée, retour dans la frise) ; une clé `pretire` venue de `next` est ignorée.
 * Modifie et renvoie `next`.
 */
export function keepPretire(stored, next) {
  if (!next || typeof next !== 'object') return next;
  delete next.pretire;
  const p = stored && typeof stored === 'object' ? stored.pretire : undefined;
  if (p !== undefined) next.pretire = p;
  return next;
}

/** Dernières personnes qui l'ont joué (la plus récente d'abord), sans doublon : [{ name, from, to }]. */
export function playedBy(p, max = 5) {
  const out = [];
  const seen = new Set();
  for (const x of [...(Array.isArray(p?.played) ? p.played : [])].reverse()) {
    const k = String(x?.userId || x?.name || '');
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push({ name: String(x.name || '?'), from: x.from || null, to: x.to || null });
    if (out.length >= max) break;
  }
  return out;
}

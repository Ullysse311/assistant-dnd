/* Bibliothèque personnelle du MJ (3.2, lot 10, MJ6). Module pur, partagé par le serveur (services/bibliotheque.js) et
   le client (views/bibliotheque.js) : genres, bornes, copie d'une carte et résumé d'un élément. Aucun DOM, aucun Node.

   Un élément garde le contenu copié de son genre :
     monstre, objet : la fiche maison au format des données SRD (homebrew.normalize) ;
     trap           : le piège maison normalisé (shared/traps.js normalizeTrap), sans son nom (titre de l'élément) ;
     npc, map       : { body, fields } (texte et data de l'entrée) ; le portrait ou l'image sont gardés à part
                      (gm_library_files), jamais l'identifiant d'un fichier d'une campagne. */

export const LIB_KINDS = Object.freeze(['monstre', 'objet', 'npc', 'trap', 'map']);
/** Bornes : éléments par compte, octets des images par compte, longueur d'un titre, taille du contenu (JSON). */
export const LIB_LIMITS = Object.freeze({ items: 500, bytes: 64 * 1024 * 1024, title: 120, data: 2_000_000 });

/** Clés d'une carte qui ne partent jamais : plateau, carte de région, donjon, carte des joueurs (servis à part), image masquée. */
const MAP_DROP = ['board', 'region', 'dungeon', 'calque', 'playerImage', 'assetId'];

/**
 * Carte copiée dans la bibliothèque : data sans plateau, carte de région, donjon ni image masquée ; le brouillard
 * repart tout caché (aucune case révélée, aucune annonce) ; l'identifiant de l'image (fichier de la campagne) est
 * rendu à part. Une donnée qui n'est pas un objet donne une carte vide.
 * @param {any} d data de l'entrée « map » (vue complète du MJ)
 * @returns {{ data: Record<string, any>, imageId: string|null }}
 */
export function libraryMapData(d) {
  const src = d && typeof d === 'object' && !Array.isArray(d) ? d : {};
  const imageId = typeof src.image === 'string' && src.image ? src.image : typeof src.assetId === 'string' && src.assetId ? src.assetId : null;
  const data = {};
  for (const [k, v] of Object.entries(src)) if (!MAP_DROP.includes(k) && k !== 'image' && k !== '_v') data[k] = v;
  if (data.fog && typeof data.fog === 'object') data.fog = data.fog.on ? { on: true } : { on: false };
  return { data, imageId };
}

/**
 * Carte reprise dans une campagne : l'image recopiée (nouvel identifiant) ou aucune ; sans image ni grille, le
 * brouillard n'a rien à couvrir et s'éteint (une carte reste toujours lisible).
 * @param {Record<string, any>} fields data gardée dans la bibliothèque
 * @param {string|null} imageId fichier recopié dans la campagne
 */
export function mapForCampaign(fields, imageId) {
  const out = { ...(fields && typeof fields === 'object' ? fields : {}) };
  for (const k of MAP_DROP) delete out[k];
  delete out.image;
  if (imageId) out.image = imageId;
  if (out.fog && typeof out.fog === 'object' && out.fog.on && !out.grid && !out.image) out.fog = { on: false };
  return out;
}

const s = (v, max = 80) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim().slice(0, max) : '');
const crText = (cr) => ({ 0.125: '1/8', 0.25: '1/4', 0.5: '1/2' }[cr] || (Number.isFinite(Number(cr)) ? String(cr) : ''));

/**
 * Résumé d'un élément pour les listes : `meta` (valeurs brutes, traduites par le client) et `excerpt` (début du texte).
 * @param {string} kind
 * @param {any} data
 * @returns {{ meta: Record<string, string|number|boolean>, excerpt: string }}
 */
export function librarySummary(kind, data) {
  const d = data && typeof data === 'object' ? data : {};
  const text = (v) => s(String(v || '').replace(/[#*_>`[\]]/g, ' '), 160);
  switch (kind) {
    case 'monstre': return { meta: { cr: crText(d.cr), type: s(d.ty, 40), size: s(d.sz, 20), fr: s(d.fr) }, excerpt: text(d.d) };
    case 'objet': return { meta: { rarity: s(d.rar, 40), rarityFr: s(d.rarfr, 40), attune: !!d.att, fr: s(d.fr) }, excerpt: text(d.d) };
    case 'trap': return { meta: { magic: !!d.magic, tiers: Array.isArray(d.tiers) ? d.tiers.length : 0 }, excerpt: text(d.fx?.fr || d.fx?.en || d.fx) };
    case 'npc': return { meta: { role: s(d.fields?.role, 60) }, excerpt: text(d.body) };
    case 'map': return { meta: { width: Number(d.fields?.width) || 0, height: Number(d.fields?.height) || 0, generated: !!d.fields?.gen, grid: !!d.fields?.grid }, excerpt: text(d.body) };
    default: return { meta: {}, excerpt: '' };
  }
}

/** Version de règles d'origine différente de celle de la campagne visée (le client le dit avant de reprendre). */
export const rulesetDiffers = (from, to) => !!from && !!to && from !== to;

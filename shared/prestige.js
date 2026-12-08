/* Cosmétiques gagnés en jouant (3.1, VP39) : catalogue et règles de déblocage, module pur partagé (client ET serveur).
   Cadres de portrait, auras, titres et signatures du critique se débloquent par les succès du groupe de la campagne
   (server/services/achievements.js compute : sessions jouées, quêtes, bestiaire, butin, citations, panthéon, 20
   naturels, expéditions) ; le MJ peut aussi créer un titre maison et l'accorder à des personnages (entrée « achievement »
   écrite par un MJ, data.kind = 'title', data.chars). Rien ne s'achète, jamais : aucun prix, aucune monnaie, aucune
   boutique ne touche à ce catalogue.
   La vitrine d'un personnage (sheet.vitrine = { frame, aura, title, titleText? }) n'est écrite que par le serveur
   (services/prestige.js), qui vérifie que chaque choix est débloqué dans la campagne du personnage. Dessins des cadres et
   des auras : originaux, dans le client (views/_heros-portrait.js) ; textes FR/EN : i18n/parts/heros-prestige.js. */

/**
 * Catalogue : genre → [{ id, by (succès qui le débloque) }], dans l'ordre de l'interface. Les identifiants de succès
 * sont ceux de achievements.compute.
 */
export const COSMETIQUES = Object.freeze({
  frames: Object.freeze([
    { id: 'lierre', by: 'sessions-5' }, { id: 'lauriers', by: 'sessions-10' }, { id: 'runes', by: 'sessions-25' },
    { id: 'astres', by: 'sessions-50' }, { id: 'sceau', by: 'quests-10' }, { id: 'ecailles', by: 'first-dragon' },
    { id: 'crocs', by: 'bestiary-10' }, { id: 'boussole', by: 'expedition-1' },
  ]),
  auras: Object.freeze([
    { id: 'braise', by: 'sessions-1' }, { id: 'aurore', by: 'quests-25' }, { id: 'or', by: 'loot-1000' },
    { id: 'lune', by: 'pantheon' }, { id: 'brume', by: 'sessions-100' },
  ]),
  titles: Object.freeze([
    { id: 'recrue', by: 'sessions-1' }, { id: 'veteran', by: 'sessions-10' }, { id: 'pilier', by: 'sessions-50' },
    { id: 'porteParole', by: 'quests-1' }, { id: 'legende', by: 'quests-25' }, { id: 'tueurDragon', by: 'first-dragon' },
    { id: 'chasseur', by: 'bestiary-10' }, { id: 'pilleur', by: 'loot-1000' }, { id: 'voix', by: 'quotes-10' },
    { id: 'survivant', by: 'pantheon' }, { id: 'beni', by: 'nat20-20' }, { id: 'eclaireur', by: 'expedition-1' },
  ]),
  sigs: Object.freeze([{ id: 'stars', by: 'nat20-20' }, { id: 'gold', by: 'loot-1000' }]),
});
export const GENRES = Object.freeze(['frames', 'auras', 'titles', 'sigs']);
/** Préfixe d'un titre maison dans la vitrine : « gm:<identifiant de l'entrée> ». */
export const TITRE_MJ = 'gm:';

/**
 * Ce que débloquent les succès obtenus (liste de achievements.compute : [{ id, earned, earnedAt }]).
 * @param {{ id: string, earned?: boolean, earnedAt?: string|null }[]} succes
 * @returns {{ frames: string[], auras: string[], titles: string[], sigs: string[], from: Record<string, string> }}
 *   from : « genre:id » → identifiant du succès qui l'a débloqué.
 */
export function debloques(succes = []) {
  const ok = new Set((Array.isArray(succes) ? succes : []).filter((a) => a && a.earned).map((a) => a.id));
  /** @type {any} */
  const out = { frames: [], auras: [], titles: [], sigs: [], from: {} };
  for (const g of GENRES) {
    for (const c of COSMETIQUES[g]) if (ok.has(c.by)) { out[g].push(c.id); out.from[`${g}:${c.id}`] = c.by; }
  }
  return out;
}

/** Le succès qui débloque un cosmétique (« genre », id), ou null. */
export function succesDe(genre, id) {
  return (COSMETIQUES[genre] || []).find((c) => c.id === id)?.by || null;
}

/**
 * Titres maison accordés à un personnage, d'après les entrées « achievement » (data.kind = 'title') écrites par un MJ.
 * entries : [{ id, title, ownerIsGm, data: { kind, chars } }]. Rend [{ id: 'gm:<id>', text }].
 * @param {any[]} entries @param {string} charId
 */
export function titresMaison(entries = [], charId = '') {
  return (Array.isArray(entries) ? entries : [])
    .filter((e) => e && e.ownerIsGm && e.data?.kind === 'title' && Array.isArray(e.data.chars) && e.data.chars.includes(charId) && String(e.title || '').trim())
    .map((e) => ({ id: `${TITRE_MJ}${e.id}`, text: String(e.title).trim().slice(0, 80) }));
}

/**
 * Vitrine à enregistrer : chaque choix doit être débloqué (sinon refusé : null rend la place vide).
 * raw : { frame?, aura?, title? } (chaîne vide ou null : rien) ; unlocked : debloques() ; maison : titresMaison().
 * Rend { ok: true, vitrine } ou { ok: false, genre, id } (premier choix refusé).
 * @param {any} raw @param {{ frames: string[], auras: string[], titles: string[] }} unlocked @param {{ id: string, text: string }[]} [maison]
 */
export function verifierVitrine(raw, unlocked, maison = []) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  /** @type {{ frame?: string, aura?: string, title?: string, titleText?: string }} */
  const out = {};
  const pick = (cle, genre) => {
    const v = r[cle];
    if (v == null || v === '') return true;
    if (typeof v !== 'string') return false;
    if (cle === 'title' && v.startsWith(TITRE_MJ)) {
      const m = maison.find((x) => x.id === v);
      if (!m) return false;
      out.title = v; out.titleText = m.text;
      return true;
    }
    if (!(unlocked[genre] || []).includes(v)) return false;
    out[cle] = v;
    return true;
  };
  for (const [cle, genre] of [['frame', 'frames'], ['aura', 'auras'], ['title', 'titles']]) {
    if (!pick(cle, genre)) return { ok: false, genre, id: String(r[cle]).slice(0, 40) };
  }
  return { ok: true, vitrine: out };
}

/**
 * Vitrine telle qu'on la montre (lecture tolérante d'une fiche) : { frame, aura, title, titleText } ou null.
 * Les identifiants inconnus du catalogue sont ignorés (cosmétique retiré d'une version future).
 * @param {any} v sheet.vitrine
 */
export function lireVitrine(v) {
  if (!v || typeof v !== 'object') return null;
  const known = (g, id) => typeof id === 'string' && COSMETIQUES[g].some((c) => c.id === id);
  const out = {
    frame: known('frames', v.frame) ? v.frame : null,
    aura: known('auras', v.aura) ? v.aura : null,
    title: typeof v.title === 'string' && (known('titles', v.title) || (v.title.startsWith(TITRE_MJ) && typeof v.titleText === 'string')) ? v.title : null,
    titleText: typeof v.titleText === 'string' ? v.titleText.slice(0, 80) : null,
  };
  return out.frame || out.aura || out.title ? out : null;
}

/** Signature du critique gagnée (VP39) : débloquée dans cette campagne ? Les signatures de base le sont toujours. */
export function signatureOk(sig, unlockedSigs = []) {
  return !COSMETIQUES.sigs.some((c) => c.id === sig) || unlockedSigs.includes(sig);
}

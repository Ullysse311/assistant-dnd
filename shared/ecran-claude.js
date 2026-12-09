// Claude qui voit l'écran (3.1, lot 7, IA6) : logique pure partagée par le serveur (services/ai-ecran.js, services/ai.js)
// et le client (bouton Claude, vue Claude). Aucune dépendance, ni DOM ni Node.
//
// Le client n'envoie jamais le contenu de l'écran (ni DOM ni données affichées) : seulement QUEL écran est ouvert
// (`{ view, id }`). Le serveur relit lui-même, avec les droits du membre, ce que cet écran montre et en fait un résumé.
// Les propositions de Claude arrivent dans un bloc ```grimoire-apply (commandes de la barre de commande) que le serveur
// vérifie avec le moteur ; le client les montre en cartes « Appliquer » et n'en exécute aucune sans le geste du membre.

/** Écrans dont Claude peut recevoir le résumé : fiche, combat, page du wiki, scène (MJ). */
export const VUES_ECRAN = Object.freeze(['fiche', 'combat', 'wiki', 'scenes']);
/** Modes de l'assistant qui reçoivent l'écran (question, conseil de tour, règle). */
export const MODES_ECRAN = Object.freeze(['ask', 'turn', 'rules']);
/** Propositions au plus par réponse. */
export const MAX_PROPOSITIONS = 3;
/** Langage du bloc de propositions dans la réponse de Claude. */
export const BLOC = 'grimoire-apply';

const ID = /^[A-Za-z0-9_-]{4,40}$/;

/**
 * Écran reçu (corps de la requête, paramètres d'adresse) → `{ view, id }` vérifié, ou null.
 * @param {unknown} v
 * @returns {{ view: string, id: string|null } | null}
 */
export function ecranNettoye(v) {
  if (!v || typeof v !== 'object') return null;
  const o = /** @type {Record<string, unknown>} */ (v);
  const view = typeof o.view === 'string' ? o.view : '';
  if (!VUES_ECRAN.includes(view)) return null;
  const id = typeof o.id === 'string' && ID.test(o.id) ? o.id : null;
  // une page du wiki ou une scène sans identifiant ne dit rien de précis : pas d'écran
  if ((view === 'wiki' || view === 'scenes') && !id) return null;
  return { view, id };
}

/** Une commande proposée, nettoyée (une ligne, 200 caractères au plus) ; '' si vide. */
const commande = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);

/**
 * Sépare la réponse de Claude de son bloc de propositions : `{ texte, commandes }`. Le bloc (```grimoire-apply … ```)
 * contient un tableau JSON de chaînes, ou une commande par ligne ; il est retiré du texte, même pas encore fermé
 * (réponse en cours d'écriture). Au plus MAX_PROPOSITIONS commandes, sans doublon.
 * @param {string} texte
 * @returns {{ texte: string, commandes: string[] }}
 */
export function extrairePropositions(texte) {
  const src = String(texte ?? '');
  const re = new RegExp('```' + BLOC + '[^\\n]*\\n?([\\s\\S]*?)(?:```|$)', 'g');
  const commandes = [];
  const propre = src.replace(re, (_, corps) => {
    let liste = null;
    const brut = String(corps || '').trim();
    // JSON (tableau attendu ; un objet ou un JSON cassé ne donne rien), sinon une commande par ligne
    const json = brut.startsWith('[') || brut.startsWith('{');
    if (json) { try { const j = JSON.parse(brut); if (Array.isArray(j)) liste = j; } catch { liste = null; } }
    if (!liste) liste = json ? [] : brut.split('\n');
    for (const x of liste) {
      const c = commande(typeof x === 'string' ? x : x && typeof x === 'object' ? /** @type {any} */ (x).command : '');
      if (c && !commandes.includes(c) && commandes.length < MAX_PROPOSITIONS) commandes.push(c);
    }
    return '';
  });
  return { texte: propre.replace(/\n{3,}/g, '\n\n').trimEnd(), commandes };
}

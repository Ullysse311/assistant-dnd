// Comptage APPROCHÉ des jetons du catalogue du connecteur (3.1, IA7) : sans aucun appel à une API (rien de payant), une
// estimation stable qui sert à comparer deux catalogues (avant/après), pas à facturer. Règle : un mot ASCII compte un
// jeton par tranche de 4 lettres, un mot accentué un par tranche de 3, un nombre un par tranche de 3 chiffres, chaque
// signe de ponctuation un jeton, l'espace qui précède un mot est absorbé par lui, un retour à la ligne ou une
// indentation compte un jeton. Écart mesuré sur des textes connus : de l'ordre de ±15 % ; même biais avant et après.

const MORCEAUX = /[A-Za-z]+|[A-Za-zÀ-ÖØ-öø-ÿŒœ’'-]+|\d+|\n+|[ \t]{2,}|[^\sA-Za-z\d]/gu;

/**
 * Jetons estimés d'un texte.
 * @param {string} texte
 * @returns {number}
 */
export function jetonsApproches(texte) {
  let n = 0;
  for (const m of String(texte ?? '').matchAll(MORCEAUX)) {
    const s = m[0];
    if (/^[A-Za-z]+$/.test(s)) n += Math.ceil(s.length / 4);
    else if (/^\d+$/.test(s)) n += Math.ceil(s.length / 3);
    else if (/^[\n \t]+$/.test(s)) n += 1;
    else if (s.length > 1) n += Math.ceil(s.length / 3);
    else n += 1;
  }
  return n;
}

/**
 * Jetons d'une définition d'outil telle qu'un modèle la reçoit : nom, description et schéma d'entrée (JSON compact).
 * @param {{ name: string, description?: string, inputSchema?: any }} outil
 */
export const jetonsOutil = (outil) => jetonsApproches(JSON.stringify({ name: outil.name, description: outil.description || '', input_schema: outil.inputSchema || {} }));

/**
 * Bilan d'un catalogue : instructions, total des outils, détail par outil (trié du plus lourd au plus léger), schémas de
 * sortie à part (ils ne vont pas au modèle chez la plupart des hôtes).
 * @param {{ instructions?: string, tools: any[] }} cat
 */
export function bilanCatalogue({ instructions = '', tools }) {
  const parOutil = tools.map((t) => ({ nom: t.name, jetons: jetonsOutil(t), sortie: t.outputSchema ? jetonsApproches(JSON.stringify(t.outputSchema)) : 0 }))
    .sort((a, b) => b.jetons - a.jetons || a.nom.localeCompare(b.nom));
  const outils = parOutil.reduce((s, x) => s + x.jetons, 0);
  const inst = jetonsApproches(instructions);
  return { instructions: inst, outils, total: inst + outils, sorties: parOutil.reduce((s, x) => s + x.sortie, 0), nombre: tools.length, parOutil };
}

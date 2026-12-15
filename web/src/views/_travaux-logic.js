/* Bureau des scribes (4.3) : logique pure de l'écran Travaux (sans DOM ni réseau), testée par test/web/travaux.test.js.
   - rangerTravaux : la file en trois parts (à relire, en attente, finis), dans l'ordre où la table les lit ;
   - etatTravail : l'état d'un travail tel que l'écran le dit (clé de texte, ton de la pastille) ;
   - avantApres : ce qu'« Accepter » change (titre et texte, avant et après), pour la différence affichée. */

export const GENRES = Object.freeze(['recap', 'translate']);
const OUVERTS = new Set(['pending', 'taken', 'proposed']);

/**
 * Range la file : { relire (propositions rendues), attente (libres ou pris), finis (acceptés ou refusés, plus récents
 * d'abord) }. Les travaux ouverts gardent l'ordre de la file (plus anciens d'abord).
 * @param {any[]} items
 */
export function rangerTravaux(items = []) {
  const list = Array.isArray(items) ? items : [];
  const quand = (j) => String(j.decidedAt || j.updatedAt || '');
  return {
    relire: list.filter((j) => j.status === 'proposed'),
    attente: list.filter((j) => j.status === 'pending' || j.status === 'taken'),
    finis: list.filter((j) => !OUVERTS.has(j.status)).sort((a, b) => quand(b).localeCompare(quand(a))),
  };
}

/**
 * État d'un travail pour l'écran : clé de texte (trv.st.*), ton de la pastille, et le nom à citer.
 * @param {any} j
 * @returns {{ cle: string, ton: string, nom: string }}
 */
export function etatTravail(j) {
  switch (j?.status) {
    case 'taken': return { cle: 'trv.st.taken', ton: 'line', nom: j.takenByName || '?' };
    case 'proposed': return { cle: 'trv.st.proposed', ton: 'warn', nom: j.takenByName || '?' };
    case 'accepted': return { cle: 'trv.st.accepted', ton: 'ok', nom: j.decidedByName || '?' };
    case 'refused': return { cle: 'trv.st.refused', ton: 'bad', nom: j.decidedByName || '?' };
    default: return { cle: 'trv.st.pending', ton: 'line', nom: '' };
  }
}

/**
 * Avant et après « Accepter » : pour un résumé, le texte de la session ; pour une traduction, la traduction posée
 * (vide s'il n'y en a pas) et la proposée. Rend null sans proposition.
 * @param {any} d détail d'un travail (GET …/scribes/:id)
 * @returns {{ titre: { avant: string, apres: string } | null, texte: { avant: string, apres: string } } | null}
 */
export function avantApres(d) {
  if (!d?.proposal) return null;
  const avant = d.current || { title: null, body: '' };
  const titre = d.kind === 'translate' ? { avant: String(avant.title || ''), apres: String(d.proposal.title || '') } : null;
  return { titre, texte: { avant: String(avant.body || ''), apres: String(d.proposal.body || '') } };
}

/** Le travail est-il encore dans la file (rien n'est tranché) ? */
export const estOuvert = (j) => OUVERTS.has(j?.status);

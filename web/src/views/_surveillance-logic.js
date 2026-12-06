/* Logique pure du journal des erreurs (2.2.1) : le rapport texte à copier pour Claude ou pour qui maintient l'appli.
   Pas de données de jeu : le journal n'en contient pas (endroit sans identifiant, message et pile seulement). */

/** Rapport lisible d'une erreur du journal (Markdown simple), dans une langue neutre (champs techniques). */
export function errorReport(e, { version = '' } = {}) {
  if (!e) return '';
  const lines = [
    `Grimoire ${e.version || version || '?'} — ${e.source === 'server' ? 'server' : 'browser'} error`,
    `Message: ${e.message || ''}`,
    e.place ? `Where: ${e.place}` : '',
    `Count: ${e.count || 1} (first ${e.firstAt || '?'}, last ${e.lastAt || '?'})`,
    e.ua ? `Browser: ${e.ua}` : '',
  ].filter(Boolean);
  if (e.stack) lines.push('', '```', String(e.stack).slice(0, 4000), '```');
  return lines.join('\n');
}

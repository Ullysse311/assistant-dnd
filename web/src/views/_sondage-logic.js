/* Sondage éclair à la table (2.8, J8) : logique pure de l'interface (sans DOM ni réseau), testée par
   test/web/sondage.test.js. Les textes passent par une fonction t(clé, vars) fournie par l'appelant. */

/** Résultat d'un sondage en une phrase : « « Le pont » l'emporte », « Égalité : Le pont, La forêt », « Aucun vote ». */
export function pollSummary(p, t) {
  if (!p || !p.total || !(p.winners || []).length) return t('pl.noVotes');
  const labels = p.winners.map((n) => (p.options || []).find((o) => o.n === n)?.label).filter(Boolean);
  if (labels.length === 1) return t('pl.won', { label: labels[0] });
  return t('pl.tie', { list: labels.join(', ') });
}

/** Réponses toutes faites de la feuille « Poser un sondage » (dans la langue de l'interface). */
export function presetOptions(kind, t) {
  if (kind === 'yesno') return [t('pl.yes'), t('pl.no')];
  return ['', ''];
}

/** Icônes (dessins originaux, 24×24, trait) : barres d'un sondage, QR code d'une invitation. */
export const POLL_ICONS = Object.freeze({
  plPoll: 'M4 4v16M4 6.5h11v4H4M4 13.5h15v4H4',
  plQr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.5v2.5H14zM17.5 17.5H20V20h-2.5zM14 20h2M20 14v2',
});

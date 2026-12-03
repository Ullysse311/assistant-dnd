/* R23 (2.0, chantier J) : logique pure de la proposition de commande par Claude (testée dans test/web/claude-j.test.js). */

/**
 * Proposition renvoyée par le serveur ({ json: { command, explanation, parsed, preview } }) → ce qu'affiche la feuille :
 * { command, explanation, preview: { text, warn } | null }. Pure (testée dans test/web).
 */
export function suggestionView(res, localPreview) {
  const j = res && typeof res === 'object' ? res.json || {} : {};
  const command = typeof j.command === 'string' && j.command.trim() ? j.command.trim() : null;
  const explanation = typeof j.explanation === 'string' ? j.explanation.trim() : '';
  let preview = null;
  if (command) {
    const loc = localPreview ? localPreview(command) : null;
    if (loc?.text) preview = { text: loc.text, warn: !!loc.warn };
    else if (j.preview?.error) preview = { text: j.preview.error, warn: true };
    else if (j.preview?.q) preview = { text: `→ ${[j.preview.q, j.preview.d].filter(Boolean).join(' · ')}`, warn: false };
  }
  return { command, explanation, preview };
}

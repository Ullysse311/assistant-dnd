/* Extrait lisible d'un texte Markdown de la base commune (listes, recherche, connecteur Claude).
   Module pur, partagé par le serveur (server/services/entries.js) et le client (faux serveur, affichage tolérant).
   - [[entry:ID|Nom]] → « Nom » ; [[entry:ID]] → rien ; [[Nom]] → « Nom » ; [texte](url) → « texte » ; ![alt](url) → « alt »
   - titres, citations, puces, gras, italique, barré, code : marques retirées, la ponctuation (parenthèses comprises) reste
   - extrait déjà abîmé par une ancienne version (« entry:ID|Nom », crochets retirés) : réparé de la même façon
   Le résultat est du TEXTE : l'affichage l'échappe comme tout le reste (aucune balise n'est interprétée). */

const ID = '[A-Za-z0-9_-]{4,40}';
const RE = {
  linkLabel: new RegExp(`\\[\\[entry:${ID}\\|([^\\]]*)\\]\\]`, 'g'),
  linkBare: new RegExp(`\\[\\[entry:${ID}\\]\\]`, 'g'),
  wiki: /\[\[([^\]|]{1,120})\]\]/g,
  // ancien extrait (crochets déjà retirés par la 1.x) : « entry:ID|Nom » et « entry:ID »
  oldLabel: new RegExp(`(^|[^\\w])entry:${ID}\\|`, 'g'),
  oldBare: new RegExp(`(^|[^\\w])entry:${ID}(?![\\w|])`, 'g'),
};

/**
 * Texte brut d'un Markdown (une ligne, espaces resserrés).
 * o.resolve(id) : titre d'une fiche liée sans libellé ([[entry:ID]]), si le lecteur peut la lire ; sinon le lien disparaît.
 */
export function plainText(body, o = {}) {
  const title = (id) => { try { return String(o.resolve?.(id) || ''); } catch (e) { return ''; } };
  let s = String(body ?? '');
  s = s.replace(RE.linkLabel, (m, label) => label).replace(RE.linkBare, (m) => title(m.slice(8, -2))).replace(RE.wiki, '$1');
  s = s.replace(RE.oldLabel, '$1').replace(RE.oldBare, (m, pre) => pre + title(m.slice(pre.length + 6)));
  s = s.replace(/```[^\n]*\n?/g, '').replace(/`([^`]*)`/g, '$1');
  s = s.replace(/!\[([^\]]*)\]\([^)\s]*(?:\s+"[^"]*")?\)/g, '$1').replace(/\[([^\]]+)\]\((?:https?:|mailto:|#|\/)[^)\s]*(?:\s+"[^"]*")?\)/g, '$1');
  s = s.split('\n').map((l) => l.replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+(?:\[[ xX]\]\s+)?|\d{1,3}[.)]\s+)/, '').replace(/^\s*([-*_])(\s*\1){2,}\s*$/, '')).join('\n');
  s = s.replace(/(\*\*|__|~~)(?=\S)([\s\S]*?\S)\1/g, '$2').replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?!\w)/g, '$1$2').replace(/(^|[^\w])_(?=\S)([^_\n]*?\S)_(?!\w)/g, '$1$2');
  return s.replace(/\s+/g, ' ').replace(/\s+([.,;:!?)])/g, (m, c) => (/[;:!?]/.test(c) ? m.replace(/\s+/, ' ') : c)).trim();
}

/** Extrait d'au plus `max` caractères, coupé à un mot, avec « … » s'il est tronqué. */
export function excerptOf(body, max = 220, o = {}) {
  const s = plainText(body, o);
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.–-]+$/, '')}…`;
}

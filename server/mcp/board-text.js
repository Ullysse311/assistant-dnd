// Plateau d'une carte vu par le connecteur Claude (2.3) : cases nommées comme get_map (C4, 0304), jetons décrits dans
// la langue du lecteur. Partagé par get_map (server/mcp/v2.js) et place_on_board (server/mcp/v3.js).
import { cellAt, cellName } from '../../shared/mapdata.js';
import { SIZES } from '../../shared/board.js';

const KIND_L = { pc: ['PJ', 'PC'], npc: ['PNJ', 'NPC'], monster: ['monstre', 'monster'], treasure: ['trésor', 'treasure'], trap: ['piège', 'trap'], object: ['objet', 'object'], marker: ['repère', 'marker'] };
export const pieceKindText = (k, lang) => (KIND_L[k] ? KIND_L[k][lang === 'en' ? 1 : 0] : k);

/** Index d'une case d'après son nom (« C4 », « c4 », « 0304 ») ; -1 si la grille n'a pas cette case. */
export function cellIndexer(g) {
  let names = null;
  return (name) => {
    if (!names) { names = new Map(); for (let i = 0; i < g.n; i++) names.set(cellName(g, i), i); }
    const k = String(name ?? '').trim().toUpperCase().replace(/\s+/g, '');
    return names.has(k) ? names.get(k) : -1;
  };
}

/** Case d'un jeton : celle de son centre ; jeton de taille paire sur des cases carrées : sa case en haut à gauche. */
export function pieceCell(g, t) {
  const span = SIZES[t.size] || 1;
  const even = g.kind === 'square' && span >= 2 && span % 2 === 0;
  const i = even ? cellAt(g, t.x - (span / 2 - 0.5) * g.cell, t.y - (span / 2 - 0.5) * g.cell) : cellAt(g, t.x, t.y);
  return i >= 0 ? cellName(g, i) : '?';
}

/** Lignes Markdown des jetons d'un plateau (déjà projeté pour le lecteur). */
export function piecesLines(board, g, { lang = 'fr', memberName = () => '', title = (s) => s } = {}) {
  const L = (fr, en) => (lang === 'en' ? en : fr);
  const tokens = Array.isArray(board?.tokens) ? board.tokens : [];
  const out = [`## ${L('Jetons', 'Pieces')} (${tokens.length})`];
  if (!tokens.length) { out.push(L('Aucun jeton sur ce plateau.', 'No piece on this board.')); return out; }
  for (const t of tokens) {
    const bits = [pieceKindText(t.k, lang), g ? pieceCell(g, t) : '?'];
    if (t.size && t.size !== 'M') bits.push(L(`taille ${t.size}`, `size ${t.size}`));
    if (t.hidden) bits.push(L('caché aux joueurs', 'hidden from players'));
    if (t.ctrl) bits.push(L(`déplacé par ${memberName(t.ctrl) || '?'}`, `moved by ${memberName(t.ctrl) || '?'}`));
    if (t.combatantId) bits.push(L('relié au combat', 'linked to the combat'));
    out.push(`- **${title(t.name) || pieceKindText(t.k, lang)}** — ${bits.join(' · ')} — id \`${t.id}\``);
  }
  if (board.playersMove) out.push('', L('Les joueurs peuvent déplacer leur propre jeton.', 'Players can move their own piece.'));
  return out;
}

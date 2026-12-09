// Plateau d'une carte vu par le connecteur Claude (2.3) : cases nommées comme get_map (C4, 0304), jetons décrits dans
// la langue du lecteur. Partagé par get_map (server/mcp/v2.js) et place_on_board (server/mcp/v3.js). Lot 4 (M9) : vision
// et lumière décrites (lumière ambiante, yeux du groupe, lumières, portes ouvertes, cases vues) d'après le plateau déjà
// projeté pour le lecteur (un joueur n'apprend que ce que voit son groupe).
import { cellAt, cellName } from '../../shared/mapdata.js';
import { SIZES } from '../../shared/board.js';
import { LIGHT_TERMS, decodeSight } from '../../shared/vision.js';

const KIND_L = { pc: ['personnage', 'PC'], npc: ['PNJ', 'NPC'], monster: ['monstre', 'monster'], treasure: ['trésor', 'treasure'], trap: ['piège', 'trap'], object: ['objet', 'object'], marker: ['repère', 'marker'] };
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

/**
 * Lignes Markdown des jetons d'un plateau (déjà projeté pour le lecteur).
 * @param {any} board
 * @param {any} g
 * @param {{ lang?: string, memberName?: (id: string) => string, title?: (s: any) => string }} [options]
 */
export function piecesLines(board, g, { lang = 'fr', memberName = () => '', title = (s) => s } = {}) {
  const L = (fr, en) => (lang === 'en' ? en : fr);
  const tokens = Array.isArray(board?.tokens) ? board.tokens : [];
  const out = [`## ${L('Jetons', 'Pieces')} (${tokens.length})`];
  if (!tokens.length) { out.push(L('Aucun jeton sur ce plateau.', 'No piece on this board.')); return out.concat(visionLines(board, g, { lang, title })); }
  for (const t of tokens) {
    const bits = [pieceKindText(t.k, lang), g ? pieceCell(g, t) : '?'];
    if (t.size && t.size !== 'M') bits.push(L(`taille ${t.size}`, `size ${t.size}`));
    if (t.hidden) bits.push(L('caché aux joueurs', 'hidden from players'));
    if (t.ctrl) bits.push(L(`déplacé par ${memberName(t.ctrl) || '?'}`, `moved by ${memberName(t.ctrl) || '?'}`));
    if (t.combatantId) bits.push(L('relié au combat', 'linked to the combat'));
    out.push(`- **${title(t.name) || pieceKindText(t.k, lang)}** — ${bits.join(' · ')} — id \`${t.id}\``);
  }
  if (board.playersMove) out.push('', L('Les joueurs peuvent déplacer leur propre jeton.', 'Players can move their own piece.'));
  return out.concat(visionLines(board, g, { lang, title }));
}

const AMB_L = { bright: ['lumière vive', 'bright light'], dim: ['lumière faible', 'dim light'], dark: ['ténèbres', 'darkness'] };
/** Lignes Markdown « Vision et lumière » d'un plateau (déjà projeté pour le lecteur) ; [] si la vision est coupée. */
export function visionLines(board, g, { lang = 'fr', title = (s) => s } = {}) {
  const v = board?.vision;
  if (!v?.on) return [];
  const en = lang === 'en';
  const L = (fr, e) => (en ? e : fr);
  const amb = AMB_L[board.amb || v.amb || v.ambient] ? board.amb || v.amb || v.ambient : 'dark';
  const byId = new Map((board.tokens || []).map((t) => [t.id, t]));
  const name = (id) => title(byId.get(id)?.name || '') || '?';
  const head = [L('vision activée : les joueurs ne voient que ce que voit leur groupe', 'vision on: players only see what their party sees'), L(`lumière ambiante : ${AMB_L[amb][0]}`, `ambient light: ${AMB_L[amb][1]}`)];
  if (v.ambient === 'clock') head.push(L('d’après l’heure du jeu', 'from the game time'));
  if (v.reveal) head.push(L('brouillard levé au passage', 'fog lifts as they pass'));
  const out = ['', `## ${L('Vision et lumière', 'Vision and light')}`, head.join(' · ')];
  if (Array.isArray(board.eyes)) {
    const eyes = board.eyes.map((e) => `${name(e.id)} (${e.dv > 0 ? L(`vision dans le noir ${e.dv} ft`, `darkvision ${e.dv} ft`) : L('sans vision dans le noir', 'no darkvision')})`);
    out.push(`${L('Le groupe voit par : ', 'The party sees through: ')}${eyes.length ? eyes.join(', ') : L('personne', 'nobody')}`);
  }
  const level = g && typeof board.sight === 'string' ? decodeSight(board.sight, g.n) : null;
  if (level) {
    let n = 0, b = 0;
    for (let i = 0; i < level.length; i++) { if (level[i]) n++; if (level[i] === 2) b++; }
    out.push(L(`Cases vues par le groupe : ${n} (dont ${b} en lumière vive).`, `Cells seen by the party: ${n} (${b} in bright light).`));
  }
  const lights = Array.isArray(v.lights) ? v.lights : [];
  if (lights.length) {
    out.push(L(`Lumières (${lights.length}) :`, `Lights (${lights.length}):`));
    for (const l of lights) {
      const tm = LIGHT_TERMS[l.kind];
      let nm = l.name ? title(l.name) : tm ? tm[en ? 0 : 1] : L('Lumière', 'Light');
      if (!l.name && l.kind === 'lanternLow') nm += L(' (capote baissée)', ' (hood lowered)');
      const i = !l.tok && g ? cellAt(g, l.x, l.y) : -1;
      const where = l.tok ? L(`portée par ${name(l.tok)}`, `carried by ${name(l.tok)}`) : L(`posée en ${i >= 0 ? cellName(g, i) : '?'}`, `placed on ${i >= 0 ? cellName(g, i) : '?'}`);
      const radii = l.dark ? L(`ténèbres magiques sur ${l.bright + l.dim} ft`, `magical darkness over ${l.bright + l.dim} ft`)
        : [l.bright ? L(`vive ${l.bright} ft`, `bright ${l.bright} ft`) : '', l.dim ? L(`faible +${l.dim} ft`, `dim +${l.dim} ft`) : ''].filter(Boolean).join(', ');
      const state = l.off ? L('éteinte', 'put out') : l.track ? L('suivie par le temps qui passe (s’éteint à la fin du suivi)', 'tracked by the passing of time (goes out when the tracker ends)') : '';
      out.push(`- ${nm} — ${where} — ${radii}${state ? ` — ${state}` : ''}`);
    }
  }
  if (Array.isArray(v.open) && v.open.length && g) out.push(`${L('Portes ouvertes', 'Open doors')}${L(' : ', ': ')}${v.open.map((i) => cellName(g, i)).join(', ')}`);
  return out;
}

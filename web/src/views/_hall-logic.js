/* 4.0.2 (chantier accueil-campagnes) : dessins et petits calculs de l'accueil des campagnes, sans DOM (testés par
   test/web/accueil-campagnes.test.js) :
   - sceauSvg : le sceau d'une campagne (ses initiales, ou les armoiries de la guilde, cerclées de son nom), dessiné à
     l'encre de l'apparence par des classes (styles/hall.css) : aucune couleur écrite ici ;
   - illustrationSvg : la table de jeu vue de dessus (carte déroulée, dés, chandelle, chaises), dessin original au trait ;
   - jetonInvitation : le jeton d'un lien ou d'un code d'invitation collé. */
import { esc } from '../core/util.js';

const R = 47; // rayon de la ligne de la légende (périmètre ≈ 295)
const PERIMETRE = Math.round(2 * Math.PI * R);
/** Légende tournante du sceau : le nom (et la guilde), répété pour faire le tour (40 signes au moins, l'espacement
 *  des lettres ne s'étire pas), coupé au-delà de 56. */
export function legendeSceau(nom, guilde = '') {
  const base = [String(nom || '').trim(), String(guilde || '').trim()].filter(Boolean).join(' • ');
  if (!base) return '';
  let l = base;
  while ([...l].length < 40) l = `${l} • ${base}`;
  const c = [...l];
  return `${c.length > 56 ? `${c.slice(0, 55).join('').trim()}…` : l} •`;
}

/**
 * Sceau d'une campagne (SVG, aria-hidden : le nom est écrit à côté). o : { id (identifiant de la campagne : sert aux
 * identifiants du dessin), initiales, legende, armes (SVG des armoiries déjà produit par _mj-arms.js, ou '') }.
 */
export function sceauSvg({ id = '', initiales = '', legende = '', armes = '' } = {}) {
  const uid = `hls-${String(id).replace(/[^\w-]/g, '')}`;
  const ini = [...String(initiales || '')].slice(0, 2).join('');
  const centre = armes
    ? armes.replace(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" /, '<svg x="39" y="34" width="42" height="50.4" ')
    : `<text class="hl-s-ini" x="60" y="61" text-anchor="middle" dominant-baseline="central"${ini.length > 1 ? ' data-n="2"' : ''}>${esc(ini)}</text>`;
  const defs = legende ? `<defs><path id="${uid}" d="M${60 - R} 60a${R} ${R} 0 1 1 ${2 * R} 0a${R} ${R} 0 1 1 -${2 * R} 0"/></defs>` : '';
  const leg = legende ? `<text class="hl-s-leg"><textPath href="#${uid}" textLength="${PERIMETRE - 4}" lengthAdjust="spacing">${esc(legende)}</textPath></text>` : '';
  return `<svg class="hl-sceau-svg" viewBox="0 0 120 120" focusable="false" aria-hidden="true">${defs}`
    + '<circle class="hl-s-fond" cx="60" cy="60" r="58"/><circle class="hl-s-trait" cx="60" cy="60" r="55.5"/><circle class="hl-s-trait" cx="60" cy="60" r="40.5"/>'
    + `${leg}${centre}</svg>`;
}

/**
 * Illustration de l'en-tête : la table de jeu vue de dessus (une carte déroulée et son chemin, deux dés, une chandelle,
 * des chaises autour). Dessin original au trait (currentColor : l'encre de l'apparence), deux détails à la couleur de la
 * marque (le chemin, la flamme) ; aria-hidden.
 */
export function illustrationSvg() {
  const chaises = [[52, 4], [91, 4], [130, 4], [52, 112], [91, 112], [130, 112]].map(([x, y]) => `<rect x="${x}" y="${y}" width="18" height="8" rx="3"/>`).join('')
    + '<rect x="2" y="53" width="8" height="18" rx="3"/><rect x="190" y="53" width="8" height="18" rx="3"/>';
  // hexagones pâles de la carte (trois rangées, à plat)
  let hex = '';
  for (let r = 0; r < 3; r++) for (let c = 0; c < 6; c++) {
    const x = 58 + c * 10.5, y = 48 + r * 12 + (c % 2) * 6;
    hex += `M${x - 6} ${y}l3-5.2h6l3 5.2-3 5.2h-6z`;
  }
  return '<svg class="hl-illu" viewBox="0 0 200 124" focusable="false" aria-hidden="true">'
    + `<g class="hl-i-chaises">${chaises}</g>`
    + '<rect class="hl-i-table" x="14" y="16" width="172" height="92" rx="14"/>'
    + '<g transform="rotate(-5 90 62)"><rect class="hl-i-carte" x="48" y="38" width="80" height="50" rx="1.5"/>'
    + '<rect class="hl-i-rouleau" x="43" y="36" width="7" height="54" rx="3.5"/><rect class="hl-i-rouleau" x="126" y="36" width="7" height="54" rx="3.5"/>'
    + `<path class="hl-i-hex" d="${hex}"/><path class="hl-i-relief" d="M66 70l6-9 6 9M74 70l5-7 5 7"/>`
    + '<path class="hl-i-chemin" d="M58 80c10-2 14-10 24-12s14 4 22-4 10-12 16-14"/><path class="hl-i-but" d="M117 46l6 6M123 46l-6 6"/></g>'
    + '<g transform="rotate(14 160 40)"><rect class="hl-i-de" x="152" y="32" width="16" height="16" rx="3"/><circle class="hl-i-pip" cx="156.5" cy="36.5" r="1.4"/><circle class="hl-i-pip" cx="160" cy="40" r="1.4"/><circle class="hl-i-pip" cx="163.5" cy="43.5" r="1.4"/></g>'
    + '<path class="hl-i-de" d="M158 66l11 6.3v12.7l-11 6.3-11-6.3V72.3zM158 66l-6.5 13h13zM151.5 79l-4.5 6M164.5 79l4.5 6M151.5 79h13l-6.5 12"/>'
    + '<circle class="hl-i-bougie" cx="32" cy="40" r="7"/><path class="hl-i-flamme" d="M32 30c3 3.5 3.6 6 1.6 8.2a2.3 2.3 0 0 1-3.2 0C28.4 36 29 33.5 32 30z"/>'
    + '<circle class="hl-i-pion" cx="32" cy="84" r="5"/>'
    + '</svg>';
}

const JETON = /^[A-Za-z0-9_-]{6,128}$/;
/** Jeton d'invitation tiré d'un texte collé : lien complet (…/#/invite/<jeton>), adresse #/invite/<jeton>, ou le jeton seul. */
export function jetonInvitation(texte) {
  const s = String(texte || '').trim();
  if (!s) return null;
  const m = /#\/invite\/([^/?#\s]+)/.exec(s) || /\/invite\/([^/?#\s]+)/.exec(s);
  let j = m ? m[1] : s;
  try { j = decodeURIComponent(j); } catch { /* jeton tel quel */ }
  return JETON.test(j) ? j : null;
}

/* Encre et enluminure vivantes (3.0, VP20). Logique pure (lettrine générée, enveloppe de la première lettre) testée sous
   Node (test/web/mouvement.test.js) ; rien ne touche au DOM à l'import.
   - Titres importants écrits à la plume : animation CSS seule (styles/mouvement.css, « VP20 »), jouée quand le titre
     apparaît (nouvel écran), jamais au simple rendu suivant ; coupée avec les animations.
   - Lettrine enluminée : lettrineHtml(html, seed) enveloppe la première lettre du premier paragraphe dans
     <span class="mvt-lettrine"> (le texte ne change pas : lecteurs d'écran, copier, recherche) et lui donne un cadre
     ornemental généré (SVG en masque, peint aux couleurs du thème) ; le reflet d'or suit la lumière (VP17).
   - Encre qui sèche : inkFresh(id) quand une note est enregistrée ; au rendu suivant, son texte passe de brillant à mat. */
import { motionLevel } from './theme.js';

// ------------------------------------------------------------ lettrine
/** Petit générateur pseudo-aléatoire reproductible (mulberry32) : même graine, même ornement. */
export function rng(seed) {
  let a = 0;
  for (const ch of String(seed)) a = (Math.imul(a ^ ch.charCodeAt(0), 2654435761) + 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const f1 = (n) => Math.round(n * 10) / 10;
/**
 * Ornement d'une lettrine (SVG 100 × 100, formes pleines : sert de masque). Cadre double, quatre fleurons d'angle, rinceau
 * (tige et feuilles) dont la forme dépend de la graine ; le centre reste libre pour la lettre. Dessin original.
 */
export function lettrineSvg(seed = 'a') {
  const r = rng(seed);
  const parts = [];
  // cadre double : filet extérieur plein, filet intérieur fin
  parts.push('<path fill-rule="evenodd" d="M2 2h96v96H2zM6 6v88h88V6z"/>');
  parts.push('<path fill-rule="evenodd" d="M9 9h82v82H9zM10.6 10.6v78.8h78.8V10.6z"/>');
  // fleurons d'angle : un trèfle (trois disques) tourné vers le centre
  for (const [x, y, sx, sy] of [[9, 9, 1, 1], [91, 9, -1, 1], [9, 91, 1, -1], [91, 91, -1, -1]]) {
    const k = 3 + r() * 1.5;
    parts.push(`<circle cx="${f1(x + sx * 6)}" cy="${f1(y + sy * 3)}" r="${f1(k * 0.7)}"/><circle cx="${f1(x + sx * 3)}" cy="${f1(y + sy * 6)}" r="${f1(k * 0.7)}"/><circle cx="${f1(x + sx * 7.5)}" cy="${f1(y + sy * 7.5)}" r="${f1(k)}"/>`);
  }
  // rinceau : une tige ondulée sur deux côtés opposés, avec des feuilles en amande
  const side = r() < 0.5 ? 'h' : 'v';
  for (const off of [17, 83]) {
    const amp = 2 + r() * 2.5, waves = 2 + Math.floor(r() * 2);
    let d = '';
    const pts = [];
    for (let i = 0; i <= 24; i++) {
      const u = 22 + (56 * i) / 24;
      const w = off + Math.sin((i / 24) * Math.PI * waves + r() * 0.2) * amp;
      pts.push(side === 'h' ? [u, w] : [w, u]);
    }
    d = 'M' + pts.map(([x, y]) => `${f1(x)} ${f1(y)}`).join('L');
    parts.push(`<path d="${d}" fill="none" stroke="#000" stroke-width="1.3" stroke-linecap="round"/>`);
    for (let i = 3; i < 24; i += 5 + Math.floor(r() * 2)) {
      const [x, y] = pts[i];
      const ang = (side === 'h' ? 0 : 90) + (i % 2 ? 40 : -40) + (off > 50 ? 180 : 0);
      parts.push(`<ellipse cx="${f1(x)}" cy="${f1(y)}" rx="3.4" ry="1.4" transform="rotate(${Math.round(ang)} ${f1(x)} ${f1(y)})"/>`);
    }
  }
  // semis de points d'or dans le champ, hors du centre
  const n = 6 + Math.floor(r() * 5);
  for (let i = 0; i < n; i++) {
    const x = 14 + r() * 72, y = 14 + r() * 72;
    if (Math.abs(x - 50) < 26 && Math.abs(y - 50) < 26) continue;
    parts.push(`<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(0.8 + r() * 0.8)}"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${parts.join('')}</svg>`;
}
/** URL data: d'un SVG (encodage minimal, sûr dans un attribut style entre guillemets doubles échappés). */
export const svgUrl = (svg) => `url("data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29')}")`;

/**
 * Lettrine sur un HTML de Markdown déjà rendu et sûr (md()) : si le premier élément est un paragraphe qui commence par une
 * lettre, il reçoit la classe mvt-lettre et, en tête, un ornement décoratif (aria-hidden) qui dessine la lettre ; la vraie
 * lettre reste dans le texte (masquée à l'écran par ::first-letter) : texte, copie, lecteurs d'écran et innerText inchangés.
 * o.min : longueur de texte en dessous de laquelle on ne fait rien (une lettrine sur une ligne est ridicule).
 */
export function lettrineHtml(html, seed = '', { min = 240 } = {}) {
  const s = String(html || '');
  // la ponctuation qui suit la lettre (L’, L') fait partie de ::first-letter : l'ornement la dessine aussi
  const m = /^(\s*)<p>(\p{L})((?:[’.,;:!?»)\]]|&#39;|&#x27;|&apos;)*)/u.exec(s);
  if (!m) return s;
  const text = s.replace(/<[^>]*>/g, '');
  if (text.length < min) return s;
  const letter = m[2];
  const shown = letter + m[3].replace(/&#39;|&#x27;|&apos;/g, '\'');
  const style = `--mvt-orn:${svgUrl(lettrineSvg(`${seed}:${letter.toUpperCase()}`))}`.replace(/"/g, '&quot;');
  return `${m[1]}<p class="mvt-lettre"><span class="mvt-lettrine" aria-hidden="true" data-l="${shown}" style="${style}"></span>${s.slice(m[1].length + 3)}`;
}

// ------------------------------------------------------------ encre qui sèche
const fresh = new Map(); // id → instant
/** Une note vient d'être enregistrée : son texte sèchera au prochain rendu (4 s pour apparaître, au plus). */
export function inkFresh(id) {
  if (!id) return;
  fresh.set(String(id), Date.now());
  if (fresh.size > 20) fresh.delete(fresh.keys().next().value);
  // le rendu qui montre le texte enregistré a pu avoir lieu avant cet appel : une passe à l'image suivante aussi
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => inkPass(document));
}
/** Sélecteurs où trouver le texte d'une entrée enregistrée (carnet, page du wiki, notes de la fiche). */
const INK_TARGETS = (id) => [`[data-note-body="${id}"]`, `.wk-page[data-key="page-${id}"] .wk-body`, `[data-key="n-${id}"] .prose`];
/** Passe après rendu : sèche l'encre des notes fraîches présentes à l'écran (brillante → mate, moins de 0,6 s, rien de bloqué). */
export function inkPass(root = document) {
  if (!fresh.size) return;
  const lvl = motionLevel();
  for (const [id, at] of fresh) {
    if (Date.now() - at > 4000) { fresh.delete(id); continue; }
    let el = null;
    for (const sel of INK_TARGETS(CSS.escape(id))) { el = root.querySelector(sel) || document.querySelector(sel); if (el) break; }
    if (!el) continue;
    fresh.delete(id);
    if (lvl === 'none' || !el.animate) continue;
    const wet = 'drop-shadow(0 0 .5px color-mix(in srgb, var(--brand) 60%, transparent)) saturate(1.5) contrast(1.12)';
    el.animate([
      { filter: wet, textShadow: '0 1px 0 color-mix(in srgb, var(--surface) 70%, transparent), 0 0 6px color-mix(in srgb, var(--brand) 28%, transparent)' },
      { filter: 'none', textShadow: '0 0 0 transparent' },
    ], { duration: lvl === 'normal' ? 580 : 300, easing: 'cubic-bezier(.3, 0, .2, 1)' });
  }
}

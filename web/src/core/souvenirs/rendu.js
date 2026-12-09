/* Cartes souvenirs (3.2, VP15) : dessin dans un canvas (aucune bibliothèque, aucune image matricielle chargée). La carte
   prend la famille de thème du joueur : fond, surface, encres, accent, or et cire lus dans ses jetons CSS (résolus par
   l'élément sonde, puis lus en sRGB dans un canvas d'un pixel : OKLCH et color-mix compris), polices de titre et de
   texte du thème, motif discret de la famille (logique.js motifDe), grain procédural plafonné (charte : ≤ 6 %). */
import { W, H, MARGE, miseEnPage, paletteDe, motifDe, graine } from './logique.js';

const VARS = { fond: '--bg', surface: '--surface', encre: '--ink', doux: '--muted', accent: '--brand', or: '--or', cire: '--cire' };

/** Couleurs des jetons du thème, en [r, g, b] (null si illisible). */
export function couleursDuTheme(root = document.documentElement) {
  const sonde = document.createElement('span');
  sonde.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  root === document.documentElement ? document.body.appendChild(sonde) : root.appendChild(sonde);
  const px = document.createElement('canvas'); px.width = 1; px.height = 1;
  const g = px.getContext('2d', { willReadFrequently: true });
  const out = {};
  for (const [k, v] of Object.entries(VARS)) {
    sonde.style.color = '';
    sonde.style.color = `var(${v})`;
    const c = getComputedStyle(sonde).color;
    if (!g || !c) { out[k] = null; continue; }
    g.clearRect(0, 0, 1, 1);
    g.fillStyle = '#000'; g.fillStyle = c;
    g.fillRect(0, 0, 1, 1);
    const d = g.getImageData(0, 0, 1, 1).data;
    out[k] = d[3] > 200 ? [d[0], d[1], d[2]] : null;
  }
  sonde.remove();
  return out;
}

const rgb = (c, a = 1) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a})`;
const police = (nom, fallback) => (getComputedStyle(document.documentElement).getPropertyValue(nom).trim() || fallback);

function rond(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

/** Motif de la famille, très discret, sur la surface de la carte. */
function motif(g, nom, p, alea) {
  g.save();
  g.globalAlpha = 0.07;
  g.strokeStyle = rgb(p.encre); g.fillStyle = rgb(p.encre); g.lineWidth = 2;
  if (nom === 'lignes') { for (let y = 220; y < H - 160; y += 54) { g.beginPath(); g.moveTo(MARGE, y); g.lineTo(W - MARGE, y); g.stroke(); } }
  else if (nom === 'quadrillage') { for (let x = 60; x < W; x += 60) { g.beginPath(); g.moveTo(x, 40); g.lineTo(x, H - 40); g.stroke(); } for (let y = 60; y < H; y += 60) { g.beginPath(); g.moveTo(40, y); g.lineTo(W - 40, y); g.stroke(); } }
  else if (nom === 'etoiles') { g.globalAlpha = 0.16; g.fillStyle = rgb(p.or); for (let i = 0; i < 90; i++) { g.beginPath(); g.arc(40 + alea() * (W - 80), 40 + alea() * (H - 80), 1 + alea() * 2.4, 0, Math.PI * 2); g.fill(); } }
  else if (nom === 'bois') { for (let y = 50; y < H; y += 26 + alea() * 18) { g.beginPath(); g.moveTo(30, y); g.bezierCurveTo(W * 0.3, y + 10 * (alea() - 0.5), W * 0.7, y - 10 * (alea() - 0.5), W - 30, y); g.stroke(); } }
  else if (nom === 'braises') { g.globalAlpha = 0.18; const lg = g.createLinearGradient(0, H * 0.55, 0, H); lg.addColorStop(0, rgb(p.accent, 0)); lg.addColorStop(1, rgb(p.accent, 0.9)); g.fillStyle = lg; g.fillRect(0, H * 0.55, W, H * 0.45); }
  else if (nom === 'bougie') { g.globalAlpha = 0.2; const rg = g.createRadialGradient(W / 2, H * 0.32, 20, W / 2, H * 0.32, H * 0.6); rg.addColorStop(0, rgb(p.or, 0.9)); rg.addColorStop(1, rgb(p.or, 0)); g.fillStyle = rg; g.fillRect(0, 0, W, H); }
  else if (nom === 'parchemin') { g.globalAlpha = 0.22; const rg = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.75); rg.addColorStop(0, rgb(p.doux, 0)); rg.addColorStop(1, rgb(p.doux, 0.8)); g.fillStyle = rg; g.fillRect(0, 0, W, H); }
  g.restore();
}

/** Grain procédural (points à graine fixe), opacité ≤ 0,06. */
function grain(g, p, alea, sombre) {
  g.save();
  g.globalAlpha = sombre ? 0.06 : 0.05;
  for (let i = 0; i < 2600; i++) { g.fillStyle = alea() > 0.5 ? rgb(p.encre) : rgb(p.surface); g.fillRect(alea() * W, alea() * H, 1.6, 1.6); }
  g.restore();
}

/** Emblème au trait (original) au centre du cachet. */
function embleme(g, nom, x, y, r, couleur) {
  g.save(); g.strokeStyle = couleur; g.fillStyle = couleur; g.lineWidth = Math.max(3, r / 14); g.lineJoin = 'round'; g.lineCap = 'round';
  const s = r * 0.55;
  g.beginPath();
  if (nom === 'd20') { for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 3; g.lineTo(x + s * Math.cos(a), y + s * Math.sin(a)); } g.closePath(); g.moveTo(x, y - s); g.lineTo(x - s * 0.62, y + s * 0.5); g.lineTo(x + s * 0.62, y + s * 0.5); g.closePath(); }
  else if (nom === 'star') { for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5; const rr = i % 2 ? s * 0.45 : s; g.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a)); } g.closePath(); }
  else if (nom === 'shield') { g.moveTo(x - s * 0.7, y - s * 0.7); g.lineTo(x + s * 0.7, y - s * 0.7); g.lineTo(x + s * 0.7, y); g.quadraticCurveTo(x + s * 0.6, y + s * 0.7, x, y + s); g.quadraticCurveTo(x - s * 0.6, y + s * 0.7, x - s * 0.7, y); g.closePath(); }
  else if (nom === 'scroll') { g.rect(x - s * 0.6, y - s * 0.7, s * 1.2, s * 1.4); g.moveTo(x - s * 0.35, y - s * 0.3); g.lineTo(x + s * 0.35, y - s * 0.3); g.moveTo(x - s * 0.35, y); g.lineTo(x + s * 0.35, y); g.moveTo(x - s * 0.35, y + s * 0.3); g.lineTo(x + s * 0.2, y + s * 0.3); }
  else { for (const d of [-1, 1]) { for (let i = 0; i < 5; i++) { const a = Math.PI / 2 + d * (0.5 + i * 0.32); g.moveTo(x + d * s * 0.15 + Math.cos(a) * s * 0.7, y + Math.sin(a) * s * 0.7); g.ellipse(x + Math.cos(a) * s * 0.78, y + Math.sin(a) * s * 0.78, s * 0.16, s * 0.08, a + Math.PI / 2, 0, Math.PI * 2); } } }
  g.stroke(); g.restore();
}

/** Cachet de cire (teinte --cire), bord irrégulier à graine fixe, emblème gravé. */
function cachet(g, o, p, alea) {
  g.save();
  g.beginPath();
  for (let i = 0; i <= 28; i++) { const a = (i / 28) * Math.PI * 2; const rr = o.r * (0.94 + alea() * 0.1); g.lineTo(o.x + rr * Math.cos(a), o.y + rr * Math.sin(a)); }
  g.closePath();
  const rg = g.createRadialGradient(o.x - o.r * 0.3, o.y - o.r * 0.3, o.r * 0.1, o.x, o.y, o.r);
  rg.addColorStop(0, rgb(p.cire.map((v) => Math.min(255, v + 40)))); rg.addColorStop(1, rgb(p.cire));
  g.fillStyle = rg; g.shadowColor = 'rgba(0,0,0,.28)'; g.shadowBlur = 10; g.shadowOffsetY = 4; g.fill();
  g.shadowColor = 'transparent';
  g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,.18)'; g.beginPath(); g.arc(o.x, o.y, o.r * 0.72, 0, Math.PI * 2); g.stroke();
  embleme(g, o.embleme, o.x, o.y, o.r * 0.72, 'rgba(255, 245, 230, .82)');
  g.restore();
}

/**
 * Dessine la carte souvenir et rend son PNG (Blob). contenu : logique.js contenuSouvenir ; kind : genre ; famille et sombre :
 * la famille de thème du joueur (core/theme.js). L'image ne part nulle part : l'appelant la montre et la télécharge sur un geste.
 * @param {any} contenu @param {{ kind: string, famille?: string, sombre?: boolean, couleurs?: any, cle?: string }} o
 */
export async function dessinerSouvenir(contenu, { kind, famille = 'registre', sombre = false, couleurs = null, cle = '' }) {
  try { await document.fonts?.ready; } catch (e) { /* polices du système */ }
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  if (!g) throw new Error('canvas');
  const p = paletteDe(couleurs || couleursDuTheme(), sombre);
  const alea = graine(`${kind}|${contenu.titre}|${cle}`);
  const fTitre = police('--font-title', 'Georgia, serif');
  const fCorps = police('--font-body', 'system-ui, sans-serif');
  const fNum = police('--font-num', fTitre);
  const fonte = (o) => `${o.gras ? '700 ' : ''}${o.taille}px ${o.police === 'titre' ? fTitre : o.police === 'num' ? fNum : fCorps}`;
  // fond et surface (une matière, une lumière)
  g.fillStyle = rgb(p.fond); g.fillRect(0, 0, W, H);
  rond(g, 36, 36, W - 72, H - 72, 28); g.fillStyle = rgb(p.surface); g.fill();
  g.save(); rond(g, 36, 36, W - 72, H - 72, 28); g.clip();
  motif(g, motifDe(famille), p, alea);
  grain(g, p, alea, sombre);
  // lumière d'en haut à gauche (charte)
  const lum = g.createLinearGradient(0, 0, W, H); lum.addColorStop(0, sombre ? 'rgba(255,255,255,.06)' : 'rgba(255,255,255,.35)'); lum.addColorStop(0.5, 'rgba(255,255,255,0)'); g.fillStyle = lum; g.fillRect(0, 0, W, H);
  g.restore();
  // double filet d'or
  g.lineWidth = 3; g.strokeStyle = rgb(p.or, 0.9); rond(g, 60, 60, W - 120, H - 120, 20); g.stroke();
  g.lineWidth = 1.5; g.strokeStyle = rgb(p.or, 0.6); rond(g, 72, 72, W - 144, H - 144, 14); g.stroke();
  const mesure = (t, taille, pol) => { g.font = fonte({ taille, police: pol }); return g.measureText(t).width; };
  for (const o of miseEnPage(contenu, { mesure, kind })) {
    if (o.op === 'filet') { g.strokeStyle = rgb(p[o.couleur] || p.or, 0.85); g.lineWidth = 2; g.beginPath(); g.moveTo(o.x1, o.y); g.lineTo(o.x2, o.y); g.stroke(); continue; }
    if (o.op === 'cachet') { cachet(g, o, p, alea); continue; }
    g.font = fonte(o); g.textAlign = o.align || 'center'; g.textBaseline = 'alphabetic';
    if ('letterSpacing' in g && o.espace) g.letterSpacing = `${o.espace}px`;
    if (o.grave) { g.fillStyle = sombre ? 'rgba(0,0,0,.55)' : 'rgba(255,255,255,.7)'; g.fillText(o.texte, o.x, o.y + 3); }
    g.fillStyle = rgb(p[o.couleur] || p.encre);
    g.fillText(o.texte, o.x, o.y);
    if ('letterSpacing' in g) g.letterSpacing = '0px';
  }
  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('png'))), 'image/png'));
}

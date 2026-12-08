/* Traînée des dés 3D (3.1, VP38 « atelier de dés ») : derrière chaque dé qui roule, la traînée choisie par son joueur
   (étincelles, étoiles, fumée, braises, pétales), dessinée en Canvas 2D sur un calque transparent qui ne prend aucun clic,
   sous le canvas WebGL (derrière les dés). Chargé avec les dés 3D (jamais dans le socle). Les points viennent du lecteur
   (core/des3d/index.js : position à l'écran de chaque dé à chaque image) ; une traînée s'efface en 0,6 s après l'arrêt.
   Rien ici quand les animations sont réduites : les dés 3D eux-mêmes ne roulent pas. Couleurs fixes et douces (jamais
   d'éclair, WCAG 2.3.1). */

export const VIE_MS = 600;
const MAX_POINTS = 16;
let cv = null, g = null;

function ensure() {
  if (cv?.isConnected) return;
  cv = document.createElement('canvas');
  cv.className = 'd3-trainee';
  cv.setAttribute('aria-hidden', 'true');
  cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:984';
  document.body.appendChild(cv);
  g = cv.getContext('2d');
}
function retirer() { cv?.remove(); cv = null; g = null; }

/**
 * Ajoute la position de chaque dé d'une scène (points d'écran du lecteur) à sa traînée. sc.trainee : [[{ x, y, t }]].
 * @param {any} sc scène du lecteur @param {{ x: number, y: number, r: number }[]} pts @param {number} now
 */
export function noterPoints(sc, pts, now) {
  if (!sc.trainee) sc.trainee = [];
  pts.forEach((p, i) => {
    const l = sc.trainee[i] || (sc.trainee[i] = []);
    const prev = l[l.length - 1];
    if (prev && Math.hypot(prev.x - p.x, prev.y - p.y) < 3) return; // dé presque immobile : pas de point de plus
    l.push({ x: p.x, y: p.y, r: p.r, t: now });
    if (l.length > MAX_POINTS) l.shift();
  });
}

/** Petit hachage déterministe : les mêmes points tremblent pareil d'une image à l'autre (aucun scintillement). */
const h = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

const STYLES = {
  sparks(c, p, a, k, i) {
    c.fillStyle = `rgba(255,246,214,${0.85 * a})`;
    const r = 1.6 + 2.2 * a;
    c.beginPath(); c.arc(p.x + (h(i) - 0.5) * 10 * (1 - a), p.y + (h(i + 7) - 0.5) * 10 * (1 - a), r, 0, Math.PI * 2); c.fill();
  },
  stars(c, p, a, k, i) {
    const r = 2.5 + 3.5 * a, x = p.x + (h(i) - 0.5) * 8, y = p.y + (h(i + 3) - 0.5) * 8;
    c.fillStyle = `rgba(255,232,150,${0.9 * a})`;
    c.beginPath();
    for (let j = 0; j < 8; j++) { const ang = (j * Math.PI) / 4 + h(i) * 3; const rr = j % 2 ? r * 0.35 : r; c.lineTo(x + Math.cos(ang) * rr, y + Math.sin(ang) * rr); }
    c.closePath(); c.fill();
  },
  smoke(c, p, a) {
    const r = (p.r || 20) * (0.35 + 0.6 * (1 - a));
    const gr = c.createRadialGradient(p.x, p.y - (1 - a) * 12, 0, p.x, p.y - (1 - a) * 12, r);
    gr.addColorStop(0, `rgba(150,150,160,${0.32 * a})`); gr.addColorStop(1, 'rgba(150,150,160,0)');
    c.fillStyle = gr; c.beginPath(); c.arc(p.x, p.y - (1 - a) * 12, r, 0, Math.PI * 2); c.fill();
  },
  embers(c, p, a, k, i) {
    const y = p.y - (1 - a) * 26 * (0.5 + h(i)), x = p.x + (h(i + 1) - 0.5) * 14;
    const r = 2 + 3 * a;
    const gr = c.createRadialGradient(x, y, 0, x, y, r * 2.4);
    gr.addColorStop(0, `rgba(255,190,90,${0.9 * a})`); gr.addColorStop(1, 'rgba(230,80,20,0)');
    c.fillStyle = gr; c.beginPath(); c.arc(x, y, r * 2.4, 0, Math.PI * 2); c.fill();
  },
  petals(c, p, a, k, i) {
    const x = p.x + (h(i) - 0.5) * 16 * (1 - a), y = p.y + (1 - a) * 18;
    c.save(); c.translate(x, y); c.rotate(h(i + 2) * 6 + (1 - a) * 2);
    c.fillStyle = `rgba(240,150,190,${0.8 * a})`;
    c.beginPath(); c.ellipse(0, 0, 5 * (0.6 + a * 0.4), 2.6, 0, 0, Math.PI * 2); c.fill();
    c.restore();
  },
};
export const TRAINEES = Object.keys(STYLES);

/**
 * Dessine les traînées de toutes les scènes ; retire le calque quand il n'y a plus rien à dessiner.
 * @param {any[]} scenes scènes du lecteur (sc.look.trail, sc.trainee) @param {number} now
 */
export function dessinerTrainees(scenes, now) {
  const vivantes = scenes.filter((sc) => sc.trainee && STYLES[sc.look?.trail] && sc.trainee.some((l) => l.some((p) => now - p.t < VIE_MS)));
  if (!vivantes.length) { retirer(); return; }
  ensure();
  const dpr = Math.min(1.5, window.devicePixelRatio || 1);
  const w = Math.round(window.innerWidth * dpr), hh = Math.round(window.innerHeight * dpr);
  if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, window.innerWidth, window.innerHeight);
  for (const sc of vivantes) {
    const draw = STYLES[sc.look.trail];
    sc.trainee.forEach((l, di) => {
      l.forEach((p, i) => {
        const a = 1 - (now - p.t) / VIE_MS;
        if (a <= 0) return;
        draw(g, p, a, i / l.length, Math.round(p.t / 16) + di * 31 + i);
      });
    });
  }
}
/** Efface tout (arrêt du lecteur). */
export function effacerTrainees() { retirer(); }

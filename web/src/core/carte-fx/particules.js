/* Carte vivante (3.1, VP29) : moteur de particules des effets de sorts. Chargé à la demande (import() au premier effet
   joué, jamais dans le socle ni le noyau). Canvas 2D plein écran, transparent, qui ne prend aucun clic ; chaque effet
   suit la carte (zoom, déplacement, relief, caméra de l'écran de table) par la matrice écran de son élément de référence
   (getScreenCTM), et reste DÉCOUPÉ aux cases que le lecteur voit (chemin fourni par le lecteur) : rien ne se dessine sous
   le brouillard ni hors de la vue du groupe.
   - qualité adaptée : images par seconde mesurées par fenêtres de 0,5 s (logique.js) ; sous 50, moitié moins de
     particules ; trop lent, version fixe pour la séance ; onglet caché : tout s'arrête ;
   - version fixe (Animations réduites ou aucune, économie d'énergie, appareil trop lent) : la zone teintée, le symbole
     du type au centre, posée puis retirée (fondu doux en « Réduites », rien qui bouge en « Aucune »).
   Dessins et réglages originaux ; un seul canvas pour tous les effets. */
import { fpsDe, ajusterQualite, particulesA } from './logique.js';

let canvas = null, g = null, raf = 0;
const effets = [];
let qualite = { niveau: 'haute', bas: 0, haut: 0 };
const instants = [];
let fenetre = 0;
const journal = []; // derniers effets joués (lecture par les tests de bout en bout : window.__carteFx)
const mesures = [];

function ensure() {
  if (canvas?.isConnected) return true;
  canvas = document.createElement('canvas');
  canvas.className = 'cv-fx-scene';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:45;display:block';
  document.body.appendChild(canvas);
  g = canvas.getContext('2d');
  if (!g) { canvas.remove(); canvas = null; return false; }
  return true;
}
function taille() {
  const dpr = Math.min(2, window.devicePixelRatio || 1) * (qualite.niveau === 'basse' ? 0.6 : 1);
  const w = Math.round(window.innerWidth * dpr), h = Math.round(window.innerHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  return dpr;
}

// ------------------------------------------------------------ couleurs (thème)
const probe = { el: null, g: null };
/** Couleur du type mêlée à l'accent du thème (valorisée dans chaque famille), en rgb() lisible par le canvas. */
function resoudre(css) {
  try {
    if (!probe.el) { probe.el = document.createElement('i'); probe.el.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden'; document.body.appendChild(probe.el); }
    probe.el.style.color = '';
    probe.el.style.color = css;
    return enRgb(getComputedStyle(probe.el).color || css);
  } catch (e) { return css; }
}
/** Toute couleur CSS (oklch(), color(), nom…) ramenée en rgb() par un canevas d'un pixel : la couleur calculée d'un
 * color-mix(in oklch, …) reste en oklch(), dont les nombres ne sont pas des composantes rouge, vert, bleu. */
function enRgb(css) {
  try {
    if (!probe.g) { const c = document.createElement('canvas'); c.width = 1; c.height = 1; probe.g = c.getContext('2d', { willReadFrequently: true }); }
    const g = probe.g;
    g.clearRect(0, 0, 1, 1);
    g.fillStyle = '#808080';
    g.fillStyle = css;
    g.fillRect(0, 0, 1, 1);
    const d = g.getImageData(0, 0, 1, 1).data;
    return `rgb(${d[0]},${d[1]},${d[2]})`;
  } catch (e) { return css; }
}
const rgba = (c, a) => {
  const m = String(c).match(/[\d.]+/g);
  if (!m || m.length < 3) return c;
  return `rgba(${Math.round(m[0])},${Math.round(m[1])},${Math.round(m[2])},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
};
function palette(recette, clair) {
  const accent = 'var(--accent, var(--brand, #b5651d))';
  const base = resoudre(`color-mix(in oklch, ${recette.teinte} 82%, ${accent})`);
  const coeur = resoudre(`color-mix(in oklch, ${recette.coeur} 88%, ${accent})`);
  // thème clair (parchemin) : couleurs un peu plus denses, mélange ordinaire (l'additif s'y perdrait dans le blanc)
  const fonce = clair ? resoudre(`color-mix(in oklch, ${recette.teinte} 78%, #1a1205)`) : base;
  return { base: clair ? fonce : base, coeur, mode: clair ? 'source-over' : 'lighter' };
}
function themeClair(el) {
  try {
    const c = getComputedStyle(el).backgroundColor.match(/[\d.]+/g);
    if (!c || (c[3] !== undefined && Number(c[3]) === 0)) return !document.documentElement.dataset.theme?.includes('nuit');
    const [r, gg, b] = c.map(Number);
    return 0.2126 * r + 0.7152 * gg + 0.0722 * b > 140;
  } catch (e) { return true; }
}

// ------------------------------------------------------------ hasard reproductible (même effet chez tous)
function graine(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function alea(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ------------------------------------------------------------ naissance des particules
/** Particules d'un effet (unités de carte). e : effet préparé (index.js). */
function semer(e, n) {
  const R = e.rnd, S = e.S, out = [];
  const rec = e.effet.recette;
  const life = e.effet.duree;
  for (let k = 0; k < n; k++) {
    let x, y, vx = 0, vy = 0, delai = 0;
    const v = 0.4 + R() * 0.8;
    switch (e.effet.forme) {
      case 'sphere': {
        const a = R() * Math.PI * 2, d = Math.sqrt(R()) * e.rayon * 0.25;
        x = e.ox + Math.cos(a) * d; y = e.oy + Math.sin(a) * d;
        const sp = (e.rayon * (0.6 + R() * 0.5)) / (life * 0.55);
        vx = Math.cos(a) * sp; vy = Math.sin(a) * sp; delai = R() * life * 0.25;
        break;
      }
      case 'cone': {
        const a = e.dir + (R() - 0.5) * 0.93, sp = (e.longueur * (0.55 + R() * 0.5)) / (life * 0.6);
        x = e.ox; y = e.oy; vx = Math.cos(a) * sp; vy = Math.sin(a) * sp; delai = R() * life * 0.35;
        break;
      }
      case 'ligne': {
        const t = R(), w = (R() - 0.5) * e.largeur;
        x = e.ox + Math.cos(e.dir) * e.longueur * t - Math.sin(e.dir) * w; y = e.oy + Math.sin(e.dir) * e.longueur * t + Math.cos(e.dir) * w;
        vx = (R() - 0.5) * S * 0.0008; vy = (R() - 0.5) * S * 0.0008; delai = t * life * 0.3;
        break;
      }
      case 'cube': {
        const u = R(), w = R();
        x = e.ox + Math.cos(e.dir) * e.longueur * u - Math.sin(e.dir) * (w - 0.5) * e.longueur; y = e.oy + Math.sin(e.dir) * e.longueur * u + Math.cos(e.dir) * (w - 0.5) * e.longueur;
        delai = R() * life * 0.4;
        break;
      }
      default: { // rayon : particules de traîne derrière chaque fléchette (posées au vol, voir dessinerRayon)
        x = e.ox; y = e.oy; delai = 0;
      }
    }
    // mouvement propre au type
    if (rec.mouvement === 'monte') vy -= S * 0.0009 * v;
    else if (rec.mouvement === 'tombe') vy += S * 0.0011 * v;
    else if (rec.mouvement === 'derive') { vx += (R() - 0.5) * S * 0.0006; vy += (R() - 0.5) * S * 0.0006; }
    else if (rec.mouvement === 'rampe') { vx *= 0.45; vy *= 0.45; }
    out.push({ x, y, vx, vy, delai, vie: life * (0.45 + R() * 0.5), taille: S * (0.05 + R() * 0.09) * (rec.grain === 'fumee' || rec.grain === 'nuage' ? 3.2 : 1), rot: R() * 6.28, vr: (R() - 0.5) * 0.01 });
  }
  return out;
}

// ------------------------------------------------------------ dessin
function grain(e, p, a) {
  const c = e.pal, s = p.taille;
  switch (e.effet.recette.grain) {
    case 'braise': {
      const gr = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, s * 2.2);
      gr.addColorStop(0, rgba(c.coeur, a)); gr.addColorStop(0.4, rgba(c.base, a * 0.7)); gr.addColorStop(1, rgba(c.base, 0));
      g.fillStyle = gr; g.beginPath(); g.arc(p.x, p.y, s * 2.2, 0, 6.283); g.fill();
      break;
    }
    case 'cristal': {
      g.save(); g.translate(p.x, p.y); g.rotate(p.rot);
      g.fillStyle = rgba(c.coeur, a); g.strokeStyle = rgba(c.base, a);
      g.lineWidth = s * 0.25; g.beginPath(); g.moveTo(0, -s * 1.6); g.lineTo(s * 0.6, 0); g.lineTo(0, s * 1.6); g.lineTo(-s * 0.6, 0); g.closePath(); g.fill(); g.stroke();
      g.restore();
      break;
    }
    case 'arc': {
      g.strokeStyle = rgba(c.coeur, a); g.lineWidth = s * 0.4; g.beginPath();
      let x = p.x, y = p.y; g.moveTo(x, y);
      for (let k = 0; k < 3; k++) { x += (Math.cos(p.rot + k) * s * 2.4); y += (Math.sin(p.rot * 1.7 + k) * s * 2.4); g.lineTo(x, y); }
      g.stroke();
      break;
    }
    case 'goutte': {
      g.fillStyle = rgba(c.base, a); g.beginPath(); g.ellipse(p.x, p.y, s * 0.7, s * 1.2, 0, 0, 6.283); g.fill();
      g.fillStyle = rgba(c.coeur, a * 0.8); g.beginPath(); g.arc(p.x - s * 0.2, p.y - s * 0.3, s * 0.3, 0, 6.283); g.fill();
      break;
    }
    case 'fumee': case 'nuage': {
      const gr = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, s);
      gr.addColorStop(0, rgba(c.base, a * 0.38)); gr.addColorStop(1, rgba(c.base, 0));
      g.fillStyle = gr; g.beginPath(); g.arc(p.x, p.y, s, 0, 6.283); g.fill();
      break;
    }
    case 'rai': {
      g.strokeStyle = rgba(c.coeur, a); g.lineWidth = s * 0.35; g.beginPath();
      g.moveTo(p.x, p.y); g.lineTo(p.x + p.vx * 60, p.y + p.vy * 60); g.stroke();
      break;
    }
    case 'onde': {
      g.strokeStyle = rgba(c.base, a * 0.8); g.lineWidth = s * 0.3; g.beginPath(); g.arc(p.x, p.y, s * (1.5 + (1 - a) * 3), 0, 6.283); g.stroke();
      break;
    }
    default: { // éclat
      g.strokeStyle = rgba(c.coeur, a); g.lineWidth = s * 0.45; g.lineCap = 'round'; g.beginPath();
      g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 40, p.y - p.vy * 40); g.stroke();
    }
  }
}
/** Éclair de la forme (début de l'effet) : la zone s'illumine puis s'éteint. */
function eclair(e, t) {
  const k = t < 0.12 ? t / 0.12 : Math.max(0, 1 - (t - 0.12) / 0.5);
  if (k <= 0) return;
  const c = e.pal;
  if (e.effet.forme === 'sphere') {
    const r = e.rayon * Math.min(1, 0.25 + t * 4);
    const gr = g.createRadialGradient(e.ox, e.oy, 0, e.ox, e.oy, r);
    gr.addColorStop(0, rgba(c.coeur, 0.85 * k)); gr.addColorStop(0.55, rgba(c.base, 0.45 * k)); gr.addColorStop(1, rgba(c.base, 0));
    g.fillStyle = gr; g.beginPath(); g.arc(e.ox, e.oy, r, 0, 6.283); g.fill();
  } else if (e.zone) {
    g.fillStyle = rgba(c.base, 0.3 * k); g.fill(e.zone);
  }
  if (e.effet.forme === 'ligne' && e.effet.type === 'lightning' && t < 0.5) {
    // éclair en zigzag le long de la ligne, qui se redessine (sans clignoter : deux tracés, puis s'efface)
    g.strokeStyle = rgba(c.coeur, 0.9 * k); g.lineWidth = e.S * 0.12; g.lineJoin = 'round'; g.beginPath();
    const n = Math.max(4, Math.round(e.longueur / e.S) * 2);
    for (let i = 0; i <= n; i++) {
      const u = i / n, j = i === 0 || i === n ? 0 : (e.rnd2() - 0.5) * e.largeur;
      const x = e.ox + Math.cos(e.dir) * e.longueur * u - Math.sin(e.dir) * j, y = e.oy + Math.sin(e.dir) * e.longueur * u + Math.cos(e.dir) * j;
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.stroke();
  }
}
/** Rayon (Projectile magique : fléchettes de lumière) : chaque projectile part de l'origine et file vers la cible. */
function dessinerRayon(e, ms) {
  const n = e.effet.projectiles, c = e.pal, vol = 420;
  for (let k = 0; k < n; k++) {
    const t0 = k * 150, u = (ms - t0) / vol;
    if (u < 0) continue;
    // chaque fléchette prend une courbe un peu différente (même chez tous : hasard de la graine)
    const bend = ((k % 2 ? 1 : -1) * (0.15 + 0.1 * (k % 3))) * e.longueur;
    const P = (v) => { const x = e.ox + (e.tx - e.ox) * v, y = e.oy + (e.ty - e.oy) * v, b = Math.sin(v * Math.PI) * bend; return [x - Math.sin(e.dir) * b, y + Math.cos(e.dir) * b]; };
    if (u <= 1) {
      for (let j = 0; j < 7; j++) {
        const v = Math.max(0, u - j * 0.035), [x, y] = P(v), a = 1 - j / 7;
        g.fillStyle = rgba(j ? c.base : c.coeur, a); g.beginPath(); g.arc(x, y, e.S * (0.11 - j * 0.01), 0, 6.283); g.fill();
      }
    } else if (u < 1.8) {
      const a = 1 - (u - 1) / 0.8, [x, y] = P(1);
      const gr = g.createRadialGradient(x, y, 0, x, y, e.S * 0.6);
      gr.addColorStop(0, rgba(c.coeur, a)); gr.addColorStop(1, rgba(c.base, 0));
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, e.S * 0.6 * (1.4 - a * 0.4), 0, 6.283); g.fill();
    }
  }
}
/** Version fixe : zone teintée, symbole du type au centre ; fondu doux (Réduites) ou rien qui bouge (Aucune). */
function dessinerFixe(e, t) {
  const a = e.mode === 'aucun' ? 1 : t < 0.15 ? t / 0.15 : t > 0.8 ? Math.max(0, (1 - t) / 0.2) : 1;
  const c = e.pal;
  if (e.zone) { g.fillStyle = rgba(c.base, 0.32 * a); g.fill(e.zone); }
  const r = e.S * 0.42;
  g.fillStyle = rgba(c.coeur, 0.95 * a); g.strokeStyle = rgba(c.base, a); g.lineWidth = e.S * 0.07;
  g.beginPath(); g.arc(e.cx, e.cy, r, 0, 6.283); g.fill(); g.stroke();
  g.fillStyle = rgba(c.base, a);
  g.beginPath(); g.arc(e.cx, e.cy, r * 0.35, 0, 6.283); g.fill();
}

// ------------------------------------------------------------ boucle
function cadreDe(el) {
  const r = el?.getBoundingClientRect?.();
  return r ? { x: Math.max(0, r.left), y: Math.max(0, r.top), w: Math.min(window.innerWidth, r.right) - Math.max(0, r.left), h: Math.min(window.innerHeight, r.bottom) - Math.max(0, r.top) } : null;
}
function frame(now) {
  raf = 0;
  if (document.hidden) { arreterTout(); return; }
  instants.push(now);
  if (instants.length > 40) instants.shift();
  if (now - fenetre > 500) {
    fenetre = now;
    const fps = fpsDe(instants);
    if (fps != null) { mesures.push(fps); if (mesures.length > 60) mesures.shift(); qualite = ajusterQualite(qualite, fps); }
  }
  const dpr = taille();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, canvas.width, canvas.height);
  for (let i = effets.length - 1; i >= 0; i--) {
    const e = effets[i];
    const ms = now - e.debut;
    const t = ms / e.duree;
    if (t >= 1 || !e.ref.isConnected) { effets.splice(i, 1); e.fin(); continue; }
    const M = e.ref.getScreenCTM?.();
    const cad = cadreDe(e.cadre);
    if (!M || !cad || cad.w <= 0 || cad.h <= 0) continue;
    g.save();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.beginPath(); g.rect(cad.x, cad.y, cad.w, cad.h); g.clip();
    g.transform(M.a, M.b, M.c, M.d, M.e, M.f);
    if (e.vu) g.clip(e.vu);
    g.globalCompositeOperation = e.pal.mode;
    // passé en version fixe en cours de route (appareil trop lent) : on finit sur la version fixe
    if (e.mode !== 'normal' || qualite.niveau === 'fixe') dessinerFixe(e, t);
    else {
      eclair(e, t);
      if (e.effet.forme === 'rayon') dessinerRayon(e, ms);
      const dt = Math.min(48, now - (e.der || now));
      for (const p of e.parts) {
        const age = ms - p.delai;
        if (age < 0 || age > p.vie) continue;
        p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        const k = age / p.vie;
        grain(e, p, (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85) * 0.95);
      }
    }
    e.der = now;
    g.restore();
  }
  if (effets.length) raf = requestAnimationFrame(frame);
  else g.clearRect(0, 0, canvas.width, canvas.height);
}
function arreterTout() {
  for (const e of effets.splice(0)) e.fin();
  if (g && canvas) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); }
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.hidden) arreterTout(); });

/**
 * Joue un effet. o : { id, effet (choisirEffet), mode ('normal' | 'reduit' | 'aucun'), ref (élément SVG dont la matrice
 * écran porte les unités de carte), cadre (élément qui borne le dessin), vu (chemin SVG des cases visibles), zone (chemin
 * SVG des cases touchées et visibles), S (taille d'une case), ox, oy (origine), tx, ty (bout), dir (radians), rayon,
 * longueur, largeur, cx, cy (centre de la zone) }. Rend une promesse résolue à la fin.
 */
export function jouer(o) {
  if (typeof document === 'undefined' || !o?.effet || !ensure()) return Promise.resolve(false);
  const clair = themeClair(o.cadre);
  const fixe = o.mode !== 'normal' || qualite.niveau === 'fixe';
  return new Promise((resolve) => {
    const rnd = alea(graine(String(o.id || 'fx')));
    const e = {
      ...o, rnd, rnd2: alea(graine(String(o.id || 'fx') + '|z')), pal: palette(o.effet.recette, clair),
      mode: fixe ? (o.mode === 'aucun' ? 'aucun' : 'reduit') : 'normal',
      duree: fixe ? 1700 : o.effet.duree + 250, debut: performance.now(),
      vu: o.vu ? new Path2D(o.vu) : null, zone: o.zone ? new Path2D(o.zone) : null,
      fin: () => resolve(true),
    };
    e.parts = fixe ? [] : semer(e, particulesA(o.effet, qualite.niveau));
    journal.push({ id: o.id, type: o.effet.type, forme: o.effet.forme, mode: e.mode, particules: e.parts.length, qualite: qualite.niveau, a: Date.now() });
    if (journal.length > 30) journal.shift();
    effets.push(e);
    if (!raf) raf = requestAnimationFrame(frame);
  });
}
/** État (tests de bout en bout et réglages) : qualité, i/s mesurées, derniers effets. */
export const etat = () => ({ qualite: qualite.niveau, fps: mesures.slice(-12), journal: journal.slice(), enCours: effets.length });
if (typeof window !== 'undefined') Object.defineProperty(window, '__carteFx', { configurable: true, get: () => etat() });

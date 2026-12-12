/* 4.0 (chantier immersion-cartes) : calque ANIMÉ de la vie des cartes (chargé à la demande par _carte-vie.js, seulement
   en mode animé). Un canevas par carte affichée, posé dans le calque de la carte sous les jetons, les repères et le voile
   de la vision ; UNE seule boucle (requestAnimationFrame) pour toute la page.
   - Ce qui bouge : pluie, neige, brume qui traîne, éclairs (rares et doux), feux qui vacillent (lueur et flamme),
     lanternes et lumières des villages, reflets sur l'eau (cases d'eau, rivières relevées sur le dessin), fumées des
     cheminées, pluie sur les vitres (dedans). Chaque effet à la manière de l'encre (maniereVie).
   - Jamais sur les noms (découpés du masque), le brouillard ni les cases que le lecteur ne voit pas (masque des cases
     permises : connues, révélées, vues quand la vision est active), ni sur les jetons (ils sont au-dessus ; écran de
     table : trous sous les jetons). La météo ne tombe que dehors (rue, cour : découpe au dehors du plan).
   - Arrêts : page cachée, carte hors de l'écran, hôte retiré, version fixe. Coût : canevas à la taille de la partie
     visible (au plus un million de pixels, un demi-million sur l'écran de table), particules sans état (calculées depuis
     l'heure), 30 images par seconde quand rien ne tombe et au doigt ; mesure des images par seconde : qualité
     réduite, puis version fixe (appareil trop lent, réglage « Automatique » : 30 jours). */
import { QUALITES_VIE, decisionVie, doitTourner, intervalleVie } from '../core/vie-cartes-logique.js';
import { vieReglage, marquerVieLente } from '../core/vie-cartes.js';
import { casesDehors, casePermise } from './_carte-vie-logique.js';
import { cellsContour } from './_carte-modele.js';
import { cellCenter } from '../../../shared/mapdata.js';

const MAX_PX = 1e6; // pixels du canevas, au plus
const MAX_PX_TV = 0.5e6; // écran de table : tout l'écran, vu de loin (la pluie n'a pas besoin du plein détail)
const MAX_MASQUE = 1.2e6; // pixels du masque (unités de carte), au plus
const INST = new Map(); // clé → instance
let raf = 0;
let qualite = 0; // indice dans QUALITES_VIE, commun à la page
const M = { debut: 0, t0: 0, n: 0, bas: 0, ips: 0 }; // mesure des images par seconde
const h01 = (n) => { let x = (n | 0) ^ 0x9e3779b9; x = Math.imul(x ^ (x >>> 16), 0x85ebca6b); x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };
/** Vacillement d'une flamme (0..1), doux et irrégulier. */
const vacille = (t, p) => 0.5 + 0.5 * (Math.sin(t * 7.3 + p) * 0.45 + Math.sin(t * 12.9 + p * 2.1) * 0.3 + Math.sin(t * 3.1 + p * 0.7) * 0.25);

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => planifier());
  try { document.fonts?.ready?.then(() => { for (const I of INST.values()) I.mq = null; }); } catch (e) { /* pas de polices à attendre */ }
}
const tactile = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
const g0 = /** @type {any} */ (globalThis);
g0.__carteVie = g0.__carteVie || {};
g0.__carteVie.etat = () => etat();

/**
 * Branche le calque animé d'une carte (appelé après chaque rendu : ne refait que ce qui a changé).
 * @param {any} o voir _carte-vie.js brancherVie ; + scene, effets, man
 */
export function brancher(o) {
  let I = INST.get(o.cle);
  if (I && I.hote !== o.hote) { detruire(I); I = null; }
  if (!I) {
    const c = document.createElement('canvas');
    c.className = 'cvie-c';
    o.hote.replaceChildren(c);
    const g = c.getContext('2d');
    if (!g) return;
    I = { cle: o.cle, hote: o.hote, c, g, visible: true, geo: null, mq: null, frames: 0, ms: 0, dernier: 0, eau: null, sprites: null, eclair: 0 };
    try {
      I.io = new IntersectionObserver((es) => { I.visible = es[es.length - 1].isIntersecting; planifier(); });
      I.io.observe(o.hote);
    } catch (e) { I.io = null; }
    INST.set(o.cle, I);
  }
  const change = !I.o || I.scene !== o.scene || I.man?.id !== o.man.id || I.man?.nuitEncre !== o.man.nuitEncre || I.o.relief !== o.relief;
  I.o = o; I.m = o.m; I.scene = o.scene; I.effets = o.effets;
  if (change) {
    I.man = o.man; I.mq = null; I.eau = null; I.geo = null; I.sprites = null;
    I.dehorsP = null;
    if ((o.scene.nature === 'batiment' || o.scene.nature === 'dehors') && o.scene.ciel) {
      const d = casesDehors(o.m, o.scene.nature);
      try { I.dehorsP = new Path2D(cellsContour(o.m, (i) => d[i] === 1) || 'M0 0'); } catch (e) { I.dehorsP = null; }
    }
  }
  planifier();
}
/** Arrête et retire le calque animé d'une carte. */
export function arreter(cle) { const I = INST.get(cle); if (I) detruire(I); planifier(); }
function detruire(I) {
  try { I.io?.disconnect(); } catch (e) { /* déjà fermé */ }
  if (I.murl) URL.revokeObjectURL(I.murl);
  if (I.c.isConnected) I.c.remove();
  INST.delete(I.cle);
}
/** État pour les tests et les mesures : une ligne par carte animée. */
export function etat() {
  return { qualite, ips: Math.round(M.ips), cartes: [...INST.values()].map((I) => ({ cle: I.cle, nature: I.scene?.nature, effets: I.effets, tourne: tourne(I), frames: I.frames, ms: Math.round(I.ms * 100) / 100, px: I.c.width * I.c.height })) };
}

const tourne = (I) => doitTourner({ mode: 'anime', cachee: document.hidden, horsEcran: !I.visible, effets: I.effets || [] });
function planifier() {
  const actif = [...INST.values()].some((I) => I.hote.isConnected && tourne(I));
  if (actif && !raf) { M.debut = 0; raf = requestAnimationFrame(boucle); }
  else if (!actif && raf) { cancelAnimationFrame(raf); raf = 0; }
}

function boucle(now) {
  raf = 0;
  let actifs = 0;
  for (const I of [...INST.values()]) {
    if (!I.hote.isConnected) { detruire(I); continue; }
    if (!tourne(I)) continue;
    actifs++;
    // 60 images par seconde quand il pleut ou neige (ordinateur), 30 sinon et au téléphone
    const vif = I.effets.includes('pluie') || I.effets.includes('neige') || I.effets.includes('eclair');
    if (now - I.dernier < intervalleVie({ vif, tactile })) continue;
    I.dernier = now;
    const t0 = performance.now();
    try { dessiner(I, now / 1000); } catch (e) { /* une carte qui change sous nos pieds : on réessaie au prochain tour */ I.geo = null; }
    const dt = performance.now() - t0;
    I.ms = I.frames ? I.ms * 0.95 + dt * 0.05 : dt;
    I.frames++;
  }
  if (!actifs) return;
  mesurer(now);
  raf = requestAnimationFrame(boucle);
}

/** Images par seconde, par fenêtre d'une seconde (après 1,5 s de mise en route) : qualité réduite, puis arrêt. */
function mesurer(now) {
  if (!M.debut) { M.debut = now; M.t0 = now + 1500; M.n = 0; M.bas = 0; return; }
  if (now < M.t0) return;
  M.n++;
  if (now - M.t0 < 1000) return;
  M.ips = (M.n * 1000) / (now - M.t0);
  M.t0 = now; M.n = 0;
  if (decisionVie(M.ips, qualite) === 'garder') { M.bas = 0; return; }
  if (++M.bas < 2) return;
  M.bas = 0;
  const d = decisionVie(M.ips, qualite);
  if (d === 'baisser') { qualite = Math.min(qualite + 1, QUALITES_VIE.length - 1); for (const I of INST.values()) I.geo = null; return; }
  if (vieReglage() !== 'auto') return; // « Toujours » : on garde la qualité la plus basse
  marquerVieLente();
  const rappels = [...INST.values()].map((I) => I.o?.surLent).filter(Boolean);
  for (const I of [...INST.values()]) detruire(I);
  if (rappels[0]) rappels[0]();
}

// ------------------------------------------------------------ géométrie : du plan de la carte aux pixels du canevas
function geometrie(I) {
  const o = I.o, c = I.c, m = I.m;
  const ref = o.ref?.();
  if (!ref) return null;
  const q = QUALITES_VIE[qualite];
  if (o.tv) {
    const H = I.hote.getBoundingClientRect();
    if (!(H.width > 0 && H.height > 0)) return null;
    taille(I, H.width, H.height, Math.min(1, q.px), 0, 0, MAX_PX_TV);
    const T = ref.getScreenCTM();
    if (!T) return null;
    const sx = c.width / H.width, sy = c.height / H.height;
    return finir(I, [T.a * sx, T.b * sy, T.c * sx, T.d * sy, (T.e - H.left) * sx, (T.f - H.top) * sy], sx);
  }
  const L = o.calque, F = o.cadre;
  if (!L || !F) return null;
  const cle = `${L.style.transform}|${F.clientWidth}x${F.clientHeight}|${L.offsetWidth}x${L.offsetHeight}|${qualite}|${o.relief ? 1 : 0}`;
  // pendant un geste (glisser, pincer, zoom), l'image en cours suit le calque, immobile : rien n'est redessiné ni
  // recadré avant que la vue soit posée (le fil principal reste au geste)
  const now = performance.now();
  if (I.cleVue !== cle) { I.cleVue = cle; I.depuis = now; }
  I.geste = !!I.geo && now - I.depuis < 220;
  if (I.geo && (I.geo.cle === cle || I.geste)) return I.geo;
  const lw = L.offsetWidth, lh = L.offsetHeight;
  if (!(lw > 0 && lh > 0)) return null;
  let g;
  if (o.relief) {
    // vue en relief (3D) : le canevas couvre tout le calque, à plus basse résolution
    taille(I, lw, lh, Math.min(1, q.px), 0, 0);
    const sx = c.width / m.width, sy = c.height / m.height;
    g = finir(I, [sx, 0, 0, sy, 0, 0], c.width / lw);
  } else {
    const RL = L.getBoundingClientRect(), RF = F.getBoundingClientRect();
    const s = RL.width / lw || 1;
    const x0 = Math.max(RL.left, RF.left), y0 = Math.max(RL.top, RF.top), x1 = Math.min(RL.right, RF.right), y1 = Math.min(RL.bottom, RF.bottom);
    if (!(x1 - x0 > 1 && y1 - y0 > 1)) { c.style.display = 'none'; return null; }
    c.style.display = '';
    taille(I, (x1 - x0) / s, (y1 - y0) / s, q.px * s, (x0 - RL.left) / s, (y0 - RL.top) / s);
    const T = ref.getScreenCTM();
    if (!T) return null;
    const sx = c.width / (x1 - x0), sy = c.height / (y1 - y0);
    g = finir(I, [T.a * sx, T.b * sy, T.c * sx, T.d * sy, (T.e - x0) * sx, (T.f - y0) * sy], sx);
  }
  g.cle = cle;
  return g;
}
/** Pose le canevas (unités du calque) et sa résolution (pixels par unité : px), bornée ; ne réalloue que si besoin. */
function taille(I, w, h, px, left, top, max = MAX_PX) {
  const c = I.c;
  let bw = Math.max(1, Math.round(w * px)), bh = Math.max(1, Math.round(h * px));
  const k = Math.sqrt(max / (bw * bh));
  if (k < 1) { bw = Math.max(1, Math.floor(bw * k)); bh = Math.max(1, Math.floor(bh * k)); }
  if (Math.abs(c.width - bw) > bw * 0.06 || Math.abs(c.height - bh) > bh * 0.06) { c.width = bw; c.height = bh; }
  const st = `${left.toFixed(2)}|${top.toFixed(2)}|${w.toFixed(2)}|${h.toFixed(2)}`;
  if (c.dataset.st !== st) { c.dataset.st = st; Object.assign(c.style, { left: `${left.toFixed(2)}px`, top: `${top.toFixed(2)}px`, width: `${w.toFixed(2)}px`, height: `${h.toFixed(2)}px` }); }
}
function finir(I, T, sc) {
  const [a, b, c, d, e, f] = T;
  const det = a * d - b * c;
  if (!det) return null;
  // partie visible de la carte (unités de carte), pour ne dessiner que ce qui se voit
  const inv = (x, y) => [(d * (x - e) - c * (y - f)) / det, (-b * (x - e) + a * (y - f)) / det];
  const W = I.c.width, H = I.c.height;
  const P = [inv(0, 0), inv(W, 0), inv(0, H), inv(W, H)];
  const vis = { x0: Math.min(...P.map((p) => p[0])), y0: Math.min(...P.map((p) => p[1])), x1: Math.max(...P.map((p) => p[0])), y1: Math.max(...P.map((p) => p[1])) };
  return { T, k: Math.sqrt(Math.abs(det)), sc, vis, eauVis: null };
}
const dans = (v, x, y, r) => x + r >= v.x0 && x - r <= v.x1 && y + r >= v.y0 && y - r <= v.y1;

// ------------------------------------------------------------ masque : cases permises, moins les noms
function masque(I) {
  const ref = I.o.ref?.();
  if (!ref) return null;
  if (I.mq && I.mq.ref === ref && (I.frames % 120 || I.mq.n === ref.querySelectorAll('text').length)) return I.mq;
  const m = I.m, W = m.width, H = m.height;
  const ms = Math.min(1, Math.sqrt(MAX_MASQUE / (W * H)), 12 / m.cell);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(W * ms)); c.height = Math.max(1, Math.ceil(H * ms));
  const g = c.getContext('2d');
  g.scale(ms, ms);
  g.fillStyle = '#fff';
  const vus = I.o.vus || null;
  const ok = (i) => casePermise(m, i) && (!vus || vus[i] > 0);
  let tous = true;
  for (let i = 0; i < m.n && tous; i++) if (!ok(i)) tous = false;
  if (tous) g.fillRect(0, 0, W, H);
  else g.fill(new Path2D(cellsContour(m, ok) || 'M0 0'));
  // les noms (et les numéros) ne sont jamais sous la pluie ni la brume : découpés, avec un peu de marge
  const textes = ref.querySelectorAll('text');
  const R = ref.getScreenCTM?.()?.inverse();
  g.globalCompositeOperation = 'destination-out';
  if (R) {
    let n = 0;
    for (const t of textes) {
      if (n++ > 500) break;
      if (t.closest('[data-tok]')) continue; // noms des jetons : trous suivis à chaque image (écran de table)
      let bb;
      try { bb = t.getBBox(); } catch (e) { continue; }
      if (!(bb.width > 0)) continue;
      const S = t.getScreenCTM?.();
      if (!S) continue;
      const Mx = R.multiply(S);
      const p = bb.height * 0.3;
      const pts = [[bb.x - p, bb.y - p], [bb.x + bb.width + p, bb.y - p], [bb.x + bb.width + p, bb.y + bb.height + p], [bb.x - p, bb.y + bb.height + p]]
        .map(([x, y]) => [Mx.a * x + Mx.c * y + Mx.e, Mx.b * x + Mx.d * y + Mx.f]);
      g.beginPath();
      g.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < 4; k++) g.lineTo(pts[k][0], pts[k][1]);
      g.closePath();
      g.fill();
    }
  }
  I.mq = { ref, c, n: textes.length };
  return I.mq;
}

/** Masque à la taille du canevas (r : résolution relative), pour le cadrage en cours (refait s'il change). */
function masqueVue(I, mq, geo, r) {
  const c = I.c;
  const w = Math.max(1, Math.round(c.width * r)), h = Math.max(1, Math.round(c.height * r));
  const k = `${geo.T.map((x) => Math.round(x * 100)).join(',')}|${w}x${h}`;
  if (I.mv && I.mv.k === k && I.mv.mq === mq) return I.mv.c;
  const v = I.mv?.c || document.createElement('canvas');
  if (v.width !== w || v.height !== h) { v.width = w; v.height = h; }
  const g = v.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, h);
  g.setTransform(...geo.T.map((x) => x * r));
  g.drawImage(mq.c, 0, 0, I.m.width, I.m.height);
  I.mv = { k, mq, c: v };
  return v;
}
/** Carte : le masque devient le masque CSS du canevas (image encodée hors du fil principal) ; prêt : on dessine. */
function masqueCss(I, geo) {
  const mq = masque(I);
  if (!mq) { I.mPret = true; return; }
  const vue = masqueVue(I, mq, geo, 0.5);
  if (I.mcss === vue && I.mk === I.mv.k) return;
  I.mcss = vue; I.mk = I.mv.k; I.mPret = false;
  const k = I.mk;
  vue.toBlob((bl) => {
    if (!bl || I.mk !== k || !I.c.isConnected) return;
    const u = URL.createObjectURL(bl);
    if (I.murl) URL.revokeObjectURL(I.murl);
    I.murl = u;
    const st = I.c.style;
    st.webkitMaskImage = st.maskImage = `url(${u})`;
    st.webkitMaskSize = st.maskSize = '100% 100%';
    st.webkitMaskRepeat = st.maskRepeat = 'no-repeat';
    I.mPret = true;
  }, 'image/png');
}

// ------------------------------------------------------------ eau : cases d'eau, rivières relevées sur le dessin
function pointsEau(I) {
  if (I.eau) return I.eau;
  const m = I.m, pts = [];
  for (const i of I.scene.eau) { const [x, y] = cellCenter(m, i); pts.push(x, y, m.cell * 0.42); }
  if (I.scene.nature === 'region' || I.scene.nature === 'monde') {
    const ref = I.o.ref?.();
    const pas = m.cell * 0.6;
    let n = 0;
    for (const p of ref ? ref.querySelectorAll('path.c4-riv') : []) {
      let L = 0;
      try { L = /** @type {any} */ (p).getTotalLength(); } catch (e) { continue; }
      for (let s = pas / 2; s < L && n < 900; s += pas, n++) { const q = /** @type {any} */ (p).getPointAtLength(s); pts.push(q.x, q.y, m.cell * 0.12); }
    }
  }
  I.eau = new Float32Array(pts);
  return I.eau;
}

// ------------------------------------------------------------ lutins (dessinés une fois par encre)
function lutin(taille, dessin) {
  const c = document.createElement('canvas');
  c.width = c.height = taille;
  dessin(c.getContext('2d'), taille);
  return c;
}
function lutins(I) {
  if (I.sprites) return I.sprites;
  const man = I.man, C = man.couleurs;
  const rond = (couleur, a0 = 1) => lutin(64, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, couleur); r.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = a0; g.fillStyle = r; g.fillRect(0, 0, s, s);
  });
  const lueur = lutin(64, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, C.coeur); r.addColorStop(0.3, C.feu); r.addColorStop(1, 'rgba(255,183,90,0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s);
  });
  // brume : un banc doux (voile, lavis), hachuré (taille-douce) ou grainé (craie)
  const brume = lutin(128, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, C.brume); r.addColorStop(0.6, C.brume); r.addColorStop(1, 'rgba(255,255,255,0)');
    if (man.brume === 'hachure' || man.brume === 'craie') {
      g.strokeStyle = C.brume; g.lineWidth = man.brume === 'hachure' ? 1.6 : 2.4; g.lineCap = 'round';
      for (let y = 6; y < s; y += man.brume === 'hachure' ? 7 : 9) {
        g.beginPath();
        if (man.brume === 'craie') { for (let x = 4; x < s; x += 10) { g.moveTo(x + h01(y * 31 + x) * 4, y); g.lineTo(x + 5 + h01(y * 7 + x) * 3, y + 1); } } else { g.moveTo(0, y); g.lineTo(s, y); }
        g.stroke();
      }
      g.globalCompositeOperation = 'destination-in';
    }
    g.fillStyle = r; g.fillRect(0, 0, s, s);
  });
  // fumée : bouffée douce, ou volute au trait (taille-douce, codex)
  const fumee = man.fumee === 'trait' || man.fumee === 'volute'
    ? lutin(64, (g, s) => { g.strokeStyle = C.fumee; g.lineWidth = 3; g.lineCap = 'round'; g.beginPath(); g.arc(s * 0.42, s * 0.55, s * 0.22, Math.PI * 0.9, Math.PI * 2.2); g.arc(s * 0.62, s * 0.38, s * 0.14, Math.PI * 1.1, Math.PI * 2.4); g.stroke(); })
    : rond(C.fumee, man.fumee === 'craie' ? 0.85 : 1);
  I.sprites = { lueur, brume, fumee, tache: rond(C.reflet) };
  return I.sprites;
}

// ------------------------------------------------------------ une image
function dessiner(I, t) {
  const geo = geometrie(I);
  if (!geo) return;
  if (!I.geo || I.geo !== geo) I.geo = geo;
  const g = I.g, c = I.c, m = I.m, s = I.scene, man = I.man, C = man.couleurs, A = man.alpha, S = m.cell;
  if (!I.o.tv) {
    if (I.geste) return;
    masqueCss(I, geo);
    if (!I.mPret) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); return; } // masque en route
  }
  const [a, b, cc, d, e, f] = geo.T;
  const k = geo.k; // pixels du canevas par unité de carte
  const px = 1 / k; // une unité de pixel, en unités de carte
  const part = QUALITES_VIE[qualite].part;
  const sp = lutins(I);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
  g.clearRect(0, 0, c.width, c.height);
  g.setTransform(a, b, cc, d, e, f);
  // rien hors de la feuille (le masque ne couvre que la carte)
  g.save();
  g.beginPath();
  g.rect(0, 0, m.width, m.height);
  g.clip();
  const v = geo.vis;
  const fx = I.effets;
  // eau : reflets qui naissent et s'éteignent (cases d'eau visibles, rivières)
  if (fx.includes('eau')) {
    const P = pointsEau(I);
    if (!geo.eauVis) { const vis = []; for (let i = 0; i < P.length; i += 3) if (dans(v, P[i], P[i + 1], S)) vis.push(i); geo.eauVis = vis; }
    const V = geo.eauVis;
    if (V.length) {
      const n = Math.min(Math.round(56 * part), Math.round(V.length * 0.3) + 4);
      const lmin = 7 * px;
      g.lineCap = 'round';
      const seaux = [[], [], []];
      for (let j = 0; j < n; j++) {
        const vie = 1.6 + 1.3 * h01(j * 17 + 3);
        const u0 = t / vie + h01(j * 29 + 1), cyc = Math.floor(u0), u = u0 - cyc;
        const ip = V[Math.floor(h01(j * 131 + cyc * 977) * V.length)];
        const r = P[ip + 2];
        const x = P[ip] + (h01(j * 7 + cyc * 13) - 0.5) * 2 * r + u * S * 0.12, y = P[ip + 1] + (h01(j * 11 + cyc * 19) - 0.5) * 2 * r;
        const al = Math.sin(Math.PI * u);
        seaux[al > 0.66 ? 2 : al > 0.33 ? 1 : 0].push(x, y, Math.max(lmin, S * 0.28 * (0.7 + 0.6 * h01(j * 5 + cyc))));
      }
      seaux.forEach((B, q) => {
        if (!B.length) return;
        g.globalAlpha = A.reflet * (q + 1) / 3;
        if (man.eau === 'lavis') { for (let i = 0; i < B.length; i += 3) g.drawImage(sp.tache, B[i] - B[i + 2], B[i + 1] - B[i + 2] * 0.35, B[i + 2] * 2, B[i + 2] * 0.7); return; }
        g.strokeStyle = C.reflet;
        g.lineWidth = Math.max(1.3 * px, S * (man.eau === 'craie' ? 0.05 : 0.035));
        g.setLineDash(man.eau === 'craie' ? [B[2] * 0.3, B[2] * 0.2] : []);
        g.beginPath();
        for (let i = 0; i < B.length; i += 3) {
          const x = B[i], y = B[i + 1], l = B[i + 2] / 2;
          g.moveTo(x - l, y); g.lineTo(x + l, y);
          if (man.eau === 'hachure') { g.moveTo(x - l * 0.6, y + l * 0.35); g.lineTo(x + l * 0.7, y + l * 0.35); }
          if (man.eau === 'or') { g.moveTo(x, y - l * 0.6); g.lineTo(x, y + l * 0.6); }
        }
        g.stroke();
      });
      g.setLineDash([]);
    }
  }
  // feux : lueur qui respire et flamme qui vacille (rayons gravés en taille-douce)
  if (fx.includes('feux')) {
    const nuit = 0.75 + 0.25 * s.nuit;
    for (let j = 0; j < s.feux.length; j++) {
      const F = s.feux[j];
      if (!dans(v, F.x, F.y, F.r * 1.6)) continue;
      const n = vacille(t, F.x * 0.37 + F.y * 0.71);
      const R = F.r * (1.2 + 0.1 * n);
      g.globalAlpha = (0.2 + 0.16 * n) * nuit;
      g.drawImage(sp.lueur, F.x - R, F.y - R, R * 2, R * 2);
      const hS = S * (F.k === 'lampe' ? 0.17 : 0.3) * (0.85 + 0.3 * n);
      if (hS * k < 3) continue;
      if (man.feu === 'rayons') {
        g.globalAlpha = 0.5 * nuit;
        g.strokeStyle = '#B85A1A';
        g.lineWidth = Math.max(1.3 * px, S * 0.025);
        g.beginPath();
        for (let q = 0; q < 12; q++) {
          const an = (q / 12) * Math.PI * 2 + 0.25 * Math.sin(t * 1.7 + q);
          const r0 = hS * 1.1, r1 = r0 + hS * (0.6 + 0.6 * vacille(t * 1.3, q * 1.9 + j));
          g.moveTo(F.x + Math.cos(an) * r0, F.y + Math.sin(an) * r0); g.lineTo(F.x + Math.cos(an) * r1, F.y + Math.sin(an) * r1);
        }
        g.stroke();
      }
      // flamme (goutte), cœur clair
      const w = hS * 0.55, ox = Math.sin(t * 5.1 + j) * hS * 0.08;
      g.globalAlpha = 0.85;
      g.fillStyle = C.feu;
      flamme(g, F.x, F.y + hS * 0.35, w, hS, ox);
      g.fillStyle = C.coeur;
      flamme(g, F.x, F.y + hS * 0.3, w * 0.5, hS * 0.55, ox * 0.6);
    }
  }
  // lanternes des rues et lumières des villages
  if (fx.includes('lanternes')) {
    // au plus 28 lumières qui vacillent à l'écran (les autres restent allumées, fixes, dans le SVG)
    let nl = 0;
    for (const [liste, rr] of [[s.lanternes, S * 0.75], [s.villages, S * 0.32]]) {
      for (const L of liste) {
        if (!dans(v, L.x, L.y, rr) || ++nl > 28 * part) continue;
        const n = vacille(t * 0.8, L.h * 40);
        g.globalAlpha = 0.2 + 0.2 * n;
        g.drawImage(sp.lueur, L.x - rr, L.y - rr, rr * 2, rr * 2);
      }
    }
  }
  // fumées des cheminées : bouffées qui montent et partent avec le vent
  if (fx.includes('fumee')) {
    const vent = s.ciel?.vent ?? 0.25;
    const wx = 0.9 * (0.35 + vent), wy = -0.45 * (0.35 + vent);
    let nf = 0;
    for (const Fm of s.fumees) {
      if (!dans(v, Fm.x, Fm.y, S * 2) || ++nf > 16 * part) continue;
      for (let p = 0; p < 2; p++) {
        const ag = ((t / 3.2 + Fm.h * 3 + p / 2) % 1) * 3.2;
        const x = Fm.x + wx * ag * S * 0.42 + Math.sin(ag * 2 + Fm.h * 9) * S * 0.07, y = Fm.y + wy * ag * S * 0.42 - ag * S * 0.1;
        const r = S * (0.16 + 0.2 * ag);
        g.globalAlpha = A.fumee * Math.min(1, ag * 2.5) * (1 - ag / 3.2);
        g.drawImage(sp.fumee, x - r, y - r, r * 2, r * 2);
      }
    }
  }
  // pluie sur les vitres (dedans) : de petites gouttes qui glissent le long des carreaux
  if (fx.includes('vitres')) {
    g.fillStyle = C.vitre;
    for (let j = 0; j < s.fenetres.length && j < 80; j++) {
      const w = s.fenetres[j];
      if (!dans(v, w.x, w.y, S)) continue;
      for (let p = 0; p < 2; p++) {
        const u = (t * 0.45 + w.h * 5 + p * 0.5) % 1;
        const off = (u - 0.5) * w.l * 0.8;
        g.globalAlpha = 0.75 * Math.sin(Math.PI * u);
        const x = w.x - w.ny * off + w.nx * S * 0.06, y = w.y + w.nx * off + w.ny * S * 0.06, r = Math.max(1.2 * px, S * 0.035);
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
    }
  }
  // météo (pixels de l'écran) : seulement dehors (rue et cour d'un plan : découpe au dehors)
  const meteo = fx.includes('pluie') || fx.includes('neige') || fx.includes('brume') || fx.includes('eclair');
  if (meteo) {
    g.save();
    if (I.dehorsP) g.clip(I.dehorsP);
    g.setTransform(1, 0, 0, 1, 0, 0);
    // écran de table : vu de loin, des gouttes et des flocons plus francs (et moins nombreux)
    const W = c.width, H = c.height, sc = geo.sc * (I.o.tv ? 1.6 : 1), F = s.ciel?.force ?? 0.5, vent = s.ciel?.vent ?? 0;
    if (fx.includes('brume')) {
      for (let j = 0; j < 7; j++) {
        const R = (0.34 + 0.22 * h01(j * 3 + 1)) * Math.max(W, H);
        const x = (((h01(j * 3 + 2) * 1.6 + t * (0.004 + 0.006 * vent) * (0.7 + h01(j)))) % 1.6 - 0.3) * W, y = h01(j * 3 + 5) * H;
        g.globalAlpha = A.brume * (0.55 + 0.3 * Math.sin(t * 0.21 + j * 2.3)) * (0.5 + 0.5 * F);
        g.drawImage(sp.brume, x - R, y - R * 0.5, R * 2, R);
      }
    }
    if (fx.includes('pluie')) pluie(g, man, t, W, H, sc, F, vent, part);
    if (fx.includes('neige')) neige(g, man, t, W, H, sc, F, vent, part);
    if (fx.includes('eclair')) {
      // éclair rare et doux (deux pulsations, jamais plus de deux par seconde)
      if (!I.eclair || t > I.eclair + 1) I.eclair = t + (I.eclair ? 7 + 9 * Math.random() : 2 + 3 * Math.random());
      const u = t - I.eclair;
      if (u >= 0 && u < 0.6) {
        const al = Math.max(0, 1 - u / 0.12) * 0.13 + (u > 0.22 ? Math.max(0, 1 - (u - 0.22) / 0.25) * 0.09 : 0);
        if (al > 0) { g.globalAlpha = al; g.fillStyle = man.nuitEncre ? '#DDE6FF' : '#FFFFFF'; g.fillRect(0, 0, W, H); }
      }
    }
    g.restore();
  }
  // masque : rien hors des cases permises (brouillard, cases non vues), rien sur les noms. Carte : masque CSS du
  // canevas (posé une fois par cadrage, appliqué par le compositeur : presque rien sur le fil principal) ; écran de
  // table (la caméra bouge sous le canevas) : composition à chaque image
  g.restore();
  if (I.o.tv) {
    const mq = masque(I);
    if (mq) {
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'destination-in';
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(masqueVue(I, mq, geo, 1), 0, 0);
    }
  }
  // écran de table : les jetons (et leurs noms) passent par-dessus la pluie
  if (I.o.tv && I.o.jetons) {
    g.globalCompositeOperation = 'destination-out';
    g.setTransform(1, 0, 0, 1, 0, 0);
    const H = I.hote.getBoundingClientRect(), sx = c.width / (H.width || 1), sy = c.height / (H.height || 1);
    g.fillStyle = '#000';
    for (const el of I.o.jetons()) {
      const r = el.getBoundingClientRect();
      if (!r.width) continue;
      g.beginPath();
      g.ellipse((r.left + r.width / 2 - H.left) * sx, (r.top + r.height / 2 - H.top) * sy, (r.width / 2 + 4) * sx, (r.height / 2 + 4) * sy, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
}

/** Flamme en goutte (pointe en haut), base en (x, y). */
function flamme(g, x, y, w, h, ox) {
  g.beginPath();
  g.moveTo(x + ox, y - h);
  g.bezierCurveTo(x + w * 0.6, y - h * 0.45, x + w * 0.55, y, x, y);
  g.bezierCurveTo(x - w * 0.55, y, x - w * 0.6, y - h * 0.45, x + ox, y - h);
  g.fill();
}

/** Pluie : traits qui tombent en biais avec le vent (fil, hachures gravées, craie, lavis, plume). */
function pluie(g, man, t, W, H, sc, F, vent, part) {
  const css = (W / sc) * (H / sc);
  const n = Math.min(320, Math.round((css / 1700) * (0.45 + 0.55 * F) * part));
  const L = (man.pluie === 'hachure' ? 26 : man.pluie === 'lavis' ? 30 : 18) * sc * (0.8 + 0.4 * F);
  const vit = (man.pluie === 'lavis' ? 650 : 880) * sc;
  const pente = 0.12 + vent * 0.45;
  const span = H + L * 2;
  g.strokeStyle = man.couleurs.pluie;
  g.globalAlpha = man.alpha.pluie * (0.65 + 0.35 * F);
  g.lineWidth = man.trait.pluie * sc;
  g.lineCap = man.pluie === 'craie' || man.pluie === 'lavis' ? 'round' : 'butt';
  if (man.pluie === 'craie') g.setLineDash([L * 0.32, L * 0.18]);
  g.beginPath();
  const bouts = man.pluie === 'plume' ? [] : null;
  for (let i = 0; i < n; i++) {
    const y = ((t * vit * (0.85 + 0.3 * h01(i * 7 + 3)) + h01(i * 7 + 2) * span) % span) - L;
    const x = h01(i * 7 + 1) * (W + pente * span) - pente * span * 0.5 + pente * y;
    g.moveTo(x, y); g.lineTo(x - pente * L, y - L);
    if (man.pluie === 'hachure' && i % 3 === 0) { g.moveTo(x + 3 * sc, y - L * 0.2); g.lineTo(x + 3 * sc - pente * L * 0.8, y - L); }
    if (bouts) bouts.push(x, y);
  }
  g.stroke();
  g.setLineDash([]);
  if (bouts) { g.fillStyle = man.couleurs.pluie; const r = 1.1 * sc; for (let i = 0; i < bouts.length; i += 2) g.fillRect(bouts[i] - r, bouts[i + 1] - r, r * 2, r * 2); }
}

/** Neige : flocons qui descendent en se balançant (points, croix gravées, craie, taches de lavis, étoiles). */
function neige(g, man, t, W, H, sc, F, vent, part) {
  const css = (W / sc) * (H / sc);
  const n = Math.min(320, Math.round((css / 2600) * (0.45 + 0.55 * F) * part));
  const span = H + 20 * sc;
  g.globalAlpha = man.alpha.neige;
  g.fillStyle = g.strokeStyle = man.couleurs.neige;
  g.lineWidth = Math.max(1, 1.2 * sc);
  g.beginPath();
  for (let i = 0; i < n; i++) {
    const hv = h01(i * 5 + 3);
    const y = ((t * (36 + 34 * hv) * sc + h01(i * 5 + 2) * span) % span) - 10 * sc;
    const x = ((h01(i * 5 + 1) * W + vent * 40 * sc * t * (0.6 + hv)) % (W + 20 * sc)) - 10 * sc + Math.sin(t * 0.9 + hv * 9) * 10 * sc;
    const r = man.trait.neige * sc * (0.7 + 0.6 * h01(i * 5 + 4));
    if (man.neige === 'croix') { g.moveTo(x - r, y - r); g.lineTo(x + r, y + r); g.moveTo(x + r, y - r); g.lineTo(x - r, y + r); }
    else if (man.neige === 'etoile') { g.moveTo(x - r, y); g.lineTo(x + r, y); g.moveTo(x - r * 0.5, y - r * 0.87); g.lineTo(x + r * 0.5, y + r * 0.87); g.moveTo(x + r * 0.5, y - r * 0.87); g.lineTo(x - r * 0.5, y + r * 0.87); }
    else if (man.neige === 'craie') g.rect(x - r, y - r * 0.8, r * 2, r * 1.6);
    else { g.moveTo(x + r, y); g.arc(x, y, r, 0, Math.PI * 2); }
  }
  if (man.neige === 'croix' || man.neige === 'etoile') g.stroke(); else g.fill();
}

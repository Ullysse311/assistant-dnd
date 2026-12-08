/* Dés 3D (3.0, VP4, VP23, VP36) : le lecteur. Chargé à la demande (import() au premier jet, views/_des-fx.js) : jamais
   dans le socle. Un seul canvas plein écran, transparent, qui ne prend aucun clic (pointer-events: none) ; chaque jet en
   cours est une scène dessinée dans son rectangle (tout l'écran pour mon jet, la carte du jet sur l'écran de table).
   - jouer(jet, o) : le jet roule (trajectoire recalculée depuis la graine du serveur, même dé chez tous), se pose sur la
     valeur du serveur, reste un instant puis s'efface ; renvoie { atterri, fini } (promesses) ;
   - rejouer(jet | id, { angles }) : le ralenti du soir (VP36) : le même jet, au ralenti, sous plusieurs angles
     (vue de haut, de côté en tournant, de près en suivant le dé décisif), avec un bouton « Passer » ;
   - etat() : 'ok' | 'absent' (pas de WebGL 2) | 'lent' (appareil trop lent mesuré : repli SVG pour 30 jours).
   Appareil lent : mesure des images par seconde pendant le jet ; sous 50 i/s, résolution réduite ; toujours trop lent,
   repli SVG retenu. Onglet caché : le jet se pose aussitôt. Rien ne bloque la saisie. */
import { creerRendu, perspective, lookAt, mul4, modelMatrix, versEcran } from './rendu.js';
import { trajet } from './plan.js';
import { solide, haut } from './geometrie.js';
import { REC, DT, quatMat } from './physique.js';
// 3.1 (VP38) : traînée choisie dans l'atelier de dés, derrière chaque dé qui roule
import { noterPoints, dessinerTrainees, effacerTrainees } from './trainee.js';

const IDENT = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const FPS = 1 / (DT * REC); // images enregistrées par seconde (60)
const SLOW_KEY = 'gdg.des3d.lent';
const SLOW_DAYS = 30;

let canvas = null, R = null, raf = 0, last = 0, broken = false, lastError = '';
let scenes = [];
let frameTimes = [];
let lowered = false;
let support = null;
// derniers jets posés : graine, valeurs tirées par le serveur et valeurs lues sur la pose finale (tests de bout en bout)
const journal = [];

/** WebGL 2 présent ? (petit canvas d'essai, une fois) */
function hasWebgl2() {
  if (support !== null) return support;
  try { const c = document.createElement('canvas'); support = !!c.getContext('webgl2'); c.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext(); } catch (e) { support = false; }
  return support;
}
/** État de l'appareil pour les dés 3D. */
export function etat() {
  if (broken || typeof document === 'undefined' || !hasWebgl2()) return 'absent';
  try { const at = Number(localStorage.getItem(SLOW_KEY)); if (at && Date.now() - at < SLOW_DAYS * 86400000) return 'lent'; } catch (e) { /* stockage indisponible */ }
  return 'ok';
}
/** Oublie la mesure « appareil lent » (Réglages → Apparence des dés). */
export function oublierLenteur() { try { localStorage.removeItem(SLOW_KEY); } catch (e) { /* */ } }

function fontOf() {
  try { return getComputedStyle(document.body).getPropertyValue('--font-num').trim() || 'Bitter, Georgia, serif'; } catch (e) { return 'Bitter, Georgia, serif'; }
}
function ensure() {
  if (R && canvas?.isConnected && !R.lost()) return R;
  if (R) { try { R.destroy(); } catch (e) { /* */ } R = null; }
  canvas?.remove();
  canvas = document.createElement('canvas');
  canvas.className = 'd3-scene';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:985;display:block';
  document.body.appendChild(canvas);
  try { R = creerRendu(canvas, { font: fontOf() }); } catch (e) { R = null; lastError = String(e?.message || e).slice(0, 400); }
  if (!R) { canvas.remove(); canvas = null; broken = true; return null; }
  R.resize(lowered ? 1 : undefined);
  return R;
}

// ------------------------------------------------------------ caméras
const fullRect = () => ({ x: 0, y: 0, w: window.innerWidth, h: window.innerHeight });
const toRect = (r) => (r ? { x: r.x ?? r.left ?? 0, y: r.y ?? r.top ?? 0, w: r.w ?? r.width ?? 0, h: r.h ?? r.height ?? 0 } : fullRect());
/**
 * Caméra au-dessus du plateau qui suit les dés : chemin calculé une fois par jet depuis les positions enregistrées
 * (boîte englobante lissée), donc le même sur chaque appareil de même format. Taille des dés à l'écran bornée (90 à
 * 150 px de diamètre, 28 % du petit côté) : grands sur un téléphone, mesurés sur un écran large ; au plus, tout le plateau.
 */
function camHaut(rect, sc = null) {
  const aspect = rect.w / Math.max(1, rect.h);
  const fovy = 0.55;
  const full = aspect >= 1 ? 3.7 : 4.15 / aspect; // demi-hauteur visible pour tout le plateau
  let H = full, cx = 0, cz = 0.35;
  if (sc) {
    const ch = cheminCamera(sc);
    const u = Math.max(0, Math.min(ch.n - 1, sc.tau * FPS));
    const a = Math.floor(u), b = Math.min(ch.n - 1, a + 1), t = u - a;
    const at = (arr) => arr[a] + (arr[b] - arr[a]) * t;
    const shortPx = Math.max(1, Math.min(rect.w, rect.h));
    const D = Math.max(90, Math.min(150, shortPx * 0.28));
    const hMin = (ch.r * shortPx / D) / (aspect >= 1 ? 1 : aspect);
    H = Math.max(hMin, Math.min(full, Math.max(at(ch.ez) + 1.1, (at(ch.ex) + 1.1) / aspect)));
    const lx = Math.max(0, 3.6 - H * aspect), lz = Math.max(0, 3.9 - H);
    cx = Math.max(-lx, Math.min(lx, at(ch.cx)));
    cz = Math.max(0.35 - lz, Math.min(0.35 + lz, at(ch.cz)));
  }
  const dist = H / Math.tan(fovy / 2);
  // pendant le roulement ≈ 58° ; à l'arrêt, la caméra se redresse (≈ 72°) : la face du dessus, celle qui compte, se lit de face
  const k = sc ? smooth((sc.tau / Math.max(0.1, sc.tLand) - 0.45) / 0.55) : 0;
  const el = 1.02 + 0.24 * k;
  const target = [cx, 0, cz];
  return { fovy, eye: [cx, Math.sin(el) * dist, cz + Math.cos(el) * dist], target };
}
const smooth = (x) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
/** Chemin de la caméra d'un jet : centre et demi-étendues (x, z) des dés à chaque image, élargis puis lissés (0,3 s). */
function cheminCamera(sc) {
  if (sc.chemin) return sc.chemin;
  const { frames, n } = sc.traj.sim;
  const raw = { cx: new Float32Array(n), cz: new Float32Array(n), ex: new Float32Array(n), ez: new Float32Array(n) };
  for (let k = 0; k < n; k++) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    // un dé en l'air paraît plus loin (plus haut à l'écran) : z vu par la caméra ≈ z − hauteur / tan(58°)
    for (const f of frames) { const x = f[k * 7], z = f[k * 7 + 2] - f[k * 7 + 1] * 0.62; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    raw.cx[k] = (x0 + x1) / 2; raw.cz[k] = (z0 + z1) / 2; raw.ex[k] = (x1 - x0) / 2; raw.ez[k] = (z1 - z0) / 2;
  }
  const W = 18;
  const win = (arr, k, fn, init) => { let v = init, c = 0; for (let j = Math.max(0, k - W); j <= Math.min(n - 1, k + W); j++) { v = fn(v, arr[j]); c++; } return [v, c]; };
  const grow = (arr) => Float32Array.from(arr, (_, k) => win(arr, k, Math.max, -Infinity)[0]);
  const mean = (arr) => Float32Array.from(arr, (_, k) => { const [v, c] = win(arr, k, (a, b) => a + b, 0); return v / c; });
  const r = Math.max(...sc.traj.plan.map((d) => solide(d.type).r));
  sc.chemin = { n, r, cx: mean(raw.cx), cz: mean(raw.cz), ex: mean(grow(raw.ex)), ez: mean(grow(raw.ez)) };
  return sc.chemin;
}
function camera(sc, rect, pos) {
  const aspect = rect.w / Math.max(1, rect.h);
  const pass = sc.passes?.[sc.pass];
  let c = camHaut(rect, sc);
  if (pass === 'cote' || pass === 'pres') {
    const p = pos[sc.hero] || [0, 0, 0];
    const k = Math.min(1, sc.tau / Math.max(0.1, sc.tLand));
    if (pass === 'cote') {
      const az = -0.9 + k * 0.8, el = 0.32, d = 7.5;
      c = { fovy: 0.6, eye: [p[0] + Math.sin(az) * Math.cos(el) * d, Math.sin(el) * d + 0.4, p[2] + Math.cos(az) * Math.cos(el) * d], target: [p[0], p[1] * 0.5 + 0.2, p[2]] };
    } else {
      const d = 3.6 - k * 0.8;
      c = { fovy: 0.62, eye: [p[0] + 0.9, p[1] + d * 0.85, p[2] + d * 0.75], target: [p[0], p[1], p[2]] };
    }
  }
  const proj = perspective(c.fovy, aspect, 0.1, 80);
  return { viewProj: mul4(proj, lookAt(c.eye, c.target)), eye: c.eye };
}

// ------------------------------------------------------------ état d'une scène à l'instant tau
function poseAt(sc, i, tau) {
  const f = sc.traj.sim.frames[i];
  const n = sc.traj.sim.n;
  const u = Math.max(0, Math.min(n - 1, tau * FPS));
  const a = Math.floor(u), b = Math.min(n - 1, a + 1), t = u - a;
  const A = a * 7, B = b * 7;
  const x = [f[A] + (f[B] - f[A]) * t, f[A + 1] + (f[B + 1] - f[A + 1]) * t, f[A + 2] + (f[B + 2] - f[A + 2]) * t];
  const s = f[A + 3] * f[B + 3] + f[A + 4] * f[B + 4] + f[A + 5] * f[B + 5] + f[A + 6] * f[B + 6] < 0 ? -1 : 1;
  let q = [0, 1, 2, 3].map((k) => f[A + 3 + k] + (s * f[B + 3 + k] - f[A + 3 + k]) * t);
  const l = Math.hypot(...q) || 1; q = q.map((v) => v / l);
  return { x, q };
}
function restOf(sc, i) { const r = sc.traj.sim.rest[i]; return (r >= 0 ? r : sc.traj.sim.n - 1) / FPS; }

function build(sc, now) {
  const rect = toRect(sc.rect());
  const poses = sc.traj.plan.map((d, i) => poseAt(sc, i, sc.tau));
  const cam = camera(sc, rect, poses.map((p) => p.x));
  const fade = sc.phase === 'fade' ? Math.max(0, 1 - (now - sc.fadeAt) / sc.fadeMs) : 1;
  const since = sc.landedAt ? (now - sc.landedAt) / 1000 : -1;
  const dice = sc.traj.plan.map((d, i) => {
    const s = solide(d.type);
    const S = s.sym[sc.traj.sym[i]] || IDENT;
    const p = poses[i];
    const rested = sc.tau >= restOf(sc, i);
    let glow = 0, glowColor = null;
    if (since >= 0 && sc.hero === i && (sc.crit || sc.fumble)) {
      glow = Math.max(0, 0.75 * Math.exp(-since * 1.6) * (0.75 + 0.25 * Math.cos(since * 9)));
      glowColor = sc.crit ? [1, 0.82, 0.38] : [0.95, 0.2, 0.12];
    }
    return {
      type: d.type, kind: d.kind, model: modelMatrix(p.x, p.q, S), look: sc.look,
      dim: d.x && rested ? Math.min(0.7, (sc.tau - restOf(sc, i)) * 3 + (since > 0 ? 0.7 : 0)) : 0,
      glow, glowColor, alpha: fade, shadow: 0.3 * fade * Math.max(0.25, Math.min(1, 1 - (p.x[1] - s.rin) / 3)),
    };
  });
  return { rect, viewProj: cam.viewProj, eye: cam.eye, dice, poses };
}

/** Points d'écran des dés posés (pour les effets : éclat, fumée, signature). */
function points(sc, built) {
  return sc.traj.plan.map((d, i) => {
    const p = versEcran(built.viewProj, built.poses[i].x, built.rect);
    const q = versEcran(built.viewProj, [built.poses[i].x[0] + solide(d.type).r, built.poses[i].x[1], built.poses[i].x[2]], built.rect);
    return { x: p.x, y: p.y, r: Math.abs(q.x - p.x) || 20, kind: d.kind, label: d.label, x_: d.x };
  });
}

// ------------------------------------------------------------ boucle
function loop(now) {
  raf = 0;
  if (!R) return;
  const dt = Math.min(0.05, Math.max(0, (now - (last || now)) / 1000));
  last = now;
  if (dt > 0) { frameTimes.push(dt); if (frameTimes.length > 90) frameTimes.shift(); }
  const hidden = document.hidden;
  const out = [];
  for (const sc of scenes) {
    if (sc.phase === 'roll') {
      sc.tau = hidden ? sc.tLand : Math.min(sc.tLand, sc.tau + dt * sc.speed(sc.tau));
      if (sc.tau >= sc.tLand) {
        if (sc.passes && sc.pass < sc.passes.length - 1) { sc.pass++; sc.tau = 0; } else { sc.phase = 'hold'; sc.landedAt = now; sc.holdUntil = now + sc.holdMs; }
      }
    }
    const built = build(sc, now);
    if (sc.phase === 'roll' && sc.look?.trail && sc.look.trail !== 'none' && !(sc.passes && sc.pass > 0)) noterPoints(sc, points(sc, built), now);
    if (sc.landedAt && !sc.announced) { sc.announced = true; noter(sc, built); try { sc.onLand(points(sc, built), built.rect); } catch (e) { /* effet facultatif */ } sc.resolveLand(points(sc, built)); }
    if (sc.phase === 'hold' && now >= sc.holdUntil) { sc.phase = 'fade'; sc.fadeAt = now; }
    if (sc.phase === 'fade' && now - sc.fadeAt >= sc.fadeMs) { sc.phase = 'done'; sc.resolveDone(); continue; }
    out.push(built);
  }
  scenes = scenes.filter((s) => s.phase !== 'done');
  try { R.resize(lowered ? 1 : undefined); R.draw(out); } catch (e) { broken = true; lastError = String(e?.message || e).slice(0, 400); stopAll(); return; }
  try { if (scenes.length) dessinerTrainees(scenes, now); else effacerTrainees(); } catch (e) { /* effet facultatif */ }
  measure();
  if (scenes.length) raf = requestAnimationFrame(loop);
  else if (canvas) canvas.style.display = 'none';
}
/**
 * Mesure des images par seconde (jets ordinaires seulement : les vues rapprochées du ralenti ne comptent pas) : sous 50,
 * résolution réduite ; encore trop lent (< 38) sur deux fenêtres de suite, repli SVG retenu 30 jours.
 */
let strikes = 0;
function measure() {
  if (scenes.some((sc) => sc.passes && sc.pass > 0)) { frameTimes = []; return; }
  if (frameTimes.length < 45) return;
  const s = [...frameTimes].sort((a, b) => a - b);
  const med = s[Math.floor(s.length / 2)];
  if (med > 1 / 50 && !lowered && (R?.dpr || 1) > 1) { lowered = true; frameTimes = []; return; }
  if (med <= 1 / 38) { if (frameTimes.length >= 90) strikes = 0; return; }
  frameTimes = [];
  if (++strikes < 2) return;
  strikes = 0;
  try { localStorage.setItem(SLOW_KEY, String(Date.now())); } catch (e) { /* */ }
  // le jet en cours se pose aussitôt
  for (const sc of scenes) if (sc.phase === 'roll') { sc.passes = null; sc.tau = sc.tLand; }
}
function start() { if (!raf) { last = 0; if (canvas) canvas.style.display = 'block'; raf = requestAnimationFrame(loop); } }
function stopAll() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  for (const sc of scenes) { sc.resolveLand([]); sc.resolveDone(); }
  scenes = [];
  effacerTrainees();
  if (canvas) canvas.style.display = 'none';
}
/** Arrête tout (sortie de l'écran de table, test). */
export function arreter() { stopAll(); }

/** Dé « décisif » d'un plan : le d20 gardé, sinon le premier dé. */
function heroOf(plan) {
  const i = plan.findIndex((d) => d.kind === 'd20' && !d.x);
  return i >= 0 ? i : 0;
}

/**
 * Fait rouler un jet. jet : { seed?, faces | result.faces, id }. o : { look (apparence normalisée), rect (fonction →
 * rectangle en pixels CSS ; plein écran par défaut), crit, fumble, slow (ralenti avant l'arrêt du dé décisif : critique
 * en grand moment), holdMs, onLand(points, rect) }. Renvoie { atterri, fini } ou null (rien à rouler, ou pas de WebGL 2).
 */
export function jouer(jet, o = {}) {
  const traj = trajet(jet);
  if (!traj || etat() !== 'ok' || !ensure()) return null;
  const hero = heroOf(traj.plan);
  const tLand = Math.max(...traj.plan.map((d, i) => (traj.sim.rest[i] >= 0 ? traj.sim.rest[i] : traj.sim.n - 1))) / FPS;
  const heroRest = (traj.sim.rest[hero] >= 0 ? traj.sim.rest[hero] : traj.sim.n - 1) / FPS;
  let resolveLand, resolveDone;
  const atterri = new Promise((r) => { resolveLand = r; });
  const fini = new Promise((r) => { resolveDone = r; });
  const slowFrom = heroRest - 0.5;
  const sc = {
    id: jet.id || null, traj, look: o.look, rect: typeof o.rect === 'function' ? o.rect : () => o.rect || fullRect(), tau: 0, tLand, hero,
    crit: !!o.crit, fumble: !!o.fumble, phase: 'roll', pass: 0, passes: o.passes || null,
    speed: o.speed || (o.slow ? (tau) => (tau < slowFrom ? 1 : tau < heroRest ? 0.28 : 1) : () => 1),
    holdMs: o.holdMs ?? 900, fadeMs: o.fadeMs ?? 320, onLand: o.onLand || (() => {}),
    resolveLand: (v) => { resolveLand(v); resolveLand = () => {}; }, resolveDone: () => { resolveDone(); resolveDone = () => {}; },
  };
  scenes.push(sc);
  start();
  return { atterri, fini, scene: sc };
}

// ------------------------------------------------------------ ralenti du soir (VP36)
let replayBar = null;
/**
 * Rejoue un jet à l'identique, au ralenti, sous plusieurs angles (VP36). jet : objet d'un jet (historique, écran de table,
 * moments de la soirée) ou son identifiant (cherché dans les jets déjà chargés). o : { angles (nombre de vues, 1 à 3, ou
 * liste parmi 'haut', 'cote', 'pres'), look, rect, vitesse (0,4 par défaut), libelle (texte du bouton « Passer »),
 * onLand }. Renvoie { atterri, fini } ou null (jet introuvable, pas de dés 3D sur cet appareil).
 */
export function rejouer(jet, o = {}) {
  const j = typeof jet === 'string' ? trouver(jet, o.chercher) : jet;
  if (!j) return null;
  const all = ['haut', 'cote', 'pres'];
  const passes = Array.isArray(o.angles) ? o.angles.filter((a) => all.includes(a)) : all.slice(0, Math.max(1, Math.min(3, Number(o.angles) || 3)));
  const v = Math.max(0.15, Math.min(1, Number(o.vitesse) || 0.4));
  const res = jouer(j, { look: o.look || j.look, rect: o.rect, crit: !!(j.crit ?? j.result?.crit), fumble: !!(j.fumble ?? j.result?.fumble), passes, speed: () => v, holdMs: o.holdMs ?? 1800, onLand: o.onLand });
  if (!res) return null;
  if (o.libelle !== false && typeof document !== 'undefined') {
    replayBar?.remove();
    document.querySelector('.d3-voile')?.remove();
    const bar = document.createElement('div');
    bar.className = 'd3-ralenti';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', o.titre || '');
    bar.innerHTML = `<span class="d3-ralenti-t"></span><button type="button" class="btn sm" data-d3-passer></button>`;
    bar.querySelector('.d3-ralenti-t').textContent = o.titre || '';
    const btn = bar.querySelector('[data-d3-passer]');
    btn.textContent = o.libelle || 'Passer';
    const skip = () => { res.scene.passes = null; res.scene.tau = res.scene.tLand; res.scene.holdMs = 0; };
    btn.addEventListener('click', skip);
    const key = (e) => { if (e.key === 'Escape') skip(); };
    document.addEventListener('keydown', key);
    // voile sombre sous les dés : la page s'efface le temps du ralenti ; une touche dessus passe
    const voile = document.createElement('div');
    voile.className = 'd3-voile';
    voile.setAttribute('aria-hidden', 'true');
    voile.addEventListener('click', skip);
    document.body.appendChild(voile);
    document.body.appendChild(bar);
    replayBar = bar;
    btn.focus({ preventScroll: true });
    res.fini.then(() => { document.removeEventListener('keydown', key); bar.remove(); voile.remove(); if (replayBar === bar) replayBar = null; });
  }
  return res;
}
/** Un jet déjà chargé, par identifiant : o.chercher(id) (fourni par l'appelant : caches du client) ; sinon rien. */
function trouver(id, chercher) {
  try { return typeof chercher === 'function' ? chercher(id) : null; } catch (e) { return null; }
}

/** Valeur lue en haut de chaque dé sur la pose dessinée (rotation physique × symétrie de guidage). */
function lues(sc, built) {
  return sc.traj.plan.map((d, i) => {
    const s = solide(d.type);
    const R = quatMat(built.poses[i].q), S = s.sym[sc.traj.sym[i]] || IDENT;
    const M = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) M.push(R[r * 3] * S[c] + R[r * 3 + 1] * S[3 + c] + R[r * 3 + 2] * S[6 + c]);
    return s.labels[haut(d.type, M).index];
  });
}
function noter(sc, built) {
  journal.push({ id: sc.id || null, seed: sc.traj.seed, attendu: sc.traj.plan.map((d) => d.label), lu: lues(sc, built), passes: sc.passes ? sc.passes.length : 1, at: Date.now() });
  if (journal.length > 20) journal.shift();
}

/** Pour les tests de bout en bout : l'état du lecteur (scènes en cours, graine et valeurs en haut). */
export function etatLecteur() {
  return scenes.map((sc) => ({ seed: sc.traj.seed, phase: sc.phase, pass: sc.pass, passes: sc.passes, labels: sc.traj.plan.map((d) => d.label), landed: sc.traj.sim.landed, sym: sc.traj.sym, n: sc.traj.sim.n }));
}
/** Pour les tests de bout en bout : les derniers jets posés ({ id, seed, attendu, lu, passes }). */
export const journalLecteur = () => journal.map((j) => ({ ...j }));
if (typeof window !== 'undefined' && /[?&](e2e|mock)=/.test(window.location?.search || '')) window.__des3d = { etat: etatLecteur, journal: journalLecteur, support: () => etat(), erreur: () => lastError };

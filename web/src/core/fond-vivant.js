/* Fond vivant (3.1, lot 6, VP19, chantier monde-atlas) : un fond très discret en WebGL 2 sur l'accueil d'une campagne,
   derrière tout le contenu (canvas fixe, z-index -1, sous les cartes et panneaux opaques). Un seul shader plein écran
   (aucune géométrie, aucune texture) : un mode par famille de thème (lumière qui passe pour Registre, ciel étoilé pour
   Registre de nuit, poussière dorée pour Grimoire, ombres de nuages pour Atlas, braises pour Forge, aurore pour Nuit
   féerique, brume pour l'Antre du MJ, poussière dans un rayon de lumière pour la Taverne), ou la météo du jour (pluie,
   orage, neige, neige fondue, brume) quand le MJ l'a réglée.
   - Chargé à la demande par core/lumiere.js, seulement si le fond peut s'animer (animations complètes, réglage « Fond
     animé », pas d'économie de données, WebGL 2) ; arrêté quand l'onglet est caché, rendu à demi-résolution, une image
     sur deux ;
   - mesure des images par seconde au démarrage : sous 50, la qualité baisse (résolution et couches) ; toujours sous 50,
     l'appareil est noté trop lent (30 jours) et le fond redevient fixe (réglage « Automatique ») ;
   - contraste : l'opacité la plus forte est calculée sur les couleurs réelles du fond et du texte posé dessus (--bg,
     --bg-ink, --bg-muted) : jamais sous AA, jamais plus de 20 % de perte (couleursEffet de core/lumiere.js, alphaSur).
   Réutilise le petit socle WebGL des dés 3D (des3d/gl.js). Réexporte lumiereDuMonde() pour le chantier carte-vivante. */
import { contexteGl, programme, uniformes, liberer } from './des3d/gl.js';
import { lumiereDuMonde, fondReglage, marquerLent, couleursEffet } from './lumiere.js';
import { modeDe, QUALITES, decision } from './fond-vivant-logique.js';

export { lumiereDuMonde };

const VS = `#version 300 es
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

const FS = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uEch; uniform float uT; uniform int uMode; uniform vec3 uC; uniform vec3 uC2;
uniform float uA; uniform float uForce; uniform float uVent; uniform float uQ;
out vec4 o;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float bruit(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { if (float(i) > uQ + 1.5) break; s += a * bruit(p); p = p * 2.03 + 17.0; a *= 0.5; }
  return s;
}
// une particule au plus par cellule (cell px CSS), qui se déplace de vel px/s ; renvoie (intensité, hasard 0..1)
vec2 points(vec2 px, float cell, vec2 vel, float r, float graine, float dens) {
  vec2 p = px - vel * uT;
  vec2 id = floor(p / cell);
  vec2 f = p - id * cell;
  float h = h21(id + graine);
  if (h > dens) return vec2(0.0);
  float m = 2.5 * r;
  vec2 c = vec2(h21(id + graine + 7.1), h21(id + graine + 3.7)) * (cell - 2.0 * m) + m;
  c += vec2(sin(uT * 0.7 + h * 40.0), cos(uT * 0.5 + h * 30.0)) * r;
  return vec2(smoothstep(r, r * 0.25, length(f - c)), h / max(dens, 0.001));
}
// gouttes : traits fins inclinés par le vent (cisaillement : chaque trait suit sa chute)
float gouttes(vec2 px, float cell, float v, float lg, float graine, float dens) {
  float k = uVent * 0.6;
  vec2 q = vec2(px.x - k * v * uT, px.y + v * uT); q.x += k * q.y;
  vec2 id = floor(q / cell); vec2 f = q - id * cell;
  float h = h21(id + graine);
  if (h > dens) return 0.0;
  float x = h21(id + graine + 1.3) * (cell - 4.0) + 2.0;
  float y0 = h21(id + graine + 2.9) * (cell - lg);
  float dans = step(y0, f.y) * step(f.y, y0 + lg);
  return smoothstep(1.1, 0.2, abs(f.x - x)) * dans * (1.0 - (f.y - y0) / lg);
}
void main() {
  vec2 px = gl_FragCoord.xy / uEch;
  vec2 uv = gl_FragCoord.xy / uRes;
  float a = 0.0, m2 = 0.0;
  if (uMode == 0) {            // lumière qui passe : un large rayon très doux
    float x = uv.x + (1.0 - uv.y) * 0.4 - 0.25 * sin(uT * 0.04);
    a = smoothstep(0.32, 0.0, abs(x - 0.45)) * (0.4 + 0.6 * uv.y);
  } else if (uMode == 1) {     // ciel étoilé
    vec2 s = points(px, 54.0, vec2(1.2, 0.0), 1.0, 1.0, 0.5);
    a = s.x * (0.55 + 0.45 * sin(uT * (0.8 + s.y * 1.6) + s.y * 60.0));
    if (uQ > 0.5) { vec2 t = points(px, 120.0, vec2(0.6, 0.0), 1.5, 9.0, 0.4); a = max(a, t.x * (0.7 + 0.3 * sin(uT * 0.6 + t.y * 30.0))); }
    a *= 0.6 + 0.4 * uv.y;
  } else if (uMode == 2) {     // poussière dorée qui monte des pages
    vec2 s = points(px, 72.0, vec2(3.0, 7.0), 1.3, 2.0, 0.35);
    a = s.x * (0.5 + 0.5 * sin(uT * 0.9 + s.y * 20.0));
    if (uQ > 0.5) a = max(a, 0.6 * points(px, 130.0, vec2(-2.0, 4.0), 1.8, 4.0, 0.3).x);
  } else if (uMode == 3) {     // ombres de nuages qui glissent
    a = smoothstep(0.5, 0.78, fbm(px / 420.0 + vec2(uT * 0.012, uT * 0.005)));
  } else if (uMode == 4) {     // braises qui montent, plus vives en bas, et la lueur du foyer
    vec2 s = points(px, 64.0, vec2(5.0 + 8.0 * sin(uT * 0.2), 30.0), 1.4, 3.0, 0.35);
    float vif = 0.5 + 0.5 * sin(uT * 3.0 + s.y * 50.0);
    a = s.x * vif * (1.0 - 0.75 * uv.y);
    m2 = s.x * vif;
    if (uQ > 0.5) { vec2 t = points(px, 110.0, vec2(-4.0, 20.0), 1.0, 5.0, 0.3); a = max(a, t.x * (1.0 - 0.8 * uv.y) * 0.8); }
    a = max(a, 0.18 * smoothstep(0.35, 0.0, uv.y) * (0.7 + 0.3 * bruit(vec2(px.x / 90.0, uT * 0.3))));
  } else if (uMode == 5) {     // aurore : des voiles en haut de l'écran
    float w = 0.78 + 0.05 * sin(uv.x * 5.0 + uT * 0.11) + 0.06 * (fbm(vec2(uv.x * 2.5 + uT * 0.02, uT * 0.015)) - 0.5);
    a = smoothstep(0.16, 0.0, abs(uv.y - w)) * smoothstep(0.45, 0.8, uv.y) * (0.45 + 0.55 * fbm(vec2(uv.x * 9.0, uT * 0.08)));
    m2 = smoothstep(0.2, 0.9, uv.x + 0.2 * sin(uT * 0.05));
  } else if (uMode == 6) {     // brume qui traîne en bas
    a = smoothstep(0.3, 0.85, fbm(px / 300.0 + vec2(uT * 0.018, uT * 0.004))) * mix(1.0, 0.25, uv.y) * (0.6 + 0.4 * uForce);
  } else if (uMode == 7) {     // rayon de lumière en biais et sa poussière
    float x = uv.x - (1.0 - uv.y) * 0.5 + 0.03 * sin(uT * 0.05);
    float rayon = smoothstep(0.14, 0.0, abs(x - 0.18)) * smoothstep(0.0, 0.6, uv.y);
    vec2 s = points(px, 30.0, vec2(2.0, -1.2), 0.9, 6.0, 0.45);
    a = rayon * (0.3 + 0.7 * s.x * (0.5 + 0.5 * sin(uT + s.y * 30.0)));
  } else if (uMode == 8 || uMode == 9 || uMode == 11) {   // pluie, orage, neige fondue
    float v = 520.0 * (0.7 + 0.5 * uForce);
    float d = 0.2 + 0.55 * uForce;
    a = gouttes(px, 34.0, v, 18.0, 1.0, d);
    if (uQ > 0.5) a = max(a, 0.6 * gouttes(px, 23.0, v * 0.8, 12.0, 8.0, d * 0.7));
    if (uMode == 11) a = max(a * 0.7, points(px, 44.0, vec2(uVent * 60.0, -70.0), 1.6, 3.0, 0.3).x);
    if (uMode == 9) { float e = pow(max(0.0, sin(uT * 0.31) * sin(uT * 1.73 + 1.0)), 24.0); a = max(a, 0.35 * e); m2 = e; }
  } else if (uMode == 10) {    // neige
    float v = 40.0 + 30.0 * uForce;
    a = points(px, 46.0, vec2(uVent * 70.0 + 8.0 * sin(uT * 0.4), -v), 1.8, 2.0, 0.25 + 0.5 * uForce).x;
    if (uQ > 0.5) a = max(a, 0.7 * points(px, 30.0, vec2(uVent * 50.0, -v * 0.6), 1.1, 7.0, 0.2 + 0.4 * uForce).x);
  }
  a = clamp(a, 0.0, 1.0) * uA;
  o = vec4(mix(uC, uC2, clamp(m2, 0.0, 1.0)) * a, a);
}`;

let cv = null, gl = null, prog = null, U = null, vao = null;
let raf = 0, t0 = 0, n = 0, ech = QUALITES[0].echelle;
let actuel = null, cle = '', cols = null, qualite = 0, ips = 0, mesuree = false, mesure = null, debut = 0;
let repli = null;

// ------------------------------------------------------------ cycle de vie
function demarrer() {
  const c = document.createElement('canvas');
  c.id = 'fv';
  c.setAttribute('aria-hidden', 'true');
  c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:-1;pointer-events:none;';
  const g = contexteGl(c, { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, powerPreference: 'low-power' });
  if (!g) return false;
  try {
    prog = programme(g, VS, FS);
  } catch (e) { console.error(e); liberer(g); return false; }
  cv = c; gl = g;
  U = uniformes(gl, prog, ['uRes', 'uEch', 'uT', 'uMode', 'uC', 'uC2', 'uA', 'uForce', 'uVent', 'uQ']);
  vao = gl.createVertexArray();
  // contexte perdu par le navigateur (pas par arreter(), qui le libère lui-même après avoir oublié ce canvas)
  cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (cv !== c) return; arreter(); repli?.(); });
  document.body.prepend(cv);
  document.addEventListener('visibilitychange', visibilite);
  t0 = performance.now();
  qualite = 0; ips = 0; mesuree = false; mesure = null; debut = t0; cle = '';
  cv.dataset.q = '0';
  return true;
}
function visibilite() {
  if (document.hidden) { if (raf) cancelAnimationFrame(raf); raf = 0; return; }
  if (cv && !raf) { mesure = null; debut = performance.now(); raf = requestAnimationFrame(image); }
}
function taille() {
  ech = QUALITES[qualite].echelle;
  const w = Math.max(1, Math.round(innerWidth * ech)), h = Math.max(1, Math.round(innerHeight * ech));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
}
function juger() {
  const d = decision(ips, qualite);
  if (cv) cv.dataset.ips = String(ips);
  if (d === 'garder') { mesuree = true; return; }
  if (d === 'baisser') { qualite++; if (cv) cv.dataset.q = String(qualite); debut = performance.now(); return; } // nouvelle mesure
  mesuree = true;
  if (fondReglage() === 'auto') { marquerLent(); arreter(); repli?.(); } // « Activé » : on garde la qualité la plus basse
}
function image(now) {
  raf = requestAnimationFrame(image);
  if (!mesuree) {
    if (now - debut > 500) {
      if (!mesure) mesure = { de: now, n: 0 };
      else {
        mesure.n++;
        const d = now - mesure.de;
        if (d >= 2000) { ips = Math.round((mesure.n * 1000) / d); mesure = null; juger(); if (!cv) return; }
      }
    }
  }
  if ((n++ & 1) === 1) return; // une image sur deux : le fond bouge lentement
  dessiner(now);
}
function dessiner(now) {
  if (!gl || !actuel || !cols || gl.isContextLost()) return;
  taille();
  gl.viewport(0, 0, cv.width, cv.height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(prog);
  gl.bindVertexArray(vao);
  gl.uniform2f(U.uRes, cv.width, cv.height);
  gl.uniform1f(U.uEch, ech);
  gl.uniform1f(U.uT, ((now - t0) / 1000) % 3600);
  gl.uniform1i(U.uMode, actuel.indice);
  gl.uniform3fv(U.uC, cols.c);
  gl.uniform3fv(U.uC2, cols.c2);
  gl.uniform1f(U.uA, cols.a);
  gl.uniform1f(U.uForce, actuel.force);
  gl.uniform1f(U.uVent, actuel.vent);
  gl.uniform1f(U.uQ, QUALITES[qualite].couches - 1);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
}

/**
 * Montre le fond voulu ({ meteo: effet } ou { famille }) ; appelé après chaque rendu (rien à faire s'il n'a pas changé).
 * repli : appelé si le fond ne peut pas (ou plus) s'animer (pas de WebGL, contexte perdu, appareil trop lent).
 * @param {null | { meteo?: any, famille?: string }} v @param {{ repli?: () => void }} [opts]
 */
export function montrer(v, opts = {}) {
  if (opts.repli) repli = opts.repli;
  const m = modeDe(v);
  if (!m || typeof document === 'undefined') { arreter(); return; }
  if (!cv && !demarrer()) { repli?.(); return; }
  const root = document.documentElement;
  const k = `${m.mode}|${m.force}|${m.vent}|${[...root.classList].filter((c) => c.startsWith('theme-')).join(',')}|${root.dataset.famille || ''}|${root.dataset.ambient || ''}|${root.dataset.lumiere || ''}`;
  if (k !== cle) {
    cle = k;
    actuel = m;
    cols = couleursEffet(m.mode);
    root.dataset.fond = m.mode;
    cv.dataset.mode = m.mode;
    cv.dataset.alpha = String(cols.a);
  }
  if (!raf && !document.hidden) raf = requestAnimationFrame(image);
}

/** Arrête et retire le fond (et libère le contexte WebGL). */
export function arreter() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  if (typeof document === 'undefined') return;
  document.removeEventListener('visibilitychange', visibilite);
  const c = cv, g = gl;
  cv = null; gl = null;
  if (g) { if (prog) g.deleteProgram(prog); if (vao) g.deleteVertexArray(vao); liberer(g); }
  prog = null; U = null; vao = null;
  c?.remove();
  actuel = null; cols = null; cle = '';
  delete document.documentElement.dataset.fond;
}

/** État (tests, mesure QA9) : { actif, mode, qualite, ips, alpha }. */
export const etat = () => ({ actif: !!cv, mode: actuel?.mode || null, qualite, ips, alpha: cols?.a ?? 0 });

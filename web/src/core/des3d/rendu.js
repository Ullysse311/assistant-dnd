/* Dés 3D (3.0, VP4) : rendu WebGL 2 écrit à la main (aucune bibliothèque). Un seul programme : corps du dé (matières en
   shaders : uni, marbre, nacre, métal, verre, ciel étoilé), chiffres posés sur les faces (atlas dessiné en Canvas 2D,
   gravés : encre et liseré), arêtes arrondies par la normale, lumière en haut à gauche (charte § 4), ombre portée projetée
   sur le plateau (un passage, tampon de stencil : jamais deux fois sur le même pixel). Le plateau lui-même est
   transparent : les dés roulent sur l'écran. Chargé à la demande (premier jet), jamais dans le socle.
   3.1 (VP38, atelier de dés) : seconde couleur (veines du marbre, reflets de la nacre et du métal, nébuleuse du ciel
   étoilé, dégradé de l'uni), gravure des chiffres (classique, en creux, en contour, en relief) et symbole personnel sur la
   face 20 (cases de l'atlas dessinées depuis shared/des-symboles.js, maillage du d20 propre à chaque symbole). */
import { maillage } from './geometrie.js';
import { texteEtiquette, souligne } from './plan.js';
import { quatMat } from './physique.js';
import { SYMBOLES } from '../../../../shared/des-symboles.js';

const STYLES = { solid: 0, marble: 1, pearl: 2, metal: 3, glass: 4, starry: 5 };
const ENGRAVE = { classic: 0, deep: 1, hollow: 2, raised: 3 };
// lumière : vers le haut et la gauche, un peu vers l'avant (vecteur vers la lumière)
const LIGHT = (() => { const l = [-0.45, 1, 0.35]; const n = Math.hypot(...l); return l.map((x) => x / n); })();

const VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in vec2 aUv; layout(location=3) in vec4 aEdge;
uniform mat4 uModel; uniform mat4 uViewProj; uniform mat4 uShadow; uniform mediump int uPass;
out vec3 vPos; out vec3 vNor; out vec2 vUv; out vec4 vEdge; out vec3 vObj;
void main() {
  vec4 w = uModel * vec4(aPos, 1.0);
  if (uPass == 1) { w = uShadow * w; w /= w.w; w.y = 0.002; }
  vPos = w.xyz; vNor = mat3(uModel) * aNor; vUv = aUv; vEdge = vec4(aEdge.x, mat3(uModel) * aEdge.yzw); vObj = aPos;
  gl_Position = uViewProj * w;
}`;

const FS = `#version 300 es
precision highp float;
in vec3 vPos; in vec3 vNor; in vec2 vUv; in vec4 vEdge; in vec3 vObj;
uniform vec3 uColor; uniform vec3 uFace; uniform vec3 uInk; uniform vec3 uEye; uniform vec3 uLight;
uniform mediump int uStyle; uniform mediump int uPass; uniform mediump int uEngrave; uniform float uHas2; uniform vec3 uColor2; uniform float uAlpha; uniform float uDim; uniform float uGlow; uniform vec3 uGlowColor;
uniform sampler2D uAtlas;
out vec4 o;
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
void main() {
  if (uPass == 1) { o = vec4(0.0, 0.0, 0.0, uAlpha); return; }
  vec3 n = normalize(vNor);
  bool label = vUv.x >= 0.0;
  if (!label) { float bev = smoothstep(0.0, 0.13, vEdge.x); n = normalize(n + (1.0 - bev) * 0.85 * normalize(vEdge.yzw)); }
  vec3 v = normalize(uEye - vPos); vec3 l = normalize(uLight); vec3 h = normalize(l + v);
  float diff = max(dot(n, l), 0.0); float amb = 0.42 + 0.2 * n.y;
  vec3 base = uColor; float spec = 0.45; float shin = 48.0; float alpha = uAlpha;
  if (uStyle == 1) {
    float m = fbm(vObj * 3.1); float vein = smoothstep(0.0, 0.14, abs(sin((vObj.x + vObj.y * 0.6 + m * 2.6) * 6.0)));
    base = mix(mix(mix(uColor, vec3(1.0), 0.45), uColor2, uHas2 * 0.85), uColor * 0.78, vein); spec = 0.35;
  } else if (uStyle == 2) {
    float f = pow(1.0 - max(dot(n, v), 0.0), 2.0);
    vec3 iri = 0.5 + 0.5 * cos(6.2831 * (f * 1.2 + vec3(0.0, 0.33, 0.67)) + vObj.y * 3.0);
    base = mix(uFace, mix(iri, uColor2, uHas2 * 0.5), 0.26 + uHas2 * 0.12) + f * 0.22; spec = 0.6; shin = 64.0;
  } else if (uStyle == 3) {
    vec3 r = reflect(-v, n); float sky = 0.5 + 0.5 * r.y;
    float brush = noise(vec3(vObj.x * 38.0, vObj.y * 2.0, vObj.z * 38.0)) * 0.08;
    base = mix(uColor, uColor2, uHas2 * smoothstep(0.35, 0.75, sky)) * (0.32 + 0.95 * sky) + brush; diff *= 0.5; spec = 1.2; shin = 90.0;
  } else if (uStyle == 4) {
    float f = pow(1.0 - max(dot(n, v), 0.0), 3.0);
    alpha = uAlpha * (0.58 + 0.4 * f); spec = 1.0; shin = 120.0; base = mix(uColor, vec3(1.0), f * 0.5);
  } else if (uStyle == 5) {
    vec3 p = vObj * 13.0; vec3 c = floor(p); float s = hash(c); vec3 f = fract(p) - 0.5;
    float star = s > 0.92 ? smoothstep(0.2, 0.0, length(f)) : 0.0;
    float neb = fbm(vObj * 2.4);
    base = uFace * (0.7 + 0.6 * neb) + mix(mix(uColor, vec3(1.0), 0.3), uColor2, uHas2) * neb * (0.25 + uHas2 * 0.3) + vec3(star); spec = 0.5;
  } else if (uHas2 > 0.5 && uStyle == 0) {
    base = mix(uColor, uColor2, smoothstep(-0.9, 0.9, vObj.x + vObj.y * 0.5));
  }
  spec *= pow(max(dot(n, h), 0.0), shin);
  vec3 col = base * (amb + 0.72 * diff) + vec3(spec);
  if (label) {
    vec4 t = texture(uAtlas, vUv);
    if (t.r + t.g < 0.04) discard;
    vec3 ink = uInk * (0.82 + 0.25 * diff);
    if (uEngrave == 1) { col = mix(col, uColor * 0.1, t.g * 0.95); col = mix(col, ink * 0.92, t.r); }
    else if (uEngrave == 2) { col = mix(col, ink, t.g * 0.95 * (1.0 - t.r)); col = mix(col, col * 0.78, t.r); }
    else if (uEngrave == 3) { col = mix(col, mix(uColor, vec3(1.0), 0.6), t.g * 0.7); col = mix(col, ink, t.r); }
    else { col = mix(col, uColor * 0.3, t.g * 0.75); col = mix(col, ink, t.r); }
    alpha = max(alpha, max(t.r, uEngrave == 2 ? t.g : 0.0));
  }
  col = mix(col, vec3(dot(col, vec3(0.3, 0.59, 0.11))) * 0.62, uDim);
  col += uGlow * uGlowColor;
  o = vec4(col, alpha);
}`;

// ------------------------------------------------------------ matrices (colonnes, Float32Array de 16)
export function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}
export function lookAt(eye, target, up = [0, 1, 0]) {
  let z = [eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]];
  let l = Math.hypot(...z); z = z.map((v) => v / l);
  let x = [up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]];
  l = Math.hypot(...x) || 1; x = x.map((v) => v / l);
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
    -(x[0] * eye[0] + x[1] * eye[1] + x[2] * eye[2]), -(y[0] * eye[0] + y[1] * eye[1] + y[2] * eye[2]), -(z[0] * eye[0] + z[1] * eye[1] + z[2] * eye[2]), 1]);
}
export function mul4(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}
/** Matrice d'un dé : translation x, rotation du quaternion q, puis rotation de symétrie S (3×3 en lignes). */
export function modelMatrix(x, q, S) {
  const R = quatMat(q);
  const M = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) M.push(R[r * 3] * S[c] + R[r * 3 + 1] * S[3 + c] + R[r * 3 + 2] * S[6 + c]);
  return new Float32Array([M[0], M[3], M[6], 0, M[1], M[4], M[7], 0, M[2], M[5], M[8], 0, x[0], x[1], x[2], 1]);
}
const SHADOW = (() => {
  const [lx, ly, lz] = LIGHT;
  // projection sur y = 0 le long de la lumière (colonnes)
  return new Float32Array([ly, 0, 0, 0, -lx, 0, -lz, 0, 0, 0, ly, 0, 0, 0, 0, ly]);
})();
/** Point du monde → pixels CSS dans le rectangle de la scène. */
export function versEcran(viewProj, p, rect) {
  const x = viewProj[0] * p[0] + viewProj[4] * p[1] + viewProj[8] * p[2] + viewProj[12];
  const y = viewProj[1] * p[0] + viewProj[5] * p[1] + viewProj[9] * p[2] + viewProj[13];
  const w = viewProj[3] * p[0] + viewProj[7] * p[1] + viewProj[11] * p[2] + viewProj[15];
  return { x: rect.x + ((x / w + 1) / 2) * rect.w, y: rect.y + ((1 - y / w) / 2) * rect.h };
}

const hexRgb = (h) => { const s = String(h || '#888888'); return [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16) / 255); };
// couleurs : sRGB → linéaire approché pour un éclairage plus juste, puis retour
const lin = (c) => c;

// ------------------------------------------------------------ atlas des chiffres
const ATLAS_TEXTS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20',
  '0', '00', '30', '40', '50', '60', '70', '80', '90', '6_', '9_', ...Object.keys(SYMBOLES).map((k) => `sym:${k}`)];
function makeAtlas(font) {
  const N = 8, C = 128;
  const cv = document.createElement('canvas');
  cv.width = N * C; cv.height = N * C;
  const g = cv.getContext('2d');
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const cells = new Map();
  ATLAS_TEXTS.forEach((t, i) => {
    const cx = (i % N) * C + C / 2, cy = Math.floor(i / N) * C + C / 2;
    if (t.startsWith('sym:')) {
      // symbole de la face 20 : tracé original (boîte 0..100) mis à l'échelle de la case, liseré puis encre
      const path = typeof Path2D !== 'undefined' ? new Path2D(SYMBOLES[t.slice(4)] || '') : null;
      if (path) {
        const k = (C * 0.78) / 100;
        g.save(); g.translate(cx - 50 * k, cy - 50 * k); g.scale(k, k);
        g.lineJoin = 'round'; g.lineWidth = 10 / k; g.strokeStyle = '#00ff00'; g.stroke(path);
        g.fillStyle = '#ff0000'; g.fill(path, 'evenodd');
        g.restore();
      }
      cells.set(t, [(i % N) / N + 0.004, Math.floor(i / N) / N + 0.004, (i % N + 1) / N - 0.004, (Math.floor(i / N) + 1) / N - 0.004]);
      return;
    }
    const text = t.replace('_', '');
    const size = text.length >= 2 ? 70 : 88;
    g.font = `800 ${size}px ${font}`;
    g.lineJoin = 'round';
    g.lineWidth = 10; g.strokeStyle = '#00ff00'; g.strokeText(text, cx, cy + 4);
    g.fillStyle = '#ff0000'; g.fillText(text, cx, cy + 4);
    if (t.endsWith('_')) { g.fillRect(cx - 22, cy + size * 0.42, 44, 8); }
    cells.set(t, [(i % N) / N + 0.004, Math.floor(i / N) / N + 0.004, (i % N + 1) / N - 0.004, (Math.floor(i / N) + 1) / N - 0.004]);
  });
  return { canvas: cv, cell: (t) => cells.get(t) || cells.get('1') };
}

/**
 * Crée le rendu sur un canvas. Renvoie null sans WebGL 2 (repli SVG). API : draw(scenes), resize(), lost(), destroy().
 * Une scène : { rect: { x, y, w, h } (pixels CSS), viewProj, eye, dice: [{ type, kind, model, look, dim, glow, glowColor,
 * alpha, shadow }] }.
 */
export function creerRendu(canvas, { font = 'Bitter, Georgia, serif' } = {}) {
  let gl = null;
  try { gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: false, stencil: true, powerPreference: 'low-power' }); } catch (e) { gl = null; }
  if (!gl) return null;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader'); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'programme');
  const U = {};
  for (const n of ['uModel', 'uViewProj', 'uShadow', 'uPass', 'uColor', 'uFace', 'uInk', 'uEye', 'uLight', 'uStyle', 'uAlpha', 'uDim', 'uGlow', 'uGlowColor', 'uAtlas', 'uEngrave', 'uHas2', 'uColor2']) U[n] = gl.getUniformLocation(prog, n);
  const atlas = makeAtlas(font);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas.canvas);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const meshes = new Map();
  // 3.1 (VP38) : le d20 d'un joueur qui a choisi un symbole a son propre maillage (le 20 remplacé par le symbole)
  const meshOf = (type, kind, symbol) => {
    const sym = type === 20 && kind === 'd20' && symbol && SYMBOLES[symbol] ? symbol : '';
    const key = `${type}:${kind}:${sym}`;
    if (meshes.has(key)) return meshes.get(key);
    const m = maillage(type, { textOf: (l) => (sym && l === 20 ? `sym:${sym}` : texteEtiquette(kind, l)), cellOf: atlas.cell, underline: (t) => souligne(kind, t) });
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, m.data, gl.STATIC_DRAW);
    const stride = 12 * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 24);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, stride, 32);
    gl.bindVertexArray(null);
    const out = { vao, buf, count: m.count };
    meshes.set(key, out);
    return out;
  };
  let dpr = 1;
  function resize(scale = Math.min(2, window.devicePixelRatio || 1)) {
    dpr = scale;
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  }
  function draw(scenes) {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(U.uAtlas, 0);
    gl.uniform3fv(U.uLight, LIGHT);
    gl.uniformMatrix4fv(U.uShadow, false, SHADOW);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    for (const sc of scenes) {
      const r = sc.rect;
      const x = Math.round(r.x * dpr), y = Math.round(canvas.height - (r.y + r.h) * dpr), w = Math.round(r.w * dpr), h = Math.round(r.h * dpr);
      if (w <= 0 || h <= 0) continue;
      gl.viewport(x, y, w, h);
      gl.enable(gl.SCISSOR_TEST); gl.scissor(x, y, w, h);
      gl.clear(gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      gl.uniformMatrix4fv(U.uViewProj, false, sc.viewProj);
      gl.uniform3fv(U.uEye, sc.eye);
      // ombres d'abord (sans écrire la profondeur ; stencil : une seule fois par pixel)
      gl.uniform1i(U.uPass, 1);
      gl.disable(gl.CULL_FACE);
      gl.depthMask(false); gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.EQUAL, 0, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
      for (const d of sc.dice) {
        if (d.shadow <= 0) continue;
        const m = meshOf(d.type, d.kind, d.look?.symbol);
        gl.uniformMatrix4fv(U.uModel, false, d.model);
        gl.uniform1f(U.uAlpha, d.shadow);
        gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.count);
      }
      gl.disable(gl.STENCIL_TEST);
      gl.enable(gl.CULL_FACE);
      gl.depthMask(true);
      gl.uniform1i(U.uPass, 0);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(0, 0);
      // opaques puis verre
      const order = [...sc.dice].sort((a, b) => (a.look.style === 'glass') - (b.look.style === 'glass'));
      for (const d of order) {
        const L = d.look;
        const m = meshOf(d.type, d.kind, L.symbol);
        gl.uniformMatrix4fv(U.uModel, false, d.model);
        gl.uniform3fv(U.uColor, lin(hexRgb(L.color)));
        gl.uniform3fv(U.uColor2, lin(hexRgb(L.color2 || L.color)));
        gl.uniform1f(U.uHas2, L.color2 ? 1 : 0);
        gl.uniform1i(U.uEngrave, ENGRAVE[L.engrave] ?? 0);
        gl.uniform3fv(U.uFace, lin(hexRgb(L.face || L.color)));
        gl.uniform3fv(U.uInk, hexRgb(L.inkHex || '#ffffff'));
        gl.uniform1i(U.uStyle, STYLES[L.style] ?? 0);
        gl.uniform1f(U.uAlpha, d.alpha ?? 1);
        gl.uniform1f(U.uDim, d.dim || 0);
        gl.uniform1f(U.uGlow, d.glow || 0);
        gl.uniform3fv(U.uGlowColor, d.glowColor || [1, 0.85, 0.5]);
        gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.count);
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }
    gl.bindVertexArray(null);
  }
  function destroy() {
    for (const m of meshes.values()) { gl.deleteBuffer(m.buf); gl.deleteVertexArray(m.vao); }
    meshes.clear();
    gl.deleteTexture(tex); gl.deleteProgram(prog);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  return { gl, draw, resize, destroy, get dpr() { return dpr; }, lost: () => gl.isContextLost() };
}

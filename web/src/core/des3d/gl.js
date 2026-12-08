/* Petit socle WebGL 2 partagé (3.1, lot 6) : contexte, programme et uniformes. Sorti du rendu des dés 3D (rendu.js)
   pour servir aussi au fond vivant (core/fond-vivant.js) et à tout autre effet : un seul socle WebGL dans l'appli,
   aucune bibliothèque. */

/**
 * Contexte WebGL 2 d'un canvas, ou null (pas de WebGL 2, ou refusé).
 * @param {HTMLCanvasElement} canvas @param {WebGLContextAttributes} [opts]
 * @returns {WebGL2RenderingContext | null}
 */
export function contexteGl(canvas, opts) {
  try { return /** @type {WebGL2RenderingContext | null} */ (canvas.getContext('webgl2', opts)); } catch (e) { return null; }
}

/**
 * Compile et lie un programme (sommets + fragments). Lève une erreur lisible si un shader ne compile pas.
 * @param {WebGL2RenderingContext} gl @param {string} vs @param {string} fs
 */
export function programme(gl, vs, fs) {
  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
    return s;
  };
  const prog = gl.createProgram();
  const v = sh(gl.VERTEX_SHADER, vs), f = sh(gl.FRAGMENT_SHADER, fs);
  gl.attachShader(prog, v);
  gl.attachShader(prog, f);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'programme');
  gl.deleteShader(v); gl.deleteShader(f); // gardés par le programme
  return prog;
}

/**
 * Emplacements des uniformes nommés.
 * @param {WebGL2RenderingContext} gl @param {WebGLProgram} prog @param {string[]} noms
 * @returns {Record<string, WebGLUniformLocation | null>}
 */
export function uniformes(gl, prog, noms) {
  const U = {};
  for (const n of noms) U[n] = gl.getUniformLocation(prog, n);
  return U;
}

/** Libère le contexte (le navigateur n'en garde qu'un petit nombre). @param {WebGL2RenderingContext | null} gl */
export function liberer(gl) {
  try { gl?.getExtension('WEBGL_lose_context')?.loseContext(); } catch (e) { /* déjà perdu */ }
}

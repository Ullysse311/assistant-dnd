// QR code maison, sans dépendance (2.7, A4) : sert à montrer l'adresse otpauth:// de la double authentification pour
// que l'appli d'authentification du téléphone la lise d'un coup d'œil. Module pur (ni DOM ni Node), utilisé par le
// client et testé par test/shared/qr.test.js. Norme ISO/IEC 18004 : mode octets (UTF-8), correction d'erreur de
// niveau M (environ 15 %), versions 1 à 15 (jusqu'à 412 octets), choix du masque par les quatre pénalités de la norme.

// Niveau M, index = version : octets de correction par bloc, et nombre de blocs (tables de la norme).
const ECC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24];
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10];
export const MAX_VERSION = 15;
const FORMAT_M = 0; // bits du niveau M dans l'information de format (L = 1, M = 0, Q = 3, H = 2)

// ------------------------------------------------------------ corps de Galois GF(256), polynôme 0x11D
const EXP = new Array(512), LOG = new Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

/** Polynôme générateur de degré n (coefficients du plus haut degré au plus bas, unitaire) : Π (x − α^i). */
export function generator(n) {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const a = EXP[i];
    const r = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) { r[j] ^= g[j]; r[j + 1] ^= mul(g[j], a); }
    g = r;
  }
  return g;
}
/** Octets de correction Reed-Solomon (reste de la division de data·x^n par le générateur). */
export function rsEncode(data, n) {
  const g = generator(n);
  const msg = [...data, ...new Array(n).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const c = msg[i];
    if (c) for (let j = 1; j <= n; j++) msg[i + j] ^= mul(g[j], c);
  }
  return msg.slice(data.length);
}

// ------------------------------------------------------------ tailles
/** Modules de données d'une version (tout sauf motifs de repère, de synchronisation, d'alignement, format et version). */
export function rawModules(v) {
  let r = (16 * v + 128) * v + 64;
  if (v >= 2) {
    const n = Math.floor(v / 7) + 2;
    r -= (25 * n - 10) * n - 55;
    if (v >= 7) r -= 36;
  }
  return r;
}
export const totalCodewords = (v) => Math.floor(rawModules(v) / 8);
export const dataCodewords = (v) => totalCodewords(v) - ECC_PER_BLOCK[v] * BLOCKS[v];
/** Centres des motifs d'alignement sur chaque axe. */
export function alignmentPositions(v) {
  if (v === 1) return [];
  const n = Math.floor(v / 7) + 2;
  const step = Math.floor((v * 8 + n * 3 + 5) / (n * 4 - 4)) * 2;
  const out = [6];
  for (let pos = v * 4 + 17 - 7; out.length < n; pos -= step) out.splice(1, 0, pos);
  return out;
}
/** Information de format (15 bits, BCH(15,5) masqué par 0x5412) pour le niveau M et un masque. */
export function formatBits(mask, ecl = FORMAT_M) {
  const data = (ecl << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}
/** Information de version (18 bits, BCH(18,6)), versions 7 et plus. */
export function versionBits(v) {
  let rem = v;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (v << 12) | rem;
}
const bit = (x, i) => ((x >>> i) & 1) !== 0;

function utf8(text) {
  const TE = globalThis.TextEncoder;
  if (TE) return Array.from(new TE().encode(String(text)));
  return Array.from(unescape(encodeURIComponent(String(text))), (c) => c.charCodeAt(0));
}

/** Suite d'octets de données (mode octets, compteur, terminateur, remplissage 0xEC 0x11) pour une version. */
export function encodeData(bytes, v) {
  const cap = dataCodewords(v) * 8;
  const bits = [];
  const put = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(0b0100, 4);
  put(bytes.length, v <= 9 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  if (bits.length > cap) throw new Error('qr_too_long');
  put(0, Math.min(4, cap - bits.length));
  while (bits.length % 8) bits.push(0);
  const out = [];
  for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  for (let pad = 0xec; out.length < cap / 8; pad ^= 0xec ^ 0x11) out.push(pad);
  return out;
}
/** Découpe en blocs, correction de chaque bloc, entrelacement : la suite finale d'octets à placer. */
export function interleave(data, v) {
  const nb = BLOCKS[v], ecl = ECC_PER_BLOCK[v], raw = totalCodewords(v);
  const short = nb - (raw % nb), shortLen = Math.floor(raw / nb);
  const blocks = [];
  for (let i = 0, k = 0; i < nb; i++) {
    const len = shortLen - ecl + (i < short ? 0 : 1);
    const d = data.slice(k, k + len); k += len;
    blocks.push({ d, e: rsEncode(d, ecl) });
  }
  const out = [];
  for (let i = 0; i <= shortLen - ecl; i++) for (const b of blocks) if (i < b.d.length) out.push(b.d[i]);
  for (let i = 0; i < ecl; i++) for (const b of blocks) out.push(b.e[i]);
  return out;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** Pénalité d'une matrice (règles N1 à N4 de la norme : suites, carrés, faux repères, équilibre clair/foncé). */
export function penalty(m) {
  const n = m.length;
  let p = 0, dark = 0;
  const lines = [];
  for (let y = 0; y < n; y++) { lines.push(m[y]); lines.push(m.map((row) => row[y])); }
  const pat1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0], pat2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= n; i++) {
      if (i < n && line[i] === line[i - 1]) run++;
      else { if (run >= 5) p += 3 + (run - 5); run = 1; }
    }
    for (let i = 0; i + 11 <= n; i++) {
      let a = true, b = true;
      for (let k = 0; k < 11; k++) { const v = line[i + k] ? 1 : 0; if (v !== pat1[k]) a = false; if (v !== pat2[k]) b = false; }
      if (a) p += 40;
      if (b) p += 40;
    }
  }
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (m[y][x]) dark++;
      if (x < n - 1 && y < n - 1 && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) p += 3;
    }
  }
  p += 10 * Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5);
  return p;
}

/**
 * Matrice d'un texte : tableau de lignes de booléens (vrai = module foncé), sans la marge. o.mask : masque imposé
 * (0 à 7, tests), sinon le moins pénalisé. Lève « qr_too_long » au-delà de la version 15.
 */
export function qrMatrix(text, o = {}) {
  const bytes = utf8(text);
  let v = 1;
  while (v <= MAX_VERSION && 4 + (v <= 9 ? 8 : 16) + bytes.length * 8 > dataCodewords(v) * 8) v++;
  if (v > MAX_VERSION) throw new Error('qr_too_long');
  const size = v * 4 + 17;
  const m = Array.from({ length: size }, () => new Array(size).fill(false));
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, dark) => { m[y][x] = dark; fn[y][x] = true; };
  // synchronisation, repères (avec leur séparateur), alignement
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
      if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4);
    }
  }
  const al = alignmentPositions(v), last = al.length - 1;
  for (let i = 0; i < al.length; i++) for (let j = 0; j < al.length; j++) {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(al[i] + dx, al[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  const drawFormat = (mask) => {
    const b = formatBits(mask);
    for (let i = 0; i <= 5; i++) set(8, i, bit(b, i));
    set(8, 7, bit(b, 6)); set(8, 8, bit(b, 7)); set(7, 8, bit(b, 8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(b, i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(b, i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(b, i));
    set(8, size - 8, true); // module foncé fixe
  };
  drawFormat(0);
  if (v >= 7) {
    const b = versionBits(v);
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3), c = Math.floor(i / 3);
      set(a, c, bit(b, i)); set(c, a, bit(b, i));
    }
  }
  // placement en zigzag des octets (colonnes deux par deux, de droite à gauche, en sautant la colonne 6)
  const cw = interleave(encodeData(bytes, v), v);
  let k = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - vert : vert;
        if (!fn[y][x] && k < cw.length * 8) { m[y][x] = bit(cw[k >>> 3], 7 - (k & 7)); k++; }
      }
    }
  }
  const apply = (mask) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && MASKS[mask](x, y)) m[y][x] = !m[y][x];
  };
  let best = o.mask;
  if (best == null) {
    let low = Infinity;
    for (let mask = 0; mask < 8; mask++) {
      apply(mask); drawFormat(mask);
      const s = penalty(m);
      if (s < low) { low = s; best = mask; }
      apply(mask); // XOR : le même masque défait
    }
  }
  apply(best); drawFormat(best);
  return m;
}

/** Dessin SVG d'un QR code (modules foncés sur fond clair, marge de 4 modules exigée par la norme). */
export function qrSvg(text, { border = 4, label = '' } = {}) {
  const m = qrMatrix(text);
  const n = m.length + border * 2;
  let d = '';
  for (let y = 0; y < m.length; y++) {
    for (let x = 0; x < m.length;) {
      if (!m[y][x]) { x++; continue; }
      let w = 1;
      while (x + w < m.length && m[y][x + w]) w++;
      d += `M${x + border} ${y + border}h${w}v1h-${w}z`;
      x += w;
    }
  }
  const aria = label ? ` role="img" aria-label="${String(label).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)}"` : ' aria-hidden="true"';
  // couleurs fixes (exception justifiée) : un lecteur de QR code veut du foncé sur clair, quel que soit le thème
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"${aria}><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

// 2.7 (A4) : QR code maison (shared/qr.js) de l'adresse otpauth:// de la double authentification. Vecteurs connus de la
// norme (Reed-Solomon, information de format et de version, capacités, motifs d'alignement), puis relecture complète des
// matrices par un petit décodeur écrit ici (format lu aux deux endroits, démasquage, zigzag, désentrelacement,
// syndromes Reed-Solomon nuls, mode octets) : ce que lit une appli d'authentification.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rsEncode, formatBits, versionBits, dataCodewords, totalCodewords, alignmentPositions, qrMatrix, qrSvg, penalty, MAX_VERSION } from '../../shared/qr.js';

test('Reed-Solomon : exemple « HELLO WORLD » 1-M de la norme (10 octets de correction)', () => {
  const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  assert.deepEqual(rsEncode(data, 10), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
});

test('information de format (niveaux M et L) et de version : tables de la norme', () => {
  const M = ['101010000010010', '101000100100101', '101111001111100', '101101101001011', '100010111111001', '100000011001110', '100111110010111', '100101010100000'];
  M.forEach((s, mask) => assert.equal(formatBits(mask).toString(2).padStart(15, '0'), s, `M, masque ${mask}`));
  assert.equal(formatBits(0, 1).toString(2).padStart(15, '0'), '111011111000100', 'L, masque 0');
  assert.equal(versionBits(7).toString(2).padStart(18, '0'), '000111110010010100');
  assert.equal(versionBits(10).toString(2).padStart(18, '0'), '001010010011010011');
});

test('capacités du niveau M et motifs d’alignement : tables de la norme', () => {
  const total = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346, 404, 466, 532, 581, 655];
  const data = [0, 16, 28, 44, 64, 86, 108, 124, 154, 182, 216, 254, 290, 334, 365, 415];
  for (let v = 1; v <= MAX_VERSION; v++) { assert.equal(totalCodewords(v), total[v], `v${v}`); assert.equal(dataCodewords(v), data[v], `v${v}`); }
  assert.deepEqual(alignmentPositions(1), []);
  assert.deepEqual(alignmentPositions(2), [6, 18]);
  assert.deepEqual(alignmentPositions(7), [6, 22, 38]);
  assert.deepEqual(alignmentPositions(10), [6, 28, 50]);
  assert.deepEqual(alignmentPositions(14), [6, 26, 46, 66]);
  assert.deepEqual(alignmentPositions(15), [6, 26, 48, 70]);
});

// ------------------------------------------------------------ décodeur de contrôle
const EXP = new Array(512), LOG = new Array(256);
{ let x = 1; for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; }
const gmul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
/** Syndromes d'un bloc (données + correction) : tous nuls si le bloc est intact. */
const syndromes = (block, n) => Array.from({ length: n }, (_, i) => block.reduce((acc, c) => gmul(acc, EXP[i]) ^ c, 0));
const ECC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24];
const NB = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10];
const MASKS = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0];

function decode(m) {
  const size = m.length, v = (size - 17) / 4;
  assert.ok(Number.isInteger(v) && v >= 1, 'taille 4v+17');
  // repères : 7×7 aux trois coins (bord foncé, anneau clair, cœur 3×3 foncé)
  for (const [ox, oy] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
    for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
      const d = Math.max(Math.abs(x - 3), Math.abs(y - 3));
      assert.equal(m[oy + y][ox + x], d !== 2, `repère (${ox},${oy})`);
    }
  }
  for (let i = 8; i < size - 8; i++) { assert.equal(m[6][i], i % 2 === 0, 'synchronisation'); assert.equal(m[i][6], i % 2 === 0, 'synchronisation'); }
  assert.equal(m[size - 8][8], true, 'module foncé fixe');
  // format : première copie autour du repère haut gauche, seconde partagée entre les deux autres repères
  const b1 = [], b2 = [];
  for (let i = 0; i <= 5; i++) b1[i] = m[i][8];
  b1[6] = m[7][8]; b1[7] = m[8][8]; b1[8] = m[8][7];
  for (let i = 9; i < 15; i++) b1[i] = m[8][14 - i];
  for (let i = 0; i < 8; i++) b2[i] = m[8][size - 1 - i];
  for (let i = 8; i < 15; i++) b2[i] = m[size - 15 + i][8];
  const word = (bits) => bits.reduce((acc, b, i) => acc | ((b ? 1 : 0) << i), 0);
  assert.equal(word(b1), word(b2), 'deux copies du format identiques');
  const fmt = word(b1);
  const mask = [...Array(8).keys()].find((k) => formatBits(k) === fmt);
  assert.ok(mask !== undefined, 'format valide, niveau M');
  if (v >= 7) {
    let vb = 0, vb2 = 0;
    for (let i = 0; i < 18; i++) { const a = size - 11 + (i % 3), c = Math.floor(i / 3); vb |= (m[c][a] ? 1 : 0) << i; vb2 |= (m[a][c] ? 1 : 0) << i; }
    assert.equal(vb, versionBits(v)); assert.equal(vb2, versionBits(v));
  }
  // modules réservés (recalculés indépendamment)
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const res = (x0, y0, w, h) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (x >= 0 && y >= 0 && x < size && y < size) fn[y][x] = true; };
  res(0, 0, 9, 9); res(size - 8, 0, 8, 9); res(0, size - 8, 9, 8); res(6, 0, 1, size); res(0, 6, size, 1);
  const al = alignmentPositions(v);
  const near = (c) => c === 6 || c === size - 7;
  for (const cx of al) for (const cy of al) { if (near(cx) && near(cy) && !(cx === size - 7 && cy === size - 7)) continue; res(cx - 2, cy - 2, 5, 5); }
  if (v >= 7) { res(size - 11, 0, 3, 6); res(0, size - 11, 6, 3); }
  // lecture en zigzag, démasquée
  const bits = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const up = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert++) {
      const y = up ? size - 1 - vert : vert;
      for (const x of [right, right - 1]) if (!fn[y][x]) bits.push(m[y][x] !== MASKS[mask](x, y));
    }
  }
  const total = totalCodewords(v);
  const cw = [];
  for (let i = 0; i < total; i++) cw.push(bits.slice(i * 8, i * 8 + 8).reduce((a, b) => (a << 1) | (b ? 1 : 0), 0));
  // désentrelacement
  const nb = NB[v], ecl = ECC[v], short = nb - (total % nb), shortLen = Math.floor(total / nb);
  const blocks = Array.from({ length: nb }, (_, i) => ({ d: [], e: [], len: shortLen - ecl + (i < short ? 0 : 1) }));
  let k = 0;
  for (let i = 0; i <= shortLen - ecl; i++) for (const b of blocks) if (i < b.len) b.d.push(cw[k++]);
  for (let i = 0; i < ecl; i++) for (const b of blocks) b.e.push(cw[k++]);
  for (const b of blocks) assert.ok(syndromes([...b.d, ...b.e], ecl).every((s) => s === 0), 'bloc intact (syndromes nuls)');
  const data = blocks.flatMap((b) => b.d);
  const dbits = data.flatMap((byte) => [...Array(8).keys()].map((i) => (byte >> (7 - i)) & 1));
  const read = (n) => { let x = 0; for (let i = 0; i < n; i++) x = (x << 1) | dbits.shift(); return x; };
  assert.equal(read(4), 0b0100, 'mode octets');
  const len = read(v <= 9 ? 8 : 16);
  const out = Buffer.from(Array.from({ length: len }, () => read(8)));
  return { text: out.toString('utf8'), version: v, mask };
}

test('relecture : le texte se retrouve, à toutes les tailles et pour chaque masque', () => {
  const uri = 'otpauth://totp/Grimoire%20de%20la%20Guilde:julien?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Grimoire%20de%20la%20Guilde&algorithm=SHA1&digits=6&period=30';
  const samples = ['A', 'HELLO WORLD', 'Grimoire — clé ✓ éàü', uri, 'x'.repeat(200), 'y'.repeat(412)];
  const versions = new Set();
  for (const s of samples) {
    const r = decode(qrMatrix(s));
    assert.equal(r.text, s);
    versions.add(r.version);
  }
  assert.ok(versions.has(1) && versions.has(15) && [...versions].some((v) => v >= 7 && v < 15), [...versions].join(','));
  for (let mask = 0; mask < 8; mask++) assert.equal(decode(qrMatrix(uri, { mask })).mask, mask);
  // le masque choisi est le moins pénalisé
  const auto = decode(qrMatrix(uri)).mask;
  const scores = [...Array(8).keys()].map((mask) => penalty(qrMatrix(uri, { mask })));
  assert.equal(scores[auto], Math.min(...scores));
  assert.throws(() => qrMatrix('z'.repeat(413)), /qr_too_long/);
});

test('SVG : marge de 4 modules, foncé sur clair, nom accessible échappé', () => {
  const svg = qrSvg('HELLO', { label: 'QR « <code> »' });
  assert.match(svg, /^<svg [^>]*viewBox="0 0 29 29"/, 'version 1 : 21 + 2 × 4');
  assert.match(svg, /fill="#fff"/); assert.match(svg, /fill="#000"/);
  assert.match(svg, /role="img" aria-label="QR « &#60;code&#62; »"/);
  assert.match(qrSvg('HELLO'), /aria-hidden="true"/);
});

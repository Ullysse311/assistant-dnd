/* Texte du SRD 5.2.1 (PDF officiel anglais) pour corriger et contrôler les données de web/data.
   - loadSrd(pdf) : texte « brut » de pdftotext (ordre de lecture d'InDesign, fiable pour ce PDF), découpé en pages
     sans pied de page ; lignes { t, p } (texte, page imprimée).
   - joinLines(lines) : recolle les lignes d'un paragraphe (césures « suc-\nceed » → « succeed », traits d'union gardés
     quand le mot coupé existe avec un tiret ailleurs dans le SRD).
   - srdPdfPath() : chemin du PDF (variable SRD_PDF, sinon emplacements connus), ou null.
   Dépendance : pdftotext (poppler-utils). Aucune donnée n'est téléchargée. */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** Chemin du PDF du SRD 5.2.1 anglais : $SRD_PDF, ./srd/srd.pdf du dépôt, ou ../references/SRD_CC_v5.2.1.pdf à côté du dépôt. null s'il manque. */
export function srdPdfPath() {
  const c = [process.env.SRD_PDF, path.join(HERE, '../../srd/srd.pdf'), path.join(HERE, '../../../references/SRD_CC_v5.2.1.pdf')].filter(Boolean);
  return c.find((p) => existsSync(p)) || null;
}
/** Vrai si pdftotext est disponible. */
export function hasPdftotext() {
  try { execFileSync('pdftotext', ['-v'], { stdio: 'ignore' }); return true; } catch { return false; }
}

const FOOT = /^(\d+ )?System Reference Document 5\.2\.1( \d+)?$/;
let cache = null;
/** Lignes du SRD : [{ t, p }] (t : texte nettoyé ; p : numéro de page imprimé). */
export function loadSrd(pdf = srdPdfPath()) {
  if (cache && cache.pdf === pdf) return cache;
  const raw = execFileSync('pdftotext', ['-raw', '-enc', 'UTF-8', pdf, '-'], { maxBuffer: 128 * 1024 * 1024 }).toString('utf8');
  const lines = [];
  raw.split('\f').forEach((page, i) => {
    const ls = page.split('\n');
    // pied de page : « System Reference Document 5.2.1 » puis le numéro, ou « 301 System Reference Document 5.2.1 »
    let k = 0;
    while (k < 3 && k < ls.length && (FOOT.test(ls[k].trim()) || (k > 0 && /^\d{1,3}$/.test(ls[k].trim()) && FOOT.test(ls[k - 1].trim())))) k++;
    for (const l of ls.slice(k)) {
      const t = clean(l);
      if (!t || FOOT.test(t)) continue;
      lines.push({ t, p: i + 1 });
    }
  });
  // vocabulaire du SRD : mots simples et mots composés avec tiret (pour recoller les césures) ; les fragments autour
  // d'une coupure de fin de ligne (« Cos- » / « tumes ») sont ignorés
  const vocab = new Set(), hyph = new Set();
  lines.forEach(({ t }, i) => {
    let toks = t.split(/[^A-Za-z’'-]+/).filter(Boolean);
    if (/[A-Za-z]-$/.test(t)) toks = toks.slice(0, -1);
    if (i > 0 && /[A-Za-z]-$/.test(lines[i - 1].t)) toks = toks.slice(1);
    for (const tok of toks) {
      for (const w of tok.split('-')) if (w) vocab.add(w.toLowerCase());
      const parts = tok.toLowerCase().split('-').filter(Boolean);
      for (let k = 1; k < parts.length; k++) hyph.add(`${parts[k - 1]}-${parts[k]}`);
    }
  });
  cache = { pdf, lines, vocab, hyph, text: lines.map((l) => l.t) };
  return cache;
}
/** Nettoyage d'une ligne : tabulations, espaces insécables, césure douce (U+00AD), espaces multiples. */
export function clean(s) {
  return String(s).replace(/holds up to 11\/2 pints/, 'holds up to 1½ pints') // fraction mal extraite (Glass Bottle)
    .replace(/\u00ad(?=\S)/g, '') // césure douce au milieu d'une ligne (« Short\u00adsword »)
    .replace(/[\t\u00a0\u2009\u200b]+/g, ' ').replace(/ {2,}/g, ' ').trim();
}

/**
 * Recolle des lignes en un paragraphe. Une ligne qui finit par une césure douce est collée telle quelle ; une ligne qui
 * finit par « lettre- » et dont la suivante commence par une minuscule est recollée sans tiret si le mot entier existe
 * sans tiret dans le SRD (ou si la forme avec tiret n'y existe pas).
 */
export function joinLines(ls, vocab = cache?.vocab || new Set(), hyphVocab = cache?.hyph || new Set()) {
  let out = '';
  for (const raw of ls) {
    const l = String(raw).trim();
    if (!l) continue;
    if (!out) { out = l; continue; }
    if (out.endsWith('\u00ad')) { out = out.slice(0, -1) + l; continue; }
    const m = /([A-Za-z’']+)-$/.exec(out);
    if (m && /^[a-z]/.test(l)) {
      const right = /^[a-z’']+/.exec(l)[0];
      const left = m[1].toLowerCase(), whole = left + right.toLowerCase(), hyph = `${left}-${right.toLowerCase()}`;
      // « suc-\nceed » → « succeed » ; « two-\nhanded », « 10-foot-\nsquare » gardent le tiret
      const keep = !vocab.has(whole) && (hyphVocab.has(hyph) || (left.length >= 3 && right.length >= 3 && vocab.has(left) && vocab.has(right.toLowerCase())));
      out = keep ? out + l : out.slice(0, -1) + l;
      continue;
    }
    if (/-$/.test(out) && /^[a-z0-9]/i.test(l) && /\d-$/.test(out)) { out += l; continue; } // « 20-\nfoot »
    if (/[A-Za-z]-$/.test(out) && /^[A-Z]/.test(l)) { out += l; continue; } // « Shape-\nShift »
    out += ' ' + l;
  }
  return out.replace(/\u00ad/g, '').replace(/ {2,}/g, ' ').trim();
}
/** Forme normalisée pour comparer des noms : apostrophes droites, tirets simples, minuscules, sans ponctuation finale. */
export const keyOf = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’‘]/g, "'").replace(/[–—−]/g, '-')
  .toLowerCase().replace(/[^a-z0-9'+/ -]/g, ' ').replace(/\s+/g, ' ').trim();
/** Index de la première ligne égale à `t` (après `from`), ou -1. */
export const findLine = (lines, t, from = 0) => { for (let i = from; i < lines.length; i++) if (lines[i].t === t) return i; return -1; };

let layout = null;
/**
 * Mise en page (pdftotext -bbox-layout) : pour chaque page, les lignes { x, y, t } et le bord gauche de chaque colonne.
 * Sert à reconnaître un début de paragraphe (première ligne en retrait) et les lignes de tableau (cellules hors marge).
 */
export function loadLayout(pdf = srdPdfPath(), first = 1, last = 364) {
  if (layout && layout.pdf === pdf && layout.first === first && layout.last === last) return layout;
  const html = execFileSync('pdftotext', ['-f', String(first), '-l', String(last), '-bbox-layout', '-enc', 'UTF-8', pdf, '-'], { maxBuffer: 256 * 1024 * 1024 }).toString('utf8');
  const pages = [];
  for (const pm of html.split('<page ').slice(1)) {
    const lines = [];
    for (const m of pm.matchAll(/<line xMin="([\d.]+)" yMin="([\d.]+)"[^>]*>([\s\S]*?)<\/line>/g)) {
      const words = [...m[3].matchAll(/>([^<]*)<\/word>/g)].map((w) => w[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'"));
      lines.push({ x: Number(m[1]), y: Number(m[2]), t: clean(words.join(' ')) });
    }
    const left = Math.min(...lines.filter((l) => l.x < 290 && l.x > 40).map((l) => l.x));
    const right = Math.min(...lines.filter((l) => l.x >= 297).map((l) => l.x));
    const map = new Map();
    for (const l of lines) {
      const base = l.x >= 297 ? right : left;
      const d = l.x - base;
      const kind = d < 1.5 ? 'text' : d > 5 && d < 11 ? 'indent' : 'cell';
      if (!map.has(l.t) || kind !== 'cell') map.set(l.t, kind);
    }
    pages.push(map);
  }
  layout = { pdf, pages, first, last };
  return layout;
}
/** Nature d'une ligne du texte brut : 'indent' (début de paragraphe), 'text' (ligne de paragraphe) ou 'cell' (tableau, titre…). */
export function lineKind(page, t) {
  if (!layout) throw new Error('loadLayout() d’abord');
  return layout.pages[page - layout.first]?.get(t) || 'cell';
}

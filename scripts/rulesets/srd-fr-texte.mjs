/* Texte du SRD 5.2.1 officiel en français (« Français SRD v5.2.1 », CC-BY-4.0) : lecture du PDF avec la mise en forme.
   - lirePdf(pdf) : pdftohtml -xml (poppler) → éléments { page, top, left, size, fam, color, html } dans l'ordre de lecture,
     sans pied de page ; puis lignes (éléments de même hauteur recollés : exposants « 3e », lettrines des caractéristiques).
   - Chaque ligne a un style (`st`) : titres h1 à h4 (taille et graisse de la police), `hs` (intertitre d'un profil de
     monstre : Traits, Actions…), `txt` ; et son retrait par rapport à la colonne (`ind`).
   - paragraphes(lignes) : recolle les lignes d'un paragraphe (césures « aug-\nmentent » → « augmentent », traits d'union
     gardés quand la forme avec tiret existe ailleurs dans le document), gras en Markdown (**…**).
   Dépendance : pdftohtml (poppler-utils), comme pdftotext pour les tests du SRD anglais. Rien n'est téléchargé. */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Chemin du PDF français : $FR_SRD_PDF, ./srd/FR_SRD_CC_v5.2.1.pdf du dépôt ou ../references/ à côté du dépôt ; null sinon. */
export function frPdfPath() {
  const c = [process.env.FR_SRD_PDF, path.join(HERE, '../../srd/FR_SRD_CC_v5.2.1.pdf'), path.join(HERE, '../../../references/FR_SRD_CC_v5.2.1.pdf')].filter(Boolean);
  return c.find((p) => existsSync(p)) || null;
}
/** Vrai si pdftohtml (poppler-utils) est disponible. */
export function hasPdftohtml() {
  try { execFileSync('pdftohtml', ['-v'], { stdio: 'ignore' }); return true; } catch { return false; }
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#160': ' ' };
const decode = (s) => s.replace(/&(#?\w+);/g, (m, e) => (ENT[e] ?? (e[0] === '#' ? String.fromCodePoint(Number(e.slice(1))) : m)));
/** Texte sans balises. */
export const plain = (html) => decode(String(html).replace(/<[^>]+>/g, ''));

let cache = null;
/** Éléments du PDF (pied de page retiré) puis lignes. */
export function lirePdf(pdf = frPdfPath()) {
  if (cache && cache.pdf === pdf) return cache;
  const xml = execFileSync('pdftohtml', ['-xml', '-i', '-q', '-enc', 'UTF-8', '-stdout', pdf], { maxBuffer: 256 * 1024 * 1024 }).toString('utf8');
  const fonts = {};
  for (const m of xml.matchAll(/<fontspec id="(\d+)" size="(\d+)" family="([^"]+)" color="([^"]+)"\/>/g)) fonts[m[1]] = { size: Number(m[2]), fam: m[3].replace(/^[A-Z]+\+/, ''), color: m[4] };
  const els = [];
  let page = 0;
  for (const raw of xml.split('\n')) {
    const p = /<page number="(\d+)"/.exec(raw);
    if (p) { page = Number(p[1]); continue; }
    const m = /<text top="(\d+)" left="(\d+)" width="(\d+)" height="(\d+)" font="(\d+)">(.*)<\/text>/.exec(raw);
    if (!m) continue;
    const f = fonts[m[5]] || { size: 0, fam: '', color: '' };
    if (f.color === '#7b7879' && f.size === 17) continue; // pied de page : « Document de Référence du Système 5.2.1 » et numéro
    els.push({ page, top: Number(m[1]), left: Number(m[2]), w: Number(m[3]), ...f, html: m[6] });
  }
  const lignes = enLignes(els);
  // vocabulaire des mots composés avec tiret écrits sur une seule ligne (pour recoller les césures)
  const hyph = new Set();
  for (const l of lignes) for (const m of l.text.toLowerCase().matchAll(/([a-zà-ÿœæ’']+)-([a-zà-ÿœæ]+)/g)) if (!l.text.endsWith(`${m[0]}`) || !/-$/.test(l.text)) hyph.add(`${m[1]}-${m[2]}`);
  cache = { pdf, els, lignes, hyph };
  return cache;
}

/** Style d'une ligne d'après la police de son premier élément. */
function styleOf(e) {
  if (e.color === '#88191f') {
    if (e.size >= 36) return 'h1';
    if (e.size >= 26) return 'h2';
    if (e.size >= 20) return 'h3';
    if (e.size >= 17) return /SemiBold/.test(e.fam) ? 'h4' : 'hs';
  }
  return 'txt';
}

/** Ordre de lecture : par page, colonne de gauche puis de droite, de haut en bas ; éléments d'une même rangée (à 5 points
 *  près : exposants, lettrines) de gauche à droite. Le flux du PDF met parfois la colonne de droite d'abord. */
function ordre(els) {
  const col = (e) => (e.left >= 440 ? 1 : 0);
  const s = els.map((e, i) => ({ e, i })).sort((a, b) => a.e.page - b.e.page || col(a.e) - col(b.e) || a.e.top - b.e.top || a.i - b.i);
  const out = [];
  for (let k = 0; k < s.length;) {
    let j = k + 1;
    while (j < s.length && s[j].e.page === s[k].e.page && col(s[j].e) === col(s[k].e) && s[j].e.top - s[k].e.top <= 8) j++;
    out.push(...s.slice(k, j).sort((a, b) => a.e.left - b.e.left || a.i - b.i).map((x) => x.e));
    k = j;
  }
  return out;
}

function enLignes(all) {
  const els = ordre(all);
  const out = [];
  let cur = null;
  for (const e of els) {
    const same = cur && cur.page === e.page && Math.abs(e.top - cur.top) <= 8 && (e.left >= 440) === (cur.left >= 440) && e.left >= cur.left;
    if (same) {
      cur.html += e.left - cur.right > 3 && !/\s$/.test(plain(cur.html)) && !/^\s/.test(plain(e.html)) ? ` ${e.html}` : e.html;
      cur.right = e.left + e.w;
      continue;
    }
    cur = { page: e.page, top: e.top, left: e.left, right: e.left + e.w, size: e.size, fam: e.fam, color: e.color, html: e.html, st: styleOf(e) };
    out.push(cur);
  }
  // colonne (gauche ou droite) et retrait par rapport au bord de la colonne sur la page
  const base = new Map();
  for (const l of out) {
    l.col = l.left >= 440 ? 1 : 0;
    const k = `${l.page}:${l.col}`;
    base.set(k, Math.min(base.get(k) ?? 1e9, l.left));
  }
  for (const l of out) {
    const b = base.get(`${l.page}:${l.col}`);
    l.ind = l.left - (l.col ? Math.max(b, 466) : Math.max(b, 93));
    l.html = l.html.replace(/<\/b><b>/g, '').replace(/<\/i><i>/g, '');
    l.text = plain(l.html).replace(/\s+/g, ' ').trim();
  }
  // titres sur plusieurs lignes (« Choix d’une fiche de » / « personnage ») : une seule ligne
  const res = [];
  for (const l of out) {
    if (!l.text) continue;
    const p = res[res.length - 1];
    if (p && l.st !== 'txt' && p.st === l.st && p.page === l.page && p.col === l.col && l.top - p.top > 0 && l.top - p.top <= (l.st === 'h4' || l.st === 'hs' ? 24 : 36)) {
      p.html += ` ${l.html}`; p.text = `${p.text} ${l.text}`.replace(/(\p{L})- (\p{Ll})/gu, '$1$2'); p.top = l.top;
      continue;
    }
    res.push(l);
  }
  return res;
}

/** Ligne → Markdown léger : gras gardé (**…**), italique retiré. */
export function mdOf(html) {
  let s = String(html).replace(/<i>|<\/i>/g, '');
  s = s.replace(/<b>(\s*)/g, '$1<b>').replace(/(\s*)<\/b>/g, '</b>$1');
  s = s.replace(/<b><\/b>/g, '');
  s = s.replace(/<b>/g, '**').replace(/<\/b>/g, '**');
  // « 1 er » : exposant détaché du chiffre (« Sort du 1er niveau »)
  return decode(s).replace(/\*\*\s*\*\*/g, ' ').replace(/[ \t\u00a0]+/g, ' ').replace(/(\d) (er|re)\b/g, '$1$2').trim();
}
/** Le texte de la ligne commence-t-il par du gras (titre « en ligne » d'un paragraphe : « Amphibie. ») ? */
export const startsBold = (l) => /^(<i>)?<b>(?!\s*<\/b>)/.test(l.html.trim()) && !/^(<i>)?<b>\s*<\/b>/.test(l.html.trim());
/** Titre en ligne : gras en début de ligne qui finit par un point ou deux-points (« Amphibie. », « Portée : »), ou ligne
 *  toute en gras (titre sur deux lignes). Un mot en gras dans le texte (nom d'un profil : « **cheval de selle** ») n'en est pas un. */
export const startsTitle = (l) => {
  if (!startsBold(l)) return false;
  // segments gras voisins (« <b>Sort du 1</b><b>er</b><b> niveau.</b> » : exposant) lus comme un seul titre
  const m = /^(?:<i>)?<b>(.*?)<\/b>/.exec(l.html.trim().replace(/<\/i>(\s*)<i>/g, '$1').replace(/<\/b>(\s*)<b>/g, '$1'));
  const b = plain(m ? m[1] : '').trim();
  return /[.:]$/.test(b) || plain(l.html).trim() === b;
};
const allBold = (l) => startsBold(l) && plain(l.html.replace(/<b>.*?<\/b>/g, '')).trim() === '';

/** Recolle deux morceaux de texte d'un même paragraphe (césure de fin de ligne). */
export function recoller(a, b, hyph = cache?.hyph || new Set()) {
  if (!a) return b;
  // césure dans un titre en gras sur deux lignes : « **… uni-** » + « **quement).** … »
  const g = /([A-Za-zÀ-ÿœæŒÆ’']+)-\*\*$/.exec(a);
  if (g && /^\*\*[a-zà-ÿœæ]/.test(b)) {
    const right = /^\*\*([a-zà-ÿœæ’']+)/.exec(b)[1];
    return `${a.slice(0, -3)}${hyph.has(`${g[1].toLowerCase()}-${right.toLowerCase()}`) ? '-' : ''}${b.slice(2)}`;
  }
  const m = /([A-Za-zÀ-ÿœæŒÆ’']+)-$/.exec(a);
  if (m && /^[a-zà-ÿœæ]/.test(b)) {
    const right = /^[a-zà-ÿœæ’']+/.exec(b)[0];
    if (hyph.has(`${m[1].toLowerCase()}-${right.toLowerCase()}`)) return a + b;
    return a.slice(0, -1) + b;
  }
  return `${a} ${b}`;
}

/**
 * Paragraphes d'une suite de lignes de texte : nouveau paragraphe sur un retrait de première ligne, un titre en ligne
 * (gras), une puce, ou un saut vertical plus grand qu'un interligne. Rend [{ md, lignes }].
 */
export function paragraphes(lignes) {
  const out = [];
  let cur = null, prev = null;
  for (const l of lignes) {
    const gap = prev && prev.page === l.page && prev.col === l.col ? l.top - prev.top : 0;
    const bullet = /^[•–-]\s/.test(l.text);
    const nouveau = !cur || bullet
      || (startsTitle(l) && !(prev && allBold(prev)))
      || (l.ind >= 7 && prev && prev.ind < 7 && !cur.hanging)
      || gap >= 22 || gap < 0 && false;
    if (nouveau) {
      cur = { md: '', lignes: [], hanging: bullet || startsTitle(l) };
      out.push(cur);
    }
    const t = mdOf(l.html);
    cur.md = recoller(cur.md, bullet ? `- ${t.replace(/^[•–-]\s*/, '')}` : t);
    cur.lignes.push(l);
    prev = l;
  }
  for (const p of out) p.md = p.md.replace(/\*\*\s+\*\*/g, ' ').replace(/\*\*([^*]+?)\s+\*\*/g, '**$1** ').replace(/\s+([.,])/g, (m, c) => (c === ',' ? ',' : m)).trim();
  return out;
}

/** Sépare un titre en ligne en gras du reste du paragraphe : « **Amphibie.** Texte » → ['Amphibie', 'Texte']. */
export function titreEnLigne(md) {
  const m = /^\*\*(.+?)\*\*\s*(.*)$/s.exec(md);
  if (!m) return null;
  return [m[1].trim().replace(/[.:]$/, '').trim(), m[2].trim()];
}

/** Normalisation pour comparer des noms : sans accents, minuscules, sans ponctuation. */
export const cle = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’']/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

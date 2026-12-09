/* Livre de campagne feuilletable (3.2, lot 9, VP13, chantier couverture-livre) : logique pure, sans DOM (testée dans
   test/web/livre.test.js) : chapitres par session, suite des pages, page voisine, enluminures générées (SVG au trait,
   originales, à graine fixe : la même session donne toujours le même ornement ; aucune image, rien de l'éditeur). */

/** Graine numérique d'un texte (FNV-1a 32 bits). */
export function graine(s) {
  let h = 0x811c9dc5;
  for (const c of String(s || '')) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
/** Suite pseudo-aléatoire déterministe (mulberry32) : décor seulement, jamais une règle du jeu. */
function suite(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const r1 = (x) => Math.round(x * 10) / 10;

/**
 * Sessions qui entrent dans le livre : celles qui ont eu lieu (en cours ou finies, ou sans statut). Une session encore
 * planifiée n'est pas un chapitre : le livre raconte ce qui a été joué (elle figure à l'agenda et sur la couverture).
 * @param {any[]} sessions
 */
export function sessionsJouees(sessions) {
  return (Array.isArray(sessions) ? sessions : []).filter((s) => s && s.data?.status !== 'planned');
}

/**
 * Chapitres : une session publiée = un chapitre, dans l'ordre du livre (date de la session, sinon création, déjà triées
 * par le serveur), numérotés à partir de 1. Une session sans titre garde un titre vide (la vue affiche « Chapitre n »).
 * @param {Array<{ id: string, title?: string, data?: any, createdAt?: string, feed?: any[] }>} sessions
 */
export function chapitres(sessions) {
  return (Array.isArray(sessions) ? sessions : []).filter((s) => s && s.id).map((s, i) => ({
    n: i + 1, id: s.id, titre: String(s.title || '').trim(), date: s.data?.date || (s.createdAt ? String(s.createdAt).slice(0, 10) : ''), session: s,
  }));
}

/**
 * Suite des pages du livre, dans l'ordre de lecture (celui du document : un lecteur d'écran lit la même chose) :
 * couverture, sommaire, intertitre des sessions puis un chapitre par session, intertitre du wiki puis une page par
 * type, intertitre des chroniques puis une page par personnage, fin.
 * @returns {Array<{ kind: 'cover'|'toc'|'part'|'chap'|'wiki'|'chron'|'end', id: string }>}
 */
export function pagesDuLivre({ sessions = [], wikiTypes = [], chroniques = [] } = {}) {
  const p = [{ kind: 'cover', id: 'cover' }, { kind: 'toc', id: 'toc' }, { kind: 'part', id: 'part-sessions' }];
  for (const c of chapitres(sessions)) p.push({ kind: 'chap', id: `ou-b-${c.id}` });
  if (wikiTypes.length) { p.push({ kind: 'part', id: 'part-wiki' }); for (const t of wikiTypes) p.push({ kind: 'wiki', id: `ou-bw-${t}` }); }
  if (chroniques.length) { p.push({ kind: 'part', id: 'part-chron' }); for (const id of chroniques) p.push({ kind: 'chron', id: `ou-bc-${id}` }); }
  p.push({ kind: 'end', id: 'end' });
  return p;
}

/** Page visée par une touche (ou un bouton) depuis la page i sur n ; null si la touche ne tourne pas de page. */
export function pageVisee(i, n, touche) {
  if (!(n > 0)) return null;
  const k = { ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1, next: 1, prev: -1 }[touche];
  if (touche === 'Home') return 0;
  if (touche === 'End') return n - 1;
  if (!k) return null;
  return Math.max(0, Math.min(n - 1, (Number(i) || 0) + k));
}

/** Page affichée d'après le défilement horizontal (pages de même largeur). */
export function pageDuDefilement(scrollLeft, largeur, n) {
  if (!(largeur > 0) || !(n > 0)) return 0;
  return Math.max(0, Math.min(n - 1, Math.round(Math.abs(scrollLeft) / largeur)));
}

/**
 * Enluminure d'un chapitre : une frise de rinceaux (tige ondulée, feuilles, vrilles) autour d'une rosace centrale, au
 * trait, dans la couleur des ornements du thème (currentColor). SVG en ligne, quelques centaines d'octets.
 */
export function enluminureSvg(seed) {
  const rnd = suite(graine(seed));
  const W = 320, H = 32, cy = H / 2;
  const ondes = 3 + Math.floor(rnd() * 3); // 3 à 5 ondulations de chaque côté
  const amp = 5 + rnd() * 4;
  const petales = 5 + Math.floor(rnd() * 4); // 5 à 8 pétales
  const cote = (sens) => {
    const x0 = W / 2 + sens * 20, x1 = sens > 0 ? W - 6 : 6;
    const pas = (x1 - x0) / ondes;
    let d = `M${r1(x0)} ${cy}`;
    const feuilles = [];
    for (let i = 0; i < ondes; i++) {
      const xa = x0 + pas * (i + 0.5), xb = x0 + pas * (i + 1), dir = i % 2 ? 1 : -1;
      d += `Q${r1(xa)} ${r1(cy + dir * amp)} ${r1(xb)} ${cy}`;
      // une feuille (deux arcs) et une vrille au sommet de chaque onde
      const fx = xa, fy = cy + dir * amp * 0.55, lg = 5 + rnd() * 3;
      feuilles.push(`M${r1(fx)} ${r1(fy)}q${r1(sens * lg * 0.6)} ${r1(dir * -lg)} ${r1(sens * lg)} ${r1(dir * -lg * 0.2)}q${r1(-sens * lg * 0.2)} ${r1(dir * lg * 0.7)} ${r1(-sens * lg)} ${r1(dir * lg * 0.2)}`);
      if (rnd() > 0.4) feuilles.push(`M${r1(xb)} ${cy}c${r1(sens * 2)} ${r1(-dir * 6)} ${r1(sens * 7)} ${r1(-dir * 5)} ${r1(sens * 4)} ${r1(-dir * 1)}`);
    }
    return d + feuilles.join('');
  };
  let rose = '';
  for (let i = 0; i < petales; i++) {
    const a = (i / petales) * Math.PI * 2, b = a + Math.PI / petales;
    rose += `M${W / 2} ${cy}Q${r1(W / 2 + Math.cos(b) * 13)} ${r1(cy + Math.sin(b) * 13)} ${r1(W / 2 + Math.cos(a) * 11)} ${r1(cy + Math.sin(a) * 11)}`;
  }
  return `<svg class="lv-enlu" viewBox="0 0 ${W} ${H}" aria-hidden="true" focusable="false"><path d="${cote(-1)}${cote(1)}"/><path d="${rose}"/><circle cx="${W / 2}" cy="${cy}" r="3"/></svg>`;
}

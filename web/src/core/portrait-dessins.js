/* Dessins des portraits par défaut (3.0 → 3.1, lot 5, chantier fiche-sac-sorts, VP3) : silhouettes d'espèce en buste et
   emblèmes de classe, tous dessinés à la main pour le Grimoire (aucune image, aucun pictogramme repris d'ailleurs).
   Logique pure : des chaînes SVG, sans DOM, lues par core/portrait.js (testées par test/web/portrait.test.js).

   Repère d'un buste : carré de 64 × 64, tête vers (32, 27), épaules en bas. Chaque silhouette donne :
   - encre : formes pleines à la couleur d'encre du joueur (tête, cheveux, épaules, cornes…) ;
   - clair : formes pleines à la couleur claire (défenses, yeux, cavité du capuchon) ;
   - traits : tracés clairs sans remplissage (barbe sur le torse, marques de goliath) ;
   - echelle : [facteur, décalage x, décalage y] pour les petites espèces (buste posé plus bas) ;
   - col : faux pour une silhouette qui dessine déjà son vêtement (capuchon).
   Un emblème de classe est un tracé au trait dans une boîte de 24 × 24 (trait 2, bouts ronds), comme les icônes. */

// épaules : normales, fines, larges, très larges
const EPAULES = {
  n: 'M5 64C6 54 14 48.5 24 46.5L27 46L28 33H36L37 46L40 46.5C50 48.5 58 54 59 64Z',
  f: 'M7 64C8 54 15 49 25 47L28 46.5L28.5 33H35.5L36 46.5L39 47C49 49 56 54 57 64Z',
  l: 'M3 64C4 55 12 50 22 48.5L27 48L28 34H36L37 48L42 48.5C52 50 60 55 61 64Z',
  tl: 'M2 64C3 53 12 47.5 23 46L27.5 45.5L28.5 32H35.5L36.5 45.5L41 46C52 47.5 61 53 62 64Z',
};
const tete = (cx, cy, rx, ry) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"/>`;
const p = (d) => `<path d="${d}"/>`;
const CHEVEUX_COURTS = p('M21.5 26C20 14 27 11.5 32 11.5S44 14 42.5 26C41 19 37 17 32 17S23 19 21.5 26Z');

/** Silhouettes d'espèce (clé : espèce de base, voir speciesKey dans core/portrait.js). */
export const SILHOUETTES = Object.freeze({
  humain: { encre: tete(32, 27, 10, 12) + CHEVEUX_COURTS + p(EPAULES.n) },
  elfe: {
    encre: tete(32, 27, 9.5, 12) + p('M23 25L12.5 16.5L23.5 30Z') + p('M41 25L51.5 16.5L40.5 30Z')
      + p('M22.5 24C20 33 20 42 24 47.5L28 46C25 40 24.5 32 25 24Z') + p('M41.5 24C44 33 44 42 40 47.5L36 46C39 40 39.5 32 39 24Z')
      + p('M22.5 25C22 15 27 12 32 12S42 15 41.5 25C39 18 36 16.5 32 16.5S25 18 22.5 25Z') + p('M24.5 33H39.5V47H24.5Z') + p(EPAULES.f),
  },
  'demi-elfe': { encre: tete(32, 27, 10, 12) + p('M23 25.5L16 20L23.5 29.5Z') + p('M41 25.5L48 20L40.5 29.5Z') + CHEVEUX_COURTS + p(EPAULES.n) },
  nain: {
    encre: tete(32, 26, 10.5, 11) + p('M21.5 25C21 15 26 13 32 13S43 15 42.5 25C40 19 36 18 32 18S24 19 21.5 25Z') + p('M29 13.5C29 9 35 9 35 13.5Z')
      + p('M21.5 27C21 40 26 50 32 53C38 50 43 40 42.5 27C39 32 25 32 21.5 27Z') + p(EPAULES.l),
    traits: '<path d="M22 31C22.5 40 27 48.5 32 51.5C37 48.5 41.5 40 42 31"/><path d="M27 36l2 9M37 36l-2 9M32 37v12"/>',
  },
  halfelin: {
    echelle: [0.88, 3.84, 7.68],
    encre: tete(32, 28, 10, 11.5) + ['23 22', '26.5 17', '32 15.5', '37.5 17', '41 22', '22 27', '42 27'].map((xy) => { const [x, y] = xy.split(' '); return `<circle cx="${x}" cy="${y}" r="3.4"/>`; }).join('')
      + p('M22.5 29L17.5 25.5L22 32Z') + p('M41.5 29L46.5 25.5L42 32Z') + p(EPAULES.n),
  },
  gnome: {
    echelle: [0.85, 4.8, 9.6],
    encre: tete(32, 30, 10, 11) + p('M20.5 27C20 17 25 10 33 5C38 3 45 3 49 7C44 6 40 8 40 11C43 15 44 21 43.5 27C40 22 36 21 32 21S24 22 20.5 27Z')
      + p('M22.5 29L15 24L22 33Z') + p('M41.5 29L49 24L42 33Z') + p('M25 35C26 43 29 47 32 49C35 47 38 43 39 35C36 38 28 38 25 35Z') + p(EPAULES.n),
    traits: '<path d="M26 37C27.5 43 30 46 32 47.5C34 46 36.5 43 38 37"/><path d="M41 9.5C43 8 46 7.5 48 8"/>',
  },
  orc: {
    encre: tete(32, 27, 11, 12) + p('M21 28C21 40 26 42.5 32 42.5S43 40 43 28Z') + p('M21.5 24L14.5 20.5L22 29.5Z') + p('M42.5 24L49.5 20.5L42 29.5Z')
      + p('M28 16C28 9 36 9 36 16Z') + p('M30.5 10.5L32 4.5L33.5 10.5Z') + p(EPAULES.l),
    clair: p('M27.6 38.2L26.2 31.5L29.8 37.4Z') + p('M36.4 38.2L37.8 31.5L34.2 37.4Z'),
  },
  tieffelin: {
    encre: tete(32, 27, 10, 12) + p('M24.5 18.5C18 15 14.5 9 16.5 2.5C19 9 23 11.5 28 14.5Z') + p('M39.5 18.5C46 15 49.5 9 47.5 2.5C45 9 41 11.5 36 14.5Z')
      + p('M22.5 25.5L16.5 22L23 30Z') + p('M41.5 25.5L47.5 22L41 30Z') + CHEVEUX_COURTS + p(EPAULES.n),
  },
  drakeide: {
    encre: p('M32 12C38 12 42.5 16 43 22L44 30C44 37 39 42.5 32 42.5S20 37 20 30L21 22C21.5 16 26 12 32 12Z')
      + p('M22 19L13.5 12.5L19 22.5Z') + p('M21.5 25L11.5 22.5L20 28.5Z') + p('M42 19L50.5 12.5L45 22.5Z') + p('M42.5 25L52.5 22.5L44 28.5Z')
      + p('M29 13.5L32 5.5L35 13.5Z') + p('M27 40H37V47H27Z') + p(EPAULES.l),
    clair: p('M25 25L29.5 26.6L25.3 27.6Z') + p('M39 25L34.5 26.6L38.7 27.6Z') + p('M29.2 36.5H34.8L32 38Z'),
  },
  goliath: {
    encre: tete(32, 26, 9.5, 11.5) + p('M22.5 25.5L19 23L22.8 29.5Z') + p('M41.5 25.5L45 23L41.2 29.5Z') + p(EPAULES.tl),
    traits: '<path d="M26.5 18.5L29 23L27.2 28"/><path d="M37.5 18.5L35 23L36.8 28"/><path d="M12 56L18 51.5L22.5 55.5L27 52"/><path d="M52 56L46 51.5L41.5 55.5L37 52"/>',
  },
  capuchon: {
    col: false,
    encre: p('M17 46C15 27 21 11.5 32 11S49 27 47 46Z') + p('M4 64C5 54 13 48 22 45.5L32 50L42 45.5C51 48 59 54 60 64Z'),
    clair: '<ellipse cx="32" cy="29.5" rx="7.6" ry="9.6" data-ton="m"/>',
    traits: '<path d="M32 50V64"/><path d="M22.5 46C26 51 29 52 32 52"/>',
  },
});

/** Trois cols (variation stable d'un personnage à l'autre de même espèce) : rien, fermoir de cape, col montant. */
export const COLS = Object.freeze([
  '',
  '<path d="M23.5 47.5L32 54.5L40.5 47.5"/><circle cx="32" cy="54.5" r="1.8"/>',
  '<path d="M22.5 47C26.5 51.5 37.5 51.5 41.5 47"/><path d="M26 49.5L27.5 46M38 49.5L36.5 46"/>',
]);

/** Emblèmes de classe (boîte 24 × 24, au trait). */
export const EMBLEMES = Object.freeze({
  barbarian: '<path d="M12 3v18"/><path d="M12 6.5C7.5 4.5 4.5 7 4.5 10.5s3 6 7.5 4"/><path d="M12 6.5c4.5-2 7.5.5 7.5 4s-3 6-7.5 4"/>',
  bard: '<path d="M6 5.5h12"/><path d="M7 5.5c0 8 2 12.5 5 15 3-2.5 5-7 5-15"/><path d="M10 8.5v8M12 8v10.5M14 8.5v8"/>',
  cleric: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1"/>',
  druid: '<path d="M12 21.5V10"/><path d="M12 3c-4.5 3-7 7.5-5 12 1.5 2.8 3 4 5 5.5 2-1.5 3.5-2.7 5-5.5 2-4.5-.5-9-5-12z"/><path d="M12 13l-3-2.5M12 16.5l3-2.5"/>',
  fighter: '<path d="M4.5 19.5L17 7M19.5 19.5L7 7"/><path d="M17 7l1.5-3.5L15 5M7 7L5.5 3.5 9 5"/><path d="M5.5 15.5l3 3M18.5 15.5l-3 3"/>',
  monk: '<path d="M18.5 7.5A8 8 0 1 0 20 13"/><circle cx="12" cy="12" r="1.6"/>',
  paladin: '<path d="M12 2.8l7.5 3v5.5c0 5-3.2 8.3-7.5 10-4.3-1.7-7.5-5-7.5-10V5.8z"/><path d="M12 6.5v10M9 9.5h6"/>',
  ranger: '<path d="M7 3.5c6.5 3 6.5 14 0 17"/><path d="M7 3.5v17"/><path d="M3 12h17.5M17.5 9l3 3-3 3"/>',
  rogue: '<path d="M12 2.5l2.2 11.5H9.8z"/><path d="M7.5 14h9"/><path d="M12 14v5"/><circle cx="12" cy="20.5" r="1.5"/>',
  sorcerer: '<path d="M12 2.5c1 4 5.5 6 5.5 11a5.5 5.5 0 0 1-11 0c0-3 1.8-4.5 3-6.5.8 1.8 1 3 1 4.5 0-3.5.5-6.5 1.5-9z"/>',
  warlock: '<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.6"/><path d="M12 2v2M12 20v2"/>',
  wizard: '<path d="M4 20h16"/><path d="M6.5 20L12 3.5l5.5 16.5"/><path d="M10.2 11.5l1.8-1.2 1.8 1.2-.7-2 1.6-1.3h-2L12 6.2l-.7 2h-2l1.6 1.3z"/>',
  // classes des versions ouvertes de 2014 (Black Flag, Level Up)
  mechanist: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/><circle cx="12" cy="12" r="6.2"/>',
  vanguard: '<path d="M5 3.5h14v9c0 4.5-3 7-7 8.5-4-1.5-7-4-7-8.5z"/><path d="M5 9h14"/>',
  witch: '<path d="M15.5 3.5a8.5 8.5 0 1 0 5 13.5A7 7 0 0 1 15.5 3.5z"/><path d="M18 7.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z"/>',
  theurge: '<path d="M3.5 6.5c3-1 6-1 8.5 1 2.5-2 5.5-2 8.5-1v12c-3-1-6-1-8.5 1-2.5-2-5.5-2-8.5-1z"/><path d="M12 7.5v12"/><path d="M12 2.5v2"/>',
  marshal: '<path d="M6 21.5V3"/><path d="M6 4h12l-3 4 3 4H6"/>',
  // sans classe connue : un livre ouvert
  autre: '<path d="M3.5 6.5c3-1 6-1 8.5 1 2.5-2 5.5-2 8.5-1v12c-3-1-6-1-8.5 1-2.5-2-5.5-2-8.5-1z"/><path d="M12 7.5v12"/>',
});

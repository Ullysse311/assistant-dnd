/* Portraits des personnages (3.1, lot 5, chantier fiche-sac-sorts, VP3 ; 4.0, chantier apparences-a).
   - 4.0 : portrait par défaut GÉNÉRÉ = initiales et emblème de classe dans le cadre de l'apparence (portraitGenere, plus
     bas) ; le dessin 3.1 qui suit reste servi par l'option `dessin` (jetons de carte).
   - 3.1 : dessin GÉNÉRÉ : silhouette de l'espèce en buste, aux couleurs du joueur (la même que son jeton, son
     curseur et sa place dans la barre de présence : shared/board-couleurs.js), emblème de sa classe principale dans un
     médaillon ; un détail (col, fond) varie d'un personnage à l'autre, toujours le même pour un même personnage.
     Dessins originaux : core/portrait-dessins.js.
   - Cadre selon le niveau : bronze (1-4), argent (5-10), or (11-16), enluminé (17-20) ; un cadre gagné (VP39, chantier
     heros-prestige) se passe par l'option `cadre`.
   - Photo envoyée : l'original est gardé tel quel (asset) ; le recadrage (point visé, zoom) et la « gravure » (sépia,
     encre) sont un réglage d'affichage (sheet.portraitLook), appliqué par le navigateur (object-position, transform,
     filtre CSS) : on revient à la photo d'origine à tout moment.
   Logique pure (chaînes HTML, sans DOM) : utilisable partout (fiche, liste des personnages, présence, combat, écran de
   table, aperçus) et testée sous Node (test/web/portrait.test.js). Rien n'est envoyé au serveur ici.

   Signature stable (point de contact du lot 5, utilisée aussi par le chantier heros-prestige) :
     portraitHtml(perso, { taille, cadre, cid, alt, cls }) → HTML
       perso  : un personnage tel que le serveur le projette (id, ownerId, campaignId, name, portrait, portraitLook,
                species, classes, level, sheet?) ; une fiche seule ({ sheet }) marche aussi ;
       taille : 'xs' (28 px) | 's' (36) | 'm' (52, défaut) | 'l' (64) | 'xl' (112) ;
       cadre  : true (selon le niveau, défaut) | false (aucun) | 'bronze' | 'argent' | 'or' | 'enlumine' ;
       cid    : campagne de l'image si perso.campaignId manque ; alt : nom lu par les lecteurs d'écran (sinon décoratif) ;
       cls    : classes en plus (ex. « esp-plg ») ; dessin : true pour la silhouette 3.1 au lieu des initiales ; src : adresse de la photo quand elle ne vient pas de la campagne (écran
                de table : fichiers lus par son jeton). */
import { esc } from './util.js';
import { graineDe, couleurJoueur, lookDe } from '../../../shared/portrait.js';
import { COLORS, PLAYER_COLORS, playerColor, initials } from '../../../shared/board-couleurs.js';
import { SILHOUETTES, COLS, EMBLEMES } from './portrait-dessins.js';

export { graineDe, lookDe };

export const TAILLES = Object.freeze(['xs', 's', 'm', 'l', 'xl']);
export const CADRES = Object.freeze(['bronze', 'argent', 'or', 'enlumine']);
export const GRAVURES = Object.freeze(['sepia', 'encre']);

/** Cadre d'un niveau de personnage : bronze 1-4, argent 5-10, or 11-16, enluminé 17-20 (au-delà : enluminé). */
export function cadreDuNiveau(niveau) {
  const n = Math.trunc(Number(niveau));
  if (!Number.isFinite(n) || n < 5) return 'bronze';
  if (n <= 10) return 'argent';
  if (n <= 16) return 'or';
  return 'enlumine';
}

// ------------------------------------------------------------ lecture d'un personnage
const baseId = (v) => String(v ?? '').toLowerCase().split('/').pop().trim();
const ESPECES = {
  human: 'humain', humain: 'humain', elf: 'elfe', 'high-elf': 'elfe', 'wood-elf': 'elfe', drow: 'elfe', elfe: 'elfe',
  'half-elf': 'demi-elfe', 'demi-elfe': 'demi-elfe', dwarf: 'nain', 'hill-dwarf': 'nain', 'mountain-dwarf': 'nain', nain: 'nain',
  halfling: 'halfelin', lightfoot: 'halfelin', stout: 'halfelin', smallfolk: 'halfelin', halfelin: 'halfelin',
  gnome: 'gnome', 'rock-gnome': 'gnome', 'forest-gnome': 'gnome', orc: 'orc', 'half-orc': 'orc', 'demi-orc': 'orc',
  tiefling: 'tieffelin', tieffelin: 'tieffelin', dragonborn: 'drakeide', kobold: 'drakeide', drakeide: 'drakeide', goliath: 'goliath',
};
/** Silhouette d'une espèce (identifiant du moteur, qualifié « srd51/half-elf » ou objet { id, en }) ; inconnue : humaine ; absente : capuchon. */
export function speciesKey(species) {
  const raw = species && typeof species === 'object' ? species.id || species.en || species.name : species;
  const id = baseId(raw).replace(/\s+/g, '-');
  if (!id) return 'capuchon';
  return ESPECES[id] || 'humain';
}
const classesDe = (perso) => {
  const l = perso?.sheet?.classes || perso?.classes;
  return Array.isArray(l) ? l.filter((c) => c && c.id) : [];
};
/** Emblème de la classe principale (le plus haut niveau, la première à égalité) ; inconnue : livre ouvert ; aucune : null. */
export function classKey(classes) {
  const l = (Array.isArray(classes) ? classes : []).filter((c) => c && c.id);
  if (!l.length) return null;
  const top = l.reduce((a, c) => ((Number(c.level) || 0) > (Number(a.level) || 0) ? c : a), l[0]);
  const id = baseId(top.id);
  return EMBLEMES[id] && id !== 'autre' ? id : 'autre';
}
/** Niveau total connu d'un personnage (projection, fiche ou somme des classes), ou null s'il n'est pas visible. */
export function niveauDe(perso) {
  if (!perso) return null;
  const n = Number(perso.level ?? perso.sheet?.level);
  if (Number.isFinite(n) && n > 0) return Math.trunc(n);
  const s = classesDe(perso).reduce((t, c) => t + (Number(c.level) || 0), 0);
  return s > 0 ? s : null;
}

// ------------------------------------------------------------ couleurs (hexadécimal, mélange simple : rendu déterministe)
const hex2 = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '')); const v = parseInt(m ? m[1] : '455a64', 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
const toHex = (rgb) => '#' + rgb.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('');
/** Mélange de deux couleurs #rrggbb : t = part de la seconde (0 à 1). */
export const melange = (a, b, t) => { const x = hex2(a), y = hex2(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };
const PAPIER = '#f4eee0', ENCRE = '#1d1b1a';
/** Couleurs d'un portrait à partir de la couleur du joueur (identifiant du compte, ou couleur #rrggbb donnée). */
export function couleursDe(owner) {
  const base = /^#[0-9a-f]{6}$/i.test(String(owner || '')) ? owner : couleurJoueur(owner);
  return { base, fond: melange(base, PAPIER, 0.74), halo: melange(base, '#fbf7ef', 0.88), encre: melange(base, ENCRE, 0.6), moyen: melange(base, ENCRE, 0.45), medaillon: PAPIER };
}

// ------------------------------------------------------------ dessin
const FONDS = [
  () => '',
  (c) => `<g stroke="${c.halo}" stroke-width="1.2" opacity=".55">${[0, 30, 60, 90, 120, 150].map((a) => `<path d="M32 27L${(32 + 40 * Math.cos((a * Math.PI) / 180)).toFixed(1)} ${(27 - 40 * Math.sin((a * Math.PI) / 180)).toFixed(1)}"/>`).join('')}</g>`,
  (c) => `<g fill="${c.halo}" opacity=".8"><circle cx="11" cy="13" r="1.3"/><circle cx="53" cy="10" r="1"/><circle cx="50" cy="21" r="1.4"/><circle cx="15" cy="25" r=".9"/></g>`,
];
/**
 * SVG du portrait par défaut. o : { espece (clé de SILHOUETTES), classe (clé d'EMBLEMES ou null), couleur (identifiant du
 * joueur ou #rrggbb), graine (identifiant du personnage, ou la graine déjà calculée : écran de table) }. Même entrée → même SVG, octet pour octet.
 */
export function portraitSvg({ espece = 'capuchon', classe = null, couleur = '', graine = '' } = {}) {
  const sil = SILHOUETTES[espece] || SILHOUETTES.humain;
  const c = couleursDe(couleur);
  const g = typeof graine === 'number' ? graine >>> 0 : graineDe(graine);
  const fond = FONDS[g % FONDS.length](c);
  const col = sil.col === false ? '' : COLS[(g >>> 3) % COLS.length];
  const [k, dx, dy] = sil.echelle || [1, 0, 0];
  const tr = k !== 1 ? ` transform="translate(${dx} ${dy}) scale(${k})"` : '';
  const clair = sil.clair ? sil.clair.replace(/<(\w+) /g, (m, tag) => `<${tag} fill="${c.halo}" `).replace(/fill="[^"]*" ([^>]*)data-ton="m"/g, `fill="${c.moyen}" $1`) : '';
  const traits = (sil.traits || '') + col;
  const medaillon = classe && EMBLEMES[classe]
    ? `<g class="pt-emb"><circle cx="49" cy="49" r="12.5" fill="${c.medaillon}" stroke="${c.encre}" stroke-width="1.6"/><g transform="translate(39 39) scale(.8333)" fill="none" stroke="${c.encre}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${EMBLEMES[classe]}</g></g>`
    : '';
  return `<svg class="pt-svg" viewBox="0 0 64 64" focusable="false" aria-hidden="true" data-espece="${esc(espece)}"${classe ? ` data-classe="${esc(classe)}"` : ''}>`
    + `<rect width="64" height="64" fill="${c.fond}"/><circle cx="32" cy="27" r="19" fill="${c.halo}" opacity=".7"/>${fond}`
    + `<g${tr}><g fill="${c.encre}">${sil.encre}</g>${clair}${traits ? `<g fill="none" stroke="${c.halo}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">${traits}</g>` : ''}</g>`
    + `${medaillon}</svg>`;
}

/** Emblème seul d'une classe (clé d'EMBLEMES), au trait de la couleur du texte : en-tête de la fiche, cartes. */
export function emblemeSvg(classe, cls = '') {
  const k = EMBLEMES[classe] ? classe : 'autre';
  return `<svg class="${esc(cls || 'pt-emb-seul')}" viewBox="0 0 24 24" focusable="false" aria-hidden="true" data-classe="${esc(k)}"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${EMBLEMES[k]}</g></svg>`;
}

// ------------------------------------------------------------ photo : recadrage et gravure (réglage d'affichage)
/** Style CSS d'une photo recadrée (attribut style, nombres bornés : sûr tel quel). */
export const lookStyle = (look) => { const l = lookDe(look); return `object-position:${l.x}% ${l.y}%;transform-origin:${l.x}% ${l.y}%;transform:scale(${l.z})`; };

// outil de recadrage (views/_portrait-recadrage.js) : calculs purs, testés sous Node
const PAS = 2;       // déplacement au clavier, en % du cadre
const PAS_ZOOM = 0.1;
/** Nouveau point visé après un glissé de (dx, dy) pixels dans un cadre de `taille` pixels au zoom du réglage. */
export function glisser(look, dx, dy, taille) {
  const l = lookDe(look);
  const k = 100 / Math.max(1, taille) / Math.max(1, l.z);
  return lookDe({ ...l, x: l.x - dx * k, y: l.y - dy * k });
}
/** Effet d'une touche sur le réglage ; null si la touche ne sert pas (flèches, + et −, Début pour recentrer). */
export function touche(look, key) {
  const l = lookDe(look);
  switch (key) {
    // les flèches déplacent la photo comme le glisser (→ : la photo va à droite, on en voit davantage la gauche)
    case 'ArrowLeft': return lookDe({ ...l, x: l.x + PAS });
    case 'ArrowRight': return lookDe({ ...l, x: l.x - PAS });
    case 'ArrowUp': return lookDe({ ...l, y: l.y + PAS });
    case 'ArrowDown': return lookDe({ ...l, y: l.y - PAS });
    case '+': case '=': return lookDe({ ...l, z: l.z + PAS_ZOOM });
    case '-': case '_': return lookDe({ ...l, z: l.z - PAS_ZOOM });
    case 'Home': return lookDe({ style: l.style });
    default: return null;
  }
}

// ------------------------------------------------------------ portrait généré (4.0, chantier apparences-a)
/* Sans photo, un personnage a un portrait généré : ses initiales (deux lettres au plus, dans la police de titre de
   l'apparence) et l'emblème de sa classe principale, posés dans le cadre que dessine l'apparence (variables --portrait-*
   de styles/apparences/traitements.css, habillées par chaque <id>-perso.css). La teinte vient des couleurs de joueurs
   de l'apparence (--joueur-1..8, toujours lisibles) : data-joueur suit la couleur du jeton du joueur (board-couleurs).
   Le dessin de l'espèce (3.1) reste disponible par l'option `dessin` (jetons de carte). */
const RANG_JOUEUR = { slate: 1, orange: 2, gold: 3, green: 4, teal: 5, blue: 6, purple: 7, pink: 8 };
/** Rang (1 à 8) de la couleur de joueur d'un personnage : celle du jeton de son joueur (ou la couleur #rrggbb reçue). */
export function rangJoueur(perso) {
  const c = String(perso?.couleur || '').toLowerCase();
  const parCouleur = Object.keys(COLORS).find((k) => COLORS[k] === c);
  const cle = parCouleur && PLAYER_COLORS.includes(parCouleur) ? parCouleur : perso?.ownerId ? playerColor(perso.ownerId) : PLAYER_COLORS[graineDe(perso?.id || perso?.name || '') % PLAYER_COLORS.length];
  return RANG_JOUEUR[cle] || 1;
}
/** Initiales d'un personnage (« Tobin « Lefty » Sinistrel » → TL ; un seul mot : deux lettres ; sans nom : vide). */
export const initialesDe = (perso) => { const n = String(perso?.name ?? perso?.sheet?.name ?? '').trim(); return n ? initials(n) : ''; };
const genereAttrs = (perso) => { const k = classKey(classesDe(perso)); return ` data-joueur="${rangJoueur(perso)}"${k ? ` data-classe="${esc(k)}"` : ''}`; };
/** Intérieur du portrait généré : initiales, ou l'emblème seul (en grand) quand le personnage n'a pas de nom. */
export function portraitGenere(perso) {
  const ini = initialesDe(perso);
  const k = classKey(classesDe(perso));
  const emb = k ? emblemeSvg(k, 'pt-gen-emb') : '';
  if (!ini) return `<span class="pt-in pt-gen pt-gen-seul">${emb || emblemeSvg('autre', 'pt-gen-emb')}</span>`;
  return `<span class="pt-in pt-gen"><span class="pt-ini" data-n="${ini.length}">${esc(ini)}</span>${emb}</span>`;
}

// ------------------------------------------------------------ HTML
const assetPath = (cid, id) => `/api/campaigns/${encodeURIComponent(cid)}/assets/${encodeURIComponent(id)}`;
/**
 * Portrait d'un personnage (voir l'en-tête du fichier). Garde la classe historique « portrait » (styles et scénarios
 * existants) ; data-cadre, data-espece et data-classe décrivent ce qui est montré.
 */
export function portraitHtml(perso, { taille = 'm', cadre = true, cid = '', alt = '', cls = '', src = '', dessin = false } = {}) {
  const t = TAILLES.includes(taille) ? taille : 'm';
  const niv = niveauDe(perso);
  const fr = cadre === false ? '' : CADRES.includes(cadre) ? cadre : niv ? cadreDuNiveau(niv) : '';
  const img = perso?.portrait ?? perso?.sheet?.portrait;
  const camp = perso?.campaignId || cid;
  const a11y = alt ? ` role="img" aria-label="${esc(alt)}"` : ' aria-hidden="true"';
  const attrs = `class="portrait pt pt-${t}${cls ? ` ${esc(cls)}` : ''}"${fr ? ` data-cadre="${fr}"` : ''}${niv ? ` data-niveau="${niv}"` : ''}${a11y}`;
  if (img && (camp || src)) {
    const look = lookDe(perso?.portraitLook ?? perso?.sheet?.portraitLook);
    return `<span ${attrs}><span class="pt-in"><img class="pt-img esp-portrait" src="${esc(src || assetPath(camp, img))}" alt="" loading="lazy" decoding="async" style="${lookStyle(look)}"${look.style ? ` data-grave="${look.style}"` : ''}></span></span>`;
  }
  // 4.0 (apparences-a, critique C1 § 4) : portrait généré, initiales et emblème de classe dans le cadre de l'apparence
  if (!dessin) return `<span ${attrs.replace(/^class="portrait pt /, 'class="portrait pt pt-genere ')}${genereAttrs(perso)}>${portraitGenere(perso)}</span>`;
  // dessin (3.1) : silhouette de l'espèce ; écran de table : couleur et graine calculées par le serveur (shared/portrait.js)
  const svg = portraitSvg({ espece: speciesKey(perso?.sheet?.species ?? perso?.species), classe: classKey(classesDe(perso)), couleur: perso?.couleur || perso?.ownerId || '', graine: Number.isInteger(perso?.graine) ? perso.graine : perso?.id || perso?.name || '' });
  return `<span ${attrs}><span class="pt-in">${svg}</span></span>`;
}

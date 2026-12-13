/* 4.0 (chantier cartes-v4) : l'habillage d'une carte de cartographe, commun à toutes les apparences et dessiné à leur
   encre : cartouche (titre), échelle (cases et mètres ou pieds ; jours de marche sur une région), rose des vents,
   légende des seuls symboles présents. L'échelle est dessinée DANS la carte (elle reste juste à tout zoom) ; cartouche,
   rose et légende sont posés sur le cadre à l'écran (repliables) et dans le bandeau de l'export PNG. */
import { SQ, UNKNOWN, palOf } from '../../../shared/mapdata.js';
import { esc } from '../core/util.js';
import parts from '../i18n/parts/cartes-v4.js';
import partsCartes from '../i18n/parts/cartes.js';
import partsC42 from '../i18n/parts/cartes-v4-2.js';
import partsVille from '../i18n/parts/lieux-ville.js';
import partsPe from '../i18n/parts/premium-ecrans.js'; // 4.0 premium : échelle sur deux lignes, singulier
import { SYM4 } from './_carte-dessin.js';
import { pastilleRelief } from './_carte-relief.js'; // 4.0 (cartes-montagnes) : relief en légende
import { echelleCase, distanceCases, joursAuSingulier } from '../../../shared/echelle.js'; // 4.0.2 : même échelle que la règle du plateau

const f = (v) => String(Math.round(v * 10) / 10);
/** Traducteur : celui de la page (ctx.t) ou, hors de l'appli (export, planches), le dictionnaire de cette partie. */
const tr = (o) => o.t || ((k, v = {}) => { const l = o.lang === 'en' ? 'en' : 'fr'; return String(parts[l][k] ?? partsCartes[l]?.[k] ?? partsC42[l]?.[k] ?? partsVille[l]?.[k] ?? partsPe[l]?.[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => v[n] ?? ''); });
const nombre = (v, lang) => String(Math.round(v * 10) / 10).replace('.', lang === 'en' ? '.' : ',');

/** Genre de la carte pour l'habillage : donjon, grotte, plan, region, ville (4.0, lieux-ville). */
export function genreCarte(m) {
  if (m.ville && m.kind === 'square') return 'ville';
  if (palOf(m) === 'terrain') return 'region';
  const pl = m.plan;
  if (pl && (/[^_]/.test(pl.eh || '') || /[^_]/.test(pl.ev || '') || pl.items?.length)) return 'plan';
  if (m.gen?.type === 'cave') return 'grotte';
  return 'donjon';
}

// ------------------------------------------------------------ échelle (dans la carte)
/**
 * Échelle graphique en unités de carte, en bas à gauche, sur une plaque du papier. Souterrains : 5 ou 10 cases,
 * en mètres (FR) ou en pieds (EN). Région : cases et jours de marche (o.milles : milles par case), sur deux lignes.
 * 4.0 premium (premium-ecrans) : la plaque tient dans les 40 % de gauche de la carte (corps réduit au besoin, jamais
 * sous 0,24 case) : la légende, posée en bas à droite du cadre, ne la recouvre plus ; « 1 case » au singulier.
 */
export function echelleSvg(m, e, o = {}) {
  const t = tr(o), lang = o.lang || 'fr';
  const sq = m.kind === 'square';
  const pas = sq ? m.cell : m.cell * Math.sqrt(3); // distance entre deux centres voisins
  // 4.0.2 : échelle d'une case partagée avec la règle (shared/echelle.js) : o.region (réglages de la carte de région),
  // o.board (pieds par case du plateau) ; o.milles reste accepté (planches, export)
  const ec = o.milles > 0 && genreCarte(m) === 'region' ? { milles: o.milles } : echelleCase(m, { region: o.region || null, board: o.board || null });
  const region = !!ec.milles;
  const W = m.width;
  let n = Math.max(1, Math.min(10, Math.round((W * 0.22) / pas)));
  n = n >= 8 ? 10 : n >= 4 ? 5 : n;
  const L = n * pas, h = Math.max(m.cell * 0.22, W * 0.006), x0 = m.cell * 0.9, y0 = m.height - m.cell * 0.9;
  let lignes;
  const d = distanceCases(n, ec);
  if (region) {
    // monde : dix fois l'échelle d'une région par défaut (une case, une journée de navire ou trois de marche)
    const v = { n, km: nombre(d.km, lang), mi: nombre(d.mi, lang), j: nombre(d.jours, lang) };
    lignes = [t(n === 1 ? 'pe.ech.dist1' : 'pe.ech.dist', v), t(joursAuSingulier(d.jours, lang) ? 'pe.ech.jour' : 'pe.ech.jours', v)];
  } else lignes = [t(n === 1 ? 'pe.ech.case1' : 'c4.ech.cases', { n, m: nombre(d.m, lang), ft: nombre(d.ft, lang) })]; // ville : 10 pieds (3 m) par case sans plateau
  // chasse d'un chiffre ou d'une lettre de la serif de l'apparence en graisse 600 : 0,6 em (voir EM_TITRE)
  const long = Math.max(...lignes.map((l) => l.length));
  const fsMax = (W * 0.4 - x0) / (0.6 * long + 0.7);
  const fs = Math.max(m.cell * 0.24, Math.min(Math.max(m.cell * 0.42, W * 0.011), fsMax));
  const ih = fs * 1.25, k = lignes.length - 1;
  let blocs = '';
  for (let b = 0; b < n; b++) blocs += `<rect class="${b % 2 ? 'c4-eb' : 'c4-en'}" x="${f(x0 + b * pas)}" y="${f(y0 - h)}" width="${f(pas)}" height="${f(h)}"/>`;
  const plaqueW = Math.max(L, fs * 0.6 * long) + fs * 1.4;
  const txt = lignes.map((l, i) => `<text class="c4-etxt" x="${f(x0)}" y="${f(y0 - h - fs * 0.55 - (k - i) * ih)}" font-size="${f(fs)}">${esc(l)}</text>`).join('');
  return `<g class="c4-echelle" data-key="c4-ech"><rect class="c4-plaque" x="${f(x0 - fs * 0.7)}" y="${f(y0 - h - fs * 1.75 - k * ih)}" width="${f(plaqueW)}" height="${f(h + fs * 2.3 + k * ih)}" rx="${f(fs * 0.2)}"/>${blocs}<rect class="c4-ecadre" x="${f(x0)}" y="${f(y0 - h)}" width="${f(L)}" height="${f(h)}" stroke-width="${f(h * 0.18)}"/>${txt}</g>`;
}

// ------------------------------------------------------------ rose des vents (repère 100 × 100)
/** Rose des vents selon l'encre (4 branches, nord marqué). */
export function roseSvg(e, x, y, r, o = {}) {
  const t = tr(o);
  const st = e.rose;
  const P = (a, d) => `${f(x + Math.sin(a) * d)} ${f(y - Math.cos(a) * d)}`;
  let d = '', dn = '';
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2, w = r * (st === 'boussole' ? 0.16 : 0.22);
    const tri = `M${P(a, r)}L${P(a + Math.PI / 2, w)}L${P(a - Math.PI / 2, w)}Z`;
    if (k === 0) dn += tri; else d += tri;
  }
  let fines = '';
  for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + (k * Math.PI) / 2; fines += `M${P(a, r * 0.55)}L${P(a + Math.PI / 2, r * 0.1)}L${P(a - Math.PI / 2, r * 0.1)}Z`; }
  const cercle = st === 'gravee' || st === 'enluminee' || st === 'boussole' ? `<circle class="c4-rc" cx="${f(x)}" cy="${f(y)}" r="${f(r * 0.62)}" stroke-width="${f(r * 0.04)}"/>` : '';
  return `<g class="c4-rose c4-rose-${st}">${cercle}<path class="c4-rf" stroke-width="${f(r * 0.035)}" d="${fines}"/><path class="c4-rb" stroke-width="${f(r * 0.04)}" d="${d}"/><path class="c4-rn" stroke-width="${f(r * 0.04)}" d="${dn}"/><text class="c4-rt" x="${f(x)}" y="${f(y - r * 1.12)}" font-size="${f(r * 0.42)}">${esc(t('c4.rose.n'))}</text></g>`;
}

// ------------------------------------------------------------ légende (seuls les symboles présents)
const TERRAINS = ['p', 'f', 'h', 'm', 'w', 's'];
/** Entrées de la légende d'une carte : [{ k, cle }] (k : genre de pastille). */
export function legende(m, { showGm = true } = {}) {
  const out = [];
  const has = (ch) => m.cells.includes(ch);
  if (genreCarte(m) === 'ville') {
    // 4.0 (lieux-ville) : ce que montre une ville (seulement ce qu'elle a)
    const V = m.ville;
    out.push({ k: 'v-maison', cle: 'lv.leg.maison' }, { k: 'v-rue', cle: 'lv.leg.rue' });
    if (V.bat?.some((b) => b.t === 'temple')) out.push({ k: 'v-temple', cle: 'lv.leg.temple' });
    if (V.bat?.some((b) => b.t === 'donjon')) out.push({ k: 'v-chateau', cle: 'lv.leg.chateau' });
    if (V.murs?.some((w) => w.k === 'muraille')) out.push({ k: 'v-mur', cle: 'lv.leg.mur' });
    if (V.murs?.some((w) => w.k === 'palissade')) out.push({ k: 'v-pal', cle: 'lv.leg.palissade' });
    if (V.portes?.length) out.push({ k: 'v-porte', cle: 'lv.leg.porte' });
    if (V.ponts?.length) out.push({ k: 'v-pont', cle: 'lv.leg.pont' });
    if (has(SQ.water)) out.push({ k: 'eau', cle: 'c4.leg.eau' });
    if (V.champs?.length) out.push({ k: 'v-champ', cle: 'lv.leg.champ' });
    if (has(SQ.rough)) out.push({ k: 'v-bois', cle: 'lv.leg.bois' });
  } else if (genreCarte(m) === 'region') {
    for (const c of TERRAINS) if (has(c)) out.push({ k: 't-' + c, cle: 'c4.leg.t.' + c });
    if (m.feat && /[cd]/.test(m.feat)) out.push({ k: 'village', cle: 'c4.leg.village' });
    if (m.feat && /[bd]/.test(m.feat)) out.push({ k: 'route', cle: 'c4.leg.route' });
    if (o2riv(m)) out.push({ k: 'riviere', cle: 'c4.leg.riviere' });
  } else {
    if (has(SQ.door)) out.push({ k: 'porte', cle: 'c4.leg.porte' });
    if (has(SQ.stairs)) out.push({ k: 'esc', cle: 'c4.leg.esc' });
    if (has(SQ.water)) out.push({ k: 'eau', cle: 'c4.leg.eau' });
    if (has(SQ.rough)) out.push({ k: 'eboulis', cle: 'c4.leg.eboulis' });
  }
  const seen = new Set();
  for (const s of m.symbols || []) {
    if (!SYM4[s.s] || seen.has(s.s) || (s.gm && !showGm) || !(s.i >= 0 && s.i < m.n) || m.cells[s.i] === UNKNOWN) continue;
    seen.add(s.s);
    out.push({ k: 'sym-' + s.s, cle: 'cartes.sym.' + s.s });
  }
  return out;
}
const o2riv = (m) => /[mh]/.test(m.cells) && /[w]/.test(m.cells);

/** Pastille d'une entrée de légende (repère 24 × 24). */
function pastille(k, e) {
  // 4.0 (cartes-montagnes) : montagnes et collines montrent leur dessin (à la manière de l'encre) sur leur teinte
  if ((k === 't-m' || k === 't-h') && e) return `<rect class="ct-t-${k.slice(2)}" x="3" y="5" width="18" height="14" rx="2" stroke="var(--ct-ink)" stroke-opacity=".5" stroke-width="1"/><g transform="translate(0 1)">${pastilleRelief(e, k.slice(2))}</g>`;
  if (k.startsWith('t-')) return `<rect class="ct-t-${k.slice(2)}" x="3" y="5" width="18" height="14" rx="2" stroke="var(--ct-ink)" stroke-opacity=".5" stroke-width="1"/>`;
  if (k.startsWith('sym-')) return `<path class="c4-sym-h" stroke-width="4" d="${SYM4[k.slice(4)]}"/><path class="c4-sym${k === 'sym-trap' || k === 'sym-secret' ? ' gm' : ''}" stroke-width="1.6" d="${SYM4[k.slice(4)]}"/>`;
  switch (k) {
    case 'porte': return '<path class="c4-mur" stroke-width="3" d="M2 12h5M17 12h5"/><rect class="c4-porte" x="8" y="9.5" width="8" height="5" stroke-width="1.6"/>';
    case 'esc': return '<path class="c4-esc" stroke-width="1.5" d="M5 4h14v16H5zM6 8h12M7 12h10M8 16h8"/>';
    case 'eau': return '<rect class="c4-eau" x="3" y="5" width="18" height="14" rx="2" stroke-width="1.4"/><path class="ct-wave" stroke-width="1.3" d="M6 12q2-2 4 0t4 0t4 0"/>';
    case 'eboulis': return '<circle class="ct-rough" cx="8" cy="10" r="2"/><circle class="ct-rough" cx="15" cy="9" r="1.5"/><circle class="ct-rough" cx="12" cy="15" r="2.2"/>';
    case 'village': return '<path class="c4-village" stroke-width="1.4" d="M5 19v-6l4-4 4 4v6zM13 19v-5l3-3 3 3v5z"/>';
    case 'route': return '<path class="c4-route" stroke-width="2.4" d="M3 16q5-8 9-4t9-4"/>';
    case 'riviere': return '<path class="c4-riv" stroke-width="2.6" d="M3 8q5 0 8 4t10 5"/>';
    // 4.0 (lieux-ville) : pastilles d'une ville (classes du dessin des villes, couleurs --vl-*)
    case 'v-maison': return '<path class="vl-toit" d="M4 7h16v10H4z"/><path class="vl-toit o" d="M4 17l4-5h8l4 5z"/><path class="vl-faite" stroke-width="1.2" d="M8 12h8M4 7l4 5M20 7l-4 5M4 17l4-5M20 17l-4-5"/><path class="vl-cerne" stroke-width="1.2" d="M4 7h16v10H4z"/>';
    case 'v-rue': return '<path class="vl-rue-b" stroke-width="8" d="M2 12h20"/><path class="vl-rue grande" stroke-width="6" d="M2 12h20"/>';
    case 'v-temple': return '<path class="vl-toit noble" d="M3 8h13l4 4-4 4H3z"/><path class="vl-cerne noble" stroke-width="1.4" d="M3 8h13l4 4-4 4H3z"/><path class="vl-clocher" stroke-width="1.2" d="M4 9.5h5v5H4z"/>';
    case 'v-chateau': return '<path class="vl-donjon" stroke-width="1.6" d="M5 5h14v14H5z"/><path class="vl-creneau" stroke-width="2.4" stroke-dasharray="2.4 2" d="M6.5 6.5h11v11h-11z"/>';
    case 'v-mur': return '<path class="vl-mur-b" stroke-width="7" d="M2 14h20"/><path class="vl-mur" stroke-width="5" d="M2 14h20"/><circle class="vl-tour" cx="12" cy="14" r="4.4" stroke-width="1.2"/>';
    case 'v-pal': return '<path class="vl-pal-b" stroke-width="5" d="M2 13h20"/><path class="vl-pal" stroke-width="3.6" stroke-dasharray="2 .8" d="M2 13h20"/>';
    case 'v-porte': return '<path class="vl-mur-b" stroke-width="6" d="M2 12h5M17 12h5"/><path class="vl-mur" stroke-width="4" d="M2 12h5M17 12h5"/><path class="vl-porte" stroke-width="1.3" d="M7 8h10v8H7zM7 12h10"/>';
    case 'v-pont': return '<rect class="c4-eau" x="2" y="3" width="20" height="18" rx="2" stroke-width="1"/><path class="vl-pont" stroke-width="1.3" d="M8 2h8v20H8z"/><path class="vl-parapet" stroke-width="1.6" d="M8 2v20M16 2v20"/>';
    case 'v-champ': return '<path class="vl-champ vl-ble" d="M3 5h8v14H3z"/><path class="vl-champ vl-pre" d="M13 5h8v14h-8z"/><path class="vl-sillon" stroke-width="1" d="M5 5v14M7 5v14M9 5v14"/><path class="vl-haie" stroke-width="1.2" d="M3 5h8v14H3zM13 5h8v14h-8z"/>';
    case 'v-bois': return '<circle class="vl-bois" cx="8" cy="10" r="4.5" stroke-width="1.2"/><circle class="vl-bois" cx="15" cy="14" r="4.5" stroke-width="1.2"/>';
    default: return '';
  }
}

// ------------------------------------------------------------ cartouche
/** 4.0 (lieux-batiments) : chasse moyenne d'une lettre du titre (em) selon le style du cartouche. 4.0 premium
 *  (premium-ecrans) : le titre est dans la serif de l'apparence (shared/encres.js), en graisse 700 ; chasses mesurées
 *  dans le navigateur sur des titres de cartes français et anglais (Literata 0,55 ; Libre Caslon Text 0,56 ; Piazzolla
 *  0,49 ; Alegreya 0,45 ; Brygada 1918 0,52), plus 10 % de marge (capitales, lettrine du codex). Plus de Holtwood One SC
 *  (0,77 em), qui élargissait le cartouche de l'enseigne. */
const EM_TITRE = { balise: 0.6, grave: 0.62, ardoise: 0.54, etiquette: 0.5, enlumine: 0.58 };
/** Chasse d'une lettre du sous-titre (serif de texte de l'apparence, graisse 400), mesurée à 0,50 em au plus, plus la marge. */
const EM_SOUS = 0.56;
/** Largeur d'un cartouche à l'écran pour ce titre (le titre tient, sans être coupé, jusqu'à 320). */
const largeurCartouche = (e, titre) => Math.max(150, Math.min(320, Math.max(titre.length * 9 + 60, titre.length * 18 * (EM_TITRE[e.cartouche?.style] || 0.64) + 40)));
/** Cartouche (titre et sous-titre) au style de l'encre, en SVG dans un cadre w × h. */
function cartoucheSvg(e, titre, sous, w, h) {
  const st = e.cartouche.style, fs = h * 0.36;
  const box = `<rect class="c4-cart" x="1" y="1" width="${f(w - 2)}" height="${f(h - 2)}" rx="${st === 'etiquette' || st === 'ardoise' ? 4 : 0}" stroke-width="${st === 'grave' ? 2.4 : 1.6}"/>`;
  let deco = '';
  if (st === 'balise') deco = `<rect class="c4-cacc" x="1" y="1" width="${f(h * 0.14)}" height="${f(h - 2)}"/>`;
  else if (st === 'grave' || st === 'enlumine') deco = `<rect class="c4-cart2${st === 'enlumine' ? ' or' : ''}" x="5" y="5" width="${f(w - 10)}" height="${f(h - 10)}" fill="none" stroke-width="1"/>`;
  else if (st === 'ardoise') deco = `<rect class="c4-cacc-l" x="2.5" y="2.5" width="${f(w - 5)}" height="${f(h - 5)}" rx="4" stroke-width="5" stroke-opacity=".9"/>`;
  else if (st === 'etiquette') deco = `<path class="c4-ruban" d="M${f(w * 0.08)} -4l${f(w * 0.12)} 0l-4 12l${f(-w * 0.12)} 0z"/>`;
  const x0 = st === 'balise' ? h * 0.3 : h * 0.28;
  // 4.0 (cartes-v4-2) : lettrine rubriquée au vermillon (codex)
  const tit = st === 'enlumine' && titre ? `<tspan class="c42-lettrine" font-size="${f(fs * 1.45)}">${esc(titre.slice(0, 1))}</tspan>${esc(titre.slice(1))}` : esc(titre);
  // titre trop long pour le cadre (estimation) : resserré à la place disponible plutôt que coupé
  const place = w - x0 - h * 0.2;
  const serre = String(titre || '').length * fs * (EM_TITRE[st] || 0.64) > place ? ` textLength="${f(place)}" lengthAdjust="spacingAndGlyphs"` : '';
  const serreSous = String(sous || '').length * fs * 0.62 * EM_SOUS > place ? ` textLength="${f(place)}" lengthAdjust="spacingAndGlyphs"` : '';
  return `${box}${deco}<text class="c4-ctit" x="${f(x0)}" y="${f(h * 0.46)}" font-size="${f(fs)}"${serre}>${tit}</text><text class="c4-csous" x="${f(x0)}" y="${f(h * 0.78)}" font-size="${f(fs * 0.62)}"${serreSous}>${esc(sous)}</text>`;
}

/** Sous-titre du cartouche (genre de la carte et taille). */
export function sousTitre(m, o = {}) {
  const t = tr(o);
  // 4.0 (cartes-v4-2) : une carte du monde se dit « monde » (même habillage qu'une région)
  // 4.0 (lieux-ville) : une ville se dit par sa taille (hameau, village, bourg, ville)
  if (genreCarte(m) === 'ville') return t('lv.cart.' + (['hameau', 'village', 'bourg', 'ville'].includes(m.ville.t) ? m.ville.t : 'village'), { c: m.cols, r: m.rows });
  return t(m.gen?.type === 'world' ? 'c42.cart.monde' : 'c4.cart.' + genreCarte(m), { c: m.cols, r: m.rows });
}

/**
 * Habillage posé sur le cadre de la carte à l'écran (ne zoome pas avec elle) : cartouche en haut à gauche, rose en haut
 * à droite, légende en bas à droite ; bouton pour le replier. o : { titre, t, lang, replie, showGm, encre }.
 */
export function habillageHtml(m, e, o = {}) {
  const t = tr(o);
  const repli = `<button type="button" class="c4-hab-btn" data-a="c4-hab" aria-pressed="${!o.replie}" aria-label="${esc(t(o.replie ? 'c4.hab.montrer' : 'c4.hab.replier'))}" title="${esc(t(o.replie ? 'c4.hab.montrer' : 'c4.hab.replier'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${o.replie ? 'M4 4h16v16H4zM4 9h16M9 9v11' : 'M6 6l12 12M18 6L6 18'}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>`;
  if (o.replie) return `<div class="c4-hab replie" style="${o.vars || ''}" data-key="c4-hab">${repli}</div>`;
  const titre = String(o.titre || '').slice(0, 60);
  // 4.0 : largeur selon la police de titre de l'encre (lieux-batiments) ; une ville s'élargit aussi pour son sous-titre (lieux-ville)
  const sous = sousTitre(m, o);
  // 4.0 (finitions-3) : toutes les cartes (« Dungeon, 160 × 120 squares » sous un titre court débordait du cadre de 150)
  const wSous = Math.ceil(sous.length * 50 * 0.36 * 0.62 * EM_SOUS + 26);
  const w = Math.max(largeurCartouche(e, titre), Math.min(320, wSous)), h = 50;
  const leg = legende(m, { showGm: o.showGm !== false });
  const lh = 20, lw = 176;
  const legSvg = leg.length ? `<figure class="c4-hab-leg" aria-label="${esc(t('c4.leg.titre'))}"><svg viewBox="0 0 ${lw} ${leg.length * lh + 26}" width="${lw}" height="${leg.length * lh + 26}" role="img" aria-label="${esc(leg.map((x) => t(x.cle)).join(', '))}"><rect class="c4-cart" x="1" y="1" width="${lw - 2}" height="${leg.length * lh + 24}" rx="3" stroke-width="1.2"/><text class="c4-ltit" x="10" y="16" font-size="12">${esc(t('c4.leg.titre'))}</text>${leg.map((x, k) => `<g transform="translate(8 ${22 + k * lh}) scale(.75)">${pastille(x.k, e)}</g><text class="c4-ltxt" x="32" y="${f(36 + k * lh)}" font-size="12">${esc(t(x.cle))}</text>`).join('')}</svg></figure>` : '';
  return `<div class="c4-hab" style="${o.vars || ''}" data-key="c4-hab">${repli}
    <svg class="c4-hab-cart" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(titre)}">${cartoucheSvg(e, titre, sous, w, h)}</svg>
    <svg class="c4-hab-rose" viewBox="0 0 64 64" width="56" height="56" aria-hidden="true">${roseSvg(e, 32, 36, 24, o)}</svg>
    ${legSvg}</div>`;
}

/**
 * Bandeau de l'export PNG (sous la carte) : cartouche, légende en colonnes, rose. Renvoie { h, svg } en unités de
 * l'image (largeur W).
 */
export function bandeauExport(m, e, W, o = {}) {
  const t = tr(o);
  const u = W / 1000; // unité : millième de la largeur
  const H = 120 * u;
  const titre = String(o.titre || '').slice(0, 60);
  const cw = 330 * u;
  const leg = legende(m, { showGm: o.showGm !== false });
  const parCol = 3, colW = 170 * u, lh = 26 * u;
  let legSvg = '';
  leg.slice(0, 12).forEach((x, k) => {
    const cx = cw + 50 * u + Math.floor(k / parCol) * colW, cy = 24 * u + (k % parCol) * lh;
    legSvg += `<g transform="translate(${f(cx)} ${f(cy)}) scale(${f(u * 0.85 * 10) / 10})">${pastille(x.k, e)}</g><text class="c4-ltxt" x="${f(cx + 26 * u)}" y="${f(cy + 15 * u)}" font-size="${f(15 * u)}">${esc(t(x.cle))}</text>`;
  });
  const svg = `<rect class="ct-bg" x="0" y="0" width="${f(W)}" height="${f(H)}"/><line class="c4-filet" x1="0" y1="${f(u)}" x2="${f(W)}" y2="${f(u)}" stroke-width="${f(2 * u)}"/>`
    + `<g transform="translate(${f(20 * u)} ${f(22 * u)}) scale(${f(cw / 330)})">${cartoucheSvg(e, titre, sousTitre(m, o), 330, 76)}</g>`
    + legSvg + roseSvg(e, W - 60 * u, 66 * u, 34 * u, o);
  return { h: H, svg };
}

/** Règles des classes de l'habillage (écran et export). Le cadre à l'écran : coins de la scène, sans couvrir le centre. */
export const HABILLAGE_RULES = `
.c4-plaque{fill:var(--ct-paper);fill-opacity:.88;stroke:var(--ct-ink);stroke-opacity:.35;stroke-width:1}
.c4-en{fill:var(--ct-ink)}.c4-eb{fill:var(--ct-paper)}
.c4-ecadre{fill:none;stroke:var(--ct-ink)}
.c4-etxt{fill:var(--ct-label);font-family:var(--ct-font);font-weight:600;font-variant-numeric:tabular-nums}
.c4-rc{fill:var(--ct-paper);fill-opacity:.7;stroke:var(--ct-ink)}
.c4-rb{fill:var(--ct-paper);stroke:var(--ct-ink);stroke-linejoin:round}
.c4-rn{fill:var(--ct-accent);stroke:var(--ct-ink);stroke-linejoin:round}
.c4-rf{fill:var(--ct-ink);fill-opacity:.5;stroke:none}
.c4-rt{fill:var(--ct-label);font-family:var(--ct-font-title);font-weight:700;text-anchor:middle}
.c4-cart{fill:var(--ct-cart);stroke:var(--ct-cartline)}
.c4-cart2{stroke:var(--ct-cartline)}.c4-cart2.or{stroke:var(--ct-cartacc)}
.c4-cacc{fill:var(--ct-cartacc);stroke:var(--ct-cartacc)}
.c4-cacc-l{fill:none;stroke:var(--ct-cartacc)}
.c42-lettrine{fill:var(--ct-num)}
.c4-ruban{fill:var(--ct-cartacc);fill-opacity:.55}
.c4-ctit{fill:var(--ct-cartline);font-family:var(--ct-font-title);font-weight:700}
.c4-csous{fill:var(--ct-cartline);fill-opacity:.8;font-family:var(--ct-font)}
.c4-ltit{fill:var(--ct-cartline);font-family:var(--ct-font-title);font-weight:700}
.c4-ltxt{fill:var(--ct-cartline);font-family:var(--ct-font)}
.c4-mur{fill:none;stroke:var(--ct-ink)}
.c4-village{fill:var(--ct-symbg);stroke:var(--ct-village);stroke-linejoin:round}
.c4-route{fill:none;stroke:var(--ct-road);stroke-linecap:round}
.c4-riv{fill:none;stroke:var(--ct-river);stroke-linecap:round}
.c4-filet{stroke:var(--ct-ink)}
.c4-hab{position:absolute;inset:0;pointer-events:none;z-index:3;container-type:size}
.c4-hab>*{pointer-events:none}.c4-hab>.c4-hab-btn{pointer-events:auto}
.c4-hab-cart{position:absolute;left:8px;top:8px;max-width:calc(100% - 140px);height:auto;filter:drop-shadow(0 1px 1px rgba(0,0,0,.18))}
.c4-hab-rose{position:absolute;right:8px;top:56px}
.c4-hab-leg{position:absolute;right:8px;bottom:8px;margin:0}
@container (max-width:559.98px){.c4-hab-leg{right:auto;bottom:auto;left:8px;top:66px}}
.c4-hab-btn{position:absolute;right:8px;top:8px;width:44px;height:44px;display:grid;place-items:center;border-radius:6px;border:1px solid var(--ct-cartline);background:var(--ct-cart);color:var(--ct-cartline);cursor:pointer;padding:0}
.c4-hab-btn svg{width:20px;height:20px}
.c4-hab.replie .c4-hab-btn{opacity:.85}
@media (max-width:600px){.c4-hab-leg{display:none}.c4-hab-rose{top:56px;width:40px;height:40px}}
`;

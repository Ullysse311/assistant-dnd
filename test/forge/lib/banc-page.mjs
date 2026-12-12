/* eslint-env browser */
// @ts-nocheck : code exécuté dans la page (document, getComputedStyle) ; la configuration de types du serveur n'a pas le DOM.
// Banc visuel (4.0, chantier banc-visuel) : fonctions exécutées DANS LA PAGE par la partie navigateur de QA9
// (test/forge/lib/affichage.py, parties « style » et « apca »), et testées telles quelles par Node
// (test/server/banc-visuel.test.js). Aucun import : affichage.py lit ce fichier, retire les « export » et l'injecte dans
// la page (window.__banc). Rien de ceci n'est livré au client ni au serveur.
//
// - apcaLc(texte, fond) : contraste APCA (Lc, algorithme 0.0.98G-4g, constantes SA98G), en plus du ratio WCAG 2 ;
// - inventaireStyle() : valeurs calculées des éléments visibles (tailles, familles, graisses, hauteurs de ligne, couleurs,
//   rayons, ombres, espacements, bordures, durées de transition) et leur nombre d'occurrences, avec, quand c'est
//   détectable, les valeurs qui ne correspondent à aucune variable CSS du thème (« hors jetons ») ;
// - auditApca() : chaque texte visible mesuré en APCA, classé selon le seuil indicatif de son rôle.

/** Seuils indicatifs APCA (|Lc|) : texte courant, texte secondaire, gros titres, texte non essentiel. */
export const APCA_SEUILS = Object.freeze({ courant: 75, secondaire: 60, titre: 45, accessoire: 30 });

/** Luminance d'écran APCA d'une couleur sRGB [r, g, b] (0..255). */
export function apcaY(rgb) {
  const f = (c) => Math.pow(Math.max(0, Math.min(255, c)) / 255, 2.4);
  return 0.2126729 * f(rgb[0]) + 0.7151522 * f(rgb[1]) + 0.0721750 * f(rgb[2]);
}

/** Contraste APCA Lc du texte `txt` sur le fond `bg` (couleurs opaques [r, g, b]) : positif texte sombre sur fond clair,
    négatif texte clair sur fond sombre ; 0 sous le seuil de bruit. */
export function apcaLc(txt, bg) {
  const blkThrs = 0.022, blkClmp = 1.414, deltaYmin = 0.0005, loClip = 0.1;
  const clamp = (y) => (y > blkThrs ? y : y + Math.pow(blkThrs - y, blkClmp));
  const yt = clamp(apcaY(txt));
  const yb = clamp(apcaY(bg));
  if (Math.abs(yb - yt) < deltaYmin) return 0;
  if (yb > yt) {
    const s = (Math.pow(yb, 0.56) - Math.pow(yt, 0.57)) * 1.14;
    return s < loClip ? 0 : (s - 0.027) * 100;
  }
  const s = (Math.pow(yb, 0.65) - Math.pow(yt, 0.62)) * 1.14;
  return s > -loClip ? 0 : (s + 0.027) * 100;
}

/** Ratio de contraste WCAG 2 entre deux couleurs opaques [r, g, b]. */
export function wcagRatio(a, b) {
  const lum = (c) => {
    const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/** Seuil APCA attendu d'un texte d'après sa taille (px), sa graisse et son rôle : 45 gros titres (24 px et plus, ou
    18,7 px gras), 60 texte secondaire (moins de 15 px, ou rôle secondaire : aide, légende, date), 75 texte courant. */
export function seuilApca(px, graisse, secondaire = false) {
  if (px >= 24 || (px >= 18.66 && graisse >= 700)) return APCA_SEUILS.titre;
  if (secondaire || px < 15) return APCA_SEUILS.secondaire;
  return APCA_SEUILS.courant;
}

/** Valeur de longueur ramenée à une forme stable (« 12px », « 0.5px » → « 0.5px », arrondi au demi-pixel). */
export function normLongueur(v) {
  const s = String(v).trim();
  return s.replace(/(-?\d*\.?\d+)px/g, (_m, n) => `${Math.round(Number(n) * 2) / 2}px`);
}

/** Couleur [r, g, b, a] en texte court : #rrggbb, ou #rrggbb/aa% si elle est translucide. */
export function hexDe(c) {
  if (!c) return '';
  const h = (n) => Math.round(n).toString(16).padStart(2, '0');
  const base = `#${h(c[0])}${h(c[1])}${h(c[2])}`;
  return c[3] < 0.999 ? `${base}/${Math.round(c[3] * 100)}%` : base;
}

/** 4.0 premium (premium-composants) : échelle de texte du contrat (design/premium/contrat.md § 2), en px ; 16 = corps du
    téléphone (pas de zoom automatique des champs). */
export const ECHELLE_TEXTE = Object.freeze([12, 13, 14, 15, 16, 17, 20, 24, 32, 40, 56]);

/** Une taille calculée (« 14.5px ») est-elle sur l'échelle du contrat (au quart de pixel près) ? */
export function surEchelle(taille) {
  const px = parseFloat(taille);
  return Number.isFinite(px) && ECHELLE_TEXTE.some((t) => Math.abs(t - px) <= 0.25);
}

/** Mesures de la charte (premium-composants) d'une capture ou d'un cumul : part des éléments visibles bordés (au moins un
    côté à bordure visible), part des textes hors de l'échelle, part des ombres hors des trois élévations (--e-1/2/3),
    dont les « anneaux » (ombres faites seulement de couches sans décalage ni flou : anneau d'un champ, d'une puce au
    trait, filet intérieur ; ce sont des filets, comptés à part pour ne pas les confondre avec une vraie ombre).
    Pourcentages arrondis au dixième. */
export function chiffresCharte(c) {
  const pc = (n, d) => (d ? Math.round((1000 * n) / d) / 10 : 0);
  if (!c) return null;
  return {
    elements: c.elements, bordes: c.bordes, partBordes: pc(c.bordes, c.elements),
    textes: c.textes, horsEchelle: c.horsEchelle, partHorsEchelle: pc(c.horsEchelle, c.textes),
    ombres: c.ombres, ombresHors: c.ombresHors, partOmbresHors: pc(c.ombresHors, c.ombres), anneaux: c.anneaux || 0,
  };
}

/** Fusionne des inventaires (un par écran) en un cumul : mêmes clés, occurrences additionnées. */
export function cumulerInventaires(liste) {
  const out = { ecrans: 0, elements: 0, proprietes: {}, charte: null };
  for (const inv of liste) {
    if (!inv || !inv.proprietes) continue;
    out.ecrans++;
    out.elements += inv.elements || 0;
    if (inv.charte) {
      const c = out.charte || (out.charte = { elements: 0, bordes: 0, textes: 0, horsEchelle: 0, ombres: 0, ombresHors: 0, anneaux: 0, taillesHors: {}, bordesPar: {}, horsEchellePar: {}, ombresHorsPar: {} });
      for (const k of ['elements', 'bordes', 'textes', 'horsEchelle', 'ombres', 'ombresHors', 'anneaux']) c[k] += inv.charte[k] || 0;
      for (const [v, n] of Object.entries(inv.charte.taillesHors || {})) c.taillesHors[v] = (c.taillesHors[v] || 0) + n;
      for (const cle of ['bordesPar', 'horsEchellePar', 'ombresHorsPar']) for (const [v, n] of Object.entries(inv.charte[cle] || {})) c[cle][v] = (c[cle][v] || 0) + n;
    }
    for (const [prop, p] of Object.entries(inv.proprietes)) {
      const q = out.proprietes[prop] || (out.proprietes[prop] = { valeurs: {}, hors: {}, verifiable: false });
      if (p.verifiable) q.verifiable = true;
      for (const [v, n] of Object.entries(p.valeurs || {})) q.valeurs[v] = (q.valeurs[v] || 0) + n;
      for (const v of p.hors || []) q.hors[v] = true;
    }
  }
  for (const q of Object.values(out.proprietes)) {
    q.distinctes = Object.keys(q.valeurs).length;
    q.hors = Object.keys(q.hors).sort();
    q.occurrences = Object.values(q.valeurs).reduce((s, n) => s + n, 0);
    q.occurrencesHors = q.hors.reduce((s, v) => s + (q.valeurs[v] || 0), 0);
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ dans la page
const RACINES = ['#top', '#subnav', '#view', '#tabs', '#rail', 'dialog.sheet[open]', '.tv', '#app'];

function outilsCouleur() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1;
  const g2 = cv.getContext('2d', { willReadFrequently: true });
  const cache = new Map();
  const rgba = (c) => {
    if (cache.has(c)) return cache.get(c);
    let out = null;
    const m = String(c).match(/^rgba?\(([^)]+)\)/);
    if (m) { const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); out = [v[0], v[1], v[2], v.length > 3 ? v[3] : 1]; }
    else if (c && c !== 'transparent' && g2) {
      const a = /\/\s*([\d.]+)(%?)\s*\)$/.exec(String(c)); const alpha = a ? Number(a[1]) / (a[2] ? 100 : 1) : 1;
      if (alpha <= 0) out = [0, 0, 0, 0];
      else {
        g2.clearRect(0, 0, 1, 1); g2.fillStyle = '#000'; g2.fillStyle = String(c).replace(/\s*\/\s*[\d.]+%?\s*\)$/, ')'); g2.fillRect(0, 0, 1, 1);
        const d = g2.getImageData(0, 0, 1, 1).data; out = [d[0], d[1], d[2], alpha];
      }
    }
    cache.set(c, out);
    return out;
  };
  return { rgba };
}

function elementsVisibles(sels) {
  const vus = new Set();
  const out = [];
  for (const s of sels) {
    for (const root of document.querySelectorAll(s)) {
      if (root.hidden) continue;
      for (const el of [root, ...root.querySelectorAll('*')]) {
        if (vus.has(el)) continue;
        vus.add(el);
        if (el.closest('[hidden], script, style, template, svg defs')) continue;
        if (!el.getClientRects().length) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility !== 'visible' || cs.display === 'none') continue;
        out.push([el, cs]);
      }
    }
  }
  return out;
}

const texteDirect = (el) => Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());

/** Valeurs des variables CSS du thème (sur <html>), résolues : couleurs, longueurs, ombres, familles, durées. */
function jetons(rgba) {
  const root = document.documentElement;
  const noms = new Set();
  const cs = getComputedStyle(root);
  for (let i = 0; i < cs.length; i++) if (cs[i].startsWith('--')) noms.add(cs[i]);
  if (!noms.size) {
    for (const sh of Array.from(document.styleSheets)) {
      let rules = [];
      try { rules = Array.from(sh.cssRules); } catch (e) { continue; }
      const pile = [...rules];
      while (pile.length) {
        const r = pile.pop();
        if (r.cssRules) pile.push(...Array.from(r.cssRules));
        if (r.style) for (let i = 0; i < r.style.length; i++) if (r.style[i].startsWith('--')) noms.add(r.style[i]);
      }
    }
  }
  const sonde = document.createElement('div');
  sonde.style.cssText = 'position:absolute;visibility:hidden;left:-9999px;top:0;color:rgb(1, 2, 3);width:7.25px;';
  root.appendChild(sonde);
  const t = { couleurs: new Set(), longueurs: new Set(), ombres: new Set(), familles: new Set(), durees: new Set(), noms: noms.size };
  for (const n of noms) {
    const brut = cs.getPropertyValue(n).trim();
    if (!brut) continue;
    sonde.style.color = `var(${n})`;
    const c = getComputedStyle(sonde).color;
    if (c !== 'rgb(1, 2, 3)') t.couleurs.add(hexDe(rgba(c)));
    sonde.style.color = 'rgb(1, 2, 3)';
    sonde.style.width = `var(${n})`;
    const w = getComputedStyle(sonde).width;
    if (w !== '7.25px' && /px$/.test(w)) t.longueurs.add(normLongueur(w));
    sonde.style.width = '7.25px';
    sonde.style.boxShadow = `var(${n})`;
    const sh = getComputedStyle(sonde).boxShadow;
    if (sh && sh !== 'none') t.ombres.add(sh);
    sonde.style.boxShadow = '';
    if (/^["']?[A-Za-z]/.test(brut) && /,|serif|sans|mono|["']/.test(brut)) {
      sonde.style.fontFamily = `var(${n})`;
      t.familles.add(getComputedStyle(sonde).fontFamily.split(',')[0].replace(/["']/g, '').trim());
      sonde.style.fontFamily = '';
    }
    if (/^\s*calc\(|^[\d.]+m?s$/.test(brut) || /ms\b|\ds\b/.test(brut)) {
      sonde.style.transitionDuration = `var(${n})`;
      const d = getComputedStyle(sonde).transitionDuration;
      if (d && d !== '0s') t.durees.add(d);
      sonde.style.transitionDuration = '';
    }
  }
  sonde.remove();
  return t;
}

/** Inventaire des valeurs calculées des éléments visibles de l'écran (voir en tête). */
export function inventaireStyle(sels = RACINES) {
  const { rgba } = outilsCouleur();
  // animations figées par la capture (transition: none !important) : levées le temps du relevé des durées
  const figees = Array.from(document.querySelectorAll('style')).filter((s) => s.textContent.includes('caret-color: transparent !important'));
  for (const s of figees) s.disabled = true;
  const P = {};
  const add = (prop, v) => { if (v === '' || v == null) return; const p = P[prop] || (P[prop] = {}); p[v] = (p[v] || 0) + 1; };
  // aperçus d'un autre thème (Atelier, choix du thème, fiche aux couleurs d'un personnage : élément « theme-x » dans la
  // page) : leurs valeurs viennent des jetons de cet autre thème, pas de ceux de la page ; comptés à part
  // 4.0 (apparences-a) : aussi les aperçus posés par attributs (vignettes et aperçu de Réglages → Apparence : un élément
  // [data-apparence] dont l'apparence ou le mode n'est pas celui de la page)
  const racine = document.documentElement.dataset;
  const autreApparence = (el) => { const a = el.closest('[data-apparence]'); return !!a && a !== document.documentElement && (a.dataset.apparence !== racine.apparence || (a.dataset.mode || racine.mode) !== racine.mode); };
  const autreTheme = (el) => { const t = el.closest('[class*="theme-"]'); return (!!t && t !== document.documentElement && t !== document.body) || autreApparence(el); };
  const tous = elementsVisibles(sels);
  const els = tous.filter(([el]) => !autreTheme(el));
  const cotes = ['Top', 'Right', 'Bottom', 'Left'];
  // mesures de la charte (premium-composants) : éléments bordés, textes hors échelle, ombres hors élévations
  const charte = { elements: els.length, bordes: 0, textes: 0, horsEchelle: 0, ombres: 0, ombresHors: 0, anneaux: 0, taillesHors: {}, bordesPar: {}, horsEchellePar: {}, ombresHorsPar: {} };
  // une ombre calculée « couleur Xpx Ypx flou étalement [inset] » par couche : anneau si toutes ses couches ont X = Y = flou = 0
  const anneau = (v) => String(v).split(/,(?![^(]*\))/).every((couche) => {
    const l = couche.replace(/[a-z]+\([^)]*\)/gi, ' ').match(/-?[\d.]+px/g) || [];
    return l.length >= 3 && l.slice(0, 3).every((x) => parseFloat(x) === 0);
  });
  // une élévation se reconnaît à sa géométrie (décalages, flous, étalements de chaque couche), pas à sa couleur : la teinte
  // de l'ombre suit le neutre de l'apparence (un aperçu d'une autre apparence garde la même élévation)
  const geometrie = (v) => String(v).split(/,(?![^(]*\))/).map((c) => (c.replace(/[a-z]+\([^)]*\)/gi, ' ').match(/-?[\d.]+px|inset/g) || []).join(' ')).join(' | ');
  const elevations = new Set();
  {
    const sonde = document.createElement('div');
    sonde.style.cssText = 'position:absolute;visibility:hidden;left:-9999px;top:0;';
    document.body.appendChild(sonde);
    for (const n of ['--e-1', '--e-2', '--e-3']) {
      sonde.style.boxShadow = `var(${n})`;
      const v = getComputedStyle(sonde).boxShadow;
      if (v && v !== 'none') elevations.add(geometrie(v));
    }
    sonde.remove();
  }
  const nomCourt = (el) => `${el.tagName.toLowerCase()}${el.classList.length ? '.' + el.classList[0] : ''}`;
  for (const [el, cs] of els) {
    // un élément transparent (case à cocher d'un sélecteur segmenté, posée sous son libellé) ne se voit pas
    if (Number(cs.opacity) === 0) charte.elements--;
    else if (cotes.some((c) => parseFloat(cs[`border${c}Width`]) > 0 && cs[`border${c}Style`] !== 'none' && (rgba(cs[`border${c}Color`]) || [0, 0, 0, 0])[3] > 0)) {
      charte.bordes++;
      const k = nomCourt(el);
      charte.bordesPar[k] = (charte.bordesPar[k] || 0) + 1;
    }
    if (cs.boxShadow && cs.boxShadow !== 'none') {
      charte.ombres++;
      if (!elevations.has(geometrie(cs.boxShadow))) {
        charte.ombresHors++; const k = nomCourt(el); charte.ombresHorsPar[k] = (charte.ombresHorsPar[k] || 0) + 1;
        if (anneau(cs.boxShadow)) charte.anneaux++;
      }
    }
    if (texteDirect(el)) {
      charte.textes++;
      if (!surEchelle(cs.fontSize)) {
        charte.horsEchelle++; const v = normLongueur(cs.fontSize); charte.taillesHors[v] = (charte.taillesHors[v] || 0) + 1;
        const k = `${nomCourt(el)} ${v}`; charte.horsEchellePar[k] = (charte.horsEchellePar[k] || 0) + 1;
      }
    }
    if (texteDirect(el)) {
      const px = parseFloat(cs.fontSize) || 16;
      add('font-size', normLongueur(cs.fontSize));
      add('font-family', cs.fontFamily.split(',')[0].replace(/["']/g, '').trim());
      add('font-weight', cs.fontWeight);
      add('line-height', cs.lineHeight === 'normal' ? 'normal' : String(Math.round((parseFloat(cs.lineHeight) / px) * 100) / 100));
      add('color', hexDe(rgba(cs.color)));
      if (cs.letterSpacing !== 'normal' && parseFloat(cs.letterSpacing) !== 0) add('letter-spacing', normLongueur(cs.letterSpacing));
    }
    const bg = rgba(cs.backgroundColor);
    if (bg && bg[3] > 0) add('background-color', hexDe(bg));
    for (const c of cotes) {
      const w = parseFloat(cs[`border${c}Width`]);
      const bc = rgba(cs[`border${c}Color`]);
      // une bordure transparente (réserve de place pour un état) n'est ni une épaisseur ni une couleur visibles
      if (w > 0 && cs[`border${c}Style`] !== 'none' && bc && bc[3] > 0) { add('border-width', normLongueur(`${w}px`)); add('border-color', hexDe(bc)); }
      const m = cs[`margin${c}`]; if (m && parseFloat(m) !== 0) add('margin', normLongueur(m));
      const pd = cs[`padding${c}`]; if (pd && parseFloat(pd) !== 0) add('padding', normLongueur(pd));
    }
    if (cs.borderRadius && !/^0px( 0px)*$/.test(cs.borderRadius)) add('border-radius', normLongueur(cs.borderRadius));
    if (cs.boxShadow && cs.boxShadow !== 'none') add('box-shadow', cs.boxShadow.length > 120 ? cs.boxShadow.slice(0, 117) + '…' : cs.boxShadow);
    if (/flex|grid/.test(cs.display)) {
      for (const g of [cs.rowGap, cs.columnGap]) if (g && g !== 'normal' && parseFloat(g) !== 0) add('gap', normLongueur(g));
    }
    if (cs.transitionDuration && cs.transitionDuration !== '0s') for (const d of cs.transitionDuration.split(/,\s*/)) if (d !== '0s') add('transition-duration', d);
  }
  const t = jetons(rgba);
  for (const s of figees) s.disabled = false;
  const reference = {
    // épaisseurs de bordure : aucun thème n'en fait des jetons (1 px partout) ; comptées, jamais dites « hors jetons »
    'font-size': t.longueurs, color: t.couleurs, 'background-color': t.couleurs, 'border-color': t.couleurs,
    'border-radius': t.longueurs, 'box-shadow': t.ombres, margin: t.longueurs, padding: t.longueurs, gap: t.longueurs, 'font-family': t.familles,
    'transition-duration': t.durees,
  };
  const proprietes = {};
  // une couleur d'un jeton rendue translucide (#284d83/30 %) vient du jeton : même teinte, autre opacité
  const teintes = new Set([...t.couleurs].map((c) => c.split('/')[0]));
  const COULEURS = new Set(['color', 'background-color', 'border-color']);
  for (const [prop, valeurs] of Object.entries(P)) {
    const ref = reference[prop];
    // un rayon « 8px 8px 0px 0px » est fait de jetons si chacune de ses longueurs en est un
    // un rond (50 %) ou une pilule (rayon de 99 px et plus) sont des formes, pas des valeurs à mettre en jetons
    const rayonOk = (x) => x === '0px' || x === '50%' || parseFloat(x) >= 99 || ref.has(x);
    const dansJetons = (v) => (prop === 'border-radius' ? v.split(/\s+/).every(rayonOk) : ref.has(v) || (COULEURS.has(prop) && teintes.has(v.split('/')[0])));
    const hors = ref && ref.size ? Object.keys(valeurs).filter((v) => !dansJetons(v)) : [];
    proprietes[prop] = { valeurs, distinctes: Object.keys(valeurs).length, hors, verifiable: !!(ref && ref.size) };
  }
  // les 40 sources de bordure les plus fréquentes suffisent pour retrouver d'où elles viennent
  for (const cle of ['bordesPar', 'horsEchellePar', 'ombresHorsPar']) charte[cle] = Object.fromEntries(Object.entries(charte[cle]).sort((a, b) => b[1] - a[1]).slice(0, 40));
  return { elements: els.length, autresThemes: tous.length - els.length, jetons: t.noms, proprietes, charte };
}

/** Fond effectif uni sous un élément ([r, g, b] opaque), ou null (image, dégradé, fond inconnu). */
function fondDe(el, rgba) {
  const grain = (img) => !img.replace(/url\("data:image\/svg\+xml[^"]*feTurbulence[^"]*"\)/g, '').replace(/[\s,]/g, '');
  const couches = [];
  for (let e = el; e; e = e.parentElement) {
    const cs = getComputedStyle(e);
    if (cs.backgroundImage && cs.backgroundImage !== 'none' && !grain(cs.backgroundImage)) return null;
    const c = rgba(cs.backgroundColor);
    if (c && c[3] > 0) { couches.push(c); if (c[3] >= 1) break; }
  }
  if (!couches.length || couches[couches.length - 1][3] < 1) return null;
  const sur = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  return couches.reduceRight((acc, c) => (acc ? sur(c, acc) : c), null);
}

/** Chaque texte visible mesuré en APCA (et en WCAG 2) contre son fond uni ; avertissement seulement. */
export function auditApca(sels = RACINES) {
  const { rgba } = outilsCouleur();
  const sur = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3]));
  const SECONDAIRE = '.hint, .muted, .small, small, figcaption, time, .meta, .sub, .c-sc, .pill, .chip, .badge, .tag, label, legend, th';
  const res = { mesures: 0, sansFond: 0, sous: { 75: 0, 60: 0, 45: 0, 30: 0 }, insuffisants: 0, aaMaisApcaFaible: 0, pires: [] };
  for (const [el, cs] of elementsVisibles(sels)) {
    if (!texteDirect(el) || el.closest(':disabled, [aria-disabled="true"], [inert], .sr')) continue;
    if (Number(cs.opacity) < 0.95) continue;
    let estompe = false;
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) if (Number(getComputedStyle(e).opacity) < 0.95) { estompe = true; break; }
    if (estompe) continue;
    const fg = rgba(cs.color);
    const bg = fondDe(el, rgba);
    if (!fg || !bg) { res.sansFond++; continue; }
    const txt = sur(fg, bg);
    const lc = apcaLc(txt, bg);
    const k = wcagRatio(txt, bg);
    const px = parseFloat(cs.fontSize) || 16;
    const need = seuilApca(px, Number(cs.fontWeight) || 400, !!el.closest(SECONDAIRE));
    res.mesures++;
    const a = Math.abs(lc);
    for (const s of [75, 60, 45, 30]) if (a < s) res.sous[s]++;
    if (a < need) {
      res.insuffisants++;
      const big = px >= 24 || (px >= 18.66 && Number(cs.fontWeight) >= 700);
      if (k >= (big ? 3 : 4.5)) res.aaMaisApcaFaible++;
      res.pires.push({ lc: Math.round(lc * 10) / 10, seuil: need, wcag: Math.round(k * 100) / 100, px: Math.round(px * 10) / 10, graisse: cs.fontWeight,
        el: `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}`,
        texte: el.textContent.trim().replace(/\s+/g, ' ').slice(0, 40) });
    }
  }
  res.pires.sort((x, y) => Math.abs(x.lc) - Math.abs(y.lc));
  res.pires = res.pires.slice(0, 10);
  return res;
}

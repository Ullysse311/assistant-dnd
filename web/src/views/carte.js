/* Carte collaborative : image envoyée (fichier) + entrée map ; repères (entrées pin enfants : x, y entre 0 et 1, lien
   vers une fiche lieu), chemins parcourus (pin avec data.path), zones (pin avec data.r). Les repères et zones du MJ
   naissent cachés (visibilité gm, revealed false) et se révèlent d'un geste (visibilité group : tout le monde est
   prévenu). Zoom et déplacement au doigt, à la souris, aux boutons et au clavier ; liste des repères à côté.
   2.0 (chantier D) : carte quadrillée dessinée (donjon, grotte, région en hexagones, ou grille calée sur une image),
   générateur à graine, éditeur (pinceaux, pièces, étiquettes, symboles, gomme, annuler/refaire), brouillard de
   découverte filtré par le serveur, export PNG, copie hors ligne, pose des repères au clavier ou par formulaire.
   2.2 (chantier « combat ») : plateau de jeu en mode « Voir » (jetons, règle, gabarits, lien avec le combat) :
   _carte-board.js, projeté pour chacun par le serveur.
   2.4 (lot 3, M5) : carte de région vivante (routes des expéditions, groupe, dangers, journal des cases) : _carte-region.js. */
import { isGm, canCreate, head, skel, errBox, emptyBox, byline, assetUrl, uploadFile, imageSize, MAX_MB, refreshEntries, patchData, confirmPublish, visPill,
  WIKI_TYPES, datalist, findByTitle, entryHref } from './_mj.js';
import { esc, ls } from '../core/util.js';
import { syncState } from '../core/api.js';
import { sheet } from '../core/dom.js';
import { P } from '../core/icons.js';
import { app } from '../core/app.js';
import { installStage, stStyle, stZoom, stReset, stFocus, stFit, stPoint, stJustHandled, stPan, stKeepVisible, stRelief, stSetRelief } from './_carte-stage.js';
// 3.1 (carte vivante : VP8, VP29, VP31, VP32, VP33) : lecteur des effets après chaque rendu, teinte du monde, relief
import * as FX from '../core/carte-fx/index.js';
import { decodeSight } from '../../../shared/vision.js';
import { cellulesVuesD } from './_carte-veil.js';
import { modelOf, mapStats } from './_carte-modele.js';
// 4.0 (poids-2) : moteur de dessin demandé dès l'arrivée de la vue (l'écran s'affiche, la carte le rejoint), éditeur
// (pinceaux, générateurs, lieux) chargé au geste qui l'ouvre : la vue reste sous son plafond de poids
import { moteurCarte, chargerMoteurCarte } from './_carte-moteur-pont.js';
import { ED, LX, GEN, chargerEditeur, editeurPret, attendreEditeur } from './_carte-editeur-pont.js';
import * as BD from './_carte-board.js';
import * as RG from './_carte-region.js';
import * as DJ from './_carte-donjon.js';
import * as AT from './_carte-atlas.js'; // 3.1 (lot 6, MJ5) : atlas à plusieurs niveaux
import { projectMapData, decodeMap, cellName, cellAt, cellCenter, isFogged, hasGrid, UNKNOWN, HEX, SQ, FEAT, featMask, SYMBOLS, HEX_TERRAINS, publicImageOf, palOf, stepCell, rleEncode } from '../../../shared/mapdata.js';
import { moduleOn } from '../core/modules.js';
import { alleger } from '../core/alleger.js'; // 3.2 (SV8) : images allégées
// 4.0 (plans-lieux) : plans de bâtiments (mobilier, sols, étages) et import Universal VTT
import { MOBILIER } from '../../../shared/plan.js';
import * as PLX from './_carte-plan-ed.js';
// 4.0 (cartes-v4) : encre de l'apparence, habillage (cartouche, rose, légende) posé sur le cadre de la carte
import { encreActive, surChangementEncre } from './_carte-encre.js';
// 4.0 (immersion-cartes) : vie des cartes (météo, heure, feux, eau, fumées)
import { vieCartes } from './_carte-vie-pont.js';
import { modeVieAppareil } from '../core/vie-cartes.js';
import { lumiereCourante } from '../core/lumiere.js';
import { varsEncre } from '../../../shared/encres.js';
import { getLang } from '../core/i18n.js';
import * as PL from './_carte-plein.js'; // 4.0 (cartes-v4-2) : carte plein cadre
import * as LV from './_lieu-entrer.js'; // 4.0 (lieux-ville) : lieux notables d'une ville, « Entrer »

// 4.0 (poids-2) : le moteur de dessin part dès que la vue arrive (il la rejoint un instant après son premier rendu)
chargerMoteurCarte();

// icônes des outils (24 × 24, trait, dessins originaux)
Object.assign(P, {
  ctWall: 'M3 5h18v14H3zM3 10h18M3 15h18M9 5v5M15 10v5M9 15v4',
  ctFloor: 'M4 4h16v16H4zM4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16',
  ctDoor: 'M6 21V4h12v17M3 21h18M14 12.5h.01',
  ctWater: 'M3 9c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 15c2-2 4-2 6 0s4 2 6 0 4-2 6 0',
  ctRough: 'M4 17.5a1.8 1.8 0 1 0 3.6 0 1.8 1.8 0 0 0-3.6 0M9.5 12a2.4 2.4 0 1 0 4.8 0 2.4 2.4 0 0 0-4.8 0M15.5 18a1.8 1.8 0 1 0 3.6 0 1.8 1.8 0 0 0-3.6 0M14.5 7a1.4 1.4 0 1 0 2.8 0 1.4 1.4 0 0 0-2.8 0',
  ctStairs: 'M3 20h5v-5h5v-5h5V5h3',
  ctRoom: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  ctErase: 'M16 3l5 5-11 11H5l-2-2L16 3zM10 19h11M8 11l5 5',
  ctRedo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  ctFog: 'M7 18a4 4 0 0 1-.5-8 6 6 0 0 1 11.5 1.5A3.5 3.5 0 0 1 17.5 18zM4 21h16',
  ctArea: 'M4 4h16v16H4zM9 12a3 3 0 1 0 6 0 3 3 0 0 0-6 0',
  ctRoad: 'M8 3L5 21M16 3l3 18M12 4v3M12 10.5v3M12 17v3',
  ctVillage: 'M3 20v-7l5-4 5 4v7zM13 20v-5l4-3 4 3v5M7 20v-3h2v3',
  ctKbd: 'M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M7 14h10',
  ctLabel: 'M4 7V5h16v2M12 5v14M9 19h6',
  ctSelect: 'M5 3l13 8-5.5 1.6L16 19l-2.6 1.4-3.4-6.5L5 18z',
  ctHex: 'M7.5 4h9l4.5 8-4.5 8h-9L3 12z',
  // 4.0 (plans-lieux) : outils du bâtiment
  plWall: 'M4 4v16M4 12h16M20 4v16',
  plDoor: 'M3 20h4V5h10v15h4M7 5l6 2v13M11 13h.01',
  plRoom: 'M4 4h16v16H4zM4 12h6M14 12h6',
  plItem: 'M4 10h16v4H4zM6 14v6M18 14v6M8 10V6h8v4',
  plSol: 'M3 9l9-5 9 5-9 5zM3 14l9 5 9-5',
  plErase: 'M16 3l5 5-11 11H5l-2-2L16 3zM3 21h18',
  plRot: 'M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5',
  plStairs: 'M3 20h5v-5h5v-5h5V5h3M3 16l13-13',
});

const mapsKey = (ctx) => ctx.path('/entries?type=map&limit=50&full=1');
const pinsKey = (ctx, id) => ctx.path(`/entries?type=pin&parent=${encodeURIComponent(id)}&limit=500&full=1`);
const placesKey = (ctx) => ctx.path(`/entries?type=${WIKI_TYPES}&limit=300&sort=title`);
const linkableKey = (ctx) => ctx.path(`/entries?type=${WIKI_TYPES},rumor&limit=300&sort=title`); // repère posé depuis le journal d'une case (2.4)
const kindOf = (p) => (Array.isArray(p.data?.path) && p.data.path.length > 1 ? 'path' : Number(p.data?.r) > 0 ? 'zone' : 'pin');
const hiddenPin = (p) => p.visibility !== 'group';
const pct = (v) => `${(Math.min(1, Math.max(0, Number(v) || 0)) * 100).toFixed(3)}%`;
/** Auteur de la carte ou MJ : voit toute la carte et peut la dessiner (le serveur applique la même règle). */
const fullView = (ctx, map) => !!map && (map.mine || isGm(ctx));
const canDraw = (ctx, map) => fullView(ctx, map) && map.canWrite !== false && canCreate(ctx);

// ------------------------------------------------------------ copie hors ligne (projection reçue, effacée à la déconnexion)
// La clé suit le préfixe des brouillons (gdg.draft:<utilisateur>:) : core/app.js l'efface à la déconnexion et à
// l'expiration de la session (appareil partagé). Jamais d'image : seulement la data déjà reçue.
const offKey = (ctx) => (ctx.me?.id && ctx.cid ? `gdg.draft:${ctx.me.id}:${ctx.cid}:carte-copie` : null);
const savedCopies = new Set();
function saveOffline(ctx, maps, pinsByMap) {
  const k = offKey(ctx);
  if (!k) return;
  const sig = `${k}|${maps.map((m) => `${m.id}:${m.version}`).join(',')}|${Object.values(pinsByMap).map((l) => l.length).join(',')}`;
  if (savedCopies.has(sig)) return;
  savedCopies.add(sig);
  try {
    let json = JSON.stringify({ at: new Date().toISOString(), maps, pins: pinsByMap });
    if (json.length > 1_500_000) json = JSON.stringify({ at: new Date().toISOString(), maps: maps.slice(0, 1), pins: {} });
    localStorage.setItem(k, json);
  } catch (e) { /* stockage plein : pas de copie */ }
}
const loadOffline = (ctx) => { const k = offKey(ctx); return k ? ls.get(k, null) : null; };

/** 4.0 (poids-2) : geste qui a besoin de l'éditeur : il l'attend (parti dès le doigt posé) ; échec : message clair,
 *  rien d'autre ne change. */
const avecEditeur = (fn) => async (...args) => ((await chargerEditeur()) ? fn(...args) : undefined);

function currentMap(ctx, maps) {
  // une adresse #/c/…/carte/<id> (lien, notification) choisit la carte, même si une autre était ouverte
  if (ctx.route.id && ctx.route.id !== ctx.ui.routeId) { ctx.ui.routeId = ctx.route.id; ctx.ui.mapId = ctx.route.id; ctx.ui.ct = ''; ctx.ui.cell = null; ctx.ui.sel = null; }
  const id = ctx.ui.mapId || ctx.route.id;
  return maps.find((m) => m.id === id) || maps[0] || null;
}

// ------------------------------------------------------------ modèle affiché
const LAST_REV = new Map(); // carte → dernière révélation vue (fondu des cases qui viennent d'être révélées)
const RECENT = new Map();
/** { m, view, editing, image } : ce que la scène dessine pour cette personne. */
function shown(ctx, map) {
  const ed = ctx.ui.ct ? ED.peekEditor(map.id) : null;
  const full = fullView(ctx, map);
  if (ctx.ui.ct === 'draw' && ctx.ui.calib && full) {
    // calage en cours : la grille réglée est dessinée en direct sur l'image (ou le parchemin)
    const m = ED.calibModel(ctx.ui.calib, ed?.m || null);
    m.fogOn = false;
    return { m, view: 'full', editing: true, image: map.data?.image || null };
  }
  if (ed) {
    if (ctx.ui.asPlayers && ctx.ui.ct === 'fog') {
      const pd = projectMapData(ED.dataOf(ed));
      let m = null; try { m = decodeMap(pd); } catch (e) { m = null; }
      return { m, view: 'player', editing: true, image: pd.image || null };
    }
    return { m: ed.m, view: 'full', editing: true, image: ed.m.image };
  }
  let m = modelOf(map);
  let image = map.data?.image || null;
  if (full && ctx.ui.asPlayers && m) {
    const pd = projectMapData(map.data);
    try { m = decodeMap(pd); } catch (e) { m = null; }
    image = pd.image || null;
  }
  const view = full && !ctx.ui.asPlayers ? 'full' : 'player';
  if (m && view === 'player' && m.fogOn) {
    const prev = LAST_REV.get(map.id);
    if (prev && prev.length === m.rev.length && prev !== m.rev) {
      const cells = [];
      for (let i = 0; i < m.n; i++) if (m.rev[i] === 'r' && prev[i] !== 'r') cells.push(i);
      if (cells.length) {
        const id = Date.now().toString(36);
        RECENT.set(map.id, { id, cells });
        setTimeout(() => { if (RECENT.get(map.id)?.id === id) { RECENT.delete(map.id); app.render(); } }, 950); // 3.1 : le brouillard se dissipe en volutes
      }
    }
    LAST_REV.set(map.id, m.rev);
  }
  return { m, view, editing: false, image };
}

/** À la première ouverture d'une carte sous brouillard, la vue se cadre sur ce qui est révélé (le reste n'est que brume). */
const FITTED = new Set();
function fitRevealed(map, m) {
  if (FITTED.has(map.id)) return;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, n = 0;
  for (let i = 0; i < m.n; i++) {
    if (m.rev[i] !== 'r' || m.cells[i] === UNKNOWN) continue;
    const [x, y] = cellCenter(m, i);
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); n++;
  }
  FITTED.add(map.id);
  if (!n || n === m.n) return;
  const pad = m.cell * 1.5;
  requestAnimationFrame(() => { if (!stFit(`map-${map.id}`, (x0 - pad) / m.width, (y0 - pad) / m.height, (x1 + pad) / m.width, (y1 + pad) / m.height)) FITTED.delete(map.id); });
}

function activeTool(ctx, m) {
  if (!ctx.ui.ct || !m) return null;
  return ED.toolDef(m, ctx.ui.ct, ctx.ui.tool || ED.defaultTool(m, ctx.ui.ct));
}

// ------------------------------------------------------------ scène
function stage(ctx, map, pins, s, bd = null, rg = null, dj = null) {
  const { th } = ctx;
  const id = `map-${map.id}`;
  const m = s.m;
  const W = m ? m.width : Number(map.data?.width) || 1200, H = m ? m.height : Number(map.data?.height) || 900;
  const ratio = H / W;
  const mode = ctx.ui.mode || '';
  const draft = ctx.ui.draft || [];
  const sel = ctx.ui.sel;
  const tool = activeTool(ctx, m);
  // élément choisi avec « Sélectionner » : encadré sur la carte
  const ed = s.editing && ctx.ui.ct === 'draw' ? ED.peekEditor(map.id) : null;
  const picked = ed ? ED.selection(ed) : null;
  // salle ouverte dans « Salles et pièges » (mode « Voir », MJ) : encadrée de la même façon
  const pick = picked ? (picked.t === 'label' ? { box: ED.labelBox(m, picked.item) } : { cells: picked.cells }) : !ctx.ui.ct && dj ? DJ.pickOf(ctx, map, m) : null;
  const imgSrc = s.image ? assetUrl(ctx, s.image) : '';
  const img = imgSrc ? `<img class="mj-map-img" src="${esc(imgSrc)}" alt="" draggable="false" data-a="map-tap" decoding="async">` : '';
  let grid = '';
  const relief = stRelief(id);
  // 4.0 (immersion-cartes) : vie de la carte (pas dans l'éditeur, pas sur une image importée) : calque fixe dans le
  // SVG, calque animé sous les jetons ; le lecteur qui n'est pas MJ ne voit vivre que les cases que le serveur lui montre
  const vieOk = !!m && !ctx.ui.ct && !imgSrc && !map.data?.image;
  const gmVue = bd ? !!bd.canEdit && !ctx.ui.asPlayers : s.view === 'full';
  const vus = vieOk && !gmVue && bd?.b?.vision?.on && bd.b.sight ? decodeSight(bd.b.sight, m.n) : null;
  const VM = vieOk ? vieCartes() : null;
  const VIE = VM ? VM.preparerVie(m, { lumiere: lumiereCourante(), board: bd?.b || null, vus, sight: bd?.b?.sight || '', mode: modeVieAppareil() }) : null;
  // 4.0 (poids-2) : moteur de dessin pas encore arrivé : le cadre (proportions du modèle) attend, vide, le dessin
  const M = m ? moteurCarte() : null;
  if (M) {
    grid = M.mapSvg(m, {
      vie: VIE ? VIE.svg : null,
      key: `v-${map.id}`, view: s.view, overlay: !!imgSrc || !!map.data?.image, showGm: s.view === 'full',
      relief: relief && !imgSrc && !map.data?.image, sol: bd?.b?.sol || '', doors: ctx.ui.ct ? null : bd?.b?.doors || null,
      sel: ctx.ui.cell ?? null, cursor: tool && tool.kind !== 'select' && ctx.ui.kc ? cellAt(m, ctx.ui.kc[0] * m.width, ctx.ui.kc[1] * m.height) : null,
      preview: ctx.ui.preview || null, recent: s.view === 'player' ? RECENT.get(map.id) : null, pick,
      attrs: 'data-a="map-tap" aria-hidden="true" focusable="false"', t: ctx.t, lang: getLang(), region: rg?.r || null, board: bd?.b || null, // 4.0.2 : échelle commune avec la règle (shared/echelle.js ; monde : échelle du monde tant que la carte de région n'est pas activée)
    });
  } else if (!m && !imgSrc) {
    grid = `<svg class="mj-map-img mj-map-blank" viewBox="0 0 100 ${Math.round(100 * ratio)}" preserveAspectRatio="none" data-a="map-tap" aria-hidden="true"><defs><pattern id="mj-grid" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" fill="none" stroke="currentColor" stroke-width=".25" opacity=".35"/></pattern></defs><rect width="100%" height="100%" fill="url(#mj-grid)"/></svg>`;
  }
  const legacy = `<svg class="mj-map-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    ${pins.filter((p) => kindOf(p) === 'zone').map((p) => `<ellipse class="mj-zone${hiddenPin(p) ? ' hid' : ''}${p.id === sel ? ' sel' : ''}" cx="${(p.data.x * 100).toFixed(2)}" cy="${(p.data.y * 100).toFixed(2)}" rx="${(p.data.r * 100).toFixed(2)}" ry="${(p.data.r * 100 / ratio).toFixed(2)}" vector-effect="non-scaling-stroke"/>`).join('')}
    ${pins.filter((p) => kindOf(p) === 'path').map((p) => `<polyline class="mj-path${hiddenPin(p) ? ' hid' : ''}${p.id === sel ? ' sel' : ''}" points="${p.data.path.map(([x, y]) => `${(x * 100).toFixed(2)},${(y * 100).toFixed(2)}`).join(' ')}" vector-effect="non-scaling-stroke"/>`).join('')}
    ${draft.length ? `<polyline class="mj-path draft" points="${draft.map(([x, y]) => `${(x * 100).toFixed(2)},${(y * 100).toFixed(2)}`).join(' ')}" vector-effect="non-scaling-stroke"/>` : ''}
  </svg>`;
  const markers = pins.map((p) => {
    const k = kindOf(p);
    const x = k === 'path' ? p.data.path[p.data.path.length - 1][0] : p.data.x;
    const y = k === 'path' ? p.data.path[p.data.path.length - 1][1] : p.data.y;
    // 4.0 (cartes-v4-2) : un repère qui mène à une carte de l'atlas se dessine (blason, tour, porte, globe) à l'encre, nom dessous
    const rep = k === 'pin' ? AT.repereDessine(ctx, p) : null;
    const lieu = !rep && k === 'pin' && LV.estLieu(p);
    const corps = rep ? `${rep.svg}<span class="at-rep-nom" aria-hidden="true">${esc(p.title)}</span>` : lieu ? LV.pictoLieu(ctx, p.data.lieu) : ctx.icon(k === 'path' ? 'mjRoute' : k === 'zone' ? 'mjZone' : 'pin');
    return `<button type="button" class="mj-pin mj-pin-${k}${rep ? ` at-repere at-repere-${rep.niveau}` : ''}${lieu ? ' lv-repere' : ''}${hiddenPin(p) ? ' hid' : ''}${p.id === sel ? ' sel' : ''}" style="left:${pct(x)};top:${pct(y)}" data-a="map-pin" data-id="${esc(p.id)}" aria-label="${esc(p.title)}${hiddenPin(p) ? ` (${th(p.visibility === 'gm' ? 'mj.map.hiddenShort' : 'vis.private')})` : ''}" title="${esc(p.title)}">${corps}${hiddenPin(p) ? `<i class="mj-pin-hid">${ctx.icon('eyeoff')}</i>` : ''}</button>`;
  }).join('');
  const draftDots = draft.map(([x, y], i) => `<span class="mj-dot-draft" style="left:${pct(x)};top:${pct(y)}" aria-hidden="true">${i + 1}</span>`).join('');
  const aiming = !!(mode || tool);
  const kc = aiming && ctx.ui.kc ? `<span class="ct-kcur" style="left:${pct(ctx.ui.kc[0])};top:${pct(ctx.ui.kc[1])}" aria-hidden="true"></span>${outilBord(tool) && m ? bordVise(ctx, m) : ''}` : '';
  const cls = tool ? ` tool-${tool.kind === 'tap' ? 'tap' : tool.kind === 'select' ? 'select' : 'paint'}` : !ctx.ui.ct && bd && (ctx.ui.bt === 'ruler' || ctx.ui.bt === 'tpl') ? ' tool-paint' : '';
  // 3.1 : teinte du moment du monde (au-dessus de la carte, sous les jetons) ; lecteur des effets après le rendu
  // 4.0 (immersion-cartes) : sur une carte dessinée, la vie de la carte remplace la teinte (la nuit tombe dehors, pas
  // dans les pièces) ; une image importée garde la teinte
  const tint = m && !ctx.ui.ct && !vieOk ? FX.teinteHtml() : '';
  const hote = VIE && VIE.mode === 'anime' && VIE.effets.length ? VM.hoteVie(id) : '';
  if (m && bd?.b && !ctx.ui.ct) setTimeout(() => brancherFx(ctx, id, m, bd), 0);
  if (VM) setTimeout(() => {
    const racine = document.querySelector(`.ct-pz[data-ct="${CSS.escape(id)}"]`);
    const calque = racine?.querySelector(':scope > .mj-pz-layer') || null;
    VM.brancherVie({ cle: id, hote: hote ? calque?.querySelector(':scope > .cvie-hote') : null, prep: VIE, m, vus, calque, cadre: racine, relief: !!relief,
      ref: () => calque?.querySelector(':scope > svg.ct-svg'), encre: encreActive(), surLent: () => app.render() });
  }, 0);
  // 4.0 (cartes-v4-2) : en plein cadre, le cadre prend l'écran et le calque, à la proportion de la carte, s'y centre
  const plein = PL.pleinActif();
  const cadre = plein ? `--c42-ar:${(W / H).toFixed(4)}` : `aspect-ratio:${W} / ${H};width:min(100%, calc(var(--ct-h, 72vh) * ${(W / H).toFixed(4)}))`;
  return `<div class="mj-map-stage${mode ? ' mode-' + mode : ''}" data-key="stage-${esc(map.id)}${plein ? '-plein' : ''}">
    <div class="ct-pz mj-pz-map${cls}${plein ? ' c42-libre' : ''}"${relief ? ' data-relief="1"' : ''}${m && !M ? ' aria-busy="true"' : ''} data-ct="${esc(id)}" tabindex="0" data-keys="ct" role="application" aria-roledescription="${th('mj.map.roledesc')}" aria-label="${th('mj.map.stageLabel', { title: map.title })}" aria-describedby="ct-desc" style="${cadre}">
      <div class="mj-pz-layer" style="${stStyle(id)}${m && !imgSrc ? ';' + varsEncre(encreActive()) : ''}">${img}${grid}${tint}${hote}${!ctx.ui.ct && rg ? RG.layerHtml(ctx, map, m, rg) : ''}${legacy}${markers}${!ctx.ui.ct && bd ? BD.layerHtml(ctx, map, m, bd) : ''}${draftDots}${kc}</div>
      ${m && !imgSrc && !map.data?.image ? habillage(ctx, map, m, s) : ''}
    </div></div>`;
}

/** 4.0 (cartes-v4) : cartouche, rose et légende posés sur le cadre (repliables, choix gardé sur cet appareil). */
const HAB_CLE = 'grimoire.carte.habillage';
const habReplie = () => { try { return globalThis.localStorage?.getItem(HAB_CLE) === 'replie'; } catch { return false; } };
let encreSuivie = false;
function habillage(ctx, map, m, s) {
  if (!encreSuivie) { encreSuivie = true; surChangementEncre(() => app.render()); }
  const M = moteurCarte();
  if (!M) return ''; // 4.0 (poids-2) : posé avec le dessin, quand le moteur arrive
  const { habillageHtml, varsVille } = M;
  const e = encreActive();
  return habillageHtml(m, e, { titre: map.title, t: ctx.t, lang: getLang(), replie: habReplie(), showGm: s.view === 'full', vars: varsEncre(e) + (m.ville ? ';' + varsVille(e) : '') });
}

/**
 * 3.1 : branche le lecteur de la carte vivante sur le plateau affiché (effets de sorts découpés aux cases que ce lecteur
 * voit, déplacements case par case, gabarits qui se déploient). Le MJ voit tout, sauf s'il « voit comme les joueurs ».
 */
function brancherFx(ctx, id, m, bd) {
  const racine = document.querySelector(`.ct-pz[data-ct="${CSS.escape(id)}"]`);
  if (!racine || !bd?.b) return;
  const b = bd.b;
  const gm = !!bd.canEdit && !ctx.ui.asPlayers;
  const sight = b.vision?.on && b.sight ? decodeSight(b.sight, m.n) : null;
  FX.apresRendu({
    cle: id, racine, m, board: b, gm, sight, vu: gm ? '' : cellulesVuesD(m, b, false),
    ref: () => racine.querySelector(':scope > .mj-pz-layer > svg.ct-svg'),
    jeton: (tid) => racine.querySelector(`.ct-tok[data-tok="${CSS.escape(tid)}"]`),
    unite: () => FX.uniteCalque(racine, m),
  });
}

/** Description pour les lecteurs d'écran (taille, part révélée). */
function describe(ctx, map, s) {
  const m = s.m;
  if (!m) return `<p id="ct-desc" class="sr" data-key="desc">${ctx.th('mj.map.stageLabel', { title: map.title })}</p>`;
  const st = mapStats(m, s.view);
  return `<p id="ct-desc" class="sr" data-key="desc">${ctx.th(m.kind === 'hex' ? (palOf(m) === 'terrain' ? 'cartes.desc.hex' : 'cartes.desc.hexd') : 'cartes.desc.sq', { cols: m.cols, rows: m.rows })}${m.fogOn ? ' ' + ctx.th(m.kind === 'hex' ? 'q2.map.descFogHex' : 'cartes.desc.fog', { shown: st.shown, total: st.total }) : ''} ${ctx.th('a11y.map.desc')}</p>`; // 3.2 (lot 10, UX9) : la carte au clavier
}

// ------------------------------------------------------------ barres d'outils
function legacyBar(ctx, map, offline = false, boardTools = '') {
  const { th, icon } = ctx;
  const mode = ctx.ui.mode || '';
  const id = `map-${map.id}`;
  const can = !offline && canCreate(ctx) && (map.visibility === 'group' || map.mine);
  const modeBtn = (m, ic, key) => `<button type="button" class="btn sm${mode === m ? ' primary' : ''}" aria-pressed="${mode === m}" data-a="map-mode" data-m="${m}">${icon(ic)}<span>${th(key)}</span></button>`;
  return `<div class="row between mj-map-bar" data-key="bar">${zoomTools(ctx, id)}${boardTools}
    ${can ? `<div class="row">${modeBtn('pin', 'pin', 'mj.map.addPin')}${modeBtn('path', 'mjRoute', 'mj.map.addPath')}${isGm(ctx) ? modeBtn('zone', 'mjZone', 'mj.map.addZone') : ''}</div>` : ''}</div>
    ${mode ? `<div class="banner mj-map-hint" role="status" data-key="hint">${icon('pin')}<span class="grow">${th('mj.map.hint.' + mode)} ${th('cartes.kbd')}</span>${mode === 'path' ? `<button type="button" class="btn sm" data-a="map-kc-apply">${icon('plus')}<span>${th('cartes.pos.here')}</span></button><button type="button" class="btn sm primary" data-a="map-path-done"${(ctx.ui.draft || []).length < 2 ? ' disabled' : ''}>${icon('check')}<span>${th('mj.map.finishPath')}</span></button>` : `<button type="button" class="btn sm" data-a="map-pos-form">${icon('ctKbd')}<span>${th('cartes.pos.form')}</span></button>`}<button type="button" class="btn sm ghost" data-a="map-mode" data-m="">${th('ui.cancel')}</button></div>` : ''}`;
}
function zoomTools(ctx, id) {
  const b = (op, ic, key) => `<button type="button" class="iconbtn bordered" data-a="mj-pz" data-pz-id="${esc(id)}" data-op="${op}" aria-label="${ctx.th(key)}" title="${ctx.th(key)}">${ctx.icon(ic)}</button>`;
  // 3.1 (VP33) : plateau en relief (facultatif au PC, coupé au départ au téléphone) ; le même bouton ramène la vue de dessus
  const on = stRelief(id);
  const relief = `<button type="button" class="iconbtn bordered cv-relief-btn" data-a="ct-relief" data-pz-id="${esc(id)}" aria-pressed="${on}" aria-label="${ctx.th(on ? 'cv.relief.off' : 'cv.relief.on')}" title="${ctx.th(on ? 'cv.relief.off' : 'cv.relief.on')}">${ctx.icon('cvRelief')}</button>`;
  return `<div class="mj-pz-tools" role="group" aria-label="${ctx.th('mj.zoom.tools')}">${b('in', 'mjZoomIn', 'mj.zoom.in')}${b('out', 'mjZoomOut', 'mj.zoom.out')}${b('reset', 'mjFit', 'mj.zoom.reset')}${relief}${PL.boutonsZoom(ctx, PL.pleinActif(), !!ctx.ui.ct)}</div>`;
}
const TOOL_ICON = { 'p-wall': 'plWall', 'p-door': 'plDoor', 'p-room': 'plRoom', 'p-item': 'plItem', 'p-sol': 'plSol', 'p-erase': 'plErase', select: 'ctSelect', floor: 'ctFloor', wall: 'ctWall', door: 'ctDoor', water: 'ctWater', rough: 'ctRough', stairs: 'ctStairs', room: 'ctRoom', label: 'ctLabel', symbol: 'star', erase: 'ctErase', road: 'ctRoad', village: 'ctVillage', reveal: 'eye', hide: 'eyeoff', area: 'ctArea' };
const T_NAME = { p: 'plain', f: 'forest', h: 'hills', m: 'mountain', w: 'water', s: 'swamp', _: 'none', '?': 'unknown' };
const C_NAME = { '#': 'rock', '.': 'floor', '+': 'door', '~': 'water', '%': 'rough', '>': 'stairs', _: 'empty', '?': 'unknown' };
/** « Difficult Terrain » est un terme de jeu : il suit le réglage du joueur (anglais, ou anglais puis français). */
const roughName = (ctx) => esc(ctx.termText('Difficult Terrain', 'Terrain difficile'));
/** « Toute la salle » (souterrain), « hexagone et voisins » ou « case et voisines » (extérieur) : suffixe de la clé. */
const areaKey = (m, base) => `${base}.${palOf(m) === 'terrain' ? (m.kind === 'hex' ? 'hex' : 'sqt') : 'sq'}`;
/** Nom de ce qui est peint sur une case (toute palette), en texte simple ; codeName : échappé. */
const codeText = (ctx, m, ch) => (ch === UNKNOWN ? ctx.t('cartes.t.unknown') : ch === SQ.rough ? ctx.termText('Difficult Terrain', 'Terrain difficile') : T_NAME[ch] && ch !== '_' ? ctx.t('cartes.t.' + T_NAME[ch]) : ch === '_' ? ctx.t(palOf(m) === 'terrain' ? 'cartes.t.none' : 'cartes.c.empty') : ctx.t('cartes.c.' + (C_NAME[ch] || 'unknown')));
const codeName = (ctx, m, ch) => esc(codeText(ctx, m, ch));
const toolLabel = (ctx, m, t) => (t.plan ? ctx.th('plan.tool.' + t.plan) : t.terrain ? ctx.th('cartes.t.' + t.terrain) : t.id === 'rough' ? roughName(ctx) : t.id === 'area' ? ctx.th(areaKey(m, 'cartes.tool.area')) : ctx.th('cartes.tool.' + t.id));
/** Raccourcis : V sélectionner, E gomme, 1 à 9 les autres outils dans l'ordre affiché. */
function toolKeys(list) {
  const out = {};
  let n = 0;
  for (const t of list) out[t.id] = t.id === 'select' ? 'V' : t.id === 'erase' ? 'E' : n < 9 ? String(++n) : '';
  return out;
}
function toolBtn(ctx, m, t, cur, key) {
  const sw = t.terrain ? `<span class="ct-sw" style="background:var(--ct-t-${t.code})" aria-hidden="true"></span>` : ctx.icon(TOOL_ICON[t.id] || 'brush');
  const label = toolLabel(ctx, m, t);
  return `<button type="button" class="ct-tool" data-a="ct-tool" data-t="${t.id}" aria-pressed="${cur === t.id}"${key ? ` aria-keyshortcuts="${key}" title="${label} (${key})"` : ''}>${sw}<span>${label}</span></button>`;
}
function saveStatus(ctx, ed) {
  if (!ed) return '';
  if (ed.err) return `<span class="ct-status bad" role="alert">${ctx.th('cartes.status.error', { msg: ed.err })}</span>`;
  const k = ed.saving ? 'saving' : ed.dirty ? 'dirty' : ed.savedAt ? 'saved' : '';
  return `<span class="ct-status" aria-live="polite">${k ? ctx.th('cartes.status.' + k) : ''}</span>`;
}
/** Annuler / Rétablir : toujours à portée (au-dessus des outils, au téléphone juste sous la carte). */
function historyBtns(ctx, ed) {
  const { th, icon } = ctx;
  const lb = ED.historyLabels(ed);
  const tip = (k, l, key) => `${th(k)}${l ? ` : ${esc(l)}` : ''} (${key})`;
  return `<div class="ct-hist" role="group" aria-label="${th('cartes.history')}"><button type="button" class="btn sm" data-a="ct-undo" aria-keyshortcuts="Control+Z" title="${tip('cartes.undo', lb.undo, 'Ctrl+Z')}"${ed?.undo.length ? '' : ' disabled'}>${icon('undo')}<span>${th('cartes.undo')}</span></button><button type="button" class="btn sm" data-a="ct-redo" aria-keyshortcuts="Control+Y" title="${tip('cartes.redo', lb.redo, 'Ctrl+Y')}"${ed?.redo.length ? '' : ' disabled'}>${icon('ctRedo')}<span>${th('cartes.redo')}</span></button>${saveStatus(ctx, ed)}</div>`;
}
/** Carte de l'élément sélectionné : nom, modifier, secret, supprimer (un seul élément, annulable). */
function selCard(ctx, map, ed) {
  const sel = ED.selection(ed);
  if (!sel) return '';
  const { th, icon } = ctx;
  const m = ed.m;
  let name = '';
  if (sel.t === 'label') name = th('cartes.sel.labelName', { text: sel.item.text });
  else if (sel.t === 'symbol') name = th('cartes.sym.' + sel.item.s);
  else if (sel.t === 'room') name = th('cartes.sel.roomN', { n: ed.sel.k + 1 });
  else if (sel.t === 'pitem') name = PLX.itemName(ctx, sel.item);
  else name = th('cartes.sel.zoneOf', { what: codeText(ctx, m, sel.code), n: sel.cells.length });
  const where = sel.cell >= 0 ? ` · ${th(m.kind === 'hex' ? 'cartes.cell.hex' : 'cartes.cell.sq', { name: cellName(m, sel.cell) })}` : '';
  const item = sel.t === 'label' || sel.t === 'symbol' || sel.t === 'pitem';
  const secret = item ? `<button type="button" class="btn sm${sel.item.gm ? ' primary' : ''}" data-a="ct-sel-secret" aria-pressed="${!!sel.item.gm}" title="${th('cartes.secretHint')}">${icon(sel.item.gm ? 'eyeoff' : 'eye')}<span>${th('cartes.sel.secretOn')}</span></button>` : '';
  return `<div class="card inner ct-selcard" data-key="sel-${sel.t}" role="region" aria-label="${th('cartes.sel.title')}" aria-live="polite">
    <div class="ct-selhead"><span><span class="pill line">${th('cartes.sel.' + sel.t)}</span> <b>${name}</b><span class="small muted">${where}</span></span><button type="button" class="iconbtn sm" data-a="ct-sel-close" aria-label="${th('cartes.sel.close')}" title="${th('cartes.sel.close')} (Esc)">${icon('x')}</button></div>
    <div class="row ct-selacts">${item ? `<button type="button" class="btn sm" data-a="ct-sel-edit">${icon('edit')}<span>${th('cartes.sel.edit')}</span></button>` : ''}${sel.t === 'pitem' ? PLX.itemActs(ctx, sel.item) : ''}${secret}<button type="button" class="btn sm danger" data-a="ct-sel-del" aria-keyshortcuts="Delete" title="${th('cartes.sel.delete')} (${th('cartes.key.del')})">${icon('trash')}<span>${th('cartes.sel.delete')}</span></button></div>
    <p class="hint small">${th(sel.t === 'label' ? 'cartes.sel.hintLabel' : sel.t === 'pitem' ? 'plan.sel.hint' : 'cartes.sel.hint')}</p></div>`;
}
function editorBar(ctx, map) {
  const { th, icon } = ctx;
  const ed = ED.peekEditor(map.id);
  const m = ed?.m;
  const ct = ctx.ui.ct;
  const calib = ct === 'draw' && (ctx.ui.calib || !m);
  if (calib) return calibPanel(ctx, map, ed);
  const curId = ctx.ui.tool || ED.defaultTool(m, ct);
  const tool = ED.toolDef(m, ct, curId);
  const list = ED.toolsFor(m, ct, ctx.ui.pal);
  const keys = toolKeys(list);
  const tools = list.map((t) => toolBtn(ctx, m, t, curId, keys[t.id])).join('');
  const seg = (name, act, opts, cur, legend) => `<fieldset class="ct-seg"><legend class="sr">${legend}</legend><div class="seg" role="radiogroup" aria-label="${legend}">${opts.map(([v, l]) => `<label><input type="radio" name="${name}" value="${v}" data-a="${act}"${String(cur) === String(v) ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div></fieldset>`;
  const pal = ct === 'draw' ? seg('ct-pal', 'ct-pal', [['dungeon', th('cartes.pal.dungeon')], ['terrain', th('cartes.pal.terrain')], ...(m.kind === 'square' ? [['plan', th('plan.pal')]] : [])], ED.palette(m, ctx.ui.pal), th('cartes.pal')) : '';
  const brush = tool?.kind === 'paint' ? seg('ct-brush', 'ct-brush', [1, 2, 3].map((b) => [b, th('cartes.brush.' + b)]), ctx.ui.brush || 1, th('cartes.brush')) : '';
  const erase = tool?.id === 'erase' ? seg('ct-erase', 'ct-erase', [['items', th('cartes.erase.items')], ['cells', th('cartes.erase.cells')]], ctx.ui.erase || 'items', th('cartes.erase')) : '';
  const sym = tool?.id === 'symbol' ? `<div class="ct-symrow"><label for="ct-sym">${th('cartes.sym.pick')}</label><select id="ct-sym" data-a="ct-sym">${SYMBOLS.map((x) => `<option value="${x}"${(ctx.ui.sym || 'star') === x ? ' selected' : ''}>${th('cartes.sym.' + x)}</option>`).join('')}</select>
    <label class="check"><input type="checkbox" data-a="ct-symgm"${ctx.ui.symGm ? ' checked' : ''}><span>${th('cartes.secret')}</span></label></div>` : '';
  let extra = '';
  if (ct === 'draw') {
    extra = `${!m.image ? `<button type="button" class="btn sm" data-a="ct-regen">${icon('dice')}<span>${th('cartes.generate')}</span></button>` : ''}
      ${m.image || !m.gen ? `<button type="button" class="btn sm" data-a="ct-calib">${icon('grid')}<span>${th('cartes.grid')}</span></button>` : ''}
      <button type="button" class="btn sm" data-a="ct-convert">${icon(m.kind === 'hex' ? 'ctFloor' : 'ctHex')}<span>${th(m.kind === 'hex' ? 'cartes.conv.toSq' : 'cartes.conv.toHex')}</span></button>`;
  } else {
    extra = m.fogOn ? `<button type="button" class="btn sm" data-a="ct-fog-all" data-on="1">${icon('eye')}<span>${th('cartes.fog.all')}</span></button>
      <button type="button" class="btn sm" data-a="ct-fog-all" data-on="0">${icon('eyeoff')}<span>${th('cartes.fog.none')}</span></button>
      <label class="check"><input type="checkbox" data-a="ct-asplayers"${ctx.ui.asPlayers ? ' checked' : ''}><span>${th('cartes.fog.asPlayers')}</span></label>
      ${map.visibility === 'group' && isGm(ctx) ? ((n) => `<button type="button" class="btn sm primary" data-a="ct-announce"${n ? '' : ' disabled'}>${icon('mjBell')}<span>${th(m.kind === 'hex' ? 'q2.map.announceHex' : 'cartes.fog.announce', { n })}</span></button>`)(ED.unannounced(ed)) : ''}
      <button type="button" class="btn sm ghost" data-a="ct-fog-toggle" data-on="0">${th('cartes.fog.off')}</button>`
      : `<button type="button" class="btn sm primary" data-a="ct-fog-toggle" data-on="1">${icon('ctFog')}<span>${th('cartes.fog.on')}</span></button>`;
  }
  const hintKey = ct === 'fog' ? (m.fogOn ? areaKey(m, 'cartes.fog.hint') : 'cartes.fog.offHint')
    : tool?.plan ? 'plan.hint.' + tool.plan
    : tool?.id === 'select' ? 'cartes.hint.select' : tool?.id === 'erase' ? (ctx.ui.erase === 'cells' ? 'cartes.hint.eraseCells' : 'cartes.hint.eraseItems') : tool?.kind === 'drag' ? 'cartes.hint.room' : tool?.kind === 'tap' ? 'cartes.hint.tap' : 'cartes.draw.hint';
  const showTools = !(ct === 'fog' && !m.fogOn);
  return `<section class="card inner ct-bar" data-key="ctbar-${ct}" aria-label="${th(ct === 'fog' ? 'cartes.mode.fog' : 'cartes.mode.draw')}">
    ${historyBtns(ctx, ed)}
    ${ct === 'draw' ? selCard(ctx, map, ed) : ''}
    ${pal}${showTools ? `<div class="ct-tools" role="toolbar" aria-label="${th('cartes.tools')}" data-key="tools-${ct}">${tools}</div>` : ''}
    ${showTools && (brush || erase || sym || tool?.plan) ? `<div class="ct-opts" data-key="opts">${erase}${PLX.toolOpts(ctx, tool)}${outilBord(tool) ? bordOpts(ctx) : ''}${brush}${sym}</div>` : ''}
    <div class="ct-more" data-key="more">${extra}${ct === 'draw' && ED.palette(m, ctx.ui.pal) === 'plan' ? PLX.etageBtns(ctx, map, ed) : ''}</div>
    <p class="hint small ct-kbd" data-key="hint">${th(hintKey)}${outilBord(tool) && m.kind === 'square' ? ` ${th('fc.bord.aide')}` : ''} <span class="ct-keys">${th(ct === 'draw' ? 'cartes.kbd2' : 'cartes.kbd')}</span></p></section>`;
}
/** Calage d'une grille sur l'image (ou sur le parchemin) : réglages en direct. */
function calibPanel(ctx, map, ed) {
  const { th, icon } = ctx;
  const c = ctx.ui.calib || ED.defaultCalib('hex', Number(map.data?.width) || 1200, Number(map.data?.height) || 900, !map.data?.image);
  const seg = (name, opts, cur) => `<div class="seg">${opts.map(([v, l]) => `<label><input type="radio" name="${name}" value="${v}" data-a="ct-calib-set" data-k="${name}"${String(v) === String(cur) ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
  const range = (k, min, max, step, val) => `<div class="field"><label for="ct-c-${k}">${th(k === 'cell' && c.kind === 'hex' ? 'q2.map.calibCellHex' : 'cartes.calib.' + k)} <b>${Math.round(val)}</b></label><input id="ct-c-${k}" type="range" min="${min}" max="${max}" step="${step}" value="${val}" data-bind="calib-${k}"></div>`;
  return `<section class="card inner ct-bar" data-key="ctbar-calib" aria-label="${th('cartes.calib.title')}">
    <h2 class="mj-h3">${icon('grid')} ${th('cartes.calib.title')}</h2><p class="hint small">${th(c.kind === 'hex' ? 'q2.map.calibHintHex' : 'cartes.calib.hint')}</p>
    <div class="ct-calib">
      <fieldset class="field"><legend>${th('cartes.calib.kind')}</legend>${seg('kind', [['hex', th('cartes.grid.hex')], ['square', th('cartes.grid.square')]], c.kind)}</fieldset>
      ${c.kind === 'hex' ? `<fieldset class="field"><legend>${th('cartes.gen.orient')}</legend>${seg('orient', [['flat', th('cartes.orient.flat')], ['pointy', th('cartes.orient.pointy')]], c.orient)}</fieldset>` : '<div></div>'}
      ${range('cell', 6, Math.max(60, Math.round(Math.min(c.w, c.h) / 3)), 0.5, c.cell)}
      <div class="field"><label for="ct-c-cellnum">${th('cartes.calib.cellExact')}</label><input id="ct-c-cellnum" type="number" min="4" max="2000" step="0.1" value="${c.cell}" data-bind="calib-cell"></div>
      ${range('ox', -Math.round(c.cell * 2), Math.round(c.cell * 2), 0.5, c.ox)}
      ${range('oy', -Math.round(c.cell * 2), Math.round(c.cell * 2), 0.5, c.oy)}
    </div>
    <div class="row"><button type="button" class="btn primary" data-a="ct-calib-apply">${icon('check')}<span>${th('cartes.calib.apply')}</span></button>
      ${ed?.m ? `<button type="button" class="btn ghost" data-a="ct-calib-cancel">${th('ui.cancel')}</button><button type="button" class="btn ghost" data-a="ct-calib-remove">${icon('trash')}<span>${th('cartes.calib.remove')}</span></button>` : `<button type="button" class="btn ghost" data-a="ct-mode" data-m="">${th('ui.cancel')}</button>`}</div></section>`;
}
function modeSwitch(ctx, map, s) {
  if (!canDraw(ctx, map)) return '';
  const { th, icon } = ctx;
  const cur = ctx.ui.ct || '';
  const b = (m, ic, key, dis) => `<button type="button" class="btn sm${cur === m ? ' primary' : ''}" aria-pressed="${cur === m}" data-a="ct-mode" data-m="${m}"${dis ? ' disabled' : ''}>${icon(ic)}<span>${th(key)}</span></button>`;
  return `<div class="row ct-modes" role="group" aria-label="${th('cartes.modes')}" data-key="ctmodes">${b('', 'eye', 'cartes.mode.view')}${b('draw', 'brush', 'cartes.mode.draw')}${b('fog', 'ctFog', 'cartes.mode.fog', !s.m && !ED.peekEditor(map.id))}</div>`;
}

// ------------------------------------------------------------ panneau latéral
function legend(ctx, m) {
  const { th } = ctx;
  const sw = (cls, svg = '') => `<span class="ct-sw" style="background:var(${cls})" aria-hidden="true">${svg}</span>`;
  // les deux palettes peuvent se côtoyer (entrée de donjon dans une région) : la légende montre ce que la carte contient
  const ter = palOf(m) === 'terrain' || /[pfhmws]/.test(m.cells);
  const dun = palOf(m) === 'dungeon' || /[.+~%>]/.test(m.cells);
  const items = [];
  if (ter) items.push(...HEX_TERRAINS.map((t) => `<li>${sw('--ct-t-' + HEX[t])}${th('cartes.t.' + t)}</li>`), `<li>${sw('--ct-paper', '<svg viewBox="0 0 26 22"><path d="M3 11h20" stroke="var(--ct-road)" stroke-width="3" stroke-dasharray="6 2"/></svg>')}${th('cartes.tool.road')}</li>`, `<li>${sw('--ct-paper', '<svg viewBox="0 0 26 22"><path d="M8 16v-5l5-4 5 4v5z" fill="var(--ct-floor)" stroke="var(--ct-ink)" stroke-width="1.4"/></svg>')}${th('cartes.tool.village')}</li>`);
  if (dun) {
    items.push(...[['--ct-floor', 'floor'], ['--ct-rock', 'rock'], ['--ct-water', 'water']].map(([v, k]) => `<li>${sw(v)}${th('cartes.c.' + k)}</li>`), `<li>${sw('--ct-floor', '<svg viewBox="0 0 26 22"><rect x="5" y="8" width="16" height="6" fill="var(--ct-floor)" stroke="var(--ct-ink)" stroke-width="1.4"/></svg>')}${th('cartes.c.door')}</li>`,
      `<li>${sw('--ct-floor', '<svg viewBox="0 0 26 22"><path d="M6 6h14M7 9.5h12M8 13h10M9 16.5h8" stroke="var(--ct-ink)" stroke-width="1.4"/></svg>')}${th('cartes.c.stairs')}</li>`,
      `<li>${sw('--ct-floor', '<svg viewBox="0 0 26 22"><circle cx="8" cy="13" r="2" fill="var(--ct-hatch)"/><circle cx="15" cy="8" r="2.4" fill="var(--ct-hatch)"/><circle cx="18" cy="15" r="1.8" fill="var(--ct-hatch)"/></svg>')}${roughName(ctx)}</li>`);
  }
  return `<details class="ct-legend-box" data-key="legend"><summary>${th('cartes.legend')}</summary><ul class="ct-legend">${items.join('')}</ul></details>`;
}
function cellPanel(ctx, map, s, bd = null, rg = null, pins = [], dj = null) {
  const m = s.m, i = ctx.ui.cell;
  if (!m || i == null || i < 0 || i >= m.n) return '';
  const { th, icon } = ctx;
  const ch = m.cells[i];
  const name = cellName(m, i);
  const what = codeName(ctx, m, ch);
  const f = m.feat && m.feat.length === m.n ? featMask(m.feat[i]) : 0;
  const extra = [f & FEAT.road ? th('cartes.tool.road') : '', f & FEAT.village ? th('cartes.tool.village') : ''].filter(Boolean);
  const syms = (m.symbols || []).filter((x) => x.i === i && (s.view === 'full' || !x.gm)).map((x) => th('cartes.sym.' + x.s));
  const ed = ED.peekEditor(map.id);
  const gmTools = s.view === 'full' && canDraw(ctx, map) && m.fogOn ? `<div class="row"><span class="pill line">${icon(m.rev[i] === 'r' ? 'eye' : 'eyeoff')}${th(m.rev[i] === 'r' ? 'cartes.cell.shown' : 'cartes.cell.hidden')}</span>
      <button type="button" class="btn sm" data-a="ct-cell-rev" data-on="${m.rev[i] === 'r' ? 0 : 1}">${th(m.kind === 'hex' ? (m.rev[i] === 'r' ? 'q2.map.hideHex' : 'q2.map.revealHex') : m.rev[i] === 'r' ? 'cartes.cell.hide' : 'cartes.cell.reveal')}</button></div>` : '';
  const note = s.view === 'full' && canDraw(ctx, map) ? `<form data-form="ct-note" class="form"><div class="field full"><label for="ct-note">${th('cartes.cell.note')}</label><textarea id="ct-note" name="note" rows="3" maxlength="2000">${esc((ed ? ed.m : m).notes?.[i] || '')}</textarea></div><div class="row end"><button type="submit" class="btn sm">${icon('check')}<span>${th('cartes.cell.noteSave')}</span></button></div></form>` : '';
  return `<div class="card inner ct-cell" data-key="cell-${i}" aria-live="polite"><div class="row between"><b>${th(m.kind === 'hex' ? 'cartes.cell.hex' : 'cartes.cell.sq', { name })}</b><button type="button" class="iconbtn sm" data-a="ct-cell-close" aria-label="${th('ui.close')}">${icon('x')}</button></div>
    <p class="small">${what}${extra.length ? ' · ' + esc(extra.join(' · ')) : ''}${syms.length ? ' · ' + esc(syms.join(', ')) : ''}</p>${!ctx.ui.ct && rg ? RG.cellHtml(ctx, map, m, rg, i, pins) : ''}${!ctx.ui.ct && dj && s.view === 'full' ? DJ.cellHtml(ctx, map, m, dj, i) : ''}${!ctx.ui.ct && bd?.canEdit && bd.b ? `<div class="row"><button type="button" class="btn sm" data-a="ct-cell-tok">${icon('plus')}<span>${th('plateau.addHere')}</span></button></div>${BD.cellVision(ctx, map, m, bd, i)}` : ''}${PLX.cellItems(ctx, m, i, allMaps(ctx))}${gmTools}${note}</div>`;
}
function labelsList(ctx, map, s) {
  const m = s.m;
  if (!m) return '';
  const list = (m.labels || []).filter((l) => (s.view === 'full' || !l.gm) && !(m.cells[cellAt(m, l.x, l.y)] === UNKNOWN));
  if (!list.length) return '';
  return `<details class="ct-labels-box" data-key="labels"><summary>${ctx.th('cartes.labels')} (${list.length})</summary><ul class="list">${list.slice(0, 80).map((l) => `<li><button type="button" class="mj-linkbtn" data-a="ct-label-focus" data-x="${l.x}" data-y="${l.y}">${ctx.icon('ctLabel')} ${esc(l.text)}${l.gm ? ` <span class="small muted">(${ctx.th('cartes.secret')})</span>` : ''}</button></li>`).join('')}</ul></details>`;
}
function side(ctx, map, pins, places, s, bd = null, rg = null, dj = null) {
  const { th, icon } = ctx;
  const sel = pins.find((p) => p.id === ctx.ui.sel);
  const gm = isGm(ctx);
  const list = pins.length ? `<ul class="list mj-pin-list">${pins.map((p) => `<li data-key="pl-${esc(p.id)}"${p.id === ctx.ui.sel ? ' class="on"' : ''}><button type="button" class="mj-linkbtn" data-a="map-focus" data-id="${esc(p.id)}"><span class="t">${icon(kindOf(p) === 'path' ? 'mjRoute' : kindOf(p) === 'zone' ? 'mjZone' : 'pin')} ${esc(p.title)}</span><span class="s">${hiddenPin(p) ? `${icon('eyeoff')} ${th(p.visibility === 'gm' ? 'mj.map.hidden' : 'vis.private')}` : esc(p.ownerName || '')}</span></button></li>`).join('')}</ul>`
    : `<p class="muted small">${th('mj.map.noPins')}</p>`;
  let detail = '';
  if (sel) {
    const linked = sel.data?.entryId ? places.find((x) => x.id === sel.data.entryId) : null;
    detail = `<div class="card inner mj-pin-detail" data-key="det-${esc(sel.id)}" aria-live="polite"><div class="row between"><b>${esc(sel.title)}</b>${visPill(ctx, sel)}</div>
      ${sel.body ? `<div class="prose small">${ctx.md(sel.body)}</div>` : ''}
      ${linked ? `<p class="small">${icon('link')} <a href="${esc(entryHref(ctx, linked.id))}">${esc(linked.title)}</a></p>` : ''}${AT.pinHtml(ctx, sel)}${LV.boutonEntrer(ctx, sel)}
      ${byline(ctx, sel, { verb: sel.revealedAt && gm ? 'revealed' : 'by' })}
      <div class="row end">${sel.mine && hiddenPin(sel) ? `<button type="button" class="btn sm primary" data-a="map-reveal" data-id="${esc(sel.id)}">${icon('eye')}<span>${th(gm ? 'mj.map.reveal' : 'mj.publish.ok')}</span></button>` : ''}
        ${sel.mine && gm && !sel.data?.entryId ? `<button type="button" class="btn sm" data-a="lieu-pin" data-id="${esc(sel.id)}">${icon('home')}<span>${th('lieu.pin')}</span></button>` : ''}
        ${sel.mine && !hiddenPin(sel) && gm ? `<button type="button" class="btn sm ghost" data-a="map-hide" data-id="${esc(sel.id)}">${icon('eyeoff')}<span>${th('mj.map.hide')}</span></button>` : ''}
        ${sel.mine ? `<button type="button" class="iconbtn sm" data-a="map-pin-del" data-id="${esc(sel.id)}" aria-label="${th('mj.map.deletePin', { title: sel.title })}">${icon('trash')}</button>` : ''}</div></div>`;
  }
  return `<aside class="mj-map-side" data-key="side" aria-labelledby="map-side-h">${!ctx.ui.ct && rg ? RG.panel(ctx, map, s.m, rg) : ''}${!ctx.ui.ct && dj && s.view === 'full' ? DJ.panel(ctx, map, s.m, dj) : ''}${!ctx.ui.ct && bd ? BD.panel(ctx, map, s.m, bd) : ''}${cellPanel(ctx, map, s, bd, rg, pins, dj)}${s.m ? legend(ctx, s.m) : ''}${labelsList(ctx, map, s)}<h2 id="map-side-h" class="mj-h3">${th('mj.map.pins', { n: pins.length })}</h2>${detail}${list}</aside>`;
}

// ------------------------------------------------------------ enregistrement de l'éditeur
const hooks = (ctx, map) => ({
  patch: (body) => ctx.api.patch(ctx.path(`/entries/${map.id}`), body, { queue: false, label: 'note' }),
  upload: (file, vis) => uploadFile(ctx, file, vis),
  del: (id) => ctx.api.del(ctx.path(`/assets/${encodeURIComponent(id)}`), { queue: false }),
  mapsKeyPatch: (res) => ctx.store.patch(mapsKey(ctx), (d) => (d ? { ...d, items: (d.items || []).map((x) => (x.id === res.id ? res : x)) } : d)),
  assetUrl: (id) => assetUrl(ctx, id),
});
const findMap = (ctx, id) => (ctx.store.get(mapsKey(ctx))?.items || []).find((x) => x.id === id);
const findPin = (ctx, id) => { const m = currentMap(ctx, ctx.store.get(mapsKey(ctx))?.items || []); return m ? (ctx.store.get(pinsKey(ctx, m.id))?.items || []).find((x) => x.id === id) : null; };
const curMap = (ctx) => currentMap(ctx, ctx.store.get(mapsKey(ctx))?.items || []);
const allMaps = (ctx) => ctx.store.get(mapsKey(ctx))?.items || [];

function scheduleSave(ctx, mapId, delay = 900) {
  const ed = ED.peekEditor(mapId);
  if (!ed) return;
  ed.dirty = true; ed.err = '';
  clearTimeout(ed.timer);
  ed.timer = setTimeout(() => saveNow(ctx, mapId), delay);
  ctx.render();
}
async function saveNow(ctx, mapId) {
  const ed = ED.peekEditor(mapId);
  const map = findMap(ctx, mapId);
  if (!ed || !map) return;
  clearTimeout(ed.timer); ed.timer = null;
  try {
    await ED.saveEditor(ed, map, hooks(ctx, map));
  } catch (e) {
    ctx.toast(ctx.t('cartes.status.error', { msg: e.message }), { type: 'error' });
  }
  if (ed.dirty && !ed.saving && !ed.err) scheduleSave(ctx, mapId, 300);
  app.render();
}
/**
 * Enregistre tout de suite ce qui attend. L'éditeur (et son historique « annuler ») reste en mémoire quand on repasse
 * en « Voir » ou qu'on change de carte : revenir au dessin permet encore d'annuler (2.2 ; avant, tout était oublié).
 */
async function flushEditor(ctx, mapId) {
  const ed = ED.peekEditor(mapId);
  if (!ed) return;
  if (ed.dirty || ed.timer) await saveNow(ctx, mapId);
}
/** Annuler (dir < 0) ou rétablir (dir > 0) la dernière action sur cette carte : dessin ou repère. */
async function historyStep(ctx, map, dir) {
  const ed = ED.peekEditor(map.id);
  if (!ed) return;
  const label = dir < 0 ? ED.historyLabels(ed).undo : ED.historyLabels(ed).redo;
  const r = dir < 0 ? ED.undo(ed) : ED.redo(ed);
  if (!r) return;
  if (r === true) scheduleSave(ctx, map.id, 400);
  else {
    ctx.render();
    try { await ed.pending; } catch (e) { ctx.toast(e.message, { type: 'error' }); }
    refreshEntries(ctx);
  }
  ctx.announce?.(ctx.t(dir < 0 ? 'cartes.undone' : 'cartes.redone', { what: label || ctx.t('cartes.history.draw') }));
  ctx.render();
  suivreLieux(ctx, map, ed);
}
/**
 * 4.0 (lieux-ville) : les repères des lieux notables suivent la génération de la ville (relance, annulation, rétablissement) :
 * mêmes réglages, mêmes lieux (le générateur est reproductible) ; un repère lié ou retouché par le MJ ne bouge pas.
 */
async function suivreLieux(ctx, map, ed) {
  const g = ed?.m?.gen;
  if (g?.type !== 'town') return;
  const sig = JSON.stringify(g);
  if (ed.lvSig === undefined) ed.lvSig = map.data?.gen ? JSON.stringify(map.data.gen) : '';
  if (ed.lvSig === sig) return;
  ed.lvSig = sig;
  try {
    const lieux = GEN.generate(g).lieux || [];
    const n = await LV.poserLieux(ctx, map, lieux, ctx.store.get(pinsKey(ctx, map.id))?.items || []);
    if (n) ctx.toast(ctx.t('lv.lieux.maj', { n }), { type: 'ok' });
  } catch (e) { ctx.toast(e.message, { type: 'error' }); }
}
/** Supprime l'élément sélectionné (dessin) ou le repère choisi. */
async function deleteSelected(ctx, map) {
  const ed = ED.peekEditor(map.id);
  if (ed && ED.deleteSelection(ed)) { scheduleSave(ctx, map.id, 300); ctx.toast(ctx.t('cartes.sel.deleted'), { action: { label: ctx.t('cartes.undo'), run: () => historyStep(ctx, map, -1) } }); return; }
  const p = ctx.ui.sel ? findPin(ctx, ctx.ui.sel) : null;
  if (p && (p.mine || isGm(ctx))) await deletePin(ctx, p);
}
/** Supprime un repère : annulable depuis l'historique de la carte (éditeur ouvert) ou la pile commune. */
async function deletePin(ctx, p) {
  if (!(await ctx.confirm(ctx.t('mj.map.deletePinQ', { title: p.title }), { danger: true, ok: ctx.t('mj.delete') }))) return;
  await ctx.api.del(ctx.path(`/entries/${p.id}`), { queue: false });
  ctx.set({ sel: null });
  refreshEntries(ctx);
  const restoreIt = async () => { await ctx.api.post(ctx.path(`/entries/${p.id}/restore`), {}, { queue: false }); refreshEntries(ctx); };
  const again = async () => { await ctx.api.del(ctx.path(`/entries/${p.id}`), { queue: false }); refreshEntries(ctx); };
  const map = curMap(ctx);
  const ed = map && ED.peekEditor(map.id);
  if (ed) ED.pushOp(ed, { label: ctx.t('mj.map.pinDeleted'), undo: restoreIt, redo: again });
  else ctx.pushUndo(ctx.t('mj.map.pinDeleted'), restoreIt);
  ctx.toast(ctx.t('mj.map.pinDeleted'), { action: { label: ctx.t('mj.undo'), run: ed ? () => historyStep(ctx, map, -1) : restoreIt } });
}
/** Repère déplacé (outil « Sélectionner ») : enregistré, annulable. */
async function movePin(ctx, map, p, x, y) {
  const x0 = p.data.x, y0 = p.data.y;
  const put = async (px, py) => { const cur = await ctx.api.get(ctx.path(`/entries/${p.id}`)); await patchData(ctx, cur, (d) => ({ ...d, x: px, y: py })); refreshEntries(ctx); };
  ctx.store.patch(pinsKey(ctx, map.id), (d) => (d ? { ...d, items: (d.items || []).map((q) => (q.id === p.id ? { ...q, data: { ...q.data, x, y } } : q)) } : d));
  try { await put(x, y); } catch (e) { refreshEntries(ctx); ctx.toast(e.message, { type: 'error' }); return; }
  const ed = ED.peekEditor(map.id);
  if (ed) ED.pushOp(ed, { label: ctx.t('cartes.pinMoved'), undo: () => put(x0, y0), redo: () => put(x, y) });
}
// raccourcis de l'éditeur valables partout dans la vue (pas seulement quand la carte a le focus) : Ctrl+Z annulait
// sinon la dernière action de l'appli au lieu du dernier trait ; Suppr, Échap, V, E, 1 à 9
let keysReady = false;
function installKeys() {
  if (keysReady || typeof document === 'undefined') return;
  keysReady = true;
  document.addEventListener('keydown', (ev) => {
    const ctx = app.ctx();
    if (ctx?.view?.id !== 'carte' || !ctx.ui.ct || ctx.ui.calib) return;
    if (document.querySelector('dialog.sheet[open]')) return;
    const a = document.activeElement;
    if (a && (['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName) || a.isContentEditable)) return;
    const map = curMap(ctx);
    if (!map) return;
    const k = String(ev.key || '').toLowerCase();
    const stop = () => { ev.preventDefault(); ev.stopImmediatePropagation(); };
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && (k === 'z' || k === 'y')) { stop(); historyStep(ctx, map, k === 'y' || ev.shiftKey ? 1 : -1); return; }
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const ed = ED.peekEditor(map.id);
    if ((ev.key === 'Delete' || ev.key === 'Backspace') && (ed?.sel || ctx.ui.sel)) { stop(); deleteSelected(ctx, map); return; }
    if (ev.key === 'Escape' && (ed?.sel || ctx.ui.sel)) { stop(); if (ed) ed.sel = null; ctx.set({ sel: null }); return; }
    if (ctx.ui.ct === 'draw' && ed && !ev.repeat && /^[a-z0-9]$/.test(k)) {
      const list = ED.toolsFor(ed.m, 'draw', ctx.ui.pal);
      const keys = toolKeys(list);
      const hit = list.find((t) => keys[t.id] && keys[t.id].toLowerCase() === k);
      if (hit) { stop(); ctx.set({ tool: hit.id, anchor: null, preview: null }); }
    }
  }, true);
}
installKeys();
PL.installEchap((ctx) => curMap(ctx));

// ------------------------------------------------------------ pose au clavier (B-16) et outils
function kcOf(ctx) { return ctx.ui.kc || [0.5, 0.5]; }
// 4.0 (finitions-c) : Mur fin et Porte/fenêtre au clavier : un bord de la case visée (haut, droite, bas, gauche), choisi
// dans les options de l'outil ou par Alt + flèche ; Entrée (ou Espace) y pose le mur ou l'ouverture, comme un toucher.
const BORDS = ['n', 'e', 's', 'w'];
const BORD_FLECHE = { ArrowUp: 'n', ArrowRight: 'e', ArrowDown: 's', ArrowLeft: 'w' };
const outilBord = (tool) => tool?.plan === 'wall' || tool?.plan === 'door';
const bordDe = (ctx) => (BORDS.includes(ctx.ui.bord) ? ctx.ui.bord : 'n');
/** Milieu du bord choisi de la case visée (fractions de la carte) : là où Entrée pose le mur ou l'ouverture. */
function pointDuBord(ctx, m) {
  const [x, y] = kcOf(ctx);
  let i = cellAt(m, x * m.width, y * m.height);
  if (i < 0) i = 0;
  const [cx, cy] = cellCenter(m, i);
  const b = bordDe(ctx), h = m.cell / 2;
  const px = cx + (b === 'e' ? h : b === 'w' ? -h : 0), py = cy + (b === 's' ? h : b === 'n' ? -h : 0);
  return { x: px / m.width, y: py / m.height };
}
/** Choix du bord (options de l'outil) : un groupe de boutons radio, nommé par une étiquette visible. */
function bordOpts(ctx) {
  const { th } = ctx, cur = bordDe(ctx);
  return `<div class="ct-bordf"><span class="small muted" id="ct-bord-l">${th('fc.bord')}</span><div class="seg" role="radiogroup" aria-labelledby="ct-bord-l">${BORDS.map((b) => `<label><input type="radio" name="ct-bord" value="${b}" data-a="ct-bord"${b === cur ? ' checked' : ''}><span>${th('fc.bord.' + b)}</span></label>`).join('')}</div></div>`;
}
/** Le bord visé au clavier, dessiné sur la case (montré comme le réticule, quand la carte a le focus du clavier). */
function bordVise(ctx, m) {
  if (m.kind !== 'square') return '';
  const [x, y] = kcOf(ctx);
  let i = cellAt(m, x * m.width, y * m.height);
  if (i < 0) i = 0;
  const [cx, cy] = cellCenter(m, i);
  const b = bordDe(ctx), h = m.cell / 2, horiz = b === 'n' || b === 's';
  const left = (horiz ? cx - h : cx + (b === 'e' ? h : -h)) / m.width, top = (horiz ? cy + (b === 's' ? h : -h) : cy - h) / m.height;
  const taille = horiz ? `width:${pct(m.cell / m.width)}` : `height:${pct(m.cell / m.height)}`;
  return `<span class="ct-kbord" data-o="${horiz ? 'h' : 'v'}" style="left:${pct(left)};top:${pct(top)};${taille}" aria-hidden="true"></span>`;
}
function moveKc(ctx, map, m, dx, dy, big) {
  let [x, y] = kcOf(ctx);
  if (m && activeTool(ctx, m)) {
    // d'une case à la voisine
    let i = cellAt(m, x * m.width, y * m.height);
    if (i < 0) i = 0;
    const c = i % m.cols, r = (i - c) / m.cols, k = big ? 5 : 1;
    const nc = Math.max(0, Math.min(m.cols - 1, c + dx * k)), nr = Math.max(0, Math.min(m.rows - 1, r + dy * k));
    const [cx, cy] = cellCenter(m, nr * m.cols + nc);
    x = cx / m.width; y = cy / m.height;
  } else {
    const st = big ? 0.1 : 0.02;
    x = Math.max(0, Math.min(1, x + dx * st)); y = Math.max(0, Math.min(1, y + dy * st));
  }
  ctx.set({ kc: [Number(x.toFixed(4)), Number(y.toFixed(4))] });
  stKeepVisible(`map-${map.id}`, x, y);
}
/** Applique l'outil courant (ou le mode de repère) au point visé. */
async function applyAt(ctx, map, pt, s) {
  const mode = ctx.ui.mode;
  if (mode === 'path') { ctx.set({ draft: [...(ctx.ui.draft || []), [Number(pt.x.toFixed(4)), Number(pt.y.toFixed(4))]] }); return; }
  if (mode === 'pin' || mode === 'zone') { const ok = await pinForm(ctx, map, mode, { x: Number(pt.x.toFixed(4)), y: Number(pt.y.toFixed(4)) }); if (ok) ctx.set({ mode: '' }); return; }
  const m = s?.m;
  const tool = activeTool(ctx, m);
  if (!tool) return;
  const ed = ED.editorOf(map);
  if (tool.kind === 'paint') {
    ED.strokeStart(ed, tool, pt, { brush: ctx.ui.brush || 1, erase: ctx.ui.erase, sol: ctx.ui.sol });
    if (ED.strokeEnd(ed, tool)) scheduleSave(ctx, map.id);
  } else if (tool.kind === 'select') {
    // au clavier : Entrée choisit l'élément sous le curseur
    const m2 = ed.m;
    ed.sel = ED.pickAt(m2, pt.x * m2.width, pt.y * m2.height);
    const i = cellAt(m2, pt.x * m2.width, pt.y * m2.height);
    ctx.set({ sel: null, cell: ed.sel ? null : i >= 0 ? i : null });
    return;
  } else if (tool.kind === 'drag') {
    // pièce au clavier : premier appui = un coin, second = l'autre coin
    const i = ED.cellOfPoint(ed.m, pt);
    if (ctx.ui.anchor == null) { ctx.set({ anchor: i, preview: null }); return; }
    const a = ctx.ui.anchor;
    ED.strokeStart(ed, tool, { x: (cellCenter(ed.m, a)[0]) / ed.m.width, y: (cellCenter(ed.m, a)[1]) / ed.m.height });
    ed.st.to = i;
    if (ED.strokeEnd(ed, tool)) scheduleSave(ctx, map.id);
    ctx.set({ anchor: null, preview: null });
  } else await tapTool(ctx, map, ed, tool, pt);
  ctx.render();
}
async function tapTool(ctx, map, ed, tool, pt) {
  const m = ed.m;
  const i = ED.cellOfPoint(m, pt);
  if (tool.id === 'label') { await labelForm(ctx, map, ed, pt); return; }
  if (tool.id === 'symbol') {
    if (i < 0) return;
    ED.toggleSymbol(ed, i, ctx.ui.sym || 'star', !!ctx.ui.symGm);
    scheduleSave(ctx, map.id);
    return;
  }
  // 4.0 (plans-lieux) : porte ou fenêtre sur l'arête visée, objet sur la case touchée
  if (tool.plan === 'door') { if (ED.placeOpening(ed, pt.x * m.width, pt.y * m.height, ED.OPENINGS.includes(ctx.ui.opening) ? ctx.ui.opening : 'd')) scheduleSave(ctx, map.id); return; }
  if (tool.plan === 'item') { const r = ED.placeItem(ed, i, MOBILIER[ctx.ui.furn] ? ctx.ui.furn : 'table'); if (r === 'placed') scheduleSave(ctx, map.id); return; }
  if (ED.tapCell(ed, tool.id, i)) scheduleSave(ctx, map.id);
}
async function labelForm(ctx, map, ed, pt, forced = null) {
  const m = ed.m;
  const x = pt.x * m.width, y = pt.y * m.height;
  const cur = forced || ED.labelNear(m, x, y);
  const v = await ctx.form({
    title: ctx.t(cur ? 'cartes.label.edit' : 'cartes.label.new'),
    fields: [
      { id: 'text', label: ctx.t('cartes.label.text'), required: true, maxlength: 120, value: cur?.text || '', autofocus: true, full: true },
      { id: 'size', label: ctx.t('cartes.label.size'), type: 'seg', value: String(cur?.size || 2), options: [['1', ctx.t('cartes.size.s')], ['2', ctx.t('cartes.size.m')], ['3', ctx.t('cartes.size.l')]], full: true },
      { id: 'gm', label: ctx.t('cartes.secret'), type: 'checkbox', value: !!cur?.gm, hint: ctx.t(m.kind === 'hex' ? 'q2.map.secretHintHex' : 'cartes.secretHint') },
      ...(cur ? [{ id: 'remove', label: ctx.t('cartes.label.delete'), type: 'checkbox', value: false }] : []),
    ],
    ok: ctx.t(cur ? 'ui.save' : 'mj.add'),
  });
  if (!v) return;
  const lab = v.remove ? { id: cur.id, remove: true } : { id: cur?.id || ED.newSmallId('l'), x: cur ? cur.x : Math.round(x * 10) / 10, y: cur ? cur.y : Math.round(y * 10) / 10, text: v.text.trim().slice(0, 120), size: Number(v.size) || 2, ...(v.gm ? { gm: true } : {}) };
  ED.putLabel(ed, lab);
  scheduleSave(ctx, map.id);
}
/** Flèches avec « Sélectionner » : l'élément choisi se déplace d'une case (k cases), une étape d'annulation. */
function nudgeSel(ctx, map, ed, dx, dy, k) {
  const sel = ED.selection(ed);
  if (!sel) return;
  const m = ed.m;
  const ok = sel.t === 'label' ? ED.moveSelection(ed, { dx: dx * m.cell * k, dy: dy * m.cell * k })
    : ED.moveSelection(ed, { a: sel.cell, b: stepCell(m, sel.cell, dx, dy, k) });
  if (ok) { scheduleSave(ctx, map.id); const s2 = ED.selection(ed); if (s2 && s2.cell >= 0) { const [x, y] = cellCenter(m, s2.cell); ctx.ui.kc = [x / m.width, y / m.height]; stKeepVisible(`map-${map.id}`, x / m.width, y / m.height); } }
}

// gestes de la scène : peinture, pièce, toucher, sélection et déplacement d'un élément
const DRAG = { t: null }; // geste « Sélectionner » en cours : { t: 'sel'|'pin', … }
/** Plateau de la carte courante en mode « Voir » (gestes des jetons, règle, gabarits), sinon null. */
function boardCtx(ctx) {
  if (ctx.ui.ct) return null;
  const map = curMap(ctx);
  const d = map && ctx.store.get(BD.boardKey(ctx, map.id));
  const m = map && d?.board ? shown(ctx, map).m : null;
  return m ? { map, m, bd: { b: d.board, canEdit: !!d.canEdit, canMove: !!d.canMove } } : null;
}
installStage({
  kind(ctx, el, ev) {
    const map = curMap(ctx);
    if (map && !ctx.ui.ct) { const c = boardCtx(ctx); return c ? BD.gestureKind(ctx, c.map, c.m, c.bd, ev?.target, ev ? stPoint(el, ev) : null) : null; }
    if (!map || !ctx.ui.ct || ctx.ui.calib) return null;
    const ed = ED.peekEditor(map.id);
    if (!ed || (ctx.ui.ct === 'fog' && (!ed.m.fogOn || ctx.ui.asPlayers))) return null;
    return activeTool(ctx, ed.m)?.kind || null;
  },
  grab(ctx, el, pt, pinEl) {
    if (!ctx.ui.ct) { const c = boardCtx(ctx); return c ? BD.grab(ctx, c.map, c.m, c.bd, pt) : false; }
    const map = curMap(ctx); const ed = map && ED.peekEditor(map.id); if (!ed) return false;
    if (pinEl) {
      const p = findPin(ctx, pinEl.dataset.id);
      if (!p) return false;
      ed.sel = null;
      // le repère est choisi ; il ne se déplace que si on en est l'auteur (un chemin garde son tracé)
      Object.assign(DRAG, { t: 'pin', id: p.id, x0: p.data.x, y0: p.data.y, pt0: pt, x: p.data.x, y: p.data.y, moved: false, fixed: !p.mine || kindOf(p) === 'path' });
      ctx.set({ sel: p.id, cell: null });
      return true;
    }
    const m = ed.m, x = pt.x * m.width, y = pt.y * m.height;
    // un élément déjà choisi se saisit (salle, zone) ; une étiquette ou un symbole se saisit d'emblée ;
    // ailleurs le doigt déplace la carte (rien ne bouge par mégarde)
    let ok = ED.onSelection(ed, x, y);
    if (!ok) {
      const hit = ED.pickAt(m, x, y);
      if (hit && (hit.t === 'label' || hit.t === 'symbol')) { ed.sel = hit; ok = true; }
    }
    if (!ok) return false;
    ED.beginDrag(ed);
    Object.assign(DRAG, { t: 'sel', a: cellAt(m, x, y), x, y, moved: false });
    ctx.ui.sel = null; ctx.ui.cell = null;
    app.render();
    return true;
  },
  start(ctx, el, pt) {
    if (!ctx.ui.ct) { const c = boardCtx(ctx); if (c) BD.start(ctx, c.map, c.m, c.bd, pt); return; }
    const map = curMap(ctx); const ed = map && ED.peekEditor(map.id); if (!ed) return;
    const tool = activeTool(ctx, ed.m);
    const i = ED.strokeStart(ed, tool, pt, { brush: ctx.ui.brush || 1, erase: ctx.ui.erase, sol: ctx.ui.sol });
    if (tool.kind === 'drag') ctx.ui.preview = i >= 0 ? rectOf(ed.m, i, i) : null;
    ctx.ui.kc = [pt.x, pt.y];
    app.render();
  },
  move(ctx, el, pt) {
    if (BD.gestureActive()) { const c = boardCtx(ctx); if (c) BD.move(ctx, c.map, c.m, c.bd, pt); return; }
    const map = curMap(ctx); const ed = map && ED.peekEditor(map.id); if (!ed) return;
    if (DRAG.t === 'pin') {
      if (DRAG.fixed) return;
      DRAG.x = Math.min(1, Math.max(0, DRAG.x0 + pt.x - DRAG.pt0.x)); DRAG.y = Math.min(1, Math.max(0, DRAG.y0 + pt.y - DRAG.pt0.y)); DRAG.moved = true;
      const b = el.querySelector(`.mj-pin[data-id="${CSS.escape(DRAG.id)}"]`);
      if (b) { b.style.left = pct(DRAG.x); b.style.top = pct(DRAG.y); }
      return;
    }
    if (DRAG.t === 'sel') {
      const m = ed.m, x = pt.x * m.width, y = pt.y * m.height;
      const sel = ED.selection(ed);
      if (sel?.t === 'label') { if (ED.dragTo(ed, { dx: x - DRAG.x, dy: y - DRAG.y })) { DRAG.x = x; DRAG.y = y; DRAG.moved = true; } } else {
        const b = cellAt(m, x, y);
        if (b >= 0 && b !== DRAG.a && ED.dragTo(ed, { a: DRAG.a, b })) { DRAG.a = b; DRAG.moved = true; }
      }
      app.render();
      return;
    }
    if (!ed.st) return;
    const tool = activeTool(ctx, ed.m);
    ED.strokeMove(ed, tool, pt, { brush: ctx.ui.brush || 1 });
    if (tool.kind === 'drag') ctx.ui.preview = ed.st.from >= 0 && ed.st.to >= 0 ? rectOf(ed.m, ed.st.from, ed.st.to) : null;
    app.render();
  },
  end(ctx) {
    if (BD.gestureActive()) { const c = boardCtx(ctx); if (c) BD.end(ctx, c.map, c.m, c.bd); else BD.cancel(ctx, null); return; }
    const map = curMap(ctx); const ed = map && ED.peekEditor(map.id); if (!ed) return;
    if (DRAG.t === 'pin') {
      const d = { ...DRAG }; DRAG.t = null;
      const p = findPin(ctx, d.id);
      if (p && d.moved) movePin(ctx, map, p, Number(d.x.toFixed(4)), Number(d.y.toFixed(4)));
      app.render();
      return;
    }
    if (DRAG.t === 'sel') { DRAG.t = null; if (ED.endDrag(ed)) scheduleSave(ctx, map.id); app.render(); return; }
    if (!ed.st) return;
    if (ED.strokeEnd(ed, activeTool(ctx, ed.m))) scheduleSave(ctx, map.id);
    ctx.ui.preview = null;
    app.render();
  },
  cancel(ctx) {
    if (BD.gestureActive()) { BD.cancel(ctx, curMap(ctx)); return; }
    const map = curMap(ctx); const ed = map && ED.peekEditor(map.id); if (!ed) return;
    if (DRAG.t === 'sel') ED.cancelDrag(ed);
    DRAG.t = null;
    ED.strokeCancel(ed); ctx.ui.preview = null; app.render();
  },
  tap(ctx, el, pt) {
    const map = curMap(ctx); const ed = map && ED.peekEditor(map.id); if (!ed) return;
    ctx.ui.kc = [pt.x, pt.y];
    const tool = activeTool(ctx, ed.m);
    if (tool?.kind === 'select') {
      // un toucher choisit une salle ou une zone peinte ; sur du vide, la case (notes, brouillard)
      const m = ed.m, x = pt.x * m.width, y = pt.y * m.height;
      const hit = ED.pickAt(m, x, y);
      ed.sel = hit;
      const i = cellAt(m, x, y);
      ctx.set({ sel: null, cell: hit ? null : i >= 0 ? i : null });
      return;
    }
    tapTool(ctx, map, ed, tool, pt).then(() => app.render(), (e) => ctx.toast(e.message, { type: 'error' }));
  },
});
const rectOf = (m, a, b) => [a % m.cols, Math.floor(a / m.cols), b % m.cols, Math.floor(b / m.cols)];

// ------------------------------------------------------------ nouvelle carte (image, parchemin ou générée)
function newMapSheet(ctx) {
  const gm = isGm(ctx);
  const defVis = ctx.prefs.defaultVisibility === 'group' ? 'group' : 'private';
  const th = ctx.th;
  const src = [['image', th('cartes.src.image')], ['blank', th('cartes.src.blank')], ['dungeon', th('cartes.gen.dungeon')], ['cave', th('cartes.gen.cave')], ['hex', th('cartes.gen.hex')], ['world', th('cartes.gen.world')], ['town', th('cartes.gen.town')], ['uvtt', th('cartes.src.uvtt')]];
  const segR = (name, opts, cur) => `<div class="seg">${opts.map(([v, l]) => `<label><input type="radio" name="${name}" value="${v}"${v === cur ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
  const s = sheet({
    title: `${ctx.icon('map')} ${ctx.th('mj.map.new')}`, wide: true, cls: 'ct-newmap',
    body: `<form class="form ct-genf" novalidate><div class="field full"><label for="map-title">${ctx.th('mj.titleField')} <span class="req" aria-hidden="true">*</span></label><input id="map-title" name="title" maxlength="160" required autocomplete="off"></div>
      <fieldset class="field full"><legend>${th('cartes.src')}</legend>${segR('src', src, 'image')}</fieldset>
      <div class="full" data-part="image"><div class="field full"><label for="map-file">${ctx.th('mj.map.image')}</label><input id="map-file" name="file" type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif"><span class="hint">${ctx.th('mj.map.imageHint', { n: MAX_MB })}</span></div>
        <label class="check full" data-part="orig"><input type="checkbox" name="original"><span>${th('adr.img.original')}<small>${th('adr.img.originalHint')}</small></span></label></div>
      <div class="field full" data-part="uvtt" hidden><label for="map-uvtt">${th('plan.uvtt.file')}</label><input id="map-uvtt" name="uvtt" type="file" accept="${PLX.UVTT_ACCEPT}"><span class="hint">${th('plan.uvtt.hint')}</span></div>
      <fieldset class="field full" data-part="grid"><legend>${th('cartes.new.grid')}</legend>${segR('igrid', [['none', th('cartes.grid.none')], ['square', th('cartes.grid.square')], ['hex', th('cartes.grid.hex')]], 'none')}</fieldset>
      <fieldset class="field full" data-part="pal" hidden><legend>${th('cartes.pal')}</legend>${segR('ipal', [['dungeon', th('cartes.pal.dungeon')], ['terrain', th('cartes.pal.terrain')]], 'dungeon')}</fieldset>
      <div class="full" data-part="gen" hidden>${ED.genFieldsHtml(ctx, { type: 'dungeon', size: 'm', density: '0.5', seed: ED.randomSeedSafe(), orient: 'flat' }, ['dungeon'])}</div>
      <label class="check full" data-part="fog"><input type="checkbox" name="fog"${gm ? ' checked' : ''}><span>${th('cartes.new.fog')}<small>${th('cartes.new.fogHint')}</small></span></label>
      <fieldset class="field full"><legend>${ctx.th('mj.visibility')}</legend><div class="seg"><label><input type="radio" name="vis" value="private"${defVis === 'private' ? ' checked' : ''}><span>${ctx.icon('lock')}${ctx.th('vis.private')}</span></label><label><input type="radio" name="vis" value="group"${defVis === 'group' ? ' checked' : ''}><span>${ctx.icon('users')}${ctx.th('vis.group')}</span></label></div></fieldset>
      <div class="form-err" role="alert"></div></form>`,
    foot: `<button type="button" class="btn ghost" data-close>${ctx.th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${ctx.icon('check')}<span>${ctx.th('mj.map.create')}</span></button>`,
  });
  const f = s.el.querySelector('form');
  const el = (n) => f.querySelector(`[name="${n}"]`);
  const genBox = f.querySelector('[data-part="gen"]');
  let drawPrev = null;
  const sync = () => {
    const v = f.querySelector('input[name="src"]:checked')?.value || 'image';
    f.querySelector('[data-part="image"]').hidden = v !== 'image';
    f.querySelector('[data-part="uvtt"]').hidden = v !== 'uvtt';
    f.querySelector('[data-part="grid"]').hidden = v !== 'image' && v !== 'blank';
    genBox.hidden = !['dungeon', 'cave', 'hex', 'world', 'town'].includes(v);
    const igrid = f.querySelector('input[name="igrid"]:checked')?.value || 'none';
    f.querySelector('[data-part="pal"]').hidden = v !== 'blank' || igrid === 'none';
    f.querySelector('[data-part="fog"]').hidden = (v === 'blank' || v === 'image') && igrid === 'none';
    if (v === 'uvtt') f.querySelector('[data-part="fog"]').hidden = false;
    if (!genBox.hidden) {
      const cur = genBox.querySelector('[name="gtype"]')?.value;
      if (cur !== v) {
        const seed = genBox.querySelector('[name="gseed"]')?.value || ED.randomSeedSafe();
        // autre type : la forme de case revient à celle du type (région en hexagones, donjon et grotte en cases carrées)
        genBox.innerHTML = ED.genFieldsHtml(ctx, { type: v, size: 'm', density: '0.5', seed, orient: 'flat', taille: 'village' }, [v]);
      }
      // 4.0 (lieux-ville) : le titre d'une ville reprend son nom tant que le MJ ne l'a pas écrit lui-même
      if (!drawPrev) drawPrev = ED.bindGenPreview(ctx, genBox, null, (m) => { const t = el('title'); if (m.nom && t && (!t.value.trim() || t.value === t.dataset.auto)) { t.value = m.nom; t.dataset.auto = m.nom; } });
      else drawPrev();
    }
  };
  f.addEventListener('change', (e) => { if (e.target.name === 'src' || e.target.name === 'igrid') sync(); });
  sync();
  setTimeout(() => el('title')?.focus(), 40);
  const ok = s.el.querySelector('[data-ok]');
  const submit = async (ev) => {
    ev?.preventDefault();
    const err = (msg) => { f.querySelector('.form-err').textContent = msg; };
    const title = el('title').value.trim();
    if (!title) { err(ctx.t('ui.required', { label: ctx.t('mj.titleField') })); el('title').focus(); return; }
    const srcV = f.querySelector('input[name="src"]:checked')?.value || 'image';
    // 4.0 (plans-lieux) : fichier Universal VTT lu et vérifié dans le navigateur (shared/uvtt.js), image envoyée ensuite
    let uv = null;
    if (srcV === 'uvtt') {
      const uf = el('uvtt').files?.[0] || null;
      if (!uf) { err(ctx.t('ui.required', { label: ctx.t('plan.uvtt.file') })); return; }
      try { uv = await PLX.readUvttFile(uf); } catch (x) { err(PLX.uvttMessage(ctx, x)); return; }
    }
    const choisi = srcV === 'image' ? el('file').files?.[0] || null : uv ? uv.file : null;
    // 3.2 (SV8) : carte réduite (4096 px au plus) et réencodée en WebP dans le navigateur, sauf « garder l'original »
    const file = choisi ? (await alleger(choisi, 'carte', { original: !!el('original')?.checked })).file : null;
    if (file && file.size > MAX_MB * 1024 * 1024) { err(ctx.t('mj.doc.tooBig', { n: MAX_MB })); return; }
    const visibility = f.querySelector('input[name="vis"]:checked')?.value === 'group' ? 'group' : 'private';
    const fog = !!el('fog')?.checked && !f.querySelector('[data-part="fog"]').hidden;
    const igrid = f.querySelector('input[name="igrid"]:checked')?.value || 'none';
    if (visibility === 'group' && !(await confirmPublish(ctx, ctx.t('mj.map.publishConfirm')))) return;
    ok.disabled = true;
    try {
      let data = {};
      let after = {};
      if (uv && file) {
        const a = await uploadFile(ctx, file, fog ? (gm ? 'gm' : 'private') : visibility);
        data = { ...uv.data, image: a.id, fog: fog ? { on: true, rev: rleEncode('h'.repeat(uv.data.grid.cols * uv.data.grid.rows)) } : { on: false } };
        after = { ct: fog ? 'fog' : 'draw', pal: 'plan', uvtt: uv.stats };
      } else if (srcV === 'image' && file) {
        const size = await imageSize(file);
        // sous brouillard, l'image d'origine reste à l'auteur (et aux MJ) : les joueurs recevront l'image masquée
        const a = await uploadFile(ctx, file, fog && igrid !== 'none' ? (gm ? 'gm' : 'private') : visibility);
        Object.assign(data, { image: a.id, ...(size || {}) });
        if (igrid !== 'none') {
          const c = ED.defaultCalib(igrid, data.width || 1200, data.height || 900);
          const m = ED.calibModel(c);
          m.fogOn = fog; m.image = a.id;
          data = { ...data, ...ED.dataOfModel(m) };
          after = { ct: 'draw', calib: c };
        }
      } else if (srcV === 'blank' && igrid !== 'none') {
        // parchemin quadrillé : la grille est posée tout de suite (réglable ensuite avec « Grille »)
        const c = { ...ED.defaultCalib(igrid, 1200, 900, true), pal: f.querySelector('input[name="ipal"]:checked')?.value === 'terrain' ? 'terrain' : 'dungeon' };
        const m = ED.calibModel(c);
        m.fogOn = fog;
        data = ED.dataOfModel(m);
        after = { ct: 'draw' };
      } else if (['dungeon', 'cave', 'hex', 'world', 'town'].includes(srcV)) {
        const p = ED.readGen(f);
        const m = GEN.generate(p);
        data = GEN.modelToData(m, { fog });
        after = fog ? { ct: 'fog', tool: 'area' } : {};
        if (m.lieux?.length) after.lieux = m.lieux;
      }
      const created = await ctx.api.post(ctx.path('/entries'), { type: 'map', title, visibility, data }, { queue: false, label: 'note' });
      refreshEntries(ctx);
      ctx.set({ mapId: created.id, routeId: created.id, sel: null, mode: '', cell: null, ct: '', calib: null });
      s.close(true);
      // 4.0 (finitions-3) : la nouvelle carte a sa propre adresse (rechargement, lien partagé) ; routeId déjà posé : l'arrivée
      // de l'adresse ne remet pas à zéro le panneau ouvert ci-dessous (brouillard, dessin)
      ctx.go(ctx.href({ cid: ctx.cid, view: 'carte', id: created.id }));
      ctx.toast(ctx.t('mj.map.created', { title }), { type: 'ok' });
      // 4.0 (lieux-ville) : les lieux notables de la ville deviennent des repères cachés aux joueurs
      if (after.lieux) { const n = await LV.poserLieux(ctx, created, after.lieux, []); if (n) ctx.toast(ctx.t('lv.lieux.poses', { n }), { type: 'ok' }); }
      if (after.uvtt) {
        ctx.toast(ctx.t('plan.uvtt.done', after.uvtt), { type: 'ok' });
        // brouillard sur une image importée : l'image masquée des joueurs est préparée au premier enregistrement
        if (canDraw(ctx, created)) { ED.dropEditor(created.id); if (fog) { ED.editorFromModel(created, decodeMap(created.data)); scheduleSave(ctx, created.id, 50); } else ED.editorOf(created); ctx.set({ ct: after.ct, pal: after.pal, tool: null }); }
      } else if (after.ct && canDraw(ctx, created)) { ED.dropEditor(created.id); ED.editorOf(created); ctx.set({ ...after, tool: after.tool || null }); }
    } catch (x) { ok.disabled = false; err(x.message); }
  };
  f.addEventListener('submit', submit);
  ok.onclick = submit;
}

/**
 * Générer à nouveau, annulable. Par défaut les ajouts à la main (étiquettes, symboles, notes) sont gardés ; on peut
 * aussi garder les cases repeintes (même grille) ou tout remplacer (confirmation).
 */
function regenSheet(ctx, map, ed) {
  const th = ctx.th;
  const g = ed.m.gen || {};
  // 4.0 (lieux-ville) : une ville se relance en ville (taille, eau, enceinte)
  const kinds = g.type === 'town' ? ['town'] : ['dungeon', 'cave', 'hex', 'world'];
  const type = kinds.includes(g.type) ? g.type : palOf(ed.m) === 'terrain' ? 'hex' : 'dungeon';
  const sizeOf = (t) => Object.entries(ED.GEN_SIZES[t] || {}).find(([, [c, r]]) => c === ed.m.cols && r === ed.m.rows)?.[0] || 'm';
  const hm = GEN.handmade(ed.m);
  const manual = hm.labels + hm.symbols + hm.notes;
  const keepSeg = `<fieldset class="field full"><legend>${th('cartes.regen.keep')}</legend><div class="seg ct-keep">${[['items', 'cartes.regen.items'], ['cells', 'cartes.regen.cells'], ['none', 'cartes.regen.none']].map(([v, k]) => `<label><input type="radio" name="keep" value="${v}"${v === 'items' ? ' checked' : ''}><span>${th(k)}</span></label>`).join('')}</div><span class="hint" data-keephint>${th('cartes.regen.itemsHint', { n: manual })}</span></fieldset>`;
  const s = sheet({
    title: `${ctx.icon('dice')} ${th('cartes.gen.title')}`, wide: true,
    body: `<form class="form ct-genf" novalidate>${keepSeg}<div class="full" data-gen>${ED.genFieldsHtml(ctx, { type, size: sizeOf(type), density: String(g.density ?? 0.5), seed: g.seed || ED.randomSeedSafe(), orient: ed.m.orient || 'flat', grid: ed.m.kind, taille: g.taille, eau: g.eau, enceinte: g.enceinte }, kinds)}</div></form>`,
    foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${ctx.icon('dice')}<span>${th('cartes.gen.ok')}</span></button>`,
  });
  const f = s.el.querySelector('form');
  const box = f.querySelector('[data-gen]');
  const hint = f.querySelector('[data-keephint]');
  f.addEventListener('change', (e) => {
    if (e.target.name !== 'keep') return;
    const v = e.target.value;
    hint.textContent = ctx.t(v === 'cells' ? 'cartes.regen.cellsHint' : v === 'none' ? 'cartes.regen.noneHint' : 'cartes.regen.itemsHint', { n: manual });
    hint.classList.toggle('bad', v === 'none');
  });
  ED.bindGenPreview(ctx, s.el, (t) => {
    // le type change : on redessine les champs (la taille et la forme de case par défaut dépendent du type)
    const seed = box.querySelector('[name="gseed"]')?.value;
    box.innerHTML = ED.genFieldsHtml(ctx, { type: t, size: 'm', density: '0.5', seed, orient: 'flat', grid: t === 'hex' || t === 'world' ? 'hex' : 'square' }, kinds);
  });
  s.el.querySelector('[data-ok]').onclick = async () => {
    const p = ED.readGen(f);
    let keep = f.querySelector('input[name="keep"]:checked')?.value || 'items';
    if (keep === 'none' && !(await ctx.confirm(ctx.t('cartes.regen.noneQ'), { danger: true, ok: ctx.t('cartes.regen.noneOk') }))) return;
    const sameGeo = GEN.genGrid(p) === ed.m.kind && p.cols === ed.m.cols && p.rows === ed.m.rows && (ed.m.kind !== 'hex' || (p.orient || 'flat') === ed.m.orient);
    if (keep === 'cells' && !sameGeo) keep = 'items';
    const kept = ED.regenerate(ed, p, keep);
    s.close(true);
    scheduleSave(ctx, map.id, 300);
    suivreLieux(ctx, map, ed);
    const n = (kept.labels || 0) + (kept.symbols || 0) + (kept.notes || 0);
    ctx.toast(ctx.t(keep === 'none' ? 'cartes.regen.doneNone' : 'cartes.regen.done', { n, cells: kept.cells || 0 }), { type: 'ok', action: { label: ctx.t('cartes.undo'), run: () => historyStep(ctx, map, -1) } });
  };
}
/** Convertir la carte en hexagones ou en cases carrées (aperçu ; annulable). */
function convertSheet(ctx, map, ed) {
  const th = ctx.th;
  const m = ed.m;
  const to = m.kind === 'hex' ? 'square' : 'hex';
  const s = sheet({
    title: `${ctx.icon(to === 'hex' ? 'ctHex' : 'ctFloor')} ${th(to === 'hex' ? 'cartes.conv.toHex' : 'cartes.conv.toSq')}`, wide: true,
    body: `<form class="form" novalidate><p class="hint full">${th('cartes.conv.intro')}</p>
      ${to === 'hex' ? `<fieldset class="field full"><legend>${th('cartes.gen.orient')}</legend><div class="seg"><label><input type="radio" name="orient" value="flat" checked><span>${th('cartes.orient.flat')}</span></label><label><input type="radio" name="orient" value="pointy"><span>${th('cartes.orient.pointy')}</span></label></div></fieldset>` : ''}
      <div class="field full"><div class="ct-gen-prev" data-prev aria-hidden="true"></div><p class="hint" data-prevtxt aria-live="polite"></p></div>
      ${m.image ? `<p class="banner small full">${th('cartes.conv.image')}</p>` : ''}${m.fogOn && m.rev.includes('r') ? `<p class="banner small full">${th('cartes.conv.fog')}</p>` : ''}</form>`,
    foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${ctx.icon('check')}<span>${th('cartes.conv.ok')}</span></button>`,
  });
  const f = s.el.querySelector('form');
  const orient = () => f.querySelector('input[name="orient"]:checked')?.value || 'flat';
  const draw = () => {
    const prev = ED.convertPreview(m, to, orient());
    prev.fogOn = false;
    const box = f.querySelector('[data-prev]');
    box.style.aspectRatio = `${prev.width} / ${prev.height}`;
    box.innerHTML = moteurCarte()?.mapSvg(prev, { key: 'conv-prev', view: 'full', showGm: true, overlay: !!m.image }) || '';
    f.querySelector('[data-prevtxt]').textContent = ctx.t('cartes.conv.previewTxt', { cols: prev.cols, rows: prev.rows });
  };
  f.addEventListener('change', draw);
  draw();
  s.el.querySelector('[data-ok]').onclick = () => {
    if (!ED.convert(ed, to, orient())) { s.close(false); return; }
    s.close(true);
    scheduleSave(ctx, map.id, 300);
    ctx.toast(ctx.t('cartes.conv.done'), { type: 'ok', action: { label: ctx.t('cartes.undo'), run: () => historyStep(ctx, map, -1) } });
  };
}

/** Formulaire d'un repère, d'un chemin ou d'une zone, puis création (MJ : caché par défaut). */
async function pinForm(ctx, map, kind, geo, { rumors = false } = {}) {
  let places = ctx.store.get(placesKey(ctx))?.items || [];
  if (rumors) { try { places = (await ctx.store.fetch(linkableKey(ctx)))?.items || places; } catch { /* liste des lieux seulement */ } }
  // 3.1 (MJ5) : un repère peut aussi mener à une autre carte (atlas : elle se range sous celle-ci)
  places = [...places, ...(ctx.store.get(mapsKey(ctx))?.items || []).filter((m) => m.id !== map.id)];
  const gm = isGm(ctx);
  const opts = gm ? [['gm', ctx.t('mj.map.visHidden')], ['group', ctx.t('mj.map.visShown')]] : [['private', ctx.t('vis.private')], ['group', ctx.t('vis.group')]];
  const def = gm ? 'gm' : map.visibility === 'group' && ctx.prefs.defaultVisibility === 'group' ? 'group' : 'private';
  const fields = [
    { id: 'title', label: ctx.t('mj.titleField'), required: true, maxlength: 160, autofocus: true, full: true },
    { id: 'link', label: ctx.t('mj.map.linkPlace'), maxlength: 160, placeholder: ctx.t('mj.prep.linkPh'), full: true },
    ...(kind === 'zone' ? [{ id: 'r', label: ctx.t('mj.map.radius'), type: 'number', min: 1, max: 50, value: 8, hint: ctx.t('mj.map.radiusHint') }] : []),
    { id: 'body', label: ctx.t('mj.map.note'), type: 'textarea', rows: 3, maxlength: 4000, full: true },
    { id: 'vis', label: ctx.t('mj.visibility'), type: 'seg', options: opts, value: def, full: true },
  ];
  const v = await ctx.form({
    title: ctx.t('mj.map.newTitle.' + kind), fields, ok: ctx.t('mj.add'),
    intro: datalist(ctx, 'map-places', places),
    validate: (x) => (x.link && !findByTitle(places, x.link) ? ctx.t('mj.prep.linkUnknown') : ''),
    onMount: (s) => s.el.querySelector('#f-link')?.setAttribute('list', 'map-places'),
  });
  if (!v) return false;
  const visibility = ['gm', 'group', 'private'].includes(v.vis) ? v.vis : 'private';
  if (visibility === 'group' && !gm && !(await confirmPublish(ctx))) return false;
  const target = v.link ? findByTitle(places, v.link) : null;
  const data = { ...geo, entryId: target?.id || null, revealed: visibility === 'group', kind };
  if (kind === 'zone') data.r = Math.max(0.01, Math.min(0.5, (Number(v.r) || 8) / 100));
  await ctx.api.post(ctx.path('/entries'), { type: 'pin', title: v.title, body: v.body, visibility, parentId: map.id, data }, { queue: false, label: 'note' });
  refreshEntries(ctx);
  ctx.toast(ctx.t(visibility === 'gm' ? 'mj.map.addedHidden' : 'mj.map.added', { title: v.title }), { type: 'ok' });
  return true;
}

// ------------------------------------------------------------ vue
function renderView(ctx) {
  const { th, icon } = ctx;
  const q = ctx.use(mapsKey(ctx));
  // 4.3 (cartographes) : la carte des joueurs, tracée de mémoire par-dessus (écran à part : views/carte-joueurs.js)
  const cjLien = `<a class="btn" href="${esc(ctx.href({ cid: ctx.cid, view: 'carte-joueurs', id: ctx.ui.mapId || ctx.route.id || '' }))}">${icon('users')}<span>${th('cj.lien')}</span></a>`;
  const tools = `${canCreate(ctx) ? `<button type="button" class="btn primary" data-a="map-new">${icon('plus')}<span>${th('mj.map.new')}</span></button>${isGm(ctx) ? `<button type="button" class="btn" data-a="lieu-new">${icon('home')}<span>${th('lieu.new')}</span></button>` : ''}` : ''}${cjLien}`;
  let maps = q.data?.items;
  let offline = null;
  if (!maps && q.error && (q.error.status === 0 || q.error.code === 'offline')) {
    const copy = loadOffline(ctx);
    if (copy?.maps?.length) { maps = copy.maps; offline = copy; }
  }
  if (!maps && q.loading) return `${head(ctx, 'nav.carte', ctx.campaign?.settings?.tenue === 'joueurs' ? 'rv.map.intro' : 'mj.map.intro', tools)}${skel(2)}`;
  if (!maps && q.error) return `${head(ctx, 'nav.carte', ctx.campaign?.settings?.tenue === 'joueurs' ? 'rv.map.intro' : 'mj.map.intro', tools)}${errBox(ctx, q.error)}`;
  maps = maps || [];
  const map = currentMap(ctx, maps);
  if (!map) return `${head(ctx, 'nav.carte', ctx.campaign?.settings?.tenue === 'joueurs' ? 'rv.map.intro' : 'mj.map.intro', tools)}${emptyBox(ctx, 'mj.map.empty', tools)}`;
  const pq = offline ? { data: { items: offline.pins?.[map.id] || [] } } : ctx.use(pinsKey(ctx, map.id));
  const places = offline ? [] : ctx.use(placesKey(ctx)).data?.items || [];
  const pins = pq.data?.items || [];
  if (!offline && q.data && pq.data) saveOffline(ctx, maps, { [map.id]: pins });
  if (ctx.ui.ct && !canDraw(ctx, map)) ctx.ui.ct = '';
  // 4.0 (poids-2) : état d'édition sans l'éditeur (chargé au geste) : l'écran l'attend, comme un écran à la demande
  if (ctx.ui.ct && !editeurPret()) {
    attendreEditeur(() => { ctx.ui.ct = ''; ctx.ui.calib = null; });
    return `${head(ctx, 'nav.carte', ctx.campaign?.settings?.tenue === 'joueurs' ? 'rv.map.intro' : 'mj.map.intro', tools)}${skel(2)}`;
  }
  if (ctx.ui.ct && !ED.peekEditor(map.id) && hasGrid(map.data)) ED.editorOf(map);
  else if (ED.peekEditor(map.id)) ED.syncEditor(ED.peekEditor(map.id), map);
  const s = shown(ctx, map);
  if (s.view === 'player' && s.m?.fogOn && !s.editing) fitRevealed(map, s.m);
  // plateau de jeu (jetons, règle, gabarits) : en mode « Voir », sur une carte quadrillée, en ligne
  const bd = !offline && s.m ? BD.useBoard(ctx, map) : null;
  if (bd?.b && !ctx.ui.ct) BD.autoFit(map, s.m, bd);
  // carte de région vivante (2.4) : en mode « Voir », sur une carte quadrillée, en ligne
  // carte de région vivante : seulement si le MJ garde le module (2.6, A14 ; le serveur la refuse sinon)
  const rg = !offline && s.m && !ctx.ui.ct && moduleOn('region') ? RG.useRegion(ctx, map, s.m) : null;
  // salles de donjon et pièges (2.5, M6 + M8) : en mode « Voir », MJ, carte quadrillée, en ligne
  const dj = !offline && s.m && !ctx.ui.ct && s.view === 'full' ? DJ.useDungeon(ctx, map, s.m) : null;
  const picker = maps.length > 1 ? `<label class="sr" for="map-pick">${th('mj.map.choose')}</label><select id="map-pick" data-a="map-pick" class="mj-map-pick">${maps.map((m) => `<option value="${esc(m.id)}"${m.id === map.id ? ' selected' : ''}>${esc(m.title)}</option>`).join('')}</select>` : '';
  // 4.0 (finitions-b) : liste rendue par la copie du service worker (lectures gardées hors ligne, 3.2 UX10) plutôt que par
  // la copie de l'appareil : même bandeau, avec la date de cette copie (le scénario « lecture hors ligne » ne dépend plus de
  // la vitesse à laquelle le service worker prend la page en main)
  const sw = !offline && q.data ? syncState() : null;
  const copie = offline || (sw?.copyAt && sw.state !== 'online' ? { at: sw.copyAt } : null);
  const offBanner = copie ? `<div class="banner warn ct-offline" role="status" data-key="offline">${icon('wifioff')}<span>${th('cartes.offline', { when: ctx.fmtRel(copie.at) })}</span></div>` : '';
  const exportBtn = s.m || s.image ? `<button type="button" class="btn sm ghost" data-a="ct-png">${icon('mjDownload')}<span>${th('cartes.export')}</span></button>${s.view === 'full' && fullView(ctx, map) && !offline ? `<button type="button" class="btn sm ghost" data-a="ct-png" data-for="players" title="${th('plateau.export.playersHint')}">${icon('users')}<span>${th('plateau.export.players')}</span></button>` : ''}` : '';
  const editing = !!ctx.ui.ct && !offline;
  const plein = PL.pleinActif();
  if (!pq.loading && !pq.error) PL.apresRendu(map.id, plein);
  const bar = editing ? editorBar(ctx, map, s) : legacyBar(ctx, map, !!offline, !ctx.ui.ct && bd ? BD.toolsRow(ctx, map, bd) : '');
  // éditeur (Dessin, Brouillard) : les outils vont dans la colonne de droite, la carte reste en haut, visible sans
  // défiler sur un PC 1280×800 (QA MJ-19) ; au téléphone, la colonne passe sous la carte (outils sous le pouce)
  return `${head(ctx, 'nav.carte', ctx.campaign?.settings?.tenue === 'joueurs' ? 'rv.map.intro' : 'mj.map.intro', tools)}${offBanner}
    <div class="row between" data-key="mhead"><div class="row">${picker}<h2 class="mj-h2">${esc(map.title)}</h2>${visPill(ctx, map)}</div>
      <div class="row">${exportBtn}${map.mine && map.visibility !== 'group' && !offline ? `<button type="button" class="btn sm" data-a="map-publish" data-id="${esc(map.id)}">${icon('users')}<span>${th('mj.publish.ok')}</span></button>` : ''}</div></div>
    ${offline || editing || plein ? '' : AT.barHtml(ctx, map, { canEdit: canDraw(ctx, map) })}${offline ? '' : PLX.floorBar(ctx, map, maps)}
    <div class="mj-map${editing ? ' ct-ed' : ''}${PL.classesCarte(ctx, plein, editing)}" data-key="map-${esc(map.id)}"><div class="mj-map-main${ctx.ui.ct ? ' ct-editing' : ''}">${PL.flotHtml(ctx, plein, editing)}${plein && !offline && !editing ? PL.filHtml(AT.barHtml(ctx, map, { canEdit: canDraw(ctx, map) })) : ''}${offline ? '' : `<div class="row between ct-top" data-key="cttop">${modeSwitch(ctx, map, s)}${ctx.ui.ct ? zoomTools(ctx, `map-${map.id}`) : ''}</div>`}${editing ? '' : bar}${pq.loading ? skel(1) : pq.error ? errBox(ctx, pq.error) : stage(ctx, map, pins, s, bd, rg, dj)}${describe(ctx, map, s)}<p class="hint ct-zhint">${th('mj.zoom.hint')}</p></div>
      <div class="mj-map-col" id="c42-col" data-key="mcol">${editing ? bar : ''}${side(ctx, map, pins, places, s, bd, rg, dj)}</div></div>`;
}

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'carte', title: 'nav.carte', icon: 'map', nav: true, order: 34 };
export default {
  ...lazy,
  onLeave(ctx) {
    const map = curMap(ctx);
    if (map && ED.peekEditor(map.id)) flushEditor(ctx, map.id);
  },
  render: renderView,
  keys: {
    ct: (ev, el, ctx) => {
      const map = curMap(ctx);
      if (!map) return false;
      const s = shown(ctx, map);
      const m = s.m;
      const id = `map-${map.id}`;
      const tool = activeTool(ctx, m);
      const aiming = !!(ctx.ui.mode || tool);
      const k = ev.key;
      // plateau (mode « Voir ») : flèches sur le jeton choisi, Suppr, Échap
      if (!ctx.ui.ct && !ctx.ui.mode) { const c = boardCtx(ctx); if (c && BD.onKey(ctx, c.map, c.m, c.bd, ev)) return true; }
      // (Ctrl+Z, Suppr, V, E… : installKeys, valables dans toute la vue)
      if (k === 'Escape' && aiming) {
        // Échap : quitte le mode repère, ou l'éditeur (retour à « Voir », après enregistrement)
        if (ctx.ui.mode) ctx.set({ mode: '', draft: [] });
        else { flushEditor(ctx, map.id); ctx.set({ ct: '', tool: null, calib: null, asPlayers: false, preview: null, anchor: null }); }
        return true;
      }
      const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      // « Sélectionner » avec un élément choisi : les flèches le déplacent d'une case (Maj : de cinq)
      if (tool?.kind === 'select' && dirs[k] && !ev.altKey) {
        const ed = ED.peekEditor(map.id);
        if (ed && ED.selection(ed)) { nudgeSel(ctx, map, ed, dirs[k][0], dirs[k][1], ev.shiftKey ? 5 : 1); return true; }
      }
      // 4.0 (finitions-c) : Mur fin, Porte/fenêtre : Alt + flèche choisit le bord de la case visée (annoncé)
      if (outilBord(tool) && m?.kind === 'square' && dirs[k] && ev.altKey) {
        ctx.set({ bord: BORD_FLECHE[k] });
        ctx.announce?.(ctx.t('fc.bord.vise', { bord: ctx.t('fc.bord.' + BORD_FLECHE[k]), cell: cellName(m, cellAt(m, kcOf(ctx)[0] * m.width, kcOf(ctx)[1] * m.height)) }));
        return true;
      }
      if (aiming && dirs[k]) { moveKc(ctx, map, m, dirs[k][0], dirs[k][1], ev.shiftKey); return true; }
      if (aiming && (k === 'Enter' || k === ' ')) { const [x, y] = kcOf(ctx); applyAt(ctx, map, outilBord(tool) && m?.kind === 'square' ? pointDuBord(ctx, m) : { x, y }, s); return true; }
      if (dirs[k]) { stPan(id, -dirs[k][0] * 50, -dirs[k][1] * 50); return true; }
      if (k === '+' || k === '=') { stZoom(id, 1.25); return true; }
      if (k === '-' || k === '_') { stZoom(id, 1 / 1.25); return true; }
      if (k === '0') { stReset(id); return true; }
      return false;
    },
  },
  binds: {
    ...BD.boardBinds,
    'calib-cell': (v, ctx) => calibSet(ctx, 'cell', Number(v)),
    'calib-ox': (v, ctx) => calibSet(ctx, 'ox', Number(v)),
    'calib-oy': (v, ctx) => calibSet(ctx, 'oy', Number(v)),
  },
  forms: {
    'ct-note': avecEditeur((form, ctx, values) => {
      const map = curMap(ctx);
      if (!map || ctx.ui.cell == null) return;
      const ed = ED.editorOf(map);
      ED.setNote(ed, ctx.ui.cell, String(values.note || ''));
      scheduleSave(ctx, map.id, 50);
      ctx.toast(ctx.t('cartes.cell.noteSaved'), { type: 'ok' });
    }),
  },
  actions: {
    ...BD.boardActions({ curMap, model: (ctx, map) => shown(ctx, map).m, justHandled: stJustHandled, point: stPoint }),
    ...RG.regionActions({
      curMap, model: (ctx, map) => shown(ctx, map).m,
      pinAt: (ctx, map, i) => { const m = shown(ctx, map).m; if (!m) return false; const [x, y] = cellCenter(m, i); return pinForm(ctx, map, 'pin', { x: x / m.width, y: y / m.height }, { rumors: true }); },
    }),
    ...DJ.dungeonActions({ curMap, model: (ctx, map) => shown(ctx, map).m, scheduleSave, flush: flushEditor, historyStep }),
    ...PL.pleinActions({ curMap }),
    'mj-pz': (el) => { const id = el.dataset.pzId; if (el.dataset.op === 'in') stZoom(id, 1.4); else if (el.dataset.op === 'out') stZoom(id, 1 / 1.4); else stReset(id); },
    'c4-hab': (el, ctx) => { const r = !habReplie(); try { globalThis.localStorage?.setItem(HAB_CLE, r ? 'replie' : ''); } catch { /* stockage refusé */ } ctx.announce?.(ctx.t(r ? 'c4.hab.montrer' : 'c4.hab.replier')); app.render(); },
    'ct-relief': (el, ctx) => { const id = el.dataset.pzId; const on = stSetRelief(id, !stRelief(id)); ctx.announce?.(ctx.t(on ? 'cv.relief.onNow' : 'cv.relief.offNow')); app.render(); },
    'map-new': avecEditeur((el, ctx) => newMapSheet(ctx)),
    'lieu-new': avecEditeur((el, ctx) => { if (isGm(ctx)) LX.lieuSheet(ctx, { allMaps }); }),
    'lieu-pin': avecEditeur((el, ctx) => { const pin = findPin(ctx, el.dataset.id); if (pin && isGm(ctx)) LX.lieuSheet(ctx, { allMaps }, { pin }); }),
    'map-pick': (el, ctx) => { const prev = curMap(ctx); if (prev && ED.peekEditor(prev.id)) flushEditor(ctx, prev.id); ctx.set({ mapId: el.value, sel: null, mode: '', draft: [], cell: null, ct: '', calib: null, asPlayers: false, pal: null, tool: null, tok: null, bt: '', ruler: null, tplDraft: null, djRoom: null, djTrap: null }); },
    'map-mode': (el, ctx) => { ctx.set({ mode: ctx.ui.mode === el.dataset.m ? '' : el.dataset.m, draft: [], kc: ctx.ui.kc || [0.5, 0.5], bt: '', tok: null }); },
    'map-tap': async (el, ctx, ev) => {
      if (stJustHandled()) return;
      const mode = ctx.ui.mode;
      const map = curMap(ctx);
      if (!map) return;
      const p = stPoint(el, ev);
      if (!mode) {
        if (ctx.ui.ct) return;
        const s = shown(ctx, map);
        if (s.m) { const i = cellAt(s.m, p.x * s.m.width, p.y * s.m.height); ctx.set({ sel: null, tok: null, cell: i >= 0 && ctx.ui.cell !== i ? i : null }); } else if (ctx.ui.sel) ctx.set({ sel: null });
        return;
      }
      ctx.ui.kc = [p.x, p.y];
      await applyAt(ctx, map, p, null);
    },
    'map-kc-apply': async (el, ctx) => { const map = curMap(ctx); if (!map) return; const [x, y] = kcOf(ctx); await applyAt(ctx, map, { x, y }, shown(ctx, map)); },
    'map-pos-form': async (el, ctx) => {
      const map = curMap(ctx);
      if (!map || !ctx.ui.mode) return;
      const [x0, y0] = kcOf(ctx);
      const v = await ctx.form({
        title: ctx.t('cartes.pos.title'),
        fields: [{ id: 'x', label: ctx.t('cartes.pos.x'), type: 'number', min: 0, max: 100, value: Math.round(x0 * 100), required: true }, { id: 'y', label: ctx.t('cartes.pos.y'), type: 'number', min: 0, max: 100, value: Math.round(y0 * 100), required: true }],
        ok: ctx.t('ui.ok'),
      });
      if (!v) return;
      const pt = { x: Math.max(0, Math.min(1, Number(v.x) / 100)), y: Math.max(0, Math.min(1, Number(v.y) / 100)) };
      ctx.ui.kc = [pt.x, pt.y];
      await applyAt(ctx, map, pt, null);
    },
    'map-path-done': async (el, ctx) => {
      const map = curMap(ctx);
      const draft = ctx.ui.draft || [];
      if (!map || draft.length < 2) return;
      const ok = await pinForm(ctx, map, 'path', { x: draft[0][0], y: draft[0][1], path: draft });
      if (ok) ctx.set({ mode: '', draft: [] });
    },
    'map-pin': (el, ctx) => {
      if (stJustHandled()) return;
      const sel = ctx.ui.sel === el.dataset.id ? null : el.dataset.id;
      // 4.0 (cartes-v4-2) : en plein cadre, le détail d'un repère s'ouvre dans le panneau (hors de la carte), jamais par-dessus
      ctx.set({ sel, cell: null, ...(sel && PL.pleinActif() ? { c42pan: true } : {}) });
      if (sel && PL.pleinActif()) PL.montrerDetail();
    },
    'map-focus': (el, ctx) => {
      const p = findPin(ctx, el.dataset.id);
      const map = curMap(ctx);
      if (!p || !map) return;
      ctx.set({ sel: p.id, cell: null });
      const k = kindOf(p);
      const [x, y] = k === 'path' ? p.data.path[0] : [p.data.x, p.data.y];
      requestAnimationFrame(() => stFocus(`map-${map.id}`, x, y, k === 'zone' ? 1.5 : 2.5));
    },
    'map-reveal': async (el, ctx) => {
      const p = findPin(ctx, el.dataset.id);
      if (!p) return;
      const gm = isGm(ctx);
      if (!(await ctx.confirm(ctx.t(gm ? 'mj.map.revealQ' : 'mj.map.publishPinQ', { title: p.title }), { title: ctx.t(gm ? 'mj.map.reveal' : 'mj.publish.title'), ok: ctx.t(gm ? 'mj.map.reveal' : 'mj.publish.ok') }))) return;
      await patchData(ctx, p, (d) => ({ ...d, revealed: true }), { extra: { visibility: 'group' } });
      ctx.toast(ctx.t('mj.map.revealed', { title: p.title }), { type: 'ok' });
      ctx.pushUndo(ctx.t('mj.map.reveal'), async () => { const cur = await ctx.api.get(ctx.path(`/entries/${p.id}`)); await patchData(ctx, cur, (d) => ({ ...d, revealed: false }), { extra: { visibility: gm ? 'gm' : 'private' } }); });
    },
    'map-hide': async (el, ctx) => {
      const p = findPin(ctx, el.dataset.id);
      if (!p || !(await ctx.confirm(ctx.t('mj.map.hideQ', { title: p.title }), { ok: ctx.t('mj.map.hide') }))) return;
      await patchData(ctx, p, (d) => ({ ...d, revealed: false }), { extra: { visibility: 'gm' } });
    },
    'map-pin-del': async (el, ctx) => { const p = findPin(ctx, el.dataset.id); if (p) await deletePin(ctx, p); },
    // 4.0 (lieux-ville, lieux-chateau) : entrer dans un lieu notable (taverne, boutique, maison, temple, château : la
    // feuille « Générer un lieu » réglée sur lui ; sinon sa fiche, créée au besoin : _lieu-entrer.js)
    'lv-entrer': async (el, ctx) => {
      const p = findPin(ctx, el.dataset.id);
      if (!p) return;
      // repère déjà relié à un bâtiment généré : on y entre ; lieu sans intérieur encore : « Générer un lieu » réglé sur lui
      const lien = p.data?.entryId;
      if (lien && allMaps(ctx).some((x) => x.id === lien)) { ctx.go(ctx.href({ cid: ctx.cid, view: 'carte', id: lien })); return; }
      // le MJ peut générer l'intérieur : l'éditeur (lieux générés) arrive d'abord ; sans lui, on entre comme un joueur
      const preset = isGm(ctx) && (await chargerEditeur()) ? LV.presetBatiment(p, LX.TYPES_BATIMENT, LX.VARIANTES) : null;
      if (preset) { LX.lieuSheet(ctx, { allMaps }, { pin: p, preset }); return; }
      await LV.entrerLieu(ctx, p, curMap(ctx));
    },
    'map-publish': async (el, ctx) => {
      const m = findMap(ctx, el.dataset.id);
      if (!m || !(await confirmPublish(ctx, ctx.t('mj.map.publishConfirm')))) return;
      if (ED.peekEditor(m.id)) await flushEditor(ctx, m.id);
      // l'image publiée : l'image masquée sous brouillard (le serveur ne publie jamais l'image d'origine d'une carte sous brouillard)
      const pub = publicImageOf(m.data);
      if (pub) await ctx.api.patch(ctx.path(`/assets/${pub}`), { visibility: 'group' }, { queue: false });
      await ctx.api.post(ctx.path(`/entries/${m.id}/visibility`), { visibility: 'group' }, { queue: false });
      refreshEntries(ctx);
      ctx.toast(ctx.t('mj.map.published', { title: m.title }), { type: 'ok' });
    },
    // ---- éditeur
    'ct-mode': async (el, ctx) => {
      const map = curMap(ctx);
      if (!map) return;
      const m = el.dataset.m || '';
      if (!m) { await flushEditor(ctx, map.id); ctx.set({ ct: '', tool: null, calib: null, asPlayers: false, preview: null, anchor: null }); return; }
      if (!(await chargerEditeur())) return; // 4.0 (poids-2) : l'éditeur arrive au geste (parti dès le doigt posé)
      if (!hasGrid(map.data) && !ED.peekEditor(map.id)) {
        // pas encore de grille : calage (sur l'image ou le parchemin)
        ctx.set({ ct: 'draw', mode: '', calib: ED.defaultCalib('hex', Number(map.data?.width) || 1200, Number(map.data?.height) || 900, !map.data?.image), tool: null });
        return;
      }
      ED.editorOf(map);
      ctx.set({ ct: m, mode: '', tool: null, calib: null, sel: null, kc: ctx.ui.kc || [0.5, 0.5] });
    },
    'ct-tool': (el, ctx) => {
      const map = curMap(ctx); const ed = map && ED.peekEditor(map.id);
      // changer d'outil garde la sélection seulement pour « Sélectionner »
      if (ed && el.dataset.t !== 'select') ed.sel = null;
      ctx.set({ tool: el.dataset.t, anchor: null, preview: null });
    },
    'ct-pal': (el, ctx) => {
      const map = curMap(ctx); const ed = map && ED.peekEditor(map.id); if (!ed) return;
      const pal = el.value === 'terrain' ? 'terrain' : el.value === 'plan' ? 'plan' : 'dungeon';
      const cur = ED.toolDef(ed.m, 'draw', ctx.ui.tool);
      if (pal === 'plan') { ctx.set({ pal, tool: cur?.plan || cur?.id === 'select' || cur?.id === 'label' || cur?.id === 'symbol' ? ctx.ui.tool : 'p-wall' }); return; }
      // l'outil de peinture de l'autre palette laisse la place à « Sélectionner »
      const keep = !cur || !cur.code && !cur.plan && cur.id !== 'room' && cur.id !== 'road' && cur.id !== 'village';
      if (ED.setPalette(ed, pal)) scheduleSave(ctx, map.id, 600);
      ctx.set({ pal, tool: keep ? ctx.ui.tool : 'select' });
    },
    'ct-erase': (el, ctx) => ctx.set({ erase: el.value === 'cells' ? 'cells' : 'items' }),
    'ct-sel-close': (el, ctx) => { const map = curMap(ctx); const ed = map && ED.peekEditor(map.id); if (ed) ed.sel = null; ctx.render(); },
    'ct-sel-del': (el, ctx) => { const map = curMap(ctx); if (map) deleteSelected(ctx, map); },
    'ct-sel-secret': (el, ctx) => {
      const map = curMap(ctx); const ed = map && ED.peekEditor(map.id); const sel = ed && ED.selection(ed);
      if (!sel?.item || !ED.patchItem(ed, sel.t, sel.item.id, { gm: !sel.item.gm })) return;
      scheduleSave(ctx, map.id, 300);
    },
    'ct-sel-edit': async (el, ctx) => {
      const map = curMap(ctx); const ed = map && ED.peekEditor(map.id); const sel = ed && ED.selection(ed);
      if (!sel?.item) return;
      if (sel.t === 'label') { await labelForm(ctx, map, ed, { x: sel.item.x / ed.m.width, y: sel.item.y / ed.m.height }, sel.item); return; }
      if (sel.t === 'pitem') { if (await PLX.itemForm(ctx, ed, sel.item, (ctx.store.get(mapsKey(ctx))?.items || []).filter((x) => x.id !== map.id))) scheduleSave(ctx, map.id, 300); return; }
      const v = await ctx.form({
        title: ctx.t('cartes.sym.editTitle'),
        fields: [
          { id: 's', label: ctx.t('cartes.sym.pick'), type: 'select', value: sel.item.s, options: SYMBOLS.map((x) => [x, ctx.t('cartes.sym.' + x)]), full: true },
          { id: 'gm', label: ctx.t('cartes.secret'), type: 'checkbox', value: !!sel.item.gm, hint: ctx.t(ed.m.kind === 'hex' ? 'q2.map.secretHintHex' : 'cartes.secretHint') },
        ],
        ok: ctx.t('ui.save'),
      });
      if (!v || !ED.patchItem(ed, 'symbol', sel.item.id, { s: SYMBOLS.includes(v.s) ? v.s : sel.item.s, gm: !!v.gm })) return;
      scheduleSave(ctx, map.id, 300);
    },
    'ct-convert': (el, ctx) => { const map = curMap(ctx); const ed = map && ED.peekEditor(map.id); if (ed) convertSheet(ctx, map, ed); },
    'ct-brush': (el, ctx) => ctx.set({ brush: Number(el.value) || 1 }),
    'ct-bord': (el, ctx) => ctx.set({ bord: BORDS.includes(el.value) ? el.value : 'n' }),
    'ct-sym': (el, ctx) => ctx.set({ sym: SYMBOLS.includes(el.value) ? el.value : 'star', symGm: el.value === 'trap' ? true : ctx.ui.symGm }),
    'ct-symgm': (el, ctx) => ctx.set({ symGm: el.checked }),
    'ct-asplayers': (el, ctx) => ctx.set({ asPlayers: el.checked }),
    'ct-undo': (el, ctx) => { const map = curMap(ctx); if (map) historyStep(ctx, map, -1); },
    'ct-redo': (el, ctx) => { const map = curMap(ctx); if (map) historyStep(ctx, map, 1); },
    'ct-regen': (el, ctx) => {
      const map = curMap(ctx); const ed = map && ED.peekEditor(map.id); if (!ed) return;
      if (LX.estLieuGenere(ed.m)) LX.regenBatimentSheet(ctx, map, ed, { allMaps, scheduleSave, historyStep });
      else regenSheet(ctx, map, ed);
    },
    'ct-fog-all': async (el, ctx) => {
      const map = curMap(ctx); const ed = map && ED.peekEditor(map.id); if (!ed) return;
      const on = el.dataset.on === '1';
      if (!(await ctx.confirm(ctx.t(on ? 'cartes.fog.allQ' : 'cartes.fog.noneQ'), { ok: ctx.t(on ? 'cartes.fog.all' : 'cartes.fog.none') }))) return;
      ED.revealAll(ed, on); scheduleSave(ctx, map.id, 200);
    },
    'ct-fog-toggle': async (el, ctx) => {
      const map = curMap(ctx); const ed = map && ED.peekEditor(map.id); if (!ed) return;
      const on = el.dataset.on === '1';
      if (!(await ctx.confirm(ctx.t(on ? (ed.m.kind === 'hex' ? 'q2.map.fogOnQHex' : 'cartes.fog.onQ') : 'cartes.fog.offQ'), { ok: ctx.t(on ? 'cartes.fog.on' : 'cartes.fog.off') }))) return;
      ED.setFog(ed, on); scheduleSave(ctx, map.id, 200);
    },
    'ct-announce': async (el, ctx) => {
      const map = curMap(ctx); const ed = map && ED.peekEditor(map.id); if (!ed) return;
      ed.announce = true;
      await saveNow(ctx, map.id);
      if (!ed.announce) ctx.toast(ctx.t('cartes.fog.announced'), { type: 'ok' });
    },
    'ct-calib': (el, ctx) => {
      const map = curMap(ctx); const ed = map && ED.peekEditor(map.id); if (!ed) return;
      const m = ed.m;
      ctx.set({ calib: { kind: m.kind, orient: m.orient, cell: m.cell, ox: m.ox, oy: m.oy, w: m.width, h: m.height, ...(m.image ? {} : { noImage: true }) } });
    },
    'ct-calib-set': (el, ctx) => calibSet(ctx, el.dataset.k, el.value),
    'ct-calib-cancel': (el, ctx) => ctx.set({ calib: null }),
    'ct-calib-apply': async (el, ctx) => {
      const map = curMap(ctx);
      const c = ctx.ui.calib;
      if (!map || !c) return;
      const ed = ED.peekEditor(map.id) || (hasGrid(map.data) ? ED.editorOf(map) : null);
      const base = ed?.m || null;
      const next = ED.calibModel(c, base);
      if (base && base.fogOn && base.rev.includes('r') && next.rev !== base.rev && !(await ctx.confirm(ctx.t(base.kind === 'hex' ? 'q2.map.calibResetHex' : 'cartes.calib.resetQ'), { ok: ctx.t('cartes.calib.apply') }))) return;
      next.image = map.data?.image || null;
      if (!base) next.fogOn = isFogged(map.data) || isGm(ctx);
      const e2 = ed || ED.editorFromModel(map, next);
      if (ed) { ED.checkpoint(ed); Object.assign(ed.m, next); ed.maskDirty = true; }
      ctx.set({ calib: null, ct: e2.m.fogOn ? 'fog' : 'draw', tool: null });
      scheduleSave(ctx, map.id, 50);
    },
    'ct-calib-remove': async (el, ctx) => {
      const map = curMap(ctx); if (!map) return;
      if (!(await ctx.confirm(ctx.t('cartes.calib.removeQ'), { danger: true, ok: ctx.t('cartes.calib.remove') }))) return;
      ED.dropEditor(map.id);
      const d = { ...(map.data || {}) };
      for (const k of ['grid', 'fog', 'labels', 'symbols', 'rooms', 'notes', 'gen', 'playerImage']) delete d[k];
      await ctx.api.patch(ctx.path(`/entries/${map.id}`), { data: d, ifVersion: map.version }, { queue: false, label: 'note' });
      refreshEntries(ctx);
      ctx.set({ ct: '', calib: null, tool: null });
    },
    'ct-cell-close': (el, ctx) => ctx.set({ cell: null }),
    'ct-cell-rev': avecEditeur((el, ctx) => {
      const map = curMap(ctx); if (!map || ctx.ui.cell == null) return;
      const ed = ED.editorOf(map);
      ED.setRevealed(ed, ctx.ui.cell, el.dataset.on === '1');
      scheduleSave(ctx, map.id, 50);
    }),
    'ct-label-focus': (el, ctx) => {
      const map = curMap(ctx); const s = map && shown(ctx, map); if (!s?.m) return;
      stFocus(`map-${map.id}`, Number(el.dataset.x) / s.m.width, Number(el.dataset.y) / s.m.height, 2);
    },
    'ct-png': avecEditeur(async (el, ctx) => {
      const map = curMap(ctx); if (!map) return;
      let s = shown(ctx, map);
      // « PNG pour les joueurs » (MJ ou auteur) : la carte projetée comme pour le groupe (brouillard, secrets, image
      // masquée), sans repère caché ni jeton caché
      if (el.dataset.for === 'players' && fullView(ctx, map)) {
        const pd = projectMapData(map.data || {});
        let pm = null; try { pm = hasGrid(pd) ? decodeMap(pd) : null; } catch (e) { pm = null; }
        s = { m: pm, view: 'player', editing: false, image: pd.image || null };
      }
      const pins = (ctx.store.get(pinsKey(ctx, map.id))?.items || []).filter((p) => kindOf(p) !== 'path' && (s.view === 'full' || !hiddenPin(p))).map((p) => ({ x: p.data.x, y: p.data.y, title: p.title }));
      el.disabled = true;
      try {
        const m = s.m || { kind: 'square', cols: 1, rows: 1, n: 1, cell: 32, ox: 0, oy: 0, cells: SQ.empty, feat: '', rev: 'r', fogOn: false, labels: [], symbols: [], width: Number(map.data?.width) || 1200, height: Number(map.data?.height) || 900 };
        // plateau de jeu (2.2) : jetons et gabarits ; un export « comme les joueurs » n'a jamais un jeton caché
        const layer = s.m && !(s.editing && s.view === 'full') ? BD.exportLayer(ctx, map, s.m, { full: s.view === 'full' }) : '';
        const blob = await ED.exportPng(m, { imageUrl: s.image ? assetUrl(ctx, s.image) : '', pins, view: s.view, layer, title: map.title, t: ctx.t, lang: getLang() });
        if (!blob) throw new Error('PNG');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `${String(map.title || 'carte').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80)}.png`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        const hid = layer && s.view === 'full' ? (ctx.store.get(BD.boardKey(ctx, map.id))?.board?.tokens || []).filter((t) => t.hidden).length : 0;
        ctx.toast(hid ? ctx.t('plateau.export.gm', { n: hid }) : ctx.t('cartes.exported'), { type: 'ok', ...(hid ? { ms: 7000 } : {}) });
      } finally { el.disabled = false; }
    }),
    ...AT.atlasActions({ curMap, pinsKey, flush: flushEditor }),
    // 4.0 (plans-lieux) : outils du bâtiment, étages
    ...PLX.planActions({
      curMap, scheduleSave, flush: flushEditor, allMaps,
      create: async (ctx, body) => {
        if (body.visibility === 'group' && !(await confirmPublish(ctx, ctx.t('mj.map.publishConfirm')))) return null;
        const created = await ctx.api.post(ctx.path('/entries'), { type: 'map', ...body }, { queue: false, label: 'note' });
        refreshEntries(ctx);
        return created;
      },
    }),
  },
};

/** Réglage du calage (aperçu en direct). */
function calibSet(ctx, k, v) {
  const map = curMap(ctx);
  if (!map) return;
  const c = { ...(ctx.ui.calib || ED.defaultCalib('hex', Number(map.data?.width) || 1200, Number(map.data?.height) || 900, !map.data?.image)) };
  if (k === 'kind') { c.kind = v === 'square' ? 'square' : 'hex'; } else if (k === 'orient') c.orient = v === 'pointy' ? 'pointy' : 'flat';
  else if (Number.isFinite(v)) c[k] = k === 'cell' ? Math.max(4, Math.min(2000, v)) : Math.max(-4000, Math.min(4000, v));
  ctx.ui.calib = c;
  // aperçu : un éditeur provisoire n'est pas créé ; la scène dessine la grille du calage
  ctx.render();
}

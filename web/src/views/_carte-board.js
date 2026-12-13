/* Cartes 2.2 (chantier « combat ») : plateau de jeu dans la vue Carte — jetons posés par le MJ (personnages des joueurs,
   monstres et PNJ, trésors, pièges, objets, marqueurs), glissés au doigt ou à la souris (temps réel : les autres les
   voient bouger), déplacés aux flèches ; règle de mesure (cases, pieds, mètres) ; gabarits de zone (cône, sphère, ligne,
   cube) ; lien avec le combat partagé (placer les combattants, lancer le combat depuis la carte, tour en cours, PV et
   états en badge) ; réglages (les joueurs déplacent leur jeton, échelle, écran de table).
   Le serveur projette le plateau pour chacun (server/services/board.js) : un joueur ne reçoit jamais un jeton caché,
   celui d'un combattant caché ni celui posé sous le brouillard. Le client ne fait que refléter les droits reçus
   (canEdit : MJ ou auteur de la carte ; canMove : son propre jeton si le MJ le permet). */
import { P, conditionIcon } from '../core/icons.js';
import { esc } from '../core/util.js';
import { sheet } from '../core/dom.js';
import { app } from '../core/app.js';
import { store } from '../core/store.js';
import { getLang, termText } from '../core/i18n.js';
import { isGm, useMonsters } from './_mj.js';
import { modeJoueurs } from './_table-joueurs.js';
import { charsKey } from './_mj-pj.js';
import { indexMonsters, combatants as encCombatants } from './_mj-enc.js';
import { monsterName } from './_soiree-logic.js';
import { condText, hpWord } from './_soiree.js';
import { stState, stFocus, stFit, stKeepVisible, boite } from './_carte-stage.js';
import { tokenFace, templatesSvg, rulerSvg, hpRing, tokensBox, exportBoardSvg } from './_carte-tokens.js';
import { SIZES, SIZE_IDS, SHAPES, COLOR_IDS, snapToken, tokenDiameter, measure, ftOf, nextName, nearestFree, sizeFromSrd, playerColor, tokenFromCombatant, tokenCells, combatantsInTemplate, BOARD_LIMITS } from '../../../shared/board.js';
import { creatureName } from '../../../shared/creatures.js'; // 2.5 (J3) : jetons des créatures des personnages
import './_combat-zone.js'; // « Dégâts de zone » depuis un gabarit (2.3)
import { canAct } from './_combat-tour-monstre.js'; // 3.0 (lot 4, MJ2) : tour de monstre en un geste depuis la carte
import * as VIS from './_carte-vision.js'; // vision et lumière (2.5, M9)
import * as PL from './_carte-plan.js'; // 4.0 (plans-lieux) : portes des plans ouvertes en direct
import { cellAt, cellCenter, cellName, stepCell, hasGrid, UNKNOWN } from '../../../shared/mapdata.js';
import { moveBlocking, pathBlockedAt } from '../../../shared/plan.js'; // 4.0 (finitions-c) : murs et portes arrêtent le jeton
import { liveToken, onLiveToken, useCursors, cursorShown, showCursor } from './_presence.js'; // 2.13 (BK1) : gestes en direct ; 3.0 (VP43) : curseurs de chacun
// 3.1 (carte vivante : VP8, VP29, VP32) : jetons à portrait et états animés, gabarits de sort, déplacement case par case
import { noterDeplacementLocal, noterDirect } from '../core/carte-fx/index.js';
import { etatsAnimes, effetDuSort, gabaritDeForme, FX_TYPES } from '../core/carte-fx/logique.js';
import { portraitJeton } from './_carte-tokens.js';
import { cellulesVuesD } from './_carte-veil.js';
import { DAMAGE_TYPES } from '../../../shared/i18n-terms.js';
import { useRefData } from './_outils.js';
import { refKey } from '../core/ruleset.js';
import { SOLS } from './_carte-modele.js';
import { vieCartes } from './_carte-vie-pont.js'; // 4.0 (immersion-cartes)
import { regleClavier, gabaritClavier } from './_carte-clavier-logic.js';
import { echelleCase, distanceCases, joursAuSingulier } from '../../../shared/echelle.js'; // 4.0.2 : la règle suit l'échelle de la carte
import { regionKey } from './_carte-region.js'; // 3.2 (lot 10, UX9) : règle et gabarit au clavier

// icônes du plateau (24 × 24, trait, dessins originaux)
Object.assign(P, {
  ctMove: 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3',
  ctRuler: 'M3 17L17 3l4 4L7 21zM7 13l2 2M10 10l2 2M13 7l2 2',
  ctTpl: 'M4 20L20 8M4 20L16 4M16 4a14 14 0 0 1 4 4',
  ctToken: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9 10h.01M15 10h.01M8.5 14.5c2 2 5 2 7 0',
  ctFight: 'M5 3l9 9M3 5l2-2M14 12l-2 2 4 4 2-2zM19 3l-9 9M21 5l-2-2M10 12l2 2-4 4-2-2z',
  ctTv: 'M3 5h18v12H3zM8 21h8M12 17v4',
  cvRelief: 'M12 3l9 4.5-9 4.5-9-4.5zM3 12l9 4.5 9-4.5M3 16.5l9 4.5 9-4.5', // 3.1 (VP33) : plateau en relief
});

export const boardKey = (ctx, id) => ctx.path(`/entries/${id}/board`);
const combatKey = (ctx) => ctx.path('/combat');
const pct = (v) => `${(Math.min(1, Math.max(0, Number(v) || 0)) * 100).toFixed(3)}%`;
const newTokId = () => `t${Date.now().toString(36).slice(-6)}${Math.random().toString(36).slice(2, 7)}`;
const SHAPE_EN = { cone: ['Cone', 'Cône'], sphere: ['Sphere', 'Sphère'], line: ['Line', 'Ligne'], cube: ['Cube', 'Cube'] };
const SIZE_TERM = { T: ['Tiny', 'Très petite'], S: ['Small', 'Petite'], M: ['Medium', 'Moyenne'], L: ['Large', 'Grande'], H: ['Huge', 'Très grande'], G: ['Gargantuan', 'Gigantesque'] };
const TPL_FT = { cone: 15, sphere: 20, line: 30, cube: 15 };
const KIND_ICON = { pc: 'user', npc: 'users', monster: 'sword', treasure: 'coin', trap: 'flame', object: 'bag', marker: 'pin' };
/** Ordre d'affichage : objets et marqueurs dessous, grandes créatures ensuite, petites dessus. */
const LAYER = { marker: 0, trap: 1, treasure: 1, object: 1, npc: 2, monster: 2, pc: 3 };

const shapeName = (ctx, s) => ctx.termText(...(SHAPE_EN[s] || SHAPE_EN.sphere));
const sizeName = (ctx, s) => ctx.termText(...(SIZE_TERM[s] || SIZE_TERM.M));
const num = (ctx, v) => (ctx.fmtNum ? ctx.fmtNum(v) : String(v));
/** État de santé en texte simple (« En péril » est un terme de jeu ; un PNJ vaincu se dit « vaincu »). */
const hpText = (ctx, t, st) => (st === 'down' || st === 'dead' ? (t.k === 'pc' ? ctx.t('soiree.hp.' + st) : ctx.t('soiree.combat.defeated')) : st === 'bloodied' ? ctx.termText('Bloodied', 'En péril') : ctx.t('soiree.hp.' + st));

// ------------------------------------------------------------ données
/** Plateau de la carte (null sans grille : il faut des cases pour poser des jetons). */
export function useBoard(ctx, map) {
  if (!map || !hasGrid(map.data)) return null;
  const q = ctx.use(boardKey(ctx, map.id));
  const d = q.data;
  return { q, b: d?.board || null, canEdit: !!d?.canEdit, canMove: !!d?.canMove, loading: q.loading && !d };
}
/** Combat en cours (projeté par le serveur pour ce lecteur). */
const useCombat = (ctx) => ctx.use(combatKey(ctx)).data?.current || null;
const combatantOf = (combat, t) => (combat && t.combatantId ? (combat.order || []).find((c) => c.id === t.combatantId) || null : null);
/** Ce lecteur peut-il déplacer ce jeton ? (le serveur décide ; ceci n'évite que les gestes voués au refus) */
export const canDrag = (ctx, bd, t) => !!bd && !ctx.ui.mode && (bd.canEdit || (bd.canMove && bd.b?.playersMove && !!t.ctrl && t.ctrl === ctx.me?.id && !t.hidden));
const tokenById = (bd, id) => (bd?.b?.tokens || []).find((t) => t.id === id) || null;

/** Jeton déplacé tout de suite à l'écran (avant la réponse du serveur). */
function patchLocal(ctx, map, fn) {
  ctx.store.patch(boardKey(ctx, map.id), (d) => (d ? { ...d, board: fn({ ...d.board, tokens: [...(d.board?.tokens || [])], templates: [...(d.board?.templates || [])] }) } : d));
}
/** Une opération sur le plateau ; la réponse (plateau projeté pour moi) remplace ce qui est affiché. */
async function send(ctx, map, body, { quiet = false } = {}) {
  try {
    const res = await ctx.api.post(boardKey(ctx, map.id), body, { queue: false, label: 'note' });
    if (!quiet) ctx.store.set(boardKey(ctx, map.id), res);
    return res;
  } catch (e) {
    ctx.store.invalidate(boardKey(ctx, map.id), { exact: true });
    if (!quiet) ctx.toast(e.message, { type: 'error' });
    throw e;
  }
}

// ------------------------------------------------------------ dessin dans la scène
/** Options du visage d'un jeton : PV en anneau, états, tour en cours, caché, choisi. */
function faceOpts(ctx, t, combat, { sel = false, name = false } = {}) {
  const c = combatantOf(combat, t);
  const conds = c ? (c.conditions || []).length + (c.exhaustion ? 1 : 0) : 0;
  const first = c && (c.conditions || [])[0];
  // 3.1 : portrait du personnage (liste des personnages telle que le lecteur la reçoit), états animés du combattant
  // projeté (un état ou une concentration que le MJ cache n'y est pas : rien ne les trahit)
  const ch = t.k === 'pc' && t.charId ? (ctx.store.get(charsKey(ctx))?.items || []).find((x) => x.id === t.charId) : null;
  return { hp: c ? hpRing(c) : null, conds, condPath: conds === 1 && first ? P[conditionIcon(first)] || '' : '', turn: !!(combat && c && combat.turnId === c.id), hidden: !!t.hidden, sel, name, etats: etatsAnimes(c), portrait: ch ? portraitJeton(ch, { cid: ctx.cid }) : c?.visual?.url ? { img: `${c.visual.url}?v=${encodeURIComponent(c.visual.v || '')}` } : null, uid: `m-${t.id}` }; // 4.0 (finitions-b) : visuel du monstre
}
/** Nom lisible d'un jeton pour les lecteurs d'écran : nom, genre, taille, PV et états connus, tour, caché. */
function tokenLabel(ctx, t, combat) {
  const c = combatantOf(combat, t);
  const bits = [t.name || ctx.t('plateau.k.' + t.k), ctx.t('plateau.k.' + t.k)];
  if (SIZES[t.size] && t.k !== 'marker') bits.push(sizeName(ctx, t.size));
  if (c?.hpState) bits.push(hpText(ctx, t, c.hpState));
  for (const k of c?.conditions || []) bits.push(condText(k, k === 'exhaustion' ? c.exhaustion : 0));
  if (combat && c && combat.turnId === c.id) bits.push(ctx.t('plateau.turnNow'));
  if (t.hidden) bits.push(ctx.t('plateau.hiddenShort'));
  return bits.filter(Boolean).join(' · ');
}

/**
 * Distance (texte court sur la carte, texte complet pour le panneau) de la case a à la case b, à l'échelle de la carte
 * (4.0.2, shared/echelle.js) : en kilomètres ou milles et jours de marche sur une région (réglages de sa carte de
 * région), en mètres et pieds ailleurs (pieds par case du plateau).
 */
export function rulerText(ctx, map, m, b, a, z, long = false) {
  const r = measure(m, a, z, b);
  if (!r) return '';
  const unit = m.kind === 'hex' ? 'hex' : 'sq';
  const d = distanceCases(r.cells, echelleCase(m, { region: map ? ctx.store.get(regionKey(ctx, map.id))?.region || null : null, board: b }));
  if (d.mi !== undefined) {
    const v = { n: r.cells, km: num(ctx, d.km), mi: num(ctx, d.mi), j: num(ctx, d.jours) };
    const txt = ctx.t(`plateau.rule.${long ? 'long' : 'short'}.rg.${unit}`, v);
    return long ? `${txt} · ${ctx.t(joursAuSingulier(d.jours, getLang()) ? 'pe.ech.jour' : 'pe.ech.jours', v)}` : txt;
  }
  return ctx.t(`plateau.rule.${long ? 'long' : 'short'}.${unit}`, { n: r.cells, ft: num(ctx, d.ft), m: num(ctx, d.m) });
}
const tplLabel = (ctx, tpl) => ctx.t('plateau.tpl.label', { shape: shapeName(ctx, tpl.shape), ft: num(ctx, tpl.size), m: num(ctx, Math.round(tpl.size * 0.3 * 10) / 10) });
/** Étiquette sur la carte (place comptée) : la forme dans la langue de l'interface seule ; le panneau garde le terme de jeu. */
const tplMapLabel = (ctx, tpl) => ctx.t('plateau.tpl.label', { shape: ctx.t('plateau.shape.' + tpl.shape), ft: num(ctx, tpl.size), m: num(ctx, Math.round(tpl.size * 0.3 * 10) / 10) });

/**
 * Jetons et gabarits pour l'export PNG de la carte (unités de carte). full : la vue complète du MJ (cachés marqués, PV et
 * états) ; sinon l'export est destiné aux joueurs : le MJ qui « voit comme les joueurs » reçoit le plateau projeté comme
 * pour le groupe (le plateau d'un joueur l'est déjà par le serveur). '' sans plateau.
 */
export function exportLayer(ctx, map, m, { full = false } = {}) {
  if (!m || !map || !hasGrid(map.data)) return '';
  const d = ctx.store.get(boardKey(ctx, map.id));
  const b = d?.board;
  if (!b || (!(b.tokens || []).length && !(b.templates || []).length && !b.vision?.on)) return '';
  const combat = ctx.store.get(combatKey(ctx))?.current || null;
  const hidden = (combat?.order || []).filter((c) => c.hidden).map((c) => c.id);
  // vision activée (2.5) : l'export des joueurs a leur voile et seulement les jetons que voit le groupe
  const veil = full && d.canEdit ? '' : VIS.exportVeil(ctx, map, m, d, hidden);
  return veil + exportBoardSvg(m, b, {
    full: full && !!d.canEdit,
    // plateau complet (MJ, auteur) : projeté ici avec la vraie carte ; celui d'un joueur l'a déjà été par le serveur
    // (avec la vision, sa carte, déjà projetée, sert à relire la vue du groupe : projection à l'identique)
    mapData: d.canEdit || b.vision?.on ? map.data : null,
    hiddenCombatants: hidden,
    sight: VIS.exportSight(ctx, map, b),
    face: (t) => faceOpts(ctx, t, combat),
    label: (tpl) => tplMapLabel(ctx, tpl),
  });
}

/**
 * Calque du plateau dans la scène (mêmes unités que la carte) : gabarits, règle, jetons (boutons, saisissables quand on
 * peut les déplacer). m : modèle affiché ; bd : useBoard.
 */
export function layerHtml(ctx, map, m, bd) {
  if (!m || !bd?.b) return '';
  const combat = bd.b.tokens.some((t) => t.combatantId) ? useCombat(ctx) : null;
  if (bd.b.tokens.some((t) => t.k === 'pc' && t.charId)) ctx.use(charsKey(ctx)); // 3.1 : portraits dans les jetons
  // MJ qui « voit comme les joueurs » (vision et lumière, 2.5) : le plateau projeté comme pour le groupe
  const sb = VIS.previewBoard(ctx, map, bd, (combat?.order || []).filter((c) => c.hidden).map((c) => c.id));
  const b = sb.b;
  const W = m.width, H = m.height;
  const drag = TD.t === 'tok' && TD.map === map.id ? TD : null;
  const draft = ctx.ui.tplDraft && ctx.ui.tplDraft.map === map.id ? ctx.ui.tplDraft : null;
  const ruler = TD.t === 'ruler' && TD.map === map.id ? TD : ctx.ui.ruler && ctx.ui.ruler.map === map.id ? ctx.ui.ruler : null;
  let rulerPart = '';
  if (ruler && ruler.a >= 0 && ruler.z >= 0) rulerPart = rulerSvg(m, ruler.a, ruler.z, rulerText(ctx, map, m, b, ruler.a, ruler.z));
  else if (drag && drag.moved) {
    const z = cellAt(m, drag.x, drag.y);
    if (drag.cell0 >= 0 && z >= 0 && z !== drag.cell0) rulerPart = rulerSvg(m, drag.cell0, z, rulerText(ctx, map, m, b, drag.cell0, z));
  }
  // 3.1 : joueurs (et MJ qui voit comme eux), gabarits découpés aux cases vues ; jamais dessinés sur le brouillard
  const seesAll = !!sb.canEdit && !sb.preview;
  const tpls = templatesSvg(m, b.templates, { board: b, label: (tpl) => tplMapLabel(ctx, tpl), draft: draft ? { ...draft, id: 'draft' } : null, clip: seesAll ? null : cellulesVuesD(m, b, false), clipId: `cv-tplclip-${map.id}` });
  const veil = VIS.layerVeil(ctx, m, sb, drag ? (t) => (t.id === drag.id ? { x: drag.x, y: drag.y } : t) : null);
  const svg = veil || tpls || rulerPart ? `<svg class="ct-board-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true" focusable="false">${veil}${tpls}${rulerPart}</svg>` : '';
  const unseen = VIS.unseenIds(m, sb);
  const sel = ctx.ui.tok;
  const list = [...b.tokens].sort((x, y) => (LAYER[x.k] ?? 2) - (LAYER[y.k] ?? 2) || (SIZES[y.size] || 1) - (SIZES[x.size] || 1) || (x.id === sel) - (y.id === sel));
  const toks = list.map((t) => {
    const at = drag && drag.id === t.id ? { x: drag.x, y: drag.y } : t;
    const d = tokenDiameter(m, t);
    const grab = canDrag(ctx, sb, t);
    const o = faceOpts(ctx, t, combat, { sel: t.id === sel });
    o.name = t.id === sel || o.turn;
    const out = !!unseen?.has(t.id);
    const label = tokenLabel(ctx, t, combat) + (out ? ` · ${ctx.t('vis.unseen')}` : '');
    return `<button type="button" data-key="tk-${esc(t.id)}" class="ct-tok k-${esc(t.k)}${t.id === sel ? ' sel' : ''}${t.hidden ? ' hid' : ''}${out ? ' unseen' : ''}${o.turn ? ' turn' : ''}${grab ? ' grab' : ''}${drag && drag.id === t.id ? ' dragging' : ''}" data-a="tok-sel" data-tok="${esc(t.id)}"${t.combatantId ? ` data-sel="combattant:${esc(t.combatantId)}"` : ''}${grab ? ' data-grab="1"' : ''} style="left:${pct(at.x / W)};top:${pct(at.y / H)};width:${pct(d / W)}" aria-label="${esc(label)}" aria-pressed="${t.id === sel}" title="${esc(label)}"><svg viewBox="0 0 100 100" overflow="visible" aria-hidden="true" focusable="false">${tokenFace(t, { ...o, nameSize: 22 })}</svg></button>`;
  }).join('');
  // 2.13 (BK1) : curseur montré (relatif à la carte), jamais le sien ; 3.0 (VP43) : un par personne, à sa couleur
  const cursor = useCursors(ctx, map.id).map((cu) => `<div class="rt-cursor" data-key="rt-cursor-${esc(cu.by)}" style="left:${pct(cu.x)};top:${pct(cu.y)};--rt-c:${esc(cu.couleur)}" role="img" aria-label="${esc(ctx.t('rt.cursorOf', { name: cu.name || '?' }))}"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 2l7 19 2.5-7.5L20 11z"/></svg>${cu.name ? `<span>${esc(cu.name)}</span>` : ''}</div>`).join('');
  return `${svg}<div class="ct-toks" data-key="toks">${toks}</div>${cursor}`;
}

// ------------------------------------------------------------ barre d'outils (au-dessus de la carte)
export function toolsRow(ctx, map, bd) {
  if (!bd || bd.loading || !bd.b) return '';
  const { th, icon } = ctx;
  const cur = ctx.ui.bt || '';
  const b = (id, ic, key) => `<button type="button" class="btn sm ct-ico${cur === id ? ' primary' : ''}" data-a="bt-tool" data-t="${id}" aria-pressed="${cur === id}" title="${th(key)}">${icon(ic)}<span>${th(key)}</span></button>`;
  const add = bd.canEdit ? `<button type="button" class="btn sm" data-a="tok-add">${icon('plus')}<span>${th('plateau.add')}</span></button>` : '';
  // son propre jeton : le retrouver d'un geste (centré et grossi), même sur une grande carte au téléphone
  const mine = bd.b.tokens.some((t) => t.ctrl && t.ctrl === ctx.me?.id) ? `<button type="button" class="btn sm" data-a="tok-mine">${icon('user')}<span>${th('plateau.mine')}</span></button>` : '';
  const fit = bd.b.tokens.length ? `<button type="button" class="btn sm ct-ico" data-a="tok-fit" title="${th('plateau.fit')}">${icon('ctToken')}<span>${th('plateau.fit')}</span></button>` : '';
  // deux groupes : les outils (icônes au téléphone, à côté du zoom) puis « Mon jeton » et « Jeton » (avec leur nom)
  return `<div class="ct-btools" role="toolbar" aria-label="${th('plateau.tools')}" data-key="btools">${b('', 'ctMove', 'plateau.tool.move')}${b('ruler', 'ctRuler', 'plateau.tool.ruler')}${b('tpl', 'ctTpl', 'plateau.tool.tpl')}${fit}</div>${mine || add ? `<div class="ct-btools" data-key="btools2">${mine}${add}</div>` : ''}`;
}

/** Cadre de la vue sur les jetons (trois cases de marge, au moins 10 × 8 cases) : vrai si la scène a pu être cadrée. */
function fitTokens(map, m, tokens) {
  const tb = tokensBox(m, tokens);
  if (!tb) return false;
  const pad = m.cell * 3;
  let x0 = tb.x0 - pad, y0 = tb.y0 - pad, x1 = tb.x1 + pad, y1 = tb.y1 + pad;
  const minW = m.cell * 10, minH = m.cell * 8;
  if (x1 - x0 < minW) { const c = (x0 + x1) / 2; x0 = c - minW / 2; x1 = c + minW / 2; }
  if (y1 - y0 < minH) { const c = (y0 + y1) / 2; y0 = c - minH / 2; y1 = c + minH / 2; }
  return stFit(`map-${map.id}`, Math.max(0, x0 / m.width), Math.max(0, y0 / m.height), Math.min(1, x1 / m.width), Math.min(1, y1 / m.height));
}
const FIT = new Set();
/**
 * À la première ouverture d'une carte où des jetons sont déjà posés (combat en cours), la vue se cadre sur eux : chacun
 * arrive sur l'action, même au téléphone. Jamais si la vue a déjà été zoomée, jamais une seconde fois.
 */
export function autoFit(map, m, bd) {
  if (!bd?.b || FIT.has(map.id)) return;
  FIT.add(map.id);
  if (!bd.b.tokens.length) return;
  requestAnimationFrame(() => { if (stState(`map-${map.id}`).s <= 1.01 && !fitTokens(map, m, bd.b.tokens)) FIT.delete(map.id); });
}

// ------------------------------------------------------------ panneau latéral
function tokenCard(ctx, map, m, bd, t, combat) {
  const { th, icon } = ctx;
  const c = combatantOf(combat, t);
  const pills = [`<span class="pill line">${icon(KIND_ICON[t.k] || 'pin')}${th('plateau.k.' + t.k)}</span>`];
  if (t.k !== 'marker' && t.k !== 'treasure' && t.k !== 'trap' && t.k !== 'object') pills.push(`<span class="pill line">${esc(sizeName(ctx, t.size))}</span>`);
  if (t.hidden) pills.push(`<span class="pill warn">${icon('eyeoff')}${th('plateau.hidden')}</span>`);
  if (combat && c && combat.turnId === c.id) pills.push(`<span class="pill ok">${icon('ctFight')}${th('plateau.turnNow')}</span>`);
  const hp = c?.hp && Number(c.hp.max) > 0 ? `${th('plateau.hp')} ${Number(c.hp.current)}/${Number(c.hp.max)}` : c?.hpState ? ((c.hpState === 'down' || c.hpState === 'dead') && t.k !== 'pc' ? th('soiree.combat.defeated') : hpWord(c.hpState)) : '';
  const conds = (c?.conditions || []).map((k) => `<span class="pill line">${icon(conditionIcon(k))}${esc(condText(k, k === 'exhaustion' ? c.exhaustion : 0))}</span>`).join('');
  const i = cellAt(m, t.x, t.y);
  const mine = t.ctrl && t.ctrl === ctx.me?.id;
  const may = canDrag(ctx, bd, t);
  const hint = may ? th('plateau.card.hintMove') : mine && !bd.b.playersMove ? th('plateau.card.hintAsk') : '';
  const vb = VIS.tokenBits(ctx, map, m, bd, t); // lumière portée, vision dans le noir (2.5)
  const gm = bd.canEdit ? `<div class="row ct-selacts">
      <button type="button" class="btn sm" data-a="tok-edit">${icon('edit')}<span>${th('plateau.card.edit')}</span></button>
      <button type="button" class="btn sm${t.hidden ? ' primary' : ''}" data-a="tok-hide" aria-pressed="${!!t.hidden}">${icon(t.hidden ? 'eye' : 'eyeoff')}<span>${th(t.hidden ? 'plateau.card.reveal' : 'plateau.card.hide')}</span></button>
      <button type="button" class="btn sm danger" data-a="tok-del" aria-keyshortcuts="Delete">${icon('trash')}<span>${th('plateau.card.delete')}</span></button></div>` : '';
  // 3.0 (lot 4, MJ2) : un monstre du combat agit depuis son jeton ; un autre combattant devient la cible du tour
  const cur = combat?.order?.find((x) => x.id === combat.turnId);
  const tour = combat?.canDrive && c ? (canAct(combat, c)
    ? `<button type="button" class="btn sm" data-a="cbm-tour" data-id="${esc(c.id)}">${icon('sword')}<span>${th('cd.tour.act')}</span></button>`
    : `<button type="button" class="btn sm" data-a="cbm-tour" data-id="${esc(canAct(combat, cur) ? cur.id : '')}" data-target="${esc(c.id)}">${icon('sword')}<span>${th('cd.tour.target')}</span></button>`) : '';
  return `<div class="card inner ct-selcard ct-tokcard" data-key="tokcard-${esc(t.id)}" role="region" aria-label="${th('plateau.card.title')}" aria-live="polite">
    <div class="ct-selhead"><span><b>${esc(t.name || th('plateau.k.' + t.k))}</b>${i >= 0 ? `<span class="small muted"> · ${th(m.kind === 'hex' ? 'cartes.cell.hex' : 'cartes.cell.sq', { name: cellName(m, i) })}</span>` : ''}</span><button type="button" class="iconbtn sm" data-a="tok-close" aria-label="${th('cartes.sel.close')}" title="${th('cartes.sel.close')} (Esc)">${icon('x')}</button></div>
    <div class="row ct-tokpills">${pills.join('')}${hp ? `<span class="pill line">${icon('heart')}${hp}</span>` : ''}${conds}${vb.pills}</div>
    ${t.note && bd.canEdit ? `<p class="small">${esc(t.note)}</p>` : ''}${tour ? `<div class="row ct-selacts">${tour}</div>` : ''}${gm}${vb.acts}${hint ? `<p class="hint small">${hint}</p>` : ''}</div>`;
}

/** Bouton « Dégâts de zone » d'un gabarit partagé : le meneur du combat en cours, cibles = combattants dessous. */
function tplZoneBtn(ctx, m, bd, tp) {
  const combat = useCombat(ctx);
  if (!combat || !combat.canDrive || !m) return '';
  const ids = combatantsInTemplate(m, tp, bd.b.tokens, combat.order, bd.b);
  const lab = ctx.th('zone.fromTpl', { n: ids.length });
  return `<button type="button" class="btn sm" data-a="zone-open" data-targets="${esc(ids.join(','))}" aria-label="${lab}" title="${lab}">${ctx.icon('flame')}<span>${ctx.th('zone.short')}</span><span class="pill line">${ids.length}</span></button>`;
}

function tplPanel(ctx, map, bd, m) {
  const { th, icon } = ctx;
  const shape = SHAPES.includes(ctx.ui.tplShape) ? ctx.ui.tplShape : 'sphere';
  const size = Number(ctx.ui.tplSize) || TPL_FT[shape];
  const draft = ctx.ui.tplDraft && ctx.ui.tplDraft.map === map.id ? ctx.ui.tplDraft : null;
  const seg = `<fieldset class="ct-seg"><legend class="sr">${th('plateau.tpl.shape')}</legend><div class="seg" role="radiogroup" aria-label="${th('plateau.tpl.shape')}">${SHAPES.map((s) => `<label><input type="radio" name="bt-shape" value="${s}" data-a="bt-shape"${s === shape ? ' checked' : ''}><span>${esc(shapeName(ctx, s))}</span></label>`).join('')}</div></fieldset>`;
  const sizeF = `<div class="field ct-tplsize"><label for="bt-size">${th(shape === 'sphere' ? 'plateau.tpl.radius' : 'plateau.tpl.size')}</label><input id="bt-size" type="number" min="5" max="${BOARD_LIMITS.tplFt}" step="5" value="${size}" inputmode="numeric" data-bind="bt-size"></div>`;
  const shared = (bd.b.templates || []).length ? `<ul class="list ct-tpllist">${bd.b.templates.map((tp) => `<li data-key="tp-${esc(tp.id)}"><span class="grow">${icon('ctTpl')} ${esc(tplLabel(ctx, tp))}</span>${tplZoneBtn(ctx, m, bd, tp)}${bd.canEdit ? `<button type="button" class="iconbtn sm" data-a="tpl-del" data-id="${esc(tp.id)}" aria-label="${th('plateau.tpl.remove', { name: tplLabel(ctx, tp) })}" title="${th('plateau.tpl.remove', { name: tplLabel(ctx, tp) })}">${icon('trash')}</button>` : ''}</li>`).join('')}</ul>` : '';
  const acts = draft ? `<div class="row">${bd.canEdit ? `<button type="button" class="btn sm primary" data-a="tpl-share">${icon('users')}<span>${th('plateau.tpl.share')}</span></button>` : ''}<button type="button" class="btn sm ghost" data-a="tpl-clear">${icon('x')}<span>${th('plateau.tpl.clear')}</span></button></div>` : '';
  return `<div class="ct-tplbox" data-key="tplbox">${tplSpellBox(ctx, shape)}${seg}${sizeF}<p class="hint small">${th(shape === 'sphere' ? 'plateau.tpl.hintSphere' : 'plateau.tpl.hint')} ${th(shape === 'sphere' ? 'a11y.map.tplKeysSphere' : 'a11y.map.tplKeys')}${bd.canEdit ? '' : ' ' + th('plateau.tpl.hintMine')}</p>${acts}${shared ? `<h3 class="mj-h4">${th('plateau.tpl.sharedList')}</h3>${shared}` : ''}</div>`;
}

/**
 * 3.1 (VP29) : sort du gabarit (facultatif) et son effet. Choisir un sort de la version de règles de la campagne règle
 * forme, taille et type de dégâts (Boule de feu : sphère de 20 pieds, feu ; Projectile magique : rayon de 3 fléchettes
 * de force) ; pour un sort maison, la forme et le type suffisent. Le type colore le gabarit et choisit l'effet joué chez
 * tous ceux qui voient la zone (et à l'écran de table) quand le MJ le partage.
 */
function tplSpellBox(ctx, shape) {
  const { th } = ctx;
  useRefData(ctx, 'srd-sorts.json'); // sorts de la version de règles de la campagne (en cache une journée)
  const spells = ctx.store.get(refKey('srd-sorts.json')) || [];
  const fr = ctx.lang === 'fr';
  const names = Array.isArray(spells) ? spells.filter((x) => /(Sphere|Cone|Line|Cube|Cylinder|Emanation)\b|\b(darts?|rays?)\b|\b(acid|cold|fire|force|lightning|necrotic|poison|psychic|radiant|thunder) damage\b/i.test(x.d || '')).map((x) => (fr && x.fr) || x.n).filter(Boolean) : [];
  const fx = FX_TYPES.includes(ctx.ui.tplFx) ? ctx.ui.tplFx : '';
  const opts = [`<option value="">${th('cv.fx.none')}</option>`, ...DAMAGE_TYPES.filter((d) => FX_TYPES.includes(d.id)).map((d) => `<option value="${d.id}"${d.id === fx ? ' selected' : ''}>${esc(termText(d.en, d.fr))}</option>`)].join('');
  const ray = shape === 'line' ? `<div class="field ct-tplray"><label for="bt-ray">${th('cv.fx.darts')}</label><input id="bt-ray" type="number" min="0" max="10" step="1" value="${Number(ctx.ui.tplRay) || 0}" inputmode="numeric" data-bind="bt-ray"><small class="hint">${th('cv.fx.dartsHint')}</small></div>` : '';
  return `<div class="ct-tplspell" data-key="tplspell"><div class="field"><label for="bt-sort">${th('cv.fx.spell')}</label><input id="bt-sort" type="text" list="bt-sorts" maxlength="60" autocomplete="off" value="${esc(ctx.ui.tplSp || '')}" data-bind="bt-sort" placeholder="${th('cv.fx.spellPh')}"><datalist id="bt-sorts">${names.slice(0, 400).map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist></div>
    <div class="field"><label for="bt-fx">${th('cv.fx.type')}</label><select id="bt-fx" data-a="bt-fx">${opts}</select></div>${ray}</div>`;
}

/** Combattants du combat en cours qui n'ont pas encore de jeton sur cette carte. */
function unplaced(combat, b) {
  if (!combat) return [];
  return (combat.order || []).filter((c) => c.kind !== 'lair' && !b.tokens.some((t) => t.combatantId === c.id));
}
/** Jetons de créatures qui peuvent entrer dans un combat lancé depuis la carte. */
const fighters = (b) => b.tokens.filter((t) => (t.k === 'pc' && t.charId) || t.k === 'monster' || t.k === 'npc');

function combatBox(ctx, map, bd, combat) {
  const { th, icon } = ctx;
  const b = bd.b;
  if (combat) {
    const cur = (combat.order || []).find((c) => c.id === combat.turnId);
    const todo = bd.canEdit ? unplaced(combat, b).length : 0;
    return `<div class="ct-fightbox on" data-key="fight"><p class="ct-fightline" role="status">${icon('ctFight')}<span><b>${th('soiree.combat.round', { n: combat.round })}</b>${cur ? ` · ${th('plateau.turnOf', { name: esc(cur.name) })}` : ''}</span></p>
      <div class="row">${todo ? `<button type="button" class="btn sm primary" data-a="bt-place">${icon('plus')}<span>${th('plateau.fight.place', { n: todo })}</span></button>` : ''}
      <a class="btn sm" href="#/c/${esc(ctx.cid)}/combat">${icon('sword')}<span>${th('plateau.fight.open')}</span></a></div></div>`;
  }
  // revue-ecrans : en campagne entre joueurs, l'auteur de la carte (qui la modifie) lance le combat depuis le plateau,
  // comme n'importe quel joueur le lance depuis l'écran Combat ; ailleurs, le MJ
  if (!bd.canEdit || !(isGm(ctx) || modeJoueurs(ctx))) return '';
  const n = fighters(b).length;
  return n ? `<div class="row ct-fightbox" data-key="fight"><button type="button" class="btn sm primary" data-a="bt-fight">${icon('ctFight')}<span>${th('plateau.fight.start', { n })}</span></button></div>` : '';
}

function settingsBox(ctx, map, bd, m = null) {
  const { th, icon } = ctx;
  const b = bd.b;
  // 4.0 (immersion-cartes) : météo et heure du monde sur cette carte (dehors : région, ville, rue et cour ; fenêtres)
  const vieM = m && bd.canEdit && !!vieCartes()?.meteoPossible(m);
  const gm = isGm(ctx);
  const hidden = b.tokens.filter((t) => t.hidden && t.k !== 'trap').length; // les pièges restent cachés (2.5, M8)
  const group = map.visibility === 'group';
  return `<details class="ct-bset" data-key="bset"><summary>${icon('gear')} ${th('plateau.settings')}</summary>
    <label class="check"><input type="checkbox" data-a="bt-pmove"${b.playersMove ? ' checked' : ''}><span>${th('plateau.set.playersMove')}<small>${th('plateau.set.playersMoveHint')}</small></span></label>
    ${cursorCheck(ctx)}
    <div class="field ct-ftfield"><label for="bt-ft">${th(map.data?.grid?.kind === 'hex' ? 'plateau.set.ftHex' : 'plateau.set.ft')}</label><input id="bt-ft" type="number" min="1" max="${BOARD_LIMITS.ft}" step="1" value="${ftOf(b)}" inputmode="numeric" data-a="bt-ft"></div>
    ${bd.canEdit ? `<div class="field ct-solfield"><label for="bt-sol">${th('cv.sol.label')}</label><select id="bt-sol" data-a="bt-sol"><option value="">${th('cv.sol.auto')}</option>${SOLS.map((x) => `<option value="${x}"${b.sol === x ? ' selected' : ''}>${th('cv.sol.' + x)}</option>`).join('')}</select></div>` : ''}
    ${vieM ? `<label class="check" data-key="bt-meteo"><input type="checkbox" data-a="bt-meteo"${b.meteo === false ? '' : ' checked'}><span>${th('vie.carte.meteo')}<small>${th('vie.carte.meteoHint')}</small></span></label>` : ''}
    ${gm ? `<label class="check"><input type="checkbox" data-a="bt-tv"${b.tv ? ' checked' : ''}${group ? '' : ' disabled'}><span>${icon('ctTv')} ${th('plateau.set.tv')}<small>${th(group ? 'plateau.set.tvHint' : 'plateau.set.tvGroup')}</small></span></label>` : ''}
    <div class="row">${hidden ? `<button type="button" class="btn sm" data-a="bt-reveal-all">${icon('eye')}<span>${th('plateau.set.revealAll', { n: hidden })}</span></button>` : ''}
      ${b.tokens.length ? `<button type="button" class="btn sm ghost danger" data-a="bt-clear">${icon('trash')}<span>${th('plateau.set.clear')}</span></button>` : ''}</div></details>`;
}

/** « Montrer mon curseur » (3.0, VP43 : tout membre ; un invité ne montre rien). */
function cursorCheck(ctx) {
  if (!ctx.role || ctx.role === 'guest') return '';
  return `<label class="check" data-key="bt-cursor"><input type="checkbox" data-a="bt-cursor"${cursorShown(ctx.cid) ? ' checked' : ''}><span>${ctx.th(ctx.role === 'gm' ? 'rt.cursor' : 'pb.cursor')}<small>${ctx.th('rt.cursorHint')}</small></span></label>`;
}

/** Panneau du plateau (colonne de droite ; sous la carte au téléphone). */
export function panel(ctx, map, m, bd) {
  if (!bd || !m) return '';
  const { th, icon } = ctx;
  if (bd.loading) return '';
  if (bd.q?.error || !bd.b) return '';
  const b = bd.b;
  const combat = useCombat(ctx);
  if (bd.canEdit) { ctx.use(charsKey(ctx)); useMonsters(ctx); } // pour « Ajouter un jeton » (personnages, monstres du SRD)
  const sel = tokenById(bd, ctx.ui.tok);
  if (ctx.ui.tok && !sel) ctx.ui.tok = null;
  const tool = ctx.ui.bt || '';
  const ruler = ctx.ui.ruler && ctx.ui.ruler.map === map.id ? ctx.ui.ruler : null;
  const rulerBox = tool === 'ruler' ? `<p class="ct-rulerout" aria-live="polite" data-key="rule">${ruler && ruler.a >= 0 && ruler.z >= 0 ? `${icon('ctRuler')} <b>${esc(rulerText(ctx, map, m, b, ruler.a, ruler.z, true))}</b>` : `${th('plateau.rule.hint')} ${th('a11y.map.ruleKeys')}`}</p>` : ''; // 3.2 (UX9) : touches
  const list = b.tokens.length ? `<details class="ct-toklist" data-key="toklist"><summary>${th('plateau.list', { n: b.tokens.length })}</summary><ul class="list">${b.tokens.map((t) => `<li data-key="tl-${esc(t.id)}"${t.id === ctx.ui.tok ? ' class="on"' : ''}><button type="button" class="mj-linkbtn" data-a="tok-focus" data-id="${esc(t.id)}">${icon(KIND_ICON[t.k] || 'pin')} ${esc(t.name || th('plateau.k.' + t.k))}${t.hidden ? ` <span class="small muted">(${th('plateau.hiddenShort')})</span>` : ''}</button></li>`).join('')}</ul></details>`
    : `<p class="muted small">${th(bd.canEdit ? 'plateau.emptyGm' : 'plateau.empty')}</p>`;
  return `<section class="card inner ct-board" data-key="board" aria-labelledby="ct-board-h"><h2 id="ct-board-h" class="mj-h3">${icon('ctToken')} ${th('plateau.title')}</h2>
    ${sel ? tokenCard(ctx, map, m, bd, sel, combat) : ''}
    ${combatBox(ctx, map, bd, combat)}
    ${rulerBox}${tool === 'tpl' ? tplPanel(ctx, map, bd, m) : ''}
    ${list}
    ${VIS.panelBox(ctx, map, m, bd)}
    ${bd.canEdit ? settingsBox(ctx, map, bd, m) : `${b.playersMove && b.tokens.some((t) => t.ctrl === ctx.me?.id) ? `<p class="hint small">${th('plateau.youMove')}</p>` : ''}${cursorCheck(ctx)}`}</section>`;
}

// ------------------------------------------------------------ gestes dans la scène
const TD = { t: null }; // geste en cours : { t: 'tok'|'ruler'|'tpl', map, … }
export const gestureActive = () => !!TD.t;
/**
 * Jeton le plus proche du point (relatif 0..1) parmi ceux dont la zone de toucher le contient (le jeton lui-même, ou
 * 22 px autour de son centre à l'écran quand il est petit) : des jetons voisins minuscules (carte entière sur un
 * téléphone) se départagent au plus près du doigt, et son propre jeton passe avant les autres pour un joueur.
 */
export function nearestToken(ctx, map, m, bd, pt, filter = () => true) {
  if (!pt || !bd?.b) return null;
  const el = typeof document !== 'undefined' ? document.querySelector(`.ct-pz[data-ct="map-${CSS.escape(map.id)}"]`) : null;
  const pxPerUnit = el && el.clientWidth ? (boite(el).lw * stState(`map-${map.id}`).s) / m.width : 1; // 4.0 (cartes-v4-2) : calque centré en plein cadre
  const x = pt.x * m.width, y = pt.y * m.height;
  let best = null, bd2 = Infinity;
  for (const t of bd.b.tokens) {
    if (!filter(t)) continue;
    const r = Math.max(tokenDiameter(m, t) / 2, 22 / pxPerUnit);
    const d = Math.hypot(t.x - x, t.y - y);
    if (d <= r && d < bd2) { best = t; bd2 = d; }
  }
  return best;
}
/** Genre de geste au point visé (null : la scène garde son comportement, déplacer la carte et toucher). */
export function gestureKind(ctx, map, m, bd, target, pt) {
  if (!bd?.b || ctx.ui.mode) return null;
  if (ctx.ui.bt === 'ruler' || ctx.ui.bt === 'tpl') return 'drag';
  if (!target?.closest?.('[data-tok]')) return null;
  return nearestToken(ctx, map, m, bd, pt, (t) => canDrag(ctx, bd, t)) ? 'select' : null;
}
/** Saisit un jeton (outil « Déplacer ») : il suit le doigt, puis se pose sur la case à la fin du geste. */
export function grab(ctx, map, m, bd, pt) {
  const t = nearestToken(ctx, map, m, bd, pt, (x) => canDrag(ctx, bd, x));
  if (!t) return false;
  const id = t.id;
  // okCell, trace (4.0, finitions-c) : case de la place enregistrée par le serveur, cases traversées depuis (trajet vérifié)
  Object.assign(TD, { t: 'tok', map: map.id, id, x0: t.x, y0: t.y, pt0: pt, x: t.x, y: t.y, moved: false, cell0: cellAt(m, t.x, t.y), lastCell: cellAt(m, t.x, t.y), lastSent: 0, inflight: false, live: false, okCell: cellAt(m, t.x, t.y), trace: [] });
  return true;
}
function originOf(m, x, y) {
  if (m.kind === 'square') { const h = m.cell / 2; return [Math.round((x - m.ox) / h) * h + m.ox, Math.round((y - m.oy) / h) * h + m.oy]; }
  const i = cellAt(m, x, y);
  return i >= 0 ? cellCenter(m, i) : [x, y];
}
export function start(ctx, map, m, bd, pt) {
  const x = pt.x * m.width, y = pt.y * m.height;
  if (ctx.ui.bt === 'ruler') {
    const a = cellAt(m, x, y);
    Object.assign(TD, { t: 'ruler', map: map.id, a, z: a });
  } else if (ctx.ui.bt === 'tpl') {
    const shape = SHAPES.includes(ctx.ui.tplShape) ? ctx.ui.tplShape : 'sphere';
    const [ox, oy] = originOf(m, x, y);
    const prev = ctx.ui.tplDraft && ctx.ui.tplDraft.map === map.id ? ctx.ui.tplDraft : null;
    Object.assign(TD, { t: 'tpl', map: map.id });
    ctx.ui.tplDraft = { map: map.id, shape, x: Math.round(ox * 10) / 10, y: Math.round(oy * 10) / 10, dir: prev?.dir ?? 0, size: Number(ctx.ui.tplSize) || TPL_FT[shape] };
  }
  app.render();
}
export function move(ctx, map, m, bd, pt) {
  const x = pt.x * m.width, y = pt.y * m.height;
  if (TD.t === 'tok') {
    TD.x = Math.max(0, Math.min(m.width, TD.x0 + (pt.x - TD.pt0.x) * m.width));
    TD.y = Math.max(0, Math.min(m.height, TD.y0 + (pt.y - TD.pt0.y) * m.height));
    TD.moved = true;
    tracer(m);
    liveSend(ctx, map, m, bd);
    app.render();
    return;
  }
  if (TD.t === 'ruler') { const z = cellAt(m, x, y); if (z >= 0 && z !== TD.z) { TD.z = z; app.render(); } return; }
  if (TD.t === 'tpl' && ctx.ui.tplDraft) {
    const d = ctx.ui.tplDraft;
    if (d.shape === 'sphere') { const [ox, oy] = originOf(m, x, y); d.x = Math.round(ox * 10) / 10; d.y = Math.round(oy * 10) / 10; } else if (Math.hypot(x - d.x, y - d.y) > m.cell * 0.3) {
      const deg = (Math.atan2(y - d.y, x - d.x) * 180) / Math.PI;
      d.dir = (Math.round(deg / 5) * 5 + 360) % 360;
    }
    app.render();
  }
}
/**
 * 4.0 (finitions-c) : cases traversées par le jeton glissé depuis sa place enregistrée (le serveur vérifie le trajet case
 * à case : un mur fin, une fenêtre ou une porte fermée du plan arrête le jeton d'un joueur). Un retour sur ses pas coupe la
 * boucle : seul compte le chemin qui mène où le jeton se trouve.
 */
function tracer(m) {
  const c = cellAt(m, TD.x, TD.y);
  if (c < 0 || c === TD.trace[TD.trace.length - 1]) return;
  if (c === TD.okCell) { TD.trace = []; return; }
  const k = TD.trace.indexOf(c);
  if (k >= 0) TD.trace.length = k + 1;
  else if (TD.trace.length < BOARD_LIMITS.path - 2) TD.trace.push(c);
}
/** Un mur fin, une fenêtre ou une porte fermée du plan barrent-ils ce trajet au jeton d'un joueur ? (le serveur décide ;
 * ceci évite l'aller-retour et l'annonce d'un déplacement refusé ; plan projeté : une porte secrète y est un mur) */
function passageBarre(ctx, map, m, base, path, z) {
  const st = ctx.store.get(boardKey(ctx, map.id));
  if (!m?.plan || !st || st.canEdit || base < 0 || z < 0) return false;
  const bl = moveBlocking(m, m.plan, st.board?.doors || null, true);
  return !!bl && pathBlockedAt(bl, [base, ...(path || []), z]) >= 0;
}
const direBarre = (ctx) => ctx.toast(ctx.t('fc.passage.barre'), { type: 'error' });
/**
 * Pendant le glisser, les autres voient le jeton avancer. 2.13 (BK1) : sans vision, la position part en geste en direct
 * (…/board/live : rien n'est écrit, au plus une position toutes les 110 ms, le serveur ne la relaie qu'à qui voit le
 * jeton) ; avec la vision, la case visée est enregistrée (au plus toutes les 250 ms) pour que la vue du groupe suive.
 */
function liveSend(ctx, map, m, bd) {
  const t = tokenById(bd, TD.id);
  if (!t) return;
  if (!bd.b?.vision?.on) { TD.live = true; liveToken(ctx.cid, map.id, { id: t.id, x: Math.round(TD.x * 10) / 10, y: Math.round(TD.y * 10) / 10 }); return; }
  const c = cellAt(m, TD.x, TD.y);
  if (c < 0 || c === TD.lastCell || TD.inflight || Date.now() - TD.lastSent < 250) return;
  const at = snapToken(m, TD.x, TD.y, t.size);
  if (!at) return;
  TD.lastCell = c; TD.lastSent = Date.now();
  // 4.0 (finitions-c) : un trajet barré n'est pas envoyé (le jeton reste à sa place enregistrée, le dépôt le dira)
  if (passageBarre(ctx, map, m, TD.okCell, TD.trace, c)) return;
  TD.inflight = true;
  const id = TD.id;
  send(ctx, map, { op: 'move', id, x: at[0], y: at[1], path: TD.trace.slice(0, -1) }, { quiet: true })
    // vision activée (2.5) : la vue du groupe (et ce qu'elle montre) suit le jeton pendant le glisser
    .then((res) => {
      if (TD.t !== 'tok' || TD.id !== id) return;
      // place enregistrée : le trajet suivant part d'elle (cases traversées depuis gardées)
      const k = TD.trace.indexOf(c);
      TD.okCell = c; TD.trace = k >= 0 ? TD.trace.slice(k + 1) : [];
      if (res?.board?.vision?.on) ctx.store.patch(boardKey(ctx, map.id), (d) => (d ? { ...d, board: res.board } : d));
    })
    .catch(() => {}).finally(() => { if (TD.id === id) TD.inflight = false; });
}
export function end(ctx, map, m, bd) {
  if (TD.t === 'tok') {
    const d = { ...TD }; TD.t = null;
    const t = tokenById(bd, d.id);
    if (!t) { app.render(); return; }
    if (!d.moved) { ctx.set({ tok: ctx.ui.tok === t.id ? null : t.id, cell: null }); return; }
    const at = snapToken(m, d.x, d.y, t.size);
    if (!at) { if (d.live) liveToken(ctx.cid, map.id, { id: t.id, x: d.x0, y: d.y0, end: true }); app.render(); return; }
    // 4.0 (finitions-c) : mur fin, fenêtre ou porte fermée sur le trajet d'un joueur : le jeton revient à sa place enregistrée
    const z = cellAt(m, at[0], at[1]);
    const path = d.trace[d.trace.length - 1] === z ? d.trace.slice(0, -1) : d.trace;
    if (passageBarre(ctx, map, m, d.okCell, path, z)) {
      if (d.live) liveToken(ctx.cid, map.id, { id: t.id, x: d.x0, y: d.y0, end: true });
      ctx.ui.tok = t.id;
      direBarre(ctx);
      app.render();
      return;
    }
    // le geste en direct se termine sur la case où le jeton se pose (puis l'enregistrement l'annonce à tous)
    if (d.live) liveToken(ctx.cid, map.id, { id: t.id, x: at[0], y: at[1], end: true });
    moveToken(ctx, map, m, t, at, { from: [d.x0, d.y0], path });
    ctx.ui.tok = t.id;
    return;
  }
  if (TD.t === 'ruler') {
    const { a, z } = TD; TD.t = null;
    ctx.set({ ruler: { map: map.id, a, z } });
    if (a >= 0 && z >= 0) ctx.announce?.(rulerText(ctx, map, m, bd.b, a, z, true));
    return;
  }
  if (TD.t === 'tpl') { TD.t = null; app.render(); }
}
export function cancel(ctx, map) {
  if (TD.t === 'tok') {
    const id = TD.id; TD.t = null;
    // le jeton revient à sa place chez les autres (geste en direct) ; le glisser enregistré en route est corrigé par la relecture
    if (map && id && TD.live) liveToken(ctx.cid, map.id, { id, x: TD.x0, y: TD.y0, end: true });
    else if (map && id) ctx.store.invalidate(boardKey(ctx, map.id), { exact: true });
  }
  TD.t = null;
  app.render();
}
/** Déplace un jeton (glisser ou flèches) : affiché tout de suite, envoyé au serveur ; annonce la distance parcourue. */
function moveToken(ctx, map, m, t, at, { from, path } = {}) {
  const a = cellAt(m, from ? from[0] : t.x, from ? from[1] : t.y), z = cellAt(m, at[0], at[1]);
  // 4.0 (finitions-c) : au clavier (flèches), le trajet est la ligne droite depuis la place du jeton
  if (!path && passageBarre(ctx, map, m, cellAt(m, t.x, t.y), null, z)) { direBarre(ctx); return; }
  noterDeplacementLocal(t.id); // 3.1 : déjà à sa place sous le doigt, pas de pas à pas en plus
  patchLocal(ctx, map, (b) => ({ ...b, tokens: b.tokens.map((x) => (x.id === t.id ? { ...x, x: at[0], y: at[1] } : x)) }));
  send(ctx, map, { op: 'move', id: t.id, x: at[0], y: at[1], ...(path?.length ? { path } : {}) }).catch(() => {});
  // 3.0 (UX6) : le déplacement entre dans la pile commune (Ctrl+Z le ramène, Ctrl+Maj+Z le refait)
  const back = from || [t.x, t.y];
  const place = (xy) => send(ctx, map, { op: 'move', id: t.id, x: xy[0], y: xy[1] });
  ctx.pushUndo?.(ctx.t('plateau.undo.move', { name: t.name || ctx.t('plateau.k.' + t.k) }), () => place(back), { redo: () => place(at) });
  if (a >= 0 && z >= 0 && a !== z) {
    const bd = ctx.store.get(boardKey(ctx, map.id))?.board;
    ctx.announce?.(ctx.t('plateau.moved', { name: t.name || ctx.t('plateau.k.' + t.k), d: rulerText(ctx, map, m, bd, a, z, true) }));
  }
}

/** Clavier, scène en main : flèches (jeton choisi d'une case ; Maj : cinq), Suppr (MJ), Échap. Vrai si traité. */
export function onKey(ctx, map, m, bd, ev) {
  if (!bd?.b || !m) return false;
  const k = ev.key;
  if (k === 'Escape' && (ctx.ui.tok || ctx.ui.bt || ctx.ui.ruler || ctx.ui.tplDraft)) { ctx.set({ tok: null, bt: '', ruler: null, tplDraft: null }); return true; }
  // 3.2 (lot 10, UX9) : règle et gabarit au clavier (mêmes états que les gestes : le rendu de la carte ne change pas)
  if ((ctx.ui.bt === 'ruler' || ctx.ui.bt === 'tpl') && !ev.altKey && !ev.ctrlKey && !ev.metaKey && outilClavier(ctx, map, m, bd, ev)) return true;
  const t = tokenById(bd, ctx.ui.tok);
  if (!t) return false;
  const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (dirs[k] && !ev.altKey && canDrag(ctx, bd, t)) {
    const n = ev.shiftKey ? 5 : 1;
    let at;
    if (m.kind === 'square') at = snapToken(m, t.x + dirs[k][0] * m.cell * n, t.y + dirs[k][1] * m.cell * n, t.size);
    else { const i = cellAt(m, t.x, t.y); const j = i >= 0 ? stepCell(m, i, dirs[k][0], dirs[k][1], n) : -1; at = j >= 0 ? cellCenter(m, j).map((v) => Math.round(v * 10) / 10) : null; }
    if (at && (at[0] !== t.x || at[1] !== t.y)) { moveToken(ctx, map, m, t, at); stKeepVisible(`map-${map.id}`, at[0] / m.width, at[1] / m.height); }
    return true;
  }
  if ((k === 'Delete' || k === 'Backspace') && bd.canEdit) { removeToken(ctx, map, t); return true; }
  return false;
}

/** Case de départ au clavier : le jeton choisi, sinon son propre jeton, sinon la case choisie ou le centre de la vue. */
function departClavier(ctx, map, m, bd) {
  const t = tokenById(bd, ctx.ui.tok) || (bd.b.tokens || []).find((x) => x.ctrl && x.ctrl === ctx.me?.id && !x.hidden);
  const i = t ? cellAt(m, t.x, t.y) : -1;
  return i >= 0 ? i : anchorCell(ctx, map, m);
}
/** 3.2 (lot 10, UX9) : flèches, Entrée et R pour la règle et le gabarit (voir _carte-clavier-logic.js). */
function outilClavier(ctx, map, m, bd, ev) {
  const k = ev.key;
  const garder = (x, y) => stKeepVisible(`map-${map.id}`, x / m.width, y / m.height);
  if (ctx.ui.bt === 'ruler') {
    const prev = ctx.ui.ruler && ctx.ui.ruler.map === map.id && ctx.ui.ruler.a >= 0 ? ctx.ui.ruler : null;
    const r = regleClavier(m, prev, departClavier(ctx, map, m, bd), k, ev.shiftKey);
    if (!r) return false;
    ctx.set({ ruler: { map: map.id, a: r.a, z: r.z } });
    garder(...cellCenter(m, r.z));
    ctx.announce?.(r.a === r.z ? ctx.t('a11y.map.ruleFrom', { cell: cellName(m, r.a) }) : rulerText(ctx, map, m, bd.b, r.a, r.z, true));
    return true;
  }
  const shape = SHAPES.includes(ctx.ui.tplShape) ? ctx.ui.tplShape : 'sphere';
  const prev = ctx.ui.tplDraft && ctx.ui.tplDraft.map === map.id ? ctx.ui.tplDraft : null;
  const origine = prev ? null : cellCenter(m, departClavier(ctx, map, m, bd));
  const d = gabaritClavier(m, prev, origine, k, ev.shiftKey, { shape, size: Number(ctx.ui.tplSize) || TPL_FT[shape] });
  if (!d) return false;
  ctx.set({ tplDraft: { ...d, map: map.id } });
  garder(d.x, d.y);
  const i = cellAt(m, d.x, d.y);
  ctx.announce?.(ctx.t(d.shape === 'sphere' ? 'a11y.map.tplAt' : 'a11y.map.tplDir', { tpl: tplLabel(ctx, d), cell: i >= 0 ? cellName(m, i) : '', dir: num(ctx, d.dir) }));
  return true;
}

// ------------------------------------------------------------ ajout de jetons (MJ ou auteur de la carte)
/** Case de départ : la case choisie, sinon le centre de ce qui est à l'écran. */
function anchorCell(ctx, map, m) {
  if (ctx.ui.cell != null && ctx.ui.cell >= 0 && ctx.ui.cell < m.n) return ctx.ui.cell;
  const el = typeof document !== 'undefined' ? document.querySelector(`.ct-pz[data-ct="map-${CSS.escape(map.id)}"]`) : null;
  if (el && el.clientWidth) {
    const p = stState(`map-${map.id}`);
    const b = boite(el);
    const rx = (b.fw / 2 - b.lx - p.x) / (b.lw * p.s), ry = (b.fh / 2 - b.ly - p.y) / (b.lh * p.s);
    const i = cellAt(m, rx * m.width, ry * m.height);
    if (i >= 0) return i;
  }
  return Math.max(0, cellAt(m, m.width / 2, m.height / 2));
}
/** Positions libres pour n jetons autour de la case de départ (cases de roche, inconnues ou occupées évitées). */
export function freeSpots(m, tokens, start, list) {
  const occupied = new Set();
  for (const t of tokens || []) for (const i of tokenCells(m, t)) occupied.add(i);
  const hasFloor = /[.+~%>]/.test(m.cells || '');
  const wall = (i) => { const ch = m.cells?.[i]; return ch === '#' || ch === UNKNOWN || (hasFloor && ch === '_'); };
  let cells = nearestFree(m, start, list.length, (i) => occupied.has(i) || wall(i));
  if (cells.length < list.length) cells = cells.concat(nearestFree(m, start, list.length - cells.length, (i) => cells.includes(i)));
  return list.map((t, k) => {
    const i = cells[k] ?? start;
    const [cx, cy] = cellCenter(m, i);
    const at = snapToken(m, cx, cy, t.size) || [cx, cy];
    return { ...t, x: at[0], y: at[1] };
  });
}
async function addTokens(ctx, map, m, bd, list) {
  if (!list.length) return null;
  const placed = freeSpots(m, bd.b.tokens, anchorCell(ctx, map, m), list);
  const res = await send(ctx, map, { op: 'add', tokens: placed });
  ctx.set({ tok: placed.length === 1 ? placed[0].id : ctx.ui.tok, bt: '' });
  // 3.0 (UX6) : pile commune (« Annuler » sur le message, puis « Annulé · Rétablir »)
  ctx.pushUndo(ctx.t('plateau.undo.add', { n: placed.length }), () => send(ctx, map, { op: 'remove', ids: placed.map((t) => t.id) }), { redo: () => send(ctx, map, { op: 'add', tokens: placed }) });
  ctx.toast(ctx.t('plateau.added', { n: placed.length }), { type: 'ok' });
  return res;
}

/** Feuille « Ajouter un jeton » : personnages des joueurs d'un toucher, créature (monstre du SRD ou nom libre, ×n), objets. */
export function addSheet(ctx, map, m, bd) {
  const { th, icon } = ctx;
  const chars = (ctx.store.get(charsKey(ctx))?.items || []).filter((c) => c.status !== 'retired' && c.status !== 'dead');
  const monsters = useMonsters(ctx).data || [];
  const lang = getLang() === 'en' ? 'en' : 'fr';
  const onBoard = new Set(bd.b.tokens.map((t) => t.charId).filter(Boolean));
  // 2.5 (J3) : créatures des personnages (familier, destrier, morts-vivants…) : jeton relié (cr), déplacé par son joueur
  const crKey = (c, x) => `${c.id}:${x.id}`;
  const onBoardCr = new Set(bd.b.tokens.map((t) => t.cr).filter(Boolean));
  const crs = chars.flatMap((c) => (c.sheet?.creatures || c.creatures || []).filter((x) => x.kind !== 'wildshape' && x.active !== false).map((x) => ({ c, x })));
  const crHtml = crs.length ? `<h3 class="mj-h4">${th('cr.board.title')}</h3><div class="ct-addpcs">${crs.map(({ c, x }) => { const k = crKey(c, x); const on = onBoardCr.has(k); return `<button type="button" class="btn" data-cr="${esc(k)}"${on ? ' disabled' : ''}><span class="ct-sw" style="background:var(--c, #1f5fbf)" aria-hidden="true"></span><span>${esc(creatureName(x, lang))} <small>(${esc(c.name)})</small>${on ? ` <small>· ${th('plateau.addS.placed')}</small>` : ''}</span></button>`; }).join('')}</div>` : '';
  const pcs = chars.length ? `<div class="ct-addpcs">${chars.map((c) => `<button type="button" class="btn${onBoard.has(c.id) ? '' : ' primary'}" data-pc="${esc(c.id)}"${onBoard.has(c.id) ? ' disabled' : ''}><span class="ct-sw" style="background:var(--c, #1f5fbf)" aria-hidden="true"></span><span>${esc(c.name)}${c.ownerName ? ` <small>(${esc(c.ownerName)})</small>` : ''}${onBoard.has(c.id) ? ` <small>· ${th('plateau.addS.placed')}</small>` : ''}</span></button>`).join('')}</div>` : `<p class="muted small">${th('plateau.addS.noPc')}</p>`;
  const sizeOpts = [['auto', th('plateau.addS.sizeAuto')], ...SIZE_IDS.map((s) => [s, sizeName(ctx, s)])];
  const things = ['treasure', 'trap', 'object', 'marker'].map((k) => `<button type="button" class="btn" data-thing="${k}">${icon(KIND_ICON[k])}<span>${th('plateau.k.' + k)}</span></button>`).join('');
  const s = sheet({
    title: `${icon('ctToken')} ${th('plateau.addS.title')}`, wide: true, cls: 'ct-addtok',
    body: `<p class="hint">${th(ctx.ui.cell != null ? 'plateau.addS.whereCell' : 'plateau.addS.where')}</p>
      <h3 class="mj-h4">${th('plateau.addS.pcs')}</h3>${pcs}${crHtml}
      <form class="form ct-addf" novalidate><h3 class="mj-h4 full">${th('plateau.addS.creature')}</h3>
        <div class="field full"><label for="tok-name">${th('plateau.addS.name')}</label><input id="tok-name" name="name" maxlength="${BOARD_LIMITS.name}" list="tok-mon" autocomplete="off" placeholder="${th('plateau.addS.namePh')}"><datalist id="tok-mon">${monsters.slice(0, 600).map((x) => `<option value="${esc(monsterName(x, lang))}"></option>`).join('')}</datalist></div>
        <fieldset class="field"><legend>${th('plateau.addS.kind')}</legend><div class="seg"><label><input type="radio" name="k" value="monster" checked><span>${th('plateau.k.monster')}</span></label><label><input type="radio" name="k" value="npc"><span>${th('plateau.k.npc')}</span></label></div></fieldset>
        <div class="field"><label for="tok-count">${th('plateau.addS.count')}</label><input id="tok-count" name="count" type="number" min="1" max="20" value="1" inputmode="numeric"></div>
        <div class="field"><label for="tok-size">${th('plateau.addS.size')}</label><select id="tok-size" name="size">${sizeOpts.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select></div>
        <label class="check"><input type="checkbox" name="hidden" checked><span>${th('plateau.addS.hidden')}<small>${th('plateau.addS.hiddenHint')}</small></span></label>
        <div class="row end full"><button type="submit" class="btn primary">${icon('plus')}<span>${th('plateau.addS.addCreature')}</span></button></div>
        <div class="form-err full" role="alert"></div></form>
      <h3 class="mj-h4">${th('plateau.addS.things')}</h3><div class="ct-addthings">${things}</div>`,
    foot: `<button type="button" class="btn ghost" data-close>${th('ui.close')}</button>`,
  });
  const f = s.el.querySelector('form');
  const names = () => (ctx.store.get(boardKey(ctx, map.id))?.board?.tokens || bd.b.tokens).map((t) => t.name);
  const done = async (list) => { try { await addTokens(ctx, map, m, bd, list); s.close(true); } catch (e) { f.querySelector('.form-err').textContent = e.message; } };
  s.el.querySelectorAll('[data-pc]').forEach((btn) => btn.addEventListener('click', () => {
    const c = chars.find((x) => x.id === btn.dataset.pc);
    if (!c) return;
    done([{ id: newTokId(), k: 'pc', name: c.name, size: 'M', ctrl: c.ownerId, charId: c.id, color: playerColor(c.ownerId) }]);
  }));
  s.el.querySelectorAll('[data-cr]').forEach((btn) => btn.addEventListener('click', () => {
    const hit = crs.find(({ c, x }) => crKey(c, x) === btn.dataset.cr);
    if (!hit) return;
    done([{ id: newTokId(), k: 'npc', name: creatureName(hit.x, lang).slice(0, BOARD_LIMITS.name), size: hit.x.stats?.sz ? sizeFromSrd(hit.x.stats.sz) : 'M', ctrl: hit.c.ownerId, cr: btn.dataset.cr, color: playerColor(hit.c.ownerId) }]);
  }));
  s.el.querySelectorAll('[data-thing]').forEach((btn) => btn.addEventListener('click', () => {
    const k = btn.dataset.thing;
    const hidden = !!f.querySelector('[name="hidden"]').checked && k !== 'marker';
    done([{ id: newTokId(), k, name: k === 'marker' ? '' : nextName(ctx.t('plateau.k.' + k), names()), size: 'M', ...(hidden ? { hidden: true } : {}) }]);
  }));
  f.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const name = f.querySelector('[name="name"]').value.trim();
    if (!name) { f.querySelector('.form-err').textContent = ctx.t('ui.required', { label: ctx.t('plateau.addS.name') }); f.querySelector('[name="name"]').focus(); return; }
    const k = f.querySelector('[name="k"]:checked')?.value === 'npc' ? 'npc' : 'monster';
    const count = Math.max(1, Math.min(20, Number(f.querySelector('[name="count"]').value) || 1));
    const low = name.toLowerCase();
    const mon = monsters.find((x) => [x.n, x.fr, monsterName(x, lang)].some((v) => v && String(v).toLowerCase() === low));
    const szSel = f.querySelector('[name="size"]').value;
    const size = SIZE_IDS.includes(szSel) ? szSel : mon ? sizeFromSrd(mon.sz) : 'M';
    const hidden = !!f.querySelector('[name="hidden"]').checked;
    const taken = [...names()];
    const list = [];
    for (let i = 0; i < count; i++) {
      // plusieurs créatures : numérotées dès la première (« Gobelin 1 », « Gobelin 2 »…), à la suite de celles déjà posées
      let nm = nextName(name, taken);
      if (count > 1 && nm === name.replace(/\s+\d+$/, '')) nm = `${nm} 1`;
      taken.push(nm);
      list.push({ id: newTokId(), k, name: nm, size, ...(mon ? { srd: mon.id } : {}), ...(hidden ? { hidden: true } : {}) });
    }
    done(list);
  });
  setTimeout(() => s.el.querySelector('[data-pc]:not([disabled])')?.focus() || f.querySelector('[name="name"]')?.focus(), 40);
}

/** Modifier un jeton (MJ) : nom, genre, taille, couleur, joueur qui le déplace, caché, note du MJ. */
async function editToken(ctx, map, bd, t) {
  const chars = ctx.store.get(charsKey(ctx))?.items || [];
  const owners = [...new Map(chars.filter((c) => c.ownerId).map((c) => [c.ownerId, c.ownerName || c.name])).entries()];
  const kinds = ['pc', 'npc', 'monster', 'treasure', 'trap', 'object', 'marker'];
  const v = await ctx.form({
    title: ctx.t('plateau.edit.title'),
    fields: [
      { id: 'name', label: ctx.t('plateau.addS.name'), value: t.name || '', maxlength: BOARD_LIMITS.name, full: true, autofocus: true },
      { id: 'k', label: ctx.t('plateau.addS.kind'), type: 'select', value: t.k, options: kinds.map((k) => [k, ctx.t('plateau.k.' + k)]) },
      { id: 'size', label: ctx.t('plateau.addS.size'), type: 'select', value: t.size, options: SIZE_IDS.map((s) => [s, sizeName(ctx, s)]) },
      { id: 'color', label: ctx.t('plateau.edit.color'), type: 'select', value: t.color || '', options: [['', ctx.t('plateau.edit.colorAuto')], ...COLOR_IDS.map((c) => [c, ctx.t('plateau.color.' + c)])] },
      { id: 'ctrl', label: ctx.t('plateau.edit.ctrl'), type: 'select', value: t.ctrl || '', options: [['', ctx.t('plateau.edit.ctrlNone')], ...owners], hint: ctx.t('plateau.edit.ctrlHint') },
      { id: 'hidden', label: ctx.t('plateau.addS.hidden'), type: 'checkbox', value: !!t.hidden },
      { id: 'note', label: ctx.t('plateau.edit.note'), type: 'textarea', value: t.note || '', maxlength: BOARD_LIMITS.note, rows: 2, full: true },
    ],
    ok: ctx.t('ui.save'),
  });
  if (!v) return;
  const patch = { name: v.name, k: v.k, size: v.size, color: v.color || null, ctrl: v.ctrl || null, hidden: !!v.hidden, note: v.note || null };
  await send(ctx, map, { op: 'update', id: t.id, patch });
  // 3.0 (UX6) : modifier un jeton s'annule (valeurs d'avant) et se rétablit
  const prev = { name: t.name || '', k: t.k, size: t.size, color: t.color || null, ctrl: t.ctrl || null, hidden: !!t.hidden, note: t.note || null };
  ctx.pushUndo(ctx.t('plateau.undo.edit', { name: v.name || t.name || ctx.t('plateau.k.' + t.k) }), () => send(ctx, map, { op: 'update', id: t.id, patch: prev }), { redo: () => send(ctx, map, { op: 'update', id: t.id, patch }) });
}
async function removeToken(ctx, map, t) {
  const before = { ...t };
  await send(ctx, map, { op: 'remove', ids: [t.id] });
  ctx.set({ tok: null });
  const name = t.name || ctx.t('plateau.k.' + t.k);
  ctx.pushUndo(ctx.t('plateau.undo.remove', { name }), () => send(ctx, map, { op: 'add', tokens: [before] }), { redo: () => send(ctx, map, { op: 'remove', ids: [t.id] }) });
  ctx.toast(ctx.t('plateau.removed', { name }));
}

// ------------------------------------------------------------ lien avec le combat partagé
/** Combattants du combat en cours sans jeton : posés près de la case de départ (personnages d'abord), reliés. */
async function placeCombatants(ctx, map, m, bd) {
  const combat = useCombat(ctx);
  const todo = unplaced(combat, bd.b);
  if (!todo.length) return;
  const byId = indexMonsters(useMonsters(ctx).data || []);
  const links = [], list = [];
  for (const c of todo.sort((a, b) => (a.kind === 'pc' ? 0 : 1) - (b.kind === 'pc' ? 0 : 1))) {
    // personnage déjà posé (sans lien) : il est relié plutôt que posé une seconde fois
    const same = c.kind === 'pc' && c.characterId ? bd.b.tokens.find((t) => t.charId === c.characterId && !t.combatantId)
      : c.creature ? bd.b.tokens.find((t) => t.cr === `${c.creature.charId}:${c.creature.id}` && !t.combatantId)
        : c.follower ? bd.b.tokens.find((t) => t.fl === c.follower.id && !t.combatantId) : null; // suivant (2.9, M12)
    if (same) { links.push({ id: same.id, combatantId: c.id }); continue; }
    const mon = c.srd?.id ? byId.get(c.srd.id) : null;
    const t = tokenFromCombatant(c, { id: newTokId(), x: 0, y: 0, size: mon ? sizeFromSrd(mon.sz) : c.size ? sizeFromSrd(c.size) : 'M' });
    if (t) list.push(t);
  }
  if (links.length) await send(ctx, map, { op: 'link', links });
  if (list.length) await addTokens(ctx, map, m, bd, list);
  else ctx.toast(ctx.t('plateau.fight.linked', { n: links.length }), { type: 'ok' });
}
/** Lancer le combat depuis la carte : chaque jeton de créature devient un combattant (initiative tirée), puis relié. */
async function startFight(ctx, map, bd) {
  const toks = fighters(bd.b);
  if (!toks.length) return;
  if (!(await ctx.confirm(ctx.t('plateau.fight.startQ', { n: toks.length }), { title: ctx.t('plateau.fight.startTitle'), ok: ctx.t('plateau.fight.go') }))) return;
  const byId = indexMonsters(useMonsters(ctx).data || []);
  const roll = (n) => 1 + Math.floor(Math.random() * n);
  const list = toks.map((t) => {
    if (t.k === 'pc') return { kind: 'pc', characterId: t.charId, init: null };
    if (t.cr) { const [charId, id] = t.cr.split(':'); return { creature: { charId, id }, init: null }; } // son joueur lance son initiative
    if (t.fl) return { follower: { id: t.fl }, init: null }; // suivant (2.9, M12) : le MJ ou son joueur lance l'initiative
    const kind = t.k === 'npc' ? 'ally' : 'npc';
    if (t.srd && byId.get(t.srd)) {
      const c = encCombatants([{ srd: t.srd, count: 1, name: t.name, hidden: !!t.hidden }], byId, roll)[0];
      return { ...c, kind };
    }
    return { kind, name: t.name || ctx.t('plateau.k.' + t.k), init: roll(20), hidden: !!t.hidden };
  });
  let res;
  try { res = await ctx.api.post(ctx.path('/combats'), { name: map.title, combatants: list }, { queue: false }); } catch (e) {
    if (e.status === 409) { ctx.store.invalidate(combatKey(ctx)); ctx.toast(ctx.t('soiree.combat.already'), { type: 'warn' }); return; }
    throw e;
  }
  ctx.store.set(combatKey(ctx), { current: res });
  // jeton → combattant : personnages par fiche, les autres par nom (numérotés à la pose), dans l'ordre
  const pool = [...(res.order || [])];
  const links = [];
  for (const t of toks) {
    const i = pool.findIndex((c) => (t.k === 'pc' ? c.characterId === t.charId : t.cr ? c.creature && `${c.creature.charId}:${c.creature.id}` === t.cr : t.fl ? c.follower?.id === t.fl : c.kind !== 'pc' && !c.creature && !c.follower && c.name === (t.name || ctx.t('plateau.k.' + t.k))));
    if (i >= 0) { links.push({ id: t.id, combatantId: pool[i].id }); pool.splice(i, 1); }
  }
  if (links.length) await send(ctx, map, { op: 'link', links });
  ctx.toast(ctx.t('plateau.fight.started'), { type: 'ok', action: { label: ctx.t('plateau.fight.open'), run: () => { location.hash = `#/c/${ctx.cid}/combat`; } } });
}

/**
 * Jeton montré ou caché : son combattant (combat en cours) suit, sinon il resterait invisible pour la table (le serveur
 * retire aussi les jetons des combattants cachés). Réservé au MJ, comme les combattants cachés.
 */
async function syncCombatHidden(ctx, toks, hidden) {
  const combat = useCombat(ctx);
  if (!combat || !isGm(ctx)) return;
  for (const t of toks) {
    const c = combatantOf(combat, t);
    if (!c || c.kind === 'pc' || !!c.hidden === hidden) continue;
    try { await ctx.api.post(ctx.path(`/combats/${combat.id}/ops`), { action: 'update', args: { id: c.id, hidden } }, { queue: false }); } catch (e) { ctx.toast(e.message, { type: 'error' }); }
  }
  ctx.store.invalidate(combatKey(ctx));
}

// ------------------------------------------------------------ actions (fusionnées dans celles de la vue Carte)
/** Fabrique les actions ; env : { curMap(ctx), model(ctx, map) → modèle affiché }. */
export function boardActions(env) {
  const cur = (ctx) => {
    const map = env.curMap(ctx);
    const m = map && env.model(ctx, map);
    const d = map && ctx.store.get(boardKey(ctx, map.id));
    return map && m && d ? { map, m, bd: { b: d.board, canEdit: !!d.canEdit, canMove: !!d.canMove } } : null;
  };
  return {
    'bt-tool': (el, ctx) => { const t = el.dataset.t || ''; ctx.set({ bt: ctx.ui.bt === t ? '' : t, mode: '', ruler: t === 'ruler' ? ctx.ui.ruler : null, ...(t === 'tpl' ? {} : { tplDraft: null }) }); },
    'tok-sel': (el, ctx, ev) => {
      if (env.justHandled()) return;
      let id = el.dataset.tok;
      // au doigt ou à la souris : le jeton le plus proche du point touché (petits jetons voisins)
      const c = ev?.detail > 0 && Number.isFinite(ev.clientX) ? cur(ctx) : null;
      const pane = c && el.closest('.ct-pz');
      if (pane) { const near = nearestToken(ctx, c.map, c.m, c.bd, env.point(pane, ev)); if (near) id = near.id; }
      ctx.set({ tok: ctx.ui.tok === id ? null : id, cell: null, sel: null });
    },
    'tok-fit': (el, ctx) => { const c = cur(ctx); if (c) fitTokens(c.map, c.m, c.bd.b.tokens); },
    'tok-mine': (el, ctx) => {
      const c = cur(ctx); if (!c) return;
      const t = c.bd.b.tokens.find((x) => x.ctrl && x.ctrl === ctx.me?.id);
      if (!t) return;
      ctx.set({ tok: t.id, cell: null, bt: '' });
      requestAnimationFrame(() => stFocus(`map-${c.map.id}`, t.x / c.m.width, t.y / c.m.height, 4));
    },
    'tok-close': (el, ctx) => ctx.set({ tok: null }),
    'tok-focus': (el, ctx) => {
      const c = cur(ctx); if (!c) return;
      const t = tokenById(c.bd, el.dataset.id); if (!t) return;
      ctx.set({ tok: t.id, cell: null });
      requestAnimationFrame(() => stFocus(`map-${c.map.id}`, t.x / c.m.width, t.y / c.m.height, 2));
    },
    'tok-add': (el, ctx) => { const c = cur(ctx); if (c?.bd.canEdit) addSheet(ctx, c.map, c.m, c.bd); },
    'tok-edit': async (el, ctx) => { const c = cur(ctx); const t = c && tokenById(c.bd, ctx.ui.tok); if (t) await editToken(ctx, c.map, c.bd, t); },
    'tok-hide': async (el, ctx) => {
      const c = cur(ctx); const t = c && tokenById(c.bd, ctx.ui.tok); if (!t) return;
      await send(ctx, c.map, { op: 'update', id: t.id, patch: { hidden: !t.hidden } });
      await syncCombatHidden(ctx, [t], !t.hidden);
      ctx.toast(ctx.t(t.hidden ? 'plateau.revealed' : 'plateau.hiddenNow', { name: t.name || ctx.t('plateau.k.' + t.k) }), { type: 'ok' });
    },
    'tok-del': async (el, ctx) => { const c = cur(ctx); const t = c && tokenById(c.bd, ctx.ui.tok); if (t) await removeToken(ctx, c.map, t); },
    'bt-shape': (el, ctx) => {
      const shape = SHAPES.includes(el.value) ? el.value : 'sphere';
      const d = ctx.ui.tplDraft;
      ctx.set({ tplShape: shape, tplSize: TPL_FT[shape], tplDraft: d ? { ...d, shape, size: TPL_FT[shape] } : null });
    },
    'tpl-share': async (el, ctx) => {
      const c = cur(ctx); const d = ctx.ui.tplDraft; if (!c || !d) return;
      const tpl = { id: newTokId(), shape: d.shape, x: d.x, y: d.y, dir: d.dir, size: d.size };
      // 3.1 (VP29) : type de dégâts, nom du sort, rayon (fléchettes) : l'effet se joue chez chacun selon ce qu'il voit
      if (FX_TYPES.includes(ctx.ui.tplFx)) tpl.fx = ctx.ui.tplFx;
      if (ctx.ui.tplSp) tpl.sp = String(ctx.ui.tplSp).slice(0, 60);
      if (d.shape === 'line' && Number(ctx.ui.tplRay) > 0) tpl.ray = Math.min(10, Math.round(Number(ctx.ui.tplRay)));
      await send(ctx, c.map, { op: 'tplAdd', tpl });
      ctx.set({ tplDraft: null });
      // 3.0 (UX6) : gabarit partagé, retiré d'un Ctrl+Z, remis d'un Ctrl+Maj+Z
      ctx.pushUndo(ctx.t('plateau.undo.tpl'), () => send(ctx, c.map, { op: 'tplRemove', ids: [tpl.id] }), { redo: () => send(ctx, c.map, { op: 'tplAdd', tpl }) });
      ctx.toast(ctx.t('plateau.tpl.sharedOk'), { type: 'ok' });
    },
    'tpl-clear': (el, ctx) => ctx.set({ tplDraft: null }),
    'bt-fx': (el, ctx) => ctx.set({ tplFx: FX_TYPES.includes(el.value) ? el.value : '' }),
    'bt-sol': async (el, ctx) => { const c = cur(ctx); if (!c) return; await send(ctx, c.map, { op: 'settings', sol: SOLS.includes(el.value) ? el.value : '' }); },
    // 4.0 (immersion-cartes) : le MJ coupe (ou rend) la météo et l'heure du monde sur cette carte
    'bt-meteo': async (el, ctx) => { const c = cur(ctx); if (!c) return; await send(ctx, c.map, { op: 'settings', meteo: !!el.checked }); },
    'tpl-del': async (el, ctx) => {
      const c = cur(ctx); if (!c) return;
      const tpl = (c.bd.b.templates || []).find((x) => x.id === el.dataset.id);
      await send(ctx, c.map, { op: 'tplRemove', ids: [el.dataset.id] });
      if (tpl) ctx.pushUndo(ctx.t('plateau.undo.tplDel'), () => send(ctx, c.map, { op: 'tplAdd', tpl }), { redo: () => send(ctx, c.map, { op: 'tplRemove', ids: [tpl.id] }) });
    },
    'bt-place': async (el, ctx) => { const c = cur(ctx); if (c) await placeCombatants(ctx, c.map, c.m, c.bd); },
    'bt-fight': async (el, ctx) => { const c = cur(ctx); if (c) await startFight(ctx, c.map, c.bd); },
    'bt-cursor': (el, ctx) => showCursor(ctx.cid, cur(ctx)?.map.id, el.checked),
    'bt-pmove': async (el, ctx) => { const c = cur(ctx); if (!c) return; await send(ctx, c.map, { op: 'settings', playersMove: el.checked }); ctx.toast(ctx.t(el.checked ? 'plateau.set.pmOn' : 'plateau.set.pmOff'), { type: 'ok' }); },
    'bt-ft': async (el, ctx) => { const c = cur(ctx); const v = Number(el.value); if (!c || !(v > 0 && v <= BOARD_LIMITS.ft)) return; await send(ctx, c.map, { op: 'settings', ft: v }); },
    'bt-tv': async (el, ctx) => {
      const c = cur(ctx); if (!c) return;
      await send(ctx, c.map, { op: 'settings', tv: el.checked });
      ctx.toast(ctx.t(el.checked ? 'plateau.set.tvOn' : 'plateau.set.tvOff', { title: c.map.title }), { type: 'ok' });
    },
    'bt-reveal-all': async (el, ctx) => {
      const c = cur(ctx); if (!c) return;
      const hid = c.bd.b.tokens.filter((t) => t.hidden && t.k !== 'trap'); // les pièges restent cachés (2.5, M8)
      const n = hid.length;
      if (!(await ctx.confirm(ctx.t('plateau.set.revealAllQ', { n }), { ok: ctx.t('plateau.card.reveal') }))) return;
      await send(ctx, c.map, { op: 'reveal' });
      await syncCombatHidden(ctx, hid, false);
    },
    'bt-clear': async (el, ctx) => {
      const c = cur(ctx); if (!c) return;
      const before = c.bd.b.tokens;
      if (!(await ctx.confirm(ctx.t('plateau.set.clearQ', { n: before.length }), { danger: true, ok: ctx.t('plateau.set.clear') }))) return;
      await send(ctx, c.map, { op: 'clear', what: 'tokens' });
      ctx.set({ tok: null });
      ctx.pushUndo(ctx.t('plateau.undo.clear'), () => send(ctx, c.map, { op: 'add', tokens: before }), { redo: () => send(ctx, c.map, { op: 'clear', what: 'tokens' }) });
      ctx.toast(ctx.t('plateau.set.cleared'));
    },
    'ct-cell-tok': (el, ctx) => { const c = cur(ctx); if (c?.bd.canEdit) addSheet(ctx, c.map, c.m, c.bd); },
    ...VIS.visionActions({ cur, send: (ctx, map, body) => send(ctx, map, body) }),
    ...PL.doorActions({ cur, send: (ctx, map, body) => send(ctx, map, body) }),
  };
}
/** 3.1 (VP29) : un sort reconnu (saisi ou choisi dans la liste) règle forme, taille, type et fléchettes ; un nom maison est
 * seulement gardé comme étiquette. Lié à la saisie (data-bind), à chaque lettre : seul un nom exact déclenche le réglage. */
function sortChoisi(ctx, value) {
  const name = String(value || '').trim().slice(0, 60);
  const spells = ctx.store.get(refKey('srd-sorts.json')) || [];
  const sp = name && Array.isArray(spells) ? spells.find((x) => x.n?.toLowerCase() === name.toLowerCase() || x.fr?.toLowerCase() === name.toLowerCase()) : null;
  const e = sp ? effetDuSort(sp) : null;
  const shape = e ? gabaritDeForme(e.forme) : null;
  const patch = { tplSp: name };
  if (e) {
    if (e.type) patch.tplFx = e.type;
    if (shape) { patch.tplShape = shape; patch.tplSize = e.taille || (e.forme === 'rayon' ? 60 : TPL_FT[shape]); patch.tplRay = e.forme === 'rayon' ? e.projectiles : 0; }
    const d = ctx.ui.tplDraft;
    if (d && shape) patch.tplDraft = { ...d, shape, size: patch.tplSize };
  }
  ctx.set(patch);
}
/** Case choisie (vue Carte) : porte ouverte ou fermée, lumière posée ici (vision et lumière, 2.5). */
export const cellVision = (ctx, map, m, bd, i) => PL.cellDoorsHtml(ctx, map, m, bd, i) + VIS.cellBits(ctx, map, m, bd, i);
export const boardBinds = {
  'bt-sort': (v, ctx) => sortChoisi(ctx, v),
  'bt-ray': (v, ctx) => { ctx.ui.tplRay = Math.max(0, Math.min(10, Math.round(Number(v) || 0))); ctx.render(); },
  'bt-size': (v, ctx) => {
    const n = Math.max(5, Math.min(BOARD_LIMITS.tplFt, Math.round(Number(v) || 0)));
    if (!Number.isFinite(n)) return;
    const d = ctx.ui.tplDraft;
    ctx.ui.tplSize = n;
    if (d) d.size = n;
    ctx.render();
  },
};

// 2.13 (BK1) : jeton glissé par un autre (geste en direct) : il bouge tout de suite à l'écran, sans relecture ; la pose
// enregistrée arrive ensuite avec le plateau projeté. Sans fin de geste (coupure de celui qui glissait) : relu après 4 s.
const liveFallback = new Map();
onLiveToken((cid, mapId, token) => {
  const key = `/api/campaigns/${cid}/entries/${mapId}/board`;
  if (TD.t === 'tok' && TD.map === mapId && TD.id === token.id) return; // je le tiens moi-même
  noterDirect(token.id); // 3.1 : il suit déjà le geste de l'autre, pas de pas à pas en plus
  const d = store.get(key);
  if (!d?.board?.tokens?.some((t) => t.id === token.id)) return;
  store.patch(key, (x) => (x ? { ...x, board: { ...x.board, tokens: x.board.tokens.map((t) => (t.id === token.id ? { ...t, x: token.x, y: token.y } : t)) } } : x));
  clearTimeout(liveFallback.get(key));
  if (token.end) liveFallback.delete(key);
  else liveFallback.set(key, setTimeout(() => { liveFallback.delete(key); store.invalidate(key, { exact: true }); }, 4000));
});

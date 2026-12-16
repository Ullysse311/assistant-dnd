/* Chantier F (2.0) « Soirée » : écran de table (télévision, vidéoprojecteur), vision A6. Vue plein écran, en lecture
   seule, ouverte sans compte par l'adresse à jeton du MJ (#/tv/<jeton>, jeton « affichage » du chantier C, géré par H) :
   ordre d'initiative sans créature cachée, round, à qui le tour, document ou carte révélés, citation du soir, bilan de la
   soirée quand le MJ l'y envoie (views/_bilan.js). Lisible à
   3 m (tailles en vw), ambiance de nuit d'un geste, écran maintenu allumé. Données : GET /api/display/:jeton (le serveur
   ne renvoie que ce qui est publié au groupe : jamais de PV chiffrés) ; temps réel : /api/display/:jeton/events.
   2.2 : carte de combat choisie par le MJ (« Sur l'écran de table ») avec ses jetons visibles (jamais les cachés : le
   serveur les retire), cadrée sur les jetons et la zone révélée, tour en cours et états en badge.
   Dés animés : chaque jet public arrive en carte animée aux couleurs des dés du joueur (calque _des-fx.js, posé hors
   du rendu), plusieurs cartes côte à côte, historique récent sur le côté ; GET /api/display/:jeton/dice (le serveur ne
   donne que les jets publiés au groupe, selon les réglages du MJ : afficher, combat seulement, durée, taille).
   2.8 (J8) : sondage éclair de la soirée (question, compte à rebours, barres de résultat ; jamais de nom pour un vote
   secret : le serveur ne les envoie pas), puis son résultat pendant deux minutes. 2.8 (A11) : QR code d'invitation,
   seulement quand le MJ l'y envoie (15 minutes au plus, retiré dès que le lien sert) ; il prend alors tout l'écran.
   2.9 (M11) : ambiance sonore du MJ jouée par l'écran (views/_ambiance-tv.js : lecteur, « Activer le son »).
   3.0 (lot 4, ecran-cinema) : écran cinématique (views/_cinema-tv.js : grands moments, ouverture de la soirée, PNJ qui
   parle, écran noir, minuteur, ponctuations), caméra réalisée sur la carte de combat (VP34), écran d'attente avec la
   carte de région en parallaxe et la citation du soir (VP7), cadre de combat (VP28). Aperçu de la régie du MJ (MJ1) :
   #/tv/apercu-<campagne>, ouvert dans un cadre de l'écran du MJ, lit GET /api/campaigns/:cid/regie/apercu (mêmes
   filtres que l'écran, sans le son) et se relit quand la régie le lui demande (postMessage de la même origine).
   4.3 (table-joueurs-complete) : campagne entre joueurs, écran lancé par un organisateur (mêmes filtres : ce que voit le
   groupe) ; le dernier jet annoncé y compte les réussites (views/_tv-jets.js), relu à chaque avis `rollreq`.
   Après la 4.3.1 : QR code de la télécommande du conteur (lien d'un soir, sans compte), comme celui d'une invitation. */
import { condText, hpWord, hpTone } from './_soiree.js';
import { holdWake } from './_soiree-mode.js';
import { modelOf, mapSvg } from './_carte-render.js';
import { tokensSvg, templatesSvg, tokensBox, hpRing } from './_carte-tokens.js';
import { veilSvg } from './_carte-veil.js';
import { cellCorners, UNKNOWN } from '../../../shared/mapdata.js';
import { conditionIcon, P } from '../core/icons.js';
import { ambient } from '../core/theme.js';
import { store } from '../core/store.js';
import { createTvLayer, tvHistoryHtml } from './_des-fx.js';
import { tvRecapHtml } from './_bilan.js';
import { focusFrame, readHtml } from './_tv-donjon.js';
import { qrSvg } from '../../../shared/qr.js';
import { tvTimerAttrs, clockNow, ensureTicker } from './_sondage.js'; // sondage éclair (2.8, J8)
import { pollSummary } from './_sondage-logic.js';
import { tvAudioKey, tvAudioSync, tvAudioDrop, tvSoundButton, tvSoundAsk, tvAudioActions } from './_ambiance-tv.js'; // 2.9 (M11)
import { cinemaSync, cinemaDrop, cinemaVoice, cinemaSting, cinemaNiveau, cameraOf } from './_cinema-tv.js'; // 3.0 (lot 4)
import { tvMusiqueKey, tvMusiqueSync, tvMusiqueDrop } from './_musique-tv.js'; // 4.0 (musique) : lecteur YouTube
import { sceneTvHtml } from './_scene-tv.js'; // 4.0 (immersion-scenes) : scène illustrée plein écran
import { docGrandHtml } from './_document-grand.js'; // 4.0 (immersion-scenes) : document montré en grand
import './_telecommande-icones.js'; // télécommande du conteur (après la 4.3.1) : QR code du lien d'un soir
import { jetsTvHtml } from './_tv-jets.js'; // 4.3 (table-joueurs-complete) : jet annoncé entre joueurs (« 3 sur 5 ont réussi »)
import { app } from '../core/app.js';
import { portraitHtml } from '../core/portrait.js'; // 3.1 (VP3) : portrait des personnages dans l'ordre du combat
import { appliquerLumiere, poserFond, lumiereVue } from '../core/lumiere.js'; // 3.1 (lot 6, VP12) : lumière et météo du monde
// 4.0 (immersion-cartes) : vie des cartes sur l'écran de table (météo, nuit, feux, eau, fumées)
import { vieCartes } from './_carte-vie-pont.js';
import { modeVieAppareil } from '../core/vie-cartes.js';
import { encreActive } from './_carte-encre.js';
// 3.1 (carte vivante : VP8, VP29, VP31, VP32, VP33) : jetons à portrait et états animés, effets de sorts, relief (régie)
import * as FX from '../core/carte-fx/index.js';
import { etatsAnimes, RELIEF } from '../core/carte-fx/logique.js';
import { portraitJeton } from './_carte-tokens.js';
import { cellulesVuesD } from './_carte-veil.js';
import { decodeSight } from '../../../shared/vision.js';

const keyOf = (token) => `/api/display/${encodeURIComponent(token)}`;
// aperçu de la régie (MJ1) : #/tv/apercu-<campagne>
const PREVIEW_RE = /^apercu-([A-Za-z0-9]{12})$/;
const previewKey = (cid) => `/api/campaigns/${encodeURIComponent(cid)}/regie/apercu`;
let previewOn = '';
let previewPoll = null;
/** Aperçu : relu quand la régie le demande (même origine), et toutes les 20 s. */
function previewConnect(cid) {
  if (previewOn === cid) return;
  previewDisconnect();
  previewOn = cid;
  window.addEventListener('message', onPreviewMessage);
  previewPoll = setInterval(() => store.invalidate(previewKey(cid), { exact: true }), 20000);
}
function onPreviewMessage(e) {
  if (e.origin !== location.origin || !e.data || e.data.gdgApercu !== 'relire' || !previewOn) return;
  store.invalidate(previewKey(previewOn), { exact: true });
}
function previewDisconnect() {
  window.removeEventListener('message', onPreviewMessage);
  if (previewPoll) { clearInterval(previewPoll); previewPoll = null; }
  previewOn = '';
}
const diceKeyOf = (token) => `${keyOf(token)}/dice`;
let es = null;
let esToken = '';
let poll = null;
/** Temps réel : un avis de changement relit la vue ; relecture de secours toutes les 30 s. */
function connect(token) {
  if (esToken === token && es) return;
  disconnect();
  esToken = token;
  let tm = null, td = null, ta = null, tmu = null;
  // plusieurs avis d'affilée (un tour qui passe, des PV qui changent) : une seule relecture
  const refresh = () => { if (tm) return; tm = setTimeout(() => { tm = null; store.invalidate(keyOf(token), { exact: true }); }, 300); };
  // un jet de dés : seulement la liste des jets, vite (la carte doit arriver avec le jet)
  const refreshDice = () => { if (td) return; td = setTimeout(() => { td = null; store.invalidate(diceKeyOf(token), { exact: true }); }, 80); };
  // ambiance sonore (2.9) : seulement ce que l'écran joue, tout de suite (un bruitage doit partir avec le geste du MJ)
  const refreshAudio = () => { if (ta) return; ta = setTimeout(() => { ta = null; store.invalidate(tvAudioKey(token), { exact: true }); }, 30); };
  // 4.0 (musique) : la vidéo YouTube du MJ (seulement elle, tout de suite)
  const refreshMusique = () => { if (tmu) return; tmu = setTimeout(() => { tmu = null; store.invalidate(tvMusiqueKey(token), { exact: true }); }, 30); };
  const onChange = (e) => {
    let kind = '', ev = {};
    try { ev = JSON.parse(e.data || '{}') || {}; kind = ev.kind || ''; } catch (err) { kind = ''; }
    if (kind === 'dice') { refreshDice(); return; }
    // 3.0 (VP35) : niveau gagné, ponctuation sonore de l'écran (rien à relire)
    if (kind === 'tv' && ev.action === 'sting') { cinemaSting(ev.type === 'level' ? 'level' : 'crit'); if (ev.type === 'level') cinemaNiveau(ev.hero || null); return; }
    if (kind === 'ambiance') { refreshAudio(); return; }
    if (kind === 'musique') { refreshMusique(); return; }
    refresh();
    // réglages du MJ (campagne) et combat (« seulement pendant un combat ») changent aussi les jets montrés
    if (kind === 'campaign' || kind === 'combat' || !kind) refreshDice();
    if (kind === 'campaign' || !kind) { refreshAudio(); refreshMusique(); } // module « Ambiance sonore » éteint ou rallumé
  };
  const both = () => { refresh(); refreshDice(); refreshAudio(); refreshMusique(); };
  try {
    es = new EventSource(`${keyOf(token)}/events`);
    es.addEventListener('change', onChange);
    // 3.0 (VP37) : niveau de la voix du MJ pendant qu'un PNJ parle (éphémère : ni numéro ni relecture)
    es.addEventListener('voix', (e) => { try { cinemaVoice(JSON.parse(e.data || '{}')); } catch (err) { /* illisible */ } });
    // flux coupé (lien révoqué par le MJ, serveur redémarré) : relecture tout de suite ; un lien révoqué affiche alors
    // « lien plus valable » au lieu de garder la partie à l'écran jusqu'à la relecture de secours (QA MJ-06)
    es.addEventListener('error', both);
  } catch (e) { es = null; }
  poll = setInterval(both, 30000);
}
function disconnect() {
  try { es?.close(); } catch (e) { /* déjà fermé */ }
  es = null; esToken = '';
  if (poll) { clearInterval(poll); poll = null; }
}

// ------------------------------------------------------------ dés animés
let layer = null;
let layerToken = '';
/** Donne les jets reçus au calque des cartes (créé au premier usage, hors du rendu de la vue). */
function syncDice(token, d) {
  if (!d || !d.settings) return;
  if (!layer || layerToken !== token || !layer.root.isConnected) { layer?.destroy(); layer = createTvLayer(); layerToken = token; }
  layer.configure(d.settings);
  if (d.settings.show) layer.push(d.items || [], d.at);
}
function dropLayer() { layer?.destroy(); layer = null; layerToken = ''; }

function orderHtml(ctx, c) {
  const { esc, th, icon } = ctx;
  const rows = c.order.map((x) => {
    const st = x.hpState && (x.kind === 'pc' || ['down', 'dead'].includes(x.hpState)) ? `<span class="tv-st tone-${hpTone(x.hpState)}">${x.kind !== 'pc' ? th('soiree.combat.defeated') : hpWord(x.hpState)}</span>` : '';
    const conds = (x.conditions || []).map((k) => `<span class="tv-cond">${icon(conditionIcon(k))}<span>${esc(condText(k, k === 'exhaustion' ? x.exhaustion : 0))}</span></span>`).join('');
    return `<li class="tv-row${x.current ? ' tv-now' : ''} tv-k-${esc(x.kind)}" data-key="o-${esc(x.id)}"${x.current ? ' aria-current="true"' : ''}><span class="tv-init num">${x.init ?? '—'}</span><span class="tv-name">${x.kind === 'pc' && x.portrait ? portraitHtml({ name: x.name, ...x.portrait }, { taille: 's', src: x.portrait.image || '' }) : x.visual ? `<span class="vis-thumb vis-img tv-vis" aria-hidden="true"><img src="${esc(x.visual)}" alt="" decoding="async"></span>` : icon(x.kind === 'pc' ? 'user' : x.kind === 'ally' ? 'shield' : 'skull')}<b>${esc(x.name)}</b></span><span class="tv-meta">${st}${conds}</span></li>`;
  }).join('');
  return `<section class="tv-panel tv-order" aria-labelledby="tv-ord-h"><h2 id="tv-ord-h">${icon('sword')}${th('soir.tv.order')}</h2>${c.order.length ? `<ol style="--tv-rows:${Math.ceil(c.order.length / 2)}">${rows}</ol>` : `<p class="tv-muted">${th('soiree.combat.emptyOrder')}</p>`}</section>`;
}
/** Boîte englobante des cases révélées (unités de carte), une case de marge ; null si tout est visible ou rien n'est révélé. */
function revealedBox(m) {
  if (!m.fogOn || !m.rev) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < m.n; i++) {
    if (m.rev[i] !== 'r' || m.cells[i] === UNKNOWN) continue;
    for (const [x, y] of cellCorners(m, i)) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  }
  if (!Number.isFinite(x0)) return null;
  const pad = m.cell;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(m.width, x1 + pad); y1 = Math.min(m.height, y1 + pad);
  const w = x1 - x0, h = y1 - y0;
  if (w >= m.width * 0.95 && h >= m.height * 0.95) return null;
  return { x: x0, y: y0, w, h };
}
function revealedHtml(ctx, r, st = {}) {
  if (!r) return '';
  const { esc, th, icon } = ctx;
  let visual = '';
  if (r.type === 'map' && r.data) {
    const m = modelOf({ id: r.id, version: r.revealedAt, data: r.data, updatedAt: r.revealedAt });
    // 4.0 (immersion-cartes) : la carte montrée vit aussi (météo et moment du monde, feux, eau)
    const VM = m && !r.image ? vieCartes() : null;
    const VIE = VM ? VM.preparerVie(m, { lumiere: lumiereVue(st.monde), board: null, mode: modeVieAppareil() }) : null;
    let svg = m ? mapSvg(m, { view: 'player', key: 'tv', lang: ctx.lang, overlay: !!r.image, vie: VIE ? VIE.svg : null, attrs: `role="img" aria-label="${esc(r.title)}"` }) : '';
    if (svg) {
      // une seule image SVG, cadrée sur la zone révélée (plus une case de marge) et ajustée à la place disponible sans
      // déformation : lisible à 3 m et toujours dans la hauteur de l'écran (QA MJ-20) ; l'image de fond passe dans le SVG
      const b = revealedBox(m) || { x: 0, y: 0, w: m.width, h: m.height };
      const r2 = (v) => Math.round(v * 100) / 100;
      svg = svg.replace(/viewBox="[^"]*"/, `viewBox="${r2(b.x)} ${r2(b.y)} ${r2(b.w)} ${r2(b.h)}"`).replace(/preserveAspectRatio="[^"]*"/, 'preserveAspectRatio="xMidYMid meet"');
      if (r.image) svg = svg.replace(/^(<svg[^>]*>)/, `$1<image href="${esc(r.image)}" x="0" y="0" width="${r2(m.width)}" height="${r2(m.height)}" preserveAspectRatio="none"/>`);
    }
    const hote = VIE && VIE.mode === 'anime' && VIE.effets.length ? VM.hoteVie(`tv-r-${r.id}`) : '';
    if (VM) brancherVieTv(VM, `tv-r-${r.id}`, '.tv-rev:not(.tv-board) .tv-map', VIE, m, !!hote, (racine) => racine.querySelector(':scope > svg.ct-svg'));
    visual = `<div class="tv-map">${svg}${hote}</div>`;
  } else if (r.image) visual = `<img class="tv-img" src="${esc(r.image)}" alt="${esc(r.title)}">`;
  // 2.9 (M10) : lieu ou PNJ montré depuis le plan de séance (fiche publiée au groupe)
  const [ic, k] = { map: ['map', 'soir.tv.map'], place: ['pin', 'scn.tv.place'], npc: ['user', 'scn.tv.npc'] }[r.type] || ['scroll', 'soir.tv.doc'];
  return `<section class="tv-panel tv-rev tv-rev-${esc(r.type)}" aria-labelledby="tv-rev-h"><h2 id="tv-rev-h">${icon(ic)}${th(k)}</h2>
    <h3 class="tv-revt">${esc(r.title)}</h3>${visual}${!visual && r.body ? `<div class="prose tv-body">${ctx.md(String(r.body).slice(0, 1200))}</div>` : ''}</section>`;
}

/**
 * Carte de combat (plateau) : jetons visibles posés sur la carte, cadrée sur les jetons et la zone révélée (au moins
 * 12 × 7 cases, pour rester lisible à 3 m), noms sous les jetons, tour en cours cerclé d'or, PV et états en badge.
 */
function boardHtml(ctx, bv, combat, s = {}) {
  if (!bv?.data) return '';
  const { esc, th, icon } = ctx;
  const m = modelOf({ id: bv.id, version: bv.board?.tvAt || '', data: bv.data, updatedAt: '' });
  if (!m) return '';
  const toks = bv.board?.tokens || [];
  const byId = new Map((combat?.order || []).map((c) => [c.id, c]));
  const r2 = (v) => Math.round(v * 100) / 100;
  // cadre : jetons (deux cases de marge) et cases révélées ; au moins 12 × 7 cases, jamais plus que la carte
  const rb = revealedBox(m);
  const tb = tokensBox(m, toks);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  if (tb) { const pad = m.cell * 2; x0 = tb.x0 - pad; y0 = tb.y0 - pad; x1 = tb.x1 + pad; y1 = tb.y1 + pad; }
  if (rb) { x0 = Math.min(x0, rb.x); y0 = Math.min(y0, rb.y); x1 = Math.max(x1, rb.x + rb.w); y1 = Math.max(y1, rb.y + rb.h); }
  // salle montrée par le MJ (2.5, M6) : le cadre se pose sur elle
  const fb = focusFrame(m, bv);
  if (fb) ({ x0, y0, x1, y1 } = fb);
  if (!Number.isFinite(x0)) { x0 = 0; y0 = 0; x1 = m.width; y1 = m.height; }
  const minW = Math.min(m.width, m.cell * 12), minH = Math.min(m.height, m.cell * 7);
  if (x1 - x0 < minW) { const c = (x0 + x1) / 2; x0 = c - minW / 2; x1 = c + minW / 2; }
  if (y1 - y0 < minH) { const c = (y0 + y1) / 2; y0 = c - minH / 2; y1 = c + minH / 2; }
  let w = Math.min(m.width, x1 - x0), h = Math.min(m.height, y1 - y0);
  // 4.0 (cartes-v4-2) : la carte remplit l'écran de table : le cadre prend la proportion de la place qu'elle y a (tout
  // l'écran ; les trois quarts en combat, le tour et l'ordre à droite), sans dépasser la carte
  const ecran = globalThis.innerWidth > 0 && globalThis.innerHeight > 0 ? (globalThis.innerWidth * (combat ? 0.74 : s.quote ? 0.68 : 1)) / globalThis.innerHeight : 16 / 9;
  if (w / h < ecran) { const w2 = Math.min(m.width, h * ecran); x0 -= (w2 - w) / 2; w = w2; } else { const h2 = Math.min(m.height, w / ecran); y0 -= (h2 - h) / 2; h = h2; }
  x0 = Math.max(0, Math.min(m.width - w, x0)); y0 = Math.max(0, Math.min(m.height - h, y0));
  // 3.1 (VP33) : vue en relief choisie dans la régie (inclinaison fixe : l'écran de table ne se manipule pas)
  const relief = !!s.regie?.camera?.relief;
  const kRel = relief ? Math.cos((RELIEF.inclinaison * Math.PI) / 180) : 1;
  // 4.0 (immersion-cartes) : vie de la carte (calque fixe dans le SVG ; calque animé par-dessus, troué sous les jetons) ;
  // le groupe ne voit vivre que les cases que le serveur lui montre (vision)
  const vusTv = bv.board?.vision?.on && bv.board.sight ? decodeSight(bv.board.sight, m.n) : null;
  const VM = !bv.image ? vieCartes() : null;
  const VIE = VM ? VM.preparerVie(m, { lumiere: lumiereVue(s.monde), board: bv.board || null, vus: vusTv, sight: bv.board?.sight || '', mode: modeVieAppareil() }) : null;
  let svg = mapSvg(m, { view: 'player', key: 'tvb', lang: ctx.lang, overlay: !!bv.image, relief: relief && !bv.image, sol: bv.board?.sol || '', doors: bv.board?.doors || null, vie: VIE ? VIE.svg : null, attrs: `role="img" aria-label="${esc(bv.title)}"${relief ? ` style="--cv-dx:0;--cv-dy:${(-Math.tan((RELIEF.inclinaison * Math.PI) / 180)).toFixed(3)}"` : ''}` });
  if (!svg) return '';
  svg = svg.replace(/viewBox="[^"]*"/, `viewBox="${r2(x0)} ${r2(y0)} ${r2(w)} ${r2(h)}"`).replace(/preserveAspectRatio="[^"]*"/, 'preserveAspectRatio="xMidYMid meet"');
  if (bv.image) svg = svg.replace(/^(<svg[^>]*>)/, `$1<image href="${esc(bv.image)}" x="0" y="0" width="${r2(m.width)}" height="${r2(m.height)}" preserveAspectRatio="none"/>`);
  const face = (t) => {
    const c = t.combatantId ? byId.get(t.combatantId) : null;
    const conds = c ? (c.conditions || []).length : 0;
    // noms sous les personnages des joueurs et sous la créature dont c'est le tour (les autres : initiales et numéro,
    // le nom complet est dans l'ordre d'initiative) : rien ne se chevauche, lisible à 3 m
    return { hp: c ? hpRing(c) : null, conds, condPath: conds === 1 ? P[conditionIcon(c.conditions[0])] || '' : '', turn: !!c?.current, name: t.k === 'pc' || !!c?.current, nameSize: 26, etats: etatsAnimes(c), portrait: t.k === 'pc' && c?.portrait ? portraitJeton(c.portrait) : c?.visual ? { img: c.visual } : null, uid: `tv-${t.id}` }; // 4.0 (finitions-b) : visuel du monstre
  };
  const order = { marker: 0, trap: 1, treasure: 1, object: 1, npc: 2, monster: 2, pc: 3 };
  const sorted = [...toks].sort((a, b) => (order[a.k] ?? 2) - (order[b.k] ?? 2));
  // vision et lumière (2.5) : voile de ce que le groupe ne voit pas (vue reçue du serveur, déjà projetée)
  // 4.0 (immersion-cartes) : sur une carte dessinée, la vie de la carte remplace la teinte (la nuit tombe dehors seulement)
  const tint = bv.image || !VM ? FX.teinteMonde(lumiereVue(s.monde)) : null;
  const tintR = tint ? `<rect class="cv-teinte-tv" x="0" y="0" width="${r2(m.width)}" height="${r2(m.height)}" fill="${tint.couleur.replace(/[^\w#(). ,%-]/g, '')}" opacity="${tint.opacite}" style="mix-blend-mode:multiply" pointer-events="none"/>` : '';
  const layer = `${tintR}${veilSvg(m, bv.board, { key: 'tv' })}${templatesSvg(m, bv.board?.templates || [], { board: bv.board, clip: cellulesVuesD(m, bv.board, false), clipId: 'cv-tplclip-tv' })}${tokensSvg(m, sorted, face, { debout: relief ? 1 / kRel : 0 })}`;
  svg = svg.replace(/<\/svg>\s*$/, `${layer}</svg>`);
  if (relief) {
    // plateau incliné : écrasé autour du centre du cadre, cadre resserré d'autant (la carte remplit l'écran)
    const cx = x0 + w / 2, cy = y0 + h / 2;
    svg = svg.replace(/^(<svg[^>]*>)/, `$1<g class="cv-relief-tv" transform="translate(${r2(cx)} ${r2(cy)}) scale(1 ${kRel.toFixed(4)}) translate(${r2(-cx)} ${r2(-cy)})">`).replace(/<\/svg>\s*$/, '</g></svg>');
    svg = svg.replace(/viewBox="[^"]*"/, `viewBox="${r2(x0)} ${r2(cy - (h * kRel) / 2 - m.cell)} ${r2(w)} ${r2(h * kRel + m.cell)}"`);
  }
  // 3.0 (VP34) : caméra réalisée. Toute la carte passe dans un groupe que la caméra déplace en douceur (transition CSS,
  // le groupe garde sa clé d'un rendu à l'autre) : vue d'ensemble, gros plan sur le combattant actif, cible d'un sort
  const cam = cameraOf(m, bv, combat, { x: x0, y: y0, w, h }, tokensBox);
  svg = svg.replace(/^(<svg[^>]*>)/, `$1<g class="cin-tv-cam" data-key="cin-cam" data-shot="${cam.shot}" style="${cam.style}">`).replace(/<\/svg>\s*$/, '</g></svg>');
  if (cam.until) setTimeout(() => app.render(), Math.max(50, cam.until - Date.now()));
  // 3.1 : lecteur des effets (gabarits de sort, pas à pas des jetons) sur la vue du groupe, déjà projetée par le serveur
  setTimeout(() => {
    const racine = document.querySelector('.tv-board .tv-map');
    if (!racine) return;
    const b = bv.board || {};
    FX.apresRendu({
      cle: `tv-${bv.id}`, racine, m, board: b, gm: false, sight: b.vision?.on && b.sight ? decodeSight(b.sight, m.n) : null, vu: cellulesVuesD(m, b, false),
      ref: () => racine.querySelector('g.cv-relief-tv') || racine.querySelector('g.cin-tv-cam'),
      jeton: (id) => racine.querySelector(`[data-tok="${CSS.escape(id)}"]`), unite: () => 1,
    });
  }, 0);
  const hote = VIE && VIE.mode === 'anime' && VIE.effets.length ? VM.hoteVie(`tv-b-${bv.id}`) : '';
  if (VM) brancherVieTv(VM, `tv-b-${bv.id}`, '.tv-board .tv-map', VIE, m, !!hote, (racine) => racine.querySelector('g.cv-relief-tv') || racine.querySelector('g.cin-tv-cam'), vusTv);
  return `<section class="tv-panel tv-rev tv-board" aria-labelledby="tv-board-h" data-shot="${cam.shot}"><h2 id="tv-board-h">${icon('map')}${th('plateau.tv.map')}</h2>
    <h3 class="tv-revt">${esc(bv.title)}</h3><div class="tv-map">${svg}${hote}</div></section>`;
}

/** 4.0 (immersion-cartes) : branche (ou arrête) le calque animé de la carte de l'écran de table après le rendu. */
function brancherVieTv(VM, cle, sel, VIE, m, avecHote, ref, vus = null) {
  setTimeout(() => {
    const racine = document.querySelector(sel);
    VM.brancherVie({ cle, tv: true, hote: avecHote ? racine?.querySelector(':scope > .cvie-hote') : null, prep: VIE, m, vus, encre: encreActive(),
      ref: () => (racine ? ref(racine) : null), jetons: () => (racine ? racine.querySelectorAll('[data-tok]') : []), surLent: () => app.render() });
  }, 0);
}

/** Sondage éclair (2.8) : question, compte à rebours, une barre par réponse ; résultat final une fois fermé. */
function pollHtml(ctx, p, storeKey) {
  if (!p) return '';
  const { esc, th, icon } = ctx;
  const win = new Set(p.open ? [] : p.winners || []);
  const clock = p.open
    ? (p.endsAt ? `<span class="tv-plclock num" role="timer" aria-label="${th('pl.timeLeft')}"${tvTimerAttrs(p, storeKey)}>${esc(clockNow(p))}</span>` : `<span class="tv-muted">${th('pl.tag.manual')}</span>`)
    : `<span class="tv-plclosed"${tvTimerAttrs(p, storeKey)}>${th('pl.closed')}</span>`;
  const rows = p.options.map((o) => `<li class="tv-plopt${win.has(o.n) ? ' tv-plwin' : ''}" style="--pct:${Number(o.pct) || 0}%" data-key="tvpl-${o.n}"><span class="tv-pllbl">${win.has(o.n) ? icon('star') : ''}<b>${esc(o.label)}</b></span><span class="tv-plnum num">${th('pl.count', { n: o.count, pct: o.pct })}</span>${o.voters?.length ? `<span class="tv-plvoters">${esc(o.voters.join(', '))}</span>` : ''}</li>`).join('');
  return `<section class="tv-panel tv-poll${p.open ? '' : ' tv-pldone'}" aria-labelledby="tv-pl-h" data-key="tv-poll-${esc(p.id)}"><div class="tv-plh"><h2 id="tv-pl-h">${icon('plPoll')}${th(p.open ? 'pl.title' : 'pl.result')}</h2>${clock}</div>
    <p class="tv-plq">${esc(p.question)}</p><ol class="tv-plopts">${rows}</ol>
    <p class="tv-muted tv-plsum">${th('pl.votes', { n: p.total })} · ${th(p.secret ? 'pl.tag.secret' : 'pl.tag.hands')}${p.open ? '' : ` · <b>${esc(pollSummary(p, ctx.t))}</b>`}</p></section>`;
}
/** QR code d'invitation envoyé par le MJ (2.8) : grand, noir sur blanc, avec le lien en clair. */
function inviteHtml(ctx, inv, storeKey) {
  const { esc, th, icon } = ctx;
  let qr = '';
  try { qr = qrSvg(inv.url, { label: ctx.t('iq.qrLabel') }); } catch (e) { qr = ''; }
  return `<section class="tv-panel tv-invite" aria-labelledby="tv-iq-h" data-key="tv-invite" data-poll-gone="${esc(inv.until || '')}" data-poll-key="${esc(storeKey)}">
    <div class="tv-iqqr">${qr}</div><div class="tv-iqtxt"><h2 id="tv-iq-h">${icon('plQr')}${th('iq.tvTitle')}</h2><p class="tv-iqscan">${th('iq.scan')}</p>
    <p class="tv-iqurl"><code>${esc(inv.url)}</code></p><p class="tv-iqmeta">${th('iq.role', { role: ctx.t('role.' + inv.role) })} · ${th('iq.tvUntil', { t: ctx.fmtDate(inv.until, 'time') })}</p></div></section>`;
}

/**
 * Télécommande du conteur (après la 4.3.1) : QR code du lien d'un soir, envoyé par un organisateur, jusqu'à ce que le
 * conteur l'ouvre (le serveur le retire alors) ou que son délai d'ouverture passe.
 */
function conteurHtml(ctx, c, storeKey) {
  const { esc, th, icon } = ctx;
  let qr = '';
  try { qr = qrSvg(c.url, { label: ctx.t('tlc.qrLabel') }); } catch (e) { qr = ''; }
  return `<section class="tv-panel tv-invite tlc-tv" aria-labelledby="tv-tlc-h" data-key="tv-conteur" data-poll-gone="${esc(c.until || '')}" data-poll-key="${esc(storeKey)}">
    <div class="tv-iqqr">${qr}</div><div class="tv-iqtxt"><p class="tlc-tv-k">${icon('tlcRemote')}<span>${th('tlc.tv.title')}${c.label ? ` · ${esc(c.label)}` : ''}</span></p><h2 id="tv-tlc-h" class="tlc-tv-h">${th('tlc.tv.scan')}</h2>
    <ul class="tlc-tv-b"><li>${icon('lock')}<span>${th('tlc.tv.b1')}</span></li><li>${icon('tlcRemote')}<span>${th('tlc.tv.b2')}</span></li><li>${icon('tlcPower')}<span>${th('tlc.tv.b3')}</span></li></ul>
    <p class="tv-iqmeta">${th('tlc.tv.until', { t: ctx.fmtDate(c.until, 'time') })}</p></div></section>`;
}

/**
 * Écran d'attente (3.0, VP7) : la carte de région publiée au groupe (son image) glisse lentement en deux plans
 * (parallaxe ; immobile quand les animations sont réduites), avec la citation du soir par-dessus.
 */
function waitHtml(ctx, s) {
  const { esc, th, icon } = ctx;
  const img = s.region?.image || '';
  const layers = img
    ? `<img class="cin-tv-par cin-tv-par1" src="${esc(img)}" alt=""><img class="cin-tv-par cin-tv-par2" src="${esc(img)}" alt="">`
    : '<div class="cin-tv-par cin-tv-parnone"></div>';
  const q = s.quote ? `<blockquote class="cin-tv-wquote"><p>${th('q2.tv.quote', { text: s.quote.text })}</p>${s.quote.author ? `<footer>— ${esc(s.quote.author)}</footer>` : ''}</blockquote>` : '';
  return `<section class="tv-panel cin-tv-wait" aria-labelledby="cin-tv-wait-h" data-key="cin-wait"><div class="cin-tv-scene" aria-hidden="true">${layers}<div class="cin-tv-mist"></div></div>
    <div class="cin-tv-wtxt"><h2 id="cin-tv-wait-h" class="tv-big">${icon('campfire')}${th('cin.tv.wait')}</h2>${s.region?.title ? `<p class="cin-tv-wregion">${icon('map')}${esc(s.region.title)}</p>` : ''}${q}</div></section>`;
}

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'tv', scope: 'global', auth: false, layout: 'bare', title: 'soir.tv.title' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const token = ctx.route.id || '';
    // 3.0 (MJ1) : aperçu de la régie, dans un cadre de l'écran du MJ (ses droits de MJ, les filtres de l'écran, sans son)
    const pv = PREVIEW_RE.exec(token);
    const pq = pv ? ctx.use(previewKey(pv[1]), { ttl: 15000 }) : null;
    const q = pv ? { ...pq, data: pq.data?.state } : ctx.use(keyOf(token), { ttl: 15000 });
    const dq = pv ? { data: pq.data?.dice } : ctx.use(diceKeyOf(token), { ttl: 15000 });
    const aq = pv ? { data: null } : ctx.use(tvAudioKey(token), { ttl: 15000 });
    const mq = pv ? { data: null } : ctx.use(tvMusiqueKey(token), { ttl: 15000 });
    if (pv) { if (!q.error) previewConnect(pv[1]); } else if (token && !q.error) connect(token);
    if (token && !q.error && dq.data) setTimeout(() => syncDice(token, dq.data), 0);
    else if (q.error) dropLayer();
    if (!pv && token && !q.error && aq.data) setTimeout(() => tvAudioSync(token, aq.data), 0);
    else if (q.error) setTimeout(tvAudioDrop, 0); // lien révoqué : silence (une coupure passagère garde le son activé)
    if (!pv && token && !q.error && mq.data) setTimeout(() => tvMusiqueSync(token, mq.data), 0);
    else if (q.error) setTimeout(tvMusiqueDrop, 0);
    if (!pv) setTimeout(() => holdWake(true), 0);
    // écran cinématique (3.0) : le calque reçoit l'état après le rendu
    if (token && !q.error && q.data) { const st = q.data, dd = dq.data; setTimeout(() => cinemaSync(token, st, { dice: dd, lang: st.campaign?.lang || ctx.lang, preview: !!pv }), 0); } else if (q.error) setTimeout(cinemaDrop, 0);
    // 3.1 (lot 6, VP12) : heure de jeu (teinte) et météo du jour (pluie, neige, brume derrière les panneaux), reçues du serveur
    if (!q.error && q.data) { const m = q.data.monde || null; setTimeout(() => { appliquerLumiere(m, 'tv'); poserFond(m?.effet?.genre ? { meteo: m.effet } : null); }, 0); }
    const night = ambient();
    const tools = pv ? '' : `<div class="tv-tools">${tvSoundButton(ctx, aq.data)}<button type="button" class="btn ghost tv-btn" data-a="ambient-toggle" aria-pressed="${night}">${icon('night')}<span>${th('soir.tv.night')}</span></button>
      <button type="button" class="btn ghost tv-btn" data-a="tv-full">${icon('layout')}<span>${th('soir.tv.full')}</span></button></div>`;
    if (q.loading && !q.data) return `<div class="tv" data-key="tv-load"><div class="tv-top"><b>${th('soir.tv.title')}</b></div><p class="tv-big tv-muted">${th('soir.tv.loading')}</p></div>`;
    if (q.error || !q.data) return `<div class="tv" data-key="tv-bad"><div class="tv-top"><b>${th('soir.tv.title')}</b></div><div class="tv-panel"><h1 class="tv-big">${th('soir.tv.invalid')}</h1><p class="tv-muted">${th('soir.tv.invalidHint')}</p></div></div>`;
    const s = q.data;
    const c = s.combat;
    const head = `<header class="tv-top" data-key="tv-top"><div><h1>${esc(s.campaign?.name || '')}</h1><p>${s.session ? esc(s.session.title) : th('soir.tv.noSession')}${s.label ? ` · ${esc(s.label)}` : ''}</p></div>${tools}</header>`;
    // QR code d'invitation envoyé par le MJ (2.8, A11) : il prend tout l'écran tant qu'il est montré
    if (s.invite?.url) { setTimeout(ensureTicker, 0); return `<div class="tv tv-hasinvite" data-key="tv">${head}<div class="tv-grid tv-solo">${inviteHtml(ctx, s.invite, keyOf(token))}</div><p class="tv-foot">${th('soir.tv.readOnly')}</p></div>`; }
    // télécommande du conteur (après la 4.3.1) : son QR code prend aussi tout l'écran tant qu'il est montré
    if (s.conteur?.url) { setTimeout(ensureTicker, 0); return `<div class="tv tv-hasinvite" data-key="tv">${head}<div class="tv-grid tv-solo">${conteurHtml(ctx, s.conteur, keyOf(token))}</div><p class="tv-foot">${th('soir.tv.readOnly')}</p></div>`; }
    // bilan de la soirée envoyé par le MJ : la page « Bilan de la soirée » prend tout l'écran (jusqu'à ce qu'il la retire
    // ou qu'une nouvelle soirée commence) ; le serveur l'a déjà réduit à ce que voit le groupe, sans les lignes retirées
    if (s.recap) return `<div class="tv tv-recap" data-key="tv">${head}<div class="tv-grid tv-solo rc-tvgrid">${tvRecapHtml(ctx, s.recap)}</div><p class="tv-foot">${th('soir.tv.readOnly')}</p></div>`;
    // 4.0 (immersion-scenes) : scène illustrée plein écran (le serveur a déjà choisi ce qui passe devant) ; un sondage ou
    // la pause du MJ la recouvrent
    if (s.scene && !s.poll && !s.session?.paused) return sceneTvHtml(ctx, s, { tools });
    const turn = c ? `<section class="tv-panel tv-turn" aria-live="polite"><span class="tv-round">${th('soiree.combat.round', { n: c.round })}</span><p class="tv-big">${c.turn ? th('soir.tv.turnOf', { name: esc(c.turn.name) }) : th(c.started ? 'soiree.combat.waiting' : 'soir.tv.rollInit')}</p>${c.name ? `<p class="tv-muted">${esc(c.name)}</p>` : ''}</section>` : '';
    // guillemets de la langue de l'écran : « … » en français, “…” en anglais (QA MJ-18)
    const quote = s.quote ? `<section class="tv-panel tv-quote" aria-labelledby="tv-q-h"><h2 id="tv-q-h" class="sr">${th('soir.tv.quote')}</h2><blockquote><p>${th('q2.tv.quote', { text: s.quote.text })}</p>${s.quote.author ? `<footer>— ${esc(s.quote.author)}</footer>` : ''}</blockquote></section>` : '';
    // pause du MJ : un grand « Pause » en tête, comme le bandeau des téléphones (QA MJ-18)
    const paused = s.session?.paused ? `<section class="tv-panel tv-pause" role="status" aria-live="polite"><p class="tv-big">${icon('clock')}${th('q2.tv.pause')}</p><p class="tv-muted">${th('q2.tv.pauseHint', { t: ctx.fmtDate(s.session.paused.at, 'time') })}</p></section>` : '';
    // carte de combat mise à l'écran par le MJ : elle prend la place du document révélé (le plus utile en combat)
    // sondage éclair (2.8) : il prend la place du document ou de la carte le temps du vote et du résultat
    const poll = pollHtml(ctx, s.poll, keyOf(token));
    const board = poll ? '' : boardHtml(ctx, s.board, c, s);
    // 4.0 (immersion-scenes) : hors combat, un document, un lieu ou un PNJ montré arrive en grand, posé sur la table
    const rev = poll ? '' : board || (c ? '' : docGrandHtml(ctx, s.revealed, s)) || revealedHtml(ctx, s.revealed, s);
    const read = board ? readHtml(ctx, s.board) : '';
    // 4.3 (table-joueurs-complete) : campagne entre joueurs, dernier jet annoncé par un organisateur (nombres seulement)
    const jets = jetsTvHtml(ctx, s.jets);
    // 3.0 (VP7) : écran d'attente pendant la soirée (rien d'autre à montrer) : carte de région en parallaxe et citation
    const wait = !c && !rev && !poll && !paused && !jets && s.session ? waitHtml(ctx, s) : '';
    const idle = !c && !rev && !poll && !wait && !jets ? `<section class="tv-panel tv-idle"><p class="tv-big">${icon('campfire')}${s.session ? th('soir.tv.idle') : th('soir.tv.noSession')}</p></section>` : '';
    // l'ordre prend toute la largeur quand rien d'autre n'est montré (sur deux colonnes s'il est long)
    const solo = (c && !rev && !quote && !poll && !jets) || !!wait;
    const grid = `<div class="tv-grid${solo ? ' tv-solo' : ''}">${tvSoundAsk(ctx, aq.data)}${turn}${jets}${c ? orderHtml(ctx, c) : ''}${poll}${rev}${read}${paused ? '' : idle}${wait}${wait ? '' : quote}</div>`;
    // historique des derniers jets publics sur le côté (si le MJ montre les dés sur l'écran)
    const dice = dq.data?.settings?.show ? tvHistoryHtml(dq.data.items || []) : '';
    return `<div class="tv${c ? ' tv-fight cin-tv-fight' : ''}${c?.started ? ' cin-tv-started' : ''}${wait ? ' cin-tv-waiting' : ''}${pv ? ' cin-tv-preview' : ''}${poll ? ' tv-haspoll' : ''}${board ? ' tv-hasboard' : ''}${read ? ' tv-hasread' : ''}${board && quote ? ' tv-hasquote' : ''}${paused ? ' tv-paused' : ''}${dice ? ' tv-hasdice' : ''}" data-key="tv">${head}${paused}${dice ? `<div class="tv-split" data-key="tv-split">${grid}${dice}</div>` : grid}
      <p class="tv-foot">${th('soir.tv.readOnly')}</p></div>`;
  },
  onLeave() { disconnect(); previewDisconnect(); dropLayer(); tvAudioDrop(); tvMusiqueDrop(); cinemaDrop(); holdWake(false); appliquerLumiere(null); poserFond(null); },
  actions: {
    ...tvAudioActions,
    'tv-full': () => {
      const el = document.documentElement;
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      else el.requestFullscreen?.().catch(() => {});
    },
  },
};

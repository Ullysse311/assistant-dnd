/* Écran de table cinématique (3.0, lot 4, chantier ecran-cinema : VP7, VP25, VP34, VP35, VP37 ; MJ1 côté écran).
   Calque posé sur <body>, hors du rendu de views/tv.js (un nouveau rendu ne coupe ni un moment ni une réplique) :
   - grands moments, joués un à un d'un état de l'écran au suivant (shared/cinema.js tvReduce + momentsBetween) : intro
     du combat (cartes d'initiative rangées une à une), bannière du tour, révélation façon parchemin, ouverture de la soirée
     (« Précédemment… » qui défile, puis le lieu de départ qui s'approche), générique de fin (distinctions de la soirée) ;
     un grand moment par minute au plus (gateMoment ; au-delà : un éclair d'une seconde), passable d'un toucher, d'Échap
     ou du bouton « Passer » ; version fixe quand les animations sont réduites (motionLevel, prefers-reduced-motion) ;
     une phrase pour les lecteurs d'écran à chaque moment (région live du calque) ;
   - réglages de la régie du MJ : écran noir, minuteur affiché, PNJ qui parle (portrait publié, bandeau du nom, réplique
     tapée ; le portrait s'anime au niveau de la voix du MJ, reçu en événement éphémère `voix`, jamais un son) ;
   - ponctuations synthétisées (Web Audio, aucun fichier) d'un 20 naturel ou d'un niveau gagné, si le MJ a laissé
     « l'ambiance qui réagit » et que le son de l'écran est libéré ;
   - chiffres flottants (afficherFlottant) et ralenti d'un jet (rejouer) : modules du chantier des-3d-moments, appelés
     seulement s'ils existent (import facultatif, scripts/paquets.mjs optionnels).
   Rien de ce que l'écran ne reçoit déjà n'est montré ici : le serveur a déjà retiré le caché (services/display.js). */
import { tvReduce, momentsBetween, gateMoment, timerLeft, fmtTimer, prologueMs, chooseShot, frameAround, camTransform } from '../../../shared/cinema.js';
import { distinctionText } from '../../../shared/recap.js';
import { DOC_TYPES } from '../../../shared/immersion.js';
import { motionLevel } from '../core/theme.js';
import { esc } from '../core/util.js';
import { t, th } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { tvAudioOut } from './_ambiance-tv.js';

const ROOT_ID = 'cin-tv';
const BIG_KEY = 'gdg.cin.big';
const S = {
  root: null, key: '', prev: null, queue: [], cur: null, npcN: null, voiceAt: 0, tick: null,
  diceSeen: null, black: false, lang: 'fr', data: null, lastOpening: 0,
};
const nowMs = () => Date.now();
// intégration du lot 4 : compteur commun avec les dés 3D de l'écran de table (views/_des-fx.js, clé gdg.moment.at)
const MOMENT_KEY = 'gdg.moment.at';
const lastBig = () => { try { const v = Math.max(Number(localStorage.getItem(MOMENT_KEY)) || 0, Number(sessionStorage.getItem(BIG_KEY)) || 0); return v > 0 ? v : null; } catch (e) { return null; } };
const markBig = () => { try { localStorage.setItem(MOMENT_KEY, String(nowMs())); sessionStorage.setItem(BIG_KEY, String(nowMs())); } catch (e) { /* stockage refusé */ } };
// grands moments de l'écran de table seulement (pas les critiques des dés) : le générique demandé par le MJ ne se réduit
// qu'après un autre grand moment de l'écran de table (rejoué dans la minute), jamais parce qu'un 20 vient de rouler
const lastCin = () => { try { const v = Number(sessionStorage.getItem(BIG_KEY)) || 0; return v > 0 ? v : null; } catch (e) { return null; } };

function ensureRoot(key) {
  if (S.root?.isConnected && S.key === key) return S.root;
  cinemaDrop();
  const root = document.createElement('div');
  root.id = ROOT_ID;
  root.className = 'cin-tv-layer';
  root.innerHTML = `<p class="sr" aria-live="polite" data-cin-live></p><div class="cin-tv-stage" data-cin-stage></div><div class="cin-tv-npcbox" data-cin-npc></div><div class="cin-tv-timerbox" data-cin-timer></div><div class="cin-tv-black" data-cin-black hidden><span class="sr">${th('cin.tv.black')}</span></div>`;
  document.body.appendChild(root);
  root.addEventListener('click', (e) => { if (S.cur && e.target instanceof Element && e.target.closest('.cin-tv-m')) skip(); });
  document.addEventListener('keydown', onKey);
  S.root = root; S.key = key;
  return root;
}
function onKey(e) {
  if (!S.cur) return;
  const inLayer = S.root?.contains(document.activeElement);
  if (e.key === 'Escape' || (inLayer && (e.key === 'Enter' || e.key === ' '))) { e.preventDefault(); skip(); }
}
const part = (name) => S.root?.querySelector(`[data-cin-${name}]`);
function say(text) {
  const live = part('live');
  if (!live || !text) return;
  live.textContent = '';
  setTimeout(() => { live.textContent = text; }, 30);
}

/** Le calque s'en va (écran quitté, lien révoqué). */
export function cinemaDrop() {
  if (S.cur) { clearTimeout(S.cur.timer); clearTimeout(S.cur.placeTimer); }
  if (S.tick) clearInterval(S.tick);
  document.removeEventListener('keydown', onKey);
  S.root?.remove();
  document.documentElement.classList.remove('cin-tv-scene-on', 'cin-tv-noir');
  Object.assign(S, { root: null, key: '', prev: null, queue: [], cur: null, npcN: null, tick: null, diceSeen: null, black: false, data: null });
}

/**
 * Donne au calque l'état reçu par l'écran (après chaque rendu de views/tv.js). key : jeton de l'écran (ou aperçu) ;
 * dice : jets montrés (GET …/dice) ; lang : langue de l'écran.
 * @param {string} key @param {any} s @param {{ dice?: any, lang?: string, preview?: boolean }} [o]
 */
export function cinemaSync(key, s, { dice = null, lang = 'fr', preview = false } = {}) {
  if (!s) return;
  ensureRoot(key);
  S.lang = lang; S.data = { s, dice, preview };
  const next = tvReduce(s);
  const prev = S.prev;
  S.prev = next;
  blackSync(!!s.regie?.black);
  timerSync(s.regie?.timer || null);
  npcSync(s.regie?.npc || null);
  diceSync(dice, !prev);
  if (!prev) return; // écran rouvert : rien ne rejoue
  // 4.0 (immersion-scenes) : hors combat, un document, un lieu ou un PNJ montré fait sa propre entrée
  // (views/_document-grand.js) : pas de parchemin par-dessus ; une carte révélée, ou une fiche en combat, garde le sien
  const enGrand = !s.combat && DOC_TYPES.includes(s.revealed?.type);
  for (const m of momentsBetween(prev, next)) if (m.kind !== 'npc' && !(m.kind === 'reveal' && enGrand)) enqueue(m, s);
  // lieu de départ connu après coup (première scène commencée pendant l'ouverture) : il suit le prologue
  if (next.place && next.place !== prev.place && next.opening === prev.opening) {
    const op = S.cur?.m.kind === 'opening' ? S.cur : null;
    if (!op?.m.d?.place) enqueue({ kind: 'place', key: `place:${next.place}` }, s);
  }
}

// ------------------------------------------------------------ moments
/** Ce qu'il faut garder de l'état pour jouer un moment plus tard (la file peut attendre la fin du précédent). */
function snapshot(m, s) {
  const c = s.combat;
  switch (m.kind) {
    case 'intro': return { name: c?.name || '', order: (c?.order || []).slice(0, 12).map((x) => ({ name: x.name, init: x.init, kind: x.kind })) };
    case 'turn': return { name: c?.turn?.name || '', round: c?.round || 1 };
    case 'reveal': return s.revealed ? { type: s.revealed.type, title: s.revealed.title, image: s.revealed.image || null } : null;
    case 'opening': return s.regie?.opening ? { ...s.regie.opening, campaign: s.campaign?.name || '' } : null;
    case 'place': return s.regie?.opening?.place || null;
    case 'credits': return { recap: s.recap || null, session: s.session?.title || s.recap?.session?.title || '', campaign: s.campaign?.name || '', quote: s.quote || null };
    default: return null;
  }
}
function enqueue(m, s) {
  const d = snapshot(m, s);
  if (!d && m.kind !== 'turn') return;
  // un seul tour en attente (le dernier) ; une intro rend les tours d'avant inutiles
  if (m.kind === 'turn' || m.kind === 'intro') S.queue = S.queue.filter((x) => x.kind !== 'turn');
  S.queue.push({ ...m, d, at: nowMs() });
  if (S.queue.length > 5) S.queue = S.queue.slice(-5);
  pump();
}
const BIG = new Set(['intro', 'reveal', 'opening', 'place', 'credits']);
/** Mode d'un moment : big (animé), fixed (version fixe), flash (un éclair : déjà un grand moment cette minute), small. */
function modeOf(m) {
  const lvl = motionLevel();
  if (!BIG.has(m.kind)) return lvl === 'normal' ? 'small' : 'fixed';
  // l'ouverture de la soirée et son lieu forment un seul grand moment (VP25) : jamais réduits à un éclair
  const g = m.kind === 'opening' || (m.kind === 'place' && S.queue.length === 0 && S.lastOpening && nowMs() - S.lastOpening < 120000) ? 'big' : gateMoment(m.kind === 'credits' ? lastCin() : lastBig(), nowMs());
  if (g === 'flash') return 'flash';
  return lvl === 'normal' ? 'big' : 'fixed';
}
function pump() {
  if (S.cur || S.black || !S.queue.length || !S.root) return;
  // un moment resté en file plus de 30 s (écran noir, longue ouverture) n'a plus de sens
  S.queue = S.queue.filter((x) => nowMs() - x.at < 30000 || x.kind === 'credits');
  const m = S.queue.shift();
  if (!m) return;
  const mode = modeOf(m);
  if (mode === 'big' || mode === 'fixed') { if (BIG.has(m.kind)) markBig(); }
  if (m.kind === 'opening') S.lastOpening = nowMs();
  const { html, ms, sr, placeAt = 0 } = build(m, mode);
  say(sr);
  const stage = part('stage');
  const el = document.createElement('div');
  el.className = `cin-tv-m cin-tv-${m.kind} cin-tv-${mode}`;
  el.dataset.cinMoment = m.kind;
  el.dataset.cinMode = mode;
  el.innerHTML = html;
  stage.appendChild(el);
  // ouverture : le lieu de départ prend la place du prologue une fois celui-ci lu (minuterie, pas un délai CSS :
  // la version fixe n'anime rien et ne doit pas pour autant cacher le prologue)
  S.cur = { m, el, mode, timer: setTimeout(skip, ms), placeTimer: placeAt ? setTimeout(() => el.classList.add('cin-tv-placeon'), placeAt) : 0 };
  // un grand moment prend toute la scène : les cartes de dés en cours attendent dessous (cinema-tv.css), puis reviennent
  document.documentElement.classList.toggle('cin-tv-scene-on', BIG.has(m.kind) && mode !== 'flash');
  if (m.kind === 'credits' && mode === 'big') setTimeout(() => replayBest(), Math.max(0, ms - 2500));
}
/** Fin du moment en cours (temps écoulé, toucher, Échap, « Passer ») ; le suivant part. */
function skip() {
  const c = S.cur;
  if (!c) return;
  clearTimeout(c.timer);
  clearTimeout(c.placeTimer);
  S.cur = null;
  document.documentElement.classList.remove('cin-tv-scene-on');
  c.el.classList.add('cin-tv-out');
  setTimeout(() => c.el.remove(), motionLevel() === 'normal' ? 420 : 80);
  setTimeout(pump, 60);
}
const skipBtn = () => `<button type="button" class="btn ghost cin-tv-skip" data-cin-skip>${th('cin.tv.skip')}</button>`;
const typeLabel = (type) => ({ map: 'soir.tv.map', place: 'scn.tv.place', npc: 'scn.tv.npc' }[type] || 'soir.tv.doc');

function build(m, mode) {
  const d = m.d || {};
  const flash = mode === 'flash';
  switch (m.kind) {
    case 'intro': {
      const list = d.order || [];
      const cards = flash ? '' : `<ol class="cin-tv-cards">${list.map((x, i) => `<li style="--i:${i}" class="cin-tv-card cin-tv-k-${esc(x.kind)}"><span class="num">${esc(x.init ?? '—')}</span><b>${esc(x.name)}</b></li>`).join('')}</ol>`;
      const ms = flash ? 1000 : mode === 'fixed' ? 2600 : Math.min(6000, 2800 + 180 * list.length);
      return { ms, sr: t('cin.tv.fightSr', { list: list.map((x) => x.name).join(', ') || '—' }), html: `<div class="cin-tv-frame" aria-hidden="true"></div><div class="cin-tv-in"><p class="cin-tv-kicker">${icon('sword')}${th('cin.tv.fight')}</p>${d.name ? `<h2 class="cin-tv-title">${esc(d.name)}</h2>` : ''}${cards}</div>${flash ? '' : skipBtn()}` };
    }
    case 'turn':
      return { ms: mode === 'small' ? 2200 : 1800, sr: t('cin.tv.turnSr', { name: d.name || '—', n: d.round }), html: `<div class="cin-tv-banner"><span class="cin-tv-round">${th('soiree.combat.round', { n: d.round })}</span><b>${th('cin.tv.turn', { name: d.name || '—' })}</b></div>` };
    case 'reveal': {
      const img = !flash && d.image ? `<img class="cin-tv-pimg" src="${esc(d.image)}" alt="">` : '';
      return { ms: flash ? 1000 : mode === 'fixed' ? 3000 : 4200, sr: t('cin.tv.revealSr', { title: d.title }), html: `<div class="cin-tv-parch"><div class="cin-tv-rod" aria-hidden="true"></div><div class="cin-tv-sheet"><p class="cin-tv-kicker">${th(typeLabel(d.type))}</p><h2 class="cin-tv-title">${esc(d.title)}</h2>${img}</div><div class="cin-tv-rod" aria-hidden="true"></div></div>${flash ? '' : skipBtn()}` };
    }
    case 'opening': {
      const text = d.prev?.text || '';
      const reduced = mode !== 'big';
      const crawlMs = text ? prologueMs(text, reduced) : 3500;
      const placeMs = d.place ? (reduced ? 3000 : 4500) : 0;
      const paras = text.split(/\n{2,}/).map((p) => `<p>${esc(p)}</p>`).join('');
      const crawl = text ? `<h2 class="cin-tv-title">${th('cin.tv.prev')}</h2><div class="cin-tv-crawl"><div class="cin-tv-crawlin" style="--d:${crawlMs}ms">${paras}</div></div>` : `<h2 class="cin-tv-title">${esc(d.title || '')}</h2>`;
      const place = d.place ? placeHtml(d.place, mode) : '';
      return { ms: crawlMs + placeMs, placeAt: d.place ? crawlMs : 0, sr: text ? t('cin.tv.openingSr', { title: d.title || '', text }) : t('cin.tv.tonightSr', { title: d.title || '' }), html: `<div class="cin-tv-in cin-tv-prol"><p class="cin-tv-kicker">${th('cin.tv.tonight')} · ${esc(d.title || '')}</p>${crawl}</div>${place}${skipBtn()}` };
    }
    case 'place':
      return { ms: flash ? 1200 : mode === 'fixed' ? 3000 : 4500, sr: t('cin.tv.placeSr', { title: d.title || '' }), html: `${placeHtml(d, mode)}${flash ? '' : skipBtn()}` };
    case 'credits': {
      const r = d.recap || null;
      const dists = (r?.distinctions || []).slice(0, 6).map((x) => distinctionText(x, S.lang, t));
      const rows = flash ? '' : `${dists.length ? `<h3>${th('cin.tv.distinctions')}</h3><ul>${dists.map((x) => `<li><b>${esc(x.title)}</b><span>${esc(x.text)}</span></li>`).join('')}</ul>` : ''}${!dists.length && d.quote?.text ? `<blockquote><p>${th('q2.tv.quote', { text: d.quote.text })}</p></blockquote>` : ''}<p class="cin-tv-fin">${th('cin.tv.end')}</p>`;
      const ms = flash ? 1200 : mode === 'fixed' ? 4000 : 6000;
      return { ms, sr: t('cin.tv.creditsSr', { title: d.session || d.campaign || '' }), html: `<div class="cin-tv-roll"><div class="cin-tv-rollin" style="--d:${ms}ms"><p class="cin-tv-kicker">${th('cin.tv.credits')}</p><h2 class="cin-tv-title">${esc(d.session || d.campaign || '')}</h2>${d.session && d.campaign ? `<p class="cin-tv-sub">${esc(d.campaign)}</p>` : ''}${rows}</div></div>${flash ? '' : skipBtn()}` };
    }
    // 3.1 (VP22, heros-prestige) : écho d'une montée de niveau (nom et niveau seulement si le joueur partage au moins
    // l'état de sa fiche ; sinon « un héros gagne un niveau ») ; l'accord du lot 4 (cinemaSting) n'est pas rejoué
    case 'level': {
      const txt = d.name && d.level ? t('hp.lv.tv', { name: d.name, n: d.level }) : t('hp.lv.tvAnon');
      return { ms: mode === 'fixed' ? 2600 : 3400, sr: txt, html: `<div class="cin-tv-banner hr-tv-lv"><span class="cin-tv-round">${icon('star')}${d.level ? th('hp.lv.level') + ' ' + esc(d.level) : ''}</span><b>${d.name ? esc(d.name) : th('hp.lv.tvAnon')}</b></div>` };
    }
    default: return { ms: 10, sr: '', html: '' };
  }
}
/**
 * 3.1 (VP22) : un niveau gagné (avis `tv`/`sting` de type `level`) : bannière dorée à l'écran, à la suite des autres
 * moments. hero : { name, level } quand le joueur partage l'état de sa fiche, sinon null (bannière anonyme).
 * @param {{ name?: string, level?: number } | null} hero
 */
export function cinemaNiveau(hero) {
  if (!S.root || S.data?.preview) return;
  const d = hero && typeof hero === 'object' && hero.name ? { name: String(hero.name).slice(0, 80), level: Number(hero.level) || null } : {};
  S.queue.push({ kind: 'level', key: `level:${nowMs()}`, d, at: nowMs() });
  if (S.queue.length > 5) S.queue = S.queue.slice(-5);
  pump();
}
function placeHtml(p, mode) {
  return `<div class="cin-tv-place">${p.image && mode !== 'flash' ? `<img class="cin-tv-placeimg" src="${esc(p.image)}" alt="">` : '<div class="cin-tv-placeimg cin-tv-noimg" aria-hidden="true"></div>'}<div class="cin-tv-placetxt"><p class="cin-tv-kicker">${icon('pin')}${th('cin.tv.place')}</p><h2 class="cin-tv-title">${esc(p.title || '')}</h2></div></div>`;
}

// ------------------------------------------------------------ écran noir, minuteur, PNJ qui parle
function blackSync(on) {
  const el = part('black');
  if (!el || on === S.black) return;
  S.black = on;
  el.hidden = !on;
  document.documentElement.classList.toggle('cin-tv-noir', on);
  say(on ? t('cin.tv.black') : '');
  if (!on) pump();
}
function timerSync(timer) {
  const box = part('timer');
  if (!box) return;
  const key = timer ? `${timer.at}|${timer.endsAt}` : '';
  if (box.dataset.k !== key) {
    box.dataset.k = key;
    box.innerHTML = timer ? `<div class="cin-tv-timer" role="timer"><span class="cin-tv-tlabel">${icon('hourglass')}${esc(timer.label || t('cin.tv.timer'))}</span><b class="num" data-cin-left></b></div>` : '';
    if (timer) say(t('cin.tv.timerSr', { t: fmtTimer(timerLeft(timer, nowMs())), label: timer.label || t('cin.tv.timer') }));
  }
  if (S.tick) { clearInterval(S.tick); S.tick = null; }
  if (!timer) return;
  const paint = () => {
    const left = timerLeft(timer, nowMs());
    const b = box.querySelector('[data-cin-left]');
    if (!b) return;
    b.textContent = left > 0 ? fmtTimer(left) : t('cin.tv.timeUp');
    box.firstElementChild?.classList.toggle('cin-tv-up', left <= 0);
    box.firstElementChild?.classList.toggle('cin-tv-soon', left > 0 && left <= 30);
    if (left <= 0 && S.tick) { clearInterval(S.tick); S.tick = null; }
  };
  paint();
  S.tick = setInterval(paint, 1000);
}
function npcSync(npc) {
  const box = part('npc');
  if (!box) return;
  if (!npc) {
    if (S.npcN == null) return;
    S.npcN = null;
    const el = box.firstElementChild;
    if (el) { el.classList.add('cin-tv-out'); setTimeout(() => { if (S.npcN == null) box.innerHTML = ''; }, 420); }
    return;
  }
  const n = String(npc.n ?? npc.at);
  // le MJ partage (ou non) le niveau de sa voix pendant la réplique : seul le portrait change
  if (n === S.npcN) { box.firstElementChild?.classList.toggle('cin-tv-voiced', !!npc.voice); return; }
  S.npcN = n;
  const initial = esc(String(npc.name || '?').trim().charAt(0).toUpperCase() || '?');
  box.innerHTML = `<div class="cin-tv-npc${npc.voice ? ' cin-tv-voiced' : ''}" data-cin-n="${esc(n)}"><div class="cin-tv-face">${npc.image ? `<img src="${esc(npc.image)}" alt="">` : `<span class="cin-tv-mono" aria-hidden="true">${initial}</span>`}<span class="cin-tv-mouth" aria-hidden="true"></span></div>
    <div class="cin-tv-talk"><p class="cin-tv-name">${esc(npc.name)}</p><p class="cin-tv-line" aria-hidden="true" data-cin-line></p></div></div>`;
  say(t('cin.tv.says', { name: npc.name, line: npc.line }));
  typeLine(box.querySelector('[data-cin-line]'), String(npc.line || ''), n);
}
/** Réplique tapée lettre à lettre (version fixe : d'un coup). */
function typeLine(el, text, n) {
  if (!el) return;
  if (motionLevel() !== 'normal' || !text) { el.textContent = text; el.classList.add('cin-tv-done'); return; }
  let i = 0;
  const step = () => {
    if (S.npcN !== n || !el.isConnected) return;
    i = Math.min(text.length, i + (text.length > 160 ? 2 : 1));
    el.textContent = text.slice(0, i);
    if (i < text.length) setTimeout(step, 34); else el.classList.add('cin-tv-done');
  };
  step();
}
/**
 * Niveau de la voix du MJ (événement éphémère `voix` { l, n }) : le portrait du PNJ qui parle s'anime. Rien n'est gardé.
 * @param {{ l?: number, n?: any }} v
 */
export function cinemaVoice(v) {
  const el = S.root?.querySelector('.cin-tv-npc');
  if (!el || String(v?.n) !== S.npcN) return;
  const l = Math.max(0, Math.min(1, Number(v?.l) || 0));
  el.style.setProperty('--cin-voix', String(Math.round(l * 100) / 100));
  S.voiceAt = nowMs();
  setTimeout(() => { if (nowMs() - S.voiceAt >= 380) el.style.setProperty('--cin-voix', '0'); }, 400);
}

// ------------------------------------------------------------ ponctuations sonores (VP35)
const STINGS = {
  // 20 naturel : arpège clair qui monte, une octave au-dessus pour finir
  crit: [[523.25, 0, 0.12], [659.25, 0.09, 0.12], [783.99, 0.18, 0.14], [1046.5, 0.28, 0.5]],
  // niveau gagné : petite fanfare (quarte, quinte, octave)
  level: [[392, 0, 0.16], [523.25, 0.14, 0.16], [659.25, 0.28, 0.16], [783.99, 0.42, 0.62], [523.25, 0.42, 0.62]],
};
/**
 * Ponctuation synthétisée sur la sortie de l'ambiance de l'écran (son libéré, ambiance pas en pause), si le MJ laisse
 * l'ambiance réagir. Rend vrai si elle est partie.
 * @param {'crit'|'level'} kind
 */
export function cinemaSting(kind) {
  if (!S.data?.s?.regie?.react || S.data.preview) return false;
  const o = tvAudioOut();
  const notes = STINGS[kind];
  if (!o || !notes) return false;
  try {
    const { ac, out } = o;
    const t0 = ac.currentTime + 0.02;
    for (const [f, at, dur] of notes) {
      const osc = ac.createOscillator(); const g = ac.createGain();
      osc.type = 'triangle'; osc.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + at);
      g.gain.exponentialRampToValueAtTime(0.22, t0 + at + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur);
      osc.connect(g).connect(out); osc.start(t0 + at); osc.stop(t0 + at + dur + 0.03);
    }
    if (S.root) S.root.dataset.sting = kind;
    return true;
  } catch (e) { return false; }
}

// ------------------------------------------------------------ jets : ponctuation et chiffres flottants
function diceSync(dice, first) {
  const items = Array.isArray(dice?.items) ? dice.items : [];
  if (!S.diceSeen || first) { S.diceSeen = new Set(items.map((x) => x.id)); return; }
  const fresh = items.filter((x) => x && x.id && !S.diceSeen.has(x.id));
  for (const x of fresh) S.diceSeen.add(x.id);
  if (S.diceSeen.size > 200) S.diceSeen = new Set(items.map((x) => x.id));
  const crit = fresh.find((x) => x.nat20);
  if (!crit) return;
  cinemaSting('crit');
  floating(crit);
}
/** Chiffre flottant au-dessus de la carte de combat (chantier des-3d-moments), s'il existe. */
async function floating(roll) {
  const target = document.querySelector('.tv-board .tv-map') || document.querySelector('.tv-turn') || null;
  if (!target) return;
  try {
    // module d'un autre chantier (des-3d-moments) : module vide s'il n'est pas encore là (scripts/paquets.mjs optionnels)
    const m = await import('../core/flottants.js?optionnel');
    if (typeof m.afficherFlottant === 'function') m.afficherFlottant({ cible: target, valeur: roll.total ?? 20, type: 'crit', critique: true });
  } catch (e) { /* absent */ }
}
/** Pendant le générique : le plus beau jet de la soirée (dernier 20 naturel montré) rejoué au ralenti, s'il existe. */
async function replayBest() {
  const items = Array.isArray(S.data?.dice?.items) ? S.data.dice.items : [];
  const best = items.find((x) => x.nat20);
  if (!best) return;
  try {
    // module d'un autre chantier (des-3d-moments) : module vide s'il n'est pas encore là (scripts/paquets.mjs optionnels)
    const m = await import('../core/des3d/index.js?optionnel');
    // le jet de l'écran ({ id, seed, faces } quand le serveur garde la graine) ; null rendu : pas de 3D, rien à rejouer
    if (typeof m.rejouer === 'function') m.rejouer(best, { chercher: () => best });
  } catch (e) { /* absent */ }
}

// ------------------------------------------------------------ caméra réalisée (VP34)
const tplSeen = new Map(); // gabarit (sort, zone) → moment où l'écran l'a vu apparaître
let tplPrimed = '';
/**
 * Mouvement de caméra de la carte de combat : plan choisi (vue d'ensemble, gros plan sur le combattant actif, cible du
 * dernier sort posé), en transformation de la carte (unités de la carte) dans le cadre de la vue d'ensemble.
 * Rend { style, shot, until } (until : moment où le plan « cible » se termine, pour redessiner).
 * @param {any} m modèle de carte @param {any} bv carte de l'écran @param {any} combat @param {{x:number,y:number,w:number,h:number}} view
 * @param {(m: any, toks: any[]) => any} tokensBox
 */
export function cameraOf(m, bv, combat, view, tokensBox) {
  const cam = S.data?.s?.regie?.camera || { mode: 'auto', shot: 'overview' };
  const toks = bv?.board?.tokens || [];
  const tpls = bv?.board?.templates || [];
  const t0 = nowMs();
  // gabarits déjà là à l'ouverture de l'écran : anciens (pas de plan « cible » pour eux)
  const k = `${bv?.id || ''}`;
  if (tplPrimed !== k) { tplPrimed = k; tplSeen.clear(); for (const x of tpls) tplSeen.set(x.id, 0); }
  let last = null;
  for (const x of tpls) { if (!tplSeen.has(x.id)) tplSeen.set(x.id, t0); const at = tplSeen.get(x.id); if (at && (!last || at > last.at)) last = { x, at }; }
  const cur = (combat?.order || []).find((c) => c.current);
  const tok = cur ? toks.find((x) => x.combatantId === cur.id) : null;
  const shot = chooseShot({ mode: cam.mode, shot: cam.shot, active: !!tok && !!combat?.started, targetAt: last?.at ?? null, nowMs: t0 });
  let box = null;
  const min = { minW: m.cell * 8, minH: m.cell * 4.5, mapW: m.width, mapH: m.height };
  if (shot === 'active' && tok) box = frameAround(tokensBox(m, [tok]), min);
  else if (shot === 'target' && last) {
    const ft = Number(bv.board?.ft) || 5;
    const r = Math.max(m.cell, ((Number(last.x.size) || 20) / ft) * m.cell);
    box = frameAround({ x0: last.x.x - r, y0: last.x.y - r, x1: last.x.x + r, y1: last.x.y + r }, min);
  }
  const tr = box ? camTransform(view, box) : { s: 1, tx: 0, ty: 0 };
  return { shot, style: `transform:translate(${tr.tx}px,${tr.ty}px) scale(${tr.s})`, until: shot === 'target' && last && cam.mode !== 'director' ? last.at + 10050 : null };
}

/* Écran de table cinématique et régie du MJ (3.0, lot 4, chantier ecran-cinema : VP7, VP25, VP28, VP34, VP35, VP37,
   MJ1, MJ11). Module pur, partagé par le serveur (services/regie.js, ambiance.js) et le client (views/tv.js,
   core/cinema/*, panneau « Régie » de l'écran du MJ) : aucun DOM, aucun accès à Node.

   - État de la régie (un par campagne, gardé par le serveur dans l'état durable, scope « regie ») :
     { v: 1, seq, at, black, timer, camera: { mode, shot }, npc, show, queue: [élément], auto: { ambiance, tension, voice },
       opening, credits, scene }
     · black : écran noir (l'écran de table n'affiche plus rien d'autre qu'un noir doux) ;
     · timer : minuteur affiché à l'écran de table { endsAt, label, at } ;
     · camera : plan de l'écran de table sur la carte de combat ; mode « auto » (l'écran choisit) ou « director » (le MJ) ;
     · npc : PNJ qui parle { id (fiche publiée) | null, name, line, at, n } ;
     · show : fiche montrée en grand par la régie (PNJ, lieu, document ou carte publiés) { id, at } ;
     · queue : ce qui sera montré ensuite (prochaine révélation, prochaine ambiance, prochain plan, prochaine réplique) ;
     · auto : ambiance qui suit la soirée (MJ11), ambiance qui réagit au combat (VP35), niveau de la voix partagé (VP37) ;
     · opening : ouverture de la soirée { sessionId, at, place } ; credits : générique de fin rejoué { at } ;
     · scene (4.0, immersion-scenes) : scène illustrée du plan de séance { plan, id, at, tv } : la scène en cours montrée
       à la table (tv : plein écran à l'écran de table ; faux : « revenir à la carte », elle reste la scène en cours que
       voient les joueurs).
   - Plans de caméra (VP34), « un grand moment par minute », tension du combat (VP35), décisions de l'ambiance qui suit
     la soirée (MJ11) : fonctions pures, testées dans test/shared/cinema.test.js. */

export const REGIE_V = 1;
/** Bornes (réglages de l'appli, pas des règles de jeu). */
export const REGIE = Object.freeze({
  queue: 20,          // éléments dans la file
  label: 80,          // libellé d'un élément, d'un minuteur
  name: 60,           // nom d'un PNJ qui parle (saisi par le MJ)
  line: 400,          // réplique
  timerMin: 180,      // minuteur le plus long, en minutes
  keepDays: 30,       // l'état de la régie s'oublie après 30 jours sans geste
  openingMin: 15,     // une ouverture de soirée se joue dans les 15 minutes
});
export const SHOTS = Object.freeze(['overview', 'active', 'target']);
export const CAMERA_MODES = Object.freeze(['auto', 'director']);
export const QUEUE_KINDS = Object.freeze(['reveal', 'ambiance', 'shot', 'npc']);
/** Types d'entrée qu'on montre en grand (fiche publiée au groupe seulement). */
export const SHOW_TYPES = Object.freeze(['npc', 'place', 'handout', 'map']);
/** Un grand moment au plus par minute et par écran (règles de mise en scène). */
export const MOMENT_GAP_MS = 60000;
/** Plan sur la cible : un gabarit posé depuis moins de 10 s. */
export const TARGET_RECENT_MS = 10000;
/** Niveau de voix envoyé à l'écran de table : 8 par seconde au plus. */
export const VOICE_HZ = 8;

const ID_RE = /^[A-Za-z0-9]{12}$/;
const QID_RE = /^[a-z0-9]{4,16}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;
/** @param {any} v @returns {boolean} */
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** @param {any} v @returns {boolean} */
const isIso = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) && !Number.isNaN(Date.parse(v));
/** @param {any} v @returns {boolean} */
export const isEntryId = (v) => typeof v === 'string' && ID_RE.test(v);
/** Ligne de texte propre (sans caractère de contrôle ni espaces en trop), bornée. @param {any} v @param {number} max */
export const cleanLine = (v, max) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(CONTROL_RE, '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** État vide de la régie. */
export function emptyRegie() {
  return { v: REGIE_V, seq: 0, at: null, black: false, timer: null, camera: { mode: 'auto', shot: 'overview' }, npc: null, show: null, queue: [], auto: { ambiance: true, tension: true, voice: false }, opening: null, credits: null, scene: null };
}

/** Identifiant court d'un élément de la file. @param {() => number} [rng] */
export function queueId(rng = Math.random) {
  let s = 'q';
  for (let i = 0; i < 9; i++) s += '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(rng() * 36) % 36];
  return s;
}

/**
 * Élément de la file propre, ou null : { id, kind, ref?, shot?, name?, line?, label }.
 * - reveal : ref = fiche à montrer (PNJ, lieu, document, carte) ;
 * - ambiance : ref = ambiance à lancer ;
 * - shot : plan de caméra (overview, active, target) ;
 * - npc : réplique d'un PNJ (ref = fiche du PNJ, ou name saisi par le MJ).
 * @param {any} it
 */
export function cleanQueueItem(it) {
  if (!isObj(it) || !QUEUE_KINDS.includes(it.kind)) return null;
  const out = /** @type {any} */ ({ id: typeof it.id === 'string' && QID_RE.test(it.id) ? it.id : '', kind: it.kind, label: cleanLine(it.label, REGIE.label) });
  if (it.kind === 'reveal' || it.kind === 'ambiance') {
    if (!isEntryId(it.ref)) return null;
    out.ref = it.ref;
  } else if (it.kind === 'shot') {
    if (!SHOTS.includes(it.shot)) return null;
    out.shot = it.shot;
  } else {
    out.ref = isEntryId(it.ref) ? it.ref : null;
    out.name = out.ref ? '' : cleanLine(it.name, REGIE.name);
    out.line = cleanLine(it.line, REGIE.line);
    if (!out.ref && !out.name) return null;
    if (!out.line) return null;
  }
  return out;
}

/** @param {any} t */
function cleanTimer(t) {
  if (!isObj(t) || !isIso(t.endsAt)) return null;
  return { endsAt: t.endsAt, label: cleanLine(t.label, REGIE.label), at: isIso(t.at) ? t.at : t.endsAt };
}
/** @param {any} n */
function cleanNpc(n) {
  if (!isObj(n)) return null;
  const id = isEntryId(n.id) ? n.id : null;
  const name = cleanLine(n.name, REGIE.name);
  const line = cleanLine(n.line, REGIE.line);
  if ((!id && !name) || !isIso(n.at)) return null;
  return { id, name: id ? '' : name, line, at: n.at, n: Math.max(0, Math.round(Number(n.n) || 0)) };
}

/** État de la régie normalisé (tolérant : une donnée abîmée donne l'état vide). @param {any} s */
export function cleanRegie(s) {
  const e = emptyRegie();
  if (!isObj(s)) return e;
  const queue = [];
  const seen = new Set();
  for (const raw of Array.isArray(s.queue) ? s.queue : []) {
    const it = cleanQueueItem(raw);
    if (!it || !it.id || seen.has(it.id)) continue;
    seen.add(it.id);
    queue.push(it);
    if (queue.length >= REGIE.queue) break;
  }
  const cam = isObj(s.camera) ? s.camera : {};
  const auto = isObj(s.auto) ? s.auto : {};
  return {
    v: REGIE_V,
    seq: Math.max(0, Math.round(Number(s.seq) || 0)),
    at: isIso(s.at) ? s.at : null,
    black: s.black === true,
    timer: cleanTimer(s.timer),
    // 3.1 (VP33, carte vivante) : plateau en relief à l'écran de table (absent = vue de dessus)
    camera: { mode: CAMERA_MODES.includes(cam.mode) ? cam.mode : 'auto', shot: SHOTS.includes(cam.shot) ? cam.shot : 'overview', ...(cam.relief === true ? { relief: true } : {}) },
    npc: cleanNpc(s.npc),
    show: isObj(s.show) && isEntryId(s.show.id) && isIso(s.show.at) ? { id: s.show.id, at: s.show.at } : null,
    queue,
    auto: { ambiance: auto.ambiance !== false, tension: auto.tension !== false, voice: auto.voice === true },
    opening: isObj(s.opening) && isEntryId(s.opening.sessionId) && isIso(s.opening.at)
      ? { sessionId: s.opening.sessionId, at: s.opening.at, place: isObj(s.opening.place) && isEntryId(s.opening.place.id) && isIso(s.opening.place.at) ? { id: s.opening.place.id, at: s.opening.place.at } : null } : null,
    credits: isObj(s.credits) && isIso(s.credits.at) ? { at: s.credits.at } : null,
    scene: cleanSceneShown(s.scene),
  };
}
const SCENE_ID_RE = /^[a-z0-9]{4,16}$/;
/** Scène illustrée montrée (4.0, immersion-scenes) : { plan, id, at, tv } ou null. @param {any} v */
export function cleanSceneShown(v) {
  if (!isObj(v) || !isEntryId(v.plan) || typeof v.id !== 'string' || !SCENE_ID_RE.test(v.id) || !isIso(v.at)) return null;
  return { plan: v.plan, id: v.id, at: v.at, tv: v.tv !== false };
}

// ------------------------------------------------------------ file de la régie
/**
 * Geste sur la file : add (item), remove (id), move (id, dir -1|1), clear, take (id facultatif : le premier sinon).
 * Rend { ok, state, item?, error? } ; l'état d'entrée n'est jamais modifié.
 * @param {any} state @param {string} op @param {any} [args] @param {() => number} [rng]
 */
export function queueOp(state, op, args = {}, rng = Math.random) {
  const s = cleanRegie(state);
  const q = [...s.queue];
  const a = isObj(args) ? args : {};
  const at = (id) => q.findIndex((x) => x.id === id);
  switch (op) {
    case 'add': {
      const it = cleanQueueItem(a.item);
      if (!it) return { ok: false, state: s, error: 'bad_item' };
      if (q.length >= REGIE.queue) return { ok: false, state: s, error: 'queue_full' };
      const taken = new Set(q.map((x) => x.id));
      if (!it.id || taken.has(it.id)) {
        let id = queueId(rng);
        for (let k = 0; taken.has(id) && k < 50; k++) id = queueId(rng);
        let n = q.length + 1;
        while (taken.has(id)) id = `q${String(n++).padStart(4, '0')}`;
        it.id = id;
      }
      q.push(it);
      return { ok: true, state: { ...s, queue: q }, item: it };
    }
    case 'remove': {
      const i = at(a.id);
      if (i < 0) return { ok: false, state: s, error: 'no_item' };
      const [it] = q.splice(i, 1);
      return { ok: true, state: { ...s, queue: q }, item: it };
    }
    case 'move': {
      const i = at(a.id);
      if (i < 0) return { ok: false, state: s, error: 'no_item' };
      const j = Math.max(0, Math.min(q.length - 1, i + (Number(a.dir) < 0 ? -1 : 1)));
      const [it] = q.splice(i, 1);
      q.splice(j, 0, it);
      return { ok: true, state: { ...s, queue: q }, item: it };
    }
    case 'clear': return { ok: true, state: { ...s, queue: [] } };
    case 'take': {
      const i = a.id ? at(a.id) : 0;
      if (i < 0 || !q.length) return { ok: false, state: s, error: 'no_item' };
      const [it] = q.splice(i, 1);
      return { ok: true, state: { ...s, queue: q }, item: it };
    }
    default: return { ok: false, state: s, error: 'bad_op' };
  }
}

/** Secondes restantes d'un minuteur (0 s'il est fini ou absent). @param {any} timer @param {number} nowMs */
export function timerLeft(timer, nowMs) {
  if (!timer?.endsAt) return 0;
  return Math.max(0, Math.ceil((Date.parse(timer.endsAt) - nowMs) / 1000));
}
/** Minuteur affiché « mm:ss » (ou « h:mm:ss »). @param {number} sec */
export function fmtTimer(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(r)}` : `${p(m)}:${p(r)}`;
}

// ------------------------------------------------------------ grands moments
/**
 * Un grand moment au plus par minute et par écran (et par personne) : 'big' si le dernier date d'au moins `gap`
 * millisecondes (ou s'il n'y en a pas eu), sinon 'flash' (simple éclat). reduce : réglage « réduire les grands moments
 * à un éclat » (toujours 'flash').
 * @param {number|null|undefined} lastMs @param {number} nowMs @param {{ gap?: number, reduce?: boolean }} [o]
 */
export function gateMoment(lastMs, nowMs, { gap = MOMENT_GAP_MS, reduce = false } = {}) {
  if (reduce) return 'flash';
  if (lastMs == null || !Number.isFinite(lastMs)) return 'big';
  return nowMs - lastMs >= gap ? 'big' : 'flash';
}

/**
 * Moments que l'écran de table doit jouer en passant d'un état à l'autre (états réduits de l'écran : combat, tour,
 * révélation, PNJ, ouverture, générique). Rend une liste ordonnée [{ kind, key, data }] : intro de combat (nouveau
 * combat lancé, ou initiative qui commence), tour (changement de combattant actif), révélation (nouvelle fiche montrée),
 * ouverture (nouvelle soirée), générique (bilan envoyé ou rejoué). Le premier état vu ne joue rien (écran rouvert).
 * @param {any} prev @param {any} next
 */
export function momentsBetween(prev, next) {
  const out = [];
  if (!prev || !next) return out;
  const pc = prev.combat, nc = next.combat;
  if (nc && (!pc || pc.id !== nc.id || (!pc.started && nc.started))) out.push({ kind: 'intro', key: `intro:${nc.id}:${nc.started ? 1 : 0}` });
  else if (nc && pc && nc.started && nc.turnId && nc.turnId !== pc.turnId) out.push({ kind: 'turn', key: `turn:${nc.id}:${nc.round}:${nc.turnId}` });
  if (next.reveal && next.reveal !== prev.reveal) out.push({ kind: 'reveal', key: `reveal:${next.reveal}` });
  if (next.opening && next.opening !== prev.opening) out.push({ kind: 'opening', key: `opening:${next.opening}` });
  if (next.credits && next.credits !== prev.credits) out.push({ kind: 'credits', key: `credits:${next.credits}` });
  if (next.npc && next.npc !== prev.npc) out.push({ kind: 'npc', key: `npc:${next.npc}` });
  return out;
}

/**
 * État réduit de l'écran de table (réponse de GET /api/display/:jeton) pour momentsBetween : combat (identifiant,
 * commencé, combattant actif, round), fiche révélée, ouverture et son lieu, générique (rejoué par le MJ, ou bilan envoyé à
 * l'écran), réplique du PNJ qui parle. null sans état.
 * @param {any} s
 */
export function tvReduce(s) {
  if (!s || typeof s !== 'object') return null;
  const c = s.combat || null;
  const cur = c && Array.isArray(c.order) ? c.order.find((x) => x && x.current) : null;
  const r = s.regie || {};
  const rv = s.revealed || null;
  return {
    combat: c ? { id: String(c.id || 'combat'), started: !!c.started, turnId: cur?.id || c.turn?.id || null, round: Number(c.round) || 1 } : null,
    reveal: rv ? `${rv.type}:${rv.id}:${rv.revealedAt || ''}` : null,
    opening: r.opening?.at || null,
    place: r.opening?.place?.at || null,
    credits: r.credits?.at || (s.recap?.session?.id ? `recap:${s.recap.session.id}` : null),
    npc: r.npc ? String(r.npc.n ?? r.npc.at ?? '') : null,
  };
}

// ------------------------------------------------------------ caméra réalisée (VP34)
/**
 * Plan choisi : en mode réalisateur, celui du MJ (s'il est possible) ; en automatique, la cible d'un sort posée depuis
 * moins de 10 s, sinon le gros plan sur le combattant actif (combat commencé, jeton sur la carte), sinon la vue
 * d'ensemble. Un plan impossible retombe sur le suivant (cible → actif → ensemble).
 * @param {{ mode?: string, shot?: string, active?: boolean, targetAt?: number|null, nowMs?: number }} o
 */
export function chooseShot({ mode = 'auto', shot = 'overview', active = false, targetAt = null, nowMs = Date.now() } = {}) {
  const hasTarget = targetAt != null && Number.isFinite(targetAt);
  if (mode === 'director') {
    if (shot === 'target' && hasTarget) return 'target';
    if ((shot === 'target' || shot === 'active') && active) return 'active';
    return 'overview';
  }
  if (hasTarget && nowMs - /** @type {number} */ (targetAt) <= TARGET_RECENT_MS) return 'target';
  return active ? 'active' : 'overview';
}

/**
 * Cadre d'un plan (unités de carte) : box d'origine élargie à au moins minW × minH (centrée), au rapport 16:9 de
 * l'écran, sans dépasser la carte.
 * @param {{ x0: number, y0: number, x1: number, y1: number }} b
 * @param {{ minW: number, minH: number, mapW: number, mapH: number, ratio?: number }} o
 */
export function frameAround(b, { minW, minH, mapW, mapH, ratio = 16 / 9 }) {
  let w = Math.max(b.x1 - b.x0, minW), h = Math.max(b.y1 - b.y0, minH);
  if (w / h < ratio) w = h * ratio; else h = w / ratio;
  w = Math.min(w, mapW); h = Math.min(h, mapH);
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  const x = Math.max(0, Math.min(mapW - w, cx - w / 2)), y = Math.max(0, Math.min(mapH - h, cy - h / 2));
  return { x, y, w, h };
}

/**
 * Mouvement de caméra : la transformation (en unités de la carte) qui fait remplir la vue `view` par le cadre `box`
 * (agrandissement 1 à 4, jamais au-delà), pour un `transform: translate(tx, ty) scale(s)` d'origine 0 0. La vue elle-même
 * (box = view) donne l'identité.
 * @param {{ x: number, y: number, w: number, h: number }} view @param {{ x: number, y: number, w: number, h: number }} box
 */
export function camTransform(view, box) {
  if (!view || !box || !(box.w > 0) || !(box.h > 0)) return { s: 1, tx: 0, ty: 0 };
  const s = Math.max(1, Math.min(4, Math.min(view.w / box.w, view.h / box.h)));
  const r = (v) => Math.round(v * 100) / 100;
  let tx = view.x + view.w / 2 - s * (box.x + box.w / 2);
  let ty = view.y + view.h / 2 - s * (box.y + box.h / 2);
  // rien hors de la vue d'ensemble : le cadre agrandi reste dans la vue
  tx = Math.min(view.x - s * view.x, Math.max(view.x + view.w - s * (view.x + view.w), tx));
  ty = Math.min(view.y - s * view.y, Math.max(view.y + view.h - s * (view.y + view.h), ty));
  return { s: r(s), tx: r(tx), ty: r(ty) };
}

// ------------------------------------------------------------ ambiance qui réagit (VP35)
/**
 * Tension brute d'un combat (0 calme, 1 serré, 2 critique), à partir des combattants vus par le serveur :
 * [{ side: 'party'|'foe', hp, max, down, boss }]. Le groupe : part des PV qui restent et combattants à terre ; le boss
 * (marqué, sinon l'adversaire aux PV maximum les plus hauts, s'il en a au moins le double des autres) : blessé à moitié
 * → serré, au quart → critique.
 * @param {{ side: string, hp?: number|null, max?: number|null, down?: boolean, boss?: boolean }[]} fighters
 */
export function tensionRaw(fighters) {
  const list = Array.isArray(fighters) ? fighters.filter(Boolean) : [];
  const party = list.filter((f) => f.side === 'party');
  const foes = list.filter((f) => f.side === 'foe');
  let hp = 0, max = 0, down = 0;
  for (const f of party) {
    if (f.down) down++;
    if (Number(f.max) > 0) { max += Number(f.max); hp += Math.max(0, Math.min(Number(f.max), Number(f.hp) || 0)); }
  }
  const ratio = max > 0 ? hp / max : 1;
  let boss = foes.find((f) => f.boss) || null;
  if (!boss && foes.length) {
    const sorted = [...foes].filter((f) => Number(f.max) > 0).sort((a, b) => Number(b.max) - Number(a.max));
    if (sorted.length === 1 || (sorted.length > 1 && Number(sorted[0].max) >= 2 * Number(sorted[1].max))) boss = sorted[0];
  }
  const bossRatio = boss && Number(boss.max) > 0 && !boss.down ? Math.max(0, Number(boss.hp) || 0) / Number(boss.max) : null;
  if (ratio < 0.3 || down >= 2 || (bossRatio != null && bossRatio <= 0.25)) return 2;
  if (ratio < 0.55 || down >= 1 || (bossRatio != null && bossRatio <= 0.5)) return 1;
  return 0;
}
/**
 * Tension suivie : elle monte tout de suite, et ne redescend que d'un cran à la fois, `holdMs` après le dernier
 * changement (les couches retombent après le moment serré, pas au premier soin). Rend { level, at }.
 * @param {{ level: number, at: number }|null} prev @param {number} raw @param {number} nowMs @param {{ holdMs?: number }} [o]
 */
export function nextTension(prev, raw, nowMs, { holdMs = 20000 } = {}) {
  const cur = prev && Number.isFinite(prev.level) ? prev.level : 0;
  const at = prev && Number.isFinite(prev.at) ? prev.at : 0;
  const r = Math.max(0, Math.min(2, Math.round(Number(raw) || 0)));
  if (r > cur) return { level: r, at: nowMs };
  if (r < cur && nowMs - at >= holdMs) return { level: cur - 1, at: nowMs };
  return { level: cur, at };
}

// ------------------------------------------------------------ ambiance qui suit la soirée (MJ11)
/** Déclencheurs d'une ambiance : ouverture de la soirée, début d'un combat. */
export const AMB_TRIGGERS = Object.freeze(['opening', 'combat']);
/**
 * Décision de l'ambiance automatique : { play, reason, resume? } (lancer une ambiance), { stop: true, reason } ou null
 * (rien à faire). event : 'scene' (une scène commence), 'combat-start', 'combat-end', 'opening'. Le MJ garde la main :
 * rien quand l'automatique est coupé, rien si l'ambiance voulue joue déjà ; après un combat, l'ambiance d'avant revient
 * seulement si c'est l'automatique qui avait lancé celle du combat.
 * @param {{ event: string, auto?: boolean, current?: string|null, scene?: string|null, combat?: string|null, opening?: string|null, resume?: string|null, autoPlayed?: string|null }} o
 */
export function autoDecision({ event, auto = true, current = null, scene = null, combat = null, opening = null, resume = null, autoPlayed = null }) {
  if (!auto) return null;
  if (event === 'scene') return scene && scene !== current ? { play: scene, reason: 'scene' } : null;
  if (event === 'opening') return opening && opening !== current ? { play: opening, reason: 'opening' } : null;
  if (event === 'combat-start') return combat && combat !== current ? { play: combat, reason: 'combat', resume: current } : null;
  if (event === 'combat-end') {
    if (!combat || current !== combat || autoPlayed !== combat) return null;
    return resume ? { play: resume, reason: 'after' } : { stop: true, reason: 'after' };
  }
  return null;
}
/** Fondus d'une ambiance lancée toute seule : au moins 2 s d'entrée et 3 s de sortie (jamais de coupure nette). @param {any[]} tracks */
export function autoFades(tracks) {
  return (Array.isArray(tracks) ? tracks : []).map((t) => (t && t.role !== 'fx' ? { ...t, fadeIn: Math.max(2, Number(t.fadeIn) || 0), fadeOut: Math.max(3, Number(t.fadeOut) || 0) } : t));
}

// ------------------------------------------------------------ PNJ qui parle (VP37)
/** Niveau de voix propre : 0 à 1, deux décimales (le seul chiffre qui peut quitter l'appareil du MJ). @param {any} v */
export function cleanLevel(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round(Math.max(0, Math.min(1, n)) * 100) / 100;
}
/**
 * Niveau perçu d'un bloc d'échantillons (RMS de valeurs de -1 à 1), ramené de 0 à 1 avec un seuil de bruit : la voix
 * normale atteint 0,5 à 0,9. Analyse faite sur l'appareil, rien n'est enregistré.
 * @param {ArrayLike<number>} samples @param {{ floor?: number, gain?: number }} [o]
 */
export function levelOf(samples, { floor = 0.02, gain = 6 } = {}) {
  const n = samples?.length || 0;
  if (!n) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) { const x = Number(samples[i]) || 0; sum += x * x; }
  const rms = Math.sqrt(sum / n);
  return cleanLevel(Math.max(0, rms - floor) * gain);
}

// ------------------------------------------------------------ ouverture de la soirée (VP25)
/** L'ouverture se joue-t-elle encore (dans les REGIE.openingMin minutes) ? @param {any} opening @param {number} nowMs */
export const openingFresh = (opening, nowMs) => !!opening?.at && nowMs - Date.parse(opening.at) < REGIE.openingMin * 60000 && nowMs >= Date.parse(opening.at) - 5000;
/**
 * Durée du défilement du prologue (ms) : environ 14 caractères par seconde, entre 8 et 40 s ; animations réduites :
 * texte fixe, 12 s pour le lire (ou « Continuer »).
 * @param {string} text @param {boolean} [reduced]
 */
export function prologueMs(text, reduced = false) {
  if (reduced) return 12000;
  const n = String(text || '').length;
  return Math.round(Math.max(8000, Math.min(40000, (n / 14) * 1000 + 4000)));
}
/** Texte du prologue : le résumé, sans Markdown lourd, coupé proprement (1 500 caractères au plus). @param {string} md */
export function prologueText(md, max = 1500) {
  const t = String(md || '').replace(/```[\s\S]*?```/g, ' ').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^\]|]+)(\|([^\]]+))?\]\]/g, (m, a, b, c) => c || a).replace(/entry:[A-Za-z0-9]{12}/g, '')
    .replace(/^#+\s*/gm, '').replace(/[*_`>~]/g, '').replace(CONTROL_RE, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const i = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.\n'));
  return (i > max * 0.6 ? cut.slice(0, i + 1) : cut.replace(/\s+\S*$/, '')) + ' …';
}

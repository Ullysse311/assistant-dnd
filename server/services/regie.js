// Régie de l'écran de table (3.0, lot 4, chantier ecran-cinema : MJ1, et ce qui réagit tout seul : VP25, VP35, MJ11).
//
// - État par campagne (shared/cinema.js, cleanRegie) : écran noir, minuteur, caméra (automatique ou réalisateur), PNJ
//   qui parle, fiche montrée en grand, file de ce qui sera montré ensuite, réglages de l'automatique, ouverture de la
//   soirée, générique rejoué. Gardé en mémoire et recopié dans l'état durable (server/lib/taches.js, scope « regie »,
//   30 jours après le dernier geste) : un redémarrage ne perd ni la file ni le minuteur. Aucune migration.
// - Droits : seul un MJ de la campagne lit et pilote la régie ; l'écran de table ne reçoit que ce qu'il peut montrer
//   (forDisplay : fiches publiées au groupe seulement, portrait publié seulement, jamais un identifiant de compte).
// - Avis temps réel `{ kind: 'tv', action: 'regie' }` aux MJ et aux écrans de table ; niveau de la voix du MJ (VP37) en
//   événement éphémère `voix` aux seuls écrans de table (ni numéro ni journal), et seulement si le MJ l'a permis.
// - Ce qui réagit tout seul écoute les publications du hub (hub.onPublish) sans toucher aux services du combat ni des
//   soirées : début et fin d'un combat (ambiance de combat, MJ11), PV du groupe et du boss (tension, VP35), soirée
//   lancée (ouverture, VP25 ; ambiance d'ouverture), niveau gagné (ponctuation sonore à l'écran de table).
// - 4.0 (immersion-scenes) : scène illustrée. La scène en cours d'un plan de séance, avec son image (fichier de la
//   campagne attaché à la scène, sinon portrait publié de son lieu), se montre plein écran à l'écran de table : d'un
//   geste du MJ (« Montrer la scène »), ou dès qu'elle commence si la campagne le veut (settings.immersion.autoScene).
//   Une fois montrée, elle devient la « Scène en cours » des téléphones (GET …/regie/scene : titre montré à la table et
//   image, jamais le titre ni les notes du MJ), jusqu'à la scène suivante ; « Revenir à la carte » la retire de l'écran
//   seulement. Avis `{ kind: 'tv', action: 'scene' }` aux membres (ils relisent avec leurs droits).
// - 4.3 (table-joueurs-complete) : dans une campagne tenue par les joueurs, un organisateur (geste `regie` de
//   shared/tenue.js) lit et pilote la régie comme un MJ, avec ses propres droits de lecture : fiches publiées montrées,
//   écran noir, minuteur, PNJ qui parle, file, ouverture, générique ; jamais la scène illustrée (plan de session, réservé
//   au MJ) ; les ambiances sont celles de la table (services/ambiance.js). La bascule vers les joueurs efface l'état de
//   la régie de l'ancien MJ (reinitialiser : file, réplique ou fiche préparées ne passent pas aux joueurs).
import { now, addSeconds } from '../lib/ids.js';
import { AppError, bad, forbidden, notFound } from '../lib/errors.js';
import { parseJson } from '../db/index.js';
import { lireEtat, ecrireEtat } from '../lib/taches.js';
import { canReadEntry, assertTientTable, audienceCommeMj } from '../lib/perms.js';
import { isArchived } from '../lib/archived.js';
import { moduleOn, assertModule } from '../lib/modules.js';
import * as entries from './entries.js';
import * as ambiance from './ambiance.js';
import {
  emptyRegie, cleanRegie, queueOp, cleanLine, cleanLevel, isEntryId, tensionRaw, nextTension, autoDecision, openingFresh, prologueText,
  REGIE, SHOTS, CAMERA_MODES, SHOW_TYPES, VOICE_HZ,
} from '../../shared/cinema.js';
import { cleanPlan } from '../../shared/scenes.js';
import { immersionDe } from '../../shared/immersion.js';
import { isVoiceAsset } from '../../shared/notesvocales.js';

const SCOPE = 'regie';
/** MJ de la campagne, ou organisateur d'une campagne tenue par les joueurs (geste `regie`). */
const mustGm = (ctx, actor) => assertTientTable(ctx, actor, 'regie');
const notPublished = () => new AppError(409, 'not_published', 'Publie d’abord cette fiche au groupe : l’écran de table ne montre que ce que la table peut lire.');
const QUEUE_MSG = { bad_item: 'Élément de la file invalide.', queue_full: `La file de la régie garde ${REGIE.queue} éléments au plus.`, no_item: 'Élément introuvable dans la file.', bad_op: 'Geste inconnu.' };

// ------------------------------------------------------------ état
const states = (ctx) => { if (!ctx.regieLive) ctx.regieLive = new Map(); return ctx.regieLive; };
/** État de la régie d'une campagne (vide s'il n'y en a pas). @param {any} ctx @param {string} cid */
export function stateOf(ctx, cid) {
  const m = states(ctx);
  if (m.has(cid)) return m.get(cid);
  let s = null;
  try { s = lireEtat(ctx, SCOPE, cid); } catch { s = null; /* table absente : ancienne base de test */ }
  const out = s ? cleanRegie(s) : emptyRegie();
  m.set(cid, out);
  return out;
}
function save(ctx, cid, s, { publish = true } = {}) {
  const t = now();
  const before = states(ctx).get(cid) || null;
  const next = cleanRegie({ ...s, seq: (s.seq || 0) + 1, at: t });
  states(ctx).set(cid, next);
  try { ecrireEtat(ctx, SCOPE, cid, next, { expiresAt: Date.parse(t) + REGIE.keepDays * 86400e3 }); } catch (e) { ctx.log?.warn?.('régie', e?.message); }
  if (publish) publishRegie(ctx, cid);
  // ouverture de la soirée lancée, rejouée ou complétée de son lieu : avis sans contenu aux membres (VP25), qui relisent
  // GET …/regie/ouverture avec leurs propres droits
  if (publish && next.opening && JSON.stringify(next.opening) !== JSON.stringify(before?.opening || null)) {
    ctx.hub?.publish(cid, { kind: 'tv', action: 'opening' }, (a) => !a.display);
  }
  return next;
}
const publishRegie = (ctx, cid) => { const aud = audienceCommeMj(ctx, cid, 'regie'); ctx.hub?.publish(cid, { kind: 'tv', action: 'regie' }, (a) => !!a.display || aud(a)); };
/** Oublie l'état d'une campagne en mémoire (tests, campagne supprimée). @param {any} ctx @param {string} cid */
export function forget(ctx, cid) { states(ctx).delete(cid); }
/**
 * 4.3 (table-joueurs-complete) : remet la régie à vide (bascule vers les joueurs : rien de ce que l'ancien MJ avait
 * préparé ou montré — file, réplique, fiche, scène — ne passe aux organisateurs) ; l'écran de table est prévenu.
 * @param {any} ctx @param {string} cid
 */
export function reinitialiser(ctx, cid) {
  const before = stateOf(ctx, cid);
  save(ctx, cid, { ...emptyRegie(), seq: before.seq || 0 });
  if (before.scene) publishScene(ctx, cid);
}

const rowOf = (ctx, id) => (isEntryId(id) ? ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(id) : null);
function liveSession(ctx, cid) {
  return ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'session' AND visibility = 'group' AND deleted_at IS NULL AND data_status = 'live' ORDER BY created_at DESC LIMIT 1").get(cid) || null;
}
/** Fiche montrable : de la campagne, lisible par le MJ, d'un type montrable ; publiée au groupe si `published`. */
function showable(ctx, actor, id, { published = true } = {}) {
  const r = rowOf(ctx, id);
  if (!r || r.deleted_at || r.campaign_id !== actor.campaignId || !SHOW_TYPES.includes(r.type) || !canReadEntry(ctx, actor, r)) throw notFound('Fiche introuvable : seuls un PNJ, un lieu, un document ou une carte se montrent sur l’écran de table.');
  if (published && r.visibility !== 'group') throw notPublished();
  return r;
}
function npcRow(ctx, actor, id) {
  const r = rowOf(ctx, id);
  if (!r || r.deleted_at || r.campaign_id !== actor.campaignId || r.type !== 'npc' || !canReadEntry(ctx, actor, r)) throw notFound('PNJ introuvable.');
  return r;
}
function ambianceRow(ctx, actor, id) {
  const r = rowOf(ctx, id);
  // 4.3 : un organisateur ne voit que les ambiances de la table (publiées au groupe), jamais celles d'un ancien MJ
  if (!r || r.deleted_at || r.campaign_id !== actor.campaignId || r.type !== 'ambiance' || (!actor.isGm && r.visibility !== 'group')) throw notFound('Ambiance introuvable.');
  return r;
}

// ------------------------------------------------------------ vue du MJ
/** Titre d'une fiche pour le MJ (et si elle est publiée). */
function refView(ctx, actor, id) {
  const r = rowOf(ctx, id);
  // 4.3 : ambiance de la table (publiée au groupe) pour un organisateur (type réservé au MJ par canReadEntry)
  const table = !!r && !actor.isGm && r.type === 'ambiance' && r.visibility === 'group' && !r.deleted_at && r.campaign_id === actor.campaignId;
  if (!table && (!r || r.deleted_at || r.campaign_id !== actor.campaignId || !canReadEntry(ctx, actor, r))) return { id, missing: true };
  return { id, type: r.type, title: r.title, published: r.visibility === 'group' };
}
/**
 * État de la régie vu par le MJ : réglages, file (avec titres), PNJ qui parle, fiche montrée, ambiance en cours et
 * tension, écrans de table connectés.
 * @param {any} ctx @param {any} actor
 */
export function view(ctx, actor) {
  mustGm(ctx, actor);
  const s = stateOf(ctx, actor.campaignId);
  const amb = ambiance.currentOf(ctx, actor.campaignId);
  const screens = (ctx.hub?.connections(actor.campaignId) || []).filter((c) => c.actor?.display).length;
  const ses = liveSession(ctx, actor.campaignId);
  return {
    seq: s.seq, at: s.at, black: s.black, timer: s.timer, camera: s.camera, auto: s.auto,
    npc: s.npc ? { ...s.npc, ref: s.npc.id ? refView(ctx, actor, s.npc.id) : null } : null,
    show: s.show ? { ...s.show, ref: refView(ctx, actor, s.show.id) } : null,
    queue: s.queue.map((it) => ({ ...it, ref: it.ref ? refView(ctx, actor, it.ref) : null })),
    opening: s.opening ? { ...s.opening, fresh: openingFresh(s.opening, Date.now()) } : null,
    credits: s.credits,
    ambiance: { current: amb.current ? refView(ctx, actor, amb.current) : null, auto: amb.auto ? { reason: amb.auto.reason, at: amb.auto.at } : null, tension: tensionNow(ctx, actor.campaignId) },
    session: ses ? { id: ses.id, title: ses.title } : null,
    screens,
    // 4.0 (immersion-scenes) ; 4.3 : rien pour un organisateur (plan de session, réservé au MJ)
    scene: actor.isGm ? sceneGmView(ctx, actor, ses) : null,
    now: now(),
  };
}

// ------------------------------------------------------------ gestes du MJ
/** @param {any} ctx @param {any} actor @param {any} s @param {any} item */
function execute(ctx, actor, s, item) {
  if (item.kind === 'reveal') { showable(ctx, actor, item.ref); return { ...s, show: { id: item.ref, at: now() }, black: false }; }
  if (item.kind === 'shot') return { ...s, camera: { mode: 'director', shot: item.shot } };
  if (item.kind === 'npc') return speak(ctx, actor, s, { entryId: item.ref, name: item.name, line: item.line });
  if (item.kind === 'ambiance') {
    ambianceRow(ctx, actor, item.ref);
    ambiance.command(ctx, actor, { action: 'play', ambianceId: item.ref });
    return s;
  }
  return s;
}
/** @param {any} ctx @param {any} actor @param {any} s @param {{ entryId?: any, name?: any, line?: any }} b */
function speak(ctx, actor, s, b) {
  const line = cleanLine(b.line, REGIE.line);
  let id = null, name = '';
  if (b.entryId) {
    const r = npcRow(ctx, actor, b.entryId);
    if (r.visibility !== 'group') throw notPublished();
    id = r.id;
  } else {
    name = cleanLine(b.name, REGIE.name);
    if (!name) throw bad('Champ « nom » obligatoire : qui parle ?', 'missing_field', { field: 'nom' });
  }
  if (!line) throw bad('Champ « réplique » obligatoire.', 'missing_field', { field: 'réplique' });
  return { ...s, npc: { id, name, line, at: now(), n: (s.npc?.n || 0) + 1 }, black: false };
}
/** Valide les références d'un élément ajouté à la file (fiche de la campagne, ambiance). */
function checkItem(ctx, actor, item) {
  if (!item || typeof item !== 'object') return;
  if (item.kind === 'reveal' && item.ref) showable(ctx, actor, item.ref, { published: false });
  if (item.kind === 'ambiance' && item.ref) ambianceRow(ctx, actor, item.ref);
  if (item.kind === 'npc' && item.ref) npcRow(ctx, actor, item.ref);
}

export const ACTIONS = ['black', 'timer', 'camera', 'npc', 'quiet', 'show', 'hide', 'queue', 'next', 'auto', 'opening', 'credits', 'scene'];
/**
 * Geste du MJ sur la régie : { action, … }.
 * - black { on } : écran noir ; timer { minutes, label } (minutes 0 : arrêter) ; camera { mode?, shot?, relief? } ;
 * - npc { entryId? (PNJ publié), name? (sinon), line } : le PNJ parle ; quiet : il se tait ;
 * - show { entryId } : fiche publiée montrée en grand ; hide : retirée ;
 * - queue { op: add|remove|move|clear, item?, id?, dir? } ; next { id? } : montrer l'élément (le premier sinon) ;
 * - auto { ambiance?, tension?, voice? } ; opening : rejouer l'ouverture de la soirée en cours ; credits : rejouer le générique ;
 * - scene { plan?, scene?, on? } (4.0, immersion-scenes) : montrer plein écran la scène illustrée en cours (celle du plan
 *   donné, sinon du dernier plan en cours) ; on: false : revenir à la carte (elle reste la scène en cours des joueurs).
 * @param {any} ctx @param {any} actor @param {any} [body]
 */
export function command(ctx, actor, body = {}) {
  mustGm(ctx, actor);
  const cid = actor.campaignId;
  if (isArchived(ctx, cid)) throw forbidden('Campagne archivée : lecture seule.');
  const b = body && typeof body === 'object' ? body : {};
  const action = ACTIONS.includes(b.action) ? b.action : null;
  if (!action) throw bad(`Action : ${ACTIONS.join(', ')}.`);
  // 4.3 : la scène illustrée vient d'un plan de session, réservé au MJ
  if (action === 'scene' && !actor.isGm) throw forbidden('Réservé au MJ.');
  let s = stateOf(ctx, cid);
  switch (action) {
    case 'black': s = { ...s, black: b.on !== false }; break;
    case 'timer': {
      const min = Number(b.minutes);
      if (!Number.isFinite(min) || min < 0 || min > REGIE.timerMin) throw bad(`Minuteur : de 0 à ${REGIE.timerMin} minutes.`);
      const t = now();
      s = { ...s, timer: min > 0 ? { endsAt: addSeconds(t, Math.round(min * 60)), label: cleanLine(b.label, REGIE.label), at: t } : null };
      break;
    }
    case 'camera': {
      const mode = b.mode === undefined ? s.camera.mode : b.mode;
      const shot = b.shot === undefined ? s.camera.shot : b.shot;
      if (!CAMERA_MODES.includes(mode) || !SHOTS.includes(shot)) throw bad('Caméra : mode auto ou director, plan overview, active ou target.');
      // 3.1 (VP33) : relief { relief: true|false } (seul : ne change ni le mode ni le plan)
      const relief = b.relief === undefined ? s.camera.relief === true : b.relief === true;
      // choisir un plan, c'est reprendre la main (mode réalisateur)
      s = { ...s, camera: { mode: b.shot !== undefined && b.mode === undefined ? 'director' : mode, shot, ...(relief ? { relief: true } : {}) } };
      break;
    }
    case 'npc': s = speak(ctx, actor, s, b); break;
    case 'quiet': s = { ...s, npc: null }; break;
    case 'show': showable(ctx, actor, b.entryId); s = { ...s, show: { id: b.entryId, at: now() }, black: false }; break;
    case 'hide': s = { ...s, show: null }; break;
    case 'queue': {
      if (b.op === 'add') checkItem(ctx, actor, b.item);
      const r = queueOp(s, String(b.op || ''), b);
      if (!r.ok) throw bad(QUEUE_MSG[r.error] || QUEUE_MSG.bad_op, `regie_${r.error}`);
      s = r.state;
      break;
    }
    case 'next': {
      const r = queueOp(s, 'take', { id: b.id });
      if (!r.ok) throw bad(QUEUE_MSG[r.error] || QUEUE_MSG.no_item, `regie_${r.error}`);
      s = execute(ctx, actor, r.state, r.item);
      break;
    }
    case 'auto': {
      const a = { ...s.auto };
      for (const k of ['ambiance', 'tension', 'voice']) if (typeof b[k] === 'boolean') a[k] = b[k];
      s = { ...s, auto: a };
      if (!a.tension) ambiance.setTension(ctx, cid, 0);
      break;
    }
    case 'opening': {
      const ses = liveSession(ctx, cid);
      if (!ses) throw new AppError(409, 'no_live_session', 'Aucune session en cours.');
      s = { ...s, opening: { sessionId: ses.id, at: now(), place: s.opening?.sessionId === ses.id ? s.opening.place : null } };
      break;
    }
    case 'credits': s = { ...s, credits: { at: now() } }; break;
    case 'scene': s = sceneCommand(ctx, actor, s, b); break;
    default: break;
  }
  const before = stateOf(ctx, cid).scene;
  save(ctx, cid, s);
  if (JSON.stringify(before) !== JSON.stringify(s.scene || null)) publishScene(ctx, cid);
  return view(ctx, actor);
}

// ------------------------------------------------------------ voix du MJ (VP37)
const voiceHits = new WeakMap();
/**
 * Niveau de la voix du MJ pendant qu'un PNJ parle ({ level } de 0 à 1, calculé sur son appareil) : relayé aux seuls écrans
 * de table, en événement éphémère (ni numéro, ni journal, ni base), si le MJ a permis le partage. Au plus VOICE_HZ × 1,5
 * par seconde (au-delà : ignoré).
 * @param {any} ctx @param {any} actor @param {{ level?: any }} [body]
 */
export function voice(ctx, actor, { level } = {}) {
  mustGm(ctx, actor);
  const s = stateOf(ctx, actor.campaignId);
  if (!s.auto.voice || !s.npc) return { ok: false, sent: 0 };
  let m = voiceHits.get(ctx);
  if (!m) { m = new Map(); voiceHits.set(ctx, m); }
  const t = Date.now();
  const w = m.get(actor.campaignId);
  const win = w && t - w.win < 1000 ? w.win : t;
  const hits = w && win === w.win ? w.hits + 1 : 1;
  m.set(actor.campaignId, { win, hits });
  if (hits > VOICE_HZ * 1.5) return { ok: false, sent: 0 };
  const l = cleanLevel(level);
  let sent = 0;
  for (const c of ctx.hub?.connections(actor.campaignId) || []) if (c.actor?.display && ctx.hub.send(c, 'voix', { l, n: s.npc.n })) sent++;
  return { ok: true, sent };
}

// ------------------------------------------------------------ ce que voit l'écran de table
const portraitOf = (ctx, cid, d, assetUrl) => (typeof d?.portrait === 'string' && d.portrait && ctx.db.prepare("SELECT 1 FROM assets WHERE id = ? AND campaign_id = ? AND visibility = 'group'").get(d.portrait, cid) ? assetUrl(d.portrait) : null);
/**
 * Fiche montrée en grand par la régie (format de display.revealedNow) : publiée au groupe et montrée pendant la soirée en
 * cours (s'il y en a une), sinon rien.
 * @param {any} ctx @param {any} actor acteur de l'écran @param {(id: string) => string} assetUrl @param {any} session
 */
export function shownForDisplay(ctx, actor, assetUrl, session) {
  const s = stateOf(ctx, actor.campaignId);
  if (!s.show || (session?.startedAt && s.show.at < session.startedAt)) return null;
  const r = rowOf(ctx, s.show.id);
  if (!r || r.deleted_at || r.campaign_id !== actor.campaignId || r.visibility !== 'group' || !SHOW_TYPES.includes(r.type)) return null;
  // même lecture qu'un non-MJ (projection des cartes : brouillard de découverte)
  let e;
  try { e = entries.get(ctx, actor, r.id, { withContext: false }); } catch { return null; }
  const d = e.data || {};
  const asset = r.type === 'npc' || r.type === 'place' ? d.portrait : d.assetId || d.image || null;
  const image = asset && ctx.db.prepare("SELECT 1 FROM assets WHERE id = ? AND campaign_id = ? AND visibility = 'group'").get(String(asset), actor.campaignId) ? assetUrl(String(asset)) : null;
  const out = /** @type {any} */ ({ id: e.id, type: e.type, title: e.title, body: String(e.body || '').slice(0, 4000), revealedAt: s.show.at, image, regie: true });
  if (e.type === 'map') { const { assetId: _a, image: _i, ...rest } = d; out.data = rest; }
  return out;
}
/**
 * Ce que l'écran de table reçoit de la régie : écran noir, minuteur, caméra, PNJ qui parle (nom et portrait seulement
 * s'il est publié), ouverture de la soirée (titre, « Précédemment… » publié, lieu de départ publié), générique. Rien de
 * ce qui n'est pas publié au groupe ; aucun identifiant de compte.
 * @param {any} ctx @param {any} actor acteur de l'écran @param {(id: string) => string} assetUrl @param {any} session
 */
export function forDisplay(ctx, actor, assetUrl, session) {
  const cid = actor.campaignId;
  const s = stateOf(ctx, cid);
  const nowMs = Date.now();
  const out = /** @type {any} */ ({ seq: s.seq, black: s.black, camera: s.camera, timer: null, npc: null, opening: null, credits: null });
  if (s.timer && Date.parse(s.timer.endsAt) > nowMs - 30000) out.timer = { endsAt: s.timer.endsAt, label: s.timer.label, at: s.timer.at };
  if (s.npc && nowMs - Date.parse(s.npc.at) < 2 * 3600e3) {
    if (s.npc.id) {
      const r = rowOf(ctx, s.npc.id);
      if (r && !r.deleted_at && r.campaign_id === cid && r.visibility === 'group' && r.type === 'npc') out.npc = { name: r.title, line: s.npc.line, n: s.npc.n, at: s.npc.at, image: portraitOf(ctx, cid, parseJson(r.data), assetUrl), voice: s.auto.voice };
    } else out.npc = { name: s.npc.name, line: s.npc.line, n: s.npc.n, at: s.npc.at, image: null, voice: s.auto.voice };
  }
  out.opening = openingView(ctx, cid, s, session, assetUrl, nowMs);
  if (s.credits && nowMs - Date.parse(s.credits.at) < 30 * 60000) out.credits = { at: s.credits.at };
  // ponctuations sonores (crit, niveau) : seulement si l'ambiance qui réagit est active (VP35)
  out.react = !!s.auto.tension;
  return out;
}
/**
 * Ouverture de la soirée (VP25), pendant ses REGIE.openingMin minutes : titre de la soirée, « Précédemment… » (résumé de
 * la dernière soirée finie, publiée au groupe) et lieu de départ (publié au groupe). null sinon.
 */
function openingView(ctx, cid, s, session, assetUrl, nowMs = Date.now()) {
  if (!s.opening || !openingFresh(s.opening, nowMs) || !session || session.id !== s.opening.sessionId) return null;
  const prev = ctx.db.prepare(`SELECT * FROM entries WHERE campaign_id = ? AND type = 'session' AND visibility = 'group' AND deleted_at IS NULL AND data_status = 'ended'
    ORDER BY COALESCE(json_extract(data, '$.endedAt'), created_at) DESC LIMIT 1`).get(cid);
  const pd = prev ? parseJson(prev.data) : null;
  let place = null;
  if (s.opening.place) {
    const p = rowOf(ctx, s.opening.place.id);
    if (p && !p.deleted_at && p.campaign_id === cid && p.visibility === 'group' && p.type === 'place') place = { title: p.title, image: portraitOf(ctx, cid, parseJson(p.data), assetUrl), at: s.opening.place.at };
  }
  return { at: s.opening.at, title: session.title, prev: prev ? { title: prev.title, text: prologueText(prev.body || pd?.recap || '') } : null, place };
}
/**
 * Ouverture de la soirée pour un membre (joueur, MJ, invité) : la même que l'écran de table (fiches publiées au groupe
 * seulement), images servies par la route des fichiers de la campagne. { opening: … | null }.
 * @param {any} ctx @param {any} actor
 */
export function opening(ctx, actor) {
  const cid = actor.campaignId;
  const ses = liveSession(ctx, cid);
  const url = (id) => `/api/campaigns/${encodeURIComponent(cid)}/assets/${encodeURIComponent(id)}`;
  return { opening: openingView(ctx, cid, stateOf(ctx, cid), ses ? { id: ses.id, title: ses.title } : null, url) };
}

// ------------------------------------------------------------ scène illustrée (4.0, immersion-scenes)
const IMAGE_RE = /^image\/(png|jpeg|webp|gif|avif)$/;
const publishScene = (ctx, cid) => ctx.hub?.publish(cid, { kind: 'tv', action: 'scene' }, (a) => !a.display);
const settingsOf = (ctx, cid) => parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(cid)?.settings);
/** Plan de séance de la campagne (sans contrôle de lecteur : le serveur seul s'en sert ici), data normalisée. */
function planOf(ctx, cid, id) {
  const r = rowOf(ctx, id);
  if (!r || r.type !== 'plan' || r.deleted_at || r.campaign_id !== cid) return null;
  return { row: r, data: cleanPlan(parseJson(r.data)) };
}
/** Plan lisible par ce MJ : le sien, ou partagé avec tous les MJ (même règle que services/scenes.js canReadPlan). */
function gmPlan(ctx, actor, id) {
  const p = actor?.isGm ? planOf(ctx, actor.campaignId, id) : null;
  return p && (p.row.owner_id === actor.userId || p.row.visibility === 'gm') ? p : null;
}
/** Dernier plan en cours (lisible par ce MJ) qui a une scène en cours. */
function livePlan(ctx, actor) {
  const rows = ctx.db.prepare("SELECT id FROM entries WHERE campaign_id = ? AND type = 'plan' AND deleted_at IS NULL AND json_extract(data, '$.status') = 'live' AND json_extract(data, '$.current') IS NOT NULL ORDER BY updated_at DESC LIMIT 20").all(actor.campaignId);
  for (const r of rows) { const p = gmPlan(ctx, actor, r.id); if (p?.data.current) return p; }
  return null;
}
/**
 * Fichier image de la campagne montrable en scène : une image (jamais un PDF, un son ni le fichier d'une note vocale),
 * jamais l'image d'origine d'une carte sous brouillard (les joueurs n'en reçoivent que l'image masquée).
 */
export function sceneImageRow(ctx, cid, id) {
  if (!isEntryId(id)) return null;
  const a = ctx.db.prepare('SELECT * FROM assets WHERE id = ? AND campaign_id = ?').get(id, cid);
  if (!a || !IMAGE_RE.test(a.mime) || isVoiceAsset(a.name)) return null;
  const fog = ctx.db.prepare("SELECT 1 FROM entries WHERE campaign_id = ? AND type = 'map' AND deleted_at IS NULL AND json_extract(data, '$.fog.on') = 1 AND (json_extract(data, '$.image') = ? OR json_extract(data, '$.assetId') = ?)").get(cid, id, id);
  return fog ? null : a;
}
/** Lieu publié au groupe d'une scène (ou null). */
function placeOf(ctx, cid, sc) {
  const p = sc?.place ? rowOf(ctx, sc.place) : null;
  return p && !p.deleted_at && p.campaign_id === cid && p.type === 'place' && p.visibility === 'group' ? p : null;
}
/** Image d'une scène : la sienne, sinon le portrait publié de son lieu publié. { asset, from: 'scene'|'place' } ou null. */
function illustration(ctx, cid, sc) {
  if (!sc) return null;
  if (sc.image && sceneImageRow(ctx, cid, sc.image)) return { asset: sc.image, from: 'scene' };
  const p = placeOf(ctx, cid, sc);
  const pid = p ? parseJson(p.data).portrait : null;
  if (typeof pid === 'string' && sceneImageRow(ctx, cid, pid) && ctx.db.prepare("SELECT 1 FROM assets WHERE id = ? AND visibility = 'group'").get(pid)) return { asset: pid, from: 'place' };
  return null;
}
/** Titre montré à la table : celui choisi pour la table, sinon le titre du lieu publié ; jamais le titre du MJ. */
const tableTitle = (ctx, cid, sc) => sc.caption || placeOf(ctx, cid, sc)?.title || '';
/** Soirée en cours (début), pour oublier une scène montrée lors d'une soirée d'avant. */
function sessionStart(ctx, cid) {
  const ses = liveSession(ctx, cid);
  return ses ? { startedAt: parseJson(ses.data).startedAt || ses.created_at } : null;
}
/**
 * Scène illustrée montrée, vue du serveur : { shown, plan, scene, asset, title } ou null quand elle ne se montre plus
 * (module « scenes » éteint, plan supprimé ou clos, scène plus en cours, plus d'image, montrée avant la soirée en cours).
 */
function sceneNow(ctx, cid, session) {
  const sh = stateOf(ctx, cid).scene;
  if (!sh || !moduleOn(ctx, cid, 'scenes')) return null;
  if (session?.startedAt && sh.at < session.startedAt) return null;
  const p = planOf(ctx, cid, sh.plan);
  if (!p || p.data.status !== 'live' || p.data.current !== sh.id) return null;
  const sc = p.data.scenes.find((x) => x.id === sh.id);
  const ill = sc?.status === 'live' ? illustration(ctx, cid, sc) : null;
  if (!ill) return null;
  return { shown: sh, plan: p, scene: sc, asset: ill.asset, from: ill.from, title: tableTitle(ctx, cid, sc) };
}
const memberImage = (cid, at) => `/api/campaigns/${encodeURIComponent(cid)}/regie/scene/image?k=${encodeURIComponent(at)}`;
/** Ce que voit le MJ dans la régie : scène montrée, scène en cours candidate (illustrée ?), réglages de la campagne. */
function sceneGmView(ctx, actor, ses) {
  const cid = actor.campaignId;
  const on = moduleOn(ctx, cid, 'scenes');
  const cur = on ? sceneNow(ctx, cid, ses ? { startedAt: parseJson(ses.data).startedAt || ses.created_at } : null) : null;
  const lp = on ? livePlan(ctx, actor) : null;
  const sc = lp ? lp.data.scenes.find((x) => x.id === lp.data.current) : null;
  const ill = sc ? illustration(ctx, cid, sc) : null;
  return {
    module: on,
    settings: immersionDe(settingsOf(ctx, cid)),
    shown: cur ? { plan: cur.plan.row.id, id: cur.scene.id, title: cur.title, sceneTitle: cur.scene.title, at: cur.shown.at, tv: cur.shown.tv, image: memberImage(cid, cur.shown.at), from: cur.from } : null,
    candidate: sc ? {
      plan: lp.row.id, planTitle: lp.row.title, id: sc.id, title: sc.title, caption: tableTitle(ctx, cid, sc), illustrated: !!ill, from: ill?.from || null,
      shown: !!(cur && cur.shown.tv && cur.plan.row.id === lp.row.id && cur.scene.id === sc.id),
    } : null,
  };
}
/** Geste « scene » de la régie (voir command). */
function sceneCommand(ctx, actor, s, b) {
  if (b.on === false) return s.scene ? { ...s, scene: { ...s.scene, tv: false } } : s;
  assertModule(ctx, actor, 'scenes');
  let p = null;
  if (b.plan !== undefined && b.plan !== null) {
    p = gmPlan(ctx, actor, b.plan);
    if (!p) throw notFound('Plan de session introuvable.');
  } else p = livePlan(ctx, actor);
  const id = typeof b.scene === 'string' ? b.scene : p?.data.current;
  const sc = p && id ? p.data.scenes.find((x) => x.id === id) : null;
  if (!p || !sc || p.data.status !== 'live' || p.data.current !== sc.id || sc.status !== 'live') throw new AppError(409, 'scene_not_live', 'Commence d’abord cette scène dans le plan de session : seule la scène en cours se montre à la table.');
  if (!illustration(ctx, actor.campaignId, sc)) throw new AppError(409, 'scene_no_image', 'Cette scène n’a pas d’image : ajoute-en une dans le plan de session, ou publie le portrait de son lieu.');
  return { ...s, scene: { plan: p.row.id, id: sc.id, at: now(), tv: true }, black: false, show: null };
}
/**
 * Un geste de conduite a changé le plan (services/scenes.js, après op ou modification) : une scène qui commence se montre
 * toute seule si la campagne le veut (MJ de la campagne, scène illustrée) ; sinon la scène montrée d'avant n'est plus
 * la scène en cours et s'efface (écran et téléphones). Une modification d'une scène montrée (image retirée…) fait relire.
 * @param {any} ctx @param {any} actor @param {string} planId @param {any} before data du plan avant @param {any} after data après
 */
export function sceneChange(ctx, actor, planId, before, after) {
  const cid = actor.campaignId;
  const s = stateOf(ctx, cid);
  const b = cleanPlan(before), a = cleanPlan(after);
  const started = a.status === 'live' && a.current && a.current !== b.current;
  if (started) {
    const sc = a.scenes.find((x) => x.id === a.current);
    // montrée d'office seulement si la scène a sa propre image (le portrait du lieu, lui, attend « Montrer la scène » :
    // une table d'avant la 4.0 ne voit rien changer tout seul)
    const auto = !!actor.isGm && moduleOn(ctx, cid, 'scenes') && immersionDe(settingsOf(ctx, cid)).autoScene && illustration(ctx, cid, sc)?.from === 'scene';
    if (auto) { save(ctx, cid, { ...s, scene: { plan: planId, id: sc.id, at: now(), tv: true }, show: null }); publishScene(ctx, cid); return; }
    if (s.scene) { save(ctx, cid, { ...s, scene: null }); publishScene(ctx, cid); }
    return;
  }
  if (!s.scene || s.scene.plan !== planId) return;
  if (a.current !== s.scene.id || a.status !== 'live') { save(ctx, cid, { ...s, scene: null }); publishScene(ctx, cid); return; }
  // même scène, autre image ou autre titre : l'écran et les téléphones relisent
  publishRegie(ctx, cid);
  publishScene(ctx, cid);
}
/**
 * Scène illustrée pour l'écran de table : { key, at, tv, title, image, kb } ou null. Le titre est celui montré à la table
 * (jamais celui du MJ), l'image passe par la route de l'écran ; aucun identifiant de plan ni de compte.
 * @param {any} ctx @param {any} actor acteur de l'écran @param {(id: string) => string} assetUrl @param {any} session
 */
export function sceneForDisplay(ctx, actor, assetUrl, session) {
  const n = sceneNow(ctx, actor.campaignId, session);
  if (!n) return null;
  return { key: `${n.scene.id}:${n.shown.at}`, at: n.shown.at, tv: n.shown.tv, title: n.title, image: assetUrl(n.asset), mouvement: immersionDe(settingsOf(ctx, actor.campaignId)).tvMouvement };
}
/**
 * « Scène en cours » d'un membre (joueur, MJ, invité) : la scène illustrée montrée à la table pendant la soirée en cours,
 * { scene: { key, at, tv, title, image } | null } ; l'image passe par GET …/regie/scene/image.
 * @param {any} ctx @param {any} actor
 */
export function sceneForMember(ctx, actor) {
  const cid = actor.campaignId;
  const n = sceneNow(ctx, cid, sessionStart(ctx, cid));
  return { scene: n ? { key: `${n.scene.id}:${n.shown.at}`, at: n.shown.at, tv: n.shown.tv, title: n.title, image: memberImage(cid, n.shown.at) } : null };
}
/**
 * Image de la scène montrée, pour un membre : seulement tant qu'elle est montrée (sinon introuvable).
 * @param {any} ctx @param {any} actor
 */
export function sceneImage(ctx, actor) {
  const cid = actor.campaignId;
  const n = sceneNow(ctx, cid, sessionStart(ctx, cid));
  const a = n ? sceneImageRow(ctx, cid, n.asset) : null;
  if (!a) throw notFound('Aucune scène montrée.');
  return { file: `${ctx.config.uploadsDir}/${a.id}`, mime: a.mime, name: a.name, sha256: a.sha256 };
}

// ------------------------------------------------------------ ce qui réagit tout seul
/** Mémoire du combat suivi par campagne (en mémoire seulement : un redémarrage repart du calme). */
const combats = (ctx) => { if (!ctx.regieCombat) ctx.regieCombat = new Map(); return ctx.regieCombat; };
const tensionNow = (ctx, cid) => combats(ctx).get(cid)?.tension?.level || 0;
const hasStarted = (st) => !!st.started || (st.round || 1) > 1 || (st.log || []).some((l) => l.code === 'turn');

/** Combattants vus par le serveur (PV réels : rien ne sort d'ici que le niveau de tension). */
function fightersOf(ctx, cid, st) {
  const chars = new Map(ctx.db.prepare('SELECT id, sheet, status FROM characters WHERE campaign_id = ?').all(cid).map((c) => [c.id, c]));
  const out = [];
  for (const c of st.order || []) {
    if (!c) continue;
    if (c.kind === 'pc' && c.characterId && chars.has(c.characterId)) {
      const ch = chars.get(c.characterId);
      const sh = parseJson(ch.sheet);
      const hp = Number(sh.hp?.current ?? 0), max = Number(sh.hp?.max ?? 0);
      out.push({ side: 'party', hp, max, down: ch.status === 'dead' || (max > 0 && hp <= 0) });
    } else if (c.kind === 'pc' || c.kind === 'ally' || c.creature || c.follower) {
      if (c.hp?.max) out.push({ side: 'party', hp: Number(c.hp.current) || 0, max: Number(c.hp.max), down: Number(c.hp.current) <= 0 });
    } else if (c.hp?.max) {
      out.push({ side: 'foe', hp: Number(c.hp.current) || 0, max: Number(c.hp.max), down: Number(c.hp.current) <= 0, boss: !!(c.mon && (c.mon.la || c.mon.lr)) });
    }
  }
  return out;
}
function onCombat(ctx, cid) {
  const row = ctx.db.prepare("SELECT * FROM combats WHERE campaign_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1").get(cid);
  const m = combats(ctx);
  const mem = m.get(cid);
  const reg = stateOf(ctx, cid);
  if (!row) {
    if (!mem) return;
    m.delete(cid);
    ambiance.setTension(ctx, cid, 0);
    const cur = ambiance.currentOf(ctx, cid);
    const d = autoDecision({ event: 'combat-end', auto: reg.auto.ambiance, current: cur.current, combat: mem.ambiance, resume: mem.resume, autoPlayed: cur.auto?.reason === 'combat' ? cur.current : null });
    if (d) ambiance.autoPlay(ctx, cid, d);
    return;
  }
  const st = parseJson(row.state, {});
  let cur = mem;
  if (!cur || cur.id !== row.id) {
    // un combat commence (initiative) : l'ambiance de combat part toute seule, avec fondu (MJ11)
    const combatAmb = ambiance.triggered(ctx, cid, 'combat');
    const before = ambiance.currentOf(ctx, cid);
    cur = { id: row.id, started: hasStarted(st), tension: { level: 0, at: 0 }, ambiance: combatAmb, resume: before.current };
    m.set(cid, cur);
    const d = autoDecision({ event: 'combat-start', auto: reg.auto.ambiance, current: before.current, combat: combatAmb });
    if (d) ambiance.autoPlay(ctx, cid, d);
  }
  cur.started = hasStarted(st);
  // tension (VP35) : seul le niveau part vers l'écran de table
  const next = nextTension(cur.tension, reg.auto.tension ? tensionRaw(fightersOf(ctx, cid, st)) : 0, Date.now());
  if (next.level !== cur.tension.level) ambiance.setTension(ctx, cid, next.level);
  cur.tension = next;
}
function onSession(ctx, cid, id) {
  const r = rowOf(ctx, id);
  if (!r || r.type !== 'session' || r.deleted_at || r.visibility !== 'group' || parseJson(r.data).status !== 'live') return;
  const s = stateOf(ctx, cid);
  if (s.opening?.sessionId === r.id) return;
  // une nouvelle soirée : ouverture sur tous les écrans (VP25), écran noir levé, minuteur et PNJ d'avant oubliés
  save(ctx, cid, { ...s, opening: { sessionId: r.id, at: now(), place: null }, black: false, npc: null, timer: null, show: null, scene: null, camera: { ...s.camera, mode: 'auto' } });
  if (s.scene) publishScene(ctx, cid);
  const d = autoDecision({ event: 'opening', auto: s.auto.ambiance, current: ambiance.currentOf(ctx, cid).current, opening: ambiance.triggered(ctx, cid, 'opening') });
  if (d) ambiance.autoPlay(ctx, cid, d);
}
const levels = (ctx) => { if (!ctx.regieLevels) ctx.regieLevels = new Map(); return ctx.regieLevels; };
function onCharacter(ctx, cid, id) {
  const r = ctx.db.prepare('SELECT name, status, share_group, sheet FROM characters WHERE id = ? AND campaign_id = ?').get(String(id || ''), cid);
  const m = levels(ctx);
  if (!r) { m.delete(id); return; }
  const lvl = Number(parseJson(r.sheet).level) || 0;
  const before = m.get(id);
  m.set(id, lvl);
  // un niveau gagné : courte ponctuation synthétisée à l'écran de table (VP35), sans identifiant ; 3.1 (VP22) : avec le
  // nom et le nouveau niveau pour la bannière de l'écran, seulement si le joueur partage au moins l'état de sa fiche avec
  // le groupe (ce que l'écran de table montrerait déjà) ; « nom seul » : la bannière reste anonyme
  if (before != null && lvl > before) {
    const hero = r.status === 'active' && (r.share_group === 'status' || r.share_group === 'full') ? { name: String(r.name || '').slice(0, 80), level: lvl } : undefined;
    ctx.hub?.publish(cid, { kind: 'tv', action: 'sting', type: 'level', ...(hero ? { hero } : {}) }, (a) => !!a.display);
  }
}
/**
 * Une scène du plan commence (services/scenes.js) : son ambiance part toute seule (MJ11) ; pendant l'ouverture de la
 * soirée, son lieu publié devient le lieu de départ montré à l'écran (VP25).
 * @param {any} ctx @param {any} actor @param {any} scene
 */
export function onSceneStart(ctx, actor, scene) {
  if (!scene) return;
  const cid = actor.campaignId;
  const s = stateOf(ctx, cid);
  if (scene.ambiance) {
    const cur = ambiance.currentOf(ctx, cid);
    // pendant un combat, l'ambiance du combat garde la main
    const inFight = combats(ctx).has(cid) && cur.auto?.reason === 'combat';
    const d = inFight ? null : autoDecision({ event: 'scene', auto: s.auto.ambiance, current: cur.current, scene: scene.ambiance });
    if (d) ambiance.autoPlay(ctx, cid, d);
  }
  if (s.opening && !s.opening.place && openingFresh(s.opening, Date.now()) && scene.place) {
    const p = rowOf(ctx, scene.place);
    if (p && p.visibility === 'group' && p.type === 'place' && !p.deleted_at) save(ctx, cid, { ...s, opening: { ...s.opening, place: { id: p.id, at: now() } } });
  }
}
/**
 * Branche ce qui réagit tout seul sur les publications du hub (une fois par serveur ; routes/regie.js).
 * @param {any} ctx
 */
export function install(ctx) {
  if (ctx.regieInstalled || !ctx.hub?.onPublish) return;
  ctx.regieInstalled = true;
  ctx.hub.onPublish((cid, n) => {
    try {
      if (n.kind === 'combat') onCombat(ctx, cid);
      else if (n.kind === 'entry' && n.type === 'session' && n.action === 'created' && n.id) onSession(ctx, cid, n.id);
      else if (n.kind === 'character' && n.id && n.action === 'updated') onCharacter(ctx, cid, n.id);
    } catch (e) { ctx.log?.warn?.('régie', e?.message || String(e)); }
  });
}

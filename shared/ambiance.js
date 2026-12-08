/* Ambiance sonore sur l'écran de table (2.9, M11). Module pur, partagé par le serveur (validation, diffusion) et le
   client (écran du MJ, lecteur de l'écran de table) : aucun DOM, aucun accès à Node.

   - Fichiers audio du MJ : reconnus par leurs premiers octets (`sniffAudio`), jamais par le type annoncé. Aucune musique
     n'est fournie avec l'appli : seulement les fichiers que le MJ envoie (droits d'auteur à sa charge).
   - Une ambiance (« Taverne », « Forêt la nuit », « Combat ») est une liste nommée de pistes : `bed` (couche de fond,
     lancée avec l'ambiance, superposable : musique + pluie) ou `fx` (bruitage ponctuel lancé d'un geste : porte,
     tonnerre). Chaque piste a son volume (0 à 100), sa boucle (fond seulement) et ses fondus d'entrée et de sortie.
   - État diffusé (en mémoire côté serveur) : ce qui joue sur l'écran de table, piloté par le MJ. */

/** Types audio acceptés (type servi → extension). */
export const AUDIO_TYPES = Object.freeze({ 'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/wav': 'wav', 'audio/flac': 'flac' });
export const AUDIO_LABEL = 'MP3, OGG/Opus, M4A/AAC, WAV, FLAC';
export const isAudioMime = (m) => typeof m === 'string' && Object.prototype.hasOwnProperty.call(AUDIO_TYPES, m);

/** Marques ISO BMFF d'un fichier M4A/AAC (« ftyp » à l'octet 4). Une vidéo MP4 passe aussi : le navigateur n'en joue que le son. */
const M4A_BRANDS = new Set(['M4A ', 'M4B ', 'mp42', 'mp41', 'isom', 'iso2', 'iso5', 'dash']);
const ascii = (b, s, e) => { let out = ''; for (let i = s; i < e; i++) out += String.fromCharCode(b[i]); return out; };
/**
 * Type audio d'après les premiers octets (Buffer ou Uint8Array, 12 octets au moins), ou null.
 * OGG (Vorbis ou Opus) « OggS », FLAC « fLaC », WAV « RIFF….WAVE », M4A « ….ftypM4A », MP3 avec étiquette « ID3 » ou
 * trame MPEG (synchronisation sur 11 bits, version, couche, débit et fréquence valables), AAC brut (ADTS).
 */
export function sniffAudio(b) {
  if (!b || b.length < 12) return null;
  const a4 = ascii(b, 0, 4);
  if (a4 === 'OggS') return 'audio/ogg';
  if (a4 === 'fLaC') return 'audio/flac';
  if (a4 === 'RIFF' && ascii(b, 8, 12) === 'WAVE') return 'audio/wav';
  if (ascii(b, 4, 8) === 'ftyp' && M4A_BRANDS.has(ascii(b, 8, 12))) return 'audio/mp4';
  if (ascii(b, 0, 3) === 'ID3') return 'audio/mpeg';
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return 'audio/aac';
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && ((b[1] >> 1) & 3) !== 0 && ((b[1] >> 3) & 3) !== 1 && (b[2] >> 4) !== 0xf && ((b[2] >> 2) & 3) !== 3) return 'audio/mpeg';
  return null;
}

/** Bornes (réglages maison de l'appli, pas des règles de jeu). */
export const AMB = Object.freeze({
  name: 60,        // nom d'une ambiance
  fileName: 80,    // nom d'un fichier audio
  tracks: 16,      // pistes par ambiance
  max: 60,         // ambiances par campagne
  fade: 30,        // fondu le plus long, en secondes
  fxKeep: 8,       // bruitages gardés dans l'état diffusé
  fxWindowMs: 20000, // un bruitage plus ancien n'est plus joué (écran rouvert, réseau lent)
  fxLateMs: 8000,  // côté écran : au-delà, un bruitage arrivé en retard est ignoré
  idleH: 6,        // l'état diffusé s'oublie après 6 h sans geste du MJ
});
export const ROLES = Object.freeze(['bed', 'fx']);
/** Durées de fondu proposées par l'interface (secondes). */
export const FADES = Object.freeze([0, 0.5, 1, 2, 3, 5, 8, 10, 15, 20, 30]);
const ID_RE = /^[A-Za-z0-9]{6,24}$/;
const TID_RE = /^[a-z0-9]{1,12}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/g;

const num = (v, min, max, def) => { const n = Number(v); return v === null || v === '' || v === undefined || !Number.isFinite(n) ? def : Math.min(max, Math.max(min, n)); };
/** Fondu propre : 0 à AMB.fade secondes, au demi-seconde près. */
export const cleanFade = (v, def = 0) => Math.round(num(v, 0, AMB.fade, def) * 2) / 2;
/** Volume propre : entier de 0 à 100. */
export const cleanVol = (v, def = 80) => Math.round(num(v, 0, 100, def));
/**
 * Nom propre (ambiance, fichier) : sans caractère de contrôle, espaces resserrés, borné.
 * @type {(v: any, max?: number) => string}
 */
export const cleanName = (v, max = AMB.name) => (typeof v === 'string' ? v.replace(CONTROL_RE, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** Nom d'un fichier envoyé, sans son extension (« taverne_01.mp3 » → « taverne_01 »). */
export const fileLabel = (name) => cleanName(String(name || '').replace(/\.[A-Za-z0-9]{1,5}$/, ''), AMB.fileName);

/** Réglages par défaut d'une piste : fond en boucle avec fondus, bruitage net et plus fort. */
export function trackDefaults(role) {
  return role === 'fx' ? { vol: 90, loop: false, fadeIn: 0, fadeOut: 0 } : { vol: 70, loop: true, fadeIn: 2, fadeOut: 3 };
}
/**
 * Piste propre { id, asset, role, vol, loop, fadeIn, fadeOut, tension? }, ou null (pas de fichier). Un bruitage ne boucle
 * jamais. 3.0 (lot 4, VP35) : `tension: true` sur une couche de fond = couche qui ne monte que quand le combat devient
 * serré (muette sinon).
 */
export function cleanTrack(t) {
  if (!t || typeof t !== 'object') return null;
  const asset = typeof t.asset === 'string' && ID_RE.test(t.asset) ? t.asset : null;
  if (!asset) return null;
  const role = t.role === 'fx' ? 'fx' : 'bed';
  const d = trackDefaults(role);
  return {
    id: typeof t.id === 'string' && TID_RE.test(t.id) ? t.id : '',
    asset, role,
    vol: cleanVol(t.vol, d.vol),
    loop: role === 'fx' ? false : (t.loop === undefined ? d.loop : t.loop === true),
    fadeIn: cleanFade(t.fadeIn, d.fadeIn),
    fadeOut: cleanFade(t.fadeOut, d.fadeOut),
    ...(role === 'bed' && t.tension === true ? { tension: true } : {}),
  };
}
/** Identifiant court de piste (unique dans l'ambiance). rnd : fonction de 0 à 1 (Math.random par défaut). */
export function trackId(taken, rnd = Math.random) {
  for (let i = 0; i < 50; i++) {
    const id = Math.floor(rnd() * 36 ** 6).toString(36).padStart(6, '0').slice(-6);
    if (!taken.has(id)) return id;
  }
  let n = taken.size + 1;
  while (taken.has(`t${n}`)) n++;
  return `t${n}`;
}
/** Liste de pistes propre : pistes sans fichier écartées, identifiants uniques (complétés), AMB.tracks au plus. */
export function cleanTracks(list, rnd = Math.random) {
  const out = [];
  const taken = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const t = cleanTrack(raw);
    if (!t) continue;
    if (!t.id || taken.has(t.id)) t.id = trackId(taken, rnd);
    taken.add(t.id);
    out.push(t);
    if (out.length >= AMB.tracks) break;
  }
  return out;
}
/** Nombre de pistes par rôle : { bed, fx }. */
export function trackCounts(tracks) {
  const c = { bed: 0, fx: 0 };
  for (const t of Array.isArray(tracks) ? tracks : []) c[t?.role === 'fx' ? 'fx' : 'bed']++;
  return c;
}

// ------------------------------------------------------------ état diffusé
/** État vide : rien ne joue, volume général à 80. 3.0 (lot 4) : tension du combat (0 à 2) et ambiance lancée toute seule. */
export const emptyLive = () => ({ seq: 0, at: null, by: null, master: 80, paused: false, bed: null, current: null, pool: [], fx: [], stop: null, tension: 0, auto: null });

// ------------------------------------------------------------ ambiance qui réagit (3.0, lot 4, VP35)
/** Rampes de la tension : les couches montent en 4 s et retombent en 8 s. */
export const TENSION_RISE_S = 4;
export const TENSION_FALL_S = 8;
/**
 * Volume (0 à 100) d'une couche de fond selon la tension du combat (0 calme, 1 serré, 2 critique) : une couche
 * « tension » est muette au calme, à 60 % de son volume quand c'est serré, entière au critique ; les autres couches
 * gagnent 10 % par cran (sans dépasser 100).
 * @param {number} vol @param {boolean} layer @param {number} level
 */
export function tensionVol(vol, layer, level) {
  const v = Math.max(0, Math.min(100, Number(vol) || 0));
  const l = Math.max(0, Math.min(2, Math.round(Number(level) || 0)));
  if (layer) return l === 0 ? 0 : l === 1 ? Math.round(v * 0.6) : v;
  return Math.min(100, Math.round(v * (1 + 0.1 * l)));
}

/**
 * Couche de fond d'une ambiance (pistes « bed » dont le fichier existe) ; exists(asset) dit si le fichier est là.
 * @param {any[]} tracks
 * @param {(asset: string) => boolean} [exists]
 */
export function bedTracks(tracks, exists = () => true) {
  return (Array.isArray(tracks) ? tracks : []).filter((t) => t && t.role !== 'fx' && exists(t.asset)).map((t) => ({ id: t.id, asset: t.asset, vol: t.vol, loop: !!t.loop, fadeIn: t.fadeIn, fadeOut: t.fadeOut, ...(t.tension ? { tension: true } : {}) }));
}
/**
 * Fichiers des bruitages d'une ambiance (préchargés par l'écran pour partir sans attendre).
 * @param {any[]} tracks
 * @param {(asset: string) => boolean} [exists]
 */
export function fxAssets(tracks, exists = () => true) {
  return [...new Set((Array.isArray(tracks) ? tracks : []).filter((t) => t && t.role === 'fx' && exists(t.asset)).map((t) => t.asset))];
}
/** Bruitages encore utiles : les AMB.fxKeep derniers, de moins de AMB.fxWindowMs. */
export function pruneFx(fx, nowMs) {
  return (Array.isArray(fx) ? fx : []).filter((x) => x && nowMs - Date.parse(x.at) < AMB.fxWindowMs).slice(-AMB.fxKeep);
}
/** Fichiers que l'écran de table a le droit de lire : couche de fond, bruitages de l'ambiance en cours, bruitages récents. */
export function allowedAssets(live, nowMs) {
  const s = new Set();
  if (!live) return s;
  for (const t of live.bed?.tracks || []) s.add(t.asset);
  for (const a of live.pool || []) s.add(a);
  for (const x of pruneFx(live.fx, nowMs)) s.add(x.asset);
  return s;
}
/** L'état est-il oublié (aucun geste du MJ depuis AMB.idleH heures) ? */
export const liveExpired = (live, nowMs) => !!live?.at && nowMs - Date.parse(live.at) > AMB.idleH * 3600000;

// ------------------------------------------------------------ lecteur (écran de table, pré-écoute du MJ)
/**
 * Bruitages à jouer : ceux dont le numéro dépasse le dernier joué et qui ne sont pas arrivés trop tard (`age` en
 * millisecondes, mesuré par le serveur : indépendant de l'horloge de l'écran). Renvoie { play, last }.
 */
export function fxToPlay(fx, last = -1, lateMs = AMB.fxLateMs) {
  const list = Array.isArray(fx) ? fx : [];
  let top = last;
  const play = [];
  for (const x of list) {
    if (!x || !Number.isFinite(x.n)) continue;
    if (x.n > last && (Number(x.age) || 0) < lateMs) play.push(x);
    if (x.n > top) top = x.n;
  }
  return { play, last: top };
}
/**
 * Passage d'une couche de fond à la suivante : { stop, start } (identifiants de pistes du lecteur). Une autre clé de
 * couche (nouvelle ambiance, ou la même relancée) = fondu enchaîné : les pistes en cours s'éteignent selon leur fondu
 * de sortie (ou presque net si `cut`), les nouvelles montent selon leur fondu d'entrée. Même clé : rien ne change.
 */
export function planBed(curKey, curIds, bed) {
  const nextKey = bed?.key || null;
  if (nextKey === (curKey || null)) return { stop: [], start: [], same: true };
  return { stop: [...(curIds || [])], start: (bed?.tracks || []).slice(), same: false };
}
/** Durée de sortie d'une piste : son fondu, ou 0,2 s pour « tout couper » (sans claquement). */
export const fadeOutOf = (t, cut) => (cut ? 0.2 : Math.max(0, Number(t?.fadeOut) || 0));

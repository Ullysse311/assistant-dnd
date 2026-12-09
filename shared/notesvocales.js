// Notes vocales de session (3.2, lot 9, JO9) : bornes et reconnaissance du son, partagées par le serveur
// (server/services/notesvocales.js) et le client (web/src/views/_notes-vocales.js).
// Le son est reconnu par ses premiers octets, jamais par le type annoncé : WebM (Chrome, Firefox : MediaRecorder par
// défaut), OGG, M4A (Safari), MP3, WAV. Bornes : réglages maison de l'appli, pas des règles de jeu.
import { sniffAudio } from './ambiance.js';

export const VOICE = Object.freeze({
  maxS: 300,                  // 5 minutes au plus par note (l'enregistrement s'arrête seul)
  maxBytes: 6 * 1024 * 1024,  // 6 Mo au plus (5 min à 32 kbit/s ≈ 1,2 Mo : large marge pour Safari)
  perSession: 30,             // notes par membre et par session
  bitrate: 32000,             // débit demandé au navigateur (voix)
});

/**
 * Fichier d'une note vocale (nom « voice:<entrée> », posé par le serveur seul) : jamais dans la bibliothèque audio du
 * MJ ni diffusé par l'écran de table ; son nom et son partage ne changent que par la note. Préfixe réservé.
 */
export const VOICE_PREFIX = 'voice:';
/** @param {any} name */
export const isVoiceAsset = (name) => typeof name === 'string' && /^voice:/i.test(name);
/** Condition SQL : la ligne de `assets` (alias donné) n'est pas le fichier d'une note vocale. */
export const notVoiceSql = (alias = '') => `COALESCE(${alias ? alias + '.' : ''}name, '') NOT LIKE 'voice:%'`;

/** Types de son acceptés pour une note vocale (sous-ensemble de sniffAudio, plus WebM). */
const OK = new Set(['audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav']);

/**
 * Type d'un son enregistré d'après ses premiers octets, ou null.
 * @param {Uint8Array | null | undefined} b
 * @returns {string | null}
 */
export function sniffVoice(b) {
  if (!b || b.length < 12) return null;
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'audio/webm'; // EBML (WebM, Matroska)
  const m = sniffAudio(b);
  return m && OK.has(m) ? m : null;
}

/**
 * Titre d'une note vocale : « Note vocale du 9 déc. à 21:14 » (heure du serveur).
 * @param {string} iso
 * @param {'fr' | 'en'} [lang]
 */
export function voiceTitle(iso, lang = 'fr') {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return lang === 'en' ? 'Voice note' : 'Note vocale';
  const day = d.toLocaleDateString(lang === 'en' ? 'en-GB' : 'fr-FR', { day: 'numeric', month: 'short' });
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return lang === 'en' ? `Voice note, ${day} at ${hm}` : `Note vocale du ${day} à ${hm}`;
}

/**
 * Durée lisible : « 1:05 ».
 * @param {number} s
 */
export function fmtDuration(s) {
  const n = Math.max(0, Math.round(Number(s) || 0));
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
}

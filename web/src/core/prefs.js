/* Préférences (docs/API.md) :
   - de l'utilisateur, user.prefs (PATCH /api/me { prefs }, fusionnées par le serveur) : theme ('auto' ou id),
     themeFollowsCharacter, textSize (s|m|l|xl), density (comfy|compact), sounds, defaultVisibility (private|group),
     tabs (1.x : onglets visibles, dans l'ordre ; relu tant que hiddenTabs n'existe pas), hiddenTabs (2.0 : écrans retirés
     de leur espace), termsStyle (bilingual|french|english : termes de jeu en français), motion (normal|reduced|none),
     navReplie (4.0 premium : barre latérale du PC ; null automatique, true repliée en rail de 72 px, false ouverte ;
     l'ancien railWide n'est plus lu), tour20 (visite des nouveautés de la 2.0 vue), units (auto|ft|m : distances selon la
     langue, en pieds ou en mètres ; core/units.js), seenVersion (dernière version dont les nouveautés ont été
     proposées : views/_aide.js), oneHand (3.0, UX15 : mode « une main », bouton d'action flottant et en-tête compact ;
     core/pouce.js), oneHandSide (right|left : côté du bouton), beginner (3.1, JO6 : mode débutant, core/debutant.js),
     look (4.0 : apparence de jour et de nuit, mode, accent, matière, densité, contraste, écritures, heures ;
     shared/apparences.js nettoyerLook ; absente : l'ancien `theme` est traduit) ;
   - du membre dans une campagne (GET/PATCH /api/campaigns/:cid/prefs) : dashboard, activeCharacter, firstSteps
     ('hidden' : liste « Premiers pas » rangée, views/_aide.js).
   Chaque écriture garde une copie locale (localStorage) : repli hors ligne, la version la plus récente (_at) gagne. */
import { api } from './api.js';
import { store } from './store.js';
import { ls, debounce } from './util.js';
import { REMISE_APPARENCE } from '../../../shared/apparences.js';

export const USER_DEFAULTS = { theme: 'auto', themeFollowsCharacter: false, textSize: 'm', density: 'comfy', sounds: false, defaultVisibility: 'private', tabs: null, termsStyle: 'bilingual', motion: 'normal', navReplie: null, units: 'auto', oneHand: false, oneHandSide: 'right', beginner: false, bigTargets: false, colorblind: false, voiceCommands: false };
export const CAMPAIGN_DEFAULTS = { dashboard: null, activeCharacter: null };

let me = null;
const listeners = new Set();
const newer = (a, b) => ((a?._at || 0) >= (b?._at || 0) ? a : b);
const uKey = () => `gdg.uprefs.${me?.id || 'anon'}`;
const cKey = (cid) => `gdg.cprefs.${me?.id || 'anon'}.${cid}`;
export const cprefsPath = (cid) => `/api/campaigns/${cid}/prefs`;

/**
 * 4.0.1 : remise de l'apparence sur cet appareil, une fois (marque gdg.remise = REMISE_APPARENCE) : le thème et
 * l'apparence gardés pour l'écran de connexion (gdg.device), l'ambiance de nuit (gdg.ambient) et les copies locales des
 * préférences des comptes (gdg.uprefs.*) sont effacés ; les préférences du compte, remises sur Atlas par le serveur
 * (services/users.js remettreApparences), font foi. Rend true si la remise vient d'être faite.
 */
export function remiseAppareil() {
  if ((Number(ls.get('gdg.remise', 0)) || 0) >= REMISE_APPARENCE) return false;
  const d = ls.get('gdg.device', null);
  if (d && typeof d === 'object') { delete d.theme; delete d.look; ls.set('gdg.device', d); }
  ls.del('gdg.ambient');
  try {
    const cles = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('gdg.uprefs.')) cles.push(k); }
    for (const k of cles) localStorage.removeItem(k);
  } catch (e) { /* stockage indisponible */ }
  ls.set('gdg.remise', REMISE_APPARENCE);
  return true;
}

/** Utilisateur connecté (forme de docs/API.md : { id, username, displayName, isAdmin, lang, prefs }) ou null. */
export const getMe = () => me;
export function setMe(user) { me = user || null; emit(); }
export const onPrefs = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
function emit() { for (const fn of listeners) fn(); }

/** Préférences de l'utilisateur, fusionnées avec les valeurs par défaut. */
export function userPrefs() {
  const local = ls.get(uKey(), null);
  const server = me?.prefs && Object.keys(me.prefs).length ? me.prefs : null;
  return { ...USER_DEFAULTS, ...(local && server ? newer(local, server) : local || server || {}) };
}

/** Modifie des préférences de l'utilisateur (copie locale immédiate + PATCH /api/me, mis en file si besoin). */
export function setUserPrefs(patch) {
  const next = { ...userPrefs(), ...patch, _at: Date.now() };
  ls.set(uKey(), next);
  if (me) { me = { ...me, prefs: next }; api.patch('/api/me', { prefs: next }, { label: 'prefs', collapse: true }).catch(() => {}); }
  // l'écran de connexion reprend le dernier thème et l'affichage de l'appareil
  ls.set('gdg.device', { theme: next.theme, look: next.look, textSize: next.textSize, density: next.density, motion: next.motion, bigTargets: next.bigTargets, colorblind: next.colorblind });
  emit();
  return next;
}

/** Chargeur des préférences de campagne : serveur si possible, sinon copie locale. */
async function loadCampaignPrefs(cid) {
  let server = null;
  try { server = await api.get(cprefsPath(cid)); } catch (e) { if (e.status === 401 || e.status === 404 || e.status === 403) throw e; }
  // la copie locale est relue APRÈS la réponse : un changement fait pendant le chargement (module configuré,
  // tableau de bord modifié) n'est pas écrasé par une réponse partie avant lui
  const local = ls.get(cKey(cid), null);
  if (server && typeof server !== 'object') server = null;
  return { ...CAMPAIGN_DEFAULTS, ...(local && server ? newer(local, server) : local || server || {}) };
}

/** Lecture réactive des préférences de campagne (dans un rendu) : { prefs, loading, error }. */
export function useCampaignPrefs(cid) {
  const q = store.use(cprefsPath(cid), { loader: () => loadCampaignPrefs(cid), ttl: 10 * 60 * 1000 });
  return { ...q, prefs: q.data || null };
}
export const campaignPrefs = (cid) => store.get(cprefsPath(cid)) || { ...CAMPAIGN_DEFAULTS, ...ls.get(cKey(cid), {}) };

const pushers = new Map();
/** Modifie les préférences de campagne : mise à jour immédiate, PATCH différé (fusionné) vers l'API. */
export function setCampaignPrefs(cid, patch) {
  const next = { ...campaignPrefs(cid), ...patch, _at: Date.now() };
  ls.set(cKey(cid), next);
  store.set(cprefsPath(cid), next);
  if (!pushers.has(cid)) {
    pushers.set(cid, debounce((p) => api.patch(cprefsPath(cid), p, { label: 'dashboard', collapse: true }).catch(() => {}), 450));
  }
  pushers.get(cid)(next);
  return next;
}
/** Envoie tout de suite les écritures différées (avant de quitter la page). */
export function flushPrefs() { for (const fn of pushers.values()) fn.flush?.(); }

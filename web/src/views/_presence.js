/* Temps réel v2 (2.13, BK1), côté client : présence (qui est là, sur quel écran, « … écrit ») et gestes en direct sur
   la carte (jeton qui glisse pendant le geste, curseur du MJ s'il le montre). Fichier « _ » : non enregistré comme vue.
   - l'onglet dit au serveur son écran (la route) à chaque changement et à chaque (re)connexion du flux (hello) ;
   - « … écrit » : tout formulaire marqué data-rt-typing="<id d'entrée>" (fil de la soirée, commentaires) l'annonce
     pendant la saisie (renouvelé toutes les 3 s), et l'éteint à l'envoi ou quand le champ se vide ; une ligne « privée »
     n'annonce rien, une ligne « MJ » ne l'annonce qu'aux MJ (le serveur filtre de toute façon) ;
   - les événements « presence » et « live » vivent dans le cache sous des clés « rt:… » (jamais relues au réseau) : les
     vues qui les lisent se redessinent toutes seules ;
   - rien n'est envoyé par un invité, hors campagne, hors ligne, ni avant que le flux soit ouvert ; une erreur est
     ignorée (la présence n'est jamais bloquante ; un serveur 2.12 répond 404 : on se tait jusqu'au prochain hello). */
import { api, TAB } from '../core/api.js';
import { store } from '../core/store.js';
import { route, onRoute } from '../core/router.js';
import { t } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { app, views } from '../core/app.js';

export const presenceKey = (cid) => `rt:presence:${cid}`;
export const cursorKey = (mapId) => `rt:cursor:${mapId}`;
/** Lecture d'une clé « rt:… » : jamais de réseau, la valeur courante (ou rien). */
const LOCAL = (key) => ({ loader: async () => store.get(key) ?? null, ttl: Infinity });
const TYPING_RENEW_MS = 3000;
const LIVE_GAP_MS = 110;
const CURSOR_TTL_MS = 10000;

const state = { cid: null, off: false, lastScreen: '', typing: null, typingAt: 0, routeTimer: null };

const cpath = (cid, p) => `/api/campaigns/${encodeURIComponent(cid)}${p}`;
const roleIn = (cid) => store.get(`/api/campaigns/${cid}`)?.role || null;
/** Ce compte peut-il donner sa présence dans cette campagne ? (membre qui écrit, flux ouvert sur elle, en ligne) */
function canSend(cid) {
  if (!cid || state.off || !app.me) return false;
  const role = roleIn(cid);
  if (!role || role === 'guest') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  return api.events.state().cid === cid;
}
async function post(cid, body) {
  try { return await api.post(cpath(cid, '/presence'), { tab: TAB, ...body }, { queue: false }); } catch (e) {
    // serveur 2.12 (route inconnue) : silence jusqu'à la prochaine reconnexion
    if (e?.status === 404) state.off = true;
    return null;
  }
}

// ------------------------------------------------------------ écran
/** Écran courant (vue et identifiant) tel que la route le donne. */
export function screenOf(r = route()) {
  if (!r || r.name !== 'campaign' || !r.cid) return null;
  return { cid: r.cid, view: r.view || 'dashboard', id: r.id && /^[A-Za-z0-9_-]{1,40}$/.test(r.id) ? r.id : null };
}
function sendScreen(force = false) {
  const s = screenOf();
  if (!s || !canSend(s.cid)) return;
  const sig = `${s.cid}|${s.view}|${s.id || ''}`;
  if (!force && sig === state.lastScreen) return;
  state.lastScreen = sig;
  post(s.cid, { screen: { view: s.view, ...(s.id ? { id: s.id } : {}) } });
}

// ------------------------------------------------------------ « … écrit »
/** Annonce (ou renouvelle) « … écrit » dans l'entrée id ; gm : seulement aux MJ. */
export function typing(cid, id, { gm = false } = {}) {
  if (!canSend(cid) || !id) return;
  const same = state.typing && state.typing.id === id && state.typing.gm === gm && state.typing.cid === cid;
  if (same && Date.now() - state.typingAt < TYPING_RENEW_MS) return;
  state.typing = { cid, id, gm }; state.typingAt = Date.now();
  post(cid, { typing: { id, gm } });
}
/** Éteint « … écrit » (envoi, champ vidé, autre écran). */
export function stopTyping() {
  const cur = state.typing;
  if (!cur) return;
  state.typing = null; state.typingAt = 0;
  if (canSend(cur.cid)) post(cur.cid, { typing: null });
}
function onInput(ev) {
  const f = ev.target?.closest?.('[data-rt-typing]');
  if (!f) return;
  const cid = route().cid;
  const vis = f.querySelector('input[name="visibility"]:checked')?.value;
  // le texte saisi (un clic sur « Groupe / MJ / Moi » passe aussi par ici : c'est le champ du texte qui compte)
  const field = f.querySelector('input[name="body"], textarea[name="body"]') || ev.target;
  const val = String(field.value ?? '').trim();
  if (!val || vis === 'private') { stopTyping(); return; }
  typing(cid, f.dataset.rtTyping, { gm: vis === 'gm' || f.dataset.rtGm === '1' });
}

// ------------------------------------------------------------ lecture (vues)
/** Personnes en ligne vues par ce compte : [{ id, name, gm, tabs, screens: [{ view, id? }], typing: [id] }]. */
export function usePresence(ctx) {
  if (!ctx.cid) return [];
  return ctx.use(presenceKey(ctx.cid), LOCAL(presenceKey(ctx.cid))).data || [];
}
/** Nom lisible d'un écran (titre de la vue), ou ''. */
export function screenLabel(view) {
  const v = views.get(view);
  const k = v?.navTitle || v?.title;
  return k ? t(k) : '';
}
/** Texte « X écrit… » pour une entrée (sans moi), ou ''. */
export function typingText(users, id) {
  const names = users.filter((u) => u.typing?.includes(id)).map((u) => u.name || '?');
  if (!names.length) return '';
  if (names.length === 1) return t('rt.typing.one', { name: names[0] });
  if (names.length === 2) return t('rt.typing.two', { a: names[0], b: names[1] });
  return t('rt.typing.many', { n: names.length });
}
/** Ligne « … écrit » sous un formulaire (région polie, toujours présente pour que l'annonce se fasse). */
export function typingHtml(ctx, id) {
  const txt = typingText(usePresence(ctx), id);
  return `<p class="rt-typing small" data-key="rt-ty-${esc(id)}" aria-live="polite">${txt ? `<span class="rt-dots" aria-hidden="true"><i></i><i></i><i></i></span>${esc(txt)}` : ''}</p>`;
}

// ------------------------------------------------------------ gestes en direct sur la carte
const liveQ = new Map(); // mapId → { at, next, timer }
/** Position d'un jeton pendant le geste (au plus une toutes les 110 ms ; la dernière part toujours). */
export function liveToken(cid, mapId, token) {
  if (!canSend(cid)) return;
  const q = liveQ.get(mapId) || { at: 0, next: null, timer: null };
  liveQ.set(mapId, q);
  const go = (body) => { q.at = Date.now(); api.post(cpath(cid, `/entries/${encodeURIComponent(mapId)}/board/live`), body, { queue: false }).catch(() => {}); };
  if (token.end) { clearTimeout(q.timer); q.timer = null; q.next = null; go({ token }); return; }
  const wait = LIVE_GAP_MS - (Date.now() - q.at);
  if (wait <= 0) { go({ token }); return; }
  q.next = { token };
  if (!q.timer) q.timer = setTimeout(() => { q.timer = null; const nx = q.next; q.next = null; if (nx) go(nx); }, wait);
}
const cursorOn = new Set();
let cursorSent = null;
let cursorAt = 0;
/** Le MJ montre-t-il son curseur sur cette carte ? */
export const cursorShown = (mapId) => cursorOn.has(mapId);
/** Montre ou cache son curseur sur une carte (MJ ou auteur de la carte : le serveur vérifie). */
export function showCursor(cid, mapId, on) {
  if (on) cursorOn.add(mapId); else cursorOn.delete(mapId);
  if (!on && cursorSent === mapId) { cursorSent = null; if (canSend(cid)) api.post(cpath(cid, `/entries/${encodeURIComponent(mapId)}/board/live`), { cursor: null }, { queue: false }).catch(() => {}); }
}
function onPointer(ev) {
  if (!cursorOn.size) return;
  const cid = route().cid;
  const pz = ev.target?.closest?.('.ct-pz');
  const mapId = pz?.dataset?.ct?.startsWith('map-') ? pz.dataset.ct.slice(4) : null;
  // le pointeur quitte la carte : le curseur disparaît chez les autres
  if (cursorSent && cursorSent !== mapId) { const was = cursorSent; cursorSent = null; if (canSend(cid)) api.post(cpath(cid, `/entries/${encodeURIComponent(was)}/board/live`), { cursor: null }, { queue: false }).catch(() => {}); }
  if (!mapId || !cursorOn.has(mapId) || Date.now() - cursorAt < LIVE_GAP_MS || !canSend(cid)) return;
  const layer = pz.querySelector(':scope > .mj-pz-layer') || pz;
  const r = layer.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const x = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), y = Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height));
  cursorAt = Date.now(); cursorSent = mapId;
  api.post(cpath(cid, `/entries/${encodeURIComponent(mapId)}/board/live`), { cursor: { x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 } }, { queue: false }).catch(() => {});
}
/** Curseur montré par un MJ sur cette carte (relatif 0..1, nom), ou null. */
export function useCursor(ctx, mapId) {
  const c = ctx.use(cursorKey(mapId), LOCAL(cursorKey(mapId))).data;
  return c && Date.now() - c.at < CURSOR_TTL_MS ? c : null;
}
/** Abonnés aux jetons glissés par d'autres : fn(cid, mapId, token, by). */
const liveListeners = new Set();
export function onLiveToken(fn) { liveListeners.add(fn); return () => liveListeners.delete(fn); }

// ------------------------------------------------------------ événements reçus
const cursorTimers = new Map();
api.events.on((evt) => {
  if (!evt || !evt.cid) return;
  if (evt.kind === 'hello') {
    // (re)connexion : le serveur a oublié l'écran de cet onglet ; un serveur 2.12 n'envoie pas de hello numéroté
    state.off = false;
    if (state.cid !== evt.cid) { state.cid = evt.cid; state.lastScreen = ''; }
    state.typing = null;
    setTimeout(() => sendScreen(true), 0);
    return;
  }
  if (evt.kind === 'presence') {
    store.set(presenceKey(evt.cid), Array.isArray(evt.users) ? evt.users : []);
    return;
  }
  if (evt.kind === 'live' && evt.mapId) {
    if (evt.token) for (const fn of liveListeners) { try { fn(evt.cid, evt.mapId, evt.token, evt.by); } catch (e) { /* */ } }
    if ('cursor' in evt) {
      const name = (store.get(presenceKey(evt.cid)) || []).find((u) => u.id === evt.by)?.name || '';
      store.set(cursorKey(evt.mapId), evt.cursor ? { ...evt.cursor, by: evt.by, name, at: Date.now() } : null);
      clearTimeout(cursorTimers.get(evt.mapId));
      if (evt.cursor) cursorTimers.set(evt.mapId, setTimeout(() => store.set(cursorKey(evt.mapId), null), CURSOR_TTL_MS + 100));
    }
  }
});

if (typeof document !== 'undefined') {
  document.addEventListener('input', onInput, true);
  document.addEventListener('submit', (ev) => { if (ev.target?.closest?.('[data-rt-typing]')) stopTyping(); }, true);
  document.addEventListener('focusout', (ev) => { const f = ev.target?.closest?.('[data-rt-typing]'); if (f && !String(ev.target.value ?? '').trim()) stopTyping(); }, true);
  document.addEventListener('pointermove', onPointer, { passive: true });
  onRoute(() => {
    stopTyping();
    clearTimeout(state.routeTimer);
    state.routeTimer = setTimeout(() => sendScreen(false), 300);
  });
}

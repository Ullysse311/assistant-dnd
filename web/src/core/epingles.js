/* Onglets épinglés des espaces à hub (3.0, UX2) : Compagnie et MJ montrent quatre onglets au choix de chacun
   (préférence de campagne `hubPins`, shared/hubs.js), les autres derrière « Tout » (le hub) ; l'onglet de l'écran affiché
   reste montré même s'il n'est pas épinglé. Logique pure, chargée avec le noyau (core/fil.js la branche sur la coquille). */
export const PINS_MAX = 4;
/** Onglets épinglés par défaut : les quatre premiers de l'espace. */
export const defaultPins = (space) => (space?.tabs || []).slice(0, PINS_MAX).map((tab) => tab.id);
/** Identifiants épinglés effectifs d'un espace à hub : la préférence (onglets encore visibles), sinon les quatre premiers. */
export function pinnedTabIds(space, hubPins) {
  const ids = new Set((space?.tabs || []).map((tab) => tab.id));
  const pref = hubPins && Array.isArray(hubPins[space?.id]) ? hubPins[space.id] : null;
  return pref ? pref.filter((id) => ids.has(id)).slice(0, PINS_MAX) : defaultPins(space);
}
/**
 * Onglets montrés dans la bande d'un espace : tous pour un espace sans hub ; pour un hub, les épinglés (dans l'ordre de
 * l'espace) puis l'onglet courant s'il n'en fait pas partie. Rend [{ tab, pinned }].
 */
export function shownTabs(space, hubPins, currentTabId = null) {
  if (!space?.hub) return (space?.tabs || []).map((tab) => ({ tab, pinned: true }));
  const pins = new Set(pinnedTabIds(space, hubPins));
  return space.tabs.filter((tab) => pins.has(tab.id) || tab.id === currentTabId).map((tab) => ({ tab, pinned: pins.has(tab.id) }));
}
/** Épingle ou retire un onglet (quatre au plus) : rend la nouvelle liste d'identifiants, ou null si c'est déjà plein. */
export function togglePin(space, hubPins, tabId, on) {
  const cur = pinnedTabIds(space, hubPins);
  const has = cur.includes(tabId);
  const want = on === undefined ? !has : !!on;
  if (want === has) return cur;
  if (!want) return cur.filter((id) => id !== tabId);
  if (cur.length >= PINS_MAX) return null;
  const order = (space?.tabs || []).map((tab) => tab.id);
  return [...cur, tabId].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

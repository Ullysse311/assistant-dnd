/* Navigation en cinq espaces (2.0) : Ce soir · Personnage · Compagnie · Marches · MJ (MJ seulement) · Plus.
   Un espace regroupe des écrans (vues) en onglets horizontaux ; un onglet peut réunir plusieurs écrans
   (« Prochaines sorties » = Expéditions + Disponibilités, « Salle des trophées » = Panthéon + Succès + Armoiries) :
   ils s'affichent alors en second rang (segments).
   Logique pure (aucun DOM à l'import) : testée sous Node (test/web/fondations.test.js).

   Les adresses des écrans ne changent pas (#/c/<cid>/wiki reste valable) ; un espace a aussi son adresse
   (#/c/<cid>/compagnie), qui mène au dernier écran ouvert dans cet espace (ou au premier). Une vue ajoutée plus tard
   peut déclarer son espace (`space: 'perso'`) et sa place (`spaceAfter: 'fiche'`) au lieu d'être listée ici. */

/** Espaces dans l'ordre. tabs : identifiants de vues, ou { id, views } pour un onglet qui réunit plusieurs écrans. */
export const SPACES = [
  { id: 'soir', icon: 'spCandle', tabs: ['dashboard', 'session', 'combat', 'des', 'voyage'] },
  { id: 'perso', icon: 'spQuill', tabs: ['fiche', 'sac', 'carnet', 'collections', 'objectifs', 'moi'] },
  { id: 'compagnie', icon: 'spBook', hub: true, tabs: ['wiki', 'activite', 'quetes', 'chronologie', 'butin', 'rumeurs', 'citations', 'relations', 'documents', 'boite', { id: 'trophees', views: ['pantheon', 'succes', 'armoiries'] }, 'livre'] },
  { id: 'marches', icon: 'spCompass', tabs: ['carte', { id: 'sorties', views: ['expeditions', 'dispos'] }] },
  { id: 'mj', icon: 'spScreen', roles: ['gm'], hub: true, tabs: ['ecran-mj', 'preparation', 'rencontres', 'generateurs'] },
  { id: 'plus', icon: 'spMore', tabs: ['regles', 'recherche', 'claude', 'aide', 'settings'] },
];
export const SPACE_IDS = SPACES.map((s) => s.id);
/** Écrans rattachés à un espace sans y avoir d'onglet (la fiche d'une entrée du wiki, l'accueil d'un joueur). */
export const ATTACHED = { e: ['compagnie', 'wiki'], accueil: ['soir', 'dashboard'] };
/** Vues qui étaient dans la navigation en 1.3.3 : sert à relire l'ancien réglage « onglets visibles » (prefs.tabs). */
export const V1_NAV = ['dashboard', 'session', 'combat', 'des', 'voyage', 'moi', 'fiche', 'carnet', 'wiki', 'quetes', 'chronologie', 'butin', 'recherche',
  'activite', 'rumeurs', 'citations', 'relations', 'expeditions', 'dispos', 'carte', 'documents', 'boite', 'ecran-mj', 'preparation', 'rencontres',
  'generateurs', 'claude', 'regles', 'succes', 'pantheon', 'armoiries', 'aide', 'settings'];

const tabId = (tab) => (typeof tab === 'string' ? tab : tab.id);
const tabViews = (tab) => (typeof tab === 'string' ? [tab] : tab.views);
export const isSpace = (id) => SPACE_IDS.includes(id);
export const spaceById = (id) => SPACES.find((s) => s.id === id) || null;

/** Espace d'une vue (définition de vue facultative : { id, space }). Renvoie l'id d'espace ou null. */
export function spaceOf(viewOrId) {
  const id = typeof viewOrId === 'string' ? viewOrId : viewOrId?.id;
  if (!id) return null;
  if (typeof viewOrId === 'object' && viewOrId.space && isSpace(viewOrId.space)) return viewOrId.space;
  for (const s of SPACES) if (s.tabs.some((tab) => tabViews(tab).includes(id))) return s.id;
  return ATTACHED[id]?.[0] || null;
}

/**
 * Vues masquées par la personne. Réglage 2.0 : prefs.hiddenTabs (ids masqués). Sans lui, l'ancien réglage 1.x
 * prefs.tabs (ids visibles, dans l'ordre) est relu : une vue de l'ancienne navigation absente de la liste est masquée ;
 * les écrans qui n'étaient pas dans la navigation (Sac, Collections…) restent visibles.
 */
export function hiddenSet(prefs = {}) {
  if (Array.isArray(prefs?.hiddenTabs)) return new Set(prefs.hiddenTabs.map(String));
  if (Array.isArray(prefs?.tabs) && prefs.tabs.length) {
    const kept = new Set(prefs.tabs.map(String));
    return new Set(V1_NAV.filter((id) => !kept.has(id)));
  }
  return new Set();
}

/**
 * Espaces visibles pour un rôle, avec leurs onglets. views : Map ou tableau des définitions de vues enregistrées
 * ({ id, roles, pinned, space, spaceAfter, scope }). Renvoie [{ id, icon, tabs: [{ id, views: [def…] }] }] ; un espace
 * sans onglet visible disparaît. Les vues « pinned » (réglages) restent visibles même masquées.
 * off (2.6) : écrans des modules éteints par le MJ de la campagne (Set ou liste d'ids) : retirés pour tous, MJ compris ;
 * un onglet qui réunit plusieurs écrans et n'en garde qu'un prend le nom de cet écran.
 */
export function visibleSpaces({ views, role, prefs, off } = {}) {
  const list = views instanceof Map ? Array.from(views.values()) : Array.from(views || []);
  const byId = new Map(list.map((v) => [v.id, v]));
  const hidden = hiddenSet(prefs);
  const offSet = off instanceof Set ? off : new Set(Array.isArray(off) ? off : []);
  const allowed = (v) => v && v.scope !== 'global' && !offSet.has(v.id) && (!v.roles || v.roles.includes(role)) && (v.pinned || !hidden.has(v.id));
  // vues qui déclarent leur espace (chantiers suivants) : ajoutées à la fin, ou après spaceAfter
  const extra = new Map();
  for (const v of list) {
    if (!v.space || v.hub || !isSpace(v.space) || SPACES.some((s) => s.tabs.some((tab) => tabViews(tab).includes(v.id)))) continue;
    if (!extra.has(v.space)) extra.set(v.space, []);
    extra.get(v.space).push(v);
  }
  const out = [];
  for (const s of SPACES) {
    if (s.roles && !s.roles.includes(role)) continue;
    const tabs = [];
    for (const tab of s.tabs) {
      const vs = tabViews(tab).map((id) => byId.get(id)).filter(allowed);
      // onglet réuni (« Prochaines sorties ») réduit à un écran par un module éteint : l'onglet porte cet écran
      const single = vs.length === 1 && tabViews(tab).length > 1 && tabViews(tab).some((id) => offSet.has(id));
      if (vs.length) tabs.push({ id: single ? vs[0].id : tabId(tab), views: vs });
    }
    for (const v of extra.get(s.id) || []) {
      if (!allowed(v)) continue;
      const i = v.spaceAfter ? tabs.findIndex((tab) => tab.views.some((x) => x.id === v.spaceAfter)) : -1;
      tabs.splice(i >= 0 ? i + 1 : tabs.length, 0, { id: v.id, views: [v] });
    }
    // 3.0 (UX2) : hub de l'espace (page d'accueil en grille), si son écran est enregistré et permis
    const hub = !!s.hub && allowedHub(byId.get(s.id), role);
    if (tabs.length) out.push({ id: s.id, icon: s.icon, tabs, ...(hub ? { hub: true } : {}) });
  }
  return out;
}
const allowedHub = (v, role) => !!v && v.hub === true && (!v.roles || v.roles.includes(role));

/** Onglet (et espace) qui contient une vue : { space, tab } ou null. */
export function locate(spaces, viewId) {
  // 3.0 (UX2) : le hub d'un espace (#/c/<cid>/compagnie) est dans son espace, sans onglet
  const hubOf = spaces.find((s) => s.hub && s.id === viewId);
  if (hubOf) return { space: hubOf, tab: null };
  const att = ATTACHED[viewId];
  for (const s of spaces) {
    for (const tab of s.tabs) if (tab.views.some((v) => v.id === viewId)) return { space: s, tab };
  }
  if (att) {
    const s = spaces.find((x) => x.id === att[0]);
    const tab = s?.tabs.find((x) => x.views.some((v) => v.id === att[1]));
    if (s) return { space: s, tab: tab || null };
  }
  return null;
}

/**
 * Vue à ouvrir pour un espace : la dernière ouverte dans cet espace (mémoire { [space]: viewId }) si elle est
 * toujours visible, sinon la première. Renvoie un id de vue ou null.
 */
export function landingView(space, memory = {}) {
  if (!space?.tabs?.length) return null;
  const last = memory?.[space.id];
  if (last && space.tabs.some((tab) => tab.views.some((v) => v.id === last))) return last;
  // 3.0 (UX2) : un espace à hub arrive sur son hub tant qu'aucun écran n'y a été ouvert
  return space.hub ? space.id : space.tabs[0].views[0].id;
}
/** Vue d'un onglet : la dernière ouverte parmi ses écrans, sinon le premier. */
export function tabLanding(tab, memory = {}) {
  const last = memory?.['tab:' + tab.id];
  return tab.views.some((v) => v.id === last) ? last : tab.views[0].id;
}

/** Barre d'onglets du téléphone : cinq entrées au plus (le MJ a « MJ » ; « Plus » passe alors dans le menu de l'en-tête). */
export function barSpaces(spaces, max = 5) {
  if (spaces.length <= max) return spaces;
  const keep = spaces.filter((s) => s.id !== 'plus');
  return keep.slice(0, max);
}

/* ------------------------------------------------------------ hubs (3.0, UX2)
   Compagnie et MJ : quatre onglets épinglés au choix de chacun (préférence de campagne `hubPins`, shared/hubs.js), les
   autres derrière « Tout » (le hub). L'onglet de l'écran affiché reste montré même s'il n'est pas épinglé. */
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

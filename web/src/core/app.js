/* Cœur de l'appli : registre des vues et des modules, état (utilisateur, route), boucle de rendu
   par morph (un seul rendu par image, et seulement si une donnée lue a changé), contexte passé aux vues. */
import { esc, md, cls, ls } from './util.js';
import { t, th, fmtDate, fmtNum, fmtRel, getLang, setLang, onLang, detectLang, term, termText, srdTerm, setTermsStyle, loadLang } from './i18n.js';
import { icon, emblem } from './icons.js';
import { morph, toast, sheet, form, confirm, announce } from './dom.js';
import { route as currentRoute, onRoute, go, href, parse as parseRoute } from './router.js';
import { api } from './api.js';
import { store } from './store.js';
import { apply as applyTheme, applyDisplay, applyAmbient, themeInfo, currentTheme, motionLevel } from './theme.js';
import { getMe, setMe, userPrefs, setUserPrefs, useCampaignPrefs, setCampaignPrefs, onPrefs, remiseAppareil } from './prefs.js';
import { pushUndo } from './undo.js';
import { setSoundEnabled, play } from './sound.js';
import { setUnits, dist, distText } from './units.js';
import * as shell from './shell.js';
import { setCampaignModules, viewOn } from './modules.js';
import { titrePrefixe } from './essai.js';
import { preparerZone } from './paquets.js';
import { wantTexts, chargerAuGeste, annoncerTextes } from './i18n.js';
import { themeReady } from './theme.js';
import { installMotion, afterRender as motionAfterRender, vtBefore, vtAfter, vtDone, heroPending, setVibrate } from './motion.js';

/** Vues (écrans) et modules du tableau de bord, enregistrés depuis src/views/index.js et src/widgets/index.js. */
export const views = new Map();
export const widgets = new Map();

/**
 * Enregistre une vue. v : { id, scope: 'campaign'|'global', auth (false pour les écrans publics), layout ('bare'),
 * title (clé i18n), icon, nav (onglet), order, roles, render(ctx), actions, forms, binds, onEnter(ctx), onLeave(ctx) }
 */
export function registerView(v) {
  // vue chargée à la demande (2.7) : { ...meta, load } ; sa définition complète remplace celle-ci une fois chargée
  if (v?.id && typeof v.load === 'function' && typeof v.render !== 'function') {
    views.set(v.id, { scope: 'campaign', auth: true, nav: false, order: 50, forms: {}, ...v, lazy: true, loaded: false, render: (ctx) => lazyRender(ctx, v.id), actions: LAZY_ACTIONS });
    return;
  }
  if (!v?.id || typeof v.render !== 'function') throw new Error('Vue invalide : ' + (v?.id || '?'));
  views.set(v.id, { scope: 'campaign', auth: true, nav: false, order: 50, actions: {}, forms: {}, ...v });
}

/* ------------------------------------------------------------ vues chargées à la demande (2.7, chantier T2)
   L'index des vues (généré par scripts/build.mjs) donne pour ces écrans ce que la navigation doit savoir (titre, icône,
   rôles, espace) et load() : import() du morceau de l'écran (dist/chunks). Au premier affichage, un squelette, puis la
   définition complète prend la place de l'entrée ; son onEnter passe alors (le changement d'écran a déjà eu lieu).
   Hors ligne, le service worker sert le morceau s'il l'a mis en cache (tous les morceaux le sont après la première
   visite) ; sinon un message clair, avec « Réessayer ». */
const lazyLoads = new Map(); // id → { promise, error }
let lazyEnter = null; // écran chargé pendant qu'il était affiché : onEnter au prochain rendu

/** Charge une vue à la demande (une seule fois) ; rend sa définition complète (ou celle déjà là). { prelecture } (3.0,
 *  VP11) : demandée avant le clic ; un échec ne laisse alors aucune trace (la vraie ouverture réessaiera). */
export function loadView(id, { prelecture = false } = {}) {
  const v = views.get(id);
  if (!v?.lazy || v.loaded) return Promise.resolve(v || null);
  const st = lazyLoads.get(id);
  if (st?.promise) return st.promise;
  if (st?.error && prelecture) return Promise.reject(st.error);
  // 3.0 (UX13) : le morceau, sa feuille de style et ses textes arrivent ensemble ; l'écran ne s'affiche qu'avec les trois
  const promise = Promise.all([v.load(), preparerZone(id), wantTexts(id), v.auth === false ? null : ensureNoyau()]).then(([mod]) => {
    const def = mod?.default;
    if (!def || def.id !== id || typeof def.render !== 'function') throw new Error('Vue invalide : ' + id);
    const full = { scope: 'campaign', auth: true, nav: false, order: 50, actions: {}, forms: {}, ...def, lazy: true, loaded: true, load: v.load };
    views.set(id, full);
    lazyLoads.delete(id);
    if (lastViewId === id) lazyEnter = id;
    app.render();
    return full;
  }, (error) => {
    // prélecture en échec et personne sur cet écran : rien de retenu, la vraie ouverture réessaiera
    if (prelecture && lastViewId !== id && attente?.id !== id) { lazyLoads.delete(id); throw error; }
    lazyLoads.set(id, { promise: null, error });
    app.render();
    throw error;
  });
  lazyLoads.set(id, { promise, error: null });
  return promise;
}

function lazyRender(ctx, id) {
  const st = lazyLoads.get(id);
  if (st?.error) {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    return `<div class="card lazy-fail" role="alert" data-key="lazy-fail"><h1>${th(offline ? 'app.lazy.offlineTitle' : 'app.lazy.failTitle')}</h1>
      <p>${th(offline ? 'app.lazy.offline' : 'app.lazy.fail')}</p>
      <div class="row"><button type="button" class="btn primary" data-a="lazy-retry" data-id="${esc(id)}">${icon('refresh')}<span>${th('app.lazy.retry')}</span></button>
      <button type="button" class="btn ghost" data-a="lazy-reload">${th('app.reload')}</button></div></div>`;
  }
  if (!st) loadView(id).catch(() => {});
  return `<div class="card lazy-wait" role="status" aria-busy="true" data-key="lazy-wait"><span class="sr">${th('app.lazy.loading')}</span><span class="skel" style="width:40%"></span><span class="skel"></span><span class="skel" style="width:70%"></span></div>`;
}
const LAZY_ACTIONS = {
  'lazy-retry': (el) => { lazyLoads.delete(el.dataset.id); loadView(el.dataset.id).catch(() => {}); app.render(); },
  'lazy-reload': () => location.reload(),
};
/* ------------------------------------------------------------ prélecture et patience (3.0, VP11 « vitesse perçue »)
   Au survol d'un lien interne (souris, après un court arrêt), au doigt posé dessus ou au focus clavier
   (core/prelecture.js) : le morceau de l'écran visé, sa feuille et ses textes arrivent avant le clic, et ses données
   aussi : celles qu'il a lues à sa dernière visite de la session (rechargées si elles ont plus de 30 s), sinon (souris ou
   clavier seulement : au doigt, le clic suit trop vite) un rendu à blanc de l'écran, dans la même campagne, qui lance ses
   lectures sans rien afficher ni rien écrire. Puis, à l'ouverture d'un écran à la demande pas encore arrivé, l'écran
   précédent reste affiché un court instant (PATIENCE) au lieu d'un squelette éclair ; le squelette vient s'il tarde. */
const PATIENCE = 400;
let attente = null; // { id, hash, at } : écran demandé dont le morceau arrive
const lusParAdresse = new Map(); // adresse → clés lues à son dernier rendu (les 80 dernières adresses)
const prelues = new Map(); // adresse → instant de sa dernière prélecture
const nope = () => new Promise(() => {});
/** Prépare l'écran d'une adresse interne (« #/… ») avant le clic. o : { doigt } (toucher : sans rendu à blanc). Rend vrai
 *  si quelque chose est parti. */
export function prelire(hash, { doigt = false } = {}) {
  if (!booted || typeof hash !== 'string' || !hash.startsWith('#/')) return false;
  const r = parseRoute(hash);
  if (r.hash === lastHash) return false;
  const now = Date.now();
  if (now - (prelues.get(r.hash) || 0) < 10000) return false;
  prelues.set(r.hash, now);
  if (prelues.size > 200) prelues.delete(prelues.keys().next().value);
  const me = getMe();
  const view = resolveView(r);
  if (!view || view.id === 'notfound' || (view.auth !== false && !me)) return false;
  if (view.auth !== false && !noyauOk) { ensureNoyau().catch(() => {}); return true; }
  // écran d'un module éteint dans la campagne affichée : rien à préparer (le serveur refuserait ses lectures)
  if (r.name === 'campaign' && r.cid === currentRoute().cid && !viewOn(view.id)) return false;
  const lues = lusParAdresse.get(r.hash);
  if (lues?.size) for (const k of lues) store.warm(k);
  const pret = view.lazy && !view.loaded ? loadView(view.id, { prelecture: true }) : Promise.resolve(view);
  if (lues?.size || doigt) { pret.catch(() => {}); return true; }
  // rendu à blanc : même campagne seulement (le contexte règle les modules et la version de règles de la campagne)
  const cur = currentRoute();
  if (r.name === 'campaign' && (cur.name !== 'campaign' || cur.cid !== r.cid || !views.has(r.view))) { pret.catch(() => {}); return true; }
  pret.then((v) => calme(() => aBlanc(r, v))).catch(() => {});
  return true;
}
const calme = (fn) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 600 }) : setTimeout(fn, 50));
/** Rendu d'un écran sans rien afficher : ses lectures (store.use) partent ; navigation, messages et écritures neutralisés. */
function aBlanc(r, view, { premier = false } = {}) {
  if (!view?.render || (!premier && (view.id === lastViewId || currentRoute().hash === r.hash))) return null;
  try {
    const { deps: d } = store.track(() => {
      const ctx = makeCtx(r);
      Object.assign(ctx, {
        go: () => {}, toast: () => {}, sheet: nope, form: nope, confirm: nope, announce: () => {}, set: () => {}, play: () => {},
        setPrefs: () => {}, setCampaignPrefs: () => {}, pushUndo: () => {},
        api: { ...api, post: nope, put: nope, patch: nope, del: nope, delete: nope },
      });
      return view.render(ctx);
    });
    retenirLues(r.hash, d);
    return d;
  } catch (e) { /* l'écran se dessinera pour de vrai au clic */ return null; }
}

/* 4.0 (stabilité) : premier écran de la visite (rechargement, lien ouvert) dessiné d'un coup. Ses lectures partent par un
   rendu à blanc et l'on attend qu'elles arrivent (en quelques tours, une lecture pouvant en appeler une autre), au plus
   PREMIER_PLAFOND : pas de squelette remplacé par une carte bien plus haute, ni de bandeau qui pousse l'écran (décalages
   de mise en page). L'attente de l'amorce (#amorce) reste affichée d'ici là ; au-delà du plafond, squelettes comme avant. */
const PREMIER_PLAFOND = 1500;
let premier = null; // null : pas encore ; promesse : en cours ; true : fait
const avant = (p, fin) => Promise.race([p, new Promise((ok) => setTimeout(ok, Math.max(0, fin - Date.now())))]);
async function attendrePremierEcran(view) {
  const fin = Date.now() + PREMIER_PLAFOND;
  let v = view;
  if (v.lazy && !v.loaded) v = await avant(loadView(v.id).catch(() => null), fin);
  for (let tour = 0; tour < 4 && v?.render && Date.now() < fin; tour++) {
    const r = currentRoute();
    if (resolveView(r)?.id !== v.id) return; // l'adresse a changé entre-temps : le rendu normal s'en charge
    const d = aBlanc(r, v, { premier: true });
    const attendues = d ? [...d].map((k) => store.enAttente(k)).filter(Boolean) : [];
    if (!attendues.length) return;
    await avant(Promise.allSettled(attendues), fin);
  }
}
function retenirLues(hash, d) {
  lusParAdresse.delete(hash);
  lusParAdresse.set(hash, new Set(d));
  if (lusParAdresse.size > 80) lusParAdresse.delete(lusParAdresse.keys().next().value);
}

/* ------------------------------------------------------------ noyau de campagne (3.0, UX13)
   Les écrans qui demandent une session, les modules du tableau de bord et le moteur de règles du bandeau arrivent en un
   morceau (src/noyau.js) : dès le démarrage quand une session est probable (en même temps que GET /api/me et le
   dictionnaire), sinon au calme sur l'écran de connexion (préchargé pendant qu'on tape), au plus tard à la connexion.
   Aucun écran de campagne ne s'affiche avant lui (squelette, puis l'écran) ; s'il ne vient pas (hors ligne sans copie),
   un message avec « Réessayer ». */
let noyauLoader = null;
let noyauP = null;
/** 4.0 (poids-3) : visite des nouveautés (core/tour.js maybeTour), posée par le noyau de campagne : un écran de campagne
 *  ne se dessine qu'avec lui. */
export const visite = { peutEtre: null };
let noyauOk = true;
let noyauErr = null;
const SESSION_HINT = 'gdg.session';
/** Charge le noyau de campagne (une seule fois) : ses écrans et modules s'enregistrent, puis l'écran se redessine. */
export function ensureNoyau() {
  if (noyauOk) return Promise.resolve();
  if (!noyauP) {
    noyauErr = null;
    noyauP = Promise.all([noyauLoader(), preparerZone('noyau'), wantTexts('noyau')]).then(([mod]) => {
      for (const v of mod?.viewsList || []) registerView(v);
      for (const w of mod?.widgetsList || []) registerWidget(w);
      noyauOk = true;
      app.render();
    }, (e) => { noyauP = null; noyauErr = e; app.render(); throw e; });
  }
  return noyauP;
}
/** Précharge au calme (écran de connexion) : morceaux du noyau, sa feuille et ses textes, sans les exécuter. */
function prefetchNoyau() {
  if (noyauOk || noyauP) return;
  const calm = () => new Promise((ok) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(() => ok(), { timeout: 4000 }) : setTimeout(ok, 1500)));
  calm().then(() => { if (!noyauOk && !noyauP) { preparerZone('noyau').catch(() => {}); wantTexts('noyau').catch(() => {}); } });
}
function noyauWaitHtml() {
  if (noyauErr) {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    return `<div class="card lazy-fail" role="alert" data-key="noyau-fail"><h1>${th(offline ? 'app.lazy.offlineTitle' : 'app.lazy.failTitle')}</h1>
      <p>${th(offline ? 'app.lazy.offline' : 'app.lazy.fail')}</p>
      <div class="row"><button type="button" class="btn primary" data-a="noyau-retry">${icon('refresh')}<span>${th('app.lazy.retry')}</span></button>
      <button type="button" class="btn ghost" data-a="lazy-reload">${th('app.reload')}</button></div></div>`;
  }
  return `<div class="booting" role="status" aria-busy="true" data-key="noyau-wait"><span class="sr">${th('app.lazy.loading')}</span><span class="skel" style="width:12rem;margin:30vh auto 0"></span></div>`;
}

/** Enregistre un module : { id, title (clé i18n), desc, icon, sizes: ['s','m','l'], size, roles, render(ctx), actions } */
export function registerWidget(w) {
  if (!w?.id || (typeof w.render !== 'function' && typeof w.load !== 'function')) throw new Error('Module invalide : ' + (w?.id || '?'));
  widgets.set(w.id, { sizes: ['s', 'm', 'l'], size: 'm', actions: {}, ...w });
}
// 4.0 (poids-2) : module déclaré à la demande (« export const lazy », src/widgets/index.js : { ...meta, src, load }) :
// chargé au premier affichage, comme une vue ; sa feuille est celle du noyau, déjà là ; 4.0 (poids-3) : ses textes
// (zone « geste:widgets/<module>.js ») arrivent avec lui
const widgetLoads = new Map(); // id → { promise } | { echec: date }
/** Charge un module du tableau de bord déclaré à la demande (une fois) ; l'écran se redessine à son arrivée. Rend son état :
 *  'pret' (module là, ou ordinaire), 'attente', 'echec' (hors ligne sans copie… : nouvel essai au plus toutes les 15 s). */
export function loadWidget(id) {
  const w = widgets.get(id);
  if (!w?.load || w.loaded) return 'pret';
  const st = widgetLoads.get(id);
  if (st?.promise) return 'attente';
  if (st?.echec && Date.now() - st.echec < 15000) return 'echec';
  const promise = (w.src ? chargerAuGeste(w.src, w.load) : w.load()).then((mod) => {
    const def = mod?.default;
    if (!def || def.id !== id || typeof def.render !== 'function') throw new Error('Module invalide : ' + id);
    widgets.set(id, { sizes: ['s', 'm', 'l'], size: 'm', actions: {}, ...def, load: w.load, loaded: true });
    widgetLoads.delete(id);
  }).catch((e) => { console.error(e); widgetLoads.set(id, { echec: Date.now() }); }).then(() => app.render());
  widgetLoads.set(id, { promise });
  return 'attente';
}

const uiState = new Map(); // état d'interface par vue (et par campagne), conservé pendant la session
let scheduled = false;
let deps = new Set();
let lastHash = null;
let lastViewId = null;
let lastCid = null; // 3.2 (VP44) : campagne du dernier écran dessiné (transition de voyage)
let booted = false;
let focusAfter = null; // titre à refocaliser après une transition de vue
let vtPending = false; // une transition de vue attend son rendu

export const app = {
  /** Demande un rendu (regroupé à l'image suivante). */
  render() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; renderNow(); });
  },
  renderNow: () => renderNow(),
  get me() { return getMe(); },
  views, widgets,
  /** Fonctions disponibles sur le serveur (GET /api/me → features). */
  features: {},
  /** Contexte de la vue courante (utile aux actions globales). */
  ctx: () => makeCtx(currentRoute()),
};

function uiFor(key) { if (!uiState.has(key)) uiState.set(key, {}); return uiState.get(key); }

/** Personnage actif du joueur dans la campagne (préférence, sinon son premier personnage actif). */
function activeCharacter(cid, cprefs) {
  const me = getMe();
  if (!cid || !me) return null;
  const q = store.use(`/api/campaigns/${cid}/characters`);
  const list = q.data?.items || [];
  // 3.2 (JO8) : un prétiré libre que le MJ garde pour les autres n'est pas « son » personnage (bandeau, alliés)
  const own = list.filter((c) => c.mine && !c.pregen?.free);
  return own.find((c) => c.id === cprefs?.activeCharacter) || own.find((c) => c.status === 'active') || null;
}

/** Construit le contexte passé à render(ctx), aux actions et aux modules. */
function makeCtx(r) {
  const me = getMe();
  const cid = r.name === 'campaign' ? r.cid : null;
  const camp = cid && me ? store.use(`/api/campaigns/${cid}`) : null;
  // 4.3 (cure du socle) : version de règles de la campagne (core/ruleset.js), posée par le noyau de campagne (shell.hooks.regles)
  shell.hooks.regles?.campagne(camp?.data?.settings, cid);
  // 2.6 (A14) : modules éteints et vocabulaire de la campagne ; s'ils changent, les données de la campagne sont relues
  if (setCampaignModules(camp?.data?.settings, cid)) { lusParAdresse.clear(); setTimeout(() => store.invalidate(`/api/campaigns/${cid}/`), 0); } // modules changés : rien de l'ancien état à prélire
  const cp = cid && me ? useCampaignPrefs(cid) : null;
  const character = cid ? activeCharacter(cid, cp?.prefs) : null;
  const view = resolveView(r);
  const ui = uiFor(`${cid || '-'}:${view?.id || '-'}`);
  const ctx = {
    route: r, cid, me, view,
    campaign: camp?.data || null,
    role: camp?.data?.role || null,
    features: app.features,
    campaignError: camp?.error || null,
    cprefs: cp?.prefs || null,
    character,
    prefs: userPrefs(),
    lang: getLang(),
    theme: currentTheme(),
    ui,
    /** Modifie l'état d'interface de la vue et redessine. */
    set(patch) { Object.assign(ui, patch); app.render(); },
    setPrefs: setUserPrefs,
    setCampaignPrefs: (patch) => cid && setCampaignPrefs(cid, patch),
    // outils
    t, th, term, termText, srdTerm, esc, cls, icon, emblem, fmtDate, fmtNum, fmtRel,
    /** Distances (J-08) selon la préférence du compte : ctx.dist(30) → « 30 ft » ou « 9 m » ; ctx.distText('80/320'). */
    dist, distText,
    /** Markdown sûr ; les liens [[entry:ID]] mènent à la fiche dans la campagne courante. */
    md: (text, o = {}) => md(text, { entryHref: cid ? (id) => href({ cid, view: 'wiki', id }) : null, linkLabel: t('ui.entryLink'), ...(cid ? mdRules(ctx) : {}), ...o }),
    api, store, use: store.use, go, href,
    toast, sheet, form, confirm, announce, pushUndo, play,
    render: app.render,
    /** Chemin d'API de la campagne courante : ctx.path('/entries?type=quest'). */
    path: (p = '') => `/api/campaigns/${cid}${p}`,
  };
  return ctx;
}
/** Liens vers les règles dans le Markdown : « [[srd:genre:id|libellé]] » et « [[Nom]] » d'une règle (views/_peek.js). */
function mdRules(ctx) {
  const resolve = shell.hooks.regles?.resolveur() || null;
  return {
    srdHref: (kind, id) => href({ cid: ctx.cid, view: 'regles', id: kind, rest: [id] }),
    refOf: resolve ? (label) => { const r = resolve(ctx, label); return r ? { ...r, href: href({ cid: ctx.cid, view: 'regles', id: r.kind, rest: [r.id] }) } : null; } : null,
  };
}

function resolveView(r) {
  const me = getMe();
  if (r.name === 'campaign') return views.get(r.view) || (shell.isSpace(r.view) ? views.get('dashboard') : null) || views.get('notfound');
  if (r.name === 'home') return me ? views.get('campaigns') : views.get('login');
  return views.get(r.name) || views.get('notfound');
}

/** Brouillons d'une personne (data-draft, core/actions.js) : effacés à la déconnexion et à l'expiration de session. */
function clearDraftsOf(userId) {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(`gdg.draft:${userId}:`)) localStorage.removeItem(k); } catch (e) { /* stockage indisponible */ }
}

let offlineStart = false; // démarrage sans réseau : écran d'attente au lieu de la connexion (la session reste valable)

function offlineHtml() {
  const n = api.queue.size();
  return `<div class="auth"><div class="card one" role="status" data-key="offline-start"><h1>${th('offline.title')}</h1>
    <p>${th('offline.text')}</p>${n ? `<p><b>${th('offline.pending', { n })}</b></p>` : ''}
    <p class="hint">${th('offline.auto')}</p><div class="row"><button type="button" class="btn primary" data-a="offline-retry">${icon('refresh')}<span>${th('offline.retry')}</span></button></div></div></div>`;
}
/** Nouvel essai de GET /api/me après un démarrage hors ligne ; vrai quand la session est retrouvée (ou absente). */
async function retryStart() {
  if (!offlineStart) return true;
  try {
    const res = await api.get('/api/me', { noAuthRedirect: true });
    offlineStart = false; acceptMe(res);
    await signedIn(res.user, { navigate: false });
  } catch (e) {
    if (e.code === 'offline' || e.status === 0) return false;
    offlineStart = false; setMe(null); // vraie absence de session : la connexion s'affiche
  }
  const r = currentRoute();
  if (r.name === 'campaign' && getMe()) api.events.connect(r.cid);
  renderNow();
  return true;
}

/** 4.0 (stabilité) : la coquille (#app) reste cachée jusqu'à son premier dessin, l'attente (#amorce, index.html) à côté :
 *  aucune de ses boîtes n'existe avant, donc aucune ne glisse quand la barre latérale ou l'en-tête arrivent. */
function reveler() {
  const root = document.getElementById('app');
  if (!root?.hasAttribute('data-amorce')) return;
  root.removeAttribute('data-amorce');
  document.getElementById('amorce')?.remove();
}

function renderNow(noTransition = false) {
  if (!booted) return;
  const r = currentRoute();
  if (offlineStart) {
    const main = document.getElementById('view');
    document.getElementById('app')?.classList.add('bare');
    reveler();
    morph(main, `<div class="view view-offline" data-view="offline" data-key="v-offline">${offlineHtml()}</div>`);
    return;
  }
  const me = getMe();
  // 2.7 (A4) : l'écran de connexion peut reprendre la main (page d'autorisation du connecteur Claude : retour à /authorize)
  if (r.name === 'login' && me && views.get('login')?.whenSignedIn?.(r)) return;
  // déjà connecté : l'écran de connexion mène où l'on voulait aller (#/login?next=…)
  if (r.name === 'login' && me) { const next = r.params.get('next'); go(next && next.startsWith('#/') && !next.startsWith('#/login') ? next : '#/', { replace: true }); return; }
  // QA joueur J-18 : l'appli installée s'ouvre sur #/ ; avec une seule campagne (ou la dernière ouverte), on va droit à
  // « Ce soir » comme après la connexion ; le choix des campagnes reste à #/campaigns
  if (r.name === 'home' && me) {
    const list = store.get('/api/campaigns')?.items;
    const last = ls.get('gdg.lastCampaign', null);
    const pick = Array.isArray(list) ? (list.find((c) => c.id === last) || seuleCampagne(list)) : null;
    if (pick) { go(href({ cid: pick.id }), { replace: true }); return; }
  }
  let view = resolveView(r);
  if (view?.auth !== false && !me) { go(`#/login${r.hash && r.name !== 'home' && r.name !== 'login' ? '?next=' + encodeURIComponent(r.hash) : ''}`, { replace: true }); return; }
  // 3.0 (UX13) : connecté, et l'écran demandé n'est pas public : le noyau de campagne d'abord (squelette d'ici là)
  if (me && !noyauOk && view?.auth !== false) {
    document.getElementById('app')?.classList.add('bare');
    reveler();
    morph(document.getElementById('view'), `<div class="view view-wait" data-view="wait" data-key="v-noyau">${noyauWaitHtml()}</div>`);
    if (!noyauErr) ensureNoyau().catch(() => {});
    return;
  }
  // 2.7 (A4) : double authentification obligatoire pour ce compte et pas encore activée → seulement l'écran d'activation
  if (me?.mfa?.mustEnroll && view?.auth !== false && view?.id !== 'double-auth' && views.has('double-auth')) { go('#/double-auth', { replace: true }); return; }
  if (view?.scope === 'campaign' && r.name !== 'campaign') view = views.get('notfound');
  // adresse d'un espace (#/c/<cid>/compagnie) : le dernier écran ouvert de cet espace (2.0) ; attend le rôle
  if (r.name === 'campaign' && !views.has(r.view) && shell.isSpace(r.view)) {
    const tr = store.track(() => makeCtx(r));
    deps = tr.deps; // le rôle et les préférences arrivent : on redessine
    const c = tr.result;
    // (premier écran de la visite : l'attente de l'amorce reste affichée, sans squelette qui sauterait)
    if (!c.campaign && !c.campaignError) { if (lastHash !== null) morph(document.getElementById('view'), `<div class="view" data-key="v-wait"><div class="card"><span class="skel" style="width:40%"></span><span class="skel"></span></div></div>`); return; }
    const to = shell.spaceLanding(c, r.view);
    go(href({ cid: r.cid, view: to && to !== 'dashboard' ? to : '' }), { replace: true });
    return;
  }

  // 4.0 (stabilité) : premier écran de la visite : ses données d'abord (plafond), puis un seul dessin
  if (lastHash === null && premier !== true) {
    if (!premier) premier = attendrePremierEcran(view).catch(() => {}).then(() => { premier = true; renderNow(); });
    return;
  }
  // 3.0 (VP11) : écran à la demande pas encore arrivé : le précédent reste affiché un court instant (PATIENCE), sans
  // squelette éclair ; loadView redessine dès que le morceau est là, sinon le squelette vient à la fin de la patience
  const mainEl = document.getElementById('view');
  if (view?.lazy && !view.loaded && lastViewId && lastViewId !== view.id && r.hash !== lastHash && !lazyLoads.get(view.id)?.error) {
    if (attente?.hash !== r.hash) {
      attente = { id: view.id, hash: r.hash, at: Date.now() };
      loadView(view.id).catch(() => {});
      setTimeout(() => app.render(), PATIENCE + 10);
    }
    if (Date.now() - attente.at < PATIENCE) { mainEl?.setAttribute('aria-busy', 'true'); return; }
  }
  // (la patience d'une adresse ne se rejoue pas : passé PATIENCE, le squelette, même au rendu suivant)
  if (attente && attente.hash !== r.hash) attente = null;
  mainEl?.removeAttribute('aria-busy');
  // changement d'écran : transition de vue sobre (amélioration progressive), jamais sous une feuille ouverte. Le rendu
  // se fait DANS la transition (état le plus récent) ; les rendus demandés pendant qu'elle se prépare y sont absorbés.
  // 3.0 (VP5) : aussi dans un même écran quand on suit une carte marquée data-vt (liste du wiki → entrée)
  // 3.2 (lot 9, VP44) : changer de campagne (ou entrer dans une campagne depuis le hall, ou en sortir) est un voyage :
  // l'écran se replie comme une carte puis la suivante s'ouvre (styles/voyage.css), même quand l'écran garde son nom
  const voyage = lastViewId !== null && r.hash !== lastHash && (r.cid || null) !== lastCid;
  const changing = lastViewId !== null && r.hash !== lastHash && (view.id !== lastViewId || heroPending() || voyage);
  if (vtPending && !noTransition) return;
  if (changing && !noTransition && typeof document.startViewTransition === 'function' && motionLevel() !== 'none' && !document.querySelector('dialog[open]') && document.visibilityState === 'visible') {
    document.documentElement.dataset.vt = motionLevel();
    if (voyage) document.documentElement.dataset.vtVoyage = '1';
    vtPending = true;
    // 3.0 (VP5) : transition nommée (carte → fiche, portrait qui vole) si l'on vient de suivre un lien marqué data-vt
    vtBefore();
    try {
      const vt = document.startViewTransition(() => { vtPending = false; renderNow(true); return vtAfter(() => renderNow(true)); });
      // le navigateur peut retirer le focus pendant la transition : on le rend au titre de l'écran à la fin
      // une transition abandonnée (rendu trop lent sur un appareil chargé : « DOM update timed out ») rejette ses
      // promesses : le rendu a quand même lieu, ce n'est pas une erreur de l'appli (rien dans la console)
      vt.ready?.catch?.(() => {});
      vt.updateCallbackDone?.catch?.(() => {});
      vt.finished.catch(() => {}).finally(() => {
        vtPending = false;
        vtDone();
        delete document.documentElement.dataset.vt;
        delete document.documentElement.dataset.vtVoyage;
        const el = focusAfter;
        if (el?.isConnected && (document.activeElement === document.body || !document.activeElement)) el.focus({ preventScroll: true });
      });
      return;
    } catch (e) { vtPending = false; vtDone(); delete document.documentElement.dataset.vtVoyage; }
  }
  renderView(r, view);
}

/** Rendu d'une vue (coquille, contenu, focus, onEnter) : partie synchrone de renderNow. */
function renderView(r, view) {
  const { result, deps: d } = store.track(() => {
    const ctx = makeCtx(r);
    // thème : préférences + personnage actif
    applyTheme(ctx.prefs, ctx.character);
    ctx.theme = currentTheme();
    if (view?.id !== lastViewId) {
      const prev = views.get(lastViewId);
      try { prev?.onLeave?.(ctx); } catch (e) { console.error(e); }
    }
    // cloche des notifications de l'en-tête (rendue ici pour que son badge suive le cache)
    try { ctx.bellHtml = ctx.cid && ctx.me && shell.hooks.bell ? shell.hooks.bell(ctx) : ''; } catch (e) { ctx.bellHtml = ''; }
    let html;
    if (ctx.campaignError && r.name === 'campaign') html = campaignErrorHtml(ctx);
    // écran d'un module éteint par le MJ (adresse gardée, lien ancien) : « module désactivé », et de quoi le rallumer pour le MJ
    else if (r.name === 'campaign' && ctx.campaign && !viewOn(view.id)) html = shell.hooks.moduleOff ? shell.hooks.moduleOff(ctx, view) : `<div class="card empty"><p>${th('mod.off.title')}</p></div>`;
    else {
      try { html = view.render(ctx); } catch (e) { console.error(e); html = `<div class="card"><p class="bad">${th('app.renderError')}</p><p class="small muted">${esc(e.message)}</p></div>`; }
    }
    return { ctx, html };
  });
  deps = d;
  retenirLues(r.hash, d);
  const { ctx, html } = result;
  const bare = view.layout === 'bare';
  const commit = () => {
    const skip = document.querySelector('.skip');
    if (skip && skip.textContent !== t('app.skip')) skip.textContent = t('app.skip');
    const root = document.getElementById('app');
    root.classList.toggle('bare', bare);
    // visible avant le dessin de la coquille : elle mesure son en-tête (core/shell.js placerEntete) ; aucune image entre-temps
    reveler();
    if (!bare) shell.render(ctx);
    const main = document.getElementById('view');
    // 4.0 (socle-v4, contrat § 1.2 : plus de décor derrière les titres) : le tableau d'en-tête de la 3.0 (VP18,
    // core/motion-tableau.js) n'est plus posé ; l'écran porte son espace (data-space) pour la feuille de l'apparence
    morph(main, `<div class="view view-${esc(view.id)}" data-view="${esc(view.id)}" data-key="v-${esc(view.id)}">${html}</div>`);
    document.title = `${titrePrefixe()}${ctx.campaign && view.id !== 'campaigns' ? ctx.campaign.name + ' · ' : ''}${t(view.title || 'app.name')} · ${app.features?.identity?.name || t('app.short')}`; // 3.2 (AD10) : nom de l'instance
    if (r.hash !== lastHash) {
      const first = lastHash === null;
      lastHash = r.hash;
      if (view.id !== lastViewId) { lazyEnter = null; try { view.onEnter?.(ctx); } catch (e) { console.error(e); } }
      // nouvel écran : le focus va sur son titre (le lecteur d'écran dit quelle page s'ouvre), sinon sur la zone principale.
      // Posé par programme : aucun cadre après une navigation au doigt (CSS [data-input]), visible au clavier.
      if (!first) {
        window.scrollTo(0, 0);
        const h1 = main.querySelector('h1');
        // 3.0 (UX3) : lien choisi dans une liste qui reste affichée (wiki maître-détail, [data-nav-keep]) : le focus y reste
        const keep = document.activeElement?.closest?.('[data-nav-keep]') && main.contains(document.activeElement) ? document.activeElement : null;
        if (keep) { /* focus gardé */ } else if (h1) { if (!h1.hasAttribute('tabindex')) h1.setAttribute('tabindex', '-1'); h1.focus({ preventScroll: true }); } else main.focus({ preventScroll: true });
        focusAfter = keep || h1 || main;
      }
      if (!bare && ctx.cid) shell.rememberView(ctx);
    } else if (lazyEnter === view.id && view.loaded) {
      // écran chargé à la demande pendant qu'il était affiché : son arrivée (onEnter), et le focus sur son titre
      lazyEnter = null;
      try { view.onEnter?.(ctx); } catch (e) { console.error(e); }
      const h1 = main.querySelector('h1');
      const a = document.activeElement;
      if (h1 && (!a || a === document.body || a === main)) { if (!h1.hasAttribute('tabindex')) h1.setAttribute('tabindex', '-1'); h1.focus({ preventScroll: true }); }
    }
    lastViewId = view.id;
    lastCid = r.cid || null;
    // après chaque rendu (brouillons remis dans les champs vides, etc.) : branché par core/actions.js
    try { app.onRendered?.(main); } catch (e) { console.error(e); }
    // première ouverture de la 2.0 : visite des nouveautés (trois écrans), une fois par compte
    if (!bare && ctx.cid && ctx.me) visite.peutEtre?.(ctx);
    // bulle du tutoriel en cours (views/_aide.js) : suit l'écran affiché
    try { shell.hooks.afterRender?.(ctx, { bare }); } catch (e) { console.error(e); }
    // 3.0 (VP5, VP6, VP18, VP41) : PV qui changent, listes réordonnées, indicateur d'onglet, plans d'en-tête
    motionAfterRender(main);
  };
  commit();
}

function campaignErrorHtml(ctx) {
  const e = ctx.campaignError;
  return `<div class="card empty"><p>${e.status === 404 ? th('app.campaignNotFound') : esc(e.message)}</p><a class="btn primary" href="#/campaigns">${th('nav.campaigns')}</a></div>`;
}

// ------------------------------------------------------------ démarrage
/** Appelé par main.js : options { mock } */
export async function boot({ viewsList = [], widgetsList = [], noyau = null } = {}) {
  api.setOwner(() => getMe()?.id || null);
  installMotion();
  for (const v of viewsList) registerView(v);
  for (const w of widgetsList) registerWidget(w);
  // 3.0 (UX13) : noyau de campagne chargé à part ; tout de suite si une session est probable (dernière visite connectée,
  // ou adresse d'un écran qui en demande une), en même temps que GET /api/me et le dictionnaire : pas de cascade
  if (typeof noyau === 'function') { noyauLoader = noyau; noyauOk = false; }
  const r0 = currentRoute();
  const v0 = resolveView(r0);
  if (!noyauOk && (ls.get(SESSION_HINT, false) || (r0.name !== 'home' && v0?.auth !== false))) ensureNoyau().catch(() => {});
  // 4.0 (poids-3) : écran public à la demande ouvert d'un lien (invitation, courriel, mot de passe oublié, écran de table) :
  // son morceau et sa feuille partent tout de suite, avec GET /api/me ; ses textes avec ceux du socle, dans la langue
  // choisie ; le premier affichage l'attend (3 s au plus), comme le noyau pour un écran de campagne : pas de squelette
  const publicDeDepart = v0?.lazy && !v0.loaded && v0.auth === false ? v0 : null;
  if (publicDeDepart) { publicDeDepart.load().catch(() => {}); preparerZone(publicDeDepart.id).catch(() => {}); annoncerTextes(publicDeDepart.id); }
  document.addEventListener('click', (ev) => {
    if (ev.target.closest?.('[data-a="noyau-retry"]')) { noyauErr = null; ensureNoyau().catch(() => {}); app.render(); }
  });
  if (!views.has('notfound')) registerView({ id: 'notfound', scope: 'global', title: 'app.notFound', render: (c) => `<div class="card empty"><p>${c.th('app.notFound')}</p><a class="btn primary" href="#/">${c.th('nav.home')}</a></div>` });

  // 4.0.1 : apparence remise sur Atlas sur cet appareil, une fois (core/prefs.js), avant de la lire
  remiseAppareil();
  // préférences de l'appareil (avant la connexion) : thème, langue, affichage
  const device = ls.get('gdg.device', {}) || {};
  applyDisplay(device);
  applyAmbient();
  applyTheme({ theme: device.theme || 'auto', look: device.look || undefined });

  // session existante ? (demandée tout de suite, en même temps que le dictionnaire : pas de cascade)
  // 3.0 (VP11) : dès la réponse, la campagne affichée part aussi (en même temps que le noyau)
  const meP = api.get('/api/me', { noAuthRedirect: true }).then((res) => { acceptMe(res); prefetchCampaign(currentRoute()); return { res }; }, (err) => ({ err }));
  // la langue de l'appareil d'abord (dictionnaire chargé avant le premier affichage)
  const firstLang = ls.get('gdg.lang', null) || detectLang();
  // 3.0 (UX13) : la feuille du thème de l'appareil arrive en même temps (au plus 4 s d'attente : sinon le thème par défaut)
  const themeP = Promise.race([themeReady(), new Promise((ok) => setTimeout(ok, 4000))]);
  try { await loadLang(firstLang); } catch (e) { try { await loadLang('fr'); } catch (e2) { /* hors ligne sans cache */ } }
  setLang(firstLang);
  // en échec (prélecture) : rien de retenu, le premier affichage réessaie et montre « Réessayer » s'il le faut
  const departP = publicDeDepart ? loadView(publicDeDepart.id, { prelecture: true }).catch(() => {}) : null;
  await themeP;

  api.onUnauthorized(() => {
    if (!getMe()) return;
    ls.del(SESSION_HINT); ls.del('gdg.citation');
    clearDraftsOf(getMe().id); // session expirée : pas de saisie en clair laissée sur un appareil partagé
    api.offline.forget(); // 3.2 (UX10) : ni les copies de lecture hors ligne
    setMe(null); store.clear(); api.events.disconnect();
    const r = currentRoute();
    if (r.name !== 'login' && r.name !== 'invite') go(`#/login?next=${encodeURIComponent(r.hash)}`, { replace: true });
    toast(t('auth.expired'), { type: 'warn' });
  });
  // 2.7 (A4) : l'administrateur a rendu la double authentification obligatoire pendant que la session était ouverte
  api.onMfaRequired(() => {
    const me = getMe();
    if (!me || me.mfa?.mustEnroll) return;
    setMe({ ...me, mfa: { ...(me.mfa || {}), mustEnroll: true, required: true } });
    api.events.disconnect();
    go('#/double-auth', { replace: true });
  });
  api.onQueueError((q, e) => toast(t('sync.replayFailed', { msg: e.message }), { type: 'error' }));
  // 3.2 (UX10) : une modification hors ligne d'une entrée changée entre-temps : les deux versions attendent un choix
  api.onConflict((c) => toast(t('nc.q.conflictToast', { what: c.title || t('nc.q.kind') }), { type: 'warn', action: { label: t('nc.q.see'), run: () => import('./file-envoi.js').then((m) => m.ouvrirFile()).catch(() => {}) } }));
  api.events.on((evt) => store.onEvent(evt));
  api.sync.on(() => shell.renderSync());

  store.onChange((key) => { if (key === '*' || deps.has(key)) app.render(); });
  // écran chargé à la demande : le morceau part dès que le doigt (ou la souris) se pose sur un lien qui y mène
  document.addEventListener('pointerdown', (ev) => {
    const a = ev.target.closest?.('a[href^="#/"]');
    if (!a) return;
    const m = /^#\/c\/[^/?]+\/([^/?]+)/.exec(a.getAttribute('href'));
    const v = m && views.get(m[1]);
    if (v?.lazy && !v.loaded) loadView(v.id).catch(() => {});
  }, { passive: true, capture: true });
  onRoute((r) => {
    if (r.name === 'campaign' && getMe()) { api.events.connect(r.cid); ls.set('gdg.lastCampaign', r.cid); }
    app.render();
  });
  onLang(() => { ls.set('gdg.lang', getLang()); app.render(); });
  onPrefs(() => {
    const p = userPrefs();
    // (4.3, cure du socle : l'inclinaison de la lumière, syncTilt, suit les préférences depuis le noyau de campagne, src/noyau.js)
    applyDisplay(p); setSoundEnabled(p.sounds); setVibrate(p.gestureVibrate); setTermsStyle(p.termsStyle); setUnits(p.units);
    app.render();
  });

  // session existante ?
  try {
    const { res, err } = await meP;
    if (err) throw err;
    await signedIn(res.user, { navigate: false });
  } catch (e) {
    setMe(null);
    if (!(e.code === 'offline' || e.status === 0)) { ls.del(SESSION_HINT); ls.del('gdg.citation'); }
    // pas de réseau (et non « pas de session ») : on n'envoie pas vers la connexion, on attend le réseau
    if (e.code === 'offline' || e.status === 0) {
      offlineStart = true;
      window.addEventListener('online', () => retryStart());
      document.addEventListener('click', (ev) => { if (ev.target.closest?.('[data-a="offline-retry"]')) retryStart(); });
      const tick = setInterval(async () => { if (await retryStart()) clearInterval(tick); }, 15000);
    }
  }
  // connecté : le noyau avant le premier écran (déjà demandé plus haut ; ici on attend seulement qu'il soit là)
  if (getMe() && !noyauOk) { try { await ensureNoyau(); } catch (e) { /* message et « Réessayer » à l'écran */ } }
  if (departP) await Promise.race([departP, new Promise((ok) => setTimeout(ok, 3000))]);
  booted = true;
  const r = currentRoute();
  if (r.name === 'campaign' && getMe()) api.events.connect(r.cid);
  renderNow();
  // 4.0 (stabilité) : « prêt » une fois le premier écran dessiné (il peut attendre ses données, attendrePremierEcran)
  const pret = () => document.body.classList.add('ready');
  if (premier && premier !== true) premier.then(pret); else pret();
  if (!getMe()) prefetchNoyau();
}

/** 3.0 (VP11) : session confirmée au démarrage : la campagne affichée, ses personnages et les préférences du membre partent
 *  tout de suite, pendant que le noyau arrive (l'écran s'affiche alors d'un coup, sans seconde attente). */
function prefetchCampaign(r) {
  const list = store.get('/api/campaigns')?.items;
  const last = ls.get('gdg.lastCampaign', null);
  const cid = r.name === 'campaign' ? r.cid : r.name === 'home' && Array.isArray(list) ? (list.find((c) => c.id === last) || seuleCampagne(list))?.id : null;
  if (!cid || !/^[\w-]{4,40}$/.test(cid)) return;
  for (const k of [`/api/campaigns/${cid}`, `/api/campaigns/${cid}/characters`]) store.fetch(k).catch(() => {});
  useCampaignPrefs(cid);
}

/**
 * La campagne où entrer tout droit : la seule vraie campagne du compte (3.2, UX7 : sa campagne d'essai ne compte pas),
 * ou la campagne d'essai si c'est tout ce qu'il a ; sinon null (choix dans le hall).
 */
function seuleCampagne(list) {
  const vraies = list.filter((c) => !c.settings?.bac);
  return vraies.length === 1 ? vraies[0] : !vraies.length && list.length === 1 ? list[0] : null;
}

/** Réponse de GET /api/me : { user, campaigns, features }. */
export function acceptMe(res) {
  if (Array.isArray(res?.campaigns)) store.set('/api/campaigns', { items: res.campaigns });
  if (res?.features) app.features = res.features;
}

/** Après connexion ou inscription : mémorise l'utilisateur, applique ses préférences, navigue. */
export async function signedIn(user, { navigate = true, next = null, campaignId = null } = {}) {
  setMe(user);
  ls.set(SESSION_HINT, true);
  // 3.2 (UX10) : le service worker garde les lectures de ce compte (et seulement les siennes) pour le hors ligne
  if (user?.id) api.offline.owner(user.id);
  // la langue du compte s'applique, sauf si on vient d'en choisir une sur l'écran de connexion : on l'enregistre alors
  if (ls.get('gdg.langPicked', false)) {
    ls.del('gdg.langPicked');
    if (user?.lang !== getLang()) { user.lang = getLang(); api.patch('/api/me', { lang: getLang() }, { label: 'prefs' }).catch(() => {}); }
  } else if (user?.lang) setLang(user.lang);
  const p = userPrefs();
  applyDisplay(p); setSoundEnabled(p.sounds); setVibrate(p.gestureVibrate); setTermsStyle(p.termsStyle); setUnits(p.units); applyTheme(p);
  // 3.0 (UX13) : le noyau de campagne (souvent déjà là : préchargé pendant la saisie) avant d'aller à la campagne
  try { await Promise.all([ensureNoyau(), Promise.race([themeReady(), new Promise((ok) => setTimeout(ok, 4000))])]); } catch (e) { /* « Réessayer » à l'écran */ }
  if (!navigate) return;
  if (next && next.startsWith('#/') && !next.startsWith('#/login')) { go(next, { replace: true }); return; }
  if (campaignId) { go(href({ cid: campaignId }), { replace: true }); return; }
  try {
    const list = (await store.fetch('/api/campaigns'))?.items || [];
    const pick = seuleCampagne(list);
    go(pick ? href({ cid: pick.id }) : '#/campaigns', { replace: true });
  } catch (e) { go('#/campaigns', { replace: true }); }
}

/** Déconnexion. */
export async function signOut() {
  const me = getMe();
  const pending = api.queue.size();
  if (pending) {
    // appareil partagé : les saisies non envoyées ne doivent ni rester en clair ni partir sous le compte suivant
    if (!(await confirm(t('sync.logoutPending', { n: pending }), { danger: true, ok: t('auth.logout') }))) return;
  }
  if (me) api.queue.clearFor(me.id);
  if (me) clearDraftsOf(me.id);
  await api.offline.forget(); // 3.2 (UX10) : aucune copie de lecture ne reste après la déconnexion
  ls.del(SESSION_HINT); ls.del('gdg.citation'); // 3.2 (VP44) : la citation montrée au chargement part avec la session
  try { await api.post('/api/auth/logout', {}, { queue: false }); } catch (e) { /* hors ligne : on oublie quand même la session locale */ }
  setMe(null); store.clear(); api.events.disconnect();
  go('#/login', { replace: true });
}

export { themeInfo, announce, play, cls };

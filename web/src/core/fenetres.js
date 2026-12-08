/* Seconde fenêtre synchronisée (3.0, lot 3, UX17 ; chantier gestes-panneaux). Toutes les fenêtres (et le panneau latéral)
   du même navigateur partagent la session (même cookie) et se tiennent à jour par BroadcastChannel (« gdg ») en plus du
   temps réel du serveur, qui continue d'arriver dans chacune :
   - campagne : changer de campagne dans une fenêtre y emmène les autres (même écran, sans l'entrée propre à l'ancienne) ;
   - réglages du compte (thème, taille du texte, animations…) : relus dans les autres fenêtres ; ambiance de nuit
     (réglage de l'appareil, localStorage) : par l'événement « storage » du navigateur ;
   - sélection : toucher un élément marqué data-sel (« combattant:<id> » : ligne du combat, jeton de la carte qui le
     représente) le met en évidence dans les autres fenêtres (carte sur un écran, combat sur l'autre).
   Un message reçu ne fait qu'un changement local : jamais d'écriture envoyée au serveur en réponse, jamais de message
   renvoyé (pas d'écho, pas de double geste). Logique pure (forme des messages, adresse suivie) : shared/panneau.js. */
import { route, go, onRoute } from './router.js';
import { getMe, setMe, userPrefs, onPrefs } from './prefs.js';
import { applyAmbient } from './theme.js';
import { TAB } from './api.js';
import { app } from './app.js';
import { onAfterRender } from './motion.js';
import { CANAL, message, messageValide, adresseSuivie } from '../../../shared/panneau.js';

/** Cette page est-elle le contenu du panneau latéral d'une autre (adresse « ?panneau=1 ») ? */
export const enPanneau = () => typeof location !== 'undefined' && /[?&]panneau=1(&|$)/.test(location.search);

let canal = null;
let selection = null; // { sel, at }
let suivi = null; // campagne rejointe à la demande d'une autre fenêtre (on ne la rediffuse pas)
let appliquant = false;
const recus = []; // pour les tests et le diagnostic : derniers messages reçus

/** Envoie un message aux autres fenêtres (rien si le navigateur n'a pas BroadcastChannel). */
export function diffuser(t, o = {}) {
  try { canal?.postMessage(message(TAB, t, o)); } catch (e) { /* fenêtre en cours de fermeture */ }
}

/** Adresse d'une nouvelle fenêtre de l'appli sur hash (mêmes paramètres de page, sans « panneau »). */
export function adresseFenetre(hash) {
  const p = new URLSearchParams(location.search);
  p.delete('panneau');
  if (p.get('mock') === 'reset') p.set('mock', '1');
  const q = p.toString();
  return `${location.pathname}${q ? '?' + q : ''}${String(hash || route().hash).startsWith('#') ? hash || route().hash : '#' + hash}`;
}
/** « Ouvrir dans une autre fenêtre » : une fenêtre de l'appli sur cet écran (même session). Rend vrai si elle s'est ouverte. */
export function ouvrirFenetre(hash = route().hash) {
  const w = Math.min(1280, Math.max(720, Math.round((screen?.availWidth || 1280) * 0.6)));
  const h = Math.min(960, Math.max(560, Math.round((screen?.availHeight || 900) * 0.85)));
  let win = null;
  try { win = window.open(adresseFenetre(hash), '_blank', `popup=yes,width=${w},height=${h}`); } catch (e) { win = null; }
  return !!win;
}

function marquerSelection() {
  if (typeof document === 'undefined') return;
  for (const el of document.querySelectorAll('[data-gp-sel]')) if (el.dataset.sel !== selection?.sel) el.removeAttribute('data-gp-sel');
  if (!selection) return;
  if (Date.now() - selection.at > 8000) { selection = null; return; }
  let els = [];
  try { els = [...document.querySelectorAll(`[data-sel="${CSS.escape(selection.sel)}"]`)]; } catch (e) { els = []; }
  for (const el of els) if (!el.hasAttribute('data-gp-sel')) el.setAttribute('data-gp-sel', '');
}

function recevoir(raw) {
  const m = messageValide(raw, TAB);
  if (!m) return;
  recus.push({ ...m, at: Date.now() });
  if (recus.length > 20) recus.shift();
  if (m.t === 'campagne') {
    // le panneau latéral suit sa fenêtre, pas les autres (c'est elle qui choisit ses onglets)
    if (enPanneau()) return;
    const to = adresseSuivie(route(), m.cid);
    if (to) { suivi = m.cid; go(to); }
    return;
  }
  if (m.t === 'prefs') {
    // la copie locale des réglages (même stockage pour toutes les fenêtres) est plus récente : on la relit. Le stockage
    // local passe d'une fenêtre à l'autre un peu après le message (processus distincts) : on attend qu'il soit à jour
    // (au plus une seconde), sinon on relirait l'ancienne valeur et le changement serait perdu jusqu'au suivant.
    const appliquer = () => {
      const me = getMe();
      if (!me) return;
      appliquant = true;
      try { setMe({ ...me }); } finally { appliquant = false; }
    };
    let essais = 0;
    const attendre = () => {
      if ((Number(userPrefs()._at) || 0) >= m.at || ++essais > 20) appliquer();
      else setTimeout(attendre, 50);
    };
    attendre();
    return;
  }
  if (m.t === 'selection') {
    if (m.cid && m.cid !== route().cid) return;
    selection = m.sel ? { sel: m.sel, at: Date.now() } : null;
    marquerSelection();
    if (selection) setTimeout(() => { if (selection && Date.now() - selection.at > 8000) { selection = null; marquerSelection(); } }, 8100);
  }
}

let installe = false;
/** Écoutes uniques (appelé par le noyau de campagne, dans chaque fenêtre et dans le panneau). */
export function installFenetres() {
  if (installe || typeof window === 'undefined') return;
  installe = true;
  if (typeof BroadcastChannel === 'function') {
    canal = new BroadcastChannel(CANAL);
    canal.onmessage = (e) => recevoir(e.data);
  }
  let cid = route().name === 'campaign' ? route().cid : null;
  onRoute((r) => {
    if (r.name !== 'campaign' || r.cid === cid) return;
    cid = r.cid;
    if (suivi === r.cid) { suivi = null; return; }
    if (!enPanneau()) diffuser('campagne', { cid: r.cid });
  });
  let at = Number(userPrefs()._at) || 0;
  onPrefs(() => {
    const n = Number(userPrefs()._at) || 0;
    if (n <= at) return;
    at = n;
    if (!appliquant && getMe()) diffuser('prefs', { at: n });
  });
  // ambiance de nuit : réglage de l'appareil, gardé dans localStorage ; les autres fenêtres le voient changer
  window.addEventListener('storage', (e) => { if (e.key === 'gdg.ambient') { applyAmbient(); app.render(); } });
  document.addEventListener('click', (e) => {
    const el = e.target instanceof Element ? e.target.closest('[data-sel]') : null;
    if (el) diffuser('selection', { sel: el.dataset.sel, cid: route().cid || null });
  }, true);
  onAfterRender(() => marquerSelection());
}

/** Pour les tests de bout en bout : canal ouvert, derniers messages reçus, sélection affichée. */
export const etatFenetres = () => ({ canal: !!canal, tab: TAB, recus: recus.slice(), selection: selection?.sel || null, panneau: enPanneau() });

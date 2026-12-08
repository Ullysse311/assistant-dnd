/* Panneau latéral épinglé (3.0, lot 3, UX17 ; chantier gestes-panneaux). Au PC (≥ 1180 px), une page du wiki (un PNJ…),
   une fiche de personnage ou une règle s'ouvre à côté de l'écran courant : « Ouvrir à côté » (menu contextuel, aperçu
   d'une règle), Maj+clic ou Maj+Entrée sur un lien, Maj+Entrée dans la palette (UX1 : ouvrirPanneau exporté ici).
   Plusieurs onglets, largeur réglable (poignée à la souris ou au clavier), fermé par Échap ; état gardé dans les
   préférences du compte (`panneau`, nettoyée par le serveur : shared/panneau.js cleanPanneau).

   Le contenu est l'appli elle-même, dans un cadre (iframe) de la même origine ouvert sur l'écran visé (« ?panneau=1 » :
   sans barres de navigation). Il est donc exactement ce que la route du serveur renvoie à cette personne (mêmes droits,
   même rendu qu'au téléphone pour la largeur du panneau, gestes et temps réel compris). Le cadre parle à sa fenêtre par
   postMessage (même origine vérifiée) : titre de l'écran, Échap, « Ouvrir à côté » demandé depuis le panneau.
   Plus étroit que 1180 px : ouvrirPanneau mène simplement à l'écran visé. */
import { t } from './i18n.js';
import { esc } from './util.js';
import { icon } from './icons.js';
import { topSheet, announce } from './dom.js';
import { route, go, onRoute } from './router.js';
import { store } from './store.js';
import { userPrefs, setUserPrefs, onPrefs, getMe } from './prefs.js';
import { onAfterRender, motionOn, curve } from './motion.js';
import { enPanneau, adresseFenetre, ouvrirFenetre } from './fenetres.js';
import { gpIcon } from './gestes.js';
import { PANNEAU, cible, cleOnglet, adresseDe, cleanPanneau, ajouterOnglet, fermerOnglet, ongletsDe, largeurPour, cibleDeLien } from '../../../shared/panneau.js';

const ID = 'panneau-gp';
const ORIGINE = () => location.origin;
/** Le panneau peut-il s'ouvrir ici (écran assez large, pas déjà dans un panneau) ? */
export const peutOuvrirPanneau = () => typeof innerWidth === 'number' && innerWidth >= PANNEAU.ecranMin;

let etat = null; // état du panneau (préférence du compte, nettoyée)
const titres = new Map(); // clé d'onglet → titre lu dans le cadre
const adresses = new Map(); // clé d'onglet → adresse courante du cadre (on peut y naviguer)
let retourFocus = null;
const lire = () => cleanPanneau(userPrefs().panneau);
function sauver() { setUserPrefs({ panneau: etat }); }

/**
 * Ouvre une cible dans le panneau latéral (onglet ajouté, ou remis en avant, et activé). o : { type: 'entry'|'npc'|
 * 'character'|'rule', id } (règle : id « genre:id », ou { type: 'rule', kind, id }). Rend vrai si le panneau l'affiche ;
 * faux si l'écran est trop étroit (on va alors simplement à l'écran visé) ou la cible invalide.
 */
export async function ouvrirPanneau(o, { cid = route().cid } = {}) {
  installPanneau();
  const c = cible(o);
  if (!c || !cid) return false;
  // depuis le panneau lui-même : c'est la fenêtre qui l'accueille qui ajoute l'onglet
  if (enPanneau() && window.parent !== window) { window.parent.postMessage({ gdgPanneau: 'ouvrir', cible: c, cid }, ORIGINE()); return true; }
  if (!peutOuvrirPanneau()) { const h = adresseDe(c, cid); if (h) go(h); return false; }
  if (!retourFocus || !document.getElementById(ID)?.contains(document.activeElement)) retourFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  etat = ajouterOnglet(etat || lire(), cid, c);
  sauver();
  rendre({ focus: true });
  announce(t('pn.opened', { name: titreDe(etat.onglets.find((x) => cleOnglet(x) === etat.actif)) }));
  return true;
}
/** Ferme le panneau (les onglets restent dans les préférences pour la prochaine ouverture). */
export function fermerPanneau() {
  if (!etat?.ouvert) return;
  etat = { ...etat, ouvert: false };
  sauver();
  rendre();
  const f = retourFocus;
  retourFocus = null;
  (f?.isConnected ? f : document.getElementById('view'))?.focus?.({ preventScroll: true });
  announce(t('pn.closed'));
}
/** État courant (tests, palette) : { ouvert, largeur, onglets: [{ cid, type, id, titre }], actif }. */
export function etatPanneau() {
  const s = etat || lire();
  return { ...s, onglets: s.onglets.map((o) => ({ ...o, titre: titreDe(o) })) };
}

/** Titre d'un onglet : lu dans le cadre, sinon ce que le cache connaît déjà, sinon le genre de la cible. */
function titreDe(o) {
  if (!o) return '';
  const k = cleOnglet(o);
  if (titres.get(k)) return titres.get(k);
  if (o.type === 'entry') { const e = store.get(`/api/campaigns/${o.cid}/entries/${o.id}`); if (e?.title) return e.title; }
  if (o.type === 'character') { const c = (store.get(`/api/campaigns/${o.cid}/characters`)?.items || []).find((x) => x.id === o.id); if (c?.name) return c.name; }
  return t('pn.kind.' + o.type);
}

// ------------------------------------------------------------ rendu
function aside() {
  let el = document.getElementById(ID);
  if (el) return el;
  el = document.createElement('aside');
  el.id = ID;
  el.className = 'gp-panneau';
  el.setAttribute('aria-label', t('pn.label'));
  el.innerHTML = `<div class="gp-pn-poignee" role="separator" tabindex="0" aria-orientation="vertical" aria-controls="${ID}"></div>
    <div class="gp-pn-h"><div class="gp-pn-onglets" role="tablist"></div><div class="gp-pn-outils"></div></div>
    <iframe class="gp-pn-cadre" id="gp-pn-cadre" role="tabpanel"></iframe>`;
  document.body.appendChild(el);
  brancher(el);
  return el;
}
function cadreAdresse(hash) {
  const p = new URLSearchParams(location.search);
  p.set('panneau', '1');
  if (p.get('mock') === 'reset') p.set('mock', '1');
  return `${location.pathname}?${p.toString()}${hash}`;
}
/** Dessine le panneau selon l'état (onglets de la campagne affichée seulement). */
function rendre({ focus = false } = {}) {
  if (!etat) etat = lire();
  const cid = route().name === 'campaign' ? route().cid : null;
  const { list, actif } = cid ? ongletsDe(etat, cid) : { list: [], actif: null };
  const ouvert = !!(etat.ouvert && list.length && getMe());
  const root = document.documentElement;
  if (!ouvert) {
    root.classList.remove('gp-pn-ouvert');
    const el = document.getElementById(ID);
    if (el) el.hidden = true;
    return;
  }
  const el = aside();
  el.hidden = false;
  root.classList.add('gp-pn-ouvert');
  root.style.setProperty('--gp-l', `${largeurPour(etat.largeur, innerWidth)}px`);
  const poignee = el.querySelector('.gp-pn-poignee');
  poignee.setAttribute('aria-label', t('pn.resize'));
  poignee.setAttribute('aria-valuemin', String(PANNEAU.largeurMin));
  poignee.setAttribute('aria-valuemax', String(largeurPour(PANNEAU.largeurMax, innerWidth)));
  poignee.setAttribute('aria-valuenow', String(largeurPour(etat.largeur, innerWidth)));
  const tabs = el.querySelector('.gp-pn-onglets');
  tabs.setAttribute('aria-label', t('pn.tabs'));
  const ka = actif ? cleOnglet(actif) : '';
  tabs.innerHTML = list.map((o, i) => {
    const k = cleOnglet(o);
    const on = k === ka;
    const nom = titreDe(o);
    return `<div class="gp-pn-o${on ? ' on' : ''}" data-k="${esc(k)}"><button type="button" role="tab" class="gp-pn-t" id="gp-pn-t${i}" aria-selected="${on}" aria-controls="gp-pn-cadre" tabindex="${on ? 0 : -1}" data-k="${esc(k)}" title="${esc(nom)}">${icon(o.type === 'character' ? 'user' : o.type === 'rule' ? 'book' : 'note')}<span>${esc(nom)}</span></button><button type="button" class="iconbtn sm gp-pn-x" data-x="${esc(k)}" aria-label="${esc(t('pn.closeTab', { name: nom }))}" title="${esc(t('pn.closeTab', { name: nom }))}">${icon('x')}</button></div>`;
  }).join('');
  el.querySelector('.gp-pn-outils').innerHTML = `<button type="button" class="iconbtn sm" data-pn="grand" aria-label="${esc(t('pn.full'))}" title="${esc(t('pn.full'))}">${icon('right')}</button>`
    + `<button type="button" class="iconbtn sm" data-pn="fenetre" aria-label="${esc(t('gp.menu.window'))}" title="${esc(t('gp.menu.window'))}">${gpIcon('fenetre')}</button>`
    + `<button type="button" class="iconbtn sm" data-pn="fermer" aria-label="${esc(t('pn.close'))}" title="${esc(t('pn.close'))}">${icon('x')}</button>`;
  const cadre = el.querySelector('iframe');
  cadre.title = t('pn.frame', { name: titreDe(actif) });
  cadre.setAttribute('aria-labelledby', `gp-pn-t${list.indexOf(actif)}`);
  const voulu = adresses.get(ka) || adresseDe(actif, actif.cid);
  if (cadre.dataset.k !== ka) {
    cadre.dataset.k = ka;
    // même appli déjà chargée dans le cadre : on change seulement son adresse (instantané, son cache est gardé)
    let fait = false;
    try { if (cadre.contentWindow && cadre.contentWindow.location.pathname === location.pathname && cadre.contentWindow.__gdgPanneauPret) { cadre.contentWindow.location.hash = voulu; fait = true; } } catch (e) { fait = false; }
    if (!fait) { cadre.classList.add('gp-pn-charge'); cadre.src = cadreAdresse(voulu); }
  }
  if (focus) el.querySelector('.gp-pn-t[aria-selected="true"]')?.focus({ preventScroll: true });
}

function brancher(el) {
  el.addEventListener('click', (e) => {
    const x = e.target.closest('[data-x]');
    if (x) { e.preventDefault(); fermerOngletK(x.dataset.x); return; }
    const tab = e.target.closest('.gp-pn-t');
    if (tab) { e.preventDefault(); activer(tab.dataset.k, true); return; }
    const b = e.target.closest('[data-pn]');
    if (!b) return;
    e.preventDefault();
    const o = (etat?.onglets || []).find((y) => cleOnglet(y) === etat.actif);
    const h = o ? adresses.get(cleOnglet(o)) || adresseDe(o, o.cid) : null;
    if (b.dataset.pn === 'fermer') fermerPanneau();
    else if (b.dataset.pn === 'grand' && h) { fermerOngletK(cleOnglet(o)); go(h); }
    else if (b.dataset.pn === 'fenetre' && h) ouvrirFenetre(h);
  });
  // onglets : flèches gauche / droite, Début, Fin (role=tablist) ; Suppr ferme l'onglet
  el.querySelector('.gp-pn-onglets').addEventListener('keydown', (e) => {
    const list = [...el.querySelectorAll('.gp-pn-t')];
    const i = list.indexOf(document.activeElement);
    if (i < 0) return;
    let j = null;
    if (e.key === 'ArrowRight') j = (i + 1) % list.length;
    else if (e.key === 'ArrowLeft') j = (i - 1 + list.length) % list.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = list.length - 1;
    else if (e.key === 'Delete') { e.preventDefault(); fermerOngletK(list[i].dataset.k); return; }
    if (j === null) return;
    e.preventDefault();
    activer(list[j].dataset.k, true);
  });
  // largeur : glisser la poignée (souris, doigt, stylet) ou flèches du clavier (Maj : par grands pas), Début et Fin
  const poignee = el.querySelector('.gp-pn-poignee');
  let drag = null;
  poignee.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    e.preventDefault();
    drag = { id: e.pointerId };
    try { poignee.setPointerCapture(e.pointerId); } catch (err) { /* */ }
    document.documentElement.classList.add('gp-pn-taille');
  });
  poignee.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const l = largeurPour(innerWidth - e.clientX, innerWidth);
    document.documentElement.style.setProperty('--gp-l', `${l}px`);
    poignee.setAttribute('aria-valuenow', String(l));
    drag.l = l;
  });
  const fin = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const l = drag.l;
    drag = null;
    document.documentElement.classList.remove('gp-pn-taille');
    if (l) { etat = { ...etat, largeur: l }; sauver(); }
  };
  poignee.addEventListener('pointerup', fin);
  poignee.addEventListener('pointercancel', fin);
  poignee.addEventListener('keydown', (e) => {
    const cur = largeurPour(etat.largeur, innerWidth);
    const pas = e.shiftKey ? 64 : 16;
    let l = null;
    // la poignée est à gauche du panneau : flèche gauche = plus large
    if (e.key === 'ArrowLeft') l = cur + pas;
    else if (e.key === 'ArrowRight') l = cur - pas;
    else if (e.key === 'Home') l = PANNEAU.largeurMin;
    else if (e.key === 'End') l = PANNEAU.largeurMax;
    if (l === null) return;
    e.preventDefault();
    etat = { ...etat, largeur: largeurPour(l, innerWidth) };
    sauver();
    rendre();
  });
}
function activer(k, focus) {
  if (!etat || etat.actif === k) { if (focus) document.querySelector(`#${ID} .gp-pn-t[data-k="${CSS.escape(k)}"]`)?.focus(); return; }
  etat = cleanPanneau({ ...etat, actif: k });
  sauver();
  rendre({ focus });
}
function fermerOngletK(k) {
  titres.delete(k); adresses.delete(k);
  const avant = etat;
  etat = fermerOnglet(etat || lire(), k);
  sauver();
  rendre({ focus: true });
  if (avant?.ouvert && !etat.ouvert) { const f = retourFocus; retourFocus = null; (f?.isConnected ? f : document.getElementById('view'))?.focus?.({ preventScroll: true }); }
}

// ------------------------------------------------------------ messages du cadre
function recevoirCadre(e) {
  if (e.origin !== ORIGINE() || !e.data || typeof e.data !== 'object' || typeof e.data.gdgPanneau !== 'string') return;
  const cadre = document.querySelector(`#${ID} iframe`);
  if (!cadre || e.source !== cadre.contentWindow) return;
  const d = e.data;
  const k = cadre.dataset.k;
  if (d.gdgPanneau === 'titre') cadre.classList.remove('gp-pn-charge');
  if (d.gdgPanneau === 'titre' && k) {
    const titre = String(d.titre || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (titre) titres.set(k, titre);
    if (typeof d.hash === 'string' && d.hash.startsWith('#/c/')) adresses.set(k, d.hash);
    const b = document.querySelector(`#${ID} .gp-pn-t[data-k="${CSS.escape(k)}"]`);
    if (b && titre && b.textContent !== titre) { b.querySelector('span').textContent = titre; b.title = titre; b.nextElementSibling?.setAttribute('aria-label', t('pn.closeTab', { name: titre })); cadre.title = t('pn.frame', { name: titre }); }
  } else if (d.gdgPanneau === 'echap') {
    fermerPanneau();
  } else if (d.gdgPanneau === 'ouvrir') {
    const c = cible(d.cible);
    if (c) ouvrirPanneau(c, { cid: typeof d.cid === 'string' ? d.cid : route().cid });
  }
}

// ------------------------------------------------------------ dans le cadre (adresse « ?panneau=1 »)
function installEnfant() {
  document.documentElement.classList.add('gp-enfant');
  window.__gdgPanneauPret = true;
  const parentOk = () => window.parent !== window;
  const dire = (msg) => { if (parentOk()) { try { window.parent.postMessage(msg, ORIGINE()); } catch (e) { /* */ } } };
  let dernier = '';
  onAfterRender(() => {
    // le détail ouvert dans l'écran (une règle du compendium) avant le titre de l'écran
    const h = document.querySelector('#view #ou-det-h') || document.querySelector('#view h1');
    const titre = (h?.textContent || document.title || '').replace(/\s+/g, ' ').trim();
    const sig = `${titre}|${location.hash}`;
    if (sig === dernier) return;
    dernier = sig;
    dire({ gdgPanneau: 'titre', titre, hash: location.hash });
  });
  // Échap sans rien d'ouvert dans le panneau (feuille, aperçu, menu, champ) : la fenêtre ferme le panneau
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || topSheet() || document.querySelector('.gp-menu, .peek:not([hidden])')) return;
    const a = document.activeElement;
    if (a && (['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName) || a.isContentEditable)) return;
    dire({ gdgPanneau: 'echap' });
  });
}

// ------------------------------------------------------------ installation
let installe = false;
/** Écoutes uniques (appelé au premier besoin : préférence « ouvert », Maj+clic, menu, palette). */
export function installPanneau() {
  if (installe || typeof document === 'undefined') return;
  installe = true;
  if (enPanneau()) { installEnfant(); return; }
  etat = lire();
  addEventListener('message', recevoirCadre);
  onRoute(() => rendre());
  // l'état vit dans cette fenêtre (une autre fenêtre a le sien) ; seule la déconnexion ou la reconnexion le redessine
  let connecte = !!getMe();
  onPrefs(() => { if (!!getMe() !== connecte) { connecte = !!getMe(); rendre(); } });
  let raf = 0;
  addEventListener('resize', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => rendre()); });
  // Échap (rien d'autre d'ouvert, hors d'un champ) ferme le panneau
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !document.documentElement.classList.contains('gp-pn-ouvert') || topSheet() || document.querySelector('.gp-menu, .peek:not([hidden])')) return;
    const a = document.activeElement;
    if (a && (['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName) || a.isContentEditable)) return;
    e.preventDefault();
    fermerPanneau();
  });
  rendre();
  if (motionOn() && document.documentElement.classList.contains('gp-pn-ouvert')) {
    try { document.getElementById(ID)?.animate([{ transform: 'translateX(24px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: curve('sortie') }); } catch (e) { /* */ }
  }
}

/** Lien interne qui peut s'ouvrir à côté : { cid, type, id } ou null (pour Maj+clic et le menu). */
export const cibleLien = (a) => (a instanceof Element ? cibleDeLien(a.getAttribute('href')) : null);
export { adresseFenetre };

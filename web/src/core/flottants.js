/* Chiffres flottants (3.0, VP30) : « −12 » qui jaillit au-dessus de la cible touchée, « +8 » vert pour un soin.
   - afficherFlottant({ cible, valeur, type, critique }) : export pour combat-direct et ecran-cinema (stable) ;
   - installerFlottants() : branché une fois (views/_des-fx.js, noyau) : écoute le cache du client (store.onChange) et
     compare les PV du combat en cours tels que le serveur les montre à l'utilisateur ; aucune modification de combat.js.
     Des PV cachés (PNJ du MJ) ne sont pas dans la projection : aucun chiffre ne les trahit.
   Couleur selon le type de dégâts (feu orangé, froid bleu glacé…), plus gros sur un coup critique, coups rapprochés réunis
   (« −18 ×2 »). Animations réduites : le chiffre apparaît et s'efface sur place ; animations coupées : il reste 1,5 s, figé.
   Décoratif pour les lecteurs d'écran (aria-hidden) : le journal du combat dit déjà les PV. */
import { store } from './store.js';
import { motionLevel } from './theme.js';
import { grouper, texteDe, ecartsPv, typeRecent, typeDegats } from './flottants-logique.js';

let couche = null;
const groupes = new Map();
const elementsDe = new Map(); // clé de groupe → éléments affichés
let critAt = 0;

function coucheFlottants() {
  if (couche?.isConnected) return couche;
  couche = document.createElement('div');
  couche.className = 'fl-couche';
  couche.setAttribute('aria-hidden', 'true');
  document.body.appendChild(couche);
  return couche;
}

const visible = (el) => {
  if (!el?.getBoundingClientRect || !el.isConnected) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return null;
  return r;
};
const cssId = (s) => String(s).replace(/["\\]/g, '');

/** Points d'ancrage de la cible (2 au plus : la ligne du combat et le jeton de la carte, s'ils sont tous deux à l'écran). */
function ancres(cible) {
  if (cible && typeof cible === 'object' && Number.isFinite(cible.x) && Number.isFinite(cible.y)) return [{ x: cible.x, y: cible.y, w: 0 }];
  let els = [];
  if (cible instanceof Element) els = [cible];
  else if (typeof cible === 'string' && /^[[.#]/.test(cible)) { try { els = [...document.querySelectorAll(cible)]; } catch (e) { els = []; } }
  else if (typeof cible === 'string' && cible) els = [...document.querySelectorAll(`[data-sel="combattant:${cssId(cible)}"], [data-key="m-${cssId(cible)}"]`)];
  const out = [];
  for (const el of els) {
    // ligne de combat : au-dessus du nom ; jeton, puce : au-dessus du centre
    const inner = el.matches?.('li') ? el.querySelector('.so-cb-n') || el : el;
    const r = visible(inner);
    if (!r) continue;
    const wide = r.width > 200;
    out.push({ x: wide ? r.left + Math.min(r.width / 2, 150) : r.left + r.width / 2, y: r.top + (wide ? 6 : Math.min(10, r.height / 4)), w: r.width });
    if (out.length >= 2) break;
  }
  return out;
}

function classes(g) {
  return ['fl-flot', `fl-${g.sorte}`, g.type ? `fl-t-${g.type}` : '', g.critique ? 'fl-crit' : ''].filter(Boolean).join(' ');
}
function rendreTexte(el, g) {
  el.className = classes(g);
  el.dataset.valeur = String(g.valeur);
  el.dataset.n = String(g.n);
  el.querySelector('.fl-v').textContent = texteDe(g);
  el.querySelector('.fl-n').textContent = g.n > 1 ? `×${g.n}` : '';
}

/**
 * Affiche un chiffre flottant. cible : élément, sélecteur CSS, identifiant de combattant (ligne du combat et jeton de la
 * carte), ou point { x, y } en pixels. valeur : nombre (négatif = dégâts, positif = soins) ou court texte (« Raté »).
 * type : type de dégâts (fire, cold… ou nom FR/EN), 'heal', 'temp'. critique : plus gros, avec un rebond.
 * Rend vrai si un chiffre est montré (ou mis à jour), faux si la cible n'est pas à l'écran.
 */
export function afficherFlottant({ cible, valeur, type = null, critique = false } = {}) {
  if (typeof document === 'undefined' || valeur == null || valeur === 0 || valeur === '') return false;
  const cle = cible instanceof Element ? (cible.dataset?.sel || cible.dataset?.key || 'el') : typeof cible === 'object' && cible ? `${Math.round(cible.x)},${Math.round(cible.y)}` : String(cible);
  const now = performance.now();
  const { groupe: g, nouveau } = grouper(groupes, { cle, valeur, type, critique }, now);
  const motion = motionLevel();
  if (!nouveau) {
    const els = (elementsDe.get(g.cle) || []).filter((e) => e.isConnected);
    if (els.length) {
      for (const el of els) { rendreTexte(el, g); el.classList.remove('fl-bump'); void el.offsetWidth; if (motion === 'normal') el.classList.add('fl-bump'); }
      return true;
    }
  }
  const pts = ancres(cible);
  if (!pts.length) return false;
  const host = coucheFlottants();
  const els = pts.map((p, i) => {
    const el = document.createElement('div');
    el.innerHTML = '<span class="fl-v"></span><span class="fl-n"></span>';
    rendreTexte(el, g);
    el.dataset.cible = cle;
    el.dataset.motion = motion;
    // deux coups simultanés sur deux cibles voisines : léger décalage, pour ne pas se recouvrir
    const jitter = ((g.debut * 7 + i * 13) % 17) - 8;
    el.style.left = `${Math.round(p.x + jitter)}px`;
    el.style.top = `${Math.round(p.y)}px`;
    host.appendChild(el);
    const life = motion === 'normal' ? (g.critique ? 1900 : 1400) : 1500;
    setTimeout(() => el.remove(), life + 600);
    return el;
  });
  elementsDe.set(g.cle, els);
  return true;
}

/** Un coup critique vient d'être lancé (jet d'attaque) : le prochain chiffre de dégâts, dans les 15 s, sera « critique ». */
export function noterCritique() { critAt = Date.now(); }
const critiqueEnCours = () => { if (critAt && Date.now() - critAt < 15000) { critAt = 0; return true; } return false; };

let installe = false;
const derniers = new Map(); // clé du combat → dernier état comparé
const RE_COMBAT = /^\/api\/campaigns\/[^/?]+\/combat$/;

/** Branche les chiffres flottants sur les PV du combat en cours (une fois ; rien côté serveur, rien dans combat.js). */
export function installerFlottants() {
  if (installe || typeof window === 'undefined' || !store?.onChange) return;
  installe = true;
  store.onChange((key) => {
    if (key === '*') { derniers.clear(); return; }
    if (typeof key !== 'string' || !RE_COMBAT.test(key)) return;
    const data = store.get(key);
    const cur = data?.current || null;
    const prev = derniers.get(key);
    if (prev && prev.obj === data) return; // simple invalidation : la donnée n'a pas encore changé
    derniers.set(key, { obj: data, cur });
    if (!prev?.cur || !cur || document.hidden) return;
    const ecarts = ecartsPv(prev.cur, cur);
    if (!ecarts.length) return;
    let crit = false;
    for (const e of ecarts) {
      const deg = e.valeur < 0;
      if (deg && !crit) crit = critiqueEnCours();
      afficherFlottant({ cible: e.id, valeur: e.valeur, type: e.type || (deg ? typeRecent(cur, e.name) : null), critique: deg && crit });
      // 3.1 (VP32, carte vivante) : le jeton touché s'éclaire et recule (core/carte-fx) ; même source que le chiffre,
      // donc rien pour des PV que le lecteur ne reçoit pas
      if (deg) document.dispatchEvent(new CustomEvent('grimoire:touche', { detail: { id: e.id, valeur: e.valeur, type: e.type || null, critique: deg && crit } }));
    }
  });
}

export { typeDegats };

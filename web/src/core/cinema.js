/* Soirée cinématique sur les écrans des membres (3.0, lot 4, chantier ecran-cinema). Installé par le noyau de campagne
   (src/noyau.js) ; l'écran de table a son propre calque (views/_cinema-tv.js).
   - VP28, bascule en combat : quand un combat de la campagne est en cours, l'appli prend une teinte sombre et un cadre de
     métal (html.cin-combat) ; au moment où il commence, un battement et les cartes de l'ordre d'initiative qui se
     rangent une à une (html.cin-bascule, une fois). Le combat est lu dans ce que l'appli reçoit déjà (avis temps réel
     `combat`, clé /combat du cache) : rien n'est ajouté au combat lui-même (services/combat.js, views/combat.js).
   - VP25, ouverture de la soirée : « Précédemment… » en prologue, passable, puis le lieu de départ, une fois par
     soirée et par appareil ; l'avis `tv`/`opening` (sans contenu) fait relire GET /campaigns/:cid/regie/ouverture avec
     les droits de la personne (fiches publiées au groupe seulement).
   - VP35 : un niveau gagné par l'un de mes personnages joue une courte fanfare synthétisée, seulement si les sons sont
     activés (Réglages, coupés par défaut).
   - 3.1 (VP22, chantier heros-prestige) : sur ce même « niveau gagné », la montée de niveau cinématique (views/_montee.js,
     chargé à la demande), une seule fois par niveau et par appareil (shared/montee.js suiviNiveaux) ; la montée de niveau
     guidée note le niveau d'avant et les nouvelles aptitudes (noterNiveau), et passe la réponse du serveur (levelSeen)
     au cas où l'avis temps réel n'arrive pas.
   Un grand moment par minute et par personne (shared/cinema.js gateMoment ; au-delà : version courte) ; version fixe
   quand les animations sont réduites ; une phrase pour les lecteurs d'écran à chaque moment. */
import { api } from './api.js';
import { store } from './store.js';
import { route, onRoute } from './router.js';
import { t, th } from './i18n.js';
import { esc } from './util.js';
import { icon } from './icons.js';
import { motionLevel } from './theme.js';
import { announce } from './dom.js';
import { play } from './sound.js';
import { getMe, userPrefs } from './prefs.js';
import { enPanneau } from './fenetres.js';
import { gateMoment, prologueMs, openingFresh } from '../../../shared/cinema.js';
import { suiviNiveaux, modeMontee } from '../../../shared/montee.js';

const BIG_KEY = 'gdg.cin.big';
const SEEN_KEY = 'gdg.cin.op';
const st = { cid: null, combat: new Map(), checked: new Set(), levels: suiviNiveaux(), pending: new Map(), overlay: null, timer: null };
// intégration du lot 4 : un seul compteur de grands moments par appareil, partagé avec les dés 3D (views/_des-fx.js,
// clé gdg.moment.at) : un critique en 3D et la bascule en combat ne font pas deux grands moments dans la même minute
const MOMENT_KEY = 'gdg.moment.at';
const lastBig = () => { try { const v = Math.max(Number(localStorage.getItem(MOMENT_KEY)) || 0, Number(sessionStorage.getItem(BIG_KEY)) || 0); return v > 0 ? v : null; } catch (e) { return null; } };
const markBig = () => { try { localStorage.setItem(MOMENT_KEY, String(Date.now())); } catch (e) { /* stockage refusé */ } };
/** Réglage « Grands moments : un simple éclat » (Réglages → Apparence des dés), commun aux dés et au cinéma. */
const reduits = () => { try { return userPrefs().diceMoments === 'flash'; } catch (e) { return false; } };
const combatKey = (cid) => `/api/campaigns/${encodeURIComponent(cid)}/combat`;

// ------------------------------------------------------------ VP28 : bascule en combat
/**
 * État du combat d'une campagne (null : aucun). Au passage « pas de combat » → « combat », la bascule se joue (une fois
 * par combat ; pas au premier état vu : écran rouvert en plein combat, seulement la teinte).
 * @param {string} cid @param {any} cur combat tel que la personne le voit
 */
export function combatSeen(cid, cur) {
  const active = !!cur && (cur.status == null || cur.status === 'active');
  const id = active ? String(cur.id || 'combat') : null;
  const had = st.combat.has(cid);
  const before = st.combat.get(cid) ?? null;
  st.combat.set(cid, id);
  if (cid !== route().cid) return;
  document.documentElement.classList.toggle('cin-combat', !!id);
  if (id && had && before !== id) bascule();
  if (!id && before && had) announce(t('cin.cb.end'));
}
function bascule() {
  const lvl = motionLevel();
  const mode = lvl !== 'normal' ? 'fixed' : gateMoment(lastBig(), Date.now(), { reduce: reduits() });
  announce(t('cin.cb.start'));
  if (mode === 'fixed') return; // version fixe : la teinte et le cadre seuls
  const html = document.documentElement;
  html.classList.remove('cin-bascule', 'cin-bascule-court');
  void html.offsetWidth; // l'animation repart
  html.classList.add(mode === 'big' ? 'cin-bascule' : 'cin-bascule-court');
  if (mode === 'big') markBig();
  setTimeout(() => html.classList.remove('cin-bascule', 'cin-bascule-court'), mode === 'big' ? 2600 : 700);
  if (mode === 'big') setTimeout(rangeCards, 120);
}
/** Les cartes de l'ordre d'initiative (écran du combat, s'il est affiché) se rangent une à une. */
function rangeCards() {
  const cards = [...document.querySelectorAll('.so-order > li')].slice(0, 14);
  cards.forEach((el, i) => {
    try { el.animate([{ opacity: 0, transform: 'translateX(-28px) scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 360, delay: 260 + i * 110, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }); } catch (e) { /* Web Animations absentes */ }
  });
}

// ------------------------------------------------------------ VP25 : ouverture de la soirée
const seen = () => { try { return localStorage.getItem(SEEN_KEY) || ''; } catch (e) { return ''; } };
/**
 * Ouverture automatique sur cet écran ? Pas pendant les tests de bout en bout (?e2e, ?mock), où elle couvrirait l'écran
 * de chaque scénario qui lance une soirée, sauf ?cinema (scénarios de l'écran cinéma) ; comme la visite guidée
 * (core/tour.js).
 */
const autoOpening = () => {
  if (typeof location === 'undefined') return true;
  const p = new URLSearchParams(location.search);
  return p.has('cinema') || (!p.has('mock') && !p.has('e2e'));
};
const markSeen = (k) => { try { localStorage.setItem(SEEN_KEY, k); } catch (e) { /* stockage refusé */ } };
/** Relit l'ouverture de la soirée de la campagne et la joue si elle est fraîche et pas encore vue sur cet appareil. */
export async function checkOpening(cid) {
  if (!cid || enPanneau() || !autoOpening()) return;
  let r = null;
  try { r = await api.get(`/api/campaigns/${encodeURIComponent(cid)}/regie/ouverture`, { queue: false, silent: true }); } catch (e) { return; }
  const op = r?.opening;
  if (!op || !openingFresh(op, Date.now()) || route().cid !== cid) return;
  const k = `${cid}|${op.at}`;
  if (seen() === k) return;
  markSeen(k);
  showOpening(op);
}
function closeOpening() {
  if (st.timer) { clearTimeout(st.timer); st.timer = null; }
  const el = st.overlay;
  st.overlay = null;
  document.removeEventListener('keydown', onKey, true);
  if (!el) return;
  el.classList.add('cin-op-out');
  setTimeout(() => el.remove(), motionLevel() === 'normal' ? 400 : 60);
}
function onKey(e) { if (e.key === 'Escape' && st.overlay) { e.preventDefault(); e.stopPropagation(); closeOpening(); } }
/** Prologue plein écran : « Précédemment… » qui défile (fixe si les animations sont réduites), puis le lieu de départ. */
export function showOpening(op) {
  if (st.overlay) closeOpening();
  const fixed = motionLevel() !== 'normal';
  const text = op.prev?.text || '';
  const crawlMs = text ? prologueMs(text, fixed) : 3500;
  const placeMs = op.place ? (fixed ? 3000 : 4500) : 0;
  markBig();
  const el = document.createElement('div');
  el.className = `cin-op${fixed ? ' cin-op-fixed' : ''}`;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'cin-op-h');
  const paras = text.split(/\n{2,}/).map((p) => `<p>${esc(p)}</p>`).join('');
  el.innerHTML = `<div class="cin-op-in"><p class="cin-op-kicker">${th('cin.tv.tonight')} · ${esc(op.title || '')}</p>
    <h2 id="cin-op-h" class="cin-op-title">${text ? th('cin.tv.prev') : esc(op.title || '')}</h2>
    ${text ? `<div class="cin-op-crawl"><div class="cin-op-crawlin" style="--d:${crawlMs}ms">${paras}</div></div>` : ''}</div>
    ${op.place ? `<div class="cin-op-place" style="--delay:${crawlMs}ms">${op.place.image ? `<img class="cin-op-placeimg" src="${esc(op.place.image)}" alt="">` : '<div class="cin-op-placeimg cin-op-noimg" aria-hidden="true"></div>'}<div class="cin-op-placetxt"><p class="cin-op-kicker">${icon('pin')}${th('cin.tv.place')}</p><p class="cin-op-title">${esc(op.place.title || '')}</p></div></div>` : ''}
    <button type="button" class="btn cin-op-skip" data-cin-op-skip>${th(fixed ? 'cin.op.continue' : 'cin.tv.skip')}</button>`;
  el.addEventListener('click', (e) => { if (e.target instanceof Element && (e.target.closest('[data-cin-op-skip]') || !e.target.closest('.cin-op-crawl'))) closeOpening(); });
  document.body.appendChild(el);
  document.addEventListener('keydown', onKey, true);
  st.overlay = el;
  announce(text ? t('cin.tv.openingSr', { title: op.title || '', text }) : t('cin.tv.tonightSr', { title: op.title || '' }));
  setTimeout(() => el.querySelector('[data-cin-op-skip]')?.focus({ preventScroll: true }), 50);
  st.timer = setTimeout(closeOpening, crawlMs + placeMs);
}

// ------------------------------------------------------------ VP35 : niveau gagné
/**
 * Un personnage vu (avis temps réel, réponse d'une action) : son niveau monte → fanfare (VP35) et montée de niveau
 * cinématique (VP22), pour mes personnages seulement.
 * @param {any} it personnage tel que le serveur le projette
 */
export function levelSeen(it) {
  if (!it || !it.id) return;
  const me = getMe();
  const mine = it.mine === true || (me && it.ownerId && it.ownerId === me.id);
  const lvl = Number(it.level ?? it.sheet?.level) || 0;
  const g = st.levels.voir(it.id, lvl);
  if (!mine || !g) return;
  play('level');
  const extra = st.pending.get(it.id);
  st.pending.delete(it.id);
  monteeNiveau(it, g, extra?.to === g.to ? extra.features : []);
}
/**
 * 3.1 (VP22) : niveau d'un personnage juste avant sa montée de niveau, et les aptitudes qu'elle apporte (montrées en
 * cartes) ; appelé par la montée de niveau guidée (views/_perso-niveau.js).
 * @param {string} id @param {number} before @param {{ to?: number, features?: any[] }} [extra]
 */
export function noterNiveau(id, before, extra) {
  st.levels.noter(id, before);
  if (extra) st.pending.set(id, extra);
}
/** Joue la montée de niveau (module chargé à la demande) : grand moment, éclat ou version fixe. */
async function monteeNiveau(perso, g, features) {
  if (enPanneau()) return;
  const mode = modeMontee({ motion: motionLevel(), gate: gateMoment(lastBig(), Date.now(), { reduce: reduits() }) });
  if (mode === 'big') markBig();
  try {
    const m = await import('../views/_montee.js');
    m.jouerMontee({ perso, from: g.from, to: g.to, features, mode });
  } catch (e) { announce(t('hp.lv.sr', { name: perso.name || '', n: g.to, list: '' })); }
}

// ------------------------------------------------------------ branchements
let installed = false;
/** Branche la bascule, l'ouverture et la fanfare de niveau (une fois, au chargement du noyau). */
export function installerCinema() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  api.events.on((evt) => {
    const cid = evt?.cid;
    if (!cid) return;
    if (evt.kind === 'combat' && evt.item) combatSeen(cid, evt.item.status === 'active' ? evt.item : null);
    else if (evt.kind === 'tv' && evt.action === 'opening') checkOpening(cid);
    else if (evt.kind === 'character' && evt.item) levelSeen(evt.item);
    else if (evt.kind === 'resync' || evt.kind === 'hello') { if (!st.checked.has(cid)) { st.checked.add(cid); setTimeout(() => checkOpening(cid), 1200); } }
  });
  // le combat lu par un écran (combat, soirée, écran du MJ) : même état
  store.onChange((key) => {
    const cid = route().cid;
    if (!cid || key !== combatKey(cid)) return;
    const d = store.get(key);
    if (d && 'current' in d) combatSeen(cid, d.current);
  });
  const onCampaign = () => {
    const cid = route().cid || null;
    if (cid === st.cid) return;
    st.cid = cid;
    document.documentElement.classList.toggle('cin-combat', !!(cid && st.combat.get(cid)));
    if (!cid || enPanneau()) return;
    // état du combat à l'arrivée dans la campagne (une lecture, gardée en cache pour les écrans qui en ont besoin)
    if (!st.combat.has(cid)) store.fetch(combatKey(cid)).then(() => { const d = store.get(combatKey(cid)); combatSeen(cid, d?.current || null); }).catch(() => {});
  };
  onRoute(onCampaign);
  onCampaign();
}

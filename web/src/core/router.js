/* Routage par hash.
   #/login                         connexion
   #/invite/<token>                inscription par invitation
   #/campaigns                     choix de campagne
   #/settings                      réglages (hors campagne)
   #/c/<cid>                       tableau de bord de la campagne
   #/c/<cid>/<vue>/<id?>/<reste…>  vue d'une campagne (id et reste facultatifs)
   Un « ?a=b » final donne route.params (URLSearchParams). */

const listeners = new Set();
let current = parse(location.hash);

/** Analyse un hash en route : { name, cid?, view?, id?, rest[], token?, params, hash } */
export function parse(hash) {
  const raw = String(hash || '').replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const seg = path.split('/').filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch (e) { return s; } });
  const params = new URLSearchParams(query);
  const r = { name: 'home', view: null, cid: null, id: null, rest: [], params, hash: '#/' + raw };
  if (!seg.length) return r;
  if (seg[0] === 'c' && seg[1]) {
    return { ...r, name: 'campaign', cid: seg[1], view: seg[2] || 'dashboard', id: seg[3] || null, rest: seg.slice(4) };
  }
  if (seg[0] === 'invite') return { ...r, name: 'invite', view: 'invite', token: seg[1] || '' };
  return { ...r, name: seg[0], view: seg[0], id: seg[1] || null, rest: seg.slice(2) };
}

/** Construit un hash : href('login'), href({ cid, view, id, params }). */
export function href(to, params) {
  if (typeof to === 'string') return '#/' + to.replace(/^#?\/?/, '') + qs(params);
  const { cid, view, id, rest = [] } = to;
  const parts = cid ? ['c', cid, view || 'dashboard', id, ...rest] : [view, id, ...rest];
  return '#/' + parts.filter((x) => x != null && x !== '').map((s) => encodeURIComponent(s)).join('/') + qs(to.params || params);
}
const qs = (p) => {
  if (!p) return '';
  const s = new URLSearchParams(Object.entries(p).filter(([, v]) => v != null && v !== '')).toString();
  return s ? '?' + s : '';
};

export const route = () => current;

/** Navigue vers un hash (replace : sans entrée d'historique). */
export function go(hash, { replace = false } = {}) {
  const h = hash.startsWith('#') ? hash : href(hash);
  if (h === location.hash) { current = parse(h); emit(); return; }
  if (replace) { history.replaceState(history.state, '', h); current = parse(h); emit(); } else location.hash = h;
}
export const back = () => history.back();
export const onRoute = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
function emit() { for (const fn of listeners) fn(current); }

/**
 * Garde de sortie : un écran avec une saisie non enregistrée (éditeur du wiki…) peut retenir un changement
 * d'adresse (bouton retour, lien). guard() rend vrai si l'on peut partir ; sinon confirm() (asynchrone) décide.
 */
let leaveGuard = null;
export function setLeaveGuard(guard, confirmLeave) { leaveGuard = guard ? { guard, confirmLeave } : null; }

window.addEventListener('hashchange', () => {
  if (leaveGuard && location.hash.startsWith('#/') && location.hash !== current.hash) {
    let ok = true;
    try { ok = leaveGuard.guard(parse(location.hash)) !== false; } catch (e) { ok = true; }
    if (!ok) {
      const target = location.hash;
      const { confirmLeave } = leaveGuard;
      // on reste (l'adresse revient à l'écran en cours, sans événement hashchange), puis on demande
      history.pushState(history.state, '', current.hash);
      Promise.resolve(confirmLeave()).then((leave) => { if (leave) { leaveGuard = null; location.hash = target; } }).catch(() => {});
      return;
    }
    leaveGuard = null;
  }
  // ancre de la page (« Aller au contenu » → #view) : ce n'est pas une route ; on rétablit l'adresse et on y va
  const h = location.hash;
  if (h && h !== '#' && !h.startsWith('#/')) {
    history.replaceState(history.state, '', current.hash);
    focusAnchor(decodeURIComponent(h.slice(1)));
    return;
  }
  current = parse(h); emit();
});
/** Va à un élément de la page (lien d'évitement) : le titre de l'écran s'il y en a un, sinon l'élément lui-même. */
export function focusAnchor(id) {
  const el = document.getElementById(id);
  if (!el) return;
  const target = (id === 'view' && el.querySelector('h1')) || el;
  if (!target.hasAttribute('tabindex') && !/^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) target.setAttribute('tabindex', '-1');
  target.focus();
  target.scrollIntoView?.({ block: 'start' });
}
// le lien d'évitement ne change même pas l'adresse
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a.skip[href^="#"]:not([href^="#/"])');
  if (!a) return;
  e.preventDefault();
  focusAnchor(a.getAttribute('href').slice(1));
});

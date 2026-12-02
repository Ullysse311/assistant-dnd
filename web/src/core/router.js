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

window.addEventListener('hashchange', () => { current = parse(location.hash); emit(); });

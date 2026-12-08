/* Pile d'annulation commune : une vue ou un module pousse { label, run } après une action réversible ;
   le bouton d'annulation de l'en-tête (et Ctrl+Z) dépile.
   3.0 (UX6, chantier palette-annuler) : « Annuler partout ».
   - Rétablir (refaire) : une action poussée avec `{ redo }` passe, une fois annulée, dans la pile « Rétablir » (Ctrl+Maj+Z,
     Ctrl+Y, bouton « Rétablir » du message « Annulé ») ; rétablie, elle revient dans la pile d'annulation. Une nouvelle
     action vide la pile « Rétablir » (on ne refait pas un geste qui ne suit plus).
   - La pile vit dans l'onglet (mémoire de la page : un autre onglet a la sienne) et se vide au changement de campagne
     (setUndoScope, appelé à chaque changement d'adresse par core/actions.js) et à la déconnexion.
   - 30 actions au plus de chaque côté.
   Module pur (aucun DOM) : testé par test/web/annuler.test.js. */
export const UNDO_MAX = 30;
const stack = [];
const redoStack = [];
const listeners = new Set();
const pushListeners = new Set();
let scope = null;
const emit = () => { for (const fn of listeners) { try { fn(); } catch (e) { /* un écouteur ne bloque pas les autres */ } } };

/**
 * Ajoute une action annulable. run() peut être asynchrone. o.redo (facultatif) : refait l'action après une annulation.
 * Les écouteurs onPush la reçoivent (toast « Annuler »). Rend l'élément poussé.
 */
export function pushUndo(label, run, o = {}) {
  const item = { label: String(label || ''), run, redo: typeof o?.redo === 'function' ? o.redo : null };
  stack.push(item);
  if (stack.length > UNDO_MAX) stack.shift();
  redoStack.length = 0;
  emit();
  for (const fn of pushListeners) { try { fn(item); } catch (e) { /* un écouteur ne bloque pas les autres */ } }
  return item;
}
/** Après l'annulation d'un élément : il passe dans la pile « Rétablir » s'il sait se refaire. */
function toRedo(item) {
  if (!item.redo) return;
  redoStack.push(item);
  if (redoStack.length > UNDO_MAX) redoStack.shift();
}
/** Annule une action précise (bouton « Annuler » de son message) si elle est encore dans la pile. */
export async function undoItem(item) {
  const i = stack.indexOf(item);
  if (i < 0) return null;
  stack.splice(i, 1);
  emit();
  await item.run();
  toRedo(item);
  emit();
  return item.label;
}
export const onPush = (fn) => { pushListeners.add(fn); return () => pushListeners.delete(fn); };
/** Annule la dernière action ; renvoie son libellé (ou null s'il n'y avait rien). */
export async function undo() {
  const u = stack.pop();
  emit();
  if (!u) return null;
  await u.run();
  toRedo(u);
  emit();
  return u.label;
}
/** Rétablit (refait) la dernière action annulée ; renvoie son libellé (ou null s'il n'y avait rien à rétablir). */
export async function redo() {
  const r = redoStack.pop();
  emit();
  if (!r) return null;
  await r.redo();
  stack.push(r);
  if (stack.length > UNDO_MAX) stack.shift();
  emit();
  return r.label;
}
/** Complète la dernière action annulable : son annulation fera aussi fn() (ex. rendre au butin l'objet pris, J-36). */
export function extendLastUndo(fn) {
  const it = stack[stack.length - 1];
  if (!it || typeof fn !== 'function') return false;
  const prev = it.run;
  it.run = async () => { await prev(); await fn(); };
  // le refaire ne saurait plus reprendre l'objet au butin : on ne le propose plus
  it.redo = null;
  return true;
}
export const canUndo = () => stack.length > 0;
export const canRedo = () => redoStack.length > 0;
export const lastUndoLabel = () => stack[stack.length - 1]?.label || '';
export const lastRedoLabel = () => redoStack[redoStack.length - 1]?.label || '';
/** Libellés des actions annulables, la plus récente d'abord (palette, menu). */
export const undoLabels = () => stack.map((x) => x.label).reverse();
export const clearUndo = () => { stack.length = 0; redoStack.length = 0; emit(); };
export const onUndo = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
/**
 * Portée de la pile : la campagne affichée. Une autre campagne vide les deux piles ; null (écran hors campagne) ne
 * change rien, pour qu'un passage par les réglages du compte ne fasse rien perdre. Rend vrai si la pile a été vidée.
 */
export function setUndoScope(cid) {
  if (cid == null || cid === scope) return false;
  const had = scope !== null && (stack.length > 0 || redoStack.length > 0);
  scope = cid;
  if (had) clearUndo();
  return had;
}

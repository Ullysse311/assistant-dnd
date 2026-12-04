/* Pile d'annulation commune : une vue ou un module pousse { label, run } après une action réversible ;
   le bouton d'annulation de l'en-tête (et Ctrl+Z) dépile. */
const stack = [];
const listeners = new Set();
const pushListeners = new Set();
const emit = () => { for (const fn of listeners) fn(); };

/** Ajoute une action annulable. run() peut être asynchrone. Les écouteurs onPush la reçoivent (toast « Annuler »). */
export function pushUndo(label, run) {
  const item = { label: String(label || ''), run };
  stack.push(item);
  if (stack.length > 30) stack.shift();
  emit();
  for (const fn of pushListeners) { try { fn(item); } catch (e) { /* un écouteur ne bloque pas les autres */ } }
}
/** Annule une action précise (bouton « Annuler » de son message) si elle est encore dans la pile. */
export async function undoItem(item) {
  const i = stack.indexOf(item);
  if (i < 0) return null;
  stack.splice(i, 1);
  emit();
  await item.run();
  return item.label;
}
export const onPush = (fn) => { pushListeners.add(fn); return () => pushListeners.delete(fn); };
/** Annule la dernière action ; renvoie son libellé (ou null s'il n'y avait rien). */
export async function undo() {
  const u = stack.pop();
  emit();
  if (!u) return null;
  await u.run();
  return u.label;
}
/** Complète la dernière action annulable : son annulation fera aussi fn() (ex. rendre au butin l'objet pris, J-36). */
export function extendLastUndo(fn) {
  const it = stack[stack.length - 1];
  if (!it || typeof fn !== 'function') return false;
  const prev = it.run;
  it.run = async () => { await prev(); await fn(); };
  return true;
}
export const canUndo = () => stack.length > 0;
export const lastUndoLabel = () => stack[stack.length - 1]?.label || '';
export const clearUndo = () => { stack.length = 0; emit(); };
export const onUndo = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

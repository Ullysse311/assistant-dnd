/* Pile d'annulation commune : une vue ou un module pousse { label, run } après une action réversible ;
   le bouton d'annulation de l'en-tête (et Ctrl+Z) dépile. */
const stack = [];
const listeners = new Set();
const emit = () => { for (const fn of listeners) fn(); };

/** Ajoute une action annulable. run() peut être asynchrone. */
export function pushUndo(label, run) {
  stack.push({ label: String(label || ''), run });
  if (stack.length > 30) stack.shift();
  emit();
}
/** Annule la dernière action ; renvoie son libellé (ou null s'il n'y avait rien). */
export async function undo() {
  const u = stack.pop();
  emit();
  if (!u) return null;
  await u.run();
  return u.label;
}
export const canUndo = () => stack.length > 0;
export const lastUndoLabel = () => stack[stack.length - 1]?.label || '';
export const clearUndo = () => { stack.length = 0; emit(); };
export const onUndo = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

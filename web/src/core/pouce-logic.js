/* Mode « une main » (3.0, UX15, chantier palette-annuler) : logique pure du bouton d'action flottant (testée par
   test/web/pouce.test.js). core/pouce.js (chargé seulement quand le réglage est actif) l'affiche et l'exécute.

   Le bouton change selon l'écran : Soigner / Dégâts (fiche), Tour suivant (combat, pour qui mène le tour), Noter (soirée,
   wiki, carnet), Lancer (dés) ; un appui long (ou le bouton « ⋯ », ou la touche Menu) ouvre ses autres actions.
   Jamais sur l'écran de table ; jamais devant un champ ou le clavier (core/pouce.js). */

/** Actions possibles : clé du texte pouce.a.<id>, icône. */
export const ACTIONS = {
  hp: { icon: 'heart' },
  next: { icon: 'hourglass' },
  note: { icon: 'feather' },
  roll: { icon: 'dice' },
  palette: { icon: 'search' },
  undo: { icon: 'undo' },
};
export const SIDES = ['right', 'left'];
/** Écrans sans bouton : écran de table (projeté), connexion, choix de campagne… */
export const NO_FAB = new Set(['tv', 'imprimer', 'atelier']);
const SHEET_VIEWS = new Set(['fiche', 'moi', 'sac', 'perso']);
const NOTE_VIEWS = new Set(['session', 'wiki', 'e', 'carnet', 'collections', 'objectifs', 'chronologie', 'quetes', 'rumeurs']);

/**
 * Bouton de l'écran : { main, more } (ids d'ACTIONS) ou null (pas de bouton). env : { canAct (écrire : ni invité ni
 * campagne archivée), hasChar (un personnage à moi), combat: { canDrive } | null, canUndo }.
 */
export function pouceFor(screen, env = {}) {
  if (!screen || NO_FAB.has(screen)) return null;
  const { canAct = false, hasChar = false, combat = null, canUndo = false } = env;
  let main;
  if (!canAct) main = 'palette';
  else if (screen === 'combat' && combat?.canDrive) main = 'next';
  else if ((SHEET_VIEWS.has(screen) || screen === 'combat') && hasChar) main = 'hp';
  else if (NOTE_VIEWS.has(screen)) main = 'note';
  else main = 'roll';
  const more = [];
  const add = (id, ok = true) => { if (ok && id !== main && !more.includes(id)) more.push(id); };
  if (canAct) {
    add('next', screen === 'combat' && !!combat?.canDrive);
    add('hp', hasChar);
    add('roll');
    add('note');
  }
  add('palette');
  add('undo', canAct && canUndo);
  return { main, more };
}

/** Côté du bouton (préférence oneHandSide) : droite par défaut, gauche pour les gauchers. */
export const sideOf = (prefs) => (prefs?.oneHandSide === 'left' ? 'left' : 'right');

/**
 * Le bouton se cache-t-il ? focus : élément qui a le focus ({ tagName, isContentEditable, type }) ; vv : hauteur de la
 * zone visible (visualViewport) ; full : hauteur de la fenêtre. Caché pendant la saisie (champ choisi) et quand le
 * clavier du téléphone prend plus de 150 px.
 */
export function hiddenFor({ focus = null, vv = null, full = null } = {}) {
  if (focus) {
    const tag = String(focus.tagName || '').toUpperCase();
    const typing = tag === 'TEXTAREA' || tag === 'SELECT' || focus.isContentEditable || (tag === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'range', 'file', 'color', 'reset'].includes(String(focus.type || 'text').toLowerCase()));
    if (typing) return true;
  }
  if (vv && full && full - vv > 150) return true;
  return false;
}

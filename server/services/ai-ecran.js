// Claude qui voit l'écran (3.1, lot 7, IA6) : le résumé de l'écran ouvert, PROJETÉ PAR LE SERVEUR avec les droits du
// membre (mêmes services que l'écran lui-même : fiche, combat, entrée), jamais le DOM ni ce que le client affirme
// afficher. Le client dit seulement quel écran est ouvert (`{ view, id }`, shared/ecran-claude.js).
//
// - fiche : son propre personnage → la fiche et les valeurs calculées (comme le conseil de tour) ; le personnage d'un
//   autre → seulement ce que son joueur partage avec ce lecteur (characters.get, projection par niveau de partage) ;
// - combat : le combat en cours tel que ce lecteur le voit (combattants cachés absents pour un joueur, PV d'un PNJ
//   seulement s'ils sont visibles) ;
// - wiki, scènes : l'entrée lisible par ce lecteur (entries.get : refus si elle ne l'est pas).
// Un écran illisible ou introuvable donne null (rien n'est dit de plus que ce que l'écran montrerait).
import { ecranNettoye, MODES_ECRAN } from '../../shared/ecran-claude.js';
import * as characters from './characters.js';
import * as combat from './combat.js';
import * as entries from './entries.js';
import { charContext, fenceText } from './ai.js';

const fenceAttr = (s) => String(s ?? '').replace(/["<>\n\r]/g, "'");
const fenceJson = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
const nomEtat = (c) => (typeof c === 'string' ? c : c?.name || c?.id || '');

/** Personnage actif du membre (le sien), ou null. */
function monPersonnage(ctx, actor, id) {
  try {
    const mine = characters.list(ctx, actor, { owner: 'me', status: 'active' });
    return (id ? mine.find((x) => x.id === id) : mine[0]) || null;
  } catch { return null; }
}

/** Fiche ouverte. */
function fiche(ctx, actor, id) {
  const mien = monPersonnage(ctx, actor, id);
  if (mien) {
    const txt = charContext(ctx, actor, mien.id);
    if (!txt) return null;
    return { kind: 'own_character', label: mien.name, characterId: mien.id, data: txt.trim() };
  }
  if (!id) return null;
  let v;
  try { v = characters.get(ctx, actor, id); } catch { return null; }
  if (!v || v.campaignId !== actor.campaignId) return null;
  // ce que son joueur partage avec ce lecteur : nom seul, état, ou fiche complète (characters.project)
  const keep = { name: v.name, player: v.ownerName, access: v.access };
  if (v.access !== 'name') Object.assign(keep, { species: v.species, classes: v.classes, level: v.level, hpState: v.hpState, conditions: v.conditions });
  if (v.access === 'full' && v.sheet) {
    const s = v.sheet;
    Object.assign(keep, { hp: s.hp, abilities: s.abilities, features: (s.features || []).map((f) => f?.name || f?.id || f).slice(0, 30), inventory: (s.inventory || []).slice(0, 40).map((i) => `${i.name}${i.qty > 1 ? ` x${i.qty}` : ''}`) });
  }
  return { kind: 'other_character', label: v.name, characterId: null, data: `<character_sheet owner="${fenceAttr(v.ownerName)}" shared="${fenceAttr(v.access)}">\n${fenceJson(keep)}\n</character_sheet>` };
}

/** Combat en cours, tel que ce lecteur le voit. */
function combatEnCours(ctx, actor) {
  let c;
  try { c = combat.current(ctx, actor); } catch { return null; }
  if (!c) return { kind: 'combat', label: null, characterId: null, data: '<combat state="none" />' };
  const tour = c.order.find((x) => x.id === c.turnId);
  const order = c.order.map((x) => {
    const o = { name: x.name, kind: x.kind, init: x.init ?? null };
    if (x.id === c.turnId) o.turn = true;
    if (x.hp) o.hp = x.hp;
    if (x.hpState) o.hpState = x.hpState;
    if (x.ac != null) o.ac = x.ac;
    const etats = (x.conditions || []).map(nomEtat).filter(Boolean);
    if (etats.length) o.conditions = etats;
    if (x.conc) o.concentrating = true;
    if (x.hidden) o.hiddenFromPlayers = true; // seulement pour qui le voit (MJ, ou celui qui l'a ajouté)
    if (x.characterId && x.ownerId === actor.userId) o.mine = true;
    return o;
  });
  const mien = c.order.find((x) => x.kind === 'pc' && x.ownerId === actor.userId && x.characterId);
  const own = mien ? monPersonnage(ctx, actor, mien.characterId) : null;
  const data = `<combat name="${fenceAttr(c.name)}" round="${Number(c.round) || 1}" turn="${fenceAttr(tour?.name || '')}">\n${fenceJson(order)}\n</combat>` + (own ? `\n${charContext(ctx, actor, own.id).trim()}` : '');
  return { kind: 'combat', label: c.name || null, characterId: own?.id || null, data };
}

/** Page du wiki ou scène. */
function entree(ctx, actor, id) {
  let e;
  try { e = entries.get(ctx, actor, id, { withContext: false }); } catch { return null; }
  if (!e || e.deletedAt) return null;
  const data = e.data && Object.keys(e.data).length ? fenceJson(e.data).slice(0, 1500) : '';
  return { kind: 'entry', label: e.title, characterId: null, data: `<entry id="${e.id}" type="${e.type}" title="${fenceAttr(e.title)}" by="${fenceAttr(e.ownerName)}" visibility="${e.visibility}"${data ? ` data='${data.replace(/'/g, '\\u0027')}'` : ''}>\n${fenceText(String(e.body ?? '').slice(0, 3000))}\n</entry>` };
}

/**
 * Résumé de l'écran pour ce membre : `{ view, id, kind, label, characterId, data }` (data : blocs balisés du prompt),
 * ou null (écran inconnu, illisible ou introuvable).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {unknown} brut `{ view, id }` reçu du client
 */
export function projeterEcran(ctx, actor, brut) {
  const s = ecranNettoye(brut);
  if (!s) return null;
  let p = null;
  if (s.view === 'fiche') p = actor.role === 'guest' ? null : fiche(ctx, actor, s.id);
  else if (s.view === 'combat') p = combatEnCours(ctx, actor);
  else p = entree(ctx, actor, /** @type {string} */ (s.id));
  return p ? { view: s.view, id: s.id, ...p } : null;
}

/** L'écran sert-il à ce mode ? */
export const ecranPourMode = (mode) => MODES_ECRAN.includes(mode || 'ask');

/**
 * Aperçu de ce que Claude recevra (GET …/ai/screen) : le libellé, le texte exact du résumé, et si des propositions
 * « Appliquer » sont possibles (un personnage du membre à l'écran). Aucun appel à Claude.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {unknown} brut
 */
export function apercu(ctx, actor, brut) {
  const p = projeterEcran(ctx, actor, brut);
  if (!p) return { screen: null };
  return { screen: { view: p.view, id: p.id, kind: p.kind, label: p.label, apply: !!p.characterId && actor.role !== 'guest', text: p.data } };
}

// Forge, couche QA6 : les cas du banc du connecteur, un ou plusieurs par outil MCP. Un outil du serveur sans cas ici
// fait échouer la couche (voir qa6-connecteur.mjs).
//
// Un cas : {
//   outil, nom?            outil MCP et variante
//   args(C, w, role, p)    arguments de l'appel (C : campagne du monde dans l'état testé, w : monde, p : résultat de prep)
//   attendu                verdict par rôle dans la campagne active : 'ok' | 'refus' (403, 404, archivée, module éteint)
//                          | 'invalide' (400, 409 : la demande n'a pas de sens pour ce rôle)
//   etats?                 { archivee?, eteinte? } : verdicts propres à un état (sinon règle générale, voir verdictAttendu)
//   rest?(C, w, role, p)   route REST équivalente { m, p, b? } : même acteur, même verdict attendu
//   prep?(C, w, role)      cibles neuves pour un appel qui écrit (appelé une fois pour l'outil, une fois pour la route)
//   forme?(r, C, w, role)  vérification propre de la sortie d'un appel réussi ; renvoie un message d'erreur ou rien
//   global?                outil sans campagne (une seule passe, état « active »)
//   restEtats?             états où la route REST est comparable (par défaut : tous)
// }
import { moduleOfTool } from '../../../shared/modules.js';
import { ROLES } from './mcp-monde.mjs';

const V = (o) => Object.freeze(Object.fromEntries(ROLES.map((r) => [r, o[r] ?? o.autres ?? 'refus'])));
/** Tous les membres lisent ; l'administrateur, qui n'est pas membre, rien. */
export const MEMBRES = V({ joueur: 'ok', autre: 'ok', mj: 'ok', mjInvite: 'ok', invite: 'ok' });
/** Membres qui écrivent : pas l'invité. */
export const ECRIVENT = V({ joueur: 'ok', autre: 'ok', mj: 'ok', mjInvite: 'ok' });
export const PROPRIO = V({ joueur: 'ok' });
export const MJ = V({ mj: 'ok' });
export const PROPRIO_ET_MJ = V({ joueur: 'ok', mj: 'ok' });
export const TOUS = V({ autres: 'ok' });

const get = (p) => ({ m: 'GET', p });
const post = (p, b = {}) => ({ m: 'POST', p, b });
/** Entrée neuve pour un appel qui écrit ; dans une campagne archivée (rien ne s'y crée, tout y est refusé) : `repli`. */
const fresh = async (w, who, C, body, repli) => {
  if (C.etat === 'archivee') return { id: repli };
  const r = await w.u[who].post(`${C.B}/entries`, body);
  if (r.status !== 201) throw new Error(`prep ${body.type} → ${r.status} ${r.text}`);
  return r.body;
};
const sc = (path) => (r) => (path.split('.').reduce((o, k) => o?.[k], r.structuredContent) === undefined ? `structuredContent.${path} absent` : null);

/** Ferme le sondage ouvert de la soirée (le MJ), pour qu'un nouveau puisse être posé. */
async function fermerSondages(C, w) {
  const cur = await w.u.mj.get(`${C.B}/polls/current`);
  const p = cur.body?.poll;
  if (p?.open) await w.u.mj.post(`${C.B}/polls/${p.id}/close`, {});
}
async function nouveauSondage(C, w, who = 'joueur') {
  await fermerSondages(C, w);
  const r = await w.u[who].post(`${C.B}/polls`, { question: w.L('Qui monte la garde ?', 'Who keeps watch?'), options: ['1', '2'] });
  if (r.status !== 201) throw new Error(`prep sondage → ${r.status} ${r.text}`);
  return r.body;
}

export const CAS = [
  // ============================================================ compte et campagnes
  { outil: 'whoami', global: true, attendu: TOUS, args: () => ({}), rest: () => get('/api/me'), forme: sc('user.username') },
  { outil: 'list_campaigns', global: true, attendu: TOUS, args: () => ({}), rest: () => get('/api/campaigns'), forme: sc('items') },

  // ============================================================ recherche et lecture
  { outil: 'search', attendu: MEMBRES, args: (C) => ({ q: 'Ren', include_srd: true, campaign: C.id }), rest: (C) => get(`${C.B}/search?q=Ren`), forme: sc('entries') },
  { outil: 'list_entries', attendu: MEMBRES, args: (C) => ({ limit: 100, campaign: C.id }), rest: (C) => get(`${C.B}/entries?limit=100`), forme: sc('items') },
  { outil: 'get_entry', nom: 'pnj du groupe', attendu: MEMBRES, args: (C) => ({ id: C.npc, campaign: C.id }), rest: (C) => get(`${C.B}/entries/${C.npc}`), forme: sc('entry.id') },
  { outil: 'get_entry', nom: 'note privée', attendu: PROPRIO, args: (C) => ({ id: C.notePriv, campaign: C.id }), rest: (C) => get(`${C.B}/entries/${C.notePriv}`) },
  { outil: 'get_entry', nom: 'question au MJ', attendu: PROPRIO_ET_MJ, args: (C) => ({ id: C.questGm, campaign: C.id }), rest: (C) => get(`${C.B}/entries/${C.questGm}`) },
  { outil: 'get_entry', nom: 'note du MJ', attendu: MJ, args: (C) => ({ id: C.noteGm, campaign: C.id }), rest: (C) => get(`${C.B}/entries/${C.noteGm}`) },
  { outil: 'get_entry', nom: 'note MJ de la sortie (MJ invité)', attendu: V({ mj: 'ok', mjInvite: 'ok' }), etats: { eteinte: MJ },
    args: (C) => ({ id: C.expNote, campaign: C.id }), rest: (C) => get(`${C.B}/entries/${C.expNote}`) },
  { outil: 'get_entry', nom: 'sans campagne (déduite de l’entrée)', attendu: MEMBRES, args: (C) => ({ id: C.npc }), rest: (C) => get(`${C.B}/entries/${C.npc}`) },

  // ============================================================ écriture d'entrées
  { outil: 'create_entry', attendu: ECRIVENT, args: (C, w) => ({ type: 'note', title: w.L('Note du banc', 'Bench note'), body: w.L('Texte du banc', 'Bench text'), campaign: C.id }),
    rest: (C, w) => post(`${C.B}/entries`, { type: 'note', title: w.L('Note du banc', 'Bench note'), body: '' }), forme: sc('entry.id') },
  { outil: 'update_entry', nom: 'note du groupe d’un joueur', attendu: PROPRIO_ET_MJ,
    args: (C) => ({ id: C.noteGroupe, patch: { pinned: false }, campaign: C.id }), rest: (C) => ({ m: 'PATCH', p: `${C.B}/entries/${C.noteGroupe}`, b: { pinned: false } }) },
  { outil: 'update_entry', nom: 'page de wiki commune', attendu: ECRIVENT,
    args: (C) => ({ id: C.wiki, patch: { pinned: false }, campaign: C.id }), rest: (C) => ({ m: 'PATCH', p: `${C.B}/entries/${C.wiki}`, b: { pinned: false } }) },
  { outil: 'update_entry', nom: 'pnj publié (wiki par défaut)', attendu: ECRIVENT,
    args: (C) => ({ id: C.npc, patch: { pinned: false }, campaign: C.id }), rest: (C) => ({ m: 'PATCH', p: `${C.B}/entries/${C.npc}`, b: { pinned: false } }) },
  { outil: 'publish_entry', attendu: PROPRIO,
    prep: async (C, w) => fresh(w, 'joueur', C, { type: 'note', title: w.L('À publier', 'To publish'), body: '' }, C.notePriv),
    args: (C, w, r, p) => ({ id: p.id, visibility: 'group', campaign: C.id }), rest: (C, w, r, p) => post(`${C.B}/entries/${p.id}/visibility`, { visibility: 'group' }) },
  { outil: 'add_comment', attendu: ECRIVENT, args: (C, w) => ({ entry_id: C.npc, body: w.L('Bien vu', 'Good point'), campaign: C.id }),
    rest: (C, w) => post(`${C.B}/entries/${C.npc}/comments`, { body: w.L('Bien vu', 'Good point') }) },
  { outil: 'delete_entry', attendu: PROPRIO_ET_MJ,
    prep: async (C, w) => fresh(w, 'joueur', C, { type: 'note', visibility: 'group', title: w.L('À jeter', 'To discard'), body: '' }, C.noteGroupe),
    args: (C, w, r, p) => ({ id: p.id, campaign: C.id }), rest: (C, w, r, p) => ({ m: 'DELETE', p: `${C.B}/entries/${p.id}` }) },

  // ============================================================ personnages
  { outil: 'list_characters', attendu: MEMBRES, args: (C) => ({ campaign: C.id }), rest: (C) => get(`${C.B}/characters`), forme: sc('items') },
  { outil: 'get_character', attendu: MEMBRES, args: (C) => ({ character_id: C.pcJoueur, campaign: C.id }), rest: (C) => get(`${C.B}/characters/${C.pcJoueur}`), forme: sc('character.id') },
  { outil: 'list_character_actions', global: true, attendu: TOUS, args: () => ({}), forme: sc('items') },
  { outil: 'character_action', attendu: PROPRIO, args: (C) => ({ character_id: C.pcJoueur, action: 'heal', args: { amount: 1 }, campaign: C.id }),
    rest: (C) => post(`${C.B}/characters/${C.pcJoueur}/actions`, { action: 'heal', args: { amount: 1 } }) },
  { outil: 'undo_character', attendu: PROPRIO, args: (C) => ({ character_id: C.pcJoueur, campaign: C.id }), rest: (C) => post(`${C.B}/characters/${C.pcJoueur}/undo`) },

  // ============================================================ dés
  { outil: 'roll_dice', nom: 'expression', attendu: ECRIVENT, args: (C) => ({ expr: '1d20+2', campaign: C.id }), rest: (C) => post(`${C.B}/dice`, { expr: '1d20+2' }), forme: sc('roll') },
  { outil: 'roll_dice', nom: 'compétence de la fiche', attendu: PROPRIO_ET_MJ, args: (C) => ({ character_id: C.pcJoueur, check: 'skill', check_id: 'perception', campaign: C.id }) },
  { outil: 'roll_dice', nom: 'réponse à une demande', attendu: V({ joueur: 'ok', mj: 'invalide' }),
    args: (C) => ({ character_id: C.pcJoueur, request_id: C.request, campaign: C.id }) },

  // ============================================================ table : combat et fil de la séance
  { outil: 'get_combat', attendu: MEMBRES, args: (C) => ({ campaign: C.id }), rest: (C) => get(`${C.B}/combat`), forme: sc('combat') },
  { outil: 'post_session_event', attendu: ECRIVENT, args: (C, w) => ({ text: w.L('Une porte grince', 'A door creaks'), campaign: C.id }),
    rest: (C, w) => post(`${C.B}/sessions/${C.session}/feed`, { body: w.L('Une porte grince', 'A door creaks'), kind: 'note', visibility: 'group' }) },

  // ============================================================ référence
  { outil: 'srd_lookup', nom: 'version de la campagne', attendu: MEMBRES, args: (C) => ({ q: 'goblin', campaign: C.id }), rest: (C) => get(`${C.B}/reference/search?q=goblin`), forme: sc('items') },
  { outil: 'srd_lookup', nom: 'sans campagne', global: true, attendu: TOUS, args: () => ({ q: 'fireball', kind: 'spell' }), rest: () => get('/api/srd/search?q=fireball') },
  { outil: 'srd_get', attendu: MEMBRES, args: (C) => ({ kind: 'spell', id: 'bless', campaign: C.id }), rest: (C) => get(`${C.B}/reference/sort/bless`), forme: sc('item') },
  { outil: 'srd_get', nom: 'sans campagne', global: true, attendu: TOUS, args: () => ({ kind: 'condition', id: 'g-prone-condition' }), rest: () => get('/api/srd/etat/g-prone-condition') },

  // ============================================================ activité et récapitulatifs
  { outil: 'recent_activity', attendu: MEMBRES, args: (C) => ({ limit: 50, campaign: C.id }), rest: (C) => get(`${C.B}/activity`), forme: sc('items') },
  { outil: 'session_recap_context', attendu: MEMBRES, args: (C) => ({ session_id: C.session, campaign: C.id }) },

  // ============================================================ sorts et objets (2.0)
  { outil: 'list_spells', nom: 'fiche partagée « état »', attendu: PROPRIO_ET_MJ, args: (C) => ({ character_id: C.pcJoueur, campaign: C.id }) },
  { outil: 'list_spells', nom: 'fiche partagée en entier', attendu: MEMBRES, args: (C) => ({ character_id: C.pcAutre, campaign: C.id }) },
  { outil: 'prepare_spell', attendu: PROPRIO, args: (C) => ({ character_id: C.pcJoueur, spell: 'bless', campaign: C.id }),
    rest: (C) => post(`${C.B}/characters/${C.pcJoueur}/actions`, { action: 'spellPrepare', args: { id: 'bless', on: true, classId: 'cleric' } }) },
  { outil: 'cast_spell', attendu: PROPRIO, args: (C) => ({ character_id: C.pcJoueur, spell: 'bless', campaign: C.id }),
    rest: (C) => post(`${C.B}/characters/${C.pcJoueur}/actions`, { action: 'cast', args: { id: 'bless', classId: 'cleric' } }) },
  { outil: 'add_item', attendu: PROPRIO, args: (C, w) => ({ character_id: C.pcJoueur, name: w.L('Torche', 'Torch'), qty: 1, category: 'gear', campaign: C.id }),
    rest: (C, w) => post(`${C.B}/characters/${C.pcJoueur}/actions`, { action: 'itemAdd', args: { name: w.L('Torche', 'Torch'), qty: 1, cat: 'gear' } }) },
  { outil: 'equip_item', attendu: PROPRIO, args: (C, w) => ({ character_id: C.pcJoueur, item: w.L('Bouclier', 'Shield'), campaign: C.id }),
    rest: (C, w) => post(`${C.B}/characters/${C.pcJoueur}/actions`, { action: 'itemEquip', args: { query: w.L('Bouclier', 'Shield'), on: true } }) },
  { outil: 'item_charges', attendu: PROPRIO, args: (C, w) => ({ character_id: C.pcJoueur, item: w.L('Baguette', 'Wand'), op: 'reset', campaign: C.id }),
    rest: (C, w) => post(`${C.B}/characters/${C.pcJoueur}/actions`, { action: 'itemCharges', args: { query: w.L('Baguette', 'Wand'), op: 'reset' } }) },
  { outil: 'get_bonuses', attendu: PROPRIO_ET_MJ, args: (C) => ({ character_id: C.pcJoueur, campaign: C.id }) },
  { outil: 'gm_bonus', attendu: MJ, args: (C, w) => ({ character_id: C.pcJoueur, op: 'add', target: 'ac', value: 1, label: w.L('Bénédiction du temple', 'Temple blessing'), campaign: C.id }),
    rest: (C, w) => post(`${C.B}/characters/${C.pcJoueur}/gm-bonuses`, { target: 'ac', value: 1, label: w.L('Bénédiction du temple', 'Temple blessing') }) },
  // après le bonus du MJ : le détail des bonus le cite (guillemets de la langue du lecteur)
  { outil: 'get_bonuses', nom: 'avec un bonus du MJ', attendu: PROPRIO_ET_MJ, args: (C) => ({ character_id: C.pcJoueur, campaign: C.id }) },
  { outil: 'update_stock', attendu: PROPRIO, args: (C) => ({ character_id: C.pcJoueur, stock: 'rations', delta: 1, campaign: C.id }),
    rest: (C) => post(`${C.B}/characters/${C.pcJoueur}/actions`, { action: 'stock', args: { id: 'rations', delta: 1 } }) },
  { outil: 'list_features', attendu: PROPRIO_ET_MJ, args: (C) => ({ character_id: C.pcJoueur, campaign: C.id }) },
  { outil: 'use_feature', attendu: PROPRIO, args: (C) => ({ character_id: C.pcJoueur, feature: 'channel-divinity', campaign: C.id }) },
  { outil: 'get_xp', attendu: PROPRIO_ET_MJ, args: (C) => ({ character_id: C.pcJoueur, campaign: C.id }) },
  { outil: 'award_xp', attendu: MJ, args: (C, w) => ({ character_ids: [C.pcJoueur], amount: 10, reason: w.L('Bonne idée', 'Good idea'), campaign: C.id }),
    rest: (C, w) => post(`${C.B}/xp-awards`, { awards: [{ characterId: C.pcJoueur, amount: 10 }], reason: w.L('Bonne idée', 'Good idea') }) },

  // ============================================================ registres, cartes, expéditions
  // les listes REST écartent en silence les entrées d'un module éteint (200, liste vide) : comparées hors module éteint
  { outil: 'list_registers', attendu: MEMBRES, args: (C) => ({ campaign: C.id }), rest: (C) => get(`${C.B}/entries?type=collection`), restEtats: ['active', 'archivee'] },
  { outil: 'list_registers', nom: 'un registre', attendu: MEMBRES, args: (C) => ({ register_id: C.register, campaign: C.id }), rest: (C) => get(`${C.B}/entries/${C.register}`) },
  // la route REST de création d'entrée est plus large (ligne rattachée par n'importe quel membre qui écrit) : pas de comparaison
  { outil: 'add_register_entry', attendu: PROPRIO, args: (C, w) => ({ register_id: C.register, values: { nom: w.L('La Licorne', 'The Unicorn'), note: 3 }, campaign: C.id }) },
  { outil: 'get_map', nom: 'liste', attendu: MEMBRES, args: (C) => ({ campaign: C.id }), rest: (C) => get(`${C.B}/entries?type=map`) },
  { outil: 'get_map', nom: 'une carte', attendu: MEMBRES, args: (C) => ({ map_id: C.map, campaign: C.id }), rest: (C) => get(`${C.B}/entries/${C.map}`) },
  { outil: 'expedition_report_context', attendu: V({ joueur: 'ok', autre: 'ok', mj: 'ok', mjInvite: 'ok' }), args: (C) => ({ expedition_id: C.exp, campaign: C.id }),
    rest: (C) => get(`${C.B}/expeditions/${C.exp}/report-material`) },

  // ============================================================ soirée de jeu (2.3)
  { outil: 'list_shops', attendu: MEMBRES, args: (C) => ({ campaign: C.id }), rest: (C) => get(`${C.B}/entries?type=shop`), restEtats: ['active', 'archivee'] },
  { outil: 'list_shops', nom: 'une boutique', attendu: MEMBRES, args: (C) => ({ shop_id: C.shop, campaign: C.id }), rest: (C) => get(`${C.B}/entries/${C.shop}`) },
  { outil: 'buy_from_shop', attendu: V({ joueur: 'ok', autre: 'invalide', mj: 'invalide', mjInvite: 'invalide' }),
    args: (C) => ({ shop_id: C.shop, item: 1, qty: 1, character_id: C.pcJoueur, campaign: C.id }),
    rest: (C) => post(`${C.B}/shops/${C.shop}/buy`, { i: 0, qty: 1, characterId: C.pcJoueur }) },
  { outil: 'list_tables', attendu: MEMBRES, args: (C) => ({ campaign: C.id }), rest: (C) => get(`${C.B}/entries?type=table`) },
  { outil: 'roll_table', attendu: MEMBRES, args: (C) => ({ table: C.table, campaign: C.id }) },
  { outil: 'create_monster', attendu: MJ, args: (C, w) => ({ name: w.L('Gobelin du banc', 'Bench goblin'), ac: 13, hp: 9, cr: '1/4', campaign: C.id }),
    rest: (C, w) => post(`${C.B}/homebrew`, { kind: 'monstre', data: { n: w.L('Gobelin du banc', 'Bench goblin'), ac: 13, hp: 9, cr: '1/4' } }) },
  { outil: 'list_encounters', attendu: MJ, args: (C) => ({ campaign: C.id }) },
  { outil: 'prepare_encounter', attendu: MJ, args: (C, w) => ({ title: w.L('Rencontre du banc', 'Bench encounter'), monsters: [{ monster: 'goblin-warrior', count: 1 }], campaign: C.id }) },
  { outil: 'start_encounter', attendu: MJ, args: (C) => ({ encounter_id: C.enc, merge: true, campaign: C.id }) },
  { outil: 'place_on_board', attendu: MJ, args: (C, w) => ({ map_id: C.map, add: [{ name: w.L('Torche', 'Torch'), kind: 'object', cell: 'B2' }], campaign: C.id }),
    rest: (C, w) => post(`${C.B}/entries/${C.map}/board`, { op: 'add', tokens: [{ id: `qa6${Math.random().toString(36).slice(2, 10)}`, k: 'object', name: w.L('Torche', 'Torch'), x: 60, y: 60 }] }) },
  { outil: 'request_roll', attendu: MJ, args: (C) => ({ check: 'skill', check_id: 'perception', characters: [C.pcJoueur], campaign: C.id }),
    rest: (C) => post(`${C.B}/roll-requests`, { check: { type: 'skill', id: 'perception' }, targets: [C.pcJoueur] }) },
  { outil: 'list_roll_requests', attendu: MEMBRES, args: (C) => ({ campaign: C.id }), rest: (C) => get(`${C.B}/roll-requests`) },
  { outil: 'close_roll_request', attendu: MJ,
    prep: async (C, w) => { if (C.etat === 'archivee') return { id: C.request }; const r = await w.u.mj.post(`${C.B}/roll-requests`, { check: { type: 'save', id: 'dex' }, targets: [C.pcJoueur] }); return r.status === 201 ? r.body : { id: C.request }; },
    args: (C, w, r, p) => ({ request_id: p.id, campaign: C.id }), rest: (C, w, r, p) => post(`${C.B}/roll-requests/${p.id}/close`) },

  // ============================================================ créatures, donjons, sondages
  // un autre membre reçoit ce que le joueur partage (ici, rien : fiche partagée « état ») : réponse vide, pas un refus
  { outil: 'list_creatures', attendu: MEMBRES, args: (C) => ({ character_id: C.pcJoueur, campaign: C.id }) },
  { outil: 'list_creatures', nom: 'mes personnages', attendu: MEMBRES, args: (C) => ({ campaign: C.id }) },
  { outil: 'list_traps', attendu: MJ, args: (C) => ({ campaign: C.id }), rest: (C) => get(`${C.B}/traps`) },
  { outil: 'place_trap', attendu: MJ, args: (C) => ({ map_id: C.map, trap: 'collapsing-roof', room: C.salle, campaign: C.id }) },
  { outil: 'get_room', attendu: MJ, args: (C) => ({ map_id: C.map, campaign: C.id }), rest: (C) => get(`${C.B}/entries/${C.map}/dungeon`) },
  { outil: 'get_poll', attendu: MEMBRES, args: (C) => ({ campaign: C.id }), rest: (C) => get(`${C.B}/polls/current`) },
  { outil: 'ask_poll', attendu: ECRIVENT, prep: async (C, w) => { await fermerSondages(C, w); return {}; },
    args: (C, w) => ({ question: w.L('On se repose ?', 'Shall we rest?'), options: [w.L('Oui', 'Yes'), w.L('Non', 'No')], campaign: C.id }),
    rest: (C, w) => post(`${C.B}/polls`, { question: w.L('On se repose ?', 'Shall we rest?'), options: [w.L('Oui', 'Yes'), w.L('Non', 'No')] }) },
  { outil: 'vote_poll', attendu: ECRIVENT, prep: async (C, w) => (C.etat === 'archivee' ? { id: C.poll } : nouveauSondage(C, w, 'mj')),
    args: (C, w, r, p) => ({ poll_id: p.id, choice: 1, campaign: C.id }), rest: (C, w, r, p) => post(`${C.B}/polls/${p.id}/vote`, { choice: 1 }) },
  { outil: 'close_poll', attendu: PROPRIO_ET_MJ, prep: async (C, w) => (C.etat === 'archivee' ? { id: C.poll } : nouveauSondage(C, w, 'joueur')),
    args: (C, w, r, p) => ({ poll_id: p.id, campaign: C.id }), rest: (C, w, r, p) => post(`${C.B}/polls/${p.id}/close`) },
];

/**
 * Verdict attendu d'un cas pour un rôle dans un état de campagne. Règle générale : une campagne archivée garde ses
 * lectures et refuse toute écriture ; un module éteint refuse les outils qui lui appartiennent (et le MJ invité n'a plus
 * de portée quand les expéditions sont éteintes : verdicts propres dans `etats.eteinte`).
 */
export function verdictAttendu(cas, etat, role, { lectureSeule }) {
  const propre = cas.etats?.[etat]?.[role];
  if (propre) return propre;
  const base = cas.attendu[role];
  if (etat === 'archivee' && !lectureSeule && !cas.global) return 'refus';
  if (etat === 'eteinte' && moduleOfTool(cas.outil)) return 'refus';
  return base;
}

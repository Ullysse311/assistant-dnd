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

/** Tour du combat : jamais celui du personnage du joueur (le MJ avance), pour que seul le meneur puisse passer au suivant. */
async function tourDuGobelin(C, w) {
  if (C.etat === 'archivee') return {};
  for (let i = 0; i < 8; i++) {
    const cb = (await w.u.mj.get(`${C.B}/combats/${C.combat}`)).body;
    const cur = (cb?.order || []).find((c) => c.id === cb.turnId);
    if (!cur || cur.kind !== 'pc') return {};
    await w.u.mj.post(`${C.B}/combats/${C.combat}/ops`, { action: 'next', args: {} });
  }
  return {};
}
/** Don neuf du joueur à l'autre joueur (pour « autre », qui l'accepte) ; sinon le don en attente du monde. */
async function donNeuf(C, w, role) {
  if (C.etat === 'archivee' || role !== 'autre') return { id: C.giftEnAttente };
  const r = await w.u.joueur.post(`${C.B}/gifts`, { characterId: C.pcJoueur, to: C.pcAutre, amount: 1, unit: 'gp' });
  if (r.status !== 201) throw new Error(`prep don → ${r.status} ${r.text}`);
  return r.body.gift;
}

/**
 * Travail d'écriture neuf (4.3) : le joueur refuse les travaux encore ouverts de la file, puis demande la traduction de
 * la note du groupe ; avec `preneur`, ce membre le prend aussitôt (pour rendre sa proposition). Campagne archivée : le
 * travail du monde (rien ne s'y écrit).
 */
async function travailNeuf(C, w, preneur) {
  if (C.etat === 'archivee') return { id: C.travail };
  const file = await w.u.joueur.get(`${C.B}/scribes`);
  for (const j of file.body?.items || []) if (['pending', 'taken', 'proposed'].includes(j.status)) await w.u.joueur.post(`${C.B}/scribes/${j.id}/refuse`, {});
  const r = await w.u.joueur.post(`${C.B}/scribes`, { kind: 'translate', entryId: C.noteGroupe });
  if (r.status !== 201) throw new Error(`prep travail → ${r.status} ${r.text}`);
  if (preneur && w.u[preneur]) await w.u[preneur].post(`${C.B}/scribes/${r.body.id}/take`, {});
  return r.body;
}

export const CAS = [
  // ============================================================ compte et campagnes
  { outil: 'whoami', global: true, attendu: TOUS, args: () => ({}), rest: () => get('/api/me'), forme: sc('user.username') },
  // 4.3 : list_campaigns est regroupé dans whoami (members: true)
  { outil: 'whoami', nom: 'avec les membres', global: true, attendu: TOUS, args: () => ({ members: true }), rest: () => get('/api/campaigns'), forme: sc('campaigns') },

  // ============================================================ recherche et lecture
  { outil: 'search', attendu: MEMBRES, args: (C) => ({ q: 'Ren', include_srd: true, campaign: C.id }), rest: (C) => get(`${C.B}/search?q=Ren`), forme: sc('entries') },
  // 4.0 (table-joueurs-2) : ce qui existe déjà dans la campagne (lecture seule, droits du lecteur ; pas de route REST)
  { outil: 'campaign_index', attendu: MEMBRES, args: (C) => ({ max: 20, campaign: C.id }), forme: sc('entries') },
  // 4.3 (Bureau des scribes) : file des travaux d'écriture ; prendre et rendre écrivent dans la file (archivée : refusé)
  { outil: 'list_writing_jobs', attendu: MEMBRES, args: (C) => ({ campaign: C.id }), forme: sc('items') },
  { outil: 'take_writing_job', attendu: ECRIVENT, prep: (C, w) => travailNeuf(C, w), args: (C, w, role, p) => ({ job_id: p.id, campaign: C.id }),
    rest: (C, w, role, p) => post(`${C.B}/scribes/${p.id}/take`), forme: sc('context.version') },
  { outil: 'submit_writing_job', attendu: ECRIVENT, prep: (C, w, role) => travailNeuf(C, w, role),
    args: (C, w, role, p) => ({ job_id: p.id, title: w.L('Récit traduit', 'Translated tale'), body: w.L('Le texte traduit.', 'The translated text.'), campaign: C.id }),
    rest: (C, w, role, p) => post(`${C.B}/scribes/${p.id}/proposal`, { title: w.L('Récit traduit', 'Translated tale'), body: w.L('Le texte traduit.', 'The translated text.') }), forme: sc('job.status') },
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
  // 4.3 : expedition_report_context est regroupé dans session_recap_context (expedition_id) ; module Expéditions éteint : refusé
  { outil: 'session_recap_context', nom: 'expédition', attendu: V({ joueur: 'ok', autre: 'ok', mj: 'ok', mjInvite: 'ok' }), args: (C) => ({ expedition_id: C.exp, campaign: C.id }),
    etats: { eteinte: V({ autres: 'refus' }) }, rest: (C) => get(`${C.B}/expeditions/${C.exp}/report-material`), forme: sc('expedition.id') },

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

  // ============================================================ outils 4.0 : compte
  { outil: 'list_notifications', global: true, attendu: TOUS, args: () => ({ limit: 50 }), rest: () => get('/api/notifications'), forme: sc('items') },
  { outil: 'mark_notifications_read', global: true, attendu: TOUS, args: () => ({ all: true }), rest: () => post('/api/notifications/read', { ids: 'all' }), forme: sc('unread') },

  // ============================================================ outils 4.0 : wiki, personnages
  { outil: 'ask_gm', attendu: ECRIVENT, args: (C, w) => ({ title: w.L('Puis-je crocheter la porte ?', 'May I pick the lock?'), text: w.L('Avec mes outils de voleur.', 'With my thieves’ tools.'), campaign: C.id }),
    rest: (C, w) => post(`${C.B}/entries`, { type: 'question', visibility: 'gm', title: w.L('Puis-je crocheter la porte ?', 'May I pick the lock?'), body: '' }), forme: sc('entry.id') },
  // seul un joueur donne, depuis un de ses personnages ; le MJ (rôle « gm ») et l'invité sont refusés
  { outil: 'give_gift', attendu: V({ joueur: 'ok', autre: 'invalide', mjInvite: 'invalide' }),
    args: (C) => ({ character_id: C.pcJoueur, to: C.pcAutre, amount: 1, unit: 'gp', campaign: C.id }),
    rest: (C) => post(`${C.B}/gifts`, { characterId: C.pcJoueur, to: C.pcAutre, amount: 1, unit: 'gp' }), forme: sc('gift.id') },
  // sans réponse : la liste (l'outil écrit quand il répond : une campagne archivée le refuse, la route GET non)
  { outil: 'answer_gift', nom: 'liste', attendu: MEMBRES, args: (C) => ({ campaign: C.id }), rest: (C) => get(`${C.B}/gifts`), restEtats: ['active', 'eteinte'], forme: sc('gifts') },
  { outil: 'answer_gift', nom: 'accepter', attendu: V({ autre: 'ok' }), prep: donNeuf,
    args: (C, w, r, p) => ({ gift_id: p.id, answer: 'accept', campaign: C.id }), rest: (C, w, r, p) => post(`${C.B}/gifts/${p.id}/accept`), forme: sc('gift.status') },
  { outil: 'downtime', nom: 'liste', attendu: MEMBRES, args: (C) => ({ campaign: C.id }), rest: (C) => get(`${C.B}/downtime/rules`), restEtats: ['active', 'eteinte'], forme: sc('items') },
  { outil: 'downtime', nom: 'déclarer', attendu: V({ joueur: 'ok', autre: 'invalide', mj: 'invalide', mjInvite: 'invalide' }),
    args: (C) => ({ action: 'declare', character_id: C.pcJoueur, activity: 'rumors', days: 1, details: { topic: 'port' }, campaign: C.id }),
    rest: (C) => post(`${C.B}/downtime`, { characterId: C.pcJoueur, activity: 'rumors', days: 1, topic: 'port' }), forme: sc('entry.id') },
  { outil: 'list_followers', attendu: MEMBRES, args: (C) => ({ campaign: C.id }), rest: (C) => get(`${C.B}/followers`), forme: sc('items') },

  // ============================================================ outils 4.0 : table
  { outil: 'next_turn', attendu: MJ, prep: tourDuGobelin, args: (C) => ({ campaign: C.id }),
    rest: (C) => post(`${C.B}/combats/${C.combat}/ops`, { action: 'next', args: {} }), forme: sc('combat') },
  { outil: 'update_combatant', attendu: MJ, args: (C) => ({ combatant: C.gob, damage: 1, campaign: C.id }),
    rest: (C) => post(`${C.B}/combats/${C.combat}/ops`, { action: 'update', args: { id: C.gob, damage: 1 } }), forme: sc('combat') },
  { outil: 'update_combatant', nom: 'états', attendu: MJ, args: (C) => ({ combatant: C.gob, conditions: ['prone'], campaign: C.id }),
    rest: (C) => post(`${C.B}/combats/${C.combat}/ops`, { action: 'conditions', args: { id: C.gob, conditions: ['prone'] } }) },
  { outil: 'area_damage', attendu: MJ, args: (C, w) => ({ targets: [C.gob], damage: 1, name: w.L('Flammes', 'Flames'), campaign: C.id }),
    rest: (C) => post(`${C.B}/combats/${C.combat}/ops`, { action: 'zone', args: { targets: [C.gob], given: 1 } }), forme: sc('zone.id') },
  // ligne du fil écrite par le joueur (groupe) : son auteur, et le MJ qui modère le groupe
  { outil: 'edit_session_event', attendu: PROPRIO_ET_MJ, args: (C, w) => ({ id: C.feedLine, text: w.L('Nous entrons dans la crypte, torches levées', 'We enter the crypt, torches raised'), campaign: C.id }),
    rest: (C, w) => ({ m: 'PATCH', p: `${C.B}/entries/${C.feedLine}`, b: { body: w.L('Nous entrons dans la crypte', 'We enter the crypt') } }), forme: sc('entry.version') },
  { outil: 'propose_slots', attendu: ECRIVENT, args: (C, w) => ({ title: w.L('Session suivante', 'Next game'), slots: [{ date: '2031-01-10', time: '20:00' }, { date: '2031-01-11' }], campaign: C.id }),
    rest: (C, w) => post(`${C.B}/entries`, { type: 'calendar', visibility: 'group', collab: true, title: w.L('Session suivante', 'Next game'), body: '', data: { slots: [{ date: '2031-01-10', time: '20:00' }], answers: {}, chosen: null } }),
    forme: sc('calendar.slots') },
  { outil: 'answer_slots', nom: 'liste', attendu: MEMBRES, args: (C) => ({ campaign: C.id }), forme: sc('calendars') },
  // créneaux communs (groupe, collaboratifs) : chaque membre qui écrit répond ; l'invité ne modifie rien
  { outil: 'answer_slots', nom: 'répondre', attendu: ECRIVENT, args: (C) => ({ id: C.cal, answers: [{ slot: 1, answer: 'yes' }, { slot: 2, answer: 'maybe' }], campaign: C.id }), forme: sc('calendar.slots') },

  // ============================================================ outils 4.0 : monde
  { outil: 'reveal_map_area', attendu: MJ, args: (C) => ({ map_id: C.carteBrume, room: 'rcaveau', campaign: C.id }), forme: sc('revealed') },
  { outil: 'get_game_time', attendu: MEMBRES, args: (C) => ({ campaign: C.id }), forme: (r) => (r.structuredContent?.active !== true ? 'temps de jeu non suivi (active ≠ true)' : r.structuredContent?.events?.length !== 1 ? `événements à venir : ${r.structuredContent?.events?.length} (1 attendu)` : null) },
  // 4.3 : list_clocks est regroupé dans get_game_time (section des horloges)
  { outil: 'get_game_time', nom: 'horloges', attendu: MEMBRES, args: (C) => ({ campaign: C.id }), rest: (C) => get(`${C.B}/entries?type=clock`),
    // le joueur ne voit que l'horloge montrée ; le MJ voit aussi la sienne
    forme: (r, C, w, role) => { const ids = (r.structuredContent?.clocks || []).map((x) => x.id); return ids.includes(C.clockGm) !== (role === 'mj') ? `horloge du MJ ${role === 'mj' ? 'absente' : 'visible'} (${role})` : !ids.includes(C.clock) ? 'horloge montrée absente' : null; } },
  { outil: 'advance_clock', attendu: MJ, args: (C) => ({ id: C.clock, by: 1, campaign: C.id }),
    rest: (C) => ({ m: 'PATCH', p: `${C.B}/entries/${C.clock}`, b: { data: { segments: 6, filled: 2 } } }), forme: sc('clock.filled') },
  { outil: 'advance_clock', nom: 'horloge du MJ', attendu: MJ, args: (C) => ({ id: C.clockGm, by: 1, campaign: C.id }) },

  // ============================================================ outils 4.0 : MJ (scènes, ambiance)
  // le MJ invité de l'expédition entre dans l'outil (plans de sa sortie) ; il ne voit pas le plan du MJ
  { outil: 'list_scenes', attendu: V({ mj: 'ok', mjInvite: 'ok' }), args: (C) => ({ campaign: C.id }), rest: (C) => get(`${C.B}/scenes`), forme: sc('plans') },
  { outil: 'list_scenes', nom: 'un plan', attendu: MJ, args: (C) => ({ plan_id: C.plan, campaign: C.id }), rest: (C) => get(`${C.B}/scenes/${C.plan}`), forme: sc('plan.scenes') },
  { outil: 'advance_scene', attendu: MJ, args: (C) => ({ op: 'start', scene_id: 'sc01', plan_id: C.plan, campaign: C.id }),
    rest: (C) => post(`${C.B}/scenes/${C.plan}/ops`, { op: 'start', args: { scene: 'sc01' } }), forme: sc('plan.current') },
  { outil: 'mark_clue_found', attendu: MJ, args: (C) => ({ clue_id: C.clue, plan_id: C.plan, campaign: C.id }),
    rest: (C) => post(`${C.B}/scenes/${C.plan}/ops`, { op: 'found', args: { clue: C.clue, on: true } }), forme: sc('plan.clues') },
  { outil: 'set_ambiance', nom: 'liste', attendu: MJ, args: (C) => ({ action: 'list', campaign: C.id }), rest: (C) => get(`${C.B}/ambiance`), restEtats: ['active', 'eteinte'], forme: sc('items') },
  { outil: 'set_ambiance', nom: 'jouer', attendu: MJ, args: (C) => ({ action: 'play', ambiance: C.amb, campaign: C.id }),
    rest: (C) => post(`${C.B}/ambiance/live`, { action: 'play', ambianceId: C.amb }), forme: sc('live.current.id') },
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

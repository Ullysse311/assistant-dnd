// Catalogue des outils du connecteur Claude (3.1, IA7) : version du catalogue, outils regroupés par domaine (les six
// domaines de server/domaines.js), outils dépassés et leur retrait annoncé, liste servie à `tools/list`.
//
// La spécification MCP (révisions 2025-11-25 et 2026-07-28) n'a ni groupe ni retrait d'outil : le groupe, la version du
// catalogue et l'annonce de retrait passent par `_meta` (clés « grimoire/… », ignorées par les clients qui ne les
// connaissent pas) et, pour un outil dépassé, par le début de sa description (le seul texte que le modèle lit).
// Ordre fixe : groupe après groupe, dans l'ordre ci-dessous (la révision 2026-07-28 demande une liste déterministe ;
// elle aide aussi le cache des invites).
import { z } from 'zod';

/** Version du catalogue : change quand un outil arrive, part ou change de contrat (paramètres, sortie). */
export const CATALOGUE_VERSION = '4.1';

/**
 * Groupes par domaine, dans l'ordre de la liste. Chaque outil du serveur est dans exactement un groupe (testé).
 * @type {Readonly<Record<string, { fr: string, en: string, outils: readonly string[] }>>}
 */
export const GROUPES = Object.freeze({
  compte: { fr: 'Compte et notifications', en: 'Account and notifications',
    outils: ['whoami', 'list_notifications', 'mark_notifications_read'] },
  campagne: { fr: 'Wiki et base commune', en: 'Wiki and shared base',
    outils: ['search', 'campaign_index', 'list_entries', 'get_entry', 'create_entry', 'update_entry', 'publish_entry', 'add_comment', 'delete_entry', 'recent_activity', 'ask_gm',
      // 4.3 (Bureau des scribes) : file des travaux d'écriture de la table
      'list_writing_jobs', 'take_writing_job', 'submit_writing_job'] },
  personnage: { fr: 'Personnages', en: 'Characters',
    outils: ['list_characters', 'get_character', 'list_character_actions', 'character_action', 'undo_character', 'list_spells', 'prepare_spell', 'cast_spell',
      'add_item', 'equip_item', 'item_charges', 'get_bonuses', 'update_stock', 'list_features', 'use_feature', 'get_xp', 'list_creatures',
      'list_registers', 'add_register_entry', 'give_gift', 'answer_gift', 'downtime', 'list_followers'] },
  table: { fr: 'Session à la table', en: 'Session at the table',
    outils: ['roll_dice', 'get_combat', 'next_turn', 'update_combatant', 'area_damage', 'post_session_event', 'edit_session_event', 'get_poll', 'ask_poll', 'vote_poll',
      'close_poll', 'list_roll_requests', 'request_roll', 'close_roll_request', 'list_tables', 'roll_table', 'list_shops', 'buy_from_shop',
      'session_recap_context', 'propose_slots', 'answer_slots'] },
  monde: { fr: 'Monde et règles', en: 'World and rules',
    outils: ['srd_lookup', 'srd_get', 'get_map', 'place_on_board', 'reveal_map_area', 'get_game_time', 'advance_clock'] },
  mj: { fr: 'Outils du MJ', en: 'GM tools',
    outils: ['gm_bonus', 'award_xp', 'create_monster', 'list_encounters', 'prepare_encounter', 'start_encounter', 'list_traps', 'place_trap', 'get_room',
      'list_scenes', 'advance_scene', 'mark_clue_found', 'set_ambiance'] },
});

const GROUPE_DE = new Map(Object.entries(GROUPES).flatMap(([g, x]) => x.outils.map((o) => [o, g])));
const RANG = new Map(Object.values(GROUPES).flatMap((x) => x.outils).map((o, i) => [o, i]));
/** Groupe d'un outil (null : outil hors catalogue, rangé à la fin). */
export const groupeDe = (nom) => GROUPE_DE.get(nom) || null;

/**
 * Outils dépassés : gardés une version (alias), puis retirés. `remplacant` : l'outil à utiliser ; `retireEn` : la
 * version du Grimoire qui le retire ; `depuis` : la version qui l'annonce.
 * @type {Readonly<Record<string, { remplacant: string, depuis: string, retireEn: string, comment: { fr: string, en: string } }>>}
 */
export const DEPASSES = Object.freeze({});

/**
 * Outils regroupés dans un outil proche (4.3, Bureau des scribes : le catalogue reste à 81 outils malgré les trois outils
 * de la file des travaux). Ils ne sont plus dans `tools/list` (le modèle ne les voit plus) mais répondent encore une
 * version à un appel par leur ancien nom (client qui a gardé l'ancienne liste, script), avec un avis en tête du texte ;
 * retirés en `retireEn`. `dans` : l'outil qui fait désormais la même chose ; `comment` : l'appel équivalent.
 * list_campaigns était dépassé depuis la 3.1 (annoncé retiré en 3.2) : il rejoint ce régime.
 * @type {Readonly<Record<string, { dans: string, depuis: string, retireEn: string, comment: { fr: string, en: string } }>>}
 */
export const REGROUPES = Object.freeze({
  list_campaigns: { dans: 'whoami', depuis: '4.3', retireEn: '4.4', comment: { fr: 'whoami avec members = true', en: 'whoami with members = true' } },
  list_clocks: { dans: 'get_game_time', depuis: '4.3', retireEn: '4.4', comment: { fr: 'get_game_time (section des horloges)', en: 'get_game_time (clocks section)' } },
  expedition_report_context: { dans: 'session_recap_context', depuis: '4.3', retireEn: '4.4', comment: { fr: 'session_recap_context avec expedition_id', en: 'session_recap_context with expedition_id' } },
});

/** Avis en tête du résultat d'un outil regroupé (appelé par son ancien nom). */
export function avisRegroupe(nom, lang) {
  const r = REGROUPES[nom];
  if (!r) return '';
  return lang === 'en' ? `Note: ${nom} is now part of ${r.dans} and will be removed in ${r.retireEn}: use ${r.comment.en}.` : `Note : ${nom} est regroupé dans ${r.dans} et sera retiré en ${r.retireEn} : utilise ${r.comment.fr}.`;
}

/** Début de la description d'un outil dépassé (le modèle le lit avant le reste). */
export function avisDepasse(nom, lang) {
  const d = DEPASSES[nom];
  if (!d) return '';
  return lang === 'en' ? `DEPRECATED (removed in ${d.retireEn}): use ${d.comment.en}. ` : `DÉPASSÉ (retiré en ${d.retireEn}) : utilise ${d.comment.fr}. `;
}

/**
 * JSON Schema d'entrée d'un outil (dialecte 2020-12, celui que la spécification MCP prend par défaut : pas de `$schema`
 * à transmettre). Sans paramètre : `{ type: 'object', additionalProperties: false }`, la forme recommandée.
 * @param {Record<string, any>} forme  forme zod des paramètres (comme `inputSchema` de registerTool)
 */
export function schemaEntree(forme) {
  if (!forme || !Object.keys(forme).length) return { type: 'object', additionalProperties: false };
  const js = /** @type {Record<string, any>} */ (z.toJSONSchema(z.object(forme), { target: 'draft-2020-12', io: 'input', unrepresentable: 'any' }));
  delete js.$schema;
  // objet d'entrée : les clés inconnues sont ignorées par le serveur (zod les retire), comme avant
  delete js.additionalProperties;
  return js;
}

/**
 * Liste `tools/list` : outils dans l'ordre du catalogue, avec leur groupe, la version du catalogue et l'avis de
 * retrait dans `_meta` (le `_meta` donné à l'enregistrement est gardé : vues MCP Apps…), le schéma de sortie s'il y en a.
 * @param {{ name: string, title: string, description: string, input?: Record<string, any>, annotations: any, meta?: Record<string, any>, sortie?: any }[]} outils
 * @param {(schema: any) => any} versJson  convertisseur du schéma de sortie
 */
export function listerOutils(outils, versJson) {
  const rang = (n) => (RANG.has(n) ? RANG.get(n) : 10_000);
  return [...outils].sort((a, b) => rang(a.name) - rang(b.name) || a.name.localeCompare(b.name)).map((o) => {
    const dep = DEPASSES[o.name];
    const meta = { ...(o.meta || {}), 'grimoire/groupe': groupeDe(o.name), 'grimoire/catalogue': CATALOGUE_VERSION,
      ...(dep ? { 'grimoire/depasse': { remplacant: dep.remplacant, depuis: dep.depuis, retireEn: dep.retireEn } } : {}) };
    return {
      name: o.name,
      title: o.title,
      description: o.description,
      inputSchema: schemaEntree(o.input),
      ...(o.sortie ? { outputSchema: versJson(o.sortie) } : {}),
      annotations: o.annotations,
      _meta: meta,
    };
  });
}

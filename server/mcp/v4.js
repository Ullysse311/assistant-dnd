/* 3.1 (IA2) : connecteur Claude, vingt et un outils de plus. Chacun appelle le service de l'appli avec l'acteur du
   membre (mêmes droits, mêmes refus) ; aucune règle n'est refaite ici. Ce qui modifie ou partage le dit dans sa
   description et dans sa réponse (demander d'abord) ; ce que l'appli réserve au MJ l'est aussi par le service.
   - compte : list_notifications, mark_notifications_read ;
   - wiki : ask_gm (question « Au MJ ») ;
   - personnages : give_gift, answer_gift (« Donner à… »), downtime (intermèdes), list_followers (suivants) ;
   - table : next_turn, update_combatant, area_damage (combat), edit_session_event (corriger une ligne du fil),
     propose_slots, answer_slots (disponibilités) ;
   - monde : reveal_map_area (brouillard, MJ), get_game_time (heure, date, météo), list_clocks, advance_clock ;
   - MJ : list_scenes, advance_scene, mark_clue_found (plan de session), set_ambiance (ambiance sonore).
   Le texte écrit par les membres (titres, corps, noms donnés) sort entre <member_content>. */
import { z } from 'zod';
import * as entries from '../services/entries.js';
import * as characters from '../services/characters.js';
import * as notifications from '../services/notifications.js';
import * as gifts from '../services/gifts.js';
import * as downtime from '../services/downtime.js';
import * as followers from '../services/followers.js';
import * as combatSvc from '../services/combat.js';
import * as scenes from '../services/scenes.js';
import * as ambiance from '../services/ambiance.js';
import { fullMapView } from '../services/cartes.js';
import { assertModule } from '../lib/modules.js';
import { giftWhat, GIFT_COINS } from '../../shared/gifts.js';
import { DT_ACTIVITIES } from '../../shared/downtime.js';
import { SAVE_ABILITIES } from '../../shared/zone.js';
import { DAMAGE_TYPES } from '../../shared/i18n-terms.js';
import { clockState, stepClock, splitEvents, untilParts } from '../../shared/clocks.js';
import { DAY, settingsCal, settingsDate, currentDay, dateOfDay, gameNow, hasGameTime } from '../../shared/gametime.js';
import { format as formatDate } from '../../shared/calendar.js';
import { lumiereDuMonde } from '../../shared/lumiere.js';
import { gridInfo, rleDecode, rleEncode, REV_CODES, isFogged, roomCells, neighbors } from '../../shared/mapdata.js';

export const TITLES_V4 = {
  list_notifications: { fr: 'Mes notifications', en: 'My notifications' },
  mark_notifications_read: { fr: 'Marquer des notifications lues', en: 'Mark notifications read' },
  ask_gm: { fr: 'Écrire au MJ', en: 'Write to the GM' },
  give_gift: { fr: 'Donner à un autre personnage', en: 'Give to another character' },
  answer_gift: { fr: 'Répondre à un don', en: 'Answer a gift' },
  downtime: { fr: 'Intermèdes', en: 'Downtime' },
  list_followers: { fr: 'Suivants et mercenaires', en: 'Hirelings and followers' },
  next_turn: { fr: 'Tour suivant', en: 'Next turn' },
  update_combatant: { fr: 'Dégâts, soins ou états d’une créature', en: 'Damage, healing or conditions of a creature' },
  area_damage: { fr: 'Dégâts de zone', en: 'Area damage' },
  edit_session_event: { fr: 'Corriger une ligne du fil', en: 'Fix a session log line' },
  propose_slots: { fr: 'Proposer des créneaux', en: 'Propose time slots' },
  answer_slots: { fr: 'Répondre aux créneaux', en: 'Answer time slots' },
  reveal_map_area: { fr: 'Révéler une zone de carte', en: 'Reveal a map area' },
  get_game_time: { fr: 'Temps de jeu et météo', en: 'Game time and weather' },
  list_clocks: { fr: 'Horloges', en: 'Clocks' },
  advance_clock: { fr: 'Avancer une horloge', en: 'Advance a clock' },
  list_scenes: { fr: 'Scènes du plan de session', en: 'Session plan scenes' },
  advance_scene: { fr: 'Avancer dans les scènes', en: 'Move through scenes' },
  mark_clue_found: { fr: 'Indice trouvé', en: 'Clue found' },
  set_ambiance: { fr: 'Ambiance sonore', en: 'Ambient sound' },
};

// Descriptions courtes (IA7) : ce que fait l'outil, qui peut, ce qu'il faut demander avant.
const DESC = {
  fr: {
    list_notifications: 'Tes notifications (cloche) : les plus récentes, ou les non lues. Lecture seule.',
    ln_unread: 'Seulement les non lues', ln_limit: 'Nombre (20 par défaut)',
    mark_notifications_read: 'Marque des notifications lues (ids, ou all). Seulement si l’utilisateur le demande.',
    mn_ids: 'Ids des notifications', mn_all: 'Toutes tes notifications',
    ask_gm: 'Envoie une question, un secret ou un objet aux MJ (« Au MJ » : visible d’eux et de toi seulement). Montre d’abord le texte et demande l’accord.',
    ag_title: 'Sujet', ag_text: 'Message (Markdown)', ag_kind: 'question (défaut), secret ou objet (item)', ag_character: 'Personnage concerné (facultatif)',
    give_gift: 'Donne un objet du sac ou de l’argent au personnage actif d’un autre joueur (« Donner à… »). L’objet quitte ta fiche tout de suite ; l’autre accepte ou refuse. Joueurs seulement. Demande d’abord.',
    gg_character: 'Ton personnage qui donne', gg_to: 'Personnage qui reçoit (id ou nom)', gg_item: 'Id de l’objet du sac (get_character)', gg_qty: 'Quantité (1 par défaut)',
    gg_amount: 'Somme (avec unit)', gg_unit: 'Pièces : cp, sp, ep, gp, pp', gg_note: 'Mot joint',
    answer_gift: 'Sans answer : tes dons en attente. Avec : accepter ou refuser un don reçu, annuler le tien, rendre un don accepté. Change une fiche : demande d’abord.',
    an_id: 'Id du don', an_answer: 'accept, decline, cancel (le tien) ou give_back', an_character: 'Ton personnage qui reçoit (accept ; par défaut celui choisi)',
    downtime: 'Intermèdes entre les expéditions : list (défaut), declare (activité et jours pour ton personnage, validée par le MJ), continue (projet en cours), withdraw (retirer ta demande). Demande d’abord avant d’écrire.',
    dt_action: 'list, declare, continue ou withdraw', dt_character: 'Ton personnage (declare)', dt_activity: 'craft, learn, work, rumors, shop ou other',
    dt_days: 'Jours de jeu', dt_note: 'Mot au MJ', dt_details: 'Selon l’activité : item, priceCp, recipe ; learn {kind, name} ; job, skilled ; topic ; shopId, buy [{i, qty}] ; text', dt_id: 'Id de l’intermède (continue, withdraw)',
    list_followers: 'Suivants et mercenaires que tu vois : rôle, état, solde, qui les mène, demandes de paie en attente. Lecture seule.',
    lf_expedition: 'Ceux d’une expédition (id)',
    next_turn: 'Passe au tour suivant du combat en cours (le meneur, ou celui dont c’est le tour). Vu de toute la table : demande d’abord.',
    nt_combat: 'Id du combat (facultatif : celui en cours)',
    update_combatant: 'Dégâts, soins ou états d’une créature du combat en cours (meneur ou MJ ; les états d’un personnage : son joueur). Les PV d’un personnage passent par character_action. Demande d’abord.',
    uc_who: 'Combattant (id ou nom, get_combat)', uc_damage: 'Dégâts', uc_heal: 'Soins', uc_conditions: 'États (liste complète, remplace)',
    area_damage: 'Dégâts de zone (boule de feu, souffle…) sur plusieurs combattants : un jet, la sauvegarde de chaque créature, une demande de jet aux personnages, puis appliqué. Meneur du combat. Demande d’abord.',
    ad_targets: 'Cibles (ids ou noms)', ad_damage: 'Dégâts : dés (8d6) ou total', ad_save: 'Sauvegarde : str, dex, con, int, wis ou cha', ad_dc: 'DD',
    ad_type: 'Type de dégâts (fire, cold…)', ad_half: 'Moitié si réussite (vrai par défaut)', ad_name: 'Nom de l’effet', ad_apply: 'Appliquer tout de suite (vrai par défaut) ; faux : aperçu',
    ad_zone: 'Id d’une zone en aperçu à appliquer',
    edit_session_event: 'Corrige le texte d’une ligne du fil de la session (son auteur, ou le MJ pour une ligne du groupe). Demande d’abord.',
    es_id: 'Id de la ligne', es_text: 'Nouveau texte',
    propose_slots: 'Propose des créneaux pour la prochaine session ; chacun répond oui, peut-être ou non. Visible du groupe par défaut : demande d’abord.',
    pr_title: 'Titre', pr_slots: 'Créneaux : date AAAA-MM-JJ et heure HH:MM facultative', pr_note: 'Mot', pr_vis: 'group (défaut) ou private',
    answer_slots: 'Sans answers : les créneaux ouverts et tes réponses. Avec : ta réponse (yes, maybe, no) par créneau. Demande d’abord.',
    as_id: 'Id du sondage de créneaux', as_answers: 'Réponses : numéro du créneau (1 = le premier) et yes, maybe ou no',
    reveal_map_area: 'Révèle (ou recache) une salle ou toute une carte sous brouillard (MJ ou auteur de la carte). La table la voit : demande d’abord.',
    rm_map: 'Id de la carte', rm_room: 'Salle : id, numéro ou nom (get_room)', rm_all: 'Toute la carte', rm_hide: 'Recacher au lieu de révéler', rm_announce: 'Prévenir la table (vrai par défaut)',
    get_game_time: 'Heure et date dans le monde, moment du jour, lumière du dehors, météo du jour, prochains événements programmés et horloges (menaces, projets : segments remplis) que tu vois. Lecture seule.',
    list_clocks: 'Horloges de la campagne que tu vois (menaces, projets) : segments remplis. Lecture seule.',
    advance_clock: 'Avance (ou recule) une horloge de quelques segments (qui peut la modifier : son auteur, en général le MJ). Visible de la table si elle est montrée : demande d’abord.',
    ac_id: 'Id de l’horloge', ac_by: 'Segments (1 par défaut ; négatif : recule)',
    list_scenes: 'Plan de session en scènes (MJ) : celui de la session en cours (ou un plan donné), scènes, scène en cours, indices et ceux trouvés ; sans plan, la liste. Lecture seule.',
    ls_plan: 'Id du plan (facultatif)',
    advance_scene: 'Conduit le plan (MJ) : next (scène suivante, défaut), start, played, skip ou reset d’une scène. Ne montre rien aux joueurs.',
    as_op: 'next, start, played, skip ou reset', as_scene: 'Id de la scène (sauf next)', as_plan: 'Id du plan (facultatif : celui de la session)',
    mark_clue_found: 'Note qu’un indice du plan a été trouvé (ou l’annule) (MJ). Ne le publie pas : publish_entry le montre au groupe.',
    mc_clue: 'Id de l’indice', mc_found: 'Trouvé (vrai par défaut)', mc_scene: 'Scène où il a été trouvé',
    set_ambiance: 'Ambiance sonore de l’écran de table (MJ, ou organisateur d’une campagne entre joueurs : ambiances de la table) : list, play une ambiance, stop, cut, pause, resume, volume. La table l’entend : demande d’abord.',
    sa_action: 'list, play, stop, cut, pause, resume ou volume', sa_ambiance: 'Ambiance (id ou nom)', sa_volume: 'Volume 0 à 100',
  },
  en: {
    list_notifications: 'Your notifications (bell): the latest, or the unread ones. Read-only.',
    ln_unread: 'Unread only', ln_limit: 'How many (default 20)',
    mark_notifications_read: 'Mark notifications read (ids, or all). Only when the user asks.',
    mn_ids: 'Notification ids', mn_all: 'All your notifications',
    ask_gm: 'Send a question, a secret or an item to the GMs (“To the GM”: seen by them and you only). Show the text first and ask for consent.',
    ag_title: 'Subject', ag_text: 'Message (Markdown)', ag_kind: 'question (default), secret or item', ag_character: 'Character concerned (optional)',
    give_gift: 'Give an item from the bag, or money, to another player’s active character (“Give to…”). It leaves your sheet at once; they accept or decline. Players only. Ask first.',
    gg_character: 'Your giving character', gg_to: 'Receiving character (id or name)', gg_item: 'Bag item id (get_character)', gg_qty: 'Quantity (default 1)',
    gg_amount: 'Amount (with unit)', gg_unit: 'Coins: cp, sp, ep, gp, pp', gg_note: 'Note',
    answer_gift: 'Without answer: your pending gifts. With it: accept or decline a gift you received, cancel yours, give back an accepted gift. Changes a sheet: ask first.',
    an_id: 'Gift id', an_answer: 'accept, decline, cancel (yours) or give_back', an_character: 'Your receiving character (accept; default: the chosen one)',
    downtime: 'Downtime between expeditions: list (default), declare (activity and days for your character, approved by the GM), continue (ongoing project), withdraw (take back your request). Ask first before writing.',
    dt_action: 'list, declare, continue or withdraw', dt_character: 'Your character (declare)', dt_activity: 'craft, learn, work, rumors, shop or other',
    dt_days: 'Game days', dt_note: 'Note to the GM', dt_details: 'Per activity: item, priceCp, recipe; learn {kind, name}; job, skilled; topic; shopId, buy [{i, qty}]; text', dt_id: 'Downtime id (continue, withdraw)',
    list_followers: 'Hirelings and followers you can see: role, state, wage, who leads them, pending pay requests. Read-only.',
    lf_expedition: 'Those of an expedition (id)',
    next_turn: 'Move to the next turn of the current combat (the combat leader, or whoever’s turn it is). Seen by the whole table: ask first.',
    nt_combat: 'Combat id (optional: the current one)',
    update_combatant: 'Damage, healing or conditions of a creature in the current combat (combat leader or GM; a character’s conditions: its player). A character’s HP go through character_action. Ask first.',
    uc_who: 'Combatant (id or name, get_combat)', uc_damage: 'Damage', uc_heal: 'Healing', uc_conditions: 'Conditions (full list, replaces)',
    area_damage: 'Area damage (fireball, breath…) on several combatants: one roll, each creature’s save, a roll request to characters, then applied. Combat leader. Ask first.',
    ad_targets: 'Targets (ids or names)', ad_damage: 'Damage: dice (8d6) or total', ad_save: 'Save: str, dex, con, int, wis or cha', ad_dc: 'DC',
    ad_type: 'Damage type (fire, cold…)', ad_half: 'Half on a success (default true)', ad_name: 'Effect name', ad_apply: 'Apply at once (default true); false: preview',
    ad_zone: 'Id of a previewed zone to apply',
    edit_session_event: 'Fix the text of a session log line (its author, or the GM for a group line). Ask first.',
    es_id: 'Line id', es_text: 'New text',
    propose_slots: 'Propose time slots for the next session; everyone answers yes, maybe or no. Seen by the group by default: ask first.',
    pr_title: 'Title', pr_slots: 'Slots: date YYYY-MM-DD and optional time HH:MM', pr_note: 'Note', pr_vis: 'group (default) or private',
    answer_slots: 'Without answers: open slot polls and your answers. With them: your answer (yes, maybe, no) per slot. Ask first.',
    as_id: 'Slot poll id', as_answers: 'Answers: slot number (1 = first) and yes, maybe or no',
    reveal_map_area: 'Reveal (or hide again) a room or a whole fogged map (GM or the map’s author). The table sees it: ask first.',
    rm_map: 'Map id', rm_room: 'Room: id, number or name (get_room)', rm_all: 'The whole map', rm_hide: 'Hide instead of reveal', rm_announce: 'Tell the table (default true)',
    get_game_time: 'Time and date in the world, time of day, outdoor light, today’s weather, upcoming scheduled events and clocks (threats, projects: filled segments) you can see. Read-only.',
    list_clocks: 'Campaign clocks you can see (threats, projects): filled segments. Read-only.',
    advance_clock: 'Advance (or roll back) a clock by a few segments (whoever may edit it: its author, usually the GM). Seen by the table if shown: ask first.',
    ac_id: 'Clock id', ac_by: 'Segments (default 1; negative: back)',
    list_scenes: 'Scene-by-scene session plan (GM): the current session’s plan (or a given one), scenes, current scene, clues and those found; without a plan, the list. Read-only.',
    ls_plan: 'Plan id (optional)',
    advance_scene: 'Run the plan (GM): next (next scene, default), start, played, skip or reset a scene. Shows nothing to players.',
    as_op: 'next, start, played, skip or reset', as_scene: 'Scene id (except next)', as_plan: 'Plan id (optional: the session’s)',
    mark_clue_found: 'Note that a plan clue was found (or undo it) (GM). Does not publish it: publish_entry shows it to the group.',
    mc_clue: 'Clue id', mc_found: 'Found (default true)', mc_scene: 'Scene where it was found',
    set_ambiance: 'Ambient sound on the table screen (GM, or an organizer of a players-run campaign: the table’s ambiences): list, play an ambience, stop, cut, pause, resume, volume. The table hears it: ask first.',
    sa_action: 'list, play, stop, cut, pause, resume or volume', sa_ambiance: 'Ambience (id or name)', sa_volume: 'Volume 0 to 100',
  },
};

// ---------------------------------------------------------------- schémas de sortie (IA4)
const o = (forme = {}) => z.looseObject(forme);
const S = z.string(), N = z.number(), B = z.boolean();
const liste = (forme) => z.array(o(forme));
const combatSortie = o({ id: S, round: N, turnId: S.nullable(), order: liste({ id: S, name: S }) });
const planSortie = o({ id: S, title: S, status: S, current: S.nullable(), scenes: liste({ id: S, title: S, status: S }), clues: liste({ id: S, found: B }) });
const persoSortie = o({ id: S, name: S });
export const SORTIES_V4 = {
  list_notifications: o({ items: liste({ id: S, kind: S, read: B, createdAt: S, title: S }), unread: N }),
  mark_notifications_read: o({ ok: B, unread: N }),
  ask_gm: o({ entry: o({ id: S, type: S, title: S, visibility: S }) }),
  give_gift: o({ gift: o({ id: S, kind: S, status: S }), character: persoSortie.nullable() }),
  answer_gift: o({ gifts: z.array(o({ id: S, kind: S, status: S })).optional(), gift: o({ id: S, kind: S, status: S }).optional(), character: persoSortie.nullable().optional() }),
  downtime: o({ items: liste({ id: S, title: S, status: S }).optional(), entry: o({ id: S, title: S, status: S }).optional() }),
  list_followers: o({ items: liste({ id: S, name: S, role: S, status: S }), dues: z.array(z.any()) }),
  next_turn: o({ combat: combatSortie }),
  update_combatant: o({ combat: combatSortie }),
  area_damage: o({ combat: combatSortie, zone: o({ id: S, total: N, applied: B }).nullable() }),
  edit_session_event: o({ entry: o({ id: S, sessionId: S.nullable(), version: N }) }),
  propose_slots: o({ calendar: o({ id: S, title: S, visibility: S, slots: liste({ date: S }) }) }),
  answer_slots: o({ calendars: liste({ id: S, title: S }).optional(), calendar: o({ id: S, title: S }).optional() }),
  reveal_map_area: o({ map: o({ id: S, title: S }), changed: N, revealed: N, total: N }),
  get_game_time: o({ active: B, minute: N, phase: S, light: S, day: N.nullable(), date: S.nullable(), weather: o({ word: S }), events: liste({ id: S, title: S, at: N }),
    clocks: liste({ id: S, title: S, segments: N, filled: N, full: B, visibility: S }) }),
  list_clocks: o({ items: liste({ id: S, title: S, segments: N, filled: N, full: B, visibility: S }) }),
  advance_clock: o({ clock: o({ id: S, title: S, segments: N, filled: N, full: B, before: N }) }),
  list_scenes: o({ plan: planSortie.nullable(), plans: liste({ id: S, title: S, status: S }) }),
  advance_scene: o({ plan: planSortie }),
  mark_clue_found: o({ plan: planSortie, clueId: S, found: B }),
  set_ambiance: o({ live: o({ playing: B, paused: B, master: N, current: o({ id: S, name: S }).nullable() }), items: liste({ id: S, name: S }).optional() }),
};

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const hhmm = (minute) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

/** Enregistre les outils de la 3.1 (mêmes aides que registerV3, plus combatVue : texte et contenu d'un combat). */
export function registerV4(K) {
  const { ctx, user, lang, T, F, tool, ok, localError, actorIn, actorForEntry, campaignArg, RO, ADD, EDIT, myCampaigns, combatVue, slimChar, when } = K;
  const D = DESC[lang];
  const L = (fr, en) => (lang === 'en' ? en : fr);
  const C = L(' : ', ': ');
  const mi = F.memberInline;
  const ID = z.string().min(1).max(64);
  /** Écriture sans effacement, rejouable sans dommage (marquer lu). */
  const IDEM = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
  /** Trouve un élément d'une liste par id, puis par nom exact, puis par début de nom (sans accents ni casse). */
  function pick(list, q, nameOf, what) {
    const s = String(q ?? '').trim();
    const hit = list.find((x) => x.id === s) || list.find((x) => norm(nameOf(x)) === norm(s));
    if (hit) return hit;
    const m = list.filter((x) => norm(nameOf(x)).startsWith(norm(s)));
    if (m.length === 1) return m[0];
    const names = list.map((x) => `${nameOf(x)} (${x.id})`).slice(0, 30).join(', ');
    if (m.length > 1) throw localError(400, 'ambiguous', L(`${what} ambigu : « ${s} ». Précise parmi : ${m.map((x) => `${nameOf(x)} (${x.id})`).join(', ')}.`, `Ambiguous ${what}: “${s}”. Pick one of: ${m.map((x) => `${nameOf(x)} (${x.id})`).join(', ')}.`));
    throw localError(404, 'not_found', L(`${what} introuvable : « ${s} »${names ? `. Possibles : ${names}` : ''}.`, `${what} not found: “${s}”${names ? `. Available: ${names}` : ''}.`));
  }

  // ============================================================ compte : notifications
  tool('list_notifications', { hints: RO, description: D.list_notifications,
    input: { unread_only: z.boolean().default(false).describe(D.ln_unread), limit: z.number().int().min(1).max(50).default(20).describe(D.ln_limit), campaign: campaignArg } },
  async ({ unread_only, limit, campaign }) => {
    const cid = campaign ? actorIn(campaign).campaignId : undefined;
    const names = new Map(myCampaigns().map((c) => [c.id, c.name]));
    const rows = notifications.list(ctx, user.id, { campaignId: cid, unread: unread_only, limit });
    const unread = notifications.unreadCount(ctx, user.id, cid || null);
    const items = rows.map((n) => { const r = notifications.render(n.kind, n.payload, lang); return { id: n.id, kind: n.kind, campaignId: n.campaignId || null, read: !!n.readAt, createdAt: n.createdAt, title: String(r.title || ''), body: String(r.body || '') }; });
    const lines = [L(`# Notifications (${items.length} ; ${unread} non lue${unread > 1 ? 's' : ''})`, `# Notifications (${items.length}; ${unread} unread)`), ''];
    if (!items.length) lines.push(L('Rien à signaler.', 'Nothing new.'));
    // titre et texte : ils reprennent des titres, des noms et des extraits écrits par les membres (balisés)
    for (const n of items) lines.push(`- ${n.read ? '' : L('**non lue** · ', '**unread** · ')}${when(n.createdAt)}${n.campaignId && names.has(n.campaignId) ? ` · ${names.get(n.campaignId)}` : ''} — ${mi(`${n.title}${n.body ? ` — ${n.body}` : ''}`)} — id \`${n.id}\``);
    return ok(lines.join('\n'), { items, unread });
  });

  tool('mark_notifications_read', { hints: IDEM, description: D.mark_notifications_read,
    input: { ids: z.array(z.string().min(1).max(40)).max(200).optional().describe(D.mn_ids), all: z.boolean().default(false).describe(D.mn_all) } },
  async ({ ids, all }) => {
    if (!all && !ids?.length) throw localError(400, 'bad_request', L('Donne des ids, ou all: true.', 'Give ids, or all: true.'));
    notifications.markRead(ctx, user.id, all ? 'all' : ids);
    const unread = notifications.unreadCount(ctx, user.id, null);
    return ok(L(`Fait. Il te reste ${unread} notification${unread > 1 ? 's' : ''} non lue${unread > 1 ? 's' : ''}.`, `Done. ${unread} unread notification${unread === 1 ? '' : 's'} left.`), { ok: true, unread });
  });

  // ============================================================ wiki : question au MJ
  tool('ask_gm', { hints: ADD, description: D.ask_gm,
    input: {
      title: z.string().min(1).max(200).describe(D.ag_title), text: z.string().max(5000).default('').describe(D.ag_text),
      kind: z.enum(['question', 'secret', 'item']).default('question').describe(D.ag_kind), character_id: ID.optional().describe(D.ag_character), campaign: campaignArg,
    } },
  async ({ title, text, kind, character_id, campaign }) => {
    const actor = actorIn(campaign);
    const e = entries.create(ctx, actor, { type: 'question', title, body: text, visibility: 'gm', ...(character_id ? { characterId: character_id } : {}), data: { kind, resolved: false } });
    return ok(L(`Envoyé aux MJ (visible d’eux et de toi seulement) : ${mi(e.title)} — id \`${e.id}\`. Leur réponse arrivera en commentaire et dans tes notifications.`,
      `Sent to the GMs (seen by them and you only): ${mi(e.title)} — id \`${e.id}\`. Their answer will come as a comment and in your notifications.`),
    { entry: { id: e.id, type: e.type, title: e.title, visibility: e.visibility } });
  });

  // ============================================================ personnages : dons, intermèdes, suivants
  const giftLine = (g) => {
    const what = mi(giftWhat(g, lang));
    const st = { pending: L('en attente', 'pending'), accepted: L('accepté', 'accepted'), declined: L('refusé', 'declined'), cancelled: L('annulé', 'cancelled'), returned: L('rendu', 'returned') }[g.status] || g.status;
    const mine = g.from.userId === user.id;
    return `- ${what} — ${mine ? L(`de toi (${g.from.name}) à ${g.to.name} (${g.to.userName})`, `from you (${g.from.name}) to ${g.to.name} (${g.to.userName})`) : L(`de ${g.from.name} (${g.from.userName}) à ${g.to.name}`, `from ${g.from.name} (${g.from.userName}) to ${g.to.name}`)} · ${st}${g.note ? ` · ${mi(g.note)}` : ''} — id \`${g.id}\``;
  };
  const giftOut = (g) => ({ id: g.id, kind: g.kind, status: g.status, what: giftWhat(g, lang), from: { characterId: g.from.characterId, name: g.from.name, userName: g.from.userName }, to: { characterId: g.to.characterId, name: g.to.name, userName: g.to.userName }, note: g.note || '' });

  tool('give_gift', { hints: EDIT, description: D.give_gift,
    input: {
      character_id: ID.describe(D.gg_character), to: z.string().min(1).max(120).describe(D.gg_to),
      item_id: z.string().min(1).max(64).optional().describe(D.gg_item), qty: z.number().int().min(1).max(9999).optional().describe(D.gg_qty),
      amount: z.number().int().min(1).optional().describe(D.gg_amount), unit: z.enum(Object.keys(GIFT_COINS)).optional().describe(D.gg_unit),
      note: z.string().max(200).optional().describe(D.gg_note), campaign: campaignArg,
    } },
  async ({ character_id, to, item_id, qty, amount, unit, note, campaign }) => {
    const actor = actorIn(campaign);
    if (!item_id && amount === undefined) throw localError(400, 'bad_request', L('Donne un objet (item_id) ou une somme (amount et unit).', 'Give an item (item_id) or an amount (amount and unit).'));
    const target = pick(characters.list(ctx, actor, {}).filter((c) => c.id !== character_id), to, (c) => c.name, L('Personnage', 'Character'));
    const r = await gifts.offer(ctx, actor, { characterId: character_id, to: target.id, ...(amount !== undefined ? { amount, unit: unit || 'gp' } : { itemId: item_id, qty }), note });
    const g = r.gift;
    const done = g.status === 'accepted';
    return ok(L(`${done ? 'Donné' : 'Don proposé'} à ${target.name} : ${mi(giftWhat(g, lang))}. ${done ? 'Entre tes personnages, il est arrivé tout de suite.' : 'Il a quitté ta fiche ; il revient si l’autre refuse (ou si tu l’annules avec answer_gift).'} — id \`${g.id}\``,
      `${done ? 'Given' : 'Gift offered'} to ${target.name}: ${mi(giftWhat(g, lang))}. ${done ? 'Between your characters, it arrived at once.' : 'It left your sheet; it comes back if they decline (or if you cancel it with answer_gift).'} — id \`${g.id}\``),
    { gift: giftOut(g), character: r.character ? slimChar(r.character) : null });
  });

  tool('answer_gift', { hints: EDIT, description: D.answer_gift,
    input: {
      gift_id: ID.optional().describe(D.an_id), answer: z.enum(['accept', 'decline', 'cancel', 'give_back']).optional().describe(D.an_answer),
      character_id: ID.optional().describe(D.an_character), campaign: campaignArg,
    } },
  async ({ gift_id, answer, character_id, campaign }) => {
    const actor = actorIn(campaign);
    if (!answer) {
      const list = gifts.list(ctx, actor);
      const pending = list.filter((g) => g.status === 'pending');
      const lines = [L(`# Dons (${pending.length} en attente)`, `# Gifts (${pending.length} pending)`), '', ...(list.length ? list.map(giftLine) : [L('Aucun don.', 'No gifts.')])];
      return ok(lines.join('\n'), { gifts: list.map(giftOut) });
    }
    if (!gift_id) throw localError(400, 'bad_request', L('Donne l’id du don (answer_gift sans answer les liste).', 'Give the gift id (answer_gift without answer lists them).'));
    const r = answer === 'accept' ? await gifts.accept(ctx, actor, gift_id, { characterId: character_id })
      : answer === 'decline' ? await gifts.decline(ctx, actor, gift_id)
        : answer === 'cancel' ? await gifts.cancel(ctx, actor, gift_id) : await gifts.giveBack(ctx, actor, gift_id);
    const said = { accept: L('Accepté', 'Accepted'), decline: L('Refusé : il revient à son donneur', 'Declined: it goes back to its giver'), cancel: L('Annulé : il revient sur ta fiche', 'Cancelled: it is back on your sheet'), give_back: L('Rendu à son donneur', 'Given back to its giver') }[answer];
    return ok(`${said}${C}${mi(giftWhat(r.gift, lang))} — id \`${r.gift.id}\``, { gift: giftOut(r.gift), character: r.character ? slimChar(r.character) : null });
  });

  const dtOut = (e) => ({ id: e.id, title: e.title, status: e.data?.status || 'pending', characterId: e.data?.characterId || null, characterName: e.data?.characterName || null, activity: e.data?.activity || null, ask: e.data?.ask ?? null, done: e.data?.done ?? 0, need: e.data?.need ?? null });
  const DT_ST = { pending: L('en attente du MJ', 'waiting for the GM'), progress: L('en cours', 'in progress'), done: L('terminé', 'done'), rejected: L('refusé', 'rejected'), cancelled: L('retiré', 'withdrawn') };
  const dtLine = (x) => `- ${mi(x.title)} — ${x.characterName || '?'} · ${DT_ST[x.status] || x.status}${x.need ? ` · ${x.done}/${x.need} ${L('jours', 'days')}` : x.ask ? ` · ${x.ask} ${L('jours demandés', 'days asked')}` : ''} — id \`${x.id}\``;
  tool('downtime', { hints: ADD, description: D.downtime,
    input: {
      action: z.enum(['list', 'declare', 'continue', 'withdraw']).default('list').describe(D.dt_action),
      character_id: ID.optional().describe(D.dt_character), activity: z.enum(DT_ACTIVITIES).optional().describe(D.dt_activity),
      days: z.number().int().min(1).max(999).optional().describe(D.dt_days), note: z.string().max(500).optional().describe(D.dt_note),
      details: z.looseObject({}).optional().describe(D.dt_details), id: ID.optional().describe(D.dt_id), campaign: campaignArg,
    } },
  async ({ action, character_id, activity, days, note, details, id, campaign }) => {
    const actor = id && action !== 'declare' ? actorForEntry(id, campaign) : actorIn(campaign);
    if (action === 'list') {
      downtime.rules(ctx, actor); // module « Intermèdes » éteint : refus clair (module_off)
      const items = entries.list(ctx, actor, { type: 'downtime', full: true, limit: 50 }).items.map(dtOut);
      return ok([L(`# Intermèdes (${items.length})`, `# Downtime (${items.length})`), '', ...(items.length ? items.map(dtLine) : [L('Aucun intermède.', 'No downtime.')])].join('\n'), { items });
    }
    let e;
    if (action === 'declare') {
      if (!activity || !days) throw localError(400, 'bad_request', L('Donne activity et days (et character_id).', 'Give activity and days (and character_id).'));
      // champs propres à l'activité : passés tels quels au service, qui les contrôle (et en refuse la forme fausse)
      e = downtime.declare(ctx, actor, { ...(details || {}), characterId: character_id, activity, days, note });
    } else {
      if (!id) throw localError(400, 'bad_request', L('Donne l’id de l’intermède.', 'Give the downtime id.'));
      e = action === 'continue' ? downtime.resume(ctx, actor, id, { days }) : downtime.cancel(ctx, actor, id);
    }
    const x = dtOut(e);
    const said = { declare: L('Intermède déclaré, en attente du MJ', 'Downtime declared, waiting for the GM'), continue: L('Nouvelle étape demandée au MJ', 'New step asked of the GM'), withdraw: L('Demande retirée', 'Request withdrawn') }[action];
    return ok(`${said}${C}\n${dtLine(x)}`, { entry: x });
  });

  tool('list_followers', { hints: RO, description: D.list_followers,
    input: { expedition_id: ID.optional().describe(D.lf_expedition), campaign: campaignArg } },
  async ({ expedition_id, campaign }) => {
    const actor = actorIn(campaign);
    const r = followers.list(ctx, actor, expedition_id ? { expedition: expedition_id } : {});
    const gp = (cp) => `${Math.round((Number(cp) || 0) / 10) / 10} ${L('po', 'gp')}`;
    const lines = [L(`# Suivants (${r.items.length})`, `# Followers (${r.items.length})`), ''];
    if (!r.items.length) lines.push(L('Aucun suivant que tu vois.', 'No follower you can see.'));
    for (const f of r.items) {
      const bits = [f.role, f.status, f.hpState ? L(`santé ${f.hpState}`, `health ${f.hpState}`) : null, f.ctrlName ? L(`mené par ${f.ctrlName}`, `led by ${f.ctrlName}`) : null,
        f.expedition ? `${L('expédition', 'expedition')} ${mi(f.expedition.title)}` : null, f.owedCp ? L(`dû ${gp(f.owedCp)}`, `owed ${gp(f.owedCp)}`) : null, f.conditions?.length ? f.conditions.join(', ') : null].filter(Boolean);
      lines.push(`- ${mi(f.name)} — ${bits.join(' · ')} — id \`${f.id}\``);
    }
    if (r.dues.length) lines.push('', L('## Demandes de paie qui t’attendent', '## Pay requests waiting for you'), ...r.dues.map((d) => `- ${mi(d.follower)} · ${gp(d.cp)}`));
    const items = r.items.map((f) => ({ id: f.id, name: f.name, role: f.role, status: f.status, hpState: f.hpState || null, ctrlName: f.ctrlName || null, expeditionId: f.expeditionId, owedCp: f.owedCp || 0, mine: !!f.mine }));
    return ok(lines.join('\n'), { items, dues: r.dues.map((d) => ({ followerId: d.followerId, follower: d.follower, cp: d.cp ?? null, id: d.id ?? null })) });
  });

  // ============================================================ table : combat
  /** Combat visé : celui donné, sinon celui en cours (erreur claire sinon). */
  function combatOf(actor, id) {
    const cb = id ? combatSvc.get(ctx, actor, id) : combatSvc.current(ctx, actor);
    if (!cb || cb.status !== 'active') throw localError(404, 'no_combat', L('Aucun combat en cours (get_combat).', 'No combat in progress (get_combat).'));
    return cb;
  }
  const combatant = (cb, q) => pick(cb.order, q, (c) => c.name, L('Combattant', 'Combatant'));
  const reply = (actor, id, head, extra = {}) => {
    const v = combatVue(actor, combatSvc.get(ctx, actor, id));
    return ok(`${head}\n\n${v.text}`, { combat: v.combat, ...extra });
  };

  tool('next_turn', { hints: EDIT, description: D.next_turn, input: { combat_id: ID.optional().describe(D.nt_combat), campaign: campaignArg } },
  async ({ combat_id, campaign }) => {
    const actor = actorIn(campaign);
    const cb = combatOf(actor, combat_id);
    await combatSvc.op(ctx, actor, cb.id, 'next', {});
    return reply(actor, cb.id, L('Tour suivant (vu de toute la table).', 'Next turn (seen by the whole table).'));
  });

  tool('update_combatant', { hints: EDIT, description: D.update_combatant,
    input: {
      combatant: z.string().min(1).max(80).describe(D.uc_who), damage: z.number().int().min(0).max(9999).optional().describe(D.uc_damage),
      heal: z.number().int().min(0).max(9999).optional().describe(D.uc_heal), conditions: z.array(z.string().min(1).max(40)).max(15).optional().describe(D.uc_conditions),
      combat_id: ID.optional().describe(D.nt_combat), campaign: campaignArg,
    } },
  async ({ combatant: who, damage, heal, conditions, combat_id, campaign }) => {
    const actor = actorIn(campaign);
    const cb = combatOf(actor, combat_id);
    const c = combatant(cb, who);
    if (damage === undefined && heal === undefined && !conditions) throw localError(400, 'bad_request', L('Donne damage, heal ou conditions.', 'Give damage, heal or conditions.'));
    if ((damage !== undefined || heal !== undefined) && c.kind === 'pc') throw localError(400, 'bad_request', L(`Les PV d’un personnage se changent sur sa fiche : character_action (damage ou heal) sur ${c.name}, par son joueur.`, `A character’s HP change on its sheet: character_action (damage or heal) on ${c.name}, by its player.`));
    const done = [];
    if (damage !== undefined || heal !== undefined) {
      const d = (damage || 0) - (heal || 0);
      await combatSvc.op(ctx, actor, cb.id, 'update', { id: c.id, damage: d });
      done.push(d >= 0 ? L(`${d} dégâts`, `${d} damage`) : L(`${-d} PV soignés`, `${-d} HP healed`));
    }
    if (conditions) { await combatSvc.op(ctx, actor, cb.id, 'conditions', { id: c.id, conditions }); done.push(L('états mis à jour', 'conditions updated')); }
    return reply(actor, cb.id, `${c.name}${C}${done.join(', ')}.`);
  });

  tool('area_damage', { hints: EDIT, description: D.area_damage,
    input: {
      targets: z.array(z.string().min(1).max(80)).min(1).max(40).optional().describe(D.ad_targets), damage: z.union([z.string().min(1).max(40), z.number().int().min(0).max(999)]).optional().describe(D.ad_damage),
      save: z.enum(SAVE_ABILITIES).optional().describe(D.ad_save), dc: z.number().int().min(1).max(40).optional().describe(D.ad_dc),
      type: z.enum(DAMAGE_TYPES.map((d) => d.id)).optional().describe(D.ad_type), half: z.boolean().default(true).describe(D.ad_half),
      name: z.string().max(60).optional().describe(D.ad_name), apply: z.boolean().default(true).describe(D.ad_apply), zone_id: ID.optional().describe(D.ad_zone),
      combat_id: ID.optional().describe(D.nt_combat), campaign: campaignArg,
    } },
  async ({ targets, damage, save, dc, type, half, name, apply, zone_id, combat_id, campaign }) => {
    const actor = actorIn(campaign);
    const cb = combatOf(actor, combat_id);
    let zid = zone_id;
    if (!zid) {
      if (!targets?.length || damage === undefined) throw localError(400, 'bad_request', L('Donne targets et damage (ou zone_id pour appliquer une zone en aperçu).', 'Give targets and damage (or zone_id to apply a previewed zone).'));
      const ids = targets.map((q) => combatant(cb, q).id);
      const before = new Set((cb.zones || []).map((z0) => z0.id));
      const after = await combatSvc.op(ctx, actor, cb.id, 'zone', { targets: ids, ...(typeof damage === 'number' ? { given: damage } : { expr: damage }), ...(save ? { ab: save, dc, half } : {}), type, name });
      zid = (after.zones || []).find((z0) => !before.has(z0.id) && z0.lead)?.id || null;
      if (apply && zid) await combatSvc.op(ctx, actor, cb.id, 'zoneApply', { zone: zid });
    } else await combatSvc.op(ctx, actor, cb.id, 'zoneApply', { zone: zid });
    const fresh = combatSvc.get(ctx, actor, cb.id);
    const z0 = (fresh.zones || []).find((x) => x.id === zid) || null;
    const rows = z0?.rows || [];
    const head = [z0 ? `${z0.name}${C}${z0.total}${z0.type ? ` (${z0.type})` : ''}${z0.ab ? ` · ${L('sauvegarde', 'save')} ${z0.ab.toUpperCase()} ${L('DD', 'DC')} ${z0.dc}` : ''} — ${z0.applied ? L('appliqué', 'applied') : L(`aperçu (zone_id \`${z0.id}\` pour l’appliquer)`, `preview (zone_id \`${z0.id}\` to apply it)`)}` : L('Zone appliquée.', 'Area applied.'),
      ...rows.map((r) => `- ${r.name}${C}${r.dmg} ${L('dégâts', 'damage')}${r.ok === true ? L(' (réussite)', ' (success)') : r.ok === false && z0?.ab ? L(' (échec)', ' (fail)') : ''}`),
      ...(z0?.pcs?.length ? [L(`Personnages : une demande de jet de sauvegarde leur est envoyée ; ils subissent les dégâts sur leur fiche.`, 'Characters: a saving throw request was sent to them; they take the damage on their sheet.')] : [])];
    return reply(actor, cb.id, head.join('\n'), { zone: z0 ? { id: z0.id, total: z0.total, applied: !!z0.applied, rows: rows.map((r) => ({ id: r.id, name: r.name, dmg: r.dmg, ok: r.ok ?? null })) } : null });
  });

  // ============================================================ table : fil de la session, créneaux
  tool('edit_session_event', { hints: EDIT, description: D.edit_session_event,
    input: { id: ID.describe(D.es_id), text: z.string().min(1).max(5000).describe(D.es_text), campaign: campaignArg } },
  async ({ id, text, campaign }) => {
    const actor = actorForEntry(id, campaign);
    const cur = entries.get(ctx, actor, id, { withContext: false });
    if (cur.type !== 'event' || !cur.sessionId) throw localError(400, 'bad_request', L('Ce n’est pas une ligne du fil de la session.', 'This is not a session log line.'));
    const e = entries.update(ctx, actor, id, { title: text.split('\n')[0].slice(0, 120), body: text }, { ifVersion: cur.version });
    return ok(L(`Ligne corrigée (${e.visibility === 'group' ? 'visible du groupe' : e.visibility === 'gm' ? 'visible des MJ' : 'seulement toi'}) : ${mi(text)} — id \`${e.id}\``, `Line fixed (${e.visibility === 'group' ? 'seen by the group' : e.visibility === 'gm' ? 'seen by the GMs' : 'only you'}): ${mi(text)} — id \`${e.id}\``),
      { entry: { id: e.id, sessionId: e.sessionId || null, visibility: e.visibility, version: e.version } });
  });

  const ANS = { yes: L('oui', 'yes'), maybe: L('peut-être', 'maybe'), no: L('non', 'no') };
  const slotsOf = (e) => (Array.isArray(e.data?.slots) ? e.data.slots : []);
  const calOut = (e) => {
    const answers = e.data?.answers && typeof e.data.answers === 'object' ? e.data.answers : {};
    const mine = answers[user.id] || {};
    return {
      id: e.id, title: e.title, visibility: e.visibility, chosen: Number.isInteger(e.data?.chosen) ? e.data.chosen + 1 : null,
      slots: slotsOf(e).map((s, i) => { const vals = Object.values(answers).map((a) => a?.[i]); return { n: i + 1, date: s.date, time: s.time || null, yes: vals.filter((v) => v === 'yes').length, maybe: vals.filter((v) => v === 'maybe').length, no: vals.filter((v) => v === 'no').length, mine: mine[i] || null }; }),
    };
  };
  const calText = (c) => [`## ${mi(c.title)} — id \`${c.id}\`${c.chosen ? L(` · créneau choisi : ${c.chosen}`, ` · chosen slot: ${c.chosen}`) : ''}`,
    ...c.slots.map((s) => `${s.n}. ${s.date}${s.time ? ` ${s.time}` : ''} — ${ANS.yes} ${s.yes} · ${ANS.maybe} ${s.maybe} · ${ANS.no} ${s.no}${s.mine ? L(` · ta réponse : ${ANS[s.mine]}`, ` · your answer: ${ANS[s.mine]}`) : ''}`)].join('\n');

  tool('propose_slots', { hints: ADD, description: D.propose_slots,
    input: {
      title: z.string().min(1).max(160).describe(D.pr_title),
      slots: z.array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/).optional() })).min(1).max(12).describe(D.pr_slots),
      note: z.string().max(2000).default('').describe(D.pr_note), visibility: z.enum(['group', 'private']).default('group').describe(D.pr_vis), campaign: campaignArg,
    } },
  async ({ title, slots, note, visibility, campaign }) => {
    const actor = actorIn(campaign);
    const e = entries.create(ctx, actor, { type: 'calendar', title, body: note, visibility, collab: true, data: { slots: slots.map((s) => ({ date: s.date, time: s.time || '' })), answers: {}, chosen: null } });
    const c = calOut(e);
    return ok(`${L(visibility === 'group' ? 'Créneaux proposés au groupe : chacun peut répondre.' : 'Créneaux enregistrés (seulement toi : publish_entry pour les montrer).', visibility === 'group' ? 'Slots proposed to the group: everyone can answer.' : 'Slots saved (only you: publish_entry to show them).')}\n\n${calText(c)}`,
      { calendar: { id: c.id, title: c.title, visibility: c.visibility, slots: c.slots } });
  });

  tool('answer_slots', { hints: EDIT, description: D.answer_slots,
    input: {
      id: ID.optional().describe(D.as_id),
      answers: z.array(z.object({ slot: z.number().int().min(1).max(12), answer: z.enum(['yes', 'maybe', 'no']) })).min(1).max(12).optional().describe(D.as_answers), campaign: campaignArg,
    } },
  async ({ id, answers, campaign }) => {
    if (!id || !answers) {
      const actor = id ? actorForEntry(id, campaign) : actorIn(campaign);
      assertModule(ctx, actor, 'dispos'); // la liste filtre en silence les créneaux d'un module éteint : refus clair (module_off)
      const list = (id ? [entries.get(ctx, actor, id, { withContext: false })] : entries.list(ctx, actor, { type: 'calendar', full: true, limit: 30 }).items)
        .filter((e) => e.type === 'calendar').map(calOut).filter((c) => id || !c.chosen);
      return ok([L(`# Créneaux ouverts (${list.length})`, `# Open slot polls (${list.length})`), '', ...(list.length ? list.map(calText) : [L('Aucun.', 'None.')])].join('\n\n'), { calendars: list });
    }
    const actor = actorForEntry(id, campaign);
    // comme l'appli : seule ta réponse change ; relue et réécrite si quelqu'un a répondu au même moment
    for (let essai = 0; ; essai++) {
      const cur = entries.get(ctx, actor, id, { withContext: false });
      if (cur.type !== 'calendar') throw localError(400, 'bad_request', L('Ce n’est pas un sondage de créneaux.', 'This is not a slot poll.'));
      const n = slotsOf(cur).length;
      for (const a of answers) if (a.slot > n) throw localError(400, 'bad_request', L(`Créneau ${a.slot} inconnu (il y en a ${n}).`, `Unknown slot ${a.slot} (there are ${n}).`));
      const d = { ...(cur.data || {}) };
      d.answers = { ...(d.answers || {}) };
      d.answers[user.id] = { ...(d.answers[user.id] || {}), ...Object.fromEntries(answers.map((a) => [String(a.slot - 1), a.answer])) };
      try {
        const e = entries.update(ctx, actor, id, { data: d }, { ifVersion: cur.version });
        const c = calOut(e);
        return ok(`${L('Réponse enregistrée (visible de ceux qui voient ces créneaux).', 'Answer saved (seen by whoever sees these slots).')}\n\n${calText(c)}`, { calendar: c });
      } catch (err) {
        if (err?.status === 409 && essai < 2) continue;
        throw err;
      }
    }
  });

  // ============================================================ monde : carte, temps, horloges
  tool('reveal_map_area', { hints: EDIT, description: D.reveal_map_area,
    input: {
      map_id: ID.describe(D.rm_map), room: z.string().min(1).max(120).optional().describe(D.rm_room), all: z.boolean().default(false).describe(D.rm_all),
      hide: z.boolean().default(false).describe(D.rm_hide), announce: z.boolean().default(true).describe(D.rm_announce), campaign: campaignArg,
    } },
  async ({ map_id, room, all, hide, announce, campaign }) => {
    const actor = actorForEntry(map_id, campaign);
    const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(map_id);
    const e = entries.get(ctx, actor, map_id, { withContext: false });
    if (e.type !== 'map') throw localError(400, 'bad_request', L('Ce n’est pas une carte.', 'This is not a map.'));
    // la règle de l'appli : le brouillard se règle par qui voit toute la carte (MJ, ou son auteur)
    if (!fullMapView(actor, row)) throw localError(403, 'forbidden', L('Seul le MJ (ou l’auteur de la carte) règle son brouillard.', 'Only the GM (or the map’s author) sets its fog.'));
    const data = e.data || {};
    if (!isFogged(data) || !data.grid) throw localError(400, 'bad_request', L('Cette carte n’a pas de brouillard.', 'This map has no fog.'));
    if (!all && !room) throw localError(400, 'bad_request', L('Donne room (get_room) ou all: true.', 'Give room (get_room) or all: true.'));
    const g = gridInfo(data.grid);
    const rev = (data.fog.rev ? rleDecode(data.fog.rev, g.n, REV_CODES) : 'h'.repeat(g.n)).split('');
    let cells;
    if (all) cells = rev.map((_, i) => i);
    else {
      const rooms = (Array.isArray(data.rooms) ? data.rooms : []).map((r, k) => ({ ...r, k, id: r.id || String(k + 1), label: r.name || String(k + 1) }));
      const hit = /^\d+$/.test(room) && rooms[Number(room) - 1] ? rooms[Number(room) - 1] : pick(rooms, room, (r) => r.label, L('Salle', 'Room'));
      // la salle et sa bordure, comme l'outil « toute la salle » de l'éditeur
      const set = new Set();
      for (const j of roomCells(g, hit)) for (const c of [j, ...neighbors(g, j, true)]) set.add(c);
      cells = [...set];
    }
    const to = hide ? 'h' : 'r';
    let changed = 0;
    for (const i of cells) if (i >= 0 && i < g.n && rev[i] !== to) { rev[i] = to; changed++; }
    const saved = changed ? entries.update(ctx, actor, map_id, { data: { ...data, fog: { ...data.fog, rev: rleEncode(rev.join('')) } }, announce: announce && !hide }, { ifVersion: e.version }) : e;
    const revealed = rev.filter((c) => c === 'r').length;
    return ok(L(`${mi(saved.title)} : ${changed} case${changed > 1 ? 's' : ''} ${hide ? 'recachée' : 'révélée'}${changed > 1 ? 's' : ''} (${revealed}/${g.n} visibles par la table)${changed && announce && !hide && saved.visibility === 'group' ? ' ; la table est prévenue' : ''}.`,
      `${mi(saved.title)}: ${changed} cell${changed === 1 ? '' : 's'} ${hide ? 'hidden' : 'revealed'} (${revealed}/${g.n} visible to the table)${changed && announce && !hide && saved.visibility === 'group' ? '; the table is notified' : ''}.`),
    { map: { id: saved.id, title: saved.title }, changed, revealed, total: g.n });
  });

  const clockOut = (e) => ({ id: e.id, title: e.title, ...clockState(e.data), visibility: e.visibility });
  const clockLine = (c) => `- ${mi(c.title)} — ${c.filled}/${c.segments}${c.full ? L(' (pleine)', ' (full)') : ''} · ${c.visibility === 'group' ? L('montrée à la table', 'shown to the table') : L('MJ seulement', 'GM only')} — id \`${c.id}\``;
  // 4.3 (Bureau des scribes, regroupement du catalogue) : les horloges de list_clocks arrivent aussi avec le temps de jeu
  tool('get_game_time', { hints: RO, description: D.get_game_time, input: { campaign: campaignArg } },
  async ({ campaign }) => {
    const actor = actorIn(campaign);
    const settings = myCampaigns().find((c) => c.id === actor.campaignId)?.settings || {};
    const l = lumiereDuMonde(settings);
    const active = hasGameTime(settings);
    const cal = settingsCal(settings);
    const sd = settingsDate(settings);
    const day = active ? currentDay(settings.clock ? { day: settings.clock.day } : null, sd, cal) : null;
    const date = sd && day != null ? formatDate(dateOfDay(day, cal), cal, lang) : null;
    const now = active ? gameNow(settings) : 0;
    const evs = active ? splitEvents(entries.list(ctx, actor, { type: 'reminder', full: true, limit: 200 }).items, now).upcoming.slice(0, 8) : [];
    const PH = { night: L('nuit', 'night'), dawn: L('aube', 'dawn'), morning: L('matin', 'morning'), midday: L('midi', 'midday'), afternoon: L('après-midi', 'afternoon'), dusk: L('crépuscule', 'dusk'), evening: L('soir', 'evening') };
    const LI = { bright: T('Bright light', 'lumière vive'), dim: T('Dim light', 'lumière faible'), darkness: T('Darkness', 'ténèbres') };
    const MET = { clair: L('clair', 'clear'), nuageux: L('nuageux', 'cloudy'), couvert: L('couvert', 'overcast'), brume: L('brume', 'fog'), pluie: L('pluie', 'rain'), orage: L('orage', 'storm'), neige: L('neige', 'snow'), 'neige-fondue': L('neige fondue', 'sleet') };
    const inTxt = (at) => { const u = untilParts(now, at); return L(`dans ${u.days ? `${u.days} j ` : ''}${Math.floor(u.minutes / 60)} h ${String(u.minutes % 60).padStart(2, '0')}`, `in ${u.days ? `${u.days} d ` : ''}${Math.floor(u.minutes / 60)} h ${String(u.minutes % 60).padStart(2, '0')}`); };
    const lines = [L('# Temps de jeu', '# Game time'), ''];
    if (!active) lines.push(L('La campagne ne suit pas le temps de jeu (le MJ le règle dans Temps qui passe).', 'The campaign does not track game time (the GM sets it in Passing time).'));
    else {
      lines.push(`- ${date || L(`Jour ${day}`, `Day ${day}`)} · ${hhmm(l.minute)} · ${PH[l.phase] || l.phase} · ${LI[l.lumiere] || l.lumiere}`);
      lines.push(`- ${L('Météo', 'Weather')}${C}${MET[l.meteo] || l.meteo}${l.temps?.vent && l.temps.vent !== 'calm' ? ` · ${L('vent', 'wind')} ${l.temps.vent}` : ''}${l.temps ? '' : L(' (pas de temps réglé pour aujourd’hui)', ' (no weather set for today)')}`);
      if (evs.length) lines.push('', L('## Prochains événements', '## Upcoming events'), ...evs.map((e) => `- ${mi(e.title)} — ${inTxt(e.data.gameAt)} — id \`${e.id}\``));
    }
    const clocks = entries.list(ctx, actor, { type: 'clock', full: true, limit: 100 }).items.map(clockOut);
    if (clocks.length) lines.push('', L(`## Horloges (${clocks.length})`, `## Clocks (${clocks.length})`), ...clocks.map(clockLine));
    return ok(lines.join('\n'), {
      clocks,
      active, minute: l.minute, time: hhmm(l.minute), phase: l.phase, light: l.lumiere, day, date,
      weather: { word: l.meteo, detail: l.temps || null }, events: evs.map((e) => ({ id: e.id, title: e.title, at: Number(e.data.gameAt), day: Math.floor(Number(e.data.gameAt) / DAY) })),
    });
  });

  tool('list_clocks', { hints: RO, description: D.list_clocks, input: { campaign: campaignArg } },
  async ({ campaign }) => {
    const actor = actorIn(campaign);
    const items = entries.list(ctx, actor, { type: 'clock', full: true, limit: 100 }).items.map(clockOut);
    return ok([L(`# Horloges (${items.length})`, `# Clocks (${items.length})`), '', ...(items.length ? items.map(clockLine) : [L('Aucune horloge.', 'No clocks.')])].join('\n'), { items });
  });

  tool('advance_clock', { hints: EDIT, description: D.advance_clock,
    input: { id: ID.describe(D.ac_id), by: z.number().int().min(-8).max(8).default(1).describe(D.ac_by), campaign: campaignArg } },
  async ({ id, by, campaign }) => {
    const actor = actorForEntry(id, campaign);
    const cur = entries.get(ctx, actor, id, { withContext: false });
    if (cur.type !== 'clock') throw localError(400, 'bad_request', L('Ce n’est pas une horloge.', 'This is not a clock.'));
    const before = clockState(cur.data).filled;
    const e = entries.update(ctx, actor, id, { data: stepClock(cur.data, by) }, { ifVersion: cur.version });
    const c = clockOut(e);
    return ok(`${mi(c.title)}${C}${before}/${c.segments} → ${c.filled}/${c.segments}${c.full ? L(' — pleine !', ' — full!') : ''}${c.visibility === 'group' ? L(' (vue de la table)', ' (seen by the table)') : ''}`, { clock: { ...c, before } });
  });

  // ============================================================ MJ : plan de session en scènes
  const ST = { todo: L('à jouer', 'to play'), live: L('en cours', 'in progress'), played: L('jouée', 'played'), skipped: L('passée', 'skipped'), slipped: L('remise', 'moved') };
  const planOut = (p) => {
    const found = new Set((p.found || []).map((f) => f.id));
    const clues = [...new Map([...(p.clues || []), ...p.scenes.flatMap((s) => s.clues || [])].filter((r) => r?.id).map((r) => [r.id, r])).values()];
    return {
      id: p.id, title: p.title, status: p.status, current: p.current || null,
      scenes: p.scenes.map((s) => ({ id: s.id, title: s.title, status: s.status, minutes: s.minutes ?? null, clues: (s.clues || []).filter((r) => r?.id).map((r) => r.id) })),
      clues: clues.map((r) => ({ id: r.id, title: r.missing ? null : r.title || null, found: found.has(r.id) })),
    };
  };
  const planText = (p) => [`# ${mi(p.title)} — ${p.status} · id \`${p.id}\``, '',
    ...p.scenes.map((s, i) => `${s.id === p.current ? '▶' : ' '} ${i + 1}. ${mi(s.title)} — ${ST[s.status] || s.status}${s.clues.length ? ` · ${s.clues.length} ${L('indice(s)', 'clue(s)')}` : ''} — id \`${s.id}\``),
    ...(p.clues.length ? ['', L('## Indices', '## Clues'), ...p.clues.map((c) => `- ${c.title ? mi(c.title) : L('(fiche non accessible)', '(entry not accessible)')}${c.found ? L(' — trouvé', ' — found') : ''} — id \`${c.id}\``)] : [])].join('\n');
  /** Plan visé : celui donné, sinon celui de la session en cours (erreur claire sinon). */
  function planOf(actor, id) {
    if (id) return scenes.get(ctx, actor, id);
    const cur = scenes.current(ctx, actor);
    if (!cur.plan) throw localError(404, 'no_plan', L('Aucun plan pour la session en cours : donne plan_id (list_scenes les liste).', 'No plan for the current session: give plan_id (list_scenes lists them).'));
    return cur.plan;
  }

  tool('list_scenes', { hints: RO, description: D.list_scenes, input: { plan_id: ID.optional().describe(D.ls_plan), campaign: campaignArg } },
  async ({ plan_id, campaign }) => {
    const actor = actorIn(campaign);
    const plan = plan_id ? scenes.get(ctx, actor, plan_id) : scenes.current(ctx, actor).plan;
    const plans = scenes.list(ctx, actor).items.map((p) => ({ id: p.id, title: p.title, status: p.status }));
    const p = plan ? planOut(plan) : null;
    const text = p ? planText(p) : [L('# Plans de session', '# Session plans'), '', ...(plans.length ? plans.map((x) => `- ${mi(x.title)} — ${x.status} — id \`${x.id}\``) : [L('Aucun plan.', 'No plans.')])].join('\n');
    return ok(text, { plan: p, plans });
  });

  tool('advance_scene', { hints: EDIT, description: D.advance_scene,
    input: { op: z.enum(['next', 'start', 'played', 'skip', 'reset']).default('next').describe(D.as_op), scene_id: z.string().min(1).max(40).optional().describe(D.as_scene), plan_id: ID.optional().describe(D.as_plan), campaign: campaignArg } },
  async ({ op, scene_id, plan_id, campaign }) => {
    const actor = actorIn(campaign);
    const plan = planOf(actor, plan_id);
    const p = planOut(scenes.op(ctx, actor, plan.id, { op, args: scene_id ? { scene: scene_id } : {} }));
    const cur = p.scenes.find((s) => s.id === p.current);
    return ok(`${cur ? L(`Scène en cours : ${mi(cur.title)}`, `Current scene: ${mi(cur.title)}`) : L('Aucune scène en cours.', 'No scene in progress.')}\n\n${planText(p)}`, { plan: p });
  });

  tool('mark_clue_found', { hints: EDIT, description: D.mark_clue_found,
    input: { clue_id: ID.describe(D.mc_clue), found: z.boolean().default(true).describe(D.mc_found), scene_id: z.string().min(1).max(40).optional().describe(D.mc_scene), plan_id: ID.optional().describe(D.as_plan), campaign: campaignArg } },
  async ({ clue_id, found, scene_id, plan_id, campaign }) => {
    const actor = actorIn(campaign);
    // plan : celui donné, sinon celui où l'indice est placé, sinon celui de la session en cours
    const placed = plan_id ? null : scenes.clues(ctx, actor).items.find((c) => c.id === clue_id)?.places?.[0]?.plan;
    const plan = planOf(actor, plan_id || placed);
    const p = planOut(scenes.op(ctx, actor, plan.id, { op: 'found', args: { clue: clue_id, on: found, ...(scene_id ? { scene: scene_id } : {}) } }));
    return ok(L(`Indice ${found ? 'noté trouvé' : 'remis à trouver'} (rien n’est publié : publish_entry le montre au groupe).\n\n${planText(p)}`, `Clue ${found ? 'marked found' : 'back to find'} (nothing is published: publish_entry shows it to the group).\n\n${planText(p)}`),
      { plan: p, clueId: clue_id, found });
  });

  // ============================================================ MJ : ambiance sonore
  tool('set_ambiance', { hints: EDIT, description: D.set_ambiance,
    input: { action: z.enum(['list', 'play', 'stop', 'cut', 'pause', 'resume', 'volume']).describe(D.sa_action), ambiance: z.string().min(1).max(120).optional().describe(D.sa_ambiance), volume: z.number().int().min(0).max(100).optional().describe(D.sa_volume), campaign: campaignArg } },
  async ({ action, ambiance: which, volume, campaign }) => {
    const actor = actorIn(campaign);
    const lib = ambiance.library(ctx, actor);
    const items = lib.items.map((a) => ({ id: a.id, name: a.name ?? a.title ?? '' }));
    let live;
    if (action === 'list') live = ambiance.live(ctx, actor);
    else {
      if (action === 'play' && !which) throw localError(400, 'bad_request', L('Donne l’ambiance à jouer (action list pour les voir).', 'Give the ambience to play (action list shows them).'));
      if (action === 'volume' && volume === undefined) throw localError(400, 'bad_request', L('Donne volume (0 à 100).', 'Give volume (0 to 100).'));
      const amb = which ? pick(items, which, (a) => a.name, L('Ambiance', 'Ambience')) : null;
      live = ambiance.command(ctx, actor, { action, ...(amb ? { ambianceId: amb.id } : {}), ...(volume !== undefined ? { master: volume } : {}) });
    }
    const state = live.current ? L(`${live.paused ? 'En pause' : 'Joue'} : ${mi(live.current.name)}`, `${live.paused ? 'Paused' : 'Playing'}: ${mi(live.current.name)}`) : L('Silence.', 'Silence.');
    const lines = [`${state} · ${L('volume', 'volume')} ${live.master}`];
    if (action === 'list') lines.push('', L('## Ambiances', '## Ambiences'), ...(items.length ? items.map((a) => `- ${mi(a.name)} — id \`${a.id}\``) : [L('Aucune ambiance (le MJ les prépare dans Ambiance).', 'No ambience (the GM prepares them in Ambience).')]));
    return ok(lines.join('\n'), { live: { playing: !!live.playing, paused: !!live.paused, master: live.master, current: live.current ? { id: live.current.id, name: live.current.name } : null }, ...(action === 'list' ? { items } : {}) });
  });
}

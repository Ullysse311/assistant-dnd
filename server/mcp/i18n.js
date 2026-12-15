// Langues du connecteur Claude : choix de la langue, textes des outils MCP (fr/en), traduction des erreurs des services.
// Les descriptions d'outils et de modèles suivent aussi la langue du compte (descriptions.js) ; tout ce que l'utilisateur lit suit sa langue.
import * as srd from '../services/srd.js';
import { tr as trShared } from '../lib/i18n.js';

export const LANGS = ['fr', 'en'];
/** 'en…' → 'en', tout le reste → 'fr' (langue par défaut du Grimoire). */
export const normLang = (x) => (String(x || '').trim().toLowerCase().startsWith('en') ? 'en' : 'fr');

/** Accept-Language : français si la langue préférée est le français ou si l'en-tête manque, anglais sinon. */
export function fromAcceptLanguage(header) {
  if (!header || !String(header).trim()) return 'fr';
  const items = String(header).split(',').map((part, i) => {
    const [tag, ...params] = part.trim().split(';');
    const qp = params.map((p) => p.trim()).find((p) => /^q=/i.test(p));
    return { tag: tag.trim().toLowerCase(), q: qp ? Number(qp.slice(2)) : 1, i };
  }).filter((x) => x.tag && x.tag !== '*' && Number.isFinite(x.q) && x.q > 0);
  if (!items.length) return 'fr';
  items.sort((a, b) => b.q - a.q || a.i - b.i);
  return items[0].tag.startsWith('fr') ? 'fr' : 'en';
}

// ---------------------------------------------------------------- textes des outils MCP

const FR = {
  untitled: '(sans titre)', empty: '(vide)', you: 'toi', yes: 'oui', no: 'non', colon: ' : ',
  truncated: (n) => `… (tronqué : encore ${n} caractères)`,
  q: (s) => `« ${s} »`,
  vis: { private: 'privée', gm: 'MJ', group: 'groupe', custom: 'personnalisée' },
  visHelp: 'privée = toi seul ; MJ = toi et les MJ de la campagne ; groupe = tous les membres ; personnalisée = toi et les membres choisis',
  types: { note: 'note', npc: 'PNJ', place: 'lieu', faction: 'faction', item: 'objet', quest: 'quête', clue: 'indice', creature: 'créature', session: 'session', event: 'événement', rumor: 'rumeur', quote: 'citation', handout: 'document', loot: 'butin', collection: 'collection', collection_item: 'élément de collection', map: 'carte', pin: 'repère', expedition: 'expédition', question: 'question', relation: 'relation', stash: 'réserve', theory: 'théorie', calendar: 'calendrier', debt: 'dette', achievement: 'haut fait', encounter: 'rencontre', reminder: 'rappel', counter: 'compteur', table: 'table aléatoire', list: 'liste de règles', shop: 'boutique', clock: 'horloge', downtime: 'intermède', trap: 'piège maison', poll: 'sondage', plan: 'plan de session', ambiance: 'ambiance sonore', follower: 'suivant' },
  roles: { gm: 'MJ', player: 'joueur', guest: 'invité' },
  charStatus: { active: 'actif', retired: 'retraité', dead: 'mort' },
  hp: { unhurt: 'indemne', hurt: 'blessé', bloodied: 'en sang', down: 'à terre', dead: 'mort' },
  access: { owner: 'tout (c’est le tien)', full: 'fiche complète', status: 'état seulement', name: 'nom seulement' },
  verbs: { created: 'a créé', updated: 'a modifié', published: 'a publié', visibility: 'a changé la visibilité de', deleted: 'a supprimé', restored: 'a restauré', commented: 'a commenté', character_created: 'a créé le personnage', character_action: 'a mis à jour la fiche de', character_status: 'a changé le statut de', character_died: 'a perdu son personnage', slack_posted: 'a partagé sur Slack', discord_posted: 'a annoncé sur Discord' },
  // entrées
  sharedWiki: 'page commune', by: (w) => `par ${w}`, updatedOn: (d) => `modifiée ${d}`, status: (s) => `statut : ${s}`, tags: (s) => `tags : ${s}`, inTrash: 'À LA CORBEILLE',
  f: { type: 'Type', visibility: 'Visibilité', sharedWikiLong: 'page commune : les membres peuvent la modifier', author: 'Auteur', version: 'Version', created: 'Créée', updated: 'Modifiée', revealed: 'Révélée', canEdit: 'Tu peux la modifier', sharedWith: 'Partagée avec', tags: 'Tags', data: 'Données', parent: 'Parent', session: 'Session', character: 'Personnage', content: 'Contenu', links: 'Liens', backlinks: 'Rétroliens', children: 'Sous-éléments', comments: 'Commentaires', votes: 'Votes',
    // 4.2 (contenu-bilingue) : langue de l'original et traduction d'une page
    lang: 'Langue de l’original', langs: { fr: 'français', en: 'anglais' }, translation: (l) => `Traduction (${l})`, tradStale: 'à revoir : l’original a changé depuis', tradBy: 'par', noTranslation: 'Pas encore de traduction (update_entry avec patch.trad pour en poser une).' },
  // campagnes
  notMember: 'Tu ne fais encore partie d’aucune campagne.',
  campaignsH: 'Campagnes',
  campaignLine: (c) => `- **${c.name}** — rôle : ${c.role} · ${c.members} membres — id \`${c.id}\``,
  charOfLine: (ch) => `  - Personnage : ${ch.name} (${ch.status}${ch.level ? `, niveau ${ch.level}` : ''}) — id \`${ch.id}\``,
  defaultCampaign: (n) => `Campagne par défaut quand aucune n’est précisée : ${n}.`,
  yourRole: 'Ton rôle', members: 'Membres',
  // recherche et listes
  searchH: (q) => `# Recherche : ${q}`, entriesH: (n) => `Entrées (${n})`, noEntryMatch: 'Aucune entrée lisible ne correspond.',
  charactersH: 'Personnages', srdH: 'Référence de règles (lis une fiche avec srd_get, kind et id)',
  nothingFound: 'Rien trouvé.', more: (c) => `Suite : rappelle l’outil avec cursor "${c}".`,
  // écriture
  created: (e) => `Créé : ${e.type} « ${e.title} » (${e.vis}) — id \`${e.id}\`, version ${e.version}.`,
  updated: (e) => `Modifié : « ${e.title} » — id \`${e.id}\`, version ${e.version}.`,
  nothingToChange: 'Rien à modifier : donne au moins un champ dans patch.',
  published: (e) => `« ${e.title} » est maintenant ${({ private: 'privée (toi seul)', gm: 'visible par toi et le MJ', group: 'visible par le groupe', custom: 'visible par les membres choisis' })[e.visibility] || e.vis}${e.collab ? ' (page commune)' : ''} — id \`${e.id}\`.`,
  commentAdded: (id) => `Commentaire ajouté (id \`${id}\`).`,
  trashed: (id) => `Entrée \`${id}\` mise à la corbeille : son auteur peut la restaurer depuis la corbeille du Grimoire.`,
  unknownMembers: (u, m) => `${u.includes(', ') ? 'Membres inconnus' : 'Membre inconnu'} : ${u}. Membres : ${m}.`,
  // personnages
  charactersCount: (n) => `# Personnages (${n})`, noCharacter: 'Aucun personnage pour l’instant.',
  yourCharacter: 'ton personnage', playerOf: (n) => `joueur : ${n}`, level: (n) => `niveau ${n}`, health: (h) => `santé : ${h}`, conditions: (c) => `états : ${c}`, youSee: (a) => `tu vois : ${a}`,
  nameOnly: 'Son joueur ne partage que le nom de ce personnage avec toi.',
  statusOnly: 'Son joueur ne partage qu’un résumé de son état avec toi (pas la fiche complète).',
  hpL: 'PV', acL: 'CA', fullSheet: (v) => `Fiche en version ${v}. Fiche complète (JSON) :`,
  actionsH: (n) => `# Actions de jeu (${n})`, argsL: 'arguments', actionsFoot: 'Passe les arguments sous forme d’objet dans character_action.args (« ? » = facultatif).',
  undone: (l) => `Annulé : ${l || 'dernière modification'}.`,
  ownCharactersOnly: 'Tu ne peux lancer les dés que pour tes propres personnages.',
  // SRD
  srdH2: (q) => `# Référence de règles : ${q}`, noMatch: 'Aucun résultat.', srdMissing: 'Les données de référence SRD ne sont pas installées sur ce serveur.', srdNotFound: 'Fiche SRD introuvable.',
  srdStatsNever: 'Statistiques cachées : le MJ a choisi de ne jamais montrer aux joueurs les statistiques des monstres du SRD. Respecte ce choix : ne les donne pas de mémoire.',
  srdStatsHidden: 'Statistiques cachées : le MJ ne les a pas encore révélées (fiche de créature publiée par le MJ, ou « Montrer les statistiques aux joueurs »). Respecte ce choix : ne les donne pas de mémoire.',
  // activité et résumé
  activityH: (n) => `# Activité récente (${n})`, nothingYet: 'Rien pour l’instant.', characterL: 'personnage',
  recapH: (c) => `# Matière pour un résumé de session — ${c}`,
  sessionLine: (s, d) => `Session : **${s.title}** (\`${s.id}\`), créée ${d}.`,
  windowLine: (d) => `Période : depuis ${d}.`,
  latestSession: (s) => ` Dernière session enregistrée : « ${s.title} » (\`${s.id}\`) — rappelle l’outil avec session_id pour t’y limiter.`,
  recapVis: (h) => `La visibilité indique qui peut lire chaque élément (${h}). Si le résumé est destiné au groupe, ne révèle pas de contenu privé, MJ ou personnalisé sans l’accord de l’utilisateur.`,
  sessionEntryH: 'Entrée de session', activityH2: 'Activité', rollsH: 'Jets de dés',
  recapFoot: 'Rédige le résumé uniquement à partir de cette matière ; signale ce qui est incertain plutôt que de l’inventer.',
  notSession: 'Cette entrée n’est pas une session (type « session » attendu).',
  badSince: 'Date « since » invalide (format ISO 8601, par exemple 2026-11-28).',
  // erreurs propres au connecteur
  error: 'Erreur', currentVersion: (v) => ` Version actuelle : ${v}.`,
  noCampaign: 'Tu ne fais encore partie d’aucune campagne : demande un lien d’invitation à ton MJ.',
  campaignNotFound: (list) => `Campagne introuvable. Tes campagnes : ${list}.`,
  campaignAmbiguous: (q, list) => `Plusieurs campagnes correspondent à « ${q} » : ${list}. Donne le nom complet ou l’identifiant.`,
  noCombat: 'Aucun combat en cours dans cette campagne.',
  ignoredArgs: (k, args) => `Ignoré (argument inconnu de cette action) : ${k}. Arguments acceptés : ${args}.`,
  combatH: (name, round) => `# Combat${name ? ` : ${name}` : ''} — round ${round}`,
  turnLine: (who, mine) => `Tour de : **${who}**${mine ? ' (c’est à toi !)' : ''}`,
  turnHidden: 'Tour en cours : en attente…',
  notStarted: 'Le combat n’a pas encore commencé (premier tour à venir).',
  initL: 'init', hpL2: 'PV', acL2: 'CA', hiddenL: 'caché', yoursL: 'à toi', combatLog: 'Journal', combatFoot: 'Lecture seule ; le meneur du combat : next_turn, update_combatant, area_damage.',
  noLiveSession: 'Aucune session en cours. Le MJ la lance dans l’appli (Ce soir), ou donne session_id.',
  feedPosted: (e, vis) => `Ajouté au fil de la session (${vis}) — id \`${e.id}\`.`,
  entryNotFound: 'Élément introuvable.', characterNotFound: 'Personnage introuvable.',
  rulesUnavailable: 'Le moteur de règles n’est pas encore disponible sur ce serveur.',
  internal: 'Erreur interne du Grimoire. Réessaie plus tard.',
};

const EN = {
  untitled: '(untitled)', empty: '(empty)', you: 'you', yes: 'yes', no: 'no', colon: ': ',
  truncated: (n) => `… (truncated, ${n} more characters)`,
  q: (s) => `"${s}"`,
  vis: { private: 'private', gm: 'GM only', group: 'group', custom: 'custom' },
  visHelp: 'private = only you; GM only = you and the campaign GMs; group = every campaign member; custom = you and the members you choose',
  types: { note: 'note', npc: 'NPC', place: 'place', faction: 'faction', item: 'item', quest: 'quest', clue: 'clue', creature: 'creature', session: 'session', event: 'event', rumor: 'rumor', quote: 'quote', handout: 'handout', loot: 'loot', collection: 'collection', collection_item: 'collection item', map: 'map', pin: 'pin', expedition: 'expedition', question: 'question', relation: 'relationship', stash: 'stash', theory: 'theory', calendar: 'calendar', debt: 'debt', achievement: 'achievement', encounter: 'encounter', reminder: 'reminder', counter: 'counter', table: 'random table', list: 'rules list', shop: 'shop', clock: 'clock', downtime: 'downtime activity', trap: 'homebrew trap', poll: 'poll', plan: 'session plan', ambiance: 'ambience', follower: 'follower' },
  roles: { gm: 'GM', player: 'player', guest: 'guest' },
  charStatus: { active: 'active', retired: 'retired', dead: 'dead' },
  hp: { unhurt: 'unhurt', hurt: 'hurt', bloodied: 'bloodied', down: 'down', dead: 'dead' },
  access: { owner: 'everything (yours)', full: 'full sheet', status: 'status only', name: 'name only' },
  verbs: { created: 'created', updated: 'edited', published: 'published', visibility: 'changed the visibility of', deleted: 'deleted', restored: 'restored', commented: 'commented on', character_created: 'created the character', character_action: 'updated the sheet of', character_status: 'changed the status of', character_died: 'lost their character', slack_posted: 'shared on Slack', discord_posted: 'announced on Discord' },
  sharedWiki: 'shared wiki page', by: (w) => `by ${w}`, updatedOn: (d) => `updated ${d}`, status: (s) => `status: ${s}`, tags: (s) => `tags: ${s}`, inTrash: 'IN TRASH',
  f: { type: 'Type', visibility: 'Visibility', sharedWikiLong: 'shared wiki page: members can edit it', author: 'Author', version: 'Version', created: 'Created', updated: 'Updated', revealed: 'Revealed', canEdit: 'You can edit it', sharedWith: 'Shared with', tags: 'Tags', data: 'Data', parent: 'Parent', session: 'Session', character: 'Character', content: 'Content', links: 'Links', backlinks: 'Backlinks', children: 'Children', comments: 'Comments', votes: 'Votes',
    lang: 'Language of the original', langs: { fr: 'French', en: 'English' }, translation: (l) => `Translation (${l})`, tradStale: 'to review: the original changed since', tradBy: 'by', noTranslation: 'No translation yet (update_entry with patch.trad to add one).' },
  notMember: 'Not a member of any campaign yet.',
  campaignsH: 'Campaigns',
  campaignLine: (c) => `- **${c.name}** — role: ${c.role} · ${c.members} members — id \`${c.id}\``,
  charOfLine: (ch) => `  - Character: ${ch.name} (${ch.status}${ch.level ? `, level ${ch.level}` : ''}) — id \`${ch.id}\``,
  defaultCampaign: (n) => `Default campaign when none is given: ${n}.`,
  yourRole: 'Your role', members: 'Members',
  searchH: (q) => `# Search: ${q}`, entriesH: (n) => `Entries (${n})`, noEntryMatch: 'No readable entries match.',
  charactersH: 'Characters', srdH: 'Rules reference (read a record with srd_get, kind and id)',
  nothingFound: 'Nothing found.', more: (c) => `More results: call the tool again with cursor "${c}".`,
  created: (e) => `Created ${e.type} "${e.title}" (${e.vis}) — id \`${e.id}\`, version ${e.version}.`,
  updated: (e) => `Updated "${e.title}" — id \`${e.id}\`, now version ${e.version}.`,
  nothingToChange: 'Nothing to change: give at least one field in patch.',
  published: (e) => `"${e.title}" is now ${({ private: 'private (only you)', gm: 'visible to you and the GM', group: 'visible to the group', custom: 'visible to the chosen members' })[e.visibility] || e.vis}${e.collab ? ' (shared wiki page)' : ''} — id \`${e.id}\`.`,
  commentAdded: (id) => `Comment added (id \`${id}\`).`,
  trashed: (id) => `Entry \`${id}\` moved to the trash. Its author can restore it from the Grimoire trash.`,
  unknownMembers: (u, m) => `${u.includes(', ') ? 'Unknown members' : 'Unknown member'}: ${u}. Members: ${m}.`,
  charactersCount: (n) => `# Characters (${n})`, noCharacter: 'No characters yet.',
  yourCharacter: 'your character', playerOf: (n) => `player: ${n}`, level: (n) => `level ${n}`, health: (h) => `health: ${h}`, conditions: (c) => `conditions: ${c}`, youSee: (a) => `you see: ${a}`,
  nameOnly: 'Its player shares only the name of this character with you.',
  statusOnly: 'Its player shares only a status summary with you (no full sheet).',
  hpL: 'HP', acL: 'AC', fullSheet: (v) => `Sheet version ${v}. Full sheet (JSON):`,
  actionsH: (n) => `# Character actions (${n})`, argsL: 'args', actionsFoot: 'Pass the arguments as an object in character_action.args ("?" = optional).',
  undone: (l) => `Undone: ${l || 'last change'}.`,
  ownCharactersOnly: 'You can only roll for your own characters.',
  srdH2: (q) => `# Rules reference: ${q}`, noMatch: 'No match.', srdMissing: 'The SRD reference data is not installed on this server.', srdNotFound: 'SRD entry not found.',
  srdStatsNever: 'Statistics hidden: the GM chose never to show SRD monster statistics to the players. Respect that choice: do not give them from memory.',
  srdStatsHidden: 'Statistics hidden: the GM has not revealed them yet (a creature entry published by the GM, or "Show the stats to the players"). Respect that choice: do not give them from memory.',
  activityH: (n) => `# Recent activity (${n})`, nothingYet: 'Nothing yet.', characterL: 'character',
  recapH: (c) => `# Session summary material — ${c}`,
  sessionLine: (s, d) => `Session: **${s.title}** (\`${s.id}\`), created ${d}.`,
  windowLine: (d) => `Window: since ${d}.`,
  latestSession: (s) => ` Latest session entry: "${s.title}" (\`${s.id}\`) — call the tool again with session_id to focus on it.`,
  recapVis: (h) => `Visibility tells who may read each item (${h}). If the summary is meant for the group, do not reveal private, GM-only or custom content without the user's agreement.`,
  sessionEntryH: 'Session entry', activityH2: 'Activity', rollsH: 'Dice rolls',
  recapFoot: 'Write the summary only from this material; say so when something is unclear rather than inventing it.',
  notSession: 'This entry is not a session (expected type "session").',
  badSince: 'Invalid "since" date (use ISO 8601, e.g. 2026-11-28).',
  error: 'Error', currentVersion: (v) => ` Current version: ${v}.`,
  noCampaign: 'You are not a member of any campaign yet. Ask your GM for an invitation link.',
  campaignNotFound: (list) => `Campaign not found. Your campaigns: ${list}.`,
  campaignAmbiguous: (q, list) => `Several campaigns match "${q}": ${list}. Give the full name or the id.`,
  noCombat: 'No combat in progress in this campaign.',
  ignoredArgs: (k, args) => `Ignored (not an argument of this action): ${k}. Accepted arguments: ${args}.`,
  combatH: (name, round) => `# Combat${name ? `: ${name}` : ''} — round ${round}`,
  turnLine: (who, mine) => `Turn: **${who}**${mine ? ' (your turn!)' : ''}`,
  turnHidden: 'Current turn: waiting…',
  notStarted: 'The combat has not started yet (first turn coming).',
  initL: 'init', hpL2: 'HP', acL2: 'AC', hiddenL: 'hidden', yoursL: 'yours', combatLog: 'Log', combatFoot: 'Read-only; the combat leader: next_turn, update_combatant, area_damage.',
  noLiveSession: 'No session in progress. The GM starts it in the app (Tonight), or give session_id.',
  feedPosted: (e, vis) => `Added to the session log (${vis}) — id \`${e.id}\`.`,
  entryNotFound: 'Item not found.', characterNotFound: 'Character not found.',
  rulesUnavailable: 'The rules engine is not available on this server yet.',
  internal: 'Internal error in the Grimoire. Try again later.',
};

export const TEXT = { fr: FR, en: EN };

/** Titres d'outils et de prompts, dans la langue de l'utilisateur. */
export const TITLES = {
  whoami: { fr: 'Qui suis-je ?', en: 'Who am I?' },
  get_combat: { fr: 'Combat en cours', en: 'Current combat' },
  post_session_event: { fr: 'Ajouter au fil de la session', en: 'Post to the session log' },
  list_campaigns: { fr: 'Mes campagnes', en: 'My campaigns' },
  search: { fr: 'Rechercher dans le Grimoire', en: 'Search the Grimoire' },
  list_entries: { fr: 'Lister les entrées', en: 'List entries' },
  get_entry: { fr: 'Lire une entrée', en: 'Read an entry' },
  create_entry: { fr: 'Créer une entrée', en: 'Create an entry' },
  update_entry: { fr: 'Modifier une entrée', en: 'Edit an entry' },
  publish_entry: { fr: 'Publier ou partager une entrée', en: 'Publish or share an entry' },
  add_comment: { fr: 'Commenter une entrée', en: 'Comment on an entry' },
  delete_entry: { fr: 'Mettre une entrée à la corbeille', en: 'Move an entry to the trash' },
  list_characters: { fr: 'Lister les personnages', en: 'List characters' },
  get_character: { fr: 'Voir un personnage', en: 'View a character' },
  list_character_actions: { fr: 'Actions de jeu disponibles', en: 'Available game actions' },
  character_action: { fr: 'Action de jeu sur mon personnage', en: 'Game action on my character' },
  undo_character: { fr: 'Annuler la dernière modification', en: 'Undo the last change' },
  roll_dice: { fr: 'Lancer des dés', en: 'Roll dice' },
  srd_lookup: { fr: 'Chercher dans le SRD', en: 'Search the SRD' },
  srd_get: { fr: 'Lire une fiche SRD', en: 'Read an SRD record' },
  recent_activity: { fr: 'Activité récente', en: 'Recent activity' },
  session_recap_context: { fr: 'Matière pour un résumé de session', en: 'Material for a session summary' },
  // 4.3 (Bureau des scribes) : file des travaux d'écriture
  list_writing_jobs: { fr: 'Travaux d’écriture de la table', en: 'Table writing jobs' },
  take_writing_job: { fr: 'Prendre un travail d’écriture', en: 'Take a writing job' },
  submit_writing_job: { fr: 'Rendre une proposition', en: 'Submit a proposal' },
  session_recap: { fr: 'Résumé de session', en: 'Session summary' },
  prepare_turn: { fr: 'Préparer mon tour', en: 'Prepare my turn' },
  end_of_session: { fr: 'Fin de session', en: 'End of session' },
};

// ---------------------------------------------------------------- erreurs des services en anglais

// Champs nommés par les validations (server/lib/validate.js), pour les messages non couverts par la traduction partagée
const EN_FIELDS = { champ: 'field', titre: 'title', texte: 'text', visibilité: 'visibility', commentaire: 'comment', expression: 'expression', recherche: 'search', limite: 'limit', nom: 'name', type: 'type', données: 'data', fiche: 'sheet', statut: 'status', 'partage MJ': 'GM sharing', 'partage groupe': 'group sharing', vote: 'vote', nombre: 'number', objet: 'object' };
const EN_BY_CODE = { not_found: 'Not found.', forbidden: 'Not allowed.', conflict: 'This changed in the meantime: read it again and retry.', too_large: 'Too large.', unauthorized: 'Please sign in.', unknown_action: 'Unknown action.', nothing_to_undo: 'Nothing to undo.' };

/**
 * Message d'une erreur de service dans la langue voulue. Les services écrivent en français : pour l'anglais on passe par
 * la traduction partagée du serveur (server/lib/i18n.js), puis par le code stable et le champ en dernier recours.
 */
export function errorMessage(e, lang) {
  if (lang !== 'en' || e.localized) return e.message;
  const shared = trShared(e.message, 'en');
  if (shared && shared !== e.message) return shared;
  // erreurs du moteur de règles et des dés : leur langue suit le moteur
  if (e.code === 'rule' || e.code === 'dice') return e.message;
  const field = e.extra?.field != null ? (EN_FIELDS[e.extra.field] || e.extra.field) : null;
  if (field) {
    switch (e.code) {
      case 'missing_field': return `The ${field} is required.`;
      case 'too_short': return `The ${field} is too short (at least ${e.extra.min} characters).`;
      case 'too_long': return `The ${field} is too long (at most ${e.extra.max} characters).`;
      case 'bad_value': return `Invalid value for ${field}.`;
      case 'bad_number': return `The ${field} must be a whole number between ${e.extra.min} and ${e.extra.max}.`;
      case 'too_large': return `The ${field} is too large.`;
      default: return `The ${field} has the wrong kind of value.`;
    }
  }
  return EN_BY_CODE[e.code] || 'Invalid request.';
}

// ---------------------------------------------------------------- détails d'activité rédigés par les services
// Les services enregistrent quelques libellés en français (annulation, édition libre de la fiche) : on les traduit à la lecture.
const DETAIL_EN = [
  [/^Annulé : (.*)$/s, (m) => `Undone: ${m[1] === 'modification' ? 'change' : detailText(m[1], 'en')}`],
  [/^Fiche modifiée$/, () => 'Sheet edited'],
];
export function detailText(q, lang) {
  if (lang !== 'en' || !q) return q;
  for (const [re, fn] of DETAIL_EN) { const m = re.exec(String(q)); if (m) return fn(m); }
  return q;
}

// ---------------------------------------------------------------- SRD

export const SRD_KINDS_EN = { sort: 'spell', monstre: 'monster', objet: 'magic item', equipement: 'equipment', glossaire: 'glossary', action: 'action', etat: 'condition', regle: 'rule', outil: 'tool', aptitude: 'class feature', sousclasse: 'subclass', don: 'feat', espece: 'species', historique: 'background', maitrise: 'weapon mastery', propriete: 'weapon property', poison: 'poison', classe: 'class' };

/** Alias anglais des types de fiches SRD (QA B-27) : un compte anglais n'a pas à connaître les identifiants français. */
export const SRD_KIND_ALIASES = { en: { sort: 'spell', monstre: 'monster', objet: 'magic-item', equipement: 'equipment', glossaire: 'glossary', action: 'action', etat: 'condition', regle: 'rule', outil: 'tool', aptitude: 'class-feature', sousclasse: 'subclass', don: 'feat', espece: 'species', historique: 'background', maitrise: 'weapon-mastery', propriete: 'weapon-property', poison: 'poison', classe: 'class' } };
const KIND_FROM_EN = Object.fromEntries(Object.entries(SRD_KIND_ALIASES.en).map(([fr, en]) => [en, fr]));
/** Type de fiche SRD (identifiant français) depuis un identifiant français ou son alias anglais. */
export const srdKindOf = (k) => (k == null ? k : KIND_FROM_EN[k] || k);
/** Valeurs acceptées en entrée : identifiants français et alias anglais. */
export const SRD_KIND_INPUTS = (kinds) => [...new Set([...kinds, ...kinds.map((k) => SRD_KIND_ALIASES.en[k] || k)])];

/** Ligne de résultat SRD : noms anglais et français en français, anglais seul en anglais. */
export function srdHitLine(h, lang) {
  // fiche masquée par le MJ (settings.hiddenRefs) : seul le MJ la reçoit, signalée comme telle
  const hid = h.hidden ? (lang === 'en' ? ' — hidden from players' : ' — masquée pour les joueurs') : '';
  if (lang === 'en') return `- ${h.en} — ${SRD_KINDS_EN[h.kind] || h.kind} — kind \`${SRD_KIND_ALIASES.en[h.kind] || h.kind}\`, id \`${h.id}\`${hid}`;
  return `- ${h.en}${h.fr && h.fr !== h.en ? ` (${h.fr})` : ''} — ${h.sub || h.kind} — kind \`${h.kind}\`, id \`${h.id}\`${hid}`;
}

/** Texte d'une fiche SRD dans la langue du compte (services/srd.js toText, versions française et anglaise). */
export function srdText(kind, rec, lang, ruleset) {
  return srd.toText(kind, rec, lang === 'en' ? 'en' : 'fr', { ruleset });
}

// Modules de domaine (2.13, BK5) : chaque service de server/services appartient à un des six domaines ci-dessous, et
// un service n'appelle d'un service d'un AUTRE domaine que l'interface publique de ce domaine (`interface` : service →
// noms exportés que les autres domaines ont le droit d'utiliser). Les fichiers ne bougent pas : ce manifeste rend les
// frontières explicites, et la Forge les vérifie (QA2, sous-contrôle « domaines », test/forge/lib/domaines.mjs ; aussi
// test/server/domaines.test.js dans npm test) : un import qui traverse une frontière hors de l'interface, ou un service
// absent du manifeste, fait échouer les tests.
//
// Hors domaines (adaptateurs, libres d'appeler tout service exporté) : server/routes (REST), server/api-v1 (API
// versionnée par jeton, 3.1), server/mcp (connecteur Claude), server/lib (outils communs), server/index.js et server/app.js. Un nouveau service se range ici dans son
// domaine ; un appel légitime entre domaines s'ajoute à l'interface du domaine appelé (une fonction précise, jamais
// tout un service) ; sinon, passer par une fonction déjà déclarée. Voir docs/ARCHITECTURE.md, « Modules de domaine ».
//
// Ce fichier n'est lu que par les vérifications : le serveur ne s'en sert pas à l'exécution.

/** @typedef {{ nom: { fr: string, en: string }, role: string, services: string[], interface: Record<string, string[]> }} Domaine */

/** @type {Record<'compte'|'campagne'|'personnage'|'table'|'monde'|'mj', Domaine>} */
export const DOMAINES = {
  compte: {
    nom: { fr: 'Comptes et serveur', en: 'Accounts and server' },
    role: 'Comptes, connexion et double authentification, données personnelles, secrets chiffrés, notifications et courriels, '
      + 'IA dans l’appli et son coût, administration du serveur (comptes, tableau de bord, santé, alertes, journal des erreurs, '
      + 'sauvegardes, copie hors serveur), aide intégrée et messages à tous, jetons d’API personnels.',
    services: [
      'users', 'account', 'mfa', 'secrets', 'notifications', 'mail', 'mailtexts', 'courriels', 'maildigest',
      'admin', 'dashboard', 'health', 'alerts', 'errorlog', 'backups', 'offsite', 'help', 'announcements', 'aiusage', 'ai',
      'entretien',
      // 3.1 (lot 7, BK6) : jetons d'API personnels (/api/v1)
      'apitokens',
      // 3.1 (lot 7, IA6) : Claude voit l'écran (résumé projeté avec les droits du membre)
      'ai-ecran',
      // 3.2 (lot 8, SV4 / AD2) : état de l'hôte (durcir --verifier) et mise à jour vue depuis l'appli
      'hote', 'maj',
      // 3.2 (lot 8, supervision-usage) : mesures du serveur, limites, mesures d'usage, journal filtré, santé des comptes,
      // sonde de production, certificat HTTPS
      'mesures', 'limites', 'usage', 'journal-admin', 'comptes-sante', 'sonde', 'certificat',
      // 3.2 (lot 8, AD7, AD3, AD8) : demandes d'accès des MJ, restauration ciblée, données personnelles
      'demandes-acces', 'restauration', 'donnees-perso', 'identite',
      // 4.0 (musique) : compte Spotify lié par chacun (PKCE, jetons chiffrés, rafraîchissement)
      'spotify',
      // 4.3 (rail) : retours de la table sur l'appli (deux questions après une session, « Signaler un souci »)
      'retours',
      // 4.3 (Bureau des scribes) : pack de compétences Claude (SKILL.md génériques) téléchargé depuis l'aide
      'competences',
    ],
    interface: {
      // tout domaine prévient ses membres (cloche, temps réel, push)
      notifications: ['notifyMembers', 'notifyUser'],
      // webhook Slack de la campagne (campagne/slack) ; 3.2 (lot 10, BK9) : webhook Discord (campagne/discord : réglé ou non)
      secrets: ['describe', 'getSecret'],
      // compte créé à l'acceptation d'une invitation ou à l'import d'une campagne
      users: ['createUser'],
      // 3.2 (lot 8, SV10) : place maximale par membre, vérifiée à l'envoi d'un fichier (campagne/assets)
      limites: ['verifierPlaceMembre'],
      // 4.0 (musique) : la musique de la campagne (mj/musique) pilote le compte Spotify du MJ qui agit, et lui seul
      spotify: ['appel', 'compteDe', 'disponible', 'erreur'],
    },
  },

  campagne: {
    nom: { fr: 'Campagne et base commune', en: 'Campaign and shared base' },
    role: 'Campagnes, membres, invitations, réglages, quotas et cycle de vie (archive, transmission, clone, export et import '
      + 'entre serveurs) ; entrées du wiki et des espaces privés (création, lecture filtrée par les droits, révisions, liens, '
      + 'commentaires, corbeille, écriture à plusieurs en direct), fichiers, fil d’activité, recherche plein texte, exports, vues '
      + 'personnalisées, résumé des hubs de navigation, couverture de la campagne, accueil des campagnes, '
      + 'succès du groupe, Slack et Discord, campagne d’essai des premiers pas, file des travaux d’écriture (Bureau des scribes).',
    services: [
      'campaigns', 'lifecycle', 'quotas', 'campaignarchive', 'importer', 'exporter', 'entries', 'entryremove', 'corbeille',
      'activity', 'assets', 'search', 'slack', 'layouts', 'achievements', 'hubs',
      // 3.1 (lot 6, BK8) : wiki écrit à plusieurs en direct (document partagé d'une entrée)
      'coedition',
      // 3.2 (lot 9, VP10) : couverture de la campagne (ce qui est publié à toute la table)
      'couverture',
      // 3.2 (lot 10, UX7) : campagne d'essai privée et guidée (bac à sable des premiers pas)
      'bacasable',
      // 3.2 (lot 10, BK9) : annonces vers Discord (soirée planifiée, résumé publié), toujours confirmées
      'discord',
      // 4.0 (table-joueurs) : campagne tenue par les joueurs (création, organisateurs, bascule), personnages hors Grimoire
      'tablejoueurs',
      // 4.0.2 (accueil-campagnes) : résumé de l'accueil des campagnes (GET /me/hall), lu avec les droits du compte
      'hall',
      // 4.3 (Bureau des scribes) : file des travaux d'écriture (résumé de la soirée, traduction d'une page), propositions
      // rendues par le Claude d'un membre et acceptées par services/entries.js avec les droits de qui accepte
      'scribes',
    ],
    interface: {
      // succès du groupe repris par la chronique d'un personnage
      achievements: ['compute'],
      activity: ['listActivity', 'logActivity'],
      // fichiers envoyés par un autre domaine (audio de l'ambiance, import) ; 3.2 (JO9) : fichier d'une note vocale retiré
      // 3.2 (MJ6) : open : la bibliothèque du MJ garde l'image d'une carte ou le portrait d'un PNJ qu'il lit
      assets: ['open', 'save', 'unlinkUpload'],
      campaigns: ['checkSettings', 'inviteIssuerOk'],
      // 3.2 (AD3) : une campagne rendue depuis une sauvegarde passe par l'export et l'import d'archive éprouvés
      campaignarchive: ['CHUNK', 'appendChunk', 'applyImport', 'buildArchive', 'previewImport', 'startImport'],
      // le cœur commun : chaque domaine range ses données de jeu dans des entrées, toujours lues avec les droits
      entries: ['autoLink', 'create', 'get', 'invalidateNames', 'list', 'notify', 'present', 'remove', 'update'],
      // quotas d'IA et de place, lus par l'administration et par l'IA dans l'appli
      // 3.2 (AD7) : grantOf et setGrant : une demande d'accès acceptée donne le droit de créer des campagnes, avec ses quotas
      // 3.2 (JO9) : checkStorage : la place de la campagne avant d'y garder une note vocale
      quotas: ['aiReserve', 'campaignDay', 'checkStorage', 'grantOf', 'quotaOf', 'setGrant', 'usage'],
      // contexte de l'IA dans l'appli
      search: ['search'],
    },
  },

  personnage: {
    nom: { fr: 'Personnages', en: 'Characters' },
    role: 'Fiches de personnage et tout ce qui les modifie par le moteur de règles (actions, annulation, versions de règles de '
      + '2014, créatures, marques et bonus du MJ, expérience, dons entre joueurs, intermèdes), fiche calculée pour Claude, '
      + 'chronique du personnage, journal des gestes et frise de la fiche, objets non identifiés, vitrine, tableau de bord personnel.',
    services: ['characters', 'classic', 'creatures', 'gmmarks', 'bonuses', 'xp', 'gifts', 'sheetsummary', 'chronicle', 'downtime', 'journal-fiche',
      'objets-inconnus', 'prestige', 'tableaubord',
      // 3.2 (lot 9, JO8) : personnages prétirés (pris, repris, donnés)
      'pretires',
      // 4.0 (atelier-import) : sous-classes maison de la campagne sur les fiches (rattachement, instantané, sorts associés)
      'maison-fiche'],
    interface: {
      // la fiche ne change que par applyAction (moteur, historique, annulation) ; lecture selon le partage
      // 3.1 (VP3) : portrait selon le partage (écran de table)
      // 3.2 (AD3) : saveSheetAs, une fiche rendue par l'administration passe par la fiche (révision, journal, annulable)
      // 4.0 (table-joueurs) : estHors, horsModifiable, updateSheet : personnage hors Grimoire (fiche légère tenue par la
      // table, écrite par updateSheet), inscrit au combat par tout joueur
      // 4.0.2 (accueil-campagnes) : project, la fiche projetée selon le partage (campagne/hall : classe et niveau sur la carte)
      characters: ['applyAction', 'createSync', 'estHors', 'get', 'horsModifiable', 'hpState', 'list', 'loadRules', 'onCharacterPublished', 'portraitOf', 'project',
        'rulesSync', 'saveSheetAs', 'updateSheet'],
      // livre de campagne (exports)
      chronicle: ['forBook'],
      // suppression d'un compte : ses dons en attente sont refusés
      gifts: ['decline'],
      // 3.1 (BK4) : chaque opération du combat au journal ; journal d'une campagne dans son archive
      // 3.2 (AD3) : etatApres et evenementA : fiche rendue à une date du journal
      'journal-fiche': ['autourCombat', 'depuisArchive', 'etatApres', 'evenementA', 'noterDebutCombat', 'pourArchive'],
      // fiche calculée envoyée à l'IA dans l'appli
      sheetsummary: ['computed', 'registers', 'reserves', 'reservesText'],
      // 3.1 (VP39) : signatures du critique gagnées par les succès, montrées avec les dés de la campagne
      prestige: ['signaturesDebloquees'],
      // 3.2 (JO8) : un membre qui quitte la campagne rend les prétirés qu'il jouait
      pretires: ['onMemberGone'],
    },
  },

  table: {
    nom: { fr: 'Session à la table', en: 'Session at the table' },
    role: 'La session en direct et son fil, combat partagé, dés et demandes de jet, sondage éclair, sécurité de la '
      + 'table, écran de table, plateau de jeu et vision, bilan de session, butin pris ; combat en direct (tour de monstre '
      + 'en un geste, réactions hors tour, difficulté en direct), chuchotements et réactions du fil, notes vocales de session, rétrospective de la saison.',
    services: ['sessions', 'combat', 'dice', 'rollrequests', 'polls', 'pollview', 'safety', 'display', 'recap', 'board', 'vision', 'loottake', 'presence',
      'combat-direct', 'chuchotements', 'reactionsfil', 'difficulte',
      // 3.2 (lot 9, JO9) : notes vocales de session (privées à leur auteur, partageables au MJ)
      'notesvocales',
      // 3.2 (lot 9, VP14) : rétrospective « La saison » (agrégats du bilan avec les droits du lecteur)
      'saison',
      // 4.0 (table-joueurs-2) : « Après la session » (repérage sans IA, création en lot, journal) et index pour Claude
      'apres-session',
      // télécommande du conteur (après la 4.3.1) : lien d'un soir sans compte, jets annoncés, écran de table, ambiance
      'telecommande'],
    interface: {
      // salles de donjon (MJ) : jetons et révélations sur le plateau ; 4.3 (plans-peuples) : onTokenMoved, une salle dont
      // la zone est armée réagit quand un personnage y entre (mj/peuplement)
      board: ['get', 'onTokenMoved', 'op'],
      // rencontres et salles de donjon (MJ) lancées dans le combat ; lignes du journal du combat rédigées (journal-fiche)
      combat: ['current', 'logText', 'op', 'start'],
      // écran de table : ambiance (MJ) ; jetons et invitations retirés avec un compte ou une campagne
      display: ['actorOf', 'dropDeadInvites', 'list', 'resolve', 'revokeByCreator'],
      // suppression par la route commune des entrées (entryremove)
      polls: ['remove'],
      // représentation d'un sondage dans les entrées et les exports
      pollview: ['pollView'],
      // chronique d'un personnage
      recap: ['combatSummary'],
      // jets demandés par une rencontre, une salle ou un piège (MJ)
      rollrequests: ['create', 'playerChars'],
      // 4.3 (rail) : les retours sur l'appli (compte/retours) ne se demandent qu'à qui était à une session terminée
      safety: ['endedSessions', 'wasThere'],
      // rapport d'expédition (monde) ; soirée commencée par le MJ d'une sortie (mj)
      sessions: ['digest', 'feed', 'start'],
    },
  },

  monde: {
    nom: { fr: 'Monde et règles', en: 'World and rules' },
    role: 'Référence de règles (versions de règles, contenu maison), cartes et leur brouillard, carte des joueurs, atlas à plusieurs niveaux, carte de région, Marches de '
      + 'l’Ouest (expéditions, préparatifs, rappels), temps de jeu et événements programmés, « pendant ce temps… » entre deux sessions.',
    services: ['srd', 'homebrew', 'visuels', 'cartes', 'atlas', 'region', 'marches', 'packing', 'reminders', 'gameevents', 'pendant',
      // 4.3 (cartographes) : carte des joueurs, calque tracé de mémoire par les membres par-dessus une carte
      'calque'],
    interface: {
      // garde-fous et projection des cartes, appelés par les entrées ; vue complète pour le plateau et les salles
      cartes: ['afterMapWrite', 'fullMapView', 'guardMapWrite', 'guardPinWrite', 'mapPublicAsset', 'projectEntryData'],
      // réglages de la campagne : le temps de jeu qui avance déclenche les événements programmés
      gameevents: ['onSettingsChange'],
      // contenu maison : fiches résolues pour le combat, les créatures, les suivants, l'IA, l'export de campagne
      // 3.2 (MJ6) : get et create : la bibliothèque du MJ copie une fiche maison et la recopie dans une autre campagne
      homebrew: ['HB_KINDS', 'checkHidden', 'create', 'get', 'getRef', 'hiddenFilter', 'hiddenRefs', 'list', 'normalize', 'onlyKinds'],
      // rappels par courriel de qui n'a pas de notification push (compte/maildigest)
      reminders: ['dueReminders', 'runReminders'],
      // 3.2 (lot 9, VP14) : distance parcourue de la saison, routes projetées pour le lecteur (table/saison)
      region: ['get'],
      // 3.1 (BK7) : la recherche plein texte indexe les fiches de la version de règles de la campagne
      // 4.0 (srd-francais) : l'index plein texte prend aussi le texte français officiel et l'ancien nom (alias)
      srd: ['KINDS', 'aliases', 'all', 'available', 'get', 'rulesetFor', 'search', 'toText', 'withVf'],
      // 4.0 (finitions-b) : visuel d'un monstre au combat (projection du lecteur) et image pour l'écran de table
      visuels: ['imageOf', 'visualFor'],
    },
  },

  mj: {
    nom: { fr: 'Outils du MJ', en: 'GM tools' },
    role: 'Ce que prépare et mène le MJ : rencontres, plan de session en scènes, donjons et pièges, suivants et mercenaires, '
      + 'ambiance sonore, régie de l’écran de table, plusieurs MJ par campagne, boutiques, documents à révéler par morceaux, '
      + 'bibliothèque personnelle du MJ, carnet de bord de la session, équilibre des projecteurs, brouillon de session assisté.',
    services: ['encounters', 'scenes', 'dungeon', 'followers', 'ambiance', 'regie', 'gmteam', 'shops', 'morceaux',
      // 4.3 (plans-peuples) : donjon peuplé, zones qui réagissent, lieux des Marches proposés au MJ
      'peuplement',
      // 3.2 (lot 10, mj-carnet) : bibliothèque personnelle du MJ (MJ6), carnet de bord (MJ7), équilibre des projecteurs (MJ8),
      // brouillon de session assisté (MJ3)
      'bibliotheque', 'carnetbord', 'projecteurs', 'brouillon',
      // 4.0 (musique) : Spotify du MJ, playlists de campagne, musique des scènes, YouTube sur l'écran de table
      'musique'],
    interface: {
      // campagne archivée ou module éteint : l'ambiance s'arrête ; suppression par la route commune
      // télécommande du conteur (table/telecommande) : lancer une ambiance de la table, faire silence ; ce qui joue
      ambiance: ['command', 'currentOf', 'forget', 'remove'],
      // 3.2 (MJ3) : l'IA (mode « plan ») lit la matière du brouillon avec les droits du MJ et vérifie la réponse
      brouillon: ['contexte', 'valider'],
      // écran de table
      dungeon: ['tvExtra'],
      // 4.3 (rail) : langue de la table, pour le résumé de session de l'IA (compte/ai) : rien de propre à une table
      encounters: ['tableLang'],
      // écran de table : un document en morceaux recollé ; suppression par la route commune (avec ses morceaux)
      morceaux: ['pourEcran', 'retirer'],
      // suivants au combat, dans les préparatifs et le rapport d'expédition ; suppression par la route commune
      followers: ['blockOf', 'combatView', 'combatant', 'fromCombat', 'outOfFight', 'packingSummary', 'remove', 'reportLines'],
      // écran de table : ce que la régie montre (écran noir, minuteur, PNJ qui parle, ouverture, générique) ; 4.0
      // (immersion-scenes) : scène illustrée montrée plein écran et son image ; 4.3 (table-joueurs-complete) : régie
      // remise à vide quand la campagne passe aux joueurs (campagne/tablejoueurs)
      // télécommande du conteur (table/telecommande) : command (montrer une fiche publiée, la retirer, écran noir), stateOf
      regie: ['command', 'forDisplay', 'reinitialiser', 'sceneForDisplay', 'shownForDisplay', 'stateOf'],
      // écran de table
      scenes: ['tvShown'],
      // achats d'un intermède (personnage/downtime)
      shops: ['buy', 'costOf', 'refund'],
    },
  },
};

/** Domaine d'un service (nom de fichier sans « .js »), ou null s'il n'est pas rangé. */
export function domaineDe(service) {
  for (const [d, def] of Object.entries(DOMAINES)) if (def.services.includes(service)) return d;
  return null;
}

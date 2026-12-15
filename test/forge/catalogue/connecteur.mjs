// La Forge (QA1) : catalogue des cas d'usage, domaine « Connecteur Claude et IA dans l’appli ».
// Un cas = { id, titre: { fr }, acteur, etapes, attendu, elements, verifie_par, etat?, question? } : voir docs/FORGE.md.
// Chaque élément du code (test/forge/lib/inventaire.mjs) appartient à au moins un cas ; verifie_par ne cite que des couches
// de la Forge (QA…) ou des fichiers de test qui existent, et la couche QA1 ne compte un élément « couvert » que si l’un
// d’eux le touche réellement (traces : test/forge/lib/traces.mjs, ou `couvre` d’une couche).
export const domaine = { id: 'connecteur', titre: { fr: 'Connecteur Claude et IA dans l’appli' } };

export const cas = [
  {
    id: 'connecteur.identite',
    titre: { fr: 'Relier son compte Claude et savoir qui l’on est' },
    acteur: 'connecteur',
    etapes: [
      'Relier le connecteur (OAuth : enregistrement, PKCE, consentement)',
      'Appeler whoami (avec les membres de chaque campagne)',
      'Lister puis révoquer ses connexions depuis l’appli',
    ],
    attendu: 'Claude ne voit jamais plus que le joueur ; jeton révoqué refusé',
    elements: [
      'route:GET /me/connector',
      'route:DELETE /me/connector/:clientId',
      'outil:whoami',
      'ecran:claude',
      'module:claude',
    ],
    verifie_par: [
      'QA4',
      'QA5',
      'QA6',
      'unit:test/server/mcp.test.js',
      'unit:test/server/modules.test.js',
      'unit:test/server/oauth-m5.test.js',
      'e2e:test_outils.py',
    ],
  },
  // 3.1 (lot 7, IA2) : vingt et un outils de plus, appelés avec les droits du membre ; accord demandé avant d'écrire
  {
    id: 'connecteur.outils-joueur',
    titre: { fr: 'Par Claude : avis, message au MJ, dons, intermèdes, suivants et créneaux' },
    acteur: 'connecteur',
    etapes: [
      'Lire ses avis et les marquer lus',
      'Écrire au MJ (question réservée au MJ)',
      'Donner, accepter ou refuser un don ; déclarer un intermède',
      'Lire les suivants ; proposer des créneaux et y répondre',
    ],
    attendu: 'Mêmes verdicts que l’appli pour chaque rôle et chaque état de campagne ; accord demandé avant d’écrire ou de partager ; texte des membres entre balises',
    elements: [
      'outil:list_notifications',
      'outil:mark_notifications_read',
      'outil:ask_gm',
      'outil:give_gift',
      'outil:answer_gift',
      'outil:downtime',
      'outil:list_followers',
      'outil:propose_slots',
      'outil:answer_slots',
    ],
    verifie_par: ['QA5', 'QA6', 'QA7', 'unit:test/server/mcp-v4.test.js'],
  },
  // 4.3 (Bureau des scribes) : la file des travaux d'écriture, faite par le Claude d'un membre avec son abonnement
  {
    id: 'connecteur.travaux-ecriture',
    titre: { fr: 'Par Claude : faire les travaux d’écriture de la table (« fais les travaux du Grimoire »)' },
    acteur: 'connecteur',
    etapes: [
      'Télécharger la compétence « fais les travaux du Grimoire » depuis l’aide et l’ajouter à Claude',
      'Lister les travaux à faire, en prendre un : consigne écrite par le Grimoire, contexte limité à ce que voit le groupe',
      'Rendre la proposition (résumé de session, ou traduction avec son titre)',
    ],
    attendu: 'Rien ne change dans la campagne avant « Accepter » ; le MJ qui prend un travail ne reçoit que ce que voit le groupe ; texte des membres entre balises (consigne glissée dans une note jamais suivie) ; invité et campagne archivée refusés ; pack sans secret',
    elements: [
      'outil:list_writing_jobs',
      'outil:take_writing_job',
      'outil:submit_writing_job',
      'route:GET /help/skills/:id',
      'aide:connecteur-travaux',
    ],
    verifie_par: ['QA4', 'QA6', 'unit:test/server/mcp-scribes.test.js', 'unit:test/server/scribes.test.js'],
  },
  {
    id: 'connecteur.outils-table',
    titre: { fr: 'Par Claude, le MJ à la table : tour suivant, dégâts, zone, ligne du fil, carte' },
    acteur: 'connecteur',
    etapes: [
      'Passer au tour suivant',
      'Infliger des dégâts, soigner, poser des états ; dégâts de zone avec sauvegardes',
      'Corriger une ligne du fil',
      'Révéler une salle d’une carte à brouillard',
    ],
    attendu: 'Réservé au MJ (ou à l’auteur de la ligne) ; campagne archivée ou module éteint : refusé comme dans l’appli',
    elements: [
      'outil:next_turn',
      'outil:update_combatant',
      'outil:area_damage',
      'outil:edit_session_event',
      'outil:reveal_map_area',
    ],
    verifie_par: ['QA6', 'QA7', 'unit:test/server/mcp-v4.test.js'],
  },
  {
    id: 'connecteur.outils-prepa',
    titre: { fr: 'Par Claude, le MJ qui prépare : scènes, indices, horloges, temps de jeu, ambiance' },
    acteur: 'connecteur',
    etapes: [
      'Lire les plans de session et avancer une scène',
      'Marquer un indice trouvé',
      'Lire l’heure, la météo et les horloges du jeu ; avancer une horloge',
      'Lister et jouer une ambiance',
    ],
    attendu: 'Les horloges et indices du MJ restent invisibles aux joueurs ; gestes réservés au MJ ; canaris jamais renvoyés',
    elements: [
      'outil:get_game_time',
      'outil:advance_clock',
      'outil:list_scenes',
      'outil:advance_scene',
      'outil:mark_clue_found',
      'outil:set_ambiance',
    ],
    verifie_par: ['QA5', 'QA6', 'QA7', 'unit:test/server/mcp-v4.test.js'],
  },
  {
    id: 'connecteur.ia-appli',
    titre: { fr: 'Assistant IA dans l’appli' },
    acteur: 'joueur',
    etapes: [
      'Ouvrir l’assistant',
      'Poser une question',
    ],
    attendu: 'Clé du joueur, sinon de la campagne, sinon fonction masquée ; plafonds ; rien en environnement d’essai avec une clé partagée',
    elements: [
      'route:GET /campaigns/:cid/ai',
      'route:POST /campaigns/:cid/ai',
    ],
    verifie_par: [
      'QA4',
      'QA5',
      'unit:test/server/aiusage.test.js',
    ],
  },
  {
    id: 'connecteur.ia-ecran',
    titre: { fr: 'Claude qui voit l’écran : ouvrir l’assistant depuis la fiche ou le combat, appliquer une proposition (3.1, IA6)' },
    acteur: 'joueur',
    etapes: [
      'Depuis sa fiche ou le combat, toucher le bouton Claude',
      'Voir « Claude voit … » et, en dépliant, le résumé exact qu’il reçoit',
      'Poser une question ; Claude propose des gestes sur son personnage en cartes « Appliquer »',
      'Toucher « Appliquer » (ou « Ignorer ») ; « Annuler » comme pour une commande tapée',
    ],
    attendu: 'Le client ne donne que la vue et l’identifiant ; le résumé est projeté par le serveur avec les droits du membre (combattant caché absent pour un joueur, fiche d’un autre selon son partage, entrée illisible : rien) ; propositions vérifiées par la barre du moteur, jamais appliquées sans geste, seulement sur son propre personnage ; aucun appel payant ajouté (mêmes clés et plafonds)',
    elements: [
      'route:GET /campaigns/:cid/ai/screen',
      'route:POST /campaigns/:cid/ai',
      'ecran:claude',
      'module:claude',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/ia6-ecran.test.js',
      'e2e:test_claude_ecran.py',
    ],
  },
  {
    id: 'connecteur.vues-ressources-questions',
    titre: { fr: 'Voir la fiche, le combat, la carte, le sondage ou un bloc de stats dans Claude ; ressources et abonnements ; questions pendant un outil' },
    acteur: 'connecteur',
    etapes: [
      'Demander sa fiche, le combat, la carte, le sondage ou un monstre : la vue MCP Apps s’affiche sous la réponse',
      'Voter depuis la vue du sondage (confirmation dans la vue)',
      'Lire et s’abonner à une ressource (fiche, entrée, règle, combat) ; perdre le droit de la lire',
      'Publier une entrée, lancer un sort sans niveau, acheter sans personnage : répondre à la question, ou refuser',
    ],
    attendu: 'Vue et ressource = rien de plus que l’outil (brouillard, PV cachés, fiche masquée) ; abonnement coupé sans rien révéler ; refus = rien d’écrit ; client sans élicitation : comportement d’avant',
    elements: [
      'aide:connecteur-vues',
      'outil:get_character',
      'outil:get_combat',
      'outil:get_map',
      'outil:get_poll',
      'outil:vote_poll',
      'outil:srd_get',
      'outil:get_entry',
      'outil:publish_entry',
      'outil:create_entry',
      'outil:cast_spell',
      'outil:buy_from_shop',
      'outil:roll_dice',
    ],
    verifie_par: [
      'QA5',
      'QA6',
      'unit:test/server/mcp-apps-ressources.test.js',
      'unit:test/web/mcp-apps.test.js',
      'unit:test/shared/help.test.js',
      'e2e:test_mcp_apps.py',
    ],
  },
  // 4.0 (table-joueurs-2) : ce qui existe déjà dans la campagne, avant de la nourrir après une session
  {
    id: 'connecteur.index-campagne',
    titre: { fr: 'Claude fait le point sur la campagne (index en peu de mots) avant de créer des pages après une session' },
    acteur: 'connecteur',
    etapes: [
      'Demander à Claude de ranger ses notes de la session dans la campagne',
      'Claude appelle campaign_index (types et nombre facultatifs), puis propose les pages à créer et les liens',
      'Accepter ou refuser chaque création (create_entry, update_entry)',
    ],
    attendu: 'Lecture seule ; seulement ce que le membre lit (jamais le privé d’un autre ni une entrée « MJ » pour un joueur) ; quêtes ouvertes, dernière session, personnages hors Grimoire ; texte libre des membres entre balises member_content ; anglais sans français ; aucun appel à l’API Claude par le serveur',
    elements: [
      'outil:campaign_index',
      'aide:connecteur-apres-session',
    ],
    verifie_par: [
      'QA5',
      'unit:test/server/mcp-index.test.js',
      'unit:test/server/apres-session.test.js',
    ],
  },
  // 4.2 (contenu-bilingue) : traduire les pages de la campagne par le connecteur
  {
    id: 'connecteur.traduire-pages',
    titre: { fr: 'Claude traduit une page de la campagne (anglais ↔ français) sans toucher l’original' },
    acteur: 'connecteur',
    etapes: [
      'Demander à Claude de traduire une page : get_entry montre la langue de l’original et la traduction existante',
      'Accepter l’écriture : update_entry avec patch.trad (langue, titre, texte) ; null la retire',
    ],
    attendu: 'Original intact ; mêmes droits que l’appli ; traduction dans la langue de l’original refusée ; « à revoir » quand l’original change',
    elements: [
      'outil:get_entry',
      'outil:update_entry',
      'aide:connecteur-traduire',
    ],
    verifie_par: [
      'QA5',
      'unit:test/server/mcp-contenu-bilingue.test.js',
      'unit:test/shared/help.test.js',
    ],
  },
];

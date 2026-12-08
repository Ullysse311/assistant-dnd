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
      'Appeler whoami et list_campaigns',
      'Lister puis révoquer ses connexions depuis l’appli',
    ],
    attendu: 'Claude ne voit jamais plus que le joueur ; jeton révoqué refusé',
    elements: [
      'route:GET /me/connector',
      'route:DELETE /me/connector/:clientId',
      'outil:whoami',
      'outil:list_campaigns',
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
      'Lire et avancer les horloges ; lire l’heure et la météo du jeu',
      'Lister et jouer une ambiance',
    ],
    attendu: 'Les horloges et indices du MJ restent invisibles aux joueurs ; gestes réservés au MJ ; canaris jamais renvoyés',
    elements: [
      'outil:get_game_time',
      'outil:list_clocks',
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
];

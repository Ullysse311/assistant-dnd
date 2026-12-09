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
];

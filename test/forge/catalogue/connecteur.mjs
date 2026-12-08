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
];

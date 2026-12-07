// La Forge (QA1) : catalogue des cas d'usage, domaine « Base commune (wiki), notes et visibilités ».
// Un cas = { id, titre: { fr }, acteur, etapes, attendu, elements, verifie_par, etat?, question? } : voir docs/FORGE.md.
// Chaque élément du code (test/forge/lib/inventaire.mjs) appartient à au moins un cas ; verifie_par ne cite que des couches
// de la Forge (QA…) ou des fichiers de test qui existent, et la couche QA1 ne compte un élément « couvert » que si l’un
// d’eux le touche réellement (traces : test/forge/lib/traces.mjs, ou `couvre` d’une couche).
export const domaine = { id: 'wiki', titre: { fr: 'Base commune (wiki), notes et visibilités' } };

export const cas = [
  {
    id: 'wiki.entrees',
    titre: { fr: 'Créer, lire, modifier et lister les entrées du wiki' },
    acteur: 'joueur',
    etapes: [
      'Créer une entrée (privée par défaut)',
      'La lire et la modifier (version attendue)',
      'Lister et filtrer par type',
      'Faire de même par le connecteur',
    ],
    attendu: 'Privé par défaut ; conflit de version 409 ; un invité n’écrit jamais ; filtre SQL unique des droits',
    elements: [
      'route:GET /campaigns/:cid/entries',
      'route:POST /campaigns/:cid/entries',
      'route:GET /campaigns/:cid/entries/:id',
      'route:PATCH /campaigns/:cid/entries/:id',
      'outil:list_entries',
      'outil:get_entry',
      'outil:create_entry',
      'outil:update_entry',
      'ecran:wiki',
      'ecran:e',
      'type:npc',
      'type:place',
      'type:faction',
      'type:item',
      'type:creature',
      'type:theory',
      'type:event',
    ],
    verifie_par: [
      'QA4',
      'QA6',
      'unit:test/server/api.test.js',
      'unit:test/server/mcp.test.js',
      'unit:test/web/soiree.test.js',
      'e2e:test_coeur.py',
      'e2e:test_g1.py',
      'e2e:test_listes.py',
      'e2e:test_visite.py',
    ],
  },
  {
    id: 'wiki.visibilite',
    titre: { fr: 'Publier ou partager une entrée (groupe, MJ, personnes choisies)' },
    acteur: 'joueur',
    etapes: [
      'Publier au groupe',
      'Partager avec le MJ seul ou des personnes choisies',
      'Vérifier ce que lit chaque acteur',
    ],
    attendu: 'Chaque acteur lit exactement selon la visibilité ; types réservés au MJ jamais lus par un joueur',
    elements: [
      'route:POST /campaigns/:cid/entries/:id/visibility',
      'outil:publish_entry',
    ],
    verifie_par: [
      'QA4',
      'QA5',
      'QA6',
      'unit:test/server/api.test.js',
      'unit:test/server/mcp-v2.test.js',
    ],
  },
  {
    id: 'wiki.corbeille',
    titre: { fr: 'Mettre à la corbeille, restaurer, purger' },
    acteur: 'joueur',
    etapes: [
      'Mettre une entrée à la corbeille',
      'La restaurer',
      'La purger',
    ],
    attendu: 'Entrée supprimée visible de son seul auteur ; types gérés par leur service supprimés par ce service',
    elements: [
      'route:DELETE /campaigns/:cid/entries/:id',
      'route:POST /campaigns/:cid/entries/:id/restore',
      'route:DELETE /campaigns/:cid/entries/:id/purge',
      'outil:delete_entry',
    ],
    verifie_par: [
      'QA4',
      'QA6',
      'unit:test/server/ambiance.test.js',
      'unit:test/server/api.test.js',
      'unit:test/server/mcp.test.js',
    ],
  },
  {
    id: 'wiki.revisions',
    titre: { fr: 'Historique des révisions d’une entrée' },
    acteur: 'joueur',
    etapes: [
      'Modifier une entrée plusieurs fois',
      'Lire ses révisions',
    ],
    attendu: 'Révisions d’une entrée partagée lues selon les lecteurs de chaque révision',
    elements: [
      'route:GET /campaigns/:cid/entries/:id/revisions',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/api.test.js',
    ],
  },
  {
    id: 'wiki.liens-relations',
    titre: { fr: 'Liens entre entrées et carte des relations' },
    acteur: 'joueur',
    etapes: [
      'Lier deux entrées',
      'Ouvrir la carte des relations',
      'Retirer le lien',
    ],
    attendu: 'Un lien vers une entrée illisible n’en révèle rien',
    elements: [
      'route:POST /campaigns/:cid/entries/:id/links',
      'route:DELETE /campaigns/:cid/entries/:id/links/:to',
      'ecran:relations',
      'type:relation',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/api.test.js',
      'e2e:test_chargement.py',
    ],
  },
  {
    id: 'wiki.commentaires',
    titre: { fr: 'Commenter une entrée' },
    acteur: 'joueur',
    etapes: [
      'Commenter une entrée lisible',
      'Supprimer son commentaire',
    ],
    attendu: 'Visibilité du commentaire respectée ; un invité ne commente pas',
    elements: [
      'route:POST /campaigns/:cid/entries/:id/comments',
      'route:DELETE /campaigns/:cid/comments/:commentId',
      'outil:add_comment',
    ],
    verifie_par: [
      'QA4',
      'QA6',
      'unit:test/server/api.test.js',
      'unit:test/server/mcp.test.js',
    ],
  },
  {
    id: 'wiki.au-mj',
    titre: { fr: 'Écrire au MJ et suivre sa réponse ; voter' },
    acteur: 'joueur',
    etapes: [
      'Écrire une question au MJ',
      'Le MJ répond',
      'Marquer résolue ; voter sur une entrée',
    ],
    attendu: 'Question visible du MJ et de son auteur seulement',
    elements: [
      'route:POST /campaigns/:cid/entries/:id/resolve',
      'route:POST /campaigns/:cid/entries/:id/vote',
      'ecran:boite',
      'type:question',
    ],
    verifie_par: [
      'QA4',
      'QA5',
      'unit:test/server/api.test.js',
      'e2e:test_sante.py',
    ],
  },
  {
    id: 'wiki.carnet',
    titre: { fr: 'Carnet personnel : notes rapides' },
    acteur: 'joueur',
    etapes: [
      'Ajouter une note rapide',
      'La retrouver par mot-clé',
    ],
    attendu: 'Notes privées par défaut',
    elements: [
      'ecran:carnet',
      'type:note',
    ],
    verifie_par: [
      'QA5',
      'e2e:test_liens.py',
    ],
  },
  {
    id: 'wiki.quetes-objectifs',
    titre: { fr: 'Quêtes du groupe, objectifs personnels, rappels et compteurs' },
    acteur: 'joueur',
    etapes: [
      'Ouvrir les quêtes',
      'Ajouter un objectif personnel, un rappel, un compteur',
    ],
    attendu: 'Objectifs privés ; rappels envoyés une seule fois',
    elements: [
      'ecran:quetes',
      'ecran:objectifs',
      'type:quest',
      'type:reminder',
      'type:counter',
    ],
    verifie_par: [
      'unit:test/server/horloges.test.js',
      'e2e:test_chargement.py',
      'e2e:test_horloges.py',
      'e2e:test_outils_mj.py',
      'e2e:test_visite.py',
    ],
  },
  {
    id: 'wiki.rumeurs-citations',
    titre: { fr: 'Rumeurs et citations de la table' },
    acteur: 'joueur',
    etapes: [
      'Ajouter une rumeur, la confirmer ou la démentir',
      'Ajouter une citation',
    ],
    attendu: 'Modules « rumeurs » et « citations » respectés',
    elements: [
      'ecran:rumeurs',
      'ecran:citations',
      'type:rumor',
      'type:quote',
    ],
    verifie_par: [
      'e2e:test_plateau.py',
      'e2e:test_wiki.py',
    ],
  },
  {
    id: 'wiki.documents',
    titre: { fr: 'Documents révélés par le MJ' },
    acteur: 'mj',
    etapes: [
      'Préparer un document (fichier et entrée en visibilité MJ)',
      'Le révéler',
      'Les joueurs l’ouvrent',
    ],
    attendu: 'Invisible avant la révélation ; tout le groupe notifié ensuite',
    elements: [
      'ecran:documents',
      'type:handout',
    ],
    verifie_par: [
      'e2e:test_des_tv.py',
      'e2e:test_visite.py',
    ],
  },
  {
    id: 'wiki.registres',
    titre: { fr: 'Registres et collections' },
    acteur: 'joueur',
    etapes: [
      'Ouvrir une collection',
      'Ajouter une ligne au registre (appli ou connecteur)',
    ],
    attendu: 'Module « registres » respecté',
    elements: [
      'outil:list_registers',
      'outil:add_register_entry',
      'ecran:collections',
      'type:collection',
      'type:collection_item',
    ],
    verifie_par: [
      'QA6',
      'unit:test/server/mcp-v2.test.js',
      'unit:test/server/q2-connecteur.test.js',
      'e2e:test_q1.py',
    ],
  },
];

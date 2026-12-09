// La Forge (QA1) : catalogue des cas d'usage, domaine « Outils du MJ ».
// Un cas = { id, titre: { fr }, acteur, etapes, attendu, elements, verifie_par, etat?, question? } : voir docs/FORGE.md.
// Chaque élément du code (test/forge/lib/inventaire.mjs) appartient à au moins un cas ; verifie_par ne cite que des couches
// de la Forge (QA…) ou des fichiers de test qui existent, et la couche QA1 ne compte un élément « couvert » que si l’un
// d’eux le touche réellement (traces : test/forge/lib/traces.mjs, ou `couvre` d’une couche).
export const domaine = { id: 'mj', titre: { fr: 'Outils du MJ' } };

export const cas = [
  {
    id: 'mj.ecran',
    titre: { fr: 'Écran du MJ' },
    acteur: 'mj',
    etapes: [
      'Ouvrir l’écran du MJ',
      'Personnaliser ses panneaux',
      'Suivre les horloges et compteurs',
    ],
    attendu: 'Réservé aux MJ de la campagne',
    elements: [
      'ecran:ecran-mj',
      'type:clock',
    ],
    verifie_par: [
      'e2e:test_horloges.py',
    ],
  },
  {
    id: 'mj.preparation',
    titre: { fr: 'Préparer la séance' },
    acteur: 'mj',
    etapes: [
      'Ouvrir la préparation',
      'Demander à Claude de préparer la séance',
    ],
    attendu: 'Prompt réservé au MJ',
    elements: [
      'prompt:prepare_session',
      'ecran:preparation',
    ],
    verifie_par: [
      'QA6',
      'unit:test/server/mcp-v2.test.js',
      'e2e:test_plusieurs_mj.py',
    ],
  },
  {
    id: 'mj.scenes',
    titre: { fr: 'Plans de séance, scènes et indices' },
    acteur: 'mj',
    etapes: [
      'Écrire un plan de séance',
      'Jouer une scène, révéler un indice, glisser une note',
      'Montrer une scène sur l’écran de table',
    ],
    attendu: 'Plans lus par un MJ seulement (ni joueur, ni invité, ni écran de table)',
    elements: [
      'route:GET /campaigns/:cid/scenes',
      'route:POST /campaigns/:cid/scenes',
      'route:GET /campaigns/:cid/scenes/current',
      'route:GET /campaigns/:cid/scenes/clues',
      'route:PUT /campaigns/:cid/scenes/clues/:id',
      'route:GET /campaigns/:cid/scenes/session/:sid',
      'route:GET /campaigns/:cid/scenes/:id',
      'route:PUT /campaigns/:cid/scenes/:id',
      'route:POST /campaigns/:cid/scenes/:id/ops',
      'route:POST /campaigns/:cid/scenes/:id/slip',
      'route:POST /campaigns/:cid/scenes/:id/tv',
      'ecran:scenes',
      'type:plan',
      'type:clue',
      'module:scenes',
    ],
    verifie_par: [
      'QA4',
      'QA5',
      'unit:test/server/scenes.test.js',
      'e2e:test_scenes.py',
    ],
  },
  {
    id: 'mj.rencontres',
    titre: { fr: 'Rencontres préparées' },
    acteur: 'mj',
    etapes: [
      'Préparer une rencontre (budget 2024)',
      'La lister',
      'La lancer en combat',
    ],
    attendu: 'Réservé au MJ ; monstres de la version de la campagne',
    elements: [
      'outil:list_encounters',
      'outil:prepare_encounter',
      'outil:start_encounter',
      'ecran:rencontres',
      'type:encounter',
    ],
    verifie_par: [
      'QA6',
      'unit:test/server/mcp-v3.test.js',
      'e2e:test_aleatoire.py',
    ],
  },
  {
    id: 'mj.generateurs-tables',
    titre: { fr: 'Générateurs et tables aléatoires' },
    acteur: 'mj',
    etapes: [
      'Tirer un trésor, une rencontre, un PNJ',
      'Créer une table aléatoire',
      'Tirer sur une table (appli ou connecteur)',
    ],
    attendu: 'Tables originales ; tirage selon la version de règles',
    elements: [
      'outil:list_tables',
      'outil:roll_table',
      'ecran:generateurs',
      'type:table',
    ],
    verifie_par: [
      'QA6',
      'unit:test/server/mcp-v3.test.js',
      'e2e:test_infobulles.py',
    ],
  },
  {
    id: 'mj.documents-morceaux',
    titre: { fr: 'Documents à révéler par morceaux : lettre déchirée, carte en fragments, énigme (3.1, MJ10)' },
    acteur: 'mj',
    etapes: [
      'Préparer une lettre, une carte (découpée dans le navigateur du MJ) ou une énigme',
      'Donner chaque morceau à toute la table, à certains joueurs, ou le reprendre',
      'Le joueur voit le document se recoller (révélation animée) ; l’écran de table montre les morceaux donnés à tous',
      'Un joueur propose une réponse à l’énigme : le serveur la vérifie, la récompense apparaît',
    ],
    attendu: 'Chacun ne tient que ses morceaux ; la réponse d’une énigme ne part jamais vers un client (QA5) ; 5 propositions par minute',
    elements: [
      'route:POST /campaigns/:cid/documents',
      'route:GET /campaigns/:cid/documents/:id',
      'route:POST /campaigns/:cid/documents/:id/donner',
      'route:PUT /campaigns/:cid/documents/:id/reponses',
      'route:POST /campaigns/:cid/documents/:id/repondre',
      'route:GET /campaigns/:cid/documents/:id/morceaux/:pid/image',
      'aide:morceaux',
    ],
    verifie_par: [
      'QA4',
      'QA5',
      'unit:test/server/morceaux.test.js',
      'unit:test/shared/morceaux.test.js',
      'e2e:test_monde_atlas.py',
    ],
  },
  {
    id: 'mj.bibliotheque',
    titre: { fr: 'Bibliothèque personnelle du MJ : envoyer depuis une campagne, reprendre dans une autre (3.2, MJ6)' },
    acteur: 'mj',
    etapes: [
      'Envoyer un PNJ, une carte, un piège, un monstre ou un objet maison à sa bibliothèque',
      'Ouvrir « Ma bibliothèque » dans une autre de ses campagnes et « Reprendre ici »',
      'Renommer ou supprimer un élément de sa bibliothèque',
    ],
    attendu: 'Propre au compte : jamais lisible d’un autre compte ni d’un joueur (QA5, canari) ; alerte avant de copier depuis une autre version des règles ; la copie est privée',
    elements: [
      'route:GET /me/library',
      'route:GET /me/library/:id',
      'route:PATCH /me/library/:id',
      'route:DELETE /me/library/:id',
      'route:GET /campaigns/:cid/library',
      'route:POST /campaigns/:cid/library',
      'route:POST /campaigns/:cid/library/:id/take',
      'ecran:bibliotheque',
      'aide:bibliotheque',
    ],
    verifie_par: [
      'QA4',
      'QA5',
      'unit:test/server/bibliotheque.test.js',
      'e2e:test_mj_carnet.py',
    ],
  },
  {
    id: 'mj.carnet-de-bord',
    titre: { fr: 'Carnet de bord en direct : chronomètre, marques rapides, promesses reprises dans le plan suivant (3.2, MJ7)' },
    acteur: 'mj',
    etapes: [
      'Pendant la session, ouvrir le panneau « Carnet de bord » de l’écran du MJ',
      'Noter « À reprendre », « Idée », une promesse à un joueur, « A brillé »',
      'Après la session, retrouver les marques ouvertes dans le plan de la suivante ; « Ajouter au plan », « Fait »',
    ],
    attendu: 'Réservé aux MJ de la campagne (joueurs, invités, écran de table : 403) ; le chronomètre retire les pauses',
    elements: [
      'route:GET /campaigns/:cid/logbook',
      'route:POST /campaigns/:cid/logbook',
      'route:PATCH /campaigns/:cid/logbook/:id',
      'route:DELETE /campaigns/:cid/logbook/:id',
      'aide:carnet-de-bord',
    ],
    verifie_par: [
      'QA4',
      'QA5',
      'unit:test/server/carnetbord.test.js',
      'e2e:test_mj_carnet.py',
    ],
  },
  {
    id: 'mj.projecteurs',
    titre: { fr: 'Équilibre des projecteurs : qui a eu la lumière, alerte douce après deux sessions dans l’ombre (3.2, MJ8)' },
    acteur: 'mj',
    etapes: [
      'Ouvrir « Projecteurs » dans l’espace du MJ',
      'Choisir les 2, 4 ou 8 dernières sessions',
      'Lire l’alerte douce d’un joueur resté dans l’ombre deux sessions de suite',
    ],
    attendu: 'Agrégats lus avec les droits du MJ et déterministes ; ordre alphabétique, jamais un classement ; jamais montré aux joueurs',
    elements: [
      'route:GET /campaigns/:cid/spotlight',
      'ecran:projecteurs',
      'aide:projecteurs',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/carnetbord.test.js',
      'unit:test/shared/projecteurs.test.js',
      'e2e:test_mj_carnet.py',
    ],
  },
  {
    id: 'mj.brouillon',
    titre: { fr: 'Brouillon de session avec Claude : plan en scènes proposé, rien de créé avant « Garder » (3.2, MJ3)' },
    acteur: 'mj',
    etapes: [
      'Dans Scènes, « Brouillon avec Claude » (grisé avec sa raison sans clé IA)',
      'Lire ce que Claude lira, écrire une consigne, « Proposer un plan »',
      '« Garder », « Autre proposition » ou « Annuler »',
    ],
    attendu: 'Contexte projeté par le serveur avec les droits du MJ (rien de privé d’un joueur) ; liens inventés retirés ; aucun plan créé avant « Garder » ; aucun appel réel dans les tests',
    elements: [
      'route:GET /campaigns/:cid/plan-draft',
      'aide:brouillon',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/brouillon.test.js',
      'e2e:test_mj_carnet.py',
    ],
  },
];

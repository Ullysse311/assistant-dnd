// La Forge (QA1) : catalogue des cas d'usage, domaine « Questions ouvertes depuis la revue 2.10 (à trancher par Julien) ».
// Un cas = { id, titre: { fr }, acteur, etapes, attendu, elements, verifie_par, etat?, question? } : voir docs/FORGE.md.
// Chaque élément du code (test/forge/lib/inventaire.mjs) appartient à au moins un cas ; verifie_par ne cite que des couches
// de la Forge (QA…) ou des fichiers de test qui existent, et la couche QA1 ne compte un élément « couvert » que si l’un
// d’eux le touche réellement (traces : test/forge/lib/traces.mjs, ou `couvre` d’une couche).
export const domaine = { id: 'questions', titre: { fr: 'Questions ouvertes depuis la revue 2.10 (à trancher par Julien)' } };

export const cas = [
  {
    id: 'questions.vocabulaire-seance',
    titre: { fr: 'Vocabulaire : « séance », « session » ou « soirée »' },
    acteur: 'mj',
    etapes: [
      'Trancher la question',
      'Écrire le comportement retenu et son test',
    ],
    attendu: 'Décision de Julien, puis cas vérifié comme les autres',
    elements: [
      'ecran:session',
      'outil:post_session_event',
    ],
    verifie_par: [],
    etat: 'en-attente',
    question: 'Quel mot l’interface garde-t-elle pour la soirée de jeu (séance, session ou soirée), dans les écrans, les guides et le connecteur ?',
  },
  {
    id: 'questions.rages-barbare-2014',
    titre: { fr: 'Rages « illimitées » du Barbare 2014 affichées 6' },
    acteur: 'joueur',
    etapes: [
      'Trancher la question',
      'Écrire le comportement retenu et son test',
    ],
    attendu: 'Décision de Julien, puis cas vérifié comme les autres',
    elements: [
      'action:useResource',
      'route:GET /campaigns/:cid/classic',
    ],
    verifie_par: [],
    etat: 'en-attente',
    question: 'Au niveau 20 en règles de 2014, les rages sont illimitées : la fiche doit-elle afficher « illimité » plutôt que 6 ?',
  },
  {
    id: 'questions.augmentations-a5e',
    titre: { fr: 'Augmentations d’espèce et d’historique cumulées en A5E' },
    acteur: 'joueur',
    etapes: [
      'Trancher la question',
      'Écrire le comportement retenu et son test',
    ],
    attendu: 'Décision de Julien, puis cas vérifié comme les autres',
    elements: [
      'route:GET /campaigns/:cid/classic',
      'action:advance',
    ],
    verifie_par: [],
    etat: 'en-attente',
    question: 'En Level Up A5E, les augmentations de caractéristique de l’espèce et de l’historique se cumulent-elles, ou l’une remplace-t-elle l’autre ?',
  },
  {
    id: 'questions.des-campagne-archivee',
    titre: { fr: 'Jets de dés sur une campagne archivée' },
    acteur: 'joueur',
    etapes: [
      'Trancher la question',
      'Écrire le comportement retenu et son test',
    ],
    attendu: 'Décision de Julien, puis cas vérifié comme les autres',
    elements: [
      'route:POST /campaigns/:cid/dice',
    ],
    verifie_par: [],
    etat: 'en-attente',
    question: 'Une campagne archivée est en lecture seule : un jet de dés (qui s’enregistre) doit-il y rester possible ?',
  },
  {
    id: 'questions.sondage-mj-invite',
    titre: { fr: 'MJ invité qui ne peut pas créer de sondage' },
    acteur: 'mj-sortie',
    etapes: [
      'Trancher la question',
      'Écrire le comportement retenu et son test',
    ],
    attendu: 'Décision de Julien, puis cas vérifié comme les autres',
    elements: [
      'route:POST /campaigns/:cid/polls',
      'outil:ask_poll',
    ],
    verifie_par: [],
    etat: 'en-attente',
    question: 'Le MJ invité d’une sortie doit-il pouvoir poser un sondage éclair pendant sa soirée ?',
  },
  {
    id: 'questions.repos-court-0-pv-2014',
    titre: { fr: 'Repos court à 0 PV en règles de 2014' },
    acteur: 'joueur',
    etapes: [
      'Trancher la question',
      'Écrire le comportement retenu et son test',
    ],
    attendu: 'Décision de Julien, puis cas vérifié comme les autres',
    elements: [
      'action:shortRest',
      'action:spendHitDice',
    ],
    verifie_par: [],
    etat: 'en-attente',
    question: 'En règles de 2014, un personnage à 0 PV (stabilisé) peut-il prendre un repos court et dépenser des dés de vie ?',
  },
  {
    id: 'questions.classes-sans-sorts',
    titre: { fr: 'Classes sans liste de sorts' },
    acteur: 'joueur',
    etapes: [
      'Trancher la question',
      'Écrire le comportement retenu et son test',
    ],
    attendu: 'Décision de Julien, puis cas vérifié comme les autres',
    elements: [
      'ecran:sorts',
      'action:spellAdd',
    ],
    verifie_par: [],
    etat: 'en-attente',
    question: 'Que montre l’écran des sorts pour une classe de 2014 dont la version de règles ne donne pas de liste de sorts ?',
  },
  {
    id: 'questions.panneau-scene',
    titre: { fr: 'Panneau « Scène en cours » absent des écrans du MJ déjà personnalisés' },
    acteur: 'mj',
    etapes: [
      'Trancher la question',
      'Écrire le comportement retenu et son test',
    ],
    attendu: 'Décision de Julien, puis cas vérifié comme les autres',
    elements: [
      'ecran:ecran-mj',
      'route:GET /campaigns/:cid/scenes/current',
    ],
    verifie_par: [],
    etat: 'en-attente',
    question: 'Le panneau « Scène en cours » doit-il être ajouté d’office aux vues de l’écran du MJ personnalisées avant son arrivée ?',
  },
  {
    id: 'questions.votes-compte-supprime',
    titre: { fr: 'Votes d’un compte supprimé' },
    acteur: 'ancien',
    etapes: [
      'Trancher la question',
      'Écrire le comportement retenu et son test',
    ],
    attendu: 'Décision de Julien, puis cas vérifié comme les autres',
    elements: [
      'route:POST /campaigns/:cid/polls/:id/vote',
      'route:POST /campaigns/:cid/entries/:id/vote',
      'route:POST /me/delete',
    ],
    verifie_par: [],
    etat: 'en-attente',
    question: 'Les votes (sondages, entrées) d’un compte supprimé restent-ils comptés, et sous quel nom ?',
  },
  {
    id: 'questions.jeton-affichage-limite',
    titre: { fr: 'Échecs de jeton d’affichage hors limite de connexion' },
    acteur: 'ecran-table',
    etapes: [
      'Trancher la question',
      'Écrire le comportement retenu et son test',
    ],
    attendu: 'Décision de Julien, puis cas vérifié comme les autres',
    elements: [
      'route:GET /display/:token',
    ],
    verifie_par: [],
    etat: 'en-attente',
    question: 'Les essais de jetons d’affichage invalides doivent-ils compter dans la limite des connexions ratées (LOGIN_RATE_LIMIT) ?',
  },
  {
    id: 'questions.writerow-transaction',
    titre: { fr: 'Révision et mise à jour de writeRow hors d’une même transaction' },
    acteur: 'joueur',
    etapes: [
      'Trancher la question',
      'Écrire le comportement retenu et son test',
    ],
    attendu: 'Décision de Julien, puis cas vérifié comme les autres',
    elements: [
      'route:PATCH /campaigns/:cid/entries/:id',
      'route:GET /campaigns/:cid/entries/:id/revisions',
    ],
    verifie_par: [],
    etat: 'en-attente',
    question: 'L’écriture de la révision et la mise à jour de l’entrée (writeRow) doivent-elles passer dans une seule transaction ?',
  },
];

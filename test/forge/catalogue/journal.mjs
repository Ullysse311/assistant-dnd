// La Forge (QA1) : catalogue des cas d'usage, domaine « Journal de la fiche, frise et objets inconnus » (3.1, lot 5 :
// BK4 journal d'événements de la fiche et du combat, JO5 frise de la fiche, JO11 objets non identifiés).
// Format : voir personnages.mjs et docs/FORGE.md.
export const domaine = { id: 'journal', titre: { fr: 'Journal de la fiche, frise et objets inconnus' } };

export const cas = [
  {
    id: 'journal.frise',
    titre: { fr: 'Frise de sa fiche : voir sa fiche à une date, comparer deux moments' },
    acteur: 'joueur',
    etapes: [
      'Ouvrir la frise de son personnage (niveaux, objets, PV max, sorts appris)',
      'Voir la fiche telle qu’elle était à un moment (lecture seule)',
      'Comparer deux moments : ce qui change, en mots simples',
    ],
    attendu: 'Le joueur voit toute sa frise ; le MJ celle des fiches qu’il voit déjà (partage « état » : les niveaux seuls) ; l’autre joueur et l’invité : 403',
    elements: [
      'route:GET /campaigns/:cid/characters/:id/timeline',
      'route:GET /campaigns/:cid/characters/:id/timeline/state',
      'route:GET /campaigns/:cid/characters/:id/timeline/compare',
      'aide:frise',
    ],
    verifie_par: [
      'QA3',
      'QA4',
      'unit:test/server/journal-fiche.test.js',
      'unit:test/web/frise.test.js',
      'e2e:test_journal_fiche.py',
    ],
  },
  {
    id: 'journal.revenir',
    titre: { fr: 'Revenir à un moment de la frise, rétablir une annulation' },
    acteur: 'joueur',
    etapes: [
      'Choisir un moment de la frise, lire ce qui changera, confirmer',
      'Annuler le retour (un seul geste annulable)',
      'Rétablir la dernière annulation, exactement (mêmes dés, même résultat)',
    ],
    attendu: 'Un seul geste annulable ; les marques du MJ (bonus, XP, objets inconnus) d’aujourd’hui sont gardées ; un moment compacté (plus de 90 jours) : 400 journal_compacted',
    elements: [
      'route:POST /campaigns/:cid/characters/:id/revert',
      'route:POST /campaigns/:cid/characters/:id/redo',
    ],
    verifie_par: [
      'QA3',
      'QA4',
      'unit:test/server/journal-fiche.test.js',
      'unit:test/shared/journal.test.js',
      'e2e:test_journal_fiche.py',
    ],
  },
  {
    id: 'journal.bilan-combat',
    titre: { fr: 'Bilan exact d’un combat et son journal' },
    acteur: 'mj',
    etapes: [
      'Mener un combat (dégâts, soins, tours)',
      'Lire le bilan : dégâts infligés et reçus, soins, par combattant',
      'Lire le journal complet du combat (qui, quand, quoi)',
    ],
    attendu: 'Bilan lu dans le journal, juste au point près ; un joueur ne voit ni les lignes secrètes ni les PV d’un personnage qui ne lui sont pas montrés',
    elements: [
      'route:GET /campaigns/:cid/combats/:id/report',
      'route:GET /campaigns/:cid/combats/:id/journal',
      'aide:bilan-combat',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/journal-fiche.test.js',
      'unit:test/shared/journal.test.js',
      'e2e:test_journal_fiche.py',
    ],
  },
  {
    id: 'journal.objets-inconnus',
    titre: { fr: 'Donner un objet non identifié, l’identifier' },
    acteur: 'mj',
    etapes: [
      'Le MJ donne un objet dont le nom et les effets restent cachés (effets inactifs ou actifs mais cachés)',
      'Le joueur voit « Objet inconnu » (type, poids, apparence), rien de caché, dans l’appli comme avec Claude',
      'Le joueur l’identifie par un moyen ouvert (repos court, sort Identify) ou le MJ le révèle',
      'Le vrai objet apparaît avec ses effets ; le MJ peut aussi reprendre un objet donné par erreur',
    ],
    attendu: 'Le secret ne quitte jamais le serveur avant l’identification (fiche, révisions, journal, recherche, exports, connecteur) ; liste et réglages au MJ seul',
    elements: [
      'route:GET /campaigns/:cid/unknown-items',
      'route:POST /campaigns/:cid/characters/:id/unknown-items',
      'route:PATCH /campaigns/:cid/unknown-items/:uid',
      'route:POST /campaigns/:cid/unknown-items/:uid/identify',
      'route:DELETE /campaigns/:cid/unknown-items/:uid',
      'aide:objets-inconnus',
    ],
    verifie_par: [
      'QA4',
      'QA8',
      'unit:test/server/objets-inconnus.test.js',
      'e2e:test_journal_fiche.py',
    ],
  },
];

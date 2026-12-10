// La Forge (QA1) : catalogue des cas d'usage, domaine « Règles, compendium et contenu maison ».
// Un cas = { id, titre: { fr }, acteur, etapes, attendu, elements, verifie_par, etat?, question? } : voir docs/FORGE.md.
// Chaque élément du code (test/forge/lib/inventaire.mjs) appartient à au moins un cas ; verifie_par ne cite que des couches
// de la Forge (QA…) ou des fichiers de test qui existent, et la couche QA1 ne compte un élément « couvert » que si l’un
// d’eux le touche réellement (traces : test/forge/lib/traces.mjs, ou `couvre` d’une couche).
export const domaine = { id: 'regles', titre: { fr: 'Règles, compendium et contenu maison' } };

export const cas = [
  {
    id: 'regles.compendium',
    titre: { fr: 'Consulter les règles de la version de la campagne' },
    acteur: 'joueur',
    etapes: [
      'Chercher un sort, un monstre, un objet',
      'Ouvrir une fiche (appli ou connecteur)',
      'Filtrer, faire une liste de fiches',
    ],
    attendu: 'Version de règles de la campagne et son attribution ; statistiques maison masquées selon le réglage',
    elements: [
      'route:GET /srd/search',
      'route:GET /srd/:kind/:id',
      'outil:srd_lookup',
      'outil:srd_get',
      'ecran:regles',
      'type:list',
    ],
    verifie_par: [
      'QA4',
      'QA6',
      'unit:test/server/rulesets.test.js',
      'e2e:test_imprimer.py',
    ],
  },
  {
    id: 'regles.maison',
    titre: { fr: 'Contenu maison : créer, importer, exporter' },
    acteur: 'mj',
    etapes: [
      'Créer un monstre, un objet ou un sort maison (appli ou connecteur)',
      'Le publier',
      'Exporter, importer',
    ],
    attendu: 'Brouillon invisible des joueurs ; import validé',
    elements: [
      'route:GET /campaigns/:cid/homebrew',
      'route:GET /campaigns/:cid/homebrew/index',
      'route:GET /campaigns/:cid/homebrew/export',
      'route:POST /campaigns/:cid/homebrew/import',
      'route:GET /campaigns/:cid/homebrew/:id',
      'route:POST /campaigns/:cid/homebrew',
      'route:PATCH /campaigns/:cid/homebrew/:id',
      'route:DELETE /campaigns/:cid/homebrew/:id',
      'outil:create_monster',
    ],
    verifie_par: [
      'QA4',
      'QA6',
      'unit:test/server/homebrew.test.js',
      'unit:test/server/mcp-v3.test.js',
    ],
  },
  {
    id: 'regles.visuels',
    titre: { fr: 'Visuels des fiches : icônes, visuels du MJ, propositions des joueurs' },
    acteur: 'mj',
    etapes: [
      'Voir l’icône d’une fiche (créditée) et la page des crédits',
      'Ajouter, cacher aux joueurs, remplacer ou retirer le visuel d’une fiche',
      'Un joueur propose un visuel ; le MJ l’accepte ou le refuse avec un motif',
    ],
    attendu: 'Chaque fiche a une icône ; un visuel suit la visibilité de sa fiche ; seul le MJ écrit, le joueur propose',
    elements: [
      'route:GET /campaigns/:cid/visuels/icones',
      'route:GET /campaigns/:cid/visuels',
      'route:POST /campaigns/:cid/visuels',
      'route:PATCH /campaigns/:cid/visuels/:vid',
      'route:DELETE /campaigns/:cid/visuels/:vid',
      'route:POST /campaigns/:cid/visuels/:vid/decision',
      'route:GET /campaigns/:cid/visuels/propositions',
      'route:PUT /campaigns/:cid/visuels/reglage',
      'route:GET /campaigns/:cid/visuels/:vid/image',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/visuels.test.js',
      'e2e:test_visuels.py',
    ],
  },
  {
    id: 'regles.fiches-masquees',
    titre: { fr: 'Masquer des fiches de règles aux joueurs' },
    acteur: 'mj',
    etapes: [
      'Chercher dans la référence de la campagne',
      'Masquer une fiche',
      'Un joueur ne la trouve plus',
    ],
    attendu: 'Aucune requête ne rend une fiche masquée à un joueur',
    elements: [
      'route:GET /campaigns/:cid/reference/search',
      'route:PUT /campaigns/:cid/reference/:kind/:id/hidden',
      'route:GET /campaigns/:cid/reference/:kind/:id',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/fiches-masquees.test.js',
    ],
  },
];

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
  // 4.2 (contenu-bilingue) : une fiche maison porte sa traduction (vf ou ven), lue comme le SRD français
  {
    id: 'regles.maison-traduite',
    titre: { fr: 'Contenu maison traduit : nom, texte et aptitudes dans l’autre langue (vf ou ven)' },
    acteur: 'mj',
    etapes: [
      'Ouvrir une fiche maison, remplir « Traduction » (langue, nom, texte, aptitudes une par bloc)',
      'Lecteur dans l’autre langue : aperçu, fiche de personnage, montée de niveau et création dans sa langue',
      'Exporter puis importer : la traduction suit',
    ],
    attendu: 'Une seule traduction par fiche ; listes alignées sur l’original ; le nom de l’original (et donc sa référence) ne change jamais',
    elements: [
      'route:GET /campaigns/:cid/homebrew/:id',
      'route:PATCH /campaigns/:cid/homebrew/:id',
      'route:POST /campaigns/:cid/homebrew/import',
    ],
    verifie_par: [
      'unit:test/server/maison-traduction.test.js',
      'unit:test/web/maison-traduction.test.js',
      'e2e:test_contenu_bilingue.py',
    ],
  },
  {
    // 4.0 (chantier atelier-import)
    id: 'regles.atelier-import',
    titre: { fr: 'Atelier d’import : coller des fiches de ses livres, sous-classe maison sur les fiches, babioles' },
    acteur: 'mj',
    etapes: [
      'Ouvrir l’atelier d’import (Réglages → Campagne → Contenu maison), lire l’avertissement d’usage privé',
      'Coller une sous-classe et un don inventés, vérifier l’aperçu, créer le sort introuvable, écarter une fiche, enregistrer',
      'Joueur : monter son druide au niveau 3, choisir la sous-classe maison, voir ses aptitudes, sa ressource et ses sorts',
      'Tirer une babiole dans les tables du MJ et à la création ; ajouter ses propres babioles',
    ],
    attendu: 'Import en lot tout ou rien ; aptitudes au bon niveau, ressources rechargées aux repos, sorts toujours préparés non comptés ; '
      + 'instantané du client ignoré ; contenu jamais hors de la campagne',
    elements: [
      'aide:maison-import',
    ],
    verifie_par: [
      'unit:test/web/import.test.js',
      'unit:test/server/maison-fiche.test.js',
      'unit:test/shared/babioles.test.js',
      'e2e:test_atelier_import.py',
    ],
  },
  {
    // 4.1 (contenu manquant à la création)
    id: 'regles.contenu-manquant',
    titre: { fr: 'Il me manque une option : le joueur ajoute à la création l’espèce, l’historique, le don, le sort ou la sous-classe de son livre' },
    acteur: 'joueur',
    etapes: [
      'Création guidée au téléphone : à l’étape Espèce, « Il me manque une option », lire l’avertissement d’usage privé',
      'Chemin « Mon Claude prépare le fichier » : copier le texte pour Claude, coller sa réponse, lire l’aperçu (fiche prête, fiche refusée), ajouter',
      'Chemin « Je le saisis moi-même » pour l’historique : formulaire guidé, sans case « Publiée »',
      'Finir la création ; MJ : notification, « ajouté par », réglage pour couper la possibilité',
    ],
    attendu: 'Option ajoutée et choisie aussitôt ; fiche publiée d’office, genres permis seulement, le joueur ne touche qu’aux siennes ; '
      + 'MJ (ou organisateurs) prévenu ; réglage settings.maisonJoueurs respecté par le serveur',
    elements: [
      'aide:creation',
      'aide:maison',
    ],
    verifie_par: [
      'unit:test/web/manque.test.js',
      'unit:test/server/maison-joueurs.test.js',
      'e2e:test_manque.py',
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

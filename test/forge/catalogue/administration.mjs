// La Forge (QA1) : catalogue des cas d'usage, domaine « Administration du serveur ».
// Un cas = { id, titre: { fr }, acteur, etapes, attendu, elements, verifie_par, etat?, question? } : voir docs/FORGE.md.
// Chaque élément du code (test/forge/lib/inventaire.mjs) appartient à au moins un cas ; verifie_par ne cite que des couches
// de la Forge (QA…) ou des fichiers de test qui existent, et la couche QA1 ne compte un élément « couvert » que si l’un
// d’eux le touche réellement (traces : test/forge/lib/traces.mjs, ou `couvre` d’une couche).
export const domaine = { id: 'administration', titre: { fr: 'Administration du serveur' } };

export const cas = [
  {
    id: 'administration.comptes',
    titre: { fr: 'Gérer les comptes : voir, bloquer, débloquer, déconnecter, nommer administrateur' },
    acteur: 'admin',
    etapes: [
      'Lister les comptes',
      'Ouvrir un compte',
      'Bloquer puis débloquer, fermer ses sessions, donner ou retirer le rôle d’administrateur',
      'Créer puis révoquer un lien de réinitialisation',
    ],
    attendu: 'Réservé à l’administrateur (403 sinon) ; le dernier administrateur ne se retire pas ; tout est journalisé',
    elements: [
      'route:GET /admin/users',
      'route:GET /admin/users/:uid',
      'route:POST /admin/users/:uid/disable',
      'route:POST /admin/users/:uid/enable',
      'route:POST /admin/users/:uid/signout',
      'route:POST /admin/users/:uid/admin',
      'route:POST /admin/users/:uid/reset-link',
      'route:POST /admin/users/:uid/reset-link/revoke',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/admin.test.js',
    ],
  },
  {
    id: 'administration.suppression-compte',
    titre: { fr: 'Supprimer un compte pour un membre' },
    acteur: 'admin',
    etapes: [
      'Voir ce que la suppression emporte',
      'Confirmer avec son propre mot de passe ou sa clé d’accès',
    ],
    attendu: 'Compte vidé, « Ancien membre » dans le contenu commun, suivants rendus au MJ',
    elements: [
      'route:GET /admin/users/:uid/deletion',
      'route:POST /admin/users/:uid/delete/passkey-options',
      'route:POST /admin/users/:uid/delete',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/compte.test.js',
    ],
  },
  {
    id: 'administration.tableau-journal',
    titre: { fr: 'Tableau de bord et journal d’administration' },
    acteur: 'admin',
    etapes: [
      'Ouvrir le tableau de bord du serveur',
      'Lire le journal d’administration',
    ],
    attendu: 'Chiffres du serveur sans contenu privé ; journal complet des gestes d’administration',
    elements: [
      'route:GET /admin/dashboard',
      'route:GET /admin/audit',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/admin.test.js',
      'unit:test/server/dashboard.test.js',
    ],
  },
  {
    id: 'administration.membres-campagnes',
    titre: { fr: 'Changer le rôle d’un membre ou le retirer d’une campagne (administrateur)' },
    acteur: 'admin',
    etapes: [
      'Choisir une campagne et un membre',
      'Changer son rôle ou le retirer',
    ],
    attendu: 'La campagne garde au moins un MJ',
    elements: [
      'route:POST /admin/campaigns/:cid/members/:uid/role',
      'route:POST /admin/campaigns/:cid/members/:uid/remove',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/admin.test.js',
    ],
  },
  {
    id: 'administration.invitations',
    titre: { fr: 'Inviter sur le serveur et révoquer une invitation' },
    acteur: 'admin',
    etapes: [
      'Créer une invitation (administrateur ou campagne)',
      'Lister les invitations',
      'Révoquer',
    ],
    attendu: 'Jeton haché ; invitation révoquée inutilisable',
    elements: [
      'route:GET /admin/invites',
      'route:POST /admin/invites',
      'route:POST /admin/invites/:ref/revoke',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/admin.test.js',
    ],
  },
  {
    id: 'administration.campagnes',
    titre: { fr: 'Campagnes du serveur : créer, quotas, archiver, transférer, exporter' },
    acteur: 'admin',
    etapes: [
      'Lister et créer une campagne',
      'Fixer son quota (place, IA)',
      'Archiver, désarchiver, transférer, exporter',
    ],
    attendu: 'Quotas appliqués par le serveur ; campagne archivée en lecture seule',
    elements: [
      'route:GET /admin/campaigns',
      'route:POST /admin/campaigns',
      'route:POST /admin/campaigns/:cid/quota',
      'route:POST /admin/campaigns/:cid/archive',
      'route:POST /admin/campaigns/:cid/unarchive',
      'route:POST /admin/campaigns/:cid/transfer',
      'route:POST /admin/campaigns/:cid/export',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/admin.test.js',
      'unit:test/server/campagnes.test.js',
    ],
  },
  {
    id: 'administration.droits-creation',
    titre: { fr: 'Donner à un MJ le droit de créer ses campagnes' },
    acteur: 'admin',
    etapes: [
      'Donner le droit avec ses limites',
      'Le MJ lit ses droits',
      'Retirer le droit',
    ],
    attendu: 'Le MJ crée au plus le nombre permis, avec les quotas donnés',
    elements: [
      'route:GET /me/campaign-rights',
      'route:GET /admin/campaign-rights',
      'route:POST /admin/campaign-rights/:uid',
      'route:POST /admin/campaign-rights/:uid/remove',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/campagnes.test.js',
    ],
  },
  {
    id: 'administration.import-campagne',
    titre: { fr: 'Importer une campagne d’un autre Grimoire (envoi par morceaux)' },
    acteur: 'admin',
    etapes: [
      'Commencer un import',
      'Envoyer l’archive par morceaux',
      'Prévisualiser puis appliquer, ou annuler',
    ],
    attendu: 'Archive vérifiée avant toute écriture ; taille limitée ; annulation sans trace',
    elements: [
      'route:POST /admin/campaign-imports',
      'route:PUT /admin/campaign-imports/:token',
      'route:POST /admin/campaign-imports/:token/preview',
      'route:POST /admin/campaign-imports/:token/apply',
      'route:POST /admin/campaign-imports/:token/cancel',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/campagnes.test.js',
    ],
  },
  {
    id: 'administration.sauvegardes',
    titre: { fr: 'Sauvegardes faites depuis l’appli' },
    acteur: 'admin',
    etapes: [
      'Lancer une sauvegarde',
      'Lister les sauvegardes',
      'Télécharger une sauvegarde',
    ],
    attendu: 'Nombre gardé selon KEEP_APP_BACKUPS ; réservé à l’administrateur',
    elements: [
      'route:GET /admin/backups',
      'route:POST /admin/backups',
      'route:POST /admin/backups/:name/download',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/q2-admin.test.js',
    ],
  },
  {
    id: 'administration.mise-a-jour',
    titre: { fr: 'Mise à jour vue depuis l’appli : archive déposée, notes, commande à copier, suivi, retour' },
    acteur: 'admin',
    etapes: [
      'Déposer une archive de version sur le serveur (node scripts/serveur.mjs deposer)',
      'Lire sa version et ses notes dans Réglages → Administration → Mise à jour',
      'Copier la commande exacte et la lancer sur le serveur',
      'Suivre les étapes de la mise à jour, puis la fenêtre de retour (commande de retour) ou l’échec (commande de restauration)',
    ],
    attendu: 'L’appli ne lance rien sur l’hôte ; réservé à l’administrateur ; notes affichées en texte échappé ; la page se relit seule pendant une mise à jour',
    elements: [
      'route:GET /admin/maj',
      'aide:mise-a-jour-appli',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/maj-page.test.js',
      'unit:test/server/continu-hote.test.js',
      'e2e:test_sauvegarde_hote.py',
    ],
  },
  {
    id: 'administration.annonces',
    titre: { fr: 'Message à tous (serveur ou campagne)' },
    acteur: 'admin',
    etapes: [
      'Publier un message du serveur ou de la campagne (MJ)',
      'Le lire en tant que membre',
      'Le retirer',
    ],
    attendu: 'Un seul message actif par portée ; fermé par chacun',
    elements: [
      'route:GET /announcements',
      'route:POST /admin/announcements',
      'route:POST /admin/announcements/:id/remove',
      'route:POST /campaigns/:cid/announcements',
      'route:DELETE /campaigns/:cid/announcements/:id',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/annonces.test.js',
    ],
  },
  {
    id: 'administration.surveillance',
    titre: { fr: 'Bilan de santé, alertes et journal des erreurs' },
    acteur: 'admin',
    etapes: [
      'Lire le bilan de santé',
      'Recevoir une erreur du client',
      'Lire et marquer les erreurs vues',
      'Lancer la vérification des alertes et l’essai',
    ],
    attendu: 'Erreurs regroupées par empreinte, sans donnée privée ; alertes aux seuls administrateurs',
    elements: [
      'route:GET /health',
      'route:GET /admin/health',
      'route:POST /client-errors',
      'route:GET /admin/errors',
      'route:POST /admin/errors/seen',
      'route:GET /admin/alerts',
      'route:POST /admin/alerts/run',
      'route:POST /admin/alerts/test',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/api.test.js',
      'unit:test/server/surveillance.test.js',
    ],
  },
  {
    id: 'administration.cout-ia',
    titre: { fr: 'Coût et plafonds de l’IA dans l’appli' },
    acteur: 'admin',
    etapes: [
      'Lire sa consommation (membre), celle de la campagne (MJ) et du serveur (administrateur)',
      'Fixer le plafond mensuel du MJ',
      'Régler ou remettre le prix d’un modèle',
    ],
    attendu: 'Jamais la question ni la réponse ; plafond appliqué par le serveur',
    elements: [
      'route:GET /me/ai-usage',
      'route:GET /campaigns/:cid/ai-usage',
      'route:PUT /campaigns/:cid/ai-cap',
      'route:GET /admin/ai-usage',
      'route:GET /admin/campaigns/:cid/ai-usage',
      'route:GET /admin/ai-prices',
      'route:PUT /admin/ai-prices/:model',
      'route:POST /admin/ai-prices/:model/reset',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/aiusage.test.js',
    ],
  },
  {
    id: 'administration.jetons-api',
    titre: { fr: 'Voir les jetons d’API du serveur, en révoquer un, les couper tous (3.1, BK6)' },
    acteur: 'admin',
    etapes: [
      'Ouvrir Réglages → Administration → Jetons d’API',
      'Voir chaque jeton actif (compte, portées, dernière utilisation), jamais le jeton lui-même',
      'Révoquer un jeton (confirmation)',
      'Couper tous les jetons du serveur, puis les rétablir',
    ],
    attendu: 'Réservé à l’administrateur (403 sinon) ; révocation et coupure journalisées (api_token_revoked, api_tokens_policy) ; coupés : tout jeton refusé (403 api_tokens_off) et création refusée, sans les révoquer',
    elements: [
      'route:GET /admin/api-tokens',
      'route:POST /admin/api-tokens/:id/revoke',
      'route:PUT /admin/api-tokens/policy',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/api-v1.test.js',
      'e2e:test_api_v1.py',
    ],
  },
  // 3.2 (lot 8, chantier supervision-usage)
  {
    id: 'administration.serveur-direct',
    titre: { fr: 'Voir le serveur en direct et ses courbes sur 30 jours ; mesures pour Prometheus (3.2, SV3 + AD1)' },
    acteur: 'admin',
    etapes: [
      'Ouvrir Réglages → Administration → Serveur en direct (connectés, soirées, temps de réponse, erreurs, disque, base, mémoire)',
      'Lire les six courbes sur 30 jours (SVG maison), ouvrir « Voir en tableau », au téléphone et en mode sombre',
      'Lire /api/metrics en local, avec une session d’administrateur ou le jeton d’API d’un administrateur',
    ],
    attendu: 'Réservé à l’administrateur (403 sinon, /metrics refusé derrière un mandataire sans session ni jeton d’administrateur) ; routes nommées par leur motif, jamais d’identifiant ni de contenu',
    elements: [
      'route:GET /metrics',
      'route:GET /admin/metrics',
      'route:GET /admin/metrics/history',
      'aide:surveillance',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/supervision.test.js',
      'unit:test/web/supervision.test.js',
      'e2e:test_supervision_usage.py',
    ],
  },
  {
    id: 'administration.mesures-usage',
    titre: { fr: 'Mesures d’usage anonymes : écrans, chargements réels, erreurs par version ; coupure et refus (3.2, AD9)' },
    acteur: 'admin',
    etapes: [
      'Le navigateur d’un membre envoie ses lots (écran et temps de chargement seulement)',
      'L’administrateur lit Réglages → Administration → Mesures d’usage, puis les coupe (confirmation)',
      'Un membre coche « Ne pas compter mes visites » dans Réglages → Confidentialité et partage',
    ],
    attendu: 'Agrégées par jour sur le serveur : ni compte, ni campagne, ni contenu ; rien gardé quand l’administrateur les coupe ou quand le membre refuse ; changement journalisé (usage_policy)',
    elements: [
      'route:POST /usage',
      'route:GET /admin/usage',
      'route:PUT /admin/usage/policy',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/supervision.test.js',
      'unit:test/web/supervision.test.js',
      'e2e:test_supervision_usage.py',
    ],
  },
  {
    id: 'administration.journal-filtre',
    titre: { fr: 'Chercher dans le journal d’administration, l’exporter en CSV, régler sa conservation (3.2, AD5)' },
    acteur: 'admin',
    etapes: [
      'Filtrer par qui, quoi (groupe d’actions), du, au, texte',
      'Exporter en CSV les mêmes lignes',
      'Régler la conservation (confirmation) : les lignes plus anciennes sont oubliées',
    ],
    attendu: 'CSV échappé (guillemets, formules neutralisées) ; jamais de contenu privé ; purge comptée au journal (audit_purged), conservation journalisée (audit_retention)',
    elements: [
      'route:GET /admin/audit/search',
      'route:GET /admin/audit/csv',
      'route:PUT /admin/audit/retention',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/supervision.test.js',
      'e2e:test_supervision_usage.py',
    ],
  },
  {
    id: 'administration.sante-comptes',
    titre: { fr: 'Santé des comptes et gestes groupés confirmés (3.2, AD6)' },
    acteur: 'admin',
    etapes: [
      'Filtrer les comptes inactifs, sans double authentification, à l’adresse non vérifiée ou aux vieilles connexions',
      'Cocher des comptes, « Déconnecter » (confirmation)',
      'Avec les courriels réglés : « Envoyer un rappel » aux adresses vérifiées',
    ],
    attendu: 'Comptes déconnectés de partout (site et Claude) ; rappel refusé sans courriels (409 mail_off) ; compte de la sonde jamais listé ; chaque geste journalisé',
    elements: [
      'route:GET /admin/accounts/health',
      'route:POST /admin/accounts/bulk',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/supervision.test.js',
      'e2e:test_supervision_usage.py',
    ],
  },
  {
    id: 'administration.limites',
    titre: { fr: 'Limites par compte, réponse bornée, lecture massive signalée, place maximale par membre (3.2, SV10)' },
    acteur: 'admin',
    etapes: [
      'Lire les seuils par minute, la taille maximale d’une réponse et le seuil de lecture massive',
      'Fixer la place maximale par membre (confirmation)',
    ],
    attendu: '429 rate_limited avec Retry-After au-delà du seuil (le rejeu Idempotency-Key ne contourne rien) ; 413 response_too_large ; lecture massive : alerte à l’administrateur, rien de bloqué ; envoi au-delà de la place : 413 quota_user_storage ; QA10 reste vert',
    elements: [
      'route:GET /admin/limits',
      'route:PUT /admin/limits',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/supervision.test.js',
    ],
  },
  {
    id: 'administration.sonde',
    titre: { fr: 'Sonde de production : éteinte par défaut, allumée, passage, résultat (3.2, QA11)' },
    acteur: 'admin',
    etapes: [
      'Allumer la sonde (confirmation) : compte et campagne cachée créés',
      '« Passer maintenant » : connexion, fiche, temps réel, dés, connecteur, déconnexion',
      'Lire le résultat dans le panneau, dans le bilan de santé et dans /api/health en local ; éteindre la sonde',
    ],
    attendu: 'Éteinte par défaut (aucun compte, aucun passage) ; la sonde n’ouvre que sa campagne et ne change rien chez les joueurs ; éteinte : compte bloqué ; probe_enabled / probe_disabled au journal ; 409 probe_off pour un passage demandé sonde éteinte',
    elements: [
      'route:GET /admin/probe',
      'route:POST /admin/probe/enable',
      'route:POST /admin/probe/disable',
      'route:POST /admin/probe/run',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/supervision.test.js',
      'e2e:test_supervision_usage.py',
    ],
  },
];

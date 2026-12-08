// La Forge (QA1) : catalogue des cas d'usage, domaine « Comptes, connexion et sécurité ».
// Un cas = { id, titre: { fr }, acteur, etapes, attendu, elements, verifie_par, etat?, question? } : voir docs/FORGE.md.
// Chaque élément du code (test/forge/lib/inventaire.mjs) appartient à au moins un cas ; verifie_par ne cite que des couches
// de la Forge (QA…) ou des fichiers de test qui existent, et la couche QA1 ne compte un élément « couvert » que si l’un
// d’eux le touche réellement (traces : test/forge/lib/traces.mjs, ou `couvre` d’une couche).
export const domaine = { id: 'comptes', titre: { fr: 'Comptes, connexion et sécurité' } };

export const cas = [
  {
    id: 'comptes.connexion',
    titre: { fr: 'Se connecter, se déconnecter, voir et régler son compte' },
    acteur: 'joueur',
    etapes: [
      'Ouvrir la page de connexion',
      'Se connecter avec son identifiant et son mot de passe',
      'Lire son compte (GET /me), changer sa langue',
      'Se déconnecter',
    ],
    attendu: 'Session ouverte puis fermée ; identifiants faux refusés sans dire lequel ; échecs limités par adresse et par compte',
    elements: [
      'route:POST /auth/login',
      'route:POST /auth/logout',
      'route:GET /auth/methods',
      'route:GET /me',
      'route:PATCH /me',
      'ecran:login',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/api.test.js',
      'unit:test/server/double-auth.test.js',
      'e2e:test_apercus.py',
    ],
  },
  {
    id: 'comptes.invitation',
    titre: { fr: 'Rejoindre une campagne par un lien d’invitation' },
    acteur: 'anonyme',
    etapes: [
      'Ouvrir le lien reçu',
      'Créer son compte ou se connecter',
      'Accepter l’invitation',
    ],
    attendu: 'Membre de la campagne avec le rôle prévu ; lien à usage unique, expiré ou révoqué refusé',
    elements: [
      'route:GET /invites/:token',
      'route:POST /invites/:token/accept',
      'ecran:invite',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/admin.test.js',
      'e2e:test_admin.py',
    ],
  },
  {
    id: 'comptes.mot-de-passe-oublie',
    titre: { fr: 'Réinitialiser son mot de passe (lien de l’administrateur ou courriel)' },
    acteur: 'anonyme',
    etapes: [
      'Demander un lien (mot de passe oublié) ou recevoir celui de l’administrateur',
      'Ouvrir le lien',
      'Choisir un nouveau mot de passe',
    ],
    attendu: 'Lien à usage unique et limité dans le temps ; autres sessions fermées ; aucune indication sur l’existence d’un compte',
    elements: [
      'route:POST /auth/forgot',
      'route:GET /reset/:token',
      'route:POST /reset/:token',
      'ecran:reset',
      'ecran:oubli',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/courriels.test.js',
      'e2e:test_courriels.py',
    ],
  },
  {
    id: 'comptes.mot-de-passe-sessions',
    titre: { fr: 'Changer son mot de passe et fermer ses autres sessions' },
    acteur: 'joueur',
    etapes: [
      'Changer son mot de passe (ancien demandé)',
      'Lister ses sessions ouvertes',
      'Fermer une autre session',
    ],
    attendu: 'Ancien mot de passe exigé ; la session fermée ne sert plus',
    elements: [
      'route:POST /me/password',
      'route:GET /me/sessions',
      'route:DELETE /me/sessions/:ref',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/double-auth.test.js',
    ],
  },
  {
    id: 'comptes.double-auth',
    titre: { fr: 'Activer la double authentification (application, codes de secours, clés d’accès)' },
    acteur: 'joueur',
    etapes: [
      'Commencer puis confirmer l’application d’authentification',
      'Générer des codes de secours',
      'Ajouter, renommer, retirer une clé d’accès',
      'Se connecter avec le second facteur ou une clé d’accès',
    ],
    attendu: 'Second facteur exigé à la connexion ; code rejoué refusé ; compte obligé sans second facteur : 403 mfa_required hors des routes permises',
    elements: [
      'route:GET /me/2fa',
      'route:POST /me/2fa/totp/start',
      'route:POST /me/2fa/totp/confirm',
      'route:POST /me/2fa/totp/disable',
      'route:POST /me/2fa/backup-codes',
      'route:POST /me/2fa/passkeys/options',
      'route:POST /me/2fa/passkeys',
      'route:PATCH /me/2fa/passkeys/:id',
      'route:POST /me/2fa/passkeys/:id/remove',
      'route:POST /auth/login/2fa',
      'route:POST /auth/passkey/options',
      'route:POST /auth/passkey/login',
      'ecran:double-auth',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/double-auth.test.js',
      'e2e:test_double_auth.py',
    ],
  },
  {
    id: 'comptes.double-auth-politique',
    titre: { fr: 'Rendre la double authentification obligatoire et la réinitialiser pour un compte' },
    acteur: 'admin',
    etapes: [
      'Lire l’état de la double authentification des comptes',
      'Exiger la double authentification des administrateurs ou des MJ',
      'Réinitialiser le second facteur d’un compte',
    ],
    attendu: 'Réservé à l’administrateur ; chaque geste est journalisé',
    elements: [
      'route:GET /admin/mfa',
      'route:PUT /admin/mfa/policy',
      'route:POST /admin/users/:uid/2fa/reset',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/double-auth.test.js',
    ],
  },
  {
    id: 'comptes.courriels',
    titre: { fr: 'Recevoir des courriels : adresse vérifiée, préférences, désinscription' },
    acteur: 'joueur',
    etapes: [
      'Saisir son adresse et ouvrir le lien de vérification',
      'Choisir le courriel du lundi et les rappels',
      'Se désinscrire depuis le lien d’un courriel',
    ],
    attendu: 'Aucun envoi sans adresse vérifiée ni sans serveur de courriel ; environnement d’essai : rien ne sort',
    elements: [
      'route:GET /mail/status',
      'route:GET /me/mail',
      'route:POST /me/mail/address',
      'route:POST /me/mail/resend',
      'route:DELETE /me/mail/address',
      'route:PATCH /me/mail/prefs',
      'route:POST /mail/verify',
      'route:GET /mail/unsubscribe/:token',
      'route:POST /mail/unsubscribe',
      'route:POST /admin/mail/test',
      'ecran:courriel',
      'ecran:desinscription',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/courriels.test.js',
      'e2e:test_courriels.py',
    ],
  },
  {
    id: 'comptes.mes-donnees',
    titre: { fr: 'Télécharger ses données et supprimer son compte' },
    acteur: 'joueur',
    etapes: [
      'Exporter « mes données »',
      'Confirmer la suppression (mot de passe ou clé d’accès)',
    ],
    attendu: 'Export de son seul contenu (privé compris, rien des autres) ; compte vidé, contenu commun signé « Ancien membre »',
    elements: [
      'route:GET /me/data',
      'route:POST /me/delete/passkey-options',
      'route:POST /me/delete',
    ],
    verifie_par: [
      'QA4',
      'QA5',
      'unit:test/server/compte.test.js',
    ],
  },
  {
    id: 'comptes.cles-api',
    titre: { fr: 'Enregistrer sa propre clé d’IA' },
    acteur: 'joueur',
    etapes: [
      'Enregistrer une clé',
      'Lire l’état (jamais la clé)',
      'Retirer la clé',
    ],
    attendu: 'Clé chiffrée, jamais renvoyée en clair',
    elements: [
      'route:GET /me/secrets',
      'route:PUT /me/secrets/:kind',
      'route:DELETE /me/secrets/:kind',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/aiusage.test.js',
      'unit:test/server/features.test.js',
    ],
  },
  {
    id: 'comptes.notifications',
    titre: { fr: 'Notifications de l’appli et notifications push' },
    acteur: 'joueur',
    etapes: [
      'Lire ses notifications',
      'Les marquer lues (3.0 : glisser une notification au téléphone), annuler « marquer lue »',
      'S’abonner puis se désabonner des notifications push',
    ],
    attendu: 'Seulement ses notifications, filtrées par modules éteints ; push coupé en environnement d’essai',
    elements: [
      'route:GET /notifications',
      'route:POST /notifications/read',
      'route:POST /notifications/unread',
      'route:POST /push/subscribe',
      'route:POST /push/unsubscribe',
    ],
    verifie_par: [
      'QA4',
      'unit:test/server/api.test.js',
      'unit:test/server/gestes-panneaux.test.js',
      'e2e:test_gestes_panneaux.py',
    ],
  },
];

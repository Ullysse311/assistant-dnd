# Journal des versions

## 1.1.0 (3 décembre 2026, nuit)
Passe d'amélioration complète après une QA exploratoire et un audit indépendants.
- **Table de jeu** : une seule vérité pour les PV et les états d'un personnage (fiche), visibles en direct chez le MJ ; pavé de PV partout ; carte « Mon personnage » au combat (PV, états, attaques en un toucher, Sneak Attack, actions bonus) ; bandeau « C'est à toi » / « Tu es le prochain » sur tous les écrans ; onglet Combat pendant un combat ; butin pré-rempli depuis le fil ; résumé de soirée enrichi sans IA ; gestes du MJ en direct.
- **Liens et accueil** : `@Nom` et `[[Nom]]` deviennent des liens (une seule fiche correspondante) ; suggestions au clavier et au toucher ; aperçu des commandes Ctrl+K ; expéditions publiées au groupe ; inscription en 3 champs et accueil en 4 étapes ; MJ conduit à son écran, invité sur « Précédemment… » ; doublons détectés ; termes VF 2024 (AideDD) jusque dans la fiche (historique, alignement, langues, dons, bottes d'arme).
- **Rappels d'expédition** la veille et 2 h avant (push et cloche, dans la langue de chacun), fuseau horaire de campagne réglable.
- **Administration** : bilan de santé du serveur (`admin.sh doctor`, et Réglages → Administration → « Santé du serveur ») ; repère de dernière sauvegarde ; clés push sauvegardées et restaurées ; liens administrateur qui survivent aux redémarrages ; guides présents dans l'image Docker ; « Créer une campagne » depuis l'écran des campagnes.
- **Anglais natif** : guide de déploiement et README en anglais ; tous les guides servis dans la langue du compte.
- **Performance** : l'appli ne télécharge plus que la langue utilisée (−20 % de JavaScript).
- **Qualité** : 137 tests serveur, 133 tests de règles, 62 tests d'interface, 78 scénarios de navigateur.

## 1.0.0 (3 décembre 2026, nuit)
Toutes les fonctionnalités prévues pour les versions 1, 2 et 3 de la proposition.
- **Mon espace** : fiche légère ou complète (12 classes, multiclassage, emplacements, concentration, repos guidés, montée de niveau), photo de la fiche papier, sac et bourse, carnet (dictée, liens @Nom, publication d'un passage, témoignages), collections (Registre des chaussures gauches), objectifs, rappels, compteurs, barre de commande FR/EN (Ctrl+K partout).
- **Base commune** : wiki avec historique, fusion des modifications simultanées, liens retour, encart privé ; quêtes ; chronologie et « Précédemment… » ; butin HAAG (dîme), coffre et dettes ; recherche ; rumeurs et théories ; citations ; relations ; « Quoi de neuf ».
- **Soirée** : session en direct, fil commun, résumé (IA ou modèle), Slack avec confirmation, combat partagé (« C'est à toi »), dés et statistiques consenties, voyages, calendrier en jeu, synergies.
- **MJ** : écran du MJ, boîte « Au MJ », documents révélés, préparation, rencontres (budget d'XP du SRD), générateurs FR/EN, expéditions, disponibilités, carte collaborative, panthéon, succès, armoiries.
- **Outils** : réglages complets, connecteur Claude (MCP), assistant Claude en flux, compendium SRD et lexique, livre de campagne imprimable, aide, guides joueur FR/EN.
- **Interface** : 18 thèmes, navigation groupée, cloche des notifications, push, hors ligne, installable.
- **Sécurité** : audit indépendant, 3 failles hautes et 4 moyennes corrigées (secrets du combat, révisions et commentaires, purge, décisions du MJ, panthéon, Markdown, quota d'IA) et une dizaine de points mineurs.
- **Qualité** : 119 tests serveur, 133 tests de règles, 50 tests d'interface, 65 scénarios de navigateur.

## 0.1.0 (en cours)
- Serveur : comptes et invitations, campagnes et rôles (MJ, joueur, invité), entrées avec quatre niveaux de visibilité, pages communes collaboratives, révisions, liens et rétroliens, commentaires et votes, corbeille, recherche plein texte, personnages avec partage réglable, temps réel (SSE) filtré par droits, combat partagé, soirée de jeu, notifications et push, fichiers, secrets chiffrés, IA dans l'appli (clé du joueur, de la campagne ou du serveur), exports (JSON, Obsidian, ICS, livre de campagne), import Tobin HQ, Slack avec confirmation.

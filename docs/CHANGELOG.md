# Journal des versions

## Non publié
- Montée de niveau : « Sneak Attack (Attaque sournoise) 3d6 » au lieu du français seul.
- Règles : l'avantage d'Invisible n'est plus ajouté tout seul aux attaques (le SRD 5.2.1 l'annule si la cible peut te voir) ; il reste au choix « Avantage » de la fiche. Seuls les effets d'états sans condition sont automatiques.

## 1.3.3 (3 décembre 2026, petit matin) — avantage depuis la fiche
- Fiche : un choix « Normal / Avantage / Désavantage » pour le prochain jet de d20 (par exemple le nain contre Empoisonné, ou un avantage accordé par le MJ) ; il revient à « Normal » après le jet. Les états de la fiche restent comptés automatiquement.
- Guides joueur FR/EN : la ligne correspondante.
- **Qualité** : 164 tests serveur, 134 tests de règles, 64 tests d'interface, 83 scénarios de navigateur.

## 1.3.2 (3 décembre 2026, petit matin) — finitions
- Ressources de classe nommées « anglais (français) » en français, comme le reste de l'appli : « Wild Shape (Forme sauvage) −1 », « Second Wind (Second souffle) +1 ».
- Assistant de personnage : à la fin, un rappel des compétences de classe à cocher et du don à choisir dès le niveau 4 (l'assistant ne les choisit pas).
- **Qualité** : 164 tests serveur, 134 tests de règles, 64 tests d'interface, 83 scénarios de navigateur.

## 1.3.1 (3 décembre 2026, petit matin) — le MJ, Tobin et l'anglais
Trois nouvelles QA exploratoires indépendantes (le MJ mène une séance avec un compte anglais ; Julien importe Tobin, passe au niveau 5 et joue un combat sur téléphone ; une joueuse anglophone crée une druide naine et joue sur téléphone) et une relecture complète de l'anglais.
- **Tobin et les jets** : la Chance halfeline s'applique à toutes les attaques et aux sauvegardes contre la mort (plus seulement à l'initiative) ; Empoisonné donne le désavantage aux attaques et aux tests, À terre, Entravé et Aveuglé aux attaques (Empoisonné aussi pour Claude) ; l'historique de la fiche permet d'annuler la dernière modification même après un rechargement (montée de niveau comprise).
- **Niveau 5 vérifié** contre la table du Roublard du SRD 5.2.1 : maîtrise +3, Sneak Attack 3d6, Cunning Strike et Uncanny Dodge, 43 PV, initiative +7 avec Alert.
- **MJ** : une fiche du wiki ou une quête créée par le MJ part « Au MJ » par défaut (plus de divulgâchage) ; les fiches privées ou « MJ » apparaissent dans le wiki, marquées ; une seule créature peut être cachée au lancement d'une rencontre ; les joueurs ne voient plus « en sang » sur un monstre (seulement « Vaincu ») ; les états d'un monstre en groupe sont affichés ; le résumé publié n'a plus de puce vide.
- **Lanceurs de sorts et espèces** : dégâts typés (« -10 poison ») et résistance du nain aux dégâts de poison ; Wild Shape utilisable d'un toucher au combat, avec ses PV temporaires (niveau de Druide) ; sous-classe hors SRD possible à la création et à la montée de niveau (ex. Circle of the Shepherd) ; résultat d'un jet affiché en toast quand la zone de jet est hors de l'écran ; rappels utiles (avantage du nain contre Empoisonné, résistance) montrés dans le toast ; « wildshape », « focus 2 » compris par la barre de commande.
- **Textes** : statut des créatures traduit (« Rencontrée », « Encountered »), « Short Rest (Repos court) », Weapon Mastery selon la classe, « 1 dé de vie (2, +3 chacun) », « test d'Intelligence », aptitudes triées par niveau, texte d'import exact sur le partage du personnage, « Damage » plus coupé à 390 px, total de niveau à jour dans l'assistant.
- **Anglais natif** : ~245 textes relus (tournures, orthographe américaine, termes SRD en majuscules, « campaign wiki », « session log »), guide de déploiement anglais réécrit en anglais naturel ; guide français complété (bilan de santé après `update.sh`, fuseau `TZ`).
- **Qualité** : 164 tests serveur, 134 tests de règles, 64 tests d'interface, 83 scénarios de navigateur.

## 1.3.0 (3 décembre 2026, nuit) — Claude à la table
QA indépendante du connecteur Claude (5 comptes, FR et EN, ~600 appels, une vraie soirée de jeu) : aucune fuite de permission ; tous ses constats sont corrigés.
- **En soirée avec Claude** : « jet de Discrétion avec avantage » calcule le bonus depuis la fiche (compétence, sauvegarde, caractéristique ou initiative, épuisement, Chance halfeline, critiques) ; la fiche montre ses valeurs calculées (CA, initiative, Perception passive, sauvegardes, compétences, attaques) ; le MJ peut lancer pour un personnage joueur ; nouveaux outils **Combat en cours** (ordre, round, à qui le tour, sans les monstres cachés) et **Ajouter au fil de la séance** ; nouveau modèle **Fin de séance** (rien n'est appliqué ni publié sans ton accord) ; le résumé sans argument vise directement la dernière séance.
- **Langue** : états, classes, sous-classes et espèces nommés dans la langue du compte (« Poisoned » en anglais, « Rogue (Roublard) » en français, selon le réglage des termes de jeu) ; ordre « anglais (français) » partout ; actions de fiche sans phrase en double ; textes clarifiés (« visible par le groupe », membres nommés, campagne ambiguë, montant manquant, argument ignoré signalé).
- **Fiches SRD complètes** pour Claude : actions, actions bonus, réactions et actions légendaires des monstres, dégâts et propriétés des armes, aptitudes des classes.
- **Fiabilité** : deux renouvellements de jeton simultanés ne coupent plus la connexion (délai de grâce de 60 s) ; la pagination ne saute plus d'entrées ; réponses de Claude 2 à 5 fois plus légères.
- **OAuth** : `LOGIN_RATE_LIMIT` respecté sur la page de connexion de Claude, `invalid_grant` après purge, `/revoke` coupe toute la connexion et apparaît dans le journal, paramètre `iss` (RFC 9207), 404 en JSON.
- **Réglages → Connecteur Claude** : chaque connexion dit d'où elle vient (Claude web/desktop/mobile ou Claude Code) ; les anciennes connexions sont repliées ; commande Claude Code avec `--scope user`.
- **Docs** : guide du connecteur FR/EN à jour des écrans de Claude au 3 décembre 2026 (forfait Ultra, étapes d'ajout, plage d'adresses d'Anthropic) ; guides joueur avec des exemples de soirée.
- **Divers** : une fenêtre qui s'ouvre ne vole plus le curseur d'un champ où l'on a commencé à écrire ; hiérarchie des titres corrigée (« Ce que je sais en privé », « Précédemment… »).
- **Sécurité** : audit indépendant du delta depuis la 1.2.1 ; une faille moyenne (le délai de grâce du renouvellement pouvait masquer un vol de jeton : désormais une seule réémission, et la première branche qui sert ferme l'autre) et trois basses (`/revoke` avec un `client_id` inventé, un combattant caché trahi par « Tour en cours », compteur de connexions doublé entre l'appli et la page du connecteur) corrigées et testées.
- **Qualité** : 163 tests serveur, 133 tests de règles, 62 tests d'interface, 83 scénarios de navigateur ; version vérifiée depuis l'archive propre.

## 1.2.1 (3 décembre 2026, nuit) — correctif de sécurité
Audit de sécurité indépendant de tout ce qui a changé depuis la v1.0 ; quatre failles hautes corrigées et testées, aucune critique.
- Liens automatiques `@Nom` / `[[Nom]]` : découpage linéaire (un texte piégé pouvait geler le serveur une vingtaine de secondes).
- Combat : un joueur qui passe le tour à un monstre caché ne peut plus lire son nom dans le journal.
- Expéditions : rappels réservés à ceux qui peuvent lire l'expédition ; un joueur ne crée plus d'expédition « prévue » ou validée, ni n'inscrit les autres, ni ne crée de rumeur déjà tranchée (une notification piégée était possible).
- Sauvegardes : le repère de dernière sauvegarde est écrit par l'application elle-même, plus par root dans un dossier de l'application.
- Brouillons effacés aussi à l'expiration de session ; `/api/docs/__proto__` répond 404.
- Temps réel : une entrée modifiée ne recharge plus les listes des autres types (soirée plus fluide).

## 1.2.0 (3 décembre 2026, nuit)
Deuxième passe : une QA exploratoire (une vraie soirée à quatre, FR et EN) et un audit d'accessibilité et de performance indépendants, puis leurs corrections.
- **Soirée de jeu** : un monstre caché joue toujours son tour ; au round 1, les personnages qui rejoignent après le lancement jouent dans l'ordre d'initiative ; le résumé publié au groupe (et sur Slack) ne contient que ce que le groupe peut lire ; butin pré-rempli juste (pas d'objet « Loot: », pas de part pour le MJ) ; Slack marque la session publiée et prévient avant une deuxième publication ; un invité ne lance plus de dés publics.
- **Robustesse** : relancée sans réseau, l'appli affiche « Pas de réseau » (au lieu de la connexion) et repart seule ; notes en attente visibles dans le carnet ; brouillons gardés au rechargement (carnet, question au MJ) ; le bouton retour ferme d'abord la fenêtre ouverte ; quitter une page du wiki en cours de modification demande confirmation ; un réglage fait pendant un chargement n'est plus écrasé.
- **Accessibilité** : textes lisibles sur le fond de page dans les 18 thèmes (jusqu'à 1:1 auparavant dans 4 thèmes), texte à 200 % sans défilement horizontal, cibles de 44 px au combat, « Aller au contenu » réparé, focus jamais perdu ni caché, recherche lisible au lecteur d'écran, noms accessibles qui commencent par le texte visible, termes anglais balisés, « C'est à toi ! » annoncé en priorité.
- **Chargement** : session et dictionnaire demandés en parallèle, client revalidé au lieu d'un cache d'une heure, service worker qui ne retélécharge plus rien.
- **Divers** : accueil (« Suivant » crée le personnage tapé), « Créer une campagne » mène au formulaire, `[[Nom]]` sans fiche lisible, passage à publier mieux présélectionné, pluriels.
- **Qualité** : 141 tests serveur, 133 tests de règles, 62 tests d'interface, 83 scénarios de navigateur.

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

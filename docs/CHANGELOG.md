# Journal des versions

## Prochaine version (en préparation) — versions de règles et contenu maison

Le numéro sera fixé à la publication. **Une migration, seulement additive** (`008_homebrew.sql` : nouvelle table `homebrew`, appliquée automatiquement au démarrage ; aucune donnée existante n'est modifiée). La version de règles est un réglage de campagne ; toutes les campagnes existantes restent en règles 2024 (SRD 5.2.1). Rien à faire côté administrateur.

- **Version de règles par campagne** : à la création d'une campagne (Réglages → Administration), le choix entre **Règles 2024 (SRD 5.2.1)**, **Règles 2014 (SRD 5.1)**, **Level Up A5E** et **Black Flag BFRD 0.2** ; le MJ peut changer ensuite dans Réglages → Campagne → Réglages de jeu (avec confirmation).
- **SRD 5.1 complet** (CC-BY-4.0, attribution officielle affichée) : 319 sorts, 325 monstres, 308 objets magiques, 222 objets d'équipement, 12 classes et leurs sous-classes (avec les colonnes des tables de classe), 13 espèces et sous-espèces, l'historique et le don du SRD 5.1, états, glossaire et 282 pages de règles. Noms français repris de la VF quand la fiche existe aussi en 2024.
- **Ce qui suit la version** : compendium Règles (pastille de version, attribution), monstres des rencontres, du combat, du bestiaire et de l'écran du MJ, recherche de campagne, connecteur Claude (`srd_lookup`, `srd_get`, `search` : résultat avec la version et son attribution) et IA. La fiche de personnage, la création guidée et la montée de niveau restent sur le moteur des règles 2024.
- **Pour les développeurs** : registre `shared/rulesets.js`, données par version dans `web/data/rulesets/<id>/` (même format que le SRD 5.2.1, plus le genre `historique`), convertisseur `scripts/rulesets/open5e.mjs` depuis la base ouverte Open5e (refuse tout document hors licence ouverte), `GET /api/srd/*?ruleset=`.
- **Jeux ouverts compatibles** : **Level Up A5E** (CC-BY-4.0 : 371 sorts, 546 objets magiques, 59 dons, 27 historiques, 20 états, la classe de Maréchal et ses 3 archétypes) et **Black Flag BFRD 0.2** (ORC : 16 classes et 17 sous-classes, dont Mécaniste, Sorcière, Avant-garde et Théurge, 360 créatures), complétés par le SRD 5.1 pour les genres que ces documents n'ont pas ; mentions de licence de chaque source affichées.
- **Trésor selon le FP** (Générateurs du MJ) : trésor individuel ou magot pour quatre tranches de FP, avec pièces, gemmes, objets d'art (tables originales) et objets magiques tirés de la version de règles de la campagne et du contenu maison ; **Ajouter au butin** crée un butin privé que le MJ partage quand le groupe le trouve.
- **Rencontres aléatoires** (Rencontres du MJ) : milieu (14 au choix) et difficulté, tirage dans le budget d'XP du groupe d'une créature seule, d'un groupe ou d'un chef et sa suite, parmi les monstres de la version de la campagne et le contenu maison ; **Préparer cette rencontre** ouvre le composeur pré-rempli. Milieux déduits par le Grimoire (nom, type, déplacements).
- **Adapter un monstre à un autre FP** (MJ, fiche d'un monstre dans Règles) : CA, points de vie et dés de vie, attaque, DD, dégâts, bonus de maîtrise, sauvegardes et compétences recalculés vers le FP visé, avec un avant/après ; le résultat est un monstre maison en brouillon. **FP estimé** affiché sur la fiche d'un monstre maison. Méthode propre au Grimoire : repères tirés des monstres de la version de règles de la campagne (aucun tableau de livre).
- **Info-bulles de règles** : `[[Boule de feu]]`, `[[À terre]]`, `[[Sac sans fond]]`… écrits dans une fiche, une note ou le fil deviennent des liens vers la règle (version de règles de la campagne et contenu maison, nom français ou anglais) ; au PC, aperçu au survol ou au clavier (genre, caractéristiques, début du texte ; Échap le ferme), au téléphone, fiche complète dans une feuille. Les objets magiques du trésor et du butin et les monstres des rencontres ont aussi l'aperçu ; statistiques de monstre selon le réglage du MJ. Le butin garde désormais le lien vers la règle d'un objet venu du trésor.
- **Filtres du compendium** (Règles) : avec le filtre Sorts, Monstres ou Objets magiques, des critères s'ajoutent à la recherche : niveau, école, classe, concentration et rituels ; FP de… jusqu'à…, type et taille ; rareté, catégorie et harmonisation. Valeurs tirées de la version de règles de la campagne (classes de Level Up comprises) et du contenu maison ; sans recherche, la liste se range par niveau, FP ou rareté. Le FP d'un monstre maison n'apparaît plus dans l'index pour un joueur qui n'en voit pas les statistiques.
- **Listes de règles** (Règles → Listes) : « Ajouter à une liste » sur chaque fiche (sorts préparés, achats prévus, monstres de la soirée…), une note par fiche, partage avec le MJ ou la table par la pastille de visibilité, modification ouverte à la table au choix de l'auteur, export Markdown ou CSV et copie. Nouveau type d'entrée `list`, privé à la création ; aucune migration.
- **Marchand** (Générateurs du MJ) : boutique tirée selon la taille du lieu (hameau à métropole), son genre (bazar, forge, alchimiste, arcaniste) et ses prix, avec l'équipement, les objets magiques (potions de guérison et objets +1 à +3 compris) et les parchemins de sort de la version de règles de la campagne et du contenu maison ; prix des objets magiques par rareté (valeurs du SRD 5.2.1), méthode propre au Grimoire pour le stock. Le MJ l'enregistre (privée), l'ouvre à la table, corrige un prix ou un stock et voit ce qui a été vendu (Butin → Marchands). Les joueurs achètent pour leur personnage : prix de la boutique, monnaie rendue, objet dans le sac, stock en baisse pour tous ; « Annuler » rend l'objet et l'argent. Nouveau type d'entrée `shop`, créé par le MJ seul ; routes `POST …/shops/:id/buy` et `…/refund` ; aucune migration.
- **Outils de l'écran du MJ** (panneau **Outils**) : minuteur (durées rapides ou écrites, pause, une minute de plus, motif ; il continue sur les autres écrans et après un rechargement, et sonne à la fin même sons coupés), monnaie (total d'un tas de pièces, le moins de pièces, valeur dans une seule pièce, partage entre les personnages du soir avec le reste, poids) et compteurs privés du MJ (− / +, remise à la valeur de départ, suppression annulable). Rien de nouveau côté serveur ; aucune migration.
- **Tables aléatoires du MJ** (Générateurs → Mes tables) : le MJ écrit ses tables (plages « 1-3 | … », dés dans le texte, renvoi « [[Autre table]] » vers une autre de ses tables), les lance, annonce le résultat dans le fil commun de la soirée ou le garde en note privée, et les exporte ou importe en JSON. Nouveau type d'entrée `table`, privé par défaut.
- **Contenu maison (version personnalisée)** : le MJ crée dans Réglages → Campagne ses sorts, monstres, objets magiques, équipement, classes, sous-classes, espèces, historiques, dons et règles (formulaire par genre, brouillon ou publié), les exporte et les importe en fichier JSON, et peut réserver un genre au seul contenu maison. La table les retrouve dans le compendium (pastille « Maison »), les rencontres, le combat, la recherche et le connecteur Claude ; les statistiques d'un monstre maison suivent la règle de visibilité des monstres.
- Tests : registre et données de chaque version (format, index, licences), API et connecteur selon la version de la campagne, contenu maison (validation, droits, brouillons, import tout-ou-rien, export, « contenu maison seulement », statistiques masquées au joueur, connecteur), trois scénarios de navigateur (création en SRD 5.1 par l'administrateur en français ; changement de version par le MJ en anglais, puis retour ; contenu maison créé et importé par le MJ en anglais, vu par un joueur au téléphone).

## 2.0.1 (4 décembre 2026) — mise à jour en douceur

Une version corrective, sans changement de données ni de règles : rien à faire côté MJ ni joueurs, aucune migration.

- **Plus de libellés bruts après une mise à jour.** Juste après le passage en 2.0.0, l'appli pouvait afficher des clés comme « fd.tab.dashboard » ou « soir.mo.after » : la copie hors ligne de l'ancienne version (1.3.3) servait l'ancien dictionnaire au nouveau programme. Les textes de l'interface passent désormais par une adresse propre à chaque version (`/lang/fr.json`, `/lang/en.json`), que les copies hors ligne des versions précédentes ne touchent pas.
- **Le message « Une nouvelle version du Grimoire est prête » revient** à chaque ouverture tant que la nouvelle version attend (avant, il ne s'affichait qu'une fois, au téléchargement, puis l'ancienne version restait aux commandes jusqu'à ce que tous les onglets soient fermés). « Recharger » l'active.
- **Rechargement automatique de secours** : si l'appli reçoit malgré tout les textes d'une autre version, elle se recharge d'elle-même au démarrage, une seule fois par version et par onglet (rien n'est encore saisi à ce moment-là).
- Tests : route `/lang` (serveur), chargement des dictionnaires (client), trois scénarios de bout en bout (adresse des dictionnaires, rechargement unique sur dictionnaire décalé, version en attente proposée au démarrage puis activée par « Recharger ») ; 271 tests serveur, 290 de règles, 162 d’interface et 141 scénarios de navigateur réussis. Passage simulé 1.3.3 → 2.0.1 et 2.0.0 → 2.0.1 avec l’ancienne copie hors ligne en place : textes toujours ceux du programme, message proposé jusqu’à « Recharger ». Guide de déploiement : ce que voient les joueurs après une mise à jour (§ 10.2).

## 2.0.0 (4 décembre 2026) — la grande refonte

Une version majeure pour la table : nouvelle présentation, soirée de jeu repensée pour le téléphone, création et progression des personnages guidées, objets maison, cartes du MJ, gestion des comptes dans l'appli et un connecteur Claude bien plus riche. **Toutes les données de la 1.3 sont gardées** : la mise à jour est automatique et seulement additive (voir « Données » plus bas). Guides : [joueur](GUIDE_JOUEUR.md), [MJ](GUIDE_MJ.md), [déploiement](GUIDE_DEPLOIEMENT.md#10-mises-à-jour) (avec le pas à pas « Mettre à jour de 1.3.x vers 2.0 »), [connecteur Claude](CONNECTEUR_CLAUDE.md).

### Pour les joueurs
- **Nouvelle présentation** : cinq espaces en bas de l'écran (à gauche sur PC) : **Ce soir**, **Personnage**, **Compagnie**, **Marches** et **Plus** (le MJ a aussi **MJ**). Chaque espace range ses écrans en onglets. Les anciens liens et favoris marchent toujours. Une visite de trois écrans présente les nouveautés au premier lancement (à revoir depuis Aide).
- **Bandeau du personnage** en haut de Ce soir et de Personnage : PV (un toucher pour noter dégâts ou soins), CA, états, concentration, emplacements de sorts restants, Inspiration héroïque. La fiche commence par l'essentiel ; photo, historique et réglages passent dans le menu « ⋯ ».
- **Thèmes Registre et Registre de nuit** (le thème « Automatique » choisit l'un ou l'autre ; un thème choisi est gardé), **ambiance de nuit** d'un geste pour une salle sombre, police très lisible (Atkinson Hyperlegible Next), réglage des animations.
- **Mode Soirée** : quand tu es présent à une soirée en cours (« Je suis là »), Ce soir réunit le combat, **Mon tour**, les effets en cours et le fil commun ; l'écran reste allumé ; les notifications non urgentes attendent la pause.
- **Mon tour**, sans IA : Déplacement, Action (les 12 actions du SRD), Action bonus et Réaction tirées de ta fiche, avec la phrase à dire et des rappels (action bonus encore libre, réaction prête, PV bas…). « Fin de mon tour » passe la main.
- **Dés physiques partout** : Dés → **Mes dés : Mes vrais dés** ; chaque jet demande alors « J'ai lancé… » et l'appli ajoute les bonus de ta fiche. Pour un halfelin, un 1 saisi au d20 déclenche la proposition de la Chance : « Relancer le dé » ou « Garder le 1 ».
- **Création guidée** (espèce, historique, classe, caractéristiques, équipement, sorts, aperçu final) à côté de la saisie libre et du suivi léger ; **montée de niveau guidée** avec choix (PV fixes ou au dé, amélioration ou don, sous-classe, sorts…), récapitulatif avant → après, question au MJ en un geste et progression de la classe sur 20 niveaux.
- **Mes sorts** : sorts mineurs et préparés comparés à la table de classe, emplacements, concentration, « Lancer » au niveau choisi (emplacement, magie de pacte, rituel, lancement gratuit), texte du SRD.
- **Objets maison complets** : description, poids, valeur, rareté, harmonisation, charges, profil d'arme ou d'armure, effets déclarés ; ajout rapide depuis le SRD ; « Depuis la campagne » pour prendre un objet maison du MJ ou une ligne de butin ; équiper, harmoniser, poids porté et capacité de port. Un nom qui est aussi celui d'un objet magique du SRD fait poser la question (« Objet magique du SRD » ou « Mon objet ») : un objet maison ne devient jamais magique en douce. Les objets sans poids des fiches 1.x et des imports sont comptés au poids du SRD (estimé), avec « Inscrire ces N poids » pour l'enregistrer ; l'armure d'une fiche 1.x se relie au sac en un geste (« Relier au sac », CA inchangée).
- **Bonus et détail des calculs** : toucher la CA, la vitesse, l'initiative ou les sauvegardes montre d'où vient chaque point (« 30 (Orc) + 10 (Déplacement sans armure) + 20 (Accordé par le MJ) = 60 ft »). Les bonus du MJ sont signés et en lecture seule.
- **Réserves** (pain, rations, flèches de rechange…) avec jauge et humeurs ; **aptitudes en un geste** (Second Wind, Rage, Flurry of Blows, Lay On Hands…) ; **propositions** : ce que le SRD dit que tu « peux » faire t'est proposé (« Oui » / « Non merci »), jamais appliqué tout seul.
- **Butin partagé honnête** : « Prendre » note la prise sur la ligne du butin (« Pris par Tobin (3) »), ne propose plus que ce qui reste, et « Annuler » rend l'objet ; deux joueurs ne peuvent pas prendre le même lingot.
- **Personnage mort** : à la place du pavé de PV, « Annuler la dernière modification » (une erreur de saisie) ou « Retour à la vie » (un sort, ou le MJ) ; avant des dégâts qui tuent sur le coup, l'appli demande confirmation.
- **Distances** (Réglages → Apparence) : selon la langue, pieds ou mètres, pour les vitesses et portées de la fiche, de Mon tour, du sac et des Règles.
- **Expérience** : total, barre vers le niveau suivant, journal, « le niveau n est disponible » (ou progression aux jalons si la table l'a choisi).
- **Registres** : nouveaux modèles (carnet des boulangeries, dons, trophées, cicatrices), notes en demi-étoiles, montants, regroupement « par adresse », synthèse, lien avec une réserve.
- **À dire à la table** : des phrases en anglais, chiffrées depuis ta fiche, avec traduction, « Écouter » et « Copier ».
- **Import de toute sauvegarde « … HQ »** (Tobin HQ, Mass Baf' HQ…) : personnage, résumés, carnet des boulangeries, pains donnés, bestiaire, thème du personnage. Un personnage du même nom est signalé, avec la possibilité de mettre l'ancien à la retraite (rien n'est effacé) ; le pain n'est plus compté deux fois.
- **Au téléphone** : l'appli installée s'ouvre directement sur ta campagne ; en combat, la carte de ton personnage met les attaques juste sous « Mon tour » ; une réaction cochée (Deflect Attacks) vaut aussi pour la barre de commande ; plus de raccourcis clavier dans les textes d'un écran tactile.
- **Claude dans l'appli** (avec une clé Anthropic) : une commande que la barre ne comprend pas peut être confiée à Claude, qui propose une commande ; rien n'est appliqué avant « Appliquer ».

### Pour le MJ
- **Écran du MJ** : groupe du soir (présents, sinon les personnages que tu choisis, sinon un par joueur), fiche d'un personnage vue par le MJ avec **bonus du MJ** (signés, le joueur est prévenu) et **XP**.
- **Gestes vers les téléphones** : « Lancez l'initiative » (chacun saisit son dé ou lance) et « Pause » / « Reprise ».
- **Combat** : créatures cachées révélées quand tu veux, ordre des ex aequo réglable, monstre vaincu sauté, **durée en rounds des états d'une créature** (rappel « Durée écoulée », l'état n'est jamais retiré d'office), **bilan du combat** avec les dégâts réellement infligés et l'XP des blocs du SRD à titre d'information, rouvrable ensuite (« Combats terminés », « Bilan du dernier combat »).
- **XP** : attribution à un ou plusieurs personnages (« pour chacun » ou « à partager »), journal, retrait d'une erreur ; ou **progression aux jalons**.
- **Cartes** (demande de Julien) : générateur de **donjon**, de **grotte** et de **région en hexagones** (graine, taille, densité), éditeur (sol, mur, porte, eau, terrain difficile, escalier, pièce, étiquette, symbole secret…), **brouillard de découverte** filtré par le serveur, grille calée sur une image importée, « Prévenir la table » (aussi pour une carte publiée après coup ; « hexagones » sur une carte en hexagones), export PNG. Au PC, l'éditeur tient dans l'écran dès 1280 × 800, outils à droite.
- **Écran de table** (télévision ou tablette) : un lien sans compte, en lecture seule, avec l'ordre d'initiative sans les créatures cachées, à qui le tour, le document ou la carte révélés (cadrée sur la zone découverte), la citation du soir et un grand panneau « Pause » ; révocable à tout moment.
- **Objets maison de la campagne** : fiche « objet » structurée dans la base commune, « Donner » (au butin) et « Prendre » (dans le sac d'un joueur ; pas proposé à qui n'a pas de personnage), effets écrits en clair (« Vitesse de nage +9 m »).
- **Expéditions** : clôture avec chroniqueur proposé par rotation, **rapport d'expédition** pré-rempli avec ce que le groupe peut lire, équité des sorties. Les gestes Slack n'apparaissent que si Slack est configuré.
- **Guide du MJ** dans l'appli (Plus → Aide → Guide du MJ) et dans le dossier de version.
- **Bestiaire illustré et crédité**, statut des créatures en liste fermée, réglage **Statistiques des monstres pour les joueurs** (Jamais visibles / Après révélation / Toujours visibles), suivi dans l'appli comme chez Claude.

### Pour l'administrateur
- **Gestion des comptes dans l'appli** (demande de Julien), Réglages → Administration : liste et recherche, **lien de réinitialisation du mot de passe** (affiché une fois, usage unique), bloquer / débloquer, déconnecter partout (site et Claude), donner ou retirer l'administration (jamais le dernier administrateur), rôles et retrait d'une campagne, invitations en attente, création d'une campagne pour un autre MJ, **journal d'administration** mis à jour en direct (création d'un compte par invitation comprise). Une personne bloquée qui donne son bon mot de passe est prévenue que son compte est bloqué ; pour le dernier administrateur, « Retirer l'administration » et « Bloquer » sont grisés. En ligne de commande : `admin.sh reset-link` et `admin.sh audit`.
- **Sauvegardes depuis l'appli** (Réglages → Administration → Sauvegardes) : « Sauvegarder maintenant » (même format que la sauvegarde de la nuit, les 5 plus récentes gardées), liste, téléchargement avec le mot de passe redemandé et inscrit au journal. La restauration reste en ligne de commande : l'écran donne la commande exacte. Le bilan de santé tient compte de ces archives sans masquer une sauvegarde de la nuit arrêtée.
- **Mise à jour depuis la 1.3** : `update.sh --archive grimoire-v2.0.0.tar.gz`, sauvegarde avant, migrations automatiques, retour automatique à l'image précédente en cas d'échec (pas à pas dans le guide de déploiement).
- **Configuration** : rien d'obligatoire. Réglages facultatifs `LOGIN_ACCOUNT_LIMIT` et `LOGIN_ACCOUNT_SPACING` (présents, commentés, dans `.env.example` avec `LOGIN_RATE_LIMIT`, qui ne compte plus que les connexions **ratées**) et `KEEP_APP_BACKUPS` (5).

### Pour Claude
- **39 outils** (17 nouveaux) : sorts (lister, préparer, lancer), objets (ajouter un objet complet, équiper, charges), bonus et détail des calculs, bonus du MJ (MJ seulement), réserves, aptitudes, XP (lire ; attribuer pour le MJ), registres, carte (avec le brouillard appliqué par le serveur), matière d'un rapport d'expédition.
- **Deux nouveaux modèles** : « Rapport d'expédition » et « Prépare ma séance (MJ) ». Descriptions des outils dans la langue du compte.
- **Propositions jamais appliquées sans accord** : Claude doit demander avant d'appliquer ce que le moteur propose. Les statistiques des monstres suivent le réglage du MJ.
- `use_feature` accepte le nom affiché d'une aptitude ; nombres et vitesses écrits comme dans l'appli (mètres pour un compte en français) ; `get_map` en vue des joueurs ne montre que les repères publiés au groupe ; un champ inconnu de registre est refusé sans rien créer ; la page de connexion annonce un compte bloqué.

### Règles corrigées (SRD 5.2.1)
Deux audits indépendants des règles et des données : 64 des 73 erreurs de la 1.x corrigées en phase 1, puis les 30 erreurs trouvées dans la 2.0 et les restes du premier audit corrigés en phase 3. Les plus visibles :
- **Arts martiaux** du moine (dé d'arts martiaux, Dextérité, armes de moine) et **frappe à mains nues** pour toute fiche complète ; Aura of Protection du paladin ; Two-Weapon Fighting ; Great Weapon Fighting ; initiative des monstres tirée de leur bloc du SRD.
- **Effets des états et de l'épuisement** sur l'initiative, les jets contre la mort et les jets de d20 (vitesse 0 quand il le faut, échecs automatiques) ; « Critique ! » seulement sur une attaque.
- **Invisible** n'ajoute plus tout seul l'avantage aux attaques (le SRD 5.2.1 l'annule si la cible peut te voir) : il reste au choix « Avantage » de la fiche ; seuls les effets d'états sans condition sont automatiques.
- **Formation aux armures** (désavantage et pas de sorts sans formation, bouclier sans effet), armure lourde sans la Force requise (−10 ft), Ordre divin Protecteur et Ordre primitif Gardien.
- **Pas de sort** en Rage, en Forme sauvage ou Incapable d'agir ; aptitudes refusées quand on est Incapable d'agir (sauf celles qui le permettent).
- Création : Expertise et langue du roublard, bottes d'arme, invocation ; montée de niveau : tous les dons du SRD, choix de sous-classe du niveau 3, Arcanum mystique, Primal Champion et Body and Mind au niveau 20, multiclassage plus juste.
- **Robuste** (Tough) ne donne plus de PV tout seul : ce don n'est pas dans le SRD 5.2.1 ; la table peut le déclarer en bonus. Les PV max déjà enregistrés ne changent pas.
- Données du SRD recopiées du PDF et vérifiées par un test automatique : armes, armures, équipement, sorts, créatures (listes de sorts, Recharge, actions légendaires), 15 objets magiques manquants, noms français VF 2024 des aptitudes.

### Sécurité
Audit de sécurité indépendant de tout ce qui a changé depuis la 1.3 : une faille haute et quatre moyennes, plus quelques points bas, toutes corrigées et testées.
- Les données envoyées au moteur de règles sont contrôlées côté serveur avant tout calcul.
- Trop d'essais de mot de passe **ralentissent** les appareils inconnus au lieu de bloquer le compte : le vrai propriétaire se connecte toujours depuis ses appareils habituels.
- Les imports « … HQ » sont bornés en taille, écrits en une seule fois (une erreur n'écrit rien) et limités en fréquence.
- Un lien de réinitialisation, une invitation ou un écran de table émis par un administrateur ou un MJ cesse de marcher s'il perd ses droits ou si son compte est bloqué ; un écran de table inutilisé 30 jours s'éteint.
- Les bonus et l'XP du MJ ne peuvent être ni imités ni effacés par un joueur, même avec « Annuler ».
- Pour Claude, le texte écrit par les membres (notes, commentaires, fil, registres…) est balisé comme une **donnée** : Claude ne doit jamais suivre une consigne qui s'y trouverait.

### Accessibilité et performance
- Contraste AA vérifié automatiquement dans les 20 thèmes, de jour comme en ambiance de nuit ; corps de texte d'au moins 16 px au téléphone ; `prefers-reduced-motion` toujours respecté.
- Au doigt, les commandes de jeu font au moins 44 px ; en combat, l'en-tête collant prend nettement moins de place au téléphone.
- Montée de niveau utilisable au clavier et au lecteur d'écran (le focus suit chaque étape).
- Écran de table lisible à 3 m et tenant dans la hauteur de l'écran ; carte révélée cadrée sur la zone découverte.
- « Mes sorts » rapide même pour un lanceur de niveau 20 ; données du SRD rafraîchies dès le premier chargement après une mise à jour ; index ajoutés à la base pour les suppressions.

### Changements de comportement à connaître
- **Une fiche sans XP part du seuil de son niveau** : un personnage de niveau 4 compte 2 700 XP (et non 0) ; le prochain niveau arrive donc au bon moment.
- **Munitions** : en fin de combat, la récupération de la moitié des munitions tirées est **proposée** (bouton), plus appliquée d'office.
- **Mass Baf' et les moines** : les Arts martiaux s'appliquent (Mass Baf' passe de +4 / 1d6+1 à **+7 / 1d8+4**) ; toute fiche complète gagne une ligne « frappe à mains nues ». Les autres valeurs des fiches 1.3 (CA, PV, initiative, sauvegardes, argent, objets) sont identiques.
- **Thème** : un compte resté sur « Automatique » passe au Registre (ou Registre de nuit) ; un thème choisi est gardé.
- **Ce soir** : pour un joueur présent à une soirée en cours, Ce soir ouvre le mode Soirée ; le tableau de bord reste à un toucher.
- **Statistiques des monstres** : pour les joueurs, elles suivent désormais partout (Règles, recherche, bestiaire, Claude) le réglage du MJ, « Après révélation » par défaut.
- **Annuler** : l'annulation d'un joueur ne touche plus les bonus ni l'XP posés par le MJ ; seul le MJ les retire.
- **Ajout rapide au sac** : un nom d'objet magique du SRD n'ajoute plus l'objet magique sans demander ; un objet du SRD déjà présent rejoint sa ligne avec sa vraie catégorie.
- **Vitesse importée** : une vitesse saisie au-dessus de celle de l'espèce du SRD (Mass Baf' : 50 ft pour un orc à 30 ft) garde la vitesse du SRD, et l'écart devient un bonus visible « Vitesse saisie dans Mass Baf' HQ », modifiable.
- **Import** : un bonus « du MJ » contenu dans une sauvegarde importée (la vitesse accordée à Mass Baf', par exemple) devient un bonus ordinaire « à confirmer par le MJ » ; le MJ peut l'accorder à nouveau depuis son écran.
- **Noms français** alignés sur la VF 2024 : potion de guérison, Patience défensive, Porté par le vent, Déviation d'assaut, Points de Credo, Sauvagerie martiale.
- Le lexique de Tobin n'est plus servi à tout le monde : chacun reçoit les phrases de son propre personnage.
- **Connecteur Claude** : `expedition_report_context` est refusé à un invité, comme dans l'appli ; `add_register_entry` refuse un champ que le registre n'a pas au lieu de l'ignorer.

### Données : migration automatique et additive
- Au premier démarrage de la 2.0, trois migrations s'appliquent toutes seules : **005** (journal d'administration, liens de réinitialisation, écrans de table), **006** (journal des XP attribuées par le MJ) et **007** (index). Elles ne font qu'**ajouter** des tables et des index : aucune donnée existante n'est modifiée ni supprimée.
- Les nouveaux champs des fiches (bonus, objets v2, réserves, XP, sorts…) sont facultatifs et ajoutés à la lecture : une fiche 1.3 s'ouvre telle quelle. Test de migration d'une base 1.3.3 réelle : valeurs calculées des fiches identiques, seules les attaques changent comme décrit plus haut ; cartes, liens et notes intacts.
- Le bilan de santé affiche ensuite « Schéma à jour (migrations : 7) ».

**Qualité** : 268 tests serveur, 290 tests de règles, 159 tests d'interface et 138 scénarios de navigateur ; QA exploratoire d'un joueur au téléphone et du MJ au PC, audits indépendants de sécurité, des règles, de l'accessibilité et de la performance.

Contenu de règles (attribution officielle) : This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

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

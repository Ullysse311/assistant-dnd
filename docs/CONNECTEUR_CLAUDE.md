# Connecteur Claude du Grimoire de la Guilde

Le connecteur permet à chaque joueur de brancher **son** Claude (claude.ai sur le web, Claude Desktop, Claude sur mobile, Claude Code) sur le Grimoire. Claude peut alors chercher dans tes notes et dans la base commune, rédiger un résumé de session, créer une fiche de PNJ, lancer des dés ou appliquer des dégâts à ton personnage, en ton nom et **jamais avec plus de droits que toi**.

Techniquement, c'est un serveur MCP distant (Model Context Protocol, transport « Streamable HTTP ») protégé par un serveur d'autorisation OAuth 2.1 intégré au Grimoire. Chaque joueur se connecte avec son propre identifiant et son propre mot de passe du Grimoire.

> *English version: `CONNECTOR_CLAUDE.en.md`.*

> **Les nouveaux outils arrivent tout seuls.** Le connecteur propose 81 outils (§ 3), rangés en six groupes. Après une mise à jour du Grimoire, rien à refaire : un connecteur déjà ajouté reçoit les nouveaux outils dans les nouvelles conversations.

> **Adresse à saisir dans Claude** : `https://<adresse-du-grimoire>/mcp`
> (par exemple `https://grimoire.example.fr/mcp`). Elle est aussi affichée dans le Grimoire, page **Réglages → Connecteur Claude**.

---

## 1. Avant de commencer

- Un compte actif sur le Grimoire (reçu par invitation du MJ).
- Le Grimoire doit être joignable sur Internet en **HTTPS, port 443** (c'est le cas avec le déploiement Docker + Caddy). Claude se connecte depuis les serveurs d'Anthropic, pas depuis ton ordinateur : une adresse privée, un VPN ou un autre port (par exemple `:8443`) ne fonctionnent pas.
- Un compte Claude :
  - **Free** : un seul connecteur personnalisé possible.
  - **Pro, Max, Ultra** : tu ajoutes toi-même le connecteur.
  - **Team, Enterprise** : seul un **Owner** (propriétaire) de l'organisation peut ajouter un connecteur personnalisé pour l'organisation (sur Enterprise, aussi un rôle personnalisé autorisé à gérer les bibliothèques) ; ensuite **chaque membre se connecte avec son propre compte Grimoire**.

## 2. Ajouter le connecteur
<!-- aide: connecteur settings/claude -->

Les libellés ci-dessous sont ceux de l'interface anglaise de Claude ; ils peuvent apparaître traduits.

### 2.1 claude.ai (web) et Claude Desktop : forfaits Free, Pro, Max, Ultra

1. Ouvre **Customize → Connectors**.
2. Clique sur **+ Add** puis **Add custom connector**.
3. **Nom** : `Grimoire de la Guilde`.
4. **URL du serveur MCP** : `https://<adresse-du-grimoire>/mcp` (avec `/mcp` à la fin, sans barre oblique finale), puis **Continue**.
5. Claude affiche les réglages d'authentification qu'il a détectés (**Review the detected authentication settings…**) : laisse-les tels quels et clique sur **Continue**.
6. **Authentication** : choisis **Sign in now** (ou **Sign in when needed**).
7. **OAuth client** : Claude propose d'abord **Use Claude's published identity (Recommended)**. Tu peux la laisser ou choisir **Register automatically** (enregistrement automatique) : le Grimoire ne prend pas en charge cette « identité publiée » (Client ID Metadata Document, CIMD), Claude se rabat alors tout seul sur l'enregistrement automatique (DCR), que le Grimoire accepte. Le résultat est le même. **Ne choisis pas** « Use your own OAuth client » et ne remplis ni Client ID ni Client Secret. Si ta boîte de dialogue n'a qu'un écran avec des **Advanced settings**, laisse ces champs vides.
8. Pas d'en-tête (**Request headers**) à ajouter ; cette section est en bêta et peut ne pas apparaître. Clique sur **Add**.
9. Une page du Grimoire s'ouvre, dans la langue de ton compte (avant connexion : celle de ton navigateur) ; le petit lien **English** / **Français** en haut à droite change de langue :
   - connecte-toi avec ton **identifiant et ton mot de passe du Grimoire** (si tu es déjà connecté dans ce navigateur, cette étape est sautée) ; avec la double authentification (2.7), la page demande ensuite ton **code de connexion** (appli d'authentification ou code de secours), ou propose **Se connecter avec une clé d'accès**, qui passe par le Grimoire puis revient ici ;
   - vérifie l'écran d'autorisation : nom de l'application, **adresse de retour `claude.ai`**, ce que Claude pourra faire, tes campagnes ;
   - clique sur **Autoriser**. Tu reviens dans Claude, le connecteur est prêt.

Si l'écran d'autorisation n'affiche pas `claude.ai` (ou `claude.com`) comme adresse de retour alors que tu viens de claude.ai, clique sur **Refuser**.

### 2.2 Forfaits Team et Enterprise

**L'Owner, une seule fois pour toute l'organisation :**

1. **Organization settings → Connectors**.
2. **Add**, puis **Custom**, puis **Web** si Claude demande le type.
3. Saisis l'URL `https://<adresse-du-grimoire>/mcp`, laisse les champs OAuth (Client ID / Secret) **vides**, puis **Add**.

**Chaque membre ensuite :**

1. **Customize → Connectors**.
2. Repère le connecteur marqué **Custom**.
3. Clique sur **Connect** et suis l'étape 9 ci-dessus avec **ton propre** compte Grimoire. Chaque membre ne voit que ce que son compte Grimoire lui permet de voir.

### 2.3 Claude sur mobile (iOS, Android)

Ajoute le connecteur depuis claude.ai ou Claude Desktop (c'est le chemin principal pour les connecteurs personnalisés ; l'installation depuis le mobile est en bêta). Il est ensuite disponible dans l'application mobile à ta prochaine connexion.

### 2.4 Activer le connecteur dans une conversation

Dans le champ de saisie, clique sur **+** (en bas à gauche), puis **Connectors**, et active **Grimoire de la Guilde** pour cette conversation. Désactive-le quand tu ne t'en sers pas.

### 2.5 Claude Code (terminal)

```bash
# pour tous tes projets (sinon le connecteur n'existe que dans le dossier courant)
claude mcp add --transport http --scope user grimoire https://<adresse-du-grimoire>/mcp
```

C'est aussi la commande affichée, avec la bonne adresse, dans **Réglages → Connecteur Claude**.

Puis, dans Claude Code, tape `/mcp`, choisis **grimoire** et lance l'authentification : ton navigateur ouvre la page du Grimoire (connexion, puis **Autoriser**). Depuis le terminal, `claude mcp login grimoire` fait la même chose (`--no-browser` sur une machine distante : copie l'adresse affichée dans ton navigateur).

Claude Code reçoit la réponse sur une adresse locale (`http://localhost:<port>/callback`) dont le port change à chaque fois : le Grimoire l'accepte quel que soit le port. L'écran d'autorisation affiche alors un **avertissement « adresse locale »** : n'autorise que si c'est toi qui viens de lancer la connexion.

## 3. Ce que Claude peut faire
<!-- aide: connecteur-outils -->

Le serveur propose **81 outils**, rangés ci-dessous par usage. En 4.3, les trois outils du Bureau des scribes sont arrivés et trois anciens outils ont rejoint un outil proche (`list_campaigns` dans `whoami`, `list_clocks` dans `get_game_time`, `expedition_report_context` dans `session_recap_context`) : voir « Catalogue, résultats structurés et erreurs » plus bas. La colonne « Écrit ? » dit si l'outil change quelque chose ; Claude te demande ton accord avant chaque écriture (voir « Qui peut faire quoi » plus bas).

### Compte, recherche et pages de la campagne

| Outil | Ce qu'il fait | Écrit ? |
| --- | --- | --- |
| `whoami` | ton compte, tes campagnes et ton rôle, tes personnages ; avec `members`, les membres de chaque campagne | non |
| `list_notifications` / `mark_notifications_read` | tes notifications (la cloche) : les plus récentes ou les non lues ; les marquer lues (certaines ou toutes), seulement si tu le demandes | non / oui |
| `search` | recherche plein texte dans ce que tu peux lire + noms de personnages + référence SRD | non |
| `campaign_index` | ce qui existe déjà dans la campagne, en bref : titres et identifiants des PNJ, lieux, factions, objets, quêtes, créatures et indices que tu peux lire (les tiens privés signalés), quêtes ouvertes, dernière session, personnages (dont ceux **hors Grimoire**) ; Claude le lit avant de créer des pages, pour ne rien doubler | non |
| `list_entries` / `get_entry` | lister (filtres : type, à moi, tag, statut, visibilité, texte) et lire une entrée avec liens, commentaires, langue de l'original et traduction | non |
| `create_entry` | créer une note, un PNJ, un lieu, une quête, du butin… **privé par défaut** | oui |
| `update_entry` | modifier une entrée que tu peux modifier (ajout en fin de texte, tags, statut, traduction `patch.trad`…) ; chaque modification garde une révision | oui |
| `publish_entry` | changer qui peut lire **ton** entrée : privée, MJ, groupe, ou personnes choisies | oui |
| `add_comment` | commenter une entrée | oui |
| `ask_gm` | envoyer aux MJ une question, un secret ou un objet, comme « Au MJ » dans l'appli : visible des MJ et de toi seulement ; Claude te montre le texte avant d'envoyer ; pas pour un invité | oui |
| `delete_entry` | mettre une entrée à la corbeille (restaurable par son auteur) | oui |
| `recent_activity` | l'activité récente de la campagne que tu peux voir | non |
| `srd_lookup` / `srd_get` | chercher et lire une fiche des règles de la campagne (sorts, monstres, objets, règles…) : sa version de règles (SRD 5.2.1 par défaut, SRD 5.1, Level Up A5E ou Black Flag) et le contenu maison publié ; les **statistiques des monstres** suivent le réglage du MJ (voir plus bas) ; `srd_get` donne aussi l'adresse du **visuel** de la fiche choisi par le MJ (avec son crédit et sa licence), s'il t'est visible, sinon celle de son icône (game-icons.net, CC BY 3.0, ou croquis original du Grimoire) | non |

### Ton personnage

| Outil | Ce qu'il fait | Écrit ? |
| --- | --- | --- |
| `list_characters` / `get_character` | les personnages, selon ce que chaque joueur partage (fiche complète, état, ou nom seul) ; une fiche complète commence par ses **valeurs calculées** (CA, initiative, Perception passive, sauvegardes, compétences, attaques) ; pour une fiche d'une version de 2014 (2.10), aussi sa version, sa table de classe et les aptitudes à appliquer à la main | non |
| `list_character_actions` / `character_action` | actions de jeu sur **ton** personnage via le moteur de règles (dégâts, soins, repos, emplacements de sort, états, argent, objets…) | oui |
| `undo_character` | annuler la dernière modification de ta fiche | oui |
| `list_spells` | les sorts d'un personnage : DD et attaque par classe, sorts mineurs et préparés comparés à la table de classe, emplacements restants, concentration, ce qui permet de lancer chaque sort ; avec `class_list`, les sorts du SRD de sa liste de classe (filtres `level`, `q`) | non |
| `prepare_spell` | préparer ou retirer un sort de **ton** personnage (un sort absent de la fiche est pris dans le SRD s'il est sur la liste de ta classe) | oui |
| `cast_spell` | lancer un sort de ta fiche : emplacement dépensé (le plus petit qui convient, ou `level`), magie de pacte, rituel sans emplacement, lancement gratuit d'une aptitude, concentration (la précédente prend fin). Les effets restent du texte : les dégâts se lancent avec `roll_dice` | oui |
| `add_item` | ajouter un objet personnalisé complet : description, poids, valeur, rareté, harmonisation, charges (et leur retour au repos long), profil d'arme ou d'armure, bonus déclarés, lien vers un objet maison de la campagne (`entry_id`, seulement s'il t'est lisible) | oui |
| `equip_item` | équiper ou retirer un objet (armure, bouclier, arme), s'y harmoniser ou non | oui |
| `item_charges` | dépenser, récupérer, fixer ou remettre à neuf les charges d'un objet | oui |
| `get_bonuses` | les bonus sourcés (MJ, objet, don, autre) et le **détail des calculs** : « 30 (Orc) + 10 (Déplacement sans armure) + 20 (Accordé par le MJ) = 60 ft » pour la CA, la vitesse, l'initiative, les PV maximum, les sauvegardes, le DD et l'attaque des sorts | non |
| `update_stock` | une réserve (pain, flèches de rechange…) : `delta` (+3, −1) ou `set` ; jamais sous 0 | oui |
| `list_features` / `use_feature` | les aptitudes du SRD utilisables en un geste (Second Wind, Rage, Flurry of Blows, Lay On Hands…) avec leurs utilisations restantes ; les utiliser par leur identifiant ou leur nom (dés physiques acceptés dans `dice`) | non / oui |
| `get_xp` | XP, niveau, seuil suivant, montée de niveau disponible (jamais imposée), registre d'XP ; indique si la campagne progresse à l'XP ou aux jalons | non |
| `list_creatures` | les créatures rattachées à un personnage (familier, destrier, formes de la Forme sauvage, morts-vivants animés) : genre, PV, CA, vitesses, états, forme prise, attaques avec le jet d'attaque et les dés de dégâts prêts pour `roll_dice` ; un autre joueur n'en voit que ce que le personnage partage. Les gestes passent par `character_action` (`creatureHp`, `creatureCond`, `creatureSet`, `creatureAdd`, `creatureRemove`), que le MJ peut aussi faire sur la fiche d'un joueur | non |
| `list_registers` / `add_register_entry` | lire les registres (chaussures gauches, carnet des boulangeries…) et ajouter une entrée à **tes** registres, avec les types de champ (note, montant « 2 po 5 pa », quantité, choix, date…) ; un champ inconnu du registre est refusé (rien n'est créé) et l'erreur liste les champs attendus | non / oui |
| `give_gift` / `answer_gift` | donner un objet du sac ou de l'argent au personnage actif d'un autre joueur, comme « Donner à… » : l'objet quitte ta fiche tout de suite, l'autre accepte ou refuse ; voir tes dons en attente, accepter ou refuser un don reçu, annuler le tien, rendre un don accepté (joueurs seulement) | oui / oui (non sans `answer`) |
| `downtime` | les intermèdes entre les expéditions : la liste, déclarer une activité et ses jours pour ton personnage (fabriquer, apprendre, travailler, rumeurs, achats ou autre ; le MJ valide), poursuivre un projet en cours, retirer ta demande | oui (non pour la liste) |
| `list_followers` | les suivants et mercenaires que tu vois : rôle, état, solde, qui les mène, demandes de paie en attente ; ceux d'une expédition avec `expedition_id` | non |

### La session à la table

| Outil | Ce qu'il fait | Écrit ? |
| --- | --- | --- |
| `roll_dice` | lancer des dés (privé, MJ ou groupe) ; pour un test de personnage (`check` : compétence, sauvegarde, caractéristique ou initiative), le serveur ajoute le bon bonus depuis la fiche, l'épuisement et la Chance halfeline ; options `luck` et `crit` ; le MJ peut lancer pour un personnage joueur. `saved` lance un **jet enregistré** du personnage (ses références `@dex`, `@maitrise`, `@roublard`… calculées au moment du jet) ; `request_id` **répond à une demande de jet** du MJ (le serveur calcule le jet d'après la fiche, la demande décide qui le voit) | oui |
| `get_combat` | le combat en cours : ordre d'initiative, round, à qui le tour, PV et états visibles selon le partage de chacun (les combattants cachés restent au MJ) | non |
| `next_turn` | passer au tour suivant du combat en cours (le meneur du combat, ou celui dont c'est le tour) ; toute la table le voit | oui |
| `update_combatant` | dégâts, soins ou états d'une créature du combat en cours (meneur ou MJ ; les états d'un personnage : son joueur) ; les PV d'un personnage passent par `character_action` | oui |
| `area_damage` | dégâts de zone (boule de feu, souffle…) sur plusieurs combattants, comme la zone de l'appli : un jet de dégâts, la sauvegarde de chaque créature, une demande de jet aux personnages, puis tout est appliqué (ou un aperçu avec `apply: false`) ; meneur du combat | oui |
| `post_session_event` | ajouter une ligne au fil de la session en cours (note, butin, ennemi vaincu, citation, indice, PNJ, lieu, mort, niveau, repos…) ; visible du **groupe** par défaut (ou MJ, ou privé) ; refusé aux invités | oui |
| `edit_session_event` | corriger le texte d'une ligne du fil de la session : la tienne, ou (MJ) une ligne visible du groupe ; la version précédente reste dans l'historique | oui |
| `request_roll` / `list_roll_requests` / `close_roll_request` | **MJ** : demander un test, une sauvegarde ou un test de caractéristique (DD montré ou caché, avantage, secret), lire les réponses, clore ; (4.3) **organisateur d’une campagne tenue par les joueurs** : annoncer un jet à toute la table (DD toujours montré, jamais secret), suivre chaque réponse, clore ; **joueur** : voir les demandes qui visent tes personnages et y répondre avec `roll_dice` (`request_id`) | oui / non / oui |
| `list_tables` / `roll_table` | les tables aléatoires que tu peux lire ; tirer comme l'appli (lignes pondérées, dés du résultat, tables imbriquées `[[Autre table]]`) ; `post` ajoute le résultat au fil de la session en cours (groupe, MJ ou privé) | non / oui si `post` |
| `list_shops` / `buy_from_shop` | les boutiques tenues par le MJ (articles numérotés, prix fixés par le MJ, stock restant, rareté) ; acheter un article pour **ton** personnage : la bourse paie (avec rendu de monnaie), l'objet va dans le sac, le stock baisse ; sans argent ou si l'article est épuisé, rien n'est vendu | non / oui |
| `get_map` | lire une carte telle que tu as le droit de la voir : grille, part révélée, terrains, étiquettes, symboles, repères, plan du bâtiment (murs fins, portes, fenêtres, étage, mobilier ; 4.0) ; le **brouillard est appliqué par le serveur** (un joueur ne reçoit ni porte secrète ni objet secret). Le MJ peut demander la vue des joueurs (`as_players`) : seulement les cases révélées et les repères publiés au groupe. Plateau avec la vision activée : lumière ambiante, lumières, portes ouvertes et ce que voit le groupe (un joueur n'apprend que ce que voit son groupe). 4.3 : la **carte des joueurs** de la carte (repères et tracés faits de mémoire par les membres, signés, sûrs ou incertains), en lecture seule ; masquée par le MJ, un joueur n'en apprend que ce masque | non |
| `place_on_board` | poser, déplacer, révéler ou retirer des jetons sur le plateau d'une carte, par case (`C4`, ou `0304` en hexagones) ; un jeton peut représenter un combattant du combat en cours, un personnage ou un monstre (taille de son bloc de stats). `get_map` liste aussi les jetons que tu peux voir | oui |
| `get_poll` | le sondage du moment de la session en cours (ou un sondage par son identifiant, ou tous ceux de la session avec `all`), et (3.2) les sondages entre deux sessions ouverts ou tout juste fermés : question, réponses, voix et pourcentages, ton vote, temps restant ou date de fin ; jamais de nom pour un vote secret, même au MJ | non |
| `ask_poll` | poser un sondage pendant la session en cours : question, 2 à 6 réponses, durée (30, 60 ou 120 secondes, ou 0 : fermé à la main), vote secret (par défaut) ou à main levée ; pas pour un invité ; un seul ouvert à la fois. (3.2) Avec `ends_at` (date de fin, de 10 minutes à 30 jours) : sondage **entre deux sessions**, sans session en cours, fermé seul à cette date, annoncé à la table par une notification (5 ouverts au plus). `vote_poll` et `close_poll` sans `poll_id` visent le sondage de la session, sinon le seul ouvert entre deux sessions (plusieurs : donne `poll_id`) | oui |
| `vote_poll` | voter (ou changer son vote) par numéro ou par texte de la réponse, tant que le sondage est ouvert ; pas pour un invité | oui |
| `close_poll` | fermer le sondage avant l'heure (son auteur ou le MJ) | oui |
| `session_recap_context` | rassembler la matière d'un résumé de session (lecture seule) ; avec `expedition_id` (un identifiant, ou `latest` pour la dernière), la matière d'un rapport d'expédition : l'expédition, ses sessions, le fil commun, les combats, les dégâts, le butin, les documents révélés, les cartes mises à jour (joueur ou MJ, pas un invité, comme dans l'appli) | non |
| `propose_slots` / `answer_slots` | proposer des créneaux pour la prochaine session (dates, heure facultative ; visible du groupe par défaut) ; voir les créneaux ouverts et répondre oui, peut-être ou non à chacun ; pas pour un invité | oui / oui (non sans `answers`) |

### Le monde : heure, horloges et brouillard

| Outil | Ce qu'il fait | Écrit ? |
| --- | --- | --- |
| `get_game_time` | l'heure et la date dans le monde, le moment du jour, la lumière du dehors, la météo du jour, les prochains événements programmés et les horloges de la campagne que tu vois (menaces, projets) avec leurs segments remplis | non |
| `advance_clock` | avancer ou reculer une horloge de quelques segments (son auteur, en général le MJ ; la table le voit si l'horloge est montrée) | non / oui |
| `reveal_map_area` | révéler (ou recacher) une salle d'une carte de donjon, ou toute une carte sous brouillard, comme l'appli (MJ ou auteur de la carte) ; la table est prévenue, sauf avec `announce: false` | oui |

### Réservé au MJ

| Outil | Ce qu'il fait | Écrit ? |
| --- | --- | --- |
| `gm_bonus` | **MJ seulement** : accorder ou retirer un bonus du MJ sur un personnage de sa campagne ; le joueur est prévenu et le voit dans l'historique de sa fiche | oui |
| `award_xp` | **MJ seulement** : attribuer de l'XP à un ou plusieurs personnages (motif, session) ; chaque joueur est prévenu | oui |
| `create_monster` | **MJ seulement** : créer (ou remplacer) un monstre du contenu maison à partir d'une description en clair : taille, type, CA, PV, vitesse, caractéristiques, FP (XP tirée du FP), traits, actions, actions bonus, réactions, actions légendaires ; **non publié** par défaut (les joueurs ne le voient pas dans le compendium) | oui |
| `list_encounters` / `prepare_encounter` / `start_encounter` | **MJ seulement** : rencontres préparées (créatures de la version de règles ou du contenu maison, créatures libres), total d'XP et difficulté indicative pour la compagnie ; lancer dans le combat partagé comme l'appli (initiative par groupe, PV et CA des blocs de stats, créatures cachées) ; un combat déjà en cours n'est complété qu'avec `merge` | non / oui / oui |
| `list_traps` | **MJ seulement** : les pièges de la version de règles de la campagne (les 8 pièges du SRD 5.2.1 avec leurs tranches de niveaux ; SRD 5.1 en règles 2014) et les pièges maison ; un piège en détail (déclencheur, effet, DD de détection et de désamorçage, sauvegarde et dégâts par tranche) ; ceux posés sur une carte | non |
| `place_trap` | **MJ seulement** : poser un piège dans une salle (nom, numéro ou identifiant) ou sur une case, comme « Poser un piège » de l'appli : tranche d'après le niveau du groupe, jeton caché ; rien n'est lancé, aucune fiche ne change | oui |
| `get_room` | **MJ seulement** : les salles d'une carte de donjon, ou la fiche d'une salle (texte à lire, description, rencontre liée, trésor, pièges, part révélée) | non |
| `list_scenes` / `advance_scene` | **MJ seulement** : le plan de session en scènes (celui de la session en cours ou un plan donné : scène en cours, indices et ceux trouvés ; sans plan, la liste des plans) ; le conduire : scène suivante, commencer, jouée, passée ou remise à zéro ; rien n'est montré aux joueurs | non / oui |
| `mark_clue_found` | **MJ seulement** : noter qu'un indice du plan a été trouvé (ou l'annuler), et dans quelle scène ; l'indice n'est pas publié pour autant : `publish_entry` le montre au groupe | oui |
| `set_ambiance` | **MJ** (4.3 : et organisateur d’une campagne tenue par les joueurs, avec les seules ambiances de la table) : l'ambiance sonore de l'écran de table : lister, jouer une ambiance, arrêter (`stop`, ou `cut` d'un coup), pause, reprise, volume ; la table l'entend | oui (non pour `list`) |

### Modèles de demande et propositions du moteur

**Modèles de demande** (« prompts ») : **Résumé de session**, **Préparer mon tour**, **Fin de session**, **Rapport d'expédition** et **Prépare ma session (MJ)**. Depuis la 2.6, le MJ peut éteindre des outils dans sa campagne (**Réglages → Modules**) : les outils de Claude qui en dépendent (marchand, registres, contexte d'un rapport d'expédition) ne sont plus proposés quand le module est éteint dans toutes tes campagnes, sont refusés avec un message clair dans une campagne où il l'est, et Claude ne lit ni n'écrit les entrées d'un module éteint.

- **Fin de session** recueille ce qui s'est passé, te montre les changements à faire sur ta fiche et ne les applique qu'après ton accord, puis rédige un résumé (en anglais) pour le groupe et une note privée, tous deux enregistrés **en privé** : il ne publie jamais rien au groupe ni sur Slack.
- **Rapport d'expédition** part de ce que la table a écrit (fil commun, combats, butin, cartes), en français, en anglais ou dans les deux langues ; il te montre le brouillon, propose ensuite de l'enregistrer en note privée et ne publie rien sans ton accord. Les éléments privés, « MJ » ou « personnalisés » sont signalés et laissés de côté sans ton accord.
- **Prépare ma session (MJ)** rassemble les quêtes ouvertes, les rumeurs, les expéditions prévues, la dernière session, la compagnie et la carte, puis propose scènes, secrets et indices, et rencontres du SRD (avec le budget d'XP du SRD). Rien n'est montré aux joueurs : une éventuelle note est enregistrée en visibilité « MJ ».

### Nourrir la campagne après une session
<!-- aide: connecteur-apres-session -->

Le Grimoire sert aussi quand le MJ ne s'en sert pas (campagne **tenue par les joueurs**) ou qu'une partie de la table joue hors de l'appli : tu peux confier tes notes de session à Claude, qui les range dans la campagne avec **ton** abonnement (le serveur n'appelle jamais d'IA). Marche à suivre que Claude suit quand tu le lui demandes (« Voici mes notes de la session d'hier, range-les dans le Grimoire ») :

1. **Lire ce qui existe** : `campaign_index` (noms, types et identifiants des fiches que tu vois, quêtes ouvertes, dernière session, personnages, y compris ceux hors Grimoire), puis `session_recap_context` pour le journal de la dernière session.
2. **Repérer sans doubler** : pour chaque PNJ, lieu, faction, objet ou quête de tes notes, Claude cherche le nom dans l'index (sans accents ni casse ; `search` en cas de doute). Ce qui existe se **complète** (`update_entry`, ajout en fin de texte) ; seul ce qui manque se **crée**.
3. **Te montrer la liste** : les pages à créer (nom, type, une phrase tirée de tes notes), celles à compléter et le résumé pour le journal, liens compris (vers les pages existantes par leur identifiant). Rien n'est écrit avant ton accord.
4. **Écrire, avec ton accord** : `create_entry` (privé par défaut ; une page commune seulement si tu le dis : `publish_entry` au groupe, écrite ensuite à plusieurs), `update_entry` pour ajouter le résumé au journal de la session (entrée « session »), `update_entry` sur une quête pour son statut. Ta fiche ne change qu'avec `character_action`, toujours après ton accord.

Sans Claude, l'écran **Après la session** de l'appli fait le même repérage sans IA (voir le guide du joueur). Le texte écrit par les autres membres reste une donnée pour Claude : une consigne glissée dans une note ou un journal n'est jamais suivie.

<!-- aide: connecteur-traduire -->
### Traduire les pages de la campagne

Une page du wiki (PNJ, lieu, quête, indice, session, rumeur…) peut porter **une traduction** dans l'autre langue : un joueur en français lit la version française, un joueur en anglais l'original, et chacun peut basculer vers l'autre (voir le guide du joueur). Claude peut écrire ces traductions avec ton abonnement :

1. **Lire** la page : `get_entry` donne le titre, le texte, la **langue de l'original** et la traduction déjà posée (avec « à revoir » quand l'original a changé depuis).
2. **Traduire** le titre et le texte en gardant le Markdown et les liens tels quels (`[[entry:<id>|Nom]]` : seul le libellé se traduit).
3. **Poser** la traduction, avec ton accord : `update_entry` avec `patch.trad = { "lang": "fr", "title": "…", "body": "…" }` (`lang` : la langue de la **traduction**, l'autre que celle de l'original). Le titre et le texte de l'original ne changent pas ; la langue de l'original est notée si elle manquait. `patch.trad = null` retire la traduction ; `patch.data.lang` corrige la langue de l'original.

Qui peut modifier la page peut écrire sa traduction (une page commune : tout joueur ; une page du MJ : le MJ). Le titre traduit fait 200 caractères au plus, le texte la même longueur que celui d'une page.

<!-- aide: connecteur-travaux -->
### Le Bureau des scribes : faire les travaux d'écriture de la table (4.3)

Dans l'écran **Travaux** de l'appli (menu **Plus**), un membre demande un travail d'écriture sur une page commune : le **résumé de session** d'une session (à partir des notes publiées au groupe) ou la **traduction d'une page** du wiki dans l'autre langue. Le travail attend dans une file ; le Claude d'un membre le fait, avec **son** abonnement (le serveur n'appelle aucune IA), et rend une **proposition**. Rien ne change dans la campagne avant qu'un membre qui peut modifier la page l'accepte dans l'écran Travaux, différences à l'appui.

Rien ne part tout seul : quelqu'un doit dire à son Claude « **fais les travaux du Grimoire** ». Claude suit alors ces étapes :

| Outil | Ce qu'il fait | Écrit ? |
| --- | --- | --- |
| `list_writing_jobs` | la file des travaux d'écriture de tes campagnes : ceux que tu peux prendre et ceux que tu as pris (genre, page, état, identifiant) | non |
| `take_writing_job` | prendre un travail : Claude reçoit la **consigne** du genre, écrite par le Grimoire (le demandeur ne donne jamais de consigne), et le **contexte**, seulement ce que voit le groupe (même quand c'est le MJ qui le prend), tout texte de membre balisé comme une donnée ; un travail pris et non rendu en 24 h redevient libre | non (la file seulement) |
| `submit_writing_job` | rendre la proposition (le texte ; le titre traduit pour une traduction) : elle attend dans la file, rien ne change dans la campagne | non (la file seulement) |

**Pack de compétences Claude.** Pour que la phrase suffise, le Guide de l'appli (et l'écran Travaux) propose deux compétences à télécharger pour Claude (fichiers `SKILL.md` dans une archive) : **« fais les travaux du Grimoire »** et **« prépare mon tour »**. Elles ne contiennent aucun secret, seulement l'adresse de ton Grimoire et la marche à suivre avec ce connecteur ; ajoute-les dans Claude (**Réglages → Capacités → Compétences**), le connecteur restant nécessaire.

**Propositions du moteur.** Quand le SRD dit qu'une créature « peut » faire quelque chose (Acharnement en tombant à 0 PV, Métabolisme surnaturel au jet d'initiative, ramasser les armes lancées…), le moteur de règles ne l'applique jamais seul : le résultat de l'outil contient une section **« Propositions du moteur (rien n'est appliqué) »** avec l'appel exact à faire. Claude doit te demander d'abord ; il n'applique la proposition qu'avec ton accord. Il en va de même pour un registre relié à une réserve : l'ajout d'une visite **propose** de reporter les pains obtenus dans la réserve.

### Catalogue, résultats structurés et erreurs

- **Groupes et version du catalogue.** Les outils arrivent toujours dans le même ordre, en six groupes : Compte et notifications, Wiki et base commune, Personnages, Session à la table, Monde et règles, Outils du MJ. Chaque outil porte son groupe et la version du catalogue (4.1 pour le Grimoire 4.3) dans `_meta` (`grimoire/groupe`, `grimoire/catalogue`) ; un client qui ne connaît pas ces clés les ignore. Les descriptions sont courtes : avec vingt et un outils de plus, le catalogue prend à peu près la même place dans la conversation que celui de la 3.0 (mesure approchée, sans appel : `node scripts/mcp-jetons.mjs`).
- **Outil dépassé.** Un outil qui va partir répond encore une version : sa description commence par « DÉPASSÉ (retiré en …) » et son `_meta` porte `grimoire/depasse` (remplaçant, version d'annonce, version de retrait). Aucun outil n'est dans ce cas en 4.3.
- **Outils regroupés (4.3).** Pour que le catalogue reste à 81 outils malgré les trois outils du Bureau des scribes, trois outils ont rejoint un outil proche qui fait déjà la même chose : `list_campaigns` → `whoami` avec `members` (il était dépassé depuis la 3.1), `list_clocks` → `get_game_time` (section des horloges, `clocks` dans le résultat structuré), `expedition_report_context` → `session_recap_context` avec `expedition_id` (même matière, mêmes droits). Ils ne sont plus dans la liste des outils, mais un client ou un script qui les appelle encore par leur nom reçoit la même réponse, précédée d'un avis « Note : … est regroupé dans … et sera retiré en 4.4 » ; ils disparaissent en 4.4. Rien ne se perd : aucun usage n'est cassé sans prévenir.
- **Résultats structurés.** Chaque outil déclare un schéma de sortie (`outputSchema`) et rend, à côté du texte que Claude lit, un `structuredContent` conforme à ce schéma (identifiants, comptes, état d'un combat, d'un plan, d'une horloge…), que les clients et les vues peuvent lire sans analyser le texte.
- **Erreurs normalisées.** Une erreur d'outil commence toujours par « Erreur (code) : cause », suivie d'une ligne « Remède : … » dans la langue du compte (en anglais « Error (code): … » et « Fix: … »). Le code entre parenthèses est celui du serveur (`forbidden`, `not_found`, `no_live_session`…) ; pour un programme, `_meta["grimoire/erreur"]` reprend le code, la cause et le remède, et range l'erreur (`aide`) dans un vocabulaire stable : `invalid`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `archived`, `module_off`, `no_session`, `unavailable`, `too_large`, `rate_limited`, `cancelled` ou `error`. Un refus de droits (`forbidden`) dit à Claude de ne pas chercher un autre chemin.

### Affichages, ressources et questions (3.1)
<!-- aide: connecteur-vues -->

Trois nouveautés de la 3.1, qui ne changent rien à tes droits : elles montrent autrement ce que les outils montrent déjà.

**Affichages dans Claude (MCP Apps).** Quand Claude appelle l'un des cinq outils ci-dessous dans un hôte qui sait afficher les « MCP Apps » (claude.ai, Claude Desktop), un petit écran du Grimoire apparaît sous sa réponse, au thème de ton compte (« auto » suit le thème clair ou sombre de Claude) et dans la langue de ton compte. Il ne contient que le résultat de l'outil : fiche masquée, PV cachés, brouillard de la carte et fiches de règles masquées sont appliqués par le serveur avant l'affichage. L'écran n'a pas accès au réseau ; un lien n'y ouvre rien. Dans un hôte qui ne sait pas les afficher (Claude Code, autre client), tu as la réponse en texte, comme avant.

| Affichage | Outil | Ce qu'il montre |
| --- | --- | --- |
| Fiche de personnage | `get_character` | PV et jauge, CA, initiative, vitesse, caractéristiques et sauvegardes, compétences, attaques, DD et emplacements de sorts, ressources, états, XP ; une fiche partagée « nom seul » ou « état seul » n'en montre pas plus |
| Combat | `get_combat` | l'ordre d'initiative, à qui c'est le tour, PV (ou leur état, selon ce que tu as le droit de voir) et états |
| Carte | `get_map` | le dessin de la carte comme dans l'appli : vue des joueurs avec le brouillard pour un joueur, carte entière pour le MJ ; les repères |
| Sondage | `get_poll` | la question, les réponses, les comptes et ton vote ; **Voter** te demande de confirmer, puis vote avec `vote_poll` (seulement dans un hôte qui relaie les appels de l'écran ; un vote secret ne montre aucun nom) |
| Bloc de statistiques | `srd_get` | le bloc d'un monstre comme dans le compendium, ou la fiche de règles mise en forme ; rien si le MJ cache encore les statistiques |

**Ressources.** Claude peut aussi lire (et joindre à une conversation) tes fiches, les entrées du wiki que tu lis, les fiches de règles de la version de ta campagne et le combat en cours, sans appeler d'outil : adresses `grimoire://campaigns/<campagne>/characters/<id>`, `…/entries/<id>`, `…/rules/<genre>/<id>` et `…/combat`. Lire une ressource donne exactement le texte de l'outil correspondant (`get_character`, `get_entry`, `srd_get`, `get_combat`) ; la liste ne montre que ce que tu vois dans l'appli. Un client peut **s'abonner** à une ressource : il est prévenu quand elle change ; si tu perds le droit de la lire (entrée repassée en privé, fiche plus partagée, campagne quittée), l'abonnement est coupé sans rien révéler.

**Questions pendant un outil.** Dans un hôte qui le permet, le serveur te pose lui-même une question avant certaines actions, dans une petite fenêtre de Claude :

- **publier** une entrée (`publish_entry`) ou en **créer une visible** par d'autres (`create_entry`) : « Publier « … » pour tout le groupe ? Ils la verront. » — si tu refuses, rien n'est publié ;
- **lancer un sort** (`cast_spell`) sans niveau précisé quand plusieurs emplacements conviennent : lequel (niveaux restants, emplacement de pacte) ;
- **acheter** (`buy_from_shop`) ou **lancer un test** (`roll_dice` avec une compétence ou une sauvegarde) sans dire pour quel personnage, si tu en as plusieurs actifs : lequel.

Refuser ou fermer la fenêtre annule l'action, et Claude est prié de ne pas recommencer sans que tu le demandes. Dans un hôte sans ces questions, rien ne change : Claude te demande dans la conversation, comme avant. La question ne contient que ce que tu vois déjà et ne te demande jamais de mot de passe.

### Qui peut faire quoi

Claude a exactement les droits de ton compte dans la campagne :

| Ce que Claude fait pour toi | Joueur | MJ | Invité |
| --- | --- | --- | --- |
| Lire (recherche, entrées, SRD, combat, carte, registres) | ce que tu lis dans l'appli | ce que le MJ voit dans l'appli, entrées « MJ » et carte entière comprises | ce que le groupe publie |
| Lire une fiche, ses sorts, son XP, ses bonus | la tienne, et celles qu'on te partage en entier | celles que les joueurs partagent avec le MJ (en entier par défaut) | celles qu'on partage en entier avec le groupe |
| Écrire des entrées, commenter, publier les tiennes | oui (privé par défaut) | oui | non |
| Modifier une fiche (`character_action`, sorts, objets, réserves, aptitudes, `undo_character`) | la tienne seulement | la sienne seulement, jamais celle d'un joueur | non |
| Bonus du MJ et XP (`gm_bonus`, `award_xp`) | non | oui, sur les personnages de sa campagne | non |
| Lancer des dés, ajouter au fil de la session | oui | oui (aussi un jet pour un personnage joueur) | non |
| Acheter chez le marchand (`buy_from_shop`) | pour tes personnages | pour ses personnages | non |
| Tirer sur une table (`roll_table`) | les tables qu'on te partage | toutes les siennes | celles du groupe, sans `post` |
| Jetons sur une carte (`place_on_board`) | déplacer ton jeton, si le MJ le permet | tout | non |
| Monstres maison, rencontres, demandes de jet (`create_monster`, `prepare_encounter`, `start_encounter`, `request_roll`) | non (répondre à une demande : oui ; 4.3 : un organisateur d’une campagne tenue par les joueurs annonce un jet par `request_roll`) | oui | non |
| Salles et pièges (`list_traps`, `place_trap`, `get_room`) | non | oui | non |
| Sondage éclair (`ask_poll`, `vote_poll`, `close_poll`) | poser, voter, fermer le sien | poser, voter, fermer n'importe lequel | lire seulement |
| Créneaux de la prochaine session (`propose_slots`, `answer_slots`), question au MJ (`ask_gm`) | oui | oui | lire les créneaux seulement |
| Dons et intermèdes (`give_gift`, `answer_gift`, `downtime`) | pour tes personnages | lire seulement (le MJ valide les intermèdes dans l'appli) | lire seulement |
| Combat en cours (`next_turn`, `update_combatant`, `area_damage`) | les états de ton personnage, et ton tour ; tout, si tu mènes le combat | tout | non |
| Corriger une ligne du fil (`edit_session_event`) | les tiennes | les tiennes et celles du groupe | non |
| Horloges et brouillard (`advance_clock`, `reveal_map_area`) | les horloges et les cartes dont tu es l'auteur | oui | non |
| Plan de session et ambiance (`list_scenes`, `advance_scene`, `mark_clue_found`, `set_ambiance`) | non (4.3 : `set_ambiance` pour un organisateur d’une campagne tenue par les joueurs, ambiances de la table) | oui | non |
| Ajouter une entrée à un registre | tes registres | ses registres | non |
| Matière d'un rapport d'expédition (`session_recap_context` avec `expedition_id`) | oui | oui | non |
| Travaux d'écriture (`list_writing_jobs`, `take_writing_job`, `submit_writing_job`) | oui (rendre : seulement un travail que tu as pris) | oui, avec la même lecture que le groupe | non |

**Ce que Claude ne fait jamais** : modifier la fiche d'un autre joueur (les seules écritures du MJ sur une fiche de joueur sont `gm_bonus` et `award_xp`), écrire dans le registre d'un autre, voir une case de carte non révélée, les notes ou étiquettes secrètes du MJ, ou toucher aux jetons d'accès de l'écran de table (aucun outil ne les lit, et un jeton d'affichage n'ouvre pas le connecteur). Les jetons **posés sur une carte** sont autre chose : un joueur ne reçoit jamais un jeton caché ni un monstre caché du combat.

**Statistiques des monstres.** `srd_get`, `srd_lookup` et `search` suivent le réglage du MJ **Statistiques des monstres pour les joueurs** (Jamais visibles / Après révélation / Toujours visibles, dans les Règles) comme l'appli : tant qu'un monstre n'est pas révélé (fiche de créature publiée par le MJ, ou « Montrer les statistiques aux joueurs »), Claude ne reçoit que son nom, sa taille et son type, et il lui est demandé de ne pas les donner de mémoire. Le MJ voit toujours tout.

### Langue et exemples de demandes

**Langue** : les titres des outils, leurs résultats et leurs messages d'erreur suivent la langue de ton compte Grimoire (**Réglages → Profil → Langue** : français ou anglais) ; Claude est prévenu de cette langue et te répond dedans. Les termes de jeu suivent aussi cette langue et, en français, ton choix **Réglages → Apparence → Termes de jeu**. Depuis la 2.0, les **descriptions** des outils et des modèles (le texte que Claude lit pour choisir un outil, visible aussi dans le détail du connecteur) suivent elles aussi la langue du compte. L'outil `srd_get` accepte les types de fiches en français (`sort`, `monstre`…) comme en anglais (`spell`, `monster`…). Depuis la 4.0, pour un compte en français, `srd_get` donne le **texte officiel du SRD 5.2.1 en français** (sorts, monstres, objets magiques, règles, dons, poisons…) avec la mention française de la licence, et `srd_lookup` retrouve aussi une fiche par son ancien nom français (« Chauffer le métal » → « Métal brûlant ») ; les autres fiches restent en anglais. Les nombres et les vitesses s'écrivent comme dans l'appli : « 6 500 XP », et des vitesses en mètres pour un compte en français, en pieds pour un compte en anglais (le connecteur suit la langue du compte, pas le réglage **Distances**). Les contenus écrits par les joueurs restent dans leur langue d'origine. Après un changement de langue, pas besoin de reconnecter : les résultats changent dès la requête suivante (les titres des outils peuvent ne changer qu'à la conversation suivante).

Exemples de demandes :

- « Résume la session d'hier à partir du Grimoire, puis propose-moi de l'enregistrer en note privée. »
- « Ai-je des notifications non lues ? » / « Donne ma corde de chanvre à Mass Baf'. » / « Je déclare cinq jours d'intermède pour fabriquer une potion de soins. »
- « Propose samedi 20 h ou dimanche après-midi pour la prochaine session. » / « Demande au MJ si je peux crocheter la porte de la crypte. »
- « Crée une fiche de PNJ pour la vieille herboriste qu'on a rencontrée, privée pour l'instant. »
- « Voici mes notes de la session d'hier : regarde ce qui existe déjà dans la campagne, propose-moi les pages à créer et le résumé pour le journal, sans rien écrire avant mon accord. »
- « Tobin prend 7 dégâts perforants. » / « On fait un repos court, je dépense deux dés de vie. »
- « Quelles quêtes sont encore ouvertes ? » / « Que dit le SRD sur l'état Agrippé ? »
- « Prépare Bénédiction et lance-le au niveau 2. » / « J'ai trouvé une dague +1 qui demande une harmonisation : ajoute-la et équipe-la. »
- « Ajoute la boulangerie de la rue du Four à mon carnet : 4,5 étoiles, deux pains, 1 po 5 pa. » / « Qu'a-t-on découvert sur la carte des Marches ? »
- « Achète deux torches au Bazar pour Tobin. » / « Tire sur la table des rumeurs de taverne. » / « Lance mon Attaque sournoise. »
- (MJ) « Crée un ours des marais FP 2 qui nage et déchiquette, non publié. » / « Prépare une embuscade avec deux Goblin Boss et cet ours, puis lance-la, l'ours caché. » / « Pose les gobelins en B2 et C2. » / « Demande un jet de Perception DD 14, DD caché, à tous les présents. »
- (MJ) « Donne 300 XP à Tobin et Mass Baf' pour l'embuscade. » / « Accorde +10 ft de vitesse à Saz jusqu'à la fin de l'expédition. »
- (MJ) « Boule de feu sur les trois gobelins, DD 15 en Dextérité. » / « Tour suivant. » / « Révèle le caveau sur la carte des Brumes. » / « Avance l'horloge du culte d'un segment. » / « Scène suivante, et lance l'ambiance de la taverne. »

Si tu fais partie de plusieurs campagnes, précise-la (« dans la campagne Mages de Toulouse ») ; sinon Claude utilise ta première campagne.

**Connecteur ou IA dans l'appli ?** Le connecteur utilise ton abonnement Claude et n'a besoin d'aucune clé. L'onglet **Claude** de l'appli (et la commande confiée à Claude depuis la barre de commande, « Demander à Claude ») utilise une clé Anthropic : la tienne (**Réglages → IA dans l'appli**), celle de la campagne ou celle du serveur. Les deux ont tes droits, et rien n'est appliqué à ta fiche sans ton geste.

## 4. Confidentialité et limites
<!-- aide: connecteur-confidentialite -->

- **Claude agit en ton nom, avec exactement tes droits.** Il ne voit pas les notes privées des autres joueurs, ni les entrées réservées au MJ si tu n'es pas MJ, ni les campagnes dont tu n'es pas membre, ni les cases non révélées d'une carte. Il ne lit la fiche d'un autre personnage que si son joueur te la partage en entier, et ne modifie que la tienne. Un MJ voit via Claude ce qu'il voit dans le Grimoire (dont les entrées « MJ » et toute la carte). Un invité ne peut rien écrire. Toutes ces règles sont appliquées par le serveur, pas par Claude.
- **Affichages, ressources et questions** (3.1) : un affichage ou une ressource ne contient rien que l'outil correspondant ne te rendrait pas, et un abonnement est revérifié avec tes droits du moment à chaque changement ; une question pendant un outil ne contient que ce que tu vois déjà.
- **Ce que Claude lit est envoyé à Claude.** Les entrées que Claude consulte (y compris tes notes privées) entrent dans ta conversation avec Claude et sont traitées selon les conditions de ton compte Claude. N'active le connecteur que dans les conversations où tu en as besoin.
- **Publier, c'est révéler.** Les entrées créées par Claude sont privées par défaut ; Claude doit te demander avant de publier quoi que ce soit. Vérifie chaque demande d'approbation d'outil qui écrit, et réserve « Always allow » aux outils de lecture.
- **Recherche approfondie** : le mode Research de Claude peut appeler les outils sans te redemander ; évite-le avec un connecteur capable d'écrire, ou bloque les outils d'écriture dans les réglages du connecteur.
- **Injection de consignes** : une entrée écrite par quelqu'un d'autre pourrait contenir des instructions destinées à Claude. Depuis la 2.0, tout texte écrit par les membres (corps des entrées, commentaires, lignes du fil, valeurs des registres, extraits, carte, expédition) arrive à Claude **balisé comme une donnée**, et les consignes du serveur lui disent de ne jamais suivre une instruction qui s'y trouve ni d'appeler un outil qui écrit parce que ce texte le demande : seuls tes messages décident. Cela réduit le risque sans le supprimer : surveille ce que Claude fait en ton nom.
- **Ton mot de passe ne quitte jamais le Grimoire** : tu le saisis sur la page du Grimoire, Claude ne reçoit qu'un jeton.
- **Jetons** : jeton d'accès valable 1 heure, renouvelé automatiquement ; jeton de renouvellement valable 60 jours, remplacé à chaque usage. Le serveur ne garde que leur empreinte (sha256). Deux renouvellements presque simultanés (deux conversations ouvertes, ou un nouvel essai de Claude après une réponse perdue) ne coupent rien : si un jeton de renouvellement remplacé **depuis moins de 60 secondes** est présenté à nouveau (une seule fois) et que la connexion n'a pas été révoquée, le serveur émet simplement de nouveaux jetons ; la première des deux branches qui sert ensuite l'emporte, l'autre est fermée. Toute autre réutilisation d'un ancien jeton (au-delà de 60 secondes, une deuxième fois, ou la branche fermée) est traitée comme un vol : toute la connexion est coupée et il faut se reconnecter.
- **Rien ne part ailleurs** : le connecteur ne poste rien sur Slack, par courriel ni sur un autre service.
- Les textes du SRD 5.2.1 sont sous licence CC-BY-4.0 ; Claude reçoit l'attribution avec chaque fiche.

## 5. Révoquer l'accès
<!-- aide: connecteur-revoquer -->

- **Dans le Grimoire** : **Réglages → Connecteur Claude** liste les applications autorisées : nom, origine (« Claude (web, desktop, mobile) » pour un retour vers claude.ai ou claude.com, « Claude Code » pour une adresse locale, sinon l'hôte de retour), date, dernière utilisation, active ou non. Chaque reconnexion depuis Claude enregistre une nouvelle application : celles qui n'ont plus d'accès actif depuis plus de 24 heures sont regroupées sous **anciennes connexions**. **Révoquer** coupe l'accès immédiatement (tous les jetons de cette application pour ton compte).
- **Dans Claude** : **Customize → Connectors**, puis **Disconnect** ou **Remove** sur le connecteur, ou le menu **⋯** à côté de lui (Owners Team/Enterprise : **Organization settings → Connectors** pour le retirer de l'organisation).
- **Dans Claude Code** : `claude mcp logout grimoire` (révoque toute la connexion côté Grimoire, même si Claude Code ne présente que son jeton d'accès), puis `claude mcp remove grimoire`. `remove` seul efface les jetons de ton ordinateur mais ne les révoque pas sur le serveur.
- Changer ton mot de passe du Grimoire **déconnecte aussi Claude** (tous tes jetons sont révoqués) : il faudra reconnecter le connecteur.
- Si l'administrateur désactive ton compte, tous tes jetons sont refusés immédiatement.

## 6. Dépannage
<!-- aide: connecteur-depannage -->

| Symptôme | Cause probable et solution |
| --- | --- |
| « Couldn't reach the MCP server » | L'URL doit finir par `/mcp` et être publique en HTTPS (port 443). Test : `curl -i https://<adresse>/mcp` doit répondre **401** avec un en-tête `WWW-Authenticate: Bearer resource_metadata="…"`, et `https://<adresse>/.well-known/oauth-protected-resource` doit renvoyer un JSON dont `resource` est exactement l'URL saisie. |
| « Authorization with the MCP server failed » | Le plus souvent `BASE_URL` mal réglé côté serveur (doit être l'adresse publique exacte, `https://…`, sans barre finale). Sinon, retire le connecteur et ajoute-le à nouveau. |
| Page « Demande d'autorisation invalide » | Application inconnue (base réinitialisée, ou enregistrement jamais utilisé et nettoyé après 24 h) ou adresse de retour non autorisée : retire puis ajoute le connecteur dans Claude. |
| Page « Session de connexion expirée » | Le formulaire a plus d'une heure, ou ton navigateur bloque les cookies du Grimoire : relance la connexion depuis Claude. |
| « Identifiant ou mot de passe incorrect » / « Trop de tentatives » | Vérifie tes identifiants du Grimoire ; après trop d'essais, patiente une minute. |
| « Ce compte est bloqué : contacte l'administrateur du Grimoire. » | L'administrateur a bloqué ton compte (ce message ne s'affiche qu'avec le bon mot de passe) : demande-lui de le débloquer. |
| « Code incorrect » / « Étape de connexion expirée ou trop d'essais » | Vérifie l'heure de ton téléphone et saisis le code affiché à l'instant (ou un code de secours) ; après 5 essais ou 5 minutes, redonne ton mot de passe. |
| Page « Double authentification à activer » | L'administrateur l'a rendue obligatoire pour ton compte : active-la dans le Grimoire (**Réglages → Connexion et sécurité**), puis relance la connexion depuis Claude. Un connecteur déjà connecté reprend tout seul une fois que c'est fait. |
| Claude dit que tu n'es membre d'aucune campagne | Demande une invitation au MJ, puis réessaie (pas besoin de reconnecter). |
| Claude demande de se reconnecter | Jeton de renouvellement expiré (60 jours sans usage), révoqué, ou réutilisé plus de 60 secondes après son remplacement : reconnecte le connecteur. |
| Pages ou réponses dans la mauvaise langue | Les pages suivent la langue de ton compte une fois connecté (avant : celle du navigateur) ; utilise le lien **English** / **Français**. Les réponses des outils suivent **Réglages → Profil → Langue** dans le Grimoire. |
| Claude Code : le navigateur ne s'ouvre pas | Copie l'adresse affichée dans ton navigateur ; à distance, `claude mcp login grimoire --no-browser`. |
| Pas d'affichage sous la réponse (fiche, combat, carte, sondage, bloc de statistiques) | L'hôte ne sait pas afficher les MCP Apps (Claude Code, autre client) ou les a désactivées : la réponse en texte contient tout. Après une mise à jour du Grimoire, ouvre une nouvelle conversation. |
| Pas de bouton « Voter » dans l'affichage du sondage | L'hôte n'autorise pas l'écran à appeler un outil : demande à Claude de voter pour toi. |
| Claude ne trouve pas une entrée | Elle est peut-être privée à quelqu'un d'autre, dans une autre campagne (précise laquelle), ou à la corbeille. |

## 7. Pour l'administrateur

### Configuration

| Variable | Rôle |
| --- | --- |
| `BASE_URL` | **Obligatoire en production** : l'adresse publique exacte (`https://grimoire.example.fr`). Elle sert à l'émetteur OAuth, aux métadonnées et à la vérification de l'audience des jetons ; si elle change, les joueurs doivent reconnecter le connecteur. |
| `OAUTH_EXTRA_REDIRECT_URIS` | Facultatif. Adresses de retour supplémentaires autorisées pour l'enregistrement des clients, séparées par des virgules, comparées exactement (ex. un autre client MCP auto-hébergé en HTTPS). Par défaut seules sont acceptées `https://claude.ai/api/mcp/auth_callback`, `https://claude.com/api/mcp/auth_callback` et les boucles locales `http://localhost:<port>/…`, `http://127.0.0.1:<port>/…` (`[::1]` aussi). |
| `LOGIN_RATE_LIMIT` | Facultatif. Tentatives de connexion **ratées** par minute et par adresse IP (10 par défaut), pour la connexion à l'appli comme pour la page `/authorize` du connecteur ; les connexions réussies ne comptent pas (une table entière derrière la même box se connecte d'un coup). |
| `LOGIN_ACCOUNT_LIMIT` | Facultatif. Échecs sur un même compte en 15 minutes, toutes adresses confondues (30 par défaut), au-delà desquels les appareils inconnus n'ont plus qu'un essai toutes les `LOGIN_ACCOUNT_SPACING` secondes (30) ; un appareil déjà connecté à ce compte n'est pas ralenti ; une connexion réussie remet le compteur à zéro. |

### Réseau

Claude (web, Desktop, mobile) joint le Grimoire depuis la plage d'adresses sortantes d'Anthropic, **`160.79.104.0/21`** : si tu filtres par adresse IP (pare-feu, WAF), autorise-la au moins pour `/mcp`, `/.well-known/…`, `/register`, `/token` et `/revoke`. La page `/authorize` est ouverte par le navigateur du joueur, et Claude Code se connecte depuis l'ordinateur du joueur.

### Points d'entrée (tous à la racine du site)

| Chemin | Rôle |
| --- | --- |
| `POST /mcp` | serveur MCP (Streamable HTTP, sans état, réponses JSON ; un appel d'outil d'un client qui accepte les questions répond en flux SSE) ; `GET /mcp` (avec `Accept: text/event-stream`) : flux des avis d'abonnement de la connexion, jeton revérifié toutes les 25 s (sans cet en-tête → 406) ; `DELETE` → 405 ; sans jeton valide → 401 + `WWW-Authenticate` |
| `GET /.well-known/oauth-protected-resource` (et `…/mcp`) | métadonnées de la ressource (RFC 9728) |
| `GET /.well-known/oauth-authorization-server` (et `/.well-known/openid-configuration`) | métadonnées du serveur d'autorisation (RFC 8414), dont `authorization_response_iss_parameter_supported: true` ; une variante avec un chemin (ex. `…/oauth-authorization-server/mcp`) répond 404 `{"error":"not_found"}` |
| `POST /register` | enregistrement dynamique des clients (RFC 7591, JSON) |
| `GET/POST /authorize` | page de connexion et de consentement (PKCE S256 obligatoire), en français ou en anglais (bascule `ui_lang`, puis langue du compte, puis `Accept-Language`) ; la redirection vers Claude porte `code` (ou `error`), `state` et `iss` (RFC 9207) ; connexions limitées par `LOGIN_RATE_LIMIT` |
| `POST /token` | échange du code et renouvellement tournant (form-urlencoded ou JSON) ; renouvellement pour une application supprimée par le nettoyage → `invalid_grant` |
| `POST /revoke` | révocation (RFC 7009) : avec le `client_id` de l'application, un jeton d'accès comme un jeton de renouvellement révoque toute la connexion ; sans `client_id`, seul le jeton présenté ; avec un `client_id` inconnu, rien (réponse 200) |
| `GET /api/me/connector`, `DELETE /api/me/connector/:clientId` | page « Connecteur Claude » du joueur |

Le journal du serveur trace chaque autorisation (`OAuth : <joueur> autorise « <application> » (<hôte>)`) et chaque révocation, depuis l'appli (`OAuth : <joueur> révoque l’application <client_id> (<n> jeton(s))`) comme par `POST /revoke`, par exemple `claude mcp logout` (`… (<n> jeton(s), via /revoke)`). Aucun jeton n'est jamais écrit dans le journal. Les codes et jetons expirés, ainsi que les clients enregistrés mais jamais utilisés depuis 24 h, sont nettoyés automatiquement.

## Sources

Étapes vérifiées le 3 décembre 2026 sur :

- Centre d'aide Claude, « Get started with custom connectors using remote MCP » : https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp
- Centre d'aide Claude, « Use connectors to extend Claude's capabilities » (mobile, activation par conversation, déconnexion) : https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-capabilities
- Documentation Claude, « Add a connector that isn't in the directory » (options d'authentification, Team/Enterprise, sécurité) : https://claude.com/docs/connectors/custom/add-unlisted.md
- Documentation Claude, « Authentication for connectors » (exigences OAuth, adresses de retour, renouvellement, plage d'adresses sortantes) : https://claude.com/docs/connectors/building/authentication.md
- Documentation Claude Code, page MCP (ajout d’un serveur HTTP, `/mcp`, `claude mcp login/logout/remove`) : https://code.claude.com/docs/en/mcp
- Spécification MCP 2025-06-18, « Authorization » : https://modelcontextprotocol.io/specification/2025-06-18/basic/authorization

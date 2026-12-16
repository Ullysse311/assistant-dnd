# Glossaire de l'interface (FR / EN)

Un terme par notion, en français et en anglais, pour tout ce que l'appli affiche : écrans, boutons, notifications, courriels, guides. Le test `test/web/glossaire.test.js` (lancé par `npm test`) refuse les variantes écartées ci-dessous dans les textes du client (`web/src/i18n`, dont les textes partagés de `shared/recap.js`) et les libellés trop longs pour leur place ; `test/server/glossaire-serveur.test.js` les refuse aussi dans les textes du serveur (messages d'erreur et leur traduction anglaise, courriels, notifications, exports : chaque chaîne de `server/`) et dans ce que le connecteur Claude montre au modèle (instructions, outils, schémas de sortie, modèles de conversation, en français et en anglais), avec la liste des tournures permises et leur raison (sens « output » de « sortie », consigne anglaise au modèle de l'IA de l'appli…). Un nouveau texte suit ce glossaire ; une nouvelle notion s'y ajoute (une ligne ici, et la variante refusée dans le test si elle traîne déjà dans les textes).

*English summary: one term per notion. The event you play is a **session** (never "game night", except in the name of the phone's **game night mode**); a West Marches outing is an **expedition**; the written text at the end is a **summary**, the computed figures are a **recap**. Use **GM**, **sign in / sign out**, **email**, **settings**. Button labels stay within 40 characters, space tabs within 20.*

## Séance, session ou soirée : tranché

Relevé sur la 2.13 : « session » nommait déjà l'événement dans le modèle de données (type d'entrée « Session », chronologie « Session 12 », « Lancer la session », « Terminer la session », « Prochaine session ») ; « soirée » désignait le même événement ailleurs (bilans, chronique, statistiques, plans, expéditions), et « séance » une trentaine de textes (plans de séance, rappels, bilans de fin de séance). Décision, notion par notion :

| Notion | FR | EN |
| --- | --- | --- |
| L'événement de jeu : planifié, lancé, mis en pause, terminé, numéroté, avec ses présents | **session** (« Lancer la session », « Session 12 », « présents de la session ») | **session** |
| Ce qu'on note pendant la session, une ligne à la fois | **fil de la session** (le fil, le fil commun) | **session log** (shared log) |
| (4.3.2) Une ligne libre du fil (genre « note » des données) | **moment** | **moment** |
| Le texte écrit à la fin (par le MJ ou Claude), publié au groupe | **résumé de session** | **session summary** |
| Les chiffres calculés : distinctions, dés, combats, butin, statistiques | **bilan de session** (« Bilans de session ») | **session recap** |
| La préparation scène par scène | **plan de session** | **session plan** |
| (4.3) Un résumé de session ou une traduction de page confié au Claude d'un membre, et l'écran qui les range | **travail d'écriture** (la file, l'écran **Travaux**, « fais les travaux du Grimoire ») | **writing job** (the queue, the **Writing jobs** screen, "do the Grimoire jobs") |
| Les avis anonymes des présents après la session (outils de sécurité) | **retours de fin de session** | **end-of-session check-ins** |
| L'espace et l'onglet qui rassemblent tout ce qui touche à la session du jour | **Ce soir** | **Tonight** |
| Le mode du téléphone pendant la session (grands boutons, écran allumé) | **mode Soirée** | **game night mode** |

Refusés : **séance** (partout) ; **soirée** sauf dans « mode Soirée » et les noms de distinctions du bilan (« Sommet de la soirée », « Voix de la soirée », « La réplique de la soirée… ») ; en anglais **game night** sauf dans « game night mode ». Le bilan d'un combat garde son nom (**bilan du combat**, EN **combat summary**) : c'est une autre notion que le bilan de session.

## Autres notions

| Notion | FR | EN | Refusé |
| --- | --- | --- | --- |
| Qui mène la campagne | **MJ** ; **MJ invité** : MJ d'une seule expédition, pour un temps | **GM** ; **guest GM** | maître du jeu ; DM, Game Master |
| Qui conduit un combat (le MJ, ou le joueur qui l'a ouvert) | **meneur** du combat | **combat leader** | — |
| Les personnes et leurs héros | **joueur**, **personnage**, **PNJ** | **player**, **character**, **NPC** | PJ (dire « personnage ») |
| Une partie West Marches proposée par les joueurs | **expédition** (« Expéditions à venir ») | **expedition** | sortie ; outing (sauf le titre que la campagne choisit dans Réglages → Modules → Vocabulaire, et le sens « sortie » = *output* : prix, fondu) |
| Les membres de la campagne, comme public d'une publication | **groupe** (« publier au groupe ») | **group** | — |
| (4.3.2) Les notes d'un joueur, privées par défaut | **Mon carnet** | **My notebook** | — |
| (4.3.2) Une entrée « note » lue dans le wiki | **page libre** (« Pages libres », « Du carnet de … ») | **free page** | — |
| Les personnes réunies pour une session | **la table** (« écran de table », « toute la table est prévenue ») | **the table** | — |
| Les personnages ensemble, dans la fiction | **compagnie** | **company** | — |
| Un message par la poste électronique | **courriel** | **email** | e-mail |
| Les choix de l'appli, d'un compte ou d'une campagne | **réglages** | **settings** | paramètres |
| Entrer dans son compte, en sortir | **se connecter**, **connexion**, **se déconnecter** | **sign in**, **sign out** | log in, log out |
| Enlever | **supprimer** : définitif (avec confirmation ou annulation) ; **retirer** : sortir d'une liste, d'un groupe ou d'un écran sans détruire ; **effacer** : vider un champ, un dessin | **delete** ; **remove** ; **clear** | — |
| Ce qu'on gagne | **butin** ; **trésor** (le module « Butin et trésor ») | **loot** ; **treasure** | — |

Termes de jeu (sorts, états, compétences…) : toujours par `term(en, fr)`, dans l'ordre choisi par le joueur (anglais puis français entre parenthèses par défaut) ; ce glossaire ne les traduit pas.

## Ton

- On **tutoie** la personne qui lit ; « vous » seulement pour plusieurs personnes (la table, un message Slack au groupe, « Où êtes-vous ? » dans le fil). En anglais, « you », simple et direct.
- Phrases courtes, au présent ; un bouton commence par un verbe (« Lancer la session », « Solder l'expédition ») et ne finit pas par un point.
- On dit ce qui va se passer et qui le verra (« visible du groupe », « seulement toi ») plutôt que des termes techniques.

## Longueur des libellés

Comptée en caractères, en français comme en anglais (une variable `{n}` compte pour 4) :

| Place | Limite |
| --- | --- |
| Texte d'un bouton | 40 |
| Onglet d'un espace (`fd.tab.*`) | 20 |
| Nom court d'un espace dans la barre du bas (`fd.space.*.short`) | 10 |
| Nom d'un espace (`fd.space.*`) | 12 |

## Ce qui reste à aligner

Aligné en 3.1 : les messages d'erreur du serveur (« Aucune session en cours », « Plan de session introuvable », « Réservé aux MJ de l'expédition »… et leur anglais *No session in progress*, *expedition*), les noms des domaines du serveur et le connecteur Claude (descriptions, réponses, modèles « Résumé de session », « Fin de session », « Prépare ma session (MJ) »). Dans le connecteur, ce qu'un outil reçoit s'appelle un **argument** : « paramètres » reste refusé, les choix de l'appli sont des **réglages** (seule exception, technique : « Paramètre client_id manquant » sur la page d'erreur d'une adresse OAuth).

- **Fiche, page, entrée** : en français « fiche » désigne la fiche de personnage et une page du wiki ; en anglais *sheet*, *page* et *entry* se partagent ces sens. À trancher avec la refonte de la navigation (lot 3).

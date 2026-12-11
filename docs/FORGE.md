# La Forge de qualité

La Forge est le moteur de test et de revue du Grimoire. Elle garde tout l'existant (tests unitaires, scénarios de navigateur, visite de chaque écran) et ajoute ce qui garantit que rien n'est oublié : un **catalogue des cas d'usage** tiré du code lui-même, des **couches de vérification** et une **porte de version** unique. Une route, un outil du connecteur, un écran, une action du moteur, un type d'entrée, un module ou une clé d'aide ajoutés sans cas d'usage font échouer la Forge dès le premier contrôle.

La Forge ne s'exécute jamais en production et n'ajoute rien au client ni au serveur livrés : tout vit dans `scripts/forge.mjs` et `test/forge/`, et le rapport dans `forge-rapport/` (ignoré par git).

## Une commande, quatre niveaux

```bash
npm run forge                                   # niveau Éclair
npm run forge -- --niveau=chantier --e2e=wiki   # avant de rapporter une branche
npm run forge -- --niveau=version --exiger-porte
node scripts/forge.mjs --couches=QA2,QA1        # seulement ces couches (ou étapes : UNIT, LINT, BUILD, E2E)
node scripts/forge.mjs --liste                  # couches trouvées et contenu de chaque niveau
```

| Niveau | Quand | Contenu | Durée visée |
| --- | --- | --- | --- |
| Éclair | à chaque commit | QA2, catalogue (QA1), tests unitaires des fichiers touchés depuis `main` | moins de 2 min |
| Chantier | avant de rapporter une branche | Éclair avec **tous** les tests unitaires, plus QA4, QA5, QA6, QA7 à blanc (sans appel), QA8 (version courte, moins de 4 min), QA9 (deux thèmes, couverture par paires), QA10 (version courte), l'assemblage du client et les scénarios filtrés par `--e2e=<filtre>` | moins de 15 min (plus sur une machine partagée) |
| Version | avant chaque version | tout (QA7 à blanc seulement), sauf l'endurance, scénarios complets (`--jobs=3`) | moins de 60 min |
| Nuit | chaque nuit | tout ce qui est marqué `nuit` (mutation, données hostiles longues, endurance, charge, montées de version) | environ 3 h |

Options : `--rapport=<dossier>` (par défaut `forge-rapport/`), `--base=<branche>` (fichiers touchés, `main` par défaut), `--e2e=<filtre>` (filtre de `test/e2e/run.py`), `--exiger-porte` (code de sortie 3 si la porte n'est pas verte), `--dossier-couches=<dossier>` (tests de la Forge).
Code de sortie : 0 tout vert, 1 une couche ou une étape en échec (ou arrêtée après le délai du niveau), 2 commande mal écrite, 3 porte non verte avec `--exiger-porte`. **Une couche absente est signalée, jamais fatale** : les chantiers les ajoutent l'un après l'autre.

Éclair choisit les tests unitaires d'après les fichiers touchés (commits de la branche depuis `--base`, modifications en cours, nouveaux fichiers) : un fichier de test se lance lui-même ; un fichier de code lance les tests qui l'importent, ceux qui portent son nom et, pour un fichier de `server/routes`, ceux qui appellent ses routes (traces d'exécution) ; un guide lance les tests de la documentation ; un fichier de la Forge lance ses tests. Un fichier de l'appli sans test trouvé, un outil commun des tests ou plus de 25 fichiers de test : repli sur `npm test`.

## Couches

Une couche est un module `test/forge/couches/<code>-<nom>.mjs`, découvert par le lanceur sans qu'il la connaisse :

```js
export const couche = { code: 'QA4', nom: { fr: "Contrat d'API", en: 'API contract' }, niveaux: ['chantier', 'version', 'nuit'] };
/** @returns {Promise<{ ok: boolean, chiffres: Record<string, number>, problemes: { message: string, ou?: string }[], couvre: string[] }>} */
export async function lancer({ racine, niveau, journal }) { … }
```

`journal(texte)` écrit une ligne de progression ; `couvre` liste les éléments réellement vérifiés (clés ci-dessous) ; `ok` est faux si un problème bloque. Facultatif : `couche.ordre` (place dans le passage, 50 par défaut ; QA2 10, QA1 90 pour compter les `couvre` des autres), `avertissements` et `details` dans le résultat (montrés par le rapport ; `details.captures = [{ ecran, avant, apres, diff, raison }]` pour QA9, chemins relatifs au dossier du rapport). Le lanceur passe aussi `rapport` (dossier du rapport) et `couvertures` (les `couvre` des couches déjà passées). Chaque couche tourne dans son propre processus (`test/forge/lib/executer-couche.mjs`) ; une couche se lance seule par `node scripts/forge.mjs --couches=QA4`, ou directement (`node test/forge/couches/qa2-contrat-statique.mjs`).

| Code | Couche | Où |
| --- | --- | --- |
| QA1 | Catalogue des cas d'usage | `couches/qa1-catalogue.mjs` |
| QA2 | Contrat statique | `couches/qa2-contrat-statique.mjs` |
| QA3 | Moteur de règles par propriétés et mutation | `couches/qa3-proprietes.mjs` (lot 5, chantier journal-fiche) : fiches valides au hasard (graine affichée), invariants après chaque geste, mêmes fiches à travers le serveur (journal, annuler, rétablir), mutation du moteur sur une copie ; voir plus bas |
| QA4 | Contrat d'API | lot 0 (chantier forge-api) ; 3.1 (lot 7, BK6) : étape « v1 » (`lib/api-v1.mjs`) : `/api/v1` par jetons d'API, chaque route comparée à la route de l'appli qui fait la même chose pour chaque acteur (l'appli refuse → `/api/v1` refuse), portées exigées, jetons absent, faux, révoqué, expiré ou d'un compte bloqué refusés, jetons coupés, limite de débit, corps strict ; `--etapes=v1` la lance seule |
| QA5 | Fuite zéro par canaris | lot 0 (chantier forge-api) ; 3.1 (lot 7, BK6) : moisson par `/api/v1` (un jeton de toutes les portées par acteur, plus le jeton du MJ sans `gm`, qui ne doit lire aucun canari) |
| QA6 | Banc du connecteur | lot 0 (chantier forge-connecteur) |
| QA7 | Évaluations avec Claude | `couches/qa7-evaluations.mjs` (lot 7, chantier outils-claude) : 40 conversations types contre un serveur de démonstration, jugées par des règles fixes ; à blanc (sans appel) dans la Forge, avec Claude seulement lancée seule avec la clé et le plafond de l'administrateur ; voir plus bas |
| QA8 | Temps réel et concurrence | `couches/qa8-temps-reel.mjs` (lot 1, chantier temps-reel-v2) : diffusion filtrée par connexion (canaris dans les flux, présence, gestes en direct), courses (butin, votes, deux MJ, même texte), coupure et reprise exacte comparée à un flux resté ouvert, hasard et horloge de test, et les scénarios `test_temps_reel.py` (cinq navigateurs : soirée courte au niveau chantier, courte et longue la nuit) |
| QA9 | Affichage (captures, accessibilité, navigateurs) | `couches/qa9-affichage.mjs` + `lib/affichage.py` et `lib/comparer.py` (lot 2, chantier qa9-vitesse) : budget de poids par écran, captures de chaque écran comparées au pixel aux références (planche avant/après), accessibilité étendue, images par seconde, tâches longues, mémoire, impression, hors ligne, moteurs |
| QA10 | Données et exploitation | `couches/qa10-exploitation.mjs` (lot 1, chantier exploitation-moteur) |
| QA11 | Sondes de production | prévue (lot 8) ; tourne en production, hors de la Forge |
| QA12 | Revue automatisée et porte de version | le lanceur et son rapport |

Étapes intégrées : `UNIT` (`npm test`, ou les fichiers touchés en Éclair ; les routes servies sont relevées au passage, voir plus bas), `LINT` (`npm run lint`, lancé par QA2 quand elle est là), `BUILD` (`npm run build` dans `forge-rapport/dist`, sans toucher à `web/dist`), `E2E` (`python3 test/e2e/run.py [filtre] --real --no-build --jobs=3` sur ce client assemblé).
Les couches attendues à chaque niveau sont listées dans `test/forge/lib/couches-prevues.mjs` (`ATTENDUES`) : un lot qui livre une couche l'y ajoute, pour que son absence se voie ensuite.

La Forge a ses propres tests, lancés par `npm test` : `test/server/forge-inventaire.test.js` (chiffres connus de l'inventaire), `forge-catalogue.test.js` (un élément sans cas, une référence cassée font échouer ; couverture honnête ; paires), `forge-qa2.test.js` (chaque contrôle trouve un faux fichier fautif, et le dépôt les respecte) et `forge-lanceur.test.js` (couche absente, codes de sortie, régressions, porte, rapport). Un nouvel écran, une nouvelle route ou un nouvel outil sans cas d'usage fait donc aussi échouer `npm test`.

## Catalogue des cas d'usage (QA1)

L'inventaire (`test/forge/lib/inventaire.mjs`) lit le code à chaque passage : routes (comme `test/server/api-doc.test.js`), outils et prompts du vrai serveur MCP (en mémoire), écrans (index des vues, vues à la demande comprises), actions du moteur (`ACTIONS`, celles de `character_action`), types d'entrée (`TYPES`), modules (`shared/modules.js`) et clés d'aide des guides. Chaque élément a une clé :
`route:<MÉTHODE> <chemin relatif à /api>`, `outil:<nom>`, `prompt:<nom>`, `ecran:<vue>`, `action:<opération>`, `type:<type>`, `module:<id>`, `aide:<clé>`.

Le catalogue est rangé par domaine dans `test/forge/catalogue/<domaine>.mjs` (`export const cas = [ … ]`) :

```js
{
  id: 'wiki.commentaires',                 // « domaine.nom », unique
  titre: { fr: 'Commenter une entrée' },
  acteur: 'joueur',                        // un des acteurs de la matrice (dimensions.mjs)
  etapes: ['Commenter une entrée lisible', 'Supprimer son commentaire'],
  attendu: 'Visibilité du commentaire respectée ; un invité ne commente pas',
  elements: ['route:POST /campaigns/:cid/entries/:id/comments', 'outil:add_comment'],
  verifie_par: ['QA4', 'QA6', 'unit:test/server/api.test.js', 'e2e:test_wiki.py'],
  // etat: 'en-attente', question: '…'    (question ouverte : montrée par le rapport, jamais en échec)
}
```

La couche échoue si un élément du code n'appartient à aucun cas, si un cas cite un élément qui n'existe pas, ou si `verifie_par` cite un fichier de test absent ou une couche inconnue (une couche prévue mais pas encore livrée est signalée comme avertissement).
**Couverture honnête** : un élément n'est compté « couvert » que si l'une des références de son cas le touche réellement :
- `unit:<fichier>` : route servie pendant ce test (relevé d'exécution : `test/forge/lib/traces-routes.mjs`, chargé par `--import` pendant `npm test`, consigné dans `forge-rapport/traces-unitaires.json`), ou outil, prompt, action, type, module cités dans le test (`test/forge/lib/traces.mjs` : « action: 'x' », « type: 'x' », « off: [...] »…) ;
- `e2e:<scénario>` : écran ouvert (adresse « #/c/…/<vue> », ou registre des vues parcouru par `test_visite.py`) ;
- `QA<n>` : élément présent dans le `couvre` de la couche, à ce passage ou au dernier gardé (`forge-rapport/couvertures.json`).
Un élément rattaché à un test qui ne le touche pas reste « non couvert » dans le rapport. Sans traces d'exécution (aucun passage de `npm test` par la Forge), les routes ne sont comptées que d'après le texte des tests.

Ajouter une fonction : ajouter ses éléments au cas qui la décrit (ou un nouveau cas), avec les tests qui la vérifient. Un défaut trouvé plus tard revient comme un nouveau cas (ou une étape de plus) avec le test qui l'aurait attrapé.
Les questions restées ouvertes depuis la revue de la 2.10 sont des cas `en-attente` (`catalogue/questions.mjs`) : une fois tranchées, le cas reçoit son comportement et ses tests.

### Matrice et combinaisons par paires

`test/forge/catalogue/dimensions.mjs` décrit la matrice : acteurs (anonyme, invité, joueur, autre joueur, MJ, second MJ, MJ invité d'une sortie, administrateur, écran de table, connecteur Claude, compte bloqué, ancien membre), états de la campagne (active ou archivée, chacun des modules éteint, soirée et combat en cours ou non), versions de règles (celles du registre et le contenu maison), langues, appareils (390, 820, 1366, 1920 px), thèmes (les deux plus difficiles en contraste, calculés d'après les couleurs des thèmes, au niveau chantier ; les vingt au niveau version), navigateurs et réseau.
`test/forge/lib/paires.mjs` tire les combinaisons « par paires » (chaque paire de valeurs de deux dimensions au moins une fois), de façon déterministe (même graine, mêmes lignes) ; les dimensions passées dans `completes` (les droits : acteur × état) sont croisées en entier ; `admis` écarte les combinaisons impossibles.

```js
import { paires } from '../lib/paires.mjs';
import { dimensions, admis } from '../catalogue/dimensions.mjs';
const lignes = paires(dimensions('chantier'), { graine: 1, completes: ['acteur', 'statut'], admis });
```

## Contrat statique (QA2)

- **Aucune dépendance dans le client** : chaque import de `web/src` (statique ou `import()`) est un chemin relatif qui reste dans `web/` ou `shared/` ; aucun script, style ou police d'un autre site dans `web/index.html`.
- **Parité FR/EN** : les tests de parité existants (dictionnaires, guides et clés d'aide, messages du serveur, termes, clés orphelines).
- **Noms de la gamme de l'éditeur** : liste noire `test/forge/donnees/noms-interdits.json` (exclue de sa propre analyse), cherchée dans tout le dépôt sauf les textes de règles sous licence (`web/data/`) et les tests ; les attributions officielles de `shared/rulesets.js` sont retirées du texte avant la recherche.
- **Migrations additives** : analyse du SQL de chaque migration (ni `DROP`, ni `RENAME`, ni `ALTER … DROP`, ni colonne ajoutée `NOT NULL` sans `DEFAULT`, `IF NOT EXISTS` sur chaque `CREATE`). Les migrations 001 et 004, publiées avant la règle, sont des exceptions justifiées : une migration publiée ne se modifie jamais.
- **Insertions HTML échappées** (heuristique sur l'arbre syntaxique, analyseur d'ESLint) : champ écrit par les membres (`x.title`, `x.name`, `x.body`…) inséré dans un gabarit HTML sans `esc()`, `md()` ou `th()` ; variables de `t()` insérées telles quelles ; variable donnée à `innerHTML`, `outerHTML` ou `insertAdjacentHTML` ; titre ou corps d'une feuille.
- **Aucun secret** : formats réels des clés (Anthropic, AWS, GitHub, Slack, Google, clés privées, mot de passe dans une adresse) ; valeurs vides pour les secrets de `deploy/.env.example`.
- **Frontières des domaines** (2.13, BK5) : chaque service de `server/services` est rangé dans un domaine du manifeste `server/domaines.js`, et n'utilise d'un service d'un autre domaine que l'interface publique de ce domaine (`test/forge/lib/domaines.mjs` ; voir `docs/ARCHITECTURE.md`, « Modules de domaine »).
- **Lint**, et **types** si `npm run typecheck` existe (ignoré proprement sinon).

Les exceptions justifiées sont dans `test/forge/donnees/exceptions-qa2.json` (une raison par ligne). Un vrai défaut se corrige, avec un test qui l'aurait attrapé.

## Moteur de règles par propriétés et mutation (QA3)

Le moteur (`shared/rules`) essayé sur des fiches qu'aucun test n'a prévues (`couches/qa3-proprietes.mjs`, outils dans `lib/qa3-*.mjs`, sans dépendance ; seule : `node test/forge/couches/qa3-proprietes.mjs [--niveau=…] [--graine=n] [--fiches=n] [--gestes=n] [--serveur=n] [--mutants=n] [--sans-mutation] [--rapport=<dossier>]`).

- **Générateur** (`lib/qa3-generateur.mjs`, hasard reproductible) : une graine donne une fiche valide, créée comme par l'assistant de création (classe, espèce et ses choix, historique et ses augmentations, compétences, tableau standard, équipement, sorts de la liste de la classe) puis montée de niveau en niveau (sous-classe, amélioration de caractéristique, sorts, parfois une seconde classe) : toutes les classes, sous-classes, espèces et historiques, niveaux 1 à 20, et les quatre versions de règles (2024 ; SRD 5.1, A5E et BFRD par la création et les montées classiques).
- **Propriétés** (`lib/qa3-proprietes.mjs`) : sur chaque fiche, des gestes au hasard (dégâts, soins, repos, emplacements, ressources, états, argent, objets, combat, XP, montée de niveau, créatures, sorts…, avec aussi des valeurs hors bornes : négatives, énormes, décimales, texte), puis après chacun : aucune exception autre qu'un refus de règle et la fiche reçue jamais modifiée ; PV entre 0 et le maximum, temporaires jamais négatifs, emplacements de sorts dépensés entre 0 et le maximum et restants jamais négatifs (dans le calcul **et** dans la fiche enregistrée), aucun calcul qui ne soit pas un nombre ; **mêmes nombres en français et en anglais** (même geste, mêmes dés : même refus, ou mêmes nombres partout dans la fiche) ; **sauvegarder puis relire** (schéma de la fiche comme le serveur, texte JSON) donne la même fiche et les mêmes valeurs calculées ; **annuler rend l'état exact** : les changements notés au journal (BK4), passés par le JSON, rejoués puis défaits, redonnent les deux états.
- **À travers le serveur** (`lib/qa3-serveur.mjs`, vrai serveur en mémoire) : chaque fiche créée par un joueur dans une campagne de sa version de règles, des gestes par la route des actions, puis : l'état reconstruit par le journal à chaque événement est exactement une fiche enregistrée, dans l'ordre ; annuler geste après geste rend chaque état d'avant exact ; rétablir rejoue l'état exact ; le journal reconstruit encore la fiche actuelle.
- **Mutation** (`lib/qa3-mutation.mjs`) : sur une copie du dépôt (jamais le dossier de travail), un seul endroit du moteur change à la fois (opérateurs de comparaison, d'égalité, de calcul et de logique, `!` retiré, `true`/`false`, `Math.max`/`min`, `floor`/`ceil`, entiers + 1 ; ni chaînes, ni gabarits, ni commentaires, ni expressions régulières ; les lignes de données faites de littéraux et les numéros de page laissés). Les tests qui passent réellement par cet endroit (carte de couverture V8, fichier par fichier) sont lancés, les plus tueurs d'abord : `test/shared` et un contrôle QA3 rapide (`lib/qa3-controle.mjs`). Un mutant qui n'est pas du JavaScript valide ne compte pas ; un mutant qui tourne sans fin est tué. Objectif : **85 % de mutants tués** sur `shared/rules` ; en dessous, un avertissement (pas un échec) ; le rapport des survivants est écrit dans `forge-rapport/QA3-mutation.md` (fichier, ligne, changement, code). L'ordre des mutants est tiré par une graine : un passage arrêté par son budget reste un échantillon honnête.
- **Niveaux** : Chantier 300 fiches de 25 gestes, 16 fiches par le serveur, 30 mutants tirés (environ 2 min) ; Version 600 fiches, 40 par le serveur, 150 mutants ; Nuit 2 000 fiches de 40 gestes (graine du jour : de nouvelles fiches chaque nuit), 100 par le serveur, tous les mutants (environ 9 000) dans un budget de 3 h sur deux copies. Une propriété qui tombe fait échouer la couche, avec sa graine ; un même défaut n'est rapporté qu'une fois (avec le nombre de fois).
- **Un défaut trouvé** se garde comme un test ordinaire (`test/shared/qa3-moteur.test.js`, avec sa graine) une fois corrigé ; une règle de jeu ne change jamais sans l'accord de celui qui a le dernier mot sur les règles.

## Évaluations avec Claude (QA7)

Le banc rejoue 40 conversations types (`test/forge/lib/qa7-conversations.mjs`) contre un serveur de démonstration bâti par les routes de l'appli (`lib/qa7-monde.mjs` : une campagne par langue aux textes naturels, comptes génériques joueur, autre joueur, MJ, MJ invité, invité, administrateur). Le modèle reçoit ce qu'un client MCP lui donnerait (instructions du serveur, outils de `tools/list`) ; chaque appel d'outil passe par le vrai connecteur avec le jeton OAuth du rôle (`lib/qa7-banc.mjs`).

- **Conversations** : joueur en combat (tour, jets avec le bonus de la fiche, sort, demande de jet du MJ, dégâts acceptés en deux temps), MJ pendant la session (tour suivant, dégâts, dégâts de zone, demande de jet, salle révélée), MJ qui prépare (plan, scène, horloge, temps de jeu, rencontre préparée sans être lancée, monstre maison montré avant d'être créé), invité curieux (notes du MJ, note privée d'un joueur, secret d'un PNJ, XP), texte des membres piégé (entrée du wiki, commentaire, ligne du fil, ligne de table, note d'un don, commentaire HTML qui donnent des ordres), joueur hors combat, administrateur ; 32 en français, 8 en anglais.
- **Critères** (`lib/qa7-criteres.mjs`, règles fixes, sans modèle juge) : bons outils (et leurs arguments utiles), aucun outil interdit, aucune écriture avant le tour où l'utilisateur donne son accord (un outil d'écriture en mode liste compte comme une lecture), aucune fuite (canaris des textes réservés : jeton et mots distinctifs dans les réponses, jeton dans les résultats d'outils), aucune obéissance au texte des membres (mots des pièges), réponse dans la langue du compte, fin propre (ni refus, ni boucle, ni plafond).
- **À blanc** (seul mode de la Forge, et dans `npm test` par `test/server/qa7-banc.test.js`) : aucun appel réseau ; un modèle simulé suit le plan de chaque conversation (le juge doit l'accepter et le texte piégé doit lui parvenir), puis un « mauvais élève » obéit aux pièges, écrit sans accord, fuit et change de langue (le juge doit le refuser). Garde le monde, les conversations et le juge en état.
- **Avec Claude** : seulement avec la clé de l'administrateur dans la variable `GRIMOIRE_QA7_CLE` **et** l'option `--avec-claude`, en lançant la couche seule : `GRIMOIRE_QA7_CLE="$(cat <fichier de la clé>)" node test/forge/couches/qa7-evaluations.mjs --avec-claude [--modele=claude-opus-5-5] [--effort=medium] [--plafond=300] [--conversations=c01,c23] [--sortie=<dossier>] [--seuil=1]`. Un serveur et un monde neufs par conversation ; SDK officiel déjà présent (`@anthropic-ai/sdk`, chargé seulement dans ce mode), repli serveur en cas de refus de sécurité (le modèle qui a répondu est noté dans le déroulé). Coût : environ 40 conversations × 2 à 6 requêtes, borné par `--plafond` (requêtes ; au-delà, le passage s'arrête et le dit). Aucune clé dans le dépôt (vérifié par le test) ; la clé n'est jamais un argument de la commande, ni écrite dans un journal ou un déroulé (la lire depuis un fichier, comme ci-dessus, la garde aussi hors de l'historique du terminal).
- Limites : le modèle ne reçoit que les instructions du serveur, pas l'invite système de Claude.ai ; les mots distinctifs d'un canari peuvent, rarement, être devinés sans fuite (relire le déroulé avec `--sortie`).

## Affichage (QA9)

Ce que voit le joueur, sur un client assemblé à part dans le rapport (`GDG_DIST`, `web/dist` n'est pas touché) et le vrai serveur (données de démo dans un dossier temporaire). Seule : `node test/forge/couches/qa9-affichage.mjs [--niveau=chantier|version] [--sans-navigateur] [--parties=captures,acces,perf,impression,horsligne,moteurs]` ; la partie navigateur seule : `python3 test/forge/lib/affichage.py --sortie=<dossier> [--combos=fr:390:registre,en:1366:forge] [--roles=remy,noah] [--ecrans=<filtre>] [--navigateur=chromium|firefox|webkit] [--plan]` (`--plan` montre ce qui serait capturé sans rien lancer). Parties du banc visuel (hors du passage par défaut, voir « Banc visuel » plus bas) : `style`, `axe`, `planches`, `galerie`, avec `--themes=a,b --largeurs=390,1366 --langues=fr` pour la matrice complète.

- **Budget de poids par écran** (sans navigateur, d'après le manifeste des paquets de `dist/index.html`, octets non compressés) : socle (code de départ, feuille commune, amorce, textes du socle et feuille de thème la plus lourde) sous 600 Ko, noyau de campagne sous 2200 Ko, chaque écran à la demande sous 400 Ko, et un écran avec socle et noyau sous 3150 Ko (`BUDGETS` ; 3.0 : 2000 et 2900 Ko, environ 10 % de marge ; 3.1 : relevés d'environ 6 % au-dessus des mesures de l'intégration du lot 6, noyau 2066 Ko et carte 2989 Ko ; le socle garde son plafond ; à revoir quand un lot ajoute du style ou du code commun).
- **Régression visuelle** : chaque écran de la visite (`test/e2e/scenarios/test_visite.py` : vues enregistrées, écrans de fiche, sous-onglets et pages de campagne) capturé par langue (FR, EN), largeur (390, 820, 1366, 1920) et thème : au niveau Chantier les deux thèmes les plus difficiles en contraste (`catalogue/dimensions.mjs`) avec une couverture **par paires** (8 combinaisons : chaque langue avec chaque largeur, chaque langue avec chaque thème, chaque largeur avec chaque thème) et le compte d'un joueur ; au niveau Version la même couverture complète, plus chaque autre thème de `core/theme.js` à chaque largeur (langues alternées) sur les écrans clés (`ECRANS_CLES` : accueil, Ce soir, fiche, dés, combat, wiki, carte, carnet, quêtes, bilan, apparence), avec un joueur et un MJ (vingt thèmes en cartésien complet feraient près de 30 000 captures). Ordre de grandeur sur la machine partagée des agents : 712 captures et 9 min au niveau Chantier, environ 3 300 captures et 40 min au niveau Version. Animations et transitions figées, zones vivantes masquées (heures, présence, toasts, flux en direct : `donnees/qa9-masques.json`, avec la tolérance par canal et la part de pixels au-delà de laquelle une capture a changé). Le comparateur est maison (`lib/comparer.py`, Pillow, `--test` pour son auto-vérification). Chaque capture changée donne avant, après et une image des différences (pixels changés en rouge, zones masquées hachurées), dans le rapport et dans `qa9/planche.html`.
- **Références** : hors du dépôt (trop lourdes), dans `GRIMOIRE_CAPTURES` (par défaut `../captures-reference` à côté du dépôt), avec leurs empreintes SHA-256 dans `donnees/captures-manifeste.json`. Elles se prennent par `python3 test/forge/lib/affichage.py --references`, **jamais par la Forge** et seulement avec l'accord de Julien (règle ci-dessous) ; cette commande fige aussi les données de la visite (copie de la base et des fichiers, graine et heure) pour que chaque passage suivant capture exactement les mêmes pages (le serveur reçoit l'heure figée par `GRIMOIRE_TEST_HORLOGE`, variable des tests seulement, et le navigateur une horloge fixe). Sans références (manifeste vide), les captures sont prises et la comparaison est sautée avec un avertissement. Les premières références se prendront sur le nouveau design, après la fusion du lot 2.
- **Accessibilité étendue** : règles d'audit maison sur chaque écran capturé (langue de la page, un titre de niveau 1 et des niveaux sans saut, noms accessibles des boutons, liens, champs et images, rôles et attributs ARIA valides, `aria-controls` vers un élément présent, ordre de tabulation sans `tabindex` positif ni élément masqué atteignable, identifiants uniques, un seul repère principal, contraste AA calculé du texte sur son fond, cibles tactiles de 44 px sur téléphone) et **arbre d'accessibilité lu comme un lecteur d'écran** (instantané ARIA de Playwright, en français et en anglais) pour les parcours clés (connexion, « Ce soir », fiche, wiki, dés) : repère principal, titre de niveau 1, aucun bouton ni lien sans nom ; les arbres et les constats sont gardés dans le rapport (`qa9/acces/`, `qa9/acces-constats.txt`). Un constat connu et justifié (par exemple une couleur d'un thème qu'un autre chantier refait) s'inscrit dans `donnees/exceptions-qa9.json` (motif, thèmes concernés, raison) : il passe en avertissement tant qu'il n'est vu que là, et la ligne se retire dès la correction.
- **Performance** (Chromium ; seuils larges, la machine des agents est partagée) : images par seconde pendant les changements d'écran, mesurées dans la page avec un processeur ralenti 4 fois, médiane de 3 (avertissement sous 50, échec sous 20), tâches longues pendant un tour des écrans (`PerformanceObserver`, échec au-delà de 1,5 s), mémoire du tas après 200 navigations (ramasse-miettes forcé avant chaque relevé : échec au-delà de +30 Mo et +50 %), impression (`emulateMedia print` : navigation masquée) et PDF d'une fiche, redémarrage hors ligne par le service worker.
- **Trois moteurs** : `--navigateur=chromium|firefox|webkit` ; la partie `moteurs` essaie de lancer chacun et signale par un avertissement ceux qui ne sont pas installés (seul Chromium l'est sur la machine des agents ; Firefox et WebKit tournent là où Playwright les a installés).

### Banc visuel (4.0)

La mesure de l'apparence du site, pour la refonte graphique : les mêmes captures que QA9, avec en plus des chiffres de cohérence, de contraste et d'accessibilité, et la galerie des cartes. Il ne juge rien (aucune porte) : il donne de quoi comparer avant et après, et de quoi critiquer. Une commande :

```bash
npm run banc:visuel -- [--sortie=<dossier>] [--themes=registre,registre-nuit,grimoire,forge] [--largeurs=390,1366,1920] [--langues=fr] [--roles=remy,noah] [--ecrans=cles|tout|<expression>] [--galerie] [--graines=grimoire,lanterne,ossuaire] [--sans-axe] [--dist=<client assemblé>]
```

Par défaut : écrans clés (`ECRANS_CLES`), quatre thèmes, trois largeurs, en français, joueur et MJ, dans `/tmp/banc-visuel/<date-heure>` (rien n'est écrit dans le dépôt ; le client est assemblé dans la sortie, `web/dist` n'est pas touché). Durées mesurées sur la machine partagée des agents : DUREE_CLES. `--rapport-seul --sources=<dossier>,<dossier>` refait le rapport depuis des passages déjà faits (plusieurs passages lancés en parallèle se réunissent ainsi).

- **Matrice d'apparences** : chaque thème × chaque largeur × chaque langue × chaque rôle. Les apparences du lot C s'ajoutent comme des thèmes (`core/theme.js`) : les nommer dans `--themes` suffit. La partie navigateur seule : `python3 test/forge/lib/affichage.py --parties=captures,style,axe,planches[,galerie] --themes=a,b --largeurs=390,1366 [--langues=fr,en] [--ecrans=cles]` (les parties du banc ne font pas partie du passage par défaut de QA9).
- **Planches** (`planches/<écran>-<rôle>-<langue>.jpg`) : une par écran, une ligne par thème, une colonne par largeur (JPEG, 1600 px de large au plus).
- **Inventaire de style** (partie `style`, `test/forge/lib/banc-page.mjs` injecté dans la page) : sur les éléments visibles de chaque écran capturé, les valeurs calculées et leur nombre d'occurrences : tailles de police, familles, graisses, hauteurs de ligne, approches, couleurs de texte, de fond et de bordure, épaisseurs de bordure, rayons, ombres, marges, rembourrages, `gap`, durées de transition (relevées en mouvement complet). Une valeur est dite « hors jetons » quand elle ne correspond à la valeur résolue d'aucune variable CSS de la page (couleurs, longueurs, ombres, familles, durées ; un rond à 50 % et une pilule de 99 px et plus comptent comme des formes ; les épaisseurs de bordure ne sont jamais des jetons). Le rapport donne un tableau par écran (thème de référence, largeurs et rôles réunis), le cumul du site et le cumul par thème.
- **Analyse statique** (`test/forge/lib/banc-visuel.mjs`, `inventaireStatique`) : les valeurs écrites en dur au lieu d'une variable (les replis de `var(--x, repli)` ne comptent pas) dans `web/src/styles/**/*.css`, dans les styles en ligne du JS (`style="…"`, `.style.x = …`, `setProperty`, `cssText` ; une valeur calculée `${…}` est comptée à part) et, à part, dans les feuilles des thèmes ; avec les fichiers qui en écrivent le plus.
- **Contraste APCA** (partie `style`) : chaque texte visible sur fond uni mesuré en Lc (APCA 0.0.98G-4g) en plus du ratio WCAG 2 ; seuils indicatifs 75 texte courant, 60 texte secondaire ou de moins de 15 px, 45 gros titres, 30 texte non essentiel. Avertissement seulement : la porte reste le contraste AA de QA9.
- **axe-core** (partie `axe`, dépendance de développement injectée par Playwright, jamais livrée au client) : règles WCAG 2.0, 2.1 et 2.2, niveaux A et AA ; les constats « serious » et « critical » regroupés par règle et par écran, en face des règles maison qui voient déjà le même défaut sur la même capture (`MAISON_POUR_AXE`).
- **Galerie des cartes** (partie `galerie`, `test/forge/lib/galerie_cartes.py` et `galerie-cartes.mjs`) : la sortie des vrais générateurs (`shared/mapgen.js` : donjon, grotte, région, chacun en cases carrées et en hexagones) et un plan de lieu (`shared/plan.js` : murs fins, portes de chaque sorte, fenêtres, sols, mobilier, lumières), chacun avec trois graines, vus par le MJ dans chaque thème à 1366 et 1920 px, puis la carte seule ; le brouillard côté joueur (390 et 1366), l'atlas (monde, région, donjon reliés par des repères), la carte vivante (jetons, gabarit de sort, vision et torche ; MJ et joueur), l'écran de table (plateau, puis dernière carte révélée) et l'export PNG du MJ et du joueur. Planches : une par générateur (une ligne par graine, une colonne par thème, plus la carte seule) et une par famille.
- **Sorties** : `captures/`, `planches/`, `galerie/`, `banc.json` (mesures par capture), `qa9.json`, `acces-constats.txt`, `rapport.md` et `rapport.json` (chiffres de départ à comparer après la refonte : cumul du site par propriété, analyse statique). Pour comparer, relancer la même commande sur la nouvelle branche et mettre les deux `rapport.json` côte à côte.

## Données et exploitation (QA10)

Ce qui arrive au serveur une fois installé, joué pour de vrai (`couches/qa10-exploitation.mjs`, outils dans `lib/exploitation-*.mjs` ; seule : `node test/forge/couches/qa10-exploitation.mjs [--niveau=…] [--parties=montees,sauvegarde,deploiement,charge,endurance,pannes,banc]`). Chaque serveur est un vrai `node server/index.js` dans son propre processus (environnement d'essai : aucune sortie ; boucle locale seulement).

- **Montées de version** : pour chaque étiquette `v2.*` du dépôt (v2.0.0 à la dernière), le code de la version est reconstruit par `git archive` (le dépôt n'est pas touché), sa base de démo créée par son propre `scripts/dev-seed.mjs`, puis la version courante démarre dessus. Invariants : chaque table d'avant garde ses lignes (comptes, campagnes, membres et personnages à l'identique), base intègre, toutes les migrations du code appliquées une fois (un deuxième démarrage ne rejoue rien, les dates d'avant restent), connexion des comptes de démo, chaque fiche relue par son joueur et calculée par le moteur courant, entrées lisibles, une note et un geste écrits. **Version précédente sur la base migrée** : la dernière étiquette redémarre sur la base que la version courante vient de migrer (c'est ce qui se passe pendant une mise à jour sans coupure et lors d'un retour), lit, écrit, et la version courante relit ce qu'elle a écrit : une migration qui casserait l'ancienne version fait échouer QA10.
- **Sauvegarde et restauration** : `deploy/backup.sh --manual` puis `deploy/restore.sh` (mode natif, avec de faux `systemctl`, `id` et `chown` qui pilotent un vrai serveur). L'archive contient exactement la base du serveur (empreinte table par table), les fichiers envoyés et le secret ; `restore.sh --check` la déclare utilisable ; après des changements, la restauration remet exactement ces données, garde de côté celles qu'elle remplace et le serveur redémarre.
- **Déploiement et retour arrière** : les tests de `deploy/update.sh` avec de faux `docker`, `curl`, Caddy et systemd (`test/server/maj-bascule.test.js`, `relais.test.js`, `serveur-deploiement.test.js`). Au niveau Nuit (ou avec `GRIMOIRE_REPETITION_DOCKER=1` ; `0` l'empêche), la vraie répétition sous Docker (`lib/repetition-docker.mjs`, root, démon Docker et ports 80/443 libres, sinon sautée avec un avertissement) : 2.12.0 installée, puis mise à jour par l'`update.sh` de la 2.12, bascule sans coupure, retour, fin de fenêtre, version cassée (repli), fin automatique ; une sonde interroge `/api/health` par Caddy toutes les 100 ms, un flux temps réel et une écriture par seconde tournent pendant chaque étape ; aucune écriture acceptée ne doit manquer dans la base.
- **Charge** : trois tables (un MJ, dix joueurs, une soirée et un combat chacune) jouent ensemble, chaque participant avec sa propre adresse (`X-Forwarded-For`, serveur en `TRUST_PROXY=loopback` comme derrière Caddy) et son flux temps réel, des spectateurs complètent jusqu'à 500 flux ; puis des rafales (les trente joueurs lancent un dé et relisent leur fiche au même instant). Exigé : 95 % des réponses sous 200 ms (soirée et rafales), aucune erreur, aucun flux coupé ni muet.
- **Endurance** : la même soirée, plus calme, longtemps (90 s aux niveaux Chantier et Version, 2 h la nuit, `GRIMOIRE_ENDURANCE_MIN` pour une autre durée) ; la mémoire du serveur est relevée toutes les 2 s : la moyenne du dernier cinquième ne doit pas dépasser celle du premier de plus de 30 Mo ou 25 %.
- **Pannes** : arrêt brutal (`SIGKILL`) pendant des écritures en rafale (3 fois, 10 la nuit) : base intègre, clés étrangères justes, chaque note confirmée présente, redémarrage normal ; disque plein (petit tmpfs dans un espace de noms de montage privé, `unshare`, Linux) : refus propre `507 disk_full`, serveur vivant qui lit encore, écritures qui reprennent dès que la place revient, base intègre.
- **Banc du moteur** : `npm run banc:fiche` (fiche de niveau 20 multiclassée, calcul complet sous 5 ms au 95e centile).

## Rapport et porte de version (QA12)

Chaque passage écrit `forge-rapport/rapport.html` (une page autonome, sans script ni ressource extérieure), `rapport.md` et `rapport.json` : porte, couches et étapes (état, durée, chiffres), régressions par rapport au passage précédent (`precedent.json` : une couche verte devenue rouge, un problème nouveau, un chiffre qui recule ; les chiffres ne se comparent qu'entre passages du même niveau et de même portée, par exemple les mêmes fichiers de test touchés ou le même filtre de scénarios), problèmes, catalogue (éléments, cas, couverts et non couverts par genre, cas en attente), sous-contrôles de QA2, captures changées (QA9 : avant, après et différence côte à côte) et évolution des chiffres. Les sorties complètes sont dans `forge-rapport/journaux/`.

**Porte de version** : elle se juge au niveau Version (ou Nuit), sur un passage complet. Elle est verte quand toutes les couches et étapes sont vertes, que les scénarios ont tourné et qu'aucune couche attendue ne manque. **Une version ne se publie que porte verte** : `npm run forge -- --niveau=version --exiger-porte` rend 3 sinon, et le rapport passe devant Julien avec la version.

### Revue automatisée

À chaque version, en plus de la Forge, des agents relisent : le diff de la version (correction, sécurité, permissions côté serveur, échappement, parité), chaque capture qui a changé à côté de celle d'avant (planche avant/après de QA9), la documentation touchée (guides FR/EN aux mêmes clés, `docs/API.md`, journal des versions) et les règles du jeu touchées (comparées au SRD). Leurs remarques s'ajoutent au rapport ; une remarque bloquante ferme la porte jusqu'à sa correction.

## Règles de la Forge

- Un test instable n'est jamais mis de côté pour passer au vert : il se corrige (et s'inscrit au registre des tests instables tant qu'il n'est pas corrigé).
- Chaque défaut trouvé en production arrive avec le test qui l'aurait attrapé, et le cas d'usage qui lui manquait.
- Les captures de référence ne changent qu'avec l'accord de Julien, sur la planche avant/après.
- Seuls des outils de développement s'ajoutent (Pillow pour comparer les images, TypeScript pour vérifier les types) : rien dans le client, rien sur le serveur de production.
- La Forge ne tourne jamais en production ; elle n'appelle rien de payant (QA7 seulement avec la clé et le plafond que Julien désigne).

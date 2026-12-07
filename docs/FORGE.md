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
| Chantier | avant de rapporter une branche | Éclair avec **tous** les tests unitaires, plus QA4, QA5, QA6, QA8 (version courte, moins de 4 min), l'assemblage du client et les scénarios filtrés par `--e2e=<filtre>` | moins de 12 min |
| Version | avant chaque version | tout, sauf QA7 et l'endurance, scénarios complets (`--jobs=3`) | moins de 60 min |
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

`journal(texte)` écrit une ligne de progression ; `couvre` liste les éléments réellement vérifiés (clés ci-dessous) ; `ok` est faux si un problème bloque. Facultatif : `couche.ordre` (place dans le passage, 50 par défaut ; QA2 10, QA1 90 pour compter les `couvre` des autres), `avertissements` et `details` dans le résultat (montrés par le rapport ; `details.captures = [{ ecran, avant, apres }]` pour QA9). Le lanceur passe aussi `rapport` (dossier du rapport) et `couvertures` (les `couvre` des couches déjà passées). Chaque couche tourne dans son propre processus (`test/forge/lib/executer-couche.mjs`) ; une couche se lance seule par `node scripts/forge.mjs --couches=QA4`, ou directement (`node test/forge/couches/qa2-contrat-statique.mjs`).

| Code | Couche | Où |
| --- | --- | --- |
| QA1 | Catalogue des cas d'usage | `couches/qa1-catalogue.mjs` |
| QA2 | Contrat statique | `couches/qa2-contrat-statique.mjs` |
| QA3 | Moteur de règles par propriétés et mutation | prévue (lot 5) |
| QA4 | Contrat d'API | lot 0 (chantier forge-api) |
| QA5 | Fuite zéro par canaris | lot 0 (chantier forge-api) |
| QA6 | Banc du connecteur | lot 0 (chantier forge-connecteur) |
| QA7 | Évaluations avec Claude | seulement si Julien l'autorise (clé et plafond) |
| QA8 | Temps réel et concurrence | `couches/qa8-temps-reel.mjs` (lot 1, chantier temps-reel-v2) : diffusion filtrée par connexion (canaris dans les flux, présence, gestes en direct), courses (butin, votes, deux MJ, même texte), coupure et reprise exacte comparée à un flux resté ouvert, hasard et horloge de test, et les scénarios `test_temps_reel.py` (cinq navigateurs : soirée courte au niveau chantier, courte et longue la nuit) |
| QA9 | Affichage (captures, accessibilité, navigateurs) | prévue (lot 2) |
| QA10 | Données et exploitation | prévue (lot 1) |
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
- **Lint**, et **types** si `npm run typecheck` existe (ignoré proprement sinon).

Les exceptions justifiées sont dans `test/forge/donnees/exceptions-qa2.json` (une raison par ligne). Un vrai défaut se corrige, avec un test qui l'aurait attrapé.

## Rapport et porte de version (QA12)

Chaque passage écrit `forge-rapport/rapport.html` (une page autonome, sans script ni ressource extérieure), `rapport.md` et `rapport.json` : porte, couches et étapes (état, durée, chiffres), régressions par rapport au passage précédent (`precedent.json` : une couche verte devenue rouge, un problème nouveau, un chiffre qui recule ; les chiffres ne se comparent qu'entre passages du même niveau et de même portée, par exemple les mêmes fichiers de test touchés ou le même filtre de scénarios), problèmes, catalogue (éléments, cas, couverts et non couverts par genre, cas en attente), sous-contrôles de QA2, captures changées (place prévue pour QA9) et évolution des chiffres. Les sorties complètes sont dans `forge-rapport/journaux/`.

**Porte de version** : elle se juge au niveau Version (ou Nuit), sur un passage complet. Elle est verte quand toutes les couches et étapes sont vertes, que les scénarios ont tourné et qu'aucune couche attendue ne manque. **Une version ne se publie que porte verte** : `npm run forge -- --niveau=version --exiger-porte` rend 3 sinon, et le rapport passe devant Julien avec la version.

### Revue automatisée

À chaque version, en plus de la Forge, des agents relisent : le diff de la version (correction, sécurité, permissions côté serveur, échappement, parité), chaque capture qui a changé à côté de celle d'avant (planche avant/après de QA9), la documentation touchée (guides FR/EN aux mêmes clés, `docs/API.md`, journal des versions) et les règles du jeu touchées (comparées au SRD). Leurs remarques s'ajoutent au rapport ; une remarque bloquante ferme la porte jusqu'à sa correction.

## Règles de la Forge

- Un test instable n'est jamais mis de côté pour passer au vert : il se corrige (et s'inscrit au registre des tests instables tant qu'il n'est pas corrigé).
- Chaque défaut trouvé en production arrive avec le test qui l'aurait attrapé, et le cas d'usage qui lui manquait.
- Les captures de référence ne changent qu'avec l'accord de Julien, sur la planche avant/après.
- Seuls des outils de développement s'ajoutent (Pillow pour comparer les images, TypeScript pour vérifier les types) : rien dans le client, rien sur le serveur de production.
- La Forge ne tourne jamais en production ; elle n'appelle rien de payant (QA7 seulement avec la clé et le plafond que Julien désigne).

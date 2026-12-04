# Consignes communes aux équipes d'écrans (à lire en entier avant de coder)

Cinq équipes construisent les écrans **en parallèle** dans le même dépôt (`/home/claude/grimoire`). Pour ne pas se gêner :

## Ce que tu possèdes, et seulement ça
- Tes vues : `web/src/views/<fichier>.js` (liste dans ta consigne). Tes modules de tableau de bord : `web/src/widgets/<fichier>.js`.
- Tes fichiers partagés internes : préfixe `_` + nom d'équipe, ex. `web/src/views/_espace.js` (non enregistrés comme vues).
- Tes traductions : **un seul fichier** `web/src/i18n/parts/<equipe>.js` qui exporte `export default { fr: { … }, en: { … } }` (mêmes clés des deux côtés, préfixe de clé propre à ton équipe, ex. `espace.*`, `wiki.*`, `soiree.*`, `mj.*`, `outils.*`). Ne modifie pas `fr.js`/`en.js` ; tu peux réutiliser leurs clés existantes (`ui.*`, `vis.*`, `nav.*`…). Si tu as besoin d'une clé `nav.<vue>` pour ton onglet, mets-la dans ton fichier de morceau.
- Tes styles : `web/src/styles/<equipe>.css` (assemblé après `base.css` et avant les thèmes). Utilise UNIQUEMENT les variables de thème (`--bg`, `--surface`, `--ink`, `--muted`, `--brand`, `--accent`, `--line`, `--ok`, `--warn`, `--bad`, `--font-body`, `--font-title`, `--radius`, `--shadow`, etc. : voir `base.css` et un thème) : tes écrans doivent rester beaux dans les 18 thèmes. Préfixe tes classes (`.esp-…`, `.wk-…`, `.so-…`, `.mj-…`, `.ou-…`).
- Tes icônes : n'édite pas `core/icons.js` ; ajoute-les depuis ton fichier `_` avec `Object.assign(P, { nom: 'tracé SVG 24×24' })` (import `{ P }` de `../core/icons.js`), dessins originaux.
- Tes tests e2e : `test/e2e/scenarios/test_<equipe>.py` (Playwright Python, voir `test/e2e/lib.py`, `scenarios/test_real.py` pour un modèle sur le vrai serveur). Marque `real=True` les tests qui ont besoin du vrai serveur.
- Tes tests unitaires éventuels (logique pure) : `test/web/<equipe>.test.js` (node:test).

**Ne modifie jamais** `web/src/core/*`, `web/src/views/_shared.js`, `web/src/themes/*`, `web/src/i18n/fr.js|en.js`, `web/src/core/mock.js`, `server/*`, `shared/*`, ni les fichiers d'une autre équipe. Si tu as besoin d'un changement dans ces fichiers (fonction utilitaire, route serveur, champ), contourne proprement si possible et **décris le besoin précisément dans ton rapport** : l'orchestrateur l'intègre.
**Ne lance jamais git.**

## Assembler et tester sans gêner les autres
- Assemblage isolé : `GDG_DIST=$(mktemp -d) node scripts/build.mjs` ; tests : `python3 test/e2e/run.py <filtre> --isolated --real` (assemble dans un dossier temporaire, lance un vrai serveur avec les données de `scripts/dev-seed.mjs`). N'utilise pas `web/dist` directement.
- Si l'assemblage échoue à cause d'un fichier d'une autre équipe (ils écrivent en même temps que toi), attends une minute et relance ; ne touche pas à leur fichier.
- Comptes de démo (mot de passe `grimoire-demo`) : `julien` (admin, joueur, Tobin importé de Tobin HQ, français), `noah` (MJ, **anglais**), `remy` (joueur, français), `sarah` (joueuse, **anglais**), `visiteur` (invité, lecture seule).
- Tests unitaires serveur et règles : `npm test` doit rester vert.

## Règles de qualité (non négociables)
1. **Permissions** : le serveur les applique ; l'interface les reflète (n'affiche pas un bouton qu'on ne peut pas utiliser : `entry.canWrite`, `entry.mine`, rôle `ctx.campaign.role`, `character.access`). Un invité ne voit aucun bouton d'écriture.
2. **Privé par défaut** : toute création part en privé (ou selon `user.prefs.defaultVisibility`). La visibilité est toujours visible et modifiable d'un geste (puce « Privé / Au MJ / Groupe / Choisis »), avec confirmation avant de publier au groupe la première fois. Chaque élément partagé indique qui l'a publié.
3. **Deux versions natives** : tout texte via `t()`/`th()` ; tout terme de jeu via `term(en, fr)`/`termText()`/`srdTerm()` ; dates via `fmtDate`/`fmtRel`, nombres via `fmtNum`. En anglais : zéro mot français à l'écran (teste-le : compte `sarah` ou `noah`). Les messages du moteur de règles se demandent avec `{ lang: ctx.lang }`.
4. **Échapper** toute donnée (`ctx.esc`, `th`) ; Markdown via la fonction `md()` du cœur si elle existe (sinon décris le besoin) ; jamais d'`innerHTML` de données brutes.
5. **Ergonomie de table** : une saisie pendant la partie prend 5 secondes (gros boutons, focus automatique, Entrée valide, Échap ferme). Téléphone d'abord (390 px), PC ensuite (1366 px) : pas de débordement horizontal, cibles tactiles ≥ 40 px, navigation au clavier, `aria-*` et libellés, contraste respecté. États vides utiles (expliquent quoi faire, avec un bouton), squelettes de chargement, erreurs compréhensibles, confirmation avant toute action destructive, annulation (`ctx.pushUndo`) quand c'est possible.
6. **Temps réel et hors ligne** : lis les données par `ctx.use(path)` (le cache se met à jour tout seul sur les événements SSE) ; écris par `ctx.api.*` avec `{ queue: true }` pour les saisies rapides (file hors ligne + `Idempotency-Key`) ; gère le conflit 409 (`error.current`) en proposant « garder la mienne / prendre la leur / fusionner ».
7. **Performance** : pas de dépendance externe, pas de requête en boucle, listes paginées (`limit`, `cursor`), images en `loading="lazy"`.
8. **Le MJ garde la main** : rien ne divulgâche (créatures sans statistiques pour les joueurs, révélations au rythme du MJ).
9. **Préférences de Julien** : ne jamais proposer de répliques de jeu de rôle sauf si l'utilisateur l'a activé (`user.prefs.aiRpLines`) ; **jamais d'envoi Slack sans une confirmation explicite** montrant le texte exact ; ne jamais modifier une statistique de fiche sans le dire (toast ou ligne d'historique).
10. **Pas de marque de l'éditeur** (nom de la gamme, logo, illustrations officielles). Contenu de règles : SRD 5.2.1 seulement, avec l'attribution CC-BY-4.0 officielle (texte anglais exact) là où il est affiché.

## Références
- Contrat d'équipe : `docs/ARCHITECTURE.md`. API complète et conventions de `data` par type d'entrée : `docs/API.md`.
- Cœur client : lis `web/src/core/app.js` (ctx), `dom.js` (morph, sheet, form, confirm, toast), `api.js`, `store.js`, `i18n.js`, `router.js`, `shell.js`, `dashboard.js`, et les vues/modules existants (`views/settings.js`, `views/dashboard.js`, `widgets/perso.js`, `widgets/notes.js`) comme modèles.
- Moteur de règles : `shared/rules/index.js` (newSheet, derive, apply, ACTIONS, actionLabel, label, parseCommand, helpFor, rollDice, spellSlots…). Logique partagée : `shared/loot.js` (partage HAAG, dettes), `shared/synergies.js`, `shared/travel.js`, `shared/calendar.js`.
- Données SRD : `web/data/*.json` (servies sous `/data/…`), API `/api/srd/search` et `/api/srd/:kind/:id`.

## Rapport final (court, en français)
Fichiers créés, écrans et modules livrés (avec leur `id`), résultats des tests (e2e et unitaires), captures regardées, **besoins hors de ton périmètre** (cœur, serveur, autres équipes) décrits précisément, limites connues.

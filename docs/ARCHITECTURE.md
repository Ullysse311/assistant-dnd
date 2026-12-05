# Grimoire de la Guilde : architecture (contrat pour tous les développeurs)

Plateforme de groupe pour une campagne de jeu de rôle en SRD 5.2.1 (format West Marches) : un espace privé par joueur, une base commune, un antre du MJ, et un connecteur Claude (MCP + OAuth) par joueur. Successeur multi-joueurs de Tobin HQ (`/home/claude/tobinhq`, dont on réutilise le moteur de règles, l'UI et les données SRD).

## Règles d'or

1. **Les permissions se vérifient côté serveur, toujours.** Jamais de filtrage seulement côté client. Toute lecture d'entrées passe par `server/lib/perms.js`.
2. **Deux versions natives : française et anglaise.** La version française affiche les termes de jeu en anglais avec le français entre parenthèses (« **Cunning Action** (Ruse) », réglable ; VF 2024 d'AideDD) ; la version anglaise est 100 % anglaise, termes officiels du SRD seuls, jamais de français. Toute chaîne d'interface passe par `t('clé')` (fichiers `web/src/i18n/fr.js` et `en.js`, à parité, testés) et tout terme de jeu par `term(en, fr)`. Pas de texte en dur dans les vues. Le serveur traduit ses messages à la sortie (`server/lib/i18n.js`, langue de l'utilisateur ou `Accept-Language`) ; le moteur de règles reçoit `{ lang }`.
3. **Aucune dépendance front.** Le client est en JavaScript natif (modules ES) assemblé par esbuild. Pas de framework.
4. **Échapper toute donnée** insérée dans du HTML : `esc()` de `web/src/core/util.js`. Le Markdown passe par `md()` (sous-ensemble sûr).
5. **Chaque module a ses tests.** Serveur : `node --test test/server`. Règles : `node --test test/shared`. Interface : `python3 test/e2e/run.py`.
6. **Ne pas lancer `git`** si tu es un agent : l'orchestrateur committe. Ne modifie que les fichiers de ton périmètre ; si tu as besoin d'un changement ailleurs, écris-le dans ton rapport.
7. **Pas de marque de l'éditeur** (nom de la gamme, logo, illustrations officielles). Seuls des documents sous licence ouverte sont utilisés (SRD 5.2.1 par défaut, SRD 5.1, tous CC-BY-4.0 ; voir « Versions de règles »), chacun avec son attribution officielle (texte anglais exact, sans autre mention de l'éditeur).

## Pile technique

- Node.js ≥ 22.12, modules ES (`"type": "module"`), JavaScript + JSDoc.
- Serveur : Express 5, better-sqlite3 (WAL), helmet, express-rate-limit, cookie-parser, multer (fichiers).
- Temps réel : Server-Sent Events (`GET /api/campaigns/:cid/events`).
- Connecteur Claude : `@modelcontextprotocol/sdk` (Streamable HTTP) + serveur OAuth 2.1 maison (DCR, PKCE S256, refresh tournant).
- IA dans l'appli (facultative) : `@anthropic-ai/sdk`, clé du joueur sinon clé de la campagne, sinon fonction masquée.
- Notifications : Web Push (`web-push`, clés VAPID).
- Client : `web/src/**` → esbuild → `web/dist/app.js` + `web/dist/app.css`. PWA (manifest + service worker).
- Déploiement : Docker + Caddy (HTTPS automatique), volume `/data`.

## Arborescence

```
server/
  index.js            démarrage (lit la config, ouvre la base, écoute)
  app.js              createApp(ctx) → app Express (testable sans réseau)
  config.js           variables d'environnement (voir plus bas)
  db/index.js         openDb(file) + migrations (db/migrations/*.sql, ordre alphabétique)
  lib/                auth, perms, events (SSE), errors, validate, crypto, ids, audit (journal d'administration), login-limit
  services/           logique métier réutilisée par l'API REST, le MCP et l'IA
                      (entries, characters, campaigns, sessions, loot, combat, dice, srd, search…)
  routes/*.js         chaque fichier exporte `export default function (router, ctx) {}` ; chargés automatiquement
  mcp/                index.js (mountMcp, transport /mcp), oauth.js (serveur d'autorisation), tools.js (outils et prompts MCP), pages.js (connexion, consentement)
                      + routes/connector.js (GET/DELETE /api/me/connector) et db/migrations/002_oauth.sql
shared/
  rules/              moteur de règles SRD 5.2.1 (pur, sans DOM ni Node) utilisé par le client ET le serveur
  i18n-terms.js       termes EN/FR de jeu partagés
web/
  index.html, manifest.webmanifest, sw.js, icons/
  src/core/           dom (morph, sheet, toast, form), api (fetch + SSE + file hors ligne), store, router, i18n, theme, util
  src/views/          une vue par écran (auto-enregistrées via src/views/index.js)
  src/widgets/        modules du tableau de bord (auto-enregistrés via src/widgets/index.js)
  src/themes/         un fichier CSS par thème (variables), + base.css
  data/               données SRD (copiées de tobinhq/data)
test/
  server/*.test.js    tests API et permissions (node:test, serveur en mémoire)
  shared/*.test.js    tests du moteur de règles
  e2e/                Playwright (Python) : run.py + scénarios
deploy/               Dockerfile, docker-compose.yml, Caddyfile, scripts de sauvegarde/mise à jour, .env.example
docs/                 ARCHITECTURE.md, API.md, CHANGELOG.md (+ CHANGELOG.en.md : notes de version en anglais, pour l'aide), guides FR/EN :
                      GUIDE_DEPLOIEMENT.md, GUIDE_JOUEUR.md, GUIDE_MJ.md, CONNECTEUR_CLAUDE.md (+ .en.md), servis tels quels par l'aide intégrée
```

## Configuration (variables d'environnement)

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `PORT` | 3000 | port HTTP interne |
| `BASE_URL` | `http://localhost:3000` | URL publique (sert aux métadonnées OAuth et aux liens) |
| `DATA_DIR` | `./data` | base `grimoire.db`, fichiers envoyés `uploads/`, sauvegardes |
| `SECRET` | généré au premier démarrage dans `DATA_DIR/secret` | signature et chiffrement des clés API |
| `ANTHROPIC_API_KEY` | vide | clé IA par défaut pour le serveur (facultatif) |
| `AI_MODEL` / `AI_MODEL_FAST` | `claude-sonnet-5-5` / `claude-haiku-5-5` | modèles de l'IA dans l'appli |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | générés au premier démarrage | notifications push |
| `TRUST_PROXY` | 1 | derrière Caddy |
| `LOG_LEVEL` | info | |
| `OAUTH_EXTRA_REDIRECT_URIS` | vide | adresses de retour OAuth supplémentaires (séparées par des virgules) |
| `LOGIN_RATE_LIMIT` | 10 | tentatives de connexion **ratées** par minute et par IP (appli, invitations, liens de réinitialisation et page `/authorize` du connecteur) ; les réussites ne comptent pas |
| `LOGIN_ACCOUNT_LIMIT` | 30 | échecs de connexion sur un même compte en 15 minutes (toutes adresses) au-delà desquels les appareils inconnus sont ralentis (jamais de verrou dur : audit 2.0, M-1) |
| `LOGIN_ACCOUNT_SPACING` | 30 | secondes entre deux essais d'un appareil inconnu sur un compte qui a dépassé `LOGIN_ACCOUNT_LIMIT` ; un appareil connu (cookie `gdg_dev`) n'est pas ralenti |
| `MAX_UPLOAD_MB` | 8 | taille maximale d'un fichier envoyé |
| `SESSION_DAYS` | 60 | durée d'une session de connexion |
| `KEEP_APP_BACKUPS` | 5 | sauvegardes faites depuis l'appli (Réglages → Administration) gardées dans `DATA_DIR/backups` (1 à 50) |

## Modèle de données (SQLite)

Identifiants : chaînes aléatoires de 12 caractères (`newId()`), dates en ISO 8601 UTC (`now()`).

- `users(id, username UNIQUE, display_name, email, pass_hash, is_admin, lang, prefs JSON, created_at, last_seen_at, disabled)`
- `auth_sessions(id_hash, user_id, created_at, expires_at, ua)` — cookie `gdg_session` HttpOnly, SameSite=Lax, Secure en HTTPS
- `invites(token_hash, campaign_id, role, created_by, created_at, expires_at, used_by, used_at, note)`
- `campaigns(id, name, settings JSON, created_at)` ; `memberships(campaign_id, user_id, role ∈ gm|player|guest, joined_at, prefs JSON)`
- `characters(id, campaign_id, owner_id, name, sheet JSON, status ∈ active|retired|dead, share_group ∈ full|status|name, share_gm ∈ full|status, theme, version, created_at, updated_at)` + `character_revisions(id, character_id, sheet JSON, label, actor_id, created_at)`
- `entries(id, campaign_id, owner_id, type, title, body, data JSON, visibility ∈ private|gm|group|custom, collab 0|1, parent_id, session_id, character_id, pinned, version, created_at, updated_at, revealed_at, deleted_at)`
  - types : `note, npc, place, faction, item, quest, clue, creature, session, event, rumor, quote, handout, loot, collection, collection_item, map, pin, expedition, question, relation, stash, theory, calendar, debt, achievement, encounter, reminder, counter, table, list, shop` (conventions de `data` : `docs/API.md`)
  - `entry_acl(entry_id, user_id)` pour `custom` ; `entry_links(from_id, to_id, kind)` ; `entry_revisions(id, entry_id, editor_id, title, body, data, created_at)` ; `comments(id, entry_id, author_id, body, created_at, deleted_at)` ; `votes(entry_id, user_id, value)`
- `dice_rolls(id, campaign_id, user_id, character_id, label, expr, result JSON, visibility, created_at)`
- `combats(id, campaign_id, state JSON, status ∈ active|ended, version, created_by, created_at, updated_at)`
- `notifications(id, user_id, campaign_id, kind, payload JSON, read_at, created_at)` ; `push_subscriptions(user_id, endpoint UNIQUE, keys JSON, created_at)`
- `activity(id, campaign_id, actor_id, verb, entry_id, character_id, created_at)` (filtré par les mêmes permissions que l'entrée liée)
- `secrets(scope ∈ user|campaign, scope_id, kind, enc_value, created_at)` (clés API chiffrées AES-256-GCM)
- `assets(id, campaign_id, owner_id, mime, size, sha256, visibility, entry_id, created_at)` ; fichiers dans `DATA_DIR/uploads/<id>`
- `idempotency(key, user_id, status, body, created_at)` (rejeu sûr des écritures hors ligne)
- 2.0 (migration 005, additive) : `admin_audit(id, actor_id, action, target_user_id, campaign_id, detail JSON, created_at)` (journal d'administration, sans clé étrangère : rien ne s'y perd ; `actor_id` NULL = ligne de commande), `password_resets(token_hash, user_id, created_by, created_at, expires_at, used_at)` (liens de réinitialisation à usage unique, hachage seul), `display_tokens(token_hash, campaign_id, label, created_by, created_at, last_used_at, revoked_at)` (écran de table, hachage seul)
- OAuth : `oauth_clients(client_id, secret_hash, name, redirect_uris JSON, metadata JSON, created_at)`, `oauth_codes(code_hash, client_id, user_id, redirect_uri, code_challenge, scope, resource, expires_at, used_at)`, `oauth_tokens(token_hash, kind ∈ access|refresh, client_id, user_id, scope, family, expires_at, revoked_at, created_at, last_used_at)`

## Permissions (server/lib/perms.js)

Lecture d'une entrée par l'utilisateur `u` membre de la campagne (rôle `r`) :

| visibility | lisible par |
| --- | --- |
| `private` | l'auteur seul (même pas l'administrateur ni le MJ) |
| `gm` | l'auteur et les MJ de la campagne |
| `group` | tous les membres (joueurs, MJ, invités) |
| `custom` | l'auteur et les utilisateurs listés dans `entry_acl` |

Écriture : l'auteur ; pour une entrée `group` avec `collab = 1` (page de wiki commune), tout membre `player` ou `gm` ; le MJ peut modérer (modifier/masquer) toute entrée `group`. Un invité (`guest`) n'écrit jamais. Une entrée supprimée (`deleted_at`) n'est visible que de son auteur (corbeille). Le filtre SQL unique est `perms.entryReadableSql()`.

Personnages : l'auteur voit tout. Les autres membres voient selon `share_group` (`full` = fiche, `status` = nom, classe, niveau, état de santé en mot, `name` = nom seul). Les MJ selon `share_gm` (défaut `full`). `perms.projectCharacter(char, viewer, role)` produit la vue autorisée.

## Versions de règles (settings.ruleset)

- Registre : `shared/rulesets.js` (module pur). Chaque version a un identifiant (`srd52`, `srd51`), sa licence, son attribution, son dossier de données (`data` : `''` pour le SRD 5.2.1 à la racine de `web/data`, `rulesets/<id>` sinon) et son moteur (`engine`).
- Données : mêmes fichiers et mêmes champs que le SRD 5.2.1 (`srd-sorts.json`, `srd-monstres.json`, `srd-objets.json`, `srd-equipement.json`, `srd-regles.json`, `srd-classes.json`, `srd-index.json`), plus le genre `historique` (`srd-classes.json` → `backgrounds`) et les colonnes des tables de classe (`classes[].cols`). Les versions tirées de la base ouverte Open5e sont produites par `node scripts/rulesets/open5e.mjs --src <open5e-api/data/v2> --ruleset <id>` (refuse un document dont la licence n'est pas ouverte) et versionnées dans le dépôt.
- Campagne : `settings.ruleset` est validé par `campaigns.checkSettings` (création et modification ; valeur inconnue = 400) ; une campagne créée sans choix, et toute campagne antérieure, est en `srd52`. Seul le MJ (ou l'administrateur) le change.
- Ce qui suit la version de la campagne : compendium « Règles », monstres (rencontres, combat, bestiaire, écran du MJ), objets magiques du trésor selon le FP (Générateurs ; logique pure `web/src/views/_tresor-logic.js`, tables originales), rencontres aléatoires (`_mj-random.js` : milieux déduits du nom, du type et des vitesses, tirage dans le budget 2024), mise à l'échelle des monstres et FP estimé (`_mj-scale.js` : repères par FP tirés des monstres de la version, lissés et croissants ; écran `_echelle.js`), info-bulles de règles (`_peek.js` / `_peek-logic.js` : `[[Nom]]` résolu au rendu par `md()` via `refOf`, aperçu des éléments `data-srd="genre:id"`, helper `srdRef(ctx, genre, id, html)`), filtres multicritères du compendium (`_regles-filtres-logic.js` : critères lus dans `srd-sorts/monstres/objets.json` et le champ `f` de `/homebrew/index`, valeurs proposées selon les données), listes de fiches de règles (`_listes.js` / `_listes-logic.js` : entrées de type `list`, export Markdown et CSV côté client), marchand (`_marchand.js` / `_marchand-logic.js` : boutique tirée selon la taille du lieu dans l'équipement, les objets magiques et les sorts de la version, entrées de type `shop` tenues par le MJ ; achat et annulation côté serveur par `services/shops.js`, qui passe par l'action `buy` du moteur), recherche de campagne, connecteur Claude (`srd_lookup`, `srd_get`, `search`) et IA. Serveur : `services/srd.js` (`rulesetFor(ctx, cid)`, option `{ ruleset }` de `search/get/all/available`, `attributionOf`), `GET /api/srd/*?ruleset=<id>`. Client : `web/src/core/ruleset.js` (`refUrl`, `refKey`, `srdApi`), réglé à chaque rendu d'après la campagne affichée.
- Jeux ouverts : `a5e` (Level Up A5E, CC-BY-4.0 : sorts, objets magiques — repris du format v1 d'Open5e par `open5eV1` —, dons, historiques, états, classe de Maréchal) et `bfrd` (Black Flag BFRD 0.2, ORC : 16 classes et sous-classes, créatures). `fill: 'srd51'` complète au moment de la conversion les genres absents (et les classes manquantes) avec le SRD 5.1 ; l'attribution du registre joint alors celle du SRD 5.1 (paragraphes séparés par une ligne vide, affichés l'un sous l'autre). Les identifiants restent ceux des fiches (`fireball`, `accelerando`) ; noms français repris du SRD 5.2.1 quand l'identifiant existe.
- Ce qui reste en SRD 5.2.1 : le moteur de règles (fiche, création guidée, montée de niveau, sorts de la fiche) et le budget de rencontre (`useRules`). Une version à moteur `reference` le dit au MJ dans ses réglages.

## Contenu maison (version personnalisée)

- Table `homebrew` (migration 008, additive) : une fiche par ligne, `kind` parmi `sort`, `monstre`, `objet`, `equipement`, `classe`, `sousclasse`, `don`, `espece`, `historique`, `regle`, `data` au format exact des fichiers SRD du genre, `slug` unique par campagne et genre (référence `hb-<slug>`), `published`, `version` (conflit 409 sur `ifVersion`).
- Service unique `services/homebrew.js` : `normalize(kind, data)` valide et borne chaque champ (champs inconnus retirés ; monstre : PX, bonus de maîtrise et initiative calculés), `create/update/remove`, `importItems` (tout ou rien, message « Fiche n° N : … »), `exportAll` (format `grimoire-homebrew`), `search/getRef/indexRows` qui fusionnent contenu maison et version de règles de la campagne.
- Permissions : lecture par les membres, fiches publiées seulement ; brouillons et écritures : MJ (ou administrateur). Les statistiques d'un monstre maison suivent la règle de visibilité des monstres du SRD (`srdStatsRule`) : sinon nom, taille et type.
- `settings.homebrewOnly` : liste de genres pour lesquels la table ne voit que le contenu maison (validée par `campaigns.checkSettings`).
- `settings.hiddenRefs` (`{ genre: [ids] }`, 1000 au plus, `homebrew.checkHidden`) : fiches précises de la version masquées par le MJ. Serveur d'abord : `homebrew.search` et `getRef` (via `hiddenFilter` / `isHiddenRef`) les retirent pour un joueur (fiche : 404 `ref_hidden`) et les marquent `hidden` pour le MJ ; la recherche de campagne, le connecteur (`srd_lookup`, `srd_get`) et l'IA intégrée (`ai.js`) passent par là. Écriture : `PUT /reference/:kind/:id/hidden` (`homebrew.setHidden`, MJ, transaction) ou `PATCH` des réglages. Client : `core/ruleset.js` (`hiddenRefs()`, `isRefHidden()`, lus des réglages de la campagne affichée) et logique pure `views/_masquer-logic.js` (`applyHidden` : joueur sans, MJ marqué ; `withoutHidden` : tirages sans, pour tous) appliquée au compendium (`regles.js useIndex`, fiche : message sans requête pour un joueur, bouton et bandeau pour le MJ), aux info-bulles (`_peek.js`, `nameMap(…, hidden)`), aux listes (`_listes.js`), à la création guidée et à la montée de niveau (espèces, historiques, classes, sorts proposés), aux sorts à ajouter (`sorts.js`), au trésor, au marchand et aux rencontres aléatoires ; panneau du MJ `views/_masquer.js` (Réglages → Campagne). Les fiches des personnages ne sont pas touchées ; la création n'est pas refusée côté serveur pour une fiche masquée (le masquage restreint ce qui est proposé).
- Points d'entrée : `/api/campaigns/:cid/homebrew*` (gestion) et `/api/campaigns/:cid/reference/*` (compendium fusionné, utilisé par le client dans une campagne via `srdApi`), recherche de campagne, connecteur (`srd_lookup`, `srd_get`, `search`), monstres de l'appli (`loadMergedMonsters`). Un contenu maison ne porte pas d'attribution CC : il est marqué « Contenu maison de la campagne ».
- Client : panneau du MJ `web/src/views/_maison.js` (Réglages → Campagne), logique pure `_maison-logic.js` (formulaires ↔ format SRD, lecture d'un fichier d'import).
- Coller un bloc de texte : logique pure `web/src/views/_coller-logic.js` (sans DOM, testée par `test/web/coller.test.js`). `cleanLines` nettoie la copie (ligatures, insécables, césures, Markdown), `detectKind`/`detectLang` reconnaissent monstre ou sort et la langue, `parseMonster` (ligne de type, intitulés, tableau de caractéristiques 2024 ou en-tête 2014, sections et lignes « Nom. Texte ») et `parseSpell` (ligne de niveau, intitulés, paragraphes, emplacement supérieur) rendent une fiche au format des données SRD avec `found`/`missing`. Les champs structurés suivent la convention des données (anglais, pieds) grâce aux termes de `shared/i18n-terms.js` ; les textes restent dans la langue collée. Le panneau ouvre `editForm` pré-rempli (`prefill`) ; le formulaire d'un monstre ou d'un sort a sa zone de collage (champs remplis seulement, marques `.hbp-filled`/`.hbp-missing`). Rien côté serveur : l'enregistrement reste `POST /homebrew`, validé par `normalize`.

## Administration, écran de table, bonus du MJ (2.0)

- **Administration** (`server/services/admin.js`, `routes/admin.js`, `lib/audit.js`) : réservée aux administrateurs (`ctx.mw.admin`). Toute écriture exige `confirm: true` et écrit `admin_audit`. Invariants : jamais le dernier administrateur actif (ni bloqué, ni retiré) ; un administrateur ne se bloque pas ; se retirer l'administration exige son identifiant retapé ; une campagne garde au moins un MJ. Bloquer ou déconnecter coupe les sessions, les jetons et codes OAuth et les flux SSE (`revokeEverywhere`). La CLI (`scripts/admin.mjs`) passe par les mêmes services et journalise ses actions.
- **Écran de table** (`services/display.js`, `routes/display.js`) : acteur fictif (`role: 'guest'`, `isGm: false`, identifiant `display:<ref>` qui n'est celui d'aucun compte) ; lectures limitées à `visibility = 'group'` ; combat projeté comme pour un non-MJ puis réduit (ni PV chiffrés, ni CA, ni notes, ni journal) ; aucune route d'écriture.
- **Dés sur l'écran de table** : `display.dice` (`GET /display/:token/dice`) lit `dice.publicRolls` (requête limitée à `visibility = 'group'` : un jet privé ou « au MJ », même du MJ, ne sort jamais ; l'avis SSE d'un jet « au MJ » ne part qu'au lanceur et aux MJ, donc jamais à l'écran) et applique `settings.tvDice` (`campaigns.checkTvDice` à l'écriture, `tvDiceSettings` à la lecture : afficher, combat seulement — jets depuis le début du combat actif —, durée, taille) ; pas d'identifiant de compte ni de personnage (`who.key` = hachage campagne + compte). Module pur partagé `shared/dicelook.js` : palette, matières, couleur des chiffres (contraste WCAG), `normalizeLook`/`cleanLook` (`user.prefs.diceLook`, nettoyé par `users.updateProfile`), `assignLooks` (« Ma couleur » sinon une couleur libre dans la campagne, MJ en ciel étoilé), `natureOf`, `critOf` (coup critique et échec automatique pour une attaque seulement), `facesOf` (faces du moteur, sinon lecture du détail d'un ancien jet). Le moteur de dés (`shared/rules/dice.js`) renvoie `faces` (`x` = dé écarté, `n` = soustrait) sans changer aucun calcul.
- **Bonus du MJ** (`services/bonuses.js`) : seul chemin par lequel un MJ écrit dans la fiche d'un joueur (`sheet.bonuses`, `source: 'gm'`) : révision, activité, notification.
- **Sauvegardes depuis l'appli** (`services/backups.js`, `lib/tar.js`, routes `/api/admin/backups`) : administrateurs seulement ; archive au format de `deploy/backup.sh` (copie cohérente à chaud de la base par `scripts/backup.mjs`, uploads, secret, clés push ; sans `deploy/.env`) dans `DATA_DIR/backups`, rotation (`KEEP_APP_BACKUPS`) ; téléchargement avec le mot de passe redemandé ; chaque geste au journal. La restauration reste en ligne de commande (`deploy/restore.sh <archive>`). Le bilan de santé (`services/health.js`) reconnaît ces archives sans masquer une sauvegarde quotidienne arrêtée.
- **Journal d'administration en temps réel** : chaque ligne de `admin_audit` envoie `{ kind: 'admin' }` (sans donnée) aux administrateurs actifs connectés (`hub.publishAll`).
- **Fiche calculée pour Claude** (`services/sheetsummary.js`) : `derive()` résumé pour l'IA dans l'appli et `get_character` du connecteur.

## Aide intégrée

- **Source unique : les guides de `docs/`** (joueur, MJ, connecteur, déploiement, en français et en anglais) et les journaux des versions. Rien n'est recopié dans le client : le serveur lit les fichiers (cache invalidé quand un fichier change) et la logique pure `shared/help.js` (sans DOM ni Node, partagée) les découpe en sections `##` / `###` (`parseGuide` : titres des blocs de code ignorés, identifiants en double suffixés, renvoi vers l'autre langue retiré).
- **Clés stables** : sous un titre, un commentaire invisible sur GitHub `<!-- aide: fiche sac -->` donne à la section des clés **identiques en français et en anglais** (testé par `test/shared/help.test.js`). Une clé est l'identifiant d'une vue (`fiche`, `ecran-mj`), `settings/<section>` pour une section des réglages, ou une clé propre (`tv`, `versions`, `mises-a-jour`…). Elles servent aux liens profonds (`#/c/<cid>/aide/<guide>/<clé ou identifiant de titre>`, le même lien dans les deux langues), à l'aide de chaque écran (`helpKeysOf` → `sectionForKeys`, guides dans l'ordre du rôle) et aux boutons « Ouvrir : … » (`chipsFor`, `VIEW_OF_KEY`, selon le rôle et les droits). Un guide modifié garde ses clés : en ajouter une se fait dans les deux langues.
- **Droits (serveur)** : `canReadGuide` — guide du joueur et du connecteur pour tous, guide du MJ pour un MJ d'au moins une campagne ou un administrateur, guide de déploiement pour un administrateur. `services/help.js` applique la règle à `GET /api/help` (index découpé, filtré, dans la langue demandée ou celle du compte) et à `GET /api/docs/:name` (403 sinon). Les liens Markdown d'un guide vers un autre (`GUIDE_MJ.md#…`) deviennent des liens de l'appli, ou du texte seul si le compte ne peut pas lire la cible (`rewriteDocLinks`).
- **Recherche** côté client dans l'index reçu (`searchHelp` : mots pliés sans accents, en début de mot, tous les mots sinon tous sauf un, titre et expression entière favorisés, léger avantage au guide du rôle ; extraits surlignés `snippet`), plus les tutoriels (`searchTutos`).
- **Nouveautés** : `releaseNotes(journal, version)` prend la section `## X.Y.Z (date) — titre` de la version en service (`CHANGELOG.en.md` pour l'anglais : notes orientées joueurs, MJ et administrateur ; la section « Prochaine version » n'est jamais montrée) et ses points forts (début en gras des puces). Proposées une fois par compte après une mise à jour (préférence `seenVersion`, point d'extension `setNewsHook` de `core/tour.js` ; jamais en mode démo ni pendant les tests, sauf `?news=1`) ; un compte neuf ne les reçoit pas (la visite de la 2.0 marque la version vue).
- **Premiers pas** : `GET /api/campaigns/:cid/first-steps` compte en SQL ce que l'acteur a fait (`services/help.js firstStepsOf`), `firstSteps(rôle, faits)` coche les cases ; relus sur les événements temps réel `entry`, `character`, `dice`, `homebrew`, `member`. Rangés par la préférence de campagne `firstSteps: 'hidden'`.
- **Client** : vue `views/aide.js` (accueil : premiers pas, nouveautés, tutoriels, guides, questions fréquentes, visibilités, raccourcis, commandes ; guide : sommaire ; chapitre : section `##` et ses `###`, lien à copier par titre, chapitres voisins ; nouveautés ; résultats de recherche), `views/_aide.js` (index en cache `GET /api/help`, aide de l'écran — « ? » de l'en-tête (`core/shell.js`) et touche `?` hors saisie —, cartes des premiers pas sur l'accueil de Ce soir du joueur et l'écran du MJ, nouveautés, bulle des tutoriels), logique pure `views/_aide-logic.js` (testée par `test/web/aide.test.js`).
- **Tutoriels** (`TUTOS` de `_aide-logic.js`) : par rôle, une suite d'étapes `{ k, view, id?, params?, target?, when? }` ; textes `aide.tuto.<id>.<k>.t|b` (`i18n/parts/aide.js`). La bulle `#coach` et son anneau sont posés hors de `#app` (le rendu des écrans n'y touche pas), redessinés après chaque rendu (`shell.hooks.afterRender`) ; l'état est gardé pour l'onglet (`sessionStorage gdg.coach`), les tutoriels finis par compte sur l'appareil (`localStorage gdg.tutos.<id>`). Une étape mène à son écran (« Ouvrir : … »), entoure l'élément `target` s'il est affiché (sinon un mot le dit) ; une étape `when: 'admin' | 'notAdmin'` remplace son équivalent selon le compte. Un tutoriel s'arrête si l'on change de campagne.

## Services (server/services/*) : la seule porte d'accès aux données

Chaque fonction prend `(ctx, actor, …)` où `actor = { user, campaignId, role }` et applique les permissions. L'API REST, les outils MCP et l'IA appellent les MÊMES services. Exemples : `entries.list(ctx, actor, {type, q, limit, cursor})`, `entries.get`, `entries.create`, `entries.update(…, {ifVersion})`, `entries.setVisibility`, `entries.remove`, `characters.applyAction(ctx, actor, id, action, args)` (utilise `shared/rules`), `search.query(ctx, actor, q)`.

## API REST

Préfixe `/api`. JSON. Écritures : en-tête obligatoire `X-Grimoire: 1` (anti-CSRF) et facultatif `Idempotency-Key`. Erreurs : `{ error: { code, message } }` avec codes HTTP 400/401/403/404/409/413/429.
Principales routes : `POST /api/auth/login|logout|register(invite)`, `GET /api/me`, `GET /api/campaigns`, `GET /api/campaigns/:cid`, `…/members`, `…/invites`, `…/entries`, `…/entries/:id`, `…/characters`, `…/characters/:id/actions`, `…/search`, `…/events` (SSE), `…/dice`, `…/combat`, `…/ai/chat`, `GET /api/srd/*`.

## Événements temps réel (SSE)

`event: change` avec `data: {"kind":"entry"|"character"|"combat"|"member"|"notification","id":"…","action":"created|updated|deleted"}`. Le serveur n'envoie un événement d'entrée qu'aux connexions qui peuvent la lire (le client recharge alors l'élément par l'API). `event: ping` toutes les 25 s.

## Connecteur Claude (MCP)

- Point d'entrée : `POST/GET/DELETE /mcp` (Streamable HTTP, sans état côté transport, une instance de serveur MCP par requête liée à l'utilisateur du jeton).
- Sans jeton valide : `401` + `WWW-Authenticate: Bearer resource_metadata="<BASE_URL>/.well-known/oauth-protected-resource"`.
- Métadonnées : `/.well-known/oauth-protected-resource` (et `/.well-known/oauth-protected-resource/mcp`) avec `resource = <BASE_URL>/mcp`, `authorization_servers = [<BASE_URL>]` ; `/.well-known/oauth-authorization-server`.
- Points OAuth à la racine : `/authorize` (page de connexion + consentement, affiche l'hôte de redirection), `/token` (form-urlencoded), `/register` (DCR, JSON), `/revoke`. PKCE S256 obligatoire. Redirections acceptées : `https://claude.ai/api/mcp/auth_callback`, `https://claude.com/api/mcp/auth_callback`, et boucle locale `http://localhost:*` / `http://127.0.0.1:*` (port ignoré). Redirection d'autorisation avec `iss` (RFC 9207). Jeton d'accès 1 h, refresh 60 jours tournant (`invalid_grant` si réutilisé ; réutilisation = révocation de la famille, sauf une fois dans les 60 s qui suivent la rotation si la famille est vivante : nouveaux jetons, puis la première branche qui sert ferme l'autre). `/revoke` d'un jeton d'accès ou de renouvellement avec le `client_id` révoque la famille ; sans `client_id`, le seul jeton ; `client_id` inconnu : rien. `LOGIN_RATE_LIMIT` : un seul compteur d'échecs par IP pour `/api/auth/login`, les invitations, les liens de réinitialisation et `/authorize`, plus un délai par couple (compte, adresse) et un ralentissement par compte pour les appareils inconnus (`LOGIN_ACCOUNT_LIMIT`, `LOGIN_ACCOUNT_SPACING`, cookie d'appareil connu `gdg_dev`) (`server/lib/login-limit.js`). Portées : `grimoire`, `offline_access`.
- Les outils MCP appellent les services avec l'utilisateur du jeton : Claude ne voit jamais plus que ce joueur.

## Client

- Routage par hash simple (`#/c/<cid>/wiki/<id>`).
- `api.js` : `api.get/post/patch/del`, file d'attente hors ligne persistée (localStorage) avec `Idempotency-Key`, reconnexion SSE.
- `dom.js` : `morph(el, html)` (clé de réconciliation `data-key`), `UI.sheet`, `UI.form`, `UI.toast`, `UI.confirm` (repris de Tobin HQ, corrigés).
- Délégation d'événements : `data-a="action"` + table `ACT` par vue ; formulaires `data-form`.
- Thèmes : classe `theme-<id>` sur `<html>`, variables CSS (`--bg`, `--surface`, `--ink`, `--muted`, `--brand`, `--accent`, `--line`, `--ok`, `--warn`, `--bad`, `--font-body`, `--font-title`, `--radius`, `--shadow`, textures facultatives `--texture`).
- Tableau de bord : grille de widgets par page, disposition enregistrée par utilisateur et campagne (`memberships.prefs.dashboard`).
- Écran du MJ, panneau **Outils** (`_mj-outils.js`, logique pure `_mj-outils-logic.js`) : minuteur gardé dans le navigateur (`localStorage` « gdg.mjTimer.<campagne> », sonnerie planifiée au chargement du module, horloge mise à jour par minuterie sans rendu), monnaie calculée côté client, compteurs = entrées `counter` du MJ (`counterStep(ctx, e, dir, { to })` pour la remise à la valeur de départ). Son `bell` (`core/sound.js`, `play(name, { force })`).
- Temps qui passe et météo (`_temps.js`, logique pure `_temps-logic.js`) : `settings.clock` de la campagne (écrit par le MJ, lu par tous) ; instant absolu = jour de la date en jeu × 1440 + minute, si bien qu'avancer le calendrier (`voyage.js`, `daysPatch`) fait aussi passer les torches et les sorts ; météo par tables originales (climat, saison, suite d'un jour à l'autre), règles liées résolues dans la version de la campagne (`resolveRule`) ; carte dans Voyage et sur l'écran du MJ, ligne compacte dans le calendrier.
- Passé du personnage (création guidée, `_perso-creation.js` ; logique pure `_passe-logic.js`) : tables originales en paires `[fr, en]` (même tirage, même idée dans les deux langues ; français sans accord visant le personnage), lignes propres à l'espèce (naissance), à la classe (vocation) et à l'historique (événements) ; l'état de la création garde le texte de chaque ligne (modifiable, relance d'une ligne en évitant les idées déjà là, annulation du dernier « Tout tirer » dans la feuille, où un message bref ne serait pas cliquable) ; `storyMarkdown` le met en forme (titre `##`, une puce par ligne, texte libre) et `choicesFromState` le passe en `notes` à `buildCharacter`, donc dans `sheet.notes`.
- Dés animés (`_des-fx.js` : dés en SVG original, six matières, carte d'un jet, animation, calque de l'écran de table, petite carte du lanceur ; logique pure `_des-logic.js` : file des cartes — une par jet, au plus 6/4/2 selon la taille, un seul candidat par joueur pour garder l'ordre, critiques puis attaques, sauvegardes, initiative et mort d'abord, jets de plus de 15 s seulement à l'historique — et grille ; styles `src/styles/des.css`). Écran de table (`tv.js`) : le calque est posé sur `<body>` hors du rendu de la vue (un nouveau rendu ne coupe pas une animation), l'historique est rendu par la vue (`tvHistoryHtml`). Dans l'appli, `afterRoll` (appelé par `_espace.js rollDice`, `des.js`, `_soiree-tour.js rollInitiative`) joue le son (`prefs.diceSound`, sinon « Sons » ; `crit` et `fumble` dans `core/sound.js`) et montre la petite carte (`prefs.diceAnim`, aucun clic intercepté). Animations réduites (réglage « Animations » ou `prefers-reduced-motion`) : carte figée tout de suite (`data-motion="reduced"`). Réglages → **Apparence des dés** (`_des-reglages.js`) ; réglages du MJ dans le panneau Écran de table (`_mj-tv.js`).
- Fiches imprimables (`imprimer.js`, logique pure `_imprimer-logic.js`, styles `src/styles/imprimer.css`) : vue `#/c/<cid>/imprimer/<genre>/<id>` (genres `sorts`, `sort`, `liste`, `monstre`, `rencontre` réservé au MJ, `aide`), aperçu A4 à l'écran puis impression du navigateur (`window.print()`, aucune bibliothèque PDF). Les données passent par les routes habituelles, qui appliquent déjà les droits : `srdApi` (version de la campagne et contenu maison, statistiques maison masquées par le serveur), `/entries/:id` (liste, rencontre), `/characters` (fiche lisible) ; les statistiques des monstres suivent en plus `useSrdStats().canSee()`, comme le compendium. Page nommée `@page grimoire-print` (A4, marges 10 × 8 mm) posée par `page:` sur chaque `.pr-sheet`, pour ne pas toucher la `@page` globale du livre ; en impression, `body:has(.view-imprimer)` masque le reste de l'appli. Cartes 63 × 88 mm, 9 par page, traits de coupe en bordures (imprimés sans « graphismes d'arrière-plan ») ; la place du texte est estimée par `planCard()` (trois tailles de police, capacités en lignes calibrées dans Chrome sur les 1 348 sorts des quatre versions, libellés français), puis le texte passe sur des cartes « (suite) » ou est coupé avec renvoi ; `overflow: hidden` en filet de sécurité. Polices fixes à l'impression (Atkinson Hyperlegible Next, Bitter), noir sur blanc quel que soit le thème. Points d'entrée : Mes sorts, menu ⋯ de la fiche, fiche d'un sort ou d'un monstre des Règles, Règles → Listes, cartes des rencontres.
- Cartes (`carte.js`, éditeur `_carte-edit.js`, rendu SVG `_carte-render.js`, zoom et gestes `_carte-stage.js` ; données et projection `shared/mapdata.js`, générateurs `shared/mapgen.js` ; serveur `services/cartes.js`). Toute grille (cases carrées ou hexagones) accepte les deux familles de lettres (souterrain et extérieur) ; `grid.pal` retient la palette de l'éditeur ; les générateurs (donjon, grotte, région) tracent leur plan en colonnes et lignes et le posent sur l'une ou l'autre forme (`gen.grid`) ; `convertModel` reporte une carte sur l'autre forme (même étendue, chaque case reprend la lettre sous son centre, éléments et brouillard suivent). Éditeur 2.2 : outil **Sélectionner** par défaut (`pickAt` : étiquette, symbole, salle, zone peinte `zoneCells` ; repères saisis par `_carte-stage.js` `grab`), déplacement qui garde la forme d'un groupe de cases (`shiftCell`, coordonnées axiales en hexagones) en une seule étape d'annulation par geste (`beginDrag`/`endDrag`), suppression d'un seul élément, gomme « éléments » ou « cases ». **Historique unique par carte** (`ed.undo`/`ed.redo`, 80 étapes) : instantanés du modèle et opérations du serveur portant leurs fonctions `undo()`/`redo()` (`pushOp` : repère déplacé ou supprimé) ; l'éditeur et son historique restent en mémoire entre les modes et les cartes (`syncEditor` reprend la version du serveur quand rien n'attend) ; raccourcis valables dans toute la vue (`installKeys` : Ctrl+Z/Y, Suppr, Échap, V, E, 1 à 9), sauf dans un champ ou une feuille ouverte. **Générer à nouveau** (`regenMerge`) reconnaît ce qui vient de la génération d'origine en la recalculant (même graine : mêmes identifiants, mêmes cases) et garde le reste (`handmade` le compte). Les permissions ne changent pas : projection et garde d'écriture côté serveur (`fullMapView`, `projectEntryData`, `guardMapWrite`).
- **Plateau de jeu des cartes** (2.2 : `shared/board.js` validation, opérations `applyBoardOp`, règle `measure`, gabarits `templateCells`, **projection `projectBoard`** ; serveur `services/board.js`, routes `GET/POST …/entries/:id/board` ; client `_carte-board.js` (calque, gestes, panneau, feuille d'ajout, lien combat) et `_carte-tokens.js` (dessin SVG sans état, partagé avec l'écran de table `tv.js`)). Le plateau vit dans `map.data.board` mais n'est **jamais écrit par `PATCH` de l'entrée** (`guardMapWrite` le garde tel quel) **ni servi avec elle** (`projectEntryData` le retire) : une écriture du plateau ne change pas la version de la carte (l'éditeur du MJ n'est pas dérangé). Lecture = droit de lire la carte puis projection pour qui n'est ni auteur ni MJ : jetons cachés, jetons liés à un combattant caché du combat en cours (`hiddenCombatants`), jetons non-PJ sous le brouillard, `note` et `srd` retirés ; l'écran de table (`display.js` `boardView`, carte `board.tv` publiée au groupe) reçoit la même projection. Écriture = auteur ou MJ, sauf `move` : le joueur qui contrôle le jeton (`ctrl`) si `playersMove`. Temps réel : `{ kind: 'board', id }` filtré par `canReadEntry` ; le client relit le plateau (`store.js` : `board`, et tous les plateaux sur un événement `combat`, la projection dépendant des combattants cachés). Glisser : la case visée part au serveur au plus toutes les 250 ms (les autres voient le jeton avancer), la pose finale à la fin du geste. Scène : `will-change` seulement pendant un geste (`_carte-stage.js`), la carte et les jetons sont redessinés nets au zoom.

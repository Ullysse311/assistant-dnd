# API REST du Grimoire (référence pour le client et les intégrations)

Toutes les routes sont sous `/api`, en JSON. Session par cookie `gdg_session` (HttpOnly).
Écritures (POST, PATCH, PUT, DELETE) : en-tête **`X-Grimoire: 1` obligatoire**, `Idempotency-Key: <uuid>` conseillé (rejeu sûr des saisies hors ligne).
Erreurs : `{ "error": { "code", "message", ...extra } }`. Codes : 400 `bad_request` (ou un code précis), 401 `unauthorized`, 403 `forbidden`, 404 `not_found`, 409 `conflict` (avec `current` : la version actuelle), 412 `ai_unavailable` / `slack_unconfigured`, 413 `too_large`, 429 `rate_limited`.
Concurrence : `PATCH` d'entrée et `PUT` de fiche acceptent `ifVersion` (corps) ou `If-Match: <version>`.

`:cid` = identifiant de campagne. Tous les objets ont des identifiants de 12 caractères et des dates ISO UTC.

## Comptes

| Méthode | Route | Corps / requête | Réponse |
| --- | --- | --- | --- |
| POST | `/auth/login` | `{ username, password }` | `{ user }` + cookie. 429 `rate_limited` : trop d'**échecs** depuis cette adresse (`LOGIN_RATE_LIMIT`/min) ou ralentissement : après 5 échecs d'un même couple (compte, adresse), délai qui double ; au-delà de `LOGIN_ACCOUNT_LIMIT` échecs en 15 min sur un compte, un essai toutes les `LOGIN_ACCOUNT_SPACING` s pour les appareils **inconnus** (cookie signé `gdg_dev` posé à chaque connexion réussie : un appareil connu n'est jamais ralenti par ce plafond). Réponse avec `retryAfter` et l'en-tête `Retry-After`. Les connexions réussies ne comptent pas. Compte bloqué : 403 `account_disabled` (« Ce compte est bloqué : contacte l'administrateur. ») **seulement avec le bon mot de passe** ; un mauvais mot de passe répond toujours 401 (même page `/authorize` pour le connecteur) |
| POST | `/auth/logout` | | `{ ok }` |
| GET | `/invites/:token` | | `{ campaignName, role, accountOnly, admin }` (404 si invalide/expirée) ; `accountOnly` : compte seul, sans campagne |
| GET / POST | `/reset/:token` | POST `{ password }` | lien de réinitialisation créé par un administrateur (`#/reset/<jeton>`) : GET `{ username, displayName, lang, expiresAt }` ; POST : nouveau mot de passe, toutes les sessions et jetons Claude du compte coupés, cet appareil connecté → `{ user }` + cookie. Usage unique ; 404 si invalide, expiré, utilisé ou compte bloqué. Limité comme la connexion |
| POST | `/invites/:token/accept` | connecté : `{}` ; sinon `{ username, password, displayName, lang }` | 201 `{ user, campaignId }` + cookie |
| GET | `/me` | | `{ user, campaigns: [{id,name,role,members,settings}], features: {mcp, ai, push, vapidPublicKey, srd, baseUrl, version} }` |
| PATCH | `/me` | `{ displayName?, email?, lang?: 'fr'|'en', prefs?: {...fusion} }` (préférences lues par les autres, vérifiées à l'écriture : `prefs.color` « Ma couleur » `#rrggbb` sinon effacée ; `prefs.diceLook` apparence des dés `{ color?: '#rrggbb', style?: solid|marble|pearl|metal|glass|starry, ink?: auto|light|dark|gold }`, valeurs inconnues retirées, `null` si rien ne reste) | `{ user }` |
| POST | `/me/password` | `{ current, next }` | `{ ok }` (déconnecte les autres appareils) |
| GET / DELETE | `/me/sessions`, `/me/sessions/:ref` | | appareils connectés |
| GET / PUT / DELETE | `/me/secrets`, `/me/secrets/anthropic` | PUT `{ value: 'sk-ant-…' }` | `{ anthropic: { set, hint: '…1234', updatedAt } }` (jamais la clé) |
| GET / DELETE | `/me/connector`, `/me/connector/:clientId` | | GET : `{ mcpUrl, clients, older }` ; chaque application `{ clientId, name, createdAt, lastUsedAt, active, via: 'claude'|'claude-code'|'other', host, endedAt }` ; `older` = sans jeton actif depuis plus de 24 h. DELETE : révoque tous ses jetons → `{ ok, revoked }` |
| GET | `/health` | | `{ ok, version }` |

`user.prefs` (libre, conseillé) : `theme` (`auto` ou id), `themeFollowsCharacter` (bool), `textSize` (`s|m|l|xl`), `density` (`compact|comfy`), `sounds`, `dictation`, `push` (bool), `pushKinds` ({kind: bool}), `defaultVisibility` (`private|group`), `aiRpLines` (bool, défaut false), `vibrate` (bool : vibration pour « à toi » et les gestes du MJ), `tabs` (liste ordonnée d'onglets).

## Campagnes et membres

| Méthode | Route | Notes |
| --- | --- | --- |
| GET | `/campaigns` | mes campagnes |
| POST | `/campaigns` | `{ name, settings? }` — administrateur seulement ; le créateur devient MJ |
| GET / PATCH | `/campaigns/:cid` | `{ id, name, settings, role, prefs, members }` ; PATCH MJ : `{ name?, settings? }` |
| GET | `/campaigns/:cid/members` | `[{ id, username, displayName, role, joinedAt, lastSeenAt }]` |
| PATCH / DELETE | `/campaigns/:cid/members/:uid` | MJ : `{ role: 'gm'|'player'|'guest' }` ; au moins un MJ reste |
| GET / POST / DELETE | `/campaigns/:cid/invites[/:ref]` | MJ : POST `{ role, days?, note? }` → `{ token, ref, url, role, makeAdmin, expiresAt }` (`ref` = référence de la liste) |
| POST | `/admin/invites` | admin : invitation sans campagne `{ makeAdmin?, days? }`, ou dans une campagne choisie `{ campaignId, role }` (journalisée) |
| GET | `/admin/health` | admin : bilan de santé du serveur (le même que `admin.sh doctor`), dans la langue du compte : `{ ok, errors, warnings, checks: [{ id, level: ok\|warn\|error, text, fix? }], summary, checkedAt }` |
| GET / PATCH / PUT | `/campaigns/:cid/prefs` | mes réglages pour cette campagne (vues, thème…) ; PATCH fusionne, PUT remplace ; clés de disposition nettoyées et bornées à l'écriture (voir « Vues personnalisées » ci-dessous) |
| GET | `/campaigns/:cid/layouts/templates` | vues proposées par le MJ : `{ items: [{ id, surface: 'dashboard'\|'ecranMj', name, note, view: { layout, cols, widgets }, by, byName, at }] }` ; un joueur ne reçoit que celles du tableau de bord |
| POST | `/campaigns/:cid/layouts/templates` | MJ (403 sinon) : `{ surface?, name, note? (≤ 200), view }` (`view` : une vue exportée, validée comme un import) → 201 la proposition ; 8 au plus (400 `too_many`) ; prévient les écrans ouverts (événement `campaign`) |
| DELETE | `/campaigns/:cid/layouts/templates/:tid` | MJ : retire une proposition (les copies faites par les joueurs restent) |
| POST | `/campaigns/:cid/layouts/import` | vérifie une vue à importer : `{ surface?, json }` (texte JSON) ou `{ surface?, view }` → `{ view: { surface, name, layout, cols, widgets } }`, ou 400 `bad_view` / `too_large` (message traduit) ; `surface: 'ecranMj'` réservé au MJ. Rien n'est enregistré : le client ajoute la vue à ses préférences |
| GET | `/campaigns/:cid/activity?limit&before` | fil d'activité filtré par mes droits : `[{ id, verb, actorName, entryId, entryType, entryTitle, characterId, characterName, detail, createdAt }]` |

**Vues personnalisées (2.2)** : préférences de campagne du membre, modèle `shared/layouts.js` (le serveur nettoie et borne ces clés à chaque PATCH ou PUT ; les autres clés restent libres) :

- `dashboard` (Accueil) et `ecranMj` (écran du MJ) : `{ v: 2, active, start?, pages: [{ id, name, def?, from?, layout: 'grid'|'columns', cols: 1|2|3, widgets: [{ id, type, size: 's'|'m'|'l', hidden?, collapsed? }] }] }` ou `null` (jamais personnalisé : vue par défaut). La première vue est « Par défaut » (`def: true`, jamais supprimée) ; `active` la vue affichée, `start` la vue ouverte à l'arrivée ; `from` : `tpl:<modèle>`, `gm:<proposition>`, `import` ou `default`. 12 vues, 40 panneaux par vue, noms de 40 caractères. L'ancien format (`v: 1`, 2.0 et 2.1) est relu tel quel.
- `ficheSections` : `{ order: [ids], collapsed: [ids], hidden: [ids] }` (sections de la fiche complète) ; `navPins` : `[idÉcran]` (8 au plus).
- Vue exportée (fichier `.json`) : `{ kind: 'grimoire-view', v: 2, surface, name, layout, cols, widgets: [{ type, size, hidden?, collapsed? }] }`, 16 Ko au plus.
- Les propositions du MJ sont rangées dans `settings.layoutTemplates` : jamais renvoyées avec les réglages de la campagne, ni écrites par PATCH `/campaigns/:cid`.

Réglages de jeu lus par tous les membres, écrits par le MJ : `gameDate: { year, dayOfYear }` (date en jeu), `calendar` (mois, jours, fêtes), `clock` (temps qui passe, client `_temps.js`) : `{ minute (0..1439), day (compteur de jours sans date en jeu), climate: polar|cold|temperate|mountain|arid|tropical|'', season: auto|winter|spring|summer|autumn, weather: { day (jour absolu = année × longueur de l'année + jour), temp (0..6), sky: clear|cloudy|overcast|fog, precip: { kind: rain|storm|snow|sleet, level: light|moderate|heavy } \| null, wind: calm|breeze|windy|strong }, trackers: [{ id, kind: torch|candle|lamp|lantern|spell|custom, label, who, ref? (id du sort), conc?, end (minute absolue) }] }` (30 suivis au plus).

### Administration (2.0) : administrateurs seulement

Toutes ces routes répondent 401 sans session et 403 à tout compte non administrateur (MJ compris). **Toute écriture exige `{ confirm: true }`** dans le corps (400 `confirm_required` sinon) et laisse une ligne au journal d'administration.

| Méthode | Route | Notes |
| --- | --- | --- |
| GET | `/admin/users?q=` | comptes (recherche : identifiant, nom affiché, adresse) : `[{ id, username, displayName, email, isAdmin, disabled, lang, createdAt, lastSeenAt, lastActiveAt, sessions, claude: { apps, lastUsedAt }, resetPendingUntil, campaigns: [{ id, name, role, joinedAt }] }]` ; jamais de hachage ni de jeton |
| GET | `/admin/users/:uid` | `{ user }` : la même chose + `devices` (appareils connectés : `createdAt, expiresAt, ua`) et `claudeApps` (`clientId, name, lastUsedAt, active`) |
| POST | `/admin/users/:uid/reset-link` | `{ confirm, hours? (1-336, défaut 72) }` → 201 `{ url, token, expiresAt }` : **affiché une seule fois** (seul le hachage est gardé) ; remplace le lien précédent |
| POST | `/admin/users/:uid/reset-link/revoke` | annule le lien en attente → `{ revoked }` |
| POST | `/admin/users/:uid/disable` · `/enable` | bloquer (sessions, jetons et codes Claude coupés, flux temps réel fermés) ou débloquer. Jamais soi-même (403), jamais le dernier administrateur actif (403) |
| POST | `/admin/users/:uid/signout` | déconnecter partout (site + Claude) ; pour soi-même, l'appareil qui le demande reste connecté |
| POST | `/admin/users/:uid/admin` | `{ confirm, isAdmin, confirmUsername? }` : donner ou retirer l'administration. Jamais le dernier administrateur actif (403) ; se retirer soi-même exige `confirmUsername` = son identifiant (400 `strong_confirm_required`) |
| POST | `/admin/campaigns/:cid/members/:uid/role` | `{ confirm, role }` : rôle dans une campagne (l'administrateur n'a pas besoin d'en être membre) ; la campagne garde au moins un MJ |
| POST | `/admin/campaigns/:cid/members/:uid/remove` | retirer d'une campagne (personnages et notes gardés) ; au moins un MJ reste |
| GET | `/admin/invites` | invitations encore utilisables, toutes campagnes : `[{ ref, campaignId, campaignName, role, makeAdmin, note, createdBy, createdByName, createdAt, expiresAt }]` |
| POST | `/admin/invites/:ref/revoke` | révoque une invitation |
| GET / POST | `/admin/campaigns` | toutes les campagnes (`gms, players, guests, characters`) ; POST `{ confirm, name, settings?, gmUserId? }` : sans `gmUserId`, l'administrateur en est le MJ ; avec, ce compte l'est (l'administrateur n'en devient pas membre) |
| GET | `/admin/audit?limit=&before=&user=` | journal d'administration, le plus récent d'abord : `{ items: [{ id, action, actorId, actorName, actorUsername, cli, targetUserId, targetName, targetUsername, campaignId, campaignName, detail, createdAt }], next }` (`cli` : action de `scripts/admin.mjs`) |
| GET | `/admin/backups` | sauvegardes faites depuis l'appli (QA MJ-25) : `{ items: [{ name, bytes, createdAt }] (les plus récentes d'abord), keep, running, server: { date, type, archive (nom seul), bytes, offsite } \| null }` (`server` : dernier passage de `deploy/backup.sh`, repère `last-backup.json`) |
| POST | `/admin/backups` | `{ confirm }` → 201 `{ name, bytes, files, createdAt, durationMs, integrity, counts, removed }` : copie cohérente à chaud de la base (`scripts/backup.mjs`), archive `grimoire-AAAAMMJJ-HHMMSS.tar.gz` au format de `deploy/backup.sh` (MANIFEST.txt, grimoire.db, uploads/, secret, vapid.json ; sans `.env`) dans `DATA_DIR/backups`, droits 600 ; les `KEEP_APP_BACKUPS` plus récentes sont gardées. 409 si une sauvegarde est en cours, 429 (`Retry-After`) moins de 30 s après la précédente, 507 sans place libre (au moins deux fois les données) |
| POST | `/admin/backups/:name/download` | `{ confirm, password }` : le **mot de passe de l'administrateur est redemandé** (limites de connexion par adresse et par compte ; 403 `bad_password` sinon) ; réponse `application/gzip` en pièce jointe, `Cache-Control: no-store`. Seuls les noms d'archive de l'appli sont servis (404 sinon). Journalisé (`backup_downloaded`). La restauration reste en ligne de commande (`deploy/restore.sh <archive>`) |
| GET | `/admin/alerts` | alertes automatiques (2.2.1) : `{ enabled, everyMin, lastRun, items: [{ check, label, level: warn|error, since, notifiedAt }] }` (problèmes en cours, table `alert_state`) |
| POST | `/admin/alerts/run` | passage de surveillance immédiat (mêmes avis qu'au passage horaire) ; rend l'état comme `GET` |
| POST | `/admin/alerts/test` | envoie une alerte d'essai (`admin_alert`, `action: 'test'`) au seul administrateur qui la demande |
| GET | `/admin/errors?limit=` | journal des erreurs (2.2.1) : `{ items: [{ id, source: server|client, message, stack, place, version, ua, count, firstAt, lastAt, seenAt, userName }], fresh, freshCount, unseen }` (les plus récentes d'abord ; `fresh` : non vues apparues ou revenues depuis 24 h) |
| POST | `/admin/errors/seen` | `{ ids: [...] \| 'all' }` : marquer comme vues (une nouvelle occurrence remet `seenAt` à null) |

Actions du journal : `user_reset_link`, `user_reset_revoked`, `user_reset_used`, `user_disabled`, `user_enabled`, `user_signed_out`, `user_admin_granted` (aussi quand un compte existant accepte une invitation « administrateur » ; acteur : l'émetteur), `user_admin_revoked`, `user_created`, `user_password_set` (ligne de commande), `user_joined_invite` (compte créé avec une invitation ; acteur : l'émetteur, `detail : { role, makeAdmin, campaignName }`), `member_role`, `member_removed`, `invite_created`, `invite_revoked`, `campaign_created`, `backup_created`, `backup_downloaded` (`detail : { name, bytes }`).

Temps réel : chaque nouvelle ligne du journal envoie aux administrateurs actifs connectés un `event: change` `{ kind: 'admin' }` (sans donnée) sur leurs flux de campagne ; le client relit alors comptes, invitations, journal et sauvegardes.

`settings` de campagne (libre, conseillé) : `lang` du contenu partagé, `tithe` (0.1), `guildName`, `calendar` (calendrier en jeu), `slackChannelName`, `timezone` (fuseau IANA, défaut `Europe/Paris` : heures des expéditions, rappels, export ICS).

## Entrées (tout ce qui s'écrit : notes, wiki, quêtes, butin…)

Types : `note, npc, place, faction, item, quest, clue, creature, session, event, rumor, quote, handout, loot, collection, collection_item, map, pin, expedition, question, relation, stash, theory, calendar, debt, achievement, encounter, reminder, counter, table, list, shop`.
Visibilités : `private` (moi seul), `gm` (moi + MJ), `group` (tous), `custom` (moi + `acl: [userId]`).
`collab` : page commune modifiable par tous les joueurs (par défaut à la publication pour `npc, place, faction, item, quest, creature, clue, rumor, theory, map, pin`).

Objet entrée : `{ id, campaignId, ownerId, ownerName, type, title, body (Markdown), data, visibility, collab, parentId, sessionId, characterId, pinned, version, createdAt, updatedAt, revealedAt, deletedAt, canWrite, mine, acl?, commentCount, lastCommentAt, votes? }`. Liens : `{ id, type, title, kind }` (`mention`, `related`, `giver`…).
`GET` d'une entrée ajoute : `links`, `backlinks` (`[{id,type,title}]`), `children` (entrées filles lisibles), `comments`, `votes: {up, down, mine}`, `revisionCount`.

| Méthode | Route | Notes |
| --- | --- | --- |
| GET | `/campaigns/:cid/entries` | filtres : `type` (liste séparée par virgules), `owner=me|<uid>`, `visibility` (ou `shared` = tout sauf privé), `sharedWithMe=1` (entrées d'autres partagées avec moi : `custom`/`gm`), `withVotes=1` (ajoute `votes`), `session`, `parent`, `withChildren=1`, `character`, `pinned=1`, `status` (= `data.status`), `tag` (dans `data.tags`), `since`, `q` (plein texte), `trash=1`, `full=1` (sinon `excerpt` au lieu de `body` : texte brut de 220 caractères, liens remplacés par leur libellé, ou par le titre d’une fiche lisible pour `[[entry:ID]]`), `sort=updated|title|created`, `limit` (≤ 500), `cursor` → `{ items, next }` |
| POST | `/campaigns/:cid/entries` | `{ type, title, body?, data?, visibility?, acl?, collab?, parentId?, sessionId?, characterId?, pinned?, announce? }` (MJ + `announce` : notifie tout le monde) |
| GET / PATCH / DELETE | `/campaigns/:cid/entries/:id` | PATCH partiel + `ifVersion` ; seul l'auteur change visibilité/type/parent/collab ; DELETE = corbeille (auteur, ou MJ pour masquer une entrée `group`) |
| POST | `…/entries/:id/visibility` | `{ visibility, acl?, collab? }` : publier / dépublier / partager (auteur) |
| POST | `…/entries/:id/restore` ; DELETE `…/entries/:id/purge` | corbeille |
| GET | `…/entries/:id/revisions` | 50 dernières versions |
| POST / DELETE | `…/entries/:id/links`, `…/links/:to?kind=` | `{ to, kind? }` |
| POST | `…/entries/:id/comments` ; DELETE `/campaigns/:cid/comments/:commentId` | `{ body }` |
| POST | `…/entries/:id/vote` | `{ value: -1|0|1 }` → `{ up, down, mine }` |
| POST | `…/entries/:id/resolve` | MJ : classe une question « Au MJ » `{ resolved, answer? }` (notifie le joueur) |
| GET | `…/entries/:id/board` | (2.2) plateau de jeu d'une carte, droit de lire la carte → `{ id, board: { tokens, templates, playersMove, ft, tv? }, canEdit, canMove }`. Projeté par le serveur pour qui n'est ni l'auteur ni MJ (et pour l'écran de table) : sans jeton caché, sans jeton d'un combattant caché du combat en cours, sans jeton (autre qu'un personnage de joueur) posé sur une case sous le brouillard, sans `note` ni `srd`. 404 si la carte n'est pas lisible ou n'est pas une carte |
| POST | `…/entries/:id/board` | (2.2) une opération → même réponse : `add { tokens }`, `update { id, patch }`, `remove { ids }`, `link { links: [{ id, combatantId }] }`, `reveal { ids? }`, `tplAdd { tpl }`, `tplRemove { ids }`, `clear { what: 'tokens'\|'templates' }`, `settings { playersMove?, ft?, tv? }` : auteur de la carte ou MJ (`tv` : MJ seulement ; une seule carte à l'écran) ; `move { id, x, y }` : aussi le joueur qui contrôle le jeton (`ctrl`) quand `playersMove` est vrai et que le jeton n'est pas caché. 403 pour un invité ou un écran de table, 400 `bad_board` (position hors de la carte, genre inconnu, plus de 300 jetons ou 40 gabarits), 404 jeton inconnu. N'incrémente pas la version de la carte. Temps réel : `{ kind: 'board', id }` à ceux qui lisent la carte (chacun relit sa projection) |
| POST | `/campaigns/:cid/shops/:id/buy` | `{ i, qty, characterId }` : achète `qty` exemplaires de la ligne `i` d'une boutique lisible, tenue par un MJ, pour un de mes personnages (pas un invité). Prix de la boutique (jamais celui du client), stock réservé puis action `buy` du moteur ; si elle échoue (pas assez d'argent), rien n'est vendu. 409 si le stock manque → `{ shop, sale, character, q, d, msgs }` |
| POST | `/campaigns/:cid/shops/:id/refund` | `{ i, saleId }` : l'acheteur annule : l'objet quitte la ligne du sac qui l'a reçu, l'argent revient, le stock est remis → `{ shop, character }` |

Liens dans le texte : `[[entry:ID]]` ou `[[entry:ID|libellé]]` (créent des liens et rétroliens) ; `@identifiant` notifie la personne si elle peut lire l'entrée. Le serveur transforme aussi `@Nom` (jusqu'à 6 mots) et `[[Nom]]` en `[[entry:ID|Nom]]`, à la création et à la modification, quand **une seule** fiche lisible par l'auteur porte ce titre (types `npc, place, faction, item, quest, creature, clue` ; accents et casse ignorés) ; un texte publié au groupe ne pointe que vers des fiches publiées. Sinon le texte reste tel quel ; le code, les adresses e-mail et les liens existants ne sont pas touchés.

Liens vers les règles (client, au rendu) : un `[[Nom]]` resté sans fiche devient un lien vers la règle du même nom dans la référence de la campagne (version de règles + contenu maison ; nom anglais ou français, accents et casse ignorés ; à nom égal : état, sort, monstre, objet magique, équipement, puis le reste). `[[srd:<genre>:<id>|libellé]]` désigne une règle précise (genres de `GET /api/srd`). Rien n'est stocké : le texte garde `[[Nom]]`.

### Conventions de `data` par type (le serveur stocke librement ; respecter ces clés)

- Commun : `tags: string[]`, `portrait: assetId`, `summary: string`. Crédit du portrait (2.0) : `portraitAlt` (texte alternatif), `portraitCredit`, `portraitSource` (adresse https seulement), `portraitLicense` (`pd | cc0 | cc-by | cc-by-sa | own | permission | other`) ; une source exige un crédit. Jamais de lien « officiel » vers un site tiers.
- `quest` : `status: open|active|done|abandoned|personal`, `participants: userId[]`, `giver: entryId`, `reward`.
- `npc` : `role`, `place: entryId|string`, `attitude` (amical, neutre, hostile…), `alive: bool`, `faction: entryId`.
- `place` : `region`, `map: { mapId, x, y }`. `faction` : `reputation: { [characterId]: -3..3 }`.
- `creature` : `srd: { kind:'monstre', id }`, `status` (liste fermée : `met | defeated | fled | mystery | rumor | ally` ; un ancien texte libre reste lu), `statusNote` (précision libre), `count`, `srdShown: bool` (le MJ montre les statistiques SRD liées aux joueurs). Les statistiques suivent le réglage de campagne `settings.srdStats` : `never | revealed` (défaut : monstres liés à une créature publiée par le MJ ou marquée `srdShown`) `| always` ; le MJ voit tout. Données SRD publiques : protection contre le divulgâchage, pas un secret.
- `session` : `status: planned|live|ended`, `number`, `date` (AAAA-MM-JJ), `time` (HH:MM), `startedAt`, `endedAt`, `gameDate`, `present: userId[]`, `characters: characterId[]`, `recap` (résumé validé), `slackPostedAt`. Bilan de la soirée : `world0` / `world1` (instant du monde en minutes, horloge et date en jeu relevées au début et à la fin, `sessions.worldNow`) ; `recapCard: { hidden: string[], tv, tvAt, entryId, publishedAt, by }` (lignes retirées, écran de table, note publiée), écrit **seulement** par `services/recap.js` (un `PATCH` de l'entrée le garde intact).
- `note` du bilan publié : `kind: 'session-recap'`, `sessionId`, `snapshot` (le bilan sans les lignes retirées, ce que lisent les joueurs), `bodyHash` (texte modifié à la main = gardé lors d'une nouvelle publication), `tags: ['bilan']` ou `['recap']`.
- `event` (ligne du fil de session) : `kind: note|loot|kill|quote|clue|npc|place|death|level|rest|other`, `at`.
- `loot` : `coins: {pp,gp,ep,sp,cp}`, `items: [{ name, value (po), qty, carrier: characterId|userId|'guild', magic: bool, attuned: characterId, keep: bool }]`, `participants: userId[]`, `tithe: 0.1`, `split: {...}` (voir `shared/loot.js`), `settled: bool`, `sessionId`, `fromEvent` (ligne du fil d'où le butin a été pré-rempli).
- `debt` : `from: userId`, `to: userId`, `cp: int`, `reason`, `settled: bool`.
- `stash` (inventaire de groupe) : `items: [{ id, name, qty, note, holder }]`.
- `collection` : `fields: string[]`, `icon`, `template`, `schema: [{ key, type, label?, main?, options?, max?, half?, kinds? }]` (types : `text, longtext, number, qty, money (pièces de cuivre), rating (half : demi-étoiles), select, choice, date, entry ({ id, title } ou texte), person`), `groupBy`, `summary: { sum, avg, best }`, `related: collectionId[]` (registres liés), `stock: { characterId, resource, field, sign: 1|-1 }` (réserve liée : chaque nouvelle pièce propose `recoverResource`/`useResource` sur la fiche, voir `web/src/views/_registres-logic.js` `setStockAction`) ; `collection_item` (enfant via `parentId`) : valeurs des champs, `n` (numéro).
- `rumor` / `theory` : `status: open|confirmed|debunked` (le MJ tranche), `source`.
- `quote` : `author` (personnage ou joueur), `sessionId`.
- `relation` : `from: entryId|characterId`, `to: entryId|characterId`, `attitude: -3..3`, `note`.
- `map` : `image: assetId`, `width`, `height` ; carte quadrillée (format complet en tête de `shared/mapdata.js`) : `grid: { kind: 'square'|'hex', cols, rows, cell, orient, ox, oy, cells (RLE), feat (RLE, routes et villages, toute grille), pal?: 'dungeon'|'terrain' }` — depuis la 2.2, toute grille accepte les lettres du souterrain (`#.+~%>_`) **et** de l'extérieur (`pfhmws`), `pal` est la palette retenue par l'éditeur (absente : carrés → souterrain, hexagones → extérieur) ; `fog: { on, rev (RLE r/h), ann? }`, `labels`, `symbols`, `rooms`, `notes`, `gen: { type, seed, density, cols, rows, orient, v, grid?: 'square'|'hex', conv?: true }` (`grid` : forme générée quand elle n'est pas celle du type ; `conv` : carte convertie, la graine ne la recalcule plus), `playerImage`. Lecture : un lecteur qui n'est ni l'auteur ni MJ reçoit la projection (`projectMapData` : cases cachées en « ? », sans `gen`, `notes`, `rooms`, ni éléments `gm`) ; écriture de la grille réservée à l'auteur et au MJ (`guardMapWrite`, 400 `bad_map` si illisible). `pin` (enfant de la carte) : `x`, `y` (0..1), `entryId`, `revealed: bool`, `path: [[x,y]…]`. **Plateau de jeu** (2.2, format en tête de `shared/board.js`) : `map.data.board = { tokens: [{ id, k: pc|npc|monster|treasure|trap|object|marker, name, x, y (centre, unités de carte), size: T|S|M|L|H|G, color?, hidden?, ctrl? (joueur qui le déplace), charId?, combatantId?, srd? (MJ), note? (MJ) }], templates: [{ id, shape: cone|sphere|line|cube, x, y, dir (degrés), size (pieds), color? }], playersMove, ft (pieds par case), tv?, tvAt? }` ; jamais écrit par `PATCH` de l'entrée (gardé tel quel) ni servi avec elle : routes `…/board`.
- `expedition` : `status: proposed|scheduled|done|cancelled`, `goal`, `date`, `time`, `signups: [{ userId, characterId, at }]`, `max`, `gmApproved: bool`.
- `calendar` (disponibilités) : `slots: [{ date, time }]`, `answers: { [userId]: { [slotIndex]: 'yes'|'maybe'|'no' } }`, `chosen`.
- `question` (boîte « Au MJ ») : visibilité `gm` par défaut, `resolved: bool`, `answer`.
- `handout` : `assetId`, `revealAt` (date planifiée), contenu révélé en passant la visibilité à `group`.
- `encounter` (MJ) : `monsters: [{ srd, name, count, hp, ac, init }]`, `notes`.
- `achievement` : `icon`, `earnedAt`, `by: userId[]`. `counter` : `value`, `step`, `start?` (valeur de départ, remise par l'écran du MJ). `reminder` : `due`, `done`.
- `table` (table aléatoire du MJ, privée par défaut) : `rows: [{ text, w }]` (`w` = poids, 1 par défaut ; le dé de la table est la somme des poids). Le texte d'une ligne peut contenir des dés (`2d6`) et des renvois `[[Titre d'une autre table]]`, résolus au tirage par le client.
- `list` (liste de fiches de règles, privée à la création ; Règles → Listes) : `items: [{ k, id, n, fr, note? }]` (genre et id de la référence de la campagne, noms anglais et français gardés pour l'export ; 300 éléments au plus côté client). Partage par la visibilité de l'entrée ; `collab` (auteur seulement) laisse la table ajouter et retirer des fiches. Export Markdown et CSV faits par le client.
- `shop` (boutique du marchand ; création et modification par le MJ seul, privée à l'enregistrement, ouverte à la table par sa visibilité) : `size: hamlet|village|town|city|metropolis`, `kind: general|smith|alchemist|arcane`, `markup: cheap|fair|dear`, `keeper` (nom du marchand), `lines: [{ k: equipement|objet|scroll, id, n, fr, cp (prix unitaire en pc), qty (stock, null = illimité), rar?, ref?: { k, id } (fiche liée : objet d'origine d'une variante, sort d'un parchemin), args (champs d'objet remis au sac : name, nameEn, cat, weight, value, rarity, attunement, desc, weapon, armor, charges ; aucun bonus), sold?: [{ id, characterId, name, qty, cp, by, at, itemId }] }]`. Tirage par le client (`_marchand-logic.js`) ; achats par les routes `shops`, jamais par PATCH d'un joueur.

## Personnages

| Méthode | Route | Notes |
| --- | --- | --- |
| GET | `/campaigns/:cid/characters?owner=me&status=` | vue selon le partage : `access: owner|full|status|name` |
| POST | `/campaigns/:cid/characters` | `{ name, sheet? , options? (pour newSheet), shareGroup?, shareGm?, theme? }` |
| GET / PATCH / DELETE | `/campaigns/:cid/characters/:id` | PATCH : `{ name?, status?: active|retired|dead, shareGroup?: full|status|name, shareGm?: full|status, theme? }` |
| PUT | `…/characters/:id/sheet` | `{ sheet, ifVersion?, label? }` (édition libre) |
| POST | `…/characters/:id/actions` | `{ action, args }` → `{ character, q, d, msgs }` (moteur `shared/rules`, liste dans `ACTIONS`) |
| POST | `…/characters/:id/undo` | annule la dernière modification **du joueur** : les révisions posées par le MJ (bonus, XP) sont sautées et la version restaurée garde les bonus `source: 'gm'` et les lignes d'XP du MJ actuels (total d'XP compris) ; 400 `nothing_to_undo` s'il ne reste que des gestes du MJ |
| GET | `…/characters/:id/history` | journal des actions |

Vue d'un personnage : `{ id, name, ownerId, ownerName, status, theme, portrait, access, species, classes, level, hpState: unhurt|hurt|bloodied|down|dead, conditions, sheet?, version?, shareGroup?, shareGm? }`.

**Bonus du MJ** (le seul cas où un MJ écrit dans la fiche d'un joueur) :

| Méthode | Route | Notes |
| --- | --- | --- |
| GET | `…/characters/:id/gm-bonuses` | MJ de la campagne ou joueur du personnage (sinon 404) : `{ items: [{ id, target, value, label, note, source: 'gm', by, byName, at }] }` (même si le partage MJ est « état seulement » : seuls ces bonus sont montrés) |
| POST | `…/characters/:id/gm-bonuses` | MJ seulement : `{ target, value (-100..100, ≠ 0), label?, note? }` → 201 `{ bonus, items }`. Cibles : `speed`, `speed.<walk\|climb\|swim\|fly\|burrow>`, `ac`, `init`, `hpMax`, `attack`, `damage`, `saves`, `save.<ab>`, `skill.<id>`, `passive.<perception\|insight\|investigation>`, `spellDc`, `spellAttack`. Libellé par défaut dans la langue du joueur (« Accordé par Noah »). Ajouté à `sheet.bonuses` (`source: 'gm'`), révision de la fiche, activité bilingue, notification `gm_bonus` au joueur |
| DELETE | `…/characters/:id/gm-bonuses/:bid` | MJ seulement ; seulement un bonus `source: 'gm'` (jamais un bonus d'objet ou saisi par le joueur) |

**Version de règles** : réglage de campagne `settings.ruleset` (`shared/rulesets.js`) : `srd52` (défaut, et toute campagne antérieure), `srd51`, `a5e` ou `bfrd` ; validé à la création (`POST /campaigns`, `POST /admin/campaigns`) et par `PATCH /campaigns/:cid` (MJ ou administrateur) : valeur inconnue = 400. Le compendium (`/srd/*?ruleset=`), la recherche de campagne, le connecteur et l'IA suivent la version de la campagne.

**XP attribuée par le MJ et jalons** (2.0, chantier H ; `routes/marches.js`, `services/xp.js`). L'XP est « awarded by the Game Master » (SRD 5.2.1 p. 181) : le montant est toujours saisi par le MJ, aucune règle de partage n'est appliquée. Réglage de campagne `settings.progression` : `xp` (défaut, et toute valeur inconnue) ou `milestones`.

| Méthode | Route | Notes |
| --- | --- | --- |
| POST | `/campaigns/:cid/xp-awards` | MJ de la campagne seulement (joueur, invité, écran de table : 403 ; autre campagne : 404) : `{ awards: [{ characterId, amount (entier ≠ 0, ±100 000) }] (1 à 30), reason? (≤ 200), sessionId?, expeditionId? }` → 201 `{ batchId, items: [{ id, characterId, name, amount, total?, levelUpAvailable? }] }` (`total` seulement pour une fiche montrée en entier au MJ). Action `xp` du moteur (ligne `{ id: 'gm…', amount, reason, session?, by: <nom du MJ>, at }` dans `sheet.xpLog`), révision de la fiche, activité bilingue, notification `xp_award` au joueur, ligne du journal `xp_awards`. 400 `progression_milestones` aux jalons. Tout est validé avant la première écriture |
| GET | `/campaigns/:cid/xp-awards?limit=&characterId=` | MJ : journal `{ items: [{ id, batchId, characterId, characterName, ownerId, actorName, amount, reason, sessionId, expeditionId, createdAt, removedAt }], progression, playerChanges: [{ characterId, characterName, amount, reason, at }] }` (`playerChanges` : XP inscrite par les joueurs eux-mêmes sur les fiches montrées en entier au MJ, 30 dernières). Le joueur ne retire pas une ligne du MJ (action `xp { remove }` → 403) ; son action `xp` ne porte jamais de signature (`by` ignoré, identifiant `gm…` refusé) |
| DELETE | `/campaigns/:cid/xp-awards/:id` | MJ : retire la ligne de la fiche si elle y est encore (`sheetChanged`), marque le journal, notifie le joueur |
| POST | `/campaigns/:cid/milestones` | MJ : `{ characterIds, note? }` → 201 ; notification `milestone` à chaque joueur, **rien n'est écrit dans les fiches** |

**Expéditions : chroniqueur et rapport** (2.0, chantier H ; `services/marches.js`) :

| Méthode | Route | Notes |
| --- | --- | --- |
| POST | `/campaigns/:cid/expeditions/:id/close` | MJ, ou auteur d'une expédition validée (`scheduled`/`done`) : `{ sessionId?, chroniclerId? }` → l'entrée (`data.status: 'done'`, `doneAt`, `sessionId`, `chronicler: { userId, characterId, at, by }`). Chroniqueur : membre joueur ou MJ, prévenu (`chronicle`, `action: 'designated'`) |
| GET | `/campaigns/:cid/expeditions/:id/report-material` | joueur ou MJ (pas d'invité) : `{ expedition: { …, party }, session, window, feed, digest, maps: [{ id, title, count, cells }] }` filtré pour le **groupe** (fil commun publié au groupe, combats et butins vus par le groupe, documents révélés, cases révélées pendant la soirée sur une carte publiée) |
| POST | `/campaigns/:cid/expeditions/:id/report` | le chroniqueur (ou MJ, auteur) : `{ reportId }` (sa note, déjà publiée au groupe) → `data.reportId`, `reportAt`, `reportBy` ; le groupe est prévenu (`chronicle`, `action: 'published'`) |

Rapport : une entrée `note` du chroniqueur, `sessionId` = la soirée, `data: { kind: 'expedition-report', expeditionId, tags: ['rapport'] }`, privée (brouillon) puis publiée au groupe.

**Fiche « objet » du wiki** (type `item`, 2.0, chantier H) : `data.item = { cat, type, rarity, attunement, attunementNote, weight, value, charges: { max, reset: 'manual'|'long', note }, weapon, armor, bonuses: [{ target, value, label?, requires? }] }` (mêmes formes que les objets v2 du sac) et `data.nameEn` ; tout est facultatif. Une ligne de butin peut porter `entryId` (objet maison donné par le MJ).

**Contenu maison** (version personnalisée de la campagne, `services/homebrew.js`) : lecture par les membres (fiches publiées ; brouillons pour le MJ), écriture par le MJ ou l'administrateur. Une fiche : `{ id, kind, slug, ref: 'hb-<slug>', published, version, data }`, `data` au format du fichier SRD du genre (`sort`, `monstre`, `objet`, `equipement`, `classe`, `sousclasse`, `don`, `espece`, `historique`, `regle`).

| Méthode | Chemin | Rôle |
|---|---|---|
| GET | `/campaigns/:cid/homebrew?kind=` | `{ items, only }` ; monstre dont le joueur ne voit pas les statistiques : `{ id, n, fr, sz, ty, hb, statsHidden }` |
| GET | `/campaigns/:cid/homebrew/index` | lignes d'index du compendium (`hb: true`, `draft` pour le MJ ; `f` : champs bruts des filtres pour les sorts, monstres et objets magiques) |
| GET | `/campaigns/:cid/homebrew/export` | fichier `{ format: 'grimoire-homebrew', version: 1, exportedAt, items: [{ kind, published, data }] }` |
| POST | `/campaigns/:cid/homebrew/import` | `{ items, mode?: add|replace }` (500 au plus ; tout ou rien) → `{ created, replaced }` |
| POST · PATCH · DELETE | `/campaigns/:cid/homebrew[/:id]` | `{ kind, data, published?, slug? }` ; `PATCH { data?, published?, ifVersion? }` (409 si la fiche a changé) |
| GET | `/campaigns/:cid/reference/search?q=&kind=` · `/reference/:kind/:id` | compendium de la campagne : contenu maison d'abord, puis la version de règles (moins les genres de `settings.homebrewOnly`) ; fiche maison : `homebrew: true`, `attribution: null` |

`settings.homebrewOnly` : liste de genres (ci-dessus) pour lesquels la table ne voit que le contenu maison.

`settings.hiddenRefs` : fiches **précises** de la version de règles masquées par le MJ, `{ <genre>: [ids] }` (genres de la référence : `sort`, `monstre`, `objet`, `equipement`, `espece`, `classe`, `don`, `etat`…), 1000 fiches au plus, ids de la version (pas de fiche maison `hb-…`), validé à l'écriture (`PATCH /campaigns/:cid { settings: { hiddenRefs } }` remplace tout l'objet). Lisible des membres (le client filtre ses listes) : c'est une restriction de ce que la campagne propose, pas un secret.

| Méthode | Chemin | Rôle |
|---|---|---|
| PUT | `/campaigns/:cid/reference/:kind/:id/hidden` | MJ (ou administrateur) : `{ hidden: true\|false }` masque ou ré-affiche une fiche → `{ kind, id, hidden, hiddenRefs }` ; masquer une fiche absente de la version de la campagne : 404 ; ré-afficher : toujours possible ; événement temps réel `campaign` |

Effet d'une fiche masquée pour un **joueur** ou un **invité** : absente de `/reference/search` et de la recherche de campagne (`srd`), `/reference/:kind/:id` répond **404 `ref_hidden`** (« Fiche masquée par le MJ pour cette campagne. »), absente du connecteur (`srd_lookup`, `srd_get`, `search`) et du contexte de l'IA intégrée. Le **MJ** la reçoit partout, marquée `hidden: true` (connecteur : « masquée pour les joueurs »). Les routes hors campagne (`/api/srd/…`) ne sont pas concernées. Les fiches des personnages ne sont jamais modifiées.

## Jouer

| Méthode | Route | Notes |
| --- | --- | --- |
| GET | `/campaigns/:cid/sessions/live` | sessions en cours |
| POST | `/campaigns/:cid/sessions` | `{ title?, number?, gameDate?, present? }` → entrée `session` publique, `data.status = live` |
| POST | `…/sessions/:id/join` · `/leave` | présence `{ characterId? }` |
| GET / POST | `…/sessions/:id/feed` | fil commun : POST `{ body, kind?, visibility? (group par défaut) }` |
| POST | `…/sessions/:id/end` | `{ summary? }` (présents ou MJ) |
| POST | `…/sessions/:id/pause` | `{ on: true|false }` (MJ seulement, 2.0) : `data.pause = { at, by }` (null à la reprise), historique `data.pauses` ; avis temps réel `pause` aux présents. Pendant le jeu (présent, hors pause), les avis push non urgents sont retenus (`notifications.URGENT`) |
| GET | `…/sessions/:id/digest` | matière du résumé sans IA, dans la langue du contenu de la campagne et selon les droits du lecteur : combats (monstres vaincus `{ name, n, of }`, dégâts visibles : `dealt` annoncés, `dealtReal` PV réellement perdus), dégâts subis pendant les combats (`damage`) et hors combat (`damageOut`, QA B-17), butins publiés, documents révélés |
| GET | `/campaigns/:cid/combat` | `{ current }` (combat actif ou null) |
| POST | `/campaigns/:cid/combats` | `{ name?, combatants: [{ kind: pc|npc|ally|lair, characterId?, name, init, hp, ac, hidden, showHp, srd }] }` |
| POST | `/campaigns/:cid/combats/:id/ops` | `{ action, args, ifVersion? }` : `join {characterId, init}`, `add {combatants}`, `setInit {id, init}`, `update {id, name?, hp?, damage?, ac?, hidden?, showHp?, note?}`, `conditions {id, conditions, exhaustion?}`, `condTimer {id, cond, rounds (1-100), edge: 'start'\|'end', ref?}` ou `{id, cond, clear: true}` (meneur, créature seulement : durée d'un état jusqu'au début ou à la fin du tour du combattant `ref`, la créature par défaut ; QA MJ-10), `remove {id}`, `next`, `prev`, `end`, `reopen`, `tieMove {id, dir: 'up'|'down'}` (meneur : départage des ex aequo, SRD p. 13, 2.0), `callInit` (meneur : « Lancez l'initiative », `initCall { t, n }` dans la vue, avis `init_call` aux joueurs pas encore inscrits, 2.0). `update` : le journal `hp` porte le changement réel (`p.delta`) et la demande d'origine si elle a été plafonnée (`p.asked`) ; `hp` + `log: true` journalise des soins saisis en PV |
| GET / PUT | `…/sessions/:id/recap` | bilan de la soirée, voir « Bilan de la soirée et statistiques » ci-dessous |
| POST / GET | `/campaigns/:cid/dice` | `{ expr, label?, visibility?: private|gm|group, characterId?, adv?, dis?, luck?, crit?, given?: [d20] ou [d20, d20], dice?: [valeurs], kind?, critOn?, nature? }` (dés physiques, 2.0 : le moteur ajoute les bonus, `result.physical`, Chance proposée par `result.offers`) ; `nature` (`attack, damage, save, check, skill, init, death, heal, roll`, sinon ignorée) : nature du jet pour l'affichage, sans effet sur le calcul ; réponse `{ id, expr, label, visibility, result, userId, look, createdAt }` où `result.faces` = `[{ f, v, x?, n? }]` (dés tirés : faces, valeur, `x` écarté par l'avantage, le désavantage, la Chance ou `kh/kl`, `n` soustrait) et `look` = apparence des dés du lanceur ; GET `?mine=1&limit=` (chaque jet avec son `look`) ; `GET …/dice/stats` (avec consentement) |
| GET | `/campaigns/:cid/dice/looks` | membres : `{ items: [{ userId, name, role, look: { color, style, ink, inkHex, face }, custom }] }` : réglage du membre (`prefs.diceLook`), sinon « Ma couleur », sinon une couleur de la palette que personne n'a dans la campagne (le MJ : ciel étoilé par défaut) ; `custom` : le membre a réglé ses dés |
| GET | `/campaigns/:cid/search?q=&types=&srd=0` | `{ entries, characters, srd }` |
| GET | `/srd/search?q=&kind=&ruleset=` · `/srd/:kind/:id?ruleset=` | compendium d'une version de règles (`shared/rulesets.js`, SRD 5.2.1 par défaut ; identifiant inconnu = 400) ; la fiche porte `ruleset` et l'`attribution` de sa licence |

Combat (vue) : `{ id, status, round, turnId, order: [{ id, name, init, kind, characterId, ownerId, conditions, hidden, hp?, hpState?, ac?, timers? }], log, dealt: { real, asked }, canDrive, version, maps }`. `maps` (2.2, combat en cours seulement, sinon `[]`) : `[{ id, title }]`, cartes lisibles par le lecteur dont le plateau a un jeton relié à un combattant de ce combat (`combatantId`) ; pour qui n'a pas la vue complète de la carte, seulement si un jeton relié lui reste visible après projection (un jeton caché ne trahit pas la carte). Des jetons reliés ou déliés (`POST …/board`) envoient `{ kind: 'combat', action: 'linked' }`. `timers` (meneur seulement) : `[{ cond, rounds, edge, ref, refName, round, left, expired }]` — une durée est une position d'expiration (round `round`, début ou fin du tour de `ref`) ; à « Suivant », une durée écoulée laisse une ligne secrète `expire` au journal, l'état n'est jamais retiré d'office. `dealt` : dégâts infligés lisibles par ce lecteur sur tout le journal (`real` : PV réellement perdus ; `asked` : annoncés, plus grands quand les PV restants les ont plafonnés). Le meneur (MJ ou lanceur) voit les combattants cachés et les PV des monstres. Un personnage joueur n'a qu'une vérité : ses PV, ses états et son épuisement (`exhaustion`) sont ceux de sa fiche ; `conditions` sur un PJ passe par le moteur de règles de sa fiche (annulable) et n'est permis qu'à son joueur (sinon 403, code `pc_owner_only`, message traduit).

## Bilan de la soirée et statistiques de la compagnie

Calculés par le serveur (`services/recap.js`, textes et distinctions dans `shared/recap.js`) **pour le groupe, jamais pour le lecteur** : seulement ce que tous les membres voient. Jets : ceux des joueurs publiés au groupe (jamais un jet privé, « au MJ » ni du MJ) ; détail par joueur (20 et 1 naturels, plus haut total, dégâts de ses jets) seulement pour qui partage ses statistiques de dés (`prefs.diceStats`), les autres comptent dans les totaux de la table (`withheld`). Combats : vue d'un non-MJ (aucune créature cachée). Compagnie : dégâts subis, soins reçus (PV vraiment rendus) et jets contre la mort des personnages partagés « en entier » avec le groupe, chutes à 0 PV aussi en partage « état », rien en partage « nom seul ». Butins, quêtes et citations publiés au groupe ; XP du MJ.

| Méthode | Route | Notes |
| --- | --- | --- |
| GET | `/campaigns/:cid/recaps?limit=` | soirées commencées (`live`, `ended`), la plus récente d'abord : `[{ sessionId, title, number, status, startedAt, endedAt, published: { entryId, at, visibility, edited } \| null, tv?, hidden? }]`. Joueur ou invité : seulement les bilans publiés |
| GET | `/campaigns/:cid/sessions/:id/recap` | MJ : le bilan calculé à l'instant, avec `hidden` (lignes retirées), `tv`, `tvAt`, `published`, `displays` (écrans de table actifs), `canEdit: true` (400 `recap_not_started` pour une soirée pas commencée). Joueur ou invité : le bilan publié (`snapshot` de la note, sans les lignes retirées), sinon 404 `recap_unpublished` |
| PUT | `/campaigns/:cid/sessions/:id/recap` | MJ : `{ hidden?: string[] (200 au plus, clés de lignes), tv?: bool }` → le bilan. Une seule soirée à l'écran de table (les autres le quittent). Déjà publié : la note suit les lignes retirées ou remises. 400 `bad_hidden`, 403 hors MJ |
| POST | `/campaigns/:cid/sessions/:id/recap/publish` | MJ : publie (ou met à jour) la note du journal (`type: note`, visibilité `group`, `data.kind = 'session-recap'`, texte Markdown dans la langue du contenu de la campagne, liens vers les quêtes et butins cités) → 201 `{ entry: { id, title, visibility }, bodyKept, recap }`. Texte modifié à la main depuis : gardé (`bodyKept: true`), seuls les chiffres (`snapshot`) changent. Avis `recap` aux membres à la première publication |
| GET | `/campaigns/:cid/party-stats` | toutes les soirées commencées : `{ sessions: [{ sessionId, number, title, date, status, minutes, players, rolls, d20, avg, nat20, nat1, dealt, taken, healed, defeated, gold, xp }], players: [{ userId, name, me, characters, sessions, dice: { rolls, d20, avg, nat20, nat1, dealt, bigHit } \| null, taken, healed, falls, xp }], totals: { sessions, minutes, rolls, d20, avg, nat20, nat1, dealt, taken, healed, defeated, gold, xp, quotes, falls }, me: { consent }, lang }`. `dice` d'un joueur : à lui-même toujours, aux autres seulement s'il partage ses statistiques de dés |

Bilan : `{ v, session: { id, title, number, status, startedAt, endedAt, date, gameDate }, lang, time: { played, paused, world } (minutes ; null si retiré), rolls: { key: 'dice', total, d20, avg, nat20, nat1, dealt, withheld, people: [{ key: 'roll:<userId>', name, player, rolls, d20, avg, nat20, nat1, best }] }, combats: [{ key: 'combat:<id>', name, rounds, foes, defeated: [{ name, n, of }], defeatedTotal }], party: [{ key: 'pc:<id>', name, player, taken, healed, falls, death, dealt, bigHit }], loot: [{ key: 'loot:<id>', title, gp, items, itemCount }], xp: [{ key: 'xp:<id>', name, amount }], quests: [{ key: 'quest:<id>', title, status, before, change: new|status|updated }], quotes: [{ key: 'quote:<id>', text, author }], distinctions: [{ key: 'dist:<id>', id, icon, who: [{ name }], n, avg?, label? }], at }`. Clés de ligne à retirer : `dice`, `time`, `world` et les `key` ci-dessus. Distinctions (au plus huit, jamais blessantes) : `thunder` (plus gros coup), `stars` (20 naturels), `rampart` (dégâts encaissés), `brink` (retour de 0 PV), `mend` (soins reçus), `voice` (citations), `storm` (dégâts infligés), `peak` (plus haut total), `mischief` (1 naturels, avec bienveillance), `steady` (meilleure moyenne au d20, au moins deux joueurs avec cinq d20), `tireless` (jets publics).

## Notifications, temps réel, fichiers, IA, exports

| Méthode | Route | Notes |
| --- | --- | --- |
| GET | `/campaigns/:cid/events` | **SSE** : `event: hello`, `event: change` `{kind: entry|character|combat|member|campaign|dice|notification, id, action, type?, notification?}`, `event: ping` |
| GET | `/notifications?campaign=&unread=1` | `{ items, unread }` ; types : `your_turn, revealed, gm_answer` (`payload.answer` : début de la réponse), `comment, mention, session, expedition` (rappels : `payload.reminder` = `tomorrow|today|soon`, `payload.time`), `gm_bonus` (`payload` : `characterId, name, action: added|removed, target, value, label, by, title` — `title` déjà rédigé dans la langue du joueur), `recap` (bilan de la soirée publié : `payload` `entryId, sessionId, title`), `admin_alert` (2.2.1, administrateurs, **hors campagne** : `campaignId` null, `payload` `check, level, action: raised|worse|ongoing|resolved|test, label, text, fix`, textes dans la langue du destinataire ; avec `campaign=`, la liste et le compteur comprennent les notifications hors campagne) ; `on_deck` (« tu es le prochain ») arrive seulement en temps réel, sans cloche ni push |
| POST | `/notifications/read` | `{ ids: [...] | 'all' }` |
| POST | `/client-errors` | (2.2.1) tout compte connecté, en-tête `X-Grimoire` : `{ message, stack?, place?, version? }` → 202 `{ ok, kept }` ; erreur inattendue du navigateur inscrite au journal des erreurs (endroit sans identifiant, `version` = version du serveur · empreinte du client) ; au plus 30 par compte et par 10 minutes, 300 par heure pour tout le serveur (au-delà : 202 `kept: false`) |
| POST | `/push/subscribe` · `/push/unsubscribe` | abonnement Web Push (`features.vapidPublicKey`) |
| POST | `/campaigns/:cid/assets` | multipart `file` (+ `visibility`, `name`) ; PNG, JPEG, WebP, GIF, AVIF, PDF ; ≤ 8 Mo → `{ id, url, mime, size }` |
| GET / PATCH / DELETE | `/campaigns/:cid/assets/:id` | fichier (contrôle d'accès) |
| GET | `/campaigns/:cid/ai` | `{ available, source: user|campaign|server, model }` |
| POST | `/campaigns/:cid/ai[?stream=1]` | `{ mode, input, history?, sessionId?, entryId?, characterId?, voice?, lang? }` ; modes : `ask, turn, rules, memory, cleanup, recap, chronicle, briefing, translate, generator (MJ), command` ; flux SSE `event: text {d}`, `done {text, json?}`, `error`. Modes `ask`, `turn`, `rules` : Claude reçoit la fiche **calculée** du personnage du joueur (`derive()` : CA, initiative, vitesse et son détail, attaques chiffrées, DD, emplacements, ressources restantes, bonus sourcés) et un résumé de ses réserves et registres (les siens seulement). Mode `command` (2.0, R23 ; pas pour un invité) : `input` = saisie que la barre de commande n'a pas comprise ; `json` = `{ command, explanation, parsed: { c, args }, preview: { q, d, msgs } | { error } }` — commande vérifiée par la barre du moteur (`null` si inconnue), aperçu calculé sur une copie de la fiche du joueur ; **rien n'est appliqué** : le client exécute la commande seulement après « Appliquer » |
| GET / PUT / DELETE | `/campaigns/:cid/secrets[/:kind]` | MJ : `anthropic`, `slack_webhook` |
| GET / POST | `/campaigns/:cid/slack` | POST `{ text, confirm: true, sessionId? }` — **toujours après confirmation explicite dans l'interface** (`sessionId` : marque `slackPostedAt`) |
| GET | `/docs/:name?lang=` | guide brut en Markdown `{ name, lang, markdown }` (adresse réelle substituée) : `joueur` et `connecteur` pour tous, `mj` pour un MJ (d'au moins une campagne) ou un administrateur, `deploiement` pour un administrateur (sinon 403 « Réservé au MJ. » / « Réservé à l'administrateur. ») ; repli sur le français si la traduction manque (`lang` le dit) |
| GET | `/help?lang=fr\|en` | centre d'aide (sans `lang` : langue du compte) : `{ lang, version, who: { isAdmin, isGm }, guides: [{ id, lang, title, intro, sections: [{ id, title, level: 2\|3, parent, keys, md }] }], news }` — seulement les guides que le compte peut lire (mêmes règles que `/docs/:name`), découpés par `shared/help.js` (`parseGuide`). `keys` : clés stables écrites dans le guide (`<!-- aide: fiche sac -->`, mêmes clés en français et en anglais) pour les liens profonds et l'aide de chaque écran. `news` : notes de la version en service tirées de `CHANGELOG.md` / `CHANGELOG.en.md` `{ version, date, title, md, current, highlights, lang }` (ou la dernière version publiée, `current: false`) |
| GET | `/campaigns/:cid/first-steps` | « Premiers pas » de l'acteur `{ role, steps: [{ id, done }] }` ; MJ : `campagne, inviter, maison, rencontre, ecran, soiree, butin` ; joueur : `perso, des, sac, carnet, wiki, soiree` ; invité : aucune étape. Cases cochées d'après des comptes en SQL limités à ce que l'acteur a fait ou peut savoir (ses fiches, ses jets, ses notes, sa présence ; pour le MJ, les membres, invitations, contenu maison, liens d'écran et soirées de la campagne, ses rencontres, son butin et son XP) |
| GET | `/campaigns/:cid/achievements` · `/pantheon` | succès du groupe, personnages tombés |
| GET | `/campaigns/:cid/export?format=json|md|ics&scope=mine|readable` | sauvegarde JSON, coffre Obsidian (zip), agenda |
| GET | `/campaigns/:cid/book` | livre de campagne (sessions publiques + pages communes) |
| POST | `/campaigns/:cid/import/hq/preview` · `/import/hq` | sauvegarde d'une appli « … HQ » (Tobin HQ, Mass Baf' HQ… : `app` terminé par « HQ » ; `source` facultatif pour un fichier converti) ; `{ backup, character? }` → tout en privé. Préfixe des documents du personnage détecté (`<préfixe>/fiche`, `<préfixe>/etat`), fiche convertie par `migrateTobin`, thème d'après le personnage, `importedFrom` (nom de l'appli). Aperçu : `{ app, prefix, character, theme, journal{…}, party, bestiary, bestiaryImages, sessions, summaries, registry, bakeries, gifts, reserve, inventory }` ; import : `{ app, character, theme, created, skipped, linked, images }`. Résumés de session (`resumeFR`), registres (chaussures gauches, « Carnet des boulangeries », « Pains donnés »), bestiaire (`portraitAlt`, `portraitCredit`, `portraitSource` https, `portraitLicense` ; image intégrée `data:image/…` importée en fichier privé) ; le lien « officiel » vers un site tiers n'est jamais repris. Ré-import sans doublon. `/import/tobinhq[/preview]` : même route (1.x). **Limites** (audit 2.0) : 413 `import_too_large` `{ what, max, n }` avant toute écriture au-delà de 24 niveaux d'imbrication, 200 000 nœuds, 2 000 journaux, 300 membres du groupe, 500 créatures, 500 séances, 5 000 notes de séance, 2 000 pièces de registre, visites ou dons, 5 000 lignes d'historique, 60 images, 100 liens par élément, 10 000 liens, 6 000 éléments en tout ; tout l'import dans une transaction (une erreur n'écrit rien) ; 429 au-delà de 10 imports et 60 aperçus par heure et par utilisateur. Un bonus « du MJ » de la fiche importée (`vitesseMJ`) devient un bonus ordinaire « Importé de … (à confirmer par le MJ) » |

## Écran de table (2.0)

Un jeton « affichage » par écran (télévision, tablette posée sur la table), créé et révoqué par un MJ. Il ne donne accès qu'aux routes `/display/:token…`, en lecture seule, avec **moins** que les droits d'un invité : seulement ce qui est publié au groupe.

| Méthode | Route | Notes |
| --- | --- | --- |
| GET / POST | `/campaigns/:cid/display-tokens` | MJ : liste `[{ ref, label, createdAt, lastUsedAt, createdByName }]` ; POST `{ label? }` → 201 `{ ref, token, url: '<BASE_URL>/#/tv/<jeton>', label, createdAt }` (**affiché une seule fois** ; 10 écrans actifs au plus) |
| DELETE | `/campaigns/:cid/display-tokens/:ref` | MJ : révoque (l'écran ouvert est coupé tout de suite). Un écran s'éteint aussi seul après 30 jours sans usage, ou quand son créateur n'est plus MJ de la campagne ou est bloqué |
| GET | `/display/:token` | sans compte : `{ campaign: { id, name, lang }, label, session: { id, title, number, gameDate, startedAt, paused: { at } \| null } \| null, combat: { id, name, round, started, turn: { id, name, kind } \| null, order: [{ id, name, kind, init, current, hpState?, conditions, exhaustion? }] } \| null, revealed: { id, type: handout\|map, title, body, revealedAt, image, data? (carte) } \| null, quote: { id, text, author, at } \| null, recap: <bilan> \| null, at }`. `recap` : le bilan de la soirée que le MJ a envoyé à l'écran (`recapCard.tv`), sans les lignes retirées, tant qu'aucune nouvelle soirée n'a commencé depuis. Jamais de combattant caché (ni son tour), de PV chiffrés, de CA, de note ou de journal ; PJ selon le partage de groupe de leur joueur ; document ou carte : le dernier révélé au groupe pendant la soirée en cours (vue d'un non-MJ) ; citation du soir : la dernière citation publiée pendant la soirée (sinon la dernière). 404 si le jeton est inconnu ou révoqué |
| GET | `/display/:token` → `board` | (2.2) `{ id, type: 'map', title, data (carte projetée), board (plateau projeté comme pour le groupe), image }` de la carte mise « Sur l'écran de table » par le MJ (publiée au groupe ; la plus récente), sinon `null` |
| GET | `/display/:token/assets/:id` | seulement le fichier du document ou de la carte révélés (ou de la carte sur l'écran de table), et seulement s'il est publié au groupe |
| GET | `/display/:token/dice` | sans compte, `Cache-Control: no-store` : `{ settings: { show, combatOnly, duration, size }, items: [{ id, at, who: { key, name, character, gm }, look, nature, label, expr, total, nat, crit, fumble, nat20, nat1, adv, dis, physical, faces, more }], combat, at }` : les 10 derniers jets **publiés au groupe** des trois dernières heures (jamais un jet privé ni un jet « au MJ », même du MJ), aucun si le MJ a coupé l'affichage, seulement ceux du combat en cours avec `combatOnly` ; `who.key` est un repère opaque propre à la campagne (ni identifiant de compte ni de personnage) ; `crit`/`fumble` : jets d'attaque seulement (ou de nature inconnue), sinon `nat20`/`nat1` ; `faces` : 20 dés au plus (`more` : le reste) ; `at` : heure du serveur (l'écran n'anime que les jets de moins de 15 s) |
| GET | `/display/:token/events` | **SSE** : `hello`, puis `change` (`{ kind, id, action }` des entrées publiées, du combat, des personnages, des réglages de la campagne et des jets **publics** `kind: dice`) : l'écran relit alors `/display/:token` (ou `/display/:token/dice` pour un jet). Un jet privé ou « au MJ » n'est jamais annoncé à l'écran. Coupé à la révocation |

`settings.tvDice` : dés sur l'écran de table, écrit par le MJ (`PATCH /campaigns/:cid { settings: { tvDice } }`, remplace tout l'objet) : `{ show: bool (défaut true), combatOnly: bool, duration: 3 à 15 (secondes, défaut 6), size: s|m|l (cartes visibles à la fois : 6, 4, 2 ; défaut m) }` ; autre chose qu'un objet, durée ou taille hors liste = 400.

## Connecteur Claude (MCP)

`/mcp` (Streamable HTTP, jeton OAuth), métadonnées `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server` (avec `authorization_response_iss_parameter_supported`), points `/authorize` (redirection avec `iss`, RFC 9207), `/token`, `/register`, `/revoke` (avec le `client_id`, un jeton d'accès ou de renouvellement révoque toute la connexion). Voir `docs/CONNECTEUR_CLAUDE.md`.

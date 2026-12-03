# API REST du Grimoire (référence pour le client et les intégrations)

Toutes les routes sont sous `/api`, en JSON. Session par cookie `gdg_session` (HttpOnly).
Écritures (POST, PATCH, PUT, DELETE) : en-tête **`X-Grimoire: 1` obligatoire**, `Idempotency-Key: <uuid>` conseillé (rejeu sûr des saisies hors ligne).
Erreurs : `{ "error": { "code", "message", ...extra } }`. Codes : 400 `bad_request` (ou un code précis), 401 `unauthorized`, 403 `forbidden`, 404 `not_found`, 409 `conflict` (avec `current` : la version actuelle), 412 `ai_unavailable` / `slack_unconfigured`, 413 `too_large`, 429 `rate_limited`.
Concurrence : `PATCH` d'entrée et `PUT` de fiche acceptent `ifVersion` (corps) ou `If-Match: <version>`.

`:cid` = identifiant de campagne. Tous les objets ont des identifiants de 12 caractères et des dates ISO UTC.

## Comptes

| Méthode | Route | Corps / requête | Réponse |
| --- | --- | --- | --- |
| POST | `/auth/login` | `{ username, password }` | `{ user }` + cookie |
| POST | `/auth/logout` | | `{ ok }` |
| GET | `/invites/:token` | | `{ campaignName, role }` (404 si invalide/expirée) |
| POST | `/invites/:token/accept` | connecté : `{}` ; sinon `{ username, password, displayName, lang }` | 201 `{ user, campaignId }` + cookie |
| GET | `/me` | | `{ user, campaigns: [{id,name,role,members,settings}], features: {mcp, ai, push, vapidPublicKey, srd, baseUrl, version} }` |
| PATCH | `/me` | `{ displayName?, email?, lang?: 'fr'|'en', prefs?: {...fusion} }` | `{ user }` |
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
| GET / POST / DELETE | `/campaigns/:cid/invites[/:ref]` | MJ : POST `{ role, days?, note? }` → `{ token, url, expiresAt }` |
| POST | `/admin/invites` | admin : invitation sans campagne `{ makeAdmin?, days? }` |
| GET | `/admin/health` | admin : bilan de santé du serveur (le même que `admin.sh doctor`), dans la langue du compte : `{ ok, errors, warnings, checks: [{ id, level: ok\|warn\|error, text, fix? }], summary, checkedAt }` |
| GET / PATCH / PUT | `/campaigns/:cid/prefs` | mes réglages pour cette campagne (tableau de bord, thème…) ; PATCH fusionne, PUT remplace |
| GET | `/campaigns/:cid/activity?limit&before` | fil d'activité filtré par mes droits : `[{ id, verb, actorName, entryId, entryType, entryTitle, characterId, characterName, detail, createdAt }]` |

`settings` de campagne (libre, conseillé) : `lang` du contenu partagé, `tithe` (0.1), `guildName`, `calendar` (calendrier en jeu), `slackChannelName`, `timezone` (fuseau IANA, défaut `Europe/Paris` : heures des expéditions, rappels, export ICS).

## Entrées (tout ce qui s'écrit : notes, wiki, quêtes, butin…)

Types : `note, npc, place, faction, item, quest, clue, creature, session, event, rumor, quote, handout, loot, collection, collection_item, map, pin, expedition, question, relation, stash, theory, calendar, debt, achievement, encounter, reminder, counter`.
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

Liens dans le texte : `[[entry:ID]]` ou `[[entry:ID|libellé]]` (créent des liens et rétroliens) ; `@identifiant` notifie la personne si elle peut lire l'entrée. Le serveur transforme aussi `@Nom` (jusqu'à 6 mots) et `[[Nom]]` en `[[entry:ID|Nom]]`, à la création et à la modification, quand **une seule** fiche lisible par l'auteur porte ce titre (types `npc, place, faction, item, quest, creature, clue` ; accents et casse ignorés) ; un texte publié au groupe ne pointe que vers des fiches publiées. Sinon le texte reste tel quel ; le code, les adresses e-mail et les liens existants ne sont pas touchés.

### Conventions de `data` par type (le serveur stocke librement ; respecter ces clés)

- Commun : `tags: string[]`, `portrait: assetId`, `summary: string`. Crédit du portrait (2.0) : `portraitAlt` (texte alternatif), `portraitCredit`, `portraitSource` (adresse https seulement), `portraitLicense` (`pd | cc0 | cc-by | cc-by-sa | own | permission | other`) ; une source exige un crédit. Jamais de lien « officiel » vers un site tiers.
- `quest` : `status: open|active|done|abandoned|personal`, `participants: userId[]`, `giver: entryId`, `reward`.
- `npc` : `role`, `place: entryId|string`, `attitude` (amical, neutre, hostile…), `alive: bool`, `faction: entryId`.
- `place` : `region`, `map: { mapId, x, y }`. `faction` : `reputation: { [characterId]: -3..3 }`.
- `creature` : `srd: { kind:'monstre', id }`, `status` (liste fermée : `met | defeated | fled | mystery | rumor | ally` ; un ancien texte libre reste lu), `statusNote` (précision libre), `count`, `srdShown: bool` (le MJ montre les statistiques SRD liées aux joueurs). Les statistiques suivent le réglage de campagne `settings.srdStats` : `never | revealed` (défaut : monstres liés à une créature publiée par le MJ ou marquée `srdShown`) `| always` ; le MJ voit tout. Données SRD publiques : protection contre le divulgâchage, pas un secret.
- `session` : `status: planned|live|ended`, `number`, `date` (AAAA-MM-JJ), `time` (HH:MM), `startedAt`, `endedAt`, `gameDate`, `present: userId[]`, `characters: characterId[]`, `recap` (résumé validé), `slackPostedAt`.
- `event` (ligne du fil de session) : `kind: note|loot|kill|quote|clue|npc|place|death|level|rest|other`, `at`.
- `loot` : `coins: {pp,gp,ep,sp,cp}`, `items: [{ name, value (po), qty, carrier: characterId|userId|'guild', magic: bool, attuned: characterId, keep: bool }]`, `participants: userId[]`, `tithe: 0.1`, `split: {...}` (voir `shared/loot.js`), `settled: bool`, `sessionId`, `fromEvent` (ligne du fil d'où le butin a été pré-rempli).
- `debt` : `from: userId`, `to: userId`, `cp: int`, `reason`, `settled: bool`.
- `stash` (inventaire de groupe) : `items: [{ id, name, qty, note, holder }]`.
- `collection` : `fields: string[]`, `icon`, `template`, `schema: [{ key, type, label?, main?, options?, max?, half?, kinds? }]` (types : `text, longtext, number, qty, money (pièces de cuivre), rating (half : demi-étoiles), select, choice, date, entry ({ id, title } ou texte), person`), `groupBy`, `summary: { sum, avg, best }`, `related: collectionId[]` (registres liés), `stock: { characterId, resource, field, sign: 1|-1 }` (réserve liée : chaque nouvelle pièce propose `recoverResource`/`useResource` sur la fiche, voir `web/src/views/_registres-logic.js` `setStockAction`) ; `collection_item` (enfant via `parentId`) : valeurs des champs, `n` (numéro).
- `rumor` / `theory` : `status: open|confirmed|debunked` (le MJ tranche), `source`.
- `quote` : `author` (personnage ou joueur), `sessionId`.
- `relation` : `from: entryId|characterId`, `to: entryId|characterId`, `attitude: -3..3`, `note`.
- `map` : `image: assetId`, `width`, `height` ; `pin` (enfant de la carte) : `x`, `y` (0..1), `entryId`, `revealed: bool`, `path: [[x,y]…]`.
- `expedition` : `status: proposed|scheduled|done|cancelled`, `goal`, `date`, `time`, `signups: [{ userId, characterId, at }]`, `max`, `gmApproved: bool`.
- `calendar` (disponibilités) : `slots: [{ date, time }]`, `answers: { [userId]: { [slotIndex]: 'yes'|'maybe'|'no' } }`, `chosen`.
- `question` (boîte « Au MJ ») : visibilité `gm` par défaut, `resolved: bool`, `answer`.
- `handout` : `assetId`, `revealAt` (date planifiée), contenu révélé en passant la visibilité à `group`.
- `encounter` (MJ) : `monsters: [{ srd, name, count, hp, ac, init }]`, `notes`.
- `achievement` : `icon`, `earnedAt`, `by: userId[]`. `counter` : `value`, `step`. `reminder` : `due`, `done`.

## Personnages

| Méthode | Route | Notes |
| --- | --- | --- |
| GET | `/campaigns/:cid/characters?owner=me&status=` | vue selon le partage : `access: owner|full|status|name` |
| POST | `/campaigns/:cid/characters` | `{ name, sheet? , options? (pour newSheet), shareGroup?, shareGm?, theme? }` |
| GET / PATCH / DELETE | `/campaigns/:cid/characters/:id` | PATCH : `{ name?, status?: active|retired|dead, shareGroup?: full|status|name, shareGm?: full|status, theme? }` |
| PUT | `…/characters/:id/sheet` | `{ sheet, ifVersion?, label? }` (édition libre) |
| POST | `…/characters/:id/actions` | `{ action, args }` → `{ character, q, d, msgs }` (moteur `shared/rules`, liste dans `ACTIONS`) |
| POST | `…/characters/:id/undo` | annule la dernière modification |
| GET | `…/characters/:id/history` | journal des actions |

Vue d'un personnage : `{ id, name, ownerId, ownerName, status, theme, portrait, access, species, classes, level, hpState: unhurt|hurt|bloodied|down|dead, conditions, sheet?, version?, shareGroup?, shareGm? }`.

## Jouer

| Méthode | Route | Notes |
| --- | --- | --- |
| GET | `/campaigns/:cid/sessions/live` | sessions en cours |
| POST | `/campaigns/:cid/sessions` | `{ title?, number?, gameDate?, present? }` → entrée `session` publique, `data.status = live` |
| POST | `…/sessions/:id/join` · `/leave` | présence `{ characterId? }` |
| GET / POST | `…/sessions/:id/feed` | fil commun : POST `{ body, kind?, visibility? (group par défaut) }` |
| POST | `…/sessions/:id/end` | `{ summary? }` (présents ou MJ) |
| GET | `…/sessions/:id/digest` | matière du résumé sans IA, dans la langue du contenu de la campagne et selon les droits du lecteur : combats (monstres vaincus, dégâts visibles), butins publiés, documents révélés |
| GET | `/campaigns/:cid/combat` | `{ current }` (combat actif ou null) |
| POST | `/campaigns/:cid/combats` | `{ name?, combatants: [{ kind: pc|npc|ally|lair, characterId?, name, init, hp, ac, hidden, showHp, srd }] }` |
| POST | `/campaigns/:cid/combats/:id/ops` | `{ action, args, ifVersion? }` : `join {characterId, init}`, `add {combatants}`, `setInit {id, init}`, `update {id, name?, hp?, damage?, ac?, hidden?, showHp?, note?}`, `conditions {id, conditions, exhaustion?}`, `remove {id}`, `next`, `prev`, `end`, `reopen` |
| POST / GET | `/campaigns/:cid/dice` | `{ expr, label?, visibility?: private|gm|group, characterId?, adv?, dis?, luck?, crit? }` ; GET `?mine=1&limit=` ; `GET …/dice/stats` (avec consentement) |
| GET | `/campaigns/:cid/search?q=&types=&srd=0` | `{ entries, characters, srd }` |
| GET | `/srd/search?q=&kind=` · `/srd/:kind/:id` | compendium SRD 5.2.1 (CC-BY-4.0) |

Combat (vue) : `{ id, status, round, turnId, order: [{ id, name, init, kind, characterId, ownerId, conditions, hidden, hp?, hpState?, ac? }], log, canDrive, version }`. Le meneur (MJ ou lanceur) voit les combattants cachés et les PV des monstres. Un personnage joueur n'a qu'une vérité : ses PV, ses états et son épuisement (`exhaustion`) sont ceux de sa fiche ; `conditions` sur un PJ passe par le moteur de règles de sa fiche (annulable) et n'est permis qu'à son joueur (sinon 403, code `pc_owner_only`, message traduit).

## Notifications, temps réel, fichiers, IA, exports

| Méthode | Route | Notes |
| --- | --- | --- |
| GET | `/campaigns/:cid/events` | **SSE** : `event: hello`, `event: change` `{kind: entry|character|combat|member|campaign|dice|notification, id, action, type?, notification?}`, `event: ping` |
| GET | `/notifications?campaign=&unread=1` | `{ items, unread }` ; types : `your_turn, revealed, gm_answer` (`payload.answer` : début de la réponse), `comment, mention, session, expedition` (rappels : `payload.reminder` = `tomorrow|today|soon`, `payload.time`) ; `on_deck` (« tu es le prochain ») arrive seulement en temps réel, sans cloche ni push |
| POST | `/notifications/read` | `{ ids: [...] | 'all' }` |
| POST | `/push/subscribe` · `/push/unsubscribe` | abonnement Web Push (`features.vapidPublicKey`) |
| POST | `/campaigns/:cid/assets` | multipart `file` (+ `visibility`, `name`) ; PNG, JPEG, WebP, GIF, AVIF, PDF ; ≤ 8 Mo → `{ id, url, mime, size }` |
| GET / PATCH / DELETE | `/campaigns/:cid/assets/:id` | fichier (contrôle d'accès) |
| GET | `/campaigns/:cid/ai` | `{ available, source: user|campaign|server, model }` |
| POST | `/campaigns/:cid/ai[?stream=1]` | `{ mode, input, history?, sessionId?, entryId?, characterId?, voice?, lang? }` ; modes : `ask, turn, rules, memory, cleanup, recap, chronicle, briefing, translate, generator (MJ)` ; flux SSE `event: text {d}`, `done {text, json?}`, `error` |
| GET / PUT / DELETE | `/campaigns/:cid/secrets[/:kind]` | MJ : `anthropic`, `slack_webhook` |
| GET / POST | `/campaigns/:cid/slack` | POST `{ text, confirm: true, sessionId? }` — **toujours après confirmation explicite dans l'interface** (`sessionId` : marque `slackPostedAt`) |
| GET | `/docs/:name?lang=` | guides en Markdown : `connecteur`, `joueur`, `deploiement` (adresse réelle substituée) |
| GET | `/campaigns/:cid/achievements` · `/pantheon` | succès du groupe, personnages tombés |
| GET | `/campaigns/:cid/export?format=json|md|ics&scope=mine|readable` | sauvegarde JSON, coffre Obsidian (zip), agenda |
| GET | `/campaigns/:cid/book` | livre de campagne (sessions publiques + pages communes) |
| POST | `/campaigns/:cid/import/tobinhq/preview` · `/import/tobinhq` | sauvegarde Tobin HQ (`{ backup, character? }`) → tout en privé |

## Connecteur Claude (MCP)

`/mcp` (Streamable HTTP, jeton OAuth), métadonnées `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server` (avec `authorization_response_iss_parameter_supported`), points `/authorize` (redirection avec `iss`, RFC 9207), `/token`, `/register`, `/revoke` (avec le `client_id`, un jeton d'accès ou de renouvellement révoque toute la connexion). Voir `docs/CONNECTEUR_CLAUDE.md`.

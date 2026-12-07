# Release notes

English release notes for the players, the GM and the administrator, shown in the app under **Help → What's new** for the version in service. The full development log, in French, is `CHANGELOG.md`.

## 2.13.0 (7 December 2026) — backend v3

**Three migrations, all additive, applied on their own at start-up**: 017 (durable tasks: tables `tasks`, `task_lock`, `durable_state`), 018 (live updates: tables `rt_seq` and `rt_events`, a short event log) and 019 (three computed columns `data_status`, `data_date`, `data_kind` on the entries table and their indexes; nothing is rewritten, a few seconds on a very large database). **Nothing required from the administrator** except deploying the archive. This first update to 2.13 still takes the site down for a few seconds (the 2.12 script runs it); the following ones are seamless. After the update, the health report says "Database check: not run yet" until the first night: that is expected.

In short:

- **Updates no longer take the site down** [all]: from the next release on, the new version starts next to the old one and takes over once it answers; open pages reconnect on their own in under a second and no write is lost. If anything goes wrong, the update falls back on its own to the previous method.
- **Nothing lost after a dropout** [all]: after a network dropout or a phone going to sleep, the app resumes exactly where it stopped, with nothing lost and nothing received twice; and a game night needs far fewer reloads (171 → 20 on a typical night), because each change arrives as each person may see it.
- **Who is here, and who is typing** [players, GM]: the session log shows who is online and on which screen, and "… is typing" under the shared log and comments. A guest never appears, and a screen you cannot read is never named.
- **Tokens dragged live and GM cursor** [GM]: on a map without fog, players see a token move while the GM drags it; "Show my cursor" (board settings) shows the GM's pointer to players. A hidden token never moves on their side.
- **Nothing lost when the server restarts** [players, GM]: a poll's automatic closing, reminders, pending emails, alerts and the ambience playing survive a restart or an update; what fell due during the downtime runs once when the server is back, never twice.
- **Data checked on every save** [players, GM]: every wiki entry and every character sheet is checked, from the app as from Claude; a clearly wrong value is refused with a message naming the field to fix. Nothing old is ever refused or lost.
- **Faster** [all]: filtered lists and the session in progress read indexed columns (3 to 19 times faster on 100,000 entries); computing a sheet only redoes what a change touched (0.09 ms for a level 20 multiclass sheet), with strictly identical results.
- **Disk full: a clear message** [all]: when the server's disk is full, a write is refused with "nothing was saved, please tell the administrator"; the app stays readable.

In detail:

- **Live updates v2** (BK1): a sequence number per campaign and a short log of notices (1,000 events or 12 h); exact resume with `Last-Event-ID` (or `?lastEventId=`), otherwise one full reload; each event carries the object as projected for each recipient according to their rights (entries, sheet sharing, hidden combatants, rolls "to the GM", board and fog), the table screen only gets notices; presence (screen, "… is typing", an aside to the GM shown to the GM only; no guest and no table screen); live gestures on the map. 2.12 clients still open keep working until they reload.
- **Durable tasks** (BK2): a single scheduler replaces in-memory timers (polls, emails, reminders, digests, alerts, housekeeping, database upkeep, ambience playing); a lock in the database (one process at a time), retries with growing delays, final failures in the error log, late tasks flagged by the health report; the X-card stays in memory, by choice of anonymity.
- **Domain schemas** (BK3): one schema per entry type (39) and for the sheet, checked on write (app, connector, AI, import, campaign copy) with the `invalid_data` and `invalid_sheet` errors in English and French; a data version and upgrade on read; a value already saved is never refused, unknown fields are kept.
- **Indexed columns** (BK11) and **database upkeep** (SV5): an integrity check every night (health report and alerts), regular `ANALYZE`, weekly compaction when space is wasted, a slow query log (`SLOW_QUERY_MS`, `SLOW_QUERY_SAMPLE`, optional).
- **Seamless updates** (SV1): blue/green switch through a second container (`relais`) and Caddy; a 10-minute return window (`UPDATE_RETURN_MINUTES`) with `update.sh --retour`, `--etat`, `--terminer`; automatic fallback to the previous method if any step fails (`UPDATE_MODE=classique` keeps it for good). Rehearsed under Docker: 0 failed health check out of 235 probes during a switch, longest gap 137 ms, 243 of 243 writes found again.
- **Incremental rules engine** (BK10): identical results on 5,951 sheets compared with 2.12.0; benchmark `npm run banc:fiche`.
- **Domain modules** (BK5): services sorted into six domains (account, campaign, character, table, world, GM) in `server/domaines.js`, with their interfaces; an import crossing a boundary is refused by the Forge and by `npm test`.
- **Forge**: new layers QA8 "Live updates and concurrency" (filtered broadcast, races, dropouts and resumes, a five-browser game night) and QA10 "Data and operations" (upgrade from every version 2.0.0 to 2.12.0, identical backup and restore, deployment and rollback, load of 3 tables and 30 players with 500 live connections, hard kill during writes, disk full); replayable randomness and clock in tests (`GRIMOIRE_TEST_GRAINE`, `GRIMOIRE_TEST_HORLOGE`, ignored in production).
- **For developers**: `server/lib/taches.js`, `server/services/entretien.js`, `server/schemas/`, `server/services/presence.js`, `server/lib/relais.js`, `shared/rules/incremental.js`, `server/domaines.js`, layers `qa8-temps-reel` and `qa10-exploitation`.

## 2.12.0 (7 December 2026) — the quality Forge

**No migration.** Nothing to do for the administrator except deploy the archive. Nothing changes in the installation: the Forge only runs on the development machine.

In short:

- **A quality Forge behind every release** [all]: before going to production, every release now goes through a single gate that checks the whole Grimoire: every API route for every kind of account, every Claude connector tool for every role, private data leaks, the code contract and the full test suite; a release ships only with a green gate.
- **No more internal error on a damaged request** [all]: a badly encoded address, an unreadable body or a malformed file upload got "Internal server error" and filled the administrator's error log; the server now answers "Invalid request" or "Request too large", and logs nothing.
- **Claude connector: member text always fenced** [players, GM]: log lines, poll questions, quotes and rumours, an expedition's goal and place, and a character's raw sheet now reach Claude as data, never as instructions.
- **Claude connector in English** [players, GM]: for an English account, a character's raw sheet no longer contains French names, and GM bonuses are shown in English quotation marks.
- **No leak found** [players, GM]: 27 unique strings planted in private places (private notes, GM lair, session plan, "name only" sheets, hidden combatant, secret roll request, unopened gift, another campaign…) only show up for whoever may see them, through every reading path.

In detail:

- **The Forge** (`npm run forge -- --niveau=eclair|chantier|version|nuit`, guide `docs/FORGE.md`): four levels (Flash in under a minute, Work site, Release, Night), a one-page report (`forge-rapport/rapport.html`) showing what went backwards since the previous run, and the release gate.
- **Use-case catalogue** (QA1): the 661 code elements (330 routes, 59 connector tools and 5 prompts, 56 screens, 71 sheet actions, 39 entry types, 19 modules, 82 help sections) belong to 118 use cases; an element added without a use case makes the Forge fail. The 11 questions still open since the 2.10 review are listed there as "pending".
- **Static contract** (QA2): no package or file from another site in the client, FR/EN parity, no name from the publisher's product line, additive migrations, data escaped before entering the page, no secret in the repository, lint and type checks on every run.
- **API contract** (QA4): every route has its access declaration for 11 actors (anonymous, guest, player, other player, GM, second GM, guest GM of an expedition, administrator, table screen, blocked account, former member), tried in 5 campaign states (14,003 requests, all as declared); 12,012 hostile requests (wrong types, limit sizes, tricky Unicode, impossible dates) without a single 500 error; replayed writes without double effect.
- **Zero leak by canaries** (QA5): pages, search, exports, Campaign book, calendar, Claude connector, live updates, AI context, Monday digest and table screen harvested for every actor.
- **Connector bench** (QA6): MCP protocol (14 checks), OAuth 2.1 sign-in end to end (11), and every tool for 6 roles, 3 campaign states and 2 languages (2,616 calls, same verdict as the equivalent route).
- **Type checking** (BK12): the server, rules engine and scripts are checked by TypeScript in check-only mode (`npm run typecheck`, a development tool; nothing is compiled or shipped).
- **Fixes**: a screen transition aborted on a busy device no longer writes an error in the console; 500 errors on a badly encoded path parameter, an unknown charset or compression, an unreadable compressed body and a malformed file upload (portraits, ambiance); a 500 error when hiring a follower with a badly given expedition (now "Expedition not found"); in a trial environment, the email invitation now says "no email is sent" instead of "try again later"; release notes quote the official attribution of each rules version; a campaign export test that sometimes failed under load.
- **For developers**: `scripts/forge.mjs`, `test/forge/` (layers, catalogue, access declarations, benches), `tsconfig.json`; a new screen, route, tool or entry type has its use case in `test/forge/catalogue/`, and each route its declaration in `test/forge/acces/`.

## 2.11.0 (7 December 2026) — editable session notes

**No migration.** Nothing to do for the administrator except deploy the archive.

In short:

- **Correct a past session's summary** [all]: **Correct the summary** under each session in the Timeline, or from Session → Previously…; the corrected summary shows everywhere (Timeline, Campaign book, Previously…) and the old text stays in the session's history.
- **Correct your log lines** [players, GM]: the pencil at the end of one of your lines corrects it in place, during the game night as well as afterwards; it is marked "edited". The GM can also correct the lines players shared with the group.
- **Earlier corrections now visible** [all]: a summary corrected before 2.11 on the session's page now shows in the Timeline, the Campaign book and "Previously…".

In detail:

- **Summary**: before, a correction made on the session's page did not show in the Timeline, the Campaign book or "Previously…", which kept the summary validated at the end of the night; the server now keeps that summary in step, and the app shows the corrected text first (sessions corrected before 2.11 now show correctly). Who can correct it: any member of the campaign (as for writing it), not a guest, not in an archived campaign.
- **Log lines**: in **Tonight** during the game night and in **Timeline → Show the session log** afterwards; the line's kind and visibility don't change; an empty line is refused (to remove it, delete it); a player's private line stays invisible to everyone, the GM included.
- **Edits at the same time**: if someone corrected the same note while you were writing, the app says so and keeps your text: **Save** again replaces their version (kept in the history), **Cancel** keeps theirs.
- **For developers**: `web/src/views/_notes-seance.js` (in-place editor shared by the Timeline and "Tonight"); `entries.update` keeps `data.recap` in step with a `session`'s body; `#/c/<cid>/chronologie?corriger=<id>` opens the summary editor; scenario `test_notes_seance.py`.

## 2.10.0 (7 December 2026) — sheets follow the rules version, full release history, complete review

**No migration.** Nothing to do for the administrator except deploy the archive. After the update, every server setting is described in the deployment guide (§ 16) and in `deploy/.env.example`.

In short:

- **Sheets in SRD 5.1, Level Up A5E and Black Flag** [players, GM]: in a campaign that is not on the 2024 rules, guided creation and level up follow the campaign's version (classes, species, backgrounds, spells, feats if the GM allows them); Black Flag's Mechanist and Level Up's Marshal can be created step by step. What the Grimoire does not calculate is listed "to apply by hand".
- **Full release history** [all]: Help → Release history shows every version since the first, with what concerns you first, details to expand and a search.
- **Complete review** [all]: the whole app was reviewed (server, screens, rules, documentation); about fifty fixes, listed below.
- **For the administrator**: deployment guides completed (every variable, backup copies to the PC, new settings after an update).

In detail:

- **2014 version sheets** (T4): a sheet created in an SRD 5.1, A5E or BFRD campaign keeps its version (banner on the sheet) and follows the 2014 rules: species increases (and background increases in A5E), proficiencies and Hit Die of the version's class, Ability Score Improvement at the table's levels, exhaustion levels, a Long Rest that restores half the Hit Point Dice, spell slots and spells known read from the class table. If the GM changes the campaign's version, existing sheets keep theirs (warning on the sheet, sheets per version counted in the settings). GM setting "Rules version feats" (off by default). Multiclassing a 2014 sheet is clearly refused (the sheet is then kept by hand); A5E maneuvers and destiny, Black Flag talents and cultures stay by hand. The Claude connector shows the version, the class table and what stays by hand.
- **Release history**: pages of five versions, details fetched only when expanded, "What concerns me" / "Everything" filter, a word search across every version, a link from "What's new"; the English release notes now cover every version.
- **Server review**: the campaign export no longer carries the votes of a secret poll; "my data" sorts entries by type and follows the GM-only types rule; deleting an account hands its followers back to the GM and cancels its payment requests; cloning a campaign keeps ambiences and session plans not yet played; ambiences and followers can only be read by a GM, like plans; archiving a campaign stops the ambience playing; settling followers checks everything before writing; no more 500 errors on a repeated or malformed parameter (every route tried systematically); `docs/API.md` describes every route, and a test keeps it so.
- **Interface review**: an automatic tour opens every screen for a player, a GM, an administrator and a guest, on a phone and a PC, in French and English (console, overflow, untranslated text, contrast, 44 px touch targets); polls, followers, ambiences, downtime and traps readable in the wiki, search and book (no more "Edit" refused afterwards); "Retry" on every loading error; archived campaign without write buttons; messages suited to a guest; 86 unused texts removed; "Tour of the interface" instead of "What's new in 2.0" in the menu.
- **Rules review**: the 2024 sheet is compared with the SRD 5.2.1 tables for the 12 classes from level 1 to 20 and multiclassing (no difference); 2014 sheets: the fighter's Extra Attack (3 at level 11, 4 at 20), uses that grow with level (Action Surge, Indomitable, Channel Divinity), pools such as Lay on Hands, resources restored on a Short Rest, no 2024 rule applied (heavy weapons, shields, grappling, death saves, long rest), level prerequisites of A5E feats; hireling wages: SRD 5.2.1 does have a "Hirelings" table (2 gp a day for a skilled hireling, 2 sp otherwise), followers now call it "the version's rules" (2.9.0 called them house values); treasure: +1 to +3 ammunition can now turn up in a hoard.
- **Documentation review**: player, GM, connector and deployment guides brought back in line with the interface (button names, navigation, features of versions 2.2 to 2.10 in their place), in French and English; help tutorials fixed; the Claude connector describes the campaign's rules reference and its license (it always announced SRD 5.2.1); three tests keep the documentation in line with the code (server variables, entry types and migrations, connector tools).
- **For developers**: `shared/rules/classic.js` and `classic-creation.js` (adapter from a 2014 version's data to the engine), `GM_ONLY_TYPES` in `server/lib/perms.js`, `test/e2e/scenarios/test_visite.py` (tour of every screen), `api-doc`, `env-doc`, `architecture-doc` and orphan-key tests.

## 2.9.0 (7 December 2026) — running the session: scene-by-scene session plan, ambient sound on the table screen, hirelings and followers

**No migration**: session plans, ambiences and followers are entries (types `plan`, `ambiance`, `follower`). Nothing to do for the administrator except deploy the archive. New optional variable `MAX_AUDIO_MB` (20 MB by default): maximum size of an audio file.

In short:

- **Scene-by-scene session plan** [GM]: the session prepared scene by scene (hook, place, NPCs, encounter, handouts, clues, planned time); during the session, the "Current scene" panel of the GM screen gives one-tap actions (reveal, start the encounter, show the place on the table screen, clue found, next scene); what was not played slips to the next session.
- **Clues to place** [GM]: everything still to reveal, and which scenes each clue can turn up in.
- **Ambient sound** [GM]: your own audio files (no music supplied), grouped into ambiences ("Tavern", "Forest at night", "Combat") with a background layer and sound effects, volume, loop and fades; you control it from your phone, the table screen plays the sound.
- **Hirelings and followers** [GM]: porters, torchbearers, guards or guides hired for an outing or for the group, with wages, a share of the loot and a payer; they fight as allies, carry gear in the preparations, and closing the outing settles what they are owed. Morale as a house rule, off by default.
- **Followers** [players]: a player pays a follower from their sheet (nothing is charged without their consent), sees those of their outing and runs in combat the one the GM entrusts to them.

In detail:

- **Session plan** (M10): GM → Scenes screen (plans, upcoming sessions without a plan, "Tonight", clues to place); scenes reordered with the mouse or the keyboard; each scene links existing entries without copying them (an unreadable entry shows "Entry not accessible"); plan "Only me" or "All GMs"; an outing's guest GM runs the plans of that outing; the session recap shows which scenes were played. The table screen only shows a place or an NPC already published to the group ("Publish and show" in one confirmation). Never visible to players. "Scene-by-scene session plan" module, on by default. A GM screen layout that was already customized gets the "Current scene" panel through "Customize".
- **Ambient sound** (M11): MP3, OGG/Opus, M4A/AAC, WAV and FLAC, recognized by their first bytes, counted in the campaign's storage, always GM-only; start, crossfade, sound effect on top, pause, master volume, stop everything; the table screen shows "Enable sound" while the browser blocks sound, and the GM sees "sound on", "blocked" or "offline"; optional preview on the GM's phone with headphones; played tracks cached by the table screen. Nothing plays for players. "Ambient sound" module, on by default. The help reminds you that you must have the right to use the files you upload.
- **Followers** (M12): the same creature sheet as characters' companions (stat block from the campaign's rules version or homebrew content); SRD 5.1 wages for an SRD 5.1 campaign, otherwise a house value the GM sets; payer: a character (consent requested), the group or the guild fund; when loot is shared, after the tithe, the followers' fixed amounts come first, then the shares; deaths and departures noted in the report, rehiring possible; a token on the board in the colour of the player who controls it. Morale: a 2d6 test is offered, never applied on its own. "Hirelings and followers" module, on by default.
- **For developers**: `shared/scenes.js`, `shared/ambiance.js`, `shared/followers.js`; services `scenes.js`, `ambiance.js`, `followers.js` (the only ones writing their types); the current ambience state is kept in the server's memory (lost on restart); `POST /display/:token/sound` is the only write by a table screen token (in memory, rate-limited).

## 2.8.0 (7 December 2026) — small extras: quick poll, invitation QR code, full printable sheet, character chronicle, AI usage, your data, admin dashboard

**Migration 016, automatic and additive**: new tables for AI usage (`ai_calls`, `ai_prices`, `ai_caps`), two added columns (`users.deleted_at`, `campaign_quotas.ai_cost_cents`). Nothing is changed or deleted. Nothing for the administrator to do but deploy the archive.

In short:

- **Quick poll** [all]: "The bridge or the forest?": during a session, a player or the GM asks a question, everyone votes with one tap, and the table screen shows the result live (secret vote by default).
- **Invitation QR code** [GM]: "Show the QR code" under a freshly created invitation, full screen or on the table screen; the new player scans it, creates their account and their character.
- **Full printable sheet** [players, GM]: the whole character sheet on two or three A4 pages, on top of the one-page cheat sheet.
- **Character chronicle** [players, GM]: the timeline of your character's life (sessions, outings, levels, items, awards, achievements…), built automatically and enriched by hand; it joins the campaign book and the Pantheon.
- **AI usage** [all]: everyone sees their own usage, the GM sees their campaign's by member and by month, with a monthly cap in requests or estimated cost; a player's personal key never counts.
- **Your data** [all]: what the Grimoire keeps about you, who sees it, for how long, and **Delete my account** by yourself.
- **For the administrator**: a dashboard (active and dormant accounts, space used, each campaign's last session, 12-month trends), an editable AI price table, a cost cap per campaign, account deletion.
- **Claude connector** [all]: 4 more tools (59) for polls.

In detail:

- **Quick poll** (J8): "Poll" button in Session mode, on the "A session is under way" card and on the GM screen; 2 to 6 answers ("Yes / No" in one tap), 30 s, 1 min, 2 min or closed by hand; secret or open vote, changeable until the end; a banner reminds anyone who hasn't voted; one poll per session at a time; a closed poll stays in the session feed. A guest sees the poll without voting. On the table screen, never a name for a secret vote.
- **QR code** (A11): the QR code is only available right after the invitation is created (the server then keeps only its fingerprint); on the table screen, 15 minutes at most, removed as soon as the link is used, expires or is revoked. An invitation is for one person.
- **Full sheet** (J9): a fixed first page (identity, combat, skills, attacks, resources), then features and feats, spells, inventory, creatures, notes and, if ticked, the chronicle; feature texts shortened or in full, as you choose. The GM prints it when the player shares the whole sheet with them.
- **Chronicle** (J7): computed on each read from the sheet and what is published to the group (never a private note or a GM note); the player adds, edits and hides lines and writes a caption; readable according to the sheet's sharing. New "Chronicle" module the GM can turn off.
- **AI usage** (A9): each call records the member, the campaign, the model, the key that paid and the tokens (never the question or the answer), kept for 13 months; the cost is an **estimate** from a price table the administrator can correct. Past a cap, a clear refusal before any call (429).
- **Deleting your account** (A10): password, two-step verification if it is on, username typed again. Deleted: the account, its characters, its private notes and files, its devices, its access. Kept, signed "Former member": what it had shown to the group (entries, comments, rolls, votes). The only GM of an active campaign must first hand it over or archive it; the last administrator must first appoint another. Backups keep a copy until they rotate.
- **Fix**: during two-step sign-in, a code typed right after a rejected one is no longer erased (on a slow phone, clearing the rejected code could happen after the new one was typed).
- **For developers**: `shared/polls.js`, `shared/chronicle.js`, `shared/aicost.js`; polls are `poll` entries using the existing `votes` table; chronicle lines live in `sheet.chronicle` (engine action `chronicle`); a scenario that needs an AI key or email starts its own server (`test_compte_admin.py`, `test_courriels.py`).

## 2.7.0 (6 December 2026) — accounts and comfort: two-step verification, passkeys, optional email, message to everyone, faster loading, trial environment

**Migrations 014 and 015, automatic and additive**: new tables for two-step verification (`user_totp`, `user_backup_codes`, `user_passkeys`, `auth_policy`), for email and the message to everyone (`email_verifications`, `mail_prefs`, `announcements`), and two added columns (`users.email_verified_at`, `password_resets.via`). Nothing is changed or deleted. For the administrator: deploy the archive. Everything else is optional: `SMTP_URL` and `MAIL_FROM` in `deploy/.env` for email (without them, nothing changes); a DNS record `essai.<your domain>` for the trial environment.

In short:

- **Two-step verification** [all]: a six-digit code from an authenticator app when signing in, with 10 backup codes; optional for everyone, in Settings → Sign-in security. The Claude connector's sign-in page asks for it too.
- **Passkeys** [all]: sign in with your phone's fingerprint or face, without a password; a passkey counts as two-step verification.
- **Forgot your password?** [players, GM]: when the administrator has set up email, everyone can verify their address and then get a link to choose a new password themselves.
- **Optional email** [all]: a weekly summary on Monday morning, session and expedition reminders by email for anyone without notifications, invitations sent by email by the GM. Everyone chooses, and unsubscribes with one link.
- **Message to everyone** [GM, admin]: a short banner at the top of the app ("Downtime tonight at 11 pm"), posted by the administrator for the whole server or by the GM for their table, shown straight away; everyone can close it.
- **What's new for you** [all]: after an update, a window shows once what changes for your role (player, GM, administrator).
- **Faster loading on phones** [all]: rarely used screens (map, combat, editors, administration…) load the first time you open them; on slow 4G, the sign-in screen appears in 5.3 s instead of 8.2 s, with half as much code downloaded.
- **For the administrator**: require two-step verification for administrators and/or GMs, reset it for a member (logged), an "email" line in the health check and a test email, and the trial environment `node scripts/serveur.mjs essai <archive>`.

In detail:

- **Two-step verification and passkeys** (A4): turned on in two steps (password, then a QR code or the key as text, then a first code); a code that was already used is refused; backup codes are shown once, to copy or save, and can be regenerated. Several passkeys per account, named, removable; signing in with a passkey needs no username. Passkeys need an HTTPS address on a domain name (or `localhost`); elsewhere, the screen explains why. The requirement (off by default) takes an affected account to the setup screen after signing in; its Claude connector tokens are refused until it is done. The administrator resets a member's two-step verification (Settings → Administration → Two-step verification), with a log line and a notice to the member; as a fallback, `sudo /opt/grimoire/deploy/admin.sh 2fa-reset USERNAME` and `2fa-obligation`. Changing or resetting your password does not turn two-step verification off.
- **Email** (A6): built-in sender (STARTTLS or SMTPS, certificate checked), a sending queue that never makes the app wait, two retries. Address verified by a link valid for 48 hours (current password asked again), never shown to other members. Forgot your password: the same answer whether the account exists or not, a limited number of requests, a link valid for 60 minutes, then two-step verification if it is on. The weekly summary respects what each person may read and the modules that are turned off; nothing for an archived campaign.
- **Message to everyone and what's new** (A7): one message per scope (server or campaign), 280 characters at most, ending within 30 days at the latest; it comes back for anyone who closed it if it changes. What's new comes from these release notes: a bullet can carry a role tag, `- **Title** [players, GM]: …`, or sit under `### For the GM`, `### For players`, `### For the administrator`; without a tag, it goes to everyone. Help → What's new keeps the full notes, with what concerns you first.
- **Loading** (T2): the client is split by screen (26 screens on demand), served precompressed (Brotli, gzip), and fingerprinted chunks are kept for a year by the browser. Offline, a screen opened once before still opens; otherwise a clear message offers to try again. Opening the map for the first time on slow 4G takes about 3 s, then it comes from the cache.
- **Trial environment** (A5): `node scripts/serveur.mjs essai <archive>` runs the new version next to the real Grimoire, on a copy of the data taken from a backup, at `essai.<your domain>` (or through an SSH tunnel on port 3100, in particular to try 2.7 itself); `--etat`, `--effacer`, `--dry-run`. Nothing leaves a trial (push, Slack, email, reminders, alerts, the server's Anthropic key), a banner says so on every screen, and the real Grimoire is never touched.
- **For developers**: `server/lib/totp.js`, `webauthn.js` (CBOR, COSE, WebAuthn checks without a library), `shared/qr.js` (home-made QR code); `server/lib/smtp.js`, `services/mail.js`; `server/lib/essai.js` (`sortieCoupee(ctx, kind)` for any new outgoing channel); a view loads on demand by declaring `export const lazy` (index generated by `scripts/paquets.mjs`).

## 2.6.0 (6 December 2026) — several GMs, several campaigns: self-service GMs, quotas, archive and hand over, optional modules, GM of an outing

**Migration 013, automatic and additive**: three new columns on campaigns (`archived_at`, `archived_by`, `created_by`) and four new tables (`campaign_creators`, `campaign_quotas`, `ai_usage`, `export_consents`), created at startup. Nothing is changed or deleted; a campaign with no new settings sees no change. For the administrator: deploy the archive; one optional setting, `MAX_CAMPAIGN_IMPORT_MB` (2048 by default), caps the size of a campaign imported from another Grimoire.

In short:

- **Self-service GMs**: the administrator lets an account create its own campaigns, with a number of active campaigns and quotas (file storage, AI requests on the shared key); the GM sees the gauges in Settings → Campaign.
- **Campaign life cycle**: archive (read-only for everyone, no notifications or reminders) and unarchive, clone as a template (settings, homebrew, GM tools, wiki skeleton; nothing private and nothing from play), hand over to another member.
- **Export and import a campaign**: a `.tar.gz` archive (data and files); a member's private data leaves only with their consent; the administrator of another Grimoire imports it, with a preview and people matched to accounts.
- **Modules chosen by the GM**: expeditions, fairness, availability, region map, downtime, loot, tithe, merchant, registers, achievements, book, quotes, rumors, Claude and Slack can each be turned off (presets “Classic campaign”, “West Marches”, “Everything”); the server refuses a module that is off, and its data stays and comes back when it is turned on again. Campaign wording can be changed (guild, tithe, expeditions, name of the space), in French and English.
- **Several GMs per campaign**: prep notes "Only me" or "Every GM"; a GM assigned to each outing, or a player made guest GM for one outing (they see nothing else of the campaign beyond what a player sees); the outing's GM space, the outing's session, a written handover for the other GMs.

In detail:

- **Self-service GMs and quotas** (A13): Settings → Administration → **Self-service GMs**; "Create my campaign" appears on the campaigns screen for an account with the right. File storage is checked on upload (413 `quota_storage`, with figures in the message); an AI request counts only against the campaign's or the server's key, never a player's, and is given back if the call fails (429 `quota_ai`). Every administrator action goes to the admin log.
- **Archive, clone, hand over** (A8): an archived campaign shows a banner and refuses all writes (API and connector, 403 `campaign_archived`) except each person's preferences and leaving; its table screens stay readable. Hand over: the former GM stays GM or becomes a player, and the new one gets "You now run…". A clone gets new identifiers and a copy of the files it cites.
- **Export and import** (A8): password asked again on export; Settings → Privacy: everyone gives or withdraws consent for their private data. Import by the administrator: uploaded in 4 MB chunks (nothing to change in Caddy), preview, each person matched to an existing account or to a new account with no usable password (send them a reset link). Allow about three times the archive's size of free disk space during the import.
- **Modules** (A14): Settings → **Modules** (GM). A module that is off leaves the navigation, menus, dashboard, tutorial and GM screen for everyone; its address says the module is turned off in this campaign (with **Turn “…” back on** for the GM); the server refuses it everywhere (403 `module_off`, with the module's name), the Claude connector included; its notifications and reminders go quiet. Tithe off: no new tithe on loot. Turning expeditions off also ends guest GMs and the outings' GM space.
- **Several GMs** (M13): on an expedition, an **Outing GM** line and **I'll run it**; a guest GM has a period (start and end, 90 days at most) and their rights end with it, when the outing is cancelled, or when the assignment is removed. They read the expedition and its "GM" notes, write their own outing notes, approve, close and reopen their outing, start its session; XP stays with the campaign's GM. An outing's reminders go to its GM rather than to every GM. **My outings** filter in expeditions and on the GM screen.
- **For developers**: `shared/campagnes.js`, `shared/modules.js`, `shared/gmteam.js` (shared logic); `settings.modules = { off: [...] }` and `settings.vocab` validated by `checkSettings`; "GM of expedition X" actor (`actor.expGm`, recomputed on each request, `isGm` stays false); an expedition's `data.gm` and `data.handover` are never written by the common routes.

## 2.5.0 (6 December 2026) — dungeons and the board: character creatures, dungeon rooms, SRD traps, vision and light

**No migration**: everything fits in the existing character sheets and map data. Nothing for the administrator to do but deploy the archive.

In short:

- **Character creatures**: familiars, steeds, Wild Shape forms and animated undead get their own sheet (HP, conditions, stat block from the rules version), attacks you can roll from the sheet and My turn, their own turn in combat as the player's allies, and a token on the board.
- **Dungeon rooms**: each room of a map carries its name, read-aloud text, GM description, encounter and treasure; **Reveal** clears the room and, if you like, shows it on the table screen with its text in large type; **Start the encounter** places the tokens in the room, and can be undone.
- **SRD traps**: the 8 traps of SRD 5.2.1 (11 on the 2014 rules) ready to place, with their level tier and detection and disarm DCs; GM homebrew traps; searching, disarming and triggering go through roll requests and area damage.
- **Vision and light on the board**: walls and doors that block sight, torches and lanterns tied to the passing of time, darkvision, daylight following the in-game hour; players and the table screen only see what the party sees, and the fog can lift as tokens move.
- **Claude connector**: 4 more tools (55): a character's creatures, traps, placing a trap, a room's sheet; `get_map` "as the players" takes vision into account.

In detail:

- **Character creatures** (J3): **Creatures** section of the sheet, with guided adding by kind following the rules text: familiar (a CR 0 beast), steed (AC and HP by level, flying from level 4), Wild Shape (number of forms, maximum CR and flying by Druid level; a form outside the rules is flagged, not refused), undead (skeleton or zombie, number by slot level), or any creature of the campaign's reference. The stat block is always read again by the server from the campaign's reference, according to what the GM shows players. HP, conditions and attacks (attack roll and damage with the app's dice, critical hits included); in Wild Shape, the beast's card appears and its AC shows in the header. In combat, **Bring in** adds the creature as an ally controlled by its player (the steed takes its rider's initiative); its HP stay those of the sheet, even when the GM deals damage or an area. The GM can act on a player's creatures, and on nothing else of the sheet. Other players see a summary, following the sheet's sharing.
- **Dungeon rooms** (M6): in **View** mode, the GM's **Rooms and traps** card; a room keeps its sheet when moved, when the map is converted to hexes or regenerated at the same size. The read-aloud text sent to the table screen is a copy made when sent; the room's frame only appears there once it is revealed. Starting an encounter uses the same logic as the Claude connector.
- **Traps** (M8): the tier follows the party's average level (or is chosen); a hidden token goes on the board. **Ask** opens a prefilled roll request (Perception, Investigation, tools) and the trap's log records the answers; **Trigger** opens the area damage sheet in combat or, out of combat, rolls the damage on the server and asks the characters for a saving throw (each player applies their own damage: the GM touches no sheet). Change: the board's **Show hidden tokens** no longer reveals traps; a trap is shown on its own from its sheet.
- **Vision and light** (M9): the board's **Vision** panel (GM): on/off, ambient light (bright, dim, dark, or following the in-game hour), fog lifting as tokens move, a "what the players see" preview. Lights placed on a cell or carried by a token (torch, lantern, candle, light spells, magical darkness…), tied to a tracker of the passing of time: the torch goes out on the board when its time is up. Darkvision read from the sheet or stat block, adjustable per token; doors opened or closed cell by cell. Computed on the server, on squares and hexes alike (under 25 ms on a 200 × 200 map). Limits: no blindsight or truesight, no cone-shaped light.
- **Browser tests**: `python3 test/e2e/run.py --real --jobs` spreads the suite over several browsers in parallel.
- **For developers**: `shared/creatures.js`, `shared/rooms.js`, `shared/traps.js`, `shared/vision.js` (logic shared by client and server); `map.data.dungeon` and `map.data.board.vision` follow the board's rule (never written by the map's `PATCH` nor served with it); homebrew traps are `trap` entries (visible to the GM only), written only through `/traps`.

## 2.4.0 (6 December 2026) — the expedition loop: giving, clocks, downtime, preparations, living region map

**Migration 012, automatic and additive**: one new table for gifts between characters (`gifts`), created at startup. Nothing is changed or deleted. Nothing to do for the administrator but deploy the archive.

In short:

- **Give to…**: an item from your bag or some money goes to another player's character, who accepts or declines; a sum can repay a debt.
- **Clocks and scheduled events**: 4, 6 or 8-segment clocks, private or shown to the table, and events dated in game time that alert the GM when time reaches them.
- **Downtime between outings**: craft, learn a tool or a language, work, gather rumours, go shopping; the GM approves (adjusting as needed) and everything lands on the sheet.
- **Prepare the expedition**: on a confirmed expedition, the party's shared list (what the group needs, who brings what, what is missing, and what the party lacks according to the sheets); the day-before reminder says what is still missing.
- **Living region map**: each expedition traces its route cell by cell, discovered cells clear for everyone, a step computes travel time, makes game time pass and offers an encounter roll based on the terrain; each cell keeps its danger, its events, its markers and the expeditions that passed by.

In detail:

- **Give to…** (J4): "Give to…" on an item in the bag or its sheet, "Give money" in the purse, "Repay" on a debt. The item or sum leaves the giver's sheet at once; the other player gets a banner and a notification, accepts (the item arrives in their bag with its declared effects) or declines (it comes back). "Give back" undoes an accepted gift. Only the two players involved see the gift.
- **Clocks and events** (M7): **Clocks** tab in the GM tools; a shown clock appears on everyone's home screen and in Game night mode. A scheduled event is a reminder in game time (day and hour): when the GM makes time pass up to it, they get a notification; moving time back puts it on hold again.
- **Downtime** (J1): **Marches → Downtime**; days, raw materials and tools follow the campaign's rules version (2024 rules: crafting, potion of healing, spell scrolls; 2014 rules: downtime activities), with values the GM can adjust (**Downtime rules**). Crafting and training projects advance in steps. On approval: money, item, proficiency, purchases from a merchant, rumours written by the GM, and a "Downtime" line in the sheet's history.
- **Prepare the expedition** (J2): **Preparations** on a confirmed expedition's card, with the number of things missing; **I'm bringing…** is prefilled from your bag (a promise, nothing leaves the sheet); the organiser and the GM set the planned length and the needs (**Edit the list**). The day-before reminder (push and bell) adds "Still missing: …".
- **Living region map** (M5): on an outdoor map, **Region** panel in **View** mode: **Start here** linked to an expedition, **Move towards** the neighbouring cells (direction, terrain, travel time, danger), pace, undo, end of route, past routes. A cell's time: cell size ÷ the pace's speed (SRD travel rules), × 2 in forest, hills, swamp or water, × 3 in mountains, × 1 on a road. Encounter roll made by the server (d20, threshold by danger), which opens the random draw set to the terrain. Danger set by the GM or by distance from the starting point; events noted on cells (secret if needed). Players see the route, the party, dangers and events on revealed cells, never the GM's rolls; the expedition's card shows its journey.

## 2.3.0 (6 December 2026) — game night: roll requests, full monster combat, area damage, table safety

**Migrations 010 and 011, automatic and additive**: four new tables for roll requests (`roll_requests`, `roll_answers`) and safety tools (`safety_limits`, `safety_voters`, `safety_feedback`), created at startup. Nothing is changed or deleted. Nothing to do for the administrator but deploy the archive.

In short:

- **Ask for a roll**: the GM asks characters for a skill check, a saving throw or an ability check (DC shown or hidden, Advantage, secret); each player answers in one tap, with the app's dice or their own, and the server computes the roll from the sheet.
- **Full monster combat**: legendary actions and resistances, Recharge, uses per day, Concentration and lair tracked under each creature's line, from its stat block.
- **Area damage in one go**: one damage roll, each creature's saving throw, half on a success, resistances and immunities, and a roll request for the characters caught in it.
- **Table safety**: private lines and veils (the table only reads an anonymous summary), an anonymous X-card during game night, an anonymous end-of-session check-in.
- **Ready for tonight?**: before a session, the home screen lists what is left to sort out on your character (level up, spells, rest, effects, load, GM answers).
- **Saved rolls**: your own formulas ("Sneak Attack", "Wild Magic table"), with sheet references worked out when you roll, in Dice and in My turn.
- **Claude connector**: 12 more tools (51): buy from a shop, roll on a table, create a homebrew monster from a plain description, prepare and start an encounter, place pieces on a map, ask for and answer a roll, roll a saved roll.

In detail:

- **Ask for a roll**: common rolls in one tap, tonight's party ticked by default, an optional note. Each player asked gets an urgent banner (live and push notification). The server recomputes the roll from the sheet (bonus, exhaustion, conditions, Halfling Luck, automatic failure), sets who sees it (secret: the GM only) and records success when the DC is known. The GM follows the answers live (GM screen, game night mode), rolls for an absent player, closes the request. **Who notices?** compares tonight's party's Passive Perception to a DC.
- **Monster combat**: the GM (or whoever added the creature) sees under its line what its stat block says, from the rules version or homebrew content: legendary actions and their cost (reset at the start of its turn), legendary resistances, Recharge rolled by the server at the start of its turn, "N/Day" uses, 2014 spell slots, Concentration with the Constitution save rolled on damage, lair and a reminder of lair actions on initiative 20, new day. Players see none of it.
- **Area damage**: targets from the combat, from a template on the board or from a creature's breath; save, DC, dice (or your real dice's total) and damage type. Before **Apply**, the GM corrects a save, uses a legendary resistance or removes a target. Characters get their save as a roll request, then **Take N damage**, worked out by the server and applied once with the sheet's resistances.
- **Table safety**: **Settings → Table safety**: lines (never in play) and veils (off screen) from 18 suggestions or in your own words; nobody sees them, the table (GM included) reads an anonymous summary. **X-card** in game night mode: the GM is told without knowing who, with an optional pause; nothing is kept. **End-of-session check-in** on the home screen of those present (good, mixed, uneasy, a word): answers and voters in two unlinked tables, and the GM only sees results from two answers.
- **Ready for tonight?**: within 7 days of a dated session where you are expected, or an approved expedition you signed up for; each line takes you to the screen that sorts it out; "All set" when nothing is missing.
- **Saved rolls**: **Dice → Saved rolls** (30 per character); references `@dex`, `@str`… (modifier), `@pb`, `@level`, `@spell` and `@rogue`, `@fighter`… (class level), worked out at each roll; a calculation in parentheses before "d" gives the number of dice (`((@rogue+1)/2)d6`); suggestions from the class; a "Right now" preview; a check or an attack counts conditions, Advantage and Luck like the sheet's rolls.
- **Claude connector**: `list_shops` and `buy_from_shop`, `list_tables` and `roll_table`, `create_monster` (GM, not published by default), `list_encounters`, `prepare_encounter` and `start_encounter` (GM; never merged into a running combat without agreement), `place_on_board` (pieces by cell; `get_map` lists the visible pieces), `request_roll`, `list_roll_requests` and `close_roll_request`; `roll_dice` rolls a saved roll (`saved`) and answers a roll request (`request_id`). The connector's instructions now speak of groups and GMs in general, not only West Marches.

## 2.2.1 (6 December 2026) — a calmer server: alerts, error log, daily backup copy to your computer

**Migration 009, automatic and additive**: two new tables (`alert_state`, which alerts were sent; `error_log`, the error log), created at startup. Nothing is changed or deleted. For the administrator, once: install the daily backup copy on your computer (below).

In short:

- **Automatic alerts for administrators**: a missed backup, a nearly full disk, a database problem, repeated errors, an overdue off-server copy… reach the bell (in every campaign) and push notifications, once, then one reminder a day until it is fixed, and a note when it is.
- **Error log** in the administration settings: server, Claude connector and browser errors, grouped, without any game data.
- **Daily copy of the backups to your computer**, free, with an automatic **restore test** every 30 days.
- **2.2 acceptance pass**: tonight's quote next to the map on the table screen, Customize buttons readable in every theme, view import checked, and a security fix.

In detail:

- **Alerts** (administrators): every hour (`ALERTS_EVERY_MIN`, 5 to 1440; `ALERTS=0` turns them off) the server runs its health check again. A point that turns into a warning or an error notifies each active administrator: bell, toast (not in the middle of a game, except the test), push notification opening **Settings → Administration**. Watched: session secret, database and WAL, migrations, built client, SRD data, administrator account, disk, backups (present and recent), recent errors, off-server copy and restore test. The state is kept in the database: a restart does not resend the same alerts. **Alerts** panel: each point's state, **Check now**, **Send a test alert**.
- **Error log** (administrators): each unexpected error of the server (route, connector tool, OAuth exchange) and of members' browsers (at most 10 per page, never network or input errors) is recorded once, then counted: message, place (address without identifiers), version, count, first and last time. **Mark as seen**; the health check reports unseen errors from the last 24 hours. Old entries are pruned automatically.
- **Daily copy to your computer**: `node scripts/serveur.mjs copie --installer` (once, in the repository folder, after setting `"sauvegardes"` in `~/.grimoire-deploy.json`: the folder on your computer where copies land). On Windows, a scheduled task copies last night's backup every day (checksum verified), keeps the last 14 and one per month for 12 months, and **tests the restore** on the first run and then every 30 days: the archive is opened, the database checked, then the Grimoire started on that data, locally, sending nothing. The server records the copy: health check and alerts if it stops arriving for 3 days or if the test fails. Caught up as soon as the computer is on. Deployment guide § 9.2.
- **Table screen**: with a board map shown outside combat, tonight's quote stays visible next to the map.
- **Session recap**: removing a quote recounts the "Voice of the Night" distinction.
- **Views**: "Default" is the original layout, the **starting view** the one that opens when you arrive (clearer labels and guides).
- **Themes**: in The GM’s lair, Lefty’s workshop, The Mimic and John, the Customize buttons were nearly invisible; fixed. The rail's "Pinned" title is readable and the open pinned screen is marked.
- **Help → What's new**: only top-level points are picked for the summary.
- **Security**: a player could create a "session" pointing to a fake recap, shown on the table screen and read as published by others, or put their own map on it (a GM-only choice) by changing a note's type. Fixed: on creation and on a type change, this data is now written by the GM only.
- **For developers**: each browser scenario file starts from fresh demo data (`--shared` for the old mode); contrast measured on screen in all 20 themes; LF line endings enforced (`.gitattributes`); generic presentation (several GMs, several campaigns); old workspace paths removed.

## 2.2.0 (6 December 2026) — battle maps, built-in help, dice on the table screen and a customizable interface

**No migration**: boards are stored with each map, dice appearance and views in each member's preferences, the recap in the session's data. Nothing to do for the administrator but deploy the archive.

In short:

- **Map editor without "start over"**: select, move or delete a single element, erasers, undo and redo, generate again while keeping your additions.
- **Every map in squares or hexagons**: dungeon, cave and region in either shape, and conversion of an existing map.
- **Game board**: the GM places characters, monsters, NPCs, treasure and traps (hidden from players until revealed), measuring ruler, area templates, link with combat and map on the table screen.
- **Animated dice on the table screen**: every public roll at the table, several players at once, each recognisable by the colour and material of their dice.
- **Hover previews**: items, spells, conditions, monsters and loot without a trip to the compendium (long press on a phone).
- **Built-in help**: a help centre made from the guides, step-by-step tutorials for the GM and the players, first steps, "?" on every screen, what's new after an update.
- **Customizable interface**: named views for each player and the GM (panels, order, size, folding), rearranged sheet, pinned screens, views suggested by the GM.
- **Session recap and party statistics**: the session's numbers, distinctions for each character, table screen, journal, charts across the whole campaign.

In detail:

- **Map editor, no more "start over"**: **Select** is the starting tool (V key): tap a label, a symbol, a room or a painted area to move it, change it or **delete just that one** (Del key) while the rest of the map stays put. Two erasers (**Elements** or **Cells**), **Undo / Redo** always at hand (Ctrl+Z, Ctrl+Y), and **Generate again while keeping your additions** (your labels, symbols, notes and repainted cells).
- **Every map type in square cells or hexagons**: dungeons, caves and regions are generated in either shape, and an existing map can be converted from one to the other.
- **Game board on maps** (GM, players, table screen): the GM places **tokens** on any gridded map: player characters in one tap (in their player's colour), monsters, NPCs, treasure, traps, doors and markers. Tokens are **hidden from players** by default (except characters) and are never sent to them before the GM reveals them. Dragging is live for the whole table; the GM can let players move their own character. A **measuring ruler** (cells, metres, feet; 2024 diagonals; hexes) and **area templates** (cone, sphere, line, cube).
- **Board and combat together**: **Start combat** from the tokens (initiative rolled for SRD monsters, tokens linked), or place the fighters of the current combat on the map; the turn in progress is circled in gold, and **Battle map** in the Combat screen brings you back to the map.
- **Map on the table screen**: the GM puts a map **On the table screen**; the TV shows it large, framed on the visible tokens (never the hidden ones), with the names of the characters and the creature whose turn it is. The PNG export keeps the tokens and templates (the GM's export marks hidden tokens; **PNG for players** and players' exports never include them).
- **Animated dice on the table screen**: every **public** roll (Group chip, initiative included) appears on the TV as an animated card everyone can read from across the room: who rolled, the dice, the total, natural 20s and 1s, "Critical!" only for attacks. Several players can roll at once; each one's dice are recognisable by their own colour and material. The GM chooses whether rolls are shown, only during combat or not, how long a card stays and how big the cards are (GM screen → Table screen → **Dice on the table screen**).
- **Dice appearance** (Settings → Dice appearance, or the button on the Dice screen): colour (your profile colour by default, otherwise one nobody else in the campaign has), six original materials (plain, marble, pearl, metal, glass, starry sky), number colour, preview and **Roll to see**. When you roll, a small animated card shows your dice then the total without blocking anything; optional dice sound.
- **Hover previews everywhere**: no more trips to the compendium to know what an item, a spell, a condition or a monster is. On a computer, hover or focus a name (Esc closes; the preview can be **pinned**); on a phone, a **long press** opens it without triggering the button. Always in the campaign's rules version and homebrew content; a page hidden by the GM has no preview for players.

- **Built-in help**: a help centre (**More → Help**) made from the guides themselves (player, GM, Claude connector, and deployment for the administrator), in English or French according to the account, with a table of contents, full-text search, links to a section and **Open the screen** buttons; a player who is not an administrator does not see the deployment guide (checked by the server).
- **Step-by-step tutorials** for the GM (create the campaign and invite, choose the rules version, create homebrew content, prepare an encounter, the table screen with the map, combat and information, game night, loot and XP) and for players (create a character, game night and "My turn", rolling dice, bag and spells, notebook and wiki): a bubble follows you from screen to screen and circles what to tap.
- **First steps**: a checklist that ticks itself when each task is done (campaign created, players invited, first character, first dice roll…), on the Tonight home screen for players and on the GM screen for the GM, which can be put away.
- **Help for each screen**: the "?" next to the screen name in the header, or the **?** key, opens the help for the screen you are on and its tutorial.
- **What's new**: after an update, the new version's highlights are offered once; they stay under **Help → What's new**.

- **Customizable interface**: everyone arranges their screens their own way. The **Default** view is today's interface, unchanged until you touch it; add your own **named views** to Home (New view, Duplicate, Rename, Delete, tabs to switch in one tap, a starting view), and in **Customize** mode drag modules by their handle or move them with ↑ / ↓ and the arrow keys, pick their size, fold or hide them, in a grid or in columns. Every change applies at once and can be undone.
- **The GM screen, your way**: the same tools for the GM screen panels, with several views (combat, prep…). The GM can **suggest views to the players**, who copy them if they want; nothing is forced on anyone, and the GM never sees the players' views.
- **Export and import a view** (a `.json` file), **Restore default** in one gesture, **Rearrange the sheet** (section order, folded or hidden sections) and **pinned screens** in the ☰ menu and the computer rail.
- **Session recap** (GM: **Session recap** on the Session screen, or Party → **Session recaps**): from what the table saw, the Grimoire works out play time (pauses removed) and time spent in the world, public rolls (natural 20s and 1s, d20 average, highest total, damage dealt), fights (rounds, creatures defeated), the party (damage taken, hit points healed, drops to 0 HP), loot and XP, quests and quotes, with original, never mocking **distinctions** for each character. The GM hides any line, shows the recap **on the table screen** (readable from 3 m) and **publishes it to the journal**; players are notified and reread it from Session → **Previously…**.
- **Party statistics** (**Statistics** tab): every session of the campaign in tiles and hand-made charts (public rolls, d20 average against the expected 10.5, damage dealt, creatures defeated, gold earned, play time), each with **See the numbers**, and a card per player. Privacy first: private or GM-only rolls, hidden creatures and private notes never count; a player's dice details only appear if they choose to share their dice statistics.
- For the administrator: nothing to do, **no migration**. Maps keep working as they are (the board is stored with each map), dice appearance and views live in each member's preferences, the recap in the session's data.

## 2.1.0 (5 December 2026) — rules versions, homebrew content and table tools

**One migration, additive only** (`008_homebrew.sql`: a new `homebrew` table, applied automatically at start-up; no existing data is changed). The rules version is a campaign setting; every existing campaign stays on the 2024 rules (SRD 5.2.1). Nothing to do for the administrator apart from running the update (from your computer: `node scripts/serveur.mjs deployer ..\versions\grimoire-v2.1.0.tar.gz`, or on the server: `sudo /opt/grimoire/deploy/update.sh --archive grimoire-v2.1.0.tar.gz`).

- **Rules version per campaign**: when a campaign is created (Settings → Administration), a choice between **2024 rules (SRD 5.2.1)**, **2014 rules (SRD 5.1)**, **Level Up A5E** and **Black Flag BFRD 0.2**; the GM can change it later in Settings → Campaign → Game settings (with a confirmation).
- **Complete SRD 5.1** (CC-BY-4.0, official attribution shown): 319 spells, 325 monsters, 308 magic items, 222 pieces of equipment, 12 classes and their subclasses (with the class table columns), 13 species and subspecies, the SRD 5.1 background and feat, conditions, glossary and 282 rules pages.
- **What follows the version**: the Rules compendium (version badge, attribution), monsters in encounters, combat, the bestiary and the GM screen, campaign search, the Claude connector (`srd_lookup`, `srd_get`, `search`: results with the version and its attribution) and the AI. The character sheet, guided creation and levelling up stay on the 2024 rules engine.
- **For developers**: the `shared/rulesets.js` registry, data per version in `web/data/rulesets/<id>/` (same format as SRD 5.2.1, plus the `historique` kind), the `scripts/rulesets/open5e.mjs` converter from the open Open5e database (it refuses any document without an open licence), `GET /api/srd/*?ruleset=`.
- **Compatible open games**: **Level Up A5E** (CC-BY-4.0: 371 spells, 546 magic items, 59 feats, 27 backgrounds, 20 conditions, the Marshal class and its 3 archetypes) and **Black Flag BFRD 0.2** (ORC: 16 classes and 17 subclasses, including Mechanist, Witch, Vanguard and Theurge, 360 creatures), completed with SRD 5.1 for the kinds these documents do not have; licence notices for each source are shown.
- **Treasure by CR** (GM Generators): individual treasure or a hoard for four CR bands, with coins, gems, art objects (original tables) and magic items drawn from the campaign's rules version and homebrew content; **Add to loot** creates a private loot entry that the GM shares when the group finds it.
- **Random encounters** (GM Encounters): environment (14 to choose from) and difficulty, drawn within the group's XP budget as a single creature, a group, or a leader with followers, from the campaign's monsters and homebrew content; **Prepare this encounter** opens the pre-filled builder. Environments are worked out by the Grimoire (name, type, movement).
- **Adapt a monster to another CR** (GM, a monster's page in Rules): AC, hit points and Hit Dice, attack, DC, damage, proficiency bonus, saving throws and skills recalculated for the target CR, with a before/after view; the result is a draft homebrew monster. **Estimated CR** shown on a homebrew monster's page. The Grimoire's own method: benchmarks taken from the monsters of the campaign's rules version (no book tables).
- **Rules tooltips**: `[[Fireball]]`, `[[Prone]]`, `[[Bag of Holding]]`… written in a page, a note or the feed become links to the rule (the campaign's rules version and homebrew content, English or French name); on a computer, a preview on hover or from the keyboard (kind, statistics, start of the text; Esc closes it), on a phone, the full page in a sheet. Magic items from treasure and loot and monsters in encounters have the preview too; monster statistics follow the GM's setting.
- **Compendium filters** (Rules): with the Spells, Monsters or Magic items filter, criteria are added to the search: level, school, class, concentration and rituals; CR from… to…, type and size; rarity, category and attunement. Values come from the campaign's rules version and homebrew content; without a search, the list is sorted by level, CR or rarity.
- **Rules lists** (Rules → Lists): "Add to a list" on every page (prepared spells, planned purchases, tonight's monsters…), a note per page, sharing with the GM or the table through the visibility chip, editing opened to the table if the author chooses, Markdown or CSV export and copy.
- **Merchant** (GM Generators): a shop drawn according to the size of the place (hamlet to metropolis), its kind (general store, smithy, alchemist, arcanist) and its prices, with the equipment, magic items and spell scrolls of the campaign's rules version and homebrew content. The GM saves it (private), opens it to the table, corrects a price or a stock level and sees what was sold (Loot → Merchants). Players buy for their character: shop price, change given, item in the bag, stock going down for everyone; "Undo" returns the item and the money.
- **GM screen tools** (the **Tools** panel): a timer (quick or typed durations, pause, one more minute, reason; it keeps running on other screens and after a reload, and rings at the end even with sounds off), coins (total of a pile of coins, fewest coins, value in a single coin, split between tonight's characters with the remainder, weight) and the GM's private counters (− / +, reset to the starting value, deletion that can be undone).
- **Time and weather** (Tonight → Travel, the GM screen, the Calendar widget): the campaign clock (+10 min, +1 h, short and long rests, settable time), light outside according to the hour, the day's weather according to the climate (six to choose from) and the season, drawn each new day with continuity from one day to the next and links to the relevant rules (original tables); tracked durations (torch, candle, lamp, lantern, spells of the rules version with their duration and concentration, other) announced and removed when they end; open flames flagged in heavy rain or strong wind. A player sees everything and can eat a ration.
- **Character backstory** (guided creation, last step, optional): "Roll everything" or one die per line for birth, family, siblings, a childhood memory, calling, one to four life events, a bond and the reason to go adventuring (the Grimoire's own tables, written in English and French; some ideas follow the chosen species, class and background). Each line can be rewritten, "Undo the roll" brings back the previous backstory, an "Other notes" area is added; everything goes into the sheet's notes, editable later.
- **Paste a block of text** (homebrew content): **Paste a block** in Settings → Campaign → Homebrew content, or the "Paste a block of text" area at the top of a monster or spell form. The GM pastes a stat block or a spell copied from a PDF, a web page or typed in, in English or French, in the 2024 or 2014 format; the Grimoire recognises the kind, fills in the form, marks the fields it filled and those to check, and saves nothing until the GM saves.
- **Printable sheets** (the browser's printing, A4, readable in black and white, in English or French): **spell cards** 63 × 88 mm, nine per page with cut marks (My spells: prepared or all; a rules list; a spell in Rules), a long text continuing on a "(continued)" card or cut with a reference, as you choose; **stat blocks** of a monster in Rules or of the creatures of a GM encounter, on one or two columns; a one-page **player cheat sheet** from the sheet's ⋯ menu. You only print what you are allowed to see (statistics hidden by the GM included).
- **Rolled ability scores** (guided creation, "Roll" method): after the six 4d6 rolls (highest three dice kept, details shown), the results are **assigned** like the standard array (picking a value swaps it with the one that had it) or in one tap **by class** (the highest roll goes to the main ability); **Reroll the dice**; before rolling, you can still type your own dice.
- **GM random tables** (Generators → My tables): the GM writes their own tables (ranges "1-3 | …", dice in the text, a "[[Other table]]" reference to another of their tables), rolls them, announces the result in the game night feed or keeps it as a private note, and exports or imports them as JSON.
- **Homebrew content (custom version)**: in Settings → Campaign, the GM creates their own spells, monsters, magic items, equipment, classes, subclasses, species, backgrounds, feats and rules (a form per kind, draft or published), exports and imports them as a JSON file, and can reserve a kind for homebrew content only. The table finds them in the compendium ("Homebrew" badge), encounters, combat, search and the Claude connector; a homebrew monster's statistics follow the monster visibility rule.
- **Hide a specific entry** (GM, a rule's page in Rules): **Hide for the campaign** removes a spell, a monster, an item, a species… of the rules version for the players (compendium, search, tooltips, character creation and spells to add, Claude connector) and from random draws (encounters, treasure, merchant); the GM sees it marked **Hidden** and **shows** it again in one tap, or from the list of hidden entries (Settings → Campaign → Homebrew content). Characters' sheets do not change.
- **For the administrator**: **deploying from your computer** (`scripts/serveur.mjs`: `etat`, `deployer <archive>` with an OVH snapshot, verified upload, detached update followed live, health check and a local copy of the backup, `sauvegarde`, `suivre`; deployment guide § 10.6) and **Windows compatibility** (server, `npm run start:demo`, tests and browser scenarios).

## 2.0.1 (4 December 2026) — a smooth update

A corrective release, with no change to data or rules: nothing for the GM or the players to do, no migration.

- **No more raw labels after an update.** Right after moving to 2.0.0, the app could show raw keys such as `fd.tab.dashboard`: the offline copy of the old version (1.3.3) served the old dictionary to the new program. Interface texts now go through an address specific to each version (`/lang/fr.json`, `/lang/en.json`), which the offline copies of earlier versions do not touch.
- **The "A new version of the Grimoire is ready" message comes back** every time the app is opened while the new version is waiting (before, it only showed once, when the download finished, and the old version stayed in charge until every tab was closed). "Reload" switches to it.
- **Fallback automatic reload**: if the app still receives the texts of another version, it reloads itself at start-up, once per version and per tab (nothing has been typed yet at that point).
- Tests: the `/lang` route (server), dictionary loading (client), three end-to-end scenarios (dictionary address, a single reload on a mismatched dictionary, a waiting version offered at start-up then switched to by "Reload"); 271 server tests, 290 rules tests, 162 interface tests and 141 browser scenarios pass. Simulated upgrades 1.3.3 → 2.0.1 and 2.0.0 → 2.0.1 with the old offline copy in place: the texts are always those of the program, and the message is offered until "Reload". Deployment guide: what players see after an update (§ 10.2).

## 2.0.0 (4 December 2026) — the big overhaul

A major release for the table: a new look, game night rethought for the phone, guided character creation and levelling up, homebrew items, GM maps, account management in the app and a much richer Claude connector. **All 1.3 data is kept**: the update is automatic and additive only (see "Data" below). Guides: [player](PLAYER_GUIDE.en.md), [GM](GM_GUIDE.en.md), [deployment](DEPLOYMENT_GUIDE.en.md) (with the step-by-step "Updating from 1.3.x to 2.0"), [Claude connector](CONNECTOR_CLAUDE.en.md).

### For players
- **New look**: five spaces at the bottom of the screen (on the left on a computer): **Tonight**, **Character**, **Company**, **Marches** and **More** (the GM also has **GM**). Each space lays out its screens as tabs. Old links and bookmarks still work. A three-screen tour presents what is new on first launch (it can be replayed from Help).
- **Character banner** at the top of Tonight and Character: HP (one tap to record damage or healing), AC, conditions, Concentration, spell slots left, Heroic Inspiration. The sheet starts with the essentials; photo, history and settings move to the "⋯" menu.
- **Ledger and Night Ledger themes** (the "Automatic" theme picks one or the other; a theme you chose is kept), **Night mode** in one gesture for a dark room, a very legible font (Atkinson Hyperlegible Next), an animation setting.
- **Game night mode**: when you are present at a session in progress ("I'm here"), Tonight brings together the combat, **My turn**, the effects in progress and the shared feed; the screen stays on; non-urgent notifications wait for the break.
- **My turn**, without AI: Movement, Action (the 12 SRD actions), Bonus Action and Reaction taken from your sheet, with the line to say and reminders (Bonus Action still free, Reaction ready, low HP…). "End my turn" passes it on.
- **Physical dice everywhere**: Dice → **My dice: My real dice**; every roll then asks "I rolled…" and the app adds the bonuses from your sheet. For a halfling, a 1 entered on the d20 brings up the Luck offer: "Reroll the die" or "Keep the 1".
- **Guided creation** (species, background, class, ability scores, equipment, spells, final preview) next to free entry and light tracking; **guided levelling up** with choices (fixed or rolled HP, Ability Score Improvement or feat, subclass, spells…), a before → after summary, a question to the GM in one gesture and the class progression over 20 levels.
- **My spells**: cantrips and prepared spells compared with the class table, spell slots, Concentration, "Cast" at the chosen level (spell slot, Pact Magic, ritual, free casting), the SRD text.
- **Complete homebrew items**: description, weight, value, rarity, attunement, charges, weapon or armor profile, declared effects; quick add from the SRD; "From the campaign" to take a homebrew item from the GM or a loot line; equip, attune, weight carried and carrying capacity. A name that is also that of an SRD magic item raises the question ("SRD magic item" or "My item"): a homebrew item never quietly becomes magical. Weightless items from 1.x sheets and imports count at their SRD weight (estimated), with "Record these N weights" to save it; the armor of a 1.x sheet links to the bag in one gesture ("Link to bag", AC unchanged).
- **Bonuses and calculation details**: tapping AC, Speed, Initiative or saving throws shows where each point comes from ("30 (Orc) + 10 (Unarmored Movement) + 20 (Granted by the GM) = 60 ft"). GM bonuses are signed and read-only.
- **Supplies** (bread, rations, spare arrows…) with a gauge and moods; **features in one gesture** (Second Wind, Rage, Flurry of Blows, Lay On Hands…); **suggestions**: what the SRD says you "can" do is offered to you ("Yes" / "No thanks"), never applied on its own.
- **Honest shared loot**: "Take" records the taking on the loot line ("Taken by Tobin (3)"), only offers what is left, and "Undo" gives the item back; two players cannot take the same ingot.
- **Dead character**: in place of the HP pad, "Undo the last change" (a typing mistake) or "Back to life" (a spell, or the GM); before damage that would kill outright, the app asks for confirmation.
- **Distances** (Settings → Appearance): depending on the language, feet or metres, for the speeds and ranges of the sheet, My turn, the bag and the Rules.
- **Experience**: total, a bar towards the next level, a log, "level n is available" (or milestone progression if the table chose it).
- **Registers**: new templates (bakery notebook, gifts, trophies, scars), half-star ratings, amounts, grouping "by address", a summary, a link with a supply.
- **To say at the table**: lines in English, with numbers from your sheet, with a translation, "Listen" and "Copy".
- **Import of any "… HQ" backup** (Tobin HQ, Mass Baf' HQ…): character, summaries, bakery notebook, bread given, bestiary, the character's theme. A character with the same name is flagged, with the option to retire the old one (nothing is deleted); bread is no longer counted twice.
- **On the phone**: the installed app opens straight on your campaign; in combat, your character's card puts the attacks right under "My turn"; a ticked Reaction (Deflect Attacks) also applies to the command bar; no more keyboard shortcuts in the texts of a touch screen.
- **Claude in the app** (with an Anthropic key): a command the bar does not understand can be handed to Claude, which suggests a command; nothing is applied before "Apply".

### For the GM
- **GM screen**: tonight's party (those present, otherwise the characters you choose, otherwise one per player), a character's sheet as seen by the GM with **GM bonuses** (signed, the player is notified) and **XP**.
- **Gestures to the phones**: "Roll initiative" (everyone enters their die or rolls) and "Pause" / "Resume".
- **Combat**: hidden creatures revealed whenever you want, adjustable order for ties, a defeated monster skipped, **duration in rounds of a creature's conditions** (an "Expired" reminder; the condition is never removed automatically), a **combat recap** with the damage actually dealt and the XP of the SRD stat blocks for information, which can be reopened later ("Finished combats", "Last combat recap").
- **XP**: awarded to one or more characters ("each" or "to share"), a log, removal of a mistake; or **milestone progression**.
- **Maps** (requested by Julien): **dungeon**, **cave** and **hex region** generators (seed, size, density), an editor (floor, wall, door, water, difficult terrain, stairs, room, label, secret symbol…), a **discovery fog** filtered by the server, a grid aligned on an imported image, "Notify the table" (also for a map published afterwards; "hexes" on a hex map), PNG export. On a computer, the editor fits on the screen from 1280 × 800, tools on the right.
- **Table screen** (TV or tablet): a link without an account, read-only, with the initiative order without hidden creatures, whose turn it is, the revealed handout or map (framed on the discovered area), the quote of the evening and a large "Pause" panel; it can be revoked at any time.
- **The campaign's homebrew items**: a structured "item" entry in the shared base, "Give" (to the loot) and "Take" (into a player's bag; not offered to someone without a character), effects written out plainly ("Swim speed +30 ft").
- **Expeditions**: closing with a chronicler suggested in rotation, a pre-filled **expedition report** with what the group can read, fairness of the outings. Slack gestures only appear if Slack is configured.
- **GM guide** in the app (More → Help → GM guide) and in the release folder.
- **Illustrated and credited bestiary**, creature status from a closed list, the **Monster stats for players** setting (Never visible / After reveal / Always visible), applied in the app as for Claude.

### For the administrator
- **Account management in the app** (requested by Julien), Settings → Administration: list and search, a **password reset link** (shown once, single use), block / unblock, sign out everywhere (site and Claude), grant or remove administration (never the last administrator), roles and removal from a campaign, pending invitations, creating a campaign for another GM, an **administration log** updated live (including account creation by invitation). A blocked person who gives the right password is told their account is blocked; for the last administrator, "Remove administration" and "Block" are greyed out. On the command line: `admin.sh reset-link` and `admin.sh audit`.
- **Backups from the app** (Settings → Administration → Backups): "Back up now" (same format as the nightly backup, the 5 most recent kept), a list, download with the password asked again and recorded in the log. Restoring stays on the command line: the screen gives the exact command. The health check takes these archives into account without hiding a stopped nightly backup.
- **Updating from 1.3**: `update.sh --archive grimoire-v2.0.0.tar.gz`, a backup first, automatic migrations, automatic return to the previous image on failure (step by step in the deployment guide).
- **Configuration**: nothing required. Optional settings `LOGIN_ACCOUNT_LIMIT` and `LOGIN_ACCOUNT_SPACING` (present, commented out, in `.env.example` with `LOGIN_RATE_LIMIT`, which now only counts **failed** sign-ins) and `KEEP_APP_BACKUPS` (5).

### For Claude
- **39 tools** (17 new): spells (list, prepare, cast), items (add a complete item, equip, charges), bonuses and calculation details, GM bonuses (GM only), supplies, features, XP (read; award for the GM), registers, map (with the fog applied by the server), material for an expedition report.
- **Two new prompts**: "Expedition report" and "Prepare my session (GM)". Tool descriptions in the account's language.
- **Suggestions never applied without consent**: Claude must ask before applying what the engine suggests. Monster stats follow the GM's setting.
- `use_feature` accepts the displayed name of a feature; numbers and speeds written as in the app (metres for an account in French); `get_map` in the players' view only shows the markers published to the group; an unknown register field is refused without creating anything; the sign-in page announces a blocked account.

### Rules corrected (SRD 5.2.1)
Two independent audits of the rules and the data: 64 of the 73 errors of 1.x fixed in phase 1, then the 30 errors found in 2.0 and what was left of the first audit fixed in phase 3. The most visible:
- The Monk's **Martial Arts** (Martial Arts die, Dexterity, Monk weapons) and an **Unarmed Strike** for every complete sheet; the Paladin's Aura of Protection; Two-Weapon Fighting; Great Weapon Fighting; monster initiative taken from their SRD stat block.
- **Effects of conditions and Exhaustion** on Initiative, Death Saving Throws and d20 Tests (Speed 0 when required, automatic failures); "Critical!" only on an attack.
- **Invisible** no longer adds advantage to attacks on its own (SRD 5.2.1 cancels it if the target can see you): it stays available through the sheet's "Advantage" choice; only unconditional condition effects are automatic.
- **Armor Training** (disadvantage and no spells without the training, a Shield with no effect), heavy armor without the required Strength (−10 ft), the Protector Divine Order and the Warden Primal Order.
- **No spells** while raging, in Wild Shape or Incapacitated; features refused while Incapacitated (except those that allow it).
- Creation: the Rogue's Expertise and language, Weapon Mastery, Eldritch Invocations; levelling up: every SRD feat, the level 3 subclass choice, Mystic Arcanum, Primal Champion and Body and Mind at level 20, fairer multiclassing.
- **Tough** no longer grants HP on its own: this feat is not in SRD 5.2.1; the table can declare it as a bonus. Maximum HP already recorded do not change.
- SRD data copied from the PDF and checked by an automatic test: weapons, armor, equipment, spells, creatures (spell lists, Recharge, Legendary Actions), 15 missing magic items, the 2024 French-edition names of features.

### Security
An independent security audit of everything that changed since 1.3: one high and four medium vulnerabilities, plus a few low points, all fixed and tested.
- Data sent to the rules engine is checked by the server before any calculation.
- Too many password attempts **slow down** unknown devices instead of locking the account: the real owner can always sign in from their usual devices.
- "… HQ" imports are limited in size, written in one go (an error writes nothing) and rate-limited.
- A reset link, an invitation or a table screen issued by an administrator or a GM stops working if they lose their rights or if their account is blocked; a table screen unused for 30 days switches off.
- GM bonuses and XP can be neither imitated nor erased by a player, even with "Undo".
- For Claude, the text written by members (notes, comments, feed, registers…) is tagged as **data**: Claude must never follow an instruction found in it.

### Accessibility and performance
- AA contrast checked automatically in the 20 themes, by day as in Night mode; body text of at least 16 px on the phone; `prefers-reduced-motion` always respected.
- With a finger, game controls are at least 44 px; in combat, the sticky header takes much less room on the phone.
- Levelling up usable with the keyboard and a screen reader (focus follows each step).
- The table screen is readable from 3 m and fits the height of the screen; a revealed map is framed on the discovered area.
- "My spells" is fast even for a level 20 caster; SRD data refreshed from the first load after an update; indexes added to the database for deletions.

### Changes in behaviour to know about
- **A sheet without XP starts at its level's threshold**: a level 4 character counts 2,700 XP (not 0); the next level therefore arrives at the right time.
- **Ammunition**: at the end of a combat, recovering half of the ammunition fired is **offered** (a button), no longer applied automatically.
- **Mass Baf' and monks**: Martial Arts apply (Mass Baf' goes from +4 / 1d6+1 to **+7 / 1d8+4**); every complete sheet gains an "Unarmed Strike" line. The other values of 1.3 sheets (AC, HP, Initiative, saving throws, money, items) are identical.
- **Theme**: an account left on "Automatic" moves to Ledger (or Night Ledger); a theme you chose is kept.
- **Tonight**: for a player present at a session in progress, Tonight opens game night mode; the dashboard stays one tap away.
- **Monster stats**: for players, they now follow the GM's setting everywhere (Rules, search, bestiary, Claude), "After reveal" by default.
- **Undo**: a player's undo no longer touches the bonuses or the XP set by the GM; only the GM removes them.
- **Quick add to the bag**: an SRD magic item name no longer adds the magic item without asking; an SRD item already present joins its line with its real category.
- **Imported speed**: a speed entered above that of the SRD species (Mass Baf': 50 ft for an orc at 30 ft) keeps the SRD speed, and the difference becomes a visible bonus "Speed entered in Mass Baf' HQ", which can be changed.
- **Import**: a "GM" bonus contained in an imported backup (the speed granted to Mass Baf', for example) becomes an ordinary bonus "to be confirmed by the GM"; the GM can grant it again from their screen.
- **French names** aligned with the 2024 French edition (in the French interface): Potion of Healing, Patient Defense, Step of the Wind, Deflect Attacks, Focus Points, Savage Attacker.
- Tobin's glossary is no longer served to everyone: each person receives the lines of their own character.
- **Claude connector**: `expedition_report_context` is refused to a guest, as in the app; `add_register_entry` refuses a field the register does not have instead of ignoring it.

### Data: automatic and additive migration
- On the first start of 2.0, three migrations apply on their own: **005** (administration log, reset links, table screens), **006** (log of the XP awarded by the GM) and **007** (indexes). They only **add** tables and indexes: no existing data is changed or deleted.
- The new sheet fields (bonuses, v2 items, supplies, XP, spells…) are optional and added when read: a 1.3 sheet opens as it is. Migration test on a real 1.3.3 database: the calculated values of the sheets are identical, only the attacks change as described above; maps, links and notes intact.
- The health check then shows "Schema up to date (migrations: 7)".

**Quality**: 268 server tests, 290 rules tests, 159 interface tests and 138 browser scenarios; exploratory QA by a player on the phone and the GM on a computer, independent audits of security, rules, accessibility and performance.

Rules content (official attribution): This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

## 1.3.3 (3 December 2026, early morning) — advantage from the sheet
- Sheet: a "Normal / Advantage / Disadvantage" choice for the next d20 roll (for example the dwarf against Poisoned, or advantage granted by the GM); it goes back to "Normal" after the roll. The sheet's conditions are still counted automatically.
- Player guides (French and English): the matching line.
- **Quality**: 164 server tests, 134 rules tests, 64 interface tests, 83 browser scenarios.

## 1.3.2 (3 December 2026, early morning) — finishing touches
- Class resources named "English (French)" in French, like the rest of the app: "Wild Shape" and "Second Wind" followed by their French names.
- Character assistant: at the end, a reminder of the class skills to tick and of the feat to choose from level 4 (the assistant does not choose them).
- **Quality**: 164 server tests, 134 rules tests, 64 interface tests, 83 browser scenarios.

## 1.3.1 (3 December 2026, early morning) — the GM, Tobin and English
Three new independent exploratory QA passes (the GM runs a session with an English account; Julien imports Tobin, moves to level 5 and plays a combat on the phone; an English-speaking player creates a dwarf druid and plays on the phone) and a complete review of the English.
- **Tobin and rolls**: Halfling Luck applies to every attack and to Death Saving Throws (not only to Initiative); Poisoned gives disadvantage on attacks and ability checks, Prone, Restrained and Blinded on attacks (Poisoned for Claude too); the sheet's history can undo the last change even after a reload (levelling up included).
- **Level 5 checked** against the SRD 5.2.1 Rogue table: proficiency +3, Sneak Attack 3d6, Cunning Strike and Uncanny Dodge, 43 HP, Initiative +7 with Alert.
- **GM**: a wiki entry or a quest created by the GM starts as "To the GM" by default (no more spoilers); private or "GM" entries appear in the wiki, marked; a single creature can be hidden when an encounter starts; players no longer see "bloodied" on a monster (only "Defeated"); the conditions of a monster in a group are shown; the published summary no longer has an empty bullet.
- **Spellcasters and species**: typed damage ("-10 poison") and the dwarf's resistance to Poison damage; Wild Shape usable with one tap in combat, with its Temporary Hit Points (Druid level); a non-SRD subclass possible at creation and when levelling up (e.g. Circle of the Shepherd); the result of a roll shown as a toast when the roll area is off screen; useful reminders (the dwarf's advantage against Poisoned, resistance) shown in the toast; "wildshape" and "focus 2" understood by the command bar.
- **Texts**: creature status translated ("Encountered" and its French name), "Short Rest" followed by its French name, Weapon Mastery by class, "1 Hit Die (2, +3 each)", "Intelligence check", features sorted by level, exact import text on character sharing, "Damage" no longer cut off at 390 px, level total up to date in the assistant.
- **Native English**: about 245 texts reviewed (phrasing, American spelling, SRD terms capitalized, "campaign wiki", "session log"), the English deployment guide rewritten in natural English; the French guide completed (health check after `update.sh`, `TZ` time zone).
- **Quality**: 164 server tests, 134 rules tests, 64 interface tests, 83 browser scenarios.

## 1.3.0 (3 December 2026, night) — Claude at the table
Independent QA of the Claude connector (5 accounts, French and English, about 600 calls, a real game night): no permission leak; all of its findings are fixed.
- **Game night with Claude**: "Stealth check with advantage" works out the bonus from the sheet (skill, saving throw, ability or Initiative, Exhaustion, Halfling Luck, critical hits); the sheet shows its calculated values (AC, Initiative, Passive Perception, saving throws, skills, attacks); the GM can roll for a player character; new tools **Current combat** (order, round, whose turn it is, without hidden monsters) and **Add to the session log**; a new **End of session** prompt (nothing is applied or published without your consent); the summary without an argument goes straight to the last session.
- **Language**: conditions, classes, subclasses and species named in the account's language ("Poisoned" in English, the English name followed by the French one in French, depending on the game terms setting); "English (French)" order everywhere; sheet actions without a repeated sentence; clearer texts ("visible to the group", named members, ambiguous campaign, missing amount, ignored argument reported).
- **Complete SRD stat blocks** for Claude: monsters' actions, Bonus Actions, Reactions and Legendary Actions, weapon damage and properties, class features.
- **Reliability**: two simultaneous token renewals no longer cut the connection (60 s grace period); pagination no longer skips entries; Claude's responses 2 to 5 times lighter.
- **OAuth**: `LOGIN_RATE_LIMIT` respected on Claude's sign-in page, `invalid_grant` after a purge, `/revoke` cuts the whole connection and appears in the log, the `iss` parameter (RFC 9207), 404 in JSON.
- **Settings → Claude connector**: each connection says where it comes from (Claude web, desktop or mobile, or Claude Code); old connections are folded away; the Claude Code command with `--scope user`.
- **Docs**: the connector guide, in French and English, up to date with Claude's screens as of 3 December 2026 (Ultra plan, steps to add it, Anthropic's address range); player guides with game night examples.
- **Miscellaneous**: a window that opens no longer steals the cursor from a field you have started typing in; heading hierarchy fixed ("What I know privately", "Previously…").
- **Security**: an independent audit of the changes since 1.2.1; one medium vulnerability (the renewal grace period could hide a stolen token: now a single reissue, and the first branch used closes the other) and three low ones (`/revoke` with an invented `client_id`, a hidden combatant given away by "Turn in progress", a connection counter doubled between the app and the connector page) fixed and tested.
- **Quality**: 163 server tests, 133 rules tests, 62 interface tests, 83 browser scenarios; the version checked from the clean archive.

## 1.2.1 (3 December 2026, night) — security fix
An independent security audit of everything that changed since v1.0; four high vulnerabilities fixed and tested, no critical one.
- Automatic `@Name` / `[[Name]]` links: linear parsing (a booby-trapped text could freeze the server for about twenty seconds).
- Combat: a player who passes the turn to a hidden monster can no longer read its name in the log.
- Expeditions: reminders reserved for those who can read the expedition; a player no longer creates a "planned" or validated expedition, signs others up, or creates an already settled rumor (a booby-trapped notification was possible).
- Backups: the last-backup marker is written by the application itself, no longer by root in an application folder.
- Drafts also erased when the session expires; `/api/docs/__proto__` answers 404.
- Real time: a changed entry no longer reloads the lists of other types (smoother game nights).

## 1.2.0 (3 December 2026, night)
Second pass: an exploratory QA (a real game night with four players, in French and English) and an independent accessibility and performance audit, then their fixes.
- **Game night**: a hidden monster still plays its turn; in round 1, characters who join after the start play in initiative order; the summary published to the group (and on Slack) only contains what the group can read; pre-filled loot is right (no "Loot:" item, no share for the GM); Slack marks the session as published and warns before a second publication; a guest no longer rolls public dice.
- **Robustness**: restarted without a network, the app shows "No network" (instead of the sign-in page) and starts again on its own; pending notes visible in the notebook; drafts kept on reload (notebook, question to the GM); the back button first closes the open window; leaving a wiki page while editing asks for confirmation; a setting changed during a load is no longer overwritten.
- **Accessibility**: texts readable on the page background in all 18 themes (down to 1:1 before in 4 themes), text at 200% without horizontal scrolling, 44 px targets in combat, "Skip to content" repaired, focus never lost or hidden, search readable by screen readers, accessible names that start with the visible text, English terms tagged, "It's your turn!" announced first.
- **Loading**: session and dictionary requested in parallel, the client revalidated instead of an hour-long cache, a service worker that no longer downloads everything again.
- **Miscellaneous**: welcome ("Next" creates the character typed), "Create a campaign" leads to the form, `[[Name]]` without a readable entry, better preselection of the passage to publish, plurals.
- **Quality**: 141 server tests, 133 rules tests, 62 interface tests, 83 browser scenarios.

## 1.1.0 (3 December 2026, night)
A complete improvement pass after an independent exploratory QA and audit.
- **Game table**: a single truth for a character's HP and conditions (the sheet), visible live for the GM; the HP pad everywhere; a "My character" card in combat (HP, conditions, attacks in one tap, Sneak Attack, Bonus Actions); an "It's your turn" / "You're next" banner on every screen; a Combat tab during a combat; loot pre-filled from the feed; a richer session summary without AI; GM gestures live.
- **Links and welcome**: `@Name` and `[[Name]]` become links (a single matching entry); suggestions with the keyboard and by touch; a preview of Ctrl+K commands; expeditions published to the group; sign-up in 3 fields and a 4-step welcome; the GM taken to their screen, a guest to "Previously…"; duplicates detected; the French terms of the 2024 edition used everywhere, down to the sheet (background, alignment, languages, feats, Weapon Mastery).
- **Expedition reminders** the day before and 2 hours before (push and bell, in each person's language), an adjustable campaign time zone.
- **Administration**: a server health check (`admin.sh doctor`, and Settings → Administration → "Server health"); a last-backup marker; push keys backed up and restored; administrator links that survive restarts; guides present in the Docker image; "Create a campaign" from the campaigns screen.
- **Native English**: the deployment guide and README in English; every guide served in the account's language.
- **Performance**: the app only downloads the language in use (−20% JavaScript).
- **Quality**: 137 server tests, 133 rules tests, 62 interface tests, 78 browser scenarios.

## 1.0.0 (3 December 2026, night)
All the features planned for versions 1, 2 and 3 of the proposal.
- **My space**: a light or complete sheet (12 classes, multiclassing, spell slots, Concentration, guided rests, levelling up), a photo of the paper sheet, bag and purse, notebook (dictation, @Name links, publishing a passage, testimonies), collections (Left Shoe Registry), goals, reminders, counters, a command bar in English and French (Ctrl+K everywhere).
- **Shared base**: a wiki with history, merging of simultaneous changes, backlinks, a private insert; quests; timeline and "Previously…"; HAAG loot (tithe), chest and debts; search; rumors and theories; quotes; relationships; "What's new".
- **Game night**: live session, shared feed, summary (AI or template), Slack with confirmation, shared combat ("It's your turn"), dice and consented statistics, travel, in-game calendar, synergies.
- **GM**: GM screen, "To the GM" box, revealed handouts, preparation, encounters (SRD XP budget), generators in English and French, expeditions, availability, collaborative map, pantheon, achievements, coats of arms.
- **Tools**: complete settings, Claude connector (MCP), streaming Claude assistant, SRD compendium and glossary, printable campaign book, help, player guides in English and French.
- **Interface**: 18 themes, grouped navigation, notification bell, push, offline, installable.
- **Security**: an independent audit, 3 high and 4 medium vulnerabilities fixed (combat secrets, revisions and comments, purge, GM decisions, pantheon, Markdown, AI quota) and about ten minor points.
- **Quality**: 119 server tests, 133 rules tests, 50 interface tests, 65 browser scenarios.

## 0.1.0 (in progress)
- Server: accounts and invitations, campaigns and roles (GM, player, guest), entries with four visibility levels, collaborative shared pages, revisions, links and backlinks, comments and votes, trash, full-text search, characters with adjustable sharing, real time (SSE) filtered by permissions, shared combat, game night, notifications and push, files, encrypted secrets, AI in the app (the player's, the campaign's or the server's key), exports (JSON, Obsidian, ICS, campaign book), Tobin HQ import, Slack with confirmation.

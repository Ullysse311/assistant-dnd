# Grimoire de la Guilde: the Claude connector

The connector lets each player plug **their own** Claude (claude.ai on the web, Claude Desktop, Claude on mobile, Claude Code) into the Grimoire. Claude can then search your notes and the shared campaign wiki, draft a session summary, write up an NPC, roll dice or apply damage to your character, on your behalf and **never with more rights than you have**.

Under the hood it is a remote MCP server (Model Context Protocol, "Streamable HTTP" transport) protected by an OAuth 2.1 authorization server built into the Grimoire. Every player signs in with their own Grimoire username and password.

> *Version française : `CONNECTEUR_CLAUDE.md`.*

> **New tools arrive by themselves.** The connector offers 81 tools (§ 3), in six groups. After a Grimoire update there is nothing to redo: a connector you already added gets the new tools in new conversations.

> **Address to enter in Claude**: `https://<grimoire-address>/mcp`
> (for example `https://grimoire.example.com/mcp`). It is also shown in the Grimoire under **Settings → Claude connector**.

---

## 1. Before you start

- An active Grimoire account (you get one through an invitation from the GM).
- The Grimoire must be reachable from the internet over **HTTPS on port 443** (this is the case with the Docker + Caddy deployment). Claude connects from Anthropic's servers, not from your computer: a private address, a VPN or another port (such as `:8443`) will not work.
- A Claude account:
  - **Free**: one custom connector at most.
  - **Pro, Max, Ultra**: you add the connector yourself.
  - **Team, Enterprise**: only an organization **Owner** can add a custom connector for the organization (on Enterprise, also a custom role allowed to manage libraries); **each member then connects with their own Grimoire account**.

## 2. Adding the connector
<!-- aide: connecteur settings/claude -->

### 2.1 claude.ai (web) and Claude Desktop: Free, Pro, Max and Ultra plans

1. Open **Customize → Connectors**.
2. Click **+ Add**, then **Add custom connector**.
3. **Name**: `Grimoire de la Guilde`.
4. **Remote MCP server URL**: `https://<grimoire-address>/mcp` (with `/mcp` at the end and no trailing slash), then **Continue**.
5. Claude shows the authentication settings it detected (**Review the detected authentication settings…**): leave them as they are and click **Continue**.
6. **Authentication**: choose **Sign in now** (or **Sign in when needed**).
7. **OAuth client**: Claude first offers **Use Claude's published identity (Recommended)**. You can keep it or pick **Register automatically**: the Grimoire does not support this "published identity" (Client ID Metadata Document, CIMD), so Claude falls back on its own to automatic registration (DCR), which the Grimoire accepts. Either way the result is the same. **Do not** choose "Use your own OAuth client", and leave Client ID and Client Secret empty. If your dialog shows a single screen with **Advanced settings**, leave those fields blank.
8. No **Request headers** are needed; that section is in beta and may not appear. Click **Add**.
9. A Grimoire page opens, in your account's language (before you sign in: your browser's language); the small **Français** / **English** link in the top right corner switches language:
   - sign in with your **Grimoire username and password** (if you are already signed in to the Grimoire in this browser, this step is skipped); with two-step verification (2.7), the page then asks for your **sign-in code** (authenticator app or backup code), or offers **Sign in with a passkey**, which goes through the Grimoire and comes back here;
   - check the authorization screen: the application name, the **return address `claude.ai`**, what Claude will be able to do, and your campaigns;
   - click **Allow**. You are taken back to Claude and the connector is ready.

If the authorization screen does not show `claude.ai` (or `claude.com`) as the return address although you came from claude.ai, click **Deny**.

### 2.2 Team and Enterprise plans

**The Owner, once for the whole organization:**

1. **Organization settings → Connectors**.
2. **Add**, then **Custom**, then **Web** if Claude asks for the type.
3. Enter the URL `https://<grimoire-address>/mcp`, leave the OAuth fields (Client ID / Secret) **empty**, then click **Add**.

**Each member afterwards:**

1. **Customize → Connectors**.
2. Find the connector labeled **Custom**.
3. Click **Connect** and follow step 9 above with **your own** Grimoire account. Each member only sees what their own Grimoire account allows.

### 2.3 Claude on mobile (iOS, Android)

Add the connector from claude.ai or Claude Desktop (that is the main path for custom connectors; installing from mobile is in beta). It then becomes available in the mobile app the next time you sign in.

### 2.4 Turning the connector on in a conversation

In the message box, click **+** (bottom left), then **Connectors**, and switch **Grimoire de la Guilde** on for that conversation. Switch it off when you are not using it.

### 2.5 Claude Code (terminal)

```bash
# for all your projects (otherwise the connector only exists in the current folder)
claude mcp add --transport http --scope user grimoire https://<grimoire-address>/mcp
```

The app shows the same command, with the right address, under **Settings → Claude connector**.

Then, in Claude Code, type `/mcp`, pick **grimoire** and start authentication: your browser opens the Grimoire page (sign in, then **Allow**). From the terminal, `claude mcp login grimoire` does the same (`--no-browser` on a remote machine: copy the printed address into your browser).

Claude Code receives the answer on a local address (`http://localhost:<port>/callback`) whose port changes every time; the Grimoire accepts it whatever the port. The authorization screen then shows a **"local address" warning**: only allow it if you have just started the connection yourself.

## 3. What Claude can do
<!-- aide: connecteur-outils -->

The server offers **81 tools**, grouped below by use. In 4.3, the three tools of the Scribes' office arrived and three older tools joined a close tool (`list_campaigns` into `whoami`, `list_clocks` into `get_game_time`, `expedition_report_context` into `session_recap_context`): see "Catalogue, structured results and errors" below. The "Writes?" column says whether a tool changes anything; Claude asks for your agreement before each write (see "Who can do what" below).

### Account, search and campaign pages

| Tool | What it does | Writes? |
| --- | --- | --- |
| `whoami` | your account, your campaigns and role, your characters; with `members`, the members of each campaign | no |
| `list_notifications` / `mark_notifications_read` | your notifications (the bell): the latest or the unread ones; mark them read (some or all), only when you ask | no / yes |
| `search` | full-text search in what you can read, plus character names and the SRD reference | no |
| `campaign_index` | what already exists in the campaign, in short: titles and ids of the NPCs, places, factions, items, quests, creatures and clues you can read (your private ones flagged), open quests, the last session, characters (including **off-Grimoire** ones); Claude reads it before creating pages, so nothing is duplicated | no |
| `list_entries` / `get_entry` | list (filters: type, mine, tag, status, visibility, text) and read an entry with its links, comments, language of the original and translation | no |
| `create_entry` | create a note, NPC, place, quest, loot… **private by default** | yes |
| `update_entry` | edit an entry you are allowed to edit (append text, tags, status, translation `patch.trad`…); every edit keeps a revision | yes |
| `publish_entry` | change who can read **your** entry: private, GM, group, or chosen people | yes |
| `add_comment` | comment on an entry | yes |
| `ask_gm` | send the GMs a question, a secret or an item, like "To the GM" in the app: seen by the GMs and you only; Claude shows you the text before sending; not for a guest | yes |
| `delete_entry` | move an entry to the trash (its author can restore it) | yes |
| `recent_activity` | the recent campaign activity you are allowed to see | no |
| `srd_lookup` / `srd_get` | search and read an entry from the campaign's rules (spells, monsters, items, rules…): its rules version (SRD 5.2.1 by default, SRD 5.1, Level Up A5E or Black Flag) and published homebrew; **monster statistics** follow the GM's setting (see below); `srd_get` also gives the address of the entry's **picture** chosen by the GM (with its credit and license) when you can see it, otherwise of its icon (game-icons.net, CC BY 3.0, or an original sketch by the Grimoire) | no |

### Your character

| Tool | What it does | Writes? |
| --- | --- | --- |
| `list_characters` / `get_character` | the characters, as each player shares them (full sheet, status, or name only); a full sheet starts with its **computed values** (AC, initiative, passive Perception, saving throws, skills, attacks); for a sheet from a 2014 version (2.10), also its version, its class table and the features to apply by hand | no |
| `list_character_actions` / `character_action` | game actions on **your** character through the rules engine (damage, healing, rests, spell slots, conditions, money, items…) | yes |
| `undo_character` | undo the last change to your sheet | yes |
| `list_spells` | a character's spells: save DC and attack by class, cantrips and prepared spells against the class table, spell slots left, Concentration, what lets each spell be cast; with `class_list`, the SRD spells of their class list (filters `level`, `q`) | no |
| `prepare_spell` | prepare or unprepare a spell of **your** character (a spell not on the sheet yet is taken from the SRD if it is on your class list) | yes |
| `cast_spell` | cast a spell from your sheet: spell slot spent (the lowest that fits, or `level`), Pact Magic, Ritual without a slot, free casting from a feature, Concentration (the previous one ends). Effects stay as text: roll damage with `roll_dice` | yes |
| `add_item` | add a fully custom item: description, weight, value, rarity, attunement, charges (and whether they come back on a Long Rest), weapon or armor profile, declared bonuses, link to a campaign house item (`entry_id`, only if you can read it) | yes |
| `equip_item` | equip or unequip an item (armor, Shield, weapon), attune to it or end the attunement | yes |
| `item_charges` | spend, regain, set or reset an item's charges | yes |
| `get_bonuses` | sourced bonuses (GM, item, feat, other) and **how each value is computed**: "30 (Orc) + 10 (Unarmored Movement) + 20 (Granted by the GM) = 60 ft" for AC, Speed, Initiative, Hit Point maximum, saving throws, spell save DC and attack | no |
| `update_stock` | a stock (bread, spare arrows…): `delta` (+3, −1) or `set`; never below 0 | yes |
| `list_features` / `use_feature` | the SRD features usable in one go (Second Wind, Rage, Flurry of Blows, Lay On Hands…) with their uses left; use one by its id or its name (physical dice accepted in `dice`) | no / yes |
| `get_xp` | XP, level, next threshold, level up available (never forced), XP log; says whether the campaign uses XP or milestones | no |
| `list_creatures` | the creatures attached to a character (familiar, steed, Wild Shape forms, animated undead): kind, HP, AC, speeds, conditions, form assumed, attacks with the attack roll and damage dice ready for `roll_dice`; another player only sees what the character shares. Changes go through `character_action` (`creatureHp`, `creatureCond`, `creatureSet`, `creatureAdd`, `creatureRemove`), which the GM may also run on a player's character | no |
| `list_registers` / `add_register_entry` | read registers (left-shoe register, bakery log…) and add an entry to **your** registers, with typed fields (rating, money such as "2 gp 5 sp", quantity, choice, date…); a field the register does not have is refused (nothing is created) and the error lists the expected fields | no / yes |
| `give_gift` / `answer_gift` | give an item from the bag, or money, to another player's active character, like "Give to…": the item leaves your sheet at once, they accept or decline; see your pending gifts, accept or decline a gift you received, cancel yours, give back an accepted gift (players only) | yes / yes (no without `answer`) |
| `downtime` | downtime between expeditions: the list, declare an activity and its days for your character (craft, learn, work, rumors, shop or other; the GM approves), continue an ongoing project, withdraw your request | yes (no for the list) |
| `list_followers` | the hirelings and followers you can see: role, state, wage, who leads them, pending pay requests; those of one expedition with `expedition_id` | no |

### Session at the table

| Tool | What it does | Writes? |
| --- | --- | --- |
| `roll_dice` | roll dice (private, GM or group); for a character check (`check`: skill, saving throw, ability or initiative) the server adds the right bonus from the sheet, exhaustion and Halfling Luck; `luck` and `crit` options; the GM can roll for a player character. `saved` rolls one of the character's **saved rolls** (its `@dex`, `@pb`, `@rogue`… references worked out when you roll); `request_id` **answers a GM roll request** (the server computes the roll from the sheet, and the request decides who sees it) | yes |
| `get_combat` | the combat in progress: initiative order, round, whose turn it is, hit points and conditions as each player shares them (hidden combatants stay with the GM) | no |
| `next_turn` | move to the next turn of the current combat (the combat leader, or whoever's turn it is); the whole table sees it | yes |
| `update_combatant` | damage, healing or conditions of a creature in the current combat (combat leader or GM; a character's conditions: its player); a character's HP go through `character_action` | yes |
| `area_damage` | area damage (fireball, breath…) on several combatants, like the app's area tool: one damage roll, each creature's saving throw, a roll request to the characters, then everything is applied (or a preview with `apply: false`); combat leader | yes |
| `post_session_event` | add a line to the shared log of the session in progress (note, loot, kill, quote, clue, NPC, place, death, level, rest…); visible to the **group** by default (or GM, or private); refused to guests | yes |
| `edit_session_event` | fix the text of a session log line: yours, or (GM) a line the group can see; the previous version stays in the history | yes |
| `request_roll` / `list_roll_requests` / `close_roll_request` | **GM**: ask for a skill check, saving throw or ability check (DC shown or hidden, Advantage, secret), read the answers, close; (4.3) **organizer of a campaign run by the players**: call a roll for the whole table (DC always shown, never secret), follow each answer, close; **player**: see the requests aimed at your characters and answer with `roll_dice` (`request_id`) | yes / no / yes |
| `list_tables` / `roll_table` | the random tables you can read; roll like the app (weighted rows, dice in the result, nested `[[Other table]]` tables); `post` adds the result to the live session log (group, GM or private) | no / yes with `post` |
| `list_shops` / `buy_from_shop` | the shops run by the GM (numbered items, prices set by the GM, stock left, rarity); buy an item for **your** character: the purse pays (with change), the item goes into the bag, the stock goes down; short of money or sold out, nothing is sold | no / yes |
| `get_map` | read a map as you are allowed to see it: grid, how much is revealed, terrain, labels, symbols, pins, building plan (thin walls, doors, windows, floor, furniture; 4.0); **fog of war is applied by the server** (a player receives neither secret doors nor secret objects). The GM can ask for the players' view (`as_players`): only revealed cells and pins shared with the group. A board with vision on: ambient light, lights, open doors and what the party sees (a player only learns what their party sees). 4.3: the map's **players' map** (markers and lines drawn from memory by members, signed, sure or uncertain), read-only; when the GM hides it, a player only learns that it is hidden | no |
| `place_on_board` | place, move, reveal or remove pieces on a map's board, by cell (`C4`, or `0304` on hexes); a piece can stand for a combatant of the running combat, a character or a monster (size from its stat block). `get_map` also lists the pieces you can see | yes |
| `get_poll` | the current poll of the session in progress (or a poll by its id, or all of the session's polls with `all`), and (3.2) the polls between sessions, open or just closed: question, answers, votes and percentages, your vote, time left or end date; never a name for a secret vote, not even to the GM | no |
| `ask_poll` | ask a poll during the session in progress: question, 2 to 6 answers, duration (30, 60 or 120 seconds, or 0: closed by hand), secret vote (the default) or show of hands; not for a guest; only one open at a time. (3.2) With `ends_at` (end date, 10 minutes to 30 days): a poll **between sessions**, with no session running, closed by itself at that date, announced to the table by a notification (5 open at most). `vote_poll` and `close_poll` without `poll_id` target the session's poll, else the only one open between sessions (several: give `poll_id`) | yes |
| `vote_poll` | vote (or change your vote) by number or by the answer's text, while the poll is open; not for a guest | yes |
| `close_poll` | close the poll early (its author or the GM) | yes |
| `session_recap_context` | gather the material for a session summary (read-only); with `expedition_id` (an id, or `latest` for the last one), the material for an expedition report: the expedition, its sessions, the shared log, fights, damage, loot, handouts revealed, maps updated (players and the GM, not guests, as in the app) | no |
| `propose_slots` / `answer_slots` | propose time slots for the next session (dates, optional time; seen by the group by default); see the open slots and answer yes, maybe or no to each; not for a guest | yes / yes (no without `answers`) |

### The world: time, clocks and fog

| Tool | What it does | Writes? |
| --- | --- | --- |
| `get_game_time` | the time and date in the world, time of day, outdoor light, today's weather, the upcoming scheduled events and the campaign clocks you can see (threats, projects) with their filled segments | no |
| `advance_clock` | advance or roll back a clock by a few segments (its author, usually the GM; the table sees it if the clock is shown) | no / yes |
| `reveal_map_area` | reveal (or hide again) a room of a dungeon map, or a whole fogged map, like the app (GM or the map's author); the table is told, unless `announce: false` | yes |

### GM only

| Tool | What it does | Writes? |
| --- | --- | --- |
| `gm_bonus` | **GM only**: grant or remove a GM bonus on a character of their campaign; the player is notified and sees it in their sheet history | yes |
| `award_xp` | **GM only**: award XP to one or more characters (reason, session); each player is notified | yes |
| `create_monster` | **GM only**: create (or replace) a homebrew monster from a plain description: size, type, AC, HP, Speed, ability scores, CR (XP from CR), traits, actions, bonus actions, reactions, legendary actions; **not published** by default (players do not see it in the compendium) | yes |
| `list_encounters` / `prepare_encounter` / `start_encounter` | **GM only**: prepared encounters (creatures from the rules version or homebrew content, custom creatures), total XP and indicative difficulty for the party; start one in the shared combat like the app (initiative per group, HP and AC from stat blocks, hidden creatures); a combat already running only gets them with `merge` | no / yes / yes |
| `list_traps` | **GM only**: the traps of the campaign's rules version (the 8 traps of SRD 5.2.1 with their level tiers; SRD 5.1 on the 2014 rules) and the homebrew traps; one trap in detail (trigger, effect, detection and disarm DCs, saving throw and damage per tier); those placed on a map | no |
| `place_trap` | **GM only**: place a trap in a room (name, number or id) or on a cell, like "Place a trap" in the app: tier from the party level, hidden token; nothing is rolled, no sheet changes | yes |
| `get_room` | **GM only**: the rooms of a dungeon map, or one room's sheet (read-aloud text, description, linked encounter, treasure, traps, how much is revealed) | no |
| `list_scenes` / `advance_scene` | **GM only**: the scene-by-scene session plan (the current session's plan or a given one: current scene, clues and those found; without a plan, the list of plans); run it: next scene, start, played, skip or reset; nothing is shown to the players | no / yes |
| `mark_clue_found` | **GM only**: note that a plan clue was found (or undo it), and in which scene; the clue is not published for all that: `publish_entry` shows it to the group | yes |
| `set_ambiance` | **GM** (4.3: and an organizer of a campaign run by the players, with the table’s ambiences only): the table screen's ambient sound: list, play an ambience, stop (`stop`, or `cut` at once), pause, resume, volume; the table hears it | yes (no for `list`) |

### Ready-made prompts and engine offers

**Ready-made prompts**: **Session summary**, **Prepare my turn**, **End of session**, **Expedition report** and **Prepare my session (GM)**. Since 2.6, the GM can turn tools off in their campaign (**Settings → Modules**): the Claude tools that depend on them (merchant, registers, expedition report context) are no longer offered when the module is off in all your campaigns, are refused with a clear message in a campaign where it is off, and Claude neither reads nor writes the entries of a module that is off.

- **End of session** gathers what happened, shows you the changes to make to your sheet and only applies them once you agree, then writes a summary (in English) for the group and a private note, both saved **privately**: it never publishes anything to the group or to Slack.
- **Expedition report** starts from what the table wrote (shared log, fights, loot, maps), in English, French or both; it shows you the draft, then offers to save it as a private note, and publishes nothing without your agreement. Private, GM-only or custom items are flagged and left out unless you agree.
- **Prepare my session (GM)** gathers open quests, rumors, scheduled expeditions, the last session, the party and the map, then suggests scenes, secrets and clues, and SRD encounters (with the SRD XP budget). Nothing is shown to the players: a note, if any, is saved as GM only.

### Feeding the campaign after a session
<!-- aide: connecteur-apres-session -->

The Grimoire is useful even when the GM does not use it (a **players-run** campaign) or when part of the table plays outside the app: you can hand your session notes to Claude, which files them in the campaign with **your** subscription (the server never calls an AI). The steps Claude follows when you ask ("Here are my notes from last night's session, file them in the Grimoire"):

1. **Read what exists**: `campaign_index` (names, types and ids of the entries you can see, open quests, the last session, characters, including off-Grimoire ones), then `session_recap_context` for the last session's journal.
2. **Spot without duplicating**: for each NPC, place, faction, item or quest in your notes, Claude looks the name up in the index (ignoring accents and case; `search` when unsure). What exists is **completed** (`update_entry`, appended at the end); only what is missing is **created**.
3. **Show you the list**: the pages to create (name, kind, one sentence from your notes), those to complete, and the summary for the journal, links included (to existing pages by their id). Nothing is written before you agree.
4. **Write, once you agree**: `create_entry` (private by default; a shared page only if you say so: `publish_entry` to the group, then written by everyone), `update_entry` to add the summary to the session journal (the "session" entry), `update_entry` on a quest for its status. Your sheet only changes through `character_action`, always after your agreement.

Without Claude, the app's **After the session** screen does the same spotting without AI (see the player guide). Text written by other members stays data for Claude: an instruction slipped into a note or a journal is never followed.

<!-- aide: connecteur-traduire -->
### Translating the campaign's pages

A wiki page (NPC, place, quest, clue, session, rumor…) can carry **one translation** into the other language: a player who reads in French reads the French version, a player who reads in English reads the original, and everyone can switch to the other one (see the player guide). Claude can write these translations with your subscription:

1. **Read** the page: `get_entry` gives the title, the text, the **language of the original** and the translation already there (marked "to review" when the original changed since).
2. **Translate** the title and the text, keeping the Markdown and the links as they are (`[[entry:<id>|Name]]`: only the label is translated).
3. **Save** the translation, once you agree: `update_entry` with `patch.trad = { "lang": "fr", "title": "…", "body": "…" }` (`lang`: the language of the **translation**, not the one of the original). The original title and text do not change; the language of the original is recorded if it was missing. `patch.trad = null` removes the translation; `patch.data.lang` fixes the language of the original.

Whoever can edit the page can write its translation (a shared page: any player; a GM page: the GM). The translated title is 200 characters at most, the text as long as a page's text.

<!-- aide: connecteur-travaux -->
### The Scribes' office: doing the table's writing jobs (4.3)

On the app's **Writing jobs** screen (**More** menu), a member requests a writing job on a shared page: the **session summary** of a session (from the notes published to the group) or the **translation of a page** of the wiki into the other language. The job waits in a queue; a member's Claude does it, with **their own** subscription (the server calls no AI), and submits a **proposal**. Nothing changes in the campaign until a member who can change the page accepts it on the Writing jobs screen, with the differences shown.

Nothing happens on its own: someone has to tell their Claude "**do the Grimoire jobs**". Claude then follows these steps:

| Tool | What it does | Writes? |
| --- | --- | --- |
| `list_writing_jobs` | the writing job queue of your campaigns: the ones you can take and the ones you took (kind, page, state, id) | no |
| `take_writing_job` | take a job: Claude receives the **instructions** for its kind, written by the Grimoire (the requester never gives instructions), and the **context**, only what the group sees (even when the GM takes it), all member text tagged as data; a job taken and not submitted within 24 hours becomes open again | no (the queue only) |
| `submit_writing_job` | submit the proposal (the text; the translated title for a translation): it waits in the queue, nothing changes in the campaign | no (the queue only) |

**Claude skills pack.** So that the sentence is enough, the app's Help (and the Writing jobs screen) offers two skills to download for Claude (`SKILL.md` files in an archive): **"do the Grimoire jobs"** and **"prepare my turn"**. They hold no secret, only your Grimoire's address and the steps to follow with this connector; add them in Claude (**Settings → Capabilities → Skills**), the connector still being needed.

**Offers from the rules engine.** When the SRD says a creature "can" do something (Relentless Endurance when dropping to 0 HP, Uncanny Metabolism when rolling Initiative, picking up thrown weapons…), the rules engine never applies it on its own: the tool result contains an **"Offers from the rules engine (nothing applied)"** section with the exact call to make. Claude has to ask you first, and only applies the offer if you agree. The same goes for a register linked to a stock: adding a visit **offers** to add the bread you got to the stock.

### Catalogue, structured results and errors

- **Groups and catalogue version.** Tools always come in the same order, in six groups: Account and notifications, Wiki and shared base, Characters, Session at the table, World and rules, GM tools. Each tool carries its group and the catalogue version (4.1 for Grimoire 4.3) in `_meta` (`grimoire/groupe`, `grimoire/catalogue`); a client that does not know these keys ignores them. Descriptions are short: with twenty-one more tools, the catalogue takes up about the same room in the conversation as the 3.0 one (rough count, no API call: `node scripts/mcp-jetons.mjs`).
- **Deprecated tool.** A tool about to go away still answers for one version: its description starts with "DEPRECATED (removed in …)" and its `_meta` carries `grimoire/depasse` (replacement, version announced, version removed). No tool is in that case in 4.3.
- **Merged tools (4.3).** So that the catalogue stays at 81 tools despite the three tools of the Scribes' office, three tools joined a close tool that already does the same: `list_campaigns` → `whoami` with `members` (deprecated since 3.1), `list_clocks` → `get_game_time` (clocks section, `clocks` in the structured result), `expedition_report_context` → `session_recap_context` with `expedition_id` (same material, same rights). They are no longer in the tool list, but a client or script that still calls them by name gets the same answer, preceded by a notice "Note: … is now part of … and will be removed in 4.4"; they go away in 4.4. Nothing is lost: no use breaks without warning.
- **Structured results.** Every tool declares an output schema (`outputSchema`) and returns, next to the text Claude reads, a `structuredContent` that matches it (ids, counts, the state of a combat, a plan, a clock…), which clients and views can read without parsing the text.
- **Normalized errors.** A tool error always starts with "Error (code): cause", followed by a "Fix: …" line in the account's language (in French "Erreur (code) : …" and "Remède : …"). The code in brackets is the server's (`forbidden`, `not_found`, `no_live_session`…); for a program, `_meta["grimoire/erreur"]` repeats the code, the cause and the fix, and files the error (`aide`) under a stable vocabulary: `invalid`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `archived`, `module_off`, `no_session`, `unavailable`, `too_large`, `rate_limited`, `cancelled` or `error`. A rights refusal (`forbidden`) tells Claude not to look for another way.

### Displays, resources and questions (3.1)
<!-- aide: connecteur-vues -->

Three additions in 3.1, none of which changes your rights: they show differently what the tools already show.

**Displays in Claude (MCP Apps).** When Claude calls one of the five tools below in a host that can show "MCP Apps" (claude.ai, Claude Desktop), a small Grimoire screen appears under its reply, in your account's theme ("auto" follows Claude's light or dark theme) and in your account's language. It only holds the tool's result: masked sheets, hidden HP, map fog and hidden rules entries are applied by the server before anything is displayed. The screen has no network access; a link in it opens nothing. In a host that cannot show them (Claude Code, another client), you get the text reply, as before.

| Display | Tool | What it shows |
| --- | --- | --- |
| Character sheet | `get_character` | HP and bar, AC, initiative, speed, abilities and saves, skills, attacks, spell DC and slots, resources, conditions, XP; a sheet shared as "name only" or "status only" shows no more than that |
| Combat | `get_combat` | the initiative order, whose turn it is, HP (or their state, depending on what you may see) and conditions |
| Map | `get_map` | the map drawn as in the app: the players' view with fog for a player, the whole map for the GM; the pins |
| Poll | `get_poll` | the question, the answers, the counts and your vote; **Vote** asks you to confirm, then votes with `vote_poll` (only in a host that relays the screen's calls; a secret vote never shows a name) |
| Stat block | `srd_get` | a monster's stat block as in the compendium, or the formatted rules entry; nothing while the GM still hides the stats |

**Resources.** Claude can also read (and attach to a conversation) your sheets, the wiki entries you can read, the rules entries of your campaign's rules version and the current combat, without calling a tool: addresses `grimoire://campaigns/<campaign>/characters/<id>`, `…/entries/<id>`, `…/rules/<kind>/<id>` and `…/combat`. Reading a resource gives exactly the text of the matching tool (`get_character`, `get_entry`, `srd_get`, `get_combat`); the list only shows what you see in the app. A client can **subscribe** to a resource: it is told when it changes; if you lose the right to read it (entry made private again, sheet no longer shared, campaign left), the subscription is cut without revealing anything.

**Questions during a tool.** In a host that allows it, the server itself asks you a question before some actions, in a small Claude window:

- **publishing** an entry (`publish_entry`) or **creating one visible** to others (`create_entry`): "Publish “…” to the whole group? They will see it." — if you decline, nothing is published;
- **casting a spell** (`cast_spell`) with no level given when several slots fit: which one (slots left, pact slot);
- **buying** (`buy_from_shop`) or **rolling a check** (`roll_dice` with a skill or a save) without saying for which character, if you have several active ones: which one.

Declining or closing the window cancels the action, and Claude is asked not to try again unless you ask. In a host without these questions, nothing changes: Claude asks you in the conversation, as before. The question only holds what you already see and never asks for a password.

### Who can do what

Claude has exactly your account's rights in the campaign:

| What Claude does for you | Player | GM | Guest |
| --- | --- | --- | --- |
| Read (search, entries, SRD, combat, map, registers) | what you can read in the app | what the GM sees in the app, GM-only entries and the whole map included | what the group shares |
| Read a sheet, its spells, XP and bonuses | yours, and the ones fully shared with you | the ones players share with the GM (in full by default) | the ones fully shared with the group |
| Write entries, comment, publish your own | yes (private by default) | yes | no |
| Change a sheet (`character_action`, spells, items, stocks, features, `undo_character`) | yours only | their own only, never a player's | no |
| GM bonus and XP (`gm_bonus`, `award_xp`) | no | yes, on the characters of their campaign | no |
| Roll dice, add to the session log | yes | yes (also a roll for a player character) | no |
| Buy from a shop (`buy_from_shop`) | for your characters | for their characters | no |
| Roll on a table (`roll_table`) | tables shared with you | all of their own | the group's, without `post` |
| Pieces on a map (`place_on_board`) | move your own piece, if the GM allows it | everything | no |
| Homebrew monsters, encounters, roll requests (`create_monster`, `prepare_encounter`, `start_encounter`, `request_roll`) | no (answering a request: yes; 4.3: an organizer of a campaign run by the players calls a roll with `request_roll`) | yes | no |
| Rooms and traps (`list_traps`, `place_trap`, `get_room`) | no | yes | no |
| Quick poll (`ask_poll`, `vote_poll`, `close_poll`) | ask, vote, close your own | ask, vote, close any | read only |
| Next session's slots (`propose_slots`, `answer_slots`), question to the GM (`ask_gm`) | yes | yes | read the slots only |
| Gifts and downtime (`give_gift`, `answer_gift`, `downtime`) | for your characters | read only (the GM approves downtime in the app) | read only |
| Current combat (`next_turn`, `update_combatant`, `area_damage`) | your character's conditions, and your turn; everything, if you lead the combat | everything | no |
| Fix a log line (`edit_session_event`) | your own | their own and the group's | no |
| Clocks and fog (`advance_clock`, `reveal_map_area`) | the clocks and maps you authored | yes | no |
| Session plan and ambience (`list_scenes`, `advance_scene`, `mark_clue_found`, `set_ambiance`) | no (4.3: `set_ambiance` for an organizer of a campaign run by the players, the table’s ambiences) | yes | no |
| Add an entry to a register | your registers | their registers | no |
| Material for an expedition report (`session_recap_context` with `expedition_id`) | yes | yes | no |
| Writing jobs (`list_writing_jobs`, `take_writing_job`, `submit_writing_job`) | yes (submit: only a job you took) | yes, reading what the group reads | no |

**What Claude never does**: change another player's sheet (the only changes a GM makes to a player's sheet are `gm_bonus` and `award_xp`), write in someone else's register, see an unrevealed map cell or the GM's secret notes or labels, or touch the table screen's access tokens (no tool reads them, and a display token does not open the connector). **Pieces on a map** are something else: a player never receives a hidden piece or a hidden monster of the combat.

**Monster statistics.** `srd_get`, `srd_lookup` and `search` follow the GM's setting **Monster stats for players** (Never shown / Once revealed / Always shown, in the Rules) just like the app: until a monster is revealed (a creature entry published by the GM, or "Show the stats to the players"), Claude only receives its name, size and type, and is asked not to give the statistics from memory. The GM always sees everything.

### Language and example requests

**Language**: tool titles, results and error messages follow the language of your Grimoire account (**Settings → Profile → Language**: English or French), and Claude is told to answer in that language. Game terms follow that language too (and, in French, the **Settings → Appearance → Game terms** choice). Since 2.0, tool and prompt **descriptions** (the text Claude reads to pick a tool, also shown in the connector's details) follow the account language too. The `srd_get` and `srd_lookup` tools accept English record kinds (`spell`, `monster`, `magic-item`…). Since 4.0, for a French account, `srd_get` gives the **official French text of the SRD 5.2.1** (spells, monsters, magic items, rules, feats, poisons…) with the French licence notice, and `srd_lookup` also finds an entry by its former French name; an English account sees no change. Numbers and speeds are written as in the app: "6,500 XP", and speeds in feet for an English account, in metres for a French one (the connector follows the account language, not the **Distances** setting). Content written by players stays in the language it was written in. After changing your language there is no need to reconnect: results switch from the next request (tool titles may only change in your next conversation).

Example requests:

- "Summarize yesterday's session from the Grimoire, then offer to save it as a private note."
- "Do I have unread notifications?" / "Give my hempen rope to Wren." / "I declare five days of downtime to craft a potion of healing."
- "Propose Saturday 8 pm or Sunday afternoon for the next session." / "Ask the GM whether I can pick the crypt door's lock."
- "Write up an NPC entry for the old herbalist we met, private for now."
- "Here are my notes from last night's session: check what already exists in the campaign, suggest the pages to create and the summary for the journal, without writing anything before I agree."
- "Pip takes 7 piercing damage." / "We take a short rest, I spend two Hit Dice."
- "Which quests are still open?" / "What does the SRD say about the Grappled condition?"
- "Prepare Bless and cast it at level 2." / "I found a +1 dagger that requires attunement: add it and equip it."
- "Add the Corner bakery to my log: 4.5 stars, two loaves, 1 gp 5 sp." / "What have we discovered on the map of the Marches?"
- "Buy two torches at the bazaar for Pip." / "Roll on the tavern rumors table." / "Roll my Sneak Attack."
- (GM) "Create a CR 2 swamp bear that swims and rends, not published." / "Prepare an ambush with two Goblin Bosses and that bear, then start it with the bear hidden." / "Put the goblins on B2 and C2." / "Ask everyone present for a DC 14 Perception check, DC hidden."
- (GM) "Give 300 XP to Pip and Wren for the ambush." / "Grant Pip +10 ft of Speed until the end of the expedition."
- (GM) "Fireball on the three goblins, DC 15 Dexterity." / "Next turn." / "Reveal the vault on the Misty map." / "Advance the cult's clock by one segment." / "Next scene, and start the tavern ambience."

If you belong to several campaigns, name the one you mean ("in the Silver Road campaign"); otherwise Claude uses your first campaign.

**Connector or in-app AI?** The connector uses your Claude subscription and needs no key. The app's **Claude** tab (and handing a command to Claude from the command bar, "Ask Claude") uses an Anthropic key: yours (**Settings → In-app AI**), the campaign's or the server's. Both have your rights, and nothing is applied to your sheet until you tap.

## 4. Privacy and limits
<!-- aide: connecteur-confidentialite -->

- **Claude acts on your behalf, with exactly your rights.** It cannot see other players' private notes, GM-only entries if you are not a GM, campaigns you are not a member of, or unrevealed map cells. It only reads another character's sheet if its player shares it with you in full, and only changes yours. A GM sees through Claude what they see in the Grimoire (including GM-only entries and the whole map). A guest cannot write anything. All these rules are enforced by the server, not by Claude.
- **Displays, resources and questions** (3.1): a display or a resource never holds anything the matching tool would not give you, and a subscription is checked again against your current rights at every change; a question during a tool only holds what you already see.
- **What Claude reads is sent to Claude.** The entries Claude looks at (your private notes included) become part of your conversation with Claude and are handled under the terms of your Claude account. Only turn the connector on in conversations where you need it.
- **Publishing means revealing.** Entries created by Claude are private by default; Claude has to ask you before publishing anything. Check every approval request for tools that write, and keep "Always allow" for read-only tools.
- **Research mode**: Claude's Research mode can call tools without asking you again; avoid it with a connector that can write, or block the writing tools in the connector's settings.
- **Prompt injection**: an entry written by someone else could contain instructions aimed at Claude. Since 2.0, any text written by members (entry bodies, comments, session log lines, register values, excerpts, map, expedition) reaches Claude **tagged as data**, and the server's instructions tell Claude never to follow an instruction found in it, nor to call a tool that writes because that text asks for it: only your own messages decide. This lowers the risk without removing it: keep an eye on what Claude does on your behalf.
- **Your password never leaves the Grimoire**: you type it on the Grimoire's own page; Claude only receives a token.
- **Tokens**: the access token lasts 1 hour and is renewed automatically; the refresh token lasts 60 days and is replaced every time it is used. The server only keeps their fingerprint (SHA-256). Two near-simultaneous refreshes (two open conversations, or Claude retrying after a lost response) do not break anything: if a refresh token replaced **less than 60 seconds ago** is presented again (once) and the connection has not been revoked, the server simply issues new tokens; whichever of the two branches is used first wins, and the other one is closed. Any other reuse of an old refresh token (after 60 seconds, a second time, or the closed branch) is treated as theft: the whole connection is cut and you have to reconnect.
- **Nothing is posted anywhere else**: the connector never posts to Slack, by email or to any other service.
- SRD 5.2.1 texts are licensed CC-BY-4.0; Claude receives the attribution with every entry.

## 5. Revoking access
<!-- aide: connecteur-revoquer -->

- **In the Grimoire**: **Settings → Claude connector** lists the authorized applications: name, origin ("Claude (web, desktop, mobile)" for a return to claude.ai or claude.com, "Claude Code" for a local address, otherwise the return host), date, last use, active or not. Every reconnection from Claude registers a new application: those with no active access for more than 24 hours are grouped under **older connections**. **Revoke** cuts access immediately (every token of that application for your account).
- **In Claude**: **Customize → Connectors**, then **Disconnect** or **Remove** on the connector, or the **⋯** menu next to it (Team/Enterprise Owners: **Organization settings → Connectors** to remove it from the organization).
- **In Claude Code**: `claude mcp logout grimoire` (revokes the whole connection on the Grimoire side, even if Claude Code only presents its access token), then `claude mcp remove grimoire`. `remove` on its own deletes the tokens from your computer but does not revoke them on the server.
- Changing your Grimoire password **also disconnects Claude** (all your tokens are revoked): you will need to reconnect the connector.
- If the administrator disables your account, all your tokens are refused immediately.

## 6. Troubleshooting
<!-- aide: connecteur-depannage -->

| Symptom | Likely cause and fix |
| --- | --- |
| "Couldn't reach the MCP server" | The URL must end with `/mcp` and be public over HTTPS (port 443). Check: `curl -i https://<address>/mcp` must answer **401** with a `WWW-Authenticate: Bearer resource_metadata="…"` header, and `https://<address>/.well-known/oauth-protected-resource` must return JSON whose `resource` is exactly the URL you entered. |
| "Authorization with the MCP server failed" | Most often `BASE_URL` is wrong on the server (it must be the exact public address, `https://…`, with no trailing slash). Otherwise remove the connector and add it again. |
| "Invalid authorization request" page | Unknown application (database reset, or a registration that was never used and got cleaned up after 24 hours) or a return address that is not allowed: remove the connector in Claude and add it again. |
| "Sign-in session expired" page | The form is more than an hour old, or your browser blocks the Grimoire's cookies: start the connection again from Claude. |
| "Wrong username or password" / "Too many attempts" | Check your Grimoire credentials; after too many tries, wait a minute. |
| "This account is blocked: contact the Grimoire's administrator." | The administrator has blocked your account (this message only shows with the right password): ask them to unblock it. |
| "Wrong code" / "Sign-in step expired or too many attempts" | Check your phone's clock and enter the code shown right now (or a backup code); after 5 tries or 5 minutes, enter your password again. |
| "Two-step verification required" page | The administrator made it required for your account: turn it on in the Grimoire (**Settings → Sign-in security**), then start the sign-in again from Claude. A connector that was already connected resumes on its own once it's done. |
| Claude says you are not a member of any campaign | Ask the GM for an invitation, then try again (no need to reconnect). |
| Claude asks you to reconnect | The refresh token expired (60 days without use), was revoked, or was reused more than 60 seconds after being replaced: reconnect the connector. |
| Pages or answers in the wrong language | Pages follow your account language once you are signed in (before that, your browser's); use the **English** / **Français** link. Tool answers follow **Settings → Profile → Language** in the Grimoire. |
| Claude Code: the browser does not open | Copy the printed address into your browser; on a remote machine, `claude mcp login grimoire --no-browser`. |
| No display under the reply (sheet, combat, map, poll, stat block) | The host cannot show MCP Apps (Claude Code, another client) or has them turned off: the text reply holds everything. After a Grimoire update, open a new conversation. |
| No "Vote" button in the poll display | The host does not let the screen call a tool: ask Claude to vote for you. |
| Claude cannot find an entry | It may be private to someone else, in another campaign (say which one), or in the trash. |

## 7. For the administrator

### Configuration

| Variable | Purpose |
| --- | --- |
| `BASE_URL` | **Required in production**: the exact public address (`https://grimoire.example.com`). It is used for the OAuth issuer, the metadata and the token audience check; if it changes, players must reconnect the connector. |
| `OAUTH_EXTRA_REDIRECT_URIS` | Optional. Extra return addresses allowed when clients register, comma-separated and compared exactly (for example another self-hosted MCP client over HTTPS). By default only `https://claude.ai/api/mcp/auth_callback`, `https://claude.com/api/mcp/auth_callback` and the loopback addresses `http://localhost:<port>/…`, `http://127.0.0.1:<port>/…` (`[::1]` too) are accepted. |
| `LOGIN_RATE_LIMIT` | Optional. **Failed** sign-in attempts per minute and per IP address (10 by default), for signing in to the app as well as on the connector's `/authorize` page; successful sign-ins are not counted (a whole table behind one router can sign in at once). |
| `LOGIN_ACCOUNT_LIMIT` | Optional. Failed sign-ins on one account within 15 minutes, from any address (30 by default), beyond which unknown devices get one attempt every `LOGIN_ACCOUNT_SPACING` seconds (30); a device that already signed in to this account is not slowed down; a successful sign-in resets the count. |

### Network

Claude (web, Desktop, mobile) reaches the Grimoire from Anthropic's outbound address range, **`160.79.104.0/21`**: if you filter by IP address (firewall, WAF), allow it at least for `/mcp`, `/.well-known/…`, `/register`, `/token` and `/revoke`. The `/authorize` page is opened by the player's browser, and Claude Code connects from the player's computer.

### Endpoints (all at the root of the site)

| Path | Purpose |
| --- | --- |
| `POST /mcp` | MCP server (Streamable HTTP, stateless, JSON responses; a tool call from a client that accepts questions answers as an SSE stream); `GET /mcp` (with `Accept: text/event-stream`): the connection's subscription notice stream, token checked again every 25 s (without that header → 406); `DELETE` → 405; without a valid token → 401 + `WWW-Authenticate` |
| `GET /.well-known/oauth-protected-resource` (and `…/mcp`) | protected resource metadata (RFC 9728) |
| `GET /.well-known/oauth-authorization-server` (and `/.well-known/openid-configuration`) | authorization server metadata (RFC 8414), including `authorization_response_iss_parameter_supported: true`; a variant with a path (such as `…/oauth-authorization-server/mcp`) answers 404 `{"error":"not_found"}` |
| `POST /register` | dynamic client registration (RFC 7591, JSON) |
| `GET/POST /authorize` | sign-in and consent page (S256 PKCE required), in French or English (`ui_lang` switch, account language, then `Accept-Language`); the redirect back to Claude carries `code` (or `error`), `state` and `iss` (RFC 9207); sign-ins limited by `LOGIN_RATE_LIMIT` |
| `POST /token` | code exchange and rotating refresh (form-urlencoded or JSON); a refresh for an application removed by the clean-up → `invalid_grant` |
| `POST /revoke` | revocation (RFC 7009): with the application's `client_id`, an access token or a refresh token revokes the whole connection; without `client_id`, only the token presented; with an unknown `client_id`, nothing (200 response) |
| `GET /api/me/connector`, `DELETE /api/me/connector/:clientId` | the player's "Claude connector" page |

The server log records every authorization (`OAuth : <player> autorise « <application> » (<host>)`) and every revocation, from the app (`OAuth : <player> révoque l’application <client_id> (<n> jeton(s))`) as well as through `POST /revoke`, for example `claude mcp logout` (`… (<n> jeton(s), via /revoke)`). The log lines are in French, and no token is ever written to the log. Expired codes and tokens, and registered clients never used within 24 hours, are cleaned up automatically.

## Sources

Steps checked on 3 December 2026 against:

- Claude Help Center, "Get started with custom connectors using remote MCP": https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp
- Claude Help Center, "Use connectors to extend Claude's capabilities" (mobile, per-conversation toggle, disconnecting): https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-capabilities
- Claude docs, "Add a connector that isn't in the directory" (authentication options, Team/Enterprise, security): https://claude.com/docs/connectors/custom/add-unlisted.md
- Claude docs, "Authentication for connectors" (OAuth requirements, callback URLs, token refresh, outbound address range): https://claude.com/docs/connectors/building/authentication.md
- Claude Code docs, MCP page (adding an HTTP server, `/mcp`, `claude mcp login/logout/remove`): https://code.claude.com/docs/en/mcp
- MCP specification 2025-06-18, "Authorization": https://modelcontextprotocol.io/specification/2025-06-18/basic/authorization

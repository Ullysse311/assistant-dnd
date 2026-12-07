# GM guide — Grimoire de la Guilde

For whoever runs the game (ideally on a computer) and for the server administrator. In the app: **More → Help** (this guide only shows there for the GM and the administrator; see § 10). Players have their own guide (`PLAYER_GUIDE.en.md`); the Claude connector has its own too (`CONNECTOR_CLAUDE.en.md`).

> *Version française : `GUIDE_MJ.md`.*

**You stay in charge of the rules.** The app only automates what SRD 5.2.1 describes without conditions; anything that depends on you (XP, bonuses, homebrew items, reveals) is **entered by you** or **suggested** to the players, never applied silently. You write on a player's sheet in only two ways: the **GM bonus** and **XP**, both always signed and notified.

## 1. Your GM space
<!-- aide: ecran-mj preparation generateurs settings/campagne -->

A sixth space, **GM**, appears for you: **GM screen**, **Prep**, **Encounters**, **Generators**. On a phone it takes the place of **More** in the bottom bar (More moves to the **☰** menu).

**The GM screen** brings together:

- **Initiative**: the current combat, hidden creatures included (marked "Hidden").
- **Characters**: **tonight's party**, grouped by player. In order, that is: the attendees of the game night in progress, otherwise the characters you chose (**Choose**, and back with **Automatic**), otherwise each player's active character. The same party is used for the encounter budget. Other active characters are folded underneath. A character's **⋯** button opens its **GM view**: HP, AC, passive Perception and Insight, XP, and **GM bonuses** (§ 4); it also leads to their **Chronicle** and, when the player shares the whole sheet with you, to their **Printable full sheet** (2.8). The **XP** and **XP log** buttons (or **Milestone** with milestones) are at the top.
- **Tools**: **Timer** (quick durations from 1 to 30 minutes, or a typed duration such as "2:30", "90 s" or "1 h 30" with an optional reason; **Pause**, **1 min** more, **Reset**). It keeps running if you change screens or reload the page, and at the end a message shows and the bell rings, even with sounds off, unless you untick **Ring at the end**. **Coins**: enter a pile of coins to see the total, the fewest coins, the value in a single coin, the split between tonight's characters (the number can be changed, with the remainder) and the weight (50 coins = 1 lb). **Counters**: your private counters (guards alerted, turns before the collapse…), with − / +, reset to the starting value and delete (undoable); they are the same as in **Goals → Counters**. **Clocks**: clocks of 4, 6 or 8 segments for what moves behind the scenes (a ritual, a faction, a storm), filled or emptied one segment at a time with − / +. They are private to GMs; the eye shows one to the table (a "Clocks" card on everyone's home screen and Game night mode) or hides it, and the bin deletes it (undoable). Below, **Schedule an event**: a text ("The caravan reaches Mistport") and a moment in game time, a date in the campaign calendar or a day of the counter, with an optional time. When you advance time up to that point, a message and the bell warn you (and the other GMs who can see it, with a notification outside game night), and the event moves to **Past**; if you go back in time, it becomes upcoming again. These events are reminders private to GMs: you also find them in **Goals → Reminders** with their game date.
- **To the GM** (the players' questions), **Ready to reveal** (**Reveal**), **Ready encounters**, **Prep** (next session, your notes and those the other GMs share, with their author; **Upcoming outings** with who runs them, filter **All / My outings**, § 8), **Table screen** (§ 6) and the compendium.
- **Previews**: hover (computer) or press and hold (phone) a monster in an encounter, the combat or the bestiary, a compendium result or a condition: the essentials appear (a monster's AC, HP and speed; a spell's level, casting time, range and duration; a condition's effects), with **Open entry** and a pin to keep it open; Esc closes it. In combat, clicking a monster's name opens its entry in a sheet without leaving the screen. Players get the same previews on their items, spells, features and conditions, but never for an entry you have hidden (no request is made) nor for the monsters in combat (the server does not tell them which monster it is), and stats follow your setting (never, after reveal, always).

**Generators**: NPC names, taverns, rumors and trinkets (original tables, or **With Claude**), and **Treasure by CR**: pick the challenge rating (CR 0–4, 5–10, 11–16, 17+) and **Individual** (a purse) or **Hoard** (coins, gems, art objects and magic items), then **Roll treasure**. Magic items come from the campaign rules version and your published homebrew content; each one opens its compendium entry. **Add to loot** creates a loot visible to you only: share it from **Loot** when the party finds it.

**Merchant** (Generators): pick the **size of the place** (hamlet, village, town, city, metropolis), the **shop** (general store, smithy and armoury, alchemist, arcane shop) and the **prices** (cheap, fair, dear), then **Roll a shop**. The roll draws equipment, magic items and spell scrolls from the campaign rules version (your published homebrew included), with their prices: the bigger the place, the pricier the mundane items can be and the more magic items there are (nothing above "common" in a hamlet or a village). Remove what you don't want with its cross, then **Save the shop**: it is private. In **Loot → Merchants**, its badge opens it to the table; an item's pencil changes its price or stock (empty: unlimited), its cross removes it, and each line shows what was sold and to whom. **Close for good** sends it to the trash (undoable). Only the GM opens a shop; players buy at the listed price, never their own.

**My tables** (Generators): your own random tables, visible to you only. **New table**, then one line per result: "1-3 | A patrol of 2d4 guards" sets a range (without numbers, every line has the same chance), dice written in a result are rolled when you roll, and "[[Weather]]" also rolls on your "Weather" table. **Roll** shows the roll and the result; during a game night, **Post to the shared log** shows it to the table, and **Keep as a private page** saves it to your pages. **Export** and **Import** move your tables from one campaign to another (JSON file).

**Settings → Campaign** (visible to the GM only):

- **Game settings**: **Character advancement** (**Experience Points** or **Milestones**) and **Monster stats for players** (**Never shown**, **Once revealed** — the default —, **Always shown**). "Revealed" means: the monster is linked to a creature page you shared with the group, or marked "Show the stats to the players". The same rule applies in Rules, search, the bestiary and for Claude; you always see everything.
- **Members and roles**, **Invitations** (role, duration, **Create the link**), **Campaign Slack and AI** (only when their modules are on), **In-game date**, **In-game calendar**.
- **Show QR code** (2.8): under the invitation link you have just created. A large black-on-white QR code fills the screen (readable from a phone 1 or 2 m away), with the link in plain text, the role and the expiry date; **Full screen** hides the browser too. The new player scans it with their phone camera, creates their account, then their character in the four-step welcome. **On the table screen** shows it there in large size (15 minutes at most; **Remove from the table screen** takes it off, and it disappears on its own as soon as the link is used, revoked or expires). The table screen never shows a QR code without this gesture, and the link is only kept in the server's memory, never in the database. An invitation works **only once** (there is no multi-use invitation): create one per new person. The button only exists on the invitation you have just created: afterwards the Grimoire only keeps a fingerprint of the link.
- **Send this link by email** (2.7, only if the administrator has set up email): under the invitation link you have just created, the address of the person invited and an optional note. The email goes out with the link, in the campaign's language; the address is only used for this email, the Grimoire does not keep it.
- **Message to the table** (2.7): a short banner at the top of the app for the members of this campaign only ("Session cancelled on Thursday"), level **Information** or **Alert**, **End (optional)** up to 30 days ahead. They get it straight away; each of them can close it for themselves. A new message replaces the old one; **Remove** takes it down for everyone. Nothing for an archived campaign.
- **Campaign storage and AI** and **Campaign lifecycle** (at the bottom): see "Your campaign from start to finish" below.
- Optional tools (expeditions, tithe, loot, quotes, Slack…) and the campaign's words are set in **Settings → Modules** (below).

A wiki page or quest you create starts with GM visibility by default: share it with the group when the table discovers it.

### Customizing the GM screen and suggesting views
<!-- aide: vues-mj -->

The **GM screen** is arranged like your Home (see "Customizing your interface" in the player guide): **Customize** at the top of the screen, then for each panel the handle (drag, or arrow keys), **↑ / ↓**, the size (S, M, L), **Fold** and the **eye** to hide it (a hidden panel is neither shown nor loaded; **Add a panel** brings it back). **Grid** or **Columns**, several views ("Combat" with initiative and characters in large, "Prep" with encounters and notes…), tabs to switch between them, a starting view, **Export / Import**, **Restore default**. The **"Default"** view is the screen you know: every panel, three columns on a computer, one on a phone.

**Suggesting a view to the players**: on your **Home**, arrange a view the way you recommend it (for instance "Combat": character, dice, initiative, conditions), then **Customize → Suggest to the group**, a name and an optional note. Each player sees it in **My views** and among the templates, and copies it if they want: it is then their view, to change freely. You never read or change the players' views. **My views → My views suggested to the group** lists your suggestions (at most 8); **Remove** takes one off the list without touching copies already made.

### Your campaign from start to finish: create, archive, clone, hand over, export
<!-- aide: cycle-campagne -->

**Creating your campaign** (2.6): if the administrator gave you the right to create campaigns (§ 9, "Self-service GMs, quotas and campaigns on this server"), the **Create my campaign** button appears on the campaigns screen (the **☰** menu → **Switch campaign**). A name, the language of shared content, and the campaign opens on **Settings → Campaign**: you are its GM. Then pick the rules version (**Game settings**) and invite your table (**Invitations**). The right sets how many **active** campaigns you can run at once: an archived campaign no longer counts. At the limit, the button is replaced by the reason ("Limit reached: 1 active campaign(s) out of 1…").

**Campaign storage and AI** (Settings → Campaign, at the bottom): what the campaign uses, with the limits set by the administrator.

- **Uploaded files**: the space taken by the maps, portraits and documents uploaded to the campaign.
- **AI requests**: requests to Claude paid for by the campaign's key or the server's, per day or per month (campaign date). Requests a player makes with their own Anthropic key don't count. "Closed" means AI paid for by the campaign or the server is not open: everyone uses their own key.
- The bar turns to **Almost full** at 80% and **Full** at the limit. Beyond it, the server refuses with the figures: "Campaign storage full: 198.4 MB used out of 200 MB. Delete files or ask the administrator for more storage.", or "Campaign AI quota reached: 300 requests out of 300 this month…". Nothing that already exists is touched.

**Campaign AI usage** (2.8, **Settings → In-app AI → Campaign usage**, GM only): requests paid for by the campaign's key or the server's, **per member and per month** (last six months), with their **estimated cost** in dollars (tokens × the price table set by the administrator: a guide, not an invoice), and who pays ("Paid for by the campaign key" or "the server key"). What a player pays with their own key never shows up, and the text of questions is never kept. **Monthly cap**: **Requests per month** and/or **Estimated cost per month (dollars)**; empty: no cap, 0: shared AI closed this month. Beyond it, the request is refused with the figures ("Campaign monthly AI cap reached: 50 requests out of 50 this month…") and nothing is sent to Anthropic; everyone can still use their own key. The administrator's cap (Campaigns on this server) adds to yours: the lowest wins.

**Campaign lifecycle** (Settings → Campaign, at the very bottom). Every action is written to the administration log.

- **Clone as a template**: a new campaign that copies the settings, the rules version, the homebrew content, your GM tools (random tables, lists, traps, shops, prepared encounters) and the **skeleton of the wiki** (NPCs, places, factions, items, creatures, quests and maps published or prepared by a GM), with the files they refer to. It copies no characters, sessions, combats, rolls or private notes, and none of the game's progress (in-game date, passing time, board tokens, region routes, dungeon state). You are its GM and nobody else is invited. It takes the right to create campaigns, and the clone counts towards your limit; it gets your right's quotas. Handy to replay a scenario with another table.
- **Hand the campaign over**: pick another member, who becomes GM and gets a notification. Leave **I stay GM** ticked to run it together; unticked, you become a player and no longer see what is reserved for the GM (a confirmation reminds you). Your open table screens are then cut off.
- **Export to another server**: a `.tar.gz` archive of the whole campaign (data and files) that the administrator of another Grimoire imports (§ 9). Your password is asked again. What the table or the GMs can see always goes (published pages, GM-only pages, public or "to the GM" rolls, combats, homebrew content, XP). What is **private to a member** (private notes or notes shared with a few people, characters, private rolls, private files, lines and veils, display preferences) only goes with **their consent**, given in **Settings → Privacy and sharing → Campaign export**. The block lists who has consented and who hasn't; you only see names, never content. Exporting counts as your own consent. Never included: email addresses, passwords, the campaign's keys and webhook, invitations, table screens, notifications, the activity feed, version history. The archive holds the players' content: keep it somewhere safe.
- **Archive the campaign**: for a finished campaign. It becomes **read-only for everyone**: nothing can be written any more (pages, sheets, dice, combats, files, AI, invitations), no notifications or reminders, and it leaves the list of active campaigns (filed under **Archived campaigns**). Everything stays readable, and it can still be exported and cloned. An **Archived campaign** banner shows on every screen, with **Unarchive…** for the GM. The campaign settings can't be saved while it is archived; each member keeps their display settings and can leave the campaign. The Claude connector reads it but no longer writes to it. **Unarchive** (GM or administrator) makes it active again, within the active-campaign limit of the person who created it.

### Campaign modules and vocabulary
<!-- aide: settings/modules -->

**Settings → Modules** (visible to the GM only, 2.6): keep the tools your table needs and put the others away. With no setting, everything is on: an existing campaign sees no change until you touch it.

- **Presets**: **Classic campaign** turns off the West Marches tools (expeditions, expedition fairness, availability, living region map, downtime, guild tithe); **West Marches** turns them back on without touching the others; **Everything** turns everything back on. A confirmation says what goes off and what comes back; **Undo** (in the message or Ctrl+Z) reverts it.
- **One checkbox per module**, saved at once (and undoable): the West Marches tools, then **Loot and treasure** (with **Merchant** and the tithe), **Registers and collections**, **Pantheon, achievements and coats of arms**, **Campaign book**, **Character chronicles** (2.8), **Quotes**, **Rumors**, **Claude in the app** (the in-app AI assistant; each member's Claude connector is not affected) and **Slack**. A "child" module (expedition fairness, tithe, merchant) is greyed out while its parent is off; it keeps its own choice for the day the parent comes back.
- **A module that is off disappears for everyone, you included**: its screens leave the navigation and the menu, its modules leave the home screens and the catalogue, and the buttons leading to it go away (creating loot from the log or the treasure, saving a rolled rumour, expedition fairness, region map, **Merchants** tab, tithe rate, campaign Slack and AI key, tutorial steps). Its reminders and notifications stop, and the server refuses it (writes and reads, Claude connector included) with a message that says where to turn it back on. An old address shows "Module turned off in this campaign"; you get **Turn back on** there and a link to these settings.
- **Nothing is deleted**: the data of a module that is off stays in the database and comes back as it was when you turn the module on again.
- **Character chronicles** (2.8): each character's life on a timeline, written automatically from what is published to the group (sessions, outings, fights, drops to 0 HP, levels, magic items, XP, distinctions, downtime…) and enriched by their player (hand-written lines, captions, hidden lines; only they write it). You read it the way you read their sheet: all of it if the player shares the whole sheet with you, otherwise only what the table already knows; never a private note, not even one of your GM notes. It opens from the character's sheet, the Pantheon or its GM view (GM screen); it can be printed, and the campaign book includes it as an appendix ("Character chronicles"). Turned off, it disappears everywhere (screen, sheet section, appendix, box of the printable sheet).
- Without expeditions, the **Marches** space is called **World** (it keeps the map and whatever is still on).
- **Vocabulary**: your campaign's words, in French and English (everyone sees the app in their own language; an empty field keeps the app's word). **Name of the guild or company** (otherwise the guild name from **Settings → Campaign**), **word for "tithe"** ("tax" gives "Tax for HAAG (%)"), **title for expeditions** ("Outings", "Sessions": screen, tab and home module) and **name of the "Marches" space**. **Back to the app's words** clears the whole vocabulary.

## 2. Game night and gestures to the phones
<!-- aide: session voyage -->

1. **Tonight → Session → Start the session**: the whole table is notified. Players tap **I'm here** and switch to game night mode on their phones.
2. Your dashboard starts with a **GM gestures** card (**Break** and **Roll initiative** are also on **Session**, and **Roll initiative** on **Combat**):
   - **Roll initiative**: each player whose character is not in the combat yet gets a "Roll initiative!" banner with **Roll**, **I rolled…** (real dice) and **Later**. The combat is created if there is none. At most one push notification every 30 seconds.
   - **Break** / **Resume**: phones show "Break"; non-urgent notifications held back during play are then shown to the players.
   - **Ask for a roll** (**Roll requests** panel of the GM screen, and your **Game night** view): tap a common roll (Perception, Stealth, Insight, Investigation, Dexterity save…) or **Ask for a roll** to pick from every skill, saving throw and ability check. Tonight's party is ticked (untick or add anyone), then **DC** (optional; **Show the DC to players** ticks itself when you type it, untick it to keep it secret), **Advantage** or **Disadvantage**, **Secret** (only you see the results; the roll goes neither to the table's history nor to the table screen) and a **note** ("a noise behind the door"). Each player asked gets a **The GM asks for: …** banner and rolls in one tap (or **I rolled…** with real dice): the Grimoire works the roll out from their sheet (bonuses, exhaustion, conditions, Halfling Luck), not from what the phone sends. You see the answers come in (total, die, success or failure if you set a DC); **Roll for…** (d20 icon) rolls for an absent player; **Close** ends the request (results stay for two hours). A public roll also shows on the table screen.
   - **Who notices?** (same panel): type a DC and the Grimoire compares the passive Perception of tonight's party, from what each player shows you of their sheet; nothing is sent to the players. A hidden sheet or light tracking gets no made-up value: **Ask hidden sheets for a Perception roll** prepares the request.
   - **Quick poll** (2.8, "The bridge or the forest?"): **Poll** at the top of Game night mode, on the "A game is on" card of the home screen, or in the **Roll requests** panel of the GM screen; a player can ask one too (not a guest). One question, 2 to 6 answers (**Yes / No** in one tap), a **Duration** (30 s, 1 min, 2 min, or **By hand**: open until its author or you close it, two hours at most) and the **Voting**: **Secret** (the default: nobody sees who voted for what, not even you) or **Show of hands** (everyone sees the names). Each member votes with one tap: large answers at the top of Game night mode, the home screen and your screen, and a **Poll** banner elsewhere in the campaign until they have voted; they can change their mind until the end. Results come in live; the table screen shows the question, the countdown and the bars, then the result for two minutes. **Close the poll** (its author or you) stops it early; **Remove** takes it off the feed and the table screen. Only one open poll at a time per game night; any still open close with the game night. The closed poll stays in the session feed with its result. A guest sees the poll without voting. Claude can also ask a poll, vote or close it (connector, when the player asks it to).
   - **Game night mode**: your game night view, with the attendees and their characters (health in words, conditions).
   - **X-card**: every player has an **X-card** button at the top of their Session mode. When they tap it, an **X-card** banner shows up for you everywhere in the campaign (and a notification on your phone), without saying who. Change direction, cut the scene or take a break without asking why, then tap **Got it**. If the player asked for a break, the session (and the table screen) goes on a break: **Resume** as usual.
   - **Table safety** (**Settings → Table safety**): the no-names summary of the lines (never in play) and veils (off-screen) the members have noted, to read before preparing a session; and the **end-of-session check-ins**: after each session, the players who were there say anonymously how it went for them (good, mixed, uneasy, a comment); you see the totals and the comments, shuffled, from two answers on.
3. The **shared log** receives what everyone posts; a line can stay GM-only or private.
4. **Time and weather** (**Tonight → Travel**, and on the GM screen): **Start the clock** (time of day, the region's climate), then let time pass: **+10 min**, **+1 h**, **Short rest**, **Long rest**, **Advance by…** or **Set the time**. Light outdoors follows the hour (bright light by day, dim at dawn and dusk, darkness at night). Pick a **climate** (polar, cold, temperate, mountain, arid, tropical): the day's weather (temperature, sky, precipitation, wind) is rolled on each new day, following on from the day before, and points to the rules involved (Extreme Cold, Strong Wind…); the **season** follows the calendar date, or the one you set. **Running durations**: **Torch**, **Candle** (1 h), **Lamp**, **Lantern** (6 h of oil), **Spell** (picked from the rules version, with its duration and concentration) or **Other**; as time passes, whatever ends is announced and removed, and an open flame exposed to pouring rain or strong wind is flagged. Advancing the calendar by a day also moves the clock. The whole table sees the card (and a player finds **Eat a ration** there).
5. **End the session**: a summary (by Claude or from a template), checked before it is shared; posting to Slack always shows the exact text and asks for confirmation.
6. **Session recap** (**Session recap** button on **Session** during play and at the end, **Prepare the session recap** on the home screen after the session, or **Company → Session recaps**): the Grimoire works out what happened at the table, **as the group saw it**: play time (breaks removed) and time passed in the world (in-game clock and date), public rolls (natural 20s and 1s, d20 average, highest total, damage dealt), fights (rounds, creatures defeated, never a hidden creature), the party (damage taken, HP restored by healing, drops to 0 HP, Death Saving Throws), shared loot, XP awarded, quests that moved, quotes. Fun **awards** salute everyone ("Thunderclap" for the biggest hit, "Starfavoured", "Living Rampart", "In Good Hands", "Trickster Dice"… never a "worst" anything). Nothing private goes in: private or GM-only rolls, your own rolls, private notes, hidden NPCs or creatures, characters shared "name only"; a player's dice details only appear if they share their dice statistics (otherwise their rolls only count in the table totals).
   - **Adjust**: the eye at the end of each line (and each award) **removes** it; it stays greyed out for you, **Put everything back** undoes it. **Recalculate** picks up the latest rolls.
   - **Show on the table screen**: the "Session recap" page (big numbers and awards) takes over the table screen until you take it off or a new session starts. Removed lines never go there.
   - **Publish to the journal**: a note shared with the group (links to the quests and loot it mentions), editable afterwards like any note; players are notified and read it from **Session → Previously…** or **Session recaps**. Removing or restoring a line afterwards also updates the journal, unless you edited the text by hand (it is then kept, only the figures follow). Before it is published, players see nothing.
   - **Statistics** (tab of **Session recaps**): every session of the campaign as tiles and charts (rolls, d20 average against the expected 10.5, damage, creatures defeated, gold, play time; **See the figures** under each chart), and one card per player.

### Scene-by-scene session plan (2.9)
<!-- aide: scenes -->

**GM → Scenes** (after **Prep**): plan a game night scene by scene, then run it from the GM screen. Whatever is left to place, and whatever was not played, carries over to the next game night. Players, guests and the table screen never see any of it. Only what you send yourself goes out: a revealed handout, an entry shown on the screen, a published clue.

- **Plan a game night**: **New plan**, or **Prepare the plan** under "Upcoming game nights without a plan". Fill in:
  - a title;
  - the **Game night**: one planned from availability, or the one in progress;
  - the **Outing**, for an expedition;
  - who can see it: **Only me** (the default) or **Every GM**. With **Every GM**, the campaign's other GMs read the plan, edit it and run it. Only you change this setting or delete the plan.
- **Add a scene**: a title, then any of these:
  - **Goal or hook**, **Place**, **NPCs**;
  - **Prepared encounters**, **Handouts to reveal**, **Clues to place**;
  - **Planned length** and **GM notes** (never shown).

  Entries are linked, not copied: type a name and pick it from the list. A clue that does not exist yet is created for the GMs. An entry linked by another GM that you cannot read shows as "Entry not available".
- **Change the order**: drag a scene's handle, or use **Move up** and **Move down**. With the keyboard: up and down arrows on the handle. **Undo** reverses each move.
- **Clues to place** (tab): the clues not yet published to the group, across the whole campaign, sorted into "Not placed yet", "Placed" and "Found, not published yet". **Place…** ticks the scenes where the clue may show up (several are allowed), or files it under "no set scene" in a plan.

**During the game night**, the **Current scene** panel of the GM screen shows the scene being played. On a phone, it is the **Tonight** tab of Scenes. It shows:
- the time spent, against the planned length;
- the scene's entries, with one-tap actions:
  - **Launch** a prepared encounter;
  - **Reveal** a handout;
  - **Found?** on a clue: nothing is published on its own, a **Publish to the group** button offers it;
  - **On the table screen**, for a place or an NPC.

To move on:
- **Next scene** marks the scene as played and starts the next one.
- **Skip** sets it aside.
- **Undo** reverses either one.

The plan attaches itself to the game night in progress when you start its first scene. If no plan is attached, **Play this plan tonight** picks yours.

**On the table screen**, a place or an NPC is shown with its name, its published portrait and its description, but only if it is published to the group. If it is not published yet, **Publish and show** does both in one go (the table will be able to read its entry). The screen shows one entry at a time. **Remove** takes it down. Between a revealed handout and a shown entry, the most recent one is displayed.

**After the game night**, if some scenes were not played, Scenes and the panel offer **Carry over**:
- tick the scenes to carry over;
- they go to the top of **A new plan** ("… (continued)") or of **An existing plan**;
- clues neither found nor published go with them;
- the original plan is closed (**Reopen plan** if needed).

The **Session recap** also shows the GMs, and only them, the scenes played, the time spent, the clues found and what comes next.

**Several GMs**:
- An **Every GM** plan is edited and run together. If another GM changed it in the meantime, your change is refused, the plan reloads and you make your change again.
- During their period, the **guest GM** of an outing sees and runs the plans attached to that outing (shared ones, or their own). They cannot send an entry to the table screen.
- On an expedition card, **Session plan** opens the outing's plans.

The **Scene-by-scene session plan** module is turned off in **Settings → Modules**.

## 3. Combat
<!-- aide: combat rencontres -->

**Prepare**: **GM → Encounters → New encounter** (a prepared encounter is private: only you can see it). Search SRD monsters (CR, XP, HP, AC) or create a homebrew creature; tonight's party budget is shown (low, moderate, high, per the SRD). Tick "All creatures hidden from players at first", or **Hidden** on a single line. **Launch**: the creatures enter the shared combat, with initiative rolled automatically.

**Random encounter** (GM → Encounters): pick the **terrain** (forest, swamp, urban, dungeon…, or **Any terrain**) and the **difficulty**; the Grimoire rolls a lone creature, a pack or a leader and followers that fits the party budget, from the campaign rules version's monsters and your homebrew content. **Roll again** draws another; **Prepare this encounter** opens the encounter builder pre-filled, ready to adjust before saving. Terrains are worked out by the Grimoire from each creature's name, type and movement.

**Printable stat blocks**: on an encounter, the printer button prints its creatures' stat blocks on A4 ("× 3" for a group; a custom creature gets a mini block with AC, HP, XP). On a monster's entry in **Rules** (campaign rules version or homebrew), **Print** prints its block alone. **One column** or **Two columns** (two by default for a long block or several creatures). Players only print the blocks your "Monster stats for players" setting lets them see; encounters stay yours. Players also have their spell cards and quick reference (player guide, "Printable sheets").

**Without preparation**: **Tonight → Combat → Start combat**, then **Add monsters** (SRD search, **Custom creature**, **How many**, the **Hidden from players** box) and, if needed, **Add a character**.

**During the combat**:

- **Next** / **Previous** move through the turns; a defeated monster (0 HP) is skipped.
- On each combatant: **Damage / healing**, **Conditions**, **Reveal** / **Hide**. A hidden creature appears to players neither in the order nor as the current turn.
- **Condition duration** (creatures only): in **Conditions**, the **Durations** part gives each condition a **Duration…** button: a number of **Rounds**, then **Ends** "at the end of the turn of…" or "at the start of the turn of…" a given combatant (by default: 1 round, end of the creature's turn; 1 minute = 10 rounds). The condition's chip shows what is left ("⏳ 1 round"). When the duration is over, a **Duration over** banner offers **Remove the condition** or **Keep it**: the condition is never removed on its own (a saving throw can end it early, another effect can extend it). Going back with **Previous** does not upset the count. Players and the table screen only see the condition, not its duration. A character's effects live on their sheet.
- Players only see a monster's HP as "Defeated", unless you tick **Show its HP to players**.
- **Monster tracking**: under a creature taken from a stat block (rules version or homebrew), the Grimoire keeps what the block announces. **Legendary actions**: one chip per action, with its cost ("×2"); the pips refill at the start of the creature's turn, **+** gives one back. **Legendary resistances**: **Use**, **+** to correct. **Recharge** ("Fire Breath · ready"): tap the chip when the creature uses it; at the start of its turn the Grimoire rolls the d6 and tells you in the log whether it comes back. **Uses per day** ("Fireball 1/1", spell slots of 2014 stat blocks): a tap spends one, a tap on a spent use restores it all. **Concentration…**: pick the spell (or type another); when the creature takes damage, the Grimoire rolls its Constitution save (DC 10 or half the damage) and writes it in the log; if it fails while a legendary resistance is left, it asks you **Legendary resistance** or **Lose concentration**. At 0 HP it ends. **In its lair**: 4 actions and resistances instead of 3 when the block says so; if a homebrew creature's text describes lair actions on initiative count 20, a reminder lands in the log each round at that point (unless you put a "Lair" combatant in the order). **New day** restores everything. All of this stays between you and the leader who added the creature: players and the table screen see none of it.
- **Area damage**: the **Area** button at the top of the combat, or from a shared template on the game board (**Area** and the number of combatants under it), or the flame button next to a breath in a creature's tracking (save, DC and dice read from its stat block). Pick the targets, the saving throw and its DC, the damage dice (or your real dice total) and its type. The Grimoire rolls **one damage roll** and each creature's save (bonus read from its stat block; "?": no stat block, +0 to check), applies half on a success, then immunity, resistance and vulnerability. Before **Apply damage**, you can flip a success to a failure (or back), use a **legendary resistance** or remove a target. Characters get the save as a roll request (DC shown); each player then takes the damage on their sheet, and the card shows you who took what.
- **Initiative ties**: you decide (SRD). Arrows next to tied combatants move one before or after the other.
- Characters' HP and conditions come from their sheets: you see them change live, and each player keeps their own. The AC shown is the one the sheet computes (armor, bonuses, GM bonuses).
- **Characters' creatures** (familiar, steed, animated undead, other creature on the sheet): the player brings them in from **My turn** (initiative rolled; the steed takes its rider's). They act as allies controlled by their player, who ends their turn; you keep control (**Next**, initiative, removal). Their HP, AC and conditions come from the character's sheet, the single source of truth: **Damage / healing** and **Conditions** on their row write to the sheet (and show in its history), and so does area damage. A creature at 0 HP or dismissed is skipped; it can't be hidden. A Wild Shape form doesn't join the combat: the druid wears it, with the beast's AC. On a player's sheet you can change their creatures' HP and conditions, nothing else; the player's undo doesn't erase your changes.

**End the combat** opens the **Combat summary**: rounds, **Damage dealt (HP lost)** ("31 (40 rolled)": damage beyond a creature's remaining HP is shown in brackets), creatures defeated and **Total: N XP** (the XP from the SRD stat blocks, for information: you decide what to award). **Award XP** opens the sheet from § 4 with that total suggested. Each player also gets their own summary, where recovering ammunition is offered to them.

The summary can be opened again later: **Last combat summary** on the GM screen, or the **Ended combats** card (the last 5, with a **Summary** button) in **Tonight → Combat** when no combat is running.

## 4. XP, milestones and GM bonuses
<!-- aide: xp -->

### Awarding XP

With **Character advancement: Experience Points**, each player sees their total, their bar to the next level and "level up available" at the SRD threshold. A sheet that had no XP counts as the threshold of its level (2,700 XP at level 4).

**XP** (GM screen, or **Award XP** in the combat summary) opens **Award XP**:

1. **XP for each**: a shared amount, which you can then change character by character.
2. **Characters**: after a combat, those who fought in it are ticked; otherwise tonight's party. The others are folded away.
3. After a combat, the line "Defeated creatures (…): N XP in total" offers **N each** or **Share N** (split between the ticked characters). The SRD sets no split: you choose. If that combat's XP was already awarded, an "Already awarded on …" warning says so.
4. **Reason**, **Game night**, then **Award**.

Each player is notified in their own language ("level up available" once they reach the threshold); the line appears, signed, in their XP log. The message offers **Undo**. **XP log** lists awards by batch, with **Remove** for a mistake (the player is told), plus the section "XP entered by the players themselves". A player can neither remove nor imitate XP you awarded.

### Milestones
<!-- aide: jalons -->

With **Milestones**, players have no XP bar. **Milestone** → **Announce a level up**: tick the players, add a reason, **Tell the players**. Nothing is written on the sheets: each player runs their own guided level up.

### GM bonuses
<!-- aide: bonus -->

On the GM screen, a character's **⋯** → **GM bonuses**: **Applies to** (sheet values, speeds, saving throws, skills, passive scores), **Value**, **Label**, **Note**, then **Grant**. The player is notified and sees the bonus, signed ("Granted by …"), in their breakdown; they can neither change nor erase it, not even with Undo. Only you remove it (with the remove button, after confirming). This also works on a sheet shared as "status only": you manage your bonuses without seeing the sheet.

## 5. Maps
<!-- aide: carte -->

**Marches → Map → New map**: a title, **Map background** (**Picture**, **Parchment**, **Dungeon**, **Cave**, **Region**), **Grid** (None, Squares, Hexes; for a picture or a parchment), **Palette** (Underground or Outdoors, for a gridded parchment), **Fog of discovery** (ticked by default), **Visibility**, then **Create map**. **Every kind of map comes in squares or hexes**: a dungeon on hexes, a region on squares, a gridded parchment of either shape.

**Generator** (Dungeon, Cave, Region): **Cells** (Squares or Hexes: a region starts on hexes, a dungeon or a cave on squares), **Size** (Small, Medium, Large), **Density** (Sparse, Normal, Dense), **Seed** (**New seed** draws another one; the same seed and settings always give the same map) and, for hexes, the orientation. The preview follows your settings. The result is an ordinary map that you can edit. Dungeon room numbers and traps are GM-only: never shown to players.

**Generate…** on an existing map no longer makes you start over: **What is kept** offers **My additions** (default: the labels, symbols and notes you placed by hand stay, with their count), **Additions and repainted cells** (same size and cell shape: what you repainted stays too, and the rooms you drew) or **Replace everything** (you confirm). "Undo" always brings the previous layout back; everything is hidden from players again, markers stay.

**To hexes…** / **To squares…** converts an existing map (preview, hex orientation): the drawing is carried over cell by cell, with labels, symbols, notes, rooms and fog. "Undo" brings the previous map back. On an imported picture, adjust the grid afterwards with **Grid…** if needed.

**Editor**, three modes: **View**, **Draw**, **Fog**.

- **Undo** / **Redo** always sit at the top of the tools (on a phone, right under the map), with Ctrl+Z and Ctrl+Y (or Ctrl+Shift+Z) anywhere on the page. The map has one history for everything: strokes, items moved or deleted, generations, conversions and markers moved or deleted. It is kept when you go back to **View** or switch maps.
- **Select** (the starting tool, key V): tap a label, a symbol, a room (its floor), a painted area (water, forest, rubble…: all the connected cells of the same kind) or a marker. It gets a frame and its card shows up: **Edit**, **Secret**, **Delete** (Del), **Deselect** (Esc). Drag it (or use the arrow keys, Shift + arrow for five cells) to move it: a room takes its floor, symbols and labels along. Anywhere else, your finger pans the map: nothing gets painted by accident. Deleting an item removes only that item ("Undo" brings it back).
- **Palette**: **Underground** (Floor, Wall, Door, Water, Difficult Terrain, Stairs, Room to drag) or **Outdoors** (plains, forest, hills, mountains, water, marsh, **Road**, **Village**), for either cell shape: a dungeon entrance in a region, a forest around a dungeon. Common tools: **Label**, **Symbol** (with the **Secret (GM only)** option), **Eraser**. Shortcuts: 1 to 9 in the order shown, E for the eraser.
- **Eraser**: **Items** (default: removes the labels and symbols you touch, the drawing stays) or **Cells** (the cells you touch become empty again, roads and villages included). Brush **Fine**, **Medium** or **Wide**. One finger or a click paints; two fingers, the mouse wheel or Space pan and zoom. Saving is automatic ("Saved").
- **Fog**: **Reveal** and **Hide** with the brush, **Whole room** (outdoors: **Hex and neighbors** or **Square and neighbors**), **Reveal all**, **Hide all**, **Turn fog on** / **Remove fog**, **See as players**.
- On a computer, the **Draw** and **Fog** tools sit in the right-hand column and the map fits on the screen (from 1280 × 800); on a phone they move under the map.
- Tapping an empty square shows its name ("C7", hex "0712") and, for you, **Reveal this square** / **Hide this square** and a **Secret note (GM)**.

**Showing the map**: set its visibility to Group (you confirm), reveal the squares the party has discovered, then **Notify the table (N squares)** ("N hexes" on a hex map): players get a notification that opens the map. The count starts from the last notice (or from every revealed cell if the table was never told): a map shared after the fact can be announced too. The server sends them **only** the revealed squares: never the seed, the notes, the rooms or the secret labels and symbols. On an imported picture under fog, players receive a masked picture where only the revealed squares remain visible; the original picture is never sent to them.

**Imported picture** (the map of the Marches): **Grid…** to fit the grid (shape, square size in picture pixels, offsets, **Apply grid**). Markers linked to wiki pages work as before. **Export as PNG** saves what you see (a player gets the players' view), with the board's tokens and templates: for you, hidden tokens are included, marked as on screen; **PNG for players** gives the picture as the table sees it (fog, secrets, hidden pins and hidden tokens removed). With the keyboard: arrows to aim, Enter to apply, Esc to leave; **Enter the position** places a marker by its coordinates.


### The game board: tokens, measuring and combat on the map

On any gridded map, in **View** mode, the bar above the map holds the board tools: **Move**, **Measure**, **Template**, **Fit tokens** and, for you, **Token**. The **Board** panel (on the right on a computer, under the map on a phone) shows the selected token, the current combat, the token list and the **Board settings**.

- **Placing tokens**: tap a square then **Place a token here**, or **Token** (tokens land in the middle of the view, on free squares). The sheet offers the **Player characters** in one tap (in their player's color, movable by that player), a **creature** (any name, or an SRD monster suggested as you type: its size is used; **How many** for "Goblin 1, 2, 3…"; **Monster** or **NPC**) and **Treasure**, **Trap**, **Object**, **Marker**. **Hidden from players** is checked by default (except for a character): a hidden token is **never sent** to players or to the table screen until you show it. A token placed under the fog stays invisible until its square is revealed (except player characters).
- **Characters' creatures**: the **Token** sheet also lists the **Characters' creatures** (familiar, steed, undead…): one tap places the piece linked to the creature, at its stat block's size and in its player's colour; the player moves it like their own (**Players move their own token** setting). Like characters' pieces, these stay visible under the fog; in combat they are linked to the creature.
- **Size**: Tiny to Gargantuan; a Large creature covers 2 × 2 squares, a Huge one 3 × 3 (on hexes: the hex and its neighbors).
- **Move**: drag a token (the distance shows while you drag); everyone sees it move live. With the keyboard: pick a token, arrow keys (Shift: five squares), Delete to remove it, Esc to deselect. Tapping a token opens its card: **Edit** (name, kind, size, color, **Moved by**, a GM note never shown), **Hide** / **Show**, **Remove** (can be undone).
- **Measure**: drag from one square to another: squares, feet and meters (a diagonal counts as one square, 2024 rules; hex distance on a hex map). **Feet per square** is in the settings (5 by default).
- **Template**: **Cone**, **Sphere**, **Line** or **Cube** and its size in feet; press on the point of origin, then drag toward the direction you aim (sphere: its center). The squares it covers light up. **Show the table** shares it; the list of shared templates lets you remove them. A player can draw their own templates, visible only to them.
- **Combat**: **Start combat (N tokens)** puts the creature tokens into the shared combat (initiative rolled for SRD monsters, players roll their own; a hidden token gives a hidden combatant) and links each token to its combatant. For a combat started elsewhere (prepared encounter, Combat screen): **Place the combatants (N)** places those without a token yet. Then the token whose turn it is gets a gold ring, HP (colored ring) and conditions show as badges, a defeated combatant is crossed out. Showing a hidden token also reveals its combatant. On the Combat screen, **Battle map** takes you back to the map whose tokens are linked to the combat (players get it too as soon as a linked token is visible to them).
- **Board settings**: **Players move their own token** (only their own), **Feet per square**, **On the table screen** (map shared with the group), **Show the hidden tokens**, **Remove all tokens** (can be undone).

### Vision and light on the board

In the **Board** panel, the **Vision and light** box brings a dungeon's darkness into play: players and the table screen only see what their party sees. Until you turn it on, nothing changes (and nothing is computed).

- **Turn vision on**: each player character (and each token moved by a player) sees from its square; the party sees the union of what they see. Walls (rock squares) and **closed doors** block sight and light; a wall sees itself. Tokens (other than characters) out of the party's sight **are not sent** to players or to the table screen; the server does the computing, with the whole map.
- **Ambient light**: **Bright** (daylight, a lit hall), **Dim**, **Darkness**, or **Game time** (the light outside according to the passing-of-time clock: night, dawn, dusk…).
- **Lights**: pick a token then **Light**, or tap a square then **Place a light here**. The sheet offers items (**Torch**, **Hooded Lantern**, hood lowered, **Lamp**, **Candle**) and spells (**Light**, **Daylight**, **Continual Flame**, **Produce Flame**, **Dancing Lights**, **Darkness**), with their SRD 5.2.1 radii (bright light, then dim light beyond), or **Other light** (any name and radii). **Passing of time**: **New tracker** starts the torch's tracker (1 h) or the spell's (its duration) on the clock, and the light goes out on its own when it ends; you can also link it to a tracker already running, or to none. The **Darkness** spell creates magical darkness: no light brightens it, darkvision can't pierce it and nobody sees through it. The **Lights** list lets you put one out, light it again or remove it.
- **Darkvision**: read from the linked character's sheet (vision field, or species) and from an SRD monster's stat block; within its radius, dim light counts as bright light and darkness as dim light. The **Darkvision** button on a token's card sets it by hand (empty: from the sheet or stat block). "The party sees through" recaps who sees and how.
- **Doors**: tap a door, then **Open the door** / **Close the door**. A door stays closed until you open it.
- **Lift the fog as they pass** (map under fog): squares seen by a character reveal themselves and stay revealed (even once the torch is out), as if you revealed them by hand.
- **See as players**: the map, tokens and veil as the party sees them (without hidden or out-of-sight tokens). Without this preview you see everything: a light shade shows each square's light, a gold dotted line surrounds what the party sees, tokens out of its sight are faded ("out of the party's sight" on their card), and a halo circles a token carrying a light (gray: put out or burnt out).
- What players see: the area they see in full, what they see in dim light under a light veil, explored squares out of sight under a dark veil (the map can still be made out), and the fog for the rest. They never receive your trackers, set darkvision, or lights placed where they can't see. Grimoire method: a square counts as seen if its center is within range and in line of sight of the token's center; distances between centers, like templates.
- Limits: only darkvision is handled (not blindsight or truesight); no bullseye-lantern cone; lifting the fog as they pass doesn't rebuild the players' picture of an imported image map.

### The living region map: expedition routes and cell memory

On an outdoor map (hexes or squares with terrain), in **View** mode, the **Region** panel offers **Turn on the region map**. It becomes the shared memory of every expedition in the campaign.

- **Region settings** (gear): **Cell size** (6 miles by default), **Travel pace**, **Cells cleared around the party** (the cell only, its neighbours, up to two cells), **Danger by distance from the starting point** (one step every N cells, 0 to turn it off), **Encounter roll at each step** (ask me, roll it right away, never) and **Each step makes game time pass**.
- **Start**: tap a cell then **Start here** (or **Start from the starting point**), and link the route to an expedition (the confirmed expedition is suggested). The party is placed there and the fog clears around it for everyone.
- **Move**: **Move towards** lists the neighbouring cells with their direction, terrain, travel time and danger; **Move here** on a chosen cell does the same. A cell's time comes from the travel pace (SRD travel rules) and the terrain: plains × 1; forest, hills, swamp, water × 2; mountains × 3; a road brings it back to × 1 (the Grimoire's method, adjust as you like). If the campaign clock is running, that much time passes (with "Undo" in the message). The encounter roll is made by the server: d20, an encounter on 19, 17, 15 or 13 depending on the danger (Calm, Risky, Dangerous, Deadly), 20 in a village; an encounter offers **Draw an encounter** (random draw set to the terrain's environment and the danger's difficulty) or **Note** it on the cell. **Undo the last step** brings the party back (discovered cells stay discovered); **End the route** files it under **Routes**.
- **A cell's journal** (tap it): its danger (**Auto** follows the distance, or set Calm to Deadly), the events noted there (**Note**; **Secret** for GMs only), the markers placed in the cell (places, rumours; **Marker here** links an entry) and the expeditions that passed by, with their report. **Starting point** makes the cell the expeditions' starting point (and the centre of distance-based danger).
- Players see the route, the party, dangers and non-secret events, only on revealed cells; never your rolls. The expedition's card shows "Route under way: N cell(s), travel time" with **See the map**.

### Dungeon rooms and traps

On a gridded dungeon map, in **View** mode, the **Rooms and traps** panel (yours only) lists the rooms drawn with the **Room** tool or generated, with their badges (read-aloud text, encounter, treasure, number of traps, how much is revealed). Tap a room to open its sheet (the room gets a frame on the map):

- **Edit room**: **Room name**, **Read-aloud text** (read or shown to the table when the room is revealed), **Description (GM)** (secrets, reactions, clues), **Encounter** (an encounter prepared in **Encounters**) and **Treasure**. The sheet is saved with the map and undone like drawing; it is **never sent to players** (nor are the rooms themselves). A room that is moved, converted to hexes or found again unchanged after **Generate again** keeps its sheet.
- **Reveal**: the fog lifts from the room and its edges (your description and treasure stay hidden). On a map published to the group, you choose to **Announce it to the table**, to **Show the room on the table screen** (the map there is framed on the room) and to add the **read-aloud text**, shown in large type next to the map. **Undo** in the message puts the fog back and removes the room from the screen. **On the table screen** shows a room already revealed (with its text and name, as you choose); **Remove** takes it off.
- **Start the encounter** (room linked to an encounter): combat starts with its creatures (hidden at first if you tick it, player characters added as you choose, or added to the current combat), and their tokens are placed on the room's free squares, from the centre outwards. **Undo the start** removes the tokens, undoes the combat (or the added combatants) and puts the encounter back as it was.
- **Place a trap** (in the room, or from a chosen square: **Place a trap here**): one of the traps of the campaign's rules version — the 8 traps of SRD 5.2.1 (Collapsing Roof, Falling Net, Fire-Casting Statue, Hidden Pit, Poisoned Darts, Poisoned Needle, Rolling Stone, Spiked Pit), or the SRD 5.1 ones for a campaign on the 2014 rules — or one of your homebrew traps. The **level tier** follows the party level (average of the players' active characters) or is chosen. A **hidden token** goes on the board: only you see it, and **Show the hidden tokens** does not reveal it. The reference text of the trap is in its card.
- **A trap's card** (tap it in the list, or its token on the board): tier, state (**Armed**, **Found**, **Disarmed**, **Sprung**), trigger, effect, then the checks to **Detect**, **Disarm**, **Escape**… with their DC. **Ask** opens the roll request already filled in (skill, hidden DC); the request and how many have answered go into the trap's **Log**. **Trigger**: in combat, the **Area damage** sheet opens filled in (targets whose token is in the room, dice, saving throw and DC of the tier); out of combat, the server rolls the damage and a save is asked of the ticked characters (those whose token is in the room, otherwise the party). **Nothing is taken off the sheets**: the log shows what each one must write down from their answer (half on a success, depending on the trap). A trap that does not reset becomes **Sprung**.
- **Homebrew traps**: name, severity, levels, trigger, effect, detection and disarm check with their DC, saving throw and DC, damage (two lines at most), condition inflicted, magical. They are your GM settings, stored in the campaign (seen by the GM only); deleting a homebrew trap leaves the copies already placed without a sheet.

## 6. The table screen (TV or tablet)
<!-- aide: tv -->

On the GM screen, **Table screen**: enter a **Screen name** ("Living room TV"), then **Create a link**. The link is shown **only once**: **Copy the link** or **Open**. Open it in the TV's or a tablet's browser: no account is needed.

The screen shows, readable from 3 m: the round and "{name}'s turn" in very large type, the initiative order **without hidden creatures**, each combatant's health in words and their conditions, the handout or map revealed during the game night (the map framed on the discovered area), the quote of the night. A map put **On the table screen** (board settings) takes the main space: framed on the tokens and the revealed area, visible tokens only (never hidden ones or those under the fog), names of the characters and of the creature whose turn it is, the current turn in a gold ring, templates shown to the table; with **vision** on, the veil over what the party can't see and only the tokens it sees. A dungeon room shown with **Reveal** or **On the table screen** (section 5) reframes the map on it, with its read-aloud text in large type next to it if you chose it (out of combat). When you call a **Break**, a large "Break" panel (with the time) comes first and the rest is dimmed. When you send it the **session recap** (section 2), it takes over the whole screen. A **quick poll** (2.8, section 2) takes the place of the handout or map: the question in very large type, the countdown, one bar per answer with the number of votes and the percentage, never a name for a secret vote; once closed, the result stays for two minutes. The **invitation QR code** (2.8, section 1) only appears there if you send it, and then takes over the whole screen (15 minutes at most, removed as soon as the link is used); while it is there, the **Table screen** panel of the GM screen says so, with **Remove from the table screen**. **Night** and **Full screen** buttons; the screen stays on. It never shows exact HP, AC, notes or anything private or GM-only: it sees at most what the group sees.

**Dice rolls on the screen.** Every **public** roll (**Group** chip when rolling, initiative included) arrives on the screen as an animated card: the dice tumble then settle, and the total shows in large type with the character's name (and the player's), the kind of roll (attack, damage, saving throw, skill, initiative…) and its label. A Critical Hit glows gold, a critical miss shakes in red (attack rolls; on other rolls, the natural 20 or 1 is flagged); with Advantage or Disadvantage, the dropped die stays visible, struck through. Each card has its border and name band in the player's dice colors (Settings → **Dice look**); your own public rolls carry the **GM** badge. When several players roll at almost the same time, the cards line up side by side without overlapping; a player's next rolls wait until the previous one has been read. The latest rolls stay in **Latest rolls**, at the side of the screen. **A private or GM-only roll never appears**: no card, no history (the server leaves them out). With reduced motion on the screen's device, the card arrives already settled.

In the **Table screen** panel, **Dice on the table screen** part:
- **Show public rolls**: unchecked, the screen shows no roll at all (no card, no history).
- **Only during a fight**: outside a fight, no roll; during a fight, only the rolls made since it started.
- **Card duration** (4 to 15 s; a critical stays half as long again) and **Card size**: **Small** (up to 6 rolls at once), **Medium** (4), **Large** (2); beyond that, rolls wait their turn, criticals and attacks first.

**Revoke** (after confirming) turns off the screen opened with that link at once. A link also stops working on its own after 30 days without use, or if its creator is no longer GM of the campaign or has been blocked.

## 7. Homebrew items of the campaign
<!-- aide: butin objets-maison -->

In the **Campaign wiki**, an item page has an **Item details** form (everything is optional): **Bag category**, **Magic item type**, **Rarity**, **requires attunement** and its details ("by a Wizard"), **Weight (lb.)**, **Value (gp)**, **Charges (maximum)** and **Recharge** (by hand, on a Long Rest, or a written rule such as "1d6 + 1 at dawn"), a **Weapon** (category, die, damage type, range, properties, mastery, magic bonus) or **Armor or Shield**, and up to eight **Declared effects** (what it applies to, value, when: **always**, **if equipped**, **if attuned**). The page text is the description; a picture is credited with **Caption and credit**. The **English name** is for players who play in English.

- **Give**: **Add to a loot** (an existing one, or a **New loot** shared with the group), or **Reveal the page**.
- Players tap **Take** (on the page or the loot line): the item goes into their bag, linked to its page, with only the effects you declared (in plain words: "Swim Speed +30 ft"). Nothing applies outside a character's bag. **Take** does not show for someone without an active character (usually you).
- A loot line that was taken shows "Taken by Tobin (3), Mass Baf' (1)" and only offers what is left; your loot editor keeps those takes. The player who has just taken something can **Undo**: the item goes back to the loot.

## 8. Expeditions, chronicler and fair share
<!-- aide: expeditions dispos intermedes -->

**Marches → Upcoming expeditions → Expeditions**: players propose and sign up; you confirm a date (reminders the day before and 2 hours before). On a confirmed expedition, **Preparations** shows the party's shared list (needs for the planned length, what each person brings, what is missing, and what the party lacks according to the sheets); you and the organiser can **Edit the list**: planned length, base needs to drop, other needs ("Antitoxin ×2"). The day-before reminder tells the party what is still missing. Slack gestures (**Announce on Slack**) only show when Slack is set up for the campaign, and the announcement always asks for confirmation.

**End the expedition**: link the **Game night** and choose the **Chronicler** (the app suggests the participant who has written the fewest reports; never the GM), then, if you like, "Then award XP to the participants" (or "Then announce a level up to the participants"). The chronicler is notified; **Write the report** opens a draft pre-filled with **what the group can read**: shared log lines, combats (without hidden creatures; "Goblin Warrior (1 of 4)" for a partly defeated group), shared loot, revealed handouts, map squares revealed. The draft stays private until **Share with the group**; the expedition card then offers **Read the report**.

**Fair share of outings**: finished outings per character, the date of the last one, and "priority" for those who have played least (display only).

All these tools (expeditions, fairness, availability, downtime, region map, tithe) are put away in one go for a classic campaign: **Settings → Modules → Classic campaign** (§ 1).

### Several GMs: co-GMs, outing GM, guest GM and handover

A campaign can have several GMs (**Settings → Campaign → Members and roles** to make a member GM, or **Invitations** with the GM role). Each keeps their own notes: in **Prep**, a note is **Only me** (the default: nobody else reads it, not even the other GMs) or **Every GM** (the other GMs read it, with your name on it; only you can change it). The list shows your notes and those the other GMs share; the **Shared by GMs** filter adds outing notes and handovers. A player's note addressed "To the GM" is not one of them.

**Outing GM**: on an expedition card, **GM space → Outing GM** picks who runs it: another GM of the campaign, you (**I'll run it**), or nobody in particular. Whoever runs it is told about sign-ups and drop-outs, and gets the reminders the day before and on the day instead of every GM (the published report still goes to the whole group). The **All / My outings** filter (expeditions, GM screen) keeps only the ones you run.

**Guest GM for one outing**: pick a player or a guest in the same list, with dates (**From … Until**, 90 days at most; suggested up to 3 days after the outing's date). The expedition must be shared with the group or with the GMs. During those dates, and as long as the outing is not cancelled, they have GM rights **on this expedition only**: they read its GM notes, write some (**Outing note**: "Outing GM and every GM" or "Only me"), confirm its date, edit its preparations, **Start the session** of the outing (and pause it), close it, choose the chronicler and write the handover. Everything else in the campaign stays what they see as a player: no extra character sheets, no other GM notes, no hidden handouts or pins, no settings, no XP to award, no administration. When the dates are over, or if you change the GM or cancel the outing, their rights stop at once (and their live connections reopen without them). They don't sign up as a player for the outing they run (the button is gone for them).

**Handover**: once the outing is over, **GM space → Write the handover**: what happened on the GM side, the loose threads and the secrets uncovered (one per line). It is an "Every GM" note filed under the expedition (and its session), next to the chronicler's report; the other GMs are told and the expedition card offers **Handover**. Only its author can add to it afterwards. Players never read it.

**Marches → Downtime**: between two expeditions, players declare what their character does (craft, learn a tool or a language, work, look for rumours, go shopping at one of your merchants, other activity) and for how many game days; the bell warns you (with a notification outside game night). Requests land in **To review**, with the character, the days requested and the estimated cost or earnings. **Approve** suggests these values, which you adjust: days approved, total days needed for crafting or training, cost paid, earnings paid, and a note to the player; for rumours, write up to three: they join the player's rumours (seen by that player and the GMs). **Finish now** grants the item or proficiency without waiting for the remaining days. Once approved, everything goes onto the player's sheet: money (if the purse isn't enough, nothing happens), item in the bag, tool or language learned, purchases at the shop's price and within its stock, and a "Downtime" line in the history. **Decline** asks for an optional note. **Downtime rules** (at the bottom) shows the campaign's values and where they come from: 2024 rules (SRD 5.2.1: price ÷ 10 gp per crafting day, one helper, hireling pay), 2014 rules (SRD 5.1: 5 gp of progress per day, training of 250 days at 1 gp, research at 1 gp per day), or taken from the 2014 rules when the 2024 rules set nothing. **Edit** replaces them with your house rules, **Back to the version's rules** restores them.

With Claude, two prompts help you: **Prepare my session (GM)** (quests, rumors, expeditions, last session, map; scenes, secrets and SRD encounters within the XP budget) and **Expedition report** (a draft from what the table wrote; nothing is shared without your say-so). See the connector guide (Settings → Claude connector → **Read the full guide**).

## 9. Managing accounts (administrator)
<!-- aide: settings/admin -->

**Settings → Administration** (server administrators only):

- **Dashboard** (2.8, read-only, at the top): accounts by last activity (**Active (30 days)**, **Seen 30 to 90 days ago**, **Dormant (over 90 days)**, **Never signed in**, with the number of administrators, blocked and deleted accounts), campaigns (**Active**, **Asleep (90 days)**: no game night and no activity for 90 days, **Archived**), storage used (database, uploaded files, backups) and two **trends over 12 months**: game nights held and the estimated cost of shared AI, each with **Show as a table**. **Refresh** reads the figures again.
- **Accounts**: search by name, username or email. Each account shows its campaigns and roles, last activity, devices and connected Claude apps. Actions, all confirmed and written to the log:
  - **Password reset link**: a new-password link shown **only once**, valid for 72 hours, single use; send it through a private channel. It replaces any previous link and signs the person out everywhere (site and Claude) when used. **Cancel the pending link** withdraws it. With email set up (2.7), a member whose address is verified can also ask for it themselves: **Forgot your password?** on the sign-in screen sends a link valid for one hour (same page, written to the log). The account shows its address, **verified** or **not verified**; a member never sees another member's address.
  - **Sign out everywhere** (site and Claude; for yourself, this device stays signed in).
  - **Block** / **Unblock**: signing in becomes impossible, every connection is cut, data is kept. With the right password, a blocked person reads "This account is blocked: contact the administrator." on the site (and a similar message on Claude's sign-in page); a wrong password still reads "wrong".
  - **Make administrator** / **Remove administrator rights**. For the last active administrator, **Remove administrator rights** and **Block** are greyed out, with the reason: make someone else an administrator first. Removing your own rights requires typing your username again.
  - **Campaigns and roles**: change the role in a campaign (a campaign always keeps a GM) or **Remove** the person from a campaign (their characters and notes are kept).
  - **Delete account** (2.8): cannot be undone, as if the person did it themselves (player guide, "Your data and deleting your account"): their private content is erased, what they showed others stays, signed "Former member". The form opens in their account card: **your** password, your two-step verification code (or your passkey) if it is on, and the account's username typed again. Refused for the only GM of an active campaign (hand over or archive the campaign first) and for the last administrator; your own account is deleted from **Settings → Privacy and sharing**. Written to the log ("Julien deleted the account of Rémy").
- **Pending invitations**: every link that can still be used, in every campaign, with **Revoke**.
- **Invite without a campaign**: a link that only creates an account (an administrator account if needed, with one more confirmation). Accounts are always created through an invitation link.
- **New campaign**: name, language of shared content, **Campaign GM** (you or another account) and **rules version** (see below).
- **Campaigns on this server**, **Self-service GMs** and **Import a campaign** (2.6): see "Self-service GMs, quotas and campaigns on this server" below.
- **Server AI** (2.8): requests paid for by the campaigns' keys and by the server's, per month (campaign key / server key) and per campaign, with their estimated cost. Players' personal keys are their own business. **Price table (estimates)**: dollars per million tokens (input / output) for each model, taken from Anthropic's public price list on the date shown; the model set on the server and the ones already used first, the others under **Show … other models**. **Edit** corrects a price if your invoice differs, **Default** puts it back; each change is written to the log and recomputes the estimates (the Grimoire keeps tokens, not amounts). No network request for prices, never presented as official.
- **Administration log**: every action on accounts, memberships, invitations, campaigns (right to create, quotas, archiving, cloning, handover, export, import) and backups, most recent first ("Julien blocked Rémy", "Rémy created their account with an invitation from Noah (…)"), with **Show more**. It updates live when another administrator acts.
- **Two-step verification** (2.7): how many accounts are protected and, for each one, its app, passkeys and remaining backup codes (never the codes themselves). **Required for**: **Administrators** (you included) and **GMs** (any account that is GM of at least one campaign), each with **Require** / **Make optional**; it stays optional for players. An account concerned that does not have it yet is taken to set it up at its next action (it can do nothing else except sign out), and its Claude connector waits. **Reset** (lost phone and no backup codes left) removes a member's app, codes and passkeys: they sign in with their password alone, and the bell tells them. First check, through another channel, that the request really comes from them. For your own account: **Settings → Sign-in security**; if you can no longer get in, `admin.sh 2fa-reset` (below). Every action is written to the log. Changing or resetting a password does not remove two-step verification. Passkeys need `BASE_URL` to be the Grimoire's HTTPS address (deployment guide, § 12); the authenticator app works everywhere.
- **Message to everyone** (2.7): a short banner at the top of the app, for every signed-in account, straight away ("Downtime tonight at 11 pm for the update"). Level **Information** or **Alert**, **End (optional)** up to 30 days ahead; the exact text is confirmed before it goes out. Everyone can close it for themselves; a new message replaces the old one and comes back for everyone. **Remove** takes it down. Posting and removing are written to the log.
- **Backups**: see below.
- **Server health** → **Check**: the same report as `admin.sh doctor`, with what to do for each item. The **Email** line (2.7) says whether email is set up (`SMTP_URL`, deployment guide), how many emails went out and the last failure; **Send a test email** sends one to your own verified address (Settings → Profile). Without email set up, no email feature appears anywhere.
- **Automatic alerts**: the report reruns by itself every hour. A problem (missing or late backup, disk nearly full, database or app failing, new errors) reaches you in the bell, and by push if you allowed it (Settings → Notifications → “Server alerts”), with a daily reminder while it lasts, then “Resolved”. **Check now** reruns the report; **Send me a test alert** checks that alerts reach this device.
- **Error log**: errors from the server and those members’ browsers run into, grouped (how many times, where, when, which version). **Copy report** gives you text to paste to Claude or whoever maintains the app; **Mark as seen** (or **Mark all as seen**) calms the alert. No game data is recorded.

A reset link, an invitation or a table screen stops working if the person who created it loses their rights (administrator rights removed, no longer GM) or is blocked.

### Rules versions
<!-- aide: versions -->

Each campaign has its own **rules version**, chosen when it is created (Settings → Administration → New campaign) and changeable by the GM in **Settings → Campaign → Game settings** (with a confirmation):

- **2024 rules (SRD 5.2.1)**, the default and the version of every campaign created before: the whole Grimoire follows these rules.
- **2014 rules (SRD 5.1)**: the **Rules** compendium, monsters (encounters, combat, bestiary, GM screen), search and the Claude connector switch to the spells, monsters, items, classes, backgrounds and rules of SRD 5.1. Character sheets keep their guided creation and automatic calculations **from the 2024 rules**: in a 2014 campaign, keep the sheet by hand where the rules differ.

- **Level Up A5E**: the spells, magic items, feats, backgrounds and conditions of Advanced 5th Edition and its **Marshal** class; monsters, equipment, species, other classes and rules from SRD 5.1.
- **Black Flag BFRD 0.2**: the classes and subclasses of the Black Flag reference document (playtest: Mechanist, Witch, Vanguard, Theurge…) and its creatures; spells, items, equipment, species and rules from SRD 5.1.

For these two versions as well, keep the sheet by hand where the rules differ from 2024. Each source's license notice is shown under the compendium.

Switching versions does not touch sheets or notes; a creature already linked to a monster that does not exist in the new version only loses its displayed stats.

### Homebrew content (custom version)
<!-- aide: maison regles -->

**Settings → Campaign → Homebrew content** (GM): your own spells, monsters, magic items, equipment, classes, subclasses, species, backgrounds, feats and rules, private to the campaign.

- **New entry**: pick the kind, then fill in the form (English name, French name, the kind's fields, a Markdown description). A monster's abilities or a species' traits are written "Name. Text", separated by a blank line; class features "3 Name. Text" (level first).
- **Draft** ("Published" unchecked): only you see it. **Published**: the table finds it in the **Rules** compendium (**Homebrew** pill), encounters and combat (monsters), search and the Claude connector. A homebrew monster's stats follow your "Monster stats for players" setting.
- **Export** gives a JSON file of all the homebrew content; **Import** takes it back (into another campaign, for example): added, or replacing the entries with the same name. A rejected file imports nothing and says which entry is wrong.
- **Paste a block**: paste a monster stat block or a spell, copied from a PDF or a web page or typed in, in English or French (2024 or 2014 rules), then **Fill in the form**. The Grimoire detects the kind (or pick it yourself), fills in the form and tells you what it read and what is missing; filled-in fields get a green mark, fields to check an orange one. Nothing is saved until you press **Save**: read the actions and description carefully, their text is kept as it is. In the form of a new monster or spell, the **Paste a text block** area does the same without leaving the entry. French blocks have their sizes, types, skills, damage, conditions, senses and distances converted to the rules format (English, feet): add the English name if you know it.
- **Homebrew only**: for the checked kinds, the table only sees your entries (for example your own species instead of those of the rules version).
- **Hide a single entry** (a banned spell, a monster you are saving for later, a species that does not exist in your world): in **Rules**, open its entry and tap **Hide for this campaign**. Players no longer see it: not in the compendium or search, not as a preview (a `[[Name]]` no longer leads anywhere; a direct link says "The GM has hidden this entry"), not in character creation or the spells they can add, not in the Claude connector. Random rolls (random encounters, treasure, shops) no longer offer it, even to you. You still see it, with a **Hidden** pill and a banner, and **Show again** gives it back to the table. The list of hidden entries is in **Settings → Campaign → Homebrew content**, with **Show again** for each (and **Show all again**). A character who already has that spell or item keeps it: sheets do not change. Hiding limits what the campaign offers, it is not a secret: the rules version's data stays public (open licence).
- **Adapt to another CR** (a monster's entry in **Rules**): pick the target CR; the before/after shows AC, hit points, attack, DC, damage per round and proficiency bonus recalculated from the monsters of the campaign rules version that have this CR. **Create the homebrew monster** adds it as a draft to your homebrew content and opens its entry: read it over before publishing.
- **Estimated CR**: a homebrew monster's entry shows you the CR estimated by the Grimoire (defense from hit points and AC, offense from damage per round and attack or DC). It is a guide, not a rule: on SRD monsters it lands within two steps nine times out of ten.

This content is separate from the wiki's **homebrew items** (section 7), which remain campaign pages you give out as loot.

### Self-service GMs, quotas and campaigns on this server
<!-- aide: campagnes-serveur -->

**Settings → Administration → Self-service GMs** (2.6): give an account the right to create its own campaigns without going through you. **Grant the right…** asks for the account, the number of **active campaigns at most** (created by them and not archived) and the quotas each campaign they create will get: file storage (MB) and AI requests on a shared key, per day or per month. Suggested values: 1 campaign, 200 MB, 300 requests a month. An empty field means "no limit"; 0 requests closes AI paid for by the campaign or the server (everyone uses their own key). **Edit** changes the right for future campaigns (those already created keep their quotas); **Revoke** takes it back without touching existing campaigns. The person then sees **Create my campaign** (§ 1, "Your campaign from start to finish") and can clone their campaigns as templates. An administrator always creates and clones without limit; a campaign you create for someone (**New campaign** with another GM) doesn't count towards their limit.

**Settings → Administration → Campaigns on this server**: every campaign, active ones first, including those you are not a member of. Each one shows its GMs, who created it, the number of players, guests and characters, its usage (an **Almost full** or **Full** pill) and, since 2.8, its **last game night**, its **last activity**, the **Asleep** pill (no game night and no activity for 90 days) and its **AI this month** (requests and estimated cost on shared keys, with the cap). Open a campaign to use:

- **Quotas…**: file storage, AI requests and, since 2.8, **Monthly cap on estimated AI cost (dollars)** for this campaign (empty: no limit; the GM's cap adds to it, the lowest wins). The server checks these limits on every file upload and every AI request paid for by the campaign's or the server's key, and refuses with a message that gives the figures; the GM sees the same usage in their settings. Campaigns from before 2.6 stay unlimited until you set limits.
- **Archive…** / **Unarchive**, **Hand over…** and **Export…**: the GM's actions (§ 1), without being a member. When handing over, you also get **The other GMs become players**, useful when the GM has left the table. Your password is asked again to export. You unarchive without limit.

**Settings → Administration → Import a campaign**: takes a `.tar.gz` archive exported from another Grimoire (version 2.6 or later).

1. **Choose the archive…**: it is uploaded in 4 MB chunks (nothing to change in the HTTP proxy), up to `MAX_CAMPAIGN_IMPORT_MB` (2048 MB by default; see the deployment guide).
2. The preview shows the campaign's name, the date and author of the export, the counts (pages, characters, homebrew items, files, members), the members **without consent** (their private data isn't in the archive) and any missing or damaged files, which won't be imported. Nothing is written yet; **Cancel** deletes the uploaded archive.
3. Each **person** in the archive is linked to an account here (the one with the same username is suggested) or to a **new account**, created without a usable password: then give them a reset link (**Accounts**). Email addresses never travel.
4. **Import**: everything is checked before the first write, then the campaign is created in one go, with new identifiers. You don't become a member; its GMs are those in the archive. An archive uploaded and then abandoned is deleted after 6 hours (at the next import).

Every action is written to the **administration log**: right granted, changed or revoked, quotas changed, campaign archived, unarchived, cloned, handed over, exported (with its size) or imported (with the number of accounts created).

### Backups from the app
<!-- aide: sauvegardes -->

**Settings → Administration → Backups**:

- **Back up now** makes a complete backup (database copied while the site is running, uploaded files, server secret), in the same format as the nightly automatic backup. The site stays usable while it is copied. The 5 latest ones made here are kept on the server (setting `KEEP_APP_BACKUPS`).
- The list gives each one's date and size, and when the **server's automatic backup** (`backup.sh`) last ran; that one remains the real safety net: it also keeps the configuration and can copy off the server.
- **Download**: the archive holds all the data of every campaign (private notes included) and the server secret; your password is asked again and every download is written to the log. Keep it somewhere safe, preferably encrypted.
- **Restore a backup** is not done from the app (the app must be stopped and all the data replaced): the screen gives the exact command to run on the server (`restore.sh` followed by the archive's path, in `data/backups/`), with `--check` to check an archive without changing anything. A downloaded archive is restored the same way, once copied to the server.

**Server health** takes both kinds of backup into account and still flags a nightly backup that has stopped running.

If the administrator has set up the **daily copy to their computer** (deployment guide, § 9.2), the Backups screen also shows the date of the latest copy and of the latest **restore test** (run by itself every 30 days); a copy that stops arriving or a failed test triggers an alert.

### On the command line
<!-- aide: cli -->

The scripts print their messages in French.

| Task | Command (on the server) |
| --- | --- |
| Back up now (configuration included) | `sudo /opt/grimoire/deploy/backup.sh --manual` |
| Check the latest backup | `sudo /opt/grimoire/deploy/restore.sh --check --latest` |
| Restore | `sudo /opt/grimoire/deploy/restore.sh` |
| Password reset link | `sudo /opt/grimoire/deploy/admin.sh reset-link USERNAME` |
| Administration log | `sudo /opt/grimoire/deploy/admin.sh audit` |
| Block / unblock | `sudo /opt/grimoire/deploy/admin.sh disable USERNAME` / `enable USERNAME` |
| Reset two-step verification (lost phone, yours included) | `sudo /opt/grimoire/deploy/admin.sh 2fa-reset USERNAME` |
| Require two-step verification | `sudo /opt/grimoire/deploy/admin.sh 2fa-obligation --admins yes --gms no` (no option: current state) |
| Health check | `sudo /opt/grimoire/deploy/admin.sh doctor --lang en` |

Everything else (installation, updates, restore, security) is in the deployment guide (`DEPLOYMENT_GUIDE.en.md`, § 9 and § 10).


## 10. Help, tutorials and first steps for the GM
<!-- aide: aide -->

- **More → Help**: your guide, the players' guide and the Claude connector guide; an administrator also finds the deployment guide there (a player sees neither that guide nor the GM's). Table of contents, search through all the text, links to a section (the link button of a heading) and **Open the screen**.
- **The "?" in the header** (or the **?** key) opens the help for the screen you are on: on the GM screen, Encounters, Combat or the Map, the part of this guide about it, and its tutorial.
- **GM tutorials**: create your campaign and invite, choose the rules version, create homebrew content, prepare an encounter, the table screen (showing the map, combat and information on it), start game night, loot and XP, your GM screen your way (and views suggested to the players). The tutorial bubble stays at the bottom of the screen while you work, from screen to screen.
- **GM first steps**, at the top of the GM screen: campaign created, players invited, homebrew content, encounter prepared, table screen, game night started, loot or XP given. Each box ticks itself when it is done; **Put away** removes the list from the GM screen (it stays in Help).
- **What's new**: after an update, everyone is shown "What's new in X.Y" once: the changelog items that concern their roles (player, GM, administrator), since the last version they saw, grouped by role. Once closed, it does not come back; the full changelog stays in **Help → What's new**, starting with what changes for you.

---
Rules content: This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode. Campaigns using the 2014 rules: This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode. The Grimoire uses no publisher trademarks, logos or artwork.

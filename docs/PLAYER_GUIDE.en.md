# Player guide — Grimoire de la Guilde

The Grimoire is the table's memory: your private space (sheet, notebook, bag, collections), a campaign wiki the group builds up session after session, the tools for the session itself (shared log, shared combat, dice) and the GM's lair. It works on phones and computers, even when the network drops.

## 1. Getting started

1. Open the invitation link from the GM (or Julien). Pick a username and a password; the language follows your device and can be switched below the form: **English** or **French**.
2. The welcome flow has 4 steps: your character and your default visibility (Private, GM or Group); your screen, with an **Add to home screen** button to install the app; a theme; Claude (optional). It ends with "Previously…", the recap of the last session.
3. **Install the app**: on a phone, browser menu → "Add to Home Screen"; on a computer, the install icon in the address bar.

## 2. Who sees what

Everything you create is **private by default**. Each item has a visibility chip you change in one tap:

| Visibility | Who can read it | Examples |
| --- | --- | --- |
| **Private** | Only you (not the GM, not the administrator, not Claude from someone else's account) | Notebook, suspicions |
| **GM** | You and the GM | Rules question, secret backstory |
| **Group** | Every member of the campaign | NPCs, places, quests, loot, recaps |
| **Chosen…** | You and the players you choose | A two-person plan |

Publishing doesn't empty your notebook: you can **publish an excerpt** of a note, **unpublish** at any time, and if a page already exists in the wiki, your publication is added as a **signed testimony**. Your private notes attached to a public page stay in the "What I know privately" box, visible only to you.

The same goes for your character: in the sheet → Settings, choose what the group sees (full sheet, status only — "unhurt, hurt, bloodied, down" — or name only) and what the GM sees.

## 3. My space

- **Sheet**: light tracking (HP, AC, conditions, Heroic Inspiration, resources) or a full sheet for the 12 classes of the SRD 5.2.1 (abilities, skills, one-tap attacks, spell slots, Concentration, class resources, Hit Point Dice, Death Saving Throws, guided rests, leveling up). Keep a **photo of your paper sheet** at hand. Every change can be undone (↶ at the top or Ctrl+Z) and is logged in the history.
- **Command bar** (Ctrl+K anywhere, or at the top of My space):
  - `-7 goblin` (damage), `+8` or `heal 8`, `temp 5`
  - `+12 gp`, `-3 sp`
  - `short rest`, `long rest`, `spend 2 hit dice`
  - `poisoned` / `cond - poisoned`, `insp` (Heroic Inspiration gained; `insp off` when you use it), `death save success`
  - a preview shows before you press Enter ("→ −7 HP · 35 → 28"), so you see what will happen
  - `note: the smith lied`, `1d20+6 adv`
- **Bag**: purse that makes change, tracked items with big −1/+1 buttons, attunement.
- **Notebook**: one line + Enter, dictation if your device supports it, `#tags`, `@Name` or `#place` to link (or create on the fly) a wiki page: pick the first suggestion with Enter or Tab, or tap it. Anywhere else, writing `@Lionel Windwalker` or `[[Port-Brume]]` creates the link automatically when exactly one page has that name.
- **Collections**: Lefty's Registry of Left Shoes, trophies, scars… or your own collection with your own fields.
- **Goals**: personal quests and secret goals, reminders, counters.

## 4. The campaign wiki

NPCs, places, factions, items, creatures met (never with stats), clues. Each page has its history (who changed what and when; restore any version), backlinks ("mentioned in…") and comments. If two people edit the same page at the same time, the Grimoire lets you keep yours, take theirs or **merge**.

Around it: **Quests** (open, active, done, abandoned), the session **Timeline** ("Previously…"), **Loot** (the guild split with its 10% tithe, the party stash, debts between players), **Rumors and theories** (votes, GM verdict), the **Quote wall**, **Relationships**, **What's new** since your last visit, and **Search** (the "/" key).

## 5. During the session

- **Tonight**: start or join the session and pick your character. The **shared log** shows, live, what everyone posts ("the goblin boss is dead", "loot: 30 gp"); a line can stay private.
- **End of session**: Claude drafts a recap from the log (or you get a pre-filled template without AI), a player reviews and approves it. Posting to Slack **always shows the exact text and asks for your confirmation**. The session note earns Heroic Inspiration: one button marks it on your sheet.
- **Combat**: during a fight, the **Combat** tab replaces "Tonight". Initiative order is shared and your **My character** card has everything at hand: HP (keypad, 3 taps), conditions and Exhaustion in one tap, attacks and Sneak Attack in one tap, Bonus Actions. One turn before yours you get **"You're up next"**; on your turn the **"Your turn!"** banner stays under the header of every screen (sound and vibration if enabled), with HP, "Open combat" and "End my turn". Your HP and conditions come from your sheet: the GM sees them change live, but only you can change them.
- **Loot**: a "loot" line in the log opens a pre-filled loot entry (coins, items) that you check before publishing it.
- **Dice**: Advantage, Disadvantage, Halfling Luck, private, GM-only or public rolls. On the sheet, "Advantage" or "Disadvantage" above the rolls applies to your next d20; conditions (Poisoned, Prone…) and Halfling Luck are counted automatically. Other players' statistics only show if they opt in.
- **Travel**: days on the road, rations, water, forced march (SRD rules).

## 6. The GM and organization

- **To the GM**: write to the GM (question, secret backstory, item request); the answer arrives as a notification.
- **Handouts** revealed by the GM (letters, maps, pictures), the shared **Map**, **Expeditions** (propose an expedition, visible to the group with you signed up already; others sign up, the GM confirms a date; reminders the day before and 2 hours before), **Availability** (answer yes / maybe / no to time slots), the **Pantheon** and **Achievements**.
- **For the GM**: a wiki page or a quest created by the GM is set to "GM" by default (no spoilers); switch it to the group once the table finds out. When launching an encounter, you can hide all creatures or a single line; players only learn that a monster is "Defeated", unless you check "Show its HP to players".

## 7. Claude

- **Claude connector** (Settings → Claude connector): add the address shown there to Claude (claude.ai, mobile or desktop app, Claude Code). Claude can then search the wiki, read your notes, write in your notebook, apply an action to your sheet, roll dice… **never more than your own rights**. During a session, ask for example "Stealth check with Advantage" (it takes the bonus from your sheet, with Halfling Luck), "whose turn is it?" (it reads the combat in progress) or "add to the log: 12 gp and a left boot" (it asks before posting). The **End of session** prompt goes over the session with you and only changes your sheet once you agree. You can revoke access at any time. On a Team or Enterprise plan, an organization Owner must add the connector first.
- **Claude in the app** (Claude tab): open questions, turn advice, rules, **Memory** (a question about the whole wiki, with sources) and tidying up a dictated note. It needs an Anthropic key (yours in Settings → AI, or the campaign's). By default Claude does not suggest roleplay lines (you can change that).

## 8. Useful settings

Language (no reload), theme (including one per character, and "follow the active character"), text size, density, sounds, notifications per type and push on this device, visible tabs, default visibility, exports (JSON, Obsidian vault, calendar), Tobin HQ import.

## 9. Offline

Without a connection, your entries go into a queue (indicator at the top right) and are sent as soon as you're back online, with no duplicates; queued notes stay visible, grayed out, in your notebook. If your phone restarts the app with no network, it shows "No network" (you are not signed out) and picks up again on its own when the network is back. A notebook line or a question to the GM you are typing survives a reload.

Your phone's Back button closes the open window first; leaving a wiki page you are editing asks for confirmation.

## 10. Shortcuts

| Key | Action |
| --- | --- |
| Ctrl+K (⌘K) | Command bar |
| / | Search (or the command bar in My space) |
| Ctrl+Z (⌘Z) | Undo the last action |
| Esc | Close the open window |

---
Rules content: This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode. The Grimoire uses no publisher trademarks, logos or artwork.

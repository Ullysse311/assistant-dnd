# Grimoire de la Guilde

A group platform for a tabletop role-playing campaign (SRD 5.2.1 rules, West Marches style), built for a table that plays in person with phones and a GM on a computer. **Version 2.0.**

- **Five spaces**: **Tonight** (live game night, game night mode, "My turn", shared combat, real or app dice), **Character** (sheet with a character banner and full breakdowns, guided creation and level up, My spells, bag and homebrew items, stocks, logs), **Company** (wiki, quests, timeline, loot, credited bestiary), **Marches** (maps with fog of discovery, expeditions and reports) and **GM** (GM screen, encounters, XP and GM bonuses, map generator, table screen for the TV).
- **Private by default**, explicit sharing (private, GM only, group, chosen people), always enforced by the server.
- **Administration in the app**: accounts, password reset links, blocking, invitations, live log, **backups** (back up now, download), health check.
- A **Claude connector** that each player links to their own account (39 tools, with exactly their rights); optional in-app AI.
- Two native versions: English, and French (game terms kept in English with the French in parentheses, as at an English-speaking table); 20 themes including **Ledger** and **Night Ledger**, night mode.
- Works on phones (installable, entries kept while offline).
- Rules content: SRD 5.2.1 (CC-BY-4.0), with its official attribution. No publisher trademarks, logos or artwork.

## Documentation

| For | Guide |
| --- | --- |
| Players | [docs/PLAYER_GUIDE.en.md](docs/PLAYER_GUIDE.en.md) (also in the app: More → Help) |
| GM and administrator | [docs/GM_GUIDE.en.md](docs/GM_GUIDE.en.md) (also in the app, for the GM: More → Help) |
| Install, update (including **1.3.x → 2.0**), back up | [docs/DEPLOYMENT_GUIDE.en.md](docs/DEPLOYMENT_GUIDE.en.md); health check: `deploy/admin.sh doctor --lang en` |
| Link your Claude account | [docs/CONNECTOR_CLAUDE.en.md](docs/CONNECTOR_CLAUDE.en.md) |
| What's new, versions | [docs/CHANGELOG.md](docs/CHANGELOG.md) (in French) |
| Developers | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (architecture and conventions), [docs/API.md](docs/API.md) (REST API), both in French |

In French: [README.md](README.md), [GUIDE_JOUEUR.md](docs/GUIDE_JOUEUR.md), [GUIDE_MJ.md](docs/GUIDE_MJ.md), [GUIDE_DEPLOIEMENT.md](docs/GUIDE_DEPLOIEMENT.md), [CONNECTEUR_CLAUDE.md](docs/CONNECTEUR_CLAUDE.md). A one-page HTML documentation (in French), with screenshots, covers installation, administration, play and Claude; it ships with each release.

## Run it locally

```bash
npm ci
npm run build          # web client → web/dist
npm run seed:demo      # demo data (password: grimoire-demo)
npm run start:demo     # http://localhost:3000
```

Without demo data: `npm start`, then open the administrator link printed in the log. Demo accounts: `julien` (administrator, player, French), `noah` (GM, English), `remy` (player, French), `sarah` (player, English), `visiteur` (guest).

## Tests

```bash
npm test               # server, rules engine, interface (Node)
npm run lint
python3 test/e2e/run.py --real   # browser scenarios (Playwright), including against the real server
```

## License and attributions

Private code (for the group's use). This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

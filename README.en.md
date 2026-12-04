# Grimoire de la Guilde

A group platform for a tabletop role-playing campaign (2024 rules, West Marches style): a private space for each player (character sheet with as much or as little tracking as you like, notebook, bag, collections), a shared knowledge base (wiki, quests, timeline, loot), the GM's lair, live session tools (shared log, shared combat tracker) and a **Claude connector** that each player links to their own Claude account.

- **Private by default**, explicit sharing (private, GM only, group, chosen players).
- Two native versions: English, and French (game terms kept in English with the French in parentheses, as at an English-speaking table); 18 themes; screens built from modules.
- Works on phones (installable, entries kept while offline).
- Rules content: SRD 5.2.1 (CC-BY-4.0), with its official attribution. No publisher trademarks, logos or artwork.

## Run it locally

```bash
npm ci
npm run build          # web client → web/dist
npm run seed:demo      # demo data (password: grimoire-demo)
npm run start:demo     # http://localhost:3000
```

Without demo data: `npm start`, then open the administrator link printed in the log.

## Tests

```bash
npm test               # server, rules engine, interface (Node)
npm run lint
python3 test/e2e/run.py --real   # browser scenarios (Playwright), including against the real server
```

## Documentation

- `docs/DEPLOYMENT_GUIDE.en.md`: install on a dedicated server (Docker + Caddy, HTTPS); health check: `deploy/admin.sh doctor`.
- `docs/CONNECTOR_CLAUDE.en.md`: link your Claude account; `docs/PLAYER_GUIDE.en.md`: player guide.
- `docs/ARCHITECTURE.md` (architecture and conventions), `docs/API.md` (REST API) and `docs/CHANGELOG.md` (versions) are in French.
- In French: `README.md`, `docs/GUIDE_DEPLOIEMENT.md`, `docs/CONNECTEUR_CLAUDE.md`, `docs/GUIDE_JOUEUR.md`.

## License and attributions

Private code (for the group's use). This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

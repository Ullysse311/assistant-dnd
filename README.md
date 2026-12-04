# Grimoire de la Guilde

Plateforme de groupe pour une campagne de jeu de rôle (règles de 2024, format West Marches) : un espace privé par joueur (fiche à la carte, carnet, sac, collections), une base commune (wiki, quêtes, chronologie, butin), l'antre du MJ, la soirée de jeu en direct (fil commun, combat partagé) et un **connecteur Claude** que chaque joueur relie à son propre compte.

- **Privé par défaut**, partage explicite (privé, au MJ, au groupe, à des joueurs choisis).
- Deux versions natives : française (termes de jeu en anglais, traduits entre parenthèses, comme à une table anglophone) et anglaise ; 18 thèmes ; écrans composés de modules.
- Fonctionne sur téléphone (installable, saisies gardées hors ligne).
- Contenu de règles : SRD 5.2.1 (CC-BY-4.0), avec son attribution officielle. Aucune marque, aucun logo ni illustration de l'éditeur.

## Démarrer en local

```bash
npm ci
npm run build          # client web → web/dist
npm run seed:demo      # données de démo (mot de passe : grimoire-demo)
npm run start:demo     # http://localhost:3000
```

Sans données de démo : `npm start`, puis ouvrir le lien d'administrateur affiché dans le journal.

## Tests

```bash
npm test               # serveur, moteur de règles, interface (Node)
npm run lint
python3 test/e2e/run.py --real   # scénarios de navigateur (Playwright), y compris contre le vrai serveur
```

## Documentation

- `docs/GUIDE_DEPLOIEMENT.md` : installer sur un serveur dédié (Docker + Caddy, HTTPS) ; bilan de santé : `deploy/admin.sh doctor`.
- `docs/CONNECTEUR_CLAUDE.md` : relier son compte Claude ; `docs/GUIDE_JOUEUR.md` : guide du joueur.
- En anglais : `README.en.md`, `docs/DEPLOYMENT_GUIDE.en.md`, `docs/CONNECTOR_CLAUDE.en.md`, `docs/PLAYER_GUIDE.en.md`.
- `docs/ARCHITECTURE.md` : architecture et conventions ; `docs/API.md` : API REST.
- `docs/CHANGELOG.md` : versions.

## Licence et attributions

Code privé (usage du groupe). Attribution du contenu de règles (texte officiel, en anglais) : This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

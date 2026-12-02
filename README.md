# Grimoire de la Guilde

Plateforme de groupe pour une campagne D&D 2024 (format West Marches) : un espace privé par joueur (fiche à la carte, carnet, sac, collections), une base commune (wiki, quêtes, chronologie, butin), l'antre du MJ, la soirée de jeu en direct (fil commun, combat partagé) et un **connecteur Claude** que chaque joueur relie à son propre compte.

- **Privé par défaut**, partage explicite (privé, au MJ, au groupe, à des joueurs choisis).
- Interface en français ou en anglais, 16 thèmes, écrans composés de modules.
- Fonctionne sur téléphone (installable, saisies gardées hors ligne).
- Contenu de règles : SRD 5.2.1 (CC-BY-4.0). Aucune marque Dungeons & Dragons.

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
npm test               # serveur + moteur de règles
npm run lint
python3 test/e2e/run.py   # interface (Playwright)
```

## Documentation

- `docs/GUIDE_DEPLOIEMENT.md` : installer sur un serveur dédié (Docker + Caddy, HTTPS).
- `docs/CONNECTEUR_CLAUDE.md` : relier son compte Claude.
- `docs/ARCHITECTURE.md` : architecture et conventions ; `docs/API.md` : API REST.
- `docs/CHANGELOG.md` : versions.

## Licence et attributions

Code privé (usage du groupe). Ce produit inclut du contenu du System Reference Document 5.2.1 (« SRD 5.2.1 ») de Wizards of the Coast LLC, disponible sur https://www.dndbeyond.com/srd, sous licence Creative Commons Attribution 4.0 International (https://creativecommons.org/licenses/by/4.0/legalcode).

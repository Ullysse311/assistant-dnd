# Grimoire de la Guilde

Plateforme de groupe pour une campagne de jeu de rôle (règles SRD 5.2.1, format West Marches), pensée pour une table qui joue en présentiel avec des téléphones et un MJ sur PC. **Version 2.0.**

- **Cinq espaces** : **Ce soir** (soirée en direct, mode Soirée, « Mon tour », combat partagé, dés physiques ou de l'appli), **Personnage** (fiche avec bandeau et détail des calculs, création et montée de niveau guidées, Mes sorts, sac et objets maison, réserves, registres), **Compagnie** (wiki, quêtes, chronologie, butin, bestiaire crédité), **Marches** (cartes avec brouillard de découverte, expéditions et rapports) et **MJ** (écran du MJ, rencontres, XP et bonus du MJ, générateur de cartes, écran de table pour la télévision).
- **Privé par défaut**, partage explicite (privé, au MJ, au groupe, à des personnes choisies), toujours vérifié par le serveur.
- **Administration dans l'appli** : comptes, liens de réinitialisation, blocage, invitations, journal en direct, **sauvegardes** (sauvegarder maintenant, télécharger), bilan de santé.
- **Connecteur Claude** que chaque joueur relie à son propre compte (39 outils, avec exactement ses droits) ; IA dans l'appli facultative.
- Deux versions natives : française (termes de jeu en anglais, traduits entre parenthèses, comme à une table anglophone) et anglaise ; 20 thèmes dont **Registre** et **Registre de nuit**, ambiance de nuit.
- Fonctionne sur téléphone (installable, saisies gardées hors ligne).
- Contenu de règles : SRD 5.2.1 (CC-BY-4.0), avec son attribution officielle. Aucune marque, aucun logo ni illustration de l'éditeur.

## Documentation

| Pour qui | Guide |
| --- | --- |
| Joueurs | [docs/GUIDE_JOUEUR.md](docs/GUIDE_JOUEUR.md) (aussi dans l'appli : Plus → Aide) |
| MJ et administrateur | [docs/GUIDE_MJ.md](docs/GUIDE_MJ.md) (aussi dans l'appli, pour le MJ : Plus → Aide) |
| Installer, mettre à jour (dont **1.3.x → 2.0**), sauvegarder | [docs/GUIDE_DEPLOIEMENT.md](docs/GUIDE_DEPLOIEMENT.md) ; bilan de santé : `deploy/admin.sh doctor` |
| Relier son compte Claude | [docs/CONNECTEUR_CLAUDE.md](docs/CONNECTEUR_CLAUDE.md) |
| Nouveautés et versions | [docs/CHANGELOG.md](docs/CHANGELOG.md) |
| Développeurs | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (architecture et conventions), [docs/API.md](docs/API.md) (API REST) |

En anglais : [README.en.md](README.en.md), [PLAYER_GUIDE.en.md](docs/PLAYER_GUIDE.en.md), [GM_GUIDE.en.md](docs/GM_GUIDE.en.md), [DEPLOYMENT_GUIDE.en.md](docs/DEPLOYMENT_GUIDE.en.md), [CONNECTOR_CLAUDE.en.md](docs/CONNECTOR_CLAUDE.en.md). Une documentation HTML d'une page, avec captures d'écran, réunit l'installation, l'administration, le jeu et Claude ; elle accompagne chaque version.

## Démarrer en local

```bash
npm ci
npm run build          # client web → web/dist
npm run seed:demo      # données de démo (mot de passe : grimoire-demo)
npm run start:demo     # http://localhost:3000
```

Sans données de démo : `npm start`, puis ouvrir le lien d'administrateur affiché dans le journal. Comptes de démo : `julien` (administrateur, joueur, français), `noah` (MJ, anglais), `remy` (joueur, français), `sarah` (joueuse, anglais), `visiteur` (invité).

## Tests

```bash
npm test               # serveur, moteur de règles, interface (Node)
npm run lint
python3 test/e2e/run.py --real   # scénarios de navigateur (Playwright), y compris contre le vrai serveur
```

## Licence et attributions

Code privé (usage du groupe). Attribution du contenu de règles (texte officiel, en anglais) : This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

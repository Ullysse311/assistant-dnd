# Grimoire de la Guilde

Plateforme de groupe pour le jeu de rôle (règles SRD 5.2.1 par défaut), pensée pour des tables qui jouent en présentiel avec des téléphones et un MJ sur PC. Un même serveur accueille **plusieurs MJ et plusieurs campagnes**, chacune avec ses joueurs, sa version de règles et son contenu maison ; les outils West Marches (expéditions, rapports, carte partagée) servent les campagnes de ce format. Version : voir [docs/CHANGELOG.md](docs/CHANGELOG.md).

- **Cinq espaces pour tous** : **Ce soir** (soirée en direct, mode Soirée, « Mon tour », combat partagé, dés physiques ou de l'appli, sondage éclair), **Personnage** (fiche avec bandeau et détail des calculs, création et montée de niveau guidées, Mes sorts, sac et objets maison, réserves, registres, chronique), **Compagnie** (wiki, quêtes, chronologie, butin, suivants, bilans de soirée, bestiaire crédité), **Marches** (cartes avec brouillard de découverte, expéditions et rapports, intermèdes) et **Plus** (règles, recherche, Claude, aide, réglages). Le MJ a un espace de plus, **MJ** : écran du MJ, ambiance sonore, préparation et plan de séance en scènes, rencontres, générateurs, XP et bonus du MJ, écran de table pour la télévision.
- **Privé par défaut**, partage explicite (privé, au MJ, au groupe, à des personnes choisies), toujours vérifié par le serveur.
- **Cartes de combat et plateau** (carrés ou hexagones, jetons, gabarits, brouillard), **bilan de la soirée** et statistiques de la compagnie, **aide intégrée** (guides, nouveautés, premiers pas), **interface personnalisable** (vues, écrans épinglés), dés animés sur l'écran de table.
- **Campagnes à la carte** : modules à allumer ou éteindre (campagne classique ou West Marches), MJ autonomes avec quotas, campagnes archivées, clonées comme modèle, transmises ou exportées vers un autre Grimoire.
- **Administration dans l'appli** : comptes, double authentification (obligatoire au besoin), courriels facultatifs (invitations, mot de passe oublié), liens de réinitialisation, blocage, invitations, journal en direct, **sauvegardes** (sauvegarder maintenant, télécharger, copie quotidienne sur l'ordinateur de l'administrateur avec test de restauration), bilan de santé, **alertes automatiques** et journal des erreurs.
- **Connecteur Claude** que chaque joueur relie à son propre compte (80 outils en six groupes, avec exactement ses droits et des résultats structurés) ; IA dans l'appli facultative.
- Deux versions natives : française (termes de jeu en anglais, traduits entre parenthèses, comme à une table anglophone) et anglaise ; 20 thèmes dont **Registre** et **Registre de nuit**, ambiance de nuit.
- Fonctionne sur téléphone (installable, saisies gardées hors ligne).
- Contenu de règles : SRD 5.2.1 (CC-BY-4.0) par défaut ; par campagne, d'autres documents sous licence ouverte (SRD 5.1, A5E, BFRD) et le contenu maison du MJ, chacun avec son attribution officielle. Aucune marque, aucun logo ni illustration de l'éditeur.

## Documentation

| Pour qui | Guide |
| --- | --- |
| Joueurs | [docs/GUIDE_JOUEUR.md](docs/GUIDE_JOUEUR.md) (aussi dans l'appli : Plus → Aide) |
| MJ et administrateur | [docs/GUIDE_MJ.md](docs/GUIDE_MJ.md) (aussi dans l'appli, pour le MJ : Plus → Aide) |
| Installer, mettre à jour, sauvegarder | [docs/GUIDE_DEPLOIEMENT.md](docs/GUIDE_DEPLOIEMENT.md) ; bilan de santé : `deploy/admin.sh doctor` |
| Relier son compte Claude | [docs/CONNECTEUR_CLAUDE.md](docs/CONNECTEUR_CLAUDE.md) |
| Nouveautés et versions | [docs/CHANGELOG.md](docs/CHANGELOG.md) |
| Développeurs | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (architecture et conventions), [docs/API.md](docs/API.md) (API REST), [docs/GLOSSAIRE.md](docs/GLOSSAIRE.md) (vocabulaire de l'interface, FR/EN), [docs/FORGE.md](docs/FORGE.md) (tests et Forge de qualité) |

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
python3 test/e2e/run.py --real   # scénarios de navigateur (Playwright), y compris contre le vrai serveur (données neuves par fichier)
python3 test/e2e/run.py --real --jobs   # les mêmes, répartis sur plusieurs navigateurs en parallèle
```

## Licence et attributions

Code privé (usage du groupe). Attribution du contenu de règles (texte officiel, en anglais) : This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

# Direction artistique du Grimoire de la Guilde (4.0, « Apparences »)

Cette charte dit à quoi ressemble le Grimoire et comment chaque élément s'y comporte. Tout chantier qui touche à l'apparence la suit ; les agents de revue visuelle (Forge, QA12) la prennent comme grille de lecture. Quand le code et la charte divergent, on corrige l'un ou l'autre dans le même commit : la charte décrit toujours l'état livré. Elle remplace la charte 3.0 « Atelier » (huit familles de thèmes).

Fichiers de référence :
- `shared/apparences.js` : le registre (apparences actives et « à venir », graines de couleur, accents, polices, traduction des anciens thèmes, préférences `prefs.look`) ;
- `shared/couleurs.js` : OKLCH, échelles de 12 marches, WCAG 2 et APCA ;
- `web/src/styles/apparences/socle.css` : les échelles communes du contrat et le pont des anciennes primitives (`--bg`, `--ink`, `--brand`…) ;
- `web/src/styles/apparences/<apparence>.css` : rayons, ombres, polices, courbes, puis le bloc de couleurs généré (`node scripts/apparences.mjs`, jamais à la main) ;
- `web/src/styles/apparences/<apparence>-perso.css` : la personnalité (matière, dessins, gestes), chargée avec l'apparence ;
- `web/src/styles/apparences/composants.css` et `ecrans.css` : les composants communs et les écrans, sur les seuls jetons.

## 1. L'idée

**Un instrument de terrain pour une table de jeu.** Le Grimoire sert pendant la partie : on lit ses PV d'un coup d'œil, on lance un dé d'un pouce, on retrouve une note pendant que le MJ parle. Chaque écran a **un bloc héros** (la fiche : les PV ; les dés : le résultat ; la session : la saisie et le fil ; la carte : la carte ; l'accueil : la campagne), le reste se tait autour.

Trois principes :

1. **La lisibilité d'abord.** Texte courant WCAG ≥ 7:1 et APCA Lc ≥ 75 ; texte secondaire ≥ 4,5:1 et Lc ≥ 60 (la nuit, `--texte-2` passe aussi Lc ≥ 75, niveau « courant » : il sert au texte de 16 px des états vides, sommaires et unités) ; icônes, grands chiffres et bordures utiles ≥ 3:1 et Lc ≥ 45. Chaque couple est calculé à la génération, et un test (`test/shared/apparences.test.js`) échoue si une apparence ne passe pas, de jour comme de nuit, pour chacun de ses accents. Cibles de 44 px au téléphone.
2. **Une personnalité par apparence, une seule structure.** Les écrans, les composants et les espacements sont communs ; une apparence change les couleurs, les polices, les rayons, les ombres, la matière et quelques gestes, jamais la mise en page.
3. **La décoration encode quelque chose.** Un repère, une bordure, un filigrane disent une information (un état, une hiérarchie, le bloc principal) ; rien n'est posé derrière un titre pour faire joli.

## 2. Les rôles et les échelles (le contrat)

**Rôles de couleur** (générés, jamais écrits en dur dans une feuille d'écran) : `--fond`, `--fond-2`, `--surface`, `--surface-2..4`, `--bord`, `--bord-2`, `--bord-fort`, `--texte`, `--texte-2`, `--texte-3`, `--action` (+ `--sur-action`, `--action-doux`, `--action-bord`, `--action-texte`), `--marque` (+ `--marque-plein`, `--marque-texte`), `--danger`, `--succes`, `--avert`, `--info`, `--magie` (chacun avec `-doux`, `-plein`, `--sur-…`), `--pv`, `--pv-piste`, `--joueur-1..8`, `--focus`.

- **L'action n'est jamais la couleur du danger**, et **la marque n'est jamais un bouton** : la marque signe (repère avant un titre, onglet actif, critique), l'action se touche.
- Les couleurs viennent d'échelles de 12 marches en OKLCH (marche 9 = la graine) ; `ajuster()` déplace la clarté d'une couleur jusqu'à ce qu'elle passe sur tous ses fonds.

**Échelles communes** : espaces `--esp-1..8` (4, 8, 12, 16, 24, 32, 48, 64 px) ; tailles `--t-xs..4xl` (12, 14, 16, 19, 23, 28, 34, 41 px) ; rayons `--r-1`, `--r-2`, `--r-3`, `--r-plein` ; ombres `--elev-0..3` ; durées `--dur-1..3` (120, 200, 320 ms, nulles quand les animations sont coupées) et courbes `--courbe`, `--courbe-sortie` ; hauteur des contrôles `--h-ctrl` (36 px, 44 px au téléphone) ; mesure `--mesure` (72 caractères).

**Réglages du joueur** (Réglages → Apparence, `prefs.look`, nettoyé par le serveur) : apparence de jour, apparence de nuit, jour ou nuit (appareil, jour, nuit, à l'heure), couleur des actions (6 par apparence), matière 0 à 3, densité, contraste renforcé, animations, repères décoratifs ; aperçu vivant de jour et de nuit. Posés sur `<html>` avant le premier rendu : `data-apparence`, `data-mode`, `data-accent`, `data-matiere`, `data-densite`, `data-contraste` (et `data-ecritures="sobres"`).

## 3. Topo d'altitude (apparence par défaut)

**Idée.** Le topoguide d'un refuge : courbes de niveau, balisage rouge et blanc des sentiers, cartes au 1:25 000, précision d'instrument. **Neige** le jour (blanc froid, encre bleu-noir), **bivouac** la nuit (bleu nuit, lumière rasante venue du nord-ouest sur le bord des surfaces).

| Rôle | Jour | Nuit |
|---|---|---|
| Fond | `#f3f6f8` | `#0e1620` |
| Surface | `#ffffff` | `#16222e` |
| Texte | `#1c2731` | `#e4ecf1` |
| Action (Glace) | `#2A6F90` | `#7CC3E0` |
| Marque (balisage) | `#C8102E` | `#D2233A` (texte `#FFA3A5`) |
| Danger | `#A4161A` | `#FF8A8C` |

Accents (couleur des actions) : Glace, Lac d'altitude, Alpage, Gentiane, Lichen, Cuivre. Les rouges des anciens thèmes deviennent Cuivre : l'action n'est jamais rouge.

**Typographie.** Titres en **Pathway Extreme** (600, 700 ; une grotesque de signalétique), texte et chiffres en **Source Sans 3** (400, 600, 700). Chiffres tabulaires partout ; zéro barré seulement dans les champs. Polices auto-hébergées (`@fontsource`, latin et latin-ext, `font-display: swap`, seule la police du texte préchargée ; `scripts/fonts.mjs`).

**Formes.** Rayons de 3 et 4 px (8 px pour les feuilles), pastilles rectangulaires ; pictogrammes de contenu (objets, lieux, sorts, monstres) dans des carrés de symbole cartographique ; les personnes restent rondes. Icônes au trait de 2 px.

**Profondeur.** Ombres froides et courtes le jour ; la nuit, un liseré de lumière en haut à gauche des surfaces (nord-ouest).

**Matière** (`data-matiere`) : 0 aucune ; 1 le balisage (repère rouge-blanc-rouge avant les titres d'écran, séparateurs) ; 2 (par défaut) le filigrane des courbes de niveau dans les blocs héros ; 3 aussi derrière le titre de chaque écran. Le filigrane est un masque coloré par les jetons ; il reste pâle et ne baisse jamais le contraste du texte.

**Gestes signature.** Critique : la balise du résultat s'allume (anneau de la marque). Échec : un petit éboulis tombe sous le résultat. Horloges : segments remplis de la couleur de la marque. Tous coupés avec les animations réduites.

**Cartes générées.** À l'accueil des campagnes, chaque campagne a une grande carte illustrée par des courbes de niveau dans sa propre teinte (la place de la carte dans la liste) ; l'emblème est posé dans un carré de symbole.

## 4. Composants

- **Boutons** : plein (l'action principale de l'écran, **un seul plein par écran**), contour (le cas courant), discret (les gestes secondaires) ; hauteurs 36 et 44 px ; jamais de « → » après le libellé.
- **Champs et listes déroulantes** dessinés (chevron des jetons) ; pas de `<select>` brut visible.
- **Choix** : segments pour un choix exclusif, puces pour les filtres, onglets soulignés (la marque) pour les sections.
- **Cartes** à trois poids : héros (une par écran), carte, encart ; jamais un kit de cartes identiques avec la même ombre.
- **Pastilles d'état** : plaque avec une bande de couleur à gauche (ok, avertissement, danger, info), le mot en clair.
- **Pavé des PV** : Dégâts, Soins et PV temporaires de même poids ; la couleur de l'icône dit ce qu'ils font.
- **États vides** : une phrase, une action, un pictogramme.
- **Textes longs** : coupés avec des points de suspension, jamais net au bord.
- **Termes de jeu bilingues** (`term(en, fr)`) : le second terme plus petit et en `--texte-3`, jamais une pilule qui passe à la ligne.

## 5. Structure

- **Téléphone** : un en-tête de 48 px qui se replie au défilement ; le personnage (PV, CA, inspiration) fondu dans l'en-tête des écrans de jeu ; un sondage ouvert devient une pastille de l'en-tête qui ouvre une feuille ; rangées d'onglets avec un fondu au bord qui dit qu'on peut faire défiler.
- **Ordinateur** : une seule barre de contexte (le personnage à droite de l'en-tête) ; largeur utile de 1240 px, 1560 px à partir de 1600 px d'écran ; une colonne vide ne reste jamais (Mes sorts sans sorts passe en une colonne).
- **Accueil des campagnes** : le titre à gauche, de grandes cartes illustrées.
- **Retirés en 4.0** : le décor derrière les titres (tableaux), le papier réglé, les doubles filets, le sceau sur les titres, le menu des réglages en boutons-pilules (une simple liste).

## 6. Ce qu'on s'interdit

Crème + serif + terre cuite ; quasi-noir + un seul accent acide ; filets de journal ; kit de cartes SaaS ; surtitres en capitales espacées ; méta-données séparées par des points médians ; « → » après un bouton ; un seul mot accentué dans un titre.

## 7. Ajouter une apparence

1. Son entrée dans `shared/apparences.js` (graines de jour et de nuit, 6 accents, polices, `etat: 'active'`) ; tant qu'elle est « à venir » (`enseigne`, `carnet`, `taille-douce`, `codex`), elle n'est jamais proposée.
2. Son fichier de jetons `styles/apparences/<id>.css` (rayons, ombres, polices, courbes, marques `/* <couleurs générées> */`), puis `node scripts/apparences.mjs` ; `npm test` échoue si un couple ne passe pas ou si le bloc n'est pas à jour.
3. Sa feuille de personnalité `styles/apparences/<id>-perso.css` (matière, dessins, gestes), chargée avec l'apparence.
4. Ses polices dans `scripts/fonts.mjs` (`POLICES`) et son encre de carte (`shared/encres.js`, chantier des cartes).

Les anciens thèmes (3.x) restent acceptés partout (préférences, personnages) : `depuisAncienTheme()` les traduit en (apparence, mode, accent, emblème), et la classe `theme-<id>` reste posée sur `<html>`.

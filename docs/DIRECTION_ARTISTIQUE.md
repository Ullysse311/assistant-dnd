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

**Blocs** (4.0, apparences-a). Héroïque : une **plaque de glacier** (teinte de l'action sur le fond, sans bord, liseré bas) au filigrane de courbes ; section : un titre de **signalétique de refuge** posé sur un filet, avec un segment de balisage rouge de 40 px, sans boîte ; accessoire : une **ligne de tableau** de topoguide (filet bas). Caractéristiques en une bande séparée par des filets ; PV et résultat des dés en chiffres d'altitude (Pathway Extreme, 40 à 64 px) ; barre de PV graduée ; portrait généré en **plaquette** (rayon de 4 px, cadre d'encre, courbes).

**Gestes signature.** Critique : la balise du résultat s'allume (anneau de la marque, chiffre rouge). Échec : un petit éboulis tombe sous le chiffre. Horloges : segments remplis de la couleur de la marque, filet épaissi quand l'horloge est pleine. Initiative : le combattant actif porte des bandes de balisage. Tous coupés avec les animations réduites.

**Cartes générées.** À l'accueil des campagnes, chaque campagne a une grande carte illustrée par des courbes de niveau dans sa propre teinte (la place de la carte dans la liste) ; l'emblème est posé dans un carré de symbole.

## 3 bis. Mécanismes communs (4.0, apparences-a)

Ce que chaque apparence habille à sa façon, sans toucher au balisage des écrans (`styles/apparences/traitements.css`, en fin de `app.css` ; contrat détaillé dans l'en-tête du fichier).

- **Trois traitements de bloc**, chacun réglé par ses variables : **héroïque** (`--heros-*` : fond, bord, rayon, ombre, ornement en masque, ombre à motif décalée ; un par écran : `.bloc-heros`, `.card.heros`, PV de la fiche, couverture de l'accueil, résultat des dés, session en direct, tour de combat, tête d'une page du wiki) ; **section** (`--section-*` : un titre sur un filet, sans boîte ; toute `.card` titrée d'un écran, `.bloc-section`, l'article du wiki) ; **accessoire** (`--accessoire-*` : encarts, `.kv`, `.card.inner`, `.card.flat`). Les écrans les reçoivent sans classe nouvelle ; `.bloc-heros`, `.bloc-section`, `.bloc-accessoire` servent aux écrans neufs.
- **Héros** : `--t-heros` (40 à 64 px) pour les PV et le chiffre d'un jet de la fiche, `--t-heros-xl` (48 à 72 px) pour le résultat de l'écran des dés, `--t-titre-page` (haut de l'échelle) pour le titre de chaque écran, dans la police de titre (`--heros-chiffre-police`). L'état des PV écrit en mot (« Indemne », « Blessé ») quand aucun état ne s'affiche. Caractéristiques en une **bande** de six colonnes (`--bande-sep`).
- **Portrait généré** (`core/portrait.js`, `portraitGenere`) : un personnage sans image montre ses initiales et l'emblème de sa classe dans le cadre de l'apparence (`--portrait-*`), teinté de sa couleur de joueur (`data-joueur` 1 à 8). La silhouette dessinée (3.1) reste possible (`{ dessin: true }`).
- **Gestes signature** : le résultat porte `data-geste="critique|echec|normal"` et la classe `geste-joue` une seule fois, à l'arrivée du jet (jamais au rendu suivant) ; le chiffre porte `.geste-chiffre` ; la couleur du chiffre d'un critique se règle par `--geste-critique-couleur` (la marque par défaut). Les horloges exposent `data-paliers`, `data-rempli`, `data-plein`, et chaque segment `data-i`. Le combattant actif porte `aria-current="true"`. Toute animation de geste est coupée par `prefers-reduced-motion` et par les animations réduites ou nulles.
- **Matière 2** (filigrane) est le réglage d'un nouveau compte.

## 3 ter. Taille-douce

**Idée.** Un traité gravé sur cuivre. **Papier** le jour (blanc à peine gris, encre noire), **épreuve inversée** la nuit (papier noir, encre claire). La hachure est la seule matière ; un seul rouge, pour l'urgence et le critique. **L'audace** : l'ombre hachurée décalée sous le bloc héroïque.

| Rôle | Jour | Nuit |
|---|---|---|
| Fond | `#f6f6f1` | `#161412` |
| Surface | `#fdfdfa` | `#201d1a` |
| Texte | `#151515` | `#eae6dd` |
| Action (Encre) | `#1d1d1b` | `#e6e1d6` |
| Marque (rouge) | `#a3161f` | `#d8323c` (texte `#ffa3a3`) |

Accents : Encre, Bleu de Prusse, Vert-de-gris, Sépia, Violet d'évêque, Bistre.

**Typographie.** Titres en **Commissioner** variable aux réglages évasés (`FLAR`, `VOLM` : capitales lapidaires), texte et chiffres en **Spectral** (400, 600, 700). **Formes.** Angles vifs ; traits de 1,5 et 2 px (`--trait`, `--trait-fort`), jamais un filet fin seul. **Blocs** : héroïque = cadre gravé gras-maigre (2 px puis 1 px dedans) et ombre hachurée décalée de 7 px ; section = titre gravé sur un filet gras-maigre ; accessoire = petit cadre au trait. **Pictogrammes** remplis de hachures (motifs SVG `#gdg-hachure`, `#gdg-hachure-croisee`, posés par `core/theme.js`). **Portrait** : médaillon gravé, double filet, fond hachuré. **Gestes** : critique = le chiffre s'imprime en rouge avec un foulage ; échec = épreuve doublée ; horloge = secteurs hachurés, hachure croisée quand elle est pleine ; initiative = une **manicule** montre le combattant actif. Matière 0 : plus d'ombre hachurée.

## 3 quater. Codex

**Idée.** Un manuscrit de travail. **Vélin gratté** le jour (gris froid, jamais crème), **scriptorium à la chandelle** la nuit (brun profond, une lueur chaude en haut à gauche). La structure parle par les **rubriques**, pas par des boîtes. **L'audace** : l'or est réservé à une seule chose, la **lettrine** (portrait généré, première lettre d'une entrée longue, chiffre d'un critique), jamais du texte.

| Rôle | Jour | Nuit |
|---|---|---|
| Fond | `#eceae2` | `#1b1510` |
| Surface | `#f6f5f0` | `#251e17` |
| Texte | `#231c17` | `#f0e6d2` |
| Action (Lapis) | `#24479a` | `#a9bcf6` |
| Marque (vermillon) | `#b0261c` | `#c23b28` (texte `#ff9d8a`) |
| Or (lettrine) | `#a87f22` | `#d8b45c` |

Accents : Lapis, Vert-de-gris, Pourpre, Sinople, Azurite, Bistre.

**Typographie.** Titres et rubriques en **Texturina** (une textura dessinée pour l'écran ; jamais en texte courant), texte en **Alegreya** (chiffres alignés pour les comptes). Pas de petites capitales en texte courant. **Blocs** : héroïque = folio à double filet (vermillon au bord, encre dedans) ; section = **rubrique** vermillon précédée d'un pied de mouche (¶) sur une réglure ; accessoire = cartouche au trait. L'onglet ouvert porte un **signet en ruban** ; à l'ordinateur, le panneau d'une page du wiki devient une **glose en marge** (italique, filet vermillon). La lettrine n'orne que les entrées longues (trois paragraphes et plus). **Gestes** : critique = le chiffre se dore ; échec = une tache d'encre s'étale ; horloge = secteurs vermillon ; initiative = un signet devant le combattant actif.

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
- **Retirés en 4.0** : le décor derrière les titres (tableaux), le papier réglé, les doubles filets (sauf comme dessin d'une apparence : cadre gravé de Taille-douce, folio de Codex), le sceau sur les titres, le menu des réglages en boutons-pilules (une simple liste).

## 6. Ce qu'on s'interdit

Crème + serif + terre cuite ; quasi-noir + un seul accent acide ; filets de journal ; kit de cartes SaaS ; surtitres en capitales espacées ; méta-données séparées par des points médians ; « → » après un bouton ; un seul mot accentué dans un titre.

## 7. Ajouter une apparence

1. Son entrée dans `shared/apparences.js` (graines de jour et de nuit, 6 accents, polices, `etat: 'active'`) ; tant qu'elle est « à venir » (`etat: 'a-venir'`), elle n'est jamais proposée. Seule l'apparence par défaut pose aussi ses couleurs de jour sur `:where(:root)`.
2. Son fichier de jetons `styles/apparences/<id>.css` (rayons, ombres, polices, courbes, marques `/* <couleurs générées> */`), puis `node scripts/apparences.mjs` ; `npm test` échoue si un couple ne passe pas ou si le bloc n'est pas à jour.
3. Sa feuille de personnalité `styles/apparences/<id>-perso.css` (matière, dessins, gestes), chargée avec l'apparence : elle règle les variables des trois traitements de bloc et du portrait généré, et habille les gestes signature selon leur contrat (§ 3 bis).
4. Ses polices dans `scripts/fonts.mjs` (`POLICES`) et son encre de carte (`shared/encres.js`, chantier des cartes).

Les anciens thèmes (3.x) restent acceptés partout (préférences, personnages) : `depuisAncienTheme()` les traduit en (apparence, mode, accent, emblème), et la classe `theme-<id>` reste posée sur `<html>`.

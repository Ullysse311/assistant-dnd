# Direction artistique du Grimoire de la Guilde (4.0, « Apparences »)

Cette charte dit à quoi ressemble le Grimoire et comment chaque élément s'y comporte. Tout chantier qui touche à l'apparence la suit ; les agents de revue visuelle (Forge, QA12) la prennent comme grille de lecture. Quand le code et la charte divergent, on corrige l'un ou l'autre dans le même commit : la charte décrit toujours l'état livré. Elle remplace la charte 3.0 « Atelier » (huit familles de thèmes).

Fichiers de référence :
- `shared/apparences.js` : le registre et **le seul endroit des valeurs de la charte** (haut de gamme, étape 0) : jetons communs (`JETONS`), couleurs OKLCH de jour et de nuit de chaque apparence, accents, serif, table de report des accents, couche de correspondance des anciennes variables (`CORRESPONDANCE`), traduction des anciens thèmes, préférences `prefs.look` ;
- `shared/couleurs.js` : OKLCH, échelles de 12 marches, WCAG 2 et APCA ;
- `web/src/styles/apparences/socle.css` : les échelles communes du contrat (bloc généré), la densité, les tailles du téléphone ;
- `web/src/styles/apparences/<apparence>.css` : les variables d'ornement qui restent aux costumes, puis le bloc de couleurs généré (`node scripts/apparences.mjs`, jamais à la main ; `--check` dit si une feuille est en retard) ;
- `web/src/styles/apparences/correspondance.css` : anciennes variables (`--fond`, `--texte`, `--action`, `--brand`, `--ink`, `--elev-*`, `--esp-*`, `--t-*`, polices…) vers les rôles du contrat, en fin d'`app.css` (bloc généré, puis le contraste renforcé et les titres de page en serif) ;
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

**Réglages du joueur** (Réglages → Apparence, `prefs.look`, nettoyé par le serveur) : apparence de jour, apparence de nuit, jour ou nuit (appareil, jour, nuit, à l'heure), couleur des actions (6 par apparence), densité, contraste renforcé, animations (la matière et les repères décoratifs ne se règlent plus depuis l'étape 0 haut de gamme) ; aperçu vivant de jour et de nuit. Posés sur `<html>` avant le premier rendu : `data-apparence`, `data-mode`, `data-accent`, `data-matiere`, `data-densite`, `data-contraste` (et `data-ecritures="sobres"`).

## 2 bis. Haut de gamme, étape 0 (jetons et polices)

Les cinq apparences gardent leurs identifiants (`topo`, `enseigne`, `carnet`, `codex`, `taille-douce`) et prennent les noms, couleurs et polices du prototype haut de gamme : **Atlas** (pierre claire et bleu de Prusse ; serif Literata), **Veillée** / Vigil (charbon chaud et chandelle ; Piazzolla), **Sylve** / Sylvan (sauge et mousse ; Alegreya), **Arcanes** / Arcana (ardoise lavande, nuit d'indigo et d'or ; Brygada 1918), **Estampe** / Print (papier blanc, encre noire, sceau carmin ; Libre Caslon Text). Toutes écrivent l'outil en **Instrument Sans** (variable, romain et italique, latin et latin-ext, dans le socle) ; la serif, en coupe `wght` seule, se charge avec son apparence et sert aux titres de page (`h1`), aux titres héroïques et aux noms de lieux des cartes (`shared/encres.js`).

- **Rôles du contrat** (générés pour chaque apparence et chaque mode) : `--bg`, `--bg-sunk`, `--surface`, `--surface-2`, `--surface-3`, `--line`, `--line-strong`, `--text`, `--text-2`, `--text-3`, `--accent` (+ `-hover`, `-text`, `-soft`, `-line`, `--on-accent`), `--marque`, `--ok`, `--mid`, `--low` (+ `-soft`), `--verre`, `--e-1..3` (ombres), `--halo`, `--serif`, `color-scheme`. Échelles : `--s-1..10` (4 à 64 px), `--r-1..5` (6, 8, 12, 16, 22 px) et `--r-plein`, `--t-12..56`, `--t-m` (15 px à l'ordinateur, 16 px au téléphone), `--dur-1..3`, `--ease`, `--ease-out`.
- **Seuils** (`critique.md` du prototype, testés dans les dix combinaisons et pour chaque accent : `controler()`) : texte ≥ 4,5:1 sur les cinq fonds (`--bg`, `--bg-sunk`, `--surface` 1 à 3) et sur les fonds doux posés sur la page ou une carte, texte principal ≥ 7:1 ; `--marque`, `--accent`, `--mid`, `--bord-fort` et les couleurs de joueurs ≥ 3:1. Écarts au prototype, pour passer : états du jour plus sombres (ok 0,49, mid 0,62, low 0,52), `--text-3` de Veillée et d'Arcanes à 0,52 le jour, marque d'Arcanes à 0,64 le jour.
- **Anciens rôles** : `--danger`, `--succes`, `--avert`, `--info`, `--magie` (et `-doux`, `-plein`, `--sur-…`), `--marque-texte`, `--bord-fort`, `--joueur-1..8` restent calculés (lisibles à 4,5:1 sur leurs fonds doux) ; le reste passe par `correspondance.css`.
- **Accents** : six par apparence ; un accent qui n'existe plus prend la valeur de la table `REPORT_ACCENTS` (Atlas : glace → prusse ; Veillée : laiton → cuivre ; Arcanes : lapis → améthyste).
- **Réglages** : la matière et les repères décoratifs ne se règlent plus ; la valeur enregistrée est lue et ignorée (`data-matiere="0"`, `data-ecritures="sobres"` toujours). Densité et contraste renforcé restent.
- **Icônes de l'outil** : sprite `web/icons/lucide.svg` (Lucide, ISC, trait 1,75), écrit par `node scripts/icones.mjs --lucide`, appelé par `lucide(nom)` de `core/icons.js` ; les icônes de contenu restent celles de game-icons.net.
- **Ce qui reste des costumes** : les sections 3 à 3 sexies décrivent les costumes d'avant ; leurs feuilles `*-perso.css` et `traitements.css` agissent encore là où elles ne dépendent ni de la matière ni des écritures, jusqu'au chantier « composants ». Les noms, couleurs et polices qu'elles citent sont remplacés par ceux de cette section.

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

**Gestes signature.** Critique : la balise du résultat s'allume (anneau de la marque, chiffre rouge). Échec : un petit éboulis tombe sous le chiffre. Horloges : segments remplis de la couleur de la marque, filet épaissi quand l'horloge est pleine. Initiative : le combattant actif porte des bandes de balisage. Créature découverte : la fiche est balisée d'un trait de la marque qui se resserre sur elle, puis s'efface. Tous coupés avec les animations réduites.

**Cartes des campagnes** (4.0.2, accueil-campagnes ; `styles/hall.css`). À l'accueil des campagnes, chaque campagne a une grande carte dont la couverture n'est jamais un aplat vide : l'image publiée retenue par sa couverture, sinon sa carte de région (ou du monde) dessinée comme la carte héroïque de Ce soir, sinon son **sceau** posé sur des courbes de niveau. Le sceau (initiales en serif, ou armoiries de la guilde, cerclées du nom de la campagne et de la guilde) est à l'encre de l'apparence, dans la teinte propre de la campagne (`--hl-teinte` : une couleur de joueur tirée de son identifiant) ; un petit sceau est posé à cheval sur le bord de la couverture. Les faits (rôle, guilde, membres) sont des pastilles séparées ; « En direct » est un point fixe, sans clignotement ; le nom de la campagne est en serif.

## 3 bis. Mécanismes communs (4.0, apparences-a)

Ce que chaque apparence habille à sa façon, sans toucher au balisage des écrans (`styles/apparences/traitements.css`, en fin de `app.css` ; contrat détaillé dans l'en-tête du fichier).

- **Trois traitements de bloc**, chacun réglé par ses variables : **héroïque** (`--heros-*` : fond, bord, rayon, ombre, ornement en masque, ombre à motif décalée ; un par écran : `.bloc-heros`, `.card.heros`, PV de la fiche, couverture de l'accueil, résultat des dés, session en direct, tour de combat, tête d'une page du wiki) ; **section** (`--section-*` : un titre sur un filet, sans boîte ; toute `.card` titrée d'un écran, `.bloc-section`, l'article du wiki) ; **accessoire** (`--accessoire-*` : encarts, `.kv`, `.card.inner`, `.card.flat`). Les écrans les reçoivent sans classe nouvelle ; `.bloc-heros`, `.bloc-section`, `.bloc-accessoire` servent aux écrans neufs.
- **Héros** : `--t-heros` (40 à 64 px) pour les PV et le chiffre d'un jet de la fiche, `--t-heros-xl` (48 à 72 px) pour le résultat de l'écran des dés, `--t-titre-page` (haut de l'échelle) pour le titre de chaque écran, dans la police de titre (`--heros-chiffre-police`) ; au téléphone, sa taille suit la largeur de l'écran et la chasse de la police de titre (`--titre-chasse`, posée par chaque apparence : largeur en em d'un mot de douze lettres) pour qu'un long nom passe à la ligne entre ses mots, en syllabes au besoin, sans jamais couper un mot (finitions-c). L'état des PV écrit en mot (« Indemne », « Blessé ») quand aucun état ne s'affiche. Caractéristiques en une **bande** de six colonnes (`--bande-sep`).
- **Portrait généré** (`core/portrait.js`, `portraitGenere`) : un personnage sans image montre ses initiales et l'emblème de sa classe dans le cadre de l'apparence (`--portrait-*`), teinté de sa couleur de joueur (`data-joueur` 1 à 8). Les variables qui lisent cette couleur (`--pt-teinte`) se posent sur le portrait lui-même (`[data-apparence="<id>"] .pt-genere`), jamais à la racine où elle n'existe pas (finitions-c). La silhouette dessinée (3.1) reste possible (`{ dessin: true }`).
- **Gestes signature** : le résultat porte `data-geste="critique|echec|normal"` et la classe `geste-joue` une seule fois, à l'arrivée du jet (jamais au rendu suivant) ; le chiffre porte `.geste-chiffre` ; la couleur du chiffre d'un critique se règle par `--geste-critique-couleur` (la marque par défaut). Les horloges exposent `data-paliers`, `data-rempli`, `data-plein`, et chaque segment `data-i`. Le combattant actif porte `aria-current="true"`. **Créature découverte** (finitions-c) : la fiche d'un monstre dont les statistiques se voient (`.card.ou-entry` des Règles, `.wk-srd-stats` du bestiaire du wiki) porte `data-geste="decouverte"` ; elle prend `geste-joue` le temps du geste quand elles viennent d'être révélées sous les yeux du membre (un joueur qui les voyait cachées les voit paraître ; le MJ vient de cocher « Révéler »), et chaque apparence y pose son geste, sans rien laisser après lui. Toute animation de geste, pseudo-éléments compris, est coupée par `prefers-reduced-motion` et par les animations réduites ou nulles.
- **Texte sur un plein d'état** (finitions-c) : `--sur-etat`, une seule encre lisible à la fois sur `--danger`, `--succes` et `--avert` (contrôlée par `controler()`) ; `--on-solid`, le nom des écrans d'avant, pointe dessus dans toutes les apparences. Un élément posé sur `--brand` prend `--brand-ink`.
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

**Typographie.** Titres en **Commissioner** variable aux réglages évasés (`FLAR`, `VOLM` : capitales lapidaires), texte et chiffres en **Spectral** (400, 600, 700). **Formes.** Angles vifs ; traits de 1,5 et 2 px (`--trait`, `--trait-fort`), jamais un filet fin seul. **Blocs** : héroïque = cadre gravé gras-maigre (2 px puis 1 px dedans) et ombre hachurée décalée de 7 px ; section = titre gravé sur un filet gras-maigre ; accessoire = petit cadre au trait. **Pictogrammes** remplis de hachures (motifs SVG `#gdg-hachure`, `#gdg-hachure-croisee`, posés par `core/theme.js`). **Portrait** : médaillon gravé, double filet, fond hachuré. **Gestes** : critique = le chiffre s'imprime en rouge avec un foulage ; échec = épreuve doublée ; horloge = secteurs hachurés, hachure croisée quand elle est pleine ; initiative = une **manicule** montre le combattant actif ; créature découverte = la fiche sort de la presse, tirée de haut en bas comme une épreuve. **Matière** (textes propres dans les réglages, `reglages` du registre) : 0 aucune ; 1 « Hachures » (pictogrammes hachurés) ; 2 « Ombres gravées » (par défaut : aussi l'ombre hachurée sous les blocs principaux et le médaillon hachuré des portraits) ; 3 « Partout » (aussi une bande hachurée dans l'en-tête de chaque écran). « Écritures sobres » : des capitales droites au lieu des capitales gravées évasées.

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

**Typographie.** Titres et rubriques en **Texturina** (une textura dessinée pour l'écran ; jamais en texte courant), texte en **Alegreya** (chiffres alignés pour les comptes). Pas de petites capitales en texte courant. **Blocs** : héroïque = folio à double filet (vermillon au bord, encre dedans) ; section = **rubrique** vermillon précédée d'un pied de mouche (¶) sur une réglure ; accessoire = cartouche au trait. L'onglet ouvert porte un **signet en ruban** ; à l'ordinateur, le panneau d'une page du wiki devient une **glose en marge** (italique, filet vermillon). La lettrine n'orne que les entrées longues (trois paragraphes et plus). **Gestes** : critique = le chiffre se dore ; échec = une tache d'encre s'étale ; horloge = secteurs vermillon ; initiative = un signet devant le combattant actif ; créature découverte = la fiche est rubriquée d'un filet vermillon qui la cerne puis se retire. **Matière** (textes propres dans les réglages, `reglages` du registre) : 0 aucune ; 1 « Rubriques » (pied de mouche vermillon devant les titres de section, lueur de chandelle la nuit) ; 2 « Lettrines » (par défaut : aussi la lettrine d'or des longues entrées) ; 3 « Enluminé » (aussi la réglure du manuscrit dans l'en-tête de chaque écran). « Écritures sobres » : des titres de section sobres, avec leur icône, sans pied de mouche.

## 3 quinquies. L'Enseigne (taverne)

**Idée.** Une auberge : **nuit d'auberge** par défaut (bois sombre, lueur de chandelles), **jour de marché** en mode jour (pierre claire, mêmes bois). Le bois n'est qu'au **cadre** (en-tête, barre du bas, rail, bord de l'écran de table) ; les **listes de jeu** (initiative, quêtes, session en cours, ardoise de l'accueil) sont des **ardoises** encadrées de bois et clouées de laiton, écrites à la craie ; le **laiton** est pour les noms (plaque du nom du personnage, médaillon du portrait) et le bouton principal. Le cadre et les ardoises gardent les couleurs de nuit de jour comme de nuit (`scopesNuit`).

| Rôle | Jour | Nuit |
|---|---|---|
| Fond | `#e6e3dc` | `#241a13` |
| Surface | `#f4f2ee` | `#33251b` |
| Texte | `#1a120c` | `#f1e7d3` |
| Action (Laiton) | `#7a5a14` | `#d9b055` |
| Marque | `#8a6518` | `#d9b055` |
| Danger | `#a3261b` | `#ffa393` |
| Cadre de bois | `#3a2a1f` | `#1c130d` |
| Ardoise, craie | `#222b31`, `#eeece6` | idem |

Accents : Laiton, Cuivre, Étain, Vert-de-gris, Verre de bouteille, Prunelle (des métaux et des verres d'auberge).

**Typographie.** Texte et chiffres en **Bitter** (400, 600, 700 ; une slab robuste, lisible à la chandelle) ; **Holtwood One SC** (affiche en bois) **seulement** pour les titres d'écran, le titre de la campagne, le nom du personnage et les initiales du portrait ; **Shantell Sans** (variable, axes `INFM` et `BNCE`) pour la craie, **seulement** sur les ardoises. « Écritures sobres » : la craie passe en Bitter 700, les initiales aussi.

**Formes et profondeur.** Rayons de 2 à 3 px ; pas d'ombre grise : un liseré clair en haut et un chant sombre (une planche), la lumière vient d'en haut (`--lumiere`, matière 2 et 3). Icônes au trait de 2,3 px.

**Traitements de bloc** (mécanismes communs) : héros = la table sous la chandelle (halo de laiton venu d'en haut, liseré de laiton en tête) ; section = un titre sur une planche, une tête de clou bombée devant ; accessoire = un aplat de bois clair ; portrait généré = médaillon de laiton (anneau gravé). Une ardoise reste une ardoise quand l'écran la range parmi les sections ou les héros (`--ardoise-fond`, `--ardoise-bord`, `--ardoise-ombre` repris par `--section-*` et `--heros-*`).

**Matière** (crans nommés dans les réglages : `reglages.matiere` du registre) : 0 les couleurs seules ; 1 « Cadre » : le cadre veiné, les ardoises encadrées, les plaques ; 2 « Clous et chandelles » (par défaut) : les clous de laiton, la lueur des chandelles ; 3 « Bois veiné » : aussi le veinage sur le cadre des ardoises.

**Gestes signature** (mouvement « chope posée » : on pose, léger rebond). Critique : éclat de laiton (anneau et lueur). Échec critique : coup d'éponge (le chiffre s'estompe de côté puis revient, une traînée reste). Horloge : le dernier palier rempli vacille deux fois comme une flamme. Tour d'initiative : la ligne active soulignée d'un trait de craie qui se trace. Créature découverte : la fiche s'écrit à la craie (elle sort d'un voile de poussière). État vide : une chope.

**Couverture** (`--couverture-dessin`) : l'enseigne pendue à sa potence, au trait (jeton gardé, plus lu depuis la 4.0.2 : l'accueil des campagnes montre le sceau de chaque campagne).

## 3 sexies. Carnet de rôdeur (forêt)

**Idée.** Le carnet de terrain d'un rôdeur : **papier aquarelle gris-vert** le jour (jamais crème), **sous-bois** la nuit (vert très sombre, taches de lumière entre les feuilles). Les blocs principaux sont des **fiches de spécimen** (trait d'encre repassé à la main, un bout de ruban adhésif) ; le **lavis** n'est que derrière les pictogrammes et les portraits ; le carnet (notes) est sur papier quadrillé ; l'onglet ouvert est un marque-page.

| Rôle | Jour | Nuit |
|---|---|---|
| Fond | `#eef1e8` | `#172019` |
| Surface | `#fbfcf8` | `#1f2a22` |
| Texte | `#26301f` | `#e2e8da` |
| Action (Mousse) | `#3f6b2e` | `#93c26f` |
| Marque (ocre) | `#94620f` | `#e0b25a` |
| Danger | `#9c2f57` | `#f3a3c3` |

Accents : Mousse, Rivière, Lichen, Myrtille, Écorce, Bruyère.

**Typographie.** Titres écrits à la main en **Shantell Sans** (variable, axes `INFM` 60 et `BNCE` 15, graisse 600), texte et chiffres en **Ysabeau Office** (400, 600, 700, italique pour les noms savants et les citations). « Écritures sobres » : les titres passent en Ysabeau Office 700.

**Formes et profondeur.** Rayons de 2 à 3 px, onglets de 6 px ; ombres courtes teintées de vert ; icônes au trait fin (1,6 px). Titres d'écran un cran plus petits au téléphone (la main est large) et coupés en syllabes.

**Traitements de bloc** : héros = fiche de spécimen (papier clair, trait d'encre double, un peu de travers ; ruban en tête, l'ornement du héros) ; section = pas de boîte, un titre à la main sur un trait d'encre ; accessoire = un cadre tracé au crayon (tirets) ; portrait généré = étiquette de spécimen, lavis de la couleur du joueur derrière les initiales.

**Matière** : 0 les couleurs seules ; 1 « Encre » : les traits d'encre, le quadrillage du carnet, les marque-pages ; 2 « Lavis et ruban » (par défaut) : le ruban, le lavis, le grain du papier, les fougères de la couverture ; 3 « Quadrillé partout » : aussi le quadrillage sous les blocs héroïques.

**Gestes signature** (mouvement « se pose » : la carte se pose, à peine de travers). Critique : une tache de couleur fleurit derrière le chiffre. Échec critique : l'encre bave autour du chiffre. Horloge : le dernier palier se déroule comme une crosse de fougère. Créature découverte : sa fiche (statistiques visibles : `.card.ou-entry` des Règles, `.wk-srd-stats` du bestiaire) porte un bout de ruban ; cachée (cadenas), pas de ruban. Au moment où le MJ la révèle (geste du contrat), la fiche se pose de travers puis se redresse, et le ruban vient l'épingler. État vide : une fougère.

**Couverture** (`--couverture-dessin`) : trois frondes de fougère à l'encre (jeton gardé, plus lu depuis la 4.0.2 : l'accueil des campagnes montre le sceau de chaque campagne).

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
- **Accueil des campagnes** (4.0.2) : le titre à gauche (salut selon l'heure en serif, une ligne du jour juste) avec, à droite, la table de jeu vue de dessus au trait (petite au téléphone, jamais elle ne pousse les campagnes sous la ligne de flottaison) ; de grandes cartes illustrées (une seule campagne : en grand, couverture à gauche au PC) ; dessous, « Une autre table » (créer, rejoindre) à côté de l'essai, en boutons contour ; réglages et déconnexion en pied de page, discrets. Sans campagne : deux phrases et deux chemins.
- **Retirés en 4.0** : le décor derrière les titres (tableaux), le papier réglé, les doubles filets (sauf comme dessin d'une apparence : cadre gravé de Taille-douce, folio de Codex), le sceau sur les titres, le menu des réglages en boutons-pilules (une simple liste).

## 6. Ce qu'on s'interdit

Crème + serif + terre cuite ; quasi-noir + un seul accent acide ; filets de journal ; kit de cartes SaaS ; surtitres en capitales espacées ; méta-données séparées par des points médians ; « → » après un bouton ; un seul mot accentué dans un titre.

## 7. Ajouter une apparence

1. Son entrée dans `shared/apparences.js` (graines de jour et de nuit, 6 accents, polices, `etat: 'active'`) ; tant qu'elle est « à venir » (`etat: 'a-venir'`), elle n'est jamais proposée. Seule l'apparence par défaut pose aussi ses couleurs de jour sur `:where(:root)`. Au besoin : des couleurs **propres** (`propres`, par mode : bois, ardoise, laiton…), leurs **couples contrôlés** (`couplesPropres`, un quatrième élément `'jour'` ou `'nuit'` pour un seul mode) et des **zones de nuit** (`scopesNuit` : sélecteurs qui gardent les rôles de nuit en mode jour, comme le cadre de bois de L'Enseigne ; le générateur écrit leur bloc et `controler()` vérifie les rôles de nuit sur ces couleurs). Des **textes de réglages** propres (`reglages` : les quatre crans de matière, l'aide de la matière, celle de la couleur des actions et celle des repères décoratifs) quand ceux du socle, écrits pour Topo, ne vont pas.
2. Son fichier de jetons `styles/apparences/<id>.css` (rayons, ombres, polices, courbes, marques `/* <couleurs générées> */`), puis `node scripts/apparences.mjs` ; `npm test` échoue si un couple ne passe pas ou si le bloc n'est pas à jour.
3. Sa feuille de personnalité `styles/apparences/<id>-perso.css` (matière, dessins, gestes), chargée avec l'apparence : elle règle les variables des trois traitements de bloc et du portrait généré, et habille les gestes signature selon leur contrat (§ 3 bis).
4. Ses polices dans `scripts/fonts.mjs` (`POLICES`) et son encre de carte (`shared/encres.js`, chantier des cartes).

Les anciens thèmes (3.x) restent acceptés partout (préférences, personnages) : `depuisAncienTheme()` les traduit en (apparence, mode, accent, emblème), et la classe `theme-<id>` reste posée sur `<html>`.

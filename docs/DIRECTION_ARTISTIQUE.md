# Direction artistique du Grimoire de la Guilde (3.0, « Atelier »)

Cette charte dit à quoi ressemble le Grimoire et comment chaque effet s'y comporte. Tout chantier qui touche à l'apparence la suit ; les agents de revue visuelle (Forge, QA12) la prennent comme grille de lecture. Quand le code et la charte divergent, on corrige l'un ou l'autre dans le même commit : la charte décrit toujours l'état livré.

Fichiers de référence : `web/src/themes/base.css` (jetons communs), `web/src/themes/<famille>.css` (une famille et ses thèmes), `web/src/styles/c-*.css` (composants), `web/src/styles/mouvement.css` (jetons et règles du mouvement), `web/src/core/theme.js` (liste des thèmes, famille de chacun), page cachée `#/atelier` (chaque composant dans chaque famille, côte à côte).

## 1. L'idée

**Le carnet commun d'une compagnie, posé sur une table de jeu le soir.** Le Grimoire n'est pas un jeu vidéo ni un site : c'est un objet de table, fait de matières qu'on reconnaît (papier, parchemin, cuir, bois, pierre, velours de nuit), éclairé doucement, lisible d'un coup d'œil à bout de bras.

Trois principes tiennent tout le reste :

1. **La lisibilité d'abord.** Contraste AA partout (texte ≥ 4,5:1, repères d'interface ≥ 3:1), y compris sur une matière et dans l'ambiance de nuit ; cibles d'au moins 44 px ; aucun libellé coupé. Un effet qui gêne la lecture est retiré, pas atténué.
2. **Une seule matière par surface, une seule lumière par écran.** La matière donne le grain, la lumière donne la profondeur ; on n'empile pas trois textures ni trois halos.
3. **Le mouvement explique, il ne décore pas.** Un geste montre d'où vient et où va une chose (un PV perdu, une carte qui s'ouvre) ; il ne fait jamais attendre.

## 2. Les huit familles de thèmes

Les 20 thèmes de la 2.x (21 avec Ren, ajouté en 3.0) sont regroupés en **8 familles**. Une famille fixe la structure : fond et matière, surfaces, encres, typographie, rayons, profondeur, ornements, en-tête. Un thème, c'est **une famille + une couleur d'accent** (et, au besoin, une seconde teinte pour l'en-tête et les ornements) : chaque joueur garde sa couleur, chaque effet n'est réglé et vérifié que huit fois.

Les noms de thème restent acceptés partout (préférences, personnages qui imposent un thème, aperçus) ; rien n'est migré. Une famille porte le nom de son thème « chef de file », et son fichier de styles aussi (`web/src/themes/<chef de file>.css`) : ce fichier contient la famille **et** les accents de ses thèmes. `core/theme.js` donne la famille de chaque thème (`THEMES[].famille`).

| Famille (fichier) | Idée | Matière | Cartes | Thèmes (accent) |
|---|---|---|---|---|
| **Registre** (`registre.css`) | le registre de la compagnie, papier réglé, encre bleu-noir, cire rouge | papier vergé fin | claires | Registre (bleu de Prusse, cire carmin), Clair (sarcelle, cuivre) |
| **Nuit** (`registre-nuit.css`) | le registre lu à la bougie, papier bleu de nuit | papier de nuit, grain doux | sombres | Registre de nuit (bleu pâle, cire rose), Sombre (sarcelle), Alyiosha (mousse) |
| **Parchemin enluminé** (`grimoire.css`) | manuscrit enluminé, lettrines, or | parchemin, fibres et taches | claires | Grimoire enluminé (vermillon, or), Mass Baf' (rouille, en-tête vert), Buttercup (rose, bouton d'or) |
| **Atlas** (`atlas.css`) | carte de cartographe, encre bleue sur papier sépia | papier de carte, quadrillage | claires | Atlas (bleu d'encre, rouge), Aldwyn (or, en-tête bleu ciel), Saz (mousse, terre) |
| **Forge** (`forge.css`) | pierre taillée, métal, braise qui couve | pierre grenue | sombres | Forge (braise), Tobin « Lefty » (laiton), Ren (braise infernale, blé mûr) |
| **Nuit féerique** (`feerique.css`) | bleu de minuit, argent, lucioles | velours constellé | sombres | Nuit féerique (lavande), Joe (violet, turquoise) |
| **Taverne** (`taverne.css`) | comptoir de chêne, ardoise à la craie | bois et ardoise | sombres | Taverne (miel), Le Mimique (cramoisi, or), L'atelier de Lefty (ambre, cuir) |
| **Antre du MJ** (`antre-mj.css`) | chêne sombre, parchemin à la bougie, cire | chêne et parchemin | claires sur fond sombre | L'antre du MJ (cire rouge, bougie), John (vert forêt, argent) |

Le mode **Automatique** reste Registre le jour, Registre de nuit quand l'appareil est en sombre.

### Palette : comment une famille fabrique ses couleurs

Toutes les couleurs sont écrites en **OKLCH** (clarté perçue L, chroma C, teinte H), ce qui garde le contraste quand on change de teinte : une famille fixe les **clartés**, le thème donne les **teintes**.

- Le thème pose `--teinte` et `--chroma` (accent principal), éventuellement `--teinte-2` / `--chroma-2` (ornements, cire, liserés) et `--teinte-tete` (en-tête). Rien d'autre.
- La famille en tire `--brand` (texte et boutons principaux), `--brand-ink`, `--accent`, `--tab-on`, `--focus`, `--motif-color`, `--chip`, l'en-tête, la cire.
- Familles à cartes claires : accent à L ≈ 0,46 (texte sur carte ≥ 4,5:1), encre de bouton presque blanche. Familles sombres : accent à L ≈ 0,80, encre de bouton presque noire. Familles « fond sombre, cartes claires » : accent des cartes à L ≈ 0,46 et `--bg-brand` à L ≈ 0,82 pour les liens posés sur le fond.
- Neutres (fond, surfaces, encres, filets) : propres à la famille, légèrement teintés de sa matière (chaud pour le parchemin, froid pour l'atlas, bleu pour la nuit), jamais de noir ou de blanc purs.
- États : `--ok`, `--warn`, `--bad` gardent leur sens dans toutes les familles (vert, ambre, rouge) ; ils ne servent jamais d'accent.
- **Repli sRGB** : un navigateur sans OKLCH reçoit la palette Registre en hexadécimal (bloc `@supports not (color: oklch(0 0 0))` de `base.css`) : sobre mais lisible.
- Les variables de la 2.x (`--bg`, `--surface`, `--ink`, `--brand`…) restent les noms publics : les feuilles des écrans continuent de les utiliser.

### Contraste

Mesuré par `test/e2e/scenarios/test_themes.py` pour les 21 thèmes, le jour et en ambiance de nuit (couleurs normalisées en sRGB, OKLCH compris), et par la visite des écrans (`low_contrast`). Une matière ne compte pas comme fond « inconnu » : son grain est plafonné (voir 3) et la mesure se fait sur la couleur de la surface.

## 3. Matières (VP2)

Générées en SVG (`feTurbulence`, quelques centaines d'octets chacune, en ligne dans `base.css`), jamais d'image.

- **Où** : le fond de page (`body::before`, déjà la couche `--texture`), les cartes et modules (`.card`, `.wd`), les feuilles, l'en-tête. Pas sur les boutons, les champs, les puces ni les listes (trop petits : du bruit).
- **Combien** : le grain assombrit ou éclaircit la surface de **6 % au plus** (opacité de la couche ≤ 0,06 sur une surface claire, ≤ 0,08 sur une sombre) : le contraste mesuré sur la couleur de la surface reste vrai à 0,2 près. Un nouveau grain vérifie ce plafond (`test/web/atelier.test.js`).
- **Par famille** (`--matiere` pour le fond, `--matiere-carte` pour les surfaces) : vergé fin (Registre), papier de nuit (Nuit), parchemin à fibres (Parchemin), papier de carte (Atlas), pierre (Forge), velours (Nuit féerique), bois veiné et ardoise (Taverne), chêne et parchemin (Antre).
- **Ornements** des éléments importants seulement (au plus un par écran visible) : coins usés (`.c-use`), bord doré (`.c-dore`, filet `--or`), cachet de cire (`.c-cachet`, teinte `--cire`). L'emblème du thème est un cachet dans les familles qui en portent un (Registre, Antre).
- Impression : aucune matière, noir sur blanc (`@media print`).

## 4. Profondeur

Cinq niveaux, chacun en ombres superposées (une ombre de contact nette + une ombre portée douce), teintées par la famille (`--ombre`) :

| Niveau | Jeton | Pour |
|---|---|---|
| 0 | `--prof-0` | posé à plat : listes, champs, cartes « inner » |
| 1 | `--prof-1` | cartes, modules du tableau de bord (= `--elev-1`, `--shadow`) |
| 2 | `--prof-2` | éléments soulevés : survol d'une carte cliquable, bandeau du personnage, menus |
| 3 | `--prof-3` | flottants : feuilles au PC, info-bulles épinglées, bandeau de tour |
| 4 | `--prof-4` | modal plein écran, feuille du bas au téléphone (= `--elev-3`) |

La lumière vient d'en haut à gauche (reflet clair sur l'arête haute, ombre vers le bas). Un élément ne monte jamais de plus d'un niveau au survol.

## 5. Espacement, mise en page

- Grille de **4 px** : `--esp-1` (4) `--esp-2` (8) `--esp-3` (12) `--esp-4` (16) `--esp-5` (20) `--esp-6` (24) `--esp-8` (32) `--esp-10` (40) `--esp-12` (48). `--gap` et `--pad` (2.x) en sont des alias.
- Téléphone d'abord (390 px), puis tablette (820), PC (1366), télévision (1920) ; rien ne déborde à 360 px ni avec le texte agrandi (« XL »).
- Cibles tactiles ≥ 44 px (48 au pavé de PV, 56 au choix).

## 6. Typographie (VP21, VP16)

Treize familles de polices au lieu de trente et une, toutes sous SIL OFL 1.1, hébergées par le Grimoire (`web/fonts`, `scripts/fonts.mjs`), sous-ensemble latin (français complet, œ, €) :

| Famille de thème | Titres | Texte | Chiffres |
|---|---|---|---|
| Registre, Nuit | Bitter | Atkinson Hyperlegible Next | Bitter |
| Parchemin enluminé | Cinzel | EB Garamond | Bitter |
| Atlas | Marcellus SC | Spectral | Spectral |
| Forge | Metamorphous | Alegreya Sans | Alegreya Sans |
| Nuit féerique | Cormorant SC | Mulish | Cormorant SC |
| Taverne | Fredericka the Great | Alegreya Sans | Alegreya Sans |
| Antre du MJ | Almendra SC | Crimson Pro | Crimson Pro |

Impression : toujours Atkinson Hyperlegible Next et Bitter.

- **Échelle fluide** : `--fs-0` à `--fs-6` en `clamp()` entre le téléphone (rapport 1,2) et le PC (1,25) ; corps à 16 px au moins au téléphone ; aucun libellé sous 13 px, sauf ceux de la barre du bas sur un écran plus étroit que 390 px (11,5 px au moins, pour ne pas couper un mot).
- **Titres** : crénage actif, ligatures communes, `text-wrap: balance`, léger resserrement des grands titres (`--titre-approche`).
- **Petites capitales** (`.c-sc`, `--font-sc`) pour les surtitres, en-têtes de tableau et étiquettes de caractéristiques (FOR, DEX…) : la police de titre quand elle est en capitales, sinon des capitales synthétisées espacées.
- **Chiffres gravés** (`.c-grave`, `--font-num`) pour les valeurs clés (CA, PV, DD, résultats de dés) : chiffres alignés et tabulaires, gravure par deux ombres (reflet clair dessous, ombre sombre dessus), jamais plus qu'un relief léger.
- **Respiration de la graisse** au survol des titres cliquables : renfort de trait progressif (`-webkit-text-stroke`, transition courte) en attendant des polices variables (paquets « variable » non installés hors ligne ; à reprendre quand ils le seront). Coupée avec les animations.
- Polices décoratives (titres de Forge, Taverne, Antre) : seulement pour les titres de 19 px et plus, jamais pour un texte courant.
- **Libellés courts** (barre du bas, onglets) : jamais coupés au milieu d'un mot ; un libellé trop long pour sa case rapetisse avec elle (unités de conteneur), selon `--libelle-chasse` de la famille (largeur de dix lettres grasses de sa police, en em).

## 7. Iconographie

- **Tout est original** : icônes au trait 24 × 24 (`core/icons.js`, trait 2 px, extrémités rondes), emblèmes de thème 48 × 48, gravures des états vides 76 × 56 (trait 2 px), matières et ornements procéduraux. Aucune illustration, aucun pictogramme ni logo de l'éditeur ; aucun nom de gamme.
- Une icône accompagne un mot, elle ne le remplace qu'avec un nom accessible.
- Les gravures des états vides sont des dessins au trait d'une seule couleur (`--ornament`), à 75 % d'opacité, jamais porteuses d'information.
- Icône de l'onglet : le blason de la guilde aux couleurs de la famille du thème choisi (`web/icons/famille-*.svg`, posée par `core/theme.js` quand le thème change). L'appli installée et son écran de démarrage gardent l'icône commune du manifeste (un manifeste ne change pas avec le thème de chaque personne sur un même appareil) ; une icône par famille demanderait un manifeste servi par personne, à décider avec le découpage par famille (chantier qa9-vitesse).

## 8. Mouvement (repris de `mouvement.css`, chantier mouvement-gestes)

Jetons : `--mvt-duree-court` (120 ms : retour d'un toucher), `--mvt-duree-moyen` (240 ms : ouverture, glissement), `--mvt-duree-long` (480 ms : transition d'écran, geste complet), `--mvt-courbe-sortie` (`cubic-bezier(.2, .7, .2, 1)` : arrivée qui se pose), `--mvt-courbe-entree` (`cubic-bezier(.4, 0, 1, 1)` : départ), `--mvt-courbe-ressort` (léger dépassement, interrupteurs et compteurs). Les anciens `--ease` et `--dur-1` (120 ms) en sont des alias ; `--dur-2` (200 ms) et `--dur-3` (320 ms) restent pour les petites transitions de l'interface d'avant la 3.0 (pas d'équivalent exact), les nouveaux effets prennent les jetons `--mvt-*`. Tous sont multipliés par `--motion-scale` (réglage « Animations »).

Trois niveaux de mise en scène :

1. **Matière et lumière, permanentes** : grain, profondeur, reflets ; immobiles ou presque (une lueur qui respire au plus toutes les 4 s) ; jamais de clignotement.
2. **Gestes, moins de 0,6 s** : réponse à une action (bouton qui s'enfonce, PV qui défilent, feuille qui monte) ; ne bloquent jamais la saisie ; interrompus par l'action suivante.
3. **Grands moments, 3 à 6 s, rares** : plein écran, au plus un par minute et par personne, réductibles à un éclat dans les réglages, passables d'un toucher, avec leur phrase pour les lecteurs d'écran.

Toujours : version fixe pour « Animations : réduites/aucune » et `prefers-reduced-motion` ; 60 images par seconde sur un téléphone moyen (processeur ralenti ×4 dans Chrome) ; effets lourds chargés à la demande et coupés quand l'onglet est caché ; rien ne bouge plus de 5 s sans moyen de l'arrêter (WCAG 2.2.2).

## 9. Voix sonore

- **Coupée par défaut**, activable par personne (Réglages), comme les vibrations.
- Sons **synthétisés** en Web Audio (aucun fichier) : timbres doux de papier, plume, sceau, bois ; triangle et bruit filtré, jamais de carré strident ; moins de 300 ms pour un geste, volume bas (gain ≤ 0,12).
- Une note qui monte = réussite, deux notes qui tombent = échec ; le critique et l'échec critique ont leur signature ; rien ne joue chez les joueurs pour ce qui ne les concerne pas.
- Ambiance de l'écran de table : seulement les fichiers du MJ et des sons générés.

## 10. Ambiance de nuit (VP42)

Réglage par appareil (`[data-ambient="night"]`), valable dans toutes les familles : la salle est sombre, l'écran devient une **scène éclairée à la bougie**.

- Toute la palette passe en tons de nuit (fonds assombris, encres adoucies et réchauffées, jamais de blanc pur).
- **Vignettage** fixe aux bords de l'écran (assombrit le fond, jamais le texte), **lueur chaude** sous ce qui compte : le bandeau de tour, le bandeau du personnage, la feuille ouverte, le bouton principal.
- La lueur est fixe (niveau 1) ; elle ne « respire » que si les animations sont permises, lentement (≥ 4 s).
- Contraste AA mesuré en nuit comme le jour.

## 11. États vides et erreurs (UX16)

- **Écran vide** : une gravure au trait (originale, propre au sujet), une phrase qui dit ce qui viendra ici, **un exemple** concret (« Par exemple : Hamlin, le passeur du gué ») et **une action** quand l'utilisateur a le droit d'agir (sinon, qui peut le faire). Composant `.c-vide` (`web/src/views/_vide.js`).
- **Erreur** : ce qui s'est passé (cause, sans jargon ni code), ce qu'on peut faire (remède), et le bouton du remède quand il existe (Réessayer, Se reconnecter, Demander au MJ). Composant `.c-erreur` ; textes par cause dans `core/erreurs-aide.js` (réseau coupé, session expirée, droit manquant, introuvable, conflit, trop volumineux, trop de demandes, module éteint, campagne archivée, serveur).

## 12. Composants (VP1)

Feuilles `web/src/styles/c-*.css`, appliquées aux classes existantes (aucune classe ni attribut renommé) :

| Composant | Classes | Feuille |
|---|---|---|
| Bouton | `.btn`, `.iconbtn` | `c-bouton.css` |
| Carte | `.card`, `.wd` | `c-carte.css` |
| Feuille, dialogue | `dialog.sheet`, `.sheet-*` | `c-feuille.css` |
| Jauge | `.bar` | `c-jauge.css` |
| Puce, pastille | `.chip`, `.pill` | `c-puce.css` |
| Onglet | `.ptabs`, `.ptab`, `.seg` | `c-onglet.css` |
| Ruban | `.c-ruban` (nouveau) | `c-ruban.css` |
| Champ | `input`, `select`, `textarea`, `.field`, `.check` | `c-champ.css` |
| Liste | `.list`, `.kv` | `c-liste.css` |
| Bandeau | `.banner`, `.toast` | `c-bandeau.css` |
| Ornements, typographie | `.c-dore`, `.c-use`, `.c-cachet`, `.c-sc`, `.c-grave` | `c-ornement.css` |
| États vides, erreurs | `.c-vide`, `.c-erreur` | `c-vide.css` |

La page **Atelier** (`#/atelier`, membre connecté ; lien dans l'Aide) montre chaque composant dans les huit familles côte à côte : c'est la recette visuelle de référence et la page que capture la Forge (QA9).

## 13. Règles pour les chantiers

- Une couleur nouvelle se dérive des jetons (`color-mix(in oklch, …)`), jamais en dur dans une feuille d'écran.
- Pas d'effet réservé à une famille : un effet a une valeur dans les huit (au besoin plus discrète).
- Aucune bibliothèque ; aucune image matricielle pour une matière ou un ornement.
- Les classes et attributs `data-*` existants ne se renomment pas (les scénarios e2e s'y accrochent).
- Avant de livrer un changement visible : captures 390 et 1366 px dans au moins deux familles (une claire, une sombre) et en ambiance de nuit, et passage de la page Atelier.

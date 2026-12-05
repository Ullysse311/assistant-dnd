/* Passé de personnage (création guidée) : tables ORIGINALES écrites nativement en français et en anglais
   (pas de traduction mot à mot, rien de tiré d'un livre sous droits). Logique pure (sans DOM) : testée par
   test/web/passe.test.js.
   - Chaque table est une liste de paires [fr, en] : le même tirage donne la même idée dans les deux langues.
   - Quelques tables suivent les choix de la création : naissance selon l'espèce, vocation selon la classe,
     événements marquants selon l'historique (en plus des lignes communes).
   - Le français évite les accords au masculin ou au féminin (« tu as vu le jour », pas « tu es né ») : le texte
     convient à tout personnage. Le résultat est un texte libre, que le joueur réécrit à sa guise.
   - storyMarkdown met le tout en forme pour les notes de la fiche (titre, une puce par ligne, puis le texte libre). */

/** Parties du passé, dans l'ordre d'affichage. events est une liste (1 à MAX_EVENTS lignes). */
export const PARTS = ['birth', 'family', 'siblings', 'childhood', 'vocation', 'events', 'bond', 'reason'];
export const MAX_EVENTS = 4;
export const MAX_LINE = 300;
export const MAX_EXTRA = 4000;

const BIRTH = [
  ['Sur une barge qui descendait le fleuve, une nuit de crue.', 'On a river barge drifting downstream, the night the floods came.'],
  ['Dans l’arrière-salle d’une auberge, pendant que toute la salle chantait.', 'In the back room of an inn, while the whole common room was singing.'],
  ['Dans un relais de poste bloqué par la neige, au sommet d’un col.', 'At a coaching inn snowed in at the top of a mountain pass.'],
  ['Sous un étal, en plein jour de grand marché.', 'Beneath a market stall, on the busiest fair day of the year.'],
  ['Dans une ferme isolée, l’année de la meilleure récolte dont on se souvienne.', 'On a lonely farm, in the best harvest year anyone could remember.'],
  ['Dans le dortoir d’un temple, entre deux offices.', 'In a temple dormitory, between two services.'],
  ['À bord d’un navire marchand, à trois jours de toute côte.', 'Aboard a merchant ship, three days from any coast.'],
  ['Dans une ville assiégée, au son des cloches d’alarme.', 'In a city under siege, to the sound of alarm bells.'],
  ['Dans une roulotte de comédiens, quelque part entre deux villages.', 'In a travelling players’ wagon, somewhere between two villages.'],
  ['Au fond d’une mine, pendant le quart de nuit.', 'Deep in a mine, during the night shift.'],
  ['Dans les communs d’un manoir, parmi les domestiques.', 'In the servants’ quarters of a manor house.'],
  ['Un jour d’éclipse, ce que les anciens du village ont jugé de mauvais augure.', 'On the day of an eclipse, which the village elders called an ill omen.'],
  ['Dans un camp de bûcherons, au cœur d’une forêt sans nom.', 'In a woodcutters’ camp, deep in a forest with no name.'],
  ['Dans un quartier pauvre, au-dessus d’une tannerie qui empestait.', 'In a poor district, above a tannery that stank to the heavens.'],
  ['Dans une tour de guet à la frontière, une nuit d’alerte.', 'In a border watchtower, on a night of alarm.'],
  ['Au bord d’une route, et personne n’a jamais su dire où exactement.', 'By the side of a road, and nobody ever agreed exactly where.'],
];
const BIRTH_BY_SPECIES = {
  dragonborn: [
    ['Dans une forteresse de montagne où ton clan garde ses archives.', 'In a mountain stronghold where your clan keeps its records.'],
    ['Pendant un orage si violent que les anciens y ont vu un signe.', 'During a storm so fierce the elders took it for a sign.'],
  ],
  dwarf: [
    ['Dans une salle creusée sous la montagne, à la lueur des forges.', 'In a hall carved beneath the mountain, by the glow of the forges.'],
    ['Dans un comptoir de mineurs, loin de la cité de tes ancêtres.', 'In a miners’ trading post, far from your ancestors’ city.'],
  ],
  elf: [
    ['Dans une clairière où ta famille se rassemble une fois par siècle.', 'In a glade where your family gathers once a century.'],
    ['Dans une ville humaine, ce qui a fait jaser ta famille pendant des décennies.', 'In a human town, which your family gossiped about for decades.'],
  ],
  gnome: [
    ['Dans un terrier encombré d’horloges et de mécanismes à moitié finis.', 'In a burrow cluttered with clocks and half-finished contraptions.'],
    ['Dans l’atelier d’un inventeur, entre deux explosions.', 'In an inventor’s workshop, between two explosions.'],
  ],
  goliath: [
    ['Sur un plateau battu par les vents, au-dessus des nuages.', 'On a windswept plateau above the clouds.'],
    ['Dans un camp d’hiver, au pied d’un glacier.', 'In a winter camp at the foot of a glacier.'],
  ],
  halfling: [
    ['Dans une maison basse au milieu des vergers, le jour de la fête des moissons.', 'In a low house among the orchards, on harvest festival day.'],
    ['Dans une caravane de colporteurs qui ne restait jamais plus d’une saison au même endroit.', 'In a peddlers’ caravan that never stayed anywhere longer than a season.'],
  ],
  human: [
    ['Dans une capitale si grande que personne n’a remarqué ta venue au monde.', 'In a capital so large that nobody noticed you arrive.'],
    ['Dans un village de pêcheurs où tout le monde porte le même nom de famille.', 'In a fishing village where everyone shares the same surname.'],
  ],
  orc: [
    ['Dans un campement de chasseurs, la nuit d’une grande battue.', 'In a hunters’ camp, on the night of a great hunt.'],
    ['Dans une forteresse frontalière que ta famille défendait depuis des générations.', 'In a border fortress your family had defended for generations.'],
  ],
  tiefling: [
    ['Dans une famille qui ne s’attendait pas du tout à tes cornes.', 'Into a family who had not expected the horns at all.'],
    ['Dans un quartier cosmopolite où plus rien n’étonnait personne.', 'In a cosmopolitan quarter where nothing surprised anyone any more.'],
  ],
};
const FAMILY = [
  ['Tes deux parents, aimants et un peu trop protecteurs.', 'Both your parents, loving and a little too protective.'],
  ['Une grand-mère herboriste, qui t’a appris le nom de chaque plante.', 'A herbalist grandmother who taught you the name of every plant.'],
  ['Un oncle contrebandier, aux horaires très irréguliers.', 'A smuggler uncle who kept very irregular hours.'],
  ['Une famille d’accueil nombreuse, bruyante et chaleureuse.', 'A big foster family: loud, crowded and warm.'],
  ['Les prêtres d’un temple, sur les marches duquel tout a commencé.', 'The priests of a temple, on whose steps it all began.'],
  ['Ta mère seule, qui tenait une forge et ne se plaignait jamais.', 'Your mother alone, who ran a forge and never complained.'],
  ['Ton père seul, un ancien soldat qui parlait peu de sa guerre.', 'Your father alone, an old soldier who rarely spoke of his war.'],
  ['Une troupe de comédiens ambulants, tous plus ou moins parents.', 'A troupe of travelling actors, all of them more or less family.'],
  ['Un couple de riches marchands, plus souvent en voyage qu’à la maison.', 'A wealthy merchant couple, more often away than at home.'],
  ['Une bande d’enfants des rues, qui partageaient tout.', 'A gang of street children who shared everything.'],
  ['Un vieux maître artisan, qui t’a confié ses outils dès tes sept ans.', 'An old master craftsperson who trusted you with their tools from the age of seven.'],
  ['Tes deux parents, et une ribambelle de tantes qui avaient toujours un avis.', 'Both your parents, plus a flock of aunts who always had an opinion.'],
  ['Un parent adoptif d’une autre espèce que la tienne, qui n’y a jamais vu un problème.', 'An adoptive parent of another species, who never saw that as a problem.'],
  ['Une famille noble déchue, qui s’accroche à son nom et à ses dettes.', 'A fallen noble family, clinging to its name and its debts.'],
];
const SIBLINGS = [
  ['Aucune : enfant unique, et tout le monde le savait.', 'None: an only child, and everyone knew it.'],
  ['Un frère ou une sœur plus âgée, que tu cherches encore à égaler.', 'An older sibling you still try to live up to.'],
  ['Un frère ou une sœur plus jeune, dont tu te sens responsable.', 'A younger sibling you feel responsible for.'],
  ['Des jumeaux plus jeunes, qui faisaient les quatre cents coups.', 'Younger twins who were nothing but trouble.'],
  ['Trois, éparpillés aux quatre coins du monde.', 'Three, scattered to the four corners of the world.'],
  ['Une ribambelle : sept enfants, et toi au milieu.', 'A whole brood: seven children, and you in the middle.'],
  ['Un demi-frère ou une demi-sœur, dont tu as appris l’existence très tard.', 'A half-sibling you only learned about much later.'],
  ['Deux, à qui tu ne parles plus depuis une dispute d’héritage.', 'Two, and none of you have spoken since a quarrel over an inheritance.'],
];
const CHILDHOOD = [
  ['Tu as passé un été entier à apprivoiser un renard.', 'You spent an entire summer taming a fox.'],
  ['Tu as perdu un pari et dû traverser à pied le lac gelé.', 'You lost a bet and had to walk across the frozen lake.'],
  ['Tu te cachais dans la bibliothèque du bourg pour lire ce qu’on t’interdisait.', 'You hid in the town library to read whatever you were forbidden to.'],
  ['Un incendie a détruit ta maison ; tout le village l’a reconstruite en un mois.', 'A fire destroyed your home; the whole village rebuilt it in a month.'],
  ['Tu as gagné la course de la fête du printemps trois années de suite.', 'You won the spring festival race three years running.'],
  ['Tu suivais les patrouilles de la garde en rêvant de porter leur insigne.', 'You trailed after the town watch, dreaming of wearing their badge.'],
  ['Un vieux conteur t’a confié une histoire qu’il jurait vraie.', 'An old storyteller told you a tale he swore was true.'],
  ['Une nuit passée dans la forêt, loin de chez toi, t’a appris à ne plus craindre le noir.', 'A night lost in the forest, far from home, taught you not to fear the dark.'],
  ['Tu volais des pommes au verger du seigneur, sans jamais te faire prendre.', 'You stole apples from the lord’s orchard and never got caught.'],
  ['Ta meilleure amie de l’époque a disparu du jour au lendemain, sans un mot.', 'Your best friend back then vanished overnight without a word.'],
  ['Tu as soigné un oiseau blessé qui revient encore se poser près de toi.', 'You nursed an injured bird that still comes back to perch near you.'],
  ['Un hiver de disette t’a appris la valeur d’un morceau de pain.', 'One hungry winter taught you the value of a crust of bread.'],
  ['Tu passais tes soirées sur les quais à écouter les marins.', 'You spent your evenings on the docks listening to sailors.'],
  ['Un mage de passage a remarqué quelque chose chez toi, sans jamais dire quoi.', 'A passing mage noticed something about you, but never said what.'],
];
const VOCATION = {
  barbarian: [
    ['Une colère que personne n’arrivait à calmer, jusqu’à ce qu’une ancienne t’apprenne à la diriger.', 'A temper nobody could calm, until an elder taught you where to aim it.'],
    ['Une saison entière dans les terres sauvages : à ton retour, plus rien n’était pareil.', 'A whole season in the wilds; when you came back, nothing was the same.'],
    ['Les chants de guerre de ton peuple, appris avant même de savoir écrire.', 'Your people’s war songs, learned before you could write.'],
    ['Une bataille où ta peur s’est changée en fureur, pour de bon.', 'A battle where your fear turned to fury, for good.'],
  ],
  bard: [
    ['Une voix remarquée dans une taverne par une musicienne de passage.', 'A voice noticed in a tavern by a travelling musician.'],
    ['Un collège de bardes où tu as passé plus de temps à écouter aux portes qu’en cours.', 'A college of bards where you spent more time listening at doors than in lessons.'],
    ['Une vieille chanson de ta grand-mère, dont les mots ont un pouvoir que tu commences à comprendre.', 'An old song of your grandmother’s, whose words hold a power you are only starting to understand.'],
    ['Des années à raconter des histoires pour payer ton repas, jusqu’à ce que les histoires te répondent.', 'Years of telling stories for your supper, until the stories started answering back.'],
  ],
  cleric: [
    ['Un rêve, toujours le même, jusqu’à ce que tu acceptes de l’écouter.', 'A dream, always the same one, until you agreed to listen.'],
    ['Une vie sauvée par une prière que tu ne pensais pas connaître.', 'A life saved by a prayer you didn’t know you knew.'],
    ['Une enfance au service d’un sanctuaire, à balayer les dalles et apprendre les rites.', 'A childhood serving at a shrine, sweeping the flagstones and learning the rites.'],
    ['Une crise de foi, puis un signe impossible à ignorer.', 'A crisis of faith, then a sign impossible to ignore.'],
  ],
  druid: [
    ['Un cercle de pierres où tu allais te cacher, et où quelqu’un t’attendait.', 'A stone circle where you went to hide, and where someone was waiting.'],
    ['Une forêt menacée par les haches, et une promesse faite à ses arbres.', 'A forest threatened by axes, and a promise made to its trees.'],
    ['Une bergère qui parlait aux bêtes, et qui t’a appris à les entendre.', 'A shepherd who spoke to animals, and taught you to hear them.'],
    ['Une tempête que tu as sentie venir trois jours avant tout le monde.', 'A storm you felt coming three days before anyone else.'],
  ],
  fighter: [
    ['Une milice de village où tu étais toujours volontaire.', 'A village militia where you always volunteered first.'],
    ['Un maître d’armes exigeant, qui ne t’a jamais laissé gagner.', 'A demanding weapons master who never once let you win.'],
    ['Des années à garder des caravanes, à apprendre sur le tas.', 'Years guarding caravans, learning on the job.'],
    ['Un tournoi remporté par chance, puis des années à prouver que ce n’en était pas.', 'A tournament won by luck, then years of proving it wasn’t.'],
  ],
  monk: [
    ['Un monastère perché où l’on t’a d’abord appris le silence.', 'A mountain monastery where the first lesson was silence.'],
    ['Un vieux voisin qui faisait ses exercices à l’aube, et que tu as fini par imiter.', 'An old neighbour who exercised at dawn, until you started copying him.'],
    ['Une rixe perdue, et la décision de ne plus jamais être sans défense.', 'A brawl you lost, and the decision never to be defenceless again.'],
    ['Une discipline transmise en secret dans ta famille, de génération en génération.', 'A discipline handed down in secret through your family.'],
  ],
  paladin: [
    ['Un serment prêté au chevet d’une personne mourante.', 'An oath sworn at a dying person’s bedside.'],
    ['Une injustice dont tu as été témoin, et que tu as juré de ne plus jamais tolérer.', 'An injustice you witnessed and swore never to tolerate again.'],
    ['Un ordre de chevalerie qui accepte tout le monde, pourvu qu’on tienne parole.', 'An order of knights that takes anyone, as long as they keep their word.'],
    ['Une lumière apparue pendant que tu protégeais quelqu’un, venue d’on ne sait où.', 'A light that appeared while you were protecting someone, from who knows where.'],
  ],
  ranger: [
    ['Une trappeuse taciturne qui t’a appris à lire les traces avant les lettres.', 'A taciturn trapper who taught you to read tracks before letters.'],
    ['Une frontière à surveiller, et des années de patrouilles solitaires.', 'A frontier to watch, and years of lonely patrols.'],
    ['Une bête qui terrorisait ta vallée, et que tu as fini par traquer.', 'A beast that terrorised your valley, until you hunted it down.'],
    ['Un guide de montagne dont tu as repris le métier et les secrets.', 'A mountain guide whose trade and secrets you took over.'],
  ],
  rogue: [
    ['Une guilde de voleurs qui recrutait parmi les gamins des marchés.', 'A thieves’ guild that recruited among market urchins.'],
    ['Une dette familiale à rembourser, par tous les moyens.', 'A family debt to repay, by any means necessary.'],
    ['Un talent pour les serrures, découvert devant la porte d’un grenier interdit.', 'A knack for locks, discovered at the door of a forbidden attic.'],
    ['Un travail d’espion pour une famille puissante, qui a mal fini.', 'Spy work for a powerful family, which ended badly.'],
  ],
  sorcerer: [
    ['Des étincelles au bout des doigts, le jour de tes dix ans.', 'Sparks at your fingertips on your tenth birthday.'],
    ['Un ancêtre dont on ne prononce pas le nom, et dont le pouvoir s’est réveillé en toi.', 'An ancestor nobody names, whose power woke again in you.'],
    ['Une colère d’enfant qui a fait voler en éclats toutes les vitres de la maison.', 'A childhood tantrum that shattered every window in the house.'],
    ['Une nuit de comète, et une magie que tu n’as jamais demandée.', 'The night of a comet, and magic you never asked for.'],
  ],
  warlock: [
    ['Une voix au fond d’un puits, qui t’a proposé son aide au pire moment.', 'A voice from the bottom of a well, offering help at the worst possible moment.'],
    ['Un livre trouvé dans une malle, et un nom que tu n’aurais pas dû lire à voix haute.', 'A book found in a trunk, and a name you shouldn’t have read aloud.'],
    ['Un marché conclu pour sauver quelqu’un, dont tu paies encore le prix.', 'A bargain struck to save someone, which you are still paying for.'],
    ['Un rêve où une silhouette t’offrait ce que tu voulais, en échange d’une promesse.', 'A dream where a figure offered you what you wanted, in exchange for a promise.'],
  ],
  wizard: [
    ['Un apprentissage auprès d’un mage grincheux, payé en corvées.', 'An apprenticeship with a grumpy mage, paid for in chores.'],
    ['Une académie qui t’a accepté de justesse, sur un dernier examen.', 'An academy that let you in by the skin of your teeth, on a final exam.'],
    ['Un grimoire racheté à un brocanteur qui ignorait tout de sa valeur.', 'A spellbook bought from a junk dealer who had no idea what it was worth.'],
    ['Des nuits entières à recopier des formules à la chandelle.', 'Whole nights spent copying formulas by candlelight.'],
  ],
  any: [
    ['Des années d’apprentissage, de doutes et de petits progrès.', 'Years of training, doubts and small victories.'],
    ['Une rencontre qui a décidé de tout le reste.', 'One meeting that decided everything else.'],
    ['Un talent remarqué par la bonne personne, au bon moment.', 'A talent spotted by the right person at the right time.'],
    ['Un choix fait par nécessité, devenu une passion.', 'A choice made out of necessity that became a calling.'],
  ],
};
const EVENTS = [
  ['Un hiver entier bloqué par la neige dans un refuge, avec des inconnus devenus des amis.', 'A whole winter snowed in at a mountain refuge, with strangers who became friends.'],
  ['Une dette de jeu qui court toujours, auprès de quelqu’un qui n’oublie rien.', 'A gambling debt still outstanding, owed to someone who forgets nothing.'],
  ['Un amour de jeunesse, laissé derrière toi sur un quai.', 'A first love, left behind on a dock.'],
  ['Tu as sauvé un enfant de la noyade ; sa famille te doit tout.', 'You saved a child from drowning; their family owes you everything.'],
  ['Une accusation de vol, injuste ; le vrai coupable court toujours.', 'A false accusation of theft; the real thief is still out there.'],
  ['Un trésor trouvé, puis perdu aux dés le soir même.', 'A treasure found, then lost at dice the same night.'],
  ['Un an de travail sur un chantier naval : tu connais encore un nœud pour chaque usage.', 'A year working in a shipyard; you still know a knot for every purpose.'],
  ['Une épidémie a vidé ton village ; tu fais partie de ceux qui s’en sont sortis.', 'A plague emptied your village; you were one of those who pulled through.'],
  ['Tu as porté des messages pendant une guerre qui n’était pas la tienne.', 'You carried messages in a war that wasn’t yours.'],
  ['Une rencontre avec une créature féerique, qui t’a laissé un cadeau étrange.', 'An encounter with a fey creature, who left you a strange gift.'],
  ['Une rivalité tenace avec quelqu’un de ton âge, qui réussit toujours un peu mieux que toi.', 'A stubborn rivalry with someone your age, who always does slightly better than you.'],
  ['Tu as été témoin d’un crime ; le coupable sait que tu as vu.', 'You witnessed a crime; the culprit knows you saw.'],
  ['Un pèlerinage de plusieurs mois, qui t’a laissé plus de questions que de réponses.', 'A pilgrimage of several months that left you with more questions than answers.'],
  ['Tu as hérité d’une clé dont personne ne connaît la serrure.', 'You inherited a key that fits no known lock.'],
  ['Une nuit en prison, et un compagnon de cellule inoubliable.', 'A night in jail, and an unforgettable cellmate.'],
  ['Un pont s’est effondré sous ta charrette ; tu as tout perdu, sauf la vie.', 'A bridge collapsed under your cart; you lost everything but your life.'],
  ['Une année au service d’une maison noble, dont tu connais désormais tous les secrets.', 'A year in service to a noble house, whose every secret you now know.'],
  ['Une prophétie de foire à ton sujet, que tu fais semblant de ne pas croire.', 'A fairground prophecy about you, which you pretend not to believe.'],
  ['Tu as gagné un concours d’adresse, et tu portes encore la médaille.', 'You won a contest of skill and still wear the medal.'],
  ['Un naufrage, trois jours sur une épave, et un ciel que tu n’oublieras jamais.', 'A shipwreck, three days on the wreckage, and a sky you will never forget.'],
  ['Tu as aidé des réfugiés à franchir une frontière en pleine nuit.', 'You helped refugees cross a border in the dead of night.'],
  ['Un mentor est mort en te confiant une tâche inachevée.', 'A mentor died and left you an unfinished task.'],
  ['Tu as trouvé une ruine ancienne, et tu n’as jamais dit à personne où elle se trouvait.', 'You found an ancient ruin and have never told anyone where it is.'],
  ['Une fête qui a mal tourné ; tu ne sais toujours pas qui a mis le feu à la grange.', 'A party that went wrong; you still don’t know who set the barn on fire.'],
];
const EVENTS_BY_BACKGROUND = {
  acolyte: [
    ['Tu as découvert un texte interdit dans les archives de ton temple.', 'You found a forbidden text in your temple’s archives.'],
    ['Un miracle t’a été attribué, à tort ou à raison.', 'A miracle was credited to you, rightly or wrongly.'],
  ],
  criminal: [
    ['Un coup qui a mal tourné ; ton complice a payé pour toi.', 'A job that went wrong; your partner took the fall for you.'],
    ['Tu tiens un carnet de dettes : celles qu’on te doit, et celles que tu dois.', 'You keep a ledger of debts: the ones owed to you, and the ones you owe.'],
  ],
  sage: [
    ['Tu as corrigé une erreur dans un traité célèbre, et son auteur ne te l’a jamais pardonné.', 'You corrected an error in a famous treatise, and its author never forgave you.'],
    ['Une bibliothèque a brûlé sous tes yeux ; tu as sauvé un seul livre.', 'You watched a library burn and saved a single book.'],
  ],
  soldier: [
    ['Une bataille dont ton unité est la seule à être revenue.', 'A battle your unit was the only one to come back from.'],
    ['Un officier t’a sauvé la vie, et tu ne sais toujours pas comment le remercier.', 'An officer saved your life, and you still don’t know how to repay them.'],
  ],
};
const BOND = [
  ['Une amie d’enfance qui tient une auberge et te garde toujours une chambre.', 'A childhood friend who runs an inn and always keeps a room for you.'],
  ['Une lame ébréchée héritée de ta famille, que tu refuses de faire réparer.', 'A chipped family blade you refuse to have mended.'],
  ['Le village de ton enfance, que tu as juré de protéger.', 'The village you grew up in, which you swore to protect.'],
  ['Un mentor disparu, dont tu cherches la trace.', 'A vanished mentor whose trail you are following.'],
  ['Une lettre jamais envoyée, que tu gardes toujours sur toi.', 'A letter you never sent, and always carry with you.'],
  ['Un vieux cheval de trait, en pension dans une ferme où tu passes dès que tu peux.', 'An old draught horse, boarded at a farm you visit whenever you can.'],
  ['Une promesse faite à un ami mourant, pas encore tenue.', 'A promise made to a dying friend, not yet kept.'],
  ['Un temple en ruine où tu allumes une bougie à chaque passage.', 'A ruined temple where you light a candle every time you pass.'],
  ['Une rivale respectée, que tu espères battre un jour à la loyale.', 'A rival you respect and hope to beat fairly one day.'],
  ['Le carnet de croquis d’une personne aimée, disparue depuis.', 'The sketchbook of someone you loved, who has since disappeared.'],
  ['Une petite maison au bord de la mer, achetée à crédit, où tu comptes finir tes jours.', 'A little house by the sea, bought on credit, where you mean to end your days.'],
  ['D’anciens camarades qui se retrouvent chaque année au même endroit.', 'Old comrades who meet every year in the same place.'],
  ['Un chat errant qui te suit de ville en ville, sans qu’on sache comment.', 'A stray cat that follows you from town to town, nobody knows how.'],
  ['Une dette d’honneur envers une famille qui t’a offert un abri, une nuit dangereuse.', 'A debt of honour to a family who sheltered you on a dangerous night.'],
];
const REASON = [
  ['Retrouver quelqu’un qui a disparu sans laisser d’adresse.', 'To find someone who vanished without a trace.'],
  ['Rembourser une dette avant qu’il ne soit trop tard.', 'To pay off a debt before it’s too late.'],
  ['Voir ce qu’il y a derrière la prochaine colline, puis la suivante.', 'To see what lies beyond the next hill, and the one after that.'],
  ['Prouver à ta famille que tu vaux mieux que ce qu’elle croit.', 'To prove to your family that you’re worth more than they think.'],
  ['Fuir un passé qui finit toujours par te rattraper.', 'To outrun a past that always catches up.'],
  ['Devenir assez riche pour ne plus jamais avoir faim.', 'To become rich enough never to go hungry again.'],
  ['Achever la tâche qu’un mentor n’a pas pu finir.', 'To finish the task a mentor couldn’t complete.'],
  ['Laver ton nom d’une accusation injuste.', 'To clear your name of a false accusation.'],
  ['Protéger ceux qui ne peuvent pas se défendre.', 'To protect those who can’t protect themselves.'],
  ['Comprendre l’étrange pouvoir qui s’éveille en toi.', 'To understand the strange power waking inside you.'],
  ['Écrire un jour le récit de tes exploits, et qu’il soit vrai.', 'To write the story of your deeds one day, and have it be true.'],
  ['Retrouver un objet de famille volé il y a des années.', 'To recover a family heirloom stolen years ago.'],
  ['Parce que la paie était bonne, et versée d’avance.', 'Because the pay was good, and paid in advance.'],
  ['Tenir une promesse faite il y a longtemps.', 'To keep a promise made long ago.'],
];

/** Tables brutes (tests : parité des langues, originalité, tailles). */
export const TABLES = { BIRTH, BIRTH_BY_SPECIES, FAMILY, SIBLINGS, CHILDHOOD, VOCATION, EVENTS, EVENTS_BY_BACKGROUND, BOND, REASON };

const L = (lang) => (lang === 'en' ? 1 : 0);
const pickIdx = (n, rng) => Math.min(n - 1, Math.floor(rng() * n));

/**
 * Idées possibles pour une partie, selon les choix de la création : [[fr, en]].
 * from : { species, classId, background }. Les lignes propres à l'espèce ou à l'historique comptent double.
 */
export function poolOf(part, from = {}) {
  switch (part) {
    case 'birth': { const sp = BIRTH_BY_SPECIES[from.species] || []; return [...BIRTH, ...sp, ...sp]; }
    case 'family': return FAMILY;
    case 'siblings': return SIBLINGS;
    case 'childhood': return CHILDHOOD;
    case 'vocation': return VOCATION[from.classId] || VOCATION.any;
    case 'events': { const bg = EVENTS_BY_BACKGROUND[from.background] || []; return [...EVENTS, ...bg, ...bg]; }
    case 'bond': return BOND;
    case 'reason': return REASON;
    default: return [];
  }
}

/**
 * Une idée tirée pour une partie, dans la langue voulue. o : { from, lang, rng, avoid: [textes déjà là] }.
 * Les textes déjà présents (dans l'une ou l'autre langue) ne ressortent pas tant qu'il reste autre chose.
 */
export function rollPart(part, { from = {}, lang = 'fr', rng = Math.random, avoid = [] } = {}) {
  const pool = poolOf(part, from);
  if (!pool.length) return '';
  const seen = new Set((avoid || []).map((x) => String(x || '').trim()).filter(Boolean));
  const fresh = pool.filter((p) => !seen.has(p[0]) && !seen.has(p[1]));
  const list = fresh.length ? fresh : pool;
  return list[pickIdx(list.length, rng)][L(lang)];
}

/** Passé complet : { birth, family, …, events: [1 à 3 lignes] }. o : { from, lang, rng, events }. */
export function rollStory({ from = {}, lang = 'fr', rng = Math.random, events } = {}) {
  const out = {};
  for (const p of PARTS) {
    if (p === 'events') continue;
    out[p] = rollPart(p, { from, lang, rng });
  }
  const n = Math.max(1, Math.min(MAX_EVENTS, Number.isInteger(events) ? events : 1 + pickIdx(3, rng)));
  out.events = [];
  for (let i = 0; i < n; i++) out.events.push(rollPart('events', { from, lang, rng, avoid: out.events }));
  return out;
}

/** Passé vide (état de départ de la création). */
export const emptyStory = () => ({ birth: '', family: '', siblings: '', childhood: '', vocation: '', events: [], bond: '', reason: '' });

const line = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_LINE);
/** Le passé contient-il au moins une ligne ? */
export const hasStory = (story) => PARTS.some((p) => (p === 'events' ? (story?.events || []).some((x) => line(x)) : line(story?.[p])));

/**
 * Texte Markdown des notes de la fiche. o : { title, label(part) → libellé, extra (texte libre ajouté après) }.
 * Rien n'est écrit pour une ligne vide ; '' si tout est vide.
 */
export function storyMarkdown(story, { title = '', label = (p) => p, extra = '' } = {}) {
  const rows = [];
  for (const p of PARTS) {
    if (p === 'events') { for (const e of story?.events || []) { const x = line(e); if (x) rows.push(`- **${label('event')}.** ${x}`); } continue; }
    const x = line(story?.[p]);
    if (x) rows.push(`- **${label(p)}.** ${x}`);
  }
  const free = String(extra ?? '').replace(/\r\n/g, '\n').trim().slice(0, MAX_EXTRA);
  const parts = [];
  if (rows.length) parts.push([title ? `## ${title}` : '', ...rows].filter(Boolean).join('\n'));
  if (free) parts.push(free);
  return parts.join('\n\n');
}

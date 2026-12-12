/* 4.0 (lot E, chantier immersion-scenes) : scène illustrée à l'écran de table (imm.tv.*), documents montrés en grand
   (imm.doc.*), « Scène en cours » des téléphones (imm.card.*), mode immersion du joueur (imm.*, imm.turn.*, imm.sheet.*),
   bloc « Scène illustrée » de la régie (imm.rg.*), image et titre d'une scène dans le plan (imm.ed.*), réglages
   « Immersion » du compte (imm.set.*). Chaque clé donne [français, anglais] : les deux dictionnaires ont toujours les
   mêmes clés. Anglais 100 % anglais. */
const K = {
  // ------------------------------------------------------------ écran de table
  'imm.tv.sr': ['Scène : {title}.', 'Scene: {title}.'],
  'imm.tv.untitled': ['Scène', 'Scene'],
  // ------------------------------------------------------------ documents montrés en grand
  'imm.doc.lettre': ['Document', 'Document'],
  'imm.doc.carte': ['Illustration', 'Illustration'],
  'imm.doc.affiche': ['Avis', 'Notice'],
  'imm.doc.portrait': ['Portrait', 'Portrait'],
  'imm.doc.vue': ['Lieu', 'Place'],
  'imm.doc.pieces': ['{n} morceaux sur {of}', '{n} of {of} pieces'],
  'imm.doc.missing': ['Morceau manquant', 'Missing piece'],
  'imm.doc.sealSr': ['Le sceau se brise.', 'The seal breaks.'],
  // ------------------------------------------------------------ « Scène en cours » des téléphones
  'imm.card.title': ['Scène en cours', 'Current scene'],
  'imm.card.onTv': ['À l’écran', 'On screen'],
  'imm.card.imgAlt': ['Illustration de la scène : {title}', 'Scene illustration: {title}'],
  // ------------------------------------------------------------ mode immersion
  'imm.title': ['Immersion', 'Immersion'],
  'imm.enter': ['Immersion', 'Immersion'],
  'imm.enterHint': ['Plein écran, sans menus : la scène, ton tour, ta fiche réduite. L’écran reste allumé.', 'Full screen, no menus: the scene, your turn, your short sheet. The screen stays on.'],
  'imm.exit': ['Sortir', 'Exit'],
  'imm.exitHint': ['Pour quitter : « Sortir », Échap, ou glisse la poignée vers le bas.', 'To leave: “Exit”, Esc, or swipe the handle down.'],
  'imm.day': ['Jour', 'Day'],
  'imm.night': ['Nuit', 'Night'],
  'imm.noSession': ['Pas de session en cours', 'No session running'],
  'imm.noScene': ['Le MJ n’a pas encore montré de scène.', 'The GM hasn’t shown a scene yet.'],
  'imm.turn.ready': ['Libre', 'Available'],
  'imm.turn.done': ['C’est fait', 'Done'],
  'imm.turn.yours': ['À toi de jouer !', 'Your turn!'],
  'imm.turn.of': ['Au tour de {name}', '{name}’s turn'],
  'imm.turn.left': ['Touche ce que tu utilises : ce qui reste allumé, c’est ce qu’il te reste.', 'Tap what you use: whatever is still lit is what you have left.'],
  'imm.sheet.none': ['Aucun personnage actif : choisis-en un dans ton espace.', 'No active character: pick one in your space.'],
  'imm.sheet.slots': ['Emplacements de sorts', 'Spell slots'],
  'imm.sheet.res': ['Ressources du jour', 'Daily resources'],
  // ------------------------------------------------------------ régie du MJ
  'imm.rg.title': ['Scène illustrée', 'Illustrated scene'],
  'imm.rg.off': ['Le module « Scènes » est coupé dans cette campagne.', 'The “Scenes” module is off in this campaign.'],
  'imm.rg.shown': ['À l’écran :', 'On screen:'],
  'imm.rg.shownOff': ['Scène en cours des téléphones :', 'Current scene on phones:'],
  'imm.rg.back': ['Revenir à la carte', 'Back to the map'],
  'imm.rg.untitled': ['(sans titre pour la table)', '(no title for the table)'],
  'imm.rg.none': ['Aucune scène en cours : lance une session et commence une scène du plan.', 'No current scene: start a session and begin a scene of the plan.'],
  'imm.rg.cur': ['Scène en cours du plan : {title}', 'Current scene of the plan: {title}'],
  'imm.rg.noImage': ['Elle n’a pas d’image : ajoute-la dans le plan (Scènes), ou publie le lieu avec un portrait.', 'It has no image: add one in the plan (Scenes), or publish the place with a portrait.'],
  'imm.rg.fromPlace': ['image du lieu', 'place image'],
  'imm.rg.show': ['Montrer la scène', 'Show the scene'],
  'imm.rg.tableTitle': ['Titre montré à la table :', 'Title shown to the table:'],
  'imm.rg.auto': ['Montrer la scène dès qu’elle commence', 'Show the scene as soon as it starts'],
  'imm.rg.autoHint': ['Seulement une scène qui a sa propre image. Tu gardes « Revenir à la carte ».', 'Only a scene with its own image. “Back to the map” is still there.'],
  'imm.rg.move': ['Mouvements à l’écran', 'Motion on the screen'],
  'imm.rg.moveHint': ['Caméra lente sur l’image, document qui se pose. Les animations réduites de l’écran les coupent toujours.', 'Slow camera over the image, documents settling in. Reduced motion on the screen always turns them off.'],
  'imm.rg.shownDone': ['Scène montrée à l’écran.', 'Scene shown on the screen.'],
  'imm.rg.backDone': ['L’écran revient à la carte.', 'The screen is back to the map.'],
  // ------------------------------------------------------------ plan : image et titre d'une scène
  'imm.ed.image': ['Image de la scène', 'Scene image'],
  'imm.ed.imageHint': ['Montrée en plein écran à la table quand la scène commence. Elle reste réservée aux MJ jusque-là.', 'Shown full screen to the table when the scene starts. Only GMs see it until then.'],
  'imm.ed.upload': ['Choisir une image', 'Choose an image'],
  'imm.ed.remove': ['Retirer', 'Remove'],
  'imm.ed.alt': ['Image de la scène', 'Scene image'],
  'imm.ed.missing': ['Image introuvable', 'Image not found'],
  'imm.ed.caption': ['Titre montré à la table', 'Title shown to the table'],
  'imm.ed.captionPh': ['Ex. : Le moulin sous l’orage', 'E.g. The mill in the storm'],
  'imm.ed.captionHint': ['Vide : le nom du lieu publié, sinon rien. Le titre de la scène et tes notes ne sortent jamais.', 'Empty: the published place’s name, or nothing. The scene title and your notes never leave.'],
  'imm.ed.bad': ['Choisis une image (PNG, JPEG, WebP, GIF ou AVIF).', 'Choose an image (PNG, JPEG, WebP, GIF or AVIF).'],
  'imm.ed.tooBig': ['Image trop lourde ({n} Mo au plus).', 'Image too large ({n} MB max).'],
  'imm.ed.uploading': ['Envoi de l’image…', 'Uploading the image…'],
  'imm.ed.uploaded': ['Image prête : enregistre la scène.', 'Image ready: save the scene.'],
  'imm.ed.removed': ['Image retirée : enregistre la scène.', 'Image removed: save the scene.'],
  'imm.ed.wait': ['L’image est encore en cours d’envoi.', 'The image is still uploading.'],
  // ------------------------------------------------------------ réglages du compte
  'imm.set.title': ['Immersion', 'Immersion'],
  'imm.set.camera': ['Mouvements de caméra sur les scènes', 'Camera moves on scenes'],
  'imm.set.cameraHint': ['L’image d’une scène glisse lentement.', 'A scene’s image drifts slowly.'],
  'imm.set.entrees': ['Entrées animées des documents', 'Animated document entrances'],
  'imm.set.entreesHint': ['Un document se pose, un sceau se brise.', 'A document settles in, a seal breaks.'],
  'imm.set.hint': ['Sur tes écrans. Les animations réduites (ici ou sur l’appareil) coupent toujours ces mouvements.', 'On your screens. Reduced motion (here or on the device) always turns these off.'],
};
const fr = {};
const en = {};
for (const [k, [f, e]] of Object.entries(K)) { fr[k] = f; en[k] = e; }
export default { fr, en };

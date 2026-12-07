/* 3.0 (chantier mouvement-gestes : VP5, VP6, VP17, VP18, VP20, VP41) : réglages du mouvement, des vibrations et de la
   lumière (préfixe mvt.*). Chaque clé donne [français, anglais] : les deux dictionnaires ont toujours les mêmes clés.
   Anglais 100 % anglais (aucun mot français). */
const K = {
  'mvt.soundsHint': ['Sons d’interface doux : page qu’on tourne, plume, sceau, dés. Coupés par défaut.', 'Soft interface sounds: a turning page, a quill, a seal, dice. Off by default.'],
  'mvt.vibrate': ['Vibrations', 'Vibrations'],
  'mvt.vibrateOn': ['Vibrer brièvement aux gestes', 'Short vibrations on gestures'],
  'mvt.vibrateHint': ['Dégâts, soins, repos long, sceau. Téléphones Android ; coupées par défaut.', 'Damage, healing, long rest, seal. Android phones; off by default.'],
  'mvt.vibrateNone': ['Cet appareil ne sait pas vibrer.', 'This device cannot vibrate.'],
  'mvt.light': ['Lumière', 'Light'],
  'mvt.tiltOn': ['La lumière suit l’inclinaison du téléphone', 'Light follows the tilt of the phone'],
  'mvt.tiltHint': ['Les reflets dorés bougent quand tu penches le téléphone (à la souris, ils suivent le pointeur). Sur iPhone, l’autorisation est demandée une fois.', 'Golden glints move as you tilt the phone (with a mouse, they follow the pointer). On iPhone, permission is asked once.'],
  'mvt.tiltDenied': ['L’appareil n’a pas donné accès à son inclinaison : la lumière reste fixe.', 'The device did not give access to its tilt: the light stays still.'],
  'mvt.tiltNone': ['Cet appareil ne donne pas son inclinaison.', 'This device does not report its tilt.'],
  'mvt.motionHint': ['« Normales » : PV qui défilent, gestes, lumière et en-têtes en relief. « Réduites » : de simples fondus. « Aucune » : rien ne bouge.', '“Normal”: rolling hit points, gestures, light and layered headers. “Reduced”: simple fades. “None”: nothing moves.'],
};
const fr = {};
const en = {};
for (const [k, [f, e]] of Object.entries(K)) { fr[k] = f; en[k] = e; }
export default { fr, en };

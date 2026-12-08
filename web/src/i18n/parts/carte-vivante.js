/* 3.1 (lot 6, chantier carte-vivante : VP8, VP29, VP31, VP32, VP33) : sort et effet d'un gabarit (cv.fx.*), sol choisi par
   le MJ (cv.sol.*), plateau en relief (cv.relief.*). Chaque clé donne [français, anglais] : les deux dictionnaires ont
   toujours les mêmes clés. Anglais 100 % anglais. Types de dégâts par termText(en, fr) dans le code. */
const K = {
  // ------------------------------------------------------------ VP29 : effets de sorts
  'cv.fx.spell': ['Sort (facultatif)', 'Spell (optional)'],
  'cv.fx.spellPh': ['Boule de feu, Projectile magique…', 'Fireball, Magic Missile…'],
  'cv.fx.type': ['Effet', 'Effect'],
  'cv.fx.none': ['Aucun (zone seule)', 'None (area only)'],
  'cv.fx.darts': ['Projectiles', 'Projectiles'],
  'cv.fx.dartsHint': ['0 : une ligne ; 1 à 10 : des projectiles qui filent vers le bout du trait.', '0: a line; 1 to 10: projectiles that fly to the end of the line.'],
  // ------------------------------------------------------------ VP8 : sols
  'cv.sol.label': ['Sol de la carte', 'Map floor'],
  'cv.sol.auto': ['Dalles de pierre (par défaut)', 'Stone flagstones (default)'],
  'cv.sol.pierre': ['Dalles de pierre', 'Stone flagstones'],
  'cv.sol.bois': ['Plancher', 'Wooden floor'],
  'cv.sol.sable': ['Sable', 'Sand'],
  'cv.sol.herbe': ['Herbe', 'Grass'],
  'cv.sol.terre': ['Terre battue', 'Packed earth'],
  // ------------------------------------------------------------ VP33 : relief
  'cv.relief.on': ['Vue en relief', 'Raised view'],
  'cv.relief.off': ['Revenir à la vue de dessus', 'Back to the top view'],
  'cv.relief.onNow': ['Vue en relief : Maj + glisser ou deux doigts pour tourner.', 'Raised view: Shift + drag or two fingers to rotate.'],
  'cv.relief.offNow': ['Vue de dessus.', 'Top view.'],
  'cv.relief.tv': ['Relief', 'Raised view'],
};
const fr = {};
const en = {};
for (const [k, [f, e]] of Object.entries(K)) { fr[k] = f; en[k] = e; }
export default { fr, en };

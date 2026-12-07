/* Outils du SRD 5.2.1 (tables « Tools ») : caractéristique associée, catégorie (artisan, jeu, instrument) et prix.
   Module à part pour que la création (creation.js) et la montée de niveau (progression.js) les partagent sans import circulaire. */
/**
 * @type {(en: string, fr: string, cat: string, gp?: number, extra?: { ab?: string, kind?: string }) => Readonly<{ en: string, fr: string, cat: string, gp?: number, ab?: string, kind?: string }>}
 */
const I = (en, fr, cat, gp, extra = {}) => Object.freeze({ en, fr, cat, ...(gp !== undefined ? { gp } : {}), ...extra });
/** Outils du SRD : caractéristique associée (tables Tools). */
export const TOOLS = Object.freeze({
  'alchemists-supplies': I("Alchemist's Supplies", 'Matériel d’alchimiste', 'tool', 50, { ab: 'int', kind: 'artisan' }),
  'brewers-supplies': I("Brewer's Supplies", 'Matériel de brasseur', 'tool', 20, { ab: 'int', kind: 'artisan' }),
  'calligraphers-supplies': I("Calligrapher's Supplies", 'Matériel de calligraphe', 'tool', 10, { ab: 'dex', kind: 'artisan' }),
  'carpenters-tools': I("Carpenter's Tools", 'Outils de charpentier', 'tool', 8, { ab: 'str', kind: 'artisan' }),
  'cartographers-tools': I("Cartographer's Tools", 'Outils de cartographe', 'tool', 15, { ab: 'wis', kind: 'artisan' }),
  'cobblers-tools': I("Cobbler's Tools", 'Outils de cordonnier', 'tool', 5, { ab: 'dex', kind: 'artisan' }),
  'cooks-utensils': I("Cook's Utensils", 'Ustensiles de cuisinier', 'tool', 1, { ab: 'wis', kind: 'artisan' }),
  'glassblowers-tools': I("Glassblower's Tools", 'Outils de souffleur de verre', 'tool', 30, { ab: 'int', kind: 'artisan' }),
  'jewelers-tools': I("Jeweler's Tools", 'Outils de joaillier', 'tool', 25, { ab: 'int', kind: 'artisan' }),
  'leatherworkers-tools': I("Leatherworker's Tools", 'Outils de tanneur', 'tool', 5, { ab: 'dex', kind: 'artisan' }),
  'masons-tools': I("Mason's Tools", 'Outils de maçon', 'tool', 10, { ab: 'str', kind: 'artisan' }),
  'painters-supplies': I("Painter's Supplies", 'Matériel de peintre', 'tool', 10, { ab: 'wis', kind: 'artisan' }),
  'potters-tools': I("Potter's Tools", 'Outils de potier', 'tool', 10, { ab: 'int', kind: 'artisan' }),
  'smiths-tools': I("Smith's Tools", 'Outils de forgeron', 'tool', 20, { ab: 'str', kind: 'artisan' }),
  'tinkers-tools': I("Tinker's Tools", 'Outils de bricoleur', 'tool', 50, { ab: 'dex', kind: 'artisan' }),
  'weavers-tools': I("Weaver's Tools", 'Outils de tisserand', 'tool', 1, { ab: 'dex', kind: 'artisan' }),
  'woodcarvers-tools': I("Woodcarver's Tools", 'Outils de sculpteur sur bois', 'tool', 1, { ab: 'dex', kind: 'artisan' }),
  'disguise-kit': I('Disguise Kit', 'Kit de déguisement', 'tool', 25, { ab: 'cha' }),
  'forgery-kit': I('Forgery Kit', 'Kit de contrefaçon', 'tool', 15, { ab: 'dex' }),
  'herbalism-kit': I('Herbalism Kit', 'Matériel d’herboriste', 'tool', 5, { ab: 'int' }),
  'navigators-tools': I("Navigator's Tools", 'Instruments de navigateur', 'tool', 25, { ab: 'wis' }),
  'poisoners-kit': I("Poisoner's Kit", 'Kit d’empoisonneur', 'tool', 50, { ab: 'int' }),
  'thieves-tools': I("Thieves' Tools", 'Outils de voleur', 'tool', 25, { ab: 'dex' }),
  dice: I('Dice', 'Dés', 'tool', 0.1, { ab: 'wis', kind: 'gaming' }), dragonchess: I('Dragonchess', 'Échecs draconiques', 'tool', 1, { ab: 'wis', kind: 'gaming' }),
  'playing-cards': I('Playing Cards', 'Cartes à jouer', 'tool', 0.5, { ab: 'wis', kind: 'gaming' }), 'three-dragon-ante': I('Three-Dragon Ante', 'Jeu des trois dragons', 'tool', 1, { ab: 'wis', kind: 'gaming' }),
  bagpipes: I('Bagpipes', 'Cornemuse', 'tool', 30, { ab: 'cha', kind: 'instrument' }), drum: I('Drum', 'Tambour', 'tool', 6, { ab: 'cha', kind: 'instrument' }),
  dulcimer: I('Dulcimer', 'Tympanon', 'tool', 25, { ab: 'cha', kind: 'instrument' }), flute: I('Flute', 'Flûte', 'tool', 2, { ab: 'cha', kind: 'instrument' }),
  horn: I('Horn', 'Cor', 'tool', 3, { ab: 'cha', kind: 'instrument' }), lute: I('Lute', 'Luth', 'tool', 35, { ab: 'cha', kind: 'instrument' }),
  lyre: I('Lyre', 'Lyre', 'tool', 30, { ab: 'cha', kind: 'instrument' }), 'pan-flute': I('Pan Flute', 'Flûte de Pan', 'tool', 12, { ab: 'cha', kind: 'instrument' }),
  shawm: I('Shawm', 'Chalemie', 'tool', 2, { ab: 'cha', kind: 'instrument' }), viol: I('Viol', 'Viole', 'tool', 30, { ab: 'cha', kind: 'instrument' }),
});
/** Ligne d'outil de la fiche (sheet.tools) pour un identifiant du SRD, ou null. */
export const toolEntry = (id) => { const t = TOOLS[id]; return t ? { id, name: t.fr, nameEn: t.en, ability: t.ab, prof: 1 } : null; };
/** Identifiants des outils d'une catégorie ('artisan', 'gaming', 'instrument', 'artisan-or-instrument'). */
export const toolsOf = (kind) => Object.entries(TOOLS).filter(([, t]) => (kind === 'artisan-or-instrument' ? t.kind === 'artisan' || t.kind === 'instrument' : t.kind === kind)).map(([id]) => id);

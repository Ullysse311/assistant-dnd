/* Cartes souvenirs (3.2, lot 9, chantier souvenirs-saison, VP15) : logique pure, sans DOM ni Canvas (testée sous Node,
   test/web/souvenirs.test.js). Le dessin est dans rendu.js, l'ouverture et le téléchargement dans index.js.

   Une carte souvenir est une image de 1080 × 1350 (4:5, celle qu'un téléphone montre en entier) dessinée dans le
   navigateur pour : un critique public (« crit »), un niveau gagné (« level »), un personnage (« character »), la fin
   d'une quête (« quest »), une carte de la rétrospective (« season » : la compagnie ; « player » : un joueur).
   - contenuSouvenir(kind, data, t) : les textes de la carte, tirés d'une LISTE FERMÉE de champs (jamais un champ inconnu :
     ce qui n'est pas prévu ici ne peut pas finir dans l'image) ; data vient de ce que le lecteur voit déjà à l'écran
     (jets publics, quête du groupe, personnage projeté par le serveur) ;
   - souvenirPermis(kind, data) : refuse un critique qui n'est pas public (jet privé ou « au MJ ») et une quête qui n'est
     pas publiée au groupe (QA5 : jamais un secret dans une image) ;
   - miseEnPage(contenu, { mesure }) : opérations de dessin (textes coupés et rapetissés pour tenir dans leur cadre,
     filets, cachet), mesure(texte, taille, police) donnée par l'appelant (Canvas, ou une estimation dans les tests) ;
   - paletteDe(couleurs, sombre) : couleurs de la famille de thème du joueur (lues dans ses jetons par rendu.js), avec
     un repli lisible ; motifDe(famille) : le motif discret de la famille ;
   - nomFichier(contenu, kind) : « souvenir-<genre>-<nom>.png », sans accent ni caractère douteux. */

export const W = 1080;
export const H = 1350;
export const MARGE = 96;
export const KINDS = ['crit', 'level', 'character', 'quest', 'season', 'player'];
/** Emblème du cachet de chaque genre (dessiné par rendu.js). */
export const EMBLEME = { crit: 'd20', level: 'star', character: 'shield', quest: 'scroll', season: 'laurel', player: 'laurel' };

/** Motif discret de chaque famille de thème (charte : une seule matière par surface, effets très discrets). */
const MOTIFS = { registre: 'lignes', 'registre-nuit': 'lignes', grimoire: 'parchemin', atlas: 'quadrillage', forge: 'braises', feerique: 'etoiles', taverne: 'bois', 'antre-mj': 'bougie' };
export const motifDe = (famille) => MOTIFS[famille] || 'lignes';

const txt = (v, max = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

/**
 * Peut-on faire une carte souvenir de ceci ? Un critique seulement d'un jet publié au groupe (ni privé, ni « au MJ »),
 * une quête seulement publiée au groupe ; le reste (niveau, personnage, saison) vient de ce que le lecteur voit déjà.
 */
export function souvenirPermis(kind, data = {}) {
  if (!KINDS.includes(kind)) return false;
  if (kind === 'crit') return data.visibility === 'group' && (data.nat20 === true || data.crit === true || num(data.nat) === 20);
  if (kind === 'quest') return data.visibility === 'group';
  return true;
}

/**
 * Textes de la carte : { surtitre, titre, grand, sousGrand, lignes: [texte], pied }. t(clé, vars) : textes de l'interface.
 * Seuls les champs nommés ici sont lus.
 */
export function contenuSouvenir(kind, data = {}, t = (k) => k) {
  const camp = txt(data.campaign, 60);
  const date = txt(data.date, 40);
  const pied = [camp, date].filter(Boolean).join(' · ');
  switch (kind) {
    case 'crit': {
      const qui = txt(data.character || data.who, 60);
      return { surtitre: t('ss.card.crit.kicker'), titre: qui, grand: String(num(data.total) ?? 20), sousGrand: txt(data.label, 80) || t('ss.card.crit.nat20'), lignes: [t('ss.card.crit.line')], pied };
    }
    case 'level': {
      const classes = (Array.isArray(data.classes) ? data.classes : []).slice(0, 3).map((c) => [txt(c.name, 30), num(c.level)].filter((x) => x != null && x !== '').join(' ')).join(' · ');
      return { surtitre: t('ss.card.level.kicker'), titre: txt(data.name, 60), grand: String(num(data.level) ?? ''), sousGrand: t('ss.card.level.n', { n: num(data.level) ?? '' }), lignes: [classes].filter(Boolean), pied };
    }
    case 'character': {
      const classes = (Array.isArray(data.classes) ? data.classes : []).slice(0, 3).map((c) => txt(c.name, 30)).filter(Boolean).join(' · ');
      const lvl = num(data.level);
      return { surtitre: t('ss.card.char.kicker'), titre: txt(data.name, 60), grand: lvl != null ? String(lvl) : '', sousGrand: lvl != null ? t('ss.card.level.n', { n: lvl }) : '', lignes: [txt(data.species, 40), classes].filter(Boolean), pied };
    }
    case 'quest': {
      const who = (Array.isArray(data.participants) ? data.participants : []).map((x) => txt(x, 30)).filter(Boolean).slice(0, 6);
      return { surtitre: t('ss.card.quest.kicker'), titre: txt(data.title, 90), grand: '', sousGrand: data.reward ? t('ss.card.quest.reward', { reward: txt(data.reward, 80) }) : '', lignes: who.length ? [t('ss.card.quest.with', { names: who.join(', ') })] : [], pied };
    }
    case 'season': {
      const lignes = [];
      if (num(data.nat20)) lignes.push(t('ss.card.season.nat20', { n: num(data.nat20) }));
      if (num(data.quests)) lignes.push(t('ss.card.season.quests', { n: num(data.quests) }));
      if (data.npc) lignes.push(t('ss.card.season.npc', { name: txt(data.npc, 50) }));
      if (data.travel) lignes.push(t('ss.card.season.travel', { dist: txt(data.travel, 30) }));
      return { surtitre: data.year ? t('ss.card.season.kickerYear', { year: num(data.year) }) : t('ss.card.season.kicker'), titre: camp, grand: String(num(data.sessions) ?? 0), sousGrand: t('ss.card.season.sessions', { n: num(data.sessions) ?? 0 }), lignes: lignes.slice(0, 4), pied: date };
    }
    case 'player': {
      const lignes = [];
      if (num(data.sessions) != null) lignes.push(t('ss.card.player.sessions', { n: num(data.sessions) }));
      if (num(data.nat20)) lignes.push(t('ss.card.season.nat20', { n: num(data.nat20) }));
      if (num(data.quests)) lignes.push(t('ss.card.season.quests', { n: num(data.quests) }));
      if (num(data.xp)) lignes.push(t('ss.card.player.xp', { n: num(data.xp) }));
      return { surtitre: data.year ? t('ss.card.season.kickerYear', { year: num(data.year) }) : t('ss.card.season.kicker'), titre: txt(data.name, 60), grand: '', sousGrand: txt(data.characters, 90), lignes: lignes.slice(0, 4), pied };
    }
    default: return { surtitre: '', titre: '', grand: '', sousGrand: '', lignes: [], pied };
  }
}

/** Lignes d'un texte coupé à la largeur w (mesure(texte) en pixels) ; au plus n lignes, « … » si le texte déborde. */
export function couper(texte, w, n, mesure) {
  const mots = String(texte || '').split(/\s+/).filter(Boolean);
  const out = [];
  let cur = '';
  for (const m of mots) {
    const essai = cur ? `${cur} ${m}` : m;
    if (mesure(essai) <= w || !cur) cur = essai; else { out.push(cur); cur = m; }
  }
  if (cur) out.push(cur);
  if (out.length > n) {
    out.length = n;
    let last = out[n - 1];
    while (last.length > 1 && mesure(`${last}…`) > w) last = last.slice(0, -1);
    out[n - 1] = `${last.replace(/[\s,.;:]+$/, '')}…`;
  }
  // un mot seul plus large que le cadre : coupé à la lettre
  return out.map((l) => { let s = l; while (s.length > 1 && mesure(s) > w) s = `${s.slice(0, -2)}…`; return s; });
}

/** Plus grande taille (entre min et max, pas de 2) pour que texte tienne en n lignes de largeur w. */
export function tailleQuiTient(texte, w, n, { max, min }, mesureA) {
  for (let s = max; s > min; s -= 2) {
    const l = couper(texte, w, n + 1, (x) => mesureA(x, s));
    if (l.length <= n && !l.some((x) => x.endsWith('…'))) return s;
  }
  return min;
}

/**
 * Opérations de dessin de la carte (repère 1080 × 1350) : [{ op: 'texte', x, y, texte, taille, police: 'titre'|'corps'|'num',
 * couleur: 'encre'|'doux'|'accent'|'or', align, gras } | { op: 'filet', x1, x2, y, couleur } | { op: 'cachet', x, y, r, embleme }].
 * mesure(texte, taille, police) → largeur en pixels.
 */
export function miseEnPage(c, { mesure, kind = 'crit' } = {}) {
  const ops = [];
  const w = W - MARGE * 2;
  const cx = W / 2;
  let y = MARGE + 120;
  const texte = (t, taille, police, couleur, o = {}) => ops.push({ op: 'texte', x: cx, y, texte: t, taille, police, couleur, align: 'center', ...o });
  if (c.surtitre) { texte(c.surtitre.toUpperCase(), 30, 'corps', 'accent', { espace: 4 }); y += 34; }
  ops.push({ op: 'filet', x1: cx - 180, x2: cx + 180, y, couleur: 'or' });
  y += 100;
  if (c.titre) {
    const m = (s) => (x) => mesure(x, s, 'titre');
    const taille = tailleQuiTient(c.titre, w, 2, { max: 96, min: 48 }, (x, s) => m(s)(x));
    for (const l of couper(c.titre, w, 2, m(taille))) { texte(l, taille, 'titre', 'encre', { gras: true }); y += Math.round(taille * 1.12); }
  }
  y += 30;
  if (c.grand) {
    y += 230;
    texte(c.grand, c.grand.length > 3 ? 220 : 300, 'num', 'accent', { gras: true, grave: true });
    y += 110; // place des chiffres elzéviriens (le 5, le 9 descendent sous la ligne dans certaines polices de thème)
  } else {
    // pas de grand nombre : le cachet prend la place, au centre
    ops.push({ op: 'cachet', x: cx, y: y + 150, r: 120, embleme: EMBLEME[kind] || 'laurel' });
    y += 320;
  }
  if (c.sousGrand) {
    const taille = tailleQuiTient(c.sousGrand, w, 2, { max: 52, min: 30 }, (x, s) => mesure(x, s, 'corps'));
    for (const l of couper(c.sousGrand, w, 2, (x) => mesure(x, taille, 'corps'))) { texte(l, taille, 'corps', 'encre'); y += Math.round(taille * 1.25); }
  }
  y += 24;
  // les lignes s'arrêtent avant le pied de carte (une ligne qui ne tient plus est laissée de côté, jamais tassée)
  const basLignes = c.pied ? H - MARGE - 70 - 24 : H - MARGE - 10;
  let fin = y - 46;
  for (const ligne of (c.lignes || []).slice(0, 4)) {
    const ls = couper(ligne, w, 2, (x) => mesure(x, 36, 'corps'));
    if (y + (ls.length - 1) * 46 + 8 > basLignes) break;
    for (const l of ls) { texte(l, 36, 'corps', 'doux'); fin = y; y += 46; }
    y += 6;
  }
  // cachet de cire en bas (quand il n'est pas déjà au centre et qu'il reste sa place sous le texte)
  const cachetY = H - MARGE - 170;
  if (c.grand && fin + 12 < cachetY - 64 - 8) ops.push({ op: 'cachet', x: cx, y: cachetY, r: 64, embleme: EMBLEME[kind] || 'laurel' });
  if (c.pied) {
    const l = couper(c.pied, w, 1, (x) => mesure(x, 28, 'corps'))[0];
    ops.push({ op: 'filet', x1: MARGE + 40, x2: W - MARGE - 40, y: H - MARGE - 70, couleur: 'or' });
    ops.push({ op: 'texte', x: cx, y: H - MARGE - 24, texte: l, taille: 28, police: 'corps', couleur: 'doux', align: 'center' });
  }
  return ops;
}

/**
 * Vrai si toutes les opérations tiennent dans la carte : aucun texte hors du cadre ni plus large que la marge, aucun
 * texte sur un cachet, aucun texte qui en chevauche un autre (hauteur des lettres ≈ 0,72 de la taille, jambage 0,1).
 */
export function tientDansLaCarte(ops, mesure) {
  const textes = ops.filter((o) => o.op === 'texte');
  const cachets = ops.filter((o) => o.op === 'cachet');
  const haut = (o) => o.y - o.taille * 0.72;
  const bas = (o) => o.y + o.taille * 0.1;
  const dedans = textes.every((o) => o.y > 0 && haut(o) >= MARGE / 2 && o.y <= H - MARGE / 2 && mesure(o.texte, o.taille, o.police) <= W - MARGE * 2 + 1);
  const horsCachets = textes.every((o) => cachets.every((c) => bas(o) < c.y - c.r || haut(o) > c.y + c.r));
  const tries = [...textes].sort((a, b) => a.y - b.y);
  const sansChevauchement = tries.every((o, i) => i === 0 || haut(o) >= bas(tries[i - 1]) - 1);
  return dedans && horsCachets && sansChevauchement;
}

const REPLI = {
  clair: { fond: [244, 238, 226], surface: [252, 249, 242], encre: [33, 30, 26], doux: [92, 84, 74], accent: [34, 72, 120], or: [176, 136, 44], cire: [150, 36, 40] },
  sombre: { fond: [24, 26, 34], surface: [34, 37, 48], encre: [238, 233, 222], doux: [186, 178, 164], accent: [232, 178, 92], or: [214, 176, 92], cire: [170, 58, 64] },
};
/** Luminance relative (sRGB) d'une couleur [r, g, b] 0..255. */
export function luminance([r, g, b]) {
  const f = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
/** Rapport de contraste entre deux couleurs. */
export function contraste(a, b) { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }

/**
 * Palette de la carte : couleurs lues dans les jetons du thème ([r, g, b] ou null), complétées par un repli lisible.
 * Une encre ou un accent qui ne contraste pas assez avec la surface (< 4,5 et < 3) prend le repli.
 */
export function paletteDe(couleurs = {}, sombre = false) {
  const base = REPLI[sombre ? 'sombre' : 'clair'];
  const ok = (v) => Array.isArray(v) && v.length >= 3 && v.slice(0, 3).every((n) => Number.isFinite(n) && n >= 0 && n <= 255);
  const p = {};
  for (const k of Object.keys(base)) p[k] = ok(couleurs[k]) ? couleurs[k].slice(0, 3).map(Math.round) : base[k];
  if (contraste(p.encre, p.surface) < 4.5) { p.encre = base.encre; p.surface = base.surface; }
  if (contraste(p.doux, p.surface) < 3) p.doux = p.encre;
  if (contraste(p.accent, p.surface) < 3) p.accent = p.encre;
  return p;
}

/** Nom du fichier PNG : « souvenir-<genre>-<titre>.png » en minuscules ASCII. */
export function nomFichier(c, kind) {
  const base = String(c?.titre || c?.surtitre || 'grimoire').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'grimoire';
  return `souvenir-${KINDS.includes(kind) ? kind : 'carte'}-${base}.png`;
}

/** Générateur pseudo-aléatoire à graine fixe (grain et motifs de la carte : la même carte donne la même image). */
export function graine(s) {
  let h = 2166136261;
  for (const ch of String(s || 'grimoire')) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  let x = h >>> 0 || 1;
  return () => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
}

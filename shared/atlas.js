// Atlas à plusieurs niveaux (3.1, lot 6, MJ5) : logique pure, partagée par le serveur (services/atlas.js) et le client
// (views/_carte-atlas.js).
//
// Modèle : rien de neuf dans la base. Une carte (entrée « map ») porte son niveau dans data.level (monde, région, ville,
// donjon ; déduit de sa grille quand le MJ ne l'a pas choisi). Une carte en contient une autre quand un de ses repères
// (entrée « pin », enfant de la carte) mène à cette autre carte (data.entryId). Un repère mène aussi bien à une fiche
// du wiki (PNJ, lieu…) : c'est le même lien.
//
// Droits : le graphe se construit avec ce que le lecteur lit déjà (cartes et repères filtrés par le serveur, lien d'un
// repère retiré quand sa cible ne lui est pas lisible : services/cartes.js projectPinData). Un joueur ne voit donc que
// les cartes publiées pour lui (groupe, ou liste choisie qui le contient) et les repères révélés.

/** Niveaux, du plus large au plus précis. */
export const NIVEAUX = Object.freeze(['world', 'region', 'city', 'dungeon']);
/** Rang d'un niveau (0 = monde). */
export const RANG = Object.freeze({ world: 0, region: 1, city: 2, dungeon: 3 });
/** Profondeur maximale d'un chemin (garde-fou : un atlas mal relié ne fait jamais tourner en rond). */
export const PROFONDEUR = 12;

/**
 * Niveau d'une carte : celui choisi (data.level), sinon déduit (génération « région » ou grille d'hexagones : région ;
 * autre grille quadrillée : donjon ; image seule : région).
 * @param {any} data
 * @returns {'world'|'region'|'city'|'dungeon'}
 */
export function niveauDe(data) {
  const lv = data?.level;
  if (typeof lv === 'string' && NIVEAUX.includes(lv)) return /** @type {any} */ (lv);
  const gen = data?.gen?.type;
  if (gen === 'world') return 'world'; // 4.0 (cartes-v4-2) : carte du monde générée
  if (gen === 'town') return 'city'; // 4.0 (lieux-ville) : hameau, village, bourg ou ville générés
  if (gen === 'region' || data?.grid?.kind === 'hex') return 'region';
  if (data?.grid && typeof data.grid === 'object') return 'dungeon';
  return 'region';
}

const fini = (v) => (Number.isFinite(Number(v)) ? Math.min(1, Math.max(0, Number(v))) : 0.5);

/**
 * Graphe de l'atlas tel que le lecteur le voit.
 * @param {{ id: string, title: string, data?: any }[]} cartes cartes lisibles
 * @param {{ id: string, parentId: string, title?: string, data?: any }[]} reperes repères lisibles (lien déjà projeté)
 * @returns {{ v: 1, cartes: { id: string, title: string, niveau: string, parents: string[], enfants: { id: string, pin: string, title: string, x: number, y: number }[] }[], racines: string[] }}
 */
export function construireAtlas(cartes, reperes) {
  const par = new Map();
  for (const c of cartes || []) {
    if (!c?.id || par.has(c.id)) continue;
    par.set(c.id, { id: c.id, title: String(c.title || ''), niveau: niveauDe(c.data), parents: [], enfants: [] });
  }
  const vus = new Set();
  // repères dans un ordre stable (carte, puis id) : même graphe à données égales
  const tri = [...(reperes || [])].filter(Boolean).sort((a, b) => (String(a.parentId) < String(b.parentId) ? -1 : String(a.parentId) > String(b.parentId) ? 1 : String(a.id) < String(b.id) ? -1 : 1));
  for (const p of tri) {
    const de = par.get(p.parentId);
    const vers = par.get(p.data?.entryId);
    if (!de || !vers || de.id === vers.id) continue;
    const cle = `${de.id}>${vers.id}`;
    if (vus.has(cle)) continue; // deux repères vers la même carte : le premier suffit
    vus.add(cle);
    de.enfants.push({ id: vers.id, pin: p.id, title: String(p.title || ''), x: fini(p.data?.x), y: fini(p.data?.y) });
    vers.parents.push(de.id);
  }
  const liste = [...par.values()].sort((a, b) => RANG[a.niveau] - RANG[b.niveau] || a.title.localeCompare(b.title) || (a.id < b.id ? -1 : 1));
  for (const c of liste) c.enfants.sort((a, b) => RANG[par.get(a.id).niveau] - RANG[par.get(b.id).niveau] || a.title.localeCompare(b.title) || (a.id < b.id ? -1 : 1));
  return { v: 1, cartes: liste, racines: liste.filter((c) => !c.parents.length).map((c) => c.id) };
}

/**
 * Chemin d'une racine jusqu'à la carte (fil d'Ariane : monde › région › ville › carte), carte comprise. Parmi les cartes
 * les plus larges d'où l'on peut descendre jusqu'à elle (racines), la plus large d'abord (rang, puis la plus proche,
 * puis le titre) ; le chemin est le plus court. Sans racine (atlas en boucle) : depuis l'ancêtre le plus large.
 * @param {ReturnType<typeof construireAtlas>} atlas
 * @param {string} id
 * @returns {string[]}
 */
export function chemin(atlas, id) {
  const par = new Map((atlas?.cartes || []).map((c) => [c.id, c]));
  if (!par.has(id)) return [];
  const ordre = (a, b) => RANG[a.niveau] - RANG[b.niveau] || a.title.localeCompare(b.title) || (a.id < b.id ? -1 : 1);
  // parcours en largeur vers le haut : distance de chaque ancêtre, et la carte par laquelle il redescend vers id
  const dist = new Map([[id, 0]]);
  const suite = new Map();
  let front = [id];
  while (front.length) {
    const next = [];
    for (const cur of front) {
      const ps = par.get(cur).parents.map((p) => par.get(p)).filter(Boolean).sort(ordre);
      for (const p of ps) {
        if (dist.has(p.id)) continue;
        dist.set(p.id, dist.get(cur) + 1);
        suite.set(p.id, cur);
        next.push(p.id);
      }
    }
    front = next;
  }
  const anc = [...dist.keys()].filter((k) => k !== id).map((k) => par.get(k));
  if (!anc.length) return [id];
  const racines = anc.filter((c) => !c.parents.length);
  const choix = (racines.length ? racines : anc).sort((a, b) => RANG[a.niveau] - RANG[b.niveau] || dist.get(a.id) - dist.get(b.id) || ordre(a, b))[0];
  const out = [choix.id];
  for (let cur = choix.id; cur !== id; ) { cur = suite.get(cur); out.push(cur); } // la distance décroît à chaque pas : fini
  return out.slice(-PROFONDEUR);
}

/**
 * Où mène un pas dans l'atlas : vers une carte plus précise (« in », repère de la carte affichée), plus large (« out »),
 * ou ailleurs (« to », sans lien direct). Sert au sens du zoom.
 * @param {ReturnType<typeof construireAtlas>} atlas
 * @param {string} de
 * @param {string} vers
 * @returns {{ sens: 'in'|'out'|'to', pin: string|null, x: number, y: number }}
 */
export function pas(atlas, de, vers) {
  const par = new Map((atlas?.cartes || []).map((c) => [c.id, c]));
  const a = par.get(de), b = par.get(vers);
  const e = a?.enfants.find((x) => x.id === vers);
  if (e) return { sens: 'in', pin: e.pin, x: e.x, y: e.y };
  const r = b?.enfants.find((x) => x.id === de);
  if (r) return { sens: 'out', pin: r.pin, x: r.x, y: r.y };
  // plus loin dans la même branche : le sens suit le fil d'Ariane
  if (a && b && chemin(atlas, vers).includes(de)) return { sens: 'in', pin: null, x: 0.5, y: 0.5 };
  if (a && b && chemin(atlas, de).includes(vers)) return { sens: 'out', pin: null, x: 0.5, y: 0.5 };
  return { sens: 'to', pin: null, x: 0.5, y: 0.5 };
}

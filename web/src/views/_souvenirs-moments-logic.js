/* Quête accomplie (VP26) et butin qui s'ouvre (VP27) : logique pure (3.2, lot 9, chantier souvenirs-saison), testée sous
   Node (test/web/souvenirs.test.js). Le dessin et les animations sont dans _souvenirs-moments.js (chargé au geste).
   - modeMoment({ motion, gate }) : 'big' (grand moment, compteur commun), 'flash' (simple éclat), 'fixed' (animations
     réduites ou coupées : version fixe, lisible, sans mouvement) ;
   - planQuete / planButin : ordre et durée de chaque temps du moment (grand moment : 3 à 6 s, passable d'un toucher) ;
   - etapesCompteur(total) : les valeurs du compteur d'or, pièce par pièce au début puis par poignées (au plus MAX_PAS) ;
   - orDeRecompense(texte) : pièces d'or lues dans le texte d'une récompense (« 150 po », « 200 gp », « 30 pièces d'or ») ;
   - rareteNorm / rareteDe : rareté d'un objet du butin ; un objet non identifié (unknown) n'en a JAMAIS (son secret est
     gardé : ni lueur, ni nom de rareté) ;
   - nouvellesQuetesFaites(avant, items, moi) : quêtes passées à « terminée » depuis le rendu précédent (le moment se joue
     aussi pour les participants quand le MJ la termine), jamais au premier affichage.
   Aucun hasard : tout vient du butin et de la quête écrits par le MJ. */

export const MAX_PAS = 36;
export const MAX_OBJETS = 8;
export const RARETES = ['common', 'uncommon', 'rare', 'very-rare', 'legendary', 'artifact'];

/** Sorte de moment : 'fixed' dès que les animations ne sont pas « normales », sinon ce que dit le portier (gateMoment). */
export function modeMoment({ motion = 'normal', gate = 'big' } = {}) {
  if (motion !== 'normal') return 'fixed';
  return gate === 'big' ? 'big' : 'flash';
}

/** Valeurs successives du compteur, de 0 (exclu) à total : une par pièce tant qu'il y en a peu, puis par poignées. */
export function etapesCompteur(total, max = MAX_PAS) {
  const n = Math.max(0, Math.round(Number(total) || 0));
  if (!n) return [];
  if (n <= max) return Array.from({ length: n }, (_, i) => i + 1);
  const out = [];
  // les premières pièces une à une, le reste en pas croissants (ressenti d'une pile qui se compte), dernière = total
  const unes = Math.floor(max / 3);
  for (let i = 1; i <= unes; i++) out.push(i);
  const reste = max - unes;
  for (let k = 1; k <= reste; k++) out.push(Math.round(unes + (n - unes) * (k / reste) ** 1.6));
  return [...new Set(out)].filter((v) => v > 0 && v <= n);
}

const OR_RE = /(\d[\d\s.,]*)\s*(?:po\b|p\.o\.|gp\b|pièces? d['’]or|gold(?: pieces?)?\b|mo\b)/i;
/** Pièces d'or lues dans le texte d'une récompense, ou 0. */
export function orDeRecompense(texte) {
  const m = OR_RE.exec(String(texte || ''));
  if (!m) return 0;
  const v = Number(m[1].replace(/[\s.](?=\d{3}\b)/g, '').replace(',', '.'));
  return Number.isFinite(v) && v > 0 ? Math.min(v, 10_000_000) : 0;
}

/** Rareté écrite (« Very Rare », « very-rare », « Très rare ») → identifiant de RARETES, ou null. */
export function rareteNorm(r) {
  const s = String(r || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s*\(\+\d\)$/, '').trim();
  const map = { common: 'common', commun: 'common', uncommon: 'uncommon', 'peu commun': 'uncommon', rare: 'rare', 'very rare': 'very-rare', 'very-rare': 'very-rare', 'tres rare': 'very-rare', legendary: 'legendary', legendaire: 'legendary', artifact: 'artifact', artefact: 'artifact' };
  return map[s] || null;
}
/** Rareté d'un objet du butin pour sa lueur : null pour un objet non identifié (secret gardé) ou sans rareté connue. */
export function rareteDe(it) {
  if (!it || it.unknown) return null;
  return rareteNorm(it.rarity) || (it.magic ? 'magic' : null);
}

/** Pièces du butin en po (pp 10, gp 1, ep 0,5, sp 0,1, cp 0,01), arrondi au centième. */
export function orDuButin(coins = {}) {
  const v = (Number(coins.pp) || 0) * 10 + (Number(coins.gp) || 0) + (Number(coins.ep) || 0) * 0.5 + (Number(coins.sp) || 0) * 0.1 + (Number(coins.cp) || 0) * 0.01;
  return Math.round(v * 100) / 100;
}

/**
 * Plan du moment « quête accomplie » : [{ temps, debut, duree }] (ms). Temps : 'parchemin' (il se déroule), 'sceau' (la
 * cire tombe et scelle), 'envol' (les récompenses volent vers le sac), 'or' (le compteur s'égrène), 'fin'.
 * mode 'flash' : un éclat court (< 0,6 s) ; 'fixed' : tout est posé d'emblée (durée 0).
 */
export function planQuete({ mode = 'big', recompense = false, or = 0 } = {}) {
  if (mode === 'fixed') return [{ temps: 'fin', debut: 0, duree: 0 }];
  if (mode === 'flash') return [{ temps: 'sceau', debut: 0, duree: 500 }, { temps: 'fin', debut: 500, duree: 0 }];
  const out = [{ temps: 'parchemin', debut: 0, duree: 700 }, { temps: 'sceau', debut: 700, duree: 600 }];
  let t = 1300;
  if (recompense) { out.push({ temps: 'envol', debut: t, duree: 800 }); t += 800; }
  if (or > 0) { const d = Math.min(1600, 400 + etapesCompteur(or).length * 40); out.push({ temps: 'or', debut: t, duree: d }); t += d; }
  out.push({ temps: 'fin', debut: Math.max(t + 500, 3000), duree: 0 });
  return out;
}

/**
 * Plan du moment « butin qui s'ouvre » : 'ouverture' (le coffre s'ouvre), un 'objet' par objet (au plus MAX_OBJETS, un
 * toutes les 420 ms, avec sa rareté ; un objet non identifié sort sans lueur), 'or' (les pièces tombent et se comptent),
 * 'fin'. Bornes : 3 à 6 s pour un grand moment.
 */
export function planButin({ mode = 'big', objets = [], or = 0 } = {}) {
  const liste = (objets || []).slice(0, MAX_OBJETS);
  if (mode === 'fixed') return [{ temps: 'fin', debut: 0, duree: 0 }];
  if (mode === 'flash') return [{ temps: 'ouverture', debut: 0, duree: 450 }, { temps: 'fin', debut: 450, duree: 0 }];
  const out = [{ temps: 'ouverture', debut: 0, duree: 800 }];
  let t = 800;
  const pas = liste.length > 5 ? 330 : 420;
  liste.forEach((it, i) => { out.push({ temps: 'objet', debut: t, duree: 500, i, rarete: rareteDe(it) }); t += pas; });
  if (or > 0) { const d = Math.min(1500, 400 + etapesCompteur(or).length * 35); out.push({ temps: 'or', debut: t + 100, duree: d }); t += d + 100; }
  out.push({ temps: 'fin', debut: Math.min(6000, Math.max(t + 600, 3000)), duree: 0 });
  return out;
}

/** Durée totale d'un plan (début de « fin »). */
export const dureePlan = (plan) => (plan || []).reduce((m, x) => Math.max(m, x.debut + x.duree), 0);

/**
 * Quêtes passées à « terminée » depuis le dernier rendu : avant = Map(id → statut) mise à jour sur place. Au premier
 * passage (avant vide), rien n'est rendu. moi : seules les quêtes où je participe (ou que je viens de terminer moi-même,
 * jouées par l'appelant) comptent ; [] si moi est vide.
 */
export function nouvellesQuetesFaites(avant, items, moi) {
  const premier = avant.size === 0;
  const out = [];
  for (const e of items || []) {
    const st = e?.data?.status || 'open';
    const prev = avant.get(e.id);
    avant.set(e.id, st);
    if (premier || prev === undefined || prev === st || st !== 'done') continue;
    if (moi && Array.isArray(e.data?.participants) && e.data.participants.includes(moi) && e.visibility === 'group') out.push(e);
  }
  return out;
}

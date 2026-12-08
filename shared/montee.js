/* Montée de niveau cinématique (3.1, VP22) : décisions pures, partagées par le client (core/cinema.js, views/_montee.js)
   et les tests. Le moment se joue sur l'événement « niveau gagné » du lot 4 (avis temps réel `character` d'un de mes
   personnages dont le niveau monte), une seule fois par niveau et par appareil, même quand la réponse de la requête et
   l'avis temps réel arrivent tous les deux, ou après une annulation suivie d'un rétablissement. */

/** Durée du grand moment (millisecondes) ; version courte (« un simple éclat ») ; version fixe affichée. */
export const MONTEE_MS = 5000;
export const MONTEE_ECLAT_MS = 1400;
export const MONTEE_FIXE_MS = 7000;
/** Cartes d'aptitudes montrées au plus (les autres : « et N de plus »). */
export const MONTEE_CARTES = 4;

/**
 * Suivi des niveaux vus sur cet appareil. noter(id, niveau) : niveau connu avant un geste (s'il n'est pas déjà connu) ;
 * voir(id, niveau) : rend { from, to } la première fois qu'un niveau plus haut que le dernier vu arrive, sinon null
 * (premier niveau vu, même niveau, niveau qui baisse, niveau déjà fêté).
 */
export function suiviNiveaux() {
  /** @type {Map<string, number>} */
  const vus = new Map();
  const fetes = new Set();
  return {
    /** @param {string} id @param {any} niveau */
    noter(id, niveau) { const n = Number(niveau) || 0; if (id && n > 0 && !vus.has(id)) vus.set(id, n); },
    /** @param {string} id @param {any} niveau @returns {{ from: number, to: number } | null} */
    voir(id, niveau) {
      if (!id) return null;
      const n = Number(niveau) || 0;
      const avant = vus.get(id);
      vus.set(id, n);
      if (avant == null || !(n > avant) || avant <= 0) return null;
      const k = `${id}:${n}`;
      if (fetes.has(k)) return null;
      fetes.add(k);
      return { from: avant, to: n };
    },
    /** Niveau connu (ou undefined). @param {string} id */
    connu(id) { return vus.get(id); },
  };
}

/**
 * Façon de jouer le moment : 'fixed' (animations réduites ou coupées), 'flash' (déjà un grand moment cette minute, ou
 * grands moments réduits à un éclat), 'big'.
 * @param {{ motion?: string, gate?: 'big'|'flash' }} o motion : 'normal' | 'reduced' | 'none' ; gate : gateMoment()
 */
export function modeMontee({ motion = 'normal', gate = 'big' } = {}) {
  if (motion !== 'normal') return 'fixed';
  return gate === 'flash' ? 'flash' : 'big';
}

/**
 * Cartes des nouvelles aptitudes : au plus MONTEE_CARTES, sans doublon ni nom vide ; plus = le nombre laissé de côté.
 * @param {any[]} features [{ en, fr, id? }]
 */
export function cartesMontee(features = [], max = MONTEE_CARTES) {
  const seen = new Set();
  const all = (Array.isArray(features) ? features : []).filter((f) => {
    const k = String(f?.id || f?.en || f?.fr || '').trim().toLowerCase();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { cartes: all.slice(0, max), plus: Math.max(0, all.length - max) };
}

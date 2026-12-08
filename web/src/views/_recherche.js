/* Recherche instantanée (3.1, lot 6, UX11) : partagée par l'écran Recherche (views/recherche.js) et la palette (Ctrl+K,
   core/palette.js). Sans DOM (testée sous Node) :
   - chercheur() : une requête à la fois (celle d'une saisie dépassée est annulée), courte pause entre deux frappes
     (débit limité), réponses gardées un moment (revenir en arrière dans la saisie est immédiat) ;
   - FILTRES, urlRecherche() : filtres de l'écran (type de résultat, auteur, soirée) traduits en paramètres de GET …/search ;
   - surligne() : texte échappé avec les passages trouvés en <mark> (positions données par le serveur : accents et fautes
     compris, jamais recalculées ici). */

/** Filtres « type de résultat » de l'écran Recherche, dans l'ordre des puces. */
export const FILTRES = ['tout', 'wiki', 'fil', 'notes', 'commentaires', 'regles', 'fiches'];
/** Types d'entrée de la puce « Wiki » (base commune). */
export const TYPES_WIKI = ['npc', 'place', 'faction', 'item', 'quest', 'creature', 'clue', 'rumor', 'theory', 'map', 'pin', 'loot', 'handout', 'quote', 'collection', 'question'];

/** Paramètres de GET …/search pour un filtre (kinds : groupes, types : types d'entrée, srd : noms des fiches des règles). */
export function paramsFiltre(filtre) {
  switch (filtre) {
    case 'wiki': return { kinds: 'e,c', types: TYPES_WIKI.join(','), srd: '0' };
    case 'fil': return { kinds: 'e,c', types: 'event,session', srd: '0' };
    case 'notes': return { kinds: 'e,c', types: 'note', srd: '0' };
    case 'commentaires': return { kinds: 'c', srd: '0' };
    case 'regles': return { kinds: 'r' };
    case 'fiches': return { kinds: 'f', srd: '0' };
    default: return {};
  }
}

/**
 * Chemin de la recherche. base : chemin de la campagne (ctx.path('')) ; o : { q, filtre, auteur, session, limit }.
 * Une soirée ou un auteur choisis : ni règles ni noms des fiches (le serveur les écarte aussi).
 */
export function urlRecherche(base, { q, filtre = 'tout', auteur = '', session = '', limit = 40 } = {}) {
  const p = new URLSearchParams();
  p.set('q', String(q ?? ''));
  p.set('limit', String(limit));
  for (const [k, v] of Object.entries(paramsFiltre(filtre))) p.set(k, v);
  if (auteur) p.set('author', auteur);
  if (session) p.set('session', session);
  if ((auteur || session) && !p.has('srd')) p.set('srd', '0');
  return `${base}/search?${p}`;
}

/**
 * Texte échappé, passages [[début, fin], …] (positions UTF-16 dans `texte`) entourés de <mark>. Passages qui se
 * chevauchent ou hors du texte : ignorés.
 * @param {(s: string) => string} esc @param {string} texte @param {[number, number][]} [hl]
 */
export function surligne(esc, texte, hl = []) {
  const s = String(texte ?? '');
  let out = '';
  let at = 0;
  for (const [a, b] of [...(hl || [])].sort((x, y) => x[0] - y[0])) {
    if (!(a >= at && b > a && b <= s.length)) continue;
    out += esc(s.slice(at, a)) + `<mark>${esc(s.slice(a, b))}</mark>`;
    at = b;
  }
  return out + esc(s.slice(at));
}

/**
 * Chercheur pour un champ de saisie. get(url, { signal }) : la requête (api.get). lancer(url, rappel) : rappel(erreur,
 * données, url) une seule fois, pour la DERNIÈRE saisie seulement (les réponses en retard sont jetées, la requête
 * dépassée est annulée). Réponse gardée depuis moins de `duree` ms : rendue tout de suite, sans requête (au-delà, une
 * écriture a pu changer les résultats : redemandée).
 * @param {{ get: (url: string, o: { signal: AbortSignal }) => Promise<any>, delai?: number, garde?: number, duree?: number, maintenant?: () => number, setTimer?: Function, clearTimer?: Function }} o
 */
export function chercheur({ get, delai = 120, garde = 40, duree = 20000, maintenant = Date.now, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let timer = null;
  let ctl = null;
  let n = 0;
  let derniere = '';
  const cache = new Map();
  const garder = (url, data) => { cache.delete(url); cache.set(url, { data, at: maintenant() }); while (cache.size > garde) cache.delete(cache.keys().next().value); };
  const gardee = (url) => { const c = cache.get(url); if (c && maintenant() - c.at > duree) cache.delete(url); return cache.get(url); };
  const stats = { requetes: 0, annulees: 0, gardees: 0 };
  return {
    stats,
    /** Dernière adresse demandée. */
    get derniere() { return derniere; },
    lancer(url, rappel) {
      const seq = ++n;
      derniere = url;
      if (timer) { clearTimer(timer); timer = null; }
      const c = gardee(url);
      if (c) {
        if (ctl) { ctl.abort(); ctl = null; stats.annulees++; }
        stats.gardees++;
        rappel(null, c.data, url);
        return;
      }
      timer = setTimer(async () => {
        timer = null;
        if (ctl) { ctl.abort(); stats.annulees++; }
        const mine = new AbortController();
        ctl = mine;
        stats.requetes++;
        try {
          const data = await get(url, { signal: mine.signal });
          if (seq !== n || mine.signal.aborted) return;
          garder(url, data);
          rappel(null, data, url);
        } catch (e) {
          if (seq !== n || mine.signal.aborted) return;
          rappel(e, null, url);
        } finally { if (ctl === mine) ctl = null; }
      }, delai);
    },
    /** Oublie la saisie en cours (requête annulée, aucun rappel). */
    annuler() { n++; derniere = ''; if (timer) { clearTimer(timer); timer = null; } if (ctl) { ctl.abort(); ctl = null; stats.annulees++; } },
    /** Oublie les réponses gardées (une écriture a pu changer les résultats). */
    vider() { cache.clear(); },
  };
}

/* Wiki écrit à plusieurs en direct (3.1, lot 6, BK8) : la session d'un éditeur, sans DOM (testée sous Node,
   test/web/coedition.test.js). Elle tient la copie locale du document (shared/coedition.js), transforme chaque saisie
   en opérations, les envoie par petits lots (une requête à la fois, ~120 ms de regroupement), applique celles des
   autres, garde les curseurs des autres éditeurs, annule et rétablit SES gestes seulement (annulation sélective : ce
   que les autres ont écrit reste).
   Hors ligne : les opérations attendent (et sont gardées dans le stockage de l'onglet) ; au retour du réseau (flux
   rouvert, « online »), la session rejoint le document et les renvoie (déjà appliquées : sans effet). Document recréé
   entre-temps (autre génération) : fusion à trois voies (fusionner) de ce que l'éditeur avait, du dernier texte connu du
   serveur et du texte actuel, puis reprise. */
import { Doc, compacter, fusionner, nouveauSite, SITE_RE } from '../../../shared/coedition.js';
import { esc } from '../core/util.js';

/** Nombre de couleurs d'éditeurs (classes cw-c-0 … cw-c-7 de styles/coedition.css). */
export const COULEURS = 8;
/** Couleur d'un éditeur : la même pour une personne partout (hachage de son identifiant). @param {string} userId */
export function couleurDe(userId) {
  let h = 2166136261;
  for (const ch of String(userId || '')) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0) % COULEURS;
}

/**
 * HTML du calque : le texte (transparent), les sélections des autres surlignées à leur couleur, leurs curseurs avec
 * leur prénom. autres : [{ site, name, couleur, debut, fin }] (positions dans `texte`).
 * @param {string} texte @param {any[]} autres
 */
export function calqueHtml(texte, autres) {
  const s = String(texte ?? '');
  const vus = autres.filter((a) => a.debut != null && a.fin != null).map((a) => ({ ...a, d: Math.min(a.debut, a.fin, s.length), f: Math.min(Math.max(a.debut, a.fin), s.length), c: Math.min(a.fin, s.length) }));
  const bornes = [...new Set([0, s.length, ...vus.flatMap((a) => [a.d, a.f, a.c])])].sort((x, y) => x - y);
  let out = '';
  for (let k = 0; k < bornes.length; k++) {
    const p = bornes[k];
    for (const a of vus) if (a.c === p) out += `<span class="cw-car cw-c-${a.couleur}" data-n="${esc(a.name || '?')}"></span>`;
    if (k === bornes.length - 1) break;
    const morceau = s.slice(p, bornes[k + 1]);
    const sel = vus.find((a) => a.d <= p && a.f >= bornes[k + 1] && a.f > a.d);
    out += sel ? `<span class="cw-sel cw-c-${sel.couleur}">${esc(morceau)}</span>` : esc(morceau);
  }
  // une ligne vide finale garde sa hauteur (comme dans la zone de texte)
  return out + '​';
}

/**
 * HTML du bandeau des éditeurs : état (« en direct », « hors ligne ») puis les autres éditeurs, chacun à sa couleur
 * avec son prénom. `tr` : la fonction de traduction (t). @param {string} etat @param {any[]} autres @param {(k: string) => string} tr
 */
export function barreHtml(etat, autres, tr) {
  const e = etat === 'offline' ? `<span class="cw-etat warn">${esc(tr('rwd.co.offline'))}</span>` : etat === 'on' ? `<span class="cw-etat">${esc(tr('rwd.co.live'))}</span>` : '';
  if (!autres.length) return `${e}<span class="small muted">${esc(tr('rwd.co.alone'))}</span>`;
  const qui = autres.map((a) => `<span class="cw-pers cw-c-${Number(a.couleur) || 0}"><i aria-hidden="true"></i>${esc(a.name || '?')}</span>`).join('');
  return `${e}<span class="cw-qui">${qui}</span> <span class="small muted">${esc(tr(autres.length > 1 ? 'rwd.co.othersMany' : 'rwd.co.othersOne'))}</span>`;
}

/** Un geste de saisie continue (même regroupement d'annulation) : frappes à moins de ce délai (ms). */
export const GESTE_MS = 1000;
/** Au plus ce nombre d'opérations par envoi (le serveur en accepte 400). */
export const LOT_MAX = 300;

/**
 * Session d'édition d'une entrée.
 * @param {{ entryId: string, url: string, post: (url: string, body: any) => Promise<any>, site?: string, tab?: string|null,
 *   stockage?: { get: (k: string) => any, set: (k: string, v: any) => void, remove: (k: string) => void }|null,
 *   delai?: number, setTimer?: Function, clearTimer?: Function, maintenant?: () => number, surChangement?: (quoi: any) => void }} o
 */
export function creerSession(o) {
  const { entryId, url, post, tab = null, stockage = null, delai = 120, setTimer = setTimeout, clearTimer = clearTimeout, maintenant = Date.now, surChangement = () => {} } = o;
  const cle = `gdg.coedit.${entryId}`;
  /** @type {any} */
  let stocke = null;
  try { stocke = stockage?.get(cle) || null; } catch (e) { stocke = null; }
  if (stocke && (!SITE_RE.test(String(stocke.site || '')) || !Array.isArray(stocke.pending))) stocke = null;
  const site = o.site || stocke?.site || nouveauSite();
  /** @type {Doc|null} */
  let doc = null;
  let gen = null;
  let version = null;
  let base = stocke?.base ?? null; // dernier texte connu du serveur (fusion après un document recréé)
  /** @type {any[]} */
  let pending = [];
  /** @type {{ ops: any[], genre: string, at: number, ferme?: boolean }[]} */
  let undo = [];
  /** @type {{ ops: any[] }[]} */
  let redo = [];
  /** @type {Map<string, { site: string, userId: string, name: string, sel: any }>} */
  const editeurs = new Map();
  let etat = 'off'; // off | join | on | offline | closed
  let raison = null;
  let enVol = false;
  let timer = null;
  let sel = null;
  let selChangee = false;
  const stats = { envois: 0, recus: 0, refusions: 0, reprises: 0 };

  const notifier = (quoi = {}) => { try { surChangement(quoi); } catch (e) { /* l'affichage ne casse pas la session */ } };
  function sauver() {
    if (!stockage || !doc) return;
    try {
      if (pending.length) stockage.set(cle, { site, gen, base, texte: doc.texte(), pending });
      else stockage.remove(cle);
    } catch (e) { /* stockage plein ou refusé : la session continue en mémoire */ }
  }
  function majEditeurs(liste) {
    editeurs.clear();
    for (const e of Array.isArray(liste) ? liste : []) if (e && e.site && e.site !== site) editeurs.set(e.site, { site: e.site, userId: e.userId, name: e.name || '', sel: e.sel || null });
  }
  function planifier(ms = delai) {
    if (timer || etat === 'closed') return;
    timer = setTimer(() => { timer = null; envoyer(); }, ms);
  }

  /** Rejoint (ou rejoint de nouveau) le document : état du serveur repris, opérations en attente renvoyées. */
  async function rejoindre() {
    if (etat === 'closed') return false;
    etat = doc ? etat : 'join';
    const r = await post(`${url}/join`, { site, tab, ...(sel ? { sel } : {}) });
    stats.reprises++;
    const local = doc ? doc.texte() : stocke ? String(stocke.texte ?? '') : null;
    const attente = doc ? pending : stocke && stocke.gen === r.gen ? stocke.pending : [];
    const memeGen = doc ? r.gen === gen : !!stocke && stocke.gen === r.gen;
    if (memeGen) {
      // même document : l'état du serveur contient tout ce qu'il a reçu ; ce qui attend encore est rejoué par-dessus
      const nd = Doc.depuisEtat(site, r.state);
      // le serveur n'envoie pas le texte des caractères effacés : ma copie le garde pour annuler mes effacements
      nd.recopierTombes(doc);
      for (const op of attente) { try { nd.appliquer(op); } catch (e) { /* opération illisible : ignorée */ } }
      doc = nd;
      pending = [...attente];
    } else if (local != null && base != null && local !== base) {
      // document recréé pendant la coupure : ce que j'avais écrit est refusionné avec le texte actuel
      const fusion = fusionner(base, local, r.text);
      doc = Doc.depuisEtat(site, r.state);
      pending = fusion === doc.texte() ? [] : doc.vers(fusion);
      undo = []; redo = [];
      stats.refusions++;
    } else {
      doc = Doc.depuisEtat(site, r.state);
      pending = [];
      if (gen && r.gen !== gen) { undo = []; redo = []; }
    }
    stocke = null;
    gen = r.gen;
    version = r.version;
    if (!pending.length) base = doc.texte(); else if (base == null) base = r.text;
    majEditeurs(r.editors);
    etat = 'on';
    sauver();
    notifier({ texte: true, editeurs: true, etat: true });
    if (pending.length || selChangee) planifier(0);
    return true;
  }

  function ajouter(ops, genre) {
    if (!ops.length) return;
    pending.push(...ops);
    const t = maintenant();
    const dernier = undo[undo.length - 1];
    if (genre === 'saisie' && dernier && dernier.genre === 'saisie' && !dernier.ferme && t - dernier.at < GESTE_MS) { dernier.ops.push(...ops); dernier.at = t; } else undo.push({ ops: [...ops], genre, at: t });
    if (undo.length > 300) undo.shift();
    if (genre === 'saisie') redo = [];
    sauver();
    planifier();
  }

  /** Envoie le prochain lot (une requête à la fois). */
  async function envoyer() {
    if (enVol || !doc || etat === 'closed' || etat === 'join') return;
    if (!pending.length && !selChangee) return;
    enVol = true;
    const n = Math.min(pending.length, LOT_MAX);
    const lot = compacter(pending.slice(0, n));
    const selEnv = selChangee ? sel : undefined;
    selChangee = false;
    let relancer = true;
    try {
      const r = await post(`${url}/ops`, { site, gen, tab, ops: lot, ...(selEnv !== undefined ? { sel: selEnv } : {}) });
      stats.envois++;
      pending.splice(0, n);
      if (r && r.version != null) version = r.version;
      if (!pending.length) base = doc.texte();
      if (etat === 'offline') { etat = 'on'; notifier({ etat: true }); }
      sauver();
    } catch (e) {
      if (selEnv !== undefined) selChangee = true;
      const err = /** @type {any} */ (e);
      if (err && err.status === 409 && err.code === 'coedit_resync') {
        enVol = false;
        try { await rejoindre(); } catch (e2) { horsLigne(e2); }
        return;
      }
      if (estCoupure(err)) { horsLigne(err); relancer = false; } else { fermer(err?.code || 'error'); relancer = false; }
    } finally { enVol = false; }
    if (relancer && (pending.length || selChangee)) planifier(0);
  }
  const estCoupure = (e) => !e || e.status === 0 || e.code === 'offline' || e.code === 'aborted' || e.status >= 500 || e.status === 429;
  function horsLigne(e) {
    if (!estCoupure(e)) { fermer(e?.code || 'error'); return; }
    if (etat !== 'offline') { etat = 'offline'; notifier({ etat: true }); }
  }
  function fermer(r) {
    if (etat === 'closed') return;
    etat = 'closed'; raison = r;
    if (timer) { clearTimer(timer); timer = null; }
    notifier({ etat: true, ferme: r });
  }

  return {
    site, stats,
    get etat() { return etat; },
    get raison() { return raison; },
    get gen() { return gen; },
    get version() { return version; },
    get enAttente() { return pending.length; },
    get peutAnnuler() { return undo.length > 0; },
    get peutRetablir() { return redo.length > 0; },
    get doc() { return doc; },
    /** Texte actuel (ce que l'éditeur doit afficher). */
    texte: () => (doc ? doc.texte() : ''),
    rejoindre,
    envoyer,
    /** Saisie locale : le texte complet de la zone après la frappe. Rend vrai s'il a changé quelque chose. */
    saisie(nouveau) {
      if (!doc || etat === 'closed') return false;
      const ops = doc.vers(String(nouveau ?? ''));
      ajouter(ops, 'saisie');
      return ops.length > 0;
    },
    /** Ferme le geste de saisie en cours (la prochaine frappe ouvre un nouveau pas d'annulation). */
    couper() { const d = undo[undo.length - 1]; if (d) d.ferme = true; },
    /** Annule mon dernier geste (ceux des autres restent). Rend vrai si quelque chose a été annulé. */
    annuler() {
      if (!doc || etat === 'closed') return false;
      const g = undo.pop();
      if (!g) return false;
      const inv = doc.defaire(g.ops);
      pending.push(...inv);
      redo.push({ ops: inv });
      sauver(); planifier();
      return true;
    },
    /** Rétablit le dernier geste annulé. */
    retablir() {
      if (!doc || etat === 'closed') return false;
      const g = redo.pop();
      if (!g) return false;
      const inv = doc.defaire(g.ops);
      pending.push(...inv);
      undo.push({ ops: inv, genre: 'retabli', at: maintenant(), ferme: true });
      sauver(); planifier();
      return true;
    },
    /** Ancres d'une sélection (positions du texte affiché). */
    ancres(debut, fin) { return doc ? { a: doc.ancre(debut), f: doc.ancre(fin) } : null; },
    /** Positions d'une sélection donnée par ses ancres (null si inconnues). */
    positions(s) {
      if (!doc || !s) return null;
      const a = doc.position(s.a), f = doc.position(s.f);
      return a == null || f == null ? null : { debut: a, fin: f };
    },
    /** Ma sélection : envoyée aux autres (avec le prochain lot, ou seule après une courte pause). */
    selection(debut, fin) {
      if (!doc || etat === 'closed') return;
      const s = { a: doc.ancre(debut), f: doc.ancre(fin) };
      if (sel && JSON.stringify(sel) === JSON.stringify(s)) return;
      sel = s; selChangee = true;
      planifier(delai * 2);
    },
    /**
     * Événement « coedit » du flux. Rend { texte: vrai si le texte a changé, editeurs, ferme } ou null (autre entrée).
     * Génération inconnue : la session rejoint d'elle-même.
     */
    recevoir(ev) {
      if (!ev || ev.id !== entryId || etat === 'closed') return null;
      if (ev.closed) { fermer(ev.closed); return { ferme: ev.closed }; }
      if (!doc || etat === 'join') return null;
      if (ev.gen !== gen) { rejoindre().catch((e) => horsLigne(e)); return null; }
      stats.recus++;
      let change = false;
      for (const op of Array.isArray(ev.ops) ? ev.ops : []) { try { change = doc.appliquer(op) || change; } catch (e) { /* illisible : ignorée */ } }
      if (ev.editors) majEditeurs(ev.editors);
      if (ev.version != null) version = ev.version;
      if (change && !pending.length) base = doc.texte();
      if (change) sauver();
      const out = { texte: change, editeurs: !!ev.editors };
      notifier(out);
      return out;
    },
    /** Les autres éditeurs : [{ site, userId, name, couleur, debut, fin }] (debut/fin null sans curseur connu). */
    autres() {
      return [...editeurs.values()].map((e) => {
        const p = e.sel && doc ? { debut: doc.position(e.sel.a), fin: doc.position(e.sel.f) } : { debut: null, fin: null };
        return { site: e.site, userId: e.userId, name: e.name, couleur: couleurDe(e.userId), debut: p.debut, fin: p.fin };
      });
    },
    /** Retour du réseau, flux rouvert : rejoindre de nouveau (réinscription, renvoi de ce qui attend). */
    async reprendre() {
      if (etat === 'closed' || etat === 'join') return false;
      try { return await rejoindre(); } catch (e) { horsLigne(e); return false; }
    },
    /**
     * Quitter : ce qui attend est envoyé, puis le serveur enregistre le texte dans l'entrée. Rend { ok, version } ou
     * { ok: false, offline } (rien perdu : gardé dans le stockage, renvoyé à la prochaine ouverture).
     */
    async quitter() {
      if (timer) { clearTimer(timer); timer = null; }
      if (etat === 'closed') return { ok: raison === 'left', version };
      for (let k = 0; k < 20 && pending.length && etat !== 'closed'; k++) {
        if (etat === 'offline') { try { await rejoindre(); } catch (e) { break; } }
        await envoyer();
        if (etat === 'offline') break;
      }
      if (pending.length) { sauver(); return { ok: false, offline: true }; }
      try {
        const r = await post(`${url}/leave`, { site });
        if (r && r.version != null) version = r.version;
      } catch (e) {
        if (estCoupure(e)) return { ok: false, offline: true };
      }
      fermer('left');
      try { stockage?.remove(cle); } catch (e) { /* */ }
      return { ok: true, version };
    },
    /** Arrêt sans rien envoyer (écran quitté par erreur réseau, déconnexion). */
    arreter() { fermer('stopped'); },
  };
}

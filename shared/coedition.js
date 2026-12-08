// Édition à plusieurs du même texte (3.1, lot 6, BK8) : structure de fusion sans conflit écrite à la main, sans
// bibliothèque. C'est un RGA (Replicated Growable Array) : chaque caractère (unité UTF-16) porte un identifiant
// [compteur, site] unique et ne bouge plus ; un caractère effacé reste en place, marqué (« pierre tombale »), pour que
// les insertions des autres trouvent toujours leur point d'accroche. Deux copies qui ont reçu les mêmes opérations, dans
// n'importe quel ordre, ont le même texte (propriété vérifiée sur des milliers de séquences : test/shared/coedition.test.js).
//
// Ordre : une insertion se place juste après son origine (le caractère qui la précédait chez son auteur), en sautant
// les éléments plus « récents » qu'elle (compteur plus grand, puis site plus grand) : ce sont des insertions
// concurrentes au même endroit, ou leurs suites. Le compteur suit l'horloge de Lamport (toujours plus grand que tout ce
// que le site a vu), ce qui rend la règle exacte.
//
// Opérations (JSON compact, envoyées par le temps réel et rejouées hors ligne) :
//   insertion  { i: [compteur, site], a: [compteur, site] | 0, t: 'texte' }  les caractères de t reçoivent les
//              compteurs successifs ; le premier s'accroche à `a` (0 : début du texte), chacun des suivants au précédent ;
//   effacement { d: [[compteur, site, n], …] }  les n identifiants [compteur … compteur+n-1, site].
// Une opération déjà appliquée ne change rien (idempotence) ; une opération qui arrive avant celle dont elle dépend
// attend (tampon), puis s'applique d'elle-même.
//
// Module pur (ni DOM ni Node) : partagé par le serveur (services/coedition.js) et le client (views/_coedition.js).

/** Site réservé au texte de départ d'un document (le corps de l'entrée au moment où l'édition commence). */
export const SITE_DEPART = '0';
/** Site réservé aux écritures venues d'ailleurs (formulaire classique, connecteur, restauration d'une révision). */
export const SITE_SERVEUR = 'srv';
/** Site d'un éditeur (onglet) : 6 à 16 lettres minuscules ou chiffres. */
export const SITE_RE = /^[a-z0-9]{6,16}$/;
/** Taille maximale d'un texte (même borne que le corps d'une entrée). */
export const TEXTE_MAX = 200000;
/** Au plus ce nombre de pierres tombales dans un morceau d'état relu (borne de lecture). */
export const TOMBES_MAX = 50_000_000;
/** Écart maximal accepté entre l'horloge d'un document et le compteur d'une opération reçue. */
export const SAUT_MAX = 1_000_000;

const cleDe = (c, s) => `${s}:${c}`;
/** a passe-t-il avant b (plus récent) ? */
const plusRecent = (ca, sa, cb, sb) => ca > cb || (ca === cb && sa > sb);

/** Site au hasard pour un éditeur (onglet). @param {() => number} [rnd] */
export function nouveauSite(rnd = Math.random) {
  const alpha = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  for (let i = 0; i < 10; i++) s += alpha[Math.floor(rnd() * alpha.length)];
  return s;
}

/**
 * @typedef {{ c: number, s: string, ch: string, del: boolean, masque?: boolean }} Elem
 * @typedef {{ i: [number, string], a: [number, string]|0, t: string }} OpIns
 * @typedef {{ d: [number, string, number][] }} OpDel
 * @typedef {OpIns|OpDel} Op
 */

/**
 * Document partagé. `site` : identifiant de cette copie (ses insertions portent ce site).
 */
export class Doc {
  /** @param {string} site */
  constructor(site) {
    this.site = site;
    this.clock = 0;
    /** @type {Elem[]} */
    this.elems = [];
    /** @type {Map<string, Elem>} */
    this.parCle = new Map();
    /** @type {Map<string, OpIns[]>} insertions en attente de leur origine (clé de l'origine) */
    this.attente = new Map();
    /** @type {Set<string>} effacements arrivés avant le caractère qu'ils visent */
    this.effAttente = new Set();
    /** @type {string|null} */
    this._texte = '';
    this.visibles = 0;
  }

  /** Document de départ : `texte` posé par le site SITE_DEPART (compteurs 1…n), comme chez tous les autres. */
  static depuisTexte(site, texte) {
    const d = new Doc(site);
    const t = String(texte ?? '');
    if (t) d.appliquer({ i: [1, SITE_DEPART], a: 0, t });
    return d;
  }

  /** Texte visible. */
  texte() {
    if (this._texte == null) {
      let out = '';
      for (const e of this.elems) if (!e.del) out += e.ch;
      this._texte = out;
    }
    return this._texte;
  }

  /** Nombre d'opérations en attente (dépendance pas encore arrivée). */
  enAttente() { let n = this.effAttente.size; for (const l of this.attente.values()) n += l.length; return n; }

  /** L'identifiant est-il connu ? @param {[number, string]} id */
  connait(id) { return this.parCle.has(cleDe(id[0], id[1])); }

  /**
   * Applique une opération (distante ou locale). Rend vrai si elle a changé quelque chose (texte, tombes ou attente).
   * `strict` : une insertion dont l'origine est inconnue est refusée (erreur) au lieu d'attendre (serveur).
   * @param {Op} op @param {{ strict?: boolean }} [o]
   */
  appliquer(op, { strict = false } = {}) {
    if (!op || typeof op !== 'object') throw new Error('opération illisible');
    if ('d' in op) return this._effacer(op, strict);
    if (strict) {
      const e = this.etatOp(op);
      if (e === 'partielle') throw new Error('identifiants déjà pris');
      if (e === 'connue') return false;
      if (op.a && !this.connait(op.a)) throw new Error('origine inconnue');
    }
    // file de travail (pas de récursion) : une longue chaîne d'insertions arrivées à l'envers ne déborde pas la pile
    const file = [/** @type {OpIns} */ (op)];
    let change = false;
    while (file.length) change = this._inserer(/** @type {OpIns} */ (file.shift()), file) || change;
    return change;
  }

  /**
   * Une insertion est-elle 'nouvelle' (aucun de ses identifiants connu), 'connue' (tous : rejeu) ou 'partielle' (des
   * identifiants déjà pris par autre chose : opération refusée par le serveur) ?
   * @param {OpIns} op
   */
  etatOp(op) {
    let vus = 0;
    for (let k = 0; k < op.t.length; k++) if (this.parCle.has(cleDe(op.i[0] + k, op.i[1]))) vus++;
    return vus === 0 ? 'nouvelle' : vus === op.t.length ? 'connue' : 'partielle';
  }

  /** @param {OpIns} op @param {OpIns[]} file insertions débloquées par celle-ci (traitées ensuite) */
  _inserer(op, file) {
    const [c, s] = op.i;
    const t = op.t;
    if (this.parCle.has(cleDe(c, s))) return false; // déjà là (rejeu)
    let idx = 0;
    if (op.a) {
      const o = this.parCle.get(cleDe(op.a[0], op.a[1]));
      if (!o) {
        const k = cleDe(op.a[0], op.a[1]);
        const l = this.attente.get(k) || [];
        if (!l.some((x) => x.i[0] === c && x.i[1] === s)) l.push(op);
        this.attente.set(k, l);
        return true;
      }
      idx = this.elems.indexOf(o) + 1;
    }
    // règle du RGA : on saute les éléments plus récents que le premier caractère inséré
    while (idx < this.elems.length && plusRecent(this.elems[idx].c, this.elems[idx].s, c, s)) idx++;
    /** @type {Elem[]} */
    const nouveaux = [];
    for (let k = 0; k < t.length; k++) {
      const e = { c: c + k, s, ch: t[k], del: false };
      const cle = cleDe(e.c, s);
      if (this.effAttente.has(cle)) { e.del = true; this.effAttente.delete(cle); }
      nouveaux.push(e);
      this.parCle.set(cle, e);
      if (!e.del) this.visibles++;
    }
    this.elems.splice(idx, 0, ...nouveaux);
    if (c + t.length - 1 > this.clock) this.clock = c + t.length - 1;
    this._texte = null;
    // celles qui attendaient un de ces caractères
    for (const e of nouveaux) {
      const k = cleDe(e.c, s);
      const l = this.attente.get(k);
      if (l) { this.attente.delete(k); file.push(...l); }
    }
    return true;
  }

  /** @param {OpDel} op @param {boolean} strict */
  _effacer(op, strict) {
    if (strict) for (const [c, s, n] of op.d) for (let k = 0; k < n; k++) if (!this.parCle.has(cleDe(c + k, s))) throw new Error('caractère inconnu');
    let change = false;
    for (const [c, s, n] of op.d) {
      for (let k = 0; k < n; k++) {
        const cle = cleDe(c + k, s);
        const e = this.parCle.get(cle);
        if (!e) { if (!this.effAttente.has(cle)) { this.effAttente.add(cle); change = true; } continue; }
        if (!e.del) { e.del = true; this.visibles--; change = true; this._texte = null; }
      }
    }
    return change;
  }

  /** Élément du i-ème caractère visible (0 = le premier), ou null. */
  _visible(i) {
    if (i < 0) return null;
    let n = 0;
    for (const e of this.elems) { if (e.del) continue; if (n === i) return e; n++; }
    return null;
  }

  /**
   * Insertion locale de `texte` à la position visible `index` : rend l'opération (déjà appliquée ici).
   * @param {number} index @param {string} texte
   * @returns {OpIns|null}
   */
  inserer(index, texte) {
    const t = String(texte ?? '');
    if (!t) return null;
    const avant = index > 0 ? this._visible(index - 1) : null;
    if (index > 0 && !avant) throw new Error('position hors du texte');
    /** @type {OpIns} */
    const op = { i: [this.clock + 1, this.site], a: avant ? [avant.c, avant.s] : 0, t };
    this.appliquer(op);
    return op;
  }

  /**
   * Effacement local de `n` caractères visibles à partir de `index` : rend l'opération (déjà appliquée ici).
   * @param {number} index @param {number} n
   * @returns {OpDel|null}
   */
  effacer(index, n) {
    if (n <= 0) return null;
    const ids = [];
    let v = 0;
    for (const e of this.elems) {
      if (e.del) continue;
      if (v >= index && v < index + n) ids.push(e);
      v++;
      if (v >= index + n) break;
    }
    if (!ids.length) return null;
    /** @type {OpDel} */
    const op = { d: plages(ids) };
    this.appliquer(op);
    return op;
  }

  /**
   * Remplace le texte entre `debut` et `fin` (positions visibles) par `texte` : les opérations (déjà appliquées).
   * @param {number} debut @param {number} fin @param {string} texte
   * @returns {Op[]}
   */
  remplacer(debut, fin, texte) {
    /** @type {Op[]} */
    const ops = [];
    const d = this.effacer(debut, fin - debut);
    if (d) ops.push(d);
    const i = this.inserer(debut, texte);
    if (i) ops.push(i);
    return ops;
  }

  /**
   * Amène le texte à `nouveau` par le plus petit remplacement d'un seul tenant (début et fin communs), sans couper une
   * paire de substitution UTF-16 : les opérations (déjà appliquées).
   * @param {string} nouveau
   */
  vers(nouveau) {
    const d = difference(this.texte(), String(nouveau ?? ''));
    return d ? this.remplacer(d.debut, d.fin, d.texte) : [];
  }

  /**
   * Ancre d'une position visible (curseur) : l'identifiant du caractère qui la précède, ou 0 (début).
   * @param {number} index
   * @returns {[number, string]|0}
   */
  ancre(index) {
    if (index <= 0) return 0;
    const e = this._visible(index - 1);
    if (!e) { const last = this._dernierVisible(); return last ? [last.c, last.s] : 0; }
    return [e.c, e.s];
  }
  _dernierVisible() { for (let k = this.elems.length - 1; k >= 0; k--) if (!this.elems[k].del) return this.elems[k]; return null; }

  /**
   * Position visible d'une ancre (le caractère peut avoir été effacé depuis : la position suit le dernier caractère
   * visible qui le précède). null si l'ancre est inconnue.
   * @param {[number, string]|0} a
   */
  position(a) {
    if (!a) return 0;
    if (!Array.isArray(a)) return null;
    const cible = this.parCle.get(cleDe(a[0], a[1]));
    if (!cible) return null;
    let n = 0;
    for (const e of this.elems) {
      if (!e.del) n++;
      if (e === cible) return n; // effacé : il n'a pas été compté, la position suit le visible d'avant
    }
    return null;
  }

  /**
   * Défait `ops` (annulation sélective : seulement ces gestes-là, ceux des autres restent) : les opérations inverses
   * sont appliquées ici, une à une dans l'ordre inverse, et rendues (à envoyer aux autres). Une insertion se défait en
   * effaçant ses caractères encore visibles ; un effacement, en réinsérant le texte effacé à sa place (nouveaux
   * identifiants, suivis : défaire « taper abc, effacer c » ne laisse rien ; une réinsertion s'accroche à la copie
   * réinsérée de son voisin, l'ordre d'origine est gardé).
   * @param {Op[]} ops
   * @returns {Op[]}
   */
  defaire(ops) {
    /** @type {Op[]} */
    const out = [];
    /** @type {Map<string, string>} ancien identifiant → identifiant du caractère réinséré à sa place */
    const remplace = new Map();
    const vivant = (cle) => { let k = cle; const vu = new Set(); while (remplace.has(k) && !vu.has(k)) { vu.add(k); k = /** @type {string} */ (remplace.get(k)); } return this.parCle.get(k); };
    for (const op of [...ops].reverse()) {
      if ('d' in op) {
        const cibles = new Set();
        for (const [c, s, n] of op.d) for (let k = 0; k < n; k++) cibles.add(cleDe(c + k, s));
        /** @type {{ a: [number, string]|0, els: Elem[] }[]} */
        const runs = [];
        let run = null;
        for (let idx = 0; idx < this.elems.length; idx++) {
          const e = this.elems[idx];
          const cle = cleDe(e.c, e.s);
          // (une pierre tombale reçue sans son texte ne se remet pas : elle n'a jamais été effacée ici)
          if (cibles.has(cle) && e.del && !e.masque && !remplace.has(cle)) {
            if (!run) {
              // origine : l'élément qui précède, ou sa copie réinsérée plus tôt dans ce même « défaire » (ordre gardé)
              const prev = idx > 0 ? this.elems[idx - 1] : null;
              const p = prev ? vivant(cleDe(prev.c, prev.s)) || prev : null;
              run = { a: p ? [p.c, p.s] : 0, els: [] }; runs.push(run);
            }
            run.els.push(e);
          } else run = null; // tout autre élément coupe le morceau (même une tombe : elle peut être réinsérée ensuite)
        }
        for (const r of runs) {
          /** @type {OpIns} */
          const ins = { i: [this.clock + 1, this.site], a: r.a, t: r.els.map((e) => e.ch).join('') };
          r.els.forEach((e, k) => remplace.set(cleDe(e.c, e.s), cleDe(ins.i[0] + k, this.site)));
          this.appliquer(ins);
          out.push(ins);
        }
      } else {
        const [c, s] = op.i;
        /** @type {Elem[]} */
        const vivants = [];
        for (let k = 0; k < op.t.length; k++) { const e = vivant(cleDe(c + k, s)); if (e && !e.del) vivants.push(e); }
        if (vivants.length) {
          /** @type {OpDel} */
          const del = { d: plages(vivants) };
          this.appliquer(del);
          out.push(del);
        }
      }
    }
    return out;
  }

  /**
   * État complet, compact (runs) : { v, clock, runs: [[site, compteur, texte], [site, compteur, n, 1], …] }.
   * Les caractères effacés (pierres tombales) n'y portent jamais leur texte, seulement leur nombre : ils servent
   * d'accroche aux insertions des autres, et un texte effacé pendant qu'un passage était secret (note encore privée,
   * réservée aux MJ) ne doit jamais partir chez qui rejoint l'édition plus tard. `complet` (tests) garde le texte.
   * @param {{ complet?: boolean }} [o]
   */
  etat({ complet = false } = {}) {
    const runs = [];
    let cur = null;
    for (const e of this.elems) {
      const d = e.del ? 1 : 0;
      if (cur && cur[0] === e.s && cur[1] + cur[2].length === e.c && cur[3] === d) cur[2] += e.ch || '\uFFFF';
      else { cur = [e.s, e.c, e.ch || '\uFFFF', d]; runs.push(cur); }
    }
    return { v: 1, clock: this.clock, runs: runs.map((r) => (r[3] ? (complet ? r : [r[0], r[1], r[2].length, 1]) : r.slice(0, 3))) };
  }

  /**
   * Reprend d'une autre copie le texte des pierres tombales reçues sans leur texte (état relu du serveur) : l'éditeur
   * qui annule son propre effacement remet ainsi ce qu'il avait effacé. @param {Doc|null} source
   */
  recopierTombes(source) {
    if (!source) return 0;
    let n = 0;
    for (const e of this.elems) {
      if (!e.masque) continue;
      const v = source.parCle.get(cleDe(e.c, e.s));
      if (v && !v.masque) { e.ch = v.ch; delete e.masque; n++; }
    }
    return n;
  }

  /** Document depuis un état (etat()). @param {string} site @param {any} etat */
  static depuisEtat(site, etat) {
    const d = new Doc(site);
    if (!etat || etat.v !== 1 || !Array.isArray(etat.runs)) throw new Error('état illisible');
    for (const r of etat.runs) {
      const [s, c, t, del] = r;
      // pierres tombales sans leur texte : [site, compteur, nombre, 1]
      const masque = typeof t === 'number';
      if (masque && (!del || !Number.isSafeInteger(t) || t < 1 || t > TOMBES_MAX)) throw new Error('état illisible');
      const n = masque ? t : String(t ?? '').length;
      for (let k = 0; k < n; k++) {
        /** @type {Elem} */
        const e = masque ? { c: c + k, s, ch: '', del: true, masque: true } : { c: c + k, s, ch: t[k], del: !!del };
        d.elems.push(e);
        d.parCle.set(cleDe(e.c, s), e);
        if (!e.del) d.visibles++;
      }
    }
    let max = Number(etat.clock) || 0;
    for (const e of d.elems) if (e.c > max) max = e.c;
    d.clock = max;
    d._texte = null;
    return d;
  }
}

/** Plages [[compteur, site, n]] d'une liste d'éléments (dans l'ordre donné). @param {Elem[]} els */
function plages(els) {
  /** @type {[number, string, number][]} */
  const out = [];
  for (const e of els) {
    const last = out[out.length - 1];
    if (last && last[1] === e.s && last[0] + last[2] === e.c) last[2]++;
    else out.push([e.c, e.s, 1]);
  }
  return out;
}

const haute = (code) => code >= 0xd800 && code <= 0xdbff;
const basse = (code) => code >= 0xdc00 && code <= 0xdfff;
/**
 * Plus petit remplacement qui change `a` en `b` : { debut, fin, texte } (positions dans a), ou null si a === b. Ne
 * coupe jamais une paire de substitution (emoji) : la frontière recule d'une unité si besoin.
 * @param {string} a @param {string} b
 */
export function difference(a, b) {
  if (a === b) return null;
  let p = 0;
  const max = Math.min(a.length, b.length);
  while (p < max && a.charCodeAt(p) === b.charCodeAt(p)) p++;
  if (p > 0 && p < a.length && basse(a.charCodeAt(p)) && haute(a.charCodeAt(p - 1))) p--;
  else if (p > 0 && p < b.length && basse(b.charCodeAt(p)) && haute(b.charCodeAt(p - 1))) p--;
  let sa = a.length, sb = b.length;
  while (sa > p && sb > p && a.charCodeAt(sa - 1) === b.charCodeAt(sb - 1)) { sa--; sb--; }
  if (sa < a.length && sa > p && basse(a.charCodeAt(sa)) && haute(a.charCodeAt(sa - 1))) { sa++; sb++; }
  else if (sb < b.length && sb > p && basse(b.charCodeAt(sb)) && haute(b.charCodeAt(sb - 1))) { sa++; sb++; }
  return { debut: p, fin: sa, texte: b.slice(p, sb) };
}

/**
 * Fusion à trois voies d'un texte, faite par la structure elle-même : `a` et `b` sont deux modifications de `base`
 * (chacune ramenée à son plus petit remplacement d'un seul tenant, comme le fait vers()). Deux changements à des
 * endroits différents sont gardés tous les deux ; au même endroit, les deux textes insérés restent (rien de perdu,
 * pas de marqueur). Sert à intégrer une écriture venue d'ailleurs (formulaire, connecteur, restauration) dans un
 * document en cours d'édition, et à un éditeur qui revient après un document recréé.
 * @param {string} base @param {string} a @param {string} b
 */
export function fusionner(base, a, b) {
  const B = String(base ?? ''), A = String(a ?? ''), C = String(b ?? '');
  if (A === B || A === C) return C;
  if (C === B) return A;
  const depart = Doc.depuisTexte('m', B).etat();
  const da = Doc.depuisEtat('a', depart);
  da.vers(A);
  const dc = Doc.depuisEtat('c', depart);
  for (const op of dc.vers(C)) da.appliquer(op);
  return da.texte();
}

/**
 * Regroupe une suite d'opérations locales consécutives d'un même site (frappe caractère par caractère) : insertions
 * qui se suivent fusionnées en une, effacements fusionnés. L'effet reste exactement le même.
 * @param {Op[]} ops
 * @returns {Op[]}
 */
export function compacter(ops) {
  /** @type {Op[]} */
  const out = [];
  for (const op of ops) {
    const last = out[out.length - 1];
    if (last && 'i' in last && 'i' in op && last.i[1] === op.i[1] && op.a && op.a[1] === last.i[1]
      && op.a[0] === last.i[0] + last.t.length - 1 && op.i[0] === last.i[0] + last.t.length) {
      out[out.length - 1] = { i: last.i, a: last.a, t: last.t + op.t };
      continue;
    }
    if (last && 'd' in last && 'd' in op) { out[out.length - 1] = { d: [...last.d, ...op.d] }; continue; }
    out.push(op);
  }
  return out;
}

/**
 * Vérifie une opération reçue (forme, tailles) : rend l'opération nettoyée ou lève une erreur. `site` : si donné, une
 * insertion doit porter ce site (un éditeur n'écrit qu'en son nom).
 * @param {any} op @param {{ site?: string }} [o]
 * @returns {Op}
 */
export function opValide(op, { site } = {}) {
  const idOk = (x) => Array.isArray(x) && x.length === 2 && Number.isSafeInteger(x[0]) && x[0] >= 1 && typeof x[1] === 'string' && x[1].length >= 1 && x[1].length <= 16;
  if (!op || typeof op !== 'object' || Array.isArray(op)) throw new Error('opération illisible');
  if ('d' in op) {
    if (!Array.isArray(op.d) || !op.d.length || op.d.length > 5000) throw new Error('effacement illisible');
    let total = 0;
    const d = op.d.map((r) => {
      if (!Array.isArray(r) || r.length !== 3 || !idOk([r[0], r[1]]) || !Number.isSafeInteger(r[2]) || r[2] < 1) throw new Error('effacement illisible');
      total += r[2];
      return /** @type {[number, string, number]} */ ([r[0], r[1], r[2]]);
    });
    if (total > TEXTE_MAX) throw new Error('effacement trop grand');
    return { d };
  }
  if (!idOk(op.i) || !(op.a === 0 || idOk(op.a)) || typeof op.t !== 'string' || !op.t.length || op.t.length > TEXTE_MAX) throw new Error('insertion illisible');
  if (site && op.i[1] !== site) throw new Error('site étranger');
  return { i: [op.i[0], op.i[1]], a: op.a ? [op.a[0], op.a[1]] : 0, t: op.t };
}

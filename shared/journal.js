/* Journal d'événements de la fiche et du combat (3.1, lot 5, BK4 et JO5) : logique pure, partagée par le serveur
   (services/journal-fiche.js) et le client (frise de la fiche, views/_fiche-frise.js). Aucune dépendance, aucun DOM.

   - Différence exacte entre deux états d'une fiche (`diffFiche`) : une liste d'opérations { p: chemin, a: avant, b: après }
     (clé absente = valeur absente de ce côté). Deux listes de même longueur se comparent élément par élément ; sinon la
     liste est remplacée entière. `appliquer(etat, ops)` rejoue (avant → après), `defaire(etat, ops)` remonte (après → avant).
     Égalité structurelle : l'ordre des clés d'un objet n'est pas une différence.
   - Faits utiles d'un geste (`faitsFiche`) : PV avant/après, PV max, niveau, objets, sorts et dons gagnés ou perdus, pour
     la frise (jalons, `estJalon`) et le bilan de combat.
   - Comparaison de deux moments en mots simples (`comparerFiches`) : liste de différences structurées que le client
     rédige (t()) et que le serveur peut rendre tel quel.
   - Bilan d'un combat (`bilanCombat`) : dégâts reçus, infligés et soins par combattant, lus dans les événements. */

/** Objet simple (ni tableau, ni null). */
const simple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** Égalité structurelle exacte (l'ordre des clés d'un objet ne compte pas ; NaN ≠ NaN comme en JSON). */
export function egal(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!egal(a[i], b[i])) return false;
    return true;
  }
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!has(b, k) || !egal(a[k], b[k])) return false;
  return true;
}

/** Copie profonde d'une donnée JSON (undefined reste undefined). */
export function copie(v) {
  if (v === undefined) return undefined;
  if (typeof globalThis.structuredClone === 'function') return globalThis.structuredClone(v);
  return JSON.parse(JSON.stringify(v));
}

/**
 * Opérations qui font passer de `a` à `b` : [{ p: [clés], a?, b? }] (sans `a` : la clé n'existait pas avant ; sans `b` :
 * elle n'existe plus après). Chemin vide : la valeur entière est remplacée.
 * @param {any} a
 * @param {any} b
 * @returns {{ p: (string|number)[], a?: any, b?: any }[]}
 */
export function diffFiche(a, b) {
  /** @type {{ p: (string|number)[], a?: any, b?: any }[]} */
  const out = [];
  const pousser = (p, ha, va, hb, vb) => {
    /** @type {{ p: (string|number)[], a?: any, b?: any }} */
    const op = { p };
    if (ha) op.a = copie(va);
    if (hb) op.b = copie(vb);
    out.push(op);
  };
  // un seul parcours : les objets et les listes de même longueur sont descendus, les feuilles comparées
  const tour = (x, y, p) => {
    if (x === y) return;
    if (simple(x) && simple(y)) {
      for (const k of Object.keys(x)) {
        if (!has(y, k)) pousser([...p, k], true, x[k], false, undefined);
        else tour(x[k], y[k], [...p, k]);
      }
      for (const k of Object.keys(y)) if (!has(x, k)) pousser([...p, k], false, undefined, true, y[k]);
      return;
    }
    if (Array.isArray(x) && Array.isArray(y) && x.length === y.length) {
      for (let i = 0; i < x.length; i++) tour(x[i], y[i], [...p, i]);
      return;
    }
    pousser(p, x !== undefined, x, y !== undefined, y);
  };
  tour(a, b, []);
  return out;
}

/** Pose (ou retire) une valeur au bout d'un chemin, sur place. */
function poser(racine, p, present, v) {
  if (!p.length) return present ? copie(v) : undefined;
  let o = racine;
  for (let i = 0; i < p.length - 1; i++) {
    const k = p[i];
    if (o[k] === null || typeof o[k] !== 'object') o[k] = typeof p[i + 1] === 'number' ? [] : {};
    o = o[k];
  }
  const k = p[p.length - 1];
  if (present) o[k] = copie(v);
  else if (Array.isArray(o) && typeof k === 'number') o.splice(k, 1);
  else delete o[k];
  return racine;
}
/** Rejoue des opérations (avant → après) sur une copie de `etat`. */
export function appliquer(etat, ops) {
  let r = copie(etat);
  for (const op of ops || []) r = poser(r, op.p, has(op, 'b'), op.b);
  return r;
}
/** Remonte des opérations (après → avant) sur une copie de `etat`. */
export function defaire(etat, ops) {
  let r = copie(etat);
  const liste = ops || [];
  for (let i = liste.length - 1; i >= 0; i--) r = poser(r, liste[i].p, has(liste[i], 'a'), liste[i].a);
  return r;
}

/** Empreinte rapide d'un texte (FNV-1a 32 bits, en base 36) : repère une écriture de la fiche hors du journal. */
export function empreinte(texte) {
  const s = String(texte ?? '');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return `${s.length.toString(36)}.${(h >>> 0).toString(36)}`;
}

// ------------------------------------------------------------ faits d'un geste
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
/** Niveau d'une fiche : somme des niveaux de classe, sinon `level`. */
export function niveauDe(s) {
  const cl = Array.isArray(s?.classes) ? s.classes : [];
  const n = cl.reduce((t, c) => t + (Number(c?.level) || 0), 0);
  return n || num(s?.level) || 0;
}
const parId = (liste) => new Map((Array.isArray(liste) ? liste : []).filter((x) => x && typeof x === 'object' && x.id != null).map((x) => [String(x.id), x]));
const nomObjet = (it) => String(it?.name || it?.nameEn || it?.id || '?').slice(0, 80);
const nomEn = (it) => String(it?.nameEn || it?.name || it?.id || '?').slice(0, 80);
/** Ajouts et retraits d'une liste d'éléments à identifiant ({ id, n, en } ; pas les changements de quantité). */
function plusMoins(a, b, nom = nomObjet) {
  const ma = parId(a), mb = parId(b);
  const plus = [], moins = [];
  for (const [id, x] of mb) if (!ma.has(id)) plus.push({ id, n: nom(x), ...(x.nameEn && x.nameEn !== x.name ? { en: nomEn(x) } : {}), ...(x.unidentified === true ? { inconnu: true } : {}) });
  for (const [id, x] of ma) if (!mb.has(id)) moins.push({ id, n: nom(x), ...(x.nameEn && x.nameEn !== x.name ? { en: nomEn(x) } : {}), ...(x.unidentified === true ? { inconnu: true } : {}) });
  return plus.length || moins.length ? { ...(plus.length ? { plus: plus.slice(0, 20) } : {}), ...(moins.length ? { moins: moins.slice(0, 20) } : {}) } : null;
}
const nomSort = (x) => String(x?.name || x?.id || '?').slice(0, 80);
/** Sorts connus : identifiant → entrée (une entrée `always` ou d'aptitude compte aussi). */
function sortsDe(s) { return (Array.isArray(s?.spells) ? s.spells : []).filter((x) => x && x.id != null); }
function donsDe(s) { return (Array.isArray(s?.feats) ? s.feats : []).map((f) => (typeof f === 'string' ? { id: f } : f)).filter((x) => x && x.id != null); }

/**
 * Valeurs utiles avant/après d'un geste sur une fiche (ce que montre la frise et ce que lit le bilan) : seules les parties
 * qui changent sont présentes. { pv: [a, b], tmp: [a, b], pvMax: [a, b], niv: [a, b], obj: { plus, moins }, sorts, dons, xp }.
 * @param {any} a fiche avant
 * @param {any} b fiche après
 */
export function faitsFiche(a, b) {
  /** @type {Record<string, any>} */
  const f = {};
  const hpA = a?.hp || {}, hpB = b?.hp || {};
  if (num(hpA.current) !== num(hpB.current)) f.pv = [num(hpA.current), num(hpB.current)];
  if (num(hpA.temp) !== num(hpB.temp)) f.tmp = [num(hpA.temp), num(hpB.temp)];
  const maxA = num(hpA.max) + num(a?.hpMaxBonus), maxB = num(hpB.max) + num(b?.hpMaxBonus);
  if (maxA !== maxB) f.pvMax = [maxA, maxB];
  const nA = niveauDe(a), nB = niveauDe(b);
  if (nA !== nB) f.niv = [nA, nB];
  const o = plusMoins(a?.inventory, b?.inventory);
  if (o) f.obj = o;
  const sp = plusMoins(sortsDe(a), sortsDe(b), nomSort);
  if (sp) f.sorts = sp;
  const d = plusMoins(donsDe(a), donsDe(b), (x) => String(x.id));
  if (d) f.dons = d;
  const xpA = num(a?.xp), xpB = num(b?.xp);
  if (xpA !== xpB) f.xp = [xpA, xpB];
  return f;
}
/** Genres d'événements qui sont toujours des jalons de la frise. */
export const GENRES_JALONS = Object.freeze(['created', 'revert', 'unknown_given', 'identified', 'levelUp', 'advance']);
/** Un geste qui compte dans la frise : niveau, PV max, objets, sorts appris ou oubliés, dons (pas les PV du moment). */
export function estJalon(faits, genre = '') {
  if (GENRES_JALONS.includes(genre)) return true;
  const f = faits || {};
  return !!(f.niv || f.pvMax || f.obj || f.sorts || f.dons);
}

// ------------------------------------------------------------ comparer deux moments
/**
 * Ce qui change entre deux états d'une fiche, en éléments simples que l'interface rédige :
 * [{ k: 'niv'|'classe'|'pvMax'|'ca'|'carac'|'obj+'|'obj-'|'sort+'|'sort-'|'don+'|'don-'|'xp'|'argent'|'pv', … }].
 * `calc` (facultatif) : derive() du moteur, pour les valeurs calculées (PV max, CA) ; sans lui, les valeurs enregistrées.
 * @param {any} a fiche au premier moment
 * @param {any} b fiche au second moment
 * @param {(s: any) => any} [calc]
 */
export function comparerFiches(a, b, calc) {
  /** @type {Record<string, any>[]} */
  const out = [];
  let da = null, db = null;
  if (typeof calc === 'function') { try { da = calc(a); db = calc(b); } catch { da = db = null; } }
  const nA = niveauDe(a), nB = niveauDe(b);
  if (nA !== nB) out.push({ k: 'niv', a: nA, b: nB });
  const ca = parId(a?.classes), cb = parId(b?.classes);
  for (const [id, c] of cb) {
    const p = ca.get(id);
    if (!p) out.push({ k: 'classe', id, a: 0, b: num(c.level), ...(c.subclass ? { sub: c.subclass } : {}) });
    else if (num(p.level) !== num(c.level) || (c.subclass || null) !== (p.subclass || null)) out.push({ k: 'classe', id, a: num(p.level), b: num(c.level), ...(c.subclass && c.subclass !== p.subclass ? { sub: c.subclass } : {}) });
  }
  const pvMax = (s, d) => (d?.hp?.max != null ? num(d.hp.max) : num(s?.hp?.max) + num(s?.hpMaxBonus));
  if (pvMax(a, da) !== pvMax(b, db)) out.push({ k: 'pvMax', a: pvMax(a, da), b: pvMax(b, db) });
  if (da && db && num(da.ac) !== num(db.ac)) out.push({ k: 'ca', a: num(da.ac), b: num(db.ac) });
  for (const ab of ['str', 'dex', 'con', 'int', 'wis', 'cha']) {
    const x = num(a?.abilities?.[ab]), y = num(b?.abilities?.[ab]);
    if (x !== y) out.push({ k: 'carac', id: ab, a: x, b: y });
  }
  const o = plusMoins(a?.inventory, b?.inventory);
  for (const x of o?.plus || []) out.push({ k: 'obj+', ...x });
  for (const x of o?.moins || []) out.push({ k: 'obj-', ...x });
  const sp = plusMoins(sortsDe(a), sortsDe(b), nomSort);
  for (const x of sp?.plus || []) out.push({ k: 'sort+', ...x });
  for (const x of sp?.moins || []) out.push({ k: 'sort-', ...x });
  const d = plusMoins(donsDe(a), donsDe(b), (x) => String(x.id));
  for (const x of d?.plus || []) out.push({ k: 'don+', ...x });
  for (const x of d?.moins || []) out.push({ k: 'don-', ...x });
  if (num(a?.xp) !== num(b?.xp)) out.push({ k: 'xp', a: num(a?.xp), b: num(b?.xp) });
  const cp = (s) => { const m = s?.money || {}; return num(m.cp) + num(m.sp) * 10 + num(m.ep) * 50 + num(m.gp) * 100 + num(m.pp) * 1000; };
  if (cp(a) !== cp(b)) out.push({ k: 'argent', a: cp(a), b: cp(b) });
  if (num(a?.hp?.current) !== num(b?.hp?.current)) out.push({ k: 'pv', a: num(a?.hp?.current), b: num(b?.hp?.current) });
  return out;
}

// ------------------------------------------------------------ bilan de combat
/**
 * Bilan exact d'un combat, lu dans les événements du journal (et non dans les 200 dernières lignes gardées par le combat).
 * `combat` : événements du combat [{ id, by, secret, diff: { lignes: [{ code, p, secret, by }], tour } }] ;
 * `fiches` : gestes des personnages pendant le combat [{ id, characterId, nom, faits: { pv, tmp }, tour, source, annule }].
 * `voit(ligne)` : le lecteur peut-il lire cette ligne du journal du combat ? (lignes secrètes : MJ ou auteur).
 * `voitFiche(characterId)` : le lecteur voit-il les PV de ce personnage ? Rend { combattants: [{ nom, recus, infliges,
 * soins }], total: { recus, infliges, soins } } ; un combattant sans nombre lisible n'apparaît pas.
 * @param {{ combat: any[], fiches: any[], voit?: (l: any) => boolean, voitFiche?: (id: string) => boolean }} o
 */
export function bilanCombat({ combat = [], fiches = [], voit = () => true, voitFiche = () => true }) {
  /** @type {Map<string, { cle: string, nom: string, characterId?: string, recus: number, infliges: number, soins: number }>} */
  const lignes = new Map();
  const de = (cle, nom, characterId) => {
    const k = String(cle || nom || '?');
    if (!lignes.has(k)) lignes.set(k, { cle: k, nom: String(nom || '?'), ...(characterId ? { characterId } : {}), recus: 0, infliges: 0, soins: 0 });
    return lignes.get(k);
  };
  // le même combattant sous deux clés (son identifiant de tour, son nom dans le journal) : un coup reçu pendant son
  // propre tour (réaction d'un autre, dégâts notés en retard) ne compte pas comme infligé par lui
  const meme = (x, y) => x === y || x.nom.toLowerCase() === y.nom.toLowerCase();
  const auteur = (tour) => (tour && (tour.id || tour.name) ? de(tour.characterId ? `pc:${tour.characterId}` : `c:${tour.id || tour.name}`, tour.name, tour.characterId) : null);
  for (const ev of combat) {
    for (const l of ev?.diff?.lignes || []) {
      if (!voit(l)) continue;
      const p = l.p || {};
      const delta = Number(p.delta);
      // « hp » : p.name a changé de PV ; « atk » (tour de monstre en un geste) : p.name attaque p.target
      const nomCible = l.code === 'atk' ? p.target : p.name;
      if ((l.code === 'hp' || l.code === 'atk') && Number.isFinite(delta) && delta !== 0 && nomCible) {
        const cible = de(`n:${nomCible}`, nomCible);
        if (delta < 0) {
          cible.recus += -delta;
          const src = l.code === 'atk' && p.name ? de(`n:${p.name}`, p.name) : auteur(ev.diff?.tour);
          if (src && !meme(src, cible)) src.infliges += -delta;
        } else cible.soins += delta;
      }
    }
  }
  for (const ev of fiches) {
    if (!ev || ev.annule || !voitFiche(ev.characterId)) continue;
    const f = ev.faits || {};
    const avant = (f.pv ? f.pv[0] : 0) + (f.tmp ? f.tmp[0] : 0), apres = (f.pv ? f.pv[1] : 0) + (f.tmp ? f.tmp[1] : 0);
    if (!f.pv && !f.tmp) continue;
    const cible = de(`pc:${ev.characterId}`, ev.nom, ev.characterId);
    if (apres < avant) {
      cible.recus += avant - apres;
      const src = ev.source ? de(`n:${ev.source}`, ev.source) : auteur(ev.tour);
      if (src && !meme(src, cible)) src.infliges += avant - apres;
    } else if (f.pv && f.pv[1] > f.pv[0]) cible.soins += f.pv[1] - f.pv[0];
  }
  // un combattant nommé de deux façons (nom dans le journal du combat, personnage par sa fiche) : fusionnés par le nom
  const parNom = new Map();
  for (const x of lignes.values()) {
    const k = x.nom.toLowerCase();
    const y = parNom.get(k);
    if (!y) { parNom.set(k, { ...x }); continue; }
    y.recus += x.recus; y.infliges += x.infliges; y.soins += x.soins;
    if (x.characterId && !y.characterId) y.characterId = x.characterId;
  }
  const combattants = [...parNom.values()].filter((x) => x.recus || x.infliges || x.soins).map(({ cle: _c, ...x }) => x)
    .sort((x, y) => y.infliges - x.infliges || y.recus - x.recus || x.nom.localeCompare(y.nom));
  const total = combattants.reduce((t, x) => ({ recus: t.recus + x.recus, infliges: t.infliges + x.infliges, soins: t.soins + x.soins }), { recus: 0, infliges: 0, soins: 0 });
  return { combattants, total };
}

/**
 * Lignes ajoutées au journal d'un combat entre deux états (le journal du combat est borné à 200 lignes : on cherche la
 * dernière ligne d'avant dans celui d'après, puis on prend la suite).
 * @param {any[]} avant
 * @param {any[]} apres
 */
export function lignesNouvelles(avant, apres) {
  const a = Array.isArray(avant) ? avant : [], b = Array.isArray(apres) ? apres : [];
  if (!a.length) return b.slice();
  const derniere = a[a.length - 1];
  for (let i = b.length - 1; i >= 0; i--) {
    if (egal(b[i], derniere)) {
      // même ligne en double (deux « tours » identiques) : on vérifie que ce qui précède correspond aussi
      let ok = true;
      for (let k = 1; k <= Math.min(3, i, a.length - 1); k++) if (!egal(b[i - k], a[a.length - 1 - k])) { ok = false; break; }
      if (ok) return b.slice(i + 1);
    }
  }
  const t = String(derniere?.t || '');
  return b.filter((l) => String(l?.t || '') > t);
}

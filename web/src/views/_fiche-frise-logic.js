/* Frise de la fiche (3.1, JO5), bilan d'un combat par combattant (BK4) et objets non identifiés (JO11) : logique pure
   (aucun DOM à l'import), testée sous Node (test/web/frise.test.js). Les textes passent par `t` (traduction) et les
   noms de jeu par `nom` (termText côté vue) : rien ici ne dépend de la langue de l'interface. */

/** Adresse de la frise d'un personnage : `path` = ctx.path ; jalons seulement, sauf `tout`. */
export function friseKey(path, id, { tout = false, avant = null, limit = 40 } = {}) {
  const q = new URLSearchParams();
  if (tout) q.set('tout', '1');
  if (avant != null && avant !== '') q.set('avant', String(avant));
  q.set('limit', String(limit));
  return path(`/characters/${encodeURIComponent(id)}/timeline?${q}`);
}

/** Nom d'un élément ajouté ou retiré ({ n, en }) : `nom(en, fr)` de la vue (termText), sinon le nom enregistré. */
const nomDe = (x, nom) => (x?.en && typeof nom === 'function' ? nom(x.en, x.n) : String(x?.n ?? '?'));

/**
 * Pastilles d'un moment de la frise (faits du journal : { niv, pvMax, pv, tmp, xp, obj, sorts, dons }), dans l'ordre
 * de ce qui compte : niveau, PV max, objets, sorts, dons, XP ; les PV du moment seulement s'il n'y a rien d'autre. Un nom
 * déjà dans `titre` (libellé du geste) n'est pas répété.
 * Un objet inconnu (JO11) reste « Objet inconnu », même dans les faits. Au plus `max` pastilles (+ « … »).
 * À la création (`creation`), une valeur partie de rien se dit seule (« Niveau 3 », pas « Niveau 0 → 3 »).
 * @param {Record<string, any>} faits
 * @param {(k: string, v?: Record<string, any>) => string} t
 * @param {{ nom?: (en: string, fr: string) => string, max?: number, titre?: string, creation?: boolean }} [o]
 */
export function pastilles(faits, t, { nom, max = 6, titre = '', creation = false } = {}) {
  const f = faits || {};
  /** @type {{ k: string, txt: string, ton?: string }[]} */
  const out = [];
  // un objet, un sort ou un don déjà nommé dans le titre du moment (« Ajouté : Corde ×1 ») n'a pas de pastille en plus
  const dit = (x) => !!titre && !x.inconnu && String(titre).includes(nomDe(x, nom));
  const paire = (k, cle, ton, seule = cle) => { if (Array.isArray(f[k]) && f[k].length === 2) out.push({ k, txt: t(creation && !f[k][0] ? seule : cle, { a: f[k][0], b: f[k][1] }), ...(ton ? { ton } : {}) }); };
  paire('niv', 'jf.f.niv', 'ok', 'jf.f.niv1');
  paire('pvMax', 'jf.f.pvMax', '', 'jf.f.pvMax1');
  for (const x of (f.obj?.plus || []).filter((y) => !dit(y))) out.push({ k: 'obj+', txt: x.inconnu ? `+ ${t('jf.f.inconnu')}` : t('jf.f.objPlus', { name: nomDe(x, nom) }), ...(x.inconnu ? { ton: 'secret' } : {}) });
  for (const x of (f.obj?.moins || []).filter((y) => !dit(y))) out.push({ k: 'obj-', txt: x.inconnu ? `− ${t('jf.f.inconnu')}` : t('jf.f.objMoins', { name: nomDe(x, nom) }) });
  for (const x of (f.sorts?.plus || []).filter((y) => !dit(y))) out.push({ k: 'sort+', txt: t('jf.f.sortPlus', { name: nomDe(x, nom) }) });
  for (const x of (f.sorts?.moins || []).filter((y) => !dit(y))) out.push({ k: 'sort-', txt: t('jf.f.sortMoins', { name: nomDe(x, nom) }) });
  for (const x of (f.dons?.plus || []).filter((y) => !dit(y))) out.push({ k: 'don+', txt: t('jf.f.donPlus', { name: nomDe(x, nom) }) });
  for (const x of (f.dons?.moins || []).filter((y) => !dit(y))) out.push({ k: 'don-', txt: t('jf.f.donMoins', { name: nomDe(x, nom) }) });
  paire('xp', 'jf.f.xp', '', 'jf.f.xp1');
  if (!out.length) { paire('pv', 'jf.f.pv', Array.isArray(f.pv) && f.pv[1] < f.pv[0] ? 'bad' : 'ok'); paire('tmp', 'jf.f.tmp'); }
  if (out.length > max) return [...out.slice(0, max), { k: 'plus', txt: '…' }];
  return out;
}

/** Libellé d'un moment : celui du geste (q), sinon le genre (« Nouveau niveau »…), sinon « Modification ». */
export function titreMoment(item, t, has = () => true) {
  // la création porte le nom du personnage : la frise dit « Création du personnage »
  if (item?.kind === 'created') return t('jf.k.created');
  if (item?.q) return String(item.q);
  if (item?.kind === 'level' && Array.isArray(item?.faits?.niv)) return t('jf.frise.levelOnly', { b: item.faits.niv[1] });
  const k = `jf.k.${item?.kind || 'edit'}`;
  return has(k) ? t(k) : t('jf.k.edit');
}

/** Clé du jour local d'une date ISO (AAAA-MM-JJ), pour grouper la frise par jour. */
export function jourDe(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** Moments groupés par jour, dans l'ordre reçu (du plus récent au plus ancien) : [{ jour, items }]. */
export function parJour(items) {
  const out = [];
  for (const it of items || []) {
    const j = jourDe(it.at);
    const last = out[out.length - 1];
    if (last && last.jour === j) last.items.push(it); else out.push({ jour: j, items: [it] });
  }
  return out;
}
/** Ajoute une page plus ancienne sans doublon (même identifiant : la nouvelle version l'emporte). */
export function fusionner(items, suite) {
  const vus = new Set((suite || []).map((x) => x.id));
  return [...(items || []).filter((x) => !vus.has(x.id)), ...(suite || [])].sort((a, b) => b.id - a.id);
}

/** Pièces de cuivre → « 12 po 5 pa » / « 12 gp 5 sp ». */
export function argentTexte(cp, lang = 'fr') {
  let r = Math.max(0, Math.round(Number(cp) || 0));
  const gp = Math.floor(r / 100); r %= 100;
  const p = { gp, sp: Math.floor(r / 10), cp: r % 10 };
  const L = lang === 'en' ? { gp: 'gp', sp: 'sp', cp: 'cp' } : { gp: 'po', sp: 'pa', cp: 'pc' };
  const parts = ['gp', 'sp', 'cp'].filter((k) => p[k]).map((k) => `${p[k]} ${L[k]}`);
  return parts.length ? parts.join(' ') : `0 ${L.gp}`;
}

/**
 * Changements entre deux moments (comparerFiches de shared/journal.js) en phrases simples.
 * o : { nom(en, fr) pour les objets/sorts/dons, classe(id) → nom de classe, carac(id) → nom de caractéristique, lang }.
 * @param {Record<string, any>[]} changes
 * @param {(k: string, v?: Record<string, any>) => string} t
 * @param {{ nom?: (en: string, fr: string) => string, classe?: (id: string) => string, sous?: (id: string, sub: string) => string, carac?: (id: string) => string, lang?: string }} [o]
 */
export function changementsEnMots(changes, t, o = {}) {
  const classe = o.classe || ((id) => id);
  const carac = o.carac || ((id) => id);
  const lang = o.lang || 'fr';
  /** @type {{ k: string, txt: string, ton?: string }[]} */
  const out = [];
  for (const c of changes || []) {
    const up = Number(c.b) > Number(c.a) ? 'ok' : Number(c.b) < Number(c.a) ? 'bad' : '';
    switch (c.k) {
      case 'niv': out.push({ k: c.k, txt: t('jf.c.niv', { a: c.a, b: c.b }), ton: up }); break;
      case 'classe':
        if (!c.a) out.push({ k: c.k, txt: t('jf.c.classeNew', { name: classe(c.id), b: c.b }), ton: 'ok' });
        else if (!c.b) out.push({ k: c.k, txt: t('jf.c.classeGone', { name: classe(c.id) }), ton: 'bad' });
        else if (c.a !== c.b) out.push({ k: c.k, txt: t('jf.c.classe', { name: classe(c.id), a: c.a, b: c.b }), ton: up });
        if (c.sub) out.push({ k: 'sub', txt: t('jf.c.sub', { sub: o.sous ? o.sous(c.id, c.sub) : c.sub }) });
        break;
      case 'pvMax': out.push({ k: c.k, txt: t('jf.c.pvMax', { a: c.a, b: c.b }), ton: up }); break;
      case 'ca': out.push({ k: c.k, txt: t('jf.c.ca', { a: c.a, b: c.b }), ton: up }); break;
      case 'carac': out.push({ k: c.k, txt: t('jf.c.carac', { name: carac(c.id), a: c.a, b: c.b }), ton: up }); break;
      case 'obj+': out.push({ k: c.k, txt: t('jf.c.objPlus', { name: c.inconnu ? t('jf.f.inconnu') : nomDe(c, o.nom) }), ton: 'ok' }); break;
      case 'obj-': out.push({ k: c.k, txt: t('jf.c.objMoins', { name: c.inconnu ? t('jf.f.inconnu') : nomDe(c, o.nom) }), ton: 'bad' }); break;
      case 'sort+': out.push({ k: c.k, txt: t('jf.c.sortPlus', { name: nomDe(c, o.nom) }), ton: 'ok' }); break;
      case 'sort-': out.push({ k: c.k, txt: t('jf.c.sortMoins', { name: nomDe(c, o.nom) }), ton: 'bad' }); break;
      case 'don+': out.push({ k: c.k, txt: t('jf.c.donPlus', { name: nomDe(c, o.nom) }), ton: 'ok' }); break;
      case 'don-': out.push({ k: c.k, txt: t('jf.c.donMoins', { name: nomDe(c, o.nom) }), ton: 'bad' }); break;
      case 'xp': out.push({ k: c.k, txt: t('jf.c.xp', { a: c.a, b: c.b }), ton: up }); break;
      case 'argent': out.push({ k: c.k, txt: t('jf.c.argent', { a: argentTexte(c.a, lang), b: argentTexte(c.b, lang) }), ton: up }); break;
      case 'pv': out.push({ k: c.k, txt: t('jf.c.pv', { a: c.a, b: c.b }), ton: up }); break;
      default: break;
    }
  }
  return out;
}

/**
 * Résumé lisible d'une fiche à un moment (lecture seule) : `d` = derive() du moteur (ou null si le calcul échoue).
 * { niveau, pv: { current, max, temp }, ca, argent (pièces de cuivre), objets: [{ n, en, qty, inconnu }], sorts: [{ n, en }] }.
 */
export function resumeFiche(sheet, d) {
  const s = sheet || {};
  const niveau = (Array.isArray(s.classes) ? s.classes : []).reduce((n, c) => n + (Number(c?.level) || 0), 0) || Number(s.level) || 0;
  const m = s.money || {};
  const argent = (Number(m.cp) || 0) + (Number(m.sp) || 0) * 10 + (Number(m.ep) || 0) * 50 + (Number(m.gp) || 0) * 100 + (Number(m.pp) || 0) * 1000;
  const pv = d?.hp ? { current: d.hp.current, max: d.hp.max, temp: d.hp.temp || 0 } : { current: Number(s.hp?.current) || 0, max: (Number(s.hp?.max) || 0) + (Number(s.hpMaxBonus) || 0), temp: Number(s.hp?.temp) || 0 };
  const objets = (Array.isArray(s.inventory) ? s.inventory : []).filter((x) => x && typeof x === 'object').map((x) => ({
    n: String(x.name || x.nameEn || '?'), ...(x.nameEn && x.nameEn !== x.name ? { en: String(x.nameEn) } : {}), qty: Number(x.qty) || 1, ...(x.unidentified === true ? { inconnu: true } : {}),
  }));
  const sorts = (Array.isArray(s.spells) ? s.spells : []).filter((x) => x && x.id != null).map((x) => ({ n: String(x.name || x.id), ...(x.nameEn && x.nameEn !== x.name ? { en: String(x.nameEn) } : {}) }));
  return { niveau, pv, ca: d?.ac ?? null, argent, objets, sorts };
}

/**
 * Bilan par combattant (GET …/combats/:id/report) : lignes triées (dégâts infligés, puis reçus), sans combattant à
 * zéro partout. Rend { lignes: [{ nom, characterId?, infliges, recus, soins }], total }.
 */
export function lignesBilan(rapport) {
  const lignes = (rapport?.combattants || []).filter((x) => x && (x.infliges || x.recus || x.soins))
    .map((x) => ({ nom: String(x.nom || '?'), ...(x.characterId ? { characterId: x.characterId } : {}), infliges: Number(x.infliges) || 0, recus: Number(x.recus) || 0, soins: Number(x.soins) || 0 }))
    .sort((a, b) => b.infliges - a.infliges || b.recus - a.recus || a.nom.localeCompare(b.nom));
  const total = rapport?.total || lignes.reduce((t, x) => ({ infliges: t.infliges + x.infliges, recus: t.recus + x.recus, soins: t.soins + x.soins }), { infliges: 0, recus: 0, soins: 0 });
  return { lignes, total };
}

// ------------------------------------------------------------ objets non identifiés (JO11)
/** Moyens d'identification proposés par le MJ (objet du sac : item.identify). */
export const MOYENS = Object.freeze(['study', 'spell']);
/** Moyens qu'un joueur peut employer pour un objet inconnu de son sac (ce que le MJ a laissé, dans l'ordre connu). */
export function moyensJoueur(item) {
  const allow = Array.isArray(item?.identify) ? item.identify : [];
  return MOYENS.filter((m) => allow.includes(m));
}
/** Un objet du sac est-il un objet inconnu ? (marque posée par le serveur ; le vrai objet n'est jamais dans la fiche) */
export const estInconnu = (item) => !!item && item.unidentified === true;

/**
 * Lignes d'effets saisies par le MJ ({ target, value } : « ac » et « +1 », « damage » et « 1d6 »…) → bonus valides pour
 * `cibles` (ids connus du moteur). Une résistance n'a pas de valeur (1). Lignes vides ignorées ; une ligne illisible
 * rend { erreur: son numéro (à partir de 1) }.
 * @param {{ target: string, value: any }[]} lignes
 * @param {string[]} cibles
 */
export function effetsDepuis(lignes, cibles) {
  const ok = new Set(cibles || []);
  /** @type {{ target: string, value: number|string }[]} */
  const out = [];
  let i = 0;
  for (const l of lignes || []) {
    i += 1;
    const target = String(l?.target || '').trim();
    const raw = String(l?.value ?? '').trim().replace(/\s+/g, '').replace('−', '-').replace(/^\+/, '');
    if (!target) continue;
    if (!ok.has(target)) return { erreur: i, effets: out };
    if (target.startsWith('resist.')) { out.push({ target, value: 1 }); continue; }
    if (!raw) continue;
    if (target === 'damage' && /^\d*d\d+$/i.test(raw)) { out.push({ target, value: raw.toLowerCase() }); continue; }
    const value = Number(raw);
    if (!Number.isInteger(value) || !value || Math.abs(value) > 20) return { erreur: i, effets: out };
    out.push({ target, value });
  }
  return { erreur: 0, effets: out };
}

/** État d'un objet inconnu pour la liste du MJ : 'hidden' | 'revealed' | 'gone' (repris ou plus dans aucun sac). */
export function etatInconnu(u) {
  if (u?.revealedAt) return 'revealed';
  return u?.held === false ? 'gone' : 'hidden';
}

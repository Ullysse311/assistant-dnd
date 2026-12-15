/* 4.0 premium (premium-coquille) : règles pures d'« À la table » (barre latérale du PC), chargées avec le noyau de
   campagne (core/coquille-table.js) ; testées par test/web/premium-coquille.test.js.
   - aLaTable(persos, live) : les personnages « À la table » (présents à la session en cours, sinon les personnages
     actifs des joueurs) ;
   - pvDe(c) : la part de PV à montrer (chiffres si la fiche est lisible, sinon l'état de santé) ;
   - classesDe(c) : classes et niveaux d'un personnage de la liste (4.0, premium-finitions : « Moine 4 » sous son nom). */

/** Part de la barre de PV selon l'état de santé (fiche illisible : personnage d'un autre joueur). */
const PART_ETAT = { unhurt: 100, hurt: 70, bloodied: 35, down: 0, dead: 0 };

/**
 * PV d'un personnage de la liste : { cur, max, pct, etat } ; cur/max seulement si la fiche est lisible.
 * @param {any} c
 */
export function pvDe(c) {
  const hp = c?.sheet?.hp;
  const max = Number(hp?.max) || 0;
  if (hp && max > 0) {
    const cur = Math.max(0, Number(hp.current) || 0);
    const pct = Math.max(0, Math.min(100, Math.round((100 * cur) / max)));
    return { cur, max, pct, etat: cur <= 0 ? 'down' : pct <= 50 ? 'bloodied' : pct < 100 ? 'hurt' : 'unhurt' };
  }
  const etat = typeof c?.hpState === 'string' && c.hpState in PART_ETAT ? c.hpState : '';
  return { cur: null, max: null, pct: etat ? PART_ETAT[/** @type {keyof typeof PART_ETAT} */ (etat)] : null, etat };
}

/**
 * Personnages « À la table » : ceux de la session en cours s'il y en a une (dans son ordre), sinon les personnages
 * actifs des joueurs (ni prétirés, ni retirés, ni morts) ; au plus `max`, avec le nombre de ceux qui restent et leur
 * liste (`autres`, dépliée par « et N de plus », 4.2.2).
 * @param {any[]} persos @param {any} live @param {number} [max]
 */
export function aLaTable(persos, live, max = 5) {
  const list = Array.isArray(persos) ? persos.filter((c) => c && c.id) : [];
  let out;
  const ids = Array.isArray(live?.data?.characters) ? live.data.characters : null;
  if (ids && ids.length) {
    const par = new Map(list.map((c) => [c.id, c]));
    out = ids.map((id) => par.get(id)).filter(Boolean);
  } else {
    out = list.filter((c) => !c.pregen && (!c.status || c.status === 'active') && c.kind !== 'npc' && c.type !== 'npc');
  }
  return { persos: out.slice(0, max), reste: Math.max(0, out.length - max), autres: out.slice(max), live: !!(ids && ids.length) };
}

/**
 * Classes et niveaux d'un personnage de la liste (résumé du serveur : classes [{ id, level, en?, fr? }], sinon ceux de
 * sa fiche lisible) : [{ id, level, en, fr }] ; en/fr seulement pour une classe classique (2014) nommée par le serveur.
 * @param {any} c
 * @returns {{ id: string, level: number, en: string, fr: string }[]}
 */
export function classesDe(c) {
  const src = Array.isArray(c?.classes) && c.classes.length ? c.classes : Array.isArray(c?.sheet?.classes) ? c.sheet.classes : [];
  return src.filter((x) => x && typeof x.id === 'string' && x.id)
    .map((x) => ({ id: x.id, level: Math.max(0, Math.floor(Number(x.level) || 0)), en: typeof x.en === 'string' ? x.en : '', fr: typeof x.fr === 'string' ? x.fr : '' }));
}

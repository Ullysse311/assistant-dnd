// Marques « du MJ » dans une fiche (audit de sécurité 2.0, M-4) : bonus source 'gm' (services/bonuses.js) et lignes
// d'XP attribuées par le MJ (services/xp.js : id préfixé « gm », champ by = nom du MJ). Seuls ces deux services du MJ
// les posent ou les retirent. Tout ce qu'un JOUEUR envoie (création, import, fiche entière, action, annulation)
// passe par ici : une marque forgée perd sa signature, une marque existante est conservée telle quelle.

const isGmBonus = (b) => !!b && typeof b === 'object' && b.source === 'gm';
/** Ligne d'XP signée par le MJ (id « gm… » ou champ by). */
export const isGmXp = (e) => !!e && typeof e === 'object' && ((typeof e.id === 'string' && e.id.startsWith('gm')) || !!e.by);

const LABEL = {
  fr: (app) => (app ? `Importé de ${app} (à confirmer par le MJ)` : 'Bonus « du MJ » non confirmé'),
  en: (app) => (app ? `Imported from ${app} (for the GM to confirm)` : 'Unconfirmed “GM” bonus'),
};

/**
 * Fiche fournie par le joueur (création, import) : les bonus « gm » deviennent des bonus ordinaires (source 'other',
 * sans by, byName ni at ; libellé gardé, sinon « à confirmer par le MJ ») et les lignes d'XP perdent leur signature.
 * Les valeurs restent (un personnage importé garde sa vitesse), seule l'attribution au MJ disparaît. En place.
 */
export function stripGmMarks(sheet, { lang = 'fr', app = '' } = {}) {
  if (!sheet || typeof sheet !== 'object') return sheet;
  const L = LABEL[lang === 'en' ? 'en' : 'fr'];
  if (Array.isArray(sheet.bonuses)) {
    sheet.bonuses = sheet.bonuses.map((b) => {
      if (!isGmBonus(b)) return b;
      const { by: _by, byName: _bn, at: _at, ...rest } = b;
      return { ...rest, source: 'other', label: String(rest.label || '').trim() || L(app) };
    });
  }
  if (Array.isArray(sheet.xpLog)) {
    sheet.xpLog = sheet.xpLog.map((e) => {
      if (!isGmXp(e)) return e;
      const { by: _by, ...rest } = e;
      return typeof rest.id === 'string' && rest.id.startsWith('gm') ? { ...rest, id: `x${rest.id.slice(2)}` } : rest;
    });
  }
  return sheet;
}

/**
 * Nouvelle fiche écrite par le joueur (fiche entière, action, annulation) à partir de la fiche actuelle `prev` :
 * marques du MJ de `prev` conservées telles quelles (ni modifiées, ni retirées), marques nouvelles ou modifiées de
 * `next` retirées. En place sur next ; renvoie next.
 */
export function keepGmMarks(prev, next) {
  if (!next || typeof next !== 'object') return next;
  const prevB = (Array.isArray(prev?.bonuses) ? prev.bonuses : []).filter(isGmBonus);
  const nb = (Array.isArray(next.bonuses) ? next.bonuses : []).filter((b) => !isGmBonus(b));
  if (prevB.length || Array.isArray(next.bonuses)) next.bonuses = [...nb, ...prevB];
  const prevX = (Array.isArray(prev?.xpLog) ? prev.xpLog : []).filter(isGmXp);
  if (prevX.length || Array.isArray(next.xpLog)) {
    const kept = (Array.isArray(next.xpLog) ? next.xpLog : []).filter((e) => !isGmXp(e));
    const merged = [...kept, ...prevX];
    // ordre chronologique (les lignes du MJ reprennent leur place)
    next.xpLog = merged.map((e, i) => [e, i]).sort((a, b) => String(a[0]?.at || '').localeCompare(String(b[0]?.at || '')) || a[1] - b[1]).map(([e]) => e);
  }
  return next;
}

/**
 * Annulation par le joueur : version restaurée `old` + marques du MJ ACTUELLES (`cur`). Le total d'XP suit les lignes
 * du MJ ajoutées ou retirées depuis cette version (une XP accordée entre-temps n'est pas perdue).
 */
export function restoreKeepingGm(cur, old) {
  const sum = (sh) => (Array.isArray(sh?.xpLog) ? sh.xpLog : []).filter(isGmXp).reduce((t, e) => t + (Math.trunc(Number(e.amount)) || 0), 0);
  const diff = sum(cur) - sum(old);
  keepGmMarks(cur, old);
  if (diff) old.xp = Math.max(0, (Math.trunc(Number(old.xp)) || 0) + diff);
  return old;
}

/**
 * Arguments d'une action « xp » du joueur : jamais de signature ni d'identifiant « gm » ; retrait d'une ligne du MJ refusé.
 * @param {any} sheet
 * @param {Record<string, any>} [args]
 */
export function playerXpArgs(sheet, args = {}) {
  const a = { ...(args || {}) };
  delete a.by;
  if (typeof a.id === 'string' && a.id.startsWith('gm')) delete a.id;
  if (a.remove !== undefined) {
    const line = (Array.isArray(sheet?.xpLog) ? sheet.xpLog : []).find((e) => e && e.id === a.remove);
    if (line && isGmXp(line)) return { error: true, args: a };
  }
  return { error: false, args: a };
}

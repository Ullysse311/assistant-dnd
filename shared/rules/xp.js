/* Points d'expérience (SRD 5.2.1 p. 23, table « Character Advancement » ; multiclassage p. 25 : le seuil dépend du niveau
   total du personnage). sheet.xp (total) et sheet.xpLog ([{ id, amount, reason, session?, by?, at }]).
   derive() indique si la montée de niveau est disponible, sans la forcer : une table « aux jalons » l'ignore
   (réglage de campagne lu par l'interface). Module pur. */
import { uid, clamp } from './util.js';

/** XP minimum de chaque niveau (index = niveau), p. 23. */
export const XP_THRESHOLDS = Object.freeze([0, 0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000]);
/** Niveau atteint avec un total d'XP. */
export function levelForXp(xp) {
  let l = 1;
  for (let i = 2; i <= 20; i++) if ((Number(xp) || 0) >= XP_THRESHOLDS[i]) l = i;
  return l;
}
/** XP réelle d'une fiche : jamais sous le seuil de son niveau (p. 23). Une fiche créée avant le suivi de l'XP (1.x, import)
 *  ou montée « aux jalons » vaut donc le seuil de son niveau, et non 0 (sinon la montée suivante arrive des milliers d'XP trop tard). */
export function effectiveXp(s, level = s?.level) {
  const lvl = clamp(Math.trunc(Number(level) || 1), 1, 20);
  return Math.max(Math.max(0, Math.trunc(Number(s?.xp) || 0)), XP_THRESHOLDS[lvl]);
}
/** État de l'XP d'une fiche : { total, level (fiche), xpLevel, next (seuil du niveau suivant), toNext, levelUpAvailable }. */
export function xpInfo(s, level) {
  const total = effectiveXp(s, level);
  const xl = levelForXp(total);
  const next = level >= 20 ? null : XP_THRESHOLDS[level + 1];
  return { total, level, xpLevel: xl, next, toNext: next === null ? 0 : Math.max(0, next - total), levelUpAvailable: level < 20 && xl > level, log: (s.xpLog || []).length };
}
/** Normalise le registre d'XP (au plus 500 lignes, les plus récentes). */
export function normXpLog(list) {
  return (Array.isArray(list) ? list : []).filter((e) => e && Number.isFinite(Number(e.amount))).slice(-500).map((e) => ({
    id: String(e.id || uid('x')), amount: Math.trunc(Number(e.amount)), reason: String(e.reason ?? '').trim().slice(0, 200),
    ...(e.session !== undefined && e.session !== null && e.session !== '' ? { session: String(e.session).slice(0, 40) } : {}),
    ...(e.by ? { by: String(e.by).slice(0, 80) } : {}), at: String(e.at || '').slice(0, 40),
  }));
}
/**
 * Action « xp » (K : { M, fail, num }). a : { amount, reason?, session?, by? } (ajout, négatif pour corriger)
 * | { remove: id } (retire une ligne et son montant) | { set: total, reason? } (fixe le total, la différence est journalisée).
 */
export function xpAction(K) {
  return function xp(s, a, ctx) {
    const { t } = ctx;
    s.xpLog = Array.isArray(s.xpLog) ? s.xpLog : [];
    const before = effectiveXp(s); // une fiche sans XP part du seuil de son niveau
    if (a.remove) {
      const e = s.xpLog.find((x) => x.id === a.remove) || K.fail(t('Ligne d’XP introuvable.', 'XP entry not found.'), 'xp-not-found');
      s.xpLog = s.xpLog.filter((x) => x !== e);
      s.xp = Math.max(0, before - e.amount);
      return { q: t(`XP ${before} → ${s.xp}`, `XP ${before} → ${s.xp}`), d: e.reason || '', msgs: [] };
    }
    let amount;
    if (a.set !== undefined) amount = clamp(K.num(ctx, a.set, 'XP', 'XP'), 0, 10000000) - before;
    else amount = K.num(ctx, a.amount ?? a.n, 'XP', 'XP');
    if (!amount) K.fail(t('Montant d’XP nul.', 'The XP amount is zero.'), 'zero-amount');
    s.xp = clamp(before + amount, 0, 10000000);
    const e = { id: String(a.id || '') || uid('x'), amount: s.xp - before, reason: String(a.reason ?? '').trim().slice(0, 200), at: ctx.now || new Date().toISOString() };
    if (a.session !== undefined && a.session !== null && a.session !== '') e.session = String(a.session).slice(0, 40);
    else if (s.session?.active && s.session.number) e.session = String(s.session.number);
    if (a.by) e.by = String(a.by).slice(0, 80);
    s.xpLog.push(e);
    if (s.xpLog.length > 500) s.xpLog.shift();
    const lvl = s.level || 1;
    const msgs = [];
    if (lvl < 20 && levelForXp(s.xp) > lvl && levelForXp(before) <= lvl) {
      msgs.push(K.M('info', t(`${s.xp} XP : le niveau ${lvl + 1} est disponible (montée de niveau à faire quand tu veux).`, `${s.xp} XP: level ${lvl + 1} is available (level up whenever you like).`), 'level-up-available', { level: lvl + 1 }));
    }
    return { q: t(`XP ${e.amount >= 0 ? '+' : '−'}${Math.abs(e.amount)}`, `XP ${e.amount >= 0 ? '+' : '−'}${Math.abs(e.amount)}`), d: `${before} → ${s.xp}${e.reason ? ` · ${e.reason}` : ''}`, msgs, data: { id: e.id } };
  };
}

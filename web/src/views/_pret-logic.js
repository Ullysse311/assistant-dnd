/* « Prêt pour ce soir ? » (2.3, lot « Soirée de jeu », J5) : logique pure (testée dans test/web/pret.test.js).
   Avant une séance planifiée, la carte de l'accueil liste ce qui reste à régler sur le personnage : montée de niveau en
   attente, sorts à préparer, repos long oublié, effets encore actifs, surcharge, réponses du MJ pas encore lues. */
import { derive, spellStatus } from '../../../shared/rules/index.js';

export const READY_DAYS = 7; // la carte apparaît dans les 7 jours avant la séance

const addDays = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const validDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

/**
 * Prochaine séance planifiée qui me concerne, dans les `days` jours : une séance « planned » datée (si elle a une liste
 * de présents, j'en suis) ou une expédition validée par le MJ où je suis inscrit. { kind, id, title, date, time } | null.
 */
export function nextPlanned({ sessions = [], expeditions = [], userId, today, days = READY_DAYS } = {}) {
  const until = addDays(today, days);
  const inRange = (d) => validDay(d) && d >= today && d <= until;
  const out = [];
  for (const s of sessions || []) {
    const d = s?.data || {};
    if (s?.type !== 'session' || d.status !== 'planned' || !inRange(d.date)) continue;
    const present = Array.isArray(d.present) ? d.present : [];
    if (present.length && !present.includes(userId)) continue;
    out.push({ kind: 'session', id: s.id, title: s.title || '', date: d.date, time: d.time || null });
  }
  for (const e of expeditions || []) {
    const d = e?.data || {};
    if (e?.type !== 'expedition' || d.status !== 'scheduled' || !inRange(d.date)) continue;
    if (!(Array.isArray(d.signups) ? d.signups : []).some((x) => x?.userId === userId)) continue;
    out.push({ kind: 'expedition', id: e.id, title: e.title || '', date: d.date, time: d.time || null });
  }
  out.sort((a, b) => a.date.localeCompare(b.date) || String(a.time || '99:99').localeCompare(String(b.time || '99:99')));
  return out[0] || null;
}

/** Jours entre aujourd'hui et la séance (0 : ce soir, 1 : demain…). */
export function daysUntil(date, today) {
  if (!validDay(date) || !validDay(today)) return null;
  return Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 864e5);
}

const sum = (list, k) => (Array.isArray(list) ? list : []).reduce((n, x) => n + (Number(x?.[k]) || 0), 0);

/**
 * Points à régler sur une fiche avant la séance : [{ id, view, … }] dans l'ordre d'affichage. view : l'écran qui règle
 * le point (fiche, sorts, sac, boite). answers : réponses du MJ pas encore lues (notifications).
 */
export function readyChecks(sheet, { answers = 0 } = {}) {
  if (!sheet || typeof sheet !== 'object') return [];
  let d;
  try { d = derive(sheet); } catch (e) { return []; }
  const out = [];
  if (d.xp?.levelUpAvailable) out.push({ id: 'level', view: 'fiche', level: (Number(d.level) || 0) + 1 });
  let status = [];
  try { status = spellStatus(sheet, { derived: d }); } catch (e) { status = []; }
  for (const st of status) {
    const prep = st.prepared?.max != null ? Math.max(0, st.prepared.max - st.prepared.count) : 0;
    const cantrips = Math.max(0, (st.cantrips?.max || 0) - (st.cantrips?.count || 0));
    if (prep || cantrips) out.push({ id: `spells-${st.classId}`, kind: 'spells', view: 'sorts', en: st.en, fr: st.fr, prep, cantrips });
  }
  const hp = d.hp || {};
  const rest = {
    hp: Number(hp.current) < Number(hp.max) ? { cur: Number(hp.current) || 0, max: Number(hp.max) || 0 } : null,
    slots: sum(d.slots, 'used') + (Number(d.pact?.used) || 0),
    hd: sum(d.hitDice, 'used'),
    res: (Array.isArray(d.resources) ? d.resources : []).filter((r) => r && (r.recover === 'long' || r.recover === 'short') && Number(r.used) > 0).length,
    exh: Number(d.exhaustion) || 0,
  };
  if (rest.hp || rest.slots || rest.hd || rest.res || rest.exh) out.push({ id: 'rest', view: 'fiche', ...rest });
  const fx = (Array.isArray(sheet.effects) ? sheet.effects : []).filter((e) => e && e.name);
  if (fx.length) out.push({ id: 'effects', view: 'fiche', names: fx.slice(0, 3).map((e) => ({ fr: String(e.name), en: String(e.nameEn || e.name) })), n: fx.length });
  const w = Number(d.carry?.weight) || 0, cap = Number(d.carry?.capacity) || 0;
  if (cap && w > cap) out.push({ id: 'carry', view: 'sac', weight: w, capacity: cap });
  if (answers > 0) out.push({ id: 'answers', view: 'boite', n: answers });
  return out;
}

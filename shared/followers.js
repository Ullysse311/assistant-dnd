/* Suivants et mercenaires (2.9, M12). Module pur, partagé par le serveur (services/followers.js : droits, écritures,
   projection, combat) et le client (views/suivants.js, carte d'une expédition, combat).

   Un suivant est une entrée « follower » (visibilité « gm » : les routes /followers seules l'écrivent et projettent ce
   qu'un joueur en voit) rattachée à une expédition (parent_id) ou au groupe (parent_id NULL, campagne classique).
   Même fiche de créature que les créatures du personnage (2.5, J3, shared/creatures.js) : bloc de stats figé à
   l'engagement (relu par le serveur dans la référence de la campagne), PV, CA, états, attaques.

   data d'un suivant :
     role      'porter' | 'torch' | 'guard' | 'guide' | 'merc' | 'other'
     cr        fiche de créature (normalizeCreature, genre « other ») : name, ref, hp, ac, conditions, active, notes, stats
     wage      { cp (par jour), kind: 'skilled' | 'untrained', src: 'rules' | 'house' | 'gm' }
     days      durée prévue (jours de jeu) ; hiredAt (date ISO de l'engagement)
     share     part du butin : { kind: 'none' } | { kind: 'fixed', cp } | { kind: 'parts', parts } (½ part = 0.5)
     payer     qui paie : { kind: 'char', charId } (un personnage) | { kind: 'party' } (les personnages inscrits, à parts
               égales) | { kind: 'guild' } (caisse de la guilde : notée, aucune fiche ne change)
     status    'hired' | 'ended' (contrat fini) | 'dismissed' (renvoyé) | 'left' (parti, fuite comprise) | 'dead'
     show      ce que voient les joueurs : 'full' (fiche) | 'status' (nom, rôle, santé en mot) | 'hidden' (rien)
     ctrl      identifiant du joueur qui le contrôle (au combat et sur le plateau), sinon null : le MJ
     carry     capacité de charge réglée par le MJ (livres), sinon celle du bloc (porteur)
     dues      demandes de paiement : [{ id, cp, charId, userId, reason: 'advance'|'wage'|'settle', days?, status:
               'pending'|'paid'|'refused'|'cancelled', at, by, answeredAt?, guild?: true }] — le coût n'est débité d'une
               fiche qu'avec l'accord de son joueur (il paie lui-même) ; « guild » : paiement noté de la caisse de la guilde
     shares    parts du butin notées à la fin d'une sortie : [{ lootId, title, kind, cp?, parts?, at }]
     morale    (règle maison, réglage du MJ) { value, hints: [{ id, k, d, at }], test?: { dice, roll, value, ok, at }, balks?, log }
     past      sorties passées : [{ expId, title, days, at, status }] ; endedAt, endReason
   Règles lues dans les données du dépôt :
   - Salaires : table « Hirelings » du SRD 5.2.1 (p. 102 : Skilled hireling 2 GP per day, Untrained hireling 2 SP per day)
     et table « Services » des versions de 2014 (SRD 5.1, A5E, BFRD : mêmes valeurs dans leurs données) ; réglables par
     le MJ (mêmes réglages que « Travailler » des intermèdes, settings.downtime.skilledCp / untrainedCp, puis par
     suivant). Revue 2.10 : le SRD 5.2.1 a bien une table des salaires (src 'rules', plus 'house').
   - Capacité de charge (SRD 5.2.1, glossaire « Carrying Capacity ») : Force × 15 lb (Small, Medium), × 7,5 (Tiny), × 30
     (Large), × 60 (Huge), × 120 (Gargantuan).
   - Torche (SRD 5.2.1, « Torch ») : lumière vive 20 ft, faible 20 ft de plus (shared/vision.js LIGHT_PRESETS).
   - Moral : PAS une règle du SRD 5.2.1. Règle maison du Grimoire, éteinte par défaut (settings.followers.morale) :
     jauge de 2 à 12 ; test proposé au MJ = 2d6, réussi si le total ne dépasse pas la jauge ; un échec PROPOSE la fuite
     ou le refus d'avancer. Rien n'est appliqué tout seul. */
import { normalizeCreature, creatureHpState, creatureName } from './creatures.js';
import { dtRules } from './downtime.js';

export const FOLLOWER_ROLES = Object.freeze(['porter', 'torch', 'guard', 'guide', 'merc', 'other']);
export const FOLLOWER_STATUS = Object.freeze(['hired', 'ended', 'dismissed', 'left', 'dead']);
export const FOLLOWER_SHOW = Object.freeze(['full', 'status', 'hidden']);
export const PAYER_KINDS = Object.freeze(['char', 'party', 'guild']);
export const SHARE_KINDS = Object.freeze(['none', 'fixed', 'parts']);
export const DUE_REASONS = Object.freeze(['advance', 'wage', 'settle']);
export const FOLLOWER_LIMITS = Object.freeze({ perCampaign: 200, name: 60, days: 365, wageCp: 100000, cp: 10000000, parts: 2, dues: 60, carry: 99999, notes: 500, past: 20, log: 20, hints: 10, shares: 20 });
/** Bloc de stats proposé par rôle : le premier identifiant présent dans la version de règles de la campagne. */
export const ROLE_DEFAULTS = Object.freeze({
  porter: Object.freeze({ refs: ['commoner'], wage: 'untrained', carry: true }),
  torch: Object.freeze({ refs: ['commoner'], wage: 'untrained', light: 'torch' }),
  guard: Object.freeze({ refs: ['guard'], wage: 'skilled' }),
  guide: Object.freeze({ refs: ['scout'], wage: 'skilled' }),
  merc: Object.freeze({ refs: ['warrior-infantry', 'thug', 'tough', 'bandit', 'guard'], wage: 'skilled' }),
  other: Object.freeze({ refs: [], wage: 'untrained' }),
});
/** Nom donné par défaut à un suivant engagé sans nom ni bloc choisi (numéroté s'il y en a plusieurs) : son rôle. */
export const ROLE_NAMES = Object.freeze({
  porter: Object.freeze({ fr: 'Porteur', en: 'Porter' }), torch: Object.freeze({ fr: 'Porte-torche', en: 'Torchbearer' }),
  guard: Object.freeze({ fr: 'Garde', en: 'Guard' }), guide: Object.freeze({ fr: 'Guide', en: 'Guide' }), merc: Object.freeze({ fr: 'Mercenaire', en: 'Mercenary' }),
});
/** Capacité de charge (SRD 5.2.1, « Carrying Capacity ») : multiplicateur de la Force selon la taille. */
export const CARRY_MULT = Object.freeze({ tiny: 7.5, small: 15, medium: 15, large: 30, huge: 60, gargantuan: 120 });
/** Torche (SRD 5.2.1) : rayons en pieds (les mêmes que la lumière « torch » du plateau, shared/vision.js). */
export const TORCH = Object.freeze({ bright: 20, dim: 20 });
/** Moral (règle maison) : bornes, valeur de départ par défaut, effets proposés des événements. */
export const MORALE = Object.freeze({ min: 2, max: 12, start: 7 });
export const MORALE_EVENTS = Object.freeze({ hurt: -1, leaderDown: -2, unpaid: -2, share: 1, victory: 1 });

const str = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const int = (v, d = 0) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) ? n : d; };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const isId = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v);
const isIso = (v) => typeof v === 'string' && /^\d{4}-\d\d-\d\dT[\d:.]+Z?$/.test(v);
const iso = (v) => (isIso(v) ? v.slice(0, 30) : null);

// ------------------------------------------------------------ règles de la campagne
/** Réglages des suivants (settings.followers) : { morale (règle maison, éteinte par défaut), start }. */
export function followerRules(settings) {
  const f = settings?.followers && typeof settings.followers === 'object' ? settings.followers : {};
  return { morale: f.morale === true, start: clamp(int(f.start, MORALE.start), MORALE.min, MORALE.max) };
}
/** Réglage nettoyé pour l'écriture (campaigns.checkSettings) ; null si illisible. */
export function cleanFollowerRules(v) {
  if (v === null) return { morale: false, start: MORALE.start };
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  return followerRules({ followers: v });
}
/**
 * Salaires proposés (cuivre par jour) : { skilled, untrained, src } — src 'rules' (règles de la version : table « Hirelings »
 * du SRD 5.2.1, table « Services » des versions de 2014) ou 'gm' (réglage du MJ, le même que « Travailler » des
 * intermèdes). 'house' ne reste que sur les contrats signés avant la revue 2.10.
 */
export function wagePresets(settings) {
  const r = dtRules(settings);
  const custom = r.custom.includes('skilledCp') || r.custom.includes('untrainedCp');
  const src = custom ? 'gm' : 'rules';
  return { skilled: r.skilledCp, untrained: r.untrainedCp, src };
}
/** Salaire proposé pour un rôle : { cp, kind, src }. */
export function wageFor(role, settings) {
  const p = wagePresets(settings);
  const kind = (ROLE_DEFAULTS[role] || ROLE_DEFAULTS.other).wage;
  return { cp: p[kind], kind, src: p.src };
}
/** Identifiant du bloc proposé pour un rôle parmi les monstres connus (Set ou liste d'identifiants), ou null. */
export function defaultRef(role, known) {
  const has = known instanceof Set ? (id) => known.has(id) : (id) => (known || []).includes(id);
  return (ROLE_DEFAULTS[role] || ROLE_DEFAULTS.other).refs.find(has) || null;
}

// ------------------------------------------------------------ charge et lumière
/** Taille d'un bloc (« Medium or Small » → medium). */
const sizeKey = (sz) => String(sz || '').trim().toLowerCase().split(/[\s,]+/)[0] || 'medium';
/** Capacité de charge d'un bloc (livres) : Force × multiplicateur de la taille (SRD 5.2.1). */
export function carryOf(stats) {
  const strScore = clamp(int(stats?.ab?.[0], 10), 1, 30);
  return Math.round(strScore * (CARRY_MULT[sizeKey(stats?.sz)] || 15));
}
/** Capacité retenue pour un suivant : réglée par le MJ, sinon celle du bloc pour un porteur, sinon 0 (elle ne compte pas). */
export function followerCarry(f) {
  if (Number.isFinite(Number(f?.carry)) && f.carry !== null && f.carry !== '') return clamp(int(f.carry), 0, FOLLOWER_LIMITS.carry);
  return f?.role === 'porter' ? carryOf(f?.cr?.stats) : 0;
}

// ------------------------------------------------------------ normalisation
function cleanWage(w, role, settings) {
  const d = wageFor(role, settings);
  if (!w || typeof w !== 'object') return d;
  const kind = w.kind === 'skilled' || w.kind === 'untrained' ? w.kind : d.kind;
  const cp = w.cp === undefined || w.cp === null || w.cp === '' ? d.cp : clamp(int(w.cp), 0, FOLLOWER_LIMITS.wageCp);
  return { cp, kind, src: ['rules', 'house', 'gm'].includes(w.src) ? w.src : 'gm' };
}
/** Part du butin vérifiée. */
export function cleanShare(s) {
  if (!s || typeof s !== 'object' || !SHARE_KINDS.includes(s.kind) || s.kind === 'none') return { kind: 'none' };
  if (s.kind === 'fixed') { const cp = clamp(int(s.cp), 0, FOLLOWER_LIMITS.cp); return cp ? { kind: 'fixed', cp } : { kind: 'none' }; }
  const parts = Math.round(clamp(Number(s.parts) || 0, 0, FOLLOWER_LIMITS.parts) * 100) / 100;
  return parts > 0 ? { kind: 'parts', parts } : { kind: 'none' };
}
/** Payeur vérifié. */
export function cleanPayer(p) {
  if (!p || typeof p !== 'object' || !PAYER_KINDS.includes(p.kind)) return { kind: 'party' };
  if (p.kind === 'char') return isId(p.charId) ? { kind: 'char', charId: p.charId } : { kind: 'party' };
  return { kind: p.kind };
}
function cleanDue(d) {
  if (!d || typeof d !== 'object' || !isId(d.id)) return null;
  const out = { id: d.id, cp: clamp(int(d.cp), 0, FOLLOWER_LIMITS.cp), charId: isId(d.charId) ? d.charId : null, userId: isId(d.userId) ? d.userId : null,
    reason: DUE_REASONS.includes(d.reason) ? d.reason : 'wage', status: ['pending', 'paid', 'refused', 'cancelled'].includes(d.status) ? d.status : 'pending', at: iso(d.at), by: isId(d.by) ? d.by : null };
  if (d.days !== undefined && d.days !== null) out.days = clamp(int(d.days), 0, FOLLOWER_LIMITS.days);
  if (d.answeredAt) out.answeredAt = iso(d.answeredAt);
  if (d.guild) { out.guild = true; out.charId = null; out.userId = null; }
  if (!out.guild && !out.charId) return null;
  return out;
}
function cleanMorale(m, rules) {
  const src = m && typeof m === 'object' ? m : {};
  const out = { value: clamp(int(src.value, rules.start), MORALE.min, MORALE.max), hints: [], log: [] };
  for (const h of Array.isArray(src.hints) ? src.hints : []) {
    if (!h || !isId(h.id) || !Object.prototype.hasOwnProperty.call(MORALE_EVENTS, h.k)) continue;
    out.hints.push({ id: h.id, k: h.k, d: clamp(int(h.d, MORALE_EVENTS[h.k]), -10, 10), at: iso(h.at) });
    if (out.hints.length >= FOLLOWER_LIMITS.hints) break;
  }
  for (const l of Array.isArray(src.log) ? src.log : []) {
    if (!l || typeof l !== 'object') continue;
    out.log.push({ at: iso(l.at), d: clamp(int(l.d), -10, 10), k: Object.prototype.hasOwnProperty.call(MORALE_EVENTS, l.k) || ['custom', 'test', 'flee', 'balk', 'hold'].includes(l.k) ? l.k : 'custom', v: clamp(int(l.v, out.value), MORALE.min, MORALE.max) });
  }
  out.log = out.log.slice(-FOLLOWER_LIMITS.log);
  if (src.test && typeof src.test === 'object' && Array.isArray(src.test.dice)) {
    const dice = src.test.dice.slice(0, 2).map((x) => clamp(int(x, 1), 1, 6));
    if (dice.length === 2) out.test = { dice, roll: dice[0] + dice[1], value: clamp(int(src.test.value, out.value), MORALE.min, MORALE.max), ok: dice[0] + dice[1] <= clamp(int(src.test.value, out.value), MORALE.min, MORALE.max), at: iso(src.test.at) };
  }
  if (src.balks) out.balks = true;
  return out;
}
/**
 * data d'un suivant vérifiée et bornée (forme stockée). settings : réglages de la campagne (salaires proposés, moral).
 * Ce qui est illisible est remplacé par la valeur par défaut ; jamais d'erreur.
 */
export function normalizeFollower(data, settings = {}) {
  const d = data && typeof data === 'object' ? data : {};
  const role = FOLLOWER_ROLES.includes(d.role) ? d.role : 'other';
  const cr = normalizeCreature({ ...(d.cr && typeof d.cr === 'object' ? d.cr : {}), id: 'fl', kind: 'other' }) || normalizeCreature({ id: 'fl', kind: 'other', name: '?' });
  const out = {
    role, cr,
    wage: cleanWage(d.wage, role, settings),
    days: clamp(int(d.days, 1), 1, FOLLOWER_LIMITS.days),
    hiredAt: iso(d.hiredAt),
    share: cleanShare(d.share),
    payer: cleanPayer(d.payer),
    status: FOLLOWER_STATUS.includes(d.status) ? d.status : 'hired',
    show: FOLLOWER_SHOW.includes(d.show) ? d.show : 'full',
    ctrl: isId(d.ctrl) ? d.ctrl : null,
    carry: d.carry === undefined || d.carry === null || d.carry === '' || !Number.isFinite(Number(d.carry)) ? null : clamp(int(d.carry), 0, FOLLOWER_LIMITS.carry),
    dues: (Array.isArray(d.dues) ? d.dues : []).map(cleanDue).filter(Boolean).slice(-FOLLOWER_LIMITS.dues),
    shares: (Array.isArray(d.shares) ? d.shares : []).filter((s) => s && isId(s.lootId)).slice(-FOLLOWER_LIMITS.shares).map((s) => ({ lootId: s.lootId, title: str(s.title, 120), ...cleanShare(s), at: iso(s.at) })).filter((s) => s.kind !== 'none'),
    past: (Array.isArray(d.past) ? d.past : []).filter((p) => p && typeof p === 'object').slice(-FOLLOWER_LIMITS.past).map((p) => ({ expId: isId(p.expId) ? p.expId : null, title: str(p.title, 160), days: clamp(int(p.days), 0, FOLLOWER_LIMITS.days), at: iso(p.at), status: FOLLOWER_STATUS.includes(p.status) ? p.status : 'ended' })),
  };
  if (d.endedAt) out.endedAt = iso(d.endedAt);
  if (d.endReason) out.endReason = ['fled', 'balked', 'unpaid', 'died', 'dismissed', 'contract'].includes(d.endReason) ? d.endReason : null;
  const rules = followerRules(settings);
  if (rules.morale || d.morale) out.morale = cleanMorale(d.morale, rules);
  return out;
}

// ------------------------------------------------------------ coûts et paiements
/** Coût du contrat prévu (cuivre) : salaire × durée. */
export const contractCp = (f) => Math.max(0, int(f?.wage?.cp)) * Math.max(0, int(f?.days));
/** Somme payée (demandes acceptées, caisse de la guilde comprise). */
export const paidCp = (f) => (f?.dues || []).filter((d) => d.status === 'paid').reduce((t, d) => t + int(d.cp), 0);
/** Somme demandée et pas encore réglée. */
export const pendingCp = (f) => (f?.dues || []).filter((d) => d.status === 'pending').reduce((t, d) => t + int(d.cp), 0);
/** Ce qui reste dû pour `days` jours de service (salaire × jours − payé − en attente), jamais négatif. */
export const owedCp = (f, days = f?.days) => Math.max(0, Math.max(0, int(f?.wage?.cp)) * Math.max(0, int(days)) - paidCp(f) - pendingCp(f));
/** Demandes refusées (salaire impayé). */
export const refusedDues = (f) => (f?.dues || []).filter((d) => d.status === 'refused');
/**
 * Répartit une somme entre des personnages (à parts égales ; les cuivres qui restent vont aux premiers) :
 * [{ charId, userId, cp }] sans ligne à 0.
 */
export function splitAmong(totalCp, chars) {
  const list = (chars || []).filter((c) => c && isId(c.charId));
  const total = Math.max(0, int(totalCp));
  if (!list.length || !total) return [];
  const each = Math.floor(total / list.length);
  let rest = total - each * list.length;
  return list.map((c) => ({ charId: c.charId, userId: c.userId || null, cp: each + (rest-- > 0 ? 1 : 0) })).filter((x) => x.cp > 0);
}
/** Montant en pièces pour l'action « money » du moteur : unité exacte la plus grande (po, pa, sinon pc). */
export function coinsFor(cp) {
  const n = Math.max(0, int(cp));
  if (n && n % 100 === 0) return { amount: n / 100, unit: 'gp' };
  if (n && n % 10 === 0) return { amount: n / 10, unit: 'sp' };
  return { amount: n, unit: 'cp' };
}

// ------------------------------------------------------------ fin de sortie
/**
 * Solde proposé d'un suivant à la fin d'une sortie : { id, days, wageCp (reste dû pour ces jours), share } ; un mort ou
 * un parti n'est payé que jusqu'à son départ (jours réglés par le MJ dans la feuille de solde).
 * @param {string} id
 * @param {any} f
 * @param {{ days?: any }} [options]
 */
export function settleLine(id, f, { days } = {}) {
  const served = clamp(int(days, f?.days ?? 1), 0, FOLLOWER_LIMITS.days);
  return { id, days: served, wageCp: owedCp(f, served), share: cleanShare(f?.share) };
}

// ------------------------------------------------------------ moral (règle maison)
/** Bande de moral pour l'affichage : steady (9 et plus), shaky (5 à 8), breaking (4 et moins). */
export const moraleBand = (v) => (int(v, MORALE.start) >= 9 ? 'steady' : int(v, MORALE.start) >= 5 ? 'shaky' : 'breaking');
/** Nouvelle valeur du moral après un changement (bornée). */
export const moraleAfter = (v, d) => clamp(int(v, MORALE.start) + int(d), MORALE.min, MORALE.max);
/** Test de moral (règle maison) : 2d6 tirés par rng(6) → 1..6 ; tenu si le total ne dépasse pas la jauge. */
export function moraleTest(value, rng) {
  const roll = () => clamp(int(rng ? rng(6) : 1 + Math.floor(Math.random() * 6), 1), 1, 6);
  const dice = [roll(), roll()];
  const v = clamp(int(value, MORALE.start), MORALE.min, MORALE.max);
  return { dice, roll: dice[0] + dice[1], value: v, ok: dice[0] + dice[1] <= v };
}
/** Un test est-il à proposer au MJ ? (blessure, chef tombé, salaire impayé en attente, ou jauge au plus bas). */
export const moraleTestSuggested = (m) => !!m && (m.hints || []).some((h) => ['hurt', 'leaderDown', 'unpaid'].includes(h.k)) || (!!m && m.value <= 4 && !m.test);

// ------------------------------------------------------------ lecture
/** Le suivant est-il en service (engagé, présent, à plus de 0 PV) ? */
export const inService = (f) => f?.status === 'hired';
/** Peut-il entrer dans un combat ? */
export const canFight = (f) => inService(f) && f?.cr?.active !== false && !(f?.cr?.hp && f.cr.hp.current <= 0);
/** Nom affiché (celui donné par le MJ, sinon celui du bloc dans la langue). */
export const followerName = (title, f, lang = 'fr') => str(title, FOLLOWER_LIMITS.name) || creatureName(f?.cr, lang);
/** État de santé en mot (unhurt | hurt | bloodied | down). */
export const followerHpState = (f) => creatureHpState(f?.cr);
/** Référence d'un suivant pour un jeton ou un combattant (identifiant de l'entrée). */
export const isFollowerId = isId;

// Journal d'audit consultable (3.2, lot 8, AD5) : recherche et filtres (qui, quoi, quand : lib/audit.js listAdmin),
// export CSV des lignes filtrées, durée de conservation réglable par l'administrateur (auth_policy « audit.keepDays » ;
// vide ou 0 = tout garder, comme avant la 3.2). Le journal ne contient jamais de contenu privé : seulement l'action, qui,
// qui est visé, la campagne et un détail court (noms recopiés, rôles, réglages) écrit par les services eux-mêmes.
import { listAdmin, logAdmin } from '../lib/audit.js';
import { lirePolitique, ecrirePolitique } from '../lib/politique.js';
import { AppError } from '../lib/errors.js';

export const CLE_CONSERVATION = 'audit.keepDays';
export const MAX_CSV = 10000;
const horloge = (ctx) => (typeof ctx?.horloge === 'function' ? Number(ctx.horloge()) : Date.now());

/** Filtres du journal lus dans une requête (texte, code d'action, jours). @param {any} q */
export function filtresDe(q = {}) {
  const s = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
  return { q: s(q.q, 120), who: s(q.who, 80), action: s(q.action, 40), from: s(q.from, 10), to: s(q.to, 10) };
}

/**
 * Cellule CSV sûre (logique pure) : guillemets doublés, entourée de guillemets si besoin ; une valeur qui commence par
 * = + - @ (ou une tabulation, un retour) est précédée d'une apostrophe : un tableur ne l'exécute jamais comme formule.
 * @param {unknown} v @param {string} [sep]
 */
export function celluleCsv(v, sep = ',') {
  let s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /["\n\r]/.test(s) || s.includes(sep) || s.includes(',') || s.includes(';') ? `"${s.replace(/"/g, '""')}"` : s;
}

const nomDe = (name, username, cli, lang) => (cli ? (lang === 'en' ? 'command line' : 'ligne de commande') : name ? `${name}${username ? ` (@${username})` : ''}` : '');

/**
 * Lignes filtrées du journal en CSV (UTF-8 avec BOM, séparateur « ; » en français, « , » en anglais : ce qu'attend un
 * tableur dans chaque langue). Colonnes : date, auteur, action (code), personne visée, campagne, détail (JSON court).
 * @param {any} ctx @param {any} filtres @param {{ lang?: string }} [o]
 */
export function auditCsv(ctx, filtres, { lang = 'fr' } = {}) {
  const sep = lang === 'en' ? ',' : ';';
  const head = lang === 'en' ? ['date', 'by', 'action', 'target', 'campaign', 'detail'] : ['date', 'auteur', 'action', 'personne visée', 'campagne', 'détail'];
  const { items } = listAdmin(ctx, { ...filtres, limit: MAX_CSV, max: MAX_CSV });
  const lignes = items.map((a) => [a.createdAt, nomDe(a.actorName, a.actorUsername, a.cli, lang), a.action, nomDe(a.targetName, a.targetUsername, false, lang), a.campaignName || '', a.detail ? JSON.stringify(a.detail) : '']);
  return `\ufeff${[head, ...lignes].map((l) => l.map((c) => celluleCsv(c, sep)).join(sep)).join('\r\n')}\r\n`;
}

/** Durée de conservation du journal (jours) ou null (tout garder). @param {any} ctx */
export function conservation(ctx) {
  const v = Number(lirePolitique(ctx, CLE_CONSERVATION));
  return Number.isInteger(v) && v > 0 ? v : null;
}

/**
 * Change la durée de conservation (30 à 3650 jours, 0 ou null = tout garder) ; confirmé, journalisé.
 * @param {any} ctx @param {any} admin @param {{ keepDays?: unknown, confirm?: unknown }} body
 */
export function changerConservation(ctx, admin, { keepDays, confirm } = {}) {
  if (confirm !== true) throw new AppError(400, 'confirm_required', 'Confirmation requise.');
  const v = keepDays == null || keepDays === '' ? 0 : Number(keepDays);
  if (!Number.isInteger(v) || (v !== 0 && (v < 30 || v > 3650))) throw new AppError(400, 'bad_request', 'Conservation du journal : de 30 à 3650 jours (0 = tout garder).');
  const avant = conservation(ctx);
  ecrirePolitique(ctx, CLE_CONSERVATION, String(v), admin?.id);
  if (avant !== conservation(ctx)) logAdmin(ctx, admin?.id || null, 'audit_retention', { detail: { keepDays: conservation(ctx), before: avant } });
  return { keepDays: conservation(ctx), purged: purgerAudit(ctx) };
}

/**
 * Oublie les lignes plus anciennes que la durée de conservation (rien sans réglage) ; une ligne « audit_purged » dit
 * combien (jamais lesquelles). Rend le nombre de lignes effacées.
 * @param {any} ctx
 */
export function purgerAudit(ctx) {
  const jours = conservation(ctx);
  if (!jours) return 0;
  const limite = new Date(horloge(ctx) - jours * 86400e3).toISOString();
  const n = ctx.db.prepare("DELETE FROM admin_audit WHERE created_at < ? AND action <> 'audit_retention'").run(limite).changes;
  if (n) logAdmin(ctx, null, 'audit_purged', { detail: { rows: n, keepDays: jours } });
  return n;
}

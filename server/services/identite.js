// 3.2 (lot 8, AD10) : identité de l'instance (nom, emblème, couleurs) et page d'accueil publique facultative.
// - Identité : réglée par l'administrateur complet (GET/PUT /admin/identity), rangée dans auth_policy
//   « instance.identity » (validation : shared/identite.js) ; lue par tous (GET /api/instance, sans connexion :
//   écran de connexion) et jointe aux fonctions du serveur (features().identity) pour le titre de l'appli.
// - Page d'accueil publique : COUPÉE par défaut. Allumée, elle montre le texte de l'administrateur et les campagnes dont
//   un MJ ACTUEL a demandé la présence (nom et présentation écrits par lui : auth_policy « instance.public.campaigns ») ;
//   rien d'autre d'une campagne (ni membres, ni entrées, ni fiches). Un MJ qui n'est plus MJ : sa campagne disparaît.
import { now } from '../lib/ids.js';
import { AppError, bad, forbidden } from '../lib/errors.js';
import { logAdmin } from '../lib/audit.js';
import { parseJson } from '../db/index.js';
import { refuserSiBac } from '../lib/bac.js'; // 3.2 (lot 10, UX7)
import { lireIdentite, validerIdentite, PITCH_MAX } from '../../shared/identite.js';

const CLE = 'instance.identity';
const CLE_CAMPAGNES = 'instance.public.campaigns';
const lire = (ctx, k) => ctx.db.prepare('SELECT value FROM auth_policy WHERE key = ?').get(k)?.value ?? null;
const ecrire = (ctx, k, v, by) => ctx.db.prepare(`INSERT INTO auth_policy (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`).run(k, v, by, now());

/** Identité complète (réglages de l'administrateur). */
export const identite = (ctx) => lireIdentite(lire(ctx, CLE));
/** Écran de réglage : l'identité et les campagnes que leur MJ a demandé de montrer (même page coupée). */
export const reglages = (ctx) => ({ ...identite(ctx), campaigns: campagnesPubliques(ctx, { toutes: true }) });

/**
 * Règle l'identité (administrateur complet, confirmé) ; champs absents : inchangés.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} admin
 * @param {any} input
 */
export function regler(ctx, admin, input = {}) {
  const avant = identite(ctx);
  const r = validerIdentite(input, avant);
  if (!r.ok) throw new AppError(400, 'bad_identity', 'Identité de l’instance invalide.', { field: r.field, reason: r.reason });
  ecrire(ctx, CLE, JSON.stringify(r.value), admin.id);
  const quoi = ['name', 'emblem', 'colors', 'publicPage'].filter((k) => JSON.stringify(avant[k]) !== JSON.stringify(r.value[k]));
  if (quoi.length) logAdmin(ctx, admin.id, 'instance_identity', { detail: { changed: quoi, publicPage: r.value.publicPage.on } });
  return { ...r.value, campaigns: campagnesPubliques(ctx, { toutes: true }) };
}

const liste = (ctx) => { const o = parseJson(lire(ctx, CLE_CAMPAGNES), {}); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; };
/** Campagnes montrées : demandées par un MJ actuel, campagne active. `toutes` : aussi quand la page est coupée (réglages). */
function campagnesPubliques(ctx, { toutes = false } = {}) {
  if (!toutes && !identite(ctx).publicPage.on) return [];
  const out = [];
  const gm = ctx.db.prepare("SELECT 1 FROM memberships WHERE campaign_id = ? AND user_id = ? AND role = 'gm'");
  const camp = ctx.db.prepare('SELECT id, name, archived_at FROM campaigns WHERE id = ?');
  for (const [cid, v] of Object.entries(liste(ctx))) {
    const c = camp.get(cid);
    if (!c || c.archived_at || !v?.by || !gm.get(cid, v.by)) continue;
    out.push(toutes ? { id: c.id, name: c.name, pitch: String(v.pitch || '') } : { name: c.name, pitch: String(v.pitch || '') });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

/**
 * Ce que tout le monde voit (sans connexion) : nom, emblème, couleurs ; la page d'accueil seulement si elle est allumée.
 * @param {import('../lib/types.js').Ctx} ctx
 */
export function publique(ctx) {
  const i = identite(ctx);
  return { name: i.name, emblem: i.emblem, colors: i.colors, publicPage: i.publicPage.on ? { text: i.publicPage.text, campaigns: campagnesPubliques(ctx) } : null };
}

/** Pour features() (/me) : l'identité sans la page d'accueil ni l'image importée (GET /instance la donne). */
export const pourFonctions = (ctx) => { const i = identite(ctx); return { name: i.name, emblem: i.emblem.kind === 'image' ? { kind: 'image' } : i.emblem, colors: i.colors }; };

/**
 * Présence d'une campagne sur la page d'accueil publique, vue par son MJ.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} actor
 */
export function vitrine(ctx, actor) {
  if (!actor.isGm) throw forbidden('Réservé au MJ.');
  const v = liste(ctx)[actor.campaignId];
  return { listed: !!v, pitch: v?.pitch || '', pageOn: identite(ctx).publicPage.on };
}

/**
 * Le MJ demande ou retire la présence de sa campagne (nom de la campagne et présentation qu'il écrit, rien d'autre).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} actor
 * @param {{ listed?: any, pitch?: any }} input
 */
export function reglerVitrine(ctx, actor, input = {}) {
  if (!actor.isGm) throw forbidden('Réservé au MJ.');
  const all = liste(ctx);
  if (input.listed === true) {
    refuserSiBac(ctx, actor.campaignId); // la campagne d'essai ne se présente jamais sur la page publique
    const pitch = String(input.pitch ?? '').trim();
    if (pitch.length > PITCH_MAX) throw bad(`Présentation trop longue : ${PITCH_MAX} caractères au plus.`, 'pitch_too_long');
    all[actor.campaignId] = { pitch, by: actor.userId, at: now() };
  } else delete all[actor.campaignId];
  ecrire(ctx, CLE_CAMPAGNES, JSON.stringify(all), actor.userId);
  return vitrine(ctx, actor);
}

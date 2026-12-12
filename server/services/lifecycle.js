// Cycle de vie des campagnes (2.6, lot 5, A8) : archiver (lecture seule pour tous) et désarchiver, transmettre à un
// autre membre qui devient MJ, cloner comme modèle (réglages, version de règles, contenu maison, outils du MJ et
// squelette du wiki, sans personnages ni soirées), accord des membres pour l'export vers un autre serveur. L'export et
// l'import eux-mêmes sont dans services/campaignarchive.js. Chaque geste laisse une ligne au journal d'administration.
import fs from 'node:fs';
import path from 'node:path';
import { newId, now } from '../lib/ids.js';
import { AppError, bad, forbidden, notFound } from '../lib/errors.js';
import { str, bool } from '../lib/validate.js';
import { logAdmin } from '../lib/audit.js';
import { parseJson, toJson } from '../db/index.js';
import { checkSettings } from './campaigns.js';
import { invalidateNames } from './entries.js';
import { donneesPretes } from '../schemas/index.js';
import { notifyUser } from './notifications.js';
import { revokeByCreator as revokeDisplays } from './display.js';
import { forget as forgetAmbiance } from './ambiance.js';
import { assertMayCreate, applyQuota, quotaOf, grantOf, activeCreated, usage, creationRights } from './quotas.js';
import { clonePick, cloneSettings, cloneData, remapIds, remapJson, unlinkMissing } from '../../shared/campagnes.js';
import { refuserSiBac } from '../lib/bac.js'; // 3.2 (lot 10, UX7)
import { gestePermis, estJoueurs } from '../../shared/tenue.js'; // 4.0 (table-joueurs)

const MB = 1024 * 1024;

function campaignRow(ctx, cid) {
  const c = ctx.db.prepare('SELECT * FROM campaigns WHERE id = ?').get(String(cid || ''));
  if (!c) throw notFound('Campagne introuvable.');
  return c;
}
const roleOf = (ctx, cid, uid) => ctx.db.prepare('SELECT role FROM memberships WHERE campaign_id = ? AND user_id = ?').get(cid, uid)?.role || null;
/**
 * Qui gère la campagne : un de ses MJ, ou un administrateur (même sans en être membre). Un membre qui n'est pas MJ
 * reçoit « Réservé au MJ. », un non-membre « Campagne introuvable. » (on ne dit pas qu'elle existe).
 */
function manager(ctx, user, cid, { orga = false } = {}) {
  const c = campaignRow(ctx, cid);
  const role = roleOf(ctx, c.id, user.id);
  if (user.isAdmin) return { c, role };
  if (!role) throw notFound('Campagne introuvable.');
  // 4.0 (table-joueurs) : archiver, désarchiver et la vue d'ensemble : aussi l'organisateur d'une campagne entre joueurs
  if (orga && role === 'player' && gestePermis({ role, isGm: false }, parseJson(c.settings), user.id, 'archiver')) return { c, role };
  if (role !== 'gm') throw forbidden('Réservé au MJ.');
  return { c, role };
}
const nameOf = (ctx, uid) => ctx.db.prepare('SELECT display_name FROM users WHERE id = ?').get(uid)?.display_name || null;
const publish = (ctx, cid) => ctx.hub?.publish(cid, { kind: 'campaign', id: cid, action: 'updated' });

// ------------------------------------------------------------ archiver

/** Archive : la campagne passe en lecture seule pour tous (lib/archived.js), sans notifications ni rappels. */
export function archive(ctx, user, cid) {
  const { c } = manager(ctx, user, cid, { orga: true });
  refuserSiBac(ctx, c.id); // 3.2 (UX7) : une campagne d'essai se supprime, elle ne s'archive pas
  if (c.archived_at) return state(ctx, c.id);
  ctx.db.prepare('UPDATE campaigns SET archived_at = ?, archived_by = ? WHERE id = ?').run(now(), user.id, c.id);
  forgetAmbiance(ctx, c.id); // 2.10 (revue) : l'ambiance en cours s'arrête ; désarchivée, la campagne repart en silence
  logAdmin(ctx, user.id, 'campaign_archived', { campaignId: c.id, detail: { campaignName: c.name } });
  publish(ctx, c.id);
  return state(ctx, c.id);
}
/**
 * Désarchive. Un MJ qui n'est pas administrateur ne dépasse pas la limite de campagnes actives du compte qui a créé la
 * campagne (droit de créer des campagnes, services/quotas.js) ; une campagne créée par un administrateur, ou avant
 * la 2.6, n'a pas de limite.
 */
export function unarchive(ctx, user, cid) {
  const { c } = manager(ctx, user, cid, { orga: true });
  if (!c.archived_at) return state(ctx, c.id);
  if (!user.isAdmin && c.created_by) {
    const creator = ctx.db.prepare('SELECT id, display_name, is_admin FROM users WHERE id = ?').get(c.created_by);
    if (creator && !creator.is_admin) {
      const g = grantOf(ctx, creator.id);
      if (!g || activeCreated(ctx, creator.id) >= g.maxCampaigns) throw new AppError(403, 'campaign_limit', `Limite de campagnes actives atteinte pour ${creator.display_name} : archive une autre campagne ou demande à l’administrateur.`);
    }
  }
  ctx.db.prepare('UPDATE campaigns SET archived_at = NULL, archived_by = NULL WHERE id = ?').run(c.id);
  logAdmin(ctx, user.id, 'campaign_unarchived', { campaignId: c.id, detail: { campaignName: c.name } });
  publish(ctx, c.id);
  return state(ctx, c.id);
}
export function state(ctx, cid) {
  const c = campaignRow(ctx, cid);
  return { id: c.id, name: c.name, archivedAt: c.archived_at || null, archivedByName: c.archived_by ? nameOf(ctx, c.archived_by) : null };
}

// ------------------------------------------------------------ transmettre

/**
 * Transmet la campagne à un autre membre, qui devient MJ. keepGm : celui qui transmet reste MJ (sinon il devient
 * joueur). demoteOthers (administrateur) : les MJ actuels deviennent joueurs. La campagne garde toujours un MJ.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} user
 * @param {string} cid
 * @param {{ userId?: string, keepGm?: boolean, demoteOthers?: boolean }} [options]
 */
export function transfer(ctx, user, cid, { userId, keepGm = true, demoteOthers = false } = {}) {
  const { c, role } = manager(ctx, user, cid);
  refuserSiBac(ctx, c.id); // 3.2 (UX7) : la campagne d'essai reste au compte qui l'a ouverte
  // 4.0 (table-joueurs) : une campagne tenue par les joueurs passe à un MJ par la bascule (services/tablejoueurs.js)
  if (estJoueurs(parseJson(c.settings))) throw bad('Campagne tenue par les joueurs : pour donner la direction à un MJ, passe-la en mode normal (Réglages → Campagne).', 'players_mode');
  const target = ctx.db.prepare('SELECT u.id, u.username, u.display_name, u.disabled, m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.campaign_id = ? AND m.user_id = ?').get(c.id, String(userId || ''));
  if (!target) throw notFound('Membre introuvable.');
  if (target.id === user.id) throw bad('Choisis un autre membre que toi.');
  if (target.disabled) throw bad('Ce compte est bloqué.');
  const keep = bool(keepGm, true);
  const gms = ctx.db.prepare("SELECT user_id FROM memberships WHERE campaign_id = ? AND role = 'gm'").all(c.id).map((r) => r.user_id);
  // qui cesse d'être MJ : celui qui transmet (s'il ne reste pas MJ), ou tous les autres MJ (choix de l'administrateur)
  const demoted = bool(demoteOthers) ? gms.filter((g) => g !== target.id) : (role === 'gm' && !keep ? [user.id] : []);
  if (target.role === 'gm' && !demoted.length) throw bad(`${target.display_name} est déjà MJ de cette campagne.`);
  ctx.db.transaction(() => {
    ctx.db.prepare("UPDATE memberships SET role = 'gm' WHERE campaign_id = ? AND user_id = ?").run(c.id, target.id);
    for (const g of demoted) ctx.db.prepare("UPDATE memberships SET role = 'player' WHERE campaign_id = ? AND user_id = ?").run(c.id, g);
  })();
  for (const g of demoted) revokeDisplays(ctx, g, c.id); // écrans de table ouverts par un ancien MJ (B-1)
  for (const uid of [target.id, ...demoted]) { ctx.hub?.dropUser(c.id, uid); ctx.hub?.publish(c.id, { kind: 'member', id: uid, action: 'updated' }); }
  notifyUser(ctx, target.id, c.id, 'campaign_transferred', { campaign: c.name, by: user.displayName || nameOf(ctx, user.id) });
  logAdmin(ctx, user.id, 'campaign_transferred', { targetUserId: target.id, campaignId: c.id, detail: { campaignName: c.name, targetName: target.display_name, targetUsername: target.username, demoted: demoted.map((g) => nameOf(ctx, g)).filter(Boolean), keepGm: !demoted.includes(user.id) } });
  return { ok: true, gm: { id: target.id, displayName: target.display_name }, demoted };
}

// ------------------------------------------------------------ cloner comme modèle

/**
 * Ce qu'un clone reprendrait : entrées (squelette du wiki et outils du MJ, clonePick), contenu maison, fichiers
 * référencés par ces entrées (publiés, réservés aux MJ ou à soi). Rien n'est écrit.
 */
export function clonePlan(ctx, user, cid) {
  const c = campaignRow(ctx, cid);
  const gmIds = ctx.db.prepare("SELECT user_id FROM memberships WHERE campaign_id = ? AND role = 'gm'").all(c.id).map((r) => r.user_id);
  const all = ctx.db.prepare('SELECT * FROM entries WHERE campaign_id = ? AND deleted_at IS NULL ORDER BY created_at').all(c.id);
  let picked = all.filter((e) => clonePick(e, { gmIds, actorId: user.id }));
  // un repère suit sa carte : sans la carte, il ne part pas
  for (let changed = true; changed;) {
    const ids = new Set(picked.map((e) => e.id));
    const next = picked.filter((e) => e.type !== 'pin' || (e.parent_id && ids.has(e.parent_id)));
    changed = next.length !== picked.length;
    picked = next;
  }
  const ids = new Set(picked.map((e) => e.id));
  const homebrew = ctx.db.prepare('SELECT * FROM homebrew WHERE campaign_id = ? ORDER BY created_at').all(c.id);
  // fichiers cités par les entrées reprises (identifiant dans les données ou adresse dans le texte)
  const text = picked.map((e) => `${e.body}\n${e.data}`).join('\n');
  const assets = ctx.db.prepare('SELECT * FROM assets WHERE campaign_id = ?').all(c.id)
    .filter((a) => (a.visibility === 'group' || a.visibility === 'gm' || a.owner_id === user.id) && text.includes(a.id));
  return { c, entries: picked, ids, homebrew, assets, bytes: assets.reduce((n, a) => n + a.size, 0) };
}

/** Entrées rangées pour l'écriture : chaque parent (présent dans `ids`) avant ses enfants ; un cycle garde l'ordre reçu. */
export function parentsFirst(list, ids) {
  const out = []; const done = new Set(); let rest = [...list];
  while (rest.length) {
    const ready = rest.filter((e) => !e.parent_id || !ids.has(e.parent_id) || done.has(e.parent_id));
    const batch = ready.length ? ready : rest;
    for (const e of batch) { out.push(e); done.add(e.id); }
    const taken = new Set(batch.map((e) => e.id));
    rest = rest.filter((e) => !taken.has(e.id));
  }
  return out;
}

/**
 * Nouvelle campagne à partir d'une autre (modèle) ; le cloneur en est le MJ ; soumis au droit de créer des campagnes.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} user
 * @param {string} cid
 * @param {{ name?: string }} [options]
 */
export function cloneCampaign(ctx, user, cid, { name } = {}) {
  manager(ctx, user, cid);
  refuserSiBac(ctx, cid); // 3.2 (UX7) : rien ne sort de la campagne d'essai
  const grant = assertMayCreate(ctx, user);
  const plan = clonePlan(ctx, user, cid);
  const src = plan.c;
  const nm = str(name || `${src.name} (2)`, { name: 'nom', min: 1, max: 120 });
  const srcSettings = parseJson(src.settings);
  const settings = checkSettings(cloneSettings(srcSettings), { creating: true });
  // vues proposées par le MJ : écrites seulement par leurs routes (checkSettings les retire), reprises telles quelles
  if (srcSettings.layoutTemplates !== undefined) settings.layoutTemplates = srcSettings.layoutTemplates;
  // quotas du nouveau : ceux du droit du MJ autonome ; pour un administrateur, ceux de la campagne d'origine
  const quota = grant ? { storageMb: grant.storageMb, aiCalls: grant.aiCalls, aiPeriod: grant.aiPeriod } : quotaOf(ctx, src.id);
  if (quota.storageMb != null && plan.bytes > quota.storageMb * MB) {
    throw new AppError(413, 'quota_storage', `Les fichiers du modèle (${String(Math.round(plan.bytes / MB * 10) / 10).replace('.', ',')} Mo) dépassent la place de la nouvelle campagne (${quota.storageMb} Mo).`);
  }
  const id = newId();
  const t = now();
  const map = new Map([[src.id, id]]);
  for (const e of plan.entries) map.set(e.id, newId());
  for (const a of plan.assets) map.set(a.id, newId());
  const keep = new Set(plan.entries.map((e) => map.get(e.id)));
  // fichiers copiés d'abord (effacés si l'écriture en base échoue)
  const copied = [];
  try {
    for (const a of plan.assets) {
      const to = path.join(ctx.config.uploadsDir, map.get(a.id));
      fs.copyFileSync(path.join(ctx.config.uploadsDir, a.id), to);
      copied.push(to);
      // empreinte de flou (3.0, VP11), si l'image en a une
      try { fs.copyFileSync(path.join(ctx.config.uploadsDir, `${a.id}.flou`), `${to}.flou`); copied.push(`${to}.flou`); } catch { /* sans empreinte */ }
    }
    ctx.db.transaction(() => {
      ctx.db.pragma('defer_foreign_keys = ON');
      ctx.db.prepare('INSERT INTO campaigns (id, name, settings, created_at, created_by) VALUES (?, ?, ?, ?, ?)').run(id, nm, toJson(settings), t, user.id);
      ctx.db.prepare("INSERT INTO memberships (campaign_id, user_id, role, joined_at) VALUES (?, ?, 'gm', ?)").run(id, user.id, t);
      applyQuota(ctx, id, quota, user.id);
      const hb = ctx.db.prepare('INSERT INTO homebrew (id, campaign_id, kind, slug, data, published, version, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)');
      for (const h of plan.homebrew) hb.run(newId(), id, h.kind, h.slug, remapIds(h.data, map), h.published, user.id, t, t);
      const ins = ctx.db.prepare(`INSERT INTO entries (id, campaign_id, owner_id, type, title, body, data, visibility, collab, parent_id, session_id, character_id, pinned, version, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, 1, ?, ?)`);
      // parents d'abord (une entrée ne pointe que vers une entrée déjà écrite)
      for (const e of parentsFirst(plan.entries, plan.ids)) {
        const body = unlinkMissing(remapIds(e.body, map), keep);
        const data = remapJson(cloneData(e.type, parseJson(e.data), { keep: plan.ids }), map);
        ins.run(map.get(e.id), id, user.id, e.type, e.title, body, toJson(donneesPretes(e.type, data, { mode: 'import' })), e.visibility, e.collab, e.parent_id && plan.ids.has(e.parent_id) ? map.get(e.parent_id) : null, e.pinned, t, t);
      }
      const links = ctx.db.prepare(`SELECT l.* FROM entry_links l JOIN entries a ON a.id = l.from_id WHERE a.campaign_id = ?`).all(src.id);
      const lk = ctx.db.prepare('INSERT OR IGNORE INTO entry_links (from_id, to_id, kind) VALUES (?, ?, ?)');
      for (const l of links) if (plan.ids.has(l.from_id) && plan.ids.has(l.to_id)) lk.run(map.get(l.from_id), map.get(l.to_id), l.kind);
      const as = ctx.db.prepare('INSERT INTO assets (id, campaign_id, owner_id, mime, size, sha256, name, visibility, entry_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
      for (const a of plan.assets) as.run(map.get(a.id), id, user.id, a.mime, a.size, a.sha256, a.name, a.visibility, a.entry_id && plan.ids.has(a.entry_id) ? map.get(a.entry_id) : null, t);
    })();
  } catch (e) {
    for (const f of copied) { try { fs.unlinkSync(f); } catch { /* déjà absent */ } }
    throw e;
  }
  invalidateNames(ctx);
  const counts = { entries: plan.entries.length, homebrew: plan.homebrew.length, files: plan.assets.length };
  logAdmin(ctx, user.id, 'campaign_cloned', { targetUserId: user.id, campaignId: id, detail: { campaignName: nm, sourceName: src.name, sourceId: src.id, ...counts } });
  return { id, name: nm, ...counts };
}

// ------------------------------------------------------------ accord pour l'export

export function consentOf(ctx, cid, uid) {
  return ctx.db.prepare('SELECT granted_at FROM export_consents WHERE campaign_id = ? AND user_id = ?').get(cid, uid)?.granted_at || null;
}
/** Mon accord pour que mes données privées de la campagne partent dans un export (tout membre, pour lui-même). */
export function setConsent(ctx, actor, on) {
  if (bool(on)) ctx.db.prepare('INSERT OR IGNORE INTO export_consents (campaign_id, user_id, granted_at) VALUES (?, ?, ?)').run(actor.campaignId, actor.userId, now());
  else ctx.db.prepare('DELETE FROM export_consents WHERE campaign_id = ? AND user_id = ?').run(actor.campaignId, actor.userId);
  return { consent: !!consentOf(ctx, actor.campaignId, actor.userId), grantedAt: consentOf(ctx, actor.campaignId, actor.userId) };
}
/** Membres et leur accord (pour le MJ qui prépare un export : noms seulement, aucun décompte de leurs données privées). */
export function consents(ctx, cid) {
  return ctx.db.prepare(`SELECT u.id, u.display_name AS displayName, m.role, x.granted_at AS grantedAt FROM memberships m JOIN users u ON u.id = m.user_id
    LEFT JOIN export_consents x ON x.campaign_id = m.campaign_id AND x.user_id = m.user_id WHERE m.campaign_id = ? ORDER BY u.display_name COLLATE NOCASE`).all(cid)
    .map((r) => ({ id: r.id, displayName: r.displayName, role: r.role, consent: !!r.grantedAt }));
}

// ------------------------------------------------------------ vue d'ensemble pour le MJ

/** Réglages → Campagne : état, consommation et quotas, droit de cloner, plan du clone, accords pour l'export. */
export function overview(ctx, user, cid) {
  const { c } = manager(ctx, user, cid, { orga: true });
  const plan = clonePlan(ctx, user, c.id);
  return {
    ...state(ctx, c.id),
    usage: usage(ctx, c.id),
    rights: creationRights(ctx, user),
    clone: { entries: plan.entries.length, homebrew: plan.homebrew.length, files: plan.assets.length, bytes: plan.bytes },
    members: consents(ctx, c.id),
  };
}

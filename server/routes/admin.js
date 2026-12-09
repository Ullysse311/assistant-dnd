// Administration (Réglages → Administration) : comptes, adhésions, invitations en attente, campagnes, journal.
// Toutes les routes sont réservées aux administrateurs (ctx.mw.admin) ; toute écriture exige { confirm: true }.
import fs from 'node:fs';
import * as admin from '../services/admin.js';
import * as campaigns from '../services/campaigns.js';
import * as backups from '../services/backups.js';
import { checkLogin } from '../services/users.js';
import { listAdmin, logAdmin } from '../lib/audit.js';
import { COOKIE } from '../lib/auth.js';
import { sha256 } from '../lib/ids.js';
import { AppError, notFound } from '../lib/errors.js';
import { bool } from '../lib/validate.js';
import { loginLimit, loginContext } from '../lib/login-limit.js';
import { langOf, tr } from '../lib/i18n.js';
import { voitCampagne } from '../lib/roles-admin.js';

export default function (router, ctx) {
  const A = ctx.mw.admin;
  const confirmed = (req) => { admin.needConfirm(req.body); return req.body; };

  // ---- comptes
  router.get('/admin/users', A, (req, res) => res.json({ items: admin.listUsers(ctx, { q: req.query.q }) }));
  router.get('/admin/users/:uid', A, (req, res) => res.json({ user: admin.getUserDetail(ctx, req.params.uid) }));
  router.post('/admin/users/:uid/reset-link', A, (req, res) => res.status(201).json(admin.createResetLink(ctx, req.user, req.params.uid, confirmed(req))));
  router.post('/admin/users/:uid/reset-link/revoke', A, (req, res) => { confirmed(req); res.json(admin.revokeResetLinks(ctx, req.user, req.params.uid)); });
  router.post('/admin/users/:uid/disable', A, (req, res) => { confirmed(req); res.json(admin.setDisabled(ctx, req.user, req.params.uid, true)); });
  router.post('/admin/users/:uid/enable', A, (req, res) => { confirmed(req); res.json(admin.setDisabled(ctx, req.user, req.params.uid, false)); });
  router.post('/admin/users/:uid/signout', A, (req, res) => {
    confirmed(req);
    const tok = req.cookies?.[COOKIE];
    res.json(admin.signOutEverywhere(ctx, req.user, req.params.uid, { currentHash: tok ? sha256(tok) : null }));
  });
  router.post('/admin/users/:uid/admin', A, (req, res) => {
    const b = confirmed(req);
    res.json(admin.setAdmin(ctx, req.user, req.params.uid, bool(b.isAdmin), { confirmUsername: b.confirmUsername }));
  });

  // ---- adhésions (l'administrateur n'a pas besoin d'être membre de la campagne)
  router.post('/admin/campaigns/:cid/members/:uid/role', A, (req, res) => res.json(admin.setMemberRole(ctx, req.user, req.params.cid, req.params.uid, confirmed(req).role)));
  router.post('/admin/campaigns/:cid/members/:uid/remove', A, (req, res) => { confirmed(req); res.json(admin.removeMember(ctx, req.user, req.params.cid, req.params.uid)); });

  // ---- invitations en attente
  // 3.2 (AD4) : un modérateur de campagne ne voit que les invitations et les campagnes qu'il modère (voitCampagne)
  router.get('/admin/invites', A, (req, res) => res.json({ items: admin.listPendingInvites(ctx).filter((i) => voitCampagne(req.user, i.campaignId)) }));
  router.post('/admin/invites/:ref/revoke', A, (req, res) => { confirmed(req); res.json(admin.revokeInvite(ctx, req.user, req.params.ref, { voit: (cid) => voitCampagne(req.user, cid) })); });

  // ---- campagnes
  router.get('/admin/campaigns', A, (req, res) => res.json({ items: admin.listAllCampaigns(ctx).filter((c) => voitCampagne(req.user, c.id)) }));
  router.post('/admin/campaigns', A, (req, res) => {
    const b = confirmed(req);
    res.status(201).json(admin.createCampaign(ctx, req.user, { name: b.name, settings: b.settings || {}, gmUserId: b.gmUserId || null }));
  });

  // ---- 3.2 (lot 8, AD4) : rôles délégués (administrateur complet seulement : lib/roles-admin.js, règle « null »)
  router.get('/admin/roles', A, (req, res) => res.json(admin.listRoles(ctx)));
  router.post('/admin/roles/:uid', A, (req, res) => {
    const b = confirmed(req);
    res.json(admin.setRoles(ctx, req.user, req.params.uid, { portees: b.portees ?? [], campagnes: b.campagnes ?? [] }));
  });

  // ---- journal d'administration
  router.get('/admin/audit', A, (req, res) => res.json(listAdmin(ctx, { limit: req.query.limit ?? 50, before: req.query.before, user: req.query.user })));

  // ---- sauvegardes depuis l'appli (QA MJ-25) : lister, sauvegarder maintenant, télécharger (mot de passe redemandé)
  router.get('/admin/backups', A, (req, res) => res.json(backups.overview(ctx)));
  router.post('/admin/backups', A, async (req, res) => { confirmed(req); res.status(201).json(await backups.createBackup(ctx, req.user)); });
  // l'archive contient TOUTES les données (notes privées comprises) et le secret du serveur : le mot de passe de
  // l'administrateur est redemandé (limites de connexion habituelles : par adresse et par compte), et le geste est journalisé
  const pwLimit = loginLimit(ctx, (req, res) => res.status(429).json({ error: { code: 'rate_limited', message: tr('Trop de tentatives. Réessaie dans une minute.', langOf(req)) } }));
  router.post('/admin/backups/:name/download', A, pwLimit, (req, res) => {
    confirmed(req);
    const { file, bytes } = backups.archivePath(ctx.config, req.params.name);
    try { checkLogin(ctx, req.user.username, String(req.body?.password ?? ''), loginContext(ctx, req)); } catch (e) {
      if (e?.status === 429) throw e;
      throw new AppError(403, 'bad_password', 'Mot de passe incorrect.');
    }
    logAdmin(ctx, req.user.id, 'backup_downloaded', { detail: { name: req.params.name, bytes } });
    res.set({ 'Content-Type': 'application/gzip', 'Content-Length': String(bytes), 'Content-Disposition': `attachment; filename="${req.params.name}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });

  // ---- invitation sans campagne (compte seul ou nouvel administrateur), ou dans une campagne choisie : journalisée
  router.post('/admin/invites', A, (req, res) => {
    const b = req.body || {};
    // un lien qui crée un ADMINISTRATEUR est confirmé comme les autres actions sensibles
    if (b.makeAdmin) admin.needConfirm(b);
    const campaignId = b.campaignId ? String(b.campaignId) : null;
    if (campaignId && !ctx.db.prepare('SELECT 1 FROM campaigns WHERE id = ?').get(campaignId)) throw notFound('Campagne introuvable.');
    // 3.2 (AD4) : un modérateur invite seulement dans une campagne qu'il modère ; un co-administrateur jamais « administrateur »
    if (!voitCampagne(req.user, campaignId)) throw notFound('Campagne introuvable.');
    const out = campaigns.createInvite(ctx, req.user, { ...b, campaignId });
    logAdmin(ctx, req.user.id, 'invite_created', { campaignId, detail: { role: out.role, makeAdmin: !!b.makeAdmin, expiresAt: out.expiresAt } });
    res.status(201).json(out);
  });
}

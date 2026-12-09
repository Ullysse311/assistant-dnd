// Accès des routes de server/routes/supervision.js (3.2, lot 8 : mesures du serveur, historique, mesures d'usage,
// journal d'audit consultable, santé des comptes, limites, sonde de production). Toutes les routes /admin/* sont
// réservées à l'administrateur ; les écritures exigent { confirm: true }. GET /metrics (Prometheus) est servi en local :
// la Forge appelle le serveur sur la boucle locale sans mandataire, donc tout acteur le reçoit (derrière Caddy, seuls un
// administrateur connecté ou son jeton d'API : test/server/supervision.test.js).
const ADMIN = { attendu: 'admin' };
const C = { confirm: true };
/** Compte neuf visé par un geste groupé (un geste mal refusé ne touche jamais un compte du monde). */
const compteNeuf = async (m) => ({ corps: { ...C, action: 'signout', ids: [m.nouveauCompte('forge-sante').id] } });
/** La sonde allumée par la matrice est rééteinte aussitôt (état de référence : éteinte, aucun passage planifié). */
const eteindre = async (m) => { const svc = await m.imp('server/services/sonde.js'); svc.eteindreSonde(m.ctx, { id: m.comptes.admin.id }, C); };

export default {
  'GET /metrics': { attendu: 'public' },
  'GET /admin/metrics': ADMIN,
  'GET /admin/metrics/history': ADMIN,
  'POST /usage': { attendu: 'compte', ok: 202, corps: { v: '0.0.0', screens: { forge: 1 }, loads: [{ k: 'boot', ms: 100 }] } },
  'GET /admin/usage': ADMIN,
  'PUT /admin/usage/policy': { ...ADMIN, corps: { ...C, enabled: true } },
  'GET /admin/audit/search': ADMIN,
  'GET /admin/audit/csv': ADMIN,
  'PUT /admin/audit/retention': { ...ADMIN, corps: { ...C, keepDays: 0 } },
  'GET /admin/accounts/health': ADMIN,
  'POST /admin/accounts/bulk': { ...ADMIN, avant: compteNeuf, avantTous: true },
  'GET /admin/limits': ADMIN,
  'PUT /admin/limits': { ...ADMIN, corps: { ...C, userStorageMb: 0 } },
  'GET /admin/probe': ADMIN,
  'POST /admin/probe/enable': { ...ADMIN, corps: C, apres: eteindre },
  'POST /admin/probe/disable': { ...ADMIN, corps: C },
  // sonde éteinte (état de référence) : 409 pour l'administrateur ; les autres acteurs sont refusés avant
  'POST /admin/probe/run': { attendu: 'admin', ok: [200, 409], corps: C },
};

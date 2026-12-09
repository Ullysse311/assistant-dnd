// 3.2 (lot 8, AD8) : données personnelles. Export complet d'un compte (ses fiches, ses notes, ses jets… jamais le
// contenu privé des autres : canaris QA5), purge planifiée des traces des comptes supprimés (après le délai réglé,
// idempotente), registre et politique types (FR et EN, « pas un avis juridique »), réservés à l'administrateur complet.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import * as R from '../../shared/rules/index.js';
import { purgerComptes } from '../../server/services/donnees-perso.js';
import { deleteByAdmin } from '../../server/services/account.js';
import { createUser } from '../../server/services/users.js';

const Y = { confirm: true };
const sheetOf = (name) => R.newSheet({ name, species: 'human', classes: [{ id: 'fighter', level: 1 }], hp: { max: 12, current: 12 } });
let srv, P, B;
/** Ce que l'export d'un autre compte ne doit JAMAIS contenir. */
const CANARIS = ['CANARI-PRIVE-B', 'CANARI-COMMENTAIRE-B', 'CANARI-JET-B', 'CANARI-FICHE-B', 'CANARI-MJ', 'CANARI-LECTEURS-B', 'CANARI-CORBEILLE-B'];
const ids = {};

before(async () => {
  srv = await startServer();
  P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  const mk = async (c, body) => { const r = await c.post(`${B}/entries`, body); assert.equal(r.status, 201, r.text); return r.body.id; };
  // à A (« julien » de la partie type) : une note privée, une entrée commune, un commentaire, un jet, une fiche
  ids.noteA = await mk(P.julien, { type: 'note', title: 'Note de A', body: 'secret de A', visibility: 'private' });
  ids.communeA = await mk(P.julien, { type: 'npc', title: 'PNJ de A', body: 'commun', visibility: 'group' });
  assert.equal((await P.julien.post(`${B}/entries/${ids.communeA}/comments`, { body: 'commentaire de A' })).status, 201);
  assert.equal((await P.julien.post(`${B}/dice`, { expr: '1d20', label: 'jet de A', visibility: 'private' })).status, 201);
  assert.equal((await P.julien.post(`${B}/characters`, { name: 'Fiche de A', sheet: sheetOf('Fiche de A') })).status, 201);
  // à B (« remy ») et au MJ : des canaris, dont certains que A peut LIRE (commentaire sur son entrée, lecteur choisi)
  await mk(P.remy, { type: 'note', title: 'CANARI-PRIVE-B', body: 'CANARI-PRIVE-B', visibility: 'private' });
  ids.corbeilleB = await mk(P.remy, { type: 'note', title: 'CANARI-CORBEILLE-B', body: '…', visibility: 'private' });
  assert.equal((await P.remy.del(`${B}/entries/${ids.corbeilleB}`)).status, 200);
  assert.equal((await P.remy.post(`${B}/entries/${ids.communeA}/comments`, { body: 'CANARI-COMMENTAIRE-B' })).status, 201);
  assert.equal((await P.remy.post(`${B}/dice`, { expr: '1d20', label: 'CANARI-JET-B', visibility: 'private' })).status, 201);
  assert.equal((await P.remy.post(`${B}/characters`, { name: 'CANARI-FICHE-B', sheet: sheetOf('CANARI-FICHE-B') })).status, 201);
  const lecteurs = await mk(P.remy, { type: 'note', title: 'CANARI-LECTEURS-B', body: 'CANARI-LECTEURS-B', visibility: 'private' });
  assert.equal((await P.remy.post(`${B}/entries/${lecteurs}/visibility`, { visibility: 'custom', acl: [P.julien.user.id] })).status, 200);
  assert.equal((await P.julien.get(`${B}/entries/${lecteurs}`)).status, 200, 'A lit bien cette entrée (sans en être l’auteur)');
  await mk(P.gm, { type: 'note', title: 'CANARI-MJ', body: 'CANARI-MJ', visibility: 'gm' });
});
after(() => srv?.close());

test('export du compte : tout ce qu’il a écrit, en fichier joint, sans secret ni contenu des autres (QA5)', async () => {
  assert.equal((await srv.client().get('/api/me/export')).status, 401);
  const r = await P.julien.get('/api/me/export');
  assert.equal(r.status, 200, r.text);
  assert.match(r.headers.get('content-disposition') || '', /^attachment; filename="grimoire-mes-donnees-julien-\d{4}-\d{2}-\d{2}\.json"$/);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const d = r.body;
  assert.equal(d.format, 'grimoire-account');
  assert.equal(d.account.username, 'julien');
  assert.ok(d.entries.find((e) => e.id === ids.noteA && e.body === 'secret de A' && e.visibility === 'private'));
  assert.ok(d.entries.find((e) => e.id === ids.communeA));
  assert.ok(d.comments.find((k) => k.body === 'commentaire de A'));
  assert.ok(d.rolls.find((x) => x.label === 'jet de A'));
  assert.ok(d.characters.find((h) => h.name === 'Fiche de A' && h.sheet?.name === 'Fiche de A'));
  assert.ok(d.campaigns.find((c) => c.id === P.cid && c.role === 'player'));
  const texte = r.text;
  for (const c of CANARIS) assert.ok(!texte.includes(c), `canari ${c} dans l’export d’un autre compte`);
  for (const s of ['pass_hash', 'token_hash', 'id_hash', 'scrypt', 'argon', 'secret_enc', 'public_key', 'credential_id']) assert.ok(!texte.includes(s), `secret « ${s} » dans l’export`);
  assert.ok(!('password' in d.account));
  // journal : l'export est noté
  assert.ok(srv.ctx.db.prepare("SELECT 1 FROM admin_audit WHERE action = 'account_exported' AND target_user_id = ?").get(P.julien.user.id));
});

test('export : chacun a les siens (corbeille comprise), et rien de plus', async () => {
  const d = (await P.remy.get('/api/me/export')).body;
  assert.ok(d.entries.find((e) => e.title === 'CANARI-PRIVE-B'));
  assert.ok(d.entries.find((e) => e.id === ids.corbeilleB && e.deletedAt), 'sa corbeille part aussi');
  assert.ok(!d.entries.find((e) => e.id === ids.noteA));
  assert.ok(!JSON.stringify(d).includes('secret de A'));
  assert.ok(!JSON.stringify(d).includes('CANARI-MJ'));
  // le MJ : ses entrées « gm », pas les notes privées des joueurs
  const g = (await P.gm.get('/api/me/export')).text;
  assert.ok(g.includes('CANARI-MJ'));
  assert.ok(!g.includes('secret de A') && !g.includes('CANARI-PRIVE-B'));
});

test('export : une campagne quittée ne part plus (ce qu’il y a écrit reste à la campagne, comme à l’écran)', async () => {
  const inv = (await P.gm.post(`${B}/invites`, { role: 'player' })).body;
  const c = srv.client();
  const r = await c.post(`/api/invites/${inv.token}/accept`, { username: 'partira', password: 'motdepasse-solide', displayName: 'partira' });
  assert.equal(r.status, 201, r.text);
  const note = (await c.post(`${B}/entries`, { type: 'note', title: 'CANARI-QUITTEE', body: 'CANARI-QUITTEE', visibility: 'private' })).body.id;
  assert.equal((await c.post(`${B}/dice`, { expr: '1d20', label: 'CANARI-QUITTEE-JET', visibility: 'private' })).status, 201);
  assert.ok((await c.get('/api/me/export')).text.includes('CANARI-QUITTEE'), 'membre : sa note part');
  srv.ctx.db.prepare('DELETE FROM memberships WHERE campaign_id = ? AND user_id = ?').run(P.cid, r.body.user.id);
  assert.notEqual((await c.get(`${B}/entries/${note}`)).status, 200, 'parti : il ne la relit plus à l’écran');
  const d = await c.get('/api/me/export');
  assert.equal(d.status, 200);
  assert.ok(!d.text.includes('CANARI-QUITTEE'), 'parti : ni sa note ni son jet dans l’export');
  assert.equal(d.body.account.username, 'partira');
  assert.deepEqual(d.body.campaigns, []);
});

test('purge planifiée : traces d’un compte supprimé retirées après le délai, pas avant ; idempotente', async () => {
  const ctx = srv.ctx;
  const u = createUser(ctx, { username: 'partant', displayName: 'Nom-Tres-Reconnaissable', password: 'motdepasse-solide' });
  ctx.db.prepare("INSERT INTO ai_calls (campaign_id, user_id, key_source, model, input_tokens, output_tokens, day, created_at) VALUES (?, ?, 'server', 'm', 1, 1, ?, ?)")
    .run(P.cid, u.id, new Date().toISOString().slice(0, 10), new Date().toISOString());
  await deleteByAdmin(ctx, { id: P.gm.user.id, username: 'noah', isAdmin: true }, u.id, { confirmText: 'partant', password: 'motdepasse-solide' });
  const traces = () => ctx.db.prepare('SELECT COUNT(*) n FROM admin_audit WHERE detail LIKE ?').get('%Nom-Tres-Reconnaissable%').n;
  assert.ok(traces() > 0, 'le journal garde le nom d’alors juste après la suppression');
  // avant le délai : rien
  assert.deepEqual(purgerComptes(ctx), { accounts: 0, auditLines: 0, aiCalls: 0 });
  assert.ok(traces() > 0);
  // après le délai (30 jours par défaut)
  const plus = Date.now() + 31 * 86400e3;
  const r = purgerComptes(ctx, { at: plus });
  assert.ok(r.accounts >= 1);
  assert.ok(r.auditLines >= 1);
  assert.equal(r.aiCalls, 1);
  assert.equal(traces(), 0);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) n FROM ai_calls WHERE user_id = ?').get(u.id).n, 0);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) n FROM ai_calls WHERE campaign_id = ?').get(P.cid).n >= 1, true, 'la consommation de la campagne reste comptée');
  assert.ok(ctx.db.prepare("SELECT 1 FROM admin_audit WHERE action = 'accounts_purged'").get());
  // deuxième passe : plus rien à faire
  assert.deepEqual(purgerComptes(ctx, { at: plus }), { accounts: r.accounts, auditLines: 0, aiCalls: 0 });
});

test('registre et politique types : FR et EN, pas un avis juridique, administrateur complet seul ; délai réglable', async () => {
  const d = (await P.gm.get('/api/admin/privacy')).body;
  assert.equal(d.notLegalAdvice, true);
  assert.match(d.fr.registre, /^# Registre des traitements/);
  assert.match(d.fr.politique, /^# Politique de confidentialité/);
  assert.match(d.en.registre, /^# Record of processing activities/);
  assert.match(d.en.politique, /^# Privacy policy/);
  for (const doc of [d.fr.registre, d.fr.politique]) assert.match(doc, /Ce n’est pas un avis juridique/);
  for (const doc of [d.en.registre, d.en.politique]) assert.match(doc, /It is not legal advice/);
  assert.match(d.fr.registre, /traces retirées 30 jours après la suppression/);
  assert.equal(d.settings.purgeDays, 30);
  // aucun secret de l'instance dans les documents
  assert.ok(!JSON.stringify(d).includes(srv.ctx.config.vapidPrivate || 'jamais-vide'));

  assert.equal((await P.julien.get('/api/admin/privacy')).status, 403);
  const co = await srv.userClient('coadm');
  assert.equal((await P.gm.post(`/api/admin/roles/${co.user.id}`, { ...Y, portees: ['comptes', 'campagnes', 'sauvegardes', 'surveillance'] })).status, 200);
  assert.equal((await co.get('/api/admin/privacy')).status, 403, 'même un co-administrateur de toutes les portées');
  assert.equal((await co.put('/api/admin/privacy', { ...Y, purgeDays: 10 })).status, 403);

  assert.equal((await P.gm.put('/api/admin/privacy', { purgeDays: 10 })).body.error.code, 'confirm_required');
  assert.equal((await P.gm.put('/api/admin/privacy', { ...Y, purgeDays: 3 })).status, 400);
  assert.equal((await P.gm.put('/api/admin/privacy', { ...Y, purgeDays: 400 })).status, 400);
  const r = await P.gm.put('/api/admin/privacy', { ...Y, purgeDays: 10, contact: 'contact@exemple.org' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.purgeDays, 10);
  assert.match(r.body.documents.fr.politique, /contact@exemple\.org/);
  assert.match(r.body.documents.en.registre, /names removed 10 days after an account is deleted/);
  assert.ok(srv.ctx.db.prepare("SELECT 1 FROM admin_audit WHERE action = 'privacy_settings'").get());
});

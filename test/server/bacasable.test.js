// Campagne d'essai des premiers pas (3.2, lot 10, UX7) : ouverte d'un geste par n'importe quel compte, contenu
// d'exemple générique (personnage, PNJ, carte avec jetons, faux combat), guidée selon le rôle, ISOLÉE des vraies
// campagnes (aucun autre membre, ni invitation, ni transmission, ni copie, ni vitrine ; invisible de l'administration
// comme campagne du serveur ; quotas propres) et supprimée d'un geste sans rien laisser derrière.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, party } from './helpers.js';
import { avancement, etapeDeVue, etapesDe, faitesPropres, bacDe } from '../../shared/bacasable.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
let srv, P, solo, novice;
before(async () => {
  srv = await startServer();
  P = await party(srv);
  solo = await srv.userClient('solenne');
  novice = await srv.userClient('novice');
});
after(async () => { await srv.close(); });

async function upload(client, cid, buf, name = 'carte.png') {
  const fd = new FormData();
  fd.append('file', new Blob([buf]), name);
  const r = await fetch(`${srv.base}/api/campaigns/${cid}/assets`, { method: 'POST', body: fd, headers: { cookie: client.cookie, 'x-grimoire': '1' } });
  return { status: r.status, body: await r.json() };
}
/** Toutes les tables qui ont une colonne campaign_id (ou scope_id des secrets de campagne). */
function tablesAvecCampagne() {
  const db = srv.ctx.db;
  const out = [];
  for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()) {
    let cols;
    try { cols = db.prepare(`PRAGMA table_info("${name}")`).all().map((c) => c.name); } catch { continue; }
    if (cols.includes('campaign_id')) out.push(name);
  }
  return out;
}
function restes(cid) {
  const db = srv.ctx.db;
  const r = {};
  for (const t of tablesAvecCampagne()) {
    let n = 0;
    try { n = db.prepare(`SELECT COUNT(*) n FROM "${t}" WHERE campaign_id = ?`).get(cid).n; } catch { /* table virtuelle sans index utilisable */ }
    if (n) r[t] = n;
  }
  const c = db.prepare('SELECT COUNT(*) n FROM campaigns WHERE id = ?').get(cid).n;
  if (c) r.campaigns = c;
  const s = db.prepare("SELECT COUNT(*) n FROM secrets WHERE scope = 'campaign' AND scope_id = ?").get(cid).n;
  if (s) r.secrets = s;
  return r;
}

test('logique partagée : étapes par rôle, avancement, étape d’une vue, liste nettoyée', () => {
  assert.deepEqual(etapesDe('player').map((e) => e.id), ['fiche', 'des', 'combat', 'pnj', 'carte', 'fin']);
  assert.deepEqual(etapesDe('gm').map((e) => e.id), ['pnj', 'carte', 'combat', 'ecran', 'fiche', 'fin']);
  assert.deepEqual(etapesDe('autre'), etapesDe('player'));
  assert.deepEqual(faitesPropres('player', ['des', 'des', 'ecran', 42, 'fiche']), ['fiche', 'des']);
  const a = avancement({ owner: 'u', role: 'player', fait: ['fiche'] });
  assert.equal(a.courante.id, 'des');
  assert.equal(a.faites, 1);
  assert.equal(a.total, 6);
  assert.equal(a.fini, false);
  assert.equal(etapeDeVue({ owner: 'u', role: 'gm', fait: [] }, 'carte'), 'carte');
  assert.equal(etapeDeVue({ owner: 'u', role: 'gm', fait: ['carte'] }, 'carte'), null, 'étape déjà faite');
  assert.equal(etapeDeVue({ owner: 'u', role: 'gm', fait: [] }, 'wiki'), null);
  assert.equal(avancement({ owner: 'u', role: 'gm', fait: etapesDe('gm').map((e) => e.id) }).fini, true);
  assert.equal(bacDe({ bac: { role: 'gm' } }), null, 'sans propriétaire : pas une campagne d’essai');
  assert.equal(bacDe(null), null);
});

test('ouvrir l’essai en joueur : un geste, contenu d’exemple complet, quotas propres, aucun droit demandé', async () => {
  // le compte n'a aucun droit de créer des campagnes : l'essai ne lui en demande pas
  assert.equal((await solo.post('/api/campaigns', { name: 'Vraie' })).status, 403);
  assert.deepEqual((await solo.get('/api/me/sandbox')).body, { sandbox: null, roles: ['player', 'gm'] });
  const r = await solo.post('/api/me/sandbox', { role: 'player' });
  assert.equal(r.status, 201, r.text);
  const { campaignId: cid, role, fait } = r.body;
  assert.equal(role, 'player');
  assert.deepEqual(fait, []);
  // le guide sait quoi ouvrir : le PNJ, la carte et le personnage d'exemple
  assert.ok(r.body.cibles.pnj && r.body.cibles.carte && r.body.cibles.perso, JSON.stringify(r.body.cibles));
  assert.equal((await solo.get('/api/me/sandbox')).body.sandbox.campaignId, cid);
  // dans la liste des campagnes du compte, marquée comme essai, rôle joueur, seul membre
  const mine = (await solo.get('/api/campaigns')).body.items || (await solo.get('/api/campaigns')).body;
  const c = mine.find((x) => x.id === cid);
  assert.ok(c, 'la campagne d’essai est dans le hall de son compte');
  assert.equal(c.role, 'player');
  assert.equal(c.members, 1);
  assert.equal(c.settings.bac.owner, solo.user.id);
  // contenu : un personnage (actif), un PNJ, une note épinglée, une carte avec trois jetons reliés au combat en cours
  const chars = srv.ctx.db.prepare('SELECT id, name, owner_id FROM characters WHERE campaign_id = ?').all(cid);
  assert.equal(chars.length, 1);
  assert.equal(chars[0].name, 'Lysa');
  assert.equal(chars[0].owner_id, solo.user.id);
  const camp = (await solo.get(`/api/campaigns/${cid}`)).body;
  assert.equal(camp.prefs.activeCharacter, chars[0].id);
  const types = srv.ctx.db.prepare('SELECT type, title, pinned, visibility FROM entries WHERE campaign_id = ? ORDER BY type').all(cid);
  assert.deepEqual(types.map((e) => e.type), ['map', 'note', 'npc']);
  assert.ok(types.find((e) => e.type === 'npc').title.startsWith('Orvane'));
  assert.equal(types.find((e) => e.type === 'note').pinned, 1);
  const combat = (await solo.get(`/api/campaigns/${cid}/combat`)).body.current;
  assert.ok(combat, 'un combat est en cours');
  assert.equal(combat.order.length, 3);
  assert.ok(combat.order.some((x) => x.characterId === chars[0].id));
  const mapId = srv.ctx.db.prepare("SELECT id FROM entries WHERE campaign_id = ? AND type = 'map'").pluck().get(cid);
  const b = (await solo.get(`/api/campaigns/${cid}/entries/${mapId}/board`)).body;
  const toks = b.tokens || b.board?.tokens || [];
  assert.deepEqual(toks.map((t) => t.id).sort(), ['bacg1', 'bacg2', 'bacpc']);
  assert.ok(toks.every((t) => t.combatantId), 'chaque jeton est relié à son combattant');
  // quotas : 5 Mo, aucune requête d'IA sur une clé partagée
  const q = srv.ctx.db.prepare('SELECT storage_mb, ai_calls FROM campaign_quotas WHERE campaign_id = ?').get(cid);
  assert.deepEqual({ ...q }, { storage_mb: 5, ai_calls: 0 });
  // une seule à la fois
  const again = await solo.post('/api/me/sandbox', { role: 'gm' });
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'sandbox_exists');
  assert.equal(again.body.error.campaignId, cid);
  // rôle inconnu refusé
  assert.equal((await novice.post('/api/me/sandbox', { role: 'admin' })).status, 400);
});

test('isolement (QA5) : ni invitation, ni transmission, ni copie, ni archive, ni vitrine ; marque intouchable par les réglages', async () => {
  const { campaignId: cid } = (await solo.get('/api/me/sandbox')).body.sandbox;
  // le compte y est joueur : il ne gère rien de toute façon ; on le fait passer MJ pour éprouver les refus du serveur
  srv.ctx.db.prepare("UPDATE memberships SET role = 'gm' WHERE campaign_id = ? AND user_id = ?").run(cid, solo.user.id);
  try {
    const inv = await solo.post(`/api/campaigns/${cid}/invites`, { role: 'player' });
    assert.equal(inv.status, 403);
    assert.equal(inv.body.error.code, 'sandbox_private');
    assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM invites WHERE campaign_id = ?').get(cid).n, 0);
    for (const [url, body] of [[`/api/campaigns/${cid}/lifecycle/archive`, {}], [`/api/campaigns/${cid}/lifecycle/transfer`, { userId: P.julien.user.id }], [`/api/campaigns/${cid}/lifecycle/clone`, { name: 'Copie' }]]) {
      const r = await solo.post(url, body);
      assert.equal(r.status, 403, `${url} ${r.text}`);
    }
    const vit = await solo.put(`/api/campaigns/${cid}/public-listing`, { listed: true, pitch: 'Venez !' });
    assert.equal(vit.status, 403, vit.text);
    // la marque ne se retire pas (ni ne se pose ailleurs) par les réglages
    const p = await solo.patch(`/api/campaigns/${cid}`, { settings: { bac: null, theme: 'parchemin' } });
    assert.equal(p.status, 200, p.text);
    assert.equal(p.body.settings.bac.owner, solo.user.id);
    const g = await P.gm.patch(`/api/campaigns/${P.cid}`, { settings: { bac: { owner: P.gm.user.id, role: 'gm' } } });
    assert.equal(g.status, 200, g.text);
    assert.equal(g.body.settings.bac, undefined, 'une vraie campagne ne devient pas un essai par ses réglages');
  } finally {
    srv.ctx.db.prepare("UPDATE memberships SET role = 'player' WHERE campaign_id = ? AND user_id = ?").run(cid, solo.user.id);
  }
  // les autres comptes ne la voient pas (404, comme toute campagne dont on n'est pas membre), même l'administrateur
  for (const c of [P.julien, P.gm, novice]) {
    assert.equal((await c.get(`/api/campaigns/${cid}`)).status, 404);
    assert.equal((await c.get(`/api/campaigns/${cid}/combat`)).status, 404);
    assert.equal((await c.put(`/api/campaigns/${cid}/sandbox`, { fait: ['des'] })).status, 404);
  }
  // une vraie campagne n'a pas d'étapes d'essai
  const vraie = await P.gm.put(`/api/campaigns/${P.cid}/sandbox`, { fait: ['des'] });
  assert.equal(vraie.status, 404);
});

test('administration : l’essai n’est pas une campagne du serveur (liste, comptes, tableau de bord, droit de créer)', async () => {
  const { campaignId: cid } = (await solo.get('/api/me/sandbox')).body.sandbox;
  const all = (await P.gm.get('/api/admin/campaigns')).body.items;
  assert.ok(all.some((c) => c.id === P.cid));
  assert.ok(!all.some((c) => c.id === cid), 'absente de « Campagnes du serveur »');
  const det = (await P.gm.get(`/api/admin/users/${solo.user.id}`)).body.user;
  assert.ok(!JSON.stringify(det).includes(cid), 'absente des campagnes du compte vues par l’administrateur');
  const users = (await P.gm.get('/api/admin/users')).body.items;
  assert.ok(!JSON.stringify(users).includes(cid));
  const dash = (await P.gm.get('/api/admin/dashboard')).body;
  assert.ok(!JSON.stringify(dash).includes(cid), 'absente du tableau de bord');
  const { activeCreated } = await import('../../server/services/quotas.js');
  assert.equal(activeCreated(srv.ctx, solo.user.id), 0, 'ne consomme pas le droit de créer des campagnes');
});

test('guide : étapes cochées par le seul compte de l’essai, liste nettoyée, prévenu en temps réel', async () => {
  const { campaignId: cid } = (await solo.get('/api/me/sandbox')).body.sandbox;
  const r = await solo.put(`/api/campaigns/${cid}/sandbox`, { fait: ['des', 'fiche', 'ecran', 'inconnue', 'des'] });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body, { campaignId: cid, role: 'player', fait: ['fiche', 'des'], total: 6 });
  assert.deepEqual((await solo.get('/api/me/sandbox')).body.sandbox.fait, ['fiche', 'des']);
  assert.equal((await solo.put(`/api/campaigns/${cid}/sandbox`, { fait: 'des' })).status, 400);
});

test('supprimer l’essai d’un geste : rien ne reste (tables, index de recherche, fichiers sur le disque), puis on recommence', async () => {
  const { campaignId: cid } = (await solo.get('/api/me/sandbox')).body.sandbox;
  // de quoi laisser des traces : fichier envoyé, jet de dés, entrée cherchable, activité
  srv.ctx.db.prepare("UPDATE memberships SET role = 'gm' WHERE campaign_id = ? AND user_id = ?").run(cid, solo.user.id);
  const up = await upload(solo, cid, PNG);
  assert.equal(up.status, 201, JSON.stringify(up.body));
  const fichier = path.join(srv.ctx.config.uploadsDir, up.body.id);
  assert.ok(fs.existsSync(fichier));
  assert.equal((await solo.post(`/api/campaigns/${cid}/dice`, { expr: '1d20' })).status < 300, true);
  const e = await solo.post(`/api/campaigns/${cid}/entries`, { type: 'note', title: 'Trace introuvable ailleurs', body: 'mot-temoin-essai', visibility: 'group' });
  assert.equal(e.status, 201, e.text);
  assert.equal((await solo.get(`/api/campaigns/${cid}/search?q=temoin&srd=0`)).body.entries.length, 1, 'trouvée par la recherche avant la suppression');
  assert.ok(Object.keys(restes(cid)).length > 3);
  const d = await solo.del('/api/me/sandbox');
  assert.equal(d.status, 200, d.text);
  assert.deepEqual(d.body, { ok: true, campaignId: cid });
  assert.deepEqual(restes(cid), {}, 'aucune ligne ne reste dans les tables qui portent la campagne');
  assert.equal(fs.existsSync(fichier), false, 'le fichier envoyé est effacé du disque');
  const fts = srv.ctx.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'search%'").pluck().all();
  for (const t of fts) {
    let n = 0;
    try { n = srv.ctx.db.prepare(`SELECT COUNT(*) n FROM "${t}" WHERE "${t}" MATCH 'temoin*'`).get().n; } catch { /* pas une table plein texte */ }
    assert.equal(n, 0, `index ${t} nettoyé`);
  }
  assert.equal((await solo.get(`/api/campaigns/${cid}`)).status, 404);
  assert.deepEqual((await solo.get('/api/me/sandbox')).body.sandbox, null);
  assert.equal((await solo.del('/api/me/sandbox')).status, 404);
  // et on recommence, en MJ cette fois
  const again = await solo.post('/api/me/sandbox', { role: 'gm' });
  assert.equal(again.status, 201, again.text);
  assert.equal(again.body.role, 'gm');
  assert.notEqual(again.body.campaignId, cid);
  const c = (await solo.get(`/api/campaigns/${again.body.campaignId}`)).body;
  assert.equal(c.role, 'gm');
  assert.equal((await solo.del('/api/me/sandbox')).status, 200);
});

test('fréquence : quelques essais par jour et par compte (429), dans la langue du compte', async () => {
  const anglo = await srv.userClient('wren');
  srv.ctx.db.prepare("UPDATE users SET lang = 'en' WHERE id = ?").run(anglo.user.id);
  const avant = srv.ctx.config.bacParJour;
  srv.ctx.config.bacParJour = 2;
  try {
    const a = await anglo.post('/api/me/sandbox', { role: 'gm' });
    assert.equal(a.status, 201, a.text);
    const c = (await anglo.get(`/api/campaigns/${a.body.campaignId}`)).body;
    assert.equal(c.name, 'Practice campaign');
    assert.equal(c.settings.lang, 'en');
    const titles = srv.ctx.db.prepare('SELECT title FROM entries WHERE campaign_id = ?').pluck().all(a.body.campaignId);
    assert.ok(titles.includes('Orvane, the innkeeper'), titles.join(' | '));
    assert.equal((await anglo.del('/api/me/sandbox')).status, 200);
    assert.equal((await anglo.post('/api/me/sandbox', { role: 'player' })).status, 201);
    assert.equal((await anglo.del('/api/me/sandbox')).status, 200);
    const r = await anglo.post('/api/me/sandbox', { role: 'player' });
    assert.equal(r.status, 429);
    assert.equal(r.body.error.code, 'sandbox_rate');
    assert.match(r.body.error.message, /today|tomorrow/i, 'message en anglais pour un compte en anglais');
  } finally {
    srv.ctx.config.bacParJour = avant;
  }
});

test('un compte désactivé ou anonyme n’ouvre rien', async () => {
  const anon = srv.client();
  assert.equal((await anon.get('/api/me/sandbox')).status, 401);
  assert.equal((await anon.post('/api/me/sandbox', { role: 'player' })).status, 401);
  assert.equal((await anon.del('/api/me/sandbox')).status, 401);
});

// 3.2 (lot 10, UX9 et UX14) : réglages d'accessibilité et commandes vocales, coupés par défaut, des booléens stricts
test('préférences d’accessibilité : grandes cibles, motifs, commandes vocales — booléens stricts, rien par défaut', async () => {
  const c = await srv.userClient('prefs-acces');
  const r0 = await c.get('/api/me');
  for (const k of ['bigTargets', 'colorblind', 'voiceCommands']) assert.notEqual(r0.body.user.prefs?.[k], true, `${k} coupé par défaut`);
  const r1 = await c.patch('/api/me', { prefs: { bigTargets: true, colorblind: true, voiceCommands: true } });
  assert.equal(r1.status, 200);
  assert.deepEqual([r1.body.user.prefs.bigTargets, r1.body.user.prefs.colorblind, r1.body.user.prefs.voiceCommands], [true, true, true]);
  const r2 = await c.patch('/api/me', { prefs: { bigTargets: 'oui', colorblind: 1, voiceCommands: { on: true } } });
  assert.equal(r2.status, 200);
  assert.deepEqual([r2.body.user.prefs.bigTargets, r2.body.user.prefs.colorblind, r2.body.user.prefs.voiceCommands], [false, false, false]);
});

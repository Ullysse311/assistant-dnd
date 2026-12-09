// 3.2 (lot 8, AD3) : restauration ciblée depuis une sauvegarde de l'appli. Une entrée vidée de la corbeille revient
// (avec ce qui y était rattaché), une fiche revient à la date d'une sauvegarde (même supprimée depuis) ou à une date
// de son journal, une campagne revient comme une NOUVELLE campagne ; à chaque fois : aperçu sans écriture, sauvegarde
// automatique juste avant, journal d'administration, et RIEN d'autre ne bouge.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './helpers.js';
import * as R from '../../shared/rules/index.js';

const Y = { confirm: true };
const sheetOf = (name, o = {}) => R.newSheet({ name, species: 'human', classes: [{ id: 'fighter', level: 3 }], hp: { max: 28, current: 28 }, ...o });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let srv, ctx, admin, cid, autreCid, B, sauvegarde, coSauv, coComptes, joueur;
const ids = {};

/** Ce qui ne doit pas bouger : chaque ligne des tables, hors celles qu'une restauration a le droit d'écrire. */
const empreinte = (tables) => Object.fromEntries(tables.map((t) => [t, JSON.stringify(ctx.db.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all())]));
const nbSauvegardes = () => fs.readdirSync(ctx.config.backupsDir).filter((f) => f.endsWith('.tar.gz')).length;
const audit = (action) => ctx.db.prepare('SELECT * FROM admin_audit WHERE action = ? ORDER BY id DESC').get(action);

before(async () => {
  srv = await startServer();
  ctx = srv.ctx;
  ctx.config.appBackupsGapMs = 0; // pas d'attente de 30 s entre deux sauvegardes dans les tests
  admin = await srv.userClient('chef', { isAdmin: true });
  cid = (await admin.post('/api/campaigns', { name: 'Les Brumes' })).body.id;
  autreCid = (await admin.post('/api/campaigns', { name: 'Autre table' })).body.id;
  B = `/api/campaigns/${cid}`;
  const mk = async (c, body) => { const r = await admin.post(`/api/campaigns/${c}/entries`, body); assert.equal(r.status, 201, r.text); return r.body.id; };
  ids.perdue = await mk(cid, { type: 'npc', title: 'Vieille Mara', body: 'texte d’origine', visibility: 'group' });
  ids.enfant = await mk(cid, { type: 'note', title: 'Rattachée à Mara', body: 'détail', visibility: 'group', parentId: ids.perdue });
  ids.voisine = await mk(cid, { type: 'npc', title: 'Voisine', body: 'v1', visibility: 'group' });
  ids.ailleurs = await mk(autreCid, { type: 'npc', title: 'Dans une autre campagne', body: 'a1', visibility: 'group' });
  assert.equal((await admin.post(`${B}/entries/${ids.perdue}/comments`, { body: 'un commentaire' })).status, 201);
  ids.fiche = (await admin.post(`${B}/characters`, { name: 'Brann', sheet: sheetOf('Brann') })).body.id;
  ids.ficheJournal = (await admin.post(`${B}/characters`, { name: 'Ysolde', sheet: sheetOf('Ysolde') })).body.id;
  // co-administrateurs : « sauvegardes » (a la restauration) et « comptes » (ne l'a pas) ; un joueur sans rôle
  coSauv = await srv.userClient('cosauv');
  coComptes = await srv.userClient('cocomptes');
  joueur = await srv.userClient('simple');
  assert.equal((await admin.post(`/api/admin/roles/${coSauv.user.id}`, { ...Y, portees: ['sauvegardes'] })).status, 200);
  assert.equal((await admin.post(`/api/admin/roles/${coComptes.user.id}`, { ...Y, portees: ['comptes'] })).status, 200);

  const r = await admin.post('/api/admin/backups', Y);
  assert.equal(r.status, 201, r.text);
  sauvegarde = r.body.name;

  // après la sauvegarde : l'entrée part à la corbeille puis est vidée (sa rattachée et son commentaire avec elle),
  // la voisine change, la fiche change
  assert.equal((await admin.del(`${B}/entries/${ids.perdue}`)).status, 200);
  assert.equal((await admin.del(`${B}/entries/${ids.perdue}/purge`)).status, 200);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) n FROM entries WHERE id IN (?, ?)').get(ids.perdue, ids.enfant).n, 0);
  assert.equal((await admin.patch(`${B}/entries/${ids.voisine}`, { title: 'Voisine modifiée après' })).status, 200);
  assert.equal((await admin.put(`${B}/characters/${ids.fiche}/sheet`, { sheet: sheetOf('Brann', { hp: { max: 28, current: 5 } }) })).status, 200);
});
after(() => srv?.close());

test('droits : sauvegardes seulement (administrateur complet ou co-administrateur « sauvegardes »)', async () => {
  const corps = { name: sauvegarde, kind: 'entry', id: ids.perdue };
  assert.equal((await srv.client().get(`/api/admin/restore/${sauvegarde}`)).status, 401);
  assert.equal((await joueur.get(`/api/admin/restore/${sauvegarde}`)).status, 403);
  assert.equal((await coComptes.get(`/api/admin/restore/${sauvegarde}`)).status, 403);
  assert.equal((await coComptes.post('/api/admin/restore/preview', corps)).status, 403);
  assert.equal((await coComptes.post('/api/admin/restore/apply', { ...corps, ...Y })).status, 403);
  assert.equal((await coSauv.get(`/api/admin/restore/${sauvegarde}`)).status, 200);
  assert.equal((await coSauv.post('/api/admin/restore/preview', corps)).status, 200);
  // nom inconnu ou trafiqué : 404, et aucune sauvegarde automatique faite pour rien
  const avant = nbSauvegardes();
  assert.equal((await admin.get('/api/admin/restore/grimoire-20200101-000000.tar.gz')).status, 404);
  assert.equal((await admin.get('/api/admin/restore/..%2Fgrimoire.db')).status, 404);
  assert.equal((await admin.post('/api/admin/restore/apply', { ...Y, name: 'grimoire-20200101-000000.tar.gz', kind: 'entry', id: ids.perdue })).status, 404);
  assert.equal((await admin.post('/api/admin/restore/preview', { name: sauvegarde, kind: 'tout' })).status, 400);
  assert.equal(nbSauvegardes(), avant);
});

test('inventaire : l’entrée vidée et sa rattachée manquent, la fiche a changé ; jamais le texte des entrées', async () => {
  const r = await admin.get(`/api/admin/restore/${sauvegarde}`);
  assert.equal(r.status, 200, r.text);
  assert.match(r.body.at, /^\d{4}-\d{2}-\d{2}T/);
  const camp = r.body.campaigns.find((c) => c.id === cid);
  assert.equal(camp.existsNow, true);
  assert.ok(camp.entries >= 3);
  const perdue = r.body.entries.find((e) => e.id === ids.perdue);
  assert.equal(perdue.now, 'missing');
  assert.equal(perdue.title, 'Vieille Mara');
  assert.ok(r.body.entries.find((e) => e.id === ids.enfant));
  assert.ok(!r.body.entries.find((e) => e.id === ids.voisine), 'une entrée présente aujourd’hui n’est pas proposée');
  assert.ok(!JSON.stringify(r.body).includes('texte d’origine'), 'le corps des entrées ne sort pas');
  assert.equal(r.body.characters.find((h) => h.id === ids.fiche).now, 'changed');
  // filtre par campagne
  const f = await admin.get(`/api/admin/restore/${sauvegarde}?campaignId=${autreCid}`);
  assert.ok(!f.body.entries.find((e) => e.id === ids.perdue));
});

test('entrée vidée de la corbeille : aperçu (rien n’est écrit), puis rendue avec sa rattachée et son commentaire ; rien d’autre ne bouge', async () => {
  const ap = await admin.post('/api/admin/restore/preview', { name: sauvegarde, kind: 'entry', id: ids.perdue });
  assert.equal(ap.status, 200, ap.text);
  assert.equal(ap.body.exists, false);
  assert.equal(ap.body.title, 'Vieille Mara');
  assert.equal(ap.body.attached, 1);
  assert.ok(ap.body.changes.find((c) => c.field === 'title' && c.after === 'Vieille Mara' && c.before === null));
  assert.equal(ctx.db.prepare('SELECT COUNT(*) n FROM entries WHERE id = ?').get(ids.perdue).n, 0, 'l’aperçu n’écrit rien');
  // sans confirmation : refusé
  assert.equal((await admin.post('/api/admin/restore/apply', { name: sauvegarde, kind: 'entry', id: ids.perdue })).body.error.code, 'confirm_required');

  const intactes = ['users', 'campaigns', 'memberships', 'characters', 'admin_roles', 'export_consents'];
  const avant = empreinte(intactes);
  const autres = JSON.stringify(ctx.db.prepare('SELECT * FROM entries WHERE id NOT IN (?, ?) ORDER BY id').all(ids.perdue, ids.enfant));
  const nb = nbSauvegardes();
  const r = await admin.post('/api/admin/restore/apply', { ...Y, name: sauvegarde, kind: 'entry', id: ids.perdue });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.entries, 2);
  assert.equal(r.body.comments, 1);
  assert.match(r.body.backupBefore, /^grimoire-\d{8}-\d{6}/);
  assert.equal(nbSauvegardes(), nb + 1, 'sauvegarde automatique juste avant');

  const e = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(ids.perdue);
  assert.equal(e.title, 'Vieille Mara');
  assert.equal(e.body, 'texte d’origine');
  assert.equal(e.deleted_at, null);
  assert.equal(ctx.db.prepare('SELECT parent_id FROM entries WHERE id = ?').get(ids.enfant).parent_id, ids.perdue);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) n FROM comments WHERE entry_id = ?').get(ids.perdue).n, 1);
  // lisible par l'API comme avant
  assert.equal((await admin.get(`${B}/entries/${ids.perdue}`)).body.title, 'Vieille Mara');
  // aucune autre donnée touchée : la voisine garde son changement d'après la sauvegarde, l'autre campagne aussi
  assert.equal(JSON.stringify(ctx.db.prepare('SELECT * FROM entries WHERE id NOT IN (?, ?) ORDER BY id').all(ids.perdue, ids.enfant)), autres);
  assert.equal(ctx.db.prepare('SELECT title FROM entries WHERE id = ?').get(ids.voisine).title, 'Voisine modifiée après');
  assert.deepEqual(empreinte(intactes), avant);
  const j = audit('restore_entry');
  assert.equal(j.actor_id, admin.user.id);
  assert.equal(j.campaign_id, cid);
  assert.equal(JSON.parse(j.detail).from, sauvegarde);
});

test('fiche à la date de la sauvegarde : modifiée puis supprimée depuis, elle revient ; les autres fiches ne bougent pas', async () => {
  // modifiée : rendue par la fiche (révision, journal)
  const ap = await admin.post('/api/admin/restore/preview', { name: sauvegarde, kind: 'character', id: ids.fiche });
  assert.equal(ap.status, 200, ap.text);
  assert.equal(ap.body.exists, true);
  assert.deepEqual(ap.body.changes.find((c) => c.field === 'hp'), { field: 'hp', before: 5, after: 28 });
  assert.equal(JSON.parse(ctx.db.prepare('SELECT sheet FROM characters WHERE id = ?').get(ids.fiche).sheet).hp.current, 5, 'l’aperçu n’écrit rien');
  const autre = ctx.db.prepare('SELECT * FROM characters WHERE id = ?').get(ids.ficheJournal);
  const r = await admin.post('/api/admin/restore/apply', { ...Y, name: sauvegarde, kind: 'character', id: ids.fiche });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.created, 0);
  assert.equal(JSON.parse(ctx.db.prepare('SELECT sheet FROM characters WHERE id = ?').get(ids.fiche).sheet).hp.current, 28);
  assert.ok(ctx.db.prepare("SELECT 1 FROM journal_events WHERE character_id = ? AND kind = 'revert'").get(ids.fiche), 'le geste est au journal de la fiche');
  assert.deepEqual(ctx.db.prepare('SELECT * FROM characters WHERE id = ?').get(ids.ficheJournal), autre);

  // supprimée : recréée telle qu'elle était
  assert.equal((await admin.del(`${B}/characters/${ids.fiche}`)).status, 200);
  const inv = await admin.get(`/api/admin/restore/${sauvegarde}`);
  assert.equal(inv.body.characters.find((h) => h.id === ids.fiche).now, 'missing');
  const ap2 = await admin.post('/api/admin/restore/preview', { name: sauvegarde, kind: 'character', id: ids.fiche });
  assert.equal(ap2.body.exists, false);
  const r2 = await admin.post('/api/admin/restore/apply', { ...Y, name: sauvegarde, kind: 'character', id: ids.fiche });
  assert.equal(r2.status, 200, r2.text);
  assert.equal(r2.body.created, 1);
  const row = ctx.db.prepare('SELECT * FROM characters WHERE id = ?').get(ids.fiche);
  assert.equal(row.campaign_id, cid);
  assert.equal(row.owner_id, admin.user.id);
  assert.equal((await admin.get(`${B}/characters/${ids.fiche}`)).status, 200);
  assert.equal(JSON.parse(audit('restore_character').detail).characterName, 'Brann');
});

test('fiche à une date de son journal (sans sauvegarde) : l’état d’alors revient, annulable', async () => {
  await pause(15);
  assert.equal((await admin.put(`${B}/characters/${ids.ficheJournal}/sheet`, { sheet: sheetOf('Ysolde', { hp: { max: 28, current: 20 } }) })).status, 200);
  await pause(15);
  const moment = new Date().toISOString();
  await pause(15);
  assert.equal((await admin.put(`${B}/characters/${ids.ficheJournal}/sheet`, { sheet: sheetOf('Ysolde', { hp: { max: 28, current: 3 } }) })).status, 200);
  const hp = () => JSON.parse(ctx.db.prepare('SELECT sheet FROM characters WHERE id = ?').get(ids.ficheJournal).sheet).hp.current;
  assert.equal(hp(), 3);

  const ap = await admin.post('/api/admin/restore/preview', { kind: 'character', source: 'journal', id: ids.ficheJournal, at: moment });
  assert.equal(ap.status, 200, ap.text);
  assert.deepEqual(ap.body.changes.find((c) => c.field === 'hp'), { field: 'hp', before: 3, after: 20 });
  assert.equal(hp(), 3);
  // trop tôt : avant le premier geste du journal
  assert.equal((await admin.post('/api/admin/restore/preview', { kind: 'character', source: 'journal', id: ids.ficheJournal, at: '2001-01-01T00:00:00Z' })).body.error.code, 'journal_too_old');
  assert.equal((await admin.post('/api/admin/restore/preview', { kind: 'character', source: 'journal', id: ids.ficheJournal, at: 'pas une date' })).status, 400);

  const r = await admin.post('/api/admin/restore/apply', { ...Y, kind: 'character', source: 'journal', id: ids.ficheJournal, at: moment });
  assert.equal(r.status, 200, r.text);
  assert.ok(r.body.backupBefore);
  assert.equal(hp(), 20);
  assert.equal(JSON.parse(audit('restore_character').detail).source, 'journal');
  // la révision gardée permet de revenir en arrière (fiche d'avant la restauration)
  const rev = ctx.db.prepare('SELECT sheet FROM character_revisions WHERE character_id = ? ORDER BY id DESC LIMIT 1').get(ids.ficheJournal);
  assert.equal(JSON.parse(rev.sheet).hp.current, 3);
});

test('campagne : rendue comme une NOUVELLE campagne, l’actuelle et les autres intactes', async () => {
  const ap = await admin.post('/api/admin/restore/preview', { name: sauvegarde, kind: 'campaign', id: cid });
  assert.equal(ap.status, 200, ap.text);
  assert.equal(ap.body.campaign.name, 'Les Brumes');
  assert.equal(ap.body.current.id, cid);
  assert.match(ap.body.newName, /^Les Brumes \(sauvegarde du \d{4}-\d{2}-\d{2}\)$/);
  assert.ok(ap.body.counts.entries >= 3);
  assert.ok(ap.body.people.find((p) => p.username === 'chef').matched);
  const nbCamp = ctx.db.prepare('SELECT COUNT(*) n FROM campaigns').get().n;
  assert.equal(ctx.db.prepare('SELECT COUNT(*) n FROM campaigns').get().n, nbCamp, 'l’aperçu ne crée rien');

  const actuelle = JSON.stringify(ctx.db.prepare('SELECT * FROM entries WHERE campaign_id IN (?, ?) ORDER BY id').all(cid, autreCid));
  const r = await admin.post('/api/admin/restore/apply', { ...Y, name: sauvegarde, kind: 'campaign', id: cid });
  assert.equal(r.status, 200, r.text);
  const nouvelle = r.body.campaign.id;
  assert.ok(nouvelle && nouvelle !== cid);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) n FROM campaigns').get().n, nbCamp + 1);
  assert.match(ctx.db.prepare('SELECT name FROM campaigns WHERE id = ?').get(nouvelle).name, /^Les Brumes \(sauvegarde du /);
  // la nouvelle a l'état de la sauvegarde (la voisine d'avant son changement) ; l'actuelle n'a pas bougé
  const titres = ctx.db.prepare('SELECT title FROM entries WHERE campaign_id = ?').all(nouvelle).map((e) => e.title);
  assert.ok(titres.includes('Voisine'));
  assert.ok(titres.includes('Vieille Mara'));
  assert.ok(!titres.includes('Voisine modifiée après'));
  assert.equal(JSON.stringify(ctx.db.prepare('SELECT * FROM entries WHERE campaign_id IN (?, ?) ORDER BY id').all(cid, autreCid)), actuelle);
  // le MJ retrouve sa place dans la nouvelle campagne
  assert.equal(ctx.db.prepare('SELECT role FROM memberships WHERE campaign_id = ? AND user_id = ?').get(nouvelle, admin.user.id)?.role, 'gm');
  // six sauvegardes faites depuis le début de ce fichier : la rotation (5 gardées) a effacé l'archive source pendant
  // cette restauration ; elle avait été lue avant la sauvegarde automatique
  assert.equal(fs.existsSync(path.join(ctx.config.backupsDir, sauvegarde)), false);
  const j = audit('restore_campaign');
  assert.equal(j.campaign_id, nouvelle);
  assert.equal(JSON.parse(j.detail).source, cid);
  // aucun fichier de travail ne traîne dans les imports
  const imports = path.join(ctx.config.dataDir, 'tmp', 'campaign-imports');
  assert.deepEqual(fs.existsSync(imports) ? fs.readdirSync(imports) : [], []);
});

test('entrée encore à la corbeille : elle en sort, avec l’état de la sauvegarde, et reste trouvable par la recherche', async () => {
  // sauvegarde neuve (la première a pu tourner) ; la voisine change ensuite, puis part à la corbeille (sans être vidée)
  await pause(1100); // noms d'archive à la seconde : pas la même seconde que les sauvegardes du test précédent
  const bk = await admin.post('/api/admin/backups', Y);
  assert.equal(bk.status, 201, bk.text);
  const nom = bk.body.name;
  assert.equal((await admin.patch(`${B}/entries/${ids.voisine}`, { title: 'Voisine changée encore' })).status, 200);
  assert.equal((await admin.del(`${B}/entries/${ids.voisine}`)).status, 200);
  assert.ok(ctx.db.prepare('SELECT deleted_at FROM entries WHERE id = ?').get(ids.voisine).deleted_at);
  const ap = await admin.post('/api/admin/restore/preview', { name: nom, kind: 'entry', id: ids.voisine });
  assert.equal(ap.status, 200, ap.text);
  assert.equal(ap.body.exists, true);
  assert.equal(ap.body.trashed, true);
  // 3.2 : l'écriture passait par « INSERT … ON CONFLICT DO UPDATE », dont la clause s'imposait au déclencheur de
  // l'index de recherche (UNIQUE search_docs) : 500 pour une entrée à la corbeille
  const r = await admin.post('/api/admin/restore/apply', { ...Y, name: nom, kind: 'entry', id: ids.voisine });
  assert.equal(r.status, 200, r.text);
  const e = ctx.db.prepare('SELECT title, body, deleted_at FROM entries WHERE id = ?').get(ids.voisine);
  assert.equal(e.deleted_at, null);
  assert.equal(e.title, 'Voisine modifiée après');
  assert.equal(ctx.db.prepare("SELECT COUNT(*) n FROM search_docs WHERE kind = 'e' AND ref = ?").get(ids.voisine).n, 1);
  assert.equal((await admin.get(`${B}/entries/${ids.voisine}`)).body.title, 'Voisine modifiée après');
});

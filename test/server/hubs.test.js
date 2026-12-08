// Hubs de navigation (3.0, UX2) : résumé des rubriques d'un hub en une requête (GET /api/campaigns/:cid/hubs/:space),
// avec les droits de lecture de chacun (privé, MJ seulement, types réservés au MJ), les modules éteints, les nouveautés
// depuis la dernière visite (par quelqu'un d'autre) ; préférences de navigation nettoyées (hubPins, hubSeen, recents).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';

let srv, P, B;
before(async () => {
  srv = await startServer();
  P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  const mk = (who, type, title, o = {}) => who.post(`${B}/entries`, { type, title, visibility: 'group', ...o });
  // base commune : deux PNJ du groupe, un lieu privé de Rémy, un PNJ réservé au MJ
  await mk(P.gm, 'npc', 'Aubergiste');
  await mk(P.julien, 'npc', 'Forgeronne');
  await mk(P.remy, 'place', 'Cachette de Rémy', { visibility: 'private' });
  await mk(P.gm, 'npc', 'Traître caché', { visibility: 'gm' });
  // quêtes : une ouverte, une terminée (seule l'ouverte compte)
  await mk(P.gm, 'quest', 'Le corbeau perdu', { data: { status: 'open' } });
  await mk(P.gm, 'quest', 'La crique', { data: { status: 'done' } });
  // rumeurs et suivants (type réservé au MJ)
  await mk(P.julien, 'rumor', 'On dit que…');
  // un suivant s'engage depuis son écran (sortie, salaire…) : ici, une entrée du groupe changée en suivant dans la base
  const fol = (await mk(P.gm, 'note', 'Écuyer')).body.id;
  srv.ctx.db.prepare("UPDATE entries SET type = 'follower' WHERE id = ?").run(fol);
  // MJ : une note de préparation (étiquette prep), une rencontre prête, une rencontre jouée, un plan de séance
  await mk(P.gm, 'note', 'Prépa de jeudi', { visibility: 'private', data: { tags: ['prep'] } });
  await mk(P.gm, 'note', 'Note sans étiquette', { visibility: 'private', data: {} });
  await mk(P.gm, 'encounter', 'Gobelins', { visibility: 'private', data: { status: 'ready', monsters: [] } });
  await mk(P.gm, 'encounter', 'Loups', { visibility: 'private', data: { status: 'used', monsters: [] } });
  assert.equal((await P.gm.post(`${B}/scenes`, { title: 'Séance 4', scenes: [{ title: 'La lande' }] })).status, 201);
});
after(async () => { await srv.close(); });

test('hub Compagnie : comptes selon les droits de chacun (privé, MJ seulement, types réservés au MJ, quêtes ouvertes)', async () => {
  const j = await P.julien.get(`${B}/hubs/compagnie`);
  assert.equal(j.status, 200, j.text);
  assert.equal(j.body.space, 'compagnie');
  assert.ok(typeof j.body.at === 'string');
  assert.equal(j.body.items.wiki.count, 2, 'deux PNJ du groupe ; ni le lieu privé de Rémy ni le PNJ du MJ');
  assert.equal(j.body.items.quetes.count, 1, 'quêtes ouvertes ou en cours seulement');
  assert.equal(j.body.items.rumeurs.count, 1);
  assert.equal(j.body.items.suivants, undefined, 'suivants : type réservé au MJ, pas de compteur pour un joueur');
  assert.equal(j.body.items.wiki.fresh, undefined, 'sans date de visite, pas de nouveautés');
  const r = await P.remy.get(`${B}/hubs/compagnie`);
  assert.equal(r.body.items.wiki.count, 3, 'Rémy voit aussi son lieu privé');
  const g = await P.gm.get(`${B}/hubs/compagnie`);
  assert.equal(g.body.items.wiki.count, 3, 'le MJ voit le PNJ réservé au MJ, pas le lieu privé de Rémy');
  assert.equal(g.body.items.suivants.count, 1);
  // invité : lecture du groupe
  const i = await P.guest.get(`${B}/hubs/compagnie`);
  assert.equal(i.status, 200);
  assert.equal(i.body.items.wiki.count, 2);
});

test('hub Compagnie : nouveautés depuis la dernière visite, par quelqu’un d’autre ; paramètre mal formé ignoré', async () => {
  const past = '2000-01-01T00:00:00Z';
  const future = '2999-01-01T00:00:00Z';
  const j = (await P.julien.get(`${B}/hubs/compagnie?seen=wiki:${past},rumeurs:${past},quetes:${future}`)).body;
  assert.equal(j.items.wiki.fresh, 1, 'l’Aubergiste du MJ ; pas la Forgeronne de Julien lui-même');
  assert.equal(j.items.rumeurs.fresh, 0, 'sa propre rumeur ne compte pas');
  assert.equal(j.items.quetes.fresh, 0, 'rien depuis une visite à venir');
  assert.equal(j.items.chronologie.fresh, undefined, 'rubrique sans date : pas de nouveautés');
  const bad = await P.julien.get(`${B}/hubs/compagnie?seen=wiki:hier,inconnue:${past},${'x'.repeat(300)}`);
  assert.equal(bad.status, 200);
  assert.equal(bad.body.items.wiki.fresh, undefined);
  assert.equal(bad.body.items.inconnue, undefined);
});

test('hub MJ : réservé au MJ ; ses notes de préparation et ses rencontres pas encore jouées ; hub inconnu', async () => {
  assert.equal((await P.julien.get(`${B}/hubs/mj`)).status, 403);
  assert.equal((await P.guest.get(`${B}/hubs/mj`)).status, 403);
  const g = await P.gm.get(`${B}/hubs/mj`);
  assert.equal(g.status, 200, g.text);
  assert.equal(g.body.items.preparation.count, 1, 'notes étiquetées « prep » seulement');
  assert.equal(g.body.items.rencontres.count, 1, 'rencontres pas encore jouées');
  assert.equal(g.body.items.scenes.count, 1);
  assert.equal((await P.gm.get(`${B}/hubs/inconnu`)).status, 404);
  // hors de la campagne : refusé comme les autres routes de campagne
  const other = await srv.userClient('etranger');
  assert.ok([403, 404].includes((await other.get(`${B}/hubs/compagnie`)).status));
});

test('hub : rubriques des modules éteints absentes', async () => {
  assert.equal((await P.gm.patch(B, { settings: { modules: { off: ['rumeurs', 'butin'] } } })).status, 200);
  const j = (await P.julien.get(`${B}/hubs/compagnie`)).body;
  assert.equal(j.items.rumeurs, undefined);
  assert.equal(j.items.butin, undefined);
  assert.equal(j.items.wiki.count, 2);
  assert.equal((await P.gm.patch(B, { settings: { modules: { off: [] } } })).status, 200);
  assert.equal((await P.julien.get(`${B}/hubs/compagnie`)).body.items.rumeurs.count, 1);
});

test('préférences de navigation : épingles, visites et récents nettoyés et bornés, null permis', async () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ v: i % 2 ? 'wiki' : `ecran-${i}`, id: i % 2 ? `id${i}` : undefined, t: `Titre ${i}\u0000`, at: '2026-12-01T10:00:00Z' }));
  const r = await P.julien.patch(`${B}/prefs`, {
    hubPins: { compagnie: ['wiki', 'quetes', 'quetes', 'BAD', 'rumeurs', 'citations', 'livre'], mj: ['ecran-mj'], autre: ['x'] },
    hubSeen: { wiki: '2026-12-01T10:00:00Z', quetes: 'hier', 'BAD KEY': '2026-12-01T10:00:00Z' },
    recents: [...many, { v: 'wiki', id: 'id1' }, 'nimporte', { v: '<script>' }],
    navAt: 'x',
  });
  assert.equal(r.status, 200, r.text);
  const p = (await P.julien.get(`${B}/prefs`)).body;
  assert.deepEqual(p.hubPins, { compagnie: ['wiki', 'quetes', 'rumeurs', 'citations'], mj: ['ecran-mj'] });
  assert.deepEqual(p.hubSeen, { wiki: '2026-12-01T10:00:00Z' });
  assert.equal(p.recents.length, 8);
  assert.equal(p.recents[0].t, 'Titre 0', 'caractères de contrôle retirés');
  assert.equal(p.navAt, 0);
  assert.equal(new Set(p.recents.map((x) => `${x.v}/${x.id || ''}`)).size, 8, 'sans doublon');
  // chacun ses réglages
  assert.equal((await P.remy.get(`${B}/prefs`)).body.hubPins, undefined);
  // null : retour au réglage par défaut
  await P.julien.patch(`${B}/prefs`, { hubPins: null, recents: null });
  const p2 = (await P.julien.get(`${B}/prefs`)).body;
  assert.equal(p2.hubPins ?? null, null);
  assert.equal(p2.recents ?? null, null);
});

// API : comptes, invitations, entrées, versions, idempotence, membres, notifications
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';

let srv, P;
before(async () => { srv = await startServer(); P = await party(srv); });
after(async () => { await srv.close(); });
const E = (cid) => `/api/campaigns/${cid}/entries`;

test('premier démarrage : lien administrateur à usage unique, puis plus rien', async () => {
  const s2 = await startServer();
  try {
    const url = s2.ensureBootstrap();
    assert.match(url, /#\/invite\/[A-Za-z0-9_-]+$/);
    const token = url.split('/').pop();
    const c = s2.client();
    assert.equal((await c.get(`/api/invites/${token}`)).status, 200);
    const r = await c.post(`/api/invites/${token}/accept`, { username: 'julien', password: 'un-mot-de-passe', displayName: 'Julien' });
    assert.equal(r.status, 201);
    assert.equal(r.body.user.isAdmin, true);
    assert.equal((await c.get('/api/me')).status, 200);
    assert.equal((await s2.client().post(`/api/invites/${token}/accept`, { username: 'pirate', password: 'un-mot-de-passe' })).status, 404, 'usage unique');
    assert.equal(s2.ensureBootstrap(), null, 'plus de lien une fois un compte créé');
  } finally { await s2.close(); }
});

test('connexion : mauvais mot de passe, déconnexion, changement de mot de passe', async () => {
  const c = srv.client();
  assert.equal((await c.post('/api/auth/login', { username: 'julien', password: 'faux-mot-de-passe' })).status, 401);
  assert.equal((await c.post('/api/auth/login', { username: 'personne', password: 'faux-mot-de-passe' })).status, 401);
  assert.equal((await c.post('/api/auth/login', { username: 'JULIEN', password: 'motdepasse-solide' })).status, 200, 'identifiant insensible à la casse');
  const me = (await c.get('/api/me')).body;
  assert.equal(me.user.username, 'julien');
  assert.equal(me.campaigns.length, 1);
  assert.ok(me.features);
  assert.equal((await c.post('/api/me/password', { current: 'mauvais', next: 'nouveau-mot-de-passe' })).status, 400);
  // une autre session de Julien sera déconnectée
  const other = srv.client(); await other.post('/api/auth/login', { username: 'julien', password: 'motdepasse-solide' });
  assert.equal((await c.post('/api/me/password', { current: 'motdepasse-solide', next: 'nouveau-mot-de-passe' })).status, 200);
  assert.equal((await other.get('/api/me')).status, 401);
  assert.equal((await c.get('/api/me')).status, 200);
  await c.post('/api/me/password', { current: 'nouveau-mot-de-passe', next: 'motdepasse-solide' });
  assert.equal((await c.post('/api/auth/logout')).status, 200);
  assert.equal((await c.get('/api/me')).status, 401);
  // P.julien a été déconnecté par le changement : on le reconnecte
  await P.julien.post('/api/auth/login', { username: 'julien', password: 'motdepasse-solide' });
});

test('invitations : expirée, révoquée, déjà membre, réservée au MJ', async () => {
  const { gm, julien, cid } = P;
  assert.equal((await julien.post(`/api/campaigns/${cid}/invites`, { role: 'player' })).status, 403);
  const inv = (await gm.post(`/api/campaigns/${cid}/invites`, { role: 'player', note: 'pour Sarah' })).body;
  const list = (await gm.get(`/api/campaigns/${cid}/invites`)).body.items;
  const ref = list.find((i) => i.note === 'pour Sarah').ref;
  assert.equal((await gm.del(`/api/campaigns/${cid}/invites/${ref}`)).status, 200);
  assert.equal((await srv.client().get(`/api/invites/${inv.token}`)).status, 404);
  const inv2 = (await gm.post(`/api/campaigns/${cid}/invites`, { role: 'player' })).body;
  srv.ctx.db.prepare("UPDATE invites SET expires_at = '2000-01-01T00:00:00.000Z' WHERE used_at IS NULL").run();
  assert.equal((await srv.client().post(`/api/invites/${inv2.token}/accept`, { username: 'sarah', password: 'motdepasse-solide' })).status, 404);
  const inv3 = (await gm.post(`/api/campaigns/${cid}/invites`, { role: 'player' })).body;
  assert.equal((await julien.post(`/api/invites/${inv3.token}/accept`, {})).status, 409, 'déjà membre');
  // identifiant déjà pris / invalide
  const inv4 = (await gm.post(`/api/campaigns/${cid}/invites`, { role: 'player' })).body;
  assert.equal((await srv.client().post(`/api/invites/${inv4.token}/accept`, { username: 'julien', password: 'motdepasse-solide' })).status, 409);
  assert.equal((await srv.client().post(`/api/invites/${inv4.token}/accept`, { username: 'a b', password: 'motdepasse-solide' })).status, 400);
  assert.equal((await srv.client().post(`/api/invites/${inv4.token}/accept`, { username: 'sarah', password: 'court' })).status, 400);
  assert.equal((await srv.client().post(`/api/invites/${inv4.token}/accept`, { username: 'sarah', password: 'motdepasse-solide' })).status, 201);
});

test('membres : rôles, au moins un MJ, départ', async () => {
  const { gm, julien, remy, cid } = P;
  const members = (await julien.get(`/api/campaigns/${cid}/members`)).body.items;
  assert.equal(members[0].role, 'gm');
  assert.equal((await julien.patch(`/api/campaigns/${cid}/members/${remy.user.id}`, { role: 'gm' })).status, 403);
  assert.equal((await gm.patch(`/api/campaigns/${cid}/members/${gm.user.id}`, { role: 'player' })).status, 400, 'dernier MJ');
  assert.equal((await gm.patch(`/api/campaigns/${cid}/members/${remy.user.id}`, { role: 'gm' })).status, 200);
  assert.equal((await gm.patch(`/api/campaigns/${cid}/members/${remy.user.id}`, { role: 'player' })).status, 200);
  assert.equal((await gm.patch(`/api/campaigns/${cid}/members/${remy.user.id}`, { role: 'roi' })).status, 400);
});

test('entrées : version optimiste, révisions, restauration du contenu', async () => {
  const { julien, remy, cid } = P;
  const n = (await julien.post(E(cid), { type: 'place', title: 'Maerin', body: 'Village minier', visibility: 'group' })).body;
  const a = await remy.patch(`${E(cid)}/${n.id}`, { body: 'Village minier, garçons disparus', ifVersion: n.version });
  assert.equal(a.status, 200);
  const b = await julien.patch(`${E(cid)}/${n.id}`, { body: 'écrasement', ifVersion: n.version });
  assert.equal(b.status, 409);
  assert.equal(b.body.error.code, 'conflict');
  assert.equal(b.body.error.current.body, 'Village minier, garçons disparus');
  const revs = (await julien.get(`${E(cid)}/${n.id}/revisions`)).body.items;
  assert.equal(revs.length, 1);
  assert.equal(revs[0].body, 'Village minier');
  assert.equal(revs[0].editorName, 'remy');
  // If-Match fonctionne aussi
  assert.equal((await julien.patch(`${E(cid)}/${n.id}`, { title: 'Maerin (village)' }, { 'if-match': String(a.body.version) })).status, 200);
});

test('entrées : validation (type inconnu, titre trop long, données non objet)', async () => {
  const { julien, cid } = P;
  assert.equal((await julien.post(E(cid), { type: 'dragon', title: 'x' })).status, 400);
  assert.equal((await julien.post(E(cid), { type: 'note', title: 'x'.repeat(301) })).status, 400);
  assert.equal((await julien.post(E(cid), { type: 'note', title: 'x', data: [1, 2] })).status, 400);
  assert.equal((await julien.post(E(cid), { type: 'note', title: 'x', visibility: 'secret' })).status, 400);
  const r = await julien.post(E(cid), { type: 'note' });
  assert.equal(r.status, 201, 'titre facultatif');
});

test('liste : filtres type, tag, statut, tri, pagination', async () => {
  const { julien, cid } = P;
  for (let i = 0; i < 5; i++) await julien.post(E(cid), { type: 'quest', title: `Quête ${i}`, data: { status: i % 2 ? 'open' : 'done', tags: i === 3 ? ['vermeillon'] : [] } });
  const open = (await julien.get(`${E(cid)}?type=quest&status=open`)).body.items;
  assert.ok(open.length >= 2 && open.every((q) => q.data.status === 'open'));
  const tagged = (await julien.get(`${E(cid)}?tag=vermeillon`)).body.items;
  assert.equal(tagged.length, 1);
  const p1 = (await julien.get(`${E(cid)}?type=quest&limit=2`)).body;
  assert.equal(p1.items.length, 2);
  assert.ok(p1.next);
  const p2 = (await julien.get(`${E(cid)}?type=quest&limit=2&cursor=${encodeURIComponent(p1.next)}`)).body;
  assert.ok(p2.items.every((x) => !p1.items.some((y) => y.id === x.id)));
  const byTitle = (await julien.get(`${E(cid)}?type=quest&sort=title&limit=50`)).body.items.map((x) => x.title);
  assert.deepEqual(byTitle, [...byTitle].sort((a, b) => a.localeCompare(b)));
  assert.equal((await julien.get(`${E(cid)}?type=bidule`)).status, 400);
});

test('recherche plein texte : accents, préfixes, caractères spéciaux, SRD', async () => {
  const { julien, remy, cid } = P;
  await julien.post(E(cid), { type: 'npc', title: 'Wilma', body: 'Grand-mère de Tobin à Beregost, très sévère', visibility: 'group' });
  const r = (await remy.get(`/api/campaigns/${cid}/search?q=${encodeURIComponent('severe beregos')}`)).body;
  assert.ok(r.entries.some((e) => e.title === 'Wilma'), 'sans accent et en préfixe');
  assert.ok(r.entries[0].excerpt !== undefined && r.entries[0].body === undefined);
  const weird = await remy.get(`/api/campaigns/${cid}/search?q=${encodeURIComponent('"OR* (NEAR')}`);
  assert.equal(weird.status, 200, 'aucune erreur FTS sur une saisie bizarre');
  assert.ok(Array.isArray(r.srd));
});

test('commentaires et votes', async () => {
  const { julien, remy, gm, cid } = P;
  const t = (await julien.post(E(cid), { type: 'theory', title: 'Bluegon est un dragon bleu', visibility: 'group' })).body;
  const c = (await remy.post(`${E(cid)}/${t.id}/comments`, { body: 'Écailleux ET bleu…' })).body;
  assert.equal(c.mine, true);
  assert.equal((await remy.post(`${E(cid)}/${t.id}/comments`, { body: '' })).status, 400);
  await remy.post(`${E(cid)}/${t.id}/vote`, { value: 1 });
  await gm.post(`${E(cid)}/${t.id}/vote`, { value: -1 });
  const v = (await julien.post(`${E(cid)}/${t.id}/vote`, { value: 1 })).body;
  assert.deepEqual(v, { up: 2, down: 1, mine: 1 });
  assert.deepEqual((await julien.post(`${E(cid)}/${t.id}/vote`, { value: 0 })).body, { up: 1, down: 1, mine: 0 });
  assert.equal((await julien.post(`${E(cid)}/${t.id}/vote`, { value: 5 })).status, 400);
  const full = (await julien.get(`${E(cid)}/${t.id}`)).body;
  assert.equal(full.comments.length, 1);
  assert.equal((await julien.del(`/api/campaigns/${cid}/comments/${c.id}`)).status, 403);
  assert.equal((await remy.del(`/api/campaigns/${cid}/comments/${c.id}`)).status, 200);
});

test('corbeille et purge', async () => {
  const { julien, cid } = P;
  const n = (await julien.post(E(cid), { type: 'note', title: 'À jeter' })).body;
  await julien.del(`${E(cid)}/${n.id}`);
  assert.equal((await julien.get(`${E(cid)}/${n.id}`)).status, 200, 'l’auteur voit sa corbeille');
  assert.ok(!(await julien.get(`${E(cid)}?type=note&limit=200`)).body.items.some((x) => x.id === n.id));
  assert.equal((await julien.del(`${E(cid)}/${n.id}/purge`)).status, 200);
  assert.equal((await julien.get(`${E(cid)}/${n.id}`)).status, 404);
  const m = (await julien.post(E(cid), { type: 'note', title: 'pas en corbeille' })).body;
  assert.equal((await julien.del(`${E(cid)}/${m.id}/purge`)).status, 404, 'on ne purge que la corbeille');
});

test('idempotence : la même clé ne crée qu’une fois', async () => {
  const { julien, cid } = P;
  const h = { 'idempotency-key': 'hors-ligne-123' };
  const a = await julien.post(E(cid), { type: 'note', title: 'Saisie hors ligne' }, h);
  const b = await julien.post(E(cid), { type: 'note', title: 'Saisie hors ligne' }, h);
  assert.equal(a.status, 201); assert.equal(b.status, 201);
  assert.equal(a.body.id, b.body.id);
  assert.equal(b.headers.get('idempotent-replay'), 'true');
  const n = (await julien.get(`${E(cid)}?q=${encodeURIComponent('Saisie hors ligne')}`)).body.items.length;
  assert.equal(n, 1);
});

test('notifications : révélation du MJ, réponse à une question, mention', async () => {
  const { gm, julien, remy, cid } = P;
  const before = (await remy.get('/api/notifications?unread=1')).body.unread;
  const secret = (await gm.post(E(cid), { type: 'handout', title: 'Lettre scellée', visibility: 'gm' })).body;
  await gm.post(`${E(cid)}/${secret.id}/visibility`, { visibility: 'group' });
  const n1 = (await remy.get('/api/notifications?unread=1')).body;
  assert.equal(n1.unread, before + 1);
  assert.equal(n1.items[0].kind, 'revealed');
  const q = (await julien.post(E(cid), { type: 'question', title: 'Inspiration : relance ?', visibility: 'gm' })).body;
  await gm.post(`${E(cid)}/${q.id}/comments`, { body: 'Oui, relance (2024).' });
  const nj = (await julien.get('/api/notifications?unread=1')).body.items;
  assert.ok(nj.some((x) => x.kind === 'gm_answer' && x.payload.entryId === q.id));
  await julien.post(E(cid), { type: 'note', title: 'Pour Rémy', visibility: 'group', body: 'Merci @remy pour la baguette' });
  await julien.post(E(cid), { type: 'note', title: 'Privé', body: '@remy ne doit pas le savoir' });
  const nr = (await remy.get('/api/notifications?unread=1')).body.items;
  assert.equal(nr.filter((x) => x.kind === 'mention').length, 1, 'pas de mention pour une note qu’il ne peut pas lire');
  assert.equal((await remy.post('/api/notifications/read', { ids: 'all' })).status, 200);
  assert.equal((await remy.get('/api/notifications?unread=1')).body.unread, 0);
  // revue serveur (2.10) : paramètre répété (liste) : pas d'erreur 500, le filtre est ignoré
  const twice = await remy.get(`/api/notifications?campaign=${cid}&campaign=${cid}`);
  assert.equal(twice.status, 200);
  assert.ok(Array.isArray(twice.body.items));
  for (const k of ['owner', 'character', 'session', 'parent']) assert.equal((await remy.get(`${E(cid)}?${k}=a&${k}=b`)).status, 200, `entrées ?${k}= répété`);
  assert.equal((await remy.get(`/api/campaigns/${cid}/characters?owner=a&owner=b`)).status, 200, 'personnages ?owner= répété');
  const mine = (await remy.post(E(cid), { type: 'note', title: 'Lien bancal' })).body;
  assert.equal((await remy.post(`${E(cid)}/${mine.id}/links`, { to: { a: 1 } })).status, 404, 'lien vers un objet : introuvable, pas 500');
  assert.equal((await remy.del(`${E(cid)}/${mine.id}/links/zz?kind=a&kind=b`)).status, 200);
});

test('préférences par campagne (tableau de bord) et profil', async () => {
  const { julien, remy, cid } = P;
  await julien.patch(`/api/campaigns/${cid}/prefs`, { dashboard: { pages: [{ id: 'p1', widgets: ['hp'] }] } });
  await julien.patch(`/api/campaigns/${cid}/prefs`, { theme: 'tobin' });
  const p = (await julien.get(`/api/campaigns/${cid}/prefs`)).body;
  assert.equal(p.theme, 'tobin');
  assert.equal(p.dashboard.pages[0].widgets[0].type, 'hp', 'un nom de module seul devient un panneau (vues 2.2)');
  assert.deepEqual((await remy.get(`/api/campaigns/${cid}/prefs`)).body, {}, 'chacun ses réglages');
  const u = (await julien.patch('/api/me', { displayName: 'Julien B', lang: 'en', prefs: { textSize: 'l' } })).body.user;
  assert.equal(u.lang, 'en'); assert.equal(u.prefs.textSize, 'l');
  assert.equal((await julien.patch('/api/me', { lang: 'de' })).status, 400);
  await julien.patch('/api/me', { lang: 'fr', displayName: 'Julien' });
});

test('activité : fil filtré et pagination', async () => {
  const { julien, cid } = P;
  const a = (await julien.get(`/api/campaigns/${cid}/activity?limit=5`)).body.items;
  assert.equal(a.length, 5);
  const b = (await julien.get(`/api/campaigns/${cid}/activity?limit=5&before=${a.at(-1).id}`)).body.items;
  assert.ok(b.every((x) => x.id < a.at(-1).id));
});

test('santé et sécurité HTTP', async () => {
  const r = await srv.client().get('/api/health');
  assert.equal(r.status, 200);
  assert.ok(r.headers.get('content-security-policy').includes("default-src 'self'"));
  assert.equal(r.headers.get('x-powered-by'), null);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal((await srv.client().get('/api/route-inexistante')).status, 404);
  const bad = await fetch(`${srv.base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-grimoire': '1' }, body: '{pas du json' });
  assert.equal(bad.status, 400);
  assert.equal((await fetch(`${srv.base}/src/core/api.js`)).status, 404, 'les sources du client ne sont pas servies');
});

test('hiérarchie : pas de boucle ; purger un élément garde les notes des autres rattachées', async () => {
  const { julien, remy, cid } = P;
  const page = (await julien.post(E(cid), { type: 'npc', title: 'Hamlin', visibility: 'group' })).body;
  const child = (await julien.post(E(cid), { type: 'note', title: 'enfant', parentId: page.id })).body;
  assert.equal((await julien.patch(`${E(cid)}/${page.id}`, { parentId: child.id })).status, 400, 'boucle refusée');
  assert.equal((await julien.patch(`${E(cid)}/${page.id}`, { parentId: page.id })).status, 400);
  const remyNote = (await remy.post(E(cid), { type: 'note', title: 'Ce que je sais en privé', parentId: page.id })).body;
  assert.ok(!(await julien.get(`${E(cid)}/${page.id}`)).body.children.some((c) => c.id === remyNote.id), 'l’encart privé de Rémy est invisible pour Julien');
  assert.ok((await remy.get(`${E(cid)}/${page.id}`)).body.children.some((c) => c.id === remyNote.id));
  await julien.del(`${E(cid)}/${page.id}`);
  await julien.del(`${E(cid)}/${page.id}/purge`);
  const still = await remy.get(`${E(cid)}/${remyNote.id}`);
  assert.equal(still.status, 200);
  assert.equal(still.body.parentId, null);
});

test('changer le rôle d’un membre coupe son flux temps réel (reconnexion avec ses nouveaux droits)', async () => {
  const { gm, remy, cid } = P;
  const res = await fetch(`${srv.base}/api/campaigns/${cid}/events`, { headers: { cookie: remy.cookie } });
  const reader = res.body.getReader();
  await reader.read();
  await gm.patch(`/api/campaigns/${cid}/members/${remy.user.id}`, { role: 'guest' });
  const end = await Promise.race([(async () => { for (;;) { const r = await reader.read(); if (r.done) return 'closed'; } })(), new Promise((r) => setTimeout(() => r('open'), 1000))]);
  assert.equal(end, 'closed');
  await gm.patch(`/api/campaigns/${cid}/members/${remy.user.id}`, { role: 'player' });
});

test('guides servis à l’interface, dans la langue demandée', async () => {
  const fr = await P.julien.get('/api/docs/connecteur');
  assert.equal(fr.status, 200);
  assert.equal(fr.body.lang, 'fr');
  assert.match(fr.body.markdown, /Claude/);
  assert.ok(!fr.body.markdown.includes('<adresse-du-grimoire>'), 'adresse réelle substituée');
  const en = await P.julien.get('/api/docs/connecteur?lang=en');
  assert.equal(en.body.lang, 'en');
  assert.equal((await P.julien.get('/api/docs/..%2Fpackage.json')).status, 404);
  assert.equal((await srv.client().get('/api/docs/connecteur')).status, 401);
});

test('liste avec votes et commentaires, nature des liens, date de publication', async () => {
  const { julien, remy, cid } = P;
  const r = (await julien.post(E(cid), { type: 'rumor', title: 'Rumeur votée', visibility: 'group' })).body;
  assert.ok(r.revealedAt, 'publiée dès la création par un joueur');
  await remy.post(`${E(cid)}/${r.id}/vote`, { value: 1 });
  await remy.post(`${E(cid)}/${r.id}/comments`, { body: 'Plausible' });
  const it = (await julien.get(`${E(cid)}?type=rumor&withVotes=1`)).body.items.find((x) => x.id === r.id);
  assert.deepEqual(it.votes, { up: 1, down: 0, mine: 0 });
  assert.equal(it.commentCount, 1);
  assert.ok(it.lastCommentAt);
  const n = (await julien.post(E(cid), { type: 'npc', title: 'Donneur', visibility: 'group' })).body;
  const q = (await julien.post(E(cid), { type: 'quest', title: 'Quête liée', visibility: 'group', body: `Voir [[entry:${n.id}]]` })).body;
  await julien.post(`${E(cid)}/${q.id}/links`, { to: n.id, kind: 'giver' });
  const full = (await julien.get(`${E(cid)}/${q.id}`)).body;
  assert.deepEqual(full.links.map((l) => l.kind).sort(), ['giver', 'mention']);
});

test('le MJ classe une question « Au MJ » sans pouvoir réécrire le texte du joueur', async () => {
  const { julien, gm, remy, cid } = P;
  const q = (await julien.post(E(cid), { type: 'question', title: 'Outils de cordonnier ?', visibility: 'gm' })).body;
  assert.equal((await remy.post(`${E(cid)}/${q.id}/resolve`, { resolved: true })).status, 404);
  const r = await gm.post(`${E(cid)}/${q.id}/resolve`, { resolved: true, answer: 'Oui, confirmé.' });
  assert.equal(r.status, 200);
  assert.equal(r.body.data.resolved, true);
  assert.equal(r.body.data.answer, 'Oui, confirmé.');
  assert.equal((await gm.patch(`${E(cid)}/${q.id}`, { title: 'réécrit' })).status, 403);
  const n = (await julien.get('/api/notifications?unread=1')).body.items;
  assert.ok(n.some((x) => x.kind === 'gm_answer' && x.payload.entryId === q.id));
});

test('filtres « partagé » et « partagé avec moi » ; dés en critique', async () => {
  const { julien, remy, cid } = P;
  const a = (await julien.post(E(cid), { type: 'note', title: 'Filtre privé' })).body;
  const b = (await julien.post(E(cid), { type: 'note', title: 'Filtre publié', visibility: 'group' })).body;
  const c = (await julien.post(E(cid), { type: 'note', title: 'Filtre pour Rémy', visibility: 'custom', acl: [remy.user.id] })).body;
  const shared = (await julien.get(`${E(cid)}?owner=me&visibility=shared&limit=500`)).body.items.map((x) => x.id);
  assert.ok(shared.includes(b.id) && shared.includes(c.id) && !shared.includes(a.id));
  const withMe = (await remy.get(`${E(cid)}?sharedWithMe=1&limit=500`)).body.items.map((x) => x.id);
  assert.ok(withMe.includes(c.id) && !withMe.includes(b.id));
  const r = (await julien.post(`/api/campaigns/${cid}/dice`, { expr: '1d6+4', crit: true })).body;
  assert.match(r.result.detail, /2d6/);
});

test('audit : limites bornées, ICS sans injection de lignes, /src encodé refusé, cartes des sources non servies', async () => {
  const { julien, cid } = P;
  assert.equal((await julien.get(`/api/campaigns/${cid}/search?q=a&limit=-Infinity`)).status, 200);
  assert.ok((await julien.get(`/api/campaigns/${cid}/search?q=a&limit=-1`)).body.entries.length <= 100);
  await julien.post(E(cid), { type: 'session', title: 'Grotte\rURL:https://evil.example\rLOCATION:x', visibility: 'group', data: { date: '2026-12-30', time: '20:00' } });
  const ics = await (await fetch(`${srv.base}/api/campaigns/${cid}/export?format=ics`, { headers: { cookie: julien.cookie } })).text();
  assert.ok(!/\r\nURL:https:\/\/evil/.test(ics), 'pas de ligne injectée');
  assert.equal((await fetch(`${srv.base}/%73rc/core/util.js`)).status, 404);
  assert.equal((await fetch(`${srv.base}/dist/app.js.map`)).status, 404);
});

test('audit : push limité aux services des navigateurs, sans détournement d’abonnement', async () => {
  const { julien, remy } = P;
  const keys = { p256dh: 'BOr3m5a7Xz1kQf2s9W9h5n7x4Yb0cR2t6Lq8w3E1u5I7o9P2a4S6d8F0g2H4j6K8l0Z2x4C6v8B0n2M4q6W8e0', auth: 'abcdefghijklmnopqrstuv' };
  assert.equal((await julien.post('/api/push/subscribe', { endpoint: 'https://127.0.0.1:9/interne', keys })).status, 400);
  assert.equal((await julien.post('/api/push/subscribe', { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys })).status, 200);
  assert.equal((await remy.post('/api/push/subscribe', { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys })).status, 200);
  const owner = srv.ctx.db.prepare('SELECT user_id FROM push_subscriptions WHERE endpoint = ?').get('https://fcm.googleapis.com/fcm/send/abc').user_id;
  assert.equal(owner, remy.user.id, 'le même appareil passe au nouveau compte, l’ancien abonnement est retiré');
});

test('audit : la déconnexion coupe le flux temps réel', async () => {
  const c = srv.client();
  await c.post('/api/auth/login', { username: 'remy', password: 'motdepasse-solide' });
  const res = await fetch(`${srv.base}/api/campaigns/${P.cid}/events`, { headers: { cookie: c.cookie } });
  const reader = res.body.getReader(); await reader.read();
  await c.post('/api/auth/logout');
  const end = await Promise.race([(async () => { for (;;) { const r = await reader.read(); if (r.done) return 'closed'; } })(), new Promise((r) => setTimeout(() => r('open'), 1000))]);
  assert.equal(end, 'closed');
});

test('audit : premier démarrage, une seule invitation administrateur valide', async () => {
  const s2 = await startServer();
  try {
    const u1 = s2.ensureBootstrap(); const u2 = s2.ensureBootstrap();
    const t1 = u1.split('/').pop(), t2 = u2.split('/').pop();
    assert.equal((await s2.client().get(`/api/invites/${t1}`)).status, 404, 'l’ancien lien est remplacé');
    assert.equal((await s2.client().get(`/api/invites/${t2}`)).status, 200);
  } finally { await s2.close(); }
});

// ---- liens automatiques « @Nom » et « [[Nom]] » (équipe « liens ») ----
test('liens : @Nom et [[Nom]] deviennent [[entry:ID|Nom]] vers UNE fiche lisible (accents et casse ignorés), création et mise à jour', async () => {
  const { julien, remy, cid } = P;
  const elodie = (await remy.post(E(cid), { type: 'npc', title: 'Élodie Lienauto', visibility: 'group' })).body;
  const port = (await remy.post(E(cid), { type: 'place', title: 'Port-aux-Liens', visibility: 'group' })).body;
  // création : plusieurs mots, sans accents ni majuscules, ponctuation après le nom
  const a = (await julien.post(E(cid), { type: 'note', title: 'Vu', body: 'Vu @elodie lienauto, au [[port aux liens]].' })).body;
  assert.equal(a.body, `Vu [[entry:${elodie.id}|elodie lienauto]], au [[entry:${port.id}|port aux liens]].`);
  const full = (await julien.get(`${E(cid)}/${a.id}`)).body;
  assert.deepEqual(full.links.map((l) => l.id).sort(), [elodie.id, port.id].sort(), 'liens et rétroliens posés');
  assert.ok((await remy.get(`${E(cid)}/${elodie.id}`)).body.backlinks.length === 0, 'la note privée de Julien ne se voit pas en rétrolien chez Rémy');
  // mise à jour
  const b = (await julien.post(E(cid), { type: 'note', title: 'Plus tard', body: 'rien' })).body;
  const up = (await julien.patch(`${E(cid)}/${b.id}`, { body: 'Revu @Élodie Lienauto !', ifVersion: b.version })).body;
  assert.equal(up.body, `Revu [[entry:${elodie.id}|Élodie Lienauto]] !`);
  // en anglais : même règle (le titre est une donnée)
  const en = (await julien.post(E(cid), { type: 'note', title: 'EN', body: 'Met [[ELODIE LIENAUTO]] at @Port-aux-Liens' })).body;
  assert.equal(en.body, `Met [[entry:${elodie.id}|ELODIE LIENAUTO]] at [[entry:${port.id}|Port-aux-Liens]]`);
  // le code et les adresses ne sont pas touchés
  const code = (await julien.post(E(cid), { type: 'note', title: 'code', body: 'Tape `@Élodie Lienauto` ou écris à elodie@Élodie.fr' })).body;
  assert.equal(code.body, 'Tape `@Élodie Lienauto` ou écris à elodie@Élodie.fr');
});

test('liens : rien si ambigu, jamais vers une fiche illisible, @identifiant d’un membre reste une mention, texte publié → fiches publiées', async () => {
  const { julien, remy, gm, cid } = P;
  await remy.post(E(cid), { type: 'npc', title: 'Jumeau Lien', visibility: 'group' });
  await gm.post(E(cid), { type: 'creature', title: 'jumeau lien', visibility: 'group' });
  const amb = (await julien.post(E(cid), { type: 'note', title: 'amb', body: 'Vu @Jumeau Lien et [[Jumeau Lien]]' })).body;
  assert.equal(amb.body, 'Vu @Jumeau Lien et [[Jumeau Lien]]', 'deux fiches lisibles du même titre : on ne choisit pas');
  // fiche privée de Rémy, fiche « Au MJ » du MJ : invisibles pour Julien
  await remy.post(E(cid), { type: 'npc', title: 'Secret de Remy', visibility: 'private' });
  await gm.post(E(cid), { type: 'npc', title: 'Secret du MJ', visibility: 'gm' });
  const hid = (await julien.post(E(cid), { type: 'note', title: 'hid', body: '@Secret de Remy [[Secret du MJ]]' })).body;
  assert.equal(hid.body, '@Secret de Remy [[Secret du MJ]]');
  // mention d'un membre : pas de lien, la notification part
  const before = (await remy.get('/api/notifications?unread=1')).body.items.filter((n) => n.kind === 'mention').length;
  const men = (await julien.post(E(cid), { type: 'note', title: 'men', body: 'Salut @remy, à toi', visibility: 'group' })).body;
  assert.equal(men.body, 'Salut @remy, à toi');
  const after = (await remy.get('/api/notifications?unread=1')).body.items.filter((n) => n.kind === 'mention').length;
  assert.equal(after, before + 1, 'mention notifiée');
  // fiche privée de Julien : liée dans une note privée, pas dans un texte publié au groupe
  const mine = (await julien.post(E(cid), { type: 'npc', title: 'Ombre Privée', visibility: 'private' })).body;
  const priv = (await julien.post(E(cid), { type: 'note', title: 'p', body: '@Ombre Privée' })).body;
  assert.equal(priv.body, `[[entry:${mine.id}|Ombre Privée]]`);
  const pub = (await julien.post(E(cid), { type: 'note', title: 'g', body: '@Ombre Privée', visibility: 'group' })).body;
  assert.equal(pub.body, '@Ombre Privée');
  // une fiche ne se lie pas à elle-même
  const self = (await julien.patch(`${E(cid)}/${mine.id}`, { body: 'C’est @Ombre Privée.', ifVersion: mine.version })).body;
  assert.equal(self.body, 'C’est @Ombre Privée.');
});

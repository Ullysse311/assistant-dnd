// 4.0 (table-joueurs) : campagne tenue par les joueurs, gestes « comme un MJ » (liste blanche), personnages hors
// Grimoire, bascule vers un MJ et retour. Chaque geste ouvert est vérifié dans les deux modes, et la confidentialité :
// un joueur ne lit toujours pas le privé d'un autre, l'organisateur non plus.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { GESTES, gestePermis, estJoueurs, organisateursDe, nettoyerMjHors, tenuePublique } from '../../shared/tenue.js';
import { peutCommeMj } from '../../server/lib/perms.js';
import { applyPreset, PRESETS, OUTILS_MJ, WM_MODULES } from '../../shared/modules.js';
import { cloneSettings } from '../../shared/campagnes.js';

const PW = 'motdepasse-solide';
const C = (cid, p = '') => `/api/campaigns/${cid}${p}`;
let srv, P, orga, bea, cyr, invite, T;

/** Un nouveau compte rejoint la campagne par une invitation de `by`. */
async function join(by, cid, username, role = 'player') {
  const inv = await by.post(C(cid, '/invites'), { role });
  assert.equal(inv.status, 201, inv.text);
  const c = srv.client();
  const r = await c.post(`/api/invites/${inv.body.token}/accept`, { username, password: PW, displayName: username[0].toUpperCase() + username.slice(1) });
  assert.equal(r.status, 201, r.text);
  c.user = r.body.user;
  return c;
}
const notifs = async (c) => (await c.get('/api/notifications')).body.items || [];

before(async () => {
  srv = await startServer();
  P = await party(srv); // campagne normale : MJ noah (administrateur), julien, remy, un invité
  orga = await srv.userClient('orga');
  // même droit que pour créer une campagne
  const g = await P.gm.post(`/api/admin/campaign-rights/${orga.user.id}`, { confirm: true, maxCampaigns: 1 });
  assert.equal(g.status, 200, g.text);
});
after(async () => { await srv.close(); });

test('règle pure : liste blanche des gestes, organisateurs, MJ hors Grimoire', () => {
  const st = { tenue: 'joueurs', organisateurs: ['o1', 'o1', 5, ''] };
  assert.equal(estJoueurs(st), true);
  assert.equal(estJoueurs({}), false);
  assert.deepEqual(organisateursDe(st), ['o1']);
  assert.deepEqual(organisateursDe({ organisateurs: ['o1'] }), [], 'mode normal : aucun organisateur');
  const joueur = { role: 'player', isGm: false };
  for (const [geste, qui] of Object.entries(GESTES)) {
    assert.equal(gestePermis(joueur, st, 'o1', geste), true, `${geste} : organisateur`);
    assert.equal(gestePermis(joueur, st, 'x2', geste), qui === 'joueurs', `${geste} : joueur`);
    assert.equal(gestePermis(joueur, {}, 'o1', geste), false, `${geste} : mode normal, joueur`);
    assert.equal(gestePermis({ role: 'guest', isGm: false }, st, 'o1', geste), false, `${geste} : invité`);
    assert.equal(gestePermis({ role: 'player', isGm: false, display: true }, st, 'o1', geste), false, `${geste} : écran de table`);
    assert.equal(gestePermis({ role: 'gm', isGm: true }, {}, 'g', geste), true, `${geste} : MJ`);
  }
  // un geste hors de la liste reste au MJ (outil du MJ caché)
  for (const g of ['plan', 'ambiance', 'demandeJet', 'bonusMj', 'intermede', '']) assert.equal(gestePermis(joueur, st, 'o1', g), false, g);
  assert.equal(nettoyerMjHors('  Un   MJ\u0007 '), 'Un MJ');
  assert.equal(nettoyerMjHors('x'.repeat(200)).length, 80);
  assert.deepEqual(tenuePublique({ ...st, mjHors: 'Léo' }, 'o1'), { joueurs: true, organise: true, organisateurs: ['o1'], mjHors: 'Léo' });
  assert.deepEqual(tenuePublique({}, 'o1'), { joueurs: false, organise: false, organisateurs: [], mjHors: null });
  // peutCommeMj : sans acteur construit par actorFor (ctx nul) rien n'est ouvert ; jamais un MJ invité d'expédition comme MJ
  assert.equal(peutCommeMj(null, { role: 'player', isGm: false, campaignId: 'c', userId: 'u' }, 'xp'), false);
  assert.equal(peutCommeMj(null, { role: 'player', isGm: false, campaignId: 'c', userId: 'u', tenue: { joueurs: true, organise: false } }, 'xp'), true);
  assert.equal(peutCommeMj(null, { role: 'player', isGm: false, campaignId: 'c', userId: 'u', tenue: { joueurs: true, organise: false } }, 'inviter'), false);
  assert.equal(peutCommeMj(null, { role: 'player', isGm: false, readOnly: true, campaignId: 'c', userId: 'u', tenue: { joueurs: true, organise: true } }, 'xp'), false);
  // préréglage « Entre joueurs » : famille West Marches et outils du MJ éteints, réversible
  assert.ok(PRESETS.includes('joueurs'));
  const off = applyPreset([], 'joueurs');
  for (const id of [...WM_MODULES, ...OUTILS_MJ]) assert.ok(off.includes(id), id);
  assert.deepEqual(applyPreset(off, 'all'), []);
  // un clone est mené par celui qui clone : ni tenue ni organisateurs
  const cl = cloneSettings({ tenue: 'joueurs', organisateurs: ['o1'], mjHors: 'Léo', ruleset: 'srd521' });
  assert.equal(cl.tenue, undefined); assert.equal(cl.organisateurs, undefined); assert.equal(cl.mjHors, 'Léo');
});

test('créer une campagne entre joueurs : même droit et mêmes quotas, organisateur au rôle joueur, préréglage', async () => {
  const sans = await P.julien.post('/api/campaigns/entre-joueurs', { name: 'Sans droit' });
  assert.equal(sans.status, 403);
  const r = await orga.post('/api/campaigns/entre-joueurs', { name: 'La Compagnie du Gué', mjHors: '  Max  ', settings: { tenue: 'normal', organisateurs: ['pirate'] } });
  assert.equal(r.status, 201, r.text);
  T = r.body.id;
  assert.equal(r.body.role, 'player', 'personne n’est MJ');
  assert.deepEqual(r.body.tenue, { joueurs: true, organise: true, organisateurs: [orga.user.id], mjHors: 'Max' });
  for (const id of ['scenes', 'ambiance', 'suivants', 'expeditions']) assert.ok(r.body.settings.modules.off.includes(id), id);
  const again = await orga.post('/api/campaigns/entre-joueurs', { name: 'Deuxième' });
  assert.equal(again.status, 403, 'quota du droit atteint');
  assert.equal(again.body.error.code, 'campaign_limit');
  // invitations par l'organisateur : joueurs ou invités, jamais MJ
  const gm = await orga.post(C(T, '/invites'), { role: 'gm' });
  assert.equal(gm.status, 400);
  assert.equal(gm.body.error.code, 'players_mode');
  bea = await join(orga, T, 'bea');
  cyr = await join(orga, T, 'cyr');
  invite = await join(orga, T, 'visite', 'guest');
  assert.equal((await bea.post(C(T, '/invites'), { role: 'player' })).status, 403, 'un joueur qui n’organise pas n’invite pas');
  assert.equal((await bea.get(C(T, '/invites'))).status, 403);
  assert.equal((await orga.get(C(T, '/invites'))).status, 200);
  const list = (await bea.get('/api/campaigns')).body.items.find((c) => c.id === T);
  assert.deepEqual([list.role, list.tenue.joueurs, list.tenue.organise], ['player', true, false]);
});

test('organisation : réglages, membres, organisateurs, archivage ; la date en jeu par tout joueur', async () => {
  assert.equal((await bea.patch(C(T), { name: 'Pirate' })).status, 403);
  assert.equal((await bea.patch(C(T), { settings: { ruleset: 'srd51' } })).status, 403);
  const date = await bea.patch(C(T), { settings: { gameDate: { year: 1492, dayOfYear: 10 }, clock: { day: 0, minute: 600 } } });
  assert.equal(date.status, 200, date.text);
  assert.deepEqual(date.body.settings.gameDate, { year: 1492, dayOfYear: 10 });
  assert.equal((await invite.patch(C(T), { settings: { gameDate: { year: 1, dayOfYear: 1 } } })).status, 403, 'un invité n’écrit pas la date');
  const ren = await orga.patch(C(T), { name: 'La Compagnie du Gué', settings: { mjHors: 'Max le conteur', tenue: null, organisateurs: [bea.user.id] } });
  assert.equal(ren.status, 200, ren.text);
  assert.equal(ren.body.tenue.mjHors, 'Max le conteur');
  assert.deepEqual(ren.body.tenue.organisateurs, [orga.user.id], 'tenue et organisateurs ne s’écrivent pas par les réglages');
  // rôles : jamais MJ ; un organisateur gère les membres
  const mj = await orga.patch(C(T, `/members/${bea.user.id}`), { role: 'gm' });
  assert.equal(mj.status, 400);
  assert.equal(mj.body.error.code, 'players_mode');
  assert.equal((await bea.patch(C(T, `/members/${cyr.user.id}`), { role: 'guest' })).status, 403);
  // organisateurs : ajout, retrait, jamais le dernier
  assert.equal((await bea.patch(C(T, '/organisateurs'), { ajouter: bea.user.id })).status, 403);
  assert.equal((await orga.patch(C(T, '/organisateurs'), { ajouter: invite.user.id })).status, 400, 'un invité n’organise pas');
  const add = await orga.patch(C(T, '/organisateurs'), { ajouter: bea.user.id });
  assert.equal(add.status, 200, add.text);
  assert.deepEqual(add.body.tenue.organisateurs, [orga.user.id, bea.user.id]);
  assert.equal((await bea.patch(C(T, '/organisateurs'), { retirer: bea.user.id })).body.tenue.organisateurs.length, 1);
  const last = await orga.patch(C(T, '/organisateurs'), { retirer: orga.user.id });
  assert.equal(last.body.error.code, 'last_organizer');
  // l'administrateur ne nomme pas de MJ non plus, la transmission passe par la bascule
  const adm = await P.gm.post(`/api/admin/campaigns/${T}/members/${bea.user.id}/role`, { confirm: true, role: 'gm' });
  assert.notEqual(adm.status, 200);
  const tr = await P.gm.post(`/api/admin/campaigns/${T}/transfer`, { confirm: true, userId: bea.user.id });
  assert.equal(tr.status, 400);
  assert.equal(tr.body.error.code, 'players_mode');
  // vue d'ensemble et archivage : l'organisateur oui, un autre joueur non
  assert.equal((await orga.get(C(T, '/lifecycle'))).status, 200);
  assert.equal((await bea.get(C(T, '/lifecycle'))).status, 403);
});

test('confidentialité : l’organisateur ne lit pas plus qu’un autre joueur', async () => {
  const gmNote = (await bea.post(C(T, '/entries'), { type: 'note', title: 'Pour le MJ seulement', visibility: 'gm' })).body;
  const priv = (await bea.post(C(T, '/entries'), { type: 'note', title: 'Mon secret', visibility: 'private' })).body;
  for (const c of [orga, cyr, invite]) {
    assert.equal((await c.get(C(T, `/entries/${gmNote.id}`))).status, 404);
    assert.equal((await c.get(C(T, `/entries/${priv.id}`))).status, 404);
  }
  const ch = (await bea.post(C(T, '/characters'), { name: 'Elwen', shareGroup: 'name', options: { class: 'wizard', level: 3 } })).body;
  const vu = (await orga.get(C(T, `/characters/${ch.id}`))).body;
  assert.equal(vu.access, 'name', 'fiche selon share_group, même pour l’organisateur');
  assert.equal(vu.species, undefined);
  // pas de modération : l'organisateur ne modifie pas la page d'un autre qui n'est pas commune
  const page = (await bea.post(C(T, '/entries'), { type: 'note', title: 'Ma note publiée', visibility: 'group', collab: false })).body;
  assert.equal((await orga.patch(C(T, `/entries/${page.id}`), { body: 'réécrit' })).status, 403);
});

test('voie joueurs : session du jour à plusieurs, pause, rumeur, boutique, butin', async () => {
  const s = await bea.post(C(T, '/sessions'), { title: 'Le gué' });
  assert.equal(s.status, 201, s.text);
  const sid = s.body.id;
  const w = await cyr.patch(C(T, `/entries/${sid}`), { body: 'Nous avons franchi le gué.', ifVersion: s.body.version });
  assert.equal(w.status, 200, w.text);
  const p = await cyr.post(C(T, `/sessions/${sid}/pause`), { on: true });
  assert.equal(p.status, 200, p.text);
  assert.equal((await cyr.post(C(T, `/sessions/${sid}/pause`), { on: false })).status, 200);
  assert.equal((await invite.post(C(T, `/sessions/${sid}/pause`), { on: true })).status, 403);
  // en mode normal, la pause reste au MJ
  const ns = (await P.julien.post(C(P.cid, '/sessions'), { title: 'Normale' })).body;
  assert.equal((await P.remy.post(C(P.cid, `/sessions/${ns.id}/pause`), { on: true })).status, 403);
  // rumeur tranchée
  const ru = (await bea.post(C(T, '/entries'), { type: 'rumor', title: 'Le pont est hanté', visibility: 'group', collab: true, data: { status: 'open' } })).body;
  const tr = await cyr.patch(C(T, `/entries/${ru.id}`), { data: { status: 'confirmed' }, ifVersion: ru.version });
  assert.equal(tr.status, 200, tr.text);
  const nru = (await P.julien.post(C(P.cid, '/entries'), { type: 'rumor', title: 'Rumeur', visibility: 'group', collab: true, data: { status: 'open' } })).body;
  assert.equal((await P.remy.patch(C(P.cid, `/entries/${nru.id}`), { data: { status: 'confirmed' }, ifVersion: nru.version })).status, 403);
  // boutique notée par un joueur
  const shop = await cyr.post(C(T, '/entries'), { type: 'shop', title: 'Forge du gué', visibility: 'group', data: { lines: [{ name: 'Corde', price: { gp: 1 }, stock: 2 }] } });
  assert.equal(shop.status, 201, shop.text);
  assert.equal((await P.julien.post(C(P.cid, '/entries'), { type: 'shop', title: 'Pirate', visibility: 'group' })).status, 403);
  // butin : un autre joueur rend ce qu'on a pris
  const mine = (await cyr.post(C(T, '/characters'), { name: 'Cyrus', options: { class: 'fighter', level: 3 } })).body;
  const loot = (await bea.post(C(T, '/entries'), { type: 'loot', title: 'Coffre du gué', visibility: 'group', collab: true, data: { items: [{ name: 'Dague', qty: 1 }] } })).body;
  const tk = await cyr.post(C(T, `/loot/${loot.id}/take`), { i: 0, characterId: mine.id });
  assert.equal(tk.status, 200, tk.text);
  const takeId = tk.body.take.id;
  assert.equal(tk.body.take.by, cyr.user.id, 'la prise garde son auteur');
  const un = await bea.post(C(T, `/loot/${loot.id}/untake`), { i: 0, takeId });
  assert.equal(un.status, 200, un.text);
});

test('XP de groupe déclarée par un joueur : jamais signée MJ, retirée par son joueur', async () => {
  const chB = (await bea.get(C(T, '/characters'))).body.items.find((c) => c.name === 'Elwen');
  const chC = (await cyr.get(C(T, '/characters'))).body.items.find((c) => c.name === 'Cyrus');
  const a = await cyr.post(C(T, '/xp-awards'), { awards: [{ characterId: chB.id, amount: 300 }, { characterId: chC.id, amount: 300 }], reason: 'Le gué' });
  assert.equal(a.status, 201, a.text);
  assert.equal(a.body.declaredBy, 'Cyr');
  assert.equal(a.body.items.find((x) => x.characterId === chB.id).total, undefined, 'pas le total de la fiche d’un autre');
  const sheet = (await bea.get(C(T, `/characters/${chB.id}`))).body.sheet;
  const line = sheet.xpLog.find((e) => e.amount === 300);
  assert.ok(line && !line.by && !String(line.id).startsWith('gm'), 'ligne ordinaire, pas « du MJ »');
  const n = (await notifs(bea)).find((x) => x.kind === 'xp_award');
  assert.equal(n.payload.declared, true);
  assert.match(n.payload.title, /déclarée par Cyr/);
  // journal lisible des joueurs (sans les fiches)
  const j = await bea.get(C(T, '/xp-awards'));
  assert.equal(j.status, 200, j.text);
  assert.equal(j.body.items.length, 2);
  assert.deepEqual(j.body.playerChanges, []);
  // le joueur du personnage retire la ligne lui-même
  const rm = await bea.post(C(T, `/characters/${chB.id}/actions`), { action: 'xp', args: { remove: line.id } });
  assert.equal(rm.status, 200, rm.text);
  // retrait au journal : celui qui a déclaré (ou un organisateur), pas un autre joueur
  const awardC = j.body.items.find((x) => x.characterId === chC.id);
  assert.equal((await bea.del(C(T, `/xp-awards/${awardC.id}`))).status, 403);
  assert.equal((await cyr.del(C(T, `/xp-awards/${awardC.id}`))).status, 200);
  assert.equal((await invite.post(C(T, '/xp-awards'), { awards: [{ characterId: chB.id, amount: 10 }] })).status, 403);
  // en mode normal : réservé au MJ
  const jc = (await P.julien.post(C(P.cid, '/characters'), { name: 'Tobin', options: { class: 'rogue', level: 1 } })).body;
  assert.equal((await P.remy.post(C(P.cid, '/xp-awards'), { awards: [{ characterId: jc.id, amount: 10 }] })).status, 403);
  assert.equal((await P.remy.get(C(P.cid, '/xp-awards'))).status, 403);
});

test('personnages hors Grimoire : fiche légère tenue par la table, dans les deux modes', async () => {
  const h = await bea.post(C(T, '/hors-grimoire'), { name: 'Garrick', joueur: 'Le cousin de Bea', species: 'Nain', classe: 'Guerrier', level: 4, hpMax: 38, notes: 'Joue par téléphone.' });
  assert.equal(h.status, 201, h.text);
  assert.equal(h.body.mine, false, 'jamais « mon personnage » de celui qui l’ajoute');
  assert.equal(h.body.hors.joueur, 'Le cousin de Bea');
  assert.equal(h.body.level, 4);
  assert.equal(h.body.classes[0].id, 'fighter', 'classe reconnue en français');
  // table-joueurs-2 : les listes « mes personnages » ne le comptent pas chez celui qui l'a ajouté (route, connecteur)
  const miens = (await bea.get(C(T, '/characters?owner=me'))).body.items;
  assert.ok(!miens.some((x) => x.id === h.body.id), 'pas dans « mes personnages »');
  assert.ok((await bea.get(C(T, '/characters'))).body.items.some((x) => x.id === h.body.id && x.hors), 'mais bien dans la table');
  assert.ok(!(await bea.get(C(T, `/characters?owner=${bea.user.id}`))).body.items.some((x) => x.id === h.body.id), 'ni « à Bea »');
  const vu =(await cyr.get(C(T, `/characters/${h.body.id}`))).body;
  assert.equal(vu.access, 'full');
  assert.equal(vu.canEdit, true);
  const ed = await cyr.patch(C(T, `/hors-grimoire/${h.body.id}`), { level: 5, classe: 'Chevalier runique', notes: 'Absent la prochaine fois.' });
  assert.equal(ed.status, 200, ed.text);
  assert.equal(ed.body.hors.modifiePar, 'Cyr', 'trace de qui a modifié');
  assert.equal(ed.body.hors.classe, 'Chevalier runique');
  assert.equal(ed.body.level, 5);
  // tout joueur agit sur la fiche (PV en combat, par exemple) ; un invité non
  assert.equal((await orga.post(C(T, `/characters/${h.body.id}/actions`), { action: 'damage', args: { amount: 3 } })).status, 200);
  assert.equal((await invite.patch(C(T, `/hors-grimoire/${h.body.id}`), { level: 6 })).status, 403);
  assert.equal((await invite.post(C(T, '/hors-grimoire'), { name: 'Pirate' })).status, 403);
  // la marque « hors » ne se pose ni ne se retire par la fiche entière
  const full = (await cyr.get(C(T, `/characters/${h.body.id}`))).body;
  const put = await cyr.put(C(T, `/characters/${h.body.id}/sheet`), { sheet: { ...full.sheet, hors: null } });
  assert.equal(put.status, 200, put.text);
  assert.ok(put.body.hors, 'toujours hors Grimoire');
  const forge = await cyr.post(C(T, '/characters'), { name: 'Faux', sheet: { name: 'Faux', hors: { classe: 'x' } } });
  assert.equal(forge.status, 201);
  assert.equal(forge.body.hors, undefined, 'la marque ne se pose que par la route dédiée');
  // butin : tout joueur prend la part du personnage de la table
  const loot = (await orga.post(C(T, '/entries'), { type: 'loot', title: 'Sac', visibility: 'group', collab: true, data: { items: [{ name: 'Gemme', qty: 1 }] } })).body;
  assert.equal((await cyr.post(C(T, `/loot/${loot.id}/take`), { i: 0, characterId: h.body.id })).status, 200);
  // retrait : un autre joueur non, un organisateur oui
  assert.equal((await cyr.del(C(T, `/characters/${h.body.id}`))).status, 403);
  assert.equal((await orga.del(C(T, `/characters/${h.body.id}`))).status, 200);
  // campagne normale : un joueur absent de l'appli, tenu par la table et vu du MJ
  const n = await P.julien.post(C(P.cid, '/hors-grimoire'), { name: 'Absent', classe: 'Barde' });
  assert.equal(n.status, 201, n.text);
  assert.equal((await P.remy.patch(C(P.cid, `/hors-grimoire/${n.body.id}`), { level: 2 })).status, 200);
  assert.equal((await P.gm.get(C(P.cid, `/characters/${n.body.id}`))).body.access, 'full');
  assert.equal((await P.guest.patch(C(P.cid, `/hors-grimoire/${n.body.id}`), { level: 3 })).status, 403);
});

test('pages communes (4.2.2) : sans MJ, une note ou un compte rendu partagé au groupe est modifiable par tous ; l’auteur garde le choix', async () => {
  // à la création, partagée d'emblée
  const n = await bea.post(C(T, '/entries'), { type: 'note', title: 'Notes de la table', body: 'x', visibility: 'group' });
  assert.equal(n.status, 201, n.text);
  assert.equal(n.body.collab, true, 'commune d’office sans MJ');
  assert.equal((await cyr.patch(C(T, `/entries/${n.body.id}`), { body: 'y', ifVersion: n.body.version })).status, 200, 'un autre joueur la modifie');
  // à la publication d'un compte rendu privé
  const s = await bea.post(C(T, '/entries'), { type: 'session', title: 'Séance 1', body: 'a' });
  assert.equal(s.body.collab, false);
  const pub = await bea.post(C(T, `/entries/${s.body.id}/visibility`), { visibility: 'group' });
  assert.equal(pub.status, 200, pub.text);
  assert.equal(pub.body.collab, true);
  // l'auteur la reprend pour lui seul, puis la rend de nouveau commune ; une nouvelle publication garde son choix
  assert.equal((await bea.post(C(T, `/entries/${s.body.id}/visibility`), { visibility: 'group', collab: false })).body.collab, false);
  assert.equal((await cyr.patch(C(T, `/entries/${s.body.id}`), { body: 'b' })).status, 403);
  assert.equal((await bea.post(C(T, `/entries/${s.body.id}/visibility`), { visibility: 'group' })).body.collab, false, 'déjà partagée : le choix tient');
  assert.equal((await bea.post(C(T, `/entries/${s.body.id}/visibility`), { visibility: 'group', collab: true })).body.collab, true);
  const p = await bea.post(C(T, '/entries'), { type: 'note', title: 'Privée' });
  assert.equal(p.body.collab, false, 'une note privée n’est pas commune');
  // dans une campagne avec MJ, rien ne change : une note partagée reste à son auteur, sauf case cochée
  const m = await P.julien.post(C(P.cid, '/entries'), { type: 'note', title: 'Note du groupe', visibility: 'group' });
  assert.equal(m.body.collab, false);
  const m2 = await P.julien.post(C(P.cid, '/entries'), { type: 'note', title: 'Note commune', visibility: 'group', collab: true });
  assert.equal(m2.body.collab, true);
  assert.equal((await P.remy.patch(C(P.cid, `/entries/${m2.body.id}`), { body: 'z' })).status, 200);
});

test('bascule : un membre devient MJ sans rien perdre, puis la campagne repasse aux joueurs', async () => {
  assert.equal((await cyr.post(C(T, '/tenue'), { vers: 'normal', mjId: cyr.user.id })).status, 403, 'réservé à l’organisateur');
  const before = (await bea.get(C(T, '/entries?limit=200'))).body.items.length;
  const b = await orga.post(C(T, '/tenue'), { vers: 'normal', mjId: bea.user.id });
  assert.equal(b.status, 200, b.text);
  assert.equal(b.body.tenue.joueurs, false);
  assert.equal(b.body.members.find((m) => m.id === bea.user.id).role, 'gm');
  assert.ok(!b.body.settings.modules.off.includes('scenes'), 'outils du MJ rallumés');
  assert.ok((await notifs(bea)).some((x) => x.kind === 'campaign_transferred'));
  assert.equal((await bea.get(C(T, '/entries?limit=200'))).body.items.length >= before, true, 'rien n’est perdu');
  assert.equal((await orga.post(C(T, '/tenue'), { vers: 'normal', mjId: cyr.user.id })).status, 400, 'déjà en mode normal');
  assert.equal((await cyr.patch(C(T), { settings: { gameDate: { year: 1, dayOfYear: 2 } } })).status, 403, 'mode normal : la date revient au MJ');
  // retour aux joueurs : un MJ seulement ; l'organisateur est un joueur choisi
  assert.equal((await cyr.post(C(T, '/tenue'), { vers: 'joueurs' })).status, 403);
  const back = await bea.post(C(T, '/tenue'), { vers: 'joueurs', organisateurId: cyr.user.id, mjHors: 'Bea' });
  assert.equal(back.status, 200, back.text);
  assert.deepEqual(back.body.tenue, { joueurs: true, organise: false, organisateurs: [cyr.user.id], mjHors: 'Bea' });
  assert.equal(back.body.role, 'player', 'l’ancien MJ redevient joueur');
  assert.ok((await notifs(cyr)).some((x) => x.kind === 'campaign_players'));
  // mode normal d'origine : un joueur ne bascule rien
  assert.equal((await P.julien.post(C(P.cid, '/tenue'), { vers: 'joueurs' })).status, 403);
  assert.equal((await P.gm.post(C(P.cid, '/tenue'), { vers: 'normal', mjId: P.julien.user.id })).body.error.code, 'not_players_mode');
});

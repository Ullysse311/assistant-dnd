// Fiches précises de la version de règles masquées par le MJ (settings.hiddenRefs) : écriture réservée au MJ,
// validation bornée, effet sur la recherche, la fiche (404 « ref_hidden » pour un joueur), la recherche de campagne et
// le connecteur Claude ; le MJ voit tout, marqué « hidden » ; les fiches des personnages ne changent pas.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { connectAs, mcpClient, textOf } from './mcp-helpers.js';
import { checkHidden, MAX_HIDDEN } from '../../server/services/homebrew.js';

let srv, P, R, HID;
before(async () => {
  srv = await startServer();
  P = await party(srv);
  R = (p) => `/api/campaigns/${P.cid}/reference${p}`;
  HID = (kind, id) => R(`/${kind}/${id}/hidden`);
});
after(async () => { await srv.close(); });

test('validation du réglage : genres connus, ids valides, sans doublon, borné', () => {
  assert.deepEqual(checkHidden({ sort: ['fireball', 'fireball', ' shield '], monstre: [] }), { sort: ['fireball', 'shield'] });
  assert.throws(() => checkHidden(['fireball']), /objet attendu/);
  assert.throws(() => checkHidden({ dragon: ['x'] }), /genre/);
  assert.throws(() => checkHidden({ sort: 'fireball' }), /liste d’identifiants/);
  assert.throws(() => checkHidden({ sort: ['../x'] }), /identifiant de fiche invalide/);
  assert.throws(() => checkHidden({ sort: ['hb-ember-lance'] }), /identifiant de fiche invalide/, 'une fiche maison se met en brouillon');
  const many = Array.from({ length: MAX_HIDDEN + 1 }, (_, i) => `s${i}`);
  assert.throws(() => checkHidden({ sort: many }), /1000 fiches au plus/);
});

test('masquer : MJ seulement ; fiche inconnue refusée ; réglage écrit dans la campagne', async () => {
  assert.equal((await P.julien.put(HID('sort', 'fireball'), { hidden: true })).status, 403);
  assert.equal((await P.guest.put(HID('sort', 'fireball'), { hidden: true })).status, 403);
  assert.equal((await P.gm.put(HID('sort', 'pas-un-sort'), { hidden: true })).status, 404);
  assert.equal((await P.gm.put(HID('dragon', 'fireball'), { hidden: true })).status, 400);
  const r = await P.gm.put(HID('sort', 'fireball'), { hidden: true });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body.hiddenRefs, { sort: ['fireball'] });
  await P.gm.put(HID('monstre', 'goblin-warrior'), {});
  const camp = (await P.julien.get(`/api/campaigns/${P.cid}`)).body;
  assert.deepEqual(camp.settings.hiddenRefs, { sort: ['fireball'], monstre: ['goblin-warrior'] }, 'lisible des membres (le client filtre ses listes)');
  // le réglage complet passe aussi par PATCH (validé)
  assert.equal((await P.gm.patch(`/api/campaigns/${P.cid}`, { settings: { hiddenRefs: { sort: ['../x'] } } })).status, 400);
  assert.equal((await P.julien.patch(`/api/campaigns/${P.cid}`, { settings: { hiddenRefs: {} } })).status, 403);
});

test('un joueur ne voit plus la fiche masquée ; le MJ la voit, marquée', async () => {
  // recherche de la référence
  const pl = (await P.julien.get(R('/search?q=fireball'))).body.items;
  assert.ok(!pl.some((h) => h.kind === 'sort' && h.id === 'fireball'), JSON.stringify(pl));
  const gm = (await P.gm.get(R('/search?q=fireball'))).body.items;
  const hit = gm.find((h) => h.kind === 'sort' && h.id === 'fireball');
  assert.ok(hit?.hidden, JSON.stringify(gm));
  // fiche : 404 « ref_hidden » pour le joueur (et l'invité), fiche marquée pour le MJ
  const pf = await P.julien.get(R('/sort/fireball'));
  assert.equal(pf.status, 404);
  assert.equal(pf.body.error.code, 'ref_hidden');
  assert.equal((await P.guest.get(R('/sort/fireball'))).body.error.code, 'ref_hidden');
  const gf = (await P.gm.get(R('/sort/fireball'))).body;
  assert.equal(gf.hidden, true);
  assert.equal(gf.item.n, 'Fireball');
  // une fiche inconnue reste un 404 ordinaire ; les autres sorts restent visibles
  assert.equal((await P.julien.get(R('/sort/pas-un-sort'))).body.error.code, 'not_found');
  assert.equal((await P.julien.get(R('/sort/shield'))).status, 200);
  // recherche de campagne (barre « / ») et anglais
  const camp = (await P.julien.get(`/api/campaigns/${P.cid}/search?q=goblin%20warrior`)).body;
  assert.ok(!camp.srd.some((h) => h.id === 'goblin-warrior'), JSON.stringify(camp.srd));
  assert.ok((await P.gm.get(`/api/campaigns/${P.cid}/search?q=goblin%20warrior`)).body.srd.some((h) => h.id === 'goblin-warrior' && h.hidden));
  // les routes hors campagne (/api/srd) ne connaissent pas la campagne : données publiques de la version
  assert.equal((await P.julien.get('/api/srd/sort/fireball')).status, 200);
});

test('connecteur Claude : la fiche masquée n’existe pas pour le joueur, signalée au MJ', async () => {
  const j = await connectAs(srv, 'julien');
  const mj = await mcpClient(srv.base, j.tokens.access_token);
  try {
    const look = await mj.callTool({ name: 'srd_lookup', arguments: { q: 'fireball', campaign: P.cid } });
    assert.ok(!look.structuredContent.items.some((h) => h.id === 'fireball'), textOf(look));
    const get = await mj.callTool({ name: 'srd_get', arguments: { kind: 'sort', id: 'fireball', campaign: P.cid } });
    assert.ok(get.isError, textOf(get));
  } finally { await mj.close().catch(() => {}); }
  const n = await connectAs(srv, 'noah');
  const mg = await mcpClient(srv.base, n.tokens.access_token);
  try {
    const look = await mg.callTool({ name: 'srd_lookup', arguments: { q: 'fireball', campaign: P.cid } });
    assert.match(textOf(look), /masquée pour les joueurs|hidden from players/);
    const get = await mg.callTool({ name: 'srd_get', arguments: { kind: 'sort', id: 'fireball', campaign: P.cid } });
    assert.ok(!get.isError, textOf(get));
    assert.match(textOf(get), /Masquée pour les joueurs|Hidden from players/);
  } finally { await mg.close().catch(() => {}); }
});

test('ré-afficher : la fiche revient pour tous ; les fiches des personnages ne changent pas', async () => {
  const C = `/api/campaigns/${P.cid}/characters`;
  const ch = (await P.julien.post(C, { name: 'Pyra', options: { name: 'Pyra', class: 'wizard', level: 5 } })).body;
  await P.gm.put(HID('sort', 'shield'), { hidden: true });
  const after1 = (await P.julien.get(`${C}/${ch.id}`)).body;
  assert.equal(after1.name, 'Pyra', 'la fiche se lit toujours');
  const r = await P.gm.put(HID('sort', 'fireball'), { hidden: false });
  assert.deepEqual(r.body.hiddenRefs, { monstre: ['goblin-warrior'], sort: ['shield'] });
  assert.equal((await P.julien.get(R('/sort/fireball'))).status, 200);
  // ré-afficher une fiche qui n'est plus dans la version (ou jamais masquée) : sans erreur
  assert.equal((await P.gm.put(HID('sort', 'pas-un-sort'), { hidden: false })).status, 200);
  await P.gm.patch(`/api/campaigns/${P.cid}`, { settings: { hiddenRefs: {} } });
  assert.equal((await P.julien.get(R('/sort/shield'))).status, 200);
  assert.ok((await P.julien.get(R('/search?q=goblin%20warrior'))).body.items.some((h) => h.id === 'goblin-warrior'));
});

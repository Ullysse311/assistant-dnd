// Dés animés sur l'écran de table : seulement les jets publiés au groupe (jamais un jet privé ni un jet « au MJ »,
// filtrage côté serveur, temps réel compris), réglages du MJ (afficher, combat seulement, durée, taille), apparence
// des dés de chaque joueur (« Ma couleur » par défaut, réglage vérifié par le serveur).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { DICE_PALETTE } from '../../shared/dicelook.js';

let srv, P, B, tok, tobin;
const dice = (t = tok) => srv.client().get(`/api/display/${t}/dice`);
const roll = (c, body) => c.post(`${B}/dice`, body);
const setTv = (tvDice, c = P.gm) => c.patch(B, { settings: { tvDice } });

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', sheet: { name: 'Tobin' }, shareGroup: 'name' })).body.id;
  tok = (await P.gm.post(`${B}/display-tokens`, { label: 'TV' })).body.token;
});
after(async () => { await srv.close(); });

test('écran de table : jets publics seulement, jamais un jet privé ni « au MJ » (même du MJ), sans identifiant de compte', async () => {
  assert.equal((await roll(P.julien, { expr: '1d20', label: 'FUITE-PRIVE', visibility: 'private' })).status, 201);
  assert.equal((await roll(P.julien, { expr: '1d20', label: 'FUITE-AUMJ', visibility: 'gm' })).status, 201);
  assert.equal((await roll(P.gm, { expr: '1d20+7', label: 'FUITE-MJ-CACHE', visibility: 'gm', nature: 'attack' })).status, 201);
  const pub = (await roll(P.julien, { expr: '1d20+5', label: 'Stealth', visibility: 'group', characterId: tobin, adv: true, nature: 'skill' })).body;
  const gmPub = (await roll(P.gm, { expr: '2d6', label: 'Ogre', visibility: 'group', nature: 'damage' })).body;
  const pub2 = (await roll(P.julien, { expr: '1d8', label: 'Dague', visibility: 'group', nature: 'bogus' })).body;
  const r = await dice();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const raw = JSON.stringify(r.body);
  for (const m of ['FUITE-PRIVE', 'FUITE-AUMJ', 'FUITE-MJ-CACHE']) assert.ok(!raw.includes(m), `fuite : ${m}`);
  for (const id of [P.julien.user.id, P.gm.user.id, tobin]) assert.ok(!raw.includes(id), `identifiant de compte ou de personnage : ${id}`);
  assert.deepEqual(r.body.items.map((x) => x.id), [pub2.id, gmPub.id, pub.id], 'les plus récents d’abord');
  const [d, g, s] = r.body.items;
  assert.deepEqual(r.body.settings, { show: true, combatOnly: false, duration: 6, size: 'm' });
  // carte du joueur : personnage, nature, avantage avec le dé écarté, total, couleur des dés
  assert.equal(s.who.character, 'Tobin'); assert.equal(s.who.name, 'julien'); assert.equal(s.who.gm, false);
  assert.equal(s.nature, 'skill'); assert.equal(s.adv, true); assert.equal(s.dis, false);
  assert.equal(s.faces.length, 2); assert.equal(s.faces.filter((f) => f.x).length, 1);
  assert.equal(s.total, pub.result.total); assert.match(s.look.color, /^#[0-9a-f]{6}$/);
  assert.equal(d.nature, 'roll', 'nature inconnue ignorée (ni attaque ni dégâts)');
  assert.equal(d.who.key, s.who.key, 'repère opaque : les cartes d’un même joueur se suivent');
  assert.notEqual(g.who.key, s.who.key);
  // jet public du MJ : marqué MJ, dés du MJ (ciel étoilé par défaut)
  assert.equal(g.who.gm, true); assert.equal(g.who.character, null); assert.equal(g.nature, 'damage'); assert.equal(g.look.style, 'starry');
  // le jet renvoyé au lanceur porte la même apparence
  assert.deepEqual(pub.look, s.look);
  // jeton inconnu ou révoqué : rien
  assert.equal((await dice('x'.repeat(32))).status, 404);
});

test('temps réel : un jet privé ou « au MJ » n’est jamais annoncé à l’écran de table, un jet public l’est', async () => {
  const ctl = new AbortController();
  const res = await fetch(`${srv.base}/api/display/${tok}/events`, { signal: ctl.signal });
  const reader = res.body.getReader(); const got = [];
  const pump = (async () => { const dec = new TextDecoder(); try { for (;;) { const { value, done } = await reader.read(); if (done) break; got.push(dec.decode(value)); } } catch { /* coupé */ } })();
  await new Promise((r) => setTimeout(r, 60));
  await roll(P.julien, { expr: '1d20', visibility: 'private' });
  await roll(P.gm, { expr: '1d20', visibility: 'gm' });
  await roll(P.remy, { expr: '1d20', visibility: 'gm' });
  const pub = (await roll(P.remy, { expr: '1d6', visibility: 'group' })).body;
  await new Promise((r) => setTimeout(r, 120));
  ctl.abort(); await pump;
  const events = got.join('').split('\n').filter((l) => l.startsWith('data:') && l.includes('"dice"'));
  assert.equal(events.length, 1, events.join(' | '));
  assert.ok(events[0].includes(pub.id));
});

test('réglages du MJ : couper les dés, seulement pendant un combat, durée et taille vérifiées ; un joueur ne règle rien', async () => {
  assert.equal((await setTv({ show: false }, P.julien)).status, 403);
  // couper : aucun jet, même public
  assert.equal((await setTv({ show: false })).status, 200);
  await roll(P.julien, { expr: '1d6', label: 'coupé', visibility: 'group' });
  let r = (await dice()).body;
  assert.equal(r.settings.show, false); assert.deepEqual(r.items, []);
  // valeurs refusées (message traduit pour un MJ anglophone)
  await P.gm.patch('/api/me', { lang: 'en' });
  const bad1 = await setTv({ duration: 30 });
  assert.equal(bad1.status, 400); assert.match(bad1.body.error.message, /duration/i);
  const bad2 = await setTv({ size: 'xl' });
  assert.equal(bad2.status, 400); assert.match(bad2.body.error.message, /size/i);
  const bad3 = await P.gm.patch(B, { settings: { tvDice: 'oui' } });
  assert.equal(bad3.status, 400); assert.equal(bad3.body.error.message, 'Invalid dice settings for the table screen.');
  await P.gm.patch('/api/me', { lang: 'fr' });
  assert.equal((await P.gm.patch(B, { settings: { tvDice: [] } })).body.error.message, 'Réglages des dés de l’écran de table invalides.');
  // réglage complet enregistré tel quel (et lisible par les membres)
  assert.equal((await setTv({ show: true, combatOnly: false, duration: 10, size: 'l' })).status, 200);
  assert.deepEqual((await P.julien.get(B)).body.settings.tvDice, { show: true, combatOnly: false, duration: 10, size: 'l' });
  r = (await dice()).body;
  assert.equal(r.settings.duration, 10); assert.equal(r.settings.size, 'l');
  assert.ok(r.items.length > 0, 'les jets publics reviennent');
  // seulement pendant un combat : rien hors combat, puis seulement les jets lancés depuis le début du combat
  await setTv({ show: true, combatOnly: true });
  r = (await dice()).body;
  assert.equal(r.combat, false); assert.deepEqual(r.items, []);
  const c = (await P.gm.post(`${B}/combats`, { name: 'Embuscade', combatants: [{ name: 'Gobelin', init: 12, hp: 7 }] })).body;
  await new Promise((res) => setTimeout(res, 5));
  const inFight = (await roll(P.julien, { expr: '1d20+4', label: 'Attaque', visibility: 'group', nature: 'attack' })).body;
  await roll(P.gm, { expr: '1d20+4', label: 'FUITE-COMBAT', visibility: 'gm', nature: 'attack' });
  r = (await dice()).body;
  assert.equal(r.combat, true);
  assert.deepEqual(r.items.map((x) => x.id), [inFight.id], 'seulement le jet public du combat');
  await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'end' });
  assert.deepEqual((await dice()).body.items, [], 'combat fini : plus rien');
  await setTv({ show: true });
});

test('apparence des dés : couleurs par défaut distinctes, « Ma couleur » reprise, réglage nettoyé par le serveur', async () => {
  let items = (await P.julien.get(`${B}/dice/looks`)).body.items;
  assert.equal(items.length, 4, 'un par membre (MJ, joueurs, invité)');
  const colors = items.map((x) => x.look.color);
  assert.equal(new Set(colors).size, 4, `couleurs distinctes par défaut : ${colors}`);
  for (const x of items) assert.ok(DICE_PALETTE.some(([, h]) => h === x.look.color) && x.custom === false, JSON.stringify(x));
  assert.equal(items.find((x) => x.role === 'gm').look.style, 'starry', 'le MJ a ses propres dés par défaut');
  // « Ma couleur » (Profil) devient la couleur de ses dés ; personne d'autre ne l'a
  const green = '#3f7f35';
  await P.julien.patch('/api/me', { prefs: { color: green } });
  items = (await P.remy.get(`${B}/dice/looks`)).body.items;
  assert.equal(items.find((x) => x.userId === P.julien.user.id).look.color, green);
  assert.equal(items.filter((x) => x.look.color === green).length, 1);
  // réglage des dés : seulement des valeurs connues
  const me = await P.julien.patch('/api/me', { prefs: { diceLook: { color: '#B5473A', style: 'pearl', ink: 'gold', x: '<script>' } } });
  assert.equal(me.status, 200);
  assert.deepEqual((await P.julien.get('/api/me')).body.user.prefs.diceLook, { color: '#b5473a', style: 'pearl', ink: 'gold' });
  const jl = (await P.remy.get(`${B}/dice/looks`)).body.items.find((x) => x.userId === P.julien.user.id);
  assert.equal(jl.custom, true); assert.equal(jl.look.color, '#b5473a'); assert.equal(jl.look.style, 'pearl'); assert.equal(jl.look.inkHex, '#f4d35e');
  // l'écran de table et l'historique des jets montrent les mêmes dés
  const r = (await roll(P.julien, { expr: '1d20', visibility: 'group' })).body;
  assert.deepEqual(r.look, jl.look);
  assert.deepEqual((await dice()).body.items[0].look, jl.look);
  assert.deepEqual((await P.remy.get(`${B}/dice?limit=1`)).body.items[0].look, jl.look);
  // valeurs inconnues : rien n'est gardé ; « Ma couleur » invalide : effacée
  await P.julien.patch('/api/me', { prefs: { diceLook: { color: 'rouge', style: 'lave' }, color: 'javascript:x' } });
  const prefs = (await P.julien.get('/api/me')).body.user.prefs;
  assert.equal(prefs.diceLook, null); assert.equal(prefs.color, null);
  // un invité lit l'apparence des membres (rien de privé) mais ne lance pas
  assert.equal((await P.guest.get(`${B}/dice/looks`)).status, 200);
  assert.equal((await roll(P.guest, { expr: '1d20', visibility: 'group' })).status, 403);
});

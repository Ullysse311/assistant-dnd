// SRD 5.2.1 officiel en français (4.0, chantier srd-francais) côté serveur : un compte en français reçoit les textes
// français (item.vf) et la mention française de la licence ; un compte en anglais ne voit aucun changement. Recherche
// par nom officiel, par ancien nom (alias) et dans le texte français ; connecteur Claude (srd_get, srd_lookup).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';
import { connectAs, mcpClient, textOf } from './mcp-helpers.js';
import { RULESETS } from '../../shared/rulesets.js';
import * as search from '../../server/services/search.js';

let srv, cid, U, M;
before(async () => {
  srv = await startServer();
  const mj = await srv.userClient('meneur', { isAdmin: true });
  cid = (await mj.post('/api/campaigns', { name: 'Campagne bilingue' })).body.id;
  U = { mj };
  for (const [name, lang] of [['lyra', 'fr'], ['sam', 'en']]) {
    const inv = (await mj.post(`/api/campaigns/${cid}/invites`, { role: 'player' })).body;
    const c = srv.client();
    const r = await c.post(`/api/invites/${inv.token}/accept`, { username: name, password: 'motdepasse-solide', displayName: name, lang });
    assert.equal(r.status, 201, r.text);
    U[name] = c;
  }
  M = {};
  for (const name of ['lyra', 'sam']) M[name] = await mcpClient(srv.base, (await connectAs(srv, name)).tokens.access_token);
});
after(async () => { for (const c of Object.values(M || {})) await c.close().catch(() => {}); await srv.close(); });

const FR = RULESETS.srd52.attributionFr;
const EN = RULESETS.srd52.attribution;

test('API : fiche du SRD en français pour un compte français, inchangée pour un compte anglais', async () => {
  const fr = (await U.lyra.get('/api/srd/sort/fireball')).body;
  assert.equal(fr.item.n, 'Fireball', 'la fiche anglaise reste la référence du moteur');
  assert.equal(fr.item.fr, 'Boule de feu');
  assert.equal(fr.item.vf.n, 'Boule de feu');
  assert.match(fr.item.vf.d, /Une zébrure éblouissante/);
  assert.equal(fr.attribution, FR);
  const en = (await U.sam.get('/api/srd/sort/fireball')).body;
  assert.equal(en.item.vf, undefined, 'un joueur en anglais ne reçoit pas les textes français');
  assert.equal(en.attribution, EN);
  // monstre : sections en français, noms des capacités rangés dans l'ordre anglais
  const g = (await U.lyra.get('/api/srd/monstre/goblin-warrior')).body.item;
  assert.equal(g.vf.n, 'Combattant gobelin');
  assert.equal(g.vf.ac_[0][0], 'Cimeterre');
  assert.equal(g.ac_[0][0], 'Scimitar');
  // dons, bottes et poisons (srd-classes.json, par section)
  const don = (await U.lyra.get('/api/srd/don/grappler')).body.item;
  assert.equal(don.vf.n, 'Empoigneur');
  assert.match(don.vf.ty, /^Don général/);
  assert.equal((await U.sam.get('/api/srd/don/grappler')).body.item.vf, undefined);
  assert.equal((await U.lyra.get('/api/srd/maitrise/vex')).body.item.vf.n, 'Ouverture');
  assert.equal((await U.lyra.get('/api/srd/poison/spiders-sting')).body.item.vf.n, 'Dard de l’Araignée');
  // une autre version de règles n'a pas de version française
  const s51 = (await U.lyra.get('/api/srd/sort/fireball?ruleset=srd51')).body;
  assert.equal(s51.item.vf, undefined);
  assert.equal(s51.attribution, RULESETS.srd51.attribution);
});

test('recherche : nom officiel, ancien nom (alias) et texte français', async () => {
  const off = (await U.lyra.get(`/api/srd/search?q=${encodeURIComponent('métal brûlant')}`)).body.items;
  assert.equal(off[0]?.id, 'heat-metal');
  const alias = (await U.lyra.get(`/api/srd/search?q=${encodeURIComponent('chauffer le métal')}`)).body.items;
  assert.equal(alias[0]?.id, 'heat-metal', 'l’ancien nom français retrouve la fiche');
  assert.equal(alias[0]?.fr, 'Métal brûlant');
  assert.equal((await U.sam.get('/api/srd/search?q=heat%20metal')).body.items[0]?.id, 'heat-metal');
  // plein texte de la campagne : un mot du texte français officiel (absent du nom), extrait en français
  search.indexerRegles(srv.ctx, 'srd52', { force: true });
  const S = (c, q) => c.get(`/api/campaigns/${cid}/search?q=${encodeURIComponent(q)}`);
  const r = (await S(U.lyra, 'zébrure éblouissante')).body.regles;
  const h = r.find((x) => x.id === 'fireball');
  assert.ok(h, JSON.stringify(r.slice(0, 3)));
  assert.match(JSON.stringify(h.match), /zébrure/i, 'extrait du texte français');
  const ancien = (await S(U.lyra, 'gourdin magique')).body.regles;
  assert.ok(ancien.some((x) => x.id === 'shillelagh'), 'ancien nom de Crosse des druides');
  const e = (await S(U.sam, 'bright streak')).body.regles.find((x) => x.id === 'fireball');
  assert.ok(e, 'le texte anglais reste cherchable');
  assert.doesNotMatch(JSON.stringify(e.match), /zébrure/, 'extrait anglais pour un compte anglais');
});

test('connecteur Claude : srd_get et srd_lookup dans la langue du compte, mention de licence assortie', async () => {
  const fr = await M.lyra.callTool({ name: 'srd_get', arguments: { kind: 'sort', id: 'fireball' } });
  assert.ok(!fr.isError, textOf(fr));
  assert.match(textOf(fr), /Boule de feu/);
  assert.match(textOf(fr), /Une zébrure éblouissante/);
  assert.ok(textOf(fr).includes(FR));
  assert.ok(!textOf(fr).includes(EN));
  const en = await M.sam.callTool({ name: 'srd_get', arguments: { kind: 'sort', id: 'fireball' } });
  assert.match(textOf(en), /A bright streak/);
  assert.doesNotMatch(textOf(en), /zébrure/);
  assert.ok(textOf(en).includes(EN));
  const lk = await M.lyra.callTool({ name: 'srd_lookup', arguments: { q: 'gourdin magique' } });
  assert.ok(lk.structuredContent.items.some((h) => h.id === 'shillelagh'), textOf(lk));
  assert.equal(lk.structuredContent.attribution, FR);
  const lkEn = await M.sam.callTool({ name: 'srd_lookup', arguments: { q: 'shillelagh' } });
  assert.equal(lkEn.structuredContent.attribution, EN);
  const don = textOf(await M.lyra.callTool({ name: 'srd_get', arguments: { kind: 'don', id: 'grappler' } }));
  assert.match(don, /Don général \(prérequis/);
  assert.match(don, /Vous recevez les bénéfices suivants/);
  // monstre : statistiques cachées par défaut (type en français, sans l'alignement), puis bloc complet en français
  const cache = textOf(await M.lyra.callTool({ name: 'srd_get', arguments: { kind: 'monstre', id: 'goblin-warrior' } }));
  assert.match(cache, /^# Goblin Warrior \(Combattant gobelin\)\nFée \(Gobelinoïde\) de taille P\n/);
  assert.doesNotMatch(cache, /Cimeterre|Chaotique/);
  await U.mj.patch(`/api/campaigns/${cid}`, { settings: { srdStats: 'always' } });
  const g = textOf(await M.lyra.callTool({ name: 'srd_get', arguments: { kind: 'monstre', id: 'goblin-warrior' } }));
  assert.match(g, /Combattant gobelin/);
  assert.match(g, /Cimeterre/);
});

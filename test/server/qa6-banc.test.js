// Garde-fous du banc du connecteur (Forge, couche QA6) qui tournent avec `npm test`, sans monde ni navigateur :
// chaque outil offert par le serveur a son cas dans le banc ; un outil sans cas fait échouer la matrice ; les
// vérifications reconnaissent un texte de membre hors balises, une fuite de français, un refus, un affichage cassé.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { connectAs, mcpClient } from './mcp-helpers.js';
import { CAS, verdictAttendu, MEMBRES, MJ } from '../forge/lib/mcp-cas.mjs';
import { lancerMatrice } from '../forge/lib/mcp-matrice.mjs';
import { verdictOutil, verdictRest, marqueursHorsBalises, formeGenerale, francaisDansAnglais } from '../forge/lib/mcp-verifs.mjs';
import { problemesAffichage, outilsAvecAffichage } from '../forge/lib/mcp-apps.mjs';
import { couche } from '../forge/couches/qa6-connecteur.mjs';

let srv;
after(async () => { await srv?.close(); });

test('chaque outil du connecteur a au moins un cas dans le banc, et chaque cas vise un outil qui existe', async () => {
  srv = await startServer();
  await party(srv);
  const { tokens } = await connectAs(srv, 'julien');
  const c = await mcpClient(srv.base, tokens.access_token);
  const { tools } = await c.listTools();
  await c.close();
  const avecCas = new Set(CAS.map((x) => x.outil));
  const sansCas = tools.map((t) => t.name).filter((n) => !avecCas.has(n));
  assert.deepEqual(sansCas, [], `ajoute un cas dans test/forge/lib/mcp-cas.mjs pour : ${sansCas.join(', ')}`);
  const noms = new Set(tools.map((t) => t.name));
  assert.deepEqual([...avecCas].filter((n) => !noms.has(n)), []);
});

test('matrice : un outil sans cas est un problème bloquant (et un cas sans outil aussi)', async () => {
  const r = await lancerMatrice({ mondes: [], outils: [{ name: 'outil_fantome' }, { name: 'whoami' }] });
  assert.equal(r.chiffres.outilsSansCas, 1);
  assert.ok(r.problemes.some((p) => /outil_fantome sans cas/.test(p.message) && p.ou === 'outil:outil_fantome'));
  assert.ok(r.chiffres.casSansOutil > 50, 'les cas des outils absents de la liste sont signalés');
});

test('verdict attendu : archivée → écritures refusées, lectures gardées ; module éteint → outils du module refusés', () => {
  const lecture = { outil: 'list_entries', attendu: MEMBRES };
  const ecriture = { outil: 'create_entry', attendu: MEMBRES };
  assert.equal(verdictAttendu(lecture, 'archivee', 'invite', { lectureSeule: true }), 'ok');
  assert.equal(verdictAttendu(ecriture, 'archivee', 'joueur', { lectureSeule: false }), 'refus');
  assert.equal(verdictAttendu(ecriture, 'active', 'admin', { lectureSeule: false }), 'refus');
  assert.equal(verdictAttendu({ outil: 'list_shops', attendu: MEMBRES }, 'eteinte', 'joueur', { lectureSeule: true }), 'refus');
  assert.equal(verdictAttendu({ outil: 'whoami', attendu: MEMBRES, global: true }, 'archivee', 'joueur', { lectureSeule: false }), 'ok');
  assert.equal(verdictAttendu({ outil: 'award_xp', attendu: MJ, etats: { eteinte: { mj: 'invalide' } } }, 'eteinte', 'mj', { lectureSeule: false }), 'invalide');
});

test('vérifications : verdicts, texte des membres hors balises, forme, français dans une sortie anglaise', () => {
  const err = (text) => ({ isError: true, content: [{ type: 'text', text }] });
  assert.deepEqual(verdictOutil({ content: [{ type: 'text', text: 'ok' }] }), { verdict: 'ok', code: null });
  assert.deepEqual(verdictOutil(err('Erreur (forbidden) : non.')), { verdict: 'refus', code: 'forbidden' });
  assert.deepEqual(verdictOutil(err('Error (bad_request): no.')), { verdict: 'invalide', code: 'bad_request' });
  assert.equal(verdictOutil({ exception: { code: -32603 } }).verdict, 'panne');
  assert.equal(verdictRest({ status: 404, body: {} }).verdict, 'refus');
  assert.equal(verdictRest({ status: 500, body: {} }).verdict, 'panne');
  assert.equal(verdictRest({ status: 409, body: { error: { code: 'conflict' } } }).verdict, 'invalide');
  const h = marqueursHorsBalises('# zqt1\n<member_content author="A">zqm2 zqt3</member_content> puis zqm4');
  assert.deepEqual(h, { textes: ['zqm4'], titres: ['zqt1'] });
  // 4.3 : un identifiant tiré au hasard qui contient « zqm66 » (…/entries/Bi5zqm66tm9e) n'est pas un texte de membre
  assert.deepEqual(marqueursHorsBalises('grimoire://campaigns/x/entries/Bi5zqm66tm9e (zqm7) zqt12tm9e'), { textes: ['zqm7'], titres: [] });
  assert.deepEqual(formeGenerale({ content: [{ type: 'text', text: 'PV : undefined' }] }).length, 1);
  assert.deepEqual(formeGenerale({ content: [{ type: 'text', text: '<member_content>undefined</member_content> ok' }], structuredContent: {} }), []);
  assert.ok(francaisDansAnglais('Hit points: 12. Le personnage est blessé').length > 0);
  assert.deepEqual(francaisDansAnglais('Hit points: 12, armour class 15.'), []);
});

test('MCP Apps : outils qui annoncent un affichage, problèmes d’un rendu observé', () => {
  assert.deepEqual(outilsAvecAffichage([{ name: 'a' }, { name: 'b', _meta: { ui: { resourceUri: 'ui://g/b' } } }]), [{ name: 'b', uri: 'ui://g/b' }]);
  const bon = { initialise: true, erreurs: [], violations: [], texte: 'Hit points 12' };
  assert.deepEqual(problemesAffichage(bon, { lang: 'en' }), []);
  const mauvais = { initialise: false, erreurs: ['boum'], violations: ['connect-src https://example.com'], texte: 'Les points de vie' };
  assert.equal(problemesAffichage(mauvais, { lang: 'en' }).length, 4);
  assert.equal(couche.code, 'QA6');
  assert.deepEqual(couche.niveaux, ['chantier', 'version', 'nuit']);
});

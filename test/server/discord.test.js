// Annonces vers Discord (3.2, lot 10, BK9) : texte exact (échappement, mentions, longueur), droits, confirmation
// obligatoire, texte recomposé à l'envoi, coupé en essai, et envoi vers un FAUX webhook local (jamais le vrai Discord).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startServer, party } from './helpers.js';
import { loadConfig } from '../../server/config.js';
import { discordText, neutralize, escapeInline, toDiscord, DISCORD_MAX, variantsOf } from '../../shared/discord.js';

const URL_OK = 'https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz_0123456789-ABCD';

// faux webhook Discord local : garde ce qu'il reçoit, répond 204 comme Discord
let faux, fauxUrl;
const recus = [];
let statutFaux = 204;
let srv, P, essai, PE;
before(async () => {
  faux = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => { b += c; });
    req.on('end', () => { recus.push({ url: req.url, method: req.method, type: req.headers['content-type'], body: JSON.parse(b || '{}') }); res.statusCode = statutFaux; res.end(); });
  });
  await new Promise((r) => faux.listen(0, '127.0.0.1', r));
  fauxUrl = `http://127.0.0.1:${faux.address().port}/api/webhooks/42/faux-jeton`;
  srv = await startServer({ GRIMOIRE_TEST_DISCORD: '1' });
  P = await party(srv);
  essai = await startServer({ GRIMOIRE_ESSAI: '1', GRIMOIRE_TEST_DISCORD: '1' });
  PE = await party(essai);
});
after(async () => { await srv.close(); await essai.close(); await new Promise((r) => faux.close(r)); });
const B = () => `/api/campaigns/${P.cid}`;

// ------------------------------------------------------------ texte exact (module pur)
test('texte : soirée planifiée en français et en anglais, titre échappé, mentions neutralisées', () => {
  const src = { event: 'session_planned', title: 'La *crypte* [piège](https://x.example) @everyone', date: '2026-12-12', time: '20:30', url: 'https://grimoire.example/#/c/c1/wiki/s1', campaign: 'Campagne' };
  const fr = discordText(src, { lang: 'fr' }).text;
  assert.equal(fr, '**Prochaine session · Campagne : La \\*crypte\\* \\[piège\\](https://x.example) @\u200beveryone**\nLe samedi 12 décembre 2026 à 20:30.\nSur le Grimoire : <https://grimoire.example/#/c/c1/wiki/s1>');
  const en = discordText({ ...src, title: 'Session 4', time: null }, { lang: 'en' }).text;
  assert.equal(en, '**Next session · Campagne: Session 4**\nOn Saturday, 12 December 2026.\nOn the Grimoire: <https://grimoire.example/#/c/c1/wiki/s1>');
  assert.match(discordText({ ...src, date: null }, { lang: 'fr' }).text, /Date à fixer\./);
});

test('texte : résumé (liens internes réduits, variantes bilingues, titres), mentions jamais actives', () => {
  const body = '# Ce soir\n\n- [[entry:abcdefabcdef|Le passeur]] a parlé à <@123> et @here\n- Voir [la carte](entry:abcdefabcdef)\n#### Détail\n\n---\n\n# Tonight\n\nEnglish part';
  assert.deepEqual(variantsOf(body), ['all', 'first', 'second']);
  assert.deepEqual(variantsOf('sans séparateur'), ['all']);
  const first = discordText({ event: 'recap_published', title: 'Soirée 3', body, url: 'https://g.example/x' }, { variant: 'first' }).text;
  assert.equal(first, '**Résumé de la session : Soirée 3**\n\n# Ce soir\n\n- Le passeur a parlé à <@\u200b123> et @\u200bhere\n- Voir la carte\n**Détail**\n\nSur le Grimoire : <https://g.example/x>');
  const second = discordText({ event: 'recap_published', title: 'Soirée 3', body, url: 'https://g.example/x' }, { variant: 'second', lang: 'en' }).text;
  assert.equal(second, '**Session summary: Soirée 3**\n\n# Tonight\n\nEnglish part\n\nOn the Grimoire: <https://g.example/x>');
  // neutralisation idempotente, sur toutes les formes de mention
  for (const m of ['@everyone', '@HERE', '<@1>', '<@!1>', '<@&9>', '<#5>', '</commande:1>']) {
    const n = neutralize(m);
    assert.notEqual(n, m, m);
    assert.equal(neutralize(n), n, `idempotent : ${m}`);
  }
  assert.equal(escapeInline('a_b ~c~ `d` |e| \\f'), 'a\\_b \\~c\\~ \\`d\\` \\|e\\| \\\\f');
  assert.equal(toDiscord('a\u0000b‮c'), 'abc', 'caractères de contrôle et de sens d’écriture retirés');
});

test('texte : 2000 caractères au plus, coupé proprement avec le lien, emoji jamais coupé en deux', () => {
  const long = discordText({ event: 'recap_published', title: 'Longue', body: 'mot '.repeat(900), url: 'https://g.example/x' });
  assert.equal(long.clipped, true);
  assert.ok(long.text.length <= DISCORD_MAX, String(long.text.length));
  assert.match(long.text, /…\n\nSuite : <https:\/\/g\.example\/x>$/);
  const emo = discordText({ event: 'recap_published', title: 'E', body: '🐉'.repeat(1200), url: 'https://g.example/x' });
  assert.ok(emo.text.length <= DISCORD_MAX);
  assert.doesNotMatch(emo.text, /[\ud800-\udbff](?![\udc00-\udfff])/, 'pas de moitié d’emoji');
  const court = discordText({ event: 'recap_published', title: 'C', body: 'Court.', url: 'https://g.example/x' });
  assert.equal(court.clipped, false);
});

// ------------------------------------------------------------ webhook réglé par le MJ
test('webhook : adresse Discord https seulement ; faux webhook local seulement en test, jamais en production', async () => {
  assert.equal((await P.julien.put(`${B()}/secrets/discord_webhook`, { value: URL_OK })).status, 403, 'réservé au MJ');
  const bad = await P.gm.put(`${B()}/secrets/discord_webhook`, { value: 'http://discord.com/api/webhooks/1/abc' });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.message, 'Adresse de webhook Discord invalide (https://discord.com/api/webhooks/…).');
  assert.equal((await P.gm.put(`${B()}/secrets/discord_webhook`, { value: 'https://evil.example/api/webhooks/123456/abcdefghijklmnopqrstuv' })).status, 400);
  const ok = await P.gm.put(`${B()}/secrets/discord_webhook`, { value: URL_OK });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.hint, '…ABCD', 'seulement les 4 derniers caractères');
  assert.equal((await P.gm.get(`${B()}/secrets`)).body.discord_webhook.set, true);
  // faux webhook local : accepté ici (GRIMOIRE_TEST_DISCORD=1), refusé sans, et ignoré en production
  assert.equal((await P.gm.put(`${B()}/secrets/discord_webhook`, { value: fauxUrl })).status, 200);
  assert.equal(loadConfig({ DATA_DIR: '/tmp/x', GRIMOIRE_TEST_DISCORD: '1' }).testDiscord, true);
  assert.equal(loadConfig({ DATA_DIR: '/tmp/x', GRIMOIRE_TEST_DISCORD: '1', NODE_ENV: 'production' }).testDiscord, false);
  assert.equal(loadConfig({ DATA_DIR: '/tmp/x' }).testDiscord, false);
  const sans = await startServer();
  try {
    const PS = await party(sans);
    assert.equal((await PS.gm.put(`/api/campaigns/${PS.cid}/secrets/discord_webhook`, { value: fauxUrl })).status, 400, 'pas de webhook local hors test');
  } finally { await sans.close(); }
});

// ------------------------------------------------------------ aperçu, droits, envoi
let planned, ended, prive;
test('aperçu : texte exact pour le MJ et l’auteur ; jamais un invité, un autre joueur, ni une soirée non publiée', async () => {
  planned = (await P.gm.post(`${B()}/entries`, { type: 'session', title: 'Soirée 5', visibility: 'group', data: { status: 'planned', date: '2026-12-19', time: '20:00' } })).body;
  ended = (await P.julien.post(`${B()}/entries`, { type: 'session', title: 'Soirée 4', visibility: 'group', body: 'Le groupe a traversé le gué. @everyone', data: { status: 'ended' } })).body;
  prive = (await P.gm.post(`${B()}/entries`, { type: 'session', title: 'Soirée secrète', visibility: 'gm', data: { status: 'planned', date: '2026-12-26' } })).body;
  assert.ok(planned.id && ended.id && prive.id);
  const st = await P.julien.get(`${B()}/discord`);
  assert.deepEqual(st.body, { configured: true });
  const p = await P.gm.get(`${B()}/discord/preview?event=session_planned&id=${planned.id}`);
  assert.equal(p.status, 200, p.text);
  assert.equal(p.body.text, `**Prochaine session · Mages de Toulouse : Soirée 5**\nLe samedi 19 décembre 2026 à 20:00.\nSur le Grimoire : <${srv.base}/#/c/${P.cid}/wiki/${planned.id}>`);
  assert.equal(p.body.chars, p.body.text.length);
  assert.equal(p.body.postedAt, null);
  const r = await P.julien.get(`${B()}/discord/preview?event=recap_published&id=${ended.id}&lang=en`);
  assert.equal(r.status, 200, r.text);
  assert.match(r.body.text, /^\*\*Session summary · Mages de Toulouse: Soirée 4\*\*\n\nLe groupe a traversé le gué\. @\u200beveryone/);
  assert.equal((await P.guest.get(`${B()}/discord/preview?event=session_planned&id=${planned.id}`)).status, 403, 'invité');
  assert.equal((await P.remy.get(`${B()}/discord/preview?event=session_planned&id=${planned.id}`)).status, 403, 'autre joueur');
  const np = await P.gm.get(`${B()}/discord/preview?event=session_planned&id=${prive.id}`);
  assert.equal(np.status, 409);
  assert.equal(np.body.error.code, 'not_published');
  assert.equal((await P.remy.get(`${B()}/discord/preview?event=session_planned&id=${prive.id}`)).status, 404, 'illisible : introuvable');
  const ws = await P.gm.get(`${B()}/discord/preview?event=recap_published&id=${planned.id}`);
  assert.equal(ws.body.error.code, 'wrong_state');
  assert.equal((await P.gm.get(`${B()}/discord/preview?event=nimporte&id=${planned.id}`)).status, 400);
});

test('envoi : confirmation obligatoire, texte identique à l’aperçu, mentions coupées, vers le faux webhook local', async () => {
  const p = (await P.gm.get(`${B()}/discord/preview?event=session_planned&id=${planned.id}`)).body;
  const corps = { event: 'session_planned', id: planned.id, text: p.text };
  const sans = await P.gm.post(`${B()}/discord`, corps);
  assert.equal(sans.status, 400);
  assert.equal(sans.body.error.code, 'confirm_required');
  assert.equal((await P.guest.post(`${B()}/discord`, { ...corps, confirm: true })).status, 403);
  const autre = await P.gm.post(`${B()}/discord`, { ...corps, text: 'Autre texte @everyone', confirm: true });
  assert.equal(autre.status, 409, 'un texte qui n’est pas celui composé par le serveur ne part pas');
  assert.equal(autre.body.error.code, 'discord_changed');
  assert.equal(recus.length, 0, 'rien n’est parti');
  const ok = await P.gm.post(`${B()}/discord`, { ...corps, confirm: true });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(recus.length, 1);
  assert.equal(recus[0].method, 'POST');
  assert.equal(recus[0].url, '/api/webhooks/42/faux-jeton');
  assert.equal(recus[0].type, 'application/json');
  assert.deepEqual(recus[0].body, { content: p.text, allowed_mentions: { parse: [] } }, 'exactement le texte montré, aucune mention');
  assert.ok((await P.gm.get(`${B()}/discord/preview?event=session_planned&id=${planned.id}`)).body.postedAt, 'déjà annoncée : la confirmation le dira');
  // la soirée change après l'aperçu : refus, avec le nouveau texte
  await P.gm.patch(`${B()}/entries/${planned.id}`, { title: 'Soirée 5 (déplacée)' });
  const chg = await P.gm.post(`${B()}/discord`, { ...corps, confirm: true });
  assert.equal(chg.status, 409);
  assert.match(chg.body.error.current, /Soirée 5 \(déplacée\)/);
  // Discord refuse : 502, sans rien noter
  statutFaux = 400;
  const p2 = (await P.julien.get(`${B()}/discord/preview?event=recap_published&id=${ended.id}`)).body;
  const ko = await P.julien.post(`${B()}/discord`, { event: 'recap_published', id: ended.id, text: p2.text, confirm: true });
  assert.equal(ko.status, 502);
  assert.equal(ko.body.error.message, 'Discord a refusé le message (400).');
  statutFaux = 204;
  assert.equal((await P.julien.post(`${B()}/discord`, { event: 'recap_published', id: ended.id, text: p2.text, confirm: true })).status, 200);
  assert.equal(recus.at(-1).body.content, p2.text);
  const act = (await P.gm.get(`${B()}/activity`)).body;
  assert.ok((act.items || []).some((a) => a.verb === 'discord_posted'), 'trace dans le fil d’activité');
});

test('module éteint ou webhook absent : rien ne part', async () => {
  await P.gm.del(`${B()}/secrets/discord_webhook`);
  assert.deepEqual((await P.gm.get(`${B()}/discord`)).body, { configured: false });
  const p = (await P.gm.get(`${B()}/discord/preview?event=session_planned&id=${(await P.gm.post(`${B()}/entries`, { type: 'session', title: 'Soirée 6', visibility: 'group', data: { status: 'planned' } })).body.id}`)).body;
  assert.equal(p.configured, false);
  const r = await P.gm.post(`${B()}/discord`, { event: 'session_planned', id: p.id, text: p.text, confirm: true });
  assert.equal(r.status, 412);
  assert.equal(r.body.error.code, 'discord_unconfigured');
  await P.gm.patch(B(), { settings: { modules: { off: ['discord'] } } });
  assert.deepEqual((await P.gm.get(`${B()}/discord`)).body, { configured: false, off: true });
  const off = await P.gm.get(`${B()}/discord/preview?event=session_planned&id=${p.id}`);
  assert.equal(off.status, 403);
  assert.equal(off.body.error.code, 'module_off');
  await P.gm.patch(B(), { settings: { modules: { off: [] } } });
});

test('essai : refusé avec un message clair (FR et EN), webhook jamais appelé', async () => {
  const E = `/api/campaigns/${PE.cid}`;
  const avant = recus.length;
  assert.equal((await PE.gm.put(`${E}/secrets/discord_webhook`, { value: fauxUrl })).status, 200);
  const s = (await PE.gm.post(`${E}/entries`, { type: 'session', title: 'Essai', visibility: 'group', data: { status: 'planned', date: '2026-12-19' } })).body;
  const p = (await PE.gm.get(`${E}/discord/preview?event=session_planned&id=${s.id}`)).body;
  const fr = await PE.gm.post(`${E}/discord`, { event: 'session_planned', id: s.id, lang: p.lang, text: p.text, confirm: true }, { 'accept-language': 'fr' });
  assert.equal(fr.status, 409);
  assert.equal(fr.body.error.code, 'essai');
  assert.equal(fr.body.error.message, 'Environnement d’essai : rien n’est envoyé sur Discord.');
  await PE.gm.patch('/api/me', { lang: 'en' });
  const en = await PE.gm.post(`${E}/discord`, { event: 'session_planned', id: s.id, lang: p.lang, text: p.text, confirm: true });
  assert.equal(en.body.error.message, 'Trial environment: nothing is sent to Discord.');
  assert.equal(recus.length, avant, 'webhook jamais appelé en essai');
});

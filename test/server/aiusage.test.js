// Suivi de l'IA dans l'appli et de son coût estimé (2.8, lot 7, A9) : journal, vues, prix, plafonds
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { record } from '../../server/services/aiusage.js';

let srv, P, B;
const calls = [];
const USAGE = { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 2000, cache_creation_input_tokens: 0 };
before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  // Rémy devient MJ (sans être administrateur) ; Noah reste MJ et administrateur
  await P.gm.patch(`${B}/members/${P.remy.user.id}`, { role: 'gm' });
  srv.ctx.config.anthropicKey = 'sk-ant-api03-SERVEURKEY000000000000';
  srv.ctx.aiFactory = () => ({
    messages: {
      create: async (p) => { calls.push(p); return { content: [{ type: 'text', text: 'Réponse' }], model: p.model, usage: USAGE, stop_reason: 'end_turn' }; },
      stream: (p) => { calls.push(p); const h = {}; return { on: (ev, fn) => { h[ev] = fn; }, finalMessage: async () => { h.text?.('Bon'); h.text?.('jour'); return { model: p.model, usage: USAGE, stop_reason: 'end_turn' }; }, controller: new AbortController() }; },
    },
  });
});
after(async () => { delete srv.ctx.aiFactory; await srv.close(); });

const ask = (c, input = 'Bonjour') => c.post(`${B}/ai`, { mode: 'ask', input });
const rows = () => srv.ctx.db.prepare('SELECT * FROM ai_calls ORDER BY id').all();

test('chaque appel laisse une ligne : membre, campagne, modèle, jetons, clé qui a payé (jamais la clé)', async () => {
  const r = await ask(P.julien);
  assert.equal(r.status, 200, r.text);
  const s = await fetch(`${srv.base}${B}/ai?stream=1`, { method: 'POST', headers: { cookie: P.julien.cookie, 'x-grimoire': '1', 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'ask', input: 'Salut' }) });
  assert.match(await s.text(), /event: done/);
  // la clé personnelle de Julien : comptée pour lui seul
  assert.equal((await P.julien.put('/api/me/secrets/anthropic', { value: 'sk-ant-api03-JULIENKEY0000000000000' })).status, 200);
  assert.equal((await ask(P.julien)).status, 200);
  const l = rows();
  assert.equal(l.length, 3);
  assert.deepEqual(l.map((x) => x.key_source), ['server', 'server', 'user']);
  assert.ok(l.every((x) => x.user_id === P.julien.user.id && x.campaign_id === P.cid && x.model === srv.ctx.config.aiModel && x.mode === 'ask'));
  assert.deepEqual([l[0].input_tokens, l[0].output_tokens, l[0].cache_read_tokens, l[0].cache_write_tokens], [1000, 500, 2000, 0]);
  const raw = JSON.stringify(l);
  assert.ok(!raw.includes('sk-ant') && !raw.includes('Bonjour') && !raw.includes('Réponse'), 'ni clé, ni question, ni réponse');
  assert.equal((await P.julien.get(`${B}/ai`)).body.source, 'user');
});

test('vues : le membre voit tout ce qu’il a consommé, le MJ la campagne (clés partagées), l’administrateur le serveur', async () => {
  const me = (await P.julien.get('/api/me/ai-usage')).body;
  assert.equal(me.currency, 'USD');
  assert.equal(me.months[0].calls, 3);
  assert.equal(me.months[0].own.calls, 1);
  assert.equal(me.months[0].shared.calls, 2);
  // coût estimé : Sonnet 5.5 par défaut (2 $ / 10 $ le million de jetons) : 0,002 + 0,005 + lecture du cache 0,0004
  assert.equal(me.months[0].own.usd, 0.0074);
  assert.equal(me.campaigns[0].name, 'Mages de Toulouse');
  // MJ : par membre et par mois, sans la clé personnelle de Julien
  const v = (await P.remy.get(`${B}/ai-usage`)).body;
  assert.equal(v.current.calls, 2);
  assert.equal(v.paidBy, 'server');
  const j = v.members.find((m) => m.userId === P.julien.user.id);
  assert.equal(j.total.calls, 2);
  assert.equal(j.months[v.month].calls, 2);
  assert.equal(j.name, 'julien');
  // joueur : pas la vue de la campagne
  assert.equal((await P.julien.get(`${B}/ai-usage`)).status, 403);
  assert.equal((await P.guest.get('/api/admin/ai-usage')).status, 403);
  // administrateur : le serveur, et une campagne même sans en être membre
  const a = (await P.gm.get('/api/admin/ai-usage')).body;
  assert.equal(a.months[0].calls, 2);
  assert.equal(a.months[0].server.calls, 2);
  assert.equal(a.campaigns[0].id, P.cid);
  assert.equal(a.campaigns[0].current.calls, 2);
  assert.equal((await P.gm.get(`/api/admin/campaigns/${P.cid}/ai-usage`)).body.current.calls, 2);
  assert.equal((await P.remy.get(`/api/admin/campaigns/${P.cid}/ai-usage`)).status, 403);
  assert.equal((await P.gm.get('/api/admin/campaigns/inconnue000/ai-usage')).status, 404);
});

test('table des prix : estimations par défaut, réglage de l’administrateur journalisé, validation', async () => {
  const p = (await P.gm.get('/api/admin/ai-prices')).body;
  const sonnet = p.items.find((x) => x.model === srv.ctx.config.aiModel);
  assert.ok(sonnet.configured && sonnet.seen && !sonnet.custom);
  assert.equal(sonnet.input, 2);
  assert.ok(p.asOf);
  const url = `/api/admin/ai-prices/${srv.ctx.config.aiModel}`;
  assert.equal((await P.remy.put(url, { input: 4, output: 20, confirm: true })).status, 403);
  assert.equal((await P.gm.put(url, { input: 4, output: 20 })).status, 400, 'confirmation requise');
  const bad = await P.gm.put(url, { input: -1, output: 20, confirm: true });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.message, 'Champ « prix d’entrée » : nombre entre 0 et 1000 attendu.');
  assert.equal((await P.gm.put('/api/admin/ai-prices/%20x', { input: 1, output: 2, confirm: true })).status, 400);
  const ok = (await P.gm.put(url, { input: '4', output: 20, confirm: true })).body;
  const s2 = ok.items.find((x) => x.model === srv.ctx.config.aiModel);
  assert.deepEqual([s2.input, s2.output, s2.custom, s2.defaultInput], [4, 20, true, 2]);
  // les estimations suivent la table en vigueur
  assert.equal((await P.julien.get('/api/me/ai-usage')).body.months[0].own.usd, 0.0148);
  const audit = (await P.gm.get('/api/admin/audit')).body.items.find((x) => x.action === 'ai_price');
  assert.ok(audit, 'geste journalisé');
  assert.equal(audit.detail.after.input, 4);
  assert.equal((await P.gm.post(`${url}/reset`, { confirm: true })).body.items.find((x) => x.model === srv.ctx.config.aiModel).custom, false);
  await P.gm.put(url, { input: 4, output: 20, confirm: true });
});

test('plafond mensuel du MJ (requêtes), puis de l’administrateur (coût estimé) : 429 clair, la clé personnelle passe', async () => {
  assert.equal((await P.julien.put(`${B}/ai-cap`, { calls: 1 })).status, 403, 'joueur : non');
  const c = await P.remy.put(`${B}/ai-cap`, { calls: 2 });
  assert.equal(c.status, 200, c.text);
  assert.equal(c.body.caps.gmCalls, 2);
  assert.equal((await P.remy.put(`${B}/ai-cap`, { calls: -3 })).status, 400);
  // Julien a sa clé : jamais compté ni bloqué
  assert.equal((await ask(P.julien)).status, 200);
  await P.julien.del('/api/me/secrets/anthropic');
  const r = await ask(P.julien);
  assert.equal(r.status, 429);
  assert.equal(r.body.error.code, 'quota_ai');
  assert.equal(r.body.error.message, 'Plafond mensuel d’IA de la campagne atteint : 2 requêtes sur 2 ce mois-ci. Réessaie le mois prochain, ajoute ta propre clé Anthropic ou demande au MJ.');
  await P.julien.patch('/api/me', { lang: 'en' });
  assert.equal((await ask(P.julien)).body.error.message, 'Campaign monthly AI cap reached: 2 requests out of 2 this month. Try again next month, add your own Anthropic key or ask the GM.');
  // plafond de l'administrateur en coût (centièmes de dollar) ; le plafond du MJ est retiré
  assert.equal((await P.remy.put(`${B}/ai-cap`, { calls: null, costCents: null })).body.caps.gmCalls, null);
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM ai_caps').get().n, 0);
  const q = await P.gm.post(`/api/admin/campaigns/${P.cid}/quota`, { aiCostCents: 2, confirm: true });
  assert.equal(q.status, 200, q.text);
  assert.equal(q.body.ai.costCents, 2);
  const e = await ask(P.julien);
  assert.equal(e.body.error.code, 'quota_ai_cost');
  assert.equal(e.body.error.message, 'Campaign monthly AI cap reached: about $0.03 out of $0.02 this month (estimated cost). Try again next month, add your own Anthropic key or ask the administrator.');
  await P.julien.patch('/api/me', { lang: 'fr' });
  assert.match((await ask(P.julien)).body.error.message, /^Plafond mensuel d’IA de la campagne atteint : environ 0,03 \$ sur 0,02 \$ ce mois-ci \(coût estimé\)\./);
  // plafond à zéro : IA partagée fermée
  await P.gm.post(`/api/admin/campaigns/${P.cid}/quota`, { aiCostCents: 0, confirm: true });
  assert.equal((await ask(P.julien)).body.error.message, 'L’IA payée par la campagne ou le serveur est fermée ce mois-ci : ajoute ta propre clé Anthropic dans tes réglages.');
  const v = (await P.remy.get(`${B}/ai-usage`)).body;
  assert.equal(v.caps.adminCents, 0);
  assert.equal(v.caps.costCap, 0);
  // quotas envoyés sans le plafond de coût (ancien client) : il reste tel quel
  const kept = await P.gm.post(`/api/admin/campaigns/${P.cid}/quota`, { storageMb: 500, confirm: true });
  assert.equal(kept.body.ai.costCents, 0);
  await P.gm.post(`/api/admin/campaigns/${P.cid}/quota`, { aiCostCents: null, confirm: true });
  assert.equal((await ask(P.julien)).status, 200);
});

test('journal : 13 mois gardés, appel sans campagne ignoré, jamais d’erreur', () => {
  const ctx = srv.ctx;
  ctx.db.prepare("INSERT INTO ai_calls (campaign_id, user_id, day, model, key_source, created_at) VALUES (?, ?, '2020-01-05', 'x', 'server', '2020-01-05')").run(P.cid, P.julien.user.id);
  assert.equal(record(ctx, { campaignId: P.cid, userId: P.julien.user.id }, { source: 'campaign', model: 'claude-haiku-5-5', usage: {} }), true);
  assert.equal(ctx.db.prepare("SELECT COUNT(*) n FROM ai_calls WHERE day < '2021-01-01'").get().n, 0, 'vieilles lignes effacées');
  assert.equal(record(ctx, { userId: 'x' }, { source: 'server', model: 'm', usage: {} }), false);
  assert.equal(record(ctx, { campaignId: P.cid }, { source: 'autre', model: 'm', usage: {} }), false);
});

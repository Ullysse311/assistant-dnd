// Journal de toutes les versions dans l'aide (2.10) : GET /api/help/changelog — réservé aux comptes connectés, pages
// (before, limit), une version entière (version=), recherche (q=), rôles du compte pour le filtre « Ce qui me
// concerne », langue (une version absente du journal anglais est prise du français), cache comme l'index de l'aide.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { startServer, party } from './helpers.js';

let srv, P, gm2;
before(async () => {
  srv = await startServer(); P = await party(srv); // noah : MJ et administrateur ; julien, remy : joueurs ; invite : invité
  const inv = (await P.gm.post(`/api/campaigns/${P.cid}/invites`, { role: 'gm' })).body;
  gm2 = srv.client();
  const r = await gm2.post(`/api/invites/${inv.token}/accept`, { username: 'lea', password: 'motdepasse-solide', displayName: 'Léa', lang: 'en' });
  assert.equal(r.status, 201);
});
after(async () => { await srv.close(); });

const FRENCH = /[éèêàùçôîœ]|\b(le|la|les|des|une|est|pour|avec|joueurs?|campagne)\b/i;
const URL0 = '/api/help/changelog';

test('journal : réservé aux comptes connectés, rôles du compte, cache revalidé comme l’index de l’aide', async () => {
  assert.equal((await srv.client().get(URL0)).status, 401);
  const pl = await P.julien.get(URL0);
  assert.equal(pl.status, 200);
  assert.match(pl.headers.get('cache-control') || '', /private/);
  assert.match(pl.headers.get('cache-control') || '', /no-cache/);
  assert.deepEqual(pl.body.roles, ['player']);
  assert.deepEqual((await P.gm.get(URL0)).body.roles, ['gm', 'admin']);
  assert.deepEqual((await gm2.get(URL0)).body.roles, ['gm']);
  assert.equal((await P.guest.get(URL0)).status, 200, 'un invité lit le journal comme le reste de l’aide');
  // même réponse deux fois : 304 avec l'étiquette (rien n'est renvoyé). Par node:http : fetch ajoute « Cache-Control:
  // no-cache » à une requête conditionnelle, ce qu'un navigateur ne fait pas en revalidant
  const etag = pl.headers.get('etag');
  assert.ok(etag, 'étiquette de cache');
  const status = await new Promise((resolve, reject) => {
    http.get(srv.base + URL0, { headers: { cookie: P.julien.cookie, 'if-none-match': etag } }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject);
  });
  assert.equal(status, 304);
});

test('journal : toutes les versions par pages, de la plus récente à la plus ancienne, version en service marquée', async () => {
  const v = srv.ctx.version;
  const first = (await P.julien.get(`${URL0}?lang=fr`)).body;
  assert.equal(first.lang, 'fr');
  assert.equal(first.version, v);
  assert.equal(first.items.length, 5, '5 versions par page par défaut');
  assert.equal(first.items[0].version, v);
  assert.equal(first.items[0].current, true);
  assert.ok(!first.items[1].current);
  assert.ok(first.total >= 21, `toutes les versions (${first.total})`);
  for (const r of first.items) {
    assert.ok(r.date && r.title, r.version);
    assert.ok(r.brief.length >= 3, `${r.version} : points « En bref »`);
    assert.ok(r.nDetail > 0, `${r.version} : détail à demander`);
    assert.equal(r.detail, undefined, 'le détail n’est pas envoyé avec la page');
    assert.ok(r.brief.every((b) => Array.isArray(b.roles) && (typeof b.md === 'string' || typeof b.text === 'string')));
  }
  assert.ok(first.items[0].brief.some((b) => b.roles.includes('gm')), 'puces marquées pour le MJ');
  assert.ok(JSON.stringify(first).length < 30000, `page légère (${JSON.stringify(first).length} octets)`);
  // pages suivantes jusqu'à la fin : chaque version une fois, dans l'ordre
  const seen = first.items.map((r) => r.version);
  let next = first.next;
  while (next) {
    const page = (await P.julien.get(`${URL0}?lang=fr&before=${next}&limit=8`)).body;
    assert.ok(page.items.length <= 8);
    seen.push(...page.items.map((r) => r.version));
    next = page.next;
  }
  assert.equal(seen.length, first.total);
  assert.equal(new Set(seen).size, seen.length, 'aucune version en double');
  assert.equal(seen.at(-1), '0.1.0');
  assert.deepEqual(seen.slice(0, 3), [v, ...seen.slice(1, 3)]);
  // limites : 20 au plus, une valeur absurde revient à la page par défaut
  assert.equal((await P.julien.get(`${URL0}?limit=500`)).body.items.length, 20);
  assert.equal((await P.julien.get(`${URL0}?limit=abc`)).body.items.length, 5);
  assert.equal((await P.julien.get(`${URL0}?before=n-importe-quoi`)).body.items[0].version, v, 'before illisible : depuis le début');
  // une version ancienne sans « En bref » : son résumé est fait des titres de ses puces
  const old = (await P.julien.get(`${URL0}?lang=fr&before=2.0.1&limit=1`)).body.items[0];
  assert.equal(old.version, '2.0.0');
  assert.ok(old.brief.some((b) => b.text === 'Nouvelle présentation' && b.roles.includes('player')));
  assert.ok(old.brief.some((b) => b.roles.includes('admin')));
});

test('journal : une version entière avec son détail ; version inconnue refusée (message traduit)', async () => {
  const r = (await P.julien.get(`${URL0}?lang=fr&version=2.2.0`)).body;
  assert.equal(r.items.length, 1);
  const it = r.items[0];
  assert.equal(it.version, '2.2.0');
  assert.ok(it.detail.length >= 1);
  const blocks = it.detail.flatMap((g) => g.blocks);
  assert.ok(blocks.some((b) => b.kind === 'dev'), '« Pour les développeurs » marqué');
  assert.ok(blocks.some((b) => b.kind === 'tests'), '« Tests » marqué');
  assert.ok(blocks.every((b) => ['li', 'p'].includes(b.type) && typeof b.md === 'string'));
  const old = (await P.julien.get(`${URL0}?version=2.0.0&lang=fr`)).body.items[0];
  assert.deepEqual(old.detail.map((g) => g.head).slice(1, 4), ['Pour les joueurs', 'Pour le MJ', 'Pour l\'administrateur']);
  const nf = await P.julien.get(`${URL0}?version=9.9.9`);
  assert.equal(nf.status, 404);
  assert.equal(nf.body.error.message, 'Version introuvable.');
  assert.equal((await gm2.get(`${URL0}?version=1.2`)).body.error.message, 'Version not found.', 'message dans la langue du compte');
});

test('journal : recherche d’un mot dans toutes les versions, seulement les blocs trouvés, par pages', async () => {
  const r = (await P.julien.get(`${URL0}?lang=fr&q=${encodeURIComponent('carte')}`)).body;
  assert.equal(r.q, 'carte');
  assert.ok(r.total >= 5, `versions trouvées (${r.total})`);
  assert.ok(r.items.length <= 5);
  for (const it of r.items) {
    assert.ok(it.hits.length >= 1);
    assert.ok(it.hits.every((h) => /cartes?/i.test(h.md ?? h.text)), it.version);
    assert.equal(it.brief, undefined);
  }
  // sans accents, et au fil des pages
  const sorts = (await P.julien.get(`${URL0}?lang=fr&q=SORTS&limit=20`)).body;
  assert.ok(sorts.items.some((x) => x.version === '2.1.0'));
  const accents = (await P.julien.get(`${URL0}?lang=fr&q=${encodeURIComponent('equipe')}&limit=20`)).body;
  assert.ok(accents.total >= 1, '« equipe » trouve « équipe »');
  const page2 = (await P.julien.get(`${URL0}?lang=fr&q=carte&before=${r.next}`)).body;
  assert.ok(page2.items.every((x) => !r.items.some((y) => y.version === x.version)));
  assert.equal((await P.julien.get(`${URL0}?q=zzzyyyxxx`)).body.total, 0);
  // en anglais : le journal anglais
  const en = (await gm2.get(`${URL0}?q=map&limit=20`)).body;
  assert.equal(en.lang, 'en');
  assert.ok(en.items.length >= 3);
  assert.ok(en.items.every((x) => x.lang === 'en'), 'toutes les versions existent en anglais');
});

test('journal en anglais : toutes les versions, sans mot français (titres, points « En bref »)', async () => {
  const all = [];
  let next = null;
  do {
    const page = (await gm2.get(`${URL0}?limit=20${next ? `&before=${next}` : ''}`)).body;
    assert.equal(page.lang, 'en');
    all.push(...page.items);
    next = page.next;
  } while (next);
  const fr = (await P.julien.get(`${URL0}?lang=fr&limit=20`)).body;
  assert.equal(all.length, fr.total, 'mêmes versions que le journal français');
  for (const r of all) {
    assert.equal(r.lang, 'en', `${r.version} : en anglais`);
    assert.ok(!r.fallback, r.version);
    assert.doesNotMatch(`${r.date} ${r.title}`, FRENCH, r.version);
    for (const b of r.brief) assert.doesNotMatch(b.text ?? '', FRENCH, `${r.version} : ${b.text}`);
  }
});

test('journal : une version absente du journal anglais cède la place au français (marquée), jamais au-delà de la version en service', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-journal-'));
  fs.mkdirSync(path.join(root, 'docs'));
  const v = srv.ctx.version;
  fs.writeFileSync(path.join(root, 'docs', 'CHANGELOG.md'), `# Journal\n\n## Prochaine version\n\n- **Pas encore**.\n\n## 99.0.0 (plus tard) — futur\n\n- **Futur**.\n\n## ${v} (aujourd'hui) — en service\n\nEn bref :\n\n- **Carte** [MJ] : une carte.\n\nEn détail :\n\n- **Pour les développeurs** : rien.\n\n## 1.0.0 (hier) — ancienne\n\n- **Ancienne** : seulement en français.\n`);
  fs.writeFileSync(path.join(root, 'docs', 'CHANGELOG.en.md'), `# Release notes\n\n## ${v} (today) — in service\n\nIn short:\n\n- **Map** [GM]: a map.\n`);
  const saved = srv.ctx.config.root;
  srv.ctx.config.root = root;
  try {
    const en = (await gm2.get(URL0)).body;
    assert.deepEqual(en.items.map((r) => [r.version, r.lang, !!r.fallback]), [[v, 'en', false], ['1.0.0', 'fr', true]], 'ni « Prochaine version » ni une version plus récente que celle en service');
    assert.equal(en.items[0].current, true);
    assert.deepEqual(en.items[0].brief, [{ md: '**Map** [GM]: a map.', roles: ['gm'], kind: null }]);
    assert.equal(en.items[1].brief[0].text, 'Ancienne');
    const one = (await gm2.get(`${URL0}?version=1.0.0`)).body.items[0];
    assert.equal(one.fallback, true);
    assert.equal(one.lang, 'fr');
    const fr = (await P.julien.get(`${URL0}?lang=fr&version=${v}`)).body.items[0];
    assert.deepEqual(fr.detail[0].blocks.map((b) => b.kind), ['dev']);
    // le fichier change : relu (cache invalidé)
    fs.writeFileSync(path.join(root, 'docs', 'CHANGELOG.en.md'), `# Release notes\n\n## ${v} (today) — in service\n\n- **Map**: a map.\n\n## 1.0.0 (yesterday) — old\n\n- **Old**: now in English.\n`);
    const fresh = Date.now() / 1000 + 5;
    fs.utimesSync(path.join(root, 'docs', 'CHANGELOG.en.md'), fresh, fresh);
    const en2 = (await gm2.get(URL0)).body;
    assert.deepEqual(en2.items.map((r) => [r.version, r.lang]), [[v, 'en'], ['1.0.0', 'en']]);
  } finally {
    srv.ctx.config.root = saved;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

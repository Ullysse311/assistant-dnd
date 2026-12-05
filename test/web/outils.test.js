// Équipe Outils : logique pure du client (recherche SRD, flux SSE, guides Markdown, appareils), sans navigateur
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseSSE, mdPrep, buildIndex, searchIndex, srdSub, deviceLabel, SRD_FILTERS, mdCode } from '../../web/src/views/_outils-logic.js';
import { md } from '../../web/src/core/util.js';
import parts from '../../web/src/i18n/parts/outils.js';

const raw = JSON.parse(fs.readFileSync(new URL('../../web/data/srd-index.json', import.meta.url)));
const classes = JSON.parse(fs.readFileSync(new URL('../../web/data/srd-classes.json', import.meta.url)));
const index = buildIndex(raw, classes);

test('SSE : événements complets, reste conservé, JSON décodé, CRLF et commentaires', () => {
  const r = parseSSE('event: text\ndata: {"d":"Bon"}\n\nevent: text\r\ndata: {"d":"jour"}\r\n\r\n: ping\n\nevent: done\ndata: {"te');
  assert.deepEqual(r.events, [{ event: 'text', data: { d: 'Bon' } }, { event: 'text', data: { d: 'jour' } }]);
  assert.equal(r.rest, 'event: done\ndata: {"te');
  const r2 = parseSSE(r.rest + 'xt":"Bonjour"}\n\n');
  assert.deepEqual(r2.events, [{ event: 'done', data: { text: 'Bonjour' } }]);
  assert.equal(r2.rest, '');
  assert.deepEqual(parseSSE('data: brut\n\n').events, [{ event: 'message', data: 'brut' }]);
  // découpage arbitraire : même résultat qu'en un seul morceau
  const full = 'event: text\ndata: {"d":"a"}\n\nevent: text\ndata: {"d":"b"}\n\nevent: done\ndata: {"text":"ab"}\n\n';
  for (let cut = 1; cut < full.length; cut += 7) {
    const a = parseSSE(full.slice(0, cut));
    const b = parseSSE(a.rest + full.slice(cut));
    assert.equal([...a.events, ...b.events].map((e) => e.event).join(','), 'text,text,done', `coupure ${cut}`);
  }
});

test('recherche SRD : sans accents, français et anglais, filtres, classes ajoutées', () => {
  const ids = (q, o) => searchIndex(index, q, o).map((r) => `${r.kind}:${r.id}`);
  assert.equal(ids('boule de feu')[0], 'sort:fireball');
  assert.equal(ids('fireball')[0], 'sort:fireball');
  assert.ok(ids('sneak').includes('aptitude:rogue-sneak-attack'), ids('sneak').join(' '));
  assert.ok(ids('agrippe').some((x) => x.startsWith('etat:')), 'Agrippé trouvé sans accent');
  assert.ok(ids('AGRIPPÉ').some((x) => x.startsWith('etat:')), 'majuscules et accents');
  assert.deepEqual(ids('gobelin', { kinds: ['sort'] }), []);
  assert.ok(ids('goblin', { kinds: ['monstre'] }).length >= 1);
  assert.ok(ids('rogue', { kinds: ['classe'] }).includes('classe:rogue'), 'classes de srd-classes.json');
  assert.equal(searchIndex(index, '', {}).length, 0, 'rien sans requête ni filtre');
  assert.ok(searchIndex(index, '', { kinds: ['etat'] }).length >= 14, 'filtre seul : liste du genre');
  // chaque filtre trouve au moins un genre (« historique » n’existe que dans les versions de règles qui en ont, SRD 5.1)
  for (const [, kinds] of SRD_FILTERS) if (kinds) assert.ok(kinds.some((k) => index.some((r) => r.kind === k)), `genre présent : ${kinds}`);
});

test('sous-titres SRD en anglais : aucun mot français', () => {
  const FR = /[éèêàùçôîœ]|\b(niveau|tour de magie|peu commun|très rare|légendaire|glossaire|règles|espèce|sous-classe|don|propriété|botte|po)\b/i;
  const bad = index.filter((r) => FR.test(srdSub(r, 'en'))).slice(0, 5).map((r) => `${r.kind}:${r.id} → ${srdSub(r, 'en')}`);
  assert.deepEqual(bad, []);
  assert.equal(srdSub({ kind: 'sort', sub: 'Niveau 3 · Évocation' }, 'en'), 'Level 3 · Evocation');
  assert.equal(srdSub({ kind: 'sort', sub: 'Tour de magie · Invocation' }, 'en'), 'Cantrip · Conjuration');
  assert.equal(srdSub({ kind: 'monstre', sub: 'FP 1/4 · mort-vivant' }, 'en'), 'CR 1/4 · undead');
  assert.equal(srdSub({ kind: 'objet', sub: 'Très rare · harmonisation' }, 'en'), 'Very Rare · attunement');
  assert.equal(srdSub({ kind: 'sort', sub: 'Niveau 3 · Évocation' }, 'fr'), 'Niveau 3 · Évocation');
});

test('guides Markdown : tableaux en listes, code et citations lisibles par md()', () => {
  const src = '# Titre\n\n> **Adresse** : `https://x/mcp`\n\n| Outil | Rôle | Écrit ? |\n| --- | --- | --- |\n| `whoami` | ton compte | non |\n\n```bash\n# commentaire\nclaude mcp add grimoire https://x/mcp\n```\n\n---\nFin';
  const out = mdPrep(src);
  assert.ok(!out.includes('|'), out);
  assert.ok(out.includes('- **`whoami`** : ton compte — non'), out);
  assert.ok(out.includes('`# commentaire`'), 'le commentaire de code ne devient pas un titre');
  assert.ok(!/^>/m.test(out));
  const html = mdCode(md(out));
  assert.equal(mdCode(md('a `b & c` d')), '<p>a <code>b &amp; c</code> d</p>');
  assert.equal(mdCode(md('`<script>`')), '<p><code>&lt;script&gt;</code></p>', 'toujours échappé');
  assert.ok(html.includes('<li><strong><code>whoami</code></strong> : ton compte — non</li>'), html);
  assert.ok(html.includes('<code>claude mcp add grimoire https://x/mcp</code>'));
  assert.ok(!html.includes('<h3>commentaire'), html);
  // le vrai guide passe sans tableau brut
  const guide = mdPrep(fs.readFileSync(new URL('../../docs/CONNECTEUR_CLAUDE.md', import.meta.url), 'utf8'));
  assert.ok(!/^\s*\|/m.test(guide));
});

test('appareils : navigateur et système', () => {
  assert.equal(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605 Version/17.0 Mobile/15E148 Safari/604.1'), 'Safari · iOS');
  assert.equal(deviceLabel('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36'), 'Chrome · Linux');
  assert.equal(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Gecko/20100101 Firefox/133.0'), 'Firefox · Windows');
  assert.equal(deviceLabel(''), '');
});

test('traductions de l’équipe : pluriels complets et types d’entrée couverts', () => {
  for (const L of ['fr', 'en']) {
    for (const [k, v] of Object.entries(parts[L])) if (typeof v === 'object') assert.ok(v.one && v.other, `${L} ${k}`);
    for (const ty of ['note', 'npc', 'place', 'quest', 'session', 'creature', 'quote', 'faction', 'item']) assert.ok(parts[L]['outils.type.' + ty], `${L} type ${ty}`);
  }
});

// Revue complète de l'interface (2.10) : clés de traduction orphelines, langue des termes de jeu, nom de chaque type de fiche,
// « Réessayer » des messages d'erreur
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.document ??= { documentElement: { lang: '' } };
const { provideDicts, setLang, setTermsStyle, term, t, has } = await import('../../web/src/core/i18n.js');
const { store } = await import('../../web/src/core/store.js');
import fr from '../../web/src/i18n/fr.js';
import en from '../../web/src/i18n/en.js';
import parts from '../../web/src/i18n/parts/index.js';
import { TYPES } from '../../server/services/entries.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FR = { ...fr }, EN = { ...en };
for (const p of parts) { Object.assign(FR, p.fr); Object.assign(EN, p.en); }
provideDicts({ fr: FR, en: EN });

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.(m?js|html)$/.test(e.name) ? [path.join(d, e.name)] : []));

/* Clés construites d'une façon que la recherche ci-dessous ne voit pas : à garder malgré tout (liste vide aujourd'hui ;
   y ajouter une clé avec la raison plutôt que de l'effacer). */
const DYNAMIC = new Set([]);

test('clés de traduction : aucune clé orpheline (ni écrite en toutes lettres, ni construite à partir d’un préfixe)', () => {
  const files = [...walk(path.join(ROOT, 'web/src')).filter((f) => !f.includes(`${path.sep}i18n${path.sep}`)), ...walk(path.join(ROOT, 'shared'))];
  const src = files.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  const literal = new Set([...src.matchAll(/['"`]([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_-]+)+)['"`]/g)].map((m) => m[1]));
  // préfixes de clés construites : 'wiki.type.' + type, `espace.type.${t}`, 'pr.opt.col' + n…
  const prefixes = [
    ...[...src.matchAll(/['"`]([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_-]*)+)['"`]\s*\+/g)].map((m) => m[1]),
    ...[...src.matchAll(/`([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_-]+)*[._-]?)\$\{/g)].map((m) => m[1]),
  ].filter((p) => p.includes('.'));
  // base passée à une aide qui la complète (« tk(ctx, 'reg.group.add', col) » → reg.group.add.dons, areaKey(m, 'cartes.fog.hint') → …hex)
  const viaBase = (k) => literal.has(k.slice(0, k.lastIndexOf('.')));
  const orphans = Object.keys(FR).filter((k) => !literal.has(k) && !DYNAMIC.has(k) && !viaBase(k) && !prefixes.some((p) => k.startsWith(p)));
  assert.deepEqual(orphans, [], 'clés jamais lues par l’interface : les retirer de fr et en (ou les ajouter à DYNAMIC avec la raison)');
  for (const k of DYNAMIC) assert.ok(k in FR, `DYNAMIC : ${k} n’existe plus`);
});

test('termes de jeu : la langue marquée suit le terme montré ; un terme identique dans les deux langues prend celle de l’interface', () => {
  setTermsStyle('bilingual');
  setLang('en');
  assert.equal(term('Concentration', 'Concentration'), '<span class="term" lang="en">Concentration</span>');
  assert.equal(term('Cunning Action', 'Ruse'), '<span class="term" lang="en">Cunning Action</span>');
  setLang('fr');
  assert.equal(term('Initiative', 'Initiative'), '<span class="term" lang="fr">Initiative</span>');
  assert.match(term('Cunning Action', 'Ruse'), /<b lang="en">Cunning Action<\/b> <span class="term-fr" lang="fr">\(Ruse\)<\/span>/);
  setTermsStyle('french');
  assert.equal(term('Cunning Action', 'Ruse'), '<span class="term" lang="fr">Ruse</span>');
  assert.equal(term('', 'Ruse'), '<span class="term" lang="fr">Ruse</span>');
  setTermsStyle('english');
  assert.equal(term('Cunning Action', 'Ruse'), '<span class="term" lang="en">Cunning Action</span>');
  assert.equal(term('Cunning Action', ''), '<span class="term" lang="en">Cunning Action</span>');
  setTermsStyle('bilingual');
});

test('chaque type de fiche a un nom en français et en anglais (listes d’activité, recherche, liens, notifications)', () => {
  for (const lang of ['fr', 'en']) {
    setLang(lang);
    for (const type of TYPES) {
      const key = has('wiki.type.' + type) ? 'wiki.type.' + type : 'espace.type.' + type;
      assert.ok(has(key) && t(key) && t(key) !== key, `${lang} : type « ${type} » sans nom (wiki.type.${type} ou espace.type.${type})`);
      if (lang === 'en') assert.ok(key in EN, `en : ${key} manque (l’interface anglaise montrerait le français)`);
      // nom avec pluriel des outils (livre, recherche de Claude, imports) : sinon la clé brute s'affiche
      assert.ok(('outils.type.' + type) in (lang === 'en' ? EN : FR), `${lang} : outils.type.${type} manque`);
    }
  }
  setLang('fr');
});

test('fiches tenues depuis leur propre écran : icône et écran d’accueil connus du wiki', () => {
  const wiki = fs.readFileSync(path.join(ROOT, 'web/src/views/_wiki.js'), 'utf8');
  const icons = wiki.match(/const TYPE_ICON = \{([^}]+)\}/)[1];
  for (const type of ['poll', 'plan', 'ambiance', 'follower', 'downtime', 'trap', 'list', 'shop', 'clock']) assert.match(icons, new RegExp(`\\b${type}:`), `TYPE_ICON sans ${type}`);
  const view = fs.readFileSync(path.join(ROOT, 'web/src/views/wiki.js'), 'utf8');
  assert.match(view, /const OWN_SCREEN = new Set\(\[[^\]]*'poll'[^\]]*'follower'[^\]]*'ambiance'/);
});

test('« Réessayer » : store.retryFailed relit les clés en échec, pas les autres', async () => {
  const calls = { a: 0, b: 0 };
  const a = () => { calls.a++; if (calls.a === 1) throw new Error('hors ligne'); return { ok: 1 }; };
  const b = () => { calls.b++; return { ok: 2 }; };
  store.use('/revue/a', { loader: a }); store.use('/revue/b', { loader: b });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(store.use('/revue/a', { loader: a }).error?.message, 'hors ligne');
  store.retryFailed();
  store.use('/revue/a', { loader: a }); store.use('/revue/b', { loader: b });
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(store.use('/revue/a', { loader: a }).data, { ok: 1 });
  assert.deepEqual(calls, { a: 2, b: 1 });
});

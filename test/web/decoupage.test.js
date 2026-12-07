// Découpage des textes, des feuilles de style et des thèmes par zone (3.0, chantier qa9-vitesse, UX13) :
// scripts/decoupage.mjs, et le client réel (aucune clé ne se perd, les écrans publics ont leurs textes dans le socle).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SOCLE, NOYAU, zoneRetenue, lecturesDeCles, lit, rangerTextes, rangerStyles, reglesDe, partiesDuSelecteur, classesDe,
  themesDe, themeParDefaut, manifesteHtml, zonesDesFichiers,
} from '../../scripts/decoupage.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const Z = (...z) => new Set(z);

test('zoneRetenue : socle d’abord (ou personne), puis noyau, une vue seule garde sa zone, plusieurs vues → noyau', () => {
  assert.equal(zoneRetenue(Z()), SOCLE, 'clé lue nulle part : prudence, au socle');
  assert.equal(zoneRetenue(Z('carte', SOCLE)), SOCLE);
  assert.equal(zoneRetenue(Z('carte', NOYAU)), NOYAU);
  assert.equal(zoneRetenue(Z('carte')), 'carte');
  assert.equal(zoneRetenue(Z('carte', 'combat')), NOYAU);
});

test('lecturesDeCles et lit : en toutes lettres, préfixe construit, base complétée par une aide, variante .touch', () => {
  const l = lecturesDeCles("t('nav.carte'); t(`wiki.type.${x}`); t('pr.opt.col' + n); tk(ctx, 'reg.group.add', col); const s = 'pas une clé';");
  assert.ok(lit(l, 'nav.carte'));
  assert.ok(lit(l, 'nav.carte.touch'), 'variante tactile de la même clé');
  assert.ok(lit(l, 'wiki.type.npc'));
  assert.ok(lit(l, 'pr.opt.col2'));
  assert.ok(lit(l, 'reg.group.add.dons'), 'base passée à une aide');
  assert.ok(!lit(l, 'nav.wiki'));
  assert.ok(!lit(l, 'wiki.title'));
});

test('rangerTextes : chaque clé dans la zone des fichiers qui la lisent', () => {
  const sources = new Map([
    ['web/src/views/login.js', "t('auth.login'); t('ui.ok')"],
    ['web/src/views/fiche.js', "t('fd.title'); t('ui.ok'); t(`fd.tab.${k}`)"],
    ['web/src/views/carte.js', "t('map.zoom'); t('fd.title')"],
    ['web/src/views/combat.js', "t('cb.next'); t('map.legend')"],
    ['web/src/views/tv.js', "t('cb.next')"],
  ]);
  const zones = new Map([
    ['web/src/views/login.js', Z(SOCLE)], ['web/src/views/fiche.js', Z(NOYAU)], ['web/src/views/carte.js', Z('carte')],
    ['web/src/views/combat.js', Z('combat')], ['web/src/views/tv.js', Z('tv')],
  ]);
  const cles = ['auth.login', 'ui.ok', 'fd.title', 'fd.tab.sac', 'map.zoom', 'map.legend', 'cb.next', 'orpheline.cle'];
  const { zoneDe, parZone } = rangerTextes(cles, sources, zones);
  assert.equal(zoneDe.get('auth.login'), SOCLE);
  assert.equal(zoneDe.get('ui.ok'), SOCLE, 'lue par le socle et le noyau');
  assert.equal(zoneDe.get('fd.title'), NOYAU, 'noyau et une vue');
  assert.equal(zoneDe.get('fd.tab.sac'), NOYAU, 'préfixe du noyau');
  assert.equal(zoneDe.get('map.zoom'), 'carte');
  assert.equal(zoneDe.get('map.legend'), 'combat');
  assert.equal(zoneDe.get('cb.next'), NOYAU, 'deux vues : au noyau');
  assert.equal(zoneDe.get('orpheline.cle'), SOCLE, 'introuvable : au socle');
  assert.equal([...parZone.values()].flat().length, cles.length, 'aucune clé perdue');
});

test('reglesDe et partiesDuSelecteur : blocs @media parcourus, @keyframes ignorés, @ inconnu = global, virgules hors parenthèses', () => {
  const r = reglesDe('/* .x */ @media (max-width: 3px) { .a .b { x: 1 } } .c, .d:not(.e, .f) { y: 2 } @keyframes k { from { a: 1 } to { a: 2 } } :root { --x: 1 } @font-face { font-family: x }');
  assert.deepEqual(r.map((x) => x.selecteur), ['.a .b', '.c, .d:not(.e, .f)', ':root']);
  assert.deepEqual(partiesDuSelecteur('.c, .d:not(.e, .f), :is(.g,.h) .i'), ['.c', '.d:not(.e, .f)', ':is(.g,.h) .i']);
  assert.ok(reglesDe('@starting-style { .a { opacity: 0 } }')[0].global, 'bloc @ inconnu : la feuille reste commune');
  assert.deepEqual([...classesDe('.a .b-c:hover, url(x.png) .d')].sort(), ['a', 'b-c', 'd']);
});

test('rangerStyles : une feuille ne quitte app.css que si chaque règle vise une classe propre à une zone', () => {
  const base = '.btn { } .card { } .chip { }';
  const sources = new Map([
    ['web/src/core/shell.js', "'top-bar' 'gdg-notice'"],
    ['web/src/views/fiche.js', "'fd-sheet' 'fd-stat' `fd-st-${s}`"],
    ['web/src/views/carte.js', "'ct-stage' 'ct-tool'"],
    ['web/src/views/combat.js', "'cb-row' 'ct-tool'"],
  ]);
  const zones = new Map([
    ['web/src/core/shell.js', Z(SOCLE)], ['web/src/views/fiche.js', Z(NOYAU)], ['web/src/views/carte.js', Z('carte')], ['web/src/views/combat.js', Z('combat')],
  ]);
  const vues = new Map([['carte', 'carte'], ['fiche', NOYAU], ['login', SOCLE]]);
  const res = rangerStyles([
    { nom: 'fiche.css', css: '.fd-sheet .btn { a: 1 } .fd-stat, .fd-st-ok { b: 2 } @media print { .fd-sheet { c: 3 } }' },
    { nom: 'carte.css', css: '.ct-stage { a: 1 } .view-carte .card { b: 2 } .ct-stage:not(.top-bar) { c: 1 }' },
    { nom: 'partagee.css', css: '.ct-tool { a: 1 }' },
    { nom: 'globale.css', css: '.ct-stage { a: 1 } button { b: 2 }' },
    { nom: 'socle.css', css: '.top-bar { a: 1 }' },
    { nom: 'base-seule.css', css: '.btn.card { a: 1 }' },
    { nom: 'variables.css', css: ':root { --mvt-duree: .2s }' },
    { nom: 'inconnue.css', css: '.zz-nulle-part { a: 1 }' },
    { nom: 'login.css', css: '.view-login .x { a: 1 }' },
  ], base, sources, zones, vues);
  assert.equal(res.get('fiche.css'), NOYAU, 'classes du noyau (et classe construite fd-st-…)');
  assert.equal(res.get('carte.css'), 'carte', 'classes et .view-carte de la seule vue carte ; :not() n’exige rien');
  assert.equal(res.get('partagee.css'), NOYAU, 'deux vues : au noyau');
  assert.equal(res.get('globale.css'), SOCLE, 'une règle sur une balise : commune');
  assert.equal(res.get('socle.css'), SOCLE);
  assert.equal(res.get('base-seule.css'), SOCLE, 'seulement des classes de base.css');
  assert.equal(res.get('variables.css'), SOCLE, 'variables (:root) : communes');
  assert.equal(res.get('inconnue.css'), SOCLE, 'classe introuvable : prudence');
  assert.equal(res.get('login.css'), SOCLE, 'écran public');
});

test('themesDe, themeParDefaut, manifesteHtml', () => {
  assert.deepEqual(themesDe('/* .theme-x */ .theme-tobin { --bg: #000 } .theme-tobin .card, .theme-tobin-b { }'), ['tobin', 'tobin-b']);
  assert.deepEqual(themesDe('.theme-a, .theme-b { } [data-ambient] .theme-c { }'), ['a', 'b', 'c'], 'famille');
  assert.equal(themeParDefaut('<!DOCTYPE html>\n<html lang="fr" class="theme-registre">'), 'registre');
  assert.equal(themeParDefaut('<html lang="fr">'), null);
  const html = manifesteHtml('<head>\n<title>x</title>\n</head>', { v: 1, x: '</script><b>' });
  assert.match(html, /<script type="application\/json" id="gdg-paquets">\{"v":1,"x":"\\u003c\/script>\\u003cb>"\}<\/script>\n<\/head>/);
  assert.equal(manifesteHtml(html, { v: 1 }).match(/gdg-paquets/g).length, 1, 'un seul manifeste, remplacé');
});

test('zonesDesFichiers : socle, noyau, vues ; un morceau chargé par import() compte pour le noyau', () => {
  const dist = path.join(ROOT, 'web', 'dist');
  const meta = { outputs: {
    'web/dist/app.js': { inputs: { 'web/src/main.js': {} } },
    'web/dist/chunks/chunk-S.js': { inputs: { 'web/src/core/app.js': {} } },
    'web/dist/chunks/noyau-N.js': { inputs: { 'web/src/noyau.js': {}, 'web/src/views/fiche.js': {} } },
    'web/dist/chunks/carte-C.js': { inputs: { 'web/src/views/carte.js': {} } },
    'web/dist/chunks/chunk-P.js': { inputs: { 'web/src/views/_partage.js': {} } },
    'web/dist/chunks/_perso-niveau-L.js': { inputs: { 'web/src/views/_perso-niveau.js': {} } },
    'web/dist/chunks/carte-C.js.map': { inputs: {} },
  } };
  const pk = { entry: 'app.js', preload: ['chunks/chunk-S.js'], noyau: { files: ['chunks/noyau-N.js'] },
    lazy: [{ id: 'carte', file: 'chunks/carte-C.js', files: ['chunks/carte-C.js', 'chunks/chunk-P.js'] }, { id: 'combat', file: 'chunks/combat-X.js', files: ['chunks/chunk-P.js'] }] };
  const z = zonesDesFichiers(meta, { dist, root: ROOT, pk });
  assert.deepEqual([...z.get('web/src/main.js')], [SOCLE]);
  assert.deepEqual([...z.get('web/src/core/app.js')], [SOCLE]);
  assert.deepEqual([...z.get('web/src/views/fiche.js')], [NOYAU]);
  assert.deepEqual([...z.get('web/src/views/carte.js')], ['carte']);
  assert.deepEqual([...z.get('web/src/views/_partage.js')].sort(), ['carte', 'combat']);
  assert.deepEqual([...z.get('web/src/views/_perso-niveau.js')], [NOYAU]);
});

test('client réel : les textes de chaque zone réunis redonnent tout le dictionnaire ; connexion et coquille dans le socle', async () => {
  const dist = process.env.GDG_DIST ? path.resolve(process.env.GDG_DIST) : path.join(ROOT, 'web', 'dist');
  const htmlFile = path.join(dist, 'index.html');
  if (!fs.existsSync(htmlFile) || !fs.readFileSync(htmlFile, 'utf8').includes('gdg-paquets')) return; // client pas assemblé (ou assemblé avant la 3.0)
  const m = JSON.parse(/<script type="application\/json" id="gdg-paquets">([\s\S]*?)<\/script>/.exec(fs.readFileSync(htmlFile, 'utf8'))[1]);
  for (const lang of ['fr', 'en']) {
    const full = JSON.parse(fs.readFileSync(path.join(dist, `i18n-${lang}.json`), 'utf8'));
    delete full.__build;
    const reunis = {};
    for (const f of Object.values(m.textes[lang])) Object.assign(reunis, JSON.parse(fs.readFileSync(path.join(dist, f), 'utf8')));
    assert.deepEqual(Object.keys(reunis).sort(), Object.keys(full).sort(), `${lang} : aucune clé perdue ni ajoutée`);
    const socle = JSON.parse(fs.readFileSync(path.join(dist, m.textes[lang].socle), 'utf8'));
    for (const k of ['auth.login', 'app.lazy.loading', 'app.lazy.retry', 'nav.settings', 'offline.title']) if (k in full) assert.ok(k in socle, `${lang} : ${k} au socle`);
    assert.ok(Object.keys(socle).length < Object.keys(full).length / 4, `${lang} : le socle garde moins d’un quart des textes`);
  }
});

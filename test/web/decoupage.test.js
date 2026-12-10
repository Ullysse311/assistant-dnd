// Découpage des textes, des feuilles de style et des thèmes par zone (3.0, chantier qa9-vitesse, UX13) :
// scripts/decoupage.mjs, et le client réel (aucune clé ne se perd, les écrans publics ont leurs textes dans le socle).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SOCLE, NOYAU, zoneRetenue, lecturesDeCles, lit, rangerTextes, rangerStyles, reglesDe, partiesDuSelecteur, classesDe,
  themesDe, aDesReglesCommunes, themeParDefaut, manifesteHtml, zonesDesFichiers, amorceCode, amorceHtml,
} from '../../scripts/decoupage.mjs';
import vm from 'node:vm';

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
  assert.equal(aDesReglesCommunes('/* :root { } */ .theme-a { --x: 1 } .theme-a .card, .theme-b h1 { }'), false, 'tout sous un thème');
  assert.equal(aDesReglesCommunes(':where(:root), .theme-clair { --edge-h: 1px }'), true, 'valeurs par défaut de clair.css');
  assert.equal(aDesReglesCommunes('.theme-a { } @media (min-width: 900px) { .theme-a .x { } body { } }'), true, 'dans un @media');
  assert.equal(aDesReglesCommunes('@font-face { font-family: x } @keyframes k { from { } } .theme-a { }'), false, '@font-face, @keyframes');
  assert.equal(aDesReglesCommunes('@import url(x.css); .theme-a { .card { } }'), false, 'imbrication, @import');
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

test('zonesDesFichiers (4.0, finitions-b) : un morceau chargé par import() et importé par une vue compte aussi pour le noyau', () => {
  const dist = path.join(ROOT, 'web', 'dist');
  const meta = { outputs: {
    'web/dist/app.js': { inputs: { 'web/src/main.js': {} }, imports: [{ path: 'web/dist/chunks/sorts-S.js', kind: 'dynamic-import' }] },
    'web/dist/chunks/noyau-N.js': { inputs: { 'web/src/views/_perso-acces.js': {} }, imports: [{ path: 'web/dist/chunks/_perso-creation-C.js', kind: 'dynamic-import' }] },
    'web/dist/chunks/sorts-S.js': { inputs: { 'web/src/views/sorts.js': {} }, imports: [{ path: 'web/dist/chunks/_perso-creation-C.js', kind: 'import-statement' }] },
    'web/dist/chunks/_perso-creation-C.js': { inputs: { 'web/src/views/_perso-creation.js': {} }, imports: [{ path: 'web/dist/chunks/chunk-L.js', kind: 'import-statement' }] },
    'web/dist/chunks/chunk-L.js': { inputs: { 'web/src/views/_perso-logic.js': {} }, imports: [] },
    'web/dist/chunks/chunk-V.js': { inputs: { 'web/src/views/_seul.js': {} }, imports: [] },
  } };
  const pk = { entry: 'app.js', preload: [], noyau: { files: ['chunks/noyau-N.js'] },
    lazy: [{ id: 'sorts', file: 'chunks/sorts-S.js', files: ['chunks/sorts-S.js', 'chunks/_perso-creation-C.js', 'chunks/chunk-L.js', 'chunks/chunk-V.js'] }] };
  const z = zonesDesFichiers(meta, { dist, root: ROOT, pk });
  assert.deepEqual([...z.get('web/src/views/sorts.js')], ['sorts'], 'la vue elle-même reste dans sa zone');
  assert.deepEqual([...z.get('web/src/views/_perso-creation.js')].sort(), [NOYAU, 'sorts'].sort());
  assert.deepEqual([...z.get('web/src/views/_perso-logic.js')].sort(), [NOYAU, 'sorts'].sort(), 'imports directs du morceau aussi');
  assert.deepEqual([...z.get('web/src/views/_seul.js')], ['sorts']);
  assert.equal(zoneRetenue(z.get('web/src/views/_perso-creation.js')), NOYAU);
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

/** Exécute l'amorce dans un faux navigateur : requêtes et liens ajoutés relevés. */
function amorcer(code, { hash = '', search = '', store = {}, langues = ['fr-FR'], boot = false } = {}) {
  const fetches = [], liens = [];
  const window = { __gdgBoot: boot || undefined };
  const ctx = {
    window, location: { hash, search }, navigator: { languages: langues },
    localStorage: { getItem: (k) => (k in store ? store[k] : null) },
    document: { createElement: () => ({}), head: { appendChild: (e) => liens.push(e) } },
    fetch: (url, o) => { fetches.push(url); return Promise.resolve({ url, o }); },
  };
  vm.runInNewContext(code, ctx, { timeout: 200 });
  return { a: window.__gdgAmorce, fetches, liens };
}

test('amorce : GET /api/me et textes du socle tout de suite ; noyau préchargé si une session est probable ; rien en démo', () => {
  const code = amorceCode({ fr: 'chunks/i18n-fr-socle-A.json', en: 'chunks/i18n-en-socle-B.json' }, {
    js: ['chunks/noyau-N.js', 'chunks/chunk-C.js'], css: ['chunks/noyau-S.css'],
    textes: { fr: 'chunks/i18n-fr-noyau-F.json', en: 'chunks/i18n-en-noyau-E.json' }, publics: ['login', 'invite', 'tv'],
  });
  // écran de connexion, appareil en anglais : la session et les textes anglais du socle, pas le noyau
  let r = amorcer(code, { hash: '#/login', langues: ['en-GB', 'fr'] });
  assert.deepEqual(r.fetches, ['/api/me', 'dist/chunks/i18n-en-socle-B.json']);
  assert.equal(r.a.lang, 'en');
  assert.deepEqual(Object.keys(r.a.pret), ['dist/chunks/i18n-en-socle-B.json']);
  assert.equal(r.liens.length, 0);
  // langue choisie sur l'appareil (gdg.lang) et dernière visite connectée : noyau (modules, feuille, textes) aussi
  r = amorcer(code, { hash: '', store: { 'gdg.lang': '"fr"', 'gdg.session': 'true' }, langues: ['en'] });
  assert.deepEqual(r.fetches, ['/api/me', 'dist/chunks/i18n-fr-socle-A.json', 'dist/chunks/i18n-fr-noyau-F.json']);
  assert.deepEqual(r.liens.map((e) => [e.rel, e.href, e.as || '']), [
    ['modulepreload', 'dist/chunks/noyau-N.js', ''], ['modulepreload', 'dist/chunks/chunk-C.js', ''], ['preload', 'dist/chunks/noyau-S.css', 'style'],
  ]);
  // adresse d'un écran de campagne sans indice de session : noyau aussi ; écran public (invitation, écran de table) : non
  assert.equal(amorcer(code, { hash: '#/c/abc/fiche' }).liens.length, 3);
  assert.equal(amorcer(code, { hash: '#/invite/xyz' }).liens.length, 0);
  assert.equal(amorcer(code, { hash: '#/tv/k?x=1' }).liens.length, 0);
  // démo (faux serveur) ou appli déjà démarrée : rien
  assert.equal(amorcer(code, { search: '?mock=1' }).fetches.length, 0);
  assert.equal(amorcer(code, { search: '?mock' }).fetches.length, 0);
  assert.equal(amorcer(code, { boot: true }).fetches.length, 0);
  assert.equal(amorcer(code, { search: '?mockup=1' }).fetches.length, 1 + 1, '« mockup » n’est pas la démo');
});

/** Faux document pour le thème de l'amorce : classes de <html>, liens posés, mode sombre du système. */
function amorcerTheme(code, { store = {}, sombre = false, classe = 'theme-registre', deja = [], appli = null } = {}) {
  const classes = new Set([classe]);
  const liens = deja.map((f) => ({ attrs: { 'data-paquet': f }, parentNode: null }));
  const classList = {
    contains: (c) => classes.has(c), add: (c) => classes.add(c), remove: (c) => classes.delete(c),
    get length() { return classes.size; },
  };
  const cl = new Proxy(classList, { get: (o, k) => (/^\d+$/.test(String(k)) ? [...classes][Number(k)] : o[k]) });
  const head = { appendChild: (e) => { liens.push(e); e.parentNode = head; }, insertBefore: (e) => { liens.push(e); e.parentNode = head; }, removeChild: (e) => liens.splice(liens.indexOf(e), 1) };
  const document = {
    documentElement: { classList: cl }, head,
    createElement: () => ({ attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } }),
    querySelector: (sel) => {
      const m = /data-paquet="([^"]+)"/.exec(sel);
      return m ? liens.find((e) => e.attrs?.['data-paquet'] === m[1]) || null : null;
    },
    querySelectorAll: () => liens.filter((e) => e.attrs?.['data-paquet']),
  };
  const window = { __gdgBoot: undefined, matchMedia: () => ({ matches: sombre }), __gdgTheme: appli };
  const ctx = {
    window, document, location: { hash: '', search: '?mock=1' }, navigator: { languages: ['fr'] },
    localStorage: { getItem: (k) => (k in store ? store[k] : null) }, fetch: () => Promise.resolve({}),
  };
  vm.runInNewContext(code, ctx, { timeout: 200 });
  return { classes, liens: liens.filter((e) => e.href), charger: () => { for (const e of liens) e.onload?.(); } };
}

test('amorce : thème que l’appli va prendre posé avant elle (feuille d’abord), « Automatique » selon le système, même en démo', () => {
  const code = amorceCode({ fr: 'chunks/i18n-fr-socle-A.json' }, {}, {
    fichiers: { registre: [], clair: [], 'registre-nuit': ['chunks/theme-registre-nuit-N.css'], sombre: ['chunks/theme-registre-nuit-N.css'], forge: ['chunks/theme-forge-F.css'] },
    rangs: { 'chunks/theme-registre-nuit-N.css': 40, 'chunks/theme-forge-F.css': 41, 'chunks/noyau-S.css': 3 },
    auto: { light: 'registre', dark: 'registre-nuit' },
  });
  assert.ok(!code.includes('noyau-S.css'), 'seuls les rangs des thèmes');
  // thème choisi sur l'appareil : sa feuille est demandée tout de suite, la classe posée quand elle est appliquée
  let r = amorcerTheme(code, { store: { 'gdg.device': '{"theme":"forge"}', 'gdg.session': 'true' } });
  assert.deepEqual(r.liens.map((e) => [e.href, e.rel, e.attrs['data-paquet'], e.attrs['data-rang']]), [['dist/chunks/theme-forge-F.css', 'stylesheet', 'chunks/theme-forge-F.css', '41']]);
  assert.deepEqual([...r.classes], ['theme-registre'], 'pas encore : jamais de page aux couleurs d’aucun thème');
  r.charger();
  assert.deepEqual([...r.classes], ['theme-forge']);
  // « Automatique » sur un appareil en mode sombre : Registre de nuit ; en mode clair : rien à faire (déjà là)
  r = amorcerTheme(code, { store: { 'gdg.device': '{"theme":"auto"}', 'gdg.session': 'true' }, sombre: true });
  r.charger();
  assert.deepEqual([...r.classes], ['theme-registre-nuit']);
  r = amorcerTheme(code, { sombre: false });
  assert.equal(r.liens.length, 0);
  assert.deepEqual([...r.classes], ['theme-registre']);
  // thème dans app.css (Clair) : classe posée tout de suite ; thème inconnu : celui du système
  r = amorcerTheme(code, { store: { 'gdg.device': '{"theme":"clair"}', 'gdg.session': 'true' } });
  assert.deepEqual([...r.classes], ['theme-clair']);
  r = amorcerTheme(code, { store: { 'gdg.device': '{"theme":"disparu"}', 'gdg.session': 'true' }, sombre: true });
  assert.equal(r.liens.length, 1);
  // feuille déjà posée (par l'appli) : pas de doublon ; l'appli a déjà choisi son thème : l'amorce ne le change plus
  r = amorcerTheme(code, { store: { 'gdg.device': '{"theme":"sombre"}', 'gdg.session': 'true' }, deja: ['chunks/theme-registre-nuit-N.css'] });
  assert.equal(r.liens.length, 0);
  assert.deepEqual([...r.classes], ['theme-sombre']);
  r = amorcerTheme(code, { store: { 'gdg.device': '{"theme":"forge"}', 'gdg.session': 'true' }, appli: 'tobin' });
  r.charger();
  assert.deepEqual([...r.classes], ['theme-registre']);
  // sans session probable (écran de connexion) : le mode « Automatique », comme l'appli
  r = amorcerTheme(code, { store: { 'gdg.device': '{"theme":"forge"}' }, sombre: true });
  assert.deepEqual(r.liens.map((e) => e.href), ['dist/chunks/theme-registre-nuit-N.css']);
  // stockage illisible : rien ne casse
  assert.doesNotThrow(() => amorcerTheme(code, { store: { 'gdg.device': '{' } }));
});

test('amorceHtml : balise async juste après le titre, remplacée à l’assemblage suivant', () => {
  const html = '<head>\n<title>G</title>\n<link rel="stylesheet" href="dist/app.css">\n<script type="module" src="dist/app.js"></script>\n</head>';
  const un = amorceHtml(html, 'chunks/amorce-AAAA.js');
  assert.match(un, /<\/title>\n<script src="dist\/chunks\/amorce-AAAA\.js" async><\/script>\n<link/);
  const deux = amorceHtml(un, 'chunks/amorce-BBBB.js');
  assert.ok(!deux.includes('AAAA') && (deux.match(/amorce-/g) || []).length === 1, deux);
  assert.throws(() => amorceHtml('<head></head>', 'x.js'), /title/);
});

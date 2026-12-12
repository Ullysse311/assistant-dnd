// Chantier A « Fondations » : navigation en espaces (logique pure de web/src/core/spaces.js), sans navigateur
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  SPACES, SPACE_IDS, V1_NAV, spaceOf, hiddenSet, visibleSpaces, locate, landingView, tabLanding, barSpaces, isSpace,
} from '../../web/src/core/spaces.js';
import parts from '../../web/src/i18n/parts/fondations.js';

// les vues de la 1.3.3 (id, rôles, épinglée) : ce que main.js enregistre
const V = (id, o = {}) => ({ id, scope: 'campaign', ...o });
const VIEWS = [
  V('dashboard'), V('session'), V('combat'), V('des'), V('voyage'),
  V('moi', { roles: ['gm', 'player'] }), V('fiche', { roles: ['gm', 'player'] }), V('sac', { roles: ['gm', 'player'] }), V('carnet', { roles: ['gm', 'player'] }),
  V('collections', { roles: ['gm', 'player'] }), V('objectifs', { roles: ['gm', 'player'] }),
  V('wiki'), V('activite'), V('quetes'), V('chronologie'), V('butin'), V('rumeurs'), V('citations'), V('relations'), V('documents'),
  V('boite', { roles: ['gm', 'player'] }), V('pantheon'), V('succes'), V('armoiries'), V('livre'),
  V('carte'), V('expeditions'), V('dispos'),
  V('ecran-mj', { roles: ['gm'] }), V('preparation', { roles: ['gm'] }), V('rencontres', { roles: ['gm'] }), V('generateurs', { roles: ['gm'] }),
  V('regles'), V('recherche'), V('claude', { roles: ['gm', 'player'] }), V('aide'), V('settings', { scope: 'any', pinned: true }),
  V('e'), V('accueil'), V('campaigns', { scope: 'global' }), V('login', { scope: 'global' }),
];

test('espaces : six espaces, chaque écran de la 1.3.3 dans un seul espace', () => {
  assert.deepEqual(SPACE_IDS, ['soir', 'perso', 'compagnie', 'marches', 'mj', 'plus']);
  const seen = new Map();
  for (const s of SPACES) for (const tab of s.tabs) for (const id of (typeof tab === 'string' ? [tab] : tab.views)) {
    assert.ok(!seen.has(id), `${id} dans ${seen.get(id)} et ${s.id}`);
    seen.set(id, s.id);
  }
  for (const id of V1_NAV) assert.ok(seen.has(id), `écran 1.x sans espace : ${id}`);
  for (const id of ['sac', 'collections', 'objectifs', 'livre']) assert.ok(seen.has(id), `écran caché en 1.x maintenant rangé : ${id}`);
  assert.equal(spaceOf('rumeurs'), 'compagnie');
  assert.equal(spaceOf('expeditions'), 'marches');
  assert.equal(spaceOf('pantheon'), 'compagnie');
  assert.equal(spaceOf('e'), 'compagnie', 'fiche du wiki rattachée à Compagnie');
  assert.equal(spaceOf('inconnue'), null);
  assert.equal(spaceOf({ id: 'sorts', space: 'perso' }), 'perso', 'une vue peut déclarer son espace');
  assert.ok(isSpace('marches') && !isSpace('wiki'));
});

test('espaces : regroupements demandés (Prochaines sorties, Salle des trophées, Compagnie)', () => {
  const comp = SPACES.find((s) => s.id === 'compagnie');
  for (const id of ['citations', 'rumeurs', 'relations', 'activite']) assert.ok(comp.tabs.includes(id), id);
  const trophees = comp.tabs.find((t) => t.id === 'trophees');
  assert.deepEqual(trophees.views, ['pantheon', 'succes', 'armoiries']);
  const sorties = SPACES.find((s) => s.id === 'marches').tabs.find((t) => t.id === 'sorties');
  assert.deepEqual(sorties.views, ['expeditions', 'dispos']);
});

test('espaces visibles selon le rôle : joueur, MJ, invité', () => {
  const ids = (role) => visibleSpaces({ views: VIEWS, role }).map((s) => s.id);
  assert.deepEqual(ids('player'), ['soir', 'perso', 'compagnie', 'marches', 'plus']);
  assert.deepEqual(ids('gm'), ['soir', 'perso', 'compagnie', 'marches', 'mj', 'plus']);
  assert.deepEqual(ids('guest'), ['soir', 'compagnie', 'marches', 'plus'], 'l’invité n’a ni Personnage ni MJ');
  const guestPlus = visibleSpaces({ views: VIEWS, role: 'guest' }).find((s) => s.id === 'plus');
  assert.ok(!guestPlus.tabs.some((t) => t.id === 'claude'), 'pas de Claude pour l’invité');
  // barre du téléphone : cinq entrées au plus ; le MJ y garde « MJ », « Plus » passe dans le menu
  assert.deepEqual(barSpaces(visibleSpaces({ views: VIEWS, role: 'gm' })).map((s) => s.id), ['soir', 'perso', 'compagnie', 'marches', 'mj']);
  assert.deepEqual(barSpaces(visibleSpaces({ views: VIEWS, role: 'player' })).map((s) => s.id), ['soir', 'perso', 'compagnie', 'marches', 'plus']);
});

test('réglage « onglets visibles » : relu depuis la 1.x, puis hiddenTabs (2.0) ; Réglages toujours là', () => {
  assert.deepEqual([...hiddenSet({})], []);
  // 1.x : liste des onglets visibles ; les écrans qui n'étaient pas dans la navigation restent visibles
  const v1 = hiddenSet({ tabs: ['dashboard', 'fiche', 'wiki', 'settings'] });
  assert.ok(v1.has('rumeurs') && v1.has('carte') && !v1.has('wiki') && !v1.has('sac') && !v1.has('collections'));
  const sp = visibleSpaces({ views: VIEWS, role: 'player', prefs: { tabs: ['dashboard', 'fiche', 'wiki', 'settings'] } });
  assert.deepEqual(sp.find((s) => s.id === 'compagnie').tabs.map((t) => t.id), ['wiki', 'livre']);
  assert.deepEqual(sp.find((s) => s.id === 'plus').tabs.map((t) => t.id), ['settings']);
  assert.ok(!sp.some((s) => s.id === 'marches'), 'un espace sans écran visible disparaît');
  // 2.0 : hiddenTabs l'emporte ; settings (épinglé) ne peut pas être masqué
  const sp2 = visibleSpaces({ views: VIEWS, role: 'player', prefs: { tabs: ['dashboard'], hiddenTabs: ['rumeurs', 'settings', 'dispos'] } });
  const comp = sp2.find((s) => s.id === 'compagnie');
  assert.ok(!comp.tabs.some((t) => t.id === 'rumeurs') && comp.tabs.some((t) => t.id === 'wiki'));
  assert.ok(sp2.find((s) => s.id === 'plus').tabs.some((t) => t.id === 'settings'), 'Réglages restent accessibles');
  assert.deepEqual(sp2.find((s) => s.id === 'marches').tabs.find((t) => t.id === 'sorties').views.map((v) => v.id), ['expeditions']);
});

test('arrivée dans un espace : dernier écran ouvert, sinon le premier ; onglet à plusieurs écrans', () => {
  const sp = visibleSpaces({ views: VIEWS, role: 'player' });
  const comp = sp.find((s) => s.id === 'compagnie');
  assert.equal(landingView(comp, {}), 'wiki');
  assert.equal(landingView(comp, { compagnie: 'rumeurs' }), 'rumeurs');
  assert.equal(landingView(comp, { compagnie: 'ecran-mj' }), 'wiki', 'un écran qui n’est pas dans l’espace est ignoré');
  const at = locate(sp, 'succes');
  assert.equal(at.space.id, 'compagnie');
  assert.equal(at.tab.id, 'trophees');
  assert.equal(tabLanding(at.tab, {}), 'pantheon');
  assert.equal(tabLanding(at.tab, { 'tab:trophees': 'armoiries' }), 'armoiries');
  assert.equal(locate(sp, 'e').tab.id, 'wiki', 'la fiche d’une entrée allume l’onglet Base commune');
  assert.equal(locate(sp, 'ecran-mj'), null, 'écran du MJ invisible pour un joueur');
});

test('une vue des chantiers suivants peut déclarer son espace et sa place', () => {
  const views = [...VIEWS, V('sorts', { space: 'perso', spaceAfter: 'fiche', roles: ['gm', 'player'] }), V('ville', { space: 'marches' })];
  const sp = visibleSpaces({ views, role: 'player' });
  assert.deepEqual(sp.find((s) => s.id === 'perso').tabs.slice(0, 3).map((t) => t.id), ['fiche', 'sorts', 'sac']);
  assert.equal(sp.find((s) => s.id === 'marches').tabs.at(-1).id, 'ville');
});

test('textes des fondations : FR et EN complets (espaces, onglets, visite)', () => {
  for (const s of SPACE_IDS) for (const k of ['', '.short', '.desc']) {
    assert.ok(parts.fr[`fd.space.${s}${k}`], `fr fd.space.${s}${k}`);
    assert.ok(parts.en[`fd.space.${s}${k}`], `en fd.space.${s}${k}`);
  }
  for (const k of ['trophees', 'sorties', 'dashboard', 'session', 'moi']) assert.ok(parts.fr['fd.tab.' + k] && parts.en['fd.tab.' + k]);
  for (const n of [1, 2, 3]) assert.ok(parts.fr[`fd.tour.${n}.t`] && parts.en[`fd.tour.${n}.t`]);
  // pas de marque dans les textes ni dans index.html (audit : « D&D 2024 » dans la description)
  const html = fs.readFileSync(new URL('../../web/index.html', import.meta.url), 'utf8');
  for (const txt of [html, JSON.stringify(parts)]) assert.ok(!/D&(amp;)?D|Dungeons/i.test(txt), 'aucune marque');
});

test('thèmes : Registre et Registre de nuit déclarés, choisis par « Automatique » ; anciennes primitives reliées aux rôles 4.0', async () => {
  const src = fs.readFileSync(new URL('../../web/src/core/theme.js', import.meta.url), 'utf8');
  assert.match(src, /id: 'registre', group: 'neutre', motif: 'sceau', dark: false/);
  assert.match(src, /id: 'registre-nuit', group: 'neutre', motif: 'sceau', dark: true/);
  assert.match(src, /AUTO = \{ light: 'registre', dark: 'registre-nuit' \}/);
  // 4.0 (socle-v4) : plus de feuille par thème ; 4.0 premium (premium-socle) : la couche de correspondance relie chaque
  // ancienne primitive à un rôle du contrat (correspondance.css), les rôles viennent de la feuille de l'apparence (topo.css)
  const css = ['socle.css', 'topo.css', 'correspondance.css'].map((f) => fs.readFileSync(new URL('../../web/src/styles/apparences/' + f, import.meta.url), 'utf8')).join('\n');
  for (const v of ['--bg', '--surface', '--ink', '--muted', '--brand', '--brand-ink', '--header-bg', '--tab-on', '--nav-bg', '--focus', '--font-title', '--font-body']) assert.ok(css.includes(v + ':'), `socle.css, topo.css, correspondance.css : ${v}`);
  // polices de l'outil et d'Atlas auto-hébergées (licence libre citée)
  const fonts = fs.readFileSync(new URL('../../web/fonts/fonts.css', import.meta.url), 'utf8');
  assert.match(fonts, /Instrument Sans/);
  assert.match(fonts, /Literata/);
  const lic = fs.readFileSync(new URL('../../web/fonts/LICENCES.md', import.meta.url), 'utf8');
  assert.match(lic, /Instrument Sans \(variable\) — OFL-1\.1/);
});

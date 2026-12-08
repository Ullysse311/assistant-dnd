// Lot 3 (UX2) « Navigation par hubs » : logique pure des espaces à hub (web/src/core/spaces.js) et des préférences de
// navigation (shared/hubs.js) — épingles, onglets montrés, récents, dernières visites —, sans navigateur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visibleSpaces, locate, landingView } from '../../web/src/core/spaces.js';
import { shownTabs, pinnedTabIds, togglePin, defaultPins, PINS_MAX } from '../../web/src/core/epingles.js';
import {
  HUB_SPACES, HUB_RUBRICS, HUB_PINS, RECENTS_MAX, cleanHubPins, cleanHubSeen, cleanRecents, pushRecent, parseSeen, seenParam,
  sanitizeNavPrefs, isHubSpace,
} from '../../shared/hubs.js';
import parts from '../../web/src/i18n/parts/hubs-mises-en-page.js';

const V = (id, o = {}) => ({ id, scope: 'campaign', ...o });
const BASE = [
  V('dashboard'), V('fiche', { roles: ['gm', 'player'] }),
  V('wiki'), V('activite'), V('quetes'), V('chronologie'), V('butin'), V('rumeurs'), V('citations'), V('relations'), V('documents'),
  V('boite', { roles: ['gm', 'player'] }), V('pantheon'), V('succes'), V('armoiries'), V('livre'),
  V('ecran-mj', { roles: ['gm'] }), V('preparation', { roles: ['gm'] }), V('rencontres', { roles: ['gm'] }), V('generateurs', { roles: ['gm'] }),
  V('regles'), V('aide'), V('settings', { scope: 'any' }), V('e'),
];
// les écrans des hubs (views/compagnie.js, views/mj.js : `hub: true`, rattachés à leur espace)
const HUBS = [V('compagnie', { hub: true, space: 'compagnie', nav: false }), V('mj', { hub: true, space: 'mj', nav: false, roles: ['gm'] })];
const VIEWS = [...BASE, ...HUBS];
const space = (id, role = 'player', views = VIEWS, prefs) => visibleSpaces({ views, role, prefs }).find((s) => s.id === id);

test('hubs : Compagnie et MJ ont un hub quand son écran est enregistré et permis ; l’écran du hub n’est pas un onglet', () => {
  assert.deepEqual([...HUB_SPACES], ['compagnie', 'mj']);
  assert.ok(isHubSpace('compagnie') && !isHubSpace('marches'));
  const comp = space('compagnie');
  assert.equal(comp.hub, true);
  assert.ok(!comp.tabs.some((tab) => tab.id === 'compagnie'), 'le hub n’est pas un onglet de plus');
  assert.equal(space('mj', 'gm').hub, true);
  assert.equal(space('mj', 'player'), undefined, 'pas d’espace MJ pour un joueur');
  assert.equal(space('compagnie', 'player', BASE).hub, undefined, 'sans écran de hub : espace comme avant');
  assert.equal(space('marches', 'player', [...VIEWS, V('carte')])?.hub, undefined);
});

test('hubs : adresse de l’espace = son hub (locate), arrivée sur le hub tant qu’aucun écran n’y a été ouvert', () => {
  const sp = visibleSpaces({ views: VIEWS, role: 'player' });
  const here = locate(sp, 'compagnie');
  assert.equal(here.space.id, 'compagnie');
  assert.equal(here.tab, null, 'le hub n’a pas d’onglet : « Tout » est courant');
  assert.equal(locate(sp, 'rumeurs').tab.id, 'rumeurs');
  const comp = sp.find((s) => s.id === 'compagnie');
  assert.equal(landingView(comp, {}), 'compagnie');
  assert.equal(landingView(comp, { compagnie: 'rumeurs' }), 'rumeurs', 'mémoire de l’espace gardée');
  assert.equal(landingView(space('compagnie', 'player', BASE), {}), 'wiki', 'sans hub : premier écran');
});

test('hubs : quatre onglets épinglés (les quatre premiers par défaut), l’onglet courant montré, « Tout » pour le reste', () => {
  assert.equal(PINS_MAX, HUB_PINS);
  const comp = space('compagnie');
  assert.deepEqual(defaultPins(comp), ['wiki', 'activite', 'quetes', 'chronologie']);
  assert.deepEqual(pinnedTabIds(comp, null), defaultPins(comp));
  assert.deepEqual(pinnedTabIds(comp, { compagnie: ['rumeurs', 'inconnu', 'wiki'] }), ['rumeurs', 'wiki'], 'onglet inconnu ou caché écarté');
  assert.deepEqual(pinnedTabIds(comp, { compagnie: [] }), [], 'aucune épingle : choix respecté');
  const ids = (list) => list.map((x) => x.tab.id + (x.pinned ? '' : '+'));
  assert.deepEqual(ids(shownTabs(comp, null)), ['wiki', 'activite', 'quetes', 'chronologie']);
  assert.deepEqual(ids(shownTabs(comp, null, 'citations')), ['wiki', 'activite', 'quetes', 'chronologie', 'citations+'], 'écran affiché non épinglé : son onglet reste visible');
  assert.deepEqual(ids(shownTabs(comp, { compagnie: ['livre', 'wiki'] }, 'trophees')), ['wiki', 'trophees+', 'livre'], 'ordre de l’espace');
  // espace sans hub : tous les onglets
  const plus = space('plus');
  assert.equal(shownTabs(plus, null).length, plus.tabs.length);
});

test('hubs : épingler, retirer, plein à quatre', () => {
  const comp = space('compagnie');
  assert.equal(togglePin(comp, null, 'rumeurs'), null, 'déjà quatre : refus (le client explique)');
  const less = togglePin(comp, null, 'chronologie');
  assert.deepEqual(less, ['wiki', 'activite', 'quetes']);
  assert.deepEqual(togglePin(comp, { compagnie: less }, 'rumeurs'), ['wiki', 'activite', 'quetes', 'rumeurs']);
  assert.deepEqual(togglePin(comp, { compagnie: ['livre'] }, 'wiki'), ['wiki', 'livre'], 'rangé dans l’ordre de l’espace');
  assert.deepEqual(togglePin(comp, null, 'wiki', true), defaultPins(comp), 'déjà épinglé : inchangé');
  assert.deepEqual(togglePin(comp, { compagnie: ['wiki'] }, 'wiki', false), []);
});

test('préférences de navigation : épingles et dernières visites nettoyées', () => {
  assert.deepEqual(cleanHubPins({ compagnie: ['wiki', 'wiki', 'BAD', 'quetes', 'a', 'b', 'c'], mj: 'x', autre: ['wiki'] }), { compagnie: ['wiki', 'quetes', 'a', 'b'] });
  assert.equal(cleanHubPins('x'), null);
  assert.deepEqual(cleanHubSeen({ wiki: '2026-12-01T10:00:00Z', quetes: '2026-12-01T10:00:00.123Z', x: 'hier', 'A B': '2026-12-01T10:00Z' }), { wiki: '2026-12-01T10:00:00Z', quetes: '2026-12-01T10:00:00.123Z' });
  const big = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`r${i}`, '2026-12-01T10:00:00Z']));
  assert.equal(Object.keys(cleanHubSeen(big)).length, 40);
  const p = sanitizeNavPrefs({ theme: 'x', hubPins: { mj: ['ecran-mj'] }, hubSeen: null, navAt: '12.7', recents: [{ v: 'wiki' }] });
  assert.equal(p.theme, 'x', 'les autres clés restent');
  assert.deepEqual(p.hubPins, { mj: ['ecran-mj'] });
  assert.equal(p.hubSeen, null, 'null permis : rien de réglé');
  assert.equal(p.navAt, 13);
  assert.deepEqual(p.recents, [{ v: 'wiki', at: null }]);
  assert.equal(sanitizeNavPrefs({ navAt: -4 }).navAt, 0);
});

test('récents : huit au plus, le plus récent d’abord, le même écran ou la même fiche remonte (titre gardé)', () => {
  let list = [];
  const at = (i) => `2026-12-01T10:${String(i).padStart(2, '0')}:00Z`;
  list = pushRecent(list, { v: 'wiki', id: 'abc', t: 'Aubergiste' }, at(1));
  list = pushRecent(list, { v: 'quetes' }, at(2));
  assert.deepEqual(list.map((r) => r.v), ['quetes', 'wiki']);
  list = pushRecent(list, { v: 'wiki', id: 'abc' }, at(3));
  assert.deepEqual(list.map((r) => r.v), ['wiki', 'quetes'], 'la fiche rouverte remonte');
  assert.equal(list[0].t, 'Aubergiste', 'titre déjà connu gardé');
  assert.equal(list[0].at, at(3));
  list = pushRecent(list, { v: 'wiki', id: 'def', t: 'Forgeronne' }, at(4));
  assert.equal(list.length, 3, 'autre fiche du même écran : entrée à part');
  for (let i = 0; i < 12; i++) list = pushRecent(list, { v: `ecran-${i}` }, at(10 + i));
  assert.equal(list.length, RECENTS_MAX);
  assert.equal(list[0].v, 'ecran-11');
  // nettoyage : titre borné, sans caractère de contrôle, identifiants valides
  const c = cleanRecents([{ v: 'wiki', id: 'x y', t: 'a\u0007b'.padEnd(200, 'c'), at: 'hier' }, { v: 'BAD' }, 'x']);
  assert.equal(c.length, 1);
  assert.equal(c[0].id, undefined);
  assert.equal(c[0].t.length, 80);
  assert.ok(!c[0].t.includes('\u0007'));
  assert.equal(c[0].at, null);
});

test('dernières visites : paramètre « seen » de la route (aller-retour, rubriques du hub seulement)', () => {
  const seen = { wiki: '2026-12-01T10:00:00Z', quetes: '2026-12-02T10:00:00Z', ecran: '2026-12-02T10:00:00Z', rumeurs: 'hier' };
  const s = seenParam('compagnie', seen);
  assert.equal(s, 'wiki:2026-12-01T10:00:00Z,quetes:2026-12-02T10:00:00Z');
  assert.deepEqual(parseSeen('compagnie', s), { wiki: '2026-12-01T10:00:00Z', quetes: '2026-12-02T10:00:00Z' });
  assert.deepEqual(parseSeen('mj', s), {}, 'rubriques d’un autre hub ignorées');
  assert.deepEqual(parseSeen('compagnie', 'wiki,quetes:,:2026-12-01T10:00:00Z'), {});
  assert.deepEqual(parseSeen('inconnu', s), {});
});

test('hubs : chaque rubrique comptée est un onglet de son espace (ou un écran rattaché) et a sa description FR et EN', () => {
  const extra = { compagnie: ['suivants'], mj: ['ambiance', 'scenes'] }; // écrans de modules qui déclarent leur espace
  for (const sp of HUB_SPACES) {
    const tabs = space(sp, 'gm').tabs.map((tab) => tab.id);
    for (const [id, r] of Object.entries(HUB_RUBRICS[sp])) {
      assert.ok(tabs.includes(id) || extra[sp].includes(id), `${sp}/${id} : onglet inconnu`);
      assert.ok(Array.isArray(r.types) && r.types.length, `${sp}/${id} : types`);
    }
    for (const id of tabs) assert.ok(parts.fr[`hub.d.${id}`] && parts.en[`hub.d.${id}`], `description du hub manquante : hub.d.${id}`);
  }
  assert.deepEqual(Object.keys(parts.fr), Object.keys(parts.en), 'mêmes clés FR et EN');
});

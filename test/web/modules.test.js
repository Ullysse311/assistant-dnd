// Modules activables et vocabulaire (2.6, A14), côté client et sans navigateur : textes de chaque module à parité,
// mots par défaut alignés sur les traductions, navigation sans les écrans éteints, vocabulaire branché sur t().
import { test } from 'node:test';
import assert from 'node:assert/strict';
// setLang écrit la langue sur <html> : un document minimal suffit
globalThis.document ??= { documentElement: { lang: '' } };
const { provideDicts, setLang, t } = await import('../../web/src/core/i18n.js');
const { setCampaignModules, viewOn, widgetOn, moduleOn, viewOffCause } = await import('../../web/src/core/modules.js');
import { visibleSpaces } from '../../web/src/core/spaces.js';
import { MODULES, VOCAB_DEFAULTS, applyPreset } from '../../shared/modules.js';
import fr from '../../web/src/i18n/fr.js';
import en from '../../web/src/i18n/en.js';
import mods from '../../web/src/i18n/parts/modules.js';
import fond from '../../web/src/i18n/parts/fondations.js';
import mj from '../../web/src/i18n/parts/mj.js';
import wiki from '../../web/src/i18n/parts/wiki.js';
import outils from '../../web/src/i18n/parts/outils.js';

// wiki.js est au format { clé: [fr, en] } ; les autres { fr: {…}, en: {…} }
const pairs = (p) => (p.fr ? p : { fr: Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v[0]])), en: Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v[1]])) });
const W = pairs(wiki);
provideDicts({ fr: { ...fr, ...fond.fr, ...mj.fr, ...W.fr, ...outils.fr, ...mods.fr }, en: { ...en, ...fond.en, ...mj.en, ...W.en, ...outils.en, ...mods.en } });

test('chaque module a un nom et une description dans les deux langues', () => {
  for (const m of MODULES) {
    for (const L of ['fr', 'en']) {
      assert.ok(mods[L]['mod.' + m.id], `mod.${m.id} (${L})`);
      assert.ok(mods[L]['mod.' + m.id + '.d'], `mod.${m.id}.d (${L})`);
    }
    // le nom de l'interface est celui des messages du serveur
    assert.equal(mods.fr['mod.' + m.id], m.name.fr);
    assert.equal(mods.en['mod.' + m.id], m.name.en);
  }
});

test('mots par défaut du vocabulaire = traductions de l’appli', () => {
  for (const L of ['fr', 'en']) {
    const D = L === 'fr' ? { ...fond.fr, ...mj.fr, ...W.fr } : { ...fond.en, ...mj.en, ...W.en };
    assert.equal(VOCAB_DEFAULTS[L].guild, D['wiki.loot.guild']);
    assert.equal(VOCAB_DEFAULTS[L].expeditions, D['nav.expeditions']);
    assert.equal(VOCAB_DEFAULTS[L].space, D['fd.space.marches']);
  }
});

const VIEWS = ['dashboard', 'carte', 'expeditions', 'dispos', 'butin', 'citations', 'pantheon', 'succes', 'armoiries', 'livre', 'settings', 'claude']
  .map((id) => ({ id, pinned: id === 'settings' }));
const tabsOf = (spaces, id) => spaces.find((s) => s.id === id)?.tabs.map((x) => x.id) || null;

test('navigation : les écrans d’un module éteint disparaissent pour tous, MJ compris', () => {
  const all = visibleSpaces({ views: VIEWS, role: 'gm', prefs: {} });
  assert.deepEqual(tabsOf(all, 'marches'), ['carte', 'sorties']);
  // expéditions seules éteintes : l'onglet réuni garde les disponibilités, sous leur nom
  const s1 = visibleSpaces({ views: VIEWS, role: 'gm', prefs: {}, off: new Set(['expeditions']) });
  assert.deepEqual(tabsOf(s1, 'marches'), ['carte', 'dispos']);
  // campagne classique : les Marches ne gardent que la carte
  const s2 = visibleSpaces({ views: VIEWS, role: 'player', prefs: {}, off: ['expeditions', 'dispos'] });
  assert.deepEqual(tabsOf(s2, 'marches'), ['carte']);
  // trophées, citations, livre éteints : l'onglet et les écrans partent ; les réglages (épinglés) restent
  const s3 = visibleSpaces({ views: VIEWS, role: 'gm', prefs: { hiddenTabs: ['settings'] }, off: ['pantheon', 'succes', 'armoiries', 'citations', 'livre'] });
  assert.deepEqual(tabsOf(s3, 'compagnie'), ['butin']);
  assert.deepEqual(tabsOf(s3, 'plus'), ['claude', 'settings']);
});

test('état de la campagne affichée : écrans, modules de l’accueil, cause d’extinction', () => {
  setCampaignModules({ modules: { off: ['butin', 'citations'] } }, 'c1');
  assert.equal(viewOn('butin'), false);
  assert.equal(viewOn('citations'), false);
  assert.equal(viewOn('carte'), true);
  assert.equal(widgetOn('citations'), false);
  assert.equal(moduleOn('marchand'), false, 'un enfant s’éteint avec son parent');
  assert.equal(moduleOn(null), true);
  assert.equal(viewOffCause('butin'), 'butin');
  assert.equal(viewOffCause('carte'), null);
  // même campagne, autre liste : il faut relire les données ; autre campagne : non
  assert.equal(setCampaignModules({ modules: { off: ['citations'] } }, 'c1'), true);
  assert.equal(setCampaignModules({ modules: { off: ['citations'] } }, 'c1'), false, 'même liste');
  assert.equal(setCampaignModules({ modules: { off: [] } }, 'c2'), false);
  setCampaignModules(null);
  assert.equal(viewOn('butin'), true, 'hors campagne : tout est là');
});

test('vocabulaire : titres, espace, {Tithe} et {guild} dans les deux langues', () => {
  setLang('fr');
  setCampaignModules({});
  // sans réglage : rien ne change (et le vieux « Dîme de la guilde la guilde » disparaît)
  assert.equal(t('nav.expeditions'), 'Expéditions');
  assert.equal(t('fd.space.marches'), 'Marches');
  assert.equal(t('outils.camp.tithe'), 'Dîme de la guilde (%)');
  assert.equal(t('wiki.loot.tithe', { guild: 'la guilde', pct: '10' }), 'Dîme de la guilde (10 %)');
  // vocabulaire choisi
  setCampaignModules({ guildName: 'HAAG', vocab: { fr: { tithe: 'impôt', expeditions: 'Séances', space: 'Royaume' }, en: { tithe: 'tax', expeditions: 'Sessions' } } });
  assert.equal(t('nav.expeditions'), 'Séances');
  assert.equal(t('mj.w.expeditions.title'), 'Séances');
  assert.equal(t('fd.space.marches'), 'Royaume');
  assert.equal(t('wiki.loot.tithePct', { guild: 'HAAG' }), 'Impôt de HAAG (%)');
  assert.equal(t('wiki.loot.tithe', { guild: 'Aube d’argent', pct: '5' }), 'Impôt d’Aube d’argent (5 %)', 'élision devant une voyelle');
  setLang('en');
  assert.equal(t('nav.expeditions'), 'Sessions');
  assert.equal(t('fd.space.marches'), 'Marches', 'pas de mot anglais choisi : le mot de l’appli');
  assert.equal(t('outils.camp.tithe'), 'Tax for HAAG (%)', 'la guilde se replie sur settings.guildName');
  // campagne classique : sans expéditions, l'espace prend un nom neutre
  setCampaignModules({ modules: { off: applyPreset([], 'classic') } });
  assert.equal(t('fd.space.marches'), 'World');
  setLang('fr');
  assert.equal(t('fd.space.marches'), 'Monde');
  setCampaignModules(null);
  assert.equal(t('fd.space.marches'), 'Marches');
});

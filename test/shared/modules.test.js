// 2.6 (A14) : modules activables par campagne et vocabulaire (shared/modules.js, logique pure)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MODULES, MODULE_IDS, WM_MODULES, PRESETS, cleanModules, cleanOff, offList, offModules, isOn, offViews, offWidgets, offTypes, offTools, offNotifs,
  moduleOfView, moduleOfWidget, moduleOfType, moduleOfTool, moduleOfNotif, applyPreset, presetsOf, toggleOff,
  VOCAB_KEYS, VOCAB_MAX, cleanVocab, cleanWord, vocabWord, capFirst, offMessage, offMessageEn,
} from '../../shared/modules.js';
import { TYPES } from '../../server/services/entries.js';

test('sans réglage, rien n’est désactivé : une campagne existante ne voit rien changer', () => {
  for (const s of [undefined, null, {}, { modules: null }, { modules: {} }, { lang: 'fr', tithe: 0.1 }]) {
    assert.equal(offModules(s).size, 0);
    for (const id of MODULE_IDS) assert.equal(isOn(s, id), true);
    assert.equal(offViews(s).size + offWidgets(s).size + offTypes(s).size + offTools(s).size, 0);
  }
  assert.equal(isOn({ modules: { off: ['rumeurs'] } }, null), true, 'ce qui n’appartient à aucun module reste là');
});

test('catalogue : identifiants uniques, parents connus, chaque vue, type et outil dans un seul module', () => {
  assert.equal(new Set(MODULE_IDS).size, MODULE_IDS.length);
  for (const m of MODULES) {
    assert.match(m.id, /^[a-z]+$/);
    assert.ok(m.name.fr && m.name.en, m.id);
    if (m.parent) assert.ok(MODULE_IDS.includes(m.parent), `${m.id} : parent ${m.parent}`);
    for (const t of m.types) assert.ok(TYPES.includes(t), `type inconnu ${t}`);
  }
  for (const field of ['views', 'widgets', 'types', 'tools']) {
    const all = MODULES.flatMap((m) => m[field]);
    assert.equal(new Set(all).size, all.length, `${field} en double`);
  }
  assert.equal(moduleOfView('expeditions'), 'expeditions');
  assert.equal(moduleOfView('dispos'), 'dispos');
  assert.equal(moduleOfView('fiche'), null);
  assert.equal(moduleOfWidget('collection'), 'registres');
  assert.equal(moduleOfType('calendar'), 'dispos');
  assert.equal(moduleOfType('note'), null);
  assert.equal(moduleOfTool('buy_from_shop'), 'marchand');
  assert.equal(moduleOfTool('roll_dice'), null);
  assert.equal(moduleOfNotif('expedition'), 'expeditions');
  // les outils de base (fiche, wiki, combat, dés, règles, carte) ne sont dans aucun module
  for (const v of ['dashboard', 'fiche', 'sac', 'wiki', 'quetes', 'combat', 'des', 'carte', 'regles', 'settings', 'ecran-mj']) assert.equal(moduleOfView(v), null, v);
});

test('réglage propre : identifiants inconnus écartés, ordre du catalogue, liste simple acceptée', () => {
  assert.deepEqual(cleanModules({ off: ['rumeurs', 'zzz', 'expeditions', 'rumeurs'] }), { off: ['expeditions', 'rumeurs'] });
  assert.deepEqual(cleanModules(['slack', 'butin']), { off: ['butin', 'slack'] });
  assert.deepEqual(cleanModules({}), { off: [] });
  assert.equal(cleanModules('rumeurs'), null);
  assert.equal(cleanModules({ off: 'rumeurs' }), null);
  assert.deepEqual(cleanOff(null), []);
  assert.deepEqual(offList({ modules: ['citations'] }), ['citations']);
});

test('un module enfant s’éteint avec son parent et garde son réglage', () => {
  const s = { modules: { off: ['expeditions'] } };
  assert.equal(isOn(s, 'equite'), false, 'équité des sorties sans expéditions');
  assert.deepEqual(offList(s), ['expeditions'], 'le réglage de l’enfant n’est pas écrit');
  const b = { modules: { off: ['butin'] } };
  assert.equal(isOn(b, 'dime'), false);
  assert.equal(isOn(b, 'marchand'), false);
  assert.ok(offTypes(b).has('shop') && offTypes(b).has('loot'));
  assert.ok(offTools(b).has('buy_from_shop'));
  // l'enfant seul : le parent reste
  const d = { modules: { off: ['dime'] } };
  assert.equal(isOn(d, 'butin'), true);
  assert.equal(isOn(d, 'dime'), false);
});

test('vues, modules de l’accueil, types, outils et notifications d’un module éteint', () => {
  const s = { modules: { off: ['expeditions', 'dispos', 'registres', 'intermedes'] } };
  assert.deepEqual([...offViews(s)].sort(), ['collections', 'dispos', 'expeditions', 'intermedes']);
  assert.deepEqual([...offWidgets(s)].sort(), ['collection', 'dispos', 'expeditions']);
  assert.deepEqual([...offTypes(s)].sort(), ['calendar', 'collection', 'collection_item', 'downtime', 'expedition']);
  // 3.1 (outils-claude) : créneaux (module dispos) et intermèdes ont leurs outils du connecteur, éteints avec le module
  assert.deepEqual([...offTools(s)].sort(), ['add_register_entry', 'answer_slots', 'downtime', 'expedition_report_context', 'list_registers', 'propose_slots']);
  assert.ok(offNotifs(s).has('expedition') && offNotifs(s).has('downtime'));
  // revue serveur (2.10) : MJ de la sortie nommé ou retiré, passation : des avis des expéditions
  assert.ok(offNotifs(s).has('exp_gm') && offNotifs(s).has('handover'));
});

test('préréglages : classique éteint la famille West Marches, West Marches la rallume, Tout rallume tout', () => {
  // 4.0 (table-joueurs) : préréglage « Entre joueurs » (famille West Marches et outils du MJ éteints)
  assert.deepEqual(PRESETS, ['classic', 'wm', 'all', 'joueurs']);
  assert.deepEqual(applyPreset(['rumeurs'], 'joueurs'), [...WM_MODULES, 'suivants', 'scenes', 'ambiance', 'rumeurs'], 'les autres réglages ne bougent pas');
  assert.deepEqual(presetsOf(applyPreset([], 'joueurs')), ['classic', 'joueurs'], 'classique ne touche pas aux outils du MJ');
  assert.deepEqual(WM_MODULES, ['expeditions', 'equite', 'dispos', 'region', 'intermedes', 'dime']);
  const classic = applyPreset([], 'classic');
  assert.deepEqual(classic, WM_MODULES);
  // les autres réglages du MJ ne bougent pas
  assert.deepEqual(applyPreset(['rumeurs'], 'classic'), [...WM_MODULES, 'rumeurs']);
  assert.deepEqual(applyPreset([...WM_MODULES, 'rumeurs'], 'wm'), ['rumeurs']);
  assert.deepEqual(applyPreset(['rumeurs', 'expeditions'], 'all'), []);
  assert.deepEqual(presetsOf([]), ['wm', 'all']);
  assert.deepEqual(presetsOf(classic), ['classic']);
  assert.deepEqual(presetsOf(['rumeurs']), ['wm'], 'West Marches avec un module de plus éteint');
  assert.deepEqual(presetsOf(['expeditions']), [], 'réglage personnalisé');
  assert.deepEqual(toggleOff(['rumeurs'], 'expeditions', false), ['expeditions', 'rumeurs']);
  assert.deepEqual(toggleOff(['rumeurs', 'expeditions'], 'rumeurs', true), ['expeditions']);
  assert.deepEqual(toggleOff([], 'inconnu', false), []);
});

test('vocabulaire : une valeur par langue, nettoyée et bornée, repli sur le nom de la guilde', () => {
  assert.deepEqual(VOCAB_KEYS, ['guild', 'tithe', 'expeditions', 'space']);
  assert.deepEqual(cleanVocab({ fr: { guild: '  la Compagnie\u0007 du Loup ', tithe: '', expeditions: 'Sorties', zzz: 'x' }, en: { guild: 'the Wolf Company' }, de: { guild: 'x' } }),
    { fr: { guild: 'la Compagnie du Loup', expeditions: 'Sorties' }, en: { guild: 'the Wolf Company' } });
  assert.deepEqual(cleanVocab(null), {}, 'null efface');
  assert.equal(cleanVocab('Sorties'), null);
  assert.equal(cleanWord('x'.repeat(80)).length, VOCAB_MAX);
  assert.equal(cleanWord(12), '');
  const s = { guildName: 'HAAG', vocab: { fr: { tithe: 'prélèvement', guild: 'la Compagnie' }, en: { tithe: 'cut' } } };
  assert.equal(vocabWord(s, 'guild', 'fr'), 'la Compagnie');
  assert.equal(vocabWord(s, 'guild', 'en'), 'HAAG', 'repli sur le nom propre commun aux deux langues');
  assert.equal(vocabWord(s, 'tithe', 'en'), 'cut');
  assert.equal(vocabWord(s, 'space', 'fr'), null);
  assert.equal(vocabWord({}, 'guild', 'fr'), null);
  assert.equal(capFirst('dîme'), 'Dîme');
  assert.equal(capFirst(''), '');
});

test('message du serveur : français, traduisible en anglais d’après le nom du module', () => {
  const m = offMessage('rumeurs');
  assert.equal(m, 'Module « Rumeurs » désactivé dans cette campagne : le MJ peut le réactiver dans Réglages → Modules.');
  assert.match(offMessageEn('Rumeurs'), /^The “Rumors” module is turned off in this campaign/);
  assert.match(offMessageEn('Claude dans l’appli'), /“Claude in the app”/);
});

test('cause d’un module éteint : lui-même, ou le parent éteint par le MJ', async () => {
  const { offCause } = await import('../../shared/modules.js');
  assert.equal(offCause({ modules: { off: ['butin'] } }, 'marchand'), 'butin');
  assert.equal(offCause({ modules: { off: ['butin', 'marchand'] } }, 'marchand'), 'marchand');
  assert.equal(offCause({ modules: { off: ['rumeurs'] } }, 'rumeurs'), 'rumeurs');
});

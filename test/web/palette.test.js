// Palette de commandes (3.0, UX1, chantier palette-annuler) : analyse pure de la saisie (web/src/core/palette-logic.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCheck, matchViews, analyse, mergeSearch, defaultIndex, step, suggestionsFor, pushRecent, panelTarget, order, checkTerm, MAX_RECENTS,
} from '../../web/src/core/palette-logic.js';

const VIEWS = [
  { id: 'dashboard', names: ['Accueil', 'Home'] },
  { id: 'combat', names: ['Combat', 'Combat'] },
  { id: 'fiche', names: ['Fiche', 'Sheet'] },
  { id: 'sac', names: ['Sac', 'Bag'] },
  { id: 'wiki', names: ['Base commune', 'Shared lore'] },
  { id: 'carte', names: ['Carte', 'Map'] },
  { id: 'regles', names: ['Règles', 'Rules'] },
  { id: 'settings', names: ['Réglages', 'Settings'] },
  { id: 'corbeille', names: ['Corbeille', 'Trash'] },
];
const ENV = { lang: 'fr', views: VIEWS, canAct: true, canRoll: true, sheet: null, names: [] };

test('palette : jets de la fiche en français et en anglais (compétence, sauvegarde, caractéristique, avantage)', () => {
  assert.deepEqual(parseCheck('jet de Discrétion'), { type: 'skill', id: 'stealth', adv: false, dis: false });
  assert.deepEqual(parseCheck('Discrétion'), { type: 'skill', id: 'stealth', adv: false, dis: false });
  assert.deepEqual(parseCheck('stealth check'), { type: 'skill', id: 'stealth', adv: false, dis: false });
  assert.deepEqual(parseCheck('perception avantage'), { type: 'skill', id: 'perception', adv: true, dis: false });
  assert.deepEqual(parseCheck('jet de Perception avec désavantage'), { type: 'skill', id: 'perception', adv: false, dis: true });
  assert.deepEqual(parseCheck('sauvegarde de Sagesse'), { type: 'save', id: 'wis', adv: false, dis: false });
  assert.deepEqual(parseCheck('jet de sauvegarde de Dextérité'), { type: 'save', id: 'dex', adv: false, dis: false });
  assert.deepEqual(parseCheck('wis save'), { type: 'save', id: 'wis', adv: false, dis: false });
  assert.deepEqual(parseCheck('dexterity saving throw adv'), { type: 'save', id: 'dex', adv: true, dis: false });
  assert.deepEqual(parseCheck('test de Force'), { type: 'ability', id: 'str', adv: false, dis: false });
  assert.deepEqual(parseCheck('strength check'), { type: 'ability', id: 'str', adv: false, dis: false });
  // ce qui n'est pas un jet de la fiche
  for (const s of ['force', 'carte', '2d6+3', 'jet de dés', 'js mort', 'jet contre la mort', '', 'gobelin']) assert.equal(parseCheck(s), null, s);
  assert.deepEqual(checkTerm({ type: 'skill', id: 'stealth' }), { en: 'Stealth', fr: 'Discrétion', ab: 'dex' });
  assert.equal(checkTerm({ type: 'save', id: 'wis' }).fr, 'Sagesse');
});

test('palette : navigation par le nom de l’écran (deux langues), ses synonymes et un verbe', () => {
  assert.deepEqual(matchViews('carte', VIEWS)[0], { id: 'carte', score: 100 });
  assert.equal(matchViews('map', VIEWS)[0].id, 'carte');
  assert.equal(matchViews('inventaire', VIEWS)[0].id, 'sac');
  assert.equal(matchViews('inventory', VIEWS)[0].id, 'sac');
  assert.equal(matchViews('aller à la carte', VIEWS)[0].id, 'carte');
  assert.equal(matchViews('open the map', VIEWS)[0].id, 'carte');
  assert.equal(matchViews('base com', VIEWS)[0].id, 'wiki');
  assert.equal(matchViews('pnj', VIEWS)[0].id, 'wiki');
  assert.equal(matchViews('trash', VIEWS)[0].id, 'corbeille');
  // préfixe : les écrans dans l'ordre de la navigation, au plus MAX_VIEWS
  const r = matchViews('r', VIEWS);
  assert.ok(r.length >= 2 && r.length <= 6, JSON.stringify(r));
  assert.deepEqual(matchViews('', VIEWS), []);
  assert.deepEqual(matchViews('zzz', VIEWS), []);
  // un écran absent de la liste (rôle, module éteint) n'est jamais proposé
  assert.ok(!matchViews('écran du mj', VIEWS).length);
});

test('palette : commandes de la fiche (analyseur partagé), dés, groupes et choix par défaut', () => {
  let a = analyse('-7 gobelin', ENV);
  assert.equal(a.primary, 'do');
  assert.deepEqual([a.items[0].kind, a.items[0].c, a.items[0].text], ['cmd', 'damage', '-7 gobelin']);
  assert.equal(defaultIndex(a.items), 0);
  a = analyse('soigner 5', ENV);
  assert.equal(a.items[0].c, 'heal', 'soigner 5 est compris (soin)');
  a = analyse('heal 5', { ...ENV, lang: 'en' });
  assert.equal(a.items[0].c, 'heal');
  a = analyse('repos court', ENV);
  assert.deepEqual([a.items[0].c, a.items[0].opensUi], ['shortRest', true]);
  a = analyse('2d6+3', ENV);
  assert.equal(a.primary, 'roll');
  assert.deepEqual([a.items[0].kind, a.items[0].expr], ['roll', '2d6+3']);
  a = analyse('1d20+6 adv', ENV);
  assert.deepEqual([a.items[0].expr, a.items[0].adv], ['1d20+6', true]);
  a = analyse('jet de Discrétion', ENV);
  assert.deepEqual([a.primary, a.items[0].kind, a.items[0].id], ['roll', 'check', 'check:skill:stealth']);
  // un nom d'écran exact passe devant la commande du même mot (« combat » : l'écran, puis le suivi de combat de la fiche)
  a = analyse('combat', ENV);
  assert.deepEqual(a.items.slice(0, 2).map((x) => x.kind), ['nav', 'cmd']);
  assert.equal(a.items[0].view, 'combat');
  // texte libre : seulement « Tout voir dans la recherche », rien de choisi (Entrée = commande inconnue, la barre le dit)
  a = analyse('zzz blabla', ENV);
  assert.deepEqual(a.items.map((x) => x.kind), ['searchPage']);
  assert.equal(defaultIndex(a.items), -1);
  // un invité ou une campagne archivée : ni commande ni dé (le serveur refuserait), navigation et recherche seulement
  const guest = { ...ENV, canAct: false, canRoll: false };
  assert.ok(!analyse('-7 gobelin', guest).items.some((x) => x.kind === 'cmd'));
  assert.ok(!analyse('2d6+3', guest).items.some((x) => x.kind === 'roll'));
  assert.ok(!analyse('jet de Discrétion', guest).items.some((x) => x.kind === 'check'));
  assert.equal(analyse('carte', guest).items[0].view, 'carte');
  // « annule » : l'annulation de la pile commune
  a = analyse('annule', { ...ENV, undo: 'PV de Tobin' });
  assert.deepEqual([a.items[0].kind, a.items[0].label], ['undo', 'PV de Tobin']);
});

test('palette : vide, récents puis suggestions de l’écran, annuler et rétablir', () => {
  const sugg = suggestionsFor('fiche', { lang: 'fr', canAct: true, canRoll: true, hasSheet: true });
  assert.deepEqual(sugg.map((x) => x.sid), ['heal', 'damage', 'shortRest', 'longRest', 'd20']);
  assert.equal(sugg[0].text, 'soin ');
  assert.equal(suggestionsFor('fiche', { lang: 'en', canAct: true, hasSheet: true })[1].text, 'damage ');
  assert.deepEqual(suggestionsFor('fiche', { canAct: false, canRoll: false, hasSheet: true }), []);
  const cb = suggestionsFor('combat', { canRoll: true, combat: { canDrive: true, canHp: true, turnId: 'k1', turnName: 'Gobelin' } });
  assert.deepEqual(cb.map((x) => x.sid), ['next', 'dmg', 'd20']);
  assert.deepEqual([cb[1].target, cb[1].name], ['k1', 'Gobelin']);
  assert.deepEqual(suggestionsFor('combat', { combat: { canDrive: false, canHp: false, turnId: 'k1' } }), []);
  const recents = [{ id: 'go:carte', kind: 'nav', view: 'carte', label: 'Carte' }];
  const a = analyse('', { ...ENV, recents, suggestions: sugg, undo: 'PV de Tobin', redo: 'états de Tobin' });
  assert.deepEqual(a.items.map((x) => x.group), ['recent', 'do', 'do', 'do', 'do', 'do', 'do', 'do']);
  assert.deepEqual(a.items.slice(-2).map((x) => x.kind), ['undo', 'redo']);
  assert.equal(a.items[0].id, 'recent:go:carte');
});

test('palette : résultats de la recherche ajoutés, flèches en boucle, récents, panneau latéral', () => {
  const a = analyse('gob', ENV);
  const found = [{ id: 'e:n1', kind: 'entry', entryId: 'n1', href: '#/c/x/wiki/n1' }, { id: 'srd:monstre:goblin', kind: 'srd', srd: { kind: 'monstre', id: 'goblin' } }];
  const items = mergeSearch(a.items, found, a.primary);
  assert.deepEqual(items.map((x) => x.kind), ['entry', 'srd', 'searchPage']);
  assert.equal(defaultIndex(items), 0, 'un vrai résultat est choisi par défaut');
  // les commandes restent devant la recherche
  const b = analyse('-7 gobelin', ENV);
  assert.equal(mergeSearch(b.items, found, b.primary)[0].kind, 'cmd');
  assert.deepEqual([step(-1, 1, 3), step(-1, -1, 3), step(2, 1, 3), step(0, -1, 3), step(0, 1, 0)], [0, 2, 0, 2, -1]);
  let r = [];
  for (let i = 0; i < 8; i++) r = pushRecent(r, { id: 'go:v' + i, kind: 'nav', view: 'v' + i, group: 'go', score: 80 });
  assert.equal(r.length, MAX_RECENTS);
  assert.equal(r[0].id, 'go:v7');
  assert.ok(!('group' in r[0]) && !('score' in r[0]));
  r = pushRecent(r, { id: 'recent:go:v3', kind: 'nav', view: 'v3' });
  assert.deepEqual(r.slice(0, 2).map((x) => x.id), ['go:v3', 'go:v7']);
  assert.equal(r.filter((x) => x.id === 'go:v3').length, 1);
  assert.equal(pushRecent(r, { id: 's:heal', kind: 'prefill' }).length, r.length, 'une phrase à compléter ne va pas dans les récents');
  assert.deepEqual(panelTarget(found[0]), { type: 'entry', id: 'n1' });
  assert.deepEqual(panelTarget(found[1]), { type: 'rule', id: 'monstre:goblin' });
  assert.deepEqual(panelTarget({ kind: 'char', charId: 'c1' }), { type: 'character', id: 'c1' });
  assert.equal(panelTarget({ kind: 'nav', view: 'carte' }), null);
  assert.deepEqual(order([{ group: 'roll' }, { group: 'go' }, { group: 'recent' }], 'roll').map((x) => x.group), ['recent', 'roll', 'go']);
});

test('palette : « avantage » ou « désavantage » seuls lancent un d20 (deux langues) ; rien pour un invité', () => {
  for (const [q, adv] of [['avantage', true], ['Désavantage', false], ['advantage', true], ['disadvantage', false]]) {
    const a = analyse(q, ENV);
    assert.equal(a.primary, 'roll', q);
    assert.deepEqual({ kind: a.items[0].kind, expr: a.items[0].expr, adv: a.items[0].adv, dis: a.items[0].dis }, { kind: 'roll', expr: '1d20', adv, dis: !adv }, q);
    assert.match(a.items[0].text, /^1d20 (adv|dis)$/);
  }
  // une compétence avec avantage reste un jet de la fiche
  assert.equal(analyse('discrétion avantage', ENV).items[0].kind, 'check');
  assert.notEqual(analyse('avantage', { ...ENV, canAct: false, canRoll: false }).primary, 'roll');
});

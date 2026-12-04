// Chantier Q1 : corrections du test joueur au téléphone (qa2-joueur.md). Logique pure, sans navigateur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../shared/rules/index.js';
import { dist, distText, distNum, usesFeet, setUnits, getUnits } from '../../web/src/core/units.js';
import { explainRows, bonusValueText, signedKey } from '../../web/src/views/_g1-logic.js';

test('J-08 : unités de distance — selon la langue, pieds ou mètres, partout le même format', () => {
  try {
    setUnits('auto');
    assert.equal(getUnits(), 'auto');
    assert.equal(dist(30, { lang: 'fr' }), '9\u00a0m');
    assert.equal(dist(30, { lang: 'en' }), '30\u00a0ft');
    assert.equal(dist(25, { lang: 'fr' }), '7,5\u00a0m');
    assert.equal(dist(25, { lang: 'en', units: 'm' }), '7.5\u00a0m', 'mètres en anglais : point décimal');
    assert.equal(dist(10, { lang: 'fr', sign: true }), '+3\u00a0m');
    assert.equal(dist(-10, { lang: 'en', sign: true }), '−10\u00a0ft');
    setUnits('ft');
    assert.equal(usesFeet('fr'), true);
    assert.equal(dist(30, { lang: 'fr' }), '30\u00a0ft', 'un joueur français qui joue en pieds');
    assert.equal(distText('80/320', { lang: 'fr' }), '80/320\u00a0ft');
    assert.equal(distText('90 feet', { lang: 'fr' }), '90\u00a0ft');
    assert.equal(distText('Self', { lang: 'fr' }), 'Self', 'texte non numérique inchangé');
    setUnits('m');
    assert.equal(dist(30, { lang: 'en' }), '9\u00a0m');
    assert.equal(distText('80/320', { lang: 'fr' }), '24/96\u00a0m');
    assert.equal(distText('20/60 ft.', { lang: 'fr' }), '6/18\u00a0m');
    assert.equal(distText('1 mile', { lang: 'fr' }), '1,5\u00a0km');
    assert.equal(distNum(5, { lang: 'fr' }), '1,5');
    setUnits('nimporte');
    assert.equal(getUnits(), 'auto', 'valeur inconnue : selon la langue');
    // le détail des calculs et la valeur d'un bonus de vitesse suivent la préférence
    const d = R.derive(R.newSheet({ name: 'Tobin', species: 'halfling', class: 'rogue', level: 4 }));
    setUnits('ft');
    assert.equal(explainRows(d, 'speed', 'fr').line, '30 (Halfelin) = 30 ft');
    assert.equal(bonusValueText({ target: 'speed', value: 10 }, 'fr'), '+10\u00a0ft');
    setUnits('m');
    assert.equal(explainRows(d, 'speed', 'en').line, '9 (Halfling) = 9 m');
  } finally { setUnits('auto'); }
});

test('J-14 : PV maximum décomposés selon le SRD, ou « valeur saisie »', () => {
  const tobin = R.derive(R.newSheet({ name: 'Tobin', species: 'halfling', class: 'rogue', level: 4, abilities: { dex: 18, con: 16 } }));
  assert.equal(tobin.hp.max, 35);
  assert.equal(R.explain(tobin.breakdown.hpMax, 'fr'), '8 (Niveau 1 Roublard : d8 au maximum) + 15 (3 × 5 Roublard, fixes) + 12 (4 × Constitution +3) = 35');
  const naine = R.derive(R.newSheet({ name: 'Elowen', species: 'dwarf', class: 'cleric', level: 2, abilities: { con: 12 } }));
  assert.match(R.explain(naine.breakdown.hpMax, 'en'), /\+ 2 \(Dwarven Toughness\) = 17$/);
  const saisie = R.derive(R.newSheet({ name: 'Importé', class: 'monk', level: 5, abilities: { con: 12 }, hp: { max: 40 } }));
  assert.equal(R.explain(saisie.breakdown.hpMax, 'fr'), '40 (Valeur saisie (dés lancés ou fiche importée)) = 40');
  // un bonus sourcé de PV max reste une part à côté
  const bonus = R.derive(R.apply(R.newSheet({ name: 'B', class: 'fighter', level: 1, abilities: { con: 10 } }), 'bonus', { target: 'hpMax', value: 3, label: 'Amulette' }).sheet);
  assert.equal(R.explain(bonus.breakdown.hpMax, 'fr'), '10 (Niveau 1 Guerrier : d10 au maximum) + 3 (Amulette) = 13');
});

test('J-26 : détail des calculs — un modificateur est toujours signé, une base ne l’est pas', () => {
  assert.equal(signedKey('init'), true);
  assert.equal(signedKey('save.dex'), true);
  assert.equal(signedKey('spellAttack'), true);
  assert.equal(signedKey('ac'), false);
  const d = R.derive(R.newSheet({ name: 'Tobin', species: 'halfling', class: 'rogue', level: 4, abilities: { dex: 18 } }));
  assert.equal(explainRows(d, 'save.dex', 'fr').line, '+4 (Dextérité) + 2 (Maîtrise) = +6');
  assert.match(explainRows(d, 'init', 'fr').line, /^\+4 \(Dextérité\)/);
  const weak = R.derive(R.newSheet({ name: 'W', class: 'wizard', abilities: { str: 8 } }));
  assert.equal(explainRows(weak, 'save.str', 'en').line, '−1 (Strength) = −1');
});

test('J-23 : élision française devant une variable (« d’Elowen », « d’Épée courte »), jamais devant une consonne ou un h', async () => {
  const { elide } = await import('../../web/src/core/i18n.js');
  const f = (s, v) => elide(s, v).replace(/\{(\w+)\}/g, (m, k) => v[k]);
  assert.equal(f('La fiche de {name} est prête', { name: 'Elowen' }), 'La fiche d’Elowen est prête');
  assert.equal(f('Dégâts de {name} ({dmg})', { name: 'Épée courte', dmg: '1d6' }), 'Dégâts d’Épée courte (1d6)');
  assert.equal(f('États de {name}', { name: 'Tobin' }), 'États de Tobin');
  assert.equal(f('Taille de {title}', { title: 'Hugo' }), 'Taille de Hugo');
  assert.equal(f('De {name} à toi', { name: 'Iris' }), 'D’Iris à toi');
  assert.equal(f('Garde {name}', { name: 'Arthur' }), 'Garde Arthur', 'pas d’élision au milieu d’un mot');
  assert.equal(f('Pas de {n}', { n: 5 }), 'Pas de 5');
});

test('J-25 / J-22 / J-29 : messages du sac, des emplacements et des réserves', () => {
  let s = R.newSheet({ name: 'Tobin', class: 'rogue', level: 4 });
  s = R.apply(s, 'itemAdd', { name: 'Potion de mal de mer', qty: 3, tracked: true }).sheet;
  const it = s.inventory.find((x) => x.name === 'Potion de mal de mer');
  const r = R.apply(s, 'itemUse', { id: it.id }, { lang: 'fr' });
  assert.equal(r.q, 'Potion de mal de mer : 3 → 2');
  assert.equal(r.msgs.find((m) => m.code === 'item-low').m, 'Plus que 2 dans le sac.');
  assert.equal(R.apply(s, 'itemUse', { id: it.id }, { lang: 'en' }).q, 'Potion de mal de mer: 3 → 2');
  s = R.apply(s, 'itemAdd', { name: 'Anneau de Lefty', qty: 1, cat: 'magic', charges: { value: 3, max: 3 } }).sheet;
  const ring = s.inventory.find((x) => x.name === 'Anneau de Lefty');
  const ch = R.apply(s, 'itemCharges', { id: ring.id, op: 'use' }, { lang: 'fr' });
  assert.deepEqual([ch.q, ch.d], ['Anneau de Lefty : 2/3 charges', '3 → 2']);
  const cleric = R.newSheet({ name: 'Elowen', class: 'cleric', level: 1 });
  const slot = R.apply(cleric, 'useSlot', { level: 1 }, { lang: 'fr' });
  assert.equal(slot.d, '1/2 restant');
  assert.equal(R.apply(slot.sheet, 'useSlot', { level: 1 }, { lang: 'fr' }).d, '0/2 restant');
  // J-29 : une réserve porte le nom du joueur, sans format bilingue
  let mb = R.newSheet({ name: 'Mass Baf', class: 'monk', level: 5 });
  mb = R.apply(mb, 'setResource', { name: 'Pain', nameEn: 'Bread', max: 6, kind: 'stock', value: 3 }).sheet;
  const id = Object.keys(mb.resources).find((k) => mb.resources[k].kind === 'stock');
  assert.ok(id, 'réserve créée');
  assert.equal(R.apply(mb, 'stock', { id, delta: 2 }, { lang: 'fr' }).q, 'Pain +2');
  assert.equal(R.apply(mb, 'stock', { id, delta: 2 }, { lang: 'en' }).q, 'Bread +2');
});

test('J-10 : réserve proposée à la création du carnet ; repas sur place hors réserve', async () => {
  const { suggestStock } = await import('../../web/src/views/_registres-logic.js');
  const { COLLECTION_TEMPLATES } = await import('../../web/src/views/_espace-logic.js');
  const bak = COLLECTION_TEMPLATES.find((x) => x.id === 'boulangeries');
  assert.deepEqual(bak.stockSkip, { obtenu: 'repas' });
  const chars = [
    { id: 'a', sheet: { resources: { focus: { name: 'Points de Credo', max: 5 }, torches: { name: 'Torches', kind: 'stock' } } } },
    { id: 'b', sheet: { resources: { pain: { name: 'Pain', nameEn: 'Bread', kind: 'stock', value: 3, max: 6 } } } },
  ];
  assert.deepEqual(suggestStock(bak, chars, 'a'), { characterId: 'b', resource: 'pain' });
  assert.equal(suggestStock(bak, [chars[0]]), null, 'pas de réserve de pain : rien de présélectionné');
  assert.equal(suggestStock(COLLECTION_TEMPLATES.find((x) => x.id === 'trophees'), chars), null);
});

test('J-15 : l’armure de l’ancienne fiche se relie au sac en un geste, la CA ne change pas', async () => {
  const { legacyArmorItem } = await import('../../web/src/views/_g1-logic.js');
  const s0 = R.newSheet({ name: 'Tobin', species: 'halfling', class: 'rogue', level: 4, abilities: { dex: 18 }, armor: { id: 'studded-leather', name: 'Armure de cuir clouté', base: 12, type: 'light' },
    inventory: [{ id: 'o6', name: 'Armure de cuir clouté', nameEn: 'Studded Leather Armor', qty: 1, cat: 'armor', note: 'portée · CA 12 + Dex' }, { id: 'o7', name: 'Armure de cuir (rechange)', nameEn: 'Leather Armor', qty: 1, cat: 'treasure' }] });
  assert.equal(legacyArmorItem(s0).id, 'o6', 'l’objet du sac du même nom, pas l’armure de rechange');
  const before = R.derive(s0).ac;
  const r = R.apply(s0, 'armorLink', {}, { lang: 'fr' });
  assert.equal(R.derive(r.sheet).ac, before);
  assert.equal(r.sheet.armor, null, 'une seule source de vérité');
  const it = r.sheet.inventory.find((x) => x.id === 'o6');
  assert.equal(it.equipped, true); assert.equal(it.armor.base, 12); assert.equal(it.armor.srd, 'studded-leather');
  assert.equal(r.msgs.length, 0);
  assert.equal(legacyArmorItem(r.sheet), null);
  assert.throws(() => R.apply(r.sheet, 'armorLink', {}), (e) => e.code === 'no-legacy-armor');
});

test('J-31 : plus de nom d’action interne pour un personnage mort', () => {
  const dead = R.apply(R.newSheet({ name: 'Mass', class: 'monk', level: 5, abilities: { con: 10 } }), 'damage', { amount: 200 }).sheet;
  assert.throws(() => R.apply(dead, 'heal', { amount: 5 }), (e) => e.code === 'dead' && !/revive/.test(e.message) && /retour à la vie/.test(e.message));
  assert.throws(() => R.apply(dead, 'heal', { amount: 5 }, { lang: 'en' }), (e) => !/revive action/.test(e.message));
  const back = R.apply(dead, 'revive', { hp: 1 }, { lang: 'fr' });
  assert.equal(back.sheet.hp.current, 1);
});

test('J-36 / J-39 : butin restant ; groupe du soir et soirée oubliée', async () => {
  const { lootLeft, lootTakers } = await import('../../web/src/views/_g1-logic.js');
  const row = { name: 'Lingot', qty: 4, taken: [{ name: 'Tobin', qty: 3 }, { name: 'Mass', qty: 1 }] };
  assert.equal(lootLeft(row), 0); assert.equal(lootTakers(row), 'Tobin (3), Mass (1)');
  assert.equal(lootLeft({ name: 'Bague' }), 1); assert.equal(lootTakers({ name: 'Bague' }), '');
  const { partyFor } = await import('../../web/src/views/_marches-logic.js');
  const chars = [
    { id: 'elo', ownerId: 'julien', status: 'active', updatedAt: '2026-12-04T10:00:00Z' },
    { id: 'tob', ownerId: 'julien', status: 'active', updatedAt: '2026-12-01T10:00:00Z', active: true },
    { id: 'mb', ownerId: 'remy', status: 'active', updatedAt: '2026-12-02T10:00:00Z' },
  ];
  const p = partyFor({ chars });
  assert.deepEqual(p.list.map((c) => c.id).sort(), ['mb', 'tob'], 'le personnage choisi par Julien, pas le plus récent');
  assert.deepEqual(p.others.map((c) => c.id), ['elo']);
  const { inPlay } = await import('../../web/src/views/_soiree-logic.js');
  const now = Date.parse('2026-12-05T12:00:00Z');
  const s = { data: { status: 'live', present: ['u1'], startedAt: '2026-12-05T08:00:00Z' } };
  assert.equal(inPlay(s, 'u1', now), true);
  s.data.startedAt = '2026-12-04T20:00:00Z';
  assert.equal(inPlay(s, 'u1', now), false, 'soirée lancée il y a 16 h : rien n’est retenu');
});

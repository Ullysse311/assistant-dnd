// Aperçus au survol partout (views/_peek-logic.js) : résolution des cibles par genre (objets du sac, attaques, états,
// sorts), résumé (caractéristiques, étiquettes, effets d'un état), cartes locales (objet personnalisé, trait d'espèce)
// et visibilité (fiches masquées par le MJ, genres « contenu maison seulement », statistiques de monstre).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  nameMap, resolveName, refByNames, bareName, factsOf, tagsOf, effectsOf, conditionName, localCard, excerpt,
} from '../../web/src/views/_peek-logic.js';
import { CONDITIONS } from '../../shared/i18n-terms.js';

const ROOT = new URL('../../web/data/', import.meta.url);
const read = (f, rs) => JSON.parse(fs.readFileSync(new URL(rs ? `rulesets/${rs}/${f}` : f, ROOT), 'utf8'));
const RULESETS = [null, 'srd51', 'a5e', 'bfrd'];

test('résolution par genre : un même nom mène à la bonne fiche selon l’écran', () => {
  const rows = [
    ['sort', 'shield', 'Shield', 'Bouclier', 'Niveau 1 · Abjuration'],
    ['equipement', 'shield', 'Shield', 'Bouclier', '10 gp'],
    ['objet', 'shield-1', 'Shield, +1', 'Bouclier +1', 'Peu commun'],
    ['etat', 'g-prone-condition', 'Prone', 'À terre', 'État'],
    ['sort', 'bless', 'Bless', 'Bénédiction', 'Niveau 1 · Enchantement'],
  ];
  const m = nameMap(rows);
  assert.equal(resolveName(m, 'Bouclier').kind, 'sort', 'sans genre : ordre PRIORITY (texte libre)');
  assert.deepEqual(resolveName(m, 'Bouclier', ['objet', 'equipement']), { kind: 'equipement', id: 'shield', hb: false }, 'objet du sac');
  assert.equal(resolveName(m, 'Shield', ['sort']).id, 'shield');
  assert.equal(resolveName(m, 'Shield', ['monstre']), null, 'genre absent : rien');
  assert.equal(resolveName(m, 'À terre', ['etat']).id, 'g-prone-condition');
  // nom anglais d'abord, puis nom affiché ; noms vides ignorés ; nom bilingue « Bless (Bénédiction) »
  assert.equal(refByNames(m, ['', null, 'Bouclier +1'], ['objet', 'equipement']).id, 'shield-1');
  assert.equal(refByNames(m, ['Bless (Bénédiction)'], ['sort']).id, 'bless');
  assert.equal(refByNames(m, ['Bénédiction de Tobin (Bless)'], ['sort']).id, 'bless');
  assert.equal(refByNames(m, ['Dague de Tobin'], ['objet', 'equipement']), null, 'objet renommé : carte locale');
  assert.equal(bareName('Dague (2)'), 'Dague');
  assert.equal(bareName('Flèches (×20)'), 'Flèches');
  assert.equal(bareName('Corde, 50 pieds'), 'Corde, 50 pieds');
});

test('résolution par genre : contenu maison d’abord, genre « maison seulement », fiches masquées (joueur)', () => {
  const rows = [['sort', 'fireball', 'Fireball', 'Boule de feu', ''], ['equipement', 'dagger', 'Dagger', 'Dague', '2 gp'], ['objet', 'bag-of-holding', 'Bag of Holding', 'Sac sans fond', '']];
  const hb = [{ kind: 'objet', id: 'hb-dague', en: 'Dagger', fr: 'Dague maison' }];
  assert.deepEqual(refByNames(nameMap(rows, hb), ['Dagger'], ['objet', 'equipement']), { kind: 'objet', id: 'hb-dague', hb: true });
  // genre « contenu maison seulement » : la version de règles n'est pas cherchée pour ce genre
  assert.equal(refByNames(nameMap(rows, [], ['equipement']), ['Dague'], ['objet', 'equipement']), null);
  // fiche masquée par le MJ (joueur) : aucune cible, donc aucun aperçu et aucune requête
  const hidden = new Map([['objet', new Set(['bag-of-holding'])]]);
  assert.equal(refByNames(nameMap(rows, [], [], hidden), ['Sac sans fond'], ['objet', 'equipement']), null);
  assert.equal(refByNames(nameMap(rows), ['Sac sans fond'], ['objet', 'equipement']).id, 'bag-of-holding', 'MJ : trouvée');
});

test('données réelles : objets du sac, armes, sorts et dons de chaque version de règles', () => {
  for (const rs of RULESETS) {
    const m = nameMap(read('srd-index.json', rs));
    const label = rs || 'srd52';
    for (const [names, kinds, kind] of [
      [['Longsword', 'Épée longue'], ['equipement', 'objet'], 'equipement'],
      [['Bag of Holding', 'Sac sans fond'], ['objet', 'equipement'], 'objet'],
      [['Dagger', 'Dague'], ['equipement', 'objet'], 'equipement'],
      [['Fireball'], ['sort'], 'sort'],
      [['Sacred Flame'], ['sort'], 'sort'],
    ]) {
      const r = refByNames(m, names, kinds);
      assert.ok(r, `${label} : ${names[0]}`);
      assert.equal(r.kind, kind, `${label} : ${names[0]}`);
      // le nom affiché en français seul suffit aussi
      if (names[1]) assert.deepEqual(refByNames(m, [names[1]], kinds), r, `${label} : ${names[1]}`);
    }
  }
  const m = nameMap(read('srd-index.json'));
  assert.equal(refByNames(m, ['Rope', 'Corde'], ['equipement', 'objet']).id, 'rope');
  // l'ordre des genres de l'écran départage (5.1 : « Dagger » est aussi un objet magique générique)
  const m51 = nameMap(read('srd-index.json', 'srd51'));
  assert.equal(refByNames(m51, ['Dagger'], ['objet', 'equipement']).kind, 'objet');
  assert.equal(refByNames(m51, ['Dagger'], ['equipement', 'objet']).kind, 'equipement');
  assert.equal(refByNames(m, ['Alert'], ['don']).id, 'alert');
  assert.equal(refByNames(m, ['Cunning Action'], ['aptitude', 'don', 'action']).id, 'rogue-cunning-action');
});

test('états : chaque état du moteur mène à sa fiche dans les quatre versions (bandeau : g-<id>-condition)', () => {
  for (const rs of RULESETS) {
    const ix = read('srd-index.json', rs);
    const m = nameMap(ix);
    const ids = new Set(ix.filter((r) => r[0] === 'etat').map((r) => r[1]));
    // A5E n'a pas d'épuisement (fatigue et tension à la place) : pas d'aperçu
    for (const c of [...CONDITIONS, ...(rs === 'a5e' ? [] : [{ id: 'exhaustion' }])]) {
      const en = conditionName(c.id, CONDITIONS);
      const r = refByNames(m, [en], ['etat']);
      assert.ok(r, `${rs || 'srd52'} : ${c.id}`);
      assert.equal(r.id, `g-${c.id}-condition`, `${rs || 'srd52'} : ${c.id}`);
      assert.ok(ids.has(`g-${c.id}-condition`));
    }
  }
  assert.equal(conditionName('prone', CONDITIONS), 'Prone');
  assert.equal(conditionName('À terre', CONDITIONS), 'Prone');
  assert.equal(conditionName({ id: 'poisoned' }, CONDITIONS), 'Poisoned');
  assert.equal(conditionName('épuisement', CONDITIONS), 'Exhaustion');
  assert.equal(conditionName('Maudit', CONDITIONS), 'Maudit', 'état libre : son nom');
  assert.equal(conditionName('', CONDITIONS), '');
});

test('résumé d’un sort : temps, portée, composantes, durée ; concentration et rituel en étiquettes', () => {
  const spells = read('srd-sorts.json');
  const fb = spells.find((x) => x.id === 'fireball');
  assert.deepEqual(factsOf('sort', fb).map(([k]) => k), ['time', 'range', 'components', 'duration']);
  assert.deepEqual(tagsOf('sort', fb), []);
  const bless = spells.find((x) => x.id === 'bless');
  assert.deepEqual(tagsOf('sort', bless), ['conc']);
  const ritual = spells.find((x) => x.rit && x.conc) || spells.find((x) => x.rit);
  assert.ok(tagsOf('sort', ritual).includes('ritual'));
  assert.ok(excerpt(fb.d).startsWith('A bright streak flashes'));
  assert.deepEqual(tagsOf('sort', { conc: 'True', rit: 'true' }), ['conc', 'ritual'], 'valeurs texte du contenu maison');
});

test('résumé d’un objet : type, rareté, harmonisation ; équipement : dégâts, propriétés, botte, poids, prix', () => {
  const objets = read('srd-objets.json');
  const boh = objets.find((x) => x.id === 'bag-of-holding');
  assert.deepEqual(factsOf('objet', boh), [['type', 'Wondrous Items'], ['rarity', 'Uncommon']]);
  assert.deepEqual(tagsOf('objet', boh), []);
  const att = objets.find((x) => x.att);
  assert.deepEqual(tagsOf('objet', att), ['attune']);
  const eq = read('srd-equipement.json');
  const dagger = eq.find((x) => x.id === 'dagger');
  assert.deepEqual(factsOf('equipement', dagger), [
    ['type', 'Simple Melee Weapons'], ['damage', '1d4 Piercing'], ['properties', 'Finesse, Light, Thrown (Range 20/60)'], ['mastery', 'Nick'], ['weight', '1'], ['cost', '2 gp'],
  ]);
  const chain = eq.find((x) => x.id === 'chain-mail');
  assert.deepEqual(factsOf('equipement', chain).map(([k]) => k), ['type', 'armor', 'strength', 'stealth', 'weight', 'cost']);
  assert.deepEqual(factsOf('equipement', { w: 0, q: '', d: 'x' }), [], 'poids nul et prix vide : rien');
  const feats = read('srd-classes.json').feats;
  const pre = feats.find((x) => x.prereq);
  assert.deepEqual(factsOf('don', pre), [['prereq', pre.prereq]]);
  assert.deepEqual(factsOf('don', feats.find((x) => x.id === 'alert')), []);
});

test('effets d’un état : titres en gras (2024) ou puces (2014), introduction et tableaux laissés à la fiche', () => {
  const regles = read('srd-regles.json');
  const prone = effectsOf(regles.find((x) => x.id === 'g-prone-condition').d);
  assert.deepEqual(prone.map((e) => e.t), ['Restricted Movement', 'Attacks Affected']);
  assert.ok(prone.every((e) => e.d.length <= 191 && e.d.length > 20), JSON.stringify(prone));
  assert.ok(prone[1].d.startsWith('You have Disadvantage on attack rolls'));
  const exh = effectsOf(regles.find((x) => x.id === 'g-exhaustion-condition').d);
  assert.equal(exh.length, 4);
  const blind51 = effectsOf(read('srd-regles.json', 'srd51').find((x) => x.id === 'g-blinded-condition').d);
  assert.equal(blind51.length, 2);
  assert.equal(blind51[0].t, '');
  assert.ok(blind51[0].d.startsWith('A blinded creature can’t see'));
  // chaque état de chaque version a des effets, ou à défaut un extrait (épuisement 5.1 : texte et tableau)
  for (const rs of RULESETS) for (const e of read('srd-regles.json', rs).filter((x) => x.k === 'etat')) assert.ok(effectsOf(e.d).length >= 1 || excerpt(e.d).length > 40, `${rs} ${e.id}`);
  assert.deepEqual(effectsOf(read('srd-regles.json', 'srd51').find((x) => x.id === 'g-exhaustion-condition').d), []);
  // coupe à un mot, plafond d'effets, tableau sauté, Markdown retiré
  const long = effectsOf(`Intro.\n**Un.** ${'mot '.repeat(80)}\n| a | b |\n**Deux.** [[srd:etat:x|Lien]] et _italique_.\n- trois\n- quatre`, { max: 3, each: 50 });
  assert.equal(long.length, 3);
  assert.ok(long[0].d.endsWith('…') && long[0].d.length <= 51);
  assert.deepEqual(long[1], { t: 'Deux', d: 'Lien et italique.' });
  assert.deepEqual(effectsOf(''), []);
});

test('carte locale : objet personnalisé nettoyé (types, longueurs, référence sûre), texte en extrait', () => {
  assert.equal(localCard(null), null);
  assert.equal(localCard({ kind: 'Objet', name: '  ' }), null, 'sans nom : pas de carte');
  const c = localCard({
    kind: 'Objet personnalisé · Armes', name: 'Dague de Tobin', tags: ['Harmonisation requise', '', 42],
    facts: [['Dégâts', '1d4 perforants'], ['', 'vide'], ['Poids', ''], 'pas un couple', ['Prix', 2]],
    text: '**Gravée** de runes.\n\nElle brille près des [[gobelins]].', ref: 'javascript:alert(1)',
  });
  assert.deepEqual(c.facts, [['Dégâts', '1d4 perforants'], ['Prix', '2']]);
  assert.deepEqual(c.tags, ['Harmonisation requise', '42']);
  assert.equal(c.text, 'Gravée de runes. Elle brille près des gobelins.');
  assert.equal(c.ref, undefined, 'référence invalide retirée');
  assert.equal(c.textEn, undefined);
  const t = localCard({ kind: 'Trait d’espèce', name: 'Darkvision (Vision dans le noir)', text: 'You can see in Dim Light.', textEn: true, ref: 'espece:dwarf' });
  assert.equal(t.ref, 'espece:dwarf');
  assert.equal(t.textEn, true);
  // longueurs bornées ; aller-retour JSON (attribut data-peek-local)
  const big = localCard({ kind: 'k'.repeat(200), name: 'n'.repeat(500), text: 'x '.repeat(2000), facts: Array.from({ length: 30 }, (_, i) => [`f${i}`, 'v']) });
  assert.ok(big.kind.length <= 60 && big.name.length <= 120 && big.text.length <= 300 && big.facts.length === 10);
  assert.deepEqual(localCard(JSON.parse(JSON.stringify(c))), c);
});

test('visibilité : statistiques de monstre cachées par le MJ, fiche masquée absente des noms', () => {
  const m = read('srd-monstres.json').find((x) => x.id === 'goblin-warrior') || read('srd-monstres.json')[0];
  assert.ok(factsOf('monstre', m).length >= 2);
  assert.deepEqual(factsOf('monstre', m, { stats: false }), []);
  const ix = read('srd-index.json');
  const hidden = new Map([['sort', new Set(['fireball'])], ['etat', new Set(['g-prone-condition'])]]);
  const player = nameMap(ix, [], [], hidden);
  assert.equal(refByNames(player, ['Fireball', 'Boule de feu'], ['sort']), null);
  assert.equal(refByNames(player, [conditionName('prone', CONDITIONS)], ['etat']), null, 'état masqué : pas d’aperçu');
  assert.equal(refByNames(nameMap(ix), ['Fireball'], ['sort']).id, 'fireball');
});

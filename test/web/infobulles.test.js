// Info-bulles de règles (views/_peek-logic.js) et liens « [[Nom]] » vers une règle dans le Markdown (core/util.js md)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { nameKey, nameMap, resolveName, parseTag, parseRef, plain, excerpt, factsOf, PRIORITY } from '../../web/src/views/_peek-logic.js';
import { md, unesc } from '../../web/src/core/util.js';

const ROOT = new URL('../../web/data/', import.meta.url);
const index = (rs) => JSON.parse(fs.readFileSync(new URL(rs ? `rulesets/${rs}/srd-index.json` : 'srd-index.json', ROOT), 'utf8'));

test('nameKey : sans majuscules, accents, apostrophes ni ponctuation', () => {
  assert.equal(nameKey('  À terre '), 'a terre');
  assert.equal(nameKey('Incapable d’agir'), nameKey("incapable d'agir"));
  assert.equal(nameKey('Bag-of-Holding!'), 'bag of holding');
  assert.equal(nameKey('Bœuf'), 'boeuf');
});

test('nameMap : noms anglais et français, variantes « A / B », priorité des genres, contenu maison d’abord', () => {
  const rows = [
    ['glossaire', 'g-resistance', 'Resistance', 'Résistance', 'Glossaire'],
    ['sort', 'resistance', 'Resistance', 'Résistance', 'Tour de magie · Abjuration'],
    ['etat', 'g-incapacitated-condition', 'Incapacitated', "Incapable d'agir / Neutralisé", 'État'],
    ['equipement', 'shield', 'Shield', 'Bouclier', ''],
    ['sort', 'shield', 'Shield', 'Bouclier', 'Niveau 1 · Abjuration'],
    ['monstre', 'ox', 'Ox', 'Bœuf', 'FP 1/4 · bête'],
  ];
  const hb = [{ kind: 'sort', id: 'hb-bouclier', en: 'Shield', fr: 'Bouclier maison', hb: true }];
  const m = nameMap(rows);
  assert.deepEqual(resolveName(m, 'résistance'), { kind: 'sort', id: 'resistance', hb: false });
  assert.deepEqual(resolveName(m, 'Neutralisé'), { kind: 'etat', id: 'g-incapacitated-condition', hb: false });
  assert.deepEqual(resolveName(m, "Incapable d’agir"), { kind: 'etat', id: 'g-incapacitated-condition', hb: false });
  assert.equal(resolveName(m, 'Bouclier').kind, 'sort', 'sort avant équipement');
  assert.equal(resolveName(m, 'Ox'), null, 'nom trop court : pas de lien');
  assert.equal(resolveName(m, 'boeuf').id, 'ox');
  assert.equal(resolveName(m, 'Inconnu'), null);
  // contenu maison d'abord, à nom égal
  const m2 = nameMap(rows, hb);
  assert.deepEqual(resolveName(m2, 'shield'), { kind: 'sort', id: 'hb-bouclier', hb: true });
  assert.equal(resolveName(m2, 'Bouclier maison').id, 'hb-bouclier');
  // genre « contenu maison seulement » : la version de règles n'est pas cherchée pour ce genre
  const m3 = nameMap(rows, [], ['sort']);
  assert.deepEqual(resolveName(m3, 'Bouclier'), { kind: 'equipement', id: 'shield', hb: false });
  assert.equal(resolveName(m3, 'Résistance').kind, 'glossaire');
  // mémorisée : mêmes arguments d'un rendu à l'autre, même table
  const again = nameMap(rows, hb);
  assert.equal(nameMap(rows, hb), again);
  assert.notEqual(again, m);
  assert.ok(PRIORITY.indexOf('etat') < PRIORITY.indexOf('sort') && PRIORITY.indexOf('sort') < PRIORITY.indexOf('equipement'));
});

test('données réelles : chaque version de règles relie les noms courants, en anglais comme en français', () => {
  for (const rs of [null, 'srd51', 'a5e', 'bfrd']) {
    const m = nameMap(index(rs));
    const label = rs || 'srd52';
    for (const [name, kind, id] of [['Boule de feu', 'sort', 'fireball'], ['Fireball', 'sort', 'fireball'], ['À terre', 'etat', null], ['Prone', 'etat', null],
      ['Empoisonné', 'etat', null], ['Bag of Holding', 'objet', 'bag-of-holding'], ['Sac sans fond', 'objet', 'bag-of-holding']]) {
      const r = resolveName(m, name);
      assert.ok(r, `${label} : ${name}`);
      assert.equal(r.kind, kind, `${label} : ${name}`);
      if (id) assert.equal(r.id, id, `${label} : ${name}`);
    }
    // les deux langues d'un même état mènent à la même fiche
    assert.deepEqual(resolveName(m, 'Agrippé'), resolveName(m, 'Grappled'), label);
  }
});

test('parseTag et parseRef : genre connu et identifiant sûr seulement', () => {
  assert.deepEqual(parseTag('srd:sort:fireball'), { kind: 'sort', id: 'fireball' });
  assert.deepEqual(parseTag(' srd:etat:g-prone-condition '), { kind: 'etat', id: 'g-prone-condition' });
  assert.equal(parseTag('srd:inconnu:x'), null);
  assert.equal(parseTag('srd:sort:<b>'), null);
  assert.deepEqual(parseRef('monstre:hb-bog-lurker'), { kind: 'monstre', id: 'hb-bog-lurker' });
  assert.equal(parseRef('monstre'), null);
  assert.equal(parseRef('javascript:alert(1)'), null);
});

test('extrait : Markdown retiré, coupé à un mot, « … » seulement si coupé', () => {
  assert.equal(plain('**Gras** et _italique_, [[entry:abc123|Jacob]] et [lien](https://x.y).'), 'Gras et italique, Jacob et lien.');
  assert.equal(excerpt('Court.'), 'Court.');
  const long = 'A bright streak flashes from you to a point you choose within range and then blossoms with a low roar into a fiery explosion. '.repeat(4);
  const e = excerpt(long, 120);
  assert.ok(e.length <= 121 && e.endsWith('…'), e);
  assert.ok(long.startsWith(e.slice(0, -1)), 'début du texte, sans réécriture');
  assert.match(long[e.length - 1], /[\s,.]/, 'coupé entre deux mots');
  // deux paragraphes : le premier entier, puis « … »
  assert.equal(excerpt('Premier paragraphe.\n\nSecond paragraphe bien plus long que la limite.', 30), 'Premier paragraphe. …');
  // catégorie d'objet en tête sautée, liste et tableau laissés à la fiche complète
  assert.equal(excerpt('Ring\nYou have Resistance to one damage type.\n- 1d10 Damage Type\n- 1 Acid'), 'You have Resistance to one damage type. …');
  assert.equal(excerpt('Wondrous Item\nThis bag is big.'), 'This bag is big.');
  assert.equal(excerpt('Short rule.'), 'Short rule.');
  assert.equal(excerpt('Intro.\n| a | b |\n|---|---|'), 'Intro. …');
});

test('caractéristiques : sort, monstre (selon la visibilité), équipement', () => {
  // depuis les aperçus partout : composantes en plus, concentration et rituel en étiquettes (tagsOf, test/web/apercus.test.js)
  assert.deepEqual(factsOf('sort', { ct: 'Action', rng: '150 feet', dur: 'Up to 1 minute', conc: true }), [['time', 'Action'], ['range', '150 feet'], ['duration', 'Up to 1 minute']]);
  assert.deepEqual(factsOf('sort', { ct: 'Action', rng: 'Self', cmp: 'V S', dur: 'Instantaneous', conc: 'False' })[3], ['duration', 'Instantaneous']);
  assert.deepEqual(factsOf('monstre', { ac: 15, hp: 7, spd: '30 ft.' }), [['ac', '15'], ['hp', '7'], ['speed', '30 ft.']]);
  assert.deepEqual(factsOf('monstre', { ac: 15, hp: 7 }, { stats: false }), []);
  assert.deepEqual(factsOf('equipement', { q: 10, u: 'gp', dmg: '1d8 Slashing' }), [['damage', '1d8 Slashing'], ['cost', '10 gp']]);
  assert.deepEqual(factsOf('etat', { d: 'x' }), []);
});

test('Markdown : « [[Nom]] » d’une règle devient un lien avec aperçu, « [[srd:genre:id|libellé]] » aussi ; rien d’injectable', () => {
  const o = {
    srdHref: (kind, id) => `#/c/c1/regles/${kind}/${id}`,
    refOf: (label) => (label === "Boule d'acide" ? { href: '#/c/c1/regles/sort/acid-splash', kind: 'sort', id: 'acid-splash' } : null),
  };
  const h = md("Il lance [[Boule d'acide]] puis [[Inconnu]] ; [[srd:etat:g-prone-condition|À terre]] et [[srd:sort:shield]].", o);
  assert.match(h, /<a class="elink srd" href="#\/c\/c1\/regles\/sort\/acid-splash" data-srd="sort:acid-splash">Boule d&#39;acide<\/a>/);
  assert.match(h, /<span class="elink missing">Inconnu<\/span>/);
  assert.match(h, /<a class="elink srd" href="#\/c\/c1\/regles\/etat\/g-prone-condition" data-srd="etat:g-prone-condition">À terre<\/a>/);
  assert.match(h, /data-srd="sort:shield">shield<\/a>/);
  // sans résolveur (hors campagne) : comportement d'avant
  assert.equal(md('[[Boule de feu]]'), '<p><span class="elink missing">Boule de feu</span></p>');
  assert.equal(md('[[srd:sort:fireball|Boule de feu]]'), '<p><span class="elink srd">Boule de feu</span></p>');
  // libellé piégé : échappé ; identifiant invalide : pas de lien
  const bad = md('[[srd:sort:x"onmouseover=alert(1)|y]] [[<img src=x onerror=alert(1)>]]', o);
  assert.ok(!bad.includes('<img') && !bad.includes('onmouseover="'), bad);
  assert.equal(unesc('a &amp; b &#39;c&#39; &lt;d&gt;'), "a & b 'c' <d>");
});

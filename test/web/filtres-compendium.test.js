// Filtres multicritères du compendium (views/_regles-filtres-logic.js) : critères lus dans les données des quatre versions
// de règles et dans le contenu maison (saisi en anglais ou en français), valeurs proposées, filtrage et tri.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FACETS, FACET_FILE, facetsOf, facetMap, facetOptions, facetLabel, rarities, cleanCriteria, activeCount, matches, applyFacets } from '../../web/src/views/_regles-filtres-logic.js';

const ROOT = new URL('../../web/data/', import.meta.url);
const load = (rs, file) => JSON.parse(fs.readFileSync(new URL(rs ? `rulesets/${rs}/${file}` : file, ROOT), 'utf8'));
const RULESETS = [null, 'srd51', 'a5e', 'bfrd'];
const rowsOf = (kind, data) => data.map((x) => ({ kind, id: x.id, en: x.n, fr: x.fr || '' }));

test('chaque fiche des quatre versions de règles a des critères complets', () => {
  for (const rs of RULESETS) {
    for (const kind of Object.keys(FACETS)) {
      const data = load(rs, FACET_FILE[kind]);
      const m = facetMap(kind, data);
      assert.equal(m.size, data.length, `${rs || 'srd52'} ${kind}`);
      for (const [id, f] of m) {
        if (kind === 'sort') assert.ok(f.lvl >= 0 && f.lvl <= 9 && f.sch && Array.isArray(f.cls), `${rs} ${id}`);
        if (kind === 'monstre') assert.ok(f.cr != null && f.ty && f.sz.length, `${rs} ${id} ${JSON.stringify(f)}`);
        if (kind === 'objet') assert.ok(f.rar.length && f.cat, `${rs} ${id} ${JSON.stringify(f)}`);
      }
      const o = facetOptions(kind, m);
      if (kind === 'monstre') {
        assert.deepEqual(o.sz, ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan']);
        assert.equal(o.ty.length, 14, `${rs} : les 14 types, nuées comprises (${o.ty})`);
        assert.equal(o.cr[0], 0);
      }
      if (kind === 'sort') assert.deepEqual(o.lvl, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    }
  }
  // classes propres à Level Up (A5E)
  assert.ok(facetOptions('sort', facetMap('sort', load('a5e', 'srd-sorts.json'))).cls.includes('herald'));
});

test('lecture des valeurs composées et du contenu maison en français', () => {
  assert.deepEqual(rarities('Uncommon (+1), Rare (+2), or Very Rare (+3)'), ['uncommon', 'rare', 'veryrare']);
  assert.deepEqual(rarities('Rare (Silver or Brass), Very Rare (Bronze), or Legendary (Iron)'), ['rare', 'veryrare', 'legendary']);
  assert.deepEqual(rarities('Peu commun'), ['uncommon']);
  assert.deepEqual(rarities('très rare'), ['veryrare']);
  assert.deepEqual(rarities('Commun'), ['common']);
  assert.deepEqual(rarities('Rarity Varies'), ['varies']);
  assert.deepEqual(facetsOf('monstre', { cr: '1/4', ty: 'Humanoïde (gobelinoïde)', sz: 'M' }), { cr: 0.25, ty: 'humanoid', sz: ['medium'] });
  assert.deepEqual(facetsOf('monstre', { cr: 2, ty: 'Swarm of Tiny Beasts', sz: 'Medium or Small' }), { cr: 2, ty: 'beast', sz: ['medium', 'small'] });
  assert.deepEqual(facetsOf('monstre', { cr: 1, ty: 'Gloomkin', sz: 'Grande' }), { cr: 1, ty: 'gloomkin', sz: ['large'] }, 'type maison gardé');
  assert.deepEqual(facetsOf('sort', { lvl: '3', sch: 'Évocation', cls: 'Magicien, Ensorceleur', conc: true }), { lvl: 3, sch: 'evocation', cls: ['wizard', 'sorcerer'], rit: false, conc: true });
  assert.deepEqual(facetsOf('objet', { rarfr: 'Légendaire', cat: 'Wondrous Item', att: true }), { rar: ['legendary'], cat: 'wondrous', att: true });
  assert.equal(facetsOf('don', { n: 'X' }), null);
  assert.deepEqual(facetLabel('sch', 'conjuration'), ['Conjuration', 'Invocation']);
  assert.deepEqual(facetLabel('ty', 'gloomkin'), ['Gloomkin', 'Gloomkin']);
});

test('critères nettoyés : vides retirés, bornes de FP remises dans l’ordre', () => {
  assert.deepEqual(cleanCriteria('sort', { lvl: '', sch: '', conc: 'maybe', rit: false }), {});
  assert.deepEqual(cleanCriteria('sort', { lvl: '0', cls: 'wizard', rit: true, conc: 'no', x: 1 }), { lvl: 0, cls: 'wizard', conc: 'no', rit: true });
  assert.deepEqual(cleanCriteria('monstre', { crMin: '10', crMax: '0.5' }), { crMin: 0.5, crMax: 10 });
  assert.equal(activeCount('objet', { rar: 'rare', att: 'yes', cat: '' }), 2);
  assert.equal(matches('sort', null, {}), true, 'sans critère, tout passe');
  assert.equal(matches('sort', null, { lvl: 1 }), false, 'fiche sans critères connus : écartée dès qu’un critère est posé');
});

test('filtrage des sorts, monstres et objets du SRD 5.2.1', () => {
  const spells = load(null, 'srd-sorts.json');
  const sm = facetMap('sort', spells);
  const evo3 = applyFacets('sort', rowsOf('sort', spells), { lvl: 3, sch: 'evocation', cls: 'wizard' }, sm).map((r) => r.id);
  assert.ok(evo3.includes('fireball') && evo3.includes('lightning-bolt'), evo3.join(' '));
  assert.ok(evo3.every((id) => { const s = spells.find((x) => x.id === id); return s.lvl === 3 && s.sch === 'Evocation' && s.cls.includes('Wizard'); }));
  const rituals = applyFacets('sort', rowsOf('sort', spells), { rit: true }, sm);
  assert.equal(rituals.length, spells.filter((s) => s.rit).length);
  const noConc = applyFacets('sort', rowsOf('sort', spells), { lvl: '0', conc: 'no' }, sm);
  assert.ok(noConc.length > 10 && noConc.every((r) => !spells.find((x) => x.id === r.id).conc));

  const mons = load(null, 'srd-monstres.json');
  const mm = facetMap('monstre', mons);
  const giants = applyFacets('monstre', rowsOf('monstre', mons), { crMin: 5, crMax: 9, ty: 'giant', sz: 'huge' }, mm, { sorted: true, lang: 'en' });
  assert.ok(giants.length >= 3, giants.map((r) => r.id).join(' '));
  const crs = giants.map((r) => mons.find((x) => x.id === r.id).cr);
  assert.deepEqual(crs, [...crs].sort((a, b) => a - b), 'rangés par FP');
  assert.ok(giants.every((r) => { const m = mons.find((x) => x.id === r.id); return m.ty === 'giant' && m.sz === 'Huge' && m.cr >= 5 && m.cr <= 9; }));
  // « Medium or Small » répond à « Petite » et à « Moyenne »
  const small = new Set(applyFacets('monstre', rowsOf('monstre', mons), { sz: 'small' }, mm).map((r) => r.id));
  const medium = new Set(applyFacets('monstre', rowsOf('monstre', mons), { sz: 'medium' }, mm).map((r) => r.id));
  const both = mons.find((m) => m.sz === 'Medium or Small');
  assert.ok(small.has(both.id) && medium.has(both.id));

  const items = load(null, 'srd-objets.json');
  const om = facetMap('objet', items);
  const leg = applyFacets('objet', rowsOf('objet', items), { rar: 'legendary', att: 'no' }, om);
  assert.ok(leg.length > 0 && leg.every((r) => { const x = items.find((i) => i.id === r.id); return /Legendary/.test(x.rar) && !x.att; }));
  const sorted = applyFacets('objet', rowsOf('objet', items), { cat: 'rings' }, om, { sorted: true, lang: 'fr' });
  const rank = sorted.map((r) => ['common', 'uncommon', 'rare', 'veryrare', 'legendary', 'artifact', 'varies'].indexOf(om.get(r.id).rar[0]));
  assert.deepEqual(rank, [...rank].sort((a, b) => a - b), 'rangés par rareté');
});

test('contenu maison : critères du champ « f » ajoutés à ceux de la version de règles', () => {
  const spells = load('srd51', 'srd-sorts.json');
  const hb = [{ kind: 'sort', id: 'hb-ember-lance', en: 'Ember Lance', fr: 'Lance de braise', f: { lvl: 2, sch: 'Evocation', cls: ['Wizard'], conc: false, rit: false } },
    { kind: 'monstre', id: 'hb-mill-wight', en: 'Mill Wight', f: { ty: 'undead', sz: 'Medium' } }];
  const m = facetMap('sort', spells, hb);
  assert.equal(m.size, spells.length + 1);
  assert.equal(facetMap('sort', spells).size, spells.length, 'la table de la version de règles n’est pas modifiée');
  const rows = [hb[0], ...rowsOf('sort', spells)];
  assert.ok(applyFacets('sort', rows, { lvl: 2, sch: 'evocation' }, m).some((r) => r.id === 'hb-ember-lance'));
  // monstre maison aux statistiques cachées (pas de FP) : écarté par un critère de FP, gardé par un critère de type
  const mm = facetMap('monstre', [], hb);
  assert.equal(applyFacets('monstre', [hb[1]], { crMin: 0 }, mm).length, 0);
  assert.equal(applyFacets('monstre', [hb[1]], { ty: 'undead' }, mm).length, 1);
});

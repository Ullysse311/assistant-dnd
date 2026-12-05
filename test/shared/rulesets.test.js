// Versions de règles (shared/rulesets.js) et données de chaque version (web/data, web/data/rulesets/<id>) :
// registre cohérent, licences ouvertes et attributions, fichiers au même format que le SRD 5.2.1 (les écrans, le
// serveur et le connecteur les lisent sans distinction), index qui ne pointe que vers des fiches existantes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULESETS, RULESET_IDS, DEFAULT_RULESET, rulesetId, rulesetOf, dataUrl, hasEngine, rulesetName } from '../../shared/rulesets.js';

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'data');
const FILES = ['srd-sorts.json', 'srd-monstres.json', 'srd-objets.json', 'srd-equipement.json', 'srd-regles.json', 'srd-classes.json', 'srd-index.json'];
const read = (id, f) => JSON.parse(fs.readFileSync(path.join(DATA, RULESETS[id].data, f), 'utf8'));

test('registre : identifiants, repli sur SRD 5.2.1, adresses, noms FR/EN', () => {
  assert.equal(DEFAULT_RULESET, 'srd52');
  assert.ok(RULESET_IDS.includes('srd52') && RULESET_IDS.includes('srd51'));
  assert.equal(rulesetId('inconnu'), 'srd52');
  assert.equal(rulesetId(undefined), 'srd52');
  assert.equal(rulesetId('__proto__'), 'srd52');
  assert.equal(rulesetOf({ ruleset: 'srd51' }).id, 'srd51');
  assert.equal(rulesetOf(null).id, 'srd52');
  assert.equal(dataUrl('srd52', 'srd-sorts.json'), '/data/srd-sorts.json');
  assert.equal(dataUrl('srd51', 'srd-sorts.json'), '/data/rulesets/srd51/srd-sorts.json');
  assert.equal(hasEngine('srd52'), true);
  assert.equal(hasEngine('srd51'), false);
  for (const id of RULESET_IDS) {
    const r = RULESETS[id];
    assert.equal(r.id, id);
    assert.ok(['CC-BY-4.0', 'ORC'].includes(r.license), `${id} : licence ouverte`);
    assert.match(r.attribution, /Creative Commons Attribution 4\.0|ORC License/, `${id} : attribution`);
    assert.ok(r.name.fr && r.name.en && r.summary.fr && r.summary.en, `${id} : textes FR et EN`);
    assert.doesNotMatch(r.name.en + r.summary.en, /[éèàçù]/, `${id} : anglais sans mot français`);
    assert.equal(rulesetName(id, 'en'), r.name.en);
  }
});

for (const id of RULESET_IDS) {
  test(`données ${id} : fichiers complets, format commun, index cohérent`, () => {
    for (const f of FILES) assert.ok(fs.existsSync(path.join(DATA, RULESETS[id].data, f)), `${id}/${f}`);
    const spells = read(id, 'srd-sorts.json');
    assert.ok(spells.length >= 300, `${id} : sorts`);
    for (const s of spells) {
      assert.ok(s.id && s.n && Number.isInteger(s.lvl) && s.lvl >= 0 && s.lvl <= 9 && s.sch && s.ct && typeof s.d === 'string', `sort ${s.id}`);
      assert.ok(Array.isArray(s.cls), `sort ${s.id} : classes`);
    }
    const mons = read(id, 'srd-monstres.json');
    assert.ok(mons.length >= 300, `${id} : monstres`);
    for (const m of mons) {
      assert.ok(m.id && m.n && Number.isFinite(m.ac) && Number.isFinite(m.hp) && m.hp > 0 && Number.isFinite(m.cr), `monstre ${m.id}`);
      assert.equal(m.ab.length, 6, `monstre ${m.id} : caractéristiques`);
      assert.ok(Number.isFinite(m.xp) && Number.isFinite(m.pb), `monstre ${m.id} : XP et bonus de maîtrise`);
      for (const k of ['tr', 'ac_', 'ba', 're', 'la']) assert.ok(Array.isArray(m[k]), `monstre ${m.id} : ${k}`);
    }
    for (const o of read(id, 'srd-objets.json')) assert.ok(o.id && o.n && o.rar && typeof o.att === 'boolean', `objet ${o.id}`);
    for (const e of read(id, 'srd-equipement.json')) assert.ok(e.id && e.n && Array.isArray(e.cat) && (e.q === null || Number.isFinite(e.q)), `équipement ${e.id}`);
    const cls = read(id, 'srd-classes.json');
    assert.ok(cls.classes.length >= 12, `${id} : classes`);
    for (const c of cls.classes) {
      assert.ok(c.id && c.n && c.hd, `classe ${c.id}`);
      assert.ok(c.f.length > 5 && c.f.every((f) => f.n && Number.isInteger(f.lv) && f.lv >= 1 && f.lv <= 20), `classe ${c.id} : aptitudes`);
    }
    // l'index (compendium, recherche du serveur et du connecteur) ne renvoie qu'à des fiches qui existent, sans doublon
    const ids = {
      sort: new Set(spells.map((x) => x.id)), monstre: new Set(mons.map((x) => x.id)), objet: new Set(read(id, 'srd-objets.json').map((x) => x.id)),
      equipement: new Set(read(id, 'srd-equipement.json').map((x) => x.id)), sousclasse: new Set(cls.subclasses.map((x) => x.id)), don: new Set(cls.feats.map((x) => x.id)),
      espece: new Set(cls.species.map((x) => x.id)), historique: new Set((cls.backgrounds || []).map((x) => x.id)), maitrise: new Set((cls.masteries || []).map((x) => x.id)),
      propriete: new Set((cls.wprops || []).map((x) => x.id)), poison: new Set((cls.poisons || []).map((x) => x.id)), aptitude: new Set(cls.classes.flatMap((c) => c.f.map((f) => f.id))),
    };
    const rules = read(id, 'srd-regles.json');
    for (const r of rules) { if (!ids[r.k]) ids[r.k] = new Set(); ids[r.k].add(r.id); }
    const seen = new Set();
    for (const [kind, rid, en, , sub] of read(id, 'srd-index.json')) {
      assert.ok(ids[kind]?.has(rid), `${id} : index ${kind}:${rid} sans fiche`);
      assert.ok(en && typeof sub === 'string', `${id} : index ${kind}:${rid}`);
      assert.ok(!seen.has(`${kind}:${rid}`), `${id} : doublon ${kind}:${rid}`);
      seen.add(`${kind}:${rid}`);
    }
  });
}

test('SRD 5.1 : contenu propre à 2014 et noms français repris du SRD 5.2.1', () => {
  const mons = read('srd51', 'srd-monstres.json');
  const gob = mons.find((m) => m.id === 'goblin');
  assert.deepEqual([gob.ac, gob.hp, gob.cr, gob.xp], [15, 7, 0.25, 50]);
  const rogue = read('srd51', 'srd-classes.json').classes.find((c) => c.id === 'rogue');
  assert.ok(rogue.f.some((f) => f.n === 'Sneak Attack' && f.lv === 1), 'Sneak Attack au niveau 1');
  assert.equal(rogue.cols.find((c) => c.n === 'Sneak Attack').v['20'], '10d6');
  assert.ok(rogue.f.some((f) => f.n === 'Fast Hands' && f.sub === 'Thief'), 'aptitudes de sous-classe rangées dans la classe');
  const spells = read('srd51', 'srd-sorts.json');
  assert.equal(spells.find((s) => s.id === 'fireball').fr, 'Boule de feu');
  assert.ok(spells.filter((s) => s.fr).length / spells.length > 0.9, 'noms français');
  // variantes d'objets regroupées (« Adamantine Armor (Breastplate) »…)
  const items = read('srd51', 'srd-objets.json');
  assert.equal(items.filter((o) => /^Adamantine Armor/.test(o.n)).length, 1);
});

test('versions ouvertes : contenu propre (A5E, Black Flag) et complément du SRD 5.1, attributions jointes', () => {
  const a5e = RULESETS.a5e; const bf = RULESETS.bfrd;
  assert.equal(a5e.fill, 'srd51'); assert.equal(bf.fill, 'srd51');
  for (const r of [a5e, bf]) {
    assert.ok(r.attribution.includes(RULESETS.srd51.attribution), `${r.id} : attribution du SRD 5.1 (complément)`);
    assert.equal(hasEngine(r.id), false);
  }
  assert.match(a5e.attribution, /A5E System Reference Document .*Creative Commons Attribution 4\.0/);
  assert.match(bf.attribution, /^ORC NOTICE: .*Black Flag Roleplaying Reference Document v0\.2/);
  // A5E : ses sorts (listes de classes reprises), ses objets magiques, ses dons et historiques, le Maréchal
  const sp = read('a5e', 'srd-sorts.json');
  assert.ok(sp.length >= 370 && sp.some((s) => s.id === 'accelerando'), 'sorts A5E');
  assert.ok(sp.filter((s) => s.cls.length).length > 350, 'listes de classes des sorts A5E');
  assert.ok(read('a5e', 'srd-objets.json').length >= 500, 'objets magiques A5E');
  const ac = read('a5e', 'srd-classes.json');
  assert.ok(ac.classes.some((c) => c.n === 'Marshal') && ac.classes.some((c) => c.n === 'Wizard'), 'Maréchal + classes du SRD 5.1');
  assert.ok(ac.feats.length >= 50 && ac.backgrounds.length >= 20, 'dons et historiques A5E');
  const ar = read('a5e', 'srd-regles.json');
  assert.ok(ar.some((r) => r.k === 'etat' && r.n === 'Rattled') && ar.every((r) => !/_/.test(r.n)), 'états A5E nommés proprement');
  // Black Flag : 16 classes et leurs sous-classes, ses créatures (sans alignement imposé)
  const bc = read('bfrd', 'srd-classes.json');
  assert.equal(bc.classes.length, 16);
  for (const n of ['Mechanist', 'Witch', 'Vanguard', 'Theurge']) assert.ok(bc.classes.some((c) => c.n === n), n);
  const bm = read('bfrd', 'srd-monstres.json');
  assert.ok(bm.length >= 350 && bm.every((m) => m.al === ''), 'créatures Black Flag');
  assert.ok(read('bfrd', 'srd-sorts.json').some((s) => s.id === 'fireball'), 'sorts du SRD 5.1 en complément');
});

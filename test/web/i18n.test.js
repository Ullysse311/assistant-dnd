// Parité des traductions FR/EN (dictionnaires de base + morceaux par module), sans navigateur
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fr from '../../web/src/i18n/fr.js';
import en from '../../web/src/i18n/en.js';

const partsDir = new URL('../../web/src/i18n/parts/', import.meta.url);
const parts = [];
for (const f of fs.readdirSync(partsDir).filter((x) => x.endsWith('.js') && x !== 'index.js' && !x.startsWith('_'))) parts.push([f, (await import(new URL(f, partsDir))).default]);

const FRENCH_IN_EN = /[éèêàùçôîœ]|\b(le|la|les|des|une|pour|avec|personnage|réglages|enregistrer|annuler|rechercher)\b/i;
const flat = (v) => (typeof v === 'object' && v ? Object.values(v).join(' ') : String(v));

test('dictionnaires de base : mêmes clés, aucune valeur vide', () => {
  assert.deepEqual(Object.keys(fr).filter((k) => !(k in en)), [], 'clés absentes de en.js');
  assert.deepEqual(Object.keys(en).filter((k) => !(k in fr)), [], 'clés absentes de fr.js');
  for (const [k, v] of Object.entries(en)) assert.ok(flat(v).trim(), `valeur vide : ${k}`);
});
test('morceaux par module : parité, pas de collision, anglais sans français', () => {
  const seen = new Map(Object.keys(fr).map((k) => [k, 'fr.js']));
  for (const [f, p] of parts) {
    assert.ok(p && p.fr && p.en, `${f} doit exporter { fr, en }`);
    assert.deepEqual(Object.keys(p.fr).filter((k) => !(k in p.en)), [], `${f} : clés absentes en anglais`);
    assert.deepEqual(Object.keys(p.en).filter((k) => !(k in p.fr)), [], `${f} : clés absentes en français`);
    for (const k of Object.keys(p.fr)) { assert.ok(!seen.has(k), `${f} : clé « ${k} » déjà définie dans ${seen.get(k)}`); seen.set(k, f); }
    for (const [k, v] of Object.entries(p.en)) {
      assert.ok(flat(v).trim(), `${f} : valeur vide ${k}`);
      if (!k.endsWith('.fr') && !/(^|\.)fr(\.|$)/.test(k)) assert.ok(!FRENCH_IN_EN.test(flat(v)), `${f} : texte français dans en « ${k} » : ${flat(v)}`);
    }
  }
});

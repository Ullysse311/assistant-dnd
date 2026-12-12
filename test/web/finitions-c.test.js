// 4.0 (finitions-c) : défauts relevés après les apparences et les cartes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { POLICES, titulaire, droitsWoff2 } from '../../scripts/fonts.mjs';

const lire = (rel) => fs.readFileSync(new URL('../../' + rel, import.meta.url), 'utf8');

test('polices : une ligne de licence par famille, avec le titulaire des droits (jamais l\'auteur du paquet)', () => {
  const lic = lire('web/fonts/LICENCES.md');
  const lignes = lic.split('\n').filter((l) => l.startsWith('- '));
  const familles = [...new Set(Object.values(POLICES).flatMap((f) => Object.keys(f)))];
  assert.equal(lignes.length, familles.length, 'autant de lignes que de familles distinctes');
  for (const f of familles) {
    const les = lignes.filter((l) => l.startsWith(`- ${f} — `) || l.startsWith(`- ${f} (variable) — `));
    assert.equal(les.length, 1, `${f} : une seule ligne`);
    const titu = les[0].split(' — ').pop();
    assert.ok(/copyright|©/i.test(titu), `${f} : mention de droits (${titu})`);
    assert.notEqual(titu, 'Google Inc.', `${f} : l'auteur du paquet n'est pas le titulaire`);
  }
  // Source Sans 3 : Fontsource n'a que « Google Inc. » ; la police elle-même dit Adobe
  assert.match(lic, /- Source Sans 3 — OFL-1\.1 — © \d{4} Adobe/);
  assert.match(lic, /- Shantell Sans \(variable\) — OFL-1\.1 — Copyright 2022 The Shantell Sans Project Authors/);
});

test('polices : titulaire() prend les métadonnées Fontsource, sinon la mention écrite dans la police', () => {
  const fichier = new URL('../../web/fonts/source-sans-3-latin-400-normal.woff2', import.meta.url).pathname;
  assert.match(droitsWoff2(fs.readFileSync(fichier)), /^© \d{4} Adobe/);
  assert.equal(droitsWoff2(Buffer.from('pas une police')), '');
  const pkg = { author: 'Google Inc.' };
  const meta = { license: { attribution: 'Copyright 2011 The X Project Authors (https://x) X-Italic.ttf: Copyright 2011 The X Project Authors (https://x)' } };
  assert.equal(titulaire({ pkg, meta, fichier: '' }), 'Copyright 2011 The X Project Authors (https://x)');
  assert.match(titulaire({ pkg, meta: { license: { attribution: 'Google Inc.' } }, fichier }), /Adobe/);
  assert.match(titulaire({ pkg, meta: null, fichier }), /Adobe/);
});

test('polices : une famille commune à deux apparences n\'est copiée qu\'une fois, mais chaque apparence la déclare', () => {
  const partagees = Object.entries(Object.values(POLICES).flatMap((f) => Object.keys(f)).reduce((m, f) => ({ ...m, [f]: (m[f] || 0) + 1 }), /** @type {Record<string, number>} */ ({}))).filter(([, k]) => k > 1).map(([f]) => f);
  assert.ok(partagees.includes('Shantell Sans'));
  for (const f of partagees) {
    for (const [app, familles] of Object.entries(POLICES)) {
      if (!familles[f]) continue;
      const css = lire(`web/fonts/${app === 'topo' ? 'fonts.css' : `fonts-${app}.css`}`);
      assert.ok(css.includes(`font-family:'${f}'`), `${app} déclare ${f}`);
    }
  }
  const src = lire('scripts/fonts.mjs');
  assert.match(src, /faites\.has\(family\)/, 'la seconde apparence reprend les règles sans recopier les fichiers');
});

// 4.0.2 (accueil-campagnes) : dessins et petits calculs de l'accueil des campagnes (views/_hall-logic.js) : légende et
// sceau d'une campagne, illustration de l'en-tête (encre de l'apparence seulement), jeton d'un lien d'invitation collé.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { legendeSceau, sceauSvg, illustrationSvg, jetonInvitation } from '../../web/src/views/_hall-logic.js';
import { armsSvg } from '../../web/src/views/_mj-arms.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('légende du sceau : nom et guilde répétés pour faire le tour, coupée au-delà de 56 signes', () => {
  const l = legendeSceau('Mages de Toulouse', 'HAAG');
  assert.equal(l, 'Mages de Toulouse • HAAG • Mages de Toulouse • HAAG •');
  assert.equal(legendeSceau('Les caves de Château-Suif'), 'Les caves de Château-Suif • Les caves de Château-Suif •');
  const long = legendeSceau('Une très longue campagne au nom interminable des Royaumes Oubliés', 'Guilde');
  assert.ok([...long].length <= 58, long);
  assert.ok(long.endsWith('… •'), long);
  assert.equal(legendeSceau('', ''), '');
  assert.equal(legendeSceau('  ', 'HAAG'), 'HAAG • HAAG • HAAG • HAAG • HAAG • HAAG • HAAG •');
});

test('sceau : initiales échappées, légende sur un cercle à identifiant propre, aucune couleur écrite', () => {
  const s = sceauSvg({ id: 'c_abc<1>', initiales: '<b', legende: 'Nom • Guilde •' });
  assert.match(s, /^<svg class="hl-sceau-svg" viewBox="0 0 120 120"/);
  assert.match(s, /aria-hidden="true"/);
  assert.match(s, /<path id="hls-c_abc1" /);
  assert.match(s, /<textPath href="#hls-c_abc1"/);
  assert.match(s, /&lt;b<\/text>/);
  assert.ok(!/<b\b/.test(s), 'initiales échappées');
  assert.ok(!/(fill|stroke)="#|#[0-9a-f]{6}/i.test(s), 'les couleurs viennent des classes (styles/hall.css)');
  assert.match(sceauSvg({ id: 'x', initiales: 'MT' }), /data-n="2"/);
  assert.ok(!sceauSvg({ id: 'x', initiales: 'É' }).includes('data-n'));
  // sans légende : ni chemin ni texte tournant
  assert.ok(!sceauSvg({ id: 'x', initiales: 'A' }).includes('textPath'));
});

test('sceau : les armoiries de la guilde remplacent les initiales, posées au centre', () => {
  const arms = armsSvg({ shape: 'heater', t1: 'azure', t2: 'or', t3: 'or', division: 'plain', charge: 'star' }, { id: 'hl-c1' });
  const s = sceauSvg({ id: 'c1', initiales: 'MT', legende: 'Mages •', armes: arms });
  assert.match(s, /<svg x="39" y="34" width="42" height="50\.4" viewBox="0 0 100 120"/);
  assert.ok(!s.includes('hl-s-ini'), 'pas d’initiales sous les armoiries');
});

test('illustration de l’en-tête : la table vue de dessus, au trait, décorative', () => {
  const s = illustrationSvg();
  assert.match(s, /^<svg class="hl-illu" viewBox="0 0 200 124" focusable="false" aria-hidden="true">/);
  for (const c of ['hl-i-table', 'hl-i-carte', 'hl-i-chemin', 'hl-i-de', 'hl-i-bougie', 'hl-i-flamme']) assert.ok(s.includes(`class="${c}"`), c);
  assert.ok(!/(fill|stroke)="|#[0-9a-f]{3,6}\b|<text/i.test(s), 'aucune couleur ni texte : encre de l’apparence (currentColor, classes)');
  // chaque classe dessinée a sa règle dans styles/hall.css
  const css = fs.readFileSync(path.join(ROOT, 'web/src/styles/hall.css'), 'utf8');
  for (const c of new Set([...s.matchAll(/class="(hl-i-[a-z]+)"/g)].map((m) => m[1]))) assert.ok(css.includes(`.${c}`), `règle .${c}`);
});

test('jeton d’invitation : lien complet, adresse #/invite, jeton seul ; rien d’autre', () => {
  assert.equal(jetonInvitation('https://grimoire.example/#/invite/abcDEF123_-'), 'abcDEF123_-');
  assert.equal(jetonInvitation('  #/invite/Zz09azAZ?x=1 '), 'Zz09azAZ');
  assert.equal(jetonInvitation('https://grimoire.example/invite/tok_12345678'), 'tok_12345678');
  assert.equal(jetonInvitation('demo-invite'), 'demo-invite');
  assert.equal(jetonInvitation('https://grimoire.example/#/invite/abc%2Fdef'), null, 'barre oblique encodée refusée');
  assert.equal(jetonInvitation('abc'), null, 'trop court');
  assert.equal(jetonInvitation('un texte quelconque'), null);
  assert.equal(jetonInvitation(''), null);
  assert.equal(jetonInvitation(null), null);
  assert.equal(jetonInvitation('x'.repeat(129)), null, 'trop long');
});

test('accueil des campagnes : textes FR et EN, mêmes clés, aucune variante refusée par le glossaire', async () => {
  const { default: d } = await import('../../web/src/i18n/parts/accueil-campagnes.js');
  assert.deepEqual(Object.keys(d.en).sort(), Object.keys(d.fr).sort());
  const fr = JSON.stringify(d.fr);
  assert.ok(!/séance|soirée/i.test(fr), 'session, jamais séance ni soirée');
  assert.ok(!/« | »/.test(fr), 'espaces insécables dans les guillemets');
  assert.ok(!/[àâçéèêëîïôûù]/i.test(JSON.stringify(d.en)), 'pas de français dans l’anglais');
});

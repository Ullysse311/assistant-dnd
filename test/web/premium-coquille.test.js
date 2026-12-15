// 4.0 premium (chantier premium-coquille) : disposition de la coquille (téléphone, rail compact, barre latérale),
// « À la table », icônes Lucide des espaces, textes FR/EN, aucune commande perdue (barre de commande dans le menu « … »),
// feuille de la coquille sans valeur en dur.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { disposition, ICONES_ESPACES } from '../../web/src/core/coquille.js';
import { aLaTable, pvDe } from '../../web/src/core/coquille-table-regles.js';
import { LUCIDE } from '../../scripts/icones.mjs';
import { SPACES } from '../../web/src/core/spaces.js';
import parts from '../../web/src/i18n/parts/premium-coquille.js';

const lire = (rel) => fs.readFileSync(new URL('../../' + rel, import.meta.url), 'utf8');

test('disposition : téléphone sous 900 px ; barre latérale ouverte dès 1000 px, rail compact entre 900 et 999 ; le choix de l’utilisateur l’emporte au PC', () => {
  assert.equal(disposition({}, false, false), 'tel');
  assert.equal(disposition({ navReplie: false }, false, false), 'tel', 'le téléphone garde sa barre du bas');
  assert.equal(disposition({}, true, true), 'ouverte');
  assert.equal(disposition({ navReplie: null }, true, false), 'compacte');
  assert.equal(disposition({ navReplie: true }, true, true), 'compacte');
  assert.equal(disposition({ navReplie: false }, true, false), 'ouverte');
  // l'ancien réglage du rail (railWide) n'est plus lu : la barre latérale est la règle
  assert.equal(disposition({ railWide: false }, true, true), 'ouverte');
});

test('icônes des espaces : Lucide, présentes dans le sprite, une par espace', () => {
  for (const s of SPACES) {
    assert.ok(ICONES_ESPACES[s.id], s.id);
    assert.ok(LUCIDE.includes(ICONES_ESPACES[s.id]), ICONES_ESPACES[s.id]);
  }
  assert.equal(new Set(Object.values(ICONES_ESPACES)).size, Object.keys(ICONES_ESPACES).length);
  for (const n of ['search', 'bell', 'undo-2', 'sun-moon', 'sparkles', 'ellipsis', 'panel-left', 'settings', 'chevrons-up-down', 'terminal']) assert.ok(LUCIDE.includes(n), n);
});

test('« À la table » : présents de la session en cours dans son ordre, sinon les personnages actifs ; au plus cinq', () => {
  const persos = [
    { id: 'a', name: 'A', status: 'active' }, { id: 'b', name: 'B', status: 'retired' }, { id: 'c', name: 'C', pregen: true },
    { id: 'd', name: 'D' }, { id: 'e', name: 'E', status: 'dead' },
  ];
  assert.deepEqual(aLaTable(persos, null).persos.map((c) => c.id), ['a', 'd']);
  const live = { data: { characters: ['d', 'b', 'zz'] } };
  const r = aLaTable(persos, live);
  assert.deepEqual(r.persos.map((c) => c.id), ['d', 'b']);
  assert.equal(r.live, true);
  const beaucoup = Array.from({ length: 8 }, (_, i) => ({ id: 'p' + i }));
  assert.deepEqual([aLaTable(beaucoup, null).persos.length, aLaTable(beaucoup, null).reste], [5, 3]);
  // 4.2.2 : la suite de la liste, dépliée par « et 3 de plus »
  assert.deepEqual(aLaTable(beaucoup, null).autres.map((c) => c.id), ['p5', 'p6', 'p7']);
  assert.deepEqual(aLaTable(null, null), { persos: [], reste: 0, autres: [], live: false });
});

test('PV d’« À la table » : chiffres quand la fiche est lisible, sinon l’état de santé seul', () => {
  assert.deepEqual(pvDe({ sheet: { hp: { current: 27, max: 33 } } }), { cur: 27, max: 33, pct: 82, etat: 'hurt' });
  assert.equal(pvDe({ sheet: { hp: { current: 0, max: 33 } } }).etat, 'down');
  assert.deepEqual(pvDe({ hpState: 'bloodied' }), { cur: null, max: null, pct: 35, etat: 'bloodied' });
  assert.deepEqual(pvDe({ hpState: 'nimporte' }), { cur: null, max: null, pct: null, etat: '' });
});

test('textes de la coquille : français et anglais pour chaque clé, mêmes variables', () => {
  const fr = Object.keys(parts.fr), en = Object.keys(parts.en);
  assert.deepEqual(fr, en);
  for (const k of fr) {
    assert.ok(parts.fr[k] && parts.en[k], k);
    const v = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
    assert.equal(v(parts.fr[k]), v(parts.en[k]), k);
  }
});

test('aucune commande perdue : barre de commande dans le menu « … », recherche, jour/nuit, Claude et repli dans la coquille', () => {
  const shell = lire('web/src/core/shell.js');
  const actions = lire('web/src/core/actions.js');
  // la barre de commande (Ctrl+K) quitte l'en-tête pour le menu « … », même action et même nom
  assert.match(actions, /data-a="cmd-open">\$\{lucide\('terminal'\)\}<span>\$\{esc\(t\('nav\.command'\)\)\}/);
  for (const a of ['palette-open', 'ambient-toggle', 'undo', 'claude', 'menu-open', 'rail-toggle', 'help-here', 'sync-info']) assert.ok(shell.includes(`data-a="${a}"`) || shell.includes(`'${a}'`), a);
  // #subnav est dessiné dans l'en-tête (plus d'élément fixe dans la page)
  assert.doesNotMatch(lire('web/index.html'), /id="subnav"/);
  assert.match(shell, /class="subnav" id="subnav"/);
});

test('feuille de la coquille : rôles du contrat, aucune couleur en dur, ancrée sur les identifiants', () => {
  const css = lire('web/src/styles/coquille.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b(?![\w-])/i, 'couleur hexadécimale');
  assert.doesNotMatch(css, /\brgba?\(/, 'couleur rgb');
  for (const r of ['--bg-sunk', '--verre', '--surface-3', '--accent-text', '--e-1', '--r-plein', '--side']) assert.ok(css.includes(r) || r === '--verre', r);
  assert.match(css, /backdrop-filter: saturate\(1\.4\) blur\(14px\)/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
  // l'ancien cadre (rail de 2.0, en-tête de 48 px) a quitté base.css
  assert.doesNotMatch(lire('web/src/themes/base.css'), /\.rail-i \{|\.stab \{|\.tabs \{ position: fixed/);
});

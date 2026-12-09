// Vues personnalisées (2.2), côté client : modèles de départ, origine d'une vue (Réinitialiser), nom affiché
// (« Par défaut » traduit), cadre d'un panneau en mode « Personnaliser » (monter, descendre, tailles, masquer, retirer),
// écran du MJ par défaut, sections de la fiche, sans navigateur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// setLang écrit la langue sur <html> : un document minimal suffit
globalThis.document ??= { documentElement: { lang: '' } };
const { provideDicts, setLang } = await import('../../web/src/core/i18n.js');
import parts from '../../web/src/i18n/parts/vues.js';
import fr from '../../web/src/i18n/fr.js';
import en from '../../web/src/i18n/en.js';
import {
  TEMPLATES, applyTemplate, originWidgets, roleTemplate, pageLabel, toolsHtml, widgetFrame, slotFrame, gridAttrs, normalize, activePage,
  togglePeek, isFolded,
} from '../../web/src/core/dashboard.js';
import { ECRAN_MJ_PANELS, addPage } from '../../shared/layouts.js';

provideDicts({ fr: { ...fr, ...parts.fr }, en: { ...en, ...parts.en } });

test('modèles : la première vue créée est « Par défaut », les suivantes s’ajoutent ; un modèle remplace une vue vide', () => {
  setLang('fr');
  const d = applyTemplate(null, 'combat');
  assert.equal(d.pages.length, 1);
  assert.equal(d.pages[0].def, true);
  assert.equal(d.pages[0].from, 'tpl:combat');
  assert.deepEqual(d.pages[0].widgets.map((w) => `${w.type}:${w.size}`), ['perso:l', 'des:m', 'initiative:m', 'etats:s']);
  const n = applyTemplate(d, 'chroniqueur');
  assert.equal(n.pages.length, 2);
  assert.equal(activePage(n).name, 'Chroniqueur');
  assert.equal(activePage(n).from, 'tpl:chroniqueur');
  const blank = addPage(d, 'Vide');
  const r = applyTemplate(blank, 'papier', 'replace');
  assert.equal(r.pages.length, 2);
  assert.equal(activePage(r).name, 'Vide');
  assert.deepEqual(activePage(r).widgets.map((w) => w.type), ['notes', 'quetes', 'des', 'session']);
  assert.equal(applyTemplate(d, 'inconnu'), d);
});

test('Réinitialiser : modèle d’origine, vue copiée du MJ, sinon le modèle du rôle pour « Par défaut »', () => {
  assert.deepEqual(originWidgets({ from: 'tpl:papier' }), TEMPLATES.find((x) => x.id === 'papier').widgets);
  const gm = [{ id: 'g1', view: { widgets: [{ type: 'sorts', size: 'l' }] } }];
  assert.deepEqual(originWidgets({ from: 'gm:g1' }, { gmTemplates: gm }), [{ type: 'sorts', size: 'l' }]);
  // vue « Par défaut » de la 2.1 (origine inconnue) : le modèle du rôle
  assert.equal(roleTemplate('gm'), 'mj');
  assert.equal(roleTemplate('player'), 'complet');
  assert.deepEqual(originWidgets({ def: true }, { role: 'player' }), TEMPLATES.find((x) => x.id === 'complet').widgets);
  assert.deepEqual(originWidgets({ def: true, from: 'gm:retiree' }, { role: 'gm', gmTemplates: gm }), TEMPLATES.find((x) => x.id === 'mj').widgets);
  assert.equal(originWidgets({ name: 'Perso' }), null, 'vue vide créée à la main : rien à remettre');
});

test('nom affiché : « Par défaut » / « Default » selon la langue, jamais le nom stocké', () => {
  const d = normalize({ v: 1, pages: [{ id: 'p1', name: 'Principal', widgets: [] }, { id: 'p2', name: 'Combat', widgets: [] }, { id: 'p3', name: '', widgets: [] }] });
  setLang('fr');
  assert.equal(pageLabel(d.pages[0]), 'Par défaut');
  assert.equal(pageLabel(d.pages[1]), 'Combat');
  assert.equal(pageLabel(d.pages[2]), 'Sans titre');
  setLang('en');
  assert.equal(pageLabel(d.pages[0]), 'Default');
  assert.equal(pageLabel(d.pages[2]), 'Untitled');
  setLang('fr');
});

test('cadre en mode « Personnaliser » : poignée, monter / descendre bornés, tailles, masquer, retirer ; masqué sans contenu', () => {
  setLang('fr');
  const w = { id: 'w1', type: 'sorts', size: 'm' };
  const html = toolsHtml({ w, title: 'Sorts', index: 0, count: 3 });
  assert.match(html, /class="iconbtn sm wd-grip"[^>]*data-keys="grip"/);
  assert.match(html, /data-a="w-move" data-d="-1" aria-label="Monter Sorts" disabled/, 'premier : pas de « monter »');
  assert.doesNotMatch(html, /data-d="1" aria-label="Descendre Sorts" disabled/);
  assert.match(html, /value="m" data-a="w-size" checked/);
  assert.match(html, /data-a="w-hide" aria-pressed="false" aria-label="Masquer Sorts"/);
  assert.match(html, /data-a="w-remove"/);
  assert.doesNotMatch(toolsHtml({ w, title: 'Sorts', index: 2, count: 3, removable: false }), /w-remove/, 'écran du MJ : on masque, on ne retire pas');
  assert.match(toolsHtml({ w, title: 'Sorts', index: 2, count: 3 }), /data-d="1" aria-label="Descendre Sorts" disabled/);
  const def = { id: 'sorts', title: 'w.sorts.title', icon: 'wand', sizes: ['s', 'm', 'l'] };
  const hidden = widgetFrame({ w: { ...w, hidden: true }, def, out: { title: 'Sorts', body: '<p>CONTENU</p>', tools: '<b>OUTIL</b>' }, editing: true, index: 0, count: 1 });
  assert.match(hidden, /class="wd wd-m wd-hidden"/);
  assert.doesNotMatch(hidden, /CONTENU|OUTIL/, 'un module masqué ne montre ni son contenu ni ses outils');
  assert.match(hidden, /aria-pressed="true"/);
  const shown = widgetFrame({ w, def, out: { title: 'Sorts', body: '<p>CONTENU</p>' }, editing: false, index: 0, count: 1 });
  assert.match(shown, /CONTENU/);
  assert.doesNotMatch(shown, /wd-tools/, 'hors mode Personnaliser : pas d’outils');
  const slot = slotFrame({ w: { id: 'w-init', type: 'init', size: 's' }, title: 'Initiative', inner: '<section class="card mj-panel mj-p-init">X</section>', editing: true, index: 0, count: 10 });
  assert.match(slot, /class="lay-slot wd-s lay-slot-edit" data-key="w-w-init" data-w="w-init" data-lay-type="init"/);
  assert.match(slot, /mj-p-init/);
  // replier : bouton dans la barre ; replié = titre seul (bouton pour l'ouvrir hors mode Personnaliser), contenu non montré
  assert.match(html, /data-a="w-fold" aria-pressed="false" aria-label="Replier Sorts"/);
  const fw = { ...w, collapsed: true };
  const folded = widgetFrame({ w: fw, def, out: { title: 'Sorts', body: '<p>CONTENU</p>' }, editing: false, index: 0, count: 1 });
  assert.match(folded, /class="wd wd-m wd-folded"/);
  assert.match(folded, /data-a="w-peek" aria-expanded="false"/);
  assert.doesNotMatch(folded, /CONTENU/);
  const foldedEdit = widgetFrame({ w: fw, def, out: {}, editing: true, index: 0, count: 1 });
  assert.match(foldedEdit, /data-a="w-fold" aria-pressed="true"/);
  assert.doesNotMatch(foldedEdit, /w-peek/, 'en mode Personnaliser, on règle le repli dans la barre');
  togglePeek('w1');
  const peek = widgetFrame({ w: fw, def, out: { title: 'Sorts', body: '<p>CONTENU</p>' }, editing: false, index: 0, count: 1 });
  assert.match(peek, /CONTENU/, 'coup d’œil : le contenu s’affiche');
  assert.match(peek, /data-a="w-peek" aria-expanded="true" aria-label="Replier Sorts"/);
  assert.equal(togglePeek('w1'), false);
  assert.equal(isFolded(fw, false), true);
  assert.equal(isFolded({ ...fw, hidden: true }, false), false, 'masqué l’emporte sur replié');
  const slotFolded = slotFrame({ w: { id: 'w-tv', type: 'tv', size: 's', collapsed: true }, title: 'Écran de table', iconName: 'mjScreen', inner: '<section class="card"><div class="card-h"><h2>X</h2></div>BODY</section>', editing: false, index: 0, count: 10 });
  assert.match(slotFolded, /lay-folded/);
  assert.doesNotMatch(slotFolded, /BODY/);
  assert.match(gridAttrs({ layout: 'columns', cols: 3 }), /lay-cols lay-c3" data-flow="col/);
  assert.match(gridAttrs({ layout: 'grid' }), /lay-grid" data-flow="grid/);
});

test('écran du MJ par défaut : tous les panneaux, en petit, identifiants stables ; fiche à sections nommées', () => {
  const src = fs.readFileSync(new URL('../../web/src/views/_vues.js', import.meta.url), 'utf8');
  assert.match(src, /mjDefault = \(\) => \(\{ v: 2, active: 'pdef'/, 'identifiants fixes : le rendu ne recrée pas les panneaux');
  assert.match(src, /ECRAN_MJ_PANELS\.map\(\(id\) => \(\{ id: `w-\$\{id\}`, type: id, size: 's' \}\)\)/, 'tous les panneaux, en petit');
  assert.equal(ECRAN_MJ_PANELS.length, 14); // 2.9 (M10) : « Scène en cours » ; 3.0 (lot 4, MJ1) : « Régie » ; 3.2 (lot 10, MJ7) : « Carnet de bord »
  for (const id of ECRAN_MJ_PANELS) assert.ok(parts.fr[`lay.mj.${id}`] && parts.en[`lay.mj.${id}`], `description du panneau ${id}`);
  const fiche = fs.readFileSync(new URL('../../web/src/views/fiche.js', import.meta.url), 'utf8');
  for (const id of ['atks', 'equip', 'magic', 'actfeats', 'res', 'rest', 'xp', 'abil', 'skills', 'bonuses', 'say', 'details', 'feats']) assert.match(fiche, new RegExp(`\\['${id}', '`), `section ${id}`);
  // la fiche par défaut ne change pas : aucun bouton ajouté aux sections tant que rien n'est replié ni masqué
  assert.match(fiche, /if \(!pref\.collapsed\.includes\(id\) \|\| id === open\) return out;/);
});

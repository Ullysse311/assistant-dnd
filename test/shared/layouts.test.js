// Vues personnalisées (2.2) : modèle commun (shared/layouts.js) — passage de la v1 vers « Par défaut », opérations sur
// les vues et les panneaux, bornes, export / import strict, sections de la fiche, écrans épinglés, nettoyage serveur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeLayout, activePage, defaultPage, addWidget, removeWidget, resizeWidget, toggleWidget, moveWidget, replaceWidgets,
  setPageLayout, addPage, renamePage, removePage, setActive, duplicatePage, canAddPage, exportView, parseView, newLayout,
  mkWidgets, cleanFicheSections, orderSections, moveInList, sanitizeLayoutPrefs, cleanIdList, LIMITS, ECRAN_MJ_PANELS,
  collapseWidget, setStart, startPageId,
} from '../../shared/layouts.js';

const V1 = { v: 1, active: 'p2', pages: [
  { id: 'p1', name: 'Combat', widgets: [{ id: 'w1', type: 'perso', size: 'l' }, { id: 'w2', type: 'des', size: 's' }] },
  { id: 'p2', name: 'Notes', widgets: [{ id: 'w3', type: 'notes', size: 'm' }] },
] };

test('v1 → v2 : la première page devient « Par défaut », rien ne bouge à l’écran', () => {
  const d = normalizeLayout(V1);
  assert.equal(d.v, 2);
  assert.equal(d.active, 'p2', 'vue ouverte gardée');
  assert.equal(d.pages.length, 2);
  assert.equal(d.pages[0].def, true);
  assert.equal(d.pages[1].def, undefined);
  assert.deepEqual(d.pages[0].widgets, [{ id: 'w1', type: 'perso', size: 'l' }, { id: 'w2', type: 'des', size: 's' }]);
  assert.equal(d.pages[0].layout, 'grid');
  assert.equal(d.pages[0].name, 'Combat', 'le nom est gardé (affiché « Par défaut »)');
  assert.equal(normalizeLayout(null), null, 'jamais personnalisé');
  assert.equal(normalizeLayout({ pages: [] }), null);
  assert.equal(normalizeLayout({ pages: 'x' }), null);
  // relire une v2 ne change rien ; une seule vue par défaut, toujours en tête
  assert.deepEqual(normalizeLayout(d), d);
  const two = normalizeLayout({ pages: [{ id: 'a', widgets: [] }, { id: 'b', def: true, widgets: [] }, { id: 'c', def: true, widgets: [] }] });
  assert.deepEqual(two.pages.map((p) => `${p.id}:${!!p.def}`), ['b:true', 'a:false', 'c:false']);
  // tolérance : types et tailles mal formés, doublons d'identifiants, noms trop longs
  const messy = normalizeLayout({ pages: [{ id: 'p', name: 'x'.repeat(99), widgets: ['des', { id: 'w', type: 'BAD' }, { id: 'w', type: 'notes', size: 'xl' }, { id: 'w', type: 'sorts', hidden: true }, null] }] });
  assert.deepEqual(messy.pages[0].widgets.map((w) => `${w.type}:${w.size}:${!!w.hidden}`), ['des:m:false', 'notes:m:false', 'sorts:m:true']);
  assert.equal(new Set(messy.pages[0].widgets.map((w) => w.id)).size, 3, 'identifiants uniques');
  assert.equal(messy.pages[0].name.length, LIMITS.name);
});

test('bornes : 12 vues, 40 panneaux par vue', () => {
  const big = normalizeLayout({ pages: Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, widgets: Array.from({ length: 70 }, () => ({ type: 'notes' })) })) });
  assert.equal(big.pages.length, LIMITS.views);
  assert.ok(big.pages.every((p) => p.widgets.length === LIMITS.panels));
  assert.equal(canAddPage(big), false);
  assert.equal(addPage(big, 'Une de trop'), big, 'pas de 13e vue');
  assert.equal(duplicatePage(big, big.pages[0].id, 'Copie'), big);
  const full = activePage(big);
  assert.equal(activePage(addWidget(big, 'des')).widgets.length, full.widgets.length, 'pas de 41e panneau');
});

test('panneaux : ajouter, retirer, taille, masquer, déplacer (vue active ou désignée), sans toucher à l’original', () => {
  const d = normalizeLayout(V1);
  const frozen = JSON.stringify(d);
  let n = addWidget(d, 'sorts', 'l');
  assert.deepEqual(activePage(n).widgets.map((w) => w.type), ['notes', 'sorts']);
  n = resizeWidget(n, 'w3', 's');
  assert.equal(activePage(n).widgets[0].size, 's');
  n = resizeWidget(n, 'w3', 'xxl');
  assert.equal(activePage(n).widgets[0].size, 's', 'taille inconnue ignorée');
  n = toggleWidget(n, 'w3');
  assert.equal(activePage(n).widgets[0].hidden, true);
  n = toggleWidget(n, 'w3');
  assert.equal(activePage(n).widgets[0].hidden, undefined, 'masqué → affiché');
  n = toggleWidget(n, 'w3', true);
  assert.equal(activePage(n).widgets[0].hidden, true);
  const sid = activePage(n).widgets[1].id;
  n = moveWidget(n, sid, 0);
  assert.deepEqual(activePage(n).widgets.map((w) => w.type), ['sorts', 'notes']);
  n = moveWidget(n, sid, 99);
  assert.deepEqual(activePage(n).widgets.map((w) => w.type), ['notes', 'sorts'], 'index borné');
  n = removeWidget(n, sid);
  assert.deepEqual(activePage(n).widgets.map((w) => w.type), ['notes']);
  // sur une autre vue que l'active
  n = moveWidget(n, 'w2', 0, 'p1');
  assert.deepEqual(n.pages[0].widgets.map((w) => w.id), ['w2', 'w1']);
  assert.equal(JSON.stringify(d), frozen, 'fonctions pures');
});

test('vues : créer, nommer, dupliquer, supprimer (jamais « Par défaut »), réinitialiser, disposition', () => {
  let d = normalizeLayout(V1);
  d = addPage(d, 'Combat du soir', [['perso', 'l'], ['sorts', 'm'], ['des', 's']], { layout: 'columns', cols: 3 });
  const p = activePage(d);
  assert.equal(p.name, 'Combat du soir');
  assert.equal(p.layout, 'columns');
  assert.equal(p.cols, 3);
  assert.deepEqual(p.widgets.map((w) => `${w.type}:${w.size}`), ['perso:l', 'sorts:m', 'des:s']);
  d = renamePage(d, p.id, '  Combat  ');
  assert.equal(activePage(d).name, 'Combat');
  d = renamePage(d, 'p1', 'Autre');
  assert.equal(d.pages[0].name, 'Combat', 'la vue « Par défaut » ne se renomme pas');
  // dupliquer : mêmes panneaux (identifiants neufs), même disposition, ouverte
  d = toggleWidget(d, activePage(d).widgets[2].id, true);
  const before = activePage(d);
  d = duplicatePage(d, before.id, 'Combat bis');
  const dup = activePage(d);
  assert.notEqual(dup.id, before.id);
  assert.equal(dup.name, 'Combat bis');
  assert.deepEqual(dup.widgets.map((w) => `${w.type}:${w.size}:${!!w.hidden}`), before.widgets.map((w) => `${w.type}:${w.size}:${!!w.hidden}`));
  assert.ok(dup.widgets.every((w, i) => w.id !== before.widgets[i].id));
  assert.equal(dup.layout, 'columns');
  assert.equal(dup.def, undefined);
  // supprimer
  assert.equal(removePage(d, 'p1'), d, '« Par défaut » non supprimable');
  d = removePage(d, dup.id);
  assert.equal(d.pages.length, 3);
  assert.equal(d.active, 'p1', 'retour à la première vue');
  d = setActive(d, before.id);
  assert.equal(d.active, before.id);
  assert.equal(setActive(d, 'inconnue'), d);
  // réinitialiser : panneaux remplacés, origine gardée
  d = replaceWidgets(d, 'p1', [['notes', 'l']], { from: 'tpl:papier', layout: 'grid' });
  assert.deepEqual(defaultPage(d).widgets.map((w) => w.type), ['notes']);
  assert.equal(defaultPage(d).from, 'tpl:papier');
  d = setPageLayout(d, 'p1', 'columns', 1);
  assert.equal(defaultPage(d).layout, 'columns');
  assert.equal(defaultPage(d).cols, 1);
  d = setPageLayout(d, 'p1', 'mosaic', 7);
  assert.equal(defaultPage(d).layout, 'columns', 'disposition inconnue ignorée');
  assert.equal(defaultPage(d).cols, 2, 'colonnes bornées à 1-3');
  // sans disposition : la première vue créée est « Par défaut »
  const fresh = addPage(null, 'X', [['des', 's']]);
  assert.equal(fresh.pages.length, 1);
  assert.equal(fresh.pages[0].def, true);
  assert.equal(newLayout(mkWidgets([['init', 's']]), { from: 'default' }).pages[0].from, 'default');
});

test('export / import : format stable, lecture stricte et bornée', () => {
  const d = addPage(normalizeLayout(V1), 'Combat', [['perso', 'l'], ['sorts', 'm'], ['des', 's']], { layout: 'columns', cols: 2 });
  const page = toggleWidget(d, activePage(d).widgets[2].id, true);
  const ex = exportView(activePage(page), 'dashboard');
  assert.deepEqual(ex, { kind: 'grimoire-view', v: 2, surface: 'dashboard', name: 'Combat', layout: 'columns', cols: 2, widgets: [{ type: 'perso', size: 'l' }, { type: 'sorts', size: 'm' }, { type: 'des', size: 's', hidden: true }] });
  assert.ok(!JSON.stringify(ex).includes('"id"'), 'aucun identifiant exporté');
  // relecture : texte ou objet
  assert.deepEqual(parseView(JSON.stringify(ex)).view.widgets, ex.widgets);
  assert.equal(parseView(ex, { surface: 'dashboard' }).view.layout, 'columns');
  // erreurs
  assert.equal(parseView('{oops').error, 'json');
  assert.equal(parseView('[]').error, 'kind');
  assert.equal(parseView({ ...ex, kind: 'autre' }).error, 'kind');
  assert.equal(parseView({ ...ex, widgets: [] }).error, 'empty');
  assert.equal(parseView({ ...ex, widgets: [{ type: '<script>' }] }).error, 'panel');
  assert.equal(parseView({ ...ex, widgets: [{ type: 'notes', size: 'xxl' }] }).error, 'panel');
  assert.equal(parseView({ ...ex, surface: 'ecranMj' }, { surface: 'dashboard' }).error, 'surface');
  assert.equal(parseView({ ...ex, surface: 'cuisine' }).error, 'surface');
  const many = parseView({ ...ex, widgets: Array.from({ length: LIMITS.panels + 1 }, () => ({ type: 'notes' })) });
  assert.deepEqual(many, { error: 'panels', max: LIMITS.panels });
  assert.equal(parseView(JSON.stringify({ ...ex, name: 'x'.repeat(LIMITS.bytes) })).error, 'big');
  assert.equal(parseView({ ...ex, name: 'x'.repeat(LIMITS.bytes) }).error, 'big');
  assert.equal(parseView({ ...ex, name: 'Très  long'.repeat(10) }).view.name.length, LIMITS.name);
  // vue sans « surface » (fichier écrit à la main) : tableau de bord
  const { surface, ...noSurf } = ex;
  assert.equal(surface, 'dashboard');
  assert.equal(parseView(noSurf).view.surface, 'dashboard');
});

test('fiche et navigation : sections ordonnées et repliées, écrans épinglés', () => {
  const all = ['atks', 'equip', 'magic', 'res', 'rest'];
  assert.deepEqual(orderSections(all, ['magic', 'inconnue', 'atks']), ['magic', 'atks', 'equip', 'res', 'rest'], 'les sections nouvelles arrivent à la suite');
  assert.deepEqual(orderSections(all, []), all);
  assert.deepEqual(moveInList(['a', 'b', 'c'], 'c', 0), ['c', 'a', 'b']);
  assert.deepEqual(moveInList(['a', 'b', 'c'], 'z', 0), ['a', 'b', 'c']);
  assert.deepEqual(cleanFicheSections({ order: ['magic', 'magic', 'X Y', 3], collapsed: 'skills' }), { order: ['magic'], collapsed: [], hidden: [] });
  assert.deepEqual(cleanFicheSections({ hidden: ['say', 'say', '<b>'] }).hidden, ['say'], 'sections masquées : sans doublon ni identifiant douteux');
  assert.equal(cleanFicheSections('x'), null);
  assert.deepEqual(cleanIdList(['sorts', 'carte', 'sorts', '../x', 'a', 'b', 'c', 'd', 'e', 'f', 'g'], LIMITS.pins), ['sorts', 'carte', 'a', 'b', 'c', 'd', 'e', 'f']);
});

test('nettoyage serveur des préférences : dispositions, sections, épingles ; autres clés intactes ; null permis', () => {
  const out = sanitizeLayoutPrefs({ theme: 'tobin', activeCharacter: 'ch1', dashboard: V1, ecranMj: null, ficheSections: { order: ['magic'], collapsed: ['skills'] }, navPins: ['sorts', 'Bad!'], other: { x: 1 } });
  assert.equal(out.theme, 'tobin');
  assert.equal(out.activeCharacter, 'ch1');
  assert.deepEqual(out.other, { x: 1 });
  assert.equal(out.dashboard.v, 2);
  assert.equal(out.ecranMj, null);
  assert.deepEqual(out.navPins, ['sorts']);
  assert.deepEqual(out.ficheSections, { order: ['magic'], collapsed: ['skills'], hidden: [] });
  assert.equal(sanitizeLayoutPrefs({ dashboard: 'n’importe quoi' }).dashboard, null, 'disposition illisible → jamais personnalisé');
  assert.deepEqual(sanitizeLayoutPrefs({ theme: 'x' }), { theme: 'x' }, 'clé absente : rien ajouté');
  assert.deepEqual(ECRAN_MJ_PANELS.slice(0, 2), ['init', 'party']);
});

test('panneaux repliés et vue de départ : gardés, copiés, exportés, relus ; une vue supprimée n’est plus la vue de départ', () => {
  let d = addPage(normalizeLayout(V1), 'Enquête', [['notes', 'l'], ['quetes', 'm']]);
  const enquete = activePage(d).id;
  const wid = activePage(d).widgets[1].id;
  d = collapseWidget(d, wid);
  assert.equal(activePage(d).widgets[1].collapsed, true);
  assert.equal(collapseWidget(d, wid).pages.at(-1).widgets[1].collapsed, undefined, 'bascule');
  assert.equal(collapseWidget(d, wid, true).pages.at(-1).widgets[1].collapsed, true, 'valeur imposée');
  assert.equal(normalizeLayout(d).pages.at(-1).widgets[1].collapsed, true, 'relu par le serveur');
  assert.equal(normalizeLayout({ pages: [{ widgets: [{ type: 'notes', collapsed: 'oui' }] }] }).pages[0].widgets[0].collapsed, undefined, 'seulement true');
  assert.equal(duplicatePage(d, enquete, 'Copie').pages.at(-1).widgets[1].collapsed, true, 'la copie garde le repli');
  const ex = exportView(activePage(d));
  assert.deepEqual(ex.widgets[1], { type: 'quetes', size: 'm', collapsed: true });
  assert.equal(parseView(JSON.stringify(ex)).view.widgets[1].collapsed, true);
  // vue de départ
  assert.equal(startPageId(d), enquete, 'sans vue de départ : la dernière ouverte');
  d = setStart(d, 'p1');
  assert.equal(d.start, 'p1');
  assert.equal(startPageId(d), 'p1');
  assert.equal(d.active, enquete, 'choisir la vue de départ n’ouvre rien');
  assert.equal(normalizeLayout(d).start, 'p1', 'relue');
  assert.equal(normalizeLayout({ ...d, start: 'inconnue' }).start, undefined, 'vue de départ inconnue : oubliée');
  assert.equal(setStart(d, null).start, undefined, 'la dernière ouverte');
  assert.equal(setStart(d, 'zzz').start, undefined);
  const p2 = d.pages[1].id;
  d = setStart(d, p2);
  assert.equal(removePage(d, p2).start, undefined, 'vue de départ supprimée → la dernière ouverte');
  assert.equal(setStart(null, 'p1'), null);
});

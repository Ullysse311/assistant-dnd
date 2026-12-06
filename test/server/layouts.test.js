// Vues personnalisées (2.2) : préférences de disposition nettoyées et bornées, vues proposées par le MJ (droits),
// vérification d'une vue importée (bornes de taille), chacun ses vues.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { LIMITS } from '../../shared/layouts.js';

let srv, P;
before(async () => { srv = await startServer(); P = await party(srv); });
after(async () => { await srv.close(); });

const view = (widgets, extra = {}) => ({ kind: 'grimoire-view', v: 2, surface: 'dashboard', name: 'Combat', layout: 'columns', cols: 2, widgets, ...extra });

test('préférences : disposition v1 relue en v2 (« Par défaut » en tête), nettoyée et bornée', async () => {
  const { julien, remy, cid } = P;
  const v1 = { v: 1, active: 'p2', pages: [{ id: 'p1', name: 'Combat', widgets: [{ id: 'w1', type: 'perso', size: 'l' }, { id: 'w2', type: 'BAD TYPE' }, 'des'] }, { id: 'p2', name: 'Notes', widgets: [{ id: 'w3', type: 'notes', size: 'x' }] }] };
  const r = await julien.patch(`/api/campaigns/${cid}/prefs`, { dashboard: v1, theme: 'tobin' });
  assert.equal(r.status, 200, r.text);
  const d = (await julien.get(`/api/campaigns/${cid}/prefs`)).body.dashboard;
  assert.equal(d.v, 2);
  assert.equal(d.active, 'p2', 'la vue ouverte reste la même');
  assert.equal(d.pages[0].def, true, 'la première page devient la vue « Par défaut »');
  assert.equal(d.pages[1].def, undefined);
  assert.deepEqual(d.pages[0].widgets.map((w) => `${w.type}:${w.size}`), ['perso:l', 'des:m'], 'panneau mal formé écarté, nom seul accepté');
  assert.equal(d.pages[1].widgets[0].size, 'm', 'taille inconnue → moyen');
  assert.equal(d.pages[0].layout, 'grid');
  // panneau replié et vue de départ : gardés ; une vue de départ inconnue est oubliée
  const v2 = { ...d, start: 'p1', pages: d.pages.map((pg, i) => (i ? { ...pg, widgets: pg.widgets.map((w) => ({ ...w, collapsed: true })) } : pg)) };
  await julien.patch(`/api/campaigns/${cid}/prefs`, { dashboard: v2 });
  const d2 = (await julien.get(`/api/campaigns/${cid}/prefs`)).body.dashboard;
  assert.equal(d2.start, 'p1');
  assert.equal(d2.pages[1].widgets[0].collapsed, true);
  await julien.patch(`/api/campaigns/${cid}/prefs`, { dashboard: { ...v2, start: 'nulle-part' } });
  assert.equal((await julien.get(`/api/campaigns/${cid}/prefs`)).body.dashboard.start, undefined);
  // bornes : 12 vues, 40 panneaux, nom de 40 caractères
  const many = { v: 2, pages: Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, name: 'x'.repeat(80), widgets: Array.from({ length: 60 }, (__, j) => ({ id: `w${i}_${j}`, type: 'notes' })) })) };
  assert.equal((await julien.patch(`/api/campaigns/${cid}/prefs`, { ecranMj: many })).status, 200);
  const e = (await julien.get(`/api/campaigns/${cid}/prefs`)).body.ecranMj;
  assert.equal(e.pages.length, LIMITS.views);
  assert.equal(e.pages[3].widgets.length, LIMITS.panels);
  assert.equal(e.pages[3].name.length, LIMITS.name);
  // sections de la fiche et écrans épinglés
  await julien.patch(`/api/campaigns/${cid}/prefs`, { ficheSections: { order: ['magic', 'atks', 'magic', '<script>'], collapsed: ['skills', 42], hidden: ['say', 'say', { x: 1 }] }, navPins: ['sorts', 'carte', '../x', 'sorts'] });
  const p = (await julien.get(`/api/campaigns/${cid}/prefs`)).body;
  assert.deepEqual(p.ficheSections, { order: ['magic', 'atks'], collapsed: ['skills'], hidden: ['say'] });
  assert.deepEqual(p.navPins, ['sorts', 'carte']);
  assert.equal(p.theme, 'tobin', 'les autres préférences restent');
  // « Réinitialiser tout » : null permis
  await julien.patch(`/api/campaigns/${cid}/prefs`, { ecranMj: null });
  assert.equal((await julien.get(`/api/campaigns/${cid}/prefs`)).body.ecranMj, null);
  // chacun ses vues
  assert.equal((await remy.get(`/api/campaigns/${cid}/prefs`)).body.dashboard, undefined);
});

test('import : vue validée par le serveur (format, écran, taille, nombre de panneaux), messages traduits', async () => {
  const { julien, gm, cid } = P;
  const I = `/api/campaigns/${cid}/layouts/import`;
  const ok = await julien.post(I, { surface: 'dashboard', json: JSON.stringify(view([{ type: 'perso', size: 'l' }, { type: 'sorts' }, { type: 'des', size: 's', hidden: true }])) });
  assert.equal(ok.status, 200, ok.text);
  assert.deepEqual(ok.body.view.widgets, [{ type: 'perso', size: 'l' }, { type: 'sorts', size: 'm' }, { type: 'des', size: 's', hidden: true }]);
  assert.equal(ok.body.view.layout, 'columns');
  assert.equal(ok.body.view.cols, 2);
  const bad = async (body, msg) => { const r = await julien.post(I, body); assert.equal(r.status, 400, r.text); if (msg) assert.equal(r.body.error.message, msg); return r; };
  await bad({ json: '{pas du json' }, 'Vue : JSON illisible.');
  await bad({ json: JSON.stringify({ kind: 'autre', widgets: [] }) }, 'Ce fichier n’est pas une vue du Grimoire.');
  await bad({ json: JSON.stringify(view([])) }, 'Vue vide : aucun panneau.');
  await bad({ json: JSON.stringify(view([{ type: 'Perso Énorme' }])) }, 'Vue : panneau inconnu ou mal formé.');
  await bad({ json: JSON.stringify(view(Array.from({ length: LIMITS.panels + 1 }, () => ({ type: 'notes' })))) }, `Vue : ${LIMITS.panels} panneaux au plus.`);
  await bad({ json: JSON.stringify(view([{ type: 'notes' }], { name: 'x'.repeat(LIMITS.bytes) })) }, `Vue trop volumineuse (${Math.round(LIMITS.bytes / 1000)} Ko au plus).`);
  await bad({ surface: 'dashboard', json: JSON.stringify(view([{ type: 'init' }], { surface: 'ecranMj' })) }, 'Cette vue est faite pour un autre écran.');
  await bad({ surface: 'carte', view: view([{ type: 'notes' }]) }, 'Valeur invalide pour « écran ».');
  // l'écran du MJ n'est pas pour un joueur
  assert.equal((await julien.post(I, { surface: 'ecranMj', view: view([{ type: 'init' }], { surface: 'ecranMj' }) })).status, 403);
  assert.equal((await gm.post(I, { surface: 'ecranMj', view: view([{ type: 'init' }], { surface: 'ecranMj' }) })).status, 200);
  // en anglais pour un compte anglophone
  await gm.patch('/api/me', { lang: 'en' });
  const en = await gm.post(I, { json: '{oops' });
  assert.equal(en.body.error.message, 'View: unreadable JSON.');
  const big = await gm.post(I, { json: JSON.stringify(view(Array.from({ length: LIMITS.panels + 1 }, () => ({ type: 'notes' })))) });
  assert.equal(big.body.error.message, `View: at most ${LIMITS.panels} panels.`);
  await gm.patch('/api/me', { lang: 'fr' });
});

test('vues proposées par le MJ : lui seul les propose et les retire, les joueurs les lisent, leurs vues ne bougent pas', async () => {
  const { gm, julien, guest, cid } = P;
  const T = `/api/campaigns/${cid}/layouts/templates`;
  const before = (await julien.get(`/api/campaigns/${cid}/prefs`)).body;
  assert.equal((await julien.post(T, { surface: 'dashboard', name: 'Copie', view: view([{ type: 'notes' }]) })).status, 403, 'un joueur ne propose pas');
  assert.equal((await guest.post(T, { surface: 'dashboard', name: 'Copie', view: view([{ type: 'notes' }]) })).status, 403);
  const r = await gm.post(T, { surface: 'dashboard', name: 'Soir de combat', note: 'PV, sorts et dés', view: view([{ type: 'perso', size: 'l' }, { type: 'sorts' }, { type: 'des' }]) });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.name, 'Soir de combat');
  assert.equal(r.body.view.widgets.length, 3);
  const mj = await gm.post(T, { surface: 'ecranMj', name: 'Combat MJ', view: view([{ type: 'init', size: 'l' }, { type: 'party' }], { surface: 'ecranMj' }) });
  assert.equal(mj.status, 201, mj.text);
  assert.equal((await gm.post(T, { surface: 'dashboard', name: 'Vide', view: view([]) })).status, 400, 'vue validée comme un import');
  // lecture : les joueurs ne voient que celles du tableau de bord
  const lj = (await julien.get(T)).body.items;
  assert.deepEqual(lj.map((x) => x.name), ['Soir de combat']);
  assert.ok(lj[0].byName, 'nom du MJ');
  assert.equal((await gm.get(T)).body.items.length, 2);
  assert.equal((await guest.get(T)).body.items.length, 1);
  // jamais servies avec la campagne, ni écrites par les réglages
  const camp = (await julien.get(`/api/campaigns/${cid}`)).body;
  assert.equal(camp.settings.layoutTemplates, undefined);
  await gm.patch(`/api/campaigns/${cid}`, { settings: { layoutTemplates: [] } });
  assert.equal((await gm.get(T)).body.items.length, 2, 'les réglages ne remplacent pas les vues proposées');
  // les préférences des joueurs ne bougent pas
  assert.deepEqual((await julien.get(`/api/campaigns/${cid}/prefs`)).body, before);
  // retrait : le MJ seulement
  assert.equal((await julien.del(`${T}/${r.body.id}`)).status, 403);
  assert.equal((await gm.del(`${T}/${r.body.id}`)).status, 200);
  assert.equal((await gm.del(`${T}/${r.body.id}`)).status, 404);
  assert.equal((await julien.get(T)).body.items.length, 0);
  // borne : 8 vues proposées
  for (let i = 0; i < LIMITS.templates - 1; i++) assert.equal((await gm.post(T, { name: `V${i}`, view: view([{ type: 'notes' }]) })).status, 201);
  const over = await gm.post(T, { name: 'Une de trop', view: view([{ type: 'notes' }]) });
  assert.equal(over.status, 400);
  assert.equal(over.body.error.message, `Vues proposées : ${LIMITS.templates} au plus, retire-en une d’abord.`);
});

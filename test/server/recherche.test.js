// Recherche plein texte (3.1, lot 6, BK7) : accents et ligatures, fautes de frappe, extraits surlignés, filtres
// (auteur, soirée, types, groupes), droits (joueur, autre joueur, invité, MJ, connecteur Claude), commentaires,
// fiches des règles (statistiques des monstres, fiches masquées), contenu des fiches de personnage, index tenu à jour
// par chaque écriture, reconstruction et contrôle de nuit, chuchotements et cartes jamais indexés.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { connectAs, mcpClient, textOf } from './mcp-helpers.js';
import * as search from '../../server/services/search.js';
import { generate, modelToData } from '../../shared/mapgen.js';

let srv, P, cid;
const C = (p = '') => `/api/campaigns/${cid}${p}`;
const S = (who, q, extra = '') => who.get(C(`/search?q=${encodeURIComponent(q)}${extra}`));
const ids = (r) => r.body.entries.map((e) => e.id);
const titres = (r) => r.body.entries.map((e) => e.title);
const creer = async (who, body) => { const r = await who.post(C('/entries'), body); assert.equal(r.status, 201, r.text); return r.body; };
const E = {};

before(async () => {
  srv = await startServer(); P = await party(srv); cid = P.cid;
  E.chateau = await creer(P.gm, { type: 'place', title: 'Le Château de l’Évêque', body: 'Une tour penchée au-dessus du fleuve.', visibility: 'group' });
  E.coeur = await creer(P.gm, { type: 'item', title: 'Cœur de pierre', body: 'Une gemme qui bat comme un cœur.', visibility: 'group' });
  E.dragon = await creer(P.gm, { type: 'creature', title: 'Le dragon rouge du Mont Brûlé', body: 'Il dort sur un tas d’or depuis cent ans.', visibility: 'group' });
  const long = `${'Le voyage fut long et sans histoire. '.repeat(12)}Soudain, la caravane croisa un basilic affamé près du gué. ${'On marcha encore des jours entiers. '.repeat(12)}`;
  E.long = await creer(P.julien, { type: 'note', title: 'Journal de route', body: long, visibility: 'group' });
  E.privee = await creer(P.julien, { type: 'note', title: 'Mes soupçons', body: 'Je pense que Zorglubio est un traître.', visibility: 'private' });
  E.secret = await creer(P.gm, { type: 'npc', title: 'Mordrakhan', body: 'Le vrai maître de la guilde des voleurs.', visibility: 'gm' });
  E.custom = await creer(P.julien, { type: 'note', title: 'Pour Rémy seulement', body: 'Le mot de passe est Quetzalbor.', visibility: 'custom', acl: [P.remy.user.id] });
  E.donnees = await creer(P.gm, { type: 'npc', title: 'Aubergiste', body: '', data: { role: 'Tenancière du Sanglier Ivre', tags: ['taverne', 'rumeurs'] }, visibility: 'group' });
});
after(async () => { await srv.close(); });

test('accents, ligatures et casse ignorés ; début de mot trouvé', async () => {
  for (const q of ['chateau eveque', 'CHÂTEAU', 'évêq', 'Eveque chat']) assert.ok(ids(await S(P.remy, q)).includes(E.chateau.id), q);
  for (const q of ['coeur', 'cœur', 'COEUR DE PIERRE']) assert.ok(ids(await S(P.remy, q)).includes(E.coeur.id), q);
  // données de l'entrée (rôle, étiquettes) indexées avec le titre et le corps
  assert.ok(ids(await S(P.remy, 'tenanciere sanglier')).includes(E.donnees.id));
  assert.ok(ids(await S(P.remy, 'taverne')).includes(E.donnees.id));
});

test('fautes de frappe : « dragn », « dargon », « drgaon rouge » trouvent le dragon, avec passage surligné ; jamais la variante', async () => {
  for (const q of ['dragn', 'dargon', 'drgaon rouge', 'dragonn']) {
    const r = await S(P.remy, q);
    assert.equal(r.status, 200);
    const hit = r.body.entries.find((e) => e.id === E.dragon.id);
    assert.ok(hit, `${q} : ${JSON.stringify(titres(r))}`);
    assert.equal(r.body.fuzzy, true, q);
    assert.equal(hit.match.approx, true);
    const [a, b] = hit.match.title[0];
    assert.equal(hit.title.slice(a, b).toLowerCase(), 'dragon', `${q} : passage surligné`);
    assert.ok(!JSON.stringify(r.body).includes('"variantes"'));
  }
  // exact : pas de « fuzzy »
  const r = await S(P.remy, 'dragon');
  assert.equal(r.body.fuzzy, false);
  assert.equal(r.body.entries[0].id, E.dragon.id);
  // fuzzy=0 coupe la tolérance
  assert.ok(!ids(await S(P.remy, 'dargon', '&fuzzy=0')).includes(E.dragon.id));
  // mots de moins de 4 lettres : pas de faute admise (« or » ne devient pas « ors »)
  assert.ok(!ids(await S(P.remy, 'drz')).includes(E.dragon.id));
});

test('extrait autour du mot trouvé, coupé par « … », positions surlignées dans l’extrait', async () => {
  const r = await S(P.remy, 'basilic');
  const hit = r.body.entries.find((e) => e.id === E.long.id);
  assert.ok(hit);
  const ex = hit.match.extrait;
  assert.ok(ex.texte.startsWith('… ') && ex.texte.endsWith(' …'), ex.texte);
  assert.ok(ex.texte.length < 260);
  assert.equal(ex.hl.length, 1);
  assert.equal(ex.texte.slice(ex.hl[0][0], ex.hl[0][1]), 'basilic');
  // le résumé habituel reste là (contrat de l'API inchangé)
  assert.equal(typeof hit.excerpt, 'string');
  assert.equal(hit.body, undefined);
});

test('droits : note privée, secret du MJ, liste choisie — introuvables pour qui ne les lit pas, même avec une faute', async () => {
  // note privée de Julien : lui seul (ni Rémy, ni le MJ, ni l'invité)
  assert.ok(ids(await S(P.julien, 'zorglubio')).includes(E.privee.id));
  for (const who of [P.remy, P.gm, P.guest]) {
    for (const q of ['zorglubio', 'zorglu', 'zorgluibo', 'soupcons']) {
      const r = await S(who, q);
      assert.ok(!ids(r).includes(E.privee.id), q);
      // 4.0 (srd-francais) : le texte officiel français du SRD dit aussi « soupçons » (table des compétences) : une fiche
      // des règles peut répondre ; rien de la note privée, ni dans le contenu de campagne, ni dans les règles
      const { regles = [], ...campagne } = r.body;
      assert.doesNotMatch(JSON.stringify(campagne), /zorglub|soupçons/i, q);
      assert.doesNotMatch(JSON.stringify(regles), /zorglub/i, q);
      assert.ok(regles.every((h) => h.kind !== 'e' && h.id !== E.privee.id), q);
      if (q !== 'soupcons') assert.equal(r.body.fuzzy, false, `${q} : rien ne dit qu'une variante existe`);
    }
  }
  // secret du MJ : le MJ seul
  assert.ok(ids(await S(P.gm, 'mordrakhan')).includes(E.secret.id));
  assert.ok(ids(await S(P.gm, 'mordrakan')).includes(E.secret.id), 'le MJ profite des fautes sur ses secrets');
  for (const who of [P.julien, P.remy, P.guest]) {
    for (const q of ['mordrakhan', 'mordrakan', 'voleurs guilde']) assert.doesNotMatch(JSON.stringify((await S(who, q)).body), /mordrakhan|vrai maître/i, q);
  }
  // liste choisie : Julien et Rémy, pas le MJ ni l'invité
  assert.ok(ids(await S(P.remy, 'quetzalbor')).includes(E.custom.id));
  for (const who of [P.gm, P.guest]) assert.doesNotMatch(JSON.stringify((await S(who, 'quetzalbor')).body), /quetzalbor/i);
});

test('connecteur Claude : même règle (note privée et secret du MJ introuvables, faute corrigée pour le reste)', async () => {
  const { tokens } = await connectAs(srv, 'remy');
  const mcp = await mcpClient(srv.base, tokens.access_token);
  try {
    // (le titre de la réponse reprend la saisie : on regarde les résultats)
    const t1 = textOf(await mcp.callTool({ name: 'search', arguments: { q: 'zorglubio' } }));
    assert.doesNotMatch(t1, /soupçons|traître/i);
    assert.match(t1, /\(0\)/);
    const t2 = textOf(await mcp.callTool({ name: 'search', arguments: { q: 'mordrakan' } }));
    assert.doesNotMatch(t2, /mordrakhan|vrai maître/i);
    const t3 = textOf(await mcp.callTool({ name: 'search', arguments: { q: 'dargon' } }));
    assert.match(t3, /dragon rouge/i);
  } finally { await mcp.close(); }
});

test('commentaires : trouvés avec leur entrée ; un commentaire écrit quand l’élément était secret reste caché après publication', async () => {
  const page = await creer(P.gm, { type: 'quest', title: 'La quête du calice', body: 'Retrouver le calice.', visibility: 'gm' });
  assert.equal((await P.gm.post(C(`/entries/${page.id}/comments`), { body: 'Note du MJ : le calice est maudit (Ozymandor).' })).status, 201);
  assert.equal((await P.gm.post(C(`/entries/${page.id}/visibility`), { visibility: 'group' })).status, 200);
  const c2 = await P.julien.post(C(`/entries/${page.id}/comments`), { body: 'On devrait demander à Ozymandor le sage.' });
  assert.equal(c2.status, 201);
  const g = await S(P.gm, 'ozymandor');
  assert.equal(g.body.comments.length, 2);
  const j = await S(P.remy, 'ozymandor');
  assert.deepEqual(j.body.comments.map((c) => c.id), [c2.body.id], 'le commentaire d’avant la publication reste au MJ');
  const c = j.body.comments[0];
  assert.equal(c.entryId, page.id);
  assert.equal(c.entryTitle, 'La quête du calice');
  assert.equal(c.authorName, 'julien');
  assert.equal(c.match.extrait.texte.slice(...c.match.extrait.hl[0]), 'Ozymandor');
  assert.doesNotMatch(JSON.stringify(j.body), /maudit/);
  // effacé : plus trouvé
  assert.equal((await P.julien.del(C(`/comments/${c2.body.id}`))).status, 200);
  assert.equal((await S(P.remy, 'ozymandor')).body.comments.length, 0);
  // groupes : kinds=c seulement les commentaires
  const k = await S(P.gm, 'ozymandor', '&kinds=c');
  assert.equal(k.body.entries.length, 0);
});

test('filtres : soirée (« chercher dans cette session »), auteur, types', async () => {
  const s1 = (await P.gm.post(C('/sessions'), { title: 'Soirée des cendres' })).body;
  assert.equal((await P.julien.post(C(`/sessions/${s1.id}/feed`), { body: 'Le phénix renaît de ses cendres.', kind: 'other', visibility: 'group' })).status, 201);
  await creer(P.remy, { type: 'note', title: 'Phénix', body: 'Hors de toute soirée : un phénix sur la carte.', visibility: 'group' });
  const tout = await S(P.remy, 'phenix');
  assert.ok(tout.body.entries.length >= 2);
  const dans = await S(P.remy, 'phenix', `&session=${s1.id}`);
  assert.ok(dans.body.entries.length >= 1);
  assert.ok(dans.body.entries.every((e) => e.sessionId === s1.id || e.id === s1.id), JSON.stringify(dans.body.entries.map((e) => [e.title, e.sessionId])));
  assert.equal(dans.body.srd, undefined, 'pas de règles dans une soirée');
  // auteur
  const moi = await S(P.remy, 'phenix', '&author=me');
  assert.ok(moi.body.entries.length >= 1 && moi.body.entries.every((e) => e.ownerId === P.remy.user.id));
  const deJulien = await S(P.remy, 'phenix', `&author=${P.julien.user.id}`);
  assert.ok(deJulien.body.entries.every((e) => e.ownerId === P.julien.user.id));
  // types
  const notes = await S(P.remy, 'phenix', '&types=note');
  assert.ok(notes.body.entries.length >= 1 && notes.body.entries.every((e) => e.type === 'note'));
  assert.equal((await S(P.remy, 'phenix', '&types=inconnu')).body.entries.length, 0);
});

test('fiches des règles : plein texte, statistiques des monstres cachées au joueur, fiches masquées par le MJ', async () => {
  const r0 = search.indexerRegles(srv.ctx, 'srd52', { force: true });
  assert.equal(r0.fait, true);
  assert.ok(r0.fiches > 1000, `${r0.fiches} fiches`);
  assert.equal(search.indexerRegles(srv.ctx, 'srd52').fait, false, 'déjà à jour : rien à refaire');
  // un mot du texte d'un sort (pas de son nom)
  const r = await S(P.remy, 'warded area');
  assert.ok(r.body.regles.some((h) => h.kind === 'sort' && h.id === 'alarm'), JSON.stringify(r.body.regles.slice(0, 3)));
  const alarm = r.body.regles.find((h) => h.id === 'alarm');
  assert.equal(alarm.fr, 'Alarme');
  assert.ok(alarm.match.extrait.hl.length >= 1);
  // nom français, accents ignorés, faute corrigée
  assert.ok((await S(P.remy, 'boule de feu')).body.regles.some((h) => h.id === 'fireball'));
  assert.ok((await S(P.remy, 'fierball')).body.regles.some((h) => h.id === 'fireball'));
  // monstre : texte des statistiques (« Legendary Resistance ») caché au joueur (réglage « révélées » par défaut)
  const gm = await S(P.gm, 'legendary resistance');
  assert.ok(gm.body.regles.some((h) => h.kind === 'monstre'), 'le MJ trouve par le texte du bloc de statistiques');
  const j = await S(P.remy, 'legendary resistance');
  assert.ok(!j.body.regles.some((h) => h.kind === 'monstre'), `le joueur ne trouve pas un monstre par ses statistiques : ${JSON.stringify(j.body.regles.map((h) => h.id))}`);
  const parNom = await S(P.remy, 'adult brass dragon');
  const m = parNom.body.regles.find((h) => h.id === 'adult-brass-dragon');
  assert.ok(m, 'trouvé par son nom');
  assert.equal(m.match.extrait, null, 'sans extrait de ses statistiques');
  // fiche masquée par le MJ : retirée pour le joueur, marquée pour le MJ
  assert.equal((await P.gm.patch(C(), { settings: { hiddenRefs: { sort: ['fireball'] } } })).status, 200);
  assert.ok(!(await S(P.remy, 'boule de feu')).body.regles.some((h) => h.id === 'fireball'));
  assert.equal((await S(P.gm, 'boule de feu')).body.regles.find((h) => h.id === 'fireball')?.hidden, true);
  await P.gm.patch(C(), { settings: { hiddenRefs: {} } });
  // srd=0 : ni règles ni noms
  const sans = await S(P.remy, 'boule de feu', '&srd=0');
  assert.equal(sans.body.regles.length, 0);
  assert.equal(sans.body.srd, undefined);
});

test('contenu des fiches de personnage : les siennes et celles partagées en entier, pas celles montrées en « état »', async () => {
  const a = (await P.julien.post(C('/characters'), { name: 'Ysolde', options: { class: 'fighter', level: 1 }, shareGroup: 'full' })).body.id;
  const b = (await P.remy.post(C('/characters'), { name: 'Garance', options: { class: 'fighter', level: 1 }, shareGroup: 'status' })).body.id;
  const ecrire = (who, id, notes) => {
    const row = srv.ctx.db.prepare('SELECT sheet FROM characters WHERE id = ?').get(id);
    const s = JSON.parse(row.sheet); s.notes = notes;
    srv.ctx.db.prepare('UPDATE characters SET sheet = ? WHERE id = ?').run(JSON.stringify(s), id);
  };
  ecrire(P.julien, a, 'Porte au cou une pierre de lune héritée de sa tante Pétronille.');
  ecrire(P.remy, b, 'A juré la perte du baron Valdémar.');
  const j = await S(P.julien, 'petronille');
  assert.equal(j.body.fiche.length, 1);
  assert.equal(j.body.fiche[0].characterId, a);
  assert.equal(j.body.fiche[0].champ, 'notes');
  assert.equal(j.body.fiche[0].match.extrait.texte.slice(...j.body.fiche[0].match.extrait.hl[0]), 'Pétronille');
  assert.equal((await S(P.remy, 'petronille')).body.fiche.length, 1, 'partagée en entier avec le groupe');
  assert.equal((await S(P.remy, 'valdemar')).body.fiche.length, 1, 'la sienne');
  for (const who of [P.julien, P.guest]) assert.equal((await S(who, 'valdemar')).body.fiche.length, 0, 'fiche montrée en « état » seulement');
  // personnages par le nom, accents ignorés
  assert.ok((await S(P.guest, 'ysolde')).body.characters.some((c) => c.id === a));
});

test('index tenu à jour : modification, corbeille, restauration, effacement définitif ; mêmes résultats après reconstruction', async () => {
  const e = await creer(P.julien, { type: 'note', title: 'Brouillon', body: 'Un mot rare : xylophagor.', visibility: 'group' });
  assert.ok(ids(await S(P.remy, 'xylophagor')).includes(e.id));
  assert.equal((await P.julien.patch(C(`/entries/${e.id}`), { body: 'Un autre mot : pyrogrimace.', ifVersion: e.version })).status, 200);
  assert.ok(!ids(await S(P.remy, 'xylophagor')).includes(e.id), 'ancien mot oublié');
  assert.ok(ids(await S(P.remy, 'pyrogrimace')).includes(e.id), 'nouveau mot trouvé');
  assert.equal((await P.julien.del(C(`/entries/${e.id}`))).status, 200);
  assert.ok(!ids(await S(P.remy, 'pyrogrimace')).includes(e.id), 'à la corbeille : introuvable');
  assert.ok(!ids(await S(P.julien, 'pyrogrimace')).includes(e.id), 'même pour l’auteur (la corbeille a son écran)');
  assert.equal((await P.julien.post(C(`/entries/${e.id}/restore`))).status, 200);
  assert.ok(ids(await S(P.remy, 'pyrogrimace')).includes(e.id), 'restaurée : retrouvée');
  // reconstruction complète : mêmes résultats
  const avant = { a: ids(await S(P.remy, 'dragon')), b: ids(await S(P.gm, 'mordrakhan')), c: (await S(P.remy, 'boule de feu')).body.regles.map((h) => h.id) };
  const r = search.reconstruire(srv.ctx);
  assert.ok(r.entrees > 5 && r.regles > 1000, JSON.stringify(r));
  assert.deepEqual({ a: ids(await S(P.remy, 'dragon')), b: ids(await S(P.gm, 'mordrakhan')), c: (await S(P.remy, 'boule de feu')).body.regles.map((h) => h.id) }, avant);
  // effacement définitif : la ligne de l'index part avec l'entrée
  assert.equal((await P.julien.del(C(`/entries/${e.id}`))).status, 200);
  assert.equal((await P.julien.del(C(`/entries/${e.id}/purge`))).status, 200);
  assert.equal(srv.ctx.db.prepare("SELECT count(*) FROM search_docs WHERE kind = 'e' AND ref = ?").pluck().get(e.id), 0);
});

test('contrôle de nuit : index qui a dérivé → reconstruit ; sinon rien', async () => {
  let v = search.verifier(srv.ctx);
  assert.equal(v.ok, true, JSON.stringify(v));
  assert.equal(v.reconstruit, null);
  // une ligne perdue (base restaurée à la main, par exemple)
  srv.ctx.db.prepare("DELETE FROM search_docs WHERE kind = 'e' AND ref = ?").run(E.dragon.id);
  v = search.verifier(srv.ctx);
  assert.equal(v.ok, false);
  assert.ok(v.reconstruit);
  assert.ok(ids(await S(P.remy, 'dragon')).includes(E.dragon.id));
  const t = search.tailleIndex(srv.ctx);
  assert.ok(t.lignes.e > 5 && t.lignes.r > 1000 && t.termes > 1000, JSON.stringify(t));
});

test('jamais indexés : chuchotements, contenu des cartes (étiquettes sous le brouillard)', async () => {
  const s = (await P.gm.post(C('/sessions'), { title: 'Soirée des murmures', present: [P.gm.user.id, P.julien.user.id, P.remy.user.id] })).body;
  await P.julien.post(C(`/sessions/${s.id}/join`), {});
  const w = await P.julien.post(C('/whispers'), { with: [P.remy.user.id], body: 'Psst : Brindacierix nous trahira.', sessionId: s.id });
  assert.equal(w.status, 201, w.text);
  assert.equal(srv.ctx.db.prepare("SELECT count(*) FROM search_vocab WHERE term LIKE 'brindacierix%'").pluck().get(), 0, 'aucun mot d’un chuchotement dans l’index');
  for (const who of [P.julien, P.remy, P.gm]) assert.doesNotMatch(JSON.stringify((await S(who, 'brindacierix')).body), /brindacier/i);
  assert.deepEqual(srv.ctx.db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND (tbl_name LIKE 'whisper%' OR tbl_name LIKE 'character%')").all(), []);
  const m = generate({ type: 'dungeon', cols: 30, rows: 20, density: 0.6, seed: 'graine-recherche' });
  m.labels.push({ id: 'lhid', x: (m.cols - 2) * m.cell, y: (m.rows - 2) * m.cell, text: 'Tour de Gorgonzar', size: 2 });
  m.notes = { 0: 'Note secrète : Gorgonzar dort ici' };
  const carte = await creer(P.gm, { type: 'map', title: 'Carte du marais', body: '', visibility: 'group', data: modelToData(m, { fog: true }) });
  assert.equal(srv.ctx.db.prepare("SELECT count(*) FROM search_vocab WHERE term = 'gorgonzar'").pluck().get(), 0);
  assert.ok(!ids(await S(P.remy, 'gorgonzar')).includes(carte.id));
});

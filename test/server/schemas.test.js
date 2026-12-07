// Schémas de domaine (2.13, BK3) : un schéma zod par type d'entrée et pour la fiche de personnage, vérifiés à chaque
// écriture (REST, connecteur, imports) avec un message clair en français et en anglais ; version des données et mise à
// niveau à la lecture ; règle d'or : toute donnée existante se relit, rien n'est perdu (base de démonstration, anciennes
// formes, fiches de toutes les versions de règles), une valeur ancienne inchangée n'est jamais refusée.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import Database from 'better-sqlite3';
import { z } from 'zod';
import { startServer, party } from './helpers.js';
import { TYPES } from '../../server/services/entries.js';
import { SCHEMAS_DONNEES, SCHEMA_FICHE, VERSION_DONNEES, monterDonnees, monterFiche, sansVersion, donneesPretes, fichePrete, ecarts, jsonDonneesPret, dejaEnregistre } from '../../server/schemas/index.js';
import { tr } from '../../server/lib/i18n.js';
import * as R from '../../shared/rules/index.js';

const ROOT = new URL('../../', import.meta.url);
const err = (fn) => { try { fn(); } catch (e) { return e; } assert.fail('aurait dû refuser'); };

// ------------------------------------------------------------ schémas et mise à niveau (sans serveur)

test('un schéma par type d’entrée (les 39 de TYPES) et un pour la fiche ; exportables en JSON Schema', () => {
  assert.equal(TYPES.length, 39);
  assert.deepEqual(Object.keys(SCHEMAS_DONNEES).sort(), [...TYPES].sort());
  for (const t of TYPES) assert.equal(SCHEMAS_DONNEES[t].safeParse({}).success, true, `${t} : une data vide est valable`);
  assert.equal(SCHEMA_FICHE.safeParse({ name: 'Suivi léger', hp: 22, ac: 15 }).success, true, 'fiche légère');
  // futurs usages (contrats QA4, API typée BK6, sorties d'IA IA4) : schéma JSON lisible
  const js = z.toJSONSchema(SCHEMAS_DONNEES.quest, { unrepresentable: 'any', io: 'input' });
  assert.equal(js.type, 'object');
  assert.ok('status' in js.properties && 'tags' in js.properties);
});

test('mise à niveau 0 → 1 : anciennes valeurs libres reconnues, rien de perdu, la data d’origine intacte', () => {
  const old = { status: 'Vaincus', statusNote: 'près du gué', tags: 'bois, nuit', portraitLicense: 'CC BY-SA 4.0', portraitCredit: 'Auteur', inconnu: { garde: [1, 2] } };
  const up = monterDonnees('creature', old);
  assert.notEqual(up, old, 'copie');
  assert.equal(old.status, 'Vaincus', 'data d’origine non modifiée');
  assert.deepEqual(up, { status: 'defeated', statusNote: 'près du gué', tags: ['bois', 'nuit'], portraitLicense: 'cc-by-sa', portraitCredit: 'Auteur', inconnu: { garde: [1, 2] }, _v: VERSION_DONNEES });
  assert.equal(monterDonnees('creature', { status: 'heard' }).status, 'rumor', '« heard » de la 1.x');
  assert.equal(monterDonnees('creature', { status: 'Aperçu au loin' }).status, 'Aperçu au loin', 'sans équivalent : gardé tel quel');
  assert.equal(monterDonnees('npc', { attitude: 'Amicale' }).attitude, 'friendly');
  assert.equal(monterDonnees('npc', { attitude: 'méfiante' }).attitude, 'méfiante');
  assert.equal(monterDonnees('npc', { attitude: 'Mort' }).attitude, 'dead', 'lu par le client comme « mort »');
  assert.equal(monterDonnees('quest', { status: 'Vaincus' }).status, 'Vaincus', 'chaque étape ne touche que son type');
  const cur = { _v: VERSION_DONNEES, status: 'met' };
  assert.equal(monterDonnees('creature', cur), cur, 'déjà à jour : même objet (lecture sans coût)');
  assert.deepEqual(sansVersion(cur), { status: 'met' });
  assert.equal(monterDonnees('note', null), null);
  // jamais un numéro envoyé par un client : l'écriture repasse toutes les étapes et pose le numéro du serveur
  const w = donneesPretes('creature', { _v: 99, status: 'Vaincu' });
  assert.equal(w._v, VERSION_DONNEES); assert.equal(w.status, 'defeated');
});

test('écriture : refus clair de ce qui est clairement faux (FR à la source, EN à la sortie), champs inconnus gardés', () => {
  const ok = donneesPretes('quest', { status: 'active', participants: ['abcdefghijkl'], monChamp: { a: 1 } });
  assert.deepEqual(ok, { status: 'active', participants: ['abcdefghijkl'], monChamp: { a: 1 }, _v: 1 });
  const cases = [
    ['quest', { status: 'finie' }, 'Données invalides (quest) : status — valeur inconnue (open, active, done, abandoned, personal).', 'Invalid data (quest): status — unknown value (open, active, done, abandoned, personal).'],
    ['note', { tags: 5 }, 'Données invalides (note) : tags — liste attendue.', 'Invalid data (note): tags — list expected.'],
    ['npc', { portraitSource: 'javascript:alert(1)', portraitCredit: 'x' }, 'Données invalides (npc) : portraitSource — adresse https attendue.', 'Invalid data (npc): portraitSource — https address expected.'],
    ['npc', { portraitSource: 'https://exemple.org/a.png' }, 'Données invalides (npc) : portraitSource — une source demande un crédit.', 'Invalid data (npc): portraitSource — a source needs a credit.'],
    ['loot', { items: [{ name: 'Lingot', qty: 2 }, 'collier'] }, 'Données invalides (loot) : items[1] — objet attendu.', 'Invalid data (loot): items[1] — object expected.'],
    ['loot', { items: [{ name: 'Lingot', value: 'beaucoup' }] }, 'Données invalides (loot) : items[0].value — nombre attendu.', 'Invalid data (loot): items[0].value — number expected.'],
    ['relation', { attitude: 7 }, 'Données invalides (relation) : attitude — de -3 à 3.', 'Invalid data (relation): attitude — from -3 to 3.'],
    ['session', { date: 'mardi' }, 'Données invalides (session) : date — date attendue (AAAA-MM-JJ).', 'Invalid data (session): date — date expected (YYYY-MM-DD).'],
    ['creature', { status: 'Aperçu au loin' }, 'Données invalides (creature) : status — valeur inconnue (met, defeated, fled, mystery, rumor, ally).', 'Invalid data (creature): status — unknown value (met, defeated, fled, mystery, rumor, ally).'],
  ];
  for (const [t, d, fr, en] of cases) {
    const e = err(() => donneesPretes(t, d));
    assert.equal(e.status, 400); assert.equal(e.code, 'invalid_data');
    assert.equal(e.message, fr);
    assert.equal(tr(e.message, 'en'), en);
    assert.equal(e.extra.type, t); assert.ok(e.extra.issues.length >= 1 && e.extra.issues[0].en);
  }
  // nombres saisis en texte, 0/1 d'anciennes cases à cocher : acceptés tels quels
  assert.equal(donneesPretes('counter', { value: '12', step: 1 }).value, '12');
  assert.equal(donneesPretes('npc', { alive: 0 }).alive, 0);
});

test('règle d’or : une valeur déjà enregistrée n’est jamais refusée, même hors schéma ; une nouvelle valeur fausse l’est', () => {
  const avant = { status: 'finie', items: [{ name: 'Vieux', value: 'beaucoup' }], tags: 3 };
  // la copie relue revient telle quelle (avec une autre modification) : acceptée
  const d = donneesPretes('loot', { ...avant, settled: true }, { avant });
  assert.equal(d.settled, true); assert.equal(d.status, 'finie'); assert.equal(d._v, 1);
  // ligne de butin ancienne déplacée et une nouvelle ajoutée devant : l'ancienne passe toujours
  donneesPretes('loot', { ...avant, items: [{ name: 'Neuf', value: 3 }, { name: 'Vieux', value: 'beaucoup' }] }, { avant });
  assert.equal(dejaEnregistre(['items', 1, 'value'], { items: [{}, { name: 'Vieux', value: 'beaucoup' }] }, avant), true);
  // mais une nouvelle ligne fausse est refusée
  assert.equal(err(() => donneesPretes('loot', { ...avant, items: [...avant.items, { name: 'Autre', value: 'cher' }] }, { avant })).extra.field, 'items[1].value');
  // une valeur ancienne changée en une autre valeur fausse : refusée
  assert.equal(err(() => donneesPretes('loot', { ...avant, tags: 4 }, { avant })).extra.field, 'tags');
  // import (archive, copie de campagne, autre appli) : jamais de refus, écarts seulement rapportés
  const rap = [];
  const imp = donneesPretes('quest', { status: 'finie', tags: 'a, b' }, { mode: 'import', ecarts: rap });
  assert.deepEqual(imp, { status: 'finie', tags: ['a', 'b'], _v: 1 });
  assert.deepEqual(rap.map((x) => x.chemin), ['status']);
  const json = '{"status":"Vaincu","x":1}';
  assert.equal(jsonDonneesPret('creature', json), '{"status":"defeated","x":1,"_v":1}');
  assert.equal(jsonDonneesPret('creature', '{"_v":1,"status":"met"}'), '{"_v":1,"status":"met"}', 'déjà à jour : même texte');
  assert.equal(jsonDonneesPret('creature', 'pas du json'), 'pas du json', 'illisible : laissé tel quel (jamais perdu)');
});

// ------------------------------------------------------------ fiches de toutes les versions de règles

const read = (r, f) => JSON.parse(fs.readFileSync(new URL(`web/data/rulesets/${r}/${f}`, ROOT), 'utf8'));
const AT = '2026-12-07T20:00:00.000Z';
function classicSheets() {
  const load = (r) => { const spells = read(r, 'srd-sorts.json'); return { cat: R.classicCatalog(read(r, 'srd-classes.json'), { ruleset: r, spells }), spells }; };
  const L = { srd51: load('srd51'), a5e: load('a5e'), bfrd: load('bfrd') };
  const ids = (r, list, lvl, n) => L[r].spells.filter((x) => x.lvl === lvl && x.cls?.includes(list)).slice(0, n).map((x) => x.id);
  // personnages de référence des tests du moteur classique (choix tels que les envoie la création guidée)
  const book = ids('srd51', 'Wizard', 1, 6);
  const ref = {
    srd51: { name: 'Elwin', classId: 'srd51/wizard', species: 'srd51/high-elf', background: 'srd51/acolyte', abilities: { method: 'standard', base: { str: 8, dex: 13, con: 14, int: 15, wis: 12, cha: 10 } },
      increases: { species: { dex: 2, int: 1 } }, skills: { class: ['arcana', 'history'], background: [], species: [] }, tools: { class: [], background: [] }, languages: ['Draconic', 'Dwarvish'],
      equipment: { lines: [0, 0, 0] }, cantrips: ids('srd51', 'Wizard', 0, 3), spellbook: book, spells: book.slice(0, 4) },
    bfrd: { name: 'Brask', classId: 'bfrd/mechanist', species: 'bfrd/hill-dwarf', background: 'bfrd/acolyte', abilities: { method: 'pointbuy', base: { str: 10, dex: 14, con: 14, int: 15, wis: 10, cha: 8 } },
      increases: { species: { con: 2, wis: 1 } }, skills: { class: ['arcana', 'investigation'], background: [], species: [] }, tools: { class: ['smiths-tools', 'thieves-tools'], background: [] },
      languages: ['Gnomish', 'Giant'], equipment: { lines: [1, 0, 0, 0] } },
    a5e: { name: 'Ilsa', classId: 'a5e/marshal', species: 'a5e/human', background: 'a5e/soldier', abilities: { method: 'standard', base: { str: 15, dex: 12, con: 14, int: 8, wis: 13, cha: 10 } },
      increases: { species: { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 }, background: { str: 1, con: 1 } }, skills: { class: ['insight', 'perception'], background: ['intimidation'], species: [] },
      tools: { class: [], background: ['dice'] }, languages: ['Dwarvish', 'Orc'], equipment: { lines: [0] } },
  };
  const out = [];
  for (const [r, ch] of Object.entries(ref)) {
    let sheet = R.buildClassicCharacter(L[r].cat, ch, { spells: L[r].spells, now: AT }).sheet;
    out.push([`${r} niveau 1`, sheet]);
    // montée de niveau (valeur fixe) puis repos long : fiche d'une version de 2014 après quelques soirées
    for (const [a, args] of [['advance', { classId: ch.classId, hp: 'fixed' }], ['damage', { amount: 3 }], ['longRest', {}]]) {
      try { sheet = R.apply(sheet, a, args, { now: AT }).sheet; } catch { /* geste refusé : fiche inchangée */ }
    }
    out.push([`${r} après gestes`, sheet]);
  }
  return out;
}

test('fiches : SRD 5.2.1 (toutes classes, niveaux 1 à 20), SRD 5.1, A5E, BFRD et anciennes fiches importées passent le schéma', async () => {
  const sheets = [];
  const { SRD, tobin, game } = await import('../shared/fixtures/tobin.js');
  assert.equal(SRD.classes.length, 12);
  for (const c of SRD.classes) for (const level of [1, 5, 11, 20]) sheets.push([`srd52 ${c.id} ${level}`, R.newSheet({ name: 'Essai', class: c.id, level })]);
  const classic = classicSheets();
  assert.equal(classic.length, 6);
  for (const [n, sh] of classic) assert.ok(sh.ruleset && sh.rules, `${n} : version et instantané des règles`);
  sheets.push(...classic);
  // fiche importée d'une appli « … HQ » (Tobin HQ, format d'origine) convertie par le moteur, puis après une soirée
  sheets.push(['import Tobin HQ', tobin()]);
  const g = game(tobin());
  for (const [a, args] of [['damage', { amount: 7 }], ['shortRest', {}], ['heal', { amount: 3 }], ['spend', { gp: 2 }]]) { try { g.do(a, args, { now: AT }); } catch { /* geste refusé par le moteur : sans effet */ } }
  sheets.push(['après une soirée', g.s]);
  assert.ok(sheets.length > 50, `${sheets.length} fiches`);
  for (const [n, sh] of sheets) assert.deepEqual(ecarts(SCHEMA_FICHE, sh), [], n);
});

test('fiche : sans version, PV en un seul nombre lus { current, max, temp } ; refus clair d’une fiche que le moteur ne lirait pas', () => {
  assert.deepEqual(monterFiche({ name: 'Vieux', hp: 22 }).hp, { current: 22, max: 22, temp: 0 });
  const v1 = { v: 1, name: 'Neuf', hp: { current: 3, max: 9, temp: 0 } };
  assert.equal(monterFiche(v1), v1, 'fiche du moteur : même objet');
  const e = err(() => fichePrete({ name: 'X', conditions: ['poisoned'] }));
  assert.equal(e.code, 'invalid_sheet');
  assert.equal(e.message, 'Fiche invalide : conditions[0] — objet attendu.');
  assert.equal(tr(e.message, 'en'), 'Invalid character sheet: conditions[0] — object expected.');
  assert.equal(err(() => fichePrete({ name: 'X', money: { gp: 'beaucoup' } })).extra.field, 'money.gp');
  // valeur ancienne gardée telle quelle à l'enregistrement suivant
  const avant = { name: 'X', money: { gp: 'beaucoup' } };
  assert.equal(fichePrete({ ...avant, notes: 'ok' }, { avant }).notes, 'ok');
  assert.equal(fichePrete({ name: 'X', conditions: ['poisoned'] }, { mode: 'import' }).conditions[0], 'poisoned', 'import : gardé');
});

// ------------------------------------------------------------ base de démonstration (scripts/dev-seed.mjs)

test('base de démonstration : toutes les entrées et fiches se relisent, sans perte, et suivent leur schéma', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-demo-'));
  try {
    const r = spawnSync(process.execPath, ['scripts/dev-seed.mjs'], { cwd: new URL('.', ROOT), env: { ...process.env, DATA_DIR: dir, LOG_LEVEL: 'silent' }, encoding: 'utf8', timeout: 120000 });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const db = new Database(path.join(dir, 'grimoire.db'), { readonly: true });
    try {
      const rows = db.prepare('SELECT id, type, data FROM entries').all();
      assert.ok(rows.length > 50, `${rows.length} entrées`);
      const hors = [];
      for (const row of rows) {
        const stored = JSON.parse(row.data);
        const up = monterDonnees(row.type, stored);
        for (const k of Object.keys(stored)) assert.ok(k in up, `${row.type} ${row.id} : clé ${k} perdue`);
        const ec = ecarts(SCHEMAS_DONNEES[row.type], up);
        if (ec.length) hors.push(`${row.type} ${stored.importKey ? '(import)' : ''} ${ec.map((x) => `${x.chemin} : ${x.raison}`).join(', ')}`);
      }
      // seules d'anciennes données importées d'une autre appli peuvent rester hors schéma (gardées telles quelles)
      assert.deepEqual(hors.filter((h) => !h.includes('(import)')), []);
      const sheets = db.prepare('SELECT name, sheet FROM characters').all();
      assert.ok(sheets.length >= 3);
      for (const c of sheets) assert.deepEqual(ecarts(SCHEMA_FICHE, monterFiche(JSON.parse(c.sheet))), [], c.name);
    } finally { db.close(); }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ------------------------------------------------------------ par le serveur (REST)

let srv, P, B, en;
before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  const inv = (await P.gm.post(`${B}/invites`, { role: 'player' })).body;
  en = srv.client();
  const r = await en.post(`/api/invites/${inv.token}/accept`, { username: 'anglo', password: 'motdepasse-solide', displayName: 'Anglo', lang: 'en' });
  en.user = r.body.user;
});
after(async () => { await srv.close(); });

/** Entrée d'avant la 2.13 écrite directement dans la base (data sans numéro de version). */
function ancienne(type, data, { owner, visibility = 'group' } = {}) {
  const id = Math.random().toString(36).slice(2, 8).padEnd(6, 'x') + 'ANCIEN'.slice(0, 6);
  const t = new Date().toISOString();
  srv.ctx.db.prepare(`INSERT INTO entries (id, campaign_id, owner_id, type, title, body, data, visibility, collab, version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, '', ?, ?, 1, 1, ?, ?)`).run(id, P.cid, owner, type, `Ancien ${type}`, JSON.stringify(data), visibility, t, t);
  return id;
}
const stored = (id) => JSON.parse(srv.ctx.db.prepare('SELECT data FROM entries WHERE id = ?').get(id).data);

test('REST : anciennes données relues mises à niveau (sans _v), modifiées sans refus tant que la valeur ancienne ne change pas', async () => {
  const uid = P.julien.user.id;
  const cr = ancienne('creature', { status: 'Vaincu', count: 'trois', tags: 'marais, nuit', bizarre: { a: 1 } }, { owner: uid });
  const g = (await P.julien.get(`${B}/entries/${cr}`)).body;
  assert.deepEqual(g.data, { status: 'defeated', count: 'trois', tags: ['marais', 'nuit'], bizarre: { a: 1 } }, 'lecture : mise à niveau, champ inconnu gardé, pas de numéro');
  // la copie relue revient avec une autre modification : la valeur ancienne hors schéma (count) passe
  const u = await P.julien.patch(`${B}/entries/${cr}`, { data: { ...g.data, statusNote: 'au gué' } });
  assert.equal(u.status, 200, u.text);
  assert.deepEqual(stored(cr), { status: 'defeated', count: 'trois', tags: ['marais', 'nuit'], bizarre: { a: 1 }, statusNote: 'au gué', _v: 1 }, 'enregistrée à la version 1');
  // un texte modifié seul ne touche pas à la data
  assert.equal((await P.julien.patch(`${B}/entries/${cr}`, { body: 'Vu près du gué.' })).status, 200);
  // une nouvelle valeur fausse est refusée, en français ou en anglais selon le joueur
  const bad = await P.julien.patch(`${B}/entries/${cr}`, { data: { ...g.data, count: 'beaucoup' } });
  assert.equal(bad.status, 400); assert.equal(bad.body.error.code, 'invalid_data');
  assert.equal(bad.body.error.message, 'Données invalides (creature) : count — nombre attendu.');
  assert.equal(bad.body.error.field, 'count');
  const q = (await en.post(`${B}/entries`, { type: 'quest', title: 'Quest', data: { status: 'finished' } }));
  assert.equal(q.status, 400);
  assert.equal(q.body.error.message, 'Invalid data (quest): status — unknown value (open, active, done, abandoned, personal).');
});

test('REST : une ancienne version restaurée depuis l’historique passe, même hors schéma ; l’historique est montré mis à niveau', async () => {
  const uid = P.julien.user.id;
  const id = ancienne('creature', { status: 'Vaincu', count: 'trois' }, { owner: uid });
  const g = (await P.julien.get(`${B}/entries/${id}`)).body;
  const fixed = await P.julien.patch(`${B}/entries/${id}`, { data: { ...g.data, count: 3 } });
  assert.equal(fixed.status, 200, fixed.text);
  const revs = (await P.julien.get(`${B}/entries/${id}/revisions`)).body;
  const old = (revs.items || revs)[0];
  assert.deepEqual(old.data, { status: 'defeated', count: 'trois' }, 'révision mise à niveau, sans numéro');
  // restauration (le client renvoie la data de la révision) : acceptée, la valeur ancienne revient telle quelle
  const back = await P.julien.patch(`${B}/entries/${id}`, { data: old.data });
  assert.equal(back.status, 200, back.text);
  assert.equal(stored(id).count, 'trois');
  // une valeur fausse jamais enregistrée reste refusée
  assert.equal((await P.julien.patch(`${B}/entries/${id}`, { data: { ...old.data, count: 'quatre' } })).status, 400);
});

test('REST : écritures du client inchangées (statuts, inscriptions, réponses, butin, dette), page commune modifiée par un autre', async () => {
  const mk = async (c, body) => { const r = await c.post(`${B}/entries`, body); assert.equal(r.status, 201, r.text); return r.body; };
  const exp = await mk(P.julien, { type: 'expedition', title: 'Sortie', visibility: 'group', collab: true, data: { status: 'proposed', goal: 'La tour', date: '2026-12-20', time: '20:30', signups: [{ userId: P.julien.user.id, at: new Date().toISOString() }], max: 5 } });
  // un autre joueur s'inscrit (règle « seulement sa réponse ») : le numéro de version de la data ne compte pas comme une modification
  const r = await P.remy.patch(`${B}/entries/${exp.id}`, { data: { ...exp.data, signups: [...exp.data.signups, { userId: P.remy.user.id, at: new Date().toISOString() }] } });
  assert.equal(r.status, 200, r.text);
  const cal = await mk(P.julien, { type: 'calendar', title: 'Dispos', visibility: 'group', collab: true, data: { slots: [{ date: '2026-12-21', time: '20:00' }], answers: {} } });
  assert.equal((await P.remy.patch(`${B}/entries/${cal.id}`, { data: { ...cal.data, answers: { [P.remy.user.id]: { 0: 'yes' } } } })).status, 200);
  assert.equal((await P.remy.patch(`${B}/entries/${cal.id}`, { data: { ...cal.data, answers: { [P.remy.user.id]: { 0: 'peut-être' } } } })).status, 400);
  await mk(P.julien, { type: 'loot', title: 'Butin', visibility: 'group', data: { coins: { gp: 15 }, items: [{ name: 'Lingot', value: 200, qty: 4, carrier: 'guild' }], participants: [P.julien.user.id], tithe: 0.1, settled: false } });
  await mk(P.julien, { type: 'debt', title: 'Dette', visibility: 'group', data: { from: P.julien.user.id, to: P.remy.user.id, cp: 150, reason: 'bière', settled: false } });
  const npc = await mk(P.julien, { type: 'npc', title: 'Herboriste', visibility: 'group', data: { attitude: 'amical', role: 'herboriste' } });
  assert.equal(npc.data.attitude, 'friendly', 'mot reconnu rangé sous son identifiant');
  assert.equal(npc.data._v, undefined, 'le numéro de version ne sort pas du serveur');
});

test('REST : fiche de personnage — refus clair, ancienne fiche relue et réenregistrée sans perte', async () => {
  const C = `${B}/characters`;
  const ch = (await P.julien.post(C, { name: 'Essai', options: { name: 'Essai', class: 'fighter', level: 2 } })).body;
  const put = await P.julien.put(`${C}/${ch.id}/sheet`, { sheet: { ...ch.sheet, conditions: ['poisoned'] } });
  assert.equal(put.status, 400); assert.equal(put.body.error.code, 'invalid_sheet');
  assert.equal(put.body.error.message, 'Fiche invalide : conditions[0] — objet attendu.');
  // fiche d'avant (jamais passée par le moteur) : PV en un seul nombre, monnaie en mots
  const t = new Date().toISOString();
  srv.ctx.db.prepare(`INSERT INTO characters (id, campaign_id, owner_id, name, sheet, status, share_group, share_gm, version, created_at, updated_at)
    VALUES ('vieillefiche', ?, ?, 'Vieux', ?, 'active', 'full', 'full', 1, ?, ?)`).run(P.cid, P.julien.user.id, JSON.stringify({ name: 'Vieux', hp: 22, money: { gp: 'beaucoup' } }), t, t);
  const g = (await P.julien.get(`${C}/vieillefiche`)).body;
  assert.deepEqual(g.sheet.hp, { current: 22, max: 22, temp: 0 });
  assert.equal(g.sheet.money.gp, 'beaucoup', 'valeur ancienne relue telle quelle');
  const re = await P.julien.put(`${C}/vieillefiche/sheet`, { sheet: { ...g.sheet, notes: 'relue' } });
  assert.equal(re.status, 200, re.text);
  assert.equal(re.body.sheet.money.gp, 'beaucoup', 'gardée au réenregistrement');
});

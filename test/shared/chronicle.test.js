// 2.8 (J7) : chronique du personnage, logique pure (shared/chronicle.js) et action « chronicle » du moteur
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../shared/rules/index.js';
import {
  CHRONICLE_LIMITS, canSee, cleanChronicle, chronicleOp, gameOfSession, factsFromActivity, factsFromSheet, factsFromLoot, buildChronicle,
  chronicleSize, highlights,
} from '../../shared/chronicle.js';

const act = (id, at, fr, en, verb = 'character_action') => ({ id, verb, created_at: at, detail: JSON.stringify({ q: fr.q, d: fr.d || '', i18n: { fr: { q: fr.q, d: fr.d || '' }, en: { q: en.q, d: en.d || '' } } }) });

test('visibilité : public dès le partage « état », fiche complète pour le reste, rien pour « nom seul »', () => {
  assert.equal(canSee('public', 'status'), true);
  assert.equal(canSee('sheet', 'status'), false);
  assert.equal(canSee('sheet', 'full'), true);
  assert.equal(canSee('owner', 'full'), false);
  assert.equal(canSee('owner', 'owner'), true);
  assert.equal(canSee('public', 'name'), false);
  assert.equal(canSee('inconnu', 'owner'), true, 'visibilité inconnue : le joueur seul');
  assert.equal(canSee('inconnu', 'full'), false);
});

test('ajouts à la main : nettoyage, bornes, clés valides seulement', () => {
  const c = cleanChronicle({
    add: [{ id: 'm1abc', date: '2026-03-01', text: '  Le pont   s’effondre  ', game: 'Lune des moissons' }, { id: 'm1abc', date: '2026-03-02', text: 'doublon' }, { id: 'zz', date: '2026-03-01', text: 'mauvais id' },
      { id: 'm2abc', date: '2026-13-45', text: 'mauvaise date' }, { id: 'm3abc', date: '2026-03-01', text: '' }, 'texte'],
    hide: ['fall:1', 'fall:1', 'manual:m1abc', '<script>', 42],
    notes: { 'level:3': 'Enfin !', 'bad key': 'x', 'combat:9': '   ', 'manual:m1abc': 'non' },
    autre: true,
  });
  assert.deepEqual(c.add, [{ id: 'm1abc', date: '2026-03-01', text: 'Le pont s’effondre', game: 'Lune des moissons' }]);
  assert.deepEqual(c.hide, ['fall:1']);
  assert.deepEqual(c.notes, { 'level:3': 'Enfin !' });
  assert.deepEqual(cleanChronicle(null), { add: [], hide: [], notes: {} });
  assert.equal(cleanChronicle({ add: [{ id: 'm1abc', date: '2026-03-01', text: 'x'.repeat(900) }] }).add[0].text.length, CHRONICLE_LIMITS.text);
});

test('opérations : ajouter, modifier, retirer, masquer, montrer, légende ; refus lisibles', () => {
  let n = 0;
  const o = { newId: () => `mid${++n}`, today: '2026-04-10' };
  let r = chronicleOp(null, { op: 'add', text: 'Adoubé par la reine' }, o);
  assert.equal(r.ok, true);
  assert.deepEqual(r.chronicle.add, [{ id: 'mid1', date: '2026-04-10', text: 'Adoubé par la reine' }], 'date du jour par défaut');
  r = chronicleOp(r.chronicle, { op: 'add', text: 'Second', date: '2026-01-02', game: '3 Flamerule' }, o);
  assert.equal(r.chronicle.add[1].game, '3 Flamerule');
  r = chronicleOp(r.chronicle, { op: 'edit', id: 'mid2', text: 'Second (corrigé)', game: '' }, o);
  assert.deepEqual(r.chronicle.add[1], { id: 'mid2', date: '2026-01-02', text: 'Second (corrigé)' });
  r = chronicleOp(r.chronicle, { op: 'hide', key: 'fall:7' }, o);
  r = chronicleOp(r.chronicle, { op: 'hide', key: 'fall:7' }, o);
  assert.deepEqual(r.chronicle.hide, ['fall:7'], 'masquer deux fois : une seule fois');
  r = chronicleOp(r.chronicle, { op: 'note', key: 'level:5', text: 'Le jour de la tempête' }, o);
  assert.equal(r.chronicle.notes['level:5'], 'Le jour de la tempête');
  r = chronicleOp(r.chronicle, { op: 'note', key: 'level:5', text: '' }, o);
  assert.deepEqual(r.chronicle.notes, {}, 'légende vide : retirée');
  r = chronicleOp(r.chronicle, { op: 'show', key: 'fall:7' }, o);
  assert.deepEqual(r.chronicle.hide, []);
  r = chronicleOp(r.chronicle, { op: 'remove', id: 'mid1' }, o);
  assert.deepEqual(r.chronicle.add.map((x) => x.id), ['mid2']);
  assert.equal(r.what.text, 'Adoubé par la reine');
  for (const [a, code] of [[{ op: 'add', text: '  ' }, 'text'], [{ op: 'add', text: 'x', date: '01/02/2026' }, 'date'], [{ op: 'edit', id: 'nope', text: 'x' }, 'id'],
    [{ op: 'remove', id: 'nope' }, 'id'], [{ op: 'hide', key: 'manual:mid2' }, 'key'], [{ op: 'note', key: 'pas une clé', text: 'x' }, 'key'], [{ op: 'zap' }, 'op']]) {
    assert.deepEqual(chronicleOp(r.chronicle, a, o), { ok: false, code }, JSON.stringify(a));
  }
  const full = { add: Array.from({ length: CHRONICLE_LIMITS.add }, (_, i) => ({ id: `m${i}aa`, date: '2026-01-01', text: 't' })) };
  assert.deepEqual(chronicleOp(full, { op: 'add', text: 'de trop' }, o), { ok: false, code: 'full' });
});

test('action « chronicle » du moteur : libellés FR et EN, fiche intacte par ailleurs, erreurs traduites', () => {
  const s0 = R.newSheet({ name: 'Ysolde', species: 'elf', classes: [{ id: 'wizard', level: 3 }] });
  const r = R.apply(s0, 'chronicle', { op: 'add', text: 'Rencontre avec le dragon', date: '2026-03-01', game: 'Mois 3' }, { now: '2026-03-02T10:00:00Z', rng: () => 4242 });
  assert.equal(r.q, 'Chronique : ligne ajoutée');
  assert.equal(r.d, 'Rencontre avec le dragon');
  assert.deepEqual(r.sheet.chronicle.add, [{ id: `m${(4242).toString(36)}`, date: '2026-03-01', text: 'Rencontre avec le dragon', game: 'Mois 3' }]);
  assert.equal(r.sheet.hp.max, R.apply(s0, 'chronicle', { op: 'hide', key: 'fall:1' }).sheet.hp.max);
  const en = R.apply(r.sheet, 'chronicle', { op: 'note', key: 'session:abc', text: 'First blood' }, { lang: 'en' });
  assert.equal(en.q, 'Chronicle: caption');
  const gone = R.apply(r.sheet, 'chronicle', { op: 'remove', id: r.sheet.chronicle.add[0].id });
  assert.equal(gone.sheet.chronicle, undefined, 'plus rien d’écrit : la clé disparaît de la fiche');
  assert.throws(() => R.apply(s0, 'chronicle', { op: 'add', text: '' }), /texte de la ligne est vide/);
  assert.throws(() => R.apply(s0, 'chronicle', { op: 'add', text: '' }, { lang: 'en' }), /the line has no text/);
  assert.ok(R.ACTIONS.some((a) => a.name === 'chronicle' && a.fr && a.en && a.args));
});

test('date en jeu d’une soirée : saisie par le MJ, sinon instant du monde (calendrier ou compteur de jours)', () => {
  assert.deepEqual(gameOfSession({ gameDate: { year: 1492, dayOfYear: 45 } }, {}), { year: 1492, dayOfYear: 45 });
  assert.deepEqual(gameOfSession({ gameDate: '3 Flamerule' }, {}), { text: '3 Flamerule' });
  assert.deepEqual(gameOfSession({ gameDate: { text: 'Lune rousse' } }, {}), { text: 'Lune rousse' });
  assert.deepEqual(gameOfSession({ world0: 12 * 1440 + 600 }, { clock: { day: 12, minute: 600 } }), { day: 12 }, 'sans calendrier : jour du compteur');
  const g = gameOfSession({ world0: (1492 * 360 + 45) * 1440 + 30 }, { gameDate: { year: 1492, dayOfYear: 50 } });
  assert.deepEqual(g, { year: 1492, dayOfYear: 45 }, 'calendrier par défaut (360 jours)');
  assert.equal(gameOfSession({}, {}), null);
  assert.equal(gameOfSession({ world0: null }, { clock: {} }), null);
});

test('faits tirés de l’activité : chutes, niveaux, objets magiques, dons, intermèdes, annulations, mort et retraite', () => {
  const rows = [
    act(1, '2026-03-01T20:00:00Z', { q: '−12 PV', d: 'PV 8 → 0 · à terre' }, { q: '−12 HP', d: 'HP 8 → 0 · down' }),
    act(2, '2026-03-01T20:05:00Z', { q: '−3 PV', d: 'PV 10 → 7' }, { q: '−3 HP', d: 'HP 10 → 7' }),
    act(3, '2026-03-01T21:00:00Z', { q: 'Ajouté : Cloak of Protection (Cape de protection) ×1', d: 'Objets magiques' }, { q: 'Added: Cloak of Protection ×1', d: 'Magic Items' }),
    act(4, '2026-03-01T21:01:00Z', { q: 'Ajouté : Rope (Corde) ×1', d: 'Équipement' }, { q: 'Added: Rope ×1', d: 'Gear' }),
    act(5, '2026-03-02T10:00:00Z', { q: 'Reçu de Tobin : Potion of Healing (Potion de soins) ×2', d: '' }, { q: 'Received from Tobin: Potion of Healing ×2', d: '' }),
    act(6, '2026-03-03T10:00:00Z', { q: 'Intermède : Fabriquer une épée (5 j) · en cours', d: '' }, { q: 'Downtime: Craft a sword (5 d) · in progress', d: '' }),
    act(7, '2026-03-04T10:00:00Z', { q: 'Niveau 3 → 4', d: '' }, { q: 'Level 3 → 4', d: '' }),
    act(8, '2026-03-04T10:01:00Z', { q: 'Annulé : Niveau 3 → 4', d: '' }, { q: 'Undone: Level 3 → 4', d: '' }),
    act(9, '2026-03-04T10:02:00Z', { q: 'Niveau 3 → 4', d: '' }, { q: 'Level 3 → 4', d: '' }),
    act(10, '2026-03-05T10:00:00Z', { q: 'Ajouté : Wand of Web (Baguette de toile) ×1', d: 'Objets magiques' }, { q: 'Added: Wand of Web ×1', d: 'Magic Items' }),
    act(11, '2026-03-05T10:01:00Z', { q: 'Annulé : Ajouté : Wand of Web (Baguette de toile) ×1', d: '' }, { q: 'Undone: Ajouté : Wand of Web (Baguette de toile) ×1', d: '' }),
    { id: 12, verb: 'character_action', created_at: '2026-03-06T10:00:00Z', detail: JSON.stringify({ q: '−20 HP', d: 'HP 5 → 0' }) }, // ancienne ligne, anglaise seule
    { id: 13, verb: 'character_status', created_at: '2026-03-07T10:00:00Z', detail: JSON.stringify({ status: 'retired' }) },
    { id: 14, verb: 'character_died', created_at: '2026-03-08T10:00:00Z', detail: JSON.stringify({ status: 'dead' }) },
    { id: 15, verb: 'character_action', created_at: '2026-03-09T10:00:00Z', detail: '{pas du json' },
  ];
  const f = factsFromActivity(rows);
  assert.deepEqual(f.map((x) => x.key), ['fall:1', 'item:3', 'gift:5', 'downtime:6', 'level:4', 'fall:12', 'retired:13', 'death:14']);
  assert.deepEqual(f[0], { key: 'fall:1', kind: 'fall', at: '2026-03-01T20:00:00Z', vis: 'public', damage: 12 });
  assert.deepEqual(f[1].name, { fr: 'Cloak of Protection (Cape de protection)', en: 'Cloak of Protection' });
  assert.equal(f[1].vis, 'sheet');
  assert.deepEqual([f[2].from, f[2].qty, f[2].name.en], ['Tobin', 2, 'Potion of Healing']);
  assert.deepEqual([f[3].title.fr, f[3].title.en, f[3].days, f[3].progress], ['Fabriquer une épée', 'Craft a sword', 5, true]);
  assert.equal(f[4].at, '2026-03-04T10:02:00Z', 'la montée de niveau refaite après l’annulation');
  assert.equal(f.find((x) => x.key === 'fall:12').damage, 20);
});

test('faits tirés de la fiche et du butin', () => {
  const sheet = {
    build: { levels: [{ level: 1, classId: 'wizard', classLevel: 1, created: true, at: '2026-01-01T10:00:00Z' }, { level: 2, classId: 'wizard', classLevel: 2, at: '2026-02-01T10:00:00Z' }] },
    xpLog: [{ id: 'x1', amount: 300, reason: 'La plage', session: 's1', by: 'Noah', at: '2026-03-01T23:00:00Z' }, { id: 'x2', amount: -50, reason: 'correction', at: '2026-03-02T00:00:00Z' }],
    deeds: ['A vaincu le roi gobelin', { text: 'A sauvé le village' }, ''],
  };
  const f = factsFromSheet(sheet);
  assert.deepEqual(f.map((x) => x.key), ['created:sheet', 'level:2', 'xp:x1', 'deed:0', 'deed:1']);
  assert.deepEqual(f[2], { key: 'xp:x1', kind: 'xp', at: '2026-03-01T23:00:00Z', vis: 'sheet', amount: 300, reason: 'La plage', gm: true, session: 's1' });
  assert.equal(f[3].at, null);
  const loot = [{ id: 'L1', title: 'Trésor du crabe', created_at: '2026-03-01T22:00:00Z', data: { items: [
    { name: 'Anneau de nage', magic: true, qty: 1, taken: [{ id: 't1', characterId: 'c1', qty: 1, at: '2026-03-01T22:30:00Z' }] },
    { name: 'Lingot', magic: false, taken: [{ id: 't2', characterId: 'c1', qty: 1, at: '2026-03-01T22:31:00Z' }] },
    { name: 'Bâton', magic: true, carrier: 'c1', qty: 1 },
    { name: 'Épée +1', magic: true, carrier: 'c2' }] } }];
  const l = factsFromLoot(loot, 'c1');
  assert.deepEqual(l.map((x) => [x.key, x.at, x.vis, x.lootTitle]), [['loot:L1:0:t1', '2026-03-01T22:30:00Z', 'public', 'Trésor du crabe'], ['loot:L1:2', '2026-03-01T22:00:00Z', 'public', 'Trésor du crabe']]);
});

// une soirée liée à une expédition, une soirée seule, des événements pendant et entre les deux
const FACTS = [
  { key: 'created:sheet', kind: 'created', at: '2026-01-01T10:00:00Z', vis: 'public', level: 1 },
  { key: 'session:s1', kind: 'session', id: 's1', title: 'Session 1 — La plage', number: 1, at: '2026-03-01T18:00:00Z', end: '2026-03-01T22:00:00Z', game: { day: 12 }, vis: 'public' },
  { key: 'exp:e1', kind: 'expedition', id: 'e1', title: 'La crique', sessionId: 's1', at: '2026-03-01T00:00:00Z', vis: 'public' },
  { key: 'session:s2', kind: 'session', id: 's2', title: 'Session 2', number: 2, at: '2026-03-08T18:00:00Z', end: '2026-03-08T22:00:00Z', game: { text: 'Lune rousse' }, vis: 'public' },
  { key: 'combat:k1', kind: 'combat', id: 'k1', name: 'Crabes', at: '2026-03-01T19:00:00Z', defeated: [{ name: 'Giant Crab', n: 3, of: 3 }], vis: 'public' },
  { key: 'fall:1', kind: 'fall', at: '2026-03-01T19:10:00Z', vis: 'public' },
  { key: 'loot:L1:0:t1', kind: 'item', source: 'loot', name: { fr: 'Anneau de nage', en: 'Anneau de nage' }, qty: 1, at: '2026-03-01T22:30:00Z', vis: 'public' },
  { key: 'item:3', kind: 'item', source: 'sheet', name: { fr: 'Ring of Swimming (Anneau de nage)', en: 'Ring of Swimming' }, qty: 1, at: '2026-03-01T22:31:00Z', vis: 'sheet' },
  { key: 'xp:x1', kind: 'xp', amount: 300, session: 's1', at: '2026-03-03T09:00:00Z', vis: 'sheet' },
  { key: 'level:2', kind: 'level', level: 2, at: '2026-03-04T10:00:00Z', vis: 'public', from: 'activity' },
  { key: 'level:2', kind: 'level', level: 2, classId: 'wizard', at: '2026-03-04T10:00:00Z', vis: 'public', from: 'build' },
  { key: 'gift:5', kind: 'gift', from: 'Tobin', name: { fr: 'Potion', en: 'Potion' }, qty: 1, at: '2026-03-05T10:00:00Z', vis: 'sheet' },
  { key: 'secret:1', kind: 'achievement', at: '2026-03-08T19:00:00Z', vis: 'owner', title: 'Pour le joueur seul' },
  { key: 'deed:0', kind: 'deed', at: null, text: 'A vaincu le roi gobelin', vis: 'sheet' },
];

test('frise : chapitres (expédition et soirée fusionnées), lignes rangées dans leur fenêtre, doublons retirés', () => {
  const r = buildChronicle(FACTS, { access: 'owner' });
  assert.deepEqual(r.items.map((x) => x.key), ['created:sheet', 'exp:e1', 'level:2', 'gift:5', 'session:s2', 'deed:0']);
  const e = r.items[1];
  assert.equal(e.at, '2026-03-01T18:00:00Z', 'l’expédition prend l’heure de sa soirée');
  assert.deepEqual(e.game, { day: 12 });
  assert.equal(e.number, 1);
  assert.deepEqual(e.children.map((x) => x.key), ['combat:k1', 'fall:1', 'loot:L1:0:t1', 'xp:x1'], 'l’XP de la soirée s’y range même accordée après coup ; l’objet ajouté au sac ne double pas la prise du butin');
  assert.ok(e.children.every((x) => x.game?.day === 12), 'date en jeu héritée');
  assert.equal(r.items.find((x) => x.key === 'level:2').classId, 'wizard', 'la fiche l’emporte sur l’activité');
  assert.deepEqual(r.items.find((x) => x.key === 'session:s2').children.map((x) => x.key), ['secret:1']);
  assert.equal(r.items.at(-1).at, null, 'exploit sans date : à la fin');
  assert.ok(r.items.every((x) => !('vis' in x)) && r.items.every((x) => x.children.every((c) => !('vis' in c))), 'visibilité interne non servie');
  assert.deepEqual(r.counts, { outings: 2, levels: 1, items: 1, gifts: 1, defeated: 3, falls: 1, distinctions: 0, achievements: 1, downtime: 0, manual: 0 });
  assert.equal(chronicleSize(r.items), 11);
});

test('frise : droits du lecteur (fiche complète, état, nom seul) et modules éteints', () => {
  const full = buildChronicle(FACTS, { access: 'full' });
  assert.ok(!JSON.stringify(full).includes('Pour le joueur seul'), 'rien de réservé au joueur');
  assert.ok(JSON.stringify(full).includes('Potion'));
  const status = buildChronicle(FACTS, { access: 'status', manual: { add: [{ id: 'm1abc', date: '2026-03-02', text: 'écrit à la main' }] } });
  const flat = JSON.stringify(status);
  for (const no of ['Potion', 'xp:x1', 'deed:0', 'écrit à la main', 'Ring of Swimming']) assert.ok(!flat.includes(no), `partage « état » : ${no} absent`);
  for (const yes of ['exp:e1', 'combat:k1', 'fall:1', 'level:2', 'Anneau de nage']) assert.ok(flat.includes(yes), `partage « état » : ${yes} présent`);
  assert.deepEqual(buildChronicle(FACTS, { access: 'name' }).items, []);
  const off = buildChronicle(FACTS, { access: 'owner', off: new Set(['expedition', 'gift']) });
  assert.ok(!off.items.some((x) => x.kind === 'expedition' || x.kind === 'gift'));
  assert.equal(off.items.find((x) => x.key === 'session:s1').children.length, 4, 'sans expédition, la soirée reste le chapitre');
});

test('frise : lignes masquées, légendes et lignes écrites à la main', () => {
  const manual = { add: [{ id: 'm1abc', date: '2026-03-05', text: 'Serment au temple', game: 'Mois 3, jour 2' }], hide: ['exp:e1', 'gift:5'], notes: { 'fall:1': 'Le crabe géant', 'level:2': 'Enfin magicien' } };
  const own = buildChronicle(FACTS, { access: 'owner', manual });
  assert.deepEqual(own.hidden.map((x) => x.key), ['exp:e1', 'gift:5'], 'le joueur retrouve ses lignes masquées');
  assert.ok(!own.items.some((x) => x.key === 'exp:e1'));
  assert.ok(own.items.some((x) => x.key === 'combat:k1'), 'chapitre masqué : ses lignes restent, à leur date');
  assert.equal(own.items.find((x) => x.key === 'fall:1').legend, 'Le crabe géant');
  assert.equal(own.items.find((x) => x.key === 'level:2').legend, 'Enfin magicien');
  const m = own.items.find((x) => x.kind === 'manual');
  assert.deepEqual([m.key, m.text, m.date, m.game], ['manual:m1abc', 'Serment au temple', '2026-03-05', { text: 'Mois 3, jour 2' }]);
  assert.ok(own.items.indexOf(m) > own.items.findIndex((x) => x.key === 'gift:5' || x.key === 'level:2'), 'rangée à sa date, en fin de journée');
  const other = buildChronicle(FACTS, { access: 'full', manual });
  assert.deepEqual(other.hidden, [], 'les lignes masquées ne sont pas montrées aux autres');
  assert.ok(!other.items.some((x) => x.key === 'exp:e1'));
  assert.ok(other.items.some((x) => x.kind === 'manual'));
});

test('lignes marquantes (livre, Panthéon) : sans l’XP, bornées', () => {
  const r = buildChronicle(FACTS, { access: 'owner' });
  const h = highlights(r.items, 40);
  assert.ok(!JSON.stringify(h).includes('"xp"'));
  const many = Array.from({ length: 60 }, (_, i) => ({ key: `fall:${i}`, kind: 'fall', at: `2026-04-${String(1 + (i % 28)).padStart(2, '0')}T10:00:00Z`, vis: 'public' }));
  assert.equal(chronicleSize(highlights(buildChronicle(many, { access: 'owner' }).items, 25)), 25);
});

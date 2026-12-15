// 4.3 (plans-peuples) : « Peupler ce donjon » (brouillon du MJ, relecture, « Ouvrir en jeu »), zones qui réagissent
// (entrée d'un personnage dans une salle marquée) et « Remplir les Marches » (lieux cachés proposés sous le brouillard).
// Réservé au MJ ; rien ne part vers un joueur avant l'ouverture ou le déclenchement.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { connectAs, mcpClient, textOf } from './mcp-helpers.js';
import { generate, modelToData } from '../../shared/mapgen.js';
import { gridInfo, roomCells, cellCenter, rleDecode, REV_CODES } from '../../shared/mapdata.js';

let srv, P, B, donjon, grotte, region, tobin;
const gen = (o) => modelToData(generate(o), { fog: true });
const dData = gen({ type: 'dungeon', cols: 40, rows: 30, seed: 'peuple' });
const g = gridInfo(dData.grid);
const PE = (c, id = donjon) => c.get(`${B}/entries/${id}/peuplement`);
const op = (c, body, id = donjon) => c.post(`${B}/entries/${id}/peuplement`, body);
const MA = (c, body, id = region) => c.post(`${B}/entries/${id}/marches`, body);
const at = (i) => { const [x, y] = cellCenter(g, i); return { x, y }; };
const attendre = async (f, ms = 3000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 40)); } };

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', sheet: { name: 'Tobin', level: 3 }, shareGroup: 'full' })).body.id;
  const mk = async (title, data) => { const r = await P.gm.post(`${B}/entries`, { type: 'map', title, visibility: 'group', data }); assert.equal(r.status, 201, r.text); return r.body.id; };
  donjon = await mk('Donjon tiré', dData);
  grotte = await mk('Grotte tirée', gen({ type: 'cave', cols: 40, rows: 30, seed: 'peuple' }));
  region = await mk('Marches', gen({ type: 'hex', cols: 12, rows: 10, seed: 'marches' }));
});
after(async () => { await srv.close(); });

test('droits : MJ seulement (joueur, invité refusés) ; une carte de région ne se peuple pas', async () => {
  for (const c of [P.julien, P.remy, P.guest]) {
    assert.equal((await PE(c)).status, 403);
    assert.equal((await op(c, { op: 'tirer', graine: 'abc' })).status, 403);
    assert.equal((await MA(c, {})).status, 403);
  }
  const g0 = await PE(P.gm);
  assert.equal(g0.status, 200, g0.text);
  assert.deepEqual([g0.body.brouillon, g0.body.milieu, g0.body.terrain, g0.body.lang], [null, 'crypte', false, 'fr']);
  assert.deepEqual(g0.body.milieux, ['crypte', 'grotte', 'repaire', 'ruine']);
  assert.equal((await op(P.gm, { op: 'tirer' }, region)).status, 400);
  assert.equal((await MA(P.gm, {}, donjon)).status, 400, 'Remplir les Marches : carte de région seulement');
  assert.equal((await op(P.gm, { op: 'tirer', graine: 'pas de blanc' })).status, 400);
  assert.equal((await op(P.gm, { op: 'tirer', milieu: 'volcan' })).status, 400);
  assert.equal((await op(P.gm, { op: 'salle', k: 1 })).status, 400, 'aucun brouillon');
  assert.equal((await op(P.gm, { op: 'ouvrir' })).status, 400, 'aucun brouillon');
  assert.equal((await op(P.gm, { op: 'inconnue' })).status, 400);
});

test('tirer : brouillon déterministe pour une graine, au niveau du groupe, jamais servi avec la carte', async () => {
  const a = await op(P.gm, { op: 'tirer', graine: 'graine1', milieu: 'crypte' });
  assert.equal(a.status, 200, a.text);
  const b = a.body.brouillon;
  assert.equal(b.salles.length, dData.rooms.length);
  assert.deepEqual(b.niveaux, [3], 'niveau de Tobin');
  assert.equal(b.salles[0].role, 'entree');
  assert.ok(!b.salles[0].rencontre && !b.salles[0].piege, 'entrée calme');
  assert.ok(b.salles.some((s) => s.role === 'fond' && s.rencontre), 'le fond est gardé');
  assert.ok(b.salles.every((s) => s.nom && s.lire && s.note), 'nom, texte à lire, note');
  assert.equal(new Set(b.salles.map((s) => s.nom)).size, b.salles.length, 'noms distincts');
  assert.ok(b.salles.some((s) => s.tresor?.texte), 'trésor');
  for (const s of b.salles.filter((x) => x.rencontre)) {
    assert.ok(['low', 'moderate', 'high'].includes(s.rencontre.diff), s.rencontre.diff);
    assert.ok(s.rencontre.lignes.every((l) => l.srd && l.count >= 1 && l.hp > 0 && l.ac > 0));
  }
  assert.ok(a.body.pool.length >= 6 && a.body.pool.every((m) => m.id && m.n), 'monstres de remplacement');
  // même graine : même brouillon ; autre graine : autre chose
  const again = (await op(P.gm, { op: 'tirer', graine: 'graine1', milieu: 'crypte' })).body.brouillon;
  const sans = (x) => x.salles.map(({ nom, lire, rencontre, piege, tresor }) => ({ nom, lire, rencontre, piege, tresor }));
  assert.deepEqual(sans(again), sans(b));
  assert.notDeepEqual(sans((await op(P.gm, { op: 'tirer', graine: 'graine2', milieu: 'crypte' })).body.brouillon), sans(b));
  // en anglais : textes anglais
  const en = (await op(P.gm, { op: 'tirer', graine: 'graine1', milieu: 'ruine', lang: 'en' })).body.brouillon;
  assert.equal(en.lang, 'en');
  assert.ok(en.salles.every((s) => !/[éèêàçù]/.test(`${s.nom} ${s.lire}`)), 'pas de français dans les textes anglais');
  // le brouillon reste chez le MJ : ni la carte (même pour le MJ), ni le joueur, ni l'éditeur (PATCH) n'y touchent
  const b1 = (await op(P.gm, { op: 'tirer', graine: 'graine1', milieu: 'crypte' })).body.brouillon;
  for (const c of [P.gm, P.julien]) {
    const e = (await c.get(`${B}/entries/${donjon}`)).body;
    assert.equal(e.data.dungeon, undefined);
    assert.ok(!JSON.stringify(e).includes(b1.salles[1].nom));
  }
  const e = (await P.gm.get(`${B}/entries/${donjon}`)).body;
  assert.equal((await P.gm.patch(`${B}/entries/${donjon}`, { data: { ...e.data, dungeon: { peuple: null } }, ifVersion: e.version })).status, 200);
  assert.equal((await PE(P.gm)).body.brouillon.salles[1].nom, b1.salles[1].nom, 'PATCH ne l’écrit pas');
  assert.equal((await P.julien.get(`${B}/entries/${donjon}/dungeon`)).status >= 400, true);
});

test('relire : changer un monstre, retirer, exclure, corriger un texte', async () => {
  const cur = (await PE(P.gm)).body;
  const s = cur.brouillon.salles.find((x) => x.rencontre && x.role === 'salle') || cur.brouillon.salles.find((x) => x.rencontre);
  const autre = cur.pool.find((m) => m.id !== s.rencontre.lignes[0].srd);
  const r = await op(P.gm, { op: 'salle', k: s.k, lignes: [{ srd: autre.id, count: 2 }] });
  assert.equal(r.status, 200, r.text);
  const s2 = r.body.brouillon.salles.find((x) => x.k === s.k);
  assert.deepEqual(s2.rencontre.lignes.map((l) => [l.srd, l.count]), [[autre.id, 2]]);
  assert.equal(s2.rencontre.xp, autre.xp * 2);
  assert.ok(s2.rencontre.diff);
  assert.equal((await op(P.gm, { op: 'salle', k: s.k, lignes: [{ srd: 'dragon-de-papier', count: 1 }] })).status, 400);
  assert.equal((await op(P.gm, { op: 'salle', k: s.k, lignes: Array(5).fill({ srd: autre.id, count: 1 }) })).status, 400);
  // retirer : nouveau contenu, mêmes textes
  const t = (await op(P.gm, { op: 'salle', k: s.k, retirer: true })).body.brouillon.salles.find((x) => x.k === s.k);
  assert.equal(t.nom, s.nom);
  assert.equal(t.tour, (s.tour || 0) + 1);
  // texte, exclusion
  const k2 = cur.brouillon.salles[2].k;
  const u = (await op(P.gm, { op: 'salle', k: k2, nom: 'Salle des échos', lire: 'Un écho répond à vos pas.' })).body.brouillon.salles.find((x) => x.k === k2);
  assert.deepEqual([u.nom, u.lire], ['Salle des échos', 'Un écho répond à vos pas.']);
  const k3 = cur.brouillon.salles[3].k;
  assert.equal((await op(P.gm, { op: 'salle', k: k3, exclue: true })).body.brouillon.salles.find((x) => x.k === k3).exclue, true);
  assert.equal((await op(P.gm, { op: 'salle', k: 999 })).status, 400);
});

test('ouvrir en jeu : fiches des salles, rencontres privées, pièges cachés ; le joueur ne voit rien', async () => {
  const cur = (await PE(P.gm)).body.brouillon;
  const v0 = (await P.gm.get(`${B}/entries/${donjon}`)).body.version;
  const r = await op(P.gm, { op: 'ouvrir' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.brouillon, null);
  const prevues = cur.salles.filter((s) => !s.exclue && !s.garde);
  assert.equal(r.body.ouvert.salles, prevues.length);
  assert.equal(r.body.ouvert.rencontres, prevues.filter((s) => s.rencontre).length);
  assert.equal(r.body.ouvert.pieges, prevues.filter((s) => s.piege).length);
  const e = (await P.gm.get(`${B}/entries/${donjon}`)).body;
  assert.equal(e.version, v0 + 1, 'version suivante : l’éditeur du MJ la reprend');
  const rooms = e.data.rooms;
  assert.ok(rooms.every((x) => x.id), 'identifiants posés (zones, écran de table)');
  assert.equal(rooms[2].name, 'Salle des échos');
  assert.equal(rooms[3].name, undefined, 'salle exclue laissée vide');
  const avecEnc = rooms.filter((x) => x.enc);
  assert.equal(avecEnc.length, r.body.ouvert.rencontres);
  const enc = (await P.gm.get(`${B}/entries/${avecEnc[0].enc}`)).body;
  assert.deepEqual([enc.type, enc.visibility, enc.data.status], ['encounter', 'private', 'ready']);
  assert.ok(enc.title.includes(' · '));
  assert.equal((await P.julien.get(`${B}/entries/${avecEnc[0].enc}`)).status, 404);
  // pièges : posés par services/dungeon.js, jeton caché
  const dz = (await P.gm.get(`${B}/entries/${donjon}/dungeon`)).body;
  assert.equal(dz.traps.length, r.body.ouvert.pieges);
  const bd = (await P.gm.get(`${B}/entries/${donjon}/board`)).body.board.tokens.filter((x) => x.k === 'trap');
  assert.equal(bd.length, r.body.ouvert.pieges);
  assert.ok(bd.every((x) => x.hidden));
  // le joueur : ni les fiches, ni les rencontres, ni les pièges
  const pl = (await P.julien.get(`${B}/entries/${donjon}`)).body;
  assert.equal(pl.data.rooms, undefined);
  const s = JSON.stringify(pl);
  for (const x of rooms.filter((y) => y.name).slice(0, 4)) assert.ok(!s.includes(x.name), `${x.name} ne fuit pas`);
  assert.equal((await P.julien.get(`${B}/entries/${donjon}/board`)).body.board.tokens.filter((x) => x.k === 'trap').length, 0);
  const list = (await P.julien.get(`${B}/entries?type=encounter&withChildren=1`)).body.items || [];
  assert.equal(list.length, 0);
  // connecteur d'un joueur : get_room refusé, get_map sans les fiches
  const M = await mcpClient(srv.base, (await connectAs(srv, 'julien')).tokens.access_token);
  try {
    assert.equal((await M.callTool({ name: 'get_room', arguments: { map_id: donjon } })).isError, true);
    const t = textOf(await M.callTool({ name: 'get_map', arguments: { map_id: donjon } }));
    for (const x of rooms.filter((y) => y.name)) assert.ok(!t.includes(x.name), `${x.name} hors du connecteur du joueur`);
  } finally { await M.close().catch(() => {}); }
  // un second « Ouvrir » sans brouillon : refusé
  assert.equal((await op(P.gm, { op: 'ouvrir' })).status, 400);
});

test('grotte sans salle : chambres tirées, créées à l’ouverture avec leur numéro pour le MJ', async () => {
  const a = await op(P.gm, { op: 'tirer', graine: 'antre' }, grotte);
  assert.equal(a.status, 200, a.text);
  assert.equal(a.body.brouillon.milieu, 'grotte');
  assert.equal(a.body.brouillon.cree, true);
  const n = a.body.brouillon.salles.length;
  assert.ok(n >= 3 && n <= 16, String(n));
  const before = (await P.gm.get(`${B}/entries/${grotte}`)).body.data.labels.length;
  const o = await op(P.gm, { op: 'ouvrir' }, grotte);
  assert.equal(o.status, 200, o.text);
  const e = (await P.gm.get(`${B}/entries/${grotte}`)).body;
  assert.equal(e.data.rooms.length, n);
  assert.equal(e.data.labels.length, before + n);
  assert.ok(e.data.labels.slice(-n).every((l) => l.gm), 'numéros pour le MJ seulement');
  // abandonner un brouillon
  await op(P.gm, { op: 'tirer', graine: 'x' }, grotte);
  assert.equal((await op(P.gm, { op: 'abandonner' }, grotte)).body.brouillon, null);
});

test('zones : un personnage entre dans la salle → brouillard levé, rencontre lancée, une seule fois', async () => {
  const e = (await P.gm.get(`${B}/entries/${donjon}`)).body;
  const k = e.data.rooms.findIndex((x, i) => i > 0 && x.enc);
  assert.ok(k > 0, 'une salle avec rencontre');
  const room = e.data.rooms[k];
  assert.equal((await op(P.gm, { op: 'zone', room: 'inconnue', zone: { rev: true } })).status, 400);
  assert.equal((await op(P.gm, { op: 'zone', room: room.id, zone: { son: 'inconnu' } })).status, 404);
  assert.equal((await op(P.julien, { op: 'zone', room: room.id, zone: { rev: true } })).status, 403);
  const z = await op(P.gm, { op: 'zone', room: room.id, zone: { rev: true, enc: true, tv: true } });
  assert.equal(z.status, 200, z.text);
  assert.deepEqual([z.body.zones[room.id].rev, z.body.zones[room.id].enc, z.body.zones[room.id].tv], [true, true, true]);
  // le joueur ne sait rien de la zone
  assert.ok(!JSON.stringify((await P.julien.get(`${B}/entries/${donjon}`)).body).includes('zones'));
  // jeton de Tobin dans l'entrée, puis dans la salle marquée
  const cells = roomCells(g, room);
  const entree = roomCells(g, e.data.rooms[0]);
  const BO = `${B}/entries/${donjon}/board`;
  assert.equal((await P.gm.post(BO, { op: 'add', tokens: [{ id: 'ttob', k: 'pc', name: 'Tobin', charId: tobin, ...at(entree[0]), size: 'M', ctrl: P.julien.user.id }] })).status, 200);
  // aucun déplacement dans la salle : rien ne se passe
  await P.gm.post(BO, { op: 'move', id: 'ttob', ...at(entree[1] ?? entree[0]) });
  assert.ok(!(await PE(P.gm)).body.zones[room.id].fired);
  const mv = await P.gm.post(BO, { op: 'move', id: 'ttob', ...at(cells[Math.floor(cells.length / 2)]) });
  assert.equal(mv.status, 200, mv.text);
  const fired = await attendre(async () => (await PE(P.gm)).body.zones[room.id].fired);
  assert.ok(fired, 'zone déclenchée');
  const combat = await attendre(async () => (await P.gm.get(`${B}/combat`)).body.current);
  assert.ok(combat, 'combat lancé');
  const after = (await P.gm.get(`${B}/entries/${donjon}`)).body;
  const rev = rleDecode(after.data.fog.rev, g.n, REV_CODES);
  assert.ok(cells.every((i) => rev[i] === 'r'), 'salle révélée');
  const dz = (await P.gm.get(`${B}/entries/${donjon}/dungeon`)).body;
  assert.equal(dz.launch?.room, room.id);
  assert.equal(dz.tv?.room, room.id, 'écran de table');
  // sortir et revenir : rien de plus (une seule fois)
  const launched = dz.launch.at;
  await P.gm.post(BO, { op: 'move', id: 'ttob', ...at(entree[0]) });
  await P.gm.post(BO, { op: 'move', id: 'ttob', ...at(cells[0]) });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal((await P.gm.get(`${B}/entries/${donjon}/dungeon`)).body.launch.at, launched);
  // retirer la zone
  assert.equal((await op(P.gm, { op: 'zone', room: room.id, zone: null })).body.zones[room.id], undefined);
});

test('Remplir les Marches : lieux proposés sous le brouillard, acceptés en repères cachés avec rumeur et secret', async () => {
  const p = await MA(P.gm, { graine: 'marches1', nombre: 4 });
  assert.equal(p.status, 200, p.text);
  assert.equal(p.body.points.length, 4);
  assert.deepEqual((await MA(P.gm, { graine: 'marches1', nombre: 4 })).body.points, p.body.points, 'déterministe');
  for (const x of p.body.points) {
    assert.ok(['antre', 'ruine', 'sanctuaire'].includes(x.genre));
    assert.ok(x.nom && x.desc && x.secret && x.rumeur);
    assert.ok(x.x > 0 && x.x < 1 && x.y > 0 && x.y < 1);
  }
  assert.ok(p.body.points.some((x) => x.genre === 'antre' && x.rencontre), 'un antre a ses habitants');
  // rien n'est écrit tant que le MJ n'accepte pas
  const PINS = `${B}/entries?type=pin&parent=${region}`;
  const pins0 = (await P.gm.get(PINS)).body.items.length;
  assert.equal((await MA(P.gm, { graine: 'marches1', nombre: 4, op: 'accepter', choix: [] })).status, 400);
  const choix = p.body.points.slice(0, 2).map((x) => x.i);
  const a = await MA(P.gm, { graine: 'marches1', nombre: 4, op: 'accepter', choix });
  assert.equal(a.status, 200, a.text);
  assert.equal(a.body.crees.length, 2);
  const pins = (await P.gm.get(PINS)).body.items;
  assert.equal(pins.length, pins0 + 2);
  const pin = (await P.gm.get(`${B}/entries/${a.body.crees[0].pin}`)).body;
  assert.deepEqual([pin.visibility, pin.parent_id ?? pin.parentId, pin.data.revealed], ['gm', region, false]);
  const kids = (await P.gm.get(`${B}/entries?parent=${pin.id}`)).body.items || [];
  const types = kids.map((x) => x.type).sort();
  assert.ok(types.includes('note') && types.includes('rumor'), types.join(','));
  // le joueur : rien
  assert.equal((await P.julien.get(`${B}/entries/${pin.id}`)).status, 404);
  const jp = (await P.julien.get(PINS)).body.items || [];
  assert.ok(!jp.some((x) => a.body.crees.some((c) => c.pin === x.id)));
  assert.equal(((await P.julien.get(`${B}/entries?type=rumor,note,encounter&withChildren=1`)).body.items || []).length, 0);
  assert.ok(((await P.gm.get(`${B}/entries?type=rumor&withChildren=1`)).body.items || []).length >= 2, 'rumeurs reliées (MJ)');
  // proposés de nouveau : plus rien sur les repères posés
  const p2 = (await MA(P.gm, { graine: 'marches1', nombre: 4 })).body.points;
  for (const c of choix) assert.ok(!p2.some((x) => x.i === c), 'case déjà prise');
  // module de région éteint : refusé
  assert.equal((await P.gm.patch(B, { settings: { modules: { off: ['region'] } } })).status, 200);
  assert.equal((await MA(P.gm, { graine: 'marches1' })).status, 403);
  await P.gm.patch(B, { settings: { modules: { off: [] } } });
});

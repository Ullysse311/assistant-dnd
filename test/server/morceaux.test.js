// 3.1 (lot 6, MJ10) documents à révéler par morceaux : morceaux par destinataire, énigme vérifiée par le serveur (la
// réponse ne part jamais vers un client), limite des propositions ; QA5 : canari dans une réponse d'énigme.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';

let srv, P, B;
const events = [];
const audience = (allow) => [P.gm, P.julien, P.remy, P.guest].filter((c) => allow({ userId: c.user.id, campaignId: P.cid, role: c === P.gm ? 'gm' : c === P.guest ? 'guest' : 'player', isGm: c === P.gm })).map((c) => c.user.id);
before(async () => {
  srv = await startServer(); P = await party(srv); B = `/api/campaigns/${P.cid}`;
  const pub = srv.ctx.hub.publish.bind(srv.ctx.hub);
  srv.ctx.hub.publish = (cid, payload, allow, opts) => { events.push({ payload, allow, opts }); return pub(cid, payload, allow, opts); };
});
after(async () => { await srv.close(); });

const CANARI = 'Canari-Reponse-8e1f';
const D = () => `${B}/documents`;

test('préparer : réservé au MJ, tout naît gardé', async () => {
  const r = await P.julien.post(D(), { kind: 'letter', title: 'x', pieces: [{ body: 'a' }, { body: 'b' }] });
  assert.equal(r.status, 403);
  assert.equal((await P.gm.post(D(), { kind: 'letter', title: 'x', pieces: [{ body: 'a' }] })).status, 400);
  assert.equal((await P.gm.post(D(), { kind: 'scroll', title: 'x', pieces: [{}, {}] })).status, 400);
  const ok = await P.gm.post(D(), { kind: 'letter', title: 'Lettre déchirée', body: 'Trouvée dans la cheminée.', pieces: [{ body: 'Rendez-vous' }, { body: 'à minuit' }, { body: 'sous le pont.' }] });
  assert.equal(ok.status, 201, ok.text);
  assert.equal(ok.body.document.visibility, 'gm');
  assert.equal(ok.body.n, 3);
  assert.deepEqual(ok.body.pieces.map((p) => [p.data.piece.i, p.visibility, p.to]), [[0, 'gm', []], [1, 'gm', []], [2, 'gm', []]]);
  assert.equal((await P.julien.get(`${D()}/${ok.body.document.id}`)).status, 404);
});

test('morceaux par destinataire : chacun ne tient que les siens ; le document suit ses morceaux', async () => {
  const doc = (await P.gm.post(D(), { kind: 'letter', title: 'Lettre du capitaine', pieces: [{ body: 'Premier morceau' }, { body: 'Deuxième morceau' }, { body: 'Troisième morceau' }] })).body;
  const id = doc.document.id;
  const [p0, p1, p2] = doc.pieces.map((p) => p.id);
  // le morceau 1 à Julien, le 2 à Rémy
  assert.equal((await P.julien.post(`${D()}/${id}/donner`, { piece: p0, a: 'group' })).status, 403);
  let r = await P.gm.post(`${D()}/${id}/donner`, { piece: p0, a: [P.julien.user.id] });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body.pieces.find((p) => p.id === p0).to, [P.julien.user.id]);
  await P.gm.post(`${D()}/${id}/donner`, { piece: p1, a: [P.remy.user.id] });
  const j = await P.julien.get(`${D()}/${id}`);
  assert.equal(j.status, 200);
  assert.equal(j.body.n, 3);
  assert.deepEqual(j.body.pieces.map((p) => p.body), ['Premier morceau']);
  assert.equal(j.body.pieces[0].to, undefined, 'un joueur ne voit pas les destinataires');
  const rm = await P.remy.get(`${D()}/${id}`);
  assert.deepEqual(rm.body.pieces.map((p) => p.body), ['Deuxième morceau']);
  assert.equal((await P.guest.get(`${D()}/${id}`)).status, 404, 'l’invité ne tient rien');
  // la liste des documents : Julien voit le document, pas les morceaux des autres (ni par la liste, ni par l'entrée)
  const lj = await P.julien.get(`${B}/entries?type=handout&visibility=shared&limit=100&full=1`);
  assert.ok(lj.body.items.some((e) => e.id === id));
  const ej = await P.julien.get(`${B}/entries/${id}`);
  assert.deepEqual(ej.body.children.map((c) => c.id), [p0]);
  for (const res of [j, lj, ej]) assert.ok(!res.text.includes('Deuxième') && !res.text.includes('Troisième'));
  assert.equal((await P.julien.get(`${B}/entries/${p1}`)).status, 404);
  // le dernier à toute la table : le document passe au groupe, chacun garde ses morceaux et reçoit le commun
  r = await P.gm.post(`${D()}/${id}/donner`, { piece: p2, a: 'group' });
  assert.equal(r.body.document.visibility, 'group');
  assert.deepEqual((await P.guest.get(`${D()}/${id}`)).body.pieces.map((p) => p.body), ['Troisième morceau']);
  assert.deepEqual((await P.julien.get(`${D()}/${id}`)).body.pieces.map((p) => p.body), ['Premier morceau', 'Troisième morceau']);
  // reprendre un morceau : Julien est prévenu qu'il ne l'a plus (avis « parti », sans contenu), personne d'autre
  events.length = 0;
  await P.gm.post(`${D()}/${id}/donner`, { piece: p0, a: 'gm' });
  assert.deepEqual((await P.julien.get(`${D()}/${id}`)).body.pieces.map((p) => p.body), ['Troisième morceau']);
  const parti = events.find((e) => e.payload.id === p0 && audience(e.allow).includes(P.julien.user.id));
  assert.ok(parti, 'avis à celui qui perd le morceau');
  assert.deepEqual(audience(parti.allow), [P.julien.user.id]);
  assert.deepEqual(parti.opts.project({ userId: P.julien.user.id, campaignId: P.cid }), { gone: true });
  // joueur inconnu : refusé
  assert.equal((await P.gm.post(`${D()}/${id}/donner`, { piece: p0, a: ['inconnu'] })).status, 400);
  // les joueurs qui reçoivent sont prévenus
  const n = await P.remy.get('/api/notifications');
  assert.ok(JSON.stringify(n.body).includes('Lettre du capitaine'));
});

test('carte en fragments : image servie seulement à qui tient le morceau', async () => {
  const png = Buffer.from('89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000D4944415478DA63F8FFFF3F0005FE02FEA7D6A5A00000000049454E44AE426082', 'hex');
  const upload = async (who, vis) => {
    const fd = new FormData();
    fd.append('file', new Blob([png], { type: 'image/png' }), 'morceau.png');
    fd.append('visibility', vis);
    const r = await fetch(`${srv.base}${B}/assets`, { method: 'POST', headers: { cookie: who.cookie, 'x-grimoire': '1' }, body: fd });
    return r.json();
  };
  const a0 = await upload(P.gm, 'gm'), a1 = await upload(P.gm, 'gm');
  const doc = (await P.gm.post(D(), { kind: 'map', title: 'Carte au trésor', pieces: [{ assetId: a0.id }, { assetId: a1.id }] })).body;
  const id = doc.document.id;
  const [p0, p1] = doc.pieces;
  assert.deepEqual(p0.data.piece, { i: 0, x: 0, y: 0, w: 0.5, h: 1 });
  assert.deepEqual(p1.data.piece, { i: 1, x: 0.5, y: 0, w: 0.5, h: 1 });
  await P.gm.post(`${D()}/${id}/donner`, { piece: p0.id, a: [P.julien.user.id] });
  const j = (await P.julien.get(`${D()}/${id}`)).body;
  assert.equal((await P.julien.get(j.pieces[0].image)).status, 200);
  assert.equal((await P.julien.get(`${D()}/${id}/morceaux/${p1.id}/image`)).status, 404);
  assert.equal((await P.remy.get(`${D()}/${id}/morceaux/${p0.id}/image`)).status, 404);
  // le fichier lui-même reste réservé aux MJ (un autre joueur ne l'ouvre pas par son adresse)
  assert.equal((await P.remy.get(`${B}/assets/${a0.id}`)).status, 404);
  // un fichier d'un autre ne peut pas servir de morceau
  const other = await upload(P.julien, 'private');
  assert.equal((await P.gm.post(D(), { kind: 'map', title: 'y', pieces: [{ assetId: other.id }, { assetId: a1.id }] })).status, 400);
});

test('énigme : vérifiée par le serveur, réponse jamais envoyée (QA5), mauvaise puis bonne réponse, récompense révélée', async () => {
  const doc = (await P.gm.post(D(), { kind: 'riddle', title: 'L’énigme du sphinx', body: 'Plus on m’en prend, plus je deviens grand.', answers: [`Le ${CANARI}`, 'trou'], pieces: [{ body: 'Le passage s’ouvre derrière la statue.' }] })).body;
  const id = doc.document.id;
  assert.equal(doc.document.data.riddle.answered, true);
  assert.equal(doc.document.data.riddle.answers, undefined);
  assert.equal(doc.document.data.riddle.salt, undefined);
  // pas encore montrée : personne ne propose
  assert.equal((await P.julien.post(`${D()}/${id}/repondre`, { reponse: 'trou' })).status, 404);
  await P.gm.post(`${D()}/${id}/donner`, { piece: id, a: 'group' });
  const all = [];
  const keep = (r) => { all.push(r.text); return r; };
  // la récompense reste cachée
  let s = keep(await P.julien.get(`${D()}/${id}`));
  assert.deepEqual(s.body.pieces, []);
  // mauvaise réponse
  let r = keep(await P.julien.post(`${D()}/${id}/repondre`, { reponse: 'une ombre' }));
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.ok, false);
  assert.equal(r.body.tries, 1);
  assert.equal(r.body.solved, null);
  // bonne réponse, écrite autrement (majuscules, accents, article)
  const avis = async (who) => JSON.stringify((await who.get('/api/notifications')).body).split('L’énigme du sphinx').length - 1;
  const [avGm, avJu] = [await avis(P.gm), await avis(P.julien)];
  r = keep(await P.remy.post(`${D()}/${id}/repondre`, { reponse: '  le TROU !' }));
  assert.equal(r.body.ok, true);
  assert.equal(r.body.solved.by, 'remy');
  s = keep(await P.julien.get(`${D()}/${id}`));
  assert.deepEqual(s.body.pieces.map((p) => p.body), ['Le passage s’ouvre derrière la statue.']);
  assert.equal(s.body.document.data.riddle.solved.by, 'remy');
  // Julien est prévenu de la récompense ; le MJ la voit en direct, sans avis « révélation du MJ »
  assert.ok((await avis(P.julien)) > avJu, 'avis au joueur');
  assert.equal(await avis(P.gm), avGm, 'pas d’avis au MJ');
  // déjà résolue : la réponse au canari ne change rien et ne dit rien de plus
  r = keep(await P.julien.post(`${D()}/${id}/repondre`, { reponse: CANARI }));
  assert.equal(r.body.ok, true); assert.equal(r.body.already, true);
  // le canari (une réponse attendue) n'apparaît nulle part : document, liste, entrée, révisions, export, MJ compris
  for (const who of [P.gm, P.julien, P.guest]) {
    keep(await who.get(`${D()}/${id}`));
    keep(await who.get(`${B}/entries?type=handout&visibility=shared&limit=100&full=1`));
    keep(await who.get(`${B}/entries/${id}`));
    keep(await who.get(`${B}/entries/${id}/revisions`));
  }
  for (const who of [P.gm, P.julien]) {
    const ex = await who.get(`${B}/export?format=json&scope=readable`);
    assert.equal(ex.status, 200);
    all.push(ex.text);
  }
  for (const t of all) {
    assert.ok(!t.toLowerCase().includes(CANARI.toLowerCase()), 'QA5 : canari de la réponse');
    assert.ok(!/"answers"|"salt"/.test(t), 'empreintes ou sel transmis');
  }
  // un MJ qui modifie le texte de l'énigme ne perd pas les réponses
  const e = (await P.gm.get(`${B}/entries/${id}`)).body;
  assert.equal((await P.gm.patch(`${B}/entries/${id}`, { body: 'Plus on m’en retire, plus je grandis.', data: { ...e.data, riddle: { answers: ['x'], salt: 'y' } } })).status, 200);
  const d2 = (await P.gm.get(`${B}/entries/${id}`)).body.data;
  assert.equal(d2.riddle.answered, true);
  assert.equal(d2.riddle.solved.by, 'remy');
});

test('énigme : au plus 5 propositions par minute et par joueur ; nouvelles réponses par le MJ', async () => {
  const doc = (await P.gm.post(D(), { kind: 'riddle', title: 'Porte runique', body: 'Quel est le mot ?', answers: ['ami'], pieces: [] })).body;
  const id = doc.document.id;
  assert.equal((await P.gm.post(D(), { kind: 'riddle', title: 'Sans réponse', body: '?', answers: ['  ', '!!'] })).status, 400);
  await P.gm.post(`${D()}/${id}/donner`, { piece: id, a: [P.julien.user.id] });
  assert.equal((await P.remy.post(`${D()}/${id}/repondre`, { reponse: 'ami' })).status, 404, 'énigme montrée à Julien seulement');
  for (let i = 0; i < 5; i++) assert.equal((await P.julien.post(`${D()}/${id}/repondre`, { reponse: `faux ${i}` })).body.ok, false);
  // un invité (lecture seule) lit une énigme montrée à la table, mais n'y répond pas
  const vue = (await P.gm.post(D(), { kind: 'riddle', title: 'Vue de tous', body: '?', answers: ['oui'] })).body.document.id;
  await P.gm.post(`${D()}/${vue}/donner`, { piece: vue, a: 'group' });
  assert.equal((await P.guest.get(`${D()}/${vue}`)).status, 200);
  assert.equal((await P.guest.post(`${D()}/${vue}/repondre`, { reponse: 'oui' })).status, 403);
  const lim = await P.julien.post(`${D()}/${id}/repondre`, { reponse: 'ami' });
  assert.equal(lim.status, 429);
  assert.ok(Number(lim.headers.get('retry-after')) >= 1);
  assert.equal((await P.julien.put(`${D()}/${id}/reponses`, { answers: ['mellon'] })).status, 403);
  assert.equal((await P.gm.put(`${D()}/${id}/reponses`, { answers: ['mellon'] })).status, 200);
});

test('écran de table : la lettre se montre recollée avec les seuls morceaux donnés à toute la table', async () => {
  const tok = (await P.gm.post(`${B}/display-tokens`, { label: 'Télé' })).body.token;
  const show = async () => (await srv.client().get(`/api/display/${tok}`)).body.revealed;
  const doc = (await P.gm.post(D(), { kind: 'letter', title: 'Lettre pour l’écran', pieces: [{ body: 'Rendez-vous au moulin' }, { body: `Ne le dis à personne ${CANARI}` }, { body: 'quand sonnent les cloches.' }] })).body;
  const [p0, p1, p2] = doc.pieces.map((p) => p.id);
  await P.gm.post(`${D()}/${doc.document.id}/donner`, { piece: p1, a: [P.julien.user.id] });
  await P.gm.post(`${D()}/${doc.document.id}/donner`, { piece: p0, a: 'group' });
  let rv = await show();
  assert.equal(rv.id, doc.document.id);
  assert.equal(rv.title, 'Lettre pour l’écran');
  assert.equal(rv.body, 'Rendez-vous au moulin\n\n…');
  const avant = rv.revealedAt;
  await new Promise((r) => setTimeout(r, 15));
  await P.gm.post(`${D()}/${doc.document.id}/donner`, { piece: p2, a: 'group' });
  rv = await show();
  assert.equal(rv.body, 'Rendez-vous au moulin\n\n…\n\nquand sonnent les cloches.');
  assert.notEqual(rv.revealedAt, avant, 'chaque morceau donné rejoue la révélation');
  // 4.0 (immersion-scenes) : les morceaux un par un (pas encore donné : null) et le dernier donné, pour la lettre qui se
  // recolle à l'écran
  assert.deepEqual(rv.morceaux, { n: 3, parts: ['Rendez-vous au moulin', null, 'quand sonnent les cloches.'], last: 2 });
  assert.ok(!JSON.stringify(rv).includes(CANARI), 'le morceau donné à un seul joueur ne passe pas à l’écran');
});

test('corbeille : un document part avec ses morceaux et revient avec eux ; il reste un document', async () => {
  const doc = (await P.gm.post(D(), { kind: 'letter', title: 'Lettre à jeter', pieces: [{ body: 'Un' }, { body: 'Deux' }] })).body;
  const id = doc.document.id;
  const [p0, p1] = doc.pieces.map((p) => p.id);
  await P.gm.post(`${D()}/${id}/donner`, { piece: p0, a: [P.julien.user.id] });
  assert.equal((await P.julien.get(`${B}/entries/${p0}`)).status, 200);
  // changer sa nature : refusé (l'énigme et les morceaux restent tenus par le service)
  assert.equal((await P.gm.patch(`${B}/entries/${id}`, { type: 'note' })).status, 403);
  assert.equal((await P.gm.patch(`${B}/entries/${p1}`, { type: 'note' })).status, 403);
  assert.equal((await P.gm.del(`${B}/entries/${id}`)).status, 200);
  assert.equal((await P.julien.get(`${B}/entries/${p0}`)).status, 404, 'le morceau donné part avec le document');
  assert.ok((await P.gm.get(`${B}/entries/${p1}`)).body.deletedAt, 'le morceau gardé est dans la corbeille de son auteur');
  assert.equal((await P.gm.post(`${B}/entries/${id}/restore`, {})).status, 200);
  const st = await P.gm.get(`${D()}/${id}`);
  assert.deepEqual(st.body.pieces.map((p) => p.id), [p0, p1]);
  assert.equal((await P.julien.get(`${B}/entries/${p0}`)).status, 200, 'revenu avec ses destinataires');
});

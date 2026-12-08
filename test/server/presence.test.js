// Temps réel v2 (2.13, BK1) : présence (écran, « … écrit ») et gestes en direct sur la carte, filtrés pour chaque
// connexion : jamais pour un invité ni l'écran de table, jamais l'écran secret du MJ chez un joueur, « … écrit » à qui
// peut lire, jeton en direct seulement s'il est visible et que la carte n'a ni brouillard ni vision, fréquence bornée.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { sse } from './sse.js';
import { PRESENCE_DELAY_MS, TYPING_MS } from '../../server/services/presence.js';

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let srv, P;
before(async () => { srv = await startServer(); P = await party(srv); });
after(async () => { await srv.close(); });

/** Flux de chacun avec son onglet (?tab=) ; l'écran de table aussi. */
async function flux() {
  const { gm, julien, remy, guest, cid } = P;
  const url = (tab) => `${srv.base}/api/campaigns/${cid}/events?tab=${tab}`;
  const tok = (await gm.post(`/api/campaigns/${cid}/display-tokens`, { label: 'TV présence' })).body.token;
  const f = {
    gm: await sse(url('tab-mj-1'), { cookie: gm.cookie }), julien: await sse(url('tab-ju-1'), { cookie: julien.cookie }),
    remy: await sse(url('tab-re-1'), { cookie: remy.cookie }), guest: await sse(url('tab-in-1'), { cookie: guest.cookie }),
    ecran: await sse(`${srv.base}/api/display/${tok}/events`),
  };
  for (const s of Object.values(f)) assert.ok(await s.wait((e) => e.event === 'hello'));
  return { ...f, fermer: () => { for (const s of Object.values(f)) s.close(); } };
}
/** Dernière présence reçue par un flux (ou null). */
const derniere = (s) => [...s.events].reverse().find((e) => e.event === 'presence')?.data || null;
/** Attend une présence qui vérifie pred. */
const presence = (s, pred, ms = 2000) => s.wait((e) => e.event === 'presence' && pred(e.data), ms);
const dit = (P0, who, body) => P0[who].post(`/api/campaigns/${P0.cid}/presence`, body);

test('présence : qui est là, sur quel écran ; ni l’invité ni l’écran de table ne la reçoivent ni n’y figurent', async () => {
  const f = await flux();
  try {
    const wiki = (await P.julien.post(`/api/campaigns/${P.cid}/entries`, { type: 'npc', title: 'Brann', visibility: 'group' })).body;
    const r = await dit(P, 'julien', { tab: 'tab-ju-1', screen: { view: 'wiki', id: wiki.id } });
    assert.equal(r.status, 200); assert.equal(r.body.tabs, 1);
    const vu = await presence(f.remy, (d) => d.users.some((u) => u.name === 'julien' && u.screens.some((s) => s.view === 'wiki' && s.id === wiki.id)));
    assert.ok(vu, 'Rémy voit Julien sur la page du wiki');
    assert.ok(!vu.data.users.some((u) => u.name === 'remy'), 'soi-même absent de sa propre liste');
    assert.ok(!vu.data.users.some((u) => u.name === 'invite'), 'l’invité n’y figure pas');
    assert.ok(vu.data.users.find((u) => u.name === 'Noah').gm, 'le MJ est marqué');
    await pause(PRESENCE_DELAY_MS + 100);
    assert.ok(!f.guest.events.some((e) => e.event === 'presence'), 'l’invité ne reçoit rien');
    assert.ok(!f.ecran.events.some((e) => e.event === 'presence'), 'l’écran de table ne reçoit rien');
    assert.equal((await dit(P, 'guest', { tab: 'tab-in-1', screen: { view: 'wiki' } })).status, 403, 'un invité ne se déclare pas');
    // onglet sans flux ouvert : accepté, rien de changé
    assert.equal((await dit(P, 'julien', { tab: 'tab-ailleurs', screen: { view: 'des' } })).body.tabs, 0);
    // un départ (flux fermé) se voit
    f.julien.close();
    assert.ok(await presence(f.remy, (d) => !d.users.some((u) => u.name === 'julien')), 'Julien parti');
    // entrées invalides
    assert.equal((await dit(P, 'remy', { tab: 'x', screen: { view: 'wiki' } })).status, 400);
    assert.equal((await dit(P, 'remy', { tab: 'tab-re-1', screen: { view: '<script>' } })).status, 400);
    assert.equal((await dit(P, 'remy', { tab: 'tab-re-1', screen: { view: 'wiki', id: '../../x' } })).status, 400);
  } finally { f.fermer(); }
});

test('présence : l’écran secret du MJ n’est jamais montré aux joueurs ; un écran du MJ est tu', async () => {
  const f = await flux();
  try {
    const secret = (await P.gm.post(`/api/campaigns/${P.cid}/entries`, { type: 'map', title: 'canari-carte-secrete', visibility: 'gm', data: { width: 100, height: 100 } })).body;
    await dit(P, 'gm', { tab: 'tab-mj-1', screen: { view: 'carte', id: secret.id } });
    const mj2 = await presence(f.julien, (d) => d.users.some((u) => u.name === 'Noah'));
    await pause(PRESENCE_DELAY_MS + 150);
    const vu = derniere(f.julien);
    const noah = vu.users.find((u) => u.name === 'Noah');
    assert.ok(mj2 && noah, 'le MJ est « là »');
    assert.deepEqual(noah.screens, [], 'mais sans écran (carte secrète)');
    assert.ok(!JSON.stringify(f.julien.events).includes(secret.id), 'l’identifiant de la carte secrète ne part jamais');
    // écran propre au MJ (préparation) : jamais montré, même sans identifiant
    await dit(P, 'gm', { tab: 'tab-mj-1', screen: { view: 'preparation' } });
    await pause(PRESENCE_DELAY_MS + 150);
    assert.deepEqual(derniere(f.julien).users.find((u) => u.name === 'Noah').screens, []);
    assert.ok(!JSON.stringify(f.remy.events).includes('preparation'));
    // écran commun : montré
    await dit(P, 'gm', { tab: 'tab-mj-1', screen: { view: 'combat' } });
    assert.ok(await presence(f.julien, (d) => d.users.find((u) => u.name === 'Noah')?.screens.some((s) => s.view === 'combat')));
    // une note privée de Julien : Rémy ne voit pas qu'il est dessus, le MJ non plus (privée)
    const note = (await P.julien.post(`/api/campaigns/${P.cid}/entries`, { type: 'note', title: 'Carnet', visibility: 'private' })).body;
    await dit(P, 'julien', { tab: 'tab-ju-1', screen: { view: 'e', id: note.id } });
    await pause(PRESENCE_DELAY_MS + 150);
    assert.deepEqual(derniere(f.remy).users.find((u) => u.name === 'julien').screens, []);
    assert.deepEqual(derniere(f.gm).users.find((u) => u.name === 'julien').screens, []);
    for (const k of ['remy', 'gm', 'guest', 'ecran']) assert.ok(!JSON.stringify(f[k].events).includes(note.id), `rien chez ${k}`);
  } finally { f.fermer(); }
});

test('« … écrit » : à qui peut lire l’entrée ; une ligne pour le MJ, aux MJ seulement ; s’éteint seul', async () => {
  const f = await flux();
  try {
    const s = (await P.gm.post(`/api/campaigns/${P.cid}/sessions`, { title: 'Séance présence' })).body;
    const sid = s.id || s.entry?.id;
    await dit(P, 'remy', { tab: 'tab-re-1', typing: { id: sid } });
    assert.ok(await presence(f.julien, (d) => d.users.find((u) => u.name === 'remy')?.typing.includes(sid)), 'Julien voit Rémy écrire');
    assert.ok(await presence(f.gm, (d) => d.users.find((u) => u.name === 'remy')?.typing.includes(sid)));
    // une ligne réservée au MJ : seul le MJ voit que Julien écrit
    await dit(P, 'julien', { tab: 'tab-ju-1', typing: { id: sid, gm: true } });
    assert.ok(await presence(f.gm, (d) => d.users.find((u) => u.name === 'julien')?.typing.includes(sid)));
    await pause(PRESENCE_DELAY_MS + 150);
    assert.deepEqual(derniere(f.remy).users.find((u) => u.name === 'julien').typing, [], 'Rémy ne voit pas l’aparté');
    // une note privée : personne d'autre
    const note = (await P.remy.post(`/api/campaigns/${P.cid}/entries`, { type: 'note', title: 'Brouillon', visibility: 'private' })).body;
    await dit(P, 'remy', { tab: 'tab-re-1', typing: { id: note.id } });
    await pause(PRESENCE_DELAY_MS + 150);
    for (const k of ['julien', 'gm']) assert.ok(!JSON.stringify(f[k].events).includes(note.id), `rien chez ${k}`);
    // fin explicite, puis extinction seule
    await dit(P, 'remy', { tab: 'tab-re-1', typing: null });
    assert.ok(await presence(f.julien, (d) => d.users.find((u) => u.name === 'remy')?.typing.length === 0));
    await dit(P, 'remy', { tab: 'tab-re-1', typing: { id: sid } });
    assert.ok(await presence(f.julien, (d) => d.users.find((u) => u.name === 'remy')?.typing.includes(sid)));
    assert.ok(await presence(f.julien, (d) => d.users.find((u) => u.name === 'remy')?.typing.length === 0 && f.julien.events.length > 0, TYPING_MS + 1500), 'éteint après le délai');
  } finally { f.fermer(); }
});

test('gestes en direct : jeton visible relayé, caché jamais ; brouillard → seulement au dépôt ; curseur du MJ ; fréquence bornée', async () => {
  const f = await flux();
  try {
    const { gm, julien, cid } = P;
    const carte = (await gm.post(`/api/campaigns/${cid}/entries`, { type: 'map', title: 'Taverne', visibility: 'group', data: { width: 1000, height: 800 } })).body;
    const B = (body) => gm.post(`/api/campaigns/${cid}/entries/${carte.id}/board`, body);
    await B({ op: 'add', token: { id: 'pj1', k: 'pc', name: 'Lyra', x: 50, y: 50, ctrl: julien.user.id } });
    await B({ op: 'add', token: { id: 'ombre', k: 'npc', name: 'canari-ombre', x: 300, y: 300, hidden: true } });
    await B({ op: 'add', token: { id: 'loup', k: 'npc', name: 'Loup', x: 500, y: 500 } });
    await B({ op: 'settings', playersMove: true });
    const L = (who, body) => P[who].post(`/api/campaigns/${cid}/entries/${carte.id}/board/live`, body);
    // le MJ glisse le loup (visible) : Julien et Rémy le voient bouger ; ni l'invité ni l'écran
    assert.equal((await L('gm', { token: { id: 'loup', x: 510, y: 505 } })).status, 200);
    assert.ok(await f.julien.wait((e) => e.event === 'live' && e.data.token?.id === 'loup' && e.data.token.x === 510));
    assert.ok(await f.remy.wait((e) => e.event === 'live' && e.data.token?.id === 'loup'));
    // le jeton caché : jamais chez les joueurs, mais chez le MJ s'il est glissé par un autre MJ… ici par le MJ lui-même : personne
    await pause(120);
    await L('gm', { token: { id: 'ombre', x: 320, y: 310, end: true } });
    await pause(150);
    for (const k of ['julien', 'remy', 'guest', 'ecran']) assert.ok(!f[k].events.some((e) => e.event === 'live' && e.data.token?.id === 'ombre'), `jeton caché absent chez ${k}`);
    assert.ok(!f.guest.events.some((e) => e.event === 'live') && !f.ecran.events.some((e) => e.event === 'live'));
    // Julien glisse son propre jeton (permis) : le MJ le voit ; un jeton qui n'est pas à lui : refusé
    await pause(120);
    assert.equal((await L('julien', { token: { id: 'pj1', x: 60, y: 60 } })).status, 200);
    assert.ok(await f.gm.wait((e) => e.event === 'live' && e.data.token?.id === 'pj1' && e.data.by === julien.user.id));
    assert.equal((await L('julien', { token: { id: 'loup', x: 1, y: 1 } })).status, 403);
    // 3.0 (VP43) : un joueur montre aussi son curseur, relayé avec son auteur à qui lit la carte (ni invité ni écran)
    assert.equal((await L('julien', { cursor: { x: 1, y: 1 } })).status, 200, 'curseur : tout membre qui lit la carte');
    assert.ok(await f.remy.wait((e) => e.event === 'live' && e.data.cursor?.x === 1 && e.data.by === julien.user.id), 'Rémy voit le curseur de Julien');
    assert.ok(await f.gm.wait((e) => e.event === 'live' && e.data.cursor?.x === 1 && e.data.by === julien.user.id));
    assert.ok(!f.julien.events.some((e) => e.event === 'live' && e.data.by === julien.user.id), 'son propre curseur ne lui revient pas');
    await L('julien', { cursor: null });
    assert.ok(await f.gm.wait((e) => e.event === 'live' && e.data.by === julien.user.id && e.data.cursor === null), 'effacé');
    assert.equal((await L('guest', { cursor: { x: 1, y: 1 } })).status, 403, 'l’invité ne montre pas de curseur');
    assert.equal((await L('guest', { token: { id: 'pj1', x: 1, y: 1 } })).status, 403);
    // curseur du MJ, puis effacé
    await L('gm', { cursor: { x: 200, y: 100 } });
    assert.ok(await f.remy.wait((e) => e.event === 'live' && e.data.cursor?.x === 200));
    await L('gm', { cursor: null });
    assert.ok(await f.remy.wait((e) => e.event === 'live' && e.data.by !== julien.user.id && 'cursor' in e.data && e.data.cursor === null));
    // fréquence bornée : une rafale de 30 positions donne quelques envois, et la dernière arrive
    const avant = f.julien.events.filter((e) => e.event === 'live').length;
    for (let i = 0; i < 30; i++) await L('gm', { token: { id: 'loup', x: 600 + i, y: 500 } });
    await pause(300);
    const recus = f.julien.events.filter((e) => e.event === 'live').slice(avant);
    assert.ok(recus.length >= 1 && recus.length < 15, `rafale regroupée (${recus.length} envois)`);
    assert.equal(recus.at(-1).data.token.x, 629, 'la dernière position arrive');
    // brouillard : un monstre glissé ne part plus aux joueurs pendant le geste (ils attendent le dépôt)
    srv.ctx.db.prepare(`UPDATE entries SET data = json_set(data, '$.fog', json('{"on":true}')) WHERE id = ?`).run(carte.id);
    const n = f.julien.events.length, nR = f.remy.events.length;
    await pause(120);
    await L('gm', { token: { id: 'loup', x: 700, y: 500 } });
    await pause(200);
    assert.ok(!f.julien.events.slice(n).some((e) => e.event === 'live' && e.data.token?.id === 'loup'), 'pas de geste sous brouillard');
    await pause(120);
    await L('julien', { token: { id: 'pj1', x: 70, y: 70 } });
    assert.ok(await f.gm.wait((e) => e.event === 'live' && e.data.token?.id === 'pj1' && e.data.token.x === 70), 'sous brouillard, le MJ voit encore le geste');
    // un jeton de personnage reste montré aux joueurs sous le brouillard (comme sur le plateau projeté) ; le monstre, non
    assert.ok(await f.remy.wait((e) => e.event === 'live' && e.data.token?.id === 'pj1' && e.data.token.x === 70));
    assert.ok(!f.remy.events.slice(nR).some((e) => e.event === 'live' && e.data.token?.id === 'loup'), 'monstre sous brouillard : au dépôt seulement');
  } finally { f.fermer(); }
});

test('présence (3.0, VP43) : l’entrée ou la fiche que regarde le MJ ne part jamais vers un joueur ; un autre MJ la voit', async () => {
  const f = await flux();
  const inv = (await P.gm.post(`/api/campaigns/${P.cid}/invites`, { role: 'gm' })).body;
  const co = srv.client();
  const r = await co.post(`/api/invites/${inv.token}/accept`, { username: 'comj', password: 'motdepasse-solide', displayName: 'Comj' });
  assert.equal(r.status, 201);
  const fco = await sse(`${srv.base}/api/campaigns/${P.cid}/events?tab=tab-co-1`, { cookie: co.cookie });
  try {
    assert.ok(await fco.wait((e) => e.event === 'hello'));
    const pnj = (await P.gm.post(`/api/campaigns/${P.cid}/entries`, { type: 'npc', title: 'Aubergiste', visibility: 'group' })).body;
    const perso = (await P.julien.post(`/api/campaigns/${P.cid}/characters`, { name: 'Pip' })).body;
    // le MJ sur une page du wiki que tout le monde lit : les joueurs voient « wiki », pas laquelle
    await dit(P, 'gm', { tab: 'tab-mj-1', screen: { view: 'wiki', id: pnj.id } });
    assert.ok(await presence(fco, (d) => d.users.find((u) => u.name === 'Noah')?.screens.some((s) => s.view === 'wiki' && s.id === pnj.id)), 'l’autre MJ voit laquelle');
    await pause(PRESENCE_DELAY_MS + 150);
    assert.deepEqual(derniere(f.julien).users.find((u) => u.name === 'Noah').screens, [{ view: 'wiki' }]);
    // le MJ sur la fiche de Julien : Rémy et Julien voient « fiche », sans laquelle
    const pid = perso.id || perso.character?.id;
    assert.ok(pid, 'personnage créé');
    await dit(P, 'gm', { tab: 'tab-mj-1', screen: { view: 'fiche', id: pid } });
    assert.ok(await presence(fco, (d) => d.users.find((u) => u.name === 'Noah')?.screens.some((s) => s.view === 'fiche' && s.id === pid)));
    await pause(PRESENCE_DELAY_MS + 150);
    assert.deepEqual(derniere(f.remy).users.find((u) => u.name === 'Noah').screens, [{ view: 'fiche' }]);
    for (const k of ['julien', 'remy']) {
      const brut = JSON.stringify(f[k].events.filter((e) => e.event === 'presence'));
      assert.ok(!brut.includes(pnj.id) && !brut.includes(pid), `rien de précis chez ${k}`);
    }
    // un joueur sur une fiche : le MJ (et l'autre MJ) voient laquelle
    await dit(P, 'remy', { tab: 'tab-re-1', screen: { view: 'fiche', id: pid } });
    assert.ok(await presence(f.gm, (d) => d.users.find((u) => u.name === 'remy')?.screens.some((s) => s.id === pid)), 'le MJ voit qui regarde quoi');
    assert.ok(await presence(fco, (d) => d.users.find((u) => u.name === 'remy')?.screens.some((s) => s.id === pid)));
  } finally { fco.close(); f.fermer(); }
});

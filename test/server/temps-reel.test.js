// Temps réel v2 (2.13, BK1) : numéro de séquence par campagne, journal court, reprise exacte (Last-Event-ID), audience
// calculée avec les droits de chaque membre, objets projetés pour chaque destinataire, envoi après la transaction.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { createHub, KEEP, REPLAY_MAX } from '../../server/lib/events.js';
import { openDb } from '../../server/db/index.js';

/** Flux SSE lu en continu : { events: [{ event, id, data }], close(), wait(pred) }. */
async function sse(url, headers = {}) {
  const ac = new AbortController();
  const events = [];
  const res = await fetch(url, { headers: { accept: 'text/event-stream', ...headers }, signal: ac.signal });
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let ended = false;
  (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const bloc = buf.slice(0, i); buf = buf.slice(i + 2);
          let event = 'message', id = null; const data = [];
          for (const l of bloc.split('\n')) {
            if (l.startsWith('event:')) event = l.slice(6).trim();
            else if (l.startsWith('id:')) id = Number(l.slice(3).trim());
            else if (l.startsWith('data:')) data.push(l.slice(5).trimStart());
          }
          if (!data.length) continue;
          let d = data.join('\n'); try { d = JSON.parse(d); } catch { /* */ }
          events.push({ event, id, data: d });
        }
      }
    } catch { /* coupé */ }
    ended = true;
  })();
  return {
    status: res.status, events,
    get ended() { return ended; },
    close: () => ac.abort(),
    /** Attend qu'un événement vérifie pred (2 s au plus) ; rend l'événement ou null. */
    async wait(pred, ms = 2000) {
      const t0 = Date.now();
      for (;;) {
        const e = events.find(pred);
        if (e || Date.now() - t0 > ms) return e || null;
        await new Promise((r) => setTimeout(r, 15));
      }
    },
    changes: () => events.filter((e) => e.event === 'change'),
  };
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- le hub seul (base en mémoire)
function hubAvecBase() {
  const db = openDb(':memory:');
  const t = '2026-01-01T00:00:00.000Z';
  db.prepare("INSERT INTO users (id, username, display_name, pass_hash, created_at) VALUES ('u1', 'a', 'A', 'x', ?), ('u2', 'b', 'B', 'x', ?), ('u3', 'c', 'C', 'x', ?)").run(t, t, t);
  db.prepare("INSERT INTO campaigns (id, name, settings, created_at) VALUES ('c1', 'C', '{}', ?), ('c2', 'D', '{}', ?)").run(t, t);
  db.prepare("INSERT INTO memberships (campaign_id, user_id, role, joined_at) VALUES ('c1', 'u1', 'gm', ?), ('c1', 'u2', 'player', ?), ('c1', 'u3', 'guest', ?)").run(t, t, t);
  let clock = Date.parse(t);
  const hub = createHub({ db, now: () => new Date(clock).toISOString() });
  return { db, hub, avance: (ms) => { clock += ms; } };
}
const faux = () => { const out = []; return { out, res: { write: (d) => out.push(d), end() {} } }; };
const acteur = (userId, role) => ({ userId, campaignId: 'c1', role, isGm: role === 'gm', user: { id: userId } });

test('hub : numéro de séquence par campagne, envoyé comme id SSE, conservé par la base', () => {
  const { db, hub } = hubAvecBase();
  const a = faux();
  hub.add(acteur('u1', 'gm'), a.res);
  hub.publish('c1', { kind: 'entry', id: 'e1', action: 'created' });
  hub.publish('c1', { kind: 'entry', id: 'e2', action: 'created' });
  hub.publish('c2', { kind: 'entry', id: 'e3', action: 'created' });
  assert.equal(hub.seq('c1'), 2);
  assert.equal(hub.seq('c2'), 1);
  assert.match(a.out[0], /^id: 1\nevent: change\ndata: \{"kind":"entry","id":"e1","action":"created","seq":1\}/);
  assert.match(a.out[1], /^id: 2\n/);
  // un autre hub sur la même base (redémarrage, mise à jour bleu/vert) continue la séquence
  const hub2 = createHub({ db });
  hub2.publish('c1', { kind: 'entry', id: 'e4', action: 'updated' });
  assert.equal(hub2.seq('c1'), 3);
});

test('hub : audience calculée avec les droits de chaque membre ; reprise exacte des seuls avis qui le concernaient', () => {
  const { hub } = hubAvecBase();
  hub.publish('c1', { kind: 'entry', id: 'pub', action: 'created' });
  hub.publish('c1', { kind: 'entry', id: 'mj', action: 'created', secret: 'jamais rejoué' }, (a) => !!a.isGm);
  hub.publish('c1', { kind: 'dice', id: 'd1', action: 'created' }, (a) => a.userId === 'u2');
  hub.publish('c1', { kind: 'tv', action: 'scene' }, (a) => !!a.display);
  const joueur = hub.replay(acteur('u2', 'player'), '0');
  assert.equal(joueur.resume, 'exact');
  assert.deepEqual(joueur.events.map((e) => e.id || e.kind), ['pub', 'd1']);
  assert.ok(joueur.events.every((e) => e.replay === true && !('secret' in e)), 'avis seuls, sans contenu');
  assert.deepEqual(hub.replay(acteur('u1', 'gm'), '0').events.map((e) => e.id || e.kind), ['pub', 'mj']);
  assert.deepEqual(hub.replay(acteur('u3', 'guest'), '1').events.map((e) => e.id || e.kind), []);
  const ecran = { userId: 'display:abc', campaignId: 'c1', role: 'guest', isGm: false, display: true };
  assert.deepEqual(hub.replay(ecran, '0').events.map((e) => e.id || e.kind), ['pub', 'tv']);
  assert.deepEqual(hub.replay(acteur('u2', 'player'), '4'), { resume: 'exact', events: [] }, 'à jour : rien à rejouer');
  assert.equal(hub.replay(acteur('u2', 'player'), undefined).resume, 'fresh');
});

test('hub : « relis tout » si le numéro est inconnu, sorti du journal, trop ancien ou si les droits ont changé', () => {
  const { hub, avance } = hubAvecBase();
  for (let i = 0; i < 5; i++) hub.publish('c1', { kind: 'entry', id: `e${i}`, action: 'updated' });
  assert.equal(hub.replay(acteur('u2', 'player'), '99').resume, 'reset', 'numéro venu d’ailleurs (base restaurée)');
  assert.equal(hub.replay(acteur('u2', 'player'), 'abc').resume, 'reset');
  assert.equal(hub.replay(acteur('u2', 'player'), '2').events.length, 3);
  // rôle changé pendant la coupure : jamais de rejeu calculé avec d'anciens droits
  hub.publish('c1', { kind: 'member', id: 'u2', action: 'updated' });
  assert.equal(hub.replay(acteur('u2', 'player'), '2').resume, 'reset');
  assert.equal(hub.replay(acteur('u3', 'guest'), '2').resume, 'exact', 'l’avis d’un autre membre ne compte pas');
  // rétention en durée : le journal vidé, l'écart sort du journal
  avance(13 * 3600_000);
  hub.publish('c1', { kind: 'entry', id: 'tard', action: 'created' });
  assert.ok(hub.purge() >= 6);
  assert.equal(hub.replay(acteur('u3', 'guest'), '2').resume, 'reset');
  assert.equal(hub.replay(acteur('u3', 'guest'), '6').events.length, 1, 'le dernier avis reste');
});

test('hub : rétention en nombre (KEEP) et rejeu borné (REPLAY_MAX)', () => {
  const { hub, db } = hubAvecBase();
  const tx = db.transaction(() => { for (let i = 0; i < KEEP + 40; i++) hub.publish('c1', { kind: 'dice', id: `d${i}`, action: 'created' }); });
  tx();
  return new Promise((ok) => setImmediate(() => {
    const n = db.prepare("SELECT COUNT(*) n FROM rt_events WHERE campaign_id = 'c1'").get().n;
    assert.ok(n <= KEEP + 20, `journal borné : ${n}`);
    assert.equal(hub.seq('c1'), KEEP + 40);
    assert.equal(hub.replay(acteur('u2', 'player'), '5').resume, 'reset', 'sorti du journal');
    assert.equal(hub.replay(acteur('u2', 'player'), String(KEEP + 40 - REPLAY_MAX - 5)).resume, 'reset', 'trop d’avis à rejouer');
    assert.equal(hub.replay(acteur('u2', 'player'), String(KEEP + 30)).events.length, 10);
    ok();
  }));
});

test('hub : publié pendant une transaction → envoyé après sa fin, dans l’ordre, numéros compris', async () => {
  const { hub, db } = hubAvecBase();
  const a = faux();
  hub.add(acteur('u1', 'gm'), a.res);
  db.transaction(() => {
    hub.publish('c1', { kind: 'entry', id: 'x', action: 'created' });
    assert.equal(a.out.length, 0, 'rien tant que la transaction est ouverte');
    hub.publish('c1', { kind: 'entry', id: 'y', action: 'created' });
  })();
  hub.publish('c1', { kind: 'entry', id: 'z', action: 'created' }); // garde l'ordre : derrière les deux premiers
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(a.out.map((d) => JSON.parse(d.split('data: ')[1]).id), ['x', 'y', 'z']);
  assert.deepEqual(a.out.map((d) => Number(d.split('\n')[0].slice(4))), [1, 2, 3]);
});

test('hub : objet projeté pour chaque destinataire ; erreur ou objet trop gros → l’avis seul', () => {
  const { hub } = hubAvecBase();
  const mj = faux(), joueur = faux(), invite = faux();
  hub.add(acteur('u1', 'gm'), mj.res); hub.add(acteur('u2', 'player'), joueur.res); hub.add(acteur('u3', 'guest'), invite.res);
  hub.publish('c1', { kind: 'character', id: 'p1', action: 'updated' }, (a) => a.role !== 'guest', {
    project: (a) => {
      if (a.isGm) return { item: { id: 'p1', hp: 7 } };
      throw new Error('lecture refusée');
    },
  });
  const lu = (f) => JSON.parse(f.out.at(-1).split('data: ')[1]);
  assert.deepEqual(lu(mj).item, { id: 'p1', hp: 7 });
  assert.equal(lu(joueur).item, undefined, 'erreur de projection : avis seul');
  assert.equal(invite.out.length, 0, 'hors audience : rien');
  hub.publish('c1', { kind: 'character', id: 'p2', action: 'updated' }, undefined, { project: () => ({ item: { big: 'x'.repeat(300_000) } }) });
  assert.equal(lu(mj).item, undefined, 'objet trop gros : avis seul');
  assert.equal(lu(mj).id, 'p2');
});

test('hub : hello donne le numéro courant et le mode de reprise, puis les avis rejoués avec leur id', () => {
  const { hub } = hubAvecBase();
  hub.publish('c1', { kind: 'entry', id: 'a', action: 'created' });
  hub.publish('c1', { kind: 'entry', id: 'b', action: 'created' });
  const f = faux();
  hub.open(acteur('u2', 'player'), f.res, { lastEventId: '1', hello: { role: 'player' } });
  assert.match(f.out[0], /^retry: 3000\nevent: hello\ndata: \{"role":"player","campaignId":"c1","seq":2,"resume":"exact","replayed":1\}/);
  assert.match(f.out[1], /^id: 2\nevent: change\ndata: \{"kind":"entry","id":"b","action":"created","seq":2,"replay":true\}/);
  hub.publish('c1', { kind: 'entry', id: 'c', action: 'created' });
  assert.match(f.out[2], /^id: 3\n/, 'inscrit : reçoit la suite en direct');
});

// ---------------------------------------------------------------- de bout en bout (serveur réel)
let srv, P;
before(async () => { srv = await startServer(); P = await party(srv); });
after(async () => { await srv.close(); });

test('SSE : coupure puis reprise par Last-Event-ID : rien de perdu, rien en double, rien d’illisible', async () => {
  const { gm, julien, remy, cid } = P;
  const url = `${srv.base}/api/campaigns/${cid}/events`;
  const s1 = await sse(url, { cookie: remy.cookie });
  const hello = await s1.wait((e) => e.event === 'hello');
  assert.equal(typeof hello.data.seq, 'number');
  assert.equal(hello.data.resume, 'fresh');
  const pub = (await julien.post(`/api/campaigns/${cid}/entries`, { type: 'npc', title: 'Avant coupure', visibility: 'group' })).body;
  const vu = await s1.wait((e) => e.event === 'change' && e.data.id === pub.id);
  assert.ok(vu && vu.id > hello.data.seq);
  s1.close();
  // pendant la coupure : une entrée publiée, une note privée de Julien, une note des MJ
  const pendant = (await julien.post(`/api/campaigns/${cid}/entries`, { type: 'npc', title: 'Pendant coupure', visibility: 'group' })).body;
  const prive = (await julien.post(`/api/campaigns/${cid}/entries`, { type: 'note', title: 'Secret de Julien', visibility: 'private' })).body;
  const mj = (await gm.post(`/api/campaigns/${cid}/entries`, { type: 'note', title: 'Secret du MJ', visibility: 'gm' })).body;
  await pause(50);
  const s2 = await sse(url, { cookie: remy.cookie, 'last-event-id': String(vu.id) });
  const h2 = await s2.wait((e) => e.event === 'hello');
  assert.equal(h2.data.resume, 'exact');
  await pause(100);
  const ids = s2.changes().map((e) => e.data.id);
  assert.deepEqual(ids, [pendant.id], 'seulement l’avis lisible manqué, une fois');
  assert.ok(!ids.includes(prive.id) && !ids.includes(mj.id));
  assert.ok(!JSON.stringify(s2.events).includes('Secret'));
  // reprise par ?lastEventId= (le client rouvre lui-même le flux)
  s2.close();
  const s3 = await sse(`${url}?lastEventId=${vu.id}`, { cookie: gm.cookie });
  await s3.wait((e) => e.event === 'hello');
  await pause(100);
  const idsMj = s3.changes().map((e) => e.data.id);
  assert.ok(idsMj.includes(pendant.id) && idsMj.includes(mj.id) && !idsMj.includes(prive.id), 'le MJ : ce qu’il pouvait lire');
  s3.close();
});

test('SSE : une connexion 2.12 (sans numéro) garde son format ; le numéro arrive en plus', async () => {
  const { julien, remy, cid } = P;
  const s = await sse(`${srv.base}/api/campaigns/${cid}/events`, { cookie: remy.cookie });
  await s.wait((e) => e.event === 'hello');
  const e = (await julien.post(`/api/campaigns/${cid}/entries`, { type: 'quest', title: 'Format', visibility: 'group' })).body;
  const ev = await s.wait((x) => x.event === 'change' && x.data.id === e.id);
  assert.equal(ev.data.kind, 'entry'); assert.equal(ev.data.type, 'quest'); assert.equal(ev.data.action, 'created');
  assert.equal(ev.data.seq, ev.id);
  s.close();
});

// ---------------------------------------------------------------- hasard et horloge de test (QA8)
test('hasard et horloge de test : même graine, mêmes dés ; ignorés en production', async () => {
  const { installTestHooks, randomInt } = await import('../../server/lib/hasard.js');
  const { now } = await import('../../server/lib/ids.js');
  const { rand } = await import('../../shared/rules/util.js');
  const { loadConfig } = await import('../../server/config.js');
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const tirage = () => [rand(20), rand(6), randomInt(1, 21), randomInt(100)];
  try {
    installTestHooks({ testSeed: 4242 });
    const a = tirage();
    installTestHooks({ testSeed: 4242 });
    assert.deepEqual(tirage(), a, 'rejoué à l’identique');
    installTestHooks({ testSeed: 7 });
    assert.notDeepEqual(tirage(), a);
    installTestHooks({ testClock: '2031-05-01T10:00:00.000Z' });
    assert.ok(now().startsWith('2031-05-01T10:00'), now());
  } finally { installTestHooks({}); }
  assert.ok(now().startsWith(new Date().toISOString().slice(0, 13)), 'horloge réelle rendue');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gdg-hasard-'));
  try {
    const dev = loadConfig({ DATA_DIR: dir, VAPID_AUTO: '0', GRIMOIRE_TEST_GRAINE: '12', GRIMOIRE_TEST_HORLOGE: '2030-01-01T00:00:00Z' });
    assert.equal(dev.testSeed, 12); assert.equal(dev.testClock, '2030-01-01T00:00:00.000Z');
    const prod = loadConfig({ DATA_DIR: dir, VAPID_AUTO: '0', NODE_ENV: 'production', GRIMOIRE_TEST_GRAINE: '12', GRIMOIRE_TEST_HORLOGE: '2030-01-01T00:00:00Z' });
    assert.equal(prod.testSeed, null, 'aucun effet en production'); assert.equal(prod.testClock, null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------- objets projetés pour chaque destinataire (BK1.1)
/** Ouvre les flux du MJ, de Julien, de Rémy, de l'invité et d'un écran de table ; attend leurs hello. */
async function fluxDeTous() {
  const { gm, julien, remy, guest, cid } = P;
  const url = `${srv.base}/api/campaigns/${cid}/events`;
  const tok = (await gm.post(`/api/campaigns/${cid}/display-tokens`, { label: 'TV temps réel' })).body.token;
  const f = { gm: await sse(url, { cookie: gm.cookie }), julien: await sse(url, { cookie: julien.cookie }), remy: await sse(url, { cookie: remy.cookie }), guest: await sse(url, { cookie: guest.cookie }), ecran: await sse(`${srv.base}/api/display/${tok}/events`) };
  for (const s of Object.values(f)) await s.wait((e) => e.event === 'hello');
  f.fermer = () => { for (const s of Object.values(f)) if (s.close) s.close(); };
  return f;
}
const evt = (s, pred) => s.wait((e) => e.event === 'change' && pred(e.data), 1500);

test('objets projetés : une entrée publiée arrive telle que la liste la donne ; privée, jamais chez les autres ; dépubliée : gone', async () => {
  const { julien, remy, cid } = P;
  const f = await fluxDeTous();
  try {
    const e = (await julien.post(`/api/campaigns/${cid}/entries`, { type: 'npc', title: 'Brann le forgeron', body: 'Grand et calme', visibility: 'group' })).body;
    const chezRemy = await evt(f.remy, (d) => d.id === e.id);
    const liste = (await remy.get(`/api/campaigns/${cid}/entries?type=npc&full=1&limit=200`)).body.items.find((x) => x.id === e.id);
    assert.deepEqual(chezRemy.data.item, liste, 'l’objet reçu = la ligne de la liste complète pour Rémy');
    assert.equal((await evt(f.julien, (d) => d.id === e.id)).data.item.mine, true);
    assert.equal(chezRemy.data.item.mine, false, 'projeté pour chacun');
    assert.equal((await evt(f.guest, (d) => d.id === e.id)).data.item.canWrite, false, 'un invité n’écrit jamais');
    const ecran = await evt(f.ecran, (d) => d.id === e.id);
    assert.ok(ecran && ecran.data.item === undefined, 'écran de table : l’avis seul');
    // privée : ni avis ni contenu chez les autres
    const p = (await julien.post(`/api/campaigns/${cid}/entries`, { type: 'note', title: 'Carnet secret', body: 'canari-prive-xyz', visibility: 'private' })).body;
    assert.ok(await evt(f.julien, (d) => d.id === p.id));
    await pause(150);
    for (const k of ['gm', 'remy', 'guest', 'ecran']) assert.ok(!JSON.stringify(f[k].events).includes('canari-prive-xyz') && !f[k].events.some((x) => x.data?.id === p.id), `rien chez ${k}`);
    // dépubliée : qui la lisait reçoit gone, sans contenu
    await julien.post(`/api/campaigns/${cid}/entries/${e.id}/visibility`, { visibility: 'private' });
    const parti = await evt(f.remy, (d) => d.id === e.id && d.gone === true);
    assert.ok(parti, 'gone pour Rémy');
    assert.equal(parti.data.item, undefined);
  } finally { f.fermer(); }
});

test('objets projetés : personnage selon le partage, combat sans combattant caché, jet « au MJ » et plateau projeté', async () => {
  const { gm, julien, remy, cid } = P;
  const f = await fluxDeTous();
  try {
    const ch = (await julien.post(`/api/campaigns/${cid}/characters`, { name: 'Lyra', shareGroup: 'name' })).body;
    const vu = await evt(f.remy, (d) => d.kind === 'character' && d.id === ch.id);
    assert.equal(vu.data.item.access, 'name');
    assert.equal(vu.data.item.sheet, undefined, 'partage « nom seul » : pas de fiche');
    const mj = await evt(f.gm, (d) => d.kind === 'character' && d.id === ch.id);
    assert.ok(mj.data.item.sheet, 'le MJ voit la fiche (partage MJ complet)');
    assert.deepEqual(mj.data.item, (await gm.get(`/api/campaigns/${cid}/characters`)).body.items.find((x) => x.id === ch.id));
    // combat avec un combattant caché
    const fight = (await gm.post(`/api/campaigns/${cid}/combats`, { name: 'Embuscade', combatants: [{ kind: 'pc', characterId: ch.id, init: 12 }, { kind: 'npc', name: 'Ombre tapie', init: 15, hidden: true, hp: 9 }] })).body;
    const cR = await evt(f.remy, (d) => d.kind === 'combat' && d.id === fight.id);
    assert.ok(!JSON.stringify(cR.data).includes('Ombre tapie'), 'combattant caché absent chez le joueur');
    assert.deepEqual(cR.data.item, (await remy.get(`/api/campaigns/${cid}/combat`)).body.current);
    const cG = await evt(f.gm, (d) => d.kind === 'combat' && d.id === fight.id);
    assert.ok(JSON.stringify(cG.data.item).includes('Ombre tapie'));
    // une fiche qui change dans le combat en cours : le combat est annoncé avec elle
    const n = f.remy.changes().length;
    await julien.post(`/api/campaigns/${cid}/characters/${ch.id}/actions`, { action: 'damage', args: { amount: 1 } });
    assert.ok(await f.remy.wait((e, i) => e.event === 'change' && e.data.kind === 'combat' && f.remy.events.indexOf(e) >= n));
    await gm.post(`/api/campaigns/${cid}/combats/${fight.id}/ops`, { action: 'end' });
    // jet « au MJ » : ni avis ni contenu chez Rémy ni à l'écran
    const d = (await julien.post(`/api/campaigns/${cid}/dice`, { expr: '1d20', label: 'canari-jet-mj', visibility: 'gm' })).body;
    const dG = await evt(f.gm, (x) => x.kind === 'dice' && x.id === d.id);
    assert.deepEqual(dG.data.item, (await gm.get(`/api/campaigns/${cid}/dice`)).body.items.find((x) => x.id === d.id));
    await pause(150);
    for (const k of ['remy', 'guest', 'ecran']) assert.ok(!JSON.stringify(f[k].events).includes('canari-jet-mj'), `rien chez ${k}`);
    // plateau : jeton caché jamais envoyé au joueur
    const carte = (await gm.post(`/api/campaigns/${cid}/entries`, { type: 'map', title: 'Crypte', visibility: 'group', data: { width: 1000, height: 800 } })).body;
    await gm.post(`/api/campaigns/${cid}/entries/${carte.id}/board`, { op: 'add', token: { id: 'tk1', k: 'npc', name: 'canari-jeton-cache', x: 100, y: 100, hidden: true } });
    const bR = await evt(f.remy, (x) => x.kind === 'board' && x.id === carte.id);
    assert.ok(bR.data.item && !JSON.stringify(bR.data).includes('canari-jeton-cache'));
    assert.deepEqual(bR.data.item, (await remy.get(`/api/campaigns/${cid}/entries/${carte.id}/board`)).body);
    const bG = await evt(f.gm, (x) => x.kind === 'board' && x.id === carte.id);
    assert.ok(JSON.stringify(bG.data.item).includes('canari-jeton-cache'));
    assert.ok(!JSON.stringify(f.ecran.events).includes('canari-jeton-cache'));
  } finally { f.fermer(); }
});

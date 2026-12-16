// Télécommande du conteur (après la 4.3.1) : dans une campagne tenue par les joueurs, un organisateur donne au MJ hors de
// l'appli un lien d'un soir, sans compte. Il se lie au premier appareil, ne pilote que ce que la table a publié (jets
// annoncés, fiche publiée sur l'écran de table, écran noir, ambiance de la table), note chaque geste, et s'éteint :
// coupé, rendu, à la fin de la session, faute d'être ouvert à temps, quand son créateur cesse d'organiser. Jamais pour
// un joueur qui n'organise pas, un invité ni une campagne avec un MJ.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { GESTES } from '../../shared/tenue.js';
import { TLC, etatDe, nettoyerLabel } from '../../shared/telecommande.js';
import * as R from '../../shared/rules/index.js';

const PW = 'motdepasse-solide';
const C = (cid, p = '') => `/api/campaigns/${cid}${p}`;
let srv, P, orga, bea, cyr, visite, T, elwen, brom, pnj, secret, plan, tvTok;

function wav() {
  const n = 800;
  const b = Buffer.alloc(44 + n, 0x80);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  return b;
}
async function upAudio(client, cid, name = 'vent.wav') {
  const fd = new FormData();
  fd.append('file', new Blob([wav()]), name);
  const r = await fetch(`${srv.base}${C(cid, '/ambiance/files')}`, { method: 'POST', body: fd, headers: { cookie: client.cookie, 'x-grimoire': '1' } });
  return { status: r.status, body: await r.json().catch(() => null) };
}
async function join(by, cid, username, role = 'player') {
  const inv = await by.post(C(cid, '/invites'), { role });
  assert.equal(inv.status, 201, inv.text);
  const c = srv.client();
  const r = await c.post(`/api/invites/${inv.token ?? inv.body.token}/accept`, { username, password: PW, displayName: username[0].toUpperCase() + username.slice(1) });
  assert.equal(r.status, 201, r.text);
  c.user = r.body.user;
  return c;
}
const sheet = (name) => R.newSheet({ name, species: 'human', classes: [{ id: 'fighter', level: 1 }], abilities: { str: 14, dex: 12, con: 14, int: 10, wis: 12, cha: 10 } });
/** Appareil sans compte (aucun cookie). */
const anon = () => srv.client();
const tl = (token, p) => `/api/conteur/${token}/${p}`;
const tv = async () => (await anon().get(`/api/display/${tvTok}`)).body;
/** Crée une télécommande et l'ouvre sur un appareil : { token, appareil, ref, dev }. */
async function ouverte(label = '') {
  const c = await orga.post(C(T, '/telecommandes'), { label });
  assert.equal(c.status, 201, c.text);
  const dev = anon();
  const l = await dev.post(tl(c.body.token, 'lier'), {});
  assert.equal(l.status, 200, l.text);
  return { token: c.body.token, appareil: l.body.appareil, ref: c.body.ref, dev };
}
const etat = (o) => o.dev.post(tl(o.token, 'etat'), { appareil: o.appareil });
const geste = (o, body) => o.dev.post(tl(o.token, 'geste'), { appareil: o.appareil, ...body });

before(async () => {
  srv = await startServer();
  P = await party(srv); // campagne avec un MJ (noah) : rien ne change
  orga = await srv.userClient('orga');
  assert.equal((await P.gm.post(`/api/admin/campaign-rights/${orga.user.id}`, { confirm: true, maxCampaigns: 1 })).status, 200);
  const r = await orga.post('/api/campaigns/entre-joueurs', { name: 'La Compagnie du Gué', mjHors: 'Max' });
  assert.equal(r.status, 201, r.text);
  T = r.body.id;
  bea = await join(orga, T, 'bea');
  cyr = await join(orga, T, 'cyr');
  visite = await join(orga, T, 'visite', 'guest');
  elwen = (await bea.post(C(T, '/characters'), { name: 'Elwen', shareGroup: 'full', sheet: sheet('Elwen') })).body.id;
  brom = (await cyr.post(C(T, '/characters'), { name: 'Brom', shareGroup: 'name', sheet: sheet('Brom') })).body.id;
  pnj = (await bea.post(C(T, '/entries'), { type: 'npc', title: 'Aubergiste du Gué', visibility: 'group' })).body.id;
  secret = (await bea.post(C(T, '/entries'), { type: 'npc', title: 'Le traître (note de Bea)', visibility: 'private' })).body.id;
  plan = (await orga.post(C(T, '/entries'), { type: 'handout', title: 'Brouillon de l’organisateur', visibility: 'private' })).body.id;
  tvTok = (await orga.post(C(T, '/display-tokens'), { label: 'Salon' })).body.token;
  assert.ok(elwen && brom && pnj && secret && plan && tvTok);
});
after(async () => { await srv.close(); });

test('règles pures : geste des organisateurs, état d’une télécommande, nom nettoyé', () => {
  assert.equal(GESTES.telecommande, 'organisateur');
  const t = '2026-12-16T20:00:00.000Z';
  assert.equal(etatDe({ claim_until: '2026-12-16T20:10:00.000Z', expires_at: '2026-12-17T08:00:00.000Z' }, t), 'attente');
  assert.equal(etatDe({ claim_until: '2026-12-16T19:59:00.000Z', expires_at: '2026-12-17T08:00:00.000Z' }, t), 'eteinte', 'pas ouverte à temps');
  assert.equal(etatDe({ device_hash: 'x', claim_until: '2026-12-16T19:59:00.000Z', expires_at: '2026-12-17T08:00:00.000Z' }, t), 'liee');
  assert.equal(etatDe({ device_hash: 'x', claim_until: 'a', expires_at: '2026-12-16T19:00:00.000Z' }, t), 'eteinte', 'durée passée');
  assert.equal(etatDe({ device_hash: 'x', revoked_at: t, claim_until: 'a', expires_at: '2026-12-17T08:00:00.000Z' }, t), 'eteinte');
  assert.equal(nettoyerLabel('  Max\u0007 le\n conteur '), 'Max le conteur');
  assert.equal(nettoyerLabel('x'.repeat(200)).length, TLC.label);
});

test('création : organisateur seulement, campagne entre joueurs seulement', async () => {
  const no = await bea.post(C(T, '/telecommandes'), {});
  assert.equal(no.status, 403);
  assert.equal(no.body.error.message, 'Réservé aux organisateurs de la campagne.');
  assert.equal((await visite.post(C(T, '/telecommandes'), {})).status, 403);
  assert.equal((await bea.get(C(T, '/telecommandes'))).status, 403);
  assert.equal((await anon().get(C(T, '/telecommandes'))).status, 401);
  // campagne avec un MJ : la télécommande n'a pas de sens (le MJ a son compte)
  const gm = await P.gm.post(C(P.cid, '/telecommandes'), {});
  assert.equal(gm.status, 403);
  assert.equal(gm.body.error.message, 'La télécommande du conteur sert aux campagnes tenues par les joueurs.');
  assert.equal((await P.julien.post(C(P.cid, '/telecommandes'), {})).status, 403);
  const c = await orga.post(C(T, '/telecommandes'), {});
  assert.equal(c.status, 201, c.text);
  assert.match(c.body.url, /#\/conteur\/[A-Za-z0-9_-]{20,}$/);
  assert.equal(c.body.label, 'Max', 'par défaut : le MJ nommé de la campagne');
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM table_remotes WHERE token_hash = ?').get(c.body.token).n, 0, 'seul le hachage est gardé');
  const l = await orga.get(C(T, '/telecommandes'));
  assert.equal(l.status, 200);
  const it = l.body.items.find((x) => x.ref === c.body.ref);
  assert.equal(it.etat, 'attente');
  assert.equal(it.createdByName, 'Orga');
  assert.deepEqual(it.journal.map((j) => j.action), ['creee']);
  assert.equal(JSON.stringify(l.body).includes(c.body.token), false, 'le lien n’est donné qu’une fois');
  assert.equal((await orga.del(C(T, `/telecommandes/${c.body.ref}`))).status, 200);
});

test('lien lié au premier appareil ; un autre appareil est refusé ; jeton inconnu : 404', async () => {
  const c = (await orga.post(C(T, '/telecommandes'), { label: 'Max le mardi' })).body;
  const tel = anon();
  assert.equal((await tel.post(tl(c.token, 'etat'), {})).status, 404, 'pas encore ouverte : rien à lire');
  const l = await tel.post(tl(c.token, 'lier'), {});
  assert.equal(l.status, 200, l.text);
  assert.ok(l.body.appareil.length >= 24);
  assert.equal(l.body.deja, false);
  // le même appareil qui rouvre le lien
  const again = await tel.post(tl(c.token, 'lier'), { appareil: l.body.appareil });
  assert.deepEqual([again.status, again.body.deja], [200, true]);
  // un autre appareil (photo du QR code) : refusé
  const vole = await anon().post(tl(c.token, 'lier'), {});
  assert.equal(vole.status, 409);
  assert.equal(vole.body.error.code, 'remote_taken');
  assert.equal((await anon().post(tl(c.token, 'etat'), { appareil: 'x'.repeat(32) })).status, 409);
  assert.equal((await anon().post(tl(c.token, 'etat'), {})).status, 409);
  assert.equal((await anon().post(tl('A'.repeat(32), 'etat'), { appareil: l.body.appareil })).status, 404);
  assert.equal((await anon().post(tl('court', 'lier'), {})).status, 404);
  const e = await tel.post(tl(c.token, 'etat'), { appareil: l.body.appareil });
  assert.equal(e.status, 200, e.text);
  assert.equal(e.body.conteur, 'Max le mardi');
  assert.equal((await orga.del(C(T, `/telecommandes/${c.ref}`))).status, 200);
  assert.equal((await tel.post(tl(c.token, 'etat'), { appareil: l.body.appareil })).status, 404, 'coupée : éteinte tout de suite');
});

test('ce que lit la télécommande : seulement ce que voit le groupe', async () => {
  const o = await ouverte();
  const e = (await etat(o)).body;
  assert.equal(e.campagne.nom, 'La Compagnie du Gué');
  assert.equal(e.conteur, 'Max');
  assert.deepEqual(e.montrables.map((x) => x.title), ['Aubergiste du Gué'], 'ni la note privée de Bea ni le brouillon de l’organisateur');
  assert.deepEqual(e.personnages.map((x) => x.name), ['Brom', 'Elwen']);
  assert.equal(e.ambiance, null, 'ambiance sonore éteinte (préréglage « Entre joueurs »)');
  assert.deepEqual(e.ambiances, []);
  assert.equal(e.jet, null);
  assert.equal(e.tele, null);
  assert.deepEqual(e.journal.map((j) => j.action), ['liee', 'creee']);
  const txt = JSON.stringify(e);
  for (const mot of ['traître', 'Brouillon', orga.user.id, bea.user.id, 'secret']) assert.equal(txt.includes(mot), false, mot);
  // aucune autre route de l'API ne s'ouvre avec le jeton ou le secret d'appareil
  assert.equal((await o.dev.get(C(T))).status, 401);
  assert.equal((await o.dev.get(`/api/display/${o.token}`)).status, 404);
  await orga.del(C(T, `/telecommandes/${o.ref}`));
});

test('gestes : jet annoncé, fiche publiée à l’écran, écran noir ; journal pour les organisateurs', async () => {
  const o = await ouverte();
  // jet annoncé à tous les présents, DD 15, montré à tous
  const j = await geste(o, { action: 'jet', check: { type: 'skill', id: 'perception' }, dc: 15 });
  assert.equal(j.status, 200, j.text);
  assert.equal(j.body.jet.dc, 15);
  assert.equal(j.body.jet.asked, 2);
  assert.equal(j.body.jet.answered, 0);
  const rq = (await orga.get(C(T, '/roll-requests'))).body.items[0];
  assert.equal(rq.annonce, true);
  assert.equal(rq.secret, false);
  assert.equal(rq.dc, 15);
  assert.equal((await tv()).jets.dc, 15, 'l’écran de table compte les réussites');
  // à un seul personnage, avec avantage ; un personnage inconnu : refusé
  assert.equal((await geste(o, { action: 'jet', check: { type: 'save', id: 'dex' }, cible: brom, mode: 'adv' })).status, 200);
  assert.equal((await geste(o, { action: 'jet', check: { type: 'save', id: 'dex' }, cible: 'inconnu12345' })).status, 400);
  assert.equal((await geste(o, { action: 'jet', check: { type: 'skill', id: 'cuisine' } })).status, 400);
  assert.equal((await geste(o, { action: 'jet', check: { type: 'skill', id: 'stealth' }, dc: 99 })).status, 400);
  const clos = await geste(o, { action: 'clore', id: rq.id });
  assert.equal(clos.status, 200, clos.text);
  // fiche publiée montrée en grand ; une fiche privée (même lisible par l'organisateur) : introuvable
  const m = await geste(o, { action: 'montrer', entryId: pnj });
  assert.equal(m.status, 200, m.text);
  assert.equal(m.body.tele.title, 'Aubergiste du Gué');
  assert.equal((await tv()).revealed?.title, 'Aubergiste du Gué');
  assert.equal((await geste(o, { action: 'montrer', entryId: plan })).status, 404);
  assert.equal((await geste(o, { action: 'montrer', entryId: secret })).status, 404);
  assert.equal((await geste(o, { action: 'noir', on: true })).body.noir, true);
  assert.equal((await geste(o, { action: 'noir', on: false })).body.noir, false);
  assert.equal((await geste(o, { action: 'retirer' })).body.tele, null);
  assert.equal((await geste(o, { action: 'voler' })).status, 400);
  // sans le secret d'appareil : rien
  assert.equal((await anon().post(tl(o.token, 'geste'), { action: 'noir' })).status, 409);
  // journal : sur la télécommande et pour les organisateurs ; jamais pour un autre joueur
  const jr = (await etat(o)).body.journal.map((x) => x.action);
  assert.deepEqual(jr.slice(0, 7), ['retirer', 'noir', 'noir', 'montrer', 'clore', 'jet', 'jet']);
  const lo = (await orga.get(C(T, '/telecommandes'))).body.items.find((x) => x.ref === o.ref);
  assert.equal(lo.etat, 'liee');
  assert.ok(lo.journal.some((x) => x.action === 'montrer' && x.titre === 'Aubergiste du Gué'));
  assert.ok(lo.journal.some((x) => x.action === 'jet' && x.dc === 15 && x.term?.en === 'Perception'));
  const aud = JSON.parse(srv.ctx.db.prepare("SELECT audience FROM rt_events WHERE campaign_id = ? AND kind = 'conteur' ORDER BY seq DESC LIMIT 1").get(T).audience);
  assert.deepEqual(aud, [orga.user.id], 'avis du journal : les organisateurs seulement');
  await orga.del(C(T, `/telecommandes/${o.ref}`));
});

test('ambiance de la table seulement, module allumé', async () => {
  const o = await ouverte();
  assert.equal((await geste(o, { action: 'silence' })).status, 403, 'module éteint');
  assert.equal((await orga.patch(C(T), { settings: { modules: { off: [] } } })).status, 200);
  const f = await upAudio(orga, T);
  assert.equal(f.status, 201);
  const a = (await orga.post(C(T, '/ambiance/items'), { name: 'Vent du col', tracks: [{ asset: f.body.id, role: 'bed' }] })).body.id;
  const e = (await etat(o)).body;
  assert.deepEqual(e.ambiances.map((x) => x.title), ['Vent du col']);
  const p = await geste(o, { action: 'ambiance', ambianceId: a });
  assert.equal(p.status, 200, p.text);
  assert.equal(p.body.ambiance.current.title, 'Vent du col');
  assert.equal((await orga.get(C(T, '/ambiance/live'))).body.current.id, a);
  assert.equal((await geste(o, { action: 'ambiance', ambianceId: pnj })).status, 404);
  assert.equal((await geste(o, { action: 'silence' })).body.ambiance.current, null);
  await orga.del(C(T, `/telecommandes/${o.ref}`));
});

test('QR code sur l’écran de table jusqu’à l’ouverture ; trois télécommandes en service au plus', async () => {
  const c = (await orga.post(C(T, '/telecommandes'), { ecran: true })).body;
  assert.equal(c.ecran, true);
  const s1 = await tv();
  assert.equal(s1.conteur.url, c.url);
  assert.equal(s1.conteur.label, 'Max');
  // aperçu de la régie (écran de l'organisateur) : jamais le lien en clair
  const pv = (await orga.get(C(T, '/regie/apercu'))).body.state;
  assert.equal(pv.conteur.url, '');
  assert.equal((await bea.put(C(T, '/telecommandes/ecran'), { token: c.token })).status, 403);
  assert.equal((await orga.del(C(T, '/telecommandes/ecran'))).status, 200);
  assert.equal((await tv()).conteur, null);
  assert.equal((await orga.put(C(T, '/telecommandes/ecran'), { token: c.token })).body.shown, true);
  assert.equal((await tv()).conteur.url, c.url);
  const dev = anon();
  assert.equal((await dev.post(tl(c.token, 'lier'), {})).status, 200);
  assert.equal((await tv()).conteur, null, 'ouverte : le QR code quitte l’écran');
  assert.equal((await orga.put(C(T, '/telecommandes/ecran'), { token: c.token })).status, 404, 'déjà ouverte : plus de QR code');
  const b = (await orga.post(C(T, '/telecommandes'), {})).body;
  const d = (await orga.post(C(T, '/telecommandes'), {})).body;
  const trop = await orga.post(C(T, '/telecommandes'), {});
  assert.equal(trop.status, 403);
  assert.equal(trop.body.error.message, 'Trop de télécommandes en service : coupe d’abord une ancienne.');
  for (const x of [c, b, d]) assert.equal((await orga.del(C(T, `/telecommandes/${x.ref}`))).status, 200);
  assert.equal((await orga.del(C(T, `/telecommandes/${c.ref}`))).status, 404, 'déjà coupée');
});

test('fins : rendue, pas ouverte à temps, fin de la session, durée, créateur qui n’organise plus', async () => {
  // rendue par le conteur
  const r1 = await ouverte();
  assert.equal((await r1.dev.post(tl(r1.token, 'rendre'), { appareil: r1.appareil })).status, 200);
  assert.equal((await etat(r1)).status, 404);
  let it = (await orga.get(C(T, '/telecommandes'))).body.items.find((x) => x.ref === r1.ref);
  assert.deepEqual([it.etat, it.raison], ['eteinte', 'rendue']);
  // pas ouverte dans les 15 minutes
  const c2 = (await orga.post(C(T, '/telecommandes'), {})).body;
  srv.ctx.db.prepare("UPDATE table_remotes SET claim_until = '2000-01-01T00:00:00.000Z' WHERE substr(token_hash, 1, 12) = ?").run(c2.ref);
  assert.equal((await anon().post(tl(c2.token, 'lier'), {})).status, 404);
  it = (await orga.get(C(T, '/telecommandes'))).body.items.find((x) => x.ref === c2.ref);
  assert.equal(it.raison, 'nonOuverte');
  // fin de la session en cours : la télécommande s'éteint avec elle
  const ses = await orga.post(C(T, '/sessions'), { title: 'Le col d’Ostencroc' });
  assert.equal(ses.status, 201, ses.text);
  const r3 = await ouverte();
  const e3 = (await etat(r3)).body;
  assert.equal(e3.session.title, 'Le col d’Ostencroc');
  assert.equal(e3.sessionLiee, true);
  assert.equal((await orga.post(C(T, `/sessions/${ses.body.id}/end`), {})).status, 200);
  assert.equal((await etat(r3)).status, 404);
  it = (await orga.get(C(T, '/telecommandes'))).body.items.find((x) => x.ref === r3.ref);
  assert.equal(it.raison, 'session');
  // durée passée (12 h)
  const r4 = await ouverte();
  srv.ctx.db.prepare("UPDATE table_remotes SET expires_at = '2000-01-01T00:00:00.000Z' WHERE substr(token_hash, 1, 12) = ?").run(r4.ref);
  assert.equal((await geste(r4, { action: 'noir' })).status, 404);
  // créateur qui n'organise plus : sa télécommande s'éteint (Bea devient organisatrice, Orga se retire)
  const r5 = await ouverte();
  assert.equal((await orga.patch(C(T, '/organisateurs'), { ajouter: bea.user.id })).status, 200);
  assert.equal((await bea.patch(C(T, '/organisateurs'), { retirer: orga.user.id })).status, 200);
  assert.equal((await etat(r5)).status, 404);
  it = (await bea.get(C(T, '/telecommandes'))).body.items.find((x) => x.ref === r5.ref);
  assert.equal(it.raison, 'organisateur');
  assert.equal((await bea.patch(C(T, '/organisateurs'), { ajouter: orga.user.id })).status, 200);
});

test('au plus 30 gestes par minute', async () => {
  const o = await ouverte();
  let last = null;
  for (let i = 0; i < TLC.gestesMin + 1; i++) last = await geste(o, { action: 'noir', on: i % 2 === 0 });
  assert.equal(last.status, 429);
  assert.equal(last.body.error.code, 'rate_limited');
  await orga.del(C(T, `/telecommandes/${o.ref}`));
});

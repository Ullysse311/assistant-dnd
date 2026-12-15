// 4.3 (table-joueurs-complete) : la table de jeu entre joueurs. Dans une campagne tenue par les joueurs, les organisateurs
// mènent l'écran de table, annoncent les jets, pilotent la régie, l'ambiance et la musique ; jamais rien que le groupe ne
// voie déjà, jamais un invité ni un joueur qui n'organise pas ; leur écran s'éteint quand ils cessent d'organiser ou que
// la campagne repasse en mode normal. Rien ne change pour une campagne avec un MJ. Le connecteur suit les mêmes droits.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { connectAs, mcpClient, textOf } from './mcp-helpers.js';
import { GESTES } from '../../shared/tenue.js';
import { audienceCommeMj } from '../../server/lib/perms.js';
import { render } from '../../server/services/notifications.js';
import * as R from '../../shared/rules/index.js';

const PW = 'motdepasse-solide';
const C = (cid, p = '') => `/api/campaigns/${cid}${p}`;
let srv, P, orga, bea, cyr, visite, T, elwen, brom, ivo;

/** WAV PCM 8 bits, mono, 8 kHz, 100 ms de silence (fichier audio reconnu par ses premiers octets). */
function wav() {
  const n = 800;
  const b = Buffer.alloc(44 + n, 0x80);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  return b;
}
async function upAudio(client, cid, name = 'pluie.wav') {
  const fd = new FormData();
  fd.append('file', new Blob([wav()]), name);
  const r = await fetch(`${srv.base}${C(cid, '/ambiance/files')}`, { method: 'POST', body: fd, headers: { cookie: client.cookie, 'x-grimoire': '1' } });
  let body = null; try { body = await r.json(); } catch { /* */ }
  return { status: r.status, body };
}
/** Un nouveau compte rejoint la campagne par une invitation de `by`. */
async function join(by, cid, username, role = 'player') {
  const inv = await by.post(C(cid, '/invites'), { role });
  assert.equal(inv.status, 201, inv.text);
  const c = srv.client();
  const r = await c.post(`/api/invites/${inv.body.token}/accept`, { username, password: PW, displayName: username[0].toUpperCase() + username.slice(1) });
  assert.equal(r.status, 201, r.text);
  c.user = r.body.user;
  return c;
}
/** Audience enregistrée du dernier avis temps réel de ce genre (journal de reprise du hub). */
const audience = (cid, kind) => JSON.parse(srv.ctx.db.prepare('SELECT audience FROM rt_events WHERE campaign_id = ? AND kind = ? ORDER BY seq DESC LIMIT 1').get(cid, kind)?.audience || 'null');
const sheet = (name, wis = 12) => R.newSheet({ name, species: 'human', classes: [{ id: 'fighter', level: 1 }], abilities: { str: 14, dex: 12, con: 14, int: 10, wis, cha: 10 } });
const tv = async (token) => srv.client().get(`/api/display/${token}`);

before(async () => {
  srv = await startServer();
  P = await party(srv); // campagne normale : MJ noah (administrateur), julien, remy, un invité
  orga = await srv.userClient('orga');
  assert.equal((await P.gm.post(`/api/admin/campaign-rights/${orga.user.id}`, { confirm: true, maxCampaigns: 1 })).status, 200);
  const r = await orga.post('/api/campaigns/entre-joueurs', { name: 'La Compagnie du Gué', mjHors: 'Max' });
  assert.equal(r.status, 201, r.text);
  T = r.body.id;
  bea = await join(orga, T, 'bea');
  cyr = await join(orga, T, 'cyr');
  visite = await join(orga, T, 'visite', 'guest');
  elwen = (await bea.post(C(T, '/characters'), { name: 'Elwen', shareGroup: 'full', sheet: sheet('Elwen', 14) })).body.id;
  brom = (await cyr.post(C(T, '/characters'), { name: 'Brom', shareGroup: 'name', sheet: sheet('Brom', 8) })).body.id;
  ivo = (await orga.post(C(T, '/characters'), { name: 'Ivo', shareGroup: 'full', sheet: sheet('Ivo') })).body.id;
  assert.ok(elwen && brom && ivo);
});
after(async () => { await srv.close(); });

test('règle : les gestes de la table sont aux organisateurs ; audience temps réel sans invité ni écran', () => {
  for (const g of ['ecran', 'jets', 'regie', 'son']) assert.equal(GESTES[g], 'organisateur', g);
  const qui = (cid, geste) => {
    const aud = audienceCommeMj(srv.ctx, cid, geste);
    return (user, role) => aud({ userId: user.id, campaignId: cid, role, isGm: role === 'gm' });
  };
  const t = qui(T, 'jets');
  assert.equal(t(orga.user, 'player'), true, 'organisateur');
  assert.equal(t(bea.user, 'player'), false, 'joueur qui n’organise pas');
  assert.equal(t(visite.user, 'guest'), false, 'invité');
  assert.equal(audienceCommeMj(srv.ctx, T, 'jets')({ userId: '@display', campaignId: T, role: 'guest', isGm: false, display: true }), false, 'écran de table');
  // campagne avec un MJ : rien ne change (les MJ seulement)
  const n = qui(P.cid, 'jets');
  assert.equal(n(P.gm.user, 'gm'), true);
  assert.equal(n(P.julien.user, 'player'), false);
});

let tokOrga;
test('écran de table lancé par un organisateur : liens, aperçu et invitation ; jamais un joueur qui n’organise pas', async () => {
  const no = await bea.post(C(T, '/display-tokens'), { label: 'TV de Bea' });
  assert.equal(no.status, 403);
  assert.equal(no.body.error.message, 'Réservé aux organisateurs de la campagne.');
  assert.equal((await visite.post(C(T, '/display-tokens'), { label: 'x' })).status, 403);
  assert.equal((await bea.get(C(T, '/display-tokens'))).status, 403);
  const t = await orga.post(C(T, '/display-tokens'), { label: 'Salon' });
  assert.equal(t.status, 201, t.text);
  tokOrga = t.body.token;
  const l = await orga.get(C(T, '/display-tokens'));
  assert.deepEqual(l.body.items.map((x) => [x.label, x.createdByName]), [['Salon', 'Orga']]);
  const st = await tv(tokOrga);
  assert.equal(st.status, 200, st.text);
  assert.equal(st.body.scene, null);
  assert.equal(st.body.jets, null, 'aucun jet annoncé');
  // aperçu de la régie (mêmes filtres que l'écran) : organisateur oui, joueur non
  assert.equal((await orga.get(C(T, '/regie/apercu'))).status, 200);
  assert.equal((await bea.get(C(T, '/regie/apercu'))).status, 403);
  // invitation montrée en QR code (l'organisateur invite déjà) ; un joueur ne la montre pas
  const inv = (await orga.post(C(T, '/invites'), { role: 'player' })).body;
  assert.equal((await bea.put(C(T, '/display/invite'), { token: inv.token })).status, 403);
  const shown = await orga.put(C(T, '/display/invite'), { token: inv.token });
  assert.equal(shown.status, 200, shown.text);
  assert.match((await tv(tokOrga)).body.invite.url, /#\/invite\//);
  assert.deepEqual(audience(T, 'tv').sort(), ['@display', orga.user.id].sort(), 'avis : écran et organisateur, jamais un autre joueur ni un invité');
  assert.equal((await orga.del(C(T, '/display/invite'))).status, 200);
  // campagne avec un MJ : inchangé (message du MJ)
  const n = await P.julien.post(C(P.cid, '/display-tokens'), { label: 'x' });
  assert.equal(n.status, 403);
  assert.equal(n.body.error.message, 'Réservé au MJ.');
});

test('régie d’un organisateur : fiche publiée montrée en grand, jamais une page non publiée ni la scène d’un plan', async () => {
  assert.equal((await bea.get(C(T, '/regie'))).status, 403);
  assert.equal((await visite.post(C(T, '/regie'), { action: 'black', on: true })).status, 403);
  const pnj = (await bea.post(C(T, '/entries'), { type: 'npc', title: 'Aubergiste du Gué', visibility: 'group' })).body;
  const gmNote = (await bea.post(C(T, '/entries'), { type: 'npc', title: 'Le traître (pour le MJ)', visibility: 'gm' })).body;
  const brouillon = (await orga.post(C(T, '/entries'), { type: 'place', title: 'Brouillon d’Orga', visibility: 'private' })).body;
  const v = await orga.get(C(T, '/regie'));
  assert.equal(v.status, 200, v.text);
  assert.equal(v.body.scene, null, 'rien d’un plan de session');
  assert.equal((await orga.post(C(T, '/regie'), { action: 'show', entryId: gmNote.id })).status, 404, 'page « au MJ » d’un autre : introuvable');
  const np = await orga.post(C(T, '/regie'), { action: 'show', entryId: brouillon.id });
  assert.equal(np.status, 409);
  assert.equal(np.body.error.code, 'not_published');
  assert.equal((await orga.post(C(T, '/regie'), { action: 'scene' })).status, 403, 'scène illustrée : plan du MJ');
  const sh = await orga.post(C(T, '/regie'), { action: 'show', entryId: pnj.id });
  assert.equal(sh.status, 200, sh.text);
  assert.equal(sh.body.show.ref.title, 'Aubergiste du Gué');
  assert.deepEqual(audience(T, 'tv').sort(), ['@display', orga.user.id].sort());
  const st = (await tv(tokOrga)).body;
  assert.equal(st.revealed.title, 'Aubergiste du Gué');
  assert.ok(!JSON.stringify(st).includes('traître'), 'rien de réservé au MJ sur l’écran');
  // le PNJ qui parle (nom saisi), le minuteur, l'écran noir
  assert.equal((await orga.post(C(T, '/regie'), { action: 'npc', name: 'Une voix', line: 'Qui va là ?' })).status, 200);
  assert.equal((await tv(tokOrga)).body.regie.npc.line, 'Qui va là ?');
  assert.equal((await orga.post(C(T, '/regie'), { action: 'quiet' })).status, 200);
  assert.equal((await orga.post(C(T, '/regie'), { action: 'hide' })).status, 200);
});

let req1;
test('jets annoncés : DD connu de tous, jamais secret, chacun lance, l’écran compte les réussites', async () => {
  for (const c of [bea, visite]) {
    const r = await c.post(C(T, '/roll-requests'), { check: { type: 'skill', id: 'perception' }, dc: 12 });
    assert.equal(r.status, 403);
  }
  const sent = [];
  const pub = srv.ctx.hub.publish.bind(srv.ctx.hub);
  srv.ctx.hub.publish = (cid, payload, allow) => { if (payload?.notification?.kind === 'roll_request') sent.push(payload.notification.payload); return pub(cid, payload, allow); };
  const r = await orga.post(C(T, '/roll-requests'), { check: { type: 'skill', id: 'perception' }, dc: 12, showDc: false, secret: true, targets: [elwen, brom, ivo], note: 'Des pas' });
  srv.ctx.hub.publish = pub;
  assert.equal(r.status, 201, r.text);
  req1 = r.body;
  assert.equal(req1.showDc, true, 'DD montré à tous');
  assert.equal(req1.secret, false, 'pas de secret entre joueurs');
  assert.equal(req1.dc, 12);
  assert.equal(req1.annonce, true);
  assert.deepEqual(req1.targets.map((x) => [x.name, x.mine]).sort(), [['Brom', false], ['Elwen', false], ['Ivo', true]]);
  assert.deepEqual(audience(T, 'rollreq').sort(), ['@display', bea.user.id, cyr.user.id, orga.user.id].sort(), 'visés, organisateur et écran ; jamais l’invité');
  // l'avis (temps réel et push) dit qui annonce, jamais « le MJ » ; l'organisateur n'est pas prévenu de son propre jet
  assert.equal(sent.length, 2);
  assert.ok(sent.every((p) => p.by === 'Orga' && p.dc === 12));
  assert.equal(render('roll_request', sent[0], 'fr').title, 'Orga annonce un jet');
  assert.equal(render('roll_request', sent[0], 'en').title, 'Orga calls for a roll');
  assert.equal(render('roll_request', { name: 'X' }, 'fr').title, 'Le MJ demande un jet', 'campagne avec un MJ : inchangé');
  // un joueur visé voit le DD
  const lb = (await bea.get(C(T, '/roll-requests'))).body.items;
  assert.deepEqual([lb.length, lb[0].dc, lb[0].showDc, lb[0].annonce], [1, 12, true, true]);
  assert.deepEqual((await visite.get(C(T, '/roll-requests'))).body.items, []);
  // chacun lance depuis sa fiche (le serveur calcule d'après la fiche) ; personne ne lance pour un autre
  assert.equal((await orga.post(C(T, '/dice'), { expr: '1d20', requestId: req1.id, characterId: elwen, given: [15] })).status, 403);
  const a1 = await bea.post(C(T, '/dice'), { expr: '1d20', requestId: req1.id, characterId: elwen, given: [15] });
  assert.equal(a1.status, 201, a1.text);
  assert.equal(a1.body.visibility, 'group', 'jet public');
  const a2 = await cyr.post(C(T, '/dice'), { expr: '1d20', requestId: req1.id, characterId: brom, given: [2] });
  assert.equal(a2.status, 201, a2.text);
  const a3 = await orga.post(C(T, '/dice'), { expr: '1d20', requestId: req1.id, characterId: ivo, given: [18] });
  assert.equal(a3.status, 201, a3.text);
  // l'écran de table : « 2 sur 3 ont réussi », sans nom ni total
  const st = (await tv(tokOrga)).body;
  assert.deepEqual({ asked: st.jets.asked, answered: st.jets.answered, success: st.jets.success, failure: st.jets.failure, dc: st.jets.dc, open: st.jets.open }, { asked: 3, answered: 3, success: 2, failure: 1, dc: 12, open: true });
  assert.equal(st.jets.term.en, 'Perception');
  assert.ok(!JSON.stringify(st.jets).includes('Elwen') && !JSON.stringify(st.jets).includes(bea.user.id), 'des comptes seulement');
  // l'organisateur suit tout (des jets publics) ; un joueur qui n'organise pas ne voit que les siens
  const lo = (await orga.get(C(T, '/roll-requests'))).body.items[0];
  assert.deepEqual([lo.answers.length, lo.answers.filter((x) => x.success).length], [3, 2]);
  const lb2 = (await bea.get(C(T, '/roll-requests'))).body.items;
  assert.deepEqual(lb2[0].targets.map((x) => x.name), ['Elwen'], 'Bea : son personnage seulement');
  assert.deepEqual(lb2[0].answers.map((x) => x.success), [true]);
  // clôture : organisateur oui, joueur non ; l'écran garde le résultat quelques minutes
  assert.equal((await bea.post(C(T, `/roll-requests/${req1.id}/close`))).status, 403);
  const cl = await orga.post(C(T, `/roll-requests/${req1.id}/close`));
  assert.equal(cl.status, 200, cl.text);
  assert.equal((await tv(tokOrga)).body.jets.open, false);
  // sans DD : « ont lancé », pas de réussite
  const r2 = (await orga.post(C(T, '/roll-requests'), { check: { type: 'save', id: 'dex' }, targets: [elwen] })).body;
  assert.equal(r2.dc, null);
  const j2 = (await tv(tokOrga)).body.jets;
  assert.deepEqual([j2.id, j2.dc, j2.success, j2.asked], [r2.id, null, null, 1]);
  await orga.post(C(T, `/roll-requests/${r2.id}/close`));
});

test('campagne avec un MJ : rien ne change (demande secrète, DD caché, rien sur l’écran)', async () => {
  const tok = (await P.gm.post(C(P.cid, '/display-tokens'), { label: 'TV' })).body.token;
  const tobin = (await P.julien.post(C(P.cid, '/characters'), { name: 'Tobin', shareGroup: 'full', sheet: sheet('Tobin') })).body.id;
  const r = await P.gm.post(C(P.cid, '/roll-requests'), { check: { type: 'skill', id: 'stealth' }, dc: 14, showDc: false, targets: [tobin] });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.showDc, false);
  assert.equal(r.body.annonce, undefined);
  assert.equal((await P.julien.get(C(P.cid, '/roll-requests'))).body.items[0].dc, null, 'DD caché au joueur');
  assert.equal((await tv(tok)).body.jets, null, 'aucun compte à l’écran d’une campagne avec un MJ');
  assert.ok(!audience(P.cid, 'rollreq').includes('@display'));
  assert.equal((await P.julien.post(C(P.cid, `/roll-requests/${r.body.id}/close`))).status, 403);
  await P.gm.post(C(P.cid, `/roll-requests/${r.body.id}/close`));
});

let ambTable, fileTable;
test('son de la table : fichiers et ambiances publiés au groupe, YouTube à l’écran ; jamais un joueur ni un invité', async () => {
  // préréglage « Entre joueurs » : l'ambiance sonore est éteinte ; l'organisateur la rallume (geste modules)
  assert.equal((await orga.get(C(T, '/ambiance'))).body.error.code, 'module_off');
  const mod = await orga.patch(C(T), { settings: { modules: { off: [] } } });
  assert.equal(mod.status, 200, mod.text);
  assert.equal((await bea.get(C(T, '/ambiance'))).status, 403);
  assert.equal((await upAudio(bea, T)).status, 403);
  assert.equal((await upAudio(visite, T)).status, 403);
  const f = await upAudio(orga, T, 'pluie.wav');
  assert.equal(f.status, 201, JSON.stringify(f.body));
  fileTable = f.body.id;
  assert.equal(srv.ctx.db.prepare('SELECT visibility FROM assets WHERE id = ?').get(fileTable).visibility, 'group', 'fichier de la table');
  assert.equal((await visite.get(C(T, `/assets/${fileTable}`))).status, 200, 'rien de réservé au MJ : tout membre peut l’entendre');
  const a = await orga.post(C(T, '/ambiance/items'), { name: 'Pluie sur le Gué', tracks: [{ asset: fileTable, role: 'bed' }], trigger: 'combat' });
  assert.equal(a.status, 201, a.text);
  ambTable = a.body.id;
  assert.equal(srv.ctx.db.prepare('SELECT visibility FROM entries WHERE id = ?').get(ambTable).visibility, 'group');
  // le type reste hors des lectures ordinaires (perms.GM_ONLY_TYPES) : seul le service la montre
  assert.equal((await bea.get(C(T, `/entries/${ambTable}`))).status, 404);
  const play = await orga.post(C(T, '/ambiance/live'), { action: 'play', ambianceId: ambTable });
  assert.equal(play.status, 200, play.text);
  assert.equal(play.body.current.name, 'Pluie sur le Gué');
  assert.deepEqual(audience(T, 'ambiance').sort(), ['@display', orga.user.id].sort());
  const audio = (await srv.client().get(`/api/display/${tokOrga}/audio`)).body;
  assert.equal(audio.bed.tracks.length, 1);
  assert.equal((await srv.client().get(audio.bed.tracks[0].src)).status, 200, 'l’écran joue le fichier de la table');
  assert.equal((await orga.post(C(T, '/ambiance/live'), { action: 'stop' })).status, 200);
  // YouTube sur l'écran : organisateur oui, joueur non
  assert.equal((await bea.post(C(T, '/musique/youtube'), { action: 'show', url: 'https://youtu.be/dQw4w9WgXcQ' })).status, 403);
  const yt = await orga.post(C(T, '/musique/youtube'), { action: 'show', url: 'https://youtu.be/dQw4w9WgXcQ', corner: 'br' });
  assert.equal(yt.status, 200, yt.text);
  assert.equal((await srv.client().get(`/api/display/${tokOrga}/musique`)).body.youtube.video, 'dQw4w9WgXcQ');
  assert.deepEqual(audience(T, 'musique').sort(), ['@display', orga.user.id].sort());
  assert.equal((await orga.get(C(T, '/musique'))).status, 200);
  assert.equal((await orga.post(C(T, '/musique/youtube'), { action: 'hide' })).status, 200);
  // la régie lance l'ambiance de la table depuis sa file
  const q = await orga.post(C(T, '/regie'), { action: 'queue', op: 'add', item: { kind: 'ambiance', ref: ambTable } });
  assert.equal(q.status, 200, q.text);
  assert.equal(q.body.queue[0].ref.title, 'Pluie sur le Gué');
  assert.equal((await orga.post(C(T, '/regie'), { action: 'next' })).status, 200);
  assert.equal((await orga.get(C(T, '/ambiance/live'))).body.current.id, ambTable);
  await orga.post(C(T, '/ambiance/live'), { action: 'cut' });
});

test('connecteur : mêmes droits (jets annoncés, ambiance de la table ; plan de session refusé)', async () => {
  const M = {};
  for (const u of ['orga', 'bea']) M[u] = await mcpClient(srv.base, (await connectAs(srv, u)).tokens.access_token);
  const call = (who, name, args = {}) => M[who].callTool({ name, arguments: { campaign: T, ...args } });
  const rq = await call('orga', 'request_roll', { check: 'skill', check_id: 'athletics', characters: ['Elwen'], dc: 10, show_dc: false, secret: true });
  assert.ok(!rq.isError, textOf(rq));
  assert.equal(rq.structuredContent.request.showDc, true);
  assert.equal(rq.structuredContent.request.secret, false);
  const no = await call('bea', 'request_roll', { check: 'skill', check_id: 'athletics' });
  assert.equal(no.isError, true);
  assert.match(textOf(no), /organisateurs/);
  const ls = await call('orga', 'list_roll_requests');
  assert.ok(!ls.isError, textOf(ls));
  assert.match(textOf(ls), /Elwen/);
  assert.ok(!/roll_dice/.test(textOf(ls)), 'pas d’invitation à lancer pour le personnage d’un autre');
  const cl = await call('orga', 'close_roll_request', { request_id: rq.structuredContent.request.id });
  assert.ok(!cl.isError, textOf(cl));
  assert.equal((await call('bea', 'close_roll_request', { request_id: rq.structuredContent.request.id })).isError, true);
  const amb = await call('orga', 'set_ambiance', { action: 'list' });
  assert.ok(!amb.isError, textOf(amb));
  assert.deepEqual(amb.structuredContent.items.map((x) => x.name), ['Pluie sur le Gué']);
  assert.equal((await call('bea', 'set_ambiance', { action: 'list' })).isError, true);
  assert.equal((await call('orga', 'list_scenes')).isError, true, 'plan de session : réservé au MJ');
  for (const m of Object.values(M)) await m.close();
});

test('l’écran d’un organisateur s’éteint quand il cesse d’organiser (retiré, devenu invité)', async () => {
  assert.equal((await orga.patch(C(T, '/organisateurs'), { ajouter: bea.user.id })).status, 200);
  const tb = (await bea.post(C(T, '/display-tokens'), { label: 'TV de Bea' })).body;
  assert.equal((await tv(tb.token)).status, 200);
  assert.equal((await orga.patch(C(T, '/organisateurs'), { retirer: bea.user.id })).status, 200);
  assert.ok(srv.ctx.db.prepare('SELECT revoked_at FROM display_tokens WHERE substr(token_hash, 1, 12) = ?').get(tb.ref).revoked_at, 'révoqué tout de suite');
  assert.equal((await tv(tb.token)).status, 404);
  assert.equal((await orga.patch(C(T, '/organisateurs'), { ajouter: bea.user.id })).status, 200);
  assert.equal((await tv(tb.token)).status, 404, 'révoqué pour de bon');
  // devenue invitée (retirée des organisateurs par la même occasion) : son nouvel écran s'éteint à la lecture suivante
  const tb2 = (await bea.post(C(T, '/display-tokens'), { label: 'TV 2' })).body;
  assert.equal((await tv(tb2.token)).status, 200);
  assert.equal((await orga.patch(C(T, `/members/${bea.user.id}`), { role: 'guest' })).status, 200);
  assert.equal((await tv(tb2.token)).status, 404);
  assert.equal((await orga.patch(C(T, `/members/${bea.user.id}`), { role: 'player' })).status, 200);
  // l'écran de l'organisateur qui l'est toujours fonctionne
  assert.equal((await tv(tokOrga)).status, 200);
});

test('bascule : en mode normal, l’écran des organisateurs s’éteint ; retour aux joueurs : rien du MJ ne passe', async () => {
  assert.equal((await orga.patch(C(T, '/organisateurs'), { ajouter: cyr.user.id })).status, 200);
  const tc = (await cyr.post(C(T, '/display-tokens'), { label: 'TV de Cyr' })).body;
  assert.equal((await tv(tc.token)).status, 200);
  // orga devient le MJ : son écran reste (il est MJ) ; celui de Cyr s'éteint
  const b = await orga.post(C(T, '/tenue'), { vers: 'normal', mjId: orga.user.id });
  assert.equal(b.status, 200, b.text);
  assert.equal((await tv(tc.token)).status, 404, 'organisateur sans la campagne entre joueurs : éteint');
  assert.equal((await tv(tokOrga)).status, 200, 'le nouveau MJ garde le sien');
  assert.equal((await cyr.post(C(T, '/display-tokens'), { label: 'x' })).body.error.message, 'Réservé au MJ.');
  // le MJ prépare : réplique en file, demande secrète, ambiance « au MJ » déclenchée au combat
  assert.equal((await orga.post(C(T, '/regie'), { action: 'queue', op: 'add', item: { kind: 'npc', name: 'Le traître', line: 'Je vous ai vendus.' } })).status, 200);
  const sec = await orga.post(C(T, '/roll-requests'), { check: { type: 'skill', id: 'insight' }, dc: 18, secret: true, targets: [elwen] });
  assert.equal(sec.status, 201, sec.text);
  assert.equal(sec.body.secret, true, 'un MJ garde la demande secrète');
  const f = await upAudio(orga, T, 'secret.wav');
  assert.equal(srv.ctx.db.prepare('SELECT visibility FROM assets WHERE id = ?').get(f.body.id).visibility, 'gm');
  const ambMj = (await orga.post(C(T, '/ambiance/items'), { name: 'Thème du traître', tracks: [{ asset: f.body.id, role: 'bed' }], trigger: 'combat' })).body.id;
  const lib = (await orga.get(C(T, '/ambiance'))).body;
  assert.deepEqual(lib.items.map((x) => x.name).sort(), ['Pluie sur le Gué', 'Thème du traître'], 'le MJ voit tout');
  // retour aux joueurs, Cyr organise
  const back = await orga.post(C(T, '/tenue'), { vers: 'joueurs', organisateurId: cyr.user.id });
  assert.equal(back.status, 200, back.text);
  assert.equal((await tv(tokOrga)).status, 404, 'écran de l’ancien MJ éteint');
  const rg = (await cyr.get(C(T, '/regie'))).body;
  assert.deepEqual(rg.queue, [], 'file de l’ancien MJ effacée');
  assert.deepEqual((await cyr.get(C(T, '/roll-requests'))).body.items, [], 'demandes de l’ancien MJ oubliées');
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM roll_requests WHERE campaign_id = ?').get(T).n, 0);
  // le préréglage « Entre joueurs » a éteint l'ambiance sonore : le nouvel organisateur la rallume
  assert.equal((await cyr.patch(C(T), { settings: { modules: { off: [] } } })).status, 200);
  const lc = (await cyr.get(C(T, '/ambiance'))).body;
  assert.deepEqual(lc.items.map((x) => x.name), ['Pluie sur le Gué'], 'seulement les ambiances de la table');
  assert.deepEqual(lc.files.map((x) => x.name), ['pluie'], 'seulement les fichiers de la table');
  assert.equal((await cyr.post(C(T, '/ambiance/live'), { action: 'play', ambianceId: ambMj })).status, 404);
  assert.equal((await cyr.post(C(T, '/ambiance/items'), { name: 'Volée', tracks: [{ asset: f.body.id, role: 'bed' }] })).status, 400, 'fichier « au MJ » : pas une piste');
  assert.equal((await cyr.get(C(T, `/assets/${f.body.id}`))).status, 404, 'fichier de l’ancien MJ illisible');
  // l'ambiance qui part toute seule au combat : seulement une ambiance de la table
  const { triggered } = await import('../../server/services/ambiance.js');
  assert.equal(triggered(srv.ctx, T, 'combat'), ambTable);
  // l'écran du nouvel organisateur
  const tn = (await cyr.post(C(T, '/display-tokens'), { label: 'Nouveau' })).body;
  const st = (await tv(tn.token)).body;
  assert.ok(!JSON.stringify(st).includes('traître'), 'rien de l’ancien MJ à l’écran');
});

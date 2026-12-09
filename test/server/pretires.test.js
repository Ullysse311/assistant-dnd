// 3.2 (lot 9, JO8) : personnages prétirés. Le MJ marque un de ses personnages ; un invité (ou un joueur) le prend d'un
// geste, le joue (actions de sa fiche) sans gagner aucun autre droit ; le MJ le reprend (et peut remettre la fiche à
// neuf) ou le donne pour de bon (jamais à un invité) ; le journal de la fiche garde qui l'a joué ; un invité ne voit en
// entier que le prétiré qu'il a pris ; l'état du prétiré ne s'écrit que par le service (fiche, annulation, création).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { keepPretire, pretireOf, isFree, playedBy } from '../../shared/pretires.js';

let srv, P, B, G, pid, other;

before(async () => {
  srv = await startServer();
  P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  G = `${B}/pregens`;
  const c = await P.gm.post(`${B}/characters`, { name: 'Brenna la Rouge', options: { class: 'fighter', species: 'dwarf' } });
  assert.equal(c.status, 201, c.text);
  pid = c.body.id;
  other = (await P.gm.post(`${B}/characters`, { name: 'Ilyas le Sage', options: { class: 'wizard' } })).body.id;
});
after(async () => { await srv.close(); });

test('logique pure : état, libre, état gardé, dernières personnes', () => {
  assert.equal(pretireOf({}), null);
  assert.equal(pretireOf({ pretire: { gm: '' } }), null);
  const p = { gm: 'G', played: [{ userId: 'a', name: 'A' }, { userId: 'b', name: 'B' }, { userId: 'a', name: 'A' }] };
  assert.deepEqual(pretireOf({ pretire: p }), p);
  assert.equal(isFree('G', p), true);
  assert.equal(isFree('a', p), false);
  assert.deepEqual(playedBy(p).map((x) => x.name), ['A', 'B']);
  assert.deepEqual(keepPretire({ pretire: p }, { pretire: { gm: 'pirate' }, hp: 1 }), { hp: 1, pretire: p });
  assert.deepEqual(keepPretire({}, { pretire: { gm: 'pirate' } }), {});
});

test('marquer : le MJ seul, sur son personnage ; un joueur ne crée pas de prétiré par la fiche', async () => {
  assert.equal((await P.julien.post(`${G}/${pid}/mark`, {})).status, 403);
  const r = await P.gm.post(`${G}/${pid}/mark`, { pitch: 'Naine guerrière, rancunière et loyale.' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.pregen.free, true);
  assert.equal(r.body.pregen.pitch, 'Naine guerrière, rancunière et loyale.');
  assert.equal((await P.gm.post(`${G}/${other}/mark`, {})).status, 200);
  // un joueur qui envoie une fiche avec `pretire` : clé ignorée
  const mine = await P.julien.post(`${B}/characters`, { name: 'Faux', sheet: { name: 'Faux', pretire: { gm: P.julien.user.id } } });
  assert.equal(mine.status, 201, mine.text);
  assert.equal(mine.body.pregen, undefined);
  assert.equal((await P.julien.get(`${B}/characters/${mine.body.id}`)).body.sheet.pretire, undefined);
  // un prétiré libre n'est pas dans la compagnie des joueurs, seulement dans la liste des prétirés (en résumé)
  assert.equal((await P.julien.get(`${B}/characters`)).body.items.some((c) => c.id === pid), false);
  assert.ok((await P.gm.get(`${B}/characters`)).body.items.some((c) => c.id === pid));
  const lg = await P.guest.get(G);
  assert.equal(lg.status, 200);
  assert.deepEqual(lg.body.available.map((c) => c.name).sort(), ['Brenna la Rouge', 'Ilyas le Sage']);
  const v = lg.body.available.find((c) => c.id === pid);
  assert.equal(v.access, 'status');
  assert.equal(v.sheet, undefined, 'aucune fiche entière avant de le prendre');
  assert.ok(v.classes?.length, 'classe et niveau pour choisir');
  assert.deepEqual(v.labels, { classes: [{ en: 'Fighter', fr: 'Guerrier', level: 1 }], species: { en: 'Dwarf', fr: 'Nain' } }, 'noms montrés avec term()');
  assert.equal(lg.body.canTake, true);
  assert.equal(v.pregen.played, undefined);
});

test('prendre : l’invité le prend, le joue, mais reste invité ; un seul preneur ; un seul prétiré à la fois', async () => {
  assert.equal((await P.gm.post(`${G}/${pid}/take`, {})).status, 403);
  const r = await P.guest.post(`${G}/${pid}/take`, {});
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.access, 'owner');
  assert.equal(r.body.pregen.free, false);
  assert.ok(r.body.sheet, 'fiche entière pour qui le joue');
  assert.equal((await P.julien.post(`${G}/${pid}/take`, {})).body.error.code, 'pregen_taken');
  assert.equal((await P.guest.post(`${G}/${other}/take`, {})).body.error.code, 'pregen_one');
  // personnage actif de l'invité
  const prefs = JSON.parse(srv.ctx.db.prepare('SELECT prefs FROM memberships WHERE campaign_id = ? AND user_id = ?').get(P.cid, P.guest.user.id).prefs || '{}');
  assert.equal(prefs.activeCharacter, pid);
  // il joue sa fiche : dégâts par le moteur
  const a = await P.guest.post(`${B}/characters/${pid}/actions`, { action: 'damage', args: { amount: 3 } });
  assert.equal(a.status, 200, a.text);
  // … mais il reste invité : ni entrée, ni vote, ni sondage, ni personnage à lui
  assert.equal((await P.guest.post(`${B}/entries`, { type: 'note', title: 'x', visibility: 'private' })).status, 403);
  assert.equal((await P.guest.post(`${B}/characters`, { name: 'Le mien' })).status, 403);
  assert.equal((await P.guest.post(`${B}/polls`, { question: 'Q ?', options: ['a', 'b'], endsAt: new Date(Date.now() + 86400000).toISOString() })).status, 403);
  // ni supprimer le prétiré, ni changer son partage ou son statut, ni réécrire son état par la fiche
  assert.equal((await P.guest.del(`${B}/characters/${pid}`)).body.error.code, 'pregen_locked');
  assert.equal((await P.guest.patch(`${B}/characters/${pid}`, { shareGroup: 'full' })).body.error.code, 'pregen_locked');
  const sheet = (await P.guest.get(`${B}/characters/${pid}`)).body.sheet;
  const put = await P.guest.put(`${B}/characters/${pid}/sheet`, { sheet: { ...sheet, pretire: { gm: P.guest.user.id } } });
  assert.equal(put.status, 200, put.text);
  assert.equal(put.body.sheet.pretire.gm, P.gm.user.id, 'état du prétiré gardé');
  // l'annulation ne rend pas le prétiré
  assert.equal((await P.guest.post(`${B}/characters/${pid}/undo`, {})).status, 200);
  const after = await P.guest.get(`${B}/characters/${pid}`);
  assert.equal(after.body.ownerId, P.guest.user.id);
  assert.equal(after.body.sheet.pretire.gm, P.gm.user.id);
  // les autres : en résumé ; le MJ voit qui le joue
  const j = await P.julien.get(`${B}/characters/${pid}`);
  assert.equal(j.body.access, 'status');
  const gm = await P.gm.get(G);
  assert.deepEqual(gm.body.held.map((c) => c.id), [pid]);
  assert.equal(gm.body.held[0].ownerName, 'invite');
  assert.equal(gm.body.held[0].pregen.played[0].name, 'invite');
  // notification au MJ
  const n = (await P.gm.get(`/api/notifications?campaign=${P.cid}`)).body.items.find((x) => x.kind === 'pregen');
  assert.equal(n?.payload.action, 'taken');
});

test('donner pour de bon : jamais à un invité ; reprendre et remettre à neuf ; le journal garde qui l’a joué', async () => {
  assert.equal((await P.gm.post(`${G}/${pid}/give`, {})).body.error.code, 'pregen_guest');
  assert.equal((await P.julien.post(`${G}/${pid}/release`, {})).status, 403);
  const hpBefore = (await P.gm.get(`${B}/characters/${pid}`)).body.sheet.hp.current;
  const r = await P.gm.post(`${G}/${pid}/release`, { reset: true });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.ownerId, P.gm.user.id);
  assert.equal(r.body.pregen.free, true);
  assert.ok(r.body.sheet.hp.current >= hpBefore, 'fiche remise à neuf');
  assert.equal(r.body.sheet.hp.current, r.body.sheet.hp.max);
  const prefs = JSON.parse(srv.ctx.db.prepare('SELECT prefs FROM memberships WHERE campaign_id = ? AND user_id = ?').get(P.cid, P.guest.user.id).prefs || '{}');
  assert.equal(prefs.activeCharacter, undefined);
  // l'invité ne voit plus la fiche entière
  assert.equal((await P.guest.get(`${B}/characters/${pid}`)).body.sheet, undefined);
  // journal (frise du MJ) : prise et reprise, avec le nom de qui l'a joué, et ses gestes signés de lui
  const f = await P.gm.get(`${B}/characters/${pid}/timeline`);
  if (f.status === 200) {
    const txt = JSON.stringify(f.body);
    assert.match(txt, /Pris par invite/);
    assert.match(txt, /Repris par le MJ \(joué par invite\)/);
  } else {
    const rows = srv.ctx.db.prepare("SELECT label, actor_id FROM journal_events WHERE character_id = ? ORDER BY id").all(pid);
    assert.ok(rows.some((x) => /Pris par invite/.test(x.label) && x.actor_id === P.guest.user.id));
    assert.ok(rows.some((x) => /Repris par le MJ/.test(x.label)));
  }
  // un joueur le prend, le rend lui-même ; le MJ le lui redonne… puis le donne pour de bon
  assert.equal((await P.julien.post(`${G}/${pid}/take`, {})).status, 200);
  assert.equal((await P.julien.post(`${G}/${pid}/release`, {})).status, 200);
  assert.equal((await P.julien.post(`${G}/${pid}/take`, {})).status, 200);
  const g = await P.gm.post(`${G}/${pid}/give`, {});
  assert.equal(g.status, 200, g.text);
  assert.equal(g.body.pregen, undefined);
  assert.equal(g.body.ownerId, P.julien.user.id);
  assert.equal((await P.julien.get(`${B}/characters/${pid}`)).body.access, 'owner');
  assert.ok((await P.julien.get(`${B}/characters`)).body.items.some((c) => c.id === pid));
});

test('un membre qui quitte la campagne rend le prétiré qu’il jouait ; démarquer', async () => {
  assert.equal((await P.remy.post(`${G}/${other}/take`, {})).status, 200);
  assert.equal((await P.gm.post(`${G}/${other}/mark`, { on: false })).body.error.code, 'pregen_held');
  assert.equal((await P.remy.del(`${B}/members/${P.remy.user.id}`)).status, 200);
  const row = srv.ctx.db.prepare('SELECT owner_id FROM characters WHERE id = ?').get(other);
  assert.equal(row.owner_id, P.gm.user.id);
  const off = await P.gm.post(`${G}/${other}/mark`, { on: false });
  assert.equal(off.status, 200, off.text);
  assert.equal(off.body.pregen, undefined);
  assert.equal((await P.gm.get(G)).body.available.length, 0);
});

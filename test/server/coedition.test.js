// Wiki écrit à plusieurs en direct (3.1, lot 6, BK8) : rejoindre, opérations relayées aux seuls éditeurs qui peuvent
// modifier l'entrée (QA8 : rien vers un lecteur, un invité, l'écran de table), convergence du texte chez tous, texte
// enregistré dans l'entrée en Markdown (une révision par séance d'écriture), écriture venue d'ailleurs fusionnée,
// renvoi sans effet, reprise après coupure et après redémarrage du serveur, droits retirés en cours de route.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { sse } from './sse.js';
import { Doc } from '../../shared/coedition.js';
import * as coedition from '../../server/services/coedition.js';

let srv, P;
const C = (p = '') => `/api/campaigns/${P.cid}${p}`;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
before(async () => { srv = await startServer(); P = await party(srv); });
after(async () => { await srv.close(); });

const creer = async (who, body) => { const r = await who.post(C('/entries'), body); assert.equal(r.status, 201, r.text); return r.body; };
const rejoindre = (who, id, site, tab) => who.post(C(`/entries/${id}/coedit/join`), { site, tab });
const envoyer = (who, id, body) => who.post(C(`/entries/${id}/coedit/ops`), body);
const quitter = (who, id, site) => who.post(C(`/entries/${id}/coedit/leave`), { site });
const flux = async (who, tab) => { const f = await sse(`${srv.base}/api/campaigns/${P.cid}/events?tab=${tab}`, { cookie: who.cookie }); assert.ok(await f.wait((e) => e.event === 'hello')); return f; };
const coedits = (f, id) => f.events.filter((e) => e.event === 'coedit' && e.data.id === id).map((e) => e.data);
const revisions = (id) => srv.ctx.db.prepare('SELECT COUNT(*) n FROM entry_revisions WHERE entry_id = ?').get(id).n;
const corps = (id) => srv.ctx.db.prepare('SELECT body, version FROM entries WHERE id = ?').get(id);

/** Éditeur côté test : sa copie du document, ses opérations, ce qu'il reçoit. */
function editeur(who, id, site, join) {
  const doc = Doc.depuisEtat(site, join.state);
  return {
    who, site, doc, gen: join.gen,
    async ecrire(index, texte) { const op = doc.inserer(index, texte); return envoyer(who, id, { site, gen: this.gen, ops: [op] }); },
    recevoir(f) { for (const ev of coedits(f, id)) for (const op of ev.ops || []) if (ev.site !== site) doc.appliquer(op); return doc.texte(); },
  };
}

test('rejoindre : il faut pouvoir modifier l’entrée ; lecteur, invité, autre joueur sur une note privée : refusés', async () => {
  const pnj = await creer(P.julien, { type: 'npc', title: 'Corbin', body: 'Dresseur de corbeaux.', visibility: 'group', collab: false });
  // Julien (auteur) et le MJ peuvent ; Rémy lit sans pouvoir modifier (pas collaborative) ; l'invité non plus
  const j = await rejoindre(P.julien, pnj.id, 'julien01', 'tab-ju-1');
  assert.equal(j.status, 200, j.text);
  assert.equal(j.body.text, 'Dresseur de corbeaux.');
  assert.ok(j.body.gen && j.body.state && j.body.version === pnj.version);
  assert.equal((await rejoindre(P.gm, pnj.id, 'noahmj01', 'tab-mj-1')).status, 200);
  assert.equal((await rejoindre(P.remy, pnj.id, 'remy0001', 'tab-re-1')).status, 403);
  assert.equal((await rejoindre(P.guest, pnj.id, 'invite01', 'tab-in-1')).status, 403);
  assert.equal((await envoyer(P.remy, pnj.id, { site: 'remy0001', gen: j.body.gen, ops: [{ i: [100, 'remy0001'], a: 0, t: 'x' }] })).status, 403);
  // note privée de Julien : introuvable pour Rémy (404, rien ne dit qu'elle existe)
  const privee = await creer(P.julien, { type: 'note', title: 'Secret', body: 'canari-coedit-prive', visibility: 'private' });
  const r = await rejoindre(P.remy, privee.id, 'remy0001', 'tab-re-1');
  assert.equal(r.status, 404);
  assert.ok(!r.text.includes('canari-coedit-prive'));
  // entrées invalides
  assert.equal((await rejoindre(P.julien, pnj.id, 'X', 'tab-ju-1')).status, 400);
  assert.equal((await rejoindre(P.julien, pnj.id, 'julien01', '../x')).status, 400);
  assert.equal((await envoyer(P.julien, pnj.id, { site: 'julien01', gen: j.body.gen, ops: [{ i: [1, 'autre01'], a: 0, t: 'x' }] })).status, 400, 'un éditeur n’écrit qu’en son nom');
  assert.equal((await envoyer(P.julien, pnj.id, { site: 'julien01', gen: j.body.gen, ops: [{ nimporte: 'quoi' }] })).status, 400);
  await quitter(P.julien, pnj.id, 'julien01'); await quitter(P.gm, pnj.id, 'noahmj01');
});

test('deux éditeurs écrivent en même temps : opérations relayées aux seuls éditeurs, mêmes textes partout ; rien vers un lecteur ni l’invité (QA8)', async () => {
  const e = await creer(P.julien, { type: 'place', title: 'Volière', body: 'Ligne 1\nLigne 2', visibility: 'group', collab: true });
  const fj = await flux(P.julien, 'tab-ju-2'), fr = await flux(P.remy, 'tab-re-2'), fn = await flux(P.gm, 'tab-mj-2'), fi = await flux(P.guest, 'tab-in-2');
  try {
    const J = editeur(P.julien, e.id, 'julien02', (await rejoindre(P.julien, e.id, 'julien02', 'tab-ju-2')).body);
    const R = editeur(P.remy, e.id, 'remy0002', (await rejoindre(P.remy, e.id, 'remy0002', 'tab-re-2')).body);
    // Julien voit Rémy arriver
    assert.ok(await fj.wait((x) => x.event === 'coedit' && (x.data.editors || []).some((ed) => ed.site === 'remy0002')));
    // les deux écrivent au même endroit, chacun sur sa copie, sans avoir vu l'autre
    const r1 = await J.ecrire(7, ' (Julien)');
    const r2 = await R.ecrire(7, ' (Rémy)');
    assert.equal(r1.status, 200, r1.text); assert.equal(r2.status, 200, r2.text);
    assert.equal(r1.body.applied, 1);
    await fj.wait((x) => x.event === 'coedit' && x.data.site === 'remy0002' && x.data.ops);
    await fr.wait((x) => x.event === 'coedit' && x.data.site === 'julien02' && x.data.ops);
    const tj = J.recevoir(fj), tr = R.recevoir(fr);
    const serveur = (await rejoindre(P.julien, e.id, 'julien02', 'tab-ju-2')).body.text;
    assert.equal(tj, tr, 'mêmes textes chez Julien et Rémy');
    assert.equal(tj, serveur, 'et sur le serveur');
    assert.ok(tj.includes('(Julien)') && tj.includes('(Rémy)'), tj);
    // jamais renvoyé à son auteur
    assert.ok(!coedits(fj, e.id).some((x) => x.site === 'julien02' && x.ops));
    // le MJ peut modifier mais n'a pas rejoint ; l'invité ne peut rien : ni l'un ni l'autre ne reçoit rien
    await pause(100);
    assert.equal(coedits(fn, e.id).length, 0, 'MJ sans éditeur ouvert : rien');
    assert.equal(coedits(fi, e.id).length, 0, 'invité : rien');
    // curseur : la sélection de Rémy part chez Julien (ancres), avec la liste des éditeurs
    const a = R.doc.ancre(3);
    assert.equal((await envoyer(P.remy, e.id, { site: 'remy0002', gen: R.gen, ops: [], sel: { a, f: R.doc.ancre(5) } })).status, 200);
    const sel = await fj.wait((x) => x.event === 'coedit' && (x.data.editors || []).some((ed) => ed.site === 'remy0002' && ed.sel));
    const vu = sel.data.editors.find((ed) => ed.site === 'remy0002');
    assert.deepEqual(vu.sel.a, a); assert.equal(vu.name, 'remy');
    assert.ok(!JSON.stringify(sel.data).includes('tab-re-2'), 'l’onglet n’est jamais montré');
    // renvoi des mêmes opérations : sans effet
    const op = R.doc.inserer(0, '# ');
    assert.equal((await envoyer(P.remy, e.id, { site: 'remy0002', gen: R.gen, ops: [op] })).body.applied, 1);
    assert.equal((await envoyer(P.remy, e.id, { site: 'remy0002', gen: R.gen, ops: [op] })).body.applied, 0);
    // génération inconnue : refusionner
    const g = await envoyer(P.remy, e.id, { site: 'remy0002', gen: 'autre', ops: [] });
    assert.equal(g.status, 409); assert.equal(g.body.error.code, 'coedit_resync');
    await quitter(P.remy, e.id, 'remy0002'); await quitter(P.julien, e.id, 'julien02');
  } finally { fj.close(); fr.close(); fn.close(); fi.close(); }
});

test('enregistrement : le texte va dans l’entrée (Markdown), une révision par séance d’écriture ; quitter enregistre tout de suite', async () => {
  const e = await creer(P.julien, { type: 'npc', title: 'Brann', body: 'Forgeron.', visibility: 'group', collab: true });
  const J = editeur(P.julien, e.id, 'julien03', (await rejoindre(P.julien, e.id, 'julien03', 'tab-ju-3')).body);
  await rejoindre(P.remy, e.id, 'remy0003', 'tab-re-3');
  const avant = revisions(e.id);
  await J.ecrire(9, ' Nain.');
  assert.equal(coedition.enregistrer(srv.ctx, e.id).saved, true);
  assert.equal(corps(e.id).body, 'Forgeron. Nain.');
  assert.equal(revisions(e.id), avant + 1, 'la révision d’avant la séance');
  // Rémy continue dans la même séance : pas de nouvelle révision
  const R2 = editeur(P.remy, e.id, 'remy0003', (await rejoindre(P.remy, e.id, 'remy0003', 'tab-re-3')).body);
  await R2.ecrire(R2.doc.texte().length, ' Borgne.');
  assert.equal(coedition.enregistrer(srv.ctx, e.id).saved, true);
  assert.equal(corps(e.id).body, 'Forgeron. Nain. Borgne.');
  assert.equal(revisions(e.id), avant + 2, 'une révision par auteur de la séance (Julien, puis Rémy)');
  const J2 = editeur(P.julien, e.id, 'julien03', (await rejoindre(P.julien, e.id, 'julien03', 'tab-ju-3')).body);
  await J2.ecrire(J2.doc.texte().length, ' Riche.');
  coedition.enregistrer(srv.ctx, e.id);
  assert.equal(revisions(e.id), avant + 2, 'pas de nouvelle révision dans la même séance');
  // l'activité : une ligne par auteur pour la séance
  const lignes = srv.ctx.db.prepare("SELECT COUNT(*) n FROM activity WHERE entry_id = ? AND verb = 'updated'").get(e.id).n;
  assert.equal(lignes, 2);
  const R3 = editeur(P.remy, e.id, 'remy0003', (await rejoindre(P.remy, e.id, 'remy0003', 'tab-re-3')).body);
  // quitter : enregistré tout de suite
  await R3.ecrire(0, 'Le ');
  const q = await quitter(P.remy, e.id, 'remy0003');
  assert.equal(q.status, 200);
  assert.equal(corps(e.id).body, 'Le Forgeron. Nain. Borgne. Riche.');
  await quitter(P.julien, e.id, 'julien03');
  // l'API, le connecteur et l'export lisent toujours le Markdown de l'entrée
  assert.equal((await P.remy.get(C(`/entries/${e.id}`))).body.body, 'Le Forgeron. Nain. Borgne. Riche.');
});

test('écriture venue d’ailleurs (formulaire, restauration) pendant l’édition : fusionnée et relayée ; liens [[…]] résolus suivis', async () => {
  const e = await creer(P.julien, { type: 'place', title: 'Port', body: 'Un port.\nDes mouettes.', visibility: 'group', collab: true });
  const cible = await creer(P.julien, { type: 'npc', title: 'Capitaine Mirelle', body: '', visibility: 'group' });
  const fj = await flux(P.julien, 'tab-ju-4');
  try {
    const J = editeur(P.julien, e.id, 'julien04', (await rejoindre(P.julien, e.id, 'julien04', 'tab-ju-4')).body);
    await J.ecrire(8, ' Brumeux.'); // pas encore enregistré
    // Rémy enregistre par le formulaire classique un autre changement
    const r = await P.remy.patch(C(`/entries/${e.id}`), { body: 'Un port.\nDes mouettes criardes.', ifVersion: corps(e.id).version });
    assert.equal(r.status, 200, r.text);
    const ev = await fj.wait((x) => x.event === 'coedit' && x.data.id === e.id && x.data.ops && x.data.by === null, 3000);
    assert.ok(ev, 'opérations du serveur relayées');
    const t = J.recevoir(fj);
    assert.equal(t, 'Un port. Brumeux.\nDes mouettes criardes.', 'les deux changements gardés');
    coedition.enregistrer(srv.ctx, e.id);
    assert.equal(corps(e.id).body, t);
    // un lien écrit [[Capitaine Mirelle]] : résolu à l'enregistrement, le document suit
    const fin = J.doc.texte().length;
    await J.ecrire(fin, ' Voir [[Capitaine Mirelle]].');
    coedition.enregistrer(srv.ctx, e.id);
    assert.ok(corps(e.id).body.includes(`[[entry:${cible.id}|Capitaine Mirelle]]`), corps(e.id).body);
    await fj.wait((x) => x.event === 'coedit' && (x.data.ops || []).some((o) => (o.t || '').includes('entry:')), 3000);
    assert.equal(J.recevoir(fj), corps(e.id).body, 'le document de l’éditeur suit le corps enregistré');
    await quitter(P.julien, e.id, 'julien04');
  } finally { fj.close(); }
});

test('hors ligne et redémarrage : opérations faites sans réseau envoyées au retour ; document relu en base ; droits retirés : plus rien', async () => {
  const e = await creer(P.julien, { type: 'note', title: 'Carnet commun', body: 'abc', visibility: 'group', collab: true });
  const fr = await flux(P.remy, 'tab-re-5');
  try {
    const J = editeur(P.julien, e.id, 'julien05', (await rejoindre(P.julien, e.id, 'julien05', 'tab-ju-5')).body);
    const R = editeur(P.remy, e.id, 'remy0005', (await rejoindre(P.remy, e.id, 'remy0005', 'tab-re-5')).body);
    // Julien, hors ligne, écrit trois fois (rien n'est envoyé)
    const enAttente = [J.doc.inserer(3, 'd'), J.doc.inserer(4, 'e'), J.doc.effacer(0, 1)];
    // pendant ce temps, Rémy écrit (en ligne)
    await R.ecrire(0, '>');
    // le serveur redémarre (mémoire perdue, état relu en base) ; le flux de Rémy se rouvre, son onglet rejoint
    coedition.oublierMemoire(srv.ctx);
    assert.equal((await rejoindre(P.remy, e.id, 'remy0005', 'tab-re-5')).body.text, '>abc');
    // Julien revient : il renvoie ses opérations dans l'ordre
    const r = await envoyer(P.julien, e.id, { site: 'julien05', gen: J.gen, ops: enAttente });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.body.applied, 3);
    await fr.wait((x) => x.event === 'coedit' && x.data.site === 'julien05' && x.data.ops);
    // Julien reçoit l'écriture de Rémy (rejoindre : état complet) ; Rémy celle de Julien (relais)
    const etat = (await rejoindre(P.julien, e.id, 'julien05', 'tab-ju-5')).body;
    const tj = Doc.depuisEtat('julien05', etat.state).texte();
    assert.equal(R.recevoir(fr), tj);
    assert.equal(tj, '>bcde');
    // l'auteur rend la note non collaborative : Rémy ne peut plus écrire ni rien recevoir
    assert.equal((await P.julien.post(C(`/entries/${e.id}/visibility`), { visibility: 'group', collab: false })).status, 200);
    const n0 = coedits(fr, e.id).length;
    assert.equal((await R.ecrire(0, 'x')).status, 403);
    await J.ecrire(0, 'y');
    await pause(150);
    assert.equal(coedits(fr, e.id).length, n0, 'plus rien vers Rémy');
    await quitter(P.julien, e.id, 'julien05');
    assert.equal(corps(e.id).body, 'y>bcde');
  } finally { fr.close(); }
});

test('entretien de nuit : document non enregistré (serveur arrêté) enregistré ; document inactif oublié ; entrée supprimée : document fermé', async () => {
  const e = await creer(P.julien, { type: 'note', title: 'Brouillon', body: 'un', visibility: 'group', collab: true });
  const J = editeur(P.julien, e.id, 'julien06', (await rejoindre(P.julien, e.id, 'julien06', 'tab-ju-6')).body);
  await J.ecrire(2, ' deux');
  coedition.oublierMemoire(srv.ctx); // arrêt brutal : l'éditeur et la tâche planifiée sont perdus
  assert.equal(coedition.entretenir(srv.ctx).enregistres >= 1, true);
  assert.equal(corps(e.id).body, 'un deux');
  // plus tard : oublié (l'entrée ne change pas)
  assert.ok(coedition.entretenir(srv.ctx, Date.now() + (coedition.OUBLI_H + 1) * 3600_000).oublies >= 1);
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM coedit_docs WHERE entry_id = ?').get(e.id).n, 0);
  assert.equal(corps(e.id).body, 'un deux');
  // recréé : nouvelle génération (l'ancien éditeur doit refusionner)
  const j2 = (await rejoindre(P.julien, e.id, 'julien06', 'tab-ju-6')).body;
  assert.notEqual(j2.gen, J.gen);
  assert.equal((await envoyer(P.julien, e.id, { site: 'julien06', gen: J.gen, ops: [] })).status, 409);
  // entrée mise à la corbeille : document fermé
  assert.equal((await P.julien.del(C(`/entries/${e.id}`))).status, 200);
  await pause(50);
  assert.equal((await envoyer(P.julien, e.id, { site: 'julien06', gen: j2.gen, ops: [] })).status, 404);
});

test('pierres tombales : un texte effacé pendant que la note était privée ne sort jamais (ni à qui rejoint après publication, ni au flux)', async () => {
  const canari = 'canari-tombe-' + Math.random().toString(36).slice(2, 8);
  const canari2 = 'canari-formulaire-' + Math.random().toString(36).slice(2, 8);
  const e = await creer(P.julien, { type: 'note', title: 'Brouillon secret', body: 'Plan.', visibility: 'private' });
  // écrit puis effacé à plusieurs (Julien seul : la note est privée)
  const J = editeur(P.julien, e.id, 'julien07', (await rejoindre(P.julien, e.id, 'julien07', 'tab-ju-7')).body);
  const ins = J.doc.inserer(5, ` ${canari}`);
  const del = J.doc.effacer(5, canari.length + 1);
  assert.equal((await envoyer(P.julien, e.id, { site: 'julien07', gen: J.gen, ops: [ins, del] })).status, 200);
  await quitter(P.julien, e.id, 'julien07');
  // écrit puis effacé par le formulaire classique (écriture venue d'ailleurs, document encore en base)
  let v = corps(e.id).version;
  assert.equal((await P.julien.patch(C(`/entries/${e.id}`), { body: `Plan. ${canari2}`, version: v })).status, 200);
  v = corps(e.id).version;
  assert.equal((await P.julien.patch(C(`/entries/${e.id}`), { body: 'Plan.', version: v })).status, 200);
  assert.equal(corps(e.id).body, 'Plan.');
  // publiée au groupe, page commune : Rémy rejoint
  assert.equal((await P.julien.post(C(`/entries/${e.id}/visibility`), { visibility: 'group', collab: true })).status, 200);
  const r = await rejoindre(P.remy, e.id, 'remy0007', 'tab-re-7');
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.text, 'Plan.');
  assert.ok(!r.text.includes(canari), 'texte effacé (édition à plusieurs) absent de l’état');
  assert.ok(!r.text.includes(canari2), 'texte effacé (formulaire) absent de l’état');
  // le document reçu reste utilisable : Rémy écrit, Julien (même état) converge
  const R = editeur(P.remy, e.id, 'remy0007', r.body);
  assert.equal((await R.ecrire(5, ' Suite.')).status, 200);
  assert.equal((await rejoindre(P.julien, e.id, 'julien07', 'tab-ju-7')).body.text, 'Plan. Suite.');
  await quitter(P.remy, e.id, 'remy0007'); await quitter(P.julien, e.id, 'julien07');
});

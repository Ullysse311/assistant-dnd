// 4.2 (contenu-bilingue) : contenu maison traduisible. Une fiche maison porte au plus une traduction dans l'autre langue,
// sur le modèle des textes du SRD français : `vf` (textes français d'une fiche écrite en anglais) ou `ven` (textes
// anglais d'une fiche écrite en français). Validation (listes rangées comme la fiche, une seule traduction), droits (le
// joueur traduit ses propres fiches, pas celles des autres), lecture par la référence et le texte du connecteur.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { normalize } from '../../server/services/homebrew.js';
import { toText } from '../../server/services/srd.js';
import { vfOf, texte, langue, sousListe } from '../../shared/srd-fr.js';

let srv, P, H;
const SUB = {
  n: 'Circle of Lanterns', cls: 'Druid', d: 'Druids who keep lanterns lit.',
  f: [{ n: 'Lantern Bond', lv: 3, d: 'You bond with a lantern.' }, { n: 'Bright Ward', lv: 6, d: 'Your lantern wards you.' }],
};
const SUB_VF = { n: 'Cercle des Lanternes', d: 'Les druides qui gardent les lanternes allumées.', f: [{ n: 'Lien de la lanterne', d: 'Vous vous liez à une lanterne.' }, null] };
before(async () => {
  srv = await startServer();
  P = await party(srv);
  H = (p = '') => `/api/campaigns/${P.cid}/homebrew${p}`;
});
after(async () => { await srv.close(); });

test('normalize : vf rangée comme la fiche, noms français complétés, ven, une seule traduction, bornes', () => {
  const s = normalize('sousclasse', { ...SUB, vf: SUB_VF, inconnu: 1 });
  assert.equal(s.vf.n, 'Cercle des Lanternes');
  assert.equal(s.vf.f.length, 2);
  assert.equal(s.vf.f[1], null, 'aptitude sans traduction');
  assert.equal(s.fr, 'Cercle des Lanternes', 'nom français complété');
  assert.equal(s.f[0].fr, 'Lien de la lanterne');
  assert.equal(s.f[1].fr, '');
  assert.equal(s.n, 'Circle of Lanterns', 'le nom (et donc la référence) ne change pas');
  // texte d'origine en français, traduction anglaise : noms gardés
  const don = normalize('don', { n: 'Veilleur des ponts', fr: 'Veilleur des ponts', ty: 'Origin', d: 'Vous gardez les ponts.', ven: { n: 'Bridge Warden', d: 'You guard bridges.' } });
  assert.deepEqual(don.ven, { n: 'Bridge Warden', d: 'You guard bridges.' });
  assert.equal(don.n, 'Veilleur des ponts');
  assert.equal(don.vf, undefined);
  // vide : pas de traduction
  assert.equal(normalize('don', { n: 'X', vf: { n: '', d: '' } }).vf, undefined);
  assert.throws(() => normalize('don', { n: 'X', vf: { d: 'a' }, ven: { d: 'b' } }), /Une seule traduction/);
  assert.throws(() => normalize('sousclasse', { ...SUB, vf: { f: [{ d: 'a' }, { d: 'b' }, { d: 'c' }] } }), /une traduction par élément/);
  assert.throws(() => normalize('don', { n: 'X', vf: 'texte' }), /objet attendu/);
  assert.throws(() => normalize('don', { n: 'X', vf: { n: 'x'.repeat(121) } }), /trop long/);
  // sort : emplacement supérieur ; espèce : traits
  assert.equal(normalize('sort', { n: 'Ember', lvl: 1, d: 'Fire.', hl: 'More fire.', vf: { d: 'Feu.', hl: 'Plus de feu.' } }).vf.hl, 'Plus de feu.');
  const sp = normalize('espece', { n: 'Mothfolk', tr: [{ n: 'Dusty Wings', d: 'You glide.' }], vf: { tr: [{ n: 'Ailes poudrées', d: 'Vous planez.' }] } });
  assert.equal(sp.tr[0].fr, 'Ailes poudrées');
  // monstre : sections entières, l'original là où la traduction manque ; sections alignées notées (al)
  const m = normalize('monstre', { n: 'Mill Wight', ab: [10, 10, 10, 10, 10, 10], cr: '1', ac_: [['Claw', 'Hit.'], ['Bite', 'Hit too.']], vf: { n: 'Âme du moulin', ac_: [['Griffe', 'Touché.']] } });
  assert.deepEqual(m.vf.ac_, [['Griffe', 'Touché.'], ['Bite', 'Hit too.']]);
  assert.deepEqual(m.vf.al, ['ac_']);
});

test('lecture (shared/srd-fr.js) : vf pour un lecteur français, ven pour un lecteur anglais, listes et langue du texte', () => {
  const s = normalize('sousclasse', { ...SUB, vf: SUB_VF });
  assert.equal(texte('fr', s, 'd'), SUB_VF.d);
  assert.equal(texte('en', s, 'd'), SUB.d);
  assert.equal(langue('fr', s, 'd'), 'fr');
  const f = sousListe('fr', s, 'f');
  assert.equal(texte('fr', f[0], 'd'), 'Vous vous liez à une lanterne.');
  assert.equal(texte('fr', f[1], 'd'), 'Your lantern wards you.', 'sans traduction : l’original');
  const don = normalize('don', { n: 'Veilleur des ponts', fr: 'Veilleur des ponts', d: 'Vous gardez les ponts.', ven: { n: 'Bridge Warden', d: 'You guard bridges.' } });
  assert.equal(vfOf('en', don)?.d, 'You guard bridges.');
  assert.equal(texte('en', don, 'd'), 'You guard bridges.');
  assert.equal(texte('fr', don, 'd'), 'Vous gardez les ponts.');
  assert.equal(langue('en', don, 'd'), 'en');
  assert.equal(langue('fr', don, 'd'), 'fr', 'original français');
  const sp = normalize('espece', { n: 'Gens-papillons', tr: [{ n: 'Ailes poudrées', d: 'Vous planez.' }], ven: { tr: [{ n: 'Dusty Wings', d: 'You glide.' }] } });
  assert.equal(texte('en', sousListe('en', sp, 'tr')[0], 'd'), 'You glide.');
  assert.equal(texte('fr', sousListe('fr', sp, 'tr')[0], 'd'), 'Vous planez.');
  // fiche du SRD sans traduction anglaise : inchangée
  assert.equal(vfOf('en', { n: 'Bless', vf: { d: 'x' } }), null);
});

test('texte du connecteur (toText) : traduction dans la langue demandée', () => {
  const s = normalize('sort', { n: 'Ember Lance', lvl: 2, sch: 'Evocation', d: 'A lance of embers.', vf: { n: 'Lance de braise', d: 'Une lance de braises.' } });
  assert.match(toText('sort', s, 'fr'), /Une lance de braises\./);
  assert.match(toText('sort', s, 'fr'), /# Ember Lance \(Lance de braise\)/);
  assert.match(toText('sort', s, 'en'), /A lance of embers\./);
  const d = normalize('don', { n: 'Veilleur', d: 'Vous veillez.', ven: { d: 'You keep watch.' } });
  assert.match(toText('don', d, 'en'), /You keep watch\./);
});

test('API : le MJ traduit, la référence porte la traduction ; un joueur traduit sa fiche, pas celle d’un autre', async () => {
  const s = await P.gm.post(H(), { kind: 'sousclasse', data: { ...SUB, vf: SUB_VF } });
  assert.equal(s.status, 201, s.text);
  const ref = (await P.julien.get(`/api/campaigns/${P.cid}/reference/sousclasse/${s.body.ref}`)).body;
  assert.equal(ref.item.vf.d, SUB_VF.d);
  assert.equal(ref.item.f[0].fr, 'Lien de la lanterne');
  // joueur : sa propre fiche (genre de joueur), traduite puis corrigée
  const mine = await P.julien.post(H(), { kind: 'don', data: { n: 'Veilleur des ponts', fr: 'Veilleur des ponts', ty: 'Origin', d: 'Vous gardez les ponts.' } });
  assert.equal(mine.status, 201, mine.text);
  const up = await P.julien.patch(H(`/${mine.body.id}`), { data: { ...mine.body.data, ven: { n: 'Bridge Warden', d: 'You guard bridges.' } }, ifVersion: mine.body.version });
  assert.equal(up.status, 200, up.text);
  assert.equal(up.body.data.ven.d, 'You guard bridges.');
  assert.equal(up.body.ref, mine.body.ref, 'référence inchangée');
  // un autre joueur ne la traduit pas ; le joueur ne traduit pas la fiche du MJ
  assert.notEqual((await P.remy.patch(H(`/${mine.body.id}`), { data: { ...mine.body.data, ven: { d: 'x' } } })).status, 200);
  assert.equal((await P.julien.patch(H(`/${s.body.id}`), { data: { ...SUB, vf: { d: 'x' } } })).status, 403);
  // erreur de validation lisible
  const bad = await P.gm.patch(H(`/${s.body.id}`), { data: { ...SUB, vf: { d: 'a' }, ven: { d: 'b' } } });
  assert.equal(bad.status, 400);
  // import : la traduction suit le format (grimoire-homebrew)
  const imp = await P.gm.post(H('/import'), { format: 'grimoire-homebrew', version: 1, items: [{ kind: 'objet', data: { n: 'Moth Lamp', rar: 'Uncommon', d: 'A lamp.', vf: { n: 'Lampe-phalène', d: 'Une lampe.' } } }] });
  assert.equal(imp.status, 200, imp.text);
  const exp = (await P.gm.get(H('/export'))).body;
  const lamp = exp.items.find((x) => x.data.n === 'Moth Lamp');
  assert.equal(lamp.data.vf.d, 'Une lampe.');
  assert.equal(lamp.data.fr, 'Lampe-phalène');
});

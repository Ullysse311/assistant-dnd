// Registres v2 (chantier E, R7/R8/R12) : modèles, types de champ, montants, demi-étoiles, synthèse, regroupement,
// lien de réserve (point d'accroche), statistiques SRD (réglage du MJ), crédits d'images
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLLECTION_TEMPLATES, FIELD_TYPES, fieldDefs, mainField, templateData, sortItems, matchItem, valueText } from '../../web/src/views/_espace-logic.js';
import {
  parseMoney, moneyText, roundHalf, stars, entryValue, resolveEntry, summaryConfig, summarize, groupItems, knownValues, uniqNames,
  stockLink, stockQty, stockAction, setStockAction, stockCandidates, optionOf,
} from '../../web/src/views/_registres-logic.js';
import { srdStatsMode, srdMonsterId, revealedMonsters, canSeeSrdStats, cleanCredit, httpsUrl, sourceHost } from '../../web/src/views/_wikilib.js';

test('modèles : boulangeries (champs de Rémy), dons liés, anciens modèles toujours lus', () => {
  const b = COLLECTION_TEMPLATES.find((x) => x.id === 'boulangeries');
  assert.deepEqual(b.fields.map((f) => f.key), ['adresse', 'lieuWiki', 'ville', 'obtenu', 'offertPar', 'pain', 'note', 'qualite', 'portion', 'nb', 'prix', 'date']);
  assert.equal(b.companion, 'dons');
  const d = templateData('boulangeries');
  assert.equal(d.groupBy, 'adresse');
  assert.deepEqual(d.summary, { sum: 'nb', avg: 'note', best: 'note' });
  const defs = fieldDefs({ data: d });
  assert.equal(mainField(defs).key, 'adresse');
  assert.equal(defs.find((f) => f.key === 'note').half, true);
  assert.equal(defs.find((f) => f.key === 'prix').type, 'money');
  assert.equal(defs.find((f) => f.key === 'lieuWiki').type, 'entry');
  // ancienne « Baguettes mangées » (1.x) : plus proposée, mais toujours lisible ; son prix reste du texte
  assert.equal(COLLECTION_TEMPLATES.find((x) => x.id === 'baguettes').legacy, true);
  assert.equal(fieldDefs({ data: { fields: ['baguette', 'prix'] } }).find((f) => f.key === 'prix').type, 'text');
  for (const t of ['entry', 'person', 'qty', 'money', 'choice']) assert.ok(FIELD_TYPES.includes(t), t);
  // une liste sans options reste valide
  assert.deepEqual(fieldDefs({ data: { schema: [{ key: 'x', type: 'choice' }] } })[0].options, []);
  // type inconnu → texte
  assert.equal(fieldDefs({ data: { schema: [{ key: 'x', type: 'bizarre' }] } })[0].type, 'text');
});

test('montants et demi-étoiles', () => {
  assert.equal(parseMoney('2 pa'), 20);
  assert.equal(parseMoney('1,5 po'), 150);
  assert.equal(parseMoney('3 gp 4 sp 2 cp'), 342);
  assert.equal(parseMoney('2 po et 5 pa'), 250);
  assert.equal(parseMoney('12'), 1200);
  assert.equal(parseMoney('beaucoup'), null);
  assert.equal(parseMoney(''), null);
  assert.equal(moneyText(342, 'fr'), '3 po 4 pa 2 pc');
  assert.equal(moneyText(342, 'en'), '3 gp 4 sp 2 cp');
  assert.equal(moneyText(0, 'en'), '0 gp');
  assert.equal(roundHalf(4.26), 4.5);
  assert.equal(roundHalf(4.24), 4);
  assert.deepEqual(stars(3.5), ['on', 'on', 'on', 'half', '']);
  assert.deepEqual(stars(0, 3), ['', '', '']);
});

test('liens vers la base commune : titre résolu, texte libre accepté', () => {
  const entries = [{ id: 'aaaaaaaaaaaa', title: 'Temple de Prescott', type: 'place' }, { id: 'bbbbbbbbbbbb', title: 'Prescott', type: 'npc' }];
  assert.deepEqual(resolveEntry('temple de prescott', entries, ['place']), { id: 'aaaaaaaaaaaa', title: 'Temple de Prescott' });
  assert.equal(resolveEntry('Prescott', entries, ['place']), 'Prescott', 'type non proposé : texte');
  assert.equal(resolveEntry('  ', entries), '');
  assert.deepEqual(entryValue('Ailleurs'), { id: null, title: 'Ailleurs' });
  assert.equal(entryValue(null), null);
  assert.equal(valueText({ id: 'x', title: 'T' }), 'T');
  assert.ok(matchItem({ title: 'Visite', data: { lieuWiki: { id: 'aaaaaaaaaaaa', title: 'Château-Suif' } } }, 'chateau'));
});

const visits = [
  { id: '1', title: 'Temple de Prescott', data: { n: 1, adresse: 'Temple de Prescott', note: 5, nb: 3, prix: 20, date: '2026-11-02', obtenu: 'offert' } },
  { id: '2', title: 'Temple de Prescott', data: { n: 2, adresse: 'temple de prescott', note: 4.5, nb: 1, date: '2026-11-20' } },
  { id: '3', title: 'Fournil du Pont', data: { n: 3, adresse: 'Fournil du Pont', note: 3.5, nb: 2, prix: 150, date: '2026-11-10' } },
  { id: '4', title: 'Sans note', data: { n: 4, adresse: 'Fournil du Pont' } },
];
const bdefs = fieldDefs({ data: templateData('boulangeries') });

test('synthèse : nombre, somme, moyenne (demi-étoiles), meilleure adresse, adresses distinctes', () => {
  const cfg = summaryConfig({ data: templateData('boulangeries') }, bdefs);
  assert.deepEqual(cfg, { groupBy: 'adresse', sum: 'nb', avg: 'note', best: 'note' });
  const s = summarize(visits, bdefs, cfg);
  assert.equal(s.count, 4);
  assert.equal(s.groups, 2);
  assert.equal(s.sum.value, 6);
  assert.equal(Math.round(s.avg.value * 100) / 100, 4.33);
  assert.equal(s.avg.n, 3);
  assert.deepEqual(s.best, { title: 'Temple de Prescott', value: 4.75, group: true });
  // sans regroupement : la meilleure pièce
  assert.equal(summarize(visits, bdefs, { ...cfg, groupBy: null }).best.title, 'Temple de Prescott');
  // registre vide
  assert.deepEqual(summarize([], bdefs, cfg), { count: 0, sum: { key: 'nb', value: 0 }, avg: null, best: null, groups: 0 });
  // réglages invalides (champ supprimé) : ignorés ; sans réglage : première quantité, première note
  assert.equal(summaryConfig({ data: { groupBy: 'disparu', summary: { sum: 'note' } } }, bdefs).groupBy, null);
  assert.equal(summaryConfig({ data: { groupBy: 'disparu', summary: { sum: 'note' } } }, bdefs).sum, null, 'une note ne se somme pas');
  assert.deepEqual(summaryConfig({ data: {} }, bdefs), { groupBy: null, sum: 'nb', avg: 'note', best: 'note' });
});

test('regroupement par adresse : sans accents ni casse, moyenne, somme, dernière date, tri', () => {
  const g = groupItems(visits, bdefs, { groupBy: 'adresse', sum: 'nb', avg: 'note' });
  assert.equal(g.length, 2);
  assert.equal(g[0].label, 'Temple de Prescott');
  assert.equal(g[0].count, 2);
  assert.equal(g[0].sum, 4);
  assert.equal(g[0].avg, 4.75);
  assert.equal(g[0].last, '2026-11-20');
  assert.equal(g[1].avg, 3.5, 'une visite sans note ne compte pas dans la moyenne');
  // dons : « les plus gâtés » = somme des quantités par personne
  const dons = [{ data: { a: 'L’homme en cage', qte: 1 } }, { data: { a: 'Prescott', qte: 2 } }, { data: { a: 'prescott', qte: 3 } }];
  const dd = fieldDefs({ data: templateData('dons') });
  const top = groupItems(dons, dd, summaryConfig({ data: templateData('dons') }, dd));
  assert.deepEqual(top.map((x) => [x.label, x.sum]), [['Prescott', 5], ['L’homme en cage', 1]]);
  assert.deepEqual(groupItems(visits, bdefs, { groupBy: null }), []);
});

test('tri et filtre des nouveaux types', () => {
  assert.deepEqual(sortItems(visits, 'note', bdefs).map((x) => x.id), ['1', '2', '3', '4']);
  assert.deepEqual(sortItems(visits, 'date', bdefs).map((x) => x.id), ['2', '3', '1', '4']);
  assert.deepEqual(sortItems(visits, 'prix', bdefs).map((x) => x.id), ['3', '1', '2', '4']);
  const f = bdefs.find((x) => x.key === 'obtenu');
  assert.equal(optionOf(f, 'Offert'), 'offert');
  assert.equal(optionOf(f, 'Troc'), 'Troc');
});

test('suggestions : valeurs déjà saisies (les plus fréquentes d’abord), noms sans doublons', () => {
  assert.deepEqual(knownValues([visits], 'adresse'), ['Fournil du Pont', 'Temple de Prescott']);
  assert.deepEqual(uniqNames(['Prescott', 'Mass Baf’'], ['prescott', 'Saz', '']), ['Prescott', 'Mass Baf’', 'Saz']);
});

test('réserve liée (R8) : lien validé, quantité, action du moteur par défaut, point d’accroche remplaçable', () => {
  const col = { data: { ...templateData('boulangeries'), stock: { characterId: 'c1', resource: 'pain', field: 'nb', sign: 1 } } };
  const link = stockLink(col, bdefs);
  assert.deepEqual(link, { characterId: 'c1', resource: 'pain', field: 'nb', sign: 1 });
  assert.equal(stockQty(link, { nb: '3' }), 3);
  assert.equal(stockQty(link, { nb: -2 }), 0);
  assert.deepEqual(stockAction(link, 3), { action: 'recoverResource', args: { id: 'pain', n: 3 } });
  assert.deepEqual(stockAction(link, -1), { action: 'useResource', args: { id: 'pain', n: 1 } });
  assert.equal(stockAction(link, 0), null);
  assert.equal(stockLink({ data: { stock: { characterId: 'c1', resource: 'pain', field: 'note' } } }, bdefs), null, 'une note n’est pas une quantité');
  assert.equal(stockLink({ data: {} }, bdefs), null);
  const prev = setStockAction((l, delta) => ({ action: 'stock', args: { id: l.resource, delta } }));
  try { assert.deepEqual(stockAction(link, -2), { action: 'stock', args: { id: 'pain', delta: -2 } }); } finally { setStockAction(prev); }
  // QA J-10 : seules les réserves sont proposées (pas Focus Points ni Relentless Endurance) ; une ressource déjà liée reste
  assert.deepEqual(stockCandidates([{ id: 'ki', auto: true }, { id: 'pain', kind: 'stock' }, { id: 'torches' }]).map((r) => r.id), ['pain']);
  assert.deepEqual(stockCandidates([{ id: 'ki', auto: true }, { id: 'pain', kind: 'stock' }, { id: 'torches' }], { keep: 'torches' }).map((r) => r.id), ['pain', 'torches']);
});

test('statistiques SRD des monstres : jamais / après révélation / toujours, le MJ voit tout', () => {
  assert.equal(srdStatsMode({}), 'revealed');
  assert.equal(srdStatsMode({ srdStats: 'always' }), 'always');
  assert.equal(srdStatsMode({ srdStats: 'n’importe' }), 'revealed');
  assert.equal(srdMonsterId({ srd: { kind: 'monstre', id: 'goblin-boss' } }), 'goblin-boss');
  assert.equal(srdMonsterId({ srd: 'aboleth' }), 'aboleth');
  assert.equal(srdMonsterId({ srd: { kind: 'sort', id: 'fireball' } }), null);
  const members = [{ id: 'gm', role: 'gm' }, { id: 'p', role: 'player' }];
  const entries = [
    { type: 'creature', ownerId: 'p', visibility: 'group', data: { srd: { kind: 'monstre', id: 'goblin-warrior' } } }, // un joueur ne révèle pas
    { type: 'creature', ownerId: 'p', visibility: 'group', data: { srd: { kind: 'monstre', id: 'goblin-boss' }, srdShown: true } }, // le MJ a coché
    { type: 'creature', ownerId: 'gm', visibility: 'group', data: { srd: { kind: 'monstre', id: 'ogre' } } }, // publiée par le MJ
    { type: 'creature', ownerId: 'gm', visibility: 'gm', data: { srd: { kind: 'monstre', id: 'aboleth' } } }, // encore cachée
    { type: 'creature', ownerId: 'gm', visibility: 'group', deletedAt: 'x', data: { srd: { kind: 'monstre', id: 'lich' } } },
  ];
  const rev = revealedMonsters(entries, members);
  assert.deepEqual([...rev].sort(), ['goblin-boss', 'ogre']);
  assert.equal(canSeeSrdStats({ role: 'player', mode: 'revealed', revealed: rev, id: 'ogre' }), true);
  assert.equal(canSeeSrdStats({ role: 'player', mode: 'revealed', revealed: rev, id: 'aboleth' }), false);
  assert.equal(canSeeSrdStats({ role: 'guest', mode: 'always', id: 'aboleth' }), true);
  assert.equal(canSeeSrdStats({ role: 'player', mode: 'never', revealed: rev, id: 'ogre' }), false);
  assert.equal(canSeeSrdStats({ role: 'gm', mode: 'never', id: 'aboleth' }), true);
});

test('crédit d’image : https seulement, crédit exigé avec une source, licence connue', () => {
  assert.equal(httpsUrl('commons.wikimedia.org/wiki/File:X.jpg'), 'https://commons.wikimedia.org/wiki/File:X.jpg');
  assert.equal(httpsUrl('http://exemple.fr/x'), '');
  assert.equal(httpsUrl('javascript:alert(1)'), '');
  assert.equal(httpsUrl('data:text/html,x'), '');
  assert.equal(sourceHost('https://www.exemple.fr/a'), 'exemple.fr');
  assert.equal(cleanCredit({ source: 'javascript:alert(1)', credit: 'x' }).error, 'source');
  assert.equal(cleanCredit({ source: 'https://commons.wikimedia.org/x' }).error, 'credit');
  assert.equal(cleanCredit({ license: 'pirate' }).error, 'license');
  const ok = cleanCredit({ alt: ' Un gobelin ', credit: 'Arthur Rackham (1909)', source: 'https://commons.wikimedia.org/x', license: 'pd' });
  assert.equal(ok.error, null);
  assert.deepEqual(ok.data, { portraitAlt: 'Un gobelin', portraitCredit: 'Arthur Rackham (1909)', portraitSource: 'https://commons.wikimedia.org/x', portraitLicense: 'pd' });
  assert.equal(cleanCredit({}).error, null, 'tout est facultatif sans source');
});

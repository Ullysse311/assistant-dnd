// Fiches imprimables (views/_imprimer-logic.js) : taille du texte et découpe des cartes de sorts (aucun texte perdu,
// gras refermé, coupe nette), pages de 9 cartes, sauvegardes d'un bloc de stats, colonnes, première phrase d'une
// règle, emplacements à cocher, adresses d'impression. La calibration au rendu réel (aucun débordement sur les sorts
// des quatre versions) a été faite dans Chrome ; ici on vérifie la logique sur les mêmes données.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  TIERS, PER_PAGE, paragraphs, textLines, cutAt, splitText, cutText, planCard, paginate, saves, blockLength, autoColumns, crLabel, signed,
  firstSentence, slotRows, printHref, printBtn, FICHE, FICHE_PARTS, ficheLines, packBlocks, shortText, ficheParts,
} from '../../web/src/views/_imprimer-logic.js';

const words = (n, w = 'lorem') => Array.from({ length: n }, (_, i) => `${w}${i}`).join(' ');
const plain = (s) => s.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
const SPELLS = ['web/data/srd-sorts.json', 'web/data/rulesets/srd51/srd-sorts.json', 'web/data/rulesets/a5e/srd-sorts.json', 'web/data/rulesets/bfrd/srd-sorts.json']
  .filter((f) => fs.existsSync(f)).flatMap((f) => JSON.parse(fs.readFileSync(f, 'utf8')));

test('paragraphes et lignes estimées', () => {
  assert.deepEqual(paragraphs('a\r\n\n  b  \n'), ['a', 'b']);
  assert.equal(textLines('', 'n'), 0);
  assert.equal(textLines('x', 'n'), 1);
  assert.equal(textLines('x'.repeat(TIERS.n.cpl + 1), 'n'), 2);
  assert.equal(textLines('a\nb', 'n'), 2.3, 'espace entre paragraphes');
  assert.ok(textLines('x'.repeat(500), 'xs') < textLines('x'.repeat(500), 'n'), 'plus petit texte, moins de lignes');
});

test('coupe d’un paragraphe : fin de phrase, sinon fin de mot', () => {
  const p = 'First sentence here. Second sentence is longer than that one. Third.';
  const [a, b] = cutAt(p, 35);
  assert.equal(a, 'First sentence here.');
  assert.equal(b, 'Second sentence is longer than that one. Third.');
  assert.equal(cutAt(p, 45)[0], 'First sentence here. Second sentence is', 'phrase trop tôt : fin de mot');
  const [c, d] = cutAt(words(30), 50);
  assert.ok(c.length <= 50 && !c.endsWith(' '));
  assert.equal(`${c} ${d}`, words(30), 'rien de perdu');
  assert.deepEqual(cutAt('short', 10), ['short', '']);
});

test('carte : la plus grande taille qui tient', () => {
  assert.equal(planCard('A short spell.').tier, 'n');
  assert.equal(planCard('x '.repeat(450)).tier, 's');
  assert.equal(planCard('x '.repeat(600)).tier, 'xs');
  const long = planCard(words(500));
  assert.equal(long.tier, 's');
  assert.ok(long.parts.length >= 2, 'cartes de suite');
  assert.equal(long.cut, false);
});

test('cartes de suite : tout le texte est gardé, chaque morceau tient sur sa carte', () => {
  const text = [words(120, 'alpha'), `**Hit:** ${words(200, 'beta')}`, words(90, 'gamma')].join('\n');
  const parts = splitText(text, 's');
  assert.ok(parts.length >= 2);
  assert.equal(plain(parts.join(' ')), plain(text), 'aucun mot perdu ni ajouté');
  assert.ok(textLines(parts[0], 's') <= TIERS.s.split + 1e-9, 'première carte');
  for (const p of parts.slice(1)) assert.ok(textLines(p, 's') <= TIERS.s.next + 1e-9, 'carte de suite');
  for (const p of parts) assert.equal((p.match(/\*\*/g) || []).length % 2, 0, 'gras refermé dans chaque morceau');
});

test('coupe nette : une carte, la mention a sa place', () => {
  const c = cutText(words(600), 'xs');
  assert.equal(c.cut, true);
  assert.ok(textLines(c.text, 'xs') <= TIERS.xs.split);
  assert.ok(words(600).startsWith(c.text));
  assert.deepEqual(cutText('Tiny.', 'xs'), { text: 'Tiny.', cut: false });
  const p = planCard(words(600), { cont: false });
  assert.equal(p.parts.length, 1);
  assert.equal(p.cut, true);
});

test('les sorts des quatre versions : un plan valable pour chacun', () => {
  assert.ok(SPELLS.length > 1000, 'données présentes');
  let split = 0;
  for (const x of SPELLS) {
    const text = [x.mat ? `_M : ${x.mat}_` : '', x.d || '', x.hl ? `**Emplacement supérieur.** ${x.hl}` : ''].filter(Boolean).join('\n');
    if (!text) continue;
    const p = planCard(text);
    assert.ok(p.parts.length >= 1 && p.parts.length <= 4, `${x.id} : ${p.parts.length} cartes`);
    assert.equal(plain(p.parts.join(' ')), plain(paragraphs(text).join(' ')), `${x.id} : texte complet`);
    if (p.parts.length > 1) split++;
    else assert.ok(textLines(p.parts[0], p.tier) <= TIERS[p.tier].first, `${x.id} : tient sur une carte`);
    const c = planCard(text, { cont: false });
    assert.equal(c.parts.length, 1, `${x.id} : une seule carte en coupe nette`);
  }
  assert.ok(split / SPELLS.length < 0.25, `au plus un sort sur quatre sur deux cartes (${split})`);
});

test('pages de 9 cartes', () => {
  assert.equal(PER_PAGE, 9);
  assert.deepEqual(paginate([]), []);
  const pages = paginate(Array.from({ length: 20 }, (_, i) => i));
  assert.deepEqual(pages.map((p) => p.length), [9, 9, 2]);
  assert.equal(pages[2][1], 19);
});

test('bloc de stats : sauvegardes, colonnes, FP', () => {
  const x = { ab: [10, 16, 14, 8, 12, 18], sv: 'DEX +7, WIS +6' };
  assert.deepEqual(saves(x), { STR: 0, DEX: 7, CON: 2, INT: -1, WIS: 6, CHA: 4 });
  assert.equal(saves({ ab: [8], sv: 'Str −2' }).STR, -2, 'signe moins typographique');
  assert.equal(saves({}).STR, 0);
  assert.equal(signed(3), '+3');
  assert.equal(signed(-1), '−1');
  const small = { tr: [['Keen Smell', 'x'.repeat(100)]], ac_: [['Bite', 'y'.repeat(200)]] };
  assert.ok(blockLength(small) > 300 && blockLength(small) < 400);
  assert.equal(autoColumns(small), 1);
  assert.equal(autoColumns({ ac_: [{ n: 'Breath', d: 'z'.repeat(2000) }] }), 2, 'objets { n, d } aussi');
  assert.equal(crLabel(0.125), '1/8');
  assert.equal(crLabel(0.5), '1/2');
  assert.equal(crLabel(12), '12');
  const dragon = JSON.parse(fs.readFileSync('web/data/srd-monstres.json', 'utf8')).find((m) => m.id === 'adult-black-dragon');
  assert.equal(saves(dragon).DEX, 7);
  assert.equal(autoColumns(dragon), 2);
});

test('aide-mémoire : première phrase d’une règle, emplacements', () => {
  assert.equal(firstSentence('When you take the Dash action, you gain extra movement. The increase equals your Speed.'), 'When you take the Dash action, you gain extra movement.');
  assert.equal(firstSentence('**Bold** start. Next.'), 'Bold start.');
  const long = firstSentence(`A ${words(60)} end.`, 80);
  assert.ok(long.length <= 80 && long.endsWith('…'));
  assert.equal(firstSentence(''), '');
  assert.deepEqual(slotRows({ slots: [{ level: 1, max: 4, extra: 1 }, { level: 2, max: 0 }], pact: { max: 0 } }), { rows: [{ level: 1, boxes: 5 }], pact: null });
  assert.deepEqual(slotRows({ slots: [], pact: { max: 2, level: 3 } }).pact, { level: 3, boxes: 2 });
  assert.deepEqual(slotRows(null), { rows: [], pact: null });
});

test('adresses d’impression et bouton', () => {
  const ctx = { cid: 'c1', href: ({ cid, view, id, rest, params }) => `#/c/${cid}/${view}/${id}/${rest.join('/')}${params ? `?${new URLSearchParams(params)}` : ''}`, esc: (s) => String(s).replace(/"/g, '&quot;'), icon: () => '<svg></svg>' };
  assert.equal(printHref(ctx, 'sorts', 'p1'), '#/c/c1/imprimer/sorts/p1');
  assert.equal(printHref(ctx, 'sorts', 'p1', { set: 'all' }), '#/c/c1/imprimer/sorts/p1?set=all');
  const b = printBtn(ctx, 'monstre', 'ogre', 'Imprimer');
  assert.match(b, /^<a class="btn sm" href="#\/c\/c1\/imprimer\/monstre\/ogre"><svg><\/svg><span>Imprimer<\/span><\/a>$/);
  assert.match(printBtn(ctx, 'rencontre', 'e1', '', { cls: 'iconbtn sm', aria: 'Imprimer "x"' }), /aria-label="Imprimer &quot;x&quot;"/);
});

// ------------------------------------------------------------ 2.8 (J9) : fiche complète
test('fiche complète : lignes estimées d’un texte, blocs rangés en feuilles sans couper un bloc', () => {
  assert.equal(ficheLines(''), 0);
  assert.equal(ficheLines('x'), 1);
  assert.equal(ficheLines('x'.repeat(FICHE.cpl + 1)), 2);
  assert.equal(ficheLines('a\nb'), 2.3, 'espace entre paragraphes');
  assert.equal(ficheLines('**gras**'), 1, 'le Markdown ne compte pas');
  const cap = FICHE.perCol * FICHE.cols;
  assert.deepEqual(packBlocks([]), []);
  assert.deepEqual(packBlocks([10, 20, 30]), [[0, 1, 2]], 'tout tient sur une feuille : fiche de deux pages');
  assert.deepEqual(packBlocks([cap - 10, 20, 5]), [[0], [1, 2]], 'un bloc qui ne tient plus passe à la feuille suivante');
  assert.deepEqual(packBlocks([cap * 2, 10]), [[0], [1]], 'un bloc trop long occupe sa feuille (il continue à l’impression)');
  assert.deepEqual(packBlocks([0, 10, null, 5]), [[1, 3]], 'blocs vides ignorés');
  assert.deepEqual(packBlocks([60, 60], 100), [[0], [1]]);
});

test('fiche complète : texte abrégé d’une aptitude, parties demandées', () => {
  assert.equal(shortText('Court.'), 'Court.');
  assert.equal(shortText('One two. Three four five. Six seven eight nine ten eleven.', 30), 'One two. Three four five.');
  assert.equal(shortText('**Bold.** Text here.\n\nSecond paragraph.', 100), 'Bold. Text here. Second paragraph.', 'paragraphes joints, sans Markdown');
  const long = shortText(`${'word '.repeat(80)}end.`, 60);
  assert.ok(long.length <= 60 && long.endsWith('…'), long);
  assert.ok(!/see also/i.test(shortText('Text.\nSee also: Other.', 200)));
  assert.deepEqual(FICHE_PARTS, ['feats', 'magic', 'inv', 'creatures', 'notes', 'chron']);
  assert.deepEqual(ficheParts({}), { feats: true, magic: true, inv: true, creatures: true, notes: true, chron: false }, 'la chronique se demande');
  assert.deepEqual(ficheParts({ fx_chron: true, fx_magic: false, fx_inv: 'x' }), { feats: true, magic: false, inv: true, creatures: true, notes: true, chron: true });
  assert.equal(printHref({ cid: 'c1', href: (o) => `#/c/${o.cid}/${o.view}/${o.id}/${o.rest.join('/')}` }, 'fiche', 'p1'), '#/c/c1/imprimer/fiche/p1');
});

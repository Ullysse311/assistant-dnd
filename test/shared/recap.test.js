// Bilan de la soirée (shared/recap.js) : distinctions (seuils, égalités, jamais blessantes), lignes retirées, totaux,
// texte du journal en français et en anglais, parité des textes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEXT, DISTINCTIONS, distinctionsOf, distinctionText, applyHidden, totalsOf, lineKeys, recapMarkdown, tr, fmtSpan, listOf, KEY_RE } from '../../shared/recap.js';

const P = (o) => ({ rolls: 0, d20: 0, avg: null, nat20: 0, nat1: 0, best: null, ...o });
const C = (o) => ({ dealt: 0, dealtRolls: 0, bigHit: null, taken: 0, falls: 0, alive: true, ...o });

test('textes : mêmes clés en français et en anglais, anglais sans français, une distinction = un titre et un texte', () => {
  assert.deepEqual(Object.keys(TEXT.fr).sort(), Object.keys(TEXT.en).sort());
  const flat = (v) => (typeof v === 'object' ? Object.values(v).join(' ') : v);
  for (const [k, v] of Object.entries(TEXT.en)) assert.doesNotMatch(flat(v), /[éèêàùçôîœ]|\b(le|la|les|des|une|pour|avec)\b/i, k);
  for (const [id] of DISTINCTIONS) for (const s of ['t', 'd']) assert.ok(TEXT.fr[`recap.dist.${id}.${s}`] && TEXT.en[`recap.dist.${id}.${s}`], `${id}.${s}`);
});

test('distinctions : meilleurs de chaque critère, égalités partagées, seuils', () => {
  const people = [
    P({ userId: 'a', name: 'Tobin', rolls: 9, d20: 6, avg: 12.5, nat20: 2, nat1: 0, best: { total: 27, label: 'Discrétion' } }),
    P({ userId: 'b', name: 'Saz', rolls: 6, d20: 5, avg: 9, nat20: 2, nat1: 3, best: { total: 19 } }),
  ];
  const chars = [C({ characterId: 'c1', name: 'Tobin', dealt: 30, dealtRolls: 3, bigHit: { total: 18 }, taken: 4 }), C({ characterId: 'c2', name: 'Saz', dealt: 12, dealtRolls: 2, bigHit: { total: 12 }, taken: 22, falls: 1 })];
  const D = distinctionsOf({ people, chars, quotes: [{ author: 'Saz' }, { author: 'Saz' }, { author: 'Tobin' }] });
  const by = Object.fromEntries(D.map((d) => [d.id, d]));
  assert.equal(by.thunder.who[0].name, 'Tobin'); assert.equal(by.thunder.n, 18);
  assert.deepEqual(by.stars.who.map((w) => w.name), ['Tobin', 'Saz'], 'égalité : les deux');
  assert.equal(by.rampart.who[0].name, 'Saz');
  assert.equal(by.storm.who[0].name, 'Tobin');
  assert.equal(by.peak.n, 27); assert.equal(by.peak.label, 'Discrétion');
  assert.equal(by.brink.who[0].name, 'Saz');
  assert.equal(by.mischief.who[0].name, 'Saz'); assert.equal(by.mischief.n, 3);
  assert.equal(by.voice.who[0].name, 'Saz'); assert.equal(by.voice.n, 2);
  assert.equal(D.length, 8, 'au plus huit distinctions : les dernières de l’ordre cèdent leur place');
  assert.ok(!by.steady && !by.tireless);
  const S = distinctionsOf({ people }).find((d) => d.id === 'steady');
  assert.equal(S.who[0].name, 'Tobin'); assert.equal(S.avg, 12.5);
  assert.ok(D.every((d) => d.key === `dist:${d.id}` && d.icon));
  // ordre fixe
  const order = DISTINCTIONS.map(([id]) => id);
  assert.deepEqual(D.map((d) => order.indexOf(d.id)), D.map((d) => order.indexOf(d.id)).sort((x, y) => x - y));
});

test('distinctions : jamais blessantes ni gratuites', () => {
  // rien sans données
  assert.deepEqual(distinctionsOf({}), []);
  // un seul joueur : pas de « main sûre » (comparaison), pas de « dés infatigables »
  const solo = distinctionsOf({ people: [P({ userId: 'a', name: 'A', rolls: 12, d20: 10, avg: 15, nat20: 0, nat1: 0, best: { total: 20 } })] });
  assert.ok(!solo.some((d) => d.id === 'steady' || d.id === 'tireless'));
  // moins de cinq d20 : pas de moyenne
  const few = distinctionsOf({ people: [P({ userId: 'a', name: 'A', d20: 4, avg: 18 }), P({ userId: 'b', name: 'B', d20: 9, avg: 8 })] });
  assert.ok(!few.some((d) => d.id === 'steady'));
  // un personnage mort n'a pas de « retour du seuil »
  assert.ok(!distinctionsOf({ chars: [C({ characterId: 'x', name: 'X', falls: 1, alive: false })] }).some((d) => d.id === 'brink'));
  // soins reçus : le plus soigné des vivants (un personnage mort n'est pas « entre de bonnes mains »)
  const mend = distinctionsOf({ chars: [C({ characterId: 'x', name: 'X', healed: 12 }), C({ characterId: 'y', name: 'Y', healed: 30, alive: false }), C({ characterId: 'z', name: 'Z' })] }).find((d) => d.id === 'mend');
  assert.deepEqual([mend.who.map((w) => w.name), mend.n, mend.icon], [['X'], 12, 'rcMend']);
  assert.equal(distinctionText(mend, 'fr').text, 'X : 12 PV rendus par les soins');
  assert.equal(distinctionText(mend, 'en').text, 'X: 12 HP restored by healing');
  // tempête d'acier : au moins deux jets de dégâts
  assert.ok(!distinctionsOf({ chars: [C({ characterId: 'x', name: 'X', dealt: 40, dealtRolls: 1, bigHit: { total: 40 } })] }).some((d) => d.id === 'storm'));
  // aucune distinction « pire moyenne » ; les dés farceurs sont dits avec bienveillance
  assert.ok(!Object.keys(TEXT.fr).some((k) => /worst|pire|cursed|maudit/i.test(k)));
  const m = distinctionText({ id: 'mischief', who: [{ name: 'Saz' }], n: 2 }, 'fr');
  assert.match(m.text, /Revanche/);
  assert.match(distinctionText({ id: 'mischief', who: [{ name: 'Saz' }], n: 2 }, 'en').text, /Rematch next session!/);
});

test('textes des distinctions : pluriels, listes de noms, nombres', () => {
  assert.equal(distinctionText({ id: 'stars', who: [{ name: 'Tobin' }], n: 1 }, 'fr').text, 'Tobin : un 20 naturel');
  assert.equal(distinctionText({ id: 'stars', who: [{ name: 'Tobin' }, { name: 'Saz' }], n: 2 }, 'fr').text, 'Tobin et Saz : 2 vingts naturels');
  assert.equal(distinctionText({ id: 'stars', who: [{ name: 'Tobin' }, { name: 'Saz' }], n: 2 }, 'en').text, 'Tobin and Saz: 2 natural 20s');
  assert.equal(distinctionText({ id: 'steady', who: [{ name: 'A' }], avg: 12.5 }, 'fr').text, 'A : 12,5 de moyenne au d20');
  assert.equal(distinctionText({ id: 'thunder', who: [{ name: 'A' }], n: 1200 }, 'en').text, 'A: 1,200 damage in a single roll');
  assert.equal(tr('fr', 'recap.md.rounds', { n: 1 }), '1 round');
  assert.equal(listOf(['A', 'B', 'C'], 'fr'), 'A, B et C');
  assert.equal(fmtSpan(185, 'fr'), '3 h 05'); assert.equal(fmtSpan(185, 'en'), '3 h 5 min'); assert.equal(fmtSpan(2 * 1440 + 180, 'fr'), '2 j 3 h');
});

const sample = () => ({
  session: { id: 's1', title: 'Soirée du pont', date: '2026-12-03' },
  time: { played: 205, paused: 20, world: 150 },
  rolls: { key: 'dice', total: 12, d20: 9, avg: 11.4, nat20: 2, nat1: 1, dealt: 31, withheld: 1, people: [{ key: 'roll:u1', userId: 'u1', name: 'Tobin', player: 'Julien', rolls: 8, d20: 6, avg: 12, nat20: 2, nat1: 0, best: { total: 25 } }] },
  combats: [{ key: 'combat:k1', id: 'k1', name: 'Pont de Roche', rounds: 4, foes: 3, defeated: [{ name: 'Goblin', n: 3, of: 3 }], defeatedTotal: 3 }],
  party: [{ key: 'pc:c1', characterId: 'c1', name: 'Tobin', player: 'Julien', taken: 14, healed: 9, falls: 1, death: { success: 2, failure: 1, nat20: 0, stable: 0 }, dealt: 31 }],
  loot: [{ key: 'loot:l1', id: 'l1', title: 'Coffre [chef]', gp: 50.5, items: [{ name: 'Potion of Healing', qty: 2 }], itemCount: 2 }],
  xp: [{ key: 'xp:c1', characterId: 'c1', name: 'Tobin', amount: 150 }, { key: 'xp:c2', characterId: 'c2', name: 'Saz', amount: 150 }],
  quests: [{ key: 'quest:q1', id: 'q1', title: 'La mine', status: 'done', before: 'active', change: 'status' }, { key: 'quest:q2', id: 'q2', title: 'Le pont', status: 'open', change: 'new' }],
  quotes: [{ key: 'quote:x', id: 'x', text: 'On ne lance pas de @gobelin *sur* un pont', author: 'Tobin' }],
  distinctions: [{ key: 'dist:stars', id: 'stars', who: [{ name: 'Tobin' }], n: 2 }],
});

test('lignes retirées : clés, copie sans les lignes, totaux recalculés', () => {
  const r = sample();
  const keys = lineKeys(r);
  assert.ok(keys.includes('dice') && keys.includes('loot:l1') && keys.includes('dist:stars') && keys.includes('pc:c1'));
  assert.ok(keys.every((k) => KEY_RE.test(k)));
  assert.deepEqual(totalsOf(r), { rolls: 12, nat20: 2, nat1: 1, avg: 11.4, dealt: 31, taken: 14, healed: 9, defeated: 3, rounds: 4, gold: 50.5, items: 2, xp: 300, played: 205 });
  const h = applyHidden(r, ['loot:l1', 'dice', 'xp:c2', 'world', 'dist:stars']);
  assert.equal(h.loot.length, 0); assert.equal(h.xp.length, 1); assert.equal(h.distinctions.length, 0); assert.equal(h.time.world, null);
  assert.equal(h.rolls.total, null); assert.equal(h.rolls.people.length, 1, 'les lignes par joueur restent');
  const t = totalsOf(h);
  assert.equal(t.gold, null); assert.equal(t.rolls, null); assert.equal(t.xp, 150);
  assert.equal(r.loot.length, 1, 'l’original n’est pas touché');
});

test('citation retirée : la « Voix de la soirée » est recomptée sur les citations gardées', () => {
  const r = sample();
  r.quotes = [
    { key: 'quote:a', id: 'a', text: 'Un', author: 'Tobin' },
    { key: 'quote:b', id: 'b', text: 'Deux', author: 'Tobin' },
    { key: 'quote:c', id: 'c', text: 'Trois', author: 'Saz' },
  ];
  r.distinctions = [...r.distinctions, ...distinctionsOf({ quotes: r.quotes })];
  const voice = (x) => x.distinctions.find((d) => d.id === 'voice');
  assert.deepEqual(voice(r).who.map((w) => w.name), ['Tobin']); assert.equal(voice(r).n, 2);
  const one = applyHidden(r, ['quote:a']);
  assert.deepEqual(voice(one).who.map((w) => w.name).sort(), ['Saz', 'Tobin'], 'égalité après retrait : les deux');
  assert.equal(voice(one).n, 1);
  assert.equal(one.distinctions.find((d) => d.id === 'stars').n, 2, 'les autres distinctions ne bougent pas');
  const solo = applyHidden(r, ['quote:a', 'quote:b']);
  assert.deepEqual(voice(solo).who.map((w) => w.name), ['Saz']); assert.equal(voice(solo).n, 1);
  const none = applyHidden(r, ['quote:a', 'quote:b', 'quote:c']);
  assert.equal(voice(none), undefined, 'plus de citation, plus de distinction');
  assert.ok(!applyHidden(r, ['quote:c', 'dist:voice']).distinctions.some((d) => d.id === 'voice'), 'retirée à la main, elle ne revient pas');
  assert.equal(voice(applyHidden(r, ['dice'])).n, 2, 'sans citation retirée, rien ne change');
});

test('texte du journal : français (termes de jeu bilingues), anglais sans français, liens, échappement', () => {
  const fr = recapMarkdown(sample(), 'fr', { date: 'jeudi 3 décembre 2026' });
  assert.match(fr, /^## Bilan de la session — Soirée du pont/);
  assert.match(fr, /\*jeudi 3 décembre 2026 · 3 h 25 de jeu · pauses : 20 min · 2 h 30 passés dans le monde\*/);
  assert.match(fr, /- \*\*Faveur des étoiles\*\* — Tobin : 2 vingts naturels/);
  assert.match(fr, /Death Saving Throws \(jets de sauvegarde contre la mort\) : 2 succès, 1 échec\b/);
  assert.match(fr, /Tobin : 14 dégâts subis · 9 PV rendus par les soins · une chute à 0 PV/);
  assert.match(fr, /\[\[entry:l1\|Coffre  chef\]\] : 50,5 po · Potion of Healing ×2/);
  assert.match(fr, /\[\[entry:q1\|La mine\]\] : en cours → terminée/);
  assert.match(fr, /\[\[entry:q2\|Le pont\]\] : nouvelle quête/);
  assert.match(fr, /> « On ne lance pas de @⁠gobelin \\\*sur\\\* un pont » — Tobin/, 'mention neutralisée, Markdown échappé');
  assert.match(fr, /Un joueur garde ses statistiques de dés pour lui/);
  assert.match(fr, /300 XP au total/);
  const en = recapMarkdown(sample(), 'en', { date: 'Thursday 3 December 2026' });
  assert.match(en, /^## Session recap — Soirée du pont/);
  assert.match(en, /Tobin: 2 natural 20s/);
  assert.match(en, /Death Saving Throws: 2 successes, 1 failure\b/);
  assert.match(en, /Tobin: 14 damage taken · 9 HP restored by healing · dropped to 0 HP once/);
  assert.match(en, /50.5 gp/);
  const enText = en.replace(/Soirée du pont|Coffre {2}chef|La mine|Le pont|On ne lance pas de @⁠gobelin \\\*sur\\\* un pont/g, '');
  assert.doesNotMatch(enText, /[éèêàùçôîœ]| po\b|\bvaincus\b|\bjets\b/);
});

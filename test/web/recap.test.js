// Bilan de la soirée et statistiques de la compagnie : logique pure du client (views/_bilan-logic.js), sans navigateur
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toggleHidden, tilesOf, tileValue, recapIsEmpty, pickSession, niceMax, ticksOf, barPath, hbarPath, labelEvery, barChart, lineChart, hbarChart, statsSeries, sessionName } from '../../web/src/views/_bilan-logic.js';
import { applyHidden } from '../../shared/recap.js';
import recapDict from '../../web/src/i18n/parts/recap.js';
import { TEXT } from '../../shared/recap.js';

const recap = () => ({
  session: { id: 's1', title: 'La crypte', date: '2026-12-05' },
  time: { played: 150, paused: 10, world: 480 },
  rolls: { key: 'dice', total: 42, d20: 30, avg: 11.2, nat20: 3, nat1: 2, dealt: 87, people: [{ key: 'roll:u1', name: 'Tobin', rolls: 20 }], withheld: 1 },
  combats: [{ key: 'combat:c1', name: 'Embuscade', rounds: 4, defeated: [{ name: 'Goblin', n: 3, of: 3 }], defeatedTotal: 3 }],
  party: [{ key: 'pc:c1', characterId: 'c1', name: 'Tobin', taken: 20, healed: 5, falls: 1 }], loot: [{ key: 'loot:l1', id: 'l1', title: 'Coffre', gp: 50.5, items: [], itemCount: 2 }],
  xp: [{ key: 'xp:c1', characterId: 'c1', name: 'Tobin', amount: 150 }], quests: [], quotes: [], distinctions: [],
});

test('lignes retirées : un toucher retire, un second remet, sans doublon', () => {
  assert.deepEqual(toggleHidden([], 'dice'), ['dice']);
  assert.deepEqual(toggleHidden(['dice', 'loot:l1'], 'dice'), ['loot:l1']);
  assert.deepEqual(toggleHidden(undefined, 'time'), ['time']);
  assert.deepEqual(toggleHidden(['a:1', 'a:1'], 'b:2').sort(), ['a:1', 'b:2']);
});

test('tuiles : ordre, données absentes ou retirées écartées, mise en forme', () => {
  const r = recap();
  // les six premières (écran de table) : temps, 20 et 1 naturels, dégâts infligés, vaincus, or
  assert.deepEqual(tilesOf(r).map((x) => x.id), ['played', 'nat20', 'nat1', 'dealt', 'defeated', 'gold', 'rolls', 'taken', 'healed', 'xp']);
  assert.deepEqual(tilesOf(r).filter((x) => x.id === 'taken' || x.id === 'healed').map((x) => x.value), [20, 5]);
  // dés et temps retirés par le MJ : les tuiles correspondantes disparaissent ; butin retiré : plus d'or ; personnage
  // retiré : ni dégâts subis ni soins
  const h = applyHidden(r, ['dice', 'time', 'loot:l1', 'pc:c1']);
  assert.deepEqual(tilesOf(h).map((x) => x.id), ['defeated', 'xp']);
  assert.deepEqual(tilesOf({ session: {}, rolls: {}, time: {} }), []);
  const fmt = (v, o) => new Intl.NumberFormat('fr-FR', o).format(v);
  assert.equal(tileValue({ kind: 'span', value: 150 }, 'fr', fmt), '2 h 30');
  assert.equal(tileValue({ kind: 'gold', value: 50.5 }, 'fr', fmt), '50,5');
  assert.equal(tileValue({ kind: 'avg', value: 11.25 }, 'en', (v, o) => new Intl.NumberFormat('en-GB', o).format(v)), '11.3');
});

test('bilan vide et choix de la soirée', () => {
  assert.equal(recapIsEmpty(null), true);
  assert.equal(recapIsEmpty({ rolls: { total: 0, people: [] }, combats: [], loot: [] }), true);
  assert.equal(recapIsEmpty(recap()), false);
  const items = [{ sessionId: 'b' }, { sessionId: 'a' }];
  assert.equal(pickSession(items, 'a').sessionId, 'a');
  assert.equal(pickSession(items, 'zz').sessionId, 'b');
  assert.equal(pickSession(items, undefined).sessionId, 'b');
  assert.equal(pickSession([], 'a'), null);
});

test('axes : bornes rondes et graduations entières', () => {
  assert.deepEqual([0, 1, 3, 7, 12, 24, 49, 130].map(niceMax), [1, 1, 5, 10, 20, 25, 50, 200]);
  assert.deepEqual(ticksOf(10), [0, 5, 10]);
  assert.deepEqual(ticksOf(1), [0, 1]);
  assert.deepEqual(ticksOf(1, false), [0, 0.5, 1]);
  const show = labelEvery(30, 10);
  const shown = Array.from({ length: 30 }, (_, i) => i).filter(show);
  assert.ok(shown.length <= 11 && shown.includes(29) && shown.includes(0));
});

test('barres : extrémité arrondie (4 px au plus), posée sur la ligne de base', () => {
  const d = barPath(10, 20, 20, 80);
  assert.match(d, /^M10 100V24Q10 20 14 20H26Q30 20 30 24V100Z$/);
  assert.equal(barPath(0, 0, 10, 0), '');
  // barre très basse : le rayon ne dépasse pas la hauteur
  assert.match(barPath(0, 98, 20, 2), /^M0 100V100Q0 98 2 98/);
  assert.match(hbarPath(100, 10, 50, 18), /^M100 10H146Q150 10 150 14V24Q150 28 146 28H100Z$/);
});

test('histogramme : une barre par valeur, infobulles, nom accessible, texte échappé', () => {
  const pts = [{ label: '1', value: 12 }, { label: '2', value: 0 }, { label: '3<x>', value: 30, title: 'Soirée 3 — <script> : 30' }];
  const svg = barChart(pts, { title: 'Jets "publics"', id: 'c1' });
  assert.match(svg, /^<svg class="rc-chart" viewBox="0 0 360 170" role="img" aria-labelledby="c1-t"/);
  assert.equal((svg.match(/class="rc-bar"/g) || []).length, 2, 'pas de barre pour 0');
  assert.equal((svg.match(/<g class="rc-mark"><title>/g) || []).length, 3, 'une infobulle par soirée');
  assert.ok(!svg.includes('<script>') && svg.includes('&lt;script&gt;') && svg.includes('3&lt;x&gt;'));
  assert.ok(svg.includes('Jets &quot;publics&quot;'));
  assert.ok(!/fill="#|stroke="#/.test(svg), 'couleurs du thème (classes CSS), pas de couleur en dur');
  // étiquettes directes choisies : la plus haute et la dernière (ici la même), pas une par barre
  assert.equal((svg.match(/class="rc-val"/g) || []).length, 1);
});

test('courbe : une soirée sans d20 coupe la ligne ; repère de la moyenne attendue', () => {
  const pts = [{ label: '1', value: 9 }, { label: '2', value: 12 }, { label: '3', value: null }, { label: '4', value: 11 }, { label: '5', value: 10 }];
  const svg = lineChart(pts, { title: 'Moyenne', ref: 10.5, refLabel: 'attendu : 10,5', id: 'l1' });
  const path = svg.match(/class="rc-path" d="([^"]+)"/)[1];
  assert.equal((path.match(/M/g) || []).length, 2, 'deux morceaux de courbe');
  assert.equal((svg.match(/class="rc-dot"/g) || []).length, 4);
  assert.match(svg, /class="rc-ref"/);
  assert.ok(svg.includes('attendu : 10,5'));
  assert.ok(svg.includes('3 : —'), 'infobulle de la soirée sans valeur');
  // aucune valeur : pas de courbe, pas d'erreur
  assert.doesNotMatch(lineChart([{ label: '1', value: null }], { ref: 10.5 }), /rc-path/);
});

test('barres horizontales : noms longs coupés, nom entier dans l’infobulle', () => {
  const svg = hbarChart([{ label: 'Bartholomew the Unbreakable', value: 120 }, { label: 'Tobin', value: 40 }, { label: 'Rien', value: null }], { title: 'Dégâts', id: 'h1' });
  assert.equal((svg.match(/class="rc-bar"/g) || []).length, 2);
  assert.ok(svg.includes('Bartholomew th…'));
  assert.ok(svg.includes('<title>Bartholomew the Unbreakable : 120</title>'));
  assert.ok(!svg.includes('Rien'));
});

test('séries des statistiques : un point par soirée, moyenne absente sans d20', () => {
  const S = statsSeries({ sessions: [{ number: 1, rolls: 10, d20: 6, avg: 11, defeated: 2, minutes: 180, dealt: 41, gold: 12.5 }, { number: 2, rolls: 3, d20: 0, avg: null, defeated: 0, minutes: 60 }] });
  assert.deepEqual(S.rolls.map((p) => [p.label, p.value]), [['1', 10], ['2', 3]]);
  assert.deepEqual(S.avg.map((p) => p.value), [11, null]);
  assert.deepEqual(S.minutes.map((p) => p.value), [180, 60]);
  assert.deepEqual(S.dealt.map((p) => p.value), [41, 0]);
  assert.deepEqual(S.gold.map((p) => p.value), [12.5, 0]);
  assert.deepEqual(statsSeries(null).rolls, []);
});

test('nom d’une soirée dans les graphiques : numéro ajouté, jamais répété', () => {
  const t = (k, v) => `Soirée ${v.n}`;
  assert.equal(sessionName({ number: 3, title: 'Le pont' }, t), 'Soirée 3 — Le pont');
  assert.equal(sessionName({ number: 2, title: 'Session 2 — La plage' }, t), 'Session 2 — La plage');
  assert.equal(sessionName({ number: 1, title: 'Les 12 marches' }, t), 'Soirée 1 — Les 12 marches', '12 ne contient pas 1');
  assert.equal(sessionName({ title: 'Sans numéro' }, t), 'Sans numéro');
});

test('dictionnaire du client : reprend tous les textes du bilan (mêmes clés que shared/recap.js)', () => {
  for (const l of ['fr', 'en']) for (const k of Object.keys(TEXT[l])) assert.deepEqual(recapDict[l][k], TEXT[l][k], `${l} ${k}`);
  assert.equal(recapDict.fr['nav.bilan'], 'Bilans de session');
  assert.equal(recapDict.en['recap.tab.stats'], 'Party statistics');
});

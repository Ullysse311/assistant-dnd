// Plateau de jeu des cartes 2.2 : dessin des jetons, gabarits et règle (SVG sans état, servi à la carte et à l'écran de
// table), sans navigateur
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gridInfo, rleEncode } from '../../shared/mapdata.js';
import { tokenFace, tokensSvg, templatesSvg, rulerSvg, tokensBox, hpRing, shortName, exportBoardSvg } from '../../web/src/views/_carte-tokens.js';

const sq = gridInfo({ kind: 'square', cols: 20, rows: 20, cell: 10 });
const m = { ...sq, width: 200, height: 200 };

test('jeton : couleur, initiales ou pictogramme, tour en cours, caché, PV et états en badge', () => {
  const pc = tokenFace({ k: 'pc', name: 'Tobin « Lefty » Sinistrel', color: 'green' }, { turn: true, name: true });
  assert.match(pc, /fill="#2e7d32"/, 'couleur du joueur');
  assert.match(pc, />TL</, 'initiales sans la ponctuation');
  assert.match(pc, /ct-tok-turn/, 'tour en cours cerclé');
  assert.match(pc, />Tobin</, 'nom court sous le jeton');
  const trap = tokenFace({ k: 'trap', name: 'Fosse', hidden: true }, { hidden: true });
  assert.ok(!/>FO</.test(trap) && /<path d="M/.test(trap), 'pictogramme pour un piège');
  assert.match(trap, /stroke-dasharray="9 6"/, 'caché : contour en pointillés et œil barré');
  const hurt = tokenFace({ k: 'monster', name: 'Ogre' }, { hp: hpRing({ hp: { current: 20, max: 59 } }), conds: 2 });
  assert.match(hurt, /stroke="#e0a100"/, 'PV sous la moitié : anneau orangé');
  assert.match(hurt, />2</, 'nombre d’états');
  const down = tokenFace({ k: 'monster', name: 'Gobelin 1' }, { hp: hpRing({ hpState: 'dead' }) });
  assert.match(down, /M24 24L76 76/, 'vaincu : croix');
  // échappement : un nom de joueur reste une donnée
  assert.ok(!tokenFace({ k: 'npc', name: '<img src=x onerror=alert(1)>' }, { name: true }).includes('<img'));
});

test('PV en anneau : chiffres connus, sinon l’état en mots ; rien sans information', () => {
  assert.deepEqual(hpRing({ hp: { current: 10, max: 10 } }), { pct: 1, tone: 'ok', down: false });
  assert.equal(hpRing({ hpState: 'bloodied' }).tone, 'warn');
  assert.equal(hpRing({ hpState: 'down' }).down, true);
  assert.equal(hpRing({}), null);
  assert.equal(hpRing(null), null);
});

test('noms courts, jetons à leur taille, cadre des jetons', () => {
  assert.equal(shortName('Goblin Warrior 2'), 'Goblin 2');
  assert.equal(shortName('Tobin « Lefty » Sinistrel'), 'Tobin');
  assert.equal(shortName('Ogre'), 'Ogre');
  assert.equal(shortName('Abcdefghijklmnopqrstuvwxyz'), 'Abcdefghijk…');
  const svg = tokensSvg(m, [{ id: 'a', k: 'monster', name: 'Ogre', x: 50, y: 50, size: 'L' }, { id: 'b', k: 'pc', name: 'Tobin', x: 15, y: 15, size: 'M' }]);
  const sizes = [...svg.matchAll(/<svg x="[^"]+" y="[^"]+" width="([\d.]+)"/g)].map((x) => Number(x[1]));
  assert.deepEqual(sizes, [18.4, 9.2], 'un Grand fait deux cases de large');
  const box = tokensBox(m, [{ x: 50, y: 50, size: 'L' }, { x: 15, y: 15, size: 'M' }]);
  assert.ok(box.x0 < 15 && box.x1 > 50 && box.y1 > 50);
  assert.equal(tokensBox(m, []), null);
});

test('gabarits et règle : cases touchées teintées, étiquette, brouillon en pointillés', () => {
  const svg = templatesSvg(m, [{ id: 'g', shape: 'sphere', x: 105, y: 105, size: 10 }], { label: () => '10 ft', draft: { id: 'd', shape: 'cone', x: 50, y: 50, dir: 0, size: 15 } });
  assert.equal((svg.match(/class="ct-tpl/g) || []).length, 2);
  assert.match(svg, /ct-tpl draft/);
  assert.match(svg, />10 ft</);
  assert.match(svg, /<circle cx="105" cy="105" r="20"/, 'sphère de 10 pieds = 2 cases de rayon');
  const r = rulerSvg(m, 0, 23, '4 sq · 20 ft');
  assert.match(r, /ct-ruler/);
  assert.match(r, />4 sq · 20 ft</);
  assert.equal(rulerSvg(m, -1, 3, 'x'), '');
});

test('export PNG du plateau : le MJ a tout (cachés marqués, PV) ; un export pour les joueurs jamais un jeton caché', () => {
  // brouillard : seule la première rangée de cases est révélée
  const mapData = { grid: { kind: 'square', cols: 20, rows: 20, cell: 10, cells: rleEncode('.'.repeat(400)) }, fog: { on: true, rev: rleEncode('r'.repeat(20) + 'h'.repeat(380)) } };
  const board = {
    tokens: [
      { id: 'pc', k: 'pc', name: 'Tobin', x: 105, y: 105, size: 'S', color: 'green' }, // personnage sous le brouillard : montré
      { id: 'gob', k: 'monster', name: 'Gobelin', x: 15, y: 5, size: 'S', combatantId: 'c1' },
      { id: 'amb', k: 'monster', name: 'Embuscade', x: 25, y: 5, hidden: true },
      { id: 'boss', k: 'monster', name: 'Assassin', x: 35, y: 5, combatantId: 'c2' }, // combattant caché
      { id: 'chest', k: 'treasure', name: 'Coffre', x: 155, y: 155 }, // sous le brouillard
    ],
    templates: [{ id: 'tp', shape: 'sphere', x: 50, y: 5, size: 10 }],
  };
  const count = (svg) => (svg.match(/viewBox="0 0 100 100"/g) || []).length;
  const EYE_OFF = 'M5 86q9-9 18 0q-9 9-18 0zM6 78l16 16';
  const face = (t) => (t.id === 'gob' ? { hp: hpRing({ hp: { current: 2, max: 7 } }), conds: 1 } : {});
  const gm = exportBoardSvg(m, board, { full: true, mapData, hiddenCombatants: ['c2'], face, label: () => 'Sphère 10 ft' });
  assert.equal(count(gm), 5, 'le MJ : tous les jetons');
  assert.ok(gm.includes(EYE_OFF), 'jeton caché marqué comme à l’écran');
  assert.match(gm, /rotate\(-90 50 50\)/, 'PV du gobelin en anneau');
  assert.match(gm, /class="ct-tpl/, 'gabarit');
  assert.match(gm, />Tobin</, 'nom du personnage');
  assert.ok(gm.indexOf('>TO<') > gm.indexOf('>GO<'), 'personnages dessinés au-dessus des créatures');
  const players = exportBoardSvg(m, board, { full: false, mapData, hiddenCombatants: ['c2'], face, label: () => 'Sphère 10 ft' });
  assert.equal(count(players), 2, 'pour les joueurs : le personnage et le gobelin révélé seulement');
  assert.ok(!players.includes(EYE_OFF) && !/>EM<|>AS<|Coffre/.test(players), 'ni caché, ni combattant caché, ni jeton sous le brouillard');
  assert.ok(!/rotate\(-90 50 50\)/.test(players) && !players.includes('cx="86" cy="14"'), 'ni PV ni états des créatures');
  assert.match(players, /class="ct-tpl/, 'les gabarits montrés à la table restent');
  assert.equal(exportBoardSvg(m, null, { full: true }), '');
});

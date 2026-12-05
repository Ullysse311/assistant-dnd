// Plateau de jeu des cartes 2.2 : dessin des jetons, gabarits et règle (SVG sans état, servi à la carte et à l'écran de
// table), sans navigateur
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gridInfo } from '../../shared/mapdata.js';
import { tokenFace, tokensSvg, templatesSvg, rulerSvg, tokensBox, hpRing, shortName } from '../../web/src/views/_carte-tokens.js';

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

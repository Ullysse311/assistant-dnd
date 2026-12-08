// Présence vivante (3.0, VP43, chantier combat-direct) : logique pure de la barre des portraits et des curseurs de
// chacun (web/src/views/_presence-barre-logic.js) : ordre, portrait du personnage à la table, halos « écrit » et
// « lance les dés », écran regardé (fiche nommée, « ta fiche »), curseurs frais sans le mien, réglage par défaut.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barreModele, ouTexte, curseursFrais, curseurParDefaut, couleurDe, HALO_DES_MS } from '../../web/src/views/_presence-barre-logic.js';
import { COLORS, playerColor } from '../../shared/board.js';

const users = [
  { id: 'u-pip', name: 'Pip', gm: false, screens: [{ view: 'fiche', id: 'c-brin' }], typing: [] },
  { id: 'u-mj', name: 'Maître', gm: true, screens: [{ view: 'combat' }], typing: ['e-fil'] },
  { id: 'u-ana', name: 'Ana', gm: false, screens: [], typing: [] },
];
const persos = [
  { id: 'c-pip1', name: 'Fenouil', ownerId: 'u-pip', status: 'active', portrait: 'as-1' },
  { id: 'c-pip2', name: 'Cardamome', ownerId: 'u-pip', status: 'active', portrait: null },
  { id: 'c-brin', name: 'Brin', ownerId: 'moi', status: 'active', mine: true },
  { id: 'c-ana', name: 'Aube', ownerId: 'u-ana', status: 'active' },
  { id: 'c-vieux', name: 'Ancien', ownerId: 'u-ana', status: 'retired' },
];
const session = { data: { status: 'live', characters: ['c-pip1', 'c-brin'] } };

test('barre : le MJ en tête puis par nom ; couleur du jeton ; portrait du personnage à la table', () => {
  const b = barreModele({ users, persos, session, maintenant: 1000 });
  assert.deepEqual(b.map((p) => p.id), ['u-mj', 'u-ana', 'u-pip']);
  const pip = b.find((p) => p.id === 'u-pip');
  assert.equal(pip.perso, 'Fenouil', 'le personnage à la session, parmi ses deux');
  assert.equal(pip.portrait, 'as-1');
  assert.equal(pip.initiales, 'FE');
  assert.equal(pip.couleur, COLORS[playerColor('u-pip')]);
  const ana = b.find((p) => p.id === 'u-ana');
  assert.equal(ana.perso, 'Aube', 'son seul personnage actif (le retiré ne compte pas)');
  assert.equal(ana.portrait, null);
  assert.equal(b[0].mj, true);
  assert.equal(b[0].perso, null);
  assert.equal(b[0].initiales, 'MA');
  // sans session ni personnage : initiales du nom
  assert.equal(barreModele({ users: [{ id: 'x', name: 'Zoé Lune' }] })[0].initiales, 'ZL');
  // entrées étranges ignorées
  assert.deepEqual(barreModele({ users: [null, { name: 'sans id' }] }), []);
  assert.deepEqual(barreModele({ users: 'nope' }), []);
});

test('halos : « écrit » selon la présence, « lance les dés » pendant HALO_DES_MS après un jet reçu', () => {
  const t0 = 50_000;
  const des = new Map([['u-ana', t0 - 100], ['u-pip', t0 - HALO_DES_MS - 1]]);
  const b = barreModele({ users, persos, session, des, maintenant: t0 });
  const by = Object.fromEntries(b.map((p) => [p.id, p]));
  assert.equal(by['u-mj'].ecrit, true);
  assert.equal(by['u-ana'].ecrit, false);
  assert.equal(by['u-ana'].lance, true);
  assert.equal(by['u-pip'].lance, false, 'halo éteint après le délai');
  assert.equal(by['u-mj'].lance, false, 'aucun jet reçu (un jet secret ne part pas aux autres)');
});

test('écran regardé : la fiche nommée, « ta fiche », un écran commun, rien pour un écran tu', () => {
  const b = barreModele({ users: [...users, { id: 'u-lu', name: 'Lu', screens: [{ view: 'fiche', id: 'c-ana' }] }, { id: 'u-zz', name: 'Zz', screens: [{ view: 'fiche', id: 'inconnu' }] }], persos, session });
  const by = Object.fromEntries(b.map((p) => [p.id, p]));
  const lib = (v) => ({ combat: 'Combat', fiche: 'Fiche' }[v] || '');
  assert.deepEqual(ouTexte(by['u-pip'], lib), { cle: 'pb.onMySheet', vars: {} });
  assert.deepEqual(ouTexte(by['u-lu'], lib), { cle: 'pb.onSheet', vars: { name: 'Aube' } });
  assert.deepEqual(ouTexte(by['u-mj'], lib), { cle: 'pb.on', vars: { view: 'Combat' } }, 'le MJ : l’écran commun seulement');
  assert.deepEqual(ouTexte(by['u-zz'], lib), { cle: 'pb.on', vars: { view: 'Fiche' } }, 'personnage illisible : l’écran sans le nom');
  assert.equal(ouTexte(by['u-ana'], lib), null);
  assert.equal(ouTexte({ ecran: { view: 'inconnu' } }, lib), null);
});

test('curseurs : frais seulement, jamais le mien, à la couleur de chacun, le plus récent en dernier', () => {
  const now = 100_000;
  const map = {
    'u-ana': { x: 0.2, y: 0.3, name: 'Ana', at: now - 500 },
    'u-pip': { x: 0.5, y: 0.5, name: 'Pip', at: now - 100 },
    moi: { x: 0.1, y: 0.1, name: 'Moi', at: now - 50 },
    'u-vieux': { x: 0.9, y: 0.9, name: 'Vieux', at: now - 20_000 },
    'u-cass': { x: 'a', y: 1, at: now },
  };
  const c = curseursFrais(map, 'moi', 10_000, now);
  assert.deepEqual(c.map((x) => x.by), ['u-ana', 'u-pip']);
  assert.equal(c[1].couleur, couleurDe('u-pip'));
  assert.equal(c[0].name, 'Ana');
  assert.deepEqual(curseursFrais(null, 'moi', 10_000, now), []);
});

test('curseur par défaut : montré par un joueur, pas par un MJ (il pourrait pointer un secret), jamais par un invité', () => {
  assert.equal(curseurParDefaut('player'), true);
  assert.equal(curseurParDefaut('gm'), false);
  assert.equal(curseurParDefaut('guest'), false);
  assert.equal(curseurParDefaut(null), false);
  assert.match(couleurDe('n’importe'), /^#[0-9a-f]{6}$/i);
});

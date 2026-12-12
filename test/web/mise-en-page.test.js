// 3.0 (UX3, UX4) : choix de la mise en page selon la fenêtre (web/src/core/mise-en-page.js) — paliers téléphone /
// tablette / PC, téléphone en paysage, colonnes de la fiche (ordre du joueur gardé), wiki maître-détail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tierOf, tier, isLandscapePhone, ficheColumns, FICHE_COLS, FICHE_PC, wikiSplit, BREAKS, watchTier } from '../../web/src/core/mise-en-page.js';

test('paliers : téléphone sous 768 px, tablette jusqu’à 1179 px, PC dès 1180 px ; téléphone en paysage reste téléphone', () => {
  assert.deepEqual(BREAKS, { tablet: 768, pc: 1180 });
  assert.equal(tierOf(390, 844), 'phone');
  assert.equal(tierOf(767, 1024), 'phone');
  assert.equal(tierOf(768, 1024), 'tablet', 'tablette en portrait');
  assert.equal(tierOf(1024, 768), 'tablet', 'tablette en paysage');
  assert.equal(tierOf(1179, 800), 'tablet');
  assert.equal(tierOf(1180, 800), 'pc');
  assert.equal(tierOf(1366, 768), 'pc');
  assert.equal(tierOf(1920, 400), 'pc', 'une fenêtre de PC basse reste un PC');
  assert.equal(tierOf(844, 390), 'phone', 'téléphone en paysage : pas une tablette');
  assert.equal(tierOf(932, 430), 'phone');
  assert.equal(tierOf(1024), 'tablet', 'hauteur inconnue : la largeur décide');
  assert.equal(tierOf('abc'), 'phone');
  assert.equal(tier(), 'phone', 'sous Node (pas de fenêtre) : téléphone');
  watchTier(() => assert.fail('pas de fenêtre : jamais appelé'));
});

test('téléphone en paysage : peu de hauteur, plus large que haut, moins large qu’un PC', () => {
  assert.equal(isLandscapePhone(844, 390), true);
  assert.equal(isLandscapePhone(667, 375), true);
  assert.equal(isLandscapePhone(390, 844), false, 'portrait');
  assert.equal(isLandscapePhone(1024, 768), false, 'tablette');
  assert.equal(isLandscapePhone(1366, 450), false, 'PC bas');
  assert.equal(isLandscapePhone(844, 0), false);
});

const IDS = ['abil', 'skills', 'atks', 'actfeats', 'magic', 'equip', 'res', 'bonuses', 'details', 'feats', 'xp', 'chron', 'rest', 'creatures', 'say'];

test('fiche au PC (4.0 premium-finitions) : la bande des caractéristiques, puis deux colonnes ; toutes les sections une seule fois', () => {
  const cols = ficheColumns('pc', IDS);
  assert.deepEqual(cols.map((c) => c.id), ['bande', 'id', 'combat']);
  assert.deepEqual(cols[0].ids, ['abil'], 'caractéristiques sur toute la largeur');
  assert.deepEqual(cols[1].ids, ['skills', 'feats', 'bonuses', 'details', 'xp', 'chron'], 'compétences et détail à gauche');
  assert.deepEqual(cols[2].ids, ['atks', 'res', 'actfeats', 'magic', 'equip', 'rest', 'creatures', 'say'], 'attaques, ressources, sorts, équipement à droite (prototype)');
  assert.deepEqual(cols.flatMap((c) => c.ids).sort(), [...IDS].sort(), 'rien ne disparaît, rien n’est doublé');
  for (const id of IDS) assert.ok(FICHE_COLS[id] && FICHE_PC[id], `${id} a sa colonne`);
});

test('fiche à la tablette : deux colonnes (combat puis sorts et sac, identité) ; au téléphone : une colonne, ordre inchangé', () => {
  const cols = ficheColumns('tablet', IDS);
  assert.deepEqual(cols.map((c) => c.id), ['combat', 'id']);
  assert.deepEqual(cols[0].ids, ['atks', 'actfeats', 'rest', 'say', 'creatures', 'magic', 'res', 'equip']);
  assert.deepEqual(cols.flatMap((c) => c.ids).sort(), [...IDS].sort());
  assert.equal(ficheColumns('phone', IDS), null);
  assert.equal(ficheColumns(undefined, IDS), null);
});

test('fiche : l’ordre choisi par le joueur est gardé dans chaque colonne ; une section inconnue va avec le combat', () => {
  const mine = ['xp', 'equip', 'abil', 'say', 'atks', 'magic', 'nouvelle'];
  const tab = ficheColumns('tablet', mine, { custom: true });
  assert.deepEqual(tab[1].ids, ['xp', 'abil'], 'XP avant les caractéristiques : choix du joueur');
  assert.deepEqual(tab[0].ids, ['say', 'atks', 'nouvelle', 'equip', 'magic']);
  const cols = ficheColumns('pc', mine, { custom: true });
  assert.deepEqual(cols[0].ids, ['abil']);
  assert.deepEqual(cols[1].ids, ['xp']);
  assert.deepEqual(cols[2].ids, ['equip', 'say', 'atks', 'magic', 'nouvelle'], 'ordre du joueur dans la colonne de droite');
  const def = ficheColumns('pc', mine);
  assert.deepEqual(def[1].ids, ['xp']);
  assert.deepEqual(def[2].ids, ['atks', 'magic', 'equip', 'say', 'nouvelle'], 'sans ordre choisi : ordre propre aux colonnes');
  assert.deepEqual(ficheColumns('tablet', mine)[1].ids, ['abil', 'xp'], 'sans ordre choisi : caractéristiques avant l’XP');
  // sections masquées par le joueur : absentes de la liste, absentes des colonnes
  const few = ficheColumns('pc', ['abil', 'atks']);
  assert.deepEqual(few.map((c) => c.ids), [['abil'], [], ['atks']]);
  assert.deepEqual(ficheColumns('pc', ['atks']).map((c) => c.ids), [[], [], ['atks']], 'caractéristiques masquées : bande vide');
});

test('wiki maître-détail : à la tablette et au PC, pour l’écran wiki seulement (la page « e » reste seule)', () => {
  assert.equal(wikiSplit('pc', 'wiki'), true);
  assert.equal(wikiSplit('tablet', 'wiki'), true);
  assert.equal(wikiSplit('phone', 'wiki'), false);
  assert.equal(wikiSplit('pc', 'e'), false);
  assert.equal(wikiSplit('pc', undefined), false);
});

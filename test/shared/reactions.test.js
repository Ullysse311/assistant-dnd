/* Réactions proposées hors tour (3.0, lot 4, JO3 ; shared/rules/reactions.js) et occasions du plateau
   (shared/occasions.js) : ce qu'une fiche peut prendre selon l'occasion et sa version de règles (2024 et 2014), et
   l'action « reaction » du moteur, appliquée seulement sur le geste du joueur. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as R from '../../shared/rules/index.js';
import { reactionsPossibles, reactionPrise, niveauClasse, REACTIONS, OCCASIONS } from '../../shared/rules/reactions.js';
import { ecartCases, allongeCases, sortiesAllonge } from '../../shared/occasions.js';
import { gridInfo } from '../../shared/mapdata.js';

const LIB = JSON.parse(fs.readFileSync(new URL('../../web/data/srd-sorts.json', import.meta.url), 'utf8'));
const sp = (id) => LIB.find((x) => x.id === id);
const opts = { lang: 'fr', now: '2026-12-08T20:00:00.000Z' };
const ap = (s, a, args, o = {}) => R.apply(s, a, args, { ...opts, ...o });
/** Magicien avec des sorts préparés (et leurs emplacements). */
function mage(level, sorts) {
  let s = R.newSheet({ name: 'Brin', classes: [{ id: 'wizard', level }], abilities: { int: 16, con: 14, dex: 14 } });
  for (const id of sorts) s = ap(s, 'spellAdd', { spell: sp(id), classId: 'wizard', prepared: true }).sheet;
  return s;
}
const coup = (o = {}) => ({ type: 'attaque', total: 15, nat: 12, crit: false, ca: 13, touche: true, distance: 'melee', parts: [{ n: 7, type: 'slashing' }], ...o });
const ids = (l) => l.map((x) => x.id);

test('catalogue : six réactions, trois occasions, noms SRD et VF', () => {
  assert.deepEqual(OCCASIONS, ['attaque', 'portee', 'sort']);
  assert.deepEqual(Object.keys(REACTIONS).sort(), ['counterspell', 'deflect', 'deflect-missiles', 'opportunity', 'shield', 'uncanny-dodge']);
  assert.equal(REACTIONS.shield.fr, 'Bouclier');
  assert.equal(REACTIONS.counterspell.niveau, 3);
});

test('Shield (Bouclier) : proposé seulement s’il fait rater l’attaque, jamais contre un 20 naturel, avec un emplacement', () => {
  const s = mage(3, ['shield']);
  const r = reactionsPossibles(s, coup({ total: 15, ca: 13 }));
  assert.deepEqual(ids(r), ['shield']);
  assert.equal(r[0].gain, 18, 'CA visée : 13 + 5');
  assert.deepEqual(reactionsPossibles(s, coup({ total: 18, ca: 13 })), [], '+5 ne suffit pas');
  assert.deepEqual(reactionsPossibles(s, coup({ crit: true, nat: 20 })), [], '20 naturel');
  assert.deepEqual(reactionsPossibles(s, coup({ touche: false })), [], 'attaque ratée : rien à proposer');
  // plus d'emplacement : plus de Shield
  let vide = s;
  for (let i = 0; i < 6; i++) { try { vide = ap(vide, 'cast', { id: 'shield' }).sheet; } catch { break; } }
  assert.deepEqual(reactionsPossibles(vide, coup()), [], 'emplacements épuisés');
  // pas préparé : rien
  assert.deepEqual(reactionsPossibles(mage(3, ['magic-missile']), coup()), []);
});

test('Uncanny Dodge (roublard 5), Deflect Attacks (moine 3, 2024 : contondant, perforant, tranchant ; tout type au niveau 13)', () => {
  const roublard = (n) => R.newSheet({ name: 'Pip', classes: [{ id: 'rogue', level: n }], abilities: { dex: 16 } });
  assert.deepEqual(ids(reactionsPossibles(roublard(5), coup())), ['uncanny-dodge']);
  assert.deepEqual(reactionsPossibles(roublard(4), coup()), []);
  const moine = (n) => R.newSheet({ name: 'Lin', classes: [{ id: 'monk', level: n }], abilities: { dex: 16 } });
  assert.deepEqual(ids(reactionsPossibles(moine(3), coup())), ['deflect']);
  assert.deepEqual(reactionsPossibles(moine(3), coup({ parts: [{ n: 9, type: 'fire' }] })), [], 'feu : pas avant le niveau 13');
  assert.deepEqual(ids(reactionsPossibles(moine(13), coup({ parts: [{ n: 9, type: 'fire' }] }))), ['deflect']);
  assert.equal(niveauClasse({ classes: [{ id: 'srd51/rogue', level: 3 }, { id: 'rogue', level: 2 }] }, 'rogue'), 5, 'identifiant qualifié d’une version 2014');
});

test('règles de 2014 (fiche classique) : Deflect Missiles seulement contre une attaque à distance', () => {
  // fiche classique : `rules` (catalogue de la version) et `ruleset` posés par la création classique ; ici à la main
  const s = { ...R.newSheet({ name: 'Lin', abilities: { dex: 16 } }), classes: [{ id: 'srd51/monk', level: 3 }], ruleset: 'srd51', rules: { ruleset: 'srd51', classes: {} } };
  assert.deepEqual(reactionsPossibles(s, coup({ distance: 'melee' })), []);
  assert.deepEqual(ids(reactionsPossibles(s, coup({ distance: 'ranged', parts: [{ n: 6, type: 'piercing' }] }))), ['deflect-missiles']);
});

test('portée et sort : attaque d’opportunité toujours ; Counterspell (Contresort) avec un emplacement de niveau 3', () => {
  const s = R.newSheet({ name: 'Ana', classes: [{ id: 'fighter', level: 1 }] });
  assert.deepEqual(ids(reactionsPossibles(s, { type: 'portee' })), ['opportunity']);
  assert.deepEqual(reactionsPossibles(s, { type: 'sort' }), []);
  assert.deepEqual(ids(reactionsPossibles(mage(5, ['counterspell']), { type: 'sort' })), ['counterspell']);
  assert.deepEqual(reactionsPossibles(s, { type: 'inconnue' }), []);
  assert.deepEqual(reactionsPossibles(null, { type: 'portee' }), []);
});

test('jamais sous Incapable d’agir, jamais deux réactions dans le même round', () => {
  const s = R.newSheet({ name: 'Ana', classes: [{ id: 'fighter', level: 1 }] });
  const stun = ap(s, 'condition', { id: 'stunned' }).sheet;
  assert.deepEqual(reactionsPossibles(stun, { type: 'portee' }), []);
  const pris = { ...s, combat: { active: true, turn: { reaction: true } } };
  assert.equal(reactionPrise(pris), true);
  assert.deepEqual(reactionsPossibles(pris, { type: 'portee' }), []);
});

test('action « reaction » : Shield lance le sort (+5 CA un round), Uncanny Dodge divise les dégâts, Deflect les réduit', () => {
  const s = mage(3, ['shield']);
  const avant = R.derive(s).slots.find((x) => x.level === 1).used;
  const r = ap(s, 'reaction', { id: 'shield' });
  assert.equal(R.derive(r.sheet).slots.find((x) => x.level === 1).used, avant + 1, 'un emplacement de niveau 1');
  assert.ok(r.sheet.effects.some((e) => e.feature === 'shield-spell' && e.rounds === 1));
  assert.equal(r.data.reaction, 'shield');
  // Uncanny Dodge : 9 tranchants → 4
  const pip = R.newSheet({ name: 'Pip', classes: [{ id: 'rogue', level: 5 }], abilities: { dex: 16, con: 12 } });
  const hp0 = R.derive(pip).hp.current;
  const u = ap(pip, 'reaction', { id: 'uncanny-dodge', parts: [{ n: 9, type: 'slashing' }] });
  assert.equal(u.data.pris, 4);
  assert.equal(R.derive(u.sheet).hp.current, hp0 - 4);
  assert.throws(() => ap(R.newSheet({ name: 'X', classes: [{ id: 'rogue', level: 3 }] }), 'reaction', { id: 'uncanny-dodge', amount: 5 }), /roublard de niveau 5/);
  // Deflect Attacks : 1d10 (dé donné : 4) + Dex (+3) + niveau de moine (3) = 10 de réduction
  const lin = R.newSheet({ name: 'Lin', classes: [{ id: 'monk', level: 3 }], abilities: { dex: 16, con: 12 } });
  const d = ap(lin, 'reaction', { id: 'deflect', roll: 4, parts: [{ n: 12, type: 'bludgeoning' }] });
  assert.equal(d.data.pris, 2);
  assert.throws(() => ap(lin, 'reaction', { id: 'nimporte' }), /Réaction inconnue/);
  assert.throws(() => ap(ap(lin, 'condition', { id: 'stunned' }).sheet, 'reaction', { id: 'opportunity' }), /Incapable d’agir/);
});

test('action « takeHit » : plusieurs types de dégâts en une fois, une seule révision ; rien à subir : refusé', () => {
  const s = R.newSheet({ name: 'Ana', classes: [{ id: 'fighter', level: 3 }], abilities: { con: 14 } });
  const hp0 = R.derive(s).hp.current;
  const r = ap(s, 'takeHit', { parts: [{ n: 5, type: 'slashing' }, { n: 3, type: 'fire' }], reason: 'Gobelin' });
  assert.equal(R.derive(r.sheet).hp.current, hp0 - 8);
  assert.equal(r.data.pris, 8);
  assert.match(r.q, /Coup reçu \(Gobelin\)/);
  assert.throws(() => ap(s, 'takeHit', { parts: [{ n: 0 }] }), /Rien à subir/);
});

test('occasions du plateau : sortie de l’allonge (cases, diagonale = 1 case, créature Grande), allonge en cases', () => {
  const g = gridInfo({ kind: 'square', cols: 10, rows: 10, cell: 50 });
  const at = (c, r, size = 'M') => ({ x: c * 50 + 25, y: r * 50 + 25, size });
  const garde = { id: 'pj', jeton: at(2, 2), allonge: 1 };
  assert.equal(ecartCases(g, at(3, 3), at(2, 2)), 1, 'diagonale : une case');
  assert.deepEqual(sortiesAllonge(g, at(3, 3), at(5, 5), [garde]), [{ id: 'pj', avant: 1, apres: 3 }]);
  assert.deepEqual(sortiesAllonge(g, at(3, 3), at(3, 2), [garde]), [], 'reste à portée');
  assert.deepEqual(sortiesAllonge(g, at(6, 6), at(7, 7), [garde]), [], 'n’était pas à portée');
  assert.deepEqual(sortiesAllonge(g, at(3, 3), at(4, 4), [{ ...garde, allonge: 2 }]), [], 'allonge de 10 pieds : encore à portée');
  // créature Grande (2 × 2 cases, centrée sur un coin) : l'écart se mesure entre les empreintes
  const grand = { x: 4 * 50, y: 4 * 50, size: 'L' };
  assert.equal(ecartCases(g, grand, at(2, 2)), 1);
  assert.equal(allongeCases(10, { ft: 5 }), 2);
  assert.equal(allongeCases(5, {}), 1);
  assert.equal(allongeCases(5, { ft: 10 }), 1, 'jamais moins d’une case');
  assert.equal(ecartCases(g, { x: -500, y: -500 }, at(1, 1)), null, 'hors de la grille');
});

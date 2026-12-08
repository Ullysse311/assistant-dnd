// Frise de la fiche (3.1, JO5), bilan par combattant (BK4) et objets inconnus (JO11), logique du client : adresses,
// pastilles d'un moment (un objet inconnu reste inconnu), libellés, groupes par jour, pages sans doublon, changements en
// mots, résumé d'une fiche passée, lignes du bilan, effets saisis par le MJ, moyens laissés au joueur. Textes FR/EN.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import parts from '../../web/src/i18n/parts/journal-fiche.js';
import * as L from '../../web/src/views/_fiche-frise-logic.js';

const tr = (dict) => (k, v = {}) => String(dict[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => String(v[x] ?? ''));
const tFr = tr(parts.fr);
const tEn = tr(parts.en);

test('frise : adresse de la frise (jalons, tous les gestes, page plus ancienne)', () => {
  const path = (p) => `/api/campaigns/c1${p}`;
  assert.equal(L.friseKey(path, 'p1'), '/api/campaigns/c1/characters/p1/timeline?limit=40');
  assert.equal(L.friseKey(path, 'p1', { tout: true, avant: 120, limit: 10 }), '/api/campaigns/c1/characters/p1/timeline?tout=1&avant=120&limit=10');
  assert.equal(L.friseKey(path, 'a/b'), '/api/campaigns/c1/characters/a%2Fb/timeline?limit=40');
});

test('frise : pastilles dans l’ordre de ce qui compte ; l’objet inconnu reste « Objet inconnu » ; PV seuls en dernier recours', () => {
  const f = { pv: [10, 4], niv: [3, 4], pvMax: [24, 31], obj: { plus: [{ id: 'a', n: 'Corde' }, { id: 'b', n: 'Objet inconnu', en: 'Unknown item', inconnu: true }], moins: [{ id: 'c', n: 'Torche' }] }, sorts: { plus: [{ id: 's', n: 'Bless' }] }, xp: [900, 2700] };
  const p = L.pastilles(f, tFr, { max: 10 });
  assert.deepEqual(p.map((x) => x.k), ['niv', 'pvMax', 'obj+', 'obj+', 'obj-', 'sort+', 'xp'], 'les PV du moment ne s’affichent pas à côté des jalons');
  assert.equal(p[0].txt, 'Niveau 3 → 4');
  assert.equal(p[3].txt, '+ Objet inconnu');
  assert.equal(p[3].ton, 'secret');
  assert.equal(p[4].txt, '− Torche');
  assert.equal(L.pastilles(f, tEn, { max: 10 })[3].txt, '+ Unknown item');
  const seul = L.pastilles({ pv: [10, 4] }, tFr);
  assert.deepEqual(seul, [{ k: 'pv', txt: 'PV 10 → 4', ton: 'bad' }]);
  assert.equal(L.pastilles({ pv: [4, 10] }, tFr)[0].ton, 'ok');
  const beaucoup = L.pastilles({ obj: { plus: Array.from({ length: 9 }, (_, i) => ({ id: `o${i}`, n: `O${i}` })) } }, tFr, { max: 3 });
  assert.equal(beaucoup.length, 4);
  assert.equal(beaucoup[3].txt, '…');
  assert.deepEqual(L.pastilles(null, tFr), []);
  // nom anglais d'un objet : passé à la vue (termText), sinon le nom enregistré
  assert.equal(L.pastilles({ obj: { plus: [{ id: 'x', n: 'Corde', en: 'Rope' }] } }, tFr, { nom: (en, fr) => `${en} (${fr})` })[0].txt, '+ Rope (Corde)');
  // déjà nommé dans le libellé du geste : pas de pastille en double (un objet inconnu garde la sienne)
  const dup = { obj: { plus: [{ id: 'x', n: 'Corde', en: 'Rope' }, { id: 'u', n: 'Objet inconnu', inconnu: true }] } };
  assert.deepEqual(L.pastilles(dup, tFr, { nom: (en, fr) => `${en} (${fr})`, titre: 'Ajouté : Rope (Corde) ×1, Objet inconnu' }).map((x) => x.k), ['obj+']);
  assert.equal(L.pastilles(dup, tFr, { titre: 'Ajouté : Rope ×1' }).length, 2, 'sans le même nom, la pastille reste');
  // création : une valeur partie de rien se dit seule (« Niveau 3 », pas « Niveau 0 → 3 »), en français et en anglais
  const creation = { niv: [0, 3], pvMax: [0, 28], xp: [null, 900] };
  assert.deepEqual(L.pastilles(creation, tFr, { creation: true }).map((x) => x.txt), ['Niveau 3', 'PV max 28', 'XP 900']);
  assert.deepEqual(L.pastilles(creation, tEn, { creation: true }).map((x) => x.txt), ['Level 3', 'Max HP 28', 'XP 900']);
  assert.equal(L.pastilles({ niv: [2, 3] }, tFr, { creation: true })[0].txt, 'Niveau 2 → 3', 'une reprise d’avant la 3.1 garde son passage');
  assert.equal(L.pastilles(creation, tFr)[0].txt, 'Niveau 0 → 3');
});

test('frise : libellé d’un moment (texte du geste, niveau seul pour un MJ qui ne voit que l’état, genre, repli)', () => {
  assert.equal(L.titreMoment({ q: 'Coup de hache', kind: 'edit' }, tFr), 'Coup de hache');
  assert.equal(L.titreMoment({ kind: 'level', faits: { niv: [2, 3] } }, tFr), 'Niveau 3');
  assert.equal(L.titreMoment({ kind: 'level', faits: { niv: [2, 3] } }, tEn), 'Level 3');
  assert.equal(L.titreMoment({ kind: 'unknown_given' }, tFr, (k) => k in parts.fr), 'Objet inconnu reçu');
  assert.equal(L.titreMoment({ kind: 'mystere' }, tFr, (k) => k in parts.fr), 'Modification');
  assert.equal(L.titreMoment({ kind: 'created', q: 'Garance' }, tEn), 'Character created', 'la création porte le nom du personnage');
});

test('frise : groupes par jour (ordre reçu gardé) et page plus ancienne sans doublon', () => {
  const a = { id: 9, at: '2026-03-02T20:00:00' }, b = { id: 8, at: '2026-03-02T19:00:00' }, c = { id: 5, at: '2026-03-01T21:00:00' };
  const g = L.parJour([a, b, c]);
  assert.deepEqual(g.map((x) => [x.jour, x.items.map((i) => i.id)]), [['2026-03-02', [9, 8]], ['2026-03-01', [5]]]);
  assert.equal(L.jourDe('pas une date'), '');
  assert.deepEqual(L.fusionner([a, b], [{ ...b, q: 'neuf' }, c]).map((x) => [x.id, x.q || '']), [[9, ''], [8, 'neuf'], [5, '']]);
});

test('frise : changements entre deux moments en mots simples (classes, caractéristiques, argent, objet inconnu)', () => {
  const changes = [
    { k: 'niv', a: 3, b: 5 }, { k: 'classe', id: 'fighter', a: 3, b: 4, sub: 'champion' }, { k: 'classe', id: 'wizard', a: 0, b: 1 }, { k: 'classe', id: 'rogue', a: 2, b: 0 },
    { k: 'pvMax', a: 31, b: 24 }, { k: 'ca', a: 15, b: 17 }, { k: 'carac', id: 'str', a: 14, b: 16 },
    { k: 'obj+', id: 'u', n: 'Objet inconnu', inconnu: true }, { k: 'obj-', id: 't', n: 'Torche' }, { k: 'sort+', id: 's', n: 'Bless' }, { k: 'don-', id: 'f', n: 'Alert' },
    { k: 'xp', a: 900, b: 2700 }, { k: 'argent', a: 1250, b: 105 }, { k: 'pv', a: 4, b: 10 }, { k: 'inconnu-du-client' },
  ];
  const o = { classe: (id) => ({ fighter: 'Guerrier', wizard: 'Magicien', rogue: 'Roublard' }[id]), sous: (id, s) => `[${s}]`, carac: (id) => id.toUpperCase() };
  const m = L.changementsEnMots(changes, tFr, o);
  assert.deepEqual(m.map((x) => x.txt), [
    'Niveau : 3 → 5', 'Guerrier : niveau 3 → 4', 'Sous-classe : [champion]', 'Nouvelle classe : Magicien (niveau 1)', 'Classe en moins : Roublard',
    'PV max : 31 → 24', 'CA : 15 → 17', 'STR : 14 → 16', 'Objet en plus : Objet inconnu', 'Objet en moins : Torche', 'Sort en plus : Bless', 'Don en moins : Alert',
    'XP : 900 → 2700', 'Argent : 12 po 5 pa → 1 po 5 pc', 'PV : 4 → 10',
  ]);
  assert.equal(m[0].ton, 'ok');
  assert.equal(m[5].ton, 'bad');
  const en = L.changementsEnMots([{ k: 'argent', a: 0, b: 300 }, { k: 'obj+', id: 'u', n: 'Objet inconnu', inconnu: true }], tEn, { lang: 'en' });
  assert.deepEqual(en.map((x) => x.txt), ['Money: 0 gp → 3 gp', 'Item gained: Unknown item']);
  assert.deepEqual(L.changementsEnMots([], tFr), []);
});

test('frise : résumé d’une fiche passée (valeurs calculées si le moteur répond, sinon enregistrées)', () => {
  const sheet = { classes: [{ id: 'fighter', level: 3 }, { id: 'rogue', level: 1 }], hp: { current: 20, max: 30, temp: 0 }, hpMaxBonus: 2, money: { gp: 12, sp: 5 },
    inventory: [{ id: 'a', name: 'Corde', qty: 2 }, { id: 'b', name: 'Objet inconnu', nameEn: 'Unknown item', unidentified: true }, null], spells: [{ id: 'bless', name: 'Bless' }, { foo: 1 }] };
  const r = L.resumeFiche(sheet, null);
  assert.equal(r.niveau, 4);
  assert.deepEqual(r.pv, { current: 20, max: 32, temp: 0 });
  assert.equal(r.ca, null);
  assert.equal(r.argent, 1250);
  assert.deepEqual(r.objets, [{ n: 'Corde', qty: 2 }, { n: 'Objet inconnu', en: 'Unknown item', qty: 1, inconnu: true }]);
  assert.deepEqual(r.sorts, [{ n: 'Bless' }]);
  const d = L.resumeFiche(sheet, { hp: { current: 20, max: 34, temp: 5 }, ac: 16 });
  assert.deepEqual([d.pv.max, d.pv.temp, d.ca], [34, 5, 16]);
  assert.equal(L.resumeFiche(null, null).niveau, 0);
  assert.equal(L.argentTexte(0, 'fr'), '0 po');
  assert.equal(L.argentTexte(1234, 'en'), '12 gp 3 sp 4 cp');
});

test('bilan : lignes par combattant triées (infligés puis reçus), combattants sans chiffre retirés, total', () => {
  const r = L.lignesBilan({ combattants: [{ nom: 'Gobelin', recus: 7, infliges: 3, soins: 0 }, { nom: 'Héroïne', characterId: 'p1', recus: 3, infliges: 7, soins: 4 }, { nom: 'Spectateur', recus: 0, infliges: 0, soins: 0 }], total: { recus: 10, infliges: 10, soins: 4 } });
  assert.deepEqual(r.lignes.map((x) => x.nom), ['Héroïne', 'Gobelin']);
  assert.equal(r.lignes[0].characterId, 'p1');
  assert.deepEqual(r.total, { recus: 10, infliges: 10, soins: 4 });
  const sansTotal = L.lignesBilan({ combattants: [{ nom: 'A', infliges: 2 }, { nom: 'B', recus: 2, soins: 1 }] });
  assert.deepEqual(sansTotal.total, { infliges: 2, recus: 2, soins: 1 });
  assert.deepEqual(L.lignesBilan(null), { lignes: [], total: { infliges: 0, recus: 0, soins: 0 } });
});

test('objets inconnus : effets saisis par le MJ (cibles connues, résistance sans valeur, dé de dégâts, erreur numérotée)', () => {
  const cibles = ['ac', 'attack', 'damage', 'resist.fire'];
  assert.deepEqual(L.effetsDepuis([{ target: 'ac', value: '+1' }, { target: 'damage', value: '1D6' }, { target: 'resist.fire', value: '' }, { target: 'attack', value: '' }], cibles),
    { erreur: 0, effets: [{ target: 'ac', value: 1 }, { target: 'damage', value: '1d6' }, { target: 'resist.fire', value: 1 }] });
  assert.equal(L.effetsDepuis([{ target: 'ac', value: '−2' }], cibles).effets[0].value, -2);
  assert.equal(L.effetsDepuis([{ target: 'ac', value: '1' }, { target: 'ac', value: '1.5' }], cibles).erreur, 2);
  assert.equal(L.effetsDepuis([{ target: 'ac', value: '50' }], cibles).erreur, 1);
  assert.equal(L.effetsDepuis([{ target: 'inventé', value: '1' }], cibles).erreur, 1);
  assert.equal(L.effetsDepuis([{ target: 'attack', value: '1d6' }], cibles).erreur, 1, 'un dé seulement pour les dégâts');
  assert.deepEqual(L.effetsDepuis([], cibles), { erreur: 0, effets: [] });
});

test('objets inconnus : moyens laissés au joueur, marque d’objet inconnu, état pour la liste du MJ', () => {
  assert.deepEqual(L.moyensJoueur({ identify: ['spell', 'study', 'magie'] }), ['study', 'spell']);
  assert.deepEqual(L.moyensJoueur({}), []);
  assert.equal(L.estInconnu({ unidentified: true }), true);
  assert.equal(L.estInconnu({ unidentified: 'true' }), false);
  assert.equal(L.estInconnu(null), false);
  assert.equal(L.etatInconnu({ revealedAt: '2026-01-01', held: true }), 'revealed');
  assert.equal(L.etatInconnu({ revealedAt: null, held: false }), 'gone');
  assert.equal(L.etatInconnu({ revealedAt: null, held: true }), 'hidden');
});

test('textes : mêmes clés en français et en anglais, aucune valeur vide, mêmes variables', () => {
  assert.deepEqual(Object.keys(parts.fr).sort(), Object.keys(parts.en).sort());
  const vars = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
  for (const k of Object.keys(parts.fr)) {
    assert.ok(parts.fr[k] && parts.en[k], `${k} vide`);
    assert.equal(vars(parts.fr[k]), vars(parts.en[k]), `${k} : variables différentes`);
  }
});

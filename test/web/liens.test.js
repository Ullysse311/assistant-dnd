// Équipe « liens » : logique pure (titres réels des liens, attitudes des PNJ, actions répétées, termes bilingues)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { md } from '../../web/src/core/util.js';
import { npcAttitude, NPC_ATTITUDES, groupRepeats } from '../../web/src/views/_wikilib.js';
import { knownTerm, findAlignment, findBackground, findLanguage, findWeaponProperty, ALIGNMENTS } from '../../shared/i18n-terms.js';
import { normTitle as serverNorm } from '../../server/services/entries.js';
import { normTitle as clientNorm } from '../../web/src/views/_espace-logic.js';
import fr from '../../web/src/i18n/parts/liens.js';

const href = (id) => `#/c/c1/wiki/${id}`;

test('md : [[entry:ID]] sans libellé prend le titre réel (échappé), sinon le libellé de repli', () => {
  const titles = { abcdefabcdef: 'Jacob <le fou>' };
  const html = md('Vu [[entry:abcdefabcdef]] et [[entry:zzzzzzzzzzzz]].', { entryHref: href, linkLabel: 'fiche liée', titleOf: (id) => titles[id] });
  assert.ok(html.includes('>Jacob &lt;le fou&gt;</a>'), html);
  assert.ok(html.includes('>fiche liée</a>'), html);
  // un libellé écrit garde la priorité ; sans lien possible, le titre reste du texte
  assert.ok(md('[[entry:abcdefabcdef|Jaco]]', { entryHref: href, titleOf: () => 'Jacob' }).includes('>Jaco</a>'));
  assert.equal(md('[[entry:abcdefabcdef]]', { titleOf: () => 'Jacob' }), '<p>Jacob</p>');
  // titleOf qui échoue : pas d'erreur de rendu
  assert.ok(md('[[entry:abcdefabcdef]]', { entryHref: href, linkLabel: '↗', titleOf: () => { throw new Error('x'); } }).includes('>↗</a>'));
});

test('titres : même normalisation côté serveur et côté client (accents, casse, ponctuation)', () => {
  for (const s of ['Élodie Lienauto', '« Bluegon » (?)', 'L’Auberge du Poney', 'PORT-AUX-LIENS']) assert.equal(serverNorm(s), clientNorm(s), s);
  assert.equal(serverNorm('Élodie  LIENAUTO !'), 'elodie lienauto');
});

test('attitudes des PNJ : liste fermée, anciennes valeurs libres reconnues, traductions complètes', () => {
  assert.equal(npcAttitude('amical'), 'friendly');
  assert.equal(npcAttitude('Amicale'), 'friendly');
  assert.equal(npcAttitude('Alliée'), 'ally');
  assert.equal(npcAttitude('Inconnue'), 'unknown');
  assert.equal(npcAttitude('Neutre'), 'indifferent');
  assert.equal(npcAttitude('Famille'), 'family');
  assert.equal(npcAttitude('hostile'), 'hostile');
  assert.equal(npcAttitude('Mort'), 'dead');
  assert.equal(npcAttitude('ally'), 'ally');
  assert.equal(npcAttitude('pas content'), null);
  assert.equal(npcAttitude(''), null);
  for (const a of NPC_ATTITUDES) {
    assert.ok(fr.fr['liens.att.' + a] && fr.en['liens.att.' + a], a);
    assert.ok(!/[éèàçù]/.test(fr.en['liens.att.' + a]), 'anglais sans accent : ' + a);
  }
});

test('fil d’activité : les actions répétées d’une même personne sur le même élément, le même jour, tiennent sur une ligne', () => {
  const at = (h, m) => `2026-12-02T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000Z`;
  const rows = [
    ...Array.from({ length: 10 }, (_, i) => ({ id: 'a' + i, actorId: 'u1', verb: 'character_action', characterId: 'c1', createdAt: at(20, 30 - i) })),
    { id: 'b', actorId: 'u2', verb: 'character_action', characterId: 'c1', createdAt: at(20, 10) },
    { id: 'c', actorId: 'u1', verb: 'updated', entryId: 'e1', createdAt: at(20, 9) },
    { id: 'd', actorId: 'u1', verb: 'updated', entryId: 'e1', createdAt: at(20, 8) },
    { id: 'e', actorId: 'u1', verb: 'updated', entryId: 'e2', createdAt: at(20, 7) },
    { id: 'f', actorId: 'u1', verb: 'updated', entryId: 'e2', createdAt: '2026-12-01T20:00:00.000Z' },
  ];
  const g = groupRepeats(rows);
  assert.deepEqual(g.map((x) => [x.id, x.count]), [['a0', 10], ['b', 1], ['c', 2], ['e', 1], ['f', 1]]);
  assert.equal(g[0].firstAt, at(20, 21));
  assert.deepEqual(g[2].ids, ['c', 'd']);
  assert.deepEqual(groupRepeats([]), []);
});

test('termes : alignements, historiques, langues, propriétés d’armes reconnus en français et en anglais (VF 2024)', () => {
  assert.equal(findAlignment('Lawful Neutral').fr, 'Loyal Neutre');
  assert.equal(findAlignment('chaotique bon').en, 'Chaotic Good');
  assert.equal(ALIGNMENTS.length, 10);
  assert.equal(findBackground('Criminal').fr, 'Criminel');
  assert.equal(findLanguage("Thieves' Cant").fr, 'Argot des voleurs');
  assert.equal(findLanguage('Dwarvish').fr, 'Nain');
  assert.equal(findWeaponProperty('Vex').fr, 'Ouverture');
  assert.equal(findWeaponProperty('Nick').fr, 'Coup double');
  assert.equal(findWeaponProperty('Piercing').fr, 'Perforant');
  assert.equal(knownTerm('Halfling').fr, 'Halfelin');
  assert.equal(knownTerm('Quelque chose'), null);
});

test('traductions « liens » : mêmes clés en français et en anglais, aucune valeur vide, préfixe liens.', () => {
  const kf = Object.keys(fr.fr).sort(), ke = Object.keys(fr.en).sort();
  assert.deepEqual(kf, ke);
  for (const k of kf) {
    assert.ok(k.startsWith('liens.'), k);
    assert.ok(String(fr.fr[k]).trim() && String(fr.en[k]).trim(), k);
    assert.ok(!/[éèêàùçôîœ«»]/.test(fr.en[k]), 'mot français dans la version anglaise : ' + k);
  }
});

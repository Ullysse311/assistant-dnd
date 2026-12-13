// 4.1 (contenu manquant à la création) : texte pour le Claude du joueur (FR/EN, format exact), lecture du fichier rendu
// (bloc de code, liste ou objet, genres permis, champs « … » laissés), corps d'import, sorts maison dans la création.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import parts from '../../web/src/i18n/parts/manque.js';
import { promptFor, readClaudeFile, importBody, summaryOf, skeleton, withHomebrewSpells, kindOfStep, MISSING_KINDS } from '../../web/src/views/_manque-logic.js';
import { normalize, PLAYER_KINDS } from '../../server/services/homebrew.js';
import { finalSheet, choicesFromState } from '../../web/src/views/_perso-logic.js';
import { SPELLCASTING, STANDARD_ARRAY_BY_CLASS, creationOptions, validateCreation } from '../../shared/rules/index.js';

const tr = (lang) => (key, vars = {}) => {
  const v = parts[lang][key];
  assert.ok(v !== undefined, `clé ${key} absente (${lang})`);
  return String(typeof v === 'object' ? v.other : v).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
};

test('mêmes clés en français et en anglais ; mêmes genres que le serveur', () => {
  assert.deepEqual(Object.keys(parts.fr).sort(), Object.keys(parts.en).sort());
  assert.deepEqual([...MISSING_KINDS].sort(), [...PLAYER_KINDS].sort());
});

test('texte pour Claude : consignes, format exact et champs du genre, dans la langue du joueur', () => {
  for (const kind of MISSING_KINDS) {
    for (const lang of ['fr', 'en']) {
      const p = promptFor(tr(lang), kind, { cls: 'Monk', name: 'Lantern' });
      const json = /```json\n([\s\S]*?)\n```/.exec(p);
      assert.ok(json, `${kind} ${lang} : bloc json`);
      const ex = JSON.parse(json[1]);
      assert.equal(ex.format, 'grimoire-homebrew');
      assert.equal(ex.items[0].kind, kind);
      assert.match(p, /Lantern/);
      for (const key of Object.keys(skeleton(kind))) assert.ok(p.includes(`"${key}" :`), `${kind} ${lang} : champ ${key} expliqué`);
    }
  }
  const fr = promptFor(tr('fr'), 'sousclasse', { cls: 'Monk' });
  assert.match(fr, /N’invente rien/);
  assert.match(fr, /classe : Monk/);
  const en = promptFor(tr('en'), 'sort');
  assert.match(en, /Don’t invent anything/);
  assert.doesNotMatch(en, /Bonjour|recopie|sous-classe/i);
});

test('l’exemple du texte, une fois rempli, passe la validation du serveur', () => {
  const fill = (v) => (typeof v === 'string' ? v.replace(/…/g, 'Texte') : Array.isArray(v) ? v.map(fill) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)])) : v);
  for (const kind of MISSING_KINDS) assert.doesNotThrow(() => normalize(kind, fill(skeleton(kind, { cls: 'Monk' }))), kind);
});

test('lecture du fichier de Claude : bloc de code, texte autour, genres refusés, nom absent, « … » laissés', () => {
  const answer = 'Voici ton fichier :\n```json\n{ "format": "grimoire-homebrew", "version": 1, "items": [\n'
    + '{ "kind": "sousclasse", "data": { "n": "Way of the Lantern", "cls": "Monk", "f": [{ "lv": 3, "n": "Glow", "d": "Light." }] } },\n'
    + '{ "kind": "monstre", "data": { "n": "Moth" } },\n'
    + '{ "kind": "sort", "data": { "lvl": 1 } },\n'
    + '{ "kind": "don", "data": { "n": "Lamp Bearer", "pre": "…", "id": "hb-x", "hb": true } }\n] }\n```\nBon jeu !';
  const r = readClaudeFile(answer);
  assert.equal(r.items.length, 4);
  assert.deepEqual(r.problems, [{ i: 1, code: 'kind' }, { i: 2, code: 'name' }, { i: 3, code: 'placeholder' }]);
  assert.equal(r.items[3].data.id, undefined, 'identifiant de référence retiré');
  const body = importBody(r);
  assert.deepEqual(body.items.map((x) => x.kind), ['sousclasse', 'don'], 'les fiches à vérifier partent, pas les refusées');
  assert.deepEqual(summaryOf(r.items[0]), ['mq.sum.sub', { cls: 'Monk', n: 1 }]);
  // liste nue et objet sans bloc
  assert.equal(readClaudeFile('[{"kind":"sort","data":{"n":"Flare","lvl":1}}]').items.length, 1);
  assert.equal(readClaudeFile('Le voici : {"items":[{"kind":"espece","data":{"n":"Glowkin"}}]}').items[0].kind, 'espece');
  for (const [txt, code] of [['pas du json', 'json'], ['{"x":1}', 'format'], ['{"items":[]}', 'empty'], [JSON.stringify({ items: Array.from({ length: 41 }, () => ({ kind: 'don', data: { n: 'X' } })) }), 'tooMany']]) {
    assert.throws(() => readClaudeFile(txt), (e) => e.code === code, code);
  }
});

test('sorts maison proposés à la création, et la fiche se construit avec', async () => {
  const srd = JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../../web/data/srd-sorts.json', import.meta.url), 'utf8'));
  const items = [
    { kind: 'sort', ref: 'hb-lantern-flare', published: true, data: { n: 'Lantern Flare', lvl: 1, sch: 'Evocation', cls: ['Wizard'], d: 'Light.' } },
    { kind: 'sort', ref: 'hb-fireball', published: true, data: { n: 'Fireball', lvl: 3, cls: ['Wizard'] } },
    { kind: 'don', ref: 'hb-x', data: { n: 'X' } },
  ];
  const all = withHomebrewSpells(srd, items);
  assert.equal(all.length, srd.length + 1, 'un sort maison du nom d’un sort du SRD ne le double pas');
  const hb = all.find((r) => r.id === 'hb-lantern-flare');
  assert.deepEqual([hb.lvl, hb.cls, hb.hb], [1, ['Wizard'], true]);
  assert.equal(kindOfStep('background'), 'historique');
  // la création d'un magicien qui met ce sort dans son grimoire et le prépare aboutit : le sort est sur la fiche
  const sc = SPELLCASTING.wizard;
  const co = creationOptions('wizard', 'sage', 'human');
  const st = {
    name: 'Lumen', species: 'human', origin: { skillful: 'perception', versatileFeat: 'alert' }, background: 'sage', bonus: { int: 2, con: 1 },
    classId: 'wizard', skills: co.class.skills.from.filter((x) => !['arcana', 'history', 'perception'].includes(x)).slice(0, co.class.skills.n), method: 'standard', base: { ...STANDARD_ARRAY_BY_CLASS.wizard },
    eqClass: 'A', eqBg: 'A', tools: [], feat: { cantrips: ['light', 'mage-hand'], spell: 'magic-missile', ability: 'int' }, languages: ['elvish', 'dwarvish'], options: {},
    cantrips: sc.recommended.cantrips.slice(0, co.class.cantrips), spellbook: [...sc.recommended.spells.slice(0, sc.spellbook.start - 1), 'hb-lantern-flare'],
    spells: ['hb-lantern-flare', ...sc.recommended.spells.slice(0, co.class.prepared - 1)],
  };
  const v = validateCreation(choicesFromState(st), { spells: all });
  assert.ok(v.ok, JSON.stringify(v.errors));
  const { sheet } = finalSheet(choicesFromState(st), { spells: all, equipment: [], lang: 'fr' });
  assert.ok((sheet.spells || []).some((x) => x.id === 'hb-lantern-flare' || x.nameEn === 'Lantern Flare'), JSON.stringify(sheet.spells));
});

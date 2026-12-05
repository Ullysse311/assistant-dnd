// Passé de personnage (views/_passe-logic.js) : tables originales FR/EN (parité, pas de ligne vide ni de doublon,
// français sans accord de genre visé), tables par espèce, classe et historique couvrant ceux des règles, tirage
// reproductible et sans répétition, mise en forme des notes de la fiche, passage des notes par la création guidée.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PARTS, MAX_EVENTS, MAX_LINE, MAX_EXTRA, TABLES, poolOf, rollPart, rollStory, emptyStory, hasStory, storyMarkdown,
} from '../../web/src/views/_passe-logic.js';
import { seeded } from '../../web/src/views/_mj-tables.js';
import { choicesFromState, finalSheet } from '../../web/src/views/_perso-logic.js';
import { SPECIES, CLASSES, BACKGROUNDS } from '../../shared/rules/index.js';
import { md } from '../../web/src/core/util.js';

const allPairs = () => {
  const out = [];
  for (const v of Object.values(TABLES)) {
    if (Array.isArray(v)) out.push(...v);
    else for (const list of Object.values(v)) out.push(...list);
  }
  return out;
};

test('tables : paires [fr, en] non vides, sans doublon, longueur bornée', () => {
  const pairs = allPairs();
  assert.ok(pairs.length >= 180, `au moins 180 idées (${pairs.length})`);
  const seenFr = new Set(), seenEn = new Set();
  for (const p of pairs) {
    assert.equal(p.length, 2, JSON.stringify(p));
    const [fr, en] = p;
    for (const x of [fr, en]) {
      assert.equal(typeof x, 'string');
      assert.ok(x.trim().length >= 10, `trop court : ${x}`);
      assert.ok(x.length <= MAX_LINE, `trop long : ${x}`);
      assert.equal(x, x.trim());
      assert.match(x, /[.!?]$/, `phrase terminée : ${x}`);
      assert.doesNotMatch(x, /\s{2,}|\n|<|>|\*\*|_/, `pas de mise en forme : ${x}`);
    }
    assert.notEqual(fr, en, `traduction manquante : ${fr}`);
    assert.ok(!seenFr.has(fr), `doublon : ${fr}`); seenFr.add(fr);
    assert.ok(!seenEn.has(en), `duplicate: ${en}`); seenEn.add(en);
    // apostrophe typographique, comme le reste de l'appli
    assert.doesNotMatch(fr, /'/, `apostrophe droite : ${fr}`);
    assert.doesNotMatch(en, /'/, `straight apostrophe: ${en}`);
  }
});

test('français sans accord visant le personnage (convient à tout personnage)', () => {
  // formes qui supposeraient le genre du personnage
  const bad = /\b(tu es (né|née|seul|seule|devenu|devenue|resté|restée|parti|partie)|t’a (élevé|élevée|recueilli|recueillie|vu|vue|pris|prise|caché|cachée|payé|payée|désigné|désignée)|orphelin|orpheline)\b/i;
  for (const [fr] of allPairs()) assert.doesNotMatch(fr, bad, fr);
});

test('tailles des tables et parties', () => {
  assert.deepEqual(PARTS, ['birth', 'family', 'siblings', 'childhood', 'vocation', 'events', 'bond', 'reason']);
  for (const p of PARTS) assert.ok(poolOf(p).length >= 4, p);
  assert.ok(TABLES.BIRTH.length >= 12 && TABLES.EVENTS.length >= 20 && TABLES.FAMILY.length >= 12 && TABLES.BOND.length >= 12 && TABLES.REASON.length >= 12);
  assert.deepEqual(poolOf('inconnu'), []);
  assert.equal(rollPart('inconnu'), '');
});

test('tables liées aux choix : toutes les espèces, classes et historiques des règles', () => {
  for (const id of Object.keys(SPECIES)) assert.ok(TABLES.BIRTH_BY_SPECIES[id]?.length >= 2, `naissance : ${id}`);
  for (const id of Object.keys(CLASSES)) assert.ok(TABLES.VOCATION[id]?.length >= 4, `vocation : ${id}`);
  for (const id of Object.keys(BACKGROUNDS)) assert.ok(TABLES.EVENTS_BY_BACKGROUND[id]?.length >= 2, `événements : ${id}`);
  // pas de table orpheline (clé sans espèce, classe ou historique)
  for (const id of Object.keys(TABLES.BIRTH_BY_SPECIES)) assert.ok(SPECIES[id], id);
  for (const id of Object.keys(TABLES.VOCATION)) assert.ok(id === 'any' || CLASSES[id], id);
  for (const id of Object.keys(TABLES.EVENTS_BY_BACKGROUND)) assert.ok(BACKGROUNDS[id], id);
  // les lignes propres à l'espèce et à l'historique comptent double ; classe inconnue → vocation générale
  assert.equal(poolOf('birth', { species: 'dwarf' }).length, TABLES.BIRTH.length + 4);
  assert.equal(poolOf('events', { background: 'sage' }).length, TABLES.EVENTS.length + 4);
  assert.equal(poolOf('birth', { species: 'inconnue' }).length, TABLES.BIRTH.length);
  assert.equal(poolOf('vocation', { classId: 'rogue' }), TABLES.VOCATION.rogue);
  assert.equal(poolOf('vocation', { classId: 'marshal' }), TABLES.VOCATION.any);
  assert.equal(poolOf('vocation'), TABLES.VOCATION.any);
});

test('tirage : langue, reproductible, idées de la classe choisie', () => {
  const from = { species: 'halfling', classId: 'rogue', background: 'criminal' };
  const a = rollStory({ from, lang: 'fr', rng: seeded(7) });
  const b = rollStory({ from, lang: 'fr', rng: seeded(7) });
  assert.deepEqual(a, b, 'même graine, même passé');
  const en = rollStory({ from, lang: 'en', rng: seeded(7) });
  for (const p of PARTS.filter((x) => x !== 'events')) {
    const pair = poolOf(p, from).find((x) => x[0] === a[p]);
    assert.ok(pair, `${p} : ${a[p]}`);
    assert.equal(en[p], pair[1], `${p} : même idée dans les deux langues`);
  }
  assert.ok(TABLES.VOCATION.rogue.some((x) => x[0] === a.vocation));
  assert.ok(a.events.length >= 1 && a.events.length <= 3, String(a.events.length));
  assert.equal(new Set(a.events).size, a.events.length, 'événements distincts');
  assert.equal(rollStory({ from, rng: seeded(1), events: 4 }).events.length, 4);
  assert.equal(rollStory({ from, rng: seeded(1), events: 99 }).events.length, MAX_EVENTS);
  assert.equal(rollStory({ from, rng: seeded(1), events: 0 }).events.length, 1);
  // sur de nombreux tirages, chaque nombre d'événements de 1 à 3 sort
  const counts = new Set();
  const rng = seeded(3);
  for (let i = 0; i < 60; i++) counts.add(rollStory({ from, rng }).events.length);
  assert.deepEqual([...counts].sort(), [1, 2, 3]);
});

test('relance : évite les idées déjà là (dans une langue ou l’autre), sauf s’il n’y a plus rien d’autre', () => {
  const rng = seeded(11);
  for (let i = 0; i < 40; i++) {
    const cur = rollPart('family', { rng });
    assert.notEqual(rollPart('family', { rng, avoid: [cur] }), cur);
  }
  const en = TABLES.SIBLINGS[0][1];
  for (let i = 0; i < 30; i++) assert.notEqual(rollPart('siblings', { rng, avoid: [TABLES.SIBLINGS[0][0]], lang: 'en' }), en);
  // toutes les idées déjà prises : on retombe sur la table entière (jamais de ligne vide)
  const all = TABLES.SIBLINGS.map((x) => x[0]);
  assert.ok(all.includes(rollPart('siblings', { rng, avoid: all })));
  // événements sans doublon jusqu'à épuiser la table
  const ev = [];
  for (let i = 0; i < TABLES.EVENTS.length; i++) ev.push(rollPart('events', { rng, avoid: ev }));
  assert.equal(new Set(ev).size, TABLES.EVENTS.length);
});

test('passé vide, hasStory', () => {
  const e = emptyStory();
  assert.deepEqual(Object.keys(e).sort(), [...PARTS].sort());
  assert.equal(hasStory(e), false);
  assert.equal(hasStory({ ...e, events: ['  '] }), false);
  assert.equal(hasStory({ ...e, events: ['Un naufrage.'] }), true);
  assert.equal(hasStory({ ...e, bond: 'Un chat.' }), true);
  assert.equal(hasStory(null), false);
});

test('notes de la fiche : titre, une puce par ligne, texte libre, rendu Markdown', () => {
  const label = (p) => ({ birth: 'Naissance', event: 'Événement marquant', bond: 'Attache', reason: 'Pourquoi l’aventure' }[p] || p);
  const story = { ...emptyStory(), birth: '  Sur une barge,\n une nuit de crue. ', events: ['Un naufrage.', '', 'Une dette.'], bond: 'Un chat errant.' };
  const out = storyMarkdown(story, { title: 'Passé', label, extra: 'Cheveux roux.\r\nParle trop.' });
  assert.equal(out, '## Passé\n- **Naissance.** Sur une barge, une nuit de crue.\n- **Événement marquant.** Un naufrage.\n- **Événement marquant.** Une dette.\n- **Attache.** Un chat errant.\n\nCheveux roux.\nParle trop.');
  const html = md(out);
  assert.match(html, /^<h4>Passé<\/h4><ul><li><strong>Naissance\.<\/strong> Sur une barge/);
  assert.equal((html.match(/<li>/g) || []).length, 4);
  assert.match(html, /<p>Cheveux roux\.<\/p><p>Parle trop\.<\/p>$/);
  // rien d'écrit : rien ; texte libre seul : le texte seul ; sans titre : la liste seule
  assert.equal(storyMarkdown(emptyStory(), { title: 'Passé', label, extra: '  ' }), '');
  assert.equal(storyMarkdown(emptyStory(), { title: 'Passé', extra: 'Libre.' }), 'Libre.');
  assert.equal(storyMarkdown({ ...emptyStory(), reason: 'Fuir.' }, { label }), '- **Pourquoi l’aventure.** Fuir.');
  // bornes : une ligne et le texte libre sont tronqués
  const long = storyMarkdown({ ...emptyStory(), bond: 'x'.repeat(MAX_LINE + 50) }, { extra: 'y'.repeat(MAX_EXTRA + 50) });
  assert.ok(long.includes('x'.repeat(MAX_LINE)) && !long.includes('x'.repeat(MAX_LINE + 1)));
  assert.ok(long.endsWith('y'.repeat(MAX_EXTRA)) && !long.includes('y'.repeat(MAX_EXTRA + 1)));
  // un texte piégé reste du texte (le Markdown maison échappe tout)
  assert.doesNotMatch(md(storyMarkdown({ ...emptyStory(), birth: '<img src=x onerror=alert(1)>' }, { label })), /<img/);
});

test('création guidée : les notes passent de l’état à la fiche', () => {
  const st = {
    name: 'Mira', species: 'dwarf', origin: {}, background: 'soldier', backgroundTool: 'dice', bonus: { str: 2, con: 1 }, classId: 'fighter', skills: ['athletics', 'perception'],
    method: 'standard', base: { str: 15, dex: 14, con: 13, int: 8, wis: 12, cha: 10 }, eqClass: 'A', eqBg: 'A', fightingStyle: 'defense', languages: ['elvish', 'giant'],
    masteries: ['longsword', 'greataxe', 'handaxe'],
  };
  assert.equal('notes' in choicesFromState(st), false, 'pas de notes : pas de champ');
  assert.equal('notes' in choicesFromState({ ...st, notes: '   ' }), false);
  const notes = storyMarkdown(rollStory({ from: { species: 'dwarf', classId: 'fighter', background: 'soldier' }, rng: seeded(5) }), { title: 'Passé', extra: 'Libre.' });
  const ch = choicesFromState({ ...st, notes: `  ${notes}  ` });
  assert.equal(ch.notes, notes);
  const { sheet } = finalSheet(ch, { lang: 'fr' });
  assert.equal(sheet.notes, notes);
});

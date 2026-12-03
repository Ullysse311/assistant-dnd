// Phrases « à dire » (chantier E, R13) : socle commun et phrases calculées depuis derive(), sans rien inventer
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { newSheet, derive, migrateTobin } from '../../shared/rules/index.js';
import { commonPhrases, sheetPhrases, myFeatures, phrasesFor, localize, termWith, actionKind, firstSentence } from '../../shared/phrases.js';

const srd = JSON.parse(fs.readFileSync(new URL('../../web/data/srd-classes.json', import.meta.url)));
const byId = (list, id) => list.find((p) => p.id === id);
const monk = () => newSheet({
  name: 'Mass Baf', class: 'monk', subclass: 'warrior-of-the-open-hand', species: 'orc', level: 5,
  abilities: { str: 12, dex: 18, con: 12, int: 10, wis: 12, cha: 7 }, feats: ['Savage Attacker'], skills: { acrobatics: 1, athletics: 1 },
  weapons: [{ name: 'Lance', nameEn: 'Spear', die: '1d6', ability: 'dex', type: 'Piercing' }],
});

test('socle commun : les actions du SRD, aucune trace de Tobin, FR et EN', () => {
  const c = commonPhrases();
  const ids = c.map((p) => p.id);
  for (const id of ['c-init', 'c-dash', 'c-dodge', 'c-help', 'c-ready', 'c-end', 'c-short', 'c-long', 'c-opportunity', 'c-potion']) assert.ok(ids.includes(id), id);
  const text = JSON.stringify(c);
  for (const w of ['Tobin', 'Vex', 'Nick', 'Lefty', 'boot', 'botte', 'Mass Baf', 'halfling', 'Luck']) assert.ok(!text.includes(w), `socle commun sans « ${w} »`);
  for (const p of c) { assert.ok(p.en && p.fr && p.sit.fr && p.sit.en, p.id); assert.equal(p.src, 'common'); }
  // SRD 5.2.1 : potion de guérison en action bonus, 2d4 + 2
  assert.match(byId(c, 'c-potion').en, /Bonus Action.*2d4 \+ 2/);
  // pas de marque
  assert.ok(!/D&D|Dungeons/i.test(text));
});

test('termes de jeu selon le style du joueur, sans parenthèses imbriquées', () => {
  assert.equal(termWith('bilingual')('Cunning Action', 'Ruse'), 'Cunning Action (Ruse)');
  assert.equal(termWith('french')('Cunning Action', 'Ruse'), 'Ruse');
  assert.equal(termWith('english')('Cunning Action', 'Ruse'), 'Cunning Action');
  assert.equal(termWith('bilingual')('Initiative', 'initiative'), 'Initiative');
  for (const style of ['bilingual', 'french']) {
    const all = [...commonPhrases({ termsStyle: style }), ...sheetPhrases(monk(), { termsStyle: style, srd })];
    for (const p of all) assert.ok(!/\([^()]*\([^()]*\)[^()]*\)/.test(p.fr), `parenthèses imbriquées (${style}) : ${p.fr}`);
  }
  const fr = byId(commonPhrases({ termsStyle: 'french' }), 'c-dash').fr;
  assert.ok(fr.includes('Pointe') && !fr.includes('Dash'), fr);
});

test('moine orc niveau 5 : attaques, Focus, Deflect, Stunning Strike, traits d’orc, Savage Attacker (chiffres du moteur)', () => {
  const s = monk();
  const d = derive(s);
  const ph = sheetPhrases(s, { srd });
  // attaque : bonus et dégâts calculés par le moteur
  const atk = d.attacks[0];
  const p = byId(ph, 's-atk-spear');
  assert.ok(p.en.includes(`d20 +${atk.hit}`) && p.en.includes(atk.dmg) && p.en.includes('Piercing'), p.en);
  // critique : dés doublés (avec le moteur 2.0, la lance du moine utilise le dé d'arts martiaux, d8 au niveau 5 : SRD p. 49)
  const critDice = String(atk.dmg).replace(/(\d*)d(\d+)/, (x, n, f) => `${(Number(n) || 1) * 2}d${f}`);
  assert.ok(byId(ph, 's-crit-spear').en.includes(critDice), `critique : dés doublés (${critDice})`);
  assert.match(byId(ph, 's-extra').en, /attack twice/);
  // moine 5 : dé d'arts martiaux d8, DD 8 + Sag + maîtrise = 12, Deflect 1d10 + Dex + niveau = 1d10 +9, Slow Fall 25
  assert.match(byId(ph, 'k-ma').en, /1d8/);
  assert.match(byId(ph, 'k-flurry').en, /1 Focus Point.*two Unarmed Strikes/);
  assert.match(byId(ph, 'k-deflect').en, /1d10 \+9/);
  assert.match(byId(ph, 'k-redirect').en, /DC 12, or 2d8 \+4/);
  assert.match(byId(ph, 'k-stun').en, /Constitution save, DC 12/);
  assert.match(byId(ph, 'k-slowfall').en, /by 25/);
  assert.match(byId(ph, 'k-metabolism').en, /1d8 \+ 5 Hit Points/);
  // orc : PV temporaires = maîtrise (3), Relentless Endurance proposée (pas imposée)
  assert.match(byId(ph, 't-adrenaline').en, /gain 3 Temporary Hit Points/);
  assert.match(byId(ph, 't-relentless').en, /^I drop to 0\?/);
  assert.ok(byId(ph, 'f-savage'), 'don Savage Attacker');
  // pas de phrase en double pour une ressource déjà dite
  assert.ok(!byId(ph, 'r-adrenaline-rush') && !byId(ph, 'r-uncanny-metabolism'));
  // tests : article « an » devant une voyelle, élision française
  assert.match(byId(ph, 's-skill-acrobatics').en, /make an Acrobatics check/);
  assert.match(byId(ph, 's-save-dex').fr, /^Sauvegarde de Dextérité/);
});

test('chiffres qui suivent la fiche : niveau 4 → 5 (le piège du lexique de Rémy figé au niveau 4)', () => {
  const s4 = newSheet({ name: 'M', class: 'monk', species: 'orc', level: 4, abilities: { dex: 18, wis: 12 } });
  const s5 = newSheet({ name: 'M', class: 'monk', species: 'orc', level: 5, abilities: { dex: 18, wis: 12 } });
  const p4 = sheetPhrases(s4), p5 = sheetPhrases(s5);
  assert.match(byId(p4, 'k-deflect').en, /1d10 \+8/);
  assert.match(byId(p5, 'k-deflect').en, /1d10 \+9/);
  assert.match(byId(p4, 't-adrenaline').en, /gain 2 Temporary/);
  assert.match(byId(p5, 't-adrenaline').en, /gain 3 Temporary/);
  assert.match(byId(p4, 'k-slowfall').en, /by 20/);
  assert.ok(!byId(p4, 'k-stun') && byId(p5, 'k-stun'), 'Stunning Strike au niveau 5 seulement');
});

test('Tobin (halfelin roublard voleur importé) : Sneak Attack, Cunning Action, Steady Aim, Luck, Alert', () => {
  const b = JSON.parse(fs.readFileSync(new URL('../fixtures/tobinhq-backup.json', import.meta.url)));
  const tobin = migrateTobin(b.docs['tobin/etat'], b.docs['tobin/fiche'], b.docs['tobin/inventaire']);
  const ph = sheetPhrases(tobin, { srd, termsStyle: 'french' });
  const d = derive(tobin);
  assert.ok(byId(ph, 'k-sneak').en.includes(`+${d.classStats.rogue.sneakAttack}`));
  assert.ok(byId(ph, 'k-cunning') && byId(ph, 'k-steady'));
  assert.ok(byId(ph, 't-luck') && byId(ph, 't-brave') && byId(ph, 't-stealthy'));
  assert.ok(byId(ph, 'f-alert'));
  assert.ok(byId(ph, 'k-cunning').fr.includes('Ruse'));
});

test('lanceur, guerrier drakéide, fiche légère, fiche abîmée : tolérance', () => {
  const wiz = sheetPhrases(newSheet({ name: 'W', class: 'wizard', level: 3, abilities: { int: 16 } }));
  assert.match(byId(wiz, 's-dc-wizard').en, /DC is 13/);
  assert.match(byId(wiz, 's-satk-wizard').en, /d20 \+5/);
  assert.match(byId(wiz, 's-slots').en, /level 1: 4 of 4, level 2: 2 of 2/);
  const f = sheetPhrases(newSheet({ name: 'F', class: 'fighter', level: 11, species: 'dragonborn', abilities: { con: 14 } }));
  assert.match(byId(f, 's-extra').en, /three times/);
  assert.match(byId(f, 'k-secondwind').en, /1d10 \+ 11/);
  // Breath Weapon (SRD 5.2.1) : DC 8 + Con + maîtrise = 14, 3d10 au niveau 11
  assert.match(byId(f, 't-breath').en, /DC 14, 3d10/);
  // suivi léger : quelques phrases, aucune erreur
  const light = phrasesFor({ name: 'x', hp: 12, ac: 13 });
  assert.ok(light.mine.length >= 3 && light.common.length > 20);
  assert.deepEqual(phrasesFor(null).mine, []);
  // champs inattendus (B1 enrichira derive) : la phrase disparaît plutôt que d'être fausse
  const odd = sheetPhrases({ name: 'y' }, { derived: { attacks: [{ name: 'Z', hit: 'nope' }, { en: 'Axe', toHit: 5, damage: '1d8+3', damageType: 'slashing' }], hp: { max: 0 } } });
  assert.ok(!odd.some((p) => p.id === 's-atk-z'));
  assert.match(byId(odd, 's-atk-axe').en, /d20 \+5\).*1d8\+3 Slashing/);
});

test('Mes aptitudes : type d’action et coût, techniques du moine, traits et dons', () => {
  const f = myFeatures(monk(), { srd });
  const get = (en) => f.find((x) => x.en === en);
  assert.equal(get('Martial Arts').act, 'bonus');
  assert.equal(get('Deflect Attacks').act, 'reaction');
  assert.match(get('Stunning Strike').cost.en, /1 Focus Point/);
  assert.equal(get("Monk's Focus").act, null, 'une réserve de points n’est pas une action');
  assert.match(get("Monk's Focus").cost.en, /Focus Points: 5 of 5/);
  assert.match(get('Patient Defense').cost.en, /0 or 1/);
  assert.equal(get('Adrenaline Rush').src, 'species');
  assert.equal(get('Savage Attacker').src, 'feat');
  assert.ok(f.every((x) => !x.sum || x.sum.length <= 181));
  // sans données SRD : au moins les ressources du moteur
  assert.ok(myFeatures(monk()).some((x) => x.res === 'focus'));
  assert.equal(actionKind('As a Bonus Action, you can… or take a Reaction'), 'bonus');
  assert.equal(actionKind('you can take a Reaction to halve'), 'reaction');
  assert.equal(firstSentence('One. Two.'), 'One.');
});

test('localize : situation dans la langue, phrase anglaise, traduction en français seulement', () => {
  const p = byId(commonPhrases(), 'c-end');
  assert.deepEqual(localize(p, 'en'), { sit: 'End of turn', say: 'That’s my turn.', tr: '', cost: '' });
  assert.equal(localize(p, 'fr').tr, 'J’ai fini mon tour.');
});

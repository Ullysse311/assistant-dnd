// Coller un bloc de texte (contenu maison) : nettoyage des copies de PDF, genre et langue, blocs de monstre et sorts
// en anglais et en français, formats 2024 et 2014, et aller-retour sur toutes les fiches du SRD 5.2.1 et du SRD 5.1
// (CC-BY-4.0) remises en forme de texte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanLines, detectKind, detectLang, parseBlock, entryHead, typeLine, abilities, levelLine, formKeys, IMPORTANT } from '../../web/src/views/_coller-logic.js';
import { toForm, fromForm, CRS } from '../../web/src/views/_maison-logic.js';

const data = (p) => JSON.parse(readFileSync(new URL(`../../web/data/${p}`, import.meta.url), 'utf8'));

// ------------------------------------------------------------ blocs de référence (SRD, CC-BY-4.0)
const GOBLIN_BOSS_2024 = `Goblin Boss
Small Fey (Goblinoid), Chaotic Neutral
AC 17 Initiative +2 (12)
HP 21 (6d6)
Speed 30 ft.
MOD SAVE MOD SAVE MOD SAVE
Str 10 +0 +0 Dex 15 +2 +2 Con 10 +0 +0
Int 10 +0 +0 Wis 8 −1 −1 Cha 10 +0 +0
Skills Stealth +6
Gear Chain Shirt, Scimitar, Shield, Shortbow
Senses Darkvision 60 ft.; Passive Perception 9
Languages Common, Goblin
CR 1 (XP 200; PB +2)
Actions
Multiattack. The goblin makes two attacks, using Scimitar or Shortbow in any combina-
tion.
Scimitar. Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Slashing damage, plus 2
(1d4) Slashing damage if the attack roll had Advantage.
Shortbow. Ranged Attack Roll: +4, range 80/320 ft. Hit: 5 (1d6 + 2) Piercing damage,
plus 2 (1d4) Piercing damage if the attack roll had Advantage.
Bonus Actions
Nimble Escape. The goblin takes the Disengage or Hide action.
Reactions
Redirect Attack. Trigger: A creature the goblin can see makes an attack roll against it.
Response: The goblin chooses a Small or Medium ally within 5 feet of itself. The goblin
and that ally swap places, and the ally becomes the target of the attack instead.`;

const GOBLIN_2014 = `GOBLIN
Small humanoid (goblinoid), neutral evil
Armor Class 15 (leather armor, shield)
Hit Points 7 (2d6)
Speed 30 ft.
STR DEX CON INT WIS CHA
8 (−1) 14 (+2) 10 (+0) 10 (+0) 8 (−1) 8 (−1)
Skills Stealth +6
Senses darkvision 60 ft., passive Perception 9
Languages Common, Goblin
Challenge 1/4 (50 XP)
Nimble Escape. The goblin can take the Disengage or Hide action as a bonus action on
each of its turns.
Actions
Scimitar. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2)
slashing damage.
Shortbow. Ranged Weapon Attack: +4 to hit, range 80/320 ft., one target. Hit: 5 (1d6
+ 2) piercing damage.`;

const CHEF_GOBELIN = `Chef gobelin
Fée de taille P (gobelinoïde), chaotique neutre
CA 17 Initiative +2 (12)
PV 21 (6d6)
Vitesse 9 m, escalade 6 m
FOR 10 +0 +0 DEX 15 +2 +2 CON 10 +0 +0
INT 10 +0 +0 SAG 8 −1 −1 CHA 10 +0 +0
Compétences Discrétion +6, Perspicacité +1
Résistances feu, froid
Sens vision dans le noir 18 m ; Perception passive 9
Langues commun, gobelin
FP 1 (PX 200 ; BM +2)
Actions
Attaques multiples. Le gobelin effectue deux attaques.
Cimeterre. Jet d'attaque au corps à corps : +4, allonge 1,50 m. Touché : 5 (1d6 + 2)
dégâts tranchants.
Actions bonus
Fuite agile. Le gobelin effectue l'action Se désengager ou Se cacher.`;

const SQUELETTE_2014 = `Squelette
Mort-vivant de taille M, loyal mauvais
Classe d'armure 13 (restes d'armure)
Points de vie 13 (2d8 + 4)
Vitesse 9 m
FOR DEX CON INT SAG CHA
10 (+0) 14 (+2) 15 (+2) 6 (-2) 8 (-1) 5 (-3)
Jets de sauvegarde Dex +4, Sag +1
Vulnérabilités aux dégâts contondant
Immunités contre les dégâts poison
Immunités contre les états épuisement, empoisonné
Sens vision dans le noir 18 m, Perception passive 9
Langues comprend les langues qu'il connaissait de son vivant mais ne peut pas parler
Puissance 1/4 (50 PX)
Actions
Épée courte. Attaque d'arme au corps à corps : +4 au toucher, allonge 1,50 m, une cible. Touché : 5 (1d6 + 2) dégâts perforants.`;

const FIREBALL_2024 = `Fireball
Level 3 Evocation (Sorcerer, Wizard)
Casting Time: Action
Range: 150 feet
Components: V, S, M (a ball of bat guano and
sulfur)
Duration: Instantaneous
A bright streak flashes from you to a point you choose within range and then blossoms
with a low roar into a fiery explosion. Each creature in a 20-foot-radius Sphere centered
on that point makes a Dexterity saving throw, taking 8d6 Fire damage on a failed save or
half as much damage on a successful one.
Flammable objects in the area that aren’t being worn or carried start burning.
Using a Higher-Level Spell Slot. The damage increases by 1d6 for each spell slot level
above 3.`;

// ------------------------------------------------------------ nettoyage, genre, langue
test('nettoyage : ligatures, espaces insécables, traits d’union conditionnels, césures, Markdown', () => {
  const l = cleanLines('## Fiery Imp\n***Hell­ish Reﬁection.*** The imp is ex-\ntremely ﬂuffy.\n- **Armor Class** 15\t(natural)');
  assert.deepEqual(l, ['Fiery Imp', 'Hellish Refiection. The imp is extremely fluffy.', 'Armor Class 15 (natural)']);
  assert.deepEqual(cleanLines('Two-\nHanded'), ['Two-', 'Handed']); // majuscule : pas une césure
  assert.deepEqual(cleanLines(''), ['']);
});

test('genre et langue reconnus ; texte quelconque refusé', () => {
  assert.equal(detectKind(GOBLIN_BOSS_2024), 'monstre');
  assert.equal(detectKind(GOBLIN_2014), 'monstre');
  assert.equal(detectKind(CHEF_GOBELIN), 'monstre');
  assert.equal(detectKind(FIREBALL_2024), 'sort');
  assert.equal(detectKind('Bonjour, voici ma liste de courses : pain, lait.'), null);
  assert.equal(detectLang(CHEF_GOBELIN), 'fr');
  assert.equal(detectLang(SQUELETTE_2014), 'fr');
  assert.equal(detectLang(GOBLIN_BOSS_2024), 'en');
  assert.deepEqual(parseBlock('   \n  '), { kind: null, error: 'empty' });
  assert.equal(parseBlock('Bonjour, voici ma liste de courses : pain, lait.').error, 'unknown');
});

test('lignes « Nom. Texte » : noms d’aptitude reconnus, phrases ordinaires refusées', () => {
  assert.deepEqual(entryHead('Fire Breath (Recharge 5–6). The dragon exhales fire.'), { n: 'Fire Breath (Recharge 5–6)', d: 'The dragon exhales fire.' });
  assert.deepEqual(entryHead('Legendary Resistance (3/Day, or 4/Day in Lair). If the dragon fails.'), { n: 'Legendary Resistance (3/Day, or 4/Day in Lair)', d: 'If the dragon fails.' });
  assert.equal(entryHead('It flies. Then it lands.'), null);
  assert.equal(entryHead('Hit: 5 (1d6 + 2) Slashing damage.'), null);
  assert.equal(entryHead('the goblin hides. Then.'), null);
  assert.deepEqual(entryHead('Souffle de feu (recharge 5-6). Le dragon souffle.', 'fr'), { n: 'Souffle de feu (recharge 5-6)', d: 'Le dragon souffle.' });
  assert.equal(entryHead('Le gobelin se cache. Puis.', 'fr'), null);
  assert.equal(entryHead('Touché : 5 dégâts.', 'fr'), null);
});

test('ligne de type : tailles, types et alignements anglais et français', () => {
  assert.deepEqual(typeLine('Small Fey (Goblinoid), Chaotic Neutral'), { sz: 'Small', ty: 'fey', al: 'chaotic neutral' });
  assert.deepEqual(typeLine('Medium or Small Humanoid, Neutral'), { sz: 'Medium', ty: 'humanoid', al: 'neutral' });
  assert.deepEqual(typeLine('Medium swarm of Tiny beasts, unaligned'), { sz: 'Medium', ty: 'swarm of tiny beasts', al: 'unaligned' });
  assert.deepEqual(typeLine('Humanoïde (gobelinoïde) de taille P, neutre mauvais', 'fr'), { sz: 'Small', ty: 'humanoid', al: 'neutral evil' });
  assert.deepEqual(typeLine('Dragon de taille TG, chaotique mauvais', 'fr'), { sz: 'Huge', ty: 'dragon', al: 'chaotic evil' });
  assert.deepEqual(typeLine('Créature artificielle de taille G, sans alignement', 'fr'), { sz: 'Large', ty: 'construct', al: 'unaligned' });
  assert.deepEqual(typeLine('Nuée de taille M de bêtes de taille TP, sans alignement', 'fr'), { sz: 'Medium', ty: 'swarm of tiny beasts', al: 'unaligned' });
  assert.equal(typeLine('Armor Class 15'), null);
});

test('caractéristiques : tableau 2024 (sauvegardes maîtrisées), en-tête 2014, valeurs une par ligne', () => {
  assert.deepEqual(abilities('Str 18 +4 +4 Dex 10 +0 +3 Con 14 +2 +2\nInt 3 −4 −4 Wis 12 +1 +4 Cha 7 −2 −2'), { ab: [18, 10, 14, 3, 12, 7], saves: { dex: 3, wis: 4 } });
  assert.deepEqual(abilities('STR DEX CON INT WIS CHA\n8 (−1) 14 (+2) 10 (+0)\n10 (+0) 8 (−1) 8 (−1)').ab, [8, 14, 10, 10, 8, 8]);
  assert.deepEqual(abilities('STR\n8 (-1)\nDEX\n14 (+2)\nCON\n10 (+0)\nINT\n10 (+0)\nWIS\n8 (-1)\nCHA\n8 (-1)').ab, [8, 14, 10, 10, 8, 8]);
  assert.equal(abilities('Str 10 Dex 12'), null);
});

// ------------------------------------------------------------ monstres
test('monstre 2024 (anglais, copie de PDF repliée) : toutes les rubriques', () => {
  const r = parseBlock(GOBLIN_BOSS_2024);
  assert.equal(r.kind, 'monstre'); assert.equal(r.lang, 'en'); assert.deepEqual(r.missing, []);
  const d = r.data;
  assert.equal(d.n, 'Goblin Boss'); assert.equal(d.fr, undefined);
  assert.deepEqual([d.sz, d.ty, d.al, d.ac, d.hp, d.hd, d.spd, d.cr], ['Small', 'fey', 'chaotic neutral', 17, 21, '6d6', '30 ft.', '1']);
  assert.deepEqual(d.ab, [10, 15, 10, 10, 8, 10]);
  assert.equal(d.sv, undefined); // sauvegardes égales aux modificateurs : pas de maîtrise
  assert.equal(d.sk, 'Stealth +6'); assert.equal(d.sen, 'Darkvision 60 ft.; Passive Perception 9'); assert.equal(d.lng, 'Common, Goblin');
  assert.deepEqual(d.ac_.map((x) => x.n), ['Multiattack', 'Scimitar', 'Shortbow']);
  assert.equal(d.ac_[0].d, 'The goblin makes two attacks, using Scimitar or Shortbow in any combination.');
  assert.match(d.ac_[1].d, /Slashing damage, plus 2 \(1d4\) Slashing damage if the attack roll had Advantage\.$/);
  assert.deepEqual(d.ba, [{ n: 'Nimble Escape', d: 'The goblin takes the Disengage or Hide action.' }]);
  assert.match(d.re[0].d, /^Trigger: .* Response: .* instead\.$/);
  assert.equal(d.d, 'Gear: Chain Shirt, Scimitar, Shield, Shortbow');
});

test('monstre 2014 (anglais) : en-tête de caractéristiques, traits sans titre, FP en fraction', () => {
  const r = parseBlock(GOBLIN_2014);
  const d = r.data;
  assert.equal(d.n, 'Goblin'); // nom en capitales remis en forme
  assert.deepEqual([d.sz, d.ty, d.al, d.ac, d.hp, d.hd, d.cr], ['Small', 'humanoid', 'neutral evil', 15, 7, '2d6', '1/4']);
  assert.deepEqual(d.ab, [8, 14, 10, 10, 8, 8]);
  assert.equal(d.sen, 'Darkvision 60 ft.; Passive Perception 9');
  assert.deepEqual(d.tr.map((x) => x.n), ['Nimble Escape']);
  assert.equal(d.tr[0].d, 'The goblin can take the Disengage or Hide action as a bonus action on each of its turns.');
  assert.deepEqual(d.ac_.map((x) => x.n), ['Scimitar', 'Shortbow']);
  assert.match(d.ac_[1].d, /Hit: 5 \(1d6 \+ 2\) piercing damage\.$/);
});

test('monstre 2024 en français : conversions vers le format des règles (anglais, pieds)', () => {
  const r = parseBlock(CHEF_GOBELIN);
  assert.equal(r.lang, 'fr');
  const d = r.data;
  assert.equal(d.n, 'Chef gobelin'); assert.equal(d.fr, 'Chef gobelin');
  assert.deepEqual([d.sz, d.ty, d.al, d.ac, d.hp, d.cr], ['Small', 'fey', 'chaotic neutral', 17, 21, '1']);
  assert.equal(d.spd, '30 ft., Climb 20 ft.');
  assert.equal(d.sk, 'Stealth +6, Insight +1');
  assert.equal(d.res, 'fire, cold');
  assert.equal(d.sen, 'Darkvision 60 ft.; Passive Perception 9');
  assert.equal(d.lng, 'Common, Goblin');
  assert.deepEqual(d.ac_.map((x) => x.n), ['Attaques multiples', 'Cimeterre']);
  assert.match(d.ac_[1].d, /^Jet d'attaque .* dégâts tranchants\.$/); // texte gardé en français
  assert.deepEqual(d.ba.map((x) => x.n), ['Fuite agile']);
});

test('monstre 2014 en français : sauvegardes, vulnérabilités, immunités, états, Puissance', () => {
  const d = parseBlock(SQUELETTE_2014).data;
  assert.deepEqual([d.sz, d.ty, d.al, d.ac, d.hp, d.hd, d.spd, d.cr], ['Medium', 'undead', 'lawful evil', 13, 13, '2d8 + 4', '30 ft.', '1/4']);
  assert.deepEqual(d.ab, [10, 14, 15, 6, 8, 5]);
  assert.equal(d.sv, 'DEX +4, WIS +1');
  assert.equal(d.vul, 'bludgeoning'); assert.equal(d.imm, 'poison'); assert.equal(d.ci, 'Exhaustion, Poisoned');
  assert.equal(d.sen, 'Darkvision 60 ft.; Passive Perception 9');
  assert.deepEqual(d.ac_.map((x) => x.n), ['Épée courte']);
});

test('actions légendaires : « Legendary Action Uses » (2024) et paragraphe d’introduction (2014)', () => {
  const head = 'Young Thing\nLarge Dragon, Chaotic Evil\nAC 18\nHP 178 (17d10 + 85)\nSpeed 40 ft., fly 80 ft. (hover)\nStr 23 +6 +6 Dex 10 +0 +3 Con 21 +5 +5 Int 14 +2 +2 Wis 11 +0 +3 Cha 19 +4 +4\nImmunities Fire; Charmed, Frightened\nSenses Blindsight 30 ft., Darkvision 120 ft.; Passive Perception 20\nCR 10 (XP 5,900, or 7,200 in lair; PB +4)\n';
  const a = parseBlock(`${head}Legendary Actions\nLegendary Action Uses: 3 (4 in Lair). Immediately after another creature’s turn, the dragon can expend a use.\nPounce. The dragon moves up to half its Speed.`).data;
  assert.equal(a.spd, '40 ft., Fly 80 ft. (hover)');
  assert.equal(a.sv, 'DEX +3, WIS +3'); assert.equal(a.imm, 'fire'); assert.equal(a.ci, 'Charmed, Frightened'); assert.equal(a.cr, '10');
  assert.deepEqual(a.la, [{ n: 'Legendary Action Uses', d: '3 (4 in Lair). Immediately after another creature’s turn, the dragon can expend a use.' }, { n: 'Pounce', d: 'The dragon moves up to half its Speed.' }]);
  const b = parseBlock(`${head}Legendary Actions\nThe dragon can take 3 legendary actions, choosing from the options below.\nDetect. The dragon makes a Wisdom (Perception) check.`).data;
  assert.deepEqual(b.la.map((x) => x.n), ['Legendary Action Uses', 'Detect']);
});

test('copies abîmées : statistiques collées sur une ligne, Markdown d’une page web, signes moins, insécables', () => {
  const one = parseBlock('Bog Lurker\nMedium Monstrosity, Unaligned\nAC 13 Initiative +1 (11) HP 30 (4d8 + 12) Speed 30 ft., swim 30 ft.\nStr 14 +2 +2 Dex 12 +1 +1 Con 16 +3 +3 Int 6 −2 −2 Wis 10 +0 +0 Cha 6 −2 −2\nCR 2 (XP 450; PB +2)\nActions\nBite. Melee Attack Roll: +4, reach 5 ft. Hit: 7 (1d10 + 2) Piercing damage.').data;
  assert.deepEqual([one.ac, one.hp, one.hd, one.spd, one.cr], [13, 30, '4d8 + 12', '30 ft., Swim 30 ft.', '2']);
  const web = parseBlock('# Mud Imp\n*Tiny Fiend (Devil), Lawful Evil*\n\n**Armor Class** 13\n\n**Hit Points** 10 (3d4 + 3)\n\n**Speed** 20 ft.\n\n| STR | DEX | CON | INT | WIS | CHA |\n|---|---|---|---|---|---|\n| 6 (−2) | 17 (+3) | 13 (+1) | 11 (+0) | 12 (+1) | 14 (+2) |\n\n**Challenge** 1 (200 XP)\n\n***Devil’s Sight.*** Magical darkness doesn’t impede the imp’s darkvision.\n\n### Actions\n\n***Sting.*** *Melee Weapon Attack:* +5 to hit.').data;
  assert.deepEqual([web.n, web.sz, web.ty, web.ac, web.hp, web.hd, web.cr], ['Mud Imp', 'Tiny', 'fiend', 13, 10, '3d4 + 3', '1']);
  assert.deepEqual(web.ab, [6, 17, 13, 11, 12, 14]);
  assert.deepEqual(web.tr.map((x) => x.n), ['Devil’s Sight']);
  assert.deepEqual(web.ac_.map((x) => x.n), ['Sting']);
});

test('genre imposé sur un texte partiel : ce qui manque est signalé', () => {
  const r = parseBlock('Claw. Melee Attack Roll: +4, reach 5 ft. Hit: 6 (1d8 + 2) Slashing damage.', { kind: 'monstre' });
  assert.equal(r.kind, 'monstre');
  assert.ok(r.missing.includes('ac') && r.missing.includes('hp') && r.missing.includes('cr'));
  const s = parseBlock('Mind Spark\nCasting Time: Action\nRange: 60 feet', { kind: 'sort' });
  assert.equal(s.data.ct, 'Action'); assert.equal(s.data.rng, '60 feet');
  assert.ok(s.missing.includes('lvl') && s.missing.includes('cmp') && s.missing.includes('dur'));
});

// ------------------------------------------------------------ sorts
test('sort 2024 (anglais) : niveau, école, classes, matériaux repliés, emplacement supérieur', () => {
  const r = parseBlock(FIREBALL_2024);
  assert.equal(r.kind, 'sort'); assert.deepEqual(r.missing, []);
  const d = r.data;
  assert.deepEqual([d.n, d.lvl, d.sch, d.ct, d.rng, d.cmp, d.mat, d.dur, d.conc, d.rit], ['Fireball', 3, 'Evocation', 'Action', '150 feet', 'V S M', 'a ball of bat guano and sulfur', 'Instantaneous', false, undefined]);
  assert.deepEqual(d.cls, ['Sorcerer', 'Wizard']);
  assert.equal(d.d.split('\n').length, 2);
  assert.match(d.d, /^A bright streak .* successful one\.\nFlammable objects .* start burning\.$/);
  assert.equal(d.hl, 'The damage increases by 1d6 for each spell slot level above 3.');
});

test('sort 2014 (anglais) : rituel, concentration, « 1 action », classes en fin de bloc', () => {
  const d = parseBlock('Detect Magic\n1st-level divination (ritual)\nCasting Time: 1 action\nRange: Self\nComponents: V, S\nDuration: Concentration, up to 10 minutes\nFor the duration, you sense the presence of magic within 30 feet of you.\nClasses: Bard, Cleric, Druid').data;
  assert.deepEqual([d.lvl, d.sch, d.rit, d.ct, d.rng, d.cmp, d.dur, d.conc], [1, 'Divination', true, 'Action', 'Self', 'V S', 'up to 10 minutes', true]);
  assert.deepEqual(d.cls, ['Bard', 'Cleric', 'Druid']);
  assert.equal(d.d, 'For the duration, you sense the presence of magic within 30 feet of you.');
  const c = parseBlock('Shocking Grasp\nEvocation cantrip\nCasting Time: 1 action\nRange: Touch\nComponents: V, S\nDuration: Instantaneous\nLightning springs from your hand.').data;
  assert.equal(c.lvl, 0); assert.equal(c.rng, 'Touch');
  const re = parseBlock('Feather Fall\n1st-level transmutation\nCasting Time: 1 reaction, which you take when you or a creature within 60 feet of you falls\nRange: 60 feet\nComponents: V, M (a small feather or piece of down)\nDuration: 1 minute\nChoose up to five falling creatures.').data;
  assert.equal(re.ct, 'Reaction, which you take when you or a creature within 60 feet of you falls');
  assert.deepEqual([re.cmp, re.mat], ['V M', 'a small feather or piece of down']);
});

test('sorts en français : écoles (Invocation = Conjuration), classes, distances en pieds, durées', () => {
  const b = parseBlock('Boule de feu\nÉvocation de niveau 3 (Ensorceleur, Magicien)\nTemps d’incantation : action\nPortée : 45 mètres\nComposantes : V, S, M (une boule de guano de chauve-souris et du soufre)\nDurée : instantanée\nUne traînée lumineuse jaillit de vous.\nAux niveaux supérieurs. Les dégâts augmentent de 1d6 par niveau au-delà du 3.');
  assert.equal(b.lang, 'fr');
  const d = b.data;
  assert.deepEqual([d.n, d.fr, d.lvl, d.sch, d.ct, d.rng, d.cmp, d.dur], ['Boule de feu', 'Boule de feu', 3, 'Evocation', 'Action', '150 feet', 'V S M', 'Instantaneous']);
  assert.deepEqual(d.cls, ['Sorcerer', 'Wizard']);
  assert.equal(d.mat, 'une boule de guano de chauve-souris et du soufre');
  assert.equal(d.hl, 'Les dégâts augmentent de 1d6 par niveau au-delà du 3.');
  const h = parseBlock('Maléfice\nniveau 1 - enchantement\nTemps d\'incantation : 1 action bonus\nPortée : 27 mètres\nComposantes : V, S, M (l\'œil pétrifié d\'un triton)\nDurée : concentration, jusqu\'à 1 heure\nVous placez une malédiction sur une créature.').data;
  assert.deepEqual([h.lvl, h.sch, h.ct, h.rng, h.dur, h.conc], [1, 'Enchantment', 'Bonus Action', '90 feet', 'up to 1 hour', true]);
  const i = parseBlock('Nappe de brouillard\nInvocation de niveau 1 (Druide, Rôdeur, Ensorceleur, Magicien)\nTemps d\'incantation : 1 action\nPortée : 36 mètres\nComposantes : V, S\nDurée : concentration, jusqu\'à 1 heure\nVous créez une sphère de brouillard de 6 mètres de rayon.').data;
  assert.equal(i.sch, 'Conjuration'); assert.deepEqual(i.cls, ['Druid', 'Ranger', 'Sorcerer', 'Wizard']);
  const p = parseBlock('Mains brûlantes\nÉvocation de niveau 1\nTemps d\'incantation : 1 action\nPortée : personnelle (cône de 4,50 mètres)\nComposantes : V, S\nDurée : instantanée\nUne mince nappe de flammes jaillit.').data;
  assert.equal(p.rng, 'Self (15-foot Cone)');
  assert.deepEqual(levelLine('Sort mineur de divination (Barde, Clerc)'), { lvl: 0, sch: 'Divination', cls: ['Bard', 'Cleric'] });
  assert.deepEqual(levelLine('Tour de magie - nécromancie'), { lvl: 0, sch: 'Necromancy' });
});

// ------------------------------------------------------------ formulaire
test('vers le formulaire et retour : valeurs acceptées par le serveur', () => {
  const m = parseBlock(GOBLIN_BOSS_2024);
  const v = toForm('monstre', m.data);
  assert.equal(v.cr, '1'); assert.equal(v.str, '10'); assert.equal(v.wis, '8');
  assert.match(v.ac_, /^Multiattack\. The goblin makes two attacks/);
  const back = fromForm('monstre', v);
  assert.deepEqual(back.ab, [10, 15, 10, 10, 8, 10]);
  assert.ok(CRS.includes(back.cr));
  assert.deepEqual(back.ac_.map((x) => x.n), ['Multiattack', 'Scimitar', 'Shortbow']);
  const s = toForm('sort', parseBlock(FIREBALL_2024).data);
  assert.deepEqual([s.lvl, s.sch, s.cls, s.cmp], ['3', 'Evocation', 'Sorcerer, Wizard', 'V S M']);
  assert.deepEqual(formKeys('monstre', ['n', 'ab', 'cr']), ['n', 'str', 'dex', 'con', 'int', 'wis', 'cha', 'cr']);
  assert.deepEqual(formKeys('sort', ['lvl']), ['lvl']);
  assert.ok(IMPORTANT.monstre.includes('ab') && IMPORTANT.sort.includes('dur'));
});

// ------------------------------------------------------------ aller-retour sur le SRD
const crText = (c) => (c === 0.125 ? '1/8' : c === 0.25 ? '1/4' : c === 0.5 ? '1/2' : String(c));
const sign = (n) => (n >= 0 ? '+' : '−') + Math.abs(n);
const mod = (v) => Math.floor((v - 10) / 2);
const title = (s) => String(s).replace(/(^|[\s(])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
const P = (x) => (Array.isArray(x) ? { n: x[0], d: x[1] } : x);
/** Repli comme un PDF (88 caractères), paragraphe par paragraphe. */
const wrap = (text, w = 88) => String(text).split('\n').map((para) => { const out = []; let cur = ''; for (const word of para.split(' ')) { if (`${cur} ${word}`.trim().length > w) { out.push(cur); cur = word; } else cur = `${cur} ${word}`.trim(); } if (cur) out.push(cur); return out.join('\n'); }).join('\n');

function monster2024(m) {
  const sv = {};
  for (const p of String(m.sv || '').split(/,\s*/)) { const x = /^(\w+)\s*([+−-]\d+)/.exec(p); if (x) sv[x[1].toLowerCase()] = x[2].replace('-', '−'); }
  const ab = ['Str', 'Dex', 'Con', 'Int', 'Wis', 'Cha'].map((a, i) => `${a} ${m.ab[i]} ${sign(mod(m.ab[i]))} ${sv[a.toLowerCase()] || sign(mod(m.ab[i]))}`);
  const L = [m.n, `${m.sz} ${title(m.ty)}, ${title(m.al)}`, `AC ${m.ac} Initiative ${sign(mod(m.ab[1]))} (${10 + mod(m.ab[1])})`, `HP ${m.hp}${m.hd ? ` (${m.hd})` : ''}`, `Speed ${m.spd}`, 'MOD SAVE MOD SAVE MOD SAVE', ab.slice(0, 3).join(' '), ab.slice(3).join(' ')];
  if (m.sk) L.push(`Skills ${m.sk}`);
  if (m.vul) L.push(`Vulnerabilities ${title(m.vul)}`);
  if (m.res) L.push(`Resistances ${title(m.res)}`);
  if (m.imm || m.ci) L.push(`Immunities ${[title(m.imm || ''), m.ci].filter(Boolean).join('; ')}`);
  if (m.gear) L.push(`Gear ${m.gear}`);
  L.push(`Senses ${m.sen}`, `Languages ${m.lng || 'None'}`, `CR ${crText(m.cr)} (XP ${Number(m.xp).toLocaleString('en')}; PB +${m.pb})`);
  for (const [k, h] of [['tr', 'Traits'], ['ac_', 'Actions'], ['ba', 'Bonus Actions'], ['re', 'Reactions'], ['la', 'Legendary Actions']]) {
    if (!m[k]?.length) continue;
    L.push(h);
    for (const e of m[k].map(P)) L.push(wrap(e.n === 'Legendary Action Uses' ? `${e.n}: ${e.d}` : `${e.n}. ${e.d}`));
  }
  return L.join('\n');
}
function monster2014(m) {
  const L = [m.n.toUpperCase(), `${m.sz} ${m.ty}, ${m.al}`, `Armor Class ${m.ac}`, `Hit Points ${m.hp}${m.hd ? ` (${m.hd})` : ''}`, `Speed ${m.spd.replace(/Climb|Fly|Swim|Burrow/g, (w) => w.toLowerCase())}`, 'STR DEX CON INT WIS CHA', m.ab.map((v) => `${v} (${sign(mod(v))})`).join(' ')];
  if (m.sv) L.push(`Saving Throws ${m.sv.replace(/\b([A-Z])([A-Z]{2})\b/g, (x, a, b) => a + b.toLowerCase())}`);
  if (m.sk) L.push(`Skills ${m.sk}`);
  if (m.vul) L.push(`Damage Vulnerabilities ${m.vul}`);
  if (m.res) L.push(`Damage Resistances ${m.res}`);
  if (m.imm) L.push(`Damage Immunities ${m.imm}`);
  if (m.ci) L.push(`Condition Immunities ${m.ci.toLowerCase()}`);
  L.push(`Senses ${m.sen.replace(/Darkvision|Blindsight|Tremorsense|Truesight/g, (w) => w.toLowerCase()).replace('Passive', 'passive').replace(/;/g, ',')}`, `Languages ${m.lng || '—'}`, `Challenge ${crText(m.cr)} (${Number(m.xp).toLocaleString('en')} XP)`);
  for (const e of (m.tr || []).map(P)) L.push(wrap(`${e.n}. ${e.d}`));
  for (const [k, h] of [['ac_', 'Actions'], ['ba', 'Bonus Actions'], ['re', 'Reactions'], ['la', 'Legendary Actions']]) {
    if (!m[k]?.length) continue;
    L.push(h);
    if (k === 'la') L.push(wrap(`The ${m.n.toLowerCase()} can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn.`));
    for (const e of m[k].map(P)) L.push(wrap(`${e.n}. ${e.d}`));
  }
  return L.join('\n');
}
function monsterDiff(m, r, fmt) {
  const d = r.data || {};
  if (r.kind !== 'monstre') return [`genre ${r.kind}`];
  const bad = [];
  // 2014 : nom en capitales dans le PDF, la casse d'origine ne se retrouve pas toujours (« Will-O’-Wisp »)
  if (fmt === '2014' ? String(d.n).toLowerCase() !== m.n.toLowerCase() : d.n !== m.n) bad.push('n');
  for (const k of ['ac', 'hp']) if (String(d[k]) !== String(m[k])) bad.push(k);
  if (d.sz !== String(m.sz).split(' ')[0]) bad.push('sz');
  if ((d.hd || '') !== (m.hd || '')) bad.push('hd');
  if (d.cr !== crText(m.cr)) bad.push('cr');
  if (d.ty !== String(m.ty).toLowerCase()) bad.push('ty');
  if (JSON.stringify(d.ab) !== JSON.stringify(m.ab)) bad.push('ab');
  if ((d.sk || '') !== (m.sk || '')) bad.push('sk');
  if ((d.sv || '').toUpperCase() !== (m.sv || '').toUpperCase()) bad.push('sv');
  if ((d.ci || '').toLowerCase() !== (m.ci || '').toLowerCase()) bad.push('ci');
  for (const k of ['tr', 'ac_', 'ba', 're', 'la']) {
    const want = (m[k] || []).map(P).map((e) => e.n);
    const texts = (m[k] || []).map(P).map((e) => e.d).join(' ');
    // sous-rubriques écrites dans le texte d'une action (« Fire Breath. » dans « Breath Weapons ») : coupées, c'est admis
    const got = (d[k] || []).map((e) => e.n).filter((g, i) => !(fmt === '2014' && k === 'la' && i === 0 && g === 'Legendary Action Uses')).filter((g) => want.includes(g) || !texts.includes(`${g}.`));
    if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(k);
  }
  return bad;
}

test('aller-retour : les 349 monstres du SRD 5.2.1 remis en texte 2024 sont relus', () => {
  const list = data('srd-monstres.json');
  const fails = list.map((m) => [m.id, monsterDiff(m, parseBlock(monster2024(m)), '2024')]).filter(([, b]) => b.length);
  // giant-fly : fiche abîmée dans les données (langues mêlées à d'autres textes)
  assert.deepEqual(fails.filter(([id]) => id !== 'giant-fly'), []);
});

test('aller-retour : les monstres du SRD 5.1 remis en texte 2014 sont relus (99 % au moins)', () => {
  const list = data('rulesets/srd51/srd-monstres.json');
  const fails = list.map((m) => [m.id, monsterDiff(m, parseBlock(monster2014(m)), '2014')]).filter(([, b]) => b.length);
  assert.ok(fails.length <= Math.floor(list.length / 100), JSON.stringify(fails));
  for (const [, b] of fails) assert.deepEqual(b.filter((k) => !['tr', 'ac_'].includes(k)), []); // seuls des noms d'aptitudes peuvent manquer
});

const ord = (n) => n + (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');
const spell2024 = (s) => [s.n, s.lvl ? `Level ${s.lvl} ${s.sch} (${s.cls.join(', ')})` : `${s.sch} Cantrip (${s.cls.join(', ')})`, `Casting Time: ${s.ct}${s.rit ? ' or Ritual' : ''}`, `Range: ${s.rng}`,
  `Components: ${s.cmp.split(' ').join(', ')}${s.mat ? ` (${s.mat})` : ''}`, `Duration: ${s.conc ? 'Concentration, ' : ''}${s.dur}`, wrap(s.d), s.hl ? wrap(`Using a Higher-Level Spell Slot. ${s.hl}`) : ''].filter(Boolean).join('\n');
const spell2014 = (s) => [s.n, (s.lvl ? `${ord(s.lvl)}-level ${s.sch.toLowerCase()}` : `${s.sch} cantrip`) + (s.rit ? ' (ritual)' : ''), `Casting Time: ${s.ct.replace(/^Action/, '1 action').replace(/^Bonus Action/, '1 bonus action').replace(/^Reaction/, '1 reaction')}`,
  `Range: ${s.rng}`, `Components: ${s.cmp.split(' ').join(', ')}${s.mat ? ` (${s.mat.replace(/\.$/, '')})` : ''}`, `Duration: ${s.conc ? 'Concentration, up to ' : ''}${s.dur.replace(/^up to /i, '')}`, wrap(s.d), s.hl ? wrap(`At Higher Levels. ${s.hl}`) : '', `Classes: ${s.cls.join(', ')}`].filter(Boolean).join('\n');
function spellDiff(s, r) {
  const d = r.data || {};
  if (r.kind !== 'sort') return [`genre ${r.kind}`];
  const bad = [];
  for (const k of ['n', 'lvl', 'sch', 'rng', 'cmp', 'ct']) if (String(d[k]) !== String(s[k])) bad.push(k);
  const nd = (x) => String(x || '').replace(/^up to /i, '').toLowerCase();
  if (nd(d.dur) !== nd(s.dur)) bad.push('dur');
  if (!!d.conc !== !!s.conc) bad.push('conc');
  if (!!d.rit !== !!s.rit) bad.push('rit');
  if ((d.mat || '').replace(/\.$/, '') !== (s.mat || '').replace(/\.$/, '')) bad.push('mat');
  if (JSON.stringify(d.cls || []) !== JSON.stringify(s.cls || [])) bad.push('cls');
  if (!String(d.d || '').replace(/\s+/g, ' ').startsWith(s.d.replace(/\*+/g, '').replace(/\s+/g, ' ').slice(0, 60))) bad.push('d');
  return bad;
}

test('aller-retour : les sorts du SRD 5.2.1 (texte 2024) et du SRD 5.1 (texte 2014) sont relus', () => {
  for (const [file, render] of [['srd-sorts.json', spell2024], ['rulesets/srd51/srd-sorts.json', spell2014]]) {
    const list = data(file);
    const fails = list.map((s) => [s.id, spellDiff(s, parseBlock(render(s)))]).filter(([, b]) => b.length);
    assert.deepEqual(fails, [], file);
  }
});

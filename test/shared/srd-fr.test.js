/* SRD 5.2.1 officiel en français (4.0, chantier srd-francais) : couverture des données françaises (web/data/fr), noms
   officiels et alias, logique d'affichage (shared/srd-fr.js) ; contrôles ponctuels contre le PDF français (variable
   FR_SRD_PDF, sautés sans le PDF ou sans pdftohtml, comme SRD_PDF pour le PDF anglais). */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { frPdfPath, hasPdftohtml } from '../../scripts/rulesets/srd-fr-texte.mjs';
import { FR_FILES, FR_FILE_OF, joinVf, texte, langue, vfOf, frUrlOf, nomCapacite, hasFr, SRD52_ATTRIBUTION_FR, sousListe, vfClasses } from '../../shared/srd-fr.js';
import { FEATURE_FR } from '../../shared/rules/progression.js';
import { BACKGROUNDS } from '../../shared/rules/creation.js';
import { RULESETS } from '../../shared/rulesets.js';

const data = (f) => JSON.parse(fs.readFileSync(new URL(`../../web/data/${f}`, import.meta.url), 'utf8'));
const fr = (f) => data(`fr/${f}`);

/**
 * Fiches anglaises sans pendant français, avec la raison. Toute autre fiche du SRD 5.2.1 doit avoir son texte français.
 * - monstres « legacy » : formes des lycanthropes et du vampire reprises du SRD 5.1 (2014) pour les campagnes existantes ;
 *   le SRD 5.2.1 (anglais comme français) n'en a pas de profil séparé.
 */
const EXCEPTIONS = {
  monstre: new Map(data('srd-monstres.json').filter((m) => m.legacy).map((m) => [m.id, 'forme héritée du SRD 5.1, sans profil dans le SRD 5.2.1'])),
};

test('couverture : chaque sort, monstre, objet magique et entrée du glossaire a son texte français (ou est une exception motivée)', () => {
  const cas = [['sort', 'srd-sorts.json'], ['monstre', 'srd-monstres.json'], ['objet', 'srd-objets.json'], ['regle', 'srd-regles.json']];
  for (const [kind, file] of cas) {
    const en = data(file), vf = fr(file);
    const ex = EXCEPTIONS[kind] || new Map();
    for (const x of en) {
      if (ex.has(x.id)) { assert.ok(!vf[x.id], `${kind} ${x.id} : exception mais texte présent (retirer l'exception)`); continue; }
      const v = vf[x.id];
      assert.ok(v, `${kind} ${x.id} (${x.n}) : pas de texte français`);
      assert.ok(v.n && v.n.length > 1, `${kind} ${x.id} : nom français`);
      if (kind === 'monstre') assert.ok(v.ty && (v.ac_ || v.tr || v.sen), `${x.id} : profil français incomplet`);
      else assert.ok(v.d && v.d.length > 10, `${kind} ${x.id} : description française`);
    }
    // aucune fiche française orpheline
    const ids = new Set(en.map((x) => x.id));
    for (const id of Object.keys(vf)) assert.ok(ids.has(id), `${file} : ${id} inconnu des données anglaises`);
  }
  assert.equal(Object.keys(fr('srd-sorts.json')).length, 339);
  assert.equal(Object.keys(fr('srd-objets.json')).length, 277);
  assert.equal(Object.keys(fr('srd-monstres.json')).length, 349 - 18);
  assert.equal(Object.keys(fr('srd-regles.json')).length, 238, 'glossaire (155), chapitres de règles (48) et boîte à outils (35)');
});

test('couverture : dons, propriétés et bottes d’armes, poisons (srd-classes.json, par section)', () => {
  const en = data('srd-classes.json'), vf = fr('srd-classes.json');
  const idx = data('srd-index.json');
  for (const [sec, kind, n] of [['feats', 'don', 17], ['wprops', 'propriete', 10], ['masteries', 'maitrise', 8], ['poisons', 'poison', 14]]) {
    assert.equal(en[sec].length, n, sec);
    assert.deepEqual(Object.keys(vf[sec]).sort(), en[sec].map((x) => x.id).sort(), `${sec} : chaque fiche a son texte français`);
    for (const x of en[sec]) {
      const v = vf[sec][x.id];
      assert.ok(v.n && v.d && v.d.length > 20, `${sec} ${x.id}`);
      assert.equal(x.fr, v.n, `${sec} ${x.id} : nom officiel`);
      const row = idx.find((r) => r[0] === kind && r[1] === x.id);
      if (row) assert.equal(row[3], v.n, `${kind} ${x.id} : index`);
    }
  }
  // finitions-b : classes, sous-classes et espèces ont maintenant leurs sections (test « classes, aptitudes… » plus bas)
  for (const sec of ['classes', 'subclasses', 'species', 'aptitudes', 'backgrounds']) assert.ok(vf[sec], sec);
  assert.equal(vf.feats['great-weapon-fighting'].n, 'Armes à deux mains');
  assert.match(vf.feats.grappler.ty, /^Don général \(prérequis : niveau 4 ou supérieur, Force ou Dextérité 13 ou plus\)$/);
  assert.match(vf.feats['magic-initiate'].d, /\n\*\*Sort du 1er niveau\.\*\* Choisissez/);
  assert.equal(vf.poisons['spiders-sting'].n, 'Dard de l’Araignée');
  assert.equal(vf.poisons['spiders-sting'].ty, 'Poison par blessure');
  assert.equal(vf.masteries.vex.n, 'Ouverture');
  assert.equal(idx.find((r) => r[0] === 'poison' && r[1] === 'spiders-sting')?.[5], 'Piqûre d’araignée', 'ancien nom en alias');
  // jointure par section (client)
  const j = joinVf(en, vf);
  assert.equal(j.feats.find((x) => x.id === 'alert').vf.n, 'Vigilant');
  assert.equal(j.backgrounds, undefined, 'section française sans liste anglaise : ignorée');
  assert.equal(j.classes[0].vf.n, 'Barbare', 'classes jointes (finitions-b)');
  assert.equal(en.feats[0].vf, undefined, 'données anglaises jamais modifiées');
});

test('noms officiels : le nom français des données est celui du SRD français, l’ancien reste un alias de l’index', () => {
  const idx = data('srd-index.json');
  const row = (k, id) => idx.find((r) => r[0] === k && r[1] === id);
  for (const [file, kind] of [['srd-sorts.json', 'sort'], ['srd-monstres.json', 'monstre'], ['srd-objets.json', 'objet'], ['srd-regles.json', null]]) {
    const vf = fr(file);
    for (const x of data(file)) if (vf[x.id]) { assert.equal(x.fr, vf[x.id].n, `${x.id} : nom officiel`); assert.equal(row(kind || x.k, x.id)?.[3], vf[x.id].n, `${x.id} : index`); }
  }
  // chapitres de règles : sections du livre français, tables rendues à la section qui les cite, encadrés à part
  const rg = fr('srd-regles.json');
  assert.equal(rg['r-advantage-disadvantage-disadvantage'].n, 'Avantage et Désavantage');
  assert.equal(row('regle', 'r-advantage-disadvantage-disadvantage')[5], 'Avantage/Désavantage');
  assert.match(rg['r-skill-proficiencies-roficiencies'].d, /\nAcrobaties Dextérité Rester debout/, 'table « Compétences » dans sa section');
  assert.doesNotMatch(rg['r-the-bonus-doesnt-stack-s-dont-stack'].d, /Acrobaties/);
  assert.match(rg['r-marching-order-rching-order'].d, /^Les aventuriers sont censés fixer un ordre de marche/);
  assert.match(rg['t-xp-budget-per-character'].d, /\n20 6 400 13 200 22 000$/);
  assert.match(rg['t-thin-ice'].d, /^La glace superficielle peut supporter un poids de 3d10/);
  assert.match(rg['r-vision-and-light-on-and-light'].d, /\n\*\*Visibilité\.\*\*\n/, 'sous-titres en gras');
  // exemples connus de la VF officielle, avec l'ancien nom en alias
  assert.deepEqual(row('sort', 'heat-metal').slice(3), ['Métal brûlant', 'Niveau 2 · Transmutation', 'Chauffer le métal']);
  assert.equal(row('sort', 'shillelagh')[3], 'Crosse des druides');
  assert.equal(row('sort', 'shillelagh')[5], 'Gourdin magique');
  assert.equal(row('monstre', 'cultist')[3], 'Sectateur');
  assert.equal(row('objet', 'bag-of-holding')[3], 'Sac sans fond');
  assert.equal(row('etat', 'g-incapacitated-condition')[3], 'Neutralisé');
  // un nom inchangé n'a pas d'alias
  assert.equal(row('sort', 'fireball')[3], 'Boule de feu');
  assert.equal(row('sort', 'fireball').length, 5);
});

test('textes : quelques fiches françaises lues dans le PDF officiel', () => {
  const s = fr('srd-sorts.json'), m = fr('srd-monstres.json'), o = fr('srd-objets.json'), g = fr('srd-regles.json');
  assert.equal(s.fireball.rng, '45 m');
  assert.equal(s.fireball.dur, 'instantanée');
  assert.match(s.fireball.d, /^Une zébrure éblouissante jaillit de vous/);
  assert.match(s.fireball.hl, /1d6 par niveau d’emplacement au-delà du 3e/);
  assert.match(s.alarm.d, /\*\*Alarme mentale\.\*\* L’alarme vous alerte par un signal psychique/);
  assert.equal(s['vicious-mockery'].ct, 'action');
  assert.equal(m['goblin-warrior'].ty, 'Fée (Gobelinoïde) de taille P, Chaotique Neutre');
  assert.deepEqual(m['goblin-warrior'].ac_.map((x) => x[0]), ['Cimeterre', 'Arc court']);
  assert.deepEqual(m['adult-red-dragon'].la.map((x) => x[0]).slice(1), ['Autorité naturelle', 'Rayons ignés', 'Assaut incisif']);
  assert.deepEqual(m['adult-red-dragon'].al, ['tr', 'ac_', 'la']);
  assert.match(o['bag-of-holding'].d, /250 kg/);
  assert.equal(o['armor-2'].n, 'Armure +2');
  assert.equal(o['horn-of-valhalla-2'].n, 'Cor du Valhalla en airain');
  assert.match(g['g-prone-condition'].d, /^Tant que vous avez l’état À terre/);
  // aucune césure restée au milieu d'un mot, aucun titre en ligne coupé
  const textes = (x) => (typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(textes) : []);
  const all = textes([s, m, o, g]).join('\n');
  assert.ok(!/[a-zé]- [a-zé]{3,}/.test(all.replace(/(?:au|vis|c’est|peut|celui|celle|ceux|elle|lui|eux|nous|vous|soi|là|demi|non|quasi|semi|sous|sur|contre|après|avant|arrière|avant|grand|haut|bas|mi|plein|porte|tire|garde|chauve|arc|chef|belle|beau|ex|néo|post|pré|anti)- /gi, '')), 'césure mal recollée');
});

test('affichage : texte(lang, fiche, champ), langue, fiches jointes (vf), nom de capacité', () => {
  const rec = { id: 'x', n: 'Rend', d: 'Hit.', ac_: [['Rend', 'Hit'], ['Bite', 'Hit']] };
  const [j] = joinVf([rec], { x: { d: 'Touché.', ac_: [['Saignée', 'Touché'], ['Morsure', 'Touché']], al: ['ac_'] } });
  assert.notEqual(j, rec, 'copie');
  assert.equal(rec.vf, undefined, 'fiche anglaise intacte');
  assert.equal(texte('fr', j, 'd'), 'Touché.');
  assert.equal(texte('en', j, 'd'), 'Hit.');
  assert.equal(texte('fr', rec, 'd'), 'Hit.');
  assert.equal(langue('fr', j, 'd'), 'fr');
  assert.equal(langue('en', j, 'd'), 'en');
  assert.equal(vfOf('en', j), null);
  assert.equal(nomCapacite('fr', j, 'ac_', 'Bite'), 'Morsure');
  assert.equal(nomCapacite('en', j, 'ac_', 'Bite'), 'Bite');
  assert.equal(nomCapacite('fr', j, 'ba', 'Bite'), 'Bite', 'section non rangée : nom anglais');
  assert.equal(frUrlOf('/data/srd-sorts.json'), '/data/fr/srd-sorts.json');
  assert.equal(frUrlOf('/data/rulesets/srd51/srd-sorts.json'), null, 'seul le SRD 5.2.1 a sa version française');
  assert.equal(frUrlOf('/data/lexique.json'), null);
  assert.ok(hasFr('srd52') && !hasFr('srd51') && !hasFr('a5e'));
  for (const f of new Set(Object.values(FR_FILE_OF))) assert.ok(FR_FILES.includes(f));
  for (const f of FR_FILES) assert.ok(fs.existsSync(new URL(`../../web/data/fr/${f}`, import.meta.url)), f);
});

test('attribution : mention officielle française, distincte de l’anglaise, sans autre mention de l’éditeur', () => {
  assert.match(SRD52_ATTRIBUTION_FR, /^Cette œuvre inclut du matériel issu du System Reference Document 5\.2\.1 \(« SRD 5\.2\.1 »\) de Wizards of the Coast LLC/);
  assert.match(SRD52_ATTRIBUTION_FR, /https:\/\/creativecommons\.org\/licenses\/by\/4\.0\/legalcode\.$/);
  assert.notEqual(SRD52_ATTRIBUTION_FR, RULESETS.srd52.attribution);
});

// ------------------------------------------------------------ finitions-b : équipement, classes, sous-classes, espèces, historiques
test('couverture : équipement (182 fiches ; le grimoire, absent du chapitre Équipement français, est une exception)', () => {
  const en = data('srd-equipement.json'), vf = fr('srd-equipement.json'), idx = data('srd-index.json');
  assert.equal(en.length, 182);
  for (const x of en) {
    if (x.id === 'spellbook') { assert.ok(!vf[x.id], 'exception : spellbook'); continue; }
    const v = vf[x.id];
    assert.ok(v && v.n, `équipement ${x.id} (${x.n}) : nom français`);
    assert.equal(x.fr, v.n, `${x.id} : nom officiel dans les données anglaises`);
    const row = idx.find((r) => r[0] === 'equipement' && r[1] === x.id);
    assert.equal(row[3], v.n, `${x.id} : index`);
    // les armes et armures n'ont pas de description dans le SRD (tables) ; le reste a son texte
    if (x.d) assert.ok(v.d && v.d.length > 10, `${x.id} : description française`);
  }
  // noms officiels et anciens noms gardés comme alias de recherche
  const row = (id) => idx.find((r) => r[0] === 'equipement' && r[1] === id);
  assert.deepEqual([row('burglars-pack')[3], row('burglars-pack')[5]], ['Paquetage de cambrioleur', 'Sac de cambrioleur']);
  assert.deepEqual([row('antitoxin')[3], row('antitoxin')[5]], ['Antidote', 'Antitoxine']);
  assert.equal(vf.longsword.n, 'Épée longue');
  assert.match(vf.rope.d, /^Par une action Utilisation, vous pouvez nouer la corde/);
  assert.match(vf['thieves-tools'].d, /\*\*Caractéristique :\*\* Dextérité/);
});

test('couverture : classes, aptitudes (232), sous-classes, espèces et historiques du SRD français', () => {
  const en = data('srd-classes.json'), vf = fr('srd-classes.json'), idx = data('srd-index.json');
  assert.equal(Object.keys(vf.classes).length, 12);
  for (const c of en.classes) {
    assert.equal(c.fr, vf.classes[c.id].n, `classe ${c.id}`);
    for (const f of c.f) {
      const v = vf.aptitudes[f.id];
      assert.ok(v && v.n && v.d && v.d.length > 20, `aptitude ${f.id} (${f.n}) : texte français`);
      assert.equal(f.fr, v.n, `${f.id} : nom officiel`);
      const row = idx.find((r) => r[0] === 'aptitude' && r[1] === f.id);
      if (row) assert.equal(row[3], v.n, `${f.id} : index`);
    }
  }
  assert.equal(Object.keys(vf.aptitudes).length, 232);
  for (const sc of en.subclasses) {
    const v = vf.subclasses[sc.id];
    assert.ok(v && v.n && v.d, `sous-classe ${sc.id}`);
    assert.equal(sc.fr, v.n);
    assert.equal(v.f.length, sc.f.length);
    sc.f.forEach((f, i) => { assert.ok(v.f[i]?.d, `${sc.id} : aptitude ${f.n}`); assert.equal(f.fr, v.f[i].n); });
  }
  for (const sp of en.species) {
    const v = vf.species[sp.id];
    assert.ok(v && v.n, `espèce ${sp.id}`);
    assert.equal(v.tr.length, sp.tr.length);
    sp.tr.forEach((t, i) => assert.ok(v.tr[i]?.d, `${sp.id} : trait ${t.n}`));
  }
  assert.match(vf.species.elf.tr.find((t) => t.n === 'Lignage elfique').d, /\*\*Lignages elfiques\*\*/, 'table citée rendue au trait');
  for (const id of Object.keys(BACKGROUNDS)) assert.ok(vf.backgrounds[id]?.d, `historique ${id}`);
  assert.match(vf.aptitudes['barbarian-rage'].d, /^Vous pouvez vous animer d’une force primitive appelée Rage/);
  assert.equal(vf.aptitudes['barbarian-instinctive-pounce'].n, 'Bond instinctif');
});

// ------------------------------------------------------------ 4.2 (chantier traductions) : tables des aptitudes et des traits, historiques
/** Tables citées par un texte français (« la table « X » », « la table X »), hors tables de progression d'une classe. */
const tablesCitees = (d) => [...String(d).matchAll(/table\s+(?:«\s*([^»]+?)\s*»|([A-ZÉ][\wéèêàç’ -]+?)(?=[,.;)]| les| pour| indique| ci))/g)]
  .map((m) => (m[1] || m[2]).trim()).filter((x) => !/^Aptitudes d/.test(x));

test('tables : chaque table citée par une aptitude, une aptitude de sous-classe ou un trait d’espèce est jointe, rangée par rangée', () => {
  const vf = fr('srd-classes.json');
  const textes = [
    ...Object.entries(vf.aptitudes).map(([id, a]) => [`aptitude ${id}`, a.d]),
    ...Object.entries(vf.subclasses).flatMap(([id, s]) => s.f.map((f, i) => [`sous-classe ${id} #${i}`, f.d])),
    ...Object.entries(vf.species).flatMap(([id, s]) => s.tr.map((t, i) => [`espèce ${id} #${i}`, t.d])),
  ];
  let n = 0;
  for (const [ou, d] of textes) {
    for (const t of tablesCitees(d)) { n++; assert.ok(d.includes(`\n**${t}**\n`), `${ou} : table « ${t} » citée mais absente`); }
    // jamais la table de progression d'une classe (le texte anglais ne la reprend pas) ni une rangée brute d'en-tête
    assert.doesNotMatch(d, /\n\*\*Aptitudes d[eu’']/, `${ou} : table de progression jointe`);
    assert.doesNotMatch(d, /\n\*\*(Niveau|Environne-|Type de)[^*\n]*\*\*\n/, `${ou} : en-tête de table resté brut`);
    assert.doesNotMatch(d, /Document de Référence du Système/, `${ou} : pied de page lu dans une table`);
  }
  assert.ok(n >= 12, `${n} tables citées`);
  const trait = (sp, nom) => vf.species[sp].tr.find((t) => t.n === nom).d;
  // tieffelin : héritages à trois niveaux (table large sur les deux colonnes de la page)
  const tf = trait('tiefling', 'Héritage fiélon');
  assert.match(tf, /\n\*\*Héritages fiélons\*\*\n\*\*Abyssal\.\*\*\n- \*\*Niveau 1\*\* : Vous bénéficiez de la Résistance aux dégâts de poison\. Vous connaissez en outre le sort mineur bouffée de poison\.\n- \*\*Niveau 3\*\* : rayon empoisonné\n- \*\*Niveau 5\*\* : immobilisation de personne\n/);
  assert.match(tf, /\*\*Infernal\.\*\*\n- \*\*Niveau 1\*\* : [^\n]+\n- \*\*Niveau 3\*\* : représailles infernales\n- \*\*Niveau 5\*\* : ténèbres$/);
  // elfe : niveaux 3 et 5 des lignages, rangée sur deux lignes (« Elfe / sylvestre »)
  const el = trait('elf', 'Lignage elfique');
  assert.match(el, /\*\*Elfe sylvestre\.\*\*\n- \*\*Niveau 1\*\* : Votre Vitesse passe à 10,50 m\. Vous connaissez également le sort mineur druidisme\.\n- \*\*Niveau 3\*\* : grande foulée\n- \*\*Niveau 5\*\* : passage sans trace/);
  assert.match(el, /Chaque fois que vous terminez un Repos long/, 'texte de la cellule entier');
  // drakéide : deux tables côte à côte lues l'une après l'autre
  assert.match(trait('dragonborn', 'Ascendance draconique'), /\n- \*\*Airain\*\* : Feu\n- \*\*Argent\*\* : Froid\n[\s\S]*\n- \*\*Vert\*\* : Poison$/);
  // sorts toujours préparés d'une sous-classe : niveau de classe et sorts
  assert.match(vf.aptitudes['life-domain-spells'].d, /\n- \*\*Niveau de Clerc 3\*\* : aide, bénédiction, restauration partielle, soins\n/);
  assert.match(vf.aptitudes['draconic-sorcery-draconic-spells'].d, /\n- \*\*Niveau d’Ensorceleur 9\*\* : convocation de dragon, mythes et légendes$/);
  assert.match(vf.aptitudes['sorcerer-font-of-magic'].d, /\n- \*\*Niveau d’emplacement de sort 4\*\* — Coût en points de Sorcellerie : 6 ; Niveau d’Ensorceleur minimum : 7\n/);
  assert.doesNotMatch(vf.aptitudes['wizard-spellcasting'].d, /Aptitudes du Magicien\*\*/);
});

test('historiques : une rubrique par ligne, sans coupure de ligne ni césure du PDF', () => {
  const vf = fr('srd-classes.json');
  for (const id of Object.keys(BACKGROUNDS)) {
    const lignes = vf.backgrounds[id].d.split('\n');
    assert.deepEqual(lignes.map((l) => l.match(/^\*\*([^*]+?) :\*\*/)?.[1]), ['Valeurs de caractéristique', 'Don', 'Maîtrises de compétence', 'Maîtrise d’outils', 'Équipement'], `${id} : rubriques`);
    assert.doesNotMatch(vf.backgrounds[id].d, /[a-zé]-\s|,\n/, `${id} : césure ou ligne coupée`);
  }
  assert.match(vf.backgrounds.acolyte.d, /\(A\) Matériel de calligraphe, livre \(de prières\), symbole sacré, parchemin \(10 feuilles\), robe, 8 po ; ou \(B\) 50 po$/);
  assert.match(vf.backgrounds.criminal.d, /^\*\*Valeurs de caractéristique :\*\* Dextérité, Constitution, Intelligence\n/);
});

test('moteur : les noms français des aptitudes (FEATURE_FR) sont les noms officiels du SRD français', () => {
  const en = data('srd-classes.json');
  for (const c of en.classes) for (const f of c.f) if (FEATURE_FR[f.n] && !f.sub) assert.equal(FEATURE_FR[f.n], f.fr, `${f.n}`);
});

test('logique : aptitudes d’une classe, traits d’une espèce et aptitudes d’une sous-classe joints par leur place', () => {
  const en = data('srd-classes.json'), vf = fr('srd-classes.json');
  const j = joinVf(en, vf);
  const barb = j.classes.find((c) => c.id === 'barbarian');
  assert.equal(barb.vf.n, 'Barbare');
  const fs = sousListe('fr', barb, 'f');
  assert.equal(fs[0].n, 'Rage'); assert.match(texte('fr', fs[0], 'd'), /force primitive/); assert.equal(langue('fr', fs[0], 'd'), 'fr');
  // anglais : rien de joint, texte anglais
  assert.equal(sousListe('en', barb, 'f')[0].vf, undefined);
  assert.match(texte('en', sousListe('en', barb, 'f')[0], 'd'), /primal power/);
  const elf = j.species.find((s) => s.id === 'elf');
  assert.equal(texte('fr', sousListe('fr', elf, 'tr')[0], 'd').slice(0, 9), 'Vous disp');
  const sub = j.subclasses.find((s) => s.id === 'champion');
  assert.equal(texte('fr', sousListe('fr', sub, 'f')[0], 'd').length > 20, true);
  assert.deepEqual(Object.keys(vfClasses(en.classes, vf)).length, 12);
  // fiche sans texte français : liste telle quelle
  assert.deepEqual(sousListe('fr', { tr: [{ n: 'X', d: 'y' }] }, 'tr'), [{ n: 'X', d: 'y' }]);
  assert.equal(FR_FILE_OF.equipement, 'srd-equipement.json');
  assert.ok(FR_FILES.includes('srd-equipement.json'));
});

// ------------------------------------------------------------ contrôles contre le PDF français
const pdf = frPdfPath();
const skip = !pdf || !hasPdftohtml() ? 'PDF du SRD français ou pdftohtml absent (FR_SRD_PDF)' : false;

test('PDF français : l’extraction redonne exactement les données commitées (script reproductible)', { skip }, async () => {
  const { extraire } = await import('../../scripts/rulesets/srd-fr.mjs');
  const res = extraire(pdf);
  for (const [g, file] of [['sorts', 'srd-sorts.json'], ['monstres', 'srd-monstres.json'], ['objets', 'srd-objets.json'], ['regles', 'srd-regles.json'], ['classes', 'srd-classes.json'], ['equipement', 'srd-equipement.json']]) {
    assert.deepEqual(res[g].out, fr(file), `${file} : relancer node scripts/rulesets/srd-fr.mjs`);
  }
  assert.equal(res.sorts.fr.length, 339, 'sorts lus');
  assert.ok(res.monstres.fr.length >= 331, 'profils lus');
});

test('PDF français : mention légale de la page 1 et quelques textes lus directement', { skip }, async () => {
  const { lirePdf } = await import('../../scripts/rulesets/srd-fr-texte.mjs');
  const { lignes } = lirePdf(pdf);
  const p1 = execFileSync('pdftotext', ['-f', '1', '-l', '1', pdf, '-'], { encoding: 'utf8' }).replace(/\s+/g, ' ').replace(/\/ legalcode/g, '/legalcode');
  assert.ok(p1.includes(SRD52_ATTRIBUTION_FR), 'mention française de la page « Informations légales »');
  const txt = lignes.map((l) => l.text).join('\n');
  for (const n of ['Boule de feu', 'Crosse des druides', 'Sac sans fond', 'Combattant gobelin', 'Dragon rouge adulte']) assert.ok(txt.includes(n), n);
  // finitions-b : noms officiels de l'équipement, des aptitudes et des espèces lus dans le PDF
  for (const n of ['Paquetage de cambrioleur (16 po)', 'Niveau 7 : Bond instinctif', 'Sous-classe de Barbare : Voie du Berserker', 'Drakéide', 'Lignage elfique.']) assert.ok(txt.includes(n), n);
});

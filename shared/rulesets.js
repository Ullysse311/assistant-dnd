/* Jeux de règles (« versions de règles ») qu'un MJ peut choisir pour sa campagne (settings.ruleset).
   Module pur, partagé par le serveur, le client et les scripts de données.

   - Chaque jeu de règles a ses données dans web/data (mêmes fichiers et mêmes champs que le SRD 5.2.1) :
     `data` = sous-dossier de web/data ('' pour le SRD 5.2.1, historique, à la racine).
   - `engine` : 'srd52' = le moteur de règles du Grimoire (création guidée, montée de niveau, calculs automatiques) en
     règles 2024 ; 'classic' (2.10, chantier T4) = la fiche suit les règles 2014 de ce jeu, lues dans ses données
     (shared/rules/classic.js : classes, espèces, historiques, tables de classe) ; ce que les données ne décrivent pas de
     façon exploitable reste du texte d'aptitude, à appliquer à la main.
   - Seuls des contenus sous licence ouverte (CC-BY-4.0, ORC) : `attribution` est le texte exigé par la licence, affiché
     tel quel (en anglais) partout où le contenu l'est.
   - `open5e` : documents de la base Open5e convertis par scripts/rulesets/open5e.mjs. */

export const DEFAULT_RULESET = 'srd52';

const SRD52_ATTRIBUTION = 'This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.';
/** Mention de la version française officielle du SRD 5.2.1 (page « Informations légales » du PDF français). */
const SRD52_ATTRIBUTION_FR = 'Cette œuvre inclut du matériel issu du System Reference Document 5.2.1 (« SRD 5.2.1 ») de Wizards of the Coast LLC, disponible à l’adresse https://www.dndbeyond.com/srd. Le SRD 5.2.1 est régi par la Licence Creative Commons Attribution 4.0 International, disponible à l’adresse https://creativecommons.org/licenses/by/4.0/legalcode.';
const SRD51_ATTRIBUTION = 'This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.';

const A5E_ATTRIBUTION = 'This work includes material taken from the A5E System Reference Document (A5ESRD) by EN Publishing and available at A5ESRD.com, based on Level Up: Advanced 5th Edition, available at www.levelup5e.com. The A5ESRD is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.';
const BFRD_ATTRIBUTION = 'ORC NOTICE: This product is licensed under the ORC License, located at the Library of Congress at TX 9-307-067, and available online at various locations including koboldpress.com/orclicense and others. All warranties are disclaimed as set forth therein. This product includes material from the Black Flag Roleplaying Reference Document v0.2, © Open Design LLC d/b/a Kobold Press, available at https://koboldpress.com/black-flag-reference-document/.';

export const RULESETS = Object.freeze({
  srd52: Object.freeze({
    id: 'srd52', edition: '2024', engine: 'srd52', data: '', license: 'CC-BY-4.0', short: 'SRD 5.2.1',
    name: { fr: 'Règles 2024 (SRD 5.2.1)', en: '2024 rules (SRD 5.2.1)' },
    summary: {
      fr: 'Les règles de 2024. Création guidée, montée de niveau et calculs automatiques de la fiche.',
      en: 'The 2024 rules. Guided creation, levelling up and automatic sheet calculations.',
    },
    attribution: SRD52_ATTRIBUTION, attributionFr: SRD52_ATTRIBUTION_FR, open5e: null,
  }),
  srd51: Object.freeze({
    id: 'srd51', edition: '2014', engine: 'classic', data: 'rulesets/srd51', license: 'CC-BY-4.0', short: 'SRD 5.1',
    name: { fr: 'Règles 2014 (SRD 5.1)', en: '2014 rules (SRD 5.1)' },
    summary: {
      fr: 'Les règles de 2014 : sorts, monstres, objets, classes et règles du SRD 5.1. Création guidée, montée de niveau et calculs de la fiche suivent ces règles ; ce que les données ne chiffrent pas reste à appliquer à la main.',
      en: 'The 2014 rules: spells, monsters, items, classes and rules from SRD 5.1. Guided creation, levelling up and sheet calculations follow these rules; what the data does not quantify is applied by hand.',
    },
    attribution: SRD51_ATTRIBUTION, open5e: Object.freeze(['wizards-of-the-coast/srd-2014']),
  }),
  a5e: Object.freeze({
    id: 'a5e', edition: '2014', engine: 'classic', data: 'rulesets/a5e', license: 'CC-BY-4.0', short: 'A5E',
    name: { fr: 'Level Up A5E', en: 'Level Up A5E' },
    summary: {
      fr: 'Les sorts, objets magiques, dons, historiques, états et la classe de Maréchal d’A5E ; monstres, équipement, espèces, autres classes et règles du SRD 5.1. La fiche suit ces données (manœuvres et destinée : à la main).',
      en: 'A5E spells, magic items, feats, backgrounds, conditions and the Marshal class; monsters, equipment, species, other classes and rules from SRD 5.1. Sheets follow this data (maneuvers and destiny: by hand).',
    },
    attribution: `${A5E_ATTRIBUTION}\n\n${SRD51_ATTRIBUTION}`,
    open5e: Object.freeze(['en-publishing/a5e-ag', 'en-publishing/a5e-ddg', 'en-publishing/a5e-gpg']), open5eV1: Object.freeze(['a5e']), fill: 'srd51',
  }),
  bfrd: Object.freeze({
    id: 'bfrd', edition: '2014', engine: 'classic', data: 'rulesets/bfrd', license: 'ORC', short: 'BFRD',
    name: { fr: 'Black Flag BFRD 0.2', en: 'Black Flag BFRD 0.2' },
    summary: {
      fr: 'Les classes et sous-classes du document de référence Black Flag (version d’essai 0.2 : Mécaniste, Sorcière, Avant-garde, Théurge…) et ses créatures ; sorts, objets, équipement, espèces et règles du SRD 5.1. La fiche suit ces données (talents : à la main).',
      en: 'The classes and subclasses of the Black Flag reference document (playtest 0.2: Mechanist, Witch, Vanguard, Theurge…) and its creatures; spells, items, equipment, species and rules from SRD 5.1. Sheets follow this data (talents: by hand).',
    },
    attribution: `${BFRD_ATTRIBUTION}\n\n${SRD51_ATTRIBUTION}`,
    open5e: Object.freeze(['kobold-press/bfrd']), fill: 'srd51',
  }),
});

export const RULESET_IDS = Object.freeze(Object.keys(RULESETS));

/** Identifiant valide ou celui par défaut (une campagne créée avant les versions de règles est en SRD 5.2.1). */
export const rulesetId = (id) => (Object.prototype.hasOwnProperty.call(RULESETS, id) ? id : DEFAULT_RULESET);
/** Jeu de règles d'une campagne d'après ses réglages. */
export const rulesetOf = (settings) => RULESETS[rulesetId(settings?.ruleset)];
/** Le moteur de règles 2024 (création guidée, montée de niveau, budget de rencontre) s'applique-t-il à ce jeu ? */
export const hasEngine = (id) => RULESETS[rulesetId(id)].engine === 'srd52';
/** La fiche suit-elle les règles 2014 lues dans les données de ce jeu (moteur classique, 2.10) ? */
export const isClassic = (id) => RULESETS[rulesetId(id)].engine === 'classic';
/** Sous-dossier de web/data d'un jeu de règles ('' : racine). */
export const dataDir = (id) => RULESETS[rulesetId(id)].data;
/** Adresse publique d'un fichier de données (« srd-sorts.json ») pour un jeu de règles. */
export const dataUrl = (id, file) => `/data/${dataDir(id) ? `${dataDir(id)}/` : ''}${file}`;
/** Nom affiché (fr | en). */
export const rulesetName = (id, lang = 'fr') => RULESETS[rulesetId(id)].name[lang === 'en' ? 'en' : 'fr'];

/* Jeux de règles (« versions de règles ») qu'un MJ peut choisir pour sa campagne (settings.ruleset).
   Module pur, partagé par le serveur, le client et les scripts de données.

   - Chaque jeu de règles a ses données dans web/data (mêmes fichiers et mêmes champs que le SRD 5.2.1) :
     `data` = sous-dossier de web/data ('' pour le SRD 5.2.1, historique, à la racine).
   - `engine` : 'srd52' = le moteur de règles du Grimoire (création guidée, montée de niveau, calculs automatiques) suit
     ce jeu ; 'reference' = compendium, monstres et rencontres suivent ce jeu, la fiche de personnage reste saisie à la
     main là où le moteur 2024 ne s'applique pas.
   - Seuls des contenus sous licence ouverte (CC-BY-4.0, ORC) : `attribution` est le texte exigé par la licence, affiché
     tel quel (en anglais) partout où le contenu l'est.
   - `open5e` : documents de la base Open5e convertis par scripts/rulesets/open5e.mjs. */

export const DEFAULT_RULESET = 'srd52';

const SRD52_ATTRIBUTION = 'This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.';
const SRD51_ATTRIBUTION = 'This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.';

export const RULESETS = Object.freeze({
  srd52: Object.freeze({
    id: 'srd52', edition: '2024', engine: 'srd52', data: '', license: 'CC-BY-4.0', short: 'SRD 5.2.1',
    name: { fr: 'Règles 2024 (SRD 5.2.1)', en: '2024 rules (SRD 5.2.1)' },
    summary: {
      fr: 'Les règles de 2024. Création guidée, montée de niveau et calculs automatiques de la fiche.',
      en: 'The 2024 rules. Guided creation, levelling up and automatic sheet calculations.',
    },
    attribution: SRD52_ATTRIBUTION, open5e: null,
  }),
  srd51: Object.freeze({
    id: 'srd51', edition: '2014', engine: 'reference', data: 'rulesets/srd51', license: 'CC-BY-4.0', short: 'SRD 5.1',
    name: { fr: 'Règles 2014 (SRD 5.1)', en: '2014 rules (SRD 5.1)' },
    summary: {
      fr: 'Les règles de 2014 : sorts, monstres, objets, classes et règles du SRD 5.1. La fiche se tient à la main (le calcul automatique suit les règles 2024).',
      en: 'The 2014 rules: spells, monsters, items, classes and rules from SRD 5.1. Sheets are kept by hand (automatic calculations follow the 2024 rules).',
    },
    attribution: SRD51_ATTRIBUTION, open5e: Object.freeze(['wizards-of-the-coast/srd-2014']),
  }),
});

export const RULESET_IDS = Object.freeze(Object.keys(RULESETS));

/** Identifiant valide ou celui par défaut (une campagne créée avant les versions de règles est en SRD 5.2.1). */
export const rulesetId = (id) => (Object.prototype.hasOwnProperty.call(RULESETS, id) ? id : DEFAULT_RULESET);
/** Jeu de règles d'une campagne d'après ses réglages. */
export const rulesetOf = (settings) => RULESETS[rulesetId(settings?.ruleset)];
/** Le moteur de règles automatique (création guidée, montée de niveau) s'applique-t-il à ce jeu ? */
export const hasEngine = (id) => RULESETS[rulesetId(id)].engine === 'srd52';
/** Sous-dossier de web/data d'un jeu de règles ('' : racine). */
export const dataDir = (id) => RULESETS[rulesetId(id)].data;
/** Adresse publique d'un fichier de données (« srd-sorts.json ») pour un jeu de règles. */
export const dataUrl = (id, file) => `/data/${dataDir(id) ? `${dataDir(id)}/` : ''}${file}`;
/** Nom affiché (fr | en). */
export const rulesetName = (id, lang = 'fr') => RULESETS[rulesetId(id)].name[lang === 'en' ? 'en' : 'fr'];

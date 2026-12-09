// 3.2 (lot 10, UX14) : commandes vocales de la palette — reconnaissance sur l'appareil seulement (fausse reconnaissance
// qui simule « available », « downloadable », « unavailable »), jamais de repli en ligne, nombres dits en lettres (FR, EN)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANGUE, disponibilite, installer, ecouter, surAppareil, enChiffres, versCommande, GRISES } from '../../web/src/core/voix-logic.js';
import { analyse } from '../../web/src/core/palette-logic.js';
import parts from '../../web/src/i18n/parts/accessibilite-premiers-pas.js';

/** Fausse reconnaissance (API de la spécification : available, install, processLocally). */
function fausse(etat, { dit = 'lance deux d six plus trois', installable = true } = {}) {
  const journal = { available: [], install: [], start: [], instances: [] };
  class SR {
    static async available(o) { journal.available.push(o); return SR.etat; }
    static async install(o) { journal.install.push(o); if (!installable) return false; SR.etat = 'available'; return true; }
    constructor() { this._local = false; journal.instances.push(this); }
    get processLocally() { return this._local; }
    set processLocally(v) { this._local = v === true; }
    start() {
      journal.start.push({ local: this._local, lang: this.lang });
      setTimeout(() => {
        this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: dit }], { isFinal: true })] });
        this.onend?.();
      }, 0);
    }
    stop() { this.onend?.(); }
  }
  SR.etat = etat;
  return { SR, journal };
}

test('disponibilité : available, downloadable, unavailable, navigateur sans reconnaissance sur l’appareil, API absente, micro interdit', async () => {
  for (const e of ['available', 'downloadable', 'downloading', 'unavailable']) {
    const { SR, journal } = fausse(e);
    assert.equal(await disponibilite(SR, 'fr-FR'), e);
    assert.deepEqual(journal.available, [{ langs: ['fr-FR'], processLocally: true }], 'toujours sur l’appareil');
  }
  assert.equal(await disponibilite(fausse('bizarre').SR, 'fr-FR'), 'unavailable', 'valeur inconnue : indisponible');
  class Ancien { start() {} } // reconnaissance en ligne seulement (pas de processLocally ni de available)
  assert.equal(surAppareil(Ancien), false);
  assert.equal(await disponibilite(Ancien, 'fr-FR'), 'ancien');
  assert.equal(await disponibilite(null, 'fr-FR'), 'absent');
  assert.equal(await disponibilite(fausse('available').SR, 'fr-FR', { micro: false }), 'bloque');
  class Panne extends fausse('available').SR { static async available() { throw new Error('x'); } }
  assert.equal(await disponibilite(Panne, 'en-GB'), 'unavailable');
  assert.deepEqual(GRISES, ['unavailable', 'ancien', 'absent', 'bloque']);
  assert.equal(LANGUE('fr'), 'fr-FR');
  assert.equal(LANGUE('en'), 'en-GB');
});

test('installation : seulement si demandée, sur l’appareil, puis la reconnaissance devient disponible', async () => {
  const { SR, journal } = fausse('downloadable');
  assert.deepEqual(journal.install, [], 'rien d’installé sans geste');
  assert.equal(await installer(SR, 'fr-FR'), true);
  assert.deepEqual(journal.install, [{ langs: ['fr-FR'], processLocally: true }]);
  assert.equal(await disponibilite(SR, 'fr-FR'), 'available');
  assert.equal(await installer(fausse('downloadable', { installable: false }).SR, 'fr-FR'), false);
  class Ancien { start() {} }
  assert.equal(await installer(Ancien, 'fr-FR'), false);
});

test('écoute : processLocally = true avant de démarrer ; refus (jamais de repli en ligne) si le navigateur ne le prend pas', async () => {
  const { SR, journal } = fausse('available');
  const texte = await new Promise((ok) => { ecouter(SR, 'fr-FR', { onTexte: ok }); });
  assert.equal(texte, 'lance deux d six plus trois');
  assert.deepEqual(journal.start, [{ local: true, lang: 'fr-FR' }]);
  // un navigateur qui ignore processLocally : on n'écoute pas
  class Sourd extends fausse('available').SR { set processLocally(v) { /* ignoré */ } get processLocally() { return false; } }
  let demarre = false;
  Sourd.prototype.start = () => { demarre = true; };
  assert.equal(ecouter(Sourd, 'fr-FR', {}), null);
  assert.equal(demarre, false);
  class Ancien { start() { demarre = true; } }
  assert.equal(ecouter(Ancien, 'fr-FR', {}), null);
  assert.equal(ecouter(null, 'fr-FR', {}), null);
  assert.equal(demarre, false);
});

test('nombres dits en lettres : français', () => {
  const cas = {
    'dégâts dix-sept': 'dégâts 17', 'soigne quatre-vingt-dix-neuf': 'soigne 99', 'dégâts soixante et onze': 'dégâts 71',
    'vingt et un': '21', 'deux cent trois': '203', 'quatre vingts': '80', 'soixante-dix': '70', 'douze': '12',
    'dégâts un': 'dégâts 1', 'aller à une carte': 'aller à une carte', 'trois quatre': '3 4', 'zéro': '0', 'mille deux': '1002',
  };
  for (const [a, b] of Object.entries(cas)) assert.equal(enChiffres(a, 'fr'), b, a);
});

test('nombres dits en lettres : anglais', () => {
  const cas = {
    'damage twenty-one': 'damage 21', 'heal one hundred and five': 'heal 105', 'seventy seven': '77', 'two six': '2 6',
    'go to the map': 'go to the map', 'a hundred': 'a 100', 'thirteen': '13',
  };
  for (const [a, b] of Object.entries(cas)) assert.equal(enChiffres(a, 'en'), b, a);
});

test('phrase entendue → commande de la palette (dés, plus, moins), comprise par l’analyse de la palette', () => {
  const fr = { lang: 'fr', canAct: true, canRoll: true, views: [{ id: 'carte', names: ['Carte'] }] };
  const en = { ...fr, lang: 'en', views: [{ id: 'carte', names: ['Map'] }] };
  const cas = [
    ['Lance deux d six plus trois.', 'fr', 'lance 2d6+3', 'roll:2d6+3'],
    ['lance un dé vingt avec avantage', 'fr', 'lance 1d20 avec avantage', 'roll:1d20'],
    ['1 D 20 + 5', 'fr', '1d20+5', 'roll:1d20+5'],
    ['lance 2 dés 8', 'fr', 'lance 2d8', 'roll:2d8'],
    ['Dégâts cinq', 'fr', 'dégâts 5', 'cmd:damage'],
    ['jet de discrétion', 'fr', 'jet de discrétion', 'check:stealth'],
    ['Aller à la carte', 'fr', 'aller à la carte', 'nav:carte'],
    ['Roll one d twenty plus five', 'en', 'roll 1d20+5', 'roll:1d20+5'],
    ['roll two d six minus one', 'en', 'roll 2d6-1', 'roll:2d6-1'],
    ['Heal three', 'en', 'heal 3', 'cmd:heal'],
    ['stealth check', 'en', 'stealth check', 'check:stealth'],
  ];
  for (const [dit, lang, attendu, premier] of cas) {
    const cmd = versCommande(dit, lang);
    assert.equal(cmd, attendu, dit);
    const a = analyse(cmd, lang === 'en' ? en : fr);
    const x = a.items[0];
    assert.equal(`${x.kind}:${x.expr || x.c || x.view || x.ref}`, premier, dit);
  }
  assert.equal(versCommande('   ', 'fr'), '');
  assert.equal(versCommande('', 'en'), '');
});

test('commandes vocales : textes en français et en anglais, avertissement clair', () => {
  const cles = Object.keys(parts.fr).filter((k) => k.startsWith('voix.'));
  assert.ok(cles.length >= 20);
  for (const k of cles) assert.ok(parts.en[k], k);
  assert.match(parts.fr['voix.avert.text'], /service de ton navigateur/);
  assert.match(parts.fr['voix.avert.text'], /sur cet appareil/);
  assert.match(parts.en['voix.avert.text'], /never falls back to an online service/);
  assert.equal(parts.fr['voix.installer'], 'Installer la reconnaissance sur cet appareil');
});

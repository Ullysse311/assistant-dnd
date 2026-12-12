// 4.0 premium (chantier premium-finitions) : règles pures des finitions de la charte haut de gamme, sans navigateur.
// - type de la campagne sous son nom (core/modules.js typeCampagne) ;
// - classes et niveaux d'« À la table » (core/coquille-table-regles.js classesDe) ;
// - fiche au PC en bande et deux colonnes (core/mise-en-page.js, aussi test/web/mise-en-page.test.js) ;
// - textes FR et EN à parité (web/src/i18n/parts/premium-finitions.js).
// Cartes : test/web/premium-finitions-cartes.test.js (sans document simulé).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// setLang écrit la langue sur <html> : un document minimal suffit
globalThis.document ??= /** @type {any} */ ({ documentElement: { lang: '' } });
const { setCampaignModules, typeCampagne } = await import('../../web/src/core/modules.js');
const { classesDe } = await import('../../web/src/core/coquille-table-regles.js');
const { WM_MODULES, OUTILS_MJ, applyPreset } = await import('../../shared/modules.js');
const parts = (await import('../../web/src/i18n/parts/premium-finitions.js')).default;

const lire = (f) => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');

test('type de campagne : West Marches quand les expéditions sont allumées, « Entre joueurs », sinon classique', () => {
  setCampaignModules(null);
  assert.equal(typeCampagne(), null, 'hors campagne : rien');
  setCampaignModules({ modules: { off: [] } }, 'c1');
  assert.equal(typeCampagne(), 'wm');
  setCampaignModules({ modules: { off: applyPreset([], 'classic') } }, 'c1');
  assert.equal(typeCampagne(), 'classic');
  setCampaignModules({ modules: { off: applyPreset([], 'joueurs') } }, 'c1');
  assert.equal(typeCampagne(), 'joueurs');
  // les outils du MJ seuls éteints, expéditions allumées : toujours West Marches
  setCampaignModules({ modules: { off: [...OUTILS_MJ] } }, 'c1');
  assert.equal(typeCampagne(), 'wm');
  // une partie de la famille West Marches éteinte, mais pas les expéditions : West Marches
  setCampaignModules({ modules: { off: WM_MODULES.filter((id) => id !== 'expeditions' && id !== 'equite') } }, 'c1');
  assert.equal(typeCampagne(), 'wm');
  setCampaignModules(null);
});

test('« À la table » : classes et niveaux du résumé du serveur, sinon de la fiche lisible ; entrées douteuses écartées', () => {
  assert.deepEqual(classesDe({ classes: [{ id: 'monk', level: 4 }] }), [{ id: 'monk', level: 4, en: '', fr: '' }]);
  assert.deepEqual(classesDe({ classes: [{ id: 'rogue', level: '3' }, { id: 'fighter', level: 1 }] }).map((x) => `${x.id} ${x.level}`), ['rogue 3', 'fighter 1']);
  assert.deepEqual(classesDe({ sheet: { classes: [{ id: 'druid', level: 4 }] } }).map((x) => x.id), ['druid']);
  // classe classique (2014) nommée par le serveur
  assert.deepEqual(classesDe({ classes: [{ id: 'srd51/wizard', level: 2, en: 'Wizard', fr: 'Magicien' }] }), [{ id: 'srd51/wizard', level: 2, en: 'Wizard', fr: 'Magicien' }]);
  assert.deepEqual(classesDe({ classes: [null, { level: 3 }, { id: '', level: 1 }, { id: 'bard', level: -2 }] }), [{ id: 'bard', level: 0, en: '', fr: '' }]);
  assert.deepEqual(classesDe(null), []);
  assert.deepEqual(classesDe({}), []);
});

test('textes des finitions : français et anglais pour chaque clé, mêmes variables, jamais vides', () => {
  const fr = Object.keys(parts.fr), en = Object.keys(parts.en);
  assert.deepEqual(fr, en);
  for (const k of fr) {
    assert.ok(parts.fr[k] && parts.en[k], k);
    const v = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
    assert.equal(v(parts.fr[k]), v(parts.en[k]), k);
  }
});

test('coquille : aucune commande perdue au téléphone (deux actions, la recherche aussi dans « … ») ; carte « moi » en une ligne', () => {
  const shell = lire('web/src/core/shell.js');
  const actions = lire('web/src/core/actions.js');
  // téléphone : « Annuler » s'il y a quelque chose à annuler, sinon la loupe ; la recherche reste dans le menu « … »
  assert.match(shell, /\? \(canUndo\(\) \? undoBtn : findBtn\) \+ bell/);
  assert.match(actions, /data-a="palette-open">\$\{lucide\('search'\)\}<span>\$\{esc\(t\('pf\.menu\.search'\)\)\}/);
  assert.match(actions, /data-a="undo"/);
  // la carte « moi » n'embarque plus le bandeau ; il est dans l'en-tête des espaces de jeu
  assert.doesNotMatch(shell, /hud-moi/);
  assert.match(shell, /hudLigne\(ctx, moi\)/);
  // feuille : plus de règle du bandeau dans la barre latérale
  assert.doesNotMatch(lire('web/src/styles/coquille.css'), /#rail\)? \.hud|#rail \.hud/);
});

test('restes de bordures et règles mortes : retirés sans toucher aux commandes', () => {
  const composants = lire('web/src/styles/apparences/composants.css');
  // onglets et sous-navigation : la coquille (#subnav, ancrée sur l'identifiant) décide seule
  assert.doesNotMatch(composants, /^\.stab[ .:{]/m);
  assert.doesNotMatch(composants, /^\.subnav \{/m);
  assert.doesNotMatch(lire('web/src/styles/mouvement.css'), /\.rail-brand/);
  assert.doesNotMatch(lire('web/src/core/motion-lumiere.js'), /\.rail-brand/);
  assert.doesNotMatch(lire('web/src/styles/c-fil.css'), /\.rail-s-tout/);
  for (const f of ['shared/apparences.js', 'web/src/styles/apparences/correspondance.css']) assert.doesNotMatch(lire(f), /--police-(craie|affiche)/, f);
  // épingle du hub enfoncée : fond doux de l'accent, sans anneau ; options du sondage à la télé : sans bordure de 2 px
  assert.match(lire('web/src/styles/apparences/ecrans.css'), /\.hub-pin\.on \{ background: var\(--accent-soft\);[^}]*box-shadow: none; \}/);
  assert.doesNotMatch(lire('web/src/styles/sondage.css'), /2px solid/);
  // dés et rangées de la fiche : tuiles plates, sans filet ni pointillés
  assert.doesNotMatch(lire('web/src/styles/heros-des.css'), /dashed/);
  assert.doesNotMatch(lire('web/src/styles/espace.css'), /\.esp-(skill|feat)[^{]*\{[^}]*border-bottom: 1px/);
  // l'écran garde la main sur les tuiles : traitements.css n'utilise plus #view qu'à travers :where()
  const traitements = lire('web/src/styles/apparences/traitements.css').replace(/\/\*[\s\S]*?\*\//g, '');
  // (seuls des chiffres vedettes gardent #view : aucune règle de fond, de bord ou d'ombre)
  for (const [, sel, corps] of traitements.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/(^|[^(])#view/.test(sel)) assert.doesNotMatch(corps, /background|border|box-shadow/, sel.trim());
  }
});

test('impression : la traduction d’un terme garde l’encre de la feuille (de nuit, --text-3 tombait à 2,9:1 sur le blanc)', () => {
  assert.match(lire('web/src/styles/imprimer.css'), /\.pr-sheet \.term-fr \{ color: #444; \}/);
});

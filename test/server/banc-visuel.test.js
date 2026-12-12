// Banc visuel (4.0, chantier banc-visuel) : fonctions pures du banc (APCA, inventaire de style, analyse statique,
// synthèse et rapport, données de la galerie des cartes) et matrice d'apparences de la partie navigateur (--plan).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { apcaLc, apcaY, wcagRatio, seuilApca, normLongueur, hexDe, cumulerInventaires, APCA_SEUILS } from '../forge/lib/banc-page.mjs';
import {
  sansVar, analyserDeclaration, analyserCss, analyserJs, declarationsCss, inventaireStatique, chiffresDe, syntheseEcrans,
  syntheseBanc, decouperCle, maisonPour, rapportMarkdown, CATEGORIES,
} from '../forge/lib/banc-visuel.mjs';
import { cartesGalerie, atlasGalerie, planDeLieu, GENERATEURS } from '../forge/lib/galerie-cartes.mjs';
import { parseEdgeKey } from '../../shared/plan.js';

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('APCA : valeurs de référence de l’algorithme 0.0.98G-4g (texte sombre positif, texte clair négatif)', () => {
  assert.equal(apcaLc([0, 0, 0], [255, 255, 255]).toFixed(4), '106.0407');
  assert.equal(apcaLc([255, 255, 255], [0, 0, 0]).toFixed(4), '-107.8847');
  assert.equal(apcaLc([0x88, 0x88, 0x88], [255, 255, 255]).toFixed(4), '63.0565');
  assert.equal(apcaLc([255, 255, 255], [0x88, 0x88, 0x88]).toFixed(4), '-68.5415');
  assert.equal(apcaLc([0x33, 0x44, 0x55], [0x33, 0x44, 0x55]), 0, 'même couleur : 0');
  assert.equal(apcaLc([250, 250, 250], [255, 255, 255]), 0, 'sous le seuil de bruit : 0');
  assert.ok(apcaY([255, 255, 255]) > 0.99 && apcaY([0, 0, 0]) === 0);
});

test('APCA : seuils indicatifs selon la taille, la graisse et le rôle du texte', () => {
  assert.deepEqual({ ...APCA_SEUILS }, { courant: 75, secondaire: 60, titre: 45, accessoire: 30 });
  assert.equal(seuilApca(16, 400), 75);
  assert.equal(seuilApca(16, 400, true), 60, 'texte secondaire');
  assert.equal(seuilApca(13, 400), 60, 'petit texte');
  assert.equal(seuilApca(28, 400), 45, 'gros titre');
  assert.equal(seuilApca(19, 700), 45, 'titre gras');
  assert.equal(wcagRatio([0, 0, 0], [255, 255, 255]), 21);
  assert.equal(Math.round(wcagRatio([0x76, 0x76, 0x76], [255, 255, 255]) * 100) / 100, 4.54);
});

test('inventaire : longueurs et couleurs ramenées à une forme stable, cumul de plusieurs écrans', () => {
  assert.equal(normLongueur('12.26px'), '12.5px');
  assert.equal(normLongueur('8px 8px 0px 0px'), '8px 8px 0px 0px');
  assert.equal(hexDe([255, 0, 16, 1]), '#ff0010');
  assert.equal(hexDe([0, 0, 0, 0.25]), '#000000/25%');
  const a = { elements: 10, proprietes: { 'font-size': { valeurs: { '16px': 4, '13px': 1 }, hors: ['13px'], verifiable: true } } };
  const b = { elements: 5, proprietes: { 'font-size': { valeurs: { '16px': 2, '15px': 1 }, hors: ['15px'], verifiable: true }, color: { valeurs: { '#000000': 3 }, hors: [], verifiable: false } } };
  const c = cumulerInventaires([a, b, null]);
  assert.equal(c.ecrans, 2);
  assert.equal(c.elements, 15);
  assert.deepEqual(c.proprietes['font-size'].valeurs, { '16px': 6, '13px': 1, '15px': 1 });
  assert.equal(c.proprietes['font-size'].distinctes, 3);
  assert.deepEqual(c.proprietes['font-size'].hors, ['13px', '15px']);
  assert.equal(c.proprietes['font-size'].occurrencesHors, 2);
  assert.equal(c.proprietes['font-size'].verifiable, true);
  assert.equal(c.proprietes.color.verifiable, false);
});

test('analyse statique : une valeur passée par var() n’est pas en dur, son repli non plus', () => {
  assert.equal(sansVar('1px solid var(--line, #ccc)').trim(), '1px solid');
  assert.equal(sansVar('var(--a, var(--b, red))').trim(), '');
  const acc = analyserDeclaration('border', '1px solid var(--line, #ccc)');
  assert.deepEqual(acc.couleurs, {});
  assert.deepEqual(acc.bordures, { '1px': 1 });
  const d = analyserDeclaration('color', '#A52A24');
  assert.deepEqual(d.couleurs, { '#a52a24': 1 });
  assert.deepEqual(analyserDeclaration('font-size', 'var(--fs-2)').tailles, {});
  assert.deepEqual(analyserDeclaration('font-size', '13.5px').tailles, { '13.5px': 1 });
  assert.deepEqual(analyserDeclaration('padding', '0 12px').espacements, { '12px': 1 });
  assert.deepEqual(analyserDeclaration('border-radius', '0').rayons, {});
  assert.deepEqual(analyserDeclaration('transition', 'opacity .2s ease, transform 180ms').durees, { '.2s': 1, '180ms': 1 });
  assert.deepEqual(analyserDeclaration('--x', '#fff').couleurs, {}, 'définition de jeton');
  assert.deepEqual(analyserDeclaration('border-radius', 'calc(var(--r) - 2px)').rayons, {}, 'décalage autour d’un jeton');
  assert.deepEqual(analyserDeclaration('padding', 'calc(var(--pad) * 2) 4px').espacements, {}, 'calc autour d’un jeton');
  assert.deepEqual(analyserDeclaration('color', 'rgb(${r}, 0, 0)').couleurs, {}, 'valeur calculée par le JS');
});

test('analyse statique : feuilles (commentaires, sélecteurs à deux-points) et styles en ligne du JS', () => {
  const css = `/* color: red; */ a:hover { color: #123456; padding: 4px 8px } .b::before{content:'';border-radius:var(--r)} :root{--brand:#fff}`;
  assert.deepEqual(declarationsCss(css).map((x) => x[0]), ['color', 'padding', 'content', 'border-radius', '--brand']);
  const r = analyserCss(css);
  assert.equal(r.jetonsDefinis, 1);
  assert.equal(r.viaVar, 1);
  assert.deepEqual(r.valeurs.couleurs, { '#123456': 1 });
  assert.deepEqual(r.valeurs.espacements, { '4px': 1, '8px': 1 });
  const js = `x.innerHTML = \`<i style="color:#f00;font-size:12px"></i><b style="width:\${w}px"></b>\`;
    el.style.background = 'rgba(0, 0, 0, .5)'; el.style.setProperty('margin-top', '6px'); el.style.cssText = 'gap: 3px';`;
  const j = analyserJs(js);
  assert.equal(j.attributs, 2);
  assert.equal(j.dynamiques, 1);
  assert.deepEqual(j.valeurs.couleurs, { '#f00': 1, 'rgba(0, 0, 0, .5)': 1 });
  assert.deepEqual(j.valeurs.tailles, { '12px': 1 });
  assert.deepEqual(j.valeurs.espacements, { '6px': 1, '3px': 1 });
});

test('analyse statique de tout le client : chaque catégorie est chiffrée, les thèmes comptés à part', () => {
  const st = inventaireStatique(racine);
  assert.ok(st.feuilles.length > 50, 'feuilles des écrans');
  // 4.0 (socle-v4) : base.css, puis les jetons du socle et de chaque apparence (styles/apparences/socle.css, topo.css)
  assert.ok(st.themes.length >= 3, 'feuilles des thèmes');
  assert.ok(st.themes.some((f) => f.fichier === 'web/src/styles/apparences/topo.css'), 'jetons de Topo comptés avec les thèmes');
  const c = chiffresDe(st.cumul.horsThemes);
  assert.deepEqual(Object.keys(c), CATEGORIES);
  assert.ok(c.couleurs.distinctes > 0 && c.tailles.occurrences > 0);
  assert.ok(st.feuilles.every((f) => f.fichier.startsWith('web/src/styles/')));
  assert.ok(st.feuilles.some((f) => f.fichier === 'web/src/styles/apparences/composants.css'), 'composants communs comptés avec les feuilles');
});

test('synthèse du banc : écrans du thème de référence réunis, thèmes comparés, axe-core dédoublonné avec les règles maison', () => {
  assert.deepEqual(decouperCle('remy-fr-1366-registre-nuit/fiche'), { combo: 'remy-fr-1366-registre-nuit', role: 'remy', lang: 'fr', w: 1366, theme: 'registre-nuit', ecran: 'fiche' });
  assert.equal(maisonPour('color-contrast', ['contraste : 3.2:1 « Plus » (button)']), 'contraste');
  assert.equal(maisonPour('label-content-name-mismatch', ['contraste : x']), '');
  const inv = (v) => ({ elements: 3, proprietes: { 'font-size': { valeurs: v, hors: [], verifiable: true } } });
  const banc = {
    captures: [{ cle: 'remy-fr-390-registre/fiche' }, { cle: 'remy-fr-1366-registre/fiche' }, { cle: 'remy-fr-1366-forge/fiche' }],
    style: { 'remy-fr-390-registre/fiche': inv({ '14px': 2 }), 'remy-fr-1366-registre/fiche': inv({ '16px': 1 }), 'remy-fr-1366-forge/fiche': inv({ '15px': 1, '17px': 1, '18px': 1 }) },
    apca: { 'remy-fr-390-registre/fiche': { mesures: 4, sansFond: 0, sous: { 75: 1, 60: 0, 45: 0, 30: 0 }, insuffisants: 1, aaMaisApcaFaible: 1, pires: [{ lc: 70, seuil: 75, wcag: 6, px: 16, el: 'p', texte: 'x' }] } },
    axe: { 'remy-fr-390-registre/fiche': [{ id: 'color-contrast', impact: 'serious', aide: 'Contraste', noeuds: 3, cible: '.a' }], 'remy-fr-1366-registre/fiche': [{ id: 'color-contrast', impact: 'serious', aide: 'Contraste', noeuds: 5, cible: '.a' }] },
    maison: { 'remy-fr-390-registre/fiche': ['contraste : 3:1 « x »'] },
  };
  const s = syntheseBanc([banc], 'registre');
  assert.equal(s.captures, 3);
  assert.deepEqual(Object.keys(s.ecrans), ['fiche']);
  assert.equal(s.ecrans.fiche.proprietes['font-size'].distinctes, 2, '390 et 1366 réunis, forge à part');
  assert.equal(s.themes.forge.proprietes['font-size'].distinctes, 3);
  assert.equal(s.apca.fiche.insuffisants, 1);
  assert.equal(s.axe.fiche.length, 1);
  assert.equal(s.axe.fiche[0].noeuds, 5, 'nœuds au plus fort, pas additionnés');
  assert.equal(s.axe.fiche[0].maison, 'contraste');
  const l = syntheseEcrans(s.ecrans);
  assert.equal(l.lignes[0].ecran, 'fiche');
  const md = rapportMarkdown({ titre: 'Banc', ecrans: s.ecrans, themes: s.themes, apca: s.apca, axe: s.axe, statique: inventaireStatique(racine) });
  for (const t of ['## Inventaire de style : cumul du site', '## Inventaire de style : par thème', '## Analyse statique', '## Contraste APCA', '## axe-core', '`color-contrast`']) assert.ok(md.includes(t), t);
});

test('galerie : chaque générateur pour chaque graine, mêmes données pour la même graine, plan de lieu complet', () => {
  const a = cartesGalerie(['un', 'deux']);
  assert.equal(a.length, 2 * (GENERATEURS.length + 1));
  assert.deepEqual([...new Set(a.map((c) => c.cle))], [...GENERATEURS.map((g) => g[0]), 'plan']);
  assert.deepEqual(cartesGalerie(['un'])[0].data, a[0].data, 'déterministe');
  assert.notDeepEqual(a[0].data.grid.cells, a[GENERATEURS.length + 1].data.grid.cells, 'une autre graine, une autre carte');
  for (const c of a) assert.equal(c.data.fog?.on ?? false, false, 'galerie MJ sans brouillard');
  const pl = planDeLieu('un').plan;
  assert.ok(pl.items.length > 5, 'mobilier');
  assert.ok(pl.lights.length >= 1, 'lumières');
  const portes = [...pl.eh, ...pl.ev];
  for (const code of ['d', 'o', 'l', 's']) assert.ok(portes.includes(code), `porte « ${code} »`);
  assert.ok(typeof parseEdgeKey === 'function');
  const at = atlasGalerie('un');
  assert.deepEqual([at.monde.level, at.region.level, at.donjon.level], ['world', 'region', 'dungeon']);
});

test('matrice d’apparences : --themes × --largeurs × --langues donne toutes les combinaisons (sans navigateur)', () => {
  const r = spawnSync('python3', ['test/forge/lib/affichage.py', '--plan', '--themes=registre,forge,grimoire', '--largeurs=390,1366', '--langues=fr,en'], { cwd: racine, encoding: 'utf8' });
  if (r.error || /No module named/.test(r.stderr || '')) return; // Python ou Playwright absents : la partie navigateur ne tourne pas ici
  assert.equal(r.status, 0, r.stderr);
  const plan = JSON.parse(r.stdout);
  assert.equal(plan.combos.length, 12);
  assert.deepEqual(plan.themes, ['registre', 'forge', 'grimoire']);
  assert.ok(plan.combos.some((c) => c[0] === 'en' && c[1] === 390 && c[2] === 'forge'));
});

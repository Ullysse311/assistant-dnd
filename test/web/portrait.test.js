// 3.1 (lot 5, chantier fiche-sac-sorts, VP3) : portraits dessinés (déterministes), cadres selon le niveau, blasons
// procéduraux des pages du wiki, recadrage d'une photo (réglage d'affichage borné). Logique pure, sans navigateur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  portraitHtml, portraitSvg, cadreDuNiveau, speciesKey, classKey, niveauDe, couleursDe, lookStyle, glisser, touche, TAILLES, CADRES,
  initialesDe, rangJoueur,
} from '../../web/src/core/portrait.js';
import { SILHOUETTES, EMBLEMES } from '../../web/src/core/portrait-dessins.js';
import { blasonDe, blasonSvg, TYPES_BLASON } from '../../web/src/views/_blason.js';
import { tinctureClash, normalize } from '../../web/src/views/_mj-arms.js';
import { graineDe, couleurJoueur } from '../../shared/portrait.js';

const tobin = { id: 'c-tobin-0001', ownerId: 'u-julien', name: 'Tobin', species: 'halfling', classes: [{ id: 'rogue', level: 6 }], level: 6 };

test('portrait par défaut (4.0, apparences-a) : généré, initiales et emblème de classe, déterministe, à la couleur du joueur', () => {
  const a = portraitHtml(tobin), b = portraitHtml({ ...tobin });
  assert.equal(a, b, 'même personnage → même portrait, octet pour octet');
  assert.notEqual(portraitHtml(tobin), portraitHtml({ ...tobin, ownerId: 'u-sarah-0042' }), 'la couleur suit le joueur');
  assert.match(a, /class="portrait pt pt-genere pt-m"/, 'garde la classe historique « portrait »');
  assert.match(a, /data-joueur="[1-8]"/);
  assert.match(a, /data-classe="rogue"/);
  assert.match(a, /<span class="pt-ini" data-n="2">TO<\/span>/, 'un seul mot : deux lettres');
  assert.match(a, /class="pt-gen-emb"[^>]*data-classe="rogue"/, 'emblème de la classe principale');
  assert.ok(!/<img|pt-svg|data-espece/.test(a), 'pas de photo ni de silhouette');
  assert.equal(initialesDe({ name: 'Tobin « Lefty » Sinistrel' }), 'TL');
  assert.equal(initialesDe({ name: 'Mass Baf’' }), 'MB');
  assert.equal(initialesDe({ sheet: { name: 'Aldwyn' } }), 'AL');
  assert.equal(initialesDe({}), '');
  // rang de couleur : 1 à 8, celui du jeton du joueur ; la couleur reçue de l'écran de table donne le même
  for (const u of ['u-julien', 'u-sarah-0042', 'x', '']) assert.ok(rangJoueur({ ownerId: u, id: 'c' }) >= 1 && rangJoueur({ ownerId: u, id: 'c' }) <= 8, u);
  assert.equal(rangJoueur({ couleur: couleurJoueur('u-julien') }), rangJoueur({ ownerId: 'u-julien' }));
  // écran de table : nom, classes et couleur projetés par le serveur → même portrait
  const tv = portraitHtml({ name: 'Tobin', classes: tobin.classes, level: 6, couleur: couleurJoueur('u-julien'), graine: graineDe(tobin.id) });
  assert.equal(tv, a);
  // sans nom partagé : l'emblème seul, en grand ; rien d'inventé
  const anon = portraitHtml({ id: 'c9', ownerId: 'u2', classes: [{ id: 'wizard', level: 1 }] });
  assert.match(anon, /pt-gen-seul/); assert.ok(!/pt-ini/.test(anon));
  // les noms sont des données : échappés
  assert.ok(!/<script/.test(portraitHtml({ name: '<script>x', ownerId: 'u1' })));
  // le dessin 3.1 reste servi sur demande (jetons de carte) : chaque espèce et chaque emblème, sans valeur manquante
  assert.match(portraitHtml(tobin, { dessin: true }), /data-espece="halfelin"/);
  assert.notEqual(portraitHtml(tobin, { dessin: true }), portraitHtml({ ...tobin, id: 'c-autre-0002' }, { dessin: true }), 'un détail (col, fond) varie avec le personnage');
  for (const espece of Object.keys(SILHOUETTES)) {
    for (const classe of [null, ...Object.keys(EMBLEMES)]) {
      const svg = portraitSvg({ espece, classe, couleur: 'u1', graine: 'x' });
      assert.ok(!/undefined|NaN|null/.test(svg), `${espece}/${classe}`);
      assert.match(svg, /^<svg class="pt-svg" viewBox="0 0 64 64"/);
    }
  }
});

test('espèces, classes et niveau lus du personnage (toutes versions de règles)', () => {
  assert.equal(speciesKey('srd51/hill-dwarf'), 'nain');
  assert.equal(speciesKey({ id: 'half-elf' }), 'demi-elfe');
  assert.equal(speciesKey('lightfoot'), 'halfelin');
  assert.equal(speciesKey('dragonborn'), 'drakeide');
  assert.equal(speciesKey('espece-maison'), 'humain', 'inconnue : silhouette humaine');
  assert.equal(speciesKey(null), 'capuchon', 'non partagée : capuchon');
  assert.equal(classKey([{ id: 'fighter', level: 2 }, { id: 'srd51/wizard', level: 5 }]), 'wizard', 'classe principale');
  assert.equal(classKey([{ id: 'bfrd/mechanist', level: 3 }]), 'mechanist');
  assert.equal(classKey([{ id: 'classe-maison', level: 3 }]), 'autre');
  assert.equal(classKey([]), null);
  assert.equal(niveauDe({ classes: [{ id: 'a', level: 3 }, { id: 'b', level: 2 }] }), 5);
  assert.equal(niveauDe({ sheet: { level: 7 } }), 7);
  assert.equal(niveauDe({ name: 'X' }), null);
  // partage « nom seul » : initiales, sans emblème ni cadre (dessin 3.1 : silhouette encapuchonnée)
  const nom = portraitHtml({ id: 'c1', ownerId: 'u2', name: 'Mass Baf' });
  assert.match(nom, />MB</);
  assert.ok(!/data-classe=|data-cadre=/.test(nom));
  assert.match(portraitHtml({ id: 'c1', ownerId: 'u2', name: 'Mass Baf' }, { dessin: true }), /data-espece="capuchon"/);
  // couleurs : celles du joueur, un fond clair et une encre sombre
  const c = couleursDe('u-julien');
  assert.match(c.base, /^#[0-9a-f]{6}$/);
});

test('cadre selon le niveau : bronze 1-4, argent 5-10, or 11-16, enluminé 17-20', () => {
  const att = { 1: 'bronze', 4: 'bronze', 5: 'argent', 10: 'argent', 11: 'or', 16: 'or', 17: 'enlumine', 20: 'enlumine' };
  for (const [n, metal] of Object.entries(att)) assert.equal(cadreDuNiveau(Number(n)), metal, `niveau ${n}`);
  assert.equal(cadreDuNiveau(0), 'bronze'); assert.equal(cadreDuNiveau('x'), 'bronze'); assert.equal(cadreDuNiveau(25), 'enlumine');
  assert.match(portraitHtml({ ...tobin, level: 12 }), /data-cadre="or" data-niveau="12"/);
  assert.match(portraitHtml(tobin, { cadre: 'enlumine' }), /data-cadre="enlumine"/, 'cadre gagné (heros-prestige)');
  assert.ok(!/data-cadre/.test(portraitHtml(tobin, { cadre: false })));
  assert.match(portraitHtml(tobin, { taille: 'xl' }), /pt-xl/);
  assert.match(portraitHtml(tobin, { taille: 'géant' }), /pt-m/, 'taille inconnue : moyenne');
  assert.equal(TAILLES.length, 5); assert.equal(CADRES.length, 4);
});

test('photo : l’original est gardé, recadrage et gravure en réglage d’affichage borné', () => {
  const p = { ...tobin, campaignId: 'camp1', portrait: 'as-1', portraitLook: { x: 30, y: 20, z: 2, style: 'encre' } };
  const h = portraitHtml(p);
  assert.match(h, /<img class="pt-img esp-portrait" src="\/api\/campaigns\/camp1\/assets\/as-1"/);
  assert.match(h, /style="object-position:30% 20%;transform-origin:30% 20%;transform:scale\(2\)"/);
  assert.match(h, /data-grave="encre"/);
  assert.match(portraitHtml(p, { src: '/api/display/tok/assets/as-1' }), /src="\/api\/display\/tok\/assets\/as-1"/);
  assert.match(portraitHtml({ ...p, portraitLook: { x: '50" onerror="x', z: 99 } }), /object-position:50% 20%|object-position:50% 50%/, 'valeurs bornées, jamais du texte');
  assert.ok(!/onerror/.test(portraitHtml({ ...p, portraitLook: { style: '"><script>' } })));
  assert.match(portraitHtml(p, { alt: 'Tobin <3' }), /role="img" aria-label="Tobin &lt;3"/);
  assert.equal(lookStyle({}), 'object-position:50% 50%;transform-origin:50% 50%;transform:scale(1)');
  // glisser vers la droite montre la gauche de la photo ; le zoom réduit le pas
  assert.equal(glisser({ x: 50, y: 50, z: 1 }, 26, 0, 260).x, 40);
  assert.equal(glisser({ x: 50, y: 50, z: 2 }, 26, 0, 260).x, 45);
  assert.equal(glisser({ x: 2, y: 50, z: 1 }, 260, 0, 260).x, 0, 'borné');
  assert.equal(touche({ x: 50, y: 50, z: 1 }, 'ArrowRight').x, 48, 'la photo suit la flèche, comme au glisser');
  assert.equal(glisser({ x: 50, y: 50, z: 1 }, 10, 0, 100).x < 50, true, 'glisser à droite : même sens');
  assert.equal(touche({ x: 50, y: 50, z: 1 }, '+').z, 1.1);
  assert.deepEqual(touche({ x: 10, y: 90, z: 3, style: 'sepia' }, 'Home'), { x: 50, y: 50, z: 1, style: 'sepia' });
  assert.equal(touche({}, 'a'), null);
});

test('blasons procéduraux : PNJ, lieux et factions sans image, toujours les mêmes, règle des émaux respectée', () => {
  assert.deepEqual(TYPES_BLASON, ['npc', 'place', 'faction']);
  assert.deepEqual(blasonDe('e123', 'npc'), blasonDe('e123', 'npc'), 'déterministe');
  const vus = new Set();
  for (let i = 0; i < 600; i++) {
    for (const type of TYPES_BLASON) {
      const a = blasonDe(`entree-${i}`, type);
      assert.deepEqual(a, normalize(a), 'description valide');
      assert.equal(tinctureClash(a), false, `émaux : ${JSON.stringify(a)}`);
      vus.add(JSON.stringify(a));
    }
  }
  assert.ok(vus.size > 1000, `variés : ${vus.size}`);
  assert.notDeepEqual(blasonDe('e123', 'npc'), blasonDe('e123', 'place'), 'le type compte');
  const svg = blasonSvg({ id: 'e9', type: 'place', title: 'Port-<Brume>' });
  assert.match(svg, /^<svg xmlns/); assert.match(svg, /aria-hidden="true"/);
  assert.match(blasonSvg({ id: 'e9', type: 'place' }, { titre: 'Port <Brume>' }), /aria-label="Port &lt;Brume&gt;"/);
  // la même page dessinée deux fois sur un écran (liste et fiche) : identifiants internes distincts, dessin identique
  const ids = (x) => [...x.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  const [liste, fiche] = [blasonSvg({ id: 'e9', type: 'place' }, { cle: 'n' }), blasonSvg({ id: 'e9', type: 'place' }, { cle: 'lg' })];
  assert.ok(ids(liste).length && ids(liste).every((i) => !ids(fiche).includes(i)));
  assert.equal(liste.replace(/bl-n-/g, ''), fiche.replace(/bl-lg-/g, ''));
});

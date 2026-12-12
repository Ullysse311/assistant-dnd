// 4.0 (chantier apparences-b) : L'Enseigne (taverne) et le Carnet de rôdeur (forêt), devenues Veillée et Sylve avec la charte
// premium (chantier premium-socle). Registre (actives, accents, serif), contrastes, plus de cadre de bois ni d'ardoise aux
// couleurs de nuit, feuilles de personnalité sur les seuls jetons, polices servies.
// premium-socle : les tests du cadre de nuit en plein jour (scopesNuit, ARDOISES), des polices de la 4.0 (Bitter, Holtwood
// One SC, Shantell Sans, Ysabeau Office) et des crans de matière propres ont été remplacés : la charte retire ces costumes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { apparence, apparencesActives, accentsDe, rolesDe, controler, nettoyerLook, resoudre } from '../../shared/apparences.js';
import { mesurer } from '../../shared/couleurs.js';
import { couleursCss } from '../../scripts/apparences.mjs';

const css = (f) => fs.readFileSync(new URL(`../../web/src/styles/apparences/${f}`, import.meta.url), 'utf8');
const IDS = ['enseigne', 'carnet'];

test('Veillée (enseigne) et Sylve (carnet) : actives, six accents chacune, serif de la charte, accent du prototype par défaut', () => {
  const ids = apparencesActives().map((a) => a.id);
  for (const id of IDS) assert.ok(ids.includes(id), id);
  const e = apparence('enseigne'), c = apparence('carnet');
  assert.equal(e.serif, 'Piazzolla');
  assert.equal(c.serif, 'Alegreya');
  assert.equal(accentsDe('enseigne')[0].id, 'cuivre', 'cuivre le jour, chandelle la nuit');
  assert.equal(accentsDe('carnet')[0].id, 'mousse');
  for (const id of IDS) {
    const noms = new Set(accentsDe(id).map((a) => a.noms.fr));
    assert.equal(noms.size, 6, `${id} : six accents distincts`);
    for (const a of accentsDe(id)) assert.ok(a.noms.en && a.jour && a.nuit, `${id}/${a.id}`);
  }
});

test('contraste : chaque couple passe, jour et nuit, pour les six accents ; plus de cadre de bois ni d’ardoise', () => {
  for (const id of IDS) assert.deepEqual(controler(id), [], id);
  // le cadre et les ardoises ne gardent plus les couleurs de nuit en plein jour : ils suivent le mode de la page
  const bloc = couleursCss(apparence('enseigne'));
  assert.ok(!/:not\(\[data-mode="nuit"\]\) :is\(/.test(bloc), 'aucun bloc de nuit sur le cadre de jour');
  assert.doesNotMatch(css('enseigne.css'), /:is\(\.top, \.tabs, \.rail/);
  const j = rolesDe('enseigne', 'jour');
  assert.equal(j['--cadre'], j['--bg-sunk'], 'le « cadre » des anciennes feuilles est le fond enfoncé');
  assert.equal(j['--ardoise'], j['--surface'], 'l’« ardoise » est une surface');
  // Sylve n'est pas le piège n° 1 : papier gris-vert, pas crème
  assert.notEqual(rolesDe('carnet', 'jour', 'mousse')['--fond'].toLowerCase(), '#f4f1ea');
});

test('préférences et résolution : une apparence de jour, une autre de nuit, accent inconnu de l’une', () => {
  const l = nettoyerLook({ jour: 'carnet', nuit: 'enseigne', accent: 'myrtille' });
  assert.equal(l.jour, 'carnet'); assert.equal(l.nuit, 'enseigne'); assert.equal(l.accent, 'myrtille');
  const r = resoudre({ look: l }, null, { sombre: true });
  assert.equal(r.apparence, 'enseigne'); assert.equal(r.mode, 'nuit');
  assert.equal(r.accent, 'cuivre', 'un accent de Sylve inconnu de Veillée : son premier accent');
});

test('feuilles des deux apparences : jetons seulement (aucune couleur écrite hors des fichiers de jetons), titre de page du socle', () => {
  const sansUrl = (t) => t.replace(/url\("[^"]*"\)/g, 'url()').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const id of IDS) {
    const perso = sansUrl(css(`${id}-perso.css`));
    const couleurs = (perso.match(/#[0-9a-f]{3,8}\b/gi) || []).filter((c) => c !== '#0000');
    assert.deepEqual(couleurs, [], `${id}-perso.css : couleurs en dur`);
    assert.doesNotMatch(perso, /rgba?\(|hsla?\(/, `${id}-perso.css : couleurs en dur`);
    // premium-socle : les écritures ne se règlent plus (toujours sobres) ; le titre de page suit le socle (serif de
    // l'apparence, graisse et taille communes) : aucune feuille de costume ne lui impose sa police, sa graisse ou sa taille
    // (test adapté : il demandait des règles « écritures sobres » propres à chaque apparence)
    assert.doesNotMatch(perso, /\.view-h h1[^{]*\{[^}]*font-(family|weight|size)/, `${id} : le titre de page suit le socle`);
    assert.match(perso, /prefers-reduced-motion/, `${id} : mouvement réduit`);
    assert.match(perso, /--picto-vide:/, `${id} : pictogramme des états vides`);
    for (const g of ['dz-crit', 'dz-fumble', 'clk-on']) assert.ok(perso.includes(g), `${id} : geste ${g}`);
  }
  // premium-composants (charte 4.0) : plus de costume. Une apparence ne garde que ses neutres, son accent, sa serif de
  // titre et son encre de carte (posés par le socle) ; ses gestes passent par les rôles. Aucune feuille de costume ne pose
  // de police (l'affiche en bois et la craie de L'Enseigne sont retirées), ni de bordure, ni de grain.
  // (test adapté : il demandait que la craie de L'Enseigne reste cantonnée aux ardoises ; les ardoises n'existent plus)
  for (const id of ['topo', 'enseigne', 'carnet', 'codex', 'taille-douce']) {
    const perso = sansUrl(css(`${id}-perso.css`));
    assert.doesNotMatch(perso, /var\(--police-(affiche|craie)\)|font-family\s*:/, `${id}-perso.css : pas de police de costume`);
    assert.doesNotMatch(perso, /(^|[;{\s])border(-(top|right|bottom|left))?\s*:\s*(?!0|none)[^;}]+/m, `${id}-perso.css : pas de bordure de costume`);
    assert.doesNotMatch(perso, /var\(--grain-/, `${id}-perso.css : pas de grain`);
  }
});

test('polices : chaque apparence a son fichier, sa serif en coupe variable « wght », latin-ext servi', () => {
  const f = (n) => fs.readFileSync(new URL(`../../web/fonts/${n}`, import.meta.url), 'utf8');
  const e = f('fonts-enseigne.css'), c = f('fonts-carnet.css');
  assert.match(e, /font-family:'Piazzolla'/);
  assert.match(c, /font-family:'Alegreya'/);
  for (const fam of ['Bitter', 'Holtwood One SC', 'Shantell Sans', 'Ysabeau Office']) assert.doesNotMatch(e + c, new RegExp(`font-family:'${fam}'`), `${fam} retirée`);
  for (const t of [e, c]) assert.match(t, /latin-ext/);
  for (const m of (e + c).matchAll(/url\(\/fonts\/([^)]+)\)/g)) assert.ok(fs.existsSync(new URL(`../../web/fonts/${m[1]}`, import.meta.url)), m[1]);
});

test('L’Enseigne la nuit : le texte posé sur un état plein (pastille de notification, toast, bouton actif) reste lisible', () => {
  // le pont des anciens noms pose --on-solid sur --bad, --warn, --ok : clairs la nuit en Enseigne, donc texte sombre.
  // 4.0 (finitions-c) : le correctif local (--on-solid: var(--fond) la nuit) est devenu le rôle commun --sur-etat, choisi
  // pour ces trois fonds dans chaque apparence (shared/apparences.js) ; le cadre de nuit le reprend aussi en mode jour
  // premium-socle : le pont vit dans la couche de correspondance (correspondance.css), plus dans enseigne.css
  assert.doesNotMatch(css('enseigne.css'), /--on-solid:/);
  assert.match(css('correspondance.css'), /--on-solid: var\(--sur-etat\);/);
  for (const ac of accentsDe('enseigne')) {
    const r = rolesDe('enseigne', 'nuit', ac.id);
    assert.equal(r['--sur-etat'], r['--fond'], `${ac.id} : l'encre des états pleins est sombre la nuit`);
    for (const [encre, plein] of [['--sur-etat', '--danger'], ['--sur-etat', '--avert'], ['--sur-etat', '--succes'], ['--sur-action', '--action']]) {
      const x = mesurer(r[encre], r[plein], 'lecture');
      assert.ok(x.ok, `${ac.id} : ${encre} sur ${plein} (${x.wcag}:1, Lc ${x.lc})`);
    }
  }
});

test('réglages : plus de crans de matière ni d’aides propres (la charte premium retire les costumes)', () => {
  for (const a of apparencesActives()) assert.equal(/** @type {any} */ (a).reglages, undefined, a.id);
});

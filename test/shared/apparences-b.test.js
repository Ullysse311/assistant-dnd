// 4.0 (chantier apparences-b) : L'Enseigne (taverne) et le Carnet de rôdeur (forêt). Registre (actives, accents, polices,
// mode par défaut), couleurs propres et couples contrôlés (cadre de bois, ardoises, laiton), cadre et ardoises aux couleurs
// de nuit en plein jour (bloc généré), feuilles de personnalité sur les seuls
// jetons, écritures sobres, polices servies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { apparence, apparencesActives, accentsDe, rolesDe, controler, nettoyerLook, resoudre, ARDOISES } from '../../shared/apparences.js';
import { mesurer } from '../../shared/couleurs.js';
import { couleursCss } from '../../scripts/apparences.mjs';

const css = (f) => fs.readFileSync(new URL(`../../web/src/styles/apparences/${f}`, import.meta.url), 'utf8');
const IDS = ['enseigne', 'carnet'];

test('L’Enseigne et le Carnet : actives, six accents chacune, polices et mode par défaut de leur fiche', () => {
  const ids = apparencesActives().map((a) => a.id);
  for (const id of IDS) assert.ok(ids.includes(id), id);
  const e = apparence('enseigne'), c = apparence('carnet');
  assert.equal(e.modeParDefaut, 'nuit', 'nuit d’auberge par défaut');
  assert.equal(c.modeParDefaut, 'jour');
  assert.deepEqual(e.polices, { titre: 'Holtwood One SC', texte: 'Bitter' });
  assert.deepEqual(c.polices, { titre: 'Shantell Sans', texte: 'Ysabeau Office' });
  assert.equal(accentsDe('enseigne')[0].id, 'laiton', 'les plaques sont en laiton par défaut');
  assert.equal(accentsDe('carnet')[0].id, 'mousse');
  for (const id of IDS) {
    const noms = new Set(accentsDe(id).map((a) => a.noms.fr));
    assert.equal(noms.size, 6, `${id} : six accents distincts`);
    for (const a of accentsDe(id)) assert.ok(a.noms.en && /^#[0-9a-f]{6}$/.test(a.graines.jour) && /^#[0-9a-f]{6}$/.test(a.graines.nuit), `${id}/${a.id}`);
  }
});

test('contraste : chaque couple commun et propre passe, jour et nuit, pour les six accents (cadre, ardoise, laiton compris)', () => {
  for (const id of IDS) assert.deepEqual(controler(id), [], id);
  // le cadre de bois et l'ardoise portent les textes de nuit, même de jour
  for (const ac of accentsDe('enseigne')) {
    const n = rolesDe('enseigne', 'nuit', ac.id), j = rolesDe('enseigne', 'jour', ac.id);
    for (const f of ['--cadre', '--ardoise']) {
      assert.ok(mesurer(n['--texte'], j[f], 'texte').ok, `${ac.id} : texte de nuit sur ${f} de jour`);
      assert.ok(mesurer(n['--action-texte'], j[f], 'secondaire').ok, `${ac.id} : action de nuit sur ${f} de jour`);
    }
    assert.ok(mesurer(j['--craie'], j['--ardoise'], 'texte').ok, 'craie sur ardoise');
  }
  // le Carnet n'est pas le piège n° 1 : papier gris-vert, pas crème
  assert.notEqual(rolesDe('carnet', 'jour', 'mousse')['--fond'].toLowerCase(), '#f4f1ea');
});

test('bloc généré : le cadre et les ardoises de L’Enseigne prennent les couleurs de nuit en mode jour', () => {
  const app = apparence('enseigne');
  const bloc = couleursCss(app);
  const sc = `:is(${app.scopesNuit.join(', ')})`;
  assert.ok(bloc.includes(`[data-apparence="enseigne"]:not([data-mode="nuit"]) ${sc} {`), 'bloc de nuit sur le cadre de jour');
  for (const s of ['.top', '.tabs', '.rail', ...ARDOISES]) assert.ok(app.scopesNuit.includes(s), s);
  // la nuit du cadre : le texte de nuit
  const i = bloc.indexOf(`:not([data-mode="nuit"]) ${sc} {`);
  assert.match(bloc.slice(i, i + 400), new RegExp(`--texte: ${rolesDe('enseigne', 'nuit', 'laiton')['--texte']};`));
  // seules les couleurs de jour de l'apparence par défaut valent sans attribut
  assert.ok(!bloc.includes(':where(:root)'));
  // les anciens noms (3.x) suivent les rôles de nuit dans le cadre et sur les ardoises
  const t = css('enseigne.css');
  for (const s of app.scopesNuit) assert.ok(t.includes(s), `pont des anciens noms : ${s}`);
});

test('préférences et résolution : une apparence de jour, une autre de nuit, accent inconnu de l’une', () => {
  const l = nettoyerLook({ jour: 'carnet', nuit: 'enseigne', accent: 'myrtille' });
  assert.equal(l.jour, 'carnet'); assert.equal(l.nuit, 'enseigne'); assert.equal(l.accent, 'myrtille');
  const r = resoudre({ look: l }, null, { sombre: true });
  assert.equal(r.apparence, 'enseigne'); assert.equal(r.mode, 'nuit');
  assert.equal(r.accent, 'laiton', 'un accent du Carnet inconnu de L’Enseigne : son premier accent');
});

test('feuilles des deux apparences : jetons seulement (aucune couleur écrite hors des fichiers de jetons), écritures sobres', () => {
  const sansUrl = (t) => t.replace(/url\("[^"]*"\)/g, 'url()').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const id of IDS) {
    const perso = sansUrl(css(`${id}-perso.css`));
    const couleurs = (perso.match(/#[0-9a-f]{3,8}\b/gi) || []).filter((c) => c !== '#0000');
    assert.deepEqual(couleurs, [], `${id}-perso.css : couleurs en dur`);
    assert.doesNotMatch(perso, /rgba?\(|hsla?\(/, `${id}-perso.css : couleurs en dur`);
    assert.match(perso, /\[data-ecritures="sobres"\]/, `${id} : écritures sobres`);
    assert.match(perso, /prefers-reduced-motion/, `${id} : mouvement réduit`);
    assert.match(perso, /--picto-vide:/, `${id} : pictogramme des états vides`);
    for (const g of ['dz-crit', 'dz-fumble', 'clk-on']) assert.ok(perso.includes(g), `${id} : geste ${g}`);
  }
  // L'Enseigne : l'affiche en bois seulement pour les titres de page et les noms, la craie seulement sur les ardoises
  const e = sansUrl(css('enseigne-perso.css'));
  // (les initiales du portrait généré sont un nom : --portrait-police, posée sur l'apparence)
  const affiche = [...e.matchAll(/([^{}]+)\{([^}]*)var\(--police-affiche\)/g)].map((m) => [m[1].trim(), m[2]]);
  for (const [sel, avant] of affiche) {
    if (/--portrait-police:\s*$/.test(avant)) continue;
    assert.match(sel, /\.view-h h1|\.couv h1/, `affiche hors des titres et des noms : ${sel}`);
  }
  const craie = [...e.matchAll(/([^{}]+)\{[^}]*var\(--police-craie\)/g)].map((m) => m[1].trim());
  assert.ok(craie.length >= 1);
  for (const sel of craie) assert.match(sel, /so-ordercard|so-live|wk-colh|couv-next|ardoise/, `craie hors des ardoises : ${sel}`);
});

test('polices : chaque apparence a son fichier, Shantell Sans variable (axes d’écriture), latin-ext servi', () => {
  const f = (n) => fs.readFileSync(new URL(`../../web/fonts/${n}`, import.meta.url), 'utf8');
  const e = f('fonts-enseigne.css'), c = f('fonts-carnet.css');
  for (const fam of ['Bitter', 'Holtwood One SC', 'Shantell Sans']) assert.match(e, new RegExp(`font-family:'${fam}'`), fam);
  for (const fam of ['Ysabeau Office', 'Shantell Sans']) assert.match(c, new RegExp(`font-family:'${fam}'`), fam);
  assert.match(e, /font-family:'Shantell Sans';font-style:normal;font-weight:300 800;/);
  for (const t of [e, c]) assert.match(t, /latin-ext/);
  for (const m of (e + c).matchAll(/url\(\/fonts\/([^)]+)\)/g)) assert.ok(fs.existsSync(new URL(`../../web/fonts/${m[1]}`, import.meta.url)), m[1]);
});

test('L’Enseigne la nuit : le texte posé sur un état plein (pastille de notification, toast, bouton actif) reste lisible', () => {
  // le pont des anciens noms pose --on-solid sur --bad, --warn, --ok : clairs la nuit en Enseigne, donc texte sombre.
  // 4.0 (finitions-c) : le correctif local (--on-solid: var(--fond) la nuit) est devenu le rôle commun --sur-etat, choisi
  // pour ces trois fonds dans chaque apparence (shared/apparences.js) ; le cadre de nuit le reprend aussi en mode jour
  const t = css('enseigne.css');
  assert.doesNotMatch(t, /--on-solid: var\(--fond\)/);
  assert.match(t, /--on-solid: var\(--sur-etat\);/);
  for (const ac of accentsDe('enseigne')) {
    const r = rolesDe('enseigne', 'nuit', ac.id);
    assert.equal(r['--sur-etat'], r['--fond'], `${ac.id} : l'encre des états pleins est sombre la nuit`);
    for (const [encre, plein] of [['--sur-etat', '--danger'], ['--sur-etat', '--avert'], ['--sur-etat', '--succes'], ['--sur-action', '--action']]) {
      const x = mesurer(r[encre], r[plein], 'secondaire');
      assert.ok(x.ok, `${ac.id} : ${encre} sur ${plein} (${x.wcag}:1, Lc ${x.lc})`);
    }
  }
});

test('réglages : crans de matière et aides propres, en français et en anglais (ceux du socle parlent de Topo)', () => {
  // 4.0 (finitions-c) : Taille-douce et Codex aussi
  for (const id of [...IDS, 'taille-douce', 'codex']) {
    const r = apparence(id).reglages;
    assert.ok(r, id);
    for (const l of ['fr', 'en']) {
      assert.equal(r.matiere[l].length, 4, `${id} ${l} : quatre crans`);
      assert.ok(r.matiere[l].every((x) => typeof x === 'string' && x.length > 1), `${id} ${l}`);
      assert.ok(r.aideMatiere[l].length > 20 && r.aideAccent[l].length > 20 && r.aideEcritures[l].length > 20, `${id} ${l} : aides`);
      assert.doesNotMatch(r.aideMatiere[l] + r.aideAccent[l] + r.aideEcritures[l], /balisage|courbes|trail|contour/i, `${id} ${l} : pas de Topo`);
    }
  }
});

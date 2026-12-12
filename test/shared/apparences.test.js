// Socle 4.0 (chantier socle-v4) : couleurs en OKLCH (conversions, WCAG 2, APCA), échelles de 12 marches, registre des
// apparences, contraste de chaque couple utile (le test échoue si une apparence active ne passe pas), traduction des
// anciens thèmes, préférences « Apparence » (prefs.look) et bloc de couleurs généré à jour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  hexVersRgb, rgbVersHex, hexVersOklch, oklchVersHex, oklchVersRgbBrut, ratioWcag, apca, mesurer, echelle, ajuster, SEUILS,
} from '../../shared/couleurs.js';
import {
  APPARENCES, APPARENCE_DEFAUT, apparencesActives, apparence, estActive, accentsDe, rolesDe, controler, joueursDistincts, COUPLES,
  ANCIENS_THEMES, depuisAncienTheme, accentPourTeinte, nettoyerLook, lookDesPrefs, resoudre,
} from '../../shared/apparences.js';
import { fichierAJour, DOSSIER } from '../../scripts/apparences.mjs';

const pres = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} ${a} ≉ ${b}`);

test('conversions : hex ↔ sRGB (0 à 1), sRGB ↔ OKLCH aller-retour, écrêtage dans la gamme', () => {
  assert.deepEqual(hexVersRgb('#ff8000'), [1, 128 / 255, 0], 'composantes de 0 à 1');
  assert.equal(rgbVersHex([1, 128 / 255, 0]), '#ff8000');
  for (const hex of ['#000000', '#ffffff', '#2a6f90', '#c8102e', '#7cc3e0', '#1c2731', '#e8b740']) assert.equal(oklchVersHex(hexVersOklch(hex)), hex, hex);
  // blanc et noir : clarté 1 et 0, chroma nulle
  pres(hexVersOklch('#ffffff').l, 1, 1e-3, 'blanc');
  pres(hexVersOklch('#000000').l, 0, 1e-3, 'noir');
  // une couleur hors de la gamme sRGB est ramenée dedans (même clarté et teinte, chroma réduite)
  const brut = oklchVersRgbBrut({ l: 0.7, c: 0.4, h: 150 });
  assert.ok(brut.some((v) => v < 0 || v > 1), 'hors gamme au départ');
  const hex = oklchVersHex({ l: 0.7, c: 0.4, h: 150 });
  assert.match(hex, /^#[0-9a-f]{6}$/);
  pres(hexVersOklch(hex).l, 0.7, 0.02, 'clarté gardée');
});

test('contraste : WCAG 2 et APCA (valeurs de référence 0.0.98G-4g)', () => {
  pres(ratioWcag('#000000', '#ffffff'), 21, 1e-6);
  pres(ratioWcag('#777777', '#ffffff'), 4.48, 0.01);
  pres(apca('#000000', '#ffffff'), 106.04, 0.1, 'noir sur blanc');
  pres(apca('#ffffff', '#000000'), -107.88, 0.1, 'blanc sur noir');
  pres(apca('#888888', '#ffffff'), 63.06, 0.1, '#888 sur blanc');
  pres(apca('#000000', '#aaaaaa'), 58.15, 0.1, 'noir sur #aaa');
  const m = mesurer('#1c2731', '#ffffff', 'texte');
  assert.ok(m.ok && m.wcag >= SEUILS.texte.wcag && Math.abs(m.lc) >= SEUILS.texte.lc);
  assert.equal(mesurer('#999999', '#ffffff', 'texte').ok, false);
});

test('échelles : 12 marches, la graine à la 9e, de la plus claire à la plus foncée le jour (et l’inverse la nuit)', () => {
  const j = echelle({ graine: '#2a6f90', mode: 'jour' });
  assert.equal(j.length, 12);
  assert.equal(j[8], '#2a6f90');
  for (let i = 1; i < 8; i++) assert.ok(hexVersOklch(j[i]).l < hexVersOklch(j[i - 1]).l, `jour ${i}`);
  const n = echelle({ graine: '#7cc3e0', mode: 'nuit' });
  assert.equal(n[8], '#7cc3e0');
  for (let i = 1; i < 8; i++) assert.ok(hexVersOklch(n[i]).l > hexVersOklch(n[i - 1]).l, `nuit ${i}`);
  // ajuster : une couleur trop pâle est assombrie jusqu'à passer sur chacun des fonds
  const a = ajuster('#9ccbe0', ['#ffffff', '#f3f6f8'], 'secondaire');
  for (const f of ['#ffffff', '#f3f6f8']) assert.ok(mesurer(a, f, 'secondaire').ok, f);
});

test('registre : Topo active par défaut ; les apparences « à venir » existent mais ne sont jamais proposées', () => {
  assert.equal(APPARENCE_DEFAUT, 'topo');
  // 4.0 (apparences-a) : Taille-douce et Codex rejoignent Topo ; Topo reste la première proposée
  const actives = apparencesActives().map((a) => a.id);
  assert.equal(actives[0], 'topo');
  for (const id of ['topo', 'taille-douce', 'codex', 'enseigne', 'carnet']) assert.ok(actives.includes(id), `${id} active`);
  for (const id of ['enseigne', 'carnet', 'taille-douce', 'codex']) assert.ok(APPARENCES.find((x) => x.id === id), id);
  for (const a of APPARENCES.filter((x) => x.etat !== 'active')) {
    assert.equal(a.etat, 'a-venir');
    assert.equal(estActive(a.id), false);
    assert.equal(apparence(a.id).id, 'topo', `${a.id} retombe sur Topo`);
  }
  for (const a of apparencesActives()) {
    assert.equal(accentsDe(a.id).length, 6, `${a.id} : 6 accents`);
    assert.ok(a.noms.fr && a.noms.en && a.parle.fr && a.parle.en && a.polices.titre && a.polices.texte);
  }
});

test('contraste de chaque couple utile, jour et nuit, pour chaque accent : aucune apparence active n’échoue', () => {
  assert.ok(COUPLES.length >= 20);
  for (const a of apparencesActives()) {
    const echecs = controler(a.id);
    assert.deepEqual(echecs, [], `${a.id} : ${echecs.map((e) => `${e.mode}/${e.accent} ${e.texte} sur ${e.fond} (${e.niveau}, ${e.wcag.toFixed(2)} ; Lc ${e.lc.toFixed(1)})`).join(' ; ')}`);
    for (const mode of ['jour', 'nuit']) {
      const r = rolesDe(a.id, mode, accentsDe(a.id)[0].id);
      assert.ok(joueursDistincts(r), `${a.id} ${mode} : couleurs de joueurs distinctes`);
      // l'action n'est jamais la couleur du danger
      assert.notEqual(r['--action'], r['--danger']);
      for (const k of ['--fond', '--surface', '--surface-2', '--bord', '--texte', '--texte-2', '--texte-3', '--action', '--sur-action', '--marque', '--danger', '--succes', '--avert', '--info', '--magie', '--pv']) assert.match(r[k], /^#[0-9a-f]{6}$/, `${mode} ${k}`);      // la nuit, le texte secondaire de 16 px passe Lc 75 sur les fonds et surfaces (le banc visuel le relevait à Lc 63)
      if (mode === 'nuit') {
        for (const ac of accentsDe(a.id)) {
          const rr = rolesDe(a.id, mode, ac.id);
          for (const t of ['--texte-2', '--action-texte']) for (const f of ['--fond', '--surface', '--surface-2']) assert.ok(mesurer(rr[t], rr[f], 'courant').ok, `${a.id} nuit ${ac.id} : ${t} sur ${f}`);
        }
      }
    }
  }
});

test('bloc de couleurs généré à jour dans chaque fichier de jetons (npm run build le réécrit : node scripts/apparences.mjs)', () => {
  for (const a of apparencesActives()) {
    const f = path.join(DOSSIER, `${a.id}.css`);
    const texte = fs.readFileSync(f, 'utf8');
    assert.equal(fichierAJour(a, texte), texte, `${a.id}.css n'est pas à jour : node scripts/apparences.mjs`);
  }
});

test('anciens thèmes : les 21 identifiants se traduisent sans perte (apparence, mode, accent, emblème)', () => {
  const ids = Object.keys(ANCIENS_THEMES);
  assert.equal(ids.length, 21);
  const emblemes = new Set();
  for (const id of ids) {
    const l = depuisAncienTheme(id);
    assert.ok(l && estActive(l.apparence), id);
    assert.equal(l.mode, ANCIENS_THEMES[id].sombre ? 'nuit' : 'jour', id);
    assert.ok(accentsDe(l.apparence).some((x) => x.id === l.accent), `${id} : accent ${l.accent}`);
    assert.equal(l.embleme, ANCIENS_THEMES[id].embleme);
    emblemes.add(l.embleme);
  }
  assert.ok(emblemes.size >= 18, 'chaque thème de personnage garde son emblème');
  assert.deepEqual(depuisAncienTheme('auto'), { apparence: 'topo', mode: 'systeme', accent: 'glace', embleme: 'sceau' });
  assert.equal(depuisAncienTheme('inconnu'), null);
  assert.equal(depuisAncienTheme('__proto__'), null);
  // les rouges ne deviennent jamais l'action (cuivre), le bleu reste glace
  assert.equal(accentPourTeinte(10), 'cuivre');
  assert.equal(accentPourTeinte(258), 'glace');
});

test('préférences « Apparence » : forme fixe, valeurs inconnues écartées, ancien thème relu', () => {
  const d = nettoyerLook(null);
  assert.deepEqual(d, { jour: 'topo', nuit: 'topo', mode: 'systeme', accent: 'glace', matiere: 2, densite: 'normale', contraste: 'normal', ecritures: true, heures: [20, 7] });
  const x = nettoyerLook({ jour: 'vaporwave', mode: 'midi', accent: 'fuchsia', matiere: 9, densite: 'aeree', contraste: 'fort', ecritures: false, heures: [22, 6], pirate: '<script>' });
  assert.equal(x.jour, 'topo', 'apparence inconnue refusée');
  for (const a of APPARENCES.filter((y) => y.etat !== 'active')) assert.equal(nettoyerLook({ jour: a.id }).jour, 'topo', `${a.id} à venir refusée`);
  // 4.0 (apparences-a) : Codex et Taille-douce se choisissent, avec leurs propres accents
  assert.deepEqual([nettoyerLook({ jour: 'codex', accent: 'pourpre' }).accent, nettoyerLook({ jour: 'codex', accent: 'glace' }).accent], ['pourpre', 'lapis']);
  assert.equal(nettoyerLook({ jour: 'taille-douce', nuit: 'codex' }).nuit, 'codex');
  assert.equal(nettoyerLook({ jour: 'taille-douce' }).accent, 'encre');
  assert.equal(x.mode, 'systeme');
  assert.equal(x.accent, 'glace');
  assert.equal(x.matiere, 2);
  assert.equal(x.densite, 'aeree');
  assert.equal(x.contraste, 'fort');
  assert.equal(x.ecritures, false);
  assert.deepEqual(x.heures, [22, 6]);
  assert.ok(!('pirate' in x));
  assert.equal(lookDesPrefs({ theme: 'forge' }).mode, 'nuit');
  assert.equal(lookDesPrefs({ theme: 'forge', density: 'compact' }).densite, 'compacte');
  assert.equal(lookDesPrefs({ theme: 'forge', look: { mode: 'jour' } }).mode, 'jour', 'prefs.look prime sur l’ancien thème');
});

test('résolution : appareil, heure, personnage suivi', () => {
  assert.equal(resoudre({ look: { mode: 'systeme' } }, null, { sombre: true }).mode, 'nuit');
  assert.equal(resoudre({ look: { mode: 'systeme' } }, null, { sombre: false }).mode, 'jour');
  assert.equal(resoudre({ look: { mode: 'horaire' } }, null, { heure: 22 }).mode, 'nuit');
  assert.equal(resoudre({ look: { mode: 'horaire' } }, null, { heure: 3 }).mode, 'nuit');
  assert.equal(resoudre({ look: { mode: 'horaire' } }, null, { heure: 12 }).mode, 'jour');
  assert.equal(resoudre({ look: { mode: 'horaire', heures: [8, 18] } }, null, { heure: 12 }).mode, 'nuit', 'plage dans la journée');
  const r = resoudre({ look: { mode: 'jour', accent: 'glace' }, themeFollowsCharacter: true }, { theme: 'saz' }, {});
  assert.equal(r.accent, depuisAncienTheme('saz').accent);
  assert.equal(r.embleme, 'totem');
  assert.equal(resoudre({ look: { mode: 'jour', accent: 'lac' } }, { theme: 'saz' }, {}).accent, 'lac', 'personnage ignoré sans le réglage');
  assert.equal(resoudre({ theme: 'registre-nuit' }).mode, 'nuit', 'ancien thème sombre');
});

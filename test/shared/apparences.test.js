// Socle 4.0 (chantier socle-v4), charte premium (chantier premium-socle) : couleurs en OKLCH (conversions, WCAG 2, APCA),
// échelles de 12 marches, registre des apparences (noms, serifs, valeurs du prototype), seuils de critique.md dans les dix
// combinaisons, contraste de chaque couple utile (le test échoue si une apparence active ne passe pas), report des
// accents, traduction des anciens thèmes, préférences « Apparence » (prefs.look), feuilles générées à jour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  hexVersRgb, rgbVersHex, hexVersOklch, oklchVersHex, oklchVersRgbBrut, ratioWcag, apca, mesurer, echelle, ajuster, SEUILS,
} from '../../shared/couleurs.js';
import {
  APPARENCES, APPARENCE_DEFAUT, apparencesActives, apparence, estActive, accentsDe, accentDe, rolesDe, controler, joueursDistincts, COUPLES,
  ANCIENS_THEMES, depuisAncienTheme, accentPourTeinte, nettoyerLook, lookDesPrefs, resoudre, REPORT_ACCENTS, CORRESPONDANCE,
  jetonsCss, echellesCss, POLICE_OUTIL,
} from '../../shared/apparences.js';
import { fichierAJour, feuilles, DOSSIER } from '../../scripts/apparences.mjs';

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

test('registre : Atlas (topo) par défaut ; noms de la charte premium ; les apparences « à venir » ne sont jamais proposées', () => {
  assert.equal(APPARENCE_DEFAUT, 'topo');
  const actives = apparencesActives().map((a) => a.id);
  assert.equal(actives[0], 'topo');
  // les cinq identifiants de la 4.0 restent (préférences enregistrées, encres de carte, fond vivant) ; les noms changent
  const noms = Object.fromEntries(apparencesActives().map((a) => [a.id, `${a.noms.fr}/${a.noms.en}`]));
  assert.deepEqual(noms, { topo: 'Atlas/Atlas', enseigne: 'Veillée/Vigil', carnet: 'Sylve/Sylvan', codex: 'Arcanes/Arcana', 'taille-douce': 'Estampe/Print' });
  const serifs = Object.fromEntries(apparencesActives().map((a) => [a.id, a.serif]));
  assert.deepEqual(serifs, { topo: 'Literata', enseigne: 'Piazzolla', carnet: 'Alegreya', codex: 'Brygada 1918', 'taille-douce': 'Libre Caslon Text' });
  assert.equal(POLICE_OUTIL, 'Instrument Sans');
  for (const a of APPARENCES.filter((x) => x.etat !== 'active')) {
    assert.equal(a.etat, 'a-venir');
    assert.equal(estActive(a.id), false);
    assert.equal(apparence(a.id).id, 'topo', `${a.id} retombe sur Atlas`);
  }
  for (const a of apparencesActives()) {
    assert.equal(accentsDe(a.id).length, 6, `${a.id} : 6 accents`);
    assert.ok(a.noms.fr && a.noms.en && a.parle.fr && a.parle.en && a.serif && a.encre);
    assert.equal(new Set(accentsDe(a.id).map((x) => x.id)).size, 6, `${a.id} : identifiants d'accent distincts`);
  }
});

test('valeurs du prototype : l’accent par défaut et les neutres de chaque apparence sont ceux de tokens.css', () => {
  const j = (id, mode) => jetonsCss(id, mode);
  assert.equal(j('topo', 'jour')['--bg'], 'oklch(0.982 0.0025 75)');
  assert.equal(j('topo', 'jour')['--accent'], 'oklch(0.47 0.105 248)');
  assert.equal(j('topo', 'nuit')['--accent'], 'oklch(0.75 0.1 240)');
  assert.equal(j('enseigne', 'nuit')['--accent'], 'oklch(0.8 0.125 72)');
  assert.equal(j('carnet', 'jour')['--accent-soft'], 'oklch(0.55 0.09 150 / 0.12)');
  assert.equal(j('codex', 'nuit')['--accent'], 'oklch(0.82 0.11 85)');
  assert.equal(j('taille-douce', 'jour')['--text'], 'oklch(0.17 0 0)');
  assert.equal(j('topo', 'jour')['--e-1'], '0 0 0 1px oklch(0.3 0.02 75 / 0.06), 0 1px 2px oklch(0.3 0.02 75 / 0.05), 0 2px 6px oklch(0.3 0.02 75 / 0.04)');
  assert.equal(j('enseigne', 'nuit')['--e-3'], '0 0 0 1px oklch(1 0.02 75 / 0.08), 0 18px 48px oklch(0.06 0.02 55 / 0.65)');
  assert.equal(j('codex', 'jour')['--serif'], "'Brygada 1918', Georgia, serif");
  // échelles communes
  const e = echellesCss();
  assert.deepEqual([e['--s-1'], e['--s-10'], e['--r-1'], e['--r-5'], e['--t-15'], e['--t-56'], e['--dur-2']], ['4px', '64px', '6px', '22px', '0.9375rem', '3.5rem', '200ms']);
  assert.equal(e['--sans'], "'Instrument Sans', ui-sans-serif, system-ui, sans-serif");
});

test('seuils de critique.md dans les dix combinaisons (5 apparences × jour et nuit), pour chaque accent', () => {
  const FONDS = ['--bg', '--bg-sunk', '--surface', '--surface-2', '--surface-3'];
  let combinaisons = 0;
  for (const a of apparencesActives()) {
    for (const mode of /** @type {const} */ (['jour', 'nuit'])) {
      combinaisons++;
      for (const ac of accentsDe(a.id)) {
        const r = rolesDe(a.id, mode, ac.id);
        const c = `${a.id} ${mode} ${ac.id}`;
        for (const f of FONDS) {
          // texte ≥ 4,5:1 sur tous les fonds, --text-3 compris
          for (const t of ['--text', '--text-2', '--text-3', '--accent-text']) assert.ok(ratioWcag(r[t], r[f]) >= 4.5, `${c} : ${t} sur ${f} (${ratioWcag(r[t], r[f]).toFixed(2)})`);
          // éléments graphiques ≥ 3:1 (accent, jauge moyenne)
          for (const t of ['--accent', '--mid']) assert.ok(ratioWcag(r[t], r[f]) >= 3, `${c} : ${t} sur ${f} (${ratioWcag(r[t], r[f]).toFixed(2)})`);
        }
        for (const f of ['--bg', '--surface']) assert.ok(ratioWcag(r['--marque'], r[f]) >= 3, `${c} : --marque sur ${f}`);
        // texte sur bouton plein ≥ 4,5:1 (au repos et au survol)
        for (const f of ['--accent', '--accent-hover']) assert.ok(ratioWcag(r['--on-accent'], r[f]) >= 4.5, `${c} : --on-accent sur ${f} (${ratioWcag(r['--on-accent'], r[f]).toFixed(2)})`);
      }
    }
  }
  assert.equal(combinaisons, 10);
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
      assert.notEqual(r['--accent'], r['--low']);
      assert.notEqual(r['--action'], r['--danger']);
      // anciens noms (forge, écrans 3.x) : chacun a une couleur
      for (const k of ['--fond', '--surface', '--surface-2', '--bord', '--texte', '--texte-2', '--texte-3', '--action', '--sur-action', '--marque', '--danger', '--succes', '--avert', '--info', '--magie', '--pv', '--ink', '--brand', '--bad']) assert.match(r[k], /^#[0-9a-f]{6}$/, `${mode} ${k}`);
    }
  }
});

test('report des accents : l’ancien accent par défaut devient le nouveau, les autres restent', () => {
  // la table : chaque ancien identifiant mène à un accent qui existe dans son apparence
  for (const [id, table] of Object.entries(REPORT_ACCENTS)) {
    assert.ok(estActive(id), id);
    for (const [ancien, nouveau] of Object.entries(table)) {
      assert.ok(!accentsDe(id).some((x) => x.id === ancien), `${id} : ${ancien} n'existe plus`);
      assert.ok(accentsDe(id).some((x) => x.id === nouveau), `${id} : ${nouveau} existe`);
      assert.equal(nettoyerLook({ jour: id, accent: ancien }).accent, nouveau, `${id} : ${ancien} → ${nouveau}`);
      assert.equal(accentDe(id, ancien).id, nouveau);
      assert.equal(resoudre({ look: { jour: id, nuit: id, mode: 'jour', accent: ancien } }).accent, nouveau);
    }
  }
  assert.deepEqual(REPORT_ACCENTS.topo, { glace: 'prusse' });
  assert.deepEqual(REPORT_ACCENTS.enseigne, { laiton: 'cuivre' });
  assert.deepEqual(REPORT_ACCENTS.codex, { lapis: 'amethyste' });
  // accents gardés : même identifiant
  for (const [id, ac] of [['topo', 'gentiane'], ['carnet', 'riviere'], ['codex', 'pourpre'], ['taille-douce', 'sepia'], ['enseigne', 'etain']]) assert.equal(nettoyerLook({ jour: id, accent: ac }).accent, ac);
  // l'accent par défaut est le premier, celui du prototype
  assert.deepEqual(apparencesActives().map((a) => accentsDe(a.id)[0].id), ['prusse', 'cuivre', 'mousse', 'amethyste', 'encre']);
});

test('feuilles générées à jour : jetons de chaque apparence, échelles (socle.css), correspondance (node scripts/apparences.mjs)', () => {
  for (const a of apparencesActives()) {
    const f = path.join(DOSSIER, `${a.id}.css`);
    const texte = fs.readFileSync(f, 'utf8');
    assert.equal(fichierAJour(a, texte), texte, `${a.id}.css n'est pas à jour : node scripts/apparences.mjs`);
  }
  for (const [nom, attendu] of feuilles()) {
    const texte = fs.readFileSync(path.join(DOSSIER, nom), 'utf8');
    assert.equal(attendu(texte), texte, `${nom} n'est pas à jour : node scripts/apparences.mjs`);
  }
});

test('couche de correspondance : chaque ancien nom lu par les feuilles des écrans pointe vers un rôle qui existe', () => {
  const definis = new Set([...Object.keys(CORRESPONDANCE), ...Object.keys(jetonsCss('topo', 'jour')), ...Object.keys(echellesCss())]);
  for (const [nom, v] of Object.entries(CORRESPONDANCE)) {
    for (const m of v.matchAll(/var\((--[\w-]+)\)/g)) assert.ok(definis.has(m[1]), `${nom} : ${m[1]} n'est défini nulle part`);
  }
  // les noms les plus lus de la 3.x et de la 4.0
  for (const k of ['--ink', '--muted', '--brand', '--brand-ink', '--bad', '--warn', '--fond', '--texte', '--action', '--bord', '--elev-1', '--police-titre', '--radius', '--esp-4']) assert.ok(k in CORRESPONDANCE, k);
  // les noms communs à la 3.x et au contrat prennent la valeur du contrat (aucune redirection qui les écraserait)
  for (const k of ['--bg', '--surface', '--line', '--accent', '--ok', '--ease', '--r-1', '--r-2', '--r-3']) assert.ok(!(k in CORRESPONDANCE), k);
  const css = fs.readFileSync(path.join(DOSSIER, 'correspondance.css'), 'utf8');
  assert.match(css, /--bad: var\(--danger\);/);
  assert.match(css, /--on-solid: var\(--sur-etat\);/);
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
  assert.deepEqual(depuisAncienTheme('auto'), { apparence: 'topo', mode: 'systeme', accent: 'prusse', embleme: 'sceau' });
  assert.equal(depuisAncienTheme('inconnu'), null);
  assert.equal(depuisAncienTheme('__proto__'), null);
  // les rouges ne deviennent jamais l'action (cuivre), le bleu devient le bleu de Prusse
  assert.equal(accentPourTeinte(10), 'cuivre');
  assert.equal(accentPourTeinte(258), 'prusse');
});

test('préférences « Apparence » : forme fixe, valeurs inconnues écartées, ancien thème relu', () => {
  const d = nettoyerLook(null);
  assert.deepEqual(d, { jour: 'topo', nuit: 'topo', mode: 'systeme', accent: 'prusse', matiere: 0, densite: 'normale', contraste: 'normal', ecritures: true, heures: [20, 7] });
  const x = nettoyerLook({ jour: 'vaporwave', mode: 'midi', accent: 'fuchsia', matiere: 9, densite: 'aeree', contraste: 'fort', ecritures: false, heures: [22, 6], pirate: '<script>' });
  assert.equal(x.jour, 'topo', 'apparence inconnue refusée');
  for (const a of APPARENCES.filter((y) => y.etat !== 'active')) assert.equal(nettoyerLook({ jour: a.id }).jour, 'topo', `${a.id} à venir refusée`);
  // 4.0 (apparences-a) : Codex et Taille-douce se choisissent, avec leurs propres accents
  assert.deepEqual([nettoyerLook({ jour: 'codex', accent: 'pourpre' }).accent, nettoyerLook({ jour: 'codex', accent: 'glace' }).accent], ['pourpre', 'amethyste']);
  assert.equal(nettoyerLook({ jour: 'taille-douce', nuit: 'codex' }).nuit, 'codex');
  assert.equal(nettoyerLook({ jour: 'taille-douce' }).accent, 'encre');
  assert.equal(x.mode, 'systeme');
  assert.equal(x.accent, 'prusse');
  assert.equal(x.matiere, 0, 'matière inconnue : 0');
  // la matière enregistrée reste lue (forme des préférences), mais n'est plus appliquée
  assert.equal(nettoyerLook({ matiere: 3 }).matiere, 3);
  assert.equal(resoudre({ look: { matiere: 3, ecritures: true } }).matiere, 0);
  assert.equal(resoudre({ look: { matiere: 3, ecritures: true } }).ecritures, false);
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

// Dés animés (écran de table) : faces données par le moteur de dés, lecture des anciens jets, nature d'un jet,
// apparence des dés par joueur (shared/dicelook.js) et réglages de l'écran de table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roll } from '../../shared/rules/dice.js';
import {
  DICE_PALETTE, DICE_STYLES, normalizeLook, cleanLook, assignLooks, validColor, contrast, readableOn, faceColor,
  tvDiceSettings, TV_DICE_DEFAULTS, TV_DURATIONS, natureOf, facesOf, NATURES, critOf, rollMarks,
} from '../../shared/dicelook.js';

/** Générateur déterministe : renvoie les valeurs dans l'ordre. */
const seq = (...vals) => { let i = 0; return () => vals[i++]; };
const kept = (faces) => faces.filter((f) => !f.x);

test('moteur : faces du d20 en avantage et désavantage, dé écarté marqué', () => {
  const a = roll('1d20+5', { adv: true, rng: seq(7, 15) });
  assert.deepEqual(a.faces, [{ f: 20, v: 7, x: true }, { f: 20, v: 15 }]);
  assert.equal(a.nat, 15); assert.equal(a.total, 20);
  const d = roll('1d20+5', { dis: true, rng: seq(7, 15) });
  assert.deepEqual(d.faces, [{ f: 20, v: 7 }, { f: 20, v: 15, x: true }]);
  assert.equal(d.nat, 7);
  // deux valeurs égales : un seul dé écarté
  const eq = roll('1d20', { adv: true, rng: seq(9, 9) });
  assert.equal(eq.faces.filter((f) => f.x).length, 1);
  // avantage ET désavantage s'annulent (SRD 5.2.1 p. 7) : un seul d20
  assert.deepEqual(roll('1d20', { adv: true, dis: true, rng: seq(12) }).faces, [{ f: 20, v: 12 }]);
});

test('moteur : vrais dés (given), Chance, dés gardés, dés soustraits, critique', () => {
  assert.deepEqual(roll('1d20+2', { adv: true, given: [4, 18] }).faces, [{ f: 20, v: 4, x: true }, { f: 20, v: 18 }]);
  assert.deepEqual(roll('1d20+2', { dis: true, given: [4, 18] }).faces, [{ f: 20, v: 4 }, { f: 20, v: 18, x: true }]);
  assert.deepEqual(roll('1d20', { given: [11] }).faces, [{ f: 20, v: 11 }]);
  // Halfling Luck : le 1 relancé est montré écarté, puis le nouveau dé
  const l = roll('1d20', { luck: true, rng: seq(1, 13) });
  assert.deepEqual(l.faces, [{ f: 20, v: 1, x: true }, { f: 20, v: 13 }]);
  assert.equal(l.nat, 13);
  // 4d6kh3 : le plus petit est écarté (un seul, même avec des doublons)
  const k = roll('4d6kh3', { rng: seq(2, 5, 2, 6) });
  assert.equal(k.total, 13);
  assert.equal(k.faces.filter((f) => f.x).length, 1);
  assert.deepEqual(kept(k.faces).map((f) => f.v).sort(), [2, 5, 6]);
  // dé soustrait, constante sans face
  const n = roll('2d6-1d4+3', { rng: seq(3, 4, 2) });
  assert.deepEqual(n.faces, [{ f: 6, v: 3 }, { f: 6, v: 4 }, { f: 4, v: 2, n: true }]);
  assert.equal(n.total, 8);
  // coup critique : les dés de dégâts doublés sont tous montrés
  assert.equal(roll('1d8+3', { crit: true, rng: seq(5, 6) }).faces.length, 2);
  // le total n'est pas changé par les faces
  const r = roll('1d20+4+2d6', { rng: seq(10, 1, 6) });
  assert.equal(r.total, 21);
  assert.equal(r.faces.reduce((s, f) => s + f.v, 0) + 4, r.total);
});

test('facesOf : faces du moteur, sinon lecture du détail d’un ancien jet ; au plus max dés', () => {
  const r = roll('8d6', { rng: seq(1, 2, 3, 4, 5, 6, 1, 2) });
  const { list, more } = facesOf(r, 6);
  assert.equal(list.length, 6); assert.equal(more, 2);
  // jets enregistrés avant les faces : « d20(12|7→12) + 2d6(3+4) + 4d6kh3(5+3+2+6 → 14) − 1d4(2) + 3 »
  const old = facesOf({ detail: 'd20(12|7→12) + 2d6(3+4) + 4d6kh3(5+3+2+6 → 14) + −1d4(2) + 3' }, 20).list;
  assert.deepEqual(old.slice(0, 2), [{ f: 20, v: 12 }, { f: 20, v: 7, x: true }]);
  assert.deepEqual(old.slice(2, 4), [{ f: 6, v: 3 }, { f: 6, v: 4 }]);
  assert.deepEqual(old.slice(4, 8).filter((f) => f.x), [{ f: 6, v: 2, x: true }]);
  assert.deepEqual(old[8], { f: 4, v: 2, n: true });
  assert.deepEqual(facesOf({ detail: 'd20(15)' }).list, [{ f: 20, v: 15 }]);
  assert.deepEqual(facesOf({}).list, []);
  // faces abîmées ignorées
  assert.deepEqual(facesOf({ faces: [{ f: 6, v: 'x' }, null, { f: 6, v: 4 }] }).list, [{ f: 6, v: 4 }]);
});

test('natureOf : nature donnée au lancer, sinon type du moteur, sinon libellé (FR ou EN)', () => {
  assert.equal(natureOf({ result: { nature: 'skill', kind: 'check' } }), 'skill');
  assert.equal(natureOf({ result: { kind: 'attack' } }), 'attack');
  assert.equal(natureOf({ result: { kind: 'init' } }), 'init');
  assert.equal(natureOf({ label: 'Dégâts : Rapière', result: {} }), 'damage');
  assert.equal(natureOf({ label: 'Longsword damage', result: {} }), 'damage');
  assert.equal(natureOf({ label: 'Jet de sauvegarde contre la mort', result: {} }), 'death');
  assert.equal(natureOf({ label: 'Dexterity saving throw', result: {} }), 'save');
  assert.equal(natureOf({ label: 'Attaque : dague', result: {} }), 'attack');
  assert.equal(natureOf({ label: 'Healing Word', result: {} }), 'heal');
  assert.equal(natureOf({ label: 'Mot de guérison', result: {} }), 'heal');
  assert.equal(natureOf({ label: 'Soins', result: {} }), 'heal');
  assert.equal(natureOf({ label: 'Pile ou face', result: { nature: 'bogus' } }), 'roll');
  assert.ok(NATURES.includes('roll'));
});

test('apparence : « Ma couleur » par défaut, MJ en ciel étoilé, chiffres lisibles', () => {
  const def = normalizeLook(null, { color: '#3f7f35', seed: 'u1' });
  assert.equal(def.color, '#3f7f35'); assert.equal(def.style, 'solid'); assert.equal(def.ink, 'auto');
  assert.ok(contrast(def.inkHex, def.face) >= 4.5, 'chiffres auto lisibles');
  assert.equal(normalizeLook(null, { color: '#3f7f35', gm: true }).style, 'starry');
  // réglage du joueur prioritaire ; valeurs inconnues ignorées
  const mine = normalizeLook({ color: '#B5473A', style: 'pearl', ink: 'gold' }, { color: '#3f7f35' });
  assert.equal(mine.color, '#b5473a'); assert.equal(mine.style, 'pearl'); assert.equal(mine.inkHex, '#f4d35e');
  const bad = normalizeLook({ color: 'rouge', style: 'lave', ink: 'arc-en-ciel' }, { seed: 'u2' });
  assert.ok(DICE_PALETTE.some(([, h]) => h === bad.color)); assert.equal(bad.style, 'solid'); assert.equal(bad.ink, 'auto');
  // repli stable sans couleur : même graine, même couleur
  assert.equal(normalizeLook(null, { seed: 'abc' }).color, normalizeLook(null, { seed: 'abc' }).color);
  // matières : fond réel (ciel étoilé plus sombre, nacre plus claire) et chiffres auto toujours lisibles
  for (const [, hex] of DICE_PALETTE) {
    for (const style of DICE_STYLES) {
      const L = normalizeLook({ style }, { color: hex });
      assert.ok(contrast(L.inkHex, L.face) >= 3, `${hex} ${style} : ${contrast(L.inkHex, L.face).toFixed(2)}`);
    }
  }
  assert.ok(contrast(faceColor('#3565a8', 'starry'), '#000000') < contrast('#3565a8', '#000000'));
  assert.equal(readableOn('#ffffff'), '#1b1b1f'); assert.equal(readableOn('#1b1b1f'), '#ffffff');
});

test('cleanLook et validColor : seules les valeurs connues sont gardées', () => {
  assert.deepEqual(cleanLook({ color: '#ABCDEF', style: 'metal', ink: 'dark', x: '<script>' }), { color: '#abcdef', style: 'metal', ink: 'dark' });
  assert.deepEqual(cleanLook({ style: 'glass' }), { style: 'glass' });
  assert.equal(cleanLook({ color: 'red', style: 'lave' }), null);
  assert.equal(cleanLook(null), null); assert.equal(cleanLook([]), null); assert.equal(cleanLook('solid'), null);
  assert.equal(validColor(' #A1b2C3 '), '#a1b2c3'); assert.equal(validColor('#abc'), null); assert.equal(validColor('url(x)'), null);
});

test('assignLooks : couleur choisie gardée, sinon une couleur que personne n’a ; MJ en ciel étoilé', () => {
  const members = [
    { id: 'gm', role: 'gm', prefs: {} },
    { id: 'a', role: 'player', prefs: { color: DICE_PALETTE[0][1] } }, // « Ma couleur » = la première de la palette
    { id: 'b', role: 'player', prefs: {} },
    { id: 'c', role: 'player', prefs: { diceLook: { color: '#123456', style: 'marble' } } },
    { id: 'd', role: 'guest', prefs: {} },
  ];
  const m = assignLooks(members);
  assert.equal(m.get('a').look.color, DICE_PALETTE[0][1]);
  assert.equal(m.get('c').look.color, '#123456'); assert.equal(m.get('c').look.style, 'marble'); assert.equal(m.get('c').custom, true);
  assert.equal(m.get('a').custom, false, '« Ma couleur » seule : pas de réglage des dés');
  const colors = [...m.values()].map((x) => x.look.color);
  assert.equal(new Set(colors).size, colors.length, `couleurs distinctes : ${colors}`);
  assert.notEqual(m.get('gm').look.color, DICE_PALETTE[0][1], 'la couleur choisie par un joueur n’est donnée à personne d’autre');
  assert.equal(m.get('gm').look.style, 'starry');
  assert.equal(m.get('b').look.style, 'solid');
  // plus de membres que de couleurs : chacun en a une quand même
  const many = assignLooks(Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, role: 'player', prefs: {} })));
  assert.equal(many.size, 12);
  for (const x of many.values()) assert.match(x.look.color, /^#[0-9a-f]{6}$/);
  assert.equal(new Set([...many.values()].slice(0, DICE_PALETTE.length).map((x) => x.look.color)).size, DICE_PALETTE.length);
});

test('critOf : coup critique et échec automatique pour une attaque seulement ; 20 naturel d’une compétence = 20 naturel', () => {
  const r20 = roll('1d20+5', { rng: seq(20) });
  const r1 = roll('1d20+5', { rng: seq(1) });
  assert.equal(r20.crit, true, 'moteur sans type : comportement historique');
  assert.deepEqual(critOf('attack', r20), { crit: true, fumble: false });
  assert.deepEqual(critOf('roll', r1), { crit: false, fumble: true });
  assert.deepEqual(critOf(undefined, r20), { crit: true, fumble: false });
  for (const n of ['skill', 'save', 'check', 'init', 'death', 'damage', 'heal']) {
    assert.deepEqual(critOf(n, r20), { crit: false, fumble: false }, n);
    assert.deepEqual(critOf(n, r1), { crit: false, fumble: false }, n);
  }
});

test('rollMarks (écran Dés) : « critique » pour une attaque seulement, sinon 20 ou 1 naturel ; historique ou résultat à plat', () => {
  const r20 = roll('1d20+5', { rng: seq(20) });
  const r1 = roll('1d20+5', { rng: seq(1) });
  const r12 = roll('1d20+5', { rng: seq(12) });
  // résultat à plat du moteur (dernier jet de l'écran Dés), libellé à l'intérieur
  assert.deepEqual(rollMarks({ ...r20, label: 'Jet de sauvegarde contre la mort' }), { crit: false, fumble: false, nat20: true, nat1: false });
  assert.deepEqual(rollMarks({ ...r20, label: 'Attaque à la rapière' }), { crit: true, fumble: false, nat20: false, nat1: false });
  assert.deepEqual(rollMarks({ ...r1, label: 'Jet de sauvegarde de Dextérité' }), { crit: false, fumble: false, nat20: false, nat1: true });
  assert.deepEqual(rollMarks({ ...r1, label: '' }), { crit: false, fumble: true, nat20: false, nat1: false }, 'sans libellé : ce que dit le moteur');
  assert.deepEqual(rollMarks({ ...roll('1d20', { rng: seq(20), kind: 'check' }), label: 'Stealth' }), { crit: false, fumble: false, nat20: true, nat1: false }, 'type du moteur');
  // ligne d'historique ({ label, result }) et nature donnée au lancer
  assert.deepEqual(rollMarks({ label: 'Death Saving Throw', result: r20 }), { crit: false, fumble: false, nat20: true, nat1: false });
  assert.deepEqual(rollMarks({ label: 'x', result: { ...r20, nature: 'skill' } }), { crit: false, fumble: false, nat20: true, nat1: false });
  assert.deepEqual(rollMarks({ label: 'Initiative', result: r12 }), { crit: false, fumble: false, nat20: false, nat1: false });
  assert.deepEqual(rollMarks(null), { crit: false, fumble: false, nat20: false, nat1: false });
});

test('réglages de l’écran de table : lecture tolérante, valeurs par défaut', () => {
  assert.deepEqual(tvDiceSettings(undefined), { ...TV_DICE_DEFAULTS });
  assert.deepEqual(tvDiceSettings({ show: false, combatOnly: true, duration: 10, size: 'l' }), { show: false, combatOnly: true, duration: 10, size: 'l' });
  assert.deepEqual(tvDiceSettings({ show: 'oui', duration: 99, size: 'xl' }), { show: false, combatOnly: false, duration: TV_DICE_DEFAULTS.duration, size: 'm' });
  assert.ok(TV_DURATIONS.includes(TV_DICE_DEFAULTS.duration));
  assert.ok(TV_DURATIONS.every((d) => d >= 3 && d <= 15));
});

test('3.0 (VP23) : signature du critique gardée avec l’apparence, défaut par rôle, valeur inconnue ignorée', async () => {
  const { DICE_SIGNATURES } = await import('../../shared/dicelook.js');
  assert.deepEqual(DICE_SIGNATURES, ['flames', 'frost', 'lightning', 'petals', 'shadows']);
  assert.equal(normalizeLook(null, { seed: 'a' }).sig, 'flames');
  assert.equal(normalizeLook(null, { seed: 'a', gm: true }).sig, 'shadows');
  assert.equal(normalizeLook({ sig: 'petals' }, { seed: 'a', gm: true }).sig, 'petals');
  assert.equal(normalizeLook({ sig: '<img>' }, { seed: 'a' }).sig, 'flames');
  assert.deepEqual(cleanLook({ sig: 'frost', x: 1 }), { sig: 'frost' });
  assert.equal(cleanLook({ sig: 'lave' }), null);
});

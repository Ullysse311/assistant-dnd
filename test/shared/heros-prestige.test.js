// 3.1 (lot 5, chantier heros-prestige) : atelier de dés (VP38 : apparences d'avant valables, boîte à dés, symboles
// originaux) et cosmétiques gagnés en jouant (VP39 : déblocage par les succès, vitrine vérifiée, jamais à acheter).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeLook, cleanLook, assignLooks, cleanBox, activeSet, cleanSetName, BOX_MAX, DICE_SIGNATURES, EARNED_SIGNATURES,
  DICE_ENGRAVINGS, DICE_SYMBOLS, DICE_TRAILS,
} from '../../shared/dicelook.js';
import { SYMBOLES, SYMBOLE_IDS, symbolePath } from '../../shared/des-symboles.js';
import { COSMETIQUES, GENRES, debloques, succesDe, titresMaison, verifierVitrine, lireVitrine, signatureOk, TITRE_MJ } from '../../shared/prestige.js';
import { suiviNiveaux, modeMontee, cartesMontee, MONTEE_MS, MONTEE_CARTES } from '../../shared/montee.js';
import { gateMoment } from '../../shared/cinema.js';

// ------------------------------------------------------------ VP38 : apparences existantes
test('apparences d’avant la 3.1 : mêmes valeurs qu’avant, champs nouveaux par défaut, rien de plus enregistré', () => {
  const olds = [
    null, {}, { color: '#c0392b' }, { color: '#2e86c1', style: 'marble', ink: 'gold' }, { style: 'metal', sig: 'frost' },
    { color: '#1e8449', style: 'starry', ink: 'dark', sig: 'shadows' }, { style: 'glass' }, { style: 'pearl', ink: 'light' },
  ];
  for (const raw of olds) {
    const L = normalizeLook(raw, { color: '#8e44ad', seed: 'u1' });
    // les champs du lot 4 sont toujours là et valent ce qu'ils valaient (couleur, matière, encre, face, signature)
    assert.ok(['color', 'style', 'ink', 'inkHex', 'face', 'sig'].every((k) => k in L));
    assert.equal(L.color2, null); assert.equal(L.engrave, 'classic'); assert.equal(L.symbol, 'none'); assert.equal(L.trail, 'none');
    // cleanLook d'une apparence d'avant : exactement les mêmes clés (rien d'ajouté)
    const c = cleanLook(raw);
    if (raw && Object.keys(raw).length) assert.deepEqual(c, raw); else assert.equal(c, null);
  }
  // les signatures de base restent les 5 du lot 4 ; MJ et joueurs gardent leurs signatures par défaut
  assert.deepEqual(DICE_SIGNATURES, ['flames', 'frost', 'lightning', 'petals', 'shadows']);
  assert.equal(normalizeLook(null, { gm: true }).sig, 'shadows');
  assert.equal(normalizeLook(null).sig, 'flames');
  // l'attribution des couleurs aux membres sans réglage ne change pas
  const m = assignLooks([{ id: 'a', prefs: {} }, { id: 'b', prefs: { diceLook: { color: '#000000' } } }, { id: 'c', prefs: {} }]);
  assert.equal(m.get('b').look.color, '#000000');
  assert.notEqual(m.get('a').look.color, m.get('c').look.color);
});

test('atelier : seconde couleur, gravure, symbole, traînée ; valeurs inconnues refusées, défauts non gardés', () => {
  const raw = { color: '#123456', color2: '#ABCDEF', engrave: 'deep', symbol: 'moon', trail: 'embers', sig: 'stars' };
  assert.deepEqual(cleanLook(raw), { color: '#123456', color2: '#abcdef', engrave: 'deep', symbol: 'moon', trail: 'embers', sig: 'stars' });
  const L = normalizeLook(raw);
  assert.equal(L.color2, '#abcdef'); assert.equal(L.engrave, 'deep'); assert.equal(L.symbol, 'moon'); assert.equal(L.trail, 'embers'); assert.equal(L.sig, 'stars');
  assert.equal(cleanLook({ engrave: 'classic', symbol: 'none', trail: 'none' }), null, 'valeurs par défaut : rien à garder');
  assert.equal(cleanLook({ color2: 'red', engrave: 'laser', symbol: '<svg>', trail: 'rainbow', sig: 'diamonds' }), null);
  assert.equal(normalizeLook({ symbol: 'javascript:' }).symbol, 'none');
  for (const k of DICE_ENGRAVINGS) assert.equal(normalizeLook({ engrave: k }).engrave, k);
  for (const k of DICE_TRAILS) assert.equal(normalizeLook({ trail: k }).trail, k);
  for (const k of EARNED_SIGNATURES) assert.equal(cleanLook({ sig: k }).sig, k);
});

test('boîte à dés : jeux nettoyés, identifiants uniques, au plus BOX_MAX, jeu actif présent', () => {
  assert.equal(cleanBox(null), null); assert.equal(cleanBox({ sets: [] }), null); assert.equal(cleanBox({ sets: 'x' }), null); assert.equal(cleanBox([]), null);
  const b = cleanBox({ sets: [{ id: 'abcd1234', name: '  Rouge\u0000 vif  ', look: { color: '#ff0000', style: 'nope', engrave: 'raised' } }, { id: 'abcd1234', name: 'doublon' }, { id: 'BAD!', name: 'x' }, { id: 'ffff0000', name: 'Bleu' }], active: 'zzzz9999' });
  assert.deepEqual(b, { sets: [{ id: 'abcd1234', name: 'Rouge vif', look: { color: '#ff0000', engrave: 'raised' } }, { id: 'ffff0000', name: 'Bleu', look: {} }], active: 'abcd1234' });
  assert.deepEqual(activeSet({ ...b, active: 'ffff0000' }), { id: 'ffff0000', name: 'Bleu', look: {} });
  assert.equal(activeSet(null), null);
  const many = cleanBox({ sets: Array.from({ length: 20 }, (_, i) => ({ id: `set${String(i).padStart(4, '0')}`, name: `S${i}` })), active: 'set0019' });
  assert.equal(many.sets.length, BOX_MAX);
  assert.equal(many.active, 'set0000', 'jeu actif au-delà de la limite : le premier');
  assert.equal(cleanSetName('x'.repeat(80)).length, 40);
  assert.equal(cleanSetName(42), '');
});

test('symboles de la face 20 : originaux, un tracé SVG sûr par symbole, tous proposés à l’atelier', () => {
  assert.ok(SYMBOLE_IDS.length >= 10);
  assert.deepEqual(DICE_SYMBOLS, ['none', ...SYMBOLE_IDS]);
  for (const id of SYMBOLE_IDS) {
    const d = symbolePath(id);
    assert.equal(d, SYMBOLES[id]);
    assert.match(d, /^M[0-9MLHVACSQTZ .\-]+$/i, `tracé de ${id} : commandes de chemin seulement`);
    // tout dans la boîte 0..100
    const nums = (d.match(/-?\d+(\.\d+)?/g) || []).map(Number);
    assert.ok(nums.every((n) => n >= -1 && n <= 101), `${id} reste dans sa boîte`);
  }
  assert.equal(symbolePath('inconnu'), '');
});

// ------------------------------------------------------------ VP39 : cosmétiques gagnés
const ach = (ids) => ids.map((id) => ({ id, earned: true, earnedAt: '2026-01-01' }));
test('déblocage : chaque cosmétique vient d’un succès obtenu, rien sans succès, rien à acheter', () => {
  const none = debloques([]);
  for (const g of GENRES) assert.deepEqual(none[g], []);
  const some = debloques([...ach(['sessions-1', 'nat20-20']), { id: 'sessions-10', earned: false }]);
  assert.deepEqual(some.auras, ['braise']); assert.deepEqual(some.titles, ['recrue', 'beni']); assert.deepEqual(some.sigs, ['stars']);
  assert.deepEqual(some.frames, []);
  assert.equal(some.from['titles:beni'], 'nat20-20');
  // tout le catalogue se gagne par un succès qui existe ; aucun champ de prix, de monnaie ou de boutique
  const KNOWN = ['sessions-1', 'sessions-5', 'sessions-10', 'sessions-25', 'sessions-50', 'sessions-100', 'quests-1', 'quests-10', 'quests-25', 'first-dragon', 'bestiary-10', 'loot-1000', 'quotes-10', 'pantheon', 'nat20-20', 'expedition-1'];
  for (const g of GENRES) {
    for (const c of COSMETIQUES[g]) {
      assert.ok(KNOWN.includes(c.by), `${g}:${c.id} gagné par ${c.by}`);
      assert.deepEqual(Object.keys(c).sort(), ['by', 'id']);
      assert.equal(succesDe(g, c.id), c.by);
    }
  }
  assert.equal(JSON.stringify(COSMETIQUES).match(/price|prix|cost|coût|gold_cost|shop|boutique/i), null);
  const all = debloques(ach(KNOWN));
  for (const g of GENRES) assert.equal(all[g].length, COSMETIQUES[g].length);
  assert.deepEqual(EARNED_SIGNATURES, COSMETIQUES.sigs.map((c) => c.id));
});

test('vitrine : seulement ce qui est débloqué, titres maison du MJ pour ce personnage seulement', () => {
  const unlocked = debloques(ach(['sessions-5', 'sessions-1', 'quests-1']));
  assert.deepEqual(verifierVitrine({ frame: 'lierre', aura: 'braise', title: 'porteParole' }, unlocked), { ok: true, vitrine: { frame: 'lierre', aura: 'braise', title: 'porteParole' } });
  assert.deepEqual(verifierVitrine({ frame: 'astres' }, unlocked), { ok: false, genre: 'frames', id: 'astres' });
  assert.deepEqual(verifierVitrine({ title: 'legende' }, unlocked), { ok: false, genre: 'titles', id: 'legende' });
  assert.deepEqual(verifierVitrine({ frame: '', aura: null }, unlocked), { ok: true, vitrine: {} });
  assert.equal(verifierVitrine({ frame: { x: 1 } }, unlocked).ok, false);
  const entries = [
    { id: 'e1', title: 'Pourfendeur de crabes', ownerIsGm: true, data: { kind: 'title', chars: ['c1', 'c2'] } },
    { id: 'e2', title: 'Faux titre', ownerIsGm: false, data: { kind: 'title', chars: ['c1'] } }, // écrit par un joueur : ignoré
    { id: 'e3', title: 'Autre héros', ownerIsGm: true, data: { kind: 'title', chars: ['c9'] } },
    { id: 'e4', title: 'Succès ordinaire', ownerIsGm: true, data: { icon: 'star' } },
  ];
  const maison = titresMaison(entries, 'c1');
  assert.deepEqual(maison, [{ id: `${TITRE_MJ}e1`, text: 'Pourfendeur de crabes' }]);
  assert.deepEqual(verifierVitrine({ title: 'gm:e1' }, unlocked, maison), { ok: true, vitrine: { title: 'gm:e1', titleText: 'Pourfendeur de crabes' } });
  assert.equal(verifierVitrine({ title: 'gm:e3' }, unlocked, maison).ok, false, 'titre d’un autre personnage');
  assert.equal(verifierVitrine({ title: 'gm:e2' }, unlocked, maison).ok, false, 'titre écrit par un joueur');
  // lecture tolérante : identifiants inconnus ignorés
  assert.equal(lireVitrine(null), null);
  assert.equal(lireVitrine({ frame: 'disparu' }), null);
  assert.deepEqual(lireVitrine({ frame: 'lierre', title: 'gm:e1', titleText: 'Pourfendeur de crabes' }), { frame: 'lierre', aura: null, title: 'gm:e1', titleText: 'Pourfendeur de crabes' });
  // signatures : les 5 de base toujours permises, les gagnées seulement débloquées
  assert.equal(signatureOk('flames', []), true);
  assert.equal(signatureOk('stars', []), false);
  assert.equal(signatureOk('stars', ['stars']), true);
});

// ------------------------------------------------------------ VP22 : montée de niveau
test('montée de niveau : un seul déclenchement par niveau, même avec la réponse et l’avis temps réel, ou annulée puis rétablie', () => {
  const s = suiviNiveaux();
  assert.equal(s.voir('a', 3), null, 'premier niveau vu : rien (écran rouvert)');
  assert.deepEqual(s.voir('a', 4), { from: 3, to: 4 });
  assert.equal(s.voir('a', 4), null, 'la réponse ET l’avis temps réel : une seule fois');
  assert.equal(s.voir('a', 3), null, 'annulée : rien');
  assert.equal(s.voir('a', 4), null, 'rétablie : déjà fêté');
  assert.deepEqual(s.voir('a', 6), { from: 4, to: 6 }, 'deux niveaux d’un coup : un seul moment, le dernier');
  // noter avant la montée guidée : le premier avis suffit ; noter ne remplace pas un niveau déjà connu
  s.noter('b', 1);
  assert.deepEqual(s.voir('b', 2), { from: 1, to: 2 });
  s.noter('b', 1);
  assert.equal(s.connu('b'), 2);
  assert.equal(s.voir('', 9), null);
  // un autre personnage : son propre suivi
  s.noter('c', 2);
  assert.deepEqual(s.voir('c', 3), { from: 2, to: 3 });
});

test('montée de niveau : grand moment, éclat (compteur commun) ou version fixe ; cartes des aptitudes', () => {
  const now = 1_000_000;
  assert.equal(modeMontee({ motion: 'normal', gate: gateMoment(null, now) }), 'big');
  assert.equal(modeMontee({ motion: 'normal', gate: gateMoment(now - 10_000, now) }), 'flash', 'un grand moment il y a 10 s : un éclat');
  assert.equal(modeMontee({ motion: 'normal', gate: gateMoment(null, now, { reduce: true }) }), 'flash', 'grands moments réduits');
  assert.equal(modeMontee({ motion: 'reduced', gate: 'big' }), 'fixed');
  assert.equal(modeMontee({ motion: 'none', gate: 'big' }), 'fixed');
  assert.ok(MONTEE_MS >= 3000 && MONTEE_MS <= 6000, 'grand moment de 3 à 6 s (charte)');
  const f = [{ id: 'x', en: 'Extra Attack', fr: 'Attaque supplémentaire' }, { id: 'x', en: 'Extra Attack' }, { en: '' }, ...Array.from({ length: 6 }, (_, i) => ({ en: `F${i}` }))];
  const c = cartesMontee(f);
  assert.equal(c.cartes.length, MONTEE_CARTES); assert.equal(c.plus, 3);
  assert.equal(c.cartes[0].fr, 'Attaque supplémentaire');
  assert.deepEqual(cartesMontee(null), { cartes: [], plus: 0 });
});

// ------------------------------------------------------------ VP24 : aux portes de la mort (moteur)
test('portes de la mort : l’état suit le moteur (0 PV, jets, stabilisation, mort, coup de grâce, épuisement 6)', async () => {
  const R = await import('../../shared/rules/index.js');
  const { etatPortes, nouveauxJets, rythme, BATTEMENTS } = await import('../../shared/portes.js');
  const st = (s, status) => etatPortes(R.derive(s), { status });
  const ds = (s) => ({ etat: st(s), ...R.normalizeSheet(s).deathSaves });
  const s0 = R.newSheet({ name: 'T', class: 'fighter', level: 3 });
  assert.equal(st(s0), 'ok');
  assert.equal(st(s0, 'dead'), 'dead', 'au Panthéon : mort, quels que soient ses PV');
  // à 0 PV : en train de mourir, la salve de battements part
  const down = R.apply(s0, 'damage', { amount: R.derive(s0).hp.current }).sheet;
  assert.equal(st(down), 'dying');
  assert.deepEqual(nouveauxJets(ds(s0), ds(down)), { ok: [], bad: [], salve: true, change: true });
  // un succès, un échec : la case qui s'allume, une salve chacun
  const s1 = R.apply(down, 'deathSave', { result: 'success' }).sheet;
  assert.deepEqual(nouveauxJets(ds(down), ds(s1)), { ok: [0], bad: [], salve: true, change: false });
  const f1 = R.apply(s1, 'deathSave', { result: 'failure' }).sheet;
  assert.deepEqual(nouveauxJets(ds(s1), ds(f1)), { ok: [], bad: [0], salve: true, change: false });
  // 1 naturel : deux échecs d'un coup ; le cœur s'emballe
  const f3 = R.apply(f1, 'deathSave', { result: 'nat1' }).sheet;
  assert.equal(st(f3), 'dead', 'trois échecs : mort');
  assert.ok(rythme({ failure: 2 }) < rythme({ failure: 0 }) && rythme({ failure: 0, success: 2 }) > rythme({ failure: 0 }));
  // trois succès : stabilisé (la couleur revient), sans salve
  const sOk = [1, 2, 3].reduce((s) => R.apply(s, 'deathSave', { result: 'success' }).sheet, down);
  assert.equal(st(sOk), 'stable');
  assert.deepEqual(nouveauxJets(ds(f1), ds(sOk)), { ok: [], bad: [], salve: false, change: true });
  assert.equal(st(R.apply(down, 'deathSave', { result: 'stable' }).sheet), 'stable', 'Médecine, Épargner les mourants');
  // 20 naturel : 1 PV, debout
  assert.equal(st(R.apply(down, 'deathSave', { result: 'nat20' }).sheet), 'ok');
  // dégâts à 0 PV : un échec ; dégâts massifs : mort sur le coup
  assert.equal(R.normalizeSheet(R.apply(down, 'damage', { amount: 1 }).sheet).deathSaves.failure, 1);
  assert.equal(st(R.apply(s0, 'damage', { amount: 999 }).sheet), 'dead');
  // épuisement 6 : mort, même avec des PV
  assert.equal(st({ ...s0, exhaustion: 6 }), 'dead');
  // soigné : debout, les jets remis à zéro
  assert.equal(st(R.apply(f1, 'heal', { amount: 4 }).sheet), 'ok');
  // pour toute fiche, l'état est celui de derive (dead > stable > dying)
  for (const hp of [0, 1, 5]) for (const f of [0, 1, 2, 3]) for (const s of [0, 2, 3]) for (const stable of [false, true]) for (const exhaustion of [0, 6]) {
    const sh = { ...s0, hp: { ...s0.hp, current: hp }, deathSaves: { success: s, failure: f, stable }, exhaustion };
    const d = R.derive(sh);
    const want = d.dead ? 'dead' : d.stable ? 'stable' : d.dying ? 'dying' : 'ok';
    assert.equal(etatPortes(d), want, JSON.stringify({ hp, f, s, stable, exhaustion }));
  }
  // première lecture d'une fiche déjà à 0 PV : une salve, rien ne brille
  assert.deepEqual(nouveauxJets(null, ds(f1)), { ok: [], bad: [], salve: true, change: false });
  assert.equal(BATTEMENTS, 3, 'la salve s’arrête seule (WCAG 2.2.2)');
});

// ------------------------------------------------------------ VP40 : carte de héros
test('carte de héros : rien de masqué (PV du moment, états, objets, argent, notes, sorts, bonus du MJ), partage respecté', async () => {
  const R = await import('../../shared/rules/index.js');
  const { contenuCarte, nomFichierCarte, CARAC } = await import('../../shared/carte-heros.js');
  const sheet = {
    ...R.newSheet({ name: 'Tobin', class: 'rogue', level: 4, species: 'halfling' }),
    notes: 'SECRET-NOTE', backstory: 'SECRET-PASSE', coins: { gp: 4242 }, conditions: [{ id: 'poisoned' }],
    items: [{ name: 'SECRET-OBJET', qty: 1, unidentified: true, realName: 'SECRET-VRAI-NOM' }],
    spells: [{ id: 'SECRET-SORT' }], deeds: ['A vaincu le corbeau', { text: 'A sauvé Beregost' }, 'Trois', 'Quatre'],
    bonuses: [{ id: 'b1', source: 'gm', target: 'ac', value: 1, note: 'SECRET-MJ' }],
  };
  sheet.hp = { ...sheet.hp, current: 3, temp: 7 };
  const base = { id: 'c1', name: 'Tobin « Lefty »', ownerName: 'Julien', portrait: null, status: 'active', level: 4, classes: [{ id: 'rogue', level: 4, subclass: null }], species: 'halfling', vitrine: { title: 'recrue', aura: 'braise', frame: 'inconnu' } };
  const owner = contenuCarte({ ...base, access: 'owner', sheet });
  const flat = JSON.stringify(owner);
  for (const secret of ['SECRET', '4242', 'poisoned', '"current"', '"temp"', 'deathSaves', 'unidentified']) assert.ok(!flat.includes(secret), `${secret} absent de la carte`);
  assert.deepEqual(Object.keys(owner.dos).sort(), ['ca', 'carac', 'competences', 'exploits', 'initiative', 'maitrise', 'perception', 'pvMax', 'sauvegardes', 'vitesse']);
  assert.deepEqual(owner.dos.carac.map((c) => c.id), [...CARAC]);
  assert.equal(owner.dos.pvMax, R.derive(sheet).hp.max, 'PV maximum seulement');
  // à terre et inconscient (vitesse 0 dans la fiche du moment) : la carte garde la vitesse de base
  const down = R.apply(sheet, 'damage', { amount: 3 + 7 }).sheet;
  assert.equal(R.derive(down).speed, 0);
  assert.equal(contenuCarte({ ...base, access: 'owner', sheet: down }).dos.vitesse, R.derive(R.newSheet({ name: 'x', class: 'rogue', level: 4, species: 'halfling' })).speed);
  assert.deepEqual(contenuCarte({ ...base, access: 'owner', sheet: down }).dos, contenuCarte({ ...base, access: 'owner', sheet: { ...sheet, hp: { ...sheet.hp, current: 1 } } }).dos, 'même carte, blessé ou non');
  assert.deepEqual(owner.dos.exploits, ['A vaincu le corbeau', 'A sauvé Beregost', 'Trois']);
  assert.ok(owner.dos.competences.length <= 4 && owner.dos.competences.every((c) => c.bonus != null));
  assert.deepEqual(owner.vitrine, { frame: null, aura: 'braise', title: 'recrue', titleText: null }, 'vitrine relue (cadre inconnu retiré)');
  assert.equal(owner.espece.fr, 'Halfelin');
  // partage complet : pareil ; partage « état » : le recto seulement ; « nom » : le nom et le portrait
  assert.deepEqual(contenuCarte({ ...base, access: 'full', sheet }).dos, owner.dos);
  const status = contenuCarte({ ...base, access: 'status', hpState: 'bloodied', conditions: ['poisoned'] });
  assert.equal(status.dos, null);
  assert.equal(status.niveau, 4); assert.equal(status.espece.id, 'halfling');
  assert.ok(!JSON.stringify(status).includes('bloodied') && !JSON.stringify(status).includes('poisoned'));
  const name = contenuCarte({ id: 'c1', name: 'Tobin', access: 'name', ownerName: 'Julien', portrait: null, level: 4, vitrine: { title: 'recrue' } });
  assert.deepEqual([name.dos, name.niveau, name.classes, name.vitrine, name.joueur], [null, null, [], null, '']);
  // une fiche glissée dans une projection « état » n'est jamais lue
  assert.equal(contenuCarte({ ...base, access: 'status', sheet }).dos, null);
  assert.equal(nomFichierCarte('Tobin « Lefty » Sinistrel'), 'carte-tobin-lefty-sinistrel.png');
  assert.equal(nomFichierCarte('***'), 'carte-heros.png');
});

// ------------------------------------------------------------ JO7 : tableau de bord personnel
test('tableau de bord : moyenne attendue par dé, moyenne réelle, critiques, dégâts, dé maudit, PV reçus, sorts favoris', async () => {
  const { attendue, statsJets, pvRecus, sortsFavoris, sortDuLibelle, DES, MAUDIT_MIN } = await import('../../shared/tableau-bord.js');
  assert.deepEqual(DES.map(attendue), [2.5, 3.5, 4.5, 5.5, 6.5, 10.5, 50.5]);
  // un dé équilibré tiré sur toutes ses faces : moyenne réelle = attendue
  for (const f of DES) {
    const st = statsJets([{ faces: Array.from({ length: f }, (_, i) => ({ f, v: i + 1 })) }]);
    const d = st.des.find((x) => x.f === f);
    assert.equal(d.moyenne, attendue(f)); assert.equal(d.ecart, 0); assert.equal(d.n, f);
    assert.ok(d.compte.every((c) => c === 1));
  }
  const R = await import('../../shared/rules/index.js');
  const jets = [
    R.rollDice('1d20+5', { given: [20] }), R.rollDice('1d20', { given: [1] }), R.rollDice('1d20', { adv: true, given: [3, 17] }),
    R.rollDice('2d6+3', { dice: [6, 6], kind: 'damage' }), { ...R.rollDice('1d8', { dice: [2] }), nature: 'damage' },
    ...Array.from({ length: MAUDIT_MIN }, () => R.rollDice('1d4', { dice: [1] })),
  ];
  const st = statsJets(jets);
  assert.equal(st.jets, jets.length);
  assert.deepEqual(st.crits, { tests: 3, nat20: 1, nat1: 1 });
  assert.equal(st.des.find((d) => d.f === 20).n, 4, 'le dé écarté par l’avantage a roulé : il compte');
  assert.deepEqual(st.degats, { coups: 2, inflige: 15 + 2, max: 15 });
  assert.deepEqual(st.maudit, { f: 4, n: MAUDIT_MIN, moyenne: 1, attendue: 2.5 });
  assert.equal(statsJets([R.rollDice('1d4', { dice: [1] })]).maudit, null, 'trop peu de jets pour accuser un dé');
  // faces impossibles ignorées
  assert.equal(statsJets([{ faces: [{ f: 6, v: 9 }, { f: 7, v: 3 }, null] }]).des.every((d) => d.n === 0), true);
  // PV reçus : dégâts (temporaires compris), chute à 0, soins ; une montée de niveau n'est pas un soin
  const v = (cur, max = 20, temp = 0) => ({ hp: { current: cur, max, temp } });
  assert.deepEqual(pvRecus([v(20, 20, 5), v(20), v(8), v(0), v(4), v(30, 30)]), { recus: 5 + 12 + 8, soins: 4, chutes: 1 });
  // sorts favoris lus dans l'historique (français et anglais)
  assert.equal(sortDuLibelle('Sort : Magic Missile (Projectile magique) · niveau 2'), 'Magic Missile (Projectile magique)');
  assert.equal(sortDuLibelle('Cantrip: Fire Bolt'), 'Fire Bolt');
  assert.equal(sortDuLibelle('Dégâts : 7'), null);
  assert.deepEqual(sortsFavoris(['Sort mineur : Fire Bolt', 'Sort mineur : Fire Bolt', 'Spell: Shield · level 1', 'Repos long']), [{ nom: 'Fire Bolt', fois: 2 }, { nom: 'Shield', fois: 1 }]);
});

// ------------------------------------------------------------ JO6 : mode débutant
test('mode débutant : chaque explication en français (tutoiement) et en anglais, titres, termes et cibles reconnus', async () => {
  const { EXPLICATIONS, TITRES, CIBLES, cleDuTerme, cleDuDetail, expliquer } = await import('../../shared/debutant.js');
  for (const [k, e] of Object.entries(EXPLICATIONS)) {
    assert.ok(e.fr.length > 40 && e.en.length > 40, `explication ${k} en deux langues`);
    assert.notEqual(e.fr, e.en);
    assert.doesNotMatch(e.fr, /\b(vous|votre|vos)\b/i, `${k} : tutoiement, comme le reste de l’interface`);
    assert.ok(TITRES[k], `titre de ${k}`);
  }
  for (const [sel, k] of CIBLES) { assert.ok(sel.length); assert.ok(k === '@k' || EXPLICATIONS[k], `cible ${sel} → ${k}`); }
  assert.equal(cleDuTerme('Armor Class'), 'ac');
  assert.equal(cleDuTerme('', 'Classe d’armure'), 'ac');
  assert.equal(cleDuTerme('Death Saving Throws'), 'deathSaves');
  assert.equal(cleDuTerme('Disadvantage'), 'advantage');
  assert.equal(cleDuTerme('Fireball', 'Boule de feu'), null);
  assert.equal(cleDuDetail('save.dex'), 'save');
  assert.equal(cleDuDetail('hpMax'), 'hp');
  assert.equal(cleDuDetail('ac'), 'ac');
  assert.equal(cleDuDetail('nimporte'), null);
  assert.match(expliquer('ac', 'en'), /^Armor Class/);
  assert.match(expliquer('ac'), /^Classe d’armure/);
  assert.equal(expliquer('inconnu'), '');
});

test('mode débutant : d’où vient ce +5 (parts additionnées = nombre de la fiche), pour chaque caractéristique, compétence, sauvegarde', async () => {
  const R = await import('../../shared/rules/index.js');
  const { decomposer } = await import('../../shared/debutant.js');
  const s = R.newSheet({ name: 'T', class: 'rogue', level: 5, species: 'halfling' });
  s.abilities = { str: 8, dex: 17, con: 12, int: 13, wis: 11, cha: 14 };
  s.skills = { stealth: 2, perception: 1, persuasion: 1 };
  const d = R.derive(s);
  const somme = (x) => x.parts.reduce((t, p) => t + p.value, 0);
  for (const id of Object.keys(d.saves)) {
    const a = decomposer(d, 'ability', id);
    assert.equal(a.total, d.mods[id]); assert.equal(somme(a), d.mods[id]);
    const sv = decomposer(d, 'save', id);
    assert.equal(sv.total, d.saves[id].bonus); assert.equal(somme(sv), d.saves[id].bonus, `sauvegarde ${id}`);
  }
  for (const id of Object.keys(d.skills)) {
    const sk = decomposer(d, 'skill', id);
    assert.equal(sk.total, d.skills[id].bonus); assert.equal(somme(sk), d.skills[id].bonus, `compétence ${id}`);
  }
  const st = decomposer(d, 'skill', 'stealth');
  assert.deepEqual(st.parts.map((p) => p.value), [3, 6], 'Discrétion : Dextérité +3, expertise 2 × 3');
  assert.equal(st.parts[0].en, 'Dexterity');
  const pa = decomposer(d, 'passive');
  assert.equal(pa.total, d.passive.perception); assert.equal(somme(pa), d.passive.perception); assert.equal(pa.parts[0].value, 10);
  const pb = decomposer(d, 'pb');
  assert.equal(pb.total, 3); assert.match(pb.parts[0].fr, /^Niveau 5 : \+3/);
  // un bonus de la fiche qui n'a pas de nom ici : « Autres bonus », le total reste juste
  const s2 = R.apply(s, 'exhaustion', { level: 1 }).sheet;
  const d2 = R.derive(s2);
  const st2 = decomposer(d2, 'skill', 'stealth');
  assert.equal(somme(st2), d2.skills.stealth.bonus);
  assert.equal(decomposer(d, 'ac'), null, 'la CA garde le détail complet de la fiche');
});

test('mode débutant : « Que puis-je faire ? » selon la situation (hors combat, mon tour, réaction, 0 PV, stabilisé, mort)', async () => {
  const R = await import('../../shared/rules/index.js');
  const { situationDe, suggestions, pointsForts, SITUATIONS } = await import('../../shared/debutant.js');
  const { ACTIONS_COMBAT } = await import('../../shared/i18n-terms.js');
  const f = R.newSheet({ name: 'F', class: 'fighter', level: 2 });
  const d = R.derive(f);
  const combat = { status: 'active', turnId: 't1', order: [{ id: 't1', characterId: 'moi', ownerId: 'u1' }, { id: 't2', characterId: 'autre', ownerId: 'u2' }] };
  assert.equal(situationDe({ d }), 'hors');
  assert.equal(situationDe({ d, combat: { ...combat, status: 'ended' }, charId: 'moi' }), 'hors');
  assert.equal(situationDe({ d, combat, charId: 'moi' }), 'tour');
  assert.equal(situationDe({ d, combat: { ...combat, turnId: 't2' }, charId: 'moi' }), 'attente');
  const down = R.apply(f, 'damage', { amount: d.hp.current }).sheet;
  assert.equal(situationDe({ d: R.derive(down), combat, charId: 'moi' }), 'terre', 'à 0 PV, même à son tour');
  const ids = (sit, dd, s) => Object.fromEntries(suggestions(sit, dd, s).map((g) => [g.id, g.items.map((i) => i.id)]));
  const tour = ids('tour', d, f);
  assert.deepEqual(tour.move, ['move']);
  assert.ok(tour.action.includes('attack') && tour.action.includes('dodge') && tour.action.includes('dash'));
  assert.ok(tour.bonus.includes('f:second-wind'), 'guerrier 2 : Second Wind en action bonus');
  assert.ok(tour.free.includes('f:action-surge'), 'Action Surge sans action');
  assert.equal(suggestions('tour', d, f)[0].items[0].n, d.speed, 'déplacement : la vitesse de la fiche');
  const rogue = R.newSheet({ name: 'R', class: 'rogue', level: 2 });
  assert.ok(ids('tour', R.derive(rogue), rogue).bonus.includes('cunning-action'));
  assert.ok(!ids('tour', d, f).action.includes('magic'), 'pas de Magie sans lanceur de sorts');
  const w = R.newSheet({ name: 'W', class: 'wizard', level: 3 });
  w.spells = [{ id: 'shield', name: 'Shield', nameEn: 'Shield', level: 1, prepared: true }];
  const att = ids('attente', R.derive(w), w);
  assert.ok(att.reaction.includes('r:shield') && att.reaction.includes('opportunity-attack'));
  assert.ok(ids('tour', R.derive(w), w).action.includes('magic'));
  const prise = { ...w, combat: { active: true, turn: { reaction: true } } };
  assert.deepEqual(ids('attente', R.derive(prise), prise).reaction, ['reaction-used'], 'réaction déjà prise ce round');
  assert.deepEqual(ids('terre', R.derive(down), down).state, ['death-save', 'wait-help']);
  const stable = R.apply(down, 'deathSave', { result: 'stable' }).sheet;
  assert.equal(ids('terre', R.derive(stable), stable).state[0], 'stable');
  assert.deepEqual(ids('mort', d, f).state, ['dead']);
  const hors = ids('hors', d, f);
  assert.deepEqual(hors.explore, ['search', 'study', 'influence', 'utilize', 'hide']);
  assert.deepEqual(hors.rest, ['short-rest', 'long-rest']);
  // chaque conseil : terme anglais et français, explication dans les deux langues ; les actions sont celles du SRD
  const noms = new Set(ACTIONS_COMBAT.map((a) => a.en));
  for (const sit of SITUATIONS) for (const g of suggestions(sit, R.derive(w), w)) for (const it of g.items) {
    assert.ok(it.en && it.fr, `${sit}/${it.id} : deux noms`);
    if (it.why) assert.ok(it.why.fr && it.why.en, `${sit}/${it.id} : deux explications`);
    if (!it.id.includes(':') && ACTIONS_COMBAT.some((a) => a.id === it.id)) assert.ok(noms.has(it.rule));
  }
  const forts = pointsForts(R.derive({ ...rogue, skills: { stealth: 2, acrobatics: 1 } }), 2);
  assert.deepEqual(forts.map((x) => x.id), ['stealth', 'acrobatics']);
});

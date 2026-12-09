// 3.2 (lot 9, chantier souvenirs-saison) : logique pure des cartes souvenirs (core/souvenirs/logique.js, VP15), de la
// rétrospective « La saison » (views/_saison-logic.js, VP14) et des grands moments quête accomplie / butin qui s'ouvre
// (views/_souvenirs-moments-logic.js, VP26, VP27) : droits, mise en page, ordre et durée des animations.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import parts from '../../web/src/i18n/parts/souvenirs-saison.js';
import {
  W, H, MARGE, KINDS, souvenirPermis, contenuSouvenir, couper, miseEnPage, tientDansLaCarte, paletteDe, contraste, nomFichier, graine, motifDe,
} from '../../web/src/core/souvenirs/logique.js';
import { cartesSaison, dureeTransition, carteVoisine, anneesDe } from '../../web/src/views/_saison-logic.js';
import {
  modeMoment, etapesCompteur, orDeRecompense, rareteNorm, rareteDe, orDuButin, planQuete, planButin, dureePlan, nouvellesQuetesFaites, MAX_PAS, MAX_OBJETS,
} from '../../web/src/views/_souvenirs-moments-logic.js';

// t() minimal sur les textes du chantier (pluriels { one, other } choisis par vars.n)
const tDe = (L) => (k, vars = {}) => {
  let v = parts[L][k];
  if (v == null) return k;
  if (typeof v === 'object') v = v[new Intl.PluralRules(L).select(Number(vars.n ?? 0))] ?? v.other;
  return v.replace(/\{(\w+)\}/g, (m, x) => (x in vars ? String(vars[x]) : m));
};
const tFr = tDe('fr');
const tEn = tDe('en');
const mesure = (x, taille) => String(x).length * taille * 0.58; // police large : pire cas
const FRENCH = /[éèêàùçôîœ]|\b(le|la|les|des|une|ton|ta|tes|et|pour|avec|soirée|saison)\b/i;

test('textes du chantier : mêmes clés en français et en anglais, anglais sans mot français', () => {
  assert.deepEqual(Object.keys(parts.fr).sort(), Object.keys(parts.en).sort());
  for (const [k, v] of Object.entries(parts.en)) {
    if (k === 'ssm.locale') continue;
    for (const s of typeof v === 'string' ? [v] : Object.values(v)) assert.ok(!FRENCH.test(s.replace(/\{\w+\}/g, '')), `${k} : « ${s} »`);
  }
});

test('carte souvenir permise : critique et quête seulement publiés au groupe', () => {
  assert.equal(souvenirPermis('crit', { visibility: 'group', nat20: true }), true);
  assert.equal(souvenirPermis('crit', { visibility: 'group', crit: true }), true);
  assert.equal(souvenirPermis('crit', { visibility: 'private', nat20: true }), false, 'jet privé');
  assert.equal(souvenirPermis('crit', { visibility: 'gm', nat20: true }), false, 'jet « au MJ »');
  assert.equal(souvenirPermis('crit', { visibility: 'group' }), false, 'pas un critique');
  assert.equal(souvenirPermis('quest', { visibility: 'group' }), true);
  assert.equal(souvenirPermis('quest', { visibility: 'gm' }), false);
  assert.equal(souvenirPermis('quest', { visibility: 'private' }), false);
  assert.equal(souvenirPermis('level', {}), true);
  assert.equal(souvenirPermis('inconnu', { visibility: 'group' }), false);
});

test('contenu d’une carte : liste fermée de champs (un champ inconnu ne sort jamais), deux langues', () => {
  const secret = 'CANARI-SECRET-MJ';
  const data = { visibility: 'group', nat20: true, total: 24, label: 'Attaque', character: 'Tobin', campaign: 'Mages', date: '9 déc.', notes: secret, gmNote: secret, detail: secret };
  for (const k of KINDS) {
    const c = contenuSouvenir(k, { ...data, title: 'Q', name: 'N', year: 2026, sessions: 3, secret }, tFr);
    assert.ok(!JSON.stringify(c).includes(secret), `${k} ne montre pas un champ hors liste`);
    assert.ok(c.surtitre && typeof c.surtitre === 'string', k);
  }
  const fr = contenuSouvenir('crit', data, tFr);
  const en = contenuSouvenir('crit', data, tEn);
  assert.equal(fr.surtitre, 'Coup critique !');
  assert.equal(en.surtitre, 'Critical hit!');
  assert.equal(fr.grand, '24');
  assert.equal(fr.pied, 'Mages · 9 déc.');
  const lvl = contenuSouvenir('level', { name: 'Tobin', level: 5, classes: [{ name: 'Rogue', level: 3 }, { name: 'Wizard', level: 2 }] }, tEn);
  assert.deepEqual([lvl.titre, lvl.grand, lvl.sousGrand, lvl.lignes[0]], ['Tobin', '5', 'Level 5', 'Rogue 3 · Wizard 2']);
  const q = contenuSouvenir('quest', { title: 'Le pont', reward: '150 po', participants: ['Julien', 'Noah'], visibility: 'group' }, tFr);
  assert.equal(q.sousGrand, 'Récompense : 150 po');
  assert.equal(q.lignes[0], 'Avec Julien, Noah');
  const s = contenuSouvenir('season', { campaign: 'Mages', year: 2026, sessions: 1, nat20: 2, quests: 1, npc: 'Elowen', travel: '120 km' }, tFr);
  assert.equal(s.surtitre, 'La saison 2026');
  assert.equal(s.sousGrand, 'session de jeu');
  assert.ok(s.lignes.length <= 4);
});

test('mise en page : tout tient dans 1080 × 1350 (textes longs, chaque genre), sans chevauchement ni texte sur le cachet', () => {
  const long = 'Le très long nom du héros qui ne tient pas du tout sur une seule ligne de la carte souvenir';
  const data = { campaign: long, date: '9 décembre 2026', visibility: 'group', nat20: true, total: 27, label: long, character: long, name: long, level: 12, classes: [{ name: 'Rogue', level: 7 }, { name: 'Wizard', level: 5 }], species: 'Halfelin', title: long, reward: long, participants: ['Julien', 'Noah', 'Rémy', 'Sarah', 'Visiteur', 'X'], year: 2026, sessions: 24, quests: 9, nat20s: 3, npc: long, travel: '1 234 km', characters: `${long} · ${long}`, xp: 64000 };
  for (const t of [tFr, tEn, (k, v) => `${k} ${JSON.stringify(v || {})}`]) {
    for (const kind of KINDS) {
      const ops = miseEnPage(contenuSouvenir(kind, data, t), { mesure, kind });
      assert.ok(tientDansLaCarte(ops, mesure), `${kind} tient dans la carte`);
      assert.ok(ops.some((o) => o.op === 'cachet') || kind === 'season', `${kind} a son cachet de cire`);
    }
  }
  // court : le cachet de cire reste en bas sous un grand nombre
  const ops = miseEnPage(contenuSouvenir('crit', { visibility: 'group', nat20: true, total: 20, character: 'Tobin' }, tFr), { mesure, kind: 'crit' });
  assert.ok(ops.some((o) => o.op === 'cachet' && o.y > H / 2));
  // la vérification refuse bien un texte qui déborde
  assert.equal(tientDansLaCarte([{ op: 'texte', x: W / 2, y: 400, texte: 'x'.repeat(200), taille: 40, police: 'corps' }], mesure), false);
  assert.equal(tientDansLaCarte([{ op: 'texte', x: W / 2, y: H, texte: 'x', taille: 40, police: 'corps' }], mesure), false);
  assert.equal(tientDansLaCarte([{ op: 'cachet', x: W / 2, y: 500, r: 60 }, { op: 'texte', x: W / 2, y: 510, texte: 'x', taille: 40, police: 'corps' }], mesure), false);
});

test('coupe des lignes : au plus n lignes, « … » quand ça déborde, mot trop long coupé à la lettre', () => {
  const m = (x) => x.length * 10;
  assert.deepEqual(couper('un deux trois', 1000, 2, m), ['un deux trois']);
  const l = couper('un deux trois quatre cinq six sept huit', 120, 2, m);
  assert.equal(l.length, 2);
  assert.ok(l[1].endsWith('…') && m(l[1]) <= 120);
  const mot = couper('x'.repeat(50), 100, 1, m);
  assert.ok(m(mot[0]) <= 100 && mot[0].endsWith('…'));
  assert.ok(W - MARGE * 2 > 0);
});

test('palette : couleurs du thème gardées si lisibles, repli contrasté sinon (clair et sombre)', () => {
  const theme = { fond: [240, 232, 214], surface: [252, 248, 238], encre: [26, 35, 53], doux: [76, 85, 104], accent: [30, 90, 160], or: [190, 150, 60], cire: [163, 25, 46] };
  assert.deepEqual(paletteDe(theme, false).encre, theme.encre);
  for (const sombre of [false, true]) {
    const p = paletteDe({ surface: [128, 128, 128], encre: [130, 130, 130], doux: [129, 129, 129], accent: [127, 127, 127] }, sombre);
    assert.ok(contraste(p.encre, p.surface) >= 4.5, 'encre lisible');
    assert.ok(contraste(p.doux, p.surface) >= 3, 'texte doux lisible');
    assert.ok(contraste(p.accent, p.surface) >= 3, 'accent lisible');
    const vide = paletteDe({ encre: 'rouge', surface: [999, 0, 0] }, sombre);
    assert.ok(contraste(vide.encre, vide.surface) >= 4.5);
  }
});

test('nom de fichier, graine fixe, motif de chaque famille', () => {
  assert.equal(nomFichier({ titre: 'Tobin « Lefty » Sinistrel !' }, 'crit'), 'souvenir-crit-tobin-lefty-sinistrel.png');
  assert.equal(nomFichier({ titre: 'Élowen' }, 'level'), 'souvenir-level-elowen.png');
  assert.equal(nomFichier({}, 'autre'), 'souvenir-carte-grimoire.png');
  const a = graine('x');
  const b = graine('x');
  const sa = [a(), a(), a()];
  assert.deepEqual(sa, [b(), b(), b()]);
  assert.ok(sa.every((v) => v >= 0 && v < 1));
  const familles = ['registre', 'registre-nuit', 'grimoire', 'atlas', 'forge', 'feerique', 'taverne', 'antre-mj'];
  for (const f of familles) assert.ok(typeof motifDe(f) === 'string');
  assert.ok(new Set(familles.map(motifDe)).size >= 6, 'chaque famille a son motif (registre et sa nuit partagent le leur)');
  assert.equal(motifDe('inconnue'), 'lignes');
});

// ------------------------------------------------------------ VP14 : récit de la saison
const SAISON = {
  year: 2026, years: [2025, 2026, 2026], campaign: { name: 'Mages' },
  sessions: { count: 3, minutes: 600, first: { id: 's1', title: 'Le départ' }, last: { id: 's3', title: 'Le pont' } },
  dice: { rolls: 40, d20: 30, avg: 10.5, nat20: 3, nat1: 2 },
  crits: [{ userId: 'u1', name: 'Julien', nat20: 2, nat1: 1 }],
  cursed: { userId: 'u2', name: 'Rémy', avg: 7.2, d20: 9, nat1: 2 },
  npc: { id: 'n1', title: 'Elowen', count: 4 },
  travel: null,
  quests: { done: 1, list: [{ id: 'q1', title: 'Le pont' }] },
  combats: { defeated: 7, dealt: 120, falls: 1 }, loot: { gold: 250 }, xp: 1800, quotes: 2,
  players: [
    { userId: 'u1', name: 'Julien', me: true, sessions: 3, xp: 900, dice: { nat20: 2 }, quests: 1, characters: [{ id: 'c1', name: 'Tobin', level: 5 }] },
    { userId: 'u2', name: 'Rémy', me: false, sessions: 2, xp: 900, dice: null, quests: 0, characters: [{ id: 'c2', name: 'Mass', level: null, access: 'name' }] },
  ],
};

test('récit de la saison : ordre fixe, aucune carte vide, une carte par joueur, carte souvenir de la couverture et des joueurs', () => {
  const cartes = cartesSaison(SAISON, { t: tFr });
  assert.deepEqual(cartes.map((c) => c.id), ['cover', 'sessions', 'dice', 'cursed', 'npc', 'quests', 'fights', 'p-u1', 'p-u2', 'end']);
  assert.equal(cartes[0].souvenir.kind, 'season');
  assert.equal(cartes.find((c) => c.id === 'p-u1').me, true);
  assert.equal(cartes.find((c) => c.id === 'p-u1').kicker, 'Ta saison');
  assert.equal(cartes.find((c) => c.id === 'p-u1').souvenir.kind, 'player');
  // personnage partagé « nom seul » : son nom, jamais un niveau
  assert.equal(cartes.find((c) => c.id === 'p-u2').sub, 'Mass');
  assert.equal(cartes.find((c) => c.id === 'p-u1').sub, 'Tobin, niveau 5');
  assert.equal(cartes.find((c) => c.id === 'npc').href, 'n1');
  // aucune session : seulement la couverture
  assert.deepEqual(cartesSaison({ ...SAISON, sessions: { count: 0 } }, { t: tEn }).map((c) => c.id), ['cover']);
  assert.deepEqual(cartesSaison(null, { t: tFr }), []);
  // anglais
  const en = cartesSaison(SAISON, { t: tEn });
  assert.equal(en.find((c) => c.id === 'dice').sub, 'natural 20s');
  assert.equal(en.find((c) => c.id === 'p-u1').kicker, 'Your season');
});

test('récit : transition < 0,6 s et aucune en animations réduites, cartes voisines bornées, années triées', () => {
  assert.ok(dureeTransition('normal') > 0 && dureeTransition('normal') < 600);
  assert.equal(dureeTransition('reduced'), 0);
  assert.equal(dureeTransition('none'), 0);
  assert.equal(carteVoisine(0, -1, 5), 0);
  assert.equal(carteVoisine(4, 1, 5), 4);
  assert.equal(carteVoisine(2, 1, 5), 3);
  assert.deepEqual(anneesDe(SAISON), [2026, 2025]);
});

// ------------------------------------------------------------ VP26 / VP27 : grands moments
test('mode du moment : version fixe dès que les animations ne sont pas normales, sinon le compteur commun décide', () => {
  assert.equal(modeMoment({ motion: 'normal', gate: 'big' }), 'big');
  assert.equal(modeMoment({ motion: 'normal', gate: 'flash' }), 'flash');
  assert.equal(modeMoment({ motion: 'reduced', gate: 'big' }), 'fixed');
  assert.equal(modeMoment({ motion: 'none', gate: 'big' }), 'fixed');
});

test('quête accomplie : parchemin, sceau, envol, or, fin, dans cet ordre ; 3 à 6 s ; éclat < 0,6 s ; fixe immédiat', () => {
  for (const [recompense, or] of [[false, 0], [true, 0], [true, 150], [true, 1_000_000]]) {
    const plan = planQuete({ mode: 'big', recompense, or });
    const ordre = plan.map((p) => p.temps);
    assert.deepEqual(ordre, ['parchemin', 'sceau', ...(recompense ? ['envol'] : []), ...(or ? ['or'] : []), 'fin']);
    for (let i = 1; i < plan.length; i++) assert.ok(plan[i].debut >= plan[i - 1].debut, 'chaque temps après le précédent');
    const d = dureePlan(plan);
    assert.ok(d >= 3000 && d <= 6000, `durée ${d}`);
  }
  assert.ok(dureePlan(planQuete({ mode: 'flash' })) < 600);
  assert.equal(dureePlan(planQuete({ mode: 'fixed', recompense: true, or: 50 })), 0);
});

test('butin qui s’ouvre : coffre, objets dans l’ordre du MJ avec leur rareté, or, fin ; 3 à 6 s ; objet non identifié sans rareté', () => {
  const objets = [{ name: 'Épée', rarity: 'Rare' }, { name: 'Fiole trouble', unknown: true, rarity: 'legendary', magic: true }, { name: 'Anneau', magic: true }, { name: 'Corde' }];
  const plan = planButin({ mode: 'big', objets, or: 42.5 });
  assert.deepEqual(plan.map((p) => p.temps), ['ouverture', 'objet', 'objet', 'objet', 'objet', 'or', 'fin']);
  assert.deepEqual(plan.filter((p) => p.temps === 'objet').map((p) => [p.i, p.rarete]), [[0, 'rare'], [1, null], [2, 'magic'], [3, null]]);
  for (let i = 1; i < plan.length; i++) assert.ok(plan[i].debut >= plan[i - 1].debut);
  for (const n of [0, 1, 5, 6, 30]) {
    const p = planButin({ mode: 'big', objets: Array.from({ length: n }, (_, i) => ({ name: `o${i}`, rarity: 'common' })), or: n ? 1e6 : 0 });
    const d = dureePlan(p);
    assert.ok(d >= 3000 && d <= 6000, `${n} objets : ${d}`);
    assert.ok(p.filter((x) => x.temps === 'objet').length <= MAX_OBJETS);
  }
  assert.ok(dureePlan(planButin({ mode: 'flash', objets })) < 600);
  assert.equal(dureePlan(planButin({ mode: 'fixed', objets, or: 5 })), 0);
  // aucun hasard : le même butin donne le même plan
  assert.deepEqual(planButin({ mode: 'big', objets, or: 42.5 }), plan);
});

test('compteur d’or : pièce par pièce quand il y en a peu, par poignées sinon, dernière valeur = total', () => {
  assert.deepEqual(etapesCompteur(5), [1, 2, 3, 4, 5]);
  assert.deepEqual(etapesCompteur(0), []);
  for (const n of [37, 150, 9999, 1e6]) {
    const p = etapesCompteur(n);
    assert.ok(p.length <= MAX_PAS && p.length > 3);
    assert.equal(p.at(-1), n);
    for (let i = 1; i < p.length; i++) assert.ok(p[i] > p[i - 1]);
    assert.deepEqual(p.slice(0, 3), [1, 2, 3], 'les premières pièces une à une');
  }
});

test('or d’une récompense, or d’un butin, rareté écrite en français ou en anglais', () => {
  assert.equal(orDeRecompense('150 po et une épée'), 150);
  assert.equal(orDeRecompense('1 200 pièces d’or'), 1200);
  assert.equal(orDeRecompense('30 gp and a sword'), 30);
  assert.equal(orDeRecompense('50 gold pieces'), 50);
  assert.equal(orDeRecompense('une épée'), 0);
  assert.equal(orDeRecompense(''), 0);
  assert.equal(orDuButin({ pp: 1, gp: 2, ep: 1, sp: 3, cp: 7 }), 12.87);
  assert.equal(rareteNorm('Very Rare'), 'very-rare');
  assert.equal(rareteNorm('Très rare'), 'very-rare');
  assert.equal(rareteNorm('peu commun'), 'uncommon');
  assert.equal(rareteNorm('n’importe quoi'), null);
  assert.equal(rareteDe({ name: 'x', rarity: 'legendary', unknown: true }), null, 'un objet non identifié garde son secret');
  assert.equal(rareteDe({ name: 'x', magic: true }), 'magic');
  assert.equal(rareteDe({ name: 'x' }), null);
});

test('quête accomplie chez les participants : seulement un passage à « terminée » vu entre deux rendus, quête du groupe où je suis', () => {
  const vus = new Map();
  const q = (id, status, o = {}) => ({ id, visibility: 'group', data: { status, participants: ['moi'] }, ...o });
  assert.deepEqual(nouvellesQuetesFaites(vus, [q('a', 'open'), q('b', 'done')], 'moi'), [], 'rien au premier rendu');
  assert.deepEqual(nouvellesQuetesFaites(vus, [q('a', 'open'), q('b', 'done')], 'moi'), [], 'rien sans changement');
  const r = nouvellesQuetesFaites(vus, [q('a', 'done'), q('b', 'done')], 'moi');
  assert.deepEqual(r.map((e) => e.id), ['a']);
  const autre = new Map([['c', 'open'], ['d', 'open'], ['x', 'open']]);
  assert.deepEqual(nouvellesQuetesFaites(autre, [
    { id: 'c', visibility: 'group', data: { status: 'done', participants: ['lui'] } },
    { id: 'd', visibility: 'gm', data: { status: 'done', participants: ['moi'] } },
  ], 'moi'), [], 'pas participant, ou quête réservée au MJ : rien');
  assert.deepEqual(nouvellesQuetesFaites(new Map([['e', 'open']]), [q('e', 'done')], ''), [], 'sans compte : rien');
});

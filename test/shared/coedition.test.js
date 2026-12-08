// Édition à plusieurs (3.1, BK8), logique pure de shared/coedition.js : convergence du RGA sur des milliers de séquences
// tirées au hasard (graine affichée : GRAINE=<n> pour rejouer), ordres d'arrivée quelconques (même avant la dépendance),
// rejeu sans effet, intention de l'auteur respectée, annulation sélective, état compact, différence sans couper un emoji,
// reprise hors ligne (opérations gardées puis envoyées à la reconnexion), vérification des opérations reçues.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Doc, difference, compacter, opValide, nouveauSite, SITE_DEPART } from '../../shared/coedition.js';

/** Hasard reproductible (mulberry32). */
function hasard(graine) {
  let a = graine >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const GRAINE = Number(process.env.GRAINE) || (Date.now() % 1_000_000);
const melange = (r, arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const MOTS = ['a', 'b', 'é', 'dragon', ' ', '\n', 'œ', '😀', 'xyz', '**gras**'];

/** Un geste local au hasard sur `d` : rend les opérations produites (déjà appliquées). */
function geste(r, d) {
  const n = d.texte().length;
  if (n > 0 && r() < 0.4) {
    let i = Math.floor(r() * n);
    let k = 1 + Math.floor(r() * Math.min(4, n - i));
    // jamais au milieu d'un emoji (comme un vrai champ de texte)
    const t = d.texte();
    if (i > 0 && /[\udc00-\udfff]/.test(t[i])) i--;
    if (i + k < t.length && /[\udc00-\udfff]/.test(t[i + k])) k++;
    const op = d.effacer(i, k);
    return op ? [op] : [];
  }
  let i = Math.floor(r() * (n + 1));
  const t = d.texte();
  if (i > 0 && i < t.length && /[\udc00-\udfff]/.test(t[i])) i--;
  const op = d.inserer(i, MOTS[Math.floor(r() * MOTS.length)]);
  return op ? [op] : [];
}

test(`convergence : 3 copies, ordres d'arrivée au hasard, 2000 séquences (graine ${GRAINE})`, () => {
  const r = hasard(GRAINE);
  for (let seq = 0; seq < 2000; seq++) {
    const depart = r() < 0.5 ? '' : 'Le dragon dort.';
    const sites = ['aaaaaa', 'bbbbbb', 'cccccc'].map((s) => Doc.depuisTexte(s, depart));
    /** @type {any[]} */
    const toutes = [];
    // chaque site fait quelques gestes ; il reçoit parfois ce que les autres ont déjà fait (causalité partielle)
    for (let pas = 0; pas < 12; pas++) {
      const k = Math.floor(r() * 3);
      if (r() < 0.3 && toutes.length) for (const op of melange(r, toutes).slice(0, 3)) sites[k].appliquer(op);
      toutes.push(...geste(r, sites[k]));
    }
    // livraison finale : toutes les opérations, dans un ordre quelconque (même avant leur dépendance), et en double
    for (const d of sites) for (const op of melange(r, [...toutes, ...toutes.slice(0, 2)])) d.appliquer(op);
    const textes = sites.map((d) => d.texte());
    assert.equal(textes[1], textes[0], `séquence ${seq} (graine ${GRAINE}) : copies différentes`);
    assert.equal(textes[2], textes[0], `séquence ${seq} (graine ${GRAINE}) : copies différentes`);
    for (const d of sites) assert.equal(d.enAttente(), 0, `séquence ${seq} (graine ${GRAINE}) : opérations restées en attente`);
    // une copie neuve qui reçoit tout, dans un autre ordre encore, arrive au même texte
    const neuve = Doc.depuisTexte('dddddd', depart);
    for (const op of melange(r, toutes)) neuve.appliquer(op);
    assert.equal(neuve.texte(), textes[0], `séquence ${seq} (graine ${GRAINE}) : copie neuve différente`);
    // l'état compact se relit à l'identique et continue de fusionner
    const relu = Doc.depuisEtat('eeeeee', sites[0].etat());
    assert.equal(relu.texte(), textes[0]);
    const op = relu.inserer(0, 'Z');
    for (const d of sites) d.appliquer(op);
    assert.ok(sites.every((d) => d.texte() === relu.texte()), `séquence ${seq} (graine ${GRAINE}) : état relu`);
  }
});

test(`intention : un geste local donne exactement le texte attendu, chez tous ceux qui le reçoivent dans l'ordre (graine ${GRAINE})`, () => {
  const r = hasard(GRAINE + 1);
  for (let seq = 0; seq < 1000; seq++) {
    const a = Doc.depuisTexte('aaaaaa', 'Taverne du Poney');
    const b = Doc.depuisTexte('bbbbbb', 'Taverne du Poney');
    for (let pas = 0; pas < 10; pas++) {
      const avant = a.texte();
      const i = Math.floor(r() * (avant.length + 1));
      if (r() < 0.5 && avant.length) {
        const k = Math.min(1 + Math.floor(r() * 3), avant.length - Math.min(i, avant.length - 1));
        const j = Math.min(i, avant.length - 1);
        const op = a.effacer(j, k);
        assert.equal(a.texte(), avant.slice(0, j) + avant.slice(j + k));
        b.appliquer(/** @type {any} */ (op));
      } else {
        const t = MOTS[Math.floor(r() * 4)];
        const op = a.inserer(i, t);
        assert.equal(a.texte(), avant.slice(0, i) + t + avant.slice(i));
        b.appliquer(/** @type {any} */ (op));
      }
      assert.equal(b.texte(), a.texte());
    }
  }
});

test('insertions concurrentes au même endroit : même ordre partout, aucun mélange des mots', () => {
  const a = Doc.depuisTexte('aaaaaa', 'AB');
  const b = Doc.depuisTexte('bbbbbb', 'AB');
  const oa = a.inserer(1, 'xyz');
  const ob = b.inserer(1, '123');
  a.appliquer(/** @type {any} */ (ob));
  b.appliquer(/** @type {any} */ (oa));
  assert.equal(a.texte(), b.texte());
  assert.ok(['Axyz123B', 'A123xyzB'].includes(a.texte()), a.texte());
});

test('effacement concurrent du même caractère, et insertion dans un passage effacé par un autre', () => {
  const a = Doc.depuisTexte('aaaaaa', 'abcdef');
  const b = Doc.depuisTexte('bbbbbb', 'abcdef');
  const d1 = a.effacer(1, 3); // « bcd »
  const d2 = b.effacer(2, 1); // « c »
  const i2 = b.inserer(3, 'X'); // après « d » chez b : « abdXef »
  for (const op of [d2, i2]) a.appliquer(/** @type {any} */ (op));
  b.appliquer(/** @type {any} */ (d1));
  assert.equal(a.texte(), 'aXef');
  assert.equal(b.texte(), 'aXef');
});

test('rejeu : une opération reçue deux fois ne change rien ; dépendance arrivée après : elle attend puis s\'applique', () => {
  const a = Doc.depuisTexte('aaaaaa', '');
  const o1 = /** @type {any} */ (a.inserer(0, 'dra'));
  const o2 = /** @type {any} */ (a.inserer(3, 'gon'));
  const o3 = /** @type {any} */ (a.effacer(0, 1));
  const b = new Doc('bbbbbb');
  assert.ok(b.appliquer(o3)); // effacement d'un caractère pas encore arrivé
  assert.ok(b.appliquer(o2)); // origine pas encore arrivée : en attente
  assert.equal(b.texte(), '');
  assert.equal(b.enAttente(), 2);
  b.appliquer(o1);
  assert.equal(b.texte(), 'ragon');
  assert.equal(b.enAttente(), 0);
  assert.equal(b.appliquer(o1), false);
  assert.equal(b.appliquer(o2), false);
  assert.equal(b.texte(), 'ragon');
});

test('mode strict (serveur) : origine inconnue, caractère inconnu, identifiants déjà pris → refus', () => {
  const s = Doc.depuisTexte('srvsrv', 'abc');
  assert.throws(() => s.appliquer({ i: [9, 'xxxxxx'], a: [5, 'yyyyyy'], t: 'q' }, { strict: true }), /origine inconnue/);
  assert.throws(() => s.appliquer({ d: [[7, 'yyyyyy', 1]] }, { strict: true }), /caractère inconnu/);
  assert.throws(() => s.appliquer({ i: [3, SITE_DEPART], a: 0, t: 'zz' }, { strict: true }), /déjà pris/);
  assert.equal(s.appliquer({ i: [1, SITE_DEPART], a: 0, t: 'abc' }, { strict: true }), false); // rejeu exact
  assert.equal(s.texte(), 'abc');
});

test('ancres de curseur : la position suit les insertions et effacements des autres', () => {
  const a = Doc.depuisTexte('aaaaaa', 'Le dragon dort');
  const b = Doc.depuisTexte('bbbbbb', 'Le dragon dort');
  const ancre = a.ancre(9); // après « dragon »
  assert.equal(a.position(ancre), 9);
  b.appliquer(/** @type {any} */ (a.inserer(0, 'Ici : ')));
  assert.equal(b.position(ancre), 15);
  b.effacer(3 + 6, 6); // « dragon » effacé : le curseur se pose là où il était
  assert.equal(b.texte(), 'Ici : Le  dort');
  assert.equal(b.position(ancre), 9);
  assert.equal(b.position(0), 0);
  assert.equal(b.position([999, 'zzzzzz']), null);
});

test(`annulation sélective : défaire mes gestes garde ceux des autres ; rétablir les remet (graine ${GRAINE})`, () => {
  const a = Doc.depuisTexte('aaaaaa', 'Une page commune.');
  const b = Doc.depuisTexte('bbbbbb', 'Une page commune.');
  // a tape « abc », efface « c », tape « d » (un seul groupe d'annulation)
  const groupe = [a.inserer(4, 'abc'), a.effacer(6, 1), a.inserer(6, 'd')].map((x) => /** @type {any} */ (x));
  assert.equal(a.texte(), 'Une abdpage commune.');
  // b écrit ailleurs en même temps
  const ob = /** @type {any} */ (b.inserer(17, ' Vive la guilde !'));
  for (const op of groupe) b.appliquer(op);
  a.appliquer(ob);
  assert.equal(a.texte(), b.texte());
  const annul = a.defaire(groupe);
  assert.equal(a.texte(), 'Une page commune. Vive la guilde !');
  for (const op of annul) b.appliquer(op);
  assert.equal(b.texte(), a.texte());
  const retab = a.defaire(annul);
  assert.equal(a.texte(), 'Une abdpage commune. Vive la guilde !');
  for (const op of retab) b.appliquer(op);
  assert.equal(b.texte(), a.texte());
  // au hasard : sans geste concurrent, défaire un groupe rend exactement le texte d'avant, et rétablir celui d'après
  const r = hasard(GRAINE + 2);
  for (let seq = 0; seq < 500; seq++) {
    const d = Doc.depuisTexte('cccccc', 'Le dragon dort.');
    for (let k = 0; k < 3; k++) geste(r, d);
    const avant = d.texte();
    const g = [];
    for (let k = 0; k < 1 + Math.floor(r() * 5); k++) g.push(...geste(r, d));
    const apres = d.texte();
    const u = d.defaire(g);
    assert.equal(d.texte(), avant, `séquence ${seq} (graine ${GRAINE}) : défaire`);
    d.defaire(u);
    assert.equal(d.texte(), apres, `séquence ${seq} (graine ${GRAINE}) : rétablir`);
  }
});

test('reprise hors ligne : les gestes faits sans réseau sont gardés puis envoyés, et tout le monde converge', () => {
  const serveur = Doc.depuisTexte('srvsrv', 'Journal de bord');
  const etat = serveur.etat();
  const a = Doc.depuisEtat('aaaaaa', etat);
  const b = Doc.depuisEtat('bbbbbb', etat);
  // a perd le réseau : ses gestes attendent (état gardé, comme dans localStorage)
  const attente = [a.inserer(15, ' : jour 1'), a.inserer(0, '# ')].map((x) => /** @type {any} */ (x));
  const garde = JSON.parse(JSON.stringify({ etat: a.etat(), attente }));
  // pendant ce temps b écrit et le serveur reçoit
  const ob = /** @type {any} */ (b.inserer(7, ' secret'));
  serveur.appliquer(ob, { strict: true });
  // a revient (page rechargée) : il relit son état gardé, reçoit ce qu'il a manqué, puis envoie son attente
  const a2 = Doc.depuisEtat('aaaaaa', garde.etat);
  a2.appliquer(ob);
  for (const op of garde.attente) serveur.appliquer(op, { strict: true });
  b.appliquer(garde.attente[0]); b.appliquer(garde.attente[1]);
  assert.equal(serveur.texte(), '# Journal secret de bord : jour 1');
  assert.equal(a2.texte(), serveur.texte());
  assert.equal(b.texte(), serveur.texte());
  // renvoyer la même attente une seconde fois (réponse perdue) ne change rien
  for (const op of garde.attente) serveur.appliquer(op, { strict: true });
  assert.equal(serveur.texte(), '# Journal secret de bord : jour 1');
});

test('vers() : le texte suit une écriture venue d\'ailleurs par le plus petit remplacement', () => {
  const d = Doc.depuisTexte('srvsrv', 'Ligne 1\nLigne 2\nLigne 3');
  const ops = d.vers('Ligne 1\nLigne deux\nLigne 3');
  assert.equal(d.texte(), 'Ligne 1\nLigne deux\nLigne 3');
  assert.equal(ops.length, 2);
  assert.deepEqual(d.vers(d.texte()), []);
});

test('difference() ne coupe jamais un emoji (paire de substitution)', () => {
  const a = 'x😀y', b = 'x😃y';
  const d = /** @type {any} */ (difference(a, b));
  assert.equal(d.debut, 1);
  assert.equal(a.slice(0, d.debut) + d.texte + a.slice(d.fin), b);
  assert.ok(!/[\udc00-\udfff]/.test(b[d.debut]));
  for (const [x, y] of [['', 'abc'], ['abc', ''], ['aXa', 'aa'], ['😀😀', '😀😁😀'], ['abc', 'abc']]) {
    const r = difference(x, y);
    if (!r) { assert.equal(x, y); continue; }
    assert.equal(x.slice(0, r.debut) + r.texte + x.slice(r.fin), y);
  }
});

test('compacter() : la frappe caractère par caractère devient une seule insertion, au même effet', () => {
  const a = Doc.depuisTexte('aaaaaa', '');
  const ops = [];
  for (const ch of 'dragon') ops.push(a.inserer(a.texte().length, ch));
  ops.push(a.effacer(0, 1), a.effacer(0, 1));
  const c = compacter(/** @type {any} */ (ops));
  assert.equal(c.length, 2);
  const b = new Doc('bbbbbb');
  for (const op of c) b.appliquer(op);
  assert.equal(b.texte(), 'agon');
});

test('opValide() : formes refusées, site imposé, tailles bornées', () => {
  assert.deepEqual(opValide({ i: [3, 'abcdef'], a: 0, t: 'x', extra: 1 }), { i: [3, 'abcdef'], a: 0, t: 'x' });
  for (const bad of [null, [], {}, { i: [0, 'abcdef'], a: 0, t: 'x' }, { i: [1, 'abcdef'], a: 0, t: '' }, { i: [1.5, 'abcdef'], a: 0, t: 'x' }, { d: [] }, { d: [[1, 'abcdef', 0]] }, { d: 'x' }, { i: [1, 'abcdef'], a: [1], t: 'x' }]) {
    assert.throws(() => opValide(bad), undefined, JSON.stringify(bad));
  }
  assert.throws(() => opValide({ i: [1, 'abcdef'], a: 0, t: 'x' }, { site: 'zzzzzz' }), /site étranger/);
  assert.throws(() => opValide({ i: [1, 'abcdef'], a: 0, t: 'x'.repeat(200001) }));
  assert.match(nouveauSite(), /^[a-z0-9]{10}$/);
});

test('pierres tombales : l’état ne porte jamais le texte effacé ; relu, il fusionne ; ma copie reprend mon texte pour annuler', () => {
  const a = Doc.depuisTexte('aaaaaa', 'Plan : ');
  const ins = /** @type {any} */ (a.inserer(7, 'le traître est le maire'));
  const del = /** @type {any} */ (a.effacer(7, 23));
  a.inserer(7, 'rien');
  const etat = a.etat();
  assert.ok(!JSON.stringify(etat).includes('traître'), JSON.stringify(etat));
  assert.ok(etat.runs.some((r) => r[3] === 1 && r[2] === 23), 'tombes comptées, sans texte');
  assert.ok(JSON.stringify(a.etat({ complet: true })).includes('traître'), 'complet (tests) : gardé');
  // une copie relue converge (les tombes servent d'accroche à une insertion concurrente)
  const b = Doc.depuisEtat('bbbbbb', etat);
  assert.equal(b.texte(), 'Plan : rien');
  // insertion concurrente accrochée au milieu du texte effacé
  const op = /** @type {any} */ ({ i: [100, 'cccccc'], a: [ins.i[0] + 5, 'aaaaaa'], t: '!' });
  a.appliquer(op); b.appliquer(op);
  assert.equal(b.texte(), a.texte());
  // défaire l'effacement sur une copie qui n'a jamais vu le texte : rien n'est inventé
  assert.deepEqual(b.defaire([del]), []);
  assert.equal(b.texte(), a.texte());
  // ma copie relue du serveur reprend le texte de mes tombes : annuler remet ce que j'avais effacé
  const a2 = Doc.depuisEtat('aaaaaa', a.etat());
  assert.equal(a2.recopierTombes(a), 23);
  a2.defaire([del]);
  const temoin = Doc.depuisEtat('aaaaaa', a.etat({ complet: true }));
  temoin.defaire([del]);
  assert.equal(a2.texte(), temoin.texte(), 'même texte qu’une copie qui a tout gardé');
  assert.equal(a2.texte(), 'Plan : rienle tra!ître est le maire');
  // état illisible : nombre de tombes faux
  assert.throws(() => Doc.depuisEtat('dddddd', { v: 1, clock: 3, runs: [['0', 1, -2, 1]] }));
  assert.throws(() => Doc.depuisEtat('dddddd', { v: 1, clock: 3, runs: [['0', 1, 2]] }));
});

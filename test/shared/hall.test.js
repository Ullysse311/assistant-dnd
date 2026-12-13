// 4.0.2 (accueil-campagnes) : logique pure de l'accueil des campagnes (shared/hall.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { choisirCarte, sondageOuvert, trier, moment, initialesCampagne, teinteCampagne, ligneDuJour } from '../../shared/hall.js';
import { choisirCarte as choisirCarteSoir } from '../../web/src/views/_soir-heros-logic.js';

const carte = (id, level, o = {}) => ({ id, visibility: 'group', updatedAt: o.at || '2026-12-01T00:00:00Z', data: { level, grid: { kind: 'hex', cols: 2, rows: 1, cells: o.cells || 'pf' }, ...(o.image ? { image: 'x' } : {}) }, ...o.e });

test('choisirCarte : région avant monde, la plus récente, jamais une image ni un donjon ni une carte non publiée ; même règle que « Ce soir »', () => {
  const l = [
    carte('w1', 'world', { at: '2026-12-09T00:00:00Z' }),
    carte('r1', 'region', { at: '2026-12-01T00:00:00Z' }),
    carte('r2', 'region', { at: '2026-12-05T00:00:00Z' }),
    carte('r3', 'region', { at: '2026-12-08T00:00:00Z', image: true }),
    carte('r4', 'region', { at: '2026-12-08T00:00:00Z', e: { visibility: 'gm' } }),
    carte('r5', 'region', { at: '2026-12-08T00:00:00Z', cells: '..' }),
    carte('d1', 'dungeon', { at: '2026-12-10T00:00:00Z' }),
  ];
  assert.equal(choisirCarte(l).id, 'r2');
  assert.equal(choisirCarte(l.filter((x) => x.id[0] !== 'r')).id, 'w1');
  assert.equal(choisirCarte([]), null);
  assert.equal(choisirCarte(null), null);
  assert.equal(choisirCarteSoir, choisirCarte, 'une seule règle pour les deux accueils');
});

test('sondageOuvert : publié, aucun créneau retenu, au moins un créneau à venir ; le plus proche', () => {
  const cal = (id, dates, o = {}) => ({ id, title: `T ${id}`, visibility: o.vis || 'group', data: { slots: dates.map((date) => ({ date, time: '' })), chosen: o.chosen ?? null } });
  const today = '2026-12-13';
  assert.equal(sondageOuvert([cal('a', ['2026-12-01'])], today), null, 'tout est passé');
  assert.equal(sondageOuvert([cal('a', ['2026-12-20'], { chosen: 0 })], today), null, 'créneau déjà retenu');
  assert.equal(sondageOuvert([cal('a', ['2026-12-20'], { vis: 'private' })], today), null, 'pas publié');
  assert.deepEqual(sondageOuvert([cal('a', ['2026-12-01', '2026-12-20', '2026-12-13']), cal('b', ['2026-12-15'])], today), { id: 'a', title: 'T a', slots: 2, first: '2026-12-13' });
  assert.equal(sondageOuvert([cal('a', ['2026-12-20']), cal('b', ['2026-12-15', 'pas une date'])], today).id, 'b');
});

test('trier : session en cours, puis prochaine session, puis activité récente, puis le nom', () => {
  const l = [
    { id: 'a', name: 'Ancienne', activite: '2026-12-01T10:00:00Z' },
    { id: 'b', name: 'Bientôt', prochaine: { at: '2026-12-20T19:00:00Z' } },
    { id: 'c', name: 'Ce soir', prochaine: { at: '2026-12-13T19:00:00Z' } },
    { id: 'd', name: 'Direct', enCours: { id: 's' }, activite: '2026-11-01T00:00:00Z' },
    { id: 'e', name: 'Récente', activite: '2026-12-12T10:00:00Z' },
    { id: 'f', name: 'Aucune' },
  ];
  assert.deepEqual(trier(l).map((x) => x.id), ['d', 'c', 'b', 'e', 'a', 'f']);
  assert.deepEqual(trier(null), []);
});

test('moment : Bonsoir de 18 h à 5 h, Bonjour sinon', () => {
  assert.deepEqual([0, 4, 5, 12, 17, 18, 23].map(moment), ['soir', 'soir', 'jour', 'jour', 'jour', 'soir', 'soir']);
});

test('initialesCampagne et teinteCampagne : stables, sans petits mots', () => {
  assert.equal(initialesCampagne('Mages de Toulouse'), 'MT');
  assert.equal(initialesCampagne('Les caves de Château-Suif'), 'CS');
  assert.equal(initialesCampagne('The Lost Mine of Phandelver'), 'LP');
  assert.equal(initialesCampagne('Ébène'), 'É');
  assert.equal(initialesCampagne('  '), '');
  assert.equal(initialesCampagne('L’Œil du dragon'), 'ŒD');
  assert.equal(initialesCampagne('1001 nuits'), '1N');
  const t = teinteCampagne('abc');
  assert.ok(t >= 1 && t <= 8);
  assert.equal(teinteCampagne('abc'), t);
  assert.ok(new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'].map(teinteCampagne)).size > 3, 'des campagnes différentes ont des teintes variées');
});

test('ligneDuJour : session en cours, sinon session aujourd’hui ou demain (date de la campagne), sinon rien', () => {
  const today = '2026-12-13';
  assert.equal(ligneDuJour([]), null);
  assert.equal(ligneDuJour([{ id: 'a', name: 'A', today, prochaine: { date: '2026-12-20', time: '20:00', at: '2026-12-20T19:00:00Z' } }]), null);
  assert.deepEqual(ligneDuJour([{ id: 'a', name: 'A', today, prochaine: { date: '2026-12-14', time: null, at: '2026-12-13T23:00:00Z' } }]), { cle: 'tomorrow', id: 'a', name: 'A', time: null });
  assert.deepEqual(ligneDuJour([
    { id: 'a', name: 'A', today, prochaine: { date: '2026-12-14', time: '20:00', at: '2026-12-14T19:00:00Z' } },
    { id: 'b', name: 'B', today, prochaine: { date: '2026-12-13', time: '21:00', at: '2026-12-13T20:00:00Z' } },
  ]), { cle: 'today', id: 'b', name: 'B', time: '21:00' });
  assert.deepEqual(ligneDuJour([{ id: 'a', name: 'A', today, prochaine: { date: today, time: '21:00', at: '2026-12-13T20:00:00Z' } }, { id: 'c', name: 'C', enCours: { id: 's' } }]), { cle: 'live', id: 'c', name: 'C' });
});

// 3.0 (lot 3, chantier gestes-panneaux : UX17 panneau latéral et seconde fenêtre) : état du panneau (préférence nettoyée,
// onglets, largeur), adresses et cibles de lien, messages entre fenêtres (forme, écho, adresse suivie).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PANNEAU, typeDe, cible, cleOnglet, adresseDe, cibleDeLien, cleanPanneau, ajouterOnglet, fermerOnglet, ongletsDe, largeurPour,
  messageValide, message, adresseSuivie, CANAL,
} from '../../shared/panneau.js';

const CID = 'camp00000001';
const AUTRE = 'camp00000002';

test('cibles : types, alias, identifiants', () => {
  assert.equal(typeDe('npc'), 'entry');
  assert.equal(typeDe('fiche'), 'character');
  assert.equal(typeDe('regles'), 'rule');
  assert.equal(typeDe('script'), null);
  assert.deepEqual(cible({ type: 'npc', id: 'abc123' }), { type: 'entry', id: 'abc123' });
  assert.deepEqual(cible({ type: 'rule', kind: 'sort', id: 'fireball' }), { type: 'rule', id: 'sort:fireball' });
  assert.deepEqual(cible({ type: 'rule', id: 'etat:grappled' }), { type: 'rule', id: 'etat:grappled' });
  assert.equal(cible({ type: 'rule', id: 'fireball' }), null, 'règle sans genre');
  assert.equal(cible({ type: 'entry', id: '../x' }), null);
  assert.equal(cible({ type: 'entry', id: '' }), null);
  assert.equal(cible(null), null);
  assert.equal(cleOnglet({ cid: CID, type: 'entry', id: 'e1' }), `${CID}/entry/e1`);
});

test('adresses et liens : aller-retour', () => {
  assert.equal(adresseDe({ type: 'entry', id: 'e1' }, CID), `#/c/${CID}/wiki/e1`);
  assert.equal(adresseDe({ type: 'character', id: 'p1' }, CID), `#/c/${CID}/fiche/p1`);
  assert.equal(adresseDe({ type: 'rule', id: 'sort:fireball' }, CID), `#/c/${CID}/regles/sort/fireball`);
  assert.equal(adresseDe({ type: 'entry', id: 'e1' }, 'x/y'), null);
  for (const c of [{ type: 'entry', id: 'e1' }, { type: 'character', id: 'p1' }, { type: 'rule', id: 'monstre:goblin' }]) {
    assert.deepEqual(cibleDeLien(adresseDe(c, CID)), { cid: CID, ...c });
  }
  assert.deepEqual(cibleDeLien(`/?mock=1#/c/${CID}/wiki/e9?tab=notes`), { cid: CID, type: 'entry', id: 'e9' });
  assert.equal(cibleDeLien(`#/c/${CID}/wiki`), null, 'la liste du wiki ne s’ouvre pas à côté');
  assert.equal(cibleDeLien(`#/c/${CID}/regles/sort`), null);
  assert.equal(cibleDeLien(`#/c/${CID}/combat`), null);
  assert.equal(cibleDeLien('#/compte'), null);
  assert.equal(cibleDeLien('https://exemple.org/'), null);
});

test('état du panneau : nettoyé, borné, jamais d’erreur', () => {
  assert.deepEqual(cleanPanneau(undefined), { ouvert: false, largeur: PANNEAU.largeur, actif: null, onglets: [] });
  assert.deepEqual(cleanPanneau('x'), cleanPanneau(null));
  assert.equal(cleanPanneau({ ouvert: true, onglets: [] }).ouvert, false, 'ouvert sans onglet : fermé');
  assert.equal(cleanPanneau({ largeur: 10 }).largeur, PANNEAU.largeurMin);
  assert.equal(cleanPanneau({ largeur: 5000 }).largeur, PANNEAU.largeurMax);
  const onglets = Array.from({ length: 12 }, (_, i) => ({ cid: CID, type: 'entry', id: `e${i}`, extra: '<script>' }));
  const p = cleanPanneau({ ouvert: true, onglets, actif: `${CID}/entry/e0` });
  assert.equal(p.onglets.length, PANNEAU.onglets);
  assert.equal(p.onglets[0].id, 'e4', 'les plus récents gardés');
  assert.ok(!('extra' in p.onglets[0]));
  assert.equal(p.actif, `${CID}/entry/e11`, 'actif disparu : le dernier');
});

test('onglets : ajouter, remettre en avant, fermer, par campagne', () => {
  let p = ajouterOnglet(null, CID, { type: 'rule', kind: 'sort', id: 'fireball' });
  assert.equal(p.ouvert, true);
  assert.equal(p.actif, `${CID}/rule/sort:fireball`);
  p = ajouterOnglet(p, CID, { type: 'npc', id: 'e1' });
  p = ajouterOnglet(p, AUTRE, { type: 'entry', id: 'x1' });
  assert.equal(p.onglets.length, 3);
  // la même cible : remise à la fin, pas de doublon
  p = ajouterOnglet(p, CID, { type: 'rule', id: 'sort:fireball' });
  assert.equal(p.onglets.length, 3);
  assert.equal(p.onglets.at(-1).id, 'sort:fireball');
  const vue = ongletsDe(p, CID);
  assert.deepEqual(vue.list.map((o) => o.id), ['e1', 'sort:fireball'], 'seuls les onglets de la campagne affichée');
  assert.equal(vue.actif.id, 'sort:fireball');
  assert.equal(ongletsDe(p, AUTRE).actif.id, 'x1', 'actif d’une autre campagne : le dernier de celle-ci');
  // fermer l'actif : le voisin de la même campagne
  p = fermerOnglet(p, `${CID}/rule/sort:fireball`);
  assert.equal(p.actif, `${CID}/entry/e1`);
  assert.equal(p.ouvert, true);
  p = fermerOnglet(p, `${CID}/entry/e1`);
  assert.equal(p.ouvert, false, 'plus d’onglet dans cette campagne : panneau fermé');
  assert.equal(p.onglets.length, 1, 'les onglets de l’autre campagne restent');
  assert.deepEqual(fermerOnglet(p, 'inconnu'), p);
  assert.deepEqual(ajouterOnglet(p, CID, { type: 'bad', id: 'x' }), cleanPanneau(p), 'cible invalide : rien ne change');
});

test('largeur : bornée par l’écran', () => {
  assert.equal(largeurPour(460, 1366), 460);
  assert.equal(largeurPour(900, 1366), 751, '55 % de l’écran au plus');
  assert.equal(largeurPour(900, 1920), 900);
  assert.equal(largeurPour(100, 1366), PANNEAU.largeurMin);
  assert.equal(largeurPour(500, 600), PANNEAU.largeurMin, 'écran étroit : le minimum');
  assert.equal(largeurPour('n', 1366), PANNEAU.largeur);
});

test('messages entre fenêtres : forme fixe, pas d’écho, rien de mal formé', () => {
  assert.equal(CANAL, 'gdg');
  const m = message('tabA', 'campagne', { cid: CID });
  assert.deepEqual(m, { v: 1, de: 'tabA', t: 'campagne', cid: CID });
  assert.deepEqual(messageValide(m, 'tabB'), { t: 'campagne', de: 'tabA', cid: CID });
  assert.equal(messageValide(m, 'tabA'), null, 'son propre message : ignoré (pas d’écho)');
  assert.equal(messageValide({ ...m, v: 2 }, 'tabB'), null);
  assert.equal(messageValide({ ...m, t: 'ecrire' }, 'tabB'), null, 'genre inconnu');
  assert.equal(messageValide({ ...m, cid: '../x' }, 'tabB'), null);
  assert.equal(messageValide({ v: 1, de: 'a b', t: 'prefs' }, 'tabB'), null);
  assert.deepEqual(messageValide(message('tabA', 'prefs', { at: 12 }), 'tabB'), { t: 'prefs', de: 'tabA', at: 12 });
  const sel = messageValide(message('tabA', 'selection', { sel: 'combattant:c1', cid: CID }), 'tabB');
  assert.deepEqual(sel, { t: 'selection', de: 'tabA', sel: 'combattant:c1', cid: CID });
  assert.deepEqual(messageValide(message('tabA', 'selection', { sel: null }), 'tabB'), { t: 'selection', de: 'tabA', sel: null });
  assert.equal(messageValide(message('tabA', 'selection', { sel: 'x"><img>' }), 'tabB'), null);
  assert.equal(messageValide('texte', 'tabB'), null);
  assert.equal(messageValide([1], 'tabB'), null);
});

test('adresse suivie quand une autre fenêtre change de campagne', () => {
  assert.equal(adresseSuivie({ name: 'campaign', cid: CID, view: 'wiki', id: 'e1' }, AUTRE), `#/c/${AUTRE}/wiki`, 'même écran, sans l’entrée');
  assert.equal(adresseSuivie({ name: 'campaign', cid: CID, view: 'dashboard' }, AUTRE), `#/c/${AUTRE}`);
  assert.equal(adresseSuivie({ name: 'campaign', cid: CID, view: 'wiki' }, CID), null, 'déjà dans cette campagne');
  assert.equal(adresseSuivie({ name: 'account' }, AUTRE), null, 'hors campagne : on reste');
  assert.equal(adresseSuivie({ name: 'campaign', cid: CID }, 'x/y'), null);
});

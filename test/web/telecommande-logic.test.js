/* Télécommande du conteur (après la 4.3.1) : logique pure de l'interface (web/src/views/_telecommande-logic.js) :
   lignes du journal, fins, recherche d'une fiche à montrer, formulaire de jet, compte du jet annoncé ; et parité des
   textes (web/src/i18n/parts/telecommande.js). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { finTexte, ligneJournal, filtrerMontrables, corpsJet, compteJet, journalHtml } from '../../web/src/views/_telecommande-logic.js';
import { TLC_FINS, TLC_JOURNAL } from '../../shared/telecommande.js';
import textes from '../../web/src/i18n/parts/telecommande.js';

const nom = (term) => term.fr;

test('journal : une clé de texte pour chaque geste et chaque fin, rien pour une ligne inconnue', () => {
  for (const action of TLC_JOURNAL) {
    const l = action === 'creee' ? { action, par: 'Julie' } : { action, term: { fr: 'Perception', en: 'Perception' }, titre: 'Le col', raison: 'session' };
    const x = ligneJournal(l, nom);
    assert.ok(x, action);
    assert.ok(textes.fr[x.key] && textes.en[x.key], `${action} → ${x.key}`);
  }
  assert.equal(ligneJournal({ action: 'piratage' }, nom), null);
  assert.equal(ligneJournal(null, nom), null);
  assert.equal(ligneJournal({ action: 'creee' }, nom), null, 'création sans nom : rien à dire');
  assert.deepEqual(ligneJournal({ action: 'jet', term: { fr: 'Perception' }, dc: 14 }, nom), { key: 'tlc.j.jetDc', p: { check: 'Perception', dc: 14 }, icon: 'dice' });
  assert.deepEqual(ligneJournal({ action: 'jet', term: { fr: 'Discrétion' } }, nom).p, { check: 'Discrétion' });
  assert.equal(ligneJournal({ action: 'noir', on: false }, nom).key, 'tlc.j.noirOff');
  assert.equal(ligneJournal({ action: 'noir', on: true }, nom).key, 'tlc.j.noirOn');
});

test('fins : chaque raison a son texte ; coupée par un organisateur nommé ou non', () => {
  for (const r of TLC_FINS) { const f = finTexte(r, 'Julie'); assert.ok(textes.fr[f.key] && textes.en[f.key], r); }
  assert.deepEqual(finTexte('coupee', 'Julie'), { key: 'tlc.fin.coupee', p: { par: 'Julie' } });
  assert.equal(finTexte('coupee').key, 'tlc.fin.coupeeAnon');
  assert.equal(finTexte('nimporte').key, 'tlc.fin.autre');
  assert.equal(finTexte(null).key, 'tlc.fin.autre');
});

test('recherche d’une fiche : chaque mot, sans accents ni majuscules, ordre gardé', () => {
  const items = [{ id: 'a', type: 'map', title: 'Carte du col d’Ostencroc' }, { id: 'b', type: 'npc', title: 'Élise la forgeronne' }, { id: 'c', type: 'place', title: 'Le Col venteux' }];
  assert.deepEqual(filtrerMontrables(items, '').map((x) => x.id), ['a', 'b', 'c']);
  assert.deepEqual(filtrerMontrables(items, 'COL').map((x) => x.id), ['a', 'c']);
  assert.deepEqual(filtrerMontrables(items, 'elise').map((x) => x.id), ['b']);
  assert.deepEqual(filtrerMontrables(items, 'col carte').map((x) => x.id), ['a']);
  assert.deepEqual(filtrerMontrables(items, 'dragon'), []);
  assert.deepEqual(filtrerMontrables(null, 'x'), []);
});

test('formulaire de jet : jet connu, DD borné, cible et mode', () => {
  assert.deepEqual(corpsJet({ check: 'skill:perception', dc: '', cible: 'tous', mode: 'normal' }), { action: 'jet', check: { type: 'skill', id: 'perception' }, cible: 'tous' });
  assert.deepEqual(corpsJet({ check: 'save:dex', dc: '14', cible: 'abcdefabcdef', mode: 'adv' }), { action: 'jet', check: { type: 'save', id: 'dex' }, cible: 'abcdefabcdef', dc: 14, mode: 'adv' });
  assert.equal(corpsJet({ check: 'skill:nage' }).erreur.key, 'tlc.r.check');
  for (const dc of ['0', '41', '12.5', 'abc']) assert.equal(corpsJet({ check: 'skill:stealth', dc }).erreur.key, 'tlc.r.badDc', dc);
  assert.equal(corpsJet({ check: 'ability:str', mode: 'triche' }).mode, undefined);
});

test('compte du jet annoncé : réussites avec un DD, sinon lancés ; jamais plus que le total', () => {
  assert.deepEqual(compteJet({ asked: 5, answered: 4, dc: 12, success: 3 }), { key: 'tjc.tv.success', p: { n: 3, total: 5 } });
  assert.deepEqual(compteJet({ asked: 5, answered: 4, dc: null, success: null }), { key: 'tjc.tv.rolled', p: { n: 4, total: 5 } });
  assert.deepEqual(compteJet({ asked: 2, answered: 9 }), { key: 'tjc.tv.rolled', p: { n: 2, total: 2 } });
  assert.deepEqual(compteJet(null), { key: 'tjc.tv.rolled', p: { n: 0, total: 0 } });
});

test('journal en HTML : texte échappé, lignes inconnues ignorées, liste vide expliquée', () => {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const ctx = {
    t: (k, p = {}) => String(textes.fr[k] || k).replace(/\{(\w+)\}/g, (_, x) => p[x] ?? ''), esc, icon: (n) => `<i data-ic="${n}"></i>`,
    termText: (en, fr) => fr, fmtDate: () => '20:31', th: (k) => esc(textes.fr[k] || k),
  };
  const html = journalHtml(ctx, [{ action: 'montrer', titre: '<script>x</script>', at: 'x' }, { action: 'inconnue', at: 'x' }, { action: 'jet', term: { en: 'Perception', fr: 'Perception' }, at: 'x' }]);
  assert.ok(html.includes('&lt;script&gt;'), 'titre échappé');
  assert.ok(!html.includes('<script>'));
  assert.equal((html.match(/<li>/g) || []).length, 2);
  assert.ok(html.includes('Jet annoncé : Perception'));
  assert.ok(journalHtml(ctx, []).includes(textes.fr['tlc.journalNone']));
});

test('textes : mêmes clés en français et en anglais, aucune vide, mêmes paramètres', () => {
  assert.deepEqual(Object.keys(textes.fr).sort(), Object.keys(textes.en).sort());
  for (const k of Object.keys(textes.fr)) {
    assert.ok(textes.fr[k] && textes.en[k], k);
    const params = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
    assert.equal(params(textes.fr[k]), params(textes.en[k]), k);
  }
});

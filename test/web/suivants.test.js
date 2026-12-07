// 2.9 (M12) Suivants et mercenaires : logique pure du client (avis « follower », compte rendu d'expédition, place de
// l'écran dans l'espace Compagnie, partage du butin avec les parts des suivants), sans navigateur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { notifText, notifTarget } from '../../web/src/views/_soiree-logic.js';
import { reportDraft } from '../../web/src/views/_marches-logic.js';
import { visibleSpaces } from '../../web/src/core/spaces.js';
import { lazyMeta } from '../../scripts/paquets.mjs';
import { split } from '../../shared/loot.js';
import fl from '../../web/src/i18n/parts/suivants.js';
import marches from '../../web/src/i18n/parts/marches.js';

const tr = (dict) => (k, vars = {}) => {
  let v = dict[k];
  assert.ok(v !== undefined, `clé manquante : ${k}`);
  if (typeof v === 'object') v = Number(vars.n) === 1 ? v.one : v.other;
  return String(v).replace(/\{(\w+)\}/g, (_, n) => String(vars[n] ?? ''));
};
const fr = tr({ ...marches.fr, ...fl.fr });
const en = tr({ ...marches.en, ...fl.en });
const n = (payload) => ({ kind: 'follower', payload });

test('avis « follower » : paiement demandé, payé, refusé, suivant confié (FR et EN) ; destination : écran Suivants', () => {
  const amount = { fr: '6 pa', en: '6 sp' };
  assert.deepEqual(notifText(n({ action: 'pay', name: 'Porteur', amount, char: 'Tobin' }), fr), { title: 'Salaire à payer : Porteur · 6 pa', body: 'De la bourse de Tobin : accepte ou refuse dans l’écran Suivants.' });
  assert.deepEqual(notifText(n({ action: 'pay', name: 'Porter', amount, char: 'Tobin' }), en), { title: 'Wages to pay: Porter · 6 sp', body: 'From Tobin’s purse: accept or decline on the Hirelings screen.' });
  assert.equal(notifText(n({ action: 'paid', by: 'Léa', name: 'Garde', amount }), fr).title, 'Léa a payé Garde : 6 pa');
  assert.equal(notifText(n({ action: 'refused', by: 'Lea', name: 'Guard', amount }), en).title, 'Lea declined to pay Guard');
  assert.deepEqual(notifText(n({ action: 'entrusted', by: 'Noah', name: 'Garde' }), fr), { title: 'Tu contrôles Garde', body: 'Confié par Noah : au combat et sur le plateau.' });
  assert.equal(notifText(n({ action: '???', name: 'X', amount }), fr).title, 'Salaire à payer : X · 6 pa', 'action inconnue : la demande de paiement');
  assert.deepEqual(notifTarget(n({ action: 'pay' })), { view: 'suivants', id: null });
});

test('compte rendu : section « Suivants » (rôle, sort ; morts et départs notés), absente sans suivant', () => {
  const material = {
    expedition: { id: 'e1', title: 'La tour', party: [] }, feed: [],
    followers: [
      { id: 'f1', name: 'Porteur', role: 'porter', status: 'ended', endReason: 'contract' },
      { id: 'f2', name: 'Garde', role: 'guard', status: 'dead', endReason: 'died' },
      { id: 'f3', name: 'Porte-torche', role: 'torch', status: 'left', endReason: 'fled' },
    ],
  };
  const sf = marches.fr['marches.rep.sep'], se = marches.en['marches.rep.sep'];
  const body = reportDraft(material, { t: fr }).body;
  assert.ok(body.includes(`## Suivants\n- Porteur : Porteur${sf}Contrat terminé\n- Garde : Garde${sf}Mort\n- Porte-torche : Porte-torche${sf}en fuite`), body);
  const bodyEn = reportDraft(material, { t: en }).body;
  assert.ok(bodyEn.includes(`## Followers\n- Porteur: Porter${se}Contract over\n- Garde: Guard${se}Dead\n- Porte-torche: Torchbearer${se}fled`), bodyEn);
  assert.doesNotMatch(reportDraft({ ...material, followers: [] }, { t: fr }).body, /## Suivants/);
});

test('écran Suivants : chargé à la demande, dans l’espace Compagnie après Butin ; retiré quand le module est éteint', () => {
  const src = fs.readFileSync(new URL('../../web/src/views/suivants.js', import.meta.url), 'utf8');
  const { meta } = lazyMeta(src, 'suivants.js');
  assert.equal(meta.id, 'suivants');
  assert.equal(meta.space, 'compagnie');
  const V = (id, o = {}) => ({ id, scope: 'campaign', nav: true, ...o });
  const views = ['wiki', 'activite', 'quetes', 'chronologie', 'butin', 'rumeurs'].map((id) => V(id)).concat([meta]);
  const tabs = (s) => s.find((x) => x.id === 'compagnie').tabs.map((tab) => tab.id);
  const on = tabs(visibleSpaces({ views, role: 'player', prefs: {} }));
  assert.equal(on[on.indexOf('butin') + 1], 'suivants');
  assert.ok(tabs(visibleSpaces({ views, role: 'guest', prefs: {} })).includes('suivants'), 'un MJ invité d’une sortie y engage');
  assert.ok(!tabs(visibleSpaces({ views, role: 'gm', prefs: {}, off: ['suivants'] })).includes('suivants'));
});

test('butin : les parts notées des suivants sortent avant celles des personnages (le partage du client les lit)', () => {
  const loot = { coins: { gp: 100 }, items: [], followers: [{ id: 'f1', name: 'Garde', kind: 'parts', parts: 1 }, { id: 'f2', name: 'Porteur', kind: 'fixed', cp: 500 }] };
  const sp = split(loot, ['a', 'b'], { tithe: 0.1 });
  // 10 000 pc − dîme 1 000 − fixe 500 = 8 500, en 3 parts (2 personnages + 1 garde) de 2 833
  assert.equal(sp.shareCp, 2833);
  assert.deepEqual(sp.followers, [{ id: 'f2', name: 'Porteur', cp: 500 }, { id: 'f1', name: 'Garde', cp: 2833 }]);
  assert.equal(sp.titheCp + sp.shareCp * 2 + 500 + 2833, 10000, 'rien ne se perd (le reliquat va à la guilde)');
});

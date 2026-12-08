// 3.1 (lot 5, chantier fiche-sac-sorts, JO1) : sac visuel. « Si tu équipes ceci » calculé par le moteur, jauge de poids
// selon la version de règles, révélation d'un objet identifié (une fois, par appareil), grille sans fuite d'un objet
// non identifié. Logique pure, sans navigateur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../shared/rules/index.js';
import { siEquipe, candidats, jaugePoids, revelations, vueSac, retenirVue, inconnu, emplacementsVisibles } from '../../web/src/views/_sac-logic.js';
import { grilleHtml, iconeObjet, CATS_ICONES } from '../../web/src/views/_sac-grille.js';

const memoire = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
function fiche() {
  let s = R.newSheet({ name: 'T', class: 'fighter', level: 3, abilities: { str: 15, dex: 14 } });
  for (const a of [
    { id: 'cuir', name: 'Armure de cuir', nameEn: 'Leather Armor', cat: 'armor' },
    { id: 'bo', name: 'Bouclier', nameEn: 'Shield', cat: 'armor' },
    { id: 'b1', name: 'Bottes elfiques', nameEn: 'Boots of Elvenkind', cat: 'magic', rarity: 'uncommon' },
    { id: 'b2', name: 'Bottes de vitesse', nameEn: 'Boots of Speed', cat: 'magic', rarity: 'rare' },
    { id: 'corde', name: 'Corde de chanvre', cat: 'gear', weight: 10 },
  ]) s = R.apply(s, 'itemAdd', a).sheet;
  return s;
}

test('« si tu équipes ceci » : le moteur applique le geste sur une copie et relit la CA', () => {
  let s = fiche();
  const ac0 = R.derive(s).ac;
  const r = siEquipe(s, 'bo', 'off');
  assert.equal(r.delta, 2, '+2 CA avec le bouclier');
  assert.equal(r.apres, ac0 + 2);
  assert.equal(r.erreur, '');
  assert.equal(s.inventory.find((x) => x.id === 'bo').equipped, undefined, 'la fiche n’est pas touchée');
  assert.equal(siEquipe(s, 'cuir').delta, R.derive(R.apply(s, 'itemEquip', { id: 'cuir' }).sheet).ac - ac0);
  s = R.apply(s, 'itemEquip', { id: 'b1' }).sheet;
  const b = siEquipe(s, 'b2', 'feet');
  assert.deepEqual(b.retires.map((x) => x.id), ['b1'], 'annonce ce qui serait retiré');
  assert.equal(b.delta, 0);
  assert.match(siEquipe(s, 'cuir', 'head').erreur, /ne se porte pas/, 'refus du moteur');
  assert.equal(siEquipe(s, 'absent').erreur, 'not-found');
  assert.deepEqual(candidats(s.inventory, 'feet').map((x) => x.id), ['b2'], 'les bottes déjà aux pieds ne sont pas proposées');
  assert.deepEqual(candidats(s.inventory, 'off').map((x) => x.id), ['bo']);
  assert.deepEqual(candidats([...s.inventory, { id: 'u', name: 'Objet inconnu', qty: 1, cat: 'magic', unidentified: true }], 'other').map((x) => x.id).includes('u'), false, 'un objet inconnu ne se propose pas');
  // un objet inconnu qui se voit arme ou armure (profil de base posé par le MJ, chantier journal-fiche) se porte
  const ue = { id: 'ue', name: 'Objet inconnu', qty: 1, cat: 'weapon', unidentified: true, unknownId: 'k1', weapon: { srd: 'longsword', die: '1d8', props: ['versatile'] } };
  const ub = { id: 'ub', name: 'Objet inconnu', qty: 1, cat: 'armor', unidentified: true, unknownId: 'k2', armor: { srd: 'shield', type: 'shield' } };
  assert.deepEqual(emplacementsVisibles(ue), ['main', 'off']);
  assert.deepEqual(emplacementsVisibles(ub), ['off']);
  assert.deepEqual(emplacementsVisibles({ id: 'ua', name: 'Objet inconnu', nameEn: 'Ring', qty: 1, cat: 'magic', unidentified: true }), [], 'son nom ne dit rien de l’emplacement');
  assert.deepEqual(candidats([...s.inventory, ue], 'main').map((x) => x.id).includes('ue'), true, 'une arme inconnue se propose en main');
});

test('jauge de poids : capacité de la version de règles, repères de la variante « encombrement » des règles de 2014', () => {
  const j = jaugePoids({ weight: 60, capacity: 225, drag: 450 }, 'srd52');
  assert.deepEqual([j.pct, j.zone, j.marks.length], [26.7, 'ok', 0]);
  assert.equal(jaugePoids({ weight: 200, capacity: 225 }).zone, 'near');
  assert.equal(jaugePoids({ weight: 300, capacity: 225, drag: 450 }).zone, 'over');
  assert.equal(jaugePoids({ weight: 300, capacity: 225, drag: 450 }).pct, 100);
  assert.equal(jaugePoids({ weight: 500, capacity: 225, drag: 450 }).zone, 'drag');
  const c = jaugePoids({ weight: 80, capacity: 225, drag: 450 }, 'srd51');
  assert.deepEqual(c.marks.map((m) => [m.key, m.at, m.value]), [['enc', 33.3, 75], ['heavy', 66.7, 150]]);
  assert.equal(jaugePoids({ weight: 1, capacity: 0 }), null);
});

test('révélation : un objet vu non identifié puis identifié se révèle une fois, sur cet appareil', () => {
  const st = memoire();
  const avant = [{ id: 'o1', name: 'Objet inconnu', qty: 1, unidentified: true }, { id: 'o2', name: 'Corde', qty: 1 }];
  assert.deepEqual(revelations('c1', avant, st), [], 'rien à révéler au premier passage');
  assert.deepEqual(revelations('c1', avant, st), [], 'toujours inconnu');
  const apres = [{ id: 'o1', name: 'Épée de Valombre', qty: 1, rarity: 'rare' }, { id: 'o2', name: 'Corde', qty: 1 }];
  assert.deepEqual(revelations('c1', apres, st).map((x) => x.name), ['Épée de Valombre']);
  assert.deepEqual(revelations('c1', apres, st), [], 'une seule fois');
  assert.deepEqual(revelations('c2', apres, memoire()), [], 'un autre personnage, un autre appareil : rien');
  assert.equal(inconnu(avant[0]), true); assert.equal(inconnu(apres[0]), false);
  // plusieurs à la fois : le plus précieux d'abord (le grand moment le montre), puis l'ordre du sac
  const st2 = memoire();
  const trois = ['b', 'l', 'u'].map((id) => ({ id, name: 'Objet inconnu', qty: 1, unidentified: true }));
  revelations('c3', trois, st2);
  const vus = revelations('c3', [{ id: 'b', name: 'Bouclier', qty: 1 }, { id: 'l', name: 'Cape', qty: 1, rarity: 'legendary' }, { id: 'u', name: 'Bottes', qty: 1, rarity: 'uncommon' }], st2);
  assert.deepEqual(vus.map((x) => x.id), ['l', 'u', 'b']);
});

test('vue du sac retenue sur l’appareil (liste par défaut)', () => {
  const st = memoire();
  assert.equal(vueSac(st), 'liste');
  retenirVue('grille', st); assert.equal(vueSac(st), 'grille');
  retenirVue('n’importe', st); assert.equal(vueSac(st), 'liste');
  assert.equal(vueSac(null), 'liste');
});

test('grille : nom générique et aucune donnée d’un objet non identifié ; icônes dessinées pour chaque catégorie', () => {
  const ctx = { esc: (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), th: (k) => k, t: (k, v) => (v ? `${k}:${JSON.stringify(v)}` : k), icon: (n) => `<i data-ic="${n}"></i>`, termText: (en) => en };
  const inv = [
    { id: 'u1', name: 'Objet inconnu', qty: 1, cat: 'magic', unidentified: true },
    { id: 'e1', name: 'Épée <de> Valombre', qty: 1, cat: 'weapon', rarity: 'rare', weapon: { die: '1d8' }, equipped: true, charges: { value: 2, max: 3 } },
  ];
  const h = grilleHtml(ctx, { id: 'c1' }, inv, { own: true, attuned: new Set(), nom: (it) => it.name, peek: () => ' data-peek="1"', revele: new Set(['e1']) });
  const debut = h.indexOf('data-key="gt-u1"');
  const u = h.slice(debut, h.indexOf('</li>', debut));
  assert.match(u, /data-unidentified="true"/);
  assert.match(u, /fss\.sac\.unknown/);
  assert.ok(!/data-rarity|data-peek|data-fss-drag|fss-equip-on|jf-identify/.test(u), 'ni rareté, ni aperçu, ni glisser, ni équiper (ni « Identifier » sans la projection du serveur)');
  assert.match(h, /Épée &lt;de&gt; Valombre/, 'nom échappé');
  assert.match(h, /data-rarity="rare"/);
  assert.match(h, /data-fss-drag="e1"/);
  assert.match(h, /fss-revele/);
  assert.equal((h.match(/<i class="on">/g) || []).length, 2, 'deux charges sur trois');
  for (const cat of CATS_ICONES) assert.match(iconeObjet(cat), /^<svg class="fss-ic" viewBox="0 0 24 24"/);
});

test('grille : « Identifier » sur un objet inconnu projeté par le serveur (unknownId), au joueur du personnage seulement ; arme inconnue portable', () => {
  const ctx = { esc: (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), th: (k) => k, t: (k) => k, icon: (n) => `<i data-ic="${n}"></i>`, termText: (en) => en };
  const inv = [
    { id: 'u1', name: 'Objet inconnu', qty: 1, cat: 'magic', unidentified: true, unknownId: 'k1', identify: ['study'] },
    { id: 'u2', name: 'Objet inconnu', qty: 1, cat: 'weapon', unidentified: true, unknownId: 'k2', weapon: { srd: 'dagger', die: '1d4', props: ['finesse', 'light', 'thrown'] } },
  ];
  const o = { own: true, attuned: new Set(), nom: (it) => it.name, peek: () => ' data-peek="1"' };
  const h = grilleHtml(ctx, { id: 'c1' }, inv, o);
  const tuile = (html, id) => { const d = html.indexOf(`data-key="gt-${id}"`); return html.slice(d, html.indexOf('</li>', d)); };
  assert.match(tuile(h, 'u1'), /data-a="jf-identify" data-char="c1" data-item="u1"/, 'même action que la frise et le message (journal-fiche)');
  assert.match(tuile(h, 'u1'), /aria-label="fss\.sac\.identifyLong"/);
  assert.ok(!/data-fss-drag|fss-equip-on/.test(tuile(h, 'u1')), 'un objet inconnu sans profil visible ne se porte pas');
  assert.match(tuile(h, 'u2'), /data-fss-drag="u2"/, 'arme inconnue : se glisse sur la silhouette');
  assert.match(tuile(h, 'u2'), /data-a="fss-equip-on"/);
  assert.ok(!/data-peek|data-rarity/.test(tuile(h, 'u2')), 'toujours sans aperçu ni rareté');
  const autre = grilleHtml(ctx, { id: 'c1' }, inv, { ...o, own: false });
  assert.ok(!/jf-identify|fss-equip-on|data-fss-drag/.test(autre), 'un autre membre ne voit aucun geste');
});

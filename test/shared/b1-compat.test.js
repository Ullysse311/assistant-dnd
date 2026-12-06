/* Chantier B1 : compatibilité. Une fiche 1.3.3 se lit et se calcule à l'identique (sauf corrections de règle documentées
   dans le rapport du chantier B1, hors dépôt) ; reprise des sauvegardes « … HQ » (R2) sur les vraies données de Tobin et de
   Mass Baf' (fixtures). Valeurs de référence : moteur 1.3.3 (commit 33c05d9) sur les mêmes fiches. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as R from '../../shared/rules/index.js';

const read = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
const BACKUP = read('../fixtures/tobinhq-backup.json');
const MB = read('./fixtures/massbaf-hq.json');
const tobinBackup = () => R.migrateTobin(BACKUP.docs['tobin/etat'], BACKUP.docs['tobin/fiche'], BACKUP.docs['tobin/inventaire']);
const pick = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.bonus]));

test('Tobin (sauvegarde Tobin HQ) : valeurs dérivées identiques à la 1.3.3 ; seule la frappe à mains nues s’ajoute', () => {
  const d = R.derive(tobinBackup());
  assert.deepEqual([d.ac, d.init, d.speed, d.speeds, d.pb, d.hp], [16, 6, 30, { climb: 30 }, 2, { current: 35, max: 35, temp: 0 }]);
  assert.deepEqual(pick(d.saves), { str: -1, dex: 6, con: 3, int: 3, wis: 1, cha: 0 });
  assert.deepEqual(pick(d.skills), { acrobatics: 6, animal: 1, arcana: 1, athletics: -1, deception: 0, history: 1, insight: 3, intimidation: 0, investigation: 3, medicine: 1, nature: 1, perception: 5, performance: 0, persuasion: 0, religion: 1, sleight: 6, stealth: 8, survival: 1 });
  assert.deepEqual(d.passive, { perception: 15, insight: 13, investigation: 13 });
  assert.deepEqual(d.attacks.slice(0, 4).map((a) => [a.name, a.hit, a.dmg]), [['Épée courte', 6, '1d6+4'], ['Dague (2e attaque)', 6, '1d4'], ['Dague lancée', 6, '1d4+4'], ['Arc court', 6, '1d6+4']]);
  assert.deepEqual([d.attacks.length, d.attacks[4].unarmed, d.attacks[4].hit, d.attacks[4].dmg], [5, true, 1, '0'], 'For 8 : 1 + (−1)');
  assert.equal(d.classStats.rogue.sneakAttack, '2d6');
  assert.deepEqual(d.warnings, []);
});

test('fiche 1.3.3 enregistrée (champs v1 seulement) : lue sans perte, champs 2.0 ajoutés par défaut, actions inchangées', () => {
  const s0 = JSON.parse(JSON.stringify(tobinBackup()));
  for (const k of ['bonuses', 'xp', 'xpLog', 'hpMaxBonus']) delete s0[k];
  const g = R.apply(s0, 'damage', { amount: 5 });
  assert.equal(g.sheet.hp.current, 30);
  assert.deepEqual([g.sheet.bonuses, g.sheet.xp, g.sheet.xpLog, g.sheet.hpMaxBonus], [[], 0, [], 0]);
  assert.equal(JSON.stringify(R.derive(s0)), JSON.stringify(R.derive(g.sheet)).replace('"current":30', '"current":35').replace('"hpState":"hurt"', '"hpState":"unhurt"'));
});

test('R2 Mass Baf’ HQ (format natif) : CA 15, vitesse 60 avec le bonus du MJ, arts martiaux, ressources, réserve de pain', () => {
  const { fiche, etat, inventaire } = MB.massbafHQ;
  const s = R.migrateTobin(etat, fiche, inventaire);
  assert.equal(s.armor, null, '« Unarmored Defense » n’est pas une armure');
  assert.deepEqual(s.bonuses.map((b) => [b.target, b.value, b.source]), [['speed', 20, 'gm']]);
  const d = R.derive(s);
  assert.equal(d.ac, 15);
  assert.equal(R.explain(d.breakdown.ac, 'fr'), '10 (Défense sans armure (moine)) + 4 (Dextérité) + 1 (Sagesse) = 15');
  assert.equal(d.speed, 60);
  assert.equal(R.explain(d.breakdown.speed, 'fr', 'ft'), '30 (Orc) + 10 (Déplacement sans armure) + 20 (Accordé par le MJ) = 60 ft');
  assert.deepEqual(d.attacks.map((a) => [a.nameEn, a.hit, a.dmg]), [['Unarmed Strike', 7, '1d8+4'], ['Spear', 7, '1d8+4'], ['Dagger', 7, '1d8+4']]);
  assert.equal(d.attacks[1].dmgVersatile, '1d8+4', 'dé à deux mains d8 (gardé)');
  assert.deepEqual([d.grapple.dc, d.grapple.ability], [15, 'dex']);
  assert.ok(d.attackOptions.some((o) => o.id === 'savage-attacker'));
  assert.deepEqual(d.resources.map((r) => [r.id, r.value, r.max]), [['focus', 5, 5], ['uncanny-metabolism', 1, 1], ['adrenaline-rush', 3, 3], ['relentless-endurance', 1, 1], ['pain', 3, 6]]);
  const pain = d.resources.find((r) => r.id === 'pain');
  assert.deepEqual([pain.kind, pain.mood], ['stock', 'Serein.']);
  assert.equal(R.apply(s, 'stock', { id: 'pain', delta: -3 }).sheet.resources.pain.value, 0);
});

test('R2 usages restants des ressources repris (pf.actuels, adrenaline.utilises, endurance, metabolisme)', () => {
  const { fiche, etat, inventaire } = MB.massbafHQ;
  const s = R.migrateTobin({ ...etat, pf: { actuels: 2, max: 5 }, adrenaline: { utilises: 1 }, endurance: true, metabolisme: true }, fiche, inventaire);
  assert.deepEqual(['focus', 'adrenaline-rush', 'relentless-endurance', 'uncanny-metabolism'].map((id) => s.resources[id].used), [3, 1, 1, 1]);
});

test('R2 Mass Baf’ déjà converti à la main (export du 3 décembre) : mêmes chiffres', () => {
  const { fiche, etat, inventaire } = MB.converted;
  const d = R.derive(R.migrateTobin(etat, fiche, inventaire));
  assert.deepEqual([d.ac, d.speed], [15, 60], 'vitesse de base 50 saisie (30 + 20) + 10 Unarmored Movement');
  assert.deepEqual(d.attacks.map((a) => [a.nameEn, a.hit, a.dmg]), [['Unarmed Strike', 7, '1d8+4'], ['Spear', 7, '1d8+4'], ['Dagger', 7, '1d8+4']]);
});

test('bonus du MJ posés par le serveur (chantier C) : by, byName et at conservés ; le joueur ne peut ni les changer ni les retirer', () => {
  const gmB = { id: 'g1', target: 'speed', value: 20, source: 'gm', label: 'Bottes de la guilde', by: 'u-noah', byName: 'Noah', at: '2026-12-03T20:00:00Z' };
  const s = R.newSheet({ name: 'M', class: 'monk', level: 5, bonuses: [gmB] });
  assert.deepEqual(s.bonuses[0], gmB, 'normalize garde tout');
  assert.deepEqual(R.derive(s).bonuses[0], { ...gmB, active: true });
  const forged = { ...s, bonuses: [{ ...gmB, value: 50, byName: 'Moi', at: '2030-01-01' }] };
  assert.deepEqual(R.preserveGmBonuses(s, forged), [gmB], 'fiche réécrite par le joueur : le bonus du MJ revient tel quel');
  assert.deepEqual(R.preserveGmBonuses(s, { ...s, bonuses: [] }), [gmB], 'ni retiré');
  assert.throws(() => R.apply(s, 'bonus', { id: 'g1', value: 30 }), (e) => e.code === 'gm-only');
  const viaGm = R.apply(s, 'bonus', { target: 'ac', value: 1, by: 'u-noah', byName: 'Noah', at: '2026-12-04T19:00:00Z' }, { gm: true }).sheet.bonuses[1];
  assert.deepEqual([viaGm.source, viaGm.by, viaGm.byName, viaGm.at], ['gm', 'u-noah', 'Noah', '2026-12-04T19:00:00Z']);
});

test('migrateTobin accepte le 4e argument du serveur { app, prefix, pain }', () => {
  const { fiche, etat, inventaire } = MB.massbafHQ;
  const { pain, ...etatSansPain } = etat;
  const s = R.migrateTobin(etatSansPain, fiche, inventaire, { app: 'Mass Baf HQ', prefix: 'massbaf', pain });
  assert.equal(s.resources.pain.value, pain.stock);
  assert.equal(s.bonuses[0].note, 'vitesseMJ (Mass Baf HQ)');
  assert.equal(R.derive(s).speed, 60);
  assert.equal(R.migrateTobin(etat, fiche, inventaire).resources.pain.value, 3, 'sans 4e argument : comme avant');
});

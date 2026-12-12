// 3.1 (lot 6, VP19, chantier monde-atlas) : fond vivant, partie pure (effet par famille ou météo, couleurs, contraste
// gardé pour le texte posé sur le fond, décision après la mesure des images par seconde).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apparencesActives } from '../../shared/apparences.js';
import { MODES, PAR_FAMILLE, modeDe, couleursDe, contraste, melange, plancher, alphaSur, decision, QUALITES, IPS_MIN } from '../../web/src/core/fond-vivant-logique.js';

// les apparences 4.0 actives (famille = apparence, « @nuit » la nuit) : une apparence ajoutée sans effet fait échouer ce test
const FAMILLES = ['registre', 'registre-nuit', 'grimoire', 'atlas', 'forge', 'feerique', 'antre-mj', 'taverne',
  ...apparencesActives().flatMap((a) => [a.id, a.id + '@nuit'])];

test('chaque famille de thème a son effet, la météo du jour passe devant', () => {
  for (const f of FAMILLES) {
    const m = modeDe({ famille: f });
    assert.ok(m && MODES.includes(m.mode), f);
    assert.equal(m.indice, MODES.indexOf(m.mode));
  }
  assert.equal(PAR_FAMILLE.taverne, 'rayon');
  assert.equal(PAR_FAMILLE.forge, 'braises');
  assert.equal(PAR_FAMILLE.feerique, 'aurore');
  assert.equal(PAR_FAMILLE['antre-mj'], 'brume');
  assert.equal(PAR_FAMILLE['registre-nuit'], 'etoiles');
  for (const g of ['pluie', 'orage', 'neige', 'neige-fondue', 'brume']) assert.equal(modeDe({ meteo: { genre: g, force: 0.9, vent: 0.35 } }).mode, g);
  assert.deepEqual(modeDe({ meteo: { genre: 'pluie', force: 7, vent: -1 } }), { mode: 'pluie', indice: MODES.indexOf('pluie'), force: 1, vent: 0 });
  assert.equal(modeDe(null), null);
  assert.equal(modeDe({ famille: 'inconnue' }), null);
  assert.equal(modeDe({ meteo: { genre: 'grenouilles' } }), null);
});

test('couleurs : une teinte par fond (sombre ou clair), opacités discrètes', () => {
  for (const mode of MODES) {
    for (const sombre of [true, false]) {
      const k = couleursDe(mode, sombre);
      assert.equal(k.c.length, 3); assert.equal(k.c2.length, 3);
      for (const x of [...k.c, ...k.c2]) assert.ok(x >= 0 && x <= 1, mode);
      assert.ok(k.alpha > 0 && k.alpha <= 0.55, `${mode} trop opaque`);
    }
  }
});

test('contraste : jamais sous AA ni plus de 20 % de perte pour le texte posé sur le fond', () => {
  assert.equal(Math.round(contraste([0, 0, 0], [255, 255, 255]) * 10) / 10, 21);
  assert.ok(Math.abs(plancher(12) - 9.6) < 1e-9);
  assert.equal(plancher(4.8), 4.5);
  assert.equal(plancher(3.9), 3.9, 'déjà sous AA : aucune perte');
  // fonds et textes représentatifs (clair, sombre, sépia, nuit)
  const cas = [
    { fond: [246, 240, 228], textes: [[40, 32, 24], [104, 92, 80]] },
    { fond: [24, 22, 30], textes: [[236, 230, 220], [160, 152, 150]] },
    { fond: [236, 224, 200], textes: [[60, 40, 20], [120, 96, 70]] },
    { fond: [14, 18, 36], textes: [[220, 226, 240], [150, 160, 186]] },
  ];
  for (const { fond, textes } of cas) {
    for (const mode of MODES) {
      const sombre = fond[0] < 100;
      const k = couleursDe(mode, sombre);
      for (const fx of [k.c, k.c2].map((c) => c.map((x) => x * 255))) {
        const a = alphaSur(fond, textes, fx, k.alpha);
        assert.ok(a >= 0 && a <= k.alpha);
        for (let s = 0; s <= 20; s++) {
          const m = melange(fond, fx, (a * s) / 20);
          for (const t of textes) assert.ok(contraste(t, m) >= plancher(contraste(t, fond)) - 1e-6, `${mode} ${fond} : contraste perdu`);
        }
      }
    }
  }
  // un effet qui éclaircit un fond clair sous un texte sombre ne coûte rien : opacité entière
  assert.equal(alphaSur([230, 230, 230], [[20, 20, 20]], [255, 255, 255], 0.3), 0.3);
  // un effet noir sur un texte sombre déjà juste : rien du tout
  assert.equal(alphaSur([120, 120, 120], [[20, 20, 20]], [0, 0, 0], 0.3), 0);
});

test('images par seconde : on garde à 50 et plus, on baisse la qualité puis on s’arrête', () => {
  assert.equal(IPS_MIN, 50);
  assert.equal(decision(60, 0), 'garder');
  assert.equal(decision(50, 0), 'garder');
  assert.equal(decision(42, 0), 'baisser');
  assert.equal(decision(42, QUALITES.length - 1), 'arreter');
  assert.ok(QUALITES[1].echelle < QUALITES[0].echelle && QUALITES[1].couches <= QUALITES[0].couches);
});

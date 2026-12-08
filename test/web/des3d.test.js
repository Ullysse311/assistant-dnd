// Dés 3D (3.0, VP4) : géométrie des polyèdres, physique déterministe (même graine → même trajectoire au bit près, même face
// finale), toutes les faces atteignables, dé toujours posé à plat, guidage vers la valeur du serveur par une rotation de
// symétrie, plan d'un jet (d% en deux d10, dés écartés, plafond), graine (web/src/core/des3d/*).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solide, guider, labelAt, haut, maillage, dot, mulMV } from '../../web/src/core/des3d/geometrie.js';
import { simuler, mulberry32, quatMat, MAX_T, TRAY } from '../../web/src/core/des3d/physique.js';
import { planDes, trajet, valeurEnHaut, graineDe, hachage, texteEtiquette, souligne, MAX_3D } from '../../web/src/core/des3d/plan.js';

const TYPES = [4, 6, 8, 10, 12, 20];
const SYM = { 4: 12, 6: 24, 8: 24, 10: 10, 12: 60, 20: 60 };
const FACES = { 4: 4, 6: 6, 8: 8, 10: 10, 12: 12, 20: 20 };

test('géométrie : faces, rotations de symétrie (groupe complet), numérotation des vrais dés', () => {
  for (const t of TYPES) {
    const s = solide(t);
    assert.equal(s.faces.length, FACES[t], `d${t} : faces`);
    assert.equal(s.sym.length, SYM[t], `d${t} : rotations`);
    assert.deepEqual([...s.labels].sort((a, b) => a - b), Array.from({ length: s.dirs.length }, (_, i) => i + 1), `d${t} : étiquettes 1 à n`);
    // toute direction lue peut être amenée sur toute autre (le guidage marche pour toute face posée en haut)
    for (let a = 0; a < s.dirs.length; a++) for (let b = 0; b < s.dirs.length; b++) assert.ok(s.perm.some((p) => p[a] === b), `d${t} : ${a} → ${b}`);
    // chaque rotation garde le solide (sommets envoyés sur des sommets) et c'est une rotation (déterminant +1)
    for (const R of s.sym) {
      const det = R[0] * (R[4] * R[8] - R[5] * R[7]) - R[1] * (R[3] * R[8] - R[5] * R[6]) + R[2] * (R[3] * R[7] - R[4] * R[6]);
      assert.ok(Math.abs(det - 1) < 1e-9);
    }
    if (t !== 4) {
      // faces opposées : somme n + 1
      s.dirs.forEach((d, i) => { const o = s.dirs.findIndex((e) => dot(e, d) < -0.999); assert.equal(s.labels[i] + s.labels[o], s.dirs.length + 1, `d${t} : faces opposées`); });
    }
  }
});

test('guidage : quelle que soit la face posée en haut, le dé montre la valeur demandée (toutes les paires)', () => {
  for (const t of TYPES) {
    const s = solide(t);
    for (const label of s.labels) for (let landed = 0; landed < s.dirs.length; landed++) {
      const k = guider(t, label, landed);
      assert.ok(k >= 0, `d${t} ${label} sur ${landed}`);
      assert.equal(labelAt(t, k, landed), label);
    }
    assert.equal(guider(t, 99, 0), -1, 'valeur absente du dé');
  }
});

test('physique déterministe : même graine → même trajectoire au bit près et même face (1000 graines par dé), toutes les faces atteintes, posé à plat', () => {
  for (const t of TYPES) {
    const seen = new Set();
    for (let i = 1; i <= 1000; i++) {
      const seed = (i * 2654435761) >>> 0;
      const a = simuler([t], seed);
      seen.add(a.landed[0]);
      assert.ok(a.flat[0] > 0.995, `d${t} graine ${seed} : à plat (${a.flat[0]})`);
      assert.ok(a.duration <= MAX_T + 0.3, `d${t} graine ${seed} : durée ${a.duration}`);
      if (i % 5 === 0) {
        const b = simuler([t], seed);
        assert.equal(a.n, b.n);
        assert.deepEqual(a.landed, b.landed);
        assert.ok(a.frames[0].every((v, j) => Object.is(v, b.frames[0][j])), `d${t} graine ${seed} : même trajectoire`);
      }
      // le dé ne sort jamais du plateau ni ne passe sous le sol
      const f = a.frames[0];
      for (let k = 0; k < a.n; k++) {
        assert.ok(Math.abs(f[k * 7]) <= TRAY + 1e-3 && Math.abs(f[k * 7 + 2]) <= TRAY + 1e-3 && f[k * 7 + 1] > 0, `d${t} graine ${seed} : dans le plateau`);
      }
    }
    assert.equal(seen.size, FACES[t], `d${t} : toutes les faces atteintes (${[...seen].sort((x, y) => x - y)})`);
  }
});

test('physique : plusieurs dés ensemble, déterministes, tous posés à plat ; graines différentes → trajectoires différentes', () => {
  const types = [20, 20, 6, 6, 6, 8, 10, 10, 12, 4];
  for (let seed = 1; seed <= 60; seed++) {
    const a = simuler(types, seed * 97), b = simuler(types, seed * 97);
    assert.deepEqual(a.landed, b.landed);
    a.frames.forEach((fr, i) => assert.ok(fr.every((v, j) => Object.is(v, b.frames[i][j]))));
    assert.ok(a.flat.every((x) => x > 0.995), `graine ${seed * 97} : à plat`);
  }
  const x = simuler([20], 1), y = simuler([20], 2);
  assert.ok(x.frames[0].some((v, j) => v !== y.frames[0][j]));
  // référence : une trajectoire connue (contrat : un changement de la physique change le ralenti des jets déjà faits)
  const ref = simuler([20, 6, 10], 12345);
  let h = 2166136261;
  for (const fr of ref.frames) for (const v of new Uint32Array(fr.buffer)) { h ^= v; h = Math.imul(h, 16777619) >>> 0; }
  assert.deepEqual(ref.landed, [13, 1, 2]);
  assert.equal(ref.n, 93);
  assert.equal(h, 223477897, 'empreinte de la trajectoire de référence (mêmes nombres sur toute machine)');
});

test('générateur et quaternions : mulberry32 reproductible, matrice de rotation orthonormée, face du haut', () => {
  const r1 = mulberry32(7), r2 = mulberry32(7);
  for (let i = 0; i < 100; i++) { const v = r1(); assert.equal(v, r2()); assert.ok(v >= 0 && v < 1); }
  const R = quatMat([0, 0, 0, 1]);
  assert.deepEqual(R, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  // d6 posé tel quel : la face +y est en haut
  const s = solide(6);
  const top = haut(6, R).index;
  assert.ok(s.dirs[top][1] > 0.999);
  assert.deepEqual(mulMV(R, [1, 2, 3]), [1, 2, 3]);
});

test('plan d’un jet : d% en deux d10, dés écartés et soustraits gardés, autres formes sur la carte, plafond de 12', () => {
  const p = planDes([{ f: 20, v: 18 }, { f: 20, v: 4, x: true }, { f: 100, v: 47 }, { f: 100, v: 100 }, { f: 100, v: 10 }, { f: 3, v: 2 }, { f: 6, v: 5, n: true }]);
  assert.deepEqual(p.map((d) => `${d.kind}:${d.label}`), ['d20:18', 'd20:4', 'pct10:4', 'pct1:7', 'pct10:10', 'pct1:10', 'pct10:1', 'pct1:10', 'd6:5']);
  assert.equal(p[1].x, true); assert.equal(p[8].n, true);
  assert.equal(texteEtiquette('pct10', 10), '00'); assert.equal(texteEtiquette('pct10', 4), '40'); assert.equal(texteEtiquette('pct1', 10), '0'); assert.equal(texteEtiquette('d10', 10), '10');
  assert.equal(souligne('d20', '6'), true); assert.equal(souligne('d6', '6'), false); assert.equal(souligne('d20', '16'), false);
  assert.equal(planDes(new Array(30).fill({ f: 6, v: 3 })).length, MAX_3D);
  assert.deepEqual(planDes([{ f: 2, v: 1 }, { f: 7, v: 3 }]), []);
  assert.deepEqual(planDes([{ f: 6, v: 9 }]), [], 'valeur impossible : rien en 3D');
});

test('trajet : chaque dé montre en haut la valeur du serveur ; même graine et mêmes faces → même trajet ; graine de repli stable', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const faces = [{ f: 20, v: 1 + (seed % 20) }, { f: 8, v: 1 + (seed % 8) }, { f: 100, v: 1 + ((seed * 37) % 100) }, { f: 4, v: 1 + (seed % 4) }];
    const t = trajet({ seed, faces });
    t.plan.forEach((d, i) => assert.equal(valeurEnHaut(t, i), d.label, `graine ${seed} dé ${i}`));
  }
  const a = trajet({ seed: 5, faces: [{ f: 20, v: 20 }] });
  const b = trajet({ id: 'autre', result: { seed: 5, faces: [{ f: 20, v: 20 }] } });
  assert.equal(a.sim.n, b.sim.n);
  assert.equal(graineDe({ seed: 42 }), 42);
  assert.equal(graineDe({ result: { seed: 43 } }), 43);
  assert.equal(graineDe({ id: 'abc' }), hachage('abc'));
  assert.equal(trajet({ seed: 1, faces: [{ f: 3, v: 1 }] }), null);
});

test('maillage : corps et chiffres posés sur les faces (sommets finis, normales unitaires)', () => {
  for (const t of TYPES) {
    const m = maillage(t, { cellOf: () => [0, 0, 0.1, 0.1] });
    assert.ok(m.count > 0 && m.data.length === m.count * 12);
    for (let i = 0; i < m.count; i++) {
      const o = i * 12;
      assert.ok([0, 1, 2].every((k) => Number.isFinite(m.data[o + k])));
      assert.ok(Math.abs(Math.hypot(m.data[o + 3], m.data[o + 4], m.data[o + 5]) - 1) < 1e-4);
    }
    const labels = (m.count - solide(t).faces.reduce((n, f) => n + f.m.length * 3, 0)) / 6;
    assert.equal(labels, t === 4 ? 12 : FACES[t], `d${t} : un chiffre par face (trois par face du d4)`);
  }
});

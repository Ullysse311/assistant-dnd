// 4.0 (lot E, immersion-scenes) : logique pure de l'immersion (shared/immersion.js) et champs ajoutés aux scènes du plan
// (shared/scenes.js) et à l'état de la régie (shared/cinema.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanImmersionPrefs, cleanImmersionSettings, immersionDe, mouvementsPermis, alea, kenBurns, luminance, contraste, voileRequis,
  docForme, scellee, clipDechire, pose, sceneCle, CAPTION_MAX,
} from '../../shared/immersion.js';
import { cleanScene, mergeEdit, cleanPlan } from '../../shared/scenes.js';
import { cleanRegie, emptyRegie, cleanSceneShown } from '../../shared/cinema.js';

test('réglages : joueur (oui par défaut), campagne (objet attendu), lecture tolérante', () => {
  assert.deepEqual(cleanImmersionPrefs(undefined), { camera: true, entrees: true });
  assert.deepEqual(cleanImmersionPrefs({ camera: false, entrees: 0, x: 1 }), { camera: false, entrees: true });
  assert.equal(cleanImmersionSettings('oui'), null);
  assert.equal(cleanImmersionSettings([]), null);
  assert.deepEqual(cleanImmersionSettings({ autoScene: false }), { autoScene: false, tvMouvement: true });
  assert.deepEqual(immersionDe({}), { autoScene: true, tvMouvement: true });
  assert.deepEqual(immersionDe({ immersion: { tvMouvement: false } }), { autoScene: true, tvMouvement: false });
  assert.deepEqual(immersionDe(null), { autoScene: true, tvMouvement: true });
});

test('mouvements permis : les animations réduites coupent toujours tout ; sinon le réglage du joueur ou de la campagne', () => {
  for (const motion of ['reduced', 'none']) {
    assert.deepEqual(mouvementsPermis({ motion, prefs: { camera: true, entrees: true } }), { camera: false, entrees: false });
    assert.deepEqual(mouvementsPermis({ motion, tv: true, campagne: { tvMouvement: true } }), { camera: false, entrees: false });
  }
  assert.deepEqual(mouvementsPermis({}), { camera: true, entrees: true });
  assert.deepEqual(mouvementsPermis({ prefs: { camera: false } }), { camera: false, entrees: true });
  assert.deepEqual(mouvementsPermis({ prefs: { entrees: false } }), { camera: true, entrees: false });
  assert.deepEqual(mouvementsPermis({ tv: true, campagne: { tvMouvement: false }, prefs: { camera: true } }), { camera: false, entrees: false });
  assert.deepEqual(mouvementsPermis({ tv: true }), { camera: true, entrees: true });
});

test('hasard reproductible ; Ken Burns : même scène, même mouvement, jamais de bord visible', () => {
  const a = alea('x'), b = alea('x'), c = alea('y');
  const sa = [a(), a(), a()], sb = [b(), b(), b()];
  assert.deepEqual(sa, sb);
  assert.notDeepEqual(sa, [c(), c(), c()]);
  for (const v of sa) assert.ok(v >= 0 && v < 1);
  assert.deepEqual(kenBurns('s1:2026'), kenBurns('s1:2026'));
  for (let i = 0; i < 200; i++) {
    const k = kenBurns(`scene-${i}`);
    for (const p of [k.from, k.to]) {
      assert.ok(p.s >= 1.04 && p.s <= 1.14, 'agrandi juste ce qu’il faut');
      const marge = ((p.s - 1) / 2) * 100;
      assert.ok(Math.abs(p.x) <= marge + 1e-9 && Math.abs(p.y) <= marge + 1e-9, `dans la marge (${JSON.stringify(p)})`);
    }
    assert.notEqual(k.from.s, k.to.s, 'on s’approche ou on recule');
  }
  assert.equal(kenBurns('a', { ms: 100 }).ms, 8000);
  assert.equal(kenBurns('a', { ms: 1e9 }).ms, 60000);
});

test('contraste WCAG et voile calculé : le titre garde 4,5:1 sur l’image, même claire', () => {
  assert.equal(luminance([0, 0, 0]), 0);
  assert.ok(Math.abs(luminance([255, 255, 255]) - 1) < 1e-9);
  assert.ok(Math.abs(contraste(1, 0) - 21) < 1e-9);
  const texte = [245, 240, 230], voile = [16, 14, 12];
  // image sombre : le voile minimal suffit
  assert.equal(voileRequis([[10, 10, 10], [30, 25, 20]], { texte, voile }), 0.2);
  // image très claire : un voile fort, et le contraste tient vraiment
  const clair = Array.from({ length: 50 }, () => [250, 248, 240]);
  const a = voileRequis(clair, { texte, voile });
  assert.ok(a > 0.5 && a <= 1, `voile ${a}`);
  const mix = (p) => p.map((v, i) => v * (1 - a) + voile[i] * a);
  assert.ok(contraste(luminance(texte), luminance(mix(clair[0]))) >= 4.5);
  // un reflet isolé (moins de 2 %) ne force pas le voile au maximum
  const presque = [...Array.from({ length: 99 }, () => [20, 20, 20]), [255, 255, 255]];
  assert.equal(voileRequis(presque, { texte, voile }), 0.2);
  // sans pixel lisible : repli
  assert.equal(voileRequis([], { texte, voile }), 0.72);
  assert.equal(voileRequis(null, { texte, voile, repli: 0.8 }), 0.8);
});

test('documents en grand : forme selon le type, l’image et la longueur ; lettre scellée ; bords et pose reproductibles', () => {
  assert.equal(docForme({ type: 'map' }), null);
  assert.equal(docForme(null), null);
  assert.equal(docForme({ type: 'npc', image: '/i' }), 'portrait');
  assert.equal(docForme({ type: 'npc' }), 'lettre');
  assert.equal(docForme({ type: 'place', image: '/i' }), 'vue');
  assert.equal(docForme({ type: 'handout', image: '/i', body: 'Le trésor est sous le chêne.' }), 'carte');
  assert.equal(docForme({ type: 'handout', image: '/i', body: 'x'.repeat(400) }), 'affiche');
  assert.equal(docForme({ type: 'handout', image: '/i', body: 'x'.repeat(900) }), 'lettre');
  assert.equal(docForme({ type: 'handout', body: 'Cher ami…' }), 'lettre');
  assert.equal(docForme({ type: 'handout', image: '/i', body: '', morceaux: { n: 3 } }), 'lettre');
  assert.equal(scellee('lettre'), true);
  assert.equal(scellee('carte'), false);
  const c = clipDechire('doc1');
  assert.equal(c, clipDechire('doc1'));
  assert.notEqual(c, clipDechire('doc2'));
  assert.match(c, /^polygon\(/);
  for (const pt of c.slice(8, -1).split(', ')) {
    const [x, y] = pt.split(' ').map((v) => parseFloat(v));
    assert.ok(x >= 0 && x <= 100 && y >= 0 && y <= 100, `point dans la feuille : ${pt}`);
  }
  // sans bord déchiré : un rectangle (chaque point sur un bord de la feuille)
  for (const pt of clipDechire('x', { cotes: '' }).slice(8, -1).split(', ')) assert.ok(pt.split(' ').some((v) => v === '0%' || v === '100%'), pt);
  const p = pose('doc1');
  assert.deepEqual(p, pose('doc1'));
  assert.ok(Math.abs(p.rot) <= 2.2 && Math.abs(p.x) <= 12 && p.y <= -8 && p.y >= -24);
  assert.equal(sceneCle({ plan: 'p', id: 's', at: 't' }), 'p:s:t');
  assert.equal(sceneCle(null), '');
});

test('scène du plan : image (identifiant de fichier) et titre pour la table ; un client d’avant les garde', () => {
  const s = cleanScene({ id: 'sabc123', title: 'Gué', image: 'abcdefABCDEF', caption: `  Le   gué\u0007 ${'x'.repeat(100)}` });
  assert.equal(s.image, 'abcdefABCDEF');
  assert.ok(s.caption.startsWith('Le gué ') && s.caption.length === CAPTION_MAX);
  assert.equal(cleanScene({ id: 'sabc123', image: '../etc/passwd' }).image, null);
  assert.equal(cleanScene({ id: 'sabc123' }).caption, '');
  const prev = cleanPlan({ scenes: [{ id: 'sabc123', title: 'Gué', image: 'abcdefABCDEF', caption: 'Le gué' }] });
  const kept = mergeEdit(prev, { scenes: [{ id: 'sabc123', title: 'Gué renommé' }] });
  assert.equal(kept.scenes[0].image, 'abcdefABCDEF');
  assert.equal(kept.scenes[0].caption, 'Le gué');
  const cleared = mergeEdit(prev, { scenes: [{ id: 'sabc123', title: 'Gué', image: null, caption: '' }] });
  assert.equal(cleared.scenes[0].image, null);
  assert.equal(cleared.scenes[0].caption, '');
});

test('régie : scène montrée { plan, id, at, tv } ou null', () => {
  assert.equal(emptyRegie().scene, null);
  assert.deepEqual(cleanRegie(null), emptyRegie());
  const at = new Date().toISOString();
  assert.deepEqual(cleanSceneShown({ plan: 'abcdefABCDEF', id: 'sabc123', at }), { plan: 'abcdefABCDEF', id: 'sabc123', at, tv: true });
  assert.deepEqual(cleanSceneShown({ plan: 'abcdefABCDEF', id: 'sabc123', at, tv: false, x: 1 }), { plan: 'abcdefABCDEF', id: 'sabc123', at, tv: false });
  for (const bad of [null, 'x', { plan: 'court', id: 'sabc123', at }, { plan: 'abcdefABCDEF', id: 'A B', at }, { plan: 'abcdefABCDEF', id: 'sabc123', at: 'hier' }]) assert.equal(cleanSceneShown(bad), null);
  assert.equal(cleanRegie({ scene: { plan: 'abcdefABCDEF', id: 'sabc123', at } }).scene.tv, true);
});

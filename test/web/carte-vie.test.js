// 4.0 (chantier immersion-cartes) : vie des cartes, sans navigateur : nature de chaque carte (dehors ou dedans), effets
// choisis selon la carte, la météo et le moment, rien dedans sauf par les fenêtres, réglage du MJ par carte, arrêts du
// calque animé (mode de l'appareil, page cachée, hors de l'écran), manières des cinq encres, calque fixe dans le SVG
// (sous les noms et le brouillard), cases que le serveur ne montre pas (brouillard, vision) jamais animées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generate, modelToData } from '../../shared/mapgen.js';
import { genererBatiment } from '../../shared/lieux.js';
import { lumiereDuMonde } from '../../shared/lumiere.js';
import { decodeMap, projectMapData, SQ } from '../../shared/mapdata.js';
import { normalizeBoard, projectBoard, applyBoardOp } from '../../shared/board.js';
import { encreDe } from '../../shared/encres.js';
import * as V from '../../web/src/views/_carte-vie-logique.js';
import { preparerVie } from '../../web/src/views/_carte-vie.js';
import { mapSvg } from '../../web/src/views/_carte-render.js';

/** Lumière du monde à une heure (minutes), avec la météo du jour (format de l'horloge de la campagne). */
const L = (minute, w = null) => lumiereDuMonde({ clock: { minute, day: 3, weather: w ? { day: 3, ...w } : undefined } });
const PLUIE = { sky: 'overcast', precip: { kind: 'rain', level: 'moderate' }, wind: 'windy' };
// cartes telles que le lecteur les reçoit (données enregistrées puis décodées : une ville décodée a un plan vide)
const decode = (m) => decodeMap(modelToData(m, { fog: false }));
const VILLE = decode(generate({ type: 'town', taille: 'bourg', seed: 'vie', eau: 'riviere' }));
const REGION = decode(generate({ type: 'hex', seed: 'vie' }));
const MONDE = decode(generate({ type: 'world', seed: 'vie' }));
const DONJON = decode(generate({ type: 'dungeon', seed: 'vie' }));
const AUB = genererBatiment({ type: 'taverne', variante: 'auberge', taille: 'l', graine: 'vie', options: { cave: true, etage: true, cour: true } });
const niveau = (n) => decode(AUB.niveaux.find((x) => x.n === n).model);
const RDC = niveau(0), ETAGE = niveau(1), CAVE = niveau(-1);

test('nature des cartes : dehors (région, monde, ville, rue et cour) ou dedans (souterrain, étage, cave)', () => {
  assert.equal(V.natureCarte(VILLE), 'ville');
  assert.equal(V.natureCarte(REGION), 'region');
  assert.equal(V.natureCarte(MONDE), 'monde');
  assert.equal(V.natureCarte(DONJON), 'interieur');
  assert.equal(V.natureCarte(RDC), 'batiment');
  assert.equal(V.natureCarte(ETAGE), 'interieur');
  assert.equal(V.natureCarte(CAVE), 'interieur');
  assert.equal(V.natureCarte(null), 'aucune');
  for (const m of [VILLE, REGION, MONDE, RDC]) assert.ok(V.meteoPossible(m));
  assert.ok(V.meteoPossible(ETAGE), 'un étage a des fenêtres');
  assert.equal(V.meteoPossible(DONJON), false);
});

test('ville sous la pluie au crépuscule : pluie, fenêtres et lanternes allumées, fumées, eau', () => {
  const s = V.sceneVie(VILLE, { lumiere: L(20 * 60 + 30, PLUIE) });
  assert.equal(s.ciel.genre, 'pluie');
  assert.ok(s.moment && s.nuit > 0.9, 'la nuit tombe');
  assert.ok(s.fenetresAllumees.length > 10 && s.fenetresAllumees.length < s.fenetres.length, 'une partie des fenêtres');
  assert.ok(s.lanternes.length > 4 && s.lanternes.length <= 90);
  assert.ok(s.fumees.length > 0 && s.fumees.length <= 28);
  assert.deepEqual(V.effetsAnimes(s), ['pluie', 'lanternes', 'eau', 'fumee']);
  // en plein jour : ni lanternes ni fenêtres allumées
  const j = V.sceneVie(VILLE, { lumiere: L(12 * 60, { sky: 'clear' }) });
  assert.equal(j.lanternes.length, 0);
  assert.equal(j.fenetresAllumees.length, 0);
  assert.ok(j.ombre, 'les murs portent une ombre au soleil');
  // tard dans la nuit, moins de fenêtres qu'au soir (on dort)
  const nuit = V.sceneVie(VILLE, { lumiere: L(2 * 60) });
  assert.ok(nuit.fenetresAllumees.length < V.sceneVie(VILLE, { lumiere: L(21 * 60 + 30) }).fenetresAllumees.length);
});

test('région dans la brume à l\'aube, monde sous la neige : brume, neige, lumières des villages la nuit', () => {
  const s = V.sceneVie(REGION, { lumiere: L(6 * 60 + 10, { sky: 'fog' }) });
  assert.equal(s.ciel.genre, 'brume');
  assert.equal(s.moment.phase, 'dawn');
  assert.ok(V.effetsAnimes(s).includes('brume'));
  assert.ok(V.effetsAnimes(s).includes('eau'), 'rivières et lacs');
  const n = V.sceneVie(MONDE, { lumiere: L(23 * 60, { sky: 'overcast', precip: { kind: 'snow', level: 'heavy' } }) });
  assert.equal(n.ciel.genre, 'neige');
  assert.ok(V.effetsAnimes(n).includes('neige'));
  assert.equal(V.sceneVie(REGION, { lumiere: L(12 * 60) }).villages.length, 0, 'pas de lumières de village en plein jour');
});

test('rien dedans : un souterrain sous l\'orage ni pluie ni nuit, ses feux et son eau vivent', () => {
  const s = V.sceneVie(DONJON, { lumiere: L(23 * 60, { sky: 'overcast', precip: { kind: 'storm', level: 'heavy' } }) });
  assert.equal(s.dehors, false);
  assert.equal(s.ciel, null);
  assert.equal(s.moment, null);
  assert.equal(V.casesDehors(DONJON).reduce((a, x) => a + x, 0), 0);
  for (const e of ['pluie', 'neige', 'brume', 'eclair', 'lanternes', 'fumee']) assert.ok(!V.effetsAnimes(s).includes(e), e);
  // la cave : rien du dehors non plus
  const c = V.sceneVie(CAVE, { lumiere: L(12 * 60, PLUIE) });
  assert.equal(c.ciel, null);
  assert.ok(!V.effetsAnimes(c).includes('pluie'));
});

test('bâtiment : la pluie et la nuit dans la rue et la cour seulement ; pluie sur les vitres à l\'étage', () => {
  const dehors = V.casesDehors(RDC);
  const dedans = V.dedansDe(RDC);
  let n = 0;
  for (let i = 0; i < RDC.n; i++) { if (dehors[i]) { n++; assert.equal(dedans[i], 0, `case ${i} dedans et dehors`); } }
  assert.ok(n > 20, 'une rue ou une cour');
  const s = V.sceneVie(RDC, { lumiere: L(22 * 60, PLUIE) });
  assert.ok(V.effetsAnimes(s).includes('pluie'));
  assert.ok(V.effetsAnimes(s).includes('feux'), 'cheminées et chandelles');
  assert.ok(s.fenetres.length > 0 && s.fenetresAllumees.length === s.fenetres.length, 'un lieu visité garde ses fenêtres allumées');
  const e = V.sceneVie(ETAGE, { lumiere: L(15 * 60, PLUIE) });
  assert.equal(e.dehors, false);
  assert.ok(V.effetsAnimes(e).includes('vitres'));
  assert.ok(!V.effetsAnimes(e).includes('pluie'));
  // le soleil entre par les fenêtres (de jour, ciel clair)
  assert.ok(V.sceneVie(ETAGE, { lumiere: L(10 * 60, { sky: 'clear' }) }).rayons);
});

test('le MJ coupe la météo et l\'heure sur une carte : feux et eau restent', () => {
  const s = V.sceneVie(VILLE, { lumiere: L(22 * 60, PLUIE), coupe: true });
  assert.equal(s.ciel, null);
  assert.equal(s.moment, null);
  assert.equal(s.lanternes.length, 0);
  assert.ok(V.effetsAnimes(s).includes('eau'));
  const r = V.sceneVie(RDC, { lumiere: L(22 * 60), coupe: true });
  assert.ok(V.effetsAnimes(r).includes('feux'));
  // plateau : meteo:false gardé, projeté au joueur, posé et retiré par le MJ seulement
  const b = normalizeBoard({ meteo: false });
  assert.equal(b.meteo, false);
  assert.equal(normalizeBoard({ meteo: true }).meteo, undefined);
  assert.equal(projectBoard(b, { full: false, mapData: modelToData(RDC) }).meteo, false);
  const ext = { w: RDC.width, h: RDC.height };
  const b2 = applyBoardOp(normalizeBoard({}), { op: 'settings', meteo: false }, { full: true }, ext, '2026-01-01');
  assert.equal(b2.meteo, false);
  assert.equal(applyBoardOp(b2, { op: 'settings', meteo: true }, { full: true }, ext, '2026-01-01').meteo, undefined);
  assert.throws(() => applyBoardOp(normalizeBoard({}), { op: 'settings', meteo: false }, { full: false, userId: 'u', canWrite: true }, ext, '2026-01-01'));
});

test('ce que le serveur ne montre pas ne vit pas : brouillard, cases hors de la vue', () => {
  // un brasier dans une salle cachée sous le brouillard (vue du joueur projetée par le serveur)
  const d = generate({ type: 'dungeon', seed: 'vie-feu' });
  const sol = [...d.cells].findIndex((c) => c === SQ.floor);
  const cache = { ...d, symbols: [{ i: sol, s: 'fire' }], fogOn: true, rev: 'h'.repeat(d.n) };
  const joueur = decodeMap(projectMapData(modelToData(cache, { fog: true })));
  assert.equal(V.feuxDe(joueur).length, 0, 'le feu caché ne se trahit pas');
  assert.equal(V.casesEau(joueur).length, 0);
  // révélé : il vit ; vision active : seulement s'il est vu
  const vu = decodeMap(modelToData({ ...cache, fogOn: false }, { fog: false }));
  assert.equal(V.feuxDe(vu).length, 1);
  const vus = new Uint8Array(vu.n);
  assert.equal(V.sceneVie(vu, { vus }).feux.length, 0);
  vus[sol] = 2;
  assert.equal(V.sceneVie(vu, { vus }).feux.length, 1);
  // la météo ne tombe pas sous le brouillard (cases du dehors révélées seulement)
  const v = { ...VILLE, fogOn: true, rev: 'h'.repeat(VILLE.n) };
  assert.equal(V.casesDehors(v).reduce((a, x) => a + x, 0), 0);
});

test('soleil : ombres à l\'ouest le matin, au nord à midi, à l\'est le soir ; aucune la nuit, sous la pluie, dans la brume', () => {
  const m = V.ombreSoleil(L(8 * 60, { sky: 'clear' }));
  const midi = V.ombreSoleil(L(12 * 60, { sky: 'clear' }));
  const soir = V.ombreSoleil(L(17 * 60, { sky: 'clear' }));
  assert.ok(m.dx < 0 && m.dy < 0);
  assert.ok(Math.abs(midi.dx) < 0.01 && midi.dy < 0 && midi.long < m.long);
  assert.ok(soir.dx > 0 && soir.long > midi.long);
  assert.equal(V.ombreSoleil(L(23 * 60)), null);
  assert.equal(V.ombreSoleil(L(12 * 60, PLUIE)), null);
  assert.equal(V.ombreSoleil(L(12 * 60, { sky: 'fog' })), null);
  assert.equal(V.ombreSoleil(lumiereDuMonde(null)), null, 'horloge non réglée');
});

test('appareil : animée, ou fixe (animations réduites, réglage, économie, appareil lent) ; arrêts', () => {
  assert.equal(V.modeVie({ motion: 'normal', reglage: 'auto' }), 'anime');
  assert.equal(V.modeVie({ motion: 'reduced', reglage: 'on' }), 'fixe');
  assert.equal(V.modeVie({ motion: 'none', reglage: 'on' }), 'fixe');
  assert.equal(V.modeVie({ motion: 'normal', reglage: 'off' }), 'fixe');
  assert.equal(V.modeVie({ motion: 'normal', reglage: 'auto', eco: true }), 'fixe');
  assert.equal(V.modeVie({ motion: 'normal', reglage: 'auto', lent: true }), 'fixe');
  assert.equal(V.modeVie({ motion: 'normal', reglage: 'on', lent: true }), 'anime', '« Toujours » réessaie');
  assert.equal(V.modeVie({ motion: 'normal', reglage: 'nimporte' }), 'anime');
  const fx = ['pluie'];
  assert.ok(V.doitTourner({ mode: 'anime', effets: fx }));
  assert.equal(V.doitTourner({ mode: 'fixe', effets: fx }), false);
  assert.equal(V.doitTourner({ mode: 'anime', cachee: true, effets: fx }), false, 'page cachée');
  assert.equal(V.doitTourner({ mode: 'anime', horsEcran: true, effets: fx }), false, 'carte hors de l\'écran');
  assert.equal(V.doitTourner({ mode: 'anime', effets: [] }), false, 'rien qui bouge');
  assert.equal(V.decisionVie(58, 0), 'garder');
  assert.equal(V.decisionVie(30, 0), 'baisser');
  assert.equal(V.decisionVie(30, 1), 'arreter');
  assert.equal(V.IPS_MIN, 50);
  assert.equal(V.QUALITES_VIE.length, 2);
});

test('encres : chaque effet à la manière de l\'encre, de jour comme de nuit', () => {
  const ids = ['topo', 'taille-douce', 'enseigne', 'carnet', 'codex'];
  const M = Object.fromEntries(ids.map((id) => [id, V.maniereVie(encreDe(id, 'jour'))]));
  assert.equal(M['taille-douce'].pluie, 'hachure');
  assert.ok(M['taille-douce'].trait.pluie >= 1.5, 'pas de filet fin en taille-douce');
  assert.equal(M.enseigne.pluie, 'craie');
  assert.equal(M.carnet.pluie, 'lavis');
  assert.equal(M.codex.eau, 'or');
  assert.equal(new Set(ids.map((id) => M[id].pluie)).size, 5, 'cinq pluies');
  for (const id of ids) {
    for (const mode of ['jour', 'nuit']) {
      const man = V.maniereVie(encreDe(id, mode));
      for (const [k, c] of Object.entries(man.couleurs)) assert.match(c, /^#[0-9A-F]{6}$/i, `${id} ${mode} ${k}`);
      for (const a of Object.values(man.alpha)) assert.ok(a > 0 && a <= 1);
      const nuit = V.voileNuit(L(23 * 60).voile ? { phase: 'night', voile: L(23 * 60).voile } : null, man);
      assert.ok(nuit && nuit.a > 0 && nuit.a <= 0.62, `${id} ${mode} nuit`);
      assert.equal(V.voileNuit({ phase: 'midday', voile: L(12 * 60).voile }, man), null);
    }
    assert.ok(V.voileNuit({ phase: 'night', voile: L(23 * 60).voile }, V.maniereVie(encreDe(id, 'nuit'))).a < V.voileNuit({ phase: 'night', voile: L(23 * 60).voile }, M[id]).a, `${id} : nuit plus légère sur l'encre de nuit`);
  }
});

test('calque fixe dans le SVG : sous les noms et le brouillard ; version fixe de la pluie ; rien dedans', () => {
  const e = encreDe('topo', 'jour');
  const prep = preparerVie(VILLE, { lumiere: L(21 * 60, PLUIE), mode: 'anime' });
  const svg = mapSvg(VILLE, { key: 'tv', view: 'player', vie: prep.svg, encre: e });
  const i = svg.indexOf('class="cvie"');
  assert.ok(i > 0);
  assert.ok(i < svg.indexOf('<text'), 'avant les noms');
  assert.match(svg, /data-ciel="pluie" data-moment="evening" data-mode="anime"/);
  assert.match(svg, /class="cvie-nuit"/);
  assert.match(svg, /class="cvie-carreau"/);
  assert.doesNotMatch(svg, /class="cvie-pluie"/, 'animée : la pluie tombe sur le canevas');
  const fixe = mapSvg(VILLE, { key: 'tv', view: 'player', vie: preparerVie(VILLE, { lumiere: L(21 * 60, PLUIE), mode: 'fixe' }).svg, encre: encreDe('taille-douce', 'jour') });
  assert.match(fixe, /class="cvie-pluie"/, 'version fixe : pluie gravée immobile');
  assert.match(fixe, /data-mode="fixe"/);
  // brouillard du joueur par-dessus la vie
  const brume = { ...VILLE, fogOn: true, rev: 'r'.repeat(VILLE.n / 2) + 'h'.repeat(VILLE.n / 2) };
  const sb = mapSvg(brume, { key: 'b', view: 'player', vie: preparerVie(brume, { lumiere: L(21 * 60, PLUIE), mode: 'anime' }).svg, encre: e });
  assert.ok(sb.indexOf('class="cvie"') < sb.indexOf('class="ct-fog"'));
  // souterrain sous la pluie, de nuit : ni nuit ni pluie
  const pd = preparerVie(DONJON, { lumiere: L(23 * 60, PLUIE), mode: 'fixe' });
  const sd = pd ? mapSvg(DONJON, { key: 'd', view: 'player', vie: pd.svg, encre: e }) : '';
  assert.doesNotMatch(sd, /cvie-nuit|cvie-pluie|cvie-ciel/);
  // le MJ a coupé la météo : rien du ciel ni de la nuit
  const pc = preparerVie(VILLE, { lumiere: L(23 * 60, PLUIE), board: { meteo: false }, mode: 'fixe' });
  const sc = pc ? mapSvg(VILLE, { key: 'c', view: 'player', vie: pc.svg, encre: e }) : '';
  assert.doesNotMatch(sc, /cvie-nuit|cvie-pluie/);
  // au soleil, les ombres des murs tournent (variables sur le <svg>)
  const so = mapSvg(VILLE, { key: 's', view: 'player', vie: preparerVie(VILLE, { lumiere: L(8 * 60, { sky: 'clear' }), mode: 'anime' }).svg, encre: e });
  assert.match(so, /class="ct-svg ct-sq cvie-soleil"/);
  assert.match(so, /--cvie-vx:-?\d/);
  // une image importée : pas de vie
  assert.equal(preparerVie(VILLE, { overlay: true }), null);
});

test('coût : une scène de ville se calcule vite et se garde d\'un rendu à l\'autre', () => {
  const grande = decode(generate({ type: 'town', taille: 'ville', seed: 'vie-grande', eau: 'riviere' }));
  const l = L(20 * 60, PLUIE);
  let t = performance.now();
  const a = preparerVie(grande, { lumiere: l, mode: 'anime' });
  const premier = performance.now() - t;
  t = performance.now();
  const b = preparerVie(grande, { lumiere: l, mode: 'anime' });
  assert.ok(performance.now() - t < 2, 'gardée');
  assert.equal(a.scene, b.scene);
  assert.ok(premier < 400, `${premier} ms`);
});

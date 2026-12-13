// 4.0 (chantier lieux-ville) : dessin des cartes de ville (sans navigateur) : chaque taille dans chaque encre (jour et
// nuit), même graine → même dessin, cache par carte et par encre, toits selon l'encre, noms de rues le long du tracé,
// habillage (échelle 3 m, légende « ville », FR/EN), vue d'un joueur sous le brouillard, temps de rendu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generate, modelToData } from '../../shared/mapgen.js';
import { decodeMap, projectMapData } from '../../shared/mapdata.js';
import { encreDe, toutesEncres } from '../../shared/encres.js';
import { TAILLES_VILLE } from '../../shared/ville.js';
import { mapSvg, cellsPath, cellsContour } from '../../web/src/views/_carte-render.js';
import { villeSvg, champEau } from '../../web/src/views/_carte-ville-dessin.js';
import { legende, echelleSvg, habillageHtml } from '../../web/src/views/_carte-habillage.js';

const modele = (taille, seed = 'dessin', o = {}) => { const m = decodeMap(modelToData(generate({ type: 'town', taille, seed, density: 0.5, ...o }))); m.fogOn = false; return m; };

test('ville : chaque taille dans chaque encre (jour et nuit), reproductible, sans NaN, encre posée sur le SVG', () => {
  for (const t of TAILLES_VILLE) {
    const m = modele(t);
    for (const { encre: e } of toutesEncres()) {
      const a = mapSvg(m, { key: `v-${t}`, view: 'full', encre: e });
      assert.match(a, new RegExp(`data-encre="${e.cle}"`));
      assert.match(a, /--vl-toit:#[0-9A-Fa-f]{6}/, `${t}/${e.cle} : couleurs de ville posées`);
      assert.match(a, /class="vl-toit"/, 'toits');
      assert.match(a, /class="vl-rue[ "]/, 'rues');
      assert.ok(!/NaN|undefined|Infinity/.test(a), `${t}/${e.cle} : pas de NaN`);
      assert.ok(!/class="c4-sol|class="c4-paroi/.test(a), `${t}/${e.cle} : pas le dessin des souterrains`);
      const b = mapSvg(m, { key: `w-${t}`, view: 'full', encre: e });
      assert.equal(b.replaceAll('w-', 'v-'), a, `${t}/${e.cle} : même carte, même dessin`);
    }
  }
});

test('ville : la manière des toits suit l’encre ; murailles, portes et ponts dessinés', () => {
  const m = modele('ville', 'encres', { eau: 'riviere' });
  const svg = (id, mode = 'jour') => villeSvg(m, encreDe(id, mode), { key: `m-${id}-${mode}`, showGm: true });
  const tout = (r) => r.fond + r.dessus;
  assert.match(tout(svg('taille-douce')), /class="vl-hach"/, 'taille-douce : versants hachurés');
  assert.match(tout(svg('enseigne')), /class="vl-tuile"/, 'enseigne : rangs de bardeaux');
  assert.match(tout(svg('carnet')), /class="vl-lavis-bord"/, 'carnet : lavis');
  assert.match(tout(svg('topo')), /class="vl-ombre"/, 'topo : ombre portée');
  assert.match(mapSvg(m, { key: 'm-td', encre: encreDe('taille-douce', 'jour') }), /--vl-ombre-f:0[;"]/, 'taille-douce : pas d’ombre en aplat');
  const r = svg('codex', 'nuit');
  assert.match(r.dessus, /class="vl-mur"/, 'muraille');
  assert.match(r.dessus, /class="vl-porte"/, 'portes');
  assert.match(r.dessus, /class="vl-pont"/, 'ponts');
  assert.match(r.etiquettes, /<textPath href="#m-codex-nuit[^"]*"/, 'noms de rues le long de leur tracé');
  // cache : même objet rendu deux fois, autre encre → autre dessin
  assert.equal(svg('codex', 'nuit'), r, 'deuxième appel servi par le cache');
  assert.ok(svg('topo').dessus.replaceAll('m-topo-jour', '') !== svg('taille-douce').dessus.replaceAll('m-taille-douce-jour', ''), 'autre manière, autre dessin');
  // une case repeinte change le dessin (le cache suit les cases)
  const m2 = { ...m, cells: m.cells.replace(/#/g, '.') };
  const vide = villeSvg(m2, encreDe('topo', 'jour'), { key: 'vide', showGm: true });
  assert.ok(!/class="vl-toit"/.test(vide.dessus), 'plus de toits sur des cases rendues au sol');
});

test('ville : étiquettes sans chevauchement (noms droits), noms échappés', () => {
  const m = modele('bourg', 'noms');
  m.labels.push({ id: 'x1', x: m.width / 2, y: m.height / 2, text: 'Rue <des> "Fous"', size: 1, k: 'pl' });
  const { etiquettes } = villeSvg(m, encreDe('topo', 'jour'), { key: 'noms', showGm: true });
  assert.ok(!/<des>/.test(etiquettes) && /&lt;des&gt;/.test(etiquettes), 'texte échappé');
  const boxes = [...etiquettes.matchAll(/<text class="vl-et(?: [^"]*)?" x="([\d.]+)" y="([\d.]+)" font-size="([\d.]+)"[^>]*>([^<]+)</g)].map((t) => { const fs = Number(t[3]); const w = t[4].length * fs * 0.56; return { x: Number(t[1]) - w / 2, y: Number(t[2]) - fs / 2, w, h: fs }; });
  assert.ok(boxes.length >= 3, `noms posés (${boxes.length})`);
  let n = 0;
  for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) if (boxes[a].x < boxes[b].x + boxes[b].w && boxes[a].x + boxes[a].w > boxes[b].x && boxes[a].y < boxes[b].y + boxes[b].h && boxes[a].y + boxes[a].h > boxes[b].y) n++;
  assert.ok(n <= 1, `${n} étiquettes se touchent`);
});

test('ville : habillage (échelle de 3 m, légende « ville », FR et EN)', () => {
  const m = modele('village', 'habillage', { eau: 'riviere' });
  const e = encreDe('topo', 'jour');
  assert.match(echelleSvg(m, e, { lang: 'fr' }), /soit 30 m/);
  assert.match(echelleSvg(m, e, { lang: 'en' }), /100 ft/);
  const leg = legende(m).map((x) => x.k);
  for (const k of ['v-maison', 'v-rue', 'v-pont', 'eau', 'v-champ']) assert.ok(leg.includes(k), `légende : ${k}`);
  assert.ok(!leg.includes('v-mur'), 'pas de muraille au village sans enceinte');
  assert.ok(!leg.includes('porte') && !leg.includes('esc'), 'pas la légende des souterrains');
  const fr = habillageHtml(m, e, { titre: m.ville.nom, lang: 'fr' }), en = habillageHtml(m, e, { titre: m.ville.nom, lang: 'en' });
  assert.match(fr, /Village/); assert.match(fr, /Maisons/);
  assert.match(en, /Village/); assert.match(en, /Houses/);
  assert.ok(legende(modele('ville', 'habillage')).some((x) => x.k === 'v-mur'), 'muraille en légende d’une ville');
});

test('brouillard d’une ville : un seul contour (aucune couture entre les rangées), même surface que les bandes', () => {
  const m = { kind: 'square', cols: 12, rows: 9, cell: 10, ox: 0, oy: 0 };
  const aire = (d) => [...d.matchAll(/M([^Z]+)Z/g)].reduce((s, x) => {
    const P = x[1].split('L').map((q) => q.trim().split(' ').map(Number));
    let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; }
    return s + a / 2;
  }, 0);
  const rect = (i) => { const c = i % 12, r = (i - c) / 12; return c >= 2 && c < 9 && r >= 1 && r < 7; };
  assert.equal(cellsContour(m, rect), 'M20 10L90 10L90 70L20 70Z', 'un rectangle de cases : quatre coins');
  const trou = (i) => rect(i) && i !== 4 * 12 + 5;
  const d = cellsContour(m, trou);
  assert.equal((d.match(/M/g) || []).length, 2, 'un trou : deux boucles');
  assert.equal(Math.abs(aire(d)), 7 * 6 * 100 - 100, 'surface (le trou tourne à l’envers)');
  // forme quelconque : même surface que les bandes
  const R = (i) => ((i * 7919) % 13) < 6;
  const bandes = [...cellsPath(m, R).matchAll(/M/g)].length;
  assert.ok(bandes > 0);
  let n = 0; for (let i = 0; i < 108; i++) if (R(i)) n++;
  assert.equal(Math.round(aire(cellsContour(m, R))), n * 100);
  assert.equal(cellsContour(m, () => false), '');
});

test('ville : un joueur sous le brouillard ne reçoit et ne voit que la partie révélée', () => {
  const g = generate({ type: 'town', taille: 'bourg', seed: 'joueur', density: 0.5 });
  const rev = g.rev.split('');
  for (let y = 30; y < 50; y++) for (let x = 40; x < 70; x++) rev[y * g.cols + x] = 'r';
  const data = projectMapData(modelToData({ ...g, rev: rev.join('') }, { fog: true }));
  const m = decodeMap(data);
  assert.ok(m.ville && m.ville.bat.length < g.ville.bat.length);
  const svg = mapSvg(m, { key: 'joueur', encre: encreDe('enseigne', 'nuit'), showGm: false });
  assert.ok(!/NaN|undefined/.test(svg));
  assert.ok(!svg.includes(g.ville.nom) || data.ville.nom === g.ville.nom, 'rien d’autre que la donnée projetée');
});

test('ville : performance — une ville murée se dessine en moins d’une seconde, puis revient du cache', () => {
  const m = modele('ville', 'grand', { eau: 'riviere', enceinte: 'muraille' });
  const e = encreDe('taille-douce', 'jour');
  let t = performance.now();
  mapSvg(m, { key: 'grande-ville', encre: e });
  const premier = performance.now() - t;
  t = performance.now();
  mapSvg(m, { key: 'grande-ville', encre: e });
  const second = performance.now() - t;
  assert.ok(premier < 1000, `premier rendu ${Math.round(premier)} ms`);
  assert.ok(second < premier / 3, `cache : ${Math.round(second)} ms contre ${Math.round(premier)} ms`);
});

test('ville : repères de lieux (icône par type, « Entrer » pour le MJ seulement)', async () => {
  // le module du client lit l'adresse de la page au chargement : un navigateur minimal suffit
  globalThis.location ??= { hash: '', pathname: '/', search: '' };
  globalThis.document ??= { documentElement: { lang: '' }, visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
  globalThis.window ??= { addEventListener() {}, removeEventListener() {} };
  // la relance périodique de la file d'écritures (api.js) ne doit pas retenir le processus de test
  const relance = globalThis.setInterval;
  globalThis.setInterval = (...a) => { const h = relance(...a); h.unref?.(); return h; };
  const { iconeLieu, estLieu, peutEntrer, boutonEntrer } = await import('../../web/src/views/_lieu-entrer.js');
  const pin = { id: 'p1', title: 'Le Pot d’Étain', data: { x: 0.5, y: 0.5, lieu: { type: 'taverne', variante: 'auberge', taille: 'moyenne', graine: 'g', nom: 'Le Pot d’Étain' } } };
  assert.equal(estLieu(pin), true);
  assert.equal(estLieu({ data: { x: 0, y: 0 } }), false);
  assert.equal(iconeLieu(pin.data.lieu), 'chope');
  assert.equal(iconeLieu({ type: 'boutique', variante: 'forge' }), 'enclume');
  assert.equal(iconeLieu({ type: 'chateau' }), 'castle');
  const outils = { icon: (n) => `<i data-i="${n}"></i>`, t: (k) => k, lang: 'fr' };
  const mj = { ...outils, role: 'gm' }, joueur = { ...outils, role: 'player' };
  assert.equal(peutEntrer(mj, pin), true);
  assert.equal(peutEntrer(joueur, pin), false);
  assert.match(boutonEntrer(mj, pin), /data-a="lv-entrer"/);
  assert.equal(boutonEntrer(joueur, pin), '');
});

test('eau : pas de flaque au pied des jetées ni des ponts ; la rivière passe sous chaque pont', () => {
  // 4.0 (finitions-3) : le dessin noyait toute case de terre du rectangle (élargi de deux cases) d'un pont ou d'une jetée
  // dont deux voisins opposés étaient de l'eau ou « sous le pont » : des flaques bordées d'un rivage derrière le quai du
  // port et au bout des ponts. Une case de terre n'est de l'eau dessinée que sous le tablier, à une case près.
  const pts = (fl) => { const o = []; for (let k = 0; k + 1 < fl.length; k += 2) o.push([fl[k], fl[k + 1]]); return o; };
  const d2 = (x, y, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1; const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2)); return (x - a[0] - dx * t) ** 2 + (y - a[1] - dy * t) ** 2; };
  let ponts = 0, jetees = 0;
  for (const [eau, seed] of [['cote', 'quai1'], ['cote', 'port'], ['riviere', 'pont2'], ['riviere', 'gue']]) {
    const m = modele('ville', seed, { eau });
    const S = m.cell, V = m.ville;
    const champ = champEau(m, V);
    const tabliers = [...(V.ponts || []).map((b) => ({ p: pts(b.p), w: b.w })), ...(V.jetees || []).map((j) => ({ p: pts(j.p), w: S * 1.3 }))];
    ponts += (V.ponts || []).length; jetees += (V.jetees || []).length;
    for (let i = 0; i < m.n; i++) {
      if (!champ[i] || m.cells[i] === '~') continue;
      const x = (i % m.cols + 0.5) * S, y = (Math.floor(i / m.cols) + 0.5) * S;
      const pres = tabliers.some((t) => t.p.some((q, k) => k > 0 && d2(x, y, t.p[k - 1], q) <= (t.w / 2 + S) ** 2));
      assert.ok(pres, `${eau}/${seed} : case de terre ${i % m.cols},${Math.floor(i / m.cols)} dessinée en eau loin de tout pont ou jetée`);
    }
    // sous chaque pont, la rivière continue : le milieu du tablier est de l'eau dessinée
    for (const b of V.ponts || []) {
      const [a, c] = pts(b.p), mx = (a[0] + c[0]) / 2, my = (a[1] + c[1]) / 2;
      assert.equal(champ[Math.floor(my / S) * m.cols + Math.floor(mx / S)], 1, `${eau}/${seed} : de l'eau sous le pont`);
    }
  }
  assert.ok(ponts > 0 && jetees > 0, `des ponts (${ponts}) et des jetées (${jetees}) vérifiés`);
});

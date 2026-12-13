// 4.0 (chantier lieux-batiments) : contenu d'un lieu (nom, personnel, carte des consommations aux prix du SRD 5.2.1,
// rumeurs, réglages de la boutique, fiche Markdown) et dessin des bâtiments dans les cinq encres (jour et nuit),
// reproductible, mis en cache par carte et par encre, sans rien du MJ pour les joueurs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contenuLieu, corpsLieu, menuTaverne, prix, PRIX_SRD, rumeursLieu, reglagesBoutique, personnelLieu, nomLieu } from '../../web/src/views/_lieu-contenu.js';
import { seeded } from '../../web/src/views/_mj-tables.js';
import { genererBatiment, TYPES_BATIMENT, VARIANTES, TAILLES } from '../../shared/lieux.js';
import { modelToData, generate } from '../../shared/mapgen.js';
import { decodeMap, projectMapData, rleEncode } from '../../shared/mapdata.js';
import { encreDe, toutesEncres } from '../../shared/encres.js';
import { mapSvg } from '../../web/src/views/_carte-render.js';
import { estBatiment, batimentSvg, chasseNom } from '../../web/src/views/_carte-batiment.js';
import { habillageHtml } from '../../web/src/views/_carte-habillage.js';
import { RULESETS } from '../../shared/rulesets.js';
import { SHOPS, SIZES, MARKUPS } from '../../web/src/views/_marchand-logic.js';

const FRENCH = /[éèêàçù]|\b(le|la|les|des|du|une|qui)\b/i;
const t = (k) => `«${k}»`;

test('contenu : reproductible par graine, français et anglais écrits nativement', () => {
  for (const type of TYPES_BATIMENT) for (const variante of VARIANTES[type]) {
    const o = { type, variante, taille: 'm', graine: 'lanterne', options: { cour: true } };
    const fr = contenuLieu({ ...o, lang: 'fr' });
    assert.deepEqual(contenuLieu({ ...o, lang: 'fr' }), fr, `${type}/${variante} : même graine, même contenu`);
    const en = contenuLieu({ ...o, lang: 'en' });
    assert.ok(fr.nom && en.nom, 'un nom');
    assert.ok(!FRENCH.test(`${en.nom} ${en.personnel.map((p) => `${p.role} ${p.trait} ${p.accroche}`).join(' ')} ${en.rumeurs.join(' ')}`), `anglais natif : ${en.nom}`);
    assert.ok(fr.personnel.length >= 2 && fr.personnel.length <= 3 && fr.personnel[0].chef, `${type} : tenancier et un ou deux employés`);
    assert.ok(fr.rumeurs.length >= 2 && fr.rumeurs.length <= 3, 'deux ou trois rumeurs');
    for (const p of fr.personnel) assert.ok(p.nom && p.role && p.trait && p.accroche);
  }
  const noms = new Set(['a', 'b', 'c', 'd'].map((g) => contenuLieu({ type: 'taverne', variante: 'taverne', taille: 'm', graine: g, lang: 'fr' }).nom));
  assert.ok(noms.size >= 3, 'autre graine, autre nom');
  // enseigne accordée (genre, élision)
  for (let k = 0; k < 40; k++) assert.match(nomLieu('taverne', 'taverne', 'fr', seeded(k)), /^(Au |À la |À l’)/);
  // pas de palefrenier sans cour ; rôle accordé au prénom (pas de « Bertil, serveuse »)
  for (let k = 0; k < 30; k++) {
    const ps = personnelLieu('taverne', 'taverne', 'fr', seeded(k), { cour: false });
    assert.ok(!ps.some((p) => /Palefreni/.test(p.role)), 'pas d’écurie sans cour');
  }
});

test('carte des consommations : prix du SRD 5.2.1 (« Food, Drink, and Lodging »), attribution jointe', () => {
  assert.equal(PRIX_SRD.biere.cp, 4); assert.equal(PRIX_SRD.pain.cp, 2); assert.equal(PRIX_SRD.fromage.cp, 10);
  assert.equal(PRIX_SRD.vin.cp, 20); assert.equal(PRIX_SRD.vinFin.cp, 1000);
  assert.deepEqual(PRIX_SRD.repas, { squalid: 1, poor: 2, modest: 10, comfortable: 20, wealthy: 30, aristocratic: 60 });
  assert.deepEqual(PRIX_SRD.sejour, { squalid: 7, poor: 10, modest: 50, comfortable: 80, wealthy: 200, aristocratic: 400 });
  assert.equal(prix(4, 'fr'), '4 pc'); assert.equal(prix(10, 'fr'), '1 pa'); assert.equal(prix(1000, 'fr'), '10 po');
  assert.equal(prix(4, 'en'), '4 CP'); assert.equal(prix(80, 'en'), '8 SP'); assert.equal(prix(200, 'en'), '2 GP');
  const auberge = menuTaverne('auberge', 'm', 'fr');
  assert.deepEqual(auberge.map((x) => x.prix), ['4 pc', '2 pc', '1 pa', '2 pa', '2 pa', '10 po', '8 pa']);
  assert.match(auberge.at(-1).nom, /^Séjour à l’auberge, par jour \(confortable\)$/);
  const petite = menuTaverne('taverne', 's', 'en');
  assert.deepEqual(petite.map((x) => `${x.nom} ${x.prix}`), ['Ale (mug) 4 CP', 'Bread (loaf) 2 CP', 'Cheese (wedge) 1 SP', 'Meal (Poor) 2 CP', 'Common wine (bottle) 2 SP']);
  const c = contenuLieu({ type: 'taverne', variante: 'taverne', taille: 'm', graine: 'x', lang: 'en' });
  assert.equal(c.attribution, RULESETS.srd52.attribution);
  assert.equal(contenuLieu({ type: 'taverne', variante: 'taverne', taille: 'm', graine: 'x', lang: 'fr' }).attribution, RULESETS.srd52.attributionFr);
  assert.equal(contenuLieu({ type: 'maison', variante: 'modeste', taille: 'm', graine: 'x', lang: 'fr' }).attribution, '', 'pas de carte, pas d’attribution');
});

test('rumeurs : la table « Rumeurs » du MJ d’abord, sinon les tables du Grimoire', () => {
  const tables = [{ title: 'Rumeurs', data: { rows: [{ text: 'Le pont s’effondre au premier gel' }, { text: 'Un loup parle aux bergers' }, { text: 'La meunière cache un trésor' }] } }];
  const r = rumeursLieu('fr', seeded(3), tables);
  assert.ok(r.length >= 2 && r.every((x) => tables[0].data.rows.some((row) => row.text === x)), r.join(' | '));
  const sans = rumeursLieu('fr', seeded(3), []);
  assert.ok(sans.every((x) => /jure qu/.test(x)), sans.join(' | '));
  assert.ok(!sans.some((x) => /que [aeiouéè]/i.test(x)), 'élision : « jure qu’un… »');
});

test('boutique : réglages du marchand du Grimoire selon la variante et la taille', () => {
  for (const v of VARIANTES.boutique) for (const tl of ['s', 'm', 'l']) {
    const r = reglagesBoutique(v, tl);
    assert.ok(SHOPS.includes(r.kind) && SIZES.includes(r.size) && r.markup in MARKUPS, `${v}/${tl}`);
  }
  assert.equal(reglagesBoutique('forge', 'm').kind, 'smith');
  assert.equal(reglagesBoutique('apothicaire', 'm').kind, 'alchemist');
  assert.equal(reglagesBoutique('curiosites', 'l').kind, 'arcane');
  assert.equal(contenuLieu({ type: 'boutique', variante: 'forge', taille: 's', graine: 'x', lang: 'fr' }).boutique.size, 'village');
});

test('fiche du lieu : Markdown du Grimoire (liens [[entry:…]], listes), sans tableau ni HTML', () => {
  const c = contenuLieu({ type: 'taverne', variante: 'auberge', taille: 'm', graine: 'x', lang: 'fr' });
  const md = corpsLieu(c, t, { cartes: [{ id: 'carteRdc0001', nom: 'Rez | [de] chaussée' }], pnj: c.personnel.map((p, k) => ({ id: `pnj00000000${k}`, nom: p.nom })), boutique: null });
  assert.match(md, /\[\[entry:carteRdc0001\|Rez {2}de chaussée\]\]/);
  assert.match(md, /## «lieu\.body\.people»/);
  assert.match(md, /## «lieu\.body\.menu»\n- Bière \(pichet\) — \*\*4 pc\*\*/);
  assert.match(md, /## «lieu\.body\.rumors»/);
  assert.ok(md.includes(`[[entry:pnj000000000|${c.personnel[0].nom}]]`));
  assert.ok(!/\|\s*---|<\w/.test(md), 'ni tableau ni HTML');
  const b = corpsLieu(contenuLieu({ type: 'boutique', variante: 'forge', taille: 'm', graine: 'x', lang: 'en' }), t, { boutique: { id: 'boutique0001', titre: 'Stock' } });
  assert.match(b, /## «lieu\.body\.stock»\n\n\[\[entry:boutique0001\|Stock\]\]/);
});

test('dessin : chaque type dans chaque encre (jour et nuit), reproductible, sans NaN ; joueurs sans rien du MJ', () => {
  const res = genererBatiment({ type: 'taverne', variante: 'auberge', taille: 'm', graine: 'dessin', options: { cave: true, etage: true, cour: true } });
  const autres = [['boutique', 'curiosites'], ['maison', 'aisee'], ['temple', 'temple']].map(([type, variante]) => genererBatiment({ type, variante, taille: 'm', graine: 'dessin' }));
  const modeles = [...res.niveaux, ...autres.map((r) => r.niveaux.find((x) => x.n === 0))].map((nv) => { const m = decodeMap(modelToData(nv.model, { fog: false })); return m; });
  for (const m of modeles) assert.ok(estBatiment(m), 'reconnu comme bâtiment');
  assert.ok(!estBatiment(decodeMap(modelToData(generate({ type: 'dungeon', cols: 30, rows: 20, seed: 's' })))), 'un donjon n’est pas un bâtiment');
  for (const { encre: e } of toutesEncres()) {
    for (const [k, m] of modeles.entries()) {
      const a = mapSvg(m, { key: `lb-${k}`, view: 'full', encre: e });
      assert.ok(!/NaN|undefined/.test(a), `${e.cle} : pas de NaN`);
      assert.match(a, /class="bt-mur/, `${e.cle} : murs épais`);
      assert.match(a, /class="bt-nom/, `${e.cle} : noms des pièces`);
      const b = mapSvg(m, { key: `lb2-${k}`, view: 'full', encre: e });
      assert.equal(b.replaceAll('lb2-', 'lb-'), a, `${e.cle} : même carte, même dessin`);
    }
  }
  // cache par carte et par encre : le même objet tant que rien ne change
  const m = modeles[1];
  const jour = encreDe('carnet', 'jour'), nuit = encreDe('carnet', 'nuit');
  const x1 = batimentSvg(m, jour, { key: 'cache' }), x2 = batimentSvg(m, jour, { key: 'cache' });
  assert.equal(x1, x2, 'même dessin servi du cache');
  assert.notEqual(batimentSvg(m, nuit, { key: 'cache' }), x1, 'autre encre, autre dessin');
  // vue des joueurs : la cachette (pièce du MJ) n'est pas nommée, la porte secrète est un mur
  const cave = decodeMap(projectMapData(modelToData(res.niveaux.find((x) => x.n === -1).model, { fog: false })));
  const mj = mapSvg(decodeMap(modelToData(res.niveaux.find((x) => x.n === -1).model, { fog: false })), { key: 'cave-mj', view: 'full', encre: jour });
  const joueur = mapSvg(cave, { key: 'cave-j', view: 'player', encre: jour });
  const cachette = res.pieces.find((p) => p.n === -1 && p.gm);
  assert.ok(cachette, 'la cave a une cachette du MJ');
  {
    assert.ok(mj.includes(cachette.nom.toUpperCase()) || mj.includes(cachette.nom), 'le MJ voit la cachette');
    assert.ok(!joueur.includes(cachette.nom) && !joueur.includes(cachette.nom.toUpperCase()), 'les joueurs ne la voient pas nommée');
  }
  assert.ok(!/class="bt-sec/.test(joueur), 'aucune porte secrète dessinée pour les joueurs');
  // brouillard : le nom d'une pièce à moitié levée ne s'écrit pas (jamais coupé) ; pièce entière levée : il s'écrit
  const rdc = modelToData(res.niveaux.find((x) => x.n === 0).model, { fog: true });
  const salle = rdc.rooms.reduce((a, x) => (x.w * x.h > a.w * a.h ? x : a));
  const nom = rdc.labels.find((l) => l.k === 'p' && l.text === salle.name);
  assert.ok(nom, 'la grande salle est nommée');
  const lever = (moitie) => {
    const { cols, rows } = rdc.grid;
    const rev = Array.from({ length: cols * rows }, (_, i) => {
      const c = i % cols, r = Math.floor(i / cols);
      const dans = c >= salle.x - 1 && c <= salle.x + salle.w && r >= salle.y - 1 && r <= salle.y + salle.h;
      return dans && (!moitie || c * rdc.grid.cell < nom.x) ? 'r' : 'h'; // à moitié : la coupure passe sous le nom
    }).join('');
    const v = decodeMap(projectMapData({ ...rdc, fog: { on: true, rev: rleEncode(rev) } }));
    return mapSvg(v, { key: `brume-${moitie}`, view: 'player', encre: jour });
  };
  assert.ok(lever(false).includes(`btn-${nom.id}"`), 'pièce levée : son nom');
  const moitie = lever(true);
  assert.ok(!moitie.includes(`btn-${nom.id}"`), 'pièce à moitié levée : pas de nom coupé');
  // murs et portes au bord du brouillard : redessinés par-dessus son bord doux (la porte fermée se voit)
  const brume = moitie.indexOf('<g class="bt-brume">');
  assert.ok(brume > moitie.indexOf('class="ct-fog"') && moitie.indexOf('class="bt-mur"', brume) > brume, 'murs sur le brouillard');
  assert.ok(!mj.includes('bt-brume'), 'MJ : rien à redessiner');
});

test('dessin : un bâtiment se dessine en quelques millisecondes', () => {
  const res = genererBatiment({ type: 'taverne', variante: 'auberge', taille: 'l', graine: 'mesure', options: { cave: true, etage: true, cour: true } });
  const m = decodeMap(modelToData(res.niveaux.find((x) => x.n === 0).model, { fog: false }));
  const e = encreDe('taille-douce', 'nuit');
  mapSvg(m, { key: 'chauffe', encre: e });
  const durees = [];
  for (let k = 0; k < 5; k++) { const m2 = { ...m, labels: m.labels.map((l) => ({ ...l, id: `${l.id}${k}` })) }; const t0 = performance.now(); mapSvg(m2, { key: `perf${k}`, encre: e }); durees.push(performance.now() - t0); }
  durees.sort((a, b) => a - b);
  assert.ok(durees[2] < 150, `médiane ${durees[2].toFixed(1)} ms`);
});

test('cartouche : le nom d’un lieu tient dans le cartouche de chaque encre (chasse mesurée de la serif de chaque apparence), jamais coupé', () => {
  const res = genererBatiment({ type: 'taverne', variante: 'taverne', taille: 'm', graine: 'cartouche' });
  const m = decodeMap(modelToData(res.niveaux.find((x) => x.n === 0).model, { fog: false }));
  const largeur = (h) => Number(/class="c4-hab-cart" viewBox="0 0 ([\d.]+)/.exec(h)[1]);
  const titre = 'Au Tonneau Hurlant';
  // 4.0 premium (premium-ecrans) : le titre du cartouche prend la serif de l'apparence, en graisse 700. Chasse moyenne de
  // ce titre mesurée dans Chrome (largeur / (lettres × corps)) : Literata .576, Piazzolla .521, Alegreya .473,
  // Brygada 1918 .544 (plus la lettrine rubriquée d'Arcanes, 1,45 fois), Libre Caslon Text .588. Avant la charte,
  // l'enseigne seule avait une police de titre large (.77) : le test d'origine ne portait que sur elle.
  const MESURE = { topo: 0.576, enseigne: 0.521, carnet: 0.473, codex: 0.544, 'taille-douce': 0.588 };
  const w = {};
  for (const [id, em] of Object.entries(MESURE)) {
    for (const mode of ['jour', 'nuit']) {
      const l = largeur(habillageHtml(m, encreDe(id, mode), { titre, lang: 'fr' }));
      const besoin = titre.length * 18 * em + (id === 'codex' ? 0.45 * 0.7 * 18 : 0) + 14;
      assert.ok(l >= besoin, `${id} ${mode} : ${l} < ${besoin.toFixed(1)}`);
      assert.ok(l <= besoin + 80, `${id} ${mode} : ${l}, cartouche trop large pour ce titre`);
      w[id] = l;
    }
    const long = habillageHtml(m, encreDe(id, 'jour'), { titre: 'À la Lanterne du Vieux Pont des Tanneurs et des Teinturiers', lang: 'fr' });
    assert.match(long, /class="c4-ctit"[^>]*textLength="[\d.]+" lengthAdjust="spacingAndGlyphs"/, `${id} : trop long, resserré, pas coupé`);
  }
  assert.ok(w['taille-douce'] > w.carnet, 'la serif la plus large (Estampe) a un cartouche plus large que la plus étroite (Sylve)');
});

// 4.0 (finitions-3) : largeur réelle de noms de pièces, mesurée dans Chrome (getComputedTextLength, en em) avec les polices
// de web/fonts au style du nom de chaque encre (topo : capitales espacées de 0,08 em, 600 ; taille-douce et codex :
// italique 600 ; enseigne et carnet : 700), le 13 déc. 2026. « Bedroom 5 » (Arcanes, anglais) débordait de sa chambre.
const LARGEUR_CHROME = {
  topo: { 'Bedroom 5': 6.77, 'Chambre du patron': 12.93, Dortoir: 5.43, Couloir: 5.37, Washroom: 7.04, 'Salle commune': 10.21, 'Owner’s room': 9.3 },
  'taille-douce': { 'Bedroom 5': 5.06, 'Chambre du patron': 9.23, Dortoir: 3.51, Couloir: 3.59, Washroom: 5.05, 'Salle commune': 7.16, 'Owner’s room': 6.67 },
  enseigne: { 'Bedroom 5': 4.96, 'Chambre du patron': 8.73, Dortoir: 3.36, Couloir: 3.36, Washroom: 5.02, 'Salle commune': 6.97, 'Owner’s room': 6.36 },
  carnet: { 'Bedroom 5': 4.49, 'Chambre du patron': 8.12, Dortoir: 3.17, Couloir: 3.14, Washroom: 4.6, 'Salle commune': 6.35, 'Owner’s room': 5.94 },
  codex: { 'Bedroom 5': 4.86, 'Chambre du patron': 8.75, Dortoir: 3.29, Couloir: 3.36, Washroom: 4.88, 'Salle commune': 6.83, 'Owner’s room': 6.14 },
};

test('noms des pièces : chasse estimée jamais plus étroite que le rendu réel de la serif de chaque encre, ni beaucoup plus large', () => {
  for (const [encre, L] of Object.entries(LARGEUR_CHROME)) {
    for (const [t0, reel] of Object.entries(L)) {
      const t = encre === 'topo' ? t0.toLocaleUpperCase('fr') : t0;
      const est = chasseNom(encre, t);
      assert.ok(est >= reel, `${encre} « ${t} » : estimé ${est.toFixed(2)} em < réel ${reel} em (déborderait)`);
      assert.ok(est <= reel * 1.25, `${encre} « ${t} » : estimé ${est.toFixed(2)} em, bien plus large que le réel ${reel} em`);
    }
  }
  assert.ok(chasseNom('codex', 'Bedroom 5') > 9 * 0.52, 'l’ancienne chasse d’Arcanes (0,52 em la lettre) était trop étroite');
});

test('noms des pièces : jamais sur un mur (tous les bâtiments, deux langues, cinq encres) ; couloir étroit : écrit le long du couloir', () => {
  const ids = [...new Set(toutesEncres().map((x) => x.apparence))];
  assert.equal(ids.length, 5);
  const unesc = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  const fautes = [];
  let noms = 0, tournes = 0, k = 0;
  for (const lang of ['fr', 'en']) for (const type of TYPES_BATIMENT) for (const variante of VARIANTES[type]) for (const taille of TAILLES) {
    const res = genererBatiment({ type, variante, taille, graine: `murs-${k++}`, lang, options: { cave: true, etage: true, cour: true } });
    for (const nv of res.niveaux) {
      const m = decodeMap(modelToData(nv.model, { fog: false }));
      const S = m.cell, pl = m.plan, e = S * 0.075; // demi-épaisseur d'un mur intérieur
      const murs = [];
      for (let r = 0; r <= m.rows; r++) for (let c = 0; c < m.cols; c++) { const ch = pl.eh[r * m.cols + c]; if (ch && ch !== '_') murs.push([m.ox + c * S, m.oy + r * S - e, m.ox + (c + 1) * S, m.oy + r * S + e]); }
      for (let r = 0; r < m.rows; r++) for (let c = 0; c <= m.cols; c++) { const ch = pl.ev[r * (m.cols + 1) + c]; if (ch && ch !== '_') murs.push([m.ox + c * S - e, m.oy + r * S, m.ox + c * S + e, m.oy + (r + 1) * S]); }
      for (let i = 0; i < m.cols * m.rows; i++) if (m.cells[i] === '#') { const c = i % m.cols, r = (i - c) / m.cols; murs.push([m.ox + c * S, m.oy + r * S, m.ox + (c + 1) * S, m.oy + (r + 1) * S]); }
      for (const id of ids) {
        const svg = mapSvg(m, { key: `mu${k}-${nv.n}-${id}`, view: 'full', encre: encreDe(id, 'jour') });
        for (const [, attrs, txt] of svg.matchAll(/<text class="bt-nom[^"]*"([^>]*)>([^<]*)<\/text>/g)) {
          noms++;
          const a = (n) => { const v = new RegExp(` ${n}="([^"]+)"`).exec(attrs); return v ? v[1] : null; };
          const x = Number(a('x')), y = Number(a('y')), fs = Number(a('font-size'));
          const w = Number(a('textLength')) || chasseNom(id, unesc(txt)) * fs, h = fs * 0.76; // capitales et bas de casse, sans jambages
          const tourne = /rotate\(-90 /.test(a('transform') || '');
          if (tourne) tournes++;
          const [bw, bh] = tourne ? [h, w] : [w, h];
          const B = [x - bw / 2, y - bh / 2, x + bw / 2, y + bh / 2];
          const mur = murs.find((M) => M[0] < B[2] && M[2] > B[0] && M[1] < B[3] && M[3] > B[1]);
          if (mur) fautes.push(`${lang}/${type}/${variante}/${taille} niveau ${nv.n} ${id} : « ${unesc(txt)} »${tourne ? ' (tourné)' : ''}`);
        }
      }
    }
  }
  assert.ok(noms > 5000, `${noms} noms`);
  assert.deepEqual(fautes, [], `${fautes.length} noms sur un mur :\n${fautes.slice(0, 20).join('\n')}`);
  assert.ok(tournes > 0, 'le passage secret d’un château (couloir d’une case de large) est écrit le long du couloir');
});

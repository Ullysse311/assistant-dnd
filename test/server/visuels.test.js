// Visuels des fiches de règles (4.0, chantier visuels) : base d'icônes complète, visuels du MJ, propositions des
// joueurs, visibilité qui suit la fiche, permissions côté serveur.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, party } from './helpers.js';
import { iconeDe, iconesCitees, GENRES_VISUELS, recadrage, nettoyerCredit, visibleDuJoueur, AUTEURS, degatsDe } from '../../shared/visuels.js';
import { RULESET_IDS, dataDir } from '../../shared/rulesets.js';
import { render } from '../../server/services/notifications.js';
import { connectAs, mcpClient, textOf } from './mcp-helpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ICONES = path.join(ROOT, 'web', 'icones');
const credits = JSON.parse(fs.readFileSync(path.join(ICONES, 'credits.json'), 'utf8'));

// ------------------------------------------------------------ base d'icônes (sans serveur)
test('chaque fiche de chaque version de règles a une icône livrée, avec son auteur', () => {
  const read = (rs, f) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'web', 'data', dataDir(rs) || '', f), 'utf8')); } catch { return null; } };
  let n = 0;
  for (const rs of RULESET_IDS) {
    const c = read(rs, 'srd-classes.json') || {};
    const parts = { sort: read(rs, 'srd-sorts.json'), monstre: read(rs, 'srd-monstres.json'), objet: read(rs, 'srd-objets.json'), equipement: read(rs, 'srd-equipement.json'),
      classe: c.classes, sousclasse: c.subclasses, don: c.feats, espece: c.species, historique: c.backgrounds, maitrise: c.masteries, propriete: c.wprops, poison: c.poisons };
    for (const r of read(rs, 'srd-regles.json') || []) (parts[r.k || 'regle'] ||= []).push(r);
    for (const [kind, list] of Object.entries(parts)) {
      for (const rec of list || []) {
        const ic = iconeDe(kind, rec);
        assert.ok(ic && fs.existsSync(path.join(ICONES, `${ic}.svg`)), `${rs} ${kind}:${rec.id} → ${ic}`);
        n++;
      }
    }
  }
  assert.ok(n > 4000, `${n} fiches vérifiées`);
  // seules les icônes utiles sont livrées, chacune avec un auteur connu (4.0.2 : croquis originaux dans web/icones/croquis/)
  const files = [...fs.readdirSync(ICONES).filter((f) => f.endsWith('.svg')).map((f) => f.slice(0, -4)),
    ...fs.readdirSync(path.join(ICONES, 'croquis')).filter((f) => f.endsWith('.svg')).map((f) => `croquis/${f.slice(0, -4)}`)].sort();
  assert.deepEqual(files, iconesCitees());
  for (const ic of files) assert.ok(AUTEURS[credits[ic]], `auteur de ${ic}`);
  // teintables : aucune couleur, aucun fond, la forme dans #i
  for (const ic of files.slice(0, 40)) { const s = fs.readFileSync(path.join(ICONES, `${ic}.svg`), 'utf8'); assert.match(s, /<g id="i">/); assert.doesNotMatch(s, /fill=|M0 0h512v512H0z/); }
});

test('correspondances précises, puis par type, catégorie, école ou dégâts', () => {
  // 4.0.2 (visuels-fideles) : le hibours a son croquis original, plus la tête d'ours d'un autre animal
  assert.equal(iconeDe('monstre', { n: 'Owlbear', ty: 'monstrosity' }), 'croquis/hibours');
  assert.equal(iconeDe('monstre', { n: 'Goblin Warrior', ty: 'fey' }), 'goblin-head');
  assert.equal(iconeDe('monstre', { n: 'Zzz Inconnu', ty: 'undead' }), 'skull-crossed-bones');
  assert.equal(iconeDe('monstre', { n: 'Zzz', ty: 'swarm of tiny beasts' }), 'bee');
  assert.equal(iconeDe('objet', { n: 'Bag of Holding', cat: 'Wondrous Items' }), 'swap-bag');
  assert.equal(iconeDe('objet', { n: 'Zzz', cat: 'Potions' }), 'potion-ball');
  assert.equal(iconeDe('equipement', { n: 'Longsword', cat: ['Martial Melee Weapons', 'Weapons'] }), 'broadsword');
  assert.equal(iconeDe('equipement', { n: 'Zzz', cat: ['Musical Instruments', 'Tools'] }), 'lyre');
  assert.equal(iconeDe('sort', { n: 'Fireball', sch: 'Evocation' }), 'fireball');
  assert.equal(iconeDe('sort', { n: 'Zzz', sch: 'Evocation', d: 'Each creature takes 3d6 Cold damage and 1d6 Cold damage.' }), 'ice-bolt');
  assert.equal(iconeDe('sort', { n: 'Zzz', sch: 'Divination', d: '' }), 'crystal-eye');
  assert.equal(iconeDe('aptitude', { n: 'Rage', cls: 'Barbarian' }), 'barbarian');
  assert.equal(iconeDe('inconnu', {}), 'scroll-unfurled');
  for (const k of GENRES_VISUELS) assert.ok(iconeDe(k, {}), k);
  assert.equal(degatsDe('2d6 Fire damage, then 1d6 Acid damage and 1d4 Acid damage'), 'acid');
});

test('recadrage, crédit et visibilité (logique pure)', () => {
  assert.deepEqual(recadrage(2000, 1000, { cadre: 'carre', max: 512 }), { sx: 500, sy: 0, sw: 1000, sh: 1000, w: 512, h: 512 });
  assert.deepEqual(recadrage(800, 600, { cadre: 'entier', max: 1024 }), { sx: 0, sy: 0, sw: 800, sh: 600, w: 800, h: 600 });
  assert.equal(nettoyerCredit({ source: 'javascript:alert(1)' }).error, 'source');
  assert.equal(nettoyerCredit({ source: 'https://commons.wikimedia.org/x' }).error, 'credit');
  assert.equal(nettoyerCredit({ credit: 'A', source: 'commons.wikimedia.org/x', license: 'cc-by' }).data.source, 'https://commons.wikimedia.org/x');
  assert.equal(nettoyerCredit({ license: 'pirate' }).error, 'license');
  const v = { status: 'active', showPlayers: true };
  assert.equal(visibleDuJoueur(v, {}), true);
  for (const f of [{ hidden: true }, { draft: true }, { statsHidden: true }]) assert.equal(visibleDuJoueur(v, f), false);
  assert.equal(visibleDuJoueur({ ...v, showPlayers: false }, {}), false);
  assert.equal(visibleDuJoueur({ ...v, status: 'pending' }, {}), false);
});

test('notification de visuel en français et en anglais', () => {
  const p = { action: 'refused', by: 'Noah', name: { en: 'Bag of Holding', fr: 'Sac sans fond' }, reason: 'trop sombre' };
  assert.match(render('visual', p, 'fr').title, /Sac sans fond/);
  assert.match(render('visual', p, 'fr').body, /trop sombre/);
  assert.doesNotMatch(render('visual', p, 'en').title, /Sac/);
});

// ------------------------------------------------------------ service (HTTP)
let srv, P;
before(async () => { srv = await startServer(); P = await party(srv); });
after(async () => { await srv.close(); });
const C = (p) => `/api/campaigns/${P.cid}${p}`;
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
async function upload(client, { buf = PNG, type = 'image/png', name = 'image.png', visibility = 'private' } = {}) {
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type }), name);
  fd.append('visibility', visibility);
  const r = await fetch(srv.base + C('/assets'), { method: 'POST', headers: { cookie: client.cookie, 'x-grimoire': '1' }, body: fd });
  assert.equal(r.status, 201, await r.clone().text());
  return (await r.json()).id;
}
const image = (client, url) => fetch(srv.base + url, { headers: { cookie: client.cookie } });

test('carte des icônes de la campagne : version de règles et contenu maison', async () => {
  await P.gm.post(C('/homebrew'), { kind: 'monstre', data: { n: 'Spectre des brumes', ty: 'undead', sz: 'Medium', cr: 1 }, published: true });
  const r = await P.julien.get(C('/visuels/icones'));
  assert.equal(r.status, 200);
  const { icons, by, map } = r.body;
  assert.equal(icons[map.monstre.owlbear], 'croquis/hibours');
  assert.equal(icons[map.monstre['hb-spectre-des-brumes']], 'spectre');
  assert.ok(by.every((a) => a), 'auteur de chaque icône');
  assert.ok(Object.keys(map.sort).length > 300 && Object.keys(map.objet).length > 200);
});

test('le MJ pose, cache, remplace et retire le visuel d’un monstre ; le joueur le voit selon la fiche', async () => {
  const asset = await upload(P.gm, { visibility: 'gm' });
  // un joueur ne pose pas un visuel avec le fichier du MJ ; un invité ne propose rien
  assert.equal((await P.julien.post(C('/visuels'), { kind: 'monstre', ref: 'owlbear', assetId: asset })).status, 404);
  assert.equal((await P.guest.post(C('/visuels'), { kind: 'monstre', ref: 'owlbear', assetId: asset })).status, 403);
  // crédit vérifié comme un portrait du wiki
  assert.equal((await P.gm.post(C('/visuels'), { kind: 'monstre', ref: 'owlbear', assetId: asset, source: 'http://exemple.org/x' })).status, 400);
  assert.equal((await P.gm.post(C('/visuels'), { kind: 'monstre', ref: 'pas-un-monstre', assetId: asset })).status, 404);
  const v = await P.gm.post(C('/visuels'), { kind: 'monstre', ref: 'owlbear', assetId: asset, alt: 'Un hibours', credit: 'Moi', license: 'own' });
  assert.equal(v.status, 201, v.text);
  assert.equal(v.body.status, 'active');
  // statistiques des monstres « toujours » : le joueur voit le visuel et son fichier (réservé au MJ par lui-même)
  await P.gm.patch(C(''), { settings: { srdStats: 'always' } });
  let l = (await P.julien.get(C('/visuels'))).body;
  assert.deepEqual(l.items.map((x) => x.ref), ['owlbear']);
  assert.equal(l.items[0].credit, 'Moi');
  assert.equal(l.items[0].proposedBy, undefined, 'champs du MJ non envoyés');
  assert.equal((await image(P.julien, v.body.url)).status, 200);
  assert.equal((await image(P.julien, `/api/campaigns/${P.cid}/assets/${asset}`)).status, 404, 'le fichier seul reste au MJ');
  // le joueur ne gère pas les visuels
  assert.equal((await P.julien.patch(C(`/visuels/${v.body.id}`), { showPlayers: false })).status, 403);
  assert.equal((await P.julien.del(C(`/visuels/${v.body.id}`))).status, 403);
  // statistiques cachées : le visuel aussi
  await P.gm.patch(C(''), { settings: { srdStats: 'never' } });
  assert.equal((await P.julien.get(C('/visuels'))).body.items.length, 0);
  assert.equal((await image(P.julien, v.body.url)).status, 404);
  await P.gm.patch(C(''), { settings: { srdStats: 'always' } });
  // fiche masquée par le MJ : le visuel aussi
  await P.gm.put(C('/reference/monstre/owlbear/hidden'), { hidden: true });
  assert.equal((await P.julien.get(C('/visuels'))).body.items.length, 0);
  await P.gm.put(C('/reference/monstre/owlbear/hidden'), { hidden: false });
  // « montrer aux joueurs » : non
  assert.equal((await P.gm.patch(C(`/visuels/${v.body.id}`), { showPlayers: false })).body.showPlayers, false);
  assert.equal((await P.julien.get(C('/visuels'))).body.items.length, 0);
  assert.equal((await image(P.julien, v.body.url)).status, 404);
  assert.equal((await P.gm.get(C('/visuels'))).body.items.length, 1, 'le MJ le voit toujours');
  await P.gm.patch(C(`/visuels/${v.body.id}`), { showPlayers: true });
  // remplacer : l'ancien passe à « remplacé », un seul visuel affiché
  const v2 = await P.gm.post(C('/visuels'), { kind: 'monstre', ref: 'owlbear', assetId: await upload(P.gm) });
  assert.equal(v2.status, 201);
  l = (await P.gm.get(C('/visuels'))).body;
  assert.deepEqual(l.items.map((x) => x.id), [v2.body.id]);
  // retirer : l'icône revient
  assert.equal((await P.gm.del(C(`/visuels/${v2.body.id}`))).status, 200);
  assert.equal((await P.julien.get(C('/visuels'))).body.items.length, 0);
});

test('un joueur propose, le MJ est notifié et accepte : les deux le voient ; refus avec motif ; acceptées d’office', async () => {
  const mine = await upload(P.julien);
  // pas avec le fichier d'un autre joueur ni un PDF
  assert.equal((await P.remy.post(C('/visuels'), { kind: 'objet', ref: 'bag-of-holding', assetId: mine })).status, 404);
  const pdf = await upload(P.julien, { buf: Buffer.from('%PDF-1.4\n%âãÏÓ\n1 0 obj\n'), type: 'application/pdf', name: 'x.pdf' });
  assert.equal((await P.julien.post(C('/visuels'), { kind: 'objet', ref: 'bag-of-holding', assetId: pdf })).status, 400);
  const p = await P.julien.post(C('/visuels'), { kind: 'objet', ref: 'bag-of-holding', assetId: mine, credit: 'Julien', license: 'own' });
  assert.equal(p.status, 201, p.text);
  assert.equal(p.body.status, 'pending');
  // le MJ voit la proposition, le fichier aussi ; l'autre joueur ne la voit pas
  assert.equal((await P.gm.get(C('/visuels'))).body.pending, 1);
  assert.equal((await image(P.gm, p.body.url)).status, 200);
  assert.equal((await image(P.julien, p.body.url)).status, 200, 'le joueur voit sa proposition');
  assert.equal((await image(P.remy, p.body.url)).status, 404);
  assert.equal((await P.remy.get(C('/visuels/propositions'))).body.items.length, 0);
  const notifs = (await P.gm.get(`/api/notifications?campaignId=${P.cid}`)).body.items || [];
  assert.ok(notifs.some((n) => n.kind === 'visual' && n.payload.action === 'proposed' && n.payload.ref === 'bag-of-holding'), JSON.stringify(notifs.map((n) => n.kind)));
  // seul le MJ décide
  assert.equal((await P.julien.post(C(`/visuels/${p.body.id}/decision`), { accept: true })).status, 403);
  const ok = await P.gm.post(C(`/visuels/${p.body.id}/decision`), { accept: true });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.status, 'active');
  assert.equal((await P.gm.post(C(`/visuels/${p.body.id}/decision`), { accept: false })).status, 409);
  for (const c of [P.gm, P.julien, P.remy]) assert.ok((await c.get(C('/visuels'))).body.items.some((x) => x.ref === 'bag-of-holding'));
  const jn = (await P.julien.get(`/api/notifications?campaignId=${P.cid}`)).body.items || [];
  assert.ok(jn.some((n) => n.kind === 'visual' && n.payload.action === 'accepted'));
  // le fichier est passé à la campagne : le joueur ne peut plus le supprimer
  assert.ok([403, 404].includes((await P.julien.del(C(`/assets/${mine}`))).status));
  // une fiche qui a déjà un visuel visible : pas de proposition
  assert.equal((await P.remy.post(C('/visuels'), { kind: 'objet', ref: 'bag-of-holding', assetId: await upload(P.remy) })).status, 409);
  // refus avec motif, gardé dans l'historique du joueur
  const p2 = await P.remy.post(C('/visuels'), { kind: 'sort', ref: 'fireball', assetId: await upload(P.remy) });
  assert.equal((await P.gm.post(C(`/visuels/${p2.body.id}/decision`), { accept: false, reason: 'Trop sombre' })).status, 200);
  const h = (await P.remy.get(C('/visuels/propositions'))).body.items;
  assert.equal(h[0].status, 'refused');
  assert.equal(h[0].reason, 'Trop sombre');
  assert.equal(h[0].name.en, 'Fireball');
  assert.equal((await P.gm.get(C('/visuels/propositions'))).body.items.length, 2, 'le MJ voit tout l’historique');
  // propositions acceptées d'office (réglage du MJ)
  assert.equal((await P.julien.put(C('/visuels/reglage'), { autoAccept: true })).status, 403);
  assert.equal((await P.gm.put(C('/visuels/reglage'), { autoAccept: true })).body.autoAccept, true);
  assert.equal((await P.gm.patch(C(''), { settings: { visualsAuto: 'oui' } })).status, 400);
  const p3 = await P.remy.post(C('/visuels'), { kind: 'sort', ref: 'fireball', assetId: await upload(P.remy) });
  assert.equal(p3.body.status, 'active');
  assert.ok((await P.julien.get(C('/visuels'))).body.items.some((x) => x.ref === 'fireball'));
  await P.gm.put(C('/visuels/reglage'), { autoAccept: false });
});

test('contenu maison en brouillon : son visuel reste au MJ', async () => {
  await P.gm.post(C('/homebrew'), { kind: 'objet', data: { n: 'Lame secrète', cat: 'Weapons', rar: 'Rare' }, published: false });
  const v = await P.gm.post(C('/visuels'), { kind: 'objet', ref: 'hb-lame-secrete', assetId: await upload(P.gm) });
  assert.equal(v.status, 201, v.text);
  assert.ok(!(await P.julien.get(C('/visuels'))).body.items.some((x) => x.ref === 'hb-lame-secrete'));
  assert.equal((await P.julien.post(C('/visuels'), { kind: 'objet', ref: 'hb-lame-secrete', assetId: await upload(P.julien) })).status, 404);
  assert.equal((await image(P.julien, v.body.url)).status, 404);
});

test('connecteur Claude : srd_get donne l’adresse du visuel visible, sinon de l’icône', async () => {
  const v = await P.gm.post(C('/visuels'), { kind: 'sort', ref: 'shield', assetId: await upload(P.gm), credit: 'Atelier', license: 'own' });
  assert.equal(v.status, 201, v.text);
  const g = await P.gm.post(C('/visuels'), { kind: 'monstre', ref: 'goblin-warrior', assetId: await upload(P.gm) });
  assert.equal(g.status, 201, g.text);
  await P.gm.patch(C(''), { settings: { srdStats: 'never' } });
  const j = await connectAs(srv, 'julien');
  const m = await mcpClient(srv.base, j.tokens.access_token);
  try {
    const get = async (kind, id, campaign = P.cid) => m.callTool({ name: 'srd_get', arguments: { kind, id, ...(campaign ? { campaign } : {}) } });
    const sh = await get('sort', 'shield');
    assert.equal(sh.structuredContent.visual.type, 'picture', textOf(sh));
    assert.ok(sh.structuredContent.visual.url.endsWith(`/api/campaigns/${P.cid}/visuels/${v.body.id}/image`));
    assert.match(textOf(sh), /Atelier/);
    const mm = await get('sort', 'magic-missile');
    assert.deepEqual([mm.structuredContent.visual.type, mm.structuredContent.visual.license], ['icon', 'CC BY 3.0']);
    assert.match(mm.structuredContent.visual.url, /\/icones\/[a-z-]+\.svg$/);
    // statistiques cachées : pas le visuel du MJ, seulement l'icône
    const gw = await get('monstre', 'goblin-warrior');
    assert.equal(gw.structuredContent.statsHidden, true);
    assert.equal(gw.structuredContent.visual.type, 'icon', textOf(gw));
    assert.doesNotMatch(textOf(gw), new RegExp(g.body.id));
  } finally { await m.close().catch(() => {}); await P.gm.patch(C(''), { settings: { srdStats: 'always' } }); }
});

// 4.0.2 (visuels-fideles) : une sous-classe maison prend l'icône de sa classe parente (écrite en français), et le MJ
// peut toujours poser sa propre image sur une fiche maison.
test('contenu maison : sous-classe de guerrier → icône martiale ; le MJ y pose son image, le joueur la voit', async () => {
  const hb = await P.gm.post(C('/homebrew'), { kind: 'sousclasse', data: { n: 'Voie des épines', cls: 'Guerrier' }, published: true });
  assert.ok(hb.status < 300, hb.text);
  await P.gm.post(C('/homebrew'), { kind: 'monstre', data: { n: 'Kobold des cavernes', ty: 'dragon', sz: 'Small', cr: 1 }, published: true });
  const { icons, map, by, authors } = (await P.julien.get(C('/visuels/icones'))).body;
  assert.equal(icons[map.sousclasse['hb-voie-des-epines']], 'crossed-swords');
  const k = map.monstre['hb-kobold-des-cavernes'];
  assert.equal(icons[k], 'croquis/kobold');
  assert.equal(authors[by[k]], 'Grimoire de la Guilde', 'croquis crédité au Grimoire');
  const v = await P.gm.post(C('/visuels'), { kind: 'sousclasse', ref: 'hb-voie-des-epines', assetId: await upload(P.gm), alt: 'Blason', credit: 'Le MJ', license: 'own' });
  assert.equal(v.status, 201, v.text);
  assert.ok((await P.julien.get(C('/visuels'))).body.items.some((x) => x.ref === 'hb-voie-des-epines'));
});

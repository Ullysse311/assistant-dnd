// 4.2 (contenu-bilingue) : pages traduisibles. Une entrée porte UNE traduction dans l'autre langue (data.trad, tenue par
// le serveur, écrite seulement par le champ `trad`) et la langue de son original (data.lang). Validation (bornes, langue),
// droits (qui écrit l'entrée écrit sa traduction, rien d'autre), piège de l'édition (un enregistrement d'un autre champ
// ne touche ni l'original ni la traduction), « à revoir » quand l'original change, liens, recherche, messages en anglais.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { tradRecue, empreinteOriginal, MAX_TITRE_TRAD } from '../../server/services/entries.js';

let srv, P, E;
const EN = { title: 'The Raven Inn', body: 'A quiet inn by the river. The keeper is **Old Bram**.' };
const FR = { lang: 'fr', title: 'L’auberge du Corbeau', body: 'Une auberge tranquille au bord de la rivière. Le patron est **le vieux Bram**.' };
before(async () => {
  srv = await startServer();
  P = await party(srv);
  E = (p = '') => `/api/campaigns/${P.cid}/entries${p}`;
});
after(async () => { await srv.close(); });

const page = async (extra = {}) => {
  const r = await P.gm.post(E(), { type: 'place', ...EN, visibility: 'group', ...extra });
  assert.equal(r.status, 201, r.text);
  return r.body;
};

test('tradRecue : bornes, langue, vide = retrait', () => {
  assert.equal(tradRecue(null), null);
  assert.equal(tradRecue({ lang: 'fr', title: '  ', body: '' }), null, 'vide : retrait');
  assert.deepEqual(tradRecue({ lang: 'en', title: 'T', body: 'B' }), { lang: 'en', title: 'T', body: 'B' });
  assert.throws(() => tradRecue({ lang: 'de', title: 'T' }), /langue/);
  assert.throws(() => tradRecue({ lang: 'fr', title: 'x'.repeat(MAX_TITRE_TRAD + 1) }), /trop long/);
  assert.throws(() => tradRecue('texte'), /objet attendu/);
  assert.equal(empreinteOriginal('a', 'b'), empreinteOriginal('a', 'b'));
  assert.notEqual(empreinteOriginal('a', 'b'), empreinteOriginal('a', 'c'));
});

test('poser une traduction : l’original reste intact, la langue de l’original est déduite et notée', async () => {
  const e = await page();
  assert.equal(e.trad, undefined, 'pas encore de traduction');
  const r = await P.gm.patch(E(`/${e.id}`), { trad: FR });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.title, EN.title, 'titre de l’original intact');
  assert.equal(r.body.body, EN.body, 'texte de l’original intact');
  assert.equal(r.body.lang, 'en', 'original en anglais (l’autre langue que la traduction)');
  assert.equal(r.body.data.lang, 'en', 'langue notée dans la data');
  assert.equal(r.body.data.trad, undefined, 'la traduction n’est jamais dans data');
  assert.equal(r.body.trad.lang, 'fr');
  assert.equal(r.body.trad.title, FR.title);
  assert.equal(r.body.trad.body, FR.body);
  assert.equal(r.body.trad.stale, false);
  assert.equal(r.body.trad.byName, 'Noah');
  // liste : extrait de la traduction, pas son texte entier
  const l = (await P.julien.get(E('?type=place'))).body.items.find((x) => x.id === e.id);
  assert.equal(l.trad.title, FR.title);
  assert.ok(l.trad.excerpt.startsWith('Une auberge'));
  assert.equal(l.trad.body, undefined);
  assert.equal(l.title, EN.title);
});

test('validation : même langue que l’original refusée (message traduit), titre trop long, langue inconnue', async () => {
  const e = await page({ data: { lang: 'fr' } });
  const same = await P.gm.patch(E(`/${e.id}`), { trad: { lang: 'fr', title: 'X' } });
  assert.equal(same.status, 400);
  assert.equal(same.body.error.code, 'trad_same_lang');
  const ok = await P.gm.patch(E(`/${e.id}`), { trad: { lang: 'en', title: 'X', body: 'Y' } });
  assert.equal(ok.status, 200, ok.text);
  // changer la langue de l'original pour celle de la traduction : refusé
  const flip = await P.gm.patch(E(`/${e.id}`), { data: { ...ok.body.data, lang: 'en' } });
  assert.equal(flip.status, 400);
  assert.equal(flip.body.error.code, 'trad_same_lang');
  assert.equal((await P.gm.patch(E(`/${e.id}`), { trad: { lang: 'fr', title: 'x'.repeat(201) } })).status, 400);
  assert.equal((await P.gm.patch(E(`/${e.id}`), { trad: { lang: 'es', title: 'x' } })).status, 400);
  // un joueur anglophone lit le refus en anglais
  const sarah = await srv.userClient('sarah');
  await srv.ctx.db.prepare("UPDATE users SET lang = 'en' WHERE id = ?").run(sarah.user.id);
  const inv = (await P.gm.post(`/api/campaigns/${P.cid}/invites`, { role: 'player' })).body;
  await sarah.post(`/api/invites/${inv.token}/accept`, {});
  const mine = (await sarah.post(E(), { type: 'note', title: 'Notes', body: 'Text', data: { lang: 'en' } })).body;
  const r = await sarah.patch(E(`/${mine.id}`), { trad: { lang: 'en', title: 'Same' } });
  assert.equal(r.status, 400);
  assert.ok(!/[àâçéèêëîïôûùüÿœ]|traduction/i.test(r.body.error.message), r.body.error.message);
  assert.match(r.body.error.message, /other language/);
});

test('droits : qui écrit l’entrée écrit sa traduction ; invité et non-lecteur refusés', async () => {
  const e = await page(); // page commune (collab)
  const j = await P.julien.patch(E(`/${e.id}`), { trad: FR });
  assert.equal(j.status, 200, 'un joueur écrit la page commune, donc sa traduction');
  assert.equal(j.body.trad.byName, 'julien');
  assert.equal((await P.guest.patch(E(`/${e.id}`), { trad: { ...FR, title: 'Invité' } })).status, 403, 'un invité n’écrit jamais');
  const priv = (await P.gm.post(E(), { type: 'note', title: 'Secret', body: 'GM only' })).body;
  assert.equal((await P.julien.patch(E(`/${priv.id}`), { trad: FR })).status, 404, 'entrée illisible : introuvable');
  const gmNote = (await P.gm.post(E(), { type: 'npc', title: 'Bram', body: 'Keeper', visibility: 'group', collab: false })).body;
  assert.equal((await P.julien.patch(E(`/${gmNote.id}`), { trad: FR })).status, 403, 'page non commune d’un autre : refus');
});

test('piège de l’édition : enregistrer un autre champ (statut, étiquettes) ne touche ni l’original ni la traduction', async () => {
  const q = (await P.gm.post(E(), { type: 'quest', title: 'Find the ring', body: 'Lost in the marsh.', visibility: 'group', data: { status: 'open' } })).body;
  const t = (await P.gm.patch(E(`/${q.id}`), { trad: { lang: 'fr', title: 'Retrouver l’anneau', body: 'Perdu dans le marais.' } })).body;
  // le client renvoie la data qu'il a lue (sans trad) avec un statut changé
  const s = await P.julien.patch(E(`/${q.id}`), { data: { ...t.data, status: 'done', tags: ['anneau'] } }, {});
  assert.equal(s.status, 200, s.text);
  assert.equal(s.body.title, 'Find the ring');
  assert.equal(s.body.body, 'Lost in the marsh.');
  assert.equal(s.body.data.status, 'done');
  assert.equal(s.body.trad.title, 'Retrouver l’anneau', 'traduction gardée');
  assert.equal(s.body.trad.stale, false, 'l’original n’a pas changé : traduction à jour');
  // une data forgée avec une autre traduction est ignorée (seul le champ trad l'écrit)
  const f = await P.julien.patch(E(`/${q.id}`), { data: { ...s.body.data, trad: { lang: 'fr', title: 'Pirate', body: 'x' } } });
  assert.equal(f.status, 200);
  assert.equal(f.body.trad.title, 'Retrouver l’anneau');
  // le connecteur fusionne data : même résultat (voir mcp-contenu-bilingue)
  const raw = JSON.parse(srv.ctx.db.prepare('SELECT data FROM entries WHERE id = ?').get(q.id).data);
  assert.equal(raw.trad.title, 'Retrouver l’anneau');
  assert.equal(raw.status, 'done');
});

test('à revoir : l’original change après la traduction ; reposer la traduction la remet à jour ; retrait', async () => {
  const e = await page();
  await P.gm.patch(E(`/${e.id}`), { trad: FR });
  const ch = await P.gm.patch(E(`/${e.id}`), { body: `${EN.body}\n\nNew: a cellar.` });
  assert.equal(ch.body.trad.stale, true, 'l’original a changé : à revoir');
  const re = await P.gm.patch(E(`/${e.id}`), { trad: { ...FR, body: `${FR.body}\n\nNouveau : une cave.` } });
  assert.equal(re.body.trad.stale, false);
  const del = await P.gm.patch(E(`/${e.id}`), { trad: null });
  assert.equal(del.status, 200);
  assert.equal(del.body.trad, undefined, 'traduction retirée');
  assert.equal(del.body.body, `${EN.body}\n\nNew: a cellar.`, 'original intact');
  assert.equal(del.body.lang, 'en', 'la langue de l’original reste notée');
});

test('création avec traduction ; liens du texte traduit ; titre traduit reconnu par [[…]]', async () => {
  const bram = (await P.gm.post(E(), { type: 'npc', title: 'Old Bram', body: 'Innkeeper.', visibility: 'group', trad: { lang: 'fr', title: 'Le vieux Bram', body: 'Aubergiste.' } })).body;
  assert.equal(bram.trad.title, 'Le vieux Bram');
  assert.equal(bram.lang, 'en');
  const e = await page();
  const r = await P.gm.patch(E(`/${e.id}`), { trad: { lang: 'fr', title: 'Le Corbeau', body: 'Tenue par [[Le vieux Bram]].' } });
  assert.equal(r.body.trad.body, `Tenue par [[entry:${bram.id}|Le vieux Bram]].`, 'lien posé sur le titre traduit');
  const full = (await P.julien.get(E(`/${e.id}`))).body;
  assert.ok(full.links.some((l) => l.id === bram.id), 'lien de la traduction dans les liens de la page');
  assert.ok((await P.julien.get(E(`/${bram.id}`))).body.backlinks.some((l) => l.id === e.id), 'et le rétrolien');
  // lignes de lien : langue de l'original et titre traduit, pour les lire dans la langue du lecteur
  const lien = full.links.find((l) => l.id === bram.id);
  assert.deepEqual({ lang: lien.lang, trad: lien.trad }, { lang: 'en', trad: { lang: 'fr', title: 'Le vieux Bram' } });
  const retro = (await P.julien.get(E(`/${bram.id}`))).body.backlinks.find((l) => l.id === e.id);
  assert.equal(retro.trad.title, 'Le Corbeau');
});

test('champ lang : la langue de l’original se déclare (création, modification) et change le sens de la traduction', async () => {
  const c = (await P.gm.post(E(), { type: 'place', title: 'Le Gué', body: 'Un gué.', visibility: 'group', lang: 'fr' })).body;
  assert.equal(c.data.lang, 'fr');
  assert.equal((await P.gm.post(E(), { type: 'place', title: 'X', lang: 'de' })).status, 400);
  // traduction anglaise, retirée, puis l'original déclaré anglais : la traduction française devient possible
  assert.equal((await P.gm.patch(E(`/${c.id}`), { trad: { lang: 'en', title: 'The Ford', body: 'A ford.' } })).status, 200);
  const flip = await P.gm.patch(E(`/${c.id}`), { lang: 'en' });
  assert.equal(flip.status, 400, 'l’original ne peut pas être dans la langue de sa traduction');
  assert.equal(flip.body.error.code, 'trad_same_lang');
  await P.gm.patch(E(`/${c.id}`), { trad: null });
  assert.equal((await P.gm.patch(E(`/${c.id}`), { trad: { lang: 'fr', title: 'Le Gué', body: 'x' } })).status, 400, 'data.lang = fr gardée');
  const r = await P.gm.patch(E(`/${c.id}`), { lang: 'en', trad: { lang: 'fr', title: 'Le Gué (fr)', body: 'Un gué.' } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.lang, 'en');
  assert.equal(r.body.title, 'Le Gué', 'original inchangé');
  assert.equal(r.body.trad.lang, 'fr');
});

test('recherche : la traduction est trouvée (titre et texte), la liste filtrée aussi ; sans fuite de lecture', async () => {
  const e = await page({ title: 'Blackwater Keep', body: 'Ruined walls.' });
  await P.gm.patch(E(`/${e.id}`), { trad: { lang: 'fr', title: 'Donjon des Eaux-Noires', body: 'Des murailles effondrées couvertes de lierre.' } });
  const s = (await P.julien.get(`/api/campaigns/${P.cid}/search?q=${encodeURIComponent('Eaux-Noires')}&srd=0`)).body;
  assert.ok(s.entries.some((x) => x.id === e.id), 'titre traduit trouvé');
  const s2 = (await P.julien.get(`/api/campaigns/${P.cid}/search?q=${encodeURIComponent('murailles effondrées')}&srd=0`)).body;
  const hit = s2.entries.find((x) => x.id === e.id);
  assert.ok(hit, 'texte traduit trouvé');
  assert.match(hit.match.extrait?.texte || JSON.stringify(hit.match.extrait), /murailles/);
  const l = (await P.julien.get(E(`?type=place&q=${encodeURIComponent('Eaux-Noires')}`))).body.items;
  assert.ok(l.some((x) => x.id === e.id), 'liste filtrée par la traduction');
  assert.ok((await P.julien.get(E('?type=place&q=Blackwater'))).body.items.some((x) => x.id === e.id), 'l’original toujours trouvé');
  // note privée du MJ traduite : jamais trouvée par un joueur
  const priv = (await P.gm.post(E(), { type: 'note', title: 'Plot', body: 'x' })).body;
  await P.gm.patch(E(`/${priv.id}`), { trad: { lang: 'fr', title: 'Complot secret des Eaux-Noires', body: 'y' } });
  const s3 = (await P.julien.get(`/api/campaigns/${P.cid}/search?q=${encodeURIComponent('Complot secret')}&srd=0`)).body;
  assert.ok(!s3.entries.some((x) => x.id === priv.id));
});

test('révisions et historique : la data des révisions ne montre pas la traduction', async () => {
  const e = await page();
  await P.gm.patch(E(`/${e.id}`), { trad: FR });
  await P.gm.patch(E(`/${e.id}`), { body: 'Changed.' });
  const revs = (await P.gm.get(E(`/${e.id}/revisions`))).body.items;
  assert.ok(revs.length >= 2);
  assert.ok(revs.every((r) => !r.data || r.data.trad === undefined));
});

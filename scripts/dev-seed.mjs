#!/usr/bin/env node
// Données de démonstration (développement, tests de bout en bout, captures) — NE PAS lancer en production.
// Usage : DATA_DIR=./data-demo node scripts/dev-seed.mjs [--reset]
// Comptes (mot de passe « grimoire-demo ») : julien (admin, joueur), noah (MJ), remy, sarah (joueurs), visiteur (invité).
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../server/config.js';
import { createContext } from '../server/app.js';
import { createUser } from '../server/services/users.js';
import * as campaigns from '../server/services/campaigns.js';
import * as entries from '../server/services/entries.js';
import * as characters from '../server/services/characters.js';
import * as importer from '../server/services/importer.js';
import * as sessions from '../server/services/sessions.js';
import { actorFor } from '../server/lib/perms.js';

const env = { ...process.env, DATA_DIR: process.env.DATA_DIR || './data-demo', LOG_LEVEL: 'warn' };
// pas de push pendant le remplissage (la base est fermée avant la fin des envois asynchrones)
const noPush = { vapidPublic: '', vapidPrivate: '' };
if (process.argv.includes('--reset')) fs.rmSync(path.resolve(env.DATA_DIR), { recursive: true, force: true });
const config = loadConfig(env);
const ctx = createContext({ ...config, ...noPush });
if (ctx.db.prepare('SELECT COUNT(*) n FROM users').get().n) { console.log(`Base déjà remplie (${config.dbFile}). Relance avec --reset pour repartir de zéro.`); process.exit(0); }

const PW = 'grimoire-demo';
const julien = createUser(ctx, { username: 'julien', displayName: 'Julien', password: PW, isAdmin: true });
const noah = createUser(ctx, { username: 'noah', displayName: 'Noah', password: PW, lang: 'en' });
const remy = createUser(ctx, { username: 'remy', displayName: 'Rémy', password: PW });
const sarah = createUser(ctx, { username: 'sarah', displayName: 'Sarah', password: PW, lang: 'en' });
const visiteur = createUser(ctx, { username: 'visiteur', displayName: 'Visiteur', password: PW });

const camp = campaigns.createCampaign(ctx, julien, { name: 'Mages de Toulouse', settings: { lang: 'en', tithe: 0.1, guildName: 'HAAG', format: 'west-marches' } });
const cid = camp.id;
const add = (u, role) => ctx.db.prepare('INSERT INTO memberships (campaign_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(cid, u.id, role, new Date().toISOString());
add(noah, 'gm'); add(remy, 'player'); add(sarah, 'player'); add(visiteur, 'guest');
ctx.db.prepare("UPDATE memberships SET role = 'player' WHERE campaign_id = ? AND user_id = ?").run(cid, julien.id);
const A = (u) => actorFor(ctx, u, cid);

// Tobin et son journal (import Tobin HQ)
const backup = JSON.parse(fs.readFileSync(new URL('../test/fixtures/tobinhq-backup.json', import.meta.url), 'utf8'));
const imp = await importer.importTobin(ctx, A(julien), backup);

// Personnages des autres
const R = await characters.loadRules().catch(() => null);
const sheet = (o) => (R?.newSheet ? R.newSheet(o) : { name: o.name, hp: { current: o.hp || 30, max: o.hp || 30, temp: 0 }, classes: [{ id: o.class, level: o.level || 4 }], level: o.level || 4, species: o.species });
await characters.create(ctx, A(remy), { name: 'Mass Baf’', sheet: sheet({ name: 'Mass Baf’', class: 'monk', subclass: 'warrior-of-the-open-hand', species: 'orc', level: 4, hp: 31 }), shareGroup: 'full', theme: 'mass-baf' });
await characters.create(ctx, A(sarah), { name: 'Saz', sheet: sheet({ name: 'Saz', class: 'druid', subclass: 'circle-of-the-shepherd', species: 'dwarf', level: 4, hp: 33 }), shareGroup: 'status', theme: 'saz' });

// Base commune
const npc = entries.create(ctx, A(remy), { type: 'npc', title: 'Lionel Windwalker', body: 'Moine, chef de la Storm Fist Heroes Guild, basée à Beregost. Distribue les contrats.', visibility: 'group', data: { attitude: 'amical', tags: ['guilde'] } });
// Julien publie ce qui est public ; une fiche qui existe déjà (Lionel, publié par Rémy) devient un témoignage signé
for (const e of entries.list(ctx, A(julien), { owner: 'me', limit: 500, type: 'npc,place,quest,creature' }).items) {
  if (e.data?.personal) continue;
  if (e.title === npc.title) { entries.update(ctx, A(julien), e.id, { type: 'note', parentId: npc.id, data: { ...e.data, testimony: true } }); entries.setVisibility(ctx, A(julien), e.id, 'group'); continue; }
  entries.setVisibility(ctx, A(julien), e.id, 'group');
}
entries.create(ctx, A(remy), { type: 'rumor', title: 'Bluegon serait un dragon bleu', body: 'Écailleux, bleu, riche… on se comprend.', visibility: 'group', data: { status: 'open' } });
entries.create(ctx, A(sarah), { type: 'quote', title: 'They had a bowl of mush, they’re fine', body: 'They had a bowl of mush, they’re fine.', visibility: 'group', data: { author: 'Saz' } });
entries.create(ctx, A(noah), { type: 'handout', title: 'Lettre scellée trouvée sur le corbeau', body: 'À remettre à B. — le métal partira par Nashkel à la nouvelle lune.', visibility: 'gm', data: {} });
entries.create(ctx, A(noah), { type: 'note', title: 'Préparation : la plage', body: 'Rencontre avec des crabes géants, la marée monte au bout de 3 rounds.', visibility: 'private', parentId: undefined });
entries.create(ctx, A(julien), { type: 'question', title: 'Inspiration héroïque : relance ?', body: 'Règle 2024 : relance d’un dé.', visibility: 'gm' });
entries.create(ctx, A(julien), { type: 'note', title: 'Soupçons', body: `Je n’ai pas confiance en [[entry:${npc.id}]]. Il regarde mes pieds.`, visibility: 'private' });
entries.create(ctx, A(julien), { type: 'loot', title: 'Corbeau de Vermeillon', body: 'Butin trouvé sur le corbeau abattu.', visibility: 'group', data: { coins: { gp: 15 }, items: [{ name: 'Lingot de platine', value: 200, qty: 4, carrier: 'guild' }], participants: [julien.id, remy.id], tithe: 0.1, settled: false } });
const s = sessions.start(ctx, A(noah), { title: 'Session 2 — La plage' });
sessions.join(ctx, A(julien), s.id, {});
sessions.post(ctx, A(remy), s.id, { body: 'Mass Baf’ gifle un crabe géant. Le crabe est vexé.', kind: 'note' });

// 3.2 (lot 8, supervision-usage) : 30 jours de mesures du serveur (tableau de bord de l'administration : courbes) et de
// mesures d'usage anonymes (écrans, chargements, erreurs par version), valeurs régulières sans hasard ; un jour sans
// mesure (serveur arrêté) coupe les courbes
{
  const jour = (i) => new Date(Date.now() - i * 86400e3).toISOString().slice(0, 10);
  const srv = ctx.db.prepare(`INSERT OR REPLACE INTO server_days (day, requests, errors, buckets, p50_ms, p95_ms, live_max, users_max, sessions_max, db_bytes, disk_free, disk_total, mem_rss, updated_at)
    VALUES (?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const use = ctx.db.prepare("INSERT OR REPLACE INTO usage_days (day, kind, key, version, n, sum_ms, buckets) VALUES (?, ?, ?, ?, ?, ?, ?)");
  for (let i = 30; i >= 1; i--) {
    if (i === 12) continue;
    const soir = i % 7 === 2; // un soir de jeu par semaine : plus de monde et de requêtes
    srv.run(jour(i), 1800 + (30 - i) * 40 + (soir ? 5200 : 0), i % 9 === 0 ? 3 : i % 4 === 0 ? 1 : 0, 18 + (i % 5), 120 + (i % 6) * 15 + (soir ? 90 : 0), soir ? 5 : 1 + (i % 3), soir ? 5 : 1 + (i % 3), soir ? 1 : 0,
      24e6 + (30 - i) * 180e3, 61e9 - (30 - i) * 40e6, 100e9, 140e6 + (i % 4) * 6e6, new Date().toISOString());
    const v = i > 15 ? '3.1.0' : '3.2.0';
    for (const [k, n] of [['dashboard', 30], ['fiche', 22], ['wiki', 14], ['session', soir ? 25 : 2], ['carnet', 6], ['settings', 2]]) use.run(jour(i), 'screen', k, v, n, 0, null);
    use.run(jour(i), 'load', 'boot', v, 4, 4 * (900 + (i % 5) * 80), JSON.stringify([0, 0, 3, 1, 0, 0, 0]));
    use.run(jour(i), 'load', 'view', v, 20, 20 * 180, JSON.stringify([16, 3, 1, 0, 0, 0, 0]));
    if (i % 6 === 0) use.run(jour(i), 'error', 'client', v, 1, 0, null);
  }
}

console.log(JSON.stringify({ dataDir: config.dataDir, campaignId: cid, users: ['julien (admin)', 'noah (MJ)', 'remy', 'sarah', 'visiteur (invité)'], password: PW, imported: imp }, null, 2));
ctx.db.close();

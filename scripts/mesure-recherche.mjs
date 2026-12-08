#!/usr/bin/env node
// Mesure de l'index de recherche (3.1, BK7 ; migration 022) : remplit une base neuve (dossier temporaire, jamais la
// vraie base) de campagnes, d'entrées et de commentaires au texte réaliste, puis mesure
//   - le coût des déclencheurs à l'écriture (entrées par seconde, avec l'index tenu à jour) ;
//   - la taille de l'index (octets, part de la base) et son nombre de termes ;
//   - le temps d'indexation des fiches des règles (SRD 5.2.1) et d'une reconstruction complète ;
//   - le temps d'une recherche (médiane) : mot exact, début de mot, faute de frappe, question en langage courant,
//     pour un joueur et pour le MJ.
//
//   node scripts/mesure-recherche.mjs [--campagnes 5] [--entrees 4000] [--commentaires 2] [--tours 30] [--json]
//
// Outil de développement : rien n'est envoyé, rien n'est gardé (le dossier temporaire est effacé).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { performance } from 'node:perf_hooks';
import { loadConfig } from '../server/config.js';
import { createContext } from '../server/app.js';
import { actorFor } from '../server/lib/perms.js';
import * as recherche from '../server/services/search.js';

/** Générateur pseudo-aléatoire déterministe (mêmes données à chaque passage). */
function alea(seed = 11) { let x = seed >>> 0; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }

const MOTS = ('le la les un une des du de et à au aux dans sur sous avec pour par chez vers contre entre château tour forêt marais '
  + 'rivière montagne village taverne auberge temple crypte donjon caverne port marché guilde voleurs mages chevaliers prêtres '
  + 'dragon rouge noir blanc vert ancien jeune basilic gobelin orque troll liche vampire loup spectre géant nain elfe halfelin '
  + 'épée hache arc bouclier anneau amulette potion parchemin grimoire clé carte trésor or argent rubis émeraude cœur pierre '
  + 'baron comtesse roi reine prince marchand forgeron aubergiste capitaine sorcière nécromancien druide paladin barde rôdeur '
  + 'trahison alliance dette serment vengeance prophétie malédiction secret rumeur indice piste énigme rituel portail '
  + 'arrive part cherche trouve vole cache révèle combat fuit protège trahit négocie achète vend promet attend dort').split(' ');

/**
 * Remplit la base : `campagnes` campagnes (un MJ, deux joueurs), `entrees` entrées par campagne (titres et corps de
 * phrases tirées au hasard, visibilités mêlées), `commentaires` commentaires par entrée en moyenne.
 */
export function remplir(ctx, { campagnes = 5, entrees = 4000, commentaires = 2 } = {}) {
  const r = alea();
  const pick = (a) => a[Math.floor(r() * a.length)];
  const phrase = (n) => Array.from({ length: n }, () => pick(MOTS)).join(' ');
  const db = ctx.db;
  const t0 = Date.UTC(2025, 0, 1);
  const insU = db.prepare("INSERT INTO users (id, username, display_name, pass_hash, created_at) VALUES (?, ?, ?, 'x', '2025-01-01T00:00:00.000Z')");
  const insC = db.prepare("INSERT INTO campaigns (id, name, settings, created_at) VALUES (?, ?, '{}', '2025-01-01T00:00:00.000Z')");
  const insM = db.prepare("INSERT INTO memberships (campaign_id, user_id, role, joined_at) VALUES (?, ?, ?, '2025-01-01T00:00:00.000Z')");
  const insE = db.prepare(`INSERT INTO entries (id, campaign_id, owner_id, type, title, body, data, visibility, collab, pinned, version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 1, ?, ?)`);
  const insK = db.prepare('INSERT INTO comments (id, entry_id, author_id, body, created_at, vis) VALUES (?, ?, ?, ?, ?, ?)');
  const camps = [];
  let nE = 0, nK = 0;
  const t = performance.now();
  db.transaction(() => {
    for (let c = 0; c < campagnes; c++) {
      const cid = `camp${String(c).padStart(8, '0')}`;
      const users = ['mj', 'j1', 'j2'].map((k) => `${k}${String(c).padStart(10, '0')}`.slice(0, 12));
      users.forEach((u, i) => insU.run(u, `u${c}${i}`, `Membre ${c}.${i}`));
      insC.run(cid, `Campagne ${c}`);
      users.forEach((u, i) => insM.run(cid, u, i === 0 ? 'gm' : 'player'));
      camps.push({ cid, gm: users[0], joueur: users[1] });
      for (let i = 0; i < entrees; i++) {
        const type = pick(['note', 'npc', 'place', 'item', 'quest', 'event', 'event', 'rumor', 'clue', 'loot']);
        const owner = pick(users);
        const vis = pick(['group', 'group', 'group', 'private', 'gm']);
        const at = new Date(t0 + i * 60_000 + c).toISOString();
        const id = `e${String(c).padStart(2, '0')}${String(i).padStart(9, '0')}`;
        const data = type === 'npc' ? { role: phrase(3), tags: [pick(MOTS), pick(MOTS)] } : { tags: [pick(MOTS)] };
        insE.run(id, cid, owner, type, phrase(2 + Math.floor(r() * 4)), phrase(30 + Math.floor(r() * 250)), JSON.stringify(data), vis, at, at);
        nE++;
        const k = Math.floor(r() * commentaires * 2);
        for (let j = 0; j < k; j++) { insK.run(`k${c}x${i}y${j}`.slice(0, 16), id, pick(users), phrase(8 + Math.floor(r() * 30)), at, vis); nK++; }
      }
    }
  })();
  return { camps, entrees: nE, commentaires: nK, ms: performance.now() - t };
}

const mediane = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const taille = (db) => db.prepare('SELECT page_count * page_size AS n FROM pragma_page_count(), pragma_page_size()').get().n;

/** Mesures sur une base remplie. */
export function mesurer(ctx, camps, { tours = 30 } = {}) {
  const t1 = performance.now();
  const regles = recherche.indexerRegles(ctx, 'srd52', { force: true });
  const reglesMs = performance.now() - t1;
  const index = recherche.tailleIndex(ctx);
  const base = taille(ctx.db);
  const t2 = performance.now();
  const rec = recherche.reconstruire(ctx);
  const reconstructionMs = performance.now() - t2;
  const requetes = [
    ['mot exact', 'basilic'], ['deux mots', 'dragon rouge'], ['début de mot (1re lettre)', 'd'], ['début de mot (3 lettres)', 'nec'],
    ['faute de frappe', 'dargon'], ['faute + en cours de frappe', 'necromancein'], ['langage courant', 'où est la clé du donjon des voleurs'],
    ['sans résultat', 'xylophagor'],
  ];
  const users = (c) => ({ joueur: { id: c.joueur, displayName: 'J' }, mj: { id: c.gm, displayName: 'MJ' } });
  const temps = [];
  for (const [nom, q] of requetes) {
    for (const qui of ['joueur', 'mj']) {
      const ts = []; let n = 0;
      for (let i = 0; i < tours; i++) {
        const c = camps[i % camps.length];
        const actor = actorFor(ctx, users(c)[qui], c.cid);
        const t = performance.now();
        const r = recherche.search(ctx, actor, q, { regles: true, limit: 30 });
        ts.push(performance.now() - t);
        n = r.entries.length + r.comments.length + r.regles.length;
      }
      temps.push({ nom, q, qui, ms: +mediane(ts).toFixed(2), resultats: n });
    }
  }
  return { regles: { fiches: regles.fiches, ms: Math.round(reglesMs) }, index, base, reconstruction: { ...rec, ms: Math.round(reconstructionMs) }, temps };
}

async function main() {
  const { values } = parseArgs({ options: { campagnes: { type: 'string', default: '5' }, entrees: { type: 'string', default: '4000' }, commentaires: { type: 'string', default: '2' }, tours: { type: 'string', default: '30' }, json: { type: 'boolean', default: false } } });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-mesure-recherche-'));
  try {
    const config = loadConfig({ DATA_DIR: dir, PORT: '0', LOG_LEVEL: 'silent', BASE_URL: 'http://127.0.0.1:0' });
    const ctx = createContext(config);
    ctx.tachesManuel = true;
    const rem = remplir(ctx, { campagnes: Number(values.campagnes), entrees: Number(values.entrees), commentaires: Number(values.commentaires) });
    const m = mesurer(ctx, rem.camps, { tours: Number(values.tours) });
    ctx.db.close();
    const out = { entrees: rem.entrees, commentaires: rem.commentaires, ecritureParSeconde: Math.round((rem.entrees + rem.commentaires) / (rem.ms / 1000)), ...m };
    if (values.json) { process.stdout.write(`${JSON.stringify(out, null, 2)}\n`); return; }
    const mo = (n) => (n == null ? '?' : `${(n / 1048576).toFixed(1)} Mo`);
    process.stdout.write(`Base remplie : ${out.entrees} entrées, ${out.commentaires} commentaires, index tenu à jour par les déclencheurs : ${out.ecritureParSeconde} écritures/s\n`);
    process.stdout.write(`Index : ${mo(m.index.octets)} (${m.index.octets && m.base ? Math.round((100 * m.index.octets) / m.base) : '?'} % d'une base de ${mo(m.base)}), ${m.index.termes} termes, lignes ${JSON.stringify(m.index.lignes)}\n`);
    process.stdout.write(`Fiches des règles (SRD 5.2.1) : ${m.regles.fiches} fiches indexées en ${m.regles.ms} ms\n`);
    process.stdout.write(`Reconstruction complète : ${m.reconstruction.ms} ms (${m.reconstruction.entrees} entrées, ${m.reconstruction.commentaires} commentaires, ${m.reconstruction.regles} fiches)\n\n`);
    process.stdout.write('| Recherche | Saisie | Qui | Médiane (ms) | Résultats |\n| --- | --- | --- | --- | --- |\n');
    for (const t of m.temps) process.stdout.write(`| ${t.nom} | ${t.q} | ${t.qui} | ${t.ms} | ${t.resultats} |\n`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();

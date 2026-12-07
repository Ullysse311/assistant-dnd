#!/usr/bin/env node
// Mesure des colonnes indexées tirées du JSON (2.13, BK11 ; migration 019) : remplit une base neuve (dossier
// temporaire, jamais la vraie base) de campagnes et d'entrées réalistes, puis chronomètre les requêtes fréquentes sous
// leur forme d'avant (json_extract, sans index possible) et sous leur forme d'après (colonnes data_status, data_date,
// data_kind et leurs index). Vérifie au passage que les deux formes rendent les mêmes lignes.
//
//   node scripts/mesure-colonnes.mjs [--campagnes 20] [--entrees 5000] [--tours 30] [--json]
//
// Outil de développement : rien n'est envoyé, rien n'est gardé (le dossier temporaire est effacé).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { openDb } from '../server/db/index.js';

/** Requêtes mesurées : forme d'avant (2.12) et forme d'après (2.13), mêmes paramètres. */
export const REQUETES = [
  {
    nom: 'soirée en cours (sondage, demande de jet, écran de table)',
    avant: "SELECT * FROM entries WHERE campaign_id = @cid AND type = 'session' AND deleted_at IS NULL AND json_extract(data, '$.status') = 'live' ORDER BY created_at DESC LIMIT 5",
    apres: "SELECT * FROM entries WHERE campaign_id = @cid AND type = 'session' AND deleted_at IS NULL AND data_status = 'live' ORDER BY created_at DESC LIMIT 5",
  },
  {
    nom: 'liste filtrée par statut (soirées prévues)',
    avant: "SELECT id FROM entries e WHERE e.campaign_id = @cid AND e.type IN ('session') AND json_extract(e.data, '$.status') = 'planned' ORDER BY e.pinned DESC, e.updated_at DESC, e.id LIMIT 51",
    apres: "SELECT id FROM entries e WHERE e.campaign_id = @cid AND e.type IN ('session') AND e.data_status = 'planned' ORDER BY e.pinned DESC, e.updated_at DESC, e.id LIMIT 51",
  },
  {
    nom: 'rappels d’expédition (toutes campagnes, statut et dates)',
    avant: "SELECT e.id FROM entries e WHERE e.type = 'expedition' AND e.deleted_at IS NULL AND json_extract(e.data, '$.status') = 'scheduled' AND json_extract(e.data, '$.date') BETWEEN @lo AND @hi",
    apres: "SELECT e.id FROM entries e WHERE e.type = 'expedition' AND e.deleted_at IS NULL AND e.data_status = 'scheduled' AND e.data_date BETWEEN @lo AND @hi",
  },
  {
    nom: 'résumé de la semaine (dates d’une campagne)',
    avant: "SELECT id FROM entries WHERE campaign_id = @cid AND deleted_at IS NULL AND type IN ('session', 'expedition') AND json_extract(data, '$.date') BETWEEN @lo AND @hi",
    apres: "SELECT id FROM entries WHERE campaign_id = @cid AND deleted_at IS NULL AND type IN ('session', 'expedition') AND data_date BETWEEN @lo AND @hi",
  },
  {
    nom: 'citations du bilan (lignes du fil « citation »)',
    avant: "SELECT created_at FROM entries WHERE campaign_id = @cid AND visibility = 'group' AND deleted_at IS NULL AND created_at >= @since AND (type = 'quote' OR (type = 'event' AND json_extract(data, '$.kind') = 'quote'))",
    apres: "SELECT created_at FROM entries WHERE campaign_id = @cid AND visibility = 'group' AND deleted_at IS NULL AND created_at >= @since AND (type = 'quote' OR (type = 'event' AND data_kind = 'quote'))",
  },
];

/** Générateur pseudo-aléatoire déterministe (mêmes données à chaque passage). */
function alea(seed = 7) { let x = seed >>> 0; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }

/**
 * Remplit la base : `campagnes` campagnes de `entrees` entrées (soirées, expéditions, quêtes, fil, cartes lourdes,
 * notes…), un compte par campagne. Rend { cids }.
 * @param {any} db
 * @param {{ campagnes?: number, entrees?: number }} [o]
 */
export function remplir(db, { campagnes = 20, entrees = 5000 } = {}) {
  const r = alea();
  const pick = (a) => a[Math.floor(r() * a.length)];
  const day = (d) => new Date(Date.UTC(2026, 0, 1) + d * 86400e3).toISOString().slice(0, 10);
  const t0 = Date.UTC(2025, 0, 1);
  const cids = [];
  const insU = db.prepare("INSERT INTO users (id, username, display_name, pass_hash, created_at) VALUES (?, ?, ?, 'x', '2025-01-01T00:00:00.000Z')");
  const insC = db.prepare("INSERT INTO campaigns (id, name, settings, created_at) VALUES (?, ?, '{}', '2025-01-01T00:00:00.000Z')");
  const insE = db.prepare(`INSERT INTO entries (id, campaign_id, owner_id, type, title, body, data, visibility, collab, pinned, version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, '', ?, ?, 0, 0, 1, ?, ?)`);
  const bigMap = JSON.stringify({ grid: { cells: 'x'.repeat(60000) }, board: { tokens: Array.from({ length: 120 }, (_, i) => ({ id: `t${i}`, name: `Jeton ${i}`, x: i, y: i })) } });
  db.transaction(() => {
    for (let c = 0; c < campagnes; c++) {
      const cid = `camp${String(c).padStart(8, '0')}`;
      const uid = `user${String(c).padStart(8, '0')}`;
      insU.run(uid, `membre${c}`, `Membre ${c}`);
      insC.run(cid, `Campagne ${c}`);
      cids.push(cid);
      for (let i = 0; i < entrees; i++) {
        const x = r();
        let type, data;
        if (x < 0.08) { type = 'session'; data = { status: pick(['planned', 'ended', 'ended', 'ended']), date: day(Math.floor(r() * 400)), number: i }; }
        else if (x < 0.12) { type = 'expedition'; data = { status: pick(['proposed', 'scheduled', 'done', 'cancelled']), date: day(Math.floor(r() * 400)), signups: [] }; }
        else if (x < 0.20) { type = 'quest'; data = { status: pick(['open', 'active', 'done', 'abandoned']) }; }
        else if (x < 0.50) { type = 'event'; data = { kind: pick(['note', 'loot', 'kill', 'quote', 'clue', 'other']), at: day(i % 400) }; }
        else if (x < 0.51) { type = 'map'; data = JSON.parse(bigMap); }
        else if (x < 0.55) { type = 'quote'; data = { author: 'PNJ' }; }
        else { type = pick(['note', 'npc', 'place', 'item', 'rumor', 'loot']); data = { tags: ['a', 'b'] }; }
        const at = new Date(t0 + i * 60_000 + c).toISOString();
        insE.run(`e${c}x${String(i).padStart(7, '0')}`, cid, uid, type, `${type} ${i}`, JSON.stringify(data), pick(['private', 'group', 'group', 'gm']), at, at);
      }
      // une soirée en cours par campagne
      const at = new Date(t0 + entrees * 60_000).toISOString();
      insE.run(`live${String(c).padStart(8, '0')}`, cid, uid, 'session', 'Ce soir', JSON.stringify({ status: 'live', date: day(380) }), 'group', at, at);
    }
  })();
  db.exec('ANALYZE');
  return { cids };
}

const mediane = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

/**
 * Chronomètre chaque requête (forme d'avant puis d'après), `tours` fois, sur des campagnes tirées tour à tour.
 * Rend [{ nom, avantMs, apresMs, gain, memes, plan }].
 */
export function mesurer(db, cids, { tours = 30 } = {}) {
  const out = [];
  for (const q of REQUETES) {
    const sa = db.prepare(q.avant), sp = db.prepare(q.apres);
    const ta = [], tp = [];
    let memes = true;
    for (let i = 0; i < tours; i++) {
      const p = { cid: cids[i % cids.length], lo: '2026-06-01', hi: '2026-06-08', since: '2025-01-03T00:00:00.000Z' };
      let t = performance.now(); const a = sa.all(p); ta.push(performance.now() - t);
      t = performance.now(); const b = sp.all(p); tp.push(performance.now() - t);
      // mêmes lignes (l'ordre d'une requête sans ORDER BY dépend de l'index choisi)
      const cle = (rows) => rows.map((x) => JSON.stringify(x)).sort().join('\n');
      if (cle(a) !== cle(b)) memes = false;
    }
    const plan = db.prepare(`EXPLAIN QUERY PLAN ${q.apres}`).all({ cid: cids[0], lo: '', hi: '', since: '' }).map((x) => x.detail).join(' ; ');
    const avantMs = mediane(ta), apresMs = mediane(tp);
    out.push({ nom: q.nom, avantMs: +avantMs.toFixed(3), apresMs: +apresMs.toFixed(3), gain: apresMs > 0 ? +(avantMs / apresMs).toFixed(1) : null, memes, plan });
  }
  return out;
}

async function main() {
  const { values } = parseArgs({ options: { campagnes: { type: 'string', default: '20' }, entrees: { type: 'string', default: '5000' }, tours: { type: 'string', default: '30' }, json: { type: 'boolean', default: false } } });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-mesure-'));
  try {
    const db = openDb(path.join(dir, 'mesure.db'));
    const t = performance.now();
    const { cids } = remplir(db, { campagnes: Number(values.campagnes), entrees: Number(values.entrees) });
    const n = db.prepare('SELECT COUNT(*) n FROM entries').get().n;
    const res = mesurer(db, cids, { tours: Number(values.tours) });
    db.close();
    if (values.json) { process.stdout.write(`${JSON.stringify({ entrees: n, campagnes: cids.length, resultats: res }, null, 2)}\n`); return; }
    process.stdout.write(`Base remplie : ${n} entrées, ${cids.length} campagnes (${Math.round(performance.now() - t)} ms)\n\n`);
    process.stdout.write('| Requête | Avant (ms) | Après (ms) | Gain | Mêmes lignes | Plan d’après |\n| --- | --- | --- | --- | --- | --- |\n');
    for (const r of res) process.stdout.write(`| ${r.nom} | ${r.avantMs} | ${r.apresMs} | × ${r.gain} | ${r.memes ? 'oui' : 'NON'} | ${r.plan} |\n`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await main();

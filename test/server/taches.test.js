// Tâches durables et planificateur unique (2.13, BK2 ; server/lib/taches.js, migration 017) : horloge injectée,
// redémarrage simulé (tâche due pendant l'arrêt), verrou d'un seul processus, essais à délai croissant, journal des
// échecs, idempotence, courriels durables, environnement d'essai.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../../server/config.js';
import { createContext } from '../../server/app.js';
import {
  definirTache, planifier, annuler, recurrente, passer, arreterTaches, attendreEnCours, prochaine, premiere, delaiEssai, etatTaches,
  prendreVerrou, BAIL_MS, purgerTaches, lireEtat, ecrireEtat,
} from '../../server/lib/taches.js';
import { queueMail, mailState } from '../../server/services/mail.js';
import { startFakeSmtp } from './fake-smtp.js';
import { startServer, party } from './helpers.js';
import { toJson, parseJson } from '../../server/db/index.js';

const T0 = Date.parse('2026-12-07T20:00:00.000Z');
const dirs = [];
const opened = [];
/** Un « processus » : contexte sur la base du dossier, horloge injectée, passages à la main. */
function processus(dir, env = {}) {
  const ctx = createContext(loadConfig({ DATA_DIR: dir, LOG_LEVEL: 'silent', BASE_URL: 'http://127.0.0.1:0', VAPID_AUTO: '0', ALERTS: '0', ...env }));
  ctx.tachesManuel = true;
  let t = T0;
  ctx.horloge = () => t;
  ctx.avancer = (ms) => { t += ms; return t; };
  ctx.regler = (ms) => { t = ms; return t; };
  opened.push(ctx);
  return ctx;
}
function dossier() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-taches-')); dirs.push(d); return d; }
/** Arrêt propre (verrou rendu) ou brutal (le verrou reste jusqu'à l'échéance du bail). */
function arreter(ctx, { brutal = false } = {}) {
  if (brutal) { ctx.taches.arrete = true; ACTIFS_OUBLIER(ctx); } else arreterTaches(ctx);
  ctx.db.close();
}
// arrêt brutal : le processus disparaît sans rendre le verrou (son crochet de sortie ne passera pas)
const ACTIFS_OUBLIER = (ctx) => { ctx.taches.tient = false; };
after(() => {
  for (const c of opened) { try { arreterTaches(c); } catch { /* */ } try { if (c.db.open) c.db.close(); } catch { /* */ } }
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

// genres de tâches des tests : effet dans une table de la base (même transaction que la marque « faite »)
const effets = (ctx) => { ctx.db.exec('CREATE TABLE IF NOT EXISTS t_effets (k TEXT, at TEXT)'); return ctx.db.prepare('SELECT k FROM t_effets ORDER BY rowid').all().map((r) => r.k); };
const ratesAvant = new Map();
definirTache('test.effet', { run(ctx, { k }) { effets(ctx); ctx.db.prepare('INSERT INTO t_effets (k, at) VALUES (?, ?)').run(k, new Date(ctx.horloge()).toISOString()); } });
// écrit son effet puis échoue : la transaction annule l'effet (rien de fait à moitié)
definirTache('test.capricieux', {
  delais: [10, 60],
  maxAttempts: 3,
  run(ctx, { k, rate }) {
    effets(ctx);
    ctx.db.prepare('INSERT INTO t_effets (k, at) VALUES (?, ?)').run(k, '');
    const n = (ratesAvant.get(k) || 0) + 1;
    ratesAvant.set(k, n);
    if (n <= rate) throw new Error(`raté n° ${n}`);
  },
});
definirTache('test.recurrente', { run(ctx) { effets(ctx); ctx.db.prepare('INSERT INTO t_effets (k, at) VALUES (?, ?)').run('rec', new Date(ctx.horloge()).toISOString()); } });
let envois = 0;
definirTache('test.envoi', { async: true, rejouable: false, async run() { envois++; await new Promise((r) => setTimeout(r, 5)); } });
definirTache('test.rejouable', { run(ctx, { k }) { effets(ctx); ctx.db.prepare('INSERT INTO t_effets (k, at) VALUES (?, ?)').run(k, ''); } });
definirTache('test.essai', { horsEssai: true, run(ctx) { effets(ctx); ctx.db.prepare('INSERT INTO t_effets (k, at) VALUES (?, ?)').run('essai', ''); } });

test('planifier : exécutée à son heure, une seule fois ; clé unique (replanifier déplace) ; annuler', async () => {
  const ctx = processus(dossier());
  planifier(ctx, 'test.effet', { k: 'a' }, { delaiSec: 60 });
  assert.deepEqual(await passer(ctx), { tient: true, faites: 0, echecs: 0, lancees: 0 }, 'pas encore due');
  ctx.avancer(60_000);
  assert.equal((await passer(ctx)).faites, 1);
  assert.equal((await passer(ctx)).faites, 0, 'jamais deux fois');
  assert.deepEqual(effets(ctx), ['a']);
  // même clé : une seule tâche en attente, à la dernière heure demandée, avec les dernières données
  const id1 = planifier(ctx, 'test.effet', { k: 'b1' }, { delaiSec: 30, cle: 'k:b' });
  const id2 = planifier(ctx, 'test.effet', { k: 'b2' }, { delaiSec: 90, cle: 'k:b' });
  assert.equal(id1, id2);
  assert.equal(ctx.db.prepare("SELECT COUNT(*) n FROM tasks WHERE cle = 'k:b'").get().n, 1);
  ctx.avancer(60_000);
  assert.equal((await passer(ctx)).faites, 0, 'déplacée à 90 s');
  ctx.avancer(30_000);
  await passer(ctx);
  assert.deepEqual(effets(ctx), ['a', 'b2']);
  // annuler : plus rien à faire ; la clé peut resservir ensuite
  planifier(ctx, 'test.effet', { k: 'c' }, { delaiSec: 10, cle: 'k:c' });
  assert.equal(annuler(ctx, 'k:c'), true);
  assert.equal(annuler(ctx, 'k:c'), false);
  ctx.avancer(20_000);
  await passer(ctx);
  assert.deepEqual(effets(ctx), ['a', 'b2']);
  planifier(ctx, 'test.effet', { k: 'c2' }, { cle: 'k:c' });
  await passer(ctx);
  assert.deepEqual(effets(ctx), ['a', 'b2', 'c2']);
  assert.throws(() => planifier(ctx, 'test.inconnue'), /tâche inconnue/);
});

test('essais limités à délai croissant ; un échec n’a aucun effet à moitié ; essais épuisés → journal des erreurs', async () => {
  const ctx = processus(dossier());
  // réussit au 3e essai : 10 s puis 60 s d'attente
  planifier(ctx, 'test.capricieux', { k: 'x', rate: 2 });
  assert.equal((await passer(ctx)).echecs, 1);
  let row = ctx.db.prepare("SELECT * FROM tasks WHERE kind = 'test.capricieux'").get();
  assert.equal(row.status, 'pending');
  assert.equal(row.attempts, 1);
  assert.equal(Date.parse(row.run_at) - ctx.horloge(), 10_000);
  assert.match(row.last_error, /raté n° 1/);
  assert.deepEqual(effets(ctx), [], 'effet annulé avec l’échec');
  ctx.avancer(10_000);
  await passer(ctx);
  row = ctx.db.prepare('SELECT * FROM tasks WHERE id = ?').get(row.id);
  assert.equal(Date.parse(row.run_at) - ctx.horloge(), 60_000, 'délai croissant');
  ctx.avancer(59_000);
  assert.equal((await passer(ctx)).faites, 0);
  ctx.avancer(1000);
  assert.equal((await passer(ctx)).faites, 1);
  assert.deepEqual(effets(ctx), ['x'], 'un seul effet, celui de l’essai réussi');
  assert.equal(ctx.db.prepare('SELECT status FROM tasks WHERE id = ?').get(row.id).status, 'done');
  // ne réussit jamais : abandonnée après 3 essais, inscrite au journal des erreurs de l'administrateur
  planifier(ctx, 'test.capricieux', { k: 'y', rate: 99 });
  for (let i = 0; i < 3; i++) { await passer(ctx); ctx.avancer(3600_000); }
  const failed = ctx.db.prepare("SELECT * FROM tasks WHERE status = 'failed'").get();
  assert.equal(failed.attempts, 3);
  const log = ctx.db.prepare("SELECT * FROM error_log WHERE place = 'tâche:test.capricieux'").get();
  assert.ok(log, 'journal des erreurs');
  assert.equal(log.source, 'server');
  assert.match(log.message, /Tâche planifiée « test\.capricieux » en échec après 3 essai\(s\) : raté n° 3/);
  assert.equal(etatTaches(ctx).failed24h, 1);
  // délais par défaut : 30 s × 4^n, plafonnés à 6 h
  assert.deepEqual([1, 2, 3, 9].map((n) => delaiEssai({}, n)), [30, 120, 480, 6 * 3600]);
});

test('tâche récurrente : en retard après un long arrêt, elle passe une seule fois puis reprend son rythme ; heure de nuit', async () => {
  const dir = dossier();
  let ctx = processus(dir);
  recurrente(ctx, 'test.recurrente', 300, { premierDansSec: 30 });
  recurrente(ctx, 'test.recurrente', 300, { premierDansSec: 30 });
  assert.equal(ctx.db.prepare("SELECT COUNT(*) n FROM tasks WHERE kind = 'test.recurrente'").get().n, 1, 'idempotent');
  ctx.avancer(30_000);
  await passer(ctx);
  assert.equal(effets(ctx).length, 1);
  // arrêt de 3 heures (36 passages manqués) : un seul passage à la reprise, l'heure prévue a survécu
  arreter(ctx);
  ctx = processus(dir);
  ctx.regler(T0 + 30_000 + 3 * 3600_000);
  recurrente(ctx, 'test.recurrente', 300, { premierDansSec: 30 }); // le démarrage ne repousse pas l'heure prévue
  const r = await passer(ctx);
  assert.equal(r.faites, 1);
  assert.equal(effets(ctx).length, 2);
  const row = ctx.db.prepare("SELECT * FROM tasks WHERE kind = 'test.recurrente'").get();
  assert.equal(Date.parse(row.run_at) - ctx.horloge(), 300_000);
  assert.equal(row.status, 'pending');
  // heure de nuit : prochaine occurrence de l'heure locale, au moins intervalle − 23 h plus tard
  const base = new Date(2026, 11, 7, 22, 0, 0).getTime();
  const next = new Date(prochaine(base, 86400, 4));
  assert.equal(next.getHours(), 4);
  assert.ok(next.getTime() > base && next.getTime() - base <= 24 * 3600_000);
  const week = new Date(prochaine(base, 7 * 86400, 5));
  assert.equal(week.getHours(), 5);
  assert.ok(week.getTime() - base >= 6 * 86400_000 && week.getTime() - base <= 7 * 86400_000);
  // première exécution lancée dans l'heure qui précède : l'heure prévue le jour même, pas « maintenant + 24 h »
  const tot = new Date(2026, 11, 8, 1, 29, 0).getTime();
  const p1 = new Date(premiere(tot, 86400, 2));
  assert.equal(p1.getHours(), 2);
  assert.equal(p1.getDate(), 8);
  const p2 = new Date(premiere(new Date(2026, 11, 8, 2, 0, 0).getTime(), 86400, 2));
  assert.equal(p2.getHours(), 2);
  assert.equal(p2.getDate(), 9);
  const p3 = new Date(premiere(tot, 7 * 86400, 5));
  assert.equal(p3.getHours(), 5);
  assert.ok(p3.getTime() > tot && p3.getTime() - tot <= 7 * 86400_000);
});

test('redémarrage simulé : une tâche due pendant l’arrêt passe une fois à la reprise ; arrêt brutal : verrou repris à l’échéance du bail', async () => {
  const dir = dossier();
  let ctx = processus(dir);
  planifier(ctx, 'test.effet', { k: 'pendant-arret' }, { delaiSec: 60 });
  await passer(ctx);
  arreter(ctx); // arrêt propre : verrou rendu
  ctx = processus(dir);
  ctx.regler(T0 + 10 * 60_000); // due pendant l'arrêt
  assert.equal((await passer(ctx)).faites, 1);
  assert.deepEqual(effets(ctx), ['pendant-arret']);
  // arrêt brutal au milieu d'une exécution : la tâche reste « en cours » au nom du processus tombé
  planifier(ctx, 'test.rejouable', { k: 'rejouee' });
  planifier(ctx, 'test.envoi', {});
  const holder = ctx.taches.holder;
  ctx.db.prepare("UPDATE tasks SET status = 'running', attempts = 1, locked_by = ? WHERE status = 'pending'").run(holder);
  arreter(ctx, { brutal: true });
  const ctx2 = processus(dir);
  ctx2.regler(T0 + 10 * 60_000 + 1000);
  assert.equal((await passer(ctx2)).tient, false, 'le bail du processus tombé court encore');
  assert.deepEqual(effets(ctx2), ['pendant-arret']);
  ctx2.avancer(BAIL_MS);
  const r = await passer(ctx2);
  assert.equal(r.tient, true, 'verrou repris à l’échéance');
  assert.deepEqual(effets(ctx2), ['pendant-arret', 'rejouee'], 'tâche rejouable refaite');
  const envoi = ctx2.db.prepare("SELECT * FROM tasks WHERE kind = 'test.envoi'").get();
  assert.equal(envoi.status, 'failed', 'un envoi interrompu n’est jamais refait (pas de doublon)');
  assert.match(envoi.last_error, /interrompue par un arrêt du serveur/);
  assert.equal(envois, 0);
  assert.ok(ctx2.db.prepare("SELECT 1 FROM error_log WHERE place = 'tâche:test.envoi'").get());
});

test('verrou : un seul processus exécute les tâches ; l’autre prend le relais quand le premier s’arrête', async () => {
  const dir = dossier();
  const a = processus(dir);
  const b = processus(dir);
  assert.equal((await passer(a)).tient, true);
  planifier(b, 'test.effet', { k: 'une-fois' }); // planifiée par b, exécutée par celui qui tient le verrou
  assert.equal((await passer(b)).tient, false, 'b attend son tour');
  await passer(a);
  assert.equal(prendreVerrou(b), false);
  assert.deepEqual(effets(a), ['une-fois']);
  assert.equal(etatTaches(a).lock.here, true);
  assert.equal(etatTaches(b).lock.here, false);
  // le bail se renouvelle à chaque passage de a
  a.avancer(BAIL_MS - 1000); b.avancer(BAIL_MS - 1000);
  await passer(a);
  a.avancer(30_000); b.avancer(30_000);
  assert.equal(prendreVerrou(b), false, 'bail renouvelé');
  arreter(a);
  planifier(b, 'test.effet', { k: 'par-b' });
  assert.equal((await passer(b)).tient, true, 'verrou rendu à l’arrêt de a');
  assert.deepEqual(effets(b), ['une-fois', 'par-b']);
});

test('async : un envoi ne bloque pas les autres tâches ; concurrence 1 ; attendreEnCours', async () => {
  const ctx = processus(dossier());
  envois = 0;
  planifier(ctx, 'test.envoi', {});
  planifier(ctx, 'test.envoi', {});
  planifier(ctx, 'test.effet', { k: 'pendant-envoi' });
  const r = await passer(ctx);
  assert.equal(r.lancees, 1, 'un envoi à la fois');
  assert.equal(r.faites, 1, 'la tâche synchrone passe pendant l’envoi');
  await attendreEnCours(ctx);
  await passer(ctx);
  await attendreEnCours(ctx);
  assert.equal(envois, 2);
  assert.equal(ctx.db.prepare("SELECT COUNT(*) n FROM tasks WHERE kind = 'test.envoi' AND status = 'done'").get().n, 2);
});

test('environnement d’essai : une tâche « horsEssai » n’est jamais exécutée (copie des données) ; genre inconnu gardé', async () => {
  const dir = dossier();
  const prod = processus(dir);
  planifier(prod, 'test.essai', {});
  prod.db.prepare("INSERT INTO tasks (id, kind, payload, run_at, status, attempts, max_attempts, created_at, updated_at) VALUES ('inconnue0001', 'version.future', '{}', ?, 'pending', 0, 5, ?, ?)")
    .run(new Date(T0 - 1000).toISOString(), new Date(T0).toISOString(), new Date(T0).toISOString());
  arreter(prod);
  const essai = processus(dir, { GRIMOIRE_ESSAI: '1' });
  await passer(essai);
  assert.deepEqual(effets(essai), [], 'rien n’est exécuté dans l’essai');
  const row = essai.db.prepare("SELECT * FROM tasks WHERE kind = 'test.essai'").get();
  assert.equal(row.status, 'pending');
  assert.ok(Date.parse(row.run_at) > essai.horloge(), 'repoussée');
  const fut = essai.db.prepare("SELECT * FROM tasks WHERE id = 'inconnue0001'").get();
  assert.equal(fut.status, 'pending', 'genre inconnu (version plus récente) : gardé pour plus tard');
  assert.equal(fut.attempts, 0);
});

test('ménage : tâches finies (7 j) et abandonnées (30 j) effacées, état durable échu effacé', async () => {
  const ctx = processus(dossier());
  planifier(ctx, 'test.effet', { k: 'vieille' });
  await passer(ctx);
  ecrireEtat(ctx, 'essai', 'k1', { v: 1 }, { expiresAt: T0 + 1000 });
  ecrireEtat(ctx, 'essai', 'k2', { v: 2 });
  assert.deepEqual(lireEtat(ctx, 'essai', 'k1'), { v: 1 });
  ctx.avancer(8 * 86400_000);
  assert.equal(lireEtat(ctx, 'essai', 'k1'), null, 'échue : plus lue');
  const r = purgerTaches(ctx);
  assert.equal(r.taches, 1);
  assert.equal(r.etats, 1);
  assert.deepEqual(lireEtat(ctx, 'essai', 'k2'), { v: 2 });
});

test('courriels durables : chiffrés en base, envoyés après un redémarrage, jamais deux fois, effacés une fois partis', async () => {
  const dir = dossier();
  const down = await startFakeSmtp({ failData: 99 });
  let ctx = processus(dir, { SMTP_URL: down.url(), MAIL_FROM: 'grimoire@exemple.fr' });
  ctx.config.mailRetryMs = [60_000, 300_000];
  assert.equal(queueMail(ctx, { to: 'joueur@exemple.fr', subject: 'Lien secret', text: 'https://exemple.fr/#/reset/JETON-SECRET', kind: 'reset' }), true);
  const raw = ctx.db.prepare("SELECT payload FROM tasks WHERE kind = 'courriel.envoyer'").get().payload;
  assert.doesNotMatch(raw, /JETON-SECRET|Lien secret|joueur@exemple/, 'rien en clair dans la base');
  await passer(ctx); await attendreEnCours(ctx);
  let row = ctx.db.prepare("SELECT * FROM tasks WHERE kind = 'courriel.envoyer'").get();
  assert.equal(row.status, 'pending', 'refus passager : nouvel essai prévu');
  assert.equal(Date.parse(row.run_at) - ctx.horloge(), 60_000);
  assert.equal(mailState(ctx).queued, 1);
  await down.close();
  arreter(ctx);
  // redémarrage, serveur de courriel revenu : le courriel part au nouvel essai
  const up = await startFakeSmtp();
  ctx = processus(dir, { SMTP_URL: up.url(), MAIL_FROM: 'grimoire@exemple.fr' });
  ctx.regler(T0 + 61_000);
  await passer(ctx); await attendreEnCours(ctx);
  assert.equal(up.messages.length, 1);
  assert.match(up.messages[0].raw, /JETON-SECRET/);
  row = ctx.db.prepare('SELECT * FROM tasks WHERE id = ?').get(row.id);
  assert.equal(row.status, 'done');
  assert.equal(row.payload, '{}', 'effacé une fois parti');
  await passer(ctx); await attendreEnCours(ctx);
  assert.equal(up.messages.length, 1, 'jamais deux fois');
  // adresse refusée (définitif) : abandonné tout de suite, au journal des erreurs
  const rej = await startFakeSmtp({ rejectRcpt: true });
  ctx.config.smtpUrl = rej.url();
  queueMail(ctx, { to: 'inconnu@exemple.fr', subject: 's', text: 't', kind: 'invite' });
  await passer(ctx); await attendreEnCours(ctx);
  const bad = ctx.db.prepare("SELECT * FROM tasks WHERE kind = 'courriel.envoyer' AND status = 'failed'").get();
  assert.ok(bad, 'abandonné sans nouvel essai');
  assert.equal(bad.attempts, 1);
  assert.equal(bad.payload, '{}');
  await up.close(); await rej.close();
});

test('sondage : fermé à l’heure par la tâche durable, même quand l’heure passe pendant un redémarrage ; une seule fermeture', async () => {
  const srv = await startServer();
  try {
    const P = await party(srv);
    const B = `/api/campaigns/${P.cid}`;
    const s = await P.gm.post(`${B}/sessions`, { title: 'Soirée' });
    assert.ok([200, 201].includes(s.status), s.text);
    const p = await P.julien.post(`${B}/polls`, { question: 'Le pont ou la forêt ?', options: ['Le pont', 'La forêt'], duration: 30 });
    assert.equal(p.status, 201, p.text);
    const id = p.body.id;
    const task = srv.ctx.db.prepare("SELECT * FROM tasks WHERE cle = ?").get(`sondage:${id}`);
    assert.equal(task.kind, 'sondage.fermer');
    assert.equal(task.status, 'pending');
    assert.equal(Date.parse(task.run_at), Date.parse(p.body.endsAt) + 250);
    // arrêt du serveur avant l'heure ; l'heure passe pendant l'arrêt
    arreterTaches(srv.ctx);
    const back = (iso) => (iso ? new Date(Date.parse(iso) - 60_000).toISOString() : iso);
    const row = srv.ctx.db.prepare('SELECT data, version FROM entries WHERE id = ?').get(id);
    const d = parseJson(row.data);
    srv.ctx.db.prepare('UPDATE entries SET data = ? WHERE id = ?').run(toJson({ ...d, openedAt: back(d.openedAt), endsAt: back(d.endsAt) }), id);
    srv.ctx.db.prepare('UPDATE tasks SET run_at = ? WHERE id = ?').run(back(task.run_at), task.id);
    // reprise : un autre processus sur la même base ferme le sondage, une fois
    const ctx2 = createContext(srv.ctx.config);
    ctx2.tachesManuel = true;
    opened.push(ctx2);
    const seen = [];
    ctx2.hub.publish = (cid, payload) => { seen.push(payload); };
    assert.equal((await passer(ctx2)).faites >= 1, true);
    const after1 = ctx2.db.prepare('SELECT data, version FROM entries WHERE id = ?').get(id);
    assert.ok(parseJson(after1.data).closedAt, 'fermé');
    assert.equal(after1.version, row.version + 1);
    assert.ok(seen.some((x) => x.kind === 'entry' || x.entryId === id || JSON.stringify(x).includes(id)), 'annoncé en temps réel');
    assert.equal(ctx2.db.prepare('SELECT status FROM tasks WHERE id = ?').get(task.id).status, 'done');
    // tâche rejouée (par exemple remise à faire à la main) : aucune seconde fermeture
    ctx2.db.prepare("UPDATE tasks SET status = 'pending' WHERE id = ?").run(task.id);
    await passer(ctx2);
    assert.equal(ctx2.db.prepare('SELECT version FROM entries WHERE id = ?').get(id).version, after1.version, 'aucun double effet');
    arreterTaches(ctx2);
    ctx2.db.close();
    // fermé à la main avant l'heure : la tâche est annulée
    const p2 = await P.julien.post(`${B}/polls`, { question: 'Encore ?', options: ['Oui', 'Non'], duration: 60 });
    assert.equal(p2.status, 201, p2.text);
    assert.equal((await P.julien.post(`${B}/polls/${p2.body.id}/close`, {})).status, 200);
    assert.equal(srv.ctx.db.prepare('SELECT status FROM tasks WHERE cle = ?').get(`sondage:${p2.body.id}`)?.status ?? 'cancelled', 'cancelled');
  } finally {
    await srv.close();
  }
});

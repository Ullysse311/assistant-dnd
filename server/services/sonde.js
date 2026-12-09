// Sondes de production (3.2, lot 8, QA11). COUPÉES PAR DÉFAUT : l'administrateur les allume (Réglages →
// Administration → Surveillance → Sonde de production) ; c'est à ce moment-là que le compte de la sonde et sa campagne
// cachée sont créés. Ensuite, la sonde passe après chaque démarrage du serveur (donc après chaque déploiement) puis
// chaque heure (tâche durable « sonde.passer ») et parcourt pour de vrai, par HTTP sur la boucle locale, les parcours clés :
//   connexion → fiche (la sienne, créée au premier passage) → temps réel (flux de SA campagne) → dés (un jet, reçu par le
//   flux) → connecteur Claude (métadonnées OAuth publiques, /mcp qui exige un jeton) → déconnexion.
// La sonde ne lit ni ne touche jamais les données des joueurs : son compte n'est membre que de sa campagne (joueur,
// sans MJ : la double authentification obligatoire des MJ ne la bloque pas), chaque adresse qu'elle demande ne porte
// que l'identifiant de cette campagne (vérifié par les tests). Résultat : point « probe » du bilan de santé (surveillé par
// les alertes quand la sonde est allumée), tableau de bord, et /api/health en local (serveur.mjs etat).
// Éteindre la sonde arrête ses passages et bloque son compte ; la rallumer le débloque (même compte, même campagne).
import { newId, newToken, now } from '../lib/ids.js';
import { encrypt, decrypt } from '../lib/crypto.js';
import { createUser } from './users.js';
import { definirTache, recurrente, retirerRecurrente, planifier, lireEtat, ecrireEtat } from '../lib/taches.js';
import { lirePolitique, ecrirePolitique } from '../lib/politique.js';
import { logAdmin } from '../lib/audit.js';
import { AppError } from '../lib/errors.js';

export const CLE_SONDE = 'probe.enabled';
export const ETAPES = ['login', 'sheet', 'realtime', 'dice', 'connector', 'logout'];
/** Résultat « en retard » au-delà de ce délai (le passage est horaire). */
export const RETARD_MS = 3 * 3600e3;
const DELAI_MS = 10_000;

/** La sonde est-elle allumée ? @param {any} ctx */
export const sondeOn = (ctx) => lirePolitique(ctx, CLE_SONDE) === 'on';
/** Compte et campagne de la sonde (ou null). @param {any} ctx */
export const compteSonde = (ctx) => { try { return lireEtat(ctx, 'sonde', 'compte'); } catch { return null; } };
/** Dernier résultat (ou null). @param {any} ctx */
export const dernierResultat = (ctx) => { try { return lireEtat(ctx, 'sonde', 'resultat'); } catch { return null; } };

/** État pour l'administrateur : allumée, compte (identifiant seulement), dernier résultat. @param {any} ctx */
export function etatSonde(ctx) {
  const c = compteSonde(ctx);
  return { enabled: sondeOn(ctx), account: c ? { username: c.username, campaignName: c.campaignName } : null, last: dernierResultat(ctx), steps: ETAPES };
}

/** Résumé court (« ok », « failed », « pending ») pour /api/health en local, ou null quand la sonde est éteinte. @param {any} ctx */
export function resumeSonde(ctx) {
  if (!sondeOn(ctx)) return null;
  const r = dernierResultat(ctx);
  return r ? { state: r.ok ? 'ok' : 'failed', at: r.at, failed: r.steps?.filter((s) => !s.ok).map((s) => s.id) || [] } : { state: 'pending' };
}

/** Crée le compte et la campagne cachée de la sonde (une seule fois). @param {any} ctx */
function creerCompte(ctx) {
  const deja = compteSonde(ctx);
  if (deja && ctx.db.prepare('SELECT 1 FROM users WHERE id = ?').get(deja.userId) && ctx.db.prepare('SELECT 1 FROM campaigns WHERE id = ?').get(deja.campaignId)) return deja;
  const pass = newToken(24);
  const username = `sonde-${newId(6).toLowerCase().replace(/[^a-z0-9]/g, 'x')}`;
  const u = createUser(ctx, { username, displayName: 'Sonde du Grimoire', password: pass, lang: 'fr' });
  const cid = newId();
  const t = now();
  const campaignName = 'Sonde du Grimoire (automatique)';
  ctx.db.transaction(() => {
    ctx.db.prepare('INSERT INTO campaigns (id, name, settings, created_at, created_by) VALUES (?, ?, ?, ?, ?)').run(cid, campaignName, JSON.stringify({ sonde: true, lang: 'fr' }), t, u.id);
    // joueur, sans MJ : la sonde ne mène rien et n'est concernée ni par l'obligation de double authentification des MJ
    // ni par celle des administrateurs
    ctx.db.prepare("INSERT INTO memberships (campaign_id, user_id, role, joined_at) VALUES (?, ?, 'player', ?)").run(cid, u.id, t);
  })();
  const c = { userId: u.id, username, campaignId: cid, campaignName, pass: encrypt(ctx.config.secret, pass), createdAt: t };
  ecrireEtat(ctx, 'sonde', 'compte', c);
  return c;
}

/**
 * Allume la sonde (confirmé, journalisé) : compte et campagne créés au premier allumage, compte débloqué, premier passage
 * dans la minute puis chaque heure.
 * @param {any} ctx @param {any} admin @param {{ confirm?: unknown }} body
 */
export function allumerSonde(ctx, admin, { confirm } = {}) {
  if (confirm !== true) throw new AppError(400, 'confirm_required', 'Confirmation requise.');
  const c = creerCompte(ctx);
  ctx.db.prepare('UPDATE users SET disabled = 0 WHERE id = ?').run(c.userId);
  const avant = sondeOn(ctx);
  ecrirePolitique(ctx, CLE_SONDE, 'on', admin?.id);
  planifierSonde(ctx, { premierDansSec: 30 });
  if (!avant) logAdmin(ctx, admin?.id || null, 'probe_enabled', { detail: { username: c.username } });
  return etatSonde(ctx);
}

/**
 * Éteint la sonde (confirmé, journalisé) : plus aucun passage, compte bloqué (rien ne peut s'en servir).
 * @param {any} ctx @param {any} admin @param {{ confirm?: unknown }} body
 */
export function eteindreSonde(ctx, admin, { confirm } = {}) {
  if (confirm !== true) throw new AppError(400, 'confirm_required', 'Confirmation requise.');
  const avant = sondeOn(ctx);
  ecrirePolitique(ctx, CLE_SONDE, 'off', admin?.id);
  retirerRecurrente(ctx, 'sonde.passer');
  const c = compteSonde(ctx);
  if (c) ctx.db.prepare('UPDATE users SET disabled = 1 WHERE id = ?').run(c.userId);
  if (avant) logAdmin(ctx, admin?.id || null, 'probe_disabled', { detail: { username: c?.username || null } });
  return etatSonde(ctx);
}

/** Adresse locale du serveur (posée par server/index.js après l'écoute ; tests : ctx.adresseLocale). @param {any} ctx */
const adresse = (ctx) => ctx.adresseLocale || `http://127.0.0.1:${ctx.config.port}`;

/**
 * Un passage de la sonde. Rend et enregistre { at, ok, ms, steps: [{ id, ok, ms, error? }], version }. o.urls reçoit
 * chaque adresse demandée (tests : la sonde n'ouvre que sa campagne).
 * @param {any} ctx @param {{ urls?: string[], fetchImpl?: typeof fetch }} [o]
 */
export async function passerSonde(ctx, { urls = [], fetchImpl = fetch } = {}) {
  const c = compteSonde(ctx);
  const t0 = Date.now();
  const steps = [];
  if (!sondeOn(ctx) || !c) return null;
  const base = adresse(ctx);
  const C = `/api/campaigns/${c.campaignId}`;
  let cookie = '';
  const appel = async (method, url, body) => {
    urls.push(url);
    const h = { 'x-grimoire': '1', accept: 'application/json', 'user-agent': 'grimoire-sonde' };
    if (body !== undefined) h['content-type'] = 'application/json';
    if (cookie) h.cookie = cookie;
    const r = await fetchImpl(base + url, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(DELAI_MS), redirect: 'manual' });
    for (const s of r.headers.getSetCookie?.() || []) { const [pair] = s.split(';'); if (pair.startsWith('gdg_session=')) cookie = pair; }
    const text = await r.text();
    let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* */ }
    return { status: r.status, json, text, headers: r.headers };
  };
  const etape = async (id, fn) => {
    const s0 = Date.now();
    try { await fn(); steps.push({ id, ok: true, ms: Date.now() - s0 }); return true; } catch (e) { steps.push({ id, ok: false, ms: Date.now() - s0, error: String(e?.message || e).slice(0, 200) }); return false; }
  };
  const attendu = (r, ...ok) => { if (!ok.includes(r.status)) throw new Error(`${r.status} ${r.json?.error?.code || ''}`.trim()); return r; };
  let flux = null;
  try {
    const pass = decrypt(ctx.config.secret, c.pass);
    if (await etape('login', async () => { attendu(await appel('POST', '/api/auth/login', { username: c.username, password: pass }), 200); if (!cookie) throw new Error('pas de session'); })) {
      await etape('sheet', async () => {
        const list = attendu(await appel('GET', `${C}/characters`), 200).json?.items || [];
        let id = list.find((x) => x.mine)?.id;
        if (!id) id = attendu(await appel('POST', `${C}/characters`, { name: 'Sentinelle', options: { class: 'fighter', species: 'human', level: 1 } }), 200, 201).json?.id;
        const fiche = attendu(await appel('GET', `${C}/characters/${id}`), 200).json;
        if (!fiche?.id && !fiche?.character?.id) throw new Error('fiche illisible');
      });
      // temps réel : flux de SA campagne ouvert avant le jet, qui doit l'annoncer
      let recu = null;
      const okFlux = await etape('realtime', async () => {
        urls.push(`${C}/events`);
        const ctl = new AbortController();
        const r = await fetchImpl(`${base}${C}/events`, { headers: { cookie, accept: 'text/event-stream', 'user-agent': 'grimoire-sonde' }, signal: ctl.signal });
        if (r.status !== 200 || !r.body) { ctl.abort(); throw new Error(String(r.status)); }
        const reader = r.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        flux = { ctl };
        recu = new Promise((resolve) => {
          const fin = setTimeout(() => resolve(false), DELAI_MS);
          (async () => {
            try {
              for (;;) {
                const { value, done } = await reader.read();
                if (done) break;
                buf += dec.decode(value, { stream: true });
                if (/"kind":"dice"/.test(buf)) { clearTimeout(fin); resolve(true); return; }
                if (buf.length > 200_000) buf = buf.slice(-10_000);
              }
            } catch { /* flux fermé */ }
            clearTimeout(fin); resolve(false);
          })();
        });
        // le flux est ouvert quand « hello » arrive
        const debut = Date.now();
        while (!/event: hello/.test(buf) && Date.now() - debut < DELAI_MS) await new Promise((ok) => setTimeout(ok, 20));
        if (!/event: hello/.test(buf)) throw new Error('flux muet');
      });
      await etape('dice', async () => {
        attendu(await appel('POST', `${C}/dice`, { expr: '1d20', label: 'Sonde', visibility: 'group' }), 200, 201);
        if (okFlux && !(await recu)) throw new Error('jet non reçu par le flux temps réel');
      });
      await etape('connector', async () => {
        const meta = attendu(await appel('GET', '/.well-known/oauth-authorization-server'), 200).json;
        if (!meta?.issuer) throw new Error('métadonnées OAuth illisibles');
        const r = await appel('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' });
        if (r.status !== 401) throw new Error(`/mcp sans jeton : ${r.status}`);
      });
      await etape('logout', async () => { attendu(await appel('POST', '/api/auth/logout', {}), 200, 204); });
    }
  } finally {
    try { flux?.ctl.abort(); } catch { /* */ }
  }
  const out = { at: new Date().toISOString(), ok: steps.length === ETAPES.length && steps.every((s) => s.ok), ms: Date.now() - t0, steps, version: ctx.version };
  ecrireEtat(ctx, 'sonde', 'resultat', out);
  return out;
}

definirTache('sonde.passer', { async: true, horsTransaction: true, rejouable: false, maxAttempts: 1, async run(ctx) { await passerSonde(ctx); } });

/**
 * Passages de la sonde (server/index.js au démarrage, et à l'allumage) : un passage peu après le démarrage (après chaque
 * déploiement), puis chaque heure. Rien quand la sonde est éteinte.
 * @param {any} ctx @param {{ premierDansSec?: number }} [o]
 */
export function planifierSonde(ctx, { premierDansSec = 90 } = {}) {
  if (!sondeOn(ctx)) { retirerRecurrente(ctx, 'sonde.passer'); return false; }
  recurrente(ctx, 'sonde.passer', 3600, { premierDansSec: 3600 });
  planifier(ctx, 'sonde.passer', {}, { delaiSec: premierDansSec, cle: 'sonde.demarrage' });
  return true;
}

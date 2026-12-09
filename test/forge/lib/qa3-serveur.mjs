// Forge, QA3 : les mêmes propriétés à travers le vrai serveur (en mémoire, dossier temporaire), pour le journal (BK4).
// Pour chaque fiche tirée au hasard (lib/qa3-generateur.mjs), créée par un joueur dans une campagne de sa version de règles :
//   - la fiche relue est celle qu'on a enregistrée (mêmes valeurs calculées que la fiche du générateur) ;
//   - une suite de gestes au hasard par la route des actions ; l'état reconstruit par le journal à chaque événement
//     (GET …/timeline/state?event=) est exactement la fiche enregistrée après ce geste ;
//   - annuler, geste après geste, rend chaque état précédent exact ; rétablir rejoue chaque état exact ;
//   - après tout cela, le journal reconstruit encore la fiche actuelle, sans approximation.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as R from '../../../shared/rules/index.js';
import { egal } from '../../../shared/journal.js';
import { hasard, un, ficheAuHasard } from './qa3-generateur.mjs';
import { GESTES } from './qa3-proprietes.mjs';

/** Premier chemin où deux données diffèrent (pour un message lisible). */
export function ecart(a, b, p = '') {
  if (egal(a, b)) return null;
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const e = ecart(a[k], b[k], p ? `${p}.${k}` : k); if (e) return e; }
  }
  const court = (v) => { const t = JSON.stringify(v); return t === undefined ? 'absent' : t.length > 60 ? `${t.slice(0, 60)}…` : t; };
  return `${p || '(fiche)'} : ${court(a)} ≠ ${court(b)}`;
}

const imp = (racine, f) => import(pathToFileURL(path.join(racine, f)).href);
/** Serveur réel en mémoire (dossier temporaire), sans limite de débit, avec un MJ et un joueur dans une campagne. */
async function demarrer(racine) {
  const { loadConfig } = await imp(racine, 'server/config.js');
  const { createContext, createApp } = await imp(racine, 'server/app.js');
  const { createUser } = await imp(racine, 'server/services/users.js');
  const { arreterTaches } = await imp(racine, 'server/lib/taches.js');
  const { makeClient } = await imp(racine, 'test/server/helpers.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-qa3-'));
  const config = loadConfig({ DATA_DIR: dir, PORT: '0', LOG_LEVEL: 'silent', BASE_URL: 'http://127.0.0.1:0', VAPID_AUTO: '0', ALERTS: '0' });
  config.loginRateLimit = 1e6; config.apiRateLimit = 1e9; config.limitesCompte = false;
  const ctx = createContext(config);
  const app = await createApp(ctx);
  const server = await new Promise((resolve) => { const x = app.listen(0, '127.0.0.1', () => resolve(x)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  config.baseUrl = base;
  const compte = async (username, isAdmin = false) => {
    createUser(ctx, { username, displayName: username, password: 'forge-qa3-motdepasse', isAdmin });
    const c = makeClient(base);
    const r = await c.post('/api/auth/login', { username, password: 'forge-qa3-motdepasse' });
    if (r.status !== 200) throw new Error(`connexion ${username} : ${r.status}`);
    return c;
  };
  return {
    async groupe() {
      const mj = await compte('qa3-mj', true);
      const cid = (await mj.post('/api/campaigns', { name: 'Forge QA3' })).body.id;
      const inv = (await mj.post(`/api/campaigns/${cid}/invites`, { role: 'player' })).body;
      const joueur = makeClient(base);
      const r = await joueur.post(`/api/invites/${inv.token}/accept`, { username: 'qa3-joueur', password: 'forge-qa3-motdepasse', displayName: 'Joueur QA3' });
      if (r.status !== 201) throw new Error(`invitation : ${r.status}`);
      return { gm: mj, joueur, cid };
    },
    async close() { arreterTaches(ctx); ctx.hub.closeAll(); await new Promise((r) => server.close(r)); server.closeAllConnections?.(); ctx.db.close(); fs.rmSync(dir, { recursive: true, force: true }); },
  };
}

/**
 * @param {{ racine: string, d: any, graines: number[], gestes?: number, journal?: (t: string) => void }} o
 * @returns {Promise<{ fiches: number, gestes: number, annules: number, retablis: number, etats: number, problemes: any[] }>}
 */
export async function proprietesServeur({ racine, d, graines, gestes = 10, journal = () => {} }) {
  const srv = await demarrer(racine);
  const problemes = [];
  const n = { fiches: 0, gestes: 0, annules: 0, retablis: 0, etats: 0 };
  try {
    const P = await srv.groupe();
    const B = `/api/campaigns/${P.cid}`;
    let version = 'srd52';
    for (const graine of graines) {
      const pb = (regle, message, extra = {}) => problemes.push({ regle: `serveur:${regle}`, message, graine, ...extra });
      const f = ficheAuHasard(graine, d);
      if (f.recette.ruleset !== version) { await P.gm.patch(B, { settings: { ruleset: f.recette.ruleset } }); version = f.recette.ruleset; }
      const cree = await P.joueur.post(`${B}/characters`, { name: f.sheet.name, sheet: f.sheet });
      if (cree.status !== 201) { pb('creation', `fiche refusée à la création (${cree.status} ${cree.body?.code || ''} ${cree.body?.error || ''})`); continue; }
      n.fiches++;
      const id = cree.body.id;
      const C = `${B}/characters/${id}`;
      const lire = async () => (await P.joueur.get(C)).body?.sheet;
      let s = await lire();
      if (f.recette.ruleset === 'srd52') {
        const e = ecart(R.derive(R.normalizeSheet(f.sheet)), R.derive(R.normalizeSheet(s)));
        if (e) pb('relire', `valeurs calculées différentes après enregistrement : ${e}`);
      }
      // une suite de gestes ; les états enregistrés, dans l'ordre (le premier : la fiche créée)
      const etats = [s];
      const r = hasard(graine * 7919 + 13);
      const noms = Object.keys(GESTES).filter((a) => !['advance', 'levelUp'].includes(a) || r() < 0.5);
      for (let k = 1; k <= gestes; k++) {
        const action = un(r, noms);
        const args = GESTES[action](r, s);
        const res = await P.joueur.post(`${C}/actions`, { action, args });
        if (res.status >= 500) { pb('exception', `${action} : erreur ${res.status} ${res.text.slice(0, 120)}`, { etape: k, action, args }); break; }
        if (res.status !== 200) continue; // refus de règle (400) : rien n'est enregistré
        n.gestes++;
        s = await lire();
        if (!egal(s, res.body.character?.sheet)) pb('relire', `la fiche relue diffère de la réponse du geste : ${ecart(res.body.character?.sheet, s)}`, { etape: k, action });
        etats.push(s);
      }
      // le journal reconstruit chaque état exactement
      const frise = (await P.joueur.get(`${C}/timeline?limit=200&tout=1`)).body;
      const evs = (frise?.items || frise?.events || []).filter((x) => x.id != null).sort((a, b) => a.id - b.id);
      let i = 0;
      for (const ev of evs) {
        const st = (await P.joueur.get(`${C}/timeline/state?event=${ev.id}`)).body;
        n.etats++;
        if (!st?.sheet) { pb('journal', `état introuvable pour l’événement ${ev.id} (${ev.kind})`); continue; }
        if (st.approx) pb('journal', `état approché pour l’événement ${ev.id} (${ev.kind})`);
        let j = i;
        while (j < etats.length && !egal(etats[j], st.sheet)) j++;
        if (j === etats.length) { pb('journal', `l’état reconstruit après l’événement ${ev.id} (${ev.kind}) n’est aucun état enregistré : ${ecart(etats[Math.min(i, etats.length - 1)], st.sheet)}`); continue; }
        i = j;
      }
      // annuler, geste après geste : chaque état précédent, exact
      for (let k = etats.length - 1; k >= 1; k--) {
        const u = await P.joueur.post(`${C}/undo`, {});
        if (u.status !== 200) { pb('annuler', `annuler refusé (${u.status} ${u.body?.code || ''}) alors qu’il reste ${k} geste(s)`); break; }
        n.annules++;
        const apres = await lire();
        if (!egal(apres, etats[k - 1])) { pb('annuler', `annuler ne rend pas l’état exact : ${ecart(etats[k - 1], apres)}`, { etape: k }); break; }
      }
      // rétablir : rejoue la dernière annulation, exactement
      if (etats.length > 1) {
        const rr = await P.joueur.post(`${C}/redo`, {});
        if (rr.status !== 200) pb('retablir', `rétablir refusé (${rr.status} ${rr.body?.code || ''})`);
        else {
          n.retablis++;
          const apres = await lire();
          if (!egal(apres, etats[1])) pb('retablir', `rétablir ne rend pas l’état exact : ${ecart(etats[1], apres)}`);
        }
      }
      // le journal suit encore la fiche actuelle (après annulations et rétablissement)
      const fin = (await P.joueur.get(`${C}/timeline/state`)).body;
      const der = (await P.joueur.get(`${C}/timeline?limit=1&tout=1`)).body;
      const dernier = (der?.items || der?.events || [])[0];
      if (dernier?.id != null) {
        const st = (await P.joueur.get(`${C}/timeline/state?event=${dernier.id}`)).body;
        if (!st?.sheet || st.approx || !egal(st.sheet, fin?.sheet)) pb('journal', `après annuler et rétablir, le journal ne reconstruit plus la fiche actuelle : ${ecart(fin?.sheet, st?.sheet)}`);
      }
      journal(`QA3 serveur : graine ${graine} (${f.recette.ruleset}, ${f.recette.classe}, niveau ${f.recette.niveau}) : ${etats.length - 1} geste(s), ${evs.length} événement(s)`);
    }
  } finally { await srv.close(); }
  return { ...n, problemes };
}

// Forge (QA4) : écritures rejouées. 1) Chaque écriture déclarée, envoyée deux fois avec la même Idempotency-Key (ce
// que fait le client quand le réseau hésite) : la seconde rend la réponse de la première (en-tête Idempotent-Replay,
// même statut, même corps) et n'écrit rien en base. Les écritures anonymes (carte X, bilan) et celles qui portent un
// secret (double authentification) ne sont jamais gardées : la seconde n'a pas l'en-tête. 2) Les gestes uniques
// (vote d'un sondage, vote d'une rumeur, don accepté, réponse à une demande de jet, bilan de sécurité, présence à la
// soirée), envoyés deux fois SANS clé : aucun double effet (état de la cible inchangé après la seconde).
import { ETATS, NOMS_ACTEURS, creerCampagne } from './api-monde.mjs';
import { preparer, preparerRequete } from './api-matrice.mjs';
import { acteurAutorise } from './api-hostile.mjs';
import { creer } from './api-prep.mjs';

const ANON_WRITES = /^\/api\/campaigns\/[^/]+\/safety\/(?:x|feedback)(?:\?|$)/;
const SECRET_WRITES = /^\/api\/me\/(?:2fa|api-tokens)(?:\/|\?|$)/; // comme server/lib/http.js (3.1 : jetons d'API)
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const ecritures = (ctx) => ctx.db.prepare('SELECT total_changes() AS n').get().n;
let nCle = 0;

/** Rejeu avec Idempotency-Key, route par route. */
async function rejeuCles(m, { routes, decl, journal }) {
  const problemes = [];
  const chiffres = { routes: 0, rejouees: 0, nonGardees: 0, horsJson: 0, sansCompte: 0, ignorees: 0 };
  const f0 = m.campagnes.E1 || Object.values(m.campagnes)[0];
  const ordre = (r) => decl.get(r.cle)?.ordre || 0;
  const liste = routes.filter((r) => r.methode !== 'GET' && decl.has(r.cle) && !decl.get(r.cle).sauter).sort((a, b) => ordre(a) - ordre(b));
  for (const route of liste) {
    const d0 = decl.get(route.cle);
    const d = d0.variantes ? { ...d0, ...d0.variantes[0], variantes: undefined } : d0;
    const acteur = acteurAutorise(d, route);
    chiffres.routes++;
    let f = f0;
    if (d.isole) f = { ...f0, ...(await creerCampagne(m, { etat: ETATS.E1, nom: 'Forge rejeu', leger: !d.isolePleine })) };
    const prep = await preparer(m, d, f, acteur, { etat: ETATS.E1, nomEtat: 'E1' });
    const cle = `forge-rejeu-${process.pid}-${++nCle}`;
    const q = preparerRequete(m, route, d, f, acteur, { prep, entetes: { 'idempotency-key': cle } });
    if (q.erreur) { chiffres.ignorees++; continue; }
    // sans session (anonyme, écran de table, compte bloqué) : rien n'est gardé (la clé vaut par compte)
    const compte = (prep.cookie !== undefined ? prep.cookie : m.cookies[acteur]) && acteur !== 'bloque';
    // un formulaire (FormData) ne se relit pas : un neuf pour la seconde requête
    const o2 = () => (d.formulaire && !prep.form ? { ...q.o, form: d.formulaire(f, acteur, m) } : q.o);
    const r1 = await q.c.req(route.methode, q.url, q.o);
    await pause(15);
    const uid = m.comptes[acteur]?.id;
    if (uid) m.ctx.db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(new Date().toISOString(), uid); // pas de « vu à » pendant la mesure
    const e0 = ecritures(m.ctx);
    const r2 = await q.c.req(route.methode, q.url, o2());
    await pause(15);
    const e1 = ecritures(m.ctx);
    const ou = `${route.methode} ${q.url}`;
    const quoi = `${route.cle} [${NOMS_ACTEURS[acteur]}]`;
    if (r1.status === 500 || r2.status === 500 || r1.status === 0 || r2.status === 0) { problemes.push({ message: `rejeu : erreur ${r1.status}/${r2.status} : ${quoi}`, ou, bloque: true, genre: '500' }); continue; }
    if (!compte) { chiffres.sansCompte++; continue; }
    // la première requête ferme la session ou le compte (déconnexion, mot de passe, suppression…) : la seconde n'a plus
    // d'utilisateur, rien n'est rejoué (et rien n'est refait : la session, le lien ou le compte n'existent plus)
    if (d.rejeu === 'ferme') { chiffres.sessionFermee = (chiffres.sessionFermee || 0) + 1; if (r2.status < 300 && route.cle !== 'POST /auth/logout') problemes.push({ message: `rejeu : la seconde requête a réussi après la fermeture de la session : ${quoi}`, ou, bloque: true, genre: 'double' }); continue; }
    const json = (r1.headers.get('content-type') || '').includes('json');
    if (!json) { chiffres.horsJson++; continue; } // fichier, archive (téléchargement, export) : la réponse n'est pas gardée
    if (ANON_WRITES.test(q.url) || SECRET_WRITES.test(q.url)) {
      chiffres.nonGardees++;
      if (r2.headers.get('idempotent-replay')) problemes.push({ message: `rejeu : réponse gardée pour une écriture qui ne doit laisser aucune trace (anonyme ou secrète) : ${quoi}`, ou, bloque: true, genre: 'rejeu' });
      continue;
    }
    chiffres.rejouees++;
    if (r2.headers.get('idempotent-replay') !== 'true') { problemes.push({ message: `rejeu : la même Idempotency-Key n'a pas rendu la réponse gardée (${r1.status} puis ${r2.status}) : ${quoi}`, ou, bloque: true, genre: 'rejeu' }); continue; }
    if (r2.status !== r1.status || r2.text !== r1.text) problemes.push({ message: `rejeu : réponse rejouée différente (${r1.status} puis ${r2.status}) : ${quoi}`, ou, bloque: true, genre: 'rejeu' });
    if (e1 !== e0) problemes.push({ message: `rejeu : la seconde requête (même clé) a écrit en base (${e1 - e0} changement(s)) : ${quoi}`, ou, bloque: true, genre: 'double' });
  }
  journal(`QA4 rejeu avec clé : ${chiffres.rejouees} écritures rejouées, ${chiffres.nonGardees} non gardées (anonymes ou secrètes), ${chiffres.horsJson} hors JSON, ${chiffres.sansCompte} sans compte`);
  return { problemes, chiffres };
}

/** Gestes uniques envoyés deux fois sans clé : l'état de la cible ne change pas à la seconde. */
function gestesUniques() {
  const ligne = (m, sql, ...p) => JSON.stringify(m.ctx.db.prepare(sql).all(...p));
  const entree = (m, id) => ligne(m, 'SELECT data, version FROM entries WHERE id = ?', id);
  return [
    {
      nom: 'vote d’un sondage', acteur: 'joueur',
      preparer: async (m, f) => {
        // un seul sondage ouvert à la fois : celui qui l'est encore est fermé d'abord
        const corps = { question: 'Rejeu ?', options: ['Oui', 'Non'], duration: 0 };
        let r = await m.clients.mj.post(`/api/campaigns/${f.cid}/polls`, corps);
        if (r.status === 409 && r.body?.error?.pollId) {
          await m.clients.mj.post(`/api/campaigns/${f.cid}/polls/${r.body.error.pollId}/close`, {});
          r = await m.clients.mj.post(`/api/campaigns/${f.cid}/polls`, corps);
        }
        if (r.status !== 201) throw new Error(`/polls : ${r.status} ${r.text.slice(0, 120)}`);
        const p = r.body;
        return { url: `/polls/${p.id}/vote`, corps: { choice: 1 }, sonde: () => ligne(m, 'SELECT user_id, value FROM votes WHERE entry_id = ?', p.id) };
      },
    },
    {
      nom: 'vote d’une rumeur', acteur: 'autre',
      preparer: async (m, f) => ({ url: `/entries/${f.rumeur}/vote`, corps: { value: 1 }, sonde: () => ligne(m, 'SELECT user_id, value FROM votes WHERE entry_id = ?', f.rumeur) }),
    },
    {
      nom: 'don accepté', acteur: 'autre',
      preparer: async (m, f) => {
        const id = (await creer(m, f, 'joueur', '/gifts', { characterId: f.perso, to: f.persoAutre, amount: 1, unit: 'gp', note: 'Rejeu' })).gift?.id;
        return { url: `/gifts/${id}/accept`, corps: {}, sonde: () => ligne(m, 'SELECT * FROM characters WHERE id = ?', f.persoAutre) + ligne(m, 'SELECT * FROM entries WHERE id = ?', id) };
      },
    },
    {
      nom: 'réponse à une demande de jet', acteur: 'joueur',
      preparer: async (m, f) => {
        const r = await creer(m, f, 'mj', '/roll-requests', { check: { type: 'save', id: 'dex' }, targets: [f.perso], dc: 10 });
        const id = r.id || r.request?.id;
        return { url: '/dice', corps: { expr: '1d20+2', requestId: id, characterId: f.perso, visibility: 'group' }, sonde: () => entree(m, id) };
      },
    },
    {
      nom: 'bilan de sécurité', acteur: 'joueur',
      preparer: async (m, f) => {
        const s = await creer(m, f, 'mj', '/sessions', { title: 'Soirée du rejeu' });
        await creer(m, f, 'joueur', `/sessions/${s.id}/join`, { characterId: f.perso });
        await creer(m, f, 'mj', `/sessions/${s.id}/end`, {});
        return { url: '/safety/feedback', corps: { sessionId: s.id, mood: 'good' }, sonde: () => ligne(m, 'SELECT COUNT(*) n FROM safety_feedback WHERE session_id = ?', s.id) + ligne(m, 'SELECT COUNT(*) n FROM safety_voters WHERE session_id = ?', s.id) };
      },
    },
    {
      nom: 'présence à la soirée', acteur: 'autre',
      preparer: async (m, f) => ({ url: `/sessions/${f.session}/join`, corps: {}, sonde: () => JSON.stringify(JSON.parse(m.ctx.db.prepare('SELECT data FROM entries WHERE id = ?').get(f.session).data).present) }),
    },
  ];
}

async function rejeuGestes(m, { journal }) {
  const problemes = [];
  const chiffres = { gestes: 0, sansDoubleEffet: 0 };
  const f = m.campagnes.E1 || Object.values(m.campagnes)[0];
  for (const g of gestesUniques()) {
    chiffres.gestes++;
    let p;
    try { p = await g.preparer(m, f); } catch (e) { problemes.push({ message: `geste unique « ${g.nom} » : préparation impossible : ${e.message}`, ou: 'test/forge/lib/api-rejeu.mjs', bloque: true }); continue; }
    const url = `/api/campaigns/${f.cid}${p.url}`;
    const c = m.clients[g.acteur];
    const r1 = await c.post(url, p.corps);
    await pause(15);
    const s1 = p.sonde();
    const r2 = await c.post(url, p.corps);
    await pause(15);
    const s2 = p.sonde();
    if (r1.status >= 300) { problemes.push({ message: `geste unique « ${g.nom} » : la première requête est refusée (${r1.status} ${r1.text.slice(0, 120)})`, ou: `POST ${url}`, bloque: true }); continue; }
    if (r2.status === 500 || r2.status === 0) { problemes.push({ message: `geste unique « ${g.nom} » : erreur ${r2.status} à la seconde requête`, ou: `POST ${url}`, bloque: true, genre: '500' }); continue; }
    if (s1 !== s2) { problemes.push({ message: `geste unique « ${g.nom} » : double effet (la seconde requête, ${r2.status}, a changé la cible)`, ou: `POST ${url}`, bloque: true, genre: 'double' }); continue; }
    chiffres.sansDoubleEffet++;
  }
  journal(`QA4 gestes uniques rejoués sans clé : ${chiffres.sansDoubleEffet}/${chiffres.gestes} sans double effet`);
  return { problemes, chiffres };
}

/**
 * Lance le rejeu (monde dédié : les écritures y sont faites deux fois).
 * @param {object} m monde
 * @param {{ routes: any[], decl: Map<string, any>, journal?: Function }} o
 */
export async function rejeu(m, { routes, decl, journal = () => {} }) {
  const a = await rejeuCles(m, { routes, decl, journal });
  const b = await rejeuGestes(m, { journal });
  return { problemes: [...a.problemes, ...b.problemes], chiffres: { ...a.chiffres, ...b.chiffres } };
}

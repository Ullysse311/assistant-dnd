// Forge (QA4, QA5) : le « monde » de la Forge. Un serveur réel en mémoire (createContext + createApp sur un port libre,
// base neuve dans un dossier temporaire), des comptes pour chaque acteur, et une campagne par état à essayer, remplie
// par les routes elles-mêmes (corps documentés dans docs/API.md) : personnages, notes de chaque visibilité, butin,
// boutique, expédition avec MJ invité, soirée, combat, sondage, demande de jet, don, suivant, plan de séance…
//
// Aucune sortie : environnement d'essai (GRIMOIRE_ESSAI=1 : ni push, ni Slack, ni courriel, ni IA payée par d'autres),
// SMTP_URL vers un port fermé (les routes des courriels sont montées, rien ne part), pas de clés VAPID, et un garde sur
// fetch qui refuse (et note) toute requête vers autre chose que la boucle locale.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { client } from './api-client.mjs';

/** Acteurs (QA1) : clés stables, dans l'ordre des rapports. */
export const ACTEURS = Object.freeze(['anonyme', 'ecran', 'bloque', 'admin', 'ancien', 'invite', 'joueur', 'autre', 'mjinv', 'mj2', 'mj']);
export const NOMS_ACTEURS = Object.freeze({
  anonyme: 'anonyme', ecran: 'écran de table', bloque: 'compte bloqué', admin: 'administrateur (non membre)', ancien: 'ancien membre',
  invite: 'invité', joueur: 'joueur (propriétaire)', autre: 'autre joueur', mjinv: "MJ invité d'une sortie", mj2: 'second MJ', mj: 'MJ',
});
/** Acteurs membres de la campagne (rôle dans memberships). */
export const MEMBRES = Object.freeze(['invite', 'joueur', 'autre', 'mjinv', 'mj2', 'mj']);

/**
 * États de campagne essayés « par paires » (tableau couvrant de force 2 pour quatre dimensions à deux valeurs :
 * archivée, modules éteints, soirée en cours, combat en cours) : chaque paire de valeurs de deux dimensions est vue
 * au moins une fois. E1 est l'état de référence (active, tout allumé, soirée et combat en cours).
 */
export const ETATS = Object.freeze({
  E1: { archive: false, modules: false, soiree: true, combat: true },
  E2: { archive: false, modules: true, soiree: false, combat: false },
  E3: { archive: true, modules: false, soiree: false, combat: false },
  E4: { archive: true, modules: true, soiree: true, combat: false },
  E5: { archive: true, modules: true, soiree: false, combat: true },
});
export const decrireEtat = (e) => [e.archive ? 'archivée' : 'active', e.modules ? 'modules éteints' : 'modules allumés', e.soiree ? 'soirée en cours' : 'pas de soirée', e.combat ? 'combat en cours' : 'pas de combat'].join(', ');

export const MOT_DE_PASSE = 'forge-motdepasse-solide';

/** Image PNG d'un pixel et son WAV d'une fraction de seconde (fichiers envoyés par le monde). */
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
export function wav() {
  const data = Buffer.alloc(800);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(8000, 24); h.writeUInt32LE(8000, 28); h.writeUInt16LE(1, 32); h.writeUInt16LE(8, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}
/** Formulaire d'envoi de fichier (champ « file », comme le client). */
export function formulaireFichier(buf, nom, champs = {}, type = 'image/png') {
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type }), nom);
  for (const [k, v] of Object.entries(champs)) fd.append(k, String(v));
  return fd;
}

const imp = (racine, rel) => import(pathToFileURL(path.join(racine, rel)).href);

/** Garde réseau : fetch ne part que vers la boucle locale ; toute autre tentative est refusée et notée. */
let fetchOrigine = null;
export const sortiesTentees = [];
function poserGardeReseau() {
  if (fetchOrigine) return;
  fetchOrigine = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input?.url || String(input);
    let h = '';
    try { h = new URL(url).hostname; } catch { /* */ }
    if (h && h !== '127.0.0.1' && h !== 'localhost' && h !== '[::1]') {
      sortiesTentees.push({ url: url.slice(0, 200), at: new Date().toISOString() });
      return Promise.reject(new TypeError(`Forge : sortie réseau refusée (${h})`));
    }
    return fetchOrigine(input, init);
  };
}

/**
 * Démarre un monde.
 * @param {{ racine: string, journal?: (t: string) => void, etats?: string[], env?: Record<string,string>, leger?: boolean }} o
 */
export async function demarrerMonde({ racine, journal = () => {}, etats = Object.keys(ETATS), env = {} } = {}) {
  poserGardeReseau();
  const { loadConfig } = await imp(racine, 'server/config.js');
  const { createContext, createApp } = await imp(racine, 'server/app.js');
  const { createSession } = await imp(racine, 'server/lib/auth.js');
  const { hashPassword } = await imp(racine, 'server/lib/crypto.js');
  const { newId, now } = await imp(racine, 'server/lib/ids.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-api-'));
  const config = loadConfig({
    DATA_DIR: dir, PORT: '0', LOG_LEVEL: 'silent', BASE_URL: 'http://127.0.0.1:0', GRIMOIRE_ESSAI: '1', VAPID_AUTO: '0',
    SMTP_URL: 'smtp://forge:forge@127.0.0.1:1?tls=off', ALERTS: '0', ...env,
  });
  config.loginRateLimit = 1e6; config.apiRateLimit = 1e9; config.limitesCompte = false; config.vapidPublic = ''; config.vapidPrivate = '';
  config.pushHosts = ['push.forge.invalid']; // abonnements push acceptés, jamais envoyés (essai, sans clés VAPID)
  const ctx = createContext(config);
  const app = await createApp(ctx);
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  config.baseUrl = base;

  // ---- comptes : un mot de passe haché une fois (scrypt coûte), sessions créées directement (pas de limite de connexion)
  const hash = hashPassword(MOT_DE_PASSE);
  const insUser = ctx.db.prepare('INSERT INTO users (id, username, display_name, email, pass_hash, is_admin, lang, prefs, created_at) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?)');
  let nComptes = 0;
  /** Nouveau compte (identifiant unique) ; rend `{ id, username, displayName, isAdmin }`. */
  function nouveauCompte(prefixe, { admin = false, lang = 'fr', nom } = {}) {
    const id = newId();
    const username = `${prefixe}-${++nComptes}`.toLowerCase().slice(0, 30);
    insUser.run(id, username, nom || `${prefixe} ${nComptes}`, hash, admin ? 1 : 0, lang, '{}', now());
    return { id, username, displayName: nom || `${prefixe} ${nComptes}`, isAdmin: admin };
  }
  const cookieDe = (userId) => `gdg_session=${createSession(ctx, userId, 'forge')}`;
  const comptes = {
    mj: nouveauCompte('forge-mj', { nom: 'Forge MJ' }),
    mj2: nouveauCompte('forge-mj2', { nom: 'Forge MJ second', lang: 'en' }),
    joueur: nouveauCompte('forge-joueur', { nom: 'Forge Joueur' }),
    autre: nouveauCompte('forge-autre', { nom: 'Forge Autre', lang: 'en' }),
    mjinv: nouveauCompte('forge-mjinv', { nom: 'Forge MJ invité' }),
    invite: nouveauCompte('forge-invite', { nom: 'Forge Invité' }),
    admin: nouveauCompte('forge-admin', { admin: true, nom: 'Forge Admin' }),
    bloque: nouveauCompte('forge-bloque', { nom: 'Forge Bloqué' }),
    ancien: nouveauCompte('forge-ancien', { nom: 'Forge Ancien' }),
  };
  // Claude dans l'appli : faux client (aucun appel payant, aucune sortie) qui garde chaque requête construite (QA5 :
  // le contexte envoyé à l'IA ne doit porter que ce que l'acteur peut lire) ; chaque compte a sa clé personnelle (seule
  // utilisable dans l'environnement d'essai, lib/essai.js)
  const appelsIA = [];
  const reponseIA = (p) => ({ content: [{ type: 'text', text: 'Réponse de la Forge.' }], model: p.model, usage: { input_tokens: 1, output_tokens: 1 }, stop_reason: 'end_turn' });
  ctx.aiFactory = (cle) => ({
    messages: {
      create: async (p) => { appelsIA.push({ cle, ...p }); return reponseIA(p); },
      stream: (p) => {
        appelsIA.push({ cle, ...p });
        const h = {};
        return { on: (ev, fn) => { h[ev] = fn; }, finalMessage: async () => { h.text?.('Réponse de la Forge.'); return reponseIA(p); }, controller: new AbortController() };
      },
    },
  });
  const secrets = await imp(racine, 'server/services/secrets.js');
  for (const [k, u] of Object.entries(comptes)) secrets.setSecret(ctx, 'user', u.id, 'anthropic', `sk-ant-forge-${k}-0000000000`);

  // le MJ peut créer des campagnes (droit 2.6), comme un MJ autonome
  ctx.db.prepare('INSERT INTO campaign_creators (user_id, max_campaigns, granted_by, granted_at) VALUES (?, 1000, ?, ?)').run(comptes.mj.id, comptes.admin.id, now());
  const cookies = Object.fromEntries(Object.entries(comptes).map(([k, u]) => [k, cookieDe(u.id)]));
  const clients = Object.fromEntries(ACTEURS.map((a) => [a, client(base, { cookie: cookies[a] || '', lang: 'fr' })]));
  const anonyme = clients.anonyme;

  const monde = {
    racine, ctx, base, dir, server, comptes, cookies, clients, anonyme, journal, nouveauCompte, cookieDe, appelsIA,
    campagnes: {}, problemes: [],
    imp: (rel) => imp(racine, rel),
    /** Client d'un acteur ; `cookie` : autre session du même compte. */
    client: (acteur, cookie) => (cookie !== undefined ? client(base, { cookie, lang: 'fr' }) : clients[acteur]),
    /** Session jetable d'un acteur (cookie neuf du même compte) ; l'anonyme et l'écran n'en ont pas. */
    sessionJetable: (acteur) => (comptes[acteur] ? cookieDe(comptes[acteur].id) : ''),
    async fermer() {
      try { ctx.hub.closeAll(); } catch { /* */ }
      await new Promise((r) => server.close(r));
      server.closeAllConnections?.();
      try { ctx.db.close(); } catch { /* */ }
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };

  for (const e of etats) {
    const t0 = Date.now();
    monde.campagnes[e] = await creerCampagne(monde, { etat: ETATS[e], nom: `Forge ${e}` });
    journal(`campagne ${e} (${decrireEtat(ETATS[e])}) prête en ${Date.now() - t0} ms`);
  }
  // compte bloqué : session ouverte, puis bloqué (comme par l'administrateur ; sa session ne vaut plus rien)
  ctx.db.prepare('UPDATE users SET disabled = 1 WHERE id = ?').run(comptes.bloque.id);
  return monde;
}

/** Échec de remplissage : message clair (la Forge ne peut rien conclure sur un monde incomplet). */
function verifier(r, quoi, attendu = [200, 201]) {
  if (!attendu.includes(r.status)) throw new Error(`Forge : remplissage impossible (${quoi}) : ${r.status} ${r.text.slice(0, 300)}`);
  return r.body;
}

/**
 * Crée une campagne remplie dans l'état demandé. `leger` : membres et état seulement (routes qui changent toute la
 * campagne : archivage, transmission, membres…).
 */
export async function creerCampagne(monde, { etat = ETATS.E1, nom = 'Forge', leger = false } = {}) {
  const { ctx, comptes, clients } = monde;
  const { newId, now } = await monde.imp('server/lib/ids.js');
  const campaigns = await monde.imp('server/services/campaigns.js');
  const mjUser = { id: comptes.mj.id, isAdmin: false, displayName: comptes.mj.displayName, username: comptes.mj.username };
  const camp = campaigns.createCampaign(ctx, mjUser, { name: nom });
  const cid = camp.id;
  const add = ctx.db.prepare('INSERT INTO memberships (campaign_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)');
  for (const [a, role] of [['mj2', 'gm'], ['joueur', 'player'], ['autre', 'player'], ['mjinv', 'player'], ['invite', 'guest'], ['bloque', 'player'], ['ancien', 'player']]) add.run(cid, comptes[a].id, role, now());
  const C = `/api/campaigns/${cid}`;
  const f = { cid, nom, etat, ids: {} };
  const c = clients;

  if (!leger) await remplir(monde, f, C, c);

  // ---- état : soirée et combat (créés dans remplir, arrêtés ici si l'état le demande), modules, archive
  if (!leger) {
    if (!etat.combat && f.combat) verifier(await c.mj.post(`${C}/combats/${f.combat}/ops`, { action: 'end', args: {} }), 'fin du combat');
    if (!etat.soiree && f.session) verifier(await c.mj.post(`${C}/sessions/${f.session}/end`, {}), 'fin de la soirée');
  }
  // ancien membre : il a écrit quand il était là (note privée), puis il est parti
  if (!leger) f.noteAncien = verifier(await monde.client('ancien').post(`${C}/entries`, { type: 'note', title: 'Note de l’ancien membre', body: 'Écrite avant son départ.', visibility: 'private' }), 'note de l’ancien').id;
  ctx.db.prepare('DELETE FROM memberships WHERE campaign_id = ? AND user_id = ?').run(cid, comptes.ancien.id);
  if (etat.modules) {
    const { MODULE_IDS } = await monde.imp('shared/modules.js');
    verifier(await c.mj.patch(C, { settings: { modules: { off: [...MODULE_IDS] } } }), 'modules éteints');
  }
  if (etat.archive) verifier(await c.mj.post(`${C}/lifecycle/archive`, { confirm: true, name: nom }), 'archivage');
  f.newId = newId;
  return f;
}

/** Contenu d'une campagne : chaque élément dont une route a besoin, au nom de l'acteur qui l'aurait écrit. */
async function remplir(monde, f, C, c) {
  const { comptes } = monde;
  const post = async (a, url, body, quoi) => verifier(await c[a].post(C + url, body), quoi);
  const entree = (a, body, quoi) => post(a, '/entries', body, quoi || `entrée ${body.type}`);

  // personnages (le joueur en a deux : un pour les dons et achats, un retiré ; l'autre joueur un ; le MJ invité un)
  const perso = await post('joueur', '/characters', { name: 'Forge Héros', shareGroup: 'full', shareGm: 'full' }, 'personnage du joueur');
  f.perso = perso.id;
  f.persoAutre = (await post('autre', '/characters', { name: 'Forge Rival', shareGroup: 'name', shareGm: 'full' }, 'personnage de l’autre joueur')).id;
  f.persoMjinv = (await post('mjinv', '/characters', { name: 'Forge Éclaireur', shareGroup: 'status', shareGm: 'status' }, 'personnage du MJ invité')).id;
  // de l'or pour acheter et donner
  verifier(await c.joueur.post(`${C}/characters/${f.perso}/actions`, { action: 'money', args: { amount: 500, unit: 'gp' } }), 'or du personnage');

  // entrées de chaque visibilité (le joueur est le propriétaire)
  f.note = (await entree('joueur', { type: 'note', title: 'Note privée du joueur', body: 'Rien que pour moi.', visibility: 'private' })).id;
  f.noteGroupe = (await entree('joueur', { type: 'npc', title: 'PNJ publié par le joueur', body: 'Un aubergiste.', visibility: 'group', collab: true })).id;
  f.noteMj = (await entree('mj', { type: 'note', title: 'Secret du MJ', body: 'Le traître est l’aubergiste.', visibility: 'gm' })).id;
  f.noteCustom = (await entree('joueur', { type: 'note', title: 'Partagée avec l’autre joueur', body: 'Entre nous.', visibility: 'custom', acl: [comptes.autre.id] })).id;
  f.quete = (await entree('mj', { type: 'quest', title: 'Quête publique', body: 'Trouver la clé.', visibility: 'group', data: { status: 'open' } })).id;
  f.question = (await entree('joueur', { type: 'question', title: 'Question au MJ', body: 'Peut-on grimper ?', visibility: 'gm' })).id;
  f.rumeur = (await entree('joueur', { type: 'rumor', title: 'Rumeur', body: 'On dit que…', visibility: 'group', data: { status: 'open' } })).id;
  f.corbeille = (await entree('joueur', { type: 'note', title: 'Note à la corbeille', body: 'Jetée.', visibility: 'private' })).id;
  verifier(await c.joueur.del(`${C}/entries/${f.corbeille}`), 'corbeille');
  f.commentaire = (await post('joueur', `/entries/${f.noteGroupe}/comments`, { body: 'Commentaire du joueur.' }, 'commentaire')).id;
  verifier(await c.joueur.post(`${C}/entries/${f.noteGroupe}/links`, { to: f.quete }), 'lien');

  // fichiers : un document privé du joueur, une image publiée du MJ (fond de la carte de l'écran), un son du MJ
  const envoyer = async (a, url, fd, quoi) => verifier(await c[a].req('POST', C + url, { form: fd }), quoi);
  f.fichier = (await envoyer('joueur', '/assets', formulaireFichier(PNG, 'prive.png', { visibility: 'private' }), 'fichier privé')).id;
  f.image = (await envoyer('mj', '/assets', formulaireFichier(PNG, 'carte.png', { visibility: 'group' }), 'image publiée')).id;
  f.fichierAudio = (await envoyer('mj', '/ambiance/files', formulaireFichier(wav(), 'pluie.wav', {}, 'audio/wav'), 'fichier audio')).id;

  // carte avec grille (plateau, région, donjon), montrée sur l'écran de table
  const grid = { kind: 'square', cols: 4, rows: 4, cell: 32, cells: '.16' };
  f.carte = (await entree('mj', { type: 'map', title: 'Carte du donjon', body: '', visibility: 'group', data: { width: 128, height: 128, image: f.image, grid } })).id;
  verifier(await c.mj.post(`${C}/entries/${f.carte}/board`, { op: 'settings', tv: true }), 'carte sur l’écran');
  f.carteJoueur = (await entree('joueur', { type: 'map', title: 'Carte du joueur', body: '', visibility: 'group', data: { width: 128, height: 128, grid } })).id;

  // butin, boutique, dette, registre
  f.butin = (await entree('mj', { type: 'loot', title: 'Butin du repaire', visibility: 'group', data: { coins: { gp: 10 }, items: Array.from({ length: 6 }, (_, i) => ({ name: `Gemme ${i + 1}`, value: 5, qty: 50 })) } })).id;
  f.prise = (await post('joueur', `/loot/${f.butin}/take`, { i: 5, qty: 1, characterId: f.perso }, 'prise du butin')).take?.id;
  f.boutique = (await entree('mj', { type: 'shop', title: 'Échoppe', visibility: 'group', data: { size: 'town', kind: 'general', markup: 'fair', keeper: 'Marchande', lines: [{ k: 'equipement', id: 'torch', n: 'Torch', fr: 'Torche', cp: 1, qty: 500 }, { k: 'equipement', id: 'rope', n: 'Rope', fr: 'Corde', cp: 100, qty: 500 }] } })).id;
  f.achat = (await post('joueur', `/shops/${f.boutique}/buy`, { i: 1, qty: 1, characterId: f.perso }, 'achat')).sale?.id;
  f.registre = (await entree('joueur', { type: 'collection', title: 'Registre', visibility: 'group', data: { schema: [{ key: 'nom', type: 'text', main: true }] } })).id;

  // expédition publiée, MJ invité = mjinv (aujourd'hui → dans 30 jours), inscrits
  const dataExp = { status: 'proposed', goal: 'Explorer', date: new Date().toISOString().slice(0, 10), signups: [{ userId: comptes.joueur.id, characterId: f.perso }] };
  f.expedition = (await entree('joueur', { type: 'expedition', title: 'Sortie aux ruines', visibility: 'group', data: dataExp })).id;
  verifier(await c.mj.patch(`${C}/entries/${f.expedition}`, { data: { ...dataExp, status: 'scheduled', gmApproved: true } }), 'expédition validée');
  const jour = (d) => new Date(Date.now() + d * 86400_000).toISOString().slice(0, 10);
  verifier(await c.mj.post(`${C}/expeditions/${f.expedition}/gm`, { userId: comptes.mjinv.id, from: jour(-1), until: jour(30) }), 'MJ invité');
  f.noteExpedition = (await post('mjinv', `/expeditions/${f.expedition}/notes`, { title: 'Note du MJ invité', body: 'Piège au nord.', visibility: 'gm' }, 'note du MJ invité')).id;

  // soirée en cours et combat (arrêtés ensuite selon l'état)
  const sess = await post('mj', '/sessions', { title: 'Soirée de la Forge' }, 'soirée');
  f.session = sess.id;
  verifier(await c.joueur.post(`${C}/sessions/${f.session}/join`, { characterId: f.perso }), 'présence');
  f.ligneFil = (await post('joueur', `/sessions/${f.session}/feed`, { body: 'Nous entrons.', kind: 'note' }, 'fil')).id;
  const combat = await post('mj', '/combats', { name: 'Embuscade', combatants: [
    { kind: 'pc', characterId: f.perso, name: 'Forge Héros', init: 15, hp: 20, ac: 14 },
    { kind: 'npc', name: 'Gobelin', init: 12, hp: 7, ac: 15, srd: 'goblin-warrior' },
    { kind: 'npc', name: 'Ombre cachée', init: 3, hp: 30, ac: 12, hidden: true },
  ] }, 'combat');
  f.combat = combat.id;
  f.combattant = combat.order?.find((x) => x.name === 'Gobelin')?.id;

  // sondage, demande de jet, jets de dés
  f.sondage = (await post('mj', '/polls', { question: 'Où aller ?', options: ['Nord', 'Sud'], duration: 0 }, 'sondage')).id;
  f.demandeJet = (await post('mj', '/roll-requests', { check: { type: 'skill', id: 'perception' }, targets: [f.perso], dc: 12 }, 'demande de jet')).id;
  f.jet = (await post('joueur', '/dice', { expr: '1d20+2', label: 'Jet public', visibility: 'group' }, 'jet')).id;

  // don (le joueur offre 1 po à l'autre joueur), encore en attente
  f.don = (await post('joueur', '/gifts', { characterId: f.perso, to: f.persoAutre, amount: 1, unit: 'gp', note: 'Pour toi' }, 'don')).gift?.id;

  // suivant, intermède, piège, contenu maison, plan de séance, ambiance
  f.suivant = (await post('mj', '/followers', { name: 'Porteur', role: 'porter', expeditionId: f.expedition }, 'suivant')).items?.[0]?.id;
  f.intermede = (await post('joueur', '/downtime', { characterId: f.perso, activity: 'rumors', days: 1 }, 'intermède')).id;
  f.piege = (await post('mj', '/traps', { name: 'Fosse', trigger: 'Dalle', tiers: [{ dmg: [{ dice: '2d10', type: 'bludgeoning' }] }] }, 'piège')).entryId;
  f.maison = (await post('mj', '/homebrew', { kind: 'sort', data: { n: 'Forge Bolt', fr: 'Trait de forge', lv: 1 }, published: true }, 'contenu maison')).id;
  f.plan = (await post('mj', '/scenes', { title: 'Plan de la soirée', visibility: 'gm', sessionId: f.session, scenes: [{ title: 'Ouverture' }] }, 'plan de séance')).id;
  f.indice = (await entree('mj', { type: 'clue', title: 'Indice caché', body: 'Une clé sous la dalle.', visibility: 'gm' })).id;
  f.ambiance = (await post('mj', '/ambiance/items', { name: 'Taverne', tracks: [{ asset: f.fichierAudio, role: 'bed', loop: true }] }, 'ambiance')).id;
  verifier(await c.mj.post(`${C}/ambiance/live`, { action: 'play', ambianceId: f.ambiance }), 'ambiance jouée');

  // XP, bonus du MJ, jeton d'écran, invitation, vue proposée, message de campagne
  const xp = await post('mj', '/xp-awards', { awards: [{ characterId: f.perso, amount: 100 }], reason: 'Forge' }, 'XP');
  f.xp = xp.items?.[0]?.id;
  f.bonus = (await post('mj', `/characters/${f.perso}/gm-bonuses`, { target: 'ac', value: 1, label: 'Bénédiction' }, 'bonus du MJ')).bonus?.id;
  // 3.1 (JO11) : objet inconnu donné par le MJ au personnage du joueur (étude laissée au joueur), jamais identifié ici
  f.inconnu = (await post('mj', `/characters/${f.perso}/unknown-items`, { item: { name: 'Anneau du monde', cat: 'magic' }, look: { cat: 'misc', desc: 'Un anneau terne' }, allow: ['study'] }, 'objet inconnu')).unknown?.id;
  const ecran = await post('mj', '/display-tokens', { label: 'Télé' }, 'jeton d’écran');
  f.jetonEcran = ecran.token; f.refEcran = ecran.ref || ecran.id;
  const inv = await post('mj', '/invites', { role: 'player' }, 'invitation');
  f.invitation = inv.token; f.refInvitation = inv.ref;
  f.annonce = (await post('mj', '/announcements', { text: 'Soirée vendredi', level: 'info' }, 'message de campagne')).id;
  f.vue = (await post('mj', '/layouts/templates', { surface: 'dashboard', name: 'Vue du MJ', view: { kind: 'grimoire-view', v: 2, surface: 'dashboard', name: 'Vue du MJ', layout: 'grid', cols: 2, widgets: [{ type: 'notes', size: 'm' }] } }, 'vue proposée')).id;
}

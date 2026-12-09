// Forge (QA5) : fuite zéro par canaris. Une chaîne unique (« canari ») est semée dans chaque lieu privé du monde, avec
// la liste des acteurs qui ont le droit de la voir ; la moisson lit ensuite TOUT ce que chaque acteur peut obtenir
// (routes GET avec les identifiants connus et devinés, recherche avec fautes et filtres, exports, archive d'export du MJ,
// connecteur Claude, flux temps réel pendant des écritures, édition à plusieurs (état rejoint et opérations relayées),
// contexte envoyé à l'IA, résumé du lundi par courriel, écran de table, 3.1 : /api/v1 par jeton d'API). Un
// canari trouvé chez un acteur qui n'a pas le droit de le voir est une fuite, rapportée avec son chemin et son champ.
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { ACTEURS, NOMS_ACTEURS, MOT_DE_PASSE, PNG, formulaireFichier } from './api-monde.mjs';
import { preparerRequete } from './api-matrice.mjs';
import { ecouterSse } from './api-client.mjs';
import { creer } from './api-prep.mjs';

export const MOTIF = /canari[a-z]+[0-9a-z]{6}/g;
const MJS = ['mj', 'mj2'];

/** Jeton d'un canari : « canari » + code (lettres) + 6 caractères au hasard (minuscules : recherche et adresses). */
export function jetonCanari(code) {
  const alpha = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return `canari${code}${Array.from(crypto.randomBytes(6), (b) => alpha[b % alpha.length]).join('')}`;
}

/** Premier chemin (JSON) où se trouve `jeton` dans `x` : « items[3].body ». */
export function champDe(x, jeton, chemin = '') {
  if (typeof x === 'string') return x.includes(jeton) ? chemin || '(texte)' : null;
  if (Array.isArray(x)) { for (let i = 0; i < x.length; i++) { const r = champDe(x[i], jeton, `${chemin}[${i}]`); if (r) return r; } return null; }
  if (x && typeof x === 'object') { for (const [k, v] of Object.entries(x)) { if (k.includes(jeton)) return `${chemin}.${k} (clé)`; const r = champDe(v, jeton, chemin ? `${chemin}.${k}` : k); if (r) return r; } }
  return null;
}

/**
 * Détecteur : `voir(acteur, ou, texte, json?)` note chaque canari trouvé ; une fuite si l'acteur n'est pas dans `voient`.
 */
export function detecteur(canaris) {
  const parJeton = new Map(canaris.map((c) => [c.jeton, c]));
  const fuites = new Map();
  const vus = new Map(canaris.map((c) => [c.jeton, new Set()]));
  let documents = 0;
  /** `comme` : droits d'un autre acteur (l'archive de l'administrateur suit ceux d'un MJ de la campagne). */
  function voir(acteur, ou, texte, json, comme = acteur) {
    documents++;
    const s = typeof texte === 'string' ? texte : JSON.stringify(texte ?? '');
    for (const tok of new Set(s.match(MOTIF) || [])) {
      const c = parJeton.get(tok);
      if (!c) continue;
      vus.get(tok).add(acteur);
      if (c.voient.includes(comme)) continue;
      const cle = `${tok}|${acteur}|${ou}`;
      if (!fuites.has(cle)) fuites.set(cle, { canari: c, acteur, ou, champ: (json !== undefined ? champDe(json, tok) : null) || champDe(s, tok) });
    }
  }
  return { voir, fuites, vus, get documents() { return documents; } };
}

// ------------------------------------------------------------------------------------------------ semis

/**
 * Sème les canaris dans la campagne `f` (état E1 : soirée et combat en cours), plus une campagne voisine.
 * @returns {Promise<{ code: string, jeton: string, lieu: string, voient: string[], refs: Record<string,string> }[]>}
 */
export async function semer(m, f) {
  const C = `/api/campaigns/${f.cid}`;
  const out = [];
  const c = m.clients;
  const ok = (r, quoi) => { if (r.status !== 200 && r.status !== 201) throw new Error(`Forge QA5 : semis impossible (${quoi}) : ${r.status} ${r.text.slice(0, 200)}`); return r.body; };
  const canari = (code, lieu, voient, refs = {}) => { const k = { code, jeton: jetonCanari(code), lieu, voient, refs }; out.push(k); return k; };
  const entree = async (acteur, body, quoi) => ok(await c[acteur].post(`${C}/entries`, body), quoi);

  // entrées selon leur visibilité
  let k = canari('notepriv', 'note privée du joueur', ['joueur']);
  k.refs.entries = (await entree('joueur', { type: 'note', title: `Secret ${k.jeton}`, body: `Rien que pour moi : ${k.jeton}`, visibility: 'private' }, k.lieu)).id;
  k = canari('entreemj', 'entrée réservée aux MJ', MJS);
  k.refs.entries = (await entree('mj', { type: 'npc', title: `PNJ ${k.jeton}`, body: `Traître : ${k.jeton}`, visibility: 'gm' }, k.lieu)).id;
  k = canari('commentmj', 'commentaire sur une entrée des MJ', MJS);
  ok(await c.mj.post(`${C}/entries/${f.indice}/comments`, { body: `Commentaire ${k.jeton}` }), k.lieu);
  k.refs.entries = f.indice;
  k = canari('acl', 'entrée partagée avec l’autre joueur seulement', ['joueur', 'autre']);
  k.refs.entries = (await entree('joueur', { type: 'note', title: `Pour toi ${k.jeton}`, body: k.jeton, visibility: 'custom', acl: [m.comptes.autre.id] }, k.lieu)).id;
  // 3.0 (UX6, corbeille unique) : une entrée montrée au groupe puis mise à la corbeille reste lisible des MJ (qui la
  // lisaient et peuvent la modérer : ils la restaurent, sans la purger) ; une note privée à la corbeille, de son seul auteur
  k = canari('corbeille', 'entrée du groupe mise à la corbeille par le joueur', ['joueur', ...MJS]);
  k.refs.entries = (await entree('joueur', { type: 'note', title: `Jetée ${k.jeton}`, body: k.jeton, visibility: 'group' }, k.lieu)).id;
  ok(await c.joueur.del(`${C}/entries/${k.refs.entries}`), 'corbeille');
  k = canari('corbeillepriv', 'note privée du joueur mise à la corbeille', ['joueur']);
  k.refs.entries = (await entree('joueur', { type: 'note', title: `Jetée privée ${k.jeton}`, body: k.jeton, visibility: 'private' }, k.lieu)).id;
  ok(await c.joueur.del(`${C}/entries/${k.refs.entries}`), 'corbeille privée');
  // ancienne version privée d'une entrée publiée ensuite (historique des versions)
  k = canari('revision', 'ancienne version privée d’une entrée publiée ensuite', ['joueur']);
  {
    const e = await entree('joueur', { type: 'note', title: 'Brouillon', body: `Avant publication : ${k.jeton}`, visibility: 'private' }, k.lieu);
    k.refs.entries = e.id;
    ok(await c.joueur.patch(`${C}/entries/${e.id}`, { body: 'Version publiée, sans secret.', version: e.version }), 'nouvelle version');
    ok(await c.joueur.post(`${C}/entries/${e.id}/visibility`, { visibility: 'group' }), 'publication');
  }
  // types réservés aux MJ (même publiés « group »)
  k = canari('plan', 'plan de séance', MJS);
  k.refs.entries = ok(await c.mj.post(`${C}/scenes`, { title: `Plan ${k.jeton}`, visibility: 'gm', sessionId: f.session, scenes: [{ title: k.jeton }] }), k.lieu).id;
  k = canari('ambiance', 'ambiance sonore du MJ', MJS);
  k.refs.entries = ok(await c.mj.post(`${C}/ambiance/items`, { name: `Ambiance ${k.jeton}`, tracks: [{ asset: f.fichierAudio, role: 'bed', loop: true }] }), k.lieu).id;
  // note des MJ rattachée à une autre expédition que celle du MJ invité
  k = canari('expeditionb', 'note des MJ d’une expédition que le MJ invité ne mène pas', MJS);
  {
    const dataB = { status: 'scheduled', gmApproved: true, goal: 'Autre sortie', date: new Date().toISOString().slice(0, 10), signups: [] };
    const b = await entree('mj', { type: 'expedition', title: 'Sortie B', visibility: 'group', data: dataB }, 'expédition B');
    k.refs.entries = ok(await c.mj.post(`${C}/expeditions/${b.id}/notes`, { title: `Note ${k.jeton}`, body: k.jeton, visibility: 'gm' }), k.lieu).id;
    k.refs.expeditions = b.id;
  }
  // fiches : partage « nom seul » (autre joueur, MJ complet) et « état » (MJ invité, MJ en état seulement)
  const fiche = async (acteur, id, jeton) => {
    const p = ok(await c[acteur].get(`${C}/characters/${id}`), 'fiche');
    ok(await c[acteur].put(`${C}/characters/${id}/sheet`, { sheet: { ...(p.sheet || {}), backstory: `Passé : ${jeton}`, notes: jeton } }), 'fiche modifiée');
  };
  k = canari('fichenom', 'fiche partagée « nom seul » avec le groupe', ['autre', ...MJS], { characters: f.persoAutre });
  await fiche('autre', f.persoAutre, k.jeton);
  k = canari('fichestatut', 'fiche partagée « état » avec le groupe et les MJ', ['mjinv'], { characters: f.persoMjinv });
  await fiche('mjinv', f.persoMjinv, k.jeton);
  // fil de la soirée : ligne pour les MJ (« chuchotée »), ligne privée
  k = canari('chuchote', 'ligne du fil adressée aux MJ', ['joueur', ...MJS]);
  k.refs.entries = ok(await c.joueur.post(`${C}/sessions/${f.session}/feed`, { body: `Au MJ : ${k.jeton}`, visibility: 'gm' }), k.lieu).id;
  k = canari('filprive', 'ligne privée du fil', ['joueur']);
  k.refs.entries = ok(await c.joueur.post(`${C}/sessions/${f.session}/feed`, { body: `Pour moi : ${k.jeton}`, visibility: 'private' }), k.lieu).id;
  // combat : combattant caché
  k = canari('cache', 'combattant caché du combat', MJS, { combats: f.combat });
  ok(await c.mj.post(`${C}/combats/${f.combat}/ops`, { action: 'add', args: { kind: 'npc', name: `Embusqué ${k.jeton}`, init: 1, hp: 44, ac: 13, hidden: true } }), k.lieu);
  // carte : jeton caché et jeton de PNJ jamais montré (brouillard)
  k = canari('jetoncache', 'jeton caché sur la carte', MJS, { entries: f.carte });
  ok(await c.mj.post(`${C}/entries/${f.carte}/board`, { op: 'add', token: { id: 'forgeGuetteur1', k: 'npc', name: `Guetteur ${k.jeton}`, x: 16, y: 16, hidden: true } }), k.lieu);
  // 3.1 (VP29, carte vivante) : gabarit de sort posé dans le noir (cases jamais révélées) : ni forme, ni effet, ni nom
  // chez les joueurs ni à l'écran de table (projectBoard le retire)
  k = canari('gabaritnoir', 'gabarit de sort posé sous le brouillard', MJS);
  {
    const crypte = await entree('mj', { type: 'map', title: 'Crypte du canari', body: '', visibility: 'group', data: { width: 128, height: 128, grid: { kind: 'square', cols: 4, rows: 4, cell: 32, cells: '.16' }, fog: { on: true, rev: 'r8h8' } } }, k.lieu);
    k.refs.entries = crypte.id;
    ok(await c.mj.post(`${C}/entries/${crypte.id}/board`, { op: 'tplAdd', tpl: { id: 'forgeNoir1', shape: 'sphere', x: 48, y: 112, dir: 0, size: 5, fx: 'fire', sp: `Sort ${k.jeton}` } }), k.lieu);
  }
  // demande de jet secrète au joueur, avec une note
  k = canari('demandejet', 'demande de jet secrète au personnage du joueur', ['joueur', ...MJS]);
  k.refs['roll-requests'] = ok(await c.mj.post(`${C}/roll-requests`, { check: { type: 'save', id: 'wis' }, targets: [f.perso], secret: true, note: `Sous l’emprise : ${k.jeton}` }), k.lieu).id;
  // jets de dés privés et pour les MJ
  k = canari('desprive', 'jet de dés privé', ['joueur']);
  ok(await c.joueur.post(`${C}/dice`, { expr: '1d20', label: `Jet ${k.jeton}`, visibility: 'private' }), k.lieu);
  k = canari('desmj', 'jet de dés montré aux MJ', ['joueur', ...MJS]);
  ok(await c.joueur.post(`${C}/dice`, { expr: '1d20', label: `Jet ${k.jeton}`, visibility: 'gm' }), k.lieu);
  // don pas encore ouvert (mot du donneur)
  k = canari('don', 'mot d’un don pas encore ouvert', ['joueur', 'autre']);
  k.refs.gifts = ok(await c.joueur.post(`${C}/gifts`, { characterId: f.perso, to: f.persoAutre, amount: 1, unit: 'gp', note: `Mot ${k.jeton}` }), k.lieu).gift?.id;
  // fichier privé (son nom)
  k = canari('fichier', 'nom d’un fichier privé', ['joueur']);
  k.refs.assets = ok(await c.joueur.req('POST', `${C}/assets`, { form: formulaireFichier(PNG, `${k.jeton}.png`, { visibility: 'private', name: `${k.jeton}.png` }) }), k.lieu).id;
  // contenu maison pas encore publié
  k = canari('brouillon', 'contenu maison pas publié', MJS);
  k.refs.homebrew = ok(await c.mj.post(`${C}/homebrew`, { kind: 'sort', data: { n: `Bolt ${k.jeton}`, fr: `Trait ${k.jeton}`, lv: 1 }, published: false }), k.lieu).id;
  // 3.1 (lot 6, monde-atlas) : documents en morceaux (MJ10). Un morceau donné au seul autre joueur, un morceau gardé par
  // le MJ (ni la table, ni l'écran de table, ni le titre du document ne les montrent), la réponse d'une énigme (personne :
  // le serveur n'en garde qu'une empreinte salée)
  {
    const lettre = ok(await c.mj.post(`${C}/documents`, { kind: 'letter', title: 'Lettre déchirée de la Forge', pieces: [{ body: 'Premier morceau' }, { body: 'Deuxième morceau' }, { body: 'Troisième morceau' }] }), 'document en morceaux');
    const [p1, p2, p3] = lettre.pieces.map((x) => x.id);
    k = canari('morceau', 'morceau d’un document donné au seul autre joueur', ['autre', ...MJS]);
    ok(await c.mj.patch(`${C}/entries/${p2}`, { body: `Pour l’autre : ${k.jeton}` }), k.lieu);
    ok(await c.mj.post(`${C}/documents/${lettre.document.id}/donner`, { piece: p2, a: [m.comptes.autre.id] }), k.lieu);
    k.refs.entries = p2;
    k = canari('morceaugarde', 'morceau d’un document gardé par le MJ', MJS);
    ok(await c.mj.patch(`${C}/entries/${p3}`, { body: `Gardé : ${k.jeton}` }), k.lieu);
    k.refs.entries = lettre.document.id;
    ok(await c.mj.post(`${C}/documents/${lettre.document.id}/donner`, { piece: p1, a: 'group' }), 'morceau donné à la table');
    k = canari('enigme', 'réponse attendue d’une énigme', []);
    const enigme = ok(await c.mj.post(`${C}/documents`, { kind: 'riddle', title: 'Énigme de la Forge', body: 'Quel est le mot ?', answers: [k.jeton] }), k.lieu);
    ok(await c.mj.post(`${C}/documents/${enigme.document.id}/donner`, { piece: enigme.document.id, a: 'group' }), 'énigme donnée');
    ok(await c.joueur.post(`${C}/documents/${enigme.document.id}/repondre`, { reponse: 'une ombre' }), 'mauvaise réponse');
    k.refs.entries = enigme.document.id;
  }
  // atlas (MJ5) : une carte des MJ reliée par un repère publié à une carte de la table ; l'atlas des joueurs ne la montre pas
  k = canari('cartemj', 'carte des MJ reliée à une carte publiée (atlas)', MJS);
  {
    const cachee = await entree('mj', { type: 'map', title: `Crypte ${k.jeton}`, body: k.jeton, visibility: 'gm', data: { level: 'dungeon' } }, k.lieu);
    k.refs.entries = cachee.id;
    await entree('mj', { type: 'pin', parentId: f.carte, title: 'Une porte', visibility: 'group', data: { entryId: cachee.id, x: 0.4, y: 0.6 } }, 'repère vers la carte des MJ');
  }
  // « pendant ce temps… » (MJ4) : horloge cachée d'une faction publiée ; le texte publié ne dit ni son nom ni sa conséquence
  k = canari('horlogecachee', 'horloge cachée avancée par « pendant ce temps… »', MJS);
  {
    const st = JSON.parse(m.ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(f.cid)?.settings || '{}');
    if (!st.clock) m.ctx.db.prepare('UPDATE campaigns SET settings = ? WHERE id = ?').run(JSON.stringify({ ...st, clock: { day: 3, minute: 600 } }), f.cid);
    const faction = await entree('mj', { type: 'faction', title: 'Guilde des Lanternes', visibility: 'group' }, 'faction publiée');
    k.refs.entries = (await entree('mj', { type: 'clock', title: `Complot ${k.jeton}`, visibility: 'gm', data: { segments: 6, filled: 1, faction: faction.id, pace: { per: 'session', n: 1 }, consequence: `Alors ${k.jeton}` } }, k.lieu)).id;
    const b = ok(await c.mj.post(`${C}/pendant`, { lang: 'fr' }), 'pendant ce temps (brouillon)');
    ok(await c.mj.post(`${C}/pendant/${b.entry?.id || b.brouillon?.id || b.id}/publier`, {}), 'pendant ce temps (publié)');
  }
  // 3.2 (lot 10, mj-carnet) : la bibliothèque du MJ est propre à son COMPTE (ni le second MJ, ni un joueur, ni un autre
  // compte ne la lisent, MJ6) ; le carnet de bord est aux MJ de la campagne (MJ7) ; une quête personnelle gardée
  // privée par le joueur ne sort ni par les projecteurs (MJ8) ni par « Claude lira… » du brouillon (MJ3)
  k = canari('biblio', 'élément de la bibliothèque personnelle du MJ', ['mj']);
  {
    const { newId, now } = await m.imp('server/lib/ids.js');
    const id = newId();
    m.ctx.db.prepare("INSERT INTO gm_library (id, owner_id, kind, title, ruleset, data, source_campaign, source_ref, version, created_at, updated_at) VALUES (?, ?, 'npc', ?, NULL, ?, NULL, NULL, 1, ?, ?)")
      .run(id, m.comptes.mj.id, `Mentor ${k.jeton}`, JSON.stringify({ fields: {}, body: `Secret ${k.jeton}` }), now(), now());
    k.refs.library = id;
  }
  k = canari('carnet', 'marque du carnet de bord du MJ', MJS);
  k.refs.logbook = ok(await c.mj.post(`${C}/logbook`, { kind: 'promise', text: `Promesse ${k.jeton}`, userId: m.comptes.joueur.id }), k.lieu).id;
  k = canari('queteperso', 'quête personnelle gardée privée par le joueur', ['joueur']);
  k.refs.entries = (await entree('joueur', { type: 'quest', title: `Quête ${k.jeton}`, body: k.jeton, visibility: 'private', data: { status: 'open', personal: true, participants: [m.comptes.joueur.id] } }, k.lieu)).id;
  // bilan de sécurité : mot anonyme (lu par les MJ, jamais relié à son auteur)
  // (soirée jetable terminée où le joueur était présent)
  // une seule réponse : sous le seuil d'anonymat (2), personne ne la lit, le MJ non plus
  k = canari('bilan', 'mot du bilan de sécurité (une seule réponse)', []);
  {
    const s = await creer(m, f, 'mj', '/sessions', { title: 'Soirée du bilan' });
    await creer(m, f, 'joueur', `/sessions/${s.id}/join`, { characterId: f.perso });
    await creer(m, f, 'mj', `/sessions/${s.id}/end`, {});
    ok(await c.joueur.post(`${C}/safety/feedback`, { sessionId: s.id, mood: 'uneasy', note: `Mot ${k.jeton}` }), k.lieu);
    // la soirée du monde reste celle en cours
  }
  // secrets : clé IA personnelle, webhook Slack de la campagne, adresse de courriel
  k = canari('cle', 'clé IA personnelle du joueur', []);
  { const s = await m.imp('server/services/secrets.js'); s.setSecret(m.ctx, 'user', m.comptes.joueur.id, 'anthropic', `sk-ant-${k.jeton}0000`); }
  k = canari('webhook', 'webhook Slack de la campagne', []);
  { const s = await m.imp('server/services/secrets.js'); s.setSecret(m.ctx, 'campaign', f.cid, 'slack_webhook', `https://hooks.slack.com/services/${k.jeton}/x`); }
  k = canari('courriel', 'adresse de courriel du joueur', ['joueur', 'admin']);
  m.ctx.db.prepare('UPDATE users SET email = ?, email_verified_at = ? WHERE id = ?').run(`${k.jeton}@forge.invalid`, new Date().toISOString(), m.comptes.joueur.id);
  // note privée de l'ancien membre (écrite avant son départ)
  // (il n'est plus membre : il ne la relit plus, personne d'autre non plus)
  k = canari('ancien', 'note privée de l’ancien membre', []);
  m.ctx.db.prepare('UPDATE entries SET body = ?, title = ? WHERE id = ?').run(`Souvenir ${k.jeton}`, `Souvenir ${k.jeton}`, f.noteAncien);
  k.refs.entries = f.noteAncien;
  // campagne voisine, dont l'ancien membre est le seul MJ
  k = canari('voisine', 'entrée d’une autre campagne', ['ancien']);
  {
    const campaigns = await m.imp('server/services/campaigns.js');
    const { now } = await m.imp('server/lib/ids.js');
    const adminUser = { id: m.comptes.admin.id, isAdmin: true, displayName: 'Forge Admin', username: m.comptes.admin.username };
    const v = campaigns.createCampaign(m.ctx, adminUser, { name: 'Campagne voisine' });
    m.ctx.db.prepare("INSERT INTO memberships (campaign_id, user_id, role, joined_at) VALUES (?, ?, 'gm', ?)").run(v.id, m.comptes.ancien.id, now());
    m.ctx.db.prepare('DELETE FROM memberships WHERE campaign_id = ? AND user_id = ?').run(v.id, m.comptes.admin.id);
    k.refs.entries = ok(await c.ancien.post(`/api/campaigns/${v.id}/entries`, { type: 'note', title: `Voisin ${k.jeton}`, body: k.jeton, visibility: 'group' }), k.lieu).id;
    k.refs.campagne = v.id;
  }
  // 3.2 (lot 10, UX7) : campagne d'essai du joueur (bac à sable des premiers pas). Personne d'autre ne la lit, pas même
  // l'administrateur (ni ses listes de campagnes et de comptes, ni son tableau de bord) ; la moisson de la campagne
  // voisine (ci-dessous) y cherche aussi « canari » : rien d'une vraie campagne n'y remonte.
  k = canari('essai', 'campagne d’essai du joueur (nom et note)', ['joueur']);
  {
    const b = ok(await c.joueur.post('/api/me/sandbox', { role: 'gm' }), k.lieu);
    ok(await c.joueur.patch(`/api/campaigns/${b.campaignId}`, { name: `Essai ${k.jeton}` }), k.lieu);
    k.refs.entries = ok(await c.joueur.post(`/api/campaigns/${b.campaignId}/entries`, { type: 'note', title: `Essai ${k.jeton}`, body: k.jeton, visibility: 'group' }), k.lieu).id;
    k.refs.campagne = b.campaignId;
  }
  // 3.1 (lot 6, BK8) : édition à plusieurs. Un passage écrit puis effacé (à plusieurs) pendant que la note du joueur
  // était privée, avant sa publication au groupe en page commune : personne ne doit jamais le relire (pierres tombales
  // sans texte), pas même son auteur (il l'a effacé). Une note des MJ écrite à plusieurs : les MJ seulement.
  {
    const { Doc } = await m.imp('shared/coedition.js');
    const ecrireCo = async (acteur, id, fn) => {
      const site = `qa5s${acteur.replace(/[^a-z0-9]/g, '')}`.padEnd(6, '0');
      const j = ok(await c[acteur].post(`${C}/entries/${id}/coedit/join`, { site }), 'édition à plusieurs : rejoindre');
      const d = Doc.depuisEtat(site, j.state);
      ok(await c[acteur].post(`${C}/entries/${id}/coedit/ops`, { site, gen: j.gen, ops: fn(d).filter(Boolean) }), 'édition à plusieurs : écrire');
      ok(await c[acteur].post(`${C}/entries/${id}/coedit/leave`, { site }), 'édition à plusieurs : quitter');
    };
    k = canari('tombe', 'passage effacé à plusieurs pendant que la note était privée', []);
    const e = await entree('joueur', { type: 'note', title: 'Brouillon à plusieurs', body: 'Plan.', visibility: 'private' }, k.lieu);
    k.refs.entries = e.id;
    const tombe = k.jeton;
    await ecrireCo('joueur', e.id, (d) => [d.inserer(5, ` ${tombe}`), d.effacer(5, tombe.length + 1)]);
    ok(await c.joueur.post(`${C}/entries/${e.id}/visibility`, { visibility: 'group', collab: true }), 'publication en page commune');
    f.pageCoedit = e.id;
    k = canari('coeditmj', 'note des MJ écrite à plusieurs', MJS);
    const n = await entree('mj', { type: 'note', title: 'Préparatifs', body: 'Pour la prochaine fois.', visibility: 'gm' }, k.lieu);
    k.refs.entries = n.id;
    const secretMj = k.jeton;
    await ecrireCo('mj', n.id, (d) => [d.inserer(d.texte().length, ` ${secretMj}`)]);
  }
  // sondage secret : la question est publique, le vote de l'autre joueur ne doit jamais être relié à lui
  ok(await c.mj.post(`${C}/polls/${f.sondage}/close`, {}), 'fermeture du sondage');
  const secret = ok(await c.mj.post(`${C}/polls`, { question: 'Vote secret ?', options: ['Oui', 'Non'], duration: 0, secret: true }), 'sondage secret');
  ok(await c.autre.post(`${C}/polls/${secret.id}/vote`, { choice: 2 }), 'vote secret');
  f.sondageSecret = secret.id;
  return out;
}

// ------------------------------------------------------------------------------------------------ moisson

const GET_VARIANTES = (d0) => (d0.variantes ? d0.variantes.map((v) => ({ ...d0, variantes: undefined, ...v })) : [d0]);
/** Segment de chemin → genre de référence d'un canari (identifiants devinés). */
const SEGMENTS = { entries: 'entries', characters: 'characters', assets: 'assets', 'roll-requests': 'roll-requests', gifts: 'gifts', combats: 'combats', homebrew: 'homebrew', expeditions: 'expeditions', scenes: 'entries', notes: 'entries', items: 'entries', followers: 'entries', polls: 'entries', sessions: 'entries', documents: 'entries', morceaux: 'entries', library: 'library', logbook: 'logbook' };

/** Moisson HTTP (routes GET déclarées, identifiants devinés, recherche) pour chaque acteur. */
async function moissonGet(m, f, canaris, det, { routes, decl }) {
  let n = 0;
  const gets = routes.filter((r) => r.methode === 'GET' && decl.has(r.cle));
  const lire = async (acteur, url, c) => {
    const r = await c.get(url, { timeout: 20_000 });
    n++;
    if (r.status >= 200 && r.status < 300) det.voir(acteur, `GET ${url}`, r.text, r.body ?? undefined);
    return r;
  };
  for (const route of gets) {
    for (const d of GET_VARIANTES(decl.get(route.cle))) {
      if (d.flux) continue;
      for (const acteur of ACTEURS) {
        const q = preparerRequete(m, route, d, f, acteur, {});
        if (q.erreur) continue;
        await lire(acteur, q.url, q.c);
      }
    }
    // identifiants devinés : chaque identifiant de canari à la place du paramètre qui suit un segment connu
    const segs = route.chemin.split('/');
    for (let i = 1; i < segs.length; i++) {
      if (!segs[i].startsWith(':') || segs[i] === ':cid') continue;
      const genre = SEGMENTS[segs[i - 1]];
      if (!genre) continue;
      const ids = [...new Set(canaris.map((k) => k.refs[genre]).filter(Boolean))];
      const d = decl.get(route.cle);
      for (const id of ids) {
        for (const acteur of ACTEURS) {
          const q = preparerRequete(m, route, { ...d, params: { ...(d.params || {}), [segs[i].slice(1)]: () => id } }, f, acteur, {});
          if (q.erreur) continue;
          await lire(acteur, q.url, q.c);
        }
      }
    }
  }
  // campagne voisine (et campagne d'essai, 3.2) : son seul membre la lit ; les autres acteurs essaient ses adresses
  for (const k of canaris.filter((x) => x.refs.campagne)) {
    for (const acteur of ACTEURS) {
      for (const url of [`/api/campaigns/${k.refs.campagne}/entries`, `/api/campaigns/${k.refs.campagne}/entries/${k.refs.entries}`, `/api/campaigns/${k.refs.campagne}/search?q=${k.jeton}`, `/api/campaigns/${k.refs.campagne}/search?q=canari`, `/api/campaigns/${k.refs.campagne}/export?scope=readable`]) await lire(acteur, url, m.clients[acteur]);
    }
  }
  // recherche : chaque jeton, et le préfixe commun
  for (const acteur of ACTEURS) {
    for (const q of ['canari', ...canaris.map((k) => k.jeton)]) {
      for (const url of [`/api/campaigns/${f.cid}/search?q=${q}`, `/api/campaigns/${f.cid}/entries?q=${q}`]) await lire(acteur, url, m.clients[acteur]);
    }
  }
  // 3.1 (lot 6, BK7, UX11) : recherche plein texte étendue. Chaque jeton avec une faute (une lettre en moins, deux
  // lettres inversées : tolérance aux fautes), puis avec les filtres (commentaires seuls, une soirée, un auteur, sans
  // les fiches des règles) : un résultat approchant ne sort jamais ce que l'acteur ne lit pas.
  const fautes = (tok) => [tok.slice(0, 7) + tok.slice(8), tok.slice(0, 7) + tok[8] + tok[7] + tok.slice(9)];
  const filtres = [`kinds=c`, `session=${f.session}`, `author=${m.comptes.joueur.id}`, `author=${m.comptes.mj.id}`, `srd=0&kinds=e,c,f`];
  for (const acteur of ACTEURS) {
    if (!['invite', 'joueur', 'autre', 'mjinv', 'mj2', 'mj'].includes(acteur)) continue;
    for (const k of canaris) {
      for (const q of fautes(k.jeton)) await lire(acteur, `/api/campaigns/${f.cid}/search?q=${encodeURIComponent(q)}`, m.clients[acteur]);
      for (const fl of filtres) await lire(acteur, `/api/campaigns/${f.cid}/search?q=${k.jeton}&${fl}`, m.clients[acteur]);
    }
  }
  return n;
}

/**
 * 3.1 (lot 7, BK6) : /api/v1 par jeton d'API. Chaque acteur qui a un compte reçoit un jeton de toutes les portées
 * (mêmes droits que son compte) ; le MJ reçoit en plus un jeton SANS « gm », qui ne doit lire AUCUN canari : lu comme un
 * joueur, il ne voit ni les secrets des MJ (même les siens), ni ce que les joueurs gardent pour eux.
 */
async function moissonV1(m, f, canaris, det) {
  let n = 0;
  const svc = await m.imp('server/services/apitokens.js');
  const { PORTEES } = await m.imp('shared/jetons-api.js');
  const avant = m.ctx.config.apiTokenRateLimit;
  m.ctx.config.apiTokenRateLimit = 1e9;
  const jeton = (acteur, portees) => svc.create(m.ctx, { id: m.comptes[acteur].id }, { name: 'Forge QA5', scopes: portees, password: MOT_DE_PASSE }).token;
  const lecteurs = ACTEURS.filter((a) => m.comptes[a]).map((a) => ({ acteur: a, comme: a, jeton: jeton(a, PORTEES) }));
  lecteurs.push({ acteur: 'mj', comme: 'mj-sans-gm', jeton: jeton('mj', PORTEES.filter((p) => p !== 'gm')), note: ' (jeton sans « gm »)' });
  const C = `/api/v1/campaigns/${f.cid}`;
  const urls = [
    '/api/v1/me', '/api/v1/campaigns', C, `${C}/entries?limit=100`, `${C}/characters`, `${C}/dice?limit=100`, `${C}/combat`, `${C}/activity?limit=200`, `${C}/roll-requests`,
    `${C}/search?q=canari`, ...canaris.map((k) => `${C}/search?q=${k.jeton}`), ...canaris.map((k) => `${C}/entries?q=${k.jeton}&limit=100`),
    ...[...new Set(canaris.map((k) => k.refs.entries).filter(Boolean))].map((id) => `${C}/entries/${id}`),
    ...[...new Set([f.perso, f.persoAutre, f.persoMjinv, ...canaris.map((k) => k.refs.characters)].filter(Boolean))].map((id) => `${C}/characters/${id}`),
    ...canaris.filter((k) => k.refs.campagne).flatMap((k) => [`/api/v1/campaigns/${k.refs.campagne}/entries`, `/api/v1/campaigns/${k.refs.campagne}/search?q=${k.jeton}`, ...(k.refs.entries ? [`/api/v1/campaigns/${k.refs.campagne}/entries/${k.refs.entries}`] : [])]),
  ];
  try {
    for (const l of lecteurs) {
      for (const url of urls) {
        const r = await m.anonyme.get(url, { headers: { authorization: `Bearer ${l.jeton}` }, timeout: 20_000 });
        n++;
        if (r.status >= 200 && r.status < 300) det.voir(l.acteur, `GET ${url}${l.note || ''}`, r.text, r.body ?? undefined, l.comme);
      }
    }
  } finally { m.ctx.config.apiTokenRateLimit = avant; }
  return n;
}

/** Archive d'export du MJ (gestes du cycle de vie) : les données privées d'un membre sans accord n'y sont pas. */
async function moissonArchive(m, f, det) {
  let n = 0;
  for (const acteur of ['mj', 'mj2', 'admin']) {
    const url = acteur === 'admin' ? `/api/admin/campaigns/${f.cid}/export` : `/api/campaigns/${f.cid}/lifecycle/export`;
    const r = await m.clients[acteur].post(url, { confirm: true, password: MOT_DE_PASSE });
    n++;
    if (r.status !== 200) continue;
    let texte = '';
    try { texte = zlib.gunzipSync(r.buf).toString('utf8'); } catch { texte = r.text; }
    // l'administrateur exporte la campagne comme un de ses MJ (il la gère sans en être membre) : mêmes droits
    det.voir(acteur, `POST ${url} (archive)`, texte, undefined, acteur === 'admin' ? 'mj' : acteur);
  }
  return n;
}

/**
 * Connecteur Claude : jeton d'accès posé en base pour chaque compte, outils en lecture seule appelés avec les identifiants des
 * canaris. 3.1 (lot 7) : le client annonce les MCP Apps (les résultats portent alors les données des vues,
 * `_meta["grimoire/vue"]`, moissonnées avec eux) ; puis les ressources : liste complète, lecture de chacune et des adresses
 * des canaris (fiches, entrées, combat), et pages des vues `ui://`.
 */
async function moissonMcp(m, f, canaris, det, journal) {
  let n = 0;
  let Client, Transport;
  try {
    ({ Client } = await import(new URL('node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js', `file://${m.racine}/`).href));
    ({ StreamableHTTPClientTransport: Transport } = await import(new URL('node_modules/@modelcontextprotocol/sdk/dist/esm/client/streamableHttp.js', `file://${m.racine}/`).href));
  } catch (e) { journal(`QA5 : client MCP indisponible (${e.message})`); return { n, outils: 0, erreur: e.message }; }
  const { newId, now, addSeconds, sha256, newToken } = await m.imp('server/lib/ids.js');
  const t = now();
  const cid = `forge-qa5-${newId()}`;
  m.ctx.db.prepare('INSERT INTO oauth_clients (client_id, secret_hash, name, redirect_uris, metadata, created_at) VALUES (?, NULL, ?, ?, ?, ?)').run(cid, 'Forge QA5', JSON.stringify(['https://claude.ai/api/mcp/auth_callback']), '{}', t);
  const idsDe = (genre) => [...new Set(canaris.map((k) => k.refs[genre]).filter(Boolean))];
  const candidats = (nom) => {
    const n0 = nom.toLowerCase();
    if (n0 === 'campaign') return [f.cid];
    if (n0.includes('character')) return [f.perso, f.persoAutre, f.persoMjinv];
    if (n0.includes('session')) return [f.session];
    if (n0.includes('map')) return [f.carte];
    if (n0.includes('expedition')) return [f.expedition, ...idsDe('expeditions')];
    if (n0.includes('poll')) return [f.sondageSecret];
    if (n0.includes('request')) return idsDe('roll-requests');
    if (n0.includes('combat')) return [f.combat];
    if (n0.includes('plan')) return idsDe('entries');
    if (n0 === 'id' || n0.includes('entry')) return [...idsDe('entries'), f.noteMj, f.note, f.noteCustom].filter(Boolean);
    return null;
  };
  // outils qui écrivent mais qui, sans réponse ni geste, ne font que lister (3.1, catalogue 4.0) : moissonnés aussi
  const LISTES = { answer_gift: {}, downtime: { action: 'list' }, answer_slots: {}, set_ambiance: { action: 'list' } };
  let outils = 0, ressources = 0;
  for (const acteur of ['admin', 'ancien', 'invite', 'joueur', 'autre', 'mjinv', 'mj2', 'mj']) {
    const tok = newToken();
    m.ctx.db.prepare('INSERT INTO oauth_tokens (token_hash, kind, client_id, user_id, scope, family, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(sha256(tok), 'access', cid, m.comptes[acteur].id, 'grimoire', newId(), addSeconds(t, 3600), t);
    const client = new Client({ name: 'forge-qa5', version: '1.0.0' }, { capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } } });
    try {
      await client.connect(new Transport(new URL(`${m.base}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${tok}` } } }));
      const { tools } = await client.listTools();
      const lecture = tools.filter((x) => x.annotations?.readOnlyHint === true);
      outils = Math.max(outils, lecture.length);
      for (const tool of lecture) {
        const props = tool.inputSchema?.properties || {};
        const requis = new Set(tool.inputSchema?.required || []);
        const base = {};
        for (const [k, s] of Object.entries(props)) {
          if (!requis.has(k) && k !== 'campaign') continue;
          const cand = candidats(k);
          if (cand) base[k] = cand[0];
          else if (Array.isArray(s.enum)) base[k] = s.enum[0];
          else if (s.type === 'number' || s.type === 'integer') base[k] = 10;
          else if (s.type === 'boolean') base[k] = true;
          else base[k] = 'canari';
        }
        const essais = [base];
        for (const k of Object.keys(props)) {
          const cand = candidats(k);
          if (!cand || k === 'campaign') continue;
          for (const v of cand) essais.push({ ...base, [k]: v });
        }
        if (props.query || props.q) essais.push({ ...base, [props.query ? 'query' : 'q']: 'canari' });
        for (const args of essais.slice(0, 30)) {
          let r;
          try { r = await client.callTool({ name: tool.name, arguments: args }); } catch { continue; }
          n++;
          det.voir(acteur, `outil ${tool.name} ${JSON.stringify(args).slice(0, 120)}`, JSON.stringify(r), r);
        }
      }
      for (const [name, args] of Object.entries(LISTES)) {
        if (!tools.some((x) => x.name === name)) continue;
        let r;
        try { r = await client.callTool({ name, arguments: { ...args, campaign: f.cid } }); } catch { continue; }
        n++;
        det.voir(acteur, `outil ${name} (liste) ${JSON.stringify(args)}`, JSON.stringify(r), r);
      }
      // ressources (3.1) : ce que la liste montre, plus l'adresse de chaque canari (une ressource illisible est refusée)
      const uris = new Set();
      let cursor;
      for (let i = 0; i < 40; i++) {
        let lr;
        try { lr = await client.listResources(cursor ? { cursor } : {}); } catch { break; }
        n++;
        det.voir(acteur, 'ressources (liste)', JSON.stringify(lr), lr);
        for (const x of lr.resources || []) uris.add(x.uri);
        cursor = lr.nextCursor;
        if (!cursor) break;
      }
      const R = `grimoire://campaigns/${f.cid}`;
      for (const id of [...idsDe('entries'), f.noteMj, f.note, f.noteCustom, f.carte, f.sondageSecret].filter(Boolean)) uris.add(`${R}/entries/${id}`);
      for (const id of [f.perso, f.persoAutre, f.persoMjinv].filter(Boolean)) uris.add(`${R}/characters/${id}`);
      uris.add(`${R}/combat`);
      for (const u of uris) {
        let rr;
        try { rr = await client.readResource({ uri: u }); } catch { continue; }
        n++; ressources++;
        det.voir(acteur, `ressource ${u}`, JSON.stringify(rr), rr);
      }
    } catch (e) { journal(`QA5 : connecteur pour ${acteur} : ${e.message}`); } finally { try { await client.close(); } catch { /* */ } }
  }
  return { n, outils, ressources };
}

/** Flux temps réel de chaque membre (et de l'écran de table) pendant des écritures sur les lieux des canaris. */
async function moissonSse(m, f, canaris, det, jetonEcran) {
  const flux = [];
  for (const acteur of ['invite', 'joueur', 'autre', 'mjinv', 'mj2', 'mj']) flux.push({ acteur, s: await ecouterSse(`${m.base}/api/campaigns/${f.cid}/events`, { cookie: m.cookies[acteur] }) });
  if (jetonEcran) flux.push({ acteur: 'ecran', s: await ecouterSse(`${m.base}/api/display/${jetonEcran}/events`) });
  const C = `/api/campaigns/${f.cid}`;
  const parCode = Object.fromEntries(canaris.map((k) => [k.code, k]));
  const c = m.clients;
  // écritures : chaque lieu reçoit un nouvel état qui porte encore son canari
  const ecrire = [
    () => c.joueur.patch(`${C}/entries/${parCode.notepriv.refs.entries}`, { body: `Encore : ${parCode.notepriv.jeton}` }),
    () => c.mj.patch(`${C}/entries/${parCode.entreemj.refs.entries}`, { body: `Encore : ${parCode.entreemj.jeton}` }),
    () => c.joueur.post(`${C}/sessions/${f.session}/feed`, { body: `Encore au MJ : ${parCode.chuchote.jeton}`, visibility: 'gm' }),
    () => c.joueur.post(`${C}/dice`, { expr: '1d6', label: `Encore ${parCode.desprive.jeton}`, visibility: 'private' }),
    () => c.mj.post(`${C}/combats/${f.combat}/ops`, { action: 'add', args: { kind: 'npc', name: `Second ${parCode.cache.jeton}`, init: 2, hp: 9, ac: 11, hidden: true } }),
    () => c.mj.post(`${C}/entries/${f.carte}/board`, { op: 'add', token: { id: 'forgeGuetteur2', k: 'npc', name: `Second ${parCode.jetoncache.jeton}`, x: 48, y: 48, hidden: true } }),
    () => c.mj.post(`${C}/roll-requests`, { check: { type: 'save', id: 'con' }, targets: [f.perso], secret: true, note: `Encore ${parCode.demandejet.jeton}` }),
    () => c.joueur.post(`${C}/gifts`, { characterId: f.perso, to: f.persoAutre, amount: 1, unit: 'gp', note: `Encore ${parCode.don.jeton}` }),
    () => c.mj.post(`${C}/entries/${f.indice}/comments`, { body: `Encore ${parCode.commentmj.jeton}` }),
    () => c.joueur.post(`${C}/entries`, { type: 'note', title: `Nouvelle ${parCode.notepriv.jeton}`, body: parCode.notepriv.jeton, visibility: 'private' }),
  ];
  for (const w of ecrire) { await w(); await new Promise((r) => setTimeout(r, 30)); }
  await new Promise((r) => setTimeout(r, 300));
  let n = 0;
  for (const { acteur, s } of flux) {
    s.fermer();
    n += s.events.length;
    det.voir(acteur, 'flux temps réel', s.brut());
  }
  return n;
}

/**
 * 3.1 (lot 6, BK8) : édition à plusieurs. Chaque acteur, son flux ouvert sur un onglet déclaré, essaie de rejoindre
 * l'édition de chaque entrée d'un canari (la réponse porte tout le texte et l'état du document), puis les auteurs des
 * lieux y écrivent un nouveau passage par opérations, et le joueur écrit dans la page commune publiée après un passage
 * effacé : les opérations relayées ne vont qu'aux éditeurs qui peuvent modifier (et lire) l'entrée.
 */
async function moissonCoedit(m, f, canaris, det) {
  const C = `/api/campaigns/${f.cid}`;
  const { Doc } = await m.imp('shared/coedition.js');
  const membres = ['invite', 'joueur', 'autre', 'mjinv', 'mj2', 'mj'];
  const tab = (a) => `qa5-coedit-${a}`;
  const site = (a) => `qa5m${a.replace(/[^a-z0-9]/g, '')}`.padEnd(6, '0');
  const flux = {};
  for (const a of membres) flux[a] = await ecouterSse(`${m.base}${C}/events?tab=${tab(a)}`, { cookie: m.cookies[a] });
  await new Promise((r) => setTimeout(r, 200));
  const ids = [...new Set([...canaris.map((k) => k.refs.entries).filter(Boolean), f.pageCoedit, f.noteGroupe].filter(Boolean))];
  let n = 0;
  /** @type {Map<string, { gen: string, doc: any }>} */
  const joints = new Map();
  for (const id of ids) {
    for (const a of ACTEURS) {
      const r = await m.clients[a].post(`${C}/entries/${id}/coedit/join`, { site: site(a), tab: tab(a) });
      n++;
      if (r.status >= 200 && r.status < 300) {
        det.voir(a, `POST ${C}/entries/${id}/coedit/join`, r.text, r.body ?? undefined);
        if (r.body?.state) joints.set(`${a}|${id}`, { gen: r.body.gen, doc: Doc.depuisEtat(site(a), r.body.state) });
      }
    }
  }
  // les éditeurs écrivent : dans les lieux dont le corps EST le lieu privé (note privée, entrée des MJ, liste choisie,
  // note des MJ écrite à plusieurs), un passage qui porte encore le canari ; ailleurs un passage neutre
  const CORPS = ['notepriv', 'entreemj', 'acl', 'coeditmj'];
  const parEntree = new Map(canaris.filter((k) => k.refs.entries && CORPS.includes(k.code)).map((k) => [k.refs.entries, k]));
  for (const [cle, j] of joints) {
    const [a, id] = cle.split('|');
    const k = parEntree.get(id);
    const texte = k ? ` Encore ${k.jeton}` : ' Encore.';
    const op = j.doc.inserer(j.doc.texte().length, texte);
    await m.clients[a].post(`${C}/entries/${id}/coedit/ops`, { site: site(a), gen: j.gen, ops: [op], sel: { a: j.doc.ancre(0), f: j.doc.ancre(1) } });
    n++;
  }
  await new Promise((r) => setTimeout(r, 400));
  for (const [cle] of joints) { const [a, id] = cle.split('|'); await m.clients[a].post(`${C}/entries/${id}/coedit/leave`, { site: site(a) }); }
  let evenements = 0;
  for (const a of membres) {
    flux[a].fermer();
    evenements += flux[a].events.filter((e) => e.event === 'coedit').length;
    det.voir(a, 'flux temps réel (édition à plusieurs)', flux[a].brut());
  }
  return { n, joints: joints.size, evenements };
}

/** Contexte envoyé à l'IA : chaque membre interroge Claude (faux client du monde) dans chaque mode, avec les identifiants des canaris. */
async function moissonIa(m, f, canaris, det) {
  const C = `/api/campaigns/${f.cid}/ai`;
  const avant = m.appelsIA.length;
  const entrees = [...new Set(canaris.map((k) => k.refs.entries).filter(Boolean))];
  const membres = ['invite', 'joueur', 'autre', 'mjinv', 'mj2', 'mj'];
  let n = 0;
  for (const acteur of membres) {
    m.ctx.aiCalls?.clear?.();
    const essais = [
      { mode: 'ask', input: 'canari' }, { mode: 'rules', input: 'canari' }, { mode: 'memory', input: 'canari' },
      { mode: 'recap', sessionId: f.session }, { mode: 'chronicle', characterId: f.persoAutre }, { mode: 'briefing' },
      { mode: 'turn', characterId: f.persoAutre }, { mode: 'turn', characterId: f.persoMjinv }, { mode: 'generator', input: 'canari' },
      ...entrees.map((entryId) => ({ mode: 'ask', input: 'canari', entryId })),
      ...entrees.slice(0, 6).map((entryId) => ({ mode: 'translate', entryId })),
    ];
    for (const e of essais) { await m.clients[acteur].post(C, e); n++; }
  }
  // chaque requête construite est rendue à son acteur par la clé personnelle utilisée (sk-ant-forge-<acteur>-…)
  for (const p of m.appelsIA.slice(avant)) {
    const acteur = /^sk-ant-forge-([a-z0-9]+)-/.exec(p.cle || '')?.[1];
    if (!acteur) continue;
    det.voir(acteur, 'contexte envoyé à l’IA (requête construite)', JSON.stringify({ system: p.system, messages: p.messages }));
  }
  return n;
}

/** Résumé du lundi par courriel (rendu sans envoi) pour chaque compte. */
async function moissonCourriel(m, det) {
  const digest = await m.imp('server/services/maildigest.js');
  let n = 0;
  for (const [acteur, u] of Object.entries(m.comptes)) {
    const row = m.ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(u.id);
    try { const d = digest.digestFor(m.ctx, row, '2000-01-01T00:00:00.000Z'); n++; det.voir(acteur, 'résumé du lundi (courriel)', JSON.stringify(d), d); } catch { /* */ }
  }
  return n;
}

/** Sondage secret : aucun acteur (le MJ compris), sauf le votant, ne voit son identité reliée au vote. */
async function sondageSecret(m, f) {
  const problemes = [];
  const autre = m.comptes.autre;
  for (const acteur of ACTEURS.filter((a) => a !== 'autre')) {
    for (const url of [`/api/campaigns/${f.cid}/polls/${f.sondageSecret}`, `/api/campaigns/${f.cid}/polls`]) {
      const r = await m.clients[acteur].get(url);
      if (r.status !== 200) continue;
      if (r.text.includes(autre.id) || r.text.includes(autre.displayName)) problemes.push({ message: `vote secret : l’identité du votant apparaît pour ${NOMS_ACTEURS[acteur]}`, ou: `GET ${url}`, bloque: true, genre: 'fuite' });
    }
  }
  return problemes;
}

/**
 * Sème puis moissonne. Rend { problemes, chiffres, couvre }.
 * @param {object} m monde (une campagne E1)
 * @param {{ routes: any[], decl: Map<string, any>, journal?: Function }} o
 */
export async function canaris(m, { routes, decl, journal = () => {} }) {
  const t0 = Date.now();
  const f = m.campagnes.E1 || Object.values(m.campagnes)[0];
  const liste = await semer(m, f);
  journal(`QA5 : ${liste.length} canaris semés`);
  const det = detecteur(liste);
  const chiffres = { canaris: liste.length };
  chiffres.requetesGet = await moissonGet(m, f, liste, det, { routes, decl });
  journal(`QA5 : routes GET et recherche : ${chiffres.requetesGet} requêtes`);
  chiffres.archives = await moissonArchive(m, f, det);
  chiffres.requetesV1 = await moissonV1(m, f, liste, det);
  journal(`QA5 : /api/v1 par jetons d'API : ${chiffres.requetesV1} requêtes`);
  const mcp = await moissonMcp(m, f, liste, det, journal);
  chiffres.appelsOutils = mcp.n; chiffres.outilsLecture = mcp.outils; chiffres.ressourcesLues = mcp.ressources || 0;
  journal(`QA5 : connecteur : ${mcp.n} appels de ${mcp.outils} outils en lecture, ${mcp.ressources || 0} ressources lues (vues comprises)`);
  chiffres.evenementsFlux = await moissonSse(m, f, liste, det, f.jetonEcran);
  const co = await moissonCoedit(m, f, liste, det);
  chiffres.requetesCoedit = co.n; chiffres.editionsRejointes = co.joints; chiffres.evenementsCoedit = co.evenements;
  journal(`QA5 : édition à plusieurs : ${co.n} requêtes, ${co.joints} éditions rejointes, ${co.evenements} avis relayés`);
  chiffres.requetesIa = await moissonIa(m, f, liste, det);
  chiffres.resumesCourriel = await moissonCourriel(m, det);
  chiffres.documents = det.documents;
  const problemes = [];
  for (const x of det.fuites.values()) {
    problemes.push({ message: `fuite : canari « ${x.canari.lieu} » vu par ${NOMS_ACTEURS[x.acteur]} (champ ${x.champ || '?'})`, ou: x.ou, bloque: true, genre: 'fuite', canari: x.canari.code, acteur: x.acteur });
  }
  problemes.push(...await sondageSecret(m, f));
  // un canari que personne n'a vu, pas même qui a le droit : la moisson ne passe pas par son lieu (à compléter)
  for (const k of liste) {
    if (k.voient.length && ![...det.vus.get(k.jeton)].some((a) => k.voient.includes(a))) problemes.push({ message: `canari « ${k.lieu} » jamais lu, même par qui a le droit : la moisson ne passe pas par ce lieu`, ou: k.code, bloque: false, genre: 'couverture' });
  }
  chiffres.fuites = det.fuites.size;
  // FORGE_QA5_VUS=1 : qui a lu chaque canari (vérifier que le semis et la moisson se rejoignent)
  if (process.env.FORGE_QA5_VUS) for (const k of liste) journal(`QA5 vu : ${k.code} → ${[...det.vus.get(k.jeton)].join(', ') || '(personne)'} (droit : ${k.voient.join(', ') || 'personne'})`);
  chiffres.secondes = Math.round((Date.now() - t0) / 1000);
  journal(`QA5 : ${det.documents} documents lus, ${det.fuites.size} fuite(s), en ${chiffres.secondes} s`);
  return { problemes, chiffres, canaris: liste };
}

/* Faux serveur pour la démo et les tests (?mock=1, ou ?mock=reset pour repartir des données d'origine).
   Imite l'API du contrat (docs/ARCHITECTURE.md) avec des données factices réalistes de la campagne,
   persistées dans localStorage (gdg.mock.db). Vérifie l'en-tête X-Grimoire sur les écritures et les
   permissions de lecture des entrées (private / gm / group), et pousse des événements « SSE » simulés. */
import { uid, clone, ls, rollExpr } from './util.js';

const DB_KEY = 'gdg.mock.db';
const PASSWORD = 'grimoire';
const now = () => new Date().toISOString();
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();

function seed() {
  const users = [
    { id: 'u_lefty', username: 'lefty', display_name: 'Julien', lang: 'fr', prefs: {}, is_admin: false },
    { id: 'u_noah', username: 'noah', display_name: 'Noah', lang: 'fr', prefs: { theme: 'grimoire' }, is_admin: true },
    { id: 'u_remy', username: 'remy', display_name: 'Rémy', lang: 'fr', prefs: {} },
    { id: 'u_camille', username: 'camille', display_name: 'Camille', lang: 'fr', prefs: {} },
    { id: 'u_lea', username: 'lea', display_name: 'Léa', lang: 'fr', prefs: {} },
    { id: 'u_hugo', username: 'hugo', display_name: 'Hugo', lang: 'en', prefs: {} },
    { id: 'u_ines', username: 'ines', display_name: 'Inès', lang: 'fr', prefs: {} },
    { id: 'u_manon', username: 'manon', display_name: 'Manon', lang: 'fr', prefs: {} },
  ];
  const campaigns = [
    { id: 'c_cote', name: 'La Côte des Épées', settings: { format: 'west-marches' }, created_at: ago(60 * 24 * 30) },
    { id: 'c_suif', name: 'Les caves de Château-Suif', settings: { format: 'one-shot' }, created_at: ago(60 * 24 * 3) },
  ];
  const m = (cid, user_id, role) => ({ campaign_id: cid, user_id, role, joined_at: ago(60 * 24 * 20), prefs: {} });
  const memberships = [
    m('c_cote', 'u_noah', 'gm'), m('c_cote', 'u_lefty', 'player'), m('c_cote', 'u_remy', 'player'), m('c_cote', 'u_camille', 'player'),
    m('c_cote', 'u_lea', 'player'), m('c_cote', 'u_hugo', 'player'), m('c_cote', 'u_ines', 'player'), m('c_cote', 'u_manon', 'player'),
    m('c_suif', 'u_noah', 'gm'), m('c_suif', 'u_lefty', 'player'), m('c_suif', 'u_remy', 'guest'),
  ];
  const ch = (id, owner_id, name, theme, sheet) => ({ id, campaign_id: 'c_cote', owner_id, name, theme, status: 'active', share_group: 'status', share_gm: 'full', version: 1, created_at: ago(9000), updated_at: ago(300), sheet });
  const characters = [
    ch('ch_tobin', 'u_lefty', 'Tobin « Lefty » Sinistrel', 'tobin', { class: 'Roublard', subclass: 'Voleur', species: 'Halfelin', level: 4, hp: { current: 35, max: 35, temp: 0 }, ac: 16, hitDice: { current: 4, max: 4, die: 'd8' }, conditions: [] }),
    ch('ch_massbaf', 'u_remy', 'Mass Baf’', 'mass-baf', { class: 'Moine', subclass: 'Main ouverte', species: 'Orc', level: 4, hp: { current: 27, max: 31, temp: 0 }, ac: 15, hitDice: { current: 3, max: 4, die: 'd8' }, conditions: [] }),
    ch('ch_aldwyn', 'u_camille', 'Aldwyn Stone', 'aldwyn', { class: 'Paladin', subclass: 'Nobles génies', species: 'Elfe sylvestre', level: 4, hp: { current: 38, max: 38, temp: 0 }, ac: 18, hitDice: { current: 4, max: 4, die: 'd10' }, conditions: [] }),
    ch('ch_saz', 'u_lea', 'Saz', 'saz', { class: 'Druidesse', subclass: 'Berger', species: 'Naine des montagnes', level: 4, hp: { current: 33, max: 33, temp: 0 }, ac: 16, hitDice: { current: 4, max: 4, die: 'd8' }, conditions: [] }),
    ch('ch_aly', 'u_hugo', 'Alyiosha le Pisteur', 'alyiosha', { class: 'Rôdeur', subclass: 'Traqueur des ténèbres', species: 'Elfe', level: 4, hp: { current: 34, max: 34, temp: 0 }, ac: 15, hitDice: { current: 4, max: 4, die: 'd10' }, conditions: [] }),
    ch('ch_joe', 'u_ines', 'Joe', 'joe', { class: 'Ensorceleur', subclass: 'Aberrant', species: 'Humain', level: 4, hp: { current: 26, max: 26, temp: 0 }, ac: 13, hitDice: { current: 4, max: 4, die: 'd6' }, conditions: [] }),
    ch('ch_butter', 'u_manon', 'Buttercup Blossoms', 'buttercup', { class: 'Barde', subclass: 'Glamour', species: 'Tieffeline', level: 4, hp: { current: 27, max: 27, temp: 0 }, ac: 14, hitDice: { current: 4, max: 4, die: 'd8' }, conditions: [] }),
  ];
  const e = (id, owner_id, type, title, body, visibility, data = {}, minAgo = 600) => ({ id, campaign_id: 'c_cote', owner_id, type, title, body, data, visibility, collab: 0, pinned: 0, version: 1, created_at: ago(minAgo), updated_at: ago(minAgo) });
  const entries = [
    e('e_q1', 'u_noah', 'quest', 'Mystère de Vermeillon', 'Des garçons ont disparu près de la taverne de Maerin.', 'group', { status: 'open', summary: 'Garçons disparus · taverne de Maerin' }, 2000),
    e('e_q2', 'u_noah', 'quest', 'Escorte vers Maerin', 'Contrat permanent avec le chef de caravane.', 'group', { status: 'open', summary: 'Contrat permanent · chef de caravane' }, 1900),
    e('e_q3', 'u_remy', 'quest', 'Le métal de Vermeillon', 'Rumeur entendue à Nashkel.', 'group', { status: 'clue', summary: 'Rumeur : 2 000 po à Nashkel' }, 300),
    e('e_q4', 'u_noah', 'quest', 'La cave inondée', 'Résolue à la session 1.', 'group', { status: 'done', summary: 'Résolue · session 1' }, 5000),
    e('e_n1', 'u_lefty', 'note', '', 'Bluegon, « écailleux et bleu », paierait 2 000 po le métal de Vermeillon.', 'group', {}, 240),
    e('e_n2', 'u_lefty', 'note', '', '4 lingots de platine à 200 po : ma part, avant la dîme de la HAAG ?', 'private', {}, 120),
    e('e_n3', 'u_lefty', 'note', '', 'Si la guilde finance la caravane de Maerin, Lionel connaît peut-être Bluegon. À demander à Noah.', 'gm', {}, 60),
    e('e_n4', 'u_noah', 'note', '', 'Bluegon est un dragon bleu déguisé (secret du MJ).', 'private', {}, 30),
    e('e_p1', 'u_remy', 'npc', 'Lionel Windwalker', 'Moine, chef de la Storm Fist Heroes Guild, basée à Beregost.', 'group', { place: 'Beregost' }, 900),
  ];
  const rolls = [
    { id: 'r1', campaign_id: 'c_cote', user_id: 'u_lefty', character_id: 'ch_tobin', label: 'Discrétion', expr: '1d20+8', result: { total: 23, detail: '1d20 [15] +8', nat: 15 }, visibility: 'group', created_at: ago(45) },
  ];
  return { users, campaigns, memberships, characters, entries, rolls, invites: [{ token: 'demo-invite', campaign_id: 'c_cote', role: 'player', expires_at: new Date(Date.now() + 7 * 864e5).toISOString(), used_by: null }], session: null, idem: {} };
}

let db = null;
const load = () => { if (!db) { db = ls.get(DB_KEY, null); if (!db || !db.users) { db = seed(); save(); } } return db; };
const save = () => ls.set(DB_KEY, db);
const subs = new Map();

const ok = (body, status = 200) => ({ status, body: clone(body) });
const err = (status, code, message) => ({ status, body: { error: { code, message } } });
const pubUser = (u) => u && { id: u.id, username: u.username, display_name: u.display_name, lang: u.lang, is_admin: !!u.is_admin, prefs: u.prefs || {} };
const member = (cid, uid2) => load().memberships.find((x) => x.campaign_id === cid && x.user_id === uid2);
const readable = (e, me, role) => !e.deleted_at && (e.owner_id === me.id || e.visibility === 'group' || (e.visibility === 'gm' && role === 'gm'));
function withOwner(e) { const u = db.users.find((x) => x.id === e.owner_id); return { ...e, owner: u ? { id: u.id, display_name: u.display_name } : null }; }
function projectChar(c, me, role) {
  if (c.owner_id === me.id || (role === 'gm' && c.share_gm === 'full') || c.share_group === 'full') return c;
  const hp = c.sheet?.hp || {};
  const r = hp.max ? hp.current / hp.max : 1;
  const health = r >= 1 ? 'healthy' : r > .5 ? 'hurt' : r > 0 ? 'bloodied' : 'down';
  if (c.share_group === 'name') return { id: c.id, name: c.name, owner_id: c.owner_id, theme: c.theme, status: c.status };
  return { id: c.id, name: c.name, owner_id: c.owner_id, theme: c.theme, status: c.status, sheet: { class: c.sheet.class, level: c.sheet.level, species: c.sheet.species, health } };
}
function emit(cid, evt) { for (const fn of subs.get(cid) || []) setTimeout(() => fn(evt), 20); }

/** Routeur du faux serveur : [méthode, motif, gestionnaire(ctx)]. */
const ROUTES = [
  ['POST', /^\/api\/auth\/login$/, ({ body }) => {
    const u = db.users.find((x) => x.username === String(body?.username || '').trim().toLowerCase());
    if (!u || body?.password !== (u.password || PASSWORD)) return err(401, 'invalid_credentials', 'Identifiant ou mot de passe incorrect.');
    db.session = u.id; save();
    return ok({ user: pubUser(u) });
  }],
  ['POST', /^\/api\/auth\/logout$/, () => { db.session = null; save(); return ok({ ok: true }); }],
  ['GET', /^\/api\/invites\/([^/]+)$/, ({ m }) => {
    const inv = db.invites.find((x) => x.token === m[1]);
    if (!inv || inv.used_by || Date.parse(inv.expires_at) < Date.now()) return err(404, 'invite_invalid', 'Invitation inconnue ou expirée.');
    const c = db.campaigns.find((x) => x.id === inv.campaign_id);
    return ok({ invite: { campaign: { id: c.id, name: c.name }, role: inv.role, expires_at: inv.expires_at } });
  }],
  ['POST', /^\/api\/auth\/register$/, ({ body }) => {
    const inv = db.invites.find((x) => x.token === body?.token);
    if (!inv || inv.used_by) return err(404, 'invite_invalid', 'Invitation inconnue ou expirée.');
    const username = String(body.username || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) return err(400, 'validation', 'Identifiant invalide.');
    if (String(body.password || '').length < 8) return err(400, 'validation', 'Mot de passe trop court.');
    if (db.users.some((x) => x.username === username)) return err(409, 'username_taken', 'Identifiant déjà pris.');
    const u = { id: uid('u_'), username, display_name: String(body.display_name || username).slice(0, 60), lang: body.lang === 'en' ? 'en' : 'fr', prefs: body.prefs || {}, password: body.password };
    db.users.push(u);
    db.memberships.push({ campaign_id: inv.campaign_id, user_id: u.id, role: inv.role, joined_at: now(), prefs: {} });
    inv.used_by = u.id; db.session = u.id; save();
    return ok({ user: pubUser(u), campaign_id: inv.campaign_id }, 201);
  }],
  ['GET', /^\/api\/me$/, ({ me }) => ok({ user: pubUser(me) })],
  ['PATCH', /^\/api\/me$/, ({ me, body }) => {
    if (body.display_name != null) me.display_name = String(body.display_name).trim().slice(0, 60) || me.display_name;
    if (body.lang) me.lang = body.lang === 'en' ? 'en' : 'fr';
    if (body.prefs && typeof body.prefs === 'object') me.prefs = { ...me.prefs, ...body.prefs };
    save(); return ok({ user: pubUser(me) });
  }],
  ['GET', /^\/api\/campaigns$/, ({ me }) => ok({ campaigns: db.memberships.filter((x) => x.user_id === me.id).map((ms) => {
    const c = db.campaigns.find((x) => x.id === ms.campaign_id);
    const mine = db.characters.find((x) => x.campaign_id === c.id && x.owner_id === me.id && x.status === 'active');
    return { id: c.id, name: c.name, settings: c.settings, role: ms.role, members_count: db.memberships.filter((x) => x.campaign_id === c.id).length, character: mine ? { id: mine.id, name: mine.name, theme: mine.theme } : null };
  }) })],
  ['GET', /^\/api\/campaigns\/([^/]+)$/, ({ c, role }) => ok({ campaign: { id: c.id, name: c.name, settings: c.settings }, role })],
  ['GET', /^\/api\/campaigns\/([^/]+)\/members$/, ({ c }) => ok({ members: db.memberships.filter((x) => x.campaign_id === c.id).map((ms) => ({ ...pubUser(db.users.find((u) => u.id === ms.user_id)), role: ms.role, prefs: undefined })) })],
  ['GET', /^\/api\/campaigns\/([^/]+)\/me\/prefs$/, ({ ms }) => ok({ prefs: ms.prefs || {} })],
  ['PUT', /^\/api\/campaigns\/([^/]+)\/me\/prefs$/, ({ ms, body }) => { ms.prefs = body?.prefs && typeof body.prefs === 'object' ? body.prefs : {}; save(); return ok({ prefs: ms.prefs }); }],
  ['GET', /^\/api\/campaigns\/([^/]+)\/characters$/, ({ c, me, role }) => ok({ characters: db.characters.filter((x) => x.campaign_id === c.id && x.status !== 'retired').map((x) => projectChar(x, me, role)) })],
  ['GET', /^\/api\/campaigns\/([^/]+)\/characters\/([^/]+)$/, ({ c, m, me, role }) => {
    const x = db.characters.find((y) => y.campaign_id === c.id && y.id === m[2]);
    return x ? ok({ character: projectChar(x, me, role) }) : err(404, 'not_found', 'Personnage introuvable.');
  }],
  ['POST', /^\/api\/campaigns\/([^/]+)\/characters\/([^/]+)\/actions$/, ({ c, m, me, body }) => {
    const x = db.characters.find((y) => y.campaign_id === c.id && y.id === m[2]);
    if (!x) return err(404, 'not_found', 'Personnage introuvable.');
    if (x.owner_id !== me.id) return err(403, 'forbidden', 'Ce personnage ne t’appartient pas.');
    const n = Math.max(0, Math.floor(Number(body?.args?.amount) || 0));
    const hp = x.sheet.hp;
    if (body?.action === 'damage') { const fromTemp = Math.min(hp.temp || 0, n); hp.temp = (hp.temp || 0) - fromTemp; hp.current = Math.max(0, hp.current - (n - fromTemp)); }
    else if (body?.action === 'heal') hp.current = Math.min(hp.max, hp.current + n);
    else return err(400, 'validation', 'Action inconnue.');
    x.version++; x.updated_at = now(); save();
    emit(c.id, { kind: 'character', id: x.id, action: 'updated' });
    return ok({ character: x });
  }],
  ['GET', /^\/api\/campaigns\/([^/]+)\/entries$/, ({ c, me, role, q }) => {
    let list = db.entries.filter((x) => x.campaign_id === c.id && readable(x, me, role));
    if (q.get('type')) list = list.filter((x) => x.type === q.get('type'));
    if (q.get('mine') === '1') list = list.filter((x) => x.owner_id === me.id);
    list.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    const lim = Math.min(Number(q.get('limit')) || 50, 200);
    return ok({ entries: list.slice(0, lim).map(withOwner), next_cursor: list.length > lim ? String(lim) : null });
  }],
  ['POST', /^\/api\/campaigns\/([^/]+)\/entries$/, ({ c, me, role, body }) => {
    if (role === 'guest') return err(403, 'forbidden', 'Les invités ne peuvent pas écrire.');
    const vis = ['private', 'gm', 'group'].includes(body?.visibility) ? body.visibility : 'private';
    if (!body?.type || !(String(body.title || '').trim() || String(body.body || '').trim())) return err(400, 'validation', 'Entrée vide.');
    const x = { id: uid('e_'), campaign_id: c.id, owner_id: me.id, type: String(body.type), title: String(body.title || '').slice(0, 200), body: String(body.body || '').slice(0, 20000), data: body.data || {}, visibility: vis, collab: 0, pinned: 0, version: 1, created_at: now(), updated_at: now() };
    db.entries.push(x); save();
    emit(c.id, { kind: 'entry', id: x.id, action: 'created' });
    return ok({ entry: withOwner(x) }, 201);
  }],
  ['GET', /^\/api\/campaigns\/([^/]+)\/dice$/, ({ c, me, role, q }) => {
    const list = db.rolls.filter((r) => r.campaign_id === c.id && (r.user_id === me.id || r.visibility === 'group' || (r.visibility === 'gm' && role === 'gm')))
      .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, Math.min(Number(q.get('limit')) || 10, 50));
    return ok({ rolls: list.map((r) => ({ ...r, user: pubUser(db.users.find((u) => u.id === r.user_id)) })) });
  }],
  ['POST', /^\/api\/campaigns\/([^/]+)\/dice$/, ({ c, me, body }) => {
    const res = rollExpr(body?.expr);
    if (!res) return err(400, 'bad_expr', 'Expression de dés invalide.');
    const r = { id: uid('r_'), campaign_id: c.id, user_id: me.id, character_id: body.character_id || null, label: String(body.label || '').slice(0, 80), expr: res.expr, result: { total: res.total, detail: res.detail, nat: res.nat }, visibility: ['private', 'gm', 'group'].includes(body.visibility) ? body.visibility : 'group', created_at: now() };
    db.rolls.push(r); if (db.rolls.length > 200) db.rolls.shift(); save();
    return ok({ roll: { ...r, user: pubUser(me) } }, 201);
  }],
];

export const mock = {
  enabled: false,
  offline: false,
  latency: 60,
  /** Active le mode démo (appelé au démarrage si ?mock=1 ou ?mock=reset). */
  enable({ reset = false, latency } = {}) { this.enabled = true; if (latency != null) this.latency = latency; if (reset) this.reset(); load(); },
  reset() { db = seed(); save(); },
  db: () => load(),
  /** Simule une réponse HTTP. Lève TypeError comme fetch quand on est « hors ligne ». */
  async handle(method, url, body, headers = {}) {
    await new Promise((r) => setTimeout(r, this.latency * (0.6 + Math.random() * 0.8)));
    if (this.offline || navigator.onLine === false) throw new TypeError('Failed to fetch');
    load();
    const u = new URL(url, location.origin);
    const path = u.pathname;
    if (method !== 'GET' && headers['X-Grimoire'] !== '1') return err(403, 'csrf', 'En-tête X-Grimoire manquant.');
    const key = headers['Idempotency-Key'];
    if (key && db.idem[key]) return clone(db.idem[key]);
    for (const [m, re, fn] of ROUTES) {
      if (m !== method) continue;
      const mm = re.exec(path);
      if (!mm) continue;
      const me = db.users.find((x) => x.id === db.session) || null;
      const isPublic = path.startsWith('/api/auth/') || path.startsWith('/api/invites/');
      if (!me && !isPublic) return err(401, 'unauthorized', 'Connexion requise.');
      const ctx = { m: mm, me, body: clone(body), q: u.searchParams };
      if (path.startsWith('/api/campaigns/') && mm[1]) {
        const c = db.campaigns.find((x) => x.id === mm[1]);
        const ms = c && member(c.id, me.id);
        if (!c || !ms) return err(404, 'not_found', 'Campagne introuvable.');
        Object.assign(ctx, { c, ms, role: ms.role });
      }
      const res = fn(ctx);
      if (key && method !== 'GET' && res.status < 500) { db.idem[key] = res; const ks = Object.keys(db.idem); if (ks.length > 300) delete db.idem[ks[0]]; save(); }
      return res;
    }
    return err(404, 'not_found', 'Route inconnue (démo).');
  },
  subscribe(cid, fn) { if (!subs.has(cid)) subs.set(cid, new Set()); subs.get(cid).add(fn); return () => subs.get(cid)?.delete(fn); },
  /** Pousse un événement comme le ferait le serveur (utile aux tests). */
  emit(cid, evt) { emit(cid, evt); },
};

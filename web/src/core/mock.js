/* Faux serveur pour la démo et les tests (?mock=1 ; ?mock=reset repart des données d'origine).
   Suit le contrat de docs/API.md (formes des objets, listes { items, next }, erreurs { error: { code, message } })
   avec les données de scripts/dev-seed.mjs (comptes julien, noah, remy, sarah, visiteur ; mot de passe
   « grimoire-demo »). Utilise le vrai moteur de règles (shared/rules) pour les fiches et les dés.
   Vérifie l'en-tête X-Grimoire sur les écritures, applique les permissions de lecture et pousse des
   événements « SSE » simulés ({ kind, id, action }). Données persistées dans localStorage (gdg.mock.db). */
import { uid, clone, ls } from './util.js';
import { newSheet, apply as applyAction, hpState } from '../../../shared/rules/character.js';
import { roll } from '../../../shared/rules/dice.js';
import { excerptOf } from '../../../shared/excerpt.js';
import { parseView, sanitizeLayoutPrefs, LIMITS as LAY } from '../../../shared/layouts.js';

const DB_KEY = 'gdg.mock.db';
export const MOCK_PASSWORD = 'grimoire-demo';
const now = () => new Date().toISOString();
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const ID = () => uid('').slice(0, 12);

function seed() {
  const U = (id, username, displayName, o = {}) => ({ id, username, displayName, email: null, isAdmin: false, lang: 'fr', prefs: {}, createdAt: ago(60 * 24 * 40), ...o });
  const users = [
    U('u_julien0000', 'julien', 'Julien', { isAdmin: true }),
    U('u_noah000000', 'noah', 'Noah', { lang: 'en' }),
    U('u_remy000000', 'remy', 'Rémy'),
    U('u_sarah00000', 'sarah', 'Sarah', { lang: 'en' }),
    U('u_visiteur00', 'visiteur', 'Visiteur'),
  ];
  const [julien, noah, remy, sarah, visiteur] = users.map((u) => u.id);
  const campaigns = [
    { id: 'c_mages00000', name: 'Mages de Toulouse', settings: { lang: 'en', tithe: 0.1, guildName: 'HAAG', format: 'west-marches' }, createdAt: ago(60 * 24 * 30) },
    { id: 'c_suif000000', name: 'Les caves de Château-Suif', settings: { format: 'one-shot' }, createdAt: ago(60 * 24 * 3) },
  ];
  const M = (campaignId, userId, role) => ({ campaignId, userId, role, joinedAt: ago(60 * 24 * 20), lastSeenAt: ago(30), prefs: {} });
  const memberships = [
    M('c_mages00000', julien, 'player'), M('c_mages00000', noah, 'gm'), M('c_mages00000', remy, 'player'), M('c_mages00000', sarah, 'player'), M('c_mages00000', visiteur, 'guest'),
    M('c_suif000000', noah, 'gm'), M('c_suif000000', julien, 'player'),
  ];
  const C = (id, ownerId, name, theme, shareGroup, opts) => ({ id, campaignId: 'c_mages00000', ownerId, name, status: 'active', theme, shareGroup, shareGm: 'full', version: 1, updatedAt: ago(300), sheet: newSheet({ name, ...opts }) });
  const characters = [
    C('ch_tobin0000', julien, 'Tobin « Lefty » Sinistrel', 'tobin', 'status', { class: 'rogue', subclass: 'thief', level: 4, species: 'halfling', hp: 35, ac: 16, abilities: { str: 8, dex: 18, con: 12, int: 13, wis: 12, cha: 14 } }),
    C('ch_massbaf00', remy, 'Mass Baf’', 'mass-baf', 'full', { class: 'monk', subclass: 'warrior-of-the-open-hand', level: 4, species: 'orc', hp: 31, ac: 15 }),
    C('ch_saz000000', sarah, 'Saz', 'saz', 'status', { class: 'druid', subclass: 'circle-of-the-land', level: 4, species: 'dwarf', hp: 33, ac: 16 }),
  ];
  characters[1].sheet.hp.current = 24;
  const E = (id, ownerId, type, title, body, visibility, data = {}, minAgo = 600, extra = {}) => ({ id, campaignId: 'c_mages00000', ownerId, type, title, body, data, visibility, collab: visibility === 'group' && ['npc', 'place', 'quest', 'rumor', 'clue'].includes(type), parentId: null, sessionId: null, characterId: null, pinned: false, version: 1, createdAt: ago(minAgo), updatedAt: ago(minAgo), revealedAt: null, deletedAt: null, ...extra });
  const entries = [
    E('e_quest00001', noah, 'quest', 'Mystère de Vermeillon', 'Des garçons ont disparu près de la taverne de Maerin.', 'group', { status: 'active', summary: 'Garçons disparus · taverne de Maerin' }, 60 * 24 * 12),
    E('e_quest00002', noah, 'quest', 'Escorte vers Maerin', 'Contrat permanent avec le chef de caravane.', 'group', { status: 'open', summary: 'Contrat permanent · chef de caravane' }, 60 * 24 * 9),
    E('e_quest00003', remy, 'quest', 'Le métal de Vermeillon', 'Rumeur entendue à Nashkel : 2 000 po pour le métal.', 'group', { status: 'open', summary: 'Rumeur : 2 000 po à Nashkel', tags: ['indice'] }, 300),
    E('e_quest00004', noah, 'quest', 'La cave inondée', 'Résolue à la session 1.', 'group', { status: 'done', summary: 'Résolue · session 1' }, 60 * 24 * 20),
    E('e_quest00005', julien, 'quest', 'Une botte gauche en peau de basilic', 'Objectif personnel de Tobin.', 'private', { status: 'personal', summary: 'Objectif personnel' }, 60 * 24 * 6),
    E('e_npc0000001', remy, 'npc', 'Lionel Windwalker', 'Moine, chef de la Storm Fist Heroes Guild, basée à Port-Brume. Distribue les contrats.', 'group', { attitude: 'amical', tags: ['guilde'], place: 'Port-Brume' }, 900),
    E('e_rumor00001', remy, 'rumor', 'Bluegon serait un dragon bleu', 'Écailleux, bleu, riche… on se comprend.', 'group', { status: 'open' }, 700),
    E('e_note000001', julien, 'note', 'Bluegon', 'Bluegon, « écailleux et bleu », paierait 2 000 po le métal de Vermeillon.', 'group', {}, 240),
    E('e_note000002', julien, 'note', 'Ma part', '4 lingots de platine à 200 po : ma part, avant la dîme de la HAAG ?', 'private', {}, 120),
    E('e_note000003', julien, 'note', 'Lionel', 'Si la guilde finance la caravane de Maerin, Lionel connaît peut-être Bluegon. À demander à Noah.', 'gm', {}, 60),
    E('e_note000004', noah, 'note', 'Préparation : la plage', 'Rencontre avec des crabes géants, la marée monte au bout de 3 rounds.', 'private', {}, 30),
  ];
  const rolls = [
    { id: 'r_0000000001', campaignId: 'c_mages00000', userId: julien, characterId: 'ch_tobin0000', label: 'Discrétion', expr: '1d20+8', visibility: 'group', result: { expr: '1d20+8', total: 23, nat: 15, crit: false, fumble: false, detail: 'd20(15) + 8' }, createdAt: ago(45) },
    { id: 'r_0000000002', campaignId: 'c_mages00000', userId: remy, characterId: 'ch_massbaf00', label: 'Coup de poing', expr: '1d20+5', visibility: 'group', result: { expr: '1d20+5', total: 25, nat: 20, crit: true, fumble: false, detail: 'd20(20) + 5' }, createdAt: ago(40) },
  ];
  const invites = [{ token: 'demo-invite', campaignId: 'c_mages00000', role: 'player', expiresAt: new Date(Date.now() + 7 * 864e5).toISOString(), usedBy: null }];
  return { v: 2, users, campaigns, memberships, characters, entries, rolls, invites, session: null, idem: {} };
}

let db = null;
function load() { if (!db) { db = ls.get(DB_KEY, null); if (!db || db.v !== 2) { db = seed(); save(); } } return db; }
const save = () => ls.set(DB_KEY, db);
const subs = new Map();
let reqLang = 'fr';
/** Message d'erreur dans la langue de l'utilisateur (comme le vrai serveur). */
const L = (fr, en) => (reqLang === 'en' ? en : fr);

const ok = (body, status = 200) => ({ status, body: clone(body) });
const err = (status, code, message, extra = {}) => ({ status, body: { error: { code, message, ...extra } } });
const pub = (u) => u && { id: u.id, username: u.username, displayName: u.displayName, email: u.email, isAdmin: !!u.isAdmin, lang: u.lang, prefs: u.prefs || {}, createdAt: u.createdAt };
const userById = (id) => db.users.find((u) => u.id === id);
const nameOf = (id) => userById(id)?.displayName || '?';
const membership = (cid, userId) => db.memberships.find((x) => x.campaignId === cid && x.userId === userId);
const campaignsOf = (me) => db.memberships.filter((x) => x.userId === me.id).map((ms) => {
  const c = db.campaigns.find((x) => x.id === ms.campaignId);
  return { id: c.id, name: c.name, role: ms.role, members: db.memberships.filter((x) => x.campaignId === c.id).length, settings: c.settings, createdAt: c.createdAt };
});
const members = (cid) => db.memberships.filter((x) => x.campaignId === cid).map((ms) => { const u = userById(ms.userId); return { id: u.id, username: u.username, displayName: u.displayName, role: ms.role, joinedAt: ms.joinedAt, lastSeenAt: ms.lastSeenAt }; });

function canRead(e, a) {
  if (e.deletedAt) return e.ownerId === a.me.id;
  if (e.ownerId === a.me.id || e.visibility === 'group') return true;
  if (e.visibility === 'gm') return a.role === 'gm';
  if (e.visibility === 'custom') return (e.acl || []).includes(a.me.id);
  return false;
}
const canWrite = (e, a) => a.role !== 'guest' && (e.ownerId === a.me.id || (e.visibility === 'group' && (e.collab || a.role === 'gm')));
function presentEntry(e, a, full = true) {
  const out = { ...e, ownerName: nameOf(e.ownerId), canWrite: canWrite(e, a), mine: e.ownerId === a.me.id };
  delete out.body; delete out.acl;
  if (full) out.body = e.body; else out.excerpt = excerptOf(e.body);
  if (e.visibility === 'custom' && e.ownerId === a.me.id) out.acl = e.acl || [];
  return out;
}
function presentChar(c, a) {
  const level = c.ownerId === a.me.id ? 'owner' : a.role === 'gm' ? c.shareGm : c.shareGroup;
  const base = { id: c.id, campaignId: c.campaignId, ownerId: c.ownerId, ownerName: nameOf(c.ownerId), name: c.name, status: c.status, theme: c.theme, portrait: c.sheet.portrait || null, updatedAt: c.updatedAt, mine: c.ownerId === a.me.id, access: level };
  if (level === 'name') return base;
  const s = c.sheet;
  const sum = { ...base, species: s.species || null, classes: (s.classes || []).map((x) => ({ id: x.id, level: x.level, subclass: x.subclass || null })), level: s.level, hpState: c.status === 'dead' ? 'dead' : hpState(s), conditions: (s.conditions || []).map((x) => x.name || x.id) };
  if (level === 'status') return sum;
  return { ...sum, sheet: clone(s), version: c.version, shareGroup: c.shareGroup, shareGm: c.shareGm };
}
function emit(cid, evt) { for (const fn of subs.get(cid) || []) setTimeout(() => fn(evt), 25); }

/** Routes du faux serveur : [méthode, motif, gestionnaire(ctx)]. ctx : { m, me, body, q, c, ms, role, a } */
const ROUTES = [
  ['POST', /^\/api\/auth\/login$/, ({ body }) => {
    const u = db.users.find((x) => x.username === String(body?.username || '').trim().toLowerCase());
    if (!u || body?.password !== (u.password || MOCK_PASSWORD)) return err(401, 'unauthorized', L('Identifiant ou mot de passe incorrect.', 'Wrong username or password.'));
    db.session = u.id; save();
    return ok({ user: pub(u) });
  }],
  ['POST', /^\/api\/auth\/logout$/, () => { db.session = null; save(); return ok({ ok: true }); }],
  ['GET', /^\/api\/invites\/([^/]+)$/, ({ m }) => {
    const i = db.invites.find((x) => x.token === m[1]);
    if (!i || i.usedBy || Date.parse(i.expiresAt) < Date.now()) return err(404, 'not_found', L('Invitation invalide ou expirée.', 'Invalid or expired invitation.'));
    return ok({ campaignName: db.campaigns.find((c) => c.id === i.campaignId)?.name || null, role: i.role });
  }],
  ['POST', /^\/api\/invites\/([^/]+)\/accept$/, ({ m, body, me }) => {
    const i = db.invites.find((x) => x.token === m[1]);
    if (!i || i.usedBy || Date.parse(i.expiresAt) < Date.now()) return err(404, 'not_found', L('Invitation invalide ou expirée.', 'Invalid or expired invitation.'));
    let u = me;
    if (!u) {
      const username = String(body?.username || '').trim().toLowerCase();
      if (!/^[a-z0-9._-]{3,32}$/.test(username)) return err(400, 'bad_request', L('Identifiant : 3 à 32 caractères (lettres, chiffres, . _ -).', 'Username: 3 to 32 characters (letters, digits, . _ -).'));
      if (String(body?.password || '').length < 8) return err(400, 'bad_request', L('Mot de passe : 8 caractères au moins.', 'Password: at least 8 characters.'));
      if (db.users.some((x) => x.username === username)) return err(409, 'conflict', L('Cet identifiant est déjà pris.', 'This username is already taken.'));
      u = { id: ID(), username, displayName: String(body.displayName || username).trim().slice(0, 60) || username, email: null, isAdmin: false, lang: body.lang === 'en' ? 'en' : 'fr', prefs: {}, createdAt: now(), password: body.password };
      db.users.push(u);
    }
    if (!membership(i.campaignId, u.id)) db.memberships.push({ campaignId: i.campaignId, userId: u.id, role: i.role, joinedAt: now(), lastSeenAt: now(), prefs: {} });
    i.usedBy = u.id; db.session = u.id; save();
    emit(i.campaignId, { kind: 'member', id: u.id, action: 'created' });
    return ok({ user: pub(u), campaignId: i.campaignId }, 201);
  }],
  ['GET', /^\/api\/me$/, ({ me }) => ok({ user: pub(me), campaigns: campaignsOf(me), features: { mcp: true, ai: 'byok', push: false, vapidPublicKey: null, srd: true, baseUrl: location.origin, version: 'demo' } })],
  ['PATCH', /^\/api\/me$/, ({ me, body }) => {
    if (body.displayName !== undefined) { const v = String(body.displayName).trim(); if (!v || v.length > 60) return err(400, 'bad_request', L('Nom affiché : 1 à 60 caractères.', 'Display name: 1 to 60 characters.')); me.displayName = v; }
    if (body.lang) me.lang = body.lang === 'en' ? 'en' : 'fr';
    if (body.prefs && typeof body.prefs === 'object') me.prefs = { ...me.prefs, ...body.prefs };
    save(); return ok({ user: pub(me) });
  }],
  ['GET', /^\/api\/campaigns$/, ({ me }) => ok({ items: campaignsOf(me) })],
  // 4.0.2 (accueil-campagnes) : résumé de l'accueil des campagnes (comme services/hall.js, avec les droits du compte)
  ['GET', /^\/api\/me\/hall$/, ({ me }) => ok({ at: now(), items: campaignsOf(me).map((c) => {
    const a = { me, role: c.role };
    const persos = db.characters.filter((x) => x.campaignId === c.id && x.ownerId === me.id && x.status === 'active').slice(0, 3).map((x) => {
      const p = presentChar(x, a);
      return { id: p.id, campaignId: p.campaignId, ownerId: p.ownerId, name: p.name, portrait: p.portrait, classes: p.classes, level: p.level };
    });
    const autres = db.memberships.filter((x) => x.campaignId === c.id && x.userId !== me.id);
    const membres = autres.slice(0, 6).map((ms) => {
      const ch = db.characters.find((x) => x.campaignId === c.id && x.ownerId === ms.userId && x.status === 'active');
      return { id: ms.userId, name: nameOf(ms.userId), role: ms.role, perso: ch ? { id: ch.id, campaignId: c.id, ownerId: ch.ownerId, name: ch.name, portrait: ch.sheet.portrait || null } : null };
    });
    const lues = db.entries.filter((e) => e.campaignId === c.id && canRead(e, a) && !e.deletedAt).map((e) => e.updatedAt).sort();
    return { id: c.id, today: now().slice(0, 10), couverture: { image: null, carte: null }, persos, membres, membresTotal: autres.length, enCours: null, prochaine: null, sondage: null, activite: lues[lues.length - 1] || null };
  }) })],
  ['GET', /^\/api\/campaigns\/([^/]+)$/, ({ c, ms }) => ok({ id: c.id, name: c.name, settings: c.settings, createdAt: c.createdAt, role: ms.role, prefs: ms.prefs || {}, members: members(c.id) })],
  ['GET', /^\/api\/campaigns\/([^/]+)\/members$/, ({ c }) => ok({ items: members(c.id) })],
  ['GET', /^\/api\/campaigns\/([^/]+)\/prefs$/, ({ ms }) => ok(ms.prefs || {})],
  ['PATCH', /^\/api\/campaigns\/([^/]+)\/prefs$/, ({ ms, body }) => { ms.prefs = { ...(ms.prefs || {}), ...sanitizeLayoutPrefs(body || {}) }; save(); return ok(ms.prefs); }],
  // demander un jet (2.3) : la démo n'a pas de demande en cours (le bandeau des joueurs reste vide)
  ['GET', /^\/api\/campaigns\/([^/]+)\/roll-requests$/, () => ok({ items: [] })],
  // sondage éclair (2.8, J8) et QR code d'invitation sur l'écran de table (2.8, A11)
  ['GET', /^\/api\/campaigns\/([^/]+)\/polls\/current$/, () => ok({ poll: null, sessionId: null, now: new Date().toISOString() })],
  ['GET', /^\/api\/campaigns\/([^/]+)\/display\/invite$/, () => ok({ shown: false })],
  // vues personnalisées (2.2) : vues proposées par le MJ et vérification d'un import (comme services/layouts.js)
  ['GET', /^\/api\/campaigns\/([^/]+)\/layouts\/templates$/, ({ c, role }) => ok({ items: (c.layoutTemplates || []).filter((x) => role === 'gm' || x.surface === 'dashboard') })],
  ['POST', /^\/api\/campaigns\/([^/]+)\/layouts\/templates$/, ({ c, role, me, body }) => {
    if (role !== 'gm') return err(403, 'forbidden', L('Seul le MJ propose une vue au groupe.', 'Only the GM can suggest a view to the group.'));
    const r = parseView(body?.view, { surface: body?.surface || 'dashboard' });
    if (r.error) return err(400, 'bad_view', L('Ce fichier n’est pas une vue du Grimoire.', 'This file is not a Grimoire view.'));
    c.layoutTemplates = c.layoutTemplates || [];
    if (c.layoutTemplates.length >= LAY.templates) return err(400, 'too_many', L(`Vues proposées : ${LAY.templates} au plus, retire-en une d’abord.`, `Suggested views: at most ${LAY.templates}; remove one first.`));
    const t = { id: ID(), surface: r.view.surface, name: String(body.name || r.view.name || '').slice(0, LAY.name), note: String(body.note || '').slice(0, 200), view: { layout: r.view.layout, cols: r.view.cols, widgets: r.view.widgets }, by: me.id, byName: me.displayName, at: now() };
    c.layoutTemplates.push(t); save(); emit(c.id, { kind: 'campaign', id: c.id, action: 'updated' });
    return ok(t, 201);
  }],
  ['DELETE', /^\/api\/campaigns\/([^/]+)\/layouts\/templates\/([^/]+)$/, ({ c, role, m }) => {
    if (role !== 'gm') return err(403, 'forbidden', L('Seul le MJ propose une vue au groupe.', 'Only the GM can suggest a view to the group.'));
    c.layoutTemplates = (c.layoutTemplates || []).filter((x) => x.id !== m[2]); save(); emit(c.id, { kind: 'campaign', id: c.id, action: 'updated' });
    return ok({ ok: true });
  }],
  ['POST', /^\/api\/campaigns\/([^/]+)\/layouts\/import$/, ({ body }) => {
    const r = parseView(body?.json ?? body?.view, { surface: body?.surface || 'dashboard' });
    return r.error ? err(400, 'bad_view', L('Ce fichier n’est pas une vue du Grimoire.', 'This file is not a Grimoire view.')) : ok({ view: r.view });
  }],
  ['PUT', /^\/api\/campaigns\/([^/]+)\/prefs$/, ({ ms, body }) => { ms.prefs = body && typeof body === 'object' ? body : {}; save(); return ok(ms.prefs); }],
  ['GET', /^\/api\/campaigns\/([^/]+)\/characters$/, ({ c, a, q }) => {
    let list = db.characters.filter((x) => x.campaignId === c.id);
    if (q.get('owner') === 'me') list = list.filter((x) => x.ownerId === a.me.id);
    if (q.get('status')) list = list.filter((x) => x.status === q.get('status'));
    return ok({ items: list.sort((x, y) => x.name.localeCompare(y.name)).map((x) => presentChar(x, a)) });
  }],
  ['GET', /^\/api\/campaigns\/([^/]+)\/characters\/([^/]+)$/, ({ c, m, a }) => {
    const x = db.characters.find((y) => y.campaignId === c.id && y.id === m[2]);
    return x ? ok(presentChar(x, a)) : err(404, 'not_found', L('Personnage introuvable.', 'Character not found.'));
  }],
  ['POST', /^\/api\/campaigns\/([^/]+)\/characters\/([^/]+)\/actions$/, ({ c, m, a, body }) => {
    const x = db.characters.find((y) => y.campaignId === c.id && y.id === m[2]);
    if (!x) return err(404, 'not_found', L('Personnage introuvable.', 'Character not found.'));
    if (x.ownerId !== a.me.id) return err(403, 'forbidden', L('Seul le joueur de ce personnage peut le modifier.', 'Only this character’s player can change it.'));
    let r;
    try { r = applyAction(x.sheet, String(body?.action || ''), body?.args || {}, { lang: reqLang }); } catch (e) { return err(400, e.code || 'bad_request', e.message); }
    x.history = [...(x.history || []).slice(-19), clone(x.sheet)];
    x.sheet = r.sheet; x.version++; x.updatedAt = now(); save();
    emit(c.id, { kind: 'character', id: x.id, action: 'updated' });
    return ok({ character: presentChar(x, a), q: r.q, d: r.d, msgs: r.msgs || [] });
  }],
  ['POST', /^\/api\/campaigns\/([^/]+)\/characters\/([^/]+)\/undo$/, ({ c, m, a }) => {
    const x = db.characters.find((y) => y.campaignId === c.id && y.id === m[2]);
    if (!x) return err(404, 'not_found', L('Personnage introuvable.', 'Character not found.'));
    if (x.ownerId !== a.me.id) return err(403, 'forbidden', L('Seul le joueur de ce personnage peut le modifier.', 'Only this character’s player can change it.'));
    if (!x.history?.length) return err(409, 'conflict', L('Rien à annuler.', 'Nothing to undo.'));
    x.sheet = x.history.pop(); x.version++; x.updatedAt = now(); save();
    emit(c.id, { kind: 'character', id: x.id, action: 'updated' });
    return ok({ character: presentChar(x, a) });
  }],
  ['GET', /^\/api\/campaigns\/([^/]+)\/entries$/, ({ c, a, q }) => {
    let list = db.entries.filter((x) => x.campaignId === c.id && canRead(x, a) && (q.get('trash') === '1' ? x.deletedAt : !x.deletedAt));
    if (q.get('type')) { const types = q.get('type').split(','); list = list.filter((x) => types.includes(x.type)); }
    if (q.get('owner')) { const o = q.get('owner') === 'me' ? a.me.id : q.get('owner'); list = list.filter((x) => x.ownerId === o); }
    if (q.get('status')) { const st = q.get('status').split(','); list = list.filter((x) => st.includes(x.data?.status)); }
    if (q.get('visibility')) list = list.filter((x) => x.visibility === q.get('visibility'));
    if (q.get('pinned') === '1') list = list.filter((x) => x.pinned);
    if (q.get('q')) { const s = q.get('q').toLowerCase(); list = list.filter((x) => `${x.title} ${x.body}`.toLowerCase().includes(s)); }
    const sort = q.get('sort') || 'updated';
    list.sort((x, y) => (sort === 'title' ? x.title.localeCompare(y.title) : sort === 'created' ? y.createdAt.localeCompare(x.createdAt) : y.updatedAt.localeCompare(x.updatedAt)));
    const limit = Math.min(Math.max(Number(q.get('limit')) || 50, 1), 500);
    const cur = q.get('cursor');
    if (cur && sort === 'updated') list = list.filter((x) => x.updatedAt < cur);
    const page = list.slice(0, limit);
    return ok({ items: page.map((x) => presentEntry(x, a, q.get('full') === '1')), next: list.length > limit && sort !== 'title' ? page.at(-1).updatedAt : null });
  }],
  ['GET', /^\/api\/campaigns\/([^/]+)\/entries\/([^/]+)$/, ({ c, m, a }) => {
    const x = db.entries.find((y) => y.campaignId === c.id && y.id === m[2]);
    return x && canRead(x, a) ? ok({ ...presentEntry(x, a, true), links: [], backlinks: [], children: [], comments: [], votes: { up: 0, down: 0, mine: 0 }, revisionCount: 0 }) : err(404, 'not_found', L('Entrée introuvable.', 'Entry not found.'));
  }],
  ['POST', /^\/api\/campaigns\/([^/]+)\/entries$/, ({ c, a, body }) => {
    if (a.role === 'guest') return err(403, 'forbidden', L('Les invités ne peuvent pas écrire.', 'Guests cannot write.'));
    const vis = ['private', 'gm', 'group', 'custom'].includes(body?.visibility) ? body.visibility : 'private';
    if (!body?.type) return err(400, 'bad_request', L('Type manquant.', 'Missing type.'));
    const title = String(body.title || '').trim().slice(0, 200);
    if (!title) return err(400, 'bad_request', L('Titre obligatoire.', 'Title is required.'));
    const t = now();
    const x = { id: ID(), campaignId: c.id, ownerId: a.me.id, type: String(body.type), title, body: String(body.body || '').slice(0, 200000), data: body.data || {}, visibility: vis, collab: !!body.collab, parentId: body.parentId || null, sessionId: body.sessionId || null, characterId: body.characterId || null, pinned: !!body.pinned, version: 1, createdAt: t, updatedAt: t, revealedAt: null, deletedAt: null, acl: vis === 'custom' ? body.acl || [] : undefined };
    db.entries.push(x); save();
    emit(c.id, { kind: 'entry', id: x.id, action: 'created', type: x.type });
    return ok(presentEntry(x, a, true), 201);
  }],
  ['GET', /^\/api\/campaigns\/([^/]+)\/dice$/, ({ c, a, q }) => {
    const mine = q.get('mine') === '1';
    const list = db.rolls.filter((r) => r.campaignId === c.id && (r.userId === a.me.id || (!mine && (r.visibility === 'group' || (r.visibility === 'gm' && a.role === 'gm')))))
      .sort((x, y) => y.createdAt.localeCompare(x.createdAt)).slice(0, Math.min(Number(q.get('limit')) || 30, 200));
    return ok({ items: list.map((r) => ({ id: r.id, userId: r.userId, userName: nameOf(r.userId), characterId: r.characterId, label: r.label, expr: r.expr, visibility: r.visibility, result: r.result, createdAt: r.createdAt })) });
  }],
  ['POST', /^\/api\/campaigns\/([^/]+)\/dice$/, ({ c, a, body }) => {
    let result;
    try { result = roll(String(body?.expr || ''), { adv: !!body?.adv, dis: !!body?.dis, label: body?.label || '' }); } catch (e) { return err(400, 'dice', e.message || L('Expression de dés invalide.', 'Invalid dice expression.')); }
    const vis = ['private', 'gm', 'group'].includes(body?.visibility) ? body.visibility : 'private';
    result.seed = 1 + Math.floor(Math.random() * 0x7ffffffe); // graine des dés 3D (3.0, VP4), comme le vrai serveur
    const r = { id: ID(), campaignId: c.id, userId: a.me.id, characterId: body?.characterId || null, label: String(body?.label || '').slice(0, 120), expr: String(body.expr), visibility: vis, result, createdAt: now() };
    db.rolls.push(r); if (db.rolls.length > 300) db.rolls.shift(); save();
    if (vis !== 'private') emit(c.id, { kind: 'dice', id: r.id, action: 'created' });
    return ok({ id: r.id, expr: r.expr, label: r.label, visibility: vis, result, userId: a.me.id, createdAt: r.createdAt }, 201);
  }],
];

export const mock = {
  enabled: false,
  offline: false,
  latency: 60,
  password: MOCK_PASSWORD,
  /** Active le mode démo (au démarrage si ?mock=1 ou ?mock=reset). */
  enable({ reset = false, latency } = {}) { this.enabled = true; if (latency != null) this.latency = latency; if (reset) this.reset(); else load(); },
  reset() { db = seed(); save(); },
  db: () => load(),
  /** Simule une réponse HTTP { status, body }. Lève TypeError, comme fetch, quand on est « hors ligne ». */
  async handle(method, url, body, headers = {}) {
    await new Promise((r) => setTimeout(r, this.latency * (0.6 + Math.random() * 0.8)));
    if (this.offline || navigator.onLine === false) throw new TypeError('Failed to fetch');
    load();
    const u = new URL(url, location.origin);
    const path = u.pathname;
    if (method !== 'GET' && headers['X-Grimoire'] !== '1') return err(403, 'csrf', 'En-tête X-Grimoire manquant / Missing X-Grimoire header.');
    const key = headers['Idempotency-Key'];
    const me = userById(db.session) || null;
    reqLang = me?.lang || (body && body.lang) || document.documentElement.lang || 'fr';
    const idemKey = key && me ? `${me.id}:${key}` : null;
    if (idemKey && db.idem[idemKey]) return clone(db.idem[idemKey]);
    for (const [m, re, fn] of ROUTES) {
      if (m !== method) continue;
      const mm = re.exec(path);
      if (!mm) continue;
      const isPublic = path.startsWith('/api/auth/') || path.startsWith('/api/invites/');
      if (!me && !isPublic) return err(401, 'unauthorized', L('Connexion requise.', 'Please sign in.'));
      const ctx = { m: mm, me, body: clone(body), q: u.searchParams };
      if (path.startsWith('/api/campaigns/') && mm[1]) {
        const c = db.campaigns.find((x) => x.id === mm[1]);
        const ms = c && membership(c.id, me.id);
        if (!c || !ms) return err(404, 'not_found', L('Campagne introuvable.', 'Campaign not found.'));
        ms.lastSeenAt = now();
        Object.assign(ctx, { c, ms, role: ms.role, a: { me, role: ms.role } });
      }
      const res = fn(ctx);
      if (idemKey && method !== 'GET' && res.status < 500) { db.idem[idemKey] = res; const ks = Object.keys(db.idem); if (ks.length > 300) delete db.idem[ks[0]]; save(); }
      return res;
    }
    return err(404, 'not_found', L('Route inconnue (démo).', 'Unknown route (demo).'));
  },
  subscribe(cid, fn) { if (!subs.has(cid)) subs.set(cid, new Set()); subs.get(cid).add(fn); return () => subs.get(cid)?.delete(fn); },
  /** Pousse un événement comme le ferait le serveur (utile aux tests). */
  emit(cid, evt) { emit(cid, evt); },
};

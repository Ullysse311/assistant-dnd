// Personnages : fiches, actions de jeu appliquées côté serveur avec le moteur partagé, annulation, partage
import { randomInt } from '../lib/hasard.js'; // 2.13 (QA8) : rejouable avec GRIMOIRE_TEST_GRAINE
import { newId, now } from '../lib/ids.js';
import { AppError, bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { str, oneOf, obj } from '../lib/validate.js';
import { parseJson, prep, toJson } from '../db/index.js';
import { assertCanCreate, characterLevelFor } from '../lib/perms.js';
import { logActivity } from './activity.js';
import { assertSafe } from '../lib/safekeys.js';
import { stripGmMarks, keepGmMarks, playerXpArgs, restoreKeepingGm } from './gmmarks.js';
import { prepareAdd, gmMayAct, summaries as creatureSummaries } from './creatures.js';
import { undoCreatures } from '../../shared/creatures.js';
import { assertModule } from '../lib/modules.js';
import * as classic from './classic.js'; // 2.10 (T4) : fiches des versions de 2014
import * as maisonFiche from './maison-fiche.js'; // 4.0 (atelier-import) : sous-classes maison de la campagne sur la fiche
import { fichePrete, monterFiche } from '../schemas/index.js';
import * as journal from './journal-fiche.js'; // 3.1 (lot 5, BK4) : journal d'événements de la fiche
import { garderInconnus } from './objets-inconnus.js'; // 3.1 (JO11) : un geste du MJ sur un objet inconnu ne s'annule pas
import { lookAGarder } from '../../shared/portrait.js'; // 3.1 (VP3) : recadrage et gravure d'une photo de portrait
import { lireVitrine } from '../../shared/prestige.js';
import { pretireOf, isFree as pretireLibre, keepPretire, playedBy } from '../../shared/pretires.js'; // 3.2 (JO8) : prétirés

let rules = null;
/** Moteur de règles partagé (chargé à la demande). */
export async function loadRules() {
  if (!rules) rules = await import('../../shared/rules/index.js');
  return rules;
}
export function rulesSync() { return rules; }

const HP_WORD = { unhurt: 'unhurt', hurt: 'hurt', bloodied: 'bloodied', down: 'down', dead: 'dead' };
export function hpState(sheet, status) {
  if (status === 'dead') return HP_WORD.dead;
  if (rules?.hpState) { try { return rules.hpState(sheet); } catch { /* repli */ } }
  const hp = sheet?.hp || {};
  const cur = Number(hp.current ?? 0), max = Number(hp.max ?? 0);
  if (!max) return null;
  if (cur <= 0) return HP_WORD.down;
  if (cur <= max / 2) return HP_WORD.bloodied;
  if (cur < max) return HP_WORD.hurt;
  return HP_WORD.unhurt;
}
function classSummary(sheet) {
  const cl = Array.isArray(sheet?.classes) ? sheet.classes : [];
  // 2.10 (T4) : classe d'une version de 2014 (« srd51/wizard ») : noms lus dans l'instantané de la fiche, pour qui ne voit que l'état
  const def = (id) => (sheet?.rules?.classes && typeof id === 'string' && id.includes('/') ? sheet.rules.classes[id] : null);
  return cl.map((c) => ({ id: c.id, level: c.level, subclass: c.subclass || null, ...(def(c.id) ? { en: def(c.id).en, fr: def(c.id).fr || def(c.id).en, ruleset: sheet.rules.ruleset } : {}) }));
}

/**
 * Vue d'un personnage selon ce que son joueur partage avec l'acteur.
 * @param {import('../lib/types.js').Actor} actor
 * @param {any} row
 * @returns {Record<string, any>}
 */
export function project(actor, row) {
  let level = characterLevelFor(actor, row);
  const sheet = monterFiche(parseJson(row.sheet)); // BK3 : fiche sans version (PV en un seul nombre) mise à niveau à la lecture
  // 4.0 (table-joueurs) : un personnage hors Grimoire est tenu par toute la table : fiche entière pour tout membre
  const hors = sheet.hors && typeof sheet.hors === 'object' ? sheet.hors : null;
  if (hors && level !== 'owner') level = 'full';
  // 3.2 (JO8) : un prétiré se montre en résumé à qui n'est ni MJ ni celui qui le joue (de quoi le choisir, rien de plus) ;
  // un invité ne voit donc en entier que le prétiré qu'il a pris
  const pre = pretireOf(sheet);
  if (pre && level !== 'owner' && !actor.isGm) level = 'status';
  const free = pre ? pretireLibre(row.owner_id, pre) : false;
  const pregen = pre ? { free, pitch: String(pre.pitch || ''), gmId: pre.gm, since: free ? null : pre.since || null, ...(actor.isGm || row.owner_id === actor.userId ? { played: playedBy(pre) } : {}) } : null;
  const base = { id: row.id, campaignId: row.campaign_id, ownerId: row.owner_id, ownerName: row.owner_name, name: row.name, status: row.status, theme: row.theme, portrait: sheet.portrait || null, portraitLook: sheet.portrait ? lookAGarder(sheet.portraitLook) : null, updatedAt: row.updated_at, mine: row.owner_id === actor.userId && !hors, access: level, ...(pregen ? { pregen } : {}),
    ...(hors ? { hors: { joueur: String(sheet.player || ''), classe: String(hors.classe || ''), par: hors.par || null, parNom: String(hors.parNom || ''), modifiePar: String(hors.modifiePar || ''), modifieLe: hors.modifieLe || null, at: hors.at || null, notes: String(sheet.notes || '') }, canEdit: horsModifiable(actor, row) } : {}) };
  if (level === 'name') return base;
  /** @type {Record<string, any>} */
  const summary = { ...base, species: sheet.species || null, classes: classSummary(sheet), level: sheet.level ?? classSummary(sheet).reduce((a, c) => a + (Number(c.level) || 0), 0), hpState: hpState(sheet, row.status), conditions: (sheet.conditions || []).map((c) => c.name || c.id), conditionIds: (sheet.conditions || []).map((c) => c.id || null) };
  // 3.1 (VP39) : vitrine (cadre, aura, titre gagnés), montrée à qui voit au moins l'état de la fiche
  const vitrine = lireVitrine(sheet.vitrine);
  if (vitrine) summary.vitrine = vitrine;
  // 2.5 (J3) : créatures du personnage, en résumé (nom, santé en mot, états) pour qui ne voit que l'état de la fiche
  if (level === 'status' && Array.isArray(sheet.creatures) && sheet.creatures.length) summary.creatures = creatureSummaries(sheet, actor.user?.lang === 'en' ? 'en' : 'fr');
  if (level === 'status') return summary;
  return { ...summary, sheet, version: row.version, shareGroup: row.share_group, shareGm: row.share_gm };
}
/**
 * Ce qu'un acteur voit du portrait d'un personnage de sa campagne (3.1, VP3 : écran de table) : la projection selon le
 * partage, réduite au portrait (espèce, classes et niveau seulement au-delà du « nom seul »). null si introuvable.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 */
export function portraitOf(ctx, actor, id) {
  const row = rowOf(ctx, id);
  if (!row || row.campaign_id !== actor.campaignId) return null;
  const v = project(actor, row);
  return { id: row.id, ownerId: row.owner_id, access: v.access, species: v.species ?? null, classes: v.classes || [], level: v.level ?? null, portrait: v.portrait, portraitLook: v.portraitLook };
}
function rowOf(ctx, id) {
  return prep(ctx.db, 'SELECT c.*, u.display_name AS owner_name FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.id = ?').get(id);
}
function mustRead(actor, row) { if (!row || row.campaign_id !== actor.campaignId) throw notFound('Personnage introuvable.'); }
function mustOwn(actor, row) { mustRead(actor, row); if (row.owner_id !== actor.userId && !horsModifiable(actor, row)) throw forbidden('Seul le joueur de ce personnage peut le modifier.'); }
/**
 * 4.0 (table-joueurs) : personnage « hors Grimoire » (joueur sans compte, `sheet.hors`) : tenu par toute la table, donc
 * modifiable par tout membre joueur ou MJ (jamais un invité ni l'écran de table) ; chaque geste garde son auteur
 * (révisions et journal de la fiche).
 */
export const estHors = (row) => !!row && !!parseJson(row.sheet)?.hors;
export function horsModifiable(actor, row) {
  if (!actor || actor.display || actor.readOnly || !(actor.role === 'player' || actor.role === 'gm')) return false;
  return !!row && row.campaign_id === actor.campaignId && estHors(row);
}

/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ owner?: string, status?: string, avecHors?: boolean }} [options] avecHors : garder les personnages hors Grimoire avec `owner`
 */
export function list(ctx, actor, { owner, status, avecHors } = {}) {
  const where = ['c.campaign_id = ?']; const p = [actor.campaignId];
  if (owner === 'me') { where.push('c.owner_id = ?'); p.push(actor.userId); } else if (owner) { where.push('c.owner_id = ?'); p.push(String(owner)); } // texte : « ?owner=a&owner=b » (revue serveur 2.10)
  // 4.0 (table-joueurs-2) : un personnage hors Grimoire est tenu par la table, jamais « à moi » ni « à X » (celui qui
  // l'a ajouté n'en est que le propriétaire technique) : il n'entre pas dans les listes « mes personnages » (sauf l'export
  // de mes données, qui le garde : avecHors)
  if (owner && !avecHors) where.push("json_extract(c.sheet, '$.hors') IS NULL");
  if (status) { where.push('c.status = ?'); p.push(oneOf(status, ['active', 'retired', 'dead'], { name: 'statut' })); }
  // QA joueur J-39 (B-13) : le personnage actif choisi par chaque joueur (préférence de campagne activeCharacter) est
  // signalé à tous (active: true) : l'écran du MJ, l'XP et le groupe du soir prennent le même personnage que le joueur
  const chosen = new Map();
  for (const m of ctx.db.prepare('SELECT user_id, prefs FROM memberships WHERE campaign_id = ?').all(actor.campaignId)) {
    const id = parseJson(m.prefs)?.activeCharacter;
    if (id) chosen.set(m.user_id, String(id));
  }
  return ctx.db.prepare(`SELECT c.*, u.display_name AS owner_name FROM characters c JOIN users u ON u.id = c.owner_id WHERE ${where.join(' AND ')} ORDER BY c.status, c.name COLLATE NOCASE`).all(...p)
    .map((r) => { const o = project(actor, r); return r.status === 'active' && chosen.get(r.owner_id) === r.id ? { ...o, active: true } : o; })
    // 3.2 (JO8) : un prétiré libre (chez son MJ) n'est pas dans la compagnie : seuls les MJ le voient ici (GET …/pregens pour choisir)
    .filter((o) => actor.isGm || !o.pregen?.free);
}
export function get(ctx, actor, id) { const row = rowOf(ctx, id); mustRead(actor, row); return project(actor, row); }

export async function create(ctx, actor, input) {
  if (!input?.sheet) assertCanCreate(actor);
  const R = await loadRules();
  // 2.10 (T4) : création guidée d'une version de 2014 : la fiche est construite et validée ici, depuis les choix
  if (input?.classic && !input.sheet) {
    const { sheet, warnings } = await classic.build(ctx, actor, input.classic, { lang: actor.user?.lang === 'en' ? 'en' : 'fr' });
    return { ...createSync(ctx, actor, { ...input, name: input.name ?? input.classic.name }, sheet), warnings };
  }
  const sheet = input?.sheet ? null : R.newSheet({ ...(input.options || {}), name: str(input.name, { name: 'nom', min: 1, max: 80 }) });
  return createSync(ctx, actor, input, sheet);
}
/**
 * Création synchrone (fiche fournie, ou déjà construite) : utilisable dans une transaction (import « … HQ »).
 * Une fiche fournie par le joueur perd les marques « du MJ » (bonus 'gm', XP signée : audit 2.0, M-4).
 * Schéma de la fiche (BK3) vérifié ; `importe` : fiche d'une autre appli, mise à niveau mais jamais refusée.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {any} input
 * @param {any} [built]
 * @param {{ importe?: boolean, hors?: boolean }} [options]
 */
export function createSync(ctx, actor, input, built = null, { importe = false, hors = false } = {}) {
  assertCanCreate(actor);
  const name = str(input.name, { name: 'nom', min: 1, max: 80 });
  // fiche fournie par le client : l'instantané des règles d'une version de 2014 est recalculé par le serveur (T4)
  const sheet = fichePrete(built || classic.refreshRules(ctx, actor, stripGmMarks(obj(input.sheet, { name: 'fiche', optional: false, maxBytes: 400000 }), { lang: actor.user?.lang, app: typeof input.sheet?.importedFrom === 'string' ? input.sheet.importedFrom.slice(0, 60) : '' })), { mode: importe ? 'import' : 'ecriture' });
  sheet.name = name;
  // 4.0 (atelier-import) : sous-classes maison rattachées, instantané recalculé ici (jamais celui du client)
  maisonFiche.attacher(ctx, actor, sheet);
  delete sheet.pretire; // 3.2 (JO8) : on ne crée pas un prétiré, on le marque ensuite (services/pretires.js)
  if (!hors) delete sheet.hors; // 4.0 (table-joueurs) : personnage hors Grimoire seulement par services/tablejoueurs.js
  const id = newId(), t = now();
  ctx.db.prepare(`INSERT INTO characters (id, campaign_id, owner_id, name, sheet, status, share_group, share_gm, theme, version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, 1, ?, ?)`).run(id, actor.campaignId, actor.userId, name, toJson(sheet),
    oneOf(input.shareGroup || 'status', ['full', 'status', 'name'], { name: 'partage groupe' }), oneOf(input.shareGm || 'full', ['full', 'status'], { name: 'partage MJ' }), input.theme || null, t, t);
  logActivity(ctx, actor, 'character_created', { characterId: id });
  journal.noterFiche(ctx, { campaignId: actor.campaignId, characterId: id, actorId: actor.userId, kind: 'created', label: name, avantTexte: '{}', apres: sheet, at: t, toujours: true });
  publish(ctx, actor.campaignId, id, 'created');
  return get(ctx, actor, id);
}

/** Remplace la fiche (édition libre) avec contrôle de version. */
const LABEL_EN = { 'Fiche modifiée': 'Sheet edited', modification: 'change' };
/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {any} sheet
 * @param {{ ifVersion?: number, label?: string, horsMaj?: Record<string, any> }} [options] horsMaj : seulement par
 *   services/tablejoueurs.js (classe en texte libre d'un personnage hors Grimoire), jamais depuis une route
 */
export function updateSheet(ctx, actor, id, sheet, { ifVersion, label, horsMaj } = {}) {
  const row = rowOf(ctx, id); mustOwn(actor, row);
  if (ifVersion != null && Number(ifVersion) !== row.version) throw conflict('La fiche a changé entre-temps (autre appareil ?).', { current: project(actor, row) });
  const next = obj(sheet, { name: 'fiche', optional: false, maxBytes: 400000 });
  // les bonus accordés par le MJ (source « gm ») et l'XP qu'il attribue ne se modifient que par ses endpoints : la fiche
  // enregistrée par le joueur garde ceux de la version actuelle, et ceux qu'il enverrait lui-même sont ignorés (M-4)
  const hadBonuses = Array.isArray(next.bonuses), hadXp = Array.isArray(next.xpLog);
  const stored = parseJson(row.sheet);
  keepGmMarks(stored, next);
  // 2.10 (T4) : version de règles et instantané restent ceux de la fiche enregistrée (jamais ceux du client)
  delete next.rules; delete next.ruleset;
  if (stored?.rules) { next.rules = stored.rules; next.ruleset = stored.ruleset; }
  // 4.0 (atelier-import) : instantané des sous-classes maison recalculé (celui déjà enregistré sert de repli, jamais celui du client)
  delete next.maison;
  maisonFiche.attacher(ctx, actor, next, { previous: stored?.maison });
  // 3.1 (VP39) : la vitrine (cosmétiques gagnés) ne s'écrit que par services/prestige.js, jamais avec la fiche
  delete next.vitrine; if (stored?.vitrine) next.vitrine = stored.vitrine;
  keepPretire(stored, next); // 3.2 (JO8) : l'état du prétiré ne s'écrit que par services/pretires.js
  // 4.0 (table-joueurs) : la marque « hors Grimoire » ne s'écrit que par services/tablejoueurs.js ; on note qui a modifié
  delete next.hors;
  if (stored?.hors) next.hors = { ...stored.hors, ...(horsMaj || {}), modifiePar: actor.user?.displayName || '', modifieLe: now() };
  if (!hadBonuses && Array.isArray(next.bonuses) && !next.bonuses.length) delete next.bonuses;
  if (!hadXp && Array.isArray(next.xpLog) && !next.xpLog.length) delete next.xpLog;
  const q = label || (actor.user?.lang === 'en' ? 'Sheet edited' : 'Fiche modifiée');
  save(ctx, actor, row, next, { q, d: '', kind: 'edit', i18n: label ? undefined : { fr: { q: 'Fiche modifiée' }, en: { q: 'Sheet edited' } } });
  return get(ctx, actor, id);
}
/** Réglages hors fiche : nom, statut, partage, thème ; épitaphe, portrait et son réglage d'affichage (dans la fiche). */
export function updateMeta(ctx, actor, id, input) {
  const row = rowOf(ctx, id); mustOwn(actor, row);
  // 3.2 (JO8) : qui joue un prétiré ne change ni son statut ni son partage (réglages du MJ qui l'a préparé)
  const pre = pretireOf(parseJson(row.sheet));
  if (pre && pre.gm !== actor.userId && ((input.status !== undefined && input.status !== row.status) || (input.shareGroup !== undefined && input.shareGroup !== row.share_group) || (input.shareGm !== undefined && input.shareGm !== row.share_gm))) {
    throw new AppError(403, 'pregen_locked', 'Ce prétiré appartient au MJ : son statut et son partage restent les siens.');
  }
  const next = {
    name: input.name !== undefined ? str(input.name, { name: 'nom', min: 1, max: 80 }) : row.name,
    status: input.status !== undefined ? oneOf(input.status, ['active', 'retired', 'dead'], { name: 'statut' }) : row.status,
    share_group: input.shareGroup !== undefined ? oneOf(input.shareGroup, ['full', 'status', 'name'], { name: 'partage groupe' }) : row.share_group,
    share_gm: input.shareGm !== undefined ? oneOf(input.shareGm, ['full', 'status'], { name: 'partage MJ' }) : row.share_gm,
    theme: input.theme !== undefined ? (input.theme ? str(input.theme, { max: 40 }) : null) : row.theme,
  };
  ctx.db.prepare('UPDATE characters SET name=@name, status=@status, share_group=@share_group, share_gm=@share_gm, theme=@theme, version=version+1, updated_at=@t WHERE id=@id').run({ ...next, t: now(), id });
  if (input.epitaph !== undefined || input.portrait !== undefined || input.portraitLook !== undefined) {
    const before = ctx.db.prepare('SELECT sheet FROM characters WHERE id = ?').get(id).sheet;
    const sheet = parseJson(before);
    if (input.epitaph !== undefined) sheet.epitaph = str(input.epitaph || '', { max: 500 });
    if (input.portrait !== undefined) sheet.portrait = input.portrait ? str(input.portrait, { max: 40 }) : null;
    // 3.1 (VP3) : recadrage et gravure d'une photo ; une nouvelle photo (ou aucune) repart de l'original sans réglage
    if (input.portraitLook !== undefined || input.portrait !== undefined) {
      const look = input.portraitLook !== undefined ? lookAGarder(input.portraitLook) : null;
      if (look && sheet.portrait) sheet.portraitLook = look; else delete sheet.portraitLook;
    }
    const text = toJson(sheet);
    ctx.db.prepare('UPDATE characters SET sheet = ? WHERE id = ?').run(text, id);
    // 3.1 (BK4) : épitaphe et portrait changent la fiche hors du moteur : notés au journal (sans révision, comme avant)
    journal.noterFiche(ctx, { campaignId: row.campaign_id, characterId: id, actorId: actor.userId, kind: 'meta', avantTexte: before, apres: sheet, apresTexte: text });
  }
  if (next.status !== row.status) {
    const cur = ctx.db.prepare('SELECT sheet FROM characters WHERE id = ?').get(id).sheet;
    journal.noterFiche(ctx, { campaignId: row.campaign_id, characterId: id, actorId: actor.userId, kind: 'status', avantTexte: cur, apresTexte: cur, toujours: true, faits: { statut: [row.status, next.status] }, jalon: true });
  }
  if (next.status !== row.status) logActivity(ctx, actor, next.status === 'dead' ? 'character_died' : 'character_status', { characterId: id, detail: { status: next.status } });
  publish(ctx, actor.campaignId, id, 'updated');
  return get(ctx, actor, id);
}

/** Action de jeu (dégâts, soins, repos…) appliquée par le moteur partagé. Atomique : relit, applique, enregistre. */
export async function applyAction(ctx, actor, id, action, args = {}, attempt = 0) {
  const R = await loadRules();
  const row = rowOf(ctx, id);
  // 2.5 (J3) : le MJ agit aussi sur les créatures d'un personnage de sa campagne (il garde la main en combat)
  const gm = gmMayAct(actor, row, action);
  if (gm) mustRead(actor, row); else mustOwn(actor, row);
  // ni clé ni valeur « __proto__ », « constructor », « prototype » vers le moteur (audit 2.0, H-1)
  assertSafe({ action, args });
  if (!(R.isAction ? R.isAction(action) : R.ACTIONS && Object.prototype.hasOwnProperty.call(R.ACTIONS, action))) throw bad(`Action inconnue : ${action}.`, 'unknown_action');
  // bloc de stats d'une créature : lu par le serveur dans la référence de la campagne, jamais celui du client
  if (action === 'creatureAdd') args = prepareAdd(ctx, actor, args);
  // 2.8 (J7) : chronique du personnage, refusée quand le MJ a éteint le module
  if (action === 'chronicle') assertModule(ctx, actor, 'chronique');
  let res;
  const lang = actor.user?.lang === 'en' ? 'en' : 'fr';
  const at = new Date().toISOString();
  if (action === 'xp') {
    // XP du joueur : jamais signée « MJ » ; une ligne attribuée par le MJ ne se retire que par le MJ (M-4)
    const px = playerXpArgs(parseJson(row.sheet), args);
    if (px.error) throw forbidden('Cette XP a été accordée par le MJ : seul le MJ peut la retirer.');
    args = px.args;
  }
  // les dés tirés sont mémorisés pour rédiger la même action dans l'autre langue (fil d'activité bilingue)
  const draws = [];
  const rng = (n) => { const r = 1 + randomInt(Math.max(1, n)); draws.push(r); return r; };
  let sheet0 = parseJson(row.sheet);
  // 2.10 (T4) : montée de niveau d'une fiche de 2014 : dons, sorts et réglage du MJ de sa version, lus par le serveur
  const ref = ['advance', 'levelUp'].includes(action) ? classic.refFor(ctx, actor, sheet0) : null;
  // 4.0 (atelier-import) : montée de niveau : sous-classe maison choisie (identifiant ou nom) posée sur la fiche avant le calcul
  const montee = ['advance', 'levelUp'].includes(action) && !ref;
  if (montee) ({ sheet: sheet0, args } = maisonFiche.avantMontee(ctx, actor, sheet0, args || {}));
  if (!ref) args = maisonFiche.donMaison(ctx, actor, action, args); // 4.0 (finitions-b) : don maison, nom lu dans la campagne
  try { res = R.apply(sheet0, action, args || {}, { lang, rng, now: at, ...(ref ? { ref } : {}) }); } catch (e) {
    if (e && (e.name === 'RuleError' || e instanceof (R.RuleError || Error))) throw bad(e.message, 'rule');
    throw e;
  }
  // 4.0.2 : recopie des sorts toujours préparés sans rien à ajouter ni retirer : aucune révision (sinon « Annuler » défait
  // d'abord ce geste vide, et pas la montée de niveau qui le précède)
  if (action === 'spellSync' && res.undoable === false) return { character: get(ctx, actor, id), q: res.q, d: '', msgs: [], ...(res.data ? { data: res.data } : {}) };
  keepGmMarks(sheet0, res.sheet); // aucune action du joueur ne pose, ne modifie ni ne retire une marque du MJ (M-4)
  if (montee) maisonFiche.apresMontee(ctx, actor, R, res, lang); // sorts toujours préparés de la sous-classe maison (même révision)
  const i18n = { [lang]: { q: res.q, d: res.d } };
  try {
    let k = 0;
    const alt = R.apply(sheet0, action, args || {}, { lang: lang === 'en' ? 'fr' : 'en', rng: (n) => draws[k++] ?? 1 + randomInt(Math.max(1, n)), now: at, ...(ref ? { ref } : {}) });
    const other = lang === 'en' ? 'fr' : 'en';
    i18n[other] = { q: alt.q, d: [alt.d, res.syncD?.[other]].filter(Boolean).join(' · ') }; // 4.0.2 : sorts recopiés à la montée
  } catch { /* sans traduction, le libellé de l'auteur sert pour tous */ }
  res.i18n = i18n;
  // la ligne a pu changer pendant le calcul (autre requête) : on vérifie la version dans la même transaction
  const done = ctx.db.transaction(() => {
    const cur = ctx.db.prepare('SELECT version FROM characters WHERE id = ?').get(id);
    if (cur.version !== row.version) return false;
    save(ctx, actor, row, res.sheet, { ...res, kind: action });
    return true;
  })();
  if (!done) {
    if (attempt >= 3) throw conflict('La fiche change trop vite : réessaie.');
    return applyAction(ctx, actor, id, action, args, attempt + 1); // nouvelle tentative sur la version fraîche
  }
  if (gm && !['full', 'owner'].includes(characterLevelFor(actor, row))) {
    // MJ à qui le joueur ne montre pas toute sa fiche : le geste est fait, sans détail chiffré en retour
    return { character: get(ctx, actor, id), q: res.q, d: '', msgs: (res.msgs || []).filter((m) => !m.offer), ...(res.data?.id ? { data: { id: res.data.id } } : {}) };
  }
  return { character: get(ctx, actor, id), q: res.q, d: res.d, msgs: res.msgs || [], ...(res.data ? { data: res.data } : {}) };
}

/** Enregistrement d'une fiche par un autre service (bonus du MJ) : révision, activité et temps réel, comme une action. */
export function saveSheetAs(ctx, actor, row, sheet, meta) { save(ctx, actor, row, sheet, { kind: 'gm', ...(meta || {}) }); }

function save(ctx, actor, row, sheet, { q, d, i18n, kind }) {
  keepPretire(parseJson(row.sheet), sheet); // 3.2 (JO8) : état du prétiré gardé (actions, rétablir, retour dans la frise)
  sheet = fichePrete(sheet, { avant: parseJson(row.sheet) }); // BK3 : ce qui était déjà enregistré n'est jamais refusé
  const t = now();
  const rev = ctx.db.prepare('INSERT INTO character_revisions (character_id, sheet, label, detail, actor_id, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(row.id, row.sheet, q || null, d || null, actor.userId, t);
  ctx.db.prepare('DELETE FROM character_revisions WHERE character_id = ? AND id NOT IN (SELECT id FROM character_revisions WHERE character_id = ? ORDER BY id DESC LIMIT 200)').run(row.id, row.id);
  const text = toJson(sheet);
  ctx.db.prepare('UPDATE characters SET sheet = ?, name = ?, version = version + 1, updated_at = ? WHERE id = ?').run(text, String(sheet.name || row.name).slice(0, 80), t, row.id);
  // 3.1 (BK4) : le geste au journal (changements exacts, valeurs utiles, révision qui garde la fiche d'avant)
  journal.noterFiche(ctx, { campaignId: row.campaign_id, characterId: row.id, actorId: actor.userId, kind: kind || 'edit', label: q, detail: d, i18n, avantTexte: row.sheet, apres: sheet, apresTexte: text, revisionId: Number(rev.lastInsertRowid), at: t });
  if (q) logActivity(ctx, actor, 'character_action', { characterId: row.id, detail: { q, d, ...(i18n ? { i18n } : {}) } });
  publish(ctx, row.campaign_id, row.id, 'updated');
}

/** Annule la dernière modification de la fiche (restaure la révision précédente). */
export function undo(ctx, actor, id) {
  const row = rowOf(ctx, id); mustOwn(actor, row);
  // les gestes du MJ (bonus, XP) ne s'annulent pas depuis la fiche du joueur : on saute ses révisions et l'on annule
  // la dernière modification du JOUEUR ; la version restaurée garde les marques du MJ ACTUELLES (ni un bonus qu'il a
  // retiré, ni l'oubli d'un bonus ou d'une XP qu'il a accordés entre-temps) — audit 2.0, M-4 et QA MJ-01
  // 3.1 (JO11) : identifier un objet inconnu ne s'annule pas non plus (le secret révélé ne se recache pas)
  const rev = ctx.db.prepare(`SELECT * FROM character_revisions WHERE character_id = ? AND (actor_id IS NULL OR actor_id = ?)
    AND id NOT IN (SELECT revision_id FROM journal_events WHERE character_id = ? AND kind = 'identified' AND revision_id IS NOT NULL) ORDER BY id DESC LIMIT 1`).get(id, row.owner_id, id);
  if (!rev) throw bad('Rien à annuler.', 'nothing_to_undo');
  const t = now();
  const cur = parseJson(row.sheet), back = garderInconnus(ctx, id, cur, restoreKeepingGm(parseJson(row.sheet), parseJson(rev.sheet)));
  // 2.5 (J3) : le MJ a pu écrire les créatures depuis (dégâts en combat) : seules celles que le geste annulé a changées
  // reprennent leur état d'avant (état juste après ce geste : la révision suivante, sinon la fiche actuelle)
  const next = ctx.db.prepare('SELECT sheet FROM character_revisions WHERE character_id = ? AND id > ? ORDER BY id ASC LIMIT 1').get(id, rev.id);
  if (next && (cur.creatures !== undefined || back.creatures !== undefined)) {
    const merged = undoCreatures(back.creatures, parseJson(next.sheet).creatures, cur.creatures);
    if (merged !== undefined) back.creatures = merged;
  }
  keepPretire(cur, back); // 3.2 (JO8) : une révision restaurée ne rend ni ne reprend un prétiré
  const restored = toJson(back);
  const i18n = { fr: { q: `Annulé : ${rev.label || 'modification'}` }, en: { q: `Undone: ${LABEL_EN[rev.label] || rev.label || 'change'}` } };
  ctx.db.transaction(() => {
    ctx.db.prepare('DELETE FROM character_revisions WHERE id = ?').run(rev.id);
    ctx.db.prepare('UPDATE characters SET sheet = ?, version = version + 1, updated_at = ? WHERE id = ?').run(restored, t, id);
    logActivity(ctx, actor, 'character_action', { characterId: id, detail: { q: i18n.fr.q, i18n } });
    // 3.1 (BK4) : l'annulation au journal, reliée au geste qu'elle défait (rétablir la rejoue exactement)
    const ev = journal.noterFiche(ctx, { campaignId: row.campaign_id, characterId: id, actorId: actor.userId, kind: 'undo', label: i18n[actor.user?.lang === 'en' ? 'en' : 'fr'].q, i18n, avantTexte: row.sheet, apres: back, apresTexte: restored, at: t, toujours: true });
    journal.marquerAnnule(ctx, id, rev.id, ev);
  })();
  publish(ctx, row.campaign_id, id, 'updated');
  return { character: get(ctx, actor, id), undone: rev.label };
}
/**
 * Rétablit la dernière annulation (3.1, BK4) : rejoue exactement l'état d'avant l'annulation, lu dans le journal (mêmes
 * dés, même résultat), si la fiche n'a pas changé depuis ; sinon 409 « nothing_to_redo ». Un geste ordinaire (révision,
 * activité, annulable à son tour).
 */
export function redo(ctx, actor, id) {
  const row = rowOf(ctx, id); mustOwn(actor, row);
  const r = journal.aRetablir(ctx, id, row.sheet);
  if (!r) throw new AppError(409, 'nothing_to_redo', 'Rien à rétablir : la fiche a changé depuis l’annulation.');
  const undone = ctx.db.prepare('SELECT label, i18n FROM journal_events WHERE undone_by = ? ORDER BY id DESC LIMIT 1').get(r.undo);
  const tr = parseJson(undone?.i18n, null);
  const fr = tr?.fr?.q || undone?.label || 'modification', en = tr?.en?.q || LABEL_EN[undone?.label] || undone?.label || 'change';
  const i18n = { fr: { q: `Rétabli : ${fr}` }, en: { q: `Redone: ${en}` } };
  const lang = actor.user?.lang === 'en' ? 'en' : 'fr';
  // les marques du MJ restent celles d'aujourd'hui (comme l'annulation)
  const next = garderInconnus(ctx, id, parseJson(row.sheet), restoreKeepingGm(parseJson(row.sheet), r.fiche));
  save(ctx, actor, row, next, { q: i18n[lang].q, d: '', i18n, kind: 'redo' });
  return { character: get(ctx, actor, id), redone: i18n[lang].q };
}

/**
 * Revient à un moment de la frise (3.1, JO5) : la fiche reprend l'état d'après l'événement choisi, en un seul geste
 * (révision, journal, activité : annulable comme les autres). Les marques du MJ (bonus, XP accordée) et l'instantané des
 * règles restent ceux d'aujourd'hui. Le joueur seul.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {{ event?: any, ifVersion?: any }} input
 */
export function revert(ctx, actor, id, input = {}) {
  const row = rowOf(ctx, id); mustOwn(actor, row);
  if (input.ifVersion != null && Number(input.ifVersion) !== row.version) throw conflict('La fiche a changé entre-temps (autre appareil ?).', { current: project(actor, row) });
  const ev = ctx.db.prepare('SELECT id, label, i18n, created_at FROM journal_events WHERE id = ? AND character_id = ?').get(Number.parseInt(String(input.event ?? ''), 10) || -1, id);
  if (!ev) throw notFound('Moment introuvable dans la frise.');
  const st = journal.etatApres(ctx, id, ev.id);
  if (!st || st.approx) throw bad('Ce moment n’est plus gardé en détail : choisis-en un plus récent.', 'journal_compacted');
  const cur = parseJson(row.sheet);
  const next = garderInconnus(ctx, id, cur, restoreKeepingGm(JSON.parse(row.sheet), st.sheet));
  if (cur.rules) { next.rules = cur.rules; next.ruleset = cur.ruleset; } else { delete next.rules; }
  const tr = parseJson(ev.i18n, null);
  const what = { fr: tr?.fr?.q || ev.label || '', en: tr?.en?.q || ev.label || '' };
  const i18n = { fr: { q: 'Retour à un moment de la frise', d: what.fr ? `après « ${what.fr} »` : '' }, en: { q: 'Back to a moment of the timeline', d: what.en ? `after “${what.en}”` : '' } };
  const lang = actor.user?.lang === 'en' ? 'en' : 'fr';
  save(ctx, actor, row, next, { q: i18n[lang].q, d: i18n[lang].d, i18n, kind: 'revert' });
  return { character: get(ctx, actor, id), at: ev.created_at };
}

export function history(ctx, actor, id, { limit = 50 } = {}) {
  const row = rowOf(ctx, id); mustOwn(actor, row);
  return ctx.db.prepare('SELECT id, label AS q, detail AS d, created_at AS createdAt FROM character_revisions WHERE character_id = ? AND label IS NOT NULL ORDER BY id DESC LIMIT ?').all(id, Math.min(500, Number(limit) || 50));
}
export function remove(ctx, actor, id) {
  const row = rowOf(ctx, id); mustRead(actor, row);
  // 4.0 (table-joueurs) : un personnage hors Grimoire se retire par celui qui l'a ajouté ou un organisateur ; sinon son joueur
  if (row.owner_id !== actor.userId && !(estHors(row) && horsModifiable(actor, row) && (actor.isGm || actor.tenue?.organise))) throw forbidden('Seul le joueur de ce personnage peut le modifier.');
  const pre = pretireOf(parseJson(row.sheet));
  if (pre && pre.gm !== actor.userId) throw new AppError(403, 'pregen_locked', 'Ce prétiré appartient au MJ : rends-le plutôt.');
  ctx.db.prepare('DELETE FROM characters WHERE id = ?').run(id);
  publish(ctx, row.campaign_id, id, 'deleted');
  return { ok: true };
}

/**
 * Temps réel : tout membre (et l'écran de table) apprend qu'un personnage a changé. 2.13 (BK1) : chacun reçoit aussi la
 * ligne de la liste telle qu'il peut la voir (`item` : project() selon le partage, `active` compris) ; puis les modules
 * abonnés (combat en cours : ses PV et états viennent de la fiche) annoncent ce qui en dépend.
 */
function publish(ctx, campaignId, id, action) {
  ctx.hub?.publish(campaignId, { kind: 'character', id, action }, undefined, action === 'deleted' ? undefined : { project: (a) => (a.display ? null : rtItem(ctx, a, id)) });
  for (const fn of onCharacterPublished.hooks || []) { try { fn(ctx, campaignId, id, action); } catch (e) { ctx.log?.warn?.('temps réel', e?.message); } }
}
/** Annonce un personnage changé par un autre service (3.2, JO8 : prétiré pris, repris, donné). */
export function publishCharacter(ctx, campaignId, id, action) { publish(ctx, campaignId, id, action); }
/**
 * Abonne un module à l'avis d'un personnage : fn(ctx, campaignId, characterId, action). Une déclaration de fonction
 * (et non une constante) : combat.js l'appelle à son chargement, parfois avant la fin de celui-ci (imports croisés).
 * @param {(ctx: any, campaignId: string, characterId: string, action: string) => void} fn
 */
export function onCharacterPublished(fn) {
  if (!onCharacterPublished.hooks) onCharacterPublished.hooks = new Set();
  onCharacterPublished.hooks.add(fn);
}
/** @type {Set<(ctx: any, campaignId: string, characterId: string, action: string) => void>} */
onCharacterPublished.hooks = onCharacterPublished.hooks || new Set();
/** La ligne d'un personnage telle que GET …/characters la donne à cet acteur, ou null (2.13, temps réel). */
export function rtItem(ctx, actor, id) {
  const row = rowOf(ctx, id);
  if (!row || row.campaign_id !== actor.campaignId) return null;
  const o = project(actor, row);
  const chosen = parseJson(ctx.db.prepare('SELECT prefs FROM memberships WHERE campaign_id = ? AND user_id = ?').get(row.campaign_id, row.owner_id)?.prefs)?.activeCharacter;
  return { item: row.status === 'active' && chosen && String(chosen) === row.id ? { ...o, active: true } : o };
}

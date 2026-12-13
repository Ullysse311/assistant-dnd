// Objets non identifiés (3.1, lot 5, JO11). Le MJ donne un objet dont le nom, les effets, les bonus et les charges
// restent cachés jusqu'à l'identification ; le joueur ne voit qu'un « Objet inconnu » avec ce qui se voit à l'œil
// (catégorie, poids, apparence décrite par le MJ, profil d'arme ou d'armure de base s'il se voit).
//
// Le secret n'est jamais dans la fiche : il vit dans `unidentified_items` (migration 021), lue par le seul MJ. La fiche
// porte l'objet générique (shared/rules/items.js unknownItem : `unidentified`, `unknownId`, `identify`) ; toutes les
// lectures de la fiche (vue du joueur, des autres membres, de l'écran de table, connecteur Claude, recherche, exports,
// révisions, journal) sont donc sûres par construction : le serveur projette en ne donnant jamais le secret.
//
// Effets (option par objet, `effects`) : `off` (défaut) — aucun bonus tant que l'objet n'est pas identifié ; `hidden` —
// effets actifs mais cachés : des bonus « du MJ » au libellé générique (« Effet inconnu »), liés à l'objet générique
// (actifs tant qu'il est dans le sac, et équipé s'il se voit arme ou armure ; jamais « harmonisé », qui trahirait l'objet).
// Le joueur voit qu'un nombre change (ce que l'effet fait en jeu), jamais le nom de l'objet, sa rareté ni ses charges. À l'identification, ils sont remplacés par les vrais bonus de l'objet (source `item`).
//
// Identifier : le MJ, toujours (`how: 'gm'`) ; le joueur du personnage qui porte l'objet, par un moyen que le MJ a
// laissé ouvert (`allow` ⊂ ['study', 'spell'] : repos court passé à l'étudier, sort Identify). Chaque geste est une
// révision de la fiche et un événement du journal (BK4 : `unknown_given`, `identified`, jalons de la frise) ; la
// révélation part en temps réel au joueur du personnage et aux MJ (`{ kind: 'unknown', id, action: 'identified',
// characterId, itemId, how }`) : le sac en grille (fiche-sac-sorts) la dessine.
import { newId, now } from '../lib/ids.js';
import { bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { str, oneOf } from '../lib/validate.js';
import { parseJson, toJson } from '../db/index.js';
import { assertSafe } from '../lib/safekeys.js';
import { loadRules, saveSheetAs } from './characters.js';

const EFFETS = ['off', 'hidden'];
const COMMENT = ['gm', 'study', 'spell'];
/** Libellé des bonus masqués (dans la langue du joueur). */
export const EFFET_INCONNU = Object.freeze({ fr: 'Effet inconnu', en: 'Unknown effect' });
const MAX_PAR_CAMPAGNE = 500;

const gmOnly = (actor) => { if (!actor.isGm) throw forbidden('Réservé au MJ.'); };
const langDe = (r) => (r?.owner_lang === 'en' ? 'en' : 'fr');

function persoDe(ctx, actor, id) {
  const row = ctx.db.prepare('SELECT c.*, u.display_name AS owner_name, u.lang AS owner_lang FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.id = ?').get(String(id || ''));
  if (!row || row.campaign_id !== actor.campaignId) throw notFound('Personnage introuvable.');
  return row;
}
function ligneDe(ctx, actor, uid) {
  const r = ctx.db.prepare('SELECT * FROM unidentified_items WHERE id = ?').get(String(uid || ''));
  if (!r || r.campaign_id !== actor.campaignId) throw notFound('Objet inconnu introuvable.');
  return r;
}
/** L'objet générique d'un objet inconnu dans un sac (ou null). */
const generique = (sheet, uid) => (Array.isArray(sheet?.inventory) ? sheet.inventory : []).find((x) => x && x.unidentified === true && x.unknownId === uid) || null;

/**
 * Le personnage qui porte l'objet aujourd'hui : celui de la ligne d'abord, sinon (objet donné entre-temps, « Donner
 * à… ») le personnage de la campagne dont le sac le porte. null si plus personne (jeté, vendu, en cours de don).
 */
function porteur(ctx, r) {
  const lire = (id) => ctx.db.prepare('SELECT c.*, u.display_name AS owner_name, u.lang AS owner_lang FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.id = ?').get(id);
  const a = r.character_id ? lire(r.character_id) : null;
  if (a && a.campaign_id === r.campaign_id && generique(parseJson(a.sheet), r.id)) return a;
  const autres = ctx.db.prepare("SELECT id FROM characters WHERE campaign_id = ? AND instr(sheet, ?) > 0").all(r.campaign_id, `"unknownId":"${r.id}"`);
  for (const o of autres) {
    const c = lire(o.id);
    if (c && generique(parseJson(c.sheet), r.id)) {
      ctx.db.prepare('UPDATE unidentified_items SET character_id = ? WHERE id = ?').run(c.id, r.id);
      return c;
    }
  }
  return null;
}

/**
 * Lit, modifie et enregistre une fiche dans une transaction qui vérifie sa version (nouvelle tentative si elle a
 * changé entre-temps) ; `fn(sheet, row)` rend { meta, ...résultat } et peut écrire dans la base (même transaction).
 */
function muter(ctx, actor, row0, fn, essai = 0) {
  const row = essai ? ctx.db.prepare('SELECT c.*, u.display_name AS owner_name, u.lang AS owner_lang FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.id = ?').get(row0.id) : row0;
  if (!row) throw notFound('Personnage introuvable.');
  const sheet = parseJson(row.sheet);
  let res = null;
  const fait = ctx.db.transaction(() => {
    const cur = ctx.db.prepare('SELECT version FROM characters WHERE id = ?').get(row.id);
    if (!cur || cur.version !== row.version) return false;
    res = fn(sheet, row);
    saveSheetAs(ctx, actor, row, sheet, res.meta);
    return true;
  })();
  if (!fait) {
    if (essai >= 3) throw conflict('La fiche change trop vite : réessaie.');
    return muter(ctx, actor, row0, fn, essai + 1);
  }
  return { row, ...res };
}

/**
 * Le vrai objet passé par le moteur (même chemin qu'un objet ajouté au sac) : champs reconnus, profil d'arme ou
 * d'armure du SRD, bonus normalisés. Rend { item, bonuses } sans identifiant, quantité ni « équipé ».
 */
async function normaliserSecret(input, lang) {
  const R = await loadRules();
  const it = input?.item && typeof input.item === 'object' ? input.item : null;
  if (!it) throw bad('Décris le vrai objet (item).', 'unknown_item_missing');
  const name = str(it.name, { name: 'nom', min: 1, max: 120 });
  const args = { ...it, name, qty: 1, bonuses: Array.isArray(input.bonuses) ? input.bonuses.slice(0, 20) : Array.isArray(it.bonuses) ? it.bonuses.slice(0, 20) : [] };
  delete args.id; delete args.equipped; delete args.unidentified; delete args.unknownId; delete args.identify;
  let r;
  try { r = R.apply(R.newSheet(), 'itemAdd', args, { lang }); } catch (e) { throw bad(e?.message || 'Objet invalide.', 'unknown_item_invalid'); }
  const id = r.data?.id;
  const vrai = (r.sheet.inventory || []).find((x) => x.id === id);
  if (!vrai) throw bad('Objet invalide.', 'unknown_item_invalid');
  const { id: _id, qty: _q, equipped: _e, ...item } = vrai;
  const bonuses = (r.sheet.bonuses || []).filter((b) => b.itemId === id).map(({ id: _b, itemId: _i, source: _s, ...b }) => b);
  return { item, bonuses };
}

/**
 * Ce qui se voit à l'œil, décrit par le MJ : { cat?, weight?, desc?, qty?, base? }.
 * @param {any} look @param {any} [item]
 */
function apparence(look = {}, item = {}) {
  /** @type {Record<string, any>} */
  const l = look && typeof look === 'object' ? look : {};
  return {
    cat: str(l.cat ?? item.cat ?? 'misc', { name: 'catégorie', max: 20 }) || 'misc',
    ...(l.weight !== undefined && l.weight !== null && l.weight !== '' ? { weight: Number(l.weight) } : item.weight !== undefined ? { weight: item.weight } : {}),
    desc: str(l.desc ?? '', { name: 'apparence', max: 600 }),
    qty: Number.parseInt(String(l.qty ?? 1), 10) || 1,
    // arme ou armure du SRD qui se voit (une épée reste une épée) : profil de base seulement
    base: str(l.base ?? (item.weapon?.srd || item.armor?.srd || ''), { name: 'base', max: 60 }),
  };
}

/** Bonus masqués poses pour des effets actifs mais cachés (source « gm » : le joueur ne peut ni les modifier ni les retirer). */
function masques(secret, ph, lang, actor) {
  const at = now();
  return (secret.bonuses || []).map((b) => ({
    id: `u${newId(8)}`, target: b.target, value: b.value, label: EFFET_INCONNU[lang], source: 'gm', itemId: ph.id,
    // jamais « harmonisé » (ce serait dire que l'objet demande une harmonisation) : équipé si l'objet se voit arme ou armure
    ...(ph.weapon || ph.armor ? { requires: { equipped: true } } : {}),
    ...(b.dmgType ? { dmgType: b.dmgType } : {}), ...(b.perLevel ? { perLevel: true } : {}), ...(b.perPb ? { perPb: true } : {}),
    by: actor.userId, byName: actor.user?.displayName || '', at,
  }));
}
const estMasque = (b, ph) => !!b && b.source === 'gm' && b.itemId === ph.id && (b.label === EFFET_INCONNU.fr || b.label === EFFET_INCONNU.en);

/** Vue MJ d'une ligne (le secret compris). */
function vueMj(ctx, r) {
  const s = parseJson(r.secret, {});
  // encore inconnu : le personnage qui le porte (un don à un autre personnage le suit) ; identifié : celui qui l'a identifié
  const c = !r.revealed_at ? porteur(ctx, r) : r.character_id ? ctx.db.prepare('SELECT id, name, sheet FROM characters WHERE id = ?').get(r.character_id) : null;
  const ph = c && !r.revealed_at ? generique(parseJson(c.sheet), r.id) : null;
  const noms = ctx.db.prepare('SELECT id, display_name FROM users WHERE id IN (?, ?)').all(r.given_by || '', r.revealed_by || '');
  const nom = (id) => noms.find((u) => u.id === id)?.display_name || null;
  return {
    id: r.id, characterId: c?.id || r.character_id, characterName: c?.name || null, itemId: r.item_id,
    name: s.item?.name || '', nameEn: s.item?.nameEn || '', item: s.item || {}, bonuses: s.bonuses || [], look: s.look || {},
    effects: r.effects, allow: parseJson(r.allow, []), held: !!ph || !!r.revealed_at,
    givenBy: r.given_by, givenByName: nom(r.given_by), givenAt: r.given_at,
    revealedAt: r.revealed_at || null, revealedBy: r.revealed_by || null, revealedByName: nom(r.revealed_by), revealedHow: r.revealed_how || null,
  };
}

/**
 * Objets inconnus de la campagne (MJ seulement), vrais noms compris ; `characterId` : ceux d'un personnage ;
 * `state` : `hidden` (pas encore identifiés), `revealed`, ou tous.
 * @param {import('../lib/types.js').Ctx} ctx @param {import('../lib/types.js').Actor} actor
 * @param {{ characterId?: string, state?: string }} [q]
 */
export function liste(ctx, actor, q = {}) {
  gmOnly(actor);
  const cond = ['campaign_id = ?'], args = [actor.campaignId];
  if (q.state === 'hidden') cond.push('revealed_at IS NULL');
  else if (q.state === 'revealed') cond.push('revealed_at IS NOT NULL');
  const rows = ctx.db.prepare(`SELECT * FROM unidentified_items WHERE ${cond.join(' AND ')} ORDER BY (revealed_at IS NOT NULL), given_at DESC LIMIT ${MAX_PAR_CAMPAGNE}`).all(...args);
  // le personnage est filtré après coup : un objet donné à un autre personnage suit son porteur (vueMj)
  const items = rows.map((r) => vueMj(ctx, r));
  return { items: q.characterId ? items.filter((x) => x.characterId === String(q.characterId)) : items };
}

/**
 * Le MJ donne un objet non identifié au personnage : { item (le vrai objet, format d'itemAdd), bonuses? (ses effets),
 * look? (ce qui se voit), effects? off|hidden, allow? (moyens laissés au joueur) }. La fiche reçoit l'objet générique.
 * @param {import('../lib/types.js').Ctx} ctx @param {import('../lib/types.js').Actor} actor
 * @param {string} characterId @param {Record<string, any>} input
 */
export async function donner(ctx, actor, characterId, input = {}) {
  gmOnly(actor);
  assertSafe(input);
  const row = persoDe(ctx, actor, characterId);
  const n = ctx.db.prepare('SELECT COUNT(*) AS n FROM unidentified_items WHERE campaign_id = ? AND revealed_at IS NULL').get(actor.campaignId).n;
  if (n >= MAX_PAR_CAMPAGNE) throw conflict('Trop d’objets inconnus en attente dans cette campagne.');
  const lang = langDe(row);
  const secret = await normaliserSecret(input, lang);
  const look = apparence(input.look, secret.item);
  const effects = input.effects === undefined ? 'off' : oneOf(input.effects, EFFETS, { name: 'effets' });
  const R = await loadRules();
  const allow = Array.isArray(input.allow) ? [...new Set(input.allow.filter((w) => R.IDENTIFY_WAYS.includes(w)))] : [...R.IDENTIFY_WAYS];
  const uid = `u${newId(11)}`;
  const t = now();
  const i18n = { fr: { q: 'Objet inconnu reçu', d: look.desc ? look.desc.slice(0, 120) : '' }, en: { q: 'Unknown item received', d: look.desc ? look.desc.slice(0, 120) : '' } };
  const { row: r2, itemId } = muter(ctx, actor, row, (sheet) => {
    const ph = R.unknownItem(look, { unknownId: uid, identify: allow });
    const res = R.apply(sheet, 'itemAdd', ph, { lang });
    const id = res.data?.id;
    Object.keys(sheet).forEach((k) => delete sheet[k]);
    Object.assign(sheet, res.sheet);
    const pose = generique(sheet, uid);
    if (!pose || pose.id !== id) throw bad('Objet inconnu non posé.', 'unknown_item_invalid');
    if (effects === 'hidden') sheet.bonuses = [...(Array.isArray(sheet.bonuses) ? sheet.bonuses : []), ...masques(secret, pose, lang, actor)];
    ctx.db.prepare('INSERT INTO unidentified_items (id, campaign_id, character_id, item_id, secret, effects, allow, given_by, given_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(uid, actor.campaignId, row.id, id, toJson({ ...secret, look }), effects, toJson(allow), actor.userId, t);
    return { itemId: id, meta: { q: i18n[lang].q, d: i18n[lang].d, i18n, kind: 'unknown_given' } };
  });
  publier(ctx, r2, { id: uid, action: 'given', itemId });
  return { unknown: vueMj(ctx, ctx.db.prepare('SELECT * FROM unidentified_items WHERE id = ?').get(uid)) };
}

/**
 * Le MJ change les réglages d'un objet encore inconnu : effets (`off` ↔ `hidden`, bonus masqués poses ou retirés) et
 * moyens laissés au joueur.
 * @param {import('../lib/types.js').Ctx} ctx @param {import('../lib/types.js').Actor} actor
 * @param {string} uid @param {{ effects?: string, allow?: string[] }} input
 */
export async function regler(ctx, actor, uid, input = {}) {
  gmOnly(actor);
  const r = ligneDe(ctx, actor, uid);
  if (r.revealed_at) throw conflict('Objet déjà identifié.');
  const R = await loadRules();
  const effects = input.effects === undefined ? r.effects : oneOf(input.effects, EFFETS, { name: 'effets' });
  const allow = Array.isArray(input.allow) ? [...new Set(input.allow.filter((w) => R.IDENTIFY_WAYS.includes(w)))] : parseJson(r.allow, []);
  const holder = porteur(ctx, r);
  if (holder && (effects !== r.effects || toJson(allow) !== r.allow)) {
    const lang = langDe(holder);
    const secret = parseJson(r.secret, {});
    const i18n = effects === 'hidden' && r.effects !== 'hidden' ? { fr: { q: 'Objet inconnu : effets actifs' }, en: { q: 'Unknown item: effects active' } }
      : effects !== 'hidden' && r.effects === 'hidden' ? { fr: { q: 'Objet inconnu : effets inactifs' }, en: { q: 'Unknown item: effects inactive' } }
        : { fr: { q: 'Objet inconnu : moyens d’identifier changés' }, en: { q: 'Unknown item: ways to identify changed' } };
    muter(ctx, actor, holder, (sheet) => {
      const ph = generique(sheet, r.id);
      if (!ph) throw conflict('L’objet a changé de sac : réessaie.');
      ph.identify = allow;
      const autres = (Array.isArray(sheet.bonuses) ? sheet.bonuses : []).filter((b) => !estMasque(b, ph));
      sheet.bonuses = effects === 'hidden' ? [...autres, ...masques(secret, ph, lang, actor)] : autres;
      return { meta: { q: i18n[lang].q, d: '', i18n, kind: 'gm' } };
    });
  }
  ctx.db.prepare('UPDATE unidentified_items SET effects = ?, allow = ? WHERE id = ?').run(effects, toJson(allow), r.id);
  if (holder) publier(ctx, holder, { id: r.id, action: 'updated', itemId: r.item_id });
  return { unknown: vueMj(ctx, ctx.db.prepare('SELECT * FROM unidentified_items WHERE id = ?').get(r.id)) };
}

/**
 * Identifier : le MJ (`how: 'gm'`, toujours permis) ou le joueur du personnage qui porte l'objet, par un moyen ouvert
 * (`study` : repos court passé à l'étudier ; `spell` : sort Identify). Le vrai objet prend la place de l'objet générique
 * (même identifiant, quantité et « équipé »), ses vrais bonus remplacent les bonus masqués.
 * @param {import('../lib/types.js').Ctx} ctx @param {import('../lib/types.js').Actor} actor
 * @param {string} uid @param {{ how?: string }} input
 */
export async function reveler(ctx, actor, uid, input = {}) {
  const r = ligneDe(ctx, actor, uid);
  const how = input.how === undefined ? (actor.isGm ? 'gm' : 'study') : oneOf(input.how, COMMENT, { name: 'moyen' });
  // déjà identifié : le dire au MJ et au joueur du personnage qui l'a reçu (pour les autres, il n'existe pas)
  if (r.revealed_at) {
    const c = ctx.db.prepare('SELECT owner_id FROM characters WHERE id = ?').get(r.character_id || '');
    if (actor.isGm || c?.owner_id === actor.userId) throw conflict('Objet déjà identifié.');
    throw notFound('Objet inconnu introuvable.');
  }
  const holder = porteur(ctx, r);
  // un joueur : seulement l'objet de son personnage, et seulement par un moyen que le MJ a laissé ouvert
  if (!actor.isGm) {
    if (!holder || holder.owner_id !== actor.userId) throw notFound('Objet inconnu introuvable.');
    if (how === 'gm' || !parseJson(r.allow, []).includes(how)) throw forbidden('Le MJ n’a pas ouvert ce moyen d’identifier cet objet.');
  } else if (how !== 'gm' && !parseJson(r.allow, []).includes(how)) throw forbidden('Ce moyen n’est pas ouvert pour cet objet.');
  if (!holder) throw conflict('L’objet n’est plus dans un sac (jeté, vendu ou en cours de don).');
  const R = await loadRules();
  const secret = parseJson(r.secret, {});
  const lang = langDe(holder);
  const nom = { fr: secret.item?.name || '', en: secret.item?.nameEn || secret.item?.name || '' };
  const par = { gm: { fr: 'décision du MJ', en: 'GM decision' }, study: { fr: 'étudié pendant un repos court', en: 'studied during a Short Rest' }, spell: { fr: 'sort Identify', en: 'Identify spell' } }[how];
  const i18n = { fr: { q: `Objet identifié : ${nom.fr}`, d: par.fr }, en: { q: `Item identified: ${nom.en}`, d: par.en } };
  const t = now();
  const { row: r2, item } = muter(ctx, actor, holder, (sheet) => {
    const ph = generique(sheet, r.id);
    if (!ph) throw conflict('L’objet a changé de sac : réessaie.');
    const vrai = R.revealedItem(ph, secret.item || {});
    sheet.inventory = sheet.inventory.map((x) => (x === ph ? vrai : x));
    const autres = (Array.isArray(sheet.bonuses) ? sheet.bonuses : []).filter((b) => !estMasque(b, ph));
    const req = vrai.attunement ? { attuned: true } : vrai.armor || vrai.weapon ? { equipped: true } : undefined;
    const vraisBonus = (secret.bonuses || []).map((b) => ({ ...b, id: `b${newId(8)}`, itemId: ph.id, source: 'item', ...(b.requires ? {} : req ? { requires: req } : {}) }));
    sheet.bonuses = [...autres, ...vraisBonus];
    ctx.db.prepare('UPDATE unidentified_items SET character_id = ?, item_id = ?, revealed_at = ?, revealed_by = ?, revealed_how = ? WHERE id = ?').run(holder.id, ph.id, t, actor.userId, how, r.id);
    return { item: vrai, meta: { q: i18n[lang].q, d: i18n[lang].d, i18n, kind: 'identified' } };
  });
  publier(ctx, r2, { id: r.id, action: 'identified', itemId: item.id, how });
  return { characterId: r2.id, item, how };
}

/**
 * Le MJ reprend un objet encore inconnu (erreur de don) : l'objet générique et ses bonus masqués quittent le sac,
 * la ligne est effacée. Un objet déjà identifié reste à son porteur (seule la trace est effacée).
 * @param {import('../lib/types.js').Ctx} ctx @param {import('../lib/types.js').Actor} actor @param {string} uid
 */
export function reprendre(ctx, actor, uid) {
  gmOnly(actor);
  const r = ligneDe(ctx, actor, uid);
  const holder = r.revealed_at ? null : porteur(ctx, r);
  if (holder) {
    const lang = langDe(holder);
    const i18n = { fr: { q: 'Objet inconnu repris par le MJ' }, en: { q: 'Unknown item taken back by the GM' } };
    muter(ctx, actor, holder, (sheet) => {
      const ph = generique(sheet, r.id);
      if (!ph) throw conflict('L’objet a changé de sac : réessaie.');
      sheet.inventory = sheet.inventory.filter((x) => x !== ph);
      sheet.bonuses = (Array.isArray(sheet.bonuses) ? sheet.bonuses : []).filter((b) => !estMasque(b, ph));
      if (Array.isArray(sheet.attuned)) sheet.attuned = sheet.attuned.filter((x) => x !== ph.id);
      ctx.db.prepare('DELETE FROM unidentified_items WHERE id = ?').run(r.id);
      return { meta: { q: i18n[lang].q, d: '', i18n, kind: 'gm' } };
    });
    publier(ctx, holder, { id: r.id, action: 'removed', itemId: r.item_id });
  } else ctx.db.prepare('DELETE FROM unidentified_items WHERE id = ?').run(r.id);
  return { ok: true };
}

/**
 * Avis temps réel au joueur du personnage et aux MJ (jamais aux autres joueurs, aux invités ni à l'écran de table).
 * @param {any} ctx @param {any} row @param {{ id: string, action: string, itemId?: string, how?: string }} avis
 */
function publier(ctx, row, { id, action, itemId, how }) {
  ctx.hub?.publish(row.campaign_id, { kind: 'unknown', id, action, characterId: row.id, itemId, ...(how ? { how } : {}) },
    (a) => !a.display && (a.userId === row.owner_id || !!a.isGm));
}

/**
 * Annuler, rétablir ou revenir à un moment de la frise (services/characters.js) ne défait jamais un geste du MJ sur un
 * objet inconnu : un objet générique donné après la version restaurée et toujours caché revient au sac ; un objet
 * identifié depuis reste identifié (le vrai objet et ses bonus de la fiche actuelle). En place sur `back`.
 * @param {any} ctx @param {string} characterId @param {any} cur fiche actuelle @param {any} back fiche restaurée
 */
export function garderInconnus(ctx, characterId, cur, back) {
  if (!back || typeof back !== 'object') return back;
  const inv = Array.isArray(cur?.inventory) ? cur.inventory : [];
  const lignes = ctx.db.prepare('SELECT id, item_id, revealed_at FROM unidentified_items WHERE character_id = ?').all(characterId);
  if (!lignes.length) return back;
  if (!Array.isArray(back.inventory)) back.inventory = [];
  if (!Array.isArray(back.bonuses)) back.bonuses = [];
  for (const r of lignes) {
    if (!r.revealed_at) {
      const ph = generique(cur, r.id);
      if (ph && !generique(back, r.id) && !back.inventory.some((x) => x?.id === ph.id)) back.inventory.push(JSON.parse(JSON.stringify(ph)));
      continue;
    }
    // identifié : l'objet générique de la version restaurée devient l'objet identifié d'aujourd'hui
    const ancien = generique(back, r.id);
    const vrai = inv.find((x) => x?.id === r.item_id && !x.unidentified);
    if (!ancien || !vrai) continue;
    back.inventory = back.inventory.map((x) => (x === ancien ? JSON.parse(JSON.stringify(vrai)) : x));
    back.bonuses = back.bonuses.filter((b) => !(b?.itemId === ancien.id && b.source === 'gm' && estMasque(b, ancien)) && b?.itemId !== vrai.id);
    for (const b of (Array.isArray(cur.bonuses) ? cur.bonuses : [])) if (b?.itemId === vrai.id && b.source !== 'gm') back.bonuses.push(JSON.parse(JSON.stringify(b)));
  }
  return back;
}

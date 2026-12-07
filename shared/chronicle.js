/* Chronique du personnage (2.8, J7) : la frise de sa vie d'aventurier, construite toute seule à partir de ce que le
   Grimoire sait déjà, enrichie à la main par son joueur. Module pur (aucun DOM, aucun accès à Node), partagé par le
   serveur (services/chronicle.js, qui lit la base en respectant les droits), le moteur de règles (action « chronicle »)
   et le client (vue chronique, fiche imprimable, livre de campagne, Panthéon).

   - Un « fait » est une ligne générée : { key, kind, at (ISO), vis, game?, …données du genre }. `key` est stable (elle
     sert à masquer une ligne ou à lui donner une légende) : `session:<id>`, `exp:<id>`, `level:<n>`, `fall:<id>`…
   - Visibilité d'un fait (`vis`) : `public` (ce que voit déjà un membre à qui la fiche est partagée « état » : sorties,
     soirées, combats, niveaux, chutes à 0 PV, mort), `sheet` (ce qui demande la fiche complète : objets, dons reçus,
     XP, intermèdes, exploits, lignes écrites à la main), `owner` (le joueur seul).
   - Ajouts à la main, rangés dans la fiche (`sheet.chronicle`, aucune migration) :
       { add: [{ id, date (AAAA-MM-JJ), text, game? (date en jeu libre) }], hide: [clé], notes: { clé: légende } }
     écrits seulement par l'action « chronicle » du moteur (révision, historique, annulation) ; validés ici.
   - buildChronicle range les faits : sorties (expédition et sa soirée fusionnées) comme jalons, avec ce qui s'est passé
     pendant (et jusqu'à trois heures après la fin) ; le reste à sa date ; les lignes sans date (exploits du Panthéon)
     à la fin. */
import { dateOfDay, settingsCal, usesCalendar, DAY } from './gametime.js';

export const CHRONICLE_V = 1;
export const CHRONICLE_LIMITS = Object.freeze({ add: 200, hide: 500, notes: 300, text: 300, legend: 300, game: 60 });
/** Genres de lignes, dans l'ordre d'affichage à une même date (les jalons d'abord). */
export const CHRONICLE_KINDS = Object.freeze(['created', 'expedition', 'session', 'combat', 'fall', 'level', 'item', 'gift', 'xp', 'distinction', 'achievement',
  'downtime', 'retired', 'death', 'manual', 'deed']);
/** Genres qui ouvrent un chapitre (les autres lignes de leur fenêtre s'y rangent). */
export const MILESTONES = Object.freeze(['expedition', 'session']);
const KIND_RANK = new Map(CHRONICLE_KINDS.map((k, i) => [k, i]));
const ACCESS_RANK = { owner: 3, full: 2, status: 1, name: 0 };
const VIS_NEED = { public: 1, sheet: 2, owner: 3 };
/** Fenêtre d'une soirée prolongée de trois heures (XP accordée, butin pris après la fin). */
export const AFTER_MS = 3 * 3600 * 1000;
/** Écart toléré entre la prise d'un objet du butin et son ajout au sac (même objet, une seule ligne). */
const SAME_ITEM_MS = 2 * 3600 * 1000;

/** Le lecteur (niveau d'accès à la fiche : owner, full, status, name) voit-il une ligne de cette visibilité ? */
export const canSee = (vis, access) => (ACCESS_RANK[access] || 0) >= (VIS_NEED[vis] || 3);

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\u000b-\u001f\u007f]/g;
const txt = (v, max) => (typeof v === 'string' ? v.replace(CONTROL_RE, ' ').replace(/[ \t]+/g, ' ').trim().slice(0, max) : '');
export const KEY_RE = /^[a-z]+:[A-Za-z0-9_.:-]{1,90}$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^m[a-z0-9]{1,20}$/;
const validDate = (s) => DATE_RE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

// ------------------------------------------------------------ ajouts à la main (sheet.chronicle)
/** Une ligne écrite à la main, propre, ou null. */
function cleanAdd(x) {
  if (!isObj(x)) return null;
  const id = typeof x.id === 'string' && ID_RE.test(x.id) ? x.id : null;
  const text = txt(x.text, CHRONICLE_LIMITS.text);
  const date = typeof x.date === 'string' && validDate(x.date) ? x.date : null;
  if (!id || !text || !date) return null;
  const game = txt(x.game, CHRONICLE_LIMITS.game);
  return { id, date, text, ...(game ? { game } : {}) };
}
/** sheet.chronicle propre : { add, hide, notes } (valeurs illisibles écartées, bornes appliquées). */
export function cleanChronicle(v) {
  const c = isObj(v) ? v : {};
  const seen = new Set();
  const add = (Array.isArray(c.add) ? c.add : []).map(cleanAdd).filter((x) => x && !seen.has(x.id) && seen.add(x.id)).slice(-CHRONICLE_LIMITS.add);
  const hide = [...new Set((Array.isArray(c.hide) ? c.hide : []).filter((k) => typeof k === 'string' && KEY_RE.test(k) && !k.startsWith('manual:')))].slice(-CHRONICLE_LIMITS.hide);
  const notes = {};
  if (isObj(c.notes)) {
    for (const [k, val] of Object.entries(c.notes).slice(-CHRONICLE_LIMITS.notes)) {
      const t = txt(val, CHRONICLE_LIMITS.legend);
      if (KEY_RE.test(k) && !k.startsWith('manual:') && t) notes[k] = t;
    }
  }
  return { add, hide, notes };
}
/** La chronique n'a rien d'écrit à la main. */
export const isEmptyChronicle = (c) => !c.add.length && !c.hide.length && !Object.keys(c.notes).length;

/**
 * Opération du joueur sur sa chronique (action « chronicle » du moteur). a : { op, … }
 *   add    { text, date? (AAAA-MM-JJ, défaut : today), game? }   → ligne écrite à la main
 *   edit   { id, text?, date?, game? }                              remove { id }
 *   hide   { key } / show { key }                                   → ligne générée masquée ou rendue
 *   note   { key, text }                                            → légende d'une ligne générée ('' : retirée)
 * o : { newId() → 'm…', today: 'AAAA-MM-JJ' }. Renvoie { ok: true, chronicle, what: { op, text?, key? } } ou
 * { ok: false, code } (codes : op, text, date, id, key, full).
 */
export function chronicleOp(current, a, o = {}) {
  const c = cleanChronicle(current);
  const op = String(a?.op || '');
  const fail = (code) => ({ ok: false, code });
  const findAdd = () => c.add.find((x) => x.id === String(a.id || ''));
  const dateOf = (v, dflt) => {
    if (v === undefined || v === null || v === '') return dflt;
    return typeof v === 'string' && validDate(v) ? v : undefined;
  };
  if (op === 'add') {
    const text = txt(a.text, CHRONICLE_LIMITS.text);
    if (!text) return fail('text');
    const date = dateOf(a.date, o.today);
    if (!date) return fail('date');
    if (c.add.length >= CHRONICLE_LIMITS.add) return fail('full');
    let id = typeof o.newId === 'function' ? String(o.newId()) : '';
    if (!ID_RE.test(id) || c.add.some((x) => x.id === id)) id = `m${(c.add.length + 1).toString(36)}${Date.parse(`${date}T00:00:00Z`).toString(36)}`.slice(0, 21);
    const game = txt(a.game, CHRONICLE_LIMITS.game);
    c.add.push({ id, date, text, ...(game ? { game } : {}) });
    return { ok: true, chronicle: c, what: { op, text, id } };
  }
  if (op === 'edit') {
    const x = findAdd();
    if (!x) return fail('id');
    if (a.text !== undefined) { const t = txt(a.text, CHRONICLE_LIMITS.text); if (!t) return fail('text'); x.text = t; }
    if (a.date !== undefined) { const d = dateOf(a.date, null); if (!d) return fail('date'); x.date = d; }
    if (a.game !== undefined) { const g = txt(a.game, CHRONICLE_LIMITS.game); if (g) x.game = g; else delete x.game; }
    return { ok: true, chronicle: c, what: { op, text: x.text, id: x.id } };
  }
  if (op === 'remove') {
    const x = findAdd();
    if (!x) return fail('id');
    c.add = c.add.filter((y) => y !== x);
    return { ok: true, chronicle: c, what: { op, text: x.text, id: x.id } };
  }
  const key = String(a?.key || '');
  if (op === 'hide' || op === 'show' || op === 'note') {
    if (!KEY_RE.test(key) || key.startsWith('manual:')) return fail('key');
    if (op === 'hide') {
      if (!c.hide.includes(key)) { if (c.hide.length >= CHRONICLE_LIMITS.hide) return fail('full'); c.hide.push(key); }
      return { ok: true, chronicle: c, what: { op, key } };
    }
    if (op === 'show') { c.hide = c.hide.filter((k) => k !== key); return { ok: true, chronicle: c, what: { op, key } }; }
    const t = txt(a.text, CHRONICLE_LIMITS.legend);
    if (t) {
      if (!(key in c.notes) && Object.keys(c.notes).length >= CHRONICLE_LIMITS.notes) return fail('full');
      c.notes[key] = t;
    } else delete c.notes[key];
    return { ok: true, chronicle: c, what: { op, key, text: t } };
  }
  return fail('op');
}

// ------------------------------------------------------------ date en jeu
/**
 * Date en jeu d'une soirée : celle saisie par le MJ (gameDate : { year, dayOfYear } ou texte), sinon l'instant du monde
 * relevé au début (world0, minutes absolues) lu dans le calendrier de la campagne, ou le compteur de jours de l'horloge.
 * → { year, dayOfYear } | { day } | { text } | null
 */
export function gameOfSession(data, settings) {
  const d = isObj(data) ? data : {};
  const g = d.gameDate;
  if (isObj(g) && Number(g.year) && Number(g.dayOfYear)) return { year: Math.trunc(Number(g.year)), dayOfYear: Math.trunc(Number(g.dayOfYear)) };
  if (isObj(g) && typeof g.text === 'string' && g.text.trim()) return { text: g.text.trim().slice(0, 60) };
  if ((typeof g === 'string' && g.trim()) || typeof g === 'number') return { text: String(g).trim().slice(0, 60) };
  if (Number.isFinite(Number(d.world0)) && d.world0 !== null) {
    const day = Math.floor(Number(d.world0) / DAY);
    return usesCalendar(settings) ? dateOfDay(day, settingsCal(settings)) : { day };
  }
  return null;
}

// ------------------------------------------------------------ faits tirés des lignes d'activité de la fiche
// Libellés écrits par le moteur de règles (shared/rules : damage, levelUp, itemAdd, itemReceive, downtime) dans les
// deux langues (detail.i18n) ; les lignes plus anciennes n'ont que la langue de leur auteur : on lit les deux.
const RE = {
  dmg: /^[−-]\s?(\d+)\s*(?:PV|HP)$/,
  zero: /^(?:PV|HP) = 0$/,
  drop: /(?:PV|HP) (\d+) → 0(?!\d)/,
  level: /^(?:Niveau|Level) (\d+) → (\d+)$/,
  addFr: /^Ajouté : (.+) ×(\d+)$/,
  addEn: /^Added: (.+) ×(\d+)$/,
  giftFr: /^Reçu de (.+?) : (.+) ×(\d+)$/,
  giftEn: /^Received from (.+?): (.+) ×(\d+)$/,
  dtFr: /^Intermède : (.+) \((\d+) j\)( · en cours)?$/,
  dtEn: /^Downtime: (.+) \((\d+) d\)( · in progress)?$/,
  undo: /^(?:Annulé\s*:\s*|Undone:\s*)(.+)$/,
};
const MAGIC_CAT = { fr: 'Objets magiques', en: 'Magic Items' };
/** Libellé d'une ligne d'activité dans les deux langues : { fr: { q, d }, en: { q, d } } (une langue peut manquer). */
function labels(detail) {
  const det = isObj(detail) ? detail : {};
  const out = {};
  for (const L of ['fr', 'en']) if (isObj(det.i18n?.[L])) out[L] = { q: String(det.i18n[L].q ?? ''), d: String(det.i18n[L].d ?? '') };
  if (!out.fr && !out.en && det.q != null) {
    const q = String(det.q), d = String(det.d ?? '');
    // langue d'une ligne ancienne devinée sur le libellé
    out[/^(Added|Received from|Level|Downtime|Undone)\b|\bHP\b/.test(q) ? 'en' : 'fr'] = { q, d };
  }
  return out;
}
/**
 * Faits tirés des lignes d'activité d'un personnage (rows : [{ id, verb, detail (objet ou JSON), created_at }], dans
 * l'ordre) : chutes à 0 PV, montées de niveau, objets magiques ajoutés au sac, dons reçus, intermèdes, mort, retraite.
 * Une ligne annulée ensuite (« Annulé : … ») ne compte pas. Chaque fait porte sa visibilité.
 */
export function factsFromActivity(rows) {
  const out = [];
  const byLabel = new Map(); // libellé (fr ou en) → faits encore annulables, du plus récent au plus ancien
  const remember = (f, lab) => { for (const L of ['fr', 'en']) { const q = lab[L]?.q; if (q) { if (!byLabel.has(q)) byLabel.set(q, []); byLabel.get(q).unshift(f); } } };
  for (const r of Array.isArray(rows) ? rows : []) {
    let det = r?.detail;
    if (typeof det === 'string') { try { det = JSON.parse(det); } catch { det = null; } }
    const at = String(r?.created_at || r?.at || '');
    if (r?.verb === 'character_died' || (r?.verb === 'character_status' && det?.status === 'dead')) { out.push({ key: `death:${r.id}`, kind: 'death', at, vis: 'public' }); continue; }
    if (r?.verb === 'character_status') { if (det?.status === 'retired') out.push({ key: `retired:${r.id}`, kind: 'retired', at, vis: 'public' }); continue; }
    if (r?.verb !== 'character_action') continue;
    const lab = labels(det);
    const fr = lab.fr || null, en = lab.en || null;
    const any = fr || en;
    if (!any) continue;
    // annulation : la ligne annulée la plus récente de même libellé disparaît
    const u = RE.undo.exec(any.q);
    if (u) {
      const list = byLabel.get(u[1].trim());
      const f = list?.find((x) => !x.undone);
      if (f) f.undone = true;
      continue;
    }
    let m;
    let f = null;
    const { q, d } = any;
    if ((m = RE.drop.exec(d)) && Number(m[1]) > 0 && (RE.dmg.test(q) || RE.zero.test(q))) {
      const dm = RE.dmg.exec(q);
      f = { key: `fall:${r.id}`, kind: 'fall', at, vis: 'public', ...(dm ? { damage: Number(dm[1]) } : {}) };
    } else if ((m = RE.level.exec(q)) && Number(m[2]) === Number(m[1]) + 1) {
      f = { key: `level:${m[2]}`, kind: 'level', at, vis: 'public', level: Number(m[2]), from: 'activity' };
    } else if ((fr && RE.giftFr.test(fr.q)) || (en && RE.giftEn.test(en.q))) {
      const a = fr ? RE.giftFr.exec(fr.q) : null, b = en ? RE.giftEn.exec(en.q) : null;
      f = { key: `gift:${r.id}`, kind: 'gift', at, vis: 'sheet', from: (a || b)[1], name: { ...(a ? { fr: a[2] } : {}), ...(b ? { en: b[2] } : {}) }, qty: Number((a || b)[3]) };
    } else if ((fr && RE.addFr.test(fr.q) && fr.d.startsWith(MAGIC_CAT.fr)) || (en && RE.addEn.test(en.q) && en.d.startsWith(MAGIC_CAT.en))) {
      const a = fr ? RE.addFr.exec(fr.q) : null, b = en ? RE.addEn.exec(en.q) : null;
      f = { key: `item:${r.id}`, kind: 'item', at, vis: 'sheet', source: 'sheet', name: { ...(a ? { fr: a[1] } : {}), ...(b ? { en: b[1] } : {}) }, qty: Number((a || b)[2]) };
    } else if ((fr && RE.dtFr.test(fr.q)) || (en && RE.dtEn.test(en.q))) {
      const a = fr ? RE.dtFr.exec(fr.q) : null, b = en ? RE.dtEn.exec(en.q) : null;
      f = { key: `downtime:${r.id}`, kind: 'downtime', at, vis: 'sheet', title: { ...(a ? { fr: a[1] } : {}), ...(b ? { en: b[1] } : {}) }, days: Number((a || b)[2]), ...((a || b)[3] ? { progress: true } : {}) };
    }
    if (!f) continue;
    out.push(f);
    remember(f, lab);
  }
  // une montée de niveau annulée puis refaite : seule la dernière compte (même clé)
  const kept = out.filter((f) => !f.undone);
  const lastLevel = new Map();
  for (const f of kept) if (f.kind === 'level') lastLevel.set(f.key, f);
  return kept.filter((f) => f.kind !== 'level' || lastLevel.get(f.key) === f).map(({ undone: _u, ...f }) => f);
}

// ------------------------------------------------------------ faits tirés de la fiche
/**
 * Faits tirés de la fiche : niveaux (sheet.build.levels, gardés par la création et la montée de niveau guidées), XP
 * (sheet.xpLog), exploits du Panthéon (sheet.deeds, sans date).
 */
export function factsFromSheet(sheet) {
  const s = isObj(sheet) ? sheet : {};
  const out = [];
  for (const l of Array.isArray(s.build?.levels) ? s.build.levels : []) {
    if (!isObj(l) || !Number(l.level)) continue;
    if (l.created) out.push({ key: 'created:sheet', kind: 'created', at: String(l.at || ''), vis: 'public', level: Number(l.level), ...(l.classId ? { classId: String(l.classId) } : {}) });
    else out.push({ key: `level:${Number(l.level)}`, kind: 'level', at: String(l.at || ''), vis: 'public', level: Number(l.level), ...(l.classId ? { classId: String(l.classId) } : {}), ...(l.classLevel ? { classLevel: Number(l.classLevel) } : {}), from: 'build' });
  }
  for (const x of Array.isArray(s.xpLog) ? s.xpLog : []) {
    if (!isObj(x) || !(Number(x.amount) > 0)) continue;
    out.push({ key: `xp:${String(x.id || '').slice(0, 40) || out.length}`, kind: 'xp', at: String(x.at || ''), vis: 'sheet', amount: Math.trunc(Number(x.amount)), reason: txt(x.reason, 200), ...(x.by ? { gm: true } : {}), ...(x.session ? { session: String(x.session) } : {}) });
  }
  (Array.isArray(s.deeds) ? s.deeds : []).forEach((d, i) => {
    const t = txt(typeof d === 'string' ? d : d?.text, 300);
    if (t) out.push({ key: `deed:${i}`, kind: 'deed', at: null, vis: 'sheet', text: t });
  });
  return out;
}

/** Objets magiques du butin publié pris ou portés par le personnage (loot : [{ id, title, data, created_at }]). */
export function factsFromLoot(loot, charId) {
  const out = [];
  for (const l of Array.isArray(loot) ? loot : []) {
    const items = Array.isArray(l?.data?.items) ? l.data.items : [];
    items.forEach((it, i) => {
      if (!isObj(it) || !it.magic || !String(it.name || '').trim()) return;
      const name = String(it.name).trim().slice(0, 80);
      const takes = (Array.isArray(it.taken) ? it.taken : []).filter((t) => t && t.characterId === charId);
      for (const t of takes) out.push({ key: `loot:${l.id}:${i}:${String(t.id || '').slice(0, 20)}`, kind: 'item', at: String(t.at || l.created_at || ''), vis: 'public', source: 'loot', name: { fr: name, en: name }, qty: Math.max(1, Number(t.qty) || 1), lootId: l.id, lootTitle: String(l.title || '').slice(0, 120) });
      if (!takes.length && (it.carrier === charId || it.attuned === charId)) out.push({ key: `loot:${l.id}:${i}`, kind: 'item', at: String(l.created_at || ''), vis: 'public', source: 'loot', name: { fr: name, en: name }, qty: Math.max(1, Number(it.qty) || 1), lootId: l.id, lootTitle: String(l.title || '').slice(0, 120) });
    });
  }
  return out;
}

// ------------------------------------------------------------ construction de la frise
const ms = (iso) => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? t : null; };
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
const itemNames = (f) => [f.name?.fr, f.name?.en].filter(Boolean).flatMap((n) => [fold(n), fold(String(n).replace(/^.*\((.*)\)\s*$/, '$1'))]);
const byTime = (a, b) => {
  const x = ms(a.at), y = ms(b.at);
  if (x !== y) return x === null ? 1 : y === null ? -1 : x - y;
  const k = (KIND_RANK.get(a.kind) ?? 99) - (KIND_RANK.get(b.kind) ?? 99);
  return k || String(a.key).localeCompare(String(b.key));
};

/**
 * Frise d'un personnage pour un lecteur.
 * facts  : faits générés (toutes visibilités) ; o.access : niveau d'accès du lecteur (owner, full, status, name) ;
 * o.manual : sheet.chronicle ; o.off : genres à écarter (module éteint), ex. new Set(['expedition']).
 * → { items: [{ key, kind, at, game?, legend?, hidden?, children: [...] , …données }], hidden: [lignes masquées (joueur
 *    seulement)], counts: { outings, levels, items, gifts, defeated, falls, distinctions, achievements, downtime, manual } }
 */
export function buildChronicle(facts, { access = 'name', manual = null, off = null } = {}) {
  const man = cleanChronicle(manual);
  const owner = access === 'owner';
  const offKinds = off instanceof Set ? off : new Set(Array.isArray(off) ? off : []);
  let list = (Array.isArray(facts) ? facts : []).filter((f) => isObj(f) && f.key && CHRONICLE_KINDS.includes(f.kind) && !offKinds.has(f.kind) && canSee(f.vis, access)).map((f) => ({ ...f }));
  // une même clé n'apparaît qu'une fois (la fiche l'emporte sur l'activité pour un niveau : la classe y est notée)
  const byKey = new Map();
  for (const f of list) {
    const prev = byKey.get(f.key);
    if (!prev || (f.kind === 'level' && f.from === 'build' && prev.from !== 'build')) byKey.set(f.key, f);
  }
  list = [...byKey.values()];
  // expédition et sa soirée : une seule ligne (l'expédition), qui prend la fenêtre et la date en jeu de la soirée
  const sessions = new Map(list.filter((f) => f.kind === 'session').map((f) => [f.id, f]));
  const merged = new Set();
  for (const e of list.filter((f) => f.kind === 'expedition' && f.sessionId)) {
    const s = sessions.get(e.sessionId);
    if (!s) continue;
    e.at = s.at || e.at; e.end = s.end || e.end; e.game = e.game || s.game; e.number = s.number ?? null; e.sessionTitle = s.title || '';
    merged.add(s.key);
  }
  list = list.filter((f) => !merged.has(f.key));
  // objets : la prise d'un objet du butin et son ajout au sac font une seule ligne (celle du butin)
  const loot = list.filter((f) => f.kind === 'item' && f.source === 'loot');
  list = list.filter((f) => {
    if (f.kind !== 'item' || f.source === 'loot') return true;
    const names = new Set(itemNames(f));
    return !loot.some((l) => Math.abs((ms(l.at) ?? 0) - (ms(f.at) ?? 0)) <= SAME_ITEM_MS && itemNames(l).some((n) => names.has(n)));
  });
  // lignes masquées et légendes
  const hiddenKeys = new Set(man.hide);
  const hidden = [];
  for (const f of list) {
    if (man.notes[f.key]) f.legend = man.notes[f.key];
    if (hiddenKeys.has(f.key)) { f.hidden = true; if (owner) hidden.push(f); }
  }
  list = list.filter((f) => !f.hidden);
  // lignes écrites à la main (fiche complète)
  if (canSee('sheet', access)) {
    for (const x of man.add) list.push({ key: `manual:${x.id}`, kind: 'manual', id: x.id, at: `${x.date}T23:59:00.000Z`, date: x.date, text: x.text, vis: 'sheet', ...(x.game ? { game: { text: x.game } } : {}) });
  }
  // chapitres : chaque jalon daté réunit ce qui s'est passé pendant sa fenêtre
  const milestones = list.filter((f) => MILESTONES.includes(f.kind) && ms(f.at) !== null).sort(byTime);
  const bySession = new Map();
  for (const m of milestones) { if (m.kind === 'session') bySession.set(m.id, m); else if (m.sessionId) bySession.set(m.sessionId, m); }
  const parentOf = (f) => {
    if (MILESTONES.includes(f.kind) || f.kind === 'manual' || f.kind === 'deed' || f.kind === 'created') return null;
    if (f.kind === 'xp' && f.session && bySession.has(f.session)) return bySession.get(f.session);
    if ((f.kind === 'distinction' || f.kind === 'combat') && f.sessionId && bySession.has(f.sessionId)) return bySession.get(f.sessionId);
    const t = ms(f.at);
    if (t === null) return null;
    let best = null;
    for (const m of milestones) {
      const a = ms(m.at), b = ms(m.end) ?? a + 6 * 3600 * 1000;
      if (t >= a && t <= b + AFTER_MS) best = m; // le plus récent jalon dont la fenêtre contient la ligne
    }
    return best;
  };
  const top = [];
  const kids = new Map();
  for (const f of list) {
    const p = parentOf(f);
    if (p) {
      if (!f.game && p.game) f.game = p.game;
      if (!kids.has(p.key)) kids.set(p.key, []);
      kids.get(p.key).push(f);
    } else top.push(f);
  }
  const clean = ({ vis: _v, ...f }) => f;
  const items = top.sort(byTime).map((f) => ({ ...clean(f), children: (kids.get(f.key) || []).sort(byTime).map(clean) }));
  const all = list;
  const count = (k) => all.filter((f) => f.kind === k).length;
  const counts = {
    outings: count('expedition') + count('session'), levels: count('level'), items: count('item'), gifts: count('gift'),
    defeated: all.filter((f) => f.kind === 'combat').reduce((n, f) => n + (Array.isArray(f.defeated) ? f.defeated.reduce((t, d) => t + (Number(d.n) || 0), 0) : 0), 0),
    falls: count('fall'), distinctions: count('distinction'), achievements: count('achievement'), downtime: count('downtime'), manual: count('manual'),
  };
  return { v: CHRONICLE_V, items, hidden: hidden.sort(byTime).map(clean), counts };
}

/** Nombre de lignes d'une frise (chapitres et lignes rangées dedans). */
export const chronicleSize = (items) => (Array.isArray(items) ? items : []).reduce((n, f) => n + 1 + (Array.isArray(f.children) ? f.children.length : 0), 0);

/** Les lignes marquantes d'une frise (pour le livre de campagne et le Panthéon) : sans l'XP, au plus max. */
export function highlights(items, max = 40) {
  const out = [];
  for (const f of Array.isArray(items) ? items : []) {
    if (f.kind !== 'xp') out.push({ ...f, children: (f.children || []).filter((c) => c.kind !== 'xp') });
  }
  if (chronicleSize(out) <= max) return out;
  // trop long : les jalons et les lignes à la main d'abord, puis le reste dans l'ordre, jusqu'à max
  let left = max;
  const keep = [];
  for (const f of out) {
    if (left <= 0) break;
    left -= 1;
    const children = [];
    for (const c of f.children) { if (left <= 0) break; if (['combat', 'level', 'item', 'fall', 'death', 'manual', 'distinction'].includes(c.kind)) { children.push(c); left -= 1; } }
    keep.push({ ...f, children });
  }
  return keep;
}

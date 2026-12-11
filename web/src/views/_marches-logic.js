/* MJ et Marches (2.0, chantier H) : logique pure (aucun DOM), testée par test/web/marches.test.js.
   - progression de la campagne (XP ou jalons) ;
   - groupe du soir (QA B-13) : les présents de la soirée, sinon les personnages choisis par le MJ, sinon un personnage
     actif par joueur (le plus récemment joué) ; les autres personnages actifs restent accessibles à part ;
   - proposition d'XP SRD d'un combat (créatures vaincues, XP de leur bloc de statistiques) : une PROPOSITION seulement,
     le MJ saisit l'attribution (SRD 5.2.1 p. 181 : « awarded by the Game Master » ; aucune règle de partage) ;
   - équité des sorties (vision C6, affichage seulement) et rotation du chroniqueur (vision C3) ;
   - brouillon du rapport d'expédition à partir de la matière filtrée par le serveur. */

export const PROGRESSIONS = ['xp', 'milestones'];
/** Réglage de progression : 'xp' (défaut, et toute valeur inconnue) ou 'milestones'. */
export const progressionOf = (settings) => (settings?.progression === 'milestones' ? 'milestones' : 'xp');

/** Fiche en suivi léger (pas de caractéristiques : rien à calculer pour Perception ou Intuition, QA B-18). */
export function isLightSheet(sheet) {
  if (sheet?.tracking === 'light') return true;
  if (sheet?.tracking === 'full') return false;
  return !(Array.isArray(sheet?.classes) && sheet.classes.length);
}

const ts = (x) => Date.parse(x || '') || 0;

/**
 * Groupe du soir pour l'écran du MJ et le budget de rencontre (B-13).
 * chars : personnages de la campagne (GET /characters) ; gmIds : Set des MJ ; live : session en cours (ou null) ;
 * selection : ids choisis par le MJ (préférence de campagne) ou null ; combat : combat en cours (ses personnages
 * joueurs comptent parmi les présents).
 * Renvoie { list, others, source: 'present'|'selected'|'default'|'none' }.
 */
export function partyFor({ chars = [], gmIds = new Set(), live = null, selection = null, combat = null } = {}) {
  const active = chars.filter((c) => c && c.status === 'active' && !gmIds.has(c.ownerId));
  const byId = new Map(active.map((c) => [c.id, c]));
  const pick = (ids) => [...new Set((Array.isArray(ids) ? ids : []).map(String))].map((id) => byId.get(id)).filter(Boolean);
  let list = [], source = 'none';
  // présents : personnages déclarés dans la soirée en cours, et ceux qui sont dans le combat en cours
  const inCombat = combat && combat.status !== 'ended' ? (combat.order || []).filter((x) => x && x.kind === 'pc' && x.characterId).map((x) => x.characterId) : [];
  const present = pick([...(live && live.data?.status !== 'ended' ? live.data?.characters || [] : []), ...inCombat]);
  if (present.length) { list = present; source = 'present'; }
  else if (pick(selection).length) { list = pick(selection); source = 'selected'; }
  else if (active.length) {
    // un personnage actif par joueur : celui que le joueur a choisi (active: true, QA joueur J-39), sinon le plus
    // récemment modifié (en West Marches, chacun peut en avoir plusieurs)
    const best = new Map();
    for (const c of active) { const b = best.get(c.ownerId); if (!b || (c.active && !b.active) || (!!c.active === !!b.active && ts(c.updatedAt) > ts(b.updatedAt))) best.set(c.ownerId, c); }
    list = active.filter((c) => best.get(c.ownerId) === c);
    source = 'default';
  }
  const inList = new Set(list.map((c) => c.id));
  return { list, others: active.filter((c) => !inList.has(c.id)), source };
}

/** Regroupe des personnages par joueur, dans l'ordre d'arrivée : [{ ownerId, ownerName, chars }]. */
export function groupByPlayer(list = [], nameOf = (c) => c.ownerName || '') {
  const out = [];
  const idx = new Map();
  for (const c of list) {
    if (!idx.has(c.ownerId)) { idx.set(c.ownerId, out.length); out.push({ ownerId: c.ownerId, ownerName: nameOf(c), chars: [] }); }
    out[idx.get(c.ownerId)].chars.push(c);
  }
  return out;
}

/** Niveaux d'un groupe (pour le budget de rencontre, SRD p. 201 : budget par personnage selon SON niveau). */
export const levelsOf = (list = []) => list.map((c) => Math.min(20, Math.max(1, Number(c.level) || 1)));

/**
 * Créatures vaincues d'un combat et leur XP (bloc de statistiques du SRD, ou XP saisie d'un PNJ maison de la
 * rencontre lancée). combat : vue du combat (MJ) ; byId : index des monstres SRD ; encounter : entrée de la rencontre.
 * Renvoie { total, lines: [{ name, n, xp }], unknown } (unknown : vaincus sans XP connue, comptés pour 0).
 */
export function defeatedXp(combat, byId = new Map(), encounter = null) {
  const foes = (combat?.order || []).filter((c) => c && c.kind === 'npc');
  const down = foes.filter((c) => (c.hp && Number(c.hp.max) > 0 ? Number(c.hp.current) <= 0 : ['down', 'dead'].includes(c.hpState)));
  const custom = new Map((encounter?.data?.monsters || []).filter((l) => !l.srd && l.xp).map((l) => [String(l.name || '').trim().toLowerCase(), Number(l.xp) || 0]));
  const lines = new Map();
  let total = 0, unknown = 0;
  for (const c of down) {
    const base = String(c.name || '').replace(/\s+\d+$/, '').trim() || c.name || '?';
    const m = c.srd?.id ? byId.get(c.srd.id) : null;
    const xp = m ? Number(m.xp) || 0 : custom.get(base.toLowerCase()) ?? null;
    if (xp === null) unknown++;
    const key = `${base}|${xp ?? '?'}`;
    const cur = lines.get(key) || { name: base, n: 0, xp: xp ?? 0, srd: m ? m.id : null };
    cur.n++;
    lines.set(key, cur);
    total += xp || 0;
  }
  return { total, lines: [...lines.values()], unknown };
}

// ------------------------------------------------------------ expéditions
const STATUS_DONE = 'done';
export const signupsOf = (e) => (Array.isArray(e?.data?.signups) ? e.data.signups.filter((s) => s && s.userId) : []);
/** Date d'une sortie : la date validée, sinon le jour où elle a été terminée. */
export function outingDate(e) {
  const d = e?.data?.date || null;
  const done = e?.data?.doneAt ? String(e.data.doneAt).slice(0, 10) : null;
  // une sortie terminée avant la date prévue a eu lieu le jour où elle a été terminée
  return d && done ? (done < d ? done : d) : d || done;
}

/**
 * Équité des sorties (affichage seulement) : pour chaque personnage actif d'un joueur, le nombre d'expéditions
 * terminées où il était inscrit et la date de la dernière. « Prioritaire » : ceux qui en ont le moins, quand tout le
 * monde n'est pas à égalité. Renvoie [{ characterId, name, ownerId, ownerName, outings, last, priority }] trié
 * (prioritaires d'abord, puis la sortie la plus ancienne).
 */
export function equity(expeditions = [], chars = [], gmIds = new Set()) {
  const active = chars.filter((c) => c && c.status === 'active' && !gmIds.has(c.ownerId));
  const stats = new Map(active.map((c) => [c.id, { outings: 0, last: null }]));
  for (const e of expeditions) {
    if (e?.data?.status !== STATUS_DONE) continue;
    const d = outingDate(e);
    for (const s of signupsOf(e)) {
      const st = stats.get(s.characterId);
      if (!st) continue;
      st.outings++;
      if (d && (!st.last || d > st.last)) st.last = d;
    }
  }
  const counts = active.map((c) => stats.get(c.id).outings);
  const min = counts.length ? Math.min(...counts) : 0;
  const max = counts.length ? Math.max(...counts) : 0;
  return active.map((c) => ({ characterId: c.id, name: c.name, ownerId: c.ownerId, ownerName: c.ownerName || '', ...stats.get(c.id), priority: max > min && stats.get(c.id).outings === min }))
    .sort((a, b) => (b.priority - a.priority) || a.outings - b.outings || String(a.last || '').localeCompare(String(b.last || '')) || a.name.localeCompare(b.name));
}
/** Ids des personnages prioritaires (pour une pastille sur les inscriptions). */
export const priorityIds = (rows = []) => new Set(rows.filter((r) => r.priority).map((r) => r.characterId));

/**
 * Chroniqueur proposé (rotation) parmi les inscrits d'une expédition (hors MJ) : celui qui a écrit le moins de rapports,
 * puis celui dont le dernier rapport est le plus ancien (jamais = le plus ancien), puis l'ordre d'inscription.
 * Renvoie un userId ou null.
 */
export function proposeChronicler(exp, expeditions = [], gmIds = new Set()) {
  const cands = [...new Set(signupsOf(exp).map((s) => s.userId))].filter((u) => !gmIds.has(u));
  if (!cands.length) return null;
  const count = new Map(cands.map((u) => [u, 0]));
  const last = new Map();
  for (const e of expeditions) {
    if (!e || e.id === exp.id) continue;
    const u = e.data?.chronicler?.userId;
    if (!count.has(u)) continue;
    count.set(u, count.get(u) + 1);
    const at = e.data.chronicler.at || e.data.doneAt || '';
    if (!last.has(u) || at > last.get(u)) last.set(u, at);
  }
  return cands.map((u, i) => ({ u, i, n: count.get(u), at: last.get(u) || '' }))
    .sort((a, b) => a.n - b.n || a.at.localeCompare(b.at) || a.i - b.i)[0].u;
}

const link = (id, label) => `[[entry:${id}|${String(label || '').replace(/[[\]|]/g, ' ').trim() || '…'}]]`;
const cleanLine = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/**
 * Brouillon du rapport d'expédition (Markdown), dans la langue du chroniqueur. m : matière du serveur
 * (GET …/expeditions/:id/report-material, déjà filtrée pour le groupe). t : traducteur (clés marches.rep.*),
 * fmtDate(iso) et fmtTime(iso) : formats d'affichage. Renvoie { title, body }.
 */
export function reportDraft(m, { t, fmtDate = (x) => x, fmtTime = () => '', chroniclerName = '', coins = (c) => JSON.stringify(c) } = {}) {
  const e = m?.expedition || {};
  const out = [];
  const meta = [
    chroniclerName ? t('marches.rep.by', { name: chroniclerName }) : '',
    e.date ? t('marches.rep.on', { date: fmtDate(e.date) }) : '',
    m?.session ? t('marches.rep.session', { link: link(m.session.id, m.session.title) }) : '',
  ].filter(Boolean);
  out.push(`${t('marches.rep.expedition', { link: link(e.id, e.title) })}${meta.length ? ` · ${meta.join(' · ')}` : ''}`);
  if (e.party?.length) out.push('', `**${t('marches.rep.party')}** ${e.party.map((p) => (p.character ? `${p.character} (${p.player})` : p.player)).join(', ')}`);
  if (e.goal || e.place) out.push('', `## ${t('marches.rep.goal')}`, [e.goal, e.place ? (e.placeId ? link(e.placeId, e.place) : e.place) : ''].filter(Boolean).join(' — '));
  const feed = (m?.feed || []).filter((x) => cleanLine(x.text));
  out.push('', `## ${t('marches.rep.story')}`);
  if (feed.length) for (const x of feed) out.push(`- ${fmtTime(x.at) ? `${fmtTime(x.at)} — ` : ''}${cleanLine(x.text)}${x.by ? ` *(${x.by})*` : ''}`);
  else out.push(`*${t('marches.rep.storyEmpty')}*`);
  const combats = m?.digest?.combats || [];
  if (combats.length) {
    out.push('', `## ${t('marches.rep.combats')}`);
    for (const c of combats) {
      // « Goblin Warrior (1 sur 4) » quand tous ne sont pas tombés (même règle que le résumé de soirée, B-17 ; QA MJ-16)
      const def = (c.defeated || []).map((d) => (d.of > d.n ? `${d.name} (${t('soir.recap.of', { n: d.n, of: d.of })})` : d.n > 1 ? `${d.name} ×${d.n}` : d.name)).join(', ');
      out.push(`- ${t('marches.rep.line', { name: c.name || t('marches.rep.combat'), text: `${t('marches.rep.rounds', { n: c.rounds || 1 })}${def ? `${t('marches.rep.sep')}${t('marches.rep.defeated', { list: def })}` : ''}` })}`);
    }
  }
  const loot = m?.digest?.loot || [];
  if (loot.length) {
    out.push('', `## ${t('marches.rep.loot')}`);
    for (const l of loot) {
      const items = (l.items || []).map((i) => (Number(i.qty) > 1 ? `${i.name} ×${i.qty}` : i.name)).join(', ');
      const c = l.coins && Object.values(l.coins).some((v) => Number(v) > 0) ? coins(l.coins) : '';
      const what = [c, items].filter(Boolean).join(t('marches.rep.sep'));
      out.push(`- ${what ? t('marches.rep.line', { name: link(l.id, l.title), text: what }) : link(l.id, l.title)}`);
    }
  }
  // suivants (2.9, M12) : ceux de la sortie que le MJ ne cache pas, avec leur sort (morts et départs notés)
  const fl = m?.followers || [];
  if (fl.length) {
    out.push('', `## ${t('fl.rep.title')}`);
    for (const f of fl) {
      const fate = f.status === 'left' && ['fled', 'balked', 'unpaid'].includes(f.endReason) ? t('fl.end.' + f.endReason) : t('fl.st.' + (f.status || 'hired'));
      out.push(`- ${t('marches.rep.line', { name: cleanLine(f.name) || '…', text: `${t('fl.role.' + (f.role || 'other'))}${t('marches.rep.sep')}${fate}` })}`);
    }
  }
  const maps = m?.maps || [];
  if (maps.length) {
    out.push('', `## ${t('marches.rep.maps')}`);
    for (const x of maps) out.push(`- ${t('marches.rep.line', { name: link(x.id, x.title), text: `${t('marches.rep.cells', { n: x.count })}${x.cells?.length ? ` (${x.cells.slice(0, 20).join(', ')}${x.count > 20 ? '…' : ''})` : ''}` })}`);
  }
  const docs = m?.digest?.revealed || [];
  if (docs.length) { out.push('', `## ${t('marches.rep.docs')}`); for (const d of docs) out.push(`- ${link(d.id, d.title)}`); }
  out.push('', `## ${t('marches.rep.notes')}`, `*${t('marches.rep.notesHint')}*`, '');
  return { title: t('marches.rep.titleOf', { title: e.title || '' }).slice(0, 300), body: out.join('\n') };
}

// ------------------------------------------------------------ cibles de bonus (bonus du MJ, effets déclarés d'un objet)
const ABIL = [['str', 'Strength', 'Force'], ['dex', 'Dexterity', 'Dextérité'], ['con', 'Constitution', 'Constitution'], ['int', 'Intelligence', 'Intelligence'], ['wis', 'Wisdom', 'Sagesse'], ['cha', 'Charisma', 'Charisme']];
/** « de Force », « d’Intelligence » (élision devant une voyelle, QA B-22). */
export const deFr = (w) => (/^[aeiouyéèêâîôûh]/i.test(String(w || '')) ? `d’${w}` : `de ${w}`);
const SIMPLE = [
  ['speed', 'Speed', 'Vitesse'], ['ac', 'Armor Class', 'Classe d’armure'], ['init', 'Initiative', 'Initiative'], ['hpMax', 'Hit Point maximum', 'Points de vie maximum'],
  ['attack', 'Weapon attack rolls', 'Jets d’attaque d’arme'], ['damage', 'Weapon damage', 'Dégâts d’arme'], ['saves', 'All saving throws', 'Tous les jets de sauvegarde'],
  ['spellDc', 'Spell save DC', 'DD des sorts'], ['spellAttack', 'Spell attack rolls', 'Jets d’attaque de sort'],
];
const MOVES = [['climb', 'Climb Speed', 'Vitesse d’escalade'], ['swim', 'Swim Speed', 'Vitesse de nage'], ['fly', 'Fly Speed', 'Vitesse de vol'], ['burrow', 'Burrow Speed', 'Vitesse de creusement']];
const PASS = [['perception', 'Passive Perception', 'Perception passive'], ['insight', 'Passive Insight', 'Intuition passive'], ['investigation', 'Passive Investigation', 'Investigation passive']];
/**
 * Cibles proposées : [{ id, en, fr, group }] (group : 'base' | 'save' | 'skill' | 'passive' | 'speed' | 'resist').
 * kind 'gm' : cibles acceptées par l'endpoint des bonus du MJ (services/bonuses.js, sans résistance) ;
 * kind 'item' : effets déclarés d'un objet (moteur, bonuses.js : résistances comprises, sans vitesses spéciales).
 * skills : liste SKILLS ({ id, en, fr }) ; damageTypes : DAMAGE_TYPES.
 */
export function bonusTargets(kind = 'gm', { skills = [], damageTypes = [] } = {}) {
  const out = SIMPLE.map(([id, en, fr]) => ({ id, en, fr, group: 'base' }));
  if (kind === 'gm') out.splice(1, 0, ...MOVES.map(([id, en, fr]) => ({ id: `speed.${id}`, en, fr, group: 'speed' })));
  out.push(...ABIL.map(([id, en, fr]) => ({ id: `save.${id}`, en: `${en} saving throw`, fr: `Jet de sauvegarde ${deFr(fr)}`, group: 'save' })));
  out.push(...skills.map((s) => ({ id: `skill.${s.id}`, en: s.en, fr: s.fr, group: 'skill' })));
  out.push(...PASS.map(([id, en, fr]) => ({ id: `passive.${id}`, en, fr, group: 'passive' })));
  if (kind === 'item') out.push(...damageTypes.map((d) => ({ id: `resist.${d.id}`, en: `Resistance (${d.en})`, fr: `Résistance (${d.fr})`, group: 'resist' })));
  return out;
}
/**
 * Libellé d'une cible ({ en, fr }), même inconnue (texte brut). Une vitesse spéciale (speed.swim…) a son libellé du SRD
 * même hors de la liste proposée (effet déclaré d'un objet par l'API ou Claude, QA MJ-27).
 */
export function targetName(id, list) {
  const x = (list || []).find((t) => t.id === id);
  if (x) return { en: x.en, fr: x.fr };
  const mv = /^speed\.(\w+)$/.exec(String(id || ''));
  const m = mv && MOVES.find(([k]) => k === mv[1]);
  if (m) return { en: m[1], fr: m[2] };
  return { en: String(id || ''), fr: String(id || '') };
}
/** Valeur d'un effet déclaré : « +1 », ou une vitesse « +30 ft » (anglais) / « +9 m » (français, 1 pied = 0,3 m). */
export function effectValue(target, value, lang = 'fr') {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value ?? '');
  const sign = n >= 0 ? '+' : '−';
  if (/^speed(\.|$)/.test(String(target || ''))) return lang === 'en' ? `${sign}${Math.abs(n)} ft` : `${sign}${String(Math.round(Math.abs(n) * 0.3 * 10) / 10).replace('.', ',')} m`;
  return `${sign}${Math.abs(n)}`;
}

// ------------------------------------------------------------ notifications (XP du MJ, jalons, chronique, bonus du MJ)
export const MARCHES_NOTIFS = ['xp_award', 'milestone', 'chronicle', 'gm_bonus'];
/** Texte d'une notification « Marches » ({ title, body }) ; payload.title est déjà dans la langue du destinataire. */
export function marchesNotif(n, t) {
  const p = n?.payload || {};
  const body = String(p.title || '');
  switch (n?.kind) {
    // 4.0 (table-joueurs) : XP de groupe déclarée par un joueur (jamais « du MJ »)
    case 'xp_award': return p.declared ? { title: t(p.action === 'removed' ? 'tj.xp.notifRemoved' : p.levelUpAvailable ? 'tj.xp.notifLevel' : 'tj.xp.notif', { by: p.by || '' }), body }
      : { title: t(p.action === 'removed' ? 'marches.notif.xpRemoved' : p.levelUpAvailable ? 'marches.notif.xpLevel' : 'marches.notif.xp'), body };
    case 'milestone': return { title: t('marches.notif.milestone'), body };
    case 'chronicle': return p.action === 'published' ? { title: t('marches.notif.report'), body: [body, p.by].filter(Boolean).join(' — ') } : { title: t('marches.notif.chronicler'), body };
    case 'gm_bonus': return { title: t(p.action === 'removed' ? 'marches.notif.bonusRemoved' : 'marches.notif.bonus'), body: [p.name, body].filter(Boolean).join(' — ') };
    default: return null;
  }
}
/** Où mène une notification « Marches » : { view, id } ou null. */
export function marchesTarget(n) {
  const p = n?.payload || {};
  if (['xp_award', 'milestone', 'gm_bonus'].includes(n?.kind)) return { view: 'fiche', id: p.characterId || null };
  if (n?.kind === 'chronicle') return p.action === 'published' && p.entryId ? { view: 'wiki', id: p.entryId } : { view: 'expeditions', id: null };
  return null;
}

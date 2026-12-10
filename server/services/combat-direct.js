// Combat en direct (3.0, lot 4 « En direct », chantier combat-direct) : opérations du combat partagé appelées par
// services/combat.js op(), et leur part de la vue projetée (vueDirecte).
// MJ2 — tour de monstre en un geste :
//   monsterAct { id, action, targets, mode?, count?, d20?, type?, distance? } : action du bloc de stats de la créature
//     (shared/attaque-monstre.js). Attaque : le serveur lance l'attaque contre la CA de chaque cible, les dégâts (dés
//     doublés sur un 20 naturel) et les applique : PNJ du meneur (immunités, résistances, vulnérabilités du bloc, PV
//     temporaires, concentration) tout de suite ; créature d'un personnage et suivant (que le MJ touche déjà depuis le
//     combat) sur leur fiche ; personnage joueur : un « coup reçu » attend (s.hits) que SON joueur le subisse (hitTake)
//     ou y réagisse (react). Effet à sauvegarde : dégâts de zone (op « zone » existante). Capacité : notée. Dépenses
//     (action légendaire, Recharge, usages par jour) vérifiées avant les dés, rendues à l'annulation.
//   monsterCast { id, spell, level? } : sort d'une créature (usages, emplacements), fenêtre de Contresort pour les joueurs.
//   monsterUndo { act } : annule un des cinq derniers gestes (PV rendus par écart, concentration, dépenses ; coups pas
//     encore subis retirés ; un coup déjà subi se rend depuis la fiche de son joueur, par sa propre annulation).
//   hpMany { items: [{ id, damage? | hp? }] } : dégâts (PV temporaires d'abord) ou soins sur plusieurs créatures en un
//     geste (grille d'un groupe, glisser sur une sélection).
// JO3 — réactions proposées hors tour : occasions créées ici (coup reçu, sort lancé à portée de vue, créature hostile qui
//   sort de l'allonge d'un personnage sur le plateau), réactions possibles lues par le moteur (shared/rules/reactions.js)
//   sur la fiche ; une proposition vit OFFRE_MS puis s'efface ; jamais appliquée sans le geste du joueur :
//   react { offer, choice: 'accept'|'decline', option? }, hitTake { hit }, hitBack { hit } (annulation du joueur).
// Visibilité (vueDirecte) : un joueur ne voit que SES coups et SES propositions ; le MJ voit les gestes, les coups en
// attente et les sorts ; un meneur qui n'est pas MJ, ceux de ses propres gestes.
import { newId, now, clock } from '../lib/ids.js';
import { AppError, bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { str, int, oneOf } from '../lib/validate.js';
import { parseJson, toJson } from '../db/index.js';
import { randomInt } from '../lib/hasard.js';
import { applyAction, rulesSync } from './characters.js';
import { getRef } from './homebrew.js';
import * as srd from './srd.js';
import * as followersSvc from './followers.js';
import * as rollrequests from './rollrequests.js';
import { onTokenMoved } from './board.js';
import { gridOf } from './vision.js';
import { DAMAGE_TYPES } from '../../shared/i18n-terms.js';
import { RULESETS, rulesetId } from '../../shared/rulesets.js';
import { actionsDuBloc, jetAttaque, touche, partiesDegats, degatsCreature, appliquerPv, TOUR_LIMITES } from '../../shared/attaque-monstre.js';
import { reactionsPossibles, REACTIONS } from '../../shared/rules/reactions.js';
import { sortiesAllonge, allongeCases } from '../../shared/occasions.js';
import { legendaryCost, baseName, saveBonus } from '../../shared/monsteruses.js';
import { nomCapacite } from '../../shared/srd-fr.js';
import { kitCombat } from './combat.js'; // cycle voulu : utilisé seulement à l'appel, jamais au chargement

/** Durée d'une proposition de réaction (le joueur a le temps de lire, la table n'attend pas). */
export const OFFRE_MS = 30_000;
export const DIRECT_LIMITES = Object.freeze({ coups: 24, offres: 24, sorts: 5, lot: 40 });
export const DIRECT_OPS = Object.freeze(['monsterAct', 'monsterCast', 'monsterUndo', 'hpMany', 'hitTake', 'hitBack', 'react']);
const de = (n) => randomInt(1, Math.max(1, n) + 1);
const langOf = (actor) => (actor.user?.lang === 'en' ? 'en' : 'fr');
const TYPES = DAMAGE_TYPES.map((d) => d.id);
const norm = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
const isoDans = (ms) => new Date(clock() + ms).toISOString();

// ------------------------------------------------------------ journal (codes rédigés à la lecture, langue du lecteur)
const MODN = { imm: ['immunité', 'immune'], res: ['résistance', 'resistance'], vul: ['vulnérabilité', 'vulnerable'] };
const modTxt = (k, lang) => (MODN[k] ? ` (${MODN[k][lang === 'en' ? 1 : 0]})` : '');
const rx = (id, lang) => { const r = REACTIONS[id]; return r ? (lang === 'en' ? r.en : `${r.en} (${r.fr})`) : String(id || '?'); };
const quiFr = (n) => n || 'Une créature', quiEn = (n) => n || 'A creature';
const CS = { fr: 'Counterspell (Contresort)', en: 'Counterspell' };
export const LOG_DIRECT = {
  fr: {
    atk: (p) => `${quiFr(p.name)} → ${p.target} (${p.whatFr || p.what}) : ${p.total}${p.ac != null ? ` contre CA ${p.ac}` : ''}, ${p.crit ? 'coup critique' : p.hit ? 'touché' : 'raté'}${p.hit ? (p.due != null ? `, ${p.due} dégâts à subir` : `, −${Math.abs(Number(p.delta) || 0)} PV${modTxt(p.mod, 'fr')}`) : ''}`,
    act: (p) => `${quiFr(p.name)} : ${p.whatFr || p.what}`,
    atkUndo: (p) => `${quiFr(p.name)} : ${p.whatFr || p.what} annulé${p.left ? ` (${p.left} coup${p.left > 1 ? 's' : ''} déjà subi${p.left > 1 ? 's' : ''} : à rendre depuis la fiche)` : ''}`,
    cast: (p) => `${quiFr(p.name)} lance ${p.spell}${p.level ? ` (niveau ${p.level})` : ''}`,
    react: (p) => `${p.name} : ${rx(p.r, 'fr')} (réaction)${p.r === 'shield' ? ', l’attaque rate' : p.n != null ? `, dégâts ${p.avant} → ${p.n}` : p.target ? `, contre ${p.target}` : ''}`,
    countered: (p) => (p.ok === true ? `${p.name} contre ${p.spell} (${CS.fr})${p.roll != null ? ` : ${p.how === 'save' ? 'Constitution ' : ''}${p.roll} contre DD ${p.dc}` : ''}`
      : p.ok === false ? `${p.spell} résiste au ${CS.fr} de ${p.name} (${p.how === 'save' ? 'Constitution ' : ''}${p.roll} contre DD ${p.dc})`
        : `${p.name} tente de contrer ${p.spell} (${CS.fr}) : au MJ de trancher`),
    hitTake: (p) => `${p.name} subit ${p.n} dégâts (${p.whatFr || p.what})`,
  },
  en: {
    atk: (p) => `${quiEn(p.name)} → ${p.target} (${p.what}): ${p.total}${p.ac != null ? ` vs AC ${p.ac}` : ''}, ${p.crit ? 'critical hit' : p.hit ? 'hit' : 'miss'}${p.hit ? (p.due != null ? `, ${p.due} damage to take` : `, −${Math.abs(Number(p.delta) || 0)} HP${modTxt(p.mod, 'en')}`) : ''}`,
    act: (p) => `${quiEn(p.name)}: ${p.what}`,
    atkUndo: (p) => `${quiEn(p.name)}: ${p.what} undone${p.left ? ` (${p.left} hit${p.left > 1 ? 's' : ''} already taken: restore from the sheet)` : ''}`,
    cast: (p) => `${quiEn(p.name)} casts ${p.spell}${p.level ? ` (level ${p.level})` : ''}`,
    react: (p) => `${p.name}: ${rx(p.r, 'en')} (reaction)${p.r === 'shield' ? ', the attack misses' : p.n != null ? `, damage ${p.avant} → ${p.n}` : p.target ? `, against ${p.target}` : ''}`,
    countered: (p) => (p.ok === true ? `${p.name} counters ${p.spell} (${CS.en})${p.roll != null ? `: ${p.how === 'save' ? 'Constitution ' : ''}${p.roll} vs DC ${p.dc}` : ''}`
      : p.ok === false ? `${p.spell} resists ${p.name}’s ${CS.en} (${p.how === 'save' ? 'Constitution ' : ''}${p.roll} vs DC ${p.dc})`
        : `${p.name} tries to counter ${p.spell} (${CS.en}): the GM decides`),
    hitTake: (p) => `${p.name} takes ${p.n} damage (${p.what})`,
  },
};

// ------------------------------------------------------------ lecture
function ficheDe(ctx, campaignId, characterId) {
  const r = ctx.db.prepare('SELECT id, owner_id, sheet FROM characters WHERE id = ? AND campaign_id = ?').get(characterId, campaignId);
  return r ? parseJson(r.sheet) : null;
}
/** Bloc de stats d'un combattant du meneur (version de règles de la campagne ou contenu maison), ou null. */
function blocDe(ctx, actor, c) {
  if (!c?.srd?.id) return null;
  try { return getRef(ctx, { ...actor, isGm: true }, 'monstre', c.srd.id)?.item || null; } catch { return null; }
}
/** Bloc d'une cible pour ses immunités, résistances et vulnérabilités (comme les dégâts de zone). */
function blocCible(ctx, actor, c, K) {
  if (c.creature) return K.creatureOf(ctx, actor.campaignId, c).cr?.stats || null;
  if (c.follower) return followersSvc.blockOf(ctx, actor.campaignId, c.follower.id);
  return blocDe(ctx, actor, c);
}
/** CA d'une cible (null : inconnue, l'attaque est tenue pour touchée et le journal le dit). */
function caDe(ctx, actor, c, K) {
  if (c.kind === 'pc' && c.characterId) { const sh = ficheDe(ctx, actor.campaignId, c.characterId); return sh ? K.sheetAc(sh) : null; }
  if (c.creature) { const cr = K.creatureOf(ctx, actor.campaignId, c).cr; return cr?.ac ?? null; }
  if (c.follower) return followersSvc.combatView(ctx, { ...actor, isGm: true }, c).ac ?? null;
  return c.ac ?? null;
}
/** Le meneur de cette créature : le MJ, ou le meneur du combat qui l'a ajoutée (comme le suivi « monster »). */
function mener(actor, row, c, K) {
  if (!(actor.isGm || (K.canDrive(actor, row) && c.addedBy === actor.userId))) throw forbidden('Seul le meneur du combat peut faire ça.');
}

// ------------------------------------------------------------ écriture
function ecrire(ctx, row, s) {
  nettoyer(s);
  if (s.log.length > 200) s.log = s.log.slice(-200);
  const r = ctx.db.prepare('UPDATE combats SET state = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?').run(toJson(s), now(), row.id, row.version);
  if (!r.changes) throw conflict('Le combat a changé entre-temps.');
}
/** Modifie l'état FRAIS du combat (après une écriture sur une fiche, qui a pu le republier) ; 4 essais. */
function surFrais(ctx, id, fn) {
  for (let i = 0; i < 4; i++) {
    const row = ctx.db.prepare('SELECT * FROM combats WHERE id = ?').get(id);
    if (!row) return false;
    const s = parseJson(row.state, {});
    s.order ||= []; s.log ||= [];
    if (fn(s, row) === false) return false;
    nettoyer(s);
    if (s.log.length > 200) s.log = s.log.slice(-200);
    const r = ctx.db.prepare('UPDATE combats SET state = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?').run(toJson(s), now(), id, row.version);
    if (r.changes) return true;
  }
  throw conflict('Le combat change trop vite : réessaie.');
}
/** Propositions répondues ou expirées depuis une minute, coups et sorts au-delà des limites : retirés. */
function nettoyer(s) {
  const t = clock();
  if (Array.isArray(s.offers)) s.offers = s.offers.filter((o) => !o.done && Date.parse(o.until) + 60_000 > t).slice(-DIRECT_LIMITES.offres);
  if (Array.isArray(s.hits)) {
    const pending = s.hits.filter((h) => h.taken == null), done = s.hits.filter((h) => h.taken != null);
    s.hits = [...done.slice(-(DIRECT_LIMITES.coups)), ...pending].sort((a, b) => String(a.t).localeCompare(String(b.t))).slice(-DIRECT_LIMITES.coups * 2);
  }
  if (Array.isArray(s.casts)) s.casts = s.casts.slice(-DIRECT_LIMITES.sorts);
}
const ligne = (s, actor, code, p, secret = false, by = actor.userId) => s.log.push({ t: now(), code, p, by, ...(secret ? { secret: true } : {}) });

/**
 * Nom français officiel d'une capacité d'un monstre du SRD 5.2.1 (« Scimitar » → « Cimeterre »), pour le journal lu en
 * français (finitions-b) ; null quand la fiche n'a pas de texte français rangé dans le même ordre (le nom anglais reste).
 */
function nomFrCapacite(ctx, actor, c, bloc, a) {
  if (!c?.srd?.id || !bloc) return null;
  try {
    const rec = srd.withVf(ctx, 'monstre', { ...bloc, id: c.srd.id }, { ruleset: srd.rulesetFor(ctx, actor.campaignId), lang: 'fr' });
    if (!rec?.vf) return null;
    const fr = nomCapacite('fr', rec, a.liste, a.nom);
    return fr && fr !== a.nom ? baseName(fr) || fr : null;
  } catch { return null; }
}

// ------------------------------------------------------------ dépenses d'une créature (suivi « mon » de la 2.3)
function depenseDe(c, a) {
  const m = c.mon, dep = {};
  if (!m) return dep;
  const nom = norm(baseName(a.nom));
  if (a.liste === 'la' && m.la) {
    const cost = legendaryCost(a.nom);
    if (m.la.left < cost) throw bad('Plus d’action légendaire avant son prochain tour.', 'no_legendary');
    dep.la = cost;
  }
  const r = (m.rech || []).find((x) => norm(x.name) === nom);
  if (r) { if (!r.ready) throw bad(`${r.name} : pas encore rechargée.`, 'not_recharged'); dep.rech = r.k; }
  const u = (m.uses || []).find((x) => norm(x.name) === nom);
  if (u) { if (!(u.left > 0)) throw bad('Plus d’usage aujourd’hui.', 'no_use'); dep.use = u.k; }
  return dep;
}
function payer(s, actor, c, dep, what) {
  const m = c?.mon;
  if (!m || !dep) return;
  if (dep.la && m.la) { m.la.left = Math.max(0, m.la.left - dep.la); ligne(s, actor, 'legendary', { name: c.name, what, left: m.la.left, max: m.la.max }, true); }
  const r = dep.rech && (m.rech || []).find((x) => x.k === dep.rech);
  if (r) { r.ready = false; ligne(s, actor, 'used', { name: c.name, what: r.name }, true); }
  for (const k of [dep.use, dep.slot].filter(Boolean)) {
    const u = (m.uses || []).find((x) => x.k === k);
    if (u) { u.left = Math.max(0, u.left - 1); ligne(s, actor, 'use', { name: c.name, what: u.name, left: u.left, max: u.max }, true); }
  }
}
function rendre(c, dep) {
  const m = c?.mon;
  if (!m || !dep) return;
  if (dep.la && m.la) m.la.left = Math.min(m.la.max, m.la.left + dep.la);
  const r = dep.rech && (m.rech || []).find((x) => x.k === dep.rech);
  if (r) r.ready = true;
  for (const k of [dep.use, dep.slot].filter(Boolean)) { const u = (m.uses || []).find((x) => x.k === k); if (u) u.left = Math.min(u.max, u.left + 1); }
}

// ------------------------------------------------------------ propositions de réaction
const slim = (o) => ({ id: o.id, en: o.en, fr: o.fr, effet: o.effet, ...(o.gain != null ? { gain: o.gain } : {}) });
function proposer(s, base, options) {
  if (!options.length) return null;
  const o = { id: newId(8), ...base, options: options.map(slim), until: isoDans(OFFRE_MS), t: now() };
  (s.offers ||= []).push(o);
  return o;
}

// ------------------------------------------------------------ MJ2 : tour de monstre en un geste
async function monsterAct(ctx, actor, row, s, args) {
  const K = kitCombat();
  const find = (cid) => { const c = s.order.find((x) => x.id === cid); if (!c) throw notFound('Combattant introuvable.'); return c; };
  const c = find(String(args.id ?? ''));
  if (c.kind === 'pc' || c.creature || c.follower) throw bad('Ce combattant n’est pas une créature du meneur.', 'not_monster');
  mener(actor, row, c, K);
  const bloc = blocDe(ctx, actor, c);
  if (!bloc) throw bad('Pas de bloc de stats pour cette créature : lie-la à un monstre du SRD ou du contenu maison.', 'no_block');
  if (!c.mon && c.srd) c.mon = K.trackerFor(ctx, actor, c.srd.id) || undefined;
  const actions = actionsDuBloc(bloc);
  const key = String(args.action ?? '');
  const a = actions.find((x) => x.k === key) || actions.find((x) => norm(x.nom) === norm(key) || norm(baseName(x.nom)) === norm(key));
  if (!a) throw notFound('Action introuvable dans le bloc de stats.');
  const dep = depenseDe(c, a);
  const lang = langOf(actor);
  const whatFr = nomFrCapacite(ctx, actor, c, bloc, a);
  /** @type {Record<string, any>} */
  const act = { id: newId(8), t: now(), by: actor.userId, cid: c.id, name: c.name, what: baseName(a.nom) || a.nom, ...(whatFr ? { whatFr } : {}), k: a.k, genre: a.genre, dep, secret: !!c.hidden, lignes: [] };
  if (a.genre === 'zone') {
    // effet à sauvegarde : les dégâts de zone existants (jet de dégâts, sauvegardes des créatures, demande de jet aux
    // personnages) ; rien n'est appliqué avant « zoneApply », le meneur corrige d'abord une sauvegarde
    const z = a.zone;
    await K.op(ctx, actor, row.id, 'zone', { targets: args.targets, name: act.what, ab: z.ab, dc: z.dc, type: args.type || z.type || null, half: z.half, ...(z.expr ? { expr: z.expr } : { given: 0 }) });
    surFrais(ctx, row.id, (fs) => {
      const fc = fs.order.find((x) => x.id === c.id);
      const last = [...(fs.zones || [])].reverse().find((x) => x.by === actor.userId && !x.applied) || [...(fs.zones || [])].reverse().find((x) => x.by === actor.userId);
      act.zone = last?.id || null;
      if (fc) { if (!fc.mon && c.mon) fc.mon = c.mon; payer(fs, actor, fc, dep, act.what); }
      fs.acts = [...(fs.acts || []), act].slice(-TOUR_LIMITES.garde);
    });
    K.publish(ctx, actor.campaignId, row.id, 'updated');
    return K.get(ctx, actor, row.id);
  }
  if (a.genre === 'autre') {
    ligne(s, actor, 'act', { name: c.name, what: act.what, ...(whatFr ? { whatFr } : {}) }, !!c.hidden);
    payer(s, actor, c, dep, act.what);
    s.acts = [...(s.acts || []), act].slice(-TOUR_LIMITES.garde);
    ecrire(ctx, row, s);
    K.publish(ctx, actor.campaignId, row.id, 'updated');
    return K.get(ctx, actor, row.id);
  }
  // attaque : une ou plusieurs cibles, « count » attaques contre chacune (Multiattaque lue dans le bloc pour une cible)
  const ids = Array.isArray(args.targets) ? [...new Set(args.targets.map(String))] : [];
  if (!ids.length || ids.length > TOUR_LIMITES.cibles) throw bad(`Choisis entre 1 et ${TOUR_LIMITES.cibles} cibles.`, 'targets');
  const cibles = ids.map(find);
  if (cibles.some((x) => x.id === c.id)) throw bad('Une créature ne s’attaque pas elle-même.', 'targets');
  const mode = args.mode ? oneOf(args.mode, ['adv', 'dis'], { name: 'mode' }) : null;
  const fois = args.count !== undefined && args.count !== null && args.count !== '' ? int(args.count, { min: 1, max: TOUR_LIMITES.repetitions, name: 'nombre' }) : ids.length === 1 ? a.fois : 1;
  const given = (Array.isArray(args.d20) ? args.d20 : []).slice(0, TOUR_LIMITES.cibles * TOUR_LIMITES.repetitions * 2).map((v) => int(v, { min: 1, max: 20, name: 'd20' }));
  const type = args.type ? oneOf(args.type, TYPES, { name: 'type' }) : null;
  const distance = a.att.k === 'ranged' ? 'ranged' : a.att.k === 'both' && args.distance === 'ranged' ? 'ranged' : 'melee';
  let gi = 0;
  const d20 = (n) => (gi < given.length ? given[gi++] : de(n));
  const sheetHits = [];
  const round = s.round || 1;
  for (const cible of cibles) {
    const ca = caDe(ctx, actor, cible, K);
    for (let i = 0; i < fois; i++) {
      const jet = jetAttaque(a.att.hit, { mode, rng: d20 });
      const ok = touche(jet, ca);
      /** @type {Record<string, any>} */
      const l = { cible: cible.id, nom: cible.name, jet: { d20s: jet.d20s, nat: jet.nat, total: jet.total, crit: jet.crit }, ca: ca ?? null, touche: ok };
      /** @type {Record<string, any>} */
      const p = { name: c.name, target: cible.name, what: act.what, ...(whatFr ? { whatFr } : {}), total: jet.total, ac: ca ?? null, hit: ok, crit: ok && jet.crit };
      let secret = !!c.hidden || !!cible.hidden;
      if (ok) {
        let parts = partiesDegats(a.att, { crit: jet.crit, rng: de, lang });
        if (type) parts = parts.map((x) => (x.type ? x : { ...x, type }));
        l.parts = parts.map((x) => ({ n: x.n, type: x.type, detail: x.detail }));
        if (cible.kind === 'pc' && cible.characterId) {
          // personnage joueur : rien sur sa fiche sans lui ; le coup attend, avec les réactions que sa fiche permet
          const n = parts.reduce((t, x) => t + x.n, 0);
          const h = { id: newId(8), act: act.id, characterId: cible.characterId, ownerId: cible.ownerId || null, name: cible.name, from: c.hidden ? null : c.name, what: act.what, ...(whatFr ? { whatFr } : {}), total: jet.total, nat: jet.nat, crit: jet.crit, ca: ca ?? null, parts: parts.map((x) => ({ n: x.n, type: x.type })), n, t: now(), round, taken: null };
          (s.hits ||= []).push(h);
          l.coup = h.id; l.du = n; p.due = n;
          const sheet = ficheDe(ctx, actor.campaignId, cible.characterId);
          const options = sheet && !s.reacted?.[cible.characterId] ? reactionsPossibles(sheet, { type: 'attaque', total: jet.total, nat: jet.nat, crit: jet.crit, ca, touche: true, distance, parts: h.parts }) : [];
          const o = proposer(s, { kind: 'attaque', hit: h.id, ownerId: h.ownerId, characterId: h.characterId, name: h.name, from: h.from, what: h.what, total: jet.total, ca: ca ?? null, n }, options);
          if (o) l.offre = o.id;
        } else if (cible.creature || cible.follower) {
          // créature d'un personnage, suivant : ses résistances (bloc figé), dégâts écrits sur sa fiche après le combat
          const dc = degatsCreature(parts, blocCible(ctx, actor, cible, K));
          l.pris = dc.total; p.delta = -dc.total;
          const mod = dc.parts.find((x) => x.mod)?.mod; if (mod) p.mod = mod;
          if (dc.total > 0) sheetHits.push({ c: cible, n: dc.total });
        } else if (cible.hp) {
          // PNJ du meneur : résistances de son bloc, PV temporaires d'abord, concentration
          const dc = degatsCreature(parts, blocCible(ctx, actor, cible, K));
          const conc = cible.mon?.conc ? { ...cible.mon.conc } : null;
          const ap = appliquerPv(cible.hp, dc.total);
          cible.hp = { ...ap.hp };
          l.pris = dc.total; l.perdus = ap.perdus; l.temp = ap.temp; if (conc) l.concAvant = conc;
          p.delta = -ap.perdus;
          const mod = dc.parts.find((x) => x.mod)?.mod; if (mod) p.mod = mod;
          secret = secret || !cible.showHp;
          const cl = K.concAfterDamage(cible, dc.total);
          if (cl) { act.extra = (act.extra || 0) + 1; s.log.push({ t: now(), code: cl[0], p: cl[1], by: actor.userId, secret: true }); }
        }
      }
      ligne(s, actor, 'atk', p, secret);
      act.lignes.push(l);
    }
  }
  payer(s, actor, c, dep, act.what);
  s.acts = [...(s.acts || []), act].slice(-TOUR_LIMITES.garde);
  ecrire(ctx, row, s);
  for (const h of sheetHits) {
    if (h.c.follower) { try { followersSvc.fromCombat(ctx, actor, h.c.follower.id, { damage: h.n }, { trusted: true }); } catch { /* suivant retiré */ } continue; }
    try { await applyAction(ctx, actor, h.c.creature.charId, 'creatureHp', { id: h.c.creature.id, op: 'damage', amount: h.n }); } catch { /* fiche refusée */ }
  }
  K.publish(ctx, actor.campaignId, row.id, 'updated');
  return K.get(ctx, actor, row.id);
}

/** Sort d'une créature : usages et emplacements dépensés, ligne au journal, fenêtre de Contresort pour les joueurs. */
function monsterCast(ctx, actor, row, s, args) {
  const K = kitCombat();
  const c = s.order.find((x) => x.id === String(args.id ?? ''));
  if (!c) throw notFound('Combattant introuvable.');
  if (c.kind === 'pc' || c.creature || c.follower) throw bad('Ce combattant n’est pas une créature du meneur.', 'not_monster');
  mener(actor, row, c, K);
  if (!c.mon && c.srd) c.mon = K.trackerFor(ctx, actor, c.srd.id) || undefined;
  const asked = str(args.spell ?? '', { min: 1, max: 80, name: 'sort' });
  const known = (c.mon?.spells || []).find((x) => norm(x) === norm(asked));
  const spell = known || asked;
  // niveau du sort : celui donné, sinon la fiche du sort dans la version de règles de la campagne
  let level = args.level !== undefined && args.level !== null && args.level !== '' ? int(args.level, { min: 0, max: 9, name: 'niveau' }) : null;
  if (level === null) {
    const ruleset = srd.rulesetFor(ctx, actor.campaignId);
    const hit = srd.search(ctx, spell, { kind: 'sort', limit: 3, ruleset }).find((x) => norm(x.en) === norm(spell) || norm(x.fr) === norm(spell));
    const rec = hit ? srd.get(ctx, 'sort', hit.id, { ruleset }) : null;
    if (rec && Number.isFinite(Number(rec.lvl))) level = Number(rec.lvl);
  }
  const dep = {};
  const u = (c.mon?.uses || []).find((x) => norm(x.name) === norm(spell) || norm(x.name).split(/,\s*/).includes(norm(spell)));
  if (u) { if (!(u.left > 0)) throw bad('Plus d’usage aujourd’hui.', 'no_use'); dep.use = u.k; }
  if (level) { const slot = (c.mon?.uses || []).find((x) => x.name === `slot:${level}`); if (slot) { if (!(slot.left > 0)) throw bad('Plus d’emplacement de ce niveau.', 'no_slot'); dep.slot = slot.k; } }
  const cast = { id: newId(8), cid: c.id, name: c.name, spell, level, t: now(), until: isoDans(OFFRE_MS), result: null };
  s.casts = [...(s.casts || []), cast];
  ligne(s, actor, 'cast', { name: c.name, spell, ...(level ? { level } : {}) }, !!c.hidden);
  payer(s, actor, c, dep, spell);
  // personne ne contre ce qu'il ne voit pas : pas de proposition pour une créature cachée
  if (!c.hidden) {
    for (const pc of s.order) {
      if (pc.kind !== 'pc' || !pc.characterId) continue;
      const sheet = ficheDe(ctx, actor.campaignId, pc.characterId);
      const options = sheet && !s.reacted?.[pc.characterId] ? reactionsPossibles(sheet, { type: 'sort' }) : [];
      proposer(s, { kind: 'sort', cast: cast.id, ownerId: pc.ownerId || null, characterId: pc.characterId, name: pc.name, from: c.name, what: spell, ...(level !== null ? { level } : {}) }, options);
    }
  }
  s.acts = [...(s.acts || []), { id: newId(8), t: now(), by: actor.userId, cid: c.id, name: c.name, what: spell, genre: 'sort', cast: cast.id, dep, secret: !!c.hidden, lignes: [] }].slice(-TOUR_LIMITES.garde);
  ecrire(ctx, row, s);
  K.publish(ctx, actor.campaignId, row.id, 'updated');
  return K.get(ctx, actor, row.id);
}

/** Annule un geste du tour de monstre (les cinq derniers) : PV par écart, concentration, dépenses, coups en attente. */
async function monsterUndo(ctx, actor, row, s, args) {
  const K = kitCombat();
  const a = (s.acts || []).find((x) => x.id === String(args.act ?? ''));
  if (!a) throw notFound('Geste introuvable (trop ancien ou déjà annulé).');
  if (!(actor.isGm || a.by === actor.userId)) throw forbidden('Seul le meneur du combat peut faire ça.');
  const c = s.order.find((x) => x.id === a.cid);
  if (a.zone) {
    const z = (s.zones || []).find((x) => x.id === a.zone);
    if (z?.applied) throw new AppError(409, 'zone_applied', 'Effet déjà appliqué : corrige les PV à la main.');
    if (z) { s.zones = s.zones.filter((x) => x !== z); if (z.req && actor.isGm) { try { rollrequests.close(ctx, actor, z.req); } catch { /* déjà close */ } } }
  }
  if (a.cast) { s.casts = (s.casts || []).filter((x) => x.id !== a.cast); s.offers = (s.offers || []).filter((o) => o.cast !== a.cast); }
  const heals = [];
  let left = 0;
  for (const l of a.lignes || []) {
    if (!l.touche) continue;
    if (l.coup) {
      const h = (s.hits || []).find((x) => x.id === l.coup);
      if (h && h.taken == null) { s.hits = s.hits.filter((x) => x !== h); s.offers = (s.offers || []).filter((o) => o.hit !== h.id); } else if (!h || h.taken > 0) left++;
      continue;
    }
    const cible = s.order.find((x) => x.id === l.cible);
    if (!cible) continue;
    if (cible.creature || cible.follower) { if (l.pris > 0) heals.push({ c: cible, n: l.pris }); continue; }
    if (cible.hp && l.perdus != null) {
      cible.hp.current = Math.min(cible.hp.max || Infinity, cible.hp.current + l.perdus);
      if (l.temp) cible.hp.temp = (Number(cible.hp.temp) || 0) + l.temp;
      if (l.concAvant && cible.mon && !cible.mon.conc) cible.mon.conc = { ...l.concAvant };
    }
  }
  if (c) rendre(c, a.dep);
  s.acts = s.acts.filter((x) => x !== a);
  ligne(s, actor, 'atkUndo', { name: a.name, what: a.what, ...(a.whatFr ? { whatFr: a.whatFr } : {}), ...(left ? { left } : {}) }, !!a.secret);
  ecrire(ctx, row, s);
  for (const h of heals) {
    if (h.c.follower) { try { followersSvc.fromCombat(ctx, actor, h.c.follower.id, { damage: -h.n }, { trusted: true }); } catch { /* suivant retiré */ } continue; }
    try { await applyAction(ctx, actor, h.c.creature.charId, 'creatureHp', { id: h.c.creature.id, op: 'heal', amount: h.n }); } catch { /* fiche refusée */ }
  }
  K.publish(ctx, actor.campaignId, row.id, 'updated');
  return K.get(ctx, actor, row.id);
}

/** Dégâts ou soins sur plusieurs créatures du meneur en un geste : { items: [{ id, damage } | { id, hp }] }. */
function hpMany(ctx, actor, row, s, args) {
  const K = kitCombat();
  const items = Array.isArray(args.items) ? args.items.slice(0, DIRECT_LIMITES.lot + 1) : [];
  if (!items.length || items.length > DIRECT_LIMITES.lot) throw bad(`Choisis entre 1 et ${DIRECT_LIMITES.lot} créatures.`, 'targets');
  const seen = new Set();
  for (const it of items) {
    const c = s.order.find((x) => x.id === String(it?.id ?? ''));
    if (!c) throw notFound('Combattant introuvable.');
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    if (c.kind === 'pc' || c.creature || c.follower || !c.hp) throw bad('Seulement les créatures du meneur (avec des PV).', 'not_monster');
    mener(actor, row, c, K);
    const secret = !!c.hidden || !c.showHp;
    const before = c.hp.current;
    if (it.hp && typeof it.hp === 'object') {
      // rétablir des PV (annulation d'un glisser) : la ligne dit le changement réel, jamais une correction du maximum
      const max = it.hp.max !== undefined ? int(it.hp.max, { min: 0, max: 9999, name: 'PV max' }) : c.hp.max;
      const cur = int(it.hp.current ?? c.hp.current, { min: -999, max: 9999, name: 'PV' });
      const temp = it.hp.temp !== undefined ? int(it.hp.temp, { min: 0, max: 999, name: 'PV temporaires' }) : Number(c.hp.temp) || 0;
      const prevMax = c.hp.max;
      c.hp = { current: cur, max, ...(temp ? { temp } : {}) };
      if (max === prevMax && cur !== before) ligne(s, actor, 'hp', { name: c.name, delta: cur - before }, secret);
      continue;
    }
    const dmg = int(it.damage, { min: -9999, max: 9999, name: 'dégâts' });
    if (!dmg) continue;
    if (dmg > 0) {
      const ap = appliquerPv(c.hp, dmg);
      c.hp = { ...ap.hp };
      ligne(s, actor, 'hp', { name: c.name, delta: -ap.perdus, ...(ap.perdus !== dmg ? { asked: -dmg } : {}) }, secret);
      const cl = K.concAfterDamage(c, dmg);
      if (cl) s.log.push({ t: now(), code: cl[0], p: cl[1], by: actor.userId, secret: true });
    } else {
      c.hp.current = Math.min(c.hp.max || Infinity, Math.max(0, c.hp.current) - dmg);
      ligne(s, actor, 'hp', { name: c.name, delta: c.hp.current - before, ...(c.hp.current - before !== -dmg ? { asked: -dmg } : {}) }, secret);
    }
  }
  ecrire(ctx, row, s);
  K.publish(ctx, actor.campaignId, row.id, 'updated');
  return K.get(ctx, actor, row.id);
}

// ------------------------------------------------------------ JO3 : gestes du joueur
/** Le joueur subit un coup reçu sur SA fiche (marqué subi avant l'écriture : pas de double peine). */
async function hitTake(ctx, actor, row, s, args) {
  const K = kitCombat();
  const h = (s.hits || []).find((x) => x.id === String(args.hit ?? ''));
  if (!h) throw notFound('Coup introuvable (annulé par le meneur ?).');
  if (h.ownerId !== actor.userId) throw new AppError(403, 'pc_owner_only', 'Seul le joueur de ce personnage peut le modifier.');
  if (h.taken != null) throw conflict('Coup déjà subi.');
  h.taken = h.n;
  for (const o of s.offers || []) if (o.hit === h.id && !o.done) o.done = 'subi';
  ligne(s, actor, 'hitTake', { name: h.name, n: h.n, what: h.what, ...(h.whatFr ? { whatFr: h.whatFr } : {}) });
  ecrire(ctx, row, s);
  try {
    await applyAction(ctx, actor, h.characterId, 'takeHit', { parts: h.parts, reason: h.what, ...(h.crit ? { crit: true } : {}) });
  } catch (e) {
    surFrais(ctx, row.id, (fs) => { const fh = (fs.hits || []).find((x) => x.id === h.id); if (!fh) return false; fh.taken = null; return true; });
    K.publish(ctx, actor.campaignId, row.id, 'updated');
    throw e;
  }
  K.publish(ctx, actor.campaignId, row.id, 'updated');
  return K.get(ctx, actor, row.id);
}

/** Annulation du joueur (pile UX6, avec l'annulation de sa fiche) : le coup redevient « à subir ». */
function hitBack(ctx, actor, row, s, args) {
  const K = kitCombat();
  const h = (s.hits || []).find((x) => x.id === String(args.hit ?? ''));
  if (!h) throw notFound('Coup introuvable (annulé par le meneur ?).');
  if (h.ownerId !== actor.userId) throw new AppError(403, 'pc_owner_only', 'Seul le joueur de ce personnage peut le modifier.');
  if (h.taken == null) return K.get(ctx, actor, row.id);
  h.taken = null; delete h.missed;
  if (h.via && s.reacted) delete s.reacted[h.characterId];
  delete h.via;
  ecrire(ctx, row, s);
  K.publish(ctx, actor.campaignId, row.id, 'updated');
  return K.get(ctx, actor, row.id);
}

/** Contresort accepté : 2024, sauvegarde de Constitution du lanceur contre le DD de sorts du joueur ; 2014, contré
 *  jusqu'au niveau 3, sinon test de la caractéristique d'incantation contre DD 10 + niveau. Niveau inconnu : le MJ tranche. */
function contresort(ctx, actor, s, cast, sheet) {
  const R = rulesSync();
  let d = null;
  try { d = R?.derive ? R.derive(sheet) : null; } catch { d = null; }
  const ed = RULESETS[rulesetId(srd.rulesetFor(ctx, actor.campaignId))]?.edition;
  const classic = ed === '2014' || !!(sheet?.rules && sheet.ruleset && sheet.ruleset !== 'srd52');
  const mod = (ab) => Math.floor(((Number(sheet?.abilities?.[ab]) || 10) - 10) / 2);
  const ab = d?.spellcasting?.[0]?.ability || ['int', 'wis', 'cha'].sort((x, y) => mod(y) - mod(x))[0];
  if (classic) {
    if (cast.level === null || cast.level === undefined) return { ok: null };
    if (cast.level <= 3) return { ok: true, how: 'auto' };
    const dc = 10 + cast.level, nat = de(20), roll = nat + mod(ab);
    return { ok: roll >= dc, how: 'check', roll, dc };
  }
  const caster = s.order.find((x) => x.id === cast.cid);
  const bloc = caster ? blocDe(ctx, actor, caster) : null;
  const bonus = bloc ? saveBonus(bloc, 'con') : Number(caster?.mon?.con) || 0;
  const dc = Number(d?.spellDc) || 8 + (Number(d?.pb) || 2) + mod(ab);
  const roll = de(20) + bonus;
  return { ok: roll < dc, how: 'save', roll, dc };
}

/** Réponse du joueur à une proposition : refus (elle s'efface), ou réaction appliquée sur SA fiche par le moteur. */
async function react(ctx, actor, row, s, args) {
  const K = kitCombat();
  const o = (s.offers || []).find((x) => x.id === String(args.offer ?? ''));
  if (!o) throw new AppError(404, 'offer_gone', 'Proposition introuvable ou expirée.');
  if (o.ownerId !== actor.userId) throw new AppError(403, 'pc_owner_only', 'Seul le joueur de ce personnage peut répondre.');
  if (o.done) throw conflict('Déjà répondu.');
  const choice = oneOf(args.choice || 'accept', ['accept', 'decline'], { name: 'choix' });
  if (choice === 'decline') {
    o.done = 'non';
    ecrire(ctx, row, s);
    K.publish(ctx, actor.campaignId, row.id, 'updated');
    return K.get(ctx, actor, row.id);
  }
  if (clock() > Date.parse(o.until)) {
    o.done = 'tard';
    ecrire(ctx, row, s);
    K.publish(ctx, actor.campaignId, row.id, 'updated');
    throw new AppError(409, 'offer_expired', 'Trop tard : la proposition a expiré.');
  }
  const opt = o.options.find((x) => x.id === (args.option ? String(args.option) : o.options[0]?.id));
  if (!opt) throw bad('Réaction inconnue pour cette proposition.', 'unknown_reaction');
  const h = o.hit ? (s.hits || []).find((x) => x.id === o.hit) : null;
  if (o.hit && (!h || h.taken != null)) throw new AppError(409, 'hit_taken', 'Coup déjà subi.');
  const cast = o.cast ? (s.casts || []).find((x) => x.id === o.cast) : null;
  if (o.cast && (!cast || cast.result)) throw new AppError(409, 'cast_resolved', 'Ce sort est déjà résolu.');
  // réservé avant d'écrire la fiche : un second geste (autre onglet) ne la touche pas deux fois
  o.done = 'oui';
  if (h) h.taken = 0;
  ecrire(ctx, row, s);
  let res;
  try {
    res = await applyAction(ctx, actor, o.characterId, 'reaction', { id: opt.id, ...(h ? { parts: h.parts } : {}), ...(opt.id === 'counterspell' ? { level: 3 } : {}) });
  } catch (e) {
    surFrais(ctx, row.id, (fs) => {
      const fo = (fs.offers || []).find((x) => x.id === o.id); if (fo) delete fo.done;
      const fh = h && (fs.hits || []).find((x) => x.id === h.id); if (fh) fh.taken = null;
    });
    K.publish(ctx, actor.campaignId, row.id, 'updated');
    throw e;
  }
  const cs = opt.id === 'counterspell' && cast ? contresort(ctx, actor, s, cast, ficheDe(ctx, actor.campaignId, o.characterId)) : null;
  surFrais(ctx, row.id, (fs) => {
    const fh = h && (fs.hits || []).find((x) => x.id === h.id);
    if (opt.id === 'shield' && fh) {
      fh.taken = 0; fh.missed = true; fh.via = 'shield';
      // +5 CA jusqu'au début de son prochain tour : les autres coups de ce round qu'il aurait évités ratent aussi
      for (const x of fs.hits || []) if (x !== fh && x.characterId === fh.characterId && x.taken == null && !x.crit && x.ca != null && x.total < x.ca + 5 && x.round === fh.round) { x.taken = 0; x.missed = true; }
      ligne(fs, actor, 'react', { name: o.name, r: 'shield' });
    } else if (fh) {
      fh.taken = Number(res?.data?.pris) || 0; fh.via = opt.id;
      ligne(fs, actor, 'react', { name: o.name, r: opt.id, avant: fh.n, n: fh.taken });
    } else if (opt.id === 'opportunity') {
      ligne(fs, actor, 'react', { name: o.name, r: 'opportunity', ...(o.from ? { target: o.from } : {}) });
    } else if (cs) {
      const fc = (fs.casts || []).find((x) => x.id === o.cast);
      if (fc && !fc.result) { fc.result = cs.ok === true ? 'countered' : cs.ok === false ? 'resisted' : 'gm'; fc.by = o.name; }
      ligne(fs, actor, 'countered', { name: o.name, spell: o.what, ok: cs.ok, ...(cs.how ? { how: cs.how } : {}), ...(cs.roll != null ? { roll: cs.roll, dc: cs.dc } : {}) });
      for (const x of fs.offers || []) if (x.cast === o.cast && x.id !== o.id && !x.done) x.done = 'autre';
    }
    // réaction prise jusqu'au début de son prochain tour (op « next ») : ses autres propositions s'effacent
    (fs.reacted ||= {})[o.characterId] = fs.round || 1;
    for (const x of fs.offers || []) if (x.id !== o.id && x.characterId === o.characterId && !x.done) x.done = 'prise';
  });
  K.publish(ctx, actor.campaignId, row.id, 'updated');
  return K.get(ctx, actor, row.id);
}

// ------------------------------------------------------------ JO3 : créature hostile qui sort de l'allonge (plateau)
/** Allonge d'un personnage en pieds : 10 avec une arme à allonge, sinon 5. */
function allongePieds(sheet) {
  const R = rulesSync();
  try { const d = R?.derive ? R.derive(sheet) : null; if ((d?.attacks || []).some((x) => x?.kind !== 'ranged' && (x?.props || []).includes('reach'))) return 10; } catch { /* fiche illisible */ }
  return 5;
}
/** Déplacement d'un jeton (services/board.js) : propose l'attaque d'opportunité aux personnages qu'une créature quitte. */
export function surDeplacement(ctx, actor, ev) {
  const { mapRow, data, avant, apres, id } = ev || {};
  if (!mapRow || !avant || !apres || !id) return 0;
  const fight = ctx.db.prepare("SELECT * FROM combats WHERE campaign_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1").get(mapRow.campaign_id);
  if (!fight) return 0;
  const s = parseJson(fight.state, {});
  const tAv = (avant.tokens || []).find((t) => t && t.id === id), tAp = (apres.tokens || []).find((t) => t && t.id === id);
  if (!tAv || !tAp || tAp.hidden || (tAv.x === tAp.x && tAv.y === tAp.y)) return 0;
  const c = (s.order || []).find((x) => x.id === tAp.combatantId);
  if (!c || c.kind !== 'npc' || c.hidden) return 0;
  const grid = gridOf(data);
  if (!grid) return 0;
  const gardiens = [];
  for (const t of apres.tokens || []) {
    if (!t || t.id === id || t.hidden) continue;
    const pc = (s.order || []).find((x) => x.kind === 'pc' && x.characterId && ((t.combatantId && x.id === t.combatantId) || (t.charId && x.characterId === t.charId)));
    if (!pc) continue;
    const sheet = ficheDe(ctx, mapRow.campaign_id, pc.characterId);
    if (!sheet) continue;
    gardiens.push({ id: pc.id, jeton: t, allonge: allongeCases(allongePieds(sheet), apres), pc, sheet });
  }
  const sorties = sortiesAllonge(grid.g, tAv, tAp, gardiens);
  if (!sorties.length) return 0;
  let n = 0;
  surFrais(ctx, fight.id, (fs) => {
    for (const x of sorties) {
      const gd = gardiens.find((g) => g.id === x.id);
      // une seule proposition ouverte par personnage et par créature
      if (fs.reacted?.[gd.pc.characterId]) continue;
      if ((fs.offers || []).some((o) => !o.done && o.kind === 'portee' && o.characterId === gd.pc.characterId && o.foe === c.id && Date.parse(o.until) > clock())) continue;
      const o = proposer(fs, { kind: 'portee', foe: c.id, ownerId: gd.pc.ownerId || null, characterId: gd.pc.characterId, name: gd.pc.name, from: c.name, what: REACTIONS.opportunity.en }, reactionsPossibles(gd.sheet, { type: 'portee' }));
      if (o) n++;
    }
    return n > 0;
  });
  if (n) kitCombat().publish(ctx, mapRow.campaign_id, fight.id, 'updated');
  return n;
}
onTokenMoved((ctx, actor, ev) => { try { surDeplacement(ctx, actor, ev); } catch (e) { ctx.log?.warn?.('attaque d’opportunité', e?.message); } });

// ------------------------------------------------------------ point d'entrée et vue
/**
 * Opération du combat en direct (appelée par services/combat.js op() après ses vérifications communes : combat actif,
 * version, invité refusé). Rend le combat projeté pour l'acteur.
 */
export async function op(ctx, actor, row, s, action, args = {}) {
  s.offers ||= []; s.hits ||= [];
  switch (action) {
    case 'monsterAct': return monsterAct(ctx, actor, row, s, args);
    case 'monsterCast': return monsterCast(ctx, actor, row, s, args);
    case 'monsterUndo': return monsterUndo(ctx, actor, row, s, args);
    case 'hpMany': return hpMany(ctx, actor, row, s, args);
    case 'hitTake': return hitTake(ctx, actor, row, s, args);
    case 'hitBack': return hitBack(ctx, actor, row, s, args);
    case 'react': return react(ctx, actor, row, s, args);
    default: throw bad(`Action inconnue : ${action}.`);
  }
}

/** Ce que l'acteur voit du combat en direct : ses coups et propositions ; gestes, coups en attente et sorts du meneur. */
export function vueDirecte(ctx, actor, row, s) {
  const t = clock();
  const out = {};
  const acts = (s.acts || []).filter((a) => actor.isGm || a.by === actor.userId);
  const mine = new Set(acts.map((a) => a.id));
  out.acts = acts.map((a) => ({ id: a.id, t: a.t, cid: a.cid, name: a.name, what: a.what, genre: a.genre, n: (a.lignes || []).length, hits: (a.lignes || []).filter((l) => l.touche).length, ...(a.zone ? { zone: a.zone } : {}), ...(a.cast ? { cast: a.cast } : {}) }));
  out.hits = (s.hits || []).filter((h) => h.taken == null && (h.ownerId === actor.userId || actor.isGm || mine.has(h.act))).map((h) => (h.ownerId === actor.userId
    ? { id: h.id, mine: true, characterId: h.characterId, name: h.name, from: h.from, what: h.what, total: h.total, nat: h.nat, crit: h.crit, ca: h.ca, parts: h.parts, n: h.n, t: h.t }
    : { id: h.id, characterId: h.characterId, name: h.name, what: h.what, n: h.n, t: h.t }));
  out.offers = (s.offers || []).filter((o) => o.ownerId === actor.userId && !o.done && Date.parse(o.until) > t).map((o) => ({ id: o.id, kind: o.kind, characterId: o.characterId, name: o.name, from: o.from, what: o.what, options: o.options, ms: Date.parse(o.until) - t, ...(o.hit ? { hit: o.hit, total: o.total, ca: o.ca, n: o.n } : {}), ...(o.cast ? { cast: o.cast, level: o.level ?? null } : {}) }));
  out.casts = actor.isGm ? (s.casts || []).map((x) => ({ id: x.id, cid: x.cid, name: x.name, spell: x.spell, level: x.level, t: x.t, result: x.result, by: x.by || null, ms: Math.max(0, Date.parse(x.until) - t) })) : [];
  return out;
}

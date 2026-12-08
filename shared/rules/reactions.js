/* Réactions proposées hors tour (3.0, lot 4, JO3 ; chantier combat-direct) : quelles réactions une fiche peut prendre
   quand le combat crée l'occasion, et l'action « reaction » du moteur qui les applique (seulement sur le geste du joueur).
   Module pur, sans DOM ni Node.

   Occasions (créées par le serveur, services/combat.js) :
   - « attaque » : une créature attaque le personnage ({ total, nat, crit, ca, touche, distance: 'melee'|'ranged', parts }) :
     Shield (Bouclier, sort de niveau 1 : +5 CA jusqu'au début de ton prochain tour, contre l'attaque qui déclenche ; un
     20 naturel touche quoi qu'il arrive), Uncanny Dodge (Esquive instinctive, roublard 5 : dégâts de l'attaque divisés
     par deux), Deflect Attacks (moine 3, règles 2024 : dégâts contondants, perforants ou tranchants réduits de 1d10 + Dex
     + niveau de moine ; tout type au niveau 13) ou Deflect Missiles (règles 2014 : attaque à distance seulement) ;
   - « portee » : une créature hostile quitte ta portée (jetons du plateau) : Opportunity Attack (attaque d'opportunité,
     une attaque de corps à corps : arme ou frappe à mains nues, toujours possible) ;
   - « sort » : une créature lance un sort : Counterspell (Contresort, sort de niveau 3).
   Toujours : rien sous un état Incapable d'agir (SRD p. 184), rien si la réaction de ce round est déjà prise (fiche en
   combat : sheet.combat.turn.reaction). La version de règles est celle de la fiche (fiche classique de 2014 : sheet.rules). */
import { normSpells, castOptions, findSpell } from './spells.js';
import { incapacitated } from './effects.js';
import { fail as echec } from './util.js';
import { findDamageType } from '../i18n-terms.js';

export const OCCASIONS = Object.freeze(['attaque', 'portee', 'sort']);
/** Réactions connues : nom anglais (SRD) et français (VF 2024), occasion, effet. */
export const REACTIONS = Object.freeze({
  shield: { en: 'Shield', fr: 'Bouclier', occasion: 'attaque', effet: 'rate', sort: 'shield', niveau: 1 },
  'uncanny-dodge': { en: 'Uncanny Dodge', fr: 'Esquive instinctive', occasion: 'attaque', effet: 'moitie' },
  deflect: { en: 'Deflect Attacks', fr: 'Déviation d’assaut', occasion: 'attaque', effet: 'reduit' },
  'deflect-missiles': { en: 'Deflect Missiles', fr: 'Parade de projectiles', occasion: 'attaque', effet: 'reduit' },
  opportunity: { en: 'Opportunity Attack', fr: 'Attaque d’opportunité', occasion: 'portee', effet: 'attaque' },
  counterspell: { en: 'Counterspell', fr: 'Contresort', occasion: 'sort', effet: 'contre', sort: 'counterspell', niveau: 3 },
});
const BPS = ['bludgeoning', 'piercing', 'slashing'];

/** Niveau dans une classe (identifiant SRD, ou qualifié d'une version de 2014 : « srd51/rogue »). */
export function niveauClasse(s, id) {
  return (Array.isArray(s?.classes) ? s.classes : []).filter((e) => e && (e.id === id || String(e.id || '').split('/').pop() === id)).reduce((t, e) => t + (Number(e.level) || 0), 0);
}
/** Fiche aux règles de 2014 (version classique) ? */
const classique = (s) => !!(s?.rules && s.ruleset && s.ruleset !== 'srd52');
/** Réaction déjà prise ce round (fiche en combat) ? */
export const reactionPrise = (s) => !!(s?.combat?.active && s.combat.turn?.reaction);
/** Sort de réaction lançable (préparé, emplacement du niveau voulu ou plus) ? */
function sortPret(s, id, niveau) {
  const e = findSpell(s, id);
  if (!e || e.id !== id) return false;
  const o = castOptions({ ...s, spells: normSpells(s.spells) }, e);
  if (!o.ok || o.ritual && !o.levels.length && o.pact === null && !o.free.length) return false;
  return o.levels.some((l) => l >= niveau) || (o.pact !== null && o.pact >= niveau) || o.free.length > 0;
}

/**
 * Réactions possibles d'une fiche pour une occasion : [{ id, en, fr, effet, gain? }] (gain : ce que la réaction change,
 * pour le texte de la proposition : CA visée pour Shield). Liste vide sous Incapable d'agir ou réaction déjà prise.
 * o : { d (fiche calculée par derive, pour la CA), lanceurVisible }.
 * @param {any} s fiche
 * @param {any} occasion
 * @param {{ d?: any }} [o]
 */
export function reactionsPossibles(s, occasion, o = {}) {
  if (!s || !occasion || !OCCASIONS.includes(occasion.type)) return [];
  if (incapacitated(s) || reactionPrise(s)) return [];
  const out = [];
  const add = (id, extra = {}) => out.push({ id, en: REACTIONS[id].en, fr: REACTIONS[id].fr, effet: REACTIONS[id].effet, ...extra });
  if (occasion.type === 'attaque') {
    if (!occasion.touche) return [];
    // Shield : utile seulement si +5 fait rater l'attaque (et jamais contre un 20 naturel)
    const ca = Number(occasion.ca);
    if (!occasion.crit && Number.isFinite(ca) && Number(occasion.total) < ca + 5 && sortPret(s, 'shield', 1)) add('shield', { gain: ca + 5 });
    if (niveauClasse(s, 'rogue') >= 5) add('uncanny-dodge');
    const monk = niveauClasse(s, 'monk');
    const types = (occasion.parts || []).map((p) => p.type).filter(Boolean);
    if (classique(s)) {
      if (monk >= 3 && occasion.distance === 'ranged') add('deflect-missiles');
    } else if (monk >= 3 && (monk >= 13 || types.some((t) => BPS.includes(t)))) add('deflect');
  } else if (occasion.type === 'portee') {
    add('opportunity');
  } else if (occasion.type === 'sort') {
    if (sortPret(s, 'counterspell', 3)) add('counterspell');
  }
  return out;
}

// ------------------------------------------------------------ action « reaction » du moteur (enregistrée par character.js)
/**
 * reaction { id, amount?, type?, reason?, parts?: [{ n, type }] } : applique la réaction choisie par le joueur.
 * - shield : lance le sort (emplacement), effet « Shield » (+5 CA, 1 round : il prend fin au début de ton prochain tour) ;
 * - uncanny-dodge : dégâts de l'attaque divisés par deux, puis subis (résistances de la fiche comprises) ;
 * - deflect / deflect-missiles : dégâts réduits de 1d10 + Dex + niveau de moine, puis subis ;
 * - opportunity : la réaction est prise (l'attaque elle-même se lance comme toute attaque de la fiche) ;
 * - counterspell : lance le sort (emplacement de niveau 3 ou plus).
 * La réaction du round est notée (sheet.combat.turn.reaction) ; déjà prise : avertissement, comme les autres réactions.
 */
function runReaction(s, a, ctx, api) {
  const { t } = ctx;
  const id = String(a.id || '');
  const def = REACTIONS[id];
  const fail = (fr, en, code) => echec(t(fr, en), code);
  if (!def) fail(`Réaction inconnue : « ${id} ».`, `Unknown reaction: "${id}".`, 'unknown-reaction');
  if (incapacitated(s)) fail('Réaction impossible en étant Incapable d’agir.', "You can't take a Reaction while Incapacitated.", 'incapacitated');
  const msgs = [];
  const name = t(`${def.en} (${def.fr})`, def.en);
  const flag = () => {
    if (!s.combat?.active) return;
    if (s.combat.turn.reaction) msgs.push(api.M('warn', t('Réaction déjà utilisée ce round.', 'Reaction already used this round.'), 'reaction-used'));
    s.combat.turn.reaction = true;
  };
  const parts = Array.isArray(a.parts) && a.parts.length ? a.parts.map((p) => ({ n: Math.max(0, Math.trunc(Number(p?.n) || 0)), type: p?.type || null })) : a.amount !== undefined ? [{ n: Math.max(0, Math.trunc(Number(a.amount) || 0)), type: a.type || null }] : [];
  const subir = (list, raison) => {
    let total = 0;
    for (const p of list) {
      if (!(p.n > 0)) continue;
      const r = api.H.damage(s, { amount: p.n, ...(p.type ? { type: p.type } : {}), reason: raison }, ctx);
      msgs.push(...(r.msgs || []));
      total += p.n;
    }
    return total;
  };
  let q = name, d = '';
  /** @type {number|undefined} */
  let pris;
  if (id === 'shield' || id === 'counterspell') {
    const r = api.H.cast(s, { id: def.sort, ...(id === 'counterspell' ? { level: Math.max(3, Number(a.level) || 3) } : {}) }, ctx);
    msgs.push(...(r.msgs || []));
    d = r.d || '';
    if (id === 'shield') {
      s.effects = (s.effects || []).filter((e) => e.feature !== 'shield-spell');
      // fiche identique quelle que soit la langue (comme la concentration) : nom anglais du sort, identifiant fixe
      s.effects.push({ id: 'shield-spell', name: 'Shield', nameEn: 'Shield', feature: 'shield-spell', rounds: 1, note: '+5' });
      msgs.push(api.M('info', t('Bouclier : +5 CA jusqu’au début de ton prochain tour, y compris contre l’attaque qui l’a déclenché.', 'Shield: +5 AC until the start of your next turn, including against the triggering attack.'), 'shield-up'));
    }
    flag();
  } else if (id === 'uncanny-dodge') {
    if (niveauClasse(s, 'rogue') < 5) fail('Uncanny Dodge (Esquive instinctive) : roublard de niveau 5.', 'Uncanny Dodge: level 5 Rogue.', 'no-feature');
    flag();
    const avant = parts.reduce((n, p) => n + p.n, 0);
    const moitie = parts.map((p) => ({ ...p, n: Math.floor(p.n / 2) }));
    pris = subir(moitie, name);
    d = t(`dégâts ${avant} → ${pris}`, `damage ${avant} → ${pris}`);
  } else if (id === 'deflect' || id === 'deflect-missiles') {
    const monk = niveauClasse(s, 'monk');
    if (monk < 3) fail('Deflect Attacks (Déviation d’assaut) : moine de niveau 3.', 'Deflect Attacks: level 3 Monk.', 'no-feature');
    flag();
    const dex = Math.floor(((Number(s.abilities?.dex) || 10) - 10) / 2);
    const de = a.roll !== undefined ? Math.max(1, Math.min(10, Math.trunc(Number(a.roll)) || 1)) : (ctx.rng ? ctx.rng(10) : 1);
    let reste = de + dex + monk;
    const reduite = parts.map((p) => { const take = Math.min(p.n, reste); reste -= take; return { ...p, n: p.n - take }; });
    const avant = parts.reduce((n, p) => n + p.n, 0);
    pris = subir(reduite, name);
    d = t(`1d10 (${de}) + ${dex + monk} : dégâts ${avant} → ${pris}`, `1d10 (${de}) + ${dex + monk}: damage ${avant} → ${pris}`);
  } else if (id === 'opportunity') {
    flag();
    d = t('une attaque de corps à corps contre la créature qui s’éloigne', 'one melee attack against the creature moving away');
  }
  api.log(s, def.en);
  return { q, d, msgs, data: { reaction: id, ...(pris !== undefined ? { pris } : {}) } };
}

/**
 * takeHit { parts: [{ n, type }], reason?, crit? } : le joueur subit le coup d'une créature (tour de monstre en un geste,
 * MJ2) : chaque partie avec son type (résistances de la fiche), PV temporaires d'abord, concentration, 0 PV. Une seule
 * révision de la fiche pour tout le coup (une annulation le rend en entier). Les dégâts viennent du serveur (combat).
 */
function runTakeHit(s, a, ctx, api) {
  const { t } = ctx;
  const parts = (Array.isArray(a.parts) ? a.parts : []).slice(0, 4).map((p) => ({ n: Math.max(0, Math.min(999, Math.trunc(Number(p?.n) || 0))), type: p?.type ? String(p.type).slice(0, 20) : null })).filter((p) => p.n > 0);
  if (!parts.length) echec(t('Rien à subir.', 'Nothing to take.'), 'damage-positive');
  const reason = String(a.reason || '').slice(0, 80);
  const msgs = [];
  let pris = 0;
  for (const [i, p] of parts.entries()) {
    try {
      const r = api.H.damage(s, { amount: p.n, ...(p.type ? { type: p.type } : {}), ...(a.crit ? { crit: true } : {}), ...(reason ? { reason } : {}) }, ctx);
      msgs.push(...(r.msgs || []));
      pris += p.n;
    } catch (e) {
      if (i === 0) throw e;
      break; // mort après la première partie (dégâts massifs) : la suite n'a plus rien à blesser
    }
  }
  const q = t(`Coup reçu${reason ? ` (${reason})` : ''}`, `Hit taken${reason ? ` (${reason})` : ''}`);
  const typeNom = (id) => { const x = findDamageType(id); return x ? t(x.fr.toLowerCase(), x.en) : id; };
  const d = parts.map((p) => `${p.n}${p.type ? ` ${typeNom(p.type)}` : ''}`).join(' + ');
  return { q, d, msgs, data: { pris } }; // le journal de combat de la fiche a déjà une ligne par partie (H.damage)
}

export const REACTION_ACTIONS = Object.freeze([
  { name: 'takeHit', fr: 'Coup reçu d’une créature (plusieurs types de dégâts en une fois)', en: 'Hit taken from a creature (several damage types at once)', args: 'parts: [{n, type}], reason?, crit?', run: runTakeHit },
  { name: 'reaction', fr: 'Réaction proposée hors tour (Bouclier, Esquive instinctive, Déviation, attaque d’opportunité, Contresort)', en: 'Off-turn reaction (Shield, Uncanny Dodge, Deflect, Opportunity Attack, Counterspell)', args: 'id: shield|uncanny-dodge|deflect|deflect-missiles|opportunity|counterspell, parts?: [{n, type}], amount?, type?, roll?, level?', run: runReaction },
]);

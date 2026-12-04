/* Reprise des fiches des applis « … HQ » (Tobin HQ, Mass Baf' HQ…) : documents <préfixe>/etat, /fiche, /inventaire.
   2.0 (R2, audit A14) :
   - armure « Unarmored Defense » (nom, ou drapeau wis, ou base 10 sans type) → pas d'armure : la CA vient de computeAc ;
   - armure intermédiaire reconnue par son nom (Cuirasse → Dex max 2) au lieu d'être traitée comme légère ;
   - vitesse accordée par le MJ (fiche.vitesseMJ) → bonus sourcé { target: 'speed', source: 'gm' } ;
   - dé « ma » (Arts martiaux) gardé tel quel (attacks.js le comprend) ; dé à deux mains (`deux`) → dieVersatile ;
   - usages restants des ressources : pf.actuels (Focus Points), adrenaline.utilises, endurance, metabolisme ;
   - réserve de pain (etat.pain = { stock, max }) → ressource « réserve » (kind: 'stock', R8).
   extra (facultatif, fourni par l'import du serveur) : { app, prefix, pain } ; app (« Mass Baf HQ »…) sert à la note du bonus
   du MJ, pain à une réserve rangée hors de l'état ; prefix est ignoré ici (le serveur choisit déjà les documents). */
import { newSheet } from './character.js';
import { getClass } from './classes.js';
import { srdArmor } from './items.js';
import { norm } from './util.js';
import { speciesOrigin, speciesSpeed } from './species.js';

const TOBIN_CAT = { arme: 'weapon', munition: 'ammo', armure: 'armor', outil: 'tool', consommable: 'consumable', equipement: 'gear', magique: 'magic', tresor: 'treasure', quete: 'quest', personnel: 'personal', divers: 'misc' };

/** Armure de Tobin HQ ({ nom, base, dex, bouclier, wis? }) → armure de la fiche, ou null (Défense sans armure). */
export function tobinArmor(a) {
  if (!a) return null;
  const name = String(a.nom || '').trim();
  if (a.wis || /unarmored|sans armure/i.test(name) || (Number(a.base) === 10 && !name)) return null;
  const k = srdArmor(name);
  if (k && k.type !== 'shield') return { id: k.id, name: k.fr, base: Number(a.base) || k.base, type: k.type };
  return { name, base: Number(a.base) || 10, type: a.dex === false ? 'heavy' : a.maxDex === 2 || a.dexMax === 2 ? 'medium' : 'light' };
}

/** Convertit les documents de Tobin HQ (tobin/etat, tobin/fiche, tobin/inventaire) en fiche générique. */
export function migrateTobin(etat = {}, fiche = {}, inventaire = {}, extra = {}) {
  const e = etat || {}, f = fiche || {}, inv = inventaire || {};
  const cls = getClass(f.classe || 'rogue');
  const weapon = (w) => {
    const props = String(w.props || '');
    return {
      id: w.id, name: w.fr || w.en, nameEn: w.en || '', die: w.de || '1d4',
      ability: /finesse/i.test(props) ? 'finesse' : /ammunition/i.test(props) ? 'dex' : 'str',
      addMod: w.mod !== false, type: w.type || '', props, mastery: w.botte || '', range: w.portee || '',
      ...(w.deux ? { dieVersatile: w.deux } : {}),
      ...(w.munition ? { ammo: w.munition } : {}), ...(w.note ? { note: w.note } : {}),
    };
  };
  const pv = e.pv || {}, dv = e.dv || {}, mort = e.mort || {}, arg = e.argent || {}, cb = e.combat || {};
  const bonuses = [];
  const gmSpeed = Number(f.vitesseMJ) || 0;
  if (gmSpeed) bonuses.push({ target: 'speed', value: gmSpeed, label: '', source: 'gm', note: `vitesseMJ (${String(extra?.app || '… HQ').slice(0, 40)})` });
  // vitesse saisie au-dessus de celle de l'espèce du SRD (ex. Mass Baf' : 50 ft pour un orc à 30 ft) : la fiche garde la vitesse
  // de l'espèce et l'écart devient un bonus sourcé, visible et modifiable dans le détail du calcul (QA J-03)
  let baseSpeed = f.vitesse;
  const sp = speciesOrigin(f.espece);
  const typed = Number(f.vitesse) || 0, srdSpeed = sp ? speciesSpeed(sp.id) : 0;
  if (sp && srdSpeed && typed > srdSpeed) {
    baseSpeed = srdSpeed;
    bonuses.push({ target: 'speed', value: typed - srdSpeed, label: `Vitesse saisie dans ${String(extra?.app || '… HQ').slice(0, 40)}`, source: 'other', note: `${typed} ft importés, ${sp.en || sp.id} : ${srdSpeed} ft (SRD)` });
  }
  const sheet = newSheet({
    name: f.nom, player: f.joueur, species: f.espece, background: f.historique, alignment: f.alignement, size: f.taille,
    classes: [{ id: cls ? cls.id : 'rogue', level: e.niveau || 1, subclass: f.sousclasse }],
    abilities: f.carac, saveProfs: Array.isArray(f.sauvegardes) && cls && [...f.sauvegardes].sort().join() !== [...cls.saves].sort().join() ? f.sauvegardes : null,
    skills: f.competences,
    tools: (f.outils || []).map((t) => ({ id: t.id, name: t.fr || t.en, nameEn: t.en || '', ability: t.ab || 'dex', prof: t.prof || 0, ...(t.note ? { note: t.note } : {}) })),
    armor: tobinArmor(f.armure),
    shield: f.armure?.bouclier || 0,
    speed: baseSpeed, speeds: f.escalade ? { climb: f.escalade } : {},
    feats: f.dons, languages: f.langues, vision: f.vision, weapons: (f.armes || []).map(weapon),
    hpMethod: f.pvMethode === 'de' || f.pvMethode === 'roll' ? 'roll' : 'fixed', notes: f.notes,
    hp: { current: pv.actuels, max: pv.max, temp: pv.temp },
    hitDice: { [dv.de || 'd8']: { max: dv.total, used: dv.depenses } },
    inspiration: !!e.insp, deathSaves: { success: mort.succes || 0, failure: mort.echecs || 0 },
    conditions: (e.conditions || []).map((c) => ({ id: c.id, name: c.nom })), exhaustion: e.epuisement || 0,
    money: { pp: arg.pp, gp: arg.po, ep: arg.pe, sp: arg.pa, cp: arg.pc },
    masteries: e.bottes || {}, attuned: e.harmonisation || [],
    session: e.session ? { number: e.session.numero, date: e.session.date, active: e.session.active, id: e.session.id } : undefined,
    combat: cb.actif ? { active: true, round: cb.round, turn: cb.tour || {}, shots: {}, start: cb.debut, log: cb.journal || [], stats: cb.stats || {}, init: cb.init ?? null } : undefined,
    effects: (e.effets || []).map((x) => ({ id: x.id, name: x.nom, rounds: x.rounds || 0, note: x.note || '' })),
    inventory: (inv.items || []).map((it) => ({ id: it.id, name: it.nom, nameEn: it.en, qty: it.qte, cat: TOBIN_CAT[it.cat] || 'misc', note: it.note, tracked: !!it.suivi, value: it.valeur })),
    bonuses,
  });
  if (cb.actif && cb.tirees) {
    const ammo = sheet.inventory.find((x) => x.cat === 'ammo' && /fl[eè]che|arrow/i.test(x.name + x.nameEn));
    if (ammo) sheet.combat.shots[ammo.id] = cb.tirees;
  }
  // usages restants des ressources (Mass Baf' HQ) ; les maximums viennent de la classe et de l'espèce
  const R = sheet.resources;
  const setLeft = (id, left) => { if (R[id] && Number.isFinite(Number(left))) R[id].used = Math.min(R[id].max, Math.max(0, R[id].max - Number(left))); };
  const setUsed = (id, used) => { if (R[id] && Number.isFinite(Number(used))) R[id].used = Math.min(R[id].max, Math.max(0, Number(used))); };
  if (e.pf && e.pf.actuels !== undefined) setLeft('focus', e.pf.actuels);
  if (e.adrenaline && e.adrenaline.utilises !== undefined) setUsed('adrenaline-rush', e.adrenaline.utilises);
  if (e.endurance !== undefined) setUsed('relentless-endurance', e.endurance ? 1 : 0);
  if (e.metabolisme !== undefined) setUsed('uncanny-metabolism', e.metabolisme ? 1 : 0);
  // réserve de pain → ressource « réserve » (R8), sans aucun effet de jeu
  const pain = e.pain || extra?.pain;
  if (pain && (pain.stock !== undefined || pain.max !== undefined)) {
    const max = Math.max(1, Math.trunc(Number(pain.max) || 6)), value = Math.max(0, Math.trunc(Number(pain.stock) || 0));
    const id = R.pain || Object.keys(R).some((k) => norm(k) === 'pain') ? 'pain-hq' : 'pain';
    // humeurs de Mass Baf' HQ (écrites par le joueur dans son appli), au nom du personnage
    const who = String(f.nom || '').trim() || 'Le personnage';
    R[id] = { max, used: Math.max(0, max - value), recover: 'none', name: 'Pain', nameEn: 'Bread', auto: false, kind: 'stock', value, icon: 'bread',
      moods: { zero: `Plus une miette. ${who} commence à ronchonner.`, one: 'Dernier pain…', other: 'Serein.' } };
  }
  return sheet;
}

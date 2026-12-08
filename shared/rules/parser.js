/* Barre de commande : phrases courtes en français ou en anglais → { c, args }.
   Si `c` est une action de apply() (damage, heal, money…), `args` lui est passé tel quel.
   Autres commandes : roll, undo, help, potion, note, nav, collection, aiTurn, ai, unknown. */
import { norm } from './util.js';
import { findCondition } from '../i18n-terms.js';
import { findResourceDefs } from './classes.js';
import { FEATURES } from './features.js';
import { srdWeapon } from './items.js';

const UNIT = '(pc|pa|pe|po|pp|cp|sp|ep|gp|or|gold|pieces? d or|gold pieces?)';
const UNIT_ID = { pc: 'cp', pa: 'sp', pe: 'ep', po: 'gp', pp: 'pp', cp: 'cp', sp: 'sp', ep: 'ep', gp: 'gp', or: 'gp', gold: 'gp' };
const unit = (u) => UNIT_ID[u] || 'gp';
const num = (s) => Number(String(s).replace(',', '.'));
const DICE = /^(\d*d(?:\d+|%)(?:k[hl]\d+)?(?:\s*[+-]\s*(?:\d*d\d+(?:k[hl]\d+)?|\d+))*)(?:\s+(adv|avantage|avec avantage|advantage|with advantage|dis|desavantage|avec desavantage|disadvantage|with disadvantage|crit|critique|critical))?$/;
const ART = '(?:la |le |les |une |un |des |l |mon |ma |mes |my |a |an |the |some )?';
const AMMO_WORDS = { fleche: 'arrows', fleches: 'arrows', arrow: 'arrows', arrows: 'arrows', carreau: 'bolts', carreaux: 'bolts', bolt: 'bolts', bolts: 'bolts' };
const AMMO_NAMES = { arrows: ['Flèches', 'Arrows'], bolts: ['Carreaux', 'Bolts'] };
const OFF = /^(off|fin|stop|end|non|no|-|terminee?|rompue?|broken|lost|perdue?|ended|over)$/;

/** Retrouve dans le texte d'origine (accents, majuscules) le passage dont la forme normalisée vaut `n`. */
function recover(raw, n) {
  if (!n) return n;
  const words = String(raw).trim().split(/\s+/);
  for (let i = 0; i < words.length; i++) {
    for (let j = words.length; j > i; j--) {
      let seg = words.slice(i, j).join(' ');
      if (norm(seg) === n) return seg;
      seg = seg.replace(/^[ldLD]['’]/, '');
      if (norm(seg) === n) return seg;
    }
  }
  return n;
}
const cleanReason = (r) => String(r || '').replace(/\bcrit(ique|ical)?\b/, '').trim()
  .replace(/^(de |par |du |des |sur |from |by |of )+/, '').replace(/^(degats?|pv|damage|dmg|hp)\s*/, '').replace(/^(l |la |le |les |un |une |the |a |an )/, '').trim();
const C = (c, args = {}) => ({ c, args });

/* 2.0 (R9) : aptitudes du SRD nommées → action feature. Noms EN/FR des définitions + alias de table. */
const FEATURE_ALIASES = {
  'flurry-of-blows': ['flurry', 'deluge'], 'patient-defense': ['defense patiente', 'patience defensive'], 'step-of-the-wind': ['pas du vent', 'porte par le vent'],
  'stunning-strike': ['frappe etourdissante', 'stunning'], 'deflect-redirect': ['renvoi', 'renvoyer', 'redirect', 'deflect redirect'],
  'adrenaline-rush': ['adrenaline', 'poussee d adrenaline'], 'uncanny-metabolism': ['metabolisme', 'metabolism'], 'relentless-endurance': ['acharnement'],
  'wild-shape': ['wildshape', 'forme sauvage'], 'second-wind': ['secondwind'], 'action-surge': ['fougue', 'sursaut d activite'],
};
// aptitudes dont le nom est aussi celui d'une ressource dosable : nommées seules, elles restent une dépense (« imposition des mains 5 »)
const POOL_FEATURES = new Set(['lay-on-hands']);
function featureId(q) {
  const n = norm(q).replace(/-/g, ' ');
  if (!n) return null;
  for (const f of FEATURES) {
    if (POOL_FEATURES.has(f.id)) continue;
    const names = [f.id.replace(/-/g, ' '), norm(f.en), norm(f.fr), ...(FEATURE_ALIASES[f.id] || [])];
    if (names.includes(n)) return f.id;
  }
  return null;
}

/** Ressource : identifiant si le texte nomme une ressource connue (de la fiche si fournie, sinon du catalogue). */
function resource(q, sheet) {
  const n = norm(q).replace(/-/g, ' ');
  if (!n) return null;
  if (sheet?.resources) {
    const own = Object.entries(sheet.resources).find(([id, r]) => [id.replace(/-/g, ' '), norm(r.name), norm(r.nameEn)].includes(n));
    if (own) return own[0];
  }
  const defs = findResourceDefs(n);
  if (!defs.length) return null;
  return (sheet?.resources && defs.find((d) => sheet.resources[d.id])?.id) || defs[0].id;
}

/**
 * Analyse une saisie. lang : 'fr' | 'en' (indicatif : les deux langues sont toujours reconnues).
 * opts : { sheet (pour reconnaître ses ressources), names: [noms du personnage à ignorer en tête] }.
 * Renvoie { c, args } ou null pour une saisie vide.
 */
export function parseCommand(raw, lang = 'fr', opts = {}) {
  const r = parse0(raw, lang, opts);
  if (!r) return r;
  if (r.c !== 'unknown' && r.c !== 'ai' && r.c !== 'note') {
    for (const k of ['name', 'reason', 'query', 'spell', 'text']) if (typeof r.args[k] === 'string' && r.args[k]) r.args[k] = recover(raw, r.args[k]);
  }
  if ((r.c === 'itemAdd' || r.c === 'buy') && r.args.name) r.args.name = r.args.name.charAt(0).toUpperCase() + r.args.name.slice(1);
  return r;
}
export { parseCommand as parse };

function parse0(raw, lang, opts) {
  const t = norm(String(raw ?? '').replace(/[−–—]/g, '-').replace(/d%/gi, 'd100')).replace(/\s*([+\-=])\s*(?=\d)/g, ' $1').replace(/^ /, '').trim();
  if (!t) return /^\s*\?\s*$/.test(String(raw ?? '')) ? C('help') : null;
  // Questions pour l'assistant : testées avant de retirer « je », « i ».
  if (/^comment (on dit|dire|je dis)/.test(t) || /^(je veux|j aimerais|est ce que je peux|puis je|how do (i|you) say|can i|could i|i want to|i d like to|may i)\b/.test(t)) return C('ai', { q: String(raw).trim() });
  const names = (opts.names || []).map(norm).filter(Boolean);
  let u = t;
  for (const n of names) if (u.startsWith(n + ' ')) u = u.slice(n.length + 1);
  const affirm = /^(je suis|suis|il est|elle est|est|i am|i m|im)\b/.test(u);
  const s = u.replace(/^jai /, 'j ai ').replace(/^(je suis |suis |il est |elle est |est |on a |je |i am |i m |im |i |we )/, '').trim();
  if (!s) return null;
  let m;

  if (/^(annule|annuler|undo|retour arriere|oups|oops)$/.test(s)) return C('undo');
  if (/^(aide|help|\?|commandes|commands)$/.test(s)) return C('help');

  // Repos et dés de vie
  if (/^(repos court|rc|short rest|rest short|sr)$/.test(s)) return C('shortRest');
  if ((m = /^(repos long|rl|long rest|rest long|lr)( sans ration| no ration| without ration)?$/.exec(s))) return C('longRest', { ration: !m[2] });
  if ((m = /^(?:dv|des de vie|de de vie|hit dice?|hit die|hd)\s+(.+)$/.exec(s))) {
    const rest = m[1].trim();
    let d;
    if ((d = /^(\d*)d(\d+)$/.exec(rest))) return C('spendHitDice', { count: Number(d[1] || 1), die: `d${d[2]}` });
    if (/^[\d ,]+$/.test(rest)) return C('spendHitDice', { rolls: rest.split(/[ ,]+/).filter(Boolean).map(Number) });
  }
  // « spend 2 hit dice », « use a hit die », « dépense 2 dés de vie »
  if ((m = /^(?:spend|use|roll|depense|depenser|utilise|lance)?\s*(\d+|a|one|un)?\s*(?:hit di(?:ce|e)|hit point di(?:ce|e)|hd|des de vie|de de vie|dv)$/.exec(s)) && s !== 'dv') {
    const n = /^\d+$/.test(m[1] || '') ? num(m[1]) : 1;
    return C('spendHitDice', { count: n });
  }

  // Jets contre la mort
  if ((m = /^(?:mort|death save|death|ds|jet contre la mort|jcm|js mort|jsm)\s+(succes|reussite|reussi|s|success|succ|echec|e|rate|fail|failure|f|nat ?1|nat ?20|stable|stabilise|stabilized|reset|\d+)$/.exec(s))) {
    const v = m[1].replace(' ', '');
    if (/^\d+$/.test(v)) return C('deathSave', { roll: Number(v) });
    const k = { succes: 'success', reussite: 'success', reussi: 'success', s: 'success', success: 'success', succ: 'success', echec: 'failure', e: 'failure', rate: 'failure', fail: 'failure', failure: 'failure', f: 'failure', nat1: 'nat1', nat20: 'nat20', stable: 'stable', stabilise: 'stable', stabilized: 'stable', reset: 'reset' }[v];
    return C('deathSave', { result: k });
  }

  // Inspiration, PV temporaires, PV fixés
  if ((m = /^(?:insp|inspiration(?: heroique)?|heroic inspiration)(?:\s+(on|off|\+|-|oui|non|yes|no|gagnee?|utilisee?|perdue?|gained|used|spent|lost))?$/.exec(s))) {
    // « insp » seul : on la gagne (le cas courant, et deux « insp » de suite ne l'annulent pas) ; « insp off » : utilisée
    const v = m[1];
    return C('inspiration', { on: v === undefined || /^(on|\+|oui|yes|gagnee?|gained)$/.test(v) });
  }
  if ((m = /^(?:gain|gained|get|got|gagne)\s+(\d+)\s+(?:temp|temporary|pv temporaires?)(?: hp| hit points)?$/.exec(s))) return C('tempHp', { amount: num(m[1]) });
  if ((m = /^(?:pv temporaires?|pvt|temp|thp|temp hp|temporary hp|temporary hit points|hp temp)\s*\+?(\d+)$/.exec(s)) || (m = /^\+(\d+)\s*(?:pv\s*|hp\s*)?temp(?:oraires?|orary)?(?: hp)?$/.exec(s))) return C('tempHp', { amount: num(m[1]) });
  if ((m = /^(?:pv|hp)\s*=\s*(\d+)$/.exec(s))) return C('setHp', { value: num(m[1]) });

  // Réserves et ressources nommées : « pain +3 », « pain -1 », « bread -1 », « credo +2 » (R8)
  if ((m = /^(.+?)\s+([+-])(\d+)$/.exec(s))) {
    const id = resource(m[1], opts.sheet);
    if (id) return C('stock', { id, delta: (m[2] === '-' ? -1 : 1) * num(m[3]) });
  }
  // XP : « xp +300 gobelins », « +300 xp », « 300 xp »
  if ((m = /^(?:xp|px|experience)\s*([+-]?\d+)\s*(.*)$/.exec(s)) || (m = /^([+-]?\d+)\s*(?:xp|px)\b\s*(.*)$/.exec(s))) return C('xp', { amount: num(m[1]), reason: m[2] || '' });

  // Argent : vente, achat, paiement, gain
  // vente : « vendu dague pour 2 po », et comme l'achat sans « pour » : « vends corde en soie 5 po », « sell rope 5 gp » (B-11)
  if ((m = new RegExp(`^(?:j ai )?(?:vendu?s?|vendre|sold|sell|sells)\\s+${ART}(.+?)\\s+(?:(?:pour|a|for)\\s+)?(\\d+)\\s*${UNIT}$`).exec(s))) return C('sell', { query: m[1], price: num(m[2]), unit: unit(m[3]) });
  if ((m = new RegExp(`^(?:ach(?:ete|eter|at)|buy|bought|purchased?)\\s+${ART}(.+?)\\s+(?:pour\\s+|for\\s+)?(\\d+)\\s*${UNIT}$`).exec(s))) return C('buy', { name: m[1], cost: num(m[2]), unit: unit(m[3]) });
  if ((m = new RegExp(`^(?:paye|payer|paie|depense|depenser|donne|pay|paid|spend|spent|give|gave|-)\\s*(\\d+)\\s*${UNIT}\\b\\s*(.*)$`).exec(s))) return C('money', { amount: -num(m[1]), unit: unit(m[2]), reason: m[3] || '' });
  if ((m = new RegExp(`^(?:gagne|recu|recois|trouve|gain|gained|got|found|receive|received|loot|looted|\\+)?\\s*(\\d+)\\s*${UNIT}\\b\\s*(.*)$`).exec(s))) return C('money', { amount: num(m[1]), unit: unit(m[2]), reason: m[3] || '' });

  // Munitions : récupérées, tirées
  if ((m = /^(?:\+|recupere|ramasse|ajoute|recover(?:ed)?|pick(?:ed)? up|add(?:ed)?)\s*(\d+)\s*(fleches?|arrows?|carreaux|carreau|bolts?)$/.exec(s))) {
    const k = AMMO_WORDS[m[2]];
    return C('itemAdd', { name: AMMO_NAMES[k][0], nameEn: AMMO_NAMES[k][1], qty: num(m[1]), cat: 'ammo', tracked: true });
  }
  if ((m = /^(?:j ai )?(tire|tirer|tir|shoot|shot|fire|fired)?\s*(\d+)?\s*(fleches?|arrows?|carreaux|carreau|bolts?)(?:\s+(?:tirees?|tires|shot|fired))?$/.exec(s)) && (m[1] || m[2] || /^(fleches?|arrows?|carreaux|bolts?)$/.test(s))) {
    return C('shoot', { n: m[2] ? num(m[2]) : 1, ammo: AMMO_WORDS[m[3]] });
  }
  if ((m = /^(?:tire|tirer|shoot|fire)\s+(\d+)$/.exec(s))) return C('shoot', { n: num(m[1]) });

  // Emplacements de sort et concentration
  if ((m = /^(?:\+|recupere|recuperer|recover|regain)\s*(?:1\s+)?(?:emplacement|emp|slot|spell slot)\s*(?:de niveau |niveau |niv |level |lvl )?(\d)$/.exec(s))) return C('recoverSlot', { level: num(m[1]) });
  if (/^(?:\+|recupere|recover|regain)\s*(?:emplacement|slot)s? (?:de )?(?:pacte|pact)$/.test(s)) return C('recoverSlot', { pact: true });
  if ((m = /^(?:emplacement|emp|slot|spell slot|sort de niveau|sort niv(?:eau)?|cast level|cast at level)\s*(?:de niveau |niveau |niv |level |lvl )?(\d)(?:\s+(?:de )?(pacte|pact))?$/.exec(s))) return C('useSlot', m[2] ? { level: num(m[1]), pact: true } : { level: num(m[1]) });
  if (/^(?:emplacement (?:de )?pacte|pact slot|slot pact|emplacement pacte|pacte|pact)$/.test(s)) return C('useSlot', { pact: true });
  if (/^(?:fin de (?:la )?concentration|end concentration|stop concentrating|concentration (?:perdue|rompue|lost|broken)|-\s*conc(?:entration)?)$/.test(s)) return C('concentration', { on: false });
  if ((m = /^(?:concentration|conc|concentre sur|concentrating on|concentrate on)(?:\s+(?:sur |on )?(.+))?$/.exec(s))) {
    if (!m[1]) return C('concentration');
    if (OFF.test(m[1])) return C('concentration', { on: false });
    return C('concentration', { on: true, spell: m[1] });
  }

  // Dés
  if ((m = /^(?:\/r|\/roll|jet|lance|lancer|roll|r)\s+(.+)$/.exec(s))) {
    const d = DICE.exec(m[1].trim());
    if (d) return diceCmd(d);
  }
  if ((m = DICE.exec(s))) return diceCmd(m);

  // Potion de guérison (Potion of Healing)
  if (/^(?:j ai )?(?:bu|bois|boire|boit|drink|drank|quaff|quaffed)\s+(?:la |une |ma |a |the |my )?(?:healing )?potion(?: de (?:soins?|guerison)| of healing)?$/.test(s) || /^(?:healing )?potion( de (?:soins?|guerison)| of healing)?$/.test(s)) return C('potion');
  if (/^(?:use|used|utilise|utiliser)\s+(?:la |une |ma |a |the |my |one )?(?:healing potion|potion of healing|potion de (?:soins?|guerison))$/.test(s)) return C('potion');

  // Aptitudes du SRD en un geste (R9) : « flurry », « défense patiente », « renvoi », « rage », « second souffle »…
  { const fid = featureId(s); if (fid) return C('feature', { id: fid }); }
  if ((m = /^(defense patiente|patience defensive|patient defense|pas du vent|porte par le vent|step of the wind)\s+(?:sans (?:point|credo|focus)|free|no focus)$/.exec(s))) return C('feature', { id: featureId(m[1]), focus: false });
  // Armes lancées (R22) : « lance 2 dagues », « throw a dagger »
  if ((m = new RegExp(`^(?:lance|lancer|throw|throws|threw)\\s+(?:(\\d+)\\s+)?${ART}(.+)$`).exec(s)) && srdWeapon(m[2])?.props.includes('thrown')) return C('throwWeapon', { query: m[2], n: num(m[1] || 1) });
  // Équiper : « équipe la cotte de mailles », « equip shield », « unequip the shield »
  if ((m = new RegExp(`^(?:equipe|equiper|equip|wear|don)\\s+${ART}(.+)$`).exec(s))) return C('itemEquip', { query: m[1], on: true });
  if ((m = new RegExp(`^(?:desequipe|desequiper|unequip|doff|take off)\\s+${ART}(.+)$`).exec(s))) return C('itemEquip', { query: m[1], on: false });

  // Ressources de classe : « utilise rage », « +1 rage », « imposition des mains 5 »
  if ((m = /^\+\s*(\d+)\s+(.+)$/.exec(s))) { const id = resource(m[2], opts.sheet); if (id) return C('recoverResource', { id, n: num(m[1]) }); }
  if ((m = /^(?:utilise|utiliser|depense|depenser|use|used|spend|spent)\s+(?:(\d+)\s+)?(?:la |le |les |l |une |un |mon |ma |mes |my |a |an |the )?(.+?)(?:\s+x?(\d+))?$/.exec(s))) {
    const id = resource(m[2], opts.sheet);
    if (id) return C('useResource', { id, n: num(m[1] || m[3] || 1) });
  }
  if ((m = /^(.+?)(?:\s+(\d+))?$/.exec(s))) { const id = resource(m[1], opts.sheet); if (id) return C('useResource', { id, n: num(m[2] || 1) }); }

  // Dégâts
  const crit = /\bcrit(ique|ical)?\b/.test(s);
  if ((m = /^-\s*(\d+)\s*(?:pv|hp|degats?|damage|dmg)?\s*(.*)$/.exec(s))) return C('damage', { amount: num(m[1]), crit, reason: cleanReason(m[2]) });
  if ((m = /^(?:j ai )?(?:degats?|dmg|damage|pris|prends?|subi|blesse(?: de)?|touche(?: de)?|perdu|took|take|takes|lost|lose|hit for)\s*(\d+)\s*(?:pv|hp|degats?|damage|dmg|points? de vie|hit points?)?\s*(.*)$/.exec(s))) return C('damage', { amount: num(m[1]), crit, reason: cleanReason(m[2]) });

  // Soins
  if ((m = /^\+\s*(\d+)\s*(?:pv|hp)?\s*(.*)$/.exec(s))) return C('heal', { amount: num(m[1]), reason: cleanReason(m[2]) });
  if ((m = /^(?:soin|soins|soigner|soigne|heal|healed|heals|regagne|recupere|gagne|regain|regained|recover|recovered)\s*(?:de\s+|of\s+|for\s+)?(\d+)\s*(?:pv|hp|points? de vie|hit points?)?\s*(.*)$/.exec(s))) return C('heal', { amount: num(m[1]), reason: cleanReason(m[2]) });

  // Épuisement
  if ((m = /^(?:epuisement|exhaustion|fatigue)\s*(=?)\s*([+-]?\d+)?$/.exec(s))) {
    if (m[1] === '=') return C('exhaustion', { value: num(m[2] || 0) });
    return C('exhaustion', { delta: m[2] ? num(m[2]) : 1 });
  }

  // Combat
  if ((m = /^(?:combat|initiative|init|debut (?:du )?combat|start combat|roll initiative)\s*(\d+)?$/.exec(s))) return C('combatStart', m[1] ? { init: num(m[1]) } : {});
  if (/^(round|round suivant|tour suivant|next|next round|next turn|end turn|end of turn|end my turn|fin de (mon )?tour|fin du tour|nouveau round|new round)$/.test(s)) return C('combatRound');
  if (/^(fin (du |de )?combat|combat (fini|termine|over|ended)|victoire|victory|end combat|end of combat)$/.test(s)) return C('combatEnd');

  // Session, niveau
  if ((m = /^(?:debut (?:de )?|start (?:of )?)?session\s+(\d+)$/.exec(s))) return C('sessionStart', { number: m[1] });
  if (/^(fin (de |de la )?session|end (of )?session|session end)$/.test(s)) return C('sessionEnd');
  if ((m = /^(?:niveau|level|lvl|level up|monte(?:e)? (?:au )?niveau)\s+(\d+)$/.exec(s))) return C('levelUp', { level: num(m[1]) });
  if (/^(level up|niveau superieur|niveau sup|monter de niveau|montee de niveau)$/.test(s)) return C('levelUp');

  // Collection (le Registre des chaussures gauches de Tobin, ou toute autre)
  if ((m = /^(?:nouvelle |nouveau |une |un |new |a )?(chaussure|chaussette|botte|soulier|sandale|pantoufle|sabot|babouche|espadrille|bas|shoe|sock|boot|slipper|sandal|clog)s?\b\s*(gauche|droite|left|right)?\s*(.*)$/.exec(s))) {
    return C('collection', { type: m[1], side: /droite|right/.test(m[2] || '') ? 'right' : 'left', text: m[3] || '' });
  }
  if ((m = /^(?:a |new )?(left|right) (shoe|sock|boot|slipper|sandal|clog)s?\b\s*(.*)$/.exec(s))) return C('collection', { type: m[2], side: m[1], text: m[3] || '' });

  // États (conditions)
  if ((m = /^(?:cond(?:ition)?|etat)?\s*-\s*(\D.*)$/.exec(s)) || (m = /^(?:plus|fin de|fin|retire|enleve|n est plus|ne suis plus|n es plus|no longer|not|remove|removed|end|ended|no more)\s+(\D.*)$/.exec(s))) {
    const ci = findCondition(m[1]);
    if (ci) return C('condition', { id: ci.id, on: false });
    if (/^(?:cond|condition|etat)/.test(s)) return C('condition', { name: m[1], on: false });
  }
  if ((m = /^(?:cond(?:ition)?|etat)?\s*\+\s*(.+)$/.exec(s)) || (m = /^(?:cond(?:ition)?|etat|je suis|suis|i am|now)\s+(.+)$/.exec(s))) {
    const ci = findCondition(m[1]);
    if (ci) return C('condition', { id: ci.id, on: true });
    if (/^(?:cond|condition|etat)/.test(s)) return C('condition', { name: m[1], on: true });
  }
  { const ci = findCondition(s); if (ci) return C('condition', affirm ? { id: ci.id, on: true } : { id: ci.id }); }

  // Objets
  if ((m = new RegExp(`^(?:j ai )?(?:utilise|utiliser|consomme|perdu|perd|vendu|vends|jete|jette|mange|casse|use|used|consume|consumed|lost|lose|drop|dropped|ate|eat|broke|threw|throw)\\s+(?:(\\d+)\\s+)?${ART}(.+?)(?:\\s+x?(\\d+))?$`).exec(s))) {
    return C('itemUse', { query: m[2], n: num(m[1] || m[3] || 1), ...(/vend/.test(s) ? { reason: 'vendu' } : {}) });
  }
  if ((m = new RegExp(`^(?:j ai )?(?:ajoute|ajouter|trouve|ramasse|recupere|obtenu|recu|vole|chipe|pique|add|added|found|find|pick up|picked up|got|get|stole|steal|loot|looted)\\s+(?:(\\d+)\\s+)?${ART}(.+?)(?:\\s+x(\\d+))?$`).exec(s))) {
    return C('itemAdd', { name: m[2], qty: num(m[1] || m[3] || 1) });
  }

  // Navigation
  const nav = {
    status: 'status', statut: 'status', etat: 'status', pv: 'status', hp: 'status', inventaire: 'inventory', inventory: 'inventory', inv: 'inventory', sac: 'inventory', bag: 'inventory',
    registre: 'collection', musee: 'collection', collection: 'collection', journal: 'journal', quetes: 'journal', quests: 'journal', pnj: 'journal', npc: 'journal', npcs: 'journal', indices: 'journal', clues: 'journal', lieux: 'journal', places: 'journal',
    historique: 'history', history: 'history', log: 'history', regles: 'rules', rules: 'rules', compendium: 'rules', lexique: 'rules', glossary: 'rules', fiche: 'sheet', sheet: 'sheet', des: 'dice', dice: 'dice', carte: 'map', map: 'map',
  };
  if (nav[s]) return C('nav', { to: nav[s], sub: s });

  if ((m = /^(?:note|noter|nota|memo)\s*:?\s+(.+)$/.exec(s))) return C('note', { text: String(raw).replace(/^\s*\S+\s*:?\s*/, '').trim() || m[1] });
  if ((m = /^(?:mon tour|tour|a moi|c est mon tour|my turn|our turn)\s*:?\s*(.*)$/.exec(s))) {
    const after = String(raw).replace(/^[^:]*:\s*/, '').trim();
    return C('aiTurn', { scene: after === String(raw).trim() ? m[1] : after });
  }
  // « <nom> +N » sans fiche (aperçu, aide) : la réserve est cherchée par son nom au moment d'appliquer (R8)
  if (!opts.sheet && (m = /^([a-z][a-z ]*?)\s+([+-])(\d+)$/.exec(s))) return C('stock', { name: m[1], delta: (m[2] === '-' ? -1 : 1) * num(m[3]) });
  return C('unknown', { text: String(raw).trim(), lang });
}
function diceCmd(d) {
  const f = d[2] || '';
  return C('roll', { expr: d[1].replace(/\s+/g, ''), adv: /^(adv|avantage|avec avantage|advantage|with advantage)$/.test(f), dis: /desavantage|disadvantage|^dis$/.test(f), crit: /crit/.test(f) });
}

/** Aide native par langue : [exemple, description]. */
const HELP_BY_LANG = {
  fr: [
    ['-7 gobelin', 'Dégâts (PV temporaires d’abord)'], ['+8 / soin 8', 'Soins'], ['temp 5', 'PV temporaires'],
    ['+12 po / paye 3 pa', 'Argent (pc, pa, pe, po, pp)'], ['achète corde 1 po / vends dague 2 po', 'Achat et vente'],
    ['3 flèches', 'Munitions tirées (moitié récupérée en fin de combat)'], ['utilise trousse', 'Utiliser un objet'], ['trouve dague x2', 'Ajouter un objet'],
    ['potion', 'Boire une potion de guérison (2d4+2)'], ['empoisonné / + empoisonné / - empoisonné', 'Basculer, ajouter, retirer un état'],
    ['insp', 'Inspiration héroïque'], ['emplacement 2 / pacte', 'Dépenser un emplacement de sort'], ['concentration bénédiction / fin de concentration', 'Concentration'],
    ['rage / second souffle / flurry / renvoi', 'Utiliser une aptitude (effet compris)'], ['utilise rage / credo 2', 'Dépenser une ressource de classe'],
    ['pain +3 / pain -1', 'Réserve (pain, flèches de rechange…)'], ['lance 2 dagues / équipe bouclier', 'Arme lancée, objet équipé'], ['xp +300 gobelins', 'Points d’expérience'],
    ['combat 17 / round / fin combat', 'Suivi du combat'],
    ['note : …', 'Note de session'], ['1d20+6 adv', 'Lancer des dés'], ['mort succès / mort 14', 'Jets contre la mort'],
    ['repos court / repos long', 'Repos'], ['dv 5 3 / dépense 2 dés de vie', 'Dépenser des dés de vie'], ['épuisement 1', 'Épuisement'],
    ['session 5 / fin de session', 'Sessions'], ['niveau 5', 'Montée de niveau'], ['mon tour : …', 'Conseil de l’assistant pour ton tour'], ['annule', 'Annuler la dernière modification'],
  ],
  en: [
    ['-7 goblin', 'Damage (Temporary HP first)'], ['+8 / heal 8', 'Healing'], ['temp 5', 'Temporary Hit Points'],
    ['+12 gp / pay 3 sp', 'Money (cp, sp, ep, gp, pp)'], ['buy rope 1 gp / sell dagger 2 gp', 'Buying and selling'],
    ['3 arrows', 'Ammunition shot (half recovered after combat)'], ['use healer’s kit', 'Use an item'], ['found dagger x2', 'Add an item'],
    ['potion / use potion of healing', 'Drink a Potion of Healing (2d4+2)'], ['poisoned / cond + poisoned / - poisoned', 'Toggle, add or remove a condition'],
    ['insp on', 'Heroic Inspiration'], ['slot 2 / pact slot', 'Expend a spell slot'], ['concentration bless / concentration off', 'Concentration'],
    ['rage / second wind / flurry / redirect', 'Use a feature (with its effect)'], ['use rage / focus 2', 'Spend a class resource'],
    ['bread +3 / bread -1', 'Stock (bread, spare arrows…)'], ['throw 2 daggers / equip shield', 'Thrown weapon, equipped item'], ['xp +300 goblins', 'Experience Points'],
    ['combat 17 / next round / end combat', 'Combat tracking'],
    ['note: …', 'Session note'], ['1d20+6 adv', 'Roll dice'], ['death save success / death save 14', 'Death Saving Throws'],
    ['short rest / long rest', 'Rests'], ['spend 2 hit dice / hd 5 3', 'Spend Hit Point Dice'], ['exhaustion 1', 'Exhaustion'],
    ['session 5 / end session', 'Sessions'], ['level up', 'Level up'], ['my turn: …', 'Turn advice from the assistant'], ['undo', 'Undo the last change'],
  ],
};
/** Aide de la barre de commande dans une langue : [[exemple, description]], exemples dans la langue elle-même. */
export const helpFor = (lang = 'fr') => HELP_BY_LANG[lang === 'en' ? 'en' : 'fr'];

/** Aide de la barre de commande (forme historique) : [exemple, description FR, description EN]. */
export const HELP = Object.freeze([
  ['-7 gobelin / -7 goblin', 'Dégâts (PV temporaires d’abord)', 'Damage (temp HP first)'],
  ['+8 / soin 8 / heal 8', 'Soins', 'Healing'], ['temp 5', 'PV temporaires', 'Temporary HP'],
  ['+12 po / paye 3 pa / +12 gp / pay 3 sp', 'Argent (pc, pa, pe, po, pp)', 'Money (cp, sp, ep, gp, pp)'],
  ['achète corde 1 po / buy rope 1 gp', 'Achat : débite et ajoute', 'Buy: pay and add the item'],
  ['3 flèches / 3 arrows', 'Munitions tirées (moitié récupérée en fin de combat)', 'Ammunition shot (half recovered after combat)'],
  ['utilise trousse / use healer’s kit', 'Utiliser un objet', 'Use an item'], ['trouve dague x2 / found dagger x2', 'Ajouter un objet', 'Add an item'],
  ['potion', 'Boire une potion de guérison (2d4+2)', 'Drink a Potion of Healing (2d4+2)'],
  ['empoisonné / - empoisonné / poisoned', 'Ajouter / retirer un état', 'Add / remove a condition'], ['insp', 'Inspiration héroïque', 'Heroic Inspiration'],
  ['emplacement 2 / slot 2 / pacte', 'Dépenser un emplacement de sort', 'Expend a spell slot'],
  ['concentration bénédiction / conc off', 'Concentration', 'Concentration'], ['rage / second souffle / focus 2', 'Dépenser une ressource de classe', 'Spend a class resource'],
  ['combat 17 / round / fin combat', 'Suivi du combat', 'Combat tracking'], ['note : …', 'Note de session', 'Session note'], ['1d20+6 adv', 'Lancer des dés', 'Roll dice'],
  ['mort succès / death save 20', 'Jets contre la mort', 'Death saves'], ['repos court / rest long', 'Repos', 'Rests'], ['dv 5 3 / hd 1d8', 'Dépenser des dés de vie', 'Spend Hit Point Dice'],
  ['session 5 / fin de session', 'Sessions', 'Sessions'], ['niveau 5 / level 5', 'Montée de niveau', 'Level up'],
  ['mon tour : … / my turn: …', 'Conseil de l’assistant pour ton tour', 'Turn advice from the assistant'], ['annule / undo', 'Annuler la dernière modification', 'Undo the last change'],
]);

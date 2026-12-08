/* Palette de commandes (3.0, UX1, chantier palette-annuler) : logique pure (sans DOM ni réseau), testée par
   test/web/palette.test.js. core/palette.js (chargée à la demande) l'habille : feuille, liste, clavier, recherche.

   Un seul champ réunit quatre groupes :
   - « Aller à » (go) : les écrans permis (nom dans les deux langues et synonymes) ;
   - « Faire » (do) : la barre de commande de la fiche (analyseur partagé shared/rules/parser.js, réutilisé tel quel),
     annuler / rétablir, suggestions de l'écran courant ;
   - « Chercher » (search) : la recherche existante (GET …/search, ajoutée par palette.js) et « Tout voir » ;
   - « Lancer » (roll) : dés (« 2d6+3 », « 1d20 avantage ») et jets de la fiche (« jet de Discrétion », « dex save »).
   Chaque résultat est une donnée ({ id, group, kind, … }) : palette.js lui donne un libellé et l'exécute par les mêmes
   routes que les écrans (rien n'est calculé ou permis ici). */
import { parseCommand } from '../../../shared/rules/parser.js';
import { SKILLS, ABILITIES, findSkill, findAbility } from '../../../shared/i18n-terms.js';
import { norm } from '../../../shared/rules/util.js';

/** Ordre de base des groupes (le groupe le plus probable passe devant). */
export const GROUPS = ['go', 'do', 'search', 'roll'];
export const MAX_VIEWS = 6;
export const MAX_RECENTS = 6;

/**
 * Synonymes des écrans (FR et EN, sans accents) : ce qu'on tape pour y aller sans connaître le nom exact. Le nom de
 * l'écran dans les deux langues est ajouté par palette.js (textes de l'interface).
 */
export const SYNONYMS = {
  dashboard: ['accueil', 'tableau de bord', 'home', 'dashboard', 'ce soir', 'tonight'],
  session: ['session', 'seance', 'soiree', 'fil', 'game night', 'log'],
  combat: ['combat', 'initiative', 'rencontre en cours', 'fight', 'encounter', 'tour'],
  des: ['des', 'jets', 'lancer', 'dice', 'rolls', 'roll'],
  voyage: ['voyage', 'route', 'travel', 'journey'],
  fiche: ['fiche', 'personnage', 'perso', 'pv', 'sheet', 'character', 'hp', 'statut', 'status'],
  sac: ['sac', 'inventaire', 'equipement', 'objets', 'bag', 'inventory', 'gear', 'items'],
  carnet: ['carnet', 'notes', 'mes notes', 'notebook', 'journal'],
  collections: ['registres', 'collections', 'musee', 'registers'],
  objectifs: ['objectifs', 'buts', 'goals', 'objectives'],
  moi: ['mon espace', 'moi', 'me', 'my space'],
  wiki: ['wiki', 'base commune', 'encyclopedie', 'pnj', 'lieux', 'factions', 'npc', 'places', 'lore'],
  activite: ['activite', 'nouveautes', 'quoi de neuf', 'activity', 'news'],
  quetes: ['quetes', 'missions', 'quests'],
  chronologie: ['chronologie', 'historique', 'resume', 'timeline', 'history', 'recap'],
  butin: ['butin', 'tresor', 'partage', 'coffre', 'dettes', 'loot', 'treasure', 'stash', 'debts'],
  rumeurs: ['rumeurs', 'ragots', 'rumors', 'rumours'],
  citations: ['citations', 'repliques', 'quotes'],
  relations: ['relations', 'liens', 'relationships'],
  documents: ['documents', 'aides de jeu', 'handouts', 'documents'],
  boite: ['boite', 'boite aux lettres', 'courrier', 'inbox', 'mailbox'],
  carte: ['carte', 'plan', 'plateau', 'map', 'board'],
  expeditions: ['expeditions', 'sorties', 'expeditions', 'outings'],
  dispos: ['disponibilites', 'dispos', 'calendrier', 'availability', 'calendar'],
  'ecran-mj': ['ecran du mj', 'ecran mj', 'gm screen'],
  preparation: ['preparation', 'preparer', 'prep', 'prepare'],
  rencontres: ['rencontres', 'monstres', 'encounters', 'monsters'],
  generateurs: ['generateurs', 'tables aleatoires', 'generators', 'random tables'],
  regles: ['regles', 'srd', 'compendium', 'sorts', 'monstres', 'rules', 'spells'],
  recherche: ['recherche', 'chercher', 'search', 'find'],
  claude: ['claude', 'assistant', 'ia', 'ai'],
  aide: ['aide', 'guide', 'help', 'manual'],
  settings: ['reglages', 'parametres', 'preferences', 'options', 'settings', 'preferences'],
  corbeille: ['corbeille', 'supprimes', 'restaurer', 'trash', 'bin', 'deleted', 'restore'],
  pantheon: ['pantheon', 'morts', 'hall of fame', 'fallen'],
  succes: ['succes', 'trophees', 'achievements', 'trophies'],
  armoiries: ['armoiries', 'blason', 'heraldry', 'coat of arms'],
  livre: ['livre', 'livre de campagne', 'book', 'campaign book'],
};

/** Verbes de navigation qu'on peut taper devant un nom d'écran (« aller à la carte », « open map »). */
const NAV_VERB = /^(?:aller (?:a|au|aux|sur|dans)|va (?:a|au|aux|sur|dans)|ouvrir|ouvre|afficher|affiche|voir|go to|go|open|show|view)\s+(?:(?:la|le|les|l|mon|ma|mes|the|my)\s+)?/;
/** Mots d'avantage et de désavantage en fin de jet. */
const ADV = /\s+(?:avec\s+)?(?:avantage|advantage|adv)$/;
const DIS = /\s+(?:avec\s+)?(?:desavantage|disadvantage|dis)$/;

/** Texte normalisé (minuscules, sans accents, espaces simples). */
export const fold = (s) => norm(s).replace(/-/g, ' ');

/**
 * Jet de la fiche : compétence, sauvegarde ou test de caractéristique, en français ou en anglais. Renvoie
 * { type: 'skill' | 'save' | 'ability', id, adv, dis } ou null.
 * « jet de Discrétion », « discrétion », « test de Force », « sauvegarde de Sagesse », « jds dex », « stealth check »,
 * « wis save », « strength check », « perception avantage ».
 */
export function parseCheck(raw) {
  let s = fold(raw);
  if (!s) return null;
  let adv = false, dis = false;
  if (DIS.test(s)) { dis = true; s = s.replace(DIS, ''); } else if (ADV.test(s)) { adv = true; s = s.replace(ADV, ''); }
  s = s.replace(/^(?:lancer|lance|fais|faire|roll|make)\s+(?:un |une |a |an )?/, '').trim();
  let m;
  // sauvegardes : « jet de sauvegarde de Sagesse », « sauvegarde dex », « jds sag », « wis save », « dexterity saving throw »
  if ((m = /^(?:jet de |jet d )?(?:sauvegarde|sauv|jds|js)\s+(?:de |d |du )?(.+)$/.exec(s)) || (m = /^(?:save|saving throw)\s+(.+)$/.exec(s)) || (m = /^(.+?)\s+(?:save|saving throw|sauvegarde)$/.exec(s))) {
    const a = findAbility(m[1].trim());
    return a ? { type: 'save', id: a.id, adv, dis } : null;
  }
  // « jet de X », « test de X », « X check », « X test », « check X »
  let name = null;
  if ((m = /^(?:jet|test|tirage)\s+(?:de |d |du |des )?(.+)$/.exec(s))) name = m[1];
  else if ((m = /^(.+?)\s+(?:check|test|roll)$/.exec(s))) name = m[1];
  else if ((m = /^check\s+(.+)$/.exec(s))) name = m[1];
  const bare = !name;
  name = (name || s).trim();
  const sk = findSkill(name);
  if (sk) return { type: 'skill', id: sk.id, adv, dis };
  // un nom de caractéristique seul (« force ») reste un écran ou une recherche ; « test de Force » est un jet
  const ab = bare ? null : findAbility(name);
  return ab ? { type: 'ability', id: ab.id, adv, dis } : null;
}

/** Nom (FR, EN) d'une compétence ou d'une caractéristique d'un jet ({ type, id } de parseCheck, ou { type, ref } d'un résultat). */
export function checkTerm(check) {
  const list = check?.type === 'skill' ? SKILLS : ABILITIES;
  const id = check?.ref || check?.id;
  const x = list.find((y) => y.id === id);
  return x ? { en: x.en, fr: x.fr, ab: x.ab || x.id } : null;
}

/**
 * Écrans qui correspondent à la saisie. views : [{ id, names: [libellés…] }] (ordre de la navigation). Renvoie
 * [{ id, score }] (100 exact, 80 début du nom, 60 début d'un mot, 40 contenu), du meilleur au moins bon.
 */
export function matchViews(raw, views, max = MAX_VIEWS) {
  const q0 = fold(raw);
  if (!q0) return [];
  const verb = NAV_VERB.test(q0);
  const q = q0.replace(NAV_VERB, '').trim();
  if (!q) return [];
  const out = [];
  (views || []).forEach((v, i) => {
    const names = [...new Set([...(v.names || []), ...(SYNONYMS[v.id] || [])].map(fold).filter(Boolean))];
    let best = 0;
    for (const n of names) {
      const sc = n === q ? 100 : n.startsWith(q) ? 80 : n.split(' ').some((w) => w.startsWith(q)) ? 60 : q.length >= 3 && n.includes(q) ? 40 : 0;
      if (sc > best) best = sc;
    }
    if (best) out.push({ id: v.id, score: Math.min(100, best + (verb ? 10 : 0)), i });
  });
  return out.sort((a, b) => b.score - a.score || a.i - b.i).slice(0, max).map(({ id, score }) => ({ id, score }));
}

/** Commandes qui ouvrent un écran ou une feuille : la palette se ferme avant de les lancer. */
export const OPENS_UI = new Set(['help', 'nav', 'levelUp', 'shortRest', 'ai', 'aiTurn', 'concentration']);

/**
 * Analyse de la saisie. env : { lang, views: [{ id, names }], canAct (écrire : ni invité ni campagne archivée),
 * canRoll, sheet (fiche du personnage affiché ou null), names (noms du personnage), suggestions (résultats de l'écran
 * courant, déjà construits par suggestionsFor), recents, undo: libellé | null, redo: libellé | null }.
 * Renvoie { items, primary, command } : items dans l'ordre d'affichage (groupe le plus probable d'abord).
 */
export function analyse(raw, env = {}) {
  const q = String(raw || '').trim();
  const items = [];
  if (!q) {
    for (const r of (env.recents || []).slice(0, MAX_RECENTS)) items.push({ ...r, group: 'recent', id: 'recent:' + r.id });
    for (const s of env.suggestions || []) items.push({ ...s, group: 'do' });
    if (env.undo) items.push({ id: 'undo', group: 'do', kind: 'undo', label: env.undo });
    if (env.redo) items.push({ id: 'redo', group: 'do', kind: 'redo', label: env.redo });
    return { items, primary: items[0]?.group || null, command: null };
  }
  const command = parseCommand(q, env.lang || 'fr', { sheet: env.sheet || undefined, names: env.names || [] });
  const check = env.canRoll ? parseCheck(q) : null;
  const views = matchViews(q, env.views || []);
  if (check) items.push({ id: `check:${check.type}:${check.id}`, group: 'roll', kind: 'check', type: check.type, ref: check.id, adv: check.adv, dis: check.dis });
  let strong = !!check;
  // « avantage », « désavantage » (advantage, disadvantage, adv, dis) seuls : un d20 avec avantage ou désavantage
  const bare = env.canRoll && !check ? BARE_D20[fold(q).replace(/[^a-z]/g, '')] : null;
  if (bare) {
    const text = `1d20 ${bare === 'adv' ? 'adv' : 'dis'}`;
    items.push({ id: 'roll:1d20:' + bare, group: 'roll', kind: 'roll', text, expr: '1d20', adv: bare === 'adv', dis: bare === 'dis' });
    strong = true;
  } else if (command && command.c === 'roll' && env.canRoll) {
    items.push({ id: 'roll:' + command.args.expr, group: 'roll', kind: 'roll', text: q, expr: command.args.expr, adv: !!command.args.adv, dis: !!command.args.dis });
    strong = true;
  } else if (command && command.c === 'undo') {
    if (env.undo) items.push({ id: 'undo', group: 'do', kind: 'undo', label: env.undo });
    strong = true;
  } else if (command && env.canAct && !['unknown', 'nav', 'roll'].includes(command.c)) {
    items.push({ id: 'cmd:' + q, group: 'do', kind: 'cmd', text: q, c: command.c, opensUi: OPENS_UI.has(command.c) });
    strong = true;
  }
  for (const v of views) items.push({ id: 'go:' + v.id, group: 'go', kind: 'nav', view: v.id, score: v.score });
  // 3.1 (UX11) : recherche dès la première lettre
  if (q.length >= 1 && !strong) items.push({ id: 'search:' + q, group: 'search', kind: 'searchPage', q, weak: true });
  const top = views[0]?.score || 0;
  const primary = top >= 100 ? 'go' : check || items.some((x) => x.kind === 'roll') ? 'roll' : items.some((x) => x.group === 'do') ? 'do' : top >= 60 ? 'go' : items.length ? (views.length ? 'go' : 'search') : null;
  return { items: order(items, primary), primary, command };
}

/** Trie par groupe (le groupe principal d'abord), en gardant l'ordre à l'intérieur d'un groupe. */
export function order(items, primary) {
  const groups = primary ? [primary, ...GROUPS.filter((g) => g !== primary)] : GROUPS;
  const rank = (g) => (g === 'recent' ? -1 : groups.indexOf(g) < 0 ? 99 : groups.indexOf(g));
  return items.map((x, i) => ({ x, i })).sort((a, b) => rank(a.x.group) - rank(b.x.group) || a.i - b.i).map((a) => a.x);
}

/**
 * Ajoute les résultats de la recherche (déjà mis en forme par palette.js, group 'search') avant « Tout voir ».
 * Un résultat de recherche n'est jamais « faible » : il devient choisissable par défaut.
 */
export function mergeSearch(items, found, primary) {
  const rest = items.filter((x) => x.group !== 'search' || x.kind === 'searchPage');
  const page = rest.filter((x) => x.kind === 'searchPage');
  const others = rest.filter((x) => x.kind !== 'searchPage');
  const p = primary === 'search' || (!primary && found.length) ? 'search' : primary;
  return order([...others, ...found.map((f) => ({ ...f, group: 'search' })), ...page], p);
}

/**
 * Résultat choisi par défaut : le premier, sauf s'il n'est qu'un repli (« Tout voir dans la recherche ») : alors aucun
 * (-1), et Entrée lance la saisie comme une commande (la barre dit si elle ne la comprend pas).
 */
export function defaultIndex(items) {
  if (!items?.length) return -1;
  return items[0].weak ? -1 : 0;
}

/** Résultat suivant ou précédent (flèches), en boucle ; -1 quand rien n'est choisi. */
export function step(index, dir, n) {
  if (!n) return -1;
  if (index < 0) return dir > 0 ? 0 : n - 1;
  return (index + dir + n) % n;
}

/**
 * Suggestions de l'écran courant (palette vide). screen : id de la vue ; env : { lang, canAct, canRoll, hasSheet,
 * combat: { canDrive, turnId, turnName, canHp } | null }. Libellés donnés par palette.js (clé pal.s.<sid>).
 */
export function suggestionsFor(screen, env = {}) {
  const fr = (env.lang || 'fr') !== 'en';
  const out = [];
  const fill = (sid, text) => out.push({ id: 's:' + sid, kind: 'prefill', sid, text });
  const cmd = (sid, text) => out.push({ id: 's:' + sid, kind: 'cmd', sid, text, c: sid });
  if (['fiche', 'moi', 'sac', 'perso'].includes(screen) && env.canAct && env.hasSheet) {
    fill('heal', fr ? 'soin ' : 'heal ');
    fill('damage', fr ? 'dégâts ' : 'damage ');
    cmd('shortRest', fr ? 'repos court' : 'short rest');
    cmd('longRest', fr ? 'repos long' : 'long rest');
  }
  if (screen === 'combat' && env.combat) {
    if (env.combat.canDrive && env.combat.turnId) out.push({ id: 's:next', kind: 'action', sid: 'next', action: 'combat-next' });
    if (env.combat.canHp && env.combat.turnId) out.push({ id: 's:dmg', kind: 'action', sid: 'dmg', action: 'combat-dmg', target: env.combat.turnId, name: env.combat.turnName || '' });
  }
  if (['session', 'wiki', 'e', 'carnet', 'dashboard'].includes(screen) && env.canAct) fill('note', fr ? 'note : ' : 'note: ');
  if (['des', 'fiche', 'combat'].includes(screen) && env.canRoll) out.push({ id: 's:d20', kind: 'roll', sid: 'd20', expr: '1d20', text: '1d20' });
  return out;
}

/** Mots qui, seuls, demandent un d20 avec avantage ou désavantage (comparés sans accents ni espaces). */
const BARE_D20 = { avantage: 'adv', advantage: 'adv', adv: 'adv', desavantage: 'dis', disadvantage: 'dis', dis: 'dis' };

/** Garde un résultat lancé dans les récents (le plus récent d'abord, sans doublon, au plus MAX_RECENTS). */
export function pushRecent(list, item, max = MAX_RECENTS) {
  if (!item || ['prefill', 'undo', 'redo', 'searchPage'].includes(item.kind)) return (list || []).slice(0, max);
  const id = String(item.id).replace(/^recent:/, '');
  const keep = { ...item, id };
  delete keep.group; delete keep.weak; delete keep.score; delete keep.html;
  return [keep, ...(list || []).filter((x) => x.id !== id)].slice(0, max);
}

/**
 * Cible du panneau latéral (UX17, Maj+Entrée) d'un résultat : { type, id } ou null (écran, commande, jet : ouverture
 * normale). Contrat de gestes-panneaux : ouvrirPanneau({ type: 'entry' | 'character' | 'rule', id }).
 */
export function panelTarget(item) {
  if (!item) return null;
  if (item.kind === 'entry' && item.entryId) return { type: 'entry', id: item.entryId };
  if (item.kind === 'char' && item.charId) return { type: 'character', id: item.charId };
  if (item.kind === 'srd' && item.srd) return { type: 'rule', id: `${item.srd.kind}:${item.srd.id}` };
  return null;
}

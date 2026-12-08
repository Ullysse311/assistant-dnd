// Connecteur Claude (3.1, lot 7, IA1) : vues MCP Apps (extension officielle « io.modelcontextprotocol/ui »,
// spécification stable 2026-01-26). Cinq outils de lecture portent une vue riche : get_character (fiche), get_combat
// (ordre d'initiative), get_map (carte et brouillard), get_poll (sondage, avec vote), srd_get (bloc de statistiques).
// - La vue est une ressource ui://grimoire/<vue> (text/html;profile=mcp-app) : page autonome assemblée par
//   scripts/mcp-apps.mjs depuis web/src/mcp-apps/, sans donnée ; l'outil la désigne dans tools/list (_meta.ui.resourceUri,
//   et l'ancienne clé « ui/resourceUri ») ;
// - ses DONNÉES arrivent par l'hôte avec le résultat de l'outil (ui/notifications/tool-result) : projection du résultat
//   de l'outil (structuredContent), posée dans _meta["grimoire/vue"] par le crochet après l'outil. Contrat : une vue ne
//   contient rien que l'outil ne renverrait pas — la projection ne lit que ce résultat, ou (carte) la même lecture que
//   l'outil (entries.get avec l'acteur du membre, brouillard appliqué par le serveur, même option as_players) ;
// - un client sans MCP Apps ignore _meta : le texte de l'outil reste la réponse complète (repli exigé par l'extension).
import fs from 'node:fs';
import path from 'node:path';
import * as entries from '../services/entries.js';
import * as characters from '../services/characters.js';
import { fullMapView } from '../services/cartes.js';
import { computed } from '../services/sheetsummary.js';
import { projectMapData } from '../../shared/mapdata.js';
import { conditionInfo, ABILITIES } from '../../shared/i18n-terms.js';
import { formerCount, formerJson } from '../lib/former.js';
import { TEXT } from './i18n.js';
import { distText } from './v2.js';
import { MIME_APP, EXT_UI } from './connexions.js';

/** Vues : nom → outil qui la porte, titre et description de la ressource (FR, EN). */
export const VUES = Object.freeze({
  fiche: { outil: 'get_character', titre: ['Vue : fiche de personnage', 'View: character sheet'], description: ['Fiche lisible (PV, CA, caractéristiques, compétences, attaques, sorts) affichée avec get_character.', 'Readable sheet (HP, AC, abilities, skills, attacks, spells) shown with get_character.'] },
  combat: { outil: 'get_combat', titre: ['Vue : combat en cours', 'View: current combat'], description: ['Ordre d’initiative et état des combattants, affiché avec get_combat.', 'Initiative order and combatants, shown with get_combat.'] },
  carte: { outil: 'get_map', titre: ['Vue : carte', 'View: map'], description: ['Carte dessinée avec son brouillard, affichée avec get_map.', 'Drawn map with its fog, shown with get_map.'] },
  sondage: { outil: 'get_poll', titre: ['Vue : sondage', 'View: poll'], description: ['Sondage de la soirée, ses comptes et un vote confirmé dans la vue, affiché avec get_poll.', 'Game night poll, its counts and a vote confirmed in the view, shown with get_poll.'] },
  'bloc-stats': { outil: 'srd_get', titre: ['Vue : fiche de règles', 'View: rules entry'], description: ['Bloc de statistiques d’un monstre (ou fiche de règles), affiché avec srd_get.', 'Monster stat block (or rules entry), shown with srd_get.'] },
});
export const SCHEMA_UI = 'ui://grimoire/';
export const uriVue = (vue) => `${SCHEMA_UI}${vue}`;
const VUE_DE_OUTIL = new Map(Object.entries(VUES).map(([v, d]) => [d.outil, v]));
export const vueDe = (outil) => VUE_DE_OUTIL.get(outil) || null;
export const estUi = (uri) => typeof uri === 'string' && uri.startsWith('ui://');
/** Politique de sécurité demandée à l'hôte : aucun domaine (ni réseau, ni ressource extérieure, ni cadre). */
export const CSP = Object.freeze({ connectDomains: [], resourceDomains: [], frameDomains: [], baseUriDomains: [] });

/** _meta d'un outil qui porte une vue (null sinon) : clé de la spécification et ancienne clé plate, encore lue par des hôtes. */
export function metaVue(outil) {
  const v = vueDe(outil);
  if (!v) return null;
  const resourceUri = uriVue(v);
  return { ui: { resourceUri }, 'ui/resourceUri': resourceUri };
}

/** Les vues comme ressources (resources/list), dans la langue du compte. */
export function ressourcesUi(lang) {
  const i = lang === 'en' ? 1 : 0;
  return Object.entries(VUES).map(([v, d]) => ({ uri: uriVue(v), name: `vue-${v}`, title: d.titre[i], description: d.description[i], mimeType: MIME_APP }));
}

// ---------------------------------------------------------------- pages
const PAGES = new Map();
let assembleur = null;
/** Page d'une vue : le fichier assemblé (web/dist/mcp-apps) en production ; ailleurs, assemblée en mémoire depuis les sources
    (toujours à jour pendant les tests), ou le fichier si l'assembleur (esbuild, dépendance de développement) manque. */
async function pageDe(ctx, vue) {
  const fichier = path.join(ctx.config?.webDist || path.join(process.cwd(), 'web', 'dist'), 'mcp-apps', `${vue}.html`);
  const cle = `${fichier}`;
  if (PAGES.has(cle)) return PAGES.get(cle);
  const lireFichier = () => (fs.existsSync(fichier) ? fs.readFileSync(fichier, 'utf8') : null);
  let html = process.env.NODE_ENV === 'production' ? lireFichier() : null;
  if (html == null) {
    try {
      assembleur ??= import('../../scripts/mcp-apps.mjs');
      html = (await (await assembleur).assembler({ vues: [vue], minify: true, version: ctx.version || 'dev' })).get(vue) ?? null;
    } catch (e) {
      ctx.log?.warn?.(`MCP Apps : vue ${vue} non assemblée en mémoire (${e?.message || e}) ; fichier assemblé utilisé`);
      html = lireFichier();
    }
  }
  if (html != null) PAGES.set(cle, html);
  return html;
}
/** Oublie les pages gardées (tests). */
export const oublierPages = () => PAGES.clear();

/**
 * Contenu de resources/read pour une URI ui:// ; null si la vue n'existe pas.
 * @param {any} ctx @param {string} uri
 */
export async function lireUi(ctx, uri) {
  const vue = String(uri).slice(SCHEMA_UI.length);
  if (!String(uri).startsWith(SCHEMA_UI) || !Object.hasOwn(VUES, vue)) return null;
  const text = await pageDe(ctx, vue);
  if (text == null) return null;
  return { uri, mimeType: MIME_APP, text, _meta: { ui: { csp: CSP, prefersBorder: true } } };
}

// ---------------------------------------------------------------- projections (données des vues)
const num = (x) => (Number.isFinite(Number(x)) ? Number(x) : null);

/**
 * Fiche : ce que get_character rend (personnage projeté par le service : fiche masquée, accès « nom » ou « état »),
 * mis en forme pour la vue avec les valeurs du moteur (les mêmes que « Valeurs calculées » du texte de l'outil).
 * @param {{ lang: string, T: (en: string, fr: string) => string, style: string }} B @param {any} c
 */
export function vueFiche(B, c) {
  if (!c || typeof c !== 'object') return null;
  const { lang, T } = B;
  const t = TEXT[lang === 'en' ? 'en' : 'fr'];
  const R = characters.rulesSync();
  const conds = (c.conditions || []).map((n, i) => { const ci = conditionInfo(c.conditionIds?.[i]); return ci ? T(ci.en, ci.fr) : String(n); });
  const base = {
    id: c.id, name: c.name, access: c.access, mine: !!c.mine, owner: c.mine ? null : c.ownerName || null,
    status: t.charStatus?.[c.status] || c.status || null, hpState: c.hpState ? t.hp[c.hpState] || c.hpState : null,
    conditions: c.access === 'name' ? [] : conds,
  };
  if (c.access !== 'name') {
    if (c.sheet) R?.useRules?.(c.sheet);
    const cls = (c.classes || []).map((x) => {
      const cl = R?.getClass?.(x.id) || (x.en ? { en: x.en, fr: x.fr || x.en, subclasses: {} } : null), sub = cl?.subclasses?.[x.subclass];
      return `${cl ? T(cl.en, cl.fr) : x.id} ${x.level ?? ''}`.trim() + (x.subclass ? `, ${sub ? T(sub.en, sub.fr) : String(x.subclass)}` : '');
    }).join(' / ');
    const sp = c.species ? R?.getSpecies?.(c.species) : null;
    Object.assign(base, { species: sp ? T(sp.en, sp.fr || sp.en) : c.species || null, classes: cls || null, level: c.level ?? null });
  }
  const s = c.sheet;
  if (!s) return base;
  let d = null;
  try { d = R?.derive ? R.derive(s) : null; } catch { d = null; }
  /** @type {Record<string, any>} */
  const k = computed(R, s) || {};
  const abbr = (a) => (lang === 'en' || B.style !== 'french' ? a.abbr.en : a.abbr.fr);
  return {
    ...base,
    hp: s.hp && typeof s.hp === 'object' ? { current: num(s.hp.current), max: num(s.hp.max), temp: num(s.hp.temp) || 0 } : null,
    ac: k.ac ?? (typeof s.ac === 'object' ? null : num(s.ac)),
    initiative: k.initiative ?? null, speed: k.speed != null ? distText(k.speed, lang) : null, pb: k.proficiencyBonus ?? null,
    passive: d?.passive?.perception ?? null,
    abilities: d ? ABILITIES.map((a) => ({ id: a.id, abbr: abbr(a), name: T(a.en, a.fr), score: num(d.abilities?.[a.id]), mod: num(d.mods?.[a.id]), save: num(k.saves?.[a.id]), prof: !!d.saves?.[a.id]?.prof })) : [],
    skills: d ? Object.entries(d.skills || {}).map(([id, v]) => ({ id, name: T(v.en, v.fr), bonus: num(k.skills?.[id]), prof: Number(v.prof) || 0 })) : [],
    attacks: (k.attacks || []).map((a) => ({ name: lang === 'en' ? a.name : a.nameFr || a.name, toHit: a.toHit, damage: a.damage || '', mastery: a.mastery || null })),
    spellDc: k.spellSaveDc ?? null, spellAttack: k.spellAttack ?? null,
    slots: (k.spellSlots || []).filter((x) => x.max > 0).map((x) => ({ level: x.level, available: x.available, max: x.max })),
    pact: k.pactSlots ? { level: k.pactSlots.level, available: k.pactSlots.available, max: k.pactSlots.max } : null,
    resources: (k.resources || []).map((r) => ({ name: T(r.name, r.nameFr), left: r.left, max: r.max })),
    exhaustion: k.exhaustion || 0,
    xp: d?.xp && (d.xp.total || d.xp.log) ? { total: d.xp.total, next: d.xp.next ?? null } : null,
  };
}

/**
 * Combat : l'ordre d'initiative tel que get_combat le rend (PV cachés et combattants cachés déjà retirés par le service).
 * @param {{ lang: string, T: (en: string, fr: string) => string }} B @param {any} cb
 */
export function vueCombat(B, cb) {
  if (!cb) return { combat: null };
  const t = TEXT[B.lang === 'en' ? 'en' : 'fr'];
  const condL = (x) => { const ci = conditionInfo(x); return ci ? B.T(ci.en, ci.fr) : x === 'exhaustion' ? B.T('Exhaustion', 'Épuisement') : String(x); };
  const order = (cb.order || []).map((c) => ({
    name: c.name, init: c.init ?? null, kind: c.kind || null,
    hp: c.hp && c.hp.current != null ? { current: num(c.hp.current), max: num(c.hp.max), temp: num(c.hp.temp) || 0 } : null,
    hpState: !(c.hp && c.hp.current != null) && c.hpState ? t.hp[c.hpState] || c.hpState : null,
    conditions: (c.conditions || []).map(condL), current: !!c.current, mine: !!c.mine,
  }));
  return { combat: { name: cb.name, round: cb.round ?? 1, current: order.find((c) => c.current)?.name || null, order } };
}

/** Sondage : le sondage tel que get_poll le rend (vote secret : jamais de nom). */
export function vueSondage(p) {
  if (!p) return { poll: null };
  return { poll: { id: p.id, question: p.question, open: !!p.open, secret: !!p.secret, endsAt: p.endsAt || null, closedAt: p.closedAt || null, total: p.total || 0, mine: p.mine ?? null, winners: p.winners || [], options: (p.options || []).map((o) => ({ n: o.n, label: o.label, count: o.count ?? 0, pct: o.pct ?? 0, ...(Array.isArray(o.voters) ? { voters: o.voters } : {}) })) } };
}

/** Fiche de règles : la fiche que srd_get rend (statistiques cachées : seulement le nom, comme l'outil). */
export function vueRegle(sc) {
  if (!sc || !sc.kind) return null;
  if (sc.kind === 'monstre' && !sc.statsHidden) return { kind: sc.kind, item: sc.item, homebrew: !!sc.homebrew, hidden: !!sc.hidden };
  return { kind: sc.kind, item: sc.item ? { id: sc.item.id, n: sc.item.n, fr: sc.item.fr } : null, statsHidden: !!sc.statsHidden, homebrew: !!sc.homebrew, hidden: !!sc.hidden };
}

/**
 * Carte : la même lecture que get_map (entries.get avec l'acteur : brouillard et secrets retirés par le service pour un
 * lecteur qui n'est ni MJ ni auteur ; as_players : projection des joueurs, comme l'outil), repères tels que l'outil les rend.
 * @param {{ ctx: any, actorForEntry: (id: string, campaign?: string) => any }} B @param {any} args @param {any} sc
 */
export function vueCarte(B, args, sc) {
  if (!args?.map_id) return { maps: (sc?.items || []).map((m) => ({ id: m.id, title: m.title })).filter((m) => m.id) };
  const actor = B.actorForEntry(args.map_id, args.campaign);
  const e = entries.get(B.ctx, actor, args.map_id);
  if (e.type !== 'map') return null;
  const data = args.as_players ? projectMapData(e.data || {}) : e.data || {};
  const full = !args.as_players && fullMapView(actor, { owner_id: e.mine ? actor.userId : null });
  const pins = (sc?.pins || []).filter((p) => p.x != null && p.y != null).map((p) => ({ title: p.title, x: p.x, y: p.y }));
  return { title: e.title, mode: full ? 'full' : 'player', data, pins };
}

/**
 * Les données des vues valent-elles la peine pour ce client ? Oui s'il annonce l'extension MCP Apps, ou si on ne connaît
 * pas ses capacités (connexion vue avant un redémarrage) ; non pour un client connu qui ne l'annonce pas (il les ignorerait).
 * @param {{ caps?: any, connue?: boolean }} [conn]
 */
export const avecVues = (conn) => !conn?.connue || !!conn?.caps?.extensions?.[EXT_UI];

/**
 * Crochet après l'outil : pose les données de la vue dans _meta["grimoire/vue"] (outil réussi seulement).
 * @param {{ ctx: any, user: any, lang: string, T: (en: string, fr: string) => string, style: string, actorForEntry: (id: string, campaign?: string) => any, actif?: boolean }} B
 */
export function crochetVues(B) {
  const theme = typeof B.user?.prefs?.theme === 'string' ? B.user.prefs.theme : 'auto';
  return {
    /** @param {string} name @param {any} args @param {any} out */
    apres(name, args, out) {
      const vue = vueDe(name);
      if (!vue || B.actif === false || !out || out.isError) return out;
      const sc = out.structuredContent || {};
      let donnees = null;
      try {
        if (vue === 'fiche') donnees = vueFiche(B, sc.character);
        else if (vue === 'combat') donnees = vueCombat(B, sc.combat);
        else if (vue === 'sondage') donnees = sc.polls ? { polls: sc.polls.map((p) => vueSondage(p).poll) } : vueSondage(sc.poll);
        else if (vue === 'bloc-stats') donnees = vueRegle(sc);
        else if (vue === 'carte') donnees = vueCarte(B, args, sc);
      } catch (e) {
        // la vue est un plus : son échec ne fait jamais échouer l'outil (le texte reste la réponse)
        B.ctx.log?.warn?.(`MCP Apps ${vue}`, e?.message || e);
        donnees = null;
      }
      if (!donnees) return out;
      let meta = { vue, lang: B.lang, theme, style: B.style, donnees };
      if (B.lang === 'en' && formerCount(B.ctx)) meta = formerJson(meta);
      return { ...out, _meta: { ...(out._meta || {}), 'grimoire/vue': meta } };
    },
  };
}

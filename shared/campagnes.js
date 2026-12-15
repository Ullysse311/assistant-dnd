// Campagnes : MJ autonomes, quotas et cycle de vie (2.6, lot 5, A13 + A8). Logique pure, partagée par le serveur
// (services/quotas.js, services/lifecycle.js, services/campaignarchive.js) et le client (Réglages → Campagne et
// Administration). Ni DOM ni Node.
import { cleanPlan } from './scenes.js';

/** Périodes du quota d'IA : par jour ou par mois (date locale de la campagne). */
export const AI_PERIODS = ['day', 'month'];
/** Valeurs proposées à l'administrateur quand il donne le droit de créer des campagnes (réglage de l'administrateur). */
export const GRANT_DEFAULTS = Object.freeze({ maxCampaigns: 1, storageMb: 200, aiCalls: 300, aiPeriod: 'month' });
/** Bornes des réglages (au-delà, l'administrateur choisit « sans limite »). */
export const QUOTA_LIMITS = Object.freeze({ maxCampaigns: 50, storageMb: 100000, aiCalls: 100000 });

const MB = 1024 * 1024;
/** Octets → mégaoctets (une décimale). */
export const mbOf = (bytes) => Math.round((Number(bytes) || 0) / MB * 10) / 10;
/** Taille lisible : « 12,5 Mo » / « 12.5 MB » (Ko en dessous du mégaoctet). */
export function sizeText(bytes, lang = 'fr') {
  const b = Math.max(0, Number(bytes) || 0);
  const en = lang === 'en';
  const num = (x) => (en ? String(x) : String(x).replace('.', ','));
  if (b < MB) return `${num(Math.max(b ? 0.1 : 0, Math.round(b / 1024 * 10) / 10))} ${en ? 'KB' : 'Ko'}`;
  return `${num(mbOf(b))} ${en ? 'MB' : 'Mo'}`;
}

/**
 * État d'une consommation : 'none' (sans limite), 'ok', 'warn' (80 % ou plus), 'full' (limite atteinte).
 * pct : part utilisée (0 à 100, arrondie), null sans limite.
 */
export function usageState(used, max) {
  if (max == null) return { state: 'none', pct: null };
  const m = Number(max);
  if (!(m > 0)) return { state: 'full', pct: 100 };
  const pct = Math.min(100, Math.round((Number(used) || 0) / m * 100));
  return { state: used >= m ? 'full' : pct >= 80 ? 'warn' : 'ok', pct };
}

/** Clé de période d'une date locale AAAA-MM-JJ : le jour même, ou le mois (AAAA-MM). */
export const periodKey = (day, period) => (period === 'day' ? String(day).slice(0, 10) : String(day).slice(0, 7));

// ------------------------------------------------------------ cloner comme modèle

/** Pages publiées reprises par un clone (squelette du wiki) : PNJ, lieux, factions, objets, créatures, quêtes, cartes. */
export const CLONE_WIKI_TYPES = ['npc', 'place', 'faction', 'item', 'creature', 'quest', 'map', 'pin'];
/**
 * Outils du MJ repris par un clone (écrits par un MJ, visibles du MJ ou de la table) : tables, listes, pièges, boutiques,
 * rencontres préparées ; 2.10 (revue serveur) : ambiances sonores (avec leurs fichiers audio) et plans de séance pas
 * encore joués (préparation). Restent à la campagne d'origine : horloges, sondages, intermèdes, suivants (état de la
 * partie ou de ses personnages).
 */
export const CLONE_GM_TYPES = ['table', 'list', 'trap', 'shop', 'encounter', 'ambiance', 'plan'];
/** Réglages qui décrivent l'avancement du jeu et non la campagne : pas repris par un clone. */
export const CLONE_DROP_SETTINGS = ['gameDate', 'clock', 'display'];
/** Clés d'une carte qui portent l'état du jeu (plateau, région parcourue, donjon, carte des joueurs) : pas reprises par un clone. */
export const CLONE_DROP_MAP_KEYS = ['board', 'region', 'dungeon', 'calque'];

/**
 * Une entrée part-elle dans un clone ? row : { type, visibility, collab, owner_id, deleted_at } ; gmIds : MJ de la
 * campagne ; actorId : celui qui clone. Rien de privé d'un autre, ni personnages, soirées, combats, jets, notes privées.
 */
export function clonePick(row, { gmIds = [], actorId = null } = {}) {
  if (!row || row.deleted_at) return false;
  const gm = gmIds.includes(row.owner_id);
  if (CLONE_WIKI_TYPES.includes(row.type)) {
    if (row.visibility === 'group') return true;
    // préparation du MJ (fiches réservées aux MJ) : la sienne et celle des autres MJ, lisible par lui
    return gm && (row.visibility === 'gm' || (row.visibility === 'private' && row.owner_id === actorId));
  }
  // pages communes du wiki (notes publiées en écriture partagée)
  if (row.type === 'note') return row.visibility === 'group' && !!row.collab;
  if (row.type === 'plan' && !draftPlan(row.data)) return false;
  if (CLONE_GM_TYPES.includes(row.type)) return gm && (row.visibility === 'group' || row.visibility === 'gm' || (row.visibility === 'private' && row.owner_id === actorId));
  return false;
}

const dataOf = (v) => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return null; } };
/** Plan de séance pas encore joué (2.10) : brouillon dont aucune scène n'est en cours ni jouée. data : objet ou JSON. */
export function draftPlan(data) {
  const p = cleanPlan(dataOf(data));
  return p.status === 'draft' && !p.scenes.some((sc) => sc.status === 'live' || sc.status === 'played');
}
/**
 * Plan repris par un clone (2.10) : un brouillon sans soirée, sortie, écran de table, indice trouvé ni glissement ;
 * chaque scène redevient « à jouer » (une scène glissée vers un autre plan ne part pas) ; les liens vers une fiche qui
 * ne part pas sont retirés (keep : anciens identifiants repris ; absent : tout est gardé).
 */
export function clonePlanData(data, keep = null) {
  const p = cleanPlan(dataOf(data));
  const ok = (id) => !keep || keep.has(id);
  const scenes = p.scenes.filter((sc) => sc.status !== 'slipped').map((sc) => ({
    ...sc, place: sc.place && ok(sc.place) ? sc.place : null,
    npcs: sc.npcs.filter(ok), encounters: sc.encounters.filter(ok), handouts: sc.handouts.filter(ok), clues: sc.clues.filter(ok),
    status: 'todo', startedAt: null, spent: 0, playedAt: null, from: null, to: null,
  }));
  return { ...cleanPlan({}), scenes, clues: p.clues.filter(ok) };
}

/** Réglages d'un clone : tout, sauf l'avancement du jeu (date en jeu, suivi du temps, carte de l'écran de table). */
export function cloneSettings(settings) {
  const out = { ...(settings && typeof settings === 'object' ? settings : {}) };
  for (const k of CLONE_DROP_SETTINGS) delete out[k];
  delete out.secret;
  // 4.0 (table-joueurs) : le clone est mené par celui qui clone (MJ) : ni tenue par les joueurs, ni organisateurs
  delete out.tenue; delete out.organisateurs;
  return out;
}

/**
 * Données d'une entrée clonée : la carte perd son plateau, sa région parcourue, son donjon et sa carte des joueurs ; une quête redevient
 * ouverte ; un plan de séance redevient un brouillon (clonePlanData, keep : anciens identifiants repris).
 */
export function cloneData(type, data, { keep = null } = {}) {
  if (type === 'plan') return clonePlanData(data, keep);
  const d = { ...(data && typeof data === 'object' && !Array.isArray(data) ? data : {}) };
  if (type === 'map') for (const k of CLONE_DROP_MAP_KEYS) delete d[k];
  if (type === 'quest' && d.status && d.status !== 'personal') d.status = 'open';
  // traces de la partie : inscriptions, présents, rapports
  delete d.signups; delete d.present; delete d.reportId;
  return d;
}

// ------------------------------------------------------------ identifiants (clone et import)

/** Jeton d'identifiant du Grimoire (12 caractères alphanumériques), isolé (ni lettre ni chiffre autour). */
const ID_TOKEN = /(?<![A-Za-z0-9])[A-Za-z0-9]{12}(?![A-Za-z0-9])/g;
/**
 * Remplace dans un texte chaque identifiant connu par le nouveau (map : ancien → nouveau). Les identifiants sont tirés
 * au hasard sur 12 caractères : un mot ordinaire de 12 lettres n'est remplacé que s'il est lui-même un ancien identifiant.
 */
export function remapIds(text, map) {
  if (text == null || !map || !map.size) return text;
  return String(text).replace(ID_TOKEN, (m) => map.get(m) ?? m);
}
/** Idem pour une valeur JSON (objet, liste, texte) : renvoie une copie. */
export function remapJson(value, map) {
  if (value == null || !map?.size) return value;
  return JSON.parse(remapIds(JSON.stringify(value), map));
}
/**
 * Liens vers des fiches absentes du clone : « [[entry:ID|Libellé]] » devient « Libellé », « [[entry:ID]] » disparaît
 * (keep : identifiants gardés, déjà remplacés par les nouveaux).
 */
export function unlinkMissing(text, keep) {
  if (!text) return text;
  return String(text).replace(/\[\[entry:([A-Za-z0-9]{12})(?:\|([^\]]*))?\]\]/g, (m, id, label) => (keep.has(id) ? m : (label ?? '')));
}

// ------------------------------------------------------------ export vers un autre serveur

/**
 * Ce qui part dans l'archive d'une campagne. Ce que la table ou les MJ voient déjà part toujours ; ce qui est privé
 * à un membre (note privée ou partagée à une liste, personnage, jet privé, fichier privé) ne part qu'avec son accord
 * (consent : ensemble des comptes qui l'ont donné ; celui qui exporte vaut accord pour ses propres données).
 */
export function exportEntry(row, consent) {
  if (!row || row.deleted_at) return false; // corbeille : jamais
  if (row.visibility === 'group' || row.visibility === 'gm') return true;
  return consent.has(row.owner_id);
}
export const exportRoll = (row, consent) => row.visibility === 'group' || row.visibility === 'gm' || consent.has(row.user_id);
export const exportAsset = (row, consent) => row.visibility === 'group' || row.visibility === 'gm' || consent.has(row.owner_id);
/** Un commentaire part avec son entrée s'il était lisible par la table ou les MJ quand il a été écrit, ou avec l'accord de son auteur. */
export const exportComment = (row, consent) => !row.deleted_at && (!row.vis || row.vis === 'group' || row.vis === 'gm' || consent.has(row.author_id));

/** Nom de fichier sûr pour l'archive : « grimoire-campagne-mages-de-toulouse-2026-12-06.tar.gz ». */
export function archiveName(name, date = new Date()) {
  const slug = String(name || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'campagne';
  return `grimoire-campagne-${slug}-${date.toISOString().slice(0, 10)}.tar.gz`;
}

/** Identifiant libre pour un compte importé : le même, sinon suffixé (« remy-2 »), 32 caractères au plus. */
export function freeUsername(wanted, taken) {
  const base = String(wanted || 'joueur').replace(/[^A-Za-z0-9._-]/g, '').slice(0, 28) || 'joueur';
  const low = new Set([...taken].map((x) => String(x).toLowerCase()));
  if (base.length >= 3 && !low.has(base.toLowerCase())) return base;
  for (let i = 2; i < 1000; i++) {
    const c = `${base.padEnd(3, '0')}-${i}`;
    if (!low.has(c.toLowerCase())) return c;
  }
  return `${base}-${Date.now() % 100000}`;
}

/* Modules activables par campagne et vocabulaire (2.6, chantier A14). Module pur, partagé par le serveur, le client et
   le connecteur (aucun DOM, aucun accès à Node).

   - Un « module » regroupe un outil facultatif : ses écrans (vues), ses modules du tableau de bord, ses panneaux de
     l'écran du MJ, ses types d'entrée, ses outils du connecteur Claude et ses notifications.
   - Réglage de campagne `settings.modules = { off: [ids] }` : la liste des modules DÉSACTIVÉS. Sans réglage, rien n'est
     désactivé : une campagne existante ne voit rien changer tant que son MJ ne touche pas au réglage, et un module
     ajouté plus tard arrive allumé.
   - Un module « enfant » (`parent`) s'éteint avec son parent (l'équité des sorties avec les expéditions, la dîme et le
     marchand avec le butin) ; il garde son propre réglage pour le jour où le parent revient.
   - Les données d'un module désactivé restent dans la base, intactes ; elles reviennent à la réactivation.
   - Famille « West Marches » (`wm`) : les outils pensés pour une campagne à tables tournantes. Préréglages : « Campagne
     classique » éteint cette famille, « West Marches » la rallume (sans toucher aux autres modules), « Tout » rallume
     tout.
   - Vocabulaire `settings.vocab = { fr: { clé: texte }, en: { clé: texte } }` : mots de la campagne, une valeur par
     langue (vide = mot par défaut de l'appli). Clés : VOCAB_KEYS. */

/** Catalogue, dans l'ordre d'affichage. Noms français et anglais : messages du serveur et du connecteur (l'interface a
 *  ses propres textes, i18n `mod.<id>`, à parité, vérifiés par test). */
export const MODULES = Object.freeze([
  // ---- famille West Marches
  { id: 'expeditions', wm: true, name: { fr: 'Expéditions', en: 'Expeditions' },
    views: ['expeditions'], widgets: ['expeditions'], types: ['expedition'], tools: ['expedition_report_context'], notifs: ['expedition', 'chronicle', 'exp_gm', 'handover'] },
  { id: 'equite', wm: true, parent: 'expeditions', name: { fr: 'Équité des expéditions', en: 'Expedition fairness' } },
  { id: 'dispos', wm: true, name: { fr: 'Disponibilités', en: 'Availability' },
    views: ['dispos'], widgets: ['dispos'], types: ['calendar'], tools: ['propose_slots', 'answer_slots'] },
  { id: 'region', wm: true, name: { fr: 'Carte de région vivante', en: 'Living region map' } },
  { id: 'intermedes', wm: true, name: { fr: 'Intermèdes', en: 'Downtime' },
    views: ['intermedes'], types: ['downtime'], tools: ['downtime'], notifs: ['downtime'] },
  { id: 'dime', wm: true, parent: 'butin', name: { fr: 'Dîme de la guilde', en: 'Guild tithe' } },
  // ---- autres outils facultatifs
  { id: 'butin', name: { fr: 'Butin et trésor', en: 'Loot and treasure' },
    views: ['butin'], widgets: ['butin'], types: ['loot', 'stash', 'debt'] },
  { id: 'marchand', parent: 'butin', name: { fr: 'Marchand', en: 'Merchant' },
    types: ['shop'], tools: ['list_shops', 'buy_from_shop'] },
  // 2.9 (M12) : porteurs, porte-torches, gardes et mercenaires engagés pour une sortie (ou par le groupe)
  { id: 'suivants', name: { fr: 'Suivants et mercenaires', en: 'Hirelings and followers' },
    views: ['suivants'], types: ['follower'], tools: ['list_followers'], notifs: ['follower'] },
  { id: 'registres', name: { fr: 'Registres et collections', en: 'Registers and collections' },
    views: ['collections'], widgets: ['collection'], types: ['collection', 'collection_item'], tools: ['list_registers', 'add_register_entry'] },
  { id: 'trophees', name: { fr: 'Panthéon, succès et armoiries', en: 'Pantheon, achievements and coats of arms' },
    views: ['pantheon', 'succes', 'armoiries', 'vitrine'], widgets: ['pantheon', 'succes'], types: ['achievement'] },
  { id: 'livre', name: { fr: 'Livre de campagne', en: 'Campaign book' }, views: ['livre'] },
  // 2.8 (J7) : chronique de chaque personnage (vue, section de la fiche, annexe du livre, lien du Panthéon, impression)
  { id: 'chronique', name: { fr: 'Chronique des personnages', en: 'Character chronicles' }, views: ['chronique'] },
  // 2.9 (M10) : plan de séance en scènes (vue Scènes, panneau « Scène en cours » de l'écran du MJ, type « plan »)
  { id: 'scenes', name: { fr: 'Plan de session en scènes', en: 'Scene-by-scene session plan' }, views: ['scenes'], panels: ['scene'], types: ['plan'], tools: ['list_scenes', 'advance_scene', 'mark_clue_found'] },
  { id: 'citations', name: { fr: 'Citations', en: 'Quotes' }, views: ['citations'], widgets: ['citations'], types: ['quote'] },
  // 2.9 (M11) : ambiance sonore sur l'écran de table (fichiers audio du MJ, ambiances, pilotage depuis le téléphone)
  { id: 'ambiance', name: { fr: 'Ambiance sonore', en: 'Ambient sound' }, views: ['ambiance'], types: ['ambiance'], tools: ['set_ambiance'] },
  { id: 'rumeurs', name: { fr: 'Rumeurs', en: 'Rumors' }, views: ['rumeurs'], widgets: ['rumeurs'], types: ['rumor'] },
  { id: 'claude', name: { fr: 'Claude dans l’appli', en: 'Claude in the app' }, views: ['claude'], widgets: ['claude'] },
  { id: 'slack', name: { fr: 'Slack', en: 'Slack' } },
  // 3.2 (lot 10, BK9) : annonces de la campagne sur un salon Discord (webhook réglé par le MJ, toujours confirmées)
  { id: 'discord', name: { fr: 'Discord', en: 'Discord' } },
].map((m) => Object.freeze({ views: [], widgets: [], panels: [], types: [], tools: [], notifs: [], ...m })));

export const MODULE_IDS = Object.freeze(MODULES.map((m) => m.id));
export const WM_MODULES = Object.freeze(MODULES.filter((m) => m.wm).map((m) => m.id));
const BY_ID = new Map(MODULES.map((m) => [m.id, m]));
export const moduleById = (id) => BY_ID.get(id) || null;

const index = (field) => {
  const m = new Map();
  for (const mod of MODULES) for (const x of mod[field]) m.set(x, mod.id);
  return m;
};
const OF_VIEW = index('views');
const OF_WIDGET = index('widgets');
const OF_PANEL = index('panels');
const OF_TYPE = index('types');
const OF_TOOL = index('tools');
const OF_NOTIF = index('notifs');
/** Module d'une vue, d'un module du tableau de bord, d'un panneau de l'écran du MJ, d'un type d'entrée, d'un outil du
 *  connecteur, d'un genre de notification : identifiant du module, ou null (toujours là). */
export const moduleOfView = (id) => OF_VIEW.get(id) || null;
export const moduleOfWidget = (id) => OF_WIDGET.get(id) || null;
export const moduleOfPanel = (id) => OF_PANEL.get(id) || null;
export const moduleOfType = (type) => OF_TYPE.get(type) || null;
export const moduleOfTool = (name) => OF_TOOL.get(name) || null;
export const moduleOfNotif = (kind) => OF_NOTIF.get(kind) || null;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** Liste « off » propre : identifiants connus, sans doublon, dans l'ordre du catalogue. */
export function cleanOff(list) {
  const set = new Set((Array.isArray(list) ? list : []).map(String));
  return MODULE_IDS.filter((id) => set.has(id));
}
/**
 * Réglage `modules` propre ({ off: [...] }), ou null si la valeur n'est pas lisible. Accepte aussi une simple liste
 * (modules désactivés). Les identifiants inconnus sont écartés (un module retiré d'une version future ne casse rien).
 */
export function cleanModules(v) {
  if (Array.isArray(v)) return { off: cleanOff(v) };
  if (!isObj(v)) return null;
  if (v.off !== undefined && !Array.isArray(v.off)) return null;
  return { off: cleanOff(v.off) };
}

/** Modules désactivés tels que réglés par le MJ (sans la cascade des parents). */
export const offList = (settings) => cleanOff(settings?.modules?.off ?? (Array.isArray(settings?.modules) ? settings.modules : []));

/** Modules effectivement éteints : ceux du réglage, plus les enfants d'un module éteint. */
export function offModules(settings) {
  const off = new Set(offList(settings));
  for (const m of MODULES) if (m.parent && off.has(m.parent)) off.add(m.id);
  return off;
}
/** Module éteint par le MJ qui éteint celui-ci : lui-même, ou son parent (le marchand éteint avec le butin → butin). */
export function offCause(settings, id) {
  const off = new Set(offList(settings));
  if (off.has(id)) return id;
  const p = BY_ID.get(id)?.parent;
  return p && off.has(p) ? p : id;
}
/** Le module est-il allumé dans cette campagne ? (identifiant inconnu ou null : oui, rien ne s'éteint par erreur) */
export const isOn = (settings, id) => !id || !offModules(settings).has(id);

const collect = (settings, field) => {
  const out = new Set();
  for (const id of offModules(settings)) for (const x of BY_ID.get(id)[field]) out.add(x);
  return out;
};
/** Vues, modules du tableau de bord, panneaux, types d'entrée, outils du connecteur et notifications éteints. */
export const offViews = (settings) => collect(settings, 'views');
export const offWidgets = (settings) => collect(settings, 'widgets');
export const offPanels = (settings) => collect(settings, 'panels');
export const offTypes = (settings) => collect(settings, 'types');
export const offTools = (settings) => collect(settings, 'tools');
export const offNotifs = (settings) => collect(settings, 'notifs');

// ------------------------------------------------------------ préréglages
export const PRESETS = Object.freeze(['classic', 'wm', 'all', 'joueurs']);
/** 4.0 (table-joueurs) : outils du MJ éteints par le préréglage « Entre joueurs » (avec la famille West Marches). */
export const OUTILS_MJ = Object.freeze(['scenes', 'ambiance', 'suivants']);
/**
 * Applique un préréglage à la liste des modules désactivés :
 * - classic (« Campagne classique ») : la famille West Marches s'éteint, le reste ne bouge pas ;
 * - wm (« West Marches ») : la famille West Marches se rallume, le reste ne bouge pas ;
 * - all (« Tout ») : tout se rallume ;
 * - joueurs (« Entre joueurs », 4.0, table-joueurs) : famille West Marches et outils du MJ (plan de session, ambiance,
 *   suivants) éteints ; le reste ne bouge pas.
 */
export function applyPreset(off, preset) {
  const cur = new Set(cleanOff(off));
  if (preset === 'all') return [];
  if (preset === 'classic') for (const id of WM_MODULES) cur.add(id);
  else if (preset === 'joueurs') for (const id of [...WM_MODULES, ...OUTILS_MJ]) cur.add(id);
  else if (preset === 'wm') for (const id of WM_MODULES) cur.delete(id);
  return cleanOff([...cur]);
}
/** Préréglages auxquels correspond une liste (plusieurs à la fois, ou aucun : réglage personnalisé). */
export function presetsOf(off) {
  const list = cleanOff(off);
  return PRESETS.filter((p) => {
    const want = applyPreset(list, p);
    return want.length === list.length && want.every((id, i) => id === list[i]);
  });
}
/** Bascule un module (allumer = le retirer de la liste, éteindre = l'ajouter). */
export function toggleOff(off, id, on) {
  const cur = new Set(cleanOff(off));
  if (on) cur.delete(id); else if (BY_ID.has(id)) cur.add(id);
  return cleanOff([...cur]);
}

// ------------------------------------------------------------ vocabulaire
/**
 * Mots réglables (une valeur par langue) :
 * - guild : nom de la guilde ou de la compagnie (repli : settings.guildName, nom propre commun aux deux langues) ;
 * - tithe : le mot pour « dîme » ;
 * - expeditions : titre des expéditions (« Sorties », « Séances »…) : écran, onglet, module de l'accueil ;
 * - space : nom de l'espace « Marches » de la navigation.
 */
export const VOCAB_KEYS = Object.freeze(['guild', 'tithe', 'expeditions', 'space']);
export const VOCAB_LANGS = Object.freeze(['fr', 'en']);
export const VOCAB_MAX = 40;
/** Mots de l'appli quand le MJ n'a rien choisi (indications des champs, repli de {guild} et {tithe}) ; mêmes mots que
 *  les traductions de l'interface (vérifié par test/web/modules.test.js). */
export const VOCAB_DEFAULTS = Object.freeze({
  fr: Object.freeze({ guild: 'la guilde', tithe: 'dîme', expeditions: 'Expéditions', space: 'Marches' }),
  en: Object.freeze({ guild: 'the guild', tithe: 'tithe', expeditions: 'Expeditions', space: 'Marches' }),
});
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/g;
/** Un mot propre : texte sans caractère de contrôle ni espaces en trop, VOCAB_MAX caractères au plus ('' si vide). */
export const cleanWord = (v) => (typeof v === 'string' ? v.replace(CONTROL_RE, ' ').replace(/\s+/g, ' ').trim().slice(0, VOCAB_MAX) : '');
/** Vocabulaire propre : { fr?: {…}, en?: {…} } sans valeur vide, ou null si la valeur n'est pas un objet. */
export function cleanVocab(v) {
  if (v === null) return {};
  if (!isObj(v)) return null;
  const out = {};
  for (const lang of VOCAB_LANGS) {
    if (!isObj(v[lang])) continue;
    const words = {};
    for (const k of VOCAB_KEYS) { const w = cleanWord(v[lang][k]); if (w) words[k] = w; }
    if (Object.keys(words).length) out[lang] = words;
  }
  return out;
}
/** Mot choisi par le MJ pour une langue, ou null (l'appli garde son mot). La guilde se replie sur settings.guildName. */
export function vocabWord(settings, key, lang) {
  const L = lang === 'en' ? 'en' : 'fr';
  const w = cleanWord(settings?.vocab?.[L]?.[key]);
  if (w) return w;
  if (key === 'guild') return cleanWord(settings?.guildName) || null;
  return null;
}
/** Première lettre en capitale (« dîme » → « Dîme ») pour un mot placé en tête de libellé. */
export const capFirst = (s) => (s ? s.charAt(0).toLocaleUpperCase() + s.slice(1) : s);

// ------------------------------------------------------------ messages (serveur, connecteur)
/** Message du serveur (français, traduit à la sortie par server/lib/i18n.js) quand un module éteint est sollicité. */
export const offMessage = (id) => `Module « ${BY_ID.get(id)?.name.fr || id} » désactivé dans cette campagne : le MJ peut le réactiver dans Réglages → Modules.`;
/** Traduction anglaise de offMessage, retrouvée d'après le nom français du module. */
export function offMessageEn(frName) {
  const m = MODULES.find((x) => x.name.fr === frName);
  return `The “${m ? m.name.en : frName}” module is turned off in this campaign: the GM can turn it back on in Settings → Modules.`;
}

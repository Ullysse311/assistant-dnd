/* Modules activables et vocabulaire de la campagne affichée (2.6, A14) côté client. La logique est dans
   shared/modules.js ; ici, l'état de la campagne affichée (réglé à chaque rendu par core/app.js, comme la version de
   règles) et le vocabulaire branché sur les traductions (core/i18n.js setVocab).
   - Un module éteint : ses écrans sortent de la navigation et des menus (core/spaces.js visibleSpaces, option off), ses
     modules du tableau de bord et ses panneaux disparaissent ; son adresse affiche « module désactivé » (views/_modules.js).
     Le client ne fait que refléter : le serveur refuse de toute façon (server/lib/modules.js).
   - Vocabulaire : titres remplacés (espace « Marches », écran et module des expéditions) et variables {guild}, {tithe},
     {Tithe} des textes (dîme). */
import { offModules, offViews, offWidgets, offPanels, moduleOfView, vocabWord, capFirst, offCause, offList, VOCAB_DEFAULTS, OUTILS_MJ } from '../../../shared/modules.js';
import { setVocab, t, getLang, loadLang } from './i18n.js';

const EMPTY = new Set();
let src; // réglages de la campagne affichée (même objet : rien à recalculer)
let state = { settings: null, off: EMPTY, views: EMPTY, widgets: EMPTY, panels: EMPTY };
let last = { cid: null, key: null }; // modules éteints du dernier rendu (changement : listes à relire)

/** Clés de traduction remplacées par le titre des expéditions choisi par le MJ. */
const EXPEDITION_KEYS = ['nav.expeditions', 'fd.tab.sorties', 'mj.w.expeditions.title'];

function vocabHooks(settings, off) {
  const memo = { fr: null, en: null };
  return {
    /** Texte remplaçant une clé, ou undefined (la traduction de l'appli). */
    key(k, lang) {
      if (k === 'fd.space.marches' || k === 'fd.space.marches.short') {
        // l'espace garde son nom (« Marches ») tant que les expéditions sont là ; sans elles, un nom neutre (« Monde »)
        return vocabWord(settings, 'space', lang) ?? (off.has('expeditions') ? t('mod.space.world') : undefined);
      }
      if (EXPEDITION_KEYS.includes(k)) return vocabWord(settings, 'expeditions', lang) ?? undefined;
      return undefined;
    },
    /** Variables par défaut des textes : {guild}, {tithe}, {Tithe}. */
    vars(lang) {
      const L = lang === 'en' ? 'en' : 'fr';
      if (memo[L]) return memo[L];
      const tithe = vocabWord(settings, 'tithe', L) || VOCAB_DEFAULTS[L].tithe;
      memo[L] = { guild: vocabWord(settings, 'guild', L) || VOCAB_DEFAULTS[L].guild, tithe, Tithe: capFirst(tithe) };
      return memo[L];
    },
  };
}

/**
 * Appelé à chaque rendu avec les réglages de la campagne affichée (aucune campagne : tout allumé, aucun vocabulaire).
 * Renvoie true quand les modules éteints de la même campagne viennent de changer (le MJ, ici ou ailleurs) : les listes
 * déjà chargées sont à relire, le serveur filtrant les entrées des modules éteints.
 */
export function setCampaignModules(settings, cid = null) {
  if (settings === src) return false;
  src = settings;
  if (!settings) {
    state = { settings: null, off: EMPTY, views: EMPTY, widgets: EMPTY, panels: EMPTY };
    setVocab(vocabHooks({}, EMPTY)); // hors campagne : les mots de l'appli ({tithe} → « dîme »)
    return false;
  }
  const off = offModules(settings);
  // revue-ecrans : campagne entre joueurs, le MJ joue hors du Grimoire ; la boîte « Au MJ » (écran et module du tableau de
  // bord) n'aurait aucun lecteur : elle quitte la navigation (une ancienne adresse dit pourquoi, views/_modules.js)
  const sansMj = settings.tenue === 'joueurs';
  const views = offViews(settings), widgets = offWidgets(settings);
  if (sansMj) { views.add('boite'); widgets.add('boite'); }
  state = { settings, off, views, widgets, panels: offPanels(settings) };
  setVocab(vocabHooks(settings, off));
  // 3.0 (UX13, textes par zone) : les contenus partagés (résumé, modèles) s'écrivent dans la langue de la campagne ;
  // ses textes arrivent avec ceux de l'interface (les zones suivantes aussi, une fois cette langue ouverte)
  if ((settings.lang === 'fr' || settings.lang === 'en') && settings.lang !== getLang()) loadLang(settings.lang).catch(() => {});
  const key = [...off].sort().join(',');
  const changed = !!cid && last.cid === cid && last.key !== key;
  last = { cid, key };
  return changed;
}

/** Le module est-il allumé dans la campagne affichée ? (null : ce qui n'appartient à aucun module, toujours là) */
export const moduleOn = (id) => !id || !state.off.has(id);
/** L'écran, le module du tableau de bord, le panneau de l'écran du MJ sont-ils allumés ? */
export const viewOn = (id) => !state.views.has(id);
export const widgetOn = (type) => !state.widgets.has(type);
export const panelOn = (type) => !state.panels.has(type);
/**
 * 4.0 (premium-finitions) : type de la campagne affichée, écrit sous son nom dans la barre latérale (prototype) :
 * 'wm' quand les expéditions sont allumées (West Marches), 'joueurs' quand les outils du MJ sont éteints (préréglage
 * « Entre joueurs »), sinon 'classic' ; null hors campagne.
 */
export function typeCampagne() {
  if (!state.settings) return null;
  if (!state.off.has('expeditions')) return 'wm';
  return OUTILS_MJ.every((id) => state.off.has(id)) ? 'joueurs' : 'classic';
}
/** Écrans éteints (pour core/spaces.js visibleSpaces). */
export const offViewIds = () => state.views;
/** Module éteint par le MJ qui masque cet écran (le parent pour un module enfant), ou null. */
export function viewOffCause(id) {
  const mod = moduleOfView(id);
  return mod && state.off.has(mod) ? offCause(state.settings, mod) : null;
}
/** Liste des modules éteints par le MJ (réglage brut). */
export const currentOff = () => offList(state.settings);
/** Mot du vocabulaire de la campagne affichée (ou null : le mot de l'appli). */
export const vocab = (key, lang) => vocabWord(state.settings, key, lang);

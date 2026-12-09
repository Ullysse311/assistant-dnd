/* Commandes vocales de la palette (3.2, lot 10, UX14) — logique sans DOM, testée par test/web/voix.test.js.

   Compromis accepté par le propriétaire du projet :
   - coupées par défaut (préférence voiceCommands), avec un avertissement clair à l'activation (Réglages) ;
   - reconnaissance SUR L'APPAREIL seulement : SpeechRecognition.available({ langs, processLocally: true }) dit si le
     navigateur la propose ; « available » → processLocally = true ; « downloadable » → bouton « Installer la
     reconnaissance sur cet appareil » qui appelle SpeechRecognition.install() sur un geste explicite ; « unavailable »,
     navigateur trop ancien (pas de processLocally) ou API absente → commandes grisées avec la raison ;
   - JAMAIS de repli vers le service en ligne du navigateur pour les commandes (la dictée des notes, views/_outils.js,
     ne change pas) ;
   - chaque phrase devient une commande de la palette, MONTRÉE puis confirmée par la personne (Entrée ou un résultat) :
     rien ne part tout seul, et les confirmations des commandes restent les leurs.
   Les nombres dits en lettres (français et anglais) deviennent des chiffres, et « deux d six plus trois » devient
   « 2d6+3 », pour que l'analyse de la palette (core/palette-logic.js) les comprenne telles quelles. */

/** Langue de la reconnaissance (comme la dictée des notes). */
export const LANGUE = (lang) => (lang === 'en' ? 'en-GB' : 'fr-FR');
/** États rendus par SpeechRecognition.available(). */
export const ETATS = ['available', 'downloadable', 'downloading', 'unavailable'];
/** États où les commandes vocales restent grisées (avec leur raison). */
export const GRISES = ['unavailable', 'ancien', 'absent', 'bloque'];

/** Le navigateur sait-il reconnaître la voix sur l'appareil (attribut processLocally de la spécification) ? */
export const surAppareil = (SR) => !!SR && typeof SR.available === 'function' && !!SR.prototype && 'processLocally' in SR.prototype;

/**
 * Disponibilité de la reconnaissance sur l'appareil pour une langue : 'available' | 'downloadable' | 'downloading' |
 * 'unavailable' (le navigateur le dit), 'ancien' (pas de reconnaissance sur l'appareil dans ce navigateur), 'absent'
 * (pas de reconnaissance du tout), 'bloque' (micro interdit à la page).
 */
export async function disponibilite(SR, langue, { micro = true } = {}) {
  if (!SR) return 'absent';
  if (!micro) return 'bloque';
  if (!surAppareil(SR)) return 'ancien';
  try {
    const s = await SR.available({ langs: [langue], processLocally: true });
    return ETATS.includes(s) ? s : 'unavailable';
  } catch (e) { return 'unavailable'; }
}

/** Installe la reconnaissance sur l'appareil (à n'appeler que sur un geste de la personne). Renvoie vrai si c'est fait. */
export async function installer(SR, langue) {
  if (!surAppareil(SR) || typeof SR.install !== 'function') return false;
  try { return (await SR.install({ langs: [langue], processLocally: true })) === true; } catch (e) { return false; }
}

/**
 * Écoute une phrase, sur l'appareil seulement. Refuse (null) si le navigateur ne peut pas garantir la reconnaissance
 * locale : jamais de repli en ligne. o : { onTexte(texte), onFin(), onErreur(code) }. Renvoie une fonction d'arrêt.
 */
export function ecouter(SR, langue, o = {}) {
  if (!surAppareil(SR)) return null;
  let r;
  try { r = new SR(); } catch (e) { return null; }
  if (!('processLocally' in r)) return null;
  r.processLocally = true;
  if (r.processLocally !== true) return null; // le navigateur ne l'a pas pris : on n'écoute pas
  r.lang = langue;
  r.continuous = false;
  r.interimResults = false;
  r.maxAlternatives = 1;
  let dit = '';
  r.onresult = (ev) => {
    for (let i = ev.resultIndex || 0; i < ev.results.length; i++) if (ev.results[i].isFinal) dit += `${ev.results[i][0].transcript} `;
  };
  r.onerror = (ev) => o.onErreur?.(ev?.error || 'error');
  r.onend = () => { const x = dit.trim(); dit = ''; if (x) o.onTexte?.(x); o.onFin?.(); };
  try { r.start(); } catch (e) { return null; }
  return () => { try { r.stop(); } catch (e) { /* déjà arrêtée */ } };
}

// ------------------------------------------------------------ nombres dits en lettres
const FR = {
  zero: 0, 'zéro': 0, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10,
  onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16, vingt: 20, vingts: 20, trente: 30, quarante: 40,
  cinquante: 50, soixante: 60, cent: 100, cents: 100, mille: 1000,
};
const EN = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11,
  twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000,
};
const LIENS = { fr: new Set(['et']), en: new Set(['and']) };
/** « un » et « une » sont aussi des articles : un nombre seulement devant un dé, à la fin, ou devant « PV », « point ». */
const ARTICLES = new Set(['un', 'une']);
const APRES_UN = new Set(['d', 'dé', 'dés', 'pv', 'point', 'points', 'dégât', 'dégâts', 'case', 'cases', 'round', 'tour']);

/** Valeur d'une suite de mots-nombres (« quatre vingt dix neuf » → 99, « two hundred and five » → 205). */
function valeur(mots, table) {
  let total = 0, cur = 0;
  for (const w of mots) {
    const v = table[w];
    if (v === 100) cur = (cur || 1) * 100;
    else if (v === 1000) { total += (cur || 1) * 1000; cur = 0; } else if (v === 20 && cur % 100 === 4 && table === FR) cur += 76; // quatre-vingt(s)
    else cur += v;
  }
  return total + cur;
}

/** Le mot v peut-il prolonger le nombre en cours (dernier ajout : dernier) ? « vingt trois » oui, « trois quatre » non. */
function prolonge(v, dernier, cur, table) {
  if (dernier == null) return true;
  if (v === 100 || v === 1000) return true;
  if (table === FR && v === 20 && cur % 100 === 4) return true; // quatre-vingt
  // après un nombre de 11 à 19 ou un chiffre, plus rien ne s'ajoute ; après « dix », seulement « sept », « huit », « neuf »
  return v < dernier && dernier >= 10 && !(dernier > 10 && dernier < 20) && !(dernier === 10 && v < 7);
}

/** Remplace les nombres dits en lettres par des chiffres (français ou anglais). */
export function enChiffres(texte, lang = 'fr') {
  const table = lang === 'en' ? EN : FR;
  const liens = LIENS[lang === 'en' ? 'en' : 'fr'];
  // « dix-sept », « vingt-et-un », « twenty-one » : les traits d'union entre mots-nombres deviennent des espaces
  const mots = String(texte || '').split(/\s+/).filter(Boolean).flatMap((w) => {
    const p = w.split('-');
    return p.length > 1 && p.every((x) => x in table || liens.has(x)) ? p : [w];
  });
  const out = [];
  for (let i = 0; i < mots.length;) {
    const w = mots[i];
    if (!(w in table)) { out.push(w); i++; continue; }
    if (lang !== 'en' && ARTICLES.has(w) && i + 1 < mots.length && !APRES_UN.has(mots[i + 1]) && !(mots[i + 1] in table)) { out.push(w); i++; continue; }
    const suite = [w];
    let dernier = table[w], cur = valeur([w], table), j = i + 1;
    while (j < mots.length) {
      const x = mots[j];
      const lien = liens.has(x) && j + 1 < mots.length && mots[j + 1] in table;
      const y = lien ? mots[j + 1] : x;
      if (!(y in table)) break;
      const v = table[y];
      if (!prolonge(v, dernier, cur, table)) break;
      if (lien) j++;
      suite.push(y);
      cur = valeur(suite, table);
      dernier = v;
      j++;
    }
    out.push(String(valeur(suite, table)));
    i = j;
  }
  return out.join(' ');
}

/**
 * Phrase entendue → texte de commande pour la palette : minuscules, ponctuation de fin retirée, nombres en chiffres,
 * dés (« deux d six », « un dé vingt », « 1 D 20 » → « 2d6 », « 1d20 »), « plus » et « moins » entre deux nombres.
 */
export function versCommande(texte, lang = 'fr') {
  let s = String(texte || '').toLowerCase().replace(/[\s.!?;:,…]+$/u, '').replace(/^[\s.!?;:,…]+/u, '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  s = enChiffres(s, lang);
  // dés : « 2 d 6 », « d 20 », « 1 dé 20 », « 2 dés 6 », « 2 de 6 » (« de » seulement entre deux chiffres)
  s = s.replace(/(^|[\s(])(\d+)?\s*(?:dés|dé|dee|d)\s*(\d+)(?=$|[\s+\-)])/gu, (m, a, n, f) => `${a}${n || ''}d${f}`);
  s = s.replace(/(^|\s)(\d+)\s+de\s+(\d+)(?=$|\s)/g, (m, a, n, f) => `${a}${n}d${f}`);
  // « plus 3 », « moins 1 », « + 3 » après un nombre ou un dé
  s = s.replace(/(\d)\s*(?:plus|\+)\s*(\d+)/g, '$1+$2').replace(/(\d)\s*(?:moins|minus|-)\s*(\d+)/g, '$1-$2');
  return s;
}

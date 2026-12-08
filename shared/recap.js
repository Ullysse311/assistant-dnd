/* Bilan de la soirée (récapitulatif) et statistiques de la compagnie : module pur (navigateur et Node), sans DOM.

   Le serveur (server/services/recap.js) rassemble ce que le GROUPE peut voir d'une soirée (jets publics, combats sans
   créature cachée, actions des personnages partagés, butins publiés…) ; ce module en tire :
   - distinctionsOf(…) : les distinctions amusantes (jamais blessantes), à partir de données déjà filtrées ;
   - applyHidden(recap, hidden) / totalsOf(recap) : retrait des lignes choisies par le MJ et totaux recalculés ;
   - recapMarkdown(recap, lang) : le texte publié dans le journal, dans la langue du contenu de la campagne.
   Les textes (fr, en) vivent ici, une seule fois : le client les reprend dans son dictionnaire (i18n/parts/recap.js),
   le serveur s'en sert pour le texte du journal. En français, les termes de jeu suivent la règle du Grimoire (terme
   anglais puis VF 2024 entre parenthèses) ; en anglais, aucun mot français. Français sans accord visant le personnage.

   Lignes : chaque élément affichable porte une clé stable (« dice », « time », « world », « roll:<userId> »,
   « combat:<id> », « pc:<characterId> », « loot:<id> », « xp:<characterId> », « quest:<id> », « quote:<id> »,
   « dist:<id> »). Le MJ retire une ligne par sa clé (session.data.recapCard.hidden). */
/* global Intl */

export const RECAP_V = 1;
/** Clé de ligne valide (retrait par le MJ). */
export const KEY_RE = /^[a-z]{2,8}(?::[A-Za-z0-9_-]{1,40})?$/;
export const MAX_HIDDEN = 200;
/** Ordre d'affichage des distinctions et icône (dessins de l'appli). */
/** @type {[string, string][]} */
export const DISTINCTIONS = [
  ['thunder', 'bolt'], ['stars', 'star'], ['rampart', 'shield'], ['brink', 'heart'], ['mend', 'rcMend'], ['voice', 'wkQuote'],
  ['storm', 'sword'], ['peak', 'd20'], ['mischief', 'dice'], ['steady', 'check'], ['tireless', 'flame'],
];
export const MAX_DISTINCTIONS = 8;
const QUEST_STATUSES = ['open', 'active', 'done', 'abandoned', 'personal'];

export const TEXT = {
  fr: {
    // distinctions (titres originaux du Grimoire)
    'recap.dist.thunder.t': 'Coup de tonnerre',
    'recap.dist.thunder.d': '{name} : {n} dégâts d’un seul jet',
    'recap.dist.stars.t': 'Faveur des étoiles',
    'recap.dist.stars.d': { one: '{name} : un 20 naturel', other: '{name} : {n} vingts naturels' },
    'recap.dist.rampart.t': 'Rempart vivant',
    'recap.dist.rampart.d': '{name} : {n} dégâts encaissés pour la compagnie',
    'recap.dist.storm.t': 'Tempête d’acier',
    'recap.dist.storm.d': '{name} : {n} dégâts infligés',
    'recap.dist.peak.t': 'Sommet de la soirée',
    'recap.dist.peak.d': '{name} : {n} au total, le plus haut jet de la session',
    'recap.dist.steady.t': 'Main sûre',
    'recap.dist.steady.d': '{name} : {avg} de moyenne au d20',
    'recap.dist.brink.t': 'Retour du seuil',
    'recap.dist.brink.d': '{name} : passage à 0 PV… et retour parmi la compagnie',
    'recap.dist.mend.t': 'Entre de bonnes mains',
    'recap.dist.mend.d': '{name} : {n} PV rendus par les soins',
    'recap.dist.mischief.t': 'Dés farceurs',
    'recap.dist.mischief.d': { one: 'Les dés ont taquiné {name} : un 1 naturel. Revanche à la prochaine session !', other: 'Les dés ont taquiné {name} : {n} fois le 1 naturel. Revanche à la prochaine session !' },
    'recap.dist.voice.t': 'Voix de la soirée',
    'recap.dist.voice.d': { one: '{name} : une citation retenue', other: '{name} : {n} citations retenues' },
    'recap.dist.tireless.t': 'Dés infatigables',
    'recap.dist.tireless.d': { one: '{name} : un jet public', other: '{name} : {n} jets publics' },
    // statuts de quête
    'recap.q.open': 'ouverte', 'recap.q.active': 'en cours', 'recap.q.done': 'terminée', 'recap.q.abandoned': 'abandonnée', 'recap.q.personal': 'personnelle',
    'recap.q.new': 'nouvelle quête', 'recap.q.updated': 'avancée',
    // texte du journal (Markdown)
    'recap.md.title': 'Bilan de la session — {title}',
    'recap.md.played': '{t} de jeu',
    'recap.md.paused': 'pauses : {t}',
    'recap.md.world': '{t} passés dans le monde',
    'recap.md.h.dist': 'Distinctions',
    'recap.md.h.dice': 'Les dés',
    'recap.md.h.combat': 'Combats',
    'recap.md.h.party': 'La compagnie',
    'recap.md.h.loot': 'Butin',
    'recap.md.h.xp': 'Experience Points (points d’expérience)',
    'recap.md.h.quests': 'Quêtes',
    'recap.md.h.quotes': 'Citations',
    'recap.md.dice': { one: '{n} jet public', other: '{n} jets publics' },
    'recap.md.nat20': { one: 'un 20 naturel', other: '{n} vingts naturels' },
    'recap.md.nat1': { one: 'un 1 naturel', other: '{n} fois le 1 naturel' },
    'recap.md.avg': 'moyenne au d20 : {avg}',
    'recap.md.dealt': '{n} dégâts infligés (jets publics)',
    'recap.md.best': 'plus haut total : {n}',
    'recap.md.bigHit': 'plus gros coup : {n}',
    'recap.md.withheld': { one: 'Un joueur garde ses statistiques de dés pour lui.', other: '{n} joueurs gardent leurs statistiques de dés pour eux.' },
    'recap.md.rounds': { one: '{n} round', other: '{n} rounds' },
    'recap.md.defeated': 'vaincus : {list}',
    'recap.md.noDefeat': 'aucune créature vaincue',
    'recap.md.taken': '{n} dégâts subis',
    'recap.md.healed': '{n} PV rendus par les soins',
    'recap.md.falls': { one: 'une chute à 0 PV', other: '{n} chutes à 0 PV' },
    'recap.md.death': 'Death Saving Throws (jets de sauvegarde contre la mort) : {s}, {f}',
    'recap.md.deathS': { one: '{n} succès', other: '{n} succès' },
    'recap.md.deathF': { one: '{n} échec', other: '{n} échecs' },
    'recap.md.deathNat20': 'un 20 naturel contre la mort',
    'recap.md.items': { one: 'un objet', other: '{n} objets' },
    'recap.md.xpTotal': '{n} XP au total',
    'recap.md.anon': 'anonyme',
    'recap.md.footer': 'Bilan calculé par le Grimoire à partir de ce que la table a vu (jets publics, combats, butins publiés).',
  },
  en: {
    'recap.dist.thunder.t': 'Thunderclap',
    'recap.dist.thunder.d': '{name}: {n} damage in a single roll',
    'recap.dist.stars.t': 'Starfavoured',
    'recap.dist.stars.d': { one: '{name}: one natural 20', other: '{name}: {n} natural 20s' },
    'recap.dist.rampart.t': 'Living Rampart',
    'recap.dist.rampart.d': '{name}: took {n} damage for the party',
    'recap.dist.storm.t': 'Steel Storm',
    'recap.dist.storm.d': '{name}: {n} damage dealt',
    'recap.dist.peak.t': 'Peak of the Night',
    'recap.dist.peak.d': '{name}: a total of {n}, the highest roll of the session',
    'recap.dist.steady.t': 'Steady Hand',
    'recap.dist.steady.d': '{name}: d20 average of {avg}',
    'recap.dist.brink.t': 'Back from the Brink',
    'recap.dist.brink.d': '{name}: dropped to 0 HP… and came back to the party',
    'recap.dist.mend.t': 'In Good Hands',
    'recap.dist.mend.d': '{name}: {n} HP restored by healing',
    'recap.dist.mischief.t': 'Trickster Dice',
    'recap.dist.mischief.d': { one: 'The dice teased {name}: one natural 1. Rematch next session!', other: 'The dice teased {name}: {n} natural 1s. Rematch next session!' },
    'recap.dist.voice.t': 'Voice of the Night',
    'recap.dist.voice.d': { one: '{name}: one memorable quote', other: '{name}: {n} memorable quotes' },
    'recap.dist.tireless.t': 'Tireless Dice',
    'recap.dist.tireless.d': { one: '{name}: one public roll', other: '{name}: {n} public rolls' },
    'recap.q.open': 'open', 'recap.q.active': 'in progress', 'recap.q.done': 'done', 'recap.q.abandoned': 'abandoned', 'recap.q.personal': 'personal',
    'recap.q.new': 'new quest', 'recap.q.updated': 'progressed',
    'recap.md.title': 'Session recap — {title}',
    'recap.md.played': '{t} of play',
    'recap.md.paused': 'breaks: {t}',
    'recap.md.world': '{t} passed in the world',
    'recap.md.h.dist': 'Awards',
    'recap.md.h.dice': 'Dice',
    'recap.md.h.combat': 'Combat',
    'recap.md.h.party': 'The party',
    'recap.md.h.loot': 'Loot',
    'recap.md.h.xp': 'Experience Points',
    'recap.md.h.quests': 'Quests',
    'recap.md.h.quotes': 'Quotes',
    'recap.md.dice': { one: '{n} public roll', other: '{n} public rolls' },
    'recap.md.nat20': { one: 'one natural 20', other: '{n} natural 20s' },
    'recap.md.nat1': { one: 'one natural 1', other: '{n} natural 1s' },
    'recap.md.avg': 'd20 average: {avg}',
    'recap.md.dealt': '{n} damage dealt (public rolls)',
    'recap.md.best': 'highest total: {n}',
    'recap.md.bigHit': 'biggest hit: {n}',
    'recap.md.withheld': { one: 'One player keeps their dice statistics private.', other: '{n} players keep their dice statistics private.' },
    'recap.md.rounds': { one: '{n} round', other: '{n} rounds' },
    'recap.md.defeated': 'defeated: {list}',
    'recap.md.noDefeat': 'no creature defeated',
    'recap.md.taken': '{n} damage taken',
    'recap.md.healed': '{n} HP restored by healing',
    'recap.md.falls': { one: 'dropped to 0 HP once', other: 'dropped to 0 HP {n} times' },
    'recap.md.death': 'Death Saving Throws: {s}, {f}',
    'recap.md.deathS': { one: '{n} success', other: '{n} successes' },
    'recap.md.deathF': { one: '{n} failure', other: '{n} failures' },
    'recap.md.deathNat20': 'a natural 20 against death',
    'recap.md.items': { one: 'one item', other: '{n} items' },
    'recap.md.xpTotal': '{n} XP in total',
    'recap.md.anon': 'anonymous',
    'recap.md.footer': 'Recap computed by the Grimoire from what the table saw (public rolls, combat, shared loot).',
  },
};

const loc = (lang) => (lang === 'en' ? 'en-GB' : 'fr-FR');
/** Nombre lisible dans la langue (virgule décimale en français). */
export function fmtNum(n, lang = 'fr', digits = 1) {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  return new Intl.NumberFormat(loc(lang), { maximumFractionDigits: digits }).format(Number(n));
}
/** Traduction d'un texte de ce module : variables {x}, pluriels { one, other } (comme t() côté client). */
export function tr(lang, key, vars) {
  const d = TEXT[lang === 'en' ? 'en' : 'fr'];
  let v = key in d ? d[key] : TEXT.fr[key];
  if (v == null) return key;
  if (typeof v === 'object') v = v[new Intl.PluralRules(loc(lang)).select(Number(vars?.n ?? 0))] ?? v.other ?? '';
  return vars ? String(v).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? (typeof vars[k] === 'number' ? fmtNum(vars[k], lang) : String(vars[k] ?? '')) : m)) : String(v);
}
/** Liste de noms : « A et B », « A, B et C » / “A and B”. */
export function listOf(names, lang = 'fr') {
  const arr = (names || []).filter(Boolean).map(String);
  try { return new Intl.ListFormat(loc(lang), { style: 'long', type: 'conjunction' }).format(arr); } catch { return arr.join(', '); }
}
/** Durée en minutes : « 35 min », « 3 h 05 », « 2 j 3 h » (fr) ; « 35 min », « 3 h 5 min », « 2 d 3 h » (en). */
export function fmtSpan(minutes, lang = 'fr') {
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), r = m % 60;
  if (d) return `${d} ${lang === 'en' ? 'd' : 'j'}${h ? ` ${h} h` : ''}`;
  if (h) return r ? (lang === 'en' ? `${h} h ${r} min` : `${h} h ${String(r).padStart(2, '0')}`) : `${h} h`;
  return `${r} min`;
}

// ------------------------------------------------------------ distinctions
/** Gagnants d'un critère : tous ceux qui ont la meilleure valeur (au moins min), dans l'ordre reçu. */
function best(list, value, { min = 1, low = false } = {}) {
  const ok = list.filter((x) => Number.isFinite(value(x)) && (low ? value(x) <= min : value(x) >= min));
  if (!ok.length) return [];
  const top = low ? Math.min(...ok.map(value)) : Math.max(...ok.map(value));
  return ok.filter((x) => value(x) === top);
}
const whoOf = (arr) => arr.map((x) => ({ name: x.name, ...(x.userId ? { userId: x.userId } : {}), ...(x.characterId ? { characterId: x.characterId } : {}) }));

/**
 * Distinctions d'une soirée, à partir de données DÉJÀ filtrées pour le groupe (jets des joueurs qui partagent leurs
 * statistiques de dés, personnages partagés) :
 *   people : [{ userId, name, rolls, d20, avg, nat20, nat1, best: { total, label } | null }]
 *   chars  : [{ characterId, name, dealt, dealtRolls, bigHit: { total } | null, taken, healed, falls, alive }]
 *   quotes : [{ author }]
 * Renvoie au plus MAX_DISTINCTIONS distinctions [{ key, id, icon, who: [{ name, userId?, characterId? }], n, avg?, label? }].
 * Jamais blessantes : pas de « pire moyenne » ; les dés farceurs (1 naturels) sont dits avec bienveillance ; un personnage
 * mort n'a pas de « retour du seuil ».
 */
export function distinctionsOf({ people = [], chars = [], quotes = [] } = {}) {
  const out = [];
  const add = (id, winners, n, extra = {}) => { if (winners.length) out.push({ key: `dist:${id}`, id, who: whoOf(winners), n, ...extra }); };
  const hit = best(chars, (c) => c.bigHit?.total ?? NaN);
  add('thunder', hit, hit[0]?.bigHit.total);
  const stars = best(people, (p) => p.nat20);
  add('stars', stars, stars[0]?.nat20);
  const rampart = best(chars, (c) => c.taken);
  add('rampart', rampart, rampart[0]?.taken);
  const storm = best(chars.filter((c) => (c.dealtRolls || 0) >= 2), (c) => c.dealt);
  add('storm', storm, storm[0]?.dealt);
  const peak = best(people, (p) => p.best?.total ?? NaN, { min: -Infinity });
  add('peak', peak, peak[0]?.best?.total, peak.length === 1 && peak[0].best?.label ? { label: peak[0].best.label } : {});
  const eligible = people.filter((p) => p.d20 >= 5 && Number.isFinite(p.avg));
  if (eligible.length >= 2) { const s = best(eligible, (p) => p.avg, { min: -Infinity }); add('steady', s, null, { avg: s[0]?.avg }); }
  const brink = chars.filter((c) => c.falls > 0 && c.alive);
  add('brink', brink, brink.length);
  const mend = best(chars.filter((c) => c.alive !== false), (c) => c.healed || 0);
  add('mend', mend, mend[0]?.healed);
  const mischief = best(people, (p) => p.nat1);
  add('mischief', mischief, mischief[0]?.nat1);
  const byAuthor = new Map();
  for (const q of quotes) { const a = String(q.author || '').trim(); if (a) byAuthor.set(a, (byAuthor.get(a) || 0) + 1); }
  const voice = best([...byAuthor].map(([name, n]) => ({ name, n })), (x) => x.n);
  add('voice', voice, voice[0]?.n);
  const rollers = people.filter((p) => p.rolls > 0);
  if (rollers.length >= 2) { const tl = best(rollers, (p) => p.rolls, { min: 5 }); add('tireless', tl, tl[0]?.rolls); }
  const icons = new Map(DISTINCTIONS);
  const order = DISTINCTIONS.map(([id]) => id);
  return out.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)).slice(0, MAX_DISTINCTIONS).map((d) => ({ ...d, icon: icons.get(d.id) || 'star' }));
}

/** Texte d'une distinction ({ title, text }) dans une langue (t : traduction, par défaut celle de ce module). */
export function distinctionText(d, lang = 'fr', t = (k, v) => tr(lang, k, v)) {
  const name = listOf((d.who || []).map((w) => w.name), lang);
  const vars = { name, n: Number(d.n) || 0, avg: d.avg != null ? fmtNum(d.avg, lang) : '' };
  return { title: t(`recap.dist.${d.id}.t`), text: t(`recap.dist.${d.id}.d`, vars) };
}

// ------------------------------------------------------------ lignes retirées et totaux
/** Toutes les clés de lignes d'un bilan (pour valider un retrait). */
export function lineKeys(r) {
  if (!r) return [];
  const keys = ['dice', 'time', 'world'];
  for (const arr of [r.rolls?.people, r.combats, r.party, r.loot, r.xp, r.quests, r.quotes, r.distinctions]) for (const x of arr || []) if (x?.key) keys.push(x.key);
  return keys;
}

/**
 * Bilan sans les lignes retirées par le MJ (copie). Ligne « dice » retirée : les totaux des dés disparaissent (les
 * lignes par joueur restent, à retirer une à une) ; « time » / « world » : la durée de jeu / le temps passé dans le monde.
 */
export function applyHidden(r, hidden = []) {
  if (!r) return r;
  const h = new Set(Array.isArray(hidden) ? hidden : []);
  const keep = (arr) => (Array.isArray(arr) ? arr.filter((x) => !h.has(x?.key)) : []);
  const rolls = { ...(r.rolls || {}), people: keep(r.rolls?.people) };
  if (h.has('dice')) Object.assign(rolls, { total: null, d20: null, avg: null, nat20: null, nat1: null, dealt: null, withheld: 0 });
  const time = { ...(r.time || {}) };
  if (h.has('time')) Object.assign(time, { played: null, paused: null });
  if (h.has('world')) time.world = null;
  // la « Voix de la soirée » suit les citations gardées : en retirer une la recompte, retirer les dernières la retire (2.2.1)
  let distinctions = keep(r.distinctions);
  if ((r.quotes || []).some((q) => h.has(q?.key))) {
    const v = distinctionsOf({ quotes: keep(r.quotes) }).find((d) => d.id === 'voice');
    distinctions = distinctions.flatMap((d) => (d.id !== 'voice' ? [d] : v ? [{ ...d, who: v.who, n: v.n }] : []));
  }
  return { ...r, rolls, time, combats: keep(r.combats), party: keep(r.party), loot: keep(r.loot), xp: keep(r.xp), quests: keep(r.quests), quotes: keep(r.quotes), distinctions };
}

/** Grands nombres du bilan (tuiles) : null quand la donnée est absente ou retirée. */
export function totalsOf(r) {
  if (!r) return {};
  const sum = (arr, f) => (arr || []).reduce((n, x) => n + (Number(f(x)) || 0), 0);
  return {
    rolls: r.rolls?.total ?? null,
    nat20: r.rolls?.nat20 ?? null,
    nat1: r.rolls?.nat1 ?? null,
    avg: r.rolls?.avg ?? null,
    dealt: r.rolls?.dealt ?? null,
    taken: (r.party || []).length ? sum(r.party, (p) => p.taken) : null,
    healed: (r.party || []).length ? sum(r.party, (p) => p.healed) : null,
    defeated: (r.combats || []).length ? sum(r.combats, (c) => c.defeatedTotal) : null,
    rounds: (r.combats || []).length ? sum(r.combats, (c) => c.rounds) : null,
    gold: (r.loot || []).length ? Math.round(sum(r.loot, (l) => l.gp) * 100) / 100 : null,
    items: (r.loot || []).length ? sum(r.loot, (l) => l.itemCount) : null,
    xp: (r.xp || []).length ? sum(r.xp, (x) => x.amount) : null,
    played: r.time?.played ?? null,
  };
}

// ------------------------------------------------------------ texte du journal
const esc = (s) => String(s ?? '').replace(/([\\`*_[\]#<>|])/g, '\\$1').replace(/@/g, '@\u2060').replace(/\n+/g, ' ');
/** Statut de quête lisible. */
export function questStatus(st, lang = 'fr') { return QUEST_STATUSES.includes(st) ? tr(lang, `recap.q.${st}`) : tr(lang, 'recap.q.open'); }

/**
 * Le bilan en Markdown (déjà filtré par applyHidden), dans la langue du contenu de la campagne. Les quêtes et les
 * butins sont liés à leur fiche ([[entry:ID|titre]]) : fiches publiées au groupe seulement (le bilan l'est aussi).
 * opts.date : date de la soirée déjà mise en forme (facultatif).
 */
export function recapMarkdown(r, lang = 'fr', { date = '' } = {}) {
  const T = (k, v) => tr(lang, k, v);
  const N = (n) => fmtNum(n, lang);
  const L = [];
  L.push(`## ${T('recap.md.title', { title: esc(r.session?.title || '') })}`);
  const meta = [date, r.time?.played != null ? T('recap.md.played', { t: fmtSpan(r.time.played, lang) }) : '', r.time?.paused ? T('recap.md.paused', { t: fmtSpan(r.time.paused, lang) }) : '',
    r.time?.world ? T('recap.md.world', { t: fmtSpan(r.time.world, lang) }) : ''].filter(Boolean);
  if (meta.length) L.push('', `*${meta.join(' · ')}*`);
  if ((r.distinctions || []).length) {
    L.push('', `### ${T('recap.md.h.dist')}`);
    for (const d of r.distinctions) { const x = distinctionText(d, lang); L.push(`- **${esc(x.title)}** — ${esc(x.text)}`); }
  }
  const ro = r.rolls || {};
  if (ro.total || (ro.people || []).length) {
    L.push('', `### ${T('recap.md.h.dice')}`);
    if (ro.total) {
      const bits = [T('recap.md.dice', { n: ro.total })];
      if (ro.nat20) bits.push(T('recap.md.nat20', { n: ro.nat20 }));
      if (ro.nat1) bits.push(T('recap.md.nat1', { n: ro.nat1 }));
      if (ro.avg != null) bits.push(T('recap.md.avg', { avg: N(ro.avg) }));
      if (ro.dealt) bits.push(T('recap.md.dealt', { n: ro.dealt }));
      L.push(`- ${bits.join(' · ')}`);
    }
    for (const p of ro.people || []) {
      const bits = [T('recap.md.dice', { n: p.rolls })];
      if (p.nat20) bits.push(T('recap.md.nat20', { n: p.nat20 }));
      if (p.nat1) bits.push(T('recap.md.nat1', { n: p.nat1 }));
      if (p.best) bits.push(T('recap.md.best', { n: p.best.total }));
      if (p.bigHit) bits.push(T('recap.md.bigHit', { n: p.bigHit }));
      L.push(`- ${esc(p.name)}${p.player && p.player !== p.name ? ` (${esc(p.player)})` : ''}${lang === 'en' ? ':' : ' :'} ${bits.join(', ')}`);
    }
    if (ro.withheld) L.push(`- *${T('recap.md.withheld', { n: ro.withheld })}*`);
  }
  if ((r.combats || []).length) {
    L.push('', `### ${T('recap.md.h.combat')}`);
    for (const c of r.combats) {
      const def = (c.defeated || []).length ? T('recap.md.defeated', { list: listOf(c.defeated.map((x) => `${esc(x.name)}${x.n > 1 ? ` ×${x.n}` : ''}`), lang) }) : T('recap.md.noDefeat');
      L.push(`- **${esc(c.name || '—')}**${lang === 'en' ? ':' : ' :'} ${[T('recap.md.rounds', { n: c.rounds }), def].join(' · ')}`);
    }
  }
  if ((r.party || []).length) {
    L.push('', `### ${T('recap.md.h.party')}`);
    for (const c of r.party) {
      const bits = [];
      if (c.taken) bits.push(T('recap.md.taken', { n: c.taken }));
      if (c.healed) bits.push(T('recap.md.healed', { n: c.healed }));
      if (c.falls) bits.push(T('recap.md.falls', { n: c.falls }));
      if (c.death && (c.death.success || c.death.failure)) bits.push(T('recap.md.death', { s: T('recap.md.deathS', { n: c.death.success || 0 }), f: T('recap.md.deathF', { n: c.death.failure || 0 }) }));
      if (c.death?.nat20) bits.push(T('recap.md.deathNat20'));
      if (c.dealt) bits.push(T('recap.md.dealt', { n: c.dealt }));
      if (bits.length) L.push(`- ${esc(c.name)}${lang === 'en' ? ':' : ' :'} ${bits.join(' · ')}`);
    }
  }
  if ((r.loot || []).length) {
    L.push('', `### ${T('recap.md.h.loot')}`);
    for (const l of r.loot) {
      const bits = [];
      if (l.gp) bits.push(`${N(l.gp)} ${lang === 'en' ? 'gp' : 'po'}`);
      if ((l.items || []).length) bits.push(l.items.map((i) => `${esc(i.name)}${i.qty > 1 ? ` ×${i.qty}` : ''}`).join(', '));
      L.push(`- [[entry:${l.id}|${String(l.title || '').replace(/[[\]|]/g, ' ').trim() || '—'}]]${bits.length ? `${lang === 'en' ? ':' : ' :'} ${bits.join(' · ')}` : ''}`);
    }
  }
  if ((r.xp || []).length) {
    L.push('', `### ${T('recap.md.h.xp')}`);
    for (const x of r.xp) L.push(`- ${esc(x.name)}${lang === 'en' ? ':' : ' :'} ${N(x.amount)} XP`);
    if (r.xp.length > 1) L.push(`- *${T('recap.md.xpTotal', { n: r.xp.reduce((n, x) => n + (Number(x.amount) || 0), 0) })}*`);
  }
  if ((r.quests || []).length) {
    L.push('', `### ${T('recap.md.h.quests')}`);
    for (const q of r.quests) {
      const what = q.change === 'new' ? T('recap.q.new') : q.change === 'status' ? `${questStatus(q.before, lang)} → ${questStatus(q.status, lang)}` : T('recap.q.updated');
      L.push(`- [[entry:${q.id}|${String(q.title || '').replace(/[[\]|]/g, ' ').trim() || '—'}]]${lang === 'en' ? ':' : ' :'} ${what}`);
    }
  }
  if ((r.quotes || []).length) {
    L.push('', `### ${T('recap.md.h.quotes')}`);
    for (const q of r.quotes) L.push('', `> ${lang === 'en' ? `“${esc(q.text)}”` : `« ${esc(q.text)} »`} — ${esc(q.author || T('recap.md.anon'))}`);
  }
  L.push('', `*${T('recap.md.footer')}*`);
  return L.join('\n');
}

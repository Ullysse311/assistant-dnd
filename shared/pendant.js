/* « Pendant ce temps… » (3.1, lot 6, MJ4, chantier monde-atlas) : logique pure, partagée par le serveur
   (services/pendant.js) et le client (onglet Horloges des outils du MJ).

   - Une horloge (entrée « clock ») peut être reliée à une faction (data.faction) et à une quête (data.quest), avoir un
     rythme (data.pace : { per: 'session', n } = n segments à chaque « pendant ce temps… », ou { per: 'days', n, every }
     = n segments tous les `every` jours de jeu) et une conséquence (data.consequence : ce qui arrive quand elle est
     pleine).
   - Entre deux sessions, l'appli propose au MJ un « pendant ce temps… » : les horloges qui avancent (selon leur rythme
     et les jours de jeu écoulés depuis le précédent), les événements datés atteints (rappels du MJ) et les fêtes du
     calendrier. Rien d'aléatoire, aucun service extérieur : à données égales, même proposition, même texte.
   - Ce qui est secret le reste dans le texte proposé : une horloge cachée (visibilité « gm ») n'y paraît que par sa
     faction si celle-ci est publiée (« … avance ses plans »), jamais par son nom ni sa conséquence ; un événement daté du
     MJ n'y paraît qu'une fois atteint. Le MJ relit, corrige, puis valide : c'est alors seulement que le texte est publié
     et que les horloges avancent (services/pendant.js). */
import { DAY, dateOfDay, settingsCal, usesCalendar } from './gametime.js';
import { describe, format } from './calendar.js';
import { clockState } from './clocks.js';

export const PENDANT_V = 1;
export const PACES = ['session', 'days'];
export const PENDANT_LIMITS = Object.freeze({ avances: 40, evenements: 30, body: 8000, consequence: 300, every: 365, n: 8 });
/** Fenêtre par défaut (premier « pendant ce temps… ») et horizon des événements à venir, en jours de jeu. */
export const PREMIERE_FENETRE = 7;
export const HORIZON = 7;
const int = (v, d = 0) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : d);

/** Rythme d'une horloge, borné : null (elle n'avance qu'à la main) ou { per, n, every }. */
export function paceOf(data) {
  const p = data?.pace;
  if (!p || !PACES.includes(p.per)) return null;
  const n = Math.max(1, Math.min(PENDANT_LIMITS.n, int(p.n, 1)));
  if (p.per === 'session') return { per: 'session', n, every: 0 };
  return { per: 'days', n, every: Math.max(1, Math.min(PENDANT_LIMITS.every, int(p.every, 7))) };
}

/** Segments gagnés par une horloge pour une fenêtre de `jours` jours de jeu (une session passée). */
export function gain(data, jours) {
  const p = paceOf(data);
  if (!p) return 0;
  const s = clockState(data);
  const brut = p.per === 'session' ? p.n : Math.floor(Math.max(0, jours) / p.every) * p.n;
  return Math.max(0, Math.min(s.segments - s.filled, brut));
}

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const cle = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Proposition (structure, sans texte) :
 * { v, from, to, jours, avances: [{ id, title, faction, quest, de, a, segments, plein, cache, consequence }],
 *   evenements: [{ id, title, gameAt }], fetes: [{ name, day }], aVenir: [{ id, title, gameAt }] }
 * @param {{ clocks: any[], factions?: any[], quests?: any[], events?: any[], settings: any, from?: number|null, to: number }} d
 *   clocks, factions, quests, events : entrées { id, title, visibility, data, deletedAt? } ; from / to : instants de jeu
 *   absolus (minutes) ; from absent = to − PREMIERE_FENETRE jours.
 */
export function proposer({ clocks = [], factions = [], quests = [], events = [], settings = {}, from = null, to }) {
  const fin = int(to, 0);
  const debut = Number.isFinite(Number(from)) && from !== null ? Math.min(int(from), fin) : fin - PREMIERE_FENETRE * DAY;
  const jours = Math.floor((fin - debut) / DAY);
  const fac = new Map(factions.filter((f) => f && !f.deletedAt).map((f) => [f.id, f]));
  const que = new Map(quests.filter((q) => q && !q.deletedAt).map((q) => [q.id, q]));
  const avances = [];
  for (const c of clocks) {
    if (!c || c.deletedAt) continue;
    const g = gain(c.data, jours);
    if (!g) continue;
    const s = clockState(c.data);
    const f = fac.get(c.data?.faction) || null;
    const q = que.get(c.data?.quest) || null;
    avances.push({
      id: c.id, title: String(c.title || ''), de: s.filled, a: s.filled + g, segments: s.segments, plein: s.filled + g === s.segments,
      cache: c.visibility !== 'group',
      faction: f ? { id: f.id, title: String(f.title || ''), publique: f.visibility === 'group' } : null,
      quest: q ? { id: q.id, title: String(q.title || ''), publique: q.visibility === 'group' } : null,
      consequence: String(c.data?.consequence || '').slice(0, PENDANT_LIMITS.consequence),
    });
  }
  // ordre stable : par faction (sans faction à la fin), puis par horloge, puis par identifiant
  avances.sort((x, y) => cmp(x.faction ? 0 : 1, y.faction ? 0 : 1) || cmp(cle(x.faction?.title), cle(y.faction?.title)) || cmp(cle(x.title), cle(y.title)) || cmp(x.id, y.id));
  const ev = events.filter((e) => e && !e.deletedAt && Number.isFinite(Number(e.data?.gameAt)));
  const parDate = (x, y) => cmp(Number(x.data.gameAt), Number(y.data.gameAt)) || cmp(x.id, y.id);
  const evenements = ev.filter((e) => Number(e.data.gameAt) > debut && Number(e.data.gameAt) <= fin).sort(parDate)
    .slice(0, PENDANT_LIMITS.evenements).map((e) => ({ id: e.id, title: String(e.title || ''), gameAt: Number(e.data.gameAt) }));
  const aVenir = ev.filter((e) => Number(e.data.gameAt) > fin && Number(e.data.gameAt) <= fin + HORIZON * DAY && !e.data.done).sort(parDate)
    .slice(0, PENDANT_LIMITS.evenements).map((e) => ({ id: e.id, title: String(e.title || ''), gameAt: Number(e.data.gameAt) }));
  // fêtes du calendrier dont le premier jour tombe dans la fenêtre
  const fetes = [];
  if (usesCalendar(settings)) {
    const cal = settingsCal(settings);
    for (let day = Math.floor(debut / DAY) + 1; day <= Math.floor(fin / DAY) && fetes.length < 10; day++) {
      const x = describe(dateOfDay(day, cal), cal);
      if (x.festival && x.day === 1) fetes.push({ name: x.festival, day });
    }
  }
  return { v: PENDANT_V, from: debut, to: fin, jours, avances: avances.slice(0, PENDANT_LIMITS.avances), evenements, fetes, aVenir };
}

const PHRASES = {
  fr: {
    titre: 'Pendant ce temps…',
    intro: (j) => (j > 1 ? `${j} jours ont passé.` : j === 1 ? 'Un jour a passé.' : 'Le monde n’attend pas.'),
    faction: (f) => `**${f}**`,
    avance: (c, de, a, n) => `« ${c} » avance (${de} → ${a} sur ${n}).`,
    plein: (c) => `« ${c} » est arrivé à son terme.`,
    secret: (f) => `${f} avance ses plans.`,
    quete: (q) => `Quête liée : ${q}.`,
    evenements: 'Ce qui s’est passé',
    fetes: 'Au calendrier',
    fete: (n, d) => `${n} (${d}).`,
    vide: 'Rien de notable : le monde a retenu son souffle.',
    ailleurs: 'Ailleurs',
  },
  en: {
    titre: 'Meanwhile…',
    intro: (j) => (j > 1 ? `${j} days have passed.` : j === 1 ? 'A day has passed.' : 'The world does not wait.'),
    faction: (f) => `**${f}**`,
    avance: (c, de, a, n) => `“${c}” moves on (${de} → ${a} of ${n}).`,
    plein: (c) => `“${c}” has come to pass.`,
    secret: (f) => `${f} moves its plans forward.`,
    quete: (q) => `Related quest: ${q}.`,
    evenements: 'What happened',
    fetes: 'On the calendar',
    fete: (n, d) => `${n} (${d}).`,
    vide: 'Nothing of note: the world held its breath.',
    ailleurs: 'Elsewhere',
  },
};
/** Instant de jeu en clair : date du calendrier ou « jour N ». */
export function dateTexte(settings, gameAt, lang = 'fr') {
  const day = Math.floor(Number(gameAt) / DAY);
  if (usesCalendar(settings)) return format(dateOfDay(day, settingsCal(settings)), settingsCal(settings), lang);
  return lang === 'en' ? `day ${day}` : `jour ${day}`;
}

/**
 * Texte proposé (Markdown), dans la langue du MJ : rien de secret (voir l'en-tête). Déterministe.
 * @param {ReturnType<typeof proposer>} p @param {any} settings @param {'fr'|'en'} [lang]
 */
export function texte(p, settings, lang = 'fr') {
  const T = PHRASES[lang === 'en' ? 'en' : 'fr'];
  const out = [T.intro(p.jours), ''];
  let groupe = null;
  let lignes = 0;
  const secrets = new Set();
  for (const a of p.avances) {
    if (a.cache) {
      // horloge cachée : seulement sa faction publiée, une fois par faction
      if (a.faction?.publique && !secrets.has(a.faction.id)) { secrets.add(a.faction.id); out.push(`- ${T.secret(T.faction(a.faction.title))}`); lignes++; }
      continue;
    }
    const f = a.faction?.publique ? a.faction.title : '';
    if (f !== groupe && (f || groupe !== null)) { out.push('', f ? T.faction(f) : `**${T.ailleurs}**`); }
    groupe = f;
    let l = `- ${a.plein ? T.plein(a.title) : T.avance(a.title, a.de, a.a, a.segments)}`;
    if (a.plein && a.consequence) l += ` ${a.consequence}`;
    if (a.quest?.publique) l += ` ${T.quete(a.quest.title)}`;
    out.push(l); lignes++;
  }
  if (p.evenements.length) { out.push('', `**${T.evenements}**`); for (const e of p.evenements) { out.push(`- ${dateTexte(settings, e.gameAt, lang)} : ${e.title}`); lignes++; } }
  if (p.fetes.length) { out.push('', `**${T.fetes}**`); for (const f of p.fetes) { out.push(`- ${T.fete(f.name, dateTexte(settings, f.day * DAY, lang))}`); lignes++; } }
  if (!lignes) out.push(T.vide);
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, PENDANT_LIMITS.body);
}
/** Titre de l'entrée publiée : « Pendant ce temps… (date) ». */
export const titre = (p, settings, lang = 'fr') => `${PHRASES[lang === 'en' ? 'en' : 'fr'].titre} (${dateTexte(settings, p.to, lang)})`;

// Couverture de campagne (3.2, lot 9, VP10, chantier couverture-livre) : logique pure partagée par le serveur
// (services/couverture.js : choix du fond, prochaine soirée, frise) et le client (views/_couverture.js : compte à rebours).
// Aucune base, aucun DOM : les dates locales de la campagne arrivent converties par une fonction fournie (toUtc).

/** Une soirée planifiée encore « à venir » jusqu'à 6 h après son heure (en retard, ou lancée sans le Grimoire). */
export const GRACE_MS = 6 * 3600e3;
/** Nombre d'événements de la frise. */
export const FRISE_MAX = 6;
/** Niveaux de carte préférés pour le fond (carte de région, carte du monde), puis toute carte publiée. */
const NIVEAUX_FOND = ['region', 'world'];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HEURE_RE = /^\d{1,2}:\d{2}$/;

/** Jours entiers entre deux dates AAAA-MM-JJ (b − a), ou null si l'une est invalide. */
export function joursEntre(a, b) {
  if (!DATE_RE.test(String(a || '')) || !DATE_RE.test(String(b || ''))) return null;
  const ua = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
  const ub = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10));
  return Math.round((ub - ua) / 86400e3);
}

/**
 * Prochaine soirée parmi des séances (type session, statut « planned ») et des sorties (type expedition, statut
 * « scheduled » : confirmée par le MJ). Seulement des entrées publiées (visibility 'group') : rien de privé ni de « MJ »
 * sur une couverture. Une date sans heure vaut pour toute la journée locale de la campagne.
 * @param {Array<{id:string,type:string,title?:string,visibility?:string,data?:any}>} items
 * @param {{ today: string, now?: number, toUtc: (date: string, time: string|null) => number|null }} opts
 * @returns {{ id: string, type: string, title: string, date: string, time: string|null, at: string }|null}
 */
export function prochaineSoiree(items, { today, now = Date.now(), toUtc }) {
  const cands = [];
  for (const e of Array.isArray(items) ? items : []) {
    if (!e || e.visibility !== 'group') continue;
    const d = e.data && typeof e.data === 'object' ? e.data : {};
    const ok = (e.type === 'session' && d.status === 'planned') || (e.type === 'expedition' && d.status === 'scheduled');
    if (!ok || !DATE_RE.test(String(d.date || ''))) continue;
    const time = HEURE_RE.test(String(d.time || '')) ? String(d.time) : null;
    if (time) {
      const at = toUtc(d.date, time);
      if (at == null || at + GRACE_MS <= now) continue;
      cands.push({ e, date: d.date, time, at });
    } else {
      const j = joursEntre(today, d.date);
      if (j == null || j < 0) continue;
      const at = toUtc(d.date, null);
      if (at == null) continue;
      cands.push({ e, date: d.date, time: null, at });
    }
  }
  cands.sort((a, b) => a.at - b.at || String(a.e.id).localeCompare(String(b.e.id)));
  const c = cands[0];
  return c ? { id: c.e.id, type: c.e.type, title: String(c.e.title || ''), date: c.date, time: c.time, at: new Date(c.at).toISOString() } : null;
}

/**
 * Compte à rebours vers une soirée : { etat, jours, heures, minutes }.
 * etat : 'jours' (plus d'un jour), 'heures' (moins d'un jour), 'maintenant' (l'heure est passée depuis moins de 6 h),
 * 'aujourdhui' (date sans heure : c'est aujourd'hui), 'passe' (plus rien à attendre).
 * Sans heure (time null), le compte se fait en jours de calendrier dans le fuseau de la campagne (today).
 * @param {{ at: string, date: string, time: string|null }|null} soiree
 * @param {{ now?: number, today?: string }} [opts]
 */
export function compteRebours(soiree, { now = Date.now(), today = '' } = {}) {
  const vide = { etat: 'passe', jours: 0, heures: 0, minutes: 0 };
  if (!soiree) return vide;
  if (!soiree.time) {
    const j = joursEntre(today, soiree.date);
    if (j == null || j < 0) return vide;
    return j === 0 ? { ...vide, etat: 'aujourdhui' } : { ...vide, etat: 'jours', jours: j };
  }
  const at = Date.parse(soiree.at);
  if (Number.isNaN(at)) return vide;
  const diff = at - now;
  if (diff <= 0) return -diff < GRACE_MS ? { ...vide, etat: 'maintenant' } : vide;
  // minutes arrondies au-dessus (« dans 1 min » jusqu'à la dernière seconde), puis jours / heures / minutes
  const totalMin = Math.ceil(diff / 60000);
  const jours = Math.floor(totalMin / 1440);
  const heures = Math.floor((totalMin % 1440) / 60);
  const minutes = totalMin % 60;
  return { etat: jours >= 1 ? 'jours' : 'heures', jours, heures, minutes };
}

/**
 * Fond de la couverture : une carte publiée (de région ou du monde d'abord, puis la plus récente), sinon une
 * illustration publiée. Jamais une carte ni un fichier non publiés : la carte doit être 'group' ET son image (l'image
 * masquée quand le brouillard couvre l'image d'origine) un fichier 'group' de type image.
 * @param {Array<{ id: string, title?: string, kind: 'map'|'handout', visibility: string, level?: string|null, updatedAt?: string,
 *   asset?: { id: string, visibility: string, mime: string }|null }>} cands
 * @returns {{ assetId: string, entryId: string, title: string, kind: string }|null}
 */
export function choisirFond(cands) {
  const ok = (Array.isArray(cands) ? cands : []).filter((c) => c && c.visibility === 'group' && c.asset && c.asset.visibility === 'group' && /^image\//.test(String(c.asset.mime || '')));
  const rang = (c) => (c.kind === 'map' ? (NIVEAUX_FOND.includes(String(c.level || '')) ? 0 : 1) : 2);
  ok.sort((a, b) => rang(a) - rang(b) || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) || String(a.id).localeCompare(String(b.id)));
  const c = ok[0];
  return c ? { assetId: c.asset.id, entryId: c.id, title: String(c.title || ''), kind: c.kind } : null;
}

/** Texte court d'une ligne de frise : titre, sinon première ligne du corps, sans Markdown, 90 caractères au plus. */
export function texteCourt(title, body, max = 90) {
  const brut = String(title || '').trim() || String(body || '').split(/\r?\n/).map((l) => l.trim()).find(Boolean) || '';
  const t = brut.replace(/\[\[entry:[^\]]*\]\]/g, '').replace(/[*_`#>~]+/g, '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/**
 * 4.0.2 (revue-ecrans) : citation sans la paire de guillemets qu'un membre a pu taper autour (la couverture et l'écran de
 * table l'entourent déjà) ; des guillemets au milieu, un guillemet seul ou des apostrophes restent.
 */
const PAIRES = [['“', '”'], ['«', '»'], ['"', '"'], ['„', '“'], ['‘', '’'], ['‹', '›']];
export function sansGuillemets(texte) {
  const t = String(texte ?? '').trim();
  for (const [a, b] of PAIRES) {
    if (t.length > 2 && t.startsWith(a) && t.endsWith(b)) {
      const dedans = t.slice(a.length, t.length - b.length).trim();
      if (dedans && !dedans.includes(a) && !dedans.includes(b)) return dedans;
    }
  }
  return t;
}

/**
 * Frise des derniers événements publiés (lignes du fil, séances), du plus ancien au plus récent (lecture de gauche à
 * droite), FRISE_MAX au plus. Une ligne non publiée (au MJ, privée) est écartée ici aussi, par prudence.
 * @param {Array<{ id: string, type: string, title?: string, body?: string, visibility?: string, createdAt: string, kind?: string|null }>} items
 */
export function frise(items, max = FRISE_MAX) {
  return (Array.isArray(items) ? items : [])
    .filter((x) => x && x.visibility === 'group' && x.createdAt)
    .map((x) => ({ id: x.id, type: x.type, kind: x.kind || null, text: texteCourt(x.title, x.body), at: x.createdAt }))
    .filter((x) => x.text)
    .sort((a, b) => String(b.at).localeCompare(String(a.at)) || String(b.id).localeCompare(String(a.id)))
    .slice(0, max)
    .reverse();
}

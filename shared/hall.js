// Accueil des campagnes (4.0.2, chantier accueil-campagnes) : logique pure partagée par le serveur (services/hall.js) et
// le client (views/campaigns.js, views/_hall.js). Sans base ni DOM ; testée par test/shared/hall.test.js.
// - choix de la carte « héroïque » d'une campagne (même règle que l'accueil « Ce soir », dont c'est la source unique) ;
// - sondage de dates ouvert (créneaux proposés, aucun encore retenu) ;
// - ordre des campagnes : session en cours, puis prochaine session, puis activité récente ;
// - salut selon l'heure, initiales et teinte stables d'une campagne (son sceau).
import { hasGrid } from './mapdata.js';
import { niveauDe } from './atlas.js';
import { graineDe } from './portrait.js';
import { joursEntre } from './couverture.js';

/** Niveaux de carte retenus pour la carte héroïque, du plus proche de la compagnie au plus large. */
export const RANG = { region: 0, world: 1 };
/** Ce que montre une carte de campagne : personnages du compte et autres membres (pastilles), au plus. */
export const PERSOS_MAX = 3;
export const MEMBRES_MAX = 6;

/** Carte de région ou du monde publiée, avec une grille de terrains, la plus récente d'abord ; null sinon. */
export function choisirCarte(items) {
  const ok = (Array.isArray(items) ? items : []).filter((e) => e && e.visibility === 'group' && hasGrid(e.data) && !e.data.image
    && RANG[niveauDe(e.data)] !== undefined && /[pfhmws]/.test(String(e.data.grid.cells || '')));
  ok.sort((a, b) => RANG[niveauDe(a.data)] - RANG[niveauDe(b.data)] || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) || String(a.id).localeCompare(String(b.id)));
  return ok[0] || null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/**
 * Sondage de dates ouvert (entrées `calendar` publiées : créneaux proposés, `chosen` encore vide) dont au moins un créneau
 * est aujourd'hui ou plus tard (dans le fuseau de la campagne : today). Le plus proche d'abord.
 * @returns {{ id: string, title: string, slots: number, first: string }|null}
 */
export function sondageOuvert(items, today) {
  let best = null;
  for (const e of Array.isArray(items) ? items : []) {
    if (!e || e.visibility !== 'group') continue;
    const d = e.data && typeof e.data === 'object' ? e.data : {};
    if (Number.isInteger(d.chosen)) continue;
    const dates = (Array.isArray(d.slots) ? d.slots : []).map((s) => String(s?.date || '')).filter((x) => DATE_RE.test(x) && (joursEntre(today, x) ?? -1) >= 0).sort();
    if (!dates.length) continue;
    const c = { id: String(e.id), title: String(e.title || ''), slots: dates.length, first: dates[0] };
    if (!best || c.first < best.first || (c.first === best.first && c.id < best.id)) best = c;
  }
  return best;
}

/**
 * Ordre des campagnes de l'accueil : une session en cours d'abord, puis la prochaine session la plus proche, puis
 * l'activité la plus récente, puis le nom. items : [{ id, name, enCours, prochaine: { at }, activite }].
 */
export function trier(items) {
  const at = (x) => { const v = Date.parse(x?.prochaine?.at || ''); return Number.isFinite(v) ? v : Infinity; };
  const act = (x) => { const v = Date.parse(x?.activite || ''); return Number.isFinite(v) ? v : -Infinity; };
  return [...(Array.isArray(items) ? items : [])].sort((a, b) => (b.enCours ? 1 : 0) - (a.enCours ? 1 : 0) || at(a) - at(b)
    || act(b) - act(a) || String(a.name || '').localeCompare(String(b.name || '')) || String(a.id).localeCompare(String(b.id)));
}

/** Moment du salut : 'soir' de 18 h à 5 h (Bonsoir), 'jour' sinon (Bonjour). */
export const moment = (heure) => (heure >= 18 || heure < 5 ? 'soir' : 'jour');

// mots qui ne comptent pas pour les initiales (articles, prépositions courtes, en français et en anglais)
const PETITS = new Set(['de', 'des', 'du', 'd', 'la', 'le', 'les', 'l', 'et', 'en', 'au', 'aux', 'a', 'an', 'the', 'of', 'and', 'to', 'in', 'on']);
/**
 * Initiales d'une campagne pour son sceau : premières lettres du premier et du dernier mot qui comptent (« Mages de
 * Toulouse » → MT ; « Les caves de Château-Suif » → CS) ; un seul mot : sa première lettre. Chiffres gardés ; '' sans lettre.
 */
export function initialesCampagne(nom) {
  const mots = String(nom || '').normalize('NFC').split(/[\s\-–—_/.,:;'’«»"()]+/u).map((m) => m.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean);
  const forts = mots.filter((m) => !PETITS.has(m.toLowerCase()));
  const l = forts.length ? forts : mots;
  if (!l.length) return '';
  const a = [...l[0]][0];
  const b = l.length > 1 ? [...l[l.length - 1]][0] : '';
  return (a + b).toLocaleUpperCase('fr');
}

/** Teinte d'une campagne (1 à 8 : couleurs de joueurs de l'apparence) : tirée de son identifiant, la même partout. */
export const teinteCampagne = (id) => (graineDe(`campagne:${id || ''}`) % 8) + 1;

/**
 * Ligne du jour sous le salut : la campagne où une session est en cours, sinon la prochaine session d'aujourd'hui ou de
 * demain (heure de la campagne) ; null sinon (la ligne par défaut). items triés ou non : [{ id, name, enCours, prochaine,
 * today }] (today : date du jour dans le fuseau de la campagne).
 * @returns {{ cle: 'live'|'today'|'tomorrow', id: string, name: string, time?: string|null }|null}
 */
export function ligneDuJour(items) {
  const l = trier(items);
  const live = l.find((x) => x.enCours);
  if (live) return { cle: 'live', id: live.id, name: live.name };
  for (const x of l) {
    const p = x.prochaine;
    if (!p || !DATE_RE.test(String(p.date || '')) || !x.today) continue;
    const j = joursEntre(x.today, p.date);
    if (j === 0) return { cle: 'today', id: x.id, name: x.name, time: p.time || null };
    if (j === 1) return { cle: 'tomorrow', id: x.id, name: x.name, time: p.time || null };
  }
  return null;
}

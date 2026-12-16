/* Télécommande du conteur : logique pure, partagée par le bloc de « Mener la table » (views/_telecommande.js) et la
   télécommande elle-même (views/conteur.js) : texte d'une ligne du journal, fin d'une télécommande, recherche d'une
   fiche à montrer, valeurs du formulaire de jet, lignes du journal en HTML (d'après les outils du contexte d'écran :
   ctx.t, ctx.esc, ctx.icon, ctx.termText, ctx.fmtDate). Aucun DOM : testée sans navigateur
   (test/web/telecommande-logic.test.js). */
import { TLC_FINS } from '../../../shared/telecommande.js';
import { REQ_LIMITS } from '../../../shared/rollrequest.js';
import { parseCheckValue } from './_jets-logic.js';

/**
 * Raison de fin → { key, p } (clé de traduction et paramètres).
 * @param {string|null|undefined} raison @param {string} [par] nom de l'organisateur qui a coupé
 */
export function finTexte(raison, par = '') {
  if (raison === 'coupee') return par ? { key: 'tlc.fin.coupee', p: { par } } : { key: 'tlc.fin.coupeeAnon', p: {} };
  return { key: raison && TLC_FINS.includes(raison) ? `tlc.fin.${raison}` : 'tlc.fin.autre', p: {} };
}

/**
 * Ligne du journal ({ action, term?, dc?, titre?, on?, raison?, par? }) → { key, p, icon }, ou null (ligne inconnue).
 * @param {any} l @param {(term: any) => string} nomDuJet nom d'un jet (terme { en, fr }) dans la langue de l'écran
 */
export function ligneJournal(l, nomDuJet) {
  if (!l || typeof l !== 'object') return null;
  const check = l.term ? nomDuJet(l.term) : '';
  switch (l.action) {
    case 'creee': return l.par ? { key: 'tlc.j.creee', p: { par: l.par }, icon: 'plus' } : null;
    case 'liee': return { key: 'tlc.j.liee', p: {}, icon: 'link' };
    case 'jet': return Number.isFinite(l.dc) ? { key: 'tlc.j.jetDc', p: { check, dc: l.dc }, icon: 'dice' } : { key: 'tlc.j.jet', p: { check }, icon: 'dice' };
    case 'clore': return { key: 'tlc.j.clore', p: { check }, icon: 'check' };
    case 'montrer': return { key: 'tlc.j.montrer', p: { titre: l.titre || '' }, icon: 'eye' };
    case 'retirer': return { key: 'tlc.j.retirer', p: {}, icon: 'eyeoff' };
    case 'noir': return { key: l.on === false ? 'tlc.j.noirOff' : 'tlc.j.noirOn', p: {}, icon: 'night' };
    case 'ambiance': return { key: 'tlc.j.ambiance', p: { titre: l.titre || '' }, icon: 'volume' };
    case 'silence': return { key: 'tlc.j.silence', p: {}, icon: 'volume' };
    case 'eteinte': return { ...finTexte(l.raison, l.par), icon: 'lock' };
    default: return null;
  }
}

/** Texte comparable (minuscules, sans accents). @param {any} s */
const plat = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/**
 * Fiches à montrer qui correspondent à la recherche (chaque mot dans le titre, sans tenir compte des accents), dans
 * l'ordre reçu (les plus récentes d'abord).
 * @param {Array<{ id: string, type: string, title: string }>} items @param {string} q
 */
export function filtrerMontrables(items, q) {
  const mots = plat(q).split(/\s+/).filter(Boolean);
  const list = Array.isArray(items) ? items : [];
  if (!mots.length) return list;
  return list.filter((x) => { const t = plat(x.title); return mots.every((m) => t.includes(m)); });
}

/**
 * Formulaire « Demander un jet » de la télécommande → corps du geste, ou { erreur: { key, p } }.
 * @param {{ check?: any, dc?: any, cible?: any, mode?: any }} v valeurs du formulaire
 */
export function corpsJet(v) {
  const check = parseCheckValue(v.check);
  if (!check) return { erreur: { key: 'tlc.r.check', p: {} } };
  const brut = String(v.dc ?? '').trim();
  let dc = null;
  if (brut !== '') {
    const n = Number(brut);
    if (!Number.isInteger(n) || n < REQ_LIMITS.dcMin || n > REQ_LIMITS.dcMax) return { erreur: { key: 'tlc.r.badDc', p: { min: REQ_LIMITS.dcMin, max: REQ_LIMITS.dcMax } } };
    dc = n;
  }
  const cible = v.cible && v.cible !== 'tous' ? String(v.cible) : 'tous';
  const mode = v.mode === 'adv' || v.mode === 'dis' ? v.mode : undefined;
  return { action: 'jet', check, cible, ...(dc != null ? { dc } : {}), ...(mode ? { mode } : {}) };
}

/**
 * Compte du jet annoncé en cours (rollrequests.pourEcran) → { key, p } du grand chiffre (« 3 sur 5 ont réussi »), avec
 * les textes (au pluriel près) de l'écran de table (views/_tv-jets.js).
 * @param {any} j
 */
export function compteJet(j) {
  const nb = (x) => Math.max(0, Math.trunc(Number(x) || 0));
  const total = nb(j?.asked);
  if (j?.dc != null && j?.success != null) return { key: 'tjc.tv.success', p: { n: Math.min(total, nb(j.success)), total } };
  return { key: 'tjc.tv.rolled', p: { n: Math.min(total, nb(j?.answered)), total } };
}

/**
 * Journal d'une télécommande en HTML (les lignes les plus récentes d'abord), ou « Aucun geste pour l'instant ».
 * @param {any} ctx contexte d'écran (t, th, esc, icon, termText, fmtDate) @param {any[]} lignes @param {string} [cls]
 */
export function journalHtml(ctx, lignes, cls = 'tlc-journal') {
  const nomDuJet = (term) => ctx.termText(term.en || '', term.fr || '');
  const items = (Array.isArray(lignes) ? lignes : []).map((l) => {
    const x = ligneJournal(l, nomDuJet);
    if (!x) return '';
    return `<li><span class="tlc-jt num">${ctx.esc(ctx.fmtDate(l.at, 'time'))}</span>${ctx.icon(x.icon)}<span class="tlc-jx">${ctx.esc(ctx.t(x.key, x.p))}</span></li>`;
  }).filter(Boolean);
  return items.length ? `<ol class="${cls}">${items.join('')}</ol>` : `<p class="muted small">${ctx.th('tlc.journalNone')}</p>`;
}

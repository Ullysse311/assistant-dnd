/* Base commune : morceaux d'interface partagés par les écrans et modules de l'équipe « wiki »
   (fichier « _ » : pas une vue). Types d'entrées, noms des membres et personnages, puce de visibilité,
   confirmation de publication, enregistrement avec contrôle de version (conflit 409 : garder / prendre /
   fusionner), modifications de données « par opération », votes, sélecteur d'entrée, différences ; l'encart
   « Ce que je sais en privé » vient de l'équipe « espace » (privateNotesPanel). */
import { confirmGroupPublish } from '../core/publish.js';
import { P } from '../core/icons.js';
import { ls, clone, esc, debounce } from '../core/util.js';
import { has, t, th, fmtRel, fmtDate } from '../core/i18n.js';
import { views } from '../core/app.js';
import { viewOn } from '../core/modules.js';
import { vocabWord, isOn } from '../../../shared/modules.js';
import { formatCoins, cpToCoins, split } from '../../../shared/loot.js';
import { diffLines, diffHunks, diffStats, merge3, mergeData, markHtml, httpsUrl, sourceHost, srdStatsMode, revealedMonsters, canSeeSrdStats, SRD_STATS_MODES, npcAttitude, suiviDecouvertes } from './_wikilib.js';
import { privateNotesPanel } from './_espace.js';
import { sansMj, visPermise, modeJoueurs } from './_table-joueurs.js'; // revue-ecrans : pas de « MJ » entre joueurs
import { communeParDefaut, TENUE_JOUEURS } from '../../../shared/tenue.js'; // 4.2.2 : page commune d'office
import { videHtml, erreurHtml } from './_vide.js';
import { blasonSvg, TYPES_BLASON } from './_blason.js'; // 3.1 (lot 5, VP3)
import { fusionner as fusionnerHorsLigne } from '../core/file-logique.js'; // 3.2 (UX10)

// ------------------------------------------------------------ icônes (dessins originaux, 24×24, trait)
Object.assign(P, {
  wkQuote: 'M10 7H6a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h3v1c0 1.6-1 2.6-2.6 3M19 7h-4a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h3v1c0 1.6-1 2.6-2.6 3',
  wkPaw: 'M12 13c-3 0-5.2 3-5.2 5.1A1.9 1.9 0 0 0 8.7 20c1.3 0 1.9-.6 3.3-.6s2 .6 3.3.6a1.9 1.9 0 0 0 1.9-1.9C17.2 16 15 13 12 13zM4.4 10.5a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0M7.7 6.8a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0M13.1 6.8a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0M16.4 10.5a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0',
  wkHistory: 'M4 12a8 8 0 1 0 2.4-5.7L4 8.5M4 4v4.5h4.5M12 8v4l3 2',
  wkScale: 'M12 4v16M7 20h10M5 7h14M5 7l-2.5 6a2.5 2.5 0 0 0 5 0zM19 7l-2.5 6a2.5 2.5 0 0 0 5 0z',
  wkMerge: 'M7 4v5c0 3 5 4 5 7v4M17 4v5c0 3-5 4-5 7M5 6l2-2 2 2M15 6l2-2 2 2',
  wkGraph: 'M7.5 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM21.5 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM14.5 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM7.5 6h9M6 8.2l5 7.6M18 8.2l-5 7.6',
  wkFlag: 'M6 3v18M6 4h12l-3 4 3 4H6',
  wkPulse: 'M3 12h4l3-7 4 14 3-7h4',
  wkChest: 'M4 10a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v9H4zM4 12h16M11 12v3h2v-3',
  wkLink: 'M9 15l6-6M10.5 6.5l1-1a4 4 0 0 1 5.7 5.7l-1 1M13.5 17.5l-1 1a4 4 0 0 1-5.7-5.7l1-1',
  wkBack: 'M15 6l-6 6 6 6',
  wkImage: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15 9.5a1.5 1.5 0 1 0 0 .01',
  // « Base commune » : une étagère de livres (distincte du livre seul des « Règles »)
  wkBase: 'M3.5 20.5h17M5.5 20.5V5h3.5v15.5M9 20.5V3.5h3.5v17M13.4 6.3l3.4-.9 3.7 14.2-3.4.9zM5.5 8.5H9M9 7.5h3.5M5.5 17H9M9 17.5h3.5',
  // piège maison (même dessin que la carte, dont le morceau n'est chargé qu'à l'ouverture)
  wkTrap: 'M3 17h18M5 17l2-6M19 17l-2-6M7 11l2 3 3-4 3 4 2-3M12 6v4M9.5 6h5',
});

// ------------------------------------------------------------ types d'entrées
/** Types de la base commune (index par type). */
export const BASE_TYPES = ['npc', 'place', 'faction', 'item', 'creature', 'clue'];
export const TYPE_ICON = {
  npc: 'user', place: 'pin', faction: 'wkFlag', item: 'bag', creature: 'wkPaw', clue: 'search', quest: 'quest', rumor: 'chat', theory: 'question',
  quote: 'wkQuote', session: 'calendar', loot: 'coin', note: 'note', event: 'clock', relation: 'wkGraph', stash: 'wkChest', debt: 'wkScale', handout: 'scroll',
  map: 'map', pin: 'pin', expedition: 'map', question: 'question', calendar: 'calendar', achievement: 'star', encounter: 'sword', reminder: 'clock', counter: 'grid', table: 'dice',
  collection: 'grid', collection_item: 'grid', poll: 'plPoll', // sondage éclair (2.8, J8)
  // types écrits par leur propre écran (2.4 à 2.9) : mêmes icônes que leur écran
  list: 'list', shop: 'coin', clock: 'hourglass', downtime: 'hammer', trap: 'wkTrap', plan: 'mjChecklist', ambiance: 'volume', follower: 'users',
};
export const typeIcon = (type) => TYPE_ICON[type] || 'note';
/** Nom d'un type d'entrée (« PNJ », « Suivant ») ; les types récents n'ont parfois que leur nom de l'espace personnel. */
export const typeLabel = (type) => (has('wiki.type.' + type) ? t('wiki.type.' + type) : has('espace.type.' + type) ? t('espace.type.' + type) : String(type || ''));
export const typesLabel = (type) => (has('wiki.types.' + type) ? t('wiki.types.' + type) : typeLabel(type));

// ------------------------------------------------------------ rôles, membres, personnages
// campagne archivée (2.6) : lecture seule, le serveur refuse l'écriture → gestes d'écriture masqués (revue de l'interface, 2.10)
export const canCreate = (ctx) => !!ctx.role && ctx.role !== 'guest' && !ctx.campaign?.archivedAt;
export const isGm = (ctx) => ctx.role === 'gm';
/**
 * Visibilité proposée pour une nouvelle fiche ou quête : la préférence du compte (Réglages → « Visibilité par défaut »,
 * privé si rien n'est choisi) ; pour le MJ, « MJ » sauf s'il a choisi « Groupe » (pas de divulgâchage). QA B-12.
 */
export function newVis(ctx) {
  const p = ctx.prefs?.defaultVisibility;
  if (isGm(ctx)) return p === 'group' ? 'group' : 'gm';
  return visPermise(ctx, ['private', 'gm', 'group'].includes(p) ? p : 'private');
}
/** Choix de visibilité à la création : Groupe, MJ, Privé, Choisis… (seg d'un formulaire). */
export const newVisOptions = (ctx) => sansMj(ctx, [['group', t('vis.group')], ['gm', t('vis.gm')], ['private', t('vis.private')], ['custom', t('reg.vis.pick')]]);
/** Feuille « Qui peut lire ? » : personnes de la campagne à cocher. Renvoie la liste d'identifiants, ou null si annulé. */
export function pickPeople(ctx, { title = '', acl = [] } = {}) {
  const others = members(ctx).filter((m) => m.id !== ctx.me?.id);
  const on = new Set(acl);
  return new Promise((res) => {
    const s = ctx.sheet({
      title: `${ctx.icon('user')} ${th('reg.vis.pickTitle')}`,
      body: `${title ? `<p class="muted">${esc(title)}</p>` : ''}<fieldset class="wk-acl"><legend>${th('wiki.vis.people')}</legend>${others.map((m) => `<label class="check"><input type="checkbox" name="acl" value="${esc(m.id)}"${on.has(m.id) ? ' checked' : ''}><span>${esc(m.displayName || m.username)} <small>${th('role.' + m.role)}</small></span></label>`).join('') || `<p class="muted">${th('reg.vis.nobody')}</p>`}</fieldset>`,
      foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${th('ui.ok')}</button>`,
      onClose: (v) => res(Array.isArray(v) ? v : null),
    });
    s.el.querySelector('[data-ok]').onclick = () => s.close(Array.from(s.el.querySelectorAll('input[name="acl"]:checked')).map((x) => x.value));
  });
}
/**
 * Visibilité choisie dans un formulaire de création → { visibility, acl? } prêt pour POST /entries, ou null (annulé).
 * « Choisis… » ouvre la liste des personnes ; « Groupe » demande la confirmation de première publication.
 */
export async function resolveNewVis(ctx, vis, title = '') {
  if (vis === 'custom') {
    const acl = await pickPeople(ctx, { title });
    return acl ? { visibility: 'custom', acl } : null;
  }
  if (vis === 'group' && !(await confirmGroup(ctx))) return null;
  return { visibility: ['group', 'gm', 'private'].includes(vis) ? vis : 'private' };
}
export { creatureStatus, CREATURE_STATUSES } from './_wikilib.js';
/** L'écran existe et n'est pas celui d'un module éteint par le MJ (2.6, A14). */
export const hasView = (id) => views.has(id) && viewOn(id);
/** Nom d'un écran tel que la navigation le montre (« Suivants », « Ambiance »), même s'il n'a pas de clé nav.<écran>. */
export const viewTitle = (id) => { const v = views.get(id); return t(v ? v.navTitle || v.title : 'nav.' + id); };
export const members = (ctx) => ctx.campaign?.members || [];
/** Joueurs et MJ (ceux qui prennent part au butin, aux dettes…). */
export const players = (ctx) => members(ctx).filter((m) => m.role !== 'guest');
export function memberName(ctx, id) {
  if (id == null || id === '') return '';
  const m = members(ctx).find((x) => x.id === id);
  return m ? (m.displayName || m.username) : String(id);
}
/** Personnages de la campagne (lecture réactive). */
export function useChars(ctx) { return ctx.use(ctx.path('/characters')).data?.items || []; }
export function charName(ctx, id) { return useChars(ctx).find((c) => c.id === id)?.name || ''; }
/** Nom de la guilde : vocabulaire de la campagne dans la langue affichée (2.6), sinon settings.guildName, sinon « la guilde ». */
export const guildName = (ctx) => vocabWord(ctx.campaign?.settings, 'guild', ctx.lang) || t('wiki.loot.guild');
/** Nom d'un porteur : 'guild', personnage, membre, ou le texte tel quel (données importées). */
export function whoName(ctx, id) {
  if (!id) return '';
  if (id === 'guild') return guildName(ctx);
  return charName(ctx, id) || memberName(ctx, id);
}
/** Taux de la dîme (0 à 1) ; 0 quand le MJ a éteint la dîme de la guilde (2.6, A14). */
export function titheRate(ctx, data) {
  if (!isOn(ctx.campaign?.settings, 'dime')) return 0;
  const v = Number(data?.tithe ?? ctx.campaign?.settings?.tithe ?? 0.1);
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.1;
}

// 2.7 (T2) : partagés avec les modules de l'accueil (PNJ récents, butin) sans charger les écrans Base commune et Butin
/** Attitude d'un PNJ en mots (« amical », « mort »…). */
export function attitudeLabel(ctx, v) {
  const id = npcAttitude(v);
  if (id === 'dead') return ctx.t('wiki.f.dead');
  return id ? ctx.t('liens.att.' + id) : String(v ?? '');
}
/** Butins de la campagne (liste complète). */
export const lootKey = (ctx) => ctx.path('/entries?type=loot&limit=300&full=1');
/** Partage d'un butin (dîme de la campagne si le butin n'en fixe pas). */
export function lootSplit(ctx, l) {
  const d = l.data || {};
  // parts des suivants (2.9, M12) notées par le serveur à la fin d'une sortie : retirées avant celles des personnages
  return split({ coins: d.coins || {}, items: d.items || [], followers: d.followers }, d.participants || [], { tithe: titheRate(ctx, d) });
}
/** Somme en pièces de cuivre → « 3 po 6 pa » / « 3 gp 6 sp ». */
export const coins = (ctx, cp) => formatCoins(cpToCoins(cp), ctx.lang);

// ------------------------------------------------------------ liens
export const entryHref = (ctx, id) => ctx.href({ cid: ctx.cid, view: 'wiki', id });
export const viewHref = (ctx, view, params) => ctx.href({ cid: ctx.cid, view, params });
export const assetUrl = (ctx, id) => `/api/campaigns/${encodeURIComponent(ctx.cid)}/assets/${encodeURIComponent(id)}`;
/** Écrans de l'équipe pour la sous-navigation de la base commune. */
export const SUBNAV = [['wiki', 'wkBase'], ['quetes', 'quest'], ['chronologie', 'calendar'], ['rumeurs', 'chat'], ['citations', 'wkQuote'], ['relations', 'wkGraph'], ['butin', 'coin'], ['activite', 'wkPulse'], ['recherche', 'search']];
export function subnav(ctx, current) {
  const items = SUBNAV.filter(([id]) => hasView(id));
  return `<nav class="wk-subnav" aria-label="${th('wiki.subnav')}" data-key="subnav">${items.map(([id, ic]) => `<a class="chip${id === current ? ' on' : ''}" href="${esc(viewHref(ctx, id))}"${id === current ? ' aria-current="page"' : ''} data-key="sn-${id}">${ctx.icon(ic)}<span>${th('nav.' + id)}</span></a>`).join('')}</nav>`;
}

// ------------------------------------------------------------ petits morceaux
export const skel = (n = 3) => Array.from({ length: n }, (_, i) => `<span class="skel" style="width:${[92, 70, 84, 60, 76][i % 5]}%"></span>`).join('');
export const skelCards = (n = 3) => `<div class="wk-skel" aria-busy="true" aria-label="${th('wiki.loading')}">${Array.from({ length: n }, () => `<div class="card">${skel(3)}</div>`).join('')}</div>`;
export function emptyHtml(ctx, msg, btn = '', exemple = '') {
  return videHtml({ texte: msg, exemple, action: btn, sujet: 'wiki', cls: 'wk-empty' });
}
/** Erreur lisible, avec « Réessayer » (data-k : préfixe d'API à recharger). */
export function errHtml(ctx, e, key = '') {
  // 3.0 (UX16) : cause + remède ; une entrée introuvable garde la cause propre au wiki
  const err = e?.status === 404 && !e?.offline ? { status: 404, code: 'not_found', message: t('wiki.err.notFound') } : e;
  return erreurHtml(err, { cls: 'wk-error', retry: key ? { a: 'wk-retry', k: key } : null });
}
export function tagsHtml(ctx, tags, { link = true } = {}) {
  const list = Array.isArray(tags) ? tags.filter(Boolean) : [];
  if (!list.length) return '';
  return `<span class="wk-tags">${list.map((x) => (link ? `<a class="pill line" href="${esc(viewHref(ctx, 'wiki', { tag: x }))}">#${esc(x)}</a>` : `<span class="pill line">#${esc(x)}</span>`)).join('')}</span>`;
}
export const typePill = (ctx, type) => `<span class="pill wk-type">${ctx.icon(typeIcon(type))}<span>${esc(typeLabel(type))}</span></span>`;
/** « Par Julien · publié il y a 2 j · modifié il y a 3 min ». */
export function byline(ctx, e) {
  // 4.3.2 : une page libre (entrée « note ») vient du carnet de son auteur ; elle dit aussi qui la lit
  const libre = e.type === 'note';
  const parts = [t(libre ? 'wiki.fromNotebook' : 'wiki.by', { name: e.ownerName || '?' })];
  if (libre && e.visibility) parts.push(t('wiki.readBy.' + (['private', 'gm', 'group', 'custom'].includes(e.visibility) ? e.visibility : 'private')));
  if (e.visibility === 'group' && e.revealedAt) parts.push(t('wiki.publishedRel', { when: fmtRel(e.revealedAt) }));
  else parts.push(t('wiki.createdRel', { when: fmtRel(e.createdAt) }));
  if (e.updatedAt && e.updatedAt !== e.createdAt) parts.push(t('wiki.updatedRel', { when: fmtRel(e.updatedAt) }));
  return `<span class="wk-by"><span>${parts.map(esc).join(' · ')}</span></span>`;
}
/**
 * Portrait (image de l'entrée) ou pastille d'icône du type. Dans les listes, la vignette est décorative (le titre est
 * à côté) ; en grand (size 'lg'), elle porte son texte alternatif (data.portraitAlt).
 */
export function portraitHtml(ctx, e, size = '') {
  const id = e?.data?.portrait;
  const alt = size === 'lg' ? String(e?.data?.portraitAlt || '') : '';
  if (id) return `<span class="wk-portrait ${size}"><img src="${esc(assetUrl(ctx, id))}" alt="${esc(alt)}" loading="lazy" decoding="async"></span>`;
  // 3.1 (VP3) : PNJ, lieu ou faction sans image : blason tiré de son identifiant (une image posée le remplace)
  if (e?.id && TYPES_BLASON.includes(e.type)) return `<span class="wk-portrait wk-noimg wk-blason ${size}" aria-hidden="true">${blasonSvg(e, { cle: size || 'n' })}</span>`;
  return `<span class="wk-portrait wk-noimg ${size}" aria-hidden="true">${ctx.icon(typeIcon(e?.type))}</span>`;
}
/** Légende d'un portrait : crédit · licence · source (nom de domaine, nouvel onglet). Jamais de lien « officiel ». */
export function portraitCaption(ctx, e) {
  const d = e?.data || {};
  if (!d.portrait) return '';
  const src = httpsUrl(d.portraitSource);
  const parts = [];
  if (d.portraitCredit) parts.push(`<span class="wk-credit">${esc(d.portraitCredit)}</span>`);
  if (d.portraitLicense) parts.push(`<span class="wk-lic">${th(has('reg.lic.' + d.portraitLicense) ? 'reg.lic.' + d.portraitLicense : 'reg.lic.other')}</span>`);
  if (src) parts.push(`<a class="wk-src" href="${esc(src)}" target="_blank" rel="noopener noreferrer nofollow">${th('reg.img.source', { host: sourceHost(src) })}<span class="sr"> ${th('reg.img.newTab')}</span></a>`);
  return parts.length ? `<figcaption class="wk-cap small">${parts.join(' · ')}</figcaption>` : '';
}

// ------------------------------------------------------------ statistiques SRD des monstres (réglage du MJ)
/**
 * Règle commune aux Règles, à la recherche et au bestiaire : { mode, revealed, canSee(id) }.
 * Les données SRD sont publiques (CC-BY-4.0) : c'est une protection contre le divulgâchage, pas un secret.
 */
export function useSrdStats(ctx) {
  const mode = srdStatsMode(ctx.campaign?.settings);
  const need = ctx.role !== 'gm' && mode === 'revealed' && ctx.cid;
  const q = need ? ctx.use(ctx.path('/entries?type=creature&limit=200')) : null;
  const list = q?.data?.items || [];
  const revealed = need ? revealedMonsters(list, members(ctx)) : new Set();
  // geste « créature découverte » (4.0, finitions-c) : un monstre vu caché (réglage et révélations chargés) qui devient visible
  const pret = !!ctx.campaign && (!need || !!q?.data);
  const canSee = (id) => {
    const v = canSeeSrdStats({ role: ctx.role, mode, revealed, id });
    if (ctx.cid && id) decouvertes.vu(`${ctx.cid}:${id}`, v, pret);
    return v;
  };
  /** La fiche visible de ce monstre joue-t-elle le geste « créature découverte » ? (à appeler au rendu de ses statistiques) */
  const decouverte = (id) => !!(ctx.cid && id) && decouvertes.joue(`${ctx.cid}:${id}`);
  return { mode, revealed, canSee, decouverte };
}
const decouvertes = suiviDecouvertes();
/** Le MJ vient de révéler ce monstre : sa fiche, ouverte, joue le geste « créature découverte ». */
export const srdRevele = (ctx, id) => { if (ctx.cid && id) decouvertes.revele(`${ctx.cid}:${id}`); };
export const SRD_MODES = SRD_STATS_MODES;
/** Le MJ change le réglage de campagne (PATCH des réglages, campagne mise à jour en mémoire). */
export async function setSrdStatsMode(ctx, mode) {
  if (!isGm(ctx) || !SRD_STATS_MODES.includes(mode)) return null;
  const res = await ctx.api.patch(ctx.path(''), { settings: { srdStats: mode } }, { queue: false });
  ctx.store.set(ctx.path(''), { ...(ctx.campaign || {}), ...res });
  ctx.store.invalidate('/api/campaigns', { exact: true });
  ctx.toast(t('reg.srd.modeSaved', { mode: t('reg.srd.mode.' + mode) }), { type: 'ok' });
  return res;
}

// ------------------------------------------------------------ visibilité
export const VIS = ['private', 'gm', 'group', 'custom'];
const VIS_ICON = { private: 'lock', gm: 'eye', group: 'users', custom: 'user' };
export const visLabel = (v) => (v === 'custom' ? t('wiki.vis.custom') : t('vis.' + (VIS.includes(v) ? v : 'private')));
export const visLong = (v) => (v === 'custom' ? t('wiki.vis.long.custom') : t('vis.long.' + (VIS.includes(v) ? v : 'private')));
/** Puce de visibilité : bouton (auteur) ou simple étiquette. */
export function visChip(ctx, e) {
  const v = VIS.includes(e.visibility) ? e.visibility : 'private';
  const inner = `${ctx.icon(VIS_ICON[v])}<span>${esc(visLabel(v))}</span>`;
  if (e.mine && canCreate(ctx) && !e.deletedAt && !String(e.id).startsWith('tmp-')) {
    return `<button type="button" class="wk-vis wk-vis-${v}" data-a="wk-vis" data-id="${esc(e.id)}" aria-haspopup="dialog" aria-label="${th('wiki.vis.change', { vis: visLong(v) })}">${inner}${ctx.icon('chevd')}</button>`;
  }
  return `<span class="wk-vis wk-vis-${v}" title="${esc(visLong(v))}">${inner}<span class="sr"> · ${esc(visLong(v))}</span></span>`;
}
/** Seg de visibilité pour un formulaire de création (radios name=visibility). */
export function visSeg(ctx, value = 'group', { options = ['private', 'gm', 'group'], name = 'visibility' } = {}) {
  options = sansMj(ctx, options, value);
  return `<fieldset class="field full wk-visseg"><legend>${th('wiki.vis.who')}</legend><span class="seg sm" role="radiogroup">${options.map((v) => `<label><input type="radio" name="${esc(name)}" value="${v}"${v === value ? ' checked' : ''}><span>${ctx.icon(VIS_ICON[v])}${esc(visLabel(v))}</span></label>`).join('')}</span><span class="hint">${th('wiki.vis.hint')}</span></fieldset>`;
}
/**
 * Confirmation avant la toute première publication au groupe (par personne, sur cet appareil).
 * Renvoie true si l'on peut publier.
 */
export async function confirmGroup(ctx, title = '') {
  // une seule confirmation « Publier au groupe » pour toute l'appli (core/publish.js) ; l'accord donné ici en 1.x compte encore
  if (ls.get(`gdg.wiki.groupOk.${ctx.me?.id || 'anon'}`, false)) return true;
  return confirmGroupPublish({ title });
}
/**
 * « Publier au groupe » d'un geste (3.0, lot 3, UX5 : menu contextuel d'une carte du wiki) : même confirmation de première
 * publication, le portrait suit, annulable (visibilité d'avant rétablie).
 */
export async function publishToGroup(ctx, entry) {
  if (!entry?.mine || entry.visibility === 'group') return null;
  if (!(await confirmGroup(ctx, entry.title || ''))) return null;
  const prev = { visibility: entry.visibility, acl: entry.acl || [] };
  const res = await ctx.api.post(ctx.path(`/entries/${entry.id}/visibility`), { visibility: 'group', acl: [] }, { queue: false });
  const portrait = entry.data?.portrait;
  if (portrait) ctx.api.patch(ctx.path(`/assets/${portrait}`), { visibility: 'group' }, { queue: false }).catch(() => {});
  afterWrite(ctx);
  ctx.toast(t('wiki.vis.published'), { type: 'ok' });
  ctx.pushUndo(t('wiki.undo.vis'), async () => { await ctx.api.post(ctx.path(`/entries/${entry.id}/visibility`), prev, { queue: false }); afterWrite(ctx); });
  return res;
}
/** Feuille « Qui peut lire ? » ; publie, dépublie ou partage. Renvoie l'entrée à jour, ou null. */
export async function changeVisibility(ctx, entry) {
  const others = members(ctx).filter((m) => m.id !== ctx.me?.id);
  const acl = new Set(entry.acl || []);
  const choice = await new Promise((res) => {
    const opts = VIS.map((v) => `<label class="wk-visopt" data-key="vo-${v}"><input type="radio" name="wkvis" value="${v}"${v === entry.visibility ? ' checked' : ''}><span>${ctx.icon(VIS_ICON[v])}<b>${esc(visLabel(v))}</b><small>${esc(visLong(v))}</small></span></label>`).join('');
    const people = `<fieldset class="wk-acl"><legend>${th('wiki.vis.people')}</legend>${others.map((m) => `<label class="check"><input type="checkbox" name="acl" value="${esc(m.id)}"${acl.has(m.id) ? ' checked' : ''}><span>${esc(m.displayName || m.username)} <small>${th('role.' + m.role)}</small></span></label>`).join('')}</fieldset>`;
    const s = ctx.sheet({
      title: `${ctx.icon('eye')} ${th('wiki.vis.title')}`,
      // 4.2.2 : partagée au groupe, une page devient « commune » (tout le monde peut la modifier) d'une case, quel que soit
      // son type ; cochée d'office comme le décide le serveur (fiches du wiki ; sans MJ, aussi notes et comptes rendus :
      // shared/tenue.js, communeParDefaut)
      body: `<p class="muted">${esc(entry.title || '')}</p><div class="stack tight" role="radiogroup" aria-label="${th('wiki.vis.who')}">${opts}</div>${people}
        <div class="wk-collab" data-key="wk-collab"><label class="check"><input type="checkbox" name="collab"${(entry.visibility === 'group' ? entry.collab : communeParDefaut(entry.type, modeJoueurs(ctx) ? { tenue: TENUE_JOUEURS } : null)) ? ' checked' : ''}><span>${th('wiki.vis.collab')}</span></label></div>`,
      foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${th('ui.save')}</button>`,
      onClose: (v) => res(v || null),
    });
    const sync = () => { const v = s.el.querySelector('input[name="wkvis"]:checked')?.value; s.el.querySelector('.wk-acl').hidden = v !== 'custom'; s.el.querySelector('.wk-collab').hidden = v !== 'group'; };
    s.el.addEventListener('change', sync); sync();
    s.el.querySelector('[data-ok]').onclick = () => {
      const v = s.el.querySelector('input[name="wkvis"]:checked')?.value || entry.visibility;
      const collab = !!s.el.querySelector('input[name="collab"]')?.checked;
      s.close({ visibility: v, acl: Array.from(s.el.querySelectorAll('input[name="acl"]:checked')).map((x) => x.value), ...(v === 'group' ? { collab } : {}) });
    };
  });
  if (!choice) return null;
  const collabSeul = choice.visibility === 'group' && entry.visibility === 'group' && choice.collab !== !!entry.collab;
  if (choice.visibility === entry.visibility && choice.visibility !== 'custom' && !collabSeul) return null;
  if (choice.visibility === 'group' && entry.visibility !== 'group' && !(await confirmGroup(ctx))) return null;
  const prev = { visibility: entry.visibility, acl: entry.acl || [], ...(entry.visibility === 'group' ? { collab: !!entry.collab } : {}) };
  const res = await ctx.api.post(ctx.path(`/entries/${entry.id}/visibility`), choice, { queue: false });
  // le portrait suit la fiche (sinon les autres ne verraient pas l'image)
  const portrait = entry.data?.portrait;
  if (portrait && entry.mine) ctx.api.patch(ctx.path(`/assets/${portrait}`), { visibility: choice.visibility === 'group' ? 'group' : choice.visibility === 'gm' ? 'gm' : 'private' }, { queue: false }).catch(() => {});
  afterWrite(ctx);
  ctx.toast(collabSeul ? t(choice.collab ? 'wiki.vis.collabOn' : 'wiki.vis.collabOff') : choice.visibility === 'group' ? t('wiki.vis.published') : t('wiki.vis.changed', { vis: visLabel(choice.visibility) }), { type: 'ok' });
  // 3.0 (UX6) : publier ou changer la visibilité s'annule et se rétablit (même route, même choix)
  const setVis = (v) => async () => { await ctx.api.post(ctx.path(`/entries/${entry.id}/visibility`), v, { queue: false }); afterWrite(ctx); };
  ctx.pushUndo(t('wiki.undo.vis'), setVis(prev), { redo: setVis(choice) });
  return res;
}

// ------------------------------------------------------------ écritures
/** Après une écriture : les listes, recherches et fils d'activité se rechargent. */
export function afterWrite(ctx) {
  ctx.store.invalidate(ctx.path('/entries'));
  ctx.store.invalidate(ctx.path('/search'));
  ctx.store.invalidate(ctx.path('/activity'));
}
/** Création rapide (file hors ligne + clé d'idempotence). Renvoie l'entrée créée, ou { queued: true }. */
export async function createEntry(ctx, body) {
  const res = await ctx.api.post(ctx.path('/entries'), body, { label: 'wiki' });
  if (res.queued) ctx.toast(t('sync.queuedToast'), { type: 'warn' });
  afterWrite(ctx);
  return res;
}
/**
 * Modifie les données structurées d'une entrée par une opération fn(data, entry) → data.
 * En cas de conflit (quelqu'un a modifié entre-temps), l'opération est rejouée sur la version actuelle :
 * personne n'écrase le geste d'un autre.
 */
export async function mutateData(ctx, entry, fn, extra = {}) {
  let cur = entry;
  for (let attempt = 0; attempt < 4; attempt++) {
    const data = fn(clone(cur.data || {}), cur);
    try {
      const res = await ctx.api.patch(ctx.path(`/entries/${cur.id}`), { ...extra, data, ifVersion: cur.version }, { queue: false });
      afterWrite(ctx);
      return res;
    } catch (e) {
      if (e.status === 409 && e.current) { cur = e.current; continue; }
      throw e;
    }
  }
  throw new Error(t('api.err.conflict'));
}

/** Dernier auteur d'une modification (révision la plus récente), pour nommer l'autre personne dans un conflit. */
async function lastEditor(ctx, id) {
  try { const r = await ctx.api.get(ctx.path(`/entries/${id}/revisions`)); return r.items?.[0]?.editorName || ''; } catch (e) { return ''; }
}

/**
 * Enregistre { title?, body?, data? } sur une entrée dont on connaît la version de départ (base).
 * Conflit 409 : feuille « garder la mienne / prendre la leur / fusionner ».
 * Renvoie : l'entrée enregistrée ; { took: 'theirs', entry } ; { merge: { base, title, body, data, conflicts } }
 * quand la fusion laisse des passages à trancher ; ou null si on referme sans choisir.
 */
export async function saveEntry(ctx, base, patch, { allowMerge = true } = {}) {
  try {
    const res = await ctx.api.patch(ctx.path(`/entries/${base.id}`), { ...patch, ifVersion: base.version }, { queue: false });
    afterWrite(ctx);
    return res;
  } catch (e) {
    if (e.status !== 409 || !e.current) throw e;
    const current = e.current;
    const mine = { title: patch.title ?? base.title, body: patch.body ?? base.body ?? '', data: patch.data ?? base.data ?? {} };
    const who = await lastEditor(ctx, base.id);
    const choice = await conflictSheet(ctx, { base, mine, theirs: current, who, allowMerge });
    if (!choice) return null;
    if (choice === 'theirs') { afterWrite(ctx); return { took: 'theirs', entry: current }; }
    if (choice === 'mine') return saveEntry(ctx, current, patch, { allowMerge });
    const m = merge3(base.body || '', mine.body, current.body || '', { mineLabel: t('wiki.merge.mine'), theirsLabel: t('wiki.merge.theirs') });
    const title = mine.title !== base.title ? mine.title : current.title;
    const data = mergeData(base.data || {}, mine.data, current.data || {});
    if (!m.conflicts) {
      const saved = await saveEntry(ctx, current, { title, body: m.text, data }, { allowMerge });
      if (saved && saved.id) ctx.toast(t('wiki.merge.done'), { type: 'ok' });
      return saved;
    }
    return { merge: { base: current, title, body: m.text, data, conflicts: m.conflicts } };
  }
}

/**
 * 3.2 (lot 10, UX10, hors ligne de table) : enregistrement d'une entrée sans réseau. La modification attend dans la file
 * d'envoi avec sa version de départ (au retour, si quelqu'un d'autre a modifié l'entrée entre-temps, la file d'envoi
 * montre les deux versions et laisse choisir) ; deux modifications hors ligne de la même entrée n'en font qu'une. La
 * copie locale de l'entrée montre tout de suite le nouveau texte. Annuler (UX6) retire la modification tant qu'elle
 * attend. Rend { queued: true, id, entry }.
 */
export function saveEntryOffline(ctx, base, patch) {
  const key = ctx.path(`/entries/${base.id}`);
  const pending = ctx.api.queue.list().find((x) => x.method === 'PATCH' && x.url === key && x.meta?.kind === 'entry' && !ctx.api.queue.sending(x.id)) || null;
  const { body, meta } = fusionnerHorsLigne(pending, patch, base);
  const res = ctx.api.queue.add('PATCH', key, body, { label: 'note', meta, replace: pending?.id });
  const before = ctx.store.get(key) || base;
  const entry = { ...before, ...(patch.title != null ? { title: patch.title } : {}), ...(patch.body != null ? { body: patch.body } : {}), ...(patch.data ? { data: patch.data } : {}) };
  ctx.store.set(key, entry);
  const op = ctx.api.queue.get(res.id);
  ctx.pushUndo(t('wiki.undo.edit', { title: entry.title || base.title || '' }), () => {
    if (!ctx.api.queue.remove(res.id)) { ctx.toast(t('nc.q.tooLate'), { type: 'warn' }); return; }
    if (pending) ctx.api.queue.restore(pending);
    ctx.store.set(key, before);
  }, { redo: () => { if (!op) return; if (pending) ctx.api.queue.remove(pending.id); ctx.api.queue.restore(op); ctx.store.set(key, entry); } });
  return { ...res, entry };
}

/** Feuille de conflit : 'mine' | 'theirs' | 'merge' | null. */
export function conflictSheet(ctx, { mine, theirs, who, allowMerge = true }) {
  return new Promise((res) => {
    const titleDiff = (mine.title || '') !== (theirs.title || '')
      ? `<p class="small">${th('wiki.conflict.titles', { theirs: theirs.title || '', mine: mine.title || '' })}</p>` : '';
    const s = ctx.sheet({
      title: `${ctx.icon('wkMerge')} ${th('wiki.conflict.title')}`, wide: true, cls: 'wk-conflict',
      body: `<p class="lead">${who ? th('wiki.conflict.who', { name: who }) : th('wiki.conflict.someone')}</p>
        <p class="hint">${th('wiki.conflict.help')}</p>${titleDiff}
        <h3 class="wk-h3">${th('wiki.conflict.diff')}</h3>${diffHtml(ctx, theirs.body || '', mine.body || '', { labels: [t('wiki.conflict.theirsShort'), t('wiki.conflict.mineShort')] })}`,
      foot: `<button type="button" class="btn ghost" data-choice="theirs">${ctx.icon('x')}<span>${th('wiki.conflict.takeTheirs')}</span></button>
        <button type="button" class="btn" data-choice="mine">${ctx.icon('check')}<span>${th('wiki.conflict.keepMine')}</span></button>
        ${allowMerge ? `<button type="button" class="btn primary" data-choice="merge" autofocus>${ctx.icon('wkMerge')}<span>${th('wiki.conflict.merge')}</span></button>` : ''}`,
      onClose: (v) => res(v || null),
    });
    s.el.addEventListener('click', (ev) => { const b = ev.target.closest('[data-choice]'); if (b) s.close(b.dataset.choice); });
  });
}

/** Différence lisible de a vers b (lignes supprimées / ajoutées, parties identiques repliées). */
export function diffHtml(ctx, a, b, { context = 2, labels } = {}) {
  const ops = diffLines(a, b);
  const st = diffStats(ops);
  if (st.same) return `<p class="muted wk-diff-same">${th('wiki.diff.same')}</p>`;
  const legend = labels ? `<p class="wk-diff-legend small"><span class="wk-d-del">− ${esc(labels[0])}</span> <span class="wk-d-add">+ ${esc(labels[1])}</span></p>` : '';
  const rows = diffHunks(ops, context).map((o) => {
    if (o.op === 'skip') return `<div class="wk-d-skip">${th('wiki.diff.skip', { n: o.n })}</div>`;
    const cls = o.op === '+' ? 'wk-d-add' : o.op === '-' ? 'wk-d-del' : 'wk-d-eq';
    const sr = o.op === '+' ? `<span class="sr">${th('wiki.diff.added')} </span>` : o.op === '-' ? `<span class="sr">${th('wiki.diff.removed')} </span>` : '';
    return `<div class="${cls}"><span class="wk-d-op" aria-hidden="true">${o.op === '=' ? '' : o.op === '+' ? '+' : '−'}</span><span class="wk-d-t">${sr}${esc(o.text) || '&nbsp;'}</span></div>`;
  }).join('');
  return `${legend}<div class="wk-diff">${rows}</div><p class="small muted">${th('wiki.diff.stats', { add: st.add, del: st.del })}</p>`;
}

// ------------------------------------------------------------ votes
export function voteHtml(ctx, e, votes, { down = true } = {}) {
  const v = votes || { up: 0, down: 0, mine: 0 };
  const score = (Number(v.up) || 0) - (Number(v.down) || 0);
  if (!canCreate(ctx)) return `<span class="wk-votes ro" title="${th('wiki.vote.score', { n: score })}">${ctx.icon('up')}<b>${score}</b><span class="sr"> ${th('wiki.vote.score', { n: score })}</span></span>`;
  const up = Number(v.mine) > 0, dn = Number(v.mine) < 0;
  return `<span class="wk-votes" role="group" aria-label="${th('wiki.vote.label')}">
    <button type="button" class="iconbtn sm${up ? ' on' : ''}" data-a="wk-vote" data-id="${esc(e.id)}" data-v="${up ? 0 : 1}" aria-pressed="${up}" aria-label="${th('wiki.vote.up')}">${ctx.icon('up')}</button>
    <b class="num">${score}</b>${down ? `
    <button type="button" class="iconbtn sm${dn ? ' on' : ''}" data-a="wk-vote" data-id="${esc(e.id)}" data-v="${dn ? 0 : -1}" aria-pressed="${dn}" aria-label="${th('wiki.vote.down')}">${ctx.icon('down')}</button>` : ''}</span>`;
}
async function doVote(el, ctx) {
  const id = el.dataset.id, value = Number(el.dataset.v);
  const key = ctx.path(`/entries/${id}`);
  const prev = ctx.store.get(key);
  if (prev?.votes) {
    const v = { ...prev.votes };
    if (v.mine > 0) v.up--; else if (v.mine < 0) v.down--;
    if (value > 0) v.up++; else if (value < 0) v.down++;
    v.mine = value;
    ctx.store.set(key, { ...prev, votes: v });
  }
  try {
    const res = await ctx.api.post(ctx.path(`/entries/${id}/vote`), { value }, { label: 'wiki', collapse: true });
    if (!res.queued && prev) ctx.store.set(key, { ...ctx.store.get(key), votes: res });
    ctx.play('tap');
  } catch (e) { if (prev) ctx.store.set(key, prev); throw e; }
}

// ------------------------------------------------------------ sélecteur d'entrée (liens, insertion)
/** Feuille de recherche d'une entrée lisible. Renvoie { id, title, type } ou null. */
export function pickEntry(ctx, { title = t('wiki.pick.title'), exclude = [] } = {}) {
  return new Promise((res) => {
    let items = [];
    let q = '';
    const s = ctx.sheet({
      title: `${ctx.icon('wkLink')} ${esc(title)}`,
      body: `<div class="field"><label for="wk-pick-q">${th('wiki.pick.label')}</label><input id="wk-pick-q" type="search" autocomplete="off" placeholder="${th('wiki.pick.placeholder')}" autofocus></div><div class="wk-pick" aria-live="polite"></div>`,
      onClose: (v) => res(v || null),
    });
    const box = s.el.querySelector('.wk-pick');
    const draw = () => {
      box.innerHTML = q.length < 2 ? `<p class="hint">${th('wiki.pick.hint')}</p>`
        : items.length ? `<ul class="list">${items.map((e, i) => `<li><button type="button" class="btn ghost block wk-pick-i" data-i="${i}">${ctx.icon(typeIcon(e.type))}<span class="grow">${markHtml(esc(e.title), q)}</span><small class="muted">${esc(typeLabel(e.type))}</small></button></li>`).join('')}</ul>`
          : `<p class="muted">${th('wiki.search.none', { q })}</p>`;
    };
    const load = debounce(async () => {
      if (q.length < 2) { items = []; draw(); return; }
      try {
        const r = await ctx.api.get(ctx.path(`/search?q=${encodeURIComponent(q)}&srd=0&limit=20`));
        items = (r.entries || []).filter((e) => !exclude.includes(e.id));
      } catch (e) { items = []; }
      draw();
    }, 220);
    draw();
    const input = s.el.querySelector('#wk-pick-q');
    input.addEventListener('input', () => { q = input.value.trim(); load(); });
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); load.flush(); if (items[0]) s.close(items[0]); } });
    box.addEventListener('click', (ev) => { const b = ev.target.closest('[data-i]'); if (b) s.close(items[Number(b.dataset.i)]); });
  });
}

// ------------------------------------------------------------ « Ce que je sais en privé »
/**
 * Encart des notes privées rattachées à une fiche : fourni par l'équipe « espace » (privateNotesPanel de _espace.js :
 * notes filles privées de l'utilisateur, ajout rapide, corbeille). Rien pour un invité.
 */
export function privatePanel(ctx, entry) {
  if (!canCreate(ctx)) return '';
  return `<div class="wk-privbox" data-key="priv">${privateNotesPanel(ctx, entry.id)}</div>`;
}

// ------------------------------------------------------------ actions communes (à étaler dans les actions de chaque vue)
export const SHARED_ACTIONS = {
  'wk-retry': (el, ctx) => { const k = el.dataset.k; if (k) ctx.store.invalidate(k); },
  'wk-vote': (el, ctx) => doVote(el, ctx),
  'wk-vis': async (el, ctx) => {
    const id = el.dataset.id;
    const e = ctx.store.get(ctx.path(`/entries/${id}`)) || (await ctx.api.get(ctx.path(`/entries/${id}`)));
    await changeVisibility(ctx, e);
  },
  'wk-child-del': async (el, ctx) => {
    const id = el.dataset.id;
    if (!(await ctx.confirm(t('wiki.priv.deleteQ'), { danger: true, ok: t('wiki.delete') }))) return;
    await ctx.api.del(ctx.path(`/entries/${id}`), { queue: false });
    afterWrite(ctx);
    // 3.0 (UX6) : pile commune, rétablissable
    ctx.pushUndo(t('wiki.trashed'), async () => { await ctx.api.post(ctx.path(`/entries/${id}/restore`), {}, { queue: false }); afterWrite(ctx); },
      { redo: async () => { await ctx.api.del(ctx.path(`/entries/${id}`), { queue: false }); afterWrite(ctx); } });
    ctx.toast(t('wiki.trashed'));
  },
};

/** Date courte et relative « 12 oct. (il y a 3 j) ». */
export const when = (iso) => (iso ? `${fmtDate(iso, 'medium')}` : '');

/* 4.0 (table-joueurs) : jouer avec le Grimoire même quand le MJ ne s'en sert pas — interface.
   - hall : « Créer une campagne entre joueurs » (même droit et mêmes quotas que « Créer ma campagne ») ;
   - Réglages → Campagne : tenue par les joueurs (organisateurs, MJ hors Grimoire, passer à un MJ) ou, pour un MJ,
     passer la campagne aux joueurs ;
   - couverture : « Tenue par les joueurs · MJ : X (hors Grimoire) » ;
   - personnages hors Grimoire (fiche légère tenue par la table) : ajout et modification depuis le module « Groupe » ;
   - 4.3 (table-joueurs-complete) : « Mener la table » (views/mener.js) pour les organisateurs, depuis Réglages →
     Campagne et la session du jour.
   Le serveur décide de chaque geste (shared/tenue.js, perms.peutCommeMj) : `commeMj` n'en est que le reflet. */
import { registerGlobalActions } from '../core/actions.js';
import { t, th, getLang as lang } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc } from '../core/util.js';
import { toast, confirm, form } from '../core/dom.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { go, href } from '../core/router.js';
import { app } from '../core/app.js';
import { gestePermis, MJ_HORS_MAX } from '../../../shared/tenue.js';
const RIGHTS = '/api/me/campaign-rights'; // comme views/_campagnes.js

const VIDE = Object.freeze({ joueurs: false, organise: false, organisateurs: [], mjHors: null });
/** Tenue de la campagne ouverte (GET /campaigns/:cid → tenue). */
export const tenueOf = (ctx) => ctx?.campaign?.tenue || VIDE;
export const modeJoueurs = (ctx) => !!tenueOf(ctx).joueurs;
export const organise = (ctx) => !!tenueOf(ctx).organise;
/** Reflet de perms.peutCommeMj : ce geste d'habitude réservé au MJ est-il ouvert à ce membre ? */
export function commeMj(ctx, geste) {
  const tn = tenueOf(ctx);
  const settings = tn.joueurs ? { tenue: 'joueurs', organisateurs: tn.organise ? [ctx.me?.id] : [] } : {};
  return gestePermis({ role: ctx.role, isGm: ctx.role === 'gm' }, settings, ctx.me?.id, geste);
}
/**
 * revue-ecrans : en campagne entre joueurs, ce qui est « réservé au MJ » n'est lu par personne (le MJ joue hors du
 * Grimoire) : les choix de visibilité d'un nouvel élément perdent « MJ ». Les options sont des valeurs ('gm') ou des
 * paires ([valeur, libellé]) ; `garder` laisse la valeur déjà choisie d'un élément existant.
 */
export function sansMj(ctx, options, garder = null) {
  if (!modeJoueurs(ctx)) return options;
  return options.filter((o) => { const v = Array.isArray(o) ? o[0] : o; return v !== 'gm' || garder === 'gm'; });
}
/** Visibilité par défaut d'un nouvel élément : « MJ » devient « Privé » en campagne entre joueurs. */
export const visPermise = (ctx, v) => (v === 'gm' && modeJoueurs(ctx) ? 'private' : v);
/** Réglages → Campagne et Modules : le MJ, ou l'organisateur d'une campagne entre joueurs. */
export const peutOrganiser = (ctx) => !!ctx.cid && (ctx.role === 'gm' || (ctx.role === 'player' && organise(ctx)));

const cpath = (cid, p = '') => `/api/campaigns/${cid}${p}`;
const ctxNow = () => app.ctx();
/** Recharge la campagne ouverte et la liste du hall après un changement de tenue. */
function relire(cid, res) {
  if (res) store.set(cpath(cid), res);
  store.invalidate(cpath(cid), { exact: true });
  store.invalidate(cpath(cid, '/members'), { exact: true });
  store.invalidate('/api/campaigns', { exact: true });
}

// ------------------------------------------------------------ hall

/** Bouton du hall, à côté de « Créer ma campagne » : même droit (administrateur ou droit de créer avec de la place). */
export function entreJoueursButton(ctx, cls = 'btn ghost onbg') {
  if (!ctx.me) return '';
  if (!ctx.me.isAdmin) {
    const r = ctx.use(RIGHTS, { ttl: 60000 }).data;
    if (!r || !r.can) return '';
  }
  return `<button type="button" class="${cls}" data-a="tj-create" data-key="tj-create">${icon('users')}<span>${th('tj.create.btn')}</span></button>`;
}

// ------------------------------------------------------------ couverture et journal

/** « Tenue par les joueurs · MJ : X (hors Grimoire) », ou « MJ : X (hors Grimoire) » seul ; '' en mode normal sans nom. */
export function tenueLigne(ctx) {
  const tn = tenueOf(ctx);
  const mj = tn.mjHors ? t('tj.mjHors.line', { name: tn.mjHors }) : '';
  if (!tn.joueurs && !mj) return '';
  return [tn.joueurs ? t('tj.cover.players') : '', mj].filter(Boolean).join(' · ');
}

/** 4.3 (table-joueurs-complete) : lien « Mener la table » (#/c/<cid>/mener), pour un organisateur d'une campagne entre joueurs. */
export function menerBouton(ctx, cls = 'btn') {
  if (ctx.role === 'gm' || !modeJoueurs(ctx) || !commeMj(ctx, 'ecran')) return '';
  return `<a class="${cls}" data-key="tjc-mener" href="${esc(href({ cid: ctx.cid, view: 'mener' }))}">${icon('mjScreen')}<span>${th('tjc.btn')}</span></a>`;
}

// ------------------------------------------------------------ Réglages → Campagne

/** Bloc en tête de Réglages → Campagne : tenue, organisateurs, MJ hors Grimoire, bascule. */
export function tenueSection(ctx) {
  const tn = tenueOf(ctx);
  const mq = ctx.use(ctx.path('/members'));
  const members = mq.data?.items || [];
  const nom = (id) => members.find((m) => m.id === id)?.displayName || '?';
  if (!tn.joueurs) {
    if (ctx.role !== 'gm') return '';
    return `<div class="sub" data-key="tj-tojoueurs"><h3>${icon('users')} ${th('tj.toPlayers.title')}</h3><p class="hint">${th('tj.toPlayers.hint')}</p>
      <div class="row"><button type="button" class="btn" data-a="tj-to-players">${icon('users')}<span>${th('tj.toPlayers.btn')}</span></button></div></div>`;
  }
  const players = members.filter((m) => m.role === 'player');
  const orgs = (tn.organisateurs || []);
  const orgList = `<ul class="list tj-orgs" data-key="tj-orgs">${players.map((m) => {
    const on = orgs.includes(m.id);
    return `<li data-key="tjo-${esc(m.id)}"><span class="grow"><span class="t">${esc(m.displayName)}</span>${on ? ` <span class="pill">${th('tj.orga.pill')}</span>` : ''}</span>
      ${on ? (orgs.length > 1 ? `<button type="button" class="btn sm ghost" data-a="tj-orga" data-uid="${esc(m.id)}" data-on="0">${th('tj.orga.remove')}</button>` : '')
    : `<button type="button" class="btn sm ghost" data-a="tj-orga" data-uid="${esc(m.id)}" data-on="1">${icon('plus')}<span>${th('tj.orga.add')}</span></button>`}</li>`;
  }).join('')}</ul>`;
  const mjForm = `<form class="form" data-form="tj-mjhors" data-key="tj-f-mj" novalidate>
      <div class="field full"><label for="tj-mjhors">${th('tj.mjHors.label')}</label><input id="tj-mjhors" name="mjHors" maxlength="${MJ_HORS_MAX}" value="${esc(tn.mjHors || '')}" placeholder="${th('tj.mjHors.ph')}" aria-describedby="tj-mjhors-h"><div class="hint" id="tj-mjhors-h">${th('tj.mjHors.hint')}</div></div>
      <div class="row full"><button type="submit" class="btn">${icon('check')}<span>${th('ui.save')}</span></button></div></form>`;
  return `<div class="banner tj-mode" data-key="tj-mode" role="status">${icon('users')}<div class="grow"><b>${th('tj.mode.title')}</b><p class="small">${th('tj.mode.body')}</p>
      <p class="small">${th('tj.orga.who', { names: orgs.map(nom).join(', ') })}</p></div></div>
    ${tn.organise ? `<div class="sub" data-key="tj-k-mener"><h3>${icon('mjScreen')} ${th('tjc.title')}</h3><p class="hint">${th('tjc.btnHint')}</p><div class="row">${menerBouton(ctx)}</div></div>` : ''}
    <div class="sub" data-key="tj-k-mj"><h3>${th('tj.mjHors.title')}</h3>${mjForm}</div>
    <div class="sub" data-key="tj-k-orga"><h3>${th('tj.orga.title')}</h3><p class="hint">${th('tj.orga.hint')}</p>${mq.loading ? '' : orgList}</div>
    <div class="sub" data-key="tj-k-normal"><h3>${icon('castle')} ${th('tj.toNormal.title')}</h3><p class="hint">${th('tj.toNormal.hint')}</p>
      <div class="row"><button type="button" class="btn" data-a="tj-to-normal">${icon('castle')}<span>${th('tj.toNormal.btn')}</span></button></div></div>`;
}

// ------------------------------------------------------------ personnages hors Grimoire

/** Peut-on ajouter un personnage hors Grimoire (joueur ou MJ, jamais un invité ni l'écran de table) ? */
export const peutAjouterHors = (ctx) => !!ctx.cid && (ctx.role === 'player' || ctx.role === 'gm');
/** Ligne « joué par X, hors Grimoire » d'un personnage de la table. */
export function horsSous(c) {
  if (!c?.hors) return '';
  return c.hors.joueur ? t('tj.hors.by', { name: c.hors.joueur }) : t('tj.hors.pill');
}
export function horsBouton(ctx) {
  if (!peutAjouterHors(ctx)) return '';
  return `<button type="button" class="btn sm ghost" data-a="tj-hors-add" data-key="tj-hors-add">${icon('plus')}<span>${th('tj.hors.add')}</span></button>`;
}
/** Campagne entre joueurs : « Déclarer l'XP du groupe » (même fenêtre que celle du MJ, views/_mj-pj.js). */
export function xpBouton(ctx) {
  if (ctx.role === 'gm' || !modeJoueurs(ctx) || !commeMj(ctx, 'xp')) return '';
  return `<button type="button" class="btn sm ghost" data-a="mh-xp-award" data-key="tj-xp">${icon('star')}<span>${th('tj.xp.declare')}</span></button>`;
}
export function horsEditBouton(ctx, c) {
  if (!c?.hors || !c.canEdit) return '';
  return `<button type="button" class="iconbtn sm" data-a="tj-hors-edit" data-id="${esc(c.id)}" aria-label="${th('tj.hors.editOf', { name: c.name })}" title="${th('tj.hors.editOf', { name: c.name })}">${icon('edit')}</button>`;
}
/**
 * Carte « Personnages hors Grimoire » du hub Compagnie (#/c/<cid>/compagnie) : la liste de la table, l'ajout, la
 * modification ; dans une campagne entre joueurs, « Déclarer l'XP du groupe ». Rien pour un invité.
 */
export function horsCarte(ctx) {
  if (!peutAjouterHors(ctx)) return '';
  const q = ctx.use(ctx.path('/characters'));
  const hors = (q.data?.items || []).filter((c) => c.hors && c.status === 'active');
  const line = (c) => [c.hors.joueur ? t('tj.hors.by', { name: c.hors.joueur }) : t('tj.hors.pill'), [c.species, classeTexte(c), c.level ? t('tj.hors.levelN', { n: c.level }) : ''].filter(Boolean).join(' · ')].filter(Boolean).join(' — ');
  const rows = hors.length ? `<ul class="list tj-hors" data-key="tj-hors">${hors.map((c) => `<li data-key="tjh-${esc(c.id)}"><span class="grow"><span class="t">${esc(c.name)}</span><br><span class="s">${esc(line(c))}</span>${c.hors.modifiePar ? `<br><span class="s">${th('tj.hors.lastBy', { name: c.hors.modifiePar })}</span>` : ''}</span>${horsEditBouton(ctx, c)}</li>`).join('')}</ul>`
    : `<p class="muted small">${th('tj.hors.none')}</p>`;
  return `<section class="card tj-carte" data-key="tj-carte" aria-labelledby="tj-carte-h"><h2 id="tj-carte-h">${icon('users')} ${th('tj.hors.title')}</h2>
    <p class="hint">${th('tj.hors.intro')}</p>${q.loading ? '' : rows}<div class="row wrap">${horsBouton(ctx)}${xpBouton(ctx)}</div></section>`;
}
const classeTexte = (c) => c?.hors?.classe || (c?.classes || []).map((x) => x.name || x.id).join(' / ') || '';
function horsChamps(c = null) {
  return [
    { id: 'name', label: t('tj.hors.name'), required: true, maxlength: 80, autofocus: true, value: c?.name || '' },
    { id: 'joueur', label: t('tj.hors.player'), maxlength: 80, value: c?.hors?.joueur || '', hint: t('tj.hors.playerHint') },
    { id: 'species', label: t('tj.hors.species'), maxlength: 60, value: c?.species || '' },
    { id: 'classe', label: t('tj.hors.class'), maxlength: 60, value: classeTexte(c) },
    { id: 'level', label: t('tj.hors.level'), type: 'number', min: 1, max: 20, value: c?.level || 1 },
    { id: 'hpMax', label: t('tj.hors.hpMax'), type: 'number', min: 1, max: 999, value: c?.sheet?.hp?.max || '' },
    { id: 'notes', label: t('tj.hors.notes'), type: 'textarea', maxlength: 5000, value: c?.hors?.notes || '', full: true },
  ];
}
const corps = (v) => ({ name: String(v.name || '').trim(), joueur: String(v.joueur || '').trim(), species: String(v.species || '').trim(), classe: String(v.classe || '').trim(),
  level: Math.min(20, Math.max(1, Number(v.level) || 1)), ...(Number(v.hpMax) > 0 ? { hpMax: Math.min(999, Number(v.hpMax)) } : {}), notes: String(v.notes || '') });

registerGlobalActions({
  'tj-create': async () => {
    const v = await form({
      title: t('tj.create.title'),
      intro: `<p class="small">${th('tj.create.hint')}</p>`,
      fields: [
        { id: 'name', label: t('outils.camp.name'), required: true, maxlength: 120, autofocus: true, full: true },
        { id: 'mjHors', label: t('tj.mjHors.label'), maxlength: MJ_HORS_MAX, placeholder: t('tj.mjHors.ph'), hint: t('tj.mjHors.hint'), full: true },
        { id: 'lang', label: t('outils.camp.lang'), type: 'seg', value: lang(), options: [['fr', t('lang.fr')], ['en', t('lang.en')]] },
      ],
      ok: t('tj.create.ok'),
    });
    if (!v) return;
    try {
      const c = await api.post('/api/campaigns/entre-joueurs', { name: v.name, mjHors: v.mjHors || '', settings: { lang: v.lang === 'en' ? 'en' : 'fr' } }, { queue: false });
      toast(t('tj.create.done', { name: c.name }), { type: 'ok' });
      store.invalidate('/api/campaigns', { exact: true });
      store.invalidate(RIGHTS, { exact: true });
      go(href({ cid: c.id, view: 'settings', id: 'campagne' }));
    } catch (e) { toast(e.message, { type: 'error' }); }
  },
  'tj-orga': async (el) => {
    const ctx = ctxNow();
    const on = el.dataset.on === '1';
    const res = await api.patch(cpath(ctx.cid, '/organisateurs'), on ? { ajouter: el.dataset.uid } : { retirer: el.dataset.uid }, { queue: false });
    relire(ctx.cid, res);
    toast(t(on ? 'tj.orga.added' : 'tj.orga.removed'), { type: 'ok' });
  },
  'tj-to-normal': async () => {
    const ctx = ctxNow();
    const members = (store.get(cpath(ctx.cid, '/members'))?.items || []).filter((m) => m.role === 'player');
    if (!members.length) { toast(t('tj.toNormal.none'), { type: 'warn' }); return; }
    const v = await form({
      title: t('tj.toNormal.title'),
      intro: `<p class="small">${th('tj.toNormal.formHint')}</p>`,
      fields: [{ id: 'mjId', label: t('tj.toNormal.who'), type: 'select', value: members[0].id, options: members.map((m) => [m.id, m.displayName]) }],
      ok: t('tj.toNormal.btn'),
    });
    if (!v) return;
    const target = members.find((m) => m.id === v.mjId);
    if (!target || !(await confirm(t('tj.toNormal.q', { name: target.displayName }), { title: t('tj.toNormal.title'), ok: t('tj.toNormal.btn') }))) return;
    const res = await api.post(cpath(ctx.cid, '/tenue'), { vers: 'normal', mjId: target.id }, { queue: false });
    relire(ctx.cid, res);
    toast(t('tj.toNormal.done', { name: target.displayName }), { type: 'ok' });
  },
  'tj-to-players': async () => {
    const ctx = ctxNow();
    const players = (store.get(cpath(ctx.cid, '/members'))?.items || []).filter((m) => m.role === 'player');
    const v = await form({
      title: t('tj.toPlayers.title'),
      intro: `<p class="small">${th('tj.toPlayers.formHint')}</p>`,
      fields: [
        { id: 'orga', label: t('tj.toPlayers.orga'), type: 'select', value: players[0]?.id || '', options: [...players.map((m) => [m.id, m.displayName]), ['', t('tj.toPlayers.me')]] },
        { id: 'mjHors', label: t('tj.mjHors.label'), maxlength: MJ_HORS_MAX, placeholder: t('tj.mjHors.ph'), value: ctx.me?.displayName || '' },
      ],
      ok: t('tj.toPlayers.btn'),
    });
    if (!v) return;
    if (!(await confirm(t('tj.toPlayers.q'), { title: t('tj.toPlayers.title'), ok: t('tj.toPlayers.btn'), danger: true }))) return;
    const res = await api.post(cpath(ctx.cid, '/tenue'), { vers: 'joueurs', ...(v.orga ? { organisateurId: v.orga } : {}), mjHors: v.mjHors || '' }, { queue: false });
    relire(ctx.cid, res);
    toast(t('tj.toPlayers.done'), { type: 'ok' });
    go(href({ cid: ctx.cid, view: 'dashboard' }));
  },
  'tj-hors-add': async () => {
    const ctx = ctxNow();
    const v = await form({ title: t('tj.hors.addTitle'), intro: `<p class="small">${th('tj.hors.intro')}</p>`, fields: horsChamps(), ok: t('tj.hors.addOk') });
    if (!v) return;
    const c = await api.post(cpath(ctx.cid, '/hors-grimoire'), corps(v), { queue: false });
    store.invalidate(cpath(ctx.cid, '/characters'));
    toast(t('tj.hors.added', { name: c.name }), { type: 'ok' });
  },
  'tj-hors-edit': async (el) => {
    const ctx = ctxNow();
    const list = store.get(cpath(ctx.cid, '/characters'))?.items || [];
    const c = list.find((x) => x.id === el.dataset.id);
    if (!c) return;
    const by = c.hors?.modifiePar ? `<p class="small muted">${th('tj.hors.lastBy', { name: c.hors.modifiePar })}</p>` : '';
    const v = await form({ title: t('tj.hors.editOf', { name: c.name }), intro: `<p class="small">${th('tj.hors.intro')}</p>${by}`, fields: horsChamps(c), ok: t('ui.save') });
    if (!v) return;
    await api.patch(cpath(ctx.cid, `/hors-grimoire/${c.id}`), corps(v), { queue: false });
    store.invalidate(cpath(ctx.cid, '/characters'));
    toast(t('ui.saved'), { type: 'ok' });
  },
});

/** Formulaire du MJ hors Grimoire (Réglages → Campagne) : réglage `mjHors`, par l'organisateur (repris par settings.js). */
export const tenueForms = {
  async 'tj-mjhors'(f, ctx, v) {
    const res = await ctx.api.patch(ctx.path(''), { settings: { mjHors: String(v.mjHors || '').trim() } }, { queue: false });
    ctx.store.set(ctx.path(''), { ...(ctx.campaign || {}), ...res });
    ctx.store.invalidate('/api/campaigns', { exact: true });
    ctx.toast(ctx.t('ui.saved'), { type: 'ok' });
  },
};

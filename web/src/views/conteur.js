/* Télécommande du conteur (après la 4.3.1) : #/conteur/<jeton>, ouverte SANS compte sur le téléphone du MJ qui reste hors
   de l'appli, dans une campagne tenue par les joueurs. Le lien vient d'un organisateur (« Mener la table »,
   views/_telecommande.js), souvent par le QR code de l'écran de table.
   - À la première ouverture, le téléphone se lie à la télécommande (POST /api/conteur/:jeton/lier) et garde son secret
     d'appareil (stockage local) ; un autre appareil reçoit « déjà tenue » (409). Chaque requête envoie ce secret.
   - L'état (POST …/etat) est relu toutes les 8 s tant que l'écran est visible (pas de flux temps réel sans compte) et
     après chaque geste (POST …/geste renvoie le nouvel état).
   - Quatre gestes, comme la maquette : demander un jet (DD connu de toute la table), montrer sur la télé une fiche
     publiée au groupe (ou la retirer), ambiance de la table (ou silence), écran noir. Le jet en cours montre le compte
     des réussites (des nombres, jamais un nom) et se clôt d'un geste.
   - Journal du soir, « Rendre la télécommande » (elle s'éteint), écrans « éteinte » et « déjà tenue ».
   Le serveur (services/telecommande.js) borne tout : rien d'autre que ce que la table a préparé ou publié. */
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { t } from '../core/i18n.js';
import { QUICK_CHECKS, checkValue, checkOptions } from './_jets-logic.js';
import { filtrerMontrables, corpsJet, compteJet, journalHtml } from './_telecommande-logic.js';
import './_telecommande-icones.js';

const O = { queue: false, noAuthRedirect: true };
const enc = encodeURIComponent;
const cle = (token) => `conteur:${token}`;
const POLL_MS = 8000;

// ------------------------------------------------------------ secret de l'appareil (une télécommande à la fois)
const LS = 'gdg.conteur';
let memoire = null; // repli si le stockage local est interdit (navigation privée stricte)
function lireSecret(token) {
  let x = memoire;
  try { x = JSON.parse(localStorage.getItem(LS) || 'null') || memoire; } catch (e) { x = memoire; }
  return x && x.t === token && typeof x.a === 'string' ? x.a : '';
}
function garderSecret(token, a) {
  memoire = { t: token, a };
  try { localStorage.setItem(LS, JSON.stringify(memoire)); } catch (e) { /* stockage interdit : gardé en mémoire */ }
}
function oublierSecret() {
  memoire = null;
  try { localStorage.removeItem(LS); } catch (e) { /* */ }
}

/** Lecture de l'état : liaison à la première ouverture, puis état avec le secret de l'appareil. */
async function charger(token) {
  let a = lireSecret(token);
  if (!a) {
    const r = await api.post(`/api/conteur/${enc(token)}/lier`, {}, O);
    a = String(r?.appareil || '');
    garderSecret(token, a);
  }
  return api.post(`/api/conteur/${enc(token)}/etat`, { appareil: a }, O);
}

// ------------------------------------------------------------ relecture toutes les 8 s (écran visible)
let pollToken = '';
let pollTimer = null;
const onVisible = () => { if (pollToken && document.visibilityState === 'visible') store.invalidate(cle(pollToken), { exact: true }); };
function armer(token) {
  if (pollToken === token && pollTimer) return;
  desarmer();
  pollToken = token;
  pollTimer = setInterval(() => { if (document.visibilityState === 'visible') store.invalidate(cle(token), { exact: true }); }, POLL_MS);
  document.addEventListener('visibilitychange', onVisible);
}
function desarmer() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
  pollToken = '';
  document.removeEventListener('visibilitychange', onVisible);
}

/** Envoie un geste ; l'état renvoyé remplace celui en cache. Télécommande éteinte ou prise : l'écran le dit. */
async function geste(ctx, body) {
  const token = ctx.route.id || '';
  if (ctx.ui.busy) return null;
  ctx.set({ busy: true });
  try {
    const r = await api.post(`/api/conteur/${enc(token)}/geste`, { appareil: lireSecret(token), ...body }, O);
    store.set(cle(token), r);
    return r;
  } catch (e) {
    if (e?.status === 404 || e?.status === 409) store.invalidate(cle(token), { exact: true });
    throw e;
  } finally { ctx.set({ busy: false }); }
}

// ------------------------------------------------------------ écrans
const coquille = (ctx, inner, key) => `<div class="tlc-r" data-key="${key}">${inner}</div>`;

function finHtml(ctx, titre, texte, icone, retry = false) {
  const { th, icon } = ctx;
  return coquille(ctx, `<div class="card empty tlc-rfin"><p class="tlc-rfin-ic">${icon(icone)}</p><h1>${titre}</h1><p class="muted">${texte}</p>
    ${retry ? `<button type="button" class="btn primary" data-a="cr-retry">${icon('refresh')}<span>${th('tlc.r.retry')}</span></button>` : ''}</div>`, 'cr-fin');
}

/** En-tête : la télécommande, la campagne, « Rendre ». */
function enTete(ctx, v) {
  const { th, icon, esc } = ctx;
  return `<header class="tlc-rh"><span class="tlc-rlogo" aria-hidden="true">${icon('tlcRemote')}</span><div class="grow"><h1 tabindex="-1">${th('tlc.r.title')}</h1><p>${esc(v.campagne?.nom || '')}</p></div>
    <button type="button" class="iconbtn tlc-rpower" data-a="cr-rendre" aria-label="${th('tlc.r.rendre')}" title="${th('tlc.r.rendre')}">${icon('tlcPower')}</button></header>
    <p class="tlc-rsoir">${icon('night')}<span><b>${th('tlc.r.soir')}</b><br>${th('tlc.r.soirHint', { t: ctx.fmtDate(v.expiresAt, 'time') })}
      ${v.session ? `<br><span class="small">${th('tlc.r.session', { title: v.session.title })}</span>` : `<br><span class="small muted">${th('tlc.r.noSession')}</span>`}</span></p>`;
}

/** Ce qui est sur la télé. */
function teleHtml(ctx, v) {
  const { th, icon, esc } = ctx;
  if (!v.tele) return `<section class="tlc-rtele tlc-rtele-vide" aria-label="${th('tlc.r.tele')}" data-key="cr-tele">${icon('tlcTv')}<span class="muted">${th('tlc.r.teleRien')}</span></section>`;
  return `<section class="tlc-rtele" aria-label="${th('tlc.r.tele')}" data-key="cr-tele">${icon('tlcTv')}<span class="grow"><b>${esc(v.tele.title)}</b><br><span class="small"><span class="tlc-rlive">${th('tlc.r.tele')}</span> ${th('tlc.r.teleDepuis', { t: ctx.fmtDate(v.tele.at, 'time') })}</span></span>
    <button type="button" class="btn sm" data-a="cr-retirer">${icon('eyeoff')}<span>${th('tlc.r.retirer')}</span></button></section>`;
}

/** Jet annoncé en cours (ou tout juste clos) : son nom, son DD, le compte. */
function jetHtml(ctx, v) {
  const j = v.jet;
  if (!j || !j.check) return '';
  const { th, icon, esc } = ctx;
  const nom = j.term ? ctx.termText(j.term.en || '', j.term.fr || '') : '';
  const c = compteJet(j);
  return `<section class="tlc-rjet${j.open ? '' : ' tlc-rjet-clos'}" aria-labelledby="cr-jet-h" data-key="cr-jet-${esc(j.id)}"><h2 id="cr-jet-h">${icon('tlcD20')}<span>${th('tlc.r.jetEnCours')}</span></h2>
    <p class="tlc-rjet-nom"><b>${esc(nom)}</b>${j.dc != null ? ` <span class="pill">${th('tlc.r.dcPill', { n: j.dc })}</span>` : ''}</p>
    <p class="tlc-rjet-big" aria-live="polite">${th(c.key, c.p)}</p>
    ${j.open ? `<button type="button" class="btn block" data-a="cr-clore" data-id="${esc(j.id)}">${icon('check')}<span>${th('tlc.r.clore')}</span></button>` : `<p class="small muted">${th('tlc.r.clos')}</p>`}</section>`;
}

/** Les quatre gestes, en tuiles. */
function tuilesHtml(ctx, v) {
  const { th, icon } = ctx;
  const tuile = (key, ic, titre, sous, attrs, on = false) => `<button type="button" class="tlc-tuile${on ? ' on' : ''}" data-key="cr-t-${key}" ${attrs}><span class="tlc-tic">${icon(ic)}</span><b>${titre}</b><small>${sous}</small></button>`;
  const amb = v.ambiance;
  return `<div class="tlc-tuiles">
    ${tuile('jet', 'tlcD20', th('tlc.r.jet'), th('tlc.r.jetSub'), 'data-a="cr-panel" data-p="jet"')}
    ${tuile('doc', 'scroll', th('tlc.r.doc'), th('tlc.r.docSub', { n: (v.montrables || []).length }), 'data-a="cr-panel" data-p="doc"')}
    ${amb ? tuile('amb', 'volume', th('tlc.r.amb'), amb.current ? th('tlc.r.ambSub', { name: amb.current.title }) : th('tlc.r.ambNone'), 'data-a="cr-panel" data-p="amb"', !!amb.current) : ''}
    ${tuile('noir', 'night', th(v.noir ? 'tlc.r.noirOn' : 'tlc.r.noir'), th(v.noir ? 'tlc.r.noirOnSub' : 'tlc.r.noirSub'), `data-a="cr-noir" data-on="${v.noir ? '0' : '1'}" aria-pressed="${v.noir ? 'true' : 'false'}"`, !!v.noir)}
  </div>`;
}

/** Panneau « Demander un jet ». */
function panneauJet(ctx, v) {
  const { th, esc } = ctx;
  const ui = ctx.ui;
  const opts = checkOptions(ctx.lang === 'en' ? 'en' : 'fr');
  const cur = ui.check || checkValue(QUICK_CHECKS[0]);
  const opt = (x) => `<option value="${esc(x.value)}"${x.value === cur ? ' selected' : ''}>${esc(ctx.termText(x.en, x.fr))}</option>`;
  const quick = QUICK_CHECKS.map((c) => { const val = checkValue(c); const o = [...opts.skills, ...opts.saves].find((x) => x.value === val); return `<button type="button" class="chip${val === cur ? ' on' : ''}" data-a="cr-quick" data-v="${esc(val)}" aria-pressed="${val === cur}">${esc(o ? ctx.termText(o.en, o.fr) : val)}</button>`; }).join('');
  const cible = ui.cible || 'tous';
  const persos = (v.personnages || []).map((p) => `<option value="${esc(p.id)}"${p.id === cible ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
  const mode = ui.mode || 'normal';
  return `<form class="stack tlc-rform" data-form="cr-jet" novalidate data-key="cr-fjet">
    <div class="field"><label for="cr-check">${th('tlc.r.check')}</label><select id="cr-check" name="check" data-bind="check">
      <optgroup label="${th('tlc.r.g.skills')}">${opts.skills.map(opt).join('')}</optgroup>
      <optgroup label="${th('tlc.r.g.saves')}">${opts.saves.map(opt).join('')}</optgroup>
      <optgroup label="${th('tlc.r.g.checks')}">${opts.checks.map(opt).join('')}</optgroup></select></div>
    <div class="chips" role="group" aria-label="${th('tlc.r.quick')}">${quick}</div>
    <div class="field"><label for="cr-dc">${th('tlc.r.dc')}</label><input id="cr-dc" name="dc" type="number" inputmode="numeric" min="1" max="40" step="1" data-keep="1" autocomplete="off"></div>
    <div class="field"><label for="cr-cible">${th('tlc.r.who')}</label><select id="cr-cible" name="cible" data-bind="cible"><option value="tous"${cible === 'tous' ? ' selected' : ''}>${th('tlc.r.tous')}</option>${persos}</select></div>
    <div class="field"><span class="lbl" id="cr-mode-l">${th('tlc.r.mode')}</span><span class="seg" role="radiogroup" aria-labelledby="cr-mode-l">${['normal', 'adv', 'dis'].map((m) => `<label><input type="radio" name="mode" value="${m}" data-a="cr-mode"${m === mode ? ' checked' : ''}><span>${th('tlc.r.mode.' + m)}</span></label>`).join('')}</span></div>
    <div class="form-err" role="alert" data-key="cr-err">${esc(ui.error || '')}</div>
    <button type="submit" class="btn primary lg block"${ui.busy ? ' disabled aria-busy="true"' : ''}>${ctx.icon('megaphone')}<span>${th('tlc.r.send')}</span></button></form>`;
}

/** Panneau « Montrer une fiche ». */
function panneauDoc(ctx, v) {
  const { th, esc, icon } = ctx;
  const tous = v.montrables || [];
  if (!tous.length) return `<p class="muted" data-key="cr-docnone">${th('tlc.r.docNone')}</p>`;
  const items = filtrerMontrables(tous, ctx.ui.q || '');
  const list = items.length
    ? `<ul class="list tlc-rdocs">${items.map((x) => `<li data-key="cr-d-${esc(x.id)}"><button type="button" class="tlc-rdoc${v.tele?.id === x.id ? ' on' : ''}" data-a="cr-montrer" data-id="${esc(x.id)}"${v.tele?.id === x.id ? ' aria-current="true"' : ''}><span class="grow">${esc(x.title)}</span><span class="pill line">${th('tlc.r.type.' + (['npc', 'place', 'handout', 'map'].includes(x.type) ? x.type : 'handout'))}</span>${icon('right')}</button></li>`).join('')}</ul>`
    : `<p class="muted small">${th('tlc.r.docNoMatch')}</p>`;
  return `<div class="field"><label for="cr-q">${th('tlc.r.search')}</label><input id="cr-q" type="search" data-bind="q" data-keep="1" autocomplete="off" enterkeyhint="search"></div>${list}`;
}

/** Panneau « Ambiance ». */
function panneauAmb(ctx, v) {
  const { th, esc, icon } = ctx;
  if (!v.ambiance) return `<p class="muted">${th('tlc.r.ambOff')}</p>`;
  const cur = v.ambiance.current?.id || '';
  const list = (v.ambiances || []).length
    ? `<ul class="list tlc-rdocs">${v.ambiances.map((a) => `<li data-key="cr-a-${esc(a.id)}"><button type="button" class="tlc-rdoc${a.id === cur ? ' on' : ''}" data-a="cr-ambiance" data-id="${esc(a.id)}" aria-pressed="${a.id === cur}"><span class="grow">${esc(a.title)}</span>${icon(a.id === cur ? 'volume' : 'right')}</button></li>`).join('')}</ul>`
    : `<p class="muted small">${th('tlc.r.ambEmpty')}</p>`;
  return `<h3 class="tlc-rsub">${th('tlc.r.ambList')}</h3>${list}
    ${cur ? `<button type="button" class="btn block" data-a="cr-silence">${icon('x')}<span>${th('tlc.r.silence')}</span></button>` : ''}`;
}

function panneauHtml(ctx, v, p) {
  const { th, icon } = ctx;
  const titres = { jet: 'tlc.r.jet', doc: 'tlc.r.doc', amb: 'tlc.r.amb' };
  const corps = p === 'jet' ? panneauJet(ctx, v) : p === 'doc' ? panneauDoc(ctx, v) : panneauAmb(ctx, v);
  return `<section class="tlc-rpanel" aria-labelledby="cr-p-h" data-key="cr-p-${p}"><div class="row tlc-rph"><button type="button" class="btn ghost sm" data-a="cr-panel" data-p="">${icon('tlcBack')}<span>${th('tlc.r.back')}</span></button>
    <h2 id="cr-p-h" class="grow" tabindex="-1">${th(titres[p])}</h2></div>${corps}</section>`;
}

// écran public chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'conteur', scope: 'global', auth: false, layout: 'bare', title: 'tlc.r.pageTitle' };
export default {
  ...lazy,
  render(ctx) {
    const { th } = ctx;
    const token = String(ctx.route.id || '');
    if (ctx.ui.rendue) { desarmer(); return finHtml(ctx, th('tlc.r.rendue'), th('tlc.r.rendueHint'), 'tlcPower'); }
    const q = ctx.use(cle(token), { loader: () => charger(token), ttl: POLL_MS });
    if (q.loading && !q.data) return coquille(ctx, `<p class="tlc-rload" role="status">${th('tlc.r.opening')}</p>`, 'cr-load');
    if (q.error) {
      desarmer();
      if (q.error.status === 409) return finHtml(ctx, th('tlc.r.taken'), th('tlc.r.takenHint'), 'lock');
      if (q.error.status === 404) { oublierSecret(); return finHtml(ctx, th('tlc.r.off'), th('tlc.r.offHint'), 'tlcPower'); }
      return finHtml(ctx, th('tlc.r.off'), ctx.esc(q.error.message || ''), 'wifioff', true);
    }
    const v = q.data;
    if (!v) return coquille(ctx, `<p class="tlc-rload" role="status">${th('tlc.r.opening')}</p>`, 'cr-load');
    setTimeout(() => armer(token), 0);
    const p = ['jet', 'doc', 'amb'].includes(ctx.ui.panel) ? ctx.ui.panel : '';
    const milieu = p ? panneauHtml(ctx, v, p) : `${jetHtml(ctx, v)}${tuilesHtml(ctx, v)}`;
    return coquille(ctx, `${enTete(ctx, v)}${teleHtml(ctx, v)}${milieu}
      <section class="tlc-rjournal" aria-labelledby="cr-j-h" data-key="cr-journal"><h2 id="cr-j-h">${th('tlc.r.journal')}</h2>${journalHtml(ctx, (v.journal || []).slice(0, 8))}</section>
      <p class="tlc-rborne small">${ctx.icon('lock')}<span>${th('tlc.r.borne')}</span></p>`, 'cr');
  },
  onLeave() { desarmer(); },
  actions: {
    'cr-retry': (el, ctx) => store.invalidate(cle(ctx.route.id || ''), { exact: true }),
    'cr-panel': (el, ctx) => { ctx.set({ panel: el.dataset.p || '', error: '' }); setTimeout(() => document.querySelector('#cr-p-h, .tlc-rh h1')?.focus?.(), 0); },
    'cr-quick': (el, ctx) => ctx.set({ check: el.dataset.v || '' }),
    'cr-mode': (el, ctx) => { ctx.ui.mode = el.value; },
    'cr-noir': async (el, ctx) => { await geste(ctx, { action: 'noir', on: el.dataset.on === '1' }); },
    'cr-retirer': async (el, ctx) => { await geste(ctx, { action: 'retirer' }); },
    'cr-clore': async (el, ctx) => { await geste(ctx, { action: 'clore', id: el.dataset.id }); },
    'cr-montrer': async (el, ctx) => {
      const r = await geste(ctx, { action: 'montrer', entryId: el.dataset.id });
      if (r) { ctx.set({ panel: '', q: '' }); ctx.toast(t('tlc.r.shown', { title: r.tele?.title || '' }), { type: 'ok' }); }
    },
    'cr-ambiance': async (el, ctx) => { const r = await geste(ctx, { action: 'ambiance', ambianceId: el.dataset.id }); if (r) ctx.set({ panel: '' }); },
    'cr-silence': async (el, ctx) => { const r = await geste(ctx, { action: 'silence' }); if (r) ctx.set({ panel: '' }); },
    'cr-rendre': async (el, ctx) => {
      if (!(await ctx.confirm(t('tlc.r.rendreQ'), { danger: true, ok: t('tlc.r.rendreOk') }))) return;
      const token = ctx.route.id || '';
      await api.post(`/api/conteur/${enc(token)}/rendre`, { appareil: lireSecret(token) }, O);
      oublierSecret();
      desarmer();
      ctx.set({ rendue: true });
    },
  },
  forms: {
    'cr-jet': async (form, ctx, v) => {
      const b = corpsJet({ ...v, mode: ctx.ui.mode });
      if (b.erreur) { ctx.set({ error: t(b.erreur.key, b.erreur.p) }); return; }
      const r = await geste(ctx, b);
      if (!r) return;
      form.reset();
      ctx.set({ panel: '', error: '', cible: '', mode: '' });
      ctx.toast(t('tlc.r.sent', { check: r.jet?.term ? ctx.termText(r.jet.term.en || '', r.jet.term.fr || '') : '' }), { type: 'ok' });
    },
  },
};

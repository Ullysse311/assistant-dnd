/* 4.0.2 (chantier accueil-campagnes) : morceaux de l'accueil des campagnes (views/campaigns.js). Julien (13 déc.) : « la
   page d'accueil est particulièrement vide, habille-la un peu pour qu'elle soit plus sympa et accueillante ». L'identité
   d'une campagne passe par sa carte, ses portraits et son sceau, dans l'encre de l'apparence (styles/hall.css) :
   - couverture : l'image publiée choisie par la couverture de « Ce soir », sinon sa carte de région (ou du monde) dessinée
     comme la carte héroïque de « Ce soir » (même modèle vu des joueurs, même cadrage, moteur chargé à la demande), sinon
     son sceau (initiales ou armoiries de la guilde, cerclées de son nom) : jamais un aplat vide ;
   - ce qui donne envie d'entrer : mes personnages, les autres membres en pastilles, le genre de table, la session en
     cours, la prochaine session ou le sondage de dates, la dernière activité, la guilde ;
   - en-tête : salut selon l'heure, une ligne juste (session en cours, session aujourd'hui ou demain), la table de jeu
     vue de dessus (_hall-logic.js illustrationSvg) ;
   - état vide (aucune campagne) : le Grimoire en deux phrases et deux chemins, créer ou rejoindre avec une invitation.
   Tout ce qui est montré vient de GET /api/me/hall (services/hall.js), calculé avec les droits du compte. */
import { registerGlobalActions } from '../core/actions.js';
import { t, th, termText } from '../core/i18n.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { go, href } from '../core/router.js';
import { toast, form as formSheet } from '../core/dom.js';
import { app } from '../core/app.js';
import { portraitHtml } from '../core/portrait.js';
import { getClass } from '../../../shared/rules/classes.js';
import { teinteCampagne, initialesCampagne, ligneDuJour, moment } from '../../../shared/hall.js';
import { UNKNOWN } from '../../../shared/mapdata.js';
import { vocabWord } from '../../../shared/modules.js';
import { modeleJoueurs, cadrage, terreNonLevee } from './_soir-heros.js';
import { moteurCarte } from './_carte-moteur-pont.js';
import { encreActive } from './_carte-encre.js';
import { armsSvg } from './_mj-arms.js';
import { sceauSvg, legendeSceau, illustrationSvg, jetonInvitation } from './_hall-logic.js';

export const HALL = '/api/me/hall';

// ------------------------------------------------------------ en-tête

/**
 * Salut, ligne du jour et illustration. items : lignes de GET /me/hall complétées du nom de la campagne ; vide : le
 * compte n'a encore aucune campagne (la ligne l'accueille au lieu de lui demander quelle table il rejoint).
 */
export function enTeteHtml(ctx, name, items, { now = new Date(), vide = false } = {}) {
  const quand = moment(now.getHours());
  const l = ligneDuJour(items || []);
  const ligne = vide ? th('hl.line.new') : !l ? th(`hl.line.${quand}`)
    : l.cle === 'live' ? th('hl.line.live', { name: l.name })
      : th(`hl.line.${l.cle}${l.time ? 'At' : ''}`, { name: l.name, time: l.time || '' });
  return `<header class="auth-h hl-tete" data-key="auth-h"><div class="hl-tete-t"><h1>${ctx.esc(t(`hl.hello.${quand}`, { name }))}</h1><p class="hl-ligne">${ligne}</p></div>${illustrationSvg()}</header>`;
}

// ------------------------------------------------------------ sceau et couverture

/** Sceau d'une campagne : armoiries de la guilde (réglage du MJ) ou initiales, cerclées du nom et de la guilde. */
export function sceauHtml(ctx, c, { grand = false } = {}) {
  const guilde = vocabWord(c.settings, 'guild', ctx.lang) || '';
  const arms = c.settings?.arms ? armsSvg({ ...c.settings.arms, motto: '' }, { id: `hl-${c.id}` }) : '';
  return `<span class="hl-sceau${grand ? ' hl-sceau-grand' : ''}" aria-hidden="true">${sceauSvg({ id: `${c.id}${grand ? '-g' : ''}`, initiales: initialesCampagne(c.name), legende: legendeSceau(c.name, guilde), armes: arms })}</span>`;
}

const dessins = new Map(); // clé → SVG de la carte
const enCours = new Set();
/** SVG d'une carte (gardé) ; null tant que le moteur arrive ou que le dessin se calcule (l'écran se redessine ensuite). */
function dessin(cle, faire) {
  if (dessins.has(cle)) return dessins.get(cle);
  const M = moteurCarte();
  if (!M) return null;
  if (!enCours.has(cle)) {
    enCours.add(cle);
    setTimeout(() => {
      let svg = '';
      try { svg = faire(M); } catch (e) { console.error(e); svg = ''; }
      if (dessins.size > 8) dessins.delete(dessins.keys().next().value);
      dessins.set(cle, svg);
      enCours.delete(cle);
      app.render();
    }, 0);
  }
  return null;
}
const papier = (e) => (/^#[0-9a-f]{3,8}$/i.test(e?.papier?.fond || '') ? `;--couv-papier:${e.papier.fond}` : '');

/**
 * Carte publiée d'une campagne, dessinée comme la carte héroïque de « Ce soir » : { html, style, attente } ; null si
 * elle ne montre rien aux joueurs (le sceau prend alors la place). La carte est lue avec les droits du compte.
 */
function carteDessinee(ctx, cid, k) {
  const base = `/api/campaigns/${encodeURIComponent(cid)}/entries/${encodeURIComponent(k.id)}`;
  const q = ctx.use(base, { ttl: 60000 });
  if (q.loading && !q.data) return { html: '', style: '', attente: true };
  const m = q.data ? modeleJoueurs(q.data) : null;
  if (!m || !m.cells || ![...m.cells].some((ch, i) => ch !== UNKNOWN && (!m.fogOn || m.rev[i] === 'r'))) return null;
  const rq = ctx.use(`${base}/region`, { ttl: 30000 });
  if (rq.loading && !rq.data) return { html: '', style: '', attente: true };
  const c = cadrage(m, rq.data?.region || null);
  const e = encreActive();
  const svg = dessin(`hl|${cid}|${q.data.id}|${q.data.version}|${q.data.updatedAt}|${e.cle}|${ctx.lang}`,
    (M) => (terreNonLevee(m, e) || '') + M.mapSvg(m, { key: `hl-${cid}`, view: 'player', showGm: false, encre: e, lang: ctx.lang, t: ctx.t, echelle: false, cadre: false, fogTexte: false, cls: 'couv-svg' }));
  const ar = Math.round((m.width / (m.height || 1)) * 1000) / 1000;
  return { html: svg || '', style: `--ar:${ar};--n:${m.cols || 1};--vis:${c.vis};--px:${c.px};--py:${c.py}${papier(e)}`, attente: !svg };
}

/** Couverture d'une carte de campagne : { html, sceau } (sceau : le petit sceau posé au bord, '' s'il est déjà la couverture). */
function couvertureHtml(ctx, c, h) {
  const { esc } = ctx;
  const live = h?.enCours ? `<span class="hl-direct"><span class="hl-point" aria-hidden="true"></span>${th('hl.live')}</span>` : '';
  const img = h?.couverture?.image;
  if (img?.assetId) {
    const src = `/api/campaigns/${encodeURIComponent(c.id)}/assets/${encodeURIComponent(img.assetId)}`;
    return { html: `<span class="hl-couv hl-couv-image"><span class="couv-fond" aria-hidden="true"><img class="couv-img" src="${esc(src)}" alt="" decoding="async"></span>${live}</span>`, sceau: sceauHtml(ctx, c) };
  }
  const k = h?.couverture?.carte ? carteDessinee(ctx, c.id, h.couverture.carte) : null;
  if (k) {
    return { html: `<span class="hl-couv hl-couv-carte${k.attente ? ' hl-attente' : ''}" style="${esc(k.style)}"><span class="couv-fond" aria-hidden="true">${k.html}</span>${live}</span>`, sceau: sceauHtml(ctx, c) };
  }
  return { html: `<span class="hl-couv hl-couv-sceau">${sceauHtml(ctx, c, { grand: true })}${live}</span>`, sceau: '' };
}

// ------------------------------------------------------------ ce qui donne envie d'entrer

/** Classes et niveaux, dans les termes choisis par le joueur : « Rogue (Roublard) 4 ». */
export function classeNiveau(p) {
  const l = Array.isArray(p?.classes) ? p.classes.filter((x) => x && x.id) : [];
  const txt = l.map((x) => {
    const k = getClass(x.id);
    const nom = k ? termText(k.en, k.fr) : x.en || x.fr ? termText(x.en || x.fr, x.fr || x.en) : '';
    return [nom, x.level || ''].filter(Boolean).join(' ');
  }).filter(Boolean).join(' / ');
  return txt || (Number(p?.level) > 0 ? t('hl.perso.level', { n: p.level }) : '');
}

/** Mes personnages : le premier en entier (portrait, nom, classe et niveau), les autres comptés. */
function persosHtml(ctx, c, h) {
  const l = h?.persos || [];
  const { esc } = ctx;
  if (!l.length) return c.role === 'player' ? `<span class="hl-perso hl-perso-vide">${ctx.icon('user')}<span>${th('hl.perso.none')}</span></span>` : '';
  const p = l[0];
  const cl = classeNiveau(p);
  const autres = l.length > 1 ? `<span class="hl-perso-plus">${th('hl.perso.others', { n: l.length - 1 })}</span>` : '';
  return `<span class="hl-perso">${portraitHtml(p, { taille: 's', cid: c.id })}<span class="hl-perso-t"><b class="hl-m">${esc(p.name || '')}</b>${cl ? `<small class="num">${esc(cl)}</small>` : ''}${autres}</span></span>`;
}

/** Les autres membres en pastilles (portrait de leur personnage, sinon leurs initiales), et combien d'autres. */
function membresHtml(ctx, c, h) {
  const l = h?.membres || [];
  if (!l.length) return '';
  const total = Math.max(h.membresTotal || 0, l.length);
  const noms = l.map((m) => (m.role === 'gm' ? `${m.name} (${t('role.gm')})` : m.name)).join(', ');
  const plus = total - l.length;
  const label = plus > 0 ? t('hl.members.listMore', { names: noms, n: plus }) : t('hl.members.list', { names: noms });
  const pts = l.map((m) => {
    const qui = m.perso || { id: m.id, name: m.name, ownerId: m.id };
    return `<span class="hl-pastille${m.role === 'gm' ? ' hl-mj' : ''}">${portraitHtml(qui, { taille: 'xs', cadre: false, cid: c.id })}</span>`;
  }).join('');
  return `<span class="hl-membres" role="img" aria-label="${ctx.esc(label)}">${pts}${plus > 0 ? `<b class="hl-pastille-n num">+${plus}</b>` : ''}</span>`;
}

/** Session en cours, sinon prochaine session, sinon dates proposées ; '' sans rien de prévu. */
function quandHtml(ctx, h) {
  const { esc, icon } = ctx;
  if (h?.enCours) return `<span class="hl-quand hl-quand-live"><span class="hl-point" aria-hidden="true"></span><span class="hl-k">${th('couv.live')}</span><span class="hl-v hl-m">${esc(h.enCours.title || '')}</span></span>`;
  const p = h?.prochaine;
  if (p?.date) {
    const jour = ctx.fmtDate(`${p.date}T12:00:00`, { weekday: 'long', day: 'numeric', month: 'long' });
    const when = p.time ? t('couv.next.at', { date: jour, time: p.time }) : jour;
    return `<span class="hl-quand">${icon('calendar')}<span class="hl-k">${th('couv.next')}</span><time class="hl-v num" datetime="${esc(p.at || p.date)}">${esc(when)}</time></span>`;
  }
  const s = h?.sondage;
  if (s?.first) {
    const date = ctx.fmtDate(`${s.first}T12:00:00`, { day: 'numeric', month: 'long' });
    return `<span class="hl-quand">${icon('calendar')}<span class="hl-k">${th('hl.poll')}</span><span class="hl-v">${th('hl.poll.slots', { n: s.slots, date })}</span></span>`;
  }
  return '';
}

/** Genre de table : rôle du compte, table tenue par les joueurs (et « tu organises »), guilde. */
function faitsHtml(ctx, c) {
  const { esc } = ctx;
  const guilde = vocabWord(c.settings, 'guild', ctx.lang);
  const role = c.tenue?.joueurs ? (c.tenue.organise ? th('hl.organise') : th('role.' + c.role)) : th('role.' + c.role);
  const out = [`<span class="hl-role" data-role="${esc(c.role)}">${role}</span>`];
  if (c.tenue?.joueurs) out.push(`<span>${th('hl.tenue')}</span>`);
  if (guilde) out.push(`<span>${th('camp.guild', { name: guilde })}</span>`);
  out.push(`<span class="num">${th('camp.members', { n: c.members || 0 })}</span>`);
  return `<span class="hl-faits">${out.join('')}</span>`;
}

/**
 * Carte d'une campagne. c : ligne de GET /api/campaigns ; h : ligne de GET /me/hall (ou null : carte simple, rien
 * d'inventé). Garde la classe « ccard », data-key et data-vt (voyage vers la couverture de la campagne).
 */
export function carteHtml(ctx, c, h) {
  const { esc } = ctx;
  const off = !!c.archivedAt;
  const cv = off ? { html: `<span class="hl-couv hl-couv-sceau">${sceauHtml(ctx, c, { grand: true })}</span>`, sceau: '' } : couvertureHtml(ctx, c, h);
  const act = !off && h?.activite ? `<span class="hl-act">${th('hl.activity', { when: ctx.fmtRel(h.activite) })}</span>` : '';
  const pied = off ? '' : `${membresHtml(ctx, c, h)}${act}`;
  return `<a class="card ccard hl-carte${off ? ' cv-off' : ''}${cv.sceau ? '' : ' hl-sans-sceau'}" data-key="${esc(c.id)}" data-vt="camp-${esc(c.id)}" href="${esc(href({ cid: c.id }))}" style="--hl-teinte:var(--joueur-${teinteCampagne(c.id)})">
      ${cv.html}${cv.sceau}
      <span class="hl-corps"><b class="hl-nom hl-m">${esc(c.name)}</b>${faitsHtml(ctx, c)}${off ? `<span class="hl-faits"><span class="pill">${ctx.icon('lock')}${th('cv.list.archivedPill')}</span></span>` : `${persosHtml(ctx, c, h)}${quandHtml(ctx, h)}`}
      ${pied ? `<span class="hl-pied">${pied}</span>` : ''}</span></a>`;
}

/** Squelette d'une carte (même hauteur de couverture : rien ne saute quand les données arrivent). */
export const carteAttenteHtml = (k) => `<div class="card ccard hl-carte hl-squelette" data-key="hl-sq-${k}" aria-hidden="true"><span class="hl-couv"></span><span class="hl-corps"><span class="skel" style="width:55%"></span><span class="skel" style="width:35%"></span><span class="skel"></span></span></div>`;

// ------------------------------------------------------------ rejoindre avec une invitation, état vide

/** Champ « lien ou code d'invitation » et bouton Rejoindre (formulaire data-form="hl-join"). */
export function rejoindreForm(ctx, { id = 'hl-join-v' } = {}) {
  return `<form class="hl-join" data-form="hl-join" data-key="hl-join-f" novalidate><label for="${id}">${th('hl.join.label')}</label>
    <div class="hl-join-row"><input id="${id}" name="lien" type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" data-keep="1" placeholder="${ctx.esc(t('hl.join.ph'))}">
    <button type="submit" class="btn">${ctx.icon('link')}<span>${th('hl.join.btn')}</span></button></div></form>`;
}

/** Rejoint la campagne d'une invitation avec le compte connecté (le serveur vérifie tout : jeton, archive, déjà membre). */
export async function rejoindre(texte) {
  const jeton = jetonInvitation(texte);
  if (!jeton) { toast(t('hl.join.bad'), { type: 'error' }); return false; }
  try {
    const r = await api.post(`/api/invites/${encodeURIComponent(jeton)}/accept`, {}, { queue: false });
    store.invalidate('/api/campaigns', { exact: true });
    store.invalidate(HALL, { exact: true });
    toast(t('hl.join.done'), { type: 'ok' });
    if (r?.campaignId) go(href({ cid: r.campaignId }));
    return true;
  } catch (e) { toast(e.message, { type: 'error' }); return false; }
}

/** État vide : le Grimoire en deux phrases, puis deux chemins (mener une campagne, rejoindre une table). */
export function videHtml(ctx, creer) {
  return `<section class="hl-vide" data-key="hl-vide" aria-labelledby="hl-vide-t"><h2 id="hl-vide-t" class="sr">${th('hl.empty.title')}</h2><p class="hl-vide-q">${th('hl.empty.what')}</p>
    <div class="hl-chemins">
      <div class="card hl-chemin" data-key="hl-ch-creer"><h3>${ctx.icon('castle')}<span>${th('hl.empty.create.title')}</span></h3><p>${th(ctx.me?.isAdmin ? 'hl.empty.create.admin' : 'hl.empty.create.text')}</p>${creer ? `<div class="hl-boutons">${creer}</div>` : `<p class="small muted">${th('hl.empty.create.none')}</p>`}</div>
      <div class="card hl-chemin" data-key="hl-ch-rejoindre"><h3>${ctx.icon('link')}<span>${th('hl.empty.join.title')}</span></h3><p>${th('hl.empty.join.text')}</p>${rejoindreForm(ctx)}</div>
    </div></section>`;
}

registerGlobalActions({
  // « Rejoindre avec une invitation » (comptes qui ont déjà des campagnes) : le même champ, dans une feuille
  'hl-join-open': async () => {
    const v = await formSheet({
      title: t('hl.empty.join.title'),
      intro: `<p class="small">${th('hl.empty.join.text')}</p>`,
      fields: [{ id: 'lien', label: t('hl.join.label'), required: true, autofocus: true, autocomplete: 'off', placeholder: t('hl.join.ph'), full: true }],
      ok: t('hl.join.btn'),
    });
    if (v) await rejoindre(v.lien);
  },
});

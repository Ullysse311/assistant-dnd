/* Présence vivante (3.0, VP43) : barre des portraits en haut de l'écran pendant la session (bandeau de la coquille).
   Fichier « _ » : non enregistré comme vue. Le serveur décide de ce que chacun sait (views/_presence.js reçoit la
   présence déjà filtrée) ; ici on montre seulement :
   - les membres en ligne, à leur couleur (celle de leur jeton et de leur curseur), le portrait de leur personnage ;
   - un halo quand quelqu'un écrit (présence) ou vient de lancer les dés (jet reçu par le flux : un jet secret ne part
     qu'au MJ et au lanceur, donc personne d'autre n'a ce halo) ;
   - ce que chacun regarde, tel que la présence le donne (jamais l'écran précis d'un MJ chez un joueur) ;
   - un portrait touché ouvre une petite carte : son personnage, ce qu'il regarde, « Chuchoter » (JO4).
   Ni invité ni écran de table : ils ne reçoivent pas la présence. */
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { registerGlobalActions } from '../core/actions.js';
import { esc } from '../core/util.js';
import { t, th } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { usePresence, screenLabel } from './_presence.js';
import { pickLive } from './_soiree-logic.js';
import { barreModele, ouTexte, HALO_DES_MS } from './_presence-barre-logic.js';
import { portraitHtml } from '../core/portrait.js'; // 3.1 (VP3)

export const desKey = (cid) => `rt:des:${cid}`;
const LOCAL = (key) => ({ loader: async () => store.get(key) ?? null, ttl: Infinity });
let ouvert = null; // portrait dont la carte est ouverte

/** Barre des portraits (HTML), ou '' (invité, pas de session en cours, personne d'autre en ligne). */
export function presenceBarHtml(ctx) {
  if (!ctx.cid || !ctx.role || ctx.role === 'guest') return '';
  const session = pickLive(ctx.use(ctx.path('/sessions/live')).data?.items);
  if (!session) return '';
  const users = usePresence(ctx);
  if (!users.length) return '';
  const persos = ctx.use(ctx.path('/characters')).data?.items || [];
  const des = ctx.use(desKey(ctx.cid), LOCAL(desKey(ctx.cid))).data || {};
  const gens = barreModele({ users, persos, session, des: new Map(Object.entries(des)) });
  if (ouvert && !gens.some((p) => p.id === ouvert)) ouvert = null;
  const ou = (p) => { const o = ouTexte(p, screenLabel); return o ? t(o.cle, o.vars) : ''; };
  const items = gens.map((p) => {
    const where = ou(p);
    const etats = [p.mj ? t('pb.gm') : '', p.perso ? p.perso : '', p.ecrit ? t('pb.typing') : '', p.lance ? t('pb.rolling') : '', where].filter(Boolean).join(', ');
    // 3.1 (VP3) : le personnage à la table a son portrait (photo recadrée ou dessin) ; sans personnage, les initiales
    const po = p.persoId ? persos.find((c) => c && c.id === p.persoId) : null;
    const av = po ? portraitHtml(po, { taille: 's', cadre: false, cid: ctx.cid }) : p.portrait ? `<img src="${esc(ctx.path(`/assets/${encodeURIComponent(p.portrait)}`))}" alt="" loading="lazy" decoding="async">` : `<span aria-hidden="true">${esc(p.initiales)}</span>`;
    return `<li class="pb-p${p.ecrit ? ' typing' : ''}${p.lance ? ' rolling' : ''}${p.id === ouvert ? ' on' : ''}" data-key="pb-${esc(p.id)}" style="--pb-c:${esc(p.couleur)}">
      <button type="button" class="pb-face" data-a="pb-who" data-id="${esc(p.id)}" aria-expanded="${p.id === ouvert}" aria-controls="pb-card" aria-label="${esc(p.nom + (etats ? ` (${etats})` : ''))}" title="${esc(p.nom + (where ? ` · ${where}` : ''))}">
        <span class="pb-av">${av}</span>${p.mj ? `<span class="pb-gm" aria-hidden="true">${th('pb.gmShort')}</span>` : ''}${p.lance ? `<span class="pb-badge" aria-hidden="true">${icon('dice')}</span>` : p.ecrit ? `<span class="pb-badge pb-dots" aria-hidden="true"><i></i><i></i><i></i></span>` : ''}
      </button><span class="pb-name" aria-hidden="true">${esc(p.nom)}</span>${where ? `<span class="pb-where" aria-hidden="true">${esc(where)}</span>` : ''}</li>`;
  }).join('');
  const sel = gens.find((p) => p.id === ouvert);
  const card = sel ? `<div class="pb-card" id="pb-card" data-key="pb-card" role="group" aria-label="${esc(sel.nom)}" style="--pb-c:${esc(sel.couleur)}">
      <p><b>${esc(sel.nom)}</b>${sel.mj ? ` <small class="pill sm">${th('pb.gm')}</small>` : ''}${sel.perso ? ` · ${esc(sel.perso)}` : ''}</p>
      ${ou(sel) ? `<p class="small">${icon('eye')} ${esc(ou(sel))}</p>` : `<p class="small muted">${th('pb.nowhere')}</p>`}
      <div class="row"><button type="button" class="btn sm" data-a="ch-new" data-with="${esc(sel.id)}">${icon('chat')}<span>${th('pb.whisper')}</span></button>
      <button type="button" class="btn sm ghost" data-a="pb-who" data-id="${esc(sel.id)}">${th('pb.close')}</button></div></div>` : '';
  return `<section class="pb-bar" data-key="pb-bar" aria-label="${th('pb.title', { n: gens.length })}"><ul class="pb-list" data-key="pb-list">${items}</ul>${card}</section>`;
}

// Jets reçus par le flux (seulement ceux que ce compte peut lire) : halo « lance les dés » le temps de HALO_DES_MS.
const timers = new Map();
api.events.on((evt) => {
  if (!evt || evt.kind !== 'dice' || !evt.cid || evt.replay || typeof evt.seq !== 'number') return;
  const uid = evt.item?.userId;
  if (!uid) return;
  const key = desKey(evt.cid);
  store.set(key, { ...(store.get(key) || {}), [uid]: Date.now() });
  const tk = `${evt.cid}:${uid}`;
  clearTimeout(timers.get(tk));
  // le halo s'éteint seul : on redessine une fois son délai passé (le modèle compare à l'heure)
  timers.set(tk, setTimeout(() => { timers.delete(tk); const cur = store.get(key); if (cur) store.set(key, { ...cur }); }, HALO_DES_MS + 60));
});

registerGlobalActions({
  'pb-who': (el, ctx) => { const id = el.dataset.id; ouvert = ouvert === id ? null : id; ctx.set({}); },
});

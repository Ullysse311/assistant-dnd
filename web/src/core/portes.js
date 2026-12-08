/* Aux portes de la mort (3.1, VP24, chantier heros-prestige). Installé par le noyau de campagne (src/noyau.js), branché
   après chaque rendu (chaîné à app.onRendered, comme core/pouce.js). Sur la fiche d'un personnage dont on voit la fiche
   complète (views/fiche.js ne montre que les miens ; un partage « état » ou « nom », des PV cachés : pas de fiche, donc
   rien) :
   - à 0 PV, la fiche se désature (.hr-portes-dying sur l'écran) ; un battement de cœur visuel (un voile rouge au bord de
     l'écran, .hr-pouls) bat une courte salve à l'arrivée à 0 PV et à chaque jet contre la mort, plus vite à chaque
     échec ; la case qui vient de s'allumer brille ;
   - stabilisé : la couleur revient (transition douce, .hr-portes-stable), un souffle vert sur la carte des jets ;
   - mort : la fiche reste en gris (.hr-portes-dead) ; sa stèle gravée est au Panthéon (views/pantheon.js).
   La salve s'arrête seule (trois battements, WCAG 2.2.2) ; animations réduites : la désaturation seule, sans battement.
   Le marquage n'ajoute rien au HTML de la fiche (fichier d'un autre chantier) : des classes posées après le rendu. */
import { app } from './app.js';
import { store } from './store.js';
import { route } from './router.js';
import { t } from './i18n.js';
import { motionLevel } from './theme.js';
import { announce } from './dom.js';
import { derive } from '../../../shared/rules/index.js';
import { etatPortes, nouveauxJets, rythme, BATTEMENTS } from '../../../shared/portes.js';

const CLASSES = ['hr-portes', 'hr-portes-dying', 'hr-portes-stable', 'hr-portes-dead'];
const GLOW_MS = 1600;
const st = { vu: new Map(), voile: /** @type {HTMLElement | null} */ (null), glow: { ok: new Map(), bad: new Map() }, charId: '' };

/** Le personnage de la fiche affichée, s'il est dans la liste en cache avec sa fiche complète. */
function personnageAffiche(main) {
  const r = route();
  if (r?.name !== 'campaign' || r.view !== 'fiche' || !r.cid) return null;
  const h = main.querySelector('.view-fiche .esp-fiche-h .perso-h[data-vt]');
  const id = h?.getAttribute('data-vt')?.replace(/^c-/, '');
  if (!id) return null;
  const c = (store.get(`/api/campaigns/${r.cid}/characters`)?.items || []).find((x) => x && x.id === id);
  return c && c.sheet && (c.access === 'owner' || c.access === 'full') ? c : null;
}

function voile() {
  if (st.voile?.isConnected) return st.voile;
  const v = document.createElement('div');
  v.className = 'hr-pouls';
  v.setAttribute('aria-hidden', 'true');
  document.body.appendChild(v);
  st.voile = v;
  return v;
}

/** Une salve de battements (rien quand les animations sont réduites). */
function salve(ds) {
  if (motionLevel() !== 'normal') return;
  const v = voile();
  v.style.setProperty('--hr-pouls', `${rythme(ds)}ms`);
  v.style.setProperty('--hr-battements', String(BATTEMENTS));
  v.classList.remove('hr-pouls-on');
  void v.offsetWidth; // relance l'animation
  v.classList.add('hr-pouls-on');
}

function marquerCases(view, now) {
  const death = view.querySelector('.esp-death');
  if (!death) return;
  for (const [cls, map] of [['ok', st.glow.ok], ['bad', st.glow.bad]]) {
    const pips = death.querySelectorAll(`i.esp-pip.${cls}`);
    for (const [i, until] of map) {
      if (until < now) { map.delete(i); continue; }
      pips[i]?.classList.add('hr-pip-new');
    }
  }
}

function apres(main) {
  if (!main) return;
  const view = main.querySelector('.view-fiche');
  const c = view ? personnageAffiche(main) : null;
  if (!c) {
    st.voile?.classList.remove('hr-pouls-on', 'hr-pouls-dying');
    return;
  }
  const d = derive(c.sheet);
  const etat = etatPortes(d, { status: c.status });
  const ds = c.sheet.deathSaves || {};
  const lu = { etat, success: Number(ds.success) || 0, failure: Number(ds.failure) || 0 };
  const avant = st.vu.get(c.id) || null;
  st.vu.set(c.id, lu);
  const now = Date.now();
  if (st.charId !== c.id) { st.glow.ok.clear(); st.glow.bad.clear(); st.charId = c.id; }
  const diff = nouveauxJets(avant, lu);
  for (const i of diff.ok) st.glow.ok.set(i, now + GLOW_MS);
  for (const i of diff.bad) st.glow.bad.set(i, now + GLOW_MS);
  view.classList.remove(...CLASSES);
  if (etat !== 'ok') view.classList.add('hr-portes', `hr-portes-${etat}`);
  if (etat === 'dying') view.style.setProperty('--hr-pouls', `${rythme(lu)}ms`);
  marquerCases(view, now);
  const v = etat === 'dying' ? voile() : st.voile;
  v?.classList.toggle('hr-pouls-dying', etat === 'dying');
  if (diff.salve) salve(lu);
  else if (etat !== 'dying') v?.classList.remove('hr-pouls-on');
  if (diff.change && avant) {
    if (etat === 'dying') announce(t('hp.dd.srDying', { name: c.name }));
    else if (etat === 'stable') announce(t('hp.dd.srStable', { name: c.name }));
    else if (etat === 'ok' && avant.etat !== 'ok') announce(t('hp.dd.srUp', { name: c.name }));
  }
}

let installe = false;
/** Branché une fois par le noyau. */
export function installerPortes() {
  if (installe || typeof document === 'undefined') return;
  installe = true;
  const prev = app.onRendered;
  app.onRendered = (main) => { try { prev?.(main); } finally { try { apres(main); } catch (e) { console.error(e); } } };
}

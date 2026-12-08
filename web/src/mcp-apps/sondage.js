/* 3.1 (lot 7, IA1) : vue MCP Apps « sondage » (outil get_poll). Voter est une action partagée avec la table : le bouton
   ouvre une confirmation dans la vue, et seul le geste du membre envoie tools/call vote_poll (l'hôte le transmet au
   serveur, avec les droits du membre connecté ; Claude ne vote jamais par la vue). Un hôte qui ne relaie pas les appels
   d'outils (pas de capacité serverTools) : pas de bouton, la vue dit de demander à Claude. */
import { demarrerVue, t } from './_commun.js';
import { rendreSondage } from './_rendus.js';

/** @type {{ confirmer: number|null, envoi: boolean, message: string }} */
const ui = { confirmer: null, envoi: false, message: '' };
/** Sondage rendu par le dernier vote (plus récent que le résultat de get_poll qu'il suit). */
let apresVote = null, suit = null;

const vue = demarrerVue({
  nom: 'sondage',
  rendre: ({ donnees, resultat, h }) => rendreSondage(apresVote && suit === resultat ? apresVote : donnees, { ...ui, peutVoter: !!h?.capacites?.serverTools }),
  apres: (racine) => {
    if (racine.dataset.ecoute) return;
    racine.dataset.ecoute = '1';
    racine.addEventListener('click', (ev) => { const b = /** @type {any} */ (ev.target)?.closest?.('button[data-a]'); if (b) agir(b.dataset.a, Number(b.dataset.n)); });
  },
});

async function agir(a, n) {
  if (a === 'voter') { ui.confirmer = n; ui.message = ''; return vue.redessiner(); }
  if (a === 'renoncer') { ui.confirmer = null; return vue.redessiner(); }
  if (a !== 'confirmer' || ui.envoi) return;
  const p = (apresVote && suit === vue.resultat ? apresVote : vue.resultat?._meta?.['grimoire/vue']?.donnees)?.poll;
  if (!p) return;
  ui.confirmer = null; ui.envoi = true; vue.redessiner();
  try {
    const args = { poll_id: p.id, choice: n, ...(vue.args?.campaign ? { campaign: vue.args.campaign } : {}) };
    const r = await vue.h.appeler('vote_poll', args);
    if (r?.isError) ui.message = t('mar.sondage.echec', { msg: (r.content || []).map((c) => c.text || '').join(' ').slice(0, 300) });
    else {
      ui.message = t('mar.sondage.fait');
      if (r?.structuredContent?.poll) { apresVote = { poll: r.structuredContent.poll }; suit = vue.resultat; }
    }
  } catch (e) {
    ui.message = t('mar.sondage.echec', { msg: String(/** @type {any} */ (e)?.message || e).slice(0, 200) });
  }
  ui.envoi = false;
  vue.redessiner();
}

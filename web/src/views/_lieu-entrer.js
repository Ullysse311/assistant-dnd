/* 4.0 (chantier lieux-ville) : « ENTRER » dans un lieu notable d'une ville générée.

   Un lieu notable est un repère (entrée « pin » enfant de la carte de la ville) dont data.lieu vaut
   { type (taverne, boutique, maison, temple, chateau), variante, taille (petite, moyenne, grande), graine, nom, auto }
   (shared/ville-donnees.js TYPES_LIEU, VARIANTES_LIEU, TAILLES_LIEU ; posé caché aux joueurs à la création de la ville).
   Le MJ (ou l'auteur du repère) voit « Entrer » dans le détail du repère.

   AUJOURD'HUI : Entrer ouvre la fiche du lieu dans le wiki ; si le repère n'en a pas encore (data.entryId vide), la
   fiche est créée en brouillon privé du MJ (type « place », titre = nom du lieu, data.map = la ville et la position),
   puis liée au repère (data.entryId : services/cartes.js guardPinWrite vérifie que l'auteur la lit). Un repère déjà lié
   (à une fiche ou à une carte) ouvre ce qu'il lie.

   POINT DE BRANCHEMENT (orchestrateur, après le chantier lieux-batiments) : le générateur d'intérieurs
   (shared/lieux.js : genererBatiment({ type, variante, taille, graine })) se branche dans `cibleLieu` ci-dessous :
   au lieu de créer une fiche « place », créer une carte « map » dont data est le plan généré pour pin.data.lieu (même
   graine : même bâtiment), visibilité « gm », la ranger dans l'atlas (data.level 'dungeon' ; le repère qui y mène la
   met sous la ville) et renvoyer { id, vue: 'carte' } pour l'ouvrir. Le lien du repère, les droits et le bouton ne
   changent pas. Rien d'autre de ce fichier n'a à bouger. */
import { esc } from '../core/util.js';
import { P, MOTIFS, motif } from '../core/icons.js';
import { isGm, refreshEntries, patchData } from './_mj.js';

/** Icône du repère d'un lieu notable (jeu d'icônes de l'appli), par variante puis par type. */
const ICONES = { taverne: 'chope', boutique: 'coffre', maison: 'home', temple: 'bougie', chateau: 'castle' };
const ICONES_VAR = { forge: 'enclume', magie: 'baguette', libraire: 'livre', armurier: 'sword', apothicaire: 'fleur', auberge: 'chope' };
/** Nom de l'image d'un lieu : une icône (core/icons.js P) ou un emblème dessiné (MOTIFS : chope, enclume, bougie…). */
export const iconeLieu = (lieu) => ICONES_VAR[lieu?.variante] || ICONES[lieu?.type] || 'pin';
/** Image d'un lieu (repère, détail) : icône de l'interface, sinon emblème au même trait. */
export function pictoLieu(ctx, lieu) {
  const n = iconeLieu(lieu);
  return P[n] ? ctx.icon(n) : MOTIFS.includes(n) ? motif(n, 'ic lv-motif') : ctx.icon('pin');
}

/** Le repère est-il un lieu notable de ville ? */
export const estLieu = (pin) => !!(pin?.data?.lieu && typeof pin.data.lieu === 'object' && pin.data.lieu.type);
/** Le lecteur peut-il entrer (MJ, ou auteur du repère) ? */
export const peutEntrer = (ctx, pin) => estLieu(pin) && (isGm(ctx) || !!pin.mine);

/** Résumé lisible d'un lieu : « Taverne · auberge, grande ». */
export function resumeLieu(ctx, lieu) {
  const t = ctx.t;
  return `${t('lv.lieu.' + lieu.type)} · ${t('lv.var.' + lieu.variante)}${lieu.taille ? `, ${t('lv.taille.' + lieu.taille)}` : ''}`;
}

/** Bouton « Entrer » du détail d'un repère (vide si le lecteur ne peut pas entrer). */
export function boutonEntrer(ctx, pin) {
  if (!peutEntrer(ctx, pin)) return '';
  const l = pin.data.lieu;
  return `<p class="lv-entrer small">${pictoLieu(ctx, l)} ${esc(resumeLieu(ctx, l))}</p><p class="lv-entrer"><button type="button" class="btn sm primary" data-a="lv-entrer" data-id="${esc(pin.id)}" aria-label="${esc(ctx.t('lv.entrer.titre', { nom: pin.title }))}">${ctx.icon('right')}<span>${esc(ctx.t('lv.entrer'))}</span></button></p>`;
}

/**
 * Ce qu'ouvre « Entrer » : la cible liée, sinon une fiche créée et liée au repère. Renvoie { id, cree }.
 * (Point de branchement du générateur d'intérieurs : voir l'en-tête.)
 */
async function cibleLieu(ctx, pin, map) {
  if (pin.data?.entryId) return { id: pin.data.entryId, cree: false };
  const l = pin.data.lieu;
  const nomVille = map?.title || '';
  const body = ctx.t('lv.fiche.corps', { type: ctx.t('lv.lieu.' + l.type), variante: ctx.t('lv.var.' + l.variante), taille: ctx.t('lv.taille.' + (l.taille || 'moyenne')), ville: nomVille });
  const data = { tags: ['lieu-ville', l.type], ...(map ? { map: { mapId: map.id, x: pin.data.x, y: pin.data.y } } : {}) };
  const fiche = await ctx.api.post(ctx.path('/entries'), { type: 'place', title: String(l.nom || pin.title).slice(0, 160), body, visibility: 'private', data }, { queue: false, label: 'note' });
  await patchData(ctx, pin, (d) => ({ ...d, entryId: fiche.id }));
  return { id: fiche.id, cree: true };
}

/** Entrer dans un lieu notable : ouvre (ou crée puis ouvre) sa fiche. */
export async function entrerLieu(ctx, pin, map) {
  if (!peutEntrer(ctx, pin)) return null;
  try {
    const r = await cibleLieu(ctx, pin, map);
    refreshEntries(ctx);
    ctx.toast(ctx.t(r.cree ? 'lv.entrer.cree' : 'lv.entrer.ouvre'), { type: 'ok' });
    ctx.go(ctx.href({ cid: ctx.cid, view: 'wiki', id: r.id }));
    return r;
  } catch (x) {
    ctx.toast(`${ctx.t('lv.entrer.erreur')} ${x?.message || ''}`.trim(), { type: 'err' });
    return null;
  }
}

/**
 * Repères des lieux notables d'une ville : création à la génération, mise à jour à chaque nouvelle génération.
 * Un repère « auto » que le MJ n'a ni lié (entryId) ni renommé suit le lieu de même rang (déplacé, renommé) ; ceux qui
 * n'ont plus de lieu sont retirés ; les lieux nouveaux reçoivent un repère caché. Un repère lié ou retouché ne bouge pas.
 * lieux : sortie du générateur ([{ id, x, y, lieu }]). Renvoie le nombre de repères créés, déplacés ou retirés.
 */
export async function poserLieux(ctx, map, lieux, pins = []) {
  const gm = isGm(ctx);
  const auto = (pins || []).filter((p) => p.parentId === map.id && p.data?.lieu?.auto && p.data?.lieu?.ref);
  const parRef = new Map(auto.map((p) => [p.data.lieu.ref, p]));
  let n = 0;
  for (const l of lieux || []) {
    const lieu = { ...l.lieu, auto: true, ref: l.id };
    const p = parRef.get(l.id);
    parRef.delete(l.id);
    if (p) {
      const touche = p.data.entryId || p.title !== p.data.lieu.nom;
      if (touche) continue;
      if (p.data.x === l.x && p.data.y === l.y && p.data.lieu.nom === lieu.nom && p.data.lieu.type === lieu.type) continue;
      await ctx.api.patch(ctx.path(`/entries/${p.id}`), { title: lieu.nom, data: { ...p.data, x: l.x, y: l.y, lieu }, ifVersion: p.version }, { queue: false, label: 'note' });
      n++;
      continue;
    }
    await ctx.api.post(ctx.path('/entries'), { type: 'pin', title: lieu.nom, body: '', visibility: gm ? 'gm' : 'private', parentId: map.id, data: { x: l.x, y: l.y, entryId: null, revealed: false, kind: 'pin', lieu } }, { queue: false, label: 'note' });
    n++;
  }
  // repères automatiques sans lieu (ville plus petite) : retirés s'ils ne sont ni liés ni retouchés
  for (const p of parRef.values()) {
    if (p.data.entryId || p.title !== p.data.lieu.nom) continue;
    await ctx.api.del(ctx.path(`/entries/${p.id}`), { queue: false, label: 'note' });
    n++;
  }
  refreshEntries(ctx);
  return n;
}

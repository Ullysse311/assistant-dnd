// Cartes (chantier D) : projection du brouillard et garde-fous d'écriture, appelés par services/entries.js.
// Règle : l'auteur de la carte et les MJ reçoivent tout ; tout autre lecteur (joueur, invité, membre « choisi »)
// reçoit la projection de shared/mapdata.js (cases non révélées remplacées par « ? », graine, notes et salles du MJ
// retirées, étiquettes et symboles cachés retirés, image d'origine remplacée par l'image masquée).
// Toute nouvelle route qui renvoie la data d'une entrée « map » doit passer par projectEntryData.
import { bad } from '../lib/errors.js';
import { projectMapData, validateMapData, PROTECTED_KEYS, isFogged, publicImageOf } from '../../shared/mapdata.js';
import { notifyMembers } from './notifications.js';

/**
 * Lecteur qui voit toute la carte : un MJ de la campagne (isGm strictement vrai), ou l'auteur s'il est joueur ou MJ.
 * Tout autre acteur reçoit la projection : joueur, invité, acteur « affichage » de l'écran de table (même s'il porte
 * l'identifiant du MJ qui a créé le jeton), ou tout acteur marqué display / readOnly.
 */
export const fullMapView = (actor, row) => !!row && !!actor && !actor.display && !actor.readOnly
  && (actor.isGm === true || (row.owner_id === actor.userId && (actor.role === 'gm' || actor.role === 'player')));

/** data telle qu'un lecteur doit la recevoir (seules les entrées « map » sont concernées). */
export function projectEntryData(actor, row, data) {
  if (!row || row.type !== 'map' || fullMapView(actor, row)) return data;
  return projectMapData(data);
}

/**
 * Écriture de la data d'une carte. Auteur ou MJ : données vérifiées (400 si illisibles). Autre rédacteur d'une page
 * commune : il ne touche ni à la grille, ni au brouillard, ni aux étiquettes, symboles, notes, image… (valeurs du
 * serveur conservées : la projection qu'il a reçue ne peut jamais écraser la vraie carte ni révéler une case).
 */
export function guardMapWrite(actor, row, before, after) {
  if (!row || row.type !== 'map' || !after || typeof after !== 'object') return after;
  if (!fullMapView(actor, row)) {
    const out = { ...after };
    for (const k of PROTECTED_KEYS) { if (before && before[k] !== undefined) out[k] = before[k]; else delete out[k]; }
    return out;
  }
  try { validateMapData(after); } catch (e) { throw bad('Données de carte illisibles.', 'bad_map', { reason: e.message }); }
  return after;
}

/**
 * Après l'écriture d'une carte : l'image d'origine d'une carte sous brouillard n'est jamais lisible par le groupe
 * (remise « MJ » ou « privée ») ; l'image masquée suit la visibilité de la carte. announce : le MJ prévient la table
 * (notification « révélation »).
 */
export function afterMapWrite(ctx, actor, row, data, { announce = false } = {}) {
  if (!row || row.type !== 'map') return;
  if (isFogged(data) && data.image && data.image !== data.playerImage) {
    ctx.db.prepare("UPDATE assets SET visibility = ? WHERE id = ? AND campaign_id = ? AND visibility = 'group'").run(actor.isGm ? 'gm' : 'private', String(data.image), row.campaign_id);
  }
  if (isFogged(data) && data.playerImage) {
    const vis = row.visibility === 'group' ? 'group' : row.visibility === 'gm' ? 'gm' : 'private';
    ctx.db.prepare('UPDATE assets SET visibility = ? WHERE id = ? AND campaign_id = ? AND owner_id = ?').run(vis, String(data.playerImage), row.campaign_id, row.owner_id);
  }
  if (announce && actor.isGm && row.visibility === 'group') {
    notifyMembers(ctx, row.campaign_id, 'revealed', { entryId: row.id, title: row.title, type: 'map' }, { except: [actor.userId] });
  }
}

/** Fichier qui suit la visibilité d'une carte publiée (l'image masquée si le brouillard couvre l'image). */
export const mapPublicAsset = (data) => publicImageOf(data);

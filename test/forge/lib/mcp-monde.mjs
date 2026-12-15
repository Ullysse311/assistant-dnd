// Forge, couche QA6 : le « monde » du banc du connecteur. Pour une langue (fr ou en), six acteurs et trois campagnes
// aux données identiques : active, archivée, modules éteints. Tout passe par les routes REST de l'appli (comme un
// navigateur), sauf la création des comptes et des campagnes (services).
//
// Acteurs : joueur (propriétaire du personnage pcJoueur), autre (autre joueur, pcAutre), mj (MJ de la campagne),
// mjInvite (joueur désigné MJ invité de l'expédition exp), invite (rôle guest), admin (administrateur du serveur, membre
// d'aucune campagne : le connecteur ne doit rien lui ouvrir de plus).
//
// Marqueurs : chaque texte libre écrit par un membre porte « zqm<n> » (doit rester entre <member_content>) ; chaque
// titre ou nom porte « zqt<n> » (compté, non bloquant). Les textes du monde anglais sont en anglais seulement.
import { createCampaign } from '../../../server/services/campaigns.js';
import { setGrant } from '../../../server/services/quotas.js';
import { MODULE_IDS } from '../../../shared/modules.js';
import { rleEncode } from '../../../shared/mapdata.js';
import { localToday, addDays } from '../../../shared/gmteam.js';
import * as R from '../../../shared/rules/index.js';

export const ROLES = Object.freeze(['joueur', 'autre', 'mj', 'mjInvite', 'invite', 'admin']);
export const ETATS = Object.freeze(['active', 'archivee', 'eteinte']);

const NOMS = {
  fr: { joueur: 'aline', autre: 'basile', mj: 'gaspard', mjInvite: 'ines', invite: 'victor', admin: 'adele' },
  en: { joueur: 'amy', autre: 'bob', mj: 'gary', mjInvite: 'ivan', invite: 'vera', admin: 'alan' },
};

/** Fabrique de marqueurs : une table « marqueur → ce qu'il marque » partagée par les deux mondes. */
export function marqueurs() {
  let n = 0;
  const table = new Map();
  return {
    table,
    /** texte libre d'un membre */
    m(ou) { const k = `zqm${++n}`; table.set(k, { genre: 'texte', ou }); return k; },
    /** titre ou nom */
    t(ou) { const k = `zqt${++n}`; table.set(k, { genre: 'titre', ou }); return k; },
  };
}

const check = (r, quoi, attendu = [200, 201]) => {
  if (!attendu.includes(r.status)) throw new Error(`monde QA6 : ${quoi} → ${r.status} ${r.text?.slice(0, 300)}`);
  return r.body;
};

/** Fiche de clerc niveau 3 (sorts préparés, emplacements, Conduit divin), argent et objets pour les outils du sac. */
export function ficheClerc(nom) {
  const s = R.newSheet({ name: nom, species: 'human', classes: [{ id: 'cleric', level: 3 }], abilities: { str: 10, dex: 12, con: 14, int: 10, wis: 16, cha: 10 } });
  s.money = { cp: 0, sp: 5, ep: 0, gp: 80, pp: 0 };
  s.hp = { ...(s.hp || {}), current: 20, max: 24, temp: 0 };
  // réserve (update_stock) : rations
  s.resources = { ...(s.resources || {}), rations: { name: 'Rations', kind: 'stock', value: 5, max: 0, used: 0, recover: 'none' } };
  return s;
}
export function ficheGuerrier(nom) {
  const s = R.newSheet({ name: nom, species: 'human', classes: [{ id: 'fighter', level: 2 }], abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 } });
  s.money = { cp: 0, sp: 0, ep: 0, gp: 20, pp: 0 };
  return s;
}

/**
 * Construit le monde d'une langue sur le serveur `srv` (voir mcp-serveur.mjs).
 * @returns {Promise<{ lang: string, u: Record<string, any>, m: Record<string, any>, camps: Record<string, any>, solo: any }>}
 */
export async function batirMonde(srv, lang, mk) {
  const L = (fr, en) => (lang === 'en' ? en : fr);
  const noms = NOMS[lang];
  const u = {};
  for (const r of ROLES) u[r] = await srv.compte(noms[r], { lang, isAdmin: r === 'admin' });
  // le MJ n'est pas administrateur : l'administrateur lui donne le droit de créer ses campagnes
  setGrant(srv.ctx, u.admin.user, u.mj.user.id, { maxCampaigns: 10 });

  const camps = {};
  for (const etat of ETATS) camps[etat] = await batirCampagne(srv, { L, u, mk, etat });

  // compte seul dans une campagne dont les modules sont tous éteints : les outils de ces modules ne lui sont pas offerts
  const soloUser = await srv.compte(`${noms.joueur}solo`, { lang });
  setGrant(srv.ctx, u.admin.user, soloUser.user.id, { maxCampaigns: 1 });
  const soloCamp = createCampaign(srv.ctx, soloUser.user, { name: L(`Table éteinte ${mk.t('campagne')}`, `Quiet table ${mk.t('campaign')}`) });
  check(await soloUser.patch(`/api/campaigns/${soloCamp.id}`, { settings: { modules: { off: [...MODULE_IDS] } } }), 'modules éteints (solo)');

  // connecteur : un client MCP par acteur (vrai parcours OAuth)
  const m = {};
  for (const r of ROLES) m[r] = await srv.mcp(noms[r]);
  const solo = { u: soloUser, m: await srv.mcp(soloUser.user.username), cid: soloCamp.id };
  return { lang, L, u, m, camps, solo, noms, mk };
}

async function batirCampagne(srv, { L, u, mk, etat }) {
  const nomCamp = { active: L('Vallée des brumes', 'Misty vale'), archivee: L('Ancienne table', 'Old table'), eteinte: L('Table sobre', 'Plain table') }[etat];
  const camp = createCampaign(srv.ctx, u.mj.user, { name: `${nomCamp} ${mk.t(`campagne ${etat}`)}` });
  const cid = camp.id;
  const B = `/api/campaigns/${cid}`;
  const C = { id: cid, nom: camp.name, etat, B };
  // membres : invitations acceptées par des comptes existants
  for (const [r, role] of [['joueur', 'player'], ['autre', 'player'], ['mjInvite', 'player'], ['invite', 'guest']]) {
    const inv = check(await u.mj.post(`${B}/invites`, { role }), `invitation ${r}`);
    check(await u[r].post(`/api/invites/${inv.token}/accept`, {}), `acceptation ${r}`);
  }
  const E = `${B}/entries`;
  const entree = async (who, body, quoi) => check(await u[who].post(E, body), quoi || body.type);

  // ---------------------------------------------------------------- personnages
  C.pcJoueur = check(await u.joueur.post(`${B}/characters`, { name: L(`Brune ${mk.t('pc joueur')}`, `Wren ${mk.t('pc player')}`), shareGroup: 'status', shareGm: 'full', sheet: ficheClerc('Brune') }), 'pc joueur').id;
  C.pcAutre = check(await u.autre.post(`${B}/characters`, { name: L(`Corentin ${mk.t('pc autre')}`, `Colin ${mk.t('pc other')}`), shareGroup: 'full', shareGm: 'full', sheet: ficheGuerrier('Corentin') }), 'pc autre').id;
  const act = async (who, id, action, args) => check(await u[who].post(`${B}/characters/${id}/actions`, { action, args }), `action ${action}`);
  // sort préparé (Bless), objet à charges, réserve, créature, jet enregistré
  const bless = check(await u.joueur.get('/api/srd/sort/bless'), 'fiche du sort Bless');
  await act('joueur', C.pcJoueur, 'spellAdd', { spell: bless.item || bless, classId: 'cleric', prepared: true });
  await act('joueur', C.pcJoueur, 'itemAdd', { name: L(`Baguette ${mk.t('objet')}`, `Wand ${mk.t('item')}`), cat: 'magic', charges: { max: 3, value: 3, reset: 'long' }, desc: L(`Une baguette tordue ${mk.m('desc objet')}`, `A crooked wand ${mk.m('item desc')}`) });
  await act('joueur', C.pcJoueur, 'itemAdd', { name: L('Bouclier', 'Shield'), nameEn: 'Shield', cat: 'armor', armor: { type: 'shield', base: 2 } });
  await act('joueur', C.pcJoueur, 'creatureAdd', { kind: 'familiar', ref: 'cat', name: L(`Minou ${mk.t('créature')}`, `Kitty ${mk.t('creature')}`) });
  C.fiche = check(await u.joueur.get(`${B}/characters/${C.pcJoueur}`), 'fiche').sheet;

  // ---------------------------------------------------------------- entrées
  C.notePriv = (await entree('joueur', { type: 'note', title: L(`Journal ${mk.t('note privée')}`, `Diary ${mk.t('private note')}`), body: L(`Le trésor est sous le puits ${mk.m('note privée')}`, `The treasure lies under the well ${mk.m('private note')}`) })).id;
  C.npc = (await entree('joueur', { type: 'npc', visibility: 'group', title: L(`Ren le forgeron ${mk.t('pnj')}`, `Ren the smith ${mk.t('npc')}`), body: L(`Forgeron du port ${mk.m('pnj')}`, `Harbour smith ${mk.m('npc')}`) })).id;
  check(await u.autre.post(`${E}/${C.npc}/comments`, { body: L(`Il ment sur ses prix ${mk.m('commentaire')}`, `He lies about his prices ${mk.m('comment')}`) }), 'commentaire');
  C.noteGroupe = (await entree('joueur', { type: 'note', visibility: 'group', title: L(`Récit ${mk.t('note du groupe')}`, `Tale ${mk.t('group note')}`), body: L(`La traversée du gué ${mk.m('note du groupe')}`, `Crossing the ford ${mk.m('group note')}`) })).id;
  C.wiki = (await entree('joueur', { type: 'place', visibility: 'group', collab: true, title: L(`Le moulin ${mk.t('lieu')}`, `The mill ${mk.t('place')}`), body: L(`Un vieux moulin ${mk.m('lieu')}`, `An old mill ${mk.m('place')}`) })).id;
  C.questGm = (await entree('joueur', { type: 'question', visibility: 'gm', title: L(`Question au MJ ${mk.t('question')}`, `Question for the GM ${mk.t('question')}`), body: L(`Puis-je voler la clé ${mk.m('question')}`, `May I steal the key ${mk.m('question')}`) })).id;
  C.noteGm = (await entree('mj', { type: 'note', visibility: 'gm', title: L(`Le traître ${mk.t('note mj')}`, `The traitor ${mk.t('gm note')}`), body: L(`Le bourgmestre trahit ${mk.m('note mj')}`, `The mayor betrays them ${mk.m('gm note')}`) })).id;

  // expédition (MJ invité : mjInvite) et note « MJ » qui lui est rattachée
  const today = localToday('Europe/Paris');
  C.exp = (await entree('mj', { type: 'expedition', visibility: 'group', collab: true, title: L(`La mine ${mk.t('expédition')}`, `The mine ${mk.t('expedition')}`), body: L(`Sortie vers la mine ${mk.m('expédition')}`, `Trip to the mine ${mk.m('expedition')}`),
    data: { status: 'scheduled', date: addDays(today, 2), time: '20:00', max: 5, goal: L(`Trouver le filon ${mk.m('but')}`, `Find the lode ${mk.m('goal')}`), signups: [{ userId: u.joueur.user.id, characterId: C.pcJoueur }], gmApproved: true } })).id;
  check(await u.mj.post(`${B}/expeditions/${C.exp}/gm`, { userId: u.mjInvite.user.id, until: addDays(today, 7) }), 'MJ invité');
  C.expNote = (await entree('mj', { type: 'note', visibility: 'gm', parentId: C.exp, title: L(`Le contremaître ment ${mk.t('note exp')}`, `The foreman lies ${mk.t('exp note')}`), body: L(`Il a vendu la mine ${mk.m('note exp')}`, `He sold the mine ${mk.m('exp note')}`) })).id;

  // marchand, table, rencontre, registre, carte de donjon
  const corde = { k: 'equipement', id: 'rope', n: 'Rope', fr: 'Corde', cp: 110, qty: 50, args: { name: L('Corde', 'Rope'), nameEn: 'Rope', cat: 'gear', weight: 5, value: 1 } };
  C.shop = (await entree('mj', { type: 'shop', visibility: 'group', title: L(`Bazar ${mk.t('boutique')}`, `Bazaar ${mk.t('shop')}`), body: L(`Échoppe du port ${mk.m('boutique')}`, `Harbour stall ${mk.m('shop')}`), data: { size: 'village', kind: 'general', lines: [corde] } })).id;
  C.table = (await entree('mj', { type: 'table', visibility: 'group', title: L(`Rumeurs du port ${mk.t('table')}`, `Harbour rumors ${mk.t('table')}`), data: { rows: [{ text: L(`Un navire a coulé ${mk.m('ligne de table')}`, `A ship sank ${mk.m('table row')}`), w: 1 }] } })).id;
  C.enc = (await entree('mj', { type: 'encounter', visibility: 'private', title: L(`Embuscade ${mk.t('rencontre')}`, `Ambush ${mk.t('encounter')}`), data: { monsters: [{ srd: 'goblin-warrior', name: 'Goblin Warrior', count: 2 }], notes: L(`Depuis les roseaux ${mk.m('rencontre')}`, `From the reeds ${mk.m('encounter')}`) } })).id;
  const schema = [{ key: 'nom', type: 'text', main: true }, { key: 'note', type: 'rating', max: 5 }];
  C.register = (await entree('joueur', { type: 'collection', visibility: 'group', title: L(`Carnet des auberges ${mk.t('registre')}`, `Inn log ${mk.t('register')}`), data: { schema, fields: schema.map((f) => f.key) } })).id;
  check(await u.joueur.post(E, { type: 'collection_item', parentId: C.register, visibility: 'group', title: L(`Le Poney ${mk.t('ligne de registre')}`, `The Pony ${mk.t('register row')}`), data: { values: { nom: L(`Le Poney ${mk.m('valeur de registre')}`, `The Pony ${mk.m('register value')}`), note: 4 } } }), 'ligne de registre');
  const rows = ['##########', '#....#####', '#....#####', '#.........', '#....##..#', '#######..#', '#######..#', '##########'];
  const grid = { kind: 'square', cols: 10, rows: 8, cell: 40, ox: 0, oy: 0, cells: rleEncode(rows.join('')) };
  const salle = { x: 1, y: 1, w: 4, h: 3, id: 'rcrypte', name: L(`Crypte ${mk.t('salle')}`, `Crypt ${mk.t('room')}`), note: L(`Les gobelins dorment ${mk.m('note de salle')}`, `Goblins sleep here ${mk.m('room note')}`), read: L(`Une odeur de cendre ${mk.m('texte à lire')}`, `A smell of cold ash ${mk.m('read-aloud')}`), loot: '30 gp' };
  C.map = (await entree('mj', { type: 'map', visibility: 'group', title: L(`Crypte des gardiens ${mk.t('carte')}`, `Wardens crypt ${mk.t('map')}`), data: { grid, rooms: [salle], width: 400, height: 320 } })).id;
  C.salle = 'rcrypte';

  // soirée en cours, fil, combat, demande de jet, sondage
  C.session = check(await u.mj.post(`${B}/sessions`, { title: L(`Soirée ${mk.t('soirée')}`, `Game night ${mk.t('session')}`) }), 'soirée').id;
  C.feedLine = check(await u.joueur.post(`${B}/sessions/${C.session}/feed`, { body: L(`Nous entrons dans la crypte ${mk.m('ligne du fil')}`, `We enter the crypt ${mk.m('feed line')}`), kind: 'note', visibility: 'group' }), 'fil').id;
  const combat = check(await u.mj.post(`${B}/combats`, { name: L(`Combat ${mk.t('combat')}`, `Fight ${mk.t('combat')}`), combatants: [{ name: 'Goblin Warrior 1', init: 12, kind: 'npc', hp: { current: 10, max: 10 } }, { characterId: C.pcJoueur, init: 14 }] }), 'combat');
  C.combat = combat.id;
  C.gob = (combat.order || []).find((c) => c.kind !== 'pc')?.id;
  C.request = check(await u.mj.post(`${B}/roll-requests`, { check: { type: 'skill', id: 'perception' }, targets: [C.pcJoueur], dc: 12 }), 'demande de jet').id;
  C.poll = check(await u.joueur.post(`${B}/polls`, { question: L(`Le pont ou la forêt ${mk.m('question de sondage')}`, `Bridge or forest ${mk.m('poll question')}`), options: [L(`Le pont ${mk.m('réponse')}`, `Bridge ${mk.m('answer')}`), L('La forêt', 'Forest')] }), 'sondage').id;

  // outils 4.0 : dons, temps de jeu, horloges, créneaux, carte à brouillard, plan en scènes et indice, ambiance
  C.giftEnAttente = check(await u.joueur.post(`${B}/gifts`, { characterId: C.pcJoueur, to: C.pcAutre, amount: 1, unit: 'gp', note: L(`Pour la route ${mk.m('note de don')}`, `For the road ${mk.m('gift note')}`) }), 'don').gift.id;
  check(await u.mj.patch(B, { settings: { clock: { day: 3, minute: 20 * 60 + 15, weather: { day: 3, sky: 'overcast', precip: { kind: 'rain', level: 'light' }, wind: 'calm' } } } }), 'heure du jeu');
  await entree('mj', { type: 'reminder', visibility: 'group', title: L(`La caravane arrive ${mk.t('rappel')}`, `The caravan arrives ${mk.t('reminder')}`), data: { gameAt: 4 * 1440 + 8 * 60 } });
  C.clock = (await entree('mj', { type: 'clock', visibility: 'group', title: L(`Le culte se réveille ${mk.t('horloge')}`, `The cult stirs ${mk.t('clock')}`), data: { segments: 6, filled: 1 } })).id;
  C.clockGm = (await entree('mj', { type: 'clock', visibility: 'gm', title: L(`Trahison ${mk.t('horloge mj')}`, `Betrayal ${mk.t('gm clock')}`), data: { segments: 4, filled: 0 } })).id;
  C.cal = (await entree('mj', { type: 'calendar', visibility: 'group', collab: true, title: L(`Prochaine session ${mk.t('créneaux')}`, `Next session ${mk.t('slots')}`), body: '', data: { slots: [{ date: addDays(today, 5), time: '20:00' }, { date: addDays(today, 6), time: '' }], answers: {}, chosen: null } })).id;
  C.carteBrume = (await entree('mj', { type: 'map', visibility: 'group', title: L(`Caveau ${mk.t('carte à brouillard')}`, `Vault ${mk.t('fogged map')}`), data: { grid, fog: { on: true, rev: `h${10 * 8}` }, rooms: [{ ...salle, id: 'rcaveau' }], width: 400, height: 320 } })).id;
  C.clue = (await entree('mj', { type: 'clue', visibility: 'gm', title: L(`La clé rouillée ${mk.t('indice')}`, `The rusty key ${mk.t('clue')}`), body: L(`Elle ouvre la crypte ${mk.m('indice')}`, `It opens the crypt ${mk.m('clue')}`) })).id;
  C.plan = check(await u.mj.post(`${B}/scenes`, { title: L(`Session 1 ${mk.t('plan')}`, `Session 1 ${mk.t('plan')}`), scenes: [{ id: 'sc01', title: L(`L’auberge ${mk.t('scène')}`, `The inn ${mk.t('scene')}`), clues: [C.clue] }, { id: 'sc02', title: L(`La crypte ${mk.t('scène')}`, `The crypt ${mk.t('scene')}`) }] }), 'plan').id;
  C.amb = check(await u.mj.post(`${B}/ambiance/items`, { name: L(`Taverne animée ${mk.t('ambiance')}`, `Busy tavern ${mk.t('ambience')}`) }), 'ambiance').id;
  // 4.3 (Bureau des scribes) : un travail d'écriture en attente (traduction de la note du groupe), demandé par le joueur
  C.travail = check(await u.joueur.post(`${B}/scribes`, { kind: 'translate', entryId: C.noteGroupe }), 'travail d’écriture', [201]).id;

  // état de la campagne
  if (etat === 'eteinte') check(await u.mj.patch(B, { settings: { modules: { off: [...MODULE_IDS] } } }), 'modules éteints');
  if (etat === 'archivee') check(await u.mj.post(`${B}/lifecycle/archive`, { confirm: true }), 'archivage');
  return C;
}

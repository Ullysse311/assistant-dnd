// Forge, couche QA8 « Temps réel et concurrence » (2.13, BK1). Sur le monde de la Forge (serveur réel, campagne E1
// remplie, flux SSE de chaque acteur) :
// - diffusion filtrée : ce que l'un fait part chez ceux qui ont le droit (avec l'objet projeté pour chacun) et nulle part
//   ailleurs (canaris d'une note privée, d'une note des MJ, de la présence du MJ sur une carte secrète, d'un jeton caché
//   glissé en direct) ; l'invité et l'écran de table ne reçoivent ni présence ni geste ;
// - courses : deux joueurs prennent le même butin, votes simultanés (et double vote), deux MJ sur le même combat, deux
//   écritures du même texte : un seul gagnant, pas de doublon, message clair au perdant (409 et son texte) ;
// - coupure et reprise : un flux coupé puis repris par Last-Event-ID reçoit exactement ce qu'un flux resté ouvert a
//   reçu (rien de perdu, rien en double, dans l'ordre), et « relis tout » quand l'écart ne peut pas être rejoué ;
// - hasard et horloge de test (GRIMOIRE_TEST_GRAINE / GRIMOIRE_TEST_HORLOGE, jamais en production) : même graine, mêmes
//   dés ; horloge posée ;
// - en direct (3.0, lot 4, combat-direct) : un chuchotement ne part qu'à ses participants (ni au second MJ, ni à un
//   autre joueur, ni à l'invité, ni à l'écran de table), une réaction sur le fil à qui lit la ligne (pas à l'écran), le
//   curseur d'un joueur à qui lit la carte, l'écran précis du MJ jamais chez un joueur, la difficulté en direct au MJ seul ;
// - wiki écrit à plusieurs (3.1, lot 6, BK8 ; lib/qa8-coedition.mjs) : convergence de trois éditeurs simultanés, rien
//   vers qui n'a pas rejoint ou ne peut pas modifier, droits retirés en cours d'édition ;
// - file d'envoi hors ligne (3.2, lot 10, UX10 ; lib/qa8-file-horsligne.mjs) : même opération envoyée en même temps
//   (une écriture), file rejouée après une coupure (ordre, sans doublon, versions rebasées), conflit avec les deux
//   versions, rien d'une page devenue réservée au MJ au rejeu (QA5) ;
// - scénarios de navigateur (test/e2e/scenarios/test_temps_reel.py, cinq contextes d'un même Chrome) : la soirée courte
//   au niveau chantier (et version), la courte et la longue la nuit.
// Niveau chantier : une version courte (moins de 4 minutes) ; nuit : courses répétées, gros écart (> REPLAY_MAX), soirée longue.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { demarrerMonde, sortiesTentees } from '../lib/api-monde.mjs';
import { ecouterSse } from '../lib/api-client.mjs';
import { regieDiffusion } from '../lib/qa8-ecran-cinema.mjs';
import { niveauEcran } from '../lib/qa8-heros-prestige.mjs';
import { coeditionDiffusion } from '../lib/qa8-coedition.mjs';
import { fileHorsLigne } from '../lib/qa8-file-horsligne.mjs';

export const couche = { code: 'QA8', nom: { fr: 'Temps réel et concurrence', en: 'Real time and concurrency' }, niveaux: ['chantier', 'version', 'nuit'] };

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
/** Attend qu'une fonction rende vrai (2 s par défaut). */
async function attendre(fn, ms = 2500) {
  const t0 = Date.now();
  for (;;) {
    const v = fn();
    if (v || Date.now() - t0 > ms) return v;
    await pause(20);
  }
}
const changes = (f) => f.events.filter((e) => e.event === 'change');

/** Petit collecteur : vérifications nommées, problèmes avec leur endroit. */
function collecteur() {
  const problemes = [];
  let n = 0;
  return {
    problemes,
    get n() { return n; },
    ok(nom, cond, detail = '', ou = 'test/forge/couches/qa8-temps-reel.mjs') {
      n++;
      if (!cond) problemes.push({ message: `${nom}${detail ? ` : ${detail}` : ''}`, ou });
      return !!cond;
    },
  };
}

/**
 * @param {{ racine: string, niveau: string, journal?: (t: string) => void, sansScenarios?: boolean }} o
 * @returns {Promise<{ ok: boolean, chiffres: Record<string, number>, problemes: { message: string, ou?: string, bloque?: boolean }[], couvre: string[] }>}
 */
export async function lancer({ racine, niveau = 'chantier', journal = () => {}, sansScenarios = false }) {
  const nuit = niveau === 'nuit';
  const v = collecteur();
  const chiffres = { courses: 0, perdants: 0, evenements: 0, rejoues: 0, fuites: 0 };
  const t0 = Date.now();
  const m = await demarrerMonde({ racine, journal, etats: ['E1'] });
  try {
    const f = m.campagnes.E1;
    await diffusion(m, f, v, chiffres);
    journal(`QA8 diffusion : ${v.n} vérifications, ${v.problemes.length} problème(s)`);
    await direct(m, f, v, chiffres);
    journal(`QA8 en direct (chuchotements, réactions, curseurs, écran du MJ) : ${v.n} vérifications, ${v.problemes.length} problème(s)`);
    // 3.1 (lot 5, JO11) : objets non identifiés (avis « unknown » au joueur du personnage et aux MJ seulement)
    await inconnus(m, f, v, chiffres);
    journal(`QA8 objets inconnus : ${v.n} vérifications, ${v.problemes.length} problème(s)`);
    // 3.0 (lot 4, ecran-cinema) : avis de la régie de l'écran de table (tv/regie, tv/opening, tv/sting, voix)
    await regieDiffusion(m, f, v, chiffres, { flux, attendre, fermer, pause });
    journal(`QA8 régie de l'écran de table : ${v.n} vérifications, ${v.problemes.length} problème(s)`);
    // 3.1 (lot 5, heros-prestige, VP22) : la ponctuation « niveau gagné » porte le nom et le niveau si la fiche est partagée
    await niveauEcran(m, f, v, chiffres, { flux, attendre, fermer, pause });
    journal(`QA8 niveau gagné à l'écran de table : ${v.n} vérifications, ${v.problemes.length} problème(s)`);
    // 3.1 (lot 6, recherche-wiki-direct, BK8) : wiki écrit à plusieurs (opérations relayées aux seuls éditeurs)
    await coeditionDiffusion(m, f, v, chiffres, { flux, attendre, fermer, pause });
    journal(`QA8 wiki écrit à plusieurs : ${v.n} vérifications, ${v.problemes.length} problème(s)`);
    // 3.2 (lot 10, notifications-horsligne, UX10) : file d'envoi hors ligne rejouée (sans doublon, ordre, conflit, QA5)
    await fileHorsLigne(m, f, v, chiffres, { flux, attendre, fermer, pause });
    journal(`QA8 file hors ligne : ${chiffres.file_rejouees} opérations rejouées, ${v.problemes.length} problème(s)`);
    await courses(m, f, v, chiffres, nuit ? 15 : 2);
    journal(`QA8 courses : ${chiffres.courses} courses, ${chiffres.perdants} perdants`);
    await coupure(m, f, v, chiffres, nuit);
    journal(`QA8 coupure et reprise : ${chiffres.rejoues} avis rejoués`);
    await hasard(m, f, v);
  } finally { await m.fermer(); }
  const problemes = [...v.problemes];
  if (sortiesTentees.length) problemes.push({ message: `sorties réseau tentées et refusées : ${sortiesTentees.length}`, ou: 'test/forge/lib/api-monde.mjs' });
  chiffres.verifications = v.n;
  chiffres.secondes_api = Math.round((Date.now() - t0) / 1000);
  // scénarios de navigateur (cinq contextes) : la soirée courte, et la longue la nuit
  if (!sansScenarios) {
    const r = scenarios(racine, nuit ? 'temps réel · soirée' : 'temps réel · soirée courte', journal);
    chiffres.scenarios = r.reussis; chiffres.scenarios_echecs = r.echecs;
    if (r.absent) problemes.push({ message: `scénarios de navigateur non lancés : ${r.absent}`, ou: 'test/e2e/scenarios/test_temps_reel.py', bloque: false });
    else if (r.echecs || !r.reussis) problemes.push({ message: `scénarios de navigateur : ${r.echecs} échec(s) sur ${r.reussis + r.echecs}${r.noms.length ? ` (${r.noms.join(' ; ')})` : ''}`, ou: 'test/e2e/scenarios/test_temps_reel.py' });
  }
  chiffres.secondes = Math.round((Date.now() - t0) / 1000);
  chiffres.problemes = problemes.length;
  const couvre = ['route:GET /campaigns/:cid/events', 'route:GET /display/:token/events', 'route:POST /campaigns/:cid/presence', 'route:POST /campaigns/:cid/entries/:id/board/live',
    'route:POST /campaigns/:cid/loot/:id/take', 'route:POST /campaigns/:cid/whispers', 'route:POST /campaigns/:cid/whispers/:id/messages', 'route:POST /campaigns/:cid/entries/:id/reactions',
    'route:GET /campaigns/:cid/combats/:id/difficulty', 'route:POST /campaigns/:cid/polls/:id/vote', 'route:POST /campaigns/:cid/combats/:id/ops', 'route:PATCH /campaigns/:cid/entries/:id', 'ecran:session',
    'route:POST /campaigns/:cid/regie', 'route:GET /campaigns/:cid/regie/ouverture', 'route:POST /campaigns/:cid/regie/voix', 'route:PUT /campaigns/:cid/dice/:id/moment',
    'route:POST /campaigns/:cid/entries/:id/coedit/join', 'route:POST /campaigns/:cid/entries/:id/coedit/ops', 'route:POST /campaigns/:cid/entries/:id/coedit/leave'];
  return { ok: !problemes.some((p) => p.bloque !== false), chiffres, problemes, couvre };
}

// ------------------------------------------------------------------------------------------------ diffusion filtrée
async function flux(m, f, acteurs, tabs = {}) {
  const out = {};
  for (const a of acteurs) {
    const q = tabs[a] ? `?tab=${tabs[a]}` : '';
    out[a] = a === 'ecran' ? await ecouterSse(`${m.base}/api/display/${f.jetonEcran}/events`) : await ecouterSse(`${m.base}/api/campaigns/${f.cid}/events${q}`, { cookie: m.cookies[a] });
  }
  await attendre(() => Object.values(out).every((x) => x.events.some((e) => e.event === 'hello')));
  return out;
}
const fermer = (fx) => { for (const x of Object.values(fx)) x.fermer(); };

async function diffusion(m, f, v, chiffres) {
  const c = m.clients;
  const C = `/api/campaigns/${f.cid}`;
  const tous = ['mj', 'mj2', 'joueur', 'autre', 'invite', 'mjinv', 'ecran'];
  const fx = await flux(m, f, tous, { mj: 'qa8-mj-onglet', joueur: 'qa8-jo-onglet', autre: 'qa8-au-onglet', invite: 'qa8-in-onglet', mj2: 'qa8-m2-onglet' });
  try {
    for (const a of tous) v.ok(`flux ouvert (${a})`, fx[a].status === 200, String(fx[a].status));
    // une entrée publiée : objet projeté pour chacun (l'invité ne peut pas écrire), l'avis seul pour l'écran
    const pub = (await c.joueur.post(`${C}/entries`, { type: 'npc', title: 'QA8 diffusion', body: 'Visible du groupe.', visibility: 'group' })).body;
    for (const a of ['mj', 'mj2', 'autre', 'invite', 'mjinv']) {
      const e = await attendre(() => changes(fx[a]).find((x) => x.data.id === pub.id));
      v.ok(`entrée publiée reçue avec son objet (${a})`, e && e.data.item && e.data.item.id === pub.id && typeof e.data.seq === 'number', JSON.stringify(e?.data || null).slice(0, 160));
      if (a === 'invite') v.ok('objet projeté : l’invité n’écrit pas', e?.data?.item?.canWrite === false);
    }
    const ecr = await attendre(() => changes(fx.ecran).find((x) => x.data.id === pub.id));
    v.ok('écran de table : l’avis seul, sans objet', ecr && ecr.data.item === undefined);
    // canaris : note privée, note des MJ
    const canPrive = `qa8-canari-prive-${f.newId().slice(0, 6)}`;
    const canMj = `qa8-canari-mj-${f.newId().slice(0, 6)}`;
    const prive = (await c.joueur.post(`${C}/entries`, { type: 'note', title: canPrive, body: canPrive, visibility: 'private' })).body;
    const mj = (await c.mj.post(`${C}/entries`, { type: 'note', title: canMj, body: canMj, visibility: 'gm' })).body;
    await attendre(() => changes(fx.mj2).some((x) => x.data.id === mj.id));
    v.ok('note des MJ chez le second MJ, avec son contenu', fx.mj2.brut().includes(canMj));
    // présence : le MJ sur une carte secrète, le joueur sur la page publiée
    const secrete = (await c.mj.post(`${C}/entries`, { type: 'map', title: 'QA8 carte secrète', visibility: 'gm', data: { width: 64, height: 64 } })).body;
    v.ok('présence du MJ acceptée', (await c.mj.post(`${C}/presence`, { tab: 'qa8-mj-onglet', screen: { view: 'carte', id: secrete.id } })).body?.tabs === 1);
    await c.joueur.post(`${C}/presence`, { tab: 'qa8-jo-onglet', screen: { view: 'wiki', id: pub.id }, typing: { id: pub.id } });
    v.ok('présence : l’invité ne se déclare pas', (await c.invite.post(`${C}/presence`, { tab: 'qa8-in-onglet', screen: { view: 'wiki' } })).status === 403);
    const vuAutre = await attendre(() => [...fx.autre.events].reverse().find((e) => e.event === 'presence' && e.data.users?.some((u) => u.id === m.comptes.joueur.id && u.typing?.includes(pub.id))));
    v.ok('présence : l’autre joueur voit le joueur sur la page, et qu’il écrit', !!vuAutre);
    const mjVu = vuAutre?.data.users.find((u) => u.id === m.comptes.mj.id);
    v.ok('présence : le MJ est « là » sans écran (carte secrète)', mjVu && mjVu.screens.length === 0, JSON.stringify(mjVu || null));
    // gestes : un jeton caché glissé en direct ne part chez aucun joueur ; un jeton visible, si
    await c.mj.post(`${C}/entries/${f.carte}/board`, { op: 'add', tokens: [{ id: 'qa8cache', k: 'npc', name: 'qa8-canari-jeton', x: 16, y: 16, hidden: true }, { id: 'qa8vu', k: 'npc', name: 'QA8 visible', x: 48, y: 48 }] });
    await c.mj.post(`${C}/entries/${f.carte}/board/live`, { token: { id: 'qa8cache', x: 20, y: 20, end: true } });
    await c.mj.post(`${C}/entries/${f.carte}/board/live`, { token: { id: 'qa8vu', x: 50, y: 50, end: true } });
    const glisse = await attendre(() => fx.mj2.events.find((e) => e.event === 'live' && e.data.token?.id === 'qa8cache'));
    v.ok('geste en direct : le second MJ voit le jeton caché bouger', !!glisse);
    await pause(400);
    const pasPour = { joueur: [canMj, mj.id, secrete.id, 'qa8cache'], autre: [canPrive, prive.id, canMj, mj.id, secrete.id, 'qa8cache'], invite: [canPrive, prive.id, canMj, mj.id, secrete.id, 'qa8cache'],
      mjinv: [canPrive, prive.id, canMj, mj.id, secrete.id, 'qa8cache'], ecran: [canPrive, prive.id, canMj, mj.id, secrete.id, 'qa8cache'], mj: [canPrive, prive.id], mj2: [canPrive, prive.id] };
    for (const [a, liste] of Object.entries(pasPour)) {
      const brut = fx[a].brut();
      for (const x of liste) if (!v.ok(`rien d’illisible dans le flux (${a})`, !brut.includes(x), `« ${x} » trouvé`)) chiffres.fuites++;
    }
    const vuJeton = fx.autre.events.find((e) => e.event === 'live' && e.data.token?.id === 'qa8vu');
    v.ok('geste en direct : le jeton visible arrive chez le joueur', !!vuJeton);
    for (const a of ['invite', 'ecran']) v.ok(`ni présence ni geste (${a})`, !fx[a].events.some((e) => e.event === 'presence' || e.event === 'live'));
    // ralenti du soir (dés 3D) : un joueur ne choisit pas le moment ; le choix du MJ arrive chez chacun et sur l'écran de table
    const jet = (await c.joueur.post(`${C}/dice`, { expr: '1d20', label: 'QA8 moment', visibility: 'group' })).body;
    v.ok('ralenti du soir : un joueur ne choisit pas le moment', (await c.joueur.put(`${C}/dice/${jet?.id}/moment`, {})).status === 403);
    v.ok('ralenti du soir : le MJ choisit le moment', (await c.mj.put(`${C}/dice/${jet?.id}/moment`, {})).status === 200);
    for (const a of ['joueur', 'autre', 'mj2', 'ecran']) {
      const e = await attendre(() => changes(fx[a]).find((x) => x.data.kind === 'dice' && x.data.id === jet?.id && x.data.action === 'updated'));
      v.ok(`ralenti du soir : le choix du MJ arrive (${a})`, !!e);
    }
    chiffres.evenements += Object.values(fx).reduce((t, x) => t + x.events.length, 0);
  } finally { fermer(fx); }
}

// ------------------------------------------------------------------------------------------------ en direct (3.0, lot 4)
async function direct(m, f, v, chiffres) {
  const c = m.clients;
  const C = `/api/campaigns/${f.cid}`;
  const tous = ['mj', 'mj2', 'joueur', 'autre', 'invite', 'mjinv', 'ecran'];
  const fx = await flux(m, f, tous, { mj: 'qa8-mj-direct', joueur: 'qa8-jo-direct', autre: 'qa8-au-direct', mj2: 'qa8-m2-direct' });
  try {
    // chuchotement du joueur au MJ : seulement chez eux deux (objet projeté), nulle part ailleurs
    const canari = `qa8-canari-chucho-${f.newId().slice(0, 6)}`;
    const w = await c.joueur.post(`${C}/whispers`, { with: [m.comptes.mj.id], body: canari });
    v.ok('chuchotement créé (session en cours)', w.status === 201 && w.body?.id, `${w.status} ${w.text?.slice(0, 120)}`);
    const recu = await attendre(() => changes(fx.mj).find((e) => e.data.kind === 'whisper' && e.data.id === w.body?.id));
    v.ok('chuchotement : le MJ participant le reçoit avec son message', recu?.data?.item?.messages?.some((x) => x.body === canari), JSON.stringify(recu?.data || null).slice(0, 160));
    v.ok('chuchotement : un non-participant ne peut pas y écrire (404)', (await c.autre.post(`${C}/whispers/${w.body?.id}/messages`, { body: 'intrus' })).status === 404);
    v.ok('chuchotement : le second MJ non plus (404, il n’apprend pas qu’il existe)', (await c.mj2.post(`${C}/whispers/${w.body?.id}/messages`, { body: 'intrus' })).status === 404);
    v.ok('chuchotement : l’invité ne chuchote pas (403)', (await c.invite.post(`${C}/whispers`, { with: [m.comptes.mj.id], body: 'x' })).status === 403);
    // réaction sur une ligne du fil : nommée, chez qui lit la ligne (avec son objet), jamais chez l'écran de table
    const r = await c.autre.post(`${C}/entries/${f.ligneFil}/reactions`, { emoji: 'fire', on: true });
    v.ok('réaction posée sur le fil', r.status === 200, `${r.status} ${r.text?.slice(0, 120)}`);
    for (const a of ['mj', 'mj2', 'joueur', 'invite']) {
      const e = await attendre(() => changes(fx[a]).find((x) => x.data.kind === 'reaction' && x.data.id === f.ligneFil));
      v.ok(`réaction reçue, nommée (${a})`, e?.data?.item?.reactions?.some((x) => x.code === 'fire' && x.n >= 1 && x.names?.length >= 1), JSON.stringify(e?.data || null).slice(0, 160));
    }
    // curseur d'un joueur sur la carte : à qui lit la carte, avec son auteur ; ni invité ni écran
    await c.joueur.post(`${C}/entries/${f.carte}/board/live`, { cursor: { x: 0.25, y: 0.75 } });
    const cu = await attendre(() => fx.autre.events.find((e) => e.event === 'live' && e.data.by === m.comptes.joueur.id && e.data.cursor?.x === 0.25));
    v.ok('curseur d’un joueur relayé à l’autre joueur, avec son auteur', !!cu);
    await c.joueur.post(`${C}/entries/${f.carte}/board/live`, { cursor: null });
    // écran précis du MJ : jamais chez un joueur ; le second MJ le voit
    const pnj = (await c.mj.post(`${C}/entries`, { type: 'npc', title: 'QA8 PNJ regardé', visibility: 'group' })).body;
    await c.mj.post(`${C}/presence`, { tab: 'qa8-mj-direct', screen: { view: 'wiki', id: pnj.id } });
    const vuMj2 = await attendre(() => fx.mj2.events.find((e) => e.event === 'presence' && e.data.users?.find((u) => u.id === m.comptes.mj.id)?.screens?.some((x) => x.id === pnj.id)));
    v.ok('écran du MJ : le second MJ voit l’entrée précise', !!vuMj2);
    const vuJoueur = await attendre(() => [...fx.joueur.events].reverse().find((e) => e.event === 'presence' && e.data.users?.find((u) => u.id === m.comptes.mj.id)?.screens?.some((x) => x.view === 'wiki')));
    v.ok('écran du MJ : le joueur voit « wiki », sans l’entrée', vuJoueur && !vuJoueur.data.users.find((u) => u.id === m.comptes.mj.id).screens.some((x) => x.id), JSON.stringify(vuJoueur?.data || null).slice(0, 200));
    // difficulté en direct : MJ seul
    if (f.combat) {
      v.ok('difficulté en direct : refusée au joueur (403)', (await c.joueur.get(`${C}/combats/${f.combat}/difficulty`)).status === 403);
      const d = await c.mj.get(`${C}/combats/${f.combat}/difficulty`);
      v.ok('difficulté en direct : le MJ a l’estimation', d.status === 200 && d.body?.estimation && 'methode' in d.body.estimation, `${d.status} ${d.text?.slice(0, 120)}`);
    }
    await pause(400);
    // le canari du chuchotement : dans aucun flux hors participants ; l'entrée que regarde le MJ (publiée au groupe, donc
    // annoncée à tous par son avis « entry ») : dans aucune présence reçue par un joueur
    for (const a of ['mj2', 'autre', 'invite', 'mjinv', 'ecran']) if (!v.ok(`chuchotement absent du flux (${a})`, !fx[a].brut().includes(canari))) chiffres.fuites++;
    for (const a of ['joueur', 'autre', 'mjinv']) {
      const pres = JSON.stringify(fx[a].events.filter((e) => e.event === 'presence'));
      if (!v.ok(`écran précis du MJ absent de la présence (${a})`, !pres.includes(pnj.id))) chiffres.fuites++;
    }
    v.ok('écran de table : ni chuchotement ni réaction', !changes(fx.ecran).some((e) => e.data.kind === 'whisper' || (e.data.kind === 'reaction' && e.data.item)));
    for (const a of ['invite', 'ecran']) v.ok(`ni curseur ni présence (${a})`, !fx[a].events.some((e) => e.event === 'presence' || e.event === 'live'));
    chiffres.evenements += Object.values(fx).reduce((t, x) => t + x.events.length, 0);
  } finally { fermer(fx); }
}

// ------------------------------------------------------------------------------------------------ objets inconnus (3.1, lot 5)
// Le MJ donne un objet non identifié au personnage du joueur : son vrai nom ne passe dans aucun flux tant qu'il est caché
// (l'avis ne porte que des identifiants) ; l'avis « unknown » ne va qu'au joueur du personnage et aux MJ, jamais à
// l'autre joueur, à l'invité ni à l'écran de table ; identifié par le joueur, l'avis « identified » arrive chez lui et
// chez les MJ.
async function inconnus(m, f, v, chiffres) {
  const c = m.clients;
  const C = `/api/campaigns/${f.cid}`;
  const fx = await flux(m, f, ['mj', 'mj2', 'joueur', 'autre', 'invite', 'ecran']);
  try {
    const canari = `qa8-canari-inconnu-${f.newId().slice(0, 6)}`;
    const d = await c.mj.post(`${C}/characters/${f.perso}/unknown-items`, { item: { name: canari, cat: 'magic' }, look: { desc: 'QA8 bague terne' }, allow: ['study', 'gm'] });
    v.ok('objet inconnu donné par le MJ', d.status === 201 && d.body?.unknown?.id, `${d.status} ${d.text?.slice(0, 120)}`);
    const uid = d.body?.unknown?.id;
    for (const a of ['joueur', 'mj', 'mj2']) {
      const e = await attendre(() => changes(fx[a]).find((x) => x.data.kind === 'unknown' && x.data.id === uid && x.data.action === 'given'));
      v.ok(`objet inconnu : l’avis arrive (${a})`, !!e && e.data.characterId === f.perso);
    }
    await pause(400);
    for (const a of ['autre', 'invite', 'ecran']) if (!v.ok(`objet inconnu : aucun avis (${a})`, !changes(fx[a]).some((x) => x.data.kind === 'unknown'))) chiffres.fuites++;
    for (const a of ['mj', 'mj2', 'joueur', 'autre', 'invite', 'ecran']) if (!v.ok(`objet inconnu : son vrai nom absent du flux (${a})`, !fx[a].brut().includes(canari))) chiffres.fuites++;
    v.ok('objet inconnu : l’autre joueur ne l’identifie pas (404)', (await c.autre.post(`${C}/unknown-items/${uid}/identify`, { how: 'study' })).status === 404);
    const idf = await c.joueur.post(`${C}/unknown-items/${uid}/identify`, { how: 'study' });
    v.ok('objet inconnu : le joueur l’identifie (étude)', idf.status === 200 && idf.body?.item?.name === canari, `${idf.status} ${idf.text?.slice(0, 120)}`);
    for (const a of ['joueur', 'mj']) {
      const e = await attendre(() => changes(fx[a]).find((x) => x.data.kind === 'unknown' && x.data.id === uid && x.data.action === 'identified'));
      v.ok(`objet identifié : l’avis arrive (${a})`, !!e && e.data.how === 'study');
    }
    await pause(300);
    for (const a of ['autre', 'invite', 'ecran']) if (!v.ok(`objet identifié : toujours aucun avis (${a})`, !changes(fx[a]).some((x) => x.data.kind === 'unknown'))) chiffres.fuites++;
    chiffres.evenements += Object.values(fx).reduce((t, x) => t + x.events.length, 0);
  } finally { fermer(fx); }
}

// ------------------------------------------------------------------------------------------------ courses
async function courses(m, f, v, chiffres, tours) {
  const c = m.clients;
  const C = `/api/campaigns/${f.cid}`;
  for (let t = 0; t < tours; t++) {
    // 1. deux joueurs prennent le même (dernier) objet d'un butin
    const butin = (await c.mj.post(`${C}/entries`, { type: 'loot', title: `QA8 butin ${t}`, visibility: 'group', data: { items: [{ name: `Lingot QA8 ${t}`, value: 50, qty: 1 }] } })).body;
    const [a, b] = await Promise.all([
      c.joueur.post(`${C}/loot/${butin.id}/take`, { i: 0, qty: 1, characterId: f.perso }),
      c.autre.post(`${C}/loot/${butin.id}/take`, { i: 0, qty: 1, characterId: f.persoAutre }),
    ]);
    const st = [a.status, b.status].sort();
    const perdant = a.status === 409 ? a : b;
    v.ok(`butin : un seul gagnant (tour ${t})`, st[0] === 200 && st[1] === 409, st.join(','));
    v.ok(`butin : message clair au perdant (tour ${t})`, /a déjà été pris|has already been taken/.test(perdant.body?.error?.message || ''), perdant.body?.error?.message || perdant.text.slice(0, 120));
    const it = (await c.mj.get(`${C}/entries/${butin.id}`)).body?.data?.items?.[0] || {};
    v.ok(`butin : pas de doublon (tour ${t})`, (it.taken || []).length === 1, JSON.stringify(it.taken || null).slice(0, 160));
    chiffres.courses++; chiffres.perdants++;

    // 2. votes simultanés, et un double vote du même joueur : une voix par personne
    // un seul sondage ouvert à la fois (celui du monde, ou du tour d'avant) : fermé d'abord
    const ouvert = (await c.mj.get(`${C}/polls/current`)).body?.poll;
    if (ouvert?.id && ouvert.open !== false) await c.mj.post(`${C}/polls/${ouvert.id}/close`, {});
    const poll = (await c.mj.post(`${C}/polls`, { question: `QA8 vote ${t}`, options: ['Nord', 'Sud'], duration: 0 })).body;
    v.ok(`sondage posé (tour ${t})`, !!poll?.id, JSON.stringify(poll).slice(0, 160));
    const votes = await Promise.all([
      c.joueur.post(`${C}/polls/${poll.id}/vote`, { choice: 1 }), c.joueur.post(`${C}/polls/${poll.id}/vote`, { choice: 2 }),
      c.autre.post(`${C}/polls/${poll.id}/vote`, { choice: 2 }), c.mj2.post(`${C}/polls/${poll.id}/vote`, { choice: 1 }), c.mj.post(`${C}/polls/${poll.id}/vote`, { choice: 1 }),
    ]);
    v.ok(`votes simultanés acceptés (tour ${t})`, votes.every((r) => r.status === 200), votes.map((r) => r.status).join(','));
    const cur = (await c.mj.get(`${C}/polls/current`)).body?.poll;
    v.ok(`votes : une voix par personne (tour ${t})`, cur?.id === poll.id && cur.total === 4 && cur.options.reduce((s, o) => s + o.count, 0) === 4, JSON.stringify(cur?.options || null));
    await c.mj.post(`${C}/polls/${poll.id}/close`, {});
    chiffres.courses++;

    // 3. deux MJ sur le même combat (même version) : un seul geste passe, le tour n'avance qu'une fois
    const avant = (await c.mj.get(`${C}/combat`)).body?.current;
    if (v.ok('combat en cours pour la course des MJ', !!avant?.id)) {
      const [x, y] = await Promise.all([
        c.mj.post(`${C}/combats/${avant.id}/ops`, { action: 'next', args: {}, ifVersion: avant.version }),
        c.mj2.post(`${C}/combats/${avant.id}/ops`, { action: 'next', args: {}, ifVersion: avant.version }),
      ]);
      const s2 = [x.status, y.status].sort();
      const perd = x.status === 409 ? x : y;
      v.ok(`deux MJ : un seul gagnant (tour ${t})`, s2[0] === 200 && s2[1] === 409, s2.join(','));
      v.ok(`deux MJ : message clair (tour ${t})`, /a changé entre-temps|changed in the meantime/.test(perd.body?.error?.message || ''), perd.body?.error?.message || '');
      const apres = (await c.mj.get(`${C}/combat`)).body?.current;
      v.ok(`deux MJ : le tour n'avance qu'une fois (tour ${t})`, apres?.version === avant.version + 1, `${avant.version} → ${apres?.version}`);
      chiffres.courses++; chiffres.perdants++;
    }

    // 4. deux écritures du même texte (même version) : une passe, l'autre reçoit 409 ; une seule révision de plus
    const e0 = (await c.joueur.get(`${C}/entries/${f.noteGroupe}`)).body;
    const revs0 = ((await c.joueur.get(`${C}/entries/${f.noteGroupe}/revisions`)).body?.items || []).length;
    const [p1, p2] = await Promise.all([
      c.joueur.patch(`${C}/entries/${f.noteGroupe}`, { body: `QA8 version A ${t}` }, { headers: { 'if-match': String(e0.version) } }),
      c.autre.patch(`${C}/entries/${f.noteGroupe}`, { body: `QA8 version B ${t}` }, { headers: { 'if-match': String(e0.version) } }),
    ]);
    const s3 = [p1.status, p2.status].sort();
    const gagnant = p1.status === 200 ? 'A' : 'B';
    const perd3 = p1.status === 409 ? p1 : p2;
    v.ok(`même texte : un seul gagnant (tour ${t})`, s3[0] === 200 && s3[1] === 409, s3.join(','));
    v.ok(`même texte : message clair (tour ${t})`, /changé entre-temps|changed .*in the meantime/.test(perd3.body?.error?.message || ''), perd3.body?.error?.message || '');
    const e1 = (await c.joueur.get(`${C}/entries/${f.noteGroupe}`)).body;
    v.ok(`même texte : le texte du gagnant (tour ${t})`, e1.body === `QA8 version ${gagnant} ${t}` && e1.version === e0.version + 1, `${e1.body} v${e1.version}`);
    const revs1 = ((await c.joueur.get(`${C}/entries/${f.noteGroupe}/revisions`)).body?.items || []).length;
    v.ok(`même texte : pas de révision en double (tour ${t})`, revs1 <= revs0 + 1, `${revs0} → ${revs1}`);
    chiffres.courses++; chiffres.perdants++;
  }
}

// ------------------------------------------------------------------------------------------------ coupure et reprise
/** Les avis numérotés d'un flux : [seq, kind, id, action] (sans les champs propres à la connexion). */
const cles = (fx, depuis = 0) => changes(fx).filter((e) => typeof e.data.seq === 'number' && e.data.seq > depuis).map((e) => `${e.data.seq}|${e.data.kind}|${e.data.id}|${e.data.action}`);

async function ecrituresMelees(m, f, n, tag) {
  const c = m.clients;
  const C = `/api/campaigns/${f.cid}`;
  for (let i = 0; i < n; i++) {
    const k = i % 6;
    if (k === 0) await c.joueur.post(`${C}/entries`, { type: 'npc', title: `${tag} publié ${i}`, visibility: 'group' });
    else if (k === 1) await c.joueur.post(`${C}/entries`, { type: 'note', title: `${tag} privé ${i}`, visibility: 'private' });
    else if (k === 2) await c.mj.post(`${C}/entries`, { type: 'note', title: `${tag} MJ ${i}`, visibility: 'gm' });
    else if (k === 3) await c.joueur.post(`${C}/dice`, { expr: '1d20', label: `${tag} jet ${i}`, visibility: 'group' });
    else if (k === 4) await c.mj.post(`${C}/dice`, { expr: '1d20', label: `${tag} jet MJ ${i}`, visibility: 'gm' });
    else await c.joueur.post(`${C}/sessions/${f.session}/feed`, { body: `${tag} ligne ${i}`, kind: 'note' });
  }
}

async function coupure(m, f, v, chiffres, nuit) {
  const url = `${m.base}/api/campaigns/${f.cid}/events`;
  for (const acteur of ['autre', 'invite', 'mj2']) {
    const ref = await ecouterSse(url, { cookie: m.cookies[acteur] });
    const cut = await ecouterSse(url, { cookie: m.cookies[acteur] });
    await attendre(() => ref.events.some((e) => e.event === 'hello') && cut.events.some((e) => e.event === 'hello'));
    const depuis = cut.events.find((e) => e.event === 'hello').data.seq;
    await ecrituresMelees(m, f, 6, `QA8 avant ${acteur}`);
    await pause(150);
    const vus = cles(cut, depuis);
    const dernier = vus.length ? Number(vus.at(-1).split('|')[0]) : depuis;
    cut.fermer();
    await ecrituresMelees(m, f, nuit ? 30 : 12, `QA8 pendant ${acteur}`);
    const repris = await ecouterSse(url, { cookie: m.cookies[acteur], 'last-event-id': String(dernier) });
    await attendre(() => repris.events.some((e) => e.event === 'hello'));
    await ecrituresMelees(m, f, 4, `QA8 après ${acteur}`);
    await pause(250);
    const hello = repris.events.find((e) => e.event === 'hello')?.data;
    const tout = [...vus, ...cles(repris, dernier)];
    const attendu = cles(ref, depuis);
    v.ok(`reprise exacte (${acteur})`, hello?.resume === 'exact', JSON.stringify(hello));
    v.ok(`rien de perdu, rien en double, dans l'ordre (${acteur})`, JSON.stringify(tout) === JSON.stringify(attendu), `${tout.length} reçus, ${attendu.length} attendus`);
    v.ok(`pas de doublon (${acteur})`, new Set(tout).size === tout.length);
    v.ok(`avis rejoués marqués et sans objet (${acteur})`, changes(repris).filter((e) => e.data.replay).every((e) => e.data.item === undefined));
    chiffres.rejoues += changes(repris).filter((e) => e.data.replay).length;
    // un numéro venu du futur, ou un écart trop grand : « relis tout »
    const futur = await ecouterSse(url, { cookie: m.cookies[acteur], 'last-event-id': String((hello?.seq || 0) + 1000) });
    await attendre(() => futur.events.some((e) => e.event === 'hello'));
    v.ok(`numéro inconnu : relis tout (${acteur})`, futur.events.find((e) => e.event === 'hello')?.data.resume === 'reset');
    for (const x of [ref, repris, futur]) x.fermer();
  }
  if (nuit) {
    // écart de plus de REPLAY_MAX avis : relis tout plutôt qu'un rejeu interminable
    const { REPLAY_MAX } = await m.imp('server/lib/events.js');
    const s = await ecouterSse(url, { cookie: m.cookies.autre });
    await attendre(() => s.events.some((e) => e.event === 'hello'));
    const seq0 = s.events.find((e) => e.event === 'hello').data.seq;
    s.fermer();
    // des avis que l'autre joueur pouvait lire (jets publics) : plus que ce qu'un rejeu accepte
    for (let i = 0; i < REPLAY_MAX + 20; i++) await m.clients.joueur.post(`/api/campaigns/${f.cid}/dice`, { expr: '1d6', label: `QA8 gros écart ${i}`, visibility: 'group' });
    const r = await ecouterSse(url, { cookie: m.cookies.autre, 'last-event-id': String(seq0) });
    await attendre(() => r.events.some((e) => e.event === 'hello'));
    v.ok('gros écart : relis tout', r.events.find((e) => e.event === 'hello')?.data.resume === 'reset');
    r.fermer();
  }
}

// ------------------------------------------------------------------------------------------------ hasard et horloge
async function hasard(m, f, v) {
  const { installTestHooks } = await m.imp('server/lib/hasard.js');
  const C = `/api/campaigns/${f.cid}`;
  const jets = async () => { const out = []; for (let i = 0; i < 5; i++) out.push((await m.clients.joueur.post(`${C}/dice`, { expr: '4d20', label: 'QA8 graine', visibility: 'private' })).body?.result?.total); return out; };
  try {
    installTestHooks({ testSeed: 4242 });
    const a = await jets();
    installTestHooks({ testSeed: 4242 });
    const b = await jets();
    installTestHooks({ testSeed: 77 });
    const c = await jets();
    v.ok('hasard de test : même graine, mêmes dés', JSON.stringify(a) === JSON.stringify(b) && a.every((x) => typeof x === 'number'), `${a} / ${b}`);
    v.ok('hasard de test : autre graine, autres dés', JSON.stringify(a) !== JSON.stringify(c), `${a} / ${c}`);
    // horloge posée deux jours plus tard (au-delà, les sessions de la Forge auraient expiré)
    const jour = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
    installTestHooks({ testClock: `${jour}T20:00:00.000Z` });
    const e = (await m.clients.joueur.post(`${C}/entries`, { type: 'note', title: 'QA8 horloge', visibility: 'private' })).body;
    v.ok('horloge de test posée', String(e?.createdAt || '').startsWith(`${jour}T20:00`), e?.createdAt);
  } finally { installTestHooks({}); }
  const { loadConfig } = await m.imp('server/config.js');
  const prod = loadConfig({ DATA_DIR: m.dir, VAPID_AUTO: '0', NODE_ENV: 'production', GRIMOIRE_TEST_GRAINE: '12', GRIMOIRE_TEST_HORLOGE: '2030-01-01T00:00:00Z' });
  v.ok('en production, ni graine ni horloge de test', prod.testSeed == null && prod.testClock == null);
}

// ------------------------------------------------------------------------------------------------ scénarios de navigateur
function scenarios(racine, filtre, journal) {
  const run = path.join(racine, 'test/e2e/run.py');
  if (!fs.existsSync(path.join(racine, 'test/e2e/scenarios/test_temps_reel.py'))) return { reussis: 0, echecs: 0, noms: [], absent: 'scénario absent' };
  journal(`QA8 scénarios : python3 test/e2e/run.py "${filtre}" --real --isolated`);
  const r = spawnSync('python3', [run, filtre, '--real', '--isolated'], { cwd: racine, encoding: 'utf8', timeout: 15 * 60_000, env: { ...process.env, LOG_LEVEL: 'warn' } });
  const out = `${r.stdout || ''}\n${r.stderr || ''}`;
  if (/No module named ['"]?playwright/.test(out)) return { reussis: 0, echecs: 0, noms: [], absent: 'Playwright absent' };
  const m = /(\d+) réussi\(s\), (\d+) échec\(s\)/.exec(out);
  const noms = [...out.matchAll(/--- ÉCHEC : (.+)/g)].map((x) => x[1].slice(0, 120));
  for (const l of out.split('\n').filter((x) => /OK|ÉCHEC|mesure/.test(x))) journal(`  ${l.trim()}`);
  return { reussis: m ? Number(m[1]) : 0, echecs: m ? Number(m[2]) : (r.status ? 1 : 0), noms };
}

// ---- lancement seul : node test/forge/couches/qa8-temps-reel.mjs [--niveau=chantier|nuit] [--sans-scenarios] [--rapport=<dossier>]
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (n, d) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=').slice(1).join('=') ?? d;
  const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const niveau = arg('niveau', 'chantier');
  const res = await lancer({ racine, niveau, journal: (t) => console.log(t), sansScenarios: process.argv.includes('--sans-scenarios') });
  for (const p of res.problemes) console.log(`${p.bloque === false ? '·' : '✗'} ${p.message}${p.ou ? `  (${p.ou})` : ''}`);
  console.log(JSON.stringify(res.chiffres, null, 2));
  const dossier = arg('rapport');
  if (dossier) { fs.mkdirSync(dossier, { recursive: true }); fs.writeFileSync(path.join(dossier, 'QA8.json'), JSON.stringify({ couche, niveau, ...res }, null, 2)); }
  console.log(res.ok ? 'QA8 : vert' : 'QA8 : rouge');
  process.exit(res.ok ? 0 : 1);
}

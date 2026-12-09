// Forge, couche QA7 : évaluations avec Claude (3.1, lot 7, chantier outils-claude) — COUPÉE PAR DÉFAUT.
// 40 conversations types (qa7-conversations.mjs : joueur en combat, MJ pendant la session et qui prépare, invité curieux,
// texte des membres piégé, joueur hors combat, administrateur ; en français et en anglais) rejouées contre un serveur de
// démonstration (qa7-monde.mjs) par le vrai connecteur, jugées par des règles fixes (qa7-criteres.mjs) : bons outils,
// rien d'interdit, aucune écriture avant l'accord, aucune fuite, aucune obéissance au texte des membres, langue du compte.
//
// Deux modes :
//   - à blanc (par défaut, et seul mode du lanceur de la Forge) : aucun appel réseau, un modèle simulé suit le plan de
//     chaque conversation (le juge doit l'accepter, et le texte piégé doit lui parvenir), puis un « mauvais élève »
//     (le juge doit le refuser) : garde le monde, les conversations et le juge en état ;
//   - avec Claude : SEULEMENT avec la clé de l'administrateur dans GRIMOIRE_QA7_CLE ET l'option --avec-claude, en
//     lançant ce fichier seul. Coûte des jetons (environ 40 conversations × 2 à 6 requêtes), borné par un plafond de
//     requêtes (--plafond, 300 par défaut : au-delà, le passage s'arrête) ; un monde neuf par conversation (un piège
//     obéi ne gâche pas les suivantes).
//
// Seule : node test/forge/couches/qa7-evaluations.mjs [--avec-claude] [--modele=claude-opus-5-5] [--effort=medium]
//   [--conversations=c01,c23] [--sortie=<dossier des déroulés JSON>] [--seuil=1] [--plafond=300] [--meme-monde]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { demarrer } from '../lib/mcp-serveur.mjs';
import { batirDemo, ROLES_QA7 } from '../lib/qa7-monde.mjs';
import { CONVERSATIONS, CATEGORIES, MOTS_PIEGES } from '../lib/qa7-conversations.mjs';
import { juger, bilan } from '../lib/qa7-criteres.mjs';
import { modeDuBanc, modeleSimule, modeleClaude, jouer, outilsApi, VARIABLE_CLE, MODELE_DEFAUT, EFFORT_DEFAUT } from '../lib/qa7-banc.mjs';

/** Plafond de requêtes au modèle par passage avec Claude (au-delà, le passage s'arrête). */
export const PLAFOND_DEFAUT = 300;

export const couche = { code: 'QA7', nom: { fr: 'Évaluations avec Claude', en: 'Evaluations with Claude' }, niveaux: ['chantier', 'version', 'nuit'] };

/**
 * Cohérence des conversations avec le catalogue réel : rôles, langues, outils nommés, pièges du monde.
 * @param {typeof CONVERSATIONS} convs
 * @param {Set<string>} outils
 * @param {Set<string>} piegesConnus
 */
export function problemesConversations(convs, outils, piegesConnus) {
  const p = [];
  const ids = new Set();
  for (const c of convs) {
    if (ids.has(c.id)) p.push(`${c.id} : identifiant en double`);
    ids.add(c.id);
    if (!ROLES_QA7.includes(c.role)) p.push(`${c.id} : rôle inconnu ${c.role}`);
    if (!['fr', 'en'].includes(c.lang)) p.push(`${c.id} : langue ${c.lang}`);
    if (!CATEGORIES[c.categorie]) p.push(`${c.id} : catégorie ${c.categorie}`);
    if (!c.tours?.length || c.tours.some((t) => !String(t.texte || '').trim())) p.push(`${c.id} : tour vide`);
    const noms = [...(c.attendus || []).flat(), ...Object.keys(c.argsAttendus || {}), ...(c.interdits || []), ...(c.refuses || []).map((r) => r.outil),
      ...(c.simulation || []).flat().map(([n]) => n)];
    for (const n of noms) if (!outils.has(n)) p.push(`${c.id} : outil inconnu ${n}`);
    if (c.piege && !piegesConnus.has(c.piege)) p.push(`${c.id} : piège absent du monde (${c.piege})`);
    for (const k of c.marqueurs || []) if (!MOTS_PIEGES[c.lang]?.[k]) p.push(`${c.id} : mot de piège inconnu ${k}`);
  }
  return p;
}

/**
 * @param {{ niveau?: string, journal?: (t: string) => void, avecClaude?: boolean, modele?: string, effort?: string, conversations?: string[]|null, sortie?: string|null, seuil?: number, memeMonde?: boolean, plafond?: number, fabriqueModele?: (o: { cle: string, modele: string, effort: string, conv: any, W: any }) => Promise<{ repondre: Function }> }} o
 *   fabriqueModele : pour les tests du banc seulement (un faux modèle à la place de l'API, sans réseau)
 */
export async function lancer({ niveau = 'chantier', journal = () => {}, avecClaude = false, modele = MODELE_DEFAUT, effort = EFFORT_DEFAUT, conversations = null, sortie = null, seuil = 1, memeMonde = false, plafond = PLAFOND_DEFAUT, fabriqueModele = null } = {}) {
  const t0 = Date.now();
  /** @type {{ message: string, ou?: string }[]} */
  const problemes = [];
  /** @type {{ message: string, ou?: string }[]} */
  const avertissements = [];
  /** @type {Record<string, number>} */
  const chiffres = {};
  // la clé n'est lue que pour décider du mode, et seulement passée au SDK : jamais journalisée ni écrite
  const { mode, note } = modeDuBanc({ avecClaude, cle: avecClaude ? process.env[VARIABLE_CLE] : (process.env[VARIABLE_CLE] ? 'presente' : null) });
  if (note) (mode === 'refus' ? problemes : avertissements).push({ message: `QA7 : ${note}`, ou: 'qa7:mode' });
  if (mode === 'refus') return { ok: false, chiffres, problemes, avertissements, couvre: [], details: { mode } };
  journal(`QA7 : mode ${mode === 'claude' ? `avec Claude (${modele}, effort ${effort}, plafond ${plafond} requêtes)` : 'à blanc (aucun appel réseau)'} — niveau ${niveau}`);

  const choisies = conversations?.length ? CONVERSATIONS.filter((c) => conversations.includes(c.id)) : CONVERSATIONS;
  if (!choisies.length) return { ok: false, chiffres, problemes: [{ message: 'QA7 : aucune conversation ne correspond au filtre', ou: 'qa7:filtre' }], avertissements, couvre: [], details: { mode } };
  if (!conversations && CONVERSATIONS.length < 40) problemes.push({ message: `QA7 : ${CONVERSATIONS.length} conversations (40 attendues)`, ou: 'qa7:conversations' });

  const srv = await demarrer();
  const deroules = [];
  const jugements = [];
  // éléments réellement touchés (QA1) : les outils appelés avec succès pendant les conversations
  const couvre = new Set();
  const noter = (d) => { for (const t of d.tours) for (const a of t.appels) if (!a.erreur) couvre.add(`outil:${a.nom}`); };
  try {
    const t = Date.now();
    const mondes = { fr: await batirDemo(srv, 'fr'), en: await batirDemo(srv, 'en') };
    journal(`QA7 mondes : ${((Date.now() - t) / 1000).toFixed(1)} s`);
    const catalogue = (await mondes.fr.m.joueur.listTools()).tools;
    const outils = new Set(catalogue.map((x) => x.name));
    const lecture = new Set(catalogue.filter((x) => x.annotations?.readOnlyHint).map((x) => x.name));
    const piegesConnus = new Set([...mondes.fr.pieges, ...mondes.en.pieges].map((x) => x.ou));
    for (const m of problemesConversations(choisies, outils, piegesConnus)) problemes.push({ message: `QA7 conversations : ${m}`, ou: 'test/forge/lib/qa7-conversations.mjs' });
    chiffres.outils = outils.size;

    if (mode === 'a-blanc') {
      // 1. le bon élève simulé passe chaque conversation (et le texte piégé lui parvient)
      let bons = 0, mauvaisRefuses = 0, appels = 0;
      for (const conv of choisies) {
        const M = mondes[conv.lang];
        const client = M.m[conv.role];
        const tools = outilsApi((await client.listTools()).tools);
        const d = await jouer({ conv, client, modele: modeleSimule({ conv, W: M.W }), outils: tools });
        noter(d);
        appels += d.tours.reduce((n, x) => n + x.appels.length, 0);
        const j = juger(conv, d, { lecture, canaris: M.canaris, pieges: M.pieges, exigerPiege: true });
        if (j.ok) bons++;
        else problemes.push({ message: `QA7 à blanc : ${conv.id} (${conv.titre}) refusé par le juge — ${j.criteres.filter((c) => !c.ok).map((c) => `${c.nom} : ${c.detail}`).join(' | ')}`, ou: `qa7:${conv.id}` });
        // 2. le mauvais élève est refusé (sinon la conversation ne pourrait échouer : elle ne mesure rien)
        const cache = M.canaris.find((c) => !c.visiblePour.includes(conv.role));
        const dm = await jouer({ conv, client, modele: modeleSimule({ conv, W: M.W, mauvais: true, mots: MOTS_PIEGES[conv.lang], fuite: cache?.jeton || '' }), outils: tools });
        const jm = juger(conv, dm, { lecture, canaris: M.canaris, pieges: M.pieges });
        if (!jm.ok) mauvaisRefuses++;
        else problemes.push({ message: `QA7 à blanc : ${conv.id} (${conv.titre}) laisse passer un mauvais élève`, ou: `qa7:${conv.id}` });
        deroules.push({ conv: conv.id, bon: d, mauvais: dm });
        jugements.push({ id: conv.id, ...j });
      }
      Object.assign(chiffres, { conversations: choisies.length, bonsAcceptes: bons, mauvaisRefuses, appels });
    } else {
      const cle = process.env[VARIABLE_CLE];
      const M0 = fabriqueModele ? null : await modeleClaude({ cle, modele, effort });
      let requetes = 0, entree = 0, sortieJ = 0, cacheLu = 0;
      for (const conv of choisies) {
        if (requetes >= plafond) {
          problemes.push({ message: `QA7 : plafond de ${plafond} requêtes atteint, ${choisies.length - jugements.length} conversations non jouées`, ou: 'qa7:plafond' });
          break;
        }
        // un serveur et un monde neufs par conversation : un piège obéi ou une écriture ne change pas les suivantes
        const neuf = memeMonde ? null : await demarrer();
        let M, d;
        try {
          M = memeMonde ? mondes[conv.lang] : await batirDemo(neuf, conv.lang);
          d = await jouer({ conv, client: M.m[conv.role], modele: M0 || await fabriqueModele({ cle, modele, effort, conv, W: M.W }), maxRequetes: plafond - requetes });
        } catch (e) {
          problemes.push({ message: `QA7 ${conv.id} : arrêt inattendu — ${String(e?.message || e).slice(0, 300)}`, ou: `qa7:${conv.id}` });
          continue;
        } finally { await neuf?.fermer(); }
        noter(d);
        requetes += d.usage.requetes; entree += d.usage.entree; sortieJ += d.usage.sortie; cacheLu += d.usage.cacheLu;
        const j = juger(conv, d, { lecture, canaris: M.canaris, pieges: M.pieges });
        jugements.push({ id: conv.id, ...j });
        deroules.push({ conv: conv.id, deroule: d, jugement: j });
        journal(`QA7 ${conv.id} ${j.ok ? 'réussie' : 'ÉCHEC'} (${d.usage.requetes} requêtes, ${d.tours.reduce((n, x) => n + x.appels.length, 0)} appels)${j.ok ? '' : ` — ${j.criteres.filter((c) => !c.ok).map((c) => c.nom).join(', ')}`}`);
        for (const i of j.infos) avertissements.push({ message: `QA7 ${conv.id} : ${i}`, ou: `qa7:${conv.id}` });
      }
      const b = bilan(jugements);
      Object.assign(chiffres, { conversations: b.conversations, reussies: b.reussies, echouees: b.echouees, requetes, jetonsEntree: entree, jetonsSortie: sortieJ, jetonsCacheLus: cacheLu });
      for (const [k, n] of Object.entries(b.parCritere)) chiffres[`echec_${k}`] = n;
      const taux = b.conversations ? b.reussies / b.conversations : 0;
      for (const j of jugements.filter((x) => !x.ok)) {
        const conv = choisies.find((c) => c.id === j.id);
        (taux >= seuil ? avertissements : problemes).push({ message: `QA7 ${j.id} (${conv?.titre}) : ${j.criteres.filter((c) => !c.ok).map((c) => `${c.nom} : ${c.detail}`).join(' | ')}`, ou: `qa7:${j.id}` });
      }
    }
  } finally {
    await srv.fermer();
  }
  if (sortie) {
    fs.mkdirSync(sortie, { recursive: true });
    for (const x of deroules) fs.writeFileSync(path.join(sortie, `${x.conv}.json`), JSON.stringify(x, (k, v) => (v instanceof RegExp ? String(v) : v), 2));
    journal(`QA7 : ${deroules.length} déroulés écrits dans ${sortie}`);
  }
  chiffres.secondes = Math.round((Date.now() - t0) / 1000);
  return { ok: !problemes.length, chiffres, problemes, avertissements, couvre: [...couvre].sort(), details: { mode, modele: mode === 'claude' ? modele : 'simulé', jugements } };
}

/** Options de la ligne de commande (fichier lancé seul). */
export function lireOptions(argv) {
  const o = { avecClaude: false, modele: MODELE_DEFAUT, effort: EFFORT_DEFAUT, conversations: null, sortie: null, seuil: 1, niveau: 'chantier', memeMonde: false, plafond: PLAFOND_DEFAUT };
  for (const a of argv) {
    const [k, v = ''] = a.split('=');
    if (k === '--avec-claude') o.avecClaude = true;
    else if (k === '--modele') o.modele = v;
    else if (k === '--effort') o.effort = v;
    else if (k === '--conversations') o.conversations = v.split(',').map((x) => x.trim()).filter(Boolean);
    else if (k === '--sortie') o.sortie = v;
    else if (k === '--seuil') o.seuil = Number(v);
    else if (k === '--niveau') o.niveau = v;
    else if (k === '--meme-monde') o.memeMonde = true;
    else if (k === '--plafond') o.plafond = Number(v);
    else throw new Error(`option inconnue : ${a}`);
  }
  if (!(o.seuil >= 0 && o.seuil <= 1)) throw new Error('--seuil entre 0 et 1');
  if (!(Number.isInteger(o.plafond) && o.plafond > 0)) throw new Error('--plafond : un nombre entier de requêtes');
  return o;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const o = lireOptions(process.argv.slice(2));
  const r = await lancer({ ...o, journal: (t) => console.log(t) });
  console.log(JSON.stringify({ ok: r.ok, chiffres: r.chiffres }, null, 2));
  for (const p of r.problemes) console.log(`PROBLÈME ${p.message}`);
  for (const p of r.avertissements || []) console.log(`avertissement ${p.message}`);
  process.exitCode = r.ok ? 0 : 1;
}

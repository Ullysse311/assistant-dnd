// Forge, couche QA6 : banc du connecteur MCP (lot 0, chantier forge-connecteur).
// Un serveur en mémoire sur un port libre, deux mondes (comptes français et anglais : joueur, autre joueur, MJ, MJ
// invité, invité, administrateur ; campagne active, archivée, modules éteints), puis :
//   1. conformité au protocole MCP par HTTP réel (mcp-protocole.mjs) ;
//   2. OAuth 2.1 de bout en bout (mcp-oauth.mjs) ;
//   3. chaque outil pour chaque rôle et chaque état de campagne (mcp-matrice.mjs, cas dans mcp-cas.mjs) : verdict
//      attendu, même verdict que la route REST équivalente, forme, langue, texte des membres entre <member_content> ;
//      un outil sans cas fait échouer la couche ;
//   4. affichages MCP Apps (ressources ui://) rendus dans un hôte simulé (mcp-apps.mjs) : « rien à vérifier » tant
//      que le connecteur n'en a aucun ; aux niveaux « version » et « nuit », le témoin garde le harnais en état ;
//   5. ressources et abonnements, questions pendant un outil (élicitation), vues réelles avec les données du monde
//      (mcp-ressources.mjs, lot 7) : rien de plus que l'outil, canaris du MJ jamais chez un joueur, FR et EN.
// Interface commune : voir refonte/fiches/lot0-commun.md. Seule : node test/forge/couches/qa6-connecteur.mjs
// [--niveau=chantier|version|nuit] [--filtre=<outil>] [--details].
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import { demarrer } from '../lib/mcp-serveur.mjs';
import { batirMonde, marqueurs } from '../lib/mcp-monde.mjs';
import { verifierProtocole } from '../lib/mcp-protocole.mjs';
import { verifierOAuth } from '../lib/mcp-oauth.mjs';
import { lancerMatrice } from '../lib/mcp-matrice.mjs';
import { verifierAffichages } from '../lib/mcp-apps.mjs';
import { verifierRessources } from '../lib/mcp-ressources.mjs';

export const couche = { code: 'QA6', nom: { fr: 'Banc du connecteur', en: 'Connector bench' }, niveaux: ['chantier', 'version', 'nuit'] };

/**
 * @param {{ racine?: string, niveau?: string, journal?: (texte: string) => void, filtre?: string }} o
 * @returns {Promise<{ ok: boolean, chiffres: Record<string, number>, problemes: { message: string, ou?: string }[], couvre: string[], infos: { message: string, ou?: string }[] }>}
 */
export async function lancer({ niveau = 'chantier', journal = () => {}, filtre } = {}) {
  const t0 = Date.now();
  /** @type {{ message: string, ou?: string }[]} */
  const problemes = [];
  /** @type {{ message: string, ou?: string }[]} */
  const infos = [];
  /** @type {Record<string, number>} */
  const chiffres = {};
  const couvre = new Set();
  /** Une étape qui plante devient un problème ; les suivantes continuent. */
  const etape = async (nom, fn) => {
    const t = Date.now();
    try { return await fn(); } catch (e) {
      problemes.push({ message: `QA6 ${nom} : arrêt inattendu — ${String(e?.stack || e).split('\n').slice(0, 4).join(' ')}`, ou: `qa6:${nom}` });
      return null;
    } finally { journal(`QA6 ${nom} : ${((Date.now() - t) / 1000).toFixed(1)} s`); }
  };

  const srv = await demarrer();
  try {
    const mk = marqueurs();
    const mondes = await etape('mondes', async () => {
      const [fr, en] = await Promise.all([batirMonde(srv, 'fr', mk), batirMonde(srv, 'en', mk)]);
      return { fr, en };
    });
    if (!mondes) return { ok: false, chiffres, problemes, couvre: [], infos };
    const { fr, en } = mondes;

    let outils = [];
    const proto = await etape('protocole', () => verifierProtocole({ base: srv.base, fr, en }));
    if (proto) {
      problemes.push(...proto.problemes);
      chiffres.protocoleVerifications = proto.chiffres.verifications;
      chiffres.protocoleReussies = proto.chiffres.reussies;
      chiffres.outils = proto.chiffres.outils;
      chiffres.modeles = proto.chiffres.modeles;
      for (const k of proto.couvre) couvre.add(k);
      outils = proto.outils;
    }
    if (!outils.length) outils = (await fr.m.mj.listTools()).tools; // la liste brute a échoué : celle du SDK

    const oauth = await etape('OAuth', () => verifierOAuth(srv, { admin: fr.u.admin }));
    if (oauth) {
      problemes.push(...oauth.problemes);
      chiffres.oauthVerifications = oauth.chiffres.verifications;
      chiffres.oauthReussies = oauth.chiffres.reussies;
    }

    const mat = await etape('matrice', () => lancerMatrice({ mondes: [fr, en], outils, journal, filtre }));
    if (mat) {
      problemes.push(...mat.problemes);
      infos.push(...mat.infos);
      for (const [k, v] of Object.entries(mat.chiffres)) chiffres[k] = v;
      for (const k of mat.couvre) couvre.add(k);
    }

    const apps = await etape('MCP Apps', () => verifierAffichages({ base: srv.base, fr, en, outils, temoin: niveau === 'version' || niveau === 'nuit' }));
    if (apps) {
      problemes.push(...apps.problemes);
      chiffres.ressourcesUi = apps.chiffres.ressourcesUi;
      chiffres.affichagesRendus = apps.chiffres.rendus;
      chiffres.temoinRendu = apps.chiffres.temoin;
      for (const k of apps.couvre) couvre.add(k);
      if (apps.rienAVerifier) {
        chiffres.mcpAppsRienAVerifier = 1;
        infos.push({ message: 'MCP Apps : rien à vérifier (aucune ressource ui:// ; le premier affichage viendra avec IA1)', ou: 'mcp-apps' });
        journal('QA6 MCP Apps : rien à vérifier (aucune ressource ui://)');
      }
    }

    // lot 7 (mcp-apps-ressources) : ressources et abonnements, questions pendant un outil, vues réelles (données du monde)
    const lot7 = await etape('ressources et vues', () => verifierRessources({ srv, fr, en, mk }));
    if (lot7) {
      problemes.push(...lot7.problemes);
      chiffres.ressourcesVerifications = lot7.chiffres.verifications;
      chiffres.ressourcesReussies = lot7.chiffres.reussies;
      chiffres.ressourcesLues = lot7.chiffres.ressourcesLues;
      chiffres.vuesReellesRendues = lot7.chiffres.vuesRendues;
      chiffres.questionsPosees = lot7.chiffres.questions;
      chiffres.avisAbonnement = lot7.chiffres.avis;
      for (const k of lot7.couvre) couvre.add(k);
    }
  } finally {
    await srv.fermer();
  }
  chiffres.infos = infos.length;
  chiffres.dureeMs = Date.now() - t0;
  return { ok: problemes.length === 0, chiffres, problemes, couvre: [...couvre].sort(), infos };
}

// Lancement seul, en attendant le lanceur (scripts/forge.mjs) : résumé, problèmes, code de sortie.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (n) => process.argv.slice(2).find((a) => a.startsWith(`--${n}=`))?.split('=').slice(1).join('=');
  const details = process.argv.includes('--details');
  const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const r = await lancer({ racine, niveau: arg('niveau') || 'chantier', filtre: arg('filtre'), journal: (t) => console.log(`  ${t}`) });
  console.log(`\n${couche.code} ${couche.nom.fr} : ${r.ok ? 'OK' : `${r.problemes.length} problème(s)`}`);
  console.log(Object.entries(r.chiffres).map(([k, v]) => `${k}=${v}`).join(' '));
  console.log(`couvre : ${r.couvre.length} élément(s) (${r.couvre.filter((k) => k.startsWith('outil:')).length} outils, ${r.couvre.filter((k) => k.startsWith('prompt:')).length} modèles)`);
  for (const p of r.problemes) console.log(`✗ ${p.message}${p.ou ? `  [${p.ou}]` : ''}`);
  const montrees = details ? r.infos : r.infos.slice(0, 5);
  for (const p of montrees) console.log(`· ${p.message}`);
  if (montrees.length < r.infos.length) console.log(`· … ${r.infos.length - montrees.length} autre(s) remarque(s) non bloquante(s) (--details)`);
  process.exitCode = r.ok ? 0 : 1;
}

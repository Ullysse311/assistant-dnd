// Forge, couche QA9 « Affichage » (3.0, chantier qa9-vitesse). Sur un client assemblé dans le rapport (web/dist n'est
// pas touché) :
// - budget de poids par écran : socle (ce que la page d'accueil télécharge avant tout : code, feuille commune, amorce,
//   textes du socle, feuille de thème la plus lourde), noyau de campagne, et chaque écran à la demande (son code, sa feuille, ses textes), d'après le
//   manifeste des paquets de dist/index.html et dist/build.json ; plafonds dans BUDGETS (octets non compressés) ;
// - la partie navigateur (test/forge/lib/affichage.py, Playwright) : captures de chaque écran par langue, largeur et
//   thème comparées au pixel aux références (planche avant/après dans le rapport), accessibilité étendue (règles maison,
//   arbre d'accessibilité des parcours clés), images par seconde, tâches longues, mémoire après 200 navigations,
//   impression et PDF, redémarrage hors ligne, moteurs de navigateur.
// Niveau chantier : les deux thèmes les plus difficiles (contraste calculé, catalogue/dimensions.mjs), une couverture
// par paires langue × largeur × thème sur tous les écrans, le compte d'un joueur ; niveau version : la même couverture
// complète, plus chaque autre thème à chaque largeur sur les écrans clés, joueur et MJ. Les références se prennent à part (affichage.py --references), jamais par la Forge.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { themesDifficiles, themes as themesDesFichiers } from '../catalogue/dimensions.mjs';

/** Parties de la partie navigateur (test/forge/lib/affichage.py), dans l'ordre du passage par défaut. */
export const PARTIES = ['captures', 'acces', 'perf', 'impression', 'horsligne', 'moteurs'];

// 4.3 (Forge express) : la mesure des images par seconde (perf) est sensible à la charge de la machine ; quand la Forge
// lance plusieurs couches en même temps, elle passe à part, dans la phase calme (scripts/forge.mjs, `calme`)
export const couche = { code: 'QA9', nom: { fr: 'Affichage', en: 'Display' }, niveaux: ['chantier', 'version', 'nuit'], parties: PARTIES, calme: ['perf'] };

/**
 * Nombre de processus de captures (4.3) : QA9_OUVRIERS s'il est donné, sinon un par cœur (quatre au plus) ; un
 * ouvrier = un navigateur et un serveur. @param {Record<string, string|undefined>} [env] @param {number} [coeurs]
 */
export function ouvriersQa9(env = process.env, coeurs = os.cpus().length) {
  const n = Number(env.QA9_OUVRIERS);
  return Number.isInteger(n) && n >= 1 ? Math.min(n, 16) : Math.max(1, Math.min(4, coeurs));
}

/** Plafonds de poids (octets, non compressés). socle : avant tout écran ; noyau : écrans courants ; vue : un écran à la demande. */
// Mesuré en 3.0 (chantier qa9-vitesse) : socle 522 Ko, noyau 1821 Ko, écran à la demande le plus lourd 291 Ko (carte),
// 2634 Ko pour la carte avec socle et noyau ; marge d'environ 10 % (à revoir à la fusion d'un lot qui ajoute du style).
// 3.1 (intégration du lot 6) : noyau 2066 Ko, carte 2989 Ko avec socle et noyau (déjà 2026 et 2911 Ko avant le lot 6 :
// lots 4 et 5, combat en direct, écran de table, fiche, journal ; puis lumière du monde, recherche, carte vivante, chargés
// à la demande pour l'essentiel). Plafonds relevés d'environ 6 % au-dessus de ces mesures, par décision d'intégration ;
// le socle (ce que tout visiteur télécharge d'abord) garde le sien. Piste pour redescendre : sortir du noyau les parcours
// de la fiche et du sac (_g1-flows.js, _espace-flows.js : 77 Ko), aujourd'hui importés en direct par plusieurs écrans.
export const BUDGETS = { socle: 600 * 1024, noyau: 2200 * 1024, vue: 400 * 1024, ecran: 3150 * 1024 };

/** Manifeste des paquets glissé dans index.html par scripts/build.mjs (null s'il manque). */
export function manifesteDe(html) {
  const m = /<script type="application\/json" id="gdg-paquets">([\s\S]*?)<\/script>/.exec(html);
  try { return m ? JSON.parse(m[1]) : null; } catch { return null; }
}

/**
 * Poids de chaque étage d'un client assemblé : { socle, noyau, vues: { id: octets }, ecrans: { id: socle + noyau + vue },
 * fichiers manquants }. lang : langue des textes comptés.
 */
export function poids(dist, lang = 'fr') {
  const taille = (f) => { try { return fs.statSync(path.join(dist, f)).size; } catch { manquants.push(f); return 0; } };
  const manquants = [];
  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const b = JSON.parse(fs.readFileSync(path.join(dist, 'build.json'), 'utf8'));
  const m = manifesteDe(html);
  const amorce = /<script src="dist\/(chunks\/amorce-[\w-]+\.js)"/.exec(html)?.[1];
  const somme = (l) => [...new Set(l.filter(Boolean))].reduce((s, f) => s + taille(f), 0);
  const textes = (z) => m?.textes?.[lang]?.[z];
  // la feuille du thème actif part avec le socle : on compte la plus lourde (un fichier par thème ou par famille)
  const theme = Math.max(0, ...Object.values(m?.themes || {}).map((l) => [...new Set(l)].reduce((s, f) => s + taille(f), 0)));
  // 4.0 (poids) : toutes les feuilles que index.html pose d'emblée (app.css et sa fin : composants, correspondance)
  const feuillesSocle = [...html.matchAll(/<link rel="stylesheet" href="dist\/([^"]+\.css)"/g)].map((x) => x[1]);
  const socle = somme([b.entry, ...(b.preload || []), 'app.css', ...feuillesSocle, amorce, textes('socle')]) + theme;
  const noyau = somme([...(m?.noyau?.js || []), ...(m?.noyau?.css || []), textes('noyau')]);
  const vues = {};
  const ecrans = {};
  for (const [id, v] of Object.entries(m?.vues || {})) {
    vues[id] = somme([...(v.js || []), ...(v.css || []), textes(id)]);
    ecrans[id] = socle + (v.public ? 0 : noyau) + vues[id];
  }
  return { socle, theme, noyau, vues, ecrans, manquants, avecManifeste: !!m };
}

/** Écarts aux plafonds : [{ message }]. */
export function horsBudget(p, budgets = BUDGETS) {
  const ko = (n) => `${Math.round(n / 1024)} Ko`;
  const out = [];
  if (!p.avecManifeste) out.push({ message: 'manifeste des paquets absent de dist/index.html : client non découpé' });
  if (p.socle > budgets.socle) out.push({ message: `socle de ${ko(p.socle)} (plafond ${ko(budgets.socle)})` });
  if (p.noyau > budgets.noyau) out.push({ message: `noyau de campagne de ${ko(p.noyau)} (plafond ${ko(budgets.noyau)})` });
  for (const [id, n] of Object.entries(p.vues)) if (n > budgets.vue) out.push({ message: `écran « ${id} » : ${ko(n)} à lui seul (plafond ${ko(budgets.vue)})` });
  for (const [id, n] of Object.entries(p.ecrans)) if (n > budgets.ecran) out.push({ message: `écran « ${id} » : ${ko(n)} avec le socle et le noyau (plafond ${ko(budgets.ecran)})` });
  for (const f of p.manquants) out.push({ message: `fichier du manifeste absent : ${f}` });
  return out;
}

/** Identifiants des thèmes (core/theme.js, THEMES), pour le niveau version. */
export function tousLesThemes(racine) {
  const src = fs.readFileSync(path.join(racine, 'web/src/core/theme.js'), 'utf8');
  const bloc = /export const THEMES = \[([\s\S]*?)\n\];/.exec(src)?.[1] || '';
  const ids = [...bloc.matchAll(/\{\s*id:\s*'([\w-]+)'/g)].map((x) => x[1]);
  return ids.length ? ids : themesDesFichiers(racine).map((t) => t.id); // repli : un thème par feuille de web/src/themes
}

/**
 * Options 4.3 (Forge express) : `dist` (client déjà assemblé par l'étape BUILD : ni assemblé de nouveau, ni effacé),
 * `parties` (liste ou texte « a,b » : parties de la partie navigateur), `suite` (second passage de la même Forge, par
 * exemple la perf dans la phase calme : le dossier qa9 et le budget de poids du premier passage sont gardés ; résultat
 * dans qa9-<parties>.json), `ouvriers` (processus de captures, ouvriersQa9 par défaut).
 * @param {{ racine: string, niveau?: string, journal?: (t: string) => void, rapport?: string, sansNavigateur?: boolean, parties?: string|string[], dist?: string, suite?: boolean, ouvriers?: number }} o
 * @returns {Promise<{ ok: boolean, chiffres: Record<string, number>, problemes: { message: string, ou?: string, bloque?: boolean }[], avertissements: { message: string, ou?: string }[], couvre: string[], details: { captures: object[] } }>}
 */
export async function lancer({ racine, niveau = 'chantier', journal = () => {}, rapport, sansNavigateur = false, parties = '', dist: distDonne = '', suite = false, ouvriers = 0 }) {
  const t0 = Date.now();
  const dossierRapport = rapport || path.join(racine, 'forge-rapport');
  const sortie = path.join(dossierRapport, 'qa9');
  const liste = (Array.isArray(parties) ? parties : String(parties || '').split(',')).map((x) => x.trim()).filter(Boolean);
  const suffixe = suite ? `-${liste.join('-') || 'suite'}` : '';
  if (!suite) fs.rmSync(sortie, { recursive: true, force: true });
  fs.mkdirSync(sortie, { recursive: true });
  const problemes = [];
  const avertissements = [];
  const chiffres = {};
  const couvre = [];
  let captures = [];
  // client assemblé à part (le même code que les scénarios) ; 4.3 : celui de l'étape BUILD s'il est donné
  const donne = !!distDonne && fs.existsSync(path.join(distDonne, 'index.html'));
  const dist = donne ? distDonne : path.join(sortie, `dist${suffixe}`);
  if (!donne) {
    journal('QA9 : assemblage du client dans le rapport');
    const b = spawnSync('node', ['scripts/build.mjs'], { cwd: racine, env: { ...process.env, GDG_DIST: dist }, encoding: 'utf8', timeout: 5 * 60_000 });
    if (b.status !== 0) {
      problemes.push({ message: `assemblage du client en échec : ${(b.stderr || b.stdout || '').slice(-300)}`, ou: 'scripts/build.mjs' });
      return { ok: false, chiffres, problemes, avertissements, couvre, details: { captures } };
    }
  } else journal(`QA9 : client assemblé par l'étape BUILD (${path.relative(racine, dist) || dist})`);
  // budget de poids par écran (une fois par Forge : pas au second passage)
  if (!suite) {
    const p = poids(dist, 'fr');
    Object.assign(chiffres, {
      socle_ko: Math.round(p.socle / 1024), theme_max_ko: Math.round(p.theme / 1024), noyau_ko: Math.round(p.noyau / 1024),
      vue_max_ko: Math.round(Math.max(0, ...Object.values(p.vues)) / 1024), ecran_max_ko: Math.round(Math.max(0, ...Object.values(p.ecrans)) / 1024),
      ecrans_a_la_demande: Object.keys(p.vues).length,
    });
    for (const x of horsBudget(p)) problemes.push({ ...x, ou: 'test/forge/couches/qa9-affichage.mjs (BUDGETS)' });
    journal(`QA9 budget : socle ${chiffres.socle_ko} Ko, noyau ${chiffres.noyau_ko} Ko, écran à la demande le plus lourd ${chiffres.vue_max_ko} Ko`);
  }
  // partie navigateur
  if (!sansNavigateur) {
    const difficiles = themesDifficiles(2, racine);
    const themes = niveau === 'version' || niveau === 'nuit' ? [...new Set([...difficiles, ...tousLesThemes(racine)])] : difficiles;
    const n = ouvriers || ouvriersQa9();
    const resultat = `qa9${suffixe}.json`;
    const args = [path.join(racine, 'test/forge/lib/affichage.py'), `--sortie=${sortie}`, `--niveau=${niveau}`, `--dist=${dist}`, `--ouvriers=${n}`, `--resultat=${resultat}`];
    if (liste.length) args.push(`--parties=${liste.join(',')}`);
    journal(`QA9 navigateur${liste.length ? ` (${liste.join(', ')})` : ''} : python3 test/forge/lib/affichage.py, ${n} ouvrier(s) de captures (thèmes ${themes.join(', ')})`);
    const r = spawnSync('python3', args, {
      cwd: racine, encoding: 'utf8', timeout: (niveau === 'chantier' ? 25 : 100) * 60_000,
      env: { ...process.env, QA9_THEMES: themes.join(','), QA9_DIFFICILES: difficiles.join(','), LOG_LEVEL: 'warn' }, maxBuffer: 64 * 1024 * 1024,
    });
    const out = `${r.stdout || ''}\n${r.stderr || ''}`;
    fs.writeFileSync(path.join(sortie, `journal${suffixe}.txt`), out);
    for (const l of out.split('\n').filter((x) => /^QA9 /.test(x))) journal(`  ${l.trim()}`);
    const fichier = path.join(sortie, resultat);
    if (/No module named ['"]?(playwright|PIL)/.test(out)) {
      avertissements.push({ message: 'Playwright ou Pillow absent : partie navigateur sautée', ou: 'test/forge/lib/affichage.py' });
    } else if (!fs.existsSync(fichier)) {
      problemes.push({ message: `partie navigateur sans résultat (code ${r.status}${r.signal ? `, ${r.signal}` : ''}) : ${out.slice(-400)}`, ou: 'test/forge/lib/affichage.py' });
    } else {
      const res = JSON.parse(fs.readFileSync(fichier, 'utf8'));
      problemes.push(...res.problemes);
      avertissements.push(...res.avertissements);
      Object.assign(chiffres, res.chiffres);
      couvre.push(...res.couvre);
      // chemins relatifs au rapport (rapport.html est à sa racine)
      captures = res.captures.map((c) => ({ ...c, avant: `qa9/${c.avant}`, apres: `qa9/${c.apres}`, diff: `qa9/${c.diff}` }));
    }
  }
  // le client assemblé ici ne sert plus (le rapport garde captures, différences et planche) ; celui de BUILD reste
  if (!donne) fs.rmSync(dist, { recursive: true, force: true });
  chiffres[suite ? `secondes${suffixe.replace(/-/g, '_')}` : 'secondes'] = Math.round((Date.now() - t0) / 1000);
  chiffres[suite ? `problemes${suffixe.replace(/-/g, '_')}` : 'problemes'] = problemes.length;
  return { ok: !problemes.some((x) => x.bloque !== false), chiffres, problemes, avertissements, couvre: [...new Set(couvre)], details: { captures } };
}

// ---- lancement seul : node test/forge/couches/qa9-affichage.mjs [--niveau=chantier|version] [--sans-navigateur] [--parties=…] [--rapport=<dossier>] [--ouvriers=N]
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (n, d) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=').slice(1).join('=') ?? d;
  const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const res = await lancer({ racine, niveau: arg('niveau', 'chantier'), journal: (t) => console.log(t), rapport: arg('rapport'), sansNavigateur: process.argv.includes('--sans-navigateur'), parties: arg('parties', ''), ouvriers: Number(arg('ouvriers', 0)) || 0 });
  for (const x of res.problemes) console.log(`${x.bloque === false ? '·' : '✗'} ${x.message}${x.ou ? `  (${x.ou})` : ''}`);
  for (const x of res.avertissements) console.log(`! ${x.message}`);
  console.log(JSON.stringify(res.chiffres, null, 2));
  console.log(res.ok ? 'QA9 : vert' : 'QA9 : rouge');
  process.exit(res.ok ? 0 : 1);
}

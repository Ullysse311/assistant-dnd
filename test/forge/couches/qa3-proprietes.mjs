// Forge, couche QA3 « Moteur de règles par propriétés et mutation » (3.1, lot 5).
// 1. Propriétés : des fiches valides tirées au hasard (lib/qa3-generateur.mjs : classes, sous-classes, niveaux 1 à 20,
//    espèces, historiques, toutes les versions de règles), puis des gestes au hasard ; invariants (lib/qa3-proprietes.mjs) :
//    PV jamais au-dessus du maximum, mêmes nombres en français et en anglais, sauvegarder puis relire donne la même fiche,
//    annuler rend l'état exact (journal BK4), aucune exception, emplacements de sorts jamais négatifs.
// 2. Les mêmes fiches à travers le vrai serveur (lib/qa3-serveur.mjs) : journal reconstruit exact, annuler, rétablir.
// 3. Mutation (lib/qa3-mutation.mjs) : le moteur altéré sur une copie, un test doit échouer ; objectif 85 % de mutants
//    tués sur shared/rules ; rapport des survivants (QA3-mutation.md dans le dossier du rapport). Sous l'objectif : un
//    avertissement (pas un échec) ; une propriété qui tombe, elle, fait échouer la couche.
// Niveaux : chantier (quelques centaines de fiches, un échantillon de mutants), version (plus), nuit (mutation complète
// dans un budget de temps). La graine de départ est affichée ; un problème donne la sienne :
//   node test/forge/couches/qa3-proprietes.mjs --graine=<n> --fiches=1        (rejoue une fiche et ses gestes)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { donnees } from '../lib/qa3-generateur.mjs';
import { proprietes } from '../lib/qa3-proprietes.mjs';
import { proprietesServeur } from '../lib/qa3-serveur.mjs';
import { passageMutation } from '../lib/qa3-mutation.mjs';

export const couche = { code: 'QA3', nom: { fr: 'Moteur de règles par propriétés et mutation', en: 'Rules engine: properties and mutation' }, niveaux: ['chantier', 'version', 'nuit'], ordre: 40 };

/** Réglages par niveau : fiches et gestes (propriétés), fiches par le serveur, mutants (0 : tous), budget, copies. */
export const REGLAGES = {
  chantier: { fiches: 300, gestes: 25, serveur: 16, gestesServeur: 10, mutants: 30, budgetMin: 6, travailleurs: 1 },
  version: { fiches: 600, gestes: 30, serveur: 40, gestesServeur: 12, mutants: 150, budgetMin: 25, travailleurs: 1 },
  nuit: { fiches: 2000, gestes: 40, serveur: 100, gestesServeur: 15, mutants: 0, budgetMin: 180, travailleurs: 2 },
};
export const OBJECTIF_MUTATION = 85;

/** Graine de départ : fixe aux niveaux chantier et version (rejouable), celle du jour la nuit (de nouvelles fiches). */
export const graineDepart = (niveau, at = new Date()) => (niveau === 'nuit' ? Number(at.toISOString().slice(0, 10).replace(/-/g, '')) * 1000 : 1);

/** Rapport des survivants, lisible (Markdown). */
export function rapportMutation(m, { niveau, graine } = {}) {
  const l = [`# QA3 : mutation du moteur de règles (${niveau || '?'})`, ''];
  l.push(`Mutants possibles : ${m.total} ; tirés : ${m.tires} (graine ${graine ?? '?'}) ; lancés : ${m.lances} ; tués : ${m.tues} (dont ${m.tuesDelai} par délai) ; survivants : ${m.survivants} ; non couverts : ${m.nonCouverts} ; invalides : ${m.invalides} ; pas lancés (budget) : ${m.pasLances}.`);
  l.push('', `**Score : ${m.score} %** (objectif ${OBJECTIF_MUTATION} %), en ${Math.round(m.ms / 1000)} s.`, '');
  l.push('| Fichier | Lancés | Tués | Score |', '| --- | --- | --- | --- |');
  for (const [f, x] of Object.entries(m.parFichier || {})) if (x.lances) l.push(`| ${f} | ${x.lances} | ${x.tues} | ${x.score} % |`);
  l.push('', '## Survivants', '');
  if (!m.rescapes?.length) l.push('Aucun.');
  for (const x of m.rescapes || []) l.push(`- ${x.fichier}:${x.ligne} (${x.genre}${x.etat === 'non-couvert' ? ', aucun test n’y passe' : ''}) \`${x.avant}\` → \`${x.apres}\` : \`${x.code.replace(/`/g, "'")}\``);
  return `${l.join('\n')}\n`;
}

/**
 * @param {{ racine: string, niveau?: string, journal?: (t: string) => void, rapport?: string, graine?: number, fiches?: number, gestes?: number, serveur?: number, mutants?: number, sansMutation?: boolean }} o
 */
export async function lancer({ racine, niveau = 'chantier', journal = () => {}, rapport, graine, fiches, gestes, serveur, mutants, sansMutation = false } = {}) {
  const R = { ...(REGLAGES[niveau] || REGLAGES.chantier) };
  if (fiches != null) R.fiches = fiches;
  if (gestes != null) R.gestes = gestes;
  if (serveur != null) R.serveur = serveur;
  if (mutants != null) R.mutants = mutants;
  const g0 = graine ?? graineDepart(niveau);
  const problemes = [], avertissements = [];
  const d = donnees(racine);
  const t0 = Date.now();
  // 1. propriétés
  const actions = new Set(), faites = new Set();
  let nGestes = 0, nRefus = 0;
  const parVersion = {};
  const vus = new Map();
  for (let i = 0; i < R.fiches; i++) {
    const g = g0 + i;
    const r = proprietes(g, d, { gestes: R.gestes, actions });
    nGestes += r.gestes; nRefus += r.refus;
    if (r.recette) parVersion[r.recette.ruleset] = (parVersion[r.recette.ruleset] || 0) + 1;
    for (const p of r.problemes) {
      // un même défaut (règle, geste, message sans les nombres) n'est rapporté qu'une fois, avec sa première graine
      const cle = `${p.regle}|${p.action || ''}|${p.message.replace(/[\d.-]+/g, '#')}`;
      if (vus.has(cle)) { vus.get(cle).fois++; continue; }
      const pb = { message: `${p.regle} : ${p.message}${p.action ? ` — geste ${p.etape} « ${p.action} » ${JSON.stringify(p.args)}` : ''} (graine ${p.graine})`, ou: 'shared/rules', fois: 1 };
      vus.set(cle, pb); problemes.push(pb);
    }
    if ((i + 1) % 100 === 0) journal(`QA3 : ${i + 1} / ${R.fiches} fiches (${Math.round((Date.now() - t0) / 1000)} s)`);
  }
  for (const p of problemes) if (p.fois > 1) p.message += ` ; ${p.fois} fois en tout`;
  // les actions vraiment faites au moins une fois (un refus ne compte pas) : relues dans le second passage léger
  for (const a of actions) faites.add(a);
  const msProps = Date.now() - t0;
  journal(`QA3 : propriétés : ${R.fiches} fiches (graines ${g0} à ${g0 + R.fiches - 1}), ${nGestes} gestes faits, ${nRefus} refusés par les règles, ${problemes.length} problème(s), ${Math.round(msProps / 1000)} s`);
  // 2. à travers le serveur
  const t1 = Date.now();
  const sv = await proprietesServeur({ racine, d, graines: Array.from({ length: R.serveur }, (_, i) => g0 + i), gestes: R.gestesServeur, journal: () => {} });
  for (const p of sv.problemes) problemes.push({ message: `${p.regle} : ${p.message} (graine ${p.graine})`, ou: 'server/services/journal-fiche.js' });
  journal(`QA3 : serveur : ${sv.fiches} fiches, ${sv.gestes} gestes, ${sv.etats} états reconstruits, ${sv.annules} annulations, ${sv.retablis} rétablissements, ${sv.problemes.length} problème(s), ${Math.round((Date.now() - t1) / 1000)} s`);
  // 3. mutation
  let m = null;
  if (!sansMutation && R.mutants >= 0) {
    m = await passageMutation({ racine, echantillon: R.mutants, graine: g0 + 20261208, budgetMs: R.budgetMin * 60000, travailleurs: R.travailleurs, journal });
    journal(`QA3 : mutation : ${m.lances} mutants lancés sur ${m.total}, ${m.tues} tués, score ${m.score} % (objectif ${OBJECTIF_MUTATION} %), ${m.survivants + m.nonCouverts} survivant(s)`);
    if (m.testsRouges.length) problemes.push({ message: `tests déjà rouges avant mutation : ${m.testsRouges.join(', ')}`, ou: 'test/shared' });
    if (m.lances && m.score < OBJECTIF_MUTATION) avertissements.push({ message: `mutation : ${m.score} % de mutants tués (objectif ${OBJECTIF_MUTATION} %, ${R.mutants ? `échantillon de ${m.lances}` : `${m.lances} lancés`}) ; survivants dans QA3-mutation.md`, ou: 'shared/rules' });
    if (rapport) {
      fs.mkdirSync(rapport, { recursive: true });
      fs.writeFileSync(path.join(rapport, 'QA3-mutation.md'), rapportMutation(m, { niveau, graine: g0 + 20261208 }));
      fs.writeFileSync(path.join(rapport, 'QA3-mutation.json'), JSON.stringify(m, null, 1));
    }
  }
  const couvre = [...faites].sort().map((a) => `action:${a}`);
  return {
    ok: !problemes.length,
    chiffres: {
      graine: g0, fiches: R.fiches, gestes: nGestes, refus: nRefus, ...Object.fromEntries(Object.entries(parVersion).map(([k, v]) => [`fiches_${k}`, v])),
      fiches_serveur: sv.fiches, gestes_serveur: sv.gestes, etats_reconstruits: sv.etats, annulations: sv.annules,
      ...(m ? { mutants: m.total, mutants_lances: m.lances, mutants_tues: m.tues, mutants_survivants: m.survivants, mutants_non_couverts: m.nonCouverts, score_mutation: m.score } : {}),
      problemes: problemes.length,
    },
    problemes,
    avertissements,
    couvre,
    ...(m ? { details: { mutation: { score: m.score, objectif: OBJECTIF_MUTATION, parFichier: m.parFichier, survivants: m.rescapes.slice(0, 60) } } } : {}),
  };
}

// ---- lancement seul : node test/forge/couches/qa3-proprietes.mjs [--niveau=chantier] [--graine=n] [--fiches=n] [--gestes=n]
//      [--serveur=n] [--mutants=n] [--sans-mutation] [--rapport=<dossier>]
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (n, d) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=').slice(1).join('=') ?? d;
  const nb = (n) => (arg(n) != null ? Number(arg(n)) : undefined);
  const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const niveau = arg('niveau', 'chantier');
  const dossier = arg('rapport');
  const res = await lancer({ racine, niveau, journal: (t) => console.log(t), rapport: dossier, graine: nb('graine'), fiches: nb('fiches'), gestes: nb('gestes'), serveur: nb('serveur'), mutants: nb('mutants'), sansMutation: process.argv.includes('--sans-mutation') });
  for (const p of res.problemes) console.log(`✗ ${p.message}${p.ou ? `  (${p.ou})` : ''}`);
  for (const p of res.avertissements) console.log(`· ${p.message}`);
  console.log(JSON.stringify(res.chiffres, null, 2));
  if (dossier) fs.writeFileSync(path.join(dossier, 'QA3.json'), JSON.stringify({ couche, niveau, ...res }, null, 2));
  console.log(res.ok ? 'QA3 : vert' : 'QA3 : rouge');
  process.exit(res.ok ? 0 : 1);
}

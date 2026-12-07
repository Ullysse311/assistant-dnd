// La Forge, couche QA1 : catalogue des cas d'usage. Échoue si un élément du code (route, outil, prompt, écran, action du
// moteur, type d'entrée, module, clé d'aide) n'appartient à aucun cas, ou si un cas cite un élément ou une référence
// qui n'existe pas. Compte, par genre d'élément : éléments, cas, couverts par au moins un test, non couverts.
// Les cas « en attente » (questions ouvertes) sont montrés dans le rapport sans faire échouer la couche.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { inventaire, GENRES } from '../lib/inventaire.mjs';
import { chargerCatalogue, verifierCatalogue } from '../lib/catalogue.mjs';
import { tracesStatiques, tracesExecution, reunir, referenceExiste } from '../lib/traces.mjs';
import { codeDeFichier } from '../lib/couches-prevues.mjs';

export const couche = {
  code: 'QA1',
  nom: { fr: "Catalogue des cas d'usage", en: 'Use-case catalogue' },
  niveaux: ['eclair', 'chantier', 'version', 'nuit'],
  ordre: 90, // après les autres couches : leurs `couvre` comptent dans la couverture
};

/** Couvertures connues : celles des couches de ce passage, sinon les dernières gardées (forge-rapport/couvertures.json). */
function couverturesConnues(rapport, fournies) {
  const fichier = rapport ? path.join(rapport, 'couvertures.json') : null;
  const gardees = fichier && fs.existsSync(fichier) ? JSON.parse(fs.readFileSync(fichier, 'utf8')).couches || {} : {};
  const out = {};
  for (const [code, v] of Object.entries(gardees)) out[code] = v.couvre || [];
  for (const [code, v] of Object.entries(fournies || {})) out[code] = v;
  return out;
}

export async function lancer({ racine, journal = () => {}, rapport = path.join(racine, 'forge-rapport'), couvertures, dossierCouches, dossierCatalogue } = {}) {
  journal('inventaire du code…');
  const inv = await inventaire(racine);
  journal(GENRES.map((g) => `${inv.chiffres[g]} ${g}`).join(', '));
  const catalogue = await chargerCatalogue(racine, dossierCatalogue);
  const execution = tracesExecution(path.join(rapport, 'traces-unitaires.json'));
  const traces = reunir(tracesStatiques(racine, inv), execution.traces);
  journal(execution.info ? `traces d’exécution des tests unitaires : ${execution.info.fichiers} fichiers (npm test du ${execution.info.date || '?'}${execution.info.maj ? `, mis à jour le ${execution.info.maj}` : ''})` : 'pas de traces d’exécution (forge-rapport/traces-unitaires.json) : routes comptées d’après le texte des tests seulement');
  const dc = dossierCouches || path.join(racine, 'test', 'forge', 'couches');
  const couchesPresentes = new Set(fs.existsSync(dc) ? fs.readdirSync(dc).map(codeDeFichier).filter(Boolean) : []);
  const r = verifierCatalogue({ catalogue, inventaire: inv, existe: (ref) => referenceExiste(racine, ref), couchesPresentes, traces, couvertures: couverturesConnues(rapport, couvertures) });
  const chiffres = { elements: inv.elements.length, cas: r.nbCas, en_attente: r.enAttente.length };
  let couverts = 0;
  for (const g of GENRES) {
    const x = r.parGenre[g];
    couverts += x.couverts;
    Object.assign(chiffres, { [`${g}.elements`]: x.elements, [`${g}.cas`]: x.cas, [`${g}.couverts`]: x.couverts, [`${g}.non_couverts`]: x.nonCouverts });
  }
  chiffres.couverts = couverts;
  chiffres.non_couverts = inv.elements.length - couverts;
  for (const [k, n] of Object.entries(r.parCouche)) chiffres[`preuves.${k}`] = n;
  journal(`${r.nbCas} cas, ${couverts}/${inv.elements.length} éléments couverts, ${r.enAttente.length} en attente, ${r.problemes.length} problème(s)`);
  return {
    ok: r.problemes.length === 0,
    chiffres,
    problemes: r.problemes,
    avertissements: r.avertissements,
    couvre: [],
    details: {
      catalogue: {
        parGenre: r.parGenre,
        nonCouverts: r.nonCouverts,
        enAttente: r.enAttente.map((c) => ({ id: c.id, titre: c.titre?.fr, question: c.question, elements: c.elements })),
        domaines: catalogue.domaines,
        traces: execution.info,
      },
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = await lancer({ racine: process.cwd(), journal: (t) => console.log(`[QA1] ${t}`) });
  for (const p of r.problemes) console.log(`✗ ${p.message} (${p.ou})`);
  process.exit(r.ok ? 0 : 1);
}

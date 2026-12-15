// La Forge : les couches prévues (propositions QA1 à QA12, puis QA13 en 4.3) et ce que chaque niveau attend.
// Une couche est un module de test/forge/couches/<code>-<nom>.mjs, découvert par le lanceur (scripts/forge.mjs) ;
// une couche prévue mais absente est signalée, jamais fatale (les chantiers les ajoutent l'un après l'autre).
export const COUCHES_PREVUES = {
  QA1: { fr: "Catalogue des cas d'usage", en: 'Use-case catalogue' },
  QA2: { fr: 'Contrat statique', en: 'Static contract' },
  QA3: { fr: 'Moteur de règles par propriétés et mutation', en: 'Rules engine: properties and mutation' },
  QA4: { fr: "Contrat d'API", en: 'API contract' },
  QA5: { fr: 'Fuite zéro par canaris', en: 'Zero leak (canaries)' },
  QA6: { fr: 'Banc du connecteur', en: 'Connector bench' },
  QA7: { fr: 'Évaluations avec Claude', en: 'Evaluations with Claude' },
  QA8: { fr: 'Temps réel et concurrence', en: 'Real time and concurrency' },
  QA9: { fr: 'Affichage', en: 'Display' },
  QA10: { fr: 'Données et exploitation', en: 'Data and operations' },
  QA11: { fr: 'Sondes de production', en: 'Production probes' },
  QA12: { fr: 'Revue automatisée et porte de version', en: 'Automated review and release gate' },
  // 4.3 (chantier forge-express) : audit des dépendances et revue du connecteur Claude, la nuit
  QA13: { fr: 'Entretien et sécurité', en: 'Maintenance and security' },
};

/** Couches dont l'absence est signalée à chaque niveau (lot 0 ; un lot qui livre une couche l'ajoute ici). */
export const ATTENDUES = {
  eclair: ['QA1', 'QA2'],
  chantier: ['QA1', 'QA2', 'QA3', 'QA4', 'QA5', 'QA6', 'QA7', 'QA8', 'QA9', 'QA10'],
  version: ['QA1', 'QA2', 'QA3', 'QA4', 'QA5', 'QA6', 'QA7', 'QA8', 'QA9', 'QA10'],
  nuit: ['QA3', 'QA8', 'QA10', 'QA13'],
};

/** Code d'une couche d'après son fichier : « qa4-contrat-api.mjs » → « QA4 » (null si le nom ne suit pas la règle). */
export function codeDeFichier(nom) {
  const m = /^(qa\d+)-[a-z0-9-]+\.mjs$/i.exec(nom);
  return m ? m[1].toUpperCase() : null;
}

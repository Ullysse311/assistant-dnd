/* 3.1 (lot 7, IA1) : vue MCP Apps « fiche de règles » (outil srd_get) : bloc de statistiques d'un monstre (même rendu
   que l'écran Règles, _bloc-stats.js), ou le texte de la fiche. */
import { demarrerVue } from './_commun.js';
import { rendreRegle } from './_rendus.js';

const texteDe = (r) => (r?.content || []).filter((c) => c?.type === 'text').map((c) => c.text).join('\n\n');
demarrerVue({ nom: 'bloc-stats', rendre: ({ donnees, resultat, meta }) => rendreRegle(donnees, texteDe(resultat), meta?.style) });

/* 3.1 (lot 7, IA1) : vue MCP Apps « fiche de personnage » (outil get_character). */
import { demarrerVue } from './_commun.js';
import { rendreFiche } from './_rendus.js';

demarrerVue({ nom: 'fiche', rendre: ({ donnees }) => rendreFiche(donnees) });

/* 3.1 (lot 7, IA1) : vue MCP Apps « combat en cours » (outil get_combat). */
import { demarrerVue } from './_commun.js';
import { rendreCombat } from './_rendus.js';

demarrerVue({ nom: 'combat', rendre: ({ donnees }) => rendreCombat(donnees) });

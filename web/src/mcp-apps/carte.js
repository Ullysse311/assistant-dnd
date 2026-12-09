/* 3.1 (lot 7, IA1) : vue MCP Apps « carte » (outil get_map) : la carte dessinée par le moteur de l'appli
   (_carte-render.js), avec le brouillard tel que le serveur l'a appliqué pour le membre. */
import { demarrerVue } from './_commun.js';
import { rendreCarte } from './_rendus.js';

demarrerVue({ nom: 'carte', rendre: ({ donnees }) => rendreCarte(donnees) });

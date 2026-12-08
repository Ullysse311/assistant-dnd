/* 3.1 (lot 7 « Claude v4 », chantier mcp-apps-ressources) : vues riches du connecteur Claude (MCP Apps, IA1), affichées
   dans Claude sous la réponse d'un outil (préfixe mar.*). Chaque clé donne [français, anglais] : les deux dictionnaires
   ont toujours les mêmes clés. Anglais 100 % anglais. */
const P = (one, other) => ({ one, other });
const K = {
  // ---- commun
  'mar.attente': ['En attente de la réponse de l’outil…', 'Waiting for the tool result…'],
  'mar.erreur': ['L’outil a répondu par une erreur : son texte est dans la réponse de Claude.', 'The tool returned an error: its text is in Claude’s reply.'],
  'mar.annule': ['Appel annulé.', 'Call cancelled.'],
  'mar.vide': ['Rien à afficher ici : la réponse de Claude contient le détail.', 'Nothing to show here: Claude’s reply has the details.'],
  'mar.source': ['Grimoire de la Guilde', 'Grimoire de la Guilde'],
  // ---- fiche
  'mar.fiche.pv': ['Points de vie', 'Hit Points'],
  'mar.fiche.temp': ['+{n} temp.', '+{n} temp'],
  'mar.fiche.ca': ['CA', 'AC'],
  'mar.fiche.init': ['Initiative', 'Initiative'],
  'mar.fiche.vitesse': ['Vitesse', 'Speed'],
  'mar.fiche.bm': ['Maîtrise', 'Proficiency'],
  'mar.fiche.passive': ['Perception passive', 'Passive Perception'],
  'mar.fiche.caracs': ['Caractéristiques', 'Abilities'],
  'mar.fiche.sauv': ['Sauv. {n}', 'Save {n}'],
  'mar.fiche.competences': ['Compétences', 'Skills'],
  'mar.fiche.maitrise': ['maîtrise', 'proficient'],
  'mar.fiche.expertise': ['expertise', 'expertise'],
  'mar.fiche.attaques': ['Attaques', 'Attacks'],
  'mar.fiche.sorts': ['Sorts', 'Spells'],
  'mar.fiche.dd': ['DD {n}', 'DC {n}'],
  'mar.fiche.attaqueSort': ['Attaque {n}', 'Attack {n}'],
  'mar.fiche.niveau': ['Niv. {n}', 'Lvl {n}'],
  'mar.fiche.pacte': ['Pacte (niv. {n})', 'Pact (lvl {n})'],
  'mar.fiche.ressources': ['Ressources', 'Resources'],
  'mar.fiche.etats': ['États', 'Conditions'],
  'mar.fiche.epuisement': ['Épuisement {n}', 'Exhaustion {n}'],
  'mar.fiche.joueur': ['Joueur : {name}', 'Player: {name}'],
  'mar.fiche.tien': ['Ton personnage', 'Your character'],
  'mar.fiche.nomSeul': ['Le joueur ne partage que le nom de ce personnage.', 'The player only shares this character’s name.'],
  'mar.fiche.etatSeul': ['Le joueur ne partage que l’état de ce personnage.', 'The player only shares this character’s condition.'],
  'mar.fiche.sante': ['Santé : {s}', 'Health: {s}'],
  'mar.fiche.xp': ['XP {total}', 'XP {total}'],
  'mar.fiche.xpNext': ['XP {total} / {next}', 'XP {total} / {next}'],
  // ---- combat
  'mar.combat.titre': ['{name} — round {n}', '{name} — round {n}'],
  'mar.combat.aucun': ['Aucun combat en cours.', 'No combat in progress.'],
  'mar.combat.tour': ['Au tour de {name}', '{name}’s turn'],
  'mar.combat.tourCache': ['Au tour d’un combattant que tu ne vois pas', 'A combatant you cannot see is acting'],
  'mar.combat.init': ['Init. {n}', 'Init. {n}'],
  'mar.combat.pv': ['PV {cur}/{max}', 'HP {cur}/{max}'],
  'mar.combat.tien': ['à toi', 'yours'],
  'mar.combat.ordre': ['Ordre d’initiative', 'Initiative order'],
  // ---- carte
  'mar.carte.choisir': ['Demande une carte précise à Claude pour la voir ici.', 'Ask Claude for a specific map to see it here.'],
  'mar.carte.liste': ['Cartes que tu peux lire', 'Maps you can read'],
  'mar.carte.sansGrille': ['Cette carte n’a pas de quadrillage dessiné : son texte est dans la réponse de Claude.', 'This map has no drawn grid: its text is in Claude’s reply.'],
  'mar.carte.vueJoueurs': ['Vue des joueurs', 'Players’ view'],
  'mar.carte.vueMj': ['Vue complète', 'Full view'],
  'mar.carte.reperes': [P('{n} repère', '{n} repères'), P('{n} pin', '{n} pins')],
  'mar.carte.dessin': ['Carte « {title} »', 'Map “{title}”'],
  // ---- sondage
  'mar.sondage.aucun': ['Aucun sondage en cours.', 'No poll in progress.'],
  'mar.sondage.ouvert': ['Ouvert', 'Open'],
  'mar.sondage.ferme': ['Fermé', 'Closed'],
  'mar.sondage.secret': ['Vote secret', 'Secret vote'],
  'mar.sondage.mainLevee': ['À main levée', 'Show of hands'],
  'mar.sondage.votes': [P('{n} vote', '{n} votes'), P('{n} vote', '{n} votes')],
  'mar.sondage.tonVote': ['Ton vote : {label}', 'Your vote: {label}'],
  'mar.sondage.voter': ['Voter « {label} »', 'Vote “{label}”'],
  'mar.sondage.confirmer': ['Voter « {label} » ? Ton vote est partagé avec la table.', 'Vote “{label}”? Your vote is shared with the table.'],
  'mar.sondage.oui': ['Confirmer le vote', 'Confirm vote'],
  'mar.sondage.non': ['Annuler', 'Cancel'],
  'mar.sondage.envoi': ['Vote en cours…', 'Voting…'],
  'mar.sondage.fait': ['Vote enregistré.', 'Vote recorded.'],
  'mar.sondage.echec': ['Le vote n’a pas abouti : {msg}', 'The vote failed: {msg}'],
  'mar.sondage.horsHote': ['Ce client ne permet pas de voter depuis la vue : demande-le à Claude.', 'This client does not allow voting from the view: ask Claude.'],
  // ---- fiche de règles
  'mar.regle.cache': ['Le MJ garde les statistiques de cette créature cachées.', 'The GM keeps this creature’s statistics hidden.'],
  'mar.regle.maison': ['Contenu maison de la campagne', 'Campaign homebrew content'],
  'mar.regle.masque': ['Masquée pour les joueurs par le MJ dans cette campagne.', 'Hidden from players by the GM for this campaign.'],
};
const fr = {};
const en = {};
for (const [k, [f, e]] of Object.entries(K)) { fr[k] = f; en[k] = e; }
export default { fr, en };

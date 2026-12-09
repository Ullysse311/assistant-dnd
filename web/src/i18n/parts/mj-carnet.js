/* 3.2 (lot 10, chantier mj-carnet) : outils du MJ autour de la session.
   - lib.*  : bibliothèque personnelle du MJ (MJ6), écran « Ma bibliothèque » et « Envoyer à ma bibliothèque » ;
   - lgb.*  : carnet de bord en direct (MJ7), panneau de l'écran du MJ et marques reprises dans le plan ;
   - spot.* : équilibre des projecteurs (MJ8), réservé au MJ ;
   - brd.*  : brouillon de session avec Claude (MJ3).
   Chaque clé donne [français, anglais] : les deux dictionnaires ont donc toujours les mêmes clés.
   Anglais 100 % anglais (aucun mot français). */
const P = (one, other) => ({ one, other });
const K = {
  // ---- bibliothèque du MJ (MJ6)
  'lib.title': ['Ma bibliothèque', 'My library'],
  'lib.nav': ['Bibliothèque', 'Library'],
  'lib.intro': ['Tes monstres, objets, PNJ, pièges et cartes maison, gardés dans ton compte, hors de toute campagne. Reprends-les d’un geste dans n’importe laquelle de tes campagnes. Personne d’autre ne les voit.', 'Your homebrew monsters, items, NPCs, traps and maps, kept in your account, outside any campaign. Copy them into any of your campaigns in one move. Nobody else sees them.'],
  'lib.send': ['Envoyer depuis cette campagne', 'Send from this campaign'],
  'lib.sendTo': ['Envoyer à ma bibliothèque', 'Send to my library'],
  'lib.sendIntro': ['Une copie part dans ta bibliothèque ; ce qui y est déjà est mis à jour. Rien ne change dans la campagne.', 'A copy goes to your library; whatever is already there gets updated. Nothing changes in the campaign.'],
  'lib.sendNone': ['Rien à envoyer : crée d’abord un monstre ou un objet maison, un PNJ, un piège ou une carte.', 'Nothing to send: first create a homebrew monster or item, an NPC, a trap or a map.'],
  'lib.sendOne': ['Envoyer', 'Send'],
  'lib.sendOneA': ['Envoyer « {title} » à ma bibliothèque', 'Send “{title}” to my library'],
  'lib.update': ['Mettre à jour', 'Update'],
  'lib.inLib': ['déjà dans ta bibliothèque', 'already in your library'],
  'lib.sent': ['« {title} » est dans ta bibliothèque.', '“{title}” is in your library.'],
  'lib.updated': ['« {title} » est mis à jour dans ta bibliothèque.', '“{title}” is updated in your library.'],
  'lib.see': ['Voir ma bibliothèque', 'See my library'],
  'lib.kinds': ['Genres d’éléments', 'Kinds of items'],
  'lib.kind.all': ['Tout', 'All'],
  'lib.kind.monstre': ['Monstres', 'Monsters'],
  'lib.kind.objet': ['Objets', 'Items'],
  'lib.kind.npc': ['PNJ', 'NPCs'],
  'lib.kind.trap': ['Pièges', 'Traps'],
  'lib.kind.map': ['Cartes', 'Maps'],
  'lib.one.monstre': ['Monstre', 'Monster'],
  'lib.one.objet': ['Objet', 'Item'],
  'lib.one.npc': ['PNJ', 'NPC'],
  'lib.one.trap': ['Piège', 'Trap'],
  'lib.one.map': ['Carte', 'Map'],
  'lib.empty': ['Ta bibliothèque est vide. Envoie-y un monstre, un objet, un PNJ, un piège ou une carte depuis une de tes campagnes.', 'Your library is empty. Send a monster, an item, an NPC, a trap or a map to it from one of your campaigns.'],
  'lib.emptyKind': ['Rien de ce genre dans ta bibliothèque.', 'Nothing of this kind in your library.'],
  'lib.used': [P('{n} élément sur {max}', '{n} éléments sur {max}'), P('{n} item out of {max}', '{n} items out of {max}')],
  'lib.usedImg': ['images : {size} sur {max}', 'images: {size} out of {max}'],
  'lib.from': ['Venu de {name}', 'From {name}'],
  'lib.fromGone': ['Venu d’une campagne que tu as quittée', 'From a campaign you left'],
  'lib.version': ['version {n}', 'version {n}'],
  'lib.withPortrait': ['avec portrait', 'with portrait'],
  'lib.withImage': ['avec image', 'with image'],
  'lib.generated': ['carte générée', 'generated map'],
  'lib.grid': ['quadrillée', 'with grid'],
  'lib.magic': ['magique', 'magical'],
  'lib.attune': ['harmonisation', 'attunement'],
  'lib.take': ['Reprendre ici', 'Copy here'],
  'lib.takeA': ['Reprendre « {title} » dans cette campagne', 'Copy “{title}” into this campaign'],
  'lib.rulesetT': ['Autre version des règles', 'Another rules version'],
  'lib.rulesetQ': ['« {title} » vient d’une campagne en {from} ; celle-ci joue en {to}. La copie garde ses valeurs : relis-la avant de t’en servir.', '“{title}” comes from a campaign using {from}; this one uses {to}. The copy keeps its values: review it before using it.'],
  'lib.takeOk': ['Reprendre quand même', 'Copy anyway'],
  'lib.taken.homebrew': ['« {title} » est repris ici, en brouillon : publie-le quand tu veux.', '“{title}” is copied here, as a draft: publish it when you like.'],
  'lib.taken.private': ['« {title} » est repris ici, visible de toi seul.', '“{title}” is copied here, visible to you only.'],
  'lib.taken.trap': ['« {title} » est repris ici, visible des MJ.', '“{title}” is copied here, visible to GMs.'],
  'lib.taken.diff': ['Version des règles différente : relis la copie.', 'Different rules version: review the copy.'],
  'lib.open': ['Ouvrir', 'Open'],
  'lib.rename': ['Renommer', 'Rename'],
  'lib.renameT': ['Renommer « {title} »', 'Rename “{title}”'],
  'lib.name': ['Nom', 'Name'],
  'lib.renamed': ['Renommé : « {title} ».', 'Renamed: “{title}”.'],
  'lib.del': ['Supprimer', 'Delete'],
  'lib.delA': ['Supprimer « {title} » de ma bibliothèque', 'Delete “{title}” from my library'],
  'lib.delQ': ['Supprimer « {title} » de ta bibliothèque ? Les copies déjà reprises dans tes campagnes restent.', 'Delete “{title}” from your library? Copies already made in your campaigns stay.'],
  'lib.deleted': ['« {title} » est supprimé de ta bibliothèque.', '“{title}” is deleted from your library.'],
  'lib.listH': ['Éléments de ta bibliothèque', 'Items in your library'],
  'lib.archived': ['Campagne archivée : tu peux encore envoyer à ta bibliothèque, mais pas reprendre ici.', 'Archived campaign: you can still send to your library, but not copy here.'],
};
const fr = {};
const en = {};
for (const [k, [f, e]] of Object.entries(K)) { fr[k] = f; en[k] = e; }
export default { fr, en };

// 4.0 (chantier lieux-chateau) : le château dans « Générer un lieu » (manoir fortifié, château, citadelle), son
// contenu (garnison, salles notables, profils suggérés du SRD 5.2.1) et la catégorie de mobilier « Château ».
// Mêmes clés en français et en anglais.
const fr = {
  'lieu.type.chateau': 'Château',
  'lieu.var.manoir': 'Manoir fortifié',
  'lieu.var.chateau': 'Château',
  'lieu.var.citadelle': 'Fort ou citadelle',
  'lieu.opt.souterrains': 'Souterrains',
  'lieu.opt.etages': 'Étage et sommet du donjon',
  'lieu.opt.douves': 'Douves et pont-levis',
  'lieu.content.garrison': { one: 'Garnison : une créature du SRD 5.2.1', other: 'Garnison : {n} créatures du SRD 5.2.1' },
  'lieu.content.rooms': { one: 'Une salle notable (rencontre ou piège suggéré)', other: '{n} salles notables (rencontre ou piège suggéré)' },
  'lieu.body.garrison': 'Garnison',
  'lieu.body.rooms': 'Salles notables',
  'lieu.body.encounter': 'Rencontre :',
  'lieu.body.trap': 'Piège :',
  'lieu.body.profile': 'Profil suggéré :',
  'plan.cat.chateau': 'Château et remparts',
};
const en = {
  'lieu.type.chateau': 'Castle',
  'lieu.var.manoir': 'Fortified manor',
  'lieu.var.chateau': 'Castle',
  'lieu.var.citadelle': 'Fort or citadel',
  'lieu.opt.souterrains': 'Undercroft',
  'lieu.opt.etages': 'Upper floor and keep roof',
  'lieu.opt.douves': 'Moat and drawbridge',
  'lieu.content.garrison': { one: 'Garrison: one SRD 5.2.1 creature', other: 'Garrison: {n} SRD 5.2.1 creatures' },
  'lieu.content.rooms': { one: 'One notable room (suggested encounter or trap)', other: '{n} notable rooms (suggested encounter or trap)' },
  'lieu.body.garrison': 'Garrison',
  'lieu.body.rooms': 'Notable rooms',
  'lieu.body.encounter': 'Encounter:',
  'lieu.body.trap': 'Trap:',
  'lieu.body.profile': 'Suggested profile:',
  'plan.cat.chateau': 'Castle and ramparts',
};
export default { fr, en };

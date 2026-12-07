/* 2.13 (BK1, temps réel v2) : présence (qui est là, sur quel écran, « … écrit ») et curseur du MJ sur la carte
   (préfixe rt.*). Chaque clé donne [français, anglais] : les deux dictionnaires ont donc toujours les mêmes clés.
   Anglais 100 % anglais (aucun mot français). */
const K = {
  'rt.online': ['en ligne', 'online'],
  'rt.offline': ['pas en ligne', 'not online'],
  'rt.alsoOnline': ['Aussi en ligne : {names}', 'Also online: {names}'],
  'rt.typing.one': ['{name} écrit…', '{name} is typing…'],
  'rt.typing.two': ['{a} et {b} écrivent…', '{a} and {b} are typing…'],
  'rt.typing.many': ['{n} personnes écrivent…', '{n} people are typing…'],
  'rt.cursor': ['Montrer mon curseur aux joueurs', 'Show my cursor to the players'],
  'rt.cursorHint': ['Ceux qui voient cette carte suivent ton pointeur en direct. Rien n’est enregistré.', 'Everyone who can see this map follows your pointer live. Nothing is saved.'],
  'rt.cursorOf': ['Curseur de {name}', 'Cursor of {name}'],
};
const fr = {};
const en = {};
for (const [k, [f, e]] of Object.entries(K)) { fr[k] = f; en[k] = e; }
export default { fr, en };

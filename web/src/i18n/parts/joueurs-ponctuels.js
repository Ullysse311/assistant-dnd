// 3.2 (lot 9, chantier joueurs-ponctuels) : sondages entre deux sessions (JO10), personnages prétirés (JO8), notes
// vocales de session (JO9). Mêmes clés en français et en anglais : [français, anglais].
const K = {
  // ---- JO10 : sondages entre deux sessions
  'jp.pl.title': ['Sondages entre deux sessions', 'Polls between sessions'],
  'jp.pl.ask': ['Poser un sondage', 'Ask a poll'],
  'jp.pl.askLine': ['« Où va-t-on la prochaine fois ? » : la table vote jusqu’à la date choisie.', '“Where do we go next time?”: the table votes until the date you choose.'],
  'jp.pl.askHint': ['Entre deux sessions : chacun vote quand il veut, jusqu’à la date de fin. Le sondage est montré sur l’accueil et annoncé dans les notifications.', 'Between sessions: everyone votes whenever they like, until the end date. The poll shows on the home screen and in the notifications.'],
  'jp.pl.ends': ['Fin du sondage', 'Poll ends'],
  'jp.pl.endsHint': ['Il se ferme seul à cette date (au plus {days} jours) ; le résultat arrive dans les notifications.', 'It closes by itself at that date ({days} days at most); the result arrives in the notifications.'],
  'jp.pl.durDate': ['Jusqu’à une date', 'Until a date'],
  'jp.pl.badEnd': ['Choisis une date de fin entre 10 minutes et {days} jours à partir de maintenant.', 'Pick an end date between 10 minutes and {days} days from now.'],
  'jp.pl.until': ['Jusqu’au {date}', 'Until {date}'],
  'jp.pl.notifOpened': ['Sondage de {by} : {q}', 'Poll from {by}: {q}'],
  'jp.pl.notifBody': ['À voter avant la prochaine session.', 'Vote before the next session.'],
  'jp.pl.notifClosed': ['Sondage clos : {q}', 'Poll closed: {q}'],
};
const fr = {};
const en = {};
for (const [k, [f, e]] of Object.entries(K)) { fr[k] = f; en[k] = e; }
export default { fr, en };

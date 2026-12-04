/* Logique pure du chantier Q2 (QA 2.0 du MJ et de l'administrateur), sans DOM : testée dans test/web/q2.test.js. */

/**
 * Dégâts infligés d'un combat (bilan du MJ, QA MJ-11) : { real, asked } (PV réellement perdus, dégâts annoncés). Le
 * serveur les calcule sur tout le journal (combat.dealt) ; à défaut, les lignes reçues.
 */
export function dealtOf(combat) {
  if (combat?.dealt && Number.isFinite(Number(combat.dealt.real))) return { real: Number(combat.dealt.real), asked: Number(combat.dealt.asked ?? combat.dealt.real) };
  const hp = (combat?.log || []).filter((l) => l.code === 'hp');
  const sum = (f) => hp.reduce((n, l) => { const v = Number(f(l)); return n + (v < 0 ? -v : 0); }, 0);
  return { real: sum((l) => l.p?.delta), asked: sum((l) => l.p?.asked ?? l.p?.delta) };
}
/** Texte des dégâts : « 31 », ou « 31 (40 annoncés) » quand les PV restants ont plafonné ce qui était annoncé. */
export const dealtText = (d, t) => (d.asked > d.real ? t('q2.bilan.dealtCapped', { real: d.real, asked: d.asked }) : String(d.real));

/** Taille lisible : « 1.2 MB » / « 1,2 Mo » (sauvegardes, QA MJ-25). */
export function bytesText(n, lg = 'fr') {
  const u = lg === 'en' ? ['B', 'KB', 'MB', 'GB', 'TB'] : ['o', 'Ko', 'Mo', 'Go', 'To'];
  let i = 0, v = Math.max(0, Number(n) || 0);
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  const s = i ? (Math.round(v * 10) / 10).toString() : String(Math.round(v));
  return `${lg === 'en' ? s : s.replace('.', ',')} ${u[i]}`;
}
/**
 * Commandes de restauration d'une archive faite depuis l'appli (dans DATA_DIR/backups) : installation Docker standard
 * (données dans /opt/grimoire/deploy/data), puis installation sans Docker (DATA_DIR=/var/lib/grimoire par défaut).
 */
export const restoreCommands = (name) => [`sudo /opt/grimoire/deploy/restore.sh /opt/grimoire/deploy/data/backups/${name}`, `sudo /opt/grimoire/deploy/restore.sh /var/lib/grimoire/backups/${name}`];

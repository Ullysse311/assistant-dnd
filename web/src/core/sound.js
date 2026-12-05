/* Petits sons synthétisés (aucun fichier) : joués seulement si l'option « Sons » est active. */
let ctx = null;
let enabled = false;
export const setSoundEnabled = (v) => { enabled = !!v; };
const NOTES = {
  dice: [[220, 0, .05], [330, .05, .05], [440, .1, .08]],
  ok: [[660, 0, .07], [880, .07, .1]],
  error: [[220, 0, .12], [180, .12, .14]],
  tap: [[520, 0, .04]],
  bell: [[880, 0, .18], [660, .2, .18], [880, .4, .18], [660, .6, .3]],
  // dés animés : 20 naturel (accord qui monte) et 1 naturel (deux notes qui tombent)
  crit: [[220, 0, .05], [330, .05, .05], [523, .12, .1], [659, .2, .1], [784, .28, .22]],
  fumble: [[220, 0, .05], [330, .05, .05], [262, .14, .14], [175, .3, .28]],
};
/** Joue un son court : dice | crit | fumble | ok | error | tap | bell (fin du minuteur du MJ). o.force : même si les sons sont coupés. */
export function play(name, o = {}) {
  if ((!enabled && !o.force) || !NOTES[name]) return;
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    const t0 = ctx.currentTime;
    for (const [f, at, dur] of NOTES[name]) {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + at); g.gain.exponentialRampToValueAtTime(0.12, t0 + at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur);
      o.connect(g).connect(ctx.destination); o.start(t0 + at); o.stop(t0 + at + dur + 0.02);
    }
  } catch (e) { /* audio indisponible */ }
}

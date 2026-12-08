/* Petits sons synthétisés (aucun fichier) : joués seulement si l'option « Sons » est active (coupée par défaut).
   3.0 (VP6, charte § 9) : timbres d'interface papier, plume et sceau en bruit filtré (Web Audio), moins de 300 ms, gain
   ≤ 0,12 ; triangle pour les notes, jamais de carré. */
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
  // 3.0 (lot 4, VP35) : niveau gagné (petite fanfare : quarte, quinte, octave)
  level: [[392, 0, .12], [523, .12, .12], [659, .24, .12], [784, .36, .4]],
};
/* Timbres de bruit filtré : [début (s), durée (s), filtre, fréquence (Hz), facteur Q, gain, glissement de fréquence].
   papier : froissement bref (passe-bande large, deux frottements) ; plume : grattement aigu en trois traits ; sceau : coup
   sourd (passe-bas) suivi d'une note grave qui s'éteint (la cire qu'on presse). */
export const NOISES = Object.freeze({
  paper: [[0, 0.09, 'bandpass', 2600, 0.7, 0.09, 1.4], [0.07, 0.11, 'bandpass', 1800, 0.8, 0.07, 0.8]],
  quill: [[0, 0.05, 'highpass', 5200, 0.9, 0.05, 1.2], [0.07, 0.06, 'highpass', 4600, 0.9, 0.06, 1.1], [0.15, 0.08, 'highpass', 5600, 0.9, 0.045, 0.85]],
  seal: [[0, 0.07, 'lowpass', 520, 1.2, 0.12, 0.6]],
});
const TONES = { seal: [[96, 0.02, 0.24]] };
/** Tous les sons connus (notes et bruits). */
export const SOUNDS = Object.freeze([...Object.keys(NOTES), ...Object.keys(NOISES)]);

let noiseBuf = null;
function noise(ac) {
  if (noiseBuf && noiseBuf.sampleRate === ac.sampleRate) return noiseBuf;
  const n = Math.floor(ac.sampleRate * 0.3);
  noiseBuf = ac.createBuffer(1, n, ac.sampleRate);
  const d = noiseBuf.getChannelData(0);
  // bruit rose approché (filtre de Paul Kellet, version économique) : plus doux qu'un bruit blanc
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
    d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
  }
  return noiseBuf;
}
function env(g, t, dur, peak) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.min(0.12, peak), t + Math.min(0.012, dur / 3));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
}
/** Joue un son court : dice | crit | fumble | ok | error | tap | bell (fin du minuteur du MJ) | level | paper | quill | seal.
    o.force : même si les sons sont coupés. Renvoie true si le son est parti. */
export function play(name, o = {}) {
  if ((!enabled && !o.force) || (!NOTES[name] && !NOISES[name])) return false;
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume?.()?.catch?.(() => {});
    const t0 = ctx.currentTime;
    for (const [f, at, dur] of NOTES[name] || TONES[name] || []) {
      const osc = ctx.createOscillator(); const g = ctx.createGain();
      osc.type = name === 'seal' ? 'sine' : 'triangle'; osc.frequency.value = f;
      env(g, t0 + at, dur, name === 'seal' ? 0.1 : 0.12);
      osc.connect(g).connect(ctx.destination); osc.start(t0 + at); osc.stop(t0 + at + dur + 0.02);
    }
    for (const [at, dur, type, freq, q, peak, glide] of NOISES[name] || []) {
      const src = ctx.createBufferSource(); src.buffer = noise(ctx);
      const flt = ctx.createBiquadFilter(); flt.type = type; flt.Q.value = q;
      flt.frequency.setValueAtTime(freq, t0 + at); flt.frequency.exponentialRampToValueAtTime(freq * glide, t0 + at + dur);
      const g = ctx.createGain();
      env(g, t0 + at, dur, peak);
      src.connect(flt).connect(g).connect(ctx.destination);
      src.start(t0 + at, Math.random() * 0.1); src.stop(t0 + at + dur + 0.02);
    }
    return true;
  } catch (e) { return false; /* audio indisponible */ }
}

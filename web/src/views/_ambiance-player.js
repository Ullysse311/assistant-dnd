/* Lecteur de l'ambiance sonore (2.9, M11), partagé par l'écran de table (views/tv.js, via _ambiance-tv.js) et la
   pré-écoute du MJ sur son téléphone (views/_ambiance.js). Aucun fichier fourni : seulement ceux du MJ.

   - Web Audio : chaque piste est un élément <audio> (lecture en flux, boucle native) relié à son gain, puis au volume
     général ; fondus par rampes de gain (linearRampToValueAtTime), même sur iOS où le volume d'un <audio> est figé.
   - Les navigateurs bloquent le son tant qu'aucun geste n'a eu lieu : `unlocked()` le dit, `unlock()` (appelé dans un
     clic) le libère et relance ce qui doit jouer.
   - Écran de table : fichiers gardés dans le stockage du navigateur (Cache Storage « grimoire-audio-v1 », hors des
     caches gdg-* que le service worker purge à chaque version) : une piste déjà jouée repart sans réseau. 40 fichiers
     au plus. La pré-écoute du MJ ne garde rien (keep: false).
   - Les éléments <audio> vivent dans un conteneur caché (#gdg-amb) posé sur <body>, hors du rendu des vues : un nouveau
     rendu ne coupe pas le son ; data-k, data-kind, data-vol et data-src disent ce qui joue.
   - 3.0 (lot 4, VP35) : ambiance qui réagit au combat. `tension` (0 calme, 1 serré, 2 critique) fait monter en fondu la
     couche marquée « tension » (muette au calme) et un peu les autres (shared/ambiance.js tensionVol) ; elle redescend
     plus lentement. output() donne la sortie audio (ponctuations synthétisées de l'écran de table), une fois le son libéré. */
import { fxToPlay, planBed, fadeOutOf, tensionVol, TENSION_RISE_S, TENSION_FALL_S } from '../../../shared/ambiance.js';

const CACHE = 'grimoire-audio-v1';
const CACHE_MAX = 40;
const FIRST_FX_MS = 3000; // à l'ouverture de l'écran : seuls les bruitages de moins de 3 s partent encore
/** Volume perçu : courbe quadratique (50 % ≈ moitié moins fort à l'oreille), de 0 à 1. */
export const gainOf = (v) => { const x = Math.max(0, Math.min(100, Number(v) || 0)) / 100; return x * x; };
const keyOfSrc = (src) => { const m = /\/(?:assets|audio)\/([A-Za-z0-9]+)(?:[?#]|$)/.exec(String(src || '')); return m ? `/grimoire-audio/${m[1]}` : null; };

async function openCache() {
  try { return typeof caches !== 'undefined' ? await caches.open(CACHE) : null; } catch (e) { return null; }
}
async function trim(cache) {
  try { const keys = await cache.keys(); for (const k of keys.slice(0, Math.max(0, keys.length - CACHE_MAX))) await cache.delete(k); } catch (e) { /* stockage plein ou refusé */ }
}
/** Fichier audio : copie gardée sur l'appareil, sinon le réseau (puis gardé si keep). */
async function audioBlob(src, keep) {
  const key = keyOfSrc(src);
  const cache = key && keep ? await openCache() : null;
  if (cache) { const hit = await cache.match(key).catch(() => null); if (hit) return hit.blob(); }
  const res = await fetch(src, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  if (cache) {
    try { await cache.put(key, new Response(blob, { headers: { 'Content-Type': blob.type || res.headers.get('content-type') || 'audio/mpeg' } })); await trim(cache); } catch (e) { /* stockage plein */ }
  }
  return blob;
}
// adresses locales (blob:) par fichier, partagées par les lecteurs de la page ; 24 au plus
const urls = new Map();
function urlFor(src, keep = true) {
  const key = keyOfSrc(src) || src;
  const hit = urls.get(key);
  if (hit) { urls.delete(key); urls.set(key, hit); return hit; }
  const p = audioBlob(src, keep).then((b) => URL.createObjectURL(b));
  p.catch(() => urls.delete(key));
  urls.set(key, p);
  while (urls.size > 24) { const [k, old] = urls.entries().next().value; urls.delete(k); old.then((u) => setTimeout(() => URL.revokeObjectURL(u), 60000)).catch(() => {}); }
  return p;
}

/**
 * Nouveau lecteur. onChange({ unlocked, playing, tracks, error }) à chaque changement. Méthodes : sync(état diffusé),
 * unlock() (dans un geste), unlocked(), info(), destroy(). keep : garder les fichiers sur l'appareil (écran de table ;
 * la pré-écoute du MJ ne garde rien, son téléphone peut être partagé).
 */
export function createPlayer({ onChange, id = 'gdg-amb', keep = true } = {}) {
  let ac = null, master = null;
  let masterVol = gainOf(80);
  let paused = false;
  let bedKey = null;
  let lastFx = null;
  let want = null;
  let error = '';
  let dead = false;
  let tension = 0; // 3.0 (VP35) : niveau de tension du combat reçu
  const volOf = (t, kind) => (kind === 'bed' ? tensionVol(t.vol ?? 80, !!t.tension, tension) : t.vol ?? 80);
  const tracks = new Map(); // identifiant → { el, g, node, t, kind, stopping }
  let box = document.getElementById(id);
  if (!box) { box = document.createElement('div'); box.id = id; box.hidden = true; box.setAttribute('aria-hidden', 'true'); document.body.appendChild(box); }

  function ensure() {
    if (ac) return ac;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { error = 'unsupported'; return null; }
    try {
      ac = new AC();
      master = ac.createGain();
      master.gain.value = masterVol;
      master.connect(ac.destination);
      const mine = ac;
      ac.onstatechange = () => { if (dead || ac !== mine) return; box.dataset.state = mine.state; notify(); };
      box.dataset.state = ac.state;
    } catch (e) { ac = null; error = 'unsupported'; }
    return ac;
  }
  const unlocked = () => !!ac && ac.state === 'running';
  const info = () => ({ unlocked: unlocked(), playing: !paused && [...tracks.values()].some((r) => r.kind === 'bed' && !r.stopping), tracks: tracks.size, error, paused });
  let lastInfo = '';
  function notify() {
    if (dead) return;
    const i = info();
    const k = JSON.stringify(i);
    if (k === lastInfo) return;
    lastInfo = k;
    onChange?.(i);
  }

  function release(key) {
    const r = tracks.get(key);
    if (!r) return;
    tracks.delete(key);
    try { r.el.pause(); r.el.removeAttribute('src'); r.el.load(); } catch (e) { /* déjà arrêté */ }
    try { r.node?.disconnect(); r.g?.disconnect(); } catch (e) { /* déjà débranché */ }
    r.el.remove();
    notify();
  }
  function stop(key, fade) {
    const r = tracks.get(key);
    if (!r || r.stopping) return;
    r.stopping = true;
    r.el.dataset.stopping = '1';
    const d = Math.max(0.05, Number(fade) || 0);
    if (ac && r.g) {
      const g = r.g.gain;
      const t0 = ac.currentTime;
      try { g.cancelScheduledValues(t0); g.setValueAtTime(g.value, t0); g.linearRampToValueAtTime(0.0001, t0 + d); } catch (e) { /* valeur hors limites */ }
    }
    setTimeout(() => release(key), d * 1000 + 150);
    notify();
  }
  async function start(key, t, kind) {
    if (!ensure() || tracks.has(key)) return;
    const el = document.createElement('audio');
    el.preload = 'auto';
    el.loop = kind === 'bed' && !!t.loop;
    Object.assign(el.dataset, { k: key, kind, vol: String(volOf(t, kind)), src: t.src });
    if (t.tension) el.dataset.tension = '1';
    box.appendChild(el);
    const g = ac.createGain();
    g.gain.value = 0;
    let node = null;
    try { node = ac.createMediaElementSource(el); node.connect(g); g.connect(master); } catch (e) { node = null; }
    const r = { el, g, node, t, kind, stopping: false };
    tracks.set(key, r);
    if (kind === 'fx') el.addEventListener('ended', () => release(key), { once: true });
    try { el.src = await urlFor(t.src, keep); } catch (e) { error = 'load'; release(key); return; }
    if (r.stopping || dead) return;
    const t0 = ac.currentTime, v = gainOf(volOf(t, kind));
    try {
      g.gain.cancelScheduledValues(t0);
      if (t.fadeIn > 0) { g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(v, t0 + Number(t.fadeIn)); } else g.gain.setValueAtTime(v, t0);
    } catch (e) { g.gain.value = v; }
    if (!paused) el.play().then(() => { error = ''; notify(); }).catch(() => { error = 'blocked'; notify(); });
    notify();
  }
  function setMaster(v) {
    masterVol = gainOf(v ?? 80);
    if (ac && master) { try { master.gain.setTargetAtTime(masterVol, ac.currentTime, 0.08); } catch (e) { master.gain.value = masterVol; } }
    box.dataset.master = String(v ?? 80);
  }
  function setPaused(p) {
    if (p === paused) return;
    paused = p;
    box.dataset.paused = p ? '1' : '';
    for (const r of tracks.values()) { if (p) r.el.pause(); else if (!r.stopping) r.el.play().catch(() => {}); }
  }
  function stopAll(cut) { for (const [k, r] of tracks) stop(k, fadeOutOf(r.t, cut)); }
  /** Tension du combat (VP35) : chaque couche de fond glisse vers son volume, en 4 s quand ça monte, 8 s quand ça descend. */
  function setTension(level) {
    const l = Math.max(0, Math.min(2, Math.round(Number(level) || 0)));
    if (l === tension) return;
    const up = l > tension;
    tension = l;
    box.dataset.tension = String(l);
    for (const r of tracks.values()) {
      if (r.kind !== 'bed' || r.stopping) continue;
      const vol = volOf(r.t, 'bed');
      r.el.dataset.vol = String(vol);
      if (!ac || !r.g) continue;
      const g = r.g.gain, t0 = ac.currentTime;
      try { g.cancelScheduledValues(t0); g.setValueAtTime(Math.max(0.0001, g.value), t0); g.linearRampToValueAtTime(Math.max(0.0001, gainOf(vol)), t0 + (up ? TENSION_RISE_S : TENSION_FALL_S)); } catch (e) { g.value = gainOf(vol); }
    }
  }

  function sync(state) {
    if (dead) return;
    want = state || null;
    if (!state || state.off) { stopAll(true); bedKey = null; notify(); return; }
    setMaster(state.master);
    setTension(state.tension);
    if (!ensure()) { notify(); return; }
    // son bloqué (aucun geste encore) : rien ne part ; les bruitages manqués ne rejouent pas après coup
    if (!unlocked()) { lastFx = fxToPlay(state.fx, lastFx ?? -1).last; notify(); return; }
    const cut = !!state.stop?.cut;
    const curIds = [...tracks.entries()].filter(([, r]) => r.kind === 'bed' && !r.stopping).map(([k]) => k);
    const plan = planBed(bedKey, curIds, state.bed);
    if (!plan.same) {
      for (const k of plan.stop) stop(k, fadeOutOf(tracks.get(k)?.t, cut));
      bedKey = state.bed?.key || null;
      for (const t of plan.start) start(`${bedKey}:${t.id}`, t, 'bed');
    }
    if (cut) for (const [k, r] of tracks) if (r.kind === 'fx') stop(k, 0.2);
    const first = lastFx === null;
    const { play, last } = fxToPlay(state.fx, lastFx ?? -1);
    lastFx = last;
    for (const x of play) if (!first || x.age < FIRST_FX_MS) start(`fx${x.n}`, { src: x.src, vol: x.vol, loop: false, fadeIn: 0, fadeOut: 0 }, 'fx');
    setPaused(!!state.paused);
    // bruitages de l'ambiance en cours : chargés d'avance (ils partent sans attendre le réseau)
    for (const src of state.preload || []) urlFor(src, keep).catch(() => {});
    notify();
  }

  return {
    sync,
    unlocked,
    info,
    /** Sortie audio (contexte et volume général), seulement une fois le son libéré : ponctuations synthétisées (VP35). */
    output: () => (unlocked() && master && !paused ? { ac, out: master } : null),
    /** Libère le son (à appeler dans un geste : clic, toucher) puis relance ce qui doit jouer. */
    unlock() {
      if (!ensure()) return Promise.resolve(false);
      const was = ac.state === 'running';
      return (was ? Promise.resolve() : ac.resume()).then(() => {
        if (!was) { bedKey = null; for (const k of [...tracks.keys()]) release(k); if (want) sync(want); }
        else for (const r of tracks.values()) if (!paused && !r.stopping && r.el.paused) r.el.play().catch(() => {});
        notify();
        return unlocked();
      }).catch(() => false);
    },
    destroy() {
      for (const k of [...tracks.keys()]) release(k);
      dead = true;
      if (ac) { ac.onstatechange = null; try { ac.close().catch(() => {}); } catch (e) { /* déjà fermé */ } }
      ac = null;
      if (box && !box.childElementCount) box.remove();
    },
  };
}

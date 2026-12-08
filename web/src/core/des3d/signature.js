/* Critique « signature » (3.0, VP23) et éclats des dés (VP4). Chargé à la demande avec les dés 3D, mais sans WebGL :
   il sert aussi au repli SVG. Canvas 2D (particules procédurales, aucun dessin de l'éditeur) et Web Animations.
   - eclat({ x, y, r, kind }) : geste court (< 0,6 s) : éclat de lumière d'un critique, petite fumée rouge d'un 1 naturel ;
   - grandMoment({ ... }) : le grand moment du critique (3,6 s, plein écran) : onde de choc, chiffre qui claque, signature
     choisie par le joueur (flammes, givre, foudre, pétales, ombres) ; l'échec critique a la sienne, plus comique (fumée
     rouge, chiffre qui s'affaisse, étoiles qui tournent). Passé d'un toucher ou d'Échap ; version fixe (animations
     réduites : chiffre et titre posés, sans particules ni mouvement) ; phrase pour les lecteurs d'écran par l'appelant.
   Le rythme (un grand moment par minute et par personne, réduction à un éclat) est décidé par _des-logic.js momentDe.
   Jamais plus de trois éclairs par seconde, jamais d'éclair rouge plein écran (WCAG 2.3.1). */

// 3.1 (VP39) : deux signatures gagnées par les succès de la campagne (étoiles filantes, pluie d'or), jamais achetées
export const SIGNATURES = ['flames', 'frost', 'lightning', 'petals', 'shadows', 'stars', 'gold'];
const INK = { flames: '#ffd27a', frost: '#e8f8ff', lightning: '#f4fbff', petals: '#ffe4f0', shadows: '#ece0ff', stars: '#fff6d8', gold: '#ffe08a', fumble: '#ffb4a6' };

let cv = null, g = null, raf = 0, last = 0;
let systems = [];
function ensure() {
  if (cv?.isConnected) return;
  cv = document.createElement('canvas');
  cv.className = 'd3-fx';
  cv.setAttribute('aria-hidden', 'true');
  cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:987';
  document.body.appendChild(cv);
  g = cv.getContext('2d');
}
function size() {
  const dpr = Math.min(1.5, window.devicePixelRatio || 1);
  const w = Math.round(window.innerWidth * dpr), h = Math.round(window.innerHeight * dpr);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
}
function tick(now) {
  raf = 0;
  if (!cv) return;
  const dt = Math.min(0.05, (now - (last || now)) / 1000);
  last = now;
  size();
  g.clearRect(0, 0, window.innerWidth, window.innerHeight);
  for (const s of systems) { s.t += document.hidden ? 99 : dt; s.draw(g, s, dt); }
  systems = systems.filter((s) => s.t < s.life);
  if (systems.length) raf = requestAnimationFrame(tick);
  else { cv.remove(); cv = null; g = null; }
}
function add(sys) { ensure(); systems.push({ t: 0, ...sys }); if (!raf) { last = 0; raf = requestAnimationFrame(tick); } }
const rnd = (a, b) => a + Math.random() * (b - a);

// ------------------------------------------------------------ éclats (gestes courts)
/** Éclat de lumière (critique) ou petite fumée rouge (1 naturel) au point du dé. */
export function eclat({ x, y, r = 24, kind = 'crit' } = {}) {
  if (typeof document === 'undefined') return;
  if (kind === 'crit') {
    add({ life: 0.55, draw(c, s) {
      const k = s.t / s.life;
      const rad = r * (1.2 + k * 5);
      const gr = c.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, `rgba(255,248,220,${0.9 * (1 - k)})`); gr.addColorStop(0.35, `rgba(255,214,120,${0.55 * (1 - k)})`); gr.addColorStop(1, 'rgba(255,200,90,0)');
      c.fillStyle = gr; c.beginPath(); c.arc(x, y, rad, 0, Math.PI * 2); c.fill();
      // rayons
      c.save(); c.translate(x, y); c.rotate(k * 0.6); c.globalAlpha = 0.5 * (1 - k); c.strokeStyle = '#fff3c8'; c.lineWidth = 2;
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; c.beginPath(); c.moveTo(Math.cos(a) * r, Math.sin(a) * r); c.lineTo(Math.cos(a) * rad * 1.1, Math.sin(a) * rad * 1.1); c.stroke(); }
      c.restore();
    } });
  } else {
    const puffs = Array.from({ length: 14 }, () => ({ a: rnd(0, Math.PI * 2), v: rnd(18, 60), s: rnd(0.5, 1.1), up: rnd(20, 50) }));
    add({ life: 0.6, draw(c, s) {
      const k = s.t / s.life;
      for (const p of puffs) {
        const px = x + Math.cos(p.a) * p.v * k * 1.4, py = y + Math.sin(p.a) * p.v * k * 0.6 - p.up * k;
        const rad = r * p.s * (0.5 + k * 1.2);
        const gr = c.createRadialGradient(px, py, 0, px, py, rad);
        gr.addColorStop(0, `rgba(190,40,30,${0.55 * (1 - k)})`); gr.addColorStop(1, 'rgba(120,20,20,0)');
        c.fillStyle = gr; c.beginPath(); c.arc(px, py, rad, 0, Math.PI * 2); c.fill();
      }
    } });
  }
}

// ------------------------------------------------------------ particules des signatures
function flames(W, H, x, y) {
  const ps = Array.from({ length: 120 }, () => ({ x: rnd(0, W), y: H + rnd(0, 80), vy: rnd(120, 320), vx: rnd(-30, 30), s: rnd(6, 22), ph: rnd(0, 6), born: rnd(0, 1.8) }));
  const near = Array.from({ length: 40 }, () => ({ a: rnd(0, Math.PI * 2), d: rnd(10, 60), vy: rnd(60, 160), s: rnd(5, 14), born: rnd(0, 1.2) }));
  return (c, s) => {
    c.globalCompositeOperation = 'lighter';
    for (const p of ps) {
      const t = s.t - p.born; if (t < 0) continue;
      const py = p.y - p.vy * t, px = p.x + p.vx * t + Math.sin(t * 6 + p.ph) * 10;
      const k = Math.min(1, t / 1.6); const a = (1 - k) * 0.8;
      if (a <= 0) continue;
      const gr = c.createRadialGradient(px, py, 0, px, py, p.s);
      gr.addColorStop(0, `rgba(255,${200 - k * 120},${80 - k * 60},${a})`); gr.addColorStop(1, 'rgba(255,60,0,0)');
      c.fillStyle = gr; c.beginPath(); c.arc(px, py, p.s * (1 - k * 0.5), 0, Math.PI * 2); c.fill();
    }
    for (const p of near) {
      const t = s.t - p.born; if (t < 0 || t > 1.4) continue;
      const k = t / 1.4;
      const px = x + Math.cos(p.a) * p.d, py = y + Math.sin(p.a) * p.d * 0.5 - p.vy * t;
      c.fillStyle = `rgba(255,${180 - k * 100},60,${0.7 * (1 - k)})`; c.beginPath(); c.arc(px, py, p.s * (1 - k), 0, Math.PI * 2); c.fill();
    }
    c.globalCompositeOperation = 'source-over';
  };
}
function frost(W, H, x, y) {
  const flakes = Array.from({ length: 60 }, () => ({ a: rnd(0, Math.PI * 2), v: rnd(80, 420), s: rnd(5, 13), rot: rnd(0, 3), born: rnd(0, 0.6) }));
  const veins = Array.from({ length: 14 }, (_, i) => {
    const corner = [[0, 0], [W, 0], [0, H], [W, H]][i % 4];
    const pts = [corner]; let [px, py] = corner; const ang = Math.atan2(y - py, x - px) + rnd(-0.6, 0.6);
    for (let k = 0; k < 9; k++) { px += Math.cos(ang + rnd(-0.5, 0.5)) * rnd(18, 40); py += Math.sin(ang + rnd(-0.5, 0.5)) * rnd(18, 40); pts.push([px, py]); }
    return pts;
  });
  const star = (c, px, py, s, rot) => { c.save(); c.translate(px, py); c.rotate(rot); for (let i = 0; i < 6; i++) { c.rotate(Math.PI / 3); c.beginPath(); c.moveTo(0, 0); c.lineTo(0, s); c.moveTo(0, s * 0.55); c.lineTo(s * 0.25, s * 0.75); c.moveTo(0, s * 0.55); c.lineTo(-s * 0.25, s * 0.75); c.stroke(); } c.restore(); };
  return (c, s) => {
    const k = Math.min(1, s.t / 1.4);
    // givre aux bords
    const vg = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    vg.addColorStop(0, 'rgba(200,235,255,0)'); vg.addColorStop(1, `rgba(200,235,255,${0.35 * k})`);
    c.fillStyle = vg; c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(235,250,255,.75)'; c.lineWidth = 1.6;
    for (const v of veins) { const n = Math.floor(v.length * k); c.beginPath(); c.moveTo(v[0][0], v[0][1]); for (let i = 1; i < n; i++) c.lineTo(v[i][0], v[i][1]); c.stroke(); }
    for (const f of flakes) {
      const t = s.t - f.born; if (t < 0) continue;
      const d = f.v * Math.min(1, t / 1.2);
      const a = Math.max(0, 1 - t / 2.6);
      c.strokeStyle = `rgba(230,248,255,${a})`; c.lineWidth = 1.4;
      star(c, x + Math.cos(f.a) * d, y + Math.sin(f.a) * d, f.s, f.rot + t);
    }
  };
}
function lightning(W, H, x, y) {
  const bolts = [0.1, 0.55, 1.05].map((at) => {
    const pts = [[x + rnd(-W * 0.3, W * 0.3), -10]];
    const n = 12;
    for (let i = 1; i <= n; i++) { const k = i / n; pts.push([pts[0][0] + (x - pts[0][0]) * k + rnd(-38, 38) * (1 - k * 0.7), -10 + (y + 10) * k]); }
    const branch = pts.slice(4, 8).map(([px, py]) => [px + rnd(-60, 60), py + rnd(20, 70)]);
    return { at, pts, branch };
  });
  return (c, s) => {
    for (const b of bolts) {
      const t = s.t - b.at; if (t < 0 || t > 0.32) continue;
      const a = 1 - t / 0.32;
      // un seul éclair de fond par impact (3 en tout : jamais plus de trois par seconde), bleuté et doux
      if (t < 0.08) { c.fillStyle = `rgba(200,230,255,${0.18 * a})`; c.fillRect(0, 0, W, H); }
      c.lineJoin = 'round';
      for (const [w, col] of [[9, `rgba(120,190,255,${0.35 * a})`], [3, `rgba(240,250,255,${a})`]]) {
        c.strokeStyle = col; c.lineWidth = w;
        c.beginPath(); c.moveTo(b.pts[0][0], b.pts[0][1]); for (const p of b.pts) c.lineTo(p[0], p[1]); c.stroke();
        b.branch.forEach((p, i) => { const o = b.pts[4 + i]; c.beginPath(); c.moveTo(o[0], o[1]); c.lineTo(p[0], p[1]); c.stroke(); });
      }
      const gr = c.createRadialGradient(x, y, 0, x, y, 90);
      gr.addColorStop(0, `rgba(230,245,255,${0.8 * a})`); gr.addColorStop(1, 'rgba(160,210,255,0)');
      c.fillStyle = gr; c.beginPath(); c.arc(x, y, 90, 0, Math.PI * 2); c.fill();
    }
    // étincelles qui restent
    const k = Math.min(1, s.t / 3);
    c.fillStyle = `rgba(200,235,255,${0.6 * (1 - k)})`;
    for (let i = 0; i < 18; i++) { const a = i * 2.39 + s.t * 2; const d = 30 + (i % 5) * 16 + s.t * 20; c.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d, 2.5, 2.5); }
  };
}
function petals(W, H) {
  const ps = Array.from({ length: 70 }, () => ({ x: rnd(-40, W), y: rnd(-H * 0.6, -10), vx: rnd(20, 70), vy: rnd(70, 150), s: rnd(6, 12), rot: rnd(0, 6), vr: rnd(-3, 3), ph: rnd(0, 6), hue: rnd(330, 355) }));
  return (c, s) => {
    for (const p of ps) {
      const t = s.t;
      const px = p.x + p.vx * t + Math.sin(t * 2 + p.ph) * 24, py = p.y + p.vy * t;
      const a = Math.min(1, t * 2) * Math.max(0, 1 - Math.max(0, t - 2.6) / 0.8);
      c.save(); c.translate(px, py); c.rotate(p.rot + p.vr * t); c.scale(1, 0.55 + 0.45 * Math.sin(t * 3 + p.ph));
      c.fillStyle = `hsla(${p.hue},85%,82%,${0.9 * a})`;
      c.beginPath(); c.ellipse(0, 0, p.s, p.s * 0.6, 0, 0, Math.PI * 2); c.fill();
      c.restore();
    }
  };
}
function shadows(W, H, x, y) {
  const wisps = Array.from({ length: 26 }, () => { const a = rnd(0, Math.PI * 2); const d = Math.max(W, H) * rnd(0.6, 0.8); return { a, d, s: rnd(40, 110), sp: rnd(0.6, 1.2), sw: rnd(-1.2, 1.2) }; });
  return (c, s) => {
    const k = Math.min(1, s.t / 1.2);
    const vg = c.createRadialGradient(x, y, 40, x, y, Math.max(W, H) * 0.8);
    vg.addColorStop(0, 'rgba(20,6,40,0)'); vg.addColorStop(1, `rgba(20,6,40,${0.55 * k})`);
    c.fillStyle = vg; c.fillRect(0, 0, W, H);
    for (const w of wisps) {
      const t = Math.min(1, s.t * w.sp / 2.2);
      const a = w.a + w.sw * s.t * 0.6;
      const d = w.d * (1 - t * 0.78);
      const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
      const gr = c.createRadialGradient(px, py, 0, px, py, w.s);
      gr.addColorStop(0, `rgba(70,30,110,${0.5 * (1 - Math.max(0, s.t - 2.8) / 0.8)})`); gr.addColorStop(1, 'rgba(30,10,50,0)');
      c.fillStyle = gr; c.beginPath(); c.arc(px, py, w.s, 0, Math.PI * 2); c.fill();
    }
  };
}
function fumbleFx(W, H, x, y) {
  const puffs = Array.from({ length: 26 }, () => ({ a: rnd(-Math.PI, 0), v: rnd(30, 120), s: rnd(18, 42), born: rnd(0, 0.5) }));
  return (c, s) => {
    for (const p of puffs) {
      const t = s.t - p.born; if (t < 0) continue;
      const k = Math.min(1, t / 2.4);
      const px = x + Math.cos(p.a) * p.v * k * 1.6, py = y + Math.sin(p.a) * p.v * k - 40 * k;
      const gr = c.createRadialGradient(px, py, 0, px, py, p.s * (0.6 + k));
      gr.addColorStop(0, `rgba(170,45,35,${0.45 * (1 - k)})`); gr.addColorStop(1, 'rgba(90,30,30,0)');
      c.fillStyle = gr; c.beginPath(); c.arc(px, py, p.s * (0.6 + k), 0, Math.PI * 2); c.fill();
    }
  };
}
/** 3.1 (VP39) : étoiles filantes qui traversent l'écran en diagonale et finissent en poussière autour du chiffre. */
function stars(W, H, x, y) {
  const trails = Array.from({ length: 22 }, () => ({ x: rnd(-W * 0.3, W * 0.7), y: rnd(-H * 0.5, H * 0.2), v: rnd(380, 720), born: rnd(0, 1.6), len: rnd(60, 140), s: rnd(2, 4) }));
  const dust = Array.from({ length: 50 }, () => ({ a: rnd(0, Math.PI * 2), d: rnd(30, 160), s: rnd(1.5, 3.5), born: rnd(0.2, 1.4) }));
  return (c, s) => {
    for (const p of trails) {
      const t = s.t - p.born; if (t < 0 || t > 1.4) continue;
      const k = t / 1.4; const px = p.x + p.v * t, py = p.y + p.v * t * 0.6;
      const gr = c.createLinearGradient(px, py, px - p.len, py - p.len * 0.6);
      gr.addColorStop(0, `rgba(255,248,220,${0.9 * (1 - k)})`); gr.addColorStop(1, 'rgba(255,248,220,0)');
      c.strokeStyle = gr; c.lineWidth = p.s; c.lineCap = 'round';
      c.beginPath(); c.moveTo(px, py); c.lineTo(px - p.len, py - p.len * 0.6); c.stroke();
      c.fillStyle = `rgba(255,252,236,${1 - k})`; starShape(c, px, py, p.s * 2.2);
    }
    for (const p of dust) {
      const t = s.t - p.born; if (t < 0) continue;
      const k = Math.min(1, t / 2);
      c.fillStyle = `rgba(255,236,170,${0.85 * (1 - k)})`;
      starShape(c, x + Math.cos(p.a + t * 0.6) * p.d * (0.6 + k * 0.4), y + Math.sin(p.a + t * 0.6) * p.d * 0.6, p.s * (1 - k * 0.5));
    }
  };
}
/** 3.1 (VP39) : pluie de pièces d'or qui tombent en tournant, et un reflet doré qui passe. */
function gold(W, H) {
  const coins = Array.from({ length: 64 }, () => ({ x: rnd(0, W), y: rnd(-H * 0.7, -20), vy: rnd(180, 340), r: rnd(6, 13), ph: rnd(0, 6), sp: rnd(3, 8) }));
  return (c, s) => {
    const sweep = Math.min(1, s.t / 1.6);
    const gx = -W * 0.4 + sweep * W * 1.8;
    const gr = c.createLinearGradient(gx - 160, 0, gx + 160, H);
    gr.addColorStop(0, 'rgba(255,215,120,0)'); gr.addColorStop(0.5, `rgba(255,215,120,${0.16 * (1 - sweep)})`); gr.addColorStop(1, 'rgba(255,215,120,0)');
    c.fillStyle = gr; c.fillRect(0, 0, W, H);
    for (const p of coins) {
      const py = p.y + p.vy * s.t; if (py > H + 20) continue;
      const w = Math.abs(Math.cos(s.t * p.sp + p.ph));
      c.save(); c.translate(p.x + Math.sin(s.t * 2 + p.ph) * 8, py);
      c.fillStyle = 'rgba(214,160,40,.95)'; c.beginPath(); c.ellipse(0, 0, p.r * Math.max(0.15, w), p.r, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(255,230,150,.9)'; c.beginPath(); c.ellipse(-p.r * 0.2 * w, -p.r * 0.2, p.r * 0.45 * Math.max(0.15, w), p.r * 0.45, 0, 0, Math.PI * 2); c.fill();
      c.restore();
    }
  };
}
const FX = { flames, frost, lightning, petals, shadows, stars, gold };

// ------------------------------------------------------------ le grand moment
let current = null;
/**
 * Grand moment d'un critique (ou d'un échec critique). o : { sig (signature), fumble, total, titre (texte affiché, déjà
 * traduit), x, y (point du dé ; centre de l'écran sinon), motion ('normal' | 'reduced' | 'none'), dureeMs (3600) }.
 * Renvoie une promesse résolue à la fin (ou quand on le passe d'un toucher ou d'Échap). Rien ne reste derrière.
 */
export function grandMoment(o = {}) {
  if (typeof document === 'undefined' || o.motion === 'none') return Promise.resolve();
  current?.stop();
  const W = window.innerWidth, H = window.innerHeight;
  const x = o.x ?? W / 2, y = o.y ?? H / 2;
  const sig = o.fumble ? 'fumble' : SIGNATURES.includes(o.sig) ? o.sig : 'flames';
  const still = o.motion === 'reduced';
  const dur = still ? 2400 : (o.dureeMs || 3600);
  const root = document.createElement('div');
  root.className = `d3-moment d3-sig-${sig}${still ? ' d3-still' : ''}`;
  root.setAttribute('aria-hidden', 'true');
  root.dataset.sig = sig;
  root.style.cssText = 'position:fixed;inset:0;z-index:988;display:grid;place-items:center;pointer-events:auto;cursor:pointer;touch-action:manipulation';
  root.innerHTML = '<div class="d3-moment-c" style="display:grid;justify-items:center;gap:.2em;text-align:center"><span class="d3-moment-n"></span><span class="d3-moment-t"></span></div>';
  const n = root.querySelector('.d3-moment-n'), tt = root.querySelector('.d3-moment-t');
  n.textContent = String(o.total ?? '');
  tt.textContent = o.titre || '';
  n.style.cssText = `font:900 clamp(96px,28vmin,320px)/1 var(--font-num,Bitter,serif);color:${INK[sig]};-webkit-text-stroke:3px rgba(0,0,0,.6);text-shadow:0 6px 24px rgba(0,0,0,.55),0 0 40px rgba(0,0,0,.35);font-variant-numeric:tabular-nums`;
  tt.style.cssText = `font:800 clamp(22px,5vmin,48px)/1.1 var(--font-head,var(--font-num,serif));color:${INK[sig]};-webkit-text-stroke:1px rgba(0,0,0,.55);text-shadow:0 2px 10px rgba(0,0,0,.6);letter-spacing:.02em;padding:0 .5em`;
  document.body.appendChild(root);
  let done = false, resolve;
  const p = new Promise((r) => { resolve = r; });
  const anims = [];
  const A = (el, k, opt) => { try { const a = el.animate(k, opt); anims.push(a); return a; } catch (e) { return null; } };
  // voile : assombrit sans masquer (le texte de l'écran reste deviné), puis s'efface
  A(root, [{ background: 'rgba(0,0,0,0)' }, { background: 'rgba(0,0,0,.42)', offset: still ? 0.1 : 0.08 }, { background: 'rgba(0,0,0,.42)', offset: 0.85 }, { background: 'rgba(0,0,0,0)' }], { duration: dur, fill: 'forwards' });
  if (still) {
    A(root.firstChild, [{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], { duration: dur, fill: 'forwards' });
  } else {
    if (sig === 'fumble') {
      // le chiffre arrive, hésite, puis s'affaisse de travers ; des étoiles tournent au-dessus
      A(n, [{ transform: 'translateY(-40vh) scale(1.3)', opacity: 0 }, { transform: 'translateY(0) scale(1)', opacity: 1, offset: 0.12 }, { transform: 'translateY(-6px) rotate(-4deg)', offset: 0.22 }, { transform: 'translateY(0) rotate(3deg)', offset: 0.3 }, { transform: 'translateY(18px) rotate(14deg) scaleY(.9)', offset: 0.45 }, { transform: 'translateY(14px) rotate(11deg) scaleY(.92)', offset: 0.85 }, { transform: 'translateY(30px) rotate(14deg)', opacity: 0 }], { duration: dur, easing: 'ease-out', fill: 'forwards' });
    } else {
      // le chiffre claque : très grand puis posé avec un léger rebond, l'écran tremble à peine
      A(n, [{ transform: 'scale(2.8)', opacity: 0 }, { transform: 'scale(.92)', opacity: 1, offset: 0.09 }, { transform: 'scale(1.04)', offset: 0.13 }, { transform: 'scale(1)', offset: 0.17 }, { transform: 'scale(1)', opacity: 1, offset: 0.85 }, { transform: 'scale(1.08)', opacity: 0 }], { duration: dur, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'forwards' });
      A(root.firstChild, [{ transform: 'translate(0,0)' }, { transform: 'translate(-7px,4px)', offset: 0.1 }, { transform: 'translate(6px,-3px)', offset: 0.12 }, { transform: 'translate(-3px,2px)', offset: 0.14 }, { transform: 'translate(0,0)', offset: 0.17 }, { transform: 'translate(0,0)' }], { duration: dur });
    }
    A(tt, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 0, offset: 0.12 }, { opacity: 1, transform: 'translateY(0)', offset: 0.2 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], { duration: dur, fill: 'forwards' });
    // onde de choc et particules
    if (sig !== 'fumble') {
      add({ life: 0.7, draw(c, s) {
        const k = s.t / s.life; const rad = 20 + k * Math.max(W, H) * 0.9;
        c.strokeStyle = `rgba(255,255,255,${0.55 * (1 - k)})`; c.lineWidth = 10 * (1 - k) + 2;
        c.beginPath(); c.arc(x, y, rad, 0, Math.PI * 2); c.stroke();
      } });
    }
    const fx = (sig === 'fumble' ? fumbleFx : FX[sig])(W, H, x, y);
    add({ life: dur / 1000, draw: (c, s) => { c.save(); c.globalAlpha = Math.min(1, (dur / 1000 - s.t) / 0.5); fx(c, s); c.restore();
      if (sig === 'fumble') {
        // étoiles qui tournent au-dessus du chiffre
        const r = n.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top - 10;
        c.fillStyle = `rgba(255,236,140,${Math.min(1, s.t * 2) * Math.max(0, 1 - Math.max(0, s.t - 2.8) / 0.6)})`;
        for (let i = 0; i < 3; i++) { const a = s.t * 4 + (i * Math.PI * 2) / 3; const px = cx + Math.cos(a) * r.width * 0.35, py = cy + Math.sin(a) * 10; starShape(c, px, py, 9); }
      } } });
  }
  const stop = () => {
    if (done) return;
    done = true;
    for (const a of anims) { try { a.cancel(); } catch (e) { /* */ } }
    root.remove();
    systems = [];
    document.removeEventListener('keydown', key);
    if (current?.root === root) current = null;
    resolve();
  };
  const key = (e) => { if (e.key === 'Escape') stop(); };
  root.addEventListener('pointerdown', (e) => { e.preventDefault(); stop(); });
  document.addEventListener('keydown', key);
  setTimeout(stop, dur + 30);
  current = { root, stop };
  return p;
}
function starShape(c, x, y, r) {
  c.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5; const rr = i % 2 ? r * 0.45 : r; c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  c.closePath(); c.fill();
}
/** Le grand moment en cours (tests) : signature, ou null. */
export const momentEnCours = () => (current?.root?.isConnected ? current.root.dataset.sig : null);
/** Arrête le grand moment en cours et les éclats. */
export function arreterMoments() { current?.stop(); systems = []; }

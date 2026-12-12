/* Documents à révéler par morceaux (3.1, lot 6, MJ10), écran Documents (views/documents.js) : lettre déchirée, carte au
   trésor en fragments, énigme. Le serveur décide de tout (services/morceaux.js) : qui tient quel morceau, ce que vaut une
   réponse d'énigme (qui ne part jamais vers un client). Ici : préparer (MJ ; une carte est découpée dans le navigateur
   du MJ, l'image entière n'est jamais envoyée), donner un morceau (toute la table, certains joueurs, le garder), voir le
   document recollé avec les morceaux reçus (les autres en creux), proposer une réponse.
   Révélation animée : un morceau qui arrive sur cet appareil passe par le compteur commun des grands moments
   (views/_fss-moment.js : un grand moment au plus par minute, sinon un simple éclat ; « Animations : Aucune » : rien ne
   bouge, la phrase est dite). L'écran de table joue le sien (révélation du lot 4) pour un morceau donné à toute la
   table. */
import { esc } from '../core/util.js';
import { sheet } from '../core/dom.js';
import { P } from '../core/icons.js';
import { members, uploadFile, refreshEntries } from './_mj.js';
import { sorteMoment, dire } from './_fss-moment.js';
import { decouper, grille, KINDS, MORCEAUX_LIMITS } from '../../../shared/morceaux.js';

// icônes (24 × 24, trait, dessins originaux) : morceau déchiré, énigme
Object.assign(P, {
  mxPiece: 'M5 3h9l5 5v4l-2 1.5 1.5 2-1.5 2 2 1.5V21H5v-3l2-1.5-1.5-2 1.5-2L5 11z',
  mxRiddle: 'M9 9a3 3 0 1 1 4.5 2.6c-.9.5-1.5 1.2-1.5 2.4M12 18h.01M4 4h16v16H4z',
});
const KIND_ICON = { letter: 'mjLetter', map: 'map', riddle: 'mxRiddle' };

export const docKey = (ctx, id) => ctx.path(`/documents/${encodeURIComponent(id)}`);
export const estEnMorceaux = (e) => !!e?.data?.pieces;

/** Carte d'un document en morceaux dans la galerie (MJ : où il en est ; joueur : l'ouvrir). */
export function carteHtml(ctx, e, { gm = false } = {}) {
  const { th, icon } = ctx;
  const kind = KINDS.includes(e.data?.kind) ? e.data.kind : 'letter';
  const n = Number(e.data?.pieces?.n) || 0;
  const vis = e.visibility === 'group' ? th('monde.mx.visAll') : e.visibility === 'custom' ? th('monde.mx.visSome') : th('mj.doc.secret');
  const etat = kind !== 'riddle' ? `<span class="pill line">${th('monde.mx.nPieces', { n })}</span>` : e.data?.riddle?.solved ? `<span class="pill ok">${icon('check')}${th('monde.mx.solvedShort')}</span>` : '';
  return `<article class="card mj-doc mx-card${e.visibility !== 'gm' ? ' revealed' : ''}" data-key="d-${esc(e.id)}" aria-labelledby="dt-${esc(e.id)}">
    <button type="button" class="mj-doc-open" data-a="mx-ouvrir" data-id="${esc(e.id)}" aria-label="${th('monde.mx.open', { title: e.title })}"><span class="mj-thumb mj-thumb-ic" aria-hidden="true">${icon(KIND_ICON[kind])}</span></button>
    <div class="mj-doc-b"><h3 id="dt-${esc(e.id)}">${esc(e.title)}</h3>
      <div class="row"><span class="pill line">${icon('mxPiece')}${th('monde.mx.kind.' + kind)}</span>${etat}</div>
      ${gm ? `<span class="small muted">${icon(e.visibility === 'gm' ? 'eyeoff' : 'eye')} ${vis}</span>` : ''}
      <div class="row end">${gm && e.mine ? `<button type="button" class="iconbtn sm" data-a="doc-delete" data-id="${esc(e.id)}" aria-label="${th('mj.doc.delete', { title: e.title })}">${icon('trash')}</button>` : ''}<button type="button" class="btn sm${gm ? ' primary' : ''}" data-a="mx-ouvrir" data-id="${esc(e.id)}">${icon(gm ? 'mxPiece' : 'eye')}<span>${th(gm ? 'monde.mx.manage' : 'monde.mx.see')}</span></button></div>
    </div></article>`;
}

// ------------------------------------------------------------ bords déchirés (déterministes : même document, mêmes bords)
function alea(seed) {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6D2B79F5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** k décalages dans [-1, 1] pour une déchirure (même graine : même déchirure). */
export const dechirure = (seed, k = 14) => { const r = alea(seed); return Array.from({ length: k }, () => r() * 2 - 1); };
const A = 6; // amplitude d'une déchirure de lettre (px)
/** clip-path d'une bande de lettre : bord du haut = déchirure i, bord du bas = déchirure i + 1 (droits aux extrémités). */
export function bandeClip(seed, i, n) {
  const k = 14;
  const pts = (o, haut) => o.map((v, j) => `${((j + 1) * 100 / (k + 1)).toFixed(2)}% ${haut ? `${(A - v * A).toFixed(1)}px` : `calc(100% - ${(A + v * A).toFixed(1)}px)`}`);
  const top = i > 0 ? pts(dechirure(`${seed}:${i}`, k), true) : [];
  const bot = i < n - 1 ? pts(dechirure(`${seed}:${i + 1}`, k), false).reverse() : [];
  return `polygon(0% 0%, ${top.length ? top.join(', ') + ', ' : ''}100% 0%, 100% 100%, ${bot.length ? bot.join(', ') + ', ' : ''}0% 100%)`;
}

// ------------------------------------------------------------ carte découpée dans le navigateur du MJ
/**
 * Découpe une image en n morceaux aux bords déchirés (lignes partagées entre voisins : les morceaux se recollent
 * exactement). Rend { ratio, pieces: [{ blob, x, y, w, h }] } (place en fractions de l'image entière).
 */
export async function couper(file, n, seed) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
  const W = Math.round(bmp.width * s), H = Math.round(bmp.height * s);
  const { cols, rows } = grille(n);
  const parLigne = Array.from({ length: rows }, (_, r) => (r < rows - 1 ? cols : n - cols * (rows - 1)));
  const ch = H / rows;
  const amp = 0.07 * Math.min(W / cols, ch);
  // lignes horizontales : déchirures sur toute la largeur (points tous les W / 48), bords de l'image droits
  const K = 48;
  const hl = Array.from({ length: rows + 1 }, (_, r) => {
    const o = r === 0 || r === rows ? Array(K + 1).fill(0) : [0, ...dechirure(`${seed}:h${r}`, K - 1), 0];
    return o.map((v, j) => [(j * W) / K, r * ch + v * amp]);
  });
  const yAt = (r, x) => { const l = hl[r]; const j = Math.min(K - 1, Math.floor((x / W) * K)); const [x0, y0] = l[j], [x1, y1] = l[j + 1]; return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0 || 1); };
  const seg = (r, xa, xb) => { const out = [[xa, yAt(r, xa)]]; for (const p of hl[r]) if (p[0] > Math.min(xa, xb) && p[0] < Math.max(xa, xb)) out.push(p); out.push([xb, yAt(r, xb)]); return xa <= xb ? out : out.sort((a, b) => b[0] - a[0]); };
  const vseg = (r, c, x, haut, bas) => {
    const kv = 10;
    const o = x <= 0 || x >= W ? Array(kv).fill(0) : dechirure(`${seed}:v${r}:${c}`, kv);
    return o.map((v, j) => [x + v * amp, haut + ((bas - haut) * (j + 1)) / (kv + 1)]);
  };
  const pieces = [];
  for (let r = 0, i = 0; r < rows; r++) {
    const cw = W / parLigne[r];
    for (let c = 0; c < parLigne[r]; c++, i++) {
      const xa = c * cw, xb = (c + 1) * cw;
      const poly = [...seg(r, xa, xb), ...vseg(r, c + 1, xb, yAt(r, xb), yAt(r + 1, xb)), ...seg(r + 1, xb, xa), ...vseg(r, c, xa, yAt(r + 1, xa), yAt(r, xa))];
      const bx = Math.max(0, Math.floor(Math.min(...poly.map((p) => p[0])))), by = Math.max(0, Math.floor(Math.min(...poly.map((p) => p[1]))));
      const bw = Math.min(W, Math.ceil(Math.max(...poly.map((p) => p[0])))) - bx, bh = Math.min(H, Math.ceil(Math.max(...poly.map((p) => p[1])))) - by;
      const cv = document.createElement('canvas'); cv.width = bw; cv.height = bh;
      const g = cv.getContext('2d');
      g.translate(-bx, -by);
      g.beginPath(); poly.forEach(([x, y], j) => (j ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.clip();
      g.drawImage(bmp, 0, 0, W, H);
      const blob = await new Promise((ok) => cv.toBlob((b) => ok(b), 'image/png'));
      pieces.push({ blob, x: bx / W, y: by / H, w: bw / W, h: bh / H });
    }
  }
  bmp.close?.();
  return { ratio: W / H, pieces };
}

// ------------------------------------------------------------ préparer (MJ)
/** Feuille « Document en morceaux » : lettre (texte coupé en n), carte (image coupée en n), énigme (question, réponses). */
export function preparer(ctx) {
  const { th, icon } = ctx;
  const body = `<form class="form mx-form" novalidate>
    <div class="field full"><label for="mx-title">${th('mj.titleField')} <span class="req" aria-hidden="true">*</span></label><input id="mx-title" name="title" maxlength="200" required autocomplete="off"></div>
    <fieldset class="field full"><legend>${th('monde.mx.kind')}</legend><div class="seg">${KINDS.map((k, i) => `<label><input type="radio" name="kind" value="${k}"${i ? '' : ' checked'}><span>${icon(KIND_ICON[k])}${th('monde.mx.kind.' + k)}</span></label>`).join('')}</div></fieldset>
    <div class="field full" data-for="letter riddle"><label for="mx-body" data-l="letter">${th('monde.mx.letterText')}</label><label for="mx-body" data-l="riddle" hidden>${th('monde.mx.question')}</label><textarea id="mx-body" name="body" rows="5" maxlength="${MORCEAUX_LIMITS.body}"></textarea></div>
    <div class="field full" data-for="map" hidden><label for="mx-file">${th('monde.mx.image')}</label><input id="mx-file" name="file" type="file" accept="image/png,image/jpeg,image/webp"><span class="hint">${th('monde.mx.imageHint')}</span></div>
    <div class="field" data-for="letter map"><label for="mx-n">${th('monde.mx.count')}</label><input id="mx-n" name="n" type="number" min="2" max="${MORCEAUX_LIMITS.pieces}" value="3"></div>
    <div class="field full" data-for="riddle" hidden><label for="mx-answers">${th('monde.mx.answers')}</label><textarea id="mx-answers" name="answers" rows="2" maxlength="1200" autocomplete="off"></textarea><span class="hint">${th('monde.mx.answersHint')}</span></div>
    <div class="field full" data-for="riddle" hidden><label for="mx-reward">${th('monde.mx.reward')}</label><textarea id="mx-reward" name="reward" rows="3" maxlength="${MORCEAUX_LIMITS.body}"></textarea><span class="hint">${th('monde.mx.rewardHint')}</span></div>
    <div class="form-err" role="alert"></div><button type="submit" hidden></button></form>`;
  const s = sheet({
    title: `${icon('mxPiece')} ${th('monde.mx.new')}`, body, wide: true,
    foot: `<span class="pill line">${icon('eyeoff')}${th('mj.doc.secret')}</span><button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${icon('check')}<span>${th('mj.doc.prepare')}</span></button>`,
  });
  const f = s.el.querySelector('form');
  const el = (n) => f.querySelector(`[name="${n}"]`);
  const err = (m) => { f.querySelector('.form-err').textContent = m; };
  const kind = () => f.querySelector('input[name="kind"]:checked')?.value || 'letter';
  const montrer = () => {
    const k = kind();
    for (const x of f.querySelectorAll('[data-for]')) x.hidden = !x.dataset.for.split(' ').includes(k);
    for (const x of f.querySelectorAll('[data-l]')) x.hidden = x.dataset.l !== k;
  };
  f.addEventListener('change', montrer);
  setTimeout(() => el('title')?.focus(), 40);
  const ok = s.el.querySelector('[data-ok]');
  const submit = async (ev) => {
    ev?.preventDefault();
    const title = el('title').value.trim();
    if (!title) { err(ctx.t('ui.required', { label: ctx.t('mj.titleField') })); el('title').focus(); return; }
    const k = kind();
    const n = Math.max(2, Math.min(MORCEAUX_LIMITS.pieces, Math.trunc(Number(el('n').value) || 3)));
    const input = { kind: k, title, body: '', pieces: [] };
    if (k === 'letter') {
      const txt = el('body').value.trim();
      if (!txt) { err(ctx.t('monde.mx.needText')); el('body').focus(); return; }
      input.pieces = decouper(txt, n).map((b) => ({ body: b }));
    } else if (k === 'riddle') {
      input.body = el('body').value.trim();
      input.answers = el('answers').value.split('\n').map((x) => x.trim()).filter(Boolean);
      if (!input.body) { err(ctx.t('monde.mx.needQuestion')); el('body').focus(); return; }
      if (!input.answers.length) { err(ctx.t('monde.mx.needAnswer')); el('answers').focus(); return; }
      const reward = el('reward').value.trim();
      if (reward) input.pieces = [{ body: reward }];
    }
    const file = el('file')?.files?.[0] || null;
    if (k === 'map' && !file) { err(ctx.t('monde.mx.needImage')); el('file').focus(); return; }
    ok.disabled = true;
    try {
      if (k === 'map') {
        const cut = await couper(file, n, `${Date.now()}:${title}`);
        input.ratio = cut.ratio;
        for (const [i, p] of cut.pieces.entries()) {
          const a = await uploadFile(ctx, new File([p.blob], `morceau-${i + 1}.png`, { type: 'image/png' }), 'gm');
          input.pieces.push({ assetId: a.id, x: p.x, y: p.y, w: p.w, h: p.h });
        }
      }
      const res = await ctx.api.post(ctx.path('/documents'), input, { queue: false, label: 'note' });
      refreshEntries(ctx);
      s.close(true);
      ctx.set({ mx: res.document.id });
      ctx.toast(ctx.t('mj.doc.prepared', { title }), { type: 'ok' });
    } catch (x) { ok.disabled = false; err(x.message); }
  };
  f.addEventListener('submit', submit);
  ok.onclick = submit;
}

// ------------------------------------------------------------ donner un morceau (MJ)
function donnerSheet(ctx, doc, piece) {
  const { th, icon } = ctx;
  const joueurs = members(ctx).filter((m) => m.role !== 'gm');
  const to = piece.to;
  const cur = to === 'group' ? 'group' : Array.isArray(to) && to.length ? 'some' : 'gm';
  const radio = (v, label) => `<label><input type="radio" name="a" value="${v}"${cur === v ? ' checked' : ''}><span>${label}</span></label>`;
  const body = `<form class="form" novalidate><fieldset class="field full"><legend>${th('monde.mx.who')}</legend><div class="seg">${radio('group', th('monde.mx.toAll'))}${radio('some', th('monde.mx.toSome'))}${radio('gm', th('monde.mx.keep'))}</div></fieldset>
    <fieldset class="field full mx-qui"><legend class="sr">${th('monde.mx.toSome')}</legend>${joueurs.map((m) => `<label class="check"><input type="checkbox" name="u" value="${esc(m.id)}"${Array.isArray(to) && to.includes(m.id) ? ' checked' : ''}><span>${esc(m.displayName || m.username)}</span></label>`).join('') || `<p class="muted small">${th('monde.mx.noPlayers')}</p>`}</fieldset>
    <div class="form-err" role="alert"></div></form>`;
  const s = sheet({
    title: `${icon('mxPiece')} ${esc(piece.title)}`, body,
    foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${icon('check')}<span>${th('monde.mx.give')}</span></button>`,
  });
  const f = s.el.querySelector('form');
  f.addEventListener('change', (e) => { if (e.target.name === 'u' && e.target.checked) f.querySelector('input[name="a"][value="some"]').checked = true; });
  s.el.querySelector('[data-ok]').onclick = async () => {
    const mode = f.querySelector('input[name="a"]:checked')?.value || 'gm';
    const a = mode === 'some' ? [...f.querySelectorAll('input[name="u"]:checked')].map((x) => x.value) : mode;
    if (mode === 'some' && !a.length) { f.querySelector('.form-err').textContent = ctx.t('monde.mx.pickSome'); return; }
    try {
      const res = await ctx.api.post(ctx.path(`/documents/${doc.id}/donner`), { piece: piece.id, a }, { queue: false, label: 'reveal' });
      ctx.store.set(docKey(ctx, doc.id), res);
      refreshEntries(ctx);
      s.close(true);
      ctx.toast(ctx.t(mode === 'gm' ? 'monde.mx.kept' : 'monde.mx.given', { title: piece.title }), { type: 'ok' });
    } catch (x) { f.querySelector('.form-err').textContent = x.message; }
  };
}

// ------------------------------------------------------------ le document recollé
const VUS = (ctx) => `gdg.mx.vus:${ctx.me?.id || ''}:${ctx.cid || ''}`;
function vus(ctx) { try { return JSON.parse(localStorage.getItem(VUS(ctx)) || '{}') || {}; } catch { return {}; } }
function noter(ctx, docId, ids) { try { const v = vus(ctx); v[docId] = ids.slice(0, 50); const ks = Object.keys(v); if (ks.length > 200) delete v[ks[0]]; localStorage.setItem(VUS(ctx), JSON.stringify(v)); } catch { /* stockage refusé */ } }

/* Dernière arrivée sur le document ouvert ({ doc, sorte }) : rendue dans le gabarit (data-moment), pour qu'un rendu
   suivant (temps réel, liste rafraîchie) ne retire pas le liseré posé à l'arrivée ; oubliée quand on ouvre ou ferme. */
let arrivee = null;

/** Morceaux arrivés depuis la dernière fois sur cet appareil : révélation animée (grand moment, éclat ou phrase). */
function revelerNouveaux(ctx, st) {
  const doc = st.document;
  const ids = st.pieces.map((p) => p.id);
  const avant = vus(ctx)[doc.id];
  noter(ctx, doc.id, ids);
  if (doc.mine) return; // le MJ qui donne ne se fait pas la surprise
  const neufs = st.pieces.filter((p) => !(avant || []).includes(p.id));
  if (!neufs.length) return;
  const phrase = ctx.t('monde.mx.arrived', { n: neufs.length, title: doc.title });
  dire(phrase);
  const sorte = sorteMoment();
  arrivee = { doc: doc.id, sorte };
  if (sorte === 'none') return;
  setTimeout(() => {
    neufs.forEach((p, k) => {
      const el = document.querySelector(`[data-mx-piece="${CSS.escape(p.id)}"]`);
      if (!el?.animate) return;
      if (sorte === 'big') {
        const r = alea(p.id);
        el.animate([
          { transform: `translate(${(r() * 2 - 1) * 60}px, ${-40 - r() * 60}px) rotate(${(r() * 2 - 1) * 14}deg) scale(1.25)`, opacity: 0, filter: 'drop-shadow(0 0 0 transparent)' },
          { opacity: 1, offset: 0.55, filter: 'drop-shadow(0 0 14px var(--or, currentColor))' },
          { transform: 'none', opacity: 1, filter: 'drop-shadow(0 0 0 transparent)' },
        ], { duration: 1300, delay: k * 220, easing: 'cubic-bezier(.2, .7, .2, 1)', fill: 'backwards' });
      } else {
        el.animate([{ filter: 'drop-shadow(0 0 0 transparent)' }, { filter: 'drop-shadow(0 0 12px var(--or, currentColor))' }, { filter: 'drop-shadow(0 0 0 transparent)' }], { duration: 900, easing: 'ease-out' });
      }
    });
  }, 0);
}

function destinataires(ctx, to) {
  if (to === 'group') return ctx.t('monde.mx.toAll');
  if (!Array.isArray(to) || !to.length) return ctx.t('monde.mx.kept0');
  const names = new Map(members(ctx).map((m) => [m.id, m.displayName || m.username]));
  return to.map((u) => names.get(u) || '?').join(', ');
}
function gmTools(ctx, doc, p, { label = '' } = {}) {
  const { icon } = ctx;
  return `<div class="row mx-gm small"><span class="muted">${icon(p.to === 'group' ? 'users' : Array.isArray(p.to) && p.to.length ? 'user' : 'eyeoff')} ${esc(destinataires(ctx, p.to))}</span><button type="button" class="btn sm" data-a="mx-donner" data-doc="${esc(doc.id)}" data-piece="${esc(p.id)}">${icon('mxPiece')}<span>${esc(label || ctx.t('monde.mx.giveTo'))}</span></button></div>`;
}
function lettre(ctx, st, gm) {
  const { th } = ctx;
  const doc = st.document;
  const par = new Map(st.pieces.map((p) => [p.data?.piece?.i, p]));
  return `<div class="mx-lettre">${Array.from({ length: st.n }, (_, i) => {
    const p = par.get(i);
    const clip = `clip-path:${bandeClip(doc.id, i, st.n)}`;
    if (!p) return `<div class="mx-bande mx-manque" style="${clip}"><span class="small">${th('monde.mx.missing', { i: i + 1, n: st.n })}</span></div>`;
    return `<div class="mx-bande-w" data-mx-piece="${esc(p.id)}"><div class="mx-bande${p.visibility === 'gm' ? ' mx-garde' : ''}" style="${clip}" role="group" aria-label="${th('monde.mx.pieceN', { i: i + 1, n: st.n })}">${p.body ? `<div class="prose">${ctx.md(p.body)}</div>` : ''}</div>${gm ? gmTools(ctx, doc, p) : ''}</div>`;
  }).join('')}</div>`;
}
function carte(ctx, st, gm) {
  const { th } = ctx;
  const doc = st.document;
  const ratio = Number(doc.data?.pieces?.ratio) || 4 / 3;
  const pct = (v) => `${(Math.min(1, Math.max(0, Number(v) || 0)) * 100).toFixed(3)}%`;
  const imgs = st.pieces.filter((p) => p.image).map((p) => {
    const g = p.data?.piece || {};
    return `<img class="mx-frag${p.visibility === 'gm' ? ' mx-garde' : ''}" data-mx-piece="${esc(p.id)}" src="${esc(p.image)}" alt="${th('monde.mx.pieceN', { i: (g.i ?? 0) + 1, n: st.n })}" style="left:${pct(g.x)};top:${pct(g.y)};width:${pct(g.w)};height:${pct(g.h)}" loading="lazy" decoding="async">`;
  }).join('');
  const list = gm ? `<ol class="mx-liste">${st.pieces.map((p) => `<li>${esc(p.title)} ${gmTools(ctx, doc, p)}</li>`).join('')}</ol>` : '';
  return `<div class="mx-carte" style="aspect-ratio:${ratio.toFixed(4)}" role="img" aria-label="${th('monde.mx.mapHeld', { k: st.pieces.filter((p) => gm ? p.visibility !== 'gm' : true).length, n: st.n })}">${imgs}</div>${list}`;
}
function enigme(ctx, st, gm) {
  const { th, icon } = ctx;
  const doc = st.document;
  const r = doc.data?.riddle || {};
  const msg = ctx.ui.mxMsg?.id === doc.id ? ctx.ui.mxMsg : null;
  const form = r.solved ? `<p class="banner ok mx-ok" role="status">${icon('check')} ${th('monde.mx.solved', { who: r.solved.by || '?' })}</p>`
    : gm ? `<p class="small muted">${th('monde.mx.tries', { n: r.tries || 0 })}</p>`
      : ctx.role === 'guest' ? '' // un invité lit l'énigme sans y répondre (refusé par le serveur)
      : `<form class="row mx-rep" data-form="mx-repondre" data-id="${esc(doc.id)}" novalidate><label class="sr" for="mx-r-${esc(doc.id)}">${th('monde.mx.answer')}</label><input id="mx-r-${esc(doc.id)}" name="reponse" maxlength="${MORCEAUX_LIMITS.answer}" autocomplete="off" required placeholder="${th('monde.mx.answerPh')}"><button type="submit" class="btn primary">${icon('check')}<span>${th('monde.mx.propose')}</span></button></form>`;
  const fb = msg ? `<p class="small mx-fb ${msg.ok ? 'ok' : 'bad'}" role="status" aria-live="polite">${esc(msg.text)}</p>` : '<p class="small mx-fb" role="status" aria-live="polite"></p>';
  const rec = st.pieces.length ? `<div class="mx-recomp"><h4 class="mj-h3">${icon('star')} ${th('monde.mx.rewardTitle')}</h4>${st.pieces.map((p) => `<div class="card inner mx-bande-r${p.visibility === 'gm' ? ' mx-garde' : ''}" data-mx-piece="${esc(p.id)}">${p.body ? `<div class="prose">${ctx.md(p.body)}</div>` : ''}${p.image ? `<img class="mx-img" src="${esc(p.image)}" alt="">` : ''}${gm ? gmTools(ctx, doc, p) : ''}</div>`).join('')}</div>` : '';
  const show = gm ? gmTools(ctx, doc, { id: doc.id, to: doc.to, title: doc.title }, { label: ctx.t('monde.mx.showRiddle') }) : '';
  const reset = gm ? `<button type="button" class="btn sm ghost" data-a="mx-reponses" data-doc="${esc(doc.id)}">${icon('edit')}<span>${th('monde.mx.changeAnswer')}</span></button>` : '';
  return `<div class="mx-enigme"><div class="prose mx-q">${ctx.md(doc.body || '')}</div>${form}${fb}${show}${reset ? `<div class="row">${reset}</div>` : ''}${rec}</div>`;
}

/** Section du document ouvert (ctx.ui.mx) : recollé, morceaux reçus, en creux ceux qui manquent ; outils du MJ. */
export function sectionHtml(ctx) {
  const id = ctx.ui.mx;
  if (!id) return '';
  const { th, icon } = ctx;
  const q = ctx.use(docKey(ctx, id));
  if (q.loading && !q.data) return '<div class="card mx-doc" aria-busy="true"></div>';
  if (q.error) return `<div class="card mx-doc"><p class="bad">${esc(q.error.message || '')}</p><button type="button" class="btn sm" data-a="mx-fermer">${th('ui.close')}</button></div>`;
  const st = q.data;
  if (!st) return '';
  const doc = st.document;
  const gm = doc.to !== undefined; // le serveur ne donne les destinataires qu'aux MJ
  const kind = KINDS.includes(doc.data?.kind) ? doc.data.kind : 'letter';
  const held = kind === 'riddle' ? null : gm ? st.pieces.filter((p) => p.visibility !== 'gm').length : st.pieces.length;
  revelerNouveaux(ctx, st);
  const corps = kind === 'map' ? carte(ctx, st, gm) : kind === 'riddle' ? enigme(ctx, st, gm) : lettre(ctx, st, gm);
  const moment = arrivee?.doc === doc.id ? ` data-moment="${esc(arrivee.sorte)}"` : '';
  return `<section class="card mx-doc" data-key="mx-${esc(doc.id)}" data-kind="${kind}"${moment} aria-labelledby="mx-h-${esc(doc.id)}">
    <div class="row between"><h2 id="mx-h-${esc(doc.id)}" class="mj-h2">${icon(KIND_ICON[kind])} ${esc(doc.title)}</h2><button type="button" class="iconbtn" data-a="mx-fermer" aria-label="${th('ui.close')}">${icon('x')}</button></div>
    ${held !== null ? `<p class="small muted" data-key="mx-count">${th(gm ? 'monde.mx.givenCount' : 'monde.mx.heldCount', { k: held, n: st.n })}</p>` : ''}
    ${corps}</section>`;
}

/** Actions et formulaires de l'écran Documents. */
export const morceauxActions = {
  'mx-new': (el, ctx) => preparer(ctx),
  'mx-ouvrir': (el, ctx) => { arrivee = null; ctx.set({ mx: el.dataset.id, mxMsg: null }); },
  'mx-fermer': (el, ctx) => { arrivee = null; ctx.set({ mx: null, mxMsg: null }); },
  'mx-donner': (el, ctx) => {
    const st = ctx.store.get(docKey(ctx, el.dataset.doc));
    if (!st) return;
    const p = el.dataset.piece === st.document.id ? { id: st.document.id, to: st.document.to, title: st.document.title } : st.pieces.find((x) => x.id === el.dataset.piece);
    if (p) donnerSheet(ctx, st.document, p);
  },
  'mx-reponses': async (el, ctx) => {
    const v = await ctx.form({ title: ctx.t('monde.mx.changeAnswer'), fields: [{ id: 'answers', label: ctx.t('monde.mx.answers'), type: 'textarea', rows: 3, required: true, hint: ctx.t('monde.mx.answersHint'), full: true }], ok: ctx.t('ui.save') });
    if (!v) return;
    const res = await ctx.api.put(ctx.path(`/documents/${el.dataset.doc}/reponses`), { answers: String(v.answers).split('\n').map((x) => x.trim()).filter(Boolean) }, { queue: false, label: 'note' });
    ctx.store.set(docKey(ctx, el.dataset.doc), res);
    ctx.toast(ctx.t('ui.saved'), { type: 'ok' });
  },
};
export const morceauxForms = {
  'mx-repondre': async (f, ctx, values) => {
    const id = f.dataset.id;
    try {
      const r = await ctx.api.post(ctx.path(`/documents/${id}/repondre`), { reponse: values.reponse }, { queue: false, label: 'note' });
      if (r.ok) {
        ctx.ui.mxMsg = { id, ok: true, text: ctx.t('monde.mx.right') };
        ctx.store.invalidate(docKey(ctx, id));
        ctx.play?.('ok');
      } else {
        ctx.ui.mxMsg = { id, ok: false, text: ctx.t('monde.mx.wrong', { n: r.tries }) };
        f.reset();
        const inp = f.querySelector('input');
        inp?.animate?.([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(0)' }], { duration: 260 });
      }
    } catch (x) {
      ctx.ui.mxMsg = { id, ok: false, text: x.status === 429 ? ctx.t('monde.mx.slow') : x.message };
    }
    ctx.set({});
  },
};

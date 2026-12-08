/* Carte de héros (3.1, VP40, chantier heros-prestige) : le personnage en carte de collection holographique. Recto :
   portrait dans sa vitrine, nom, titre, classe, niveau ; verso : statistiques. Reflets selon l'angle (souris, ou
   inclinaison du téléphone : comme la lumière de VP17), retournée d'un geste (toucher, glisser, ou le bouton), imprimable
   au format d'une vraie carte (63 × 88 mm) et téléchargeable en PNG dessiné dans un canvas (sans bibliothèque).
   Seulement ce que la personne voit déjà de ce personnage (shared/carte-heros.js contenuCarte : liste fermée, rien de la
   fiche masquée) ; partage « état » : le recto seulement. Écran chargé à la demande (#/c/<cid>/heros/<id>). */
import { head, skel, errBox } from './_mj.js';
import { esc, initials } from '../core/util.js';
import { termText } from '../core/i18n.js';
import { motionLevel } from '../core/theme.js';
import { dist } from '../core/units.js';
import { announce } from '../core/dom.js';
import { getClass, getSpecies } from '../../../shared/rules/classes.js';
import { contenuCarte, nomFichierCarte } from '../../../shared/carte-heros.js';
import { portraitVitrine, titreTexte, cadreDuNiveau, chargerPortrait } from './_heros-portrait.js';

const charsKey = (ctx) => ctx.path('/characters');
const FR_AB = { str: 'FOR', dex: 'DEX', con: 'CON', int: 'INT', wis: 'SAG', cha: 'CHA' };
const EN_AB = { str: 'STR', dex: 'DEX', con: 'CON', int: 'INT', wis: 'WIS', cha: 'CHA' };
const sign = (n) => (n == null ? '—' : n >= 0 ? `+${n}` : `−${Math.abs(n)}`);

/** Personnage de la carte : celui de l'URL (parmi ceux que je vois), sinon mon personnage actif, sinon le premier. */
function chosen(ctx, items) {
  const id = ctx.route?.id;
  return (id && items.find((c) => c.id === id)) || items.find((c) => c.mine && c.status === 'active') || items.find((c) => c.mine) || null;
}

/** Textes de la carte (communs au HTML et au PNG). */
function textes(ctx, k) {
  const classe = k.classes.map((c) => { const def = getClass(c.id); const n = c.en ? termText(c.en, c.fr) : def ? termText(def.en, def.fr) : c.id; return [n, c.level].filter(Boolean).join(' '); }).join(' / ');
  const sp = k.espece ? (getSpecies(k.espece.id) || k.espece) : null;
  const espece = sp ? termText(sp.en, sp.fr) : '';
  const ab = ctx.lang === 'en' ? EN_AB : FR_AB;
  return { classe, espece, titre: titreTexte(ctx, k.vitrine), ab, campagne: ctx.campaign?.name || '' };
}

function recto(ctx, c, k, tx) {
  const { th } = ctx;
  const metal = cadreDuNiveau(k.niveau);
  return `<section class="hr-carte-f hr-carte-recto" aria-label="${th('hp.card.front')}">
    <div class="hr-carte-art">${portraitVitrine(ctx, { ...c, vitrine: k.vitrine }, { taille: 'xl', vitrine: k.vitrine, alt: k.nom })}</div>
    ${k.niveau ? `<p class="hr-carte-niv" data-metal="${esc(metal)}"><b>${esc(k.niveau)}</b><span>${th('hp.lv.level')}</span></p>` : ''}
    <div class="hr-carte-txt"><h2 class="hr-carte-nom">${esc(k.nom)}</h2>${tx.titre ? `<p class="hr-carte-titre">${esc(tx.titre)}</p>` : ''}
    ${tx.classe || tx.espece ? `<p class="hr-carte-ligne">${esc([tx.classe, tx.espece].filter(Boolean).join(' · '))}</p>` : ''}</div>
    <p class="hr-carte-pied">${esc([tx.campagne, k.joueur].filter(Boolean).join(' · '))}</p>
    <span class="hr-carte-holo" aria-hidden="true"></span><span class="hr-carte-reflet" aria-hidden="true"></span>
  </section>`;
}

function verso(ctx, k, tx) {
  const { th, t } = ctx;
  const d = k.dos;
  if (!d) return `<section class="hr-carte-f hr-carte-verso" aria-label="${th('hp.card.back')}"><h2 class="hr-carte-nom">${esc(k.nom)}</h2><p class="hr-carte-vide">${th(k.acces === 'name' ? 'hp.card.nameOnly' : 'hp.card.statusOnly')}</p></section>`;
  const stat = (lab, v) => `<div><dt>${esc(lab)}</dt><dd>${esc(v ?? '—')}</dd></div>`;
  return `<section class="hr-carte-f hr-carte-verso" aria-label="${th('hp.card.back')}">
    <h2 class="hr-carte-nom">${esc(k.nom)}</h2>
    <dl class="hr-carte-stats">${stat(t('w.perso.ac'), d.ca)}${stat(t('hp.card.hpMax'), d.pvMax)}${stat(t('hp.card.speed'), d.vitesse != null ? dist(d.vitesse) : null)}
      ${stat(t('hp.card.prof'), sign(d.maitrise))}${stat(t('hp.card.init'), sign(d.initiative))}${stat(t('hp.card.passive'), d.perception)}</dl>
    <ul class="hr-carte-carac">${d.carac.map((a) => `<li${d.sauvegardes.includes(a.id) ? ' class="sv"' : ''}><abbr>${esc(tx.ab[a.id])}</abbr><b>${esc(sign(a.mod))}</b><small>${esc(a.score ?? '—')}</small></li>`).join('')}</ul>
    ${d.sauvegardes.length ? `<p class="hr-carte-l"><b>${th('hp.card.saves')}</b> ${esc(d.sauvegardes.map((x) => tx.ab[x]).join(', '))}</p>` : ''}
    ${d.competences.length ? `<p class="hr-carte-l"><b>${th('hp.card.skills')}</b> ${esc(d.competences.map((s) => `${termText(s.en, s.fr)} ${sign(s.bonus)}`).join(', '))}</p>` : ''}
    ${d.exploits.length ? `<div class="hr-carte-exp"><b>${th('mj.pan.deeds')}</b><ul>${d.exploits.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
  </section>`;
}

// ------------------------------------------------------------ reflets selon l'angle (souris, inclinaison)
const geste = { el: null, x0: 0, y0: 0, t0: 0, moved: false, off: [] };
function poser(el, x, y) {
  // x, y : 0..1 (position de la lumière) ; la carte penche vers la lumière, au plus 10°
  el.style.setProperty('--hr-lx', x.toFixed(3));
  el.style.setProperty('--hr-ly', y.toFixed(3));
  el.style.setProperty('--hr-ry', `${((x - 0.5) * 20).toFixed(1)}deg`);
  el.style.setProperty('--hr-rx', `${((0.5 - y) * 16).toFixed(1)}deg`);
}
function brancher(ctx) {
  debrancher();
  const carte = () => document.querySelector('.view-heros .hr-carte');
  const vivant = () => motionLevel() === 'normal';
  const move = (e) => {
    const el = carte();
    if (!el || !vivant()) return;
    const r = el.getBoundingClientRect();
    if (geste.el && e.pointerId === geste.id && Math.hypot(e.clientX - geste.x0, e.clientY - geste.y0) > 12) geste.moved = true;
    if (e.pointerType === 'touch' && !geste.el) return;
    poser(el, Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)));
  };
  const down = (e) => {
    const el = e.target?.closest?.('.view-heros .hr-carte');
    if (!el || e.button > 0) return;
    Object.assign(geste, { el, id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: Date.now(), moved: false });
  };
  const up = (e) => {
    const g = geste.el;
    if (!g || e.pointerId !== geste.id) return;
    geste.el = null;
    const dx = e.clientX - geste.x0;
    // un toucher (sans glisser) ou un glissé horizontal franc : la carte se retourne
    if (!geste.moved || (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(e.clientY - geste.y0))) retourner(ctx);
  };
  const leave = () => { const el = carte(); if (el) { for (const p of ['--hr-lx', '--hr-ly', '--hr-rx', '--hr-ry']) el.style.removeProperty(p); } };
  const tilt = (e) => {
    const el = carte();
    if (!el || !vivant() || e.beta == null) return;
    poser(el, Math.min(1, Math.max(0, 0.5 + (Number(e.gamma) || 0) / 60)), Math.min(1, Math.max(0, 0.5 + ((Number(e.beta) || 45) - 45) / 60)));
  };
  const on = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); geste.off.push(() => t.removeEventListener(ev, fn, o)); };
  on(document, 'pointermove', move, { passive: true });
  on(document, 'pointerdown', down, { passive: true });
  on(document, 'pointerup', up, { passive: true });
  on(document, 'pointerleave', leave, { passive: true });
  on(window, 'deviceorientation', tilt, { passive: true });
}
function debrancher() { for (const f of geste.off.splice(0)) f(); geste.el = null; }

function retourner(ctx) {
  const c = document.querySelector('.view-heros .hr-carte');
  if (!c) return;
  const k = `hrFlip:${c.dataset.id}`;
  ctx.ui[k] = !ctx.ui[k];
  ctx.render();
  announce(ctx.t(ctx.ui[k] ? 'hp.card.srBack' : 'hp.card.srFront'));
}

// ------------------------------------------------------------ PNG dessiné dans un canvas
const W = 630, H = 880, GAP = 40;
function rond(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
/** Lignes coupées à la largeur donnée (au plus n lignes ; « … » à la fin si besoin). */
function lignes(g, s, w, n) {
  const mots = String(s || '').split(/\s+/).filter(Boolean); const out = []; let cur = '';
  for (const m of mots) { const t = cur ? `${cur} ${m}` : m; if (g.measureText(t).width <= w || !cur) cur = t; else { out.push(cur); cur = m; } }
  if (cur) out.push(cur);
  if (out.length > n) { out.length = n; out[n - 1] = `${out[n - 1].replace(/.$/, '')}…`; }
  return out;
}
const METAUX = { bronze: ['#e2a56b', '#8a5326'], argent: ['#f2f5f8', '#8892a0'], or: ['#ffe9a3', '#a77a12'], enlumine: ['#fff1c4', '#7d4fb0'] };

/** Image du portrait de la carte (photo du joueur, ou portrait dessiné en SVG), ou null : les initiales le remplacent. */
async function imagePortrait() {
  const art = document.querySelector('.view-heros .hr-carte-art');
  const img = art?.querySelector('img');
  const svg = img ? null : art?.querySelector('.hr-pt svg, .portrait svg, svg.pt');
  const charger = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
  if (img?.src) return charger(img.src);
  if (svg) {
    const s = new XMLSerializer().serializeToString(svg);
    return charger(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(s.includes('xmlns=') ? s : s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'))}`);
  }
  return null;
}

async function dessinerPng(ctx, k, tx) {
  const S = 2;
  const cv = document.createElement('canvas');
  cv.width = (W * 2 + GAP) * S; cv.height = H * S;
  const g = cv.getContext('2d');
  if (!g) throw new Error('canvas');
  g.scale(S, S);
  const fTitre = getComputedStyle(document.documentElement).getPropertyValue('--font-title').trim() || 'Georgia, serif';
  const fCorps = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
  const metal = METAUX[cadreDuNiveau(k.niveau)];
  const bord = (x) => { const lg = g.createLinearGradient(x, 0, x + W, H); lg.addColorStop(0, metal[0]); lg.addColorStop(0.5, metal[1]); lg.addColorStop(1, metal[0]); rond(g, x, 0, W, H, 34); g.fillStyle = lg; g.fill(); };
  // ---- recto
  bord(0);
  const fond = g.createLinearGradient(0, 0, 0, H); fond.addColorStop(0, '#1e2a44'); fond.addColorStop(1, '#0d1220');
  rond(g, 16, 16, W - 32, H - 32, 24); g.fillStyle = fond; g.fill();
  // reflet holographique figé (diagonale arc-en-ciel discrète)
  g.save(); rond(g, 16, 16, W - 32, H - 32, 24); g.clip();
  const holo = g.createLinearGradient(0, 0, W, H);
  ['rgba(255,80,80,0)', 'rgba(255,200,80,.18)', 'rgba(120,255,160,.16)', 'rgba(90,180,255,.18)', 'rgba(200,120,255,.16)', 'rgba(255,80,80,0)'].forEach((c, i, a) => holo.addColorStop(i / (a.length - 1), c));
  g.fillStyle = holo; g.fillRect(0, 0, W, H); g.restore();
  // portrait
  const cx = W / 2, cy = 300, R = 170;
  g.save(); g.beginPath(); g.arc(cx, cy, R + 10, 0, Math.PI * 2); g.fillStyle = metal[1]; g.fill();
  g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fillStyle = '#2b3858'; g.fill(); g.clip();
  const im = await imagePortrait();
  if (im) g.drawImage(im, cx - R, cy - R, R * 2, R * 2);
  else { g.fillStyle = '#f3ead7'; g.font = `700 120px ${fTitre}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(initials(k.nom || '?'), cx, cy + 6); }
  g.restore();
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = '#f6f1e6';
  g.font = `700 44px ${fTitre}`;
  let y = 560;
  for (const l of lignes(g, k.nom, W - 100, 2)) { g.fillText(l, cx, y); y += 50; }
  if (tx.titre) { g.font = `italic 28px ${fTitre}`; g.fillStyle = '#e8c35a'; g.fillText(tx.titre, cx, y); y += 40; }
  g.font = `24px ${fCorps}`; g.fillStyle = '#d9d2c3';
  for (const l of lignes(g, [tx.classe, tx.espece].filter(Boolean).join(' · '), W - 100, 2)) { g.fillText(l, cx, y); y += 32; }
  if (k.niveau) {
    g.beginPath(); g.arc(W - 80, 80, 44, 0, Math.PI * 2); g.fillStyle = metal[1]; g.fill(); g.lineWidth = 4; g.strokeStyle = metal[0]; g.stroke();
    g.fillStyle = '#fff'; g.font = `700 40px ${fTitre}`; g.fillText(String(k.niveau), W - 80, 94);
  }
  g.font = `20px ${fCorps}`; g.fillStyle = '#b9b1a1';
  g.fillText([tx.campagne, k.joueur].filter(Boolean).join(' · '), cx, H - 48);
  // ---- verso
  const X = W + GAP;
  bord(X);
  rond(g, X + 16, 16, W - 32, H - 32, 24); g.fillStyle = '#f3ead7'; g.fill();
  g.fillStyle = '#211e1a'; g.textAlign = 'center';
  g.font = `700 40px ${fTitre}`;
  y = 90;
  for (const l of lignes(g, k.nom, W - 100, 2)) { g.fillText(l, X + W / 2, y); y += 46; }
  const d = k.dos;
  if (!d) {
    g.font = `26px ${fCorps}`;
    for (const l of lignes(g, ctx.t(k.acces === 'name' ? 'hp.card.nameOnly' : 'hp.card.statusOnly'), W - 120, 4)) { g.fillText(l, X + W / 2, y + 60); y += 34; }
  } else {
    const st = [[ctx.t('w.perso.ac'), d.ca], [ctx.t('hp.card.hpMax'), d.pvMax], [ctx.t('hp.card.speed'), d.vitesse != null ? dist(d.vitesse) : '—'],
      [ctx.t('hp.card.prof'), sign(d.maitrise)], [ctx.t('hp.card.init'), sign(d.initiative)], [ctx.t('hp.card.passive'), d.perception]];
    y += 10;
    st.forEach(([lab, v], i) => {
      const bx = X + 50 + (i % 3) * ((W - 100) / 3), by = y + Math.floor(i / 3) * 96, bw = (W - 100) / 3 - 12;
      rond(g, bx, by, bw, 84, 14); g.fillStyle = '#e6dcc4'; g.fill();
      g.fillStyle = '#4a433a'; g.font = `18px ${fCorps}`; g.fillText(String(lab), bx + bw / 2, by + 28);
      g.fillStyle = '#211e1a'; g.font = `700 32px ${fTitre}`; g.fillText(String(v ?? '—'), bx + bw / 2, by + 66);
    });
    y += 210;
    d.carac.forEach((a, i) => {
      const bw = (W - 100) / 6, bx = X + 50 + i * bw;
      rond(g, bx + 4, y, bw - 8, 104, 14); g.fillStyle = d.sauvegardes.includes(a.id) ? '#d9c79a' : '#e6dcc4'; g.fill();
      g.fillStyle = '#4a433a'; g.font = `700 17px ${fCorps}`; g.fillText(tx.ab[a.id], bx + bw / 2, y + 26);
      g.fillStyle = '#211e1a'; g.font = `700 30px ${fTitre}`; g.fillText(sign(a.mod), bx + bw / 2, y + 64);
      g.fillStyle = '#4a433a'; g.font = `18px ${fCorps}`; g.fillText(String(a.score ?? '—'), bx + bw / 2, y + 92);
    });
    y += 150;
    g.textAlign = 'left'; g.font = `22px ${fCorps}`; g.fillStyle = '#211e1a';
    const bloc = (lab, s, n) => { if (!s) return; for (const l of lignes(g, `${lab} ${s}`, W - 110, n)) { g.fillText(l, X + 55, y); y += 30; } y += 8; };
    bloc(ctx.t('hp.card.saves'), d.sauvegardes.map((x) => tx.ab[x]).join(', '), 1);
    bloc(ctx.t('hp.card.skills'), d.competences.map((s) => `${termText(s.en, s.fr)} ${sign(s.bonus)}`).join(', '), 3);
    if (d.exploits.length) bloc(ctx.t('mj.pan.deeds'), d.exploits.join(' · '), 4);
  }
  g.textAlign = 'center'; g.font = `18px ${fCorps}`; g.fillStyle = '#6a6156';
  g.fillText(tx.campagne, X + W / 2, H - 48);
  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('png'))), 'image/png'));
}

export const lazy = { id: 'heros', scope: 'campaign', title: 'hp.card.title', icon: 'star', nav: false };
export default {
  ...lazy,
  render(ctx) {
    chargerPortrait(() => ctx.render());
    const { th, icon } = ctx;
    const q = ctx.use(charsKey(ctx));
    const intro = head(ctx, 'hp.card.title', 'hp.card.intro', `<a class="btn sm ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'vitrine' }))}">${icon('star')}<span>${th('hp.vit.title')}</span></a>`);
    if (q.loading && !q.data) return `${intro}${skel(2)}`;
    if (q.error) return `${intro}${errBox(ctx, q.error)}`;
    const items = q.data?.items || [];
    const c = chosen(ctx, items);
    if (!c) return `${intro}<p class="banner" data-key="nochar">${icon('user')}<span>${th('hp.card.none')}</span></p>`;
    const k = contenuCarte(c);
    const tx = textes(ctx, k);
    const flipped = !!ctx.ui[`hrFlip:${c.id}`];
    const metal = cadreDuNiveau(k.niveau);
    const autres = items.filter((x) => x.id !== c.id && x.status !== 'retired');
    return `${intro}
      <div class="hr-carte-stage" data-key="stage">
        <figure class="hr-carte" data-key="carte-${esc(c.id)}" data-id="${esc(c.id)}" data-face="${flipped ? 'verso' : 'recto'}" data-metal="${esc(metal)}"${k.vitrine?.aura ? ` data-aura="${esc(k.vitrine.aura)}"` : ''}${k.statut === 'dead' ? ' data-dead="1"' : ''}>
          <div class="hr-carte-in">${recto(ctx, c, k, tx).replace('<section ', `<section${flipped ? ' aria-hidden="true"' : ''} `)}${verso(ctx, k, tx).replace('<section ', `<section${flipped ? '' : ' aria-hidden="true"'} `)}</div>
          <figcaption class="sr">${esc(ctx.t('hp.card.caption', { name: k.nom }))}</figcaption>
        </figure>
      </div>
      <div class="row center wrap hr-carte-acts" data-key="acts">
        <button type="button" class="btn primary" data-a="hr-carte-flip" aria-pressed="${flipped}">${icon('refresh')}<span>${th('hp.card.flip')}</span></button>
        <button type="button" class="btn" data-a="hr-carte-png">${icon('download')}<span>${th('hp.card.png')}</span></button>
        <button type="button" class="btn" data-a="hr-carte-print">${icon('printer')}<span>${th('hp.card.print')}</span></button>
      </div>
      <p class="hint center" data-key="hint">${th('hp.card.hint')}</p>
      ${autres.length ? `<nav class="hr-carte-autres" data-key="others" aria-label="${th('hp.card.others')}"><h2 class="mj-h2">${th('hp.card.others')}</h2><div class="chips">${autres.map((x) => `<a class="chip" href="${esc(ctx.href({ cid: ctx.cid, view: 'heros', id: x.id }))}">${esc(x.name)}</a>`).join('')}</div></nav>` : ''}`;
  },
  onEnter(ctx) { brancher(ctx); document.documentElement.classList.add('hr-vue-carte'); },
  onLeave() { debrancher(); document.documentElement.classList.remove('hr-vue-carte'); },
  actions: {
    'hr-carte-flip': (el, ctx) => retourner(ctx),
    'hr-carte-print': () => window.print(),
    'hr-carte-png': async (el, ctx) => {
      const items = ctx.store.get(charsKey(ctx))?.items || [];
      const c = chosen(ctx, items);
      if (!c) return;
      const k = contenuCarte(c);
      el.disabled = true;
      try {
        const blob = await dessinerPng(ctx, k, textes(ctx, k));
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = nomFichierCarte(k.nom);
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        ctx.toast(ctx.t('hp.card.pngDone'), { type: 'ok' });
      } catch (e) {
        console.error(e);
        ctx.toast(ctx.t('hp.card.pngFail'), { type: 'error' });
      } finally { el.disabled = false; }
    },
  },
};

/* Bilan de la soirée et statistiques de la compagnie : logique pure (aucun DOM à l'import), testée sous Node
   (test/web/recap.test.js).
   Petits graphiques SVG maison : une seule série par graphique (couleur du thème, var(--brand)), un seul axe, traits
   fins, barres aux extrémités arrondies (4 px) posées sur la ligne de base, 2 px d'écart, repères discrets ; chaque
   marque porte son infobulle (<title>, au survol et pour les lecteurs d'écran) et les chiffres existent aussi en
   tableau (« Voir les chiffres », fait par _bilan.js). Les textes sont dans les encres du thème (classes CSS). */
import { totalsOf, fmtSpan } from '../../../shared/recap.js';

const escH = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r1 = (v) => Math.round(v * 10) / 10;

// ------------------------------------------------------------ lignes retirées, tuiles
/** Liste des lignes retirées après un toucher sur key (ajoutée ou enlevée), sans doublon. */
export function toggleHidden(hidden, key) {
  const h = new Set(Array.isArray(hidden) ? hidden : []);
  if (h.has(key)) h.delete(key); else h.add(key);
  return [...h];
}

/**
 * Tuiles du bilan (grands nombres), dans l'ordre d'affichage, sans les données absentes ou retirées :
 * [{ id, value, kind }] (kind : 'int' | 'avg' | 'gold' | 'span').
 */
export function tilesOf(r) {
  const T = totalsOf(r);
  const out = [];
  const push = (id, value, kind = 'int') => { if (value != null && Number.isFinite(Number(value))) out.push({ id, value: Number(value), kind }); };
  // les six premières vont sur l'écran de table (tvRecapHtml)
  push('played', T.played, 'span');
  push('nat20', T.nat20);
  push('nat1', T.nat1);
  push('dealt', T.dealt);
  push('defeated', T.defeated);
  push('gold', T.gold, 'gold');
  push('rolls', T.rolls);
  push('taken', T.taken);
  push('healed', T.healed);
  push('xp', T.xp);
  return out;
}

/** Valeur d'une tuile mise en forme (fmt : nombre local ; lang pour les durées). */
export function tileValue(tile, lang, fmt) {
  if (tile.kind === 'span') return fmtSpan(tile.value, lang);
  if (tile.kind === 'avg') return fmt(tile.value, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  if (tile.kind === 'gold') return fmt(tile.value, { maximumFractionDigits: 2 });
  return fmt(tile.value);
}

/** Vrai si le bilan n'a rien à montrer (ni jet, ni combat, ni butin, ni XP, ni quête, ni citation, ni distinction). */
export function recapIsEmpty(r) {
  if (!r) return true;
  return !(r.rolls?.total || r.rolls?.people?.length || r.combats?.length || r.party?.length || r.loot?.length || r.xp?.length || r.quests?.length || r.quotes?.length || r.distinctions?.length);
}

/** Soirée à montrer : celle demandée si elle est dans la liste, sinon la plus récente (liste triée du plus récent au plus ancien). */
export function pickSession(items, id) {
  const list = Array.isArray(items) ? items : [];
  return list.find((x) => x.sessionId === id) || list[0] || null;
}

// ------------------------------------------------------------ graphiques
/** Borne haute « ronde » d'un axe (1, 2, 5 × 10^k). */
export function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

/** Graduations d'un axe de 0 à max : 0, le milieu (s'il tombe juste pour des entiers) et max. */
export function ticksOf(max, integer = true) {
  const mid = max / 2;
  return integer && !Number.isInteger(mid) ? [0, max] : [0, mid, max];
}

/** Chemin d'une barre verticale aux coins du haut arrondis (rayon ≤ 4), posée sur la ligne de base. */
export function barPath(x, y, w, h, r = 4) {
  if (h <= 0 || w <= 0) return '';
  const k = Math.min(r, w / 2, h);
  const R = (v) => r1(v);
  return `M${R(x)} ${R(y + h)}V${R(y + k)}Q${R(x)} ${R(y)} ${R(x + k)} ${R(y)}H${R(x + w - k)}Q${R(x + w)} ${R(y)} ${R(x + w)} ${R(y + k)}V${R(y + h)}Z`;
}
/** Chemin d'une barre horizontale aux coins de droite arrondis, posée sur l'axe à gauche. */
export function hbarPath(x, y, w, h, r = 4) {
  if (h <= 0 || w <= 0) return '';
  const k = Math.min(r, h / 2, w);
  const R = (v) => r1(v);
  return `M${R(x)} ${R(y)}H${R(x + w - k)}Q${R(x + w)} ${R(y)} ${R(x + w)} ${R(y + k)}V${R(y + h - k)}Q${R(x + w)} ${R(y + h)} ${R(x + w - k)} ${R(y + h)}H${R(x)}Z`;
}

/** Étiquettes de l'axe des soirées à montrer (au plus max, la dernière toujours). */
export function labelEvery(n, max = 10) {
  const step = Math.max(1, Math.ceil(n / max));
  return (i) => i === n - 1 || (i % step === 0 && n - 1 - i >= step / 2);
}

const W = 360;
const H = 170;
const PAD = { l: 34, r: 10, t: 16, b: 24 };

/**
 * Histogramme d'une série (une barre par soirée). points : [{ label, value (nombre ou null), title }].
 * opts : { title (nom accessible), fmt (nombre → texte), integer }. Renvoie le SVG (texte).
 */
export function barChart(points, { title = '', fmt = String, integer = true, id = 'c' } = {}) {
  const pts = Array.isArray(points) ? points : [];
  const n = Math.max(1, pts.length);
  const vmax = Math.max(0, ...pts.map((p) => (Number.isFinite(p.value) ? p.value : 0)));
  const max = niceMax(vmax);
  const pw = W - PAD.l - PAD.r, ph = H - PAD.t - PAD.b;
  const y = (v) => PAD.t + ph - (v / max) * ph;
  const slot = pw / n;
  const bw = Math.max(2, Math.min(28, slot - 2));
  const show = labelEvery(pts.length);
  const grid = ticksOf(max, integer).map((v) => `<line class="rc-grid" x1="${PAD.l}" x2="${W - PAD.r}" y1="${r1(y(v))}" y2="${r1(y(v))}"/><text class="rc-ax" x="${PAD.l - 6}" y="${r1(y(v) + 4)}" text-anchor="end">${escH(fmt(v))}</text>`).join('');
  // étiquettes directes choisies : la plus haute valeur et la dernière soirée
  const top = pts.reduce((k, p, i) => (Number.isFinite(p.value) && (k < 0 || p.value > pts[k].value) ? i : k), -1);
  const bars = pts.map((p, i) => {
    const cx = PAD.l + slot * i + slot / 2;
    const x = cx - bw / 2;
    const ok = Number.isFinite(p.value) && p.value > 0;
    const yy = ok ? y(p.value) : PAD.t + ph;
    const lab = ok && (i === top || i === pts.length - 1) ? `<text class="rc-val" x="${r1(cx)}" y="${r1(yy - 4)}" text-anchor="middle">${escH(fmt(p.value))}</text>` : '';
    return `<g class="rc-mark"><title>${escH(p.title || `${p.label} : ${fmt(p.value)}`)}</title><rect class="rc-hit" x="${r1(PAD.l + slot * i)}" y="${PAD.t}" width="${r1(slot)}" height="${ph}"/>${ok ? `<path class="rc-bar" d="${barPath(x, yy, bw, PAD.t + ph - yy)}"/>` : ''}${lab}${show(i) ? `<text class="rc-ax" x="${r1(cx)}" y="${H - 7}" text-anchor="middle">${escH(p.label)}</text>` : ''}</g>`;
  }).join('');
  return `<svg class="rc-chart" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${escH(id)}-t" focusable="false"><title id="${escH(id)}-t">${escH(title)}</title>${grid}<line class="rc-base" x1="${PAD.l}" x2="${W - PAD.r}" y1="${PAD.t + ph}" y2="${PAD.t + ph}"/>${bars}</svg>`;
}

/**
 * Courbe d'une série avec une ligne de repère (moyenne attendue du d20 : 10,5). points : [{ label, value | null, title }].
 * Une soirée sans valeur coupe la courbe. opts : { title, fmt, ref, refLabel, min, max, id }.
 */
export function lineChart(points, { title = '', fmt = String, ref = null, refLabel = '', min = null, max = null, id = 'l' } = {}) {
  const pts = Array.isArray(points) ? points : [];
  const vals = pts.map((p) => p.value).filter(Number.isFinite);
  let lo = min ?? Math.floor(Math.min(...vals, ref ?? Infinity) - 1);
  let hi = max ?? Math.ceil(Math.max(...vals, ref ?? -Infinity) + 1);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) { lo = 0; hi = 1; }
  if (hi <= lo) hi = lo + 1;
  const pw = W - PAD.l - PAD.r, ph = H - PAD.t - PAD.b;
  const n = Math.max(1, pts.length);
  const slot = pw / n;
  const x = (i) => PAD.l + slot * i + slot / 2;
  const y = (v) => PAD.t + ph - ((v - lo) / (hi - lo)) * ph;
  const show = labelEvery(pts.length);
  const grid = [lo, hi].map((v) => `<line class="rc-grid" x1="${PAD.l}" x2="${W - PAD.r}" y1="${r1(y(v))}" y2="${r1(y(v))}"/><text class="rc-ax" x="${PAD.l - 6}" y="${r1(y(v) + 4)}" text-anchor="end">${escH(fmt(v))}</text>`).join('');
  const refLine = Number.isFinite(ref) ? `<line class="rc-ref" x1="${PAD.l}" x2="${W - PAD.r}" y1="${r1(y(ref))}" y2="${r1(y(ref))}"/><text class="rc-ax rc-reflab" x="${W - PAD.r}" y="${r1(y(ref) - 5)}" text-anchor="end">${escH(refLabel)}</text>` : '';
  // segments continus (une soirée sans d20 coupe la ligne)
  const segs = [];
  let cur = [];
  pts.forEach((p, i) => { if (Number.isFinite(p.value)) cur.push(`${r1(x(i))} ${r1(y(p.value))}`); else if (cur.length) { segs.push(cur); cur = []; } });
  if (cur.length) segs.push(cur);
  const path = segs.filter((s) => s.length > 1).map((s) => `M${s.join('L')}`).join('');
  const last = pts.reduce((k, p, i) => (Number.isFinite(p.value) ? i : k), -1);
  const marks = pts.map((p, i) => {
    const ok = Number.isFinite(p.value);
    const cx = r1(x(i)), cy = ok ? r1(y(p.value)) : 0;
    const lab = ok && i === last ? `<text class="rc-val" x="${cx}" y="${r1(cy - 9)}" text-anchor="middle">${escH(fmt(p.value))}</text>` : '';
    return `<g class="rc-mark"><title>${escH(p.title || `${p.label} : ${ok ? fmt(p.value) : '—'}`)}</title><rect class="rc-hit" x="${r1(PAD.l + slot * i)}" y="${PAD.t}" width="${r1(slot)}" height="${ph}"/>${ok ? `<circle class="rc-dot" cx="${cx}" cy="${cy}" r="4"/>` : ''}${lab}${show(i) ? `<text class="rc-ax" x="${cx}" y="${H - 7}" text-anchor="middle">${escH(p.label)}</text>` : ''}</g>`;
  }).join('');
  return `<svg class="rc-chart" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${escH(id)}-t" focusable="false"><title id="${escH(id)}-t">${escH(title)}</title>${grid}${refLine}${path ? `<path class="rc-path" d="${path}"/>` : ''}${marks}</svg>`;
}

/**
 * Barres horizontales (une par joueur), nom à gauche, valeur au bout de la barre. rows : [{ label, value, title }].
 * Les noms trop longs sont coupés (le nom entier reste dans l'infobulle et le tableau).
 */
export function hbarChart(rows, { title = '', fmt = String, id = 'h' } = {}) {
  const list = (Array.isArray(rows) ? rows : []).filter((r) => Number.isFinite(r.value));
  const rowH = 30, lw = 112, vw = 44;
  const h = Math.max(1, list.length) * rowH + 6;
  const max = Math.max(1, ...list.map((r) => r.value));
  const pw = W - lw - vw - 8;
  const cut = (s) => { const a = [...String(s || '')]; return a.length > 15 ? `${a.slice(0, 14).join('')}…` : a.join(''); };
  const bars = list.map((r, i) => {
    const y = 4 + i * rowH;
    const w = r.value > 0 ? Math.max(3, (r.value / max) * pw) : 0;
    return `<g class="rc-mark"><title>${escH(r.title || `${r.label} : ${fmt(r.value)}`)}</title><rect class="rc-hit" x="0" y="${y}" width="${W}" height="${rowH}"/><text class="rc-ax rc-hlab" x="${lw - 8}" y="${y + 19}" text-anchor="end">${escH(cut(r.label))}</text>${w ? `<path class="rc-bar" d="${hbarPath(lw, y + 6, w, rowH - 12)}"/>` : ''}<text class="rc-val" x="${r1(lw + w + 6)}" y="${y + 19}">${escH(fmt(r.value))}</text></g>`;
  }).join('');
  return `<svg class="rc-chart rc-hchart" viewBox="0 0 ${W} ${h}" role="img" aria-labelledby="${escH(id)}-t" focusable="false"><title id="${escH(id)}-t">${escH(title)}</title><line class="rc-base" x1="${lw}" x2="${lw}" y1="2" y2="${h - 2}"/>${bars}</svg>`;
}

/** Séries des graphiques des statistiques : une par mesure, un point par soirée (étiquette : numéro de la soirée). */
export function statsSeries(stats) {
  const s = Array.isArray(stats?.sessions) ? stats.sessions : [];
  const pick = (f) => s.map((x, i) => ({ label: String(x.number ?? i + 1), value: f(x), session: x }));
  return {
    rolls: pick((x) => Number(x.rolls) || 0),
    avg: pick((x) => (Number.isFinite(x.avg) && x.d20 > 0 ? x.avg : null)),
    dealt: pick((x) => Number(x.dealt) || 0),
    defeated: pick((x) => Number(x.defeated) || 0),
    gold: pick((x) => Number(x.gold) || 0),
    minutes: pick((x) => Number(x.minutes) || 0),
  };
}

/** Nom d'une soirée dans les graphiques : « Soirée 3 — titre », sans répéter le numéro déjà présent dans le titre. */
export function sessionName(s, t) {
  const title = String(s?.title || '').trim();
  if (s?.number == null || s.number === '') return title;
  return new RegExp(`(^|\\D)${Number(s.number)}(\\D|$)`).test(title) ? title : `${t('recap.chart.sessionN', { n: s.number })} — ${title}`;
}

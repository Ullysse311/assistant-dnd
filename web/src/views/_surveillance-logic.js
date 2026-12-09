/* Logique pure du journal des erreurs (2.2.1) : le rapport texte à copier pour Claude ou pour qui maintient l'appli.
   Pas de données de jeu : le journal n'en contient pas (endroit sans identifiant, message et pile seulement). */

/** Rapport lisible d'une erreur du journal (Markdown simple), dans une langue neutre (champs techniques). */
export function errorReport(e, { version = '' } = {}) {
  if (!e) return '';
  const lines = [
    `Grimoire ${e.version || version || '?'} — ${e.source === 'server' ? 'server' : 'browser'} error`,
    `Message: ${e.message || ''}`,
    e.place ? `Where: ${e.place}` : '',
    `Count: ${e.count || 1} (first ${e.firstAt || '?'}, last ${e.lastAt || '?'})`,
    e.ua ? `Browser: ${e.ua}` : '',
  ].filter(Boolean);
  if (e.stack) lines.push('', '```', String(e.stack).slice(0, 4000), '```');
  return lines.join('\n');
}

/* 3.2 (lot 8, supervision-usage) : logique pure de la surveillance du serveur (Réglages → Administration) : courbes
   sur 30 jours dessinées à la main en SVG (aucune bibliothèque), séries du tableau de bord, durées, adresse du journal
   filtré, sélection des comptes. Tout texte mis dans le SVG est échappé. */

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escS = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const r1 = (v) => Math.round(v * 10) / 10;

/**
 * Nom lisible d'un écran des mesures d'usage (logique pure) : le titre de sa vue (navTitle, sinon title), sinon
 * nav.<écran>, sinon l'identifiant lui-même. Ne demande jamais une clé absente (has avant t) : un identifiant reçu par
 * POST /api/usage n'a pas forcément de vue ni de clé. o : { views (Map des vues), has(clé), t(clé) }.
 */
export function nomEcran(id, { views, has, t }) {
  const v = views?.get?.(id);
  const k = v?.navTitle || v?.title;
  if (k && has(k)) return t(k);
  return has(`nav.${id}`) ? t(`nav.${id}`) : String(id ?? '');
}

/** Dimensions d'une courbe (viewBox ; le SVG prend la largeur de sa carte). */
export const COURBE = { w: 320, h: 120, l: 44, r: 10, t: 12, b: 22 };

/** Plus petit plafond « rond » (1, 2, 2,5, 5 × 10^k) au moins égal à v ; 1 pour une série vide ou nulle. */
export function plafond(v) {
  if (!(v > 0) || !Number.isFinite(v)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/** Étiquette courte d'un jour « AAAA-MM-JJ » : 9/12 en français, 12/9 en anglais. */
export function jourCourt(day, lang = 'fr') {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''));
  if (!m) return String(day || '');
  const d = Number(m[3]), mo = Number(m[2]);
  return lang === 'en' ? `${mo}/${d}` : `${d}/${mo}`;
}

/**
 * Courbe d'une série par jour (SVG en texte). points : [{ label, value (nombre ou null) }]. Un jour sans mesure coupe la
 * courbe ; axe vertical de 0 au plafond rond ; étiquettes : 0 et le plafond, premier et dernier jour, dernière valeur.
 * o : { titre (nom accessible), fmt (nombre → texte), id }.
 */
export function courbe(points, { titre = '', fmt = String, id = 'sv' } = {}) {
  const pts = Array.isArray(points) ? points : [];
  const { w, h, l, r, t, b } = COURBE;
  const vals = pts.map((p) => p.value).filter(Number.isFinite);
  const max = plafond(Math.max(0, ...vals));
  const pw = w - l - r, ph = h - t - b;
  const x = (i) => l + (pts.length > 1 ? (pw * i) / (pts.length - 1) : pw / 2);
  const y = (v) => t + ph - (Math.max(0, v) / max) * ph;
  const segs = [];
  let cur = [];
  pts.forEach((p, i) => { if (Number.isFinite(p.value)) cur.push([x(i), y(p.value), i]); else if (cur.length) { segs.push(cur); cur = []; } });
  if (cur.length) segs.push(cur);
  const ligne = segs.filter((s) => s.length > 1).map((s) => `M${s.map(([a, c]) => `${r1(a)} ${r1(c)}`).join('L')}`).join('');
  const aire = segs.filter((s) => s.length > 1).map((s) => `M${r1(s[0][0])} ${t + ph}L${s.map(([a, c]) => `${r1(a)} ${r1(c)}`).join('L')}L${r1(s[s.length - 1][0])} ${t + ph}Z`).join('');
  // points isolés (un jour entre deux jours sans mesure) et dernier point : un rond
  const seuls = segs.filter((s) => s.length === 1).map((s) => s[0]);
  const der = segs.length ? segs[segs.length - 1][segs[segs.length - 1].length - 1] : null;
  const ronds = [...seuls, ...(der && !seuls.includes(der) ? [der] : [])].map(([a, c]) => `<circle class="sv-dot" cx="${r1(a)}" cy="${r1(c)}" r="3"/>`).join('');
  const grille = [0, max].map((v) => `<line class="sv-grid" x1="${l}" x2="${w - r}" y1="${r1(y(v))}" y2="${r1(y(v))}"/><text class="sv-ax" x="${l - 5}" y="${r1(y(v) + 4)}" text-anchor="end">${escS(fmt(v))}</text>`).join('');
  const axeX = pts.length ? `<text class="sv-ax" x="${l}" y="${h - 6}" text-anchor="start">${escS(pts[0].label)}</text>${pts.length > 1 ? `<text class="sv-ax" x="${w - r}" y="${h - 6}" text-anchor="end">${escS(pts[pts.length - 1].label)}</text>` : ''}` : '';
  const val = der ? `<text class="sv-val" x="${r1(Math.min(der[0], w - r - 2))}" y="${r1(Math.max(t + 9, der[1] - 7))}" text-anchor="end">${escS(fmt(pts[der[2]].value))}</text>` : '';
  const vide = vals.length ? '' : `<text class="sv-ax" x="${l + pw / 2}" y="${t + ph / 2}" text-anchor="middle">—</text>`;
  return `<svg class="sv-chart" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="${escS(id)}-t" focusable="false"><title id="${escS(id)}-t">${escS(titre)}</title>${grille}${aire ? `<path class="sv-area" d="${aire}"/>` : ''}${ligne ? `<path class="sv-line" d="${ligne}"/>` : ''}${ronds}${val}${axeX}${vide}</svg>`;
}

/** Séries du tableau de bord tirées de l'historique (GET /api/admin/metrics/history) : une valeur par jour ou null. */
export const SERIES = ['requests', 'p95', 'users', 'errors', 'db', 'disk'];
export function seriesServeur(items) {
  const list = Array.isArray(items) ? items : [];
  const num = (v) => (Number.isFinite(v) ? v : null);
  const disque = (d) => (Number.isFinite(d.diskTotal) && d.diskTotal > 0 && Number.isFinite(d.diskFree) ? Math.round(((d.diskTotal - d.diskFree) / d.diskTotal) * 100) : null);
  const de = { requests: (d) => num(d.requests), p95: (d) => num(d.p95), users: (d) => num(d.users), errors: (d) => num(d.errors), db: (d) => num(d.db), disk: disque };
  return SERIES.map((id) => ({ id, values: list.map((d) => ({ day: d.day, value: de[id](d) })) }));
}

/** Durée lisible : « 120 ms », « 1,2 s » (fr) ou « 1.2 s » (en) ; « — » sans valeur. */
export function dureeTexte(ms, lang = 'fr') {
  if (!Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const s = (Math.round(ms / 100) / 10).toFixed(ms < 10_000 ? 1 : 0);
  return `${lang === 'en' ? s : s.replace('.', ',')} s`;
}

/** Adresse du journal filtré (recherche ou CSV) : seuls les filtres remplis, dates au format AAAA-MM-JJ. */
export function adresseJournal(base, f = {}) {
  const p = new URLSearchParams();
  for (const k of ['who', 'action', 'from', 'to', 'q']) {
    const v = typeof f[k] === 'string' ? f[k].trim() : '';
    if (!v) continue;
    if ((k === 'from' || k === 'to') && !/^\d{4}-\d{2}-\d{2}$/.test(v)) continue;
    p.set(k, v.slice(0, k === 'q' ? 120 : 80));
  }
  if (f.limit) p.set('limit', String(f.limit));
  const s = p.toString();
  return s ? `${base}?${s}` : base;
}

/** Groupes d'actions du filtre « quoi » (préfixe des codes d'action du journal). */
export const GROUPES_JOURNAL = ['user_', 'member_', 'invite_', 'campaign_', 'backup_', 'mfa_', 'announcement_', 'api_', 'ai_', 'usage_', 'audit_', 'limits_', 'accounts_', 'probe_'];

/** Comptes montrés selon le filtre de la santé des comptes ('all' ou un drapeau). */
export function comptesFiltres(items, filtre = 'all') {
  const list = Array.isArray(items) ? items : [];
  return filtre && filtre !== 'all' ? list.filter((u) => (u.flags || []).includes(filtre)) : list;
}

/** Sélection gardée : seulement les comptes encore montrés (un compte réglé entre-temps sort de la sélection). */
export function selectionValide(sel, items) {
  const ids = new Set((Array.isArray(items) ? items : []).map((u) => u.id));
  return [...(sel || [])].filter((id) => ids.has(id));
}

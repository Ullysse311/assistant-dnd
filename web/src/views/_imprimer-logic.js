/* Fiches imprimables : logique pure (sans DOM), testée par test/web/imprimer.test.js.
   - Cartes de sorts au format carte à jouer (63 × 88 mm), 9 par page A4 : choix de la taille du texte et découpe en
     cartes de suite (ou coupe nette « voir la fiche ») d'après une estimation en lignes, calibrée sur les sorts des
     quatre versions de règles avec le rendu réel de Chrome (aucun débordement).
   - Blocs de stats : sauvegardes lues dans la ligne « Saving Throws », une ou deux colonnes selon la longueur.
   - Aide-mémoire : première phrase d'une règle, emplacements de sorts à cocher. */

export const CARD = { w: 63, h: 88 };

/** Adresse d'une fiche à imprimer (les autres écrans y mènent) : what = sorts | liste | sort | monstre | rencontre | aide. */
export const printHref = (ctx, what, id, params) => ctx.href({ cid: ctx.cid, view: 'imprimer', id: what, rest: [id], params });
/** Lien « Imprimer » en forme de bouton. */
export const printBtn = (ctx, what, id, label, { cls = 'btn sm', params, aria = '' } = {}) => `<a class="${cls}" href="${ctx.esc(printHref(ctx, what, id, params))}"${aria ? ` aria-label="${ctx.esc(aria)}" title="${ctx.esc(aria)}"` : ''}>${ctx.icon('printer')}${label ? `<span>${ctx.esc(label)}</span>` : ''}</a>`;
export const PER_PAGE = 9;

/**
 * Tailles du texte d'une carte. cpl : caractères par ligne (moyenne prudente) ; first : lignes de texte d'une carte
 * seule (en-tête et cases) ; split : celles d'une première carte suivie d'une carte de suite (la mention « suite »
 * prend une ligne) ; next : celles d'une carte de suite. Valeurs calibrées (voir l'en-tête du fichier) : le texte
 * occupe au plus 96 % de la place réelle, sur les 1 350 sorts des quatre versions (FR bilingue, le cas le plus long).
 */
export const TIERS = {
  n: { pt: 7, cpl: 42, first: 19, split: 17, next: 25 },
  s: { pt: 6.2, cpl: 48, first: 22, split: 18.5, next: 28 },
  xs: { pt: 5.5, cpl: 55, first: 24, split: 21, next: 31 },
};
const ORDER = ['n', 's', 'xs'];
const GAP = 0.3; // espace entre deux paragraphes, en lignes

/** Paragraphes (lignes non vides) d'un texte Markdown simple. */
export const paragraphs = (text) => String(text || '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
/** Lignes occupées par un paragraphe. */
const parLines = (p, cpl) => Math.max(1, Math.ceil(p.length / cpl));
/** Lignes occupées par un texte entier (paragraphes et espaces entre eux). */
export function textLines(text, tier = 'n') {
  const t = TIERS[tier] || TIERS.n;
  const ps = paragraphs(text);
  return ps.reduce((a, p) => a + parLines(p, t.cpl), 0) + Math.max(0, ps.length - 1) * GAP;
}

/** Coupe un paragraphe pour qu'il tienne en `max` caractères : fin de phrase si possible, sinon fin de mot. */
export function cutAt(p, max) {
  if (p.length <= max) return [p, ''];
  const head = p.slice(0, max + 1);
  let i = -1;
  const re = /[.!?;:](?=\s)/g;
  let m;
  while ((m = re.exec(head))) if (m.index + 1 <= max) i = m.index + 1;
  if (i < max * 0.5) { const sp = head.lastIndexOf(' ', max); i = sp > max * 0.3 ? sp : max; }
  return [p.slice(0, i).trim(), p.slice(i).trim()];
}
/** Ferme un gras laissé ouvert par une coupe (« **Hit:** » coupé entre les deux marques) : [fin, début suivant]. */
function balance(chunk) {
  const n = (chunk.match(/\*\*/g) || []).length;
  return n % 2 ? [`${chunk}**`, '**'] : [chunk, ''];
}

/**
 * Découpe un texte en morceaux de cartes : le premier tient en `first` lignes, les suivants en `next` lignes.
 * Renvoie [texte…] (au moins un élément).
 */
export function splitText(text, tier = 's') {
  const t = TIERS[tier] || TIERS.s;
  const out = [];
  let cur = [];
  let used = 0;
  let cap = t.split;
  const flush = () => { out.push(cur.join('\n')); cur = []; used = 0; cap = t.next; };
  const queue = paragraphs(text);
  while (queue.length) {
    const p = queue.shift();
    const gap = cur.length ? GAP : 0;
    const need = parLines(p, t.cpl) + gap;
    if (used + need <= cap) { cur.push(p); used += need; continue; }
    const room = Math.floor(cap - used - gap);
    if (room >= 2) {
      const [a, b] = cutAt(p, room * t.cpl);
      if (a && b) {
        const [a2, reopen] = balance(a);
        cur.push(a2);
        flush();
        queue.unshift(reopen + b);
        continue;
      }
    }
    if (!cur.length) {
      // paragraphe plus long qu'une carte entière : coupe forcée
      const [a, b] = cutAt(p, Math.max(1, Math.floor(cap)) * t.cpl);
      const [a2, reopen] = balance(a);
      cur.push(a2);
      flush();
      if (b) queue.unshift(reopen + b);
      continue;
    }
    flush();
    queue.unshift(p);
  }
  if (cur.length || !out.length) out.push(cur.join('\n'));
  return out;
}

/** Coupe nette : ce qui tient sur une seule carte, la place d'une ligne gardée pour la mention « voir la fiche ». */
export function cutText(text, tier = 'xs') {
  const parts = splitText(text, tier);
  return { text: parts[0], cut: parts.length > 1 };
}

/**
 * Plan du texte d'une carte de sort : la plus grande taille qui tient sur une carte ; sinon cartes de suite (cont,
 * taille « s ») ou coupe nette (taille « xs »). Renvoie { tier, parts: [texte…], cut }.
 */
export function planCard(text, { cont = true } = {}) {
  for (const tier of ORDER) if (textLines(text, tier) <= TIERS[tier].first) return { tier, parts: [paragraphs(text).join('\n')], cut: false };
  if (!cont) { const c = cutText(text, 'xs'); return { tier: 'xs', parts: [c.text], cut: c.cut }; }
  return { tier: 's', parts: splitText(text, 's'), cut: false };
}

/** Pages de `n` éléments (9 cartes par page A4). */
export function paginate(list, n = PER_PAGE) {
  const out = [];
  for (let i = 0; i < (list || []).length; i += n) out.push(list.slice(i, i + n));
  return out;
}

// ------------------------------------------------------------ blocs de stats
const AB = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'];
const mod = (score) => Math.floor(((Number(score) || 10) - 10) / 2);
export const signed = (n) => (n >= 0 ? '+' : '−') + Math.abs(n);
/** Sauvegardes d'un bloc : { STR: +n, … } (valeur de la ligne « Saving Throws », sinon le modificateur). */
export function saves(x) {
  const out = {};
  const sv = String(x?.sv || '');
  AB.forEach((a, i) => {
    const m = new RegExp(`\\b${a}\\b\\s*([+−-])\\s*(\\d+)`, 'i').exec(sv);
    out[a] = m ? (m[1] === '+' ? 1 : -1) * Number(m[2]) : mod(x?.ab?.[i]);
  });
  return out;
}
/** Longueur du texte d'un bloc (traits et actions), pour choisir une ou deux colonnes. */
export function blockLength(x) {
  const parts = [x?.tr, x?.ac_, x?.ba, x?.re, x?.la].flatMap((a) => (Array.isArray(a) ? a : []));
  return parts.reduce((t, p) => t + (Array.isArray(p) ? `${p[0]} ${p[1]}` : `${p?.n || ''} ${p?.d || ''}`).length, 0);
}
/** Colonnes conseillées : deux au-delà d'un bloc moyen (environ un tiers de page A4 en une colonne). */
export const autoColumns = (x) => (blockLength(x) > 1400 ? 2 : 1);
/** Facteur de puissance lisible (0,125 → « 1/8 »). */
export const crLabel = (cr) => (cr === 0.125 ? '1/8' : cr === 0.25 ? '1/4' : cr === 0.5 ? '1/2' : String(cr ?? '—'));

// ------------------------------------------------------------ aide-mémoire
/** Première phrase d'un texte de règle (sans Markdown), bornée à max caractères. */
export function firstSentence(text, max = 160) {
  const p = paragraphs(text).find((l) => !/^see also/i.test(l)) || '';
  const plain = p.replace(/\*\*|__|\*|_/g, '').replace(/\[\[[^\]|]*\|([^\]]+)\]\]/g, '$1').replace(/\s+/g, ' ').trim();
  const m = /^(.+?[.!?])(\s|$)/.exec(plain);
  const s = m ? m[1] : plain;
  return s.length <= max ? s : `${cutAt(s, max - 1)[0].replace(/[,;:]$/, '')}…`;
}
/** Emplacements de sorts à cocher : [{ level, boxes }] (niveaux avec au moins un emplacement), magie de pacte à part. */
export function slotRows(d) {
  const rows = (d?.slots || []).map((s) => ({ level: s.level, boxes: Math.max(0, (Number(s.max) || 0) + (Number(s.extra) || 0)) })).filter((s) => s.boxes > 0);
  const pact = d?.pact?.max ? { level: d.pact.level, boxes: d.pact.max } : null;
  return { rows, pact };
}

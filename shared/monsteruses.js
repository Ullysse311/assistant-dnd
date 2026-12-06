/* Combat des monstres complet (2.3, lot « Soirée de jeu », M2) : logique pure partagée par le serveur et le client.
   Lu dans le bloc de stats (version de règles de la campagne ou contenu maison, format de srd-monstres.json : paires
   [nom, texte] dans tr, ac_, ba, re, la ; lu = { n, lair }) :
   - actions légendaires (nombre d'utilisations, « dans son repaire », coût des actions « Costs 2 Actions »), remises au
     début du tour de la créature ;
   - résistances légendaires par jour (« 3/Day, or 4/Day in Lair ») ;
   - Recharge 5–6 (ou 6, 4–6…) : relancée au début du tour de la créature tant qu'elle n'est pas prête ;
   - usages par jour (« (1/Day) », sorts « 2/Day Each: … »), et emplacements des lanceurs de sorts à l'ancienne
     (« 1st level (4 slots): … ») ;
   - concentration d'une créature : DD de la sauvegarde de Constitution quand elle subit des dégâts (SRD 5.2.1 :
     10 ou la moitié des dégâts, le plus élevé, 30 au plus). */

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const slug = (s) => clean(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'x';
const pairs = (v) => (Array.isArray(v) ? v.filter((p) => Array.isArray(p) && p.length >= 1).map((p) => [clean(p[0]), String(p[1] ?? '')]) : []);
/** Nom sans parenthèses de mécanique : « Fire Breath (Recharge 5–6) » → « Fire Breath ». */
export const baseName = (n) => clean(String(n || '').replace(/\((?:[^()]*(?:Recharge|\/Day|Costs|Day)[^()]*)\)/gi, ''));
const MAX_USES = 24;
/** Lignes d'un texte de sorts, sans puce (« * 1st level (4 slots): … » des blocs de 2014). */
const lines = (text) => String(text || '').split('\n').map((l) => l.replace(/^\s*[*•\-]\s*/, ''));

/** Bonus de sauvegarde d'une créature (« DEX +6, WIS +7 », sinon modificateur de la caractéristique). */
export function saveBonus(m, ab) {
  const ids = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
  const i = ids.indexOf(ab);
  if (i < 0) return 0;
  const re = new RegExp(`\\b${ab}\\b\\s*([+\\-−]\\s*\\d+)`, 'i');
  const hit = re.exec(String(m?.sv || ''));
  if (hit) return Number(hit[1].replace(/[−\s]/g, (x) => (x === '−' ? '-' : '')));
  const score = Array.isArray(m?.ab) ? Number(m.ab[i]) : 10;
  return Math.floor(((Number.isFinite(score) ? score : 10) - 10) / 2);
}

/** Sorts nommés dans un texte de Spellcasting (« At Will: A, B\n1/Day: C ») ; noms nettoyés, sans doublon. */
export function spellsIn(text) {
  const out = [];
  for (const line of lines(text)) {
    const m = /^\s*(?:at will|cantrips?[^:]*|\d+\s*\/\s*day(?:\s+each)?|\d+(?:st|nd|rd|th)[- ]level[^:]*|\d+(?:st|nd|rd|th)[^:]*slots?\)?)\s*:\s*(.+)$/i.exec(line);
    if (!m) continue;
    for (const raw of m[1].split(/,(?![^()]*\))/)) {
      const n = clean(raw.replace(/\([^)]*\)/g, '').replace(/[*†]/g, ''));
      if (n && !out.some((x) => x.toLowerCase() === n.toLowerCase())) out.push(n);
    }
  }
  return out;
}

/**
 * Suivi d'une créature d'après son bloc de stats, ou null s'il n'y a rien à suivre.
 * { lair, hasLair, lairActs?, la: { max, left, base, lairMax } | null, lr: { max, left, base, lairMax } | null,
 *   rech: [{ k, name, min, ready }], uses: [{ k, name, max, left }], spells: [noms], con: bonus, conc: null }
 */
const LAIR_ACTS = /initiative count 20|(?:rang|compte|score) (?:d['’]initiative )?(?:de )?20\b|initiative (?:de )?20\b/i;

export function monsterTracker(m, { lair = false } = {}) {
  if (!m || typeof m !== 'object') return null;
  const tr = pairs(m.tr), acts = [...pairs(m.ac_), ...pairs(m.ba), ...pairs(m.re)], la = pairs(m.la);
  const out = { lair: false, hasLair: false, la: null, lr: null, rech: [], uses: [], spells: [], con: saveBonus(m, 'con'), conc: null };
  const keys = new Set();
  const key = (n) => { let k = slug(n), i = 2; while (keys.has(k)) k = `${slug(n)}-${i++}`; keys.add(k); return k; };
  // résistances légendaires
  for (const [n] of tr) {
    const r = /legendary resistance\s*\((\d+)\s*\/\s*day(?:[^)]*?(\d+)\s*\/\s*day in lair)?/i.exec(n);
    if (r) { const base = Number(r[1]), lairMax = r[2] ? Number(r[2]) : base; out.lr = { base, lairMax, max: base, left: base }; if (r[2]) out.hasLair = true; }
  }
  // actions légendaires : « Legendary Action Uses : 3 (4 in Lair) » (2024), lu, sinon « can take 3 legendary actions », sinon 3
  const actsLa = la.filter(([n]) => !/^legendary action uses/i.test(n));
  if (actsLa.length) {
    const intro = la.find(([n]) => /^legendary action uses/i.test(n));
    let base = Number(m.lu?.n) || 0, lairMax = Number(m.lu?.lair) || 0;
    if (!base && intro) { const x = /^\s*(\d+)(?:\s*\((\d+) in lair\))?/i.exec(intro[1]); if (x) { base = Number(x[1]); lairMax = Number(x[2]) || 0; } }
    if (!base) { const x = /can take (\d+) legendary actions/i.exec(la.map((p) => p[1]).join(' ')); if (x) base = Number(x[1]); }
    base = Math.min(9, base || 3);
    if (lairMax) out.hasLair = true;
    out.la = { base, lairMax: lairMax || base, max: base, left: base };
  }
  // recharges, usages par jour (traits, actions, actions légendaires)
  for (const [n, d] of [...tr, ...acts, ...la]) {
    const name = baseName(n) || n;
    const r = /\(recharge\s*(\d)(?:\s*[–\-−]\s*6)?\)/i.exec(n);
    if (r) { out.rech.push({ k: key(name), name, min: Math.max(2, Math.min(6, Number(r[1]))), ready: true }); continue; }
    if (/\(recharges? after a (?:short or )?long rest\)/i.test(n)) { out.uses.push({ k: key(name), name, max: 1, left: 1 }); continue; }
    const u = /\((\d+)\s*\/\s*day(?:\s+each)?\)/i.exec(n);
    if (u && !/legendary resistance/i.test(n)) out.uses.push({ k: key(name), name, max: Math.min(9, Number(u[1])), left: Math.min(9, Number(u[1])) });
    // sorts : « 2/Day Each: Fireball, Invisibility » (un compteur par sort), « 1/Day: Fireball », emplacements à l'ancienne
    if (/spellcasting/i.test(n)) {
      out.spells.push(...spellsIn(d).filter((s) => !out.spells.includes(s)));
      for (const line of lines(d)) {
        const day = /^\s*(\d+)\s*\/\s*day(\s+each)?\s*:\s*(.+)$/i.exec(line);
        if (day) {
          const max = Math.min(9, Number(day[1]));
          const names = day[3].split(/,(?![^()]*\))/).map((x) => clean(x.replace(/\([^)]*\)/g, '').replace(/[*†]/g, ''))).filter(Boolean);
          if (day[2] || names.length === 1) for (const s of names) out.uses.push({ k: key(s), name: s, max, left: max });
          else if (names.length) out.uses.push({ k: key(names.join(' ')), name: names.join(', '), max, left: max });
          continue;
        }
        const slot = /^\s*(\d)(?:st|nd|rd|th)[- ]level\s*\((\d+)\s*slots?\)/i.exec(line);
        if (slot) out.uses.push({ k: key(`slot-${slot[1]}`), name: `slot:${slot[1]}`, max: Math.min(9, Number(slot[2])), left: Math.min(9, Number(slot[2])) });
      }
    }
  }
  out.uses = out.uses.slice(0, MAX_USES); out.rech = out.rech.slice(0, MAX_USES); out.spells = out.spells.slice(0, 40);
  // actions de repaire à l'ancienne (au rang 20 de l'initiative), décrites dans le texte (contenu maison collé)
  if (LAIR_ACTS.test([m.d, ...tr.map((p) => p.join(' '))].filter(Boolean).join('\n'))) { out.lairActs = true; out.hasLair = true; }
  if (!out.la && !out.lr && !out.rech.length && !out.uses.length && !out.spells.length && !out.lairActs) return null;
  if (lair && out.hasLair) setLair(out, true);
  return out;
}

/** Dans son repaire ou non : maximums d'actions et de résistances légendaires ajustés (ce qui reste suit l'écart). */
export function setLair(t, on) {
  if (!t || !t.hasLair) return t;
  t.lair = !!on;
  for (const x of [t.la, t.lr]) {
    if (!x) continue;
    const max = on ? x.lairMax : x.base;
    x.left = Math.max(0, Math.min(max, x.left + (max - x.max)));
    x.max = max;
  }
  return t;
}

/**
 * Début du tour de la créature : actions légendaires remises à leur maximum ; chaque Recharge pas encore prête est
 * relancée (d6 ≥ seuil : prête). d6() fournit le dé. Renvoie les recharges tentées : [{ k, name, roll, ready }].
 */
export function startTurn(t, d6) {
  if (!t) return [];
  if (t.la) t.la.left = t.la.max;
  const out = [];
  for (const r of t.rech || []) {
    if (r.ready) continue;
    const roll = Number(d6()) || 1;
    r.ready = roll >= r.min;
    out.push({ k: r.k, name: r.name, roll, ready: r.ready });
  }
  return out;
}

/** Nouveau jour (ou repos long) : tout revient (usages, résistances, actions légendaires, recharges). */
export function resetTracker(t) {
  if (!t) return t;
  if (t.la) t.la.left = t.la.max;
  if (t.lr) t.lr.left = t.lr.max;
  for (const u of t.uses || []) u.left = u.max;
  for (const r of t.rech || []) r.ready = true;
  delete t.concAsk;
  return t;
}

/** DD de la sauvegarde de concentration après des dégâts (SRD 5.2.1 : max(10, moitié des dégâts), 30 au plus). */
export const concDc = (dmg) => Math.min(30, Math.max(10, Math.floor((Number(dmg) || 0) / 2)));

/** Coût d'une action légendaire : « Wing Attack (Costs 2 Actions) » → 2, sinon 1. */
export function legendaryCost(name) {
  const m = /\(costs\s*(\d)\s*actions?\)/i.exec(String(name || ''));
  return m ? Math.max(1, Math.min(3, Number(m[1]))) : 1;
}

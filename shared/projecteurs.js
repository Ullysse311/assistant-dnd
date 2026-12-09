/* Équilibre des projecteurs (3.2, lot 10, MJ8) : logique pure et déterministe (mêmes entrées → même sortie), appelée
   par services/projecteurs.js avec ce que le MJ a le droit de lire. Aucun accès à la base ni au DOM.
   Par joueur et par session : fois où il a brillé (marques « a brillé » du carnet de bord), lignes du fil qu'il a
   écrites, jets que le MJ lui a demandés, jets qu'il a lancés (lisibles du MJ), temps de ses tours de combat ; et ses
   quêtes personnelles en attente. Un joueur est « dans l'ombre » à une session quand il y était, qu'au moins un autre
   joueur y était aussi, et que l'attention reçue est sous la moitié de la moyenne des présents ; l'alerte douce vient
   quand c'est le cas aux deux dernières sessions finies où il était présent. Jamais un classement : les joueurs sont
   rendus dans l'ordre alphabétique, et seul le MJ voit ces chiffres (route réservée au MJ). */

/** Poids d'une marque « a brillé » dans l'attention reçue ; temps de combat compté en minutes, plafonné par session. */
export const SPOT = Object.freeze({ shineWeight: 2, combatMinCap: 30, turnCapSec: 600, shadowRatio: 0.5, streak: 2, sessionsDef: 4, sessionsMax: 12 });

const ms = (iso) => { const t = Date.parse(String(iso || '')); return Number.isFinite(t) ? t : NaN; };

/**
 * Durée de chaque tour de personnage d'un combat, d'après son journal : une ligne « turn » ouvre le tour de p.name,
 * la ligne « turn » suivante (ou « end ») le ferme ; plafonné à SPOT.turnCapSec (une pause oubliée ne compte pas des
 * heures). Les tours de créatures et de PNJ (kind ≠ pc) sont ignorés.
 * @param {any[]} log @param {any[]} order
 * @returns {{ characterId: string, t: string, sec: number }[]}
 */
export function turnSeconds(log, order) {
  const pcs = new Map();
  for (const c of Array.isArray(order) ? order : []) if (c && c.kind === 'pc' && c.characterId && c.name) pcs.set(String(c.name), String(c.characterId));
  const lines = (Array.isArray(log) ? log : []).filter((l) => l && (l.code === 'turn' || l.code === 'end' || l.code === 'start' || l.code === 'reopen') && Number.isFinite(ms(l.t)));
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.code !== 'turn') continue;
    const cid = pcs.get(String(l.p?.name || ''));
    const next = lines[i + 1];
    if (!cid || !next) continue;
    const sec = Math.min(SPOT.turnCapSec, Math.max(0, Math.round((ms(next.t) - ms(l.t)) / 1000)));
    out.push({ characterId: cid, t: l.t, sec });
  }
  return out;
}

/** Session (fenêtre [début, fin]) qui contient l'instant t, ou null. sessions : [{ id, from, to }] (ISO). */
export function sessionAt(sessions, t) {
  const x = ms(t);
  if (!Number.isFinite(x)) return null;
  for (const s of sessions) if (x >= ms(s.from) && x <= ms(s.to)) return s.id;
  return null;
}

const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'fr', { sensitivity: 'base' }) || String(a.id).localeCompare(String(b.id));

/**
 * Agrégats des projecteurs.
 * @param {{
 *   sessions: { id: string, title?: string, number?: number|null, status?: string, present?: string[] }[],
 *   players: { id: string, name: string, characters?: { id: string, name: string }[] }[],
 *   marks?: { sessionId: string, userId: string }[],
 *   feed?: { sessionId: string, ownerId: string }[],
 *   asked?: { sessionId: string, characterIds: string[] }[],
 *   rolls?: { sessionId: string, userId: string }[],
 *   turns?: { sessionId: string, characterId: string, sec: number }[],
 *   quests?: { id: string, title: string, userIds: string[] }[],
 * }} input sessions : les plus récentes d'abord.
 */
export function spotlight(input) {
  const sessions = (input.sessions || []).map((s) => ({ id: s.id, title: s.title || '', number: s.number ?? null, status: s.status || 'ended', present: new Set(s.present || []) }));
  const players = [...(input.players || [])].sort(byName);
  const ownerOf = new Map();
  for (const p of players) for (const c of p.characters || []) ownerOf.set(c.id, p.id);
  /** @type {Map<string, any>} clé « session|joueur » */
  const cell = new Map();
  const at = (sid, uid) => {
    const k = `${sid}|${uid}`;
    if (!cell.has(k)) cell.set(k, { shine: 0, feed: 0, asked: 0, rolls: 0, combatSec: 0 });
    return cell.get(k);
  };
  const known = new Set(sessions.map((s) => s.id));
  const isPlayer = new Set(players.map((p) => p.id));
  for (const m of input.marks || []) if (known.has(m.sessionId) && isPlayer.has(m.userId)) at(m.sessionId, m.userId).shine++;
  for (const f of input.feed || []) if (known.has(f.sessionId) && isPlayer.has(f.ownerId)) at(f.sessionId, f.ownerId).feed++;
  for (const a of input.asked || []) {
    if (!known.has(a.sessionId)) continue;
    for (const uid of new Set((a.characterIds || []).map((c) => ownerOf.get(c)).filter(Boolean))) at(a.sessionId, uid).asked++;
  }
  for (const r of input.rolls || []) if (known.has(r.sessionId) && isPlayer.has(r.userId)) at(r.sessionId, r.userId).rolls++;
  for (const t of input.turns || []) {
    const uid = ownerOf.get(t.characterId);
    if (known.has(t.sessionId) && uid) at(t.sessionId, uid).combatSec += Math.max(0, Math.round(Number(t.sec) || 0));
  }
  const attention = (c) => SPOT.shineWeight * c.shine + c.asked + c.feed + Math.min(SPOT.combatMinCap, Math.round(c.combatSec / 60));
  // « dans l'ombre » par session : sous la moitié de la moyenne des présents (au moins deux joueurs présents)
  const shadow = new Map();
  for (const s of sessions) {
    const present = players.filter((p) => s.present.has(p.id));
    if (present.length < 2) continue;
    const scores = present.map((p) => attention(at(s.id, p.id)));
    const mean = scores.reduce((a, b) => a + b, 0) / present.length;
    if (mean <= 0) continue;
    present.forEach((p, i) => { if (scores[i] < mean * SPOT.shadowRatio) shadow.set(`${s.id}|${p.id}`, true); });
  }
  const questsOf = (uid) => (input.quests || []).filter((q) => (q.userIds || []).includes(uid));
  const rows = players.map((p) => {
    const per = sessions.map((s) => {
      const c = at(s.id, p.id);
      const present = s.present.has(p.id);
      return { sessionId: s.id, present, ...c, attention: attention(c), shadow: present && shadow.has(`${s.id}|${p.id}`) };
    });
    const totals = per.reduce((a, x) => ({ shine: a.shine + x.shine, feed: a.feed + x.feed, asked: a.asked + x.asked, rolls: a.rolls + x.rolls, combatSec: a.combatSec + x.combatSec, attended: a.attended + (x.present ? 1 : 0) }), { shine: 0, feed: 0, asked: 0, rolls: 0, combatSec: 0, attended: 0 });
    // série : sessions finies où il était présent, de la plus récente à la plus ancienne, tant qu'il y est dans l'ombre
    let streak = 0;
    for (const s of sessions) {
      if (s.status === 'live' || !s.present.has(p.id)) continue;
      if (shadow.has(`${s.id}|${p.id}`)) streak++; else break;
    }
    const qs = questsOf(p.id);
    return { userId: p.id, name: p.name, characters: (p.characters || []).map((c) => c.name), sessions: per, totals, quests: { pending: qs.length, titles: qs.slice(0, 5).map((q) => q.title) }, streak, alert: streak >= SPOT.streak };
  });
  return {
    sessions: sessions.map((s) => ({ id: s.id, title: s.title, number: s.number, status: s.status, present: players.filter((p) => s.present.has(p.id)).length })),
    players: rows,
    alerts: rows.filter((r) => r.alert).map((r) => ({ userId: r.userId, name: r.name, streak: r.streak })),
  };
}

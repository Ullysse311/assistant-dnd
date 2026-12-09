// Diffusion temps réel (Server-Sent Events) : chaque connexion n'apprend que ce qu'elle peut lire.
//
// Temps réel v2 (2.13, BK1) :
// - chaque événement d'une campagne reçoit un numéro de séquence (table rt_seq, migration 018 : ne recule jamais, même
//   après un redémarrage ou une mise à jour bleu/vert) envoyé comme `id:` SSE ; il entre dans un journal court
//   (rt_events : l'avis seul et son audience, calculée avec les droits de chaque membre au moment de l'événement) ;
// - à la reconnexion, le navigateur donne le dernier numéro reçu (en-tête Last-Event-ID ou ?lastEventId=) : le serveur
//   rejoue exactement les avis manqués qui le concernaient, ou annonce « relis tout » (écart trop grand, journal
//   expiré, droits changés pendant la coupure) ;
// - un événement peut porter, pour chaque connexion, l'objet tel que CE destinataire a le droit de le lire (`project`,
//   calculé par le même chemin que la lecture REST) ; dans le doute, un simple avis (le client relit) ;
// - événements éphémères (présence, gestes en direct sur la carte) : ni numéro ni journal, envoyés par send().
// Le format reste celui de la 2.12 (`event: change`, `{ kind, id, type?, action }`) : un client 2.12 ignore les champs
// ajoutés (seq, item, rel, gone) et les événements nouveaux (presence, live), et ne donne jamais de numéro de reprise.
import { guestGmScopes } from './perms.js';

/** Rétention du journal : au plus KEEP événements par campagne, et RETENTION_H heures. */
export const KEEP = 1000;
export const RETENTION_H = 12;
/** Au-delà de REPLAY_MAX avis à rejouer pour une connexion, « relis tout » coûte moins cher. */
export const REPLAY_MAX = 300;
/** Objet porté par un événement : au-delà (fiche énorme), l'avis seul. */
export const ITEM_MAX = 256 * 1024;

const ALL = () => true;

/**
 * Dernier numéro reçu par le client : en-tête Last-Event-ID (reconnexion du navigateur) ou ?lastEventId= (flux rouvert
 * par le client) ; undefined sans numéro, 'x' pour une valeur illisible (« relis tout »).
 * @param {any} req
 */
export function lastEventIdOf(req) {
  const v = req.get?.('last-event-id') ?? req.query?.lastEventId;
  if (v === undefined || v === '') return undefined;
  return typeof v === 'string' && /^\d{1,15}$/.test(v.trim()) ? v.trim() : 'x';
}
/** Identifiant de l'onglet (présence) : lettres, chiffres, - et _, 4 à 24. @param {any} req */
export const tabOf = (req) => (typeof req.query?.tab === 'string' && /^[A-Za-z0-9_-]{4,24}$/.test(req.query.tab) ? req.query.tab : undefined);
/** Champs d'un avis gardés au journal et rejoués : jamais de contenu. */
const NOTICE_KEYS = ['kind', 'id', 'type', 'action'];
/** @param {any} payload */
function noticeOf(payload) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const k of NOTICE_KEYS) if (typeof payload?.[k] === 'string' && payload[k].length <= 80) out[k] = payload[k];
  return out;
}
/** @param {string} event @param {any} data @param {number|null} [id] */
const frame = (event, data, id = null) => `${id != null ? `id: ${id}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

/**
 * @typedef {{ res: any, actor: any, check?: () => boolean, tab?: string, presence?: any, sent: Record<string, string> }} Conn
 */

/**
 * @param {{ db?: any, now?: () => string, log?: any }} [options] db : base (séquence et journal ; sans base, numéros en
 * mémoire et pas de reprise) ; now : horloge (server/lib/ids.js, injectable pour les tests).
 */
export function createHub({ db = null, now = () => new Date().toISOString(), log = null } = {}) {
  /** @type {Map<string, Set<Conn>>} */
  const byCampaign = new Map();
  /** @type {Map<string, number>} numéros en mémoire (sans base) */
  const memSeq = new Map();
  /** @type {any[][]} publications en attente de la fin de la transaction en cours (rien n'est annoncé d'un état qui pourrait être annulé) */
  const pending = [];
  let flushing = false;
  /** @type {Set<(campaignId: string) => void>} */
  const connListeners = new Set();
  /** @type {Set<(campaignId: string, payload: any) => void>} 3.0 (lot 4, ecran-cinema) : abonnés aux publications (ambiance qui réagit au combat, ouverture de la soirée) */
  const pubListeners = new Set();
  /** @param {string} m @param {any} e */
  const warn = (m, e) => { try { log?.warn?.('temps réel', `${m} : ${e?.message || e}`); } catch { /* */ } };

  const stmts = db ? {
    next: db.prepare('INSERT INTO rt_seq (campaign_id, seq, updated_at) VALUES (?, 1, ?) ON CONFLICT(campaign_id) DO UPDATE SET seq = seq + 1, updated_at = excluded.updated_at RETURNING seq'),
    cur: db.prepare('SELECT seq FROM rt_seq WHERE campaign_id = ?'),
    ins: db.prepare('INSERT OR REPLACE INTO rt_events (campaign_id, seq, kind, ref_id, action, notice, audience, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    trim: db.prepare('DELETE FROM rt_events WHERE campaign_id = ? AND seq <= ?'),
    old: db.prepare('DELETE FROM rt_events WHERE created_at < ?'),
    first: db.prepare('SELECT MIN(seq) s FROM rt_events WHERE campaign_id = ?'),
    since: db.prepare('SELECT seq, kind, ref_id, notice, audience FROM rt_events WHERE campaign_id = ? AND seq > ? ORDER BY seq'),
    members: db.prepare('SELECT m.user_id, m.role, u.display_name, u.lang FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.campaign_id = ?'),
  } : null;

  /** Dernier numéro attribué dans la campagne (0 : aucun). @param {string} campaignId */
  function seqOf(campaignId) {
    if (!stmts) return memSeq.get(campaignId) || 0;
    try { return stmts.cur.get(campaignId)?.seq || 0; } catch (e) { warn('séquence', e); return 0; }
  }
  /** @param {string} campaignId */
  function nextSeq(campaignId) {
    if (!stmts) { const n = (memSeq.get(campaignId) || 0) + 1; memSeq.set(campaignId, n); return n; }
    return stmts.next.get(campaignId, now()).seq;
  }
  /** Acteur de l'écran de table pour le calcul d'audience (mêmes droits que tout écran de la campagne). @param {string} campaignId */
  const displayActor = (campaignId) => ({ user: { id: '@display', displayName: '', lang: 'fr' }, userId: '@display', campaignId, role: 'guest', isGm: false, display: true });

  /**
   * Audience d'un événement : chaque membre de la campagne (et l'écran de table, « @display ») pour qui allow(acteur)
   * est vrai, avec ses droits d'aujourd'hui (rôle, MJ invité d'une sortie). null : tout le monde (allow par défaut).
   * @param {string} campaignId @param {(a: any) => boolean} allow
   */
  function audienceOf(campaignId, allow) {
    if (allow === ALL || !stmts) return null;
    const out = [];
    // 3.2 (rafales) : la portée de MJ invité de tous les membres en une requête, plus une par membre
    /** @type {Map<string, string[]>} */
    let scopes = new Map();
    try { scopes = guestGmScopes({ db }, campaignId); } catch { /* */ }
    for (const m of stmts.members.all(campaignId)) {
      /** @type {import('./types.js').Actor} */
      const a = { user: { id: m.user_id, displayName: m.display_name, lang: m.lang }, userId: m.user_id, campaignId, role: m.role, isGm: m.role === 'gm' };
      if (m.role !== 'gm') { const ids = scopes.get(String(m.user_id)); if (ids?.length) a.expGm = ids; }
      try { if (allow(a)) out.push(m.user_id); } catch { /* refus */ }
    }
    try { if (allow(displayActor(campaignId))) out.push('@display'); } catch { /* refus */ }
    return out;
  }

  /** @param {string} campaignId @param {Conn} c @param {{ end?: boolean }} [o] */
  function remove(campaignId, c, { end = false } = {}) {
    const set = byCampaign.get(campaignId);
    if (!set || !set.delete(c)) return false;
    if (end) { try { c.res.end(); } catch { /* */ } }
    if (!set.size) byCampaign.delete(campaignId);
    for (const fn of connListeners) { try { fn(campaignId); } catch { /* */ } }
    return true;
  }

  /**
   * Publie maintenant : numéro, journal, puis chaque connexion autorisée (avec ses champs projetés s'il y en a).
   * @param {string} campaignId @param {any} payload @param {(a: any) => boolean} allow @param {any} opts
   */
  function publishNow(campaignId, payload, allow, opts) {
    /** @type {number|null} */
    let seq = null;
    try {
      seq = nextSeq(campaignId);
      if (stmts) {
        const notice = noticeOf(payload);
        const audience = audienceOf(campaignId, allow);
        stmts.ins.run(campaignId, seq, notice.kind || '?', notice.id || null, notice.action || null, JSON.stringify(notice), audience ? JSON.stringify(audience) : null, now());
        if (seq > KEEP && seq % 20 === 0) stmts.trim.run(campaignId, seq - KEEP);
      }
    } catch (e) { warn('journal', e); }
    // abonnés côté serveur (après l'écriture, hors de la transaction, jamais dans la boucle d'envoi) : l'avis seul
    if (pubListeners.size) {
      const notice = { ...noticeOf(payload) };
      setImmediate(() => { for (const fn of pubListeners) { try { fn(campaignId, notice); } catch (e) { warn('abonné', e); } } });
    }
    const set = byCampaign.get(campaignId);
    if (!set) return 0;
    let n = 0;
    const base = seq != null ? { ...payload, seq } : payload;
    const plain = frame('change', base, seq);
    for (const c of [...set]) {
      try {
        if (!allow(c.actor)) continue;
        let data = plain;
        if (typeof opts?.project === 'function') {
          let extra = null;
          try { extra = opts.project(c.actor); } catch { extra = null; } // dans le doute : l'avis seul
          if (extra && typeof extra === 'object') {
            const out = { ...base, ...extra };
            let text = JSON.stringify(out);
            if (out.item !== undefined && text.length > ITEM_MAX) { delete out.item; text = JSON.stringify(out); }
            data = `${seq != null ? `id: ${seq}\n` : ''}event: change\ndata: ${text}\n\n`;
          }
        }
        c.res.write(data); n++;
      } catch { /* connexion fermée */ }
    }
    return n;
  }
  function flush() {
    if (flushing) return;
    flushing = true;
    try {
      while (pending.length) {
        if (db?.inTransaction) { setImmediate(flush); return; }
        const [cid, payload, allow, opts] = /** @type {any[]} */ (pending.shift());
        publishNow(cid, payload, allow, opts);
      }
    } finally { flushing = false; }
  }

  return {
    /**
     * Inscrit une connexion. check() facultatif : rappelé au ping ; s'il renvoie false (session expirée ou fermée), la
     * connexion est coupée. tab : identifiant de l'onglet (présence).
     * @param {import('./types.js').Actor} actor
     * @param {any} res
     * @param {{ check?: () => boolean, max?: number, tab?: string }} [options]
     */
    add(actor, res, { check, max = 5, tab } = {}) {
      const cid = /** @type {string} */ (actor.campaignId);
      if (!byCampaign.has(cid)) byCampaign.set(cid, new Set());
      const set = /** @type {Set<Conn>} */ (byCampaign.get(cid));
      // au plus `max` connexions par personne et par campagne : la plus ancienne cède sa place
      const mine = [...set].filter((x) => x.actor.userId === actor.userId);
      for (const old of mine.slice(0, Math.max(0, mine.length - max + 1))) { set.delete(old); try { old.res.end(); } catch { /* */ } }
      /** @type {Conn} */
      const c = { res, actor, check, tab: typeof tab === 'string' && tab ? tab : undefined, presence: null, sent: {} };
      set.add(c);
      for (const fn of connListeners) { try { fn(cid); } catch { /* */ } }
      return () => remove(cid, c);
    },
    /**
     * Ouvre un flux : `retry`, `hello` (numéro courant, mode de reprise), avis manqués rejoués, puis inscription — d'un
     * seul tenant (rien ne peut être publié entre la lecture du numéro et l'inscription).
     * resume : 'fresh' (pas de numéro donné), 'exact' (rien de manqué, ou avis rejoués), 'reset' (le client relit tout).
     * @param {import('./types.js').Actor} actor
     * @param {any} res
     * @param {{ check?: () => boolean, max?: number, tab?: string, lastEventId?: any, retry?: number, hello?: Record<string, any> }} [options]
     */
    open(actor, res, { lastEventId, retry = 3000, hello = {}, ...o } = {}) {
      const cid = /** @type {string} */ (actor.campaignId);
      const cur = seqOf(cid);
      const r = this.replay(actor, lastEventId, cur);
      res.write(`retry: ${retry}\n` + frame('hello', { ...hello, campaignId: cid, seq: cur, resume: r.resume, ...(r.resume === 'exact' ? { replayed: r.events.length } : {}) }));
      for (const ev of r.events) res.write(frame('change', ev, ev.seq));
      return this.add(actor, res, o);
    },
    /**
     * Avis manqués depuis lastEventId pour cet acteur : { resume, events }. Rejoue seulement les avis dont l'acteur
     * était l'audience ; « relis tout » si l'écart sort du journal, s'il dépasse REPLAY_MAX ou si ses droits ont changé
     * pendant la coupure (avis « member » à son nom : rôle changé, retiré).
     * @param {import('./types.js').Actor} actor
     * @param {any} lastEventId
     * @param {number} [cur]
     * @returns {{ resume: 'fresh'|'exact'|'reset', events: any[] }}
     */
    replay(actor, lastEventId, cur = seqOf(/** @type {string} */ (actor.campaignId))) {
      const raw = lastEventId == null ? '' : String(lastEventId).trim();
      if (!raw) return { resume: 'fresh', events: [] };
      const last = /^\d{1,15}$/.test(raw) ? Number(raw) : NaN;
      if (!Number.isSafeInteger(last) || last > cur) return { resume: 'reset', events: [] };
      if (last === cur) return { resume: 'exact', events: [] };
      if (!stmts) return { resume: 'reset', events: [] };
      try {
        const first = stmts.first.get(actor.campaignId)?.s;
        if (first == null || first > last + 1) return { resume: 'reset', events: [] };
        const me = actor.display ? '@display' : actor.userId;
        const events = [];
        for (const row of stmts.since.all(actor.campaignId, last)) {
          if (row.kind === 'member' && row.ref_id === actor.userId) return { resume: 'reset', events: [] };
          const aud = row.audience ? JSON.parse(row.audience) : null;
          if (aud && !aud.includes(me)) continue;
          events.push({ ...JSON.parse(row.notice), seq: row.seq, replay: true });
          if (events.length > REPLAY_MAX) return { resume: 'reset', events: [] };
        }
        return { resume: 'exact', events };
      } catch (e) { warn('reprise', e); return { resume: 'reset', events: [] }; }
    },
    /** Dernier numéro de séquence de la campagne. */
    seq: seqOf,
    /** Coupe toutes les connexions d'une personne (déconnexion, changement de mot de passe). @param {string} userId */
    dropUserEverywhere(userId) { let n = 0; for (const [cid] of [...byCampaign]) n += this.dropUser(cid, userId); return n; },
    /**
     * Envoie l'événement aux connexions de la campagne pour lesquelles allow(actor) est vrai. opts.project(actor) :
     * champs ajoutés pour CE destinataire (item : l'objet tel qu'il peut le lire ; rel, gone…), calculés par le chemin
     * de lecture ; une erreur ou null → l'avis seul. Pendant une transaction, l'envoi attend sa fin.
     * @param {string} campaignId
     * @param {any} payload
     * @param {(actor: any) => boolean} [allow]
     * @param {{ project?: (actor: any) => Record<string, any>|null|undefined }} [opts]
     */
    publish(campaignId, payload, allow = ALL, opts = undefined) {
      if (!campaignId) return 0;
      if (pending.length || db?.inTransaction) { pending.push([campaignId, payload, allow, opts]); setImmediate(flush); return 0; }
      return publishNow(campaignId, payload, allow, opts);
    },
    /**
     * Envoie l'événement à toutes les connexions, toutes campagnes, pour lesquelles allow(actor) est vrai (refus par
     * défaut). Ni numéro ni journal (alertes d'administration, notifications hors campagne).
     * @param {any} payload
     * @param {(actor: any) => boolean} [allow]
     */
    publishAll(payload, allow = () => false) {
      let n = 0;
      const data = frame('change', payload);
      for (const set of byCampaign.values()) {
        for (const c of set) { try { if (allow(c.actor)) { c.res.write(data); n++; } } catch { /* connexion fermée */ } }
      }
      return n;
    },
    /** Événement éphémère (présence, geste en direct) à UNE connexion : ni numéro ni journal. @param {Conn} c @param {string} event @param {any} data */
    send(c, event, data) { try { c.res.write(frame(event, data)); return true; } catch { return false; } },
    /** Connexions ouvertes d'une campagne (présence et gestes en direct). @param {string} campaignId @returns {Conn[]} */
    connections(campaignId) { return [...(byCampaign.get(campaignId) || [])]; },
    /**
     * Abonnement aux publications d'une campagne (3.0, lot 4) : fn(campaignId, avis) reçoit l'avis seul ({ kind, id, type,
     * action }), après l'écriture, au tour suivant de la boucle ; une erreur de l'abonné est seulement notée.
     * @param {(campaignId: string, notice: any) => void} fn
     */
    onPublish(fn) { pubListeners.add(fn); return () => pubListeners.delete(fn); },
    /** Abonnement aux connexions qui s'ouvrent ou se ferment dans une campagne (présence). @param {(cid: string) => void} fn */
    onConnections(fn) { connListeners.add(fn); return () => connListeners.delete(fn); },
    /** Coupe les connexions d'un membre (rôle changé ou retiré) : son client se reconnecte avec ses nouveaux droits. @param {string} campaignId @param {string} userId */
    dropUser(campaignId, userId) {
      const set = byCampaign.get(campaignId);
      if (!set) return 0;
      let n = 0;
      for (const c of [...set]) if (c.actor.userId === userId) { remove(campaignId, c, { end: true }); n++; }
      return n;
    },
    /** Connexions ouvertes : d'une campagne, ou de toutes (sans argument). @param {string} [campaignId] */
    count(campaignId) {
      if (campaignId === undefined) { let n = 0; for (const set of byCampaign.values()) n += set.size; return n; }
      return byCampaign.get(campaignId)?.size || 0;
    },
    /** 3.2 (lot 8, SV3) : connexions ouvertes, comptes distincts et campagnes ouvertes (tableau de bord, Prometheus). */
    stats() {
      let connections = 0; const users = new Set();
      for (const set of byCampaign.values()) for (const c of set) { connections++; if (c.actor?.userId) users.add(c.actor.userId); }
      return { connections, users: users.size, campaigns: byCampaign.size };
    },
    /** Ping de toutes les connexions (25 s), revérification de chacune, et ménage du journal (durée de rétention). */
    pingAll() {
      for (const [cid, set] of [...byCampaign]) for (const c of [...set]) {
        try {
          if (c.check && !c.check()) { remove(cid, c, { end: true }); continue; }
          c.res.write('event: ping\ndata: {}\n\n');
        } catch { /* */ }
      }
      this.purge();
    },
    /** Retire du journal les événements plus vieux que la rétention ; rend le nombre de lignes effacées. */
    purge() {
      if (!stmts) return 0;
      try { return stmts.old.run(new Date(Date.parse(now()) - RETENTION_H * 3600_000).toISOString()).changes; } catch (e) { warn('rétention', e); return 0; }
    },
    closeAll() { for (const set of byCampaign.values()) for (const c of set) { try { c.res.end(); } catch { /* */ } } byCampaign.clear(); pending.length = 0; },
  };
}

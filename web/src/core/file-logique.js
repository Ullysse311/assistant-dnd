/* File d'envoi hors ligne (3.2, lot 10, UX10 « hors ligne de table ») : logique pure, sans DOM ni réseau (core/api.js
   l'applique ; test/web/file-horsligne.test.js la vérifie).

   - Chaque opération garde son identifiant d'opération (Idempotency-Key, `key`) de sa création à son envoi réussi : un
     rejeu, un double envoi ou deux onglets qui rejouent la même file n'écrivent qu'une fois (le serveur rend la réponse
     gardée, ou 409 idem_pending tant que la première est en cours).
   - Ordre d'arrivée respecté ; une opération en cours d'envoi n'est jamais remplacée ni retirée par une saisie plus
     récente (sinon : envoi fantôme, ou mauvaise opération retirée).
   - Modification d'une entrée (meta.kind 'entry') : elle part avec la version de départ (ifVersion). Après l'envoi réussi
     d'une modification, les suivantes de la même entrée partent de la nouvelle version (« rebasées ») ; si quelqu'un
     d'autre a modifié l'entrée entre-temps, le serveur répond 409 avec sa version : c'est un conflit, gardé avec les deux
     versions jusqu'au choix de la personne (garder la mienne, prendre la leur). */

/**
 * Ajoute une opération. o.collapse : une opération plus récente au même endroit (même méthode, même adresse, même genre)
 * remplace celle en attente ; un PUT remplace toujours. op.replace : identifiant d'une opération remplacée (fusion des
 * modifications d'une entrée). Les opérations en cours d'envoi (enCours) ne sont jamais retirées.
 * @param {any[]} queue @param {any} op @param {{ collapse?: boolean, enCours?: Set<string> }} [o]
 */
export function enfiler(queue, op, { collapse = false, enCours = new Set() } = {}) {
  const libre = (x) => !enCours.has(x.id);
  let q = queue.filter((x) => !(op.replace && x.id === op.replace && libre(x)));
  if (op.method === 'PUT' || collapse) q = q.filter((x) => !libre(x) || !(x.method === op.method && x.url === op.url && (op.method === 'PUT' || x.label === op.label)));
  const { replace: _r, ...propre } = op;
  return [...q, propre];
}

/** Prochaine opération de ce compte, dans l'ordre d'arrivée (celles d'une autre personne attendent son retour). */
export const prochaine = (queue, me) => queue.find((x) => !x.owner || x.owner === me) || null;

/** File sans l'opération `id` (rien d'autre ne bouge, même si elle n'y est plus). */
export const sans = (queue, id) => queue.filter((x) => x.id !== id);

/**
 * Suite à donner à la réponse d'un rejeu : 'done' (envoyée), 'retry' (réseau, serveur occupé, même opération encore en
 * cours : on réessaiera, dans le même ordre), 'auth' (session finie), 'conflict' (entrée modifiée par quelqu'un d'autre :
 * les deux versions sont gardées), 'error' (refus définitif : message, l'opération sort de la file).
 */
export function issue(status, body, op) {
  if (status === 401) return 'auth';
  if (!status || status === 408 || status === 429 || status >= 500) return 'retry';
  if (status === 409 && body?.error?.code === 'idem_pending') return 'retry';
  if (status === 409 && body?.error?.current && op?.meta?.kind === 'entry') return 'conflict';
  return status >= 400 ? 'error' : 'done';
}

/**
 * Après l'envoi réussi d'une modification d'entrée (version de départ v, nouvelle version v') : les opérations suivantes
 * sur la même entrée qui partaient de v partent de v' (ce sont mes propres modifications, à la suite).
 */
export function rebaser(queue, op, resBody) {
  const from = op?.body?.ifVersion;
  const to = resBody?.version;
  if (op?.method !== 'PATCH' || from == null || to == null || to === from) return queue;
  return queue.map((x) => (x.id !== op.id && x.method === 'PATCH' && x.url === op.url && x.body?.ifVersion === from
    ? { ...x, body: { ...x.body, ifVersion: to }, meta: x.meta ? { ...x.meta, base: { ...(x.meta.base || {}), version: to } } : x.meta }
    : x));
}

/** Conflit à garder : ma version (ce qui partait), celle du serveur (rendue avec le 409), la version de départ. */
export function conflit(op, current, at = new Date().toISOString()) {
  const base = op.meta?.base || {};
  const b = op.body || {};
  return {
    id: op.id, key: op.key, url: op.url, method: op.method, label: op.label, owner: op.owner || null, at, entryId: op.meta?.id || null,
    title: op.meta?.title || b.title || base.title || '',
    base,
    mine: { title: b.title ?? base.title ?? '', body: b.body ?? base.body ?? '', data: b.data ?? base.data ?? {} },
    theirs: { title: current?.title ?? '', body: current?.body ?? '', data: current?.data ?? {}, version: current?.version ?? null, updatedAt: current?.updatedAt || null },
    patch: b,
  };
}

/** Corps qui garde ma version sur la version actuelle du serveur (« Garder la mienne »). */
export const corpsGarder = (c) => ({ ...c.patch, ifVersion: c.theirs.version });

/**
 * Fusion de deux modifications hors ligne de la même entrée : la seconde complète la première ; la version de départ
 * reste celle de la première (c'est elle que le serveur connaît).
 */
export function fusionner(pending, patch, base) {
  const meta = pending?.meta?.base ? pending.meta : { kind: 'entry', id: base.id, base: { version: base.version, title: base.title ?? '', body: base.body ?? '', data: base.data ?? {} } };
  const body = { ...(pending?.body || {}), ...patch, ifVersion: meta.base.version };
  return { body, meta: { ...meta, title: body.title ?? meta.base.title ?? '' } };
}

/** Ce que la file visible montre d'une opération : { kind (sync.kind.<label>), title, method, path, at }. */
export function decrire(op) {
  const path = String(op?.url || '').replace(/^\/api\/campaigns\/[^/]+/, '').split('?')[0] || '/';
  return { kind: op?.label || '', title: op?.meta?.title || '', method: op?.method || '', path, at: op?.at || null };
}

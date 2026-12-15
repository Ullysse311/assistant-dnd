/* Fil de la soirée (4.0, chantier poids-3) : ce que l'écran Ce soir (views/_soiree-mode.js), le tableau de bord et le
   module « Session » partagent avec l'écran « Session en cours » (views/session.js, chargé à la demande) : lignes du fil,
   butin tiré d'une ligne (action globale « tb-loot »), gestes de la session (lancer, rejoindre, partir, écrire au fil).
   Ce module reste dans le noyau de campagne ; session.js le réexporte. */
import * as S from './_soiree.js';
import { FEED_KINDS, FEED_ICONS, feedKind, lootFromLine, remplacerAttente } from './_soiree-logic.js';
import { registerGlobalActions } from '../core/actions.js';
import { viewOn } from '../core/modules.js';
import { pollFeedItem } from './_sondage.js'; // sondage éclair (2.8, J8) : il reste dans le fil
import * as NS from './_notes-seance.js'; // 2.11 : corriger une ligne du fil
import { reactionsHtml } from './_soiree-reactions.js'; // 3.0 (JO4) : réactions sur les lignes du fil
import './_des-ralenti.js'; // 3.0 (VP36) : « Revoir au ralenti » d'une ligne du fil (action globale)

export const feedKey = (ctx, sid) => ctx.path(`/sessions/${sid}/feed`);
/** Butins enregistrés pour la session (lisibles par moi) : pour proposer « Voir le butin » plutôt qu'un doublon. */
export const lootKey = (ctx, sid) => ctx.path(`/entries?type=loot&session=${encodeURIComponent(sid)}&limit=100&full=1`);

export function feedItem(ctx, e, { tools = true, loots = null } = {}) {
  if (e.type === 'poll') return pollFeedItem(ctx, e);
  const { esc, th, icon } = ctx;
  const k = feedKind(e);
  const vis = e.visibility || 'group';
  const real = !e.pending && !String(e.id).startsWith('tmp-');
  // une ligne « Butin » propose d'ouvrir un butin pré-rempli (entrée « loot » liée à la session, privée puis publiable)
  const linked = k === 'loot' && loots ? loots.find((l) => l.data?.fromEvent === e.id) : null;
  const loot = k === 'loot' && real && !S.isGuest(ctx) && viewOn('butin') // butin éteint par le MJ (2.6) : pas de bouton
    ? (linked ? `<a class="btn sm so-lootbtn" href="${esc(lootHref(ctx, linked.id))}">${icon('coin')}<span>${th('table.loot.see')}</span></a>`
      : `<button type="button" class="btn sm so-lootbtn" data-a="tb-loot" data-id="${esc(e.id)}" data-session="${esc(e.sessionId || '')}">${icon('coin')}<span>${th('table.loot.open')}</span></button>`)
    : '';
  return `<li class="so-fi so-k-${k}${vis !== 'group' ? ' priv' : ''}${e.pending ? ' so-pending' : ''}" data-key="f-${esc(e.id)}">
    <span class="so-fi-ic" aria-hidden="true">${icon(FEED_ICONS[k] || 'note')}</span>
    <div class="grow">${tools && NS.editing(ctx, 'line', e.id) ? NS.lineEditor(ctx, e) : `<div class="prose">${ctx.md(e.body || e.title || '')}</div>`}
      <small class="so-meta"><b>${th('soiree.kind.' + (k === 'other' ? 'note' : k))}</b> · ${esc(e.ownerName || '')} · ${esc(ctx.fmtDate(e.createdAt || e.data?.at, 'time'))}${e.pending ? ' · ' + th('sync.pendingOne') : ''}${NS.editedMark(ctx, e)} ${S.visBadge(vis)}</small>
      ${tools && loot ? `<div class="row so-fi-x">${loot}</div>` : ''}${tools && typeof e.data?.diceMoment === 'string' ? `<div class="row so-fi-x"><button type="button" class="btn sm d3-filralenti" data-a="d3-ralenti" data-id="${esc(e.data.diceMoment)}">${icon('refresh')}<span>${th('d3.ralenti.play')}</span></button></div>` : ''}${reactionsHtml(ctx, e)}</div>
    ${tools ? NS.lineButton(ctx, e) : ''}
    ${tools && e.mine && real ? `<button type="button" class="iconbtn sm" data-a="so-feed-del" data-id="${esc(e.id)}" aria-label="${th('soiree.feed.delete')}">${icon('trash')}</button>` : ''}
  </li>`;
}
/** Adresse d'un butin : l'écran Butin (carte mise en avant) s'il existe, sinon la page de l'entrée. */
const lootHref = (ctx, id) => (S.app.views.has('butin') && viewOn('butin') ? ctx.href({ cid: ctx.cid, view: 'butin', params: { loot: id } }) : ctx.href({ cid: ctx.cid, view: 'wiki', id }));

/**
 * Crée un butin pré-rempli à partir d'une ligne « Butin » du fil (pièces et objets reconnus, présents comme
 * participants), privé : le joueur le vérifie puis le publie depuis l'écran Butin. Une seule fois par ligne.
 */
export async function lootFromFeed(ctx, eventId, sessionId) {
  const live = S.useLive(ctx).session;
  const sid = sessionId || live?.id;
  if (!sid) return null;
  let line = (ctx.store.get(feedKey(ctx, sid))?.items || []).find((x) => x.id === eventId);
  if (!line) { try { line = await ctx.api.get(ctx.path(`/entries/${encodeURIComponent(eventId)}`)); } catch (e) { line = null; } }
  if (!line) return null;
  let have = null;
  try { have = ((await ctx.store.fetch(lootKey(ctx, sid), { force: true }))?.items || []).find((l) => l.data?.fromEvent === eventId); } catch (e) { have = null; }
  if (have) { ctx.go(lootHref(ctx, have.id)); return have; }
  const text = String(line.body || line.title || '').trim();
  const { coins, items } = lootFromLine(text);
  const session = live?.id === sid ? live : null;
  // le partage se fait entre les personnages présents : le MJ n'a pas de part
  const gms = new Set((ctx.campaign?.members || []).filter((m) => m.role === 'gm').map((m) => m.id));
  const present = (session?.data?.present || []).filter((u) => !gms.has(u));
  const participants = present.length ? present.slice(0, 30) : [ctx.me.id];
  const res = await ctx.api.post(ctx.path('/entries'), {
    type: 'loot', title: text.split('\n')[0].slice(0, 120) || ctx.t('soiree.kind.loot'), body: '', visibility: 'private', sessionId: sid,
    data: { coins, items: items.map((i) => ({ name: i.name, qty: i.qty, value: 0, magic: false })), participants, settled: false, sessionId: sid, fromEvent: eventId },
  }, { queue: false });
  ctx.store.invalidate(ctx.path('/entries'));
  ctx.toast(ctx.t('table.loot.created'), { type: 'ok', ms: 9000 });
  ctx.play('ok');
  ctx.go(lootHref(ctx, res.id));
  return res;
}
registerGlobalActions({
  'tb-loot': async (el, ctx) => { el.disabled = true; try { await lootFromFeed(ctx, el.dataset.id, el.dataset.session); } finally { el.disabled = false; } },
});

/** Relit la session en cours (et la liste des sessions) après un geste. */
export async function refreshLive(ctx) {
  ctx.store.invalidate(ctx.path('/sessions'));
  try { await ctx.store.fetch(ctx.path('/sessions/live'), { force: true }); } catch (e) { /* le rendu montrera l'erreur */ }
}

// ------------------------------------------------------------ gestes réutilisés (vue et module « session »)
/** Lance la session (POST …/sessions) et y entre avec mon personnage actif (sauf le MJ). */
export async function startSession(ctx) {
  const s = await ctx.api.post(ctx.path('/sessions'), {}, { queue: false });
  const c = ctx.character;
  if (c && !S.isGm(ctx)) await ctx.api.post(ctx.path(`/sessions/${s.id}/join`), { characterId: c.id }, { queue: false }).catch(() => {});
  ctx.set({ ended: null, ending: null });
  await refreshLive(ctx);
  ctx.toast(ctx.t('soiree.session.started', { title: s.title }), { type: 'ok' });
  ctx.play('ok');
  return s;
}
/** Je suis là (présence), avec le personnage choisi (sinon mon personnage actif). */
export async function joinSession(ctx, charId) {
  const s = S.useLive(ctx).session; if (!s) return;
  const mine = S.myChars(ctx);
  const pick = charId && mine.some((c) => c.id === charId) ? charId : ctx.character?.id || mine[0]?.id || null;
  await ctx.api.post(ctx.path(`/sessions/${s.id}/join`), pick ? { characterId: pick } : {}, { queue: false });
  await refreshLive(ctx);
  const name = mine.find((c) => c.id === pick)?.name;
  ctx.toast(name ? ctx.t('soiree.session.joinedAs', { name }) : ctx.t('soiree.session.joined'), { type: 'ok' });
  if (pick && pick !== ctx.cprefs?.activeCharacter) ctx.setCampaignPrefs({ activeCharacter: pick });
  ctx.play('ok');
}
/** Je pars (annulable). */
export async function leaveSession(ctx) {
  const s = S.useLive(ctx).session; if (!s) return;
  await ctx.api.post(ctx.path(`/sessions/${s.id}/leave`), {}, { queue: false });
  await refreshLive(ctx);
  ctx.toast(ctx.t('soiree.session.left'));
  ctx.pushUndo(ctx.t('soiree.session.undoLeave'), async () => { await ctx.api.post(ctx.path(`/sessions/${s.id}/join`), {}, { queue: false }); await refreshLive(ctx); });
}
/**
 * Ajoute une ligne au fil (optimiste, file hors ligne). form : le formulaire (son champ texte est vidé et garde le focus),
 * values : { body, kind, visibility } ; le groupe est la visibilité par défaut du fil commun (confirmée la première fois).
 */
export async function postFeed(ctx, form, values) {
  const s = S.useLive(ctx).session; if (!s) return;
  const input = form.querySelector('input[name="body"], textarea[name="body"]');
  const body = String(values.body || '').trim();
  if (!body) { input?.focus(); return; }
  const kind = FEED_KINDS.includes(values.kind) ? values.kind : 'note';
  const visibility = S.VIS.includes(values.visibility) ? values.visibility : 'group';
  if (visibility === 'group' && !(await S.confirmGroupOnce(ctx))) { input?.focus(); return; }
  const key = feedKey(ctx, s.id);
  const temp = { id: 'tmp-' + Date.now(), type: 'event', body, title: body, data: { kind }, visibility, mine: true, pending: true, ownerName: ctx.me.displayName || ctx.me.username, createdAt: new Date().toISOString() };
  ctx.store.patch(key, (d) => ({ ...(d || {}), items: [...(d?.items || []), temp] }));
  if (input) { input.value = ''; input.focus(); }
  try {
    const res = await ctx.api.post(ctx.path(`/sessions/${s.id}/feed`), { body, kind, visibility }, { label: 'note' });
    if (res.queued) { ctx.toast(ctx.t('sync.queuedToast'), { type: 'warn' }); return; }
    // 4.3.1 : l'avis temps réel de la ligne peut arriver avant la réponse (le store l'a déjà ajoutée) : la ligne
    // d'attente disparaît alors au lieu de devenir un doublon (deux lignes au même identifiant, réactions refusées)
    ctx.store.patch(key, (d) => ({ ...(d || {}), items: remplacerAttente(d?.items || [], temp.id, { ...res, pending: false }) }));
    ctx.announce(ctx.t('soiree.feed.added'));
    // 3.0 (UX6) : la ligne ajoutée au fil part à la corbeille d'un Ctrl+Z, revient d'un Ctrl+Maj+Z
    if (res?.id) {
      ctx.pushUndo(ctx.t('soiree.feed.undoAdd'), async () => { await ctx.api.del(ctx.path(`/entries/${res.id}`), { queue: false }); ctx.store.invalidate(key); },
        { redo: async () => { await ctx.api.post(ctx.path(`/entries/${res.id}/restore`), {}, { queue: false }); ctx.store.invalidate(key); } });
    }
    ctx.play('tap');
  } catch (e) {
    ctx.store.patch(key, (d) => ({ ...(d || {}), items: (d?.items || []).filter((x) => x.id !== temp.id) }));
    if (input) input.value = body;
    throw e;
  }
}

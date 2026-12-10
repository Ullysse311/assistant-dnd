/* Équipe « MJ et organisation » : gestes partagés entre vues et modules (fichier « _ » : non enregistré).
   Révéler un document, lancer une rencontre dans le combat partagé, état de la boîte « Au MJ » côté MJ,
   liste de préparation, compendium SRD rapide. */
import { esc, clone } from '../core/util.js';
import { t, getLang } from '../core/i18n.js';
import { sheet } from '../core/dom.js';
import { refreshEntries, hasView, patchData, memberName, gmIds, srdAttribHtml, monstersKey, loadMergedMonsters } from './_mj.js';
import { indexMonsters, combatants } from './_mj-enc.js';
// combat partagé : fourni par l'équipe « soirée » (crée le combat ou complète celui que je mène)
import { startEncounter } from './_soiree.js';
import { srdApi } from '../core/ruleset.js';
import { texte, langue, vfOf } from '../core/srd-vf.js';
import { peekAttr } from './_peek.js';

// ------------------------------------------------------------ documents révélés
/** Révèle un document préparé : le fichier passe au groupe, puis l'entrée (le serveur prévient tout le monde). */
export async function revealHandout(ctx, e) {
  const ok = await ctx.confirm(t('mj.doc.revealQ', { title: e.title }), { title: t('mj.doc.reveal'), ok: t('mj.doc.revealOk') });
  if (!ok) return false;
  const asset = e.data?.assetId;
  if (asset) await ctx.api.patch(ctx.path(`/assets/${asset}`), { visibility: 'group' }, { queue: false, label: 'asset' });
  await ctx.api.post(ctx.path(`/entries/${e.id}/visibility`), { visibility: 'group' }, { queue: false, label: 'reveal' });
  refreshEntries(ctx);
  ctx.toast(t('mj.doc.revealed', { title: e.title }), { type: 'ok' });
  ctx.play('ok');
  ctx.pushUndo(t('mj.doc.undoReveal', { title: e.title }), async () => {
    await ctx.api.post(ctx.path(`/entries/${e.id}/visibility`), { visibility: 'gm' }, { queue: false });
    if (asset) await ctx.api.patch(ctx.path(`/assets/${asset}`), { visibility: 'gm' }, { queue: false });
    refreshEntries(ctx);
  });
  return true;
}
/** Masque de nouveau un document révélé (confirmation). */
export async function hideHandout(ctx, e) {
  const ok = await ctx.confirm(t('mj.doc.hideQ', { title: e.title }), { title: t('mj.doc.hide'), ok: t('mj.doc.hide') });
  if (!ok) return false;
  await ctx.api.post(ctx.path(`/entries/${e.id}/visibility`), { visibility: 'gm' }, { queue: false });
  if (e.data?.assetId) await ctx.api.patch(ctx.path(`/assets/${e.data.assetId}`), { visibility: 'gm' }, { queue: false });
  refreshEntries(ctx);
  ctx.toast(t('mj.doc.hidden', { title: e.title }));
  return true;
}

// ------------------------------------------------------------ rencontres → combat partagé
async function loadMonsters(ctx) {
  const key = monstersKey();
  const cached = ctx.store.get(key);
  if (cached) return cached;
  return ctx.store.fetch(key, { loader: loadMergedMonsters });
}
/**
 * Lance une rencontre préparée : créatures cachées ou non, personnages ajoutés d'office (facultatif : sinon chaque
 * joueur rejoint avec son jet), puis combat partagé via startEncounter (équipe « soirée » : initiative tirée par
 * groupe, combat créé ou complété), et la rencontre passe « lancée ».
 */
export async function launchEncounter(ctx, e) {
  const byId = indexMonsters(await loadMonsters(ctx));
  const chars = (ctx.store.get(ctx.path('/characters'))?.items || (await ctx.api.get(ctx.path('/characters'))).items || []).filter((c) => c.status === 'active');
  const gms = gmIds(ctx);
  const pcs = chars.filter((c) => !gms.has(c.ownerId));
  const lines = e.data?.monsters || [];
  const n = combatants(lines, byId, () => 10).length;
  const body = `<p>${ctx.th('mj.enc.launchIntro', { n })}</p>
    <ul class="list small">${lines.map((l, i) => { const nm = l.name || byId.get(l.srd)?.n || '?'; return `<li><span><b>${esc(nm)}</b> × ${Number(l.count) || 0}</span><span class="muted">${ctx.th('mj.enc.hpAc', { hp: l.hp ?? byId.get(l.srd)?.hp ?? '?', ac: l.ac ?? byId.get(l.srd)?.ac ?? '?' })}</span><label class="check sm"><input type="checkbox" name="hl" value="${i}"${l.hidden ? ' checked' : ''} aria-label="${ctx.th('mj.enc.hideLineOf', { name: nm })}"><span>${ctx.th('mj.enc.hideLine')}</span></label></li>`; }).join('')}</ul>
    <label class="check"><input type="checkbox" name="hidden"><span>${ctx.th('mj.enc.hidden')}<small>${ctx.th('mj.enc.hiddenHint')}</small></span></label>
    <details class="mj-pcs"><summary>${ctx.th('mj.enc.pcs')}</summary>${pcs.length ? pcs.map((c) => `<label class="check"><input type="checkbox" name="pc" value="${esc(c.id)}"><span>${esc(c.name)}<small>${esc(c.ownerName || memberName(ctx, c.ownerId))}</small></span></label>`).join('') : `<p class="muted small">${ctx.th('mj.enc.noPcs')}</p>`}<p class="hint">${ctx.th('mj.enc.pcsHint')}</p></details>
    <div class="form-err" role="alert"></div>`;
  return new Promise((res) => {
    let done = false;
    const s = sheet({
      title: `${ctx.icon('mjSwords')} ${ctx.th('mj.enc.launchTitle', { name: e.title })}`, body,
      foot: `<button type="button" class="btn ghost" data-close>${ctx.th('ui.cancel')}</button><button type="button" class="btn primary" data-go autofocus>${ctx.icon('mjSwords')}<span>${ctx.th('mj.enc.launch')}</span></button>`,
      onClose: () => res(done),
    });
    const go = s.el.querySelector('[data-go]');
    // « toutes cachées » coche (ou décoche) chaque ligne ; une ligne seule peut être cachée
    const all = s.el.querySelector('input[name="hidden"]');
    const each = () => Array.from(s.el.querySelectorAll('input[name="hl"]'));
    all.onchange = () => { for (const x of each()) x.checked = all.checked; };
    for (const x of each()) x.onchange = () => { all.checked = each().every((y) => y.checked); };
    all.checked = lines.length > 0 && each().every((y) => y.checked);
    go.onclick = async () => {
      go.disabled = true;
      const hidden = all.checked;
      const hideLine = new Set(each().filter((x) => x.checked).map((x) => Number(x.value)));
      const ids = Array.from(s.el.querySelectorAll('input[name="pc"]:checked')).map((x) => x.value);
      try {
        const entry = { ...e, data: { ...e.data, monsters: lines.map((l, i) => ({ ...l, hidden: hidden || hideLine.has(i) })) } };
        const combat = await startEncounter(ctx, entry, { navigate: false });
        if (ids.length && combat?.id) {
          const have = new Set((combat.order || []).map((x) => x.characterId).filter(Boolean));
          const add = ids.filter((id) => !have.has(id)).map((id) => ({ kind: 'pc', characterId: id, name: chars.find((c) => c.id === id)?.name || '', init: null }));
          if (add.length) await ctx.api.post(ctx.path(`/combats/${combat.id}/ops`), { action: 'add', args: { combatants: add } }, { queue: false, label: 'combat' });
        }
        await patchData(ctx, e, (d) => { d.status = 'used'; d.launchedAt = new Date().toISOString(); d.combatId = combat?.id || null; return d; }).catch(() => {});
        ctx.store.invalidate(ctx.path('/combat'));
        done = true;
        s.close(true);
        if (hasView('combat')) ctx.go(ctx.href({ cid: ctx.cid, view: 'combat' }));
      } catch (err) {
        go.disabled = false;
        s.el.querySelector('.form-err').textContent = err.status === 409 ? t('mj.enc.combatActive') : err.message;
      }
    };
  });
}

// ------------------------------------------------------------ boîte « Au MJ » (état côté MJ : lu, classé)
export const boxState = (ctx) => ({ seen: {}, done: {}, ...(ctx.cprefs?.mjBox || {}) });
export function setBoxState(ctx, fn) {
  const cur = boxState(ctx);
  const next = fn({ seen: { ...cur.seen }, done: { ...cur.done } });
  // on oublie les entrées anciennes (au plus 300 mémorisées)
  for (const k of ['seen', 'done']) { const ks = Object.keys(next[k]); if (ks.length > 300) for (const x of ks.slice(0, ks.length - 300)) delete next[k][x]; }
  ctx.setCampaignPrefs({ mjBox: next });
}
export const qOpen = (ctx, e, st = boxState(ctx)) => !e.data?.resolved && !st.done[e.id];
export const qUnread = (ctx, e, st = boxState(ctx)) => qOpen(ctx, e, st) && (!st.seen[e.id] || st.seen[e.id] < e.updatedAt);
export const markSeen = (ctx, e) => setBoxState(ctx, (s) => { s.seen[e.id] = new Date().toISOString() > e.updatedAt ? new Date().toISOString() : e.updatedAt; return s; });
/** Dernière réponse d'un MJ dans les commentaires d'une question. */
export function lastGmAnswer(ctx, detail) {
  const gms = gmIds(ctx);
  const list = (detail?.comments || []).filter((c) => gms.has(c.authorId));
  return list[list.length - 1] || null;
}
export const Q_KINDS = ['question', 'secret', 'item'];

// ------------------------------------------------------------ liste de préparation (une seule entrée privée)
export const CHECK_TAG = 'prep-checklist';
export const checklistKey = (ctx) => ctx.path(`/entries?type=note&owner=me&tag=${CHECK_TAG}&limit=1&full=1`);
export async function checklistToggle(ctx, entry, itemId) {
  await patchData(ctx, entry, (d) => { d.items = (d.items || []).map((x) => (x.id === itemId ? { ...x, done: !x.done } : x)); return d; }, { label: 'note' });
}
export async function checklistAdd(ctx, entry, text) {
  const item = { id: Math.random().toString(36).slice(2, 10), text: String(text).slice(0, 300), done: false };
  if (!entry) {
    await ctx.api.post(ctx.path('/entries'), { type: 'note', title: t('mj.prep.checklist'), visibility: 'private', data: { tags: [CHECK_TAG], items: [item] } }, { label: 'note' });
    refreshEntries(ctx);
    return;
  }
  await patchData(ctx, entry, (d) => { d.items = [...(d.items || []), item]; return d; }, { label: 'note' });
}
export function checklistHtml(ctx, entry, { compact = false } = {}) {
  const items = entry?.data?.items || [];
  if (!items.length) return `<p class="muted small">${ctx.th('mj.prep.checkEmpty')}</p>`;
  return `<ul class="mj-check${compact ? ' compact' : ''}">${items.map((x) => `<li data-key="ck-${esc(x.id)}"><label class="check"><input type="checkbox" data-a="mj-check" data-id="${esc(x.id)}"${x.done ? ' checked' : ''}><span${x.done ? ' class="mj-done"' : ''}>${esc(x.text)}</span></label>${compact ? '' : `<button type="button" class="iconbtn sm" data-a="mj-check-del" data-id="${esc(x.id)}" aria-label="${ctx.th('mj.prep.checkDel', { text: x.text })}">${ctx.icon('x')}</button>`}</li>`).join('')}</ul>`;
}

// ------------------------------------------------------------ compendium SRD rapide
const KIND_KEYS = ['monstre', 'sort', 'objet', 'equipement', 'regle', 'glossaire', 'etat', 'action', 'classe', 'sousclasse', 'aptitude', 'don', 'espece', 'maitrise', 'propriete', 'poison', 'outil'];
export const srdKindLabel = (ctx, k) => ctx.t(KIND_KEYS.includes(k) ? `mj.srdKind.${k}` : 'mj.srdKind.other');
/** Fiche SRD dans une feuille (texte officiel du SRD français pour un MJ en français, sinon anglais ; nom selon la langue), avec l'attribution CC-BY-4.0. */
export async function srdSheet(ctx, kind, id) {
  const s = sheet({ title: `${ctx.icon('book')} …`, wide: true, body: '<span class="skel"></span><span class="skel"></span><span class="skel" style="width:60%"></span>', foot: `<button type="button" class="btn primary" data-close>${ctx.th('ui.close')}</button>` });
  try {
    const r = await ctx.api.get(srdApi(`/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`));
    const it = r.item || {};
    s.setTitle(`${ctx.icon('book')} ${ctx.srdTerm(it)}`);
    s.setBody(srdBody(ctx, kind, it));
  } catch (e) { s.setBody(`<p class="bad">${esc(e.message)}</p>`); }
  return s;
}
const pairs = (arr) => (Array.isArray(arr) ? arr : []).map((x) => (Array.isArray(x) ? { n: x[0], d: x[1] } : x)).filter((x) => x && (x.n || x.d));
export function srdBody(ctx, kind, it) {
  const kv = [];
  // 4.0 : textes officiels du SRD français (it.vf) pour un MJ en français ; nombres et structure : données anglaises
  const T = (k) => texte(ctx.lang, it, k);
  const LG = (k) => langue(ctx.lang, it, k);
  if (kind === 'monstre') {
    kv.push([ctx.t('mj.ac'), it.ac], [ctx.t('mj.hp'), `${it.hp ?? '?'}${it.hd ? ` (${it.hd})` : ''}`], [ctx.t('mj.cr'), `${crText(it.cr)} · ${ctx.fmtNum(it.xp || 0)} XP`]);
    if (it.spd) kv.push([ctx.t('mj.speed'), T('spd')]);
  }
  if (kind === 'sort') kv.push([ctx.t('mj.spell.level'), it.lvl === 0 ? ctx.t('mj.spell.cantrip') : it.lvl], [ctx.t('mj.spell.time'), T('ct')], [ctx.t('mj.spell.range'), T('rng')], [ctx.t('mj.spell.duration'), `${T('dur') || ''}${it.conc && !vfOf(ctx.lang, it) ? ' · C' : ''}`]);
  const abil = kind === 'monstre' && Array.isArray(it.ab) ? `<div class="mj-abil">${['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'].map((a, i) => `<div><span>${ctx.th('mj.ab.' + a.toLowerCase())}</span><b>${it.ab[i]}</b><small>${fmtMod(it.ab[i])}</small></div>`).join('')}</div>` : '';
  const blocks = [];
  if (T('d')) blocks.push(`<div class="prose" lang="${LG('d')}">${ctx.md(T('d'))}</div>`);
  // champs des données (ac_, re, la) et anciens noms (act, rea, leg) du contenu maison
  for (const [k, old, label] of [['tr', 'tr', 'mj.srd.traits'], ['ac_', 'act', 'mj.srd.actions'], ['ba', 'ba', 'mj.srd.bonus'], ['re', 'rea', 'mj.srd.reactions'], ['la', 'leg', 'mj.srd.legendary']]) {
    const list = pairs(T(k) || it[old]);
    if (list.length) blocks.push(`<h3>${ctx.th(label)}</h3><div class="prose small" lang="${LG(k)}">${list.map((x) => `<p>${x.n ? `<b>${esc(x.n)}.</b> ` : ''}${esc(String(x.d ?? '').replace(/\*\*/g, ''))}</p>`).join('')}</div>`);
  }
  if (T('hl')) blocks.push(`<p class="small" lang="${LG('hl')}"><b>${ctx.th('mj.spell.higher')}</b> ${esc(String(T('hl')).replace(/\*\*/g, ''))}</p>`);
  return `${kv.length ? `<div class="kv mj-kv">${kv.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v ?? '—')}</b></div>`).join('')}</div>` : ''}${abil}${blocks.join('')}<p class="xsmall muted mj-attrib">${srdAttribHtml(ctx)}</p>`;
}
const fmtMod = (s) => { const m = Math.floor(((Number(s) || 10) - 10) / 2); return (m >= 0 ? '+' : '−') + Math.abs(m); };
export const crText = (cr) => (cr === 0.125 ? '1/8' : cr === 0.25 ? '1/4' : cr === 0.5 ? '1/2' : String(cr ?? '?'));
/** Résultats de recherche SRD (liste de boutons). */
export function srdResults(ctx, items) {
  return `<ul class="list mj-srd-list">${items.map((r) => `<li data-key="srd-${esc(r.kind)}-${esc(r.id)}"><button type="button" class="mj-linkbtn" data-a="mj-srd-open" data-kind="${esc(r.kind)}" data-id="${esc(r.id)}"${peekAttr(r.kind, r.id)}><span class="t">${ctx.term(r.en, r.fr)}</span><span class="s">${esc(srdKindLabel(ctx, r.kind))}</span></button></li>`).join('')}</ul>`;
}
export const langNow = () => getLang();
export const cloneData = clone;

/* Vue « Mon espace » (id moi) : accueil de l'espace privé du joueur. Personnage actif (sélecteur, création),
   barre de commande, accès rapides (fiche, sac, carnet, collections, quêtes perso, rappels), dernières notes et
   rappels à venir. « La fiche papier reste reine » : chacun choisit son niveau, de « seulement mes notes » à
   « fiche complète suivie en direct ». */
import { derive, moneyStr } from '../../../shared/rules/index.js';
import { myChars, espNav, commandBar, skel, visChip, quickNote, flavor, remember, offersHtml, writable } from './_espace.js';
import { stockRowHtml, classLine } from './_fiche-rendus.js';
import { newCharacterWizard } from './_fiche-parcours.js'; // 4.0 (poids-2) : chargé au geste
import { portraitHtml } from './fiche.js';
import { dueState, trackingMode } from './_espace-logic.js';
import { mdEntry } from './_shared.js';
import { userPrefs } from '../core/prefs.js';

const notesKey = (ctx) => ctx.path('/entries?type=note&owner=me&withChildren=1&full=1&limit=5');
const goalsKey = (ctx) => ctx.path('/entries?type=quest,reminder,counter&owner=me&limit=200');
const colsKey = (ctx) => ctx.path('/entries?type=collection&owner=me&limit=100');

function charCard(ctx, list) {
  const { th, esc, icon } = ctx;
  const c = ctx.character && list.find((x) => x.id === ctx.character.id);
  const actives = list.filter((x) => x.status === 'active');
  if (!list.length) {
    return `<section class="card esp-levels" data-key="levels" aria-labelledby="lv-h"><div class="card-h"><h2 id="lv-h">${icon('paper')}${th('espace.moi.levelsTitle')}</h2></div>
      <p class="muted">${th('espace.moi.levelsIntro')}</p>
      <div class="esp-levelgrid">
        <a class="esp-level" href="${esc(ctx.href({ cid: ctx.cid, view: 'carnet' }))}">${icon('feather')}<b>${th('espace.moi.lvNotes')}</b><small>${th('espace.moi.lvNotesHint')}</small></a>
        <button type="button" class="esp-level" data-a="moi-new" data-mode="light">${icon('heart')}<b>${th('espace.mode.light')}</b><small>${th('espace.wiz.lightHint')}</small></button>
        <button type="button" class="esp-level" data-a="moi-new" data-mode="full">${icon('shield')}<b>${th('espace.mode.full')}</b><small>${th('espace.wiz.fullHint')}</small></button>
      </div></section>`;
  }
  const pick = actives.length > 1 || (c && c.status !== 'active') || !c ? `<label class="esp-pick"><span class="sr">${th('espace.char.pick')}</span><select data-a="esp-set-active" aria-label="${th('espace.char.pick')}"><option value=""${c ? '' : ' selected'}>${th('espace.char.pickPh')}</option>${actives.map((x) => `<option value="${esc(x.id)}"${c?.id === x.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>` : '';
  if (!c) {
    return `<section class="card" data-key="char" aria-labelledby="ch-h"><div class="card-h"><h2 id="ch-h">${icon('user')}${th('espace.char.activeTitle')}</h2></div><p class="muted">${th('espace.char.noneActive')}</p>${pick}
      <div class="row"><button type="button" class="btn ghost" data-a="esp-new-char">${icon('plus')}<span>${th('espace.char.new')}</span></button></div></section>`;
  }
  const d = derive(c.sheet);
  const hp = d.hp;
  const pct = hp.max ? Math.round((100 * hp.current) / hp.max) : 0;
  const light = trackingMode(c.sheet) === 'light';
  return `<section class="card esp-charcard" data-key="char" aria-labelledby="ch-h">
    <div class="perso-h" data-vt="c-${esc(c.id)}">${portraitHtml(ctx, c)}<div class="grow"><h2 id="ch-h">${esc(c.name)}</h2><div class="small muted">${esc([classLine(d), d.species ? ctx.termText(d.species.en, d.species.fr) : ''].filter(Boolean).join(' · ') || ctx.t('espace.mode.light'))}</div></div>
      <a class="btn sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'fiche', id: c.id }))}">${icon('shield')}<span>${th('espace.moi.openSheet')}</span></a></div>
    <div class="hp"><div><span class="hp-n">${hp.current}</span> <span class="hp-m">/ ${hp.max} ${th('w.perso.hp')}${hp.temp ? ` · +${hp.temp} ${th('w.perso.temp')}` : ''} · ${th('w.perso.ac')} ${d.ac}</span></div>
      <div class="row nowrap"><button type="button" class="btn chipbtn" data-a="esp-hp" data-k="damage" data-id="${esc(c.id)}">${icon('minus')}<span>${th('w.perso.damage')}</span></button><button type="button" class="btn primary" data-a="esp-hp" data-k="heal" data-id="${esc(c.id)}">${icon('plus')}<span>${th('w.perso.heal')}</span></button></div></div>
    <div class="bar ${pct <= 25 ? 'bad' : pct <= 50 ? 'warn' : ''}" role="meter" aria-label="${th('w.perso.hp')}" aria-valuemin="0" aria-valuemax="${hp.max}" aria-valuenow="${hp.current}"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i></div>
    ${stocksHtml(ctx, c, d)}
    <div class="row between">${pick || `<span class="small muted">${light ? th('espace.mode.light') : th('espace.mode.full')}</span>`}
      <span class="row nowrap">${c.sheet.paperPhoto ? `<button type="button" class="btn ghost sm" data-a="esp-paper" data-id="${esc(c.id)}">${icon('paper')}<span>${th('espace.paper.short')}</span></button>` : ''}<button type="button" class="btn ghost sm" data-a="esp-new-char">${icon('plus')}<span>${th('espace.char.new')}</span></button></span></div>
  </section>`;
}

/** Réserves (R8 : pain, rations…) en jauges compactes sur la carte « Mon personnage ». */
function stocksHtml(ctx, c, d) {
  const st = (d.resources || []).filter((r) => r.kind === 'stock');
  return st.length ? `<div class="g1-stocks" data-key="stocks">${st.map((r) => stockRowHtml(ctx, c, r, { compact: true })).join('')}</div>` : '';
}

function tiles(ctx, list) {
  const { th, esc, icon } = ctx;
  const c = ctx.character && list.find((x) => x.id === ctx.character.id);
  const g = ctx.use(goalsKey(ctx));
  const cols = ctx.use(colsKey(ctx));
  const items = g.data?.items || [];
  const quests = items.filter((e) => e.type === 'quest' && !['done', 'abandoned'].includes(e.data?.status)).length;
  const rems = items.filter((e) => e.type === 'reminder' && !e.data?.done).length;
  const inv = c?.sheet ? (c.sheet.inventory || []).length : null;
  const tile = (view, ic, label, sub, extra = '') => `<a class="esp-tile" data-key="t-${view}${extra}" href="${esc(ctx.href({ cid: ctx.cid, view, ...(extra ? { params: { tab: extra } } : {}) }))}">${icon(ic)}<b>${th(label)}</b><small>${esc(sub)}</small></a>`;
  return `<nav class="esp-tiles" aria-label="${th('espace.moi.quick')}" data-key="tiles">
    ${tile('fiche', 'shield', 'espace.nav.fiche', c ? c.name : ctx.t('espace.moi.noChar'))}
    ${tile('sac', 'bag', 'espace.nav.sac', c?.sheet ? `${ctx.t('espace.moi.items', { n: inv })} · ${moneyStr(c.sheet.money, ctx.lang)}` : ctx.t('espace.moi.noChar'))}
    ${tile('carnet', 'feather', 'espace.nav.carnet', flavor(ctx, 'notes', 'espace.moi.notesSub'))}
    ${tile('collections', 'boot', 'espace.nav.collections', cols.data ? ctx.t('espace.moi.cols', { n: (cols.data.items || []).length }) : '…')}
    ${tile('objectifs', 'quest', 'espace.nav.objectifs', g.data ? ctx.t('espace.moi.quests', { n: quests }) : '…')}
    ${tile('objectifs', 'bell', 'espace.goal.reminders', g.data ? ctx.t('espace.moi.rems', { n: rems }) : '…', 'rappels')}
    ${/* 3.1 (JO7, VP40, JO6) : mon tableau de bord, la page du mode débutant (s'il est actif), la carte de héros */ ''}${tile('tableau', 'dice', 'hp.tb.title', ctx.t('hp.tb.tile'))}
    ${userPrefs().beginner ? tile('debutant', 'question', 'hp.db.title', ctx.t('hp.db.tile')) : ''}
    ${c ? `<a class="esp-tile" data-key="t-heros" href="${esc(ctx.href({ cid: ctx.cid, view: 'heros', id: c.id }))}">${icon('star')}<b>${th('hp.card.title')}</b><small>${esc(c.name)}</small></a>` : ''}
  </nav>`;
}

function lastNotes(ctx) {
  const { th, esc, icon } = ctx;
  const q = ctx.use(notesKey(ctx));
  const items = (q.data?.items || []).map(remember);
  const list = q.loading ? skel(3) : q.error ? `<p class="wd-err">${esc(q.error.message)}</p>` : items.length
    ? `<ul class="esp-notes compact">${items.map((e) => `<li class="esp-note${e.visibility === 'private' ? ' priv' : ''}" data-key="n-${esc(e.id)}"><div class="prose">${mdEntry(ctx, e, e.body || e.title)}</div><div class="row between"><small class="muted">${esc(ctx.fmtRel(e.updatedAt))}</small>${visChip(ctx, e)}</div></li>`).join('')}</ul>`
    : `<p class="muted small">${th('w.notes.none')}</p>`;
  return `<section class="card" data-key="notes" aria-labelledby="mn-h"><div class="card-h"><h2 id="mn-h">${icon('feather')}${esc(flavor(ctx, 'notes', 'espace.moi.lastNotes'))}</h2><a class="btn ghost sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'carnet' }))}">${th('espace.moi.allNotes')}${icon('chev')}</a></div>
    ${!writable(ctx) ? '' : `<form class="esp-qadd" data-form="moi-note" data-key="mn-form"><label class="sr" for="moi-note">${th('w.notes.new')}</label><input id="moi-note" name="body" type="text" maxlength="4000" placeholder="${th('espace.note.quickPh')}" autocomplete="off" data-keep="1" enterkeyhint="send"><button type="submit" class="btn primary sm">${icon('plus')}<span>${th('w.notes.add')}</span></button></form>`}
    ${list}</section>`;
}

function reminders(ctx) {
  const { th, esc, icon } = ctx;
  const g = ctx.use(goalsKey(ctx));
  const rems = (g.data?.items || []).filter((e) => e.type === 'reminder' && !e.data?.done).sort((a, b) => String(a.data?.due || '9').localeCompare(String(b.data?.due || '9'))).slice(0, 4);
  if (!rems.length) return '';
  return `<section class="card" data-key="rems" aria-labelledby="mr-h"><div class="card-h"><h2 id="mr-h">${icon('bell')}${th('espace.goal.reminders')}</h2></div>
    <ul class="list">${rems.map((e) => { const s = dueState(e.data); return `<li data-key="r-${esc(e.id)}"><span><span class="t">${esc(e.title)}</span>${e.data?.due ? `<br><span class="s ${s === 'late' ? 'bad' : ''}">${esc(ctx.fmtDate(e.data.due, e.data.due.length > 10 ? 'datetime' : 'medium'))}</span>` : ''}</span><span class="pill ${s === 'late' ? 'bad' : s === 'today' ? 'warn' : 'line'}">${th('espace.due.' + s)}</span></li>`; }).join('')}</ul></section>`;
}

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'moi', scope: 'campaign', title: 'espace.nav.moi', navTitle: 'espace.nav.moi', icon: 'user', nav: true, order: 10, roles: ['gm', 'player'] };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc } = ctx;
    const { q, list } = myChars(ctx);
    const greet = flavor(ctx, 'greeting', 'espace.moi.greeting');
    const head = `<header class="view-h" data-key="head"><div><h1>${th('espace.nav.moi')}</h1><p class="greet">${esc(greet)}</p></div></header>`;
    if (ctx.role === 'guest') return `${head}<section class="card empty" data-key="guest"><p>${th('espace.moi.guest')}</p></section>`;
    const char = q.loading ? `<div class="card">${skel(3)}</div>` : q.error ? `<div class="card"><p class="bad">${esc(q.error.message)}</p></div>` : charCard(ctx, list);
    const active = ctx.character && list.find((x) => x.id === ctx.character.id);
    return `${head}${espNav(ctx, 'moi')}${commandBar(ctx, { id: 'moi' })}<div class="esp-moi">${char}${active ? offersHtml(ctx, active, { key: 'moi-offers' }) : ''}${tiles(ctx, list)}${lastNotes(ctx)}${reminders(ctx)}</div>`;
  },
  actions: {
    'moi-new': (el, ctx) => newCharacterWizard(ctx, { mode: el.dataset.mode }),
  },
  forms: {
    'moi-note': async (form, ctx, v) => {
      const input = form.querySelector('input[name="body"]');
      const res = await quickNote(ctx, v.body);
      if (res && input) { input.value = ''; input.focus(); }
    },
  },
};

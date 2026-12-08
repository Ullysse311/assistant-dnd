/* Frise de la fiche (3.1, JO5) et bilan d'un combat par combattant (BK4), chargés à la demande.
   - openFrise(ctx, c) : les grands moments de la fiche (jalons ; « Tous les gestes » au choix), groupés par jour ;
     un moment s'ouvre : voir la fiche d'alors (lecture seule), la comparer à aujourd'hui, y revenir (joueur seulement,
     un seul geste annulable, aperçu des changements d'abord). Le MJ voit ce que le joueur lui montre (serveur).
   - remplirBilanCombat(el, ctx, combatId) : tableau par combattant (infligés, reçus, soins) lu dans le journal du combat.
   Logique pure dans _fiche-frise-logic.js ; toutes les lectures et écritures passent par le serveur (droits vérifiés là). */
import { icon } from '../core/icons.js';
import { t, th, termText, fmtDate, has, getLang } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { api } from '../core/api.js';
import { sheet as openSheet, toast, closeAllSheets } from '../core/dom.js';
import { derive, ABILITIES } from '../../../shared/rules/index.js';
import { getClass } from '../../../shared/rules/classes.js';
import { store } from '../core/store.js';
import { patchChar, charsKey } from './_espace.js';
import * as L from './_fiche-frise-logic.js';

const nom = (en, fr) => termText(en, fr);
const classe = (id) => { const c = getClass(id); return c ? termText(c.en, c.fr) : String(id); };
const sous = (id, sub) => { const s = getClass(id)?.subclasses?.[sub]; return s ? termText(s.en, s.fr) : String(sub); };
const carac = (id) => { const a = ABILITIES.find((x) => x.id === id); return a ? termText(a.en, a.fr) : id; };
const ICONES = { created: 'feather', level: 'star', levelUp: 'star', advance: 'star', revert: 'undo', undo: 'undo', redo: 'redo', unknown_given: 'gift', identified: 'eye', gm: 'castle', status: 'heart', meta: 'brush', backfill: 'clock', edit: 'edit' };
/** Icône d'un moment : un nouveau niveau ou un objet ressortent même pour un geste ordinaire. */
function iconeDe(it) {
  if (it.faits?.niv) return 'star';
  if (ICONES[it.kind] && it.kind !== 'edit' && it.kind !== 'backfill') return ICONES[it.kind];
  if (it.faits?.obj) return 'bag';
  if (it.faits?.sorts) return 'spark';
  if (it.faits?.pvMax) return 'heart';
  return ICONES[it.kind] || 'clock';
}
const pills = (list) => (list.length ? `<ul class="jf-facts">${list.map((p) => `<li class="pill${p.ton === 'ok' ? ' ok' : p.ton === 'bad' ? ' bad' : p.ton === 'secret' ? ' line' : ''}">${esc(p.txt)}</li>`).join('')}</ul>` : '');

/**
 * Frise d'un personnage, dans une feuille. `c` : le personnage tel que la liste le montre (id, name, version).
 * @param {any} ctx @param {any} c
 */
export async function openFrise(ctx, c) {
  const st = { tout: false, items: [], data: null, ouvert: null, vue: 'liste', moment: null, err: '' };
  const s = openSheet({ title: `${icon('hourglass')} ${th('jf.frise.title', { name: c.name })}`, wide: true, cls: 'jf-frise', body: '<span class="skel"></span><span class="skel"></span><span class="skel"></span>' });
  const charger = async (avant = null) => {
    const r = await api.get(L.friseKey(ctx.path, c.id, { tout: st.tout, avant }));
    st.data = r;
    st.items = avant ? L.fusionner(st.items, r.items || []) : r.items || [];
  };
  const peut = () => !!st.data?.peutRevenir;
  const statut = () => st.data?.access === 'status';
  // un objet inconnu reçu et toujours pas identifié : « Identifier » depuis son moment (action globale jf-identify)
  const encoreInconnu = (id) => ((store.get(charsKey(ctx))?.items || []).find((x) => x.id === c.id)?.sheet?.inventory || c.sheet?.inventory || [])
    .some((x) => x.id === id && x.unidentified === true);

  const momentHtml = (it) => {
    const ouvert = st.ouvert === it.id;
    const titre = L.titreMoment(it, t, has);
    const p = L.pastilles(it.faits, t, { nom, titre, creation: it.kind === 'created' });
    return `<li class="jf-it k-${esc(it.kind || 'edit')}${it.annule ? ' is-undone' : ''}${it.jalon ? ' is-jalon' : ''}" data-key="ev-${esc(it.id)}">
      <span class="jf-dot" aria-hidden="true">${icon(iconeDe(it))}</span>
      <div class="jf-body">
        ${statut() ? `<p class="jf-t">${esc(titre)}</p>` : `<button type="button" class="jf-pick" data-jf="pick" data-id="${esc(it.id)}" aria-expanded="${ouvert}"><span class="jf-t">${esc(titre)}</span>${it.annule ? ` <span class="pill line">${th('jf.frise.undoneTag')}</span>` : ''}${it.compacte ? ` <span class="pill line">${th('jf.frise.compactedTag')}</span>` : ''}</button>`}
        ${it.d ? `<p class="jf-s">${esc(it.d)}</p>` : ''}
        ${pills(p)}
        ${peut() ? (it.faits?.obj?.plus || []).filter((x) => x.inconnu && encoreInconnu(x.id)).map((x) => `<p class="jf-acts"><button type="button" class="btn sm" data-a="jf-identify" data-char="${esc(c.id)}" data-item="${esc(x.id)}">${icon('search')}<span>${th('jf.i.ok')}</span></button></p>`).join('') : ''}
        <p class="jf-when"><time datetime="${esc(it.at)}" title="${esc(fmtDate(it.at, 'datetime'))}">${esc(fmtDate(it.at, 'time'))}</time>${it.byName ? ` · ${th('jf.frise.by', { name: it.byName })}` : ''}</p>
        ${ouvert ? `<div class="row wrap jf-acts">
          <button type="button" class="btn sm" data-jf="see" data-id="${esc(it.id)}">${icon('eye')}<span>${th('jf.frise.see')}</span></button>
          <button type="button" class="btn sm ghost" data-jf="cmp" data-id="${esc(it.id)}">${icon('sliders')}<span>${th('jf.frise.compare')}</span></button>
          ${peut() && !it.compacte ? `<button type="button" class="btn sm ghost" data-jf="revert" data-id="${esc(it.id)}">${icon('undo')}<span>${th('jf.frise.revert')}</span></button>` : ''}</div>` : ''}
      </div></li>`;
  };
  const listeHtml = () => {
    const d = st.data || {};
    const intro = statut() ? 'jf.frise.introStatus' : peut() ? 'jf.frise.intro' : 'jf.frise.introGm';
    const jours = L.parJour(st.items);
    return `<p class="hint">${th(intro)}</p>
      <div class="row between wrap jf-tools">${d.depuis ? `<span class="small muted">${th('jf.frise.since', { date: fmtDate(d.depuis, 'medium'), n: d.total || 0 })}</span>` : '<span></span>'}
        ${statut() ? '' : `<span class="seg" role="radiogroup" aria-label="${th('jf.frise.show')}">${[['0', t('jf.frise.milestones')], ['1', t('jf.frise.all')]].map(([v, l]) => `<label><input type="radio" name="jf-tout" value="${v}"${(st.tout ? '1' : '0') === v ? ' checked' : ''}><span>${esc(l)}</span></label>`).join('')}</span>`}</div>
      ${st.err ? `<p class="bad" role="alert">${esc(st.err)}</p>` : ''}
      ${jours.length ? `<ol class="jf-line">${jours.map((j) => `<li class="jf-day" data-key="j-${esc(j.jour)}"><h3 class="jf-dayh">${esc(fmtDate(j.items[0].at, 'long'))}</h3><ol class="jf-items">${j.items.map(momentHtml).join('')}</ol></li>`).join('')}</ol>`
        : `<div class="empty"><p>${th('jf.frise.empty')}</p></div>`}
      ${d.suite ? `<p class="jf-more"><button type="button" class="btn ghost" data-jf="more">${icon('chevron-down')}<span>${th('jf.frise.more')}</span></button></p>` : ''}`;
  };
  const enTete = (titre, sousTitre = '') => `<p><button type="button" class="btn ghost sm" data-jf="back">${icon('hourglass')}<span>${th('jf.frise.back')}</span></button></p>
    <h3 class="jf-h">${titre}</h3>${sousTitre}`;
  const actionsMoment = (id, sauf) => `<div class="row wrap jf-acts">${sauf !== 'see' ? `<button type="button" class="btn sm" data-jf="see" data-id="${esc(id)}">${icon('eye')}<span>${th('jf.frise.see')}</span></button>` : ''}
    ${sauf !== 'cmp' ? `<button type="button" class="btn sm ghost" data-jf="cmp" data-id="${esc(id)}">${icon('sliders')}<span>${th('jf.frise.compare')}</span></button>` : ''}
    ${peut() && !st.items.find((x) => String(x.id) === String(id))?.compacte ? `<button type="button" class="btn sm ghost" data-jf="revert" data-id="${esc(id)}">${icon('undo')}<span>${th('jf.frise.revert')}</span></button>` : ''}</div>`;
  const ficheHtml = (m) => {
    let d = null;
    try { d = derive(m.sheet); } catch { d = null; }
    const r = L.resumeFiche(m.sheet, d);
    const lignes = (list) => (list.length ? `<ul class="list jf-names">${list.map((x) => `<li>${x.inconnu ? `<span class="t">${th('jf.f.inconnu')}</span>` : `<span class="t">${esc(x.en ? nom(x.en, x.n) : x.n)}</span>`}${x.qty > 1 ? ` <span class="muted num">×${esc(x.qty)}</span>` : ''}</li>`).join('')}</ul>` : `<p class="muted small">${th('jf.v.none')}</p>`);
    return `${enTete(th('jf.frise.at', { date: fmtDate(m.at, 'datetime') }), `<p class="hint">${th(m.approx ? 'jf.frise.approx' : 'jf.frise.readonly')}</p>`)}
      <div class="kv jf-kv"><div><span>${th('jf.v.level')}</span><b class="num">${esc(r.niveau)}</b></div>
        <div><span>${th('jf.v.hp')}</span><b class="num">${esc(r.pv.current)}/${esc(r.pv.max)}${r.pv.temp ? ` +${esc(r.pv.temp)}` : ''}</b></div>
        ${r.ca != null ? `<div><span>${th('jf.v.ac')}</span><b class="num">${esc(r.ca)}</b></div>` : ''}
        <div><span>${th('jf.v.money')}</span><b class="num">${esc(L.argentTexte(r.argent, getLang()))}</b></div></div>
      <h4 class="jf-h4">${icon('bag')} ${th('jf.v.items')}</h4>${lignes(r.objets)}
      <h4 class="jf-h4">${icon('spark')} ${th('jf.v.spells')}</h4>${lignes(r.sorts)}
      ${actionsMoment(st.moment, 'see')}`;
  };
  const changesHtml = (changes) => {
    const mots = L.changementsEnMots(changes, t, { nom, classe, sous, carac, lang: getLang() });
    return mots.length ? `<ul class="list jf-changes">${mots.map((m) => `<li class="jf-ch${m.ton ? ` is-${esc(m.ton)}` : ''}"><span class="t">${esc(m.txt)}</span></li>`).join('')}</ul>` : `<p class="muted">${th('jf.frise.same')}</p>`;
  };
  const cmpHtml = (r) => `${enTete(th('jf.frise.cmpTitle', { de: fmtDate(r.de?.at, 'datetime') }), r.de?.approx ? `<p class="hint">${th('jf.frise.approx')}</p>` : '')}${changesHtml(r.changes || [])}${actionsMoment(st.moment, 'cmp')}`;
  const revertHtml = (r) => `${enTete(th('jf.frise.revertTitle', { date: fmtDate(r.a?.at, 'datetime') }))}
    <p>${th('jf.frise.revertIntro')}</p>${changesHtml(r.changes || [])}<p class="hint">${th('jf.frise.revertHint')}</p>
    <div class="row wrap jf-acts"><button type="button" class="btn ghost" data-jf="back">${th('ui.cancel')}</button><button type="button" class="btn primary" data-jf="revert-ok" data-id="${esc(st.moment)}">${icon('undo')}<span>${th('jf.frise.revertOk')}</span></button></div>`;

  const dessiner = (html) => s.setBody(html ?? listeHtml());
  const montrer = async (vue, id) => {
    st.moment = id; st.vue = vue; st.err = '';
    s.setBody('<span class="skel"></span><span class="skel"></span>');
    try {
      if (vue === 'see') dessiner(ficheHtml(await api.get(ctx.path(`/characters/${c.id}/timeline/state?event=${encodeURIComponent(id)}`))));
      else if (vue === 'cmp') dessiner(cmpHtml(await api.get(ctx.path(`/characters/${c.id}/timeline/compare?de=${encodeURIComponent(id)}&a=now`))));
      else if (vue === 'revert') dessiner(revertHtml(await api.get(ctx.path(`/characters/${c.id}/timeline/compare?de=now&a=${encodeURIComponent(id)}`))));
      s.body.querySelector('.jf-h')?.setAttribute('tabindex', '-1');
      s.body.querySelector('.jf-h')?.focus({ preventScroll: true });
    } catch (e) { st.vue = 'liste'; st.err = e.message; dessiner(); }
  };
  const revenir = async (id, btn) => {
    btn.disabled = true;
    try {
      const r = await api.post(ctx.path(`/characters/${c.id}/revert`), { event: Number(id), ...(c.version != null ? { ifVersion: c.version } : {}) }, { queue: false });
      if (r?.character) patchChar(ctx, c.id, r.character, true);
      // toutes les feuilles se ferment (l'historique ouvert dessous est périmé) : « Annuler » du message reste à portée
      closeAllSheets();
      toast(t('jf.frise.reverted', { date: fmtDate(r?.at, 'datetime') }), {
        type: 'ok',
        action: {
          label: t('jf.frise.undo'),
          run: async () => {
            try {
              const u = await api.post(ctx.path(`/characters/${c.id}/undo`), {}, { queue: false });
              if (u?.character) patchChar(ctx, c.id, u.character, true);
              toast(t('jf.frise.revertUndone'), { type: 'ok' });
            } catch (e) { toast(e.message, { type: 'error' }); }
          },
        },
      });
    } catch (e) {
      btn.disabled = false;
      st.err = e.code === 'journal_compacted' ? t('jf.frise.tooOld') : e.message;
      st.vue = 'liste'; dessiner();
    }
  };
  s.el.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-jf]');
    if (!b || !s.el.contains(b)) return;
    const id = b.dataset.id;
    switch (b.dataset.jf) {
      case 'pick': st.ouvert = String(st.ouvert) === String(id) ? null : Number(id); dessiner(); break;
      case 'see': case 'cmp': case 'revert': await montrer(b.dataset.jf, id); break;
      case 'revert-ok': await revenir(id, b); break;
      case 'back': st.vue = 'liste'; dessiner(); s.body.querySelector(`[data-jf="pick"][data-id="${CSS.escape(String(st.moment))}"]`)?.focus({ preventScroll: false }); break;
      case 'more':
        b.disabled = true;
        try { await charger(st.data?.suite); dessiner(); } catch (e) { b.disabled = false; toast(e.message, { type: 'error' }); }
        break;
      default: break;
    }
  });
  s.el.addEventListener('change', async (ev) => {
    if (ev.target.name !== 'jf-tout') return;
    st.tout = ev.target.value === '1'; st.ouvert = null;
    try { await charger(); dessiner(); } catch (e) { toast(e.message, { type: 'error' }); }
  });
  try { await charger(); dessiner(); } catch (e) { s.setBody(`<p class="bad">${esc(e.message)}</p>`); }
  return s;
}

/**
 * Bilan par combattant d'un combat (journal du combat, droits du lecteur) dans l'élément `el` (vide au départ).
 * @param {HTMLElement} el @param {any} ctx @param {string} combatId
 */
export async function remplirBilanCombat(el, ctx, combatId) {
  if (!el || !combatId) return;
  el.innerHTML = `<p class="muted small">${th('jf.b.loading')}</p>`;
  try {
    const r = L.lignesBilan(await api.get(ctx.path(`/combats/${encodeURIComponent(combatId)}/report`)));
    if (!r.lignes.length) { el.innerHTML = `<h3 class="so-h3">${icon('sword')}${th('jf.b.title')}</h3><p class="muted">${th('jf.b.empty')}</p>`; return; }
    el.innerHTML = `<h3 class="so-h3">${icon('sword')}${th('jf.b.title')}</h3>
      <div class="jf-tblwrap"><table class="jf-bilan"><thead><tr><th scope="col">${th('jf.b.who')}</th><th scope="col" class="num">${th('jf.b.dealt')}</th><th scope="col" class="num">${th('jf.b.taken')}</th><th scope="col" class="num">${th('jf.b.healed')}</th></tr></thead>
      <tbody>${r.lignes.map((x) => `<tr${x.characterId ? ' class="is-pc"' : ''}><th scope="row">${esc(x.nom)}</th><td class="num">${esc(x.infliges)}</td><td class="num">${esc(x.recus)}</td><td class="num">${esc(x.soins)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><th scope="row">${th('jf.b.total')}</th><td class="num">${esc(r.total.infliges)}</td><td class="num">${esc(r.total.recus)}</td><td class="num">${esc(r.total.soins)}</td></tr></tfoot></table></div>
      <p class="hint">${th('jf.b.hint')}</p>`;
  } catch (e) { el.innerHTML = `<p class="bad small">${esc(e.message)}</p>`; }
}

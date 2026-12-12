/* Objets non identifiés (3.1, JO11), chargés à la demande.
   - MJ : openInconnus(ctx, c) liste les objets inconnus d'un personnage (vrais noms : le MJ seul les lit, serveur),
     donne un objet (vrai objet caché, ce qui se voit, effets inactifs ou actifs mais cachés, moyens laissés au joueur),
     le révèle, active ou coupe ses effets, le reprend.
   - Joueur : identifierFlow(ctx, c, item) : identifier un objet inconnu de son sac par un moyen que le MJ a laissé
     (étudié pendant un repos court, sort Identify). Le vrai objet n'arrive dans la fiche qu'après l'identification.
   Le serveur décide de tout (services/objets-inconnus.js) ; l'interface ne fait que proposer. */
import { icon } from '../core/icons.js';
import { t, th, termText, fmtRel } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { sheet as openSheet, toast, confirm } from '../core/dom.js';
import { ITEM_CATEGORIES } from '../../../shared/i18n-terms.js';
import { WEAPONS, ARMOR_RULES } from '../../../shared/rules/index.js';
import { RARITIES, bonusTargets, srdItemArgs } from './_g1-logic.js';
import { srdMatch, srdDatalist, targetText } from './_fiche-rendus.js';
import { charsKey } from './_espace.js';
import * as L from './_fiche-frise-logic.js';

const LANG = () => (document.documentElement.lang === 'en' ? 'en' : 'fr');
// objet inconnu donné, réglé, identifié ou repris (avis au joueur du personnage et aux MJ ; la fiche suit par « character ») :
// les listes de ce module sont relues. Écouté ici, à la demande, pour laisser le socle intact (QA9).
api.events.on((evt) => { if (evt?.kind === 'unknown' && evt.cid) store.invalidate(`/api/campaigns/${evt.cid}/unknown-items`); });
const listeKey = (ctx, id) => ctx.path(`/unknown-items?characterId=${encodeURIComponent(id)}`);
const REPOS = () => termText('Short Rest', 'Repos court');
const SORT = () => termText('Identify', 'Identification');
const nomDe = (x) => (x?.nameEn && x.nameEn !== x.name ? termText(x.nameEn, x.name) : String(x?.name || x?.nameEn || ''));
const opt = (v, l, cur) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(l)}</option>`;
const catOptions = (cur) => ITEM_CATEGORIES.map((c) => opt(c.id, termText(c.en, c.fr), cur)).join('');
const CIBLES = () => bonusTargets().flatMap((g) => g.items.map(([id]) => id));

// ------------------------------------------------------------ MJ : objets inconnus d'un personnage
/** Ligne de la liste du MJ (vrai nom, état, apparence, gestes). */
function ligneHtml(u) {
  const etat = L.etatInconnu(u);
  const quoi = [u.look?.desc, u.item?.rarity ? t('g1.rarity.' + u.item.rarity) : '', etat === 'revealed' && u.revealedHow ? t('jf.u.how.' + u.revealedHow) : '', fmtRel(etat === 'revealed' ? u.revealedAt : u.givenAt)].filter(Boolean);
  const nom = nomDe(u);
  return `<li class="jf-urow is-${etat}" data-key="u-${esc(u.id)}"><span class="grow"><span class="t">${esc(nom)}</span>
      <span class="pill${etat === 'revealed' ? ' ok' : etat === 'gone' ? ' line' : ' brand'}">${th('jf.u.state.' + etat)}</span>${etat === 'hidden' && u.effects === 'hidden' ? ` <span class="pill line">${th('jf.u.effectsOn')}</span>` : ''}
      ${quoi.length ? `<br><span class="s">${esc(quoi.join(' · '))}</span>` : ''}</span>
    ${etat === 'hidden' ? `<span class="row wrap jf-uacts"><button type="button" class="btn sm" data-ju="reveal" data-id="${esc(u.id)}">${icon('eye')}<span>${th('jf.u.reveal')}</span></button>
      <button type="button" class="btn sm ghost" data-ju="effects" data-id="${esc(u.id)}" aria-pressed="${u.effects === 'hidden'}">${icon('spark')}<span>${th(u.effects === 'hidden' ? 'jf.u.turnOff' : 'jf.u.turnOn')}</span></button>
      <button type="button" class="btn sm ghost danger" data-ju="take" data-id="${esc(u.id)}">${icon('trash')}<span>${th('jf.u.takeBack')}</span></button></span>` : ''}</li>`;
}

/**
 * Objets inconnus d'un personnage, vus par le MJ.
 * @param {any} ctx @param {any} c
 */
export async function openInconnus(ctx, c) {
  let items = null;
  const s = openSheet({ title: `${icon('gift')} ${th('jf.u.title', { name: c.name })}`, wide: true, cls: 'jf-inconnus', body: '<span class="skel"></span><span class="skel"></span>' });
  const dessiner = () => s.setBody(`<p class="hint">${th('jf.u.intro')}</p>
    <p><button type="button" class="btn primary" data-ju="give">${icon('plus')}<span>${th('jf.u.give')}</span></button></p>
    ${items?.length ? `<ul class="list jf-ulist">${items.map(ligneHtml).join('')}</ul>` : `<div class="empty"><p>${th('jf.u.none')}</p></div>`}`);
  const relire = async () => {
    try { items = (await api.get(listeKey(ctx, c.id))).items || []; dessiner(); } catch (e) { s.setBody(`<p class="bad">${esc(e.message)}</p>`); }
  };
  const apres = async (msg) => { store.invalidate(charsKey(ctx)); if (msg) toast(msg, { type: 'ok' }); await relire(); };
  s.el.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-ju]');
    if (!b || !s.el.contains(b)) return;
    const u = (items || []).find((x) => x.id === b.dataset.id);
    try {
      if (b.dataset.ju === 'give') { donnerFlow(ctx, c, () => apres('')); return; }
      if (!u) return;
      if (b.dataset.ju === 'reveal') {
        if (!(await confirm(t('jf.u.revealQ', { name: nomDe(u), who: c.name }), { ok: t('jf.u.reveal'), careful: true }))) return;
        b.disabled = true;
        await api.post(ctx.path(`/unknown-items/${encodeURIComponent(u.id)}/identify`), { how: 'gm' }, { queue: false });
        await apres(t('jf.u.revealed', { name: nomDe(u) }));
      } else if (b.dataset.ju === 'effects') {
        b.disabled = true;
        await api.patch(ctx.path(`/unknown-items/${encodeURIComponent(u.id)}`), { effects: u.effects === 'hidden' ? 'off' : 'hidden' }, { queue: false });
        await apres('');
      } else if (b.dataset.ju === 'take') {
        if (!(await confirm(t('jf.u.takeBackQ', { name: nomDe(u), who: c.name }), { danger: true, ok: t('jf.u.takeBack') }))) return;
        b.disabled = true;
        await api.del(ctx.path(`/unknown-items/${encodeURIComponent(u.id)}`), { queue: false });
        await apres(t('jf.u.takenBack'));
      }
    } catch (e) { b.disabled = false; toast(e.message, { type: 'error' }); }
  });
  await relire();
  return s;
}

/** Ligne d'effet du formulaire du MJ (cible + valeur). */
function effetHtml(i, cur = { target: 'ac', value: '' }) {
  const id = `jf-e${i}`;
  return `<div class="jf-erow" data-key="e-${i}"><div class="field"><label for="${id}-t">${th('jf.u.target')}</label><select id="${id}-t" name="eTarget">${bonusTargets().map((g) => `<optgroup label="${th('g1.bgroup.' + g.group)}">${g.items.map(([v]) => opt(v, targetText(v), cur.target)).join('')}</optgroup>`).join('')}</select></div>
    <div class="field jf-eval"><label for="${id}-v">${th('jf.u.value')}</label><input id="${id}-v" name="eValue" inputmode="text" maxlength="8" placeholder="+1" value="${esc(cur.value)}"></div>
    <button type="button" class="iconbtn sm" data-ju="rme" aria-label="${th('jf.u.removeEffect')}">${icon('trash')}</button></div>`;
}
/** Noms d'armes et d'armures du SRD (ce qui se voit d'un objet inconnu : une épée reste une épée). */
function basesDatalist() {
  const seen = new Set();
  const out = [];
  for (const x of [...Object.values(WEAPONS), ...Object.values(ARMOR_RULES)]) {
    for (const n of LANG() === 'en' ? [x.en] : [x.fr, x.en]) {
      const k = String(n || '').toLowerCase();
      if (!n || seen.has(k)) continue;
      seen.add(k); out.push(`<option value="${esc(n)}"></option>`);
    }
  }
  return `<datalist id="jf-bases">${out.join('')}</datalist>`;
}

/**
 * Formulaire du MJ : donner un objet inconnu à `c`. `fait()` après l'envoi réussi.
 * @param {any} ctx @param {any} c @param {() => any} [fait]
 */
export function donnerFlow(ctx, c, fait) {
  const lang = LANG();
  let srd = null; // arguments d'itemAdd d'un objet du SRD reconnu par son nom (profil d'arme, poids, valeur, nom anglais)
  let n = 0;
  const s = openSheet({
    title: `${icon('gift')} ${th('jf.u.giveTitle', { name: c.name })}`, wide: true, cls: 'jf-ugive',
    body: `<form class="form jf-uform" novalidate>
      <fieldset class="full"><legend>${icon('lock')} ${th('jf.u.real')}</legend>
        <div class="field"><label for="jf-u-name">${th('jf.u.name')}</label><input id="jf-u-name" name="name" maxlength="120" required autocomplete="off" list="jf-srd-names" placeholder="${th('jf.u.namePh')}"><datalist id="jf-srd-names"></datalist><p class="hint jf-srdnote" aria-live="polite"></p></div>
        <div class="field"><label for="jf-u-other">${th('jf.u.nameEn')}</label><input id="jf-u-other" name="other" maxlength="120" autocomplete="off"></div>
        <div class="field"><label for="jf-u-cat">${th('jf.u.cat')}</label><select id="jf-u-cat" name="cat">${catOptions('magic')}</select></div>
        <div class="field"><label for="jf-u-rar">${th('jf.u.rarity')}</label><select id="jf-u-rar" name="rarity">${opt('', t('jf.u.rarityNone'), 'uncommon')}${RARITIES.map((r) => opt(r, t('g1.rarity.' + r), 'uncommon')).join('')}</select></div>
        <label class="check full"><input type="checkbox" name="attunement"><span>${th('jf.u.attune')}</span></label>
        <div class="field full"><label for="jf-u-desc">${th('jf.u.desc')}</label><textarea id="jf-u-desc" name="desc" rows="3" maxlength="1500"></textarea></div>
        <div class="full"><p class="jf-legend2">${th('jf.u.effects')}</p><p class="hint">${th('jf.u.effectsHint')}</p><div class="jf-erows"></div>
          <button type="button" class="btn ghost sm" data-ju="adde">${icon('plus')}<span>${th('jf.u.addEffect')}</span></button></div>
      </fieldset>
      <fieldset class="full"><legend>${icon('eye')} ${th('jf.u.look')}</legend>
        <div class="field full"><label for="jf-u-look">${th('jf.u.lookDesc')}</label><textarea id="jf-u-look" name="lookDesc" rows="2" maxlength="600" placeholder="${th('jf.u.lookDescPh')}"></textarea></div>
        <div class="field"><label for="jf-u-lcat">${th('jf.u.lookCat')}</label><select id="jf-u-lcat" name="lookCat">${catOptions('misc')}</select></div>
        <div class="field"><label for="jf-u-w">${th('jf.u.weight')}</label><input id="jf-u-w" name="weight" type="number" inputmode="decimal" min="0" max="10000" step="0.1"></div>
        <div class="field full"><label for="jf-u-base">${th('jf.u.base')}</label><input id="jf-u-base" name="base" maxlength="60" autocomplete="off" list="jf-bases" placeholder="${th('jf.u.basePh')}">${basesDatalist()}</div>
      </fieldset>
      <fieldset class="full"><legend>${icon('spark')} ${th('jf.u.mode')}</legend>
        <label class="check"><input type="radio" name="effects" value="off" checked><span>${th('jf.u.mode.off')}<small>${th('jf.u.mode.offHint')}</small></span></label>
        <label class="check"><input type="radio" name="effects" value="hidden"><span>${th('jf.u.mode.hidden')}<small>${th('jf.u.mode.hiddenHint')}</small></span></label>
      </fieldset>
      <fieldset class="full"><legend>${icon('search')} ${th('jf.u.ways')}</legend>
        <label class="check"><input type="checkbox" name="allow" value="study" checked><span>${esc(t('jf.u.way.study', { rest: REPOS() }))}</span></label>
        <label class="check"><input type="checkbox" name="allow" value="spell" checked><span>${esc(t('jf.u.way.spell', { spell: SORT() }))}</span></label>
        <p class="hint">${th('jf.u.waysHint')}</p>
      </fieldset>
      <div class="form-err full" role="alert"></div></form>`,
    foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ju="send">${icon('gift')}<span>${th('jf.u.send')}</span></button>`,
  });
  const root = s.el;
  const f = root.querySelector('form');
  srdDatalist('jf-srd-names').then((h) => { const dl = root.querySelector('#jf-srd-names'); if (dl) dl.outerHTML = h; }).catch(() => {});
  root.addEventListener('change', async (ev) => {
    if (ev.target.name !== 'name') return;
    const note = root.querySelector('.jf-srdnote');
    const m = await srdMatch(ev.target.value).catch(() => null);
    srd = m ? srdItemArgs(m.rec, m.kind, lang) : null;
    if (note) note.textContent = '';
    if (!srd) return;
    f.cat.value = srd.cat || f.cat.value;
    if (srd.rarity) f.rarity.value = srd.rarity;
    f.attunement.checked = !!srd.attunement;
    if (srd.desc && !f.desc.value.trim()) f.desc.value = srd.desc;
    if (srd.weight != null && f.weight.value === '') f.weight.value = srd.weight;
    if ((srd.weapon || srd.armor) && !f.base.value.trim()) { f.base.value = m.rec.n; f.lookCat.value = srd.weapon ? 'weapon' : 'armor'; }
    if (note) note.textContent = t('g1.item.srdFilled', { name: termText(m.rec.n, m.rec.fr) });
  });
  f.addEventListener('input', () => { root.querySelector('.form-err').textContent = ''; });
  f.addEventListener('submit', (e) => { e.preventDefault(); envoyer(); });
  const envoyer = async () => {
    const err = root.querySelector('.form-err');
    const saisi = f.name.value.trim(), autre = f.other.value.trim();
    if (!saisi) { err.textContent = t('jf.u.needName'); f.name.focus(); return; }
    const lignes = [...root.querySelectorAll('.jf-erow')].map((r) => ({ target: r.querySelector('[name="eTarget"]').value, value: r.querySelector('[name="eValue"]').value }));
    const ef = L.effetsDepuis(lignes, CIBLES());
    if (ef.erreur) { err.textContent = t('jf.u.badEffect', { n: ef.erreur }); root.querySelectorAll('.jf-erow [name="eValue"]')[ef.erreur - 1]?.focus(); return; }
    // nom : en français, le nom saisi (+ nom anglais facultatif) ; en anglais, le nom anglais (+ nom français facultatif)
    const noms = lang === 'en' ? { name: autre || srd?.name || saisi, nameEn: saisi } : { name: saisi, nameEn: autre || (srd?.nameEn !== saisi ? srd?.nameEn : '') || '' };
    const item = {
      ...(srd || {}), ...noms, cat: f.cat.value, qty: 1,
      ...(f.rarity.value ? { rarity: f.rarity.value } : {}), attunement: f.attunement.checked,
      ...(f.desc.value.trim() ? { desc: f.desc.value.trim() } : {}),
    };
    if (!item.nameEn) delete item.nameEn;
    delete item.bonuses;
    const look = { desc: f.lookDesc.value.trim(), cat: f.lookCat.value, ...(f.weight.value !== '' ? { weight: Number(f.weight.value) } : {}), ...(f.base.value.trim() ? { base: f.base.value.trim() } : {}) };
    const body = { item, bonuses: ef.effets, look, effects: f.querySelector('[name="effects"]:checked')?.value || 'off', allow: [...f.querySelectorAll('[name="allow"]:checked')].map((x) => x.value) };
    const btn = root.querySelector('[data-ju="send"]');
    btn.disabled = true;
    try {
      await api.post(ctx.path(`/characters/${encodeURIComponent(c.id)}/unknown-items`), body, { queue: false });
      s.close(true);
      toast(t('jf.u.given', { name: c.name }), { type: 'ok' });
      if (fait) await fait();
    } catch (e) { btn.disabled = false; err.textContent = e.message; }
  };
  root.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-ju]');
    if (!b) return;
    if (b.dataset.ju === 'send') envoyer();
    if (b.dataset.ju === 'adde') {
      const wrap = root.querySelector('.jf-erows');
      wrap.insertAdjacentHTML('beforeend', effetHtml(n++));
      wrap.lastElementChild?.querySelector('select')?.focus();
    }
    if (b.dataset.ju === 'rme') { const row = b.closest('.jf-erow'); row?.remove(); root.querySelector('[data-ju="adde"]')?.focus(); }
  });
  return s;
}

// ------------------------------------------------------------ joueur : identifier un objet inconnu de son sac
/**
 * Identifier un objet inconnu (objet du sac marqué `unidentified`) par un moyen que le MJ a laissé.
 * @param {any} ctx @param {any} c @param {any} item
 */
export function identifierFlow(ctx, c, item) {
  if (!L.estInconnu(item) || !item.unknownId) return null;
  const moyens = L.moyensJoueur(item);
  const libelle = (m) => (m === 'study' ? t('jf.i.study', { rest: REPOS() }) : t('jf.i.spell', { spell: SORT() }));
  const s = openSheet({
    title: `${icon('search')} ${th('jf.i.title')}`, cls: 'jf-identify',
    body: moyens.length ? `<p>${th('jf.i.intro')}</p><div class="stack tight" role="radiogroup" aria-label="${th('jf.i.title')}">${moyens.map((m, i) => `<label class="check"><input type="radio" name="how" value="${esc(m)}"${i === 0 ? ' checked' : ''}><span>${esc(libelle(m))}</span></label>`).join('')}</div><div class="form-err" role="alert"></div>`
      : `<p class="muted">${th('jf.i.none')}</p>`,
    foot: `<button type="button" class="btn ghost" data-close>${th(moyens.length ? 'ui.cancel' : 'ui.close')}</button>${moyens.length ? `<button type="button" class="btn primary" data-ju="identify">${icon('eye')}<span>${th('jf.i.ok')}</span></button>` : ''}`,
  });
  s.el.querySelector('[data-ju="identify"]')?.addEventListener('click', async (ev) => {
    const b = /** @type {HTMLButtonElement} */ (ev.currentTarget);
    const how = s.el.querySelector('[name="how"]:checked')?.value || moyens[0];
    b.disabled = true;
    try {
      const r = await api.post(ctx.path(`/unknown-items/${encodeURIComponent(item.unknownId)}/identify`), { how }, { queue: false });
      s.close(true);
      store.invalidate(charsKey(ctx));
      toast(t('jf.i.done', { name: nomDe(r?.item) }), { type: 'ok' });
    } catch (e) { b.disabled = false; const err = s.el.querySelector('.form-err'); if (err) err.textContent = e.message; else toast(e.message, { type: 'error' }); }
  });
  return s;
}

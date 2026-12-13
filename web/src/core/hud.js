/* Bandeau du personnage (HUD, 2.0) : composant collant (≈ 56 px) en haut des espaces « Ce soir » (dont Combat) et
   « Personnage ». Nom, PV (barre + chiffre ; toucher = pavé de PV), PV temporaires, CA, inspiration héroïque,
   emplacements restants (résumé), ambiance de nuit ; en second rang, seulement s'il y en a : états (icône + mot),
   épuisement, concentration, jets contre la mort.

   API réutilisable (phase 2 : mode Soirée, combat…) :
   - hudHtml(ctx, character, { key }) → HTML (échappé) ; character = personnage du joueur avec sa fiche (sheet) ;
   - hudActions : actions globales (data-a) branchées par core/actions.js : hud-hp, hud-insp, hud-conc, hud-conds ;
   - setHudHooks({ act, conditions }) : la vue qui sait écrire une fiche (views/fiche.js) fournit l'action du moteur
     de règles (act(ctx, character, action, args, o) avec toast et annulation) et le choix des états ;
   - hudCharacter(ctx, pick) : personnage à montrer (pick(ctx) d'abord, sinon le personnage actif), s'il est à moi.
   Aucune règle ici : toutes les valeurs viennent de derive() (moteur partagé). 3.0 (UX13) : le moteur de règles n'est
   plus dans le socle (écran de connexion léger) ; le noyau de campagne (src/noyau.js) le branche par setHudRules()
   avant le premier écran de campagne. */
import { t, th, termText } from './i18n.js';
import { icon, lucide, conditionIcon } from './icons.js';
import { esc } from './util.js';
import { href, go } from './router.js';
import { form } from './dom.js';
import { odometerHtml, bleedHtml, hpAttrs, digitsOf } from './motion.js';

/** Espaces où le bandeau s'affiche (Combat fait partie de « Ce soir »). */
export const hudSpaces = ['soir', 'perso'];

const hooks = { act: null, conditions: null };
/** Branche l'écriture d'une fiche (act) et le choix des états (conditions) : appelé par views/fiche.js. */
export function setHudHooks(o = {}) { Object.assign(hooks, o); }
/** Moteur de règles du bandeau : { derive, concentrationLabel, CONDITIONS, wildFormOf, creatureName } (src/noyau.js). */
let R = null;
export function setHudRules(r) { R = r || null; }

/** Personnage à montrer : celui que la vue désigne (pick), sinon le personnage actif ; seulement s'il est à moi. */
export function hudCharacter(ctx, pick) {
  if (!ctx?.cid || ctx.role === 'guest') return null;
  let c = null;
  try { c = pick ? pick(ctx) : null; } catch (e) { c = null; }
  c = c || ctx.character;
  return c && c.sheet && (c.mine || c.access === 'owner') ? c : null;
}

const tone = (cur, max) => { const p = max ? cur / max : 1; return cur <= 0 ? 'bad' : p <= 0.25 ? 'bad' : p <= 0.5 ? 'warn' : 'ok'; };
const pct = (n, max) => (max ? Math.max(0, Math.min(100, Math.round((100 * n) / max))) : 0);

/**
 * 4.0 (premium-finitions) : la carte « moi » de la barre latérale du PC en une ligne, comme le prototype
 * (« 27 / 33 PV, CA 14 » et une mini-barre) ; le bandeau complet reste dans l'en-tête de Ce soir et de Personnage.
 * Rend { texte, pct, ton } (ton : 'ok', 'warn' ou 'bad'), ou null sans fiche lisible ni moteur de règles.
 */
export function hudLigne(ctx, c) {
  if (!c?.sheet || !R) return null;
  let d;
  try { d = R.derive(c.sheet); } catch (e) { return null; }
  const hp = d.hp || { current: 0, max: 0, temp: 0 };
  const cur = Number(hp.current) || 0, max = Number(hp.max) || 0, temp = Number(hp.temp) || 0;
  // en Forme sauvage, la CA est celle de la bête (comme le bandeau)
  const wild = R.wildFormOf?.(c.sheet)?.creature;
  const ac = wild ? wild.ac : d.ac;
  return { texte: t(temp ? 'pf.moi.ligneTemp' : 'pf.moi.ligne', { cur, max, temp, ac }), pct: pct(cur, max), ton: tone(cur, max) };
}

/** HTML du bandeau. o.key : clé de réconciliation (morph) ; o.nuit : false quand l'en-tête porte déjà le bouton jour/nuit
    (4.0 premium : au PC, l'en-tête a son bouton ; le bandeau le garde au téléphone). */
export function hudHtml(ctx, c, { key = 'hud', nuit = true } = {}) {
  if (!c?.sheet || !R) return '';
  const { derive, concentrationLabel, CONDITIONS, wildFormOf, creatureName } = R;
  let d;
  try { d = derive(c.sheet); } catch (e) { return ''; }
  // campagne archivée : lecture seule, rien ne se touche (revue de l'interface, 2.10)
  const own = (c.access === 'owner' || c.mine) && ctx.role !== 'guest' && !ctx.campaign?.archivedAt;
  const hp = d.hp || { current: 0, max: 0, temp: 0 };
  const cur = Number(hp.current) || 0, max = Number(hp.max) || 0, temp = Number(hp.temp) || 0;
  const name = String(c.name || '').trim();
  const short = name.split(/[\s«»"“”]+/).filter(Boolean)[0] || name;
  const hpLabel = t('fd.hud.hp', { cur, max }) + (temp ? t('fd.hud.hpTemp', { n: temp }) : '') + (own ? ` — ${t('fd.hud.hpTap')}` : '');
  // 3.0 (VP5) : barre qui « saigne » (la part perdue s'efface en retard) et PV en compteur mécanique (core/motion.js)
  const bar = `<span class="hud-bar" aria-hidden="true">${bleedHtml(pct(cur, max))}<i class="hud-bar-hp" style="width:${pct(cur, max)}%"></i>${temp ? `<i class="hud-bar-tmp" style="width:${pct(Math.min(temp, max), max)}%"></i>` : ''}</span>`;
  const hpInner = `<span class="hud-name">${esc(short)}</span><span class="hud-hpn"><b class="num">${odometerHtml(cur, { places: digitsOf(max) })}</b><small class="num">/${max}</small>${temp ? `<em class="num">+${temp}</em>` : ''}</span>${bar}`;
  const hpEl = own
    // 4.0 (socle-v4) : le nom accessible contient le texte visible (axe : label-content-name-mismatch) ; le détail est lu après
    ? `<button type="button" class="hud-hp tone-${tone(cur, max)}" data-a="hud-hp" data-id="${esc(c.id)}"${hpAttrs(c.id, cur)}>${hpInner}<span class="sr">${esc(hpLabel)}</span></button>`
    : `<div class="hud-hp tone-${tone(cur, max)}" role="group"${hpAttrs(c.id, cur)}>${hpInner}<span class="sr">${esc(hpLabel)}</span></div>`;
  // 4.0 (socle-v4) : CA, emplacements et concentration aussi : texte visible d'abord, détail en texte masqué (axe)
  // 2.0 : la CA ouvre le détail du calcul (même feuille que la pastille « CA » de la fiche, action globale g1-explain)
  // 2.5 (J3) : en Forme sauvage, la CA est celle de la bête (SRD 5.2.1 p. 43) ; la fiche, elle, ne change pas
  const wild = wildFormOf(c.sheet)?.creature;
  const acN = wild ? wild.ac : d.ac;
  const acWhy = wild ? ` · ${termText('Wild Shape', 'Forme sauvage')}${t('ui.colon')}${creatureName(wild, ctx.lang)}` : '';
  const acInner = `${wild ? icon('crPaw') : lucide('shield')}<span><small>${th('fd.hud.ac')}</small><b class="num">${esc(acN)}</b></span>`;
  const ac = ctx.role !== 'guest'
    ? `<button type="button" class="hud-stat hud-ac${wild ? ' hud-ac-wild' : ''}" data-a="g1-explain" data-k="ac" data-char="${esc(c.id)}">${acInner}<span class="sr">${esc(` — ${t('fd.hud.acLong', { n: acN })}${acWhy} — ${t('fd.hud.acTap')}`)}</span></button>`
    : `<span class="hud-stat hud-ac${wild ? ' hud-ac-wild' : ''}" role="img" aria-label="${esc(t('fd.hud.acLong', { n: acN }) + acWhy)}">${acInner}</span>`;
  const insp = !!c.sheet.inspiration;
  const inspEl = `<button type="button" class="hud-stat hud-insp${insp ? ' on' : ''}" data-a="hud-insp" data-id="${esc(c.id)}"${own ? '' : ' disabled'} aria-pressed="${insp}" aria-label="${esc(t(insp ? 'fd.hud.inspOn' : 'fd.hud.inspOff'))}" title="${esc(termText('Heroic Inspiration', 'Inspiration héroïque'))}"${own ? '' : ' disabled'}>${lucide('star')}</button>`;
  // emplacements : total disponible (sorts) et magie de pacte, détail dans le nom accessible
  const slots = (d.slots || []).reduce((a, s) => ({ n: a.n + (Number(s.available) || 0), m: a.m + (Number(s.max) || 0) + (Number(s.extra) || 0) }), { n: 0, m: 0 });
  const pact = d.pact?.max ? d.pact : null;
  const slotParts = [];
  if (slots.m) slotParts.push(t('fd.hud.slotsLong', { n: slots.n, max: slots.m }));
  if (pact) slotParts.push(t('fd.hud.pactLong', { n: pact.available, max: pact.max }));
  const slotsEl = slots.m || pact
    ? `<a class="hud-stat hud-slots" href="${esc(href({ cid: ctx.cid, view: 'sorts', id: c.id }))}">${lucide('wand-sparkles')}<span><small>${th('fd.hud.slots')}</small><b class="num">${slots.m ? `${slots.n}/${slots.m}` : ''}${slots.m && pact ? '·' : ''}${pact ? `${pact.available}/${pact.max}` : ''}</b></span><span class="sr">${esc(` — ${slotParts.join(' · ')}`)}</span></a>` : '';
  const night = document.documentElement.dataset.ambient === 'night';
  const nightEl = `<button type="button" class="hud-stat hud-night${night ? ' on' : ''}" data-a="ambient-toggle" aria-pressed="${night}" aria-label="${th('fd.top.night')}" title="${th('fd.top.night')}">${lucide('moon')}</button>`;
  // second rang : seulement ce qui existe (états, épuisement, concentration, 0 PV)
  const states = [];
  for (const x of d.conditions || []) {
    const word = termText(x.en, x.fr);
    // aperçu de l'état (views/_peek.js : survol, focus, appui long) : ces états ont le même identifiant dans les quatre versions de règles
    const peek = CONDITIONS.some((k) => k.id === x.id) ? ` data-peek="etat:g-${esc(x.id)}-condition"` : '';
    states.push(`<button type="button" class="hud-chip hud-cond" data-a="hud-conds" data-id="${esc(c.id)}" data-cond="${esc(x.id)}"${peek} aria-label="${esc(`${word} — ${t('fd.hud.condsEdit')}`)}"${own ? '' : ' disabled'}>${icon(conditionIcon(x.id))}<span>${esc(word)}</span></button>`);
  }
  if (d.exhaustion) states.push(`<button type="button" class="hud-chip hud-exh" data-a="hud-conds" data-id="${esc(c.id)}" aria-label="${esc(`${termText('Exhaustion', 'Épuisement')} ${d.exhaustion} — ${t('fd.hud.condsEdit')}`)}"${own ? '' : ' disabled'}>${icon('condExhaustion')}<span>${esc(termText('Exhaustion', 'Épuisement'))} <b class="num">${d.exhaustion}</b></span></button>`);
  if (d.concentration) {
    const spell = concentrationLabel(c.sheet, ctx.lang) || String(d.concentration.spell || ''); // G2 : « Bless (Bénédiction) » en français
    states.push(`<button type="button" class="hud-chip hud-conc" data-a="hud-conc" data-id="${esc(c.id)}"${own ? '' : ' disabled'}>${icon('hudConc')}<span>${esc(termText('Concentration', 'Concentration'))}${spell ? `${ctx.lang === 'en' ? ': ' : ' : '}${esc(spell)}` : ''}</span><span class="sr">${esc(` — ${t('fd.hud.concEnd', { spell })}`)}</span>${own ? icon('x', 'hud-x') : ''}</button>`);
  }
  if (cur <= 0 && max > 0) {
    const ds = c.sheet.deathSaves || {};
    const word = d.dead ? t('espace.hp.dead') : d.stable ? termText('Stable', 'Stabilisé') : t('fd.hud.zero');
    // J-31 : un personnage mort a le crâne (pas l'icône du sommeil) et la puce mène aux issues (annuler, retour à la vie)
    states.push(`<a class="hud-chip hud-zero${d.dead ? ' q1-hud-dead' : ''}" href="${esc(href({ cid: ctx.cid, view: 'fiche', id: c.id, ...(d.dead ? { params: { at: 'mort' } } : {}) }))}">${icon(d.dead ? 'skull' : 'condUnconscious')}<span>${esc(word)}${d.dead || d.stable ? '' : ` · ${esc(t('fd.hud.saves', { ok: ds.success || 0, ko: ds.failure || 0 }))}`}</span></a>`);
  }
  return `<section class="hud" data-key="${esc(key)}" aria-label="${esc(t('fd.hud.label', { name }))}">
    <div class="hud-main">${hpEl}<div class="hud-stats">${ac}${inspEl}${slotsEl}${nuit ? nightEl : ''}</div></div>
    ${states.length ? `<div class="hud-states" data-key="hud-states">${states.join('')}</div>` : ''}</section>`;
}

const findChar = (ctx, id) => {
  const items = ctx.store?.get(ctx.path('/characters'))?.items || [];
  return items.find((x) => x.id === id) || (ctx.character?.id === id ? ctx.character : null);
};
const fallback = (ctx, c) => go(href({ cid: ctx.cid, view: 'fiche', id: c?.id }));

/** Actions globales du bandeau (data-a). */
export const hudActions = {
  'hud-hp': async (el, ctx) => {
    const c = findChar(ctx, el.dataset.id);
    if (!c?.sheet) return;
    if (!hooks.act) { fallback(ctx, c); return; }
    // 4.0 (poids-3) : le pavé des PV (core/hppad.js) n'est pas dans le socle ; hooks.act posé, le noyau est là, et lui avec
    const { openHpPad, hpAction } = await import('./hppad.js');
    const r = await openHpPad({ title: `${icon('heart')} ${th('table.hp.title', { name: c.name })}`, mode: 'damage', hp: c.sheet.hp });
    if (!r) return;
    const [action, args] = hpAction(r);
    await hooks.act(ctx, c, action, args, { sound: r.mode === 'damage' ? 'tap' : 'ok' });
  },
  'hud-insp': (el, ctx) => { const c = findChar(ctx, el.dataset.id); if (!c) return null; return hooks.act ? hooks.act(ctx, c, 'inspiration', {}) : fallback(ctx, c); },
  'hud-conc': async (el, ctx) => {
    const c = findChar(ctx, el.dataset.id);
    if (!c?.sheet) return;
    if (!hooks.act) { fallback(ctx, c); return; }
    if (c.sheet.concentration) { await hooks.act(ctx, c, 'concentration', { on: false }); return; }
    const v = await form({ title: t('espace.conc.title'), fields: [{ id: 'spell', label: t('espace.conc.spell'), required: true, autofocus: true, maxlength: 60 }], ok: t('espace.conc.start') });
    if (v) await hooks.act(ctx, c, 'concentration', { on: true, spell: v.spell });
  },
  'hud-conds': (el, ctx) => { const c = findChar(ctx, el.dataset.id); if (!c) return null; return hooks.conditions ? hooks.conditions(ctx, c) : fallback(ctx, c); },
};

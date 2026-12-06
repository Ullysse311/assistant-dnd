/* Dégâts de zone en un geste (2.3, lot « Soirée de jeu », M3).
   Le meneur choisit les cibles (liste de l'ordre d'initiative, ou gabarit posé sur le plateau), la sauvegarde, le DD
   et les dégâts ; le serveur lance un seul jet de dégâts et les sauvegardes des créatures (résistances lues dans le
   bloc de stats). La carte « zone » montre chaque sauvegarde (corrigeable : réussite, résistance légendaire, cible
   retirée) avant « Appliquer ». Les personnages des joueurs reçoivent la sauvegarde comme une demande de jet ; leur
   bandeau propose ensuite « Subir N dégâts », appliqué sur la fiche (opération zoneTake, montant calculé au serveur).
   Ce module n'importe pas _soiree.js (qui importe zoneBanner) : son propre appel aux opérations du combat. */
import { esc } from '../core/util.js';
import { t, th, termText } from '../core/i18n.js';
import { sheet, toast } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { registerGlobalActions } from '../core/actions.js';
import { play } from '../core/sound.js';
import { ABILITIES, DAMAGE_TYPES } from '../../../shared/i18n-terms.js';
import { ZONE_LIMITS, zoneFromText } from '../../../shared/zone.js';

const combatKey = (ctx) => ctx.path('/combat');
const abText = (id) => { const a = ABILITIES.find((x) => x.id === id); return a ? termText(a.en, a.fr) : id; };
const typeText = (id) => { const d = DAMAGE_TYPES.find((x) => x.id === id); return d ? termText(d.en, d.fr) : ''; };

/** Opération sur le combat en cours (comme combatOp de _soiree.js : version, deux nouvelles tentatives sur 409). */
async function zoneOp(ctx, action, args) {
  const key = combatKey(ctx);
  for (let attempt = 0; ; attempt++) {
    let cur = ctx.store.get(key)?.current;
    if (!cur) cur = (await ctx.store.fetch(key, { force: true }))?.current;
    if (!cur) throw new Error(t('soiree.combat.none'));
    try {
      const res = await ctx.api.post(ctx.path(`/combats/${cur.id}/ops`), { action, args, ifVersion: cur.version }, { queue: false });
      ctx.store.set(key, { current: res?.status === 'active' ? res : null });
      return res;
    } catch (e) {
      if (!(e.status === 409 && attempt < 2 && e.current)) throw e;
      ctx.store.set(key, { current: e.current });
    }
  }
}

/** Préremplissage tiré d'une action de bloc de stats (souffle…) : attributs data-* d'un bouton « Zone ». */
export function zoneDataAttrs(name, text) {
  const z = zoneFromText(text);
  if (!z || !z.expr) return '';
  return ` data-name="${esc(name)}" data-expr="${esc(z.expr)}"${z.ab ? ` data-ab="${z.ab}" data-dc="${z.dc}"` : ''}${z.type ? ` data-type="${z.type}"` : ''} data-half="${z.half ? '1' : '0'}"`;
}

/** Feuille « Dégâts de zone » : o = { targets: [ids], name, expr, ab, dc, type, half }. */
export async function openZone(ctx, o = {}) {
  const combat = ctx.store.get(combatKey(ctx))?.current || (await ctx.store.fetch(combatKey(ctx), { force: true }))?.current;
  if (!combat || !combat.canDrive) { toast(t('soiree.combat.none'), { type: 'warn' }); return null; }
  const pre = new Set(o.targets || []);
  const creatures = combat.order.filter((c) => c.kind !== 'pc' && c.kind !== 'lair' && c.canEdit);
  const pcs = combat.order.filter((c) => c.kind === 'pc' && c.characterId);
  const row = (c) => `<li data-key="znt-${esc(c.id)}"><label class="check"><input type="checkbox" name="zn-t" value="${esc(c.id)}" data-kind="${c.kind === 'pc' ? 'pc' : 'mon'}"${pre.has(c.id) ? ' checked' : ''}><span>${esc(c.name)}${c.hidden ? `<small>${th('soiree.combat.hidden')}</small>` : ''}${c.hp && c.hp.max ? `<small>${esc(`${c.hp.current}/${c.hp.max}`)}</small>` : ''}</span></label></li>`;
  const half = o.half === undefined ? true : !!o.half;
  const body = `<form class="stack zn-form" novalidate data-key="znf">
    <div class="field"><label for="zn-name">${th('zone.name')}</label><input id="zn-name" name="name" maxlength="${ZONE_LIMITS.name}" value="${esc(o.name || '')}" placeholder="${th('zone.namePh')}" autocomplete="off"></div>
    <div class="form">
      <div class="field"><label for="zn-expr">${th('zone.expr')}</label><input id="zn-expr" name="expr" maxlength="${ZONE_LIMITS.expr}" value="${esc(o.expr || '')}" placeholder="8d6" autocomplete="off" inputmode="text" spellcheck="false"></div>
      <div class="field"><label for="zn-given">${th('zone.given')}</label><input id="zn-given" name="given" type="number" min="0" max="999" inputmode="numeric" autocomplete="off"></div>
      <div class="field"><label for="zn-type">${th('zone.type')}</label><select id="zn-type" name="type"><option value="">${th('zone.typeNone')}</option>${DAMAGE_TYPES.map((d) => `<option value="${d.id}"${d.id === o.type ? ' selected' : ''}>${esc(termText(d.en, d.fr))}</option>`).join('')}</select></div>
    </div>
    <div class="form">
      <div class="field"><label for="zn-ab">${th('zone.save')}</label><select id="zn-ab" name="ab"><option value="">${th('zone.noSave')}</option>${ABILITIES.map((a) => `<option value="${a.id}"${a.id === o.ab ? ' selected' : ''}>${esc(termText(a.en, a.fr))}</option>`).join('')}</select></div>
      <div class="field"><label for="zn-dc">${th('rq.dc').replace(/\s*\(.*\)$/, '')}</label><input id="zn-dc" name="dc" type="number" min="1" max="40" inputmode="numeric" value="${esc(o.dc ?? '')}" autocomplete="off"></div>
      <label class="check zn-half"><input type="checkbox" name="half"${half ? ' checked' : ''}><span>${th('zone.half')}</span></label>
    </div>
    <fieldset class="zn-who"><legend>${th('zone.targets')}</legend>
      <div class="chips zn-quick"><button type="button" class="chip esp-sm" data-zn-all="mon">${th('zone.allCreatures')}</button>${pcs.length ? `<button type="button" class="chip esp-sm" data-zn-all="pc">${th('zone.allPcs')}</button>` : ''}<button type="button" class="chip esp-sm esp-dashed" data-zn-all="none">${th('zone.none')}</button></div>
      ${creatures.length ? `<h3 class="mj-h4">${th('zone.creatures')}</h3><ul class="list zn-targets">${creatures.map(row).join('')}</ul>` : ''}
      ${pcs.length ? `<h3 class="mj-h4">${th('zone.pcs')}</h3><ul class="list zn-targets">${pcs.map(row).join('')}</ul><p class="hint small">${th('zone.pcsHint')}</p>` : ''}
    </fieldset>
    <div class="form-err" role="alert"></div></form>`;
  return new Promise((res) => {
    let result = null;
    const s = sheet({
      title: `${icon('flame')} ${th('zone.title')}`, body, wide: true, cls: 'zn-sheet',
      foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${icon('d20')}<span>${th('zone.roll')}</span></button>`,
      onClose: () => res(result),
    });
    const $ = (q) => s.el.querySelector(q);
    const boxes = () => Array.from(s.el.querySelectorAll('input[name="zn-t"]'));
    for (const b of s.el.querySelectorAll('[data-zn-all]')) {
      b.addEventListener('click', () => { const k = b.dataset.znAll; for (const x of boxes()) { if (k === 'none') x.checked = false; else if (x.dataset.kind === k) x.checked = true; } });
    }
    const ab = $('#zn-ab'), dc = $('#zn-dc'), halfBox = $('[name="half"]');
    const sync = () => { const on = !!ab.value; dc.disabled = !on; halfBox.disabled = !on; };
    ab.addEventListener('change', () => { sync(); if (ab.value) dc.focus(); });
    sync();
    setTimeout(() => (o.expr ? (pre.size ? $('[data-ok]') : boxes()[0])?.focus?.({ preventScroll: true }) : $('#zn-name').focus({ preventScroll: true })), 60);
    const ok = $('[data-ok]');
    ok.onclick = async () => {
      const err = (m) => { $('.form-err').textContent = m; };
      const targets = boxes().filter((x) => x.checked).map((x) => x.value);
      if (!targets.length) { err(t('zone.needOne')); return; }
      const given = $('#zn-given').value.trim();
      const expr = $('#zn-expr').value.trim();
      if (!given && !expr) { err(t('zone.needDice')); $('#zn-expr').focus(); return; }
      const dcv = ab.value ? Math.trunc(Number(dc.value)) : null;
      if (ab.value && !(dcv >= 1 && dcv <= 40)) { err(t('rq.badDc', { min: 1, max: 40 })); dc.focus(); return; }
      ok.disabled = true;
      try {
        const v = await zoneOp(ctx, 'zone', { name: $('#zn-name').value.trim(), targets, expr, ...(given ? { given: Number(given) } : {}), type: $('#zn-type').value || undefined, ab: ab.value || undefined, dc: dcv ?? undefined, half: halfBox.checked });
        const z = (v.zones || []).at(-1);
        result = z;
        s.close(true);
        play('ok');
        if (z) toast(t(z.applied ? 'zone.sentPcs' : 'zone.rolled', { name: z.name, n: z.total }), { type: 'ok' });
        ctx.store.invalidate(ctx.path('/roll-requests'), { exact: true });
      } catch (e) { ok.disabled = false; err(e.message); }
    };
  });
}

// ------------------------------------------------------------ carte « zone » du meneur
function head(z) {
  const bits = [`<b>${esc(z.name)}</b>`, `<span class="num">${esc(z.total)}</span>${z.type ? ` ${esc(typeText(z.type))}` : ''}`];
  if (z.ab) bits.push(th('zone.saveTag', { ab: abText(z.ab), dc: z.dc }) + (z.half ? ` · ${th('zone.halfTag')}` : ''));
  return bits.join(' · ');
}
const modTag = (r) => (r.imm ? th('zone.mod.imm') : r.res && !r.vul ? th('zone.mod.res') : r.vul && !r.res ? th('zone.mod.vul') : '');
function pcLine(p) {
  const st = p.taken != null ? th('zone.pc.taken', { n: p.taken }) : p.manual ? th('zone.pc.manual') : p.due == null ? th('zone.pc.waiting') : th('zone.pc.due', { n: p.due });
  return `<li data-key="zp-${esc(p.characterId)}"><span class="grow">${esc(p.name)}</span><span class="small${p.taken != null ? '' : ' muted'}">${st}</span></li>`;
}

/** Carte de la zone en attente (et dernière zone appliquée dont des personnages n'ont pas encore subi les dégâts). */
export function zoneCardHtml(ctx, combat) {
  const zones = (combat?.zones || []).filter((z) => z.lead);
  if (!zones.length) return '';
  const out = [];
  const pending = zones.find((z) => !z.applied);
  if (pending) {
    const z = pending, zid = esc(z.id);
    const rows = z.rows.map((r) => {
      const id = esc(r.id);
      const save = z.ab ? `<button type="button" class="chip esp-sm${r.ok ? ' on' : ''}" aria-pressed="${!!r.ok}" data-a="zone-ok" data-zone="${zid}" data-id="${id}" data-ok="${r.ok ? '0' : '1'}" aria-label="${th(r.ok ? 'zone.okSet' : 'zone.failSet', { name: r.name })}"><span class="num">${esc(r.d20)}${r.bonus >= 0 ? '+' : '−'}${esc(Math.abs(r.bonus))} = ${esc(r.roll)}</span><span>${th(r.ok ? 'zone.ok' : 'zone.fail')}</span>${r.guess ? `<small title="${th('zone.guess')}">?</small>` : ''}</button>` : '';
      const lr = z.ab && r.lrLeft > 0 ? `<button type="button" class="chip esp-sm${r.useLr ? ' on' : ''}" aria-pressed="${!!r.useLr}" data-a="zone-lr" data-zone="${zid}" data-id="${id}" data-on="${r.useLr ? '0' : '1'}">${th('zone.lr', { n: r.lrLeft })}</button>` : '';
      const mod = modTag(r);
      return `<li class="so-zrow" data-key="zr-${id}"><span class="so-zname">${r.hidden ? icon('eyeoff') : ''}<b>${esc(r.name)}</b></span>${save}${lr}<span class="so-zdmg"><span class="num">−${esc(r.dmg)}</span>${mod ? ` <small>${mod}</small>` : ''}</span>
        <button type="button" class="iconbtn sm" data-a="zone-skip" data-zone="${zid}" data-id="${id}" aria-label="${th('zone.skip', { name: r.name })}" title="${th('zone.skip', { name: r.name })}">${icon('x')}</button></li>`;
    }).join('');
    out.push(`<section class="card so-zone" data-key="zone-${zid}" aria-labelledby="zone-h-${zid}">
      <div class="card-h"><h2 id="zone-h-${zid}">${icon('flame')}<span>${th('zone.title')}</span></h2></div>
      <p class="so-zhead">${head(z)}${z.detail && z.expr ? ` <span class="small muted">(${esc(z.expr)} : ${esc(z.detail)})</span>` : ''}</p>
      ${rows ? `<ul class="list so-zrows">${rows}</ul>` : ''}
      ${z.pcs.length ? `<h3 class="mj-h4">${th('zone.pcs')}</h3><ul class="list so-zpcs">${z.pcs.map(pcLine).join('')}</ul>` : ''}
      <div class="row so-zacts"><button type="button" class="btn primary" data-a="zone-apply" data-zone="${zid}"${z.rows.length ? '' : ' disabled'}>${icon('check')}<span>${th('zone.apply')}</span></button>
        <button type="button" class="btn ghost" data-a="zone-cancel" data-zone="${zid}">${th('ui.cancel')}</button></div></section>`);
  }
  const last = zones.filter((z) => z.applied && z.pcs.some((p) => p.taken == null && !p.manual)).at(-1);
  if (last && last !== pending) {
    out.push(`<section class="card so-zone so-zdone" data-key="zone-${esc(last.id)}" aria-label="${th('zone.title')}"><p class="so-zhead">${icon('flame')} ${head(last)}</p>
      <ul class="list so-zpcs">${last.pcs.map(pcLine).join('')}</ul></section>`);
  }
  return out.join('');
}

// ------------------------------------------------------------ bandeau du joueur
/** « Boule de feu : 28 dégâts de feu » : sauvegarde d'abord (demande de jet), puis « Subir 14 dégâts ». */
export function zoneBanner(ctx) {
  if (ctx.role !== 'player') return '';
  const combat = ctx.use(combatKey(ctx)).data?.current;
  const zones = (combat?.zones || []).filter((z) => (z.mine || []).length);
  if (!zones.length) return '';
  return zones.slice(-2).map((z) => {
    const sub = z.ab ? th('zone.saveTag', { ab: abText(z.ab), dc: z.dc }) + (z.half ? ` · ${th('zone.halfTag')}` : '') : th('zone.noSaveTag');
    const acts = z.mine.map((p) => (p.due == null
      ? `<span class="pill line">${th(z.mine.length > 1 ? 'zone.saveFirstFor' : 'zone.saveFirst', { name: p.name })}</span>`
      : `<button type="button" class="btn tb-btn tb-main" data-a="zone-take" data-zone="${esc(z.id)}" data-char="${esc(p.characterId)}">${icon('heart')}<span>${th(z.mine.length > 1 ? 'zone.takeFor' : 'zone.take', { n: p.due, name: p.name })}</span></button>`)).join('');
    return `<section class="tb-turn zn-bar" data-key="zn-bar-${esc(z.id)}" aria-labelledby="zn-bar-${esc(z.id)}-t">
      <div class="tb-txt">${icon('flame')}<b id="zn-bar-${esc(z.id)}-t">${esc(z.name)}${t('ui.colon')}${z.type ? th('zone.dmgTag', { n: z.total, type: typeText(z.type) }) : th('zone.dmgOnly', { n: z.total })}</b><span>${sub}</span></div>
      <div class="tb-acts">${acts}</div></section>`;
  }).join('');
}

// ------------------------------------------------------------ actions (globales : combat, plateau, bandeau)
const busy = async (el, fn) => { el.disabled = true; try { await fn(); } finally { el.disabled = false; } };
registerGlobalActions({
  'zone-open': async (el, ctx) => {
    const d = el.dataset;
    await openZone(ctx, { targets: d.targets ? d.targets.split(',').filter(Boolean) : [], name: d.name, expr: d.expr, ab: d.ab, dc: d.dc ? Number(d.dc) : undefined, type: d.type, half: d.half === undefined ? undefined : d.half === '1' });
  },
  'zone-ok': (el, ctx) => busy(el, () => zoneOp(ctx, 'zoneSet', { zone: el.dataset.zone, id: el.dataset.id, ok: el.dataset.ok === '1' })),
  'zone-lr': (el, ctx) => busy(el, () => zoneOp(ctx, 'zoneSet', { zone: el.dataset.zone, id: el.dataset.id, useLr: el.dataset.on === '1' })),
  'zone-skip': (el, ctx) => busy(el, () => zoneOp(ctx, 'zoneSet', { zone: el.dataset.zone, id: el.dataset.id, skip: true })),
  'zone-apply': (el, ctx) => busy(el, async () => { await zoneOp(ctx, 'zoneApply', { zone: el.dataset.zone }); play('ok'); toast(t('zone.applied'), { type: 'ok' }); }),
  'zone-cancel': (el, ctx) => busy(el, async () => { await zoneOp(ctx, 'zoneCancel', { zone: el.dataset.zone }); ctx.store.invalidate(ctx.path('/roll-requests'), { exact: true }); }),
  'zone-take': (el, ctx) => busy(el, async () => {
    await zoneOp(ctx, 'zoneTake', { zone: el.dataset.zone, characterId: el.dataset.char });
    ctx.store.invalidate(ctx.path(`/characters/${el.dataset.char}`));
    ctx.store.invalidate(ctx.path('/characters'), { exact: true });
    play('tap');
    toast(t('zone.taken'), { type: 'ok' });
  }),
});

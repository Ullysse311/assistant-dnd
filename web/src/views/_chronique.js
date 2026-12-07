/* Chronique du personnage (2.8, J7) : textes et rendu des lignes de la frise, partagés par l'écran « Chronique »
   (chronique.js), la section de la fiche, le Panthéon, le livre de campagne (annexe) et la fiche imprimable.
   Les lignes viennent du serveur (GET …/characters/:id/chronicle, server/services/chronicle.js), déjà filtrées selon
   le partage de la fiche et les modules allumés ; ici on ne fait que les écrire dans la langue de l'interface.
   Sans DOM : testé par test/web/chronique.test.js avec un faux ctx { t, th, esc, icon, lang, termText, fmtDate, fmtNum }. */
import { P } from '../core/icons.js';
import { distinctionText } from '../../../shared/recap.js';
import { describe as calDescribe, DEFAULT as CAL } from '../../../shared/calendar.js';
import { CLASSES } from '../../../shared/rules/classes.js';
import { gameDateParts } from './_wikilib.js';

// dessins propres à la chronique (mêmes tracés que la stèle du Panthéon, le trophée et le laurier du bilan)
Object.assign(P, {
  chrTomb: 'M6 21V10a6 6 0 0 1 12 0v11M4 21h16M12 8v6M9.5 10.5h5',
  chrTrophy: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8M9 17h6',
  chrLaurel: 'M12 21v-5M8.5 4.5C5.8 7 5.3 11.6 8 15.5M15.5 4.5c2.7 2.5 3.2 7.1.5 11M5.4 8.6c1.4 0 2.6.8 3.1 2M18.6 8.6c-1.4 0-2.6.8-3.1 2M5.6 13.4c1.3-.4 2.7 0 3.6 1.1M18.4 13.4c-1.3-.4-2.7 0-3.6 1.1M8 18.5c1.2-1.4 2.5-2.2 4-2.5 1.5.3 2.8 1.1 4 2.5',
  chrRoad: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
});

/** Icône de chaque sorte de ligne. */
export const KIND_ICON = {
  created: 'feather', expedition: 'map', session: 'calendar', combat: 'sword', fall: 'heart', level: 'star', item: 'spark', gift: 'gift',
  xp: 'up', distinction: 'chrLaurel', achievement: 'chrTrophy', downtime: 'hourglass', retired: 'moon', death: 'chrTomb', manual: 'edit', deed: 'star',
};
/** Ordre des compteurs du bandeau (les nuls ne sont pas montrés). */
export const COUNT_KEYS = ['outings', 'levels', 'items', 'defeated', 'falls', 'distinctions', 'achievements', 'gifts', 'downtime', 'manual'];

export const chronicleKey = (ctx, id) => ctx.path(`/characters/${id}/chronicle`);
export const chronicleHref = (ctx, id) => ctx.href({ cid: ctx.cid, view: 'chronique', id: id || undefined });

/** Compteurs non nuls, dans l'ordre : [{ k, n, text }]. */
export function countsList(ctx, counts) {
  const c = counts && typeof counts === 'object' ? counts : {};
  return COUNT_KEYS.filter((k) => Number(c[k]) > 0).map((k) => ({ k, n: Number(c[k]), text: ctx.t(`chr.c.${k}`, { n: Number(c[k]) }) }));
}

/** Date en jeu lisible : calendrier du MJ (ou celui par défaut), jour du temps du monde, ou texte libre. */
export function gameText(ctx, game) {
  if (!game || typeof game !== 'object') return '';
  if (game.text) return String(game.text);
  if (Number.isFinite(Number(game.day)) && game.year == null) return ctx.t('chr.gameDay', { n: Math.trunc(Number(game.day)) + 1 });
  const cal = ctx.campaign?.settings?.calendar;
  const custom = cal && Array.isArray(cal.months) && cal.months.length;
  let p = null;
  try { p = gameDateParts(game, custom ? cal : CAL, calDescribe); } catch (e) { p = null; }
  if (!p) return '';
  const era = custom && cal.era ? ` ${cal.era}` : '';
  if (p.kind === 'text') return p.text;
  if (p.kind === 'festival') return ctx.t('wiki.cal.festival', { name: p.name, day: p.day, year: p.year }) + era;
  return ctx.t('wiki.cal.date', { day: p.day, month: custom ? p.monthName : ctx.t('wiki.cal.month', { n: p.month + 1 }), year: p.year }) + era;
}

/** Date réelle d'une ligne (jour seulement ; une ligne écrite à la main garde le jour choisi par son joueur). */
export function whenText(ctx, f) {
  if (f?.date && /^\d{4}-\d{2}-\d{2}$/.test(f.date)) return ctx.fmtDate(`${f.date}T12:00:00`, 'medium');
  return f?.at ? ctx.fmtDate(f.at, 'medium') : ctx.t('chr.undated');
}

const pick = (o, lang) => (o && typeof o === 'object' ? String(o[lang] || o.fr || o.en || '') : String(o || ''));
const qtyName = (name, qty) => (Number(qty) > 1 ? `${name} ×${Number(qty)}` : name);
const className = (ctx, id) => { const c = CLASSES[id]; return c ? ctx.termText(c.en, c.fr) : ''; };
/** Classes et niveaux d'un personnage (en-tête de la chronique) : « Rogue (Roublard) 3 / Fighter (Guerrier) 1 ». */
export const classLineOf = (ctx, c) => (Array.isArray(c?.classes) ? c.classes : []).map((x) => [className(ctx, x.id) || String(x.id || ''), x.level].filter(Boolean).join(' ')).join(' / ');

/** Titre et précision d'une ligne (texte brut, à échapper) : { title, sub }. */
export function lineText(ctx, f) {
  const t = ctx.t;
  const L = ctx.lang === 'en' ? 'en' : 'fr';
  const join = (...a) => a.filter(Boolean).join(' · ');
  switch (f?.kind) {
    case 'created': return { title: t('chr.k.created'), sub: f.level ? t('chr.created.level', { n: f.level }) : '' };
    case 'expedition': return { title: f.title || t('chr.k.expedition'), sub: join(t('chr.k.expedition'), f.goal, f.number ? t('chr.sessionN', { n: f.number }) : '', f.open ? t('chr.exp.open') : '') };
    case 'session': return { title: f.title || (f.number ? t('chr.sessionN', { n: f.number }) : t('chr.k.session')), sub: join(f.title && f.number ? t('chr.sessionN', { n: f.number }) : t('chr.k.session'), f.live ? t('chr.live') : '') };
    case 'combat': {
      const list = (Array.isArray(f.defeated) ? f.defeated : []).map((d) => (Number(d.n) > 1 ? `${Number(d.n)} × ${d.name}` : String(d.name || ''))).filter(Boolean).join(', ');
      return { title: f.name || t('chr.k.combat'), sub: join(list ? t('chr.defeated', { list }) : '', f.rounds ? t('chr.rounds', { n: f.rounds }) : '') };
    }
    case 'fall': return { title: t('chr.k.fall'), sub: f.damage ? t('chr.fall.dmg', { n: f.damage }) : '' };
    case 'level': {
      const cls = f.classId ? className(ctx, f.classId) : '';
      return { title: t('chr.k.level', { n: f.level }), sub: cls ? `${cls}${f.classLevel ? ` ${f.classLevel}` : ''}` : '' };
    }
    case 'item': return { title: qtyName(pick(f.name, L) || t('chr.k.item'), f.qty), sub: f.source === 'loot' && f.lootTitle ? join(t('chr.k.item'), t('chr.item.loot', { title: f.lootTitle })) : t('chr.k.item') };
    case 'gift': return { title: qtyName(pick(f.name, L) || t('chr.k.gift'), f.qty), sub: join(t('chr.k.gift'), f.from ? t('chr.gift.from', { name: f.from }) : '') };
    case 'xp': return { title: t('chr.k.xp', { n: ctx.fmtNum(f.amount) }), sub: join(f.reason, f.gm ? t('chr.xp.gm') : '') };
    case 'distinction': {
      const d = distinctionText({ id: f.id, n: f.n, avg: f.avg, who: (Array.isArray(f.who) ? f.who : []).map((name) => ({ name })) }, L);
      const title = d.title && !d.title.startsWith('recap.') ? d.title : t('chr.k.distinction');
      return { title, sub: join(t('chr.k.distinction'), d.text && !d.text.startsWith('recap.') ? d.text : '') };
    }
    case 'achievement': return { title: f.title || t('chr.k.achievement'), sub: join(t('chr.k.achievement'), f.detail) };
    case 'downtime': return { title: pick(f.title, L) || t('chr.k.downtime'), sub: join(t('chr.k.downtime'), f.days ? t('chr.downtime.days', { n: f.days }) : '', f.progress ? t('chr.downtime.progress') : '') };
    case 'retired': return { title: t('chr.k.retired'), sub: '' };
    case 'death': return { title: t('chr.k.death'), sub: '' };
    case 'manual': return { title: String(f.text || ''), sub: '' };
    case 'deed': return { title: String(f.text || ''), sub: t('chr.k.deed') };
    default: return { title: String(f?.kind || ''), sub: '' };
  }
}

/** Lignes à plat (chapitre puis ses lignes), pour l'impression : [{ f, depth }]. */
export function flatLines(items) {
  const out = [];
  for (const f of Array.isArray(items) ? items : []) {
    out.push({ f, depth: 0 });
    for (const c of Array.isArray(f.children) ? f.children : []) out.push({ f: c, depth: 1 });
  }
  return out;
}

/** Dernières lignes (les plus récentes d'abord, chapitres et lignes rangées dedans confondus). */
export function lastLines(items, n = 3) {
  return flatLines(items).map((x) => x.f).filter((f) => f.at || f.date).reverse().slice(0, n);
}

/** Bandeau des compteurs (puces). */
export function countsHtml(ctx, counts, { cls = '' } = {}) {
  const list = countsList(ctx, counts);
  // des étiquettes, pas des boutons (pas de classe « chip » : rien à toucher)
  return list.length ? `<ul class="chr-counts${cls ? ` ${cls}` : ''}" data-key="chr-counts">${list.map((x) => `<li class="chr-chip" data-key="cc-${x.k}">${ctx.esc(x.text)}</li>`).join('')}</ul>` : '';
}

/**
 * Une ligne de la frise. o.owner : boutons du joueur (légende, masquer ; modifier, retirer pour une ligne écrite) ;
 * o.links : liens (rapport d'expédition) ; o.print : sans bouton ni lien.
 */
export function lineHtml(ctx, f, o = {}) {
  const { esc } = ctx;
  const { title, sub } = lineText(ctx, f);
  const game = gameText(ctx, f.game);
  const kids = Array.isArray(f.children) && f.children.length && !o.flat ? `<ul class="chr-kids">${f.children.map((c) => lineHtml(ctx, c, { ...o, child: true })).join('')}</ul>` : '';
  const report = !o.print && f.reportId ? `<a class="chr-link" href="${esc(ctx.href({ cid: ctx.cid, view: 'e', id: f.reportId }))}">${ctx.icon('scroll')}<span>${ctx.th('chr.report')}</span></a>` : '';
  const more = o.owner && !o.print ? `<button type="button" class="iconbtn chr-more" data-a="chr-line" data-k="${esc(f.key)}" aria-haspopup="dialog" aria-label="${ctx.th('chr.line.menu', { title: title.slice(0, 80) })}" title="${ctx.th('chr.line.menuShort')}">${ctx.icon('more')}</button>` : '';
  return `<li class="chr-it k-${esc(f.kind)}${o.child ? ' child' : ''}" data-key="ch-${esc(f.key)}">
    <span class="chr-dot" aria-hidden="true">${ctx.icon(KIND_ICON[f.kind] || 'feather')}</span>
    <div class="chr-body"><p class="chr-when"><time${f.at ? ` datetime="${esc(String(f.date || f.at).slice(0, 10))}"` : ''}>${esc(whenText(ctx, f))}</time>${game ? `<span class="chr-game">${esc(game)}</span>` : ''}</p>
      <p class="chr-t">${esc(title)}</p>${sub ? `<p class="chr-s">${esc(sub)}</p>` : ''}
      ${f.legend ? `<p class="chr-legend"><span class="sr">${ctx.th('chr.legendSr')} </span>${esc(f.legend)}</p>` : ''}${report}</div>${more}${kids}</li>`;
}

/** La frise entière (liste ordonnée). */
export function timelineHtml(ctx, items, o = {}) {
  const list = Array.isArray(items) ? items : [];
  return `<ol class="chr-line${o.print ? ' print' : ''}" data-key="chr-line">${list.map((f) => lineHtml(ctx, f, o)).join('')}</ol>`;
}

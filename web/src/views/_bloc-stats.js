/* Bloc de statistiques d'un monstre et petites aides de mise en forme des fiches de règles (sorti de regles.js en 3.1,
   lot 7, IA1) : module PUR (aucun DOM, aucun réseau, aucun état), utilisé par l'écran Règles, le bestiaire de la base
   commune, la recherche et la vue MCP Apps « bloc-stats » du connecteur Claude. ctx fournit esc, lang, prefs.termsStyle,
   term(en, fr, { bold }), fmtNum et md. */
import { ABILITIES } from '../../../shared/i18n-terms.js';
import { texte, vfOf } from '../../../shared/srd-fr.js';

export const fmtCr = (cr) => (cr === 0.125 ? '1/8' : cr === 0.25 ? '1/4' : cr === 0.5 ? '1/2' : String(cr));
export const modOf = (n) => { const m = Math.floor((Number(n) - 10) / 2); return (m >= 0 ? '+' : '−') + Math.abs(m); };
/** Paires [nom, texte] ou objets { n, d } → liste de paragraphes « **Nom.** texte ». */
export const blocks = (ctx, arr) => (Array.isArray(arr) ? arr : []).map((x) => (Array.isArray(x) ? { n: x[0], d: x[1] } : x)).filter((x) => x && (x.n || x.d))
  .map((x) => `<div class="ou-trait"><div class="prose">${ctx.md(x.n ? `**${String(x.n).replace(/\*/g, '')}.** ${x.d || ''}` : String(x.d || ''))}</div></div>`).join('');
export const L = (ctx, en, fr) => ctx.term(en, fr, { bold: false });
export const kv = (ctx, items) => `<dl class="ou-kv">${items.filter(([, v]) => v !== '' && v != null && v !== false).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;

/**
 * Bloc de statistiques d'un monstre (aussi utilisé par le bestiaire de la base commune et la vue MCP Apps). 4.0 : un
 * lecteur en français lit le texte officiel du SRD français quand la fiche le porte (x.vf : type, vitesse, sens, langues,
 * résistances, traits, actions…) ; les nombres restent ceux des données.
 */
export function monsterBody(ctx, x) {
  const { esc } = ctx;
  const vf = vfOf(ctx.lang, x);
  const T = (k) => texte(ctx.lang, x, k);
  const abil = ABILITIES.map((a, i) => `<div><dt>${esc(ctx.lang === 'en' ? a.abbr.en : (ctx.prefs.termsStyle === 'french' ? a.abbr.fr : a.abbr.en))}</dt><dd>${esc(x.ab?.[i] ?? '—')} <span class="small muted">(${esc(modOf(x.ab?.[i] ?? 10))})</span></dd></div>`).join('');
  const sec = (en, fr, k) => { const arr = T(k); return Array.isArray(arr) && arr.length ? `<h3 class="ou-h4">${L(ctx, en, fr)}</h3>${blocks(ctx, arr)}` : ''; };
  return `${vf?.ty ? `<p class="ou-sub" lang="fr">${esc(vf.ty)}</p>` : `<p class="ou-sub" lang="en">${esc(x.sz)} ${esc(x.ty)}, ${esc(x.al)}</p>`}
    <div class="ou-statblock">
    ${kv(ctx, [[L(ctx, 'Armor Class', 'Classe d’armure'), esc(x.ac)], [L(ctx, 'Hit Points', 'Points de vie'), `${esc(x.hp)} <span class="small muted">(${esc(x.hd)})</span>`], [L(ctx, 'Speed', 'Vitesse'), esc(T('spd'))],
      [L(ctx, 'Challenge Rating', 'Facteur de puissance'), `${esc(fmtCr(x.cr))} <span class="small muted">(${esc(ctx.fmtNum(x.xp))} XP · ${L(ctx, 'PB', 'BM')} +${esc(x.pb)})</span>`]])}
    <dl class="ou-abil">${abil}</dl>
    ${kv(ctx, [[L(ctx, 'Saving Throws', 'Jets de sauvegarde'), esc(x.sv)], [L(ctx, 'Skills', 'Compétences'), esc(T('sk'))], [L(ctx, 'Vulnerabilities', 'Vulnérabilités'), esc(T('vul'))], [L(ctx, 'Resistances', 'Résistances'), esc(T('res'))],
      [L(ctx, 'Immunities', 'Immunités'), esc(vf?.imm || [x.imm, x.ci].filter(Boolean).join(' ; '))], [L(ctx, 'Senses', 'Sens'), esc(T('sen'))], [L(ctx, 'Languages', 'Langues'), esc(T('lng'))],
      [L(ctx, 'Gear', 'Équipement'), esc(vf?.gear || '')]])}
    <div lang="${vf ? 'fr' : 'en'}">${sec('Traits', 'Traits', 'tr')}${sec('Actions', 'Actions', 'ac_')}${sec('Bonus Actions', 'Actions bonus', 'ba')}${sec('Reactions', 'Réactions', 're')}${sec('Legendary Actions', 'Actions légendaires', 'la')}</div></div>`;
}

/* 3.1 (lot 7, IA1) : rendu PUR des vues MCP Apps (aucun DOM : testé par test/web/mcp-apps.test.js). Chaque fonction
   reçoit la projection du résultat de l'outil (_meta["grimoire/vue"].donnees, server/mcp/apps.js) et rend du HTML où
   toute donnée passe par esc() (ou md(), qui échappe d'abord). Classes mv-* : web/src/mcp-apps/vues.css ; classes de
   l'appli reprises : ou-* (bloc de statistiques, styles/outils.css), ct-* (carte, styles/cartes.css). */
import { esc, t, th, sgn, nb, langue } from './_commun.js';
import { md } from '../core/util.js';
import { monsterBody } from '../views/_bloc-stats.js';
import { mapSvg, modelOf } from '../views/_carte-render.js';
import { pollSummary } from '../views/_sondage-logic.js';

const jauge = (cur, max) => (max > 0 && cur != null ? Math.max(0, Math.min(100, Math.round((cur / max) * 100))) : 0);
const niveauPv = (p) => (p > 50 ? 'ok' : p > 25 ? 'warn' : 'bad');
const etats = (liste) => (liste?.length ? `<ul class="mv-puces" aria-label="${th('mar.fiche.etats')}">${liste.map((c) => `<li class="mv-puce">${esc(c)}</li>`).join('')}</ul>` : '');
const bloc = (titre, corps) => (corps ? `<section class="mv-bloc"><h2 class="mv-h2">${esc(titre)}</h2>${corps}</section>` : '');

// ------------------------------------------------------------------------------------------------ fiche
/** @param {any} c projection de get_character */
export function rendreFiche(c) {
  if (!c) return '';
  const sous = [c.species, c.classes].filter(Boolean).map(esc).join(' · ');
  const qui = [c.mine ? th('mar.fiche.tien') : c.owner ? th('mar.fiche.joueur', { name: c.owner }) : '', c.status ? esc(c.status) : ''].filter(Boolean).join(' · ');
  const tete = `<header class="mv-tete"><h1 class="mv-titre">${esc(c.name)}</h1>${sous ? `<p class="mv-sous">${sous}</p>` : ''}${qui ? `<p class="mv-qui">${qui}</p>` : ''}</header>`;
  if (c.access === 'name') return `${tete}<p class="mv-note">${th('mar.fiche.nomSeul')}</p>`;
  if (!c.hp && !c.abilities?.length) {
    return `${tete}${c.hpState ? `<p>${th('mar.fiche.sante', { s: c.hpState })}</p>` : ''}${etats(c.conditions)}<p class="mv-note">${th('mar.fiche.etatSeul')}</p>`;
  }
  const p = c.hp ? jauge(c.hp.current, c.hp.max) : 0;
  const pv = c.hp ? `<div class="mv-pv" role="group" aria-label="${th('mar.fiche.pv')}"><div class="mv-pv-chiffres"><span class="mv-libelle">${th('mar.fiche.pv')}</span> <b class="mv-gros">${esc(c.hp.current ?? '?')}</b> / ${esc(c.hp.max ?? '?')}${c.hp.temp ? ` <span class="mv-temp">${th('mar.fiche.temp', { n: c.hp.temp })}</span>` : ''}</div><div class="mv-jauge" aria-hidden="true"><i class="mv-jauge-${niveauPv(p)}" style="width:${p}%"></i></div></div>` : '';
  const cle = (lib, val) => (val == null ? '' : `<div class="mv-cle"><dt>${esc(lib)}</dt><dd>${esc(val)}</dd></div>`);
  const cles = `<dl class="mv-cles">${cle(t('mar.fiche.ca'), c.ac)}${cle(t('mar.fiche.init'), c.initiative == null ? null : sgn(c.initiative))}${cle(t('mar.fiche.vitesse'), c.speed)}${cle(t('mar.fiche.bm'), c.pb == null ? null : sgn(c.pb))}${cle(t('mar.fiche.passive'), c.passive)}</dl>`;
  const caracs = (c.abilities || []).length ? `<ul class="mv-caracs">${c.abilities.map((a) => `<li class="mv-carac${a.prof ? ' mv-maitrise' : ''}" title="${esc(a.name)}"><span class="mv-abbr">${esc(a.abbr)}</span><b class="mv-score">${esc(a.score ?? '—')}</b><span class="mv-mod">${esc(sgn(a.mod))}</span><span class="mv-sauv">${th('mar.fiche.sauv', { n: sgn(a.save) })}${a.prof ? ' ●' : ''}</span></li>`).join('')}</ul>` : '';
  const comp = (c.skills || []).length ? `<ul class="mv-liste mv-colonnes">${c.skills.map((s) => `<li><span>${esc(s.name)}${s.prof === 2 ? ` <abbr class="mv-prof" title="${th('mar.fiche.expertise')}">●●</abbr>` : s.prof ? ` <abbr class="mv-prof" title="${th('mar.fiche.maitrise')}">●</abbr>` : ''}</span><b>${esc(sgn(s.bonus))}</b></li>`).join('')}</ul>` : '';
  const atk = (c.attacks || []).length ? `<ul class="mv-liste">${c.attacks.map((a) => `<li><span>${esc(a.name)}${a.mastery ? ` <span class="mv-discret">(${esc(a.mastery)})</span>` : ''}</span><b>${esc(sgn(a.toHit))} · ${esc(a.damage)}</b></li>`).join('')}</ul>` : '';
  const empl = [...(c.slots || []).map((s) => `<li class="mv-empl"><span>${th('mar.fiche.niveau', { n: s.level })}</span><b>${esc(s.available)}/${esc(s.max)}</b></li>`), ...(c.pact ? [`<li class="mv-empl"><span>${th('mar.fiche.pacte', { n: c.pact.level })}</span><b>${esc(c.pact.available)}/${esc(c.pact.max)}</b></li>`] : [])].join('');
  const sorts = c.spellDc != null || empl ? `<p class="mv-ligne">${c.spellDc != null ? th('mar.fiche.dd', { n: c.spellDc }) : ''}${c.spellAttack != null ? ` · ${th('mar.fiche.attaqueSort', { n: sgn(c.spellAttack) })}` : ''}</p>${empl ? `<ul class="mv-empls">${empl}</ul>` : ''}` : '';
  const res = (c.resources || []).length ? `<ul class="mv-liste">${c.resources.map((r) => `<li><span>${esc(r.name)}</span><b>${esc(r.left)}/${esc(r.max)}</b></li>`).join('')}</ul>` : '';
  const xp = c.xp ? `<p class="mv-ligne">${c.xp.next != null ? th('mar.fiche.xpNext', { total: nb(c.xp.total), next: nb(c.xp.next) }) : th('mar.fiche.xp', { total: nb(c.xp.total) })}</p>` : '';
  const ep = c.exhaustion ? [t('mar.fiche.epuisement', { n: c.exhaustion })] : [];
  return `${tete}${pv}${cles}${etats([...(c.conditions || []), ...ep])}${bloc(t('mar.fiche.caracs'), caracs)}${bloc(t('mar.fiche.attaques'), atk)}${bloc(t('mar.fiche.sorts'), sorts)}${bloc(t('mar.fiche.ressources'), res)}${bloc(t('mar.fiche.competences'), comp)}${xp}`;
}

// ------------------------------------------------------------------------------------------------ combat
/** @param {any} d projection de get_combat */
export function rendreCombat(d) {
  const cb = d?.combat;
  if (!cb) return `<p class="mv-note">${th('mar.combat.aucun')}</p>`;
  const tour = cb.current ? th('mar.combat.tour', { name: cb.current }) : cb.order.length ? th('mar.combat.tourCache') : '';
  const ligne = (c) => {
    const p = c.hp ? jauge(c.hp.current, c.hp.max) : null;
    const pv = c.hp ? `<span class="mv-cbt-pv">${th('mar.combat.pv', { cur: c.hp.current ?? '?', max: c.hp.max ?? '?' })}${c.hp.temp ? ` ${th('mar.fiche.temp', { n: c.hp.temp })}` : ''}</span><span class="mv-jauge mv-jauge-fine" aria-hidden="true"><i class="mv-jauge-${niveauPv(p)}" style="width:${p}%"></i></span>` : c.hpState ? `<span class="mv-cbt-pv">${esc(c.hpState)}</span>` : '';
    return `<li class="mv-cbt${c.current ? ' mv-tour' : ''}${c.mine ? ' mv-mien' : ''}"${c.current ? ' aria-current="true"' : ''}><span class="mv-cbt-init">${th('mar.combat.init', { n: c.init ?? '?' })}</span><span class="mv-cbt-nom">${c.current ? '▶ ' : ''}${esc(c.name)}${c.mine ? ` <span class="mv-discret">(${th('mar.combat.tien')})</span>` : ''}</span>${pv}${etats(c.conditions)}</li>`;
  };
  return `<header class="mv-tete"><h1 class="mv-titre">${th('mar.combat.titre', { name: cb.name || '', n: cb.round })}</h1>${tour ? `<p class="mv-sous">${tour}</p>` : ''}</header><ol class="mv-ordre" aria-label="${th('mar.combat.ordre')}">${cb.order.map(ligne).join('')}</ol>`;
}

// ------------------------------------------------------------------------------------------------ carte
/** @param {any} d projection de get_map */
export function rendreCarte(d) {
  if (!d) return '';
  if (Array.isArray(d.maps)) {
    return `<p class="mv-note">${th('mar.carte.choisir')}</p>${d.maps.length ? bloc(t('mar.carte.liste'), `<ul class="mv-liste">${d.maps.map((m) => `<li><span>${esc(m.title)}</span></li>`).join('')}</ul>`) : ''}`;
  }
  const m = modelOf({ id: 'vue', data: d.data });
  const tete = `<header class="mv-tete"><h1 class="mv-titre">${esc(d.title)}</h1><p class="mv-sous">${th(d.mode === 'full' ? 'mar.carte.vueMj' : 'mar.carte.vueJoueurs')}${d.pins?.length ? ` · ${th('mar.carte.reperes', { n: d.pins.length })}` : ''}</p></header>`;
  if (!m) return `${tete}<p class="mv-note">${th('mar.carte.sansGrille')}</p>`;
  const svg = mapSvg(m, { key: 'mv', view: d.mode === 'full' ? 'full' : 'player', showGm: d.mode === 'full', lang: langue(), attrs: `role="img" aria-label="${th('mar.carte.dessin', { title: d.title })}"` });
  const pins = (d.pins || []).map((p) => `<i class="mv-repere" style="left:${(p.x * 100).toFixed(2)}%;top:${(p.y * 100).toFixed(2)}%" title="${esc(p.title)}"></i>`).join('');
  return `${tete}<div class="mv-carte" style="aspect-ratio:${m.width} / ${m.height}">${svg}${pins}</div>`;
}

// ------------------------------------------------------------------------------------------------ sondage
/**
 * @param {any} d projection de get_poll @param {{ confirmer?: number|null, envoi?: boolean, message?: string, peutVoter?: boolean }} [ui]
 */
export function rendreSondage(d, ui = {}) {
  const p = d?.poll || d?.polls?.[0] || null;
  if (!p) return `<p class="mv-note">${th('mar.sondage.aucun')}</p>`;
  const etat = [p.open ? t('mar.sondage.ouvert') : t('mar.sondage.ferme'), p.secret ? t('mar.sondage.secret') : t('mar.sondage.mainLevee'), t('mar.sondage.votes', { n: p.total })].map(esc).join(' · ');
  const mien = p.mine != null ? p.options.find((o) => o.n === p.mine) : null;
  const ligne = (o) => {
    const gagne = !p.open && (p.winners || []).includes(o.n);
    const voters = !p.secret && Array.isArray(o.voters) && o.voters.length ? `<span class="mv-discret">${esc(o.voters.join(', '))}</span>` : '';
    const bouton = p.open && ui.peutVoter && !ui.envoi && p.mine !== o.n ? `<button type="button" class="mv-bouton" data-a="voter" data-n="${esc(o.n)}">${th('mar.sondage.voter', { label: o.label })}</button>` : '';
    return `<li class="mv-option${gagne ? ' mv-gagne' : ''}${p.mine === o.n ? ' mv-mien' : ''}"><div class="mv-option-tete"><span class="mv-option-nom">${esc(o.n)}. ${esc(o.label)}</span><b>${esc(o.count)} · ${esc(o.pct)} %</b></div><span class="mv-jauge" aria-hidden="true"><i class="mv-jauge-ok" style="width:${Math.max(0, Math.min(100, Number(o.pct) || 0))}%"></i></span>${voters}${bouton}</li>`;
  };
  const choisi = ui.confirmer != null ? p.options.find((o) => o.n === ui.confirmer) : null;
  const confirmation = choisi ? `<div class="mv-confirmer" role="alertdialog" aria-label="${th('mar.sondage.confirmer', { label: choisi.label })}"><p>${th('mar.sondage.confirmer', { label: choisi.label })}</p><div class="mv-rang"><button type="button" class="mv-bouton mv-plein" data-a="confirmer" data-n="${esc(choisi.n)}">${th('mar.sondage.oui')}</button><button type="button" class="mv-bouton" data-a="renoncer">${th('mar.sondage.non')}</button></div></div>` : '';
  const pied = [mien ? th('mar.sondage.tonVote', { label: mien.label }) : '', !p.open ? th('mar.sondage.ferme') + ' — ' + esc(pollSummary(p, t)) : '', p.open && !ui.peutVoter ? th('mar.sondage.horsHote') : ''].filter(Boolean).map((x) => `<p class="mv-ligne">${x}</p>`).join('');
  return `<header class="mv-tete"><h1 class="mv-titre">${esc(p.question)}</h1><p class="mv-sous">${etat}</p></header><ol class="mv-options">${p.options.map(ligne).join('')}</ol>${confirmation}${ui.envoi ? `<p class="mv-note">${th('mar.sondage.envoi')}</p>` : ''}${ui.message ? `<p class="mv-note" role="status">${esc(ui.message)}</p>` : ''}${pied}`;
}

// ------------------------------------------------------------------------------------------------ fiche de règles
/** Contexte d'affichage attendu par monsterBody (comme celui de l'appli : termes selon la préférence du compte). */
export function ctxRegles(style) {
  const lang = langue();
  const term = (en, fr) => (lang === 'en' || style === 'english' || !fr || fr === en ? esc(en) : style === 'french' ? esc(fr) : `${esc(en)} (${esc(fr)})`);
  return { esc, lang, prefs: { termsStyle: style || 'bilingual' }, term, fmtNum: nb, md: (s) => md(s) };
}
/**
 * @param {any} d projection de srd_get @param {string} [texte] texte de l'outil (fiches autres que les monstres)
 * @param {string} [style] préférence des termes de jeu
 */
export function rendreRegle(d, texte = '', style = 'bilingual') {
  if (!d) return '';
  const it = d.item || {};
  const nom = langue() === 'en' || !it.fr || it.fr === it.n ? it.n : style === 'french' ? it.fr : `${it.n} (${it.fr})`;
  const marques = [d.homebrew ? th('mar.regle.maison') : '', d.hidden ? th('mar.regle.masque') : ''].filter(Boolean).map((x) => `<p class="mv-note">${x}</p>`).join('');
  if (d.kind === 'monstre' && !d.statsHidden && it.n) return `<header class="mv-tete"><h1 class="mv-titre">${esc(nom)}</h1></header>${monsterBody(ctxRegles(style), it)}${marques}`;
  if (d.statsHidden) return `<header class="mv-tete"><h1 class="mv-titre">${esc(nom || '')}</h1></header><p class="mv-note">${th('mar.regle.cache')}</p>`;
  // autre fiche de règles : le texte de l'outil, mis en forme (Markdown échappé)
  return `${texte ? `<div class="prose mv-prose">${md(texte)}</div>` : ''}${marques}`;
}

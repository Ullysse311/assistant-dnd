// La Forge (QA12) : rapport d'un passage, en Markdown (forge-rapport/rapport.md) et en page HTML autonome
// (forge-rapport/rapport.html : aucune ressource extérieure, aucun script). Le rapport passe devant Julien avant une
// version : porte, couches, chiffres, régressions par rapport au rapport précédent, problèmes, cas en attente,
// éléments non couverts et captures changées (QA9).
import { NOMS_NIVEAUX, DUREES_VISEES } from './lanceur.mjs';
import { GENRES, NOMS_GENRES } from './inventaire.mjs';

const ETATS = { ok: '✓ vert', echec: '✗ échec', delai: '✗ délai dépassé', ignoree: '– non lancée', absente: '○ absente' };
const duree = (s) => (s == null ? '' : s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, '0')} s`);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mdCell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');

/** Chiffres résumés d'une étape (les plus parlants d'abord, au plus `n`). */
export function chiffresResumes(e, n = 6) {
  const c = e.chiffres || {};
  if (e.code === 'QA1') return [['éléments', c.elements], ['cas', c.cas], ['couverts', c.couverts], ['non couverts', c.non_couverts], ['en attente', c.en_attente]].filter(([, v]) => v != null);
  if (e.code === 'UNIT') return [['tests', c.tests], ['réussis', c.pass], ['échecs', c.fail], ['sautés', c.skipped], ['fichiers', c.fichiers]].filter(([, v]) => v != null);
  if (e.code === 'QA2') return [['contrôles', c.controles], ['verts', c.controles_ok], ['problèmes', c.problemes], ['suspects HTML', c['html.suspects']], ['erreurs de lint', c['lint.erreurs']]].filter(([, v]) => v != null);
  if (e.code === 'E2E') return [['réussis', c.reussis], ['échecs', c.echecs], ['ignorés', c.ignores]].filter(([, v]) => v != null);
  return Object.entries(c).filter(([, v]) => typeof v === 'number').slice(0, n);
}
const nomDe = (e) => (typeof e.nom === 'string' ? e.nom : e.nom?.fr || e.code);
const catalogueDe = (r) => r.etapes.find((e) => e.code === 'QA1')?.details?.catalogue || null;
const capturesDe = (r) => r.etapes.flatMap((e) => (e.details?.captures || []).map((c) => ({ ...c, code: e.code })));
/** 4.3 (QA13, Nuit) : audit des dépendances et revue OAuth du connecteur (details.entretien de la couche), ou null. */
export function entretienDe(r) {
  const e = r.etapes.find((x) => x.code === 'QA13');
  return e?.details?.entretien ? { ...e.details.entretien, avertissements: e.avertissements || [] } : null;
}
const GRAV = { critical: 'critique', high: 'haute', moderate: 'moyenne', low: 'basse', info: 'info' };
const comptesAudit = (a) => Object.entries(a?.compte || {}).filter(([, n]) => n).map(([g, n]) => `${n} ${GRAV[g] || g}`).join(', ') || 'aucune';

/** 4.3 (Forge express) : déroulé d'un passage en parallèle (une ligne par tâche : début, fin, poids), ou []. */
export function deroule(r) {
  const p = r.parallele;
  if (!p || !(p.coeurs > 1) || !p.chronologie?.length) return [];
  return [...p.chronologie].sort((a, b) => a.debut - b.debut || String(a.id).localeCompare(String(b.id))).map((c) => ({ ...c, nom: String(c.id).replace(/:calme$/, ' (seule)') }));
}

// ---------------------------------------------------------------- Markdown
export function rapportMarkdown(r) {
  const L = [];
  L.push(`# Rapport de la Forge — niveau ${NOMS_NIVEAUX[r.niveau] || r.niveau}`, '');
  L.push(`- Date : ${r.date} · durée ${duree(r.duree)} (visée : moins de ${duree(DUREES_VISEES[r.niveau])})`);
  L.push(`- Branche : \`${r.branche || '?'}\` · commit \`${r.commit || '?'}\` · base \`${r.base}\``);
  if (r.demandees) L.push(`- Passage partiel : ${r.demandees.join(', ')}`);
  L.push(`- **Porte de version : ${r.porte.evaluee ? (r.porte.verte ? 'VERTE' : 'ROUGE') : 'non évaluée'}**${r.porte.raisons.length ? ` (${r.porte.raisons.join(' ; ')})` : ''}`, '');
  L.push('## Couches et étapes', '', '| Code | Nom | État | Durée | Chiffres |', '| --- | --- | --- | --- | --- |');
  for (const e of r.etapes) L.push(`| ${e.code} | ${mdCell(nomDe(e))} | ${ETATS[e.etat] || e.etat}${e.note ? ` (${mdCell(e.note)})` : ''} | ${duree(e.duree)} | ${mdCell(chiffresResumes(e).map(([k, v]) => `${k} ${v}`).join(' · '))} |`);
  for (const a of r.absentes) L.push(`| ${a.code} | ${mdCell(a.nom)} | ${ETATS.absente} |  |  |`);
  L.push('');
  const dr = deroule(r);
  if (dr.length) {
    L.push(`## Déroulé (${r.parallele.coeurs} cœurs, ${r.parallele.navigateurs} navigateurs pour les scénarios, ${r.parallele.ouvriers} ouvrier(s) de captures)`, '', '| Tâche | Début | Fin | Cœurs |', '| --- | --- | --- | --- |');
    for (const c of dr) L.push(`| ${mdCell(c.nom)} | ${duree(c.debut)} | ${duree(c.fin)} | ${c.poids} |`);
    L.push('');
  }
  L.push('## Régressions', '');
  if (!r.precedent) L.push('Pas de rapport précédent (`forge-rapport/precedent.json`) : rien à comparer.');
  else if (!r.regressions.length) L.push(`Aucune régression par rapport au rapport du ${r.precedent.date} (commit \`${r.precedent.commit || '?'}\`).`);
  else for (const x of r.regressions) L.push(`- ${x.message}`);
  if (r.precedent && r.precedent.niveau !== r.niveau) L.push('', `Le rapport précédent est du niveau ${NOMS_NIVEAUX[r.precedent.niveau] || r.precedent.niveau} : seuls les états et les problèmes sont comparés, pas les chiffres.`);
  L.push('');
  const pb = r.etapes.filter((e) => e.problemes?.length);
  L.push('## Problèmes', '');
  if (!pb.length && !r.erreursCouches?.length) L.push('Aucun.');
  for (const e of pb) { L.push(`### ${e.code} — ${nomDe(e)} (${e.problemes.length})`, ''); for (const p of e.problemes.slice(0, 200)) L.push(`- ${p.message}${p.ou ? ` — \`${p.ou}\`` : ''}`); if (e.problemes.length > 200) L.push(`- … et ${e.problemes.length - 200} autres`); L.push(''); }
  for (const x of r.erreursCouches || []) L.push(`- Couche illisible \`${x.fichier}\` : ${x.message}`);
  L.push('');
  const cat = catalogueDe(r);
  if (cat) {
    L.push('## Catalogue des cas d’usage (QA1)', '', '| Genre | Éléments | Cas | Couverts | Non couverts |', '| --- | --- | --- | --- | --- |');
    for (const g of GENRES) { const x = cat.parGenre[g]; if (x) L.push(`| ${NOMS_GENRES[g].fr} | ${x.elements} | ${x.cas} | ${x.couverts} | ${x.nonCouverts} |`); }
    L.push('', `Traces d’exécution des tests unitaires : ${cat.traces ? `${cat.traces.fichiers} fichiers, npm test du ${cat.traces.date || '?'}${cat.traces.maj ? `, mis à jour le ${cat.traces.maj}` : ''}` : 'absentes (routes comptées d’après le texte des tests)'}.`, '');
    L.push(`### Cas en attente (${cat.enAttente.length})`, '');
    for (const c of cat.enAttente) L.push(`- **${c.titre}** (\`${c.id}\`) : ${c.question}`);
    L.push('', `### Éléments non couverts (${cat.nonCouverts.length})`, '');
    for (const x of cat.nonCouverts) L.push(`- \`${x.cle}\`${x.cas.length ? ` — cas ${x.cas.join(', ')}` : ' — sans cas'}`);
    L.push('');
  }
  const qa2 = r.etapes.find((e) => e.code === 'QA2')?.details?.sousControles;
  if (qa2) {
    L.push('## Contrat statique (QA2)', '', '| Contrôle | État | Problèmes | Durée |', '| --- | --- | --- | --- |');
    for (const s of qa2) L.push(`| ${s.nom} | ${s.ignore ? `– ignoré (${s.ignore})` : s.ok ? '✓' : '✗'} | ${s.problemes} | ${duree(s.duree / 1000)} |`);
    L.push('');
  }
  const ent = entretienDe(r);
  if (ent) {
    // 4.3 : remarques seulement ; la Forge ne met rien à jour et ne corrige rien d'elle-même
    L.push('## Entretien et sécurité (QA13)', '');
    const d = ent.dependances;
    if (d) {
      if (d.erreur) L.push(`- Audit des dépendances impossible : ${mdCell(d.erreur)}`, '');
      else {
        L.push(`- Vulnérabilités : ${comptesAudit(d.audit)} ; en production : ${d.auditProd ? comptesAudit(d.auditProd) : '?'}`, '');
        if (d.audit?.liste?.length) {
          L.push('| Paquet | Gravité | Versions | Avis | Correctif |', '| --- | --- | --- | --- | --- |');
          for (const v of d.audit.liste) L.push(`| ${mdCell(v.paquet)}${v.directe ? ' (directe)' : ''} | ${GRAV[v.gravite] || v.gravite} | ${mdCell(v.versions)} | ${mdCell(v.avis.map((x) => `${x.titre} ${x.url}`).join(' ; ') || `par ${v.par.join(', ')}`)} | ${mdCell(v.correctif)} |`);
          L.push('');
        }
      }
      const maj = (d.obsoletes || []).filter((x) => x.retard === 'majeure');
      L.push(`- Retards : ${maj.length} majeur(s)${maj.length ? ` (${maj.map((x) => `${x.paquet} ${x.actuelle} → ${x.derniere}, ${x.genre}`).join(' ; ')})` : ''}, ${(d.obsoletes || []).length - maj.length} dans la plage de package.json`, '');
    }
    if (ent.oauth) {
      L.push('### Revue du connecteur Claude (OAuth)', '', '| Point | Constat | Vérifié par | Non vérifié | Écarts |', '| --- | --- | --- | --- | --- |');
      for (const p of ent.oauth) L.push(`| ${mdCell(p.sujet)} (${p.statut}) | ${mdCell(p.constat)} | ${mdCell(p.preuves.join(' ; ') || '—')} | ${mdCell(p.manques.join(' ; ') || '—')} | ${mdCell(p.ecarts.join(' ; ') || '—')} |`);
      L.push('');
    }
  }
  const caps = capturesDe(r);
  L.push('## Captures changées (QA9)', '');
  if (!caps.length) L.push(r.etapes.some((e) => e.code === 'QA9') ? 'Aucune capture changée.' : 'QA9 absente : aucune capture comparée.');
  for (const c of caps) L.push(`- ${c.ecran || c.nom || '?'} : avant \`${c.avant}\` · après \`${c.apres}\`${c.diff ? ` · différence \`${c.diff}\`` : ''}`);
  L.push('');
  const av = r.etapes.filter((e) => e.avertissements?.length);
  if (av.length) {
    L.push('## Avertissements', '');
    for (const e of av) for (const a of e.avertissements.slice(0, 100)) L.push(`- ${e.code} : ${a.message}${a.ou ? ` — \`${a.ou}\`` : ''}`);
    L.push('');
  }
  if (r.evolutions?.length) {
    L.push('## Évolution des chiffres', '', '| Couche | Chiffre | Avant | Après |', '| --- | --- | --- | --- |');
    for (const x of r.evolutions.slice(0, 200)) L.push(`| ${x.code} | ${x.cle} | ${x.avant} | ${x.apres} |`);
    L.push('');
  }
  return L.join('\n');
}

// ---------------------------------------------------------------- HTML
const CSS = `
:root{--bg:#faf8f4;--card:#fff;--ink:#1f1a14;--muted:#5d5448;--line:#e3ddd2;--ok:#1d6b3a;--ok-bg:#e3f3e8;--bad:#a32116;--bad-bg:#fbe5e2;--warn:#7a4f00;--warn-bg:#fdf0d5;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
@media (prefers-color-scheme:dark){:root{--bg:#16130f;--card:#201c17;--ink:#f1ebe2;--muted:#b9ae9f;--line:#3a332b;--ok:#7fd69c;--ok-bg:#173823;--bad:#ff9d92;--bad-bg:#47201b;--warn:#f3c66b;--warn-bg:#3d2f12}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:1100px;margin:0 auto;padding:24px 16px 64px}h1{font-size:1.6rem;margin:0 0 4px}h2{font-size:1.2rem;margin:32px 0 8px;border-bottom:1px solid var(--line);padding-bottom:4px}
h3{font-size:1rem;margin:16px 0 6px}.meta{color:var(--muted);margin:0 0 16px}code{font-family:var(--mono);font-size:.88em}
.porte{display:inline-block;padding:8px 14px;border-radius:10px;font-weight:700;margin:8px 0}.verte{background:var(--ok-bg);color:var(--ok)}.rouge{background:var(--bad-bg);color:var(--bad)}.neutre{background:var(--warn-bg);color:var(--warn)}
table{border-collapse:collapse;width:100%;background:var(--card);border:1px solid var(--line);border-radius:8px;overflow:hidden;margin:6px 0 12px}
th,td{text-align:left;padding:6px 10px;border-bottom:1px solid var(--line);vertical-align:top}th{font-size:.85rem;color:var(--muted);font-weight:600}
td.n{text-align:right;font-variant-numeric:tabular-nums}.ok{color:var(--ok);font-weight:600}.echec,.delai{color:var(--bad);font-weight:600}.ignoree,.absente{color:var(--muted)}
ul{margin:4px 0 12px;padding-left:22px}li{margin:2px 0}details{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:6px 12px;margin:6px 0}summary{cursor:pointer;font-weight:600}
.chips span{display:inline-block;margin:0 6px 2px 0;font-size:.85rem;color:var(--muted)}.chips b{color:var(--ink)}
.caps{display:grid;grid-template-columns:1fr 1fr;gap:8px}.caps figure{margin:0}.caps img{max-width:100%;border:1px solid var(--line)}.caps figcaption{font-size:.85rem;color:var(--muted)}
`;
const chips = (e) => `<div class="chips">${chiffresResumes(e).map(([k, v]) => `<span>${esc(k)} <b>${esc(v)}</b></span>`).join('')}</div>`;
const liste = (items, rendu, vide = 'Aucun.') => (items.length ? `<ul>${items.map((x) => `<li>${rendu(x)}</li>`).join('')}</ul>` : `<p>${esc(vide)}</p>`);
const pli = (titre, n, contenu, ouvert = false) => `<details${ouvert ? ' open' : ''}><summary>${esc(titre)} (${n})</summary>${contenu}</details>`;

export function rapportHtml(r) {
  const P = r.porte;
  const classePorte = !P.evaluee ? 'neutre' : P.verte ? 'verte' : 'rouge';
  const textePorte = !P.evaluee ? 'Porte de version : non évaluée' : P.verte ? 'Porte de version : VERTE' : 'Porte de version : ROUGE';
  const H = [];
  H.push(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Rapport de la Forge — ${esc(NOMS_NIVEAUX[r.niveau] || r.niveau)} — ${esc(r.date)}</title><style>${CSS}</style></head><body><main>`);
  H.push(`<h1>Rapport de la Forge — niveau ${esc(NOMS_NIVEAUX[r.niveau] || r.niveau)}</h1>`);
  H.push(`<p class="meta">${esc(r.date)} · durée ${esc(duree(r.duree))} (visée : moins de ${esc(duree(DUREES_VISEES[r.niveau]))}) · branche <code>${esc(r.branche || '?')}</code> · commit <code>${esc(r.commit || '?')}</code> · base <code>${esc(r.base)}</code>${r.demandees ? ` · passage partiel : ${esc(r.demandees.join(', '))}` : ''}</p>`);
  H.push(`<div class="porte ${classePorte}" role="status">${esc(textePorte)}</div>${P.raisons.length ? liste(P.raisons, esc) : ''}`);
  H.push('<h2>Couches et étapes</h2><table><thead><tr><th>Code</th><th>Nom</th><th>État</th><th>Durée</th><th>Chiffres</th></tr></thead><tbody>');
  for (const e of r.etapes) H.push(`<tr><td><code>${esc(e.code)}</code></td><td>${esc(nomDe(e))}</td><td class="${esc(e.etat)}">${esc(ETATS[e.etat] || e.etat)}${e.note ? `<br><small>${esc(e.note)}</small>` : ''}</td><td class="n">${esc(duree(e.duree))}</td><td>${chips(e)}</td></tr>`);
  for (const a of r.absentes) H.push(`<tr><td><code>${esc(a.code)}</code></td><td>${esc(a.nom)}</td><td class="absente">${esc(ETATS.absente)}</td><td></td><td></td></tr>`);
  H.push('</tbody></table>');
  const dr = deroule(r);
  if (dr.length) H.push(`<h2>Déroulé</h2>${pli(`${r.parallele.coeurs} cœurs, ${r.parallele.navigateurs} navigateurs pour les scénarios, ${r.parallele.ouvriers} ouvrier(s) de captures`, dr.length, `<table><thead><tr><th>Tâche</th><th>Début</th><th>Fin</th><th>Cœurs</th></tr></thead><tbody>${dr.map((c) => `<tr><td><code>${esc(c.nom)}</code></td><td class="n">${esc(duree(c.debut))}</td><td class="n">${esc(duree(c.fin))}</td><td class="n">${esc(c.poids)}</td></tr>`).join('')}</tbody></table>`)}`);
  H.push('<h2>Régressions</h2>');
  if (!r.precedent) H.push('<p>Pas de rapport précédent : rien à comparer.</p>');
  else H.push(liste(r.regressions, (x) => esc(x.message), `Aucune régression par rapport au rapport du ${r.precedent.date}.`));
  if (r.precedent && r.precedent.niveau !== r.niveau) H.push(`<p class="meta">Le rapport précédent est du niveau ${esc(NOMS_NIVEAUX[r.precedent.niveau] || r.precedent.niveau)} : seuls les états et les problèmes sont comparés, pas les chiffres.</p>`);
  H.push('<h2>Problèmes</h2>');
  const pb = r.etapes.filter((e) => e.problemes?.length);
  if (!pb.length && !r.erreursCouches?.length) H.push('<p>Aucun.</p>');
  for (const e of pb) H.push(pli(`${e.code} — ${nomDe(e)}`, e.problemes.length, liste(e.problemes.slice(0, 500), (p) => `${esc(p.message)}${p.ou ? ` — <code>${esc(p.ou)}</code>` : ''}`), true));
  if (r.erreursCouches?.length) H.push(liste(r.erreursCouches, (x) => `Couche illisible <code>${esc(x.fichier)}</code> : ${esc(x.message)}`));
  const cat = catalogueDe(r);
  if (cat) {
    H.push('<h2>Catalogue des cas d’usage (QA1)</h2><table><thead><tr><th>Genre</th><th>Éléments</th><th>Cas</th><th>Couverts</th><th>Non couverts</th></tr></thead><tbody>');
    for (const g of GENRES) { const x = cat.parGenre[g]; if (x) H.push(`<tr><td>${esc(NOMS_GENRES[g].fr)}</td><td class="n">${x.elements}</td><td class="n">${x.cas}</td><td class="n">${x.couverts}</td><td class="n">${x.nonCouverts}</td></tr>`); }
    H.push('</tbody></table>');
    H.push(`<p class="meta">Traces d’exécution des tests unitaires : ${cat.traces ? `${esc(cat.traces.fichiers)} fichiers, npm test du ${esc(cat.traces.date || '?')}${cat.traces.maj ? `, mis à jour le ${esc(cat.traces.maj)}` : ''}` : 'absentes (routes comptées d’après le texte des tests)'}.</p>`);
    H.push(pli('Cas en attente (questions à trancher)', cat.enAttente.length, liste(cat.enAttente, (c) => `<b>${esc(c.titre)}</b> <code>${esc(c.id)}</code><br>${esc(c.question)}`), true));
    H.push(pli('Éléments non couverts', cat.nonCouverts.length, liste(cat.nonCouverts, (x) => `<code>${esc(x.cle)}</code>${x.cas.length ? ` — ${esc(x.cas.join(', '))}` : ' — sans cas'}`)));
  }
  const qa2 = r.etapes.find((e) => e.code === 'QA2')?.details?.sousControles;
  if (qa2) {
    H.push('<h2>Contrat statique (QA2)</h2><table><thead><tr><th>Contrôle</th><th>État</th><th>Problèmes</th><th>Durée</th></tr></thead><tbody>');
    for (const s of qa2) H.push(`<tr><td>${esc(s.nom)}</td><td class="${s.ignore ? 'ignoree' : s.ok ? 'ok' : 'echec'}">${s.ignore ? `– ignoré (${esc(s.ignore)})` : s.ok ? '✓' : '✗'}</td><td class="n">${s.problemes}</td><td class="n">${esc(duree(s.duree / 1000))}</td></tr>`);
    H.push('</tbody></table>');
  }
  const ent = entretienDe(r);
  if (ent) {
    H.push('<h2>Entretien et sécurité (QA13)</h2>');
    const d = ent.dependances;
    if (d?.erreur) H.push(`<p>Audit des dépendances impossible : ${esc(d.erreur)}</p>`);
    else if (d) {
      H.push(`<p>Vulnérabilités : ${esc(comptesAudit(d.audit))} ; en production : ${esc(d.auditProd ? comptesAudit(d.auditProd) : '?')}</p>`);
      if (d.audit?.liste?.length) H.push(`<table><thead><tr><th>Paquet</th><th>Gravité</th><th>Versions</th><th>Avis</th><th>Correctif</th></tr></thead><tbody>${d.audit.liste.map((v) => `<tr><td><code>${esc(v.paquet)}</code>${v.directe ? ' (directe)' : ''}</td><td>${esc(GRAV[v.gravite] || v.gravite)}</td><td><code>${esc(v.versions)}</code></td><td>${esc(v.avis.map((x) => `${x.titre} ${x.url}`).join(' ; ') || `par ${v.par.join(', ')}`)}</td><td>${esc(v.correctif)}</td></tr>`).join('')}</tbody></table>`);
    }
    if (d) {
      const ob = d.obsoletes || [];
      H.push(pli('Retards des dépendances', ob.length, `<table><thead><tr><th>Paquet</th><th>Installée</th><th>Permise</th><th>Dernière</th><th>Retard</th></tr></thead><tbody>${ob.map((x) => `<tr><td><code>${esc(x.paquet)}</code> (${esc(x.genre)})</td><td>${esc(x.actuelle)}</td><td>${esc(x.voulue)}</td><td>${esc(x.derniere)}</td><td>${esc(x.retard)}</td></tr>`).join('')}</tbody></table>`));
    }
    if (ent.oauth) H.push(`<h3>Revue du connecteur Claude (OAuth)</h3><table><thead><tr><th>Point</th><th>Constat</th><th>Vérifié par</th><th>Non vérifié</th><th>Écarts</th></tr></thead><tbody>${ent.oauth.map((p) => `<tr><td>${esc(p.sujet)}<br><span class="${p.statut === 'vérifié' ? 'ok' : 'echec'}">${esc(p.statut)}</span></td><td>${esc(p.constat)}</td><td>${liste(p.preuves, esc, '—')}</td><td>${liste(p.manques, esc, '—')}</td><td>${liste(p.ecarts, esc, '—')}</td></tr>`).join('')}</tbody></table>`);
  }
  H.push('<h2>Captures changées (QA9)</h2>');
  const caps = capturesDe(r);
  if (!caps.length) H.push(`<p>${r.etapes.some((e) => e.code === 'QA9') ? 'Aucune capture changée.' : 'QA9 absente : aucune capture comparée.'}</p>`);
  for (const c of caps) H.push(`<h3>${esc(c.ecran || c.nom || '?')}</h3><div class="caps"><figure><img src="${esc(c.avant)}" alt="avant"><figcaption>avant</figcaption></figure><figure><img src="${esc(c.apres)}" alt="après"><figcaption>après</figcaption></figure>${c.diff ? `<figure><img src="${esc(c.diff)}" alt="différence"><figcaption>différence${c.raison ? ` : ${esc(c.raison)}` : ''}</figcaption></figure>` : ''}</div>`);
  const av = r.etapes.filter((e) => e.avertissements?.length);
  if (av.length) { H.push('<h2>Avertissements</h2>'); for (const e of av) H.push(pli(e.code, e.avertissements.length, liste(e.avertissements.slice(0, 300), (a) => `${esc(a.message)}${a.ou ? ` — <code>${esc(a.ou)}</code>` : ''}`))); }
  if (r.evolutions?.length) H.push(`<h2>Évolution des chiffres</h2>${pli('Chiffres changés depuis le rapport précédent', r.evolutions.length, `<table><thead><tr><th>Couche</th><th>Chiffre</th><th>Avant</th><th>Après</th></tr></thead><tbody>${r.evolutions.slice(0, 400).map((x) => `<tr><td>${esc(x.code)}</td><td><code>${esc(x.cle)}</code></td><td class="n">${esc(x.avant)}</td><td class="n">${esc(x.apres)}</td></tr>`).join('')}</tbody></table>`)}`);
  H.push('</main></body></html>');
  return H.join('\n');
}

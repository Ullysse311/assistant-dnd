// Forge, couche QA8, chantier recherche-wiki-direct (3.1, lot 6, BK8) : wiki écrit à plusieurs en direct.
// - trois éditeurs (joueur, autre joueur, MJ) écrivent en même temps au même endroit d'une page commune, chacun sur sa
//   copie : les opérations relayées par le flux (événement éphémère « coedit ») font converger les trois copies et le
//   serveur vers le même texte ; jamais renvoyées à leur auteur ;
// - projection : rien vers qui n'a pas rejoint (second MJ, MJ invité), ni vers l'invité (refusé), ni vers l'écran de table ;
// - droits retirés en cours d'édition (la page redevient privée) : plus rien ne part chez les anciens éditeurs, leurs
//   opérations sont refusées ; une note des MJ écrite à plusieurs : rien chez le second MJ qui ne peut pas la modifier.
// Appelé par test/forge/couches/qa8-temps-reel.mjs avec ses outils (flux, attendre, fermer, pause).

const coedits = (x, id) => x.events.filter((e) => e.event === 'coedit' && e.data?.id === id).map((e) => e.data);

/**
 * @param {any} m monde de la Forge @param {any} f campagne E1 @param {{ ok: Function }} v collecteur
 * @param {Record<string, number>} chiffres
 * @param {{ flux: Function, attendre: Function, fermer: Function, pause: Function }} o
 */
export async function coeditionDiffusion(m, f, v, chiffres, { flux, attendre, fermer, pause }) {
  const c = m.clients;
  const C = `/api/campaigns/${f.cid}`;
  const ou = 'test/forge/lib/qa8-coedition.mjs';
  const { Doc } = await m.imp('shared/coedition.js');
  const tabs = { mj: 'qa8-co-mj', mj2: 'qa8-co-m2', joueur: 'qa8-co-jo', autre: 'qa8-co-au', invite: 'qa8-co-in', mjinv: 'qa8-co-mi' };
  const site = (a) => `qa8${a.replace(/[^a-z0-9]/g, '')}`.padEnd(6, '0');
  const rejoindre = (a, id) => c[a].post(`${C}/entries/${id}/coedit/join`, { site: site(a), tab: tabs[a] });
  const envoyer = (a, id, gen, ops, extra = {}) => c[a].post(`${C}/entries/${id}/coedit/ops`, { site: site(a), gen, ops, ...extra });
  const quitter = (a, id) => c[a].post(`${C}/entries/${id}/coedit/leave`, { site: site(a) });
  const fx = await flux(m, f, [...Object.keys(tabs), 'ecran'], tabs);
  try {
    const page = (await c.joueur.post(`${C}/entries`, { type: 'place', title: 'QA8 page à plusieurs', body: 'Ligne 1\nLigne 2', visibility: 'group', collab: true })).body;
    const id = page.id;
    /** @type {Record<string, { doc: any, gen: string }>} */
    const eds = {};
    for (const a of ['joueur', 'autre', 'mj']) {
      const r = await rejoindre(a, id);
      v.ok(`édition à plusieurs : ${a} rejoint`, r.status === 200 && r.body?.state, `${r.status} ${r.text?.slice(0, 120)}`, ou);
      if (r.body?.state) eds[a] = { doc: Doc.depuisEtat(site(a), r.body.state), gen: r.body.gen };
    }
    v.ok('édition à plusieurs : l’invité ne rejoint pas (403)', (await rejoindre('invite', id)).status === 403, '', ou);
    if (Object.keys(eds).length !== 3) return;
    // en même temps, au même endroit, chacun sur sa copie
    const rs = await Promise.all(Object.entries(eds).map(([a, e]) => envoyer(a, id, e.gen, [e.doc.inserer(7, ` (${a})`)])));
    v.ok('édition à plusieurs : trois envois acceptés', rs.every((r) => r.status === 200 && r.body?.applied === 1), rs.map((r) => r.status).join(','), ou);
    const recus = (a) => coedits(fx[a], id).filter((x) => x.ops && x.site !== site(a)).length;
    await attendre(() => ['joueur', 'autre', 'mj'].every((a) => recus(a) >= 2), 4000);
    for (const [a, e] of Object.entries(eds)) for (const ev of coedits(fx[a], id)) for (const op of ev.ops || []) if (ev.site !== site(a)) e.doc.appliquer(op);
    const textes = Object.values(eds).map((e) => e.doc.texte());
    const serveur = (await rejoindre('joueur', id)).body?.text;
    v.ok('édition à plusieurs : mêmes textes chez les trois éditeurs et sur le serveur', textes.every((t) => t === serveur) && ['(joueur)', '(autre)', '(mj)'].every((x) => serveur.includes(x)), JSON.stringify([...textes, serveur]), ou);
    for (const a of ['joueur', 'autre', 'mj']) v.ok(`édition à plusieurs : ses opérations ne lui reviennent pas (${a})`, !coedits(fx[a], id).some((x) => x.ops && x.site === site(a)), '', ou);
    // curseur : la sélection de l'autre joueur part chez les éditeurs, avec la liste des éditeurs (sans onglet)
    await envoyer('autre', id, eds.autre.gen, [], { sel: { a: eds.autre.doc.ancre(2), f: eds.autre.doc.ancre(4) } });
    const sel = await attendre(() => coedits(fx.joueur, id).find((x) => (x.editors || []).some((ed) => ed.site === site('autre') && ed.sel)));
    v.ok('édition à plusieurs : le curseur de l’autre joueur arrive chez le joueur, sans son onglet', !!sel && !JSON.stringify(sel).includes(tabs.autre), JSON.stringify(sel || null).slice(0, 160), ou);
    await pause(250);
    for (const a of ['mj2', 'mjinv', 'invite', 'ecran']) if (!v.ok(`édition à plusieurs : rien vers qui n’a pas rejoint (${a})`, coedits(fx[a], id).length === 0, '', ou)) chiffres.fuites++;
    // droits retirés : la page redevient privée ; le joueur écrit un canari, plus rien ne part chez les autres
    const canari = `qa8-canari-coedit-${f.newId().slice(0, 6)}`;
    v.ok('édition à plusieurs : la page redevient privée', (await c.joueur.post(`${C}/entries/${id}/visibility`, { visibility: 'private' })).status === 200, '', ou);
    const g = (await rejoindre('joueur', id)).body?.gen || eds.joueur.gen;
    const d = await envoyer('joueur', id, g, [eds.joueur.doc.inserer(0, `${canari} `)]);
    v.ok('édition à plusieurs : le propriétaire écrit toujours', d.status === 200, `${d.status} ${d.text?.slice(0, 120)}`, ou);
    const refus = await envoyer('autre', id, eds.autre.gen, [eds.autre.doc.inserer(0, 'intrus ')]);
    v.ok('édition à plusieurs : l’ancien éditeur est refusé (404, il ne lit plus la page)', refus.status === 404, String(refus.status), ou);
    // note des MJ écrite à plusieurs : le second MJ la lit sans pouvoir la modifier (403), il ne reçoit rien
    const canariMj = `qa8-canari-coedit-mj-${f.newId().slice(0, 6)}`;
    const note = (await c.mj.post(`${C}/entries`, { type: 'note', title: 'QA8 préparatifs', body: 'Secret.', visibility: 'gm' })).body;
    const jm = await rejoindre('mj', note.id);
    v.ok('édition à plusieurs : le second MJ ne rejoint pas la note du MJ (403)', (await rejoindre('mj2', note.id)).status === 403, '', ou);
    v.ok('édition à plusieurs : le joueur ne la trouve pas (404)', (await rejoindre('joueur', note.id)).status === 404, '', ou);
    if (jm.body?.state) {
      const dm = Doc.depuisEtat(site('mj'), jm.body.state);
      await envoyer('mj', note.id, jm.body.gen, [dm.inserer(dm.texte().length, ` ${canariMj}`)]);
    }
    await pause(350);
    for (const a of ['mj', 'mj2', 'autre', 'mjinv', 'invite', 'ecran']) {
      const brut = JSON.stringify(fx[a].events.filter((e) => e.event === 'coedit'));
      if (!v.ok(`édition à plusieurs : canari de la page redevenue privée absent des avis (${a})`, !brut.includes(canari), '', ou)) chiffres.fuites++;
    }
    for (const a of ['mj2', 'joueur', 'autre', 'mjinv', 'invite', 'ecran']) {
      if (!v.ok(`édition à plusieurs : canari de la note des MJ absent du flux (${a})`, !fx[a].brut().includes(canariMj), '', ou)) chiffres.fuites++;
    }
    for (const a of ['joueur', 'mj']) await quitter(a, id);
    await quitter('mj', note.id);
    v.ok('édition à plusieurs : texte enregistré dans la page (Markdown)', (await c.joueur.get(`${C}/entries/${id}`)).body?.body?.startsWith(canari), '', ou);
    chiffres.evenements += Object.values(fx).reduce((t, x) => t + x.events.length, 0);
  } finally { fermer(fx); }
}

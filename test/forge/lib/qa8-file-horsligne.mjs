// Forge, couche QA8, chantier notifications-horsligne (3.2, lot 10, UX10 « hors ligne de table ») : la file d'envoi
// hors ligne rejouée après une coupure, contre le vrai serveur, avec la logique du client (web/src/core/file-logique.js).
// - même opération envoyée plusieurs fois en même temps (deux onglets, un réseau qui renvoie) : une seule écriture,
//   les autres envois reçoivent la réponse gardée ou « déjà en cours » (409 idem_pending), jamais une seconde écriture ;
// - file rejouée après une coupure dont la réponse s'est perdue : dans l'ordre, sans doublon (identifiant d'opération),
//   les modifications successives d'une même page rebasées ; l'autre joueur reçoit chaque avis une seule fois ;
// - conflit : la page changée entre-temps par le MJ donne 409 avec la version actuelle (les deux versions gardées),
//   « Garder la mienne » repart sur cette version ;
// - QA5 : une page devenue réservée au MJ pendant la coupure ne renvoie rien de son nouveau texte au rejeu.
// Appelé par test/forge/couches/qa8-temps-reel.mjs avec ses outils (flux, attendre, fermer, pause).

/**
 * @param {any} m monde de la Forge @param {any} f campagne E1 @param {{ ok: Function }} v collecteur
 * @param {Record<string, number>} chiffres
 * @param {{ flux: Function, attendre: Function, fermer: Function, pause: Function }} o
 */
export async function fileHorsLigne(m, f, v, chiffres, { flux, attendre, fermer, pause }) {
  const c = m.clients;
  const C = `/api/campaigns/${f.cid}`;
  const ou = 'test/forge/lib/qa8-file-horsligne.mjs';
  const L = await m.imp('web/src/core/file-logique.js');
  const cle = (s) => `qa8-file-${s}-${f.newId().slice(0, 8)}`;
  const avec = (k) => ({ headers: { 'idempotency-key': k } });
  chiffres.file_rejouees = 0;

  // 1) même opération envoyée cinq fois en même temps
  {
    const k = cle('meme');
    const titre = `QA8 file une fois ${k}`;
    const rs = await Promise.all([1, 2, 3, 4, 5].map(() => c.joueur.post(`${C}/entries`, { type: 'note', title: titre, visibility: 'private' }, avec(k))));
    v.ok('file : envois simultanés de la même opération → 201 ou « déjà en cours »', rs.every((r) => r.status === 201 || (r.status === 409 && r.body?.error?.code === 'idem_pending')), rs.map((r) => r.status).join(','), ou);
    const encore = await c.joueur.post(`${C}/entries`, { type: 'note', title: titre, visibility: 'private' }, avec(k));
    v.ok('file : rejeu → réponse gardée (Idempotent-Replay)', encore.status === 201 && encore.headers.get('idempotent-replay') === 'true', `${encore.status}`, ou);
    const n = (await c.joueur.get(`${C}/entries?q=${encodeURIComponent(titre)}&limit=50`)).body?.items?.filter((x) => x.title === titre).length;
    v.ok('file : une seule écriture pour cinq envois', n === 1, `${n} entrée(s)`, ou);
  }

  // 2) file rejouée après une coupure (réponse perdue), dans l'ordre, sans doublon ; l'autre joueur voit chaque avis une fois
  const fx = await flux(m, f, ['autre'], { autre: 'qa8-file-autre' });
  try {
    const page = (await c.joueur.post(`${C}/entries`, { type: 'place', title: 'QA8 file page commune', body: 'v0', visibility: 'group' })).body;
    const url = `${C}/entries/${page.id}`;
    // la file telle que le client la garde : trois modifications de la page (même version de départ) et deux créations
    let file = [];
    const ajouter = (op) => { file = L.enfiler(file, { id: `op${file.length + 1}`, at: new Date().toISOString(), owner: 'joueur', key: cle('op'), label: 'note', ...op }); };
    for (const [i, txt] of ['hors ligne 1', 'hors ligne 2', 'hors ligne 3'].entries()) {
      ajouter({ method: 'PATCH', url, body: { body: txt, ifVersion: page.version }, meta: { kind: 'entry', id: page.id, base: { version: page.version, title: page.title, body: 'v0', data: {} } } });
      if (i === 1) ajouter({ method: 'POST', url: `${C}/entries`, body: { type: 'note', title: `QA8 file créée ${page.id}`, visibility: 'group' } });
    }
    ajouter({ method: 'POST', url: `${C}/entries`, body: { type: 'note', title: `QA8 file créée bis ${page.id}`, visibility: 'group' } });
    const ordre = file.map((x) => x.id);
    const envoyes = [];
    /** Rejoue comme core/api.js (flush) ; `perdre` : identifiant dont la réponse se perd (coupure après l'écriture). */
    const rejouer = async (perdre = null) => {
      for (;;) {
        const op = L.prochaine(file, 'joueur');
        if (!op) return;
        const r = await c.joueur.req(op.method, op.url, { body: op.body, headers: { 'idempotency-key': op.key } });
        envoyes.push(op.id);
        if (op.id === perdre) return; // la coupure : la réponse n'arrive jamais, l'opération reste en file
        const suite = L.issue(r.status, r.body, op);
        if (suite === 'retry') { await pause(100); continue; }
        file = L.sans(file, op.id);
        if (suite === 'done') { file = L.rebaser(file, op, r.body); chiffres.file_rejouees++; }
        v.ok(`file : ${op.id} accepté au rejeu`, suite === 'done', `${r.status} ${r.text?.slice(0, 120)}`, ou);
      }
    };
    await rejouer('op3');
    v.ok('file : coupure après l’écriture de op3 (réponse perdue)', file[0]?.id === 'op3', file.map((x) => x.id).join(','), ou);
    await rejouer();
    v.ok('file : rejouée jusqu’au bout', file.length === 0, file.map((x) => x.id).join(','), ou);
    v.ok('file : ordre d’arrivée respecté (op3 renvoyée une fois de plus, à sa place)', JSON.stringify(envoyes) === JSON.stringify(['op1', 'op2', 'op3', 'op3', 'op4', 'op5']), envoyes.join(','), ou);
    v.ok('file : ordre d’origine', JSON.stringify(ordre) === JSON.stringify(['op1', 'op2', 'op3', 'op4', 'op5']), ordre.join(','), ou);
    const fin = (await c.joueur.get(url)).body;
    v.ok('file : modifications rebasées, la dernière gagne', fin?.body === 'hors ligne 3' && fin.version === page.version + 3, `${fin?.body} v${fin?.version}`, ou);
    for (const t of [`QA8 file créée ${page.id}`, `QA8 file créée bis ${page.id}`]) {
      const n = (await c.joueur.get(`${C}/entries?q=${encodeURIComponent(t)}&limit=50`)).body?.items?.filter((x) => x.title === t).length;
      v.ok(`file : « ${t.slice(0, 22)}… » créée une seule fois`, n === 1, `${n}`, ou);
    }
    await pause(300);
    const avis = fx.autre.events.filter((e) => e.event === 'change' && e.data?.kind === 'entry' && e.data?.id === page.id && e.data?.action !== 'created');
    v.ok('file : l’autre joueur reçoit chaque modification une seule fois', avis.length === 3 && new Set(avis.map((e) => e.data.seq)).size === 3, `${avis.length} avis`, ou);

    // 3) conflit : le MJ modifie la page pendant la coupure ; la modification du joueur garde les deux versions
    const avant = (await c.joueur.get(url)).body;
    const mj = await c.mj.patch(url, { body: 'version du MJ', ifVersion: avant.version });
    v.ok('conflit : le MJ modifie pendant la coupure', mj.status === 200, `${mj.status}`, ou);
    const op = { id: 'opc', method: 'PATCH', url, key: cle('conflit'), body: { body: 'version du joueur', ifVersion: avant.version }, meta: { kind: 'entry', id: page.id, base: { version: avant.version, title: avant.title, body: avant.body, data: {} } } };
    const r = await c.joueur.req('PATCH', url, { body: op.body, headers: { 'idempotency-key': op.key } });
    v.ok('conflit : 409 avec la version actuelle', L.issue(r.status, r.body, op) === 'conflict' && r.body.error.current.body === 'version du MJ', `${r.status} ${r.text?.slice(0, 120)}`, ou);
    if (r.status === 409 && r.body?.error?.current) {
      const cf = L.conflit(op, r.body.error.current);
      v.ok('conflit : les deux versions gardées', cf.mine.body === 'version du joueur' && cf.theirs.body === 'version du MJ' && cf.theirs.version === mj.body.version, JSON.stringify({ mine: cf.mine.body, theirs: cf.theirs.body }), ou);
      const garder = await c.joueur.patch(url, L.corpsGarder(cf), avec(cle('garder')));
      v.ok('conflit : « Garder la mienne » repart sur la version actuelle', garder.status === 200 && garder.body?.body === 'version du joueur', `${garder.status}`, ou);
    }
  } finally { fermer(fx); }

  // 4) QA5 : page réservée au MJ pendant la coupure : le rejeu du joueur n'en rapporte rien
  {
    const canari = `qa8-canari-file-${f.newId().slice(0, 6)}`;
    const p = (await c.mj.post(`${C}/entries`, { type: 'place', title: 'QA8 file page du MJ', body: 'texte public', visibility: 'group' })).body;
    const lu = (await c.joueur.get(`${C}/entries/${p.id}`)).body;
    v.ok('QA5 file : le joueur lit la page commune', lu?.body === 'texte public', '', ou);
    const cache = await c.mj.patch(`${C}/entries/${p.id}`, { body: `secret ${canari}`, visibility: 'gm', ifVersion: p.version });
    v.ok('QA5 file : le MJ la réserve aux MJ', cache.status === 200, `${cache.status} ${cache.text?.slice(0, 120)}`, ou);
    const r = await c.joueur.patch(`${C}/entries/${p.id}`, { body: 'ma version hors ligne', ifVersion: p.version }, avec(cle('qa5')));
    v.ok('QA5 file : rejeu refusé sans rien de la version du MJ', r.status >= 400 && !String(r.text || '').includes(canari), `${r.status} ${String(r.text || '').slice(0, 160)}`, ou);
    if (String(r.text || '').includes(canari)) chiffres.fuites = (chiffres.fuites || 0) + 1;
  }
  await attendre(() => true);
}

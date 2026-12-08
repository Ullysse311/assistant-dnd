// Forge (QA4) : matrice des droits. Pour chaque route déclarée, chaque acteur (en entier) et chaque état de campagne
// (par paires, voir ETATS), une vraie requête sur le serveur du monde ; le statut obtenu est comparé au statut attendu
// de la déclaration. Les identifiants des chemins sont ceux du monde (ressources créées pour l'occasion) ; une
// déclaration peut préparer une ressource neuve par requête (`avant`) quand la requête la consomme.
import { ACTEURS, ETATS, NOMS_ACTEURS, decrireEtat, creerCampagne } from './api-monde.mjs';
import { attenduPour, conforme, estDeCampagne, estSucces, texteAttendu } from './api-attendus.mjs';
import { codeOf } from './api-client.mjs';

/** Identifiant par défaut d'un paramètre de chemin, d'après le segment qui le précède. */
const DEFAUTS = {
  'campaigns/:cid': (f) => f.cid,
  'characters/:id': (f) => f.perso,
  'entries/:id': (f) => f.noteGroupe,
  'combats/:id': (f) => f.combat,
  'sessions/:id': (f) => f.session,
  'polls/:id': (f) => f.sondage,
  'roll-requests/:id': (f) => f.demandeJet,
  'gifts/:id': (f) => f.don,
  'followers/:id': (f) => f.suivant,
  'expeditions/:id': (f) => f.expedition,
  'scenes/:id': (f) => f.plan,
  'session/:sid': (f) => f.session,
  'homebrew/:id': (f) => f.maison,
  'traps/:id': (f) => f.piege,
  'downtime/:id': (f) => f.intermede,
  'loot/:id': (f) => f.butin,
  'shops/:id': (f) => f.boutique,
  'xp-awards/:id': (f) => f.xp,
  'gm-bonuses/:bid': (f) => f.bonus,
  'unknown-items/:uid': (f) => f.inconnu,
  'comments/:commentId': (f) => f.commentaire,
  'links/:to': (f) => f.quete,
  'invites/:ref': (f) => f.refInvitation,
  'display-tokens/:ref': (f) => f.refEcran,
  'announcements/:id': (f) => f.annonce,
  'templates/:tid': (f) => f.vue,
  'items/:id': (f) => f.ambiance,
  'files/:id': (f) => f.fichierAudio,
  'assets/:id': (f) => f.fichier,
  'secrets/:kind': () => 'anthropic',
};

/** Valeur d'un paramètre : déclaration (fonction, ou nom d'un élément du monde), sinon défaut du segment précédent. */
function valeurParam(nom, prec, d, f, acteur, m, prep) {
  if (prep?.params && nom in prep.params) return prep.params[nom];
  const p = d.params?.[nom];
  if (typeof p === 'function') return p(f, acteur, m);
  if (typeof p === 'string') return p in f ? f[p] : p;
  const def = DEFAUTS[`${prec}/:${nom}`];
  return def ? def(f, acteur, m) : undefined;
}

/** Chemin réel (sous /api) d'une route : chaque « :param » remplacé (encodé). Rend null si un paramètre manque. */
export function construireChemin(chemin, d, f, acteur, m, prep) {
  const segs = chemin.split('/');
  const out = [];
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (!s.startsWith(':')) { out.push(s); continue; }
    let v = valeurParam(s.slice(1), segs[i - 1], d, f, acteur, m, prep);
    // préparation impossible (campagne archivée, module éteint) : un identifiant qui n'existe pas, la requête est refusée avant
    if ((v === undefined || v === null) && prep?.echecPreparation) v = 'forgeAbsent0';
    if (v === undefined || v === null) return { erreur: `paramètre ${s} sans valeur` };
    out.push(encodeURIComponent(String(v)));
  }
  return { chemin: '/api' + out.join('/') };
}

const valeurDe = (x, ...args) => (typeof x === 'function' ? x(...args) : x);

/**
 * Requête d'une déclaration pour un acteur, préparation déjà faite (`prep`) : client, méthode, adresse et options ;
 * `{ erreur }` si un paramètre du chemin manque.
 */
export function preparerRequete(m, route, d, f, acteur, { entetes = {}, corps, prep = {} } = {}) {
  const ch = construireChemin(route.chemin, d, f, acteur, m, prep);
  if (ch.erreur) return { erreur: ch.erreur };
  const q = prep.requete ?? valeurDe(d.requete, f, acteur, m);
  const url = ch.chemin + (q && Object.keys(q).length ? `?${new URLSearchParams(q)}` : '');
  const cookie = prep.cookie !== undefined ? prep.cookie : m.cookies[acteur] || '';
  const c = m.client(acteur, cookie);
  const o = { headers: { ...(d.entetes || {}), ...entetes }, flux: !!d.flux };
  const form = prep.form ?? (d.formulaire ? d.formulaire(f, acteur, m) : undefined);
  const brut = prep.brut ?? (d.brut ? d.brut(f, acteur, m) : undefined);
  if (form) o.form = form;
  else if (brut !== undefined) o.raw = brut;
  else if (route.methode !== 'GET' && route.methode !== 'DELETE') {
    const b = corps !== undefined ? corps : prep.corps !== undefined ? prep.corps : valeurDe(d.corps, f, acteur, m);
    if (b !== undefined) o.body = b;
  } else if (route.methode === 'DELETE' && (prep.corps !== undefined || d.corps !== undefined)) o.body = prep.corps ?? valeurDe(d.corps, f, acteur, m);
  return { c, url, o };
}

/** Préparation d'une déclaration (ressource neuve), erreurs gardées dans `echecPreparation`. */
export async function preparer(m, d, f, acteur, o = {}) {
  if (!d.avant) return {};
  try { return (await d.avant(m, f, acteur, o)) || {}; } catch (e) { return { echecPreparation: e.message }; }
}

/** Requête d'une déclaration pour un acteur dans une campagne (préparation comprise). */
export async function envoyer(m, route, d, f, acteur, { etat, nomEtat, entetes = {}, corps, prep: prepImpose, attendu } = {}) {
  let prep = prepImpose || {};
  // ressource neuve seulement pour qui doit réussir (les autres visent celle du monde, que personne ne consomme)
  if (!prepImpose && d.avant && (d.avantTous || attendu === undefined || estSucces(attendu))) prep = await preparer(m, d, f, acteur, { etat, nomEtat });
  const q = preparerRequete(m, route, d, f, acteur, { entetes, corps, prep });
  if (q.erreur) return { erreur: q.erreur, prep };
  const r = await q.c.req(route.methode, q.url, q.o);
  if (d.apres) { try { await d.apres(m, f, acteur, r, prep); } catch { /* */ } }
  return { r, url: q.url, prep };
}

/**
 * Lance la matrice.
 * @param {object} m monde (demarrerMonde)
 * @param {{ routes: any[], decl: Map<string, any>, etats?: string[], acteurs?: string[], journal?: Function, observer?: boolean }} o
 */
export async function matrice(m, { routes, decl, etats = Object.keys(m.campagnes), acteurs = ACTEURS, journal = () => {}, observer = false }) {
  const problemes = [];
  const observations = [];
  const chiffres = { requetes: 0, conformes: 0, ecarts: 0, erreurs500: 0, nonLancees: 0, preparationsRatees: 0 };
  const couvre = new Set();
  // lectures d'abord (elles ne changent rien), puis les écritures dans l'ordre déclaré (`ordre`, défaut 0)
  const ordre = (r) => (r.methode === 'GET' ? -1000 : 0) + (decl.get(r.cle)?.ordre || 0);
  const aLancer = routes.filter((r) => decl.has(r.cle) && !decl.get(r.cle).sauter).sort((a, b) => ordre(a) - ordre(b));
  for (const nomEtat of etats) {
    const f = m.campagnes[nomEtat];
    const etat = ETATS[nomEtat] || f.etat;
    const t0 = Date.now();
    let n = 0;
    for (const route of aLancer) {
     // variantes : une même route essayée sur plusieurs cibles (élément privé, publié…), chacune avec ses statuts
     const d0 = decl.get(route.cle);
     for (const d of d0.variantes ? d0.variantes.map((v) => ({ ...d0, variantes: undefined, ...v })) : [d0]) {
      // une route hors campagne ne dépend pas de l'état : essayée une fois, dans le premier état
      if (!estDeCampagne(route.chemin) && nomEtat !== etats[0]) continue;
      if (d.etatsLimites && !d.etatsLimites.includes(nomEtat)) continue;
      for (const acteur of acteurs) {
        let attendu;
        try { attendu = attenduPour(d, route, acteur, nomEtat, etat); } catch (e) { problemes.push({ message: e.message, ou: route.cle, bloque: true }); break; }
        if (attendu === null) continue; // combinaison sans objet (déclarée)
        let ff = f;
        if (d.isole) ff = await campagneIsolee(m, f, etat, d);
        const env = await envoyer(m, route, d, ff, acteur, { etat, nomEtat, attendu });
        if (env.erreur) { chiffres.nonLancees++; problemes.push({ message: `${route.cle} : ${env.erreur}`, ou: `test/forge/acces/${d.fichierDecl}`, bloque: true }); break; }
        if (env.prep?.echecPreparation) { chiffres.preparationsRatees++; if (nomEtat === 'E1') problemes.push({ message: `${route.cle} [${nomEtat} · ${acteur}] préparation impossible : ${env.prep.echecPreparation}`, ou: `test/forge/acces/${d.fichierDecl}` }); }
        const { r, url } = env;
        chiffres.requetes++; n++;
        const code = codeOf(r);
        if (observer) observations.push({ cle: route.cle, etat: nomEtat, acteur, status: r.status, code, attendu });
        // 5xx : toujours un défaut, sauf réponse voulue et déclarée (503 d'un service coupé, avec son code)
        if (r.status === 500 || r.status === 0 || (r.status > 500 && !conforme(attendu, r.status, code))) {
          chiffres.erreurs500++;
          problemes.push({ message: `erreur ${r.status} : ${route.cle} [${nomEtat} · ${NOMS_ACTEURS[acteur]}] ${r.text.slice(0, 160)}`, ou: `${route.methode} ${url}`, bloque: true, genre: '500' });
          continue;
        }
        if (conforme(attendu, r.status, code)) { chiffres.conformes++; couvre.add(`route:${route.cle}`); continue; }
        chiffres.ecarts++;
        problemes.push({ message: `${route.cle}${d.nom ? ` (${d.nom})` : ''} [${nomEtat} · ${NOMS_ACTEURS[acteur]}] attendu ${texteAttendu(attendu)}, obtenu ${r.status}${code ? ' ' + code : ''}`, ou: `${route.methode} ${url}`, bloque: true, genre: 'statut', cle: route.cle, etat: nomEtat, acteur, obtenu: r.status, code });
      }
     }
    }
    journal(`QA4 matrice ${nomEtat} (${decrireEtat(etat)}) : ${n} requêtes en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
  return { problemes, chiffres, couvre: [...couvre], observations };
}

/** Campagne jetable (routes qui changent toute la campagne : archiver, transmettre, membres…), dans le même état. */
async function campagneIsolee(m, f, etat, d) {
  const g = await creerCampagne(m, { etat, nom: `Forge isolée ${f.nom}`, leger: !d.isolePleine });
  return { ...f, ...g, parent: f };
}

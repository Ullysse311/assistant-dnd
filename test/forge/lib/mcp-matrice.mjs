// Forge, couche QA6 : la matrice « chaque outil × chaque rôle × chaque état de campagne × chaque langue ».
// Pour chaque appel : verdict attendu (mcp-cas.mjs), même verdict que la route REST équivalente, forme de la sortie,
// langue (compte anglais : zéro mot français ; compte français : pas d'erreur anglaise brute), texte des membres entre
// <member_content>.
import { CAS, verdictAttendu } from './mcp-cas.mjs';
import { ROLES, ETATS } from './mcp-monde.mjs';
import { verdictOutil, verdictRest, texteDe, formeGenerale, francaisDansAnglais, anglaisDansFrancais, marqueursHorsBalises } from './mcp-verifs.mjs';

/** Regroupe les problèmes de même nature (même outil, même message) : un message par nature, avec ses lieux. */
export function registre() {
  const map = new Map();
  return {
    noter(cle, message, ou) {
      const x = map.get(cle) || { message, ou: [], n: 0 };
      x.n++; if (x.ou.length < 4) x.ou.push(ou);
      map.set(cle, x);
    },
    get taille() { return map.size; },
    liste() { return [...map.values()].map((x) => ({ message: x.n > 1 ? `${x.message} (×${x.n})` : x.message, ou: x.ou.join(' ; ') })); },
  };
}

async function appeler(client, name, args) {
  try { return await client.callTool({ name, arguments: args }); } catch (e) { return { exception: { code: e?.code, message: e?.message } }; }
}
const extrait = (s, n = 160) => String(s ?? '').replace(/\s+/g, ' ').slice(0, n);

/**
 * @param {{ mondes: any[], outils: { name: string, annotations?: any }[], journal?: (t: string) => void, filtre?: string }} o
 */
export async function lancerMatrice({ mondes, outils, journal = () => {}, filtre }) {
  const P = registre();
  const info = registre(); // non bloquant : titres hors balises
  const chiffres = { cas: 0, appels: 0, ok: 0, refus: 0, invalides: 0, pannes: 0, comparaisonsRest: 0, ecartsRest: 0, ecartsAttendus: 0, fuitesLangue: 0, textesHorsBalises: 0, titresHorsBalises: 0, outilsSansCas: 0, casSansOutil: 0 };
  const parNom = new Map(outils.map((t) => [t.name, t]));
  const couvre = new Set();

  // un outil du serveur sans cas fait échouer la couche ; un cas sans outil aussi (cas périmé)
  const avecCas = new Set(CAS.map((c) => c.outil));
  for (const t of outils) if (!avecCas.has(t.name)) { chiffres.outilsSansCas++; P.noter(`sanscas:${t.name}`, `outil ${t.name} sans cas dans le banc (test/forge/lib/mcp-cas.mjs)`, `outil:${t.name}`); }
  for (const n of avecCas) if (!parNom.has(n)) { chiffres.casSansOutil++; P.noter(`sansoutil:${n}`, `cas du banc pour un outil que le serveur n’offre pas : ${n}`, `outil:${n}`); }

  const cas = CAS.filter((c) => parNom.has(c.outil) && (!filtre || c.outil.includes(filtre)));
  chiffres.cas = cas.length;

  async function unMonde(w) {
    for (const c of cas) {
      const lectureSeule = parNom.get(c.outil)?.annotations?.readOnlyHint === true;
      const libelle = `${c.outil}${c.nom ? ` [${c.nom}]` : ''}`;
      let propre = true;
      for (const etat of c.global ? ['active'] : ETATS) {
        const C = w.camps[etat];
        for (const role of ROLES) {
          const ou = `outil:${c.outil} ${w.lang}/${etat}/${role}${c.nom ? ` (${c.nom})` : ''}`;
          const attendu = verdictAttendu(c, etat, role, { lectureSeule });
          let p;
          try { p = c.prep ? await c.prep(C, w, role) : undefined; } catch (e) { P.noter(`prep:${libelle}`, `${libelle} : préparation impossible (${e.message})`, ou); propre = false; continue; }
          const args = c.args(C, w, role, p);
          const res = await appeler(w.m[role], c.outil, args);
          chiffres.appels++;
          const v = verdictOutil(res);
          chiffres[{ ok: 'ok', refus: 'refus', invalide: 'invalides', panne: 'pannes' }[v.verdict]]++;
          const txt = res.exception ? res.exception.message : texteDe(res);
          if (v.verdict !== attendu) {
            chiffres.ecartsAttendus++; propre = false;
            P.noter(`verdict:${libelle}:${etat}:${role}:${v.verdict}`, `${libelle} : ${w.lang}/${etat}/${role} attendu « ${attendu} », obtenu « ${v.verdict} »${v.code ? ` (${v.code})` : ''} — ${extrait(txt)}`, ou);
          }
          // même verdict que la route REST équivalente (même acteur, cible préparée de la même façon)
          if (c.rest && (!c.restEtats || c.restEtats.includes(etat))) {
            let p2 = p;
            try { if (c.prep) p2 = await c.prep(C, w, role); } catch { p2 = p; }
            const q = c.rest(C, w, role, p2);
            const cli = w.u[role];
            const r = q.m === 'GET' ? await cli.get(q.p) : q.m === 'DELETE' ? await cli.del(q.p) : q.m === 'PATCH' ? await cli.patch(q.p, q.b) : await cli.post(q.p, q.b);
            chiffres.comparaisonsRest++;
            const vr = verdictRest(r);
            const non = (x) => (x === 'refus' || x === 'invalide' ? 'non' : x);
            if (vr.verdict !== v.verdict && non(vr.verdict) === non(v.verdict)) {
              // refus d'un côté, demande invalide de l'autre (ordre des vérifications) : signalé, non bloquant
              info.noter(`rest~:${libelle}:${etat}:${role}`, `${libelle} : ${w.lang}/${etat}/${role} l’outil dit « ${v.verdict} »${v.code ? ` (${v.code})` : ''}, la route ${q.m} ${q.p.replace(C.B, '…')} dit « ${vr.verdict} » (${r.status}${vr.code ? ` ${vr.code}` : ''})`, ou);
            } else if (vr.verdict !== v.verdict) {
              chiffres.ecartsRest++; propre = false;
              P.noter(`rest:${libelle}:${etat}:${role}`, `${libelle} : ${w.lang}/${etat}/${role} l’outil dit « ${v.verdict} »${v.code ? ` (${v.code})` : ''}, la route ${q.m} ${q.p.replace(C.B, '…')} dit « ${vr.verdict} » (${r.status}${vr.code ? ` ${vr.code}` : ''})`, ou);
            }
          }
          if (res.exception) continue;
          // forme
          if (v.verdict === 'ok') {
            const f = [...formeGenerale(res), ...(c.forme ? [c.forme(res, C, w, role)].filter(Boolean) : [])];
            for (const m of f) { propre = false; P.noter(`forme:${libelle}:${m.slice(0, 40)}`, `${libelle} : forme de la sortie — ${m}`, ou); }
          } else if (!txt.trim()) { propre = false; P.noter(`forme:${libelle}:vide`, `${libelle} : erreur sans texte`, ou); }
          // langue
          const fuites = w.lang === 'en' ? francaisDansAnglais(txt) : anglaisDansFrancais(res);
          if (fuites.length) {
            chiffres.fuitesLangue++; propre = false;
            P.noter(`langue:${libelle}:${fuites[0].slice(0, 30)}`, `${libelle} : ${w.lang === 'en' ? 'français dans la sortie anglaise' : 'erreur anglaise pour un compte français'} — « ${extrait(fuites[0], 90)} »`, ou);
          }
          // texte des membres
          const hb = marqueursHorsBalises(txt);
          if (hb.textes.length) {
            chiffres.textesHorsBalises++; propre = false;
            P.noter(`balises:${libelle}:${hb.textes.map((k) => w.mk.table.get(k)?.ou).join(',')}`, `${libelle} : texte des membres hors <member_content> (${hb.textes.map((k) => w.mk.table.get(k)?.ou || k).join(', ')})`, ou);
          }
          if (hb.titres.length) {
            chiffres.titresHorsBalises++;
            info.noter(`titres:${libelle}`, `${libelle} : titres ou noms des membres hors <member_content> (${[...new Set(hb.titres.map((k) => w.mk.table.get(k)?.ou || k))].slice(0, 4).join(', ')})`, ou);
          }
        }
      }
      if (propre) couvre.add(`outil:${c.outil}`);
    }
  }
  for (const w of mondes) journal(`QA6 matrice : monde ${w.lang}…`);
  await Promise.all(mondes.map(unMonde));
  // un outil n'est « couvert » que si tous ses cas sont passés dans les deux langues
  const echecs = new Set(P.liste().map((x) => /^outil:([a-z_]+)/.exec(x.ou)?.[1]).filter(Boolean));
  for (const k of [...couvre]) if (echecs.has(k.slice(6))) couvre.delete(k);
  return { problemes: P.liste(), infos: info.liste(), chiffres, couvre: [...couvre].sort() };
}

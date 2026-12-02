// Import depuis Tobin HQ (sauvegarde JSON « app: Tobin HQ ») : tout arrive dans l'espace PRIVÉ de l'importateur.
// Le joueur choisit ensuite ce qu'il publie. Ré-importer ne crée pas de doublons (clé data.importKey).
import { bad } from '../lib/errors.js';
import * as entries from './entries.js';
import * as characters from './characters.js';
import { loadRules } from './characters.js';

const QUEST_STATUS = { ouverte: 'open', 'en cours': 'active', encours: 'active', terminee: 'done', 'terminée': 'done', abandonnee: 'abandoned', 'abandonnée': 'abandoned', personnelle: 'personal' };

/** Regroupe docs ('coll/id' → valeur) et colls ({coll: [{id,…}]}) en { singletons, colls }. */
export function normalizeBackup(b) {
  if (!b || typeof b !== 'object' || b.app !== 'Tobin HQ' || typeof b.docs !== 'object') throw bad('Ce fichier n’est pas une sauvegarde Tobin HQ.');
  const colls = {};
  const singletons = {};
  for (const [k, v] of Object.entries(b.docs || {})) {
    const [c, id] = k.split('/');
    if (c === 'tobin') singletons[id] = v;
    else (colls[c] ||= []).push({ id, ...v });
  }
  for (const [c, items] of Object.entries(b.colls || {})) {
    const have = new Set((colls[c] || []).map((x) => x.id));
    for (const it of items || []) if (it?.id && !have.has(it.id)) (colls[c] ||= []).push(it);
  }
  return { singletons, colls, date: b.date };
}

function existingKeys(ctx, actor) {
  const m = new Map();
  for (const r of ctx.db.prepare("SELECT id, json_extract(data, '$.importKey') k FROM entries WHERE campaign_id = ? AND owner_id = ? AND json_extract(data, '$.importKey') IS NOT NULL").all(actor.campaignId, actor.userId)) m.set(r.k, r.id);
  return m;
}

/** Aperçu sans rien écrire. */
export function preview(backup) {
  const { singletons, colls } = normalizeBackup(backup);
  const count = (c, t) => (colls[c] || []).filter((x) => !t || x.type === t).length;
  return {
    character: singletons.fiche?.nom || null,
    journal: { places: count('journal', 'lieu'), quests: count('journal', 'quete'), clues: count('journal', 'indice'), npcs: count('journal', 'pnj'), questions: count('journal', 'question') },
    party: count('groupe'), bestiary: count('bestiaire'), sessions: count('sessions'), registry: count('registre'),
    inventory: (singletons.inventaire?.items || []).length,
  };
}

export async function importTobin(ctx, actor, backup, { character = true } = {}) {
  const { singletons, colls } = normalizeBackup(backup);
  const keys = existingKeys(ctx, actor);
  const idMap = new Map();
  const out = { character: null, created: 0, skipped: 0, linked: 0 };
  const mk = (key, input) => {
    if (keys.has(key)) { idMap.set(key, keys.get(key)); out.skipped++; return keys.get(key); }
    const e = entries.create(ctx, actor, { visibility: 'private', ...input, data: { ...(input.data || {}), importKey: key, importedFrom: 'tobinhq' } });
    idMap.set(key, e.id); keys.set(key, e.id); out.created++;
    return e.id;
  };

  // Personnage
  if (character && singletons.fiche) {
    const R = await loadRules().catch(() => null);
    const sheet = R?.migrateTobin ? R.migrateTobin(singletons.etat || {}, singletons.fiche || {}, singletons.inventaire || {}) : fallbackSheet(singletons);
    const name = sheet.name || singletons.fiche.nom || 'Personnage importé';
    const already = ctx.db.prepare("SELECT id FROM characters WHERE campaign_id = ? AND owner_id = ? AND json_extract(sheet, '$.importedFrom') = 'tobinhq'").get(actor.campaignId, actor.userId);
    if (already) out.character = { id: already.id, skipped: true };
    else {
      sheet.importedFrom = 'tobinhq';
      const c = await characters.create(ctx, actor, { name, sheet, shareGroup: 'status', shareGm: 'full', theme: 'tobin' });
      out.character = { id: c.id, name: c.name };
    }
  }

  // Journal
  for (const j of colls.journal || []) {
    const key = `tobinhq:journal:${j.id}`;
    const common = { title: j.titre || 'Sans titre' };
    if (j.type === 'lieu') mk(key, { ...common, type: 'place', body: [j.description, j.notes].filter(Boolean).join('\n\n'), data: { tags: [], map: j.x != null ? { x: j.x, y: j.y } : undefined } });
    else if (j.type === 'quete') mk(key, { ...common, type: 'quest', body: [j.source ? `Source : ${j.source}` : '', j.notes].filter(Boolean).join('\n\n'), data: { status: QUEST_STATUS[String(j.statut || '').toLowerCase()] || 'open', personal: j.statut === 'personnelle' } });
    else if (j.type === 'indice') mk(key, { ...common, type: 'clue', body: [j.source ? `Source : ${j.source}` : '', j.notes].filter(Boolean).join('\n\n'), data: { session: j.session || null, brandobaris: !!j.brandobaris } });
    else if (j.type === 'pnj') mk(key, { ...common, type: 'npc', body: [j.qui, j.lieu ? `Lieu : ${j.lieu}` : '', j.notes].filter(Boolean).join('\n\n'), data: { attitude: j.attitude || null, role: j.qui || null, shoe: j.chaussure || null } });
    else if (j.type === 'question') mk(key, { ...common, type: 'question', body: j.reponse ? `Réponse : ${j.reponse}` : '', data: { resolved: !!j.resolue, answer: j.reponse || '' } });
    else mk(key, { ...common, type: 'note', body: j.notes || j.description || '' });
  }
  // Liens du journal
  for (const j of colls.journal || []) {
    const from = idMap.get(`tobinhq:journal:${j.id}`);
    for (const l of j.liens || []) {
      const to = idMap.get(`tobinhq:journal:${l}`);
      if (from && to) { try { entries.link(ctx, actor, from, to, 'related'); out.linked++; } catch { /* */ } }
    }
  }
  // Groupe (autres personnages, tels que je les connais)
  for (const g of colls.groupe || []) {
    mk(`tobinhq:groupe:${g.id}`, { type: 'note', title: g.perso || 'Allié', body: [`Joueur : ${g.joueur || '?'}`, `${g.espece || ''} ${g.classe || ''}`.trim(), g.role, g.apports ? `Apports : ${g.apports}` : '', g.notes].filter(Boolean).join('\n\n'), data: { tags: ['groupe'], partyMember: true, player: g.joueur || null } });
  }
  // Bestiaire
  for (const b of colls.bestiaire || []) {
    mk(`tobinhq:bestiaire:${b.id}`, { type: 'creature', title: b.nom || 'Créature', body: b.notes || '', data: { srd: b.srd ? { kind: 'monstre', id: b.srd } : null, status: b.statut || null, session: b.session || null } });
  }
  // Sessions et leur fil
  for (const s of colls.sessions || []) {
    const sid = mk(`tobinhq:session:${s.id}`, { type: 'session', title: `Session ${s.numero || ''}${s.date ? ` · ${s.date}` : ''}`.trim(), body: s.resume || '', data: { number: s.numero || null, date: s.date || null, present: s.presents || [], status: s.statut === 'terminee' ? 'ended' : 'planned', startedAt: s.debut || null, endedAt: s.fin || null, notesEN: s.notesEN || null } });
    for (const n of s.notes || []) mk(`tobinhq:session:${s.id}:${n.id}`, { type: 'event', title: String(n.txt || '').slice(0, 80), body: n.txt || '', sessionId: sid, data: { at: n.t || null } });
  }
  // Registre → collection
  if ((colls.registre || []).length) {
    const cid = mk('tobinhq:registre', { type: 'collection', title: 'Registre des chaussures gauches', body: 'Le registre de Lefty, importé de Tobin HQ.', data: { fields: ['piece', 'proprietaire', 'lieu', 'etat', 'odeur', 'matiere', 'taille', 'valeur', 'statut'], icon: 'boot' } });
    for (const r of colls.registre) {
      mk(`tobinhq:registre:${r.id}`, { type: 'collection_item', title: r.piece || 'Pièce', parentId: cid, body: r.notes || '', data: { n: r.n, kind: r.type, piece: r.piece, proprietaire: r.proprietaire, lieu: r.lieu, date: r.date, session: r.session, etat: r.etat, odeur: r.odeur, odeurNiv: r.odeurNiv, matiere: r.matiere, taille: r.taille, valeur: r.valeurTobin, statut: r.statut, quete: !!r.quete } });
    }
  }
  // Historique → une note privée
  const hist = (colls.historique || []).flatMap((h) => h.entries || []);
  if (hist.length) mk('tobinhq:historique', { type: 'note', title: 'Historique Tobin HQ', body: hist.map((h) => `- ${String(h.t).replace('T', ' ')} · ${h.q}${h.d ? ` — ${h.d}` : ''}`).join('\n'), data: { tags: ['historique'] } });
  return out;
}

function fallbackSheet(s) {
  const f = s.fiche || {}, e = s.etat || {};
  return {
    name: f.nom, species: f.espece, classes: [{ id: String(f.classe || '').toLowerCase(), level: e.niveau || 1, subclass: f.sousclasse ? String(f.sousclasse).toLowerCase() : null }], level: e.niveau || 1,
    abilities: f.carac || {}, hp: { current: e.pv?.actuels ?? 0, max: e.pv?.max ?? 0, temp: e.pv?.temp ?? 0 }, conditions: (e.conditions || []).map((c) => (typeof c === 'string' ? { id: c, name: c } : c)),
    money: { pp: e.argent?.pp || 0, gp: e.argent?.po || 0, ep: e.argent?.pe || 0, sp: e.argent?.pa || 0, cp: e.argent?.pc || 0 },
    inventory: (s.inventaire?.items || []).map((i) => ({ id: i.id, name: i.nom, nameEn: i.en, qty: i.qte, cat: i.cat, note: i.note, tracked: !!i.suivi })),
    exhaustion: e.epuisement || 0, inspiration: !!e.insp, deathSaves: { success: e.mort?.succes || 0, failure: e.mort?.echecs || 0 },
  };
}

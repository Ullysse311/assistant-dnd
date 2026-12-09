// Accès des routes de server/routes/data.js (fichiers, clés, Slack, Claude dans l'appli, exports, Livre, import « … HQ »)
import { PNG, formulaireFichier } from '../lib/api-monde.mjs';

/** Fichier privé neuf du joueur. */
const fichierNeuf = async (m, f) => {
  const r = await m.clients.joueur.req('POST', `/api/campaigns/${f.cid}/assets`, { form: formulaireFichier(PNG, 'jetable.png', { visibility: 'private' }) });
  if (r.status !== 201) throw new Error(`fichier : ${r.status} ${r.text.slice(0, 100)}`);
  return { params: { id: r.body.id } };
};
/** Les routes /me/secrets changent la clé personnelle : un compte neuf pour chaque acteur connecté (le monde garde les siennes). */
const compteJetable = async (m, f, a) => (m.comptes[a] && a !== 'bloque' ? { cookie: m.cookieDe(m.nouveauCompte('forge-cle').id) } : {});
/** Webhook Slack de la campagne posé directement (l'envoi s'arrête alors à l'environnement d'essai : 409 essai). */
const webhookSlack = async (m, f) => {
  const secrets = await m.imp('server/services/secrets.js');
  secrets.setSecret(m.ctx, 'campaign', f.cid, 'slack_webhook', 'https://hooks.slack.com/services/FORGE/FORGE/forge');
  return {};
};
/** Sauvegarde « … HQ » minimale (aucun nom réel) ; importée sans personnage. */
const SAUVEGARDE = {
  app: 'Forge HQ', v: 1, date: '2026-01-01',
  docs: { 'forge/fiche': { nom: 'Héros de la Forge' }, 'forge/etat': {} },
  colls: { journal: [{ id: 'forge-j1', type: 'lieu', titre: 'Lieu de la Forge', texte: 'Un lieu.' }] },
};
const IMPORT = { attendu: 'ecrivain', corps: { backup: SAUVEGARDE, character: false } };
const APERCU = { attendu: 'membre', corps: SAUVEGARDE };
const MJ_SEULS = { attendu: 'mj' };

export default {
  'POST /campaigns/:cid/assets': { attendu: 'ecrivain', ok: 201, formulaire: () => formulaireFichier(PNG, 'forge.png', { visibility: 'private' }) },
  'GET /campaigns/:cid/assets': { attendu: 'membre' },
  'GET /campaigns/:cid/assets/:id': {
    attendu: 'proprio',
    variantes: [
      { nom: 'fichier privé du joueur' },
      { nom: 'image publiée par le MJ', attendu: 'membre', params: { id: 'image' } },
    ],
  },
  // 3.0 (VP11) : image de remplacement floue, mêmes droits que le fichier
  'GET /campaigns/:cid/assets/:id/flou': {
    attendu: 'proprio',
    variantes: [
      { nom: 'fichier privé du joueur' },
      { nom: 'image publiée par le MJ', attendu: 'membre', params: { id: 'image' } },
    ],
  },
  // seul l'auteur modifie (les autres ne le voient pas : 404) ; refusé dans une campagne archivée
  'PATCH /campaigns/:cid/assets/:id': { attendu: 'proprio', corps: { name: 'Fichier de la Forge' } },
  // un fichier privé neuf du joueur : lui seul le supprime (le MJ ne lit pas un fichier privé : 404)
  'DELETE /campaigns/:cid/assets/:id': { attendu: 'proprio', avant: fichierNeuf, avantTous: true },
  'GET /me/secrets': { attendu: 'compte' },
  'PUT /me/secrets/:kind': { attendu: 'compte', avant: compteJetable, avantTous: true, corps: { value: 'sk-ant-forge-nouvelle-cle-0000' } },
  'DELETE /me/secrets/:kind': { attendu: 'compte', avant: compteJetable, avantTous: true },
  'GET /campaigns/:cid/secrets': MJ_SEULS,
  'PUT /campaigns/:cid/secrets/:kind': { ...MJ_SEULS, corps: { value: 'sk-ant-forge-campagne-0000' } },
  'DELETE /campaigns/:cid/secrets/:kind': MJ_SEULS,
  'GET /campaigns/:cid/slack': { attendu: 'membre' },
  // webhook posé : l'envoi est refusé par l'environnement d'essai (rien ne part) ; l'invité ne publie pas
  'POST /campaigns/:cid/slack': { attendu: 'ecrivain', module: 'slack', ok: '409 essai', avant: webhookSlack, avantTous: true, corps: { text: 'Message de la Forge', confirm: true } },
  'GET /campaigns/:cid/ai': { attendu: 'membre' },
  // 3.1 (IA6) : aperçu de l'écran donné à Claude (résumé projeté avec les droits du lecteur ; aucun appel à Claude)
  'GET /campaigns/:cid/ai/screen': {
    attendu: 'membre', module: 'claude', requete: { view: 'combat' },
    variantes: [{ nom: 'combat' }, { nom: 'fiche', requete: { view: 'fiche' } }, { nom: 'écran inconnu', requete: { view: 'settings' } }],
  },
  // faux client IA (monde) avec la clé personnelle de chacun
  'POST /campaigns/:cid/ai': {
    attendu: 'membre', module: 'claude', corps: { mode: 'ask', input: 'Question de la Forge' },
    variantes: [{ nom: 'question' }, { nom: 'générateur (MJ)', attendu: 'mj', sauf: { mjinv: 403 }, corps: { mode: 'generator', input: 'Une auberge' } },
      // 3.2 (MJ3) : brouillon de session ; la matière est relue par le serveur avec les droits du MJ, rien n'est créé
      { nom: 'brouillon de session (MJ)', attendu: 'mj', sauf: { mjinv: 403 }, corps: { mode: 'plan', input: 'Une session courte' } }],
  },
  'GET /campaigns/:cid/export': {
    attendu: 'membre',
    variantes: [
      { nom: 'json' },
      { nom: 'markdown lisible', requete: { format: 'md', scope: 'readable' } },
      { nom: 'agenda', requete: { format: 'ics' } },
    ],
  },
  'GET /campaigns/:cid/book': { attendu: 'membre', module: 'livre' },
  'POST /campaigns/:cid/import/hq/preview': APERCU,
  'POST /campaigns/:cid/import/hq': IMPORT,
  'POST /campaigns/:cid/import/tobinhq/preview': APERCU,
  'POST /campaigns/:cid/import/tobinhq': IMPORT,
};

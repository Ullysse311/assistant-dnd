/* Action de fiche « chronicle » (2.8, J7) : le joueur enrichit la chronique de son personnage (ligne écrite à la main,
   ligne générée masquée ou rendue, légende). Elle passe par apply() comme les autres actions (révision, historique,
   annulation) ; le modèle et sa validation sont dans shared/chronicle.js. Rien d'autre de la fiche ne change. */
import { fail } from './util.js';
import { chronicleOp, isEmptyChronicle } from '../chronicle.js';

const WHY = {
  op: ['Chronique : opération inconnue (add, edit, remove, hide, show, note).', 'Chronicle: unknown operation (add, edit, remove, hide, show, note).'],
  text: ['Chronique : le texte de la ligne est vide.', 'Chronicle: the line has no text.'],
  date: ['Chronique : date invalide (AAAA-MM-JJ).', 'Chronicle: invalid date (YYYY-MM-DD).'],
  id: ['Chronique : ligne introuvable.', 'Chronicle: line not found.'],
  key: ['Chronique : ligne générée introuvable.', 'Chronicle: generated line not found.'],
  full: ['Chronique : trop de lignes (200 lignes écrites, 500 masquées, 300 légendes au plus).', 'Chronicle: too many lines (at most 200 written, 500 hidden, 300 captions).'],
};

function run(s, a, ctx) {
  const { t } = ctx;
  const draw = () => (ctx.rng ? ctx.rng(36 ** 6) : 1 + Math.floor(Math.random() * 36 ** 6));
  const today = String(ctx.now || new Date().toISOString()).slice(0, 10);
  const r = chronicleOp(s.chronicle, a || {}, { newId: () => `m${draw().toString(36)}`, today });
  if (!r.ok) fail(t(...(WHY[r.code] || WHY.op)), `chronicle-${r.code}`);
  if (isEmptyChronicle(r.chronicle)) delete s.chronicle; else s.chronicle = r.chronicle;
  const w = r.what;
  const Q = {
    add: ['Chronique : ligne ajoutée', 'Chronicle: line added'],
    edit: ['Chronique : ligne modifiée', 'Chronicle: line edited'],
    remove: ['Chronique : ligne retirée', 'Chronicle: line removed'],
    hide: ['Chronique : ligne masquée', 'Chronicle: line hidden'],
    show: ['Chronique : ligne affichée de nouveau', 'Chronicle: line shown again'],
    note: [w.text ? 'Chronique : légende' : 'Chronique : légende retirée', w.text ? 'Chronicle: caption' : 'Chronicle: caption removed'],
  }[w.op];
  return { q: t(...Q), d: w.text || '', msgs: [], data: { op: w.op, ...(w.id ? { id: w.id } : {}), ...(w.key ? { key: w.key } : {}) } };
}

/**
 * Actions de la chronique (même forme que SPELL_ACTIONS : run(s, a, ctx, api)).
 * @type {ReadonlyArray<import('./types.js').RuleAction>}
 */
export const CHRONICLE_ACTIONS = Object.freeze([
  { name: 'chronicle', fr: 'Chronique du personnage : ligne écrite à la main (ajout, modification, retrait), ligne générée masquée ou rendue, légende', en: 'Character chronicle: hand-written line (add, edit, remove), generated line hidden or shown, caption', args: 'op: add|edit|remove|hide|show|note, id?, key?, text?, date? (YYYY-MM-DD), game?', run },
].map((x) => Object.freeze(x)));

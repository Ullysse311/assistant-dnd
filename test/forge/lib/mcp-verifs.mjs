// Forge, couche QA6 : vérifications d'une réponse du connecteur (verdict, forme, langue, texte des membres balisé).
import { frenchLeaks } from '../../server/mcp-helpers.js';

const REFUS = new Set(['forbidden', 'not_found', 'campaign_archived', 'module_off', 'no_campaign', 'unauthorized', 'ref_hidden']);
const PANNE = new Set(['internal', 'internal_error', 'server_error']);

/** Texte d'un résultat d'outil (blocs « text » seulement). */
export const texteDe = (r) => (r?.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
/** Code d'erreur d'un résultat d'outil en erreur : « Erreur (code) : … » / « Error (code): … ». */
export const codeDe = (txt) => /^(?:Erreur|Error) \(([a-z_]+)\)/.exec(String(txt))?.[1] || null;

/**
 * Verdict d'un appel d'outil : 'ok' | 'refus' | 'invalide' | 'panne', avec le code d'erreur.
 * Une erreur JSON-RPC (exception du client) ou une erreur interne est une panne.
 */
export function verdictOutil(res) {
  if (res.exception) return { verdict: 'panne', code: `jsonrpc ${res.exception.code ?? ''}`.trim() };
  if (!res.isError) return { verdict: 'ok', code: null };
  const txt = texteDe(res);
  const code = codeDe(txt);
  if (!code) return { verdict: /internal|interne/i.test(txt) ? 'panne' : 'invalide', code: null };
  if (REFUS.has(code)) return { verdict: 'refus', code };
  if (PANNE.has(code)) return { verdict: 'panne', code };
  return { verdict: 'invalide', code };
}
/** Verdict d'une réponse REST. */
export function verdictRest(r) {
  if (r.status >= 200 && r.status < 300) return { verdict: 'ok', code: null };
  const code = r.body?.error?.code || null;
  if ([401, 403, 404].includes(r.status)) return { verdict: 'refus', code };
  if (r.status >= 500) return { verdict: 'panne', code: String(r.status) };
  return { verdict: 'invalide', code: `${r.status}${code ? ` ${code}` : ''}` };
}

const BLOC = /<member_content(?:\s[^>]*)?>[\s\S]*?<\/member_content>/g;
/** Texte hors des balises <member_content> (le reste est une donnée des membres). */
export const horsBalises = (txt) => String(txt).replace(BLOC, ' ');

/** Marqueurs de texte libre (zqm…) trouvés hors balises, et marqueurs de titres (zqt…) hors balises. */
export function marqueursHorsBalises(txt) {
  const dehors = horsBalises(txt);
  return {
    textes: [...new Set(dehors.match(/(?<![A-Za-z0-9])zqm\d+(?![A-Za-z0-9])/g) || [])],
    titres: [...new Set(dehors.match(/(?<![A-Za-z0-9])zqt\d+(?![A-Za-z0-9])/g) || [])],
  };
}

/** Forme générale d'un résultat d'outil : contenu texte non vide, contenu structuré objet, rien d'indéfini affiché. */
export function formeGenerale(res) {
  const out = [];
  if (!Array.isArray(res.content) || !res.content.length) out.push('content vide');
  for (const c of res.content || []) {
    if (c.type === 'text' && (typeof c.text !== 'string' || !c.text.trim())) out.push('bloc texte vide');
    if (!['text', 'image', 'resource', 'resource_link', 'audio'].includes(c.type)) out.push(`type de contenu inconnu ${c.type}`);
  }
  if (res.structuredContent !== undefined && (typeof res.structuredContent !== 'object' || res.structuredContent === null || Array.isArray(res.structuredContent))) out.push('structuredContent n’est pas un objet');
  const dehors = horsBalises(texteDe(res));
  for (const re of [/\[object Object\]/, /\bundefined\b/, /\bNaN\b/]) {
    const m = re.exec(dehors);
    if (m) out.push(`« ${m[0]} » affiché : …${dehors.slice(Math.max(0, m.index - 40), m.index + 20).replace(/\s+/g, ' ')}…`);
  }
  return out;
}

/** Fragments français d'un texte destiné à un compte anglais (données des membres comprises : le monde anglais est en anglais). */
export function francaisDansAnglais(txt, allow = []) {
  return frenchLeaks(txt, allow);
}

/** Un texte destiné à un compte français : une erreur commence par « Erreur ( » et n'est pas une phrase anglaise brute. */
export function anglaisDansFrancais(res) {
  if (!res.isError) return [];
  const txt = texteDe(res);
  if (/^Error\b/.test(txt)) return [txt.slice(0, 120)];
  return [];
}

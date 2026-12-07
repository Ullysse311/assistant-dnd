// Comptes supprimés (2.8, lot 7, A10) : la ligne du compte reste, vidée (services/account.js), avec le nom affiché
// « Ancien membre » : tout ce que le compte avait montré aux autres (entrées communes, commentaires, jets) garde ainsi un
// auteur, anonyme. Pour un lecteur anglophone, ce nom est traduit ici, à la sortie : réponses JSON de l'API (seules les
// valeurs exactement égales à « Ancien membre », jamais le texte libre) et textes du connecteur Claude.
import { FORMER_NAME } from '../../shared/compte.js';
import { langOf } from './i18n.js';

const FR_JSON = JSON.stringify(FORMER_NAME.fr);
const EN_JSON = JSON.stringify(FORMER_NAME.en);

/** Nombre de comptes supprimés, gardé en mémoire : aucun travail de plus tant qu'il n'y en a aucun. */
export function formerCount(ctx) {
  if (ctx.formerCount == null) ctx.formerCount = ctx.db.prepare('SELECT COUNT(*) n FROM users WHERE deleted_at IS NOT NULL').get().n;
  return ctx.formerCount;
}
/** Un compte vient d'être supprimé. */
export function noteFormer(ctx) { ctx.formerCount = formerCount(ctx) + 1; }

/** Valeur JSON pour un lecteur anglophone : les chaînes « Ancien membre » deviennent « Former member ». */
export function formerJson(body) {
  const s = JSON.stringify(body);
  return s && s.includes(FR_JSON) ? JSON.parse(s.split(FR_JSON).join(EN_JSON)) : body;
}
/** Texte pour un lecteur anglophone (connecteur Claude). */
export const formerText = (text) => String(text).split(FORMER_NAME.fr).join(FORMER_NAME.en);

/** Middleware de l'API : traduit les réponses JSON pour un lecteur anglophone, s'il existe des comptes supprimés. */
export function formerNames(ctx) {
  return (req, res, next) => {
    if (!formerCount(ctx)) return next();
    const json = res.json.bind(res);
    res.json = (body) => json(langOf(req) === 'en' ? formerJson(body) : body);
    next();
  };
}

/** Résultat d'un outil du connecteur Claude pour un lecteur anglophone (texte et résultat structuré). */
export function formerTool(ctx, out) {
  if (!formerCount(ctx) || !out || typeof out !== 'object') return out;
  return {
    ...out,
    ...(Array.isArray(out.content) ? { content: out.content.map((c) => (c?.type === 'text' && typeof c.text === 'string' ? { ...c, text: formerText(c.text) } : c)) } : {}),
    ...(out.structuredContent ? { structuredContent: formerJson(out.structuredContent) } : {}),
  };
}

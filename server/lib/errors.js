/** Erreur métier avec code HTTP et code stable. */
export class AppError extends Error {
  constructor(status, code, message, extra) { super(message); this.status = status; this.code = code; this.extra = extra; }
}
export const bad = (msg = 'Requête invalide.', code = 'bad_request', extra) => new AppError(400, code, msg, extra);
export const unauthorized = (msg = 'Connexion requise.') => new AppError(401, 'unauthorized', msg);
export const forbidden = (msg = 'Action non autorisée.') => new AppError(403, 'forbidden', msg);
export const notFound = (msg = 'Introuvable.') => new AppError(404, 'not_found', msg);
export const conflict = (msg = 'Conflit : la donnée a changé entre-temps.', extra) => new AppError(409, 'conflict', msg, extra);
export const tooLarge = (msg = 'Trop volumineux.') => new AppError(413, 'too_large', msg);

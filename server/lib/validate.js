// Petites validations d'entrée (lèvent une erreur 400 claire)
import { bad } from './errors.js';
export function str(v, { name = 'champ', min = 0, max = 10000, optional = false, trim = true } = {}) {
  if (v == null || v === '') { if (optional) return undefined; if (min > 0) throw bad(`Le ${name} est obligatoire.`, 'missing_' + name); return ''; }
  if (typeof v !== 'string' && typeof v !== 'number') throw bad(`Le ${name} doit être un texte.`);
  let s = String(v); if (trim) s = s.trim();
  if (s.length < min) throw bad(`Le ${name} est trop court (${min} caractères minimum).`);
  if (s.length > max) throw bad(`Le ${name} est trop long (${max} caractères maximum).`);
  return s;
}
export function oneOf(v, list, { name = 'champ', optional = false, def } = {}) {
  if (v == null || v === '') { if (optional) return def; throw bad(`Le ${name} est obligatoire.`); }
  if (!list.includes(v)) throw bad(`Valeur invalide pour ${name}.`);
  return v;
}
export function int(v, { name = 'nombre', min = -1e9, max = 1e9, optional = false, def } = {}) {
  if (v == null || v === '') { if (optional) return def; throw bad(`Le ${name} est obligatoire.`); }
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw bad(`Le ${name} doit être un entier entre ${min} et ${max}.`);
  return n;
}
export function obj(v, { name = 'objet', optional = true, maxBytes = 200000 } = {}) {
  if (v == null) { if (optional) return undefined; throw bad(`Le ${name} est obligatoire.`); }
  if (typeof v !== 'object' || Array.isArray(v)) throw bad(`Le ${name} doit être un objet.`);
  if (Buffer.byteLength(JSON.stringify(v)) > maxBytes) throw bad(`Le ${name} est trop volumineux.`, 'too_large');
  return v;
}
export const bool = (v, def = false) => (v == null ? def : v === true || v === 1 || v === '1' || v === 'true');

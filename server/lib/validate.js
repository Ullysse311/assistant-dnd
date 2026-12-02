// Petites validations d'entrée (lèvent une erreur 400 claire)
import { bad } from './errors.js';
export function str(v, { name = 'champ', min = 0, max = 10000, optional = false, trim = true } = {}) {
  if (v == null || v === '') { if (optional) return undefined; if (min > 0) throw bad(`Champ « ${name} » obligatoire.`, 'missing_field', { field: name }); return ''; }
  if (typeof v !== 'string' && typeof v !== 'number') throw bad(`Champ « ${name} » : texte attendu.`, 'bad_request', { field: name });
  let s = String(v); if (trim) s = s.trim();
  if (s.length < min) throw bad(`Champ « ${name} » trop court (${min} caractères minimum).`, 'too_short', { field: name, min });
  if (s.length > max) throw bad(`Champ « ${name} » trop long (${max} caractères maximum).`, 'too_long', { field: name, max });
  return s;
}
export function oneOf(v, list, { name = 'champ', optional = false, def } = {}) {
  if (v == null || v === '') { if (optional) return def; throw bad(`Champ « ${name} » obligatoire.`, 'missing_field', { field: name }); }
  if (!list.includes(v)) throw bad(`Valeur invalide pour « ${name} ».`, 'bad_value', { field: name });
  return v;
}
export function int(v, { name = 'nombre', min = -1e9, max = 1e9, optional = false, def } = {}) {
  if (v == null || v === '') { if (optional) return def; throw bad(`Champ « ${name} » obligatoire.`, 'missing_field', { field: name }); }
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw bad(`Champ « ${name} » : nombre entier entre ${min} et ${max} attendu.`, 'bad_number', { field: name, min, max });
  return n;
}
export function obj(v, { name = 'objet', optional = true, maxBytes = 200000 } = {}) {
  if (v == null) { if (optional) return undefined; throw bad(`Champ « ${name} » obligatoire.`, 'missing_field', { field: name }); }
  if (typeof v !== 'object' || Array.isArray(v)) throw bad(`Champ « ${name} » : objet attendu.`, 'bad_request', { field: name });
  if (Buffer.byteLength(JSON.stringify(v)) > maxBytes) throw bad(`Champ « ${name} » trop volumineux.`, 'too_large', { field: name });
  return v;
}
export const bool = (v, def = false) => (v == null ? def : v === true || v === 1 || v === '1' || v === 'true');

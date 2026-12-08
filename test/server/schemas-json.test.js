// Convertisseur zod → JSON Schema (3.1, lot 7, BK6 ; server/schemas/json-schema.js) : les schémas de domaine (BK3) et
// ceux de /api/v1 deviennent des JSON Schema 2020-12 exacts, y compris les types tolérants de server/schemas/outils.js
// (z.custom, que zod seul traduirait par « n'importe quoi ») ; ce que zod accepte, le JSON Schema l'accepte, et
// inversement, sur une batterie de valeurs ; descriptions en français et en anglais.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { z } from 'zod';
import { SCHEMAS_DONNEES, SCHEMA_FICHE } from '../../server/schemas/index.js';
import { texte, nombre, entier, bool, id, parmi, date, heure, instant, https, liste, listeBrute, objet, objetBrut, dico, ou, lien } from '../../server/schemas/outils.js';
import { versJsonSchema, versJsonSchemas, decrire, decrit, formeDe } from '../../server/schemas/json-schema.js';

// ajv (draft 2020-12) est déjà installé avec le SDK MCP : il sert ici de juge indépendant (aucune dépendance ajoutée)
const require = createRequire(import.meta.url);
let Ajv = null;
try { Ajv = require('ajv/dist/2020.js'); Ajv = Ajv.default || Ajv; } catch { Ajv = null; }
const juge = () => new Ajv({ strict: true, allErrors: true, allowUnionTypes: true });

test('types tolérants : une forme JSON Schema pour chacun (jamais « n’importe quoi »)', () => {
  const champs = { texte: texte(), nombre: nombre(0, 5), entier: entier(1, 3), bool: bool(), id: id(), parmi: parmi(['a', 'b']), date: date(), heure: heure(),
    instant: instant(), https: https(), liste: liste(id()), listeBrute: listeBrute(), objet: objet({ x: nombre() }), objetBrut: objetBrut(), dico: dico(nombre()), ou: ou(texte(), nombre()), lien: lien() };
  const js = versJsonSchema(z.object(champs));
  assert.equal(js.$schema, 'https://json-schema.org/draft/2020-12/schema');
  for (const [k, v] of Object.entries(js.properties)) assert.ok(Object.keys(v).length > 0, `${k} : forme vide`);
  assert.deepEqual(js.properties.nombre.type, ['number', 'string', 'null']);
  assert.equal(js.properties.nombre.minimum, 0);
  assert.equal(js.properties.nombre.maximum, 5);
  assert.deepEqual(js.properties.parmi.enum, ['a', 'b', '', null]);
  assert.deepEqual(js.properties.entier.type, ['integer', 'string', 'null']);
  assert.equal(js.required, undefined, 'tous facultatifs');
  // morceau d'un autre schéma : sans $schema
  assert.equal(versJsonSchema(texte(), { racine: false }).$schema, undefined);
  assert.ok(formeDe(/** @type {any} */ (nombre())._zod?.def?.innerType), 'forme posée sur le type intérieur');
});

test('les 39 types d’entrée et la fiche : JSON Schema 2020-12 valables (strict), champs inconnus gardés', { skip: !Ajv && 'ajv absent' }, () => {
  const tous = versJsonSchemas({ ...SCHEMAS_DONNEES, fiche: SCHEMA_FICHE });
  assert.equal(Object.keys(tous).length, 40);
  const ajv = juge();
  for (const [k, js] of Object.entries(tous)) {
    assert.equal(js.type, 'object', k);
    assert.deepEqual(js.additionalProperties, {}, `${k} : objet lâche`);
    ajv.compile(js);
  }
});

test('concordance zod ↔ JSON Schema sur une batterie de valeurs', { skip: !Ajv && 'ajv absent' }, () => {
  const ajv = juge();
  const valeurs = [undefined, null, '', ' ', 'abc', 'a b', '12', ' 12 ', '-1.5', '2e3', '1.0', 7, 7.5, -3, 0, 1, 2, 99, true, false, [], [1, 'a'], {}, { x: 1 }, { x: 'z' },
    '2026-12-08', '2026-12-08T20:30:00Z', '2026-13', '20:30', '7:05:09', '25h', 'https://ex.org/a.png', 'HTTPS://EX.ORG', 'http://ex.org', 'javascript:alert(1)', 'x'.repeat(81), 'a', 'b', 'c'];
  const cas = { texte: texte(), nombre: nombre(), borne: nombre(0, 5), entier: entier(), entierBorne: entier(1, 3), bool: bool(), id: id(), parmi: parmi(['a', 'b']), date: date(), heure: heure(),
    instant: instant(), https: https(), listeId: liste(id()), listeBrute: listeBrute(), objet: objet({ x: nombre() }), objetBrut: objetBrut(), dico: dico(nombre()), ou: ou(texte(), nombre()), lien: lien() };
  // seule différence admise : les bornes d'un nombre écrit en texte (« 12 » pour un nombre de 0 à 5), que JSON Schema ne
  // sait pas dire (minimum et maximum ne valent que pour un nombre) : le JSON Schema les laisse passer, le serveur les refuse
  const bornes = new Set(['borne', 'entierBorne']);
  const ecarts = [];
  for (const [nom, s] of Object.entries(cas)) {
    const schema = z.object({ v: s });
    const valide = ajv.compile(versJsonSchema(schema));
    for (const v of valeurs) {
      const obj = v === undefined ? {} : { v };
      const a = schema.safeParse(obj).success;
      const b = valide(obj);
      if (a === b || (bornes.has(nom) && typeof v === 'string' && !a && b)) continue;
      ecarts.push(`${nom} ${JSON.stringify(v)} : zod ${a}, JSON Schema ${b}`);
    }
  }
  assert.deepEqual(ecarts, []);
});

test('une data d’entrée et une fiche ordinaires passent ; une valeur clairement fausse est refusée des deux côtés', { skip: !Ajv && 'ajv absent' }, () => {
  const ajv = juge();
  const quete = ajv.compile(versJsonSchema(SCHEMAS_DONNEES.quest));
  assert.equal(quete({ status: 'open', participants: ['abc123def456'], reward: '50 po', inconnu: { garde: true } }), true);
  assert.equal(quete({ status: 'peut-être' }), false);
  assert.equal(SCHEMAS_DONNEES.quest.safeParse({ status: 'peut-être' }).success, false);
  const fiche = ajv.compile(versJsonSchema(SCHEMA_FICHE));
  assert.equal(fiche({ name: 'Suivi léger', hp: 22, ac: 15 }), true);
  assert.equal(fiche({ name: 'X', hp: { current: '3', max: 5, temp: 0 }, skills: { stealth: 2, arcana: true }, money: { gp: '12' } }), true);
  assert.equal(fiche({ hp: 'beaucoup' }), false);
  assert.equal(SCHEMA_FICHE.safeParse({ hp: 'beaucoup' }).success, false);
});

test('descriptions bilingues, sortie (io) et forme calculée', () => {
  const s = z.object({ nom: decrit(z.string(), 'Nom du personnage', 'Character name'), n: decrit(nombre(), 'Nombre', 'Number'), d: z.string().default('x') });
  assert.equal(versJsonSchema(s).properties.nom.description, 'Nom du personnage');
  assert.equal(versJsonSchema(s, { lang: 'en' }).properties.nom.description, 'Character name');
  assert.equal(versJsonSchema(s, { lang: 'en' }).properties.n.description, 'Number');
  assert.deepEqual(versJsonSchema(s, { io: 'input' }).required, ['nom']);
  assert.deepEqual(versJsonSchema(s, { io: 'output' }).required.sort(), ['d', 'nom']);
  const pair = decrire(z.custom((v) => typeof v === 'number' && v % 2 === 0), { type: 'integer', multipleOf: 2 });
  assert.deepEqual(versJsonSchema(pair, { racine: false }), { type: 'integer', multipleOf: 2 });
  const deux = decrire(z.custom(() => true), (conv) => ({ anyOf: [conv(z.string()), conv(z.number())] }));
  const js = versJsonSchema(deux, { racine: false });
  // zod peut resserrer « anyOf » de types simples en une liste de types : même sens
  assert.ok(JSON.stringify(js) === '{"anyOf":[{"type":"string"},{"type":"number"}]}' || JSON.stringify(js) === '{"type":["string","number"]}', JSON.stringify(js));
});

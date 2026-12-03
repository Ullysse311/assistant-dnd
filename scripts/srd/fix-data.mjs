#!/usr/bin/env node
/* Corrige les données SRD de web/data d'après le PDF officiel du SRD 5.2.1 (anglais) et les tables de traduction
   de scripts/srd/patches.mjs. Idempotent : relancer le script ne change plus rien.
   Usage : node scripts/srd/fix-data.mjs [--pdf chemin/srd.pdf] [--only equipement,sorts,monstres,objets,classes,regles] [--dry]
   Voir docs : rapport du chantier B2 (/home/claude/v2/ws-B2-rapport.md). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { srdPdfPath, loadSrd, keyOf } from './srd-text.mjs';
import { fixEquipment } from './fix-equipment.mjs';
import { fixSpells } from './fix-spells.mjs';
import { fixMonsters } from './fix-monsters.mjs';
import { fixItems } from './fix-items.mjs';
import { fixClasses, fixRules, fixIndex } from './fix-classes.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(HERE, '../../web/data');
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const pdf = opt('--pdf') || srdPdfPath();
if (!pdf) { console.error('PDF du SRD 5.2.1 introuvable (--pdf ou SRD_PDF).'); process.exit(1); }
const only = (opt('--only') || 'equipement,sorts,monstres,objets,classes,regles,index').split(',');
const dry = args.includes('--dry');

const read = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
const write = (f, v) => {
  const txt = JSON.stringify(v);
  const before = fs.readFileSync(path.join(DATA, f), 'utf8');
  if (before === txt) { console.log(`${f} : inchangé`); return; }
  console.log(`${f} : ${dry ? 'serait modifié' : 'modifié'} (${before.length} → ${txt.length} octets)`);
  if (!dry) fs.writeFileSync(path.join(DATA, f), txt);
};
const srd = loadSrd(pdf);
const log = [];
const ctx = { srd, keyOf, log: (m) => log.push(m) };

if (only.includes('equipement')) write('srd-equipement.json', fixEquipment(read('srd-equipement.json'), ctx));
if (only.includes('sorts')) write('srd-sorts.json', fixSpells(read('srd-sorts.json'), ctx));
if (only.includes('monstres')) write('srd-monstres.json', fixMonsters(read('srd-monstres.json'), ctx));
if (only.includes('objets')) write('srd-objets.json', fixItems(read('srd-objets.json'), ctx));
if (only.includes('classes')) write('srd-classes.json', fixClasses(read('srd-classes.json'), { ...ctx, files: { sorts: read('srd-sorts.json') } }));
if (only.includes('regles')) write('srd-regles.json', fixRules(read('srd-regles.json'), ctx));
if (only.includes('index')) {
  const files = { sorts: read('srd-sorts.json'), monstres: read('srd-monstres.json'), objets: read('srd-objets.json'), equipement: read('srd-equipement.json'), classes: read('srd-classes.json'), regles: read('srd-regles.json') };
  write('srd-index.json', fixIndex(read('srd-index.json'), files, ctx));
}
for (const m of log) console.log('·', m);

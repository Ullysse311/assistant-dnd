/* Créatures (web/data/srd-monstres.json) recopiées des blocs de statistiques du SRD 5.2.1 (p. 254-364) :
   traits, actions, actions bonus, réactions et actions légendaires avec leur nom complet (« Fire Breath (Recharge 5–6) »,
   « Legendary Resistance (3/Day, or 4/Day in Lair) »), listes de sorts complètes (« At Will: … », « 1/Day Each: … »),
   nombre d'actions légendaires (lu), XP de repaire (xpLair), initiative du SRD (init, initScore), équipement (gear),
   vitesse (« Fly 90 ft. (hover) »), sens (« Passive Perception 19 »), taille (« Medium or Small »).
   Ajoute Octopus, Vampire et les lycanthropes en un seul bloc (comme le SRD) ; les anciennes fiches découpées par forme
   restent lisibles (rencontres enregistrées) mais sont marquées `legacy` et `see`, et sortent de l'index.
   La fiche « Mule » contenait les capacités de la pieuvre : elle reprend celles du SRD. Audit : A2 (données), D1-D4, E7. */
import { parseMonsters } from './parse.mjs';

const NEW_FR = { vampire: 'Vampire', werebear: 'Ours-garou', wereboar: 'Sanglier-garou', wererat: 'Rat-garou', weretiger: 'Tigre-garou', werewolf: 'Loup-garou', octopus: 'Pieuvre', 'giant-fly': 'Mouche géante', 'avatar-of-death': 'Avatar de la mort' };
const SPLIT = /^(Vampire|Werebear|Wereboar|Wererat|Weretiger|Werewolf), .* Form$/;
const CONDITIONS = /^(Blinded|Charmed|Deafened|Exhaustion|Frightened|Grappled|Incapacitated|Invisible|Paralyzed|Petrified|Poisoned|Prone|Restrained|Stunned|Unconscious)$/;
const slug = (s) => String(s).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const crNum = (c) => (/^\d+\/\d+$/.test(c) ? Number(c.split('/')[0]) / Number(c.split('/')[1]) : Number(c));

/** Immunités du SRD « Necrotic, Poison; Charmed, Exhaustion » → { imm, ci } (format des données). */
function immunities(s) {
  const parts = String(s || '').split(/;\s*/).filter(Boolean);
  let imm = '', ci = '';
  for (const p of parts) {
    if (p.split(/,\s*/).every((w) => CONDITIONS.test(w.trim()))) ci = p;
    else imm = p.toLowerCase();
  }
  return { imm, ci };
}
/** Fiche complète (format des données) depuis un bloc du PDF. */
function fromPdf(p) {
  const { imm, ci } = immunities(p.imm);
  return {
    id: slug(p.name), n: p.name.replace(/’/g, "'"), fr: NEW_FR[slug(p.name)] || p.name, sz: p.size, ty: p.type.replace(/ \(.*\)$/, '').toLowerCase(), al: p.align.toLowerCase(),
    ac: p.ac, hp: p.hp, hd: p.hd, spd: p.speed, ab: p.ab, sv: Object.entries(p.saves).map(([k, v]) => `${k.toUpperCase()} ${v >= 0 ? '+' : '−'}${Math.abs(v)}`).join(', '),
    sk: p.skills, sen: p.senses, lng: p.languages, cr: crNum(p.cr), xp: p.xp, pb: p.pb, vul: p.vul.toLowerCase(), res: p.res.toLowerCase(), imm, ci,
    tr: [], ac_: [], ba: [], re: [], la: [],
  };
}

export function fixMonsters(data0, ctx) {
  const { srd, keyOf, log } = ctx;
  const data = data0.filter((x) => x.id !== 'avatar-of-death');
  const known = new Map(data.map((m) => [keyOf(m.n), new Set(['tr', 'ac_', 'ba', 're', 'la'].flatMap((k) => (m[k] || []).map((e) => keyOf(String(e[0]).replace(/ \(.*\)$/, '')))))]));
  const pdf = parseMonsters(srd.lines);
  void known;
  const byName = new Map(pdf.map((p) => [keyOf(p.name), p]));
  const apply = (x, p) => {
    for (const k of ['tr', 'ac_', 'ba', 're', 'la']) x[k] = (p.sections[k] || []).map(([n, t]) => [n.replace(/’/g, "'"), t]);
    x.init = p.init; x.initScore = p.initScore;
    if (p.xpLair) x.xpLair = p.xpLair; else delete x.xpLair;
    if (p.lu) x.lu = p.lu; else delete x.lu;
    if (p.gear) x.gear = p.gear; else delete x.gear;
    x.spd = p.speed; x.sen = p.senses; x.sk = p.skills; x.sz = p.size;
    if (p.acNote) x.acNote = p.acNote; else delete x.acNote;
  };
  for (const x of data) {
    if (SPLIT.test(x.n)) { x.legacy = true; x.see = slug(x.n.split(',')[0]); continue; }
    const p = byName.get(keyOf(x.n));
    if (!p) { log(`créature absente du PDF : ${x.n}`); continue; }
    if (x.id === 'mule' && (x.tr || []).some((e) => /octopus/i.test(e[1]))) {
      Object.assign(x, { ...fromPdf(p), id: x.id, fr: x.fr });
      log('Mule : capacités de la pieuvre remplacées par celles du SRD');
    }
    if (x.cr === null || x.cr === undefined) Object.assign(x, { cr: crNum(p.cr), xp: p.xp, pb: p.pb }); // fiche ajoutée par une version précédente du script
    for (const [k, v] of [['ac', p.ac], ['hp', p.hp], ['xp', p.xp], ['pb', p.pb]]) if (x[k] !== v) log(`${x.n} : ${k} ${x[k]} ≠ SRD ${v}`);
    if (x.ab.join() !== p.ab.join()) log(`${x.n} : caractéristiques ${x.ab} ≠ SRD ${p.ab}`);
    apply(x, p);
  }
  const have = new Set(data.map((x) => keyOf(x.n)));
  for (const p of pdf) {
    // Avatar of Death (Mysterious Deck) : PV, FP et bonus de maîtrise dépendent de l'invocateur : pas une fiche de bestiaire
    if (have.has(keyOf(p.name)) || p.name === 'Avatar of Death') continue;
    const x = fromPdf(p);
    apply(x, p);
    if (p.name === 'Giant Fly') x.src = 'Figurine of Wondrous Power';
    data.push(x);
    log(`créature ajoutée : ${p.name}`);
  }
  data.sort((a, b) => a.n.localeCompare(b.n, 'en'));
  return data;
}

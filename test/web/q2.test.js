// Chantier Q2 (QA 2.0 du MJ et de l'administrateur), logique côté client sans navigateur : bilan de combat (MJ-11),
// annonce d'une carte publiée après coup (MJ-14), rapport d'expédition « 1 sur 4 » (MJ-16), effets d'objet (MJ-27),
// sauvegardes (MJ-25), textes FR/EN à parité et anglais sans français.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dealtOf, dealtText, bytesText, restoreCommands } from '../../web/src/views/_q2-logic.js';
import { reportDraft, targetName, effectValue, bonusTargets } from '../../web/src/views/_marches-logic.js';
import { generate, modelToData } from '../../shared/mapgen.js';
import { rleEncode } from '../../shared/mapdata.js';
import * as ED from '../../web/src/views/_carte-edit.js';
import q2 from '../../web/src/i18n/parts/q2-mj.js';
import admin from '../../web/src/i18n/parts/admin.js';
import marchesParts from '../../web/src/i18n/parts/marches.js';
import soirParts from '../../web/src/i18n/parts/soir.js';

const tr = (dict) => (k, v = {}) => {
  let s = dict[k];
  if (s && typeof s === 'object') s = v.n === 1 ? s.one : s.other;
  return String(s ?? k).replace(/\{(\w+)\}/g, (m, x) => (x in v ? String(v[x]) : m));
};

test('MJ-11 : dégâts du bilan plafonnés aux PV réels, le total annoncé entre parenthèses', () => {
  // 10 sur un gobelin à 10 PV, 30 annoncés sur un chef à 21 PV (plafonnés à 21), un soin de 5
  const log = [{ code: 'hp', p: { delta: -10 } }, { code: 'hp', p: { delta: -21, asked: -30 } }, { code: 'hp', p: { delta: 5 } }, { code: 'turn', p: {} }];
  assert.deepEqual(dealtOf({ log }), { real: 31, asked: 40 });
  assert.deepEqual(dealtOf({ dealt: { real: 31, asked: 40 }, log: [] }), { real: 31, asked: 40 }, 'chiffres du serveur (tout le journal) d’abord');
  assert.equal(dealtText({ real: 31, asked: 40 }, tr(q2.fr)), '31 (40 annoncés)');
  assert.equal(dealtText({ real: 31, asked: 40 }, tr(q2.en)), '31 (40 rolled)');
  assert.equal(dealtText({ real: 12, asked: 12 }, tr(q2.en)), '12');
});

test('MJ-14 : cases jamais annoncées (carte publiée après coup), puis depuis la dernière annonce ; fog.ann gardé par l’éditeur', () => {
  const m = generate({ type: 'dungeon', cols: 30, rows: 24, seed: 'q2' });
  const data = modelToData(m, { fog: true });
  const n = m.n;
  const rev = 'r'.repeat(10) + 'h'.repeat(n - 10);
  const map = { id: 'm1', version: 1, data: { ...data, fog: { on: true, rev: rleEncode(rev) } } };
  ED.dropEditor('m1');
  let ed = ED.editorOf(map);
  assert.equal(ED.unannounced(ed), 10, 'jamais annoncée : les 10 cases révélées comptent');
  // dernière annonce : 6 de ces cases
  const ann = 'r'.repeat(6) + 'h'.repeat(n - 6);
  ED.dropEditor('m1');
  ed = ED.editorOf({ ...map, data: { ...map.data, fog: { ...map.data.fog, ann: rleEncode(ann) } } });
  assert.equal(ED.unannounced(ed), 4);
  // la data enregistrée garde la dernière annonce
  assert.equal(ED.dataOf(ed).fog.ann, rleEncode(ann));
  // sans brouillard : rien à annoncer
  ED.setFog(ed, false);
  assert.equal(ED.unannounced(ed), 0);
  ED.dropEditor('m1');
});

test('MJ-16 : brouillon du chroniqueur « Goblin Warrior (1 sur 4) »', () => {
  const t = tr({ ...marchesParts.fr, ...soirParts.fr });
  const material = { expedition: { title: 'Beach ambush', party: [] }, digest: { combats: [{ name: 'Beach fight', rounds: 1, defeated: [{ name: 'Goblin Warrior', n: 1, of: 4 }, { name: 'Goblin Boss', n: 1, of: 1 }, { name: 'Wolf', n: 2, of: 2 }] }], loot: [], revealed: [] }, feed: [], maps: [] };
  const txt = reportDraft(material, { t }).body;
  assert.match(txt, /Goblin Warrior \(1 sur 4\), Goblin Boss, Wolf ×2/);
  const en = reportDraft(material, { t: tr({ ...marchesParts.en, ...soirParts.en }) }).body;
  assert.match(en, /Goblin Warrior \(1 of 4\), Goblin Boss, Wolf ×2/);
});

test('MJ-27 : effet déclaré « speed.swim » avec son libellé et son unité', () => {
  const list = bonusTargets('item', { skills: [], damageTypes: [] });
  assert.deepEqual(targetName('speed.swim', list), { en: 'Swim Speed', fr: 'Vitesse de nage' });
  assert.deepEqual(targetName('speed.teleport', list), { en: 'speed.teleport', fr: 'speed.teleport' }, 'inconnu : texte brut');
  assert.equal(effectValue('speed.swim', 30, 'en'), '+30 ft');
  assert.equal(effectValue('speed.swim', 30, 'fr'), '+9 m');
  assert.equal(effectValue('speed', 5, 'fr'), '+1,5 m');
  assert.equal(effectValue('ac', 1, 'en'), '+1');
  assert.equal(effectValue('ac', -1, 'fr'), '−1');
});

test('MJ-25 : tailles et commandes de restauration', () => {
  assert.equal(bytesText(512, 'en'), '512 B');
  assert.equal(bytesText(1536, 'en'), '1.5 KB');
  assert.equal(bytesText(1536, 'fr'), '1,5 Ko');
  assert.equal(bytesText(3 * 1024 * 1024, 'fr'), '3 Mo');
  const [docker, native] = restoreCommands('grimoire-20261204-101500.tar.gz');
  assert.equal(docker, 'sudo /opt/grimoire/deploy/restore.sh /opt/grimoire/deploy/data/backups/grimoire-20261204-101500.tar.gz');
  assert.match(native, /\/var\/lib\/grimoire\/backups\/grimoire-20261204-101500\.tar\.gz$/);
});

test('textes : mêmes clés en français et en anglais, anglais sans français', () => {
  const FRENCH = /[éèêàùçôîœ«»]|\b(le|la|les|des|une|est|pas|du|au|aux|pour|avec|sans|tour|durée|écoulée)\b/i;
  for (const parts of [q2, admin]) {
    assert.deepEqual(Object.keys(parts.fr).sort(), Object.keys(parts.en).sort());
    for (const [k, v] of Object.entries(parts.en)) {
      if (!k.startsWith('q2.') && !k.startsWith('adm.bk.') && !['adm.u.lastAdmin', 'adm.log.user_joined_invite', 'adm.log.backup_created', 'adm.log.backup_downloaded', 'adm.users.hint'].includes(k)) continue;
      for (const s of typeof v === 'object' ? Object.values(v) : [v]) assert.ok(!FRENCH.test(s), `${k} : ${s}`);
    }
  }
  // guillemets de l'écran de table : ceux de chaque langue
  assert.equal(q2.fr['q2.tv.quote'], '« {text} »');
  assert.equal(q2.en['q2.tv.quote'], '“{text}”');
});

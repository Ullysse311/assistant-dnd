// Hôte du serveur (3.2, SV4) : repère du dernier « deploy/durcir.sh --verifier » (mises à jour de sécurité, pare-feu,
// protection de SSH, âge de l'image), écrit par scripts/backup.mjs --mark-hote (lancé par durcir.sh sous le compte de
// l'application) dans DATA_DIR/backups/hote.json, et lu par le bilan de santé. Aucun secret : des drapeaux et des nombres.
import fs from 'node:fs';
import path from 'node:path';

export const HOTE_FILE = 'hote.json';
/** Une vérification de plus de 35 jours est à refaire (l'image aussi). */
export const HOTE_LATE_D = 35;

const isDate = (d) => typeof d === 'string' && d.length <= 40 && !Number.isNaN(Date.parse(d));
const flag = (v) => v === 1 || v === true || v === '1';
const num = (n) => (n != null && n !== '' && Number.isFinite(Number(n)) && Number(n) >= 0 ? Math.round(Number(n)) : null);
const port = (s) => (typeof s === 'string' ? s.split(/\s+/).filter((p) => /^\d{1,5}(\/(tcp|udp))?$/.test(p)).slice(0, 20).join(' ') : '');

/** Repère nettoyé (lève si la date manque). */
export function cleanHote(m) {
  if (!m || typeof m !== 'object' || !isDate(m.date)) throw new Error('Repère de l’hôte illisible (date attendue).');
  return {
    date: m.date,
    majAuto: flag(m.majAuto),
    pareFeu: flag(m.pareFeu),
    pareFeuEnTrop: port(m.pareFeuEnTrop),
    sshProtection: flag(m.sshProtection),
    motDePasseSsh: ['yes', 'no'].includes(m.motDePasseSsh) ? m.motDePasseSsh : null,
    imageAgeJours: num(m.imageAgeJours),
    redemarrageRequis: flag(m.redemarrageRequis),
    imageHebdo: flag(m.imageHebdo),
  };
}

export function readHote(cfg) {
  try { return cleanHote(JSON.parse(fs.readFileSync(path.join(cfg.backupsDir, HOTE_FILE), 'utf8'))); } catch { return null; }
}

export function writeHote(cfg, m) {
  fs.mkdirSync(cfg.backupsDir, { recursive: true });
  const safe = cleanHote(m);
  const file = path.join(cfg.backupsDir, HOTE_FILE);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(safe)}\n`, { mode: 0o644, flag: 'wx' });
  fs.renameSync(tmp, file);
  return { file, marker: safe };
}

const TEXTES = {
  fr: {
    ok: 'Hôte durci (vérifié le {date}) : mises à jour de sécurité, pare-feu, protection de SSH{image}',
    image: ', image de {d} jours',
    some: 'Hôte (vérifié le {date}) : à corriger — {what}',
    late: 'Durcissement de l’hôte vérifié il y a {d} jours',
    maj: 'mises à jour de sécurité automatiques absentes',
    fw: 'pare-feu inactif',
    fwExtra: 'ports ouverts en trop ({ports})',
    f2b: 'protection de SSH absente',
    img: 'image de {d} jours',
    reboot: 'redémarrage en attente',
    fix: 'Sur ton ordinateur : node scripts/serveur.mjs durcir --verifier pour le détail, puis --appliquer (guide de déploiement, § 12).',
    lateFix: 'Relance la vérification : node scripts/serveur.mjs durcir --verifier (ou sudo /opt/grimoire/deploy/durcir.sh --verifier).',
  },
  en: {
    ok: 'Host hardened (checked on {date}): security updates, firewall, SSH protection{image}',
    image: ', image {d} days old',
    some: 'Host (checked on {date}): to fix — {what}',
    late: 'Host hardening last checked {d} days ago',
    maj: 'no automatic security updates',
    fw: 'firewall inactive',
    fwExtra: 'extra open ports ({ports})',
    f2b: 'no SSH protection',
    img: 'image {d} days old',
    reboot: 'reboot pending',
    fix: 'On your computer: node scripts/serveur.mjs durcir --verifier for the details, then --appliquer (deployment guide, § 12).',
    lateFix: 'Run the check again: node scripts/serveur.mjs durcir --verifier (or sudo /opt/grimoire/deploy/durcir.sh --verifier).',
  },
};
const fill = (s, p) => s.replace(/\{(\w+)\}/g, (_, k) => (p[k] ?? ''));

/**
 * Points du bilan de santé tirés du repère (aucun sans repère : la vérification est facultative).
 * Rend [{ id: 'hote', level, text, fix? }] dans la langue demandée.
 */
export function hostChecks(cfg, { lang = 'fr', now = Date.now() } = {}) {
  const h = readHote(cfg);
  if (!h) return [];
  const T = TEXTES[lang === 'en' ? 'en' : 'fr'];
  const date = h.date.slice(0, 10);
  const d = Math.floor((now - Date.parse(h.date)) / 86_400_000);
  if (d > HOTE_LATE_D) return [{ id: 'hote', level: 'warn', text: fill(T.late, { d }), fix: T.lateFix }];
  const what = [];
  if (!h.majAuto) what.push(T.maj);
  if (h.pareFeuEnTrop) what.push(fill(T.fwExtra, { ports: h.pareFeuEnTrop }));
  else if (!h.pareFeu) what.push(T.fw);
  if (!h.sshProtection) what.push(T.f2b);
  if (h.imageAgeJours != null && h.imageAgeJours > HOTE_LATE_D) what.push(fill(T.img, { d: h.imageAgeJours }));
  if (h.redemarrageRequis) what.push(T.reboot);
  if (what.length) return [{ id: 'hote', level: 'warn', text: fill(T.some, { date, what: what.join(', ') }), fix: T.fix }];
  return [{ id: 'hote', level: 'ok', text: fill(T.ok, { date, image: h.imageAgeJours != null ? fill(T.image, { d: h.imageAgeJours }) : '' }) }];
}

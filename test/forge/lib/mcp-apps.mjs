// Forge, couche QA6 : affichages MCP Apps (ressources ui://) rendus dans un hôte simulé.
// Côté Node : liste et lecture des ressources ui:// et des outils qui les annoncent (_meta.ui.resourceUri) ;
// rendu et observation par mcp-apps-hote.py (Playwright Python + Chrome sans affichage, cadre isolé, aucun réseau).
// Tant que le connecteur n'a aucun affichage (IA1, lot 7), la couche dit « rien à vérifier » ; le témoin (un petit
// affichage écrit ici) garde le harnais en état de marche aux niveaux « version » et « nuit ».
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rpc } from './mcp-serveur.mjs';
import { frenchLeaks } from '../../server/mcp-helpers.js';

const ICI = path.dirname(fileURLToPath(import.meta.url));
export const MIME_APP = /^text\/html(;\s*profile=mcp-app)?$/;

/** Affichage témoin : parle le protocole d'un affichage MCP Apps et montre le texte du résultat d'outil. */
export const TEMOIN = `<!doctype html><html><head><meta charset="utf-8"></head><body><main id="m">…</main><script>
let n = 0; const att = {};
const envoyer = (m) => window.parent.postMessage(m, '*');
const demander = (method, params) => new Promise((ok) => { const id = ++n; att[id] = ok; envoyer({ jsonrpc: '2.0', id, method, params }); });
window.addEventListener('message', (ev) => {
  const m = ev.data || {};
  if (m.id !== undefined && att[m.id]) { att[m.id](m.result || m.error); delete att[m.id]; return; }
  if (m.method === 'ui/notifications/tool-result') {
    document.getElementById('m').textContent = (m.params.content || []).filter((c) => c.type === 'text').map((c) => c.text).join(' ');
    envoyer({ jsonrpc: '2.0', method: 'ui/notifications/size-changed', params: { width: 400, height: document.body.scrollHeight } });
  }
});
demander('ui/initialize', { protocolVersion: '2025-11-21', appInfo: { name: 'temoin', version: '1' }, appCapabilities: {} }).then((r) => {
  document.documentElement.lang = (r.hostContext && r.hostContext.locale || '').slice(0, 2);
  envoyer({ jsonrpc: '2.0', method: 'ui/notifications/initialized' });
});
</script></body></html>`;

/** Ressources ui:// du serveur (pagination suivie) ; [] si le serveur n'annonce aucune ressource (-32601). */
export async function ressourcesUi(base, token) {
  const out = [];
  let cursor;
  for (let i = 0; i < 20; i++) {
    const r = await rpc(base, token, { jsonrpc: '2.0', id: 1, method: 'resources/list', params: cursor ? { cursor } : {} });
    if (r.json?.error?.code === -32601) return [];
    if (r.json?.error) throw new Error(`resources/list : ${r.text.slice(0, 200)}`);
    out.push(...(r.json?.result?.resources || []).filter((x) => String(x.uri).startsWith('ui://')));
    cursor = r.json?.result?.nextCursor;
    if (!cursor) break;
  }
  return out;
}
/** Outils qui annoncent un affichage (_meta.ui.resourceUri, ou l'ancienne clé « ui/resourceUri »). */
export const outilsAvecAffichage = (outils) => outils.map((t) => ({ name: t.name, uri: t._meta?.ui?.resourceUri || t._meta?.['ui/resourceUri'] })).filter((x) => x.uri);

/** Rend des affichages dans l'hôte simulé ; renvoie leurs observations (voir mcp-apps-hote.py). */
export function rendre(apps, { captures = null } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn('python3', [path.join(ICI, 'mcp-apps-hote.py')], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => {
      if (code !== 0) return reject(new Error(`hôte MCP Apps : sortie ${code} ${err.slice(-400)}`));
      try { resolve(JSON.parse(out).apps); } catch (e) { reject(new Error(`hôte MCP Apps : réponse illisible ${out.slice(0, 200)} ${err.slice(-200)}`)); }
    });
    p.stdin.end(JSON.stringify({ apps, captures }));
  });
}

/** Problèmes d'un affichage rendu : protocole suivi, aucune erreur, aucun accès refusé par la politique, du texte. */
export function problemesAffichage(o, { lang } = {}) {
  const out = [];
  if (!o.initialise) out.push('ui/initialize puis ui/notifications/initialized jamais reçus');
  for (const e of o.erreurs) out.push(`erreur de la page : ${e.slice(0, 160)}`);
  for (const v of o.violations) out.push(`accès refusé par la politique de sécurité : ${v.slice(0, 160)}`);
  if (!String(o.texte || '').trim()) out.push('rien d’affiché');
  if (lang === 'en') for (const f of frenchLeaks(o.texte || '')) out.push(`français dans l’affichage anglais : ${f}`);
  return out;
}

/**
 * @param {{ base: string, fr: any, en: any, outils: any[], temoin?: boolean, captures?: string|null }} o
 */
export async function verifierAffichages({ base, fr, en, outils, temoin = false, captures = null }) {
  const problemes = [];
  const chiffres = { ressourcesUi: 0, outilsAvecAffichage: 0, rendus: 0, temoin: 0 };
  const couvre = [];
  const res = await ressourcesUi(base, fr.m.mj.tokens.access_token);
  const lies = outilsAvecAffichage(outils);
  chiffres.ressourcesUi = res.length; chiffres.outilsAvecAffichage = lies.length;
  // un outil qui annonce un affichage absent des ressources
  for (const l of lies) if (!res.some((r) => r.uri === l.uri)) problemes.push({ message: `MCP Apps : ${l.name} annonce ${l.uri}, absent de resources/list`, ou: `outil:${l.name}` });
  const apps = [];
  for (const w of [fr, en]) {
    for (const r of res) {
      const lu = await rpc(base, w.m.mj.tokens.access_token, { jsonrpc: '2.0', id: 1, method: 'resources/read', params: { uri: r.uri } });
      const c = lu.json?.result?.contents?.[0];
      if (!c || typeof c.text !== 'string') { problemes.push({ message: `MCP Apps : ${r.uri} illisible (${lu.text.slice(0, 120)})`, ou: r.uri }); continue; }
      if (!MIME_APP.test(c.mimeType || '')) problemes.push({ message: `MCP Apps : ${r.uri} de type ${c.mimeType} (text/html;profile=mcp-app attendu)`, ou: r.uri });
      apps.push({ uri: r.uri, html: c.text, lang: w.lang, locale: w.lang === 'en' ? 'en-GB' : 'fr-FR', theme: 'light', toolInput: {}, toolResult: { content: [{ type: 'text', text: w.lang === 'en' ? 'Forge test result' : 'Résultat d’essai de la Forge' }] } });
    }
  }
  if (temoin) apps.push({ uri: 'ui://forge/temoin', html: TEMOIN, lang: 'en', locale: 'en-GB', theme: 'dark', toolInput: {}, toolResult: { content: [{ type: 'text', text: 'Witness rendered' }] }, temoin: true });
  if (!apps.length) return { problemes, chiffres, couvre, rienAVerifier: true };
  let rendus;
  try { rendus = await rendre(apps, { captures }); } catch (e) { problemes.push({ message: `MCP Apps : hôte simulé indisponible (${e.message})`, ou: 'mcp-apps-hote.py' }); return { problemes, chiffres, couvre, rienAVerifier: !res.length }; }
  rendus.forEach((o, i) => {
    const a = apps[i];
    const p = problemesAffichage(o, { lang: a.lang });
    if (a.temoin) {
      chiffres.temoin = 1;
      if (!o.texte.includes('Witness rendered') || !o.demandes.includes('ui/initialize') || !o.taille) p.push(`le témoin ne suit pas le protocole (${JSON.stringify({ demandes: o.demandes, notifications: o.notifications, texte: o.texte })})`);
    } else chiffres.rendus++;
    for (const m of p) problemes.push({ message: `MCP Apps : ${a.uri} (${a.lang}) — ${m}`, ou: a.uri });
  });
  return { problemes, chiffres, couvre, rienAVerifier: !res.length };
}

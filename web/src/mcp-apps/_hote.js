/* 3.1 (lot 7, IA1) : dialogue d'une vue MCP Apps avec l'hôte (Claude), extension « io.modelcontextprotocol/ui »,
   spécification 2026-01-26. JSON-RPC 2.0 par postMessage avec la fenêtre parente, et elle seule :
   vue → hôte : ui/initialize (requête), ui/notifications/initialized, ui/notifications/size-changed, tools/call (vote) ;
   hôte → vue : ui/notifications/tool-input, tool-input-partial, tool-result, tool-cancelled, host-context-changed,
   ui/resource-teardown (requête), ping (requête).
   Aucune donnée n'est lue ailleurs : la vue n'a pas de réseau, tout arrive avec le résultat de l'outil. */

export const VERSION_APPS = '2026-01-26';

/**
 * Pont avec l'hôte.
 * @param {{ win?: any, nom?: string, version?: string, surEntree?: (args: any) => void, surResultat?: (r: any) => void,
 *   surContexte?: (c: any) => void, surAnnulation?: () => void, delaiMs?: number }} o
 */
export function pont(o = {}) {
  const win = o.win || globalThis.window;
  const parent = win.parent;
  const attente = new Map();
  let suivant = 1;
  let contexte = {};
  let capacites = {};
  const envoyer = (msg) => parent.postMessage({ jsonrpc: '2.0', ...msg }, '*');
  /** Requête vers l'hôte ; promesse du résultat (refusée sur erreur ou délai). */
  function demander(method, params, delaiMs = o.delaiMs ?? 30000) {
    const id = `v${suivant++}`;
    return new Promise((resolve, reject) => {
      const minuterie = setTimeout(() => { attente.delete(id); reject(new Error('timeout')); }, delaiMs);
      attente.set(id, { resolve, reject, minuterie });
      envoyer({ id, method, params });
    });
  }
  const notifier = (method, params) => envoyer({ method, ...(params ? { params } : {}) });

  function surMessage(ev) {
    if (ev.source !== parent) return; // seulement l'hôte qui contient la vue
    const m = ev.data;
    if (!m || typeof m !== 'object' || m.jsonrpc !== '2.0') return;
    if (m.id != null && !m.method && attente.has(m.id)) {
      const a = attente.get(m.id);
      attente.delete(m.id);
      clearTimeout(a.minuterie);
      if (m.error) a.reject(Object.assign(new Error(String(m.error.message || 'error')), { code: m.error.code }));
      else a.resolve(m.result);
      return;
    }
    const p = m.params || {};
    switch (m.method) {
      case 'ui/notifications/tool-input': o.surEntree?.(p.arguments || {}); break;
      case 'ui/notifications/tool-result': o.surResultat?.(p); break;
      case 'ui/notifications/tool-cancelled': o.surAnnulation?.(); break;
      case 'ui/notifications/host-context-changed': contexte = { ...contexte, ...p }; o.surContexte?.(contexte); break;
      case 'ui/resource-teardown': if (m.id != null) envoyer({ id: m.id, result: {} }); break;
      case 'ping': if (m.id != null) envoyer({ id: m.id, result: {} }); break;
      default:
        // requête inconnue : refusée proprement (méthode inconnue), notification inconnue : ignorée
        if (m.id != null && m.method) envoyer({ id: m.id, error: { code: -32601, message: 'Method not found' } });
    }
  }
  win.addEventListener('message', surMessage);

  /** Taille du contenu annoncée à l'hôte (il ajuste le cadre) ; une seule fois par image. Rien n'est envoyé avant la fin
      de la poignée de main (ui/notifications/initialized) : la vue ne parle à l'hôte qu'une fois initialisée. */
  let prevu = false, derniere = '', initialisee = false;
  function taille() {
    if (prevu || !initialisee) return;
    prevu = true;
    (win.requestAnimationFrame || ((f) => setTimeout(f, 16)))(() => {
      prevu = false;
      const d = win.document?.documentElement;
      if (!d) return;
      // hauteur du CONTENU (boîte de <html>, hauteur automatique) : scrollHeight ne descend jamais sous la hauteur du
      // cadre, et la vue ne pourrait plus rapetisser (confirmation du vote refermée, par exemple)
      const r = typeof d.getBoundingClientRect === 'function' ? d.getBoundingClientRect() : null;
      const t = { width: Math.ceil(d.scrollWidth), height: Math.ceil(r && r.height > 0 ? r.height : d.scrollHeight) };
      const k = `${t.width}x${t.height}`;
      if (k !== derniere) { derniere = k; notifier('ui/notifications/size-changed', t); }
    });
  }

  return {
    /** Poignée de main : ui/initialize puis ui/notifications/initialized ; rend le contexte de l'hôte (thème, langue…). */
    async demarrer() {
      const infos = { name: o.nom || 'grimoire-vue', version: o.version || '1.0.0' };
      // la spécification nomme ces champs de deux façons (texte et exemple) : les deux sont envoyés
      const r = await demander('ui/initialize', { protocolVersion: VERSION_APPS, appInfo: infos, clientInfo: infos, appCapabilities: {}, capabilities: {} });
      contexte = r?.hostContext || {};
      capacites = r?.hostCapabilities || {};
      notifier('ui/notifications/initialized');
      initialisee = true;
      if (typeof win.ResizeObserver === 'function' && win.document?.documentElement) new win.ResizeObserver(taille).observe(win.document.documentElement);
      taille();
      return contexte;
    },
    /** Appel d'un outil par la vue (l'hôte le transmet au serveur, avec les droits du membre connecté). */
    appeler: (name, args) => demander('tools/call', { name, arguments: args || {} }, 60000),
    taille,
    get contexte() { return contexte; },
    get capacites() { return capacites; },
    fermer() { win.removeEventListener('message', surMessage); for (const a of attente.values()) clearTimeout(a.minuterie); attente.clear(); },
  };
}

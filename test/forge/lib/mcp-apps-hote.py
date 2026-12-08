"""Forge, couche QA6 : hôte MCP Apps simulé (Playwright Python + Chrome sans affichage).

Lit sur l'entrée standard un JSON { apps: [{ uri, html, toolInput, toolResult, locale, theme }], captures: dossier|null }
et écrit sur la sortie standard un JSON { apps: [{ uri, initialise, demandes, notifications, taille, texte,
erreurs, violations, capture }] }.

Chaque affichage est rendu comme le ferait un hôte MCP Apps : un cadre isolé (iframe sandbox="allow-scripts", sans
même origine, politique de sécurité qui interdit tout accès au réseau) ; l'hôte parle JSON-RPC par postMessage :
il répond à ui/initialize (contexte de l'hôte : thème, langue, mode d'affichage), attend ui/notifications/initialized,
puis envoie ui/notifications/tool-input et ui/notifications/tool-result. Les appels de l'affichage vers l'hôte
(tools/call, ui/open-link, ui/message…) sont notés et refusés : le banc ne fait qu'observer.
3.1 (lot 7, IA1) : un affichage décrit avec « mcp » ({ base, token }) obtient la capacité serverTools : ses tools/call
sont relayés au serveur MCP avec le jeton du membre (comme le ferait Claude), et notés dans « appels ». « actions » :
gestes du membre dans le cadre ({ clic: sélecteur } ou { attendre: texte }), joués après l'initialisation ; le texte
affiché est relevé avant (texte) et après (texteApres).
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

CHROME = os.environ.get('GDG_CHROME') or ('/usr/bin/google-chrome' if os.path.exists('/usr/bin/google-chrome') else None)
CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:"

HOTE = """<!doctype html><html><head><meta charset="utf-8"><title>Hôte MCP Apps (Forge)</title></head>
<body style="margin:0"><iframe id="app" sandbox="allow-scripts" style="border:0;width:800px;height:600px"></iframe>
<script>
window.__forge = { initialise: false, demandes: [], notifications: [], taille: null, appels: [] };
const cadre = document.getElementById('app');
const envoyer = (msg) => cadre.contentWindow.postMessage(msg, '*');
window.addEventListener('message', (ev) => {
  if (ev.source !== cadre.contentWindow) return;
  const m = ev.data;
  if (!m || m.jsonrpc !== '2.0') return;
  const F = window.__forge;
  if (m.id !== undefined && m.method) {
    F.demandes.push(m.method);
    if (m.method === 'ui/initialize') {
      envoyer({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: m.params && m.params.protocolVersion || '2025-11-21',
        hostInfo: { name: 'forge-qa6', version: '1.0.0' }, hostCapabilities: window.__ctx.mcp ? { serverTools: {} } : {},
        hostContext: { theme: window.__ctx.theme, displayMode: 'inline', locale: window.__ctx.locale } } });
    } else if (m.method === 'tools/call' && window.__ctx.mcp) {
      // relais vers le serveur MCP, avec le jeton du membre (l'hôte ne décide de rien à sa place)
      F.appels.push(m.params && m.params.name);
      const mc = window.__ctx.mcp;
      fetch(mc.base + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + mc.token },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: m.params }) })
        .then((r) => r.text()).then((t) => {
          let j = null;
          try { j = JSON.parse(t); } catch (e) { const d = [...t.matchAll(/^data: (.*)$/gm)].pop(); try { j = d ? JSON.parse(d[1]) : null; } catch (e2) { j = null; } }
          envoyer(j && j.result ? { jsonrpc: '2.0', id: m.id, result: j.result } : { jsonrpc: '2.0', id: m.id, error: (j && j.error) || { code: -32603, message: 'relais en échec' } });
        }).catch((e) => envoyer({ jsonrpc: '2.0', id: m.id, error: { code: -32603, message: String(e) } }));
    } else {
      envoyer({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Refusé par l’hôte du banc' } });
    }
  } else if (m.method) {
    F.notifications.push(m.method);
    if (m.method === 'ui/notifications/initialized' && !F.initialise) {
      F.initialise = true;
      envoyer({ jsonrpc: '2.0', method: 'ui/notifications/tool-input', params: { arguments: window.__ctx.toolInput || {} } });
      envoyer({ jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: window.__ctx.toolResult || { content: [] } });
    }
    if (m.method === 'ui/notifications/size-changed') F.taille = m.params || null;
  }
});
window.__charger = (html) => { cadre.srcdoc = html; };
</script></body></html>"""


def avec_csp(html):
    meta = '<meta http-equiv="Content-Security-Policy" content="%s">' % CSP
    if '<head>' in html:
        return html.replace('<head>', '<head>' + meta, 1)
    return meta + html


def main():
    req = json.load(sys.stdin)
    out = []
    with sync_playwright() as p:
        # cadres hors processus : Chrome du conteneur s'arrête sur un cadre isolé qui change de srcdoc ; l'isolement de
        # l'affichage (origine opaque, sandbox) reste appliqué par le navigateur dans le même processus
        browser = p.chromium.launch(executable_path=CHROME, headless=True, args=['--no-sandbox', '--disable-site-isolation-trials'])
        try:
            for app in req.get('apps', []):
                page = browser.new_page(viewport={'width': 820, 'height': 620})
                erreurs, violations = [], []
                page.on('console', lambda m: (violations if 'Content Security Policy' in m.text else erreurs).append(m.text) if m.type == 'error' else None)
                page.on('pageerror', lambda e: erreurs.append(str(e)))
                page.set_content(HOTE)
                page.evaluate('(c) => { window.__ctx = c; }', {'theme': app.get('theme', 'light'), 'locale': app.get('locale', 'fr-FR'),
                                                             'toolInput': app.get('toolInput'), 'toolResult': app.get('toolResult'), 'mcp': app.get('mcp')})
                page.evaluate('(h) => window.__charger(h)', avec_csp(app['html']))
                try:
                    page.wait_for_function('window.__forge.initialise', timeout=5000)
                    page.wait_for_timeout(300)
                except Exception:
                    pass
                cadre = page.frame_locator('#app')
                try:
                    texte = cadre.locator('body').inner_text(timeout=1000)
                except Exception:
                    texte = ''
                actions = []
                for a in app.get('actions') or []:
                    try:
                        if 'clic' in a:
                            cadre.locator(a['clic']).first.click(timeout=3000)
                        if 'attendre' in a:
                            cadre.get_by_text(a['attendre']).first.wait_for(timeout=5000)
                        actions.append('ok')
                    except Exception as e:
                        actions.append('échec : ' + str(e).split('\n')[0][:160])
                texte_apres = texte
                if app.get('actions'):
                    try:
                        texte_apres = cadre.locator('body').inner_text(timeout=1000)
                    except Exception:
                        texte_apres = ''
                etat = page.evaluate('window.__forge')
                capture = None
                if req.get('captures'):
                    os.makedirs(req['captures'], exist_ok=True)
                    capture = os.path.join(req['captures'], 'qa6-' + ''.join(c if c.isalnum() else '-' for c in app['uri'])[:80] + '.png')
                    page.screenshot(path=capture)
                out.append({'uri': app['uri'], 'initialise': etat['initialise'], 'demandes': etat['demandes'], 'notifications': etat['notifications'],
                            'taille': etat['taille'], 'texte': texte, 'texteApres': texte_apres, 'actions': actions, 'appels': etat['appels'],
                            'erreurs': erreurs, 'violations': violations, 'capture': capture})
                page.close()
        finally:
            browser.close()
    json.dump({'apps': out}, sys.stdout)


if __name__ == '__main__':
    main()

# -*- coding: utf-8 -*-
"""3.1 (lot 7, IA1) « Affichages du Grimoire dans Claude » (vues MCP Apps), contre le VRAI serveur (run.py --real).
Ce que voit le membre dans la conversation : un hôte simulé (comme claude.ai) reçoit le résultat de l'outil du connecteur
et le montre dans un cadre isolé (iframe sandbox « allow-scripts », sans même origine, politique de sécurité sans réseau),
avec la page ui://grimoire/<vue> servie par le serveur MCP. Le parcours est réel de bout en bout : connexion OAuth du
membre dans le navigateur (page de connexion puis consentement), appels JSON-RPC à /mcp avec son jeton, vues rendues.
1. remy (joueur, français, téléphone 390) : sa fiche (PV, CA, caractéristiques), la fiche de Saz partagée « état
   seulement » (aucun chiffre), le bloc de statistiques d'un monstre, la carte du MJ avec son brouillard (la salle cachée
   et sa note n'apparaissent pas), le combat (combattant caché absent, PV des PNJ cachés), le sondage de la soirée : «
   Voter » demande une confirmation dans la vue, « Annuler » n'envoie rien, puis « Confirmer » enregistre le vote.
2. sarah (joueuse, anglais, colonne de 760 px d'un PC 1366) : les mêmes vues en anglais, aucun mot français hors données,
   vote confirmé ; noah (MJ, anglais) : vue complète de la carte et du combat (salle et combattant cachés visibles).
Chaque vue : poignée de main de l'extension (ui/initialize → initialized → tool-input/tool-result), taille annoncée à
l'hôte et suivie (pas de débordement horizontal), aucune erreur dans la console, langue et thème du compte.
Captures : test/e2e/shots/mcp_apps_*.png"""
import base64
import hashlib
import json
import os
import re
import urllib.parse
from lib import test, new_page, login, settle, shot, PASSWORD, CFG

EXT_UI = 'io.modelcontextprotocol/ui'
MIME_APP = 'text/html;profile=mcp-app'
RETOUR = 'http://127.0.0.1:5555/callback'  # adresse de retour en boucle locale : interceptée, jamais contactée
CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:"
OUTILS = {'fiche': 'get_character', 'combat': 'get_combat', 'carte': 'get_map', 'sondage': 'get_poll', 'bloc-stats': 'srd_get'}

# données semées par le scénario (MJ) : la salle cachée, sa note et le combattant caché ne doivent jamais apparaître
# chez un joueur
SALLE_VUE, SALLE_CACHEE, NOTE_CACHEE = 'Quai aux crabes', 'Grotte du trésor', 'Coffre piégé sous le sable'
CACHE = 'Assassin embusqué'
QUESTION, REPONSES = 'Le pont ou la forêt ?', ['Le pont', 'La forêt']

FRENCH = re.compile(r'[éèêàùçôîœ«»]|\b(le|la|les|des|une|est|pas|ton|tes|pour|avec|voter|ouvert|vitesse|sauv|niv|joueur|personnage|points de vie)\b', re.I)
DONNEES = ['Mass Baf’', "Mass Baf'", 'Rémy', 'Grimoire de la Guilde', QUESTION, *REPONSES, SALLE_VUE, SALLE_CACHEE, CACHE,
           'Session 2 — La plage', 'Mages de Toulouse', 'Plage de la Session 2']

HOTE = """<!doctype html><html><head><meta charset="utf-8"><title>Claude (hôte simulé)</title>
<style>body{margin:0;font:15px system-ui;background:#f4f1ea}.msg{max-width:var(--col);margin:12px auto;padding:0 8px}
.bulle{background:#fff;border-radius:12px;padding:10px 12px;margin-bottom:8px}iframe{display:block;border:0;width:100%;height:120px;border-radius:12px;background:transparent}</style>
</head><body><div class="msg"><div class="bulle" id="texte"></div><div id="ici"></div></div>
<script>
window.__hote = { initialise: false, demandes: [], notifications: [], tailles: [], appels: [], refus: [] };
window.__monter = (ctx, html) => {
  document.documentElement.style.setProperty('--col', ctx.col + 'px');
  document.getElementById('texte').textContent = ctx.texte || '';
  const cadre = document.createElement('iframe');
  cadre.id = 'app'; cadre.setAttribute('sandbox', 'allow-scripts'); cadre.title = ctx.titre || 'vue';
  const envoyer = (msg) => cadre.contentWindow.postMessage(msg, '*');
  window.addEventListener('message', (ev) => {
    if (ev.source !== cadre.contentWindow) return;
    const m = ev.data; const H = window.__hote;
    if (!m || m.jsonrpc !== '2.0') return;
    if (m.id !== undefined && m.method) {
      H.demandes.push(m.method);
      if (m.method === 'ui/initialize') {
        envoyer({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: (m.params && m.params.protocolVersion) || '2026-01-26',
          hostInfo: { name: 'hote-e2e', version: '1.0.0' }, hostCapabilities: ctx.mcp ? { serverTools: {} } : {},
          hostContext: { theme: ctx.theme, displayMode: 'inline', locale: ctx.locale } } });
      } else if (m.method === 'tools/call' && ctx.mcp) {
        // l'hôte relaie l'appel à son propre service (comme claude.ai), qui le passe au serveur MCP avec le jeton du
        // membre : la page ne voit jamais le jeton, et l'hôte ne décide de rien à la place du membre
        H.appels.push(m.params && m.params.name);
        fetch('/relais-mcp', { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: m.params }) })
          .then((r) => r.text()).then((t) => {
            let j = null;
            try { j = JSON.parse(t); } catch (e) { const d = [...t.matchAll(/^data: (.*)$/gm)].pop(); try { j = d ? JSON.parse(d[1]) : null; } catch (e2) { j = null; } }
            envoyer(j && j.result ? { jsonrpc: '2.0', id: m.id, result: j.result } : { jsonrpc: '2.0', id: m.id, error: (j && j.error) || { code: -32603, message: 'relais en échec' } });
          }).catch((e) => envoyer({ jsonrpc: '2.0', id: m.id, error: { code: -32603, message: String(e) } }));
      } else {
        H.refus.push(m.method);
        envoyer({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } });
      }
    } else if (m.method) {
      H.notifications.push(m.method);
      if (m.method === 'ui/notifications/initialized' && !H.initialise) {
        H.initialise = true;
        envoyer({ jsonrpc: '2.0', method: 'ui/notifications/tool-input', params: { arguments: ctx.toolInput || {} } });
        envoyer({ jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: ctx.toolResult });
      }
      if (m.method === 'ui/notifications/size-changed' && m.params) {
        H.tailles.push(m.params);
        // comme claude.ai : le cadre prend la hauteur annoncée par la vue (largeur imposée par la colonne)
        cadre.style.height = Math.min(4000, Math.max(60, Number(m.params.height) || 0)) + 'px';
      }
    }
  });
  cadre.srcdoc = html;  // posé avant l'insertion : le cadre ne change jamais de document
  document.getElementById('ici').appendChild(cadre);
};
</script></body></html>"""


def b64(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b'=').decode()


def avec_csp(html):
    meta = '<meta http-equiv="Content-Security-Policy" content="%s">' % CSP
    return html.replace('<head>', '<head>' + meta, 1) if '<head>' in html else meta + html


def connecter(b, user, lang):
    """Parcours OAuth 2.1 du membre dans le navigateur (enregistrement, connexion, consentement, PKCE S256) → jeton."""
    base = CFG['real']
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, locale='fr-FR' if lang == 'fr' else 'en-GB')
    page = ctx.new_page()
    cli = page.request.post(base + '/register', data=json.dumps({'client_name': 'Claude (e2e)', 'redirect_uris': [RETOUR]}), headers={'content-type': 'application/json'})
    assert cli.status == 201, cli.text()
    client_id = cli.json()['client_id']
    verifier = b64(os.urandom(32))
    challenge = b64(hashlib.sha256(verifier.encode()).digest())
    pris = {}

    def retour(route):
        pris['url'] = route.request.url
        route.fulfill(status=200, body='ok', headers={'content-type': 'text/plain'})
    ctx.route(re.compile(r'^http://127\.0\.0\.1:5555/.*'), retour)
    q = urllib.parse.urlencode({'response_type': 'code', 'client_id': client_id, 'redirect_uri': RETOUR, 'code_challenge': challenge,
                                'code_challenge_method': 'S256', 'state': 'e2e', 'scope': 'grimoire offline_access', 'resource': base + '/mcp'})
    page.goto(f'{base}/authorize?{q}')
    page.fill('#username', user)
    page.fill('#password', PASSWORD)
    page.click('form button[type="submit"].primary')
    page.wait_for_selector('button[name="action"][value="allow"]', timeout=8000)
    page.click('button[name="action"][value="allow"]')
    for _ in range(50):
        if pris.get('url'):
            break
        page.wait_for_timeout(100)
    assert pris.get('url'), 'pas de retour vers le client après le consentement'
    code = urllib.parse.parse_qs(urllib.parse.urlparse(pris['url']).query)['code'][0]
    tok = page.request.post(base + '/token', form={'grant_type': 'authorization_code', 'code': code, 'code_verifier': verifier, 'redirect_uri': RETOUR,
                                                   'client_id': client_id, 'resource': base + '/mcp'})
    assert tok.status == 200, tok.text()
    m = {'ctx': ctx, 'req': page.request, 'token': tok.json()['access_token'], 'n': 0, 'pages': {}}
    # poignée de main MCP : le client annonce l'extension MCP Apps (comme claude.ai) ; pas d'élicitation
    init = rpc(m, 'initialize', {'protocolVersion': '2025-11-25', 'capabilities': {'extensions': {EXT_UI: {'mimeTypes': [MIME_APP]}}},
                                 'clientInfo': {'name': 'hote-e2e', 'version': '1.0.0'}})
    assert init.get('result', {}).get('serverInfo'), init
    return m


def rpc(m, method, params):
    m['n'] += 1
    r = m['req'].post(CFG['real'] + '/mcp', data=json.dumps({'jsonrpc': '2.0', 'id': m['n'], 'method': method, 'params': params}),
                      headers={'content-type': 'application/json', 'accept': 'application/json, text/event-stream', 'authorization': 'Bearer ' + m['token'],
                               'mcp-protocol-version': '2025-11-25'})
    t = r.text()
    try:
        return json.loads(t)
    except ValueError:
        data = [ln[6:] for ln in t.splitlines() if ln.startswith('data: ')]
        return json.loads(data[-1]) if data else {'error': {'message': f'{r.status} {t[:200]}'}}


def outil(m, name, args):
    r = rpc(m, 'tools/call', {'name': name, 'arguments': args})
    assert 'result' in r, f'{name} : {r}'
    res = r['result']
    assert not res.get('isError'), f"{name} : {res.get('content')}"
    return res


def page_vue(m, vue):
    if vue not in m['pages']:
        r = rpc(m, 'resources/read', {'uri': f'ui://grimoire/{vue}'})
        c = r['result']['contents'][0]
        assert c['mimeType'].startswith('text/html') and 'profile=mcp-app' in c['mimeType'], c['mimeType']
        m['pages'][vue] = c['text']
    return m['pages'][vue]


def afficher(b, m, vue, args, lang, w, col, tag, vote=False):
    """Appelle l'outil, puis montre sa vue dans l'hôte simulé ; rend (page, cadre, résultat de l'outil)."""
    res = outil(m, OUTILS[vue], args)
    assert res.get('_meta', {}).get('grimoire/vue'), f'{vue} : données de la vue absentes'
    texte = '\n'.join(c.get('text', '') for c in res.get('content', []) if c.get('type') == 'text')
    ctx = b.new_context(viewport={'width': w, 'height': 844 if w < 800 else 900}, locale='fr-FR' if lang == 'fr' else 'en-GB', device_scale_factor=1)
    p = ctx.new_page()
    p.errors = []
    p.on('console', lambda msg: p.errors.append(msg.text) if msg.type == 'error' else None)
    p.on('pageerror', lambda e: p.errors.append('PAGEERROR ' + str(e)))
    # l'hôte a sa propre adresse (comme claude.ai), servie par interception : jamais contactée. Une page sans adresse
    # (about:blank) ferait tomber Chrome sur un cadre isolé « srcdoc » (site_instance_impl : has_site_)
    def hote(route):
        if route.request.url.endswith('/relais-mcp'):
            if not vote:
                return route.fulfill(status=403, body='{}', headers={'content-type': 'application/json'})
            r = m['req'].post(CFG['real'] + '/mcp', data=route.request.post_data or '{}', headers={
                'content-type': 'application/json', 'accept': 'application/json, text/event-stream', 'authorization': 'Bearer ' + m['token'], 'mcp-protocol-version': '2025-11-25'})
            return route.fulfill(status=r.status, body=r.text(), headers={'content-type': r.headers.get('content-type', 'application/json')})
        return route.fulfill(status=200, body=HOTE, headers={'content-type': 'text/html; charset=utf-8'})
    ctx.route(re.compile(r'^https://hote-claude\.test/.*'), hote)
    p.goto('https://hote-claude.test/conversation')
    hctx = {'col': col, 'theme': 'light', 'locale': 'fr-FR' if lang == 'fr' else 'en-GB', 'toolInput': args, 'toolResult': res,
            'texte': texte.split('\n')[0][:160], 'titre': vue, 'mcp': vote}
    p.evaluate('([c, h]) => window.__monter(c, h)', [hctx, avec_csp(page_vue(m, vue))])
    p.wait_for_function('window.__hote.initialise && window.__hote.tailles.length > 0', timeout=8000)
    cadre = p.frame_locator('#app')
    cadre.locator('.mv-pied').wait_for(timeout=5000)
    settle(p, 300)
    H = p.evaluate('window.__hote')
    assert H['demandes'][:1] == ['ui/initialize'], H
    assert H['notifications'][:1] == ['ui/notifications/initialized'], H
    assert not H['refus'], f'{vue} : demandes refusées par l’hôte {H["refus"]}'
    # la vue annonce sa taille ; sa largeur tient dans la colonne de l'hôte (aucun débordement horizontal)
    larg = p.evaluate("document.getElementById('app').clientWidth")
    der = H['tailles'][-1]
    assert der['width'] <= larg + 1, f'{vue} ({tag}) : la vue déborde ({der["width"]} > {larg})'
    h = p.evaluate("document.getElementById('app').getBoundingClientRect().height")
    assert abs(h - min(4000, max(60, der['height']))) <= 1, f'{vue} : hauteur du cadre {h} ≠ taille annoncée {der}'
    assert cadre.locator('html').get_attribute('lang') == lang, f'{vue} : langue de la vue'
    ajuste(p, cadre, f'{vue} ({tag})')
    capture(p, f'mcp_apps_{tag}_{vue}')
    return p, cadre, res


def capture(p, nom):
    """Capture de toute la conversation : la fenêtre prend la hauteur de la page (une capture « pleine page » ne peint
    pas un cadre isolé au-delà de la fenêtre)."""
    vp = p.viewport_size
    h = min(4000, int(p.evaluate('document.documentElement.scrollHeight')))
    if h > vp['height']:
        p.set_viewport_size({'width': vp['width'], 'height': h})
        settle(p, 200)
    shot(p, nom)
    if h > vp['height']:
        p.set_viewport_size(vp)


def ajuste(p, cadre, label):
    """Le cadre suit le contenu : le pied de la vue (dernier élément) est dans le cadre, sans grand vide dessous."""
    for _ in range(20):
        f = p.locator('#app').bounding_box()
        pied = cadre.locator('.mv-pied').bounding_box()
        if pied and f and pied['y'] + pied['height'] <= f['y'] + f['height'] + 1 and f['y'] + f['height'] - (pied['y'] + pied['height']) < 40:
            return
        p.wait_for_timeout(100)
    raise AssertionError(f'{label} : le cadre ne suit pas le contenu (cadre {f}, pied {pied}, tailles {p.evaluate("window.__hote.tailles")[-4:]})')


def texte_de(cadre):
    """Texte affiché, tel qu'écrit (textContent : sans les capitales de la charte), un bloc par ligne."""
    racine = cadre.locator('#vue')  # la racine de la vue (le corps de la page contient aussi le script et ses textes)
    return racine.inner_text(timeout=3000) + '\n' + (racine.text_content(timeout=3000) or '')


def sans_francais(txt):
    for d in DONNEES:
        txt = txt.replace(d, ' ')
    return sorted(set(txt[max(0, x.start() - 25):x.end() + 25].replace('\n', ' ') for x in FRENCH.finditer(txt)))


def propre(p, vue):
    errs = [e for e in p.errors if 'favicon' not in e]
    assert not errs, f'{vue} : erreurs dans la console {errs[:4]}'


# ------------------------------------------------------------------------------------------------ préparation (MJ)
def preparer(b):
    """noah (MJ) : une carte avec brouillard (salle cachée), un combat (combattant caché), un sondage dans la soirée."""
    ctx, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    if pn.evaluate("location.hash.startsWith('#/campaigns')"):
        pn.click('a.ccard >> text=Mages de Toulouse')
    pn.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    cid = pn.evaluate("location.hash.split('/')[2]")

    def api(method, path, body=None):
        return pn.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
          let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])
    B = f'/api/campaigns/{cid}'
    # carte 10 × 8 : la moitié gauche révélée (quai), la droite cachée (grotte et sa note)
    rows = ['##########', '#....#...#', '#....#...#', '#.........', '#....#...#', '#....#...#', '#....#...#', '##########']
    rle = lambda s: re.sub(r'(.)\1+', lambda mm: mm.group(1) + str(len(mm.group(0))), s)  # noqa: E731
    rev = ''.join(('r' if x < 5 else 'h') for _y in range(8) for x in range(10))
    data = {'grid': {'kind': 'square', 'cols': 10, 'rows': 8, 'cell': 40, 'ox': 0, 'oy': 0, 'cells': rle(''.join(rows))},
            'fog': {'on': True, 'rev': rle(rev)}, 'width': 400, 'height': 320,
            'rooms': [{'x': 1, 'y': 1, 'w': 4, 'h': 6, 'id': 'rquai', 'name': SALLE_VUE},
                      {'x': 6, 'y': 1, 'w': 3, 'h': 6, 'id': 'rgrotte', 'name': SALLE_CACHEE, 'note': NOTE_CACHEE}]}
    r = api('POST', f'{B}/entries', {'type': 'map', 'visibility': 'group', 'title': 'Plage de la Session 2', 'data': data})
    assert r['status'] in (200, 201), r
    carte = r['body']['id']
    # combat : Mass Baf’ (remy), un gobelin (PV cachés aux joueurs) et un assassin caché
    mb = next(c for c in api('GET', f'{B}/characters')['body']['items'] if c['name'].startswith('Mass Baf'))
    cur = api('GET', f'{B}/combat')['body'].get('current')
    if cur:
        api('POST', f"{B}/combats/{cur['id']}/ops", {'action': 'end'})
    r = api('POST', f'{B}/combats', {'name': 'Crabes', 'combatants': [
        {'characterId': mb['id'], 'init': 17},
        {'kind': 'npc', 'name': 'Goblin Warrior', 'init': 12, 'hp': 7, 'ac': 15, 'srd': 'goblin-warrior'},
        {'kind': 'npc', 'name': CACHE, 'init': 19, 'hp': 30, 'hidden': True}]})
    assert r['status'] in (200, 201), r
    # sondage dans la soirée en cours, posé par le MJ depuis Claude (outil ask_poll)
    mj = connecter(b, 'noah', 'en')
    ouvert = outil(mj, 'get_poll', {})['structuredContent'].get('poll')
    if ouvert and ouvert.get('open'):
        outil(mj, 'close_poll', {'poll_id': ouvert['id']})
    sc = outil(mj, 'ask_poll', {'question': QUESTION, 'options': REPONSES, 'duration': 0, 'secret': True})['structuredContent']['poll']
    return {'ctx': ctx, 'pn': pn, 'cid': cid, 'carte': carte, 'mb': mb['id'], 'mj': mj, 'poll': sc['id'], 'api': api}


def voter(p, cadre, lang, n_label, n):
    """« Voter » ouvre la confirmation dans la vue ; « Annuler » n'envoie rien ; « Confirmer » envoie vote_poll une fois."""
    L = (lambda fr, en: fr if lang == 'fr' else en)
    cadre.locator(f'button[data-a="voter"][data-n="{n}"]').click()
    cadre.get_by_text(L(f'Voter « {n_label} » ? Ton vote est partagé avec la table.', f'Vote “{n_label}”? Your vote is shared with the table.')).first.wait_for(timeout=3000)
    assert p.evaluate('window.__hote.appels') == [], 'aucun appel avant la confirmation'
    cadre.locator('button[data-a="renoncer"]').click()
    settle(p, 200)
    assert cadre.locator('[role="alertdialog"]').count() == 0 and p.evaluate('window.__hote.appels') == [], 'Annuler n’envoie rien'
    cadre.locator(f'button[data-a="voter"][data-n="{n}"]').click()
    cadre.locator('button[data-a="confirmer"]').click()
    cadre.get_by_text(L('Vote enregistré.', 'Vote recorded.')).first.wait_for(timeout=8000)
    assert p.evaluate('window.__hote.appels') == ['vote_poll'], p.evaluate('window.__hote.appels')
    cadre.get_by_text(L(f'Ton vote : {n_label}', f'Your vote: {n_label}')).first.wait_for(timeout=3000)
    ajuste(p, cadre, 'sondage après le vote')  # la confirmation refermée, le cadre rapetisse


@test('vues-claude : remy (FR, téléphone) — fiche, fiche partagée « état », monstre, carte et brouillard, combat, vote confirmé dans la vue', real=True)
def t_mcp_apps_fr(b):
    S = preparer(b)
    try:
        m = connecter(b, 'remy', 'fr')
        w, col, tag = 390, 390, 'fr390'
        # 1) sa fiche
        p, cadre, _ = afficher(b, m, 'fiche', {'character_id': S['mb']}, 'fr', w, col, tag)
        t = texte_de(cadre)
        for k in ['Mass Baf’', 'Ton personnage', 'Points de vie', 'CA', 'Caractéristiques', 'Compétences']:
            assert k in t, f'fiche : « {k} » absent de {t[:400]}'
        assert cadre.locator('.mv-caracs .mv-carac').count() == 6, 'six caractéristiques'
        propre(p, 'fiche')
        # 2) la fiche de Saz (partagée « état seulement ») : aucun chiffre de la fiche
        saz = next(c for c in outil(m, 'list_characters', {})['structuredContent']['items'] if c['name'] == 'Saz')
        p, cadre, _ = afficher(b, m, 'fiche', {'character_id': saz['id']}, 'fr', w, col, tag + '_saz')
        t = texte_de(cadre)
        assert 'Le joueur ne partage que l’état de ce personnage.' in t, t[:400]
        assert 'Points de vie' not in t and cadre.locator('.mv-caracs').count() == 0, 'fiche masquée : rien de chiffré'
        propre(p, 'fiche saz')
        # 3) monstre : le MJ garde ses statistiques cachées (réglage de la campagne) — la vue le dit, sans un chiffre ;
        #    le nom suit le style du compte (anglais puis français)
        p, cadre, res = afficher(b, m, 'bloc-stats', {'kind': 'monstre', 'id': 'goblin-warrior'}, 'fr', w, col, tag)
        t = texte_de(cadre)
        assert 'Goblin Warrior (Combattant gobelin)' in t and 'Le MJ garde les statistiques de cette créature cachées.' in t, t[:400]
        assert cadre.locator('.ou-stat, .ou-stats, table').count() == 0 and 'Armor Class' not in json.dumps(res), 'statistiques cachées : rien de chiffré'
        propre(p, 'bloc-stats')
        # 4) carte : vue des joueurs, brouillard appliqué par le serveur
        p, cadre, res = afficher(b, m, 'carte', {'map_id': S['carte']}, 'fr', w, col, tag)
        t = texte_de(cadre)
        assert 'Vue des joueurs' in t, t[:300]
        assert cadre.locator('.mv-carte svg').count() == 1
        bb = cadre.locator('.mv-carte').bounding_box()
        assert abs(bb['width'] / bb['height'] - 400 / 320) < 0.03, f'carte déformée : {bb}'  # proportions de la carte
        vue = json.dumps(res['_meta']['grimoire/vue'], ensure_ascii=False)
        html = cadre.locator('#vue').inner_html()
        for s in (SALLE_CACHEE, NOTE_CACHEE):
            assert s not in vue and s not in html, f'carte : « {s} » (zone cachée) chez un joueur'
        propre(p, 'carte')
        # 5) combat : le combattant caché n'existe pas pour le joueur ; PV du gobelin non chiffrés
        p, cadre, res = afficher(b, m, 'combat', {}, 'fr', w, col, tag)
        t = texte_de(cadre)
        assert 'Crabes — round 1' in t and 'Mass Baf’' in t and 'Goblin Warrior' in t, t[:400]
        assert CACHE not in t and CACHE not in json.dumps(res, ensure_ascii=False), 'combattant caché visible'
        gob = cadre.locator('.mv-cbt', has_text='Goblin Warrior')
        assert 'PV 7/7' not in gob.inner_text(), 'PV du PNJ chiffrés chez un joueur'
        assert cadre.locator('.mv-cbt.mv-mien', has_text='Mass Baf').count() == 1, 'son personnage marqué « à toi »'
        propre(p, 'combat')
        # 6) sondage : vote confirmé dans la vue (relayé par l'hôte avec le jeton du membre)
        p, cadre, _ = afficher(b, m, 'sondage', {}, 'fr', w, col, tag, vote=True)
        t = texte_de(cadre)
        assert QUESTION in t and 'Ouvert · Vote secret · 0 vote' in t, t[:300]
        voter(p, cadre, 'fr', 'La forêt', 2)
        capture(p, f'mcp_apps_{tag}_sondage_vote')
        propre(p, 'sondage')
        apres = outil(m, 'get_poll', {})['structuredContent']['poll']
        assert apres['mine'] == 2 and apres['total'] == 1, apres
        # sans relais d'appels (hôte sans serverTools) : pas de bouton, la vue dit de demander à Claude
        p, cadre, _ = afficher(b, m, 'sondage', {}, 'fr', w, col, tag + '_sansrelais')
        assert cadre.locator('button[data-a="voter"]').count() == 0
        assert 'demande-le à Claude' in texte_de(cadre)
    finally:
        S['ctx'].close()


@test('vues-claude : sarah (EN, PC) — vues en anglais sans un mot de français, vote confirmé ; noah (MJ) voit carte et combat complets', real=True)
def t_mcp_apps_en(b):
    S = preparer(b)
    try:
        m = connecter(b, 'sarah', 'en')
        w, col, tag = 1366, 760, 'en1366'
        saz = next(c for c in outil(m, 'list_characters', {})['structuredContent']['items'] if c['name'] == 'Saz')
        cas = [('fiche', {'character_id': saz['id']}, ['Saz', 'Your character', 'Hit Points', 'AC', 'Abilities', 'Skills']),
               ('fiche', {'character_id': S['mb']}, ['Mass Baf’', 'Player: Rémy', 'Hit Points']),
               ('bloc-stats', {'kind': 'monster', 'id': 'goblin-warrior'}, ['Goblin Warrior', 'The GM keeps this creature’s statistics hidden.']),
               ('carte', {'map_id': S['carte']}, ['Players’ view']),
               ('combat', {}, ['Crabes — round 1', 'Goblin Warrior', 'Mass Baf’'])]
        for i, (vue, args, attendus) in enumerate(cas):
            p, cadre, res = afficher(b, m, vue, args, 'en', w, col, f'{tag}_{i}')
            t = texte_de(cadre)
            for k in attendus:
                assert k in t, f'{vue} : “{k}” absent de {t[:400]}'
            fr = sans_francais(t + ' ' + ' '.join(cadre.locator('[aria-label]').evaluate_all('(l) => l.map((e) => e.getAttribute("aria-label"))')))
            assert not fr, f'{vue} : français dans la vue anglaise {fr[:6]}'
            if vue in ('carte', 'combat'):
                tout = json.dumps(res, ensure_ascii=False) + cadre.locator('#vue').inner_html()
                for s in (SALLE_CACHEE, NOTE_CACHEE, CACHE):
                    assert s not in tout, f'{vue} : « {s} » chez une joueuse'
            propre(p, vue)
        p, cadre, _ = afficher(b, m, 'sondage', {}, 'en', w, col, tag, vote=True)
        assert 'Open · Secret vote · 0 votes' in texte_de(cadre), texte_de(cadre)[:300]
        voter(p, cadre, 'en', 'Le pont', 1)
        fr = sans_francais(texte_de(cadre))
        assert not fr, f'sondage : français dans la vue anglaise {fr[:6]}'
        capture(p, f'mcp_apps_{tag}_sondage_vote')
        propre(p, 'sondage')
        # noah (MJ) : vue complète — la salle cachée et l'assassin sont là ; le vote secret ne montre aucun nom
        mj = S['mj']
        p, cadre, res = afficher(b, mj, 'carte', {'map_id': S['carte']}, 'en', w, col, 'mj1366')
        t = texte_de(cadre)
        assert 'Full view' in t and cadre.locator('.mv-carte svg').count() == 1, t[:300]
        assert SALLE_CACHEE in json.dumps(res['_meta']['grimoire/vue'], ensure_ascii=False), 'la vue du MJ a la carte entière (salle cachée comprise)'
        propre(p, 'carte MJ')
        p, cadre, _ = afficher(b, mj, 'bloc-stats', {'kind': 'monster', 'id': 'goblin-warrior'}, 'en', w, col, 'mj1366')
        t = texte_de(cadre)
        assert 'Goblin Warrior' in t and 'Armor Class' in t and 'hidden' not in t, t[:400]
        assert not sans_francais(t), sans_francais(t)
        propre(p, 'bloc-stats MJ')
        p, cadre, _ = afficher(b, mj, 'combat', {}, 'en', w, col, 'mj1366')
        t = texte_de(cadre)
        assert CACHE in t and 'HP 7/7' in t, t[:500]
        propre(p, 'combat MJ')
        p, cadre, _ = afficher(b, mj, 'sondage', {}, 'en', w, col, 'mj1366')
        t = texte_de(cadre)
        assert '1 vote' in t and 'Sarah' not in t and 'Rémy' not in t, t[:300]
        propre(p, 'sondage MJ')
    finally:
        S['ctx'].close()

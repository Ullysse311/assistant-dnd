# -*- coding: utf-8 -*-
"""Équipe « Outils, réglages et Claude » contre le VRAI serveur (run.py --real) : réglages (langue sans rechargement,
termes de jeu, visibilité, connecteur, clé Anthropic, export), invitations et rôles (MJ), accueil d'un nouveau joueur
et import Tobin HQ sur un compte neuf, compendium SRD, livre de campagne, aide, Claude indisponible puis réponse en
flux simulée (affichage progressif, liens de sources, arrêt), mise au propre, modules, version anglaise sans français,
téléphone 390 px et PC 1366 px sans débordement, captures dans plusieurs thèmes."""
import json, os, re, socket, tempfile, threading, time
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, set_prefs, contact_sheet, ROOT

FIXTURE = os.path.join(ROOT, 'test', 'fixtures', 'tobinhq-backup.json')
KEY = 'sk-ant-api03-outilsTESTsecret-9876ABCD1234'

FRENCH_WORDS = ['Réglages', 'Enregistrer', 'Annuler', 'Personnage', 'Rechercher', 'Accueil', 'Connexion', 'Quêtes', 'Modifier', 'Thème', 'Privé', 'Groupe',
                'Bienvenue', 'Campagnes', 'Aucun', 'Joueur', 'Se déconnecter', 'Taille', 'Sombre', 'Clair', 'Densité', 'Sons', 'Langue', 'Profil', 'Automatique',
                'Connecteur', 'Confidentialité', 'Données', 'Appareils', 'Copier', 'Révoquer', 'Clé', 'Exporter', 'Importer', 'Règles', 'Aide', 'Sorts', 'Monstres',
                'Lexique', 'Favori', 'Niveau', 'Portée', 'Durée', 'Composantes', 'Effacer', 'Envoyer', 'Arrêter', 'Mémoire', 'Question', 'Traduction', 'Livre',
                'Sommaire', 'Raccourcis', 'Visibilité', 'Étape', 'Suivant', 'Précédent', 'Terminer', 'Passer', 'Tour de magie', 'Glossaire', 'Espèce', 'Sous-classe']


def clean(p):
    # 401 attendu au démarrage sans session (GET /api/me) ; polices Google refusées par la CSP du serveur
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


def french_left(p, sel='#view'):
    txt = p.evaluate("(s) => { const r = document.querySelector(s) || document.body; return r.innerText + ' ' + Array.from(r.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('placeholder') || '')).join(' ') + ' ' + document.querySelector('#tabs').innerText + ' ' + document.querySelector('#top').innerText }", sel)
    words = [w for w in FRENCH_WORDS if re.search(r'(?<![\wÀ-ÿ])' + re.escape(w) + r'(?![\wÀ-ÿ])', txt)]
    # noms propres et noms de langue (« Français » se dit en français partout) : pas du texte d'interface
    exempt = {'Français', 'Rémy', 'Château-Suif', 'Maître', 'Orvil'}
    accents = [w for w in re.findall(r'[\wÀ-ÿ’\']*[éèêàùçôîœ][\wÀ-ÿ’\']*', txt) if w not in exempt]
    return words + accents


A11Y = r'''() => {
  const root = document.getElementById('view');
  const name = (e) => (e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') && document.getElementById(e.getAttribute('aria-labelledby'))?.textContent || e.textContent || e.getAttribute('title') || '').trim();
  const bad = [];
  for (const e of root.querySelectorAll('button, a[href], [role="tab"]')) if (e.offsetParent !== null && !name(e)) bad.push('sans nom : ' + e.outerHTML.slice(0, 90));
  for (const e of root.querySelectorAll('input:not([type="hidden"]), select, textarea')) {
    const ok = e.labels?.length || e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.closest('label');
    if (!ok) bad.push('champ sans étiquette : ' + e.outerHTML.slice(0, 90));
  }
  for (const e of document.querySelectorAll('[id]')) if (document.querySelectorAll('#' + CSS.escape(e.id)).length > 1) bad.push('id en double : ' + e.id);
  const small = Array.from(root.querySelectorAll('button, a.btn, .chip, .seg label')).filter((e) => e.offsetParent !== null && !e.closest('.tcard, .toast'))
    .map((e) => [e, e.getBoundingClientRect()]).filter(([e, r]) => r.height < 35.5 || r.width < 35.5).map(([e, r]) => `cible ${Math.round(r.width)}×${Math.round(r.height)} : ${e.outerHTML.slice(0, 80)}`);
  return Array.from(new Set(bad.concat(small)));
}'''


def a11y(p, label):
    issues = p.evaluate(A11Y)
    assert not issues, f'{label} : {issues[:6]}'


def cid_of(p):
    return p.evaluate("location.hash.split('/')[2]")


def api(p, method, path, body=None):
    """Appel d'API depuis la page (cookie de session), renvoie { status, body }."""
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) {} return { status: r.status, body: j }; }''', [method, path, body])


def open_campaign(p, view=''):
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse'); settle(p, 500)
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    if view:
        go(p, f'#/c/{cid_of(p)}/{view}')
    settle(p, 600)


# ------------------------------------------------------------ serveur de flux SSE simulé (réponse de Claude)
class SSEHandler(BaseHTTPRequestHandler):
    script = []  # [(délai, événement, données)]
    bodies = []

    def log_message(self, *a):
        pass

    def do_POST(self):
        n = int(self.headers.get('Content-Length') or 0)
        try:
            SSEHandler.bodies.append(json.loads(self.rfile.read(n) or b'{}'))
        except Exception:  # noqa: BLE001
            SSEHandler.bodies.append(None)
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream; charset=utf-8')
        self.send_header('Cache-Control', 'no-cache')
        self.end_headers()
        try:
            for delay, ev, data in SSEHandler.script:
                time.sleep(delay)
                self.wfile.write(f'event: {ev}\ndata: {json.dumps(data)}\n\n'.encode())
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass


def sse_server():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close()
    srv = ThreadingHTTPServer(('127.0.0.1', port), SSEHandler)
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f'http://127.0.0.1:{port}/sse'


# ------------------------------------------------------------ tests
@test('outils : Claude indisponible expliqué (deux voies), module Claude', real=True)
def t_claude_off(b):
    ctx, p = new_page(b, real=True)
    login(p, 'julien')
    open_campaign(p, 'claude')
    p.wait_for_selector('.view-claude .ou-unavail', timeout=8000)
    txt = p.inner_text('.view-claude')
    assert 'Relier ton compte Claude' in txt and 'Mettre ta clé Anthropic' in txt, txt
    hrefs = p.eval_on_selector_all('.ou-unavail a.btn', 'els => els.map((e) => e.getAttribute("href"))')
    assert any(h.endswith('/settings/claude') for h in hrefs) and any(h.endswith('/settings/ia') for h in hrefs), hrefs
    no_overflow(p, 'claude indisponible 390')
    a11y(p, 'claude indisponible')
    shot(p, 'outils_claude_off_390')
    # le lien mène à la bonne section des réglages
    p.click('.ou-unavail a.btn[href$="/settings/claude"]'); settle(p, 1200)
    top = p.evaluate("document.getElementById('ou-s-claude').getBoundingClientRect().top")
    assert -5 < top < 200, f'section Connecteur visible en haut : {top}'
    clean(p); assert_clean(p, 'claude indisponible')
    ctx.close()


@test('outils : réglages en français (julien) — sections, langue sans rechargement, termes, visibilité, connecteur, clé, exports', real=True)
def t_settings_fr(b):
    ctx, p = new_page(b, real=True)
    ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
    login(p, 'julien')
    open_campaign(p, 'settings')
    p.wait_for_selector('#ou-s-profil')
    secs = p.eval_on_selector_all('.ou-sec', 'els => els.map((e) => e.dataset.sec)')
    assert secs[:12] == ['profil', 'connexion', 'apparence', 'des', 'confidentialite', 'notifications', 'securite', 'claude', 'api', 'musique', 'ia', 'donnees'], secs  # « des » : apparence des dés (2.2) ; « securite » : sécurité de la table (2.3) ; « connexion » : double authentification et clés d'accès (2.7) ; « api » : jetons d'API (3.1) ; « musique » : compte Spotify lié (4.0)
    assert 'campagne' not in secs, 'julien est joueur dans cette campagne : pas de section Campagne'
    assert 'admin' in secs, 'julien est administrateur'
    no_overflow(p, 'réglages 390')
    a11y(p, 'réglages')
    shot(p, 'outils_settings_top_390')
    # langue appliquée sans rechargement
    p.evaluate('window.__ouMarker = 42')
    p.click('#ou-s-profil label:has(input[name="lang"][value="en"])'); settle(p, 600)
    assert p.inner_text('.view-settings h1').strip() == 'Settings'
    assert 'Settings' in p.inner_text('#top') and 'Tonight' in p.inner_text('#tabs') and p.evaluate('document.documentElement.lang') == 'en', p.inner_text('#top')
    assert p.evaluate('window.__ouMarker') == 42, 'pas de rechargement'
    assert p.locator('input[name="termsStyle"]').count() == 0, 'pas de style des termes en anglais'
    p.click('#ou-s-profil label:has(input[name="lang"][value="fr"])'); settle(p, 800)
    assert p.inner_text('.view-settings h1').strip() == 'Réglages'
    assert p.evaluate("fetch('/api/me').then((r) => r.json()).then((j) => j.user.lang)") == 'fr'
    # style des termes de jeu
    p.click('label:has(input[name="termsStyle"][value="french"])'); settle(p, 300)
    ex = p.inner_text('.ou-example')
    assert ex.strip() == 'Ruse' and 'Cunning' not in ex, ex
    p.click('label:has(input[name="termsStyle"][value="english"])'); settle(p, 300)
    ex = p.inner_text('.ou-example'); assert ex.strip() == 'Cunning Action', ex
    p.click('label:has(input[name="termsStyle"][value="bilingual"])'); settle(p, 300)
    ex = p.inner_text('.ou-example'); assert 'Cunning Action' in ex and '(Ruse)' in ex, ex
    # visibilité par défaut de mes notes (enregistrée sur le compte)
    p.click('#ou-s-confidentialite label:has(input[name="defaultVisibility"][value="group"])'); settle(p, 900)
    assert p.evaluate("fetch('/api/me').then((r) => r.json()).then((j) => j.user.prefs.defaultVisibility)") == 'group'
    p.click('#ou-s-confidentialite label:has(input[name="defaultVisibility"][value="private"])'); settle(p, 900)
    assert p.evaluate("fetch('/api/me').then((r) => r.json()).then((j) => j.user.prefs.defaultVisibility)") == 'private'
    # répliques de jeu de rôle : désactivées par défaut
    assert not p.is_checked('input[data-k="aiRpLines"]')
    # partage de Tobin : le groupe voit l'état seulement
    assert p.eval_on_selector('select[data-k="shareGroup"]', 'e => e.value') == 'status'
    # navigation interne
    p.click('.ou-subnav button[data-id="claude"]'); settle(p, 700)
    top = p.evaluate("document.getElementById('ou-s-claude').getBoundingClientRect().top")
    assert -5 < top < 200, top
    # connecteur : adresse MCP affichée et copiable, liste vide
    url = p.inner_text('#ou-mcp-url').strip()
    base = p.evaluate('location.origin')
    assert url == base + '/mcp', (url, base)
    p.click('[data-key="cn-url"] [data-a="ou-copy"]'); settle(p, 300)
    assert p.evaluate('navigator.clipboard.readText()') == url
    p.wait_for_selector('.toast >> text=Copié')
    assert p.locator('.ou-empty-apps').count() == 1, 'aucune application reliée'
    cmd = p.inner_text('#ou-cmd')
    assert cmd == f'claude mcp add --transport http --scope user grimoire {url}', cmd
    assert 'Owner' in p.inner_text('[data-key="cn-team"]')
    shot(p, 'outils_settings_connector_390')
    # clé Anthropic : enregistrée puis seulement « …1234 »
    p.click('.ou-subnav button[data-id="ia"]'); settle(p, 500)
    assert 'IA non activée' in p.inner_text('#ou-s-ia')
    p.fill('#f-ouKey', KEY)
    p.click('form[data-form="ou-key"] button[type="submit"]'); settle(p, 1200)
    st = p.inner_text('[data-key="key-st"]')
    assert '…1234' in st, st
    assert p.input_value('#f-ouKey') == ''
    html = p.content()
    assert 'outilsTESTsecret' not in html and KEY not in html, 'la clé ne revient jamais au client'
    assert 'IA disponible' in p.inner_text('#ou-s-ia')
    sec = api(p, 'GET', '/api/me/secrets')
    assert sec['body']['anthropic']['hint'] == '…1234' and 'outilsTEST' not in json.dumps(sec['body'])
    # exports : JSON et coffre Markdown (zip)
    p.click('.ou-subnav button[data-id="donnees"]'); settle(p, 500)
    with p.expect_download() as dl:
        p.click('a[data-export="json"]')
    d = dl.value
    assert d.suggested_filename.endswith('.json'), d.suggested_filename
    path = os.path.join(tempfile.mkdtemp(), d.suggested_filename); d.save_as(path)
    data = json.load(open(path, encoding='utf-8'))
    assert data['app'] == 'Grimoire de la Guilde' and data['scope'] == 'mine' and len(data['entries']) > 5, list(data)[:8]
    with p.expect_download() as dl:
        p.click('a[data-export="md"]')
    d = dl.value
    assert d.suggested_filename.endswith('.zip'), d.suggested_filename
    path = os.path.join(tempfile.mkdtemp(), d.suggested_filename); d.save_as(path)
    assert open(path, 'rb').read(2) == b'PK'
    p.click('label:has(input[name="ou-scope"][value="readable"])'); settle(p, 300)
    assert 'scope=readable' in p.get_attribute('a[data-export="ics"]', 'href')
    no_overflow(p, 'réglages 390 (bas)')
    shot(p, 'outils_settings_data_390')
    # PC 1366
    p.set_viewport_size({'width': 1366, 'height': 900}); settle(p, 400)
    p.evaluate('scrollTo(0, 0)'); settle(p, 200)
    no_overflow(p, 'réglages 1366')
    assert p.evaluate("getComputedStyle(document.querySelector('.ou-subnav')).position") == 'sticky'
    shot(p, 'outils_settings_1366')
    clean(p); assert_clean(p, 'réglages fr')
    ctx.close()


@test('outils : MJ (noah, anglais) — invitations et rôles ; nouveau joueur : accueil puis import Tobin HQ (tout en privé)', real=True)
def t_gm_invite_import(b):
    ctx, p = new_page(b, w=1366, h=900, real=True, lang='en')
    login(p, 'noah')
    open_campaign(p, 'settings/campagne')
    p.wait_for_selector('#ou-s-campagne')
    secs = p.eval_on_selector_all('.ou-sec', 'els => els.map((e) => e.dataset.sec)')
    assert 'campagne' in secs and 'admin' not in secs, secs
    p.wait_for_selector('.ou-members li')
    members = p.inner_text('.ou-members')
    assert 'Sarah' in members and 'Julien' in members, members
    left = french_left(p); assert not left, f'réglages MJ en anglais : {left}'
    # créer une invitation (joueur), copier le lien
    p.click('form[data-form="ou-invite"] label:has(input[name="invRole"][value="player"])')
    p.fill('#f-invNote', 'Camille')
    p.click('form[data-form="ou-invite"] button[type="submit"]')
    p.wait_for_selector('#ou-inv-url', timeout=8000)
    inv_url = p.inner_text('#ou-inv-url').strip()
    assert '#/invite/' in inv_url, inv_url
    p.wait_for_selector('.ou-invites li >> text=Camille')
    # une deuxième invitation, révoquée
    p.fill('#f-invNote', 'Erreur')
    p.click('form[data-form="ou-invite"] button[type="submit"]'); settle(p, 900)
    p.wait_for_selector('.ou-invites li >> text=Erreur')
    p.click('.ou-invites li:has-text("Erreur") [data-a="ou-inv-del"]')
    p.click('dialog.sheet[open] [data-ok]'); settle(p, 900)
    assert p.locator('.ou-invites li:has-text("Erreur")').count() == 0
    shot(p, 'outils_settings_gm_1366', full_page=True)
    a11y(p, 'réglages MJ')
    no_overflow(p, 'réglages MJ 1366')
    clean(p); assert_clean(p, 'noah')
    gm_ctx, gm = ctx, p

    # nouveau joueur : inscription par le lien, accueil au premier passage
    ctx, p = new_page(b, real=True, hash='#/invite/' + inv_url.split('#/invite/')[1])
    p.wait_for_selector('form[data-form="register"]')
    p.fill('#f-displayName', 'Camille'); p.fill('#f-username', 'camille'); p.fill('#f-password', 'une phrase assez longue')
    p.click('form[data-form="register"] button[type="submit"]')
    p.wait_for_selector('.view-accueil', timeout=10000)
    settle(p, 500)
    assert 'Bienvenue' in p.inner_text('.view-accueil h1')
    no_overflow(p, 'accueil 390')
    a11y(p, 'accueil')
    # quatre étapes, la langue n'est pas redemandée : on commence par le personnage
    assert p.locator('.ou-steps-bar li').count() == 4
    p.wait_for_selector('form[data-form="ou-wel-char"]')
    shot(p, 'outils_accueil_start_390')
    # B-14 : « Créer ma fiche complète » ouvre l'assistant dans l'accueil, qui reste affiché si l'on renonce
    if p.locator('[data-a="ou-wel-full"]').count():
        p.click('[data-a="ou-wel-full"]'); p.wait_for_selector('dialog.sheet[open]'); settle(p, 300)
        p.keyboard.press('Escape'); settle(p, 400)
        assert p.locator('.view-accueil').count() == 1 and '?new=1' not in p.evaluate('location.hash')
    p.fill('#ou-wc-name', 'Pip'); p.select_option('#ou-wc-class', 'bard'); p.select_option('#ou-wc-species', 'gnome')
    p.click('form[data-form="ou-wel-char"] button[type="submit"]'); settle(p, 1200)
    p.wait_for_selector('.view-accueil .pill.ok')
    shot(p, 'outils_accueil_char_390')
    p.click('[data-a="ou-wel-next"]'); settle(p, 400)  # tableau de bord
    p.click('label.ou-tpl:has(input[value="papier"])'); settle(p, 700)
    p.click('[data-a="ou-wel-next"]'); settle(p, 400)  # thème
    p.click('label.tcard:has(input[value="feerique"])'); settle(p, 500)
    assert 'theme-feerique' in p.evaluate('document.documentElement.className')
    shot(p, 'outils_accueil_theme_feerique_390')
    p.click('[data-a="ou-wel-next"]'); settle(p, 900)  # Claude (facultatif) et précédemment
    assert p.inner_text('.view-accueil code').strip().endswith('/mcp')
    p.wait_for_selector('.liens-brief')
    shot(p, 'outils_accueil_briefing_390')
    no_overflow(p, 'accueil briefing')
    p.click('[data-a="ou-wel-finish"]')
    p.wait_for_selector('.view-dashboard', timeout=8000); settle(p, 800)
    cid = cid_of(p)
    assert p.evaluate(f"fetch('/api/campaigns/{cid}/prefs').then((r) => r.json()).then((j) => j.welcomed)") is True
    assert p.locator('.wd[data-w-type="notes"]').count() == 1, 'modèle « papier » appliqué'

    # import Tobin HQ sur ce compte neuf
    go(p, f'#/c/{cid}/settings/donnees'); settle(p, 900)
    p.set_input_files('input[data-a="ou-imp-file"]', FIXTURE); settle(p, 1500)
    p.wait_for_selector('[data-key="imp-prev"]', timeout=8000)
    prev = p.inner_text('[data-key="imp-prev"]')
    assert 'Tobin' in prev and 'privé' in prev, prev
    shot(p, 'outils_import_preview_390')
    p.click('[data-a="ou-imp-go"]')
    p.wait_for_selector('[data-key="imp-done"]', timeout=15000)
    done = p.inner_text('[data-key="imp-done"]')
    assert 'Personnage créé' in done and 'éléments créés' in done, done
    n = int(re.search(r'(\d+)\s+éléments créés', done).group(1)); assert n > 10, done
    shot(p, 'outils_import_done_390')
    ent = api(p, 'GET', f'/api/campaigns/{cid}/entries?owner=me&withChildren=1&limit=500')['body']['items']
    assert len(ent) >= n, (len(ent), n)
    assert all(e['visibility'] == 'private' for e in ent), [e['visibility'] for e in ent if e['visibility'] != 'private'][:5]
    clean(p); assert_clean(p, 'camille')
    ctx.close()

    # le MJ voit le nouveau membre et change son rôle (invité puis joueur)
    p = gm
    p.reload(); p.wait_for_selector('body.ready'); settle(p, 1200)
    p.wait_for_selector('.ou-members li:has-text("Camille")')
    uid = p.get_attribute('.ou-members li:has-text("Camille") select', 'data-uid')
    p.select_option(f'select[data-uid="{uid}"]', 'guest'); settle(p, 1000)
    roles = {m['displayName']: m['role'] for m in api(p, 'GET', f'/api/campaigns/{cid}/members')['body']['items']}
    assert roles['Camille'] == 'guest', roles
    p.select_option(f'select[data-uid="{uid}"]', 'player'); settle(p, 1000)
    roles = {m['displayName']: m['role'] for m in api(p, 'GET', f'/api/campaigns/{cid}/members')['body']['items']}
    assert roles['Camille'] == 'player', roles
    assert 'Used by Camille' in p.inner_text('.ou-invites')
    clean(p); assert_clean(p, 'noah (rôles)')
    gm_ctx.close()


@test('outils : compendium SRD (sneak, boule de feu, fiche, favori, attribution), lexique, commandes, aide, livre', real=True)
def t_rules_book(b):
    ctx, p = new_page(b, w=1366, h=900, real=True)
    login(p, 'julien')
    open_campaign(p, 'regles')
    p.wait_for_selector('#ou-srd-q')
    assert 'CC-BY-4.0' in p.inner_text('.ou-srd-list .ou-attrib')
    p.fill('#ou-srd-q', 'sneak'); settle(p, 500)
    res = p.inner_text('.ou-results')
    assert 'Sneak Attack' in res and 'Attaque sournoise' in res, res
    p.fill('#ou-srd-q', 'boule de feu'); settle(p, 500)
    first = p.inner_text('.ou-results li:first-child')
    assert 'Fireball' in first and '(Boule de feu)' in first and 'Niveau 3' in first, first
    p.click('.ou-results li:first-child a'); settle(p, 1000)
    p.wait_for_selector('.ou-entry h2')
    det = p.inner_text('.ou-entry')
    # 4.0 (srd-francais) : texte officiel français pour un joueur en français
    assert 'Fireball' in det and 'Évocation' in det and 'instantanée' in det and '8d6' in det and 'Une zébrure éblouissante' in det, det[:1200]
    assert 'Creative Commons' in p.inner_text('.ou-entry .ou-attrib')
    no_overflow(p, 'fiche SRD 1366')
    a11y(p, 'compendium')
    shot(p, 'outils_regles_fireball_1366')
    p.click('[data-a="ou-fav"]'); settle(p, 600)
    assert 'sort:fireball' in p.evaluate('window.__GDG.prefs.userPrefs().srdFavs')
    # filtres : monstres. 2.0 (chantier E, R12) : statistiques selon le réglage du MJ, « après révélation » par défaut :
    # julien (joueur) voit le monstre mais pas son bloc de statistiques tant que le MJ ne l'a pas révélé
    go(p, f'#/c/{cid_of(p)}/regles'); settle(p, 500)
    p.fill('#ou-srd-q', 'goblin'); p.click('.ou-filters [data-f="monstre"]'); settle(p, 500)
    p.click('.ou-results li:first-child a'); settle(p, 1000)
    p.wait_for_selector('.ou-entry .wk-nostats')
    assert p.locator('.ou-statblock').count() == 0, 'statistiques cachées au joueur'
    shot(p, 'outils_regles_goblin_1366')
    go(p, f'#/c/{cid_of(p)}/regles'); settle(p, 400)
    p.fill('#ou-srd-q', ''); p.click('.ou-filters [data-f="favs"]'); settle(p, 400)
    assert 'Fireball' in p.inner_text('.ou-results')
    # 2.0 : « Ajouter au sac » depuis une fiche d'équipement du SRD (itemAdd du moteur, puis +1 si l'objet est déjà là)
    go(p, f'#/c/{cid_of(p)}/regles/equipement/rope'); settle(p, 1000)
    p.wait_for_selector('[data-a="reg-tobag"]')
    who = p.locator('[data-a="reg-tobag"]').first.get_attribute('data-char')
    ropes = lambda: sum(int(it.get('qty') or 0) for it in (api(p, 'GET', f'/api/campaigns/{cid_of(p)}/characters/{who}')['body'].get('sheet') or {}).get('inventory', []) if it.get('nameEn') == 'Rope')
    before = ropes()
    p.locator('[data-a="reg-tobag"]').first.click(); settle(p, 900)
    p.locator('[data-a="reg-tobag"]').first.click(); settle(p, 900)
    assert ropes() == before + 2, (before, ropes())
    # lexique
    p.click('[data-a="ou-rtab"][data-t="lexique"]'); settle(p, 900)
    p.wait_for_selector('.ou-phrases li')
    assert 'Rolling initiative' in p.inner_text('.ou-phrases')
    p.fill('#ou-lex-q', 'cacher'); settle(p, 400)
    assert 'Hide' in p.inner_text('.ou-phrases')
    shot(p, 'outils_regles_lexique_1366')
    p.click('[data-a="ou-rtab"][data-t="commandes"]'); settle(p, 400)
    assert p.locator('.ou-table tbody tr').count() >= 20
    # aide
    go(p, f'#/c/{cid_of(p)}/aide'); settle(p, 600)
    txt = p.inner_text('.view-aide')
    assert 'Qui peut lire quoi' in txt and 'Choisis' in txt and 'SRD 5.2.1' in txt, txt[:300]
    p.click('details[data-key="f-claude"] summary'); settle(p, 200)
    assert 'Connecteur Claude' in p.inner_text('details[data-key="f-claude"]')
    no_overflow(p, 'aide 1366'); a11y(p, 'aide')
    shot(p, 'outils_aide_1366', full_page=True)
    # livre de campagne
    go(p, f'#/c/{cid_of(p)}/livre'); settle(p, 1000)
    p.wait_for_selector('.ou-cover h1')
    assert p.inner_text('.ou-cover h1').strip() == 'Mages de Toulouse'
    book = p.inner_text('.ou-book')
    assert 'Lionel Windwalker' in book and 'Sommaire' in book and 'CC-BY-4.0' in book, book[:300]
    assert p.locator('[data-a="ou-print"]').is_enabled()
    no_overflow(p, 'livre 1366'); a11y(p, 'livre')
    shot(p, 'outils_livre_1366')
    p.emulate_media(media='print'); settle(p, 300)
    assert p.evaluate("getComputedStyle(document.querySelector('.ou-book-tools')).display") == 'none'
    assert p.evaluate("getComputedStyle(document.getElementById('tabs')).display") == 'none'
    shot(p, 'outils_livre_print', full_page=True)
    p.emulate_media(media='screen')
    pdf = os.path.join(tempfile.mkdtemp(), 'livre.pdf')
    p.pdf(path=pdf)
    assert os.path.getsize(pdf) > 5000
    # téléphone 390
    p.set_viewport_size({'width': 390, 'height': 844}); settle(p, 400)
    no_overflow(p, 'livre 390')
    go(p, f'#/c/{cid_of(p)}/regles/sort/fireball'); settle(p, 1000)
    p.wait_for_selector('.ou-entry h2')
    no_overflow(p, 'fiche SRD 390')
    shot(p, 'outils_regles_fireball_390')
    clean(p); assert_clean(p, 'règles')
    ctx.close()


@test('outils : Claude en flux simulé — affichage progressif, sources en liens, arrêt, mise au propre, module', real=True)
def t_claude_stream(b):
    srv, sse_url = sse_server()
    ctx, p = new_page(b, real=True)
    login(p, 'julien')
    open_campaign(p)
    cid = cid_of(p)
    if not api(p, 'GET', '/api/me/secrets')['body']['anthropic']['set']:
        api(p, 'PUT', '/api/me/secrets/anthropic', {'value': KEY})
    npc = api(p, 'GET', f'/api/campaigns/{cid}/entries?type=npc&limit=50')['body']['items']
    lionel = next(e for e in npc if e['title'] == 'Lionel Windwalker')
    ctx.route(re.compile(r'.*/api/campaigns/[^/]+/ai\?stream=1$'), lambda route: route.continue_(url=sse_url))
    go(p, f'#/c/{cid}/claude'); settle(p, 900)
    p.wait_for_selector('#ou-ai-input')
    shot(p, 'outils_claude_empty_390')
    # 1. Mémoire : réponse progressive avec une source
    parts = ['D’après tes notes, ', 'Lionel dirige la guilde ', f'à Beregost [[entry:{lionel["id"]}]]. ', 'Il distribue les contrats.']
    SSEHandler.script = [(0.5, 'text', {'d': x}) for x in parts] + [(0.3, 'done', {'mode': 'memory', 'text': ''.join(parts)})]
    p.click('.ou-modes label:has(input[value="memory"])'); settle(p, 200)
    p.fill('#ou-ai-input', 'Qui est Lionel ?')
    p.keyboard.press('Enter')
    p.wait_for_selector('.ou-msg.ai.live', timeout=5000)
    p.wait_for_function("document.querySelector('.ou-msg.ai.live .prose')?.innerText.includes('Lionel dirige')", timeout=5000)
    partial = p.inner_text('.ou-msg.ai.live .prose')
    assert 'contrats' not in partial, f'affichage progressif : {partial}'
    assert p.locator('[data-a="ou-ai-stop"]').count() == 1
    shot(p, 'outils_claude_streaming_390')
    p.wait_for_selector('.ou-msg.ai:not(.live)', timeout=8000); settle(p, 800)
    link = p.locator('.ou-msg.ai a.elink')
    assert link.count() == 1 and link.inner_text() == 'Lionel Windwalker', p.inner_html('.ou-msg.ai')
    assert link.get_attribute('href') == f'#/c/{cid}/wiki/{lionel["id"]}'
    body = SSEHandler.bodies[-1]
    assert body['mode'] == 'memory' and body['input'] == 'Qui est Lionel ?' and body['lang'] == 'fr', body
    shot(p, 'outils_claude_answer_390')
    # 2. Arrêt en cours de route
    SSEHandler.script = [(0.4, 'text', {'d': f'mot{i} '}) for i in range(30)] + [(0.1, 'done', {'text': 'fin'})]
    p.click('.ou-modes label:has(input[value="ask"])'); settle(p, 200)
    p.fill('#ou-ai-input', 'Raconte une longue histoire')
    p.click('form[data-form="ou-ai-send"] button[type="submit"]')
    p.wait_for_function("document.querySelector('.ou-msg.ai.live .prose')?.innerText.includes('mot2')", timeout=6000)
    p.click('[data-a="ou-ai-stop"]'); settle(p, 600)
    assert p.locator('.ou-msg.ai.live').count() == 0
    last = p.inner_text('.ou-log .ou-msg.ai >> nth=-1')
    assert 'arrêtée' in last and 'mot29' not in last, last
    assert p.is_enabled('form[data-form="ou-ai-send"] button[type="submit"]')
    assert len(SSEHandler.bodies[-1]['history']) == 2, 'historique de la conversation envoyé'
    # 3. Mise au propre : réponse JSON → note à enregistrer (privée par défaut)
    note = {'title': 'Rencontre à Beregost', 'body': f'Nous avons rencontré [[entry:{lionel["id"]}]] à la guilde.', 'newEntities': [{'type': 'npc', 'title': 'Maître Orvil'}]}
    SSEHandler.script = [(0.2, 'text', {'d': json.dumps(note)}), (0.1, 'done', {'mode': 'cleanup', 'text': json.dumps(note), 'json': note})]
    p.click('.ou-modes label:has(input[value="cleanup"])'); settle(p, 200)
    p.fill('#ou-ai-input', 'euh on a vu lionel a la guilde et un certain maitre orvil')
    p.click('form[data-form="ou-ai-send"] button[type="submit"]')
    p.wait_for_selector('[data-a="ou-ai-save"]', timeout=6000); settle(p, 600)
    assert 'Rencontre à Beregost' in p.inner_text('.ou-clean')
    p.click('[data-a="ou-ai-save"]'); settle(p, 1200)
    notes = api(p, 'GET', f'/api/campaigns/{cid}/entries?type=note&owner=me&limit=50')['body']['items']
    saved = [e for e in notes if e['title'] == 'Rencontre à Beregost']
    assert saved and saved[0]['visibility'] == 'private', saved
    p.click('[data-a="ou-ai-entity"]'); settle(p, 1000)
    assert any(e['title'] == 'Maître Orvil' and e['visibility'] == 'private' for e in api(p, 'GET', f'/api/campaigns/{cid}/entries?type=npc&owner=me&limit=100')['body']['items'])
    shot(p, 'outils_claude_cleanup_390')
    no_overflow(p, 'claude 390'); a11y(p, 'claude')
    # effacer (annulable)
    p.click('[data-a="ou-ai-clear"]'); settle(p, 300)
    assert p.locator('.ou-msg').count() == 0
    p.click('.toast button:has-text("Annuler")'); settle(p, 300)
    assert p.locator('.ou-msg').count() >= 6
    # PC
    p.set_viewport_size({'width': 1366, 'height': 900}); settle(p, 400)
    no_overflow(p, 'claude 1366'); shot(p, 'outils_claude_1366')
    # modules du tableau de bord : Claude (question rapide), Règles, Lexique
    p.evaluate("(cid) => window.__GDG.prefs.setCampaignPrefs(cid, { dashboard: { v: 1, active: 'p1', pages: [{ id: 'p1', name: 'Outils', widgets: [{ id: 'w1', type: 'claude', size: 'm' }, { id: 'w2', type: 'regles', size: 'm' }, { id: 'w3', type: 'lexique', size: 's' }] }] } })", cid)
    go(p, f'#/c/{cid}'); settle(p, 1200)
    # 2.0 (chantier F) : julien est présent à la soirée de démonstration ; le tableau de bord reste à un toucher
    if p.locator('[data-a="sv-mode"][data-to="dash"]').count():
        p.click('[data-a="sv-mode"][data-to="dash"]'); settle(p, 600)
    assert p.locator('.wd-err').count() == 0
    SSEHandler.script = [(0.2, 'text', {'d': 'Oui, '}), (0.3, 'text', {'d': 'avec avantage.'}), (0.1, 'done', {'text': 'Oui, avec avantage.'})]
    p.fill('.wd[data-w-type="claude"] input[name="q"]', 'Avantage si caché ?')
    p.keyboard.press('Enter')
    p.wait_for_function("document.querySelector('.wd[data-w-type=\"claude\"] .ou-wans .prose')?.innerText.includes('avec avantage')", timeout=6000)
    p.fill('.wd[data-w-type="regles"] input[type="search"]', 'fireball'); settle(p, 500)
    assert 'Fireball' in p.inner_text('.wd[data-w-type="regles"]')
    assert p.inner_text('.wd[data-w-type="lexique"] blockquote').strip()
    p.click('.wd[data-w-type="lexique"] [data-a="ou-wlex-next"]'); settle(p, 200)
    no_overflow(p, 'modules 1366')
    shot(p, 'outils_widgets_1366')
    p.set_viewport_size({'width': 390, 'height': 844}); settle(p, 400)
    no_overflow(p, 'modules 390')
    shot(p, 'outils_widgets_390')
    clean(p); assert_clean(p, 'claude flux')
    ctx.close()
    srv.shutdown()


@test('outils : version anglaise (sarah) — réglages, Claude, règles, aide, livre, sans un mot de français', real=True)
def t_english(b):
    ctx, p = new_page(b, real=True, lang='en')
    login(p, 'sarah')
    open_campaign(p, 'settings')
    p.wait_for_selector('#ou-s-profil'); settle(p, 800)
    assert p.evaluate('document.documentElement.lang') == 'en'
    left = french_left(p); assert not left, f'settings : {left}'
    assert p.locator('input[name="termsStyle"]').count() == 0
    secs = p.eval_on_selector_all('.ou-sec', 'els => els.map((e) => e.dataset.sec)')
    assert 'campagne' not in secs and 'admin' not in secs, secs
    no_overflow(p, 'settings en 390')
    shot(p, 'outils_en_settings_390', full_page=True)
    p.click('[data-a="ou-guide"]'); settle(p, 1200)
    p.wait_for_selector('.ou-guide')
    g = p.inner_text('.ou-guide')
    # tableaux du guide mis en forme (pas de ligne « | … | » brute) ; un « | » dans du code (lien [[entry:<id>|Nom]]) est permis
    assert 'Adding the connector' in g and not re.search(r'^\s*\|', g, re.M), g[:200]
    assert not re.search(r'[éèàù]', g.split('Version française')[0][:3000]), 'guide anglais'
    go(p, f'#/c/{cid_of(p)}/claude'); settle(p, 900)
    p.wait_for_selector('.ou-unavail')
    left = french_left(p); assert not left, f'claude : {left}'
    go(p, f'#/c/{cid_of(p)}/regles'); settle(p, 900)
    p.wait_for_selector('#ou-srd-q')
    p.fill('#ou-srd-q', 'fireball'); settle(p, 500)
    first = p.inner_text('.ou-results li:first-child')
    assert 'Fireball' in first and 'Boule' not in first and 'Level 3 · Evocation' in first, first
    left = french_left(p); assert not left, f'rules : {left}'
    p.click('.ou-results li:first-child a'); settle(p, 1000)
    p.wait_for_selector('.ou-entry h2')
    left = french_left(p); assert not left, f'spell : {left}'
    p.fill('#ou-srd-q', 'sneak') if p.locator('#ou-srd-q').is_visible() else None
    p.click('[data-a="ou-rtab"][data-t="lexique"]'); settle(p, 900)
    p.wait_for_selector('.ou-phrases li')
    left = french_left(p); assert not left, f'lexicon : {left}'
    p.click('[data-a="ou-rtab"][data-t="commandes"]'); settle(p, 400)
    left = french_left(p); assert not left, f'commands : {left}'
    go(p, f'#/c/{cid_of(p)}/aide'); settle(p, 600)
    left = french_left(p); assert not left, f'help : {left}'
    shot(p, 'outils_en_help_390')
    go(p, f'#/c/{cid_of(p)}/livre'); settle(p, 900)
    p.wait_for_selector('.ou-cover h1')
    left = [w for w in french_left(p, '.ou-book-tools') if w in FRENCH_WORDS]
    assert not left, f'book tools : {left}'
    assert 'Contents' in p.inner_text('.ou-toc')
    no_overflow(p, 'book en 390')
    # réglages hors campagne (#/settings)
    go(p, '#/settings'); settle(p, 900)
    p.wait_for_selector('#ou-s-profil')
    assert 'Open a campaign' in p.inner_text('#ou-s-donnees')
    assert p.locator('#ou-s-campagne').count() == 0
    left = french_left(p); assert not left, f'global settings : {left}'
    no_overflow(p, 'global settings 390')
    clean(p); assert_clean(p, 'sarah')
    ctx.close()


@test('outils : invité (visiteur) — ni import ni partage de personnage, accueil adapté', real=True)
def t_guest(b):
    ctx, p = new_page(b, real=True)
    login(p, 'visiteur')
    open_campaign(p, 'settings/donnees')
    p.wait_for_selector('#ou-s-donnees')
    assert 'Les invités ne peuvent rien importer' in p.inner_text('#ou-s-donnees')
    assert p.locator('input[data-a="ou-imp-file"]').count() == 0
    assert 'Les invités n’ont pas de personnage' in p.inner_text('#ou-s-confidentialite')
    assert p.locator('#ou-s-campagne').count() == 0 and p.locator('#ou-s-admin').count() == 0
    go(p, f'#/c/{cid_of(p)}/accueil'); settle(p, 600)  # première étape : le personnage (aucun pour un invité)
    assert 'invité' in p.inner_text('.ou-wel') and p.locator('form[data-form="ou-wel-char"]').count() == 0
    clean(p); assert_clean(p, 'visiteur')
    ctx.close()


@test('outils : captures dans plusieurs thèmes (grimoire, feerique, clair, sombre, taverne), 390 et 1366', real=True)
def t_themes(b):
    files = []
    for w, h in ((390, 844), (1366, 900)):
        ctx, p = new_page(b, w=w, h=h, real=True)
        login(p, 'julien')
        open_campaign(p)
        cid = cid_of(p)
        for th in ('grimoire', 'feerique', 'clair', 'sombre', 'taverne'):
            set_prefs(p, theme=th)
            for view in ('settings', 'claude', 'regles/sort/fireball', 'livre'):
                go(p, f'#/c/{cid}/{view}'); settle(p, 700)
                p.evaluate('scrollTo(0, 0)'); settle(p, 150)
                assert f'theme-{th}' in p.evaluate('document.documentElement.className')
                no_overflow(p, f'{view} {th} {w}')
                files.append(shot(p, f'outils_theme_{th}_{view.split("/")[0]}_{w}'))
        set_prefs(p, theme='auto')
        clean(p); assert_clean(p, f'thèmes {w}')
        ctx.close()
    contact_sheet([f for f in files if f.endswith('_390.png')], 'outils_planche_390', cols=4, width=260)
    contact_sheet([f for f in files if f.endswith('_1366.png')], 'outils_planche_1366', cols=4, width=420)

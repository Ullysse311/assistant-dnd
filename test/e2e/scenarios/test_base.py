# -*- coding: utf-8 -*-
"""Écrans de base : connexion, langue, invitation, campagnes, réglages, synchro hors ligne, service worker, i18n."""
import json, re, subprocess
import lib
from lib import test, new_page, login, settle, go, set_prefs, shot, no_overflow, assert_clean, first_campaign_dashboard, PASSWORD


@test('connexion : erreur puis succès, redirection, déconnexion')
def t_login(b):
    ctx, p = new_page(b, hash='#/c/c_mages00000/dashboard')
    p.wait_for_selector('form[data-form="login"]')
    assert 'next=' in p.evaluate('location.hash'), 'retour vers la page demandée'
    shot(p, 'base_login_mobile')
    no_overflow(p, 'connexion')
    p.fill('#f-username', 'julien'); p.fill('#f-password', 'mauvais')
    p.click('form[data-form="login"] button[type="submit"]')
    p.wait_for_selector('.form-err:not(:empty)')
    assert 'incorrect' in p.inner_text('.form-err')
    assert p.evaluate("document.activeElement.id") == 'f-password', 'focus sur le mot de passe'
    p.fill('#f-password', PASSWORD)
    p.click('form[data-form="login"] button[type="submit"]')
    p.wait_for_selector('.view-dashboard')
    assert p.evaluate("location.hash").startswith('#/c/c_mages00000'), p.evaluate('location.hash')
    settle(p, 400)
    shot(p, 'base_dashboard_empty_mobile')
    assert_clean(p)
    p.click('[data-a="settings-logout"]') if p.query_selector('[data-a="settings-logout"]') else None
    ctx.close()


@test('langue : bascule FR → EN → FR sur la connexion et dans l’appli')
def t_lang(b):
    ctx, p = new_page(b)
    assert p.inner_text('#login-h').strip() == 'Connexion'
    p.click('label:has(input[name="lang"][value="en"])')
    settle(p)
    assert p.inner_text('#login-h').strip() == 'Sign in', p.inner_text('#login-h')
    assert p.evaluate('document.documentElement.lang') == 'en'
    login(p)
    first_campaign_dashboard(p)
    assert 'Tonight' in p.inner_text('#tabs'), p.inner_text('#tabs')  # 2.0 : espaces (Tonight, Character…)
    go(p, '#/c/c_mages00000/settings')
    p.click('label:has(input[name="lang"][value="fr"])')
    settle(p, 400)
    assert 'Réglages' in p.inner_text('#top'), p.inner_text('#top')
    assert 'Ce soir' in p.inner_text('#tabs') and 'Personnage' in p.inner_text('#tabs'), p.inner_text('#tabs')
    missing = p.evaluate('Array.from(window.__GDG.i18n.missing)')
    assert not missing, f'clés manquantes : {missing}'
    assert_clean(p)
    ctx.close()


@test('i18n : mêmes clés en français et en anglais, aucune valeur vide, pluriels complets')
def t_keys(b):
    ctx, p = new_page(b)
    diff = p.evaluate('''() => { const { fr, en } = window.__GDG.i18n.DICTS; const a = Object.keys(fr), b = Object.keys(en);
      const empty = (d) => Object.entries(d).filter(([k, v]) => typeof v === 'object' ? !v.one || !v.other : !String(v).trim()).map(([k]) => k);
      const shape = a.filter((k) => k in en && (typeof fr[k] === 'object') !== (typeof en[k] === 'object'));
      return { onlyFr: a.filter((k) => !(k in en)), onlyEn: b.filter((k) => !(k in fr)), emptyFr: empty(fr), emptyEn: empty(en), shape }; }''')
    assert not any(diff.values()), diff
    ctx.close()


@test('i18n : termes de jeu (bilingue en français, anglais seul en anglais), formats de date et de nombre')
def t_terms(b):
    ctx, p = new_page(b)
    # 3.0 (UX13) : le dictionnaire anglais arrive à la demande ; setLang('en') bascule seulement quand il est là
    p.evaluate("() => window.__GDG.i18nx.loadLang('en')")
    r = p.evaluate('''() => { const { setLang } = window.__GDG.i18n; const out = {};
      const m = window.__GDG.i18nx; setLang('fr');
      out.fr = m.term('Cunning Action', 'Action rusée'); out.frText = m.termText('Cunning Action', 'Action rusée');
      m.setTermsStyle('french'); out.frFrench = m.termText('Cunning Action', 'Action rusée');
      m.setTermsStyle('english'); out.frEnglish = m.termText('Cunning Action', 'Action rusée'); m.setTermsStyle('bilingual');
      out.num = m.fmtNum(12345.5); out.date = m.fmtDate('2026-12-02T10:00:00Z', 'medium');
      setLang('en'); out.en = m.term('Cunning Action', 'Action rusée'); out.enText = m.termText('Cunning Action', 'Action rusée');
      out.srd = m.srdTermText({ n: 'Acid Arrow', fr: 'Flèche acide' });
      out.numEn = m.fmtNum(12345.5); out.dateEn = m.fmtDate('2026-12-02T10:00:00Z', 'medium'); out.lang = document.documentElement.lang;
      setLang('fr'); return out; }''')
    assert r['fr'].startswith('<span class="term"><b lang="en">Cunning Action</b>') and '(Action rusée)' in r['fr'], r['fr']
    assert r['frText'] == 'Cunning Action (Action rusée)' and r['frFrench'] == 'Action rusée' and r['frEnglish'] == 'Cunning Action', r
    assert 'Action rusée' not in r['en'] and r['enText'] == 'Cunning Action' and r['srd'] == 'Acid Arrow', r
    assert r['lang'] == 'en'
    assert r['num'].replace('\u202f', ' ').replace('\xa0', ' ') == '12 345,5' and r['numEn'] == '12,345.5', r
    assert 'déc.' in r['date'] and 'Dec' in r['dateEn'], r
    ctx.close()


FRENCH_WORDS = ['Réglages', 'Enregistrer', 'Annuler', 'Personnage', 'Rechercher', 'Accueil', 'Connexion', 'Quêtes', 'Dés', 'Notes rapides',
                'Modifier', 'Thème', 'Privé', 'Groupe', 'Bienvenue', 'Campagnes', 'Ouverte', 'En cours', 'Aucun', 'Joueur', 'Se déconnecter',
                'Taille', 'Sombre', 'Clair', 'Densité', 'Sons', 'Lancer', 'Noter', 'Dégâts', 'Soins', 'Modèles', 'Ajouter', 'Synchronisé', 'Hors ligne',
                'Mot de passe', 'Identifiant', 'Entrer', 'Langue', 'Profil', 'Terminé', 'Petit', 'Grand', 'Moyen', 'Automatique', 'Hors ligne', 'Nouvelle page']


def french_left(p):
    txt = p.evaluate("document.body.innerText + ' ' + Array.from(document.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('placeholder') || '')).join(' ')")
    import re
    return [w for w in FRENCH_WORDS if re.search(r'(?<![\wÀ-ÿ])' + re.escape(w) + r'(?![\wÀ-ÿ])', txt)]


@test('version anglaise native : compte anglophone, aucun texte français sur les écrans livrés')
def t_english(b):
    ctx, p = new_page(b, w=1366, h=900, lang='en')
    assert p.evaluate('document.documentElement.lang') == 'en', 'langue du navigateur anglaise avant connexion'
    left = french_left(p); assert not left, f'connexion : {left}'
    login(p, 'sarah')
    p.wait_for_selector('.view-dashboard')
    settle(p, 500)
    assert p.evaluate('document.documentElement.lang') == 'en'
    left = french_left(p); assert not left, f'accueil vide : {left}'
    p.click('.tpl[data-id="complet"]'); settle(p, 900)
    assert 'Druid 4' in p.inner_text('.wd[data-w-type="perso"]'), p.inner_text('.wd[data-w-type="perso"]')
    assert '(' not in p.inner_text('.wd[data-w-type="perso"] .perso-h .small'), 'pas de parenthèses françaises'
    left = french_left(p); assert not left, f'tableau de bord : {left}'
    shot(p, 'base_english_dashboard_desktop')
    p.click('[data-a="dash-edit"]'); settle(p)
    p.click('.dash-bar [data-a="w-add-open"]'); p.wait_for_selector('dialog.sheet[open] .cat')
    left = french_left(p); assert not left, f'catalogue : {left}'
    p.keyboard.press('Escape'); settle(p, 300)
    p.click('[data-a="dash-edit"]'); settle(p)
    go(p, '#/c/c_mages00000/settings')
    left = french_left(p); assert not left, f'réglages : {left}'
    assert p.locator('input[name="termsStyle"]').count() == 0, 'pas de choix des termes en anglais'
    shot(p, 'base_english_settings_desktop', full_page=True)
    go(p, '#/campaigns')
    left = french_left(p); assert not left, f'campagnes : {left}'
    assert_clean(p)
    ctx.close()
    # inscription par invitation dans un navigateur anglais
    ctx, p = new_page(b, lang='en', hash='#/invite/demo-invite')
    p.wait_for_selector('form[data-form="register"]')
    left = french_left(p); assert not left, f'invitation : {left}'
    ctx.close()


@test('invitation : inscription en trois champs et un bouton (le thème se choisit ensuite, dans l’accueil)')
def t_invite(b):
    ctx, p = new_page(b, hash='#/invite/demo-invite')
    p.wait_for_selector('form[data-form="register"]')
    assert 'Mages de Toulouse' in p.inner_text('.auth-h')
    assert p.eval_on_selector_all('form[data-form="register"] input, form[data-form="register"] select', 'els => els.length') == 3
    assert p.locator('.tcard').count() == 0, 'plus de choix de thème à l’inscription'
    no_overflow(p, 'invitation')
    p.fill('#f-displayName', 'Camille')
    p.fill('#f-username', 'Camille !')
    p.fill('#f-password', 'court')
    p.click('form[data-form="register"] button[type="submit"]')
    p.wait_for_selector('.form-err:not(:empty)')
    p.fill('#f-username', 'camille')
    p.fill('#f-password', 'une phrase assez longue')
    shot(p, 'base_invite_mobile', full_page=True)
    p.click('form[data-form="register"] button[type="submit"]')
    p.wait_for_selector('.view-dashboard', timeout=8000)
    settle(p, 600)
    # invitation déjà utilisée
    p.evaluate("location.hash = '#/invite/demo-invite'")
    settle(p, 500)
    assert_clean(p)
    ctx.close()


@test('campagnes : choix, rôle, retour')
def t_campaigns(b):
    ctx, p = new_page(b, w=1366, h=900)
    login(p)
    p.wait_for_selector('.view-campaigns')
    txt = p.inner_text('.clist')
    assert 'Mages de Toulouse' in txt and 'Château-Suif' in txt, txt
    shot(p, 'base_campaigns_desktop')
    no_overflow(p, 'campagnes')
    p.click('a.ccard >> text=Château-Suif')
    p.wait_for_selector('.view-dashboard')
    settle(p, 400)
    assert 'Château-Suif' in p.inner_text('#top'), p.inner_text('#top')  # 2.0 : rail compact, la campagne est en tête
    assert_clean(p)
    ctx.close()


@test('réglages : taille du texte, densité, thème, onglets, profil')
def t_settings(b):
    ctx, p = new_page(b)
    login(p)
    first_campaign_dashboard(p)
    go(p, '#/c/c_mages00000/settings')
    p.wait_for_selector('.view-settings')
    fs0 = p.evaluate("parseFloat(getComputedStyle(document.documentElement).fontSize)")
    p.click('label:has(input[name="textSize"][value="xl"])'); settle(p)
    fs1 = p.evaluate("parseFloat(getComputedStyle(document.documentElement).fontSize)")
    assert fs1 > fs0 * 1.2, (fs0, fs1)
    no_overflow(p, 'réglages texte XL')
    p.click('label:has(input[name="textSize"][value="m"])'); settle(p)
    # 4.0 (socle-v4) : densité de l'apparence (compacte, normale, aérée) ; l'ancien réglage suit
    p.click('label:has(input[name="look-densite"][value="compacte"])'); settle(p)
    assert p.evaluate("document.documentElement.dataset.density") == 'compact'
    assert p.evaluate("document.documentElement.dataset.densite") == 'compacte'
    # 4.0 : plus de choix parmi les anciens thèmes ; un ancien thème enregistré reste traduit (Forge : Topo de nuit)
    set_prefs(p, look=None, theme='forge'); settle(p, 300)
    assert 'theme-forge' in p.evaluate('document.documentElement.className')
    assert p.evaluate("document.documentElement.dataset.mode") == 'nuit'
    shot(p, 'base_settings_forge_mobile')
    # suivre le personnage : Tobin a le thème « tobin »
    p.click('label.check:has(input[data-k="themeFollowsCharacter"])'); settle(p, 300)
    assert 'theme-tobin' in p.evaluate('document.documentElement.className')
    p.click('label.check:has(input[data-k="themeFollowsCharacter"])'); settle(p, 300)
    assert 'theme-forge' in p.evaluate('document.documentElement.className')
    # onglets : la case des réglages est verrouillée
    assert p.is_disabled('input[data-a="tab-toggle"][data-id="settings"]')
    # profil
    p.fill('#f-displayName', 'Julien le Gaucher')
    p.click('form[data-form="profile"] button[type="submit"]')
    p.wait_for_selector('.toast')
    settle(p, 300)
    p.reload(); p.wait_for_selector('body.ready'); settle(p, 500)
    assert 'theme-forge' in p.evaluate('document.documentElement.className'), 'thème conservé au rechargement'
    assert p.evaluate("window.__GDG.app.me.displayName") == 'Julien le Gaucher'
    assert_clean(p)
    ctx.close()


@test('hors ligne : écriture mise en file, indicateur, rejeu au retour du réseau')
def t_offline(b):
    ctx, p = new_page(b)
    login(p)
    first_campaign_dashboard(p)
    p.click('.tpl[data-id="papier"]'); settle(p, 600)
    ctx.set_offline(True)
    settle(p, 200)
    p.fill('form[data-form="note-add"] textarea', 'Note prise sans réseau')
    p.click('form[data-form="note-add"] button[type="submit"]')
    settle(p, 500)
    state = p.evaluate("document.getElementById('sync').dataset.state")
    assert state == 'pending', state
    assert p.evaluate('window.__GDG.api.queue.size()') >= 1
    shot(p, 'base_offline_mobile')
    ctx.set_offline(False)
    p.wait_for_function("window.__GDG.api.queue.size() === 0", timeout=8000)
    settle(p, 600)
    assert p.evaluate("document.getElementById('sync').dataset.state") == 'online'
    notes = p.evaluate("window.__GDG.api.mock.db().entries.filter((e) => e.body === 'Note prise sans réseau').length")
    assert notes == 1, f'rejeu sans doublon : {notes}'
    assert_clean(p)
    ctx.close()


@test('service worker : enregistré, coquille en cache, /api jamais en cache')
def t_sw(b):
    ctx, p = new_page(b, hash='#/login')
    p.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true)", timeout=10000)
    p.wait_for_function("caches.keys().then((k) => k.some((x) => x.startsWith('gdg-shell-')))", timeout=10000)
    keys = p.evaluate("caches.keys()")
    p.reload(); p.wait_for_selector('body.ready')
    p.evaluate("fetch('/api/me').catch(() => null)")
    settle(p, 400)
    p.errors.clear()  # le 401 attendu de cette requête
    cached_api = p.evaluate("""async () => { for (const k of await caches.keys()) { const c = await caches.open(k); for (const r of await c.keys()) if (new URL(r.url).pathname.startsWith('/api/')) return r.url; } return null; }""")
    assert cached_api is None, cached_api
    assert_clean(p)
    ctx.close()
    assert any(k.startswith('gdg-shell-') for k in keys), keys



@test('mise à jour : dictionnaire par /lang (hors des chemins des anciens service workers), version vérifiée')
def t_lang_path(b):
    ctx, p = new_page(b, hash='#/login')
    urls = p.evaluate("performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname)")
    assert '/lang/fr.json' in urls, [u for u in urls if 'i18n' in u or 'lang' in u]
    assert not any(u.startswith('/dist/i18n-') for u in urls), 'plus de dictionnaire par /dist (intercepté par les service workers 1.x et 2.0.0)'
    assert p.evaluate("window.__GDG.i18nx.staleDict()") is False
    assert '__build' not in p.evaluate("Object.keys(window.__GDG.i18n.DICTS.fr)"), 'la marque de version ne devient pas un texte'
    assert_clean(p)
    ctx.close()


@test('mise à jour : dictionnaire d’une autre version → la page se recharge une seule fois')
def t_stale_dict(b):
    ctx, p = new_page(b, hash='#/login', query='?mock=1&nosw')

    def stale(route):
        d = route.fetch().json()
        d['__build'] = 'ancienne-version'
        route.fulfill(status=200, content_type='application/json', body=json.dumps(d))
    ctx.route(re.compile(r'.*/lang/fr\.json.*'), stale)
    loads = []
    p.on('load', lambda: loads.append(1))
    p.reload()
    for _ in range(60):
        if len(loads) >= 2:
            break
        p.wait_for_timeout(200)
    p.wait_for_selector('body.ready', timeout=15000)
    settle(p, 2500)
    assert len(loads) == 2, f'un rechargement manuel + un automatique, pas de boucle : {len(loads)}'
    assert p.evaluate("sessionStorage.getItem('gdg.staleReload')") == p.evaluate('window.__GDG.build')
    assert p.evaluate("window.__GDG.i18nx.staleDict()") is True  # toujours décalé : la garde empêche un 2e rechargement
    p.wait_for_selector('form[data-form="login"]')
    assert_clean(p)
    ctx.close()


def _ancien_sw():
    """Service worker de la 4.0.0 (il attendait « Recharger » et gardait les copies de lecture), en version « ancienne »."""
    r = subprocess.run(['git', 'show', 'v4.0.0:web/sw.js'], cwd=lib.ROOT, capture_output=True, text=True, encoding='utf-8')
    assert r.returncode == 0, 'étiquette v4.0.0 introuvable dans le dépôt (git fetch --tags)'
    ligne = "const VERSION = new URL(self.location.href).searchParams.get('v') || 'dev';"
    assert ligne in r.stdout
    return r.stdout.replace(ligne, "const VERSION = 'ancienne';")


@test('mise à jour (4.0.1) : un service worker d’avant (qui attendait « Recharger ») est remplacé seul, caches vidés, onglet rechargé')
def t_sw_remplace(b):
    ancien = _ancien_sw()
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, locale='fr-FR', reduced_motion='reduce', service_workers='allow')
    ctx.route(re.compile(r'https://fonts\.(googleapis|gstatic)\.com/.*'), lambda route: route.abort())
    servi = []

    def sw_ancien(route):
        servi.append(route.request.url)
        route.fulfill(status=200, content_type='application/javascript', headers={'Cache-Control': 'no-cache'}, body=ancien)
    motif = re.compile(r'.*/sw\.js(\?.*)?$')
    ctx.route(motif, sw_ancien)
    p = ctx.new_page()
    p.errors = []
    p.on('console', lambda m: p.errors.append(m.text) if m.type == 'error' and 'favicon' not in m.text else None)
    p.on('pageerror', lambda e: p.errors.append('PAGEERROR ' + str(e)))
    # visite sous l'ancienne version : la page (sans son propre enregistrement, &nosw) installe le service worker
    # d'avant, enregistré à l'adresse d'une ancienne empreinte (sw.js?v=ancienne)
    p.goto(f"{lib.CFG['base']}/?mock=1&nosw#/login")
    p.wait_for_selector('body.ready', timeout=15000)
    build = p.evaluate('window.__GDG.build')
    p.evaluate("""async () => {
      const r = await navigator.serviceWorker.register('sw.js?v=ancienne');
      const w = r.installing || r.waiting || r.active;
      if (w.state !== 'activated') await new Promise((ok) => w.addEventListener('statechange', () => w.state === 'activated' && ok()));
    }""")
    p.wait_for_function("caches.keys().then((k) => k.includes('gdg-shell-ancienne'))", timeout=15000)
    p.wait_for_function("!!navigator.serviceWorker.controller", timeout=10000)
    assert servi, 'programme de l’ancienne version servi'
    # copies gardées par l'ancienne version : lecture d'un compte, données
    p.evaluate("""async () => {
      await (await caches.open('gdg-api-ancien')).put('/api/me', new Response('{}'));
      await (await caches.open('gdg-data-v1')).put('/__gdg-essai', new Response('x'));
      // compte et langue notés par la page : gardés (sinon plus aucune copie hors ligne jusqu'à la prochaine connexion)
      await (await caches.open('gdg-data-v1')).put('/__gdg-owner', new Response('compte-essai'));
      await (await caches.open('gdg-data-v1')).put('/__gdg-lang', new Response('fr'));
    }""")
    ctx.unroute(motif)
    chargements = []
    p.on('load', lambda: chargements.append(p.url))
    navigations = []
    p.on('request', lambda r: navigations.append(r.url) if r.is_navigation_request() else None)
    # visite suivante (l'appli enregistre sa version, sw.js?v=<empreinte>) : la nouvelle version s'installe, s'active
    # seule, efface les caches et recharge l'onglet
    p.goto(f"{lib.CFG['base']}/?mock=1#/login")
    for _ in range(100):
        if len(chargements) >= 2:
            break
        p.wait_for_timeout(200)
    assert len(chargements) >= 2, f'onglet rechargé par la nouvelle version : {chargements}'
    assert any('maj=' in u for u in navigations), f'rechargé par une adresse différente (le # seul ne recharge pas) : {navigations}'
    p.wait_for_selector('body.ready', timeout=15000)
    p.wait_for_function("(b) => caches.keys().then((k) => k.includes('gdg-shell-' + b))", arg=build, timeout=15000)
    settle(p, 1500)
    cles = p.evaluate('caches.keys()')
    assert 'gdg-shell-ancienne' not in cles, cles
    assert 'gdg-api-ancien' not in cles, f'remise complète : copies de lecture effacées {cles}'
    etat = p.evaluate("""async () => {
      const d = await caches.open('gdg-data-v1');
      const m = await d.match('/__gdg-remise');
      const o = await d.match('/__gdg-owner'), l = await d.match('/__gdg-lang');
      return { marque: m ? await m.text() : null, essai: !!(await d.match('/__gdg-essai')), compte: o ? await o.text() : null, langue: l ? await l.text() : null };
    }""")
    assert etat == {'marque': '1', 'essai': False, 'compte': 'compte-essai', 'langue': 'fr'}, etat
    assert 'maj=' not in p.url, f'marque retirée de la barre d’adresse : {p.url}'
    assert p.evaluate("location.hash") == '#/login', 'la page reste sur son écran'
    assert p.evaluate("navigator.serviceWorker.getRegistration().then((r) => !r.waiting)"), 'plus rien en attente'
    assert p.locator('.toast .toast-a').count() == 0, 'aucun message « Recharger »'
    n = len(chargements)
    settle(p, 2500)
    assert len(chargements) == n, f'pas de boucle de rechargement : {chargements}'
    assert_clean(p)
    ctx.close()


@test('apparence (4.0.1) : une fois par appareil, l’apparence gardée sur l’appareil est remise sur Atlas, puis respectée')
def t_remise_appareil(b):
    ctx, p = new_page(b, hash='#/login', query='?mock=1&nosw')
    # appareil d'une version précédente : apparence « Enseigne » de nuit, ambiance de nuit, aucune remise faite
    p.evaluate("""() => {
      localStorage.setItem('gdg.device', JSON.stringify({ look: { jour: 'enseigne', nuit: 'enseigne', mode: 'nuit' }, theme: 'forge', textSize: 'l' }));
      localStorage.setItem('gdg.ambient', 'night');
      localStorage.removeItem('gdg.remise');
    }""")
    p.reload(); p.wait_for_selector('body.ready', timeout=15000)
    vue = p.evaluate("({ a: document.documentElement.dataset.apparence, amb: document.documentElement.dataset.ambient || null, dev: JSON.parse(localStorage.getItem('gdg.device')), remise: localStorage.getItem('gdg.remise') })")
    assert vue['a'] == 'topo', vue
    assert vue['amb'] is None, vue
    assert vue['dev'].get('textSize') == 'l' and 'look' not in vue['dev'] and 'theme' not in vue['dev'], vue
    assert vue['remise'] == '1', vue
    # un choix fait ensuite sur l'appareil reste (la remise n'a lieu qu'une fois) : l'ambiance de nuit rallumée
    p.evaluate("localStorage.setItem('gdg.ambient', 'night')")
    p.reload(); p.wait_for_selector('body.ready', timeout=15000)
    assert p.evaluate("document.documentElement.dataset.ambient") == 'night'
    assert_clean(p)
    ctx.close()


A11Y = r'''() => {
  const name = (e) => (e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') && document.getElementById(e.getAttribute('aria-labelledby'))?.textContent || e.textContent || e.getAttribute('title') || '').trim();
  const bad = [];
  for (const e of document.querySelectorAll('button, a[href], [role="tab"]')) if (e.offsetParent !== null && !name(e)) bad.push('sans nom : ' + e.outerHTML.slice(0, 90));
  for (const e of document.querySelectorAll('input:not([type="hidden"]), select, textarea')) {
    const ok = e.labels?.length || e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.closest('label');
    if (!ok) bad.push('champ sans étiquette : ' + e.outerHTML.slice(0, 90));
  }
  for (const e of document.querySelectorAll('[id]')) if (document.querySelectorAll('#' + CSS.escape(e.id)).length > 1) bad.push('id en double : ' + e.id);
  // zone de toucher élargie par un pseudo-élément (::before en position absolue, comme le « ? » de l'en-tête) : comptée
  const hit = (e) => {
    const r = e.getBoundingClientRect(), b = getComputedStyle(e, '::before');
    if (b.content === 'none' || b.position !== 'absolute') return r;
    const out = (v) => Math.max(0, -(parseFloat(v) || 0));
    return { width: r.width + out(b.left) + out(b.right), height: r.height + out(b.top) + out(b.bottom) };
  };
  const small = Array.from(document.querySelectorAll('button, a.btn, .tab, .rail-i, .chip, .seg label')).filter((e) => e.offsetParent !== null && !e.closest('.tcard, .toast'))
    .map((e) => [e, hit(e)]).filter(([e, r]) => r.height < 35.5 || r.width < 35.5).map(([e, r]) => `cible ${Math.round(r.width)}×${Math.round(r.height)} : ${e.outerHTML.slice(0, 70)}`);
  return Array.from(new Set(bad.concat(small)));
}'''


@test('accessibilité : noms, étiquettes, id uniques, cibles tactiles, focus visible (écrans de base)')
def t_a11y(b):
    ctx, p = new_page(b)
    assert not p.evaluate(A11Y), p.evaluate(A11Y)
    login(p)
    first_campaign_dashboard(p)
    p.click('.tpl[data-id="complet"]'); settle(p, 700)
    issues = p.evaluate(A11Y); assert not issues, issues
    p.click('[data-a="dash-edit"]'); settle(p)
    issues = p.evaluate(A11Y); assert not issues, issues
    p.click('[data-a="dash-edit"]'); settle(p)
    go(p, '#/c/c_mages00000/settings')
    issues = p.evaluate(A11Y); assert not issues, issues
    # focus visible au clavier
    p.keyboard.press('Tab'); p.keyboard.press('Tab')
    outline = p.evaluate("getComputedStyle(document.activeElement).outlineStyle")
    assert outline != 'none', outline
    go(p, '#/campaigns')
    issues = p.evaluate(A11Y); assert not issues, issues
    ctx.close()


@test('thème automatique : Registre ou Registre de nuit selon l’appareil (2.0)')
def t_auto(b):
    ctx, p = new_page(b, scheme='dark')
    assert 'theme-registre-nuit' in p.evaluate('document.documentElement.className')
    login(p)
    assert 'theme-registre-nuit' in p.evaluate('document.documentElement.className')
    ctx.close()
    ctx, p = new_page(b, scheme='light')
    assert 'theme-registre' in p.evaluate('document.documentElement.className')
    ctx.close()

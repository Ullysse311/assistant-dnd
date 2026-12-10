# -*- coding: utf-8 -*-
"""Musique de la table (4.0, chantier musique ; vrai serveur : run.py --real). Aucun appel réel à Spotify ni à YouTube :
le serveur tourne avec GRIMOIRE_TEST_SPOTIFY=1 (doublure locale de Spotify : faux compte « Test Listener », appareils
« Living Room TV » et « Kitchen Speaker ») et le navigateur de l'écran de table sert lui-même une fausse page du lecteur
youtube-nocookie.com (route Playwright) qui note les commandes reçues par postMessage ; toute autre requête vers YouTube
ou Google est refusée et fait échouer le scénario.
1. Le MJ (noah, téléphone 390, anglais) lie son compte Spotify depuis Réglages → Musique (aller-retour PKCE par la
   doublure), voit « Linked to the Spotify account “Test Listener” », sans aucun mot français ; le délie (confirmation) ;
   un joueur (julien) n'a ni la régie (403) ni le compte du MJ.
2. Régie (rémy, co-MJ, PC 1366, français ; son propre compte Spotify) : choisir l'appareil, créer la playlist de la campagne, chercher un morceau et l'ajouter,
   lancer la playlist (« Living Room TV »), pause ; aucun débordement.
3. Scène avec un lien YouTube collé dans le plan par rémy (« La lancer quand la scène commence ») : au démarrage de la scène,
   l'écran de table (anglais) montre le lecteur youtube-nocookie.com (enablejsapi=1), visible (au moins 200 × 200), dans
   le coin choisi ; le MJ le met en pause, le déplace, le retire depuis la régie ; le CSP n'ouvre que ce cadre."""
import re
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, PASSWORD, CFG, CHROME

CID = {}
FRENCH = re.compile(r"\b(le|la|les|des|une|pour|avec|réglages|compte|lier|délier|musique|appareil|aucun|aucune|sur|dans|écran|vidéo)\b|[éèêàùçôîœ]", re.I)
EXEMPT = {'Rémy', 'Mages de Toulouse'}
VIDEO = 'M7lc1UVf-VE'
FAKE_PLAYER = """<!doctype html><html><head><meta charset="utf-8"><title>player</title></head>
<body style="margin:0;background:#111;color:#eee;font:14px sans-serif">fake player
<script>window.__cmds = []; addEventListener('message', (e) => { try { window.__cmds.push(JSON.parse(e.data)); } catch (x) { window.__cmds.push({ raw: String(e.data) }); } });</script>
</body></html>"""


def snap(p, name, full=False):
    shot(p, 'mu_' + name, full_page=full)


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'status of 403' not in e and 'status of 409' not in e and 'fonts.g' not in e]


def french_left(p, sel='#view'):
    txt = p.evaluate("""(s) => { const r = document.querySelector(s) || document.body; return r.innerText + ' ' + Array.from(r.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('placeholder') || '')).join(' ') }""", sel)
    for w in EXEMPT:
        txt = txt.replace(w, ' ')
    return sorted(set(txt[max(0, m.start() - 25):m.end() + 25].replace('\n', ' ') for m in FRENCH.finditer(txt)))


def open_as(b, user, w=390, h=844, lang='fr'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang)
    for attempt in range(3):
        p.wait_for_selector('form[data-form="login"]')
        p.fill('#f-username', user); p.fill('#f-password', PASSWORD)
        p.click('form[data-form="login"] button[type="submit"]')
        try:
            p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=8000)
            break
        except Exception:  # noqa: BLE001
            if attempt == 2:
                raise
            p.wait_for_timeout(5000)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    CID['id'] = p.evaluate("location.hash.split('/')[2]")
    settle(p, 400)
    return ctx, p


def B():
    return f"/api/campaigns/{CID['id']}"


def view(p, name):
    go(p, f"#/c/{CID['id']}/{name}")
    settle(p, 700)


def open_cogm(b, w=1366, h=900):
    """Rémy (français) devient co-MJ de la campagne (par noah), puis ouvre sa session : chaque MJ a son propre Spotify."""
    cN, pN = open_as(b, 'noah', w=390, h=844, lang='en')
    try:
        uid = {m['username']: m['id'] for m in api(pN, 'GET', B())['body']['members']}
        assert api(pN, 'PATCH', f"{B()}/members/{uid['remy']}", {'role': 'gm'})['status'] == 200
    finally:
        cN.close()
    return open_as(b, 'remy', w=w, h=h)


def link_spotify(p):
    """Liaison par la doublure (même chemin que le bouton : adresse d'autorisation, retour, puis l'appli)."""
    if (api(p, 'GET', '/api/me/spotify')['body'] or {}).get('linked'):
        return
    r = api(p, 'POST', '/api/me/spotify/link', {'retour': '#/settings/musique'})
    assert r['status'] == 200 and '/api/spotify/doublure/authorize?' in r['body']['url'], r
    p.goto(r['body']['url'])
    p.wait_for_function("location.pathname === '/' && location.hash === '#/settings/musique'", timeout=15000)
    # retour dans l'appli sans ?e2e=1 (comme un vrai navigateur) : on rouvre avec, pour ne pas lancer la visite guidée
    p.goto(f"{CFG['real']}/?e2e=1#/settings/musique")
    p.wait_for_selector('body.ready', timeout=15000)
    st = api(p, 'GET', '/api/me/spotify')['body']
    assert st['linked'] and st['linked']['name'] == 'Test Listener', st


def guard_network(ctx):
    """Fausse page du lecteur youtube-nocookie.com ; toute autre requête vers YouTube ou Google est notée et refusée."""
    seen = {'player': [], 'other': []}

    def player(route):
        seen['player'].append(route.request.url)
        route.fulfill(status=200, content_type='text/html; charset=utf-8', body=FAKE_PLAYER)

    def other(route):
        seen['other'].append(route.request.url)
        route.abort()
    ctx.route(re.compile(r'https://www\.youtube-nocookie\.com/embed/.*'), player)
    ctx.route(re.compile(r'https://([a-z0-9-]+\.)*(youtube\.com|youtube-nocookie\.com/(?!embed/)|ytimg\.com|googlevideo\.com|google\.com|doubleclick\.net|spotify\.com|scdn\.co)/?.*'), other)
    return seen


def launch_offline(b):
    """Navigateur de l'écran de table sans aucune sortie : mandataire mort (le serveur local, en boucle locale, n'y passe
    pas) ; même une pré-connexion du navigateur vers youtube-nocookie.com ne quitte pas la machine."""
    return b.browser_type.launch(executable_path=CHROME, args=['--no-sandbox', '--proxy-server=http://127.0.0.1:9'])


def yt_frame(tv):
    for f in tv.frames:
        if 'youtube-nocookie.com/embed/' in f.url:
            return f
    return None


def yt_cmds(tv):
    f = yt_frame(tv)
    return f.evaluate('window.__cmds || []') if f else []


# ------------------------------------------------------------------------------------------------ 1
@test('musique · le MJ lie son compte Spotify (doublure) depuis Réglages → Musique et le délie (téléphone EN 390) ; un joueur n’a rien', real=True)
def t_link(b):
    cN, pN = open_as(b, 'noah', lang='en')
    cJ, pJ = open_as(b, 'julien')
    try:
        seen = guard_network(cN)
        go(pN, '#/settings/musique')
        pN.wait_for_selector('[data-key="s-musique"] [data-a="mu-link"]', timeout=10000)
        sec = pN.inner_text('[data-key="s-musique"]')
        assert 'Link your own Spotify account' in sec and 'Premium' in sec, sec
        assert not french_left(pN, '[data-key="s-musique"]'), french_left(pN, '[data-key="s-musique"]')
        no_overflow(pN, 'réglages musique 390 en')
        snap(pN, 'settings_390_en')
        # le bouton part chez « Spotify » (la doublure locale), qui revient sur le serveur, qui ramène ici
        pN.click('[data-key="s-musique"] [data-a="mu-link"]')
        pN.wait_for_function("location.pathname === '/' && location.hash === '#/settings/musique'", timeout=15000)
        pN.wait_for_selector('[data-key="mu-linked"]', timeout=15000)
        assert 'Test Listener' in pN.inner_text('[data-key="mu-linked"]'), pN.inner_text('[data-key="mu-linked"]')
        st = api(pN, 'GET', '/api/me/spotify')['body']
        # rien d'autre que le nom, l'identifiant et la date : aucun jeton ne sort du serveur
        assert st['linked']['name'] == 'Test Listener' and set(st['linked']) <= {'name', 'id', 'linkedAt'} and 'token' not in str(st).lower(), st
        assert not french_left(pN, '[data-key="s-musique"]'), french_left(pN, '[data-key="s-musique"]')
        snap(pN, 'linked_390_en')
        # le joueur : pas de régie, et son propre compte n'est pas lié
        assert api(pJ, 'GET', B() + '/musique')['status'] == 403
        assert api(pJ, 'POST', B() + '/musique/spotify/player', {'action': 'pause'})['status'] == 403
        assert api(pJ, 'GET', '/api/me/spotify')['body']['linked'] is None
        # délier (confirmation)
        pN.click('[data-key="s-musique"] [data-a="mu-unlink"]')
        pN.wait_for_selector('dialog[open] [data-ok]', timeout=5000)
        pN.click('dialog[open] [data-ok]')
        pN.wait_for_selector('[data-key="s-musique"] [data-a="mu-link"]', timeout=10000)
        assert api(pN, 'GET', '/api/me/spotify')['body']['linked'] is None
        assert not seen['other'], seen
        clean(pN); clean(pJ)
        assert_clean(pN, 'MJ'); assert_clean(pJ, 'joueur')
    finally:
        cN.close(); cJ.close()


# ------------------------------------------------------------------------------------------------ 2
@test('musique · régie du MJ (PC FR 1366) : appareil, playlist de la campagne créée, morceau cherché et ajouté, lecture et pause', real=True)
def t_regie(b):
    cN, pN = open_cogm(b)
    try:
        seen = guard_network(cN)
        link_spotify(pN)
        api(pN, 'DELETE', B() + '/musique/spotify/playlist')
        view(pN, 'ecran-mj')
        pN.wait_for_selector('.mj-p-regie [data-key="mu-sec"] [data-a="mu-device"]', timeout=15000)
        box = '.mj-p-regie [data-key="mu-sec"]'
        pN.locator(box).scroll_into_view_if_needed()
        assert 'Rien ne joue sur Spotify' in pN.inner_text(box), pN.inner_text(box)
        # appareil : la télé du salon (Spotify Connect, transfert)
        pN.select_option(f'{box} [data-a="mu-device"]', 'dbl-tele')
        pN.wait_for_function("(s) => { const o = document.querySelector(s + ' [data-a=\"mu-device\"]'); return o && o.value === 'dbl-tele'; }", arg=box, timeout=8000)
        # playlist de la campagne créée sur le compte du MJ
        pN.click(f'{box} [data-a="mu-pl-create"]')
        pN.wait_for_selector(f'{box} [data-key="mu-pl"]', timeout=10000)
        assert 'Mages de Toulouse' in pN.inner_text(f'{box} [data-key="mu-pl"]')
        # chercher un morceau et l'ajouter
        pN.fill(f'{box} form[data-form="mu-search"] input[name="q"]', 'forest')
        pN.click(f'{box} form[data-form="mu-search"] button[type="submit"]')
        pN.wait_for_selector(f'{box} [data-key="mu-results"] [data-a="mu-add"]', timeout=10000)
        assert 'Misty Forest' in pN.inner_text(f'{box} [data-key="mu-results"]')
        pN.locator(f'{box} [data-key="mu-results"] [data-a="mu-add"]').first.click()
        pN.wait_for_selector('.toast >> text=Ajouté à la playlist de la campagne', timeout=8000)
        pid = api(pN, 'GET', B() + '/musique')['body']['spotify']['playlist']['id']
        assert pid
        # lancer la playlist sur la télé, puis pause
        pN.click(f'{box} [data-a="mu-pl-play"]')
        pN.wait_for_function("(s) => /Living Room TV/.test(document.querySelector(s + ' [data-key=\"mu-now\"]')?.innerText || '') && !!document.querySelector(s + ' [data-cmd=\"pause\"]')", arg=box, timeout=10000)
        assert 'Misty Forest' in pN.inner_text(f'{box} [data-key="mu-now"]'), pN.inner_text(f'{box} [data-key="mu-now"]')
        no_overflow(pN, 'régie musique 1366')
        snap(pN, 'regie_1366_fr')
        pN.click(f'{box} [data-a="mu-cmd"][data-cmd="pause"]')
        pN.wait_for_function("(s) => /En pause/.test(document.querySelector(s + ' [data-key=\"mu-now\"]')?.innerText || '')", arg=box, timeout=10000)
        pl = api(pN, 'GET', B() + '/musique/spotify/player')['body']['player']
        assert pl['playing'] is False and pl['device']['name'] == 'Living Room TV', pl
        assert not seen['other'], seen
        clean(pN)
        assert_clean(pN, 'régie')
    finally:
        cN.close()


# ------------------------------------------------------------------------------------------------ 3
@test('musique · scène avec un lien YouTube : l’écran de table (EN) montre le lecteur visible dans son coin, piloté depuis la régie, sans script de Google', real=True)
def t_youtube(b):
    cN, pN = open_cogm(b)
    tok = None
    cT = None
    brT = None
    try:
        # le CSP du serveur n'ouvre que le cadre youtube-nocookie.com (les scénarios contournent le CSP pour évaluer du JS)
        csp = pN.request.get(CFG['real'] + '/').headers.get('content-security-policy', '')
        assert "frame-src 'self' https://www.youtube-nocookie.com" in csp, csp
        for s in api(pN, 'GET', B() + '/sessions/live')['body']['items']:
            api(pN, 'POST', f"{B()}/sessions/{s['id']}/end", {})
        api(pN, 'POST', B() + '/musique/youtube', {'action': 'hide'})
        plan = api(pN, 'POST', B() + '/scenes', {'title': 'Soirée en musique', 'scenes': [{'title': 'Le marché aux épices'}]})
        assert plan['status'] in (200, 201), plan
        plan = plan['body']
        # le lien YouTube se colle dans l'éditeur de la scène
        view(pN, 'scenes/' + plan['id'])
        pN.wait_for_selector('[data-a="sc-edit"]', timeout=10000)
        pN.locator('[data-a="sc-edit"]').first.click()
        pN.wait_for_selector('.sc-scenef [name="music"]', timeout=8000)
        assert 'Musique de la scène' in pN.inner_text('.sc-scenef [data-key="sc-music"]')
        pN.fill('.sc-scenef [name="music"]', 'pas un lien')
        pN.click('dialog[open] [data-ok]')
        pN.wait_for_function("/Lien de musique invalide/.test(document.querySelector('.sc-scenef .form-err')?.textContent || '')", timeout=5000)
        pN.fill('.sc-scenef [name="music"]', f'https://www.youtube.com/watch?v={VIDEO}')
        pN.check('.sc-scenef [name="musicAuto"]')
        snap(pN, 'scene_music_1366_fr')
        pN.click('dialog[open] [data-ok]')
        pN.wait_for_selector('dialog[open] .sc-scenef', state='detached', timeout=8000)
        settle(pN, 400)
        got = api(pN, 'GET', f"{B()}/scenes/{plan['id']}")['body']
        mu = got['scenes'][0]['music']
        assert mu['kind'] == 'youtube' and mu['video'] == VIDEO and mu['auto'] is True, mu
        # l'écran de table, en anglais, avec sa fausse page du lecteur
        tok = api(pN, 'POST', B() + '/display-tokens', {'label': 'Musique'})['body']
        brT = launch_offline(b)
        cT, tv = new_page(brT, w=1280, h=720, real=True, lang='en', hash='#/tv/' + tok['token'])
        seen = guard_network(cT)
        tv.goto(f"{CFG['real']}/?e2e=1#/tv/{tok['token']}")
        tv.wait_for_selector('.tv', timeout=10000)
        settle(tv, 600)
        assert tv.locator('#gdg-yt').count() == 0
        # la scène commence : la vidéo part toute seule sur l'écran
        r = api(pN, 'POST', f"{B()}/scenes/{plan['id']}/ops", {'op': 'start', 'args': {'scene': plan['scenes'][0]['id']}})
        assert r['status'] == 200, r
        tv.wait_for_selector('#gdg-yt iframe', timeout=10000)
        src = tv.get_attribute('#gdg-yt iframe', 'src')
        assert src.startswith(f'https://www.youtube-nocookie.com/embed/{VIDEO}?') and 'enablejsapi=1' in src and 'origin=' in src, src
        assert tv.get_attribute('#gdg-yt', 'data-corner') == 'br'
        bb = tv.locator('#gdg-yt iframe').bounding_box()
        assert bb['width'] >= 200 and bb['height'] >= 200 and bb['x'] + bb['width'] <= 1280 and bb['y'] + bb['height'] <= 720, bb
        assert bb['x'] > 640 and bb['y'] > 360, bb  # coin en bas à droite
        assert tv.evaluate("getComputedStyle(document.getElementById('gdg-yt')).visibility") == 'visible'
        assert tv.evaluate("getComputedStyle(document.getElementById('gdg-yt')).display") != 'none'
        tv.wait_for_function("() => { const f = Array.from(document.querySelectorAll('#gdg-yt iframe')); return f.length === 1; }", timeout=4000)
        settle(tv, 1200)
        cmds = yt_cmds(tv)
        assert any(c.get('event') == 'listening' for c in cmds), cmds
        assert any(c.get('func') == 'playVideo' for c in cmds), cmds
        # aucun texte français sur l'écran anglais (titre du cadre compris)
        assert tv.get_attribute('#gdg-yt iframe', 'title') == 'YouTube video chosen by the GM'
        snap(tv, 'tv_youtube_1280_en')
        # la régie la commande : pause, coin, retrait
        view(pN, 'ecran-mj')
        box = '.mj-p-regie [data-key="mu-sec"]'
        pN.wait_for_selector(f'{box} [data-key="mu-yt-ctl"]', timeout=10000)
        assert 'Sur l’écran de table' in pN.inner_text(f'{box} [data-key="mu-yt"]')
        assert pN.locator('[data-a="mu-scene"]').count() >= 1, 'bouton Musique de la scène en cours absent'
        pN.click(f'{box} [data-a="mu-yt"][data-cmd="pause"]')
        settle(tv, 1500)
        assert any(c.get('func') == 'pauseVideo' for c in yt_cmds(tv)), yt_cmds(tv)
        pN.locator(f'{box} [data-a="mu-yt-corner"][value="tl"]').check()
        tv.wait_for_function("document.getElementById('gdg-yt')?.dataset.corner === 'tl'", timeout=8000)
        bb = tv.locator('#gdg-yt iframe').bounding_box()
        assert bb['x'] < 640 and bb['y'] < 360 and bb['width'] >= 200, bb
        no_overflow(pN, 'régie YouTube 1366')
        snap(pN, 'regie_youtube_1366_fr')
        pN.click(f'{box} [data-a="mu-yt"][data-cmd="hide"]')
        tv.wait_for_selector('#gdg-yt', state='detached', timeout=8000)
        assert seen['player'] and not seen['other'], seen
        clean(pN); clean(tv)
        assert_clean(pN, 'MJ'); assert_clean(tv, 'écran de table')
    finally:
        if tok:
            api(pN, 'DELETE', f"{B()}/display-tokens/{tok['ref']}")
        for s in api(pN, 'GET', B() + '/sessions/live')['body']['items']:
            api(pN, 'POST', f"{B()}/sessions/{s['id']}/end", {})
        if cT:
            cT.close()
        if brT:
            brT.close()
        cN.close()

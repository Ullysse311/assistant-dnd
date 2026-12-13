# -*- coding: utf-8 -*-
"""Couverture de campagne, livre feuilletable et transitions de voyage (3.2, lot 9, chantier couverture-livre ; vrai
serveur : run.py --real).
1. Couverture (VP10) : FR au téléphone, EN au PC, titre, fond = carte publiée seulement (jamais la carte « MJ » : QA5),
   session en cours puis compte à rebours de la prochaine session, frise des lignes publiées (jamais « au MJ »),
   boutons de l'accueil gardés, animations réduites, contraste, débordement.
2. Connexion mise en scène : le livre s'ouvre en mouvement complet (animation jouée), rien avec les animations réduites.
3. Livre feuilleté (VP13) : pages qui tournent au clavier (flèches, Début, Fin) et au doigt (glisser), sommaire,
   chapitres numérotés avec enluminure, « Lire d'un trait », export PDF dont le texte a les chapitres (pdftotext).
4. Voyage (VP44) : hall → campagne avec la transition de voyage ; chargement lent simulé (> 0,4 s : runes et citation),
   puis rapide (rien).
Captures : avant (version 3.1, à lancer sur main avec COUV_PHASE=avant) et après, téléphone 390 px et PC 1366 px, une
famille claire (Registre) et une sombre (Forge)."""
import os
import re, subprocess, tempfile, time
from lib import test, new_page, settle, go, shot, no_overflow, low_contrast, PASSWORD

PHASE = os.environ.get('COUV_PHASE', 'apres')

ART_JS = """async ([kind, name, vis]) => {
  const c = document.createElement('canvas'); c.width = 1280; c.height = 800; const g = c.getContext('2d');
  if (kind === 'region') {
    const bg = g.createLinearGradient(0, 0, 1280, 800); bg.addColorStop(0, '#c9b48a'); bg.addColorStop(1, '#8f7a52'); g.fillStyle = bg; g.fillRect(0, 0, 1280, 800);
    g.fillStyle = '#4f6b3a'; for (const [x, y, r] of [[300, 260, 160], [520, 520, 210], [980, 300, 190], [860, 640, 120]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
    g.strokeStyle = '#2f5d7c'; g.lineWidth = 14; g.beginPath(); g.moveTo(0, 420); g.bezierCurveTo(400, 300, 700, 700, 1280, 520); g.stroke();
  } else {
    g.fillStyle = '#b0302a'; g.fillRect(0, 0, 1280, 800); g.fillStyle = '#fff'; g.font = 'bold 120px sans-serif'; g.fillText('SECRET', 300, 450);
  }
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const fd = new FormData(); fd.append('file', blob, name + '.png'); fd.append('name', name); fd.append('visibility', vis || 'group');
  const cid = location.hash.split('/')[2];
  const r = await fetch('/api/campaigns/' + cid + '/assets', { method: 'POST', credentials: 'same-origin', headers: { 'X-Grimoire': '1' }, body: fd });
  return (await r.json()).id;
}"""


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def open_as(b, user, w=390, h=844, lang='fr', reduced=True, scheme='light', touch=False, query=''):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang, reduced=reduced, scheme=scheme, touch=touch, query=query)
    p.wait_for_selector('form[data-form="login"]')
    p.fill('#f-username', user); p.fill('#f-password', PASSWORD)
    p.click('form[data-form="login"] button[type="submit"]')
    p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=10000)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    settle(p, 600)
    return ctx, p


def cid_of(p):
    return p.evaluate("location.hash.split('/')[2]")


def in_days(n):
    import datetime
    return (datetime.date.today() + datetime.timedelta(days=n)).isoformat()


def prepare(b):
    """Le MJ (noah) planifie la prochaine soirée, publie une carte de région et garde une carte secrète."""
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    cid = cid_of(pN)
    B = f'/api/campaigns/{cid}'
    api(pN, 'POST', f'{B}/entries', {'type': 'session', 'title': 'Session 3 — Le gué de Hamlin', 'visibility': 'group', 'data': {'status': 'planned', 'date': in_days(6), 'time': '20:30'}})
    img = pN.evaluate(ART_JS, ['region', 'cote-des-epees', 'group'])
    api(pN, 'POST', f'{B}/entries', {'type': 'map', 'title': 'Côte des Épées', 'visibility': 'group', 'data': {'image': img, 'level': 'region'}})
    secret = pN.evaluate(ART_JS, ['secret', 'repaire-secret', 'gm'])
    r = api(pN, 'POST', f'{B}/entries', {'type': 'map', 'title': 'Repaire secret', 'visibility': 'gm', 'data': {'image': secret, 'level': 'region'}})
    cN.close()
    return {'cid': cid, 'map': img, 'secret': secret, 'secretMap': (r['body'] or {}).get('id')}


def snap(p, name):
    return shot(p, f'couv_{PHASE}_{name}')


@test('couverture-livre · captures avant/après (390 et 1366, Registre et Forge, connexion, accueil, livre, hall)', real=True)
def t_captures(b):
    prepare(b)
    # connexion (avant d'ouvrir une session)
    for w, h in ((390, 844), (1366, 900)):
        ctx, p = new_page(b, w=w, h=h, real=True, lang='fr')
        p.wait_for_selector('form[data-form="login"]'); settle(p, 400)
        snap(p, f'connexion_{w}')
        ctx.close()
    for theme in ('registre', 'forge'):
        for w, h in ((390, 844), (1366, 900)):
            ctx, p = open_as(b, 'remy', w=w, h=h, lang='fr')
            p.evaluate('(t) => window.__GDG.prefs.setUserPrefs({ theme: t })', theme); settle(p, 600)
            cid = cid_of(p)
            go(p, f'#/c/{cid}'); p.wait_for_selector('.view-dashboard', timeout=10000); settle(p, 1200)
            snap(p, f'accueil_{theme}_{w}')
            go(p, f'#/c/{cid}/livre'); p.wait_for_selector('.view-livre .ou-book, .view-livre .lv-livre', timeout=12000); settle(p, 900)
            snap(p, f'livre_{theme}_{w}')
            if w == 1366:
                go(p, '#/campaigns'); settle(p, 900)
                snap(p, f'hall_{theme}_{w}')
            ctx.close()


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


@test('couverture-livre · accueil en couverture (FR 390, EN 1366), fond publié seulement, session en cours puis compte à rebours, frise publiée', real=True)
def t_couverture(b):
    D = prepare(b)
    cid, B = D['cid'], f"/api/campaigns/{D['cid']}"
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    # une ligne « au MJ » dans le fil de la session en cours : jamais sur la couverture
    live = api(pN, 'GET', f'{B}/sessions/live')['body']['items'][0]
    api(pN, 'POST', f"{B}/sessions/{live['id']}/feed", {'body': 'CANARI-couv le crabe est un espion', 'kind': 'note', 'visibility': 'gm'})
    api(pN, 'POST', f"{B}/sessions/{live['id']}/feed", {'body': 'Le crabe géant recule dans les vagues.', 'kind': 'note'})
    # ---- remy, français, téléphone
    cR, pR = open_as(b, 'remy', w=390, h=844, lang='fr')
    go(pR, f'#/c/{cid}'); pR.wait_for_selector('.couv .couv-frise li', timeout=10000); settle(pR, 500)
    assert pR.inner_text('.couv h1').strip() == 'Mages de Toulouse'
    src = pR.get_attribute('.couv-img', 'src')
    assert D['map'] in src and D['secret'] not in src, src
    html = pR.inner_html('#view')
    assert 'CANARI' not in html and D['secret'] not in html, 'rien de non publié sur la couverture'
    assert 'Session en cours' in pR.inner_text('.couv-next'), pR.inner_text('.couv-next')
    frise = pR.inner_text('.couv-frise')
    assert 'Le crabe géant recule' in frise, frise
    # remy n’a pas encore composé son tableau de bord et n’est pas à la table ce soir : pas de bouton d’en-tête (comme sur main)
    assert pR.locator('.couv-frise-w a[href*="/livre"], .couv-frise-w [data-a]').count() >= 1, 'le livre s’ouvre depuis la frise'
    assert pR.locator('.couv-cit').count() == 1
    # citation retenue pour le chargement suivant (VP44)
    assert 'mush' in (pR.evaluate("localStorage.getItem('gdg.citation')") or '')
    no_overflow(pR, 'couverture 390')
    bad = low_contrast(pR, '.couv')
    assert not bad, f'contraste : {bad[:4]}'
    shot(pR, 'couv_accueil_fr_390')
    clean(pR); assert not pR.errors, pR.errors[:3]
    # ---- fin de la session en cours : le compte à rebours de la prochaine session
    api(pN, 'POST', f"{B}/sessions/{live['id']}/end", {})
    cS, pS = open_as(b, 'sarah', w=1366, h=900, lang='en')
    go(pS, f'#/c/{cid}'); pS.wait_for_selector('.couv [data-rebours]', timeout=10000); settle(pS, 400)
    nxt = pS.inner_text('.couv-next')
    assert 'Next session' in nxt and 'Le gué de Hamlin' in nxt, nxt
    assert re.search(r'In (5|6) d \d+ h', nxt), nxt
    assert not re.search(r'[éèàùç]|Prochaine|Derniers', pS.inner_text('.couv .couv-next-k') + pS.inner_text('.couv-frise-h')), 'anglais sans français'
    no_overflow(pS, 'couverture 1366 en')
    shot(pS, 'couv_accueil_en_1366')
    clean(pS); assert not pS.errors, pS.errors[:3]
    for c in (cN, cR, cS):
        c.close()


@test('couverture-livre · connexion mise en scène (le livre s’ouvre en mouvement complet, rien avec les animations réduites)', real=True)
def t_connexion(b):
    for reduced, attendu in ((False, 'ouvert'), (True, 'fixe')):
        ctx, p = new_page(b, w=390, h=844, real=True, lang='fr', reduced=reduced)
        p.wait_for_selector('form[data-form="login"]')
        p.fill('#f-username', 'remy'); p.fill('#f-password', PASSWORD)
        p.click('form[data-form="login"] button[type="submit"]')
        p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=10000)
        livre = p.evaluate('window.__gdgLivre')
        assert livre and livre['mode'] == attendu, (reduced, livre)
        ctx.close()


@test('couverture-livre · livre feuilleté au clavier et au doigt, chapitres et enluminures, lire d’un trait, export PDF avec les chapitres', real=True)
def t_livre(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    cid = cid_of(pN)
    B = f'/api/campaigns/{cid}'
    # la session en cours des données de démo (déjà finie si le scénario de l'accueil est passé avant) : un chapitre de plus
    for live in api(pN, 'GET', f'{B}/sessions/live')['body']['items']:
        api(pN, 'PATCH', f"{B}/entries/{live['id']}", {'body': 'Les aventuriers débarquent sur la plage au petit matin. ' * 4, 'visibility': 'group'})
        api(pN, 'POST', f"{B}/sessions/{live['id']}/end", {})
    s2 = api(pN, 'POST', f'{B}/entries', {'type': 'session', 'title': 'Session 3 — Le gué', 'visibility': 'group', 'body': 'Le gué était gardé par un troll fatigué.', 'data': {'status': 'ended', 'date': in_days(-1)}})['body']
    cN.close()
    # ---- remy, PC : clavier
    cR, p = open_as(b, 'remy', w=1366, h=900, lang='fr')
    go(p, f'#/c/{cid}/livre'); p.wait_for_selector('.lv-livre[data-mode="flip"] .lv-pages', timeout=12000); settle(p, 600)
    n = p.locator('.lv-pages .lv-page').count()
    assert n >= 6, n
    assert p.inner_text('[data-lv-pos]').strip() == f'Page 1 sur {n}'
    assert p.locator('.lv-chap .lv-enlu').count() >= 2, 'enluminure par chapitre'
    assert 'Chapitre 1' in p.inner_text('.lv-chap >> nth=0')
    # le texte reste un document lisible dans l'ordre (couverture, sommaire, chapitres)
    txt = p.inner_text('.ou-book')
    assert txt.index('Mages de Toulouse') < txt.index('Sommaire') < txt.index('Session 3 — Le gué'), txt[:200]
    p.focus('.lv-pages'); p.keyboard.press('ArrowRight'); settle(p, 700)
    assert p.inner_text('[data-lv-pos]').strip() == f'Page 2 sur {n}'
    p.keyboard.press('End'); settle(p, 900)
    assert p.inner_text('[data-lv-pos]').strip() == f'Page {n} sur {n}'
    assert p.locator('[data-a="lv-turn"][data-dir="next"]').is_disabled()
    p.keyboard.press('Home'); settle(p, 900)
    assert p.inner_text('[data-lv-pos]').strip() == f'Page 1 sur {n}'
    # sommaire → chapitre
    p.keyboard.press('ArrowRight'); settle(p, 700)
    p.click(f'.ou-toc [data-id="ou-b-{s2["id"]}"]'); settle(p, 900)
    i = p.evaluate(f"[...document.querySelectorAll('.lv-pages .lv-page')].findIndex((x) => x.id === 'ou-b-{s2['id']}')")
    assert p.inner_text('[data-lv-pos]').strip() == f'Page {i + 1} sur {n}'
    no_overflow(p, 'livre 1366')
    shot(p, 'couv_livre_flip_1366')
    # lire d'un trait : le document continu
    p.click('[data-a="lv-mode"][data-mode="read"]'); settle(p, 400)
    assert p.get_attribute('.lv-livre', 'data-mode') == 'read' and p.locator('.lv-nav').count() == 0
    # export PDF : le texte a les chapitres
    p.emulate_media(media='print'); settle(p, 300)
    pdf = os.path.join(tempfile.mkdtemp(), 'livre.pdf')
    p.pdf(path=pdf)
    p.emulate_media(media='screen')
    out = subprocess.run(['pdftotext', '-layout', pdf, '-'], capture_output=True, text=True, timeout=30).stdout
    for want in ('Mages de Toulouse', 'Sommaire', 'Chapitre 1', 'Chapitre 2', 'Session 3 — Le gué', 'CC-BY-4.0'):
        assert want in out, (want, out[:400])
    pages = subprocess.run(['pdfinfo', pdf], capture_output=True, text=True).stdout
    assert int(re.search(r'Pages:\s+(\d+)', pages).group(1)) >= 4, pages
    clean(p); assert not p.errors, p.errors[:3]
    cR.close()
    # ---- téléphone : glisser
    cT, t = open_as(b, 'remy', w=390, h=844, lang='fr', touch=True)
    go(t, f'#/c/{cid}/livre'); t.wait_for_selector('.lv-pages', timeout=12000); settle(t, 600)
    x, y, w, h = t.evaluate("(() => { const r = document.querySelector('.lv-pages').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()")
    # vrai geste de glisser au doigt (Input.dispatchTouchEvent, comme test_gestes_panneaux : Chrome en tire le défilement
    # natif) ; le défilement accroché fait le reste
    cdp = cT.new_cdp_session(t)

    def doigt(kind, px=None, py=None):
        pts = [] if kind == 'touchEnd' else [{'x': px, 'y': py, 'id': 1, 'radiusX': 4, 'radiusY': 4, 'force': 1}]
        cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': pts})
    x0, y0, x1 = x + w * 0.85, y + min(h * 0.4, 300), x + w * 0.2
    doigt('touchStart', x0, y0)
    for k in range(1, 13):
        t.wait_for_timeout(16); doigt('touchMove', x0 + (x1 - x0) * k / 12, y0)
    t.wait_for_timeout(16); doigt('touchEnd')
    settle(t, 900)
    assert t.inner_text('[data-lv-pos]').strip().startswith('Page 2 '), t.inner_text('[data-lv-pos]')
    no_overflow(t, 'livre 390')
    shot(t, 'couv_livre_flip_390')
    cT.close()


@test('couverture-livre · voyage : hall → campagne avec la transition de voyage ; chargement lent (runes, citation) puis rapide (rien)', real=True)
def t_voyage(b):
    D = prepare(b)
    cid = D['cid']
    # sans service worker : sinon il sert app.js de son cache et le retard simulé plus bas ne passerait pas par page.route
    ctx, p = open_as(b, 'remy', w=1366, h=900, lang='fr', reduced=False, query='?nosw=1')
    go(p, f'#/c/{cid}'); p.wait_for_selector('.couv h1', timeout=10000); settle(p, 600)
    assert p.evaluate("localStorage.getItem('gdg.citation')"), 'citation retenue'
    # le hall puis la campagne : data-vt-voyage posé pendant la transition, la carte et la couverture ont le même data-vt
    go(p, '#/campaigns'); p.wait_for_selector(f'a.ccard[data-vt="camp-{cid}"]', timeout=8000); settle(p, 600)
    p.evaluate("""() => { window.__voyage = []; new MutationObserver(() => { if (document.documentElement.dataset.vtVoyage) window.__voyage.push(document.documentElement.dataset.vt); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-vt-voyage'] }); }""")
    p.click(f'a.ccard[data-vt="camp-{cid}"]')
    p.wait_for_selector(f'.couv[data-vt="camp-{cid}"]', timeout=10000); settle(p, 900)
    assert p.evaluate('window.__voyage') == ['normal'], p.evaluate('window.__voyage')
    assert p.evaluate('document.documentElement.dataset.vtVoyage') is None, 'retiré à la fin'
    # chargement lent simulé : le socle (app.js) retenu tant que le test ne le libère pas → runes puis citation, avant que
    # l'appli ne dessine (rechargement complet : un goto vers la même adresse ne changerait que l'ancre)
    APP = re.compile(r'.*/dist/app\.js(\?.*)?$')
    retenus = []
    p.route(APP, lambda r: retenus.append(r))
    p.reload(wait_until='commit')
    p.wait_for_function('!!window.__gdgRunes', timeout=5000)
    runes = p.evaluate('window.__gdgRunes')
    assert runes['citation'] and not runes['fixe'], runes
    assert 'mush' in p.inner_text('#amorce .gdg-cit')
    assert p.locator('#amorce .gdg-runes svg').count() == 5
    p.wait_for_timeout(1400)  # les runes se tracent (le socle est toujours retenu)
    shot(p, 'couv_chargement_lent_1366')
    for r in retenus:
        r.continue_()
    p.unroute(APP)
    p.wait_for_selector('.couv h1', timeout=15000)
    assert p.locator('.gdg-runes').count() == 0, 'les runes partent avec le premier écran'
    # chargement rapide : rien. Le moment du premier écran de l'appli est relevé dès le début de la page : s'il arrive avant
    # 0,4 s, ni runes ni citation (sur une machine chargée il peut arriver plus tard : alors seulement les runes ont le droit)
    p.add_init_script("""window.__premier = 0; new MutationObserver(() => { if (!window.__premier && document.querySelector('#view > .view')) window.__premier = performance.now(); }).observe(document, { subtree: true, childList: true });""")
    vus = []
    for _ in range(3):
        p.reload()
        p.wait_for_selector('.couv h1', timeout=15000); settle(p, 300)
        premier, runes = p.evaluate('window.__premier'), p.evaluate('window.__gdgRunes || null')
        vus.append((round(premier), bool(runes)))
        if premier and premier < 400:
            assert not runes, f'premier écran à {premier:.0f} ms : rien ne doit s’afficher'
        if runes:
            assert premier >= 400, (premier, runes)
    assert any(pr < 400 and not r for pr, r in vus), f'au moins un chargement rapide sans runes : {vus}'
    ctx.close()

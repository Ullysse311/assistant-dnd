# -*- coding: utf-8 -*-
"""Dés 3D et grands moments (3.0, lot 4 : VP4, VP23, VP30, VP36 ; vrai serveur : run.py --real).
1. Un jet public de julien roule en 3D chez lui, chez sarah (« Voir rouler les dés des autres ») et sur l'écran de table
   (1920×1080) : même graine que celle tirée par le serveur, même face en haut de chaque dé que la valeur du serveur.
2. Repli dessiné : animations réduites (réglage de l'appareil) ou appareil sans WebGL 2 : aucun dé 3D, les dés dessinés,
   le résultat tout de suite ; l'apparence des dés le dit.
3. Signature du critique : julien choisit « Givre » dans l'apparence des dés ; sous le hasard de test (serveur à part,
   GRIMOIRE_TEST_GRAINE=36 : le premier d20 tiré est un 20), son d20 public fait un coup critique : grand moment au givre
   chez lui et chez sarah ; aperçu de la signature depuis les réglages.
4. Chiffres flottants : le MJ blesse puis soigne un gobelin aux PV visibles (−7, +3 en vert, chez le MJ et chez julien) ;
   un ogre aux PV cachés ne trahit rien chez julien.
5. Ralenti du soir : le MJ choisit un jet public d'une étoile ; la ligne du fil de la session propose « Revoir au ralenti » ;
   julien rejoue : trois angles, même graine, même face ; « Passer » arrête ; téléphone FR 390 et PC EN 1366."""
import atexit, os, shutil, socket, subprocess, tempfile, time, urllib.request
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, set_prefs, ROOT, PASSWORD, CFG

CID = {}
OUT = os.path.join(tempfile.gettempdir(), 'ws-des-3d-shots')
os.makedirs(OUT, exist_ok=True)


def snap(p, name, full=False):
    path = shot(p, 'des3d_' + name, full_page=full)
    try:
        shutil.copy(path, os.path.join(OUT, 'des3d_' + name + '.png'))
    except OSError:
        pass


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


def open_as(b, user, w=390, h=844, lang='fr', reduced=False, init=None):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang, reduced=reduced)
    if init:
        ctx.add_init_script(init)
        p.reload(); p.wait_for_selector('body.ready', timeout=15000)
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


def to_group(p):
    """Visibilité « Groupe » de l'écran Dés (la question « Publier au groupe ? » déjà vue : testée ailleurs)."""
    set_prefs(p, groupOk=True)
    p.click('label:has(input[name="ds-vis"][value="group"])')
    settle(p, 400)


def journal(p):
    return p.evaluate("window.__des3d ? window.__des3d.journal() : []")


def wait_landed(p, roll_id, timeout=15000):
    p.wait_for_function("(id) => !!window.__des3d && window.__des3d.journal().some((j) => j.id === id)", arg=roll_id, timeout=timeout)
    return next(j for j in journal(p) if j['id'] == roll_id)


def faces_of(result):
    """Valeurs que la 3D doit montrer : chaque dé du jet (les dés écartés compris), dans l'ordre du moteur."""
    return [f['v'] for f in result.get('faces', [])]


# ------------------------------------------------------------------------------------------------ 1
@test('dés 3D · même jet chez deux joueurs et sur l’écran de table : même graine, même face que le serveur', real=True)
def t_same(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    cJ, pJ = open_as(b, 'julien')
    cS, pS = open_as(b, 'sarah', w=1366, h=900, lang='en')
    tok = None
    try:
        api(pS, 'PATCH', '/api/me', {'prefs': {'diceOthers': True}})
        pS.reload(); pS.wait_for_selector('body.ready'); settle(pS, 600)
        r = api(pN, 'PATCH', B(), {'settings': {'tvDice': {'show': True, 'combatOnly': False, 'duration': 10, 'size': 'm'}}})
        assert r['status'] == 200, r
        tok = api(pN, 'POST', B() + '/display-tokens', {'label': 'Dés 3D'})['body']
        ctv, tv = new_page(b, w=1920, h=1080, real=True, lang='fr', hash='#/tv/' + tok['token'], reduced=False)
        tv.wait_for_selector('.tv', timeout=10000); settle(tv, 800)
        view(pJ, 'des')
        to_group(pJ)
        pJ.fill('#ds-expr', '1d20+2d6+1d8')
        with pJ.expect_response(lambda res: res.url.endswith('/dice') and res.request.method == 'POST') as resp:
            pJ.click('form[data-form="ds-expr"] button[type="submit"]')
        roll = resp.value.json()
        seed = roll['result']['seed']
        expected = faces_of(roll['result'])
        assert isinstance(seed, int) and seed > 0, roll['result']
        # pendant le roulement : la carte du résultat attend les dés (ni total ni dés dessinés)
        pJ.wait_for_selector('.so-result[data-d3="roule"]', timeout=5000)
        # la carte passe à « roule » dès le jet ; la scène 3D est posée après le chargement du module des dés (import à
        # la demande) : on l'attend au lieu de la compter tout de suite (échec relevé sous la charge de la machine)
        pJ.wait_for_selector('canvas.d3-scene', state='attached', timeout=5000)
        assert pJ.locator('canvas.d3-scene').count() == 1
        snap(pJ, 'roule_390')
        jj = wait_landed(pJ, roll['id'])
        assert jj['seed'] == seed, (jj, seed)
        assert jj['attendu'] == expected and jj['lu'] == expected, (jj, expected)
        pJ.wait_for_selector('.so-result[data-d3="pose"]', timeout=5000)
        assert str(roll['result']['total']) in pJ.inner_text('.so-result')
        # chez sarah (jets des autres) et sur l'écran de table : même graine, mêmes faces lues
        js = wait_landed(pS, roll['id'])
        assert js['seed'] == seed and js['lu'] == expected, js
        jt = wait_landed(tv, roll['id'])
        assert jt['seed'] == seed and jt['lu'] == expected, jt
        tv.wait_for_selector(f'.tvd-card[data-id="{roll["id"]}"].dz-landed', timeout=6000)
        settle(tv, 300)
        snap(tv, 'tv_1920')
        no_overflow(pJ, 'dés 390')
        for p, label in ((pJ, 'julien'), (pS, 'sarah'), (tv, 'tv')):
            clean(p); assert_clean(p, label)
        ctv.close()
    finally:
        if tok:
            api(pN, 'DELETE', f"{B()}/display-tokens/{tok['ref']}")
        api(pS, 'PATCH', '/api/me', {'prefs': {'diceOthers': False}})
        for c in (cN, cJ, cS):
            c.close()


# ------------------------------------------------------------------------------------------------ 2
@test('dés 3D · repli dessiné : animations réduites ou appareil sans WebGL 2, résultat tout de suite', real=True)
def t_fallback(b):
    cR, pR = open_as(b, 'julien', reduced=True)
    cW, pW = open_as(b, 'sarah', w=1366, h=900, lang='en', init='delete window.WebGL2RenderingContext;')
    try:
        for p, label in ((pR, 'réduites'), (pW, 'sans webgl2')):
            view(p, 'des')
            p.click('.so-dice [data-e="1d20"]')
            p.wait_for_selector('.so-result .dz-die', timeout=5000)
            settle(p, 400)
            assert p.locator('.so-result[data-d3="roule"]').count() == 0, label
            assert p.evaluate("!document.querySelector('canvas.d3-scene') || getComputedStyle(document.querySelector('canvas.d3-scene')).display === 'none'"), label
            assert journal(p) == [], label
            assert p.locator('.so-result .so-total, .so-result .num').count() >= 1
        # l'apparence des dés dit pourquoi (sans WebGL 2 : la case est grisée ; animations réduites : le motif)
        go(pW, f"#/c/{CID['id']}/settings/des"); settle(pW, 800)
        assert pW.locator('input[data-k="dice3d"][disabled]').count() == 1
        assert 'WebGL 2' in pW.inner_text('#view')
        go(pR, f"#/c/{CID['id']}/settings/des"); settle(pR, 800)
        assert 'Animations réduites' in pR.inner_text('#view')
        snap(pR, 'reglages_reduites_390', full=True)
        for p, label in ((pR, 'réduites'), (pW, 'sans webgl2')):
            clean(p); assert_clean(p, label)
    finally:
        cR.close(); cW.close()


# ------------------------------------------------------------------------------------------------ 3
def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close(); return port


class SeededServer:
    """Serveur à part sous le hasard de test (GRIMOIRE_TEST_GRAINE) : le premier d20 tiré est connu d'avance."""
    def __init__(self, seed):
        self.data = tempfile.mkdtemp(prefix='gdg-e2e-d3-')
        self.port = free_port()
        self.url = f'http://127.0.0.1:{self.port}'
        import __main__
        dist = os.environ.get('GDG_DIST') or getattr(__main__, 'DIST', '') or ''
        self.env = {**os.environ, 'DATA_DIR': self.data, 'LOG_LEVEL': 'warn', 'LOGIN_RATE_LIMIT': '1000', 'ALERTS': '0', 'TRUST_PROXY': '0',
                    'PORT': str(self.port), 'BASE_URL': self.url, **({'WEB_DIST': dist} if dist else {})}
        subprocess.run(['node', 'scripts/dev-seed.mjs', '--reset'], cwd=ROOT, env=self.env, check=True, capture_output=True)
        self.proc = subprocess.Popen(['node', 'server/index.js'], cwd=ROOT, env={**self.env, 'GRIMOIRE_TEST_GRAINE': str(seed)}, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        atexit.register(self.close)
        for _ in range(120):
            try:
                urllib.request.urlopen(self.url + '/api/health', timeout=1)
                return
            except Exception:  # noqa: BLE001
                if self.proc.poll() is not None:
                    break
                time.sleep(0.15)
        self.close()
        raise AssertionError('serveur du hasard de test absent')

    def open_as(self, b, user, **kw):
        old = CFG['real']
        CFG['real'] = self.url
        try:
            return open_as(b, user, **kw)
        finally:
            CFG['real'] = old

    def close(self):
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        self.proc = None
        shutil.rmtree(self.data, ignore_errors=True)


@test('critique signature · « Givre » choisi dans l’apparence des dés ; 20 naturel forcé (hasard de test) : grand moment chez le lanceur et chez les autres', real=True)
def t_signature(b):
    srv = SeededServer(36)
    try:
        cJ, pJ = srv.open_as(b, 'julien')
        cS, pS = srv.open_as(b, 'sarah', w=1366, h=900, lang='en')
        api(pS, 'PATCH', '/api/me', {'prefs': {'diceOthers': True}})
        pS.reload(); pS.wait_for_selector('body.ready'); settle(pS, 600)
        # choix de la signature (enregistré dans l'apparence des dés, côté serveur)
        go(pJ, f"#/c/{CID['id']}/settings/des"); settle(pJ, 800)
        pJ.click('label.dz-sig[data-key="d3s-frost"]')
        settle(pJ, 800)
        me = api(pJ, 'GET', '/api/me')['body']
        look = (me.get('prefs') or me.get('user', {}).get('prefs') or {}).get('diceLook') or {}
        assert look.get('sig') == 'frost', me.get('prefs')
        # aperçu depuis les réglages : la signature, sans compter dans la règle « un grand moment par minute »
        pJ.click('[data-a="d3-preview"]:not([data-f])')
        pJ.wait_for_selector('.d3-moment[data-sig="frost"]', timeout=5000)
        snap(pJ, 'apercu_givre_390')
        pJ.keyboard.press('Escape')
        pJ.wait_for_selector('.d3-moment', state='detached', timeout=5000)
        assert pJ.evaluate("localStorage.getItem('gdg.moment.at')") is None
        # le d20 public : premier tirage du hasard de test = 20 naturel
        view(pJ, 'des')
        to_group(pJ)
        with pJ.expect_response(lambda res: res.url.endswith('/dice') and res.request.method == 'POST') as resp:
            pJ.click('.so-dice [data-e="1d20"]')
        roll = resp.value.json()
        assert roll['result']['total'] == 20 and roll['result'].get('crit'), roll['result']
        pJ.wait_for_selector('.d3-moment[data-sig="frost"]', timeout=15000)
        snap(pJ, 'critique_givre_390')
        pS.wait_for_selector('.d3-moment[data-sig="frost"]', timeout=15000)
        snap(pS, 'critique_givre_1366_autre')
        # la face posée est bien le 20 du serveur, et le grand moment est compté (un par minute)
        assert wait_landed(pJ, roll['id'])['lu'] == [20]
        # 4.0 (apparences-a) : contrat des gestes signature, le résultat porte le geste du critique et son chiffre
        pJ.wait_for_selector('.so-result[data-geste="critique"].geste-joue .geste-chiffre', state='attached', timeout=8000)
        assert pJ.evaluate("Number(localStorage.getItem('gdg.moment.at')) > 0")
        # une touche passe le grand moment
        pJ.click('.d3-moment')
        pJ.wait_for_selector('.d3-moment', state='detached', timeout=5000)
        for p, label in ((pJ, 'julien'), (pS, 'sarah')):
            clean(p); assert_clean(p, label)
        cJ.close(); cS.close()
    finally:
        srv.close()


# ------------------------------------------------------------------------------------------------ 4
@test('chiffres flottants · dégâts puis soins en combat chez le MJ et le joueur ; PV cachés jamais trahis', real=True)
def t_flottants(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    cJ, pJ = open_as(b, 'julien')
    combat = None
    try:
        cur = api(pN, 'GET', B() + '/combat')['body']
        if cur and cur.get('current'):
            api(pN, 'POST', f"{B()}/combats/{cur['current']['id']}/ops", {'action': 'end'})
        combat = api(pN, 'POST', B() + '/combats', {'name': 'Embuscade', 'combatants': [
            {'name': 'Gobelin', 'kind': 'npc', 'init': 14, 'hp': {'current': 30, 'max': 30}, 'showHp': True},
            {'name': 'Ogre', 'kind': 'npc', 'init': 6, 'hp': {'current': 60, 'max': 60}}]})['body']
        ids = {c['name']: c['id'] for c in combat['order']}
        view(pN, 'combat'); view(pJ, 'combat')

        def op(args):
            cur = api(pN, 'GET', B() + '/combat')['body']['current']
            r = api(pN, 'POST', f"{B()}/combats/{cur['id']}/ops", {'action': 'update', 'args': args, 'ifVersion': cur['version']})
            assert r['status'] == 200, r

        def floats(p):
            return p.evaluate("[...document.querySelectorAll('.fl-flot')].map((e) => ({ cible: e.dataset.cible, v: Number(e.dataset.valeur), cls: e.className, txt: e.textContent }))")

        op({'id': ids['Gobelin'], 'damage': 7, 'log': True})
        for p in (pN, pJ):
            p.wait_for_function("(id) => [...document.querySelectorAll('.fl-flot')].some((e) => e.dataset.cible === id && e.dataset.valeur === '-7')", arg=ids['Gobelin'], timeout=6000)
        f = next(x for x in floats(pJ) if x['cible'] == ids['Gobelin'])
        assert 'fl-degats' in f['cls'] and '−7' in f['txt'], f
        pJ.wait_for_timeout(250); snap(pJ, 'flottant_degats_390')
        pN.wait_for_timeout(2200)
        op({'id': ids['Gobelin'], 'hp': {'current': 26, 'max': 30}, 'log': True})
        pJ.wait_for_function("(id) => [...document.querySelectorAll('.fl-flot.fl-soin')].some((e) => e.dataset.cible === id && e.dataset.valeur === '3')", arg=ids['Gobelin'], timeout=6000)
        color = pJ.evaluate("getComputedStyle(document.querySelector('.fl-flot.fl-soin')).color")
        assert color == 'rgb(70, 196, 111)', color
        # PV cachés (ogre) : chiffre chez le MJ, rien chez le joueur
        pN.wait_for_timeout(2200)
        op({'id': ids['Ogre'], 'damage': 9, 'log': True})
        pN.wait_for_function("(id) => [...document.querySelectorAll('.fl-flot')].some((e) => e.dataset.cible === id)", arg=ids['Ogre'], timeout=6000)
        pJ.wait_for_timeout(1200)
        assert not any(x['cible'] == ids['Ogre'] for x in floats(pJ)), floats(pJ)
        snap(pN, 'flottant_mj_1366')
        for p, label in ((pN, 'noah'), (pJ, 'julien')):
            clean(p); assert_clean(p, label)
    finally:
        if combat:
            api(pN, 'POST', f"{B()}/combats/{combat['id']}/ops", {'action': 'end'})
        cN.close(); cJ.close()


# ------------------------------------------------------------------------------------------------ 5
@test('ralenti du soir · le MJ choisit un jet ; « Revoir au ralenti » depuis le fil : trois angles, même graine, même face', real=True)
def t_ralenti(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    cJ, pJ = open_as(b, 'julien')
    sess = None
    try:
        sess = api(pN, 'POST', B() + '/sessions', {'title': 'Session du ralenti'})['body']
        roll = api(pJ, 'POST', B() + '/dice', {'expr': '1d20+5', 'label': 'Attaque', 'visibility': 'group', 'nature': 'attack'})['body']
        # le MJ choisit le jet d'une étoile dans l'historique (Dés)
        view(pN, 'des')
        pN.click(f'.so-hist [data-a="d3-moment"][data-id="{roll["id"]}"]')
        pN.wait_for_selector(f'.d3-momentscard [data-key="mo-{roll["id"]}"]', timeout=6000)
        assert 'Picked by the GM' in pN.inner_text('.d3-momentscard')
        snap(pN, 'moments_mj_1366')
        # le fil de la session propose le ralenti
        view(pJ, 'session')
        btn = pJ.locator(f'.d3-filralenti[data-id="{roll["id"]}"]')
        btn.wait_for(timeout=8000)
        btn.scroll_into_view_if_needed()
        snap(pJ, 'fil_ralenti_390')
        btn.click()
        pJ.wait_for_selector('.d3-ralenti [data-d3-passer]', timeout=8000)
        assert pJ.locator('.d3-voile').count() == 1
        pJ.wait_for_function("window.__des3d.etat().some((s) => s.pass === 1)", timeout=15000)
        snap(pJ, 'ralenti_cote_390')
        pJ.wait_for_function("window.__des3d.etat().some((s) => s.pass === 2)", timeout=15000)
        snap(pJ, 'ralenti_pres_390')
        j = wait_landed(pJ, roll['id'], timeout=20000)
        assert j['passes'] == 3 and j['seed'] == roll['result']['seed'] and j['lu'] == faces_of(roll['result']), j
        pJ.wait_for_selector('.d3-voile', state='detached', timeout=8000)
        # « Passer » arrête un ralenti tout de suite
        btn.click()
        pJ.wait_for_selector('.d3-ralenti [data-d3-passer]', timeout=8000)
        pJ.click('.d3-ralenti [data-d3-passer]')
        pJ.wait_for_selector('.d3-ralenti', state='detached', timeout=6000)
        # le MJ retire le moment
        api(pN, 'DELETE', f"{B()}/dice/{roll['id']}/moment")
        assert api(pJ, 'GET', B() + '/dice/moments')['body']['chosen'] == []
        for p, label in ((pN, 'noah'), (pJ, 'julien')):
            clean(p); assert_clean(p, label)
    finally:
        if sess:
            api(pN, 'POST', f"{B()}/sessions/{sess['id']}/end", {})
        cN.close(); cJ.close()

# -*- coding: utf-8 -*-
"""Ambiance sonore sur l'écran de table (2.9, M11 ; vrai serveur : run.py --real).
1. Le MJ (noah, anglais, téléphone 390) envoie trois fichiers WAV fabriqués par le test depuis l'écran Ambiance (un faux
   « MP3 » est refusé), crée une ambiance dans la feuille d'édition (fond en boucle + bruitage) ; un joueur (julien) ne
   voit ni l'onglet, ni l'écran, ni les fichiers (403, écran « réservé au MJ ») ; PC 1366 en français (rémy, co-MJ) ;
   anglais sans aucun mot français ; aucun débordement.
2. Écran de table dans un navigateur lancé avec --autoplay-policy=no-user-gesture-required : le MJ lance « Tavern »
   depuis son téléphone, l'écran joue (élément <audio> qui avance, en boucle, volume de la piste) ; bruitage ; pause et
   reprise ; volume général ; fondu enchaîné vers « Forest » ; tout couper ; le pupitre du MJ dit « Sound on ».
   L'écran ne reçoit jamais le nom d'une ambiance ni un fichier qui n'est pas diffusé.
3. Son bloqué tant que personne n'a touché l'écran (règle des navigateurs reproduite : Chrome sans interface l'ignore) :
   l'écran montre « Activer le son » et le MJ voit « Son bloqué » ; un toucher libère le son et l'écran joue ; écran en anglais sans mot français ; pré-écoute
   sur le téléphone du MJ ; panneau « Écran de table » de l'écran du MJ."""
import base64, io, math, os, re, shutil, struct, tempfile, wave
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, PASSWORD, CHROME, CFG, nav_hrefs, _block_fonts

CID = {}
FRENCH = re.compile(r"\b(le|la|les|des|une|pour|avec|réglages|enregistrer|annuler|modifier|ajouter|fichier|fichiers|ambiance|ambiances|"
                    r"fond|bruitage|bruitages|écran|son|activer|lancer|couper|pause|volume général|aucun|aucune|sur|dans)\b|[éèêàùçôîœ]", re.I)
EXEMPT = {'Rémy', 'Mages de Toulouse'}


def snap(p, name, full=False):
    shot(p, 'amb_' + name, full_page=full)


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def status(p, path):
    """Code HTTP d'une lecture faite hors de la page (mêmes témoins) : un refus attendu ne salit pas la console."""
    return p.request.get(CFG['real'] + path, headers={'X-Grimoire': '1'}).status


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'status of 403' not in e and 'status of 400' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


def french_left(p, sel='#view'):
    txt = p.evaluate("""(s) => { const r = document.querySelector(s) || document.body; return r.innerText + ' ' + Array.from(r.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('placeholder') || '')).join(' ') + ' ' + Array.from(document.querySelectorAll('dialog[open]')).map((d) => d.innerText).join(' ') }""", sel)
    for w in EXEMPT:
        txt = txt.replace(w, ' ')
    return sorted(set(txt[max(0, m.start() - 25):m.end() + 25].replace('\n', ' ') for m in FRENCH.finditer(txt)))


def wav(tmp, name, freq, secs, vol=0.3, rate=22050):
    """Petit fichier WAV (sinus, mono 16 bits) fabriqué par le test : aucun son fourni ni téléchargé."""
    path = os.path.join(tmp, name)
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate)
        w.writeframes(b''.join(struct.pack('<h', int(vol * 32767 * math.sin(2 * math.pi * freq * i / rate))) for i in range(int(rate * secs))))
    with open(path, 'wb') as f:
        f.write(buf.getvalue())
    return path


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
    p.wait_for_selector(f'.view-{name}', timeout=10000)
    settle(p, 700)


def launch(b, policy):
    """Navigateur dédié à l'écran de table, avec sa politique de lecture automatique."""
    return b.browser_type.launch(executable_path=CHROME, args=['--no-sandbox', f'--autoplay-policy={policy}'])


# Chrome sans interface (headless) joue le son sans geste, quelle que soit --autoplay-policy (vérifié : AudioContext
# « running » et play() accepté même avec user-gesture-required). Le scénario 3 reproduit donc la règle des navigateurs
# avant le chargement de l'appli : AudioContext suspendu tant qu'un geste ne l'a pas repris, play() refusé sans geste.
GATE = """(() => {
  const Real = window.AudioContext;
  if (!Real) return;
  class Gated extends Real {
    constructor(...a) { super(...a); this.__ok = false; Real.prototype.suspend.call(this); }
    get state() { return this.__ok ? super.state : 'suspended'; }
    resume() {
      if (!navigator.userActivation || !navigator.userActivation.isActive) return Promise.reject(new DOMException('Autoplay blocked', 'NotAllowedError'));
      this.__ok = true;
      return super.resume().then(() => { this.dispatchEvent(new Event('statechange')); });
    }
  }
  window.AudioContext = Gated; window.webkitAudioContext = Gated;
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () { return navigator.userActivation && navigator.userActivation.hasBeenActive ? play.call(this) : Promise.reject(new DOMException('Autoplay blocked', 'NotAllowedError')); };
})();"""


def open_tv_blocked(br, token, w=1280, h=720, lang='fr'):
    """Écran de table dont le navigateur bloque le son tant que personne ne l'a touché (règle reproduite par GATE)."""
    ctx = br.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1, locale='fr-FR' if lang == 'fr' else 'en-GB', reduced_motion='reduce', bypass_csp=True)
    ctx.route(re.compile(r'https://fonts\.(googleapis|gstatic)\.com/.*'), _block_fonts)
    ctx.add_init_script(GATE)
    tv = ctx.new_page()
    tv.errors = []
    tv.on('console', lambda m: tv.errors.append(m.text) if m.type == 'error' and 'favicon' not in m.text else None)
    tv.on('pageerror', lambda e: tv.errors.append('PAGEERROR ' + str(e)))
    tv.goto(f"{CFG['real']}/?e2e=1#/tv/{token}")
    tv.wait_for_selector('body.ready', timeout=15000)
    tv.wait_for_selector('.tv', timeout=10000)
    settle(tv, 600)
    return ctx, tv


def open_tv(br, token, w=1280, h=720, lang='fr'):
    ctx, tv = new_page(br, w=w, h=h, real=True, lang=lang, hash='#/tv/' + token)
    tv.wait_for_selector('.tv', timeout=10000)
    settle(tv, 600)
    return ctx, tv


# état du lecteur de l'écran (conteneur caché #gdg-amb, hors du rendu de la vue)
PLAYER = """(id) => { const box = document.getElementById(id || 'gdg-amb'); if (!box) return null;
  return { state: box.dataset.state || '', master: box.dataset.master || '', paused: box.dataset.paused || '',
    tracks: Array.from(box.querySelectorAll('audio')).map((a) => ({ k: a.dataset.k, kind: a.dataset.kind, vol: a.dataset.vol, src: a.dataset.src, stopping: !!a.dataset.stopping,
      paused: a.paused, t: a.currentTime, loop: a.loop, ready: a.readyState })) }; }"""


def player(p, pid='gdg-amb'):
    return p.evaluate(PLAYER, pid)


def wait_bed_playing(p, src_part=None, pid='gdg-amb', timeout=12000):
    p.wait_for_function("""([id, part]) => { const box = document.getElementById(id); if (!box) return false;
      return Array.from(box.querySelectorAll('audio[data-kind="bed"]:not([data-stopping])')).some((a) => !a.paused && a.currentTime > 0.25 && (!part || a.dataset.src.includes(part))); }""",
                        arg=[pid, src_part], timeout=timeout)


UPLOAD = """async ([url, name, b64]) => { const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const fd = new FormData(); fd.append('name', name); fd.append('file', new Blob([bin], { type: 'audio/wav' }), name);
  const r = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'X-Grimoire': '1' }, body: fd }); return r.status; }"""


def setup_library(pN):
    """Trois fichiers et deux ambiances pour les scénarios 2 et 3. Au scénario 1, le MJ les envoie et fait « Tavern » à la
    main ; lancé seul (données neuves pour chaque lancement), le scénario les prépare par l'API, avec les mêmes réglages."""
    files = api(pN, 'GET', B() + '/ambiance')['body']['files']
    names = {f['name'] for f in files}
    tmp = tempfile.mkdtemp(prefix='gdg-amb-')
    try:
        for n, freq, secs in (('tavern-loop', 220, 3.0), ('forest-night', 330, 3.0), ('door-creak', 880, 0.6)):
            if n not in names:
                with open(wav(tmp, n + '.wav', freq, secs), 'rb') as f:
                    st = pN.evaluate(UPLOAD, [B() + '/ambiance/files', n + '.wav', base64.b64encode(f.read()).decode()])
                assert st in (200, 201), f'envoi de {n} : {st}'
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    files = api(pN, 'GET', B() + '/ambiance')['body']['files']
    by = {f['name']: f['id'] for f in files}
    items = {a['name']: a for a in api(pN, 'GET', B() + '/ambiance')['body']['items']}
    if 'Tavern' not in items:
        r = api(pN, 'POST', B() + '/ambiance/items', {'name': 'Tavern', 'tracks': [
            {'asset': by['tavern-loop'], 'role': 'bed', 'vol': 70, 'loop': True, 'fadeIn': 2, 'fadeOut': 2},
            {'asset': by['door-creak'], 'role': 'fx', 'vol': 90, 'loop': False, 'fadeIn': 0, 'fadeOut': 0}]})
        assert r['status'] == 201, r
        items['Tavern'] = r['body']
    if 'Forest' not in items:
        r = api(pN, 'POST', B() + '/ambiance/items', {'name': 'Forest', 'tracks': [{'asset': by['forest-night'], 'role': 'bed', 'vol': 60, 'loop': True, 'fadeIn': 1, 'fadeOut': 2}]})
        assert r['status'] == 201, r
        items['Forest'] = r['body']
    return by, items


# ------------------------------------------------------------------------------------------------ 1
@test('ambiance · le MJ envoie ses fichiers et crée une ambiance (téléphone EN 390, PC FR 1366) ; un joueur ne voit rien', real=True)
def t_library(b):
    cN, pN = open_as(b, 'noah', lang='en')
    cJ, pJ = open_as(b, 'julien')
    ctxs = [cN, cJ]
    tmp = tempfile.mkdtemp(prefix='gdg-amb-')  # fichiers du test, effacés à la fin
    try:
        # onglet « Sound » dans l'espace du MJ, jamais chez un joueur
        assert [h for h in nav_hrefs(pN) if h and h.endswith('/ambiance')], 'onglet Ambiance absent pour le MJ'
        assert not [h for h in nav_hrefs(pJ) if h and h.endswith('/ambiance')], 'onglet Ambiance visible pour un joueur'
        view(pN, 'ambiance')
        assert pN.locator('.amb-live').count() == 1 and pN.locator('.amb-files').count() == 1
        assert 'No ambience' in pN.inner_text('.amb-items') or 'Start by uploading' in pN.inner_text('.amb-items')
        # rappel des droits d'auteur et lien vers l'aide
        rights = pN.inner_text('.amb-rights')
        assert 'right to use' in rights and 'Copyright' in rights, rights
        assert pN.locator('.amb-rights a[href$="/aide/mj/ambiance"]').count() == 1
        snap(pN, 'empty_390_en')
        # trois fichiers WAV d'un coup (sélection multiple), puis un faux MP3 refusé par le serveur (signature)
        paths = [wav(tmp, 'tavern-loop.wav', 220, 3.0), wav(tmp, 'forest-night.wav', 330, 3.0), wav(tmp, 'door-creak.wav', 880, 0.6)]
        pN.set_input_files('.amb-files input[data-a="amb-upload"]', paths)
        pN.wait_for_function("document.querySelectorAll('.amb-filelist > li').length === 3", timeout=15000)
        names = pN.inner_text('.amb-filelist')
        for n in ('tavern-loop', 'forest-night', 'door-creak'):
            assert n in names, names
        assert 'WAV' in names and 'KB' in names, names
        fake = os.path.join(tmp, 'not-audio.mp3')
        with open(fake, 'wb') as f:
            f.write(b'<html>not audio</html>' * 20)
        pN.set_input_files('.amb-files input[data-a="amb-upload"]', fake)
        pN.wait_for_selector('.toast >> text=not-audio.mp3', timeout=8000)
        settle(pN, 500)
        assert pN.locator('.amb-filelist > li').count() == 3
        files = api(pN, 'GET', B() + '/ambiance')['body']['files']
        by = {f['name']: f['id'] for f in files}
        assert set(by) == {'tavern-loop', 'forest-night', 'door-creak'}, by
        # écoute sur l'appareil seulement (feuille avec un lecteur)
        pN.click(f'.amb-filelist [data-a="amb-listen"][data-id="{by["door-creak"]}"]')
        pN.wait_for_selector('dialog[open] audio.amb-audio', timeout=5000)
        assert 'nothing goes to the table screen' in pN.inner_text('dialog[open]')
        pN.click('dialog[open] [data-close]'); settle(pN, 400)
        # renommer un fichier
        pN.click(f'.amb-filelist [data-a="amb-rename"][data-id="{by["door-creak"]}"]')
        pN.wait_for_selector('dialog[open] #amb-fname')
        pN.fill('#amb-fname', 'door-creak'); pN.click('dialog[open] [data-ok]'); settle(pN, 500)

        # nouvelle ambiance dans la feuille : fond en boucle + bruitage
        pN.click('.view-h [data-a="amb-new"]')
        pN.wait_for_selector('dialog[open] #amb-name')
        pN.fill('#amb-name', 'Tavern')
        pN.select_option('#amb-pick', by['tavern-loop'])
        pN.click('dialog[open] [data-add]'); settle(pN, 300)
        assert pN.input_value('#amb-pick') == ''
        pN.select_option('#amb-pick', by['door-creak'])
        pN.check('dialog[open] input[name="addrole"][value="fx"]'); settle(pN, 150)
        pN.click('dialog[open] [data-add]'); settle(pN, 300)
        assert pN.locator('dialog[open] .amb-track').count() == 2
        # le fond garde « en boucle » et ses fondus ; le bruitage n'en a pas
        bed, fx = pN.locator('dialog[open] .amb-track').nth(0), pN.locator('dialog[open] .amb-track').nth(1)
        assert bed.locator('input[data-k="loop"]').is_checked() and bed.locator('select[data-k="fadeIn"]').count() == 1
        assert fx.locator('input[data-k="loop"]').count() == 0 and fx.locator('select[data-k="fadeIn"]').count() == 0
        bed.locator('select[data-k="fadeOut"]').select_option('2')
        no_overflow(pN, 'feuille ambiance 390')
        left = french_left(pN, 'dialog[open]')
        assert not left, f'mots français dans la feuille (EN) : {left}'
        snap(pN, 'editor_390_en')
        pN.click('dialog[open] [data-ok]')
        pN.wait_for_selector('.amb-item h3 >> text=Tavern', timeout=8000)
        settle(pN, 500)
        tav = next(a for a in api(pN, 'GET', B() + '/ambiance')['body']['items'] if a['name'] == 'Tavern')
        assert [(t['role'], t['loop'], t['fadeOut']) for t in tav['tracks']] == [('bed', True, 2), ('fx', False, 0)], tav['tracks']
        card = pN.inner_text(f'.amb-item[data-key="ai-{tav["id"]}"]')
        assert '1 background' in card and '1 sound effect' in card and 'door-creak' in card, card
        no_overflow(pN, 'ambiance 390')
        left = french_left(pN)
        assert not left, f'mots français (EN) : {left}'
        snap(pN, 'library_390_en', full=True)

        # un joueur : rien (API 403, écran réservé au MJ, fichiers audio jamais lisibles)
        r = api(pJ, 'GET', B() + '/ambiance')
        assert r['status'] == 403, r
        assert api(pJ, 'POST', B() + '/ambiance/live', {'action': 'cut'})['status'] == 403
        assert status(pJ, f"{B()}/assets/{by['tavern-loop']}") in (403, 404)
        view(pJ, 'ambiance')
        assert pJ.locator('[data-key="gm-only"]').count() == 1
        assert pJ.locator('.amb-page').count() == 0

        # PC 1366 en français : Rémy devient co-MJ
        uid = {m['username']: m['id'] for m in api(pN, 'GET', B())['body']['members']}
        assert api(pN, 'PATCH', f"{B()}/members/{uid['remy']}", {'role': 'gm'})['status'] == 200
        cR, pR = open_as(b, 'remy', w=1366, h=900)
        ctxs.append(cR)
        view(pR, 'ambiance')
        pR.wait_for_selector('.amb-item h3 >> text=Tavern')
        txt = pR.inner_text('#view')
        for s in ('Ambiance sonore', 'Diffusion', 'Fichiers audio', 'Lancer', 'Volume général', '1 fond', '1 bruitage'):
            assert s in txt, (s, txt[:800])
        # deux colonnes : pupitre et fichiers à gauche, ambiances à droite
        lx = pR.evaluate("[document.querySelector('.amb-live').getBoundingClientRect().left, document.querySelector('.amb-items').getBoundingClientRect().left]")
        assert lx[1] > lx[0] + 200, lx
        no_overflow(pR, 'ambiance 1366')
        snap(pR, 'library_1366_fr')
        pR.click(f'.amb-item [data-a="amb-edit"][data-id="{tav["id"]}"]')
        pR.wait_for_selector('dialog[open] .amb-track')
        no_overflow(pR, 'feuille 1366')
        snap(pR, 'editor_1366_fr')
        pR.click('dialog[open] [data-close]'); settle(pR, 300)
        # le lien du rappel des droits mène à la section du guide du MJ
        pR.click('.amb-rights a')
        pR.wait_for_selector('.view-aide', timeout=10000)
        pR.wait_for_function("document.querySelector('#view').innerText.includes('Ambiance sonore sur l') && document.querySelector('#view').innerText.includes('Droits d')", timeout=10000)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
        for c in ctxs:
            for p in c.pages:
                clean(p); assert_clean(p, 'ambiance')
            c.close()


# ------------------------------------------------------------------------------------------------ 2
@test('ambiance · écran de table (lecture automatique permise) : lancer, bruitage, pause, volume, fondu enchaîné, tout couper', real=True)
def t_tv_play(b):
    cN, pN = open_as(b, 'noah', lang='en')
    br = launch(b, 'no-user-gesture-required')
    tok = None
    try:
        lib = setup_library(pN)
        assert lib, 'fichiers du scénario 1 absents'
        by, items = lib
        tav, forest = items['Tavern'], items['Forest']
        tok = api(pN, 'POST', B() + '/display-tokens', {'label': 'Living room TV'})['body']
        cT, tv = open_tv(br, tok['token'])
        # rien ne joue : pas de bouton « Activer le son » (lecture permise), aucun élément audio
        tv.wait_for_function("document.getElementById('gdg-amb')?.dataset.state === 'running'", timeout=8000)
        assert tv.locator('.tv-soundbtn, .tv-soundask').count() == 0
        assert not player(tv)['tracks']
        # pupitre du MJ (téléphone) : l'écran est en ligne, son activé
        view(pN, 'ambiance')
        pN.wait_for_selector('.amb-screen-on >> text=Living room TV', timeout=10000)
        assert 'Sound on' in pN.inner_text('.amb-screens')
        # le MJ lance « Tavern »
        pN.click(f'.amb-item [data-a="amb-play"][data-id="{tav["id"]}"]')
        wait_bed_playing(tv, by['tavern-loop'])
        st = player(tv)
        bed = [t for t in st['tracks'] if t['kind'] == 'bed' and not t['stopping']]
        assert len(bed) == 1 and bed[0]['loop'] is True and bed[0]['vol'] == '70', st
        assert '/api/display/' in bed[0]['src'] and tok['token'] in bed[0]['src'], bed
        pN.wait_for_selector('.amb-now >> text=On screen: Tavern', timeout=6000)
        pN.wait_for_selector('.amb-screen-on >> text=Sound on, playing', timeout=8000)
        assert pN.locator(f'.amb-item.on[data-key="ai-{tav["id"]}"]').count() == 1
        # l'écran ne reçoit aucun nom d'ambiance ; il ne peut pas lire un fichier qui n'est pas diffusé
        data = api(tv, 'GET', f"/api/display/{tok['token']}/audio")['body']
        assert 'Tavern' not in str(data) and 'tavern-loop' not in str(data), data
        assert status(tv, f"/api/display/{tok['token']}/audio/{by['forest-night']}") == 404
        pN.locator('.amb-live').scroll_into_view_if_needed()
        snap(pN, 'console_playing_390_en')
        snap(tv, 'tv_playing_1280')
        # bruitage par-dessus (bouton de l'ambiance en cours, sur le pupitre)
        pN.click('.amb-live .amb-fxbtn')
        tv.wait_for_function("Array.from(document.querySelectorAll('#gdg-amb audio[data-kind=\"fx\"]')).some((a) => !a.paused || a.ended || a.currentTime > 0)", timeout=8000)
        fxs = [t for t in player(tv)['tracks'] if t['kind'] == 'fx']
        assert fxs and fxs[0]['loop'] is False and by['door-creak'] in fxs[0]['src'], fxs
        # le bruitage s'arrête seul (0,6 s), le fond continue
        tv.wait_for_function("!document.querySelector('#gdg-amb audio[data-kind=\"fx\"]')", timeout=8000)
        wait_bed_playing(tv, by['tavern-loop'])
        # pause puis reprise
        pN.click('.amb-live [data-cmd="pause"]')
        tv.wait_for_function("document.getElementById('gdg-amb').dataset.paused === '1' && Array.from(document.querySelectorAll('#gdg-amb audio')).every((a) => a.paused)", timeout=6000)
        pN.wait_for_selector('.amb-now >> text=Paused: Tavern')
        pN.click('.amb-live [data-cmd="resume"]')
        wait_bed_playing(tv, by['tavern-loop'])
        # volume général
        pN.fill('#amb-master-v', '40')
        tv.wait_for_function("document.getElementById('gdg-amb').dataset.master === '40'", timeout=6000)
        assert pN.input_value('#amb-master-v') == '40'
        # fondu enchaîné vers « Forest » : l'ancien fond s'efface (2 s) pendant que le nouveau entre
        pN.click(f'.amb-item [data-a="amb-play"][data-id="{forest["id"]}"]')
        tv.wait_for_function("""() => { const a = Array.from(document.querySelectorAll('#gdg-amb audio[data-kind="bed"]'));
          return a.some((x) => x.dataset.stopping) && a.some((x) => !x.dataset.stopping); }""", timeout=6000)
        wait_bed_playing(tv, by['forest-night'])
        tv.wait_for_function("document.querySelectorAll('#gdg-amb audio[data-kind=\"bed\"]').length === 1", timeout=8000)
        assert by['forest-night'] in player(tv)['tracks'][0]['src']
        pN.wait_for_selector('.amb-now >> text=On screen: Forest')
        # « Relancer » sur l'ambiance en cours, « Crossfade » sur les autres
        assert 'Restart' in pN.inner_text(f'.amb-item[data-key="ai-{forest["id"]}"]')
        assert 'Crossfade' in pN.inner_text(f'.amb-item[data-key="ai-{tav["id"]}"]')
        # tout couper : silence en un instant
        pN.click('.amb-live [data-cmd="cut"]')
        tv.wait_for_function("!document.querySelector('#gdg-amb audio')", timeout=4000)
        pN.wait_for_selector('.amb-now.muted', timeout=6000)
        assert status(tv, f"/api/display/{tok['token']}/audio/{by['forest-night']}") == 404
        no_overflow(pN, 'pupitre 390')
        no_overflow(tv, 'écran de table 1280')
        clean(tv); assert_clean(tv, 'tv')
        cT.close()
    finally:
        if tok:
            api(pN, 'DELETE', f"{B()}/display-tokens/{tok['ref']}")
        api(pN, 'POST', B() + '/ambiance/live', {'action': 'cut'})
        clean(pN); assert_clean(pN, 'noah')
        cN.close()
        br.close()


# ------------------------------------------------------------------------------------------------ 3
@test('ambiance · son bloqué sur l’écran : « Activer le son », le MJ le voit, un toucher libère le son ; pré-écoute ; écran du MJ', real=True)
def t_tv_blocked(b):
    cN, pN = open_as(b, 'noah', lang='en')
    tok = None
    try:
        lib = setup_library(pN)
        assert lib, 'fichiers du scénario 1 absents'
        by, items = lib
        tav = items['Tavern']
        tok = api(pN, 'POST', B() + '/display-tokens', {'label': 'Salon'})['body']
        cT, tv = open_tv_blocked(b, tok['token'], lang='fr')
        # la campagne a des ambiances : bouton « Activer le son » dans les outils de l'écran, son bloqué
        tv.wait_for_selector('.tv-soundbtn', timeout=8000)
        assert 'Activer le son' in tv.inner_text('.tv-soundbtn')
        assert tv.evaluate("document.getElementById('gdg-amb')?.dataset.state") == 'suspended'
        view(pN, 'ambiance')
        pN.wait_for_selector('.amb-screen-blocked >> text=Sound blocked', timeout=10000)
        assert 'Enable sound' in pN.inner_text('.amb-screens')
        # le MJ lance une ambiance : grand bandeau sur l'écran, rien ne joue encore
        pN.click(f'.amb-item [data-a="amb-play"][data-id="{tav["id"]}"]')
        tv.wait_for_selector('.tv-soundask', timeout=8000)
        assert 'Le MJ lance une ambiance sonore' in tv.inner_text('.tv-soundask')
        assert not player(tv)['tracks']
        no_overflow(tv, 'écran de table bloqué 1280')
        snap(tv, 'tv_blocked_1280_fr')
        pN.locator('.amb-live').scroll_into_view_if_needed()
        snap(pN, 'console_blocked_390_en')
        # un toucher sur l'écran : le son part, le bandeau s'en va, le MJ voit « Son activé, joue »
        tv.click('.tv-soundask [data-a="tv-sound"]')
        wait_bed_playing(tv, by['tavern-loop'])
        tv.wait_for_selector('.tv-soundask', state='detached', timeout=5000)
        assert tv.locator('.tv-soundbtn').count() == 0
        pN.wait_for_selector('.amb-screen-on >> text=Sound on, playing', timeout=10000)
        snap(tv, 'tv_unlocked_1280_fr')
        clean(tv); assert_clean(tv, 'tv fr')
        cT.close()
        # écran en anglais (1920) : aucun mot français dans le bandeau
        cE, tvE = open_tv_blocked(b, tok['token'], w=1920, h=1080, lang='en')
        tvE.wait_for_selector('.tv-soundask', timeout=8000)
        ask = tvE.inner_text('.tv-soundask') + ' ' + tvE.inner_text('.tv-tools')
        assert 'Enable sound' in ask and 'The GM is playing ambient sound' in ask, ask
        assert not FRENCH.search(ask), ask
        no_overflow(tvE, 'écran de table 1920')
        snap(tvE, 'tv_blocked_1920_en')
        clean(tvE); assert_clean(tvE, 'tv en')
        cE.close()
        # pré-écoute sur le téléphone du MJ (le toucher sur la case libère le son de l'appareil)
        pN.click('.amb-live .amb-preview input')
        wait_bed_playing(pN, by['tavern-loop'], pid='gdg-amb-pre')
        pre = player(pN, 'gdg-amb-pre')
        assert all('/api/campaigns/' in t['src'] for t in pre['tracks']), pre
        pN.click('.amb-live .amb-preview input'); settle(pN, 400)
        assert pN.evaluate("!document.querySelector('#gdg-amb-pre audio')")
        # panneau « Écran de table » de l'écran du MJ : lancement rapide, son de l'écran, tout couper
        view(pN, 'ecran-mj')
        pN.wait_for_selector('[data-key="tv-amb"] .amb-quick', timeout=8000)
        txt = pN.inner_text('[data-key="tv-amb"]')
        assert 'Ambient sound' in txt and 'Tavern' in txt and 'Cut all' in txt, txt
        pN.click('[data-key="tv-amb"] [data-cmd="cut"]')
        pN.wait_for_selector('[data-key="tv-amb"] .amb-now.muted', timeout=6000)
        no_overflow(pN, 'écran du MJ 390')
        pN.locator('[data-key="tv-amb"]').scroll_into_view_if_needed()
        snap(pN, 'gm_screen_block_390_en')
        left = french_left(pN, '[data-key="tv-amb"]')
        assert not left, f'mots français (EN) : {left}'
    finally:
        if tok:
            api(pN, 'DELETE', f"{B()}/display-tokens/{tok['ref']}")
        api(pN, 'POST', B() + '/ambiance/live', {'action': 'cut'})
        clean(pN); assert_clean(pN, 'noah')
        cN.close()

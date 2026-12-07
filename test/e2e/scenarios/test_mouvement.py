# -*- coding: utf-8 -*-
"""Chantier « mouvement-gestes » (3.0, lot 2 « Visuel ») : un scénario par famille d'effets. Chacun vérifie que l'effet
est là (animations normales), qu'il a sa version fixe (« Animations : réduites » ou « aucune », préférence de
l'appareil) et qu'il ne bloque jamais la saisie.
- VP5  moteur de mouvement : PV en compteur à rouleaux, barre qui saigne, transition nommée carte → entrée, feuille
       qui suit le doigt, cartes échelonnées ;
- VP6  retour des gestes : secousse et lueur (dégâts), halo (soins), chandelle (repos long), réglage des vibrations ;
- VP41 micro-interactions : case cochée à la plume, onglet liquide, rebond des choix segmentés ;
- VP17 lumière qui suit la souris, cartes en légère parallaxe, réglage de l'inclinaison ;
- VP18 en-têtes en plans superposés : tableau de l'espace, titre qui s'efface au défilement, rien à l'impression ;
- VP20 encre et enluminure : lettrine (texte inchangé), encre qui sèche à l'enregistrement.
Téléphone (390 × 844) et PC (1366 × 900), vrai serveur."""
import json
from lib import test, new_page, login, settle, go, shot, assert_clean, set_prefs

LONG = ("Au pied des Cloud Peaks, la vieille tour de guet veille sur la route de Maerin depuis trois siècles. "
        "Ses pierres noircies gardent la trace d'un incendie que personne au village n'ose raconter, et la nuit, "
        "une lueur verte danse parfois derrière la seule fenêtre encore intacte.\n\nLe gardien, un nain borgne, "
        "échange volontiers des rumeurs contre une pinte.")


def cid(p):
    return p.evaluate("location.hash.split('/')[2]")


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, path, body]) => { const r = await fetch(path, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: body ? JSON.stringify(body) : undefined });
      let j = null; try { j = await r.json(); } catch (e) { /* vide */ } return { status: r.status, body: j }; }""", [method, path, body])


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e]


def open_app(b, w=390, h=844, user='julien', reduced=False, lang='fr'):
    ctx, p = new_page(b, w=w, h=h, real=True, reduced=reduced, lang=lang)
    login(p, user)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> nth=0'); settle(p, 500)
    # réglages du compte gardés par le serveur : chaque scénario repart des animations normales (l'appareil l'emporte)
    set_prefs(p, motion='normal', gestureVibrate=False, tiltLight=False)
    return ctx, p


def hp_pad(p, n, mode='damage'):
    p.click('#top .hud-hp'); p.wait_for_selector('dialog.sheet[open] [data-hp-amount]')
    if mode != 'damage':
        p.click(f'dialog.sheet[open] .hp-modes label:has(input[value="{mode}"])')
    p.fill('dialog.sheet[open] [data-hp-amount]', str(n))
    p.click('dialog.sheet[open] [data-ok]')


def hp_now(p):
    return int(p.inner_text('#top .hud-hpn b'))


def wait_hp(p, v):
    p.wait_for_function(f"document.querySelector('#top .hud-hp')?.dataset.mvtV === '{v}'", timeout=8000)


# animations Web en cours sur le PV du bandeau : leurs propriétés (transform = secousse, boxShadow = lueur)
HUD_ANIMS = """() => document.querySelector('#top .hud-hp').getAnimations().filter((a) => a.effect && a.effect.getKeyframes)
  .map((a) => Object.keys(a.effect.getKeyframes()[1] || {}).filter((k) => !['offset', 'easing', 'composite', 'computedOffset'].includes(k)).join(','))"""


@test('mouvement : PV en compteur à rouleaux, barre qui saigne, secousse, halo et chandelle, versions fixes (VP5, VP6)', real=True)
def t_pv(b):
    ctx, p = open_app(b)
    c = cid(p)
    go(p, f'#/c/{c}/fiche'); settle(p, 800)
    hp0 = hp_now(p)
    # le texte reste le nombre exact (lecteurs d'écran, tests) ; un rouleau par chiffre
    assert p.inner_text('#top .hud-hpn b').strip() == str(hp0)
    assert p.locator('#top .hud-hpn b .mvt-odo .mvt-w').count() >= len(str(hp0))
    assert p.get_attribute('#top .hud-hp', 'data-mvt-v') == str(hp0)
    assert p.evaluate("getComputedStyle(document.querySelector('#top .mvt-w'), '::before').content").startswith('"0')
    # dégâts : le rouleau glisse, la barre saigne (la part perdue reste un instant), secousse et lueur rouge
    hp_pad(p, 3)
    wait_hp(p, hp0 - 3)
    st = p.evaluate("""() => ({ anims: (""" + HUD_ANIMS + """)(), d: [...document.querySelectorAll('#top .mvt-w')].map((w) => w.style.getPropertyValue('--d')).join('') })""")
    assert 'transform' in st['anims'] and 'boxShadow' in st['anims'], st
    # la part perdue reste rouge un instant sous la barre (elle part après --mvt-retard-saigne)
    p.wait_for_function("document.querySelector('#top .mvt-bleed').getBoundingClientRect().width > document.querySelector('#top .mvt-bleed ~ i').getBoundingClientRect().width + 2", timeout=2000)
    assert st['d'].endswith(str(hp0 - 3)), st
    # la saisie n'est jamais bloquée : on ouvre aussitôt le détail de la CA
    p.click('#top .hud-ac'); p.wait_for_selector('dialog.sheet[open]', timeout=3000)
    p.keyboard.press('Escape'); settle(p, 600)
    assert p.inner_text('#top .hud-hpn b').strip() == str(hp0 - 3)
    assert p.evaluate("Math.abs(document.querySelector('#top .mvt-bleed').getBoundingClientRect().width - document.querySelector('#top .mvt-bleed ~ i').getBoundingClientRect().width)") < 2
    # soins : un halo monte (calque posé sur la page, aucun clic pris), puis disparaît
    hp_pad(p, 3, 'heal')
    p.wait_for_function("document.querySelector('.mvt-halo')", timeout=4000)
    assert p.evaluate("getComputedStyle(document.querySelector('.mvt-halo')).pointerEvents") == 'none'
    wait_hp(p, hp0)
    p.wait_for_function("!document.querySelector('.mvt-halo')", timeout=3000)
    # repos long : la chandelle s'éteint et se rallume (moins de 0,6 s), le voile ne prend aucun clic
    p.click('[data-a="f-long"]'); p.wait_for_selector('dialog.sheet[open] [data-ok]')
    p.click('dialog.sheet[open] [data-ok]')
    p.wait_for_selector('.mvt-candle', state='attached', timeout=5000)
    p.wait_for_selector('.mvt-candle', state='detached', timeout=3000)
    assert p.locator('.mvt-voile').count() == 0
    # « Animations : réduites » (ou préférence de l'appareil) : lueur seule, aucun déplacement
    set_prefs(p, motion='reduced'); settle(p, 300)
    hp_pad(p, 2)
    wait_hp(p, hp0 - 2)
    an = p.evaluate(HUD_ANIMS)
    assert an and not any('transform' in a for a in an), an
    assert p.evaluate("getComputedStyle(document.querySelector('#top .mvt-w'), '::before').transitionDuration") in ('0s',), 'rouleaux figés'
    # « Animations : aucune » : rien du tout (ni secousse, ni lueur, ni halo, ni barre qui saigne, ni chandelle)
    set_prefs(p, motion='none'); settle(p, 300)
    hp_pad(p, 2, 'heal')
    wait_hp(p, hp0)
    assert p.evaluate(HUD_ANIMS) == []
    assert p.locator('.mvt-halo').count() == 0
    assert p.evaluate("getComputedStyle(document.querySelector('#top .mvt-bleed')).display") == 'none'
    assert p.inner_text('#top .hud-hpn b').strip() == str(hp0)
    p.click('[data-a="f-long"]'); p.wait_for_selector('dialog.sheet[open] [data-ok]')
    p.click('dialog.sheet[open] [data-ok]'); settle(p, 900)
    assert p.locator('.mvt-candle').count() == 0
    clean(p); assert_clean(p, 'mouvement PV')
    ctx.close()


VT_SPY = """() => { window.__vt = []; const o = document.startViewTransition.bind(document);
  document.startViewTransition = (cb) => { const t = o(cb); t.ready.then(() => window.__vt.push([...document.querySelectorAll('*')].map((e) => e.style.viewTransitionName).filter(Boolean))).catch(() => window.__vt.push('abandon')); return t; }; }"""


@test('mouvement : carte du wiki → entrée en transition nommée, cartes échelonnées, feuille qui suit le doigt (VP5)', real=True)
def t_transitions(b):
    ctx, p = open_app(b, 1366, 900)
    c = cid(p)
    e = api(p, 'POST', f'/api/campaigns/{c}/entries', {'type': 'place', 'title': 'Tour de guet de Maerin', 'body': LONG, 'visibility': 'group'})['body']
    go(p, f'#/c/{c}/wiki'); settle(p, 900)
    # cartes échelonnées à l'apparition (animation CSS mvt-in)
    assert 'mvt-in' in p.evaluate("getComputedStyle(document.querySelector('.wk-cards > *')).animationName")
    p.evaluate(VT_SPY)
    p.click(f'.wk-card[data-vt="e-{e["id"]}"]')
    p.wait_for_selector('.wk-head[data-vt]', timeout=8000); settle(p, 900)
    vt = p.evaluate('window.__vt')
    assert any('mvt-hero' in names for names in vt if isinstance(names, list)), vt
    # aucun nom laissé après la transition (sinon deux éléments du même nom à la suivante)
    assert p.evaluate("[...document.querySelectorAll('*')].filter((e) => e.style.viewTransitionName).length") == 0
    assert p.locator('.wk-head h1').inner_text().strip() == 'Tour de guet de Maerin'
    # « aucune » : ni transition nommée, ni échelonnement
    set_prefs(p, motion='none')
    go(p, f'#/c/{c}/wiki'); settle(p, 700)
    assert p.evaluate("getComputedStyle(document.querySelector('.wk-cards > *')).animationName") == 'none'
    p.evaluate(VT_SPY)
    p.click(f'.wk-card[data-vt="e-{e["id"]}"]'); p.wait_for_selector('.wk-head[data-vt]', timeout=8000); settle(p, 600)
    assert not any('mvt-hero' in names for names in p.evaluate('window.__vt') if isinstance(names, list))
    clean(p); assert_clean(p, 'mouvement transitions PC')
    ctx.close()
    # téléphone : la feuille suit le doigt, revient en ressort, part si on la tire assez loin
    ctx, p = open_app(b)
    c = cid(p)
    go(p, f'#/c/{c}/fiche'); settle(p, 700)
    p.click('#top .hud-ac'); p.wait_for_selector('dialog.sheet[open] .sheet-h')
    settle(p, 600)
    box = p.locator('dialog.sheet[open] .sheet-h').bounding_box()
    x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    p.mouse.move(x, y); p.mouse.down()
    for k in range(1, 6):
        p.mouse.move(x, y + k * 10); p.wait_for_timeout(30)
    ty = p.evaluate("new DOMMatrixReadOnly(getComputedStyle(document.querySelector('dialog.sheet[open]')).transform).m42")
    assert 35 <= ty <= 55, ty
    p.wait_for_timeout(200)  # arrêt : vitesse nulle au relâcher, la feuille revient
    p.mouse.up()
    p.wait_for_function("(() => { const d = document.querySelector('dialog.sheet[open]'); return d && Math.abs(new DOMMatrixReadOnly(getComputedStyle(d).transform).m42) < 1; })()", timeout=3000)
    p.mouse.move(x, y); p.mouse.down()
    for k in range(1, 9):
        p.mouse.move(x, y + k * 25); p.wait_for_timeout(16)
    p.mouse.up()
    p.wait_for_function("!document.querySelector('dialog.sheet[open]')", timeout=3000)
    clean(p); assert_clean(p, 'mouvement feuille')
    ctx.close()


@test('mouvement : micro-interactions — case à la plume, onglet liquide, rebond des choix, saisie jamais bloquée (VP41)', real=True)
def t_micro(b):
    ctx, p = open_app(b)
    c = cid(p)
    go(p, f'#/c/{c}/settings'); settle(p, 800)
    box = p.locator('.check > input[type="checkbox"]').first
    assert box.evaluate("(i) => getComputedStyle(i).appearance") == 'none'
    assert box.evaluate("(i) => getComputedStyle(i, '::before').maskImage || getComputedStyle(i, '::before').webkitMaskImage") not in ('', 'none')
    # case cochée : le trait de plume se dévoile (clip-path), décochée : il se retire
    p.check('input[data-a="mvt-vibrate"]'); settle(p, 600)
    assert p.is_checked('input[data-a="mvt-vibrate"]')
    assert p.evaluate("window.__GDG.prefs.userPrefs().gestureVibrate") is True
    p.uncheck('input[data-a="mvt-vibrate"]'); settle(p, 400)
    # choix segmenté : petit rebond (animation Web), le choix est pris tout de suite
    p.evaluate("""() => { window.__bounce = 0; const o = Element.prototype.animate; Element.prototype.animate = function (k, t) {
      if (this.matches && this.matches('.seg input + span')) window.__bounce++; return o.call(this, k, t); }; }""")
    p.click('label:has(input[name="density"][value="compact"])')
    p.wait_for_function('window.__bounce > 0', timeout=2000)
    assert p.is_checked('input[name="density"][value="compact"]')
    settle(p, 400)
    p.click('label:has(input[name="density"][value="comfy"])'); settle(p, 400)
    # onglet liquide : l'indicateur s'étire de l'ancien onglet au nouveau, puis disparaît ; aucun clic pris
    go(p, f'#/c/{c}/wiki'); settle(p, 900)
    tabs = p.locator('#subnav .subnav-tabs .stab')
    tabs.nth(1).click()
    p.wait_for_selector('.mvt-liquid', state='attached', timeout=2000)
    assert p.evaluate("getComputedStyle(document.querySelector('.mvt-liquid')).pointerEvents") == 'none'
    # saisie jamais bloquée : un second onglet pris pendant l'effet
    tabs.nth(2).click(); settle(p, 900)
    assert p.locator('#subnav .subnav-tabs .stab').nth(2).get_attribute('aria-current') is not None
    p.wait_for_selector('.mvt-liquid', state='detached', timeout=3000)
    # « aucune » : pas d'onglet liquide, pas de rebond
    set_prefs(p, motion='none')
    p.locator('#subnav .subnav-tabs .stab').nth(0).click(); settle(p, 120)
    assert p.locator('.mvt-liquid').count() == 0
    clean(p); assert_clean(p, 'mouvement micro')
    ctx.close()


@test('mouvement : lumière qui suit la souris, cartes en parallaxe, réglage de l’inclinaison FR/EN (VP17)', real=True)
def t_lumiere(b):
    ctx, p = open_app(b, 1366, 900)
    c = cid(p)
    go(p, f'#/c/{c}/wiki'); settle(p, 900)
    lx0 = p.evaluate("getComputedStyle(document.getElementById('top')).getPropertyValue('--mvt-lx').trim()")
    card = p.locator('.wk-card').first.bounding_box()
    p.mouse.move(card['x'] + card['width'] * 0.9, card['y'] + card['height'] * 0.2)
    p.mouse.move(card['x'] + card['width'] * 0.95, card['y'] + card['height'] * 0.1); settle(p, 400)
    lx = p.evaluate("getComputedStyle(document.getElementById('top')).getPropertyValue('--mvt-lx').trim()")
    assert lx != lx0 and 0 <= float(lx) <= 1, (lx0, lx)
    assert p.locator('.wk-card[data-mvt-tilt]').count() == 1
    assert 'matrix3d' in p.evaluate("getComputedStyle(document.querySelector('.wk-card[data-mvt-tilt]')).transform")
    # la carte inclinée reste cliquable
    p.locator('.wk-card[data-mvt-tilt]').click(); p.wait_for_selector('.wk-head', timeout=8000)
    clean(p); assert_clean(p, 'mouvement lumière')
    ctx.close()
    # préférence de l'appareil « réduire les animations » : aucune parallaxe
    ctx, p = open_app(b, 1366, 900, reduced=True)
    c = cid(p)
    go(p, f'#/c/{c}/wiki'); settle(p, 900)
    card = p.locator('.wk-card').first.bounding_box()
    p.mouse.move(card['x'] + 20, card['y'] + 20); p.mouse.move(card['x'] + 30, card['y'] + 25); settle(p, 400)
    assert 'matrix3d' not in p.evaluate("getComputedStyle(document.querySelector('.wk-card')).transform")
    ctx.close()
    # réglage de l'inclinaison (téléphone), en anglais : désactivé par défaut, s'active
    ctx, p = open_app(b, user='noah', lang='en')
    c = cid(p)
    go(p, f'#/c/{c}/settings'); settle(p, 800)
    txt = p.inner_text('#view')
    assert 'Light' in txt and 'Vibration' in txt, txt[:400]
    assert not p.is_checked('input[data-a="mvt-tilt"]') and not p.is_checked('input[data-a="mvt-vibrate"]')
    p.check('input[data-a="mvt-tilt"]'); settle(p, 600)
    assert p.evaluate("window.__GDG.prefs.userPrefs().tiltLight") is True
    p.uncheck('input[data-a="mvt-tilt"]'); settle(p, 400)
    clean(p); assert_clean(p, 'mouvement réglages EN')
    ctx.close()


@test('mouvement : en-têtes en plans superposés, titre qui s’efface au défilement, versions fixes et impression (VP18)', real=True)
def t_tableau(b):
    ctx, p = open_app(b)
    c = cid(p)
    for space, path in [('soir', ''), ('perso', '/fiche'), ('compagnie', '/wiki'), ('marches', '/expeditions'), ('plus', '/settings')]:
        go(p, f'#/c/{c}{path}'); settle(p, 700)
        t = p.locator('#view > .mvt-tableau')
        assert t.count() == 1, (space, p.evaluate('location.hash'))
        if space in ('soir', 'perso', 'compagnie', 'marches'):
            assert t.get_attribute('data-space') == space, (space, t.get_attribute('data-space'))
        assert t.get_attribute('aria-hidden') == 'true'
        assert t.locator('svg .mvt-t-ciel').count() == 1 and t.locator('svg .mvt-t-relief').count() == 1
        # décoratif : aucun clic pris
        r = p.locator('#view > .mvt-tableau .mvt-t-in').bounding_box()
        hit = p.evaluate(f"document.elementFromPoint({r['x'] + r['width'] - 8}, {r['y'] + r['height'] / 2})?.closest('.mvt-tableau') ? 'tableau' : 'ok'")
        assert hit == 'ok', space
    # défilement : le titre s'efface en douceur (animation liée au défilement), il revient en haut
    go(p, f'#/c/{c}/wiki'); settle(p, 700)
    h1 = "getComputedStyle(document.querySelector('#view .view-h h1, #view h1')).opacity"
    assert float(p.evaluate(h1)) > 0.95
    p.mouse.wheel(0, 400); settle(p, 600)
    assert float(p.evaluate(h1)) < 0.9, p.evaluate(h1)
    p.mouse.wheel(0, -2000); settle(p, 600)
    assert float(p.evaluate(h1)) > 0.95
    # impression : aucun tableau
    p.emulate_media(media='print')
    assert p.evaluate("getComputedStyle(document.querySelector('#view > .mvt-tableau')).display") == 'none'
    p.emulate_media(media='screen')
    clean(p); assert_clean(p, 'mouvement tableau')
    ctx.close()
    # préférence de l'appareil : tableau fixe, le titre ne s'efface pas
    ctx, p = open_app(b, reduced=True)
    c = cid(p)
    go(p, f'#/c/{c}/wiki'); settle(p, 700)
    assert p.locator('#view > .mvt-tableau').count() == 1
    p.mouse.wheel(0, 400); settle(p, 600)
    assert float(p.evaluate(h1)) > 0.95
    ctx.close()


@test('mouvement : lettrine enluminée (texte inchangé), encre qui sèche à l’enregistrement, version fixe (VP20)', real=True)
def t_encre(b):
    ctx, p = open_app(b, 1366, 900)
    c = cid(p)
    e = api(p, 'POST', f'/api/campaigns/{c}/entries', {'type': 'place', 'title': 'Tour de guet', 'body': LONG, 'visibility': 'group'})['body']
    short = api(p, 'POST', f'/api/campaigns/{c}/entries', {'type': 'place', 'title': 'Hutte', 'body': 'Une hutte.', 'visibility': 'group'})['body']
    go(p, f'#/c/{c}/wiki/{e["id"]}'); settle(p, 900)
    let = p.locator('.wk-body p.mvt-lettre > .mvt-lettrine')
    assert let.count() == 1 and let.get_attribute('aria-hidden') == 'true' and let.get_attribute('data-l') == 'A'
    # le texte de l'entrée est intact (copie, recherche, lecteurs d'écran)
    assert p.inner_text('.wk-body').startswith('Au pied des Cloud Peaks'), p.inner_text('.wk-body')[:60]
    assert p.evaluate("getComputedStyle(document.querySelector('.mvt-lettrine'), '::before').maskImage || getComputedStyle(document.querySelector('.mvt-lettrine'), '::before').webkitMaskImage").startswith('url(')
    # texte court : pas de lettrine
    go(p, f'#/c/{c}/wiki/{short["id"]}'); settle(p, 700)
    assert p.locator('.mvt-lettrine').count() == 0
    # enregistrement : l'encre sèche (brillante → mate) sur le texte, la page reste utilisable
    go(p, f'#/c/{c}/wiki/{e["id"]}'); settle(p, 700)
    p.click('[data-a="wk-edit"]'); p.wait_for_selector('form[data-form="wk-save"]', timeout=8000); settle(p, 400)
    p.evaluate("""() => { window.__ink = 0; const o = Element.prototype.animate; Element.prototype.animate = function (k, t) {
      if (this.matches && this.matches('.wk-body') && JSON.stringify(k).includes('filter')) window.__ink++; return o.call(this, k, t); }; }""")
    p.click('form[data-form="wk-save"] button[type="submit"]')
    p.wait_for_selector('.wk-body', timeout=8000)
    p.wait_for_function('window.__ink > 0', timeout=5000)
    assert p.locator('.mvt-lettrine').count() == 1
    # « aucune » : ni encre, ni passe d'or
    set_prefs(p, motion='none')
    p.click('[data-a="wk-edit"]'); p.wait_for_selector('form[data-form="wk-save"]', timeout=8000); settle(p, 400)
    p.evaluate('window.__ink = 0')
    p.click('form[data-form="wk-save"] button[type="submit"]')
    p.wait_for_selector('.wk-body', timeout=8000); settle(p, 800)
    assert p.evaluate('window.__ink') == 0
    assert p.evaluate("getComputedStyle(document.querySelector('.mvt-lettrine'), '::before').animationName") == 'none'
    clean(p); assert_clean(p, 'mouvement encre')
    ctx.close()

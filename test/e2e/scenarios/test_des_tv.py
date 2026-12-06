# -*- coding: utf-8 -*-
"""Dés animés sur l'écran de table (vrai serveur : run.py --real).
1. Deux joueurs (julien, sarah) lancent presque en même temps : l'écran de table (1280×720 puis 1920×1080) montre deux
   cartes distinctes, sans chevauchement, aux couleurs des dés de chacun ; les dés roulent puis se figent ; l'historique
   des derniers jets est sur le côté.
2. Un jet caché du MJ (« au MJ ») ou privé n'apparaît jamais (ni carte, ni historique, ni réponse de l'API) ; le MJ coupe
   l'affichage des dés ou le limite au combat depuis son écran.
3. Animations réduites (réglage de l'appareil) : la carte arrive figée, rien ne roule ; critique mis en valeur.
4. « Apparence des dés » (Réglages) : aperçu, couleur, matière, chiffres, enregistré côté serveur ; petite carte du
   lanceur ; téléphone FR 390 (julien) et PC EN 1366 (sarah, aucun mot français)."""
import json, os, re, shutil, subprocess, tempfile
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, ROOT, PASSWORD

CID = {}
OUT = os.path.join(tempfile.gettempdir(), 'ws-des-tv-shots')
os.makedirs(OUT, exist_ok=True)
RED, BLUE = '#b5473a', '#3565a8'


def snap(p, name, full=False):
    path = shot(p, 'destv_' + name, full_page=full)
    try:
        shutil.copy(path, os.path.join(OUT, 'destv_' + name + '.png'))
    except OSError:
        pass


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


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
    settle(p, 600)


def rgb(hexa):
    h = hexa.lstrip('#')
    return f"rgb({int(h[0:2], 16)}, {int(h[2:4], 16)}, {int(h[4:6], 16)})"


def my_char(p):
    return next((c for c in api(p, 'GET', B() + '/characters')['body']['items'] if c.get('mine') and c.get('status', 'active') == 'active'), None)


def set_look(p, look):
    """Apparence des dés enregistrée côté serveur (PATCH /api/me)."""
    r = api(p, 'PATCH', '/api/me', {'prefs': {'diceLook': look}})
    assert r['status'] == 200, r


def tv_settings(pN, **s):
    base = {'show': True, 'combatOnly': False, 'duration': 8, 'size': 'm'}
    base.update(s)
    r = api(pN, 'PATCH', B(), {'settings': {'tvDice': base}})
    assert r['status'] == 200, r


def open_tv(b, token, w=1280, h=720, lang='fr', reduced=False):
    ctx, tv = new_page(b, w=w, h=h, real=True, lang=lang, hash='#/tv/' + token, reduced=reduced)
    tv.wait_for_selector('.tv', timeout=10000)
    settle(tv, 600)
    return ctx, tv


def boxes(tv):
    return tv.evaluate("Array.from(document.querySelectorAll('.tvd-layer .tvd-card:not(.tvd-out)')).map((e) => { const r = e.getBoundingClientRect(); return { id: e.dataset.id, x: r.left, y: r.top, w: r.width, h: r.height, border: getComputedStyle(e).borderTopColor, motion: e.dataset.motion || '', text: e.innerText.replace(/\u00a0/g, ' ') } })")


def no_overlap(bs):
    for i, a in enumerate(bs):
        for c in bs[i + 1:]:
            inter = not (a['x'] + a['w'] <= c['x'] + 1 or c['x'] + c['w'] <= a['x'] + 1 or a['y'] + a['h'] <= c['y'] + 1 or c['y'] + c['h'] <= a['y'] + 1)
            assert not inter, f'cartes qui se chevauchent : {a} / {c}'


def in_view(tv, bs):
    vw, vh = tv.evaluate('[innerWidth, innerHeight]')
    for a in bs:
        assert a['x'] >= 0 and a['y'] >= 0 and a['x'] + a['w'] <= vw + 1 and a['y'] + a['h'] <= vh + 1, f'carte hors de l’écran {vw}×{vh} : {a}'


# ------------------------------------------------------------------------------------------------ 1
@test('dés TV · deux joueurs lancent presque en même temps : deux cartes distinctes à leurs couleurs, sans chevauchement, historique (1280 et 1920)', real=True)
def t_two(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    cJ, pJ = open_as(b, 'julien')
    cS, pS = open_as(b, 'sarah', lang='en')
    tok = None
    try:
        tv_settings(pN, duration=10)
        tok = api(pN, 'POST', B() + '/display-tokens', {'label': 'Dés'})['body']
        set_look(pJ, {'color': RED, 'style': 'marble'})
        set_look(pS, {'color': BLUE, 'style': 'metal', 'ink': 'gold'})
        tobin, saz = my_char(pJ), my_char(pS)
        for (w, h) in ((1280, 720), (1920, 1080)):
            ctx, tv = open_tv(b, tok['token'], w=w, h=h, lang='fr' if w == 1280 else 'en')
            # deux jets publics presque simultanés (sans attendre la première réponse)
            pJ.evaluate("""([u, c]) => { window.__r1 = fetch(u, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' },
              body: JSON.stringify({ expr: '1d20+5', label: 'Stealth (Discrétion)', visibility: 'group', characterId: c, nature: 'skill', adv: true }) }).then((r) => r.json()); }""", [B() + '/dice', tobin and tobin['id']])
            pS.evaluate("""([u, c]) => { window.__r1 = fetch(u, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' },
              body: JSON.stringify({ expr: '2d6+3', label: 'Longsword damage', visibility: 'group', characterId: c, nature: 'damage' }) }).then((r) => r.json()); }""", [B() + '/dice', saz and saz['id']])
            rj = pJ.evaluate('() => window.__r1'); rs = pS.evaluate('() => window.__r1')
            tv.wait_for_function("document.querySelectorAll('.tvd-layer .tvd-card:not(.tvd-out)').length === 2", timeout=10000)
            # pendant le roulement : les dés tournent (animations normales)
            assert tv.locator('.tvd-card.dz-rolling').count() >= 1 or tv.locator('.tvd-card.dz-landed').count() == 2
            tv.wait_for_function("document.querySelectorAll('.tvd-layer .tvd-card.dz-landed').length === 2", timeout=6000)
            settle(tv, 700)
            bs = boxes(tv)
            assert len({x['id'] for x in bs}) == 2, bs
            no_overlap(bs); in_view(tv, bs)
            by = {x['id']: x for x in bs}
            cj, cs = by[rj['id']], by[rs['id']]
            assert cj['border'] == rgb(RED), cj['border']
            assert cs['border'] == rgb(BLUE), cs['border']
            assert str(rj['result']['total']) in cj['text'] and str(rs['result']['total']) in cs['text'], (cj['text'], cs['text'])
            assert (tobin['name'] if tobin else 'Julien') in cj['text'], cj['text']
            # nature du jet, avantage (dé écarté barré), dégâts
            assert ('Compétence' if w == 1280 else 'Skill') in cj['text'], cj['text']
            assert ('Avantage' if w == 1280 else 'Advantage') in cj['text'], cj['text']
            assert tv.locator(f'.tvd-card[data-id="{rj["id"]}"] .dz-die.dz-x .dz-strike').count() == 1
            # le dé écarté garde sa valeur lisible (barré sous le chiffre)
            xv = tv.evaluate(f"(() => {{ const d = document.querySelector('.tvd-card[data-id=\"{rj['id']}\"] .dz-die.dz-x'); return [d.dataset.v, d.querySelector('.dz-v').textContent]; }})()")
            assert xv[0] == xv[1], xv
            assert ('Dégâts' if w == 1280 else 'Damage') in cs['text'], cs['text']
            # historique sur le côté : les deux jets, aux couleurs des joueurs
            hist = tv.inner_text('.tvd-hist')
            assert str(rj['result']['total']) in hist and str(rs['result']['total']) in hist, hist
            # les cartes se centrent à gauche de l'historique, sans le recouvrir
            hx = tv.evaluate("document.querySelector('.tvd-hist').getBoundingClientRect().left")
            assert all(x['x'] + x['w'] <= hx + 1 for x in bs), (hx, bs)
            fs = tv.evaluate("parseFloat(getComputedStyle(document.querySelector('.tvd-card .dz-num')).fontSize)")
            assert fs >= (56 if w == 1280 else 80), f'total lisible à distance : {fs}px'
            no_overflow(tv, f'écran de table {w}')
            snap(tv, f'two_{w}')
            if w == 1920:
                # ambiance de nuit (salle sombre) : cartes et historique restent lisibles
                tv.click('[data-a="ambient-toggle"]'); settle(tv, 400)
                snap(tv, 'two_1920_night')
            # la carte s'en va après la durée réglée (10 s) ; l'historique reste
            tv.wait_for_function("document.querySelectorAll('.tvd-layer .tvd-card').length === 0", timeout=16000)
            assert tv.locator('.tvd-hist li').count() >= 2
            snap(tv, f'hist_{w}')
            clean(tv); assert_clean(tv, f'tv {w}')
            ctx.close()
    finally:
        if tok:
            api(pN, 'DELETE', f"{B()}/display-tokens/{tok['ref']}")
        set_look(pJ, None); set_look(pS, None)
        for c, p, label in ((cN, pN, 'noah'), (cJ, pJ, 'julien'), (cS, pS, 'sarah')):
            clean(p); assert_clean(p, label)
            c.close()


# ------------------------------------------------------------------------------------------------ 2
@test('dés TV · jet caché du MJ et jet privé jamais affichés ; le MJ coupe les dés ou les limite au combat', real=True)
def t_hidden(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    tok = None
    try:
        tv_settings(pN, duration=4)
        tok = api(pN, 'POST', B() + '/display-tokens', {'label': 'Secret'})['body']
        ctx, tv = open_tv(b, tok['token'], w=1366, h=768, lang='en')
        api(pN, 'POST', B() + '/dice', {'expr': '1d20+7', 'label': 'SECRET-MJ wolf attack', 'visibility': 'gm', 'nature': 'attack'})
        api(pN, 'POST', B() + '/dice', {'expr': '1d20', 'label': 'SECRET-PRIV', 'visibility': 'private'})
        pub = api(pN, 'POST', B() + '/dice', {'expr': '1d8', 'label': 'Public GM roll', 'visibility': 'group'})['body']
        tv.wait_for_selector(f'.tvd-card[data-id="{pub["id"]}"]', timeout=10000)
        settle(tv, 1500)
        txt = tv.evaluate("document.body.innerText")
        assert 'SECRET' not in txt, txt[:600]
        assert 'GM' in tv.inner_text(f'.tvd-card[data-id="{pub["id"]}"]'), 'badge MJ'
        raw = json.dumps(tv.evaluate("async (t) => (await fetch('/api/display/' + t + '/dice')).json()", tok['token']))
        assert 'SECRET' not in raw and pub['id'] in raw, raw[:400]
        # le MJ coupe les dés de l'écran depuis son écran (panneau « Écran de table »)
        go(pN, f"#/c/{CID['id']}/ecran-mj"); pN.wait_for_selector('.dz-tvset', timeout=10000); settle(pN, 500)
        pN.locator('.dz-tvset').scroll_into_view_if_needed()
        snap(pN, 'gm_settings_1366_en')
        pN.click('.dz-tvset label.check:has(input[data-k="show"])')
        settle(pN, 800)
        assert api(pN, 'GET', B())['body']['settings']['tvDice']['show'] is False
        tv.wait_for_function("!document.querySelector('.tvd-hist')", timeout=10000)
        off = api(pN, 'POST', B() + '/dice', {'expr': '1d6', 'label': 'OFF-roll', 'visibility': 'group'})['body']
        settle(tv, 1500)
        assert tv.locator(f'.tvd-card[data-id="{off["id"]}"]').count() == 0
        # seulement pendant un combat : rien hors combat, puis les jets du combat
        pN.click('.dz-tvset label.check:has(input[data-k="show"])'); settle(pN, 600)
        pN.click('.dz-tvset label.check:has(input[data-k="combatOnly"])'); settle(pN, 800)
        s = api(pN, 'GET', B())['body']['settings']['tvDice']
        assert s['show'] is True and s['combatOnly'] is True, s
        out = api(pN, 'POST', B() + '/dice', {'expr': '1d6', 'label': 'Outside fight', 'visibility': 'group'})['body']
        settle(tv, 1500)
        assert tv.locator(f'.tvd-card[data-id="{out["id"]}"]').count() == 0
        cur = api(pN, 'GET', B() + '/combat')['body']['current']
        if cur:
            api(pN, 'POST', f"{B()}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})
        cb = api(pN, 'POST', B() + '/combats', {'name': 'Dés', 'combatants': [{'kind': 'npc', 'name': f'Goblin {i}', 'init': 20 - i, 'hp': 7} for i in range(1, 7)]})['body']
        # un document révélé pendant le combat : ordre, document et historique se partagent l'écran
        ho = api(pN, 'POST', B() + '/entries', {'type': 'handout', 'title': 'Lettre du baron', 'body': 'Venez seuls au moulin, à minuit. ' * 6, 'visibility': 'gm'})['body']
        api(pN, 'POST', f"{B()}/entries/{ho['id']}/visibility", {'visibility': 'group'})
        settle(pN, 300)
        fin = api(pN, 'POST', B() + '/dice', {'expr': '1d20+4', 'label': 'Goblin attack', 'visibility': 'group', 'nature': 'attack'})['body']
        tv.wait_for_selector(f'.tvd-card[data-id="{fin["id"]}"]', timeout=10000)
        # pendant le combat, un jet « au MJ » reste invisible
        api(pN, 'POST', B() + '/dice', {'expr': '1d20+9', 'label': 'SECRET-FIGHT', 'visibility': 'gm', 'nature': 'attack'})
        tv.wait_for_function("document.querySelectorAll('.tvd-layer .tvd-card').length === 0", timeout=12000)
        settle(tv, 600)
        assert 'SECRET' not in tv.evaluate("document.body.innerText")
        # combat (6 combattants) + document révélé + historique : tout tient au-dessus du pied, rien ne déborde
        tv.wait_for_selector('.tv-fight .tvd-hist', timeout=8000); tv.wait_for_selector('.tv-rev', timeout=8000)
        settle(tv, 600)
        fit = tv.evaluate('''(() => { const b = (s) => document.querySelector(s).getBoundingClientRect();
          const rows = [...document.querySelectorAll('.tv-order li')].map((x) => x.getBoundingClientRect().bottom);
          return { hist: b('.tvd-hist').bottom, grid: b('.tv-grid').bottom, order: b('.tv-order').bottom, rows: Math.max(...rows), n: rows.length, foot: b('.tv-foot').top, vh: innerHeight }; })()''')
        assert fit['n'] == 6 and fit['rows'] <= fit['order'] + 1 and fit['hist'] <= fit['foot'] + 1 and fit['grid'] <= fit['foot'] + 1 and fit['foot'] <= fit['vh'], fit
        no_overflow(tv, 'écran de table en combat')
        snap(tv, 'fight_hist_1366_en')
        api(pN, 'DELETE', f"{B()}/entries/{ho['id']}")
        api(pN, 'POST', f"{B()}/combats/{cb['id']}/ops", {'action': 'end', 'args': {}})
        clean(tv); assert_clean(tv, 'tv secret')
        ctx.close()
    finally:
        tv_settings(pN)
        if tok:
            api(pN, 'DELETE', f"{B()}/display-tokens/{tok['ref']}")
        clean(pN); assert_clean(pN, 'noah')
        cN.close()


# ------------------------------------------------------------------------------------------------ 3
@test('dés TV · animations réduites : carte figée tout de suite, rien ne roule ; critique mis en valeur', real=True)
def t_reduced(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    tok = None
    try:
        tv_settings(pN, duration=6, size='l')
        tok = api(pN, 'POST', B() + '/display-tokens', {'label': 'Calme'})['body']
        ctx, tv = open_tv(b, tok['token'], w=1280, h=720, lang='fr', reduced=True)
        # 20 naturel aux vrais dés : coup critique d'une attaque
        r = api(pN, 'POST', B() + '/dice', {'expr': '1d20+6', 'label': 'Rapier', 'visibility': 'group', 'given': [20], 'kind': 'attack', 'nature': 'attack'})['body']
        assert r['result']['crit'] is True
        tv.wait_for_selector(f'.tvd-card[data-id="{r["id"]}"]', timeout=10000)
        settle(tv, 150)
        card = f'.tvd-card[data-id="{r["id"]}"]'
        assert tv.get_attribute(card, 'data-motion') == 'reduced'
        assert tv.locator('.tvd-card.dz-rolling').count() == 0
        assert tv.locator(card + '.dz-crit').count() == 1
        txt = tv.inner_text(card)
        assert str(r['result']['total']) in txt and 'Critical Hit' in txt and 'Vrais dés' in txt, txt
        assert tv.evaluate("document.querySelector('.tvd-card .dz-v').textContent") == '20'
        snap(tv, 'reduced_crit_1280_fr')
        clean(tv); assert_clean(tv, 'tv réduit')
        ctx.close()
    finally:
        tv_settings(pN)
        if tok:
            api(pN, 'DELETE', f"{B()}/display-tokens/{tok['ref']}")
        clean(pN); assert_clean(pN, 'noah')
        cN.close()


# ------------------------------------------------------------------------------------------------ 4
@test('dés · « Apparence des dés » (aperçu, couleur, matière, chiffres) enregistrée côté serveur ; petite carte du lanceur ; 390 FR et 1366 EN', real=True)
def t_mine(b):
    cJ, pJ = open_as(b, 'julien')
    cS, pS = open_as(b, 'sarah', w=1366, h=900, lang='en')
    try:
        set_look(pJ, None); set_look(pS, None)
        pJ.evaluate("(p) => window.__GDG.prefs.setUserPrefs(p)", {'diceLook': None, 'diceAnim': True})
        view(pJ, 'settings/des')
        pJ.wait_for_selector('#ou-s-des .dz-preview', timeout=8000)
        settle(pJ, 600)
        pJ.locator('#ou-s-des').scroll_into_view_if_needed()
        snap(pJ, 'mine_390_fr')
        no_overflow(pJ, 'Apparence des dés 390')
        pJ.click('#ou-s-des .dz-style:has(input[value="pearl"])')
        pJ.click(f'#ou-s-des .dz-sw:has(input[value="{RED}"])')
        pJ.click('#ou-s-des .seg label:has(input[value="gold"])')
        settle(pJ, 1200)
        look = api(pJ, 'GET', '/api/me')['body']['user']['prefs'].get('diceLook')
        assert look == {'color': RED, 'style': 'pearl', 'ink': 'gold'}, look
        # les autres voient mes dés (apparence des membres)
        items = api(pS, 'GET', B() + '/dice/looks')['body']['items']
        jl = next(x for x in items if x['name'].lower().startswith('julien'))
        assert jl['look']['color'] == RED and jl['look']['style'] == 'pearl' and jl['custom'] is True, jl
        sl = next(x for x in items if x['name'].lower().startswith('sarah'))
        assert sl['look']['color'] != RED, 'couleur par défaut libre (aucun autre joueur ne l’a)'
        pJ.click('#ou-s-des [data-a="dz-try"]')
        pJ.wait_for_selector('.dz-mine .dz-mini', timeout=4000)
        snap(pJ, 'mine_try_390_fr')
        # écran Dés : dés du jet dans le résultat, puce de couleur dans l'historique
        view(pJ, 'des')
        pJ.click('.so-roller [data-a="ds-roll"][data-e="1d20"]')
        pJ.wait_for_selector('.so-result .dz-inline .dz-die', timeout=8000)
        settle(pJ, 900)
        # le résultat montre déjà les dés : pas de petite carte (ni celle, périmée, de « Lancer pour voir »)
        assert pJ.locator('.dz-mine .dz-mini').count() == 0
        snap(pJ, 'des_390_fr')
        no_overflow(pJ, 'Dés 390')
        # fiche : petite carte animée du lanceur
        view(pJ, 'fiche')
        btn = pJ.locator('[data-a="f-roll"][data-kind="skill"]').first
        if btn.count():
            btn.scroll_into_view_if_needed(); btn.click()
            pJ.wait_for_selector('.dz-mine .dz-mini', timeout=8000)
            txt = pJ.inner_text('.dz-mine .dz-mini') if pJ.locator('.dz-mine .dz-mini').count() else ''
            assert 'Compétence' in txt, txt
            snap(pJ, 'fiche_mini_390_fr')
        # sarah (anglais, PC 1366) : « Dice look » sans un mot de français
        view(pS, 'settings/des')
        pS.wait_for_selector('#ou-s-des .dz-preview', timeout=8000)
        settle(pS, 600)
        pS.locator('#ou-s-des').scroll_into_view_if_needed()
        txt = pS.inner_text('#ou-s-des')
        assert 'Dice look' in txt and 'Finish' in txt, txt
        assert not re.search(r'[éèêàùç]|\b(Mes|dés|Matière|Couleur|Chiffres)\b', txt), txt
        snap(pS, 'mine_1366_en')
        no_overflow(pS, 'Dice look 1366')
        view(pS, 'des')
        pS.click('.so-roller [data-a="ds-roll"][data-e="1d20"]')
        pS.wait_for_selector('.so-result .dz-inline .dz-die', timeout=8000)
        settle(pS, 900)
        snap(pS, 'des_1366_en')
    finally:
        set_look(pJ, None)
        for c, p, label in ((cJ, pJ, 'julien'), (cS, pS, 'sarah')):
            clean(p); assert_clean(p, label)
            c.close()


# ------------------------------------------------------------------------------------------------ 5
@test('dés · écran Dés : « Critique ! » pour une attaque seulement, « 20 naturel » pour un jet de sauvegarde contre la mort (julien, 390 FR, vrais dés)', real=True)
def t_des_crit(b):
    cJ, pJ = open_as(b, 'julien')
    before = pJ.evaluate('window.__GDG.prefs.userPrefs().dice') or 'app'
    try:
        pJ.evaluate("(p) => window.__GDG.prefs.setUserPrefs(p)", {'dice': 'physical'})
        view(pJ, 'des')
        pJ.wait_for_selector('.so-roller', timeout=8000)
        pJ.click('.so-roller label:has(input[name="ds-vis"][value="private"])'); settle(pJ, 200)

        def given(n, wait_text):
            pJ.wait_for_selector('dialog.sheet[open].sv-given input[name="g0"]', timeout=5000)
            pJ.fill('dialog.sheet[open] input[name="g0"]', str(n))
            pJ.click('dialog.sheet[open] [data-ok]')
            pJ.wait_for_function("(t) => document.querySelector('.so-result')?.textContent.includes(t)", arg=wait_text, timeout=8000)
            settle(pJ, 300)
            return pJ.inner_text('.so-result'), pJ.get_attribute('.so-result', 'class')

        # 20 naturel d'un jet de sauvegarde contre la mort (bouton rapide de la fiche) : pas un coup critique
        pJ.click('.so-quickrolls [data-a="ds-roll"][data-l*="contre la mort"]')
        txt, cls = given(20, '20 naturel')
        assert 'Critique' not in txt and ' crit' not in cls, (txt, cls)
        snap(pJ, 'des_nat20_save_390_fr')
        hist = pJ.locator('.so-hist li').first
        assert 'contre la mort' in hist.inner_text() and 'ok' not in (hist.locator('.so-htotal').get_attribute('class') or '').split(), hist.inner_text()
        # 20 naturel d'une attaque : coup critique, mis en valeur dans le résultat et l'historique
        pJ.fill('#ds-label', 'Attaque à la rapière')
        pJ.click('.so-roller [data-a="ds-roll"][data-e="1d20"]')
        txt, cls = given(20, 'Critique')
        assert 'Critique !' in txt and ' crit' in cls and '20 naturel' not in txt, (txt, cls)
        pJ.wait_for_function("document.querySelector('.so-hist li')?.textContent.includes('rapière')", timeout=8000)
        assert 'ok' in pJ.locator('.so-hist li').first.locator('.so-htotal').get_attribute('class').split()
        no_overflow(pJ, 'Dés 390 critique')
    finally:
        pJ.evaluate("(p) => window.__GDG.prefs.setUserPrefs(p)", {'dice': before})
        clean(pJ); assert_clean(pJ, 'julien')
        cJ.close()

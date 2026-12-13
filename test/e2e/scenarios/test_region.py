# -*- coding: utf-8 -*-
"""2.4 (lot 3, M5) carte de région vivante, contre le VRAI serveur (run.py --real).
Noah (MJ, anglais, PC) ouvre une carte de région en hexagones sous brouillard, l'active (danger selon la distance),
choisit une case, « Start here » reliée à une expédition validée, puis avance de deux cases par « Move towards » :
temps de marche, jet de rencontre proposé (lancé par le serveur ; une rencontre se note sur la case), cases
dégagées. Il pose un danger sur une case et y note un événement. julien (français, téléphone 390) voit la route en
cours, le groupe, les cases ouvertes, le journal de la case (danger, événement, expédition passée) et la route sur la
carte de l'expédition. Pas de débordement à 390 px, contraste AA, aucun mot français chez Noah."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, low_contrast

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|pour|avec|Région|Avancer|Partir|marche|Danger :)\b')
COLS, ROWS, S = 10, 8, 40
CELLS = 'p' * 20 + 'f' * 20 + 'h' * 20 + 'm' * 10 + 's' * 10
TOP = 'dialog.sheet[open]:not(.out)'


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def center(i):
    c, r = i % COLS, i // COLS
    return S * (1 + 1.5 * c), S * 3 ** 0.5 * (r + 0.5 + 0.5 * (c & 1))


def tap_cell(p, i, w, h):
    """Touche le centre d'une case (la scène peut être zoomée : on passe par le calque transformé) jusqu'à ce que son
    panneau s'ouvre : un rendu qui remplace la scène entre l'appui et le relâchement (temps réel après un pas) perd le
    clic, et un second toucher sur une case déjà choisie la referme."""
    sel = f'[data-key="rgc-{i}"]'
    for _ in range(4):
        if p.locator(sel).count():
            return
        # la scène d'abord à l'écran (après un pas, la page a pu défiler jusqu'aux boutons du panneau)
        p.locator('.ct-pz').scroll_into_view_if_needed(); settle(p, 120)
        box = p.locator('.mj-pz-layer').bounding_box()
        x, y = center(i)
        p.mouse.click(box['x'] + x / w * box['width'], box['y'] + y / h * box['height'])
        try:
            p.wait_for_selector(sel, timeout=2000)
            return
        except Exception:
            settle(p, 500)
    raise AssertionError(f'case {i} : panneau introuvable')


def measure(p, w, h, a, z):
    """Règle du plateau de la case a à la case z (glisser sur le calque, zoom compris) : texte du panneau."""
    p.click('[data-a="bt-tool"][data-t="ruler"]'); settle(p, 300)
    p.locator('.ct-pz').scroll_into_view_if_needed(); settle(p, 150)
    box = p.locator('.mj-pz-layer').bounding_box()
    (x0, y0), (x1, y1) = center(a), center(z)
    p.mouse.move(box['x'] + x0 / w * box['width'], box['y'] + y0 / h * box['height'])
    p.mouse.down()
    p.mouse.move(box['x'] + x1 / w * box['width'], box['y'] + y1 / h * box['height'], steps=10)
    p.mouse.up(); settle(p, 500)
    return p.inner_text('.ct-rulerout').strip()


def dismiss_encounter(p, note=None):
    """Après un pas : « Encounter roll? » → Roll ; une rencontre se note sur la case."""
    p.wait_for_selector(f'{TOP} [data-pick="roll"]', timeout=6000)
    p.click(f'{TOP} [data-pick="roll"]')
    p.wait_for_selector(f'{TOP} [data-pick="roll"]', state='detached', timeout=6000)
    settle(p, 600)
    if p.locator(f'{TOP} [data-pick="log"]').count():
        p.click(f'{TOP} [data-pick="log"]')
        p.wait_for_selector(f'{TOP} [name="text"]', timeout=5000)
        p.fill(f'{TOP} [name="text"]', note or 'Tracks of a large beast')
        p.click(f'{TOP} [data-ok]')
        p.wait_for_selector(f'{TOP} [name="text"]', state='detached', timeout=5000)
        return True
    return False


@test('carte de région vivante : route d’une expédition case par case, cases dégagées, temps de marche, jet de rencontre, journal des cases', real=True)
def t_region(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    B = f'/api/campaigns/{cid}'
    cj, pj = new_page(b, w=390, h=844, real=True, lang='fr')
    login(pj, 'julien')
    pj.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000); settle(pj, 400)
    try:
        W, H = round(S * (1.5 * COLS + 0.5)), round(S * 3 ** 0.5 * (ROWS + 0.5))
        m = api(pn, 'POST', f'{B}/entries', {'type': 'map', 'title': 'The Western Reaches', 'visibility': 'group', 'data': {
            'grid': {'kind': 'hex', 'cols': COLS, 'rows': ROWS, 'cell': S, 'orient': 'flat', 'ox': 0, 'oy': 0, 'cells': f'p20f20h20m10s10', 'feat': 'a' * 80, 'pal': 'terrain'},
            'fog': {'on': True, 'rev': f'h{COLS * ROWS}'}, 'width': W, 'height': H}})
        assert m['status'] == 201, m
        mid = m['body']['id']
        ex = api(pj, 'POST', f'{B}/entries', {'type': 'expedition', 'title': 'Les galeries du Nain Rouge', 'visibility': 'group', 'collab': True, 'data': {'status': 'proposed', 'signups': [], 'date': '2030-01-10', 'time': '20:00'}})['body']
        assert api(pn, 'PATCH', f"{B}/entries/{ex['id']}", {'data': {**ex['data'], 'status': 'scheduled', 'gmApproved': True}, 'ifVersion': ex['version']})['status'] == 200
        # Noah : la carte, « Turn on the region map »
        go(pn, f'#/c/{cid}/carte/{mid}')
        pn.wait_for_selector('[data-key="rg-off"] [data-a="rg-settings"]', timeout=10000); settle(pn, 300)
        pn.click('[data-key="rg-off"] [data-a="rg-settings"]')
        pn.wait_for_selector(f'{TOP} [name="dist"]', timeout=5000)
        pn.fill(f'{TOP} [name="dist"]', '2')
        pn.click(f'{TOP} [data-ok]')
        pn.wait_for_selector('[data-key="rg"]', timeout=8000); settle(pn, 300)
        assert 'The party is not on the map' in pn.inner_text('[data-key="rg"]')
        # une case au milieu (22), « Start here », reliée à l'expédition
        tap_cell(pn, 22, W, H)
        pn.wait_for_selector('[data-key="rgc-22"] [data-a="rg-start"]', timeout=5000)
        pn.click('[data-key="rgc-22"] [data-a="rg-start"]')
        pn.wait_for_selector(f'{TOP} [name="exp"]', timeout=5000)
        assert pn.locator(f'{TOP} [name="exp"]').input_value() == ex['id'], 'expédition validée proposée'
        pn.click(f'{TOP} [data-ok]')
        pn.wait_for_selector('[data-key="rg-moves"] [data-a="rg-move"]', timeout=8000); settle(pn, 300)
        card = pn.inner_text('[data-key="rg"]')
        assert 'The party is in 0303' in card and 'Les galeries du Nain Rouge' in card, card
        assert pn.locator('[data-key="rg-moves"] [data-a="rg-move"]').count() == 6, 'six voisines'
        # premier pas : vers la forêt au sud (22 → 32)
        pn.click('[data-key="rg-moves"] [data-a="rg-move"][data-i="32"]')
        logged = dismiss_encounter(pn, 'Wolf tracks near the stream')
        pn.wait_for_function("() => /0304/.test(document.querySelector('[data-key=\"rg-where\"]')?.innerText || '')", timeout=8000)
        assert '1 cell(s) · 4 h of travel' in pn.inner_text('[data-key="rg-cur"]'), pn.inner_text('[data-key="rg-cur"]')
        # second pas
        pn.click('[data-key="rg-moves"] [data-a="rg-move"][data-i="42"]')
        dismiss_encounter(pn)
        pn.wait_for_function("() => /0305/.test(document.querySelector('[data-key=\"rg-where\"]')?.innerText || '')", timeout=8000)
        reg = api(pn, 'GET', f'{B}/entries/{mid}/region')['body']['region']
        steps = reg['routes'][0]['steps']
        assert [s['i'] for s in steps] == [22, 32, 42] and all('roll' in s['enc'] for s in steps[1:]), steps
        # danger et événement sur la case 32
        tap_cell(pn, 32, W, H)
        pn.wait_for_selector('[data-key="rgc-32"] [data-a="rg-set-danger"][data-d="2"]', timeout=5000)
        pn.click('[data-key="rgc-32"] [data-a="rg-set-danger"][data-d="2"]')
        pn.wait_for_selector('[data-key="rgc-32"] [data-a="rg-set-danger"][data-d="2"].on', timeout=5000)
        if not logged:
            pn.click('[data-key="rgc-32"] [data-a="rg-log"]')
            pn.wait_for_selector(f'{TOP} [name="text"]', timeout=5000)
            pn.fill(f'{TOP} [name="text"]', 'Wolf tracks near the stream')
            pn.click(f'{TOP} [data-ok]')
        pn.wait_for_selector('[data-key="rgc-32"] .rg-log:has-text("Wolf tracks near the stream")', timeout=6000); settle(pn, 400)
        side = pn.inner_text('.mj-map-side')
        left = sorted(set(side[max(0, m.start() - 20):m.end() + 20] for m in FRENCH.finditer(side)))
        left = [x for x in left if not any(k in x for k in ('Nain Rouge', 'galeries', 'Les galeries'))]
        assert not left, left
        assert not low_contrast(pn, '.mj-map-side'), low_contrast(pn, '.mj-map-side')
        assert pn.locator('.ct-region-svg .rg-route.cur').count() == 1 and pn.locator('.ct-region-svg .rg-party').count() == 1
        shot(pn, 'region_mj_1366_en')
        pn.evaluate('window.scrollTo(0, 0)'); settle(pn, 300)
        shot(pn, 'region_carte_1366_en')
        # julien : la route, le groupe, les cases dégagées, le journal de la case
        go(pj, f'#/c/{cid}/carte/{mid}')
        pj.wait_for_selector('[data-key="rg"]', timeout=10000); settle(pj, 600)
        card = pj.inner_text('[data-key="rg"]')
        assert 'Le groupe est en 0305' in card and '2 case(s) · 8 h de marche' in card, card
        assert pj.locator('[data-key="rg"] [data-a="rg-move"]').count() == 0, 'pas de commandes pour un joueur'
        e = api(pj, 'GET', f'{B}/entries/{mid}')['body']
        assert e['data']['grid']['cells'] != f'?{COLS * ROWS}', 'cases dégagées'
        assert 'region' not in e['data']
        jr = api(pj, 'GET', f'{B}/entries/{mid}/region')['body']['region']
        assert all('enc' not in s for s in jr['routes'][0]['steps']), 'jets du MJ invisibles'
        tap_cell(pj, 32, W, H)
        pj.wait_for_selector('[data-key="rgc-32"]', timeout=5000); settle(pj, 300)
        jc = pj.inner_text('[data-key="rgc-32"]')
        assert 'Danger : Dangereux' in jc and 'Wolf tracks near the stream' in jc and 'Les galeries du Nain Rouge' in jc, jc
        assert pj.locator('[data-key="rgc-32"] [data-a="rg-set-danger"]').count() == 0
        no_overflow(pj, 'région 390')
        assert not low_contrast(pj, '.mj-map-side'), low_contrast(pj, '.mj-map-side')
        pj.locator('[data-key="rgc-32"]').scroll_into_view_if_needed(); settle(pj, 200)
        shot(pj, 'region_joueur_390_fr')
        # la carte de l'expédition montre la route
        go(pj, f'#/c/{cid}/expeditions')
        pj.wait_for_selector(f'[data-key="xr-{ex["id"]}"]', timeout=10000)
        assert 'Route en cours : 2 case(s), 8 h de marche' in pj.inner_text(f'[data-key="xr-{ex["id"]}"]')
        # 4.0.2 : la règle suit l'échelle de la région (6 milles par case) : deux hexagones = 12 milles (18 km), une
        # demi-journée de marche, comme l'échelle dessinée (et non plus « 2 hex · 10 ft »)
        go(pn, f'#/c/{cid}/carte/{mid}')
        pn.wait_for_selector('[data-a="bt-tool"][data-t="ruler"]', timeout=10000); settle(pn, 400)
        ech = pn.text_content('.c4-echelle')
        assert 'miles)' in ech and 'of travel' in ech, ech
        assert measure(pn, W, H, 22, 24) == '2 hexes · 12 miles (18 km) · 0.5 days of travel', pn.inner_text('.ct-rulerout')
        assert '12 mi' in (pn.text_content('.ct-ruler') or '') or pn.locator('.ct-ruler text:has-text("12 mi")').count() >= 1, 'étiquette courte sur la carte'
        go(pj, f'#/c/{cid}/carte/{mid}')
        pj.wait_for_selector('[data-a="bt-tool"][data-t="ruler"]', timeout=10000); settle(pj, 400)
        assert measure(pj, W, H, 22, 24) == '2 hexagones · 18 km · 0,5 jour de marche', pj.inner_text('.ct-rulerout')
        assert '(45 km)' in pj.text_content('.c4-echelle') or 'km)' in pj.text_content('.c4-echelle'), pj.text_content('.c4-echelle')
        pn.click('[data-a="bt-tool"][data-t=""]'); pj.click('[data-a="bt-tool"][data-t=""]'); settle(pn, 300)
        clean(pn); clean(pj)
        assert_clean(pn, 'noah'); assert_clean(pj, 'julien')
    finally:
        cn.close(); cj.close()

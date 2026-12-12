# -*- coding: utf-8 -*-
"""3.1 (lot 6, chantier monde-atlas) contre le VRAI serveur (run.py --real) : lumière et météo du monde (VP12), fond
animé par thème (VP19), monde qui avance entre les sessions (MJ4), atlas à plusieurs niveaux (MJ5), documents à révéler
par morceaux (MJ10). Filtre commun : « monde-atlas »."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, low_contrast

TOP = 'dialog.sheet[open]'

# contraste des jetons de fond (teintés sur <body>) et de leurs textes, mesuré dans la page (canvas d'un pixel)
CONTRASTES = r"""() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const g = cv.getContext('2d', { willReadFrequently: true });
  const i = document.createElement('i'); document.body.appendChild(i);
  const rgb = (p) => { i.style.color = `var(${p})`; const c = getComputedStyle(i).color; g.clearRect(0, 0, 1, 1); g.fillStyle = '#000'; g.fillStyle = c; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2]]; };
  const lum = (c) => { const f = (x) => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const k = (a, b) => { const [x, y] = [lum(rgb(a)), lum(rgb(b))].sort((m, n) => n - m); return Math.round((x + 0.05) / (y + 0.05) * 100) / 100; };
  const out = { bgInk: k('--bg-ink', '--bg'), ink: k('--ink', '--surface'), ink2: k('--ink', '--surface2'), muted: k('--muted', '--surface') };
  i.remove(); return out;
}"""


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def gm_and_player(b, w_gm=1366, w_pl=390, reduced=True, query=''):
    cn, pn = new_page(b, w=w_gm, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    cj, pj = new_page(b, w=w_pl, h=844, real=True, lang='fr', reduced=reduced, query=query)
    login(pj, 'julien')
    pj.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000); settle(pj, 400)
    return cn, pn, cj, pj, cid


@test('monde-atlas · lumière : la nuit teinte l’accueil (contraste AA) ; la pluie choisie par le MJ tombe sur l’accueil et l’écran de table', real=True)
def t_lumiere(b):
    cn, pn, cj, pj, cid = gm_and_player(b)
    B = f'/api/campaigns/{cid}'
    before = api(pn, 'GET', B)['body']['settings']
    tok = None
    try:
        # midi : la campagne suit le temps de jeu, aucune teinte
        r = api(pn, 'PATCH', B, {'settings': {'gameDate': None, 'clock': {'day': 40, 'minute': 12 * 60}}})
        assert r['status'] == 200, r
        go(pj, f'#/c/{cid}/dashboard')
        pj.wait_for_selector('.view-dashboard', timeout=8000)
        pj.wait_for_function("document.documentElement.dataset.lumiere === 'midday'", timeout=6000)
        assert pj.evaluate("document.body.style.getPropertyValue('--bg')") == '', 'midi : pas de teinte'
        assert pj.evaluate('grimoireMonde.lumiereDuMonde().moment') == 'jour'
        shot(pj, 'monde-lumiere-midi-390')
        # 23 h : la nuit tombe chez le joueur (temps réel), fonds teintés à clarté égale, contraste AA partout
        api(pn, 'PATCH', B, {'settings': {'clock': {'day': 40, 'minute': 23 * 60}}})
        pj.wait_for_function("document.documentElement.dataset.lumiere === 'night'", timeout=8000); settle(pj, 300)
        assert 'color-mix' in pj.evaluate("document.body.style.getPropertyValue('--bg')")
        l = pj.evaluate('grimoireMonde.lumiereDuMonde()')
        assert l['moment'] == 'nuit' and l['phase'] == 'night' and l['meteo'] == 'clair' and l['actif'], l
        k = pj.evaluate(CONTRASTES)
        assert all(v >= 4.5 for v in k.values()), k
        bad = low_contrast(pj)
        assert not bad, bad
        shot(pj, 'monde-lumiere-nuit-390')
        # le MJ choisit le temps : pluie forte (Temps et voyage → Choisir le temps)
        go(pn, f'#/c/{cid}/voyage')
        pn.wait_for_selector('[data-key="tmcard"] [data-a="tm-choose"]', timeout=10000); settle(pn, 300)
        pn.click('[data-key="tmcard"] [data-a="tm-choose"]')
        d = pn.locator(TOP).last
        d.locator('#f-precip').select_option('rain:heavy'); d.locator('#f-wind').select_option('windy')
        d.locator('[data-ok]').click(); settle(pn, 900)
        w = api(pn, 'GET', B)['body']['settings']['clock']['weather']
        assert w['precip'] == {'kind': 'rain', 'level': 'heavy'} and w['chosen'] and w['day'] == 40, w
        assert pn.locator('[data-key="tm-wtext"]').count() == 1
        # chez le joueur (animations réduites) : la pluie fixe sur l'accueil, et seulement sur l'accueil
        pj.wait_for_selector('#fv-fixe[data-meteo="pluie"]', state='attached', timeout=8000)
        assert pj.evaluate('grimoireMonde.lumiereDuMonde().meteo') == 'pluie'
        assert pj.locator('canvas#fv').count() == 0, 'animations réduites : aucun fond animé'
        k = pj.evaluate(CONTRASTES)
        assert all(v >= 4.5 for v in k.values()), k
        bad = low_contrast(pj)
        assert not bad, bad
        no_overflow(pj, 'accueil sous la pluie')
        shot(pj, 'monde-pluie-accueil-390')
        go(pj, f'#/c/{cid}/wiki'); settle(pj, 400)
        assert pj.locator('#fv-fixe').count() == 0, 'la pluie ne tombe que sur l’accueil'
        go(pj, f'#/c/{cid}/dashboard'); pj.wait_for_selector('#fv-fixe', state='attached', timeout=6000)
        # écran de table : lumière et pluie venues du serveur (état « monde »)
        tok = api(pn, 'POST', B + '/display-tokens', {'label': 'Monde'})['body']
        ct, tv = new_page(b, w=1920, h=1080, real=True, lang='fr', hash='#/tv/' + tok['token'])
        try:
            st = api(tv, 'GET', f"/api/display/{tok['token']}")['body']
            assert st['monde']['phase'] == 'night' and st['monde']['effet']['genre'] == 'pluie', st.get('monde')
            tv.wait_for_selector('#fv-fixe[data-meteo="pluie"]', state='attached', timeout=8000)
            tv.wait_for_function("document.documentElement.dataset.lumiere === 'night'", timeout=6000)
            shot(tv, 'monde-pluie-tv-1920')
            clean(tv); assert_clean(tv, 'écran de table')
        finally:
            ct.close()
        # « Lumière du monde » coupée sur cet appareil (Réglages → Apparence) : plus de teinte
        go(pj, f'#/c/{cid}/settings/apparence')
        pj.wait_for_selector('[data-a="lm-teinte"]', timeout=8000)
        pj.click('label:has([data-a="lm-teinte"])'); settle(pj, 300)
        assert pj.evaluate("document.body.style.getPropertyValue('--bg')") == ''
        assert not pj.evaluate("document.documentElement.classList.contains('lm-on')")
        for p, label in ((pn, 'MJ'), (pj, 'joueur')):
            clean(p); assert_clean(p, label)
    finally:
        if tok:
            api(pn, 'DELETE', f"{B}/display-tokens/{tok['ref']}")
        api(pn, 'PATCH', B, {'settings': {'clock': before.get('clock'), 'gameDate': before.get('gameDate')}})
        cn.close(); cj.close()


@test('monde-atlas · fond animé : vivant sur l’accueil (WebGL, couleurs sûres), coupé par les animations réduites, l’économie d’énergie et le réglage', real=True)
def t_fond(b):
    cj, pj = new_page(b, w=1366, h=900, real=True, lang='fr', reduced=False, query='?e2e=1&fond')
    login(pj, 'julien')
    pj.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000); settle(pj, 400)
    cid = pj.evaluate("location.hash.split('/')[2]")
    try:
        go(pj, f'#/c/{cid}/dashboard')
        pj.wait_for_selector('.view-dashboard', timeout=8000)
        gl2 = pj.evaluate("!!document.createElement('canvas').getContext('webgl2')")
        if gl2:
            pj.wait_for_selector('canvas#fv', state='attached', timeout=8000)
            pj.wait_for_function('() => document.documentElement.dataset.fond', timeout=6000)
            e = pj.evaluate('grimoireMonde.etatFond()')
            fam = pj.evaluate('document.documentElement.dataset.famille')
            assert e['actif'] and e['mode'], e
            assert 0 < e['alpha'] <= 0.55, e
            # derrière tout : position fixe, z-index -1, ne capte aucun clic
            css = pj.evaluate("(() => { const s = getComputedStyle(document.getElementById('fv')); return [s.position, s.zIndex, s.pointerEvents]; })()")
            assert css == ['fixed', '-1', 'none'], css
            pj.wait_for_timeout(3200)  # mesure des images par seconde (2,5 s)
            e = pj.evaluate('grimoireMonde.etatFond()')
            print(f"    fond « {e['mode']} » ({fam}) : {e['ips']} i/s, qualité {e['qualite']}, opacité {e['alpha']}")
            bad = low_contrast(pj)
            assert not bad, bad
            shot(pj, f'monde-fond-{fam}-1366')
        else:
            assert pj.locator('canvas#fv').count() == 0
        # animations réduites (réglage de l'appareil) : plus de fond animé
        pj.evaluate("window.__GDG.prefs.setUserPrefs({ motion: 'reduced' })"); settle(pj, 500)
        assert pj.locator('canvas#fv').count() == 0, 'animations réduites : le fond animé est coupé'
        assert not pj.evaluate('document.documentElement.dataset.fond')
        pj.evaluate("window.__GDG.prefs.setUserPrefs({ motion: 'normal' })"); settle(pj, 500)
        if gl2:
            pj.wait_for_selector('canvas#fv', state='attached', timeout=6000)
        # réglage « Fond animé » : Coupé
        go(pj, f'#/c/{cid}/settings/apparence')
        pj.wait_for_selector('input[name="lm-fond"][value="off"]', state='attached', timeout=8000)
        pj.click('label:has(input[name="lm-fond"][value="off"])'); settle(pj, 300)
        go(pj, f'#/c/{cid}/dashboard'); settle(pj, 600)
        assert pj.locator('canvas#fv').count() == 0, 'réglage Coupé'
        # économie d'énergie : batterie à 15 % sans charge → fond fixe ; l'appareil branché, le fond revient (en direct)
        if gl2:
            pj.evaluate("localStorage.removeItem('gdg.fond')")
            cj.add_init_script("""(() => { const b = new EventTarget(); b.charging = false; b.level = 0.15; window.__batt = b;
              Object.defineProperty(navigator, 'getBattery', { configurable: true, value: () => Promise.resolve(b) }); })()""")
            pj.reload(); pj.wait_for_selector('.view-dashboard', timeout=8000); settle(pj, 900)
            assert pj.locator('canvas#fv').count() == 0, 'batterie faible, pas en charge : fond fixe'
            pj.evaluate("() => { window.__batt.charging = true; window.__batt.dispatchEvent(new Event('chargingchange')); }")
            pj.wait_for_selector('canvas#fv', state='attached', timeout=6000)
        clean(pj); assert_clean(pj, 'joueur')
    finally:
        pj.evaluate("localStorage.removeItem('gdg.fond')")
        cj.close()


@test('monde-atlas · factions et horloges, puis « pendant ce temps… » proposé, corrigé, validé et publié à la table', real=True)
def t_pendant(b):
    cn, pn, cj, pj, cid = gm_and_player(b)
    B = f'/api/campaigns/{cid}'
    before = api(pn, 'GET', B)['body']['settings']
    P = '[data-key="p-tools"]'
    try:
        api(pn, 'PATCH', B, {'settings': {'gameDate': None, 'clock': {'day': 40, 'minute': 480}}})
        f = api(pn, 'POST', f'{B}/entries', {'type': 'faction', 'title': 'The Moon Cult', 'visibility': 'group'})['body']
        q = api(pn, 'POST', f'{B}/entries', {'type': 'quest', 'title': 'The Sunken Temple', 'visibility': 'group', 'data': {'status': 'active'}})['body']
        go(pn, f'#/c/{cid}/ecran-mj')
        pn.wait_for_selector(P, timeout=10000); settle(pn, 400)
        pn.click(f'{P} label:has(input[name="mjt-tab"][value="clocks"])'); settle(pn, 400)
        # une horloge cachée, reliée à la faction et à la quête, qui avance de 2 à chaque « pendant ce temps… »
        pn.fill(f'{P} #clk-title', 'The cult recruits in secret')
        pn.click(f'{P} form[data-form="clk-new"] label:has(input[value="6"])')
        pn.click(f'{P} form[data-form="clk-new"] button[type="submit"]')
        row = f'{P} .clk-li:has-text("The cult recruits in secret")'
        pn.wait_for_selector(row, timeout=6000); settle(pn, 300)
        pn.click(f'{row} [data-a="clk-edit"]')
        d = pn.locator(TOP).last
        d.locator('#f-faction').select_option(f['id']); d.locator('#f-quest').select_option(q['id'])
        d.locator('#f-per').select_option('session'); d.locator('#f-n').fill('2')
        d.locator('#f-consequence').fill('The cult opens the gate.')
        d.locator('[data-ok]').click(); settle(pn, 700)
        pn.wait_for_function("() => /faction: The Moon Cult/.test(document.querySelector('[data-key=\"p-tools\"] .clk-li')?.innerText || '')", timeout=6000)
        cl = [e for e in api(pn, 'GET', f'{B}/entries?type=clock&full=1')['body']['items'] if e['title'] == 'The cult recruits in secret'][0]
        assert cl['data']['faction'] == f['id'] and cl['data']['pace'] == {'per': 'session', 'n': 2}, cl['data']
        # six jours passent ; le MJ demande la proposition
        api(pn, 'PATCH', B, {'settings': {'clock': {'day': 46, 'minute': 480}}})
        settle(pn, 600)
        pn.wait_for_selector(f'{P} [data-a="pdt-proposer"]', timeout=6000)
        pn.click(f'{P} [data-a="pdt-proposer"]')
        pn.wait_for_selector(f'{P} #pdt-body', timeout=8000); settle(pn, 300)
        txt = pn.input_value(f'{P} #pdt-body')
        assert 'The Moon Cult' in txt and 'moves its plans forward' in txt, txt
        assert 'recruits' not in txt, 'horloge cachée : jamais nommée'
        assert pn.locator(f'{P} .pdt-av li').count() == 1
        shot(pn, 'monde-pendant-mj-1366')
        # rien chez le joueur tant que ce n'est pas validé
        go(pj, f'#/c/{cid}/dashboard'); pj.wait_for_selector('.view-dashboard', timeout=8000); settle(pj, 400)
        assert pj.locator('[data-key="pdt-card"]').count() == 0
        # le MJ corrige et valide
        pn.fill(f'{P} #pdt-body', txt + '\n\nThe bells ring across the valley.')
        pn.click(f'{P} [data-a="pdt-publier"]')
        pn.locator(TOP).last.locator('[data-ok]').click(); settle(pn, 900)
        cl = [e for e in api(pn, 'GET', f'{B}/entries?type=clock&full=1')['body']['items'] if e['title'] == 'The cult recruits in secret'][0]
        assert cl['data']['filled'] == 2, cl['data']
        # la table le voit sur l'accueil
        go(pj, f'#/c/{cid}/wiki'); go(pj, f'#/c/{cid}/dashboard')
        pj.wait_for_selector('[data-key="pdt-card"]', timeout=8000)
        card = pj.inner_text('[data-key="pdt-card"]')
        assert 'The bells ring across the valley.' in card and 'recruits' not in card, card
        pub = api(pj, 'GET', f'{B}/pendant')['body']['publie']
        assert 'recruits' not in str(pub) and 'opens the gate' not in str(pub), 'rien de secret dans les données publiées'
        bad = low_contrast(pj)
        assert not bad, bad
        no_overflow(pj, 'accueil avec « pendant ce temps… »')
        shot(pj, 'monde-pendant-joueur-390')
        for p, label in ((pn, 'MJ'), (pj, 'joueur')):
            clean(p); assert_clean(p, label)
    finally:
        api(pn, 'PATCH', B, {'settings': {'clock': before.get('clock'), 'gameDate': before.get('gameDate')}})
        cn.close(); cj.close()


ZOOMS = """() => { window.__atZooms = []; new MutationObserver(() => { const z = document.documentElement.dataset.atZoom; if (z) window.__atZooms.push(z); })
  .observe(document.documentElement, { attributes: true, attributeFilter: ['data-at-zoom'] }); }"""
CANARI_ATLAS = 'CANARI-atlas-e2e-51d0'


def hex_grid(cols, rows, fill='p'):
    return {'kind': 'hex', 'cols': cols, 'rows': rows, 'cell': 20, 'orient': 'flat', 'cells': f'{fill}{cols * rows}'}


@test('monde-atlas · atlas : zoom monde → région → donjon et retour ; repère vers le wiki ; carte et fiche cachées jamais trahies', real=True)
def t_atlas(b):
    cn, pn, cj, pj, cid = gm_and_player(b, w_pl=1366, reduced=False)
    B = f'/api/campaigns/{cid}'
    made = []
    try:
        def mk(body):
            r = api(pn, 'POST', f'{B}/entries', body)
            assert r['status'] == 201, r
            made.append(r['body']['id'])
            return r['body']
        world = mk({'type': 'map', 'title': 'The Known Realms', 'visibility': 'group', 'data': {'level': 'world', 'grid': hex_grid(14, 9, 'w')}})
        region = mk({'type': 'map', 'title': 'The Northern March', 'visibility': 'group', 'data': {'level': 'region', 'grid': hex_grid(12, 8, 'f')}})
        dungeon = mk({'type': 'map', 'title': 'The Drowned Crypt', 'visibility': 'group', 'data': {'level': 'dungeon', 'grid': {'kind': 'square', 'cols': 12, 'rows': 8, 'cell': 32, 'cells': '.96'}}})
        secret = mk({'type': 'map', 'title': f'Lair {CANARI_ATLAS}', 'visibility': 'gm', 'data': {'level': 'dungeon'}})
        npc = mk({'type': 'npc', 'title': 'Brannoc the ferryman', 'visibility': 'group', 'body': 'Takes coins, asks no questions.'})
        npc_gm = mk({'type': 'npc', 'title': f'The lich {CANARI_ATLAS}', 'visibility': 'gm'})

        def pin(parent, title, target, x, y, vis='group'):
            return mk({'type': 'pin', 'title': title, 'parentId': parent['id'], 'visibility': vis, 'data': {'x': x, 'y': y, 'entryId': target['id'], 'revealed': vis == 'group'}})
        p_region = pin(world, 'The northern road', region, 0.3, 0.35)
        p_dungeon = pin(region, 'A stair under the hill', dungeon, 0.62, 0.55)
        p_npc = pin(region, 'The ferry', npc, 0.2, 0.7)
        p_secret = pin(region, 'A cold wind', secret, 0.8, 0.2)
        p_lich = pin(region, 'A ruined tower', npc_gm, 0.45, 0.25)

        # le joueur ouvre la carte du monde : la région est « plus près »
        go(pj, f'#/c/{cid}/carte/{world["id"]}')
        pj.wait_for_selector(f'.at-pres [data-id="{region["id"]}"]', timeout=10000); settle(pj, 400)
        pj.evaluate(ZOOMS)
        # 4.0 (cartes-v4-2) : le repère qui mène à la région se dessine (blason) et porte son nom sous le dessin
        assert pj.locator(f'.mj-pin.at-repere-region[data-id="{p_region["id"]}"] .at-rep').count() == 1
        assert pj.inner_text(f'.mj-pin[data-id="{p_region["id"]}"] .at-rep-nom') == 'The northern road'
        # entrer par le repère : la carte de la région grandit depuis lui (transition nommée du lot 2)
        pj.click(f'.mj-pin[data-id="{p_region["id"]}"]')
        pj.wait_for_selector(f'.at-entrer [data-id="{region["id"]}"]', timeout=5000)
        shot(pj, 'monde-atlas-monde-1366')
        pj.click(f'.at-entrer [data-id="{region["id"]}"]')
        pj.wait_for_function(f"document.querySelector('.mj-h2')?.textContent === 'The Northern March' && location.hash.endsWith('{region['id']}')", timeout=8000)
        settle(pj, 700)
        assert pj.evaluate('window.__atZooms') == ['in'], pj.evaluate('window.__atZooms')
        assert pj.locator('.at-fil li').count() == 2
        # plus près : le donjon seulement (la carte cachée n'apparaît pas)
        assert pj.locator('.at-pres .at-lien').count() == 1, pj.inner_text('.at-bar')
        assert pj.get_attribute(f'.at-pres [data-id="{dungeon["id"]}"]', 'data-pin') == p_dungeon['id']
        # repères dessinés : porte pour le donjon ; le repère vers une fiche du wiki reste une goutte
        assert pj.locator(f'.mj-pin.at-repere-dungeon[data-id="{p_dungeon["id"]}"]').count() == 1
        assert pj.locator(f'.mj-pin[data-id="{p_npc["id"]}"]:not(.at-repere)').count() == 1
        shot(pj, 'monde-atlas-region-1366')
        pj.click(f'.at-pres [data-id="{dungeon["id"]}"]')
        pj.wait_for_function("document.querySelector('.mj-h2')?.textContent === 'The Drowned Crypt'", timeout=8000); settle(pj, 700)
        assert pj.evaluate('window.__atZooms') == ['in', 'in']
        fil = pj.inner_text('.at-fil')
        assert 'The Known Realms' in fil and 'The Northern March' in fil and 'The Drowned Crypt' in fil, fil
        assert pj.locator('.at-fil [aria-current="page"]').count() == 1
        shot(pj, 'monde-atlas-donjon-1366')
        # retour au monde par le fil d'Ariane (zoom arrière), puis le bouton Précédent du navigateur
        pj.click(f'.at-fil [data-id="{world["id"]}"]')
        pj.wait_for_function("document.querySelector('.mj-h2')?.textContent === 'The Known Realms'", timeout=8000); settle(pj, 700)
        assert pj.evaluate('window.__atZooms') == ['in', 'in', 'out']
        pj.go_back()
        pj.wait_for_function("document.querySelector('.mj-h2')?.textContent === 'The Drowned Crypt'", timeout=8000); settle(pj, 300)
        # point d'intérêt vers le wiki : la région, le repère du passeur, sa fiche
        go(pj, f'#/c/{cid}/carte/{region["id"]}')
        pj.wait_for_function("document.querySelector('.mj-h2')?.textContent === 'The Northern March'", timeout=8000)
        pj.wait_for_selector(f'.mj-pin[data-id="{p_npc["id"]}"]', timeout=5000); settle(pj, 300)
        # repères vers une carte ou une fiche cachées : visibles, sans lien (ni identifiant ni titre)
        for p in (p_secret, p_lich):
            pj.click(f'.mj-pin[data-id="{p["id"]}"]')
            pj.wait_for_selector(f'[data-key="det-{p["id"]}"]', timeout=5000); settle(pj, 200)
            det = pj.locator(f'[data-key="det-{p["id"]}"]')
            assert det.locator('a').count() == 0, det.inner_html()
        pins = api(pj, 'GET', f'{B}/entries?type=pin&parent={region["id"]}&limit=500&full=1')['body']['items']
        by = {p['id']: p for p in pins}
        assert by[p_npc['id']]['data'].get('entryId') == npc['id']
        assert 'entryId' not in by[p_secret['id']]['data'] and 'entryId' not in by[p_lich['id']]['data'], by
        atlas = api(pj, 'GET', f'{B}/atlas')
        assert secret['id'] not in str(atlas['body']) and CANARI_ATLAS not in str(atlas['body'])
        assert CANARI_ATLAS not in pj.content() and secret['id'] not in pj.content() and npc_gm['id'] not in pj.content()
        assert not any(CANARI_ATLAS in k for k in pj.evaluate("Object.keys(localStorage).map((k) => k + '=' + localStorage.getItem(k))"))
        pj.click(f'.mj-pin[data-id="{p_npc["id"]}"]')
        link = pj.locator(f'[data-key="det-{p_npc["id"]}"] a[href*="{npc["id"]}"]')
        link.wait_for(timeout=5000)
        link.click()
        pj.wait_for_function("document.querySelector('.view-wiki h1, .view-wiki .wk-head')?.textContent.includes('Brannoc')", timeout=8000)
        # le MJ range une carte : niveau dans l'atlas (liste fermée)
        go(pn, f'#/c/{cid}/carte/{world["id"]}')
        pn.wait_for_selector('.at-niv select', timeout=10000); settle(pn, 300)
        assert pn.input_value('.at-niv select') == 'world'
        assert pn.locator('.at-pres .at-lien').count() == 1
        bad = low_contrast(pj)
        assert not bad, bad
        for p, label in ((pn, 'MJ'), (pj, 'joueur')):
            clean(p); assert_clean(p, label)
    finally:
        for i in reversed(made):
            api(pn, 'DELETE', f'{B}/entries/{i}')
        cn.close(); cj.close()


CANARI_MX = 'CANARI-morceaux-e2e-7c3a'


def png(w, h):
    """Petite image PNG (dégradé) écrite à la main : la carte que le MJ découpe dans son navigateur."""
    import struct
    import zlib
    rows = b''.join(b'\x00' + bytes(v for x in range(w) for v in (x * 255 // w, y * 255 // h, 140)) for y in range(h))

    def chunk(tag, data):
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


def sans_404_voulus(p):
    """Les refus que le scénario provoque exprès (lecture interdite → 404) ne sont pas des erreurs de la page."""
    settle(p, 200)
    p.errors[:] = [e for e in p.errors if 'status of 404' not in e]


def donner_ui(pn, piece_sel, mode, uid=None):
    """Le MJ donne un morceau par la feuille « Donner » : 'group', 'some' (uid) ou 'gm'."""
    pn.click(f'{piece_sel} [data-a="mx-donner"]')
    pn.wait_for_selector(TOP, timeout=5000); settle(pn, 200)
    if mode == 'some':
        pn.check(f'{TOP} input[name="u"][value="{uid}"]')
    else:
        pn.check(f'{TOP} input[name="a"][value="{mode}"]')
    pn.click(f'{TOP} [data-ok]')
    pn.wait_for_selector(TOP, state='detached', timeout=5000); settle(pn, 300)


@test('monde-atlas · lettre déchirée : le MJ donne les morceaux un par un, le joueur voit la lettre se recoller (temps réel, révélation animée) ; carte découpée chez le MJ', real=True)
def t_lettre(b):
    cn, pn, cj, pj, cid = gm_and_player(b, w_gm=1366, w_pl=390, reduced=False)
    B = f'/api/campaigns/{cid}'
    made = []
    try:
        uid = api(pj, 'GET', '/api/me')['body']['user']['id']
        r = api(pn, 'POST', f'{B}/documents', {'kind': 'letter', 'title': 'A torn letter', 'pieces': [
            {'body': 'Meet me at the old mill'}, {'body': 'when the bells ring twice.'}, {'body': f'Tell no one. {CANARI_MX}'}]})
        assert r['status'] == 201, r
        doc = r['body']['document']; made.append(doc['id'])
        p0, p1, p2 = [p['id'] for p in r['body']['pieces']]
        assert all(p['to'] == [] for p in r['body']['pieces'])
        # QA5 : une carte jamais donnée (titre et morceau canari)
        r = api(pn, 'POST', f'{B}/documents', {'kind': 'map', 'title': f'Hidden map {CANARI_MX}', 'pieces': [{'title': f'Shard {CANARI_MX}'}, {}]})
        assert r['status'] == 201, r
        made.append(r['body']['document']['id'])
        # le joueur ne voit rien encore
        go(pj, f'#/c/{cid}/documents')
        pj.wait_for_selector('.view-documents [data-key="gal"]', timeout=10000); settle(pj, 300)
        assert pj.locator(f'[data-a="mx-ouvrir"][data-id="{doc["id"]}"]').count() == 0
        assert api(pj, 'GET', f'{B}/documents/{doc["id"]}')['status'] == 404
        sans_404_voulus(pj)
        # le MJ ouvre la lettre et donne le premier morceau au seul joueur
        go(pn, f'#/c/{cid}/documents')
        pn.click(f'[data-key="ready"] button.btn[data-a="mx-ouvrir"][data-id="{doc["id"]}"]')
        pn.wait_for_selector(f'.mx-doc[data-key="mx-{doc["id"]}"] .mx-lettre', timeout=8000); settle(pn, 300)
        assert pn.locator('.mx-lettre .mx-garde').count() == 3
        donner_ui(pn, f'.mx-bande-w[data-mx-piece="{p0}"]', 'some', uid)
        pn.wait_for_function('document.querySelectorAll(".mx-lettre .mx-garde").length === 2', timeout=5000)
        # chez le joueur : le document arrive (temps réel), il l'ouvre : un morceau, deux en creux, révélation
        pj.wait_for_selector(f'button.btn[data-a="mx-ouvrir"][data-id="{doc["id"]}"]', timeout=8000)
        pj.click(f'button.btn[data-a="mx-ouvrir"][data-id="{doc["id"]}"]')
        pj.wait_for_selector(f'.mx-doc[data-key="mx-{doc["id"]}"][data-moment]', timeout=8000); settle(pj, 300)
        assert pj.locator('.mx-lettre [data-mx-piece]').count() == 1
        assert pj.locator('.mx-lettre .mx-manque').count() == 2
        assert pj.get_attribute(f'.mx-doc[data-key="mx-{doc["id"]}"]', 'data-moment') == 'big'
        assert 'Meet me at the old mill' in pj.inner_text('.mx-lettre')
        assert '1' in pj.inner_text('[data-key="mx-count"]')
        # l'écran de table est allumé : rien de la lettre encore (le morceau donné au seul joueur n'y passe pas)
        tok = api(pn, 'POST', B + '/display-tokens', {'label': 'Morceaux'})['body']
        ct, tv = new_page(b, w=1920, h=1080, real=True, lang='en', reduced=False, hash='#/tv/' + tok['token'])
        try:
            tv.wait_for_selector('.tv[data-key="tv"]', timeout=10000); settle(tv, 800)
            assert 'Meet me at the old mill' not in tv.evaluate("document.body.innerText")
            # le deuxième à toute la table : la lettre se complète sous les yeux du joueur (éclat : un grand moment par minute)
            # (attente sur l'état : le deuxième morceau affiché et le moment « éclat » rendu avec lui, sans délai fixé)
            donner_ui(pn, f'.mx-bande-w[data-mx-piece="{p1}"]', 'group')
            pj.wait_for_function('document.querySelectorAll(".mx-lettre [data-mx-piece]").length === 2 && document.querySelector(".mx-doc")?.dataset.moment === "flash"', timeout=15000)
            # le liseré de l'arrivée tient aux rendus suivants (temps réel, liste rafraîchie) : il est dans le gabarit
            pj.evaluate('window.__GDG.app.render()'); settle(pj, 1400)
            assert pj.get_attribute('.mx-doc', 'data-moment') == 'flash'
            assert pj.locator('.mx-lettre .mx-manque').count() == 1
            assert 'when the bells ring twice.' in pj.inner_text('.mx-lettre')
            shot(pj, 'monde-atlas-lettre-390')
            shot(pn, 'monde-atlas-lettre-mj-1366')
            # écran de table : grand moment de révélation (compteur commun), puis la lettre recollée avec le seul morceau commun
            tv.wait_for_selector('.cin-tv-m[data-cin-moment="reveal"]', timeout=12000)
            assert 'A torn letter' in tv.inner_text('.cin-tv-m[data-cin-moment="reveal"]')
            shot(tv, 'monde-atlas-lettre-tv-revelation-1920')
            tv.click('.cin-tv-m[data-cin-moment="reveal"]')
            tv.wait_for_selector('.tv-rev .tv-revt', timeout=8000); settle(tv, 600)
            txt = tv.inner_text('.tv-rev')
            assert 'A torn letter' in txt and 'when the bells ring twice.' in txt, txt
            assert 'Meet me at the old mill' not in txt and CANARI_MX not in tv.content()
            shot(tv, 'monde-atlas-lettre-tv-1920')
            clean(tv); assert_clean(tv, 'écran de table')
        finally:
            api(pn, 'DELETE', f"{B}/display-tokens/{tok['ref']}")
            ct.close()
        # le troisième reste au MJ : ni son texte ni la carte cachée ne passent chez le joueur
        for txt in (pj.content(), str(api(pj, 'GET', f'{B}/documents/{doc["id"]}')['body']), str(api(pj, 'GET', f'{B}/entries?type=handout&visibility=shared&limit=100&full=1')['body'])):
            assert CANARI_MX not in txt and p2 not in txt
        assert not any(CANARI_MX in k for k in pj.evaluate("Object.keys(localStorage).map((k) => k + '=' + localStorage.getItem(k))"))
        # reprendre le premier : il disparaît chez le joueur
        donner_ui(pn, f'.mx-bande-w[data-mx-piece="{p0}"]', 'gm')
        pj.wait_for_function('document.querySelectorAll(".mx-lettre [data-mx-piece]").length === 1', timeout=8000)
        # carte au trésor : le MJ la découpe dans son navigateur (4 morceaux), en donne un ; le joueur voit ce fragment seul
        pn.click('[data-a="mx-new"]')
        pn.wait_for_selector(f'{TOP} .mx-form', timeout=5000)
        pn.fill(f'{TOP} [name="title"]', 'Treasure map')
        pn.check(f'{TOP} input[name="kind"][value="map"]')
        pn.set_input_files(f'{TOP} input[name="file"]', files=[{'name': 'carte.png', 'mimeType': 'image/png', 'buffer': png(160, 120)}])
        pn.fill(f'{TOP} [name="n"]', '4')
        pn.click(f'{TOP} [data-ok]')
        pn.wait_for_selector(TOP, state='detached', timeout=15000)
        pn.wait_for_function('document.querySelectorAll(".mx-carte .mx-frag").length === 4', timeout=10000)
        mid = pn.evaluate('document.querySelector(".mx-doc").dataset.key.slice(3)')
        made.append(mid)
        assert pn.evaluate('[...document.querySelectorAll(".mx-frag")].every((i) => i.complete && i.naturalWidth > 0)')
        frags = pn.evaluate('[...document.querySelectorAll(".mx-liste [data-a=mx-donner]")].map((x) => x.dataset.piece)')
        assert len(frags) == 4
        donner_ui(pn, f'.mx-liste li:nth-child(2)', 'some', uid)
        pj.click('[data-a="mx-fermer"]')
        pj.wait_for_selector(f'button.btn[data-a="mx-ouvrir"][data-id="{mid}"]', timeout=8000)
        pj.click(f'button.btn[data-a="mx-ouvrir"][data-id="{mid}"]')
        pj.wait_for_selector('.mx-carte .mx-frag', timeout=8000)
        pj.wait_for_function('[...document.querySelectorAll(".mx-frag")].every((i) => i.complete && i.naturalWidth > 0)', timeout=8000)
        assert pj.locator('.mx-carte .mx-frag').count() == 1
        assert pj.get_attribute('.mx-frag', 'data-mx-piece') == frags[1]
        # un fragment gardé : son image n'est pas servie au joueur
        st = api(pn, 'GET', f'{B}/documents/{mid}')['body']
        kept = [p for p in st['pieces'] if p['id'] != frags[1]][0]
        assert pj.evaluate('async (u) => (await fetch(u, { credentials: "same-origin" })).status', kept['image']) == 404
        assert api(pj, 'GET', f'/api/campaigns/{cid}/assets/{kept["data"]["assetId"]}')['status'] in (403, 404)
        sans_404_voulus(pj)
        settle(pj, 1200)
        shot(pj, 'monde-atlas-carte-morceaux-390')
        bad = low_contrast(pj)
        assert not bad, bad
        for p, label in ((pn, 'MJ'), (pj, 'joueur')):
            clean(p); assert_clean(p, label)
    finally:
        for i in reversed(made):
            api(pn, 'DELETE', f'{B}/entries/{i}')
        cn.close(); cj.close()


@test('monde-atlas · énigme : mauvaise réponse puis bonne, vérifiées par le serveur ; la récompense apparaît ; la réponse ne quitte jamais le serveur', real=True)
def t_enigme(b):
    cn, pn, cj, pj, cid = gm_and_player(b, w_gm=1366, w_pl=390, reduced=True)
    B = f'/api/campaigns/{cid}'
    made = []
    try:
        r = api(pn, 'POST', f'{B}/documents', {'kind': 'riddle', 'title': 'The sphinx at the gate', 'body': 'I have a mouth but never eat. What am I?',
                                             'answers': ['the river', CANARI_MX], 'pieces': [{'body': 'The gate grinds open onto a stair.'}]})
        assert r['status'] == 201, r
        doc = r['body']['document']; made.append(doc['id'])
        reward = r['body']['pieces'][0]['id']
        assert CANARI_MX not in str(r['body']) and 'the river' not in str(r['body'])
        # le MJ montre l'énigme à la table, par sa feuille
        go(pn, f'#/c/{cid}/documents')
        pn.click(f'[data-key="ready"] button.btn[data-a="mx-ouvrir"][data-id="{doc["id"]}"]')
        pn.wait_for_selector('.mx-enigme', timeout=8000); settle(pn, 300)
        donner_ui(pn, '.mx-enigme', 'group')
        # le joueur l'ouvre
        go(pj, f'#/c/{cid}/documents')
        pj.wait_for_selector(f'button.btn[data-a="mx-ouvrir"][data-id="{doc["id"]}"]', timeout=8000)
        pj.click(f'button.btn[data-a="mx-ouvrir"][data-id="{doc["id"]}"]')
        pj.wait_for_selector('form[data-form="mx-repondre"]', timeout=8000); settle(pj, 300)
        assert pj.locator('.mx-recomp').count() == 0
        # mauvaise réponse
        pj.fill('form[data-form="mx-repondre"] input[name="reponse"]', 'a door')
        pj.click('form[data-form="mx-repondre"] button[type="submit"]')
        pj.wait_for_selector('.mx-fb.bad', timeout=5000)
        assert '1' in pj.inner_text('.mx-fb.bad')
        assert pj.locator('.mx-recomp').count() == 0
        shot(pj, 'monde-atlas-enigme-faux-390')
        # bonne réponse (majuscules, accents, article et espaces ne comptent pas)
        pj.fill('form[data-form="mx-repondre"] input[name="reponse"]', '  The RIVER ')
        pj.click('form[data-form="mx-repondre"] button[type="submit"]')
        pj.wait_for_selector('.mx-fb.ok', timeout=5000)
        pj.wait_for_selector(f'.mx-recomp [data-mx-piece="{reward}"]', timeout=8000)
        pj.wait_for_selector('.mx-ok', timeout=5000); settle(pj, 300)
        assert 'The gate grinds open onto a stair.' in pj.inner_text('.mx-recomp')
        assert pj.locator('form[data-form="mx-repondre"]').count() == 0
        shot(pj, 'monde-atlas-enigme-juste-390')
        # le MJ le voit en direct : résolue, par qui
        pn.wait_for_selector('.mx-enigme .mx-ok', timeout=8000)
        assert pn.locator(f'.mx-recomp [data-mx-piece="{reward}"]:not(.mx-garde)').count() == 1
        shot(pn, 'monde-atlas-enigme-mj-1366')
        # QA5 : la réponse attendue (canari) ne quitte jamais le serveur
        for txt in (pj.content(), pn.content()):
            assert CANARI_MX not in txt
        for who in (pj, pn):
            for path in (f'{B}/documents/{doc["id"]}', f'{B}/entries/{doc["id"]}', f'{B}/entries?type=handout&visibility=shared&limit=100&full=1'):
                txt = str(api(who, 'GET', path)['body'])
                assert CANARI_MX not in txt and "'answers'" not in txt and "'salt'" not in txt, path
        bad = low_contrast(pj)
        assert not bad, bad
        for p, label in ((pn, 'MJ'), (pj, 'joueur')):
            clean(p); assert_clean(p, label)
    finally:
        for i in reversed(made):
            api(pn, 'DELETE', f'{B}/entries/{i}')
        cn.close(); cj.close()

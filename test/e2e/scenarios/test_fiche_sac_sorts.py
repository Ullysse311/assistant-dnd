# -*- coding: utf-8 -*-
"""Chantier fiche-sac-sorts (3.1, lot 5) contre le VRAI serveur (run.py --real) :
- VP3 : portrait dessiné (espèce, classe, couleur du joueur) et cadre selon le niveau ; photo recadrée et gravée, l'original
  gardé ; retour au portrait dessiné.
- VP9 : en-tête « parchemin vivant » (ruban du niveau, emblème de classe) ; contraste AA dans deux familles (une sombre).
- JO1 : sac en grille (bascule retenue), équiper par glisser-déposer sur la silhouette et par le menu « Équiper sur… » au
  clavier (le moteur dit « +2 CA »), jauge de poids ; objet non identifié (nom générique, rien d'autre) puis révélé.
- JO2 : sorts en cartes, préparer en glissant (le serveur compte), lancer en plein écran, la gemme d'emplacement s'éteint.
- Aperçus intacts ; aucun débordement de 360 à 1366 px.
Au téléphone (390) et sur PC (1366), en registre (clair) et forge (sombre). Chaque test remet le joueur dans son état."""
import json
import os
import re
import tempfile
from lib import test, new_page, login, settle, go, set_prefs, shot, no_overflow, assert_clean, low_contrast, fiche_menu


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def cid(p):
    return p.evaluate("location.hash.split('/')[2]")


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, path, body]) => { const r = await fetch(path, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: body ? JSON.stringify(body) : undefined });
      let j = null; try { j = await r.json(); } catch (e) { /* vide */ } return { status: r.status, body: j }; }""", [method, path, body])


def chars(p):
    return api(p, 'GET', f'/api/campaigns/{cid(p)}/characters?owner=me')['body']['items']


def char_of(p, prefix):
    return next(c for c in chars(p) if c['name'].startswith(prefix))


def act(p, char_id, action, args):
    r = api(p, 'POST', f'/api/campaigns/{cid(p)}/characters/{char_id}/actions', {'action': action, 'args': args})
    assert r['status'] == 200, r
    return r['body']


def snap(p):
    return {'cid': cid(p), 'chars': {c['id']: {'sheet': c['sheet'], 'portrait': c.get('portrait'), 'portraitLook': c.get('portraitLook')} for c in chars(p)}}


def restore(p, s):
    base = re.match(r'(https?://[^/]+)', p.url).group(1)
    p.goto('about:blank'); p.wait_for_timeout(400)
    req = p.context.request
    hdr = {'X-Grimoire': '1', 'Content-Type': 'application/json'}
    for cid_, c in s['chars'].items():
        req.fetch(f"{base}/api/campaigns/{s['cid']}/characters/{cid_}/sheet", method='PUT', headers=hdr, data=json.dumps({'sheet': c['sheet'], 'label': 'restauration après test'}))
        req.fetch(f"{base}/api/campaigns/{s['cid']}/characters/{cid_}", method='PATCH', headers=hdr, data=json.dumps({'portrait': c['portrait'], 'portraitLook': c['portraitLook']}))


def start(b, user='julien', w=390, h=844, theme='registre', reduced=True, query=''):
    ctx, p = new_page(b, w=w, h=h, real=True, reduced=reduced, lang='en' if user == 'sarah' else 'fr', query=query)
    login(p, user)
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    set_prefs(p, theme=theme)
    return ctx, p


def view(p, name, char_id, sel=None):
    go(p, f"#/c/{cid(p)}/{name}/{char_id}")
    p.wait_for_selector(sel or f'.view-{name}', timeout=10000)
    settle(p, 700)


def sheet_open(p, sel='dialog.sheet[open]'):
    p.wait_for_selector(sel, timeout=6000)
    settle(p, 250)


def contrast_ok(p, sel, label):
    bad = low_contrast(p, sel)
    assert not bad, f'{label} : contraste AA insuffisant : {bad}'


def png(path, w=240, h=320):
    from PIL import Image, ImageDraw
    im = Image.new('RGB', (w, h), (200, 170, 120))
    d = ImageDraw.Draw(im)
    d.ellipse([60, 40, 180, 160], fill=(120, 80, 50))
    d.rectangle([50, 170, 190, 320], fill=(60, 90, 140))
    im.save(path, 'PNG')
    return os.path.getsize(path)


# ------------------------------------------------------------------------------------------------ VP3 / VP9 : portrait
@test('fiche-sac-sorts : portrait dessiné et cadre du niveau, en-tête parchemin ; photo recadrée et gravée (original gardé), retour au dessin (390 registre, 1366 forge)', real=True)
def t_portrait(b):
    for w, h, theme in ((390, 844, 'registre'), (1366, 900, 'forge')):
        ctx, p = start(b, w=w, h=h, theme=theme)
        s0 = snap(p)
        try:
            tobin = char_of(p, 'Tobin')
            view(p, 'fiche', tobin['id'])
            pt = p.locator('.fss-h-pt .pt').first
            assert pt.get_attribute('data-cadre') == 'bronze', 'niveau 4 : cadre de bronze'
            assert pt.get_attribute('data-niveau') == '4'
            assert pt.locator('svg').count() == 1, 'portrait dessiné (pas d’initiales)'
            assert p.locator('.fss-h-pt .initials, .fss-h-pt .esp-ini').count() == 0
            ruban = p.locator('.fss-ruban')
            assert ruban.get_attribute('data-cadre') == 'bronze' and '4' in ruban.inner_text(), ruban.inner_text()
            assert p.locator('.fd-classline .fss-emb').count() == 1, 'emblème de classe dessiné'
            # le même portrait (dessiné) remplace les initiales du sac et de la barre de présence
            contrast_ok(p, '.fss-h-pt, .fd-classline', f'en-tête {theme}')
            no_overflow(p, f'fiche {w}')
            shot(p, f'fss_portrait_dessine_{theme}_{w}')
            # --- photo : recadrer, graver, enregistrer
            path = os.path.join(tempfile.gettempdir(), f'fss-portrait-{w}.png')
            size = png(path)
            with p.expect_file_chooser() as fc:
                fiche_menu(p, 'f-portrait')
            fc.value.set_files(path)
            sheet_open(p, 'dialog.sheet[open].pt-sheet')
            zone = p.locator('dialog.sheet[open] [data-pt-zone]')
            zone.focus()
            for _ in range(3):
                p.keyboard.press('ArrowRight')
            p.keyboard.press('+'); p.keyboard.press('+')
            p.locator('dialog.sheet[open] label:has(input[name="pt-style"][value="sepia"])').click()
            settle(p, 150)
            assert p.locator('dialog.sheet[open] [data-pt-apercus] .pt').count() == 3, 'aperçus aux trois tailles'
            assert p.locator('dialog.sheet[open] [data-pt-zone] img[data-grave="sepia"]').count() == 1
            no_overflow(p, f'recadrage {w}')
            shot(p, f'fss_recadrage_{theme}_{w}')
            p.click('dialog.sheet[open] [data-pt-save]')
            p.wait_for_selector('dialog.sheet[open].pt-sheet', state='detached', timeout=8000)
            settle(p, 600)
            c = char_of(p, 'Tobin')
            look = c.get('portraitLook') or {}
            assert c.get('portrait'), 'photo envoyée'
            assert look.get('style') == 'sepia' and abs(look.get('z', 0) - 1.2) < 0.01 and look.get('x', 0) < 50, look
            img = p.locator('.fss-h-pt img.pt-img')
            assert img.get_attribute('data-grave') == 'sepia', 'gravure sépia affichée'
            assert 'object-position' in (img.get_attribute('style') or ''), img.get_attribute('style')
            # l'original reste tel quel sur le serveur (le cadrage est un réglage d'affichage)
            n = p.evaluate("async (u) => (await (await fetch(u, { credentials: 'same-origin' })).arrayBuffer()).byteLength", img.get_attribute('src'))
            assert n == size, f'original gardé : {n} octets envoyés {size}'
            shot(p, f'fss_portrait_photo_{theme}_{w}')
            # --- retour au portrait dessiné
            fiche_menu(p, 'f-portrait')
            sheet_open(p, 'dialog.sheet[open].pt-sheet')
            p.click('dialog.sheet[open] [data-pt-drawn]')
            p.wait_for_selector('dialog.sheet[open].pt-sheet', state='detached', timeout=8000)
            settle(p, 500)
            assert p.locator('.fss-h-pt .pt svg').count() == 1, 'portrait dessiné de retour'
            c = char_of(p, 'Tobin')
            assert not c.get('portrait') and not c.get('portraitLook'), c.get('portraitLook')
            clean(p); assert_clean(p, f'portrait {w}')
        finally:
            restore(p, s0)
            ctx.close()


# ------------------------------------------------------------------------------------------------ JO1 : sac
ITEMS = [
    {'name': 'Bouclier', 'nameEn': 'Shield', 'cat': 'armor'},
    {'name': 'Bottes elfiques', 'nameEn': 'Boots of Elvenkind', 'cat': 'magic', 'rarity': 'uncommon'},
    {'name': 'Cape du Valombre', 'cat': 'magic', 'rarity': 'legendary', 'attunement': True, 'charges': {'value': 2, 'max': 3}},
    {'name': 'Anneau de protection', 'nameEn': 'Ring of Protection', 'cat': 'magic', 'rarity': 'rare', 'bonuses': [{'target': 'ac', 'value': 1, 'requires': {'equipped': True}}]},
]


def add_items(p, char_id):
    ids = []
    for it in ITEMS:
        r = act(p, char_id, 'itemAdd', it)
        ids.append(r.get('data', {}).get('id') or next(x['id'] for x in char_of(p, 'Tobin')['sheet']['inventory'] if x['name'] == it['name']))
    return ids


def inv_of(p, char_id):
    return {x['id']: x for x in next(c for c in chars(p) if c['id'] == char_id)['sheet']['inventory']}


def meter(p):
    return float(p.get_attribute('.g1-carry .bar[role="meter"]', 'aria-valuenow'))


def drag_to(p, src_sel, slot, check_ok=True):
    src = p.locator(src_sel).first
    src.scroll_into_view_if_needed()
    settle(p, 150)
    a = src.bounding_box()
    p.mouse.move(a['x'] + a['width'] / 2, a['y'] + a['height'] / 3)
    p.mouse.down()
    p.mouse.move(a['x'] + a['width'] / 2 + 14, a['y'] + a['height'] / 3 + 14, steps=3)
    if check_ok:
        assert p.locator(f'.fss-slot.fss-ok[data-drop-slot="{slot}"]').count() == 1, 'emplacement permis souligné'
        assert p.locator('.fss-ghost').count() == 1, 'étiquette qui suit le pointeur'
    dst = p.locator(f'.fss-slot[data-drop-slot="{slot}"]')
    bb = dst.bounding_box()
    vh = p.evaluate('innerHeight')
    # la page défile près du bord tant que l'emplacement n'est pas en vue (sous l'en-tête, au-dessus de la barre d'onglets)
    for i in range(80):
        if bb['y'] >= 150 and bb['y'] + bb['height'] <= vh - 90:
            break
        p.mouse.move(40 + i % 2, 10 if bb['y'] < 150 else vh - 10, steps=1)
        settle(p, 20)
        bb = dst.bounding_box()
    # un seul pas jusqu'à l'emplacement (un passage près du bord ferait encore défiler la page)
    p.mouse.move(bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2, steps=1)
    bb = dst.bounding_box()
    p.mouse.move(bb['x'] + bb['width'] / 2 + 1, bb['y'] + bb['height'] / 2, steps=1)
    assert 'fss-over' in (dst.get_attribute('class') or ''), 'emplacement survolé allumé'
    p.mouse.up()
    settle(p, 900)


@test('fiche-sac-sorts : sac en grille retenue, glisser sur la silhouette, « Équiper sur… » au clavier (+1 CA), jauge de poids (390 forge, 1366 registre)', real=True)
def t_sac(b):
    for w, h, theme in ((390, 844, 'forge'), (1366, 900, 'registre')):
        ctx, p = start(b, w=w, h=h, theme=theme)
        s0 = snap(p)
        try:
            tobin = char_of(p, 'Tobin')
            view(p, 'sac', tobin['id'])
            poids0 = meter(p)
            shield, boots, cape, ring = add_items(p, tobin['id'])
            p.reload(); p.wait_for_selector('.view-sac', timeout=10000); settle(p, 800)
            assert meter(p) > poids0, 'jauge : le bouclier pèse'
            assert p.locator('.fss-equip .fss-slot').count() == 12, 'silhouette : 12 emplacements'
            # --- bascule liste / grille, retenue sur l'appareil
            assert p.locator('.fss-grille').count() == 0, 'liste par défaut'
            p.locator('.fss-vue label:has(input[value="grille"])').click(); settle(p, 400)
            assert p.locator('.fss-grille').count() == 1
            assert p.evaluate("localStorage.getItem('gdg.sac.vue')") == 'grille'
            p.reload(); p.wait_for_selector('.fss-grille', timeout=10000); settle(p, 600)
            tile = p.locator(f'.fss-tile[data-key="gt-{cape}"]')
            assert tile.get_attribute('data-rarity') == 'legendary', 'rareté'
            assert tile.locator('.fss-t-ch i').count() == 3 and tile.locator('.fss-t-ch i.on').count() == 2, 'charges'
            assert p.locator('.fss-tile:has-text("Corde") .fss-t-menu').count() == 0, 'une corde ne se porte pas : pas de menu'
            # aperçu de l'objet du SRD gardé sur la tuile
            assert p.locator(f'.fss-tile[data-key="gt-{shield}"] .fss-t-b[data-peek]').count() == 1, 'aperçu du bouclier gardé'
            contrast_ok(p, '.fss-grille, .fss-equip, .g1-carry', f'sac {theme}')
            no_overflow(p, f'sac grille {w}')
            # --- clavier : « Équiper sur… » du bouclier : l'autre main, nulle part ailleurs
            p.locator(f'.fss-tile[data-key="gt-{shield}"] .fss-t-menu').focus()
            p.keyboard.press('Enter')
            sheet_open(p)
            assert p.locator('dialog.sheet[open] .fss-pick').count() == 1, 'un bouclier va dans l’autre main, nulle part ailleurs'
            assert p.locator('dialog.sheet[open] .fss-pick[data-pick="off"]').count() == 1
            p.keyboard.press('Escape'); settle(p, 300)
            # --- clavier : l'anneau de protection → le moteur annonce « +1 CA si tu équipes ceci »
            p.locator(f'.fss-tile[data-key="gt-{ring}"] .fss-t-menu').focus()
            p.keyboard.press('Enter')
            sheet_open(p)
            pick = p.locator('dialog.sheet[open] .fss-pick').first
            assert pick.get_attribute('data-pick') == 'ring', 'un anneau va d’abord aux anneaux'
            assert re.search(r'\+1\s*CA', pick.inner_text()), pick.inner_text()
            shot(p, f'fss_equiper_sur_{theme}_{w}')
            pick.focus(); p.keyboard.press('Enter'); settle(p, 900)
            assert inv_of(p, tobin['id'])[ring].get('equipped'), 'anneau équipé au clavier'
            assert 'Anneau de protection' in p.inner_text('.fss-slot[data-slot="ring"]')
            # --- glisser le bouclier sur l'autre main
            drag_to(p, f'.fss-tile[data-key="gt-{shield}"] .fss-t-b', 'off')
            assert inv_of(p, tobin['id'])[shield].get('equipped'), 'bouclier équipé par glisser-déposer'
            assert 'Bouclier' in p.inner_text('.fss-slot[data-slot="off"]')
            assert p.locator('.fss-fig .fss-z.on[data-zone="off"]').count() == 1, 'zone de la silhouette allumée'
            assert p.locator('dialog.sheet[open]').count() == 0, 'le glisser n’ouvre pas l’objet'
            # --- clavier : les bottes vont aux pieds (Entrée sur le premier choix)
            p.locator(f'.fss-tile[data-key="gt-{boots}"] .fss-t-menu').focus()
            p.keyboard.press('Enter')
            sheet_open(p)
            first = p.locator('dialog.sheet[open] .fss-pick').first
            assert first.get_attribute('data-pick') == 'feet', 'les bottes vont d’abord aux pieds'
            first.focus(); p.keyboard.press('Enter'); settle(p, 900)
            assert inv_of(p, tobin['id'])[boots].get('equipped'), 'bottes équipées au clavier'
            assert 'Bottes elfiques' in p.inner_text('.fss-slot[data-slot="feet"]')
            # --- emplacement de la silhouette : ce qui y est porté, et le retirer
            p.locator('.fss-slot[data-slot="feet"]').focus(); p.keyboard.press('Enter')
            sheet_open(p)
            p.locator(f'dialog.sheet[open] .fss-pick[data-off="{boots}"]').click(); settle(p, 900)
            assert not inv_of(p, tobin['id'])[boots].get('equipped'), 'retiré depuis l’emplacement'
            # --- le serveur refuse un emplacement qui ne convient pas (un bouclier sur la tête)
            r = api(p, 'POST', f'/api/campaigns/{cid(p)}/characters/{tobin["id"]}/actions', {'action': 'itemEquip', 'args': {'id': shield, 'on': True, 'slot': 'head'}})
            assert r['status'] == 400 and 'ne se porte pas là' in r['body']['error']['message'], r
            settle(p, 200); p.errors[:] = [e for e in p.errors if 'status of 400' not in e]  # le refus attendu, rien d'autre
            shot(p, f'fss_sac_grille_{theme}_{w}', full_page=True)
            no_overflow(p, f'sac {w}')
            clean(p); assert_clean(p, f'sac {w}')
        finally:
            restore(p, s0)
            ctx.close()


@test('fiche-sac-sorts : objet non identifié dans la grille (nom générique, rien d’autre, « Identifier », arme ou armure visible portable) puis révélé une fois (grand moment, 1366 forge ; liste et aria-live)', real=True)
def t_inconnu(b):
    # sans service worker : la réponse réécrite doit être celle que lit l'appli
    ctx, p = start(b, w=1366, h=900, theme='forge', reduced=False, query='?nosw=1')
    s0 = snap(p)
    try:
        tobin = char_of(p, 'Tobin')
        bouclier, _, cape, _ = add_items(p, tobin['id'])
        assert (inv_of(p, tobin['id'])[bouclier].get('armor') or {}).get('type') == 'shield', inv_of(p, tobin['id'])[bouclier]
        p.evaluate("localStorage.setItem('gdg.sac.vue', 'grille'); localStorage.removeItem('gdg.moment.at')")
        # projection du serveur d'un objet non identifié (chantier journal-fiche) : simulée en réécrivant la réponse
        pat = re.compile(r'/api/campaigns/[^/]+/characters(\?.*)?$')

        def masque(route):
            r = route.fetch()
            data = r.json()
            for c in data.get('items', []) if isinstance(data, dict) else []:
                for it in (c.get('sheet') or {}).get('inventory') or []:
                    if it.get('id') == cape:
                        for k in ('rarity', 'attunement', 'charges', 'desc', 'nameEn', 'weight'):
                            it.pop(k, None)
                        it.update({'name': 'Objet inconnu', 'unidentified': True, 'unknownId': 'u-cape', 'identify': ['study']})
                    elif it.get('id') == bouclier:  # se voit bouclier (profil de base posé par le MJ)
                        it.pop('nameEn', None)
                        it.update({'name': 'Objet inconnu', 'unidentified': True, 'unknownId': 'u-bouclier'})
            route.fulfill(response=r, body=json.dumps(data), headers={**r.headers, 'content-type': 'application/json'})
        p.route(pat, masque)
        go(p, f"#/c/{cid(p)}/sac/{tobin['id']}")
        p.reload(); p.wait_for_selector('.fss-grille', timeout=10000); settle(p, 800)
        tile = p.locator(f'.fss-tile[data-key="gt-{cape}"]')
        assert tile.get_attribute('data-unidentified') == 'true'
        html = tile.inner_html()
        assert 'Objet inconnu' in tile.inner_text()
        assert 'Valombre' not in html and 'data-rarity' not in html and 'data-peek' not in html and 'fss-t-menu' not in html and 'fss-t-ch' not in html, html
        assert tile.get_attribute('data-fss-drag') is None, 'un objet non identifié ne se glisse pas'
        # « Identifier » : l'action globale du chantier journal-fiche (jf-identify), posée par le sac
        idb = tile.locator('[data-a="jf-identify"]')
        assert idb.count() == 1 and idb.get_attribute('data-char') == tobin['id'] and idb.get_attribute('data-item') == cape, tile.inner_html()
        assert idb.get_attribute('aria-label') == 'Identifier cet objet inconnu'
        # un objet inconnu qui se voit bouclier se porte (au bras) : glisser et « Équiper sur… », sans rien dire de plus
        tb = p.locator(f'.fss-tile[data-key="gt-{bouclier}"]')
        assert tb.get_attribute('data-unidentified') == 'true' and tb.get_attribute('data-fss-drag') == bouclier
        assert tb.locator('[data-a="fss-equip-on"]').count() == 1 and tb.locator('[data-a="jf-identify"]').count() == 1
        assert 'Bouclier' not in tb.inner_html() and 'Shield' not in tb.inner_html(), tb.inner_html()
        p.evaluate("(k) => document.querySelector(`.fss-tile[data-key=\"${k}\"]`).scrollIntoView({ block: 'center' })", f'gt-{cape}'); settle(p, 300)
        shot(p, 'fss_inconnu_grille_forge_1366')
        # en liste aussi
        p.locator('.fss-vue label:has(input[value="liste"])').click(); settle(p, 400)
        row = p.locator(f'.esp-item[data-key="it-{cape}"]')
        assert row.get_attribute('data-unidentified') == 'true' and 'Valombre' not in row.inner_html()
        assert row.locator('[data-a="jf-identify"]').count() == 1 and row.locator('[data-a="sac-rm"]').count() == 1, row.inner_html()
        assert row.locator('[data-a="g1-item-equip"]').count() == 0 and row.locator('[data-a="sac-edit"]').count() == 0, 'ni équiper ni modifier'
        rb = p.locator(f'.esp-item[data-key="it-{bouclier}"]')
        assert rb.locator('[data-a="g1-item-equip"]').count() == 1, 'le bouclier inconnu s’équipe'
        p.locator('.fss-vue label:has(input[value="grille"])').click(); settle(p, 300)
        assert cape in (p.evaluate(f"localStorage.getItem('gdg.sac.inconnus.{tobin['id']}')") or ''), 'vu non identifié sur cet appareil'
        # identifié : la projection rend le vrai objet → révélation (une fois)
        p.unroute(pat)
        p.reload(); p.wait_for_selector('.fss-grille', timeout=10000)
        p.wait_for_selector('.fss-rev', timeout=4000)
        assert 'Cape du Valombre' in p.inner_text('.fss-rev'), p.inner_text('.fss-rev')  # le plus précieux d'abord
        assert p.locator('.fss-rev .fss-rev-more').count() == 1, 'et un autre (le bouclier)'
        assert p.locator('.fss-rev [data-rarity="legendary"]').count() == 1
        p.wait_for_timeout(1100)  # parchemin déroulé
        shot(p, 'fss_revelation_forge_1366')
        assert 'Cape du Valombre' in p.inner_text('#fss-live'), 'annoncé au lecteur d’écran'
        assert p.evaluate("Number(localStorage.getItem('gdg.moment.at'))") > 0, 'grand moment compté (au plus un par minute)'
        p.locator('.fss-rev').click()
        p.wait_for_selector('.fss-rev', state='detached', timeout=3000)
        p.reload(); p.wait_for_selector('.fss-grille', timeout=10000); settle(p, 900)
        assert p.locator('.fss-rev').count() == 0, 'révélé une seule fois'
        clean(p); assert_clean(p, 'inconnu')
    finally:
        restore(p, s0)
        ctx.close()


# ------------------------------------------------------------------------------------------------ JO2 : sorts en cartes
CANDIDATS = ['entangle', 'faerie-fire', 'fog-cloud', 'goodberry', 'healing-word', 'thunderwave', 'speak-with-animals', 'detect-magic',
             'jump', 'longstrider', 'charm-person', 'animal-friendship', 'ice-knife', 'create-or-destroy-water', 'cure-wounds', 'detect-poison-and-disease']


def srd_spells(p):
    return {r['id']: r for r in p.evaluate("async () => (await (await fetch('/data/srd-sorts.json')).json())")}


def saz_spells(p, char_id):
    return [x for x in (next(c for c in chars(p) if c['id'] == char_id)['sheet'].get('spells') or []) if x.get('classId') == 'druid']


def counts(p):
    t = p.inner_text('.fsc-z-on .fsc-zone-h .pill')
    n, mx = re.findall(r'\d+', t)[:2]
    return int(n), int(mx)


def prepare_saz(p, saz):
    """Saz (druide) : deux sorts en réserve (A, B) et le jeu préparé à un sort du maximum."""
    lib = srd_spells(p)
    have = {x['id'] for x in saz_spells(p, saz)}
    free = [k for k in CANDIDATS if k not in have and k in lib]
    a, b = free[0], free[1]
    for k in (a, b):
        act(p, saz, 'spellAdd', {'spell': lib[k], 'classId': 'druid'})
    return a, b, free[2:], lib


GEMME = "() => document.getAnimations().some((a) => a.effect && a.effect.target && a.effect.target.matches('.g2-slots .esp-pip-b'))"


def onglet(p, tab, sel='.fsc-carte, .g2-empty, .fsc-prepa'):
    p.click(f'label:has(input[name="g2tab"][value="{tab}"])'); settle(p, 500)
    p.wait_for_selector(sel, timeout=8000)


def drag_card(p, card_sel, zone):
    src = p.locator(card_sel).first
    src.scroll_into_view_if_needed(); settle(p, 120)
    a = src.locator('.fsc-ecole').bounding_box()
    p.mouse.move(a['x'] + 10, a['y'] + a['height'] / 2)
    p.mouse.down()
    p.mouse.move(a['x'] + 24, a['y'] + a['height'] / 2 + 12, steps=3)
    assert p.locator('.fsc-ghost').count() == 1, 'étiquette qui suit le pointeur'
    dst = p.locator(f'.fsc-zone[data-fsc-drop="{zone}"]')
    bb = dst.bounding_box()
    vh = p.evaluate('innerHeight')
    x = bb['x'] + bb['width'] / 2
    y = min(max(bb['y'] + 40, 160), vh - 100)
    p.mouse.move(x, y, steps=1)
    p.mouse.move(x + 2, y, steps=1)
    assert 'fsc-over' in (dst.get_attribute('class') or ''), 'zone survolée allumée'
    p.mouse.up()
    settle(p, 900)


@test('fiche-sac-sorts : sorts en cartes (motif d’école, portée), préparer en glissant (le moteur compte, le serveur refuse au-delà), lancer en plein écran, gemme qui s’éteint (sarah, 1366 forge)', real=True)
def t_sorts_cartes(b):
    ctx, p = start(b, user='sarah', w=1366, h=900, theme='forge', reduced=False)
    s0 = snap(p)
    try:
        saz = char_of(p, 'Saz')['id']
        a, bb_, extra, lib = prepare_saz(p, saz)
        p.evaluate("localStorage.removeItem('gdg.moment.at')")
        view(p, 'sorts', saz)
        p.locator('.fsc-vue label:has(input[value="cartes"])').click(); settle(p, 500)
        assert p.evaluate("localStorage.getItem('gdg.sorts.vue')") == 'cartes'
        onglet(p, 'all')
        assert p.locator('.fsc-prepa .fsc-z-on').count() == 1 and p.locator('.fsc-prepa .fsc-z-off').count() == 1
        # jeu préparé à un sort du maximum (gestes du moteur par l'API)
        for _ in range(12):
            n, mx = counts(p)
            if n == mx - 1:
                break
            if n > mx - 1:
                prepared = [x['id'] for x in saz_spells(p, saz) if x.get('prepared') and lib.get(x['id'], {}).get('lvl', 0) > 0 and x['id'] not in (a, bb_)]
                act(p, saz, 'spellPrepare', {'id': prepared[-1], 'classId': 'druid', 'on': False})
            else:
                act(p, saz, 'spellAdd', {'spell': lib[extra.pop(0)], 'classId': 'druid', 'prepared': True})
            p.reload(); p.wait_for_selector('.view-sorts', timeout=10000); settle(p, 500)
            onglet(p, 'all', '.fsc-prepa')
        assert counts(p) == (mx - 1, mx), counts(p)
        card_a = f'.fsc-z-off .fsc-carte[data-key="sc-druid-{a}"]'
        assert p.locator(card_a).count() == 1, 'A en réserve'
        assert p.locator(f'{card_a} svg.fsc-motif-svg').count() == 1, 'motif d’école'
        assert p.locator(f'{card_a} .fsc-nom').get_attribute('data-peek') == f'sort:{a}', 'aperçu du sort gardé sur le nom'
        contrast_ok(p, '.fsc-prepa, .fsc-outils, .g2-filters', 'cartes forge')
        no_overflow(p, 'cartes 1366')
        shot(p, 'fss_sorts_preparer_forge_1366')
        # glisser A dans le jeu : préparé
        drag_card(p, card_a, 'on')
        assert p.locator(f'.fsc-z-on .fsc-carte[data-key="sc-druid-{a}"]').count() == 1, 'A dans le jeu'
        assert counts(p) == (mx, mx)
        assert next(x for x in saz_spells(p, saz) if x['id'] == a).get('prepared')
        # glisser B : le jeu est plein, le moteur refuse (même message que le serveur)
        drag_card(p, f'.fsc-z-off .fsc-carte[data-key="sc-druid-{bb_}"]', 'on')
        assert re.search(r'Already \d+ of \d+ spells prepared', p.inner_text('#toasts')), p.inner_text('#toasts')
        assert p.locator(f'.fsc-z-off .fsc-carte[data-key="sc-druid-{bb_}"]').count() == 1, 'B reste en réserve'
        r = api(p, 'POST', f'/api/campaigns/{cid(p)}/characters/{saz}/actions', {'action': 'spellPrepare', 'args': {'id': bb_, 'classId': 'druid', 'on': True}})
        assert r['status'] == 400 and 'Already' in r['body']['error']['message'], r
        settle(p, 200); p.errors[:] = [e for e in p.errors if 'status of 400' not in e]  # le refus attendu
        # glisser A vers la réserve : retiré
        drag_card(p, f'.fsc-z-on .fsc-carte[data-key="sc-druid-{a}"]', 'off')
        assert not next(x for x in saz_spells(p, saz) if x['id'] == a).get('prepared'), 'retiré en glissant'
        act(p, saz, 'spellPrepare', {'id': a, 'classId': 'druid', 'on': True})
        # carte entière
        p.reload(); p.wait_for_selector('.view-sorts', timeout=10000); settle(p, 600)
        onglet(p, 'all', '.fsc-prepa')
        p.click(f'.fsc-carte[data-key="sc-druid-{a}"] .fsc-nom')
        sheet_open(p, 'dialog.sheet[open].fsc-feuille')
        assert p.locator('dialog.sheet[open] .fsc-pleine .g2-sptext, dialog.sheet[open] .fsc-pleine .muted').count() >= 1
        p.keyboard.press('Escape'); settle(p, 300)
        # « Prêts » : lancer A au niveau 1 → plein écran, la gemme s'éteint
        onglet(p, 'ready')
        used0 = p.locator('.g2-slots [data-key="sl-1"] .esp-pip-b:not(.on)').count()
        p.click(f'.fsc-jeu .fsc-carte[data-key="sc-druid-{a}"] .fsc-lancer')
        sheet_open(p)
        p.locator('dialog.sheet[open] label.g2-way:has(input[value="slot-1"])').click(); settle(p, 150)
        p.click('dialog.sheet[open] [data-sa="go"]')
        p.wait_for_selector('.fsc-lance', timeout=4000)
        assert lib[a]['n'] in p.inner_text('.fsc-lance'), p.inner_text('.fsc-lance')
        assert p.locator('.fsc-lance .fsc-l-gemmes i.part').count() == 1, 'la gemme dépensée'
        p.wait_for_timeout(900)
        shot(p, 'fss_sorts_lance_forge_1366')
        assert 'level 1 slot spent' in p.inner_text('#fss-live'), p.inner_text('#fss-live')
        assert p.evaluate("Number(localStorage.getItem('gdg.moment.at'))") > 0, 'grand moment compté'
        p.locator('.fsc-lance').click()
        p.wait_for_function(GEMME, timeout=3000)
        p.wait_for_selector('.fsc-lance', state='detached', timeout=3000)
        assert p.locator('.g2-slots [data-key="sl-1"] .esp-pip-b:not(.on)').count() == used0 + 1, 'une gemme de niveau 1 éteinte'
        # un second lancer dans la minute : un simple éclat (pas de plein écran)
        p.click(f'.fsc-jeu .fsc-carte[data-key="sc-druid-{a}"] .fsc-lancer')
        sheet_open(p)
        p.click('dialog.sheet[open] [data-sa="go"]')
        p.wait_for_function(GEMME, timeout=3000)
        assert p.locator('.fsc-lance').count() == 0, 'un grand moment par minute au plus'
        clean(p); assert_clean(p, 'sorts 1366')
    finally:
        restore(p, s0)
        ctx.close()


@test('fiche-sac-sorts : sorts en cartes au téléphone (sarah, 390 atlas) : bascule retenue, filtre de portée, préparer au clavier, lancer (Animations réduites : éclat)', real=True)
def t_sorts_cartes_390(b):
    ctx, p = start(b, user='sarah', w=390, h=844, theme='atlas', reduced=True)
    s0 = snap(p)
    try:
        saz = char_of(p, 'Saz')['id']
        a, bb_, extra, lib = prepare_saz(p, saz)
        view(p, 'sorts', saz)
        p.locator('.fsc-vue label:has(input[value="cartes"])').click(); settle(p, 500)
        p.reload(); p.wait_for_selector('.view-sorts', timeout=10000); settle(p, 700)
        assert p.locator('.g2-sp-lists.fsc-cartes').count() == 1, 'cartes retenues sur l’appareil'
        # filtre de portée : « 35 to 120 ft » ne garde que des sorts de cette portée (A et B en sont)
        onglet(p, 'all', '.fsc-prepa')
        tous = p.locator('.fsc-carte').count()
        p.select_option('#g2-rng', 'mid'); settle(p, 500)
        brefs = p.locator('.fsc-carte .fsc-bref').all_inner_texts()
        pieds = [int(m.group(1)) for m in (re.search(r'(\d+) feet', x) for x in brefs) if m]
        assert len(pieds) == len(brefs) and all(35 <= f <= 120 for f in pieds) and 2 <= len(brefs) < tous, brefs
        assert p.locator(f'.fsc-carte[data-key="sc-druid-{a}"]').count() == 1
        p.select_option('#g2-rng', 'all'); settle(p, 400)
        # préparer au clavier : le bouton « Prepared » de la carte (même règle que la liste)
        n, mx = counts(p)
        if n >= mx:
            prepared = [x['id'] for x in saz_spells(p, saz) if x.get('prepared') and lib.get(x['id'], {}).get('lvl', 0) > 0]
            for k in prepared[: n - mx + 1]:
                act(p, saz, 'spellPrepare', {'id': k, 'classId': 'druid', 'on': False})
            p.reload(); p.wait_for_selector('.view-sorts', timeout=10000); settle(p, 600)
            onglet(p, 'all', '.fsc-prepa')
        chip = p.locator(f'.fsc-carte[data-key="sc-druid-{a}"] .fsc-prep')
        chip.focus(); p.keyboard.press('Enter'); settle(p, 900)
        assert next(x for x in saz_spells(p, saz) if x['id'] == a).get('prepared'), 'préparé au clavier'
        assert p.locator(f'.fsc-z-on .fsc-carte[data-key="sc-druid-{a}"]').count() == 1
        no_overflow(p, 'cartes 390')
        contrast_ok(p, '.fsc-prepa, .fsc-outils, .g2-filters', 'cartes atlas')
        shot(p, 'fss_sorts_cartes_atlas_390', full_page=True)
        # lancer avec les animations réduites : pas de plein écran, la gemme s'éteint (éclat)
        onglet(p, 'ready')
        p.click(f'.fsc-jeu .fsc-carte[data-key="sc-druid-{a}"] .fsc-lancer')
        sheet_open(p)
        p.click('dialog.sheet[open] [data-sa="go"]')
        p.wait_for_function(GEMME, timeout=3000)
        assert p.locator('.fsc-lance').count() == 0, 'animations réduites : un simple éclat'
        clean(p); assert_clean(p, 'sorts 390')
    finally:
        restore(p, s0)
        ctx.close()


# ------------------------------------------------------------------------------------------------ VP9 : contraste
FAMILLES = ['registre', 'grimoire', 'atlas', 'antre-mj', 'registre-nuit', 'feerique', 'forge', 'taverne']


@test('fiche-sac-sorts : contraste AA des huit familles (en-tête parchemin, sceaux, rareté, grille et silhouette du sac, cartes de sort), 1366', real=True)
def t_contraste(b):
    ctx, p = start(b, w=1366, h=900)
    ctx2, q = start(b, user='sarah', w=1366, h=900)
    s0, s1 = snap(p), snap(q)
    try:
        tobin = char_of(p, 'Tobin')['id']
        add_items(p, tobin)
        p.evaluate("localStorage.setItem('gdg.sac.vue', 'grille')")
        saz = char_of(q, 'Saz')['id']
        a, _, _, _ = prepare_saz(q, saz)
        q.evaluate("localStorage.setItem('gdg.sorts.vue', 'cartes')")
        bad = []
        for fam in FAMILLES:
            set_prefs(p, theme=fam); set_prefs(q, theme=fam)
            view(p, 'fiche', tobin)
            bad += [f'{fam} fiche : {x}' for x in low_contrast(p, '.fss-h-pt, .fd-classline, .view-fiche .esp-abil-b, .view-fiche li[data-rarity]')]
            view(p, 'sac', tobin, '.fss-grille')
            bad += [f'{fam} sac : {x}' for x in low_contrast(p, '.fss-grille, .fss-equip, .g1-carry')]
            view(q, 'sorts', saz)
            onglet(q, 'all', '.fsc-prepa')
            bad += [f'{fam} sorts : {x}' for x in low_contrast(q, '.fsc-prepa, .fsc-outils, .g2-slots')]
        assert not bad, bad[:12]
    finally:
        restore(p, s0); restore(q, s1)
        ctx.close(); ctx2.close()


# ------------------------------------------------------------------------------------------------ débordement
@test('fiche-sac-sorts : aucun débordement de 360 à 1366 px (fiche, sac en grille, sorts), deux familles', real=True)
def t_largeurs(b):
    ctx, p = start(b, w=360, h=800, theme='taverne')
    try:
        tobin = char_of(p, 'Tobin')
        p.evaluate("localStorage.setItem('gdg.sac.vue', 'grille')")
        for w in (360, 390, 600, 768, 1024, 1100, 1280, 1366):
            p.set_viewport_size({'width': w, 'height': 860})
            for name in ('fiche', 'sac', 'sorts'):
                view(p, name, tobin['id'])
                no_overflow(p, f'{name} {w}')
        set_prefs(p, theme='grimoire')
        for w in (360, 1366):
            p.set_viewport_size({'width': w, 'height': 860})
            for name in ('fiche', 'sac', 'sorts'):
                view(p, name, tobin['id'])
                no_overflow(p, f'{name} {w} grimoire')
        clean(p); assert_clean(p, 'largeurs')
    finally:
        ctx.close()


# ------------------------------------------------------------------------------------------------ VP3 : écran de table et wiki
@test('fiche-sac-sorts : portraits dans l’ordre du combat (écran de table, sans identifiant) et dans le combat ; blason d’un PNJ sans image', real=True)
def t_tv_blason(b):
    cJ, pJ = start(b, w=390, h=844, theme='registre')
    c = cid(pJ)
    cN, pN = new_page(b, w=1366, h=900, real=True, lang='fr')
    login(pN, 'noah')
    pN.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=10000)
    go(pN, f'#/c/{c}/dashboard'); settle(pN, 500)
    B = f'/api/campaigns/{c}'
    tok, cb, npc, ctx_tv = None, None, None, None
    try:
        cur = api(pN, 'GET', B + '/combat')['body'].get('current')
        if cur:
            api(pN, 'POST', f"{B}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})
        tobin = char_of(pJ, 'Tobin')
        cb = api(pN, 'POST', B + '/combats', {'name': 'Portraits', 'combatants': [{'kind': 'npc', 'name': 'Gobelin', 'init': 9, 'hp': 7}]})['body']
        j = api(pJ, 'POST', f"{B}/combats/{cb['id']}/ops", {'action': 'join', 'args': {'characterId': tobin['id'], 'init': 15}})
        assert j['status'] == 200, j
        # écran de table : le portrait dessiné du personnage, ni identifiant de personnage ni de compte
        tok = api(pN, 'POST', B + '/display-tokens', {'label': 'Portraits'})['body']
        st = api(pN, 'GET', f"/api/display/{tok['token']}")['body']
        pc = next(x for x in st['combat']['order'] if x['kind'] == 'pc')
        por = pc['portrait']
        assert re.match(r'^#[0-9a-f]{6}$', por['couleur']) and isinstance(por['graine'], int), por
        dump = json.dumps(st['combat'])
        assert tobin['id'] not in dump and tobin['ownerId'] not in dump, dump[:400]
        ctx_tv, tv = new_page(b, w=1366, h=768, real=True, lang='fr', hash='#/tv/' + tok['token'])
        # 4.0 (apparences-a) : sans image, le portrait est généré (initiales et emblème de classe) au lieu de la silhouette
        tv.wait_for_selector('.tv-order .tv-k-pc .pt :is(svg, .pt-ini)', timeout=12000)
        tv.wait_for_timeout(1500)
        bb = tv.locator('.tv-order .tv-k-pc .pt').first.bounding_box()
        assert bb and bb['width'] >= 24 and abs(bb['width'] - bb['height']) < 2, bb  # lisible à 3 m, rond
        assert tv.locator('.tv-order .tv-k-npc .pt').count() == 0
        shot(tv, 'fss_tv_ordre_1366')
        # combat du joueur : portrait à la place de l'icône
        go(pJ, f'#/c/{c}/combat'); settle(pJ, 900)
        pJ.wait_for_selector('.so-kindic .pt', timeout=8000)
        # wiki : un PNJ sans image reçoit un blason, toujours le même
        npc = api(pN, 'POST', f'{B}/entries', {'type': 'npc', 'title': 'Héraut sans visage', 'body': 'Porte les couleurs de personne.', 'visibility': 'group'})['body']
        go(pN, f"#/c/{c}/wiki/{npc['id']}"); settle(pN, 1000)
        pN.wait_for_selector('.wk-fig .wk-blason svg', timeout=8000)
        a = pN.inner_html('.wk-fig .wk-blason')
        go(pN, f'#/c/{c}/dashboard'); settle(pN, 400)
        go(pN, f"#/c/{c}/wiki/{npc['id']}"); settle(pN, 1000)
        assert pN.inner_html('.wk-fig .wk-blason') == a, 'blason différent à la seconde visite'
        shot(pN, 'fss_wiki_blason_1366')
        # dans la liste (maître-détail) aussi : l'écu a une taille (un padding en % l'écrasait à rien)
        sz = pN.evaluate("[...document.querySelectorAll('.wk-mitem .wk-blason svg')].map((s) => Math.round(s.getBoundingClientRect().width))")
        assert sz and min(sz) >= 20, sz
        # la même page dans la liste et en grand : jamais deux fois le même id (découpe et reflet du SVG)
        dup = pN.evaluate("(() => { const m = {}; for (const x of document.querySelectorAll('[id]')) m[x.id] = (m[x.id] || 0) + 1; return Object.keys(m).filter((k) => m[k] > 1); })()")
        assert not dup, dup
        go(pJ, f'#/c/{c}/wiki'); settle(pJ, 1000)
        sz = pJ.evaluate("[...document.querySelectorAll('.wk-card .wk-blason svg')].map((s) => Math.round(s.getBoundingClientRect().width))")
        assert sz and min(sz) >= 24, sz
        shot(pJ, 'fss_wiki_liste_390')
        for p, lab in ((pJ, 'combat 390'), (pN, 'wiki 1366'), (tv, 'tv')):
            clean(p); assert_clean(p, lab)
    finally:
        if cb:
            api(pN, 'POST', f"{B}/combats/{cb['id']}/ops", {'action': 'end', 'args': {}})
        if tok:
            api(pN, 'DELETE', f"{B}/display-tokens/{tok['ref']}")
        if npc:
            api(pN, 'DELETE', f"{B}/entries/{npc['id']}")
        for x in (ctx_tv, cN, cJ):
            if x:
                x.close()

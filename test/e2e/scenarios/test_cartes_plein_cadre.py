# -*- coding: utf-8 -*-
"""4.0 (cartes-v4-2) : carte plein cadre contre le VRAI serveur (run.py --real). Au PC (noah, MJ, anglais) : panneau de
droite repliable, bouton « Plein cadre » (la carte passe au-dessus de l'en-tête et prend tout l'écran, carte entière),
outils flottants et panneau repliables, zoom, Échap pour revenir, choix gardé sur l'appareil. Au téléphone (julien,
joueur, français) : plein cadre gardé sur l'appareil, la carte remplit l'écran, outils repliés et panneau en tiroir
au départ, puis dépliés. Écran de table : la carte du plateau prend tout l'écran 1920 × 1080, sans en-tête ni pied.
(Au téléphone, hors mode test, l'écran de carte s'ouvre de lui-même en plein cadre ; les tests gardent la page
ordinaire au départ, comme pour la visite guidée.)"""
import json, subprocess
from lib import test, new_page, login, settle, go, shot, assert_clean, ROOT

ST = {}


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def donjon(seed):
    """Données d'un donjon 40 × 30 de la génération courante (même générateur que le client)."""
    code = ("import { generate, modelToData } from './shared/mapgen.js';"
            "const m = generate({ type: 'dungeon', seed: process.argv[1], cols: 40, rows: 30 });"
            "process.stdout.write(JSON.stringify(modelToData(m)));")
    out = subprocess.run(['node', '--input-type=module', '-e', code, seed], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    return json.loads(out)


def ouvrir(b, user, w, h, lang):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang)
    login(p, user)
    p.wait_for_selector('.view-dashboard, .view-ecran-mj', timeout=10000)
    settle(p, 400)
    ST['cid'] = p.evaluate("location.hash.split('/')[2]")
    return ctx, p


def carte(p, mid):
    go(p, f"#/c/{ST['cid']}/carte/{mid}")
    p.wait_for_selector('.view-carte .ct-pz .ct-svg', timeout=8000)
    settle(p, 800)


def boite(p, sel):
    return p.evaluate(f"(() => {{ const e = document.querySelector({json.dumps(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return {{ x: r.left, y: r.top, w: r.width, h: r.height, vis: r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' }}; }})()")


def echelle(p):
    return float(p.evaluate("(() => { const l = document.querySelector('.ct-pz > .mj-pz-layer'); const m = new DOMMatrix(getComputedStyle(l).transform); return m.a; })()"))


@test('cartes plein cadre : PC — panneau repliable, plein cadre au-dessus de l’en-tête, outils et panneau repliables, zoom, Échap, choix gardé', real=True)
def t_plein_pc(b):
    ctx, p = ouvrir(b, 'noah', 1366, 900, 'en')
    B = f"/api/campaigns/{ST['cid']}"
    r = api(p, 'POST', B + '/entries', {'type': 'map', 'title': 'Full frame e2e', 'body': '', 'visibility': 'group', 'data': donjon('plein-cadre')})
    assert r['status'] == 201, r
    mid = r['body']['id']
    try:
        carte(p, mid)
        assert p.locator('.mj-map.ct-plein').count() == 0
        # hors plein cadre : le panneau de droite se replie, la carte prend la largeur ; le choix est gardé
        w0 = boite(p, '.ct-pz')['w']
        p.click('.mj-pz-tools .c42-pan-btn'); settle(p, 500)
        assert p.locator('.mj-map.c42-sans-panneau').count() == 1 and not boite(p, '#c42-col')['vis']
        assert boite(p, '.ct-pz')['w'] > w0 + 100, (w0, boite(p, '.ct-pz'))
        assert p.evaluate("localStorage.getItem('grimoire.carte.panneau')") == '0'
        p.click('.mj-pz-tools .c42-pan-btn'); settle(p, 500)
        assert p.locator('.mj-map.c42-sans-panneau').count() == 0 and boite(p, '#c42-col')['vis']
        # plein cadre : le cadre prend tout l'écran, au-dessus de l'en-tête ; la carte entière s'y centre
        p.click('.mj-pz-tools .c42-plein-btn'); settle(p, 700)
        assert p.locator('.mj-map.ct-plein').count() == 1
        f = boite(p, '.ct-pz')
        assert abs(f['x']) < 1 and abs(f['y']) < 1 and abs(f['w'] - 1366) < 1 and abs(f['h'] - 900) < 1, f
        assert p.evaluate("!!document.elementFromPoint(683, 450).closest('.mj-map-main')"), 'la carte est sous l’en-tête'
        assert p.evaluate("!document.elementFromPoint(683, 890).closest('.tabs, .top')")
        lay = boite(p, '.ct-pz > .mj-pz-layer')
        assert lay['w'] <= 1367 and lay['h'] <= 901 and (abs(lay['h'] - 900) < 3 or abs(lay['w'] - 1366) < 3), lay
        assert abs(lay['w'] / lay['h'] - 40 / 30) < 0.02, lay
        assert p.evaluate("getComputedStyle(document.documentElement).overflow") == 'hidden'
        # outils flottants (dépliés à l'ordinateur) et panneau en tiroir (ouvert à l'ordinateur)
        assert boite(p, '.mj-map-main > .mj-map-bar')['vis'] and boite(p, '#c42-col')['vis']
        assert p.get_attribute('.c42-flot [data-a="c42-outils"]', 'aria-expanded') == 'true'
        shot(p, 'cartes_plein_cadre_pc_en')
        p.click('.c42-flot [data-a="c42-outils"]'); settle(p, 400)
        assert p.locator('.mj-map.c42-outils-replies').count() == 1
        # repliés : le zoom reste, les outils du plateau s'effacent
        assert boite(p, '.mj-map-bar .mj-pz-tools')['vis'] and not boite(p, '.mj-map-bar > .ct-btools')['vis']
        p.click('.c42-flot [data-a="c42-panneau"]'); settle(p, 400)
        assert not boite(p, '#c42-col')['vis'] and p.get_attribute('.c42-flot [data-a="c42-panneau"]', 'aria-expanded') == 'false'
        # zoom au bouton : le calque grandit, sans quitter le cadre
        p.click('.mj-pz-tools [data-op="in"]'); settle(p, 400)
        assert echelle(p) > 1.3
        shot(p, 'cartes_plein_cadre_pc_replie_en')
        # Échap (focus sur la carte) : retour à la page ; le choix est gardé sur l'appareil
        p.focus('.ct-pz'); p.keyboard.press('Escape'); settle(p, 600)
        assert p.locator('.mj-map.ct-plein').count() == 0
        assert p.evaluate("localStorage.getItem('grimoire.carte.plein')") == '0'
        p.evaluate("localStorage.setItem('grimoire.carte.plein', '1')")
        p.reload(); p.wait_for_selector('body.ready', timeout=15000)
        # (.mj-map n'a plus de hauteur propre : tout ce qu'il contient flotte)
        p.wait_for_selector('.view-carte .mj-map.ct-plein .ct-pz .ct-svg', timeout=10000); settle(p, 600)
        assert boite(p, '.ct-pz')['w'] == 1366
        p.click('.c42-flot .c42-sortie'); settle(p, 600)
        assert p.locator('.mj-map.ct-plein').count() == 0 and p.evaluate("localStorage.getItem('grimoire.carte.plein')") == '0'
        clean(p); assert_clean(p, 'plein cadre PC')
    finally:
        api(p, 'DELETE', f"{B}/entries/{mid}")
        ctx.close()


@test('cartes plein cadre : téléphone — la carte remplit l’écran, outils repliés et panneau en tiroir au départ, puis dépliés', real=True)
def t_plein_tel(b):
    cn, pn = ouvrir(b, 'noah', 1366, 900, 'en')
    B = f"/api/campaigns/{ST['cid']}"
    r = api(pn, 'POST', B + '/entries', {'type': 'map', 'title': 'Plein cadre e2e', 'body': '', 'visibility': 'group', 'data': donjon('plein-tel')})
    mid = r['body']['id']
    try:
        ctx, p = new_page(b, w=390, h=844, real=True, lang='fr')
        login(p, 'julien'); settle(p, 500)
        p.evaluate("localStorage.setItem('grimoire.carte.plein', '1')")
        carte(p, mid)
        assert p.locator('.mj-map.ct-plein.c42-outils-replies.c42-sans-panneau').count() == 1
        f = boite(p, '.ct-pz')
        assert abs(f['w'] - 390) < 1 and abs(f['h'] - 844) < 1, f
        # la carte (plus large que haute) remplit l'écran : zoom « couvrir » au départ
        p.wait_for_function("(() => { const l = document.querySelector('.ct-pz > .mj-pz-layer').getBoundingClientRect(); return l.top <= 2 && l.bottom >= innerHeight - 2 && l.left <= 2 && l.right >= innerWidth - 2; })()", timeout=4000)
        assert p.evaluate("!!document.elementFromPoint(195, 830).closest('.mj-map-main')"), 'les onglets passent devant la carte'
        assert not boite(p, '#c42-col')['vis']
        # outils dépliés : la barre se pose sous les commandes, ses boutons sont dans l'écran
        p.click('.c42-flot [data-a="c42-outils"]'); settle(p, 400)
        bar = boite(p, '.mj-map-main > .mj-map-bar')
        assert bar['vis'] and bar['x'] >= 0 and bar['x'] + bar['w'] <= 391, bar
        # panneau en tiroir, en bas de l'écran
        p.click('.c42-flot [data-a="c42-panneau"]'); settle(p, 400)
        col = boite(p, '#c42-col')
        assert col['vis'] and abs(col['y'] + col['h'] - 844) < 2 and col['h'] <= 844 * 0.6, col
        shot(p, 'cartes_plein_cadre_tel_fr')
        p.click('.c42-flot .c42-sortie'); settle(p, 600)
        assert p.locator('.mj-map.ct-plein').count() == 0 and p.locator('.view-carte .mj-pz-tools .c42-plein-btn').count() == 1
        clean(p); assert_clean(p, 'plein cadre téléphone')
        ctx.close()
    finally:
        api(pn, 'DELETE', f"{B}/entries/{mid}")
        cn.close()


@test('cartes plein cadre : écran de table — la carte du plateau prend tout l’écran 1920 × 1080, sans en-tête ni pied', real=True)
def t_plein_tv(b):
    cn, pn = ouvrir(b, 'noah', 1366, 900, 'en')
    B = f"/api/campaigns/{ST['cid']}"
    r = api(pn, 'POST', B + '/entries', {'type': 'map', 'title': 'Table e2e', 'body': '', 'visibility': 'group', 'data': donjon('plein-table')})
    mid = r['body']['id']
    tok = None
    try:
        api(pn, 'POST', f"{B}/entries/{mid}/board", {'op': 'settings', 'tv': True})
        tok = api(pn, 'POST', B + '/display-tokens', {'label': 'Table e2e'})['body']
        ctx, tv = new_page(b, w=1920, h=1080, real=True, lang='en', hash='#/tv/' + tok['token'])
        tv.wait_for_selector('.tv.tv-hasboard .tv-map svg', timeout=10000); settle(tv, 1200)
        s = boite(tv, '.tv-board .tv-map svg')
        assert abs(s['x']) < 1 and abs(s['y']) < 1 and abs(s['w'] - 1920) < 1 and abs(s['h'] - 1080) < 1, s
        assert not boite(tv, '.tv-foot')['vis']
        assert not boite(tv, '.tv-top h1')['vis']
        # boutons de l'écran (son, nuit, plein écran) : toujours là, discrets
        assert tv.locator('.tv-top [data-a="tv-full"]').count() == 1
        # le cadre de la carte suit la proportion de l'écran (16:9), sans dépasser la carte (40 × 30 cases)
        vb = tv.evaluate("(() => { const v = document.querySelector('.tv-map svg').viewBox.baseVal; return [v.width, v.height]; })()")
        assert vb[0] / vb[1] <= 16 / 9 + 0.01, vb
        shot(tv, 'cartes_plein_cadre_table_1920_en')
        clean(tv); assert_clean(tv, 'écran de table')
        ctx.close()
    finally:
        api(pn, 'POST', f"{B}/entries/{mid}/board", {'op': 'settings', 'tv': False})
        if tok:
            api(pn, 'DELETE', f"{B}/display-tokens/{tok['ref']}")
        api(pn, 'DELETE', f"{B}/entries/{mid}")
        cn.close()

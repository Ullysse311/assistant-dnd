# -*- coding: utf-8 -*-
"""4.0 (chantier lieux-ville) contre le VRAI serveur (run.py --real). Le MJ (noah, anglais, PC 1366) génère un bourg
depuis l'écran des cartes (source « Town or village », taille, graine ; le titre reprend le nom du bourg), les lieux
notables deviennent des repères cachés ; il range le bourg dans l'atlas (une région y mène, niveau « ville ») ;
« Entrer » sur le repère d'une taverne ouvre « Générer un lieu » réglé sur elle (même nom, même graine) ; « Préparer »
crée le bâtiment et le repère y mène ensuite ; un château (chantier lieux-chateau) suit le même chemin : « Entrer » ouvre
« Générer un lieu » réglé sur lui (château, manoir fortifié, grand, même nom, même graine), « Préparer » crée ses
niveaux et la fiche privée du lieu, puis le repère mène à son rez-de-chaussée. En jeu : un jeton sur
la place, une partie révélée ; le joueur (julien, français, téléphone 390) voit la ville révélée et son jeton, jamais
les repères cachés (écran et API) ; écran de table 1920 × 1080. Filtre commun : « lieux-ville »."""
import re
from lib import test, new_page, login, settle, go, shot, assert_clean

TOP = 'dialog.sheet[open]:not(.out)'
SEED = 'e2e-ville'


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def ouvrir(b, user, w, h, lang):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang)
    login(p, user)
    p.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000)
    settle(p, 400)
    return ctx, p, p.evaluate("location.hash.split('/')[2]")


def top(p):
    p.wait_for_selector(TOP, timeout=6000)
    settle(p, 150)
    return p.locator(TOP).last


def maybe_confirm(p):
    settle(p, 400)
    loc = p.locator(TOP)
    if loc.count() and loc.last.get_attribute('aria-label') in ('Share with the group', 'Publier au groupe', 'Publier au groupe ?', 'Publish to the group?'):
        loc.last.locator('[data-ok]').click()
        settle(p, 600)


def decode(rle):
    return ''.join(ch * (int(n) if n else 1) for ch, n in re.findall(r'(\D)(\d*)', rle))


def encode(s):
    out, k = [], 0
    while k < len(s):
        j = k
        while j < len(s) and s[j] == s[k]:
            j += 1
        out.append(s[k] + (str(j - k) if j - k > 1 else ''))
        k = j
    return ''.join(out)


def pins_of(p, B, mid):
    return api(p, 'GET', f'{B}/entries?type=pin&parent={mid}&limit=500&full=1')['body']['items']


@test('lieux-ville : le MJ génère un bourg, le range dans l’atlas et le joue ; « Entrer » génère l’intérieur d’une taverne ou d’un château (puis y mène) ; le joueur ne voit jamais les repères cachés', real=True)
def t_ville(b):
    cn, pn, cid = ouvrir(b, 'noah', 1366, 900, 'en')
    B = f'/api/campaigns/{cid}'
    made, ctxs, tok = [], [cn], None
    mid = None
    try:
        # ---- création depuis l'écran des cartes : source « ville », taille bourg, graine fixée
        go(pn, f'#/c/{cid}/carte')
        pn.wait_for_selector('.view-carte', timeout=8000); settle(pn, 600)
        pn.click('.view-h [data-a="map-new"]')
        top(pn)
        pn.click(f'{TOP} label:has(input[name="src"][value="town"])'); settle(pn, 500)
        pn.wait_for_selector(f'{TOP} [data-ct-prev] svg', timeout=6000)
        pn.click(f'{TOP} label:has(input[name="gtaille"][value="bourg"])'); settle(pn, 300)
        pn.fill(f'{TOP} #ct-seed', SEED); settle(pn, 700)
        titre = pn.input_value('#map-title')
        assert titre and titre in pn.inner_text(f'{TOP} [data-ct-prevtxt]'), (titre, pn.inner_text(f'{TOP} [data-ct-prevtxt]'))
        assert pn.locator(f'{TOP} input[name="fog"]').is_checked(), 'brouillard par défaut pour le MJ'
        pn.click(f'{TOP} label:has(input[name="vis"][value="group"])')
        shot(pn, 'lieux_ville_nouvelle_1366_en')
        pn.locator(TOP).last.locator('[data-ok]').click()
        maybe_confirm(pn)
        settle(pn, 1500)
        maps = api(pn, 'GET', f'{B}/entries?type=map&full=1')['body']['items']
        m = next(x for x in maps if x['title'] == titre)
        mid = m['id']; made.append(mid)
        assert m['data']['gen']['type'] == 'town' and m['data']['gen']['taille'] == 'bourg' and m['data']['gen']['seed'] == SEED, m['data']['gen']
        assert m['data']['ville']['bat'] and m['data']['fog']['on'] is True
        # ---- lieux notables : des repères cachés aux joueurs, posés tout seuls
        pn.wait_for_function(f"document.querySelectorAll('.ct-pz .lv-repere').length >= 9", timeout=10000)
        pins = pins_of(pn, B, mid)
        assert len(pins) >= 9, len(pins)
        assert all(p['visibility'] == 'gm' and p['data']['lieu']['type'] in ('taverne', 'boutique', 'maison', 'temple', 'chateau') for p in pins), pins[0]
        pn.wait_for_selector('.view-carte .ct-pz svg .vl-toit', state='attached', timeout=8000)
        assert pn.locator('.ct-pz svg .vl-rue').count() >= 1
        pn.locator('.ct-pz').scroll_into_view_if_needed(); settle(pn, 400)
        shot(pn, 'lieux_ville_mj_1366_en')
        # ---- « Entrer » sur la taverne : la feuille « Générer un lieu » s'ouvre réglée sur ce lieu (type, nom, graine :
        # toujours le même bâtiment) ; « Préparer » crée le bâtiment en privé, et le repère mène ensuite à son rez-de-chaussée
        tav = next(p for p in pins if p['data']['lieu']['type'] == 'taverne')
        pn.click(f'.mj-pin[data-id="{tav["id"]}"]')
        btn = pn.locator(f'[data-key="det-{tav["id"]}"] [data-a="lv-entrer"]')
        btn.wait_for(timeout=5000)
        box = btn.bounding_box()
        assert box['height'] >= 35.5, box
        btn.click()
        pn.wait_for_selector('.lieu-new [data-lieu-prev] svg', timeout=8000); settle(pn, 600)
        assert pn.input_value('.lieu-new [name="lnom"]') == tav['title']
        assert pn.input_value('.lieu-new [name="lseed"]') == tav['data']['lieu']['graine'][:40]
        assert pn.locator('.lieu-new input[name="ltype"][value="taverne"]').is_checked()
        shot(pn, 'lieux_ville_entrer_1366_en')
        pn.click('.lieu-new [data-lieu-prep]')
        pn.wait_for_function("() => !document.querySelector('.lieu-new')", timeout=20000); settle(pn, 800)
        lie = api(pn, 'GET', f'{B}/entries/{tav["id"]}')['body']
        rdc = lie['data']['entryId']
        assert rdc, lie['data']
        # 4.0 (finitions-3) : le bâtiment s'ouvre à sa propre adresse (rechargement, lien, « Retour » vers la ville)
        assert pn.evaluate('location.hash').endswith(f'/carte/{rdc}'), pn.evaluate('location.hash')
        bat = api(pn, 'GET', f'{B}/entries/{rdc}')['body']
        assert bat['type'] == 'map' and bat['visibility'] == 'private' and bat['title'] == tav['title'], (bat['type'], bat['visibility'], bat['title'])
        g = bat['data']['gen']
        assert g['type'] == 'building' and g['bt'] == 'taverne' and g['seed'] == tav['data']['lieu']['graine'][:40], g
        # un deuxième « Entrer » mène au rez-de-chaussée (aucune feuille, aucune copie)
        go(pn, f'#/c/{cid}/carte/{mid}')
        pn.wait_for_selector(f'.mj-pin[data-id="{tav["id"]}"]', timeout=8000); settle(pn, 400)
        pn.click(f'.mj-pin[data-id="{tav["id"]}"]')
        pn.locator(f'[data-key="det-{tav["id"]}"] [data-a="lv-entrer"]').click()
        pn.wait_for_function(f"location.hash.endsWith('{rdc}')", timeout=8000); settle(pn, 400)
        assert pn.locator('.lieu-new').count() == 0
        cartes = api(pn, 'GET', f'{B}/entries?type=map&limit=500')['body']['items']
        assert sum(1 for x in cartes if x['title'] == tav['title']) == 1
        # ---- un château : « Entrer » ouvre aussi « Générer un lieu » réglé sur lui (château, manoir fortifié, grand, même
        # nom, même graine) ; « Préparer » crée ses niveaux et la fiche du lieu en privé, puis le repère mène au rez-de-chaussée
        cha = api(pn, 'POST', f'{B}/entries', {'type': 'pin', 'title': 'Castle e2e', 'parentId': mid, 'visibility': 'gm', 'data': {'x': 0.31, 'y': 0.33, 'entryId': None, 'revealed': False, 'kind': 'pin', 'lieu': {'type': 'chateau', 'variante': 'manoir', 'taille': 'grande', 'graine': 'lce2e', 'nom': 'Castle e2e'}}})['body']
        made.append(cha['id'])
        go(pn, f'#/c/{cid}/carte/{mid}')
        pn.wait_for_selector(f'.mj-pin[data-id="{cha["id"]}"]', timeout=8000); settle(pn, 400)
        pn.click(f'.mj-pin[data-id="{cha["id"]}"]')
        pn.locator(f'[data-key="det-{cha["id"]}"] [data-a="lv-entrer"]').click()
        pn.wait_for_selector('.lieu-new [data-lieu-prev] svg', timeout=8000); settle(pn, 600)
        assert pn.locator('.lieu-new input[name="ltype"][value="chateau"]').is_checked()
        assert pn.input_value('.lieu-new [name="lvar"]') == 'manoir'
        assert pn.locator('.lieu-new input[name="lsize"][value="l"]').is_checked()
        assert pn.input_value('.lieu-new [name="lnom"]') == 'Castle e2e'
        assert pn.input_value('.lieu-new [name="lseed"]') == 'lce2e'
        assert 'Garrison' in pn.inner_text('.lieu-new [data-lieu-contenu]')
        shot(pn, 'lieux_ville_entrer_chateau_1366_en')
        pn.click('.lieu-new [data-lieu-prep]')
        pn.wait_for_function("() => !document.querySelector('.lieu-new')", timeout=20000); settle(pn, 800)
        lie = api(pn, 'GET', f'{B}/entries/{cha["id"]}')['body']
        rdc_c = lie['data']['entryId']
        assert rdc_c, lie['data']
        assert pn.evaluate('location.hash').endswith(f'/carte/{rdc_c}'), pn.evaluate('location.hash')
        bat = api(pn, 'GET', f'{B}/entries/{rdc_c}')['body']
        assert bat['type'] == 'map' and bat['visibility'] == 'private' and bat['title'] == 'Castle e2e', (bat['type'], bat['visibility'], bat['title'])
        g = bat['data']['gen']
        assert g['type'] == 'building' and g['bt'] == 'chateau' and g['seed'] == 'lce2e', g
        cartes = api(pn, 'GET', f'{B}/entries?type=map&limit=500')['body']['items']
        niveaux = [x for x in cartes if x['title'] == 'Castle e2e' or x['title'].startswith('Castle e2e · ')]
        assert len(niveaux) >= 3 and all(x['visibility'] == 'private' for x in niveaux), [(x['title'], x['visibility']) for x in niveaux]
        places = api(pn, 'GET', f'{B}/entries?type=place&limit=500')['body']['items']
        fiche = next(x for x in places if x['title'] == 'Castle e2e')
        fid = fiche['id']
        assert fiche['visibility'] == 'private', fiche['visibility']
        # un deuxième « Entrer » mène au rez-de-chaussée (aucune feuille, aucune copie) ; « Retour » ramène au bourg
        pn.go_back()
        pn.wait_for_function(f"location.hash.endsWith('/carte/{mid}')", timeout=8000)
        pn.wait_for_selector(f'.mj-pin[data-id="{cha["id"]}"]', timeout=8000); settle(pn, 400)
        # le repère peut être resté choisi depuis le premier passage : on ne le clique que si son détail n'est pas ouvert
        if not pn.locator(f'[data-key="det-{cha["id"]}"] [data-a="lv-entrer"]').count():
            pn.click(f'.mj-pin[data-id="{cha["id"]}"]')
        pn.locator(f'[data-key="det-{cha["id"]}"] [data-a="lv-entrer"]').click()
        pn.wait_for_function(f"location.hash.endsWith('{rdc_c}')", timeout=8000); settle(pn, 400)
        assert pn.locator('.lieu-new').count() == 0
        cartes = api(pn, 'GET', f'{B}/entries?type=map&limit=500')['body']['items']
        assert sum(1 for x in cartes if x['title'] == 'Castle e2e') == 1
        # ---- atlas : une région mène au bourg, rangé au niveau « ville »
        reg = api(pn, 'POST', f'{B}/entries', {'type': 'map', 'title': 'The Vale e2e', 'visibility': 'group', 'data': {'level': 'region', 'grid': {'kind': 'hex', 'cols': 12, 'rows': 8, 'cell': 20, 'orient': 'flat', 'cells': 'p96'}}})['body']
        made.append(reg['id'])
        rp = api(pn, 'POST', f'{B}/entries', {'type': 'pin', 'title': 'The town', 'parentId': reg['id'], 'visibility': 'group', 'data': {'x': 0.5, 'y': 0.5, 'entryId': mid, 'revealed': True}})['body']
        made.append(rp['id'])
        atlas = api(pn, 'GET', f'{B}/atlas')['body']
        noeud = next(c for c in atlas['cartes'] if c['id'] == mid)
        assert noeud['niveau'] == 'city' and reg['id'] in noeud['parents'], noeud
        go(pn, f'#/c/{cid}/carte/{reg["id"]}')
        pn.wait_for_selector(f'.at-pres [data-id="{mid}"]', timeout=10000)
        assert pn.locator(f'.mj-pin.at-repere-city[data-id="{rp["id"]}"]').count() == 1
        go(pn, f'#/c/{cid}/carte/{mid}')
        pn.wait_for_selector('.at-niv select', timeout=10000); settle(pn, 300)
        # niveau déduit de la génération (« Auto (City) »), sans rien choisir
        assert pn.input_value('.at-niv select') == '' and pn.get_attribute('.at-bar', 'data-niveau') == 'city'
        # ---- en jeu : un quartier révélé autour de la place, un jeton, un repère révélé (les autres restent cachés)
        cur = api(pn, 'GET', f'{B}/entries/{mid}')['body']
        g = cur['data']['grid']
        cols, rows = g['cols'], g['rows']
        rev = list(decode(cur['data']['fog']['rev']))
        for y in range(rows // 2 - 14, rows // 2 + 14):
            for x in range(cols // 2 - 20, cols // 2 + 20):
                rev[y * cols + x] = 'r'
        r = api(pn, 'PATCH', f'{B}/entries/{mid}', {'data': {**cur['data'], 'fog': {'on': True, 'rev': encode(''.join(rev))}}, 'ifVersion': cur['version']})
        assert r['status'] == 200, r
        c = g['cell']
        r = api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'add', 'tokens': [{'id': 'heros', 'k': 'monster', 'name': 'Scout', 'size': 'M', 'x': cols // 2 * c + c / 2, 'y': rows // 2 * c + c / 2}]})
        assert r['status'] == 200, r
        pins = pins_of(pn, B, mid)
        # le lieu le plus proche de la place (dans le quartier révélé)
        montre = min((p for p in pins if p['id'] != tav['id']), key=lambda p: (p['data']['x'] - 0.5) ** 2 + (p['data']['y'] - 0.5) ** 2)
        caches = [p for p in pins if p['id'] != montre['id']]
        r = api(pn, 'PATCH', f'{B}/entries/{montre["id"]}', {'visibility': 'group', 'ifVersion': montre['version']})
        assert r['status'] == 200, r
        cj, pj, _ = ouvrir(b, 'julien', 390, 844, 'fr')
        ctxs.append(cj)
        go(pj, f'#/c/{cid}/carte/{mid}')
        pj.wait_for_selector('.ct-tok', timeout=10000); settle(pj, 900)
        assert pj.locator('.ct-pz svg .vl-toit').count() >= 1, 'la ville révélée se dessine chez le joueur'
        assert pj.locator('.ct-pz .mj-pin').count() == 1, pj.locator('.ct-pz .mj-pin').count()
        assert pj.locator(f'.mj-pin[data-id="{montre["id"]}"]').count() == 1
        vus = pins_of(pj, B, mid)
        assert [p['id'] for p in vus] == [montre['id']], [p['title'] for p in vus]
        page = pj.content()
        for p in caches:
            assert p['id'] not in page and p['title'] not in page, p['title']
        vu = str(api(pj, 'GET', f'{B}/entries/{mid}')['body'])
        assert SEED not in vu, vu[max(0, vu.find(SEED) - 300):vu.find(SEED) + 100]
        assert api(pj, 'GET', f'{B}/entries/{fid}')['status'] == 404, 'la fiche du lieu reste au MJ'
        pj.errors[:] = [e for e in pj.errors if 'status of 404' not in e]  # le refus voulu ci-dessus
        # le joueur ne voit pas « Entrer » sur le repère révélé
        pj.locator(f'.mj-pin-list [data-a="map-focus"][data-id="{montre["id"]}"]').click()
        pj.wait_for_selector(f'[data-key="det-{montre["id"]}"]', timeout=5000)
        assert pj.locator('[data-a="lv-entrer"]').count() == 0
        pj.locator('.ct-pz').scroll_into_view_if_needed(); settle(pj, 300)
        shot(pj, 'lieux_ville_joueur_390_fr')
        # ---- écran de table
        api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'settings', 'tv': True})
        tok = api(pn, 'POST', B + '/display-tokens', {'label': 'Ville e2e'})['body']
        ct, tv = new_page(b, w=1920, h=1080, real=True, lang='en', hash='#/tv/' + tok['token'])
        ctxs.append(ct)
        tv.wait_for_selector('.tv.tv-hasboard .tv-map svg .vl-toit', state='attached', timeout=10000); settle(tv, 1200)
        assert caches[0]['title'] not in tv.content()
        shot(tv, 'lieux_ville_table_1920_en')
        for p, label in ((pn, 'MJ'), (pj, 'joueur'), (tv, 'table')):
            clean(p); assert_clean(p, label)
    finally:
        if mid:
            api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'settings', 'tv': False})
            for p in pins_of(pn, B, mid):
                api(pn, 'DELETE', f'{B}/entries/{p["id"]}')
        if tok:
            api(pn, 'DELETE', f"{B}/display-tokens/{tok['ref']}")
        for i in reversed(made):
            api(pn, 'DELETE', f'{B}/entries/{i}')
        for c in ctxs:
            c.close()

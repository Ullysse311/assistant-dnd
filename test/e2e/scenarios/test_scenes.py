# -*- coding: utf-8 -*-
"""2.9 (M10) conduite de séance en scènes, contre le VRAI serveur (run.py --real).
Noah (MJ, anglais, PC 1366) prépare un plan de séance pour la soirée planifiée du jour : une scène créée dans
l'éditeur (lieu, PNJ, indice nouveau), deux autres ajoutées, l'ordre changé au clavier et en glissant la poignée.
La soirée commence : le panneau « Scène en cours » de l'écran du MJ retrouve le plan tout seul ; Noah commence, marque
un indice trouvé, montre le PNJ sur l'écran de table (publié d'abord, sur confirmation), passe à la scène suivante.
La soirée finie, le panneau propose de faire glisser ce qui n'a pas été joué : un nouveau plan reçoit les scènes.
Le bilan de la soirée (MJ) dit quelles scènes ont été jouées. julien (joueur) ne voit ni l'écran ni les plans.
Puis Noah au téléphone (390, français) : onglet « Ce soir », page du plan, indices à placer, éditeur de scène.
Pas de débordement, contraste AA, aucun mot français à l'écran anglais (hors noms propres)."""
import datetime
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, low_contrast

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|pour|avec|Scène|Scènes|jouée|Indices|soirée|Glisser)\b')
ST = {}


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def open_as(b, user, w, h, lang):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang)
    login(p, user)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse'); settle(p, 500)
    p.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000)
    p.evaluate(f"window.__GDG.i18n.setLang('{lang}')")
    settle(p, 400)
    ST['cid'] = p.evaluate("location.hash.split('/')[2]")
    return ctx, p


def french_left(p, sel='#view'):
    txt = p.inner_text(sel)
    for proper in ('Mages de Toulouse', 'Noah'):
        txt = txt.replace(proper, '')
    return FRENCH.findall(txt)


def mk(p, B, body):
    r = api(p, 'POST', f'{B}/entries', body)
    assert r['status'] == 201, r
    return r['body']['id']


def order(p):
    return p.evaluate("Array.from(document.querySelectorAll('.sc-list > [data-w] .sc-scene-t')).map((e) => e.textContent.trim())")


@test('scènes : noah (MJ, EN, PC) — prépare un plan scène par scène, conduit la soirée depuis l’écran du MJ, écran de table, glissement, bilan', real=True)
def t_scenes_pc(b):
    cn, pn = open_as(b, 'noah', 1366, 900, 'en')
    cid = ST['cid']
    B = f'/api/campaigns/{cid}'
    today = datetime.date.today().isoformat()
    ST['B'] = B
    # fiches du MJ (réservées aux MJ) et soirée planifiée du jour (Disponibilités)
    ST['place'] = mk(pn, B, {'type': 'place', 'title': 'The Burnt Mill', 'body': 'Ashes still warm.', 'visibility': 'gm', 'data': {'region': 'Riverlands'}})
    ST['npc'] = mk(pn, B, {'type': 'npc', 'title': 'Miller Aldra', 'body': 'She hides her son in the loft.', 'visibility': 'gm', 'data': {'role': 'miller', 'attitude': 'wary'}})
    ST['doc'] = mk(pn, B, {'type': 'handout', 'title': 'Scorched letter', 'body': 'Meet at the ford.', 'visibility': 'gm', 'data': {}})
    ST['enc'] = mk(pn, B, {'type': 'encounter', 'title': 'Hungry wolves', 'visibility': 'gm', 'data': {'monsters': [{'name': 'Wolf', 'count': 3, 'hp': 11, 'ac': 13}]}})
    ST['ses'] = mk(pn, B, {'type': 'session', 'title': 'Mill night', 'visibility': 'group', 'data': {'status': 'planned', 'date': today, 'time': '20:30'}})
    try:
        # liste des plans : vide, la soirée du jour proposée
        go(pn, f'#/c/{cid}/scenes')
        pn.wait_for_selector('.view-scenes [data-key="free"]', timeout=10000); settle(pn, 300)
        assert 'Mill night' in pn.inner_text('[data-key="free"]')
        assert not french_left(pn), french_left(pn)
        # « Prepare the plan » : titre et soirée préremplis, partagé avec tous les MJ
        pn.click('[data-a="sc-new-for"]')
        pn.wait_for_selector('dialog[open] #sc-p-title', timeout=5000); settle(pn, 300)
        assert pn.input_value('dialog[open] #sc-p-title') == 'Mill night'
        assert pn.input_value('dialog[open] #sc-p-ses') == ST['ses']
        pn.click('dialog[open] label:has(input[name="vis"][value="gm"])')
        pn.fill('dialog[open] #sc-p-body', 'Autumn rain, smoke everywhere.')
        pn.click('dialog[open] [data-ok]')
        pn.wait_for_function("location.hash.includes('/scenes/')", timeout=8000)
        pn.wait_for_selector('.view-scenes [data-key="head"]', timeout=8000); settle(pn, 400)
        ST['plan'] = pn.evaluate("location.hash.split('/')[4].split('?')[0]")
        # première scène dans l'éditeur : lieu, PNJ, indice nouveau (créé pour les MJ), durée
        pn.click('[data-a="sc-add"]')
        pn.wait_for_selector('dialog[open] #sc-f-title', timeout=5000); settle(pn, 300)
        pn.fill('dialog[open] #sc-f-title', 'Arrival at the mill')
        pn.fill('dialog[open] #sc-f-hook', 'Smoke can be seen from the road.')
        pn.fill('dialog[open] #sc-in-place', 'The Burnt Mill'); pn.press('dialog[open] #sc-in-place', 'Enter')
        pn.fill('dialog[open] #sc-in-npcs', 'Miller Aldra'); pn.press('dialog[open] #sc-in-npcs', 'Enter')
        pn.fill('dialog[open] #sc-in-handouts', 'Scorched letter'); pn.press('dialog[open] #sc-in-handouts', 'Enter')
        pn.fill('dialog[open] #sc-in-clues', 'Hobnailed boot prints')
        pn.fill('dialog[open] #sc-f-min', '20')
        pn.fill('dialog[open] #sc-f-notes', 'Aldra lies about her son.')
        assert pn.locator('dialog[open] [data-pick="npcs"] .sc-pk').count() == 1
        no_overflow(pn, 'scene editor 1366')
        assert not french_left(pn, 'dialog[open]'), french_left(pn, 'dialog[open]')
        shot(pn, 'scenes_editeur_1366')
        pn.click('dialog[open] [data-ok]')
        pn.wait_for_selector('.sc-list > [data-w]', timeout=8000); settle(pn, 500)
        card = pn.inner_text('.sc-list > [data-w]')
        assert 'Arrival at the mill' in card and 'Miller Aldra' in card and 'Hobnailed boot prints' in card, card
        # deux autres scènes (plus vite : par l'API, comme le ferait l'éditeur)
        plan = api(pn, 'GET', f"{B}/scenes/{ST['plan']}")['body']
        raw = [{'id': s['id'], 'title': s['title'], 'hook': s['hook'], 'place': s['place']['id'] if s['place'] else None, 'npcs': [r['id'] for r in s['npcs']],
                'encounters': [], 'handouts': [r['id'] for r in s['handouts']], 'clues': [r['id'] for r in s['clues']], 'notes': s['notes'], 'minutes': s['minutes']} for s in plan['scenes']]
        raw += [{'title': 'The wolves', 'encounters': [ST['enc']], 'minutes': 40}, {'title': 'Back to the village', 'minutes': 15}]
        r = api(pn, 'PUT', f"{B}/scenes/{ST['plan']}", {'scenes': raw, 'ifVersion': plan['version']})
        assert r['status'] == 200, r
        settle(pn, 900)
        pn.wait_for_function("document.querySelectorAll('.sc-list > [data-w]').length === 3", timeout=8000)
        assert order(pn) == ['Arrival at the mill', 'The wolves', 'Back to the village'], order(pn)
        # ordre au clavier : la dernière scène en tête (Début), puis redescendue d'un cran (flèche bas)
        pn.focus('.sc-list > [data-w]:nth-child(3) .wd-grip'); pn.keyboard.press('Home'); settle(pn, 700)
        assert order(pn)[0] == 'Back to the village', order(pn)
        pn.wait_for_function("document.activeElement && document.activeElement.classList.contains('wd-grip')", timeout=3000)
        pn.keyboard.press('ArrowDown'); settle(pn, 700)
        assert order(pn) == ['Arrival at the mill', 'Back to the village', 'The wolves'], order(pn)
        # glisser la poignée : « The wolves » avant « Back to the village »
        pn.set_viewport_size({'width': 1366, 'height': 1600}); settle(pn, 300)
        src = pn.locator('.sc-list > [data-w]:nth-child(3) .wd-grip').bounding_box()
        dst = pn.locator('.sc-list > [data-w]:nth-child(2)').bounding_box()
        pn.mouse.move(src['x'] + src['width'] / 2, src['y'] + src['height'] / 2)
        pn.mouse.down()
        for i in range(1, 13):
            pn.mouse.move(src['x'] + src['width'] / 2, src['y'] + (dst['y'] + 10 - src['y']) * i / 12)
            pn.wait_for_timeout(25)
        pn.mouse.up(); settle(pn, 800)
        pn.set_viewport_size({'width': 1366, 'height': 900}); settle(pn, 300)
        assert order(pn) == ['Arrival at the mill', 'The wolves', 'Back to the village'], order(pn)
        no_overflow(pn, 'plan 1366')
        assert not low_contrast(pn, '.view-scenes'), low_contrast(pn, '.view-scenes')
        assert not french_left(pn), french_left(pn)
        shot(pn, 'scenes_plan_1366')

        # julien (joueur) : ni l'écran Scènes dans la navigation, ni les plans par l'API
        cj, pj = open_as(b, 'julien', 390, 844, 'fr')
        assert api(pj, 'GET', f'{B}/scenes')['status'] == 403
        assert api(pj, 'GET', f"{B}/entries/{ST['plan']}")['status'] == 404
        assert pj.locator('a[href$="/scenes"]').count() == 0
        cj.close()

        # la soirée commence : le panneau retrouve le plan de la soirée planifiée du jour
        live = api(pn, 'POST', f'{B}/sessions', {'title': 'Session at the mill'})
        assert live['status'] == 201, live
        ST['live'] = live['body']['id']
        tok = api(pn, 'POST', f'{B}/display-tokens', {'label': 'TV'})['body']['token']
        go(pn, f'#/c/{cid}/ecran-mj')
        pn.wait_for_selector('[data-key="p-scene"] [data-a="sc-op"][data-op="next"]', timeout=10000); settle(pn, 300)
        panel = '[data-key="p-scene"]'
        assert 'Mill night' in pn.inner_text(panel)
        pn.click(f'{panel} [data-a="sc-op"][data-op="next"]')
        pn.wait_for_selector(f'{panel} .sc-now', timeout=8000); settle(pn, 400)
        assert 'Arrival at the mill' in pn.inner_text(f'{panel} .sc-now')
        assert pn.locator(f'{panel} .sc-ref-npcs a[data-peek-local]').count() == 1, 'aperçu du PNJ au survol'
        # indice trouvé : un toucher (l'indice reste privé ; « Publier au groupe » est seulement proposé)
        pn.click(f'{panel} [data-a="sc-found"]'); settle(pn, 600)
        assert pn.get_attribute(f'{panel} [data-a="sc-found"]', 'aria-pressed') == 'true'
        clue = [c for c in api(pn, 'GET', f'{B}/scenes/clues')['body']['items'] if c['title'] == 'Hobnailed boot prints'][0]
        assert clue['found'] and clue['visibility'] == 'gm', clue
        # le PNJ sur l'écran de table : pas encore publié, une confirmation publie puis montre
        pn.click(f'{panel} .sc-ref-npcs [data-a="sc-tv"]')
        pn.wait_for_selector('dialog[open] [data-ok], dialog[open] .btn.primary', timeout=5000); settle(pn, 200)
        pn.click('dialog[open] .sheet-f .btn.primary'); settle(pn, 900)
        pn.wait_for_selector(f'{panel} [data-key="tvon"]', timeout=8000)
        assert 'Miller Aldra' in pn.inner_text(f'{panel} [data-key="tvon"]')
        ct, pt = new_page(b, w=1366, h=768, real=True, lang='en', hash=f'#/tv/{tok}')
        pt.wait_for_selector('.tv-rev-npc', timeout=10000); settle(pt, 500)
        tvtxt = pt.inner_text('.tv-rev-npc')
        assert 'Miller Aldra' in tvtxt and 'Arrival' not in pt.inner_text('body') and 'lies about' not in pt.inner_text('body'), tvtxt
        shot(pt, 'scenes_tv_1366')
        ct.close()
        no_overflow(pn, 'GM screen 1366')
        assert not french_left(pn, panel), french_left(pn, panel)
        pn.locator(panel).scroll_into_view_if_needed(); settle(pn, 200)
        shot(pn, 'scenes_ecran_mj_1366')
        # scène suivante : « The wolves » (rencontre prête à lancer)
        pn.click(f'{panel} [data-a="sc-op"][data-op="next"]'); settle(pn, 800)
        assert 'The wolves' in pn.inner_text(f'{panel} .sc-now')
        assert pn.locator(f'{panel} [data-a="sc-launch"]').count() == 1

        # fin de soirée : le panneau propose de faire glisser ce qui n'a pas été joué
        assert api(pn, 'POST', f"{B}/sessions/{ST['live']}/end", {})['status'] == 200
        pn.wait_for_selector(f'{panel} [data-a="sc-slip"]', timeout=10000); settle(pn, 300)
        pn.click(f'{panel} [data-a="sc-slip"]')
        pn.wait_for_selector('dialog[open] .sc-slipf', timeout=5000); settle(pn, 300)
        assert pn.locator('dialog[open] [name="sc"]:checked').count() == 2
        no_overflow(pn, 'slip sheet 1366')
        assert not french_left(pn, 'dialog[open]'), french_left(pn, 'dialog[open]')
        shot(pn, 'scenes_glisser_1366')
        pn.click('dialog[open] [data-ok]'); settle(pn, 900)
        plans = api(pn, 'GET', f'{B}/scenes')['body']['items']
        nxt = [p for p in plans if p['status'] == 'draft']
        assert len(nxt) == 1 and [s['title'] for s in nxt[0]['scenes']] == ['The wolves', 'Back to the village'], plans
        ST['next'] = nxt[0]['id']
        # bilan de la soirée (MJ) : scènes jouées, reportées
        go(pn, f"#/c/{cid}/bilan/{ST['live']}")
        pn.wait_for_selector('[data-key="sc-bilan"]', timeout=10000); settle(pn, 400)
        bil = pn.inner_text('[data-key="sc-bilan"]')
        assert 'Arrival at the mill' in bil and 'Played' in bil and 'Carried over' in bil and 'Hobnailed boot prints' in bil, bil
        no_overflow(pn, 'recap 1366')
        pn.locator('[data-key="sc-bilan"]').scroll_into_view_if_needed(); settle(pn, 200)
        shot(pn, 'scenes_bilan_1366')
        clean(pn)
        assert_clean(pn, 'noah PC')
    finally:
        cn.close()


@test('scènes : noah au téléphone (390, FR) — « Ce soir », page du plan, indices à placer, éditeur de scène', real=True)
def t_scenes_phone(b):
    cn, pn = open_as(b, 'noah', 390, 844, 'fr')
    cid = ST['cid']
    B = f'/api/campaigns/{cid}'
    try:
        if not ST.get('next'):
            r = api(pn, 'POST', f'{B}/scenes', {'title': 'Soirée du gué', 'scenes': [{'title': 'Les loups', 'minutes': 40}, {'title': 'Retour au village', 'minutes': 15}]})
            assert r['status'] == 201, r
            ST['next'] = r['body']['id']
        live = api(pn, 'POST', f'{B}/sessions', {'title': 'Soirée du gué'})
        assert live['status'] == 201, live
        # « Ce soir » : un plan à jouer ce soir (aucun n'est rattaché à cette soirée)
        go(pn, f'#/c/{cid}/scenes/live')
        pn.wait_for_selector('.view-scenes [data-key="tonight"] [data-a="sc-op"]', timeout=10000); settle(pn, 300)
        pn.click(f'[data-key="tonight"] [data-key="cd-{ST["next"]}"] [data-a="sc-op"]')
        pn.wait_for_selector('[data-key="tonight"] .sc-now', timeout=8000); settle(pn, 500)
        txt = pn.inner_text('[data-key="tonight"]')
        assert 'Scène suivante' in txt or 'Terminer la scène' in txt, txt
        no_overflow(pn, 'ce soir 390')
        assert not low_contrast(pn, '.view-scenes'), low_contrast(pn, '.view-scenes')
        shot(pn, 'scenes_ce_soir_390')
        # liste des plans au téléphone
        go(pn, f'#/c/{cid}/scenes')
        pn.wait_for_selector('.view-scenes .sc-plan', timeout=8000); settle(pn, 300)
        no_overflow(pn, 'liste 390')
        assert not low_contrast(pn, '.view-scenes'), low_contrast(pn, '.view-scenes')
        shot(pn, 'scenes_liste_390')
        # page du plan au téléphone
        go(pn, f"#/c/{cid}/scenes/{ST['next']}")
        pn.wait_for_selector('.sc-list > [data-w]', timeout=8000); settle(pn, 400)
        no_overflow(pn, 'plan 390')
        shot(pn, 'scenes_plan_390')
        # éditeur de scène au téléphone
        pn.click('.sc-list > [data-w]:nth-child(2) [data-a="sc-edit"]')
        pn.wait_for_selector('dialog[open] #sc-f-title', timeout=5000); settle(pn, 400)
        no_overflow(pn, 'éditeur 390')
        shot(pn, 'scenes_editeur_390')
        pn.click('dialog[open] [data-close]'); settle(pn, 300)
        # indices à placer : « Placer… » dans une scène du plan ouvert
        go(pn, f'#/c/{cid}/scenes/clues')
        pn.wait_for_selector('.view-scenes .sc-clues', timeout=8000); settle(pn, 300)
        pn.click('.sc-clue [data-a="sc-place"]')
        pn.wait_for_selector('dialog[open] .sc-placef', timeout=5000); settle(pn, 300)
        boxes = pn.locator('dialog[open] [name="pl"]')
        assert boxes.count() >= 2
        for i in range(boxes.count()):
            if not boxes.nth(i).is_checked():
                boxes.nth(i).check(); break
        no_overflow(pn, 'placer 390')
        shot(pn, 'scenes_placer_390')
        pn.click('dialog[open] [data-ok]'); settle(pn, 800)
        no_overflow(pn, 'indices 390')
        assert not low_contrast(pn, '.view-scenes'), low_contrast(pn, '.view-scenes')
        shot(pn, 'scenes_indices_390')
        api(pn, 'POST', f"{B}/sessions/{live['body']['id']}/end", {})
        clean(pn)
        assert_clean(pn, 'noah téléphone')
    finally:
        cn.close()

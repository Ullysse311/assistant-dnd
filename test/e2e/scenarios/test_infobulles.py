# -*- coding: utf-8 -*-
"""Info-bulles de règles contre le VRAI serveur (run.py --real) : noah (MJ, anglais, PC, souris) écrit une fiche avec
« [[Fireball]] », « [[Prone]] », « [[Ogre]] », « [[srd:objet:bag-of-holding|the bag]] » et un nom inconnu ; au survol,
un aperçu (genre, caractéristiques, début du texte) s'affiche et Échap le ferme ; un clic ouvre la fiche des Règles ; le
trésor selon le FP et les rencontres portent aussi l'aperçu. Rémy (joueur, français, téléphone tactile) touche
« [[Boule de feu]] » : la fiche complète s'ouvre dans une feuille, « Ouvrir dans les Règles » y mène ; un monstre garde
ses statistiques cachées quand le MJ les cache. Aucun débordement ; console propre ; captures « infobulles_* »."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, CFG, _block_fonts

POP = '#srd-peek'
TOP = 'dialog.sheet[open]:not(.out)'


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def touch_page(b, w=390, h=844, lang='fr'):
    """Comme new_page, mais un téléphone tactile (pas de survol, pointeur grossier)."""
    ctx = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1, locale='fr-FR' if lang == 'fr' else 'en-GB', reduced_motion='reduce',
                        has_touch=True, is_mobile=True, bypass_csp=True)
    ctx.route(re.compile(r'https://fonts\.(googleapis|gstatic)\.com/.*'), _block_fonts)
    page = ctx.new_page()
    page.errors = []
    page.on('console', lambda m: page.errors.append(m.text) if m.type == 'error' and 'favicon' not in m.text else None)
    page.on('pageerror', lambda e: page.errors.append('PAGEERROR ' + str(e)))
    page.goto(f"{CFG['real']}/?e2e=1#/login")
    page.wait_for_selector('body.ready', timeout=15000)
    return ctx, page


def peek_visible(p):
    return p.evaluate(f"() => {{ const e = document.querySelector('{POP}'); return !!e && !e.hidden && e.getBoundingClientRect().height > 0; }}")


def hover_peek(p, sel):
    p.mouse.move(5, 5); settle(p, 300)
    p.hover(sel)
    p.wait_for_function(f"() => {{ const e = document.querySelector('{POP}'); return e && !e.hidden && !e.querySelector('.skel'); }}", timeout=6000)
    settle(p, 150)
    return p.locator(POP).text_content()


@test('info-bulles : au PC, « [[Nom]] » mène à la règle, l’aperçu s’affiche au survol et Échap le ferme', real=True)
def t_peek_pc(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    eid = loot_id = None
    try:
        body = 'The wizard casts [[Fireball]]; the ogre falls [[Prone]]. Beware the [[Ogre]], check [[srd:objet:bag-of-holding|the bag]] and [[Nowhere Land]].'
        r = api(pn, 'POST', f'/api/campaigns/{cid}/entries', {'type': 'npc', 'title': 'Peek tester', 'visibility': 'private', 'body': body})
        assert r['status'] == 201, r
        eid = r['body']['id']
        go(pn, f'#/c/{cid}/wiki/{eid}')
        pn.wait_for_selector('a.elink.srd[data-srd="sort:fireball"]', timeout=10000); settle(pn, 300)
        assert pn.locator('a.elink.srd[data-srd="etat:g-prone-condition"]').count() == 1
        assert pn.locator('a.elink.srd[data-srd="monstre:ogre"]').count() == 1
        assert pn.locator('a.elink.srd[data-srd="objet:bag-of-holding"]').inner_text() == 'the bag'
        assert pn.locator('.elink.missing', has_text='Nowhere Land').count() == 1
        href = pn.get_attribute('a.elink.srd[data-srd="sort:fireball"]', 'href')
        assert href.endswith('/regles/sort/fireball'), href
        # survol : aperçu du sort
        txt = hover_peek(pn, 'a.elink.srd[data-srd="sort:fireball"]')
        assert 'Spell' in txt and 'Fireball' in txt and 'Level 3' in txt, txt
        assert 'Casting Time' in txt and '150 feet' in txt and 'Instantaneous' in txt, txt
        assert 'A bright streak flashes' in txt and 'Click: full entry in Rules.' in txt, txt
        assert pn.get_attribute('a.elink.srd[data-srd="sort:fireball"]', 'aria-describedby') == 'srd-peek'
        no_overflow(pn, 'aperçu')
        shot(pn, 'infobulles_sort_en_1366')
        # la souris s'en va : l'aperçu se ferme
        pn.mouse.move(5, 880); settle(pn, 500)
        assert not peek_visible(pn), 'aperçu fermé'
        # état, puis Échap
        txt = hover_peek(pn, 'a.elink.srd[data-srd="etat:g-prone-condition"]')
        assert 'Condition' in txt and 'Prone' in txt, txt
        pn.keyboard.press('Escape'); settle(pn, 200)
        assert not peek_visible(pn), 'Échap ferme l’aperçu'
        assert pn.locator('.view-wiki, [data-key="wk-entry"], #view').count() >= 1
        # clavier : Tab vers le lien suivant montre son aperçu
        pn.evaluate('document.querySelector(\'a.elink.srd[data-srd="etat:g-prone-condition"]\').focus()')
        pn.keyboard.press('Tab'); settle(pn, 300)
        pn.wait_for_function(f"() => {{ const e = document.querySelector('{POP}'); return e && !e.hidden && !e.querySelector('.skel') && e.textContent.includes('Ogre'); }}", timeout=6000)
        pn.keyboard.press('Escape'); settle(pn, 200)
        assert not peek_visible(pn)
        # monstre (le MJ voit les statistiques)
        txt = hover_peek(pn, 'a.elink.srd[data-srd="monstre:ogre"]')
        assert 'Monster' in txt and 'Ogre' in txt and 'AC' in txt and 'HP' in txt, txt
        pn.mouse.move(5, 880); settle(pn, 500)
        # clic : la fiche des Règles
        pn.click('a.elink.srd[data-srd="sort:fireball"]'); settle(pn, 900)
        pn.wait_for_selector('[data-key="det-sort-fireball"]', timeout=8000)
        assert not peek_visible(pn)
        # trésor selon le FP : les objets magiques portent l'aperçu
        go(pn, f'#/c/{cid}/generateurs'); pn.wait_for_selector('[data-key="tabs"]', timeout=8000); settle(pn, 400)
        pn.click('[data-a="gen-kind"][data-kind="hoard"]'); settle(pn, 500)
        pn.select_option('#hoard-band', '11-16'); settle(pn, 200)
        pn.locator('[data-key="tr-opts"] label:has(input[value="hoard"])').click(); settle(pn, 200)
        for _ in range(8):
            pn.click('[data-a="hoard-roll"]'); settle(pn, 300)
            if pn.locator('[data-key="tr-result"] a.srdref[data-srd^="objet:"]').count():
                break
        txt = hover_peek(pn, '[data-key="tr-result"] a.srdref[data-srd^="objet:"] >> nth=0')
        assert 'Magic item' in txt and '1d10' not in txt, txt
        pn.mouse.move(5, 880); settle(pn, 400)
        # au butin : l'objet garde son lien vers la règle, même après une modification du butin
        pn.click('[data-a="hoard-loot"]'); settle(pn, 1000)
        pn.wait_for_selector('[data-key="tr-open"]', timeout=6000)
        loot = [e for e in api(pn, 'GET', f'/api/campaigns/{cid}/entries?type=loot')['body']['items'] if e['title'].startswith('Treasure, CR 11–16')][0]
        loot_id = loot['id']
        pn.click('[data-key="tr-open"]'); pn.wait_for_selector('.view-butin', timeout=8000); settle(pn, 800)
        assert pn.locator('.view-butin a.srdref[data-srd^="objet:"]').count() >= 1, 'objet du butin relié à sa règle'
        pn.click(f'[data-a="wk-loot-edit"][data-id="{loot_id}"]'); settle(pn, 600)
        pn.locator(f'{TOP} [data-ok]').click(); settle(pn, 1000)
        items = api(pn, 'GET', f'/api/campaigns/{cid}/entries/{loot_id}')['body']['data']['items']
        assert any(i.get('srd', {}).get('kind') == 'objet' for i in items), items
        txt = hover_peek(pn, '.view-butin a.srdref[data-srd^="objet:"] >> nth=0')
        assert 'Magic item' in txt, txt
    finally:
        if eid:
            api(pn, 'DELETE', f'/api/campaigns/{cid}/entries/{eid}')
        if loot_id:
            api(pn, 'DELETE', f'/api/campaigns/{cid}/entries/{loot_id}')
    clean(pn); assert_clean(pn, 'noah')
    cn.close()


@test('info-bulles : au téléphone, un appui ouvre la fiche complète ; statistiques cachées au joueur si le MJ les cache', real=True)
def t_peek_phone(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    before = api(pn, 'GET', f'/api/campaigns/{cid}')['body']['settings'].get('srdStats')
    eid = None
    cr, pr = touch_page(b)
    try:
        assert api(pn, 'PATCH', f'/api/campaigns/{cid}', {'settings': {'srdStats': 'never'}})['status'] == 200
        login(pr, 'remy'); settle(pr, 800)
        r = api(pr, 'POST', f'/api/campaigns/{cid}/entries', {'type': 'npc', 'title': 'Aperçu au téléphone', 'visibility': 'private', 'body': 'Il lance [[Boule de feu]], tombe [[À terre]] devant un [[Ours-hibou]].'})
        assert r['status'] == 201, r
        eid = r['body']['id']
        go(pr, f'#/c/{cid}/wiki/{eid}')
        pr.wait_for_selector('a.elink.srd[data-srd="sort:fireball"]', timeout=10000); settle(pr, 300)
        pr.tap('a.elink.srd[data-srd="sort:fireball"]'); settle(pr, 900)
        pr.wait_for_selector(f'{TOP} [data-key="peek-sort-fireball"]', timeout=8000); settle(pr, 300)
        d = pr.locator(TOP).last
        txt = d.inner_text()
        assert 'Fireball' in txt and 'Boule de feu' in txt, txt
        # 4.0 (srd-francais) : texte officiel français pour un joueur en français
        assert 'Temps d’incantation' in txt and '45 m' in txt and 'Une zébrure éblouissante' in txt and 'A bright streak' not in txt, txt
        assert 'Ouvrir dans les Règles' in txt, txt
        assert not peek_visible(pr), 'pas d’aperçu au survol sur un écran tactile'
        assert '#/c/' in pr.evaluate('location.hash') and '/wiki/' in pr.evaluate('location.hash'), 'l’appui ne quitte pas la fiche'
        no_overflow(pr, 'fiche de règle au téléphone')
        shot(pr, 'infobulles_feuille_fr_390')
        d.locator('[data-key="peek-open"]').tap(); settle(pr, 1000)
        pr.wait_for_selector('[data-key="det-sort-fireball"]', timeout=8000)
        assert pr.locator(TOP).count() == 0, 'feuille fermée'
        # monstre : statistiques cachées par le MJ (réglage « jamais »)
        go(pr, f'#/c/{cid}/wiki/{eid}')
        pr.wait_for_selector('a.elink.srd[data-srd="monstre:owlbear"]', timeout=10000); settle(pr, 300)
        pr.tap('a.elink.srd[data-srd="monstre:owlbear"]'); settle(pr, 900)
        pr.wait_for_selector(f'{TOP} [data-key="peek-monstre-owlbear"]', timeout=8000); settle(pr, 300)
        txt = pr.locator(TOP).last.inner_text()
        assert 'Owlbear' in txt and 'Classe d’armure' not in txt, txt
        assert pr.locator(f'{TOP} .wk-nostats').count() == 1, txt
        pr.locator(TOP).last.locator('.sheet-f [data-close].primary, .sheet-foot [data-close].primary, button.primary[data-close]').last.tap(); settle(pr, 500)
    finally:
        if eid:
            api(pr, 'DELETE', f'/api/campaigns/{cid}/entries/{eid}')
        api(pn, 'PATCH', f'/api/campaigns/{cid}', {'settings': {'srdStats': before or 'revealed'}})
    clean(pr); assert_clean(pr, 'remy')
    clean(pn); assert_clean(pn, 'noah')
    cr.close(); cn.close()

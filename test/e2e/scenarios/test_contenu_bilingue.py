# -*- coding: utf-8 -*-
"""Contenu bilingue (4.2, chantier contenu-bilingue) contre le VRAI serveur (run.py --real). Textes INVENTÉS.
(a) Page traduite : noah (MJ, interface en français, PC) publie une page écrite en anglais, puis lui ajoute sa
traduction française par le bouton « Traduction » ; il la lit en français avec la mention « Traduit de l’anglais » ;
« Modifier » ouvre l’original (anglais) et enregistrer une étiquette ne réécrit ni l’original ni la traduction (piège de
l’édition). julien (joueur, français, téléphone) lit la page, sa carte et le résultat de recherche en français, passe à
l’original et revient. sarah (joueuse, anglais) lit l’original, avec « French translation available ».
Captures « contenu_bilingue_* ». Tout est remis en état à la fin."""
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

S = 'dialog.sheet[open]'
TOP = 'dialog.sheet[open]:not(.out)'
EN_T = 'The Drowned Lantern'
EN_B = 'An old lighthouse swallowed by the tide. Its keeper still lights the lamp at dusk.'
FR_T = 'La Lanterne noyée'
FR_B = 'Un vieux phare englouti par la marée. Son gardien allume encore la lampe au crépuscule.'


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def top(p):
    p.wait_for_selector(TOP, timeout=6000); settle(p, 200)
    return p.locator(TOP).last


def toast(p):
    p.wait_for_selector('.toast', timeout=6000)
    return ' '.join(p.locator('.toast').all_inner_texts())


def h1(p):
    return p.locator('.wk-head h1').inner_text().strip()


def entrer(b, user, lang, w=1366, h=900):
    c, p = new_page(b, w=w, h=h, real=True, lang=lang)
    login(p, user)
    p.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil, .view-campaigns', timeout=10000); settle(p, 400)
    p.evaluate(f"window.__GDG.i18n.setLang('{lang}')"); settle(p, 300)
    return c, p


@test('contenu bilingue · page traduite : le MJ pose la traduction française, le joueur français la lit et passe à l’original, la joueuse anglaise lit l’original', real=True)
def t_page_traduite(b):
    cn, pn = entrer(b, 'noah', 'fr')
    cid = pn.evaluate("location.hash.split('/')[2]")
    E = f'/api/campaigns/{cid}/entries'
    eid = None
    cj = cs = None
    try:
        # 1. MJ : une page écrite en anglais, publiée
        r = api(pn, 'POST', E, {'type': 'place', 'title': EN_T, 'body': EN_B, 'visibility': 'group'})
        assert r['status'] == 201, r
        eid = r['body']['id']
        go(pn, f'#/c/{cid}/wiki/{eid}'); pn.wait_for_selector('.wk-head h1', timeout=8000); settle(pn, 500)
        assert h1(pn) == EN_T
        assert pn.locator('[data-key="cb-mention"]').count() == 0, 'pas de mention sans traduction'
        # 2. « Traduction » : langue français, titre et texte ; l'original n'est pas envoyé
        pn.click('[data-a="wk-trad"]')
        d = top(pn)
        assert 'Traduction (English / français)' in d.inner_text()
        assert d.locator('input[name="lang"][value="fr"]').is_checked(), 'langue proposée : l’autre langue que l’original'
        d.locator('#f-title').fill(FR_T)
        d.locator('#f-body').fill(FR_B)
        shot(pn, 'contenu_bilingue_feuille_pc')
        d.locator('[data-ok]').click()
        assert 'Traduction enregistrée' in toast(pn)
        settle(pn, 600)
        pn.wait_for_function(f"document.querySelector('.wk-head h1')?.textContent.includes({FR_T!r})", timeout=6000)
        m = pn.locator('[data-key="cb-mention"]').inner_text()
        assert 'Traduit de l’anglais' in m and 'Voir l’original' in m, m
        assert FR_B in pn.locator('.wk-body').inner_text()
        e = api(pn, 'GET', f'{E}/{eid}')['body']
        assert e['title'] == EN_T and e['body'] == EN_B and e['lang'] == 'en', 'original intact, en anglais'
        assert e['trad']['lang'] == 'fr' and e['trad']['title'] == FR_T
        shot(pn, 'contenu_bilingue_page_mj_pc')
        # 3. piège : « Modifier » ouvre l'original ; enregistrer une étiquette garde original et traduction
        pn.click('[data-a="wk-edit"]'); pn.wait_for_selector('form[data-form="wk-save"]', timeout=6000); settle(pn, 400)
        assert pn.locator('form[data-form="wk-save"] #f-title').input_value() == EN_T, 'le titre modifié est celui de l’original'
        assert pn.locator('#wk-body').input_value() == EN_B, 'le texte modifié est celui de l’original'
        assert 'Tu modifies l’original (English)' in pn.locator('[data-key="cb-orig"]').inner_text()
        pn.locator('form[data-form="wk-save"] #f-f_tags').fill('phare')
        pn.locator('form[data-form="wk-save"] button[type="submit"]').first.click()
        pn.wait_for_selector('form[data-form="wk-save"]', state='detached', timeout=8000); settle(pn, 600)
        e = api(pn, 'GET', f'{E}/{eid}')['body']
        assert e['title'] == EN_T and e['body'] == EN_B, f"original réécrit : {e['title']!r}"
        assert e['data'].get('tags') == ['phare'], e['data']
        assert e['trad']['title'] == FR_T and e['trad']['body'] == FR_B and e['trad']['stale'] is False
        clean(pn); assert_clean(pn, 'MJ')

        # 4. joueur français (téléphone) : traduction, puis l'original, puis retour
        cj, pj = entrer(b, 'julien', 'fr', w=390, h=844)
        go(pj, f'#/c/{cid}/wiki/{eid}'); pj.wait_for_selector('.wk-head h1', timeout=8000); settle(pj, 500)
        assert h1(pj) == FR_T
        assert FR_B in pj.locator('.wk-body').inner_text()
        no_overflow(pj, 'page traduite (390)')
        shot(pj, 'contenu_bilingue_page_joueur_390')
        pj.click('[data-a="wk-trad-voir"]'); settle(pj, 300)
        assert h1(pj) == EN_T
        assert pj.locator('.wk-head h1').get_attribute('lang') == 'en', 'texte anglais marqué lang="en"'
        m = pj.locator('[data-key="cb-mention"]').inner_text()
        assert 'Original en anglais' in m and 'Lire la traduction' in m, m
        assert EN_B in pj.locator('.wk-body').inner_text()
        pj.click('[data-a="wk-trad-voir"]'); settle(pj, 300)
        assert h1(pj) == FR_T
        # carte de la liste et recherche : titre traduit
        go(pj, f'#/c/{cid}/wiki?type=place'); settle(pj, 900)
        pj.wait_for_selector(f'[data-key="e-{eid}"]', timeout=8000)
        assert FR_T in pj.locator(f'[data-key="e-{eid}"] .wk-card-t').inner_text()
        go(pj, f'#/c/{cid}/recherche'); pj.wait_for_selector('#wk-sq', timeout=8000)
        pj.fill('#wk-sq', 'Lanterne noyée'); settle(pj, 900)
        pj.wait_for_function("(t) => [...document.querySelectorAll('#wk-slist .wk-sr .t')].some((x) => x.innerText.includes(t))", arg=FR_T, timeout=8000)
        clean(pj); assert_clean(pj, 'joueur')

        # 5. joueuse anglaise : l'original, traduction française disponible
        cs, ps = entrer(b, 'sarah', 'en')
        go(ps, f'#/c/{cid}/wiki/{eid}'); ps.wait_for_selector('.wk-head h1', timeout=8000); settle(ps, 500)
        assert h1(ps) == EN_T
        m = ps.locator('[data-key="cb-mention"]').inner_text()
        assert 'Original in English' in m and 'French translation available' in m and 'Read the translation' in m, m
        assert ps.locator('.wk-head h1').get_attribute('lang') is None
        shot(ps, 'contenu_bilingue_page_en_pc')
        clean(ps); assert_clean(ps, 'joueuse anglaise')
    finally:
        if eid:
            api(pn, 'DELETE', f'{E}/{eid}')
            api(pn, 'DELETE', f'{E}/{eid}/purge')
        for c in (cn, cj, cs):
            if c:
                c.close()


@test('contenu bilingue · bouton de langue du menu « … » : interface et contenu changent sans rechargement (téléphone puis PC)', real=True)
def t_bouton_langue(b):
    cj, pj = entrer(b, 'julien', 'fr', w=390, h=844)
    cid = pj.evaluate("location.hash.split('/')[2]")
    E = f'/api/campaigns/{cid}/entries'
    eid = None
    cp = None
    try:
        r = api(pj, 'POST', E, {'type': 'place', 'title': EN_T, 'body': EN_B, 'visibility': 'group', 'trad': {'lang': 'fr', 'title': FR_T, 'body': FR_B}})
        assert r['status'] == 201, r
        eid = r['body']['id']
        for (c, p, w) in ((cj, pj, 390), (None, None, 1366)):
            if p is None:
                cp, p = entrer(b, 'julien', 'fr', w=1366, h=900)
            go(p, f'#/c/{cid}/wiki/{eid}'); p.wait_for_selector('.wk-head h1', timeout=8000); settle(p, 500)
            assert h1(p) == FR_T
            p.evaluate('window.__sansRechargement = 1')
            # menu « … » : groupe de boutons radio, chaque libellé dans sa langue
            p.click('[data-a="menu-open"]')
            d = top(p)
            grp = d.locator('[role="radiogroup"]')
            assert grp.count() == 1 and grp.get_attribute('aria-label') == 'Langue'
            assert d.locator('[role="radiogroup"] span[lang="en"]').inner_text().strip() == 'English'
            assert d.locator('[role="radiogroup"] input[value="fr"]').is_checked()
            no_overflow(p, f'menu ({w})')
            shot(p, f'contenu_bilingue_menu_{w}')
            d.locator('[role="radiogroup"] label:has(span[lang="en"])').click()
            p.wait_for_function("document.documentElement.lang === 'en'", timeout=8000); settle(p, 600)
            p.wait_for_function(f"document.querySelector('.wk-head h1')?.textContent.trim() === {EN_T!r}", timeout=8000)
            m = p.locator('[data-key="cb-mention"]').inner_text()
            assert 'Original in English' in m, m
            assert 'History' in p.locator('[data-a="wk-history"]').inner_text(), 'interface en anglais'
            assert p.evaluate('window.__sansRechargement') == 1, 'pas de rechargement'
            # retour au français, par le même menu
            p.click('[data-a="menu-open"]')
            d = top(p)
            assert d.locator('[role="radiogroup"]').get_attribute('aria-label') == 'Language'
            d.locator('[role="radiogroup"] label:has(span[lang="fr"])').click()
            p.wait_for_function("document.documentElement.lang === 'fr'", timeout=8000); settle(p, 600)
            p.wait_for_function(f"document.querySelector('.wk-head h1')?.textContent.trim() === {FR_T!r}", timeout=8000)
            assert p.evaluate('window.__sansRechargement') == 1
            me = api(p, 'GET', '/api/me')['body']
            assert (me.get('user') or me).get('lang') == 'fr', me
            clean(p); assert_clean(p, f'bouton de langue ({w})')
    finally:
        if eid:
            api(pj, 'DELETE', f'{E}/{eid}')
        for c in (cj, cp):
            if c:
                c.close()


DON_EN = 'You keep a lantern lit through the longest night. Allies within its light gain advantage on saves against fear.'
DON_FR = 'Vous gardez une lanterne allumée pendant la plus longue nuit. Vos alliés dans sa lumière ont l’avantage aux sauvegardes contre la peur.'


@test('contenu bilingue · contenu maison traduit : le MJ traduit un don dans l’éditeur, chacun le lit dans sa langue (Règles), le bouton de langue bascule le texte', real=True)
def t_maison_traduite(b):
    cn, pn = entrer(b, 'noah', 'fr')
    cid = pn.evaluate("location.hash.split('/')[2]")
    H = f'/api/campaigns/{cid}/homebrew'
    hid = ref = None
    cj = cs = None
    try:
        # 1. MJ : nouveau don maison, écrit en anglais, traduit en français dans le même formulaire
        go(pn, f'#/c/{cid}/settings/campagne'); pn.wait_for_selector('[data-key="hb-actions"]', timeout=8000); settle(pn, 500)
        pn.locator('[data-key="hb-actions"]').scroll_into_view_if_needed()
        pn.click('[data-a="hb-new"]')
        d = top(pn)
        d.locator('#f-kind').select_option('don')
        d.locator('[data-ok]').click(); settle(pn, 400)
        d = top(pn)
        d.locator('#f-n').fill('Lantern Keeper')
        d.locator('#f-d').fill(DON_EN)
        d.locator('#f-tl').select_option('fr')
        d.locator('#f-tn').fill('Gardien des lanternes')
        d.locator('#f-td').fill(DON_FR)
        shot(pn, 'contenu_bilingue_maison_editeur_pc')
        d.locator('[data-ok]').click()
        toast(pn); settle(pn, 500)
        it = next(x for x in api(pn, 'GET', H)['body']['items'] if x['data']['n'] == 'Lantern Keeper')
        hid, ref = it['id'], it['ref']
        assert it['data']['vf'] == {'n': 'Gardien des lanternes', 'd': DON_FR}, it['data']
        assert it['data']['fr'] == 'Gardien des lanternes', 'nom français complété'
        # l'éditeur rouvre la traduction (aller-retour sans perte)
        pn.click(f'[data-a="hb-edit"][data-id="{hid}"]')
        d = top(pn)
        assert d.locator('#f-tl').input_value() == 'fr' and d.locator('#f-td').input_value() == DON_FR
        d.locator('[data-ok]').click(); toast(pn); settle(pn, 400)
        it2 = api(pn, 'GET', f'{H}/{hid}')['body']
        assert it2['data']['vf']['d'] == DON_FR and it2['data']['d'] == DON_EN, 'traduction et original gardés'
        clean(pn); assert_clean(pn, 'MJ')

        # 2. joueur français (téléphone) : Règles → le don en français ; bouton de langue → anglais, sans rechargement
        cj, pj = entrer(b, 'julien', 'fr', w=390, h=844)
        go(pj, f'#/c/{cid}/regles/don/{ref}'); settle(pj, 1200)
        pj.wait_for_function("(t) => document.getElementById('view')?.innerText.includes(t)", arg=DON_FR[:40], timeout=8000)
        view = pj.locator('#view').inner_text()
        assert DON_EN[:40] not in view, 'le texte anglais ne s’affiche pas pour un lecteur français'
        assert pj.locator('.prose[lang="fr"]').count() >= 1
        no_overflow(pj, 'don maison traduit (390)')
        shot(pj, 'contenu_bilingue_maison_fr_390')
        pj.evaluate('window.__sansRechargement = 1')
        pj.click('[data-a="menu-open"]')
        top(pj).locator('[role="radiogroup"] label:has(span[lang="en"])').click()
        pj.wait_for_function("(t) => document.getElementById('view')?.innerText.includes(t)", arg=DON_EN[:40], timeout=8000)
        assert pj.evaluate('window.__sansRechargement') == 1
        pj.click('[data-a="menu-open"]')
        top(pj).locator('[role="radiogroup"] label:has(span[lang="fr"])').click()
        pj.wait_for_function("(t) => document.getElementById('view')?.innerText.includes(t)", arg=DON_FR[:40], timeout=8000)
        clean(pj); assert_clean(pj, 'joueur')

        # 3. joueuse anglaise : l'original anglais
        cs, ps = entrer(b, 'sarah', 'en')
        go(ps, f'#/c/{cid}/regles/don/{ref}'); settle(ps, 1200)
        ps.wait_for_function("(t) => document.getElementById('view')?.innerText.includes(t)", arg=DON_EN[:40], timeout=8000)
        assert DON_FR[:40] not in ps.locator('#view').inner_text()
        shot(ps, 'contenu_bilingue_maison_en_pc')
        clean(ps); assert_clean(ps, 'joueuse anglaise')
    finally:
        if hid:
            api(pn, 'DELETE', f'{H}/{hid}')
        for c in (cn, cj, cs):
            if c:
                c.close()

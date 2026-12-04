# -*- coding: utf-8 -*-
"""Chantier Q1 : corrections du test joueur au téléphone (qa2-joueur.md, constats mineurs), contre le VRAI serveur
(run.py --real) à 390 px. Chaque test remet le joueur dans son état d'avant (fiches, préférences, entrées créées)."""
import os
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, CFG


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e and 'status of 409' not in e]


def cid(p):
    return p.evaluate("location.hash.split('/')[2]")


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, path, body]) => { const r = await fetch(path, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: body ? JSON.stringify(body) : undefined });
      let j = null; try { j = await r.json(); } catch (e) { /* vide */ } return { status: r.status, body: j }; }""", [method, path, body])


def my_char(p, prefix):
    return next(c for c in api(p, 'GET', f'/api/campaigns/{cid(p)}/characters?owner=me')['body']['items'] if c['name'].startswith(prefix) and c['status'] == 'active')


def put_sheet(p, c, char_id, sheet):
    api(p, 'PUT', f'/api/campaigns/{c}/characters/{char_id}/sheet', {'sheet': sheet, 'label': 'restauration après test'})


def sopen(p, sel='dialog.sheet[open]'):
    p.wait_for_selector(sel, timeout=6000)
    settle(p, 250)


def toasts(p):
    return p.evaluate("Array.from(document.querySelectorAll('#toasts .toast-t')).map((e) => e.textContent).join(' | ')")


def start(b, user, w=390, h=844):
    ctx, p = new_page(b, w=w, h=h, real=True)
    login(p, user)
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    return ctx, p


@test('q1 : fiche du moine — DD de prise et des aptitudes, unités au choix (pieds), détail des calculs signé, PV max décomposés', real=True)
def t_q1_fiche(b):
    ctx, p = start(b, 'remy')
    c = cid(p)
    mb = my_char(p, 'Mass')
    try:
        go(p, f'#/c/{c}/fiche/{mb["id"]}'); p.wait_for_selector('.view-fiche', timeout=8000); settle(p, 600)
        atk = p.inner_text('[data-key="atks"]')
        assert re.search(r'Grapple \(Empoigner\) / Shove \(Pousser\) : DD \d+', atk), atk  # J-09
        assert 'DD des aptitudes' in p.inner_text('[data-key="res"]'), p.inner_text('[data-key="res"]')
        assert re.search(r'\d\s?m\b', p.inner_text('[data-a="g1-explain"][data-k="speed"]')), 'mètres en français par défaut'
        # J-08 : réglage « Distances : Pieds »
        p.evaluate("(p) => window.__GDG.prefs.setUserPrefs(p)", {'units': 'ft'}); settle(p, 400)
        assert re.search(r'\d+\s?ft', p.inner_text('[data-a="g1-explain"][data-k="speed"]')), p.inner_text('[data-a="g1-explain"][data-k="speed"]')
        assert 'ft' in p.inner_text('[data-key="res"]'), 'Unarmored Movement en pieds'
        # J-26 / J-14 : détail des calculs
        p.click('[data-a="g1-explain"][data-k="init"]'); sopen(p, 'dialog.sheet[open] .g1-ex')
        line = p.inner_text('dialog.sheet[open] #g1-ex-save-dex .g1-ex-line')
        assert line.startswith('+'), f'sauvegarde signée : {line}'
        hp = p.inner_text('dialog.sheet[open] #g1-ex-hpMax .g1-ex-line')
        # PV saisis à la création de la démo (31) : « valeur saisie », jamais « 31 (Points de vie) = 31 »
        assert ('Niveau 1' in hp and 'Constitution' in hp) or 'Valeur saisie' in hp, hp
        assert re.search(r'\d+\s?ft', p.inner_text('dialog.sheet[open] #g1-ex-speed')), 'détail de la vitesse en pieds'
        shot(p, 'q1_detail_390')
        p.keyboard.press('Escape'); settle(p, 300)
        no_overflow(p, 'fiche moine')
        clean(p); assert_clean(p, 'fiche moine')
    finally:
        p.evaluate("(p) => window.__GDG.prefs.setUserPrefs(p)", {'units': 'auto'}); settle(p, 300)
    ctx.close()


@test('q1 : barre de commande et Déviation d’assaut ; mort instantanée confirmée ; mort : annuler, retour à la vie', real=True)
def t_q1_mort(b):
    ctx, p = start(b, 'remy')
    c = cid(p)
    mb = my_char(p, 'Mass')
    sheet0 = mb['sheet']
    try:
        go(p, f'#/c/{c}/fiche/{mb["id"]}'); p.wait_for_selector('.view-fiche', timeout=8000); settle(p, 600)
        hp0 = mb['sheet']['hp']['current']
        # J-32 : la réaction cochée vaut pour la barre de commande, puis se décoche
        p.click('[data-a="g1-react"][data-k="deflect"]'); settle(p, 200)
        p.fill('#esp-cmd-fiche', '-12 tranchant'); settle(p, 400)
        assert 'Déviation' in p.inner_text('#esp-cmd-p-fiche'), p.inner_text('#esp-cmd-p-fiche')
        p.press('#esp-cmd-fiche', 'Enter'); settle(p, 1500)
        assert 'Déviation d’assaut' in toasts(p), toasts(p)
        assert p.get_attribute('[data-a="g1-react"][data-k="deflect"]', 'aria-pressed') == 'false'
        # J-31 : dégâts massifs → confirmation ; Annuler ne change rien
        p.fill('#esp-cmd-fiche', '-200'); p.press('#esp-cmd-fiche', 'Enter'); sopen(p)
        assert 'Mort instantanée' in p.inner_text('dialog.sheet[open]')
        shot(p, 'q1_mort_confirmer_390')
        p.click('dialog.sheet[open] [data-close], dialog.sheet[open] .btn.ghost'); settle(p, 800)
        assert my_char(p, 'Mass')['sheet']['deathSaves']['failure'] < 3, 'rien appliqué sans confirmation'
        p.fill('#esp-cmd-fiche', '-200'); p.press('#esp-cmd-fiche', 'Enter'); sopen(p)
        p.click('dialog.sheet[open] .btn:has-text("Appliquer quand même")'); settle(p, 1500)
        p.wait_for_selector('#q1-dead')
        assert p.locator('.esp-hpform').count() == 0, 'plus de pavé de PV inutile'
        assert p.locator('#top .q1-hud-dead, .hud .q1-hud-dead').count() >= 1, 'puce « Mort » avec le crâne'
        shot(p, 'q1_mort_390')
        # annuler côté serveur (marche après un rechargement)
        p.reload(); p.wait_for_selector('#q1-dead', timeout=10000); settle(p, 500)
        p.click('[data-a="q1-dead-undo"]'); sopen(p)
        assert '−200' in p.inner_text('dialog.sheet[open]'), p.inner_text('dialog.sheet[open]')
        p.click('dialog.sheet[open] .btn:has-text("Annuler la dernière modification")'); settle(p, 1500)
        assert p.locator('#q1-dead').count() == 0
        # mort à nouveau, puis retour à la vie
        p.fill('#esp-cmd-fiche', '-200'); p.press('#esp-cmd-fiche', 'Enter'); sopen(p)
        p.click('dialog.sheet[open] .btn:has-text("Appliquer quand même")'); settle(p, 1500)
        p.click('[data-a="q1-revive"]'); sopen(p)
        p.fill('dialog.sheet[open] #f-hp', '4'); p.fill('dialog.sheet[open] #f-reason', 'Revivify')
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 1500)
        assert my_char(p, 'Mass')['sheet']['hp']['current'] == 4
        assert p.locator('#q1-dead').count() == 0 and p.locator('.esp-hpform').count() == 1
        assert hp0 > 0
        clean(p); assert_clean(p, 'mort')
    finally:
        put_sheet(p, c, mb['id'], sheet0)
    ctx.close()


@test('q1 : armure de l’ancienne fiche reliée au sac (CA inchangée), notes du sac, botte d’arme', real=True)
def t_q1_armure(b):
    ctx, p = start(b, 'julien')
    c = cid(p)
    tobin = my_char(p, 'Tobin')
    sheet0 = tobin['sheet']
    try:
        go(p, f'#/c/{c}/fiche/{tobin["id"]}'); p.wait_for_selector('.view-fiche', timeout=8000); settle(p, 600)
        ac0 = p.inner_text('.g1-acpill')
        eq = p.inner_text('[data-key="g1-equip"]')
        assert 'ancienne fiche' in eq and '1.x' not in eq and '« Combat »' not in eq, eq
        p.click('[data-a="q1-armor-link"]'); settle(p, 1500)
        assert p.inner_text('.g1-acpill') == ac0, 'même CA'
        sh = my_char(p, 'Tobin')['sheet']
        assert sh.get('armor') in (None, {}), sh.get('armor')
        it = next(x for x in sh['inventory'] if x.get('armor') and x.get('equipped'))
        assert it['armor']['type'] == 'light'
        # sac : note en italique « Note : », attaque calculée par la fiche
        go(p, f'#/c/{c}/sac/{tobin["id"]}'); p.wait_for_selector('.view-sac', timeout=8000); settle(p, 600)
        row = p.locator('.esp-item', has_text='Shortbow')
        assert row.locator('.q1-note').count() == 1 and 'Note :' in row.inner_text(), row.inner_text()
        assert 'Attaque (fiche)' in row.inner_text() and 'Piercing (Perforant)' in row.inner_text(), row.inner_text()
        shot(p, 'q1_sac_390', full_page=True)
        no_overflow(p, 'sac')
        clean(p); assert_clean(p, 'armure')
    finally:
        put_sheet(p, c, tobin['id'], sheet0)
    ctx.close()


@test('q1 : butin — « Prendre » note la prise, un autre ne reprend pas ce qui est pris, « Annuler » rend', real=True)
def t_q1_butin(b):
    ctx, p = start(b, 'julien')
    ctx2, r = start(b, 'remy')
    c = cid(p)
    tobin = my_char(p, 'Tobin')
    sheet0 = tobin['sheet']
    loot = None
    try:
        loot = api(p, 'POST', f'/api/campaigns/{c}/entries', {'type': 'loot', 'title': 'Coffre du test Q1', 'visibility': 'group', 'data': {'items': [{'id': 'q1', 'name': 'Rubis du test', 'qty': 2, 'value': 50}], 'participants': []}})['body']
        go(p, f'#/c/{c}/sac/{tobin["id"]}'); p.wait_for_selector('.view-sac', timeout=8000); settle(p, 500)
        p.click('[data-a="g1-take-pick"]'); sopen(p, 'dialog.sheet[open] .g1-takelist')
        p.click(f'dialog.sheet[open] [data-a="item-take"][data-loot="{loot["id"]}"]'); p.wait_for_selector('dialog.sheet[open] input[name="qty"]', timeout=6000)
        assert p.get_attribute('dialog.sheet[open] input[name="qty"]', 'max') == '2'
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 1800)
        li = p.locator(f'dialog.sheet[open] [data-key="cl-{loot["id"]}-0"]')
        assert 'Pris par Tobin' in li.inner_text() and li.locator('[data-a="item-take"]').count() == 0, li.inner_text()
        shot(p, 'q1_butin_pris_390')
        # Rémy voit « Pris » et ne peut pas le reprendre (le serveur refuse aussi)
        go(r, f'#/c/{c}/butin'); r.wait_for_selector('.wk-loot', timeout=8000); settle(r, 600)
        card = r.locator('.wk-loot', has_text='Coffre du test Q1')
        assert 'Pris' in card.inner_text() and card.locator('[data-a="item-take"]').count() == 0, card.inner_text()
        mass = my_char(r, 'Mass')
        res = api(r, 'POST', f'/api/campaigns/{c}/loot/{loot["id"]}/take', {'i': 0, 'qty': 1, 'characterId': mass['id']})
        assert res['status'] == 409, res
        # « Annuler » (bouton de l'en-tête) : l'objet quitte le sac et revient au butin
        p.keyboard.press('Escape'); settle(p, 300)
        p.click('#top [data-a="undo"]'); settle(p, 1800)
        l2 = api(p, 'GET', f'/api/campaigns/{c}/entries/{loot["id"]}')['body']
        assert not l2['data']['items'][0].get('taken'), l2['data']['items'][0]
        assert not any(x.get('name') == 'Rubis du test' for x in my_char(p, 'Tobin')['sheet']['inventory'])
        clean(p); assert_clean(p, 'butin'); clean(r); assert_clean(r, 'butin rémy')
    finally:
        put_sheet(p, c, tobin['id'], sheet0)
        if loot:
            api(p, 'DELETE', f'/api/campaigns/{c}/entries/{loot["id"]}')
    ctx.close(); ctx2.close()


@test('q1 : registres — réserve proposée à la création, repas sur place hors réserve, textes du modèle', real=True)
def t_q1_registres(b):
    ctx, p = start(b, 'remy')
    c = cid(p)
    mb = my_char(p, 'Mass')
    sheet0 = mb['sheet']
    created = []
    try:
        api(p, 'POST', f'/api/campaigns/{c}/characters/{mb["id"]}/actions', {'action': 'setResource', 'args': {'id': 'pain', 'name': 'Pain', 'nameEn': 'Bread', 'max': 6, 'value': 3, 'kind': 'stock'}})
        go(p, f'#/c/{c}/collections'); p.wait_for_selector('.view-collections', timeout=8000); settle(p, 500)
        p.click('.view-collections header [data-a="col-new"]'); sopen(p)
        p.click('dialog.sheet[open] [data-tpl="boulangeries"]'); sopen(p, 'dialog.sheet[open] #f-stock')
        val = p.input_value('dialog.sheet[open] #f-stock')
        assert val.endswith('|pain'), f'réserve « Pain » présélectionnée : {val}'
        opts = p.eval_on_selector('dialog.sheet[open] #f-stock', 'el => Array.from(el.options).map((o) => o.textContent)')
        assert not any('Credo' in o or 'Acharnement' in o for o in opts), opts
        p.fill('dialog.sheet[open] #f-title', 'Boulangeries Q1')
        p.click('dialog.sheet[open] [data-ok]'); p.wait_for_selector('#col-in', timeout=8000); settle(p, 800)
        col = re.search(r'collections/([A-Za-z0-9_-]+)', p.evaluate('location.hash')).group(1)
        ent = api(p, 'GET', f'/api/campaigns/{c}/entries/{col}')['body']
        created += [col] + (ent['data'].get('related') or [])
        assert ent['data']['stock']['resource'] == 'pain', ent['data']
        assert 'Aucune visite' in p.inner_text('#view'), 'texte vide du modèle'
        p.fill('#col-in', 'Chez Bertha')
        p.click('[data-a="col-add-full"]'); sopen(p)
        assert 'Nouvelle visite' in p.inner_text('dialog.sheet[open] h2'), p.inner_text('dialog.sheet[open] h2')
        box = p.locator('dialog.sheet[open] input[name="f__stock"]')
        assert box.is_checked()
        p.click('dialog.sheet[open] label:has(input[name="f_obtenu"][value="repas"])'); settle(p, 200)
        assert not box.is_checked(), 'repas sur place : pas dans la réserve'
        p.fill('dialog.sheet[open] #f-f_nb', '2')
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 1500)
        assert my_char(p, 'Mass')['sheet']['resources']['pain']['value'] == 3, 'la réserve ne bouge pas'
        clean(p); assert_clean(p, 'registres')
    finally:
        for e in created:
            api(p, 'DELETE', f'/api/campaigns/{c}/entries/{e}')
        put_sheet(p, c, mb['id'], sheet0)
    ctx.close()


@test('q1 : import d’un homonyme signalé (Mass Baf’ déjà là), sans rien importer', real=True)
def t_q1_import(b):
    ctx, p = start(b, 'remy')
    c = cid(p)
    go(p, f'#/c/{c}/settings'); p.wait_for_selector('.view-settings', timeout=8000); settle(p, 400)
    link = p.locator('main').get_by_role('link', name='Données')
    (link.first if link.count() else p.locator('main').get_by_text('Données').first).click(); settle(p, 800)
    # la sauvegarde nomme « Mass Baf' » (apostrophe droite) : même nom que « Mass Baf’ » de la démo
    fx = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'fixtures', 'massbafhq-backup.json')
    p.set_input_files('input[data-a="ou-imp-file"]', fx); p.wait_for_selector('[data-key="imp-prev"]', timeout=8000); settle(p, 600)
    prev = p.inner_text('[data-key="imp-prev"]')
    assert 'Tu as déjà un personnage nommé « Mass Baf’ »' in prev, prev
    assert p.locator('#ou-imp-retire').count() == 1
    shot(p, 'q1_import_homonyme_390')
    p.click('[data-a="ou-imp-reset"]'); settle(p, 300)
    clean(p); assert_clean(p, 'import')
    ctx.close()


@test('q1 : au téléphone — lancement direct dans la campagne, pas de cadre de focus après « Entrée » du clavier virtuel, pavé « Damage » entier en anglais', real=True)
def t_q1_tactile(b):
    base = CFG['real']
    cx = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, locale='fr-FR', bypass_csp=True)
    p = cx.new_page()
    p.errors = []
    p.on('pageerror', lambda e: p.errors.append('PAGEERROR ' + str(e)))
    p.goto(f'{base}/?e2e=1#/login'); p.wait_for_selector('form[data-form="login"]', timeout=15000)
    p.tap('#f-username'); p.fill('#f-username', 'julien')
    p.tap('#f-password'); p.fill('#f-password', 'grimoire-demo')
    p.press('#f-password', 'Enter')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000); settle(p, 600)
    # J-35 : Entrée du clavier virtuel après un toucher : pas de mode clavier, pas de cadre sur le titre focalisé
    assert p.evaluate("document.documentElement.dataset.input") == 'pointer'
    # J-18 : #/ (adresse de l'appli installée) mène droit à la campagne unique
    p.evaluate("location.hash = '#/'"); settle(p, 800)
    assert p.evaluate("location.hash").startswith('#/c/'), p.evaluate("location.hash")
    # J-38 : anglais, pavé de PV de la fiche : « Damage » sur une ligne
    p.evaluate("() => fetch('/api/me', { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: JSON.stringify({ lang: 'en' }) })")
    try:
        p.reload(); p.wait_for_selector('body.ready', timeout=15000); settle(p, 500)
        c = cid(p)
        p.evaluate(f"location.hash = '#/c/{c}/fiche'"); p.wait_for_selector('.esp-hpform', timeout=8000); settle(p, 500)
        h = p.evaluate("(() => { const s = document.querySelector('.esp-hpform .esp-dmg span'); return [s.getClientRects().length, s.textContent]; })()")
        assert h[1] == 'Damage' and h[0] == 1, f'« Damage » sur une ligne : {h}'
        no_overflow(p, 'fiche EN 390')
    finally:
        p.evaluate("() => fetch('/api/me', { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: JSON.stringify({ lang: 'fr' }) })")
        settle(p, 300)
    cx.close()

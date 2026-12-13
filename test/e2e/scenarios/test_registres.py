# -*- coding: utf-8 -*-
"""Chantier E (2.0) contre le VRAI serveur : registres v2 (carnet des boulangeries, dons liés, demi-étoiles, synthèse,
regroupement par adresse, lien avec une réserve), phrases « à dire » calculées depuis la fiche, bestiaire crédité
(statut en liste fermée, fiche SRD liée, réglage du MJ pour les statistiques), extraits propres et visibilité par défaut.
Captures : test/e2e/shots/registres_*.png (390 et 1366 px, FR et EN)."""
import json
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, cocher

GHOST = 'ghost-e2e-registres'


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def cid(p):
    return re.search(r'#/c/([^/?]+)', p.evaluate('location.hash')).group(1)


def view(p, name, extra=''):
    go(p, f'#/c/{cid(p)}/{name}{extra}')
    p.wait_for_selector(f'.view-{name}', timeout=8000)
    settle(p, 600)


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, path, body]) => { const r = await fetch(path, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: body ? JSON.stringify(body) : undefined });
      const t = await r.text(); try { return { status: r.status, body: JSON.parse(t) }; } catch (e) { return { status: r.status, body: t }; } }""", [method, path, body])


def sheet_open(p):
    p.wait_for_selector('dialog.sheet[open]', timeout=5000)
    settle(p, 250)


def toast_text(p):
    return p.evaluate("Array.from(document.querySelectorAll('#toasts .toast-t')).map((e) => e.textContent).join(' | ')")


def my_char(p, name_prefix):
    items = api(p, 'GET', f'/api/campaigns/{cid(p)}/characters?owner=me')['body']['items']
    return [x for x in items if x['name'].startswith(name_prefix)][0]


def cleanup(p, c, created_entries, char=None, sheet=None):
    for eid in created_entries:
        api(p, 'DELETE', f'/api/campaigns/{c}/entries/{eid}')
        api(p, 'DELETE', f'/api/campaigns/{c}/entries/{eid}/purge')
    if char and sheet is not None:
        api(p, 'PUT', f'/api/campaigns/{c}/characters/{char}/sheet', {'sheet': sheet, 'label': 'restauration après test'})


def set_range(p, sel, value):
    p.evaluate("([s, v]) => { const el = document.querySelector(s); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }", [sel, str(value)])


def add_visit(p, adresse, note, nb, prix='', obtenu='', stock=None):
    p.fill('#col-in', adresse)
    p.click('[data-a="col-add-full"]'); sheet_open(p)
    d = 'dialog.sheet[open] '
    assert p.input_value(d + '#f-f_adresse') == adresse
    assert p.input_value(d + '#f-f_date'), 'date du jour proposée'
    set_range(p, d + '#f-f_note', note)
    assert p.locator(d + '.reg-starsout .esp-rating i').count() == 5
    p.fill(d + '#f-f_nb', str(nb))
    if prix:
        p.fill(d + '#f-f_prix', prix)
    if obtenu:
        p.click(d + f'label:has(input[name="f_obtenu"][value="{obtenu}"])')
    if stock is not None:
        box = p.locator(d + 'input[name="f__stock"]')
        assert box.count() == 1, 'case « ajouter à la réserve »'
        if not stock:
            box.uncheck()
    p.click(d + '[data-ok]'); settle(p, 1500)


@test('chantier E · registres (fr) : carnet des boulangeries, dons liés, demi-étoiles, synthèse, par adresse, réserve de pain', real=True)
def t_registres_boulangeries(b):
    for (w, h) in [(390, 844), (1366, 900)]:
        ctx, p = new_page(b, w=w, h=h, real=True)
        login(p, 'remy')
        p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
        c = cid(p)
        mb = my_char(p, 'Mass')
        sheet0 = mb['sheet']
        created = []
        try:
            # réserve « Pain » 3/6 sur la fiche de Mass Baf' (réserve `stock`, comme à l'import ; QA joueur J-10 : seules les
            # réserves sont proposées pour un registre)
            r = api(p, 'POST', f'/api/campaigns/{c}/characters/{mb["id"]}/actions', {'action': 'setResource', 'args': {'name': 'Pain', 'max': 6, 'value': 3, 'kind': 'stock'}})
            assert r['status'] in (200, 201), r
            view(p, 'collections')
            p.click('.view-collections header [data-a="col-new"]'); sheet_open(p)
            assert p.locator('dialog.sheet[open] [data-tpl="baguettes"]').count() == 0, 'ancien modèle plus proposé'
            p.click('dialog.sheet[open] [data-tpl="boulangeries"]'); settle(p, 300)
            sheet_open(p)
            assert p.is_checked('dialog.sheet[open] input[name="companion"]'), 'registre des dons lié proposé'
            p.fill('dialog.sheet[open] #f-title', f'Boulangeries {w}')
            p.click('dialog.sheet[open] [data-ok]'); settle(p, 2000)
            p.wait_for_selector('#col-in')
            col = re.search(r'collections/([A-Za-z0-9_-]+)', p.evaluate('location.hash')).group(1)
            created.append(col)
            ent = api(p, 'GET', f'/api/campaigns/{c}/entries/{col}')['body']
            assert ent['data']['template'] == 'boulangeries' and ent['data']['groupBy'] == 'adresse'
            created.extend(ent['data'].get('related') or [])
            assert len(ent['data']['related']) == 1, ent['data']
            # réglages : réserve liée « Pain » de Mass Baf', +N par visite
            p.click('[data-a="col-settings"]'); sheet_open(p)
            opts = p.eval_on_selector('dialog.sheet[open] #f-stock', 'el => Array.from(el.options).map((o) => [o.value, o.textContent])')
            val = [v for v, t in opts if 'Pain' in t][0]
            p.select_option('dialog.sheet[open] #f-stock', val)
            p.click('dialog.sheet[open] [data-ok]'); settle(p, 1500)
            assert p.locator('.reg-stockpill').count() == 1, 'réserve liée affichée'
            # trois visites, demi-étoiles, montant, réserve
            add_visit(p, 'Temple de Prescott', 5, 3, prix='2 pa', obtenu='offert', stock=True)
            pain = my_char(p, 'Mass')['sheet']['resources']['pain']
            assert pain['max'] - pain['used'] == 6, pain
            add_visit(p, 'Temple de Prescott', 4.5, 1, stock=False)
            add_visit(p, 'Fournil du Pont', 3.5, 2, prix='1,5 po', stock=False)
            assert p.locator('.esp-piece').count() == 3
            assert p.locator('.esp-piece', has_text='Fournil du Pont').locator('.esp-rating i.half').count() == 1, 'demi-étoile'
            tiles = p.inner_text('.reg-tiles')
            assert 'Visites' in tiles and 'Adresses' in tiles and 'Meilleure adresse' in tiles and 'Temple de Prescott' in tiles, tiles
            assert re.search(r'\b6\b', p.inner_text('[data-key="tile-sum"]')), p.inner_text('[data-key="tile-sum"]')
            assert '4,3' in p.inner_text('[data-key="tile-avg"]'), p.inner_text('[data-key="tile-avg"]')
            shot(p, f'registres_boulangeries_{w}', full_page=True)
            no_overflow(p, f'boulangeries {w}')
            # par adresse : moyenne et visites ; fiche de l'adresse ; « Nouvelle visite »
            p.click('.reg-viewseg label:has(input[value="groups"])'); settle(p, 600)
            assert p.locator('.reg-group').count() == 2
            first = p.locator('.reg-group').first.inner_text()
            assert 'Temple de Prescott' in first and '2 visites' in first, first
            p.click('.reg-group:has-text("Temple de Prescott")'); sheet_open(p)
            assert p.locator('dialog.sheet[open] .reg-glist li').count() == 2
            assert 'Nouvelle visite' in p.inner_text('dialog.sheet[open] .sheet-f, dialog.sheet[open]')
            shot(p, f'registres_adresse_{w}')
            p.click('dialog.sheet[open] [data-close]'); settle(p, 400)
            shot(p, f'registres_par_adresse_{w}', full_page=True)
            # recherche : texte, demi-étoiles dans la liste
            p.click('.reg-viewseg label:has(input[value="items"])'); settle(p, 400)
            p.fill('#col-q', 'fournil'); settle(p, 500)
            assert p.locator('.esp-piece').count() == 1
            p.fill('#col-q', ''); settle(p, 400)
            # registre lié : pains donnés (dons), classement « les plus gâtés »
            p.click('.reg-links a.chip'); settle(p, 1500)
            p.wait_for_selector('#col-in')
            p.fill('#col-in', 'L’homme en cage'); p.press('#col-in', 'Enter'); settle(p, 1200)
            assert p.locator('.esp-piece').count() == 1
            assert 'Boulangeries' in p.inner_text('.reg-links'), 'lien retour vers le carnet'
            shot(p, f'registres_dons_{w}', full_page=True)
            clean(p)
            assert_clean(p, f'registres {w}')
        finally:
            cleanup(p, c, created, mb['id'], sheet0)
        ctx.close()


@test('chantier E · registres : champs (options, demi-étoiles, nouveaux types), montant illisible refusé, en anglais', real=True)
def t_registres_champs_en(b):
    ctx, p = new_page(b, w=390, h=844, real=True, lang='en')
    login(p, 'sarah')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    c = cid(p)
    created = []
    try:
        view(p, 'collections')
        p.click('.view-collections header [data-a="col-new"]'); sheet_open(p)
        p.click('dialog.sheet[open] [data-tpl="vide"]'); settle(p, 300); sheet_open(p)
        p.fill('dialog.sheet[open] #f-title', 'Potions brewed')
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 1800)
        col = re.search(r'collections/([A-Za-z0-9_-]+)', p.evaluate('location.hash')).group(1)
        created.append(col)
        # champs : une note en demi-étoiles, un choix en boutons avec ses options, un montant
        p.click('[data-a="col-fields"]'); sheet_open(p)
        for label, typ in [('Taste', 'rating'), ('Colour', 'choice'), ('Cost', 'money')]:
            p.click('dialog.sheet[open] [data-addf]'); settle(p, 200)
            row = p.locator('dialog.sheet[open] .esp-fieldrow').last
            row.locator('[name="label"]').fill(label)
            row.locator('[name="type"]').select_option(typ); settle(p, 300)
            row = p.locator('dialog.sheet[open] .esp-fieldrow').last
            if typ == 'choice':
                row.locator('[name="opts"]').fill('Red, Blue, Green')
            if typ == 'rating':
                row.locator('[name="half"]').check()
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 1500)
        schema = api(p, 'GET', f'/api/campaigns/{c}/entries/{col}')['body']['data']['schema']
        by = {f.get('label'): f for f in schema}
        assert by['Taste']['type'] == 'rating' and by['Taste']['half'] is True, schema
        assert by['Colour']['options'] == ['Red', 'Blue', 'Green'], schema
        # montant illisible refusé, puis accepté
        p.fill('#col-in', 'Healing draught')
        p.click('[data-a="col-add-full"]'); sheet_open(p)
        p.fill('dialog.sheet[open] #f-f_cost', 'lots')
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 400)
        assert 'unreadable amount' in p.inner_text('dialog.sheet[open] .form-err'), p.inner_text('dialog.sheet[open] .form-err')
        p.fill('dialog.sheet[open] #f-f_cost', '2 gp 5 sp')
        p.click('dialog.sheet[open] label:has(input[name="f_colour"][value="Blue"])')
        set_range(p, 'dialog.sheet[open] #f-f_taste', 2.5)
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 1500)
        items = api(p, 'GET', f'/api/campaigns/{c}/entries/{col}')['body']['children']
        it = [x for x in items if x['type'] == 'collection_item'][0]
        assert it['data']['cost'] == 250 and it['data']['taste'] == 2.5 and it['data']['colour'] == 'Blue', it['data']
        card = p.locator('.esp-piece', has_text='Healing draught')
        assert '2 gp 5 sp' in card.inner_text() and 'Blue' in card.inner_text(), card.inner_text()
        shot(p, 'registres_en_390', full_page=True)
        clean(p)
        assert_clean(p, 'registres en')
    finally:
        cleanup(p, c, created)
    ctx.close()


@test('chantier E · phrases à dire : phrases chiffrées de Mass Baf’ (FR) et de Saz (EN), socle commun sans Tobin', real=True)
def t_phrases(b):
    for (user, lang, w) in [('remy', 'fr', 390), ('remy', 'fr', 1366), ('sarah', 'en', 390)]:
        ctx, p = new_page(b, w=w, h=844 if w == 390 else 900, real=True, lang=lang)
        login(p, user)
        p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
        view(p, 'regles', '?tab=lexique'); settle(p, 1200)
        p.wait_for_selector('.reg-mine .reg-phrase')
        mine = p.inner_text('.reg-mine')
        common = p.inner_text('[data-key="lx-phrases"]')
        if user == 'remy':
            assert 'Phrases de Mass Baf' in mine, mine[:200]
            assert 'Flurry of Blows' in mine and 'Focus Point' in mine, mine[:600]
            assert 'Adrenaline Rush' in mine and 'Relentless Endurance' in mine, 'traits d’espèce de l’orc'
            assert 'Mes aptitudes' in p.inner_text('.reg-feats')
            p.click('.reg-lexcats [data-c="reaction"]'); settle(p, 400)
            assert p.locator('.reg-mine .reg-phrase').count() >= 1
            assert 'Deflect Attacks' in p.inner_text('.reg-mine')
        else:
            assert 'Saz' in mine and 'Wild Shape' in mine, mine[:400]
            assert 'Dwarven Resilience' in mine
        for tobin in ['Vex', 'Nick', 'Lefty', 'left boot', 'Mass Baf']:
            assert tobin not in common, f'socle commun : « {tobin} »'
        assert 'Rolling initiative' in common and 'That’s my turn.' in common
        shot(p, f'registres_phrases_{lang}_{w}')
        no_overflow(p, f'phrases {lang} {w}')
        clean(p)
        assert_clean(p, f'phrases {user}')
        ctx.close()


@test('chantier E · bestiaire : statut traduit, crédit d’image, fiche SRD liée, réglage du MJ (jamais / après révélation / toujours)', real=True)
def t_bestiaire(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'remy')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    c = cid(p)
    ctx2, g = new_page(b, w=1366, h=900, real=True, lang='en')
    login(g, 'noah')
    g.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    created = []
    mode0 = api(g, 'GET', f'/api/campaigns/{c}')['body']['settings'].get('srdStats')
    try:
        # une créature publiée par Rémy, liée au Goblin Warrior, statut d'avant (« Rumour ») traduit
        e = api(p, 'POST', f'/api/campaigns/{c}/entries', {'type': 'creature', 'title': 'Gobelin du moulin', 'visibility': 'group', 'body': 'Vu près de [[entry:abcdefghijkl|le moulin]] (session 4).', 'data': {'status': 'Rumour', 'srd': {'kind': 'monstre', 'id': 'goblin-warrior'}}})['body']
        created.append(e['id'])
        view(p, 'wiki', '?type=creature'); settle(p, 900)
        card = p.locator('.wk-card', has_text='Gobelin du moulin')
        assert 'Rumeur' in card.inner_text() and 'entry:' not in card.inner_text() and '(session 4)' in card.inner_text(), card.inner_text()
        go(p, f'#/c/{c}/wiki/{e["id"]}'); settle(p, 1200)
        assert 'Goblin Warrior' in p.inner_text('.wk-srd')
        assert 'FP 1/4 · fée' in p.inner_text('.wk-srd'), p.inner_text('.wk-srd')
        assert p.locator('.wk-srd [data-a="wk-srd-show"]').count() == 0, 'statistiques cachées par défaut (après révélation)'
        # le MJ montre les statistiques depuis la fiche
        g.evaluate(f"location.hash = '#/c/{c}/wiki/{e['id']}'"); settle(g, 1500)
        g.wait_for_selector('.wk-srd [data-a="wk-srd-reveal"]')
        # 4.0.2 : le sous-titre de la fiche liée suit la langue de l'interface (« FP 1/4 · fée » en français)
        assert 'CR 1/4 · fey' in g.inner_text('.wk-srd') and 'FP ' not in g.inner_text('.wk-srd'), g.inner_text('.wk-srd')
        cocher(g, '.wk-srd [data-a="wk-srd-reveal"]'); settle(g, 1200)
        assert api(g, 'GET', f'/api/campaigns/{c}/entries/{e["id"]}')['body']['data']['srdShown'] is True
        go(p, f'#/c/{c}/regles'); go(p, f'#/c/{c}/wiki/{e["id"]}'); settle(p, 1500)
        p.click('.wk-srd [data-a="wk-srd-show"]'); settle(p, 1200)
        p.wait_for_selector('.wk-srd .ou-statblock')
        assert 'Armor Class' in p.inner_text('.wk-srd .ou-statblock')
        shot(p, 'registres_bestiaire_srd_390', full_page=True)
        no_overflow(p, 'bestiaire srd 390')
        # dans les Règles, la même règle : Goblin Warrior visible, Goblin Boss caché
        go(p, f'#/c/{c}/regles/monstre/goblin-warrior'); settle(p, 1200)
        assert p.locator('.ou-statblock').count() == 1
        go(p, f'#/c/{c}/regles/monstre/goblin-boss'); settle(p, 1200)
        assert p.locator('.ou-statblock').count() == 0 and p.locator('.wk-nostats').count() == 1
        # le MJ règle « Jamais » depuis les Règles : plus rien pour les joueurs
        g.evaluate(f"location.hash = '#/c/{c}/regles?srdset=1'"); settle(g, 1500)
        g.click('.reg-srdmode label:has(input[value="never"])'); settle(g, 1200)
        assert api(g, 'GET', f'/api/campaigns/{c}')['body']['settings']['srdStats'] == 'never'
        p.reload(); settle(p, 1500)
        go(p, f'#/c/{c}/regles/monstre/goblin-warrior'); settle(p, 1200)
        assert p.locator('.ou-statblock').count() == 0
        # crédit d'image : source https obligatoire, crédit requis avec une source
        go(p, f'#/c/{c}/wiki/{e["id"]}'); settle(p, 1000)
        api(p, 'PATCH', f'/api/campaigns/{c}/entries/{e["id"]}', {'data': {**api(p, 'GET', f'/api/campaigns/{c}/entries/{e["id"]}')['body']['data'], 'portrait': 'none-e2e'}})
        go(p, f'#/c/{c}/wiki'); go(p, f'#/c/{c}/wiki/{e["id"]}'); settle(p, 1200)
        p.click('[data-a="wk-credit"]'); sheet_open(p)
        p.fill('dialog.sheet[open] #f-source', 'javascript:alert(1)')
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 300)
        assert 'https' in p.inner_text('dialog.sheet[open] .form-err')
        p.fill('dialog.sheet[open] #f-source', 'https://commons.wikimedia.org/wiki/File:Goblin.jpg')
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 300)
        assert p.inner_text('dialog.sheet[open] .form-err').strip(), 'crédit requis'
        p.fill('dialog.sheet[open] #f-credit', 'Arthur Rackham (1909)')
        p.fill('dialog.sheet[open] #f-alt', 'Un gobelin grimaçant')
        p.select_option('dialog.sheet[open] #f-license', 'pd')
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 1500)
        cap = p.inner_text('.wk-cap')
        assert 'Arthur Rackham' in cap and 'Domaine public' in cap and 'commons.wikimedia.org' in cap, cap
        assert 'officiel' not in cap.lower()
        assert p.get_attribute('.wk-head .wk-portrait img', 'alt') == 'Un gobelin grimaçant'
        assert p.get_attribute('.wk-cap a', 'rel') == 'noopener noreferrer nofollow'
        # statut : liste fermée dans l'éditeur
        p.click('[data-a="wk-edit"]'); settle(p, 600)
        opts = p.eval_on_selector('#f-f_status', 'el => Array.from(el.options).map((o) => o.textContent)')
        for st in ['Rencontrée', 'Vaincue', 'En fuite', 'Mystère', 'Rumeur', 'Alliée']:
            assert st in opts, opts
        p.click('[data-a="wk-cancel"]'); settle(p, 400)
        shot(p, 'registres_bestiaire_credit_390', full_page=True)
        no_overflow(p, 'bestiaire crédité 390')
        clean(p); clean(g)
        g.errors[:] = [x for x in g.errors if 'status of 404' not in x]
        p.errors[:] = [x for x in p.errors if 'status of 404' not in x]
        assert_clean(p, 'bestiaire remy'); assert_clean(g, 'bestiaire noah')
    finally:
        cleanup(p, c, created)
        api(g, 'PATCH', f'/api/campaigns/{c}', {'settings': {'srdStats': mode0 or 'revealed'}})
        ctx2.close()
    ctx.close()


@test('chantier E · base commune : visibilité par défaut du compte et « Choisis… » à la création (QA B-12), extraits sans syntaxe (B-05)', real=True)
def t_wiki_visibilite(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'remy')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    c = cid(p)
    me = api(p, 'GET', '/api/me')['body']['user']
    prefs0 = me.get('prefs') or {}
    created = []
    try:
        api(p, 'PATCH', '/api/me', {'prefs': {**prefs0, 'defaultVisibility': 'private', '_at': 0}})
        p.reload(); settle(p, 1500)
        view(p, 'wiki')
        p.click('[data-a="wk-new"]'); sheet_open(p)
        assert p.is_checked('dialog.sheet[open] input[name="visibility"][value="private"]'), 'préférence « Privé » respectée'
        assert p.locator('dialog.sheet[open] input[name="visibility"][value="custom"]').count() == 1, '« Choisis… »'
        assert 'entry:ID' not in p.inner_text('dialog.sheet[open]'), 'aide sans syntaxe interne (B-26)'
        p.fill('dialog.sheet[open] #f-title', f'Secret de {GHOST}')
        p.click('dialog.sheet[open] label:has(input[name="visibility"][value="custom"])')
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 600)
        sheet_open(p)
        p.click('dialog.sheet[open] label:has-text("Julien") input[name="acl"]')
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 1500)
        items = api(p, 'GET', f'/api/campaigns/{c}/entries?owner=me&type=npc&limit=100')['body']['items']
        e = [x for x in items if GHOST in x['title']][0]
        created.append(e['id'])
        assert e['visibility'] == 'custom', e
        # extrait propre côté serveur (lien avec libellé, parenthèses gardées)
        n = api(p, 'POST', f'/api/campaigns/{c}/entries', {'type': 'npc', 'title': f'PNJ {GHOST}', 'visibility': 'private', 'body': f'Travaille pour [[entry:{e["id"]}|le secret]] (session 4). **Fiable** ?'})['body']
        created.append(n['id'])
        lst = api(p, 'GET', f'/api/campaigns/{c}/entries?owner=me&type=npc&limit=100')['body']['items']
        ex = [x for x in lst if x['id'] == n['id']][0]['excerpt']
        assert ex == 'Travaille pour le secret (session 4). Fiable ?', ex
        clean(p)
        assert_clean(p, 'wiki visibilité')
    finally:
        cleanup(p, c, created)
        api(p, 'PATCH', '/api/me', {'prefs': {**prefs0, '_at': 0}})
    ctx.close()

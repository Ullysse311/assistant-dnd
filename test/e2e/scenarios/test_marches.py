# -*- coding: utf-8 -*-
"""Chantier H « MJ et Marches » contre le VRAI serveur (run.py --real) : XP attribuée par le MJ (groupe du soir, B-13 ;
suivi léger, B-18 ; journal ; jalons), bonus du MJ depuis son écran, écran de table (jetons), objet maison structuré et
« Donner » au butin, expédition terminée avec chroniqueur et rapport publié, équité des sorties, réglages de jeu.
noah (MJ) au PC en anglais sans un mot de français ; julien et remy en français au téléphone ; thèmes Registre,
Registre de nuit et un thème de personnage ; aucun débordement ; console propre ; captures « marches_* »."""
import os, shutil, datetime, tempfile
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, SHOTS

ST = {}
TOP = 'dialog.sheet[open]:not(.out)'
OUT = os.path.join(tempfile.gettempdir(), 'ws-h-shots')


def clean(p, expected=()):
    """Erreurs attendues : 401 avant la connexion, et les refus que le scénario provoque exprès (statuts donnés)."""
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e and not any(f'status of {x}' in e for x in expected)]


def snap(p, name, full=False):
    path = shot(p, 'marches_' + name, full_page=full)
    try:
        os.makedirs(OUT, exist_ok=True)
        shutil.copy(path, os.path.join(OUT, os.path.basename(path)))
    except OSError:
        pass


def open_as(b, user, w=1366, h=900, lang='fr'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang)
    login(p, user)
    p.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000)
    settle(p, 400)
    ST['cid'] = p.evaluate("location.hash.split('/')[2]")
    return ctx, p, ST['cid']


def view(p, name, extra=''):
    go(p, f"#/c/{ST['cid']}/{name}{extra}")
    p.wait_for_selector(f'.view-{name}', timeout=8000)
    settle(p, 800)


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def theme(p, t):
    u = p.evaluate('window.__GDG.app.me?.username')
    ST.setdefault('theme0', {}).setdefault(u, p.evaluate('window.__GDG.prefs.userPrefs().theme'))
    p.evaluate('(t) => window.__GDG.prefs.setUserPrefs({ theme: t })', t)
    settle(p, 400)


def done(ctx, p):
    u = p.evaluate('window.__GDG.app.me?.username')
    t0 = ST.get('theme0', {}).get(u)
    if t0 is not None and p.evaluate('window.__GDG.prefs.userPrefs().theme') != t0:
        p.evaluate('(t) => window.__GDG.prefs.setUserPrefs({ theme: t })', t0)
        settle(p, 900)
    ctx.close()


def top(p):
    p.wait_for_selector(TOP, timeout=8000)
    settle(p, 200)
    return p.locator(TOP).last


def confirm_top(p):
    top(p).locator('[data-ok]').click()
    settle(p, 600)


def maybe_publish_confirm(p):
    settle(p, 400)
    if p.locator(f'{TOP} [data-ok]').count() == 1 and p.locator(f'{TOP} .lead').count() == 1:
        confirm_top(p)


FRENCH = ['Personnages', 'Attribuer', 'Choisir', 'Motif', 'Session jouée', 'Écran de table', 'Révoquer', 'Bonus du MJ', 'Prendre', 'Donner', 'Chroniqueur', 'Équité']


def no_french(p, label):
    txt = p.evaluate("() => [document.getElementById('view'), ...document.querySelectorAll('dialog.sheet[open]')].filter(Boolean).map((r) => r.innerText).join(' ')")
    left = [w for w in FRENCH if w in txt]
    assert not left, f'{label} : français restant pour noah : {left}'


def chars_of(p, cid):
    return {c['name']: c for c in api(p, 'GET', f'/api/campaigns/{cid}/characters')['body']['items']}


@test('marches : XP du MJ — groupe du soir (B-13), suivi léger (B-18), attribution, notification, journal, refus pour un joueur', real=True)
def t_xp(b):
    # remy crée un personnage en suivi léger (le plus récent : c'est lui qui représente remy dans le groupe par défaut)
    cr, pr, cid = open_as(b, 'remy', w=390, h=844)
    pip = api(pr, 'POST', f'/api/campaigns/{cid}/characters', {'name': 'Pip', 'sheet': {'name': 'Pip', 'tracking': 'light', 'hp': {'current': 27, 'max': 27, 'temp': 0}, 'ac': 14}, 'shareGm': 'full'})
    assert pip['status'] == 201, pip
    ST['pip'] = pip['body']['id']
    cn, pn, _ = open_as(b, 'noah', lang='en')
    theme(pn, 'registre')
    view(pn, 'ecran-mj')
    pn.wait_for_selector('.mj-p-party .mh-psrc', timeout=8000)
    party = pn.inner_text('.mj-p-party')
    assert 'One character per player' in party, party
    assert 'Pip' in party and 'Mass Baf' not in pn.inner_text('.mj-p-party .mj-party'), 'un personnage par joueur (le plus récent)'
    # (un autre scénario de la suite peut avoir créé un « Pip » : on vise celui de ce scénario par son identifiant)
    card = pn.locator(f'.mj-party > li[data-key="c-{pip["body"]["id"]}"]').inner_text()
    assert 'Perc.\n—' in card or 'Perc. —' in card.replace('\n', ' '), f'B-18 : pas de Perception inventée : {card}'
    no_overflow(pn, 'écran du MJ 1366')
    snap(pn, 'ecran_en_1366_registre', full=True)
    # budget de rencontre : même groupe
    view(pn, 'rencontres')
    assert 'one character per player' in pn.inner_text('[data-key="party"]')
    view(pn, 'ecran-mj')
    # attribution : 300 XP à chacun du groupe du soir
    before = chars_of(pn, cid)
    pn.click('.mj-p-party [data-a="mh-xp-award"]')
    s = top(pn)
    s.locator('#mh-xp-all').fill('300')
    s.locator('#mh-xp-reason').fill('Mill goblins')
    no_french(pn, 'feuille XP')
    snap(pn, 'xp_en_1366_registre')
    s.locator('[data-ok]').click()
    pn.wait_for_selector('.toast', timeout=6000)
    settle(pn, 800)
    after = chars_of(pn, cid)
    tobin = next(n for n in after if n.startswith('Tobin'))
    # une fiche sans XP part du seuil de son niveau (SRD p. 23 ; QA MJ-04) : niveau 4 → 2 700 ; puis +300
    XP_AT = [0, 0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000]
    bs = before[tobin].get('sheet') or {}
    start = max(bs.get('xp') or 0, XP_AT[min(20, max(1, before[tobin].get('level') or bs.get('level') or 1))])
    assert (after[tobin].get('sheet') or {}).get('xp', 0) == start + 300, ('Tobin +300 XP (partage complet avec le MJ)', start, (after[tobin].get('sheet') or {}).get('xp'))
    # julien est prévenu, en français, et sa fiche porte la ligne signée
    cj, pj, _ = open_as(b, 'julien', w=390, h=844)
    n = [x for x in api(pj, 'GET', '/api/notifications')['body']['items'] if x['kind'] == 'xp_award']
    assert n and '+300 XP pour' in n[0]['payload']['title'] and n[0]['payload']['by'] == 'Noah', n[:1]
    sheet = api(pj, 'GET', f"/api/campaigns/{cid}/characters/{after[tobin]['id']}")['body']['sheet']
    assert sheet['xpLog'][-1]['by'] == 'Noah' and sheet['xpLog'][-1]['reason'] == 'Mill goblins'
    # un joueur ne s'attribue pas d'XP « du MJ »
    assert api(pj, 'POST', f'/api/campaigns/{cid}/xp-awards', {'awards': [{'characterId': after[tobin]['id'], 'amount': 5}]})['status'] == 403
    # journal : retrait d'une ligne (Pip)
    pn.click('.mj-p-party [data-a="mh-xp-journal"]')
    s = top(pn)
    pn.wait_for_selector(f'{TOP} .mh-journal [data-rm]', timeout=8000)
    snap(pn, 'journal_en_1366_registre')
    # la ligne de CE Pip (un autre scénario de la suite peut avoir un « Pip » qui a reçu la même XP) : par son identifiant
    line = next(x for x in api(pn, 'GET', f'/api/campaigns/{cid}/xp-awards?limit=60')['body']['items'] if x.get('characterId') == ST['pip'] and not x.get('removedAt'))
    s.locator(f'[data-rm="{line["id"]}"]').click()
    confirm_top(pn)
    settle(pn, 600)
    assert pn.locator(f'{TOP} .mh-jl li.removed').count() == 1
    no_french(pn, 'journal')
    pn.keyboard.press('Escape')
    settle(pn, 300)
    assert (api(pr, 'GET', f"/api/campaigns/{cid}/characters/{ST['pip']}")['body']['sheet'].get('xp') or 0) == 0
    for c, p in ((cn, pn), (cj, pj), (cr, pr)):
        clean(p, ('403',) if p is pj else ())
        assert_clean(p, 'xp')
        done(c, p)


@test('marches : fiche d’un PJ vue par le MJ — bonus du MJ accordé puis retiré, visible du joueur', real=True)
def t_bonus(b):
    cn, pn, cid = open_as(b, 'noah', lang='en')
    theme(pn, 'registre-nuit')
    view(pn, 'ecran-mj')
    pn.locator('.mj-party > li:has-text("Tobin") [data-a="mh-pj-open"]').first.click()
    s = top(pn)
    pn.wait_for_selector(f'{TOP} form.mh-bform', timeout=8000)
    s.locator('select[name="target"]').select_option('speed')
    s.locator('input[name="value"]').fill('10')
    s.locator('input[name="label"]').fill('Shrine blessing')
    s.locator('form.mh-bform [type="submit"]').click()
    pn.wait_for_selector(f'{TOP} .mh-bonuses li', timeout=8000)
    assert 'Shrine blessing' in s.inner_text()
    no_french(pn, 'fiche PJ')
    snap(pn, 'pj_en_1366_registre-nuit')
    tobin = next(c for c in chars_of(pn, cid).values() if c['name'].startswith('Tobin'))
    cj, pj, _ = open_as(b, 'julien', w=390, h=844)
    items = api(pj, 'GET', f"/api/campaigns/{cid}/characters/{tobin['id']}/gm-bonuses")['body']['items']
    assert [x['value'] for x in items if x['label'] == 'Shrine blessing'] == [10]
    s.locator('.mh-bonuses [data-brm]').first.click()
    confirm_top(pn)
    settle(pn, 800)
    assert not [x for x in api(pj, 'GET', f"/api/campaigns/{cid}/characters/{tobin['id']}/gm-bonuses")['body']['items'] if x['label'] == 'Shrine blessing']
    pn.keyboard.press('Escape')
    for c, p in ((cn, pn), (cj, pj)):
        clean(p)
        assert_clean(p, 'bonus')
        done(c, p)


@test('marches : écran de table — lien créé une fois, lisible sans compte, révoqué ; refusé aux joueurs', real=True)
def t_tv(b):
    cn, pn, cid = open_as(b, 'noah', lang='en')
    theme(pn, 'tobin')
    view(pn, 'ecran-mj')
    pn.fill('#mh-tv-label', 'Living room TV')
    pn.click('form[data-form="mh-tv-new"] button[type="submit"]')
    pn.wait_for_selector('.mh-tvnew .mh-tvurl', timeout=8000)
    url = pn.inner_text('.mh-tvurl').strip()
    assert '/#/tv/' in url
    token = url.split('/#/tv/')[1]
    assert pn.evaluate(f"fetch('/api/display/{token}').then((r) => r.status)") == 200
    pn.locator('.mj-p-tv').scroll_into_view_if_needed()
    snap(pn, 'tv_en_1366_tobin')
    no_french(pn, 'écran de table')
    cj, pj, _ = open_as(b, 'julien', w=390, h=844)
    assert api(pj, 'GET', f'/api/campaigns/{cid}/display-tokens')['status'] == 403
    pn.locator('.mh-tvlist li:has-text("Living room TV") [data-a="mh-tv-revoke"]').click()
    confirm_top(pn)
    settle(pn, 600)
    assert pn.evaluate(f"fetch('/api/display/{token}').then((r) => r.status)") == 404
    assert pn.locator('.mh-tvlist li:has-text("Living room TV")').count() == 0
    for c, p in ((cn, pn), (cj, pj)):
        clean(p, ('403', '404'))
        assert_clean(p, 'tv')
        done(c, p)


@test('marches : objet maison — fiche « objet » structurée par le MJ, « Donner » au butin, « Prendre » proposé au joueur', real=True)
def t_item(b):
    cn, pn, cid = open_as(b, 'noah', lang='en')
    theme(pn, 'registre')
    e = api(pn, 'POST', f'/api/campaigns/{cid}/entries', {'type': 'item', 'title': 'Lame du meunier', 'body': 'Une lame qui sent la farine.', 'visibility': 'gm'})['body']
    view(pn, 'wiki', f"/{e['id']}")
    pn.click('[data-a="wk-edit"]')
    pn.wait_for_selector('.mh-itemf', timeout=8000)
    pn.fill('#f-it_nameEn', "Miller's Blade")
    pn.select_option('#f-it_cat', 'magic')
    pn.select_option('#f-it_type', 'weapon')
    pn.select_option('#f-it_rarity', 'uncommon')
    pn.check('#f-it_att')
    pn.fill('#f-it_value', '250')
    pn.locator('.mh-itemf summary:has-text("Weapon")').click()
    pn.fill('#f-it_wDie', '1d8')
    pn.select_option('#f-it_wDmg', 'slashing')
    pn.select_option('#f-it_wCat', 'martial')
    pn.fill('#f-it_wMagic', '1')
    pn.locator('.mh-itemf summary:has-text("Declared effects")').click()
    pn.select_option('#f-it_bt0', 'save.wis')
    pn.fill('#f-it_bv0', '1')
    pn.select_option('#f-it_br0', 'attuned')
    no_french(pn, 'formulaire objet')
    snap(pn, 'objet_form_en_1366_registre', full=True)
    pn.click('form[data-form="wk-save"] button[type="submit"]')
    pn.wait_for_selector('.wk-article .kv', timeout=8000)
    settle(pn, 600)
    kv = pn.inner_text('.wk-article .kv')
    assert 'Weapon, uncommon (requires attunement)' in kv, kv
    assert 'Wisdom saving throw +1' in kv and 'if attuned' in kv, kv
    data = api(pn, 'GET', f"/api/campaigns/{cid}/entries/{e['id']}")['body']['data']
    assert data['item']['weapon']['die'] == '1d8' and data['item']['bonuses'] == [{'target': 'save.wis', 'value': 1, 'requires': {'attuned': True}}], data
    assert data['nameEn'] == "Miller's Blade" and data['magic'] is True
    snap(pn, 'objet_en_1366_registre')
    # « Donner » : nouveau butin publié au groupe, fiche révélée en même temps
    pn.click('[data-a="mh-item-give"]')
    s = top(pn)
    s.locator('#f-title').fill('Loot: the mill')
    s.locator('[data-ok]').click()
    maybe_publish_confirm(pn)
    pn.wait_for_selector('.toast', timeout=6000)
    settle(pn, 800)
    loot = [x for x in api(pn, 'GET', f'/api/campaigns/{cid}/entries?type=loot&limit=100&full=1')['body']['items'] if x['title'] == 'Loot: the mill']
    assert loot and loot[0]['visibility'] == 'group' and loot[0]['data']['items'][0]['entryId'] == e['id'], loot
    assert api(pn, 'GET', f"/api/campaigns/{cid}/entries/{e['id']}")['body']['visibility'] == 'group'
    # remy (FR, téléphone) : la fiche se lit, « Prendre » est proposé ; le butin aussi
    cr, pr, _ = open_as(b, 'remy', w=390, h=844)
    theme(pr, 'registre-nuit')
    view(pr, 'wiki', f"/{e['id']}")
    assert pr.locator('[data-a="item-take"][data-entry]').count() == 1
    assert 'Arme, peu courant (harmonisation requise)' in pr.inner_text('.wk-article .kv') or 'Weapon' in pr.inner_text('.wk-article .kv')
    no_overflow(pr, 'fiche objet 390')
    snap(pr, 'objet_fr_390_registre-nuit', full=True)
    view(pr, 'butin')
    assert pr.locator(f'#loot-{loot[0]["id"]} [data-a="item-take"][data-loot]').count() == 1
    no_overflow(pr, 'butin 390')
    snap(pr, 'butin_fr_390_registre-nuit', full=True)
    # un invité ne voit pas « Prendre »
    cv, pv, _ = open_as(b, 'visiteur', w=390, h=844)
    view(pv, 'wiki', f"/{e['id']}")
    assert pv.locator('[data-a="item-take"]').count() == 0 and pv.locator('[data-a="mh-item-give"]').count() == 0
    for c, p in ((cn, pn), (cr, pr), (cv, pv)):
        clean(p)
        assert_clean(p, 'objet')
        done(c, p)


@test('marches : expédition terminée — chroniqueur proposé, rapport pré-rempli puis publié, équité des sorties', real=True)
def t_report(b):
    cn, pn, cid = open_as(b, 'noah', lang='en')
    cr, pr, _ = open_as(b, 'remy', w=390, h=844)
    cj, pj, _ = open_as(b, 'julien', w=390, h=844)
    chars = chars_of(pn, cid)
    tobin = next(c for c in chars.values() if c['name'].startswith('Tobin') and c['ownerName'] == 'Julien')
    mass = chars["Mass Baf’"] if "Mass Baf’" in chars else next(c for c in chars.values() if c['name'].startswith('Mass'))
    day = (datetime.date.today() + datetime.timedelta(days=2)).isoformat()
    e = api(pr, 'POST', f'/api/campaigns/{cid}/entries', {'type': 'expedition', 'title': 'Le moulin hanté', 'visibility': 'group', 'collab': True,
            'data': {'status': 'proposed', 'goal': 'Chasser les gobelins', 'place': 'Moulin', 'date': day, 'time': '20:00', 'max': 5, 'signups': [{'userId': mass['ownerId'], 'characterId': mass['id']}], 'gmApproved': False}})['body']
    cur = api(pj, 'GET', f"/api/campaigns/{cid}/entries/{e['id']}")['body']
    r = api(pj, 'PATCH', f"/api/campaigns/{cid}/entries/{e['id']}", {'data': {**cur['data'], 'signups': cur['data']['signups'] + [{'userId': tobin['ownerId'], 'characterId': tobin['id']}]}, 'ifVersion': cur['version']})
    assert r['status'] == 200, r
    cur = r['body']
    assert api(pn, 'PATCH', f"/api/campaigns/{cid}/entries/{e['id']}", {'data': {**cur['data'], 'status': 'scheduled', 'gmApproved': True}, 'ifVersion': cur['version']})['status'] == 200
    # le fil commun de la soirée en cours nourrit le brouillon
    live = api(pn, 'GET', f'/api/campaigns/{cid}/sessions/live')['body']['items']
    if live:
        api(pj, 'POST', f"/api/campaigns/{cid}/sessions/{live[0]['id']}/feed", {'body': 'La meule est fendue en deux.', 'kind': 'clue', 'visibility': 'group'})
        api(pj, 'POST', f"/api/campaigns/{cid}/sessions/{live[0]['id']}/feed", {'body': 'FUITE-PRIVEE', 'kind': 'note', 'visibility': 'private'})
    theme(pn, 'registre')
    view(pn, 'expeditions')
    pn.click(f'[data-key="x-{e["id"]}"] [data-a="exp-done"]')
    s = top(pn)
    opts = s.locator('#f-chronicler option').all_inner_texts()
    assert any('suggested' in o for o in opts), opts
    s.locator('#f-chronicler').select_option(tobin['ownerId'])
    if s.locator('#f-xp').count():
        s.locator('#f-xp').uncheck()
    no_french(pn, 'clôture')
    snap(pn, 'cloture_en_1366_registre')
    s.locator('[data-ok]').click()
    pn.wait_for_selector(f'[data-key="x-{e["id"]}"] .mh-exp-done', state='attached', timeout=8000)
    d = api(pn, 'GET', f"/api/campaigns/{cid}/entries/{e['id']}")['body']['data']
    assert d['status'] == 'done' and d['chronicler']['userId'] == tobin['ownerId'], d
    # julien, chroniqueur : prévenu, brouillon pré-rempli (rien de privé), publié au groupe
    n = [x for x in api(pj, 'GET', '/api/notifications')['body']['items'] if x['kind'] == 'chronicle']
    assert n and 'chroniqueur' in n[0]['payload']['title'], n[:1]
    theme(pj, 'registre-nuit')
    view(pj, 'expeditions')
    pj.locator('details.mj-archive summary').click()
    settle(pj, 300)
    pj.click(f'[data-key="x-{e["id"]}"] [data-a="mh-exp-report"]')
    s = top(pj)
    pj.wait_for_selector(f'{TOP} #mh-rep-body', timeout=8000)
    text = s.locator('#mh-rep-body').input_value()
    assert 'Expédition : [[entry:' in text and 'Le moulin hanté' in text and '## Ce qui s’est passé' in text, text
    assert 'FUITE-PRIVEE' not in text
    if live:
        assert 'La meule est fendue en deux.' in text
    no_overflow(pj, 'rapport 390')
    snap(pj, 'rapport_fr_390_registre-nuit')
    s.locator('#mh-rep-body').fill(text + '\nNous reviendrons avec des torches.')
    s.locator('[data-publish]').click()
    maybe_publish_confirm(pj)
    pj.wait_for_selector(f'[data-key="x-{e["id"]}"] a:has-text("Lire le rapport")', state='attached', timeout=10000)
    d = api(pj, 'GET', f"/api/campaigns/{cid}/entries/{e['id']}")['body']['data']
    rep = api(pr, 'GET', f"/api/campaigns/{cid}/entries/{d['reportId']}")['body']
    assert rep['visibility'] == 'group' and 'Nous reviendrons avec des torches.' in rep['body']
    assert [x for x in api(pr, 'GET', '/api/notifications')['body']['items'] if x['kind'] == 'chronicle' and x['payload'].get('action') == 'published']
    # équité : les sorties terminées comptent, les prioritaires sont signalés
    view(pr, 'expeditions')
    theme(pr, 'tobin')
    pr.locator('details.mh-equity summary').click()
    settle(pr, 300)
    eq = pr.inner_text('details.mh-equity')
    assert 'Équité des expéditions' in eq and 'expédition' in eq, eq
    no_overflow(pr, 'équité 390')
    snap(pr, 'equite_fr_390_tobin', full=True)
    view(pn, 'expeditions')
    pn.locator('details.mh-equity summary').click()
    settle(pn, 300)
    no_french(pn, 'expéditions')
    snap(pn, 'expeditions_en_1366_registre', full=True)
    for c, p in ((cn, pn), (cr, pr), (cj, pj)):
        clean(p)
        assert_clean(p, 'rapport')
        done(c, p)


@test('marches : réglages de jeu — jalons (pas d’XP, annonce de montée de niveau), retour à l’XP', real=True)
def t_settings(b):
    cn, pn, cid = open_as(b, 'noah', lang='en')
    theme(pn, 'registre')
    view(pn, 'settings', '/campagne')
    pn.wait_for_selector('[data-key="mh-prog"]', timeout=8000)
    pn.locator('[data-key="k-jeu"]').scroll_into_view_if_needed()
    no_french(pn, 'réglages')
    pn.click('[data-key="mh-prog"] label:has(input[value="milestones"])')
    settle(pn, 800)
    assert api(pn, 'GET', f'/api/campaigns/{cid}')['body']['settings']['progression'] == 'milestones'
    snap(pn, 'reglages_en_1366_registre')
    view(pn, 'ecran-mj')
    assert 'Milestone' in pn.inner_text('.mj-p-party [data-a="mh-xp-award"]')
    pn.click('.mj-p-party [data-a="mh-xp-award"]')
    s = top(pn)
    assert 'Announce a level up' in s.inner_text()
    s.locator('[data-ok]').click()
    pn.wait_for_selector('.toast', timeout=6000)
    cj, pj, _ = open_as(b, 'julien', w=390, h=844)
    assert [x for x in api(pj, 'GET', '/api/notifications')['body']['items'] if x['kind'] == 'milestone']
    assert api(pn, 'POST', f'/api/campaigns/{cid}/xp-awards', {'awards': [{'characterId': ST.get('pip') or 'x', 'amount': 5}]})['status'] in (400, 404)
    # retour à l'XP (le serveur est partagé avec les autres scénarios)
    view(pn, 'settings', '/campagne')
    pn.click('[data-key="mh-prog"] label:has(input[value="xp"])')
    settle(pn, 800)
    assert api(pn, 'GET', f'/api/campaigns/{cid}')['body']['settings']['progression'] == 'xp'
    # téléphone, français : réglages et écran du MJ lisibles (julien n'est pas MJ : pas de section Campagne)
    view(pj, 'settings')
    assert pj.locator('[data-key="mh-prog"]').count() == 0
    for c, p in ((cn, pn), (cj, pj)):
        clean(p, ('400', '404') if p is pn else ())
        assert_clean(p, 'réglages')
        done(c, p)


@test('marches : écran du MJ au téléphone (390) et au PC (1366) dans trois thèmes, sans débordement', real=True)
def t_shots(b):
    for w, h, th, lang in ((390, 844, 'registre', 'en'), (390, 844, 'registre-nuit', 'en'), (1366, 900, 'tobin', 'en'), (1366, 900, 'registre-nuit', 'en')):
        cn, pn, cid = open_as(b, 'noah', w=w, h=h, lang=lang)
        theme(pn, th)
        view(pn, 'ecran-mj')
        pn.wait_for_selector('.mj-p-party .mh-psrc', timeout=8000)
        no_overflow(pn, f'écran du MJ {w} {th}')
        no_french(pn, f'écran du MJ {w}')
        snap(pn, f'ecran_{lang}_{w}_{th}', full=True)
        clean(pn)
        assert_clean(pn, 'captures')
        done(cn, pn)

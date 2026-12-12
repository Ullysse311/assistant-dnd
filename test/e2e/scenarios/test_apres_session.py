# -*- coding: utf-8 -*-
"""4.0 (chantier table-joueurs-2) : « Après la session », contre le VRAI serveur (run.py --real).
1. Noah (MJ, anglais) termine la session en cours de « Mages de Toulouse ».
2. Rémy (joueur, français, téléphone 390) ouvre l'onglet « Après la session » de l'écran Session, colle ses notes,
   « Repérer les noms » : « Lionel Windwalker » (déjà dans la campagne) est relié ; Brumeval, Dame Ombeline et la
   Lame d'Ivoire sont proposés. Il décoche Brumeval, passe la Lame en « objet », confirme : deux pages communes créées,
   le journal de la session reçoit « Après la session — Rémy » avec les liens entry:<id>.
3. Noah (anglais, PC 1366) fait de même en anglais : aucun mot de français dans l'onglet, la page créée est liée.
4. Campagne tenue par les joueurs (Sarah l'organise, MJ « Max » hors Grimoire) : Rémy, simple joueur, s'en sert aussi ;
   « Max » n'est pas proposé comme nouveau nom ; Rémy « Rend au butin » l'objet pris par le personnage de Sarah.
Aucun débordement à 390 px, pas d'erreur de console."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

TOP = 'dialog.sheet[open]'
FRENCH = re.compile(r'[éèêàùçôîœ«»]|\b(le|la|les|des|une|pour|avec|noms|session terminée|journal de)\b', re.I)
DATA = ['Mages de Toulouse', 'Session 2 — La plage', 'Lionel Windwalker', 'Saltmere', 'Captain Varrick', 'Ivory Blade', 'Rémy']
NOTES_FR = 'Lionel Windwalker nous envoie au port de Brumeval. Là, nous rencontrons Dame Ombeline, qui cherche la Lame d’Ivoire. Lionel Windwalker paie bien.'
NOTES_EN = 'Lionel Windwalker sent us to the harbour of Saltmere. There we met Captain Varrick, who wants the Ivory Blade.'


def clean(p):
    p.errors[:] = [e for e in p.errors if not re.search(r'status of (401|403|404|409)', e) and 'fonts.g' not in e and 'Content Security Policy' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) {} return { status: r.status, body: j }; }''', [method, path, body])


def open_as(b, user, w=390, h=844, lang='fr'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang)
    login(p, user)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse'); settle(p, 500)
    p.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000)
    p.evaluate(f"window.__GDG.i18n.setLang('{lang}')")
    settle(p, 300)
    return ctx, p, p.evaluate("location.hash.split('/')[2]")


def confirm(p, wait=1200):
    p.wait_for_selector(f'{TOP} [data-ok]', timeout=6000); settle(p, 150)
    p.locator(TOP).last.locator('[data-ok]').click(); settle(p, wait)


def onglet(p, cid, sid=None):
    """Ouvre l'onglet « Après la session » depuis l'écran Session (et choisit la session si la liste en propose plusieurs)."""
    go(p, f'#/c/{cid}/session'); settle(p, 900)
    p.wait_for_selector('[data-key="st-apres"]', timeout=8000)
    p.click('[data-key="st-apres"]'); settle(p, 900)
    p.wait_for_selector('[data-key="ap-head"]', timeout=8000)
    if sid and p.locator('#ap-sid').count():
        p.select_option('#ap-sid', sid); settle(p, 600)
    p.wait_for_selector('#ap-notes', timeout=8000)


def reperer(p, texte):
    p.fill('#ap-notes', texte)
    p.click('[data-form="ap-spot"] button[type="submit"]')
    p.wait_for_selector('[data-key="ap-known"]', timeout=8000); settle(p, 300)


def nouveaux(p):
    return {p.input_value(f'#ap-nom-{i}'): i for i in range(p.locator('.ap-nouveau').count())}


@test('après la session : notes collées, noms reliés et créés en lot, journal complété (téléphone FR, PC EN, campagne entre joueurs)', real=True)
def t_apres_session(b):
    # ---- 1. Noah (MJ) termine la session en cours
    cn, pn, cid = open_as(b, 'noah', w=1366, h=900, lang='en')
    live = api(pn, 'GET', f'/api/campaigns/{cid}/sessions/live')['body']['items']
    assert live, 'la session du jeu de données est en cours'
    sid = live[0]['id']
    assert api(pn, 'POST', f'/api/campaigns/{cid}/sessions/{sid}/end', {})['status'] == 200
    lionel = next(e for e in api(pn, 'GET', f'/api/campaigns/{cid}/entries?type=npc&limit=50')['body']['items'] if e['title'] == 'Lionel Windwalker')['id']

    # ---- 2. Rémy (téléphone, français)
    cr, pr, _ = open_as(b, 'remy')
    onglet(pr, cid, sid)
    assert 'Session 2' in pr.inner_text('[data-key="ap-head"]')
    no_overflow(pr, 'Après la session, notes (390)')
    shot(pr, 'apres_session_notes_390')
    reperer(pr, NOTES_FR)
    known = pr.inner_text('[data-key="ap-known"]')
    assert 'Lionel Windwalker' in known and '2 fois' in known, known
    n = nouveaux(pr)
    for nom in ['Brumeval', 'Dame Ombeline', 'Lame d’Ivoire']:
        assert nom in n, n
    assert pr.input_value(f'#ap-type-{n["Brumeval"]}') == 'place'
    assert pr.input_value(f'#ap-type-{n["Dame Ombeline"]}') == 'npc'
    pr.uncheck(f'.ap-nouveau[data-key="apn-{n["Brumeval"]}"] input[name="on"]')
    pr.select_option(f'#ap-type-{n["Lame d’Ivoire"]}', 'item')
    no_overflow(pr, 'Après la session, relecture (390)')
    shot(pr, 'apres_session_revue_390')
    pr.click('[data-form="ap-create"] button[type="submit"]')
    confirm(pr, 1500)
    pr.wait_for_selector('[data-key="ap-done"]', timeout=8000)
    done = pr.inner_text('[data-key="ap-done"]')
    assert 'Dame Ombeline' in done and 'Lame d’Ivoire' in done and 'Brumeval' not in done, done
    no_overflow(pr, 'Après la session, fin (390)')
    shot(pr, 'apres_session_fin_390')
    j = api(pr, 'GET', f'/api/campaigns/{cid}/entries/{sid}')['body']
    assert '### Après la session — Rémy' in j['body'], j['body'][-400:]
    assert f'[[entry:{lionel}|Lionel Windwalker]]' in j['body'], j['body'][-400:]
    pages = {e['title']: e for e in api(pr, 'GET', f'/api/campaigns/{cid}/entries?limit=200')['body']['items']}
    assert pages['Lame d’Ivoire']['type'] == 'item' and pages['Lame d’Ivoire']['visibility'] == 'group', pages.get('Lame d’Ivoire')
    assert pages['Dame Ombeline']['type'] == 'npc'
    assert 'Brumeval' not in pages, 'décoché : pas créé'
    assert f"[[entry:{pages['Dame Ombeline']['id']}|Dame Ombeline]]" in j['body']
    # le lien « Ouvrir le journal » mène à la session
    pr.click('[data-key="ap-done"] a.btn.primary'); settle(pr, 900)
    assert sid in pr.evaluate('location.hash'), pr.evaluate('location.hash')
    clean(pr)
    assert_clean(pr, 'Rémy (390)')

    # ---- 3. Noah (anglais, PC 1366)
    onglet(pn, cid, sid)
    tab = pn.inner_text('#view')
    for w in DATA:
        tab = tab.replace(w, ' ')
    m = FRENCH.search(tab)
    assert not m, f'français dans l’onglet anglais ({m.group(0)!r}) : {tab[:400]}'
    reperer(pn, NOTES_EN)
    n = nouveaux(pn)
    assert 'Saltmere' in n and 'Captain Varrick' in n, n
    assert pn.input_value(f'#ap-type-{n["Saltmere"]}') == 'place'
    for k, i in n.items():
        if k != 'Captain Varrick':
            pn.uncheck(f'.ap-nouveau[data-key="apn-{i}"] input[name="on"]')
    shot(pn, 'apres_session_revue_1366')
    no_overflow(pn, 'After the session (1366)')
    pn.click('[data-form="ap-create"] button[type="submit"]')
    confirm(pn, 1500)
    pn.wait_for_selector('[data-key="ap-done"]', timeout=8000)
    assert 'All filed' in pn.inner_text('[data-key="ap-done"]')
    shot(pn, 'apres_session_fin_1366')
    j = api(pn, 'GET', f'/api/campaigns/{cid}/entries/{sid}')['body']['body']
    assert '### After the session — Noah' in j and 'Captain Varrick]]' in j, j[-400:]
    clean(pn)
    assert_clean(pn, 'Noah (anglais, 1366)')

    # ---- 4. Campagne tenue par les joueurs : Sarah organise, Rémy (simple joueur) s'en sert
    ca, pa = new_page(b, real=True)
    login(pa, 'julien')
    users = api(pa, 'GET', '/api/admin/users')['body']
    items = users['items'] if isinstance(users, dict) else users
    sarah = next(u['id'] for u in items if u['username'] == 'sarah')
    assert api(pa, 'POST', f'/api/admin/campaign-rights/{sarah}', {'confirm': True, 'maxCampaigns': 1})['status'] == 200
    cs, ps = new_page(b, w=1366, h=900, real=True, lang='en')
    login(ps, 'sarah')
    c2 = api(ps, 'POST', '/api/campaigns/entre-joueurs', {'name': 'Entre nous', 'mjHors': 'Max'})
    assert c2['status'] == 201, c2
    cj = c2['body']['id']
    inv = api(ps, 'POST', f'/api/campaigns/{cj}/invites', {'role': 'player'})['body']
    assert api(pr, 'POST', f"/api/invites/{inv['token']}/accept", {})['status'] == 201
    s2 = api(ps, 'POST', f'/api/campaigns/{cj}/sessions', {'title': 'Le gué'})['body']['id']
    assert api(ps, 'POST', f'/api/campaigns/{cj}/sessions/{s2}/end', {})['status'] == 200
    pr.reload(); settle(pr, 900)
    onglet(pr, cj, s2)
    reperer(pr, 'Max nous envoie voir Dame Hélène à Port-Lys.')
    n = nouveaux(pr)
    assert 'Max' not in n and 'Dame Hélène' in n and 'Port-Lys' in n, n
    pr.click('[data-form="ap-create"] button[type="submit"]')
    confirm(pr, 1500)
    pr.wait_for_selector('[data-key="ap-done"]', timeout=8000)
    j = api(pr, 'GET', f'/api/campaigns/{cj}/entries/{s2}')['body']['body']
    assert '### Après la session — Rémy' in j and 'Dame Hélène]]' in j and 'Port-Lys]]' in j, j[-400:]
    no_overflow(pr, 'Après la session, campagne entre joueurs (390)')
    shot(pr, 'apres_session_joueurs_390')
    # « Rendre au butin » : Rémy (simple joueur) rend l'objet pris par le personnage de Sarah (geste ouvert à tous ici)
    ys = api(ps, 'POST', f'/api/campaigns/{cj}/characters', {'name': 'Ysolde', 'shareGroup': 'full', 'options': {'class': 'cleric', 'level': 1}})['body']['id']
    loot = api(ps, 'POST', f'/api/campaigns/{cj}/entries', {'type': 'loot', 'title': 'Coffre du gué', 'visibility': 'group', 'collab': True, 'data': {'items': [{'name': 'Gemme bleue', 'qty': 1}]}})['body']['id']
    assert api(ps, 'POST', f'/api/campaigns/{cj}/loot/{loot}/take', {'i': 0, 'characterId': ys})['status'] == 200
    go(pr, f'#/c/{cj}/butin'); pr.wait_for_selector(f'#loot-{loot} [data-a="tj2-untake"]', timeout=8000); settle(pr, 300)
    pr.click(f'#loot-{loot} [data-a="tj2-untake"]')
    confirm(pr, 1200)
    item = api(pr, 'GET', f'/api/campaigns/{cj}/entries/{loot}')['body']['data']['items'][0]
    assert not item.get('taken'), item
    pr.wait_for_selector(f'#loot-{loot} [data-a="tj2-untake"]', state='detached', timeout=8000)
    assert 'Pris par' not in pr.inner_text(f'#loot-{loot}'), pr.inner_text(f'#loot-{loot}')
    clean(pr)
    assert_clean(pr, 'Rémy, campagne entre joueurs (390)')

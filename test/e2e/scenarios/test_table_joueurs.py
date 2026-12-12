# -*- coding: utf-8 -*-
"""4.0 (chantier table-joueurs), contre le VRAI serveur (run.py --real). Trois joueurs, pas de MJ sur le Grimoire.
1. L'administrateur (julien) donne à Rémy le droit de créer des campagnes ; Rémy (téléphone 390) crée depuis le hall
   « Créer une campagne entre joueurs » avec le nom de son MJ hors Grimoire : il arrive dans Réglages → Campagne
   (bandeau « tenue par les joueurs », organisateurs, passer à un MJ), sans les outils du MJ ; il invite Sarah et
   Julien (joueurs).
2. Rémy ajoute depuis Compagnie (« Personnages hors Grimoire ») le personnage d'un joueur qui ne vient pas sur l'appli.
3. Sarah (anglais, PC 1366) voit la couverture « Run by the players · GM: … », modifie ce personnage (trace de qui),
   écrit le journal de la session que Rémy a ouverte, déclare l'XP du groupe depuis Compagnie (Rémy en reçoit
   l'avis « déclarée par Sarah »), fixe la date en jeu, confirme une rumeur, met la session en pause puis la reprend.
4. Rémy passe la direction à Julien (Réglages → Campagne) : Julien devient MJ, rien n'est perdu.
Aucun débordement à 390 px, pas d'erreur de console."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

TOP = 'dialog.sheet[open]'
NAME = 'La Compagnie du Gué'
FRENCH = re.compile(r'[éèêàùçôîœ«»]|\b(le|la|les|des|une|pour|avec|joueurs|campagne)\b', re.I)
PEOPLE = ['Le cousin de Rémy', 'Guerrier', 'Rémy', 'Julien', 'Sarah', NAME, 'Garrick', 'Max']  # données (langue de leur auteur)


def clean(p):  # 400 : invitation « MJ » refusée exprès (players_mode)
    p.errors[:] = [e for e in p.errors if not re.search(r'status of (400|401|403|404|409)', e) and 'fonts.g' not in e and 'Content Security Policy' not in e]


def ok(p, wait=900):
    p.wait_for_selector(TOP, timeout=6000); settle(p, 150)
    p.locator(TOP).last.locator('[data-ok]').click(); settle(p, wait)


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) {} return { status: r.status, body: j }; }''', [method, path, body])


def english_only(text, label):
    t = text
    for n in PEOPLE:
        t = t.replace(n, ' ')
    m = FRENCH.search(t)
    assert not m, f'{label} : français dans la version anglaise ({m.group(0)!r}) : {t[:400]}'


def join(p, inviter, cid):
    inv = api(inviter, 'POST', f'/api/campaigns/{cid}/invites', {'role': 'player'})
    assert inv['status'] == 201, inv
    r = api(p, 'POST', f"/api/invites/{inv['body']['token']}/accept", {})
    assert r['status'] == 201, r


@test('table-joueurs : campagne entre joueurs (création, invitation, perso hors Grimoire, journal, XP déclarée, bascule vers un MJ)', real=True)
def t_table_joueurs(b):
    # ---- l'administrateur donne le droit de créer des campagnes à Rémy
    ca, pa = new_page(b, real=True)
    login(pa, 'julien')
    users = api(pa, 'GET', '/api/admin/users')['body']
    items = users['items'] if isinstance(users, dict) else users
    remy_id = next(u['id'] for u in items if u['username'] == 'remy')
    g = api(pa, 'POST', f'/api/admin/campaign-rights/{remy_id}', {'confirm': True, 'maxCampaigns': 2})
    assert g['status'] == 200, g

    # ---- 1. Rémy crée la campagne entre joueurs depuis le hall (390 px)
    cr, pr = new_page(b, real=True)
    login(pr, 'remy')
    go(pr, '#/campaigns'); settle(pr, 700)
    pr.wait_for_selector('[data-a="tj-create"]', timeout=8000)
    shot(pr, 'table_joueurs_hall_390')
    pr.click('[data-a="tj-create"]')
    pr.wait_for_selector(f'{TOP} #f-name', timeout=6000)
    pr.fill(f'{TOP} #f-name', NAME)
    pr.fill(f'{TOP} #f-mjHors', 'Max')
    no_overflow(pr, 'création entre joueurs (390)')
    ok(pr, 1500)
    pr.wait_for_function("/#\\/c\\/[^/]+\\/settings\\/campagne/.test(location.hash)", timeout=10000)
    cid = re.search(r'#/c/([^/]+)/', pr.evaluate('location.hash')).group(1)
    pr.wait_for_selector('[data-key="tj-mode"]', timeout=8000)
    mode = pr.inner_text('[data-key="tj-mode"]')
    assert 'Campagne tenue par les joueurs' in mode and 'Rémy' in mode, mode
    assert pr.input_value('#tj-mjhors') == 'Max'
    # pas d'outils du MJ : ni contenu maison, ni clés de la campagne ; pas de rôle MJ à donner
    assert pr.locator('[data-key="k-secrets"]').count() == 0
    assert pr.locator('[data-key="k-maison"]').count() == 0
    assert pr.locator('[data-key="tj-k-normal"] [data-a="tj-to-normal"]').count() == 1
    shot(pr, 'table_joueurs_reglages_390')
    no_overflow(pr, 'Réglages → Campagne entre joueurs (390)')
    camp = api(pr, 'GET', f'/api/campaigns/{cid}')['body']
    assert camp['role'] == 'player' and camp['tenue']['organise'] is True, camp['tenue']
    assert 'scenes' in camp['settings']['modules']['off'], camp['settings']['modules']

    # invitations par l'organisateur (joueurs) ; personne n'est invité comme MJ
    cs, ps = new_page(b, w=1366, h=900, real=True, lang='en')
    login(ps, 'sarah')
    join(ps, pr, cid)
    join(pa, pr, cid)
    assert api(pr, 'POST', f'/api/campaigns/{cid}/invites', {'role': 'gm'})['status'] == 400

    # ---- 2. personnage hors Grimoire depuis Compagnie
    go(pr, f'#/c/{cid}/compagnie'); settle(pr, 900)
    pr.wait_for_selector('[data-key="tj-carte"] [data-a="tj-hors-add"]', timeout=8000)
    pr.click('[data-a="tj-hors-add"]')
    pr.wait_for_selector(f'{TOP} #f-name', timeout=6000)
    pr.fill(f'{TOP} #f-name', 'Garrick')
    pr.fill(f'{TOP} #f-joueur', 'Le cousin de Rémy')
    pr.fill(f'{TOP} #f-classe', 'Guerrier')
    pr.fill(f'{TOP} #f-level', '4')
    pr.fill(f'{TOP} #f-hpMax', '38')
    shot(pr, 'table_joueurs_hors_form_390')
    ok(pr, 1200)
    pr.wait_for_selector('[data-key="tj-carte"] li:has-text("Garrick")', timeout=8000)
    row = pr.inner_text('[data-key="tj-carte"] li:has-text("Garrick")')
    assert 'joué par Le cousin de Rémy' in row and 'niveau 4' in row, row
    pr.locator('[data-key="tj-carte"]').scroll_into_view_if_needed(); settle(pr, 200)
    no_overflow(pr, 'Compagnie avec les personnages hors Grimoire (390)')
    shot(pr, 'table_joueurs_hors_390')
    hid = next(c['id'] for c in api(pr, 'GET', f'/api/campaigns/{cid}/characters')['body']['items'] if c['name'] == 'Garrick')

    # Rémy ouvre la session du jour
    s = api(pr, 'POST', f'/api/campaigns/{cid}/sessions', {'title': 'Le gué'})
    assert s['status'] == 201, s
    sid = s['body']['id']

    # ---- 3. Sarah (anglais, PC) : couverture, personnage de la table, journal, XP déclarée
    go(ps, f'#/c/{cid}/dashboard'); settle(ps, 1200)
    ps.wait_for_selector('[data-key="couv-tenue"]', timeout=8000)
    cover = ps.inner_text('[data-key="couv-tenue"]')
    assert 'Run by the players' in cover and 'GM: Max (outside the Grimoire)' in cover, cover
    shot(ps, 'table_joueurs_couverture_1366')
    go(ps, f'#/c/{cid}/compagnie'); settle(ps, 1000)
    ps.wait_for_selector(f'[data-a="tj-hors-edit"][data-id="{hid}"]', timeout=8000)
    ps.click(f'[data-a="tj-hors-edit"][data-id="{hid}"]')
    ps.wait_for_selector(f'{TOP} #f-level', timeout=6000)
    english_only(ps.inner_text(TOP), 'formulaire du personnage hors Grimoire')
    ps.fill(f'{TOP} #f-level', '5')
    ok(ps, 1200)
    ch = api(ps, 'GET', f'/api/campaigns/{cid}/characters/{hid}')['body']
    assert ch['level'] == 5 and ch['hors']['modifiePar'] == 'Sarah', ch.get('hors')
    # journal de la session écrit à plusieurs (page commune de la session)
    cur = api(ps, 'GET', f'/api/campaigns/{cid}/entries/{sid}')['body']
    w = api(ps, 'PATCH', f'/api/campaigns/{cid}/entries/{sid}', {'body': 'We crossed the ford at dawn.', 'ifVersion': cur['version']})
    assert w['status'] == 200, w
    # personnages des joueurs, puis XP du groupe déclarée depuis le module Groupe
    for who, name, cls in [(pr, 'Elwen', 'wizard'), (ps, 'Ysolde', 'cleric')]:
        assert api(who, 'POST', f'/api/campaigns/{cid}/characters', {'name': name, 'shareGroup': 'full', 'options': {'class': cls, 'level': 1}})['status'] == 201
    ps.reload(); ps.wait_for_function("location.hash.includes('/compagnie')", timeout=10000); settle(ps, 1200)
    ps.wait_for_selector('[data-key="tj-xp"]', timeout=8000)
    english_only(ps.inner_text('[data-key="tj-carte"]'), 'carte Off-Grimoire characters (anglais)')
    ps.click('[data-key="tj-xp"]')
    ps.wait_for_selector(f'{TOP} #mh-xp-all', timeout=8000)
    ps.fill(f'{TOP} #mh-xp-all', '300')
    for box in ps.locator(f'{TOP} input[name="pc"]').all():
        if box.is_visible() and not box.is_checked():
            box.check()
    shot(ps, 'table_joueurs_xp_1366')
    ok(ps, 1500)
    j = api(ps, 'GET', f'/api/campaigns/{cid}/xp-awards')
    assert j['status'] == 200 and len(j['body']['items']) >= 2, j
    assert all(x['actorName'] == 'Sarah' for x in j['body']['items']), j['body']['items']
    notes = api(pr, 'GET', '/api/notifications')['body']['items']
    xp = [n for n in notes if n['kind'] == 'xp_award' and n['payload'].get('declared')]
    assert xp and 'déclarée par Sarah' in xp[0]['payload']['title'], xp[:1]
    # la date en jeu et les rumeurs sont à la main de tous les joueurs (pas de MJ pour trancher)
    go(ps, f'#/c/{cid}/voyage'); settle(ps, 1000)
    ps.wait_for_selector('.so-cal [data-a="cal-set"]', timeout=8000)
    assert ps.locator('text=Only the GM moves time forward.').count() == 0
    ps.click('.so-cal [data-a="cal-set"] >> nth=0')
    ps.wait_for_selector(f'{TOP} #f-day', timeout=6000)
    ps.fill(f'{TOP} #f-year', '1492'); ps.fill(f'{TOP} #f-day', '3')
    ok(ps, 1200)
    st = api(ps, 'GET', f'/api/campaigns/{cid}')['body']['settings']
    assert st.get('gameDate') is not None, st.get('gameDate')
    rum = api(pr, 'POST', f'/api/campaigns/{cid}/entries', {'type': 'rumor', 'title': 'The ferryman lies', 'body': 'Heard at the ford.', 'visibility': 'group'})
    assert rum['status'] == 201, rum
    go(ps, f'#/c/{cid}/rumeurs'); settle(ps, 1000)
    card = ps.locator('.wk-rumor:has-text("The ferryman lies")')
    card.locator('[data-a="wk-r-status"][data-v="confirmed"]').click(); settle(ps, 1200)
    assert 'Confirmed' in card.inner_text(), card.inner_text()
    # pause de la session (ouverte par Rémy) par un joueur, puis reprise ; appeler l'initiative reste au MJ
    go(ps, f'#/c/{cid}/session'); settle(ps, 1200)
    ps.wait_for_selector('[data-key="gmgest"] [data-a="sv-pause"][data-on="1"]', timeout=8000)
    assert ps.locator('[data-a="sv-callinit"]').count() == 0
    ps.click('[data-key="gmgest"] [data-a="sv-pause"]'); settle(ps, 1200)
    live = api(ps, 'GET', f'/api/campaigns/{cid}/sessions/live')['body']['items']
    assert live and live[0]['data'].get('pause'), live[:1]
    ps.click('[data-key="gmgest"] [data-a="sv-pause"][data-on="0"]'); settle(ps, 1200)
    live = api(ps, 'GET', f'/api/campaigns/{cid}/sessions/live')['body']['items']
    assert not live[0]['data'].get('pause'), live[:1]
    clean(ps)
    assert_clean(ps, 'Sarah (anglais, 1366)')

    # ---- 4. Rémy passe la direction à Julien
    go(pr, f'#/c/{cid}/settings/campagne'); settle(pr, 1000)
    pr.wait_for_selector('[data-a="tj-to-normal"]', timeout=8000)
    pr.click('[data-a="tj-to-normal"]')
    pr.wait_for_selector(f'{TOP} #f-mjId', timeout=6000)
    pr.select_option(f'{TOP} #f-mjId', label='Julien')
    ok(pr, 600)
    ok(pr, 1500)  # confirmation
    camp = api(pr, 'GET', f'/api/campaigns/{cid}')['body']
    assert camp['tenue']['joueurs'] is False, camp['tenue']
    assert next(m for m in camp['members'] if m['displayName'] == 'Julien')['role'] == 'gm'
    assert api(pa, 'GET', f'/api/campaigns/{cid}/entries/{sid}')['body']['body'] == 'We crossed the ford at dawn.', 'rien n’est perdu'
    clean(pr)
    assert_clean(pr, 'Rémy (390)')
    for c in (ca, cr, cs):
        c.close()

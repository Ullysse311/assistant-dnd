# -*- coding: utf-8 -*-
"""Chantier Q2 (constats de la QA 2.0 du MJ et de l'administrateur) contre le VRAI serveur (run.py --real) :
éditeur de carte au PC 1280×800 (outils à droite, carte visible sans défiler, MJ-19), annonce d'une carte partagée
après coup (MJ-14) ; durée d'un état d'une créature et rappel (MJ-10), bilan de combat rouvrable aux dégâts réels
(MJ-11) ; administration : compte bloqué, dernier administrateur, journal en temps réel, sauvegardes depuis l'appli
(MJ-25) ; écran de table en pause, guillemets de la langue (MJ-18). Captures 1280×800 et 1920×1080."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

ST = {}
TOP = 'dialog.sheet[open]:not(.out)'


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e and 'status of 403' not in e and 'status of 404' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def open_as(b, user, w=1280, h=800, lang='en'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang)
    login(p, user)
    settle(p, 500)
    if not ST.get('cid'):
        ST['cid'] = api(p, 'GET', '/api/campaigns')['body']['items'][0]['id']
    return ctx, p


def top(p):
    p.wait_for_selector(TOP, timeout=6000)
    settle(p, 150)
    return p.locator(TOP).last


def ok(p):
    top(p).locator('[data-ok]').click()
    settle(p, 700)


def wait_saved(p):
    settle(p, 1300)
    p.wait_for_function("() => { const s = document.querySelector('.ct-status'); return s && !/Saving|Enregistrement|pending|attente/.test(s.textContent); }", timeout=10000)
    settle(p, 300)


# ---------------------------------------------------------------------------------------------------------------
@test('q2 : éditeur de carte à 1280×800 (outils à droite, carte visible) et annonce d’une carte partagée après coup', real=True)
def t_map(b):
    c, p = open_as(b, 'noah')
    cid = ST['cid']
    go(p, f'#/c/{cid}/carte'); p.wait_for_selector('.view-carte', timeout=8000); settle(p, 500)
    p.click('.view-h [data-a="map-new"]')
    top(p)
    p.fill('#map-title', 'Late share crypt')
    p.click(f'{TOP} label:has(input[name="src"][value="dungeon"])'); settle(p, 400)
    p.wait_for_selector(f'{TOP} [data-ct-prev] svg', timeout=5000)
    p.fill(f'{TOP} #ct-seed', 'q2-late'); settle(p, 300)
    if not p.locator(f'{TOP} input[name="fog"]').is_checked():
        p.click(f'{TOP} label:has(input[name="fog"])')
    p.click(f'{TOP} label:has(input[name="vis"][value="private"])')
    ok(p); settle(p, 1200)
    m = [x for x in api(p, 'GET', f'/api/campaigns/{cid}/entries?type=map&full=1')['body']['items'] if x['title'] == 'Late share crypt'][0]
    # éditeur ouvert en mode brouillard : outils dans la colonne de droite, carte entière à l'écran (MJ-19)
    p.wait_for_selector('.mj-map-col .ct-bar', timeout=6000)
    assert p.locator('.mj-map-main .ct-bar').count() == 0
    box = p.locator('.ct-pz').bounding_box()
    assert box['y'] < 360 and box['y'] + box['height'] <= 800, box
    no_overflow(p, 'éditeur 1280')
    # tout révéler, PUIS partager : l'annonce compte les cases jamais annoncées (MJ-14)
    p.click('[data-a="ct-fog-all"][data-on="1"]'); settle(p, 300)
    if p.locator(TOP).count():
        ok(p)
    wait_saved(p)
    assert p.locator('[data-a="ct-announce"]').count() == 0, 'carte privée : pas d’annonce'
    p.click('[data-a="map-publish"]'); ok(p); settle(p, 800)
    btn = p.locator('[data-a="ct-announce"]')
    p.wait_for_selector('[data-a="ct-announce"]', timeout=6000)
    n = int(re.search(r'\d[\d,\s ]*', btn.inner_text()).group().replace(',', '').replace(' ', '').replace(' ', ''))
    assert n > 100 and not btn.is_disabled(), btn.inner_text()
    assert 'squares' in btn.inner_text(), btn.inner_text()
    shot(p, 'q2_map_fog_1280')
    btn.click(); settle(p, 1500)
    assert re.search(r'\(0 squares\)', p.inner_text('[data-a="ct-announce"]')) and p.locator('[data-a="ct-announce"]').is_disabled()
    # rechargé : la dernière annonce est gardée (côté MJ) ; jamais transmise aux joueurs
    full = api(p, 'GET', f"/api/campaigns/{cid}/entries/{m['id']}")['body']
    assert full['data']['fog'].get('ann'), full['data']['fog']
    cj, pj = open_as(b, 'julien', w=390, h=844, lang='fr')
    seen = api(pj, 'GET', f"/api/campaigns/{cid}/entries/{m['id']}")['body']
    assert 'ann' not in seen['data']['fog'], seen['data']['fog']
    cj.close()
    go(p, f'#/c/{cid}/campaigns'); settle(p, 300)
    c.close()
    c, p = open_as(b, 'noah')
    go(p, f"#/c/{cid}/carte/{m['id']}"); p.wait_for_selector('.view-carte', timeout=8000); settle(p, 600)
    p.click('[data-a="ct-mode"][data-m="fog"]'); settle(p, 600)
    assert '(0 squares)' in p.inner_text('[data-a="ct-announce"]')
    p.click('[data-a="ct-mode"][data-m="draw"]'); settle(p, 600)
    box = p.locator('.ct-pz').bounding_box()
    assert box['y'] + box['height'] <= 800, box
    shot(p, 'q2_map_draw_1280')
    p.set_viewport_size({'width': 1920, 'height': 1080}); settle(p, 600)
    box = p.locator('.ct-pz').bounding_box()
    assert box['y'] + box['height'] <= 1080, box
    shot(p, 'q2_map_draw_1920')
    clean(p); assert_clean(p, 'carte')
    c.close()


@test('q2 : durée d’un état d’une créature et rappel ; bilan de combat rouvrable aux dégâts réels', real=True)
def t_combat(b):
    c, p = open_as(b, 'noah')
    cid = ST['cid']
    cur = api(p, 'GET', f'/api/campaigns/{cid}/combat')['body'].get('current')
    if cur:
        api(p, 'POST', f"/api/campaigns/{cid}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})
    cb = api(p, 'POST', f'/api/campaigns/{cid}/combats', {'name': 'Q2 ambush', 'combatants': [
        {'name': 'Goblin Boss', 'init': 15, 'kind': 'npc', 'hp': {'current': 21, 'max': 21}},
        {'name': 'Gnoll', 'init': 12, 'kind': 'npc', 'hp': {'current': 22, 'max': 22}}]})['body']
    ids = {x['name']: x['id'] for x in cb['order']}
    go(p, f'#/c/{cid}/combat'); p.wait_for_selector('.so-order', timeout=8000); settle(p, 600)
    # états du gnoll : Frightened, puis sa durée (1 round, fin de son tour)
    p.click(f'[data-a="cb-edit"][data-id="{ids["Gnoll"]}"]'); top(p)
    p.click(f'{TOP} [data-x="cond"]'); top(p)
    p.click(f'{TOP} [data-cond="frightened"]'); settle(p, 700)
    p.click(f'{TOP} [data-dur="frightened"]'); settle(p, 400)
    form = top(p)
    assert form.locator('input[name="rounds"]').input_value() == '1'
    form.locator('[data-ok]').click(); settle(p, 900)
    assert 'until the end of Gnoll’s turn (round 1)' in p.inner_text(TOP), p.inner_text(TOP)
    p.keyboard.press('Escape'); settle(p, 400)
    row = p.locator(f'.so-cb:has([data-id="{ids["Gnoll"]}"])')
    assert '1 round' in row.inner_text(), row.inner_text()
    # le joueur ne voit pas la durée
    cj, pj = open_as(b, 'julien', lang='fr')
    o = api(pj, 'GET', f'/api/campaigns/{cid}/combat')['body']['current']['order']
    assert all('timers' not in x for x in o), o
    cj.close()
    # tour du gnoll, puis fin de son tour : rappel
    p.click('[data-a="cb-next"]'); settle(p, 600)
    assert p.locator('.so-expired').count() == 0
    p.click('[data-a="cb-next"]'); settle(p, 900)
    p.wait_for_selector('.so-expired', timeout=6000)
    assert 'Frightened on Gnoll' in p.inner_text('.so-expired'), p.inner_text('.so-expired')
    shot(p, 'q2_combat_expired_1280')
    p.click('.so-expired [data-a="cb-timer-drop"]'); settle(p, 900)
    assert p.locator('.so-expired').count() == 0
    assert 'Frightened' not in p.locator(f'.so-cb:has([data-id="{ids["Gnoll"]}"])').inner_text()
    # 30 dégâts sur 21 PV, puis fin du combat : bilan « 21 (30 rolled) »
    api(p, 'POST', f"/api/campaigns/{cid}/combats/{cb['id']}/ops", {'action': 'update', 'args': {'id': ids['Goblin Boss'], 'damage': 30}})
    settle(p, 800)
    p.click('[data-a="cb-end"]'); ok(p); settle(p, 1200)
    sheet = top(p)
    assert '21 (30 rolled)' in sheet.inner_text(), sheet.inner_text()
    shot(p, 'q2_combat_bilan_1280')
    p.keyboard.press('Escape'); settle(p, 500)
    # rouvrable : combats terminés (vue Combat) et écran du MJ
    p.wait_for_selector('.so-ended', timeout=6000)
    p.locator('.so-ended li', has_text='Q2 ambush').locator('[data-a="cb-bilan"]').click(); settle(p, 900)
    assert '21 (30 rolled)' in top(p).inner_text()
    p.keyboard.press('Escape'); settle(p, 400)
    go(p, f'#/c/{cid}/ecran-mj'); settle(p, 1000)
    p.click('.mj-p-init [data-a="cb-bilan"]'); settle(p, 900)
    assert 'Q2 ambush' in top(p).inner_text()
    p.keyboard.press('Escape'); settle(p, 300)
    clean(p); assert_clean(p, 'combat')
    c.close()


@test('q2 : administration — compte bloqué, dernier administrateur, journal en temps réel, sauvegardes', real=True)
def t_admin(b):
    c, p = open_as(b, 'julien', lang='fr')
    users = api(p, 'GET', '/api/admin/users')['body']['items']
    uid = {u['username']: u['id'] for u in users}
    # compte bloqué : message clair avec le bon mot de passe seulement
    assert api(p, 'POST', f"/api/admin/users/{uid['visiteur']}/disable", {'confirm': True})['status'] == 200
    cv, pv = new_page(b, w=1280, h=800, real=True, lang='fr')
    pv.fill('#f-username', 'visiteur'); pv.fill('#f-password', 'mauvais mot de passe'); pv.click('form[data-form="login"] button[type="submit"]'); settle(pv, 900)
    assert 'bloqué' not in pv.inner_text('body')
    pv.fill('#f-username', 'visiteur'); pv.fill('#f-password', 'grimoire-demo'); pv.click('form[data-form="login"] button[type="submit"]'); settle(pv, 900)
    assert 'Ce compte est bloqué : contacte l’administrateur.' in pv.inner_text('body'), pv.inner_text('body')[:400]
    shot(pv, 'q2_login_blocked')
    cv.close()
    assert api(p, 'POST', f"/api/admin/users/{uid['visiteur']}/enable", {'confirm': True})['status'] == 200
    # page d'administration
    go(p, '#/settings/admin'); settle(p, 1200)
    p.wait_for_selector('#ou-s-admin .adm-users li', timeout=8000)
    admins = [u for u in users if u['isAdmin'] and not u['disabled']]
    if len(admins) == 1:
        row = p.locator('li.adm-user', has_text='@julien')
        row.locator('summary').click(); settle(p, 300)
        assert row.locator('[data-a="adm-unadmin"]').is_disabled()
        assert 'dernier administrateur actif' in row.inner_text()
    # journal en temps réel : une action faite ailleurs (autre onglet) apparaît sans recharger
    c2, p2 = open_as(b, 'julien', lang='fr')
    assert api(p2, 'POST', f"/api/admin/users/{uid['sarah']}/reset-link", {'confirm': True})['status'] == 201
    c2.close()
    p.wait_for_function("() => /lien de réinitialisation pour Sarah/.test(document.querySelector('.adm-audit')?.innerText || '')", timeout=8000)
    # sauvegardes : maintenant, liste, téléchargement avec mot de passe
    p.locator('[data-key="ad-backups"]').scroll_into_view_if_needed()
    p.click('[data-a="adm-bk-now"]'); ok(p); settle(p, 2500)
    p.wait_for_selector('.adm-backups li', timeout=10000)
    name = p.locator('.adm-backups li code').first.inner_text()
    assert re.match(r'^grimoire-\d{8}-\d{6}(-\d+)?\.tar\.gz$', name), name
    shot(p, 'q2_admin_backups_1280')
    p.click('.adm-backups [data-a="adm-bk-dl"]'); top(p)
    p.fill(f'{TOP} input[name="password"]', 'pas le bon'); top(p).locator('[data-ok]').click(); settle(p, 1200)
    assert 'Mot de passe incorrect.' in p.inner_text('body')
    p.click('.adm-backups [data-a="adm-bk-dl"]'); top(p)
    p.fill(f'{TOP} input[name="password"]', 'grimoire-demo')
    with p.expect_download() as dl:
        top(p).locator('[data-ok]').click()
    path = dl.value.path()
    with open(path, 'rb') as f:
        head = f.read(2)
    assert head == b'\x1f\x8b', head  # gzip
    assert dl.value.suggested_filename == name
    settle(p, 800)
    assert re.search(r'a téléchargé la sauvegarde ' + re.escape(name), p.inner_text('.adm-audit')), p.inner_text('.adm-audit')[:600]
    # la restauration reste en ligne de commande : l'écran donne la commande
    p.click('.adm-bk-restore summary'); settle(p, 300)
    assert f'restore.sh /opt/grimoire/deploy/data/backups/{name}' in p.inner_text('.adm-bk-restore')
    p.set_viewport_size({'width': 1920, 'height': 1080}); settle(p, 400)
    p.locator('[data-key="ad-backups"]').scroll_into_view_if_needed()
    no_overflow(p, 'administration 1920')
    shot(p, 'q2_admin_backups_1920')
    clean(p); assert_clean(p, 'administration')
    c.close()


@test('q2 : écran de table — « Break » pendant la pause du MJ, guillemets de la langue de l’écran', real=True)
def t_tv(b):
    c, p = open_as(b, 'noah')
    cid = ST['cid']
    s = api(p, 'POST', f'/api/campaigns/{cid}/sessions', {'title': 'Q2 night'})['body']
    api(p, 'POST', f'/api/campaigns/{cid}/entries', {'type': 'quote', 'title': 'I cast Thunderwave on the wolf!', 'body': 'I cast Thunderwave on the wolf!', 'visibility': 'group'})
    tok = api(p, 'POST', f'/api/campaigns/{cid}/display-tokens', {'label': 'Q2 TV'})['body']
    token = tok['url'].split('#/tv/')[1]
    # une carte de plateau laissée sur l'écran par un autre scénario passe devant la citation : on la retire
    board = api(p, 'GET', f'/api/display/{token}')['body'].get('board')
    if board:
        api(p, 'POST', f"/api/campaigns/{cid}/entries/{board['id']}/board", {'op': 'settings', 'tv': False})
    ct, pt = new_page(b, w=1920, h=1080, real=True, lang='en', hash=f'#/tv/{token}')
    pt.wait_for_selector('.tv', timeout=8000); settle(pt, 800)
    assert '“I cast Thunderwave on the wolf!”' in pt.inner_text('.tv'), pt.inner_text('.tv')[:500]
    assert pt.locator('.tv-pause').count() == 0
    api(p, 'POST', f"/api/campaigns/{cid}/sessions/{s['id']}/pause", {'on': True})
    pt.wait_for_selector('.tv-pause', timeout=8000)
    assert 'Break' in pt.inner_text('.tv-pause')
    shot(pt, 'q2_tv_pause_1920')
    api(p, 'POST', f"/api/campaigns/{cid}/sessions/{s['id']}/pause", {'on': False})
    pt.wait_for_function("() => !document.querySelector('.tv-pause')", timeout=8000)
    ct.close()
    cf, pf = new_page(b, w=1280, h=800, real=True, lang='fr', hash=f'#/tv/{token}')
    pf.wait_for_selector('.tv', timeout=8000); settle(pf, 800)
    assert '« I cast Thunderwave on the wolf! »' in pf.inner_text('.tv'), pf.inner_text('.tv')[:500]
    cf.close()
    # état rendu propre pour les scénarios suivants (même serveur) : soirée terminée, lien d'écran révoqué
    api(p, 'POST', f"/api/campaigns/{cid}/sessions/{s['id']}/end", {})
    api(p, 'DELETE', f"/api/campaigns/{cid}/display-tokens/{tok['ref']}")
    clean(p); assert_clean(p, 'écran de table')
    c.close()

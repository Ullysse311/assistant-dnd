# -*- coding: utf-8 -*-
"""2.6 (M13) plusieurs MJ par campagne, contre le VRAI serveur (run.py --real).
Noah (MJ, anglais, PC 1366) fait de Sarah une co-MJ et écrit une note de préparation « Every GM » : Sarah (anglais,
téléphone 390) la lit avec le nom de Noah, sans pouvoir la modifier, dans Préparation et sur l'écran du MJ. Julien
propose une expédition ; Noah la valide et confie la sortie à Rémy (joueur) comme MJ invité. Rémy (français, téléphone
390) voit le bandeau et l'espace MJ de la sortie, écrit une note de sortie, lance la soirée, clôt la sortie et écrit la
passation ; il ne lit rien d'autre du côté MJ (refus vérifiés par l'API). Noah et Sarah sont prévenus et lisent la
passation ; l'écran du MJ filtre « My outings ». Pas de débordement à 390 px, aucun mot français chez Noah et Sarah."""
import datetime
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, low_contrast

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|pour|avec|sortie|Passation|MJ|Toutes|Mes)\b')
TOP = 'dialog.sheet[open]:not(.out)'


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e
                   and 'status of 403' not in e and 'status of 404' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def sheet(p):
    p.wait_for_selector(TOP, timeout=6000); settle(p, 200)
    return p.locator(TOP).last


def french(text, names=()):
    for n in names:
        text = text.replace(n, ' ')
    return sorted(set(text[max(0, m.start() - 20):m.end() + 20] for m in FRENCH.finditer(text)))


def view(p, cid, name):
    go(p, f'#/c/{cid}/{name}')
    p.wait_for_selector(f'.view-{name}', timeout=10000); settle(p, 700)


@test('plusieurs MJ : notes « tous les MJ », MJ invité le temps d’une sortie, passation, « mes sorties »', real=True)
def t_plusieurs_mj(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    B = f'/api/campaigns/{cid}'
    ctxs = [cn]
    try:
        members = api(pn, 'GET', B)['body']['members']
        uid = {m['username']: m['id'] for m in members}
        names = [m['displayName'] for m in members] + ['Tobin', 'Mass Baf’']
        # Sarah devient co-MJ
        r = api(pn, 'PATCH', f"{B}/members/{uid['sarah']}", {'role': 'gm'})
        assert r['status'] == 200, r
        # Noah : note de préparation « Every GM » (l'éditeur propose « Only me » par défaut)
        view(pn, cid, 'preparation')
        pn.click('.view-h [data-a="prep-new"]')
        s = sheet(pn)
        assert s.locator('input[name="vis"][value="private"]').is_checked()
        pn.fill('#pn-title', 'Ambush at the old ford')
        pn.fill('#pn-body', 'Six bandits, the leader carries the **silver key**.')
        s.locator('.seg label:has(input[value="gm"])').click()
        assert not french(pn.inner_text(TOP)), french(pn.inner_text(TOP))
        s.locator('[data-ok]').click()
        pn.wait_for_selector('.mj-note:has-text("Ambush at the old ford") .mj-vis-gm', timeout=8000)
        prep = [e for e in api(pn, 'GET', f'{B}/entries?type=note&owner=me&tag=prep&withChildren=1&full=1')['body']['items'] if e['title'] == 'Ambush at the old ford'][0]
        assert prep['visibility'] == 'gm', prep

        # Sarah (co-MJ, téléphone, anglais) lit la note avec le nom de Noah, sans bouton pour la modifier
        cs, ps = new_page(b, w=390, h=844, real=True, lang='en'); ctxs.append(cs)
        login(ps, 'sarah')
        ps.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000); settle(ps, 400)
        view(ps, cid, 'preparation')
        card = '.mj-note:has-text("Ambush at the old ford")'
        ps.wait_for_selector(card, timeout=8000)
        assert 'by Noah' in ps.inner_text(card), ps.inner_text(card)
        assert ps.locator(f'{card} [data-a="prep-edit"], {card} [data-a="prep-del"]').count() == 0
        r = api(ps, 'PATCH', f"{B}/entries/{prep['id']}", {'title': 'Changed', 'ifVersion': prep['version']})
        assert r['status'] in (403, 404), r
        ps.click('.mj-prep-filter label:has(input[value="shared"])'); settle(ps, 800)
        ps.wait_for_selector(card, timeout=8000)
        no_overflow(ps, 'préparation de Sarah 390')
        assert not french(ps.inner_text('#view'), names), french(ps.inner_text('#view'), names)
        shot(ps, 'plusieurs_mj_prep_sarah_390_en')

        # Julien propose ; Noah valide la date
        cj, pj = new_page(b, w=390, h=844, real=True, lang='fr'); ctxs.append(cj)
        login(pj, 'julien')
        pj.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000); settle(pj, 400)
        tobin = [c for c in api(pj, 'GET', f'{B}/characters')['body']['items'] if c['mine'] and c['status'] == 'active'][0]
        day = (datetime.date.today() + datetime.timedelta(days=3)).isoformat()
        e = api(pj, 'POST', f'{B}/entries', {'type': 'expedition', 'title': 'La tour engloutie', 'visibility': 'group', 'collab': True,
                'data': {'status': 'proposed', 'goal': 'Retrouver la cloche', 'date': day, 'time': '20:00', 'max': 4, 'signups': [{'userId': tobin['ownerId'], 'characterId': tobin['id']}], 'gmApproved': False}})
        assert e['status'] == 201, e
        e = e['body']
        r = api(pn, 'PATCH', f"{B}/entries/{e['id']}", {'data': {**e['data'], 'status': 'scheduled', 'gmApproved': True}, 'ifVersion': e['version']})
        assert r['status'] == 200, r
        X = f'[data-key="x-{e["id"]}"]'

        # Noah confie la sortie à Rémy (MJ invité) depuis l'espace MJ de la carte
        view(pn, cid, 'expeditions')
        pn.click(f'{X} [data-a="gt-toggle"]')
        pn.wait_for_selector(f'{X} .gt-panel [data-a="gt-assign"]', timeout=8000)
        pn.click(f'{X} [data-a="gt-assign"]')
        s = sheet(pn)
        assert not s.locator('#f-until').is_visible(), 'dates cachées sans MJ invité'
        s.locator('#f-userId').select_option(uid['remy'])
        assert s.locator('#f-until').is_visible() and s.locator('#f-until').input_value() >= day, s.locator('#f-until').input_value()
        assert not french(pn.inner_text(TOP), names), french(pn.inner_text(TOP), names)
        s.locator('[data-ok]').click()
        pn.wait_for_selector(f'{X} .gt-lead:has-text("Guest GM")', timeout=8000); settle(pn, 400)
        assert 'Rémy' in pn.inner_text(f'{X} .gt-lead')
        assert api(pn, 'GET', f"{B}/entries/{e['id']}")['body']['data']['gm']['guest'] is True
        n = [x for x in api(pj, 'GET', '/api/notifications')['body']['items'] if x['kind'] == 'exp_gm']
        assert not n, 'Julien n’est pas prévenu'

        # Rémy, MJ invité (français, téléphone) : bandeau, ligne, espace MJ de la sortie
        cr, pr = new_page(b, w=390, h=844, real=True, lang='fr'); ctxs.append(cr)
        login(pr, 'remy')
        pr.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000); settle(pr, 400)
        note = [x for x in api(pr, 'GET', '/api/notifications')['body']['items'] if x['kind'] == 'exp_gm']
        assert note and note[0]['payload']['action'] == 'assigned' and note[0]['payload']['guest'] is True, note[:1]
        view(pr, cid, 'expeditions')
        pr.wait_for_selector('.gt-banner', timeout=8000)
        assert 'MJ invité de « La tour engloutie »' in pr.inner_text('.gt-banner'), pr.inner_text('.gt-banner')
        assert 'Tu es MJ invité de cette expédition' in pr.inner_text(f'{X} .gt-you')
        assert pr.locator(f'{X} [data-a="exp-on"]').count() == 0, 'le MJ invité ne s’inscrit pas comme joueur'
        pr.click(f'{X} [data-a="gt-toggle"]')
        pr.wait_for_selector(f'{X} .gt-panel [data-a="gt-note"]', timeout=8000)
        assert pr.locator(f'{X} [data-a="gt-assign"]').count() == 0, 'seul un MJ de la campagne désigne'
        pr.click(f'{X} [data-a="gt-note"]')
        s = sheet(pr)
        pr.fill('#f-title', 'La cloche est piégée')
        pr.fill('#f-body', 'Un glyphe sous le battant.')
        assert s.locator('input[name="visibility"][value="gm"]').is_checked()
        s.locator('[data-ok]').click()
        pr.wait_for_selector(f'{X} .gt-note:has-text("La cloche est piégée")', timeout=8000)
        assert 'par Rémy' in pr.inner_text(f'{X} .gt-note:has-text("La cloche est piégée")')
        no_overflow(pr, 'espace MJ de Rémy 390')
        pr.locator(f'{X} .gt-panel').scroll_into_view_if_needed(); settle(pr, 200)
        assert not low_contrast(pr, X), low_contrast(pr, X)
        shot(pr, 'plusieurs_mj_espace_remy_390_fr')

        # refus : rien d'autre du côté MJ pour Rémy (ni la note de Noah, ni les documents MJ, ni les réglages)
        outing = [x for x in api(pr, 'GET', f"{B}/entries?type=note&visibility=gm&withChildren=1&limit=200")['body']['items']]
        assert outing and all(x.get('parentId') == e['id'] for x in outing), [(x['title'], x.get('parentId')) for x in outing]
        assert api(pr, 'GET', f"{B}/entries/{prep['id']}")['status'] == 404
        assert not [x for x in api(pr, 'GET', f'{B}/entries?type=handout&limit=200')['body']['items'] if x['visibility'] == 'gm']
        assert api(pr, 'PATCH', B, {'settings': {'tithe': 0.5}})['status'] == 403
        assert api(pr, 'PATCH', f"{B}/members/{uid['julien']}", {'role': 'guest'})['status'] == 403
        assert api(pr, 'POST', f"{B}/expeditions/{e['id']}/gm", {'userId': uid['remy']})['status'] == 403
        go(pr, f'#/c/{cid}/preparation'); settle(pr, 900)
        assert pr.locator('.mj-prep').count() == 0, 'Préparation reste aux MJ de la campagne'
        # Julien (joueur, pas MJ de la sortie) : ni l'espace MJ ni la note de sortie
        assert api(pj, 'GET', f"{B}/expeditions/{e['id']}/gm")['status'] == 403
        assert api(pj, 'GET', f"{B}/entries/{outing[0]['id']}")['status'] == 404

        # Rémy lance la soirée de la sortie, puis clôt la sortie
        view(pr, cid, 'expeditions')
        if not pr.locator(f'{X} .gt-panel').count():
            pr.click(f'{X} [data-a="gt-toggle"]')
        pr.wait_for_selector(f'{X} [data-a="gt-session"]', timeout=8000)
        pr.click(f'{X} [data-a="gt-session"]')
        pr.wait_for_selector(f'{X} .gt-panel :text("Session en cours")', timeout=8000)
        sid = api(pr, 'GET', f"{B}/entries/{e['id']}")['body']['data']['sessionId']
        assert sid
        pr.click(f'{X} [data-a="exp-done"]')
        s = sheet(pr)
        assert s.locator('#f-session').input_value() == sid
        assert s.locator('#f-xp').count() == 0, 'les XP restent aux MJ de la campagne'
        s.locator('[data-ok]').click()
        pr.wait_for_selector(TOP, state='detached', timeout=8000); settle(pr, 600)
        assert api(pr, 'GET', f"{B}/entries/{e['id']}")['body']['data']['status'] == 'done'
        # la carte passe aux archives, l'espace MJ reste ouvert pour la passation
        pr.locator('details.mj-archive summary').click(); settle(pr, 400)
        pr.wait_for_selector(f'{X} [data-a="gt-handover"]', timeout=8000)
        pr.click(f'{X} [data-a="gt-handover"]')
        sheet(pr)
        pr.fill('#gt-h-text', 'Le groupe a sonné la cloche : le gardien noyé est réveillé.')
        pr.fill('#gt-h-threads', 'Le gardien cherche Tobin\nLa clé d’argent manque')
        pr.fill('#gt-h-secrets', 'La cloche appelle les noyés')
        no_overflow(pr, 'passation 390')
        shot(pr, 'plusieurs_mj_passation_remy_390_fr')
        pr.click(f'{TOP} [data-ok]')
        pr.wait_for_selector(f'{X} .gt-panel :text("Passation de Rémy")', timeout=8000); settle(pr, 300)
        assert 'Fils ouverts : 2' in pr.inner_text(f'{X} .gt-panel')
        h = api(pr, 'GET', f"{B}/expeditions/{e['id']}/gm")['body']['handover']
        assert h['visibility'] == 'gm' and h['parentId'] == e['id'] and h['data']['threads'] == ['Le gardien cherche Tobin', 'La clé d’argent manque'], h
        assert api(pj, 'GET', f"{B}/entries/{h['id']}")['status'] == 404, 'la passation reste côté MJ'

        # Noah et Sarah sont prévenus ; Noah lit la passation depuis la carte
        for p, who in ((pn, 'noah'), (ps, 'sarah')):
            n = [x for x in api(p, 'GET', '/api/notifications')['body']['items'] if x['kind'] == 'handover']
            assert n and n[0]['payload']['entryId'] == h['id'], (who, n[:1])
        view(pn, cid, 'expeditions')
        pn.locator('details.mj-archive summary').click(); settle(pn, 400)
        if not pn.locator(f'{X} .gt-panel').count():  # l'espace MJ reste ouvert d'une visite à l'autre
            pn.click(f'{X} [data-a="gt-toggle"]')
        pn.wait_for_selector(f'{X} .gt-panel :text("Handover from Rémy")', timeout=8000); settle(pn, 300)
        panel = pn.inner_text(f'{X} .gt-panel')
        assert 'La cloche est piégée' in panel and 'by Rémy' in panel, panel
        left = french(panel, names + ['La cloche est piégée', 'Un glyphe sous le battant.', 'La tour engloutie', 'Passation : La tour engloutie'])
        assert not left, left
        assert not low_contrast(pn, X), low_contrast(pn, X)
        pn.locator(f'{X} .gt-panel').scroll_into_view_if_needed(); settle(pn, 200)
        shot(pn, 'plusieurs_mj_espace_noah_1366_en')
        pn.click(f'{X} .mh-exp-done a:has-text("Handover")')
        pn.wait_for_selector('.view-wiki', timeout=8000); settle(pn, 600)
        assert 'Le gardien cherche Tobin' in pn.inner_text('#view')

        # écran du MJ : sorties à venir, « My outings »
        y = api(pn, 'POST', f'{B}/entries', {'type': 'expedition', 'title': 'Old mill', 'visibility': 'group', 'collab': True, 'data': {'status': 'proposed', 'date': day, 'max': 4, 'signups': []}})['body']
        z = api(pn, 'POST', f'{B}/entries', {'type': 'expedition', 'title': 'Salt caves', 'visibility': 'group', 'collab': True, 'data': {'status': 'proposed', 'max': 4, 'signups': []}})['body']
        assert api(pn, 'POST', f"{B}/expeditions/{y['id']}/gm", {'userId': uid['noah']})['status'] == 200
        assert api(pn, 'POST', f"{B}/expeditions/{z['id']}/gm", {'userId': uid['sarah']})['status'] == 200
        view(pn, cid, 'ecran-mj')
        pn.wait_for_selector('.mj-p-prep .gt-upcoming', timeout=10000)
        up = pn.inner_text('.mj-p-prep .gt-upcoming')
        assert 'Old mill' in up and 'Salt caves' in up and 'GM: Sarah' in up, up
        assert 'Ambush at the old ford' in pn.inner_text('.mj-p-prep')
        pn.click('.mj-p-prep .gt-filter label:has(input[value="mine"])'); settle(pn, 500)
        up = pn.inner_text('.mj-p-prep .gt-upcoming')
        assert 'Old mill' in up and 'Salt caves' not in up, up
        assert not french(pn.inner_text('.mj-p-prep'), names + ['Ambush at the old ford']), french(pn.inner_text('.mj-p-prep'), names)
        pn.locator('.mj-p-prep').scroll_into_view_if_needed(); settle(pn, 200)
        shot(pn, 'plusieurs_mj_ecran_noah_1366_en')
        # Sarah : la note de Noah sur son écran du MJ, avec son auteur
        view(ps, cid, 'ecran-mj')
        ps.wait_for_selector('.mj-p-prep :text("Ambush at the old ford")', timeout=10000)
        assert 'by Noah' in ps.inner_text('.mj-p-prep')
        no_overflow(ps, 'écran du MJ de Sarah 390')
        for p, who in ((pn, 'noah'), (ps, 'sarah'), (pr, 'remy'), (pj, 'julien')):
            clean(p); assert_clean(p, who)
    finally:
        for c in ctxs:
            c.close()

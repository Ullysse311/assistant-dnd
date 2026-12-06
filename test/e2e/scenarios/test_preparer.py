# -*- coding: utf-8 -*-
"""2.4 (lot 3, J2) préparer l'expédition, contre le VRAI serveur (run.py --real).
julien (Tobin, français, téléphone 390) organise une expédition que Noah (MJ, anglais, PC) valide. Sur la carte validée,
« Préparatifs » montre le nombre de manques ; la liste dit ce dont le groupe a besoin et ce qui manque au groupe (tiré
des fiches). « J'apporte… » se préremplit depuis le sac de Tobin ; julien ajoute une potion et enregistre : la liste se
met à jour. Noah ouvre la même liste en anglais, passe la durée à 3 jours et ajoute « Crowbar » ; la liste de julien
suit en direct. Pas de débordement à 390 px, contraste AA, aucun mot français chez Noah (hors noms propres)."""
import datetime
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, low_contrast

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|pour|avec|Préparatifs|Manques|jours|Corde|Lumière)\b')


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


@test('préparer l’expédition : liste commune, « J’apporte » prérempli depuis le sac, liste réglée par le MJ, en direct', real=True)
def t_preparer(b):
    cj, pj = new_page(b, w=390, h=844, real=True, lang='fr')
    login(pj, 'julien')
    pj.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000); settle(pj, 400)
    cid = pj.evaluate("location.hash.split('/')[2]")
    B = f'/api/campaigns/{cid}'
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    try:
        tobin = [c for c in api(pj, 'GET', f'{B}/characters')['body']['items'] if c['mine'] and c['status'] == 'active'][0]
        # des provisions dans le sac de Tobin (le préremplissage les reprend)
        for item in ({'name': 'Rations (1 jour)', 'nameEn': 'Rations (1 day)', 'qty': 5}, {'name': 'Torche', 'nameEn': 'Torch', 'qty': 3}):
            r = api(pj, 'POST', f'{B}/characters/{tobin["id"]}/actions', {'action': 'itemAdd', 'args': {**item, 'cat': 'gear'}})
            assert r['status'] == 200, r
        day = (datetime.date.today() + datetime.timedelta(days=3)).isoformat()
        e = api(pj, 'POST', f'{B}/entries', {'type': 'expedition', 'title': 'Les galeries du Nain Rouge', 'visibility': 'group', 'collab': True,
                'data': {'status': 'proposed', 'goal': 'Cartographier les galeries', 'date': day, 'time': '20:00', 'max': 4, 'signups': [{'userId': tobin['ownerId'], 'characterId': tobin['id']}], 'gmApproved': False}})
        assert e['status'] == 201, e
        e = e['body']
        r = api(pn, 'PATCH', f"{B}/entries/{e['id']}", {'data': {**e['data'], 'status': 'scheduled', 'gmApproved': True}, 'ifVersion': e['version']})
        assert r['status'] == 200, r
        card = f'[data-key="x-{e["id"]}"]'
        # julien : la carte validée a son bouton « Préparatifs » avec les manques
        go(pj, f'#/c/{cid}/expeditions')
        pj.wait_for_selector(f'{card} [data-a="pk-toggle"]', timeout=10000); settle(pj, 300)
        assert 'Manques : 6' in pj.inner_text(f'{card} [data-a="pk-toggle"]'), pj.inner_text(f'{card} [data-a="pk-toggle"]')
        pj.click(f'{card} [data-a="pk-toggle"]')
        pj.wait_for_selector(f'{card} .pk-panel .pk-list', timeout=8000); settle(pj, 300)
        panel = pj.inner_text(f'{card} .pk-panel')
        assert 'Inscrits : 1' in panel and 'Rations' in panel and 'Corde' in panel, panel
        assert 'Ce qui manque au groupe' in panel, panel
        assert pj.get_attribute(f'{card} [data-a="pk-toggle"]', 'aria-expanded') == 'true'
        # « J'apporte… » : prérempli depuis le sac (plafonné au besoin du groupe : 1 ration, 2 lumières)
        pj.click(f'{card} [data-a="pk-pledge"]')
        pj.wait_for_selector('dialog[open] [name="rations"]', timeout=5000); settle(pj, 300)
        assert pj.input_value('dialog[open] [name="rations"]') == '1'
        assert pj.input_value('dialog[open] [name="light"]') == '2'
        assert re.search(r'Rations · besoin du groupe : 1\s+Dans ton sac : \d+', pj.inner_text('dialog[open]')), pj.inner_text('dialog[open]')
        for k, q in (('water', '0'), ('healing', '1'), ('healerkit', '0'), ('rope', '0')):
            pj.fill(f'dialog[open] [name="{k}"]', q)
        no_overflow(pj, 'j’apporte 390')
        shot(pj, 'preparer_japporte_390_fr')
        pj.click('dialog[open] [data-ok]')
        pj.wait_for_selector('dialog[open]', state='detached', timeout=5000)
        pj.wait_for_function(f"() => /Manques : 3/.test(document.querySelector('{card} [data-a=\"pk-toggle\"]')?.innerText || '')", timeout=8000)
        assert 'Tobin' in pj.inner_text(f'{card} .pk-panel .pk-who')
        v = api(pj, 'GET', f"{B}/expeditions/{e['id']}/packing")['body']
        assert v['mine'][0]['items'] == {'rations': 1, 'light': 2, 'healing': 1}, v['mine']
        # Noah : la même liste en anglais, durée 3 jours et « Crowbar »
        go(pn, f'#/c/{cid}/expeditions')
        pn.wait_for_selector(f'{card} [data-a="pk-toggle"]', timeout=10000); settle(pn, 300)
        pn.click(f'{card} [data-a="pk-toggle"]')
        pn.wait_for_selector(f'{card} [data-a="pk-setup"]', timeout=8000); settle(pn, 300)
        assert pn.locator(f'{card} [data-a="pk-pledge"]').count() == 0, 'le MJ n’est pas inscrit'
        pn.click(f'{card} [data-a="pk-setup"]')
        pn.wait_for_selector('dialog[open] [name="days"]', timeout=5000); settle(pn, 300)
        pn.fill('dialog[open] [name="days"]', '3')
        pn.fill('dialog[open] [name="custom"]', 'Crowbar')
        pn.click('dialog[open] [data-ok]')
        pn.wait_for_selector('dialog[open]', state='detached', timeout=5000)
        pn.wait_for_function(f"() => /Crowbar/.test(document.querySelector('{card} .pk-panel')?.innerText || '')", timeout=8000); settle(pn, 400)
        txt = pn.inner_text(f'{card} .pk-panel')
        assert 'Party: 1 · planned length: 3 d' in txt and '1/3' in txt, txt
        left = sorted(set(txt[max(0, m.start() - 20):m.end() + 20] for m in FRENCH.finditer(txt)))
        assert not left, left
        assert not low_contrast(pn, f'{card}'), low_contrast(pn, f'{card}')
        shot(pn, 'preparer_mj_1366_en')
        # julien suit en direct : 3 rations demandées, la ligne « Crowbar »
        pj.wait_for_function(f"() => /Crowbar/.test(document.querySelector('{card} .pk-panel')?.innerText || '')", timeout=10000); settle(pj, 400)
        assert 'durée prévue : 3 j' in pj.inner_text(f'{card} .pk-panel')
        assert not low_contrast(pj, f'{card}'), low_contrast(pj, f'{card}')
        no_overflow(pj, 'préparatifs 390')
        pj.locator(f'{card} .pk-panel').scroll_into_view_if_needed(); settle(pj, 200)
        shot(pj, 'preparer_liste_390_fr')
        clean(pn); clean(pj)
        assert_clean(pn, 'noah'); assert_clean(pj, 'julien')
    finally:
        cn.close(); cj.close()

# -*- coding: utf-8 -*-
"""2.6 (A14) modules activables par campagne et vocabulaire, contre le VRAI serveur (run.py --real).
Noah (MJ, anglais, PC 1366 puis téléphone 390) ouvre Réglages → Modules et passe la campagne en « Campagne classique » :
julien (joueur, français, téléphone 390) voit sa navigation suivre en direct (plus d'expéditions ni de disponibilités,
l'espace « Marches » devient « Monde »), le butin sans dîme, l'ancienne adresse des expéditions dit « module désactivé »
(sans bouton pour lui) et le serveur refuse une expédition (message en français pour lui, en anglais pour Noah). Noah
rallume les expéditions depuis la page « module désactivé », puis « Tout » : l'expédition d'avant revient intacte.
Enfin le vocabulaire (FR « Sorties », « Royaume », « impôt » ; EN « Outings », « tax ») change titres et libellés dans
la langue de chacun. Pas de débordement à 390 px, contraste AA, aucun mot français chez Noah."""
import datetime
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, low_contrast, nav_hrefs

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|pour|avec|Expéditions|Monde|Dîme|Réglages)\b')
TOP = 'dialog.sheet[open]:not(.out)'


def clean(p, extra=()):
    keep = ('fonts.g', 'Content Security Policy', 'status of 401') + tuple(extra)
    p.errors[:] = [e for e in p.errors if not any(k in e for k in keep)]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def no_french(p, sel, allow=('Français',)):
    """Texte visible, et aussi indications, infobulles et noms accessibles des champs."""
    txt = p.evaluate("(s) => { const r = document.querySelector(s); return r.innerText + ' ' + Array.from(r.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => [e.getAttribute('aria-label'), e.getAttribute('title'), e.getAttribute('placeholder')].filter(Boolean).join(' ')).join(' '); }", sel)
    for a in allow:
        txt = txt.replace(a, '')
    left = sorted(set(txt[max(0, m.start() - 20):m.end() + 20] for m in FRENCH.finditer(txt)))
    assert not left, left


def space_label(p):
    return p.evaluate("(document.querySelector('#tabs [data-space=\"marches\"], #rail [data-space=\"marches\"]')?.innerText || '').trim()")


@test('modules : campagne passée en classique (navigation sans Marches ni dîme, refus du serveur), réactivation, vocabulaire FR et EN', real=True)
def t_modules(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    B = f'/api/campaigns/{cid}'
    cj, pj = new_page(b, w=390, h=844, real=True, lang='fr')
    login(pj, 'julien')
    pj.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000); settle(pj, 400)
    try:
        # avant : une campagne existante ne voit rien changer (aucun réglage) ; une expédition proposée par julien
        assert 'modules' not in (api(pn, 'GET', B)['body']['settings'] or {})
        assert any('/expeditions' in h for h in nav_hrefs(pj)), 'expéditions dans la navigation au départ'
        assert space_label(pj) == 'Marches', space_label(pj)
        day = (datetime.date.today() + datetime.timedelta(days=5)).isoformat()
        e = api(pj, 'POST', f'{B}/entries', {'type': 'expedition', 'title': 'La tour engloutie', 'visibility': 'group', 'collab': True,
                'data': {'status': 'proposed', 'goal': 'Explorer la tour', 'date': day, 'max': 4, 'signups': [], 'gmApproved': False}})
        assert e['status'] == 201, e
        eid = e['body']['id']

        # Noah : Réglages → Modules (PC, anglais)
        go(pn, f'#/c/{cid}/settings/modules')
        pn.wait_for_selector('#ou-s-modules [data-a="mod-preset"][data-p="classic"]', timeout=10000); settle(pn, 500)
        sec = pn.inner_text('#ou-s-modules')
        assert 'Classic campaign' in sec and 'West Marches tools' in sec and 'Vocabulary' in sec, sec[:400]
        assert pn.get_attribute('[data-a="mod-preset"][data-p="all"]', 'aria-pressed') == 'true'
        no_french(pn, '#ou-s-modules')
        assert not low_contrast(pn, '#ou-s-modules'), low_contrast(pn, '#ou-s-modules')
        pn.locator('#ou-s-modules').scroll_into_view_if_needed(); settle(pn, 200)
        shot(pn, 'modules_reglages_1366_en')
        # « Campagne classique » : confirmation qui dit ce qui s'éteint
        pn.click('[data-a="mod-preset"][data-p="classic"]')
        pn.wait_for_selector(f'{TOP} [data-ok]', timeout=5000); settle(pn, 200)
        q = pn.inner_text(TOP)
        assert 'Expeditions' in q and 'Downtime' in q and 'deletes nothing' in q, q
        pn.click(f'{TOP} [data-ok]')
        pn.wait_for_selector(f'{TOP} [data-ok]', state='detached', timeout=5000)
        pn.wait_for_function("document.querySelector('#ou-s-modules [data-a=\"mod-preset\"][data-p=\"classic\"]')?.getAttribute('aria-pressed') === 'true'", timeout=8000)
        assert not pn.is_checked('input[data-a="mod-toggle"][data-id="expeditions"]')
        assert pn.is_disabled('input[data-a="mod-toggle"][data-id="equite"]'), 'enfant grisé avec son parent'
        assert pn.is_checked('input[data-a="mod-toggle"][data-id="butin"]')
        off = api(pn, 'GET', B)['body']['settings']['modules']['off']
        assert sorted(off) == sorted(['expeditions', 'equite', 'dispos', 'region', 'intermedes', 'dime']), off
        hn = nav_hrefs(pn)
        assert not any(h.endswith('/expeditions') or h.endswith('/dispos') or h.endswith('/intermedes') for h in hn), hn
        assert 'World' in space_label(pn), space_label(pn)

        # julien suit en direct : plus d'expéditions ni de disponibilités, l'espace s'appelle « Monde »
        pj.wait_for_function("(document.querySelector('#tabs [data-space=\"marches\"]')?.innerText || '').includes('Monde')", timeout=10000); settle(pj, 300)
        hj = nav_hrefs(pj)
        assert not any(h.endswith('/expeditions') or h.endswith('/dispos') or h.endswith('/intermedes') for h in hj), hj
        assert any(h.endswith('/carte') for h in hj), 'la carte reste'
        go(pj, f'#/c/{cid}/carte'); settle(pj, 500)
        no_overflow(pj, 'navigation classique 390')
        shot(pj, 'modules_nav_classique_390_fr')
        # tableau de bord sans module d'expéditions
        go(pj, f'#/c/{cid}'); settle(pj, 600)
        assert pj.locator('[data-w-type="expeditions"], [data-w-type="dispos"]').count() == 0
        # butin sans dîme
        go(pj, f'#/c/{cid}/butin')
        pj.wait_for_selector('.view-butin .wk-loot', timeout=10000); settle(pj, 400)
        txt = pj.inner_text('#view')
        assert 'Dîme' not in txt and 'dîme' not in txt, txt[:600]
        assert 'Butin, trésor et comptes de la compagnie.' in txt
        no_overflow(pj, 'butin sans dîme 390')
        shot(pj, 'modules_butin_sans_dime_390_fr')
        # l'ancienne adresse des expéditions : « module désactivé », sans bouton pour un joueur
        go(pj, f'#/c/{cid}/expeditions')
        pj.wait_for_selector('.mod-offpage', timeout=8000); settle(pj, 300)
        off_txt = pj.inner_text('.mod-offpage')
        assert 'Module désactivé dans cette campagne' in off_txt and '« Expéditions »' in off_txt and 'Seul le MJ' in off_txt, off_txt
        assert pj.locator('[data-a="mod-on"]').count() == 0
        assert not low_contrast(pj, '.mod-offpage'), low_contrast(pj, '.mod-offpage')
        no_overflow(pj, 'module désactivé 390')
        shot(pj, 'modules_desactive_joueur_390_fr')
        # le serveur refuse (écriture, lecture), et les listes n'ont plus d'expédition ; message dans la langue de chacun
        r = api(pj, 'POST', f'{B}/entries', {'type': 'expedition', 'title': 'Encore une', 'visibility': 'group', 'data': {'status': 'proposed'}})
        assert r['status'] == 403 and r['body']['error']['code'] == 'module_off' and r['body']['error']['module'] == 'expeditions', r
        assert 'Module « Expéditions » désactivé dans cette campagne' in r['body']['error']['message'], r
        assert api(pj, 'GET', f'{B}/entries/{eid}')['status'] == 403
        assert api(pj, 'GET', f'{B}/entries?type=expedition&limit=50')['body']['items'] == []
        rn = api(pn, 'POST', f'{B}/entries', {'type': 'expedition', 'title': 'Again', 'visibility': 'group', 'data': {'status': 'proposed'}})
        assert rn['status'] == 403 and 'The “Expeditions” module is turned off in this campaign' in rn['body']['error']['message'], rn
        clean(pj, ('status of 403',)); clean(pn, ('status of 403',))

        # Noah au téléphone : réglages des modules et page « module désactivé » avec de quoi rallumer
        pn.set_viewport_size({'width': 390, 'height': 844}); settle(pn, 300)
        go(pn, f'#/c/{cid}/settings/modules')
        pn.wait_for_selector('#ou-s-modules .mod-list', timeout=8000); settle(pn, 600)
        no_overflow(pn, 'réglages des modules 390')
        pn.locator('#ou-s-modules [data-key="m-list"]').scroll_into_view_if_needed(); settle(pn, 200)
        shot(pn, 'modules_reglages_390_en')
        go(pn, f'#/c/{cid}/expeditions')
        pn.wait_for_selector('.mod-offpage [data-a="mod-on"]', timeout=8000); settle(pn, 300)
        no_french(pn, '#view')
        no_overflow(pn, 'module désactivé MJ 390')
        shot(pn, 'modules_desactive_mj_390_en')
        pn.click('.mod-offpage [data-a="mod-on"]')
        pn.wait_for_selector('.view-expeditions [data-key="board"], .view-expeditions .mj-board', timeout=10000); settle(pn, 500)
        assert 'Again' not in pn.inner_text('#view') and 'La tour engloutie' in pn.inner_text('#view'), 'l’expédition d’avant revient intacte'
        off = api(pn, 'GET', B)['body']['settings']['modules']['off']
        assert 'expeditions' not in off and 'dispos' in off, off
        # « Tout » : tout revient (annulable ; l'expédition est là pour julien aussi)
        go(pn, f'#/c/{cid}/settings/modules')
        pn.wait_for_selector('[data-a="mod-preset"][data-p="all"]', timeout=8000); settle(pn, 300)
        pn.click('[data-a="mod-preset"][data-p="all"]')
        pn.wait_for_selector(f'{TOP} [data-ok]', timeout=5000)
        pn.click(f'{TOP} [data-ok]')
        pn.wait_for_function("document.querySelector('[data-a=\"mod-preset\"][data-p=\"all\"]')?.getAttribute('aria-pressed') === 'true'", timeout=8000)
        assert api(pn, 'GET', B)['body']['settings']['modules']['off'] == []
        pj.wait_for_function("(document.querySelector('#tabs [data-space=\"marches\"]')?.innerText || '').includes('Marches')", timeout=10000)
        assert any(h.endswith('/expeditions') for h in nav_hrefs(pj))
        got = api(pj, 'GET', f'{B}/entries/{eid}')
        assert got['status'] == 200 and got['body']['title'] == 'La tour engloutie' and got['body']['data']['goal'] == 'Explorer la tour', got
        go(pj, f'#/c/{cid}/butin')
        pj.wait_for_selector('.view-butin .wk-loot', timeout=10000); settle(pj, 400)
        assert 'Dîme de HAAG : 10 %' in pj.inner_text('.view-butin .view-h'), pj.inner_text('.view-butin .view-h')

        # vocabulaire : un mot par langue
        pn.fill('#mod-v-expeditions-fr', 'Sorties')
        pn.fill('#mod-v-space-fr', 'Royaume')
        pn.fill('#mod-v-tithe-fr', 'impôt')
        pn.fill('#mod-v-expeditions-en', 'Outings')
        pn.fill('#mod-v-tithe-en', 'tax')
        pn.click('form[data-form="mod-vocab"] button[type="submit"]')
        pn.wait_for_function("!!document.querySelector('[data-a=\"mod-vocab-reset\"]')", timeout=8000); settle(pn, 300)
        pn.locator('form[data-form="mod-vocab"]').scroll_into_view_if_needed(); settle(pn, 200)
        no_overflow(pn, 'vocabulaire 390')
        no_french(pn, '#ou-s-modules')
        shot(pn, 'modules_vocabulaire_390_en')
        v = api(pn, 'GET', B)['body']['settings']['vocab']
        assert v == {'fr': {'tithe': 'impôt', 'expeditions': 'Sorties', 'space': 'Royaume'}, 'en': {'tithe': 'tax', 'expeditions': 'Outings'}}, v
        go(pn, f'#/c/{cid}/expeditions')
        pn.wait_for_selector('.view-expeditions h1', timeout=8000); settle(pn, 300)
        assert pn.inner_text('.view-expeditions h1').strip() == 'Outings'
        go(pn, f'#/c/{cid}/settings/campagne')
        pn.wait_for_selector('#f-campTithe', timeout=8000); settle(pn, 300)
        assert 'Tax for HAAG (%)' in pn.inner_text('label[for="f-campTithe"]'), pn.inner_text('label[for="f-campTithe"]')
        # julien (français) : « Royaume » dans la barre, « Impôt de HAAG » au butin, « Sorties » en titre
        pj.wait_for_function("(document.querySelector('#tabs [data-space=\"marches\"]')?.innerText || '').includes('Royaume')", timeout=10000); settle(pj, 300)
        pj.wait_for_function("(document.querySelector('.view-butin .view-h')?.innerText || '').includes('Impôt de HAAG : 10 %')", timeout=10000)
        no_overflow(pj, 'vocabulaire butin 390')
        shot(pj, 'modules_vocabulaire_butin_390_fr')
        go(pj, f'#/c/{cid}/expeditions')
        pj.wait_for_selector('.view-expeditions h1', timeout=8000); settle(pj, 400)
        assert pj.inner_text('.view-expeditions h1').strip() == 'Sorties'
        no_overflow(pj, 'vocabulaire expéditions 390')
        shot(pj, 'modules_vocabulaire_sorties_390_fr')
        clean(pn); clean(pj)
        assert_clean(pn, 'noah'); assert_clean(pj, 'julien')
    finally:
        cn.close(); cj.close()

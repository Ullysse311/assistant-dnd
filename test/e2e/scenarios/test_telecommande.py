# -*- coding: utf-8 -*-
"""Télécommande du conteur (après la 4.3.1), contre le VRAI serveur (run.py --real). Une campagne tenue par les joueurs,
dont le MJ (« Max ») reste hors de l'appli :
1. Rémy (organisateur, français, téléphone 390 tactile) ouvre « Mener la table », crée la télécommande « Max » avec son
   QR code sur l'écran de table (PC 1366) : l'écran montre le QR code.
2. Le téléphone du conteur (390 tactile, SANS compte) ouvre le lien : le QR code quitte l'écran ; la télécommande ne
   propose que les fiches publiées au groupe (pas le lieu privé) et n'ouvre aucune autre route de l'API.
3. Le conteur annonce « Perception, DD 15 » à tous (Sarah le voit), montre un lieu publié (l'écran de table l'affiche),
   met l'écran noir puis le rallume, clôt le jet. Chaque geste est dans le journal de Rémy (temps réel).
4. Un second téléphone ouvre le même lien : « déjà tenue ». Rémy coupe la télécommande : elle s'éteint.
5. Une seconde télécommande ouverte en anglais (PC 1366) : textes 100 % anglais, puis « Hand back » : elle s'éteint.
Aucun débordement, contraste AA, cibles d'au moins 44 px au doigt, pas d'erreur de console."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, low_contrast, assert_clean

TOP = 'dialog.sheet[open]'
NAME = 'La Table du Gué'
PLACE = 'Gué des Saules'
HANDOUT = 'Lettre du passeur'
SECRET = 'Repaire caché'
FRENCH = re.compile(r'[éèêàùçôîœ«»]|\b(le|la|les|des|une|pour|avec|joueurs|campagne|jet|annoncé|réglages|télécommande)\b', re.I)
DATA = [NAME, PLACE, HANDOUT, 'Rémy', 'Julien', 'Sarah', 'Elwen', 'Ysolde', 'Max', 'Ford night']

SMALL = """(sel) => Array.from(document.querySelectorAll(`${sel} :is(button, a.btn, .seg span, summary, label.check, select, input:not([type=radio]):not([type=checkbox]))`))
  .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility === 'visible'
    && !e.closest('.sr, [hidden]') && (r.height < 43.5 || (e.matches('.iconbtn') && r.width < 43.5)); })
  .map((e) => `${e.tagName.toLowerCase()}.${String(e.className).trim().replace(/\\s+/g, '.')} « ${(e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 24)} » ${Math.round(e.getBoundingClientRect().height)} px`).slice(0, 10)"""


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) {} return { status: r.status, body: j }; }''', [method, path, body])


def clean(p):  # 401/403/404/409 : refus voulus (route fermée sans compte, télécommande prise ou éteinte)
    p.errors[:] = [e for e in p.errors if not re.search(r'status of (401|403|404|409)', e) and 'fonts.g' not in e and 'Content Security Policy' not in e]


def page_as(b, user, w, h, lang, touch=False):
    c, p = new_page(b, w=w, h=h, real=True, lang=lang, touch=touch)
    login(p, user)
    return c, p


def join(p, inviter, cid, role='player'):
    inv = api(inviter, 'POST', f'/api/campaigns/{cid}/invites', {'role': role})
    assert inv['status'] == 201, inv
    r = api(p, 'POST', f"/api/invites/{inv['body']['token']}/accept", {})
    assert r['status'] == 201, r


def english_only(text, label):
    t = text
    for n in DATA:
        t = t.replace(n, ' ')
    m = FRENCH.search(t)
    assert not m, f'{label} : français dans la version anglaise ({m.group(0)!r}) : {t[:400]}'


def checks(p, label, sel='#view, dialog.sheet[open]', targets=None):
    no_overflow(p, label)
    lc = low_contrast(p, sel)
    assert not lc, f'{label} : contraste insuffisant {lc}'
    if targets:
        small = p.evaluate(SMALL, targets)
        assert not small, f'{label} : cibles de moins de 44 px {small}'


def regie(p, B):
    return api(p, 'GET', f'{B}/regie')['body']


@test('telecommande : le MJ hors de l’appli tient un lien d’un soir sans compte (jet annoncé, fiche publiée sur la télé, écran noir), lié à un seul téléphone, coupé ou rendu', real=True)
def t_telecommande(b):
    ca, pa = page_as(b, 'julien', 1366, 900, 'fr')
    users = api(pa, 'GET', '/api/admin/users')['body']
    items = users['items'] if isinstance(users, dict) else users
    uid = {u['username']: u['id'] for u in items}
    assert api(pa, 'POST', f"/api/admin/campaign-rights/{uid['remy']}", {'confirm': True, 'maxCampaigns': 3})['status'] == 200
    ca.close()
    cr, pr = page_as(b, 'remy', 390, 844, 'fr', touch=True)
    cs, ps = page_as(b, 'sarah', 1366, 900, 'en')
    ct = cc = c2 = ce = None
    try:
        # ---- la campagne entre joueurs, deux personnages, la session du jour, des fiches publiées et une privée
        r = api(pr, 'POST', '/api/campaigns/entre-joueurs', {'name': NAME, 'mjHors': 'Max', 'settings': {'lang': 'fr'}})
        assert r['status'] == 201, r
        cid = r['body']['id']
        B = f'/api/campaigns/{cid}'
        join(ps, pr, cid)
        chars = {}
        for p, name, cls in ((pr, 'Elwen', 'wizard'), (ps, 'Ysolde', 'cleric')):
            c = api(p, 'POST', f'{B}/characters', {'name': name, 'shareGroup': 'full', 'options': {'class': cls, 'level': 1}})
            assert c['status'] == 201, c
            chars[name] = c['body']['id']
        assert api(pr, 'POST', f'{B}/sessions', {'title': 'Ford night'})['status'] == 201
        ids = {}
        for typ, title, vis in (('place', PLACE, 'group'), ('handout', HANDOUT, 'group'), ('place', SECRET, 'private')):
            e = api(pr, 'POST', f'{B}/entries', {'type': typ, 'title': title, 'body': 'Brume sur la rivière.', 'visibility': vis})
            assert e['status'] == 201, e
            ids[title] = e['body']['id']
        tvl = api(pr, 'POST', f'{B}/display-tokens', {'label': 'Salon'})
        assert tvl['status'] == 201, tvl
        ct, tv = new_page(b, w=1366, h=768, real=True, lang='fr', hash='#/tv/' + tvl['body']['token'])
        tv.wait_for_selector('.tv [data-key="tv-top"]', timeout=10000)

        # ---- 1. Rémy : « Mener la table » → Télécommande du conteur, QR code sur l'écran de table
        go(pr, f'#/c/{cid}/mener'); settle(pr, 1000)
        pr.wait_for_selector('[data-key="tjc-tlc"] [data-form="tlc-new"]', timeout=10000)
        assert 'Télécommande du conteur' in pr.inner_text('[data-key="tjc-tlc"]')
        assert pr.locator('[data-key="tjc-tlc"] [data-key="tlc-none"]').count() == 1
        pr.fill('#tlc-label', 'Max')
        pr.check('[data-form="tlc-new"] input[name="ecran"]')
        pr.click('[data-form="tlc-new"] button[type="submit"]')
        pr.wait_for_selector('[data-key="tlc-new"] .tlc-url', timeout=8000)
        url = pr.inner_text('[data-key="tlc-new"] .tlc-url').strip()
        token = url.split('#/conteur/')[1].strip()
        assert pr.locator('[data-key="tlc-new"] .tlc-qr svg').count() == 1, 'QR code du lien'
        pr.wait_for_selector('[data-key="tlc-new"] [data-a="tlc-tv-hide"]', timeout=8000)
        lst = api(pr, 'GET', f'{B}/telecommandes')['body']
        assert len(lst['items']) == 1 and lst['items'][0]['etat'] == 'attente' and lst['ecran']['shown'] is True, lst
        assert token not in str(lst), 'le jeton n’est jamais relu'
        tv.wait_for_selector('[data-key="tv-conteur"] .tv-iqqr svg', timeout=10000)
        qr_txt = tv.inner_text('[data-key="tv-conteur"]')
        assert 'Scannez pour tenir la télécommande' in qr_txt, qr_txt
        settle(tv, 400)
        checks(tv, 'écran de table : QR code de la télécommande (1366)', sel='[data-key="tv-conteur"]')
        shot(tv, 'telecommande_tv_qr_1366')
        settle(pr, 400)
        checks(pr, 'Mener la table : télécommande créée (390)', targets='[data-key="tjc-tlc"]')
        shot(pr, 'telecommande_mener_390', full_page=True)

        # ---- 2. le téléphone du conteur, sans compte
        cc, pc = new_page(b, w=390, h=844, real=True, lang='fr', touch=True, hash='#/conteur/' + token)
        pc.wait_for_selector('.tlc-r .tlc-tuiles', timeout=12000)
        tv.wait_for_selector('[data-key="tv-conteur"]', state='detached', timeout=12000)
        txt = pc.inner_text('.tlc-r')
        assert NAME in txt and 'Télécommande d’un soir' in txt and 'Ford night' in txt, txt
        assert api(pc, 'GET', B)['status'] == 401, 'aucune autre route de l’API'
        assert api(pc, 'GET', f'{B}/telecommandes')['status'] == 401
        settle(pc, 400)
        checks(pc, 'télécommande (390)', targets='.tlc-r')
        shot(pc, 'telecommande_accueil_390', full_page=True)
        pr.wait_for_selector('[data-key="tjc-tlc"] .tlc-e-liee', timeout=10000)

        # ---- 3. un jet annoncé à toute la table
        pc.click('[data-key="cr-t-jet"]')
        pc.wait_for_selector('[data-form="cr-jet"] #cr-check', timeout=8000)
        cible = pc.evaluate("() => Array.from(document.querySelectorAll('#cr-cible option')).map((o) => o.textContent)")
        assert cible[1:] == ['Elwen', 'Ysolde'], cible
        pc.select_option('#cr-cible', chars['Ysolde'])
        pc.click('[data-a="cr-quick"][data-v="skill:perception"]')
        pc.fill('#cr-dc', '15')
        settle(pc, 300)
        checks(pc, 'télécommande : demander un jet (390)', targets='.tlc-r')
        shot(pc, 'telecommande_jet_390', full_page=True)
        pc.click('[data-form="cr-jet"] button[type="submit"]')
        pc.wait_for_selector('.tlc-rjet', timeout=8000)
        assert '0 sur 1 a réussi' in pc.inner_text('.tlc-rjet'), pc.inner_text('.tlc-rjet')
        req = next(x for x in api(pr, 'GET', f'{B}/roll-requests')['body']['items'] if x['open'])
        assert req['dc'] == 15 and req['secret'] is False and [t['characterId'] for t in req['targets']] == [chars['Ysolde']], req
        assert any(x['id'] == req['id'] for x in api(ps, 'GET', f'{B}/roll-requests')['body']['items']), 'Sarah voit le jet annoncé'
        tv.wait_for_selector(f'[data-key="tjtv-{req["id"]}"]', timeout=10000)

        # ---- une fiche publiée sur la télé (jamais la privée)
        pc.click('[data-key="cr-t-doc"]')
        pc.wait_for_selector('.tlc-rdocs [data-a="cr-montrer"]', timeout=8000)
        docs = pc.inner_text('.tlc-rpanel')
        assert PLACE in docs and HANDOUT in docs and SECRET not in docs, docs
        pc.fill('#cr-q', 'gue saules')
        pc.wait_for_function("document.querySelectorAll('.tlc-rdocs [data-a=\"cr-montrer\"]').length === 1", timeout=5000)
        settle(pc, 300)
        checks(pc, 'télécommande : montrer une fiche (390)', targets='.tlc-r')
        pc.click(f'[data-a="cr-montrer"][data-id="{ids[PLACE]}"]')
        pc.wait_for_selector('[data-key="cr-tele"] [data-a="cr-retirer"]', timeout=8000)
        assert PLACE in pc.inner_text('[data-key="cr-tele"]')
        tv.wait_for_function("(t) => (document.querySelector('.tv')?.textContent || '').includes(t)", arg=PLACE, timeout=10000)
        assert regie(pr, B)['show']['id'] == ids[PLACE]
        g = api(pc, 'POST', f'/api/conteur/{token}/geste', {'appareil': pc.evaluate("JSON.parse(localStorage.getItem('gdg.conteur')).a"), 'action': 'montrer', 'entryId': ids[SECRET]})
        assert g['status'] == 404, g

        # ---- écran noir, puis rallumé ; le jet clos
        pc.click('[data-key="cr-t-noir"]')
        pc.wait_for_selector('[data-key="cr-t-noir"][aria-pressed="true"]', timeout=8000)
        assert regie(pr, B)['black'] is True
        pc.click('[data-key="cr-t-noir"]')
        pc.wait_for_selector('[data-key="cr-t-noir"][aria-pressed="false"]', timeout=8000)
        pc.click('[data-a="cr-clore"]')
        pc.wait_for_selector('.tlc-rjet-clos', timeout=8000)
        assert not next(x for x in api(pr, 'GET', f'{B}/roll-requests')['body']['items'] if x['id'] == req['id'])['open']
        settle(pc, 400)
        journal = pc.inner_text('.tlc-rjournal')
        for line in ('Jet annoncé : Perception, DD 15', f'« {PLACE} » sur la télé', 'Écran noir', 'Fin de l’écran noir', 'Jet clos : Perception', 'Ouverte sur un téléphone'):
            assert line in journal, (line, journal)
        shot(pc, 'telecommande_journal_390', full_page=True)
        # le journal de Rémy (temps réel)
        pr.wait_for_function("(t) => Array.from(document.querySelectorAll('[data-key=\"tjc-tlc\"] .tlc-journal')).some((e) => e.textContent.includes(t))", arg='Jet clos : Perception', timeout=10000)

        # ---- 4. un second téléphone : « déjà tenue » ; Rémy coupe la télécommande
        c2, p2 = new_page(b, w=390, h=844, real=True, lang='fr', touch=True, hash='#/conteur/' + token)
        p2.wait_for_selector('[data-key="cr-fin"]', timeout=10000)
        assert 'déjà tenue par un autre téléphone' in p2.inner_text('[data-key="cr-fin"]')
        checks(p2, 'télécommande déjà tenue (390)', targets='.tlc-r')
        ref = api(pr, 'GET', f'{B}/telecommandes')['body']['items'][0]['ref']
        pr.click(f'[data-a="tlc-cut"][data-ref="{ref}"]')
        pr.wait_for_selector(f'{TOP} [data-ok]', timeout=8000)
        pr.locator(f'{TOP} [data-ok]').click()
        pr.wait_for_selector(f'[data-key="tlc-{ref}"].tlc-e-eteinte', timeout=8000)
        assert 'Coupée par' in pr.inner_text(f'[data-key="tlc-{ref}"]')
        pc.reload()
        pc.wait_for_selector('[data-key="cr-fin"]', timeout=10000)
        assert 'éteinte' in pc.inner_text('[data-key="cr-fin"]')
        shot(pc, 'telecommande_eteinte_390')

        # ---- 5. une seconde télécommande, ouverte en anglais, puis rendue
        r2 = api(pr, 'POST', f'{B}/telecommandes', {'label': 'Max'})
        assert r2['status'] == 201, r2
        ce, pe = new_page(b, w=1366, h=900, real=True, lang='en', hash='#/conteur/' + r2['body']['token'])
        pe.wait_for_selector('.tlc-r .tlc-tuiles', timeout=12000)
        settle(pe, 400)
        own = pe.inner_text('.tlc-r')
        assert 'One-evening remote' in own and 'Ask for a roll' in own, own
        english_only(own, 'télécommande (anglais)')
        pe.click('[data-key="cr-t-jet"]')
        pe.wait_for_selector('[data-form="cr-jet"]', timeout=8000)
        english_only(pe.inner_text('.tlc-rpanel'), 'demander un jet (anglais)')
        checks(pe, 'télécommande (1366, en)')
        shot(pe, 'telecommande_en_1366', full_page=True)
        pe.click('[data-a="cr-rendre"]')
        pe.wait_for_selector(f'{TOP} [data-ok]', timeout=8000)
        pe.locator(f'{TOP} [data-ok]').click()
        pe.wait_for_selector('[data-key="cr-fin"]', timeout=8000)
        assert 'Remote handed back' in pe.inner_text('[data-key="cr-fin"]')
        items = api(pr, 'GET', f'{B}/telecommandes')['body']['items']
        assert all(x['etat'] == 'eteinte' for x in items) and {x['raison'] for x in items} == {'coupee', 'rendue'}, items

        for p, label in ((pr, 'remy'), (ps, 'sarah'), (tv, 'écran de table'), (pc, 'conteur'), (p2, 'second téléphone'), (pe, 'conteur (en)')):
            clean(p)
            assert_clean(p, label)
    finally:
        for c in (cr, cs, ct, cc, c2, ce):
            if c:
                c.close()

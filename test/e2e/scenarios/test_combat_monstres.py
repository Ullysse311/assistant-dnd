# -*- coding: utf-8 -*-
"""2.3 (lot « Soirée de jeu », M2) « Combat des monstres complet », contre le VRAI serveur (run.py --real).
noah (MJ, anglais, PC 1366) lance un combat avec un dragon rouge adulte, un mage et un bandit : sous la ligne du
dragon, le suivi lu dans son bloc de stats (actions légendaires avec leur coût, résistances légendaires, Recharge du
souffle, Boule de feu 1/jour, repaire) ; il dépense, rend, passe en repaire (4 au lieu de 3), lance une concentration
et la voit tomber aux dégâts ; le bandit n'a rien à suivre. julien (joueur, français, téléphone 390) ne voit rien du
suivi ni du journal secret. noah au téléphone en français : rien ne déborde. Aucun mot français chez noah en anglais,
contraste AA mesuré."""
import re
from lib import test, new_page, settle, go, shot, no_overflow, low_contrast, PASSWORD

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|pour|avec|Actions légendaires|Utiliser|repaire|prête|Nouveau jour)\b')
EXEMPT = ['Mages de Toulouse', 'Rémy', 'Mass Baf’', "Mass Baf'", 'Grimoire de la Guilde', 'Toulouse']


def french_left(p, sel='#view'):
    txt = p.evaluate("""(s) => { const r = document.querySelector(s) || document.body; return r.innerText + ' ' + Array.from(r.querySelectorAll('[aria-label],[title]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '')).join(' ') }""", sel)
    for w in EXEMPT:
        txt = txt.replace(w, ' ')
    return sorted(set(txt[max(0, m.start() - 30):m.end() + 30].replace('\n', ' ') for m in FRENCH.finditer(txt)))


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def open_as(b, user, w=390, h=844, lang='fr'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang)
    p.wait_for_selector('form[data-form="login"]')
    p.fill('#f-username', user); p.fill('#f-password', PASSWORD)
    p.click('form[data-form="login"] button[type="submit"]')
    p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=10000)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    settle(p, 400)
    return ctx, p, p.evaluate("location.hash.split('/')[2]")


def pips(p, sel):
    return p.get_attribute(sel, 'aria-label')


@test('combat des monstres : suivi du dragon (actions et résistances légendaires, Recharge, 1/jour, repaire, concentration) pour le MJ seul', real=True)
def t_monstres(b):
    cN, pN, cid = open_as(b, 'noah', w=1366, h=900, lang='en')
    cJ, pJ, _ = open_as(b, 'julien')
    B = f'/api/campaigns/{cid}'
    try:
        cur = api(pN, 'GET', f'{B}/combat')['body'].get('current')
        if cur:
            api(pN, 'POST', f"{B}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})
        cb = api(pN, 'POST', f'{B}/combats', {'name': 'Red lair', 'combatants': [
            {'kind': 'npc', 'name': 'Red Dragon', 'init': 21, 'hp': 256, 'ac': 19, 'srd': 'adult-red-dragon'},
            {'kind': 'npc', 'name': 'Court Mage', 'init': 14, 'hp': 81, 'ac': 15, 'srd': 'mage'},
            {'kind': 'npc', 'name': 'Bandit', 'init': 8, 'hp': 11, 'ac': 12}]})
        assert cb['status'] == 201, cb
        ids = {x['name']: x['id'] for x in cb['body']['order']}
        go(pN, f'#/c/{cid}/combat')
        drag = f'.so-cb:has([data-a="cb-init"][data-id="{ids["Red Dragon"]}"])'
        pN.wait_for_selector(f'{drag} .so-mon', timeout=8000); settle(pN, 500)
        box = pN.inner_text(f'{drag} .so-mon')
        for w in ('Legendary actions', 'Legendary resistances', 'Pounce', 'Fire Breath', 'ready', 'Fireball', '1/1', 'In its lair', 'New day', 'Concentration'):
            assert w in box, (w, box)
        assert pN.locator(f'.so-cb:has([data-id="{ids["Bandit"]}"]) .so-mon').count() == 0, 'rien à suivre pour le bandit'
        assert pips(pN, f'{drag} [data-key^="mon-la-"] .so-pips') == '3 of 3'
        left = french_left(pN, '.so-order'); assert not left, f'suivi EN : {left}'
        assert not low_contrast(pN, '.so-mon'), low_contrast(pN, '.so-mon')
        shot(pN, 'combat_monstres_suivi_1366_en')
        # action légendaire : Pounce (1) ; puis la rendre
        pN.click(f'{drag} [data-act="la"][data-what="Pounce"]'); settle(pN, 700)
        assert pips(pN, f'{drag} [data-key^="mon-la-"] .so-pips') == '2 of 3'
        pN.click(f'{drag} [data-act="la"][data-d="1"]'); settle(pN, 700)
        assert pips(pN, f'{drag} [data-key^="mon-la-"] .so-pips') == '3 of 3'
        # résistance légendaire, Boule de feu, souffle utilisé
        pN.click(f'{drag} [data-key^="mon-lr-"] .chip'); settle(pN, 700)
        assert pips(pN, f'{drag} [data-key^="mon-lr-"] .so-pips') == '2 of 3'
        pN.click(f'{drag} [data-act="use"][data-k="fireball"]'); settle(pN, 700)
        assert '0/1' in pN.inner_text(f'{drag} [data-act="use"][data-k="fireball"]')
        pN.click(f'{drag} [data-act="rech"][data-k="fire-breath"]'); settle(pN, 700)
        assert pN.get_attribute(f'{drag} [data-act="rech"][data-k="fire-breath"]', 'aria-pressed') == 'false'
        assert 'Recharge 5–6' in pN.inner_text(f'{drag} [data-act="rech"][data-k="fire-breath"]')
        # repaire : 4 actions, 3 résistances restantes sur 4
        pN.click(f'{drag} [data-act="lair"]'); settle(pN, 700)
        assert pips(pN, f'{drag} [data-key^="mon-la-"] .so-pips') == '4 of 4'
        assert pips(pN, f'{drag} [data-key^="mon-lr-"] .so-pips') == '3 of 4'
        # journal du MJ : lignes secrètes en anglais
        logtxt = pN.inner_text('#view')
        assert 'legendary resistance' in logtxt.lower(), logtxt[-800:]
        # concentration du mage (au choix dans ses sorts), puis 60 dégâts : DD 30, rompue
        mage = f'.so-cb:has([data-a="cb-init"][data-id="{ids["Court Mage"]}"])'
        pN.click(f'{mage} [data-a="cb-mon-conc"]')
        pN.wait_for_selector('dialog.sheet[open] select', timeout=5000)
        pN.select_option('dialog.sheet[open] select', 'Fly')
        pN.click('dialog.sheet[open] [data-ok]'); settle(pN, 800)
        assert 'Concentration: Fly' in pN.inner_text(f'{mage} .so-mon'), pN.inner_text(f'{mage} .so-mon')
        r = api(pN, 'POST', f"{B}/combats/{cb['body']['id']}/ops", {'action': 'update', 'args': {'id': ids['Court Mage'], 'damage': 60}})
        assert r['status'] == 200, r
        pN.wait_for_function(f"!document.querySelector('{mage} .so-mon')?.innerText.includes('Concentration: Fly')", timeout=8000)
        clean(pN); assert not pN.errors, pN.errors
        # julien : rien du suivi, rien du journal secret
        go(pJ, f'#/c/{cid}/combat')
        pJ.wait_for_selector('.so-order .so-cb', timeout=8000); settle(pJ, 500)
        assert pJ.locator('.so-mon').count() == 0
        jtxt = pJ.inner_text('#view').lower()
        assert 'légendaire' not in jtxt and 'fireball' not in jtxt and 'concentration' not in jtxt, jtxt[-600:]
        no_overflow(pJ, 'combat joueur 390')
        clean(pJ); assert not pJ.errors, pJ.errors
    finally:
        cN.close(); cJ.close()
    # noah au téléphone, en français : le suivi tient dans 390 px
    cP, pP, cid = open_as(b, 'noah')
    try:
        go(pP, f'#/c/{cid}/combat')
        pP.wait_for_selector('.so-mon', timeout=8000); settle(pP, 500)
        box = pP.inner_text('.so-mon')
        assert 'Actions légendaires' in box and 'Dans son repaire' in box, box
        no_overflow(pP, 'suivi MJ 390 FR')
        assert not low_contrast(pP, '.so-mon'), low_contrast(pP, '.so-mon')
        shot(pP, 'combat_monstres_suivi_390_fr')
        clean(pP); assert not pP.errors, pP.errors
    finally:
        cP.close()

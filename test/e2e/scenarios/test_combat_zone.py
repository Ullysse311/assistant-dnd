# -*- coding: utf-8 -*-
"""2.3 (lot « Soirée de jeu », M3) « Dégâts de zone en un geste », contre le VRAI serveur (run.py --real).
noah (MJ, anglais, PC 1366) lance une boule de feu sur un dragon rouge, deux bandits et Tobin depuis le bouton « Area »
du combat : un seul jet, sauvegarde de chaque créature (dragon immunisé au feu), correction d'une sauvegarde, cible
retirée, « Apply damage » ; le souffle du dragon préremplit la feuille depuis son suivi. julien (joueur, français,
téléphone 390) reçoit la sauvegarde comme une demande de jet, la lance, puis « Subir N dégâts » : sa fiche perd ces
PV, une seule fois ; noah voit qui a subi quoi. Aucun mot français chez noah, contraste AA, pas de débordement à 390."""
import re
from lib import test, new_page, settle, go, shot, no_overflow, low_contrast, PASSWORD

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|pour|avec|Dégâts|Appliquer|réussite|échec|Sauvegarde|subir)\b')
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




@test('dégâts de zone : boule de feu du MJ (sauvegardes, immunité, corrections, application), sauvegarde et dégâts subis par julien', real=True)
def t_zone(b):
    cN, pN, cid = open_as(b, 'noah', w=1366, h=900, lang='en')
    cJ, pJ, _ = open_as(b, 'julien')
    B = f'/api/campaigns/{cid}'
    try:
        cur = api(pN, 'GET', f'{B}/combat')['body'].get('current')
        if cur:
            api(pN, 'POST', f"{B}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})
        tobin = next(c['id'] for c in api(pJ, 'GET', f'{B}/characters')['body']['items'] if c.get('mine'))
        cb = api(pN, 'POST', f'{B}/combats', {'name': 'Ash cave', 'combatants': [
            {'kind': 'npc', 'name': 'Red Dragon', 'init': 21, 'hp': 256, 'ac': 19, 'srd': 'adult-red-dragon'},
            {'kind': 'npc', 'name': 'Bandit A', 'init': 12, 'hp': 60, 'ac': 12},
            {'kind': 'npc', 'name': 'Bandit B', 'init': 11, 'hp': 60, 'ac': 12}]})
        assert cb['status'] == 201, cb
        j = api(pJ, 'POST', f"{B}/combats/{cb['body']['id']}/ops", {'action': 'join', 'args': {'characterId': tobin, 'init': 15}})
        assert j['status'] == 200, j
        ids = {x['name']: x['id'] for x in j['body']['order']}
        hp0 = api(pJ, 'GET', f'{B}/characters/{tobin}')['body']['sheet']['hp']['current']
        go(pN, f'#/c/{cid}/combat')
        pN.wait_for_selector('.so-turn [data-a="zone-open"]', timeout=8000); settle(pN, 400)
        # le souffle du dragon préremplit la feuille (sauvegarde, DD, dés lus dans son bloc)
        drag = f'.so-cb:has([data-a="cb-init"][data-id="{ids["Red Dragon"]}"])'
        pN.click(f'{drag} .so-mon [data-a="zone-open"]')
        pN.wait_for_selector('dialog.sheet[open].zn-sheet', timeout=5000)
        assert pN.input_value('#zn-expr') == '17d6' and pN.input_value('#zn-ab') == 'dex' and pN.input_value('#zn-dc') == '21' and pN.input_value('#zn-type') == 'fire'
        pN.click('dialog.sheet[open] [data-close]:not(.iconbtn)'); settle(pN, 400)
        # boule de feu depuis le bouton « Area »
        pN.click('.so-turn [data-a="zone-open"]')
        pN.wait_for_selector('dialog.sheet[open].zn-sheet', timeout=5000)
        pN.fill('#zn-name', 'Fireball'); pN.fill('#zn-expr', '8d6')
        pN.select_option('#zn-type', 'fire'); pN.select_option('#zn-ab', 'dex'); pN.fill('#zn-dc', '15')
        pN.click('dialog.sheet[open] [data-zn-all="mon"]'); pN.click('dialog.sheet[open] [data-zn-all="pc"]')
        left = french_left(pN, 'dialog.sheet[open]'); assert not left, f'feuille : {left}'
        assert not low_contrast(pN), low_contrast(pN)
        shot(pN, 'zone_feuille_1366_en')
        pN.click('dialog.sheet[open] [data-ok]')
        pN.wait_for_selector('.so-zone .so-zrow', timeout=8000); settle(pN, 400)
        card = pN.inner_text('.so-zone')
        assert 'Fireball' in card and 'Dexterity' in card and 'DC 15' in card and 'immune' in card and 'save asked' in card, card
        dz = api(pN, 'GET', f'{B}/combat')['body']['current']['zones'][-1]
        total = dz['total']
        row = lambda n: next(r for r in dz['rows'] if r['name'] == n)
        assert row('Red Dragon')['dmg'] == 0
        # corriger la sauvegarde du bandit A (réussite ↔ échec), retirer le bandit B
        a_ok = row('Bandit A')['ok']
        pN.click(f'.so-zone [data-a="zone-ok"][data-id="{ids["Bandit A"]}"]'); settle(pN, 700)
        pN.click(f'.so-zone [data-a="zone-skip"][data-id="{ids["Bandit B"]}"]'); settle(pN, 700)
        assert pN.locator('.so-zone .so-zrow').count() == 2
        left = french_left(pN, '.so-zone'); assert not left, f'carte : {left}'
        assert not low_contrast(pN, '.so-zone'), low_contrast(pN, '.so-zone')
        shot(pN, 'zone_carte_1366_en')
        pN.click('.so-zone [data-a="zone-apply"]'); settle(pN, 900)
        v = api(pN, 'GET', f'{B}/combat')['body']['current']
        a_dmg = total // 2 if not a_ok else total
        hp = {c['name']: c.get('hp') for c in v['order']}
        assert hp['Bandit A']['current'] == max(0, 60 - a_dmg), (hp['Bandit A'], a_dmg, total)
        assert hp['Bandit B']['current'] == 60 and hp['Red Dragon']['current'] == 256
        assert pN.locator('.so-zone.so-zdone').count() == 1 and 'save asked' in pN.inner_text('.so-zone.so-zdone')
        # julien : la sauvegarde arrive comme une demande de jet, puis « Subir N dégâts »
        pJ.wait_for_selector('.rq-bar [data-a="rq-answer"]', timeout=8000)
        assert 'Fireball' in pJ.inner_text('.rq-bar') and 'DD 15' in pJ.inner_text('.rq-bar'), pJ.inner_text('.rq-bar')
        pJ.click('.rq-bar [data-a="rq-answer"]')
        pJ.wait_for_selector('.zn-bar [data-a="zone-take"]', timeout=8000); settle(pJ, 300)
        bar = pJ.inner_text('.zn-bar')
        m = re.search(r'Subir (\d+) dégâts', bar)
        assert m and 'Fireball' in bar and 'Dextérité' in bar and 'DD 15' in bar, bar
        due = int(m.group(1))
        assert due in (total, total // 2), (due, total)
        no_overflow(pJ, 'bandeau zone 390')
        assert not low_contrast(pJ, '.zn-bar'), low_contrast(pJ, '.zn-bar')
        shot(pJ, 'zone_bandeau_390_fr')
        pJ.click('.zn-bar [data-a="zone-take"]')
        pJ.wait_for_selector('.zn-bar', state='detached', timeout=8000)
        hp1 = api(pJ, 'GET', f'{B}/characters/{tobin}')['body']['sheet']['hp']
        assert hp1['current'] <= hp0 and hp1['current'] >= max(0, hp0 - due), (hp0, hp1, due)
        # noah voit ce que Tobin a subi
        pN.wait_for_function("() => (document.querySelector('.so-zone')?.innerText || '').includes('took') || !document.querySelector('.so-zone')", timeout=8000)
        clean(pN); clean(pJ)
        assert not pN.errors and not pJ.errors, (pN.errors, pJ.errors)
    finally:
        try:
            cur = api(pN, 'GET', f'{B}/combat')['body'].get('current')
            if cur:
                api(pN, 'POST', f"{B}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})
        except Exception:  # noqa: BLE001
            pass
        cN.close(); cJ.close()

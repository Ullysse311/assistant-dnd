# -*- coding: utf-8 -*-
"""2.4 (lot 3, M7) horloges et événements programmés, contre le VRAI serveur (run.py --real).
Noah (MJ, anglais, PC) ouvre Écran du MJ → Outils → Clocks : crée une horloge privée de 6 segments, la remplit de 2,
puis une horloge montrée à la table ; julien (français, téléphone 390) voit la carte « Horloges » de son accueil avec
la seule horloge montrée (libellé accessible « … : 1 sur 4 »). Noah la cache : la carte disparaît chez julien.
Noah programme un événement « The caravan arrives » au jour 45 (compteur), fait passer le temps jusque-là : message
« Event reached », notification dans la cloche, l'événement passe dans « Past ». Objectifs → Rappels le montre avec
sa date de jeu. Onglets sans débordement à 390 px, contraste AA, aucun mot français chez Noah."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, low_contrast

P = '[data-key="p-tools"]'
FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|pour|avec|Horloge|Montrée|Événement)\b')


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


@test('horloges : privées ou montrées à la table, remplies segment par segment ; un événement programmé prévient le MJ quand le temps l’atteint', real=True)
def t_horloges(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    B = f'/api/campaigns/{cid}'
    cj, pj = new_page(b, w=390, h=844, real=True, lang='fr')
    login(pj, 'julien')
    pj.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000); settle(pj, 400)
    try:
        # temps de jeu au compteur de jours (sans date en jeu), jour 40 à 8 h
        r = api(pn, 'PATCH', B, {'settings': {'gameDate': None, 'clock': {'day': 40, 'minute': 480}}})
        assert r['status'] == 200, r
        go(pn, f'#/c/{cid}/ecran-mj')
        pn.wait_for_selector(P, timeout=10000); settle(pn, 400)
        pn.click(f'{P} label:has(input[name="mjt-tab"][value="clocks"])'); settle(pn, 400)
        pn.wait_for_selector(f'{P} [data-key="clk-none"]', timeout=6000)
        # horloge privée de 6 segments, remplie de 2
        pn.fill(f'{P} #clk-title', 'The cultists finish the ritual')
        pn.click(f'{P} form[data-form="clk-new"] label:has(input[value="6"])')
        pn.click(f'{P} form[data-form="clk-new"] button[type="submit"]')
        row = f'{P} .clk-li:has-text("The cultists finish the ritual")'
        pn.wait_for_selector(row, timeout=6000); settle(pn, 300)
        pn.click(f'{row} [data-a="clk-step"][data-d="1"]'); pn.click(f'{row} [data-a="clk-step"][data-d="1"]')
        pn.wait_for_function("() => [...document.querySelectorAll('[data-key=\"p-tools\"] .clk-li')].some((li) => /ritual/.test(li.innerText) && /2\\/6/.test(li.innerText))", timeout=4000)
        pn.wait_for_timeout(900)
        cl = [e for e in api(pn, 'GET', f'{B}/entries?type=clock&full=1')['body']['items'] if e['title'] == 'The cultists finish the ritual'][0]
        assert cl['data'] == {'segments': 6, 'filled': 2} and cl['visibility'] == 'gm', cl
        # horloge montrée à la table
        pn.fill(f'{P} #clk-title', 'The storm draws near')
        pn.check(f'{P} form[data-form="clk-new"] input[name="shown"]')
        pn.click(f'{P} form[data-form="clk-new"] button[type="submit"]')
        row2 = f'{P} .clk-li:has-text("The storm draws near")'
        pn.wait_for_selector(row2, timeout=6000); settle(pn, 300)
        pn.click(f'{row2} [data-a="clk-step"][data-d="1"]'); pn.wait_for_timeout(900)
        assert 'shown to the table' in pn.inner_text(row2)
        assert not low_contrast(pn, P), low_contrast(pn, P)
        txt = pn.inner_text(f'{P} [data-key="mjt-clocks"]')
        left = sorted(set(txt[max(0, m.start() - 20):m.end() + 20] for m in FRENCH.finditer(txt)))
        assert not left, left
        shot(pn, 'horloges_mj_1366_en')
        # julien : la carte « Horloges » de l'accueil, avec la seule horloge montrée
        go(pj, f'#/c/{cid}')
        pj.wait_for_selector('.clk-card .clk-li', timeout=10000); settle(pj, 300)
        card = pj.inner_text('.clk-card')
        assert 'The storm draws near' in card and 'ritual' not in card, card
        assert pj.get_attribute('.clk-card svg.clk', 'aria-label') == 'The storm draws near : 1 sur 4'
        no_overflow(pj, 'accueil horloges 390')
        assert not low_contrast(pj, '.clk-card'), low_contrast(pj, '.clk-card')
        shot(pj, 'horloges_accueil_390_fr')
        # Noah la cache : la carte disparaît chez julien (temps réel)
        pn.click(f'{row2} [data-a="clk-vis"]')
        pj.wait_for_selector('.clk-card', state='detached', timeout=10000)
        # événement programmé au jour 45, 10:00
        pn.click(f'{P} [data-a="ev-new"]')
        pn.wait_for_selector('dialog[open] [name="title"]', timeout=5000); settle(pn, 300)
        assert 'Day 40' in pn.inner_text('dialog[open]')
        pn.fill('dialog[open] [name="title"]', 'The caravan arrives')
        pn.fill('dialog[open] [name="day"]', '45')
        pn.fill('dialog[open] [name="time"]', '10:00')
        pn.click('dialog[open] [data-ok]')
        pn.wait_for_selector(f'{P} .ev-list li:has-text("The caravan arrives")', timeout=6000); settle(pn, 300)
        assert re.search(r'Day 45 · 10:00 am · in 5 d 2 h', pn.inner_text(f'{P} .ev-list li:has-text("The caravan arrives")')), pn.inner_text(f'{P} [data-key="ev-sec"]')
        # le temps passe jusqu'au jour 45 à midi : message, cloche, l'événement passe dans « Past »
        api(pn, 'PATCH', B, {'settings': {'clock': {'day': 45, 'minute': 720}}})
        pn.wait_for_function("() => /Event reached: The caravan arrives/.test([...document.querySelectorAll('.toast')].map((t) => t.innerText).join(' '))", timeout=10000)
        notes = api(pn, 'GET', '/api/notifications')['body']['items']
        assert any(n['kind'] == 'game_event' and n['payload']['title'] == 'The caravan arrives' for n in notes), notes[:3]
        pn.wait_for_selector(f'{P} [data-key="ev-past"]', timeout=8000)
        assert not any(n['kind'] == 'game_event' for n in api(pj, 'GET', '/api/notifications')['body']['items']), 'julien n’est pas prévenu'
        # Objectifs → Rappels : l'événement avec sa date de jeu
        go(pn, f'#/c/{cid}/objectifs?tab=rappels')
        pn.wait_for_selector('.esp-rems li:has-text("The caravan arrives")', timeout=8000)
        assert 'Day 45' in pn.inner_text('.esp-rems li:has-text("The caravan arrives")')
        # onglets des outils au téléphone, en français : sans débordement
        go(pj, f'#/c/{cid}')
        cf, pf = new_page(b, w=390, h=844, real=True, lang='en')
        login(pf, 'noah')
        pf.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pf, 400)
        pf.evaluate("window.__GDG.i18n.setLang('fr')")
        go(pf, f'#/c/{cid}/ecran-mj')
        pf.wait_for_selector(P, timeout=10000); settle(pf, 400)
        pf.click(f'{P} label:has(input[name="mjt-tab"][value="clocks"])'); settle(pf, 400)
        pf.wait_for_selector(f'{P} .clk-li', timeout=6000)
        no_overflow(pf, 'horloges MJ 390')
        shot(pf, 'horloges_mj_390_fr')
        cf.close()
        clean(pn); clean(pj)
        assert_clean(pn, 'noah'); assert_clean(pj, 'julien')
    finally:
        cn.close(); cj.close()

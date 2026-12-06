# -*- coding: utf-8 -*-
"""2.3 (lot « Soirée de jeu », J6) jets enregistrés, contre le VRAI serveur (run.py --real).
julien (Tobin, roublard, français, téléphone 390) ouvre Dés : « Nouveau jet », suggestion « Attaque sournoise »
(formule avec le niveau de roublard, aperçu calculé), enregistre, lance (résultat en grand, détail de la formule) ;
crée « Discrétion maison » avec les puces de références ; en soirée, « Mon tour » propose ses jets ; modifier puis
supprimer. sarah (anglaise) crée un jet avec @wis : aucun mot français dans l'éditeur. Contraste AA, pas de
débordement à 390 px."""
import re
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, low_contrast, PASSWORD

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|ton|tes|pour|avec|Jet|Formule|Enregistrer|Nouveau|Gérer)\b')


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


@test('jets enregistrés : suggestion « Attaque sournoise » calculée d’après le niveau de roublard, références à toucher, lancer depuis Dés et Mon tour, modifier, supprimer', real=True)
def t_jets_enreg(b):
    cJ, pJ, cid = open_as(b, 'julien')
    cS, pS, _ = open_as(b, 'sarah', lang='en')
    cN, pN, _ = open_as(b, 'noah', w=1366, h=900, lang='en')
    B = f'/api/campaigns/{cid}'
    sess = None
    try:
        chars = api(pJ, 'GET', f'{B}/characters')['body']['items']
        tobin = next(c for c in chars if c['name'].startswith('Tobin'))
        rogue = next(c['level'] for c in tobin['sheet']['classes'] if c['id'] == 'rogue')
        n_sneak = (rogue + 1) // 2
        go(pJ, f'#/c/{cid}/des')
        pJ.wait_for_selector('[data-key="ds-saved"] [data-a="sr-new"]', timeout=8000); settle(pJ, 300)
        assert 'Aucun jet enregistré' in pJ.inner_text('[data-key="ds-saved"]')
        pJ.click('[data-key="ds-saved"] [data-a="sr-new"]')
        pJ.wait_for_selector('dialog.sr-sheet [data-sr-preset="sneak"]', timeout=5000); settle(pJ, 300)
        pJ.click('dialog.sr-sheet [data-sr-preset="sneak"]')
        assert pJ.input_value('#sr-name') == 'Attaque sournoise'
        assert pJ.input_value('#sr-expr') == '((@roublard+1)/2)d6'
        prev = pJ.inner_text('#sr-preview')
        assert f'{n_sneak}d6' in prev and 'Niveau de roublard' in prev, prev
        no_overflow(pJ, 'éditeur 390')
        assert not low_contrast(pJ, 'dialog.sheet[open]'), low_contrast(pJ, 'dialog.sheet[open]')
        shot(pJ, 'jets_enreg_editeur_390_fr')
        pJ.click('dialog.sr-sheet [data-sr-save]')
        pJ.wait_for_selector('dialog.sr-sheet', state='detached', timeout=8000)
        pJ.wait_for_selector('[data-key="ds-saved"] [data-a="sr-roll"]', timeout=8000)
        chip = pJ.inner_text('[data-key="ds-saved"] [data-a="sr-roll"]')
        assert 'Attaque sournoise' in chip and f'{n_sneak}d6' in chip, chip
        # lancer : le résultat en grand, avec la formule calculée
        pJ.click('[data-key="ds-saved"] [data-a="sr-roll"]')
        pJ.wait_for_function("() => /Attaque sournoise/.test(document.querySelector('.so-result .so-rdet')?.innerText || '')", timeout=8000)
        det = pJ.inner_text('.so-result .so-rdet')
        assert f'{n_sneak}d6' in det, det
        total = int(pJ.inner_text('.so-result .so-total').strip())
        assert n_sneak <= total <= 6 * n_sneak, total
        # un jet à soi, avec les puces de références
        pJ.click('[data-key="ds-saved"] [data-a="sr-new"]')
        pJ.wait_for_selector('dialog.sr-sheet #sr-expr', timeout=5000); settle(pJ, 200)
        pJ.fill('#sr-name', 'Discrétion maison')
        pJ.fill('#sr-expr', '1d20')
        pJ.click('dialog.sr-sheet [data-sr-ref="@dex"]')
        pJ.click('dialog.sr-sheet [data-sr-ref="@maitrise"]')
        assert pJ.input_value('#sr-expr') == '1d20+@dex+@maitrise', pJ.input_value('#sr-expr')
        assert re.search(r'1d20\+\d+ \(Dextérité \+\d, Maîtrise \+\d\)', pJ.inner_text('#sr-preview')), pJ.inner_text('#sr-preview')
        pJ.select_option('#sr-kind', 'check')
        pJ.fill('#sr-expr', '1d20+@chance')
        assert 'Référence inconnue : @chance' in pJ.inner_text('#sr-preview')
        pJ.fill('#sr-expr', '1d20+@dex+@maitrise')
        pJ.click('dialog.sr-sheet [data-sr-save]')
        pJ.wait_for_selector('dialog.sr-sheet', state='detached', timeout=8000)
        pJ.wait_for_function("() => document.querySelectorAll('[data-key=\"ds-saved\"] [data-a=\"sr-roll\"]').length === 2", timeout=8000)
        assert not low_contrast(pJ, '[data-key="ds-saved"]'), low_contrast(pJ, '[data-key="ds-saved"]')
        shot(pJ, 'jets_enreg_des_390_fr')
        # en soirée : « Mon tour » (replié hors combat) propose les jets
        for old in api(pN, 'GET', f'{B}/sessions/live')['body']['items']:
            api(pN, 'POST', f'{B}/sessions/{old["id"]}/end', {})
        sess = api(pN, 'POST', f'{B}/sessions', {'title': 'Night at the docks'})['body']['id']
        assert api(pJ, 'POST', f'{B}/sessions/{sess}/join', {'characterId': tobin['id']})['status'] == 200
        go(pJ, f'#/c/{cid}')
        pJ.wait_for_selector('[data-key="sv-turn"] summary', timeout=8000)
        pJ.click('[data-key="sv-turn"] summary')
        pJ.wait_for_selector('[data-key="sv-turn-sr"] [data-a="sr-roll"]', timeout=5000)
        assert pJ.locator('[data-key="sv-turn-sr"] [data-a="sr-roll"]').count() == 2
        pJ.click('[data-key="sv-turn-sr"] [data-a="sr-roll"] >> text=Discrétion maison')
        pJ.wait_for_function("() => /Discrétion maison/.test([...document.querySelectorAll('.toast, .dz-float, [aria-live]')].map((t) => t.innerText).join(' '))", timeout=8000)
        no_overflow(pJ, 'mon tour 390')
        # modifier puis supprimer (Dés → Gérer)
        go(pJ, f'#/c/{cid}/des')
        pJ.wait_for_selector('[data-key="ds-saved"] [data-a="sr-manage"]', timeout=8000)
        pJ.click('[data-key="ds-saved"] [data-a="sr-manage"]')
        pJ.wait_for_selector('dialog [data-sr-edit]', timeout=5000); settle(pJ, 200)
        pJ.locator('dialog [data-sr-edit]').first.click()
        pJ.wait_for_selector('dialog.sr-sheet [data-sr-del]', timeout=5000); settle(pJ, 300)
        pJ.fill('#sr-name', 'Attaque sournoise (dague)')
        pJ.click('dialog.sr-sheet [data-sr-save]')
        pJ.wait_for_function("() => /Attaque sournoise \\(dague\\)/.test(document.querySelector('[data-key=\"ds-saved\"]')?.innerText || '')", timeout=8000)
        pJ.click('[data-key="ds-saved"] [data-a="sr-manage"]')
        pJ.wait_for_selector('dialog [data-sr-edit]', timeout=5000); settle(pJ, 200)
        pJ.locator('dialog [data-sr-edit]').first.click()
        pJ.wait_for_selector('dialog.sr-sheet [data-sr-del]', timeout=5000); settle(pJ, 300)
        pJ.click('dialog.sr-sheet [data-sr-del]')
        pJ.wait_for_selector('dialog[open] .btn.danger, dialog[open] [data-ok]', timeout=5000)
        pJ.locator('dialog[open]').last.locator('button.danger, button.primary').last.click()
        pJ.wait_for_function("() => document.querySelectorAll('[data-key=\"ds-saved\"] [data-a=\"sr-roll\"]').length === 1", timeout=8000)
        # sarah (anglais) : éditeur sans un mot français
        go(pS, f'#/c/{cid}/des')
        pS.wait_for_selector('[data-key="ds-saved"] [data-a="sr-new"]', timeout=8000)
        pS.click('[data-key="ds-saved"] [data-a="sr-new"]')
        pS.wait_for_selector('dialog.sr-sheet #sr-expr', timeout=5000); settle(pS, 200)
        pS.fill('#sr-name', 'Insight check')
        pS.fill('#sr-expr', '1d20')
        pS.click('dialog.sr-sheet [data-sr-ref="@wis"]')
        assert re.search(r'1d20([+-]\d+)? \(Wisdom [+−]\d\)', pS.inner_text('#sr-preview')), pS.inner_text('#sr-preview')
        assert pS.input_value('#sr-kind') == 'check', pS.input_value('#sr-kind')  # un d20 : test deviné
        txt = pS.inner_text('dialog.sr-sheet') + ' ' + ' '.join(pS.locator('dialog.sr-sheet [placeholder], dialog.sr-sheet [title]').evaluate_all("(els) => els.map((e) => (e.getAttribute('placeholder') || '') + ' ' + (e.getAttribute('title') || ''))"))
        left = sorted(set(txt[max(0, m.start() - 20):m.end() + 20] for m in FRENCH.finditer(txt)))
        assert not left, left
        shot(pS, 'jets_enreg_editeur_390_en')
        pS.click('dialog.sr-sheet [data-sr-save]')
        pS.wait_for_selector('[data-key="ds-saved"] [data-a="sr-roll"]', timeout=8000)
        clean(pJ); clean(pS); clean(pN)
        assert_clean(pJ, 'julien'); assert_clean(pS, 'sarah'); assert_clean(pN, 'noah')
    finally:
        if sess:
            try:
                api(pN, 'POST', f'{B}/sessions/{sess}/end', {})
            except Exception:  # noqa: BLE001
                pass
        cJ.close(); cS.close(); cN.close()

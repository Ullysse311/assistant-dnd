# -*- coding: utf-8 -*-
"""2.4 (lot 3, J4) « Donner à… », contre le VRAI serveur (run.py --real).
julien (Tobin, français, téléphone 390) donne deux cordes à Mass Baf’ depuis le sac (choix du personnage, quantité, mot) :
elles quittent son sac aussitôt. remy voit le bandeau « Tobin te donne : … », accepte ; la carte « Dons » de son sac
propose « Rendre », il rend : les cordes reviennent chez Tobin. julien rembourse une dette d'un geste depuis Butin →
Dettes ; remy accepte, la dette est réglée. sarah (anglaise) reçoit un don : bandeau sans un mot français, elle refuse,
l'objet revient. Contraste AA, pas de débordement à 390 px."""
import re
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, low_contrast, PASSWORD

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|ton|tes|pour|avec|Accepter|Refuser|donne)\b')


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


def qty_of(p, B, cid_char, name):
    inv = api(p, 'GET', f'{B}/characters/{cid_char}')['body']['sheet']['inventory']
    return sum(x['qty'] for x in inv if x['name'] == name)


@test('donner à… : un objet du sac passe à un autre joueur (accepter, rendre), une dette remboursée d’un geste, refus en anglais', real=True)
def t_dons(b):
    cJ, pJ, cid = open_as(b, 'julien')
    cR, pR, _ = open_as(b, 'remy')
    cS, pS, _ = open_as(b, 'sarah', lang='en')
    B = f'/api/campaigns/{cid}'
    try:
        chars = api(pJ, 'GET', f'{B}/characters')['body']['items']
        tobin = next(c for c in chars if c['name'].startswith('Tobin') and c['mine'])
        mass = next(c for c in chars if c['name'].startswith('Mass Baf'))
        saz = next(c for c in chars if c['name'] == 'Saz')
        r = api(pJ, 'POST', f'{B}/characters/{tobin["id"]}/actions', {'action': 'itemAdd', 'args': {'id': 'corde-don', 'name': 'Corde de chanvre', 'nameEn': 'Hempen Rope', 'qty': 3, 'cat': 'gear'}})
        assert r['status'] == 200, r
        # julien : « Donner à… » depuis la rangée du sac
        go(pJ, f'#/c/{cid}/sac/{tobin["id"]}')
        pJ.wait_for_selector('[data-a="gift-item"][data-id="corde-don"]', timeout=8000); settle(pJ, 300)
        pJ.click('[data-a="gift-item"][data-id="corde-don"]')
        pJ.wait_for_selector(f'dialog[open] [data-pick="{mass["id"]}"]', timeout=5000); settle(pJ, 200)
        assert 'Donner à qui' in pJ.inner_text('dialog[open]')
        pJ.click(f'dialog[open] [data-pick="{mass["id"]}"]')
        pJ.wait_for_selector('dialog[open] [name="qty"]', timeout=5000); settle(pJ, 300)
        assert 'Le don quitte ton sac tout de suite' in pJ.inner_text('dialog[open]')
        pJ.fill('dialog[open] [name="qty"]', '2')
        pJ.fill('dialog[open] [name="note"]', 'Pour la falaise')
        no_overflow(pJ, 'donner 390')
        assert not low_contrast(pJ, 'dialog.sheet[open]'), low_contrast(pJ, 'dialog.sheet[open]')
        shot(pJ, 'dons_donner_390_fr')
        pJ.click('dialog[open] [data-ok]')
        pJ.wait_for_function("() => /en attente de sa réponse/.test([...document.querySelectorAll('.toast')].map((t) => t.innerText).join(' '))", timeout=8000)
        assert qty_of(pJ, B, tobin['id'], 'Corde de chanvre') == 1
        # la carte « Dons » du sac de julien : en attente, « Annuler » possible
        pJ.wait_for_selector('[data-key="gifts"] [data-a="gift-cancel"]', timeout=8000)
        # remy : bandeau, accepter
        go(pR, f'#/c/{cid}')
        pR.wait_for_selector('.gift-bar [data-a="gift-accept"]', timeout=10000); settle(pR, 300)
        bar = pR.inner_text('.gift-bar')
        assert 'te donne' in bar and 'Corde de chanvre' in bar and '×2' in bar and 'Pour la falaise' in bar, bar
        assert not low_contrast(pR, '.gift-bar'), low_contrast(pR, '.gift-bar')
        no_overflow(pR, 'bandeau 390')
        shot(pR, 'dons_bandeau_390_fr')
        pR.click('.gift-bar [data-a="gift-accept"]')
        pR.wait_for_selector('.gift-bar', state='detached', timeout=8000)
        assert qty_of(pR, B, mass['id'], 'Corde de chanvre') == 2
        # remy rend les cordes depuis la carte « Dons » de son sac
        go(pR, f'#/c/{cid}/sac/{mass["id"]}')
        pR.wait_for_selector('[data-key="gifts"] [data-a="gift-return"]', timeout=8000); settle(pR, 300)
        no_overflow(pR, 'sac dons 390')
        assert not low_contrast(pR, '[data-key="gifts"]'), low_contrast(pR, '[data-key="gifts"]')
        pR.click('[data-key="gifts"] [data-a="gift-return"]')
        pR.wait_for_function("() => /Rendu/.test(document.querySelector('[data-key=\"gifts\"]')?.innerText || '')", timeout=8000)
        assert qty_of(pR, B, mass['id'], 'Corde de chanvre') == 0
        assert qty_of(pJ, B, tobin['id'], 'Corde de chanvre') == 3
        # dette : julien doit 3 po à remy, il rembourse d'un geste depuis Butin → Dettes
        api(pJ, 'POST', f'{B}/characters/{tobin["id"]}/actions', {'action': 'money', 'args': {'amount': 10, 'unit': 'gp'}})
        d = api(pJ, 'POST', f'{B}/entries', {'type': 'debt', 'title': 'Tobin → Rémy', 'data': {'from': tobin['ownerId'], 'to': mass['ownerId'], 'cp': 300, 'reason': 'Chambre à l’auberge', 'settled': False}, 'visibility': 'group', 'collab': True})
        assert d['status'] == 201, d
        go(pJ, f'#/c/{cid}/butin')
        pJ.wait_for_selector('input[name="wktab"][value="debts"]', state='attached', timeout=8000)
        pJ.locator('label:has(input[name="wktab"][value="debts"])').click()
        pJ.wait_for_selector(f'[data-a="wk-debt-pay"][data-id="{d["body"]["id"]}"]', timeout=8000); settle(pJ, 200)
        pJ.click(f'[data-a="wk-debt-pay"][data-id="{d["body"]["id"]}"]')
        pJ.wait_for_selector('dialog[open] [name="amount"]', timeout=5000); settle(pJ, 300)
        assert pJ.input_value('dialog[open] [name="amount"]') == '3'
        assert 'la dette est réglée' in pJ.inner_text('dialog[open]')
        pJ.click('dialog[open] [data-ok]')
        pJ.wait_for_function("() => /en attente de sa réponse/.test([...document.querySelectorAll('.toast')].map((t) => t.innerText).join(' '))", timeout=8000)
        go(pR, f'#/c/{cid}')
        pR.wait_for_selector('.gift-bar [data-a="gift-accept"]', timeout=10000)
        assert '3 po' in pR.inner_text('.gift-bar'), pR.inner_text('.gift-bar')
        pR.click('.gift-bar [data-a="gift-accept"]')
        pR.wait_for_selector('.gift-bar', state='detached', timeout=8000)
        dd = api(pJ, 'GET', f'{B}/entries/{d["body"]["id"]}')['body']['data']
        assert dd['settled'] is True, dd
        # sarah (anglais) : un don, bandeau sans un mot français, elle refuse ; l'objet revient chez Tobin
        g = api(pJ, 'POST', f'{B}/gifts', {'characterId': tobin['id'], 'to': saz['id'], 'itemId': 'corde-don', 'qty': 1})
        assert g['status'] == 201, g
        go(pS, f'#/c/{cid}')
        pS.wait_for_selector('.gift-bar [data-a="gift-decline"]', timeout=10000); settle(pS, 300)
        txt = pS.inner_text('.gift-bar')
        assert 'gives you' in txt and 'Hempen Rope' in txt, txt
        left = sorted(set(txt[max(0, m.start() - 20):m.end() + 20] for m in FRENCH.finditer(txt)))
        assert not left, left
        shot(pS, 'dons_bandeau_390_en')
        pS.click('.gift-bar [data-a="gift-decline"]')
        pS.wait_for_selector('.gift-bar', state='detached', timeout=8000)
        assert qty_of(pJ, B, tobin['id'], 'Corde de chanvre') == 3
        clean(pJ); clean(pR); clean(pS)
        assert_clean(pJ, 'julien'); assert_clean(pR, 'remy'); assert_clean(pS, 'sarah')
    finally:
        for c in (cJ, cR, cS):
            c.close()

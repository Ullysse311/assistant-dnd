# -*- coding: utf-8 -*-
"""2.4 (lot 3, J1) intermèdes entre les sorties, contre le VRAI serveur (run.py --real).
julien (Tobin, français, téléphone 390) ouvre Marches → Intermèdes, déclare « Fabriquer » : il tape « Épée longue »,
le prix (15 po) et la durée (2 jours, règles 2024) se remplissent, l'outil requis (Outils de forgeron) est signalé ;
il envoie. Noah (MJ, anglais, PC) reçoit la notification, voit la demande dans « To review », la valide (coût proposé
7 po 5 pa) : l'épée arrive dans le sac de Tobin, la bourse baisse, la fiche a sa ligne « Intermède ». julien demande
ensuite des rumeurs ; Noah en écrit une : elle arrive chez julien. Pas de débordement à 390 px, contraste AA, aucun mot
français chez Noah."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, low_contrast

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|pour|avec|Valider|Refuser|Intermède|jours)\b')


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def gp(m):
    return m['cp'] + m['sp'] * 10 + m['ep'] * 50 + m['gp'] * 100 + m['pp'] * 1000


@test('intermèdes : le joueur déclare une fabrication (prix, durée et outil calculés), le MJ valide, l’objet arrive dans le sac ; rumeurs écrites par le MJ', real=True)
def t_intermedes(b):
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
        api(pj, 'POST', f'{B}/characters/{tobin["id"]}/actions', {'action': 'money', 'args': {'amount': 20, 'unit': 'gp'}})
        m0 = gp(api(pj, 'GET', f'{B}/characters/{tobin["id"]}')['body']['sheet']['money'])
        # julien : Marches → Intermèdes
        go(pj, f'#/c/{cid}/intermedes')
        pj.wait_for_selector('[data-key="dt-none"]', timeout=10000); settle(pj, 300)
        assert pj.is_visible('[role="tab"]:has-text("Intermèdes"), a:has-text("Intermèdes")'), 'onglet dans Marches'
        no_overflow(pj, 'intermèdes vides 390')
        pj.click('.view-h [data-a="dt-new"]')
        if pj.is_visible('dialog[open] [data-pick]') and not pj.is_visible('dialog[open] [data-pick="craft"]'):
            pj.click(f'dialog[open] [data-pick="{tobin["id"]}"]')
        pj.wait_for_selector('dialog[open] [data-pick="craft"]', timeout=5000)
        pj.click('dialog[open] [data-pick="craft"]')
        pj.wait_for_selector('dialog[open] [name="item"]', timeout=5000); settle(pj, 300)
        pj.fill('dialog[open] [name="item"]', 'Épée longue')
        pj.wait_for_function("() => document.querySelector('dialog[open] [name=\"price\"]').value === '15'", timeout=4000)
        plan = pj.inner_text('dialog[open] .dt-plan')
        assert '2 jour(s)' in plan and '7 po 5 pa' in plan and 'Outils de forgeron' in plan, plan
        assert pj.input_value('dialog[open] [name="days"]') == '2'
        pj.fill('dialog[open] [name="note"]', 'À la forge du village')
        no_overflow(pj, 'formulaire fabrication 390')
        shot(pj, 'intermedes_fabriquer_390_fr')
        pj.click('dialog[open] [data-ok]')
        pj.wait_for_selector('[data-key="dt-pending"] .dt-card:has-text("Fabriquer : Épée longue")', timeout=8000); settle(pj, 300)
        assert 'à valider' in pj.inner_text('[data-key="dt-pending"]')
        # Noah : notification, puis « To review »
        pn.wait_for_function("() => true", timeout=1000)
        notes = api(pn, 'GET', '/api/notifications')['body']['items']
        assert any(n['kind'] == 'downtime' and n['payload']['action'] == 'declared' for n in notes), notes[:3]
        go(pn, f'#/c/{cid}/intermedes')
        card = '[data-key="dt-pending"] .dt-card:has-text("Craft: Longsword")'
        pn.wait_for_selector(card, timeout=10000); settle(pn, 300)
        txt = pn.inner_text(card)
        assert 'Tobin' in txt and '2 day(s) requested' in txt and 'cost 7 gp 5 sp' in txt, txt
        pn.click(f'{card} [data-a="dt-ok"]')
        pn.wait_for_selector('dialog[open] [name="days"]', timeout=5000); settle(pn, 300)
        assert pn.input_value('dialog[open] [name="cost"]') == '7.5'
        dlg = pn.inner_text('dialog[open]')
        left = sorted(set(dlg[max(0, m.start() - 20):m.end() + 20] for m in FRENCH.finditer(dlg) if 'Épée' not in dlg[max(0, m.start() - 20):m.end() + 20] and 'forge' not in dlg[max(0, m.start() - 20):m.end() + 20]))
        assert not left, left
        pn.fill('dialog[open] [name="note"]', 'A fine blade')
        pn.click('dialog[open] [data-ok]')
        pn.wait_for_function("() => /Downtime approved: Craft: Longsword/.test([...document.querySelectorAll('.toast')].map((t) => t.innerText).join(' '))", timeout=8000)
        pn.wait_for_selector('[data-key="dt-closed"]', timeout=6000)
        # la fiche de Tobin : l'épée, la bourse, la ligne d'historique
        sh = api(pj, 'GET', f'{B}/characters/{tobin["id"]}')['body']['sheet']
        assert any(x.get('nameEn') == 'Longsword' for x in sh['inventory']), [x['name'] for x in sh['inventory']]
        assert gp(sh['money']) == m0 - 750, (gp(sh['money']), m0)
        hist = '\n'.join(x['q'] for x in api(pj, 'GET', f'{B}/characters/{tobin["id"]}/history?limit=10')['body']['items'])
        assert 'Intermède : Fabriquer : Épée longue (2 j)' in hist, hist
        pj.wait_for_selector('[data-key="dt-closed"]', timeout=8000)
        pj.click('[data-key="dt-closed"] > summary'); settle(pj, 300)
        assert 'Le MJ : A fine blade' in pj.inner_text('[data-key="dt-closed"]')
        # rumeurs : julien demande, Noah écrit, la rumeur arrive chez julien
        pj.click('.view-h [data-a="dt-new"]')
        if pj.is_visible('dialog[open] [data-pick]') and not pj.is_visible('dialog[open] [data-pick="rumors"]'):
            pj.click(f'dialog[open] [data-pick="{tobin["id"]}"]')
        pj.wait_for_selector('dialog[open] [data-pick="rumors"]', timeout=5000)
        pj.click('dialog[open] [data-pick="rumors"]')
        pj.wait_for_selector('dialog[open] [name="topic"]', timeout=5000); settle(pj, 300)
        pj.fill('dialog[open] [name="topic"]', 'La tour du marais')
        pj.fill('dialog[open] [name="days"]', '2')
        assert '2 po' in pj.inner_text('dialog[open] .dt-plan')
        pj.click('dialog[open] [data-ok]')
        pj.wait_for_selector('[data-key="dt-pending"] .dt-card:has-text("La tour du marais")', timeout=8000)
        card2 = '[data-key="dt-pending"] .dt-card:has-text("La tour du marais")'
        pn.wait_for_selector(card2, timeout=10000); settle(pn, 300)
        pn.click(f'{card2} [data-a="dt-ok"]')
        pn.wait_for_selector('dialog[open] [name="rumor1"]', timeout=5000); settle(pn, 300)
        pn.fill('dialog[open] [name="rumor1"]', 'A ferryman says the tower lights up on moonless nights.')
        pn.click('dialog[open] [data-ok]')
        pn.wait_for_function("() => /Downtime approved/.test([...document.querySelectorAll('.toast')].map((t) => t.innerText).join(' '))", timeout=8000)
        rumors = [e for e in api(pj, 'GET', f'{B}/entries?type=rumor&limit=50&full=1')['body']['items'] if 'ferryman' in e['title']]
        assert rumors and rumors[0]['ownerName'] and rumors[0]['visibility'] == 'gm', rumors
        assert not low_contrast(pj, '.dt-view'), low_contrast(pj, '.dt-view')
        no_overflow(pj, 'intermèdes 390')
        shot(pj, 'intermedes_liste_390_fr')
        assert not low_contrast(pn, '.dt-view'), low_contrast(pn, '.dt-view')
        txt = pn.inner_text('.dt-view')
        left = sorted(set(txt[max(0, m.start() - 20):m.end() + 20] for m in FRENCH.finditer(txt)))
        left = [x for x in left if not any(k in x for k in ('Épée', 'forge', 'tour du marais', 'La tour'))]
        assert not left, left
        pn.wait_for_selector('dialog[open]', state='detached', timeout=4000); settle(pn, 500)
        shot(pn, 'intermedes_mj_1366_en')
        clean(pn); clean(pj)
        assert_clean(pn, 'noah'); assert_clean(pj, 'julien')
    finally:
        cn.close(); cj.close()

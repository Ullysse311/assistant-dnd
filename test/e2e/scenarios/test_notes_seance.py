# -*- coding: utf-8 -*-
"""2.11 : notes de séance modifiables, contre le VRAI serveur (run.py --real).
Soirée en cours : remy (joueur, français, téléphone 390) corrige sa ligne du fil sur place ; pas de bouton sur la ligne
de julien. Soirée terminée : remy corrige le résumé dans la Chronologie (le résumé affiché suit, « Précédemment… »
aussi), corrige sa ligne (« modifiée »), refus d'une ligne vide ; « Corriger le résumé » depuis « Précédemment… »
ouvre l'éditeur de la Chronologie ; une modification concurrente du MJ est signalée sans perdre le texte saisi ;
l'historique garde l'ancien résumé. noah (MJ, anglais, PC 1366) corrige la ligne de remy, ne voit pas la ligne privée
de julien, aucun mot de français. Pas de débordement à 390 px, contraste AA."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, low_contrast

FRENCH = re.compile(r'[éèêàùçôîœ«»]|\b(le|la|les|des|une|est|pas|pour|avec|Corriger|Résumé|Ligne|modifiée|Enregistrer|Annuler)\b')
EXEMPT = ['Mages de Toulouse', 'Rémy', 'Mass Baf’', "Mass Baf'", 'Château-Suif', 'Maître', 'Orvil', 'Toulouse']
SUM1 = '## Résumé\n- Le troll est tombé au gué.'
SUM2 = '## Résumé\n- Le troll est tombé au gué, et son pont avec lui.'


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'status of 409' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def open_as(b, user, w=390, h=844, lang='fr'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang)
    login(p, user)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse'); settle(p, 500)
    p.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000)
    p.evaluate(f"window.__GDG.i18n.setLang('{lang}')")
    settle(p, 300)
    return ctx, p, p.evaluate("location.hash.split('/')[2]")


def french_left(p, sel='#view'):
    txt = p.evaluate("""(s) => { const r = document.querySelector(s) || document.body; return r.innerText + ' ' + Array.from(r.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('placeholder') || '')).join(' ') }""", sel)
    for w in EXEMPT:
        txt = txt.replace(w, ' ')
    return sorted(set(txt[max(0, m.start() - 30):m.end() + 30].replace('\n', ' ') for m in FRENCH.finditer(txt)))


def end_live(p, cid):
    for s in api(p, 'GET', f'/api/campaigns/{cid}/sessions/live')['body']['items']:
        api(p, 'POST', f'/api/campaigns/{cid}/sessions/{s["id"]}/end', {})


def chrono(p, cid, sid):
    go(p, f'#/c/{cid}/chronologie')
    p.wait_for_selector(f'[data-key="s-{sid}"]', timeout=12000); settle(p, 300)


def open_feed(p, sid):
    btn = f'[data-a="wk-feed"][data-id="{sid}"]'
    p.locator(btn).scroll_into_view_if_needed()
    if p.get_attribute(btn, 'aria-expanded') != 'true':
        p.click(btn)
    p.wait_for_selector(f'#feed-{sid} .wk-feed li', timeout=10000); settle(p, 300)


@test('notes de séance : remy (FR, téléphone) corrige sa ligne pendant la soirée, puis le résumé et sa ligne après ; « Précédemment… », concurrence, historique', real=True)
def t_remy(b):
    cr, pr, cid = open_as(b, 'remy')
    cj, pj, _ = open_as(b, 'julien', w=1366, h=900)
    cn, pn, _ = open_as(b, 'noah', w=1366, h=900, lang='en')
    try:
        end_live(pn, cid)
        s = api(pn, 'POST', f'/api/campaigns/{cid}/sessions', {'title': 'Soirée 12 — Le gué du troll', 'number': 12})
        assert s['status'] == 201, s
        sid = s['body']['id']
        api(pr, 'POST', f'/api/campaigns/{cid}/sessions/{sid}/join', {})
        api(pj, 'POST', f'/api/campaigns/{cid}/sessions/{sid}/join', {})
        mine = api(pr, 'POST', f'/api/campaigns/{cid}/sessions/{sid}/feed', {'body': 'Le trol est mort', 'kind': 'kill'})['body']
        theirs = api(pj, 'POST', f'/api/campaigns/{cid}/sessions/{sid}/feed', {'body': 'Julien trouve une clé rouillée', 'kind': 'clue'})['body']
        secret = api(pj, 'POST', f'/api/campaigns/{cid}/sessions/{sid}/feed', {'body': 'Je garde la clé pour moi', 'visibility': 'private'})['body']

        # ---------------------------------------------------------------- pendant la soirée : « Ce soir »
        go(pr, f'#/c/{cid}/session')
        pr.wait_for_selector(f'.so-feed [data-key="f-{mine["id"]}"]', timeout=12000); settle(pr, 300)
        assert pr.locator(f'[data-a="ns-line-edit"][data-id="{mine["id"]}"]').count() == 1, 'ma ligne se corrige'
        assert pr.locator(f'[data-a="ns-line-edit"][data-id="{theirs["id"]}"]').count() == 0, 'pas celle de julien'
        pr.click(f'[data-a="ns-line-edit"][data-id="{mine["id"]}"]')
        pr.wait_for_selector(f'#ns-{mine["id"]}', timeout=5000); settle(pr, 200)
        assert pr.evaluate('document.activeElement && document.activeElement.id') == f'ns-{mine["id"]}', 'le curseur est dans la ligne'
        assert pr.input_value(f'#ns-{mine["id"]}') == 'Le trol est mort'
        pr.fill(f'#ns-{mine["id"]}', 'Le troll est mort')
        pr.click('form[data-form="ns-line-save"] button[type="submit"]')
        pr.wait_for_selector(f'#ns-{mine["id"]}', state='detached', timeout=8000)
        pr.wait_for_function(f"""() => (document.querySelector('[data-key="f-{mine["id"]}"] .prose')?.innerText || '').includes('Le troll est mort')""", timeout=8000)
        no_overflow(pr, 'ce soir 390')
        shot(pr, 'notes-seance-ligne-soiree')

        # ---------------------------------------------------------------- fin de soirée (résumé validé), puis Chronologie
        e = api(pn, 'POST', f'/api/campaigns/{cid}/sessions/{sid}/end', {'summary': SUM1})
        assert e['status'] == 200, e
        chrono(pr, cid, sid)
        card = f'[data-key="s-{sid}"]'
        assert 'Le troll est tombé au gué.' in pr.inner_text(f'{card} .wk-recap')
        pr.click(f'[data-a="ns-sum-edit"][data-id="{sid}"]')
        ta = f'#ns-{sid}'
        pr.wait_for_selector(ta, timeout=5000); settle(pr, 200)
        assert pr.input_value(ta) == SUM1
        hint = pr.inner_text(f'{card} .ns-form .hint')
        assert 'historique' in hint and 'Chronologie' in hint, hint
        assert pr.locator(f'{card} .ns-form a[href*="{sid}"]').count() == 1, 'lien vers l’historique de la soirée'
        assert not low_contrast(pr), low_contrast(pr)
        no_overflow(pr, 'chronologie éditeur 390')
        shot(pr, 'notes-seance-resume-edition')
        pr.fill(ta, SUM2)
        pr.click(f'{card} form[data-form="ns-sum-save"] button[type="submit"]')
        pr.wait_for_selector(ta, state='detached', timeout=8000)
        pr.wait_for_function(f"""() => (document.querySelector('[data-key="s-{sid}"] .wk-recap')?.innerText || '').includes('son pont avec lui')""", timeout=8000)
        prev = pr.inner_text('[data-key="prev"]')
        assert 'son pont avec lui' in prev, 'Précédemment… en tête de la Chronologie suit la correction'

        # ligne du fil après la soirée : vide refusé, puis corrigée et marquée « modifiée »
        open_feed(pr, sid)
        assert pr.locator(f'#feed-{sid} [data-a="ns-line-edit"]').count() == 1, 'seule ma ligne a le bouton'
        assert pr.locator(f'[data-key="f-{secret["id"]}"]').count() == 0, 'la ligne privée de julien reste cachée'
        pr.click(f'[data-a="ns-line-edit"][data-id="{mine["id"]}"]')
        pr.wait_for_selector(f'#ns-{mine["id"]}', timeout=5000)
        pr.fill(f'#ns-{mine["id"]}', '   ')
        pr.click(f'#feed-{sid} form[data-form="ns-line-save"] button[type="submit"]')
        pr.wait_for_selector(f'#feed-{sid} .ns-form [role="alert"]', timeout=5000)
        assert 'vide' in pr.inner_text(f'#feed-{sid} .ns-form [role="alert"]')
        pr.fill(f'#ns-{mine["id"]}', 'Le troll est mort (flèche de Mass Baf’ dans l’œil)')
        pr.click(f'#feed-{sid} form[data-form="ns-line-save"] button[type="submit"]')
        pr.wait_for_selector(f'#ns-{mine["id"]}', state='detached', timeout=8000)
        pr.wait_for_function(f"""() => (document.querySelector('[data-key="f-{mine["id"]}"]')?.innerText || '').includes('dans l’œil')""", timeout=8000)
        assert 'modifiée' in pr.inner_text(f'[data-key="f-{mine["id"]}"]')
        assert 'modifiée' not in pr.inner_text(f'[data-key="f-{theirs["id"]}"]')
        no_overflow(pr, 'chronologie fil 390')
        shot(pr, 'notes-seance-fil-corrige')

        # « Précédemment… » montre la correction et mène à l'éditeur de la Chronologie
        go(pr, f'#/c/{cid}/session/brief')
        pr.wait_for_selector('[data-key="blast"] [data-key="fix-recap"]', timeout=12000); settle(pr, 300)
        assert 'son pont avec lui' in pr.inner_text('[data-key="blast"]')
        pr.click('[data-key="blast"] [data-key="fix-recap"]')
        pr.wait_for_selector(ta, timeout=12000); settle(pr, 300)
        assert pr.evaluate("location.hash").find('chronologie') > 0
        assert pr.evaluate('document.activeElement && document.activeElement.id') == f'ns-{sid}', 'l’éditeur s’ouvre, curseur dedans'

        # concurrence : le MJ corrige pendant que remy écrit ; le texte de remy reste là, avec un message ; un second
        # « Enregistrer » remplace la version du MJ (gardée dans l'historique)
        cur = api(pn, 'GET', f'/api/campaigns/{cid}/entries/{sid}')['body']
        assert api(pn, 'PATCH', f'/api/campaigns/{cid}/entries/{sid}', {'body': SUM2 + '\n- (MJ) Le gué est désormais sûr.', 'ifVersion': cur['version']})['status'] == 200
        settle(pr, 800)
        pr.fill(ta, SUM2 + '\n- Mass Baf’ garde une dent du troll.')
        save = f'[data-key="s-{sid}"] form[data-form="ns-sum-save"] button[type="submit"]'
        pr.click(save)
        pr.wait_for_selector(f'[data-key="s-{sid}"] .ns-form [role="alert"]', timeout=8000)
        assert 'pendant que tu écrivais' in pr.inner_text(f'[data-key="s-{sid}"] .ns-form [role="alert"]')
        assert 'garde une dent' in pr.input_value(ta), 'le texte saisi est gardé'
        no_overflow(pr, 'conflit 390')
        shot(pr, 'notes-seance-conflit')
        pr.click(save)
        pr.wait_for_selector(ta, state='detached', timeout=8000)
        pr.wait_for_function(f"""() => (document.querySelector('[data-key="s-{sid}"] .wk-recap')?.innerText || '').includes('garde une dent')""", timeout=8000)
        assert 'désormais sûr' not in pr.inner_text(f'[data-key="s-{sid}"] .wk-recap')

        # historique : l'ancien résumé reste lisible
        go(pr, f'#/c/{cid}/wiki/{sid}')
        pr.wait_for_selector('[data-a="wk-history"]', timeout=12000); settle(pr, 300)
        pr.click('[data-a="wk-history"]')
        pr.wait_for_selector('.wk-histsheet .wk-hist', timeout=8000); settle(pr, 300)
        assert pr.locator('.wk-histsheet .wk-hist li, .wk-histsheet .wk-hist [data-a]').count() >= 3, 'plusieurs versions'
        clean(pr)
        assert_clean(pr, 'notes de séance remy')
    finally:
        for c in (cr, cj, cn):
            c.close()


@test('notes de séance : noah (MJ, EN, PC) corrige la ligne d’un joueur, pas de ligne privée, tout en anglais', real=True)
def t_noah(b):
    cn, pn, cid = open_as(b, 'noah', w=1366, h=900, lang='en')
    cj, pj, _ = open_as(b, 'julien', w=1366, h=900)
    try:
        end_live(pn, cid)
        sid = api(pn, 'POST', f'/api/campaigns/{cid}/sessions', {'title': 'Session 13 — The ford', 'number': 13})['body']['id']
        api(pj, 'POST', f'/api/campaigns/{cid}/sessions/{sid}/join', {})
        line = api(pj, 'POST', f'/api/campaigns/{cid}/sessions/{sid}/feed', {'body': 'We crossed the ford at dawn', 'kind': 'note'})['body']
        secret = api(pj, 'POST', f'/api/campaigns/{cid}/sessions/{sid}/feed', {'body': 'I pocket the silver key', 'visibility': 'private'})['body']
        assert api(pn, 'POST', f'/api/campaigns/{cid}/sessions/{sid}/end', {'summary': '## Summary\n- The party crossed the ford.'})['status'] == 200
        chrono(pn, cid, sid)
        card = f'[data-key="s-{sid}"]'
        assert 'Correct the summary' in pn.inner_text(card)
        open_feed(pn, sid)
        assert pn.locator(f'[data-a="ns-line-edit"][data-id="{line["id"]}"]').count() == 1, 'le MJ corrige les lignes du groupe'
        assert pn.locator(f'[data-key="f-{secret["id"]}"]').count() == 0
        pn.click(f'[data-a="ns-line-edit"][data-id="{line["id"]}"]')
        pn.wait_for_selector(f'#ns-{line["id"]}', timeout=5000); settle(pn, 200)
        left = french_left(pn, card); assert not left, f'chronologie en anglais : {left}'
        pn.fill(f'#ns-{line["id"]}', 'We crossed the ford at dawn, soaked to the bone')
        pn.click(f'#feed-{sid} form[data-form="ns-line-save"] button[type="submit"]')
        pn.wait_for_selector(f'#ns-{line["id"]}', state='detached', timeout=8000)
        pn.wait_for_function(f"""() => (document.querySelector('[data-key="f-{line["id"]}"]')?.innerText || '').includes('soaked')""", timeout=8000)
        assert 'edited' in pn.inner_text(f'[data-key="f-{line["id"]}"]')
        # la ligne corrigée par le MJ, relue par julien
        got = api(pj, 'GET', f'/api/campaigns/{cid}/sessions/{sid}/feed')['body']['items']
        assert any(x['id'] == line['id'] and 'soaked' in x['body'] for x in got)
        pn.click(f'[data-a="ns-sum-edit"][data-id="{sid}"]')
        pn.wait_for_selector(f'#ns-{sid}', timeout=5000); settle(pn, 200)
        left = french_left(pn, card); assert not left, f'éditeur du résumé en anglais : {left}'
        assert not low_contrast(pn), low_contrast(pn)
        no_overflow(pn, 'chronologie 1366')
        shot(pn, 'notes-seance-mj-en')
        clean(pn)
        assert_clean(pn, 'notes de séance noah')
    finally:
        for c in (cn, cj):
            c.close()

# -*- coding: utf-8 -*-
"""2.3 (lot « Soirée de jeu », M1) « Demander un jet », contre le VRAI serveur (run.py --real).
noah (MJ, anglais, PC 1366) demande un jet de Perception au groupe depuis l'écran du MJ (jet courant d'un geste, DD
montré) ; julien (joueur, français, téléphone 390) voit le bandeau et lance avec les dés de l'appli ; sarah (anglais,
vrais dés) saisit son dé ; noah suit les réponses en direct, lance pour le joueur absent, clôt ; demande secrète à DD
caché (le jet ne part qu'au MJ) ; « Qui remarque ? » ; le mode Soirée du MJ montre les demandes. Aucun mot français
chez noah, contraste AA mesuré, pas de débordement à 390 px."""
import re
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, low_contrast, set_prefs, PASSWORD

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|ton|tes|pour|avec|Demander|Jet|Réponses|réussite|échec|Clore|remarque)\b')
EXEMPT = ['Mages de Toulouse', 'Rémy', 'Mass Baf’', "Mass Baf'", 'Grimoire de la Guilde', 'Toulouse']


def french_left(p, sel='#view'):
    txt = p.evaluate("""(s) => { const r = document.querySelector(s) || document.body; return r.innerText + ' ' + Array.from(r.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('placeholder') || '')).join(' ') + ' ' + Array.from(document.querySelectorAll('dialog[open], .toast')).map((d) => d.innerText).join(' ') }""", sel)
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


def toasts(p):
    return ' '.join(p.locator('.toast').all_inner_texts())


@test('demander un jet : le MJ (noah, EN, PC) demande Perception, julien (FR, 390) et sarah (vrais dés) répondent, suivi en direct, lancer pour un absent, clôture', real=True)
def t_jets(b):
    cN, pN, cid = open_as(b, 'noah', w=1366, h=900, lang='en')
    cJ, pJ, _ = open_as(b, 'julien')
    cS, pS, _ = open_as(b, 'sarah', lang='en')
    B = f'/api/campaigns/{cid}'
    try:
        set_prefs(pS, dice='physical')
        go(pN, f'#/c/{cid}/ecran-mj')
        pN.wait_for_selector('.mj-p-rolls [data-a="rq-ask"]', timeout=8000)
        assert 'No roll requests right now' in pN.inner_text('.mj-p-rolls')
        # jet courant d'un geste : la feuille s'ouvre sur Perception, le groupe du soir coché, le DD prend le focus
        pN.click('.mj-p-rolls .rq-quick [data-check="skill:perception"]')
        pN.wait_for_selector('dialog.sheet[open].rq-sheet', timeout=5000)
        assert pN.input_value('#rq-check') == 'skill:perception'
        names = pN.locator('dialog.sheet[open] input[name="rq-pc"]:checked').count()
        assert names == 3, names
        pN.fill('#rq-dc', '12')
        assert pN.is_checked('dialog.sheet[open] [name="showDc"]'), 'le DD saisi se montre par défaut'
        left = french_left(pN, 'dialog.sheet[open]'); assert not left, f'feuille : {left}'
        assert not low_contrast(pN), low_contrast(pN)
        shot(pN, 'jets_mj_feuille_1366_en')
        pN.click('dialog.sheet[open] [data-ok]')
        pN.wait_for_selector('.mj-p-rolls .rq-item', timeout=5000)
        assert 'Perception asked of' in toasts(pN), toasts(pN)
        assert 'Answers: 0 of 3' in pN.inner_text('.mj-p-rolls .rq-item')
        # julien : le bandeau arrive en temps réel, « Lancer » avec les dés de l'appli
        pJ.wait_for_selector('.rq-bar [data-a="rq-answer"]', timeout=8000)
        bar = pJ.inner_text('.rq-bar')
        assert 'Le MJ demande' in bar and 'Perception' in bar and 'DD 12' in bar, bar
        no_overflow(pJ, 'bandeau 390')
        assert not low_contrast(pJ, '.rq-bar'), low_contrast(pJ, '.rq-bar')
        shot(pJ, 'jets_bandeau_390_fr')
        pJ.click('.rq-bar [data-a="rq-answer"]')
        pJ.wait_for_function("() => /Perception \\(Tobin[^)]*\\) : \\d+, (réussite|échec)/.test([...document.querySelectorAll('.toast')].map((t) => t.innerText).join(' '))", timeout=8000)
        pJ.wait_for_selector('.rq-bar', state='detached', timeout=5000)
        # noah voit la réponse sans recharger
        pN.wait_for_function("() => (document.querySelector('.mj-p-rolls .rq-item')?.innerText || '').includes('Answers: 1 of 3')", timeout=8000)
        row = pN.inner_text('.mj-p-rolls [data-key^="rqa-"].rq-done')
        assert 'Tobin' in row and re.search(r'(success|failure)', row), row
        # sarah : vrais dés, « J'ai lancé… », saisie du d20 (la fiche ajoute ses bonus)
        pS.wait_for_selector('.rq-bar [data-a="rq-answer"]', timeout=8000)
        assert 'I rolled' in pS.inner_text('.rq-bar [data-a="rq-answer"]')
        pS.click('.rq-bar [data-a="rq-answer"]')
        pS.wait_for_selector('dialog.sheet[open].sv-given input[name="g0"]', timeout=5000)
        pS.fill('dialog.sheet[open].sv-given input[name="g0"]', '15')
        pS.click('dialog.sheet[open].sv-given [data-ok]')
        pS.wait_for_function("() => /Perception \\(Saz[^)]*\\): \\d+, (success|failure)/.test([...document.querySelectorAll('.toast')].map((t) => t.innerText).join(' '))", timeout=8000)
        pN.wait_for_function("() => (document.querySelector('.mj-p-rolls .rq-item')?.innerText || '').includes('Answers: 2 of 3')", timeout=8000)
        assert 'die: 15' in pN.inner_text('.mj-p-rolls .rq-item'), pN.inner_text('.mj-p-rolls .rq-item')
        # rémy n'est pas là : le MJ lance pour lui
        pN.click('.mj-p-rolls [data-a="rq-gmroll"]')
        pN.wait_for_function("() => (document.querySelector('.mj-p-rolls .rq-item')?.innerText || '').includes('Answers: 3 of 3')", timeout=8000)
        assert re.search(r'successes: \d, failures: \d', pN.inner_text('.mj-p-rolls .rq-item'))
        assert not french_left(pN, '.mj-p-rolls'), french_left(pN, '.mj-p-rolls')  # le reste de l'écran porte des notes de démo en français
        assert not low_contrast(pN), low_contrast(pN)
        shot(pN, 'jets_mj_reponses_1366_en')
        # les jets sont publics : l'historique de julien montre celui de sarah
        assert any('Perception' in (d.get('label') or '') and d.get('userId') != pJ.evaluate('window.__GDG.app.me.id') for d in api(pJ, 'GET', f'{B}/dice?limit=10')['body']['items'])
        pN.click('.mj-p-rolls [data-a="rq-close"]')
        pN.wait_for_function("() => (document.querySelector('.mj-p-rolls .rq-item')?.innerText || '').includes('Closed')", timeout=5000)
        clean(pN); clean(pJ); clean(pS)
        assert_clean(pN, 'noah'); assert_clean(pJ, 'julien'); assert_clean(pS, 'sarah')
    finally:
        try:
            set_prefs(pS, dice='app')
        except Exception:  # noqa: BLE001
            pass
        cN.close(); cJ.close(); cS.close()


@test('demander un jet : secret à DD caché (le jet ne part qu’au MJ), « Qui remarque ? », mode Soirée du MJ', real=True)
def t_jets_secret(b):
    cN, pN, cid = open_as(b, 'noah', w=1366, h=900, lang='en')
    cJ, pJ, _ = open_as(b, 'julien')
    B = f'/api/campaigns/{cid}'
    sess = None
    try:
        tobin = next(c['id'] for c in api(pJ, 'GET', f'{B}/characters')['body']['items'] if c.get('mine'))
        go(pN, f'#/c/{cid}/ecran-mj')
        pN.wait_for_selector('.mj-p-rolls [data-a="rq-ask"]', timeout=8000)
        pN.click('.mj-p-rolls .rq-gmh [data-a="rq-ask"]')
        pN.wait_for_selector('dialog.sheet[open].rq-sheet', timeout=5000)
        pN.select_option('#rq-check', 'skill:stealth')
        for box in pN.locator('dialog.sheet[open] input[name="rq-pc"]').all():
            if box.get_attribute('value') != tobin:
                box.uncheck()
        pN.fill('#rq-dc', '14')
        pN.uncheck('dialog.sheet[open] [name="showDc"]')
        pN.check('dialog.sheet[open] [name="secret"]')
        pN.click('dialog.sheet[open] .seg label:has(input[value="dis"])')
        pN.fill('#rq-note', 'The floorboards creak')
        pN.click('dialog.sheet[open] [data-ok]')
        pN.wait_for_selector('.mj-p-rolls .rq-item .pill.warn', timeout=5000)
        item = pN.inner_text('.mj-p-rolls .rq-item')
        assert 'DC 14' in item and 'secret' in item and 'Disadvantage' in item and 'Answers: 0 of 1' in item, item
        # julien : ni le DD ni la réussite ; désavantage et précision du MJ affichés
        pJ.wait_for_selector('.rq-bar', timeout=8000)
        bar = pJ.inner_text('.rq-bar')
        assert 'Discrétion' in bar and 'secret' in bar and 'Désavantage' in bar and 'The floorboards creak' in bar and 'DD' not in bar, bar
        pJ.click('.rq-bar [data-a="rq-answer"]')
        pJ.wait_for_function("() => /envoyé au MJ seulement/.test([...document.querySelectorAll('.toast')].map((t) => t.innerText).join(' '))", timeout=8000)
        pN.wait_for_function("() => (document.querySelector('.mj-p-rolls .rq-item')?.innerText || '').includes('Answers: 1 of 1')", timeout=8000)
        # le jet secret n'est pas dans l'historique de la table
        cR, pR, _ = open_as(b, 'remy')
        try:
            assert not any('Stealth' in (d.get('label') or '') or 'Discrétion' in (d.get('label') or '') for d in api(pR, 'GET', f'{B}/dice?limit=20')['body']['items'])
        finally:
            cR.close()
        pN.click('.mj-p-rolls [data-a="rq-close"]')
        # « Qui remarque ? » : Perception passive du groupe du soir contre un DD, rien n'est envoyé
        pN.click('.mj-p-rolls .rq-notice > summary')
        pN.fill('#rq-ndc', '13')
        pN.click('.rq-noticef button[type="submit"]')
        pN.wait_for_selector('.rq-notice-out li', timeout=5000)
        rows = pN.locator('.rq-notice-out li').all_inner_texts()
        assert len(rows) == 3 and all(re.search(r'notices|doesn’t notice|sheet hidden', r) for r in rows), rows
        assert pN.locator('.rq-notice [data-a="rq-ask"][data-check="skill:perception"]').count() == 1
        assert not french_left(pN, '.mj-p-rolls'), french_left(pN, '.mj-p-rolls')  # le reste de l'écran porte des notes de démo en français
        shot(pN, 'jets_qui_remarque_1366_en')
        # mode Soirée du MJ : les demandes à portée de main
        sess = api(pN, 'POST', f'{B}/sessions', {'title': 'Night at the docks'})['body']['id']
        go(pN, f'#/c/{cid}')
        pN.wait_for_selector('[data-key="sv-moment"] [data-a="sv-mode"][data-to="soir"]', timeout=8000)
        pN.click('[data-key="sv-moment"] [data-a="sv-mode"][data-to="soir"]')
        pN.wait_for_selector('[data-key="sv-gm"] .sv-rq [data-a="rq-ask"]', timeout=8000)
        assert 'Stealth' in pN.inner_text('[data-key="sv-gm"] .sv-rq')
        assert not french_left(pN, '.mj-p-rolls'), french_left(pN, '.mj-p-rolls')  # le reste de l'écran porte des notes de démo en français
        assert not low_contrast(pN), low_contrast(pN)
        clean(pN); clean(pJ)
        assert_clean(pN, 'noah'); assert_clean(pJ, 'julien')
    finally:
        if sess:
            try:
                api(pN, 'POST', f'{B}/sessions/{sess}/end', {})
                pN.evaluate("localStorage.clear()")
            except Exception:  # noqa: BLE001
                pass
        cN.close(); cJ.close()

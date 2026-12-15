# -*- coding: utf-8 -*-
"""4.3 (Bureau des scribes) : écran Travaux, contre le VRAI serveur (run.py --real).
Julien (joueur, français, PC 1366) ouvre Plus → Travaux : la carte « Rien ne part tout seul » et les deux compétences
Claude à télécharger, puis il demande la traduction d'une page commune. Le Claude de Sarah prend le travail et rend sa
proposition (mêmes services que le connecteur). Sarah (joueuse, anglais, téléphone 390) relit la proposition
(différences), puis l'accepte : la traduction est posée, l'original ne change pas. Anglais sans mot français, pas de
débordement à 390 ni à 1366 px, contraste AA, cibles d'au moins 44 px, aucune erreur console."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, low_contrast

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|ton|tes|pour|avec|Travaux|Demander|Accepter|Refuser|Relire)\b')
EXEMPT = ['Mages de Toulouse', 'Rémy', 'Grimoire de la Guilde', 'Toulouse', 'Brann le passeur', 'Le passeur du gué', 'Julien']
PAGE = 'Brann le passeur'


def french_left(p, sel):
    txt = p.evaluate("""(s) => { const r = document.querySelector(s) || document.body; return r.innerText + ' ' + Array.from(r.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('placeholder') || '')).join(' ') }""", sel)
    for w in EXEMPT:
        txt = txt.replace(w, ' ')
    return sorted(set(txt[max(0, m.start() - 30):m.end() + 30].replace('\n', ' ') for m in FRENCH.finditer(txt)))


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, type: r.headers.get('content-type'), body: j }; }""", [method, path, body])


def small_targets(p, sel):
    """Boutons et liens de l'écran plus petits que 44 px de haut (cibles tactiles)."""
    return p.evaluate("""(s) => Array.from(document.querySelectorAll(s)).filter((e) => e.offsetParent !== null)
      .map((e) => [e.innerText.trim().slice(0, 30), Math.round(e.getBoundingClientRect().height)]).filter(([, h]) => h < 44)""", sel)


def page_as(b, user, w, h, lang):
    c, p = new_page(b, w=w, h=h, real=True, lang=lang)
    login(p, user)
    return c, p


@test('travaux d’écriture : demander, le Claude d’un membre rend, relire les différences et accepter', real=True)
def t_travaux(b):
    cJ, pJ = page_as(b, 'julien', 1366, 900, 'fr')
    cS, pS = page_as(b, 'sarah', 390, 844, 'en')
    try:
        camps = api(pJ, 'GET', '/api/campaigns')['body']
        items = camps['items'] if isinstance(camps, dict) else camps
        cid = next(c['id'] for c in items if c['name'] == 'Mages de Toulouse')
        B = f'/api/campaigns/{cid}'
        page = api(pJ, 'POST', f'{B}/entries', {'type': 'npc', 'title': PAGE, 'body': 'Le passeur du gué, bourru mais honnête.\nIl ne traverse jamais la nuit.', 'visibility': 'group', 'collab': True, 'lang': 'fr'})['body']
        # Julien (PC, français) : l'écran, la carte d'honnêteté et les compétences
        go(pJ, f'#/c/{cid}/travaux')
        pJ.wait_for_selector('[data-key="honest"]', timeout=10000); settle(pJ, 300)
        honest = pJ.inner_text('[data-key="honest"]')
        assert 'Rien ne part tout seul' in honest and 'fais les travaux du Grimoire' in honest, honest
        assert pJ.locator('[data-key="honest"] a[href^="/api/help/skills/jobs?lang=fr"]').count() == 1
        assert pJ.locator('[data-key="honest"] a[href^="/api/help/skills/turn?lang=fr"]').count() == 1
        z = api(pJ, 'GET', '/api/help/skills/jobs?lang=fr')
        assert z['status'] == 200 and 'zip' in (z['type'] or ''), z
        # demander la traduction de la page commune
        pJ.check('[data-form="trv-ask"] input[value="translate"]', force=True)
        pJ.wait_for_selector('#trv-page', timeout=8000); settle(pJ, 300)
        pJ.select_option('#trv-page', page['id'])
        no_overflow(pJ, 'travaux 1366')
        assert not low_contrast(pJ), low_contrast(pJ)
        shot(pJ, 'travaux_demander_1366_fr')
        pJ.click('[data-form="trv-ask"] button[type="submit"]')
        pJ.wait_for_function("() => /Demandé/.test([...document.querySelectorAll('.toast')].map((t) => t.innerText).join(' '))", timeout=8000)
        pJ.wait_for_selector('[data-key="sec-queue"]', timeout=8000); settle(pJ, 300)
        assert PAGE in pJ.inner_text('[data-key="sec-queue"]')
        job = next(j for j in api(pJ, 'GET', f'{B}/scribes')['body']['items'] if j['entryId'] == page['id'])
        assert job['status'] == 'pending' and job['lang'] == 'en', job
        # le Claude de Sarah prend le travail et rend sa proposition (services du connecteur)
        t = api(pS, 'POST', f'{B}/scribes/{job["id"]}/take', {})
        assert t['status'] == 200 and 'Le passeur du gué' in t['body']['context']['original']['body'], t
        r = api(pS, 'POST', f'{B}/scribes/{job["id"]}/proposal', {'title': 'Brann the ferryman', 'body': 'The ford ferryman, gruff but honest.\nHe never crosses at night.'})
        assert r['status'] == 200 and r['body']['status'] == 'proposed', r
        # Sarah (téléphone, anglais) : relire et accepter
        go(pS, f'#/c/{cid}/travaux')
        pS.wait_for_selector('[data-key="sec-review"]', timeout=10000); settle(pS, 300)
        pS.click('[data-key="sec-review"] [data-a="trv-open"]')
        pS.wait_for_selector('.trv-detail .wk-diff', timeout=8000); settle(pS, 400)
        det = pS.inner_text('.trv-detail')
        assert 'Brann the ferryman' in det and 'He never crosses at night.' in det and 'Translation: what changes' in det, det
        assert not french_left(pS, '#view'), french_left(pS, '#view')
        no_overflow(pS, 'travaux relire 390')
        assert not low_contrast(pS), low_contrast(pS)
        assert not small_targets(pS, '#view .trv-btns .btn, #view .trv-skills .btn'), small_targets(pS, '#view .trv-btns .btn, #view .trv-skills .btn')
        # la capture montre la proposition et ses différences (le haut de l'écran est déjà vérifié ci-dessus)
        pS.evaluate("document.querySelector('.trv-detail').scrollIntoView({ block: 'start' })"); settle(pS, 200)
        shot(pS, 'travaux_relire_390_en')
        pS.click('.trv-detail [data-a="trv-accept"]')
        pS.wait_for_function("() => /the page is up to date/.test([...document.querySelectorAll('.toast')].map((t) => t.innerText).join(' '))", timeout=8000)
        e = api(pS, 'GET', f'{B}/entries/{page["id"]}')['body']
        assert e['trad']['lang'] == 'en' and e['trad']['title'] == 'Brann the ferryman', e.get('trad')
        assert e['title'] == PAGE and 'bourru' in e['body'], 'l’original ne change pas'
        # le travail est terminé, chez Julien aussi (temps réel ou relecture)
        go(pJ, f'#/c/{cid}/fiche'); go(pJ, f'#/c/{cid}/travaux')
        pJ.wait_for_selector('[data-key="sec-done"]', timeout=8000)
        pJ.click('[data-key="sec-done"] > summary'); settle(pJ, 300)
        assert 'Accepté par' in pJ.inner_text('[data-key="sec-done"]')
        pJ.evaluate("document.querySelectorAll('#toasts .toast').forEach((e) => e.remove())")
        pJ.evaluate("document.querySelector('[data-key=\"sec-done\"]').scrollIntoView({ block: 'center' })"); settle(pJ, 200)
        shot(pJ, 'travaux_termine_1366_fr')
        clean(pJ); clean(pS)
        assert_clean(pJ, 'julien'); assert_clean(pS, 'sarah')
    finally:
        cJ.close(); cS.close()

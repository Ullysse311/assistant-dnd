# -*- coding: utf-8 -*-
"""2.8 (J8 + A11) « Sondage éclair à la table » et « Invitation par QR code », contre le VRAI serveur (run.py --real).
1. julien (joueur, français, téléphone 390) pose « Le pont ou la forêt ? » depuis le mode Soirée et vote d'un toucher ;
   sarah (anglais, téléphone) vote depuis le bandeau « Poll » ; noah (MJ, anglais, PC 1366) suit et vote depuis l'écran
   du MJ ; l'écran de table montre la question, le compte à rebours et les barres, sans aucun nom (vote secret) ;
   julien change d'avis ; noah ferme : le résultat s'affiche partout et le sondage reste dans le fil de la séance.
   Puis un sondage « à main levée » posé par le MJ (noms visibles), retiré : il quitte l'écran de table.
2. noah crée une invitation (Réglages → Membres), « Show QR code » : feuille plein écran, QR code DÉCODÉ depuis la
   capture (petit décodeur écrit ici : format, démasquage, zigzag, Reed-Solomon, mode octets) = le lien ; l'écran de
   table ne montre rien sans son geste, puis le QR code (décodé lui aussi) ; le nouveau joueur ouvre le lien au
   téléphone, s'inscrit, arrive dans l'accueil en quatre étapes et crée son personnage ; le QR code quitte l'écran de
   table et la feuille du MJ dit que le lien a servi.
Aucun mot français chez noah et sarah (hors données), contraste AA mesuré, pas de débordement à 390 px."""
import io, re
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, low_contrast, PASSWORD, CFG

FRENCH = re.compile(r'[éèêàùçôîœ«»]|\b(le|la|les|des|une|est|pas|ton|tes|pour|avec|Sondage|Réponse|Fermer|Retirer|vote secret|écran)\b')
EXEMPT = ['Mages de Toulouse', 'Rémy', 'Mass Baf’', "Mass Baf'", 'Grimoire de la Guilde', 'Toulouse',
          'Le pont ou la forêt ?', 'Le pont', 'La forêt', 'Le gué', 'Soirée sondage', 'Soirée QR']


def french_left(p, sel='#view'):
    txt = p.evaluate("""(s) => { const r = document.querySelector(s) || document.body; const b = r.cloneNode(true); b.querySelectorAll('.prose, input, textarea, code').forEach((e) => e.remove());
      return b.innerText + ' ' + Array.from(r.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('placeholder') || '')).join(' ') }""", sel)
    for w in EXEMPT:
        txt = txt.replace(w, ' ')
    return sorted(set(txt[max(0, m.start() - 30):m.end() + 30].replace('\n', ' ') for m in FRENCH.finditer(txt)))


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 409' not in e]


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def open_as(b, user, w=390, h=844, lang='fr'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang)
    for attempt in range(3):
        p.wait_for_selector('form[data-form="login"]')
        p.fill('#f-username', user); p.fill('#f-password', PASSWORD)
        p.click('form[data-form="login"] button[type="submit"]')
        try:
            p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=8000)
            break
        except Exception:  # noqa: BLE001
            if attempt == 2:
                raise
            p.wait_for_timeout(4000)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    settle(p, 400)
    return ctx, p, p.evaluate("location.hash.split('/')[2]")


def reset(p, cid):
    for s in api(p, 'GET', f'/api/campaigns/{cid}/sessions/live')['body']['items']:
        api(p, 'POST', f"/api/campaigns/{cid}/sessions/{s['id']}/end", {})


# ------------------------------------------------------------------------------------------------ décodeur de QR code
# Lecture d'une capture : la grille des modules se déduit du viewBox du SVG (côté + 2 × 4 modules de marge) ; chaque
# module est lu en son centre. Puis le décodage de la norme (comme test/shared/qr.test.js) : niveau M, mode octets.
EXP, LOG = [0] * 512, [0] * 256
_x = 1
for _i in range(255):
    EXP[_i] = _x; LOG[_x] = _i; _x <<= 1
    if _x & 0x100:
        _x ^= 0x11d
for _i in range(255, 512):
    EXP[_i] = EXP[_i - 255]
ECC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24]
NB = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10]
MASKS = [lambda x, y: (x + y) % 2 == 0, lambda x, y: y % 2 == 0, lambda x, y: x % 3 == 0, lambda x, y: (x + y) % 3 == 0,
         lambda x, y: (x // 3 + y // 2) % 2 == 0, lambda x, y: (x * y) % 2 + (x * y) % 3 == 0,
         lambda x, y: ((x * y) % 2 + (x * y) % 3) % 2 == 0, lambda x, y: ((x + y) % 2 + (x * y) % 3) % 2 == 0]


def gmul(a, b):
    return EXP[LOG[a] + LOG[b]] if a and b else 0


def format_bits(mask, ecl=0):
    data = (ecl << 3) | mask
    rem = data
    for _ in range(10):
        rem = (rem << 1) ^ ((rem >> 9) * 0x537)
    return ((data << 10) | rem) ^ 0x5412


def total_codewords(v):
    r = (16 * v + 128) * v + 64
    if v >= 2:
        n = v // 7 + 2
        r -= (25 * n - 10) * n - 55
        if v >= 7:
            r -= 36
    return r // 8


def align_positions(v):
    if v == 1:
        return []
    n = v // 7 + 2
    step = ((v * 8 + n * 3 + 5) // (n * 4 - 4)) * 2
    out, pos = [6], v * 4 + 17 - 7
    while len(out) < n:
        out.insert(1, pos); pos -= step
    return out


def qr_decode(m):
    size = len(m)
    v = (size - 17) // 4
    assert (size - 17) % 4 == 0 and 1 <= v <= 15, f'taille {size}'
    for ox, oy in ((0, 0), (size - 7, 0), (0, size - 7)):
        for y in range(7):
            for x in range(7):
                assert m[oy + y][ox + x] == (max(abs(x - 3), abs(y - 3)) != 2), f'repère ({ox},{oy})'
    b1 = [m[i][8] for i in range(6)] + [m[7][8], m[8][8], m[8][7]] + [m[8][14 - i] for i in range(9, 15)]
    word = sum((1 << i) for i, bt in enumerate(b1) if bt)
    mask = next(k for k in range(8) if format_bits(k) == word)
    fn = [[False] * size for _ in range(size)]

    def res(x0, y0, w, h):
        for yy in range(y0, y0 + h):
            for xx in range(x0, x0 + w):
                if 0 <= xx < size and 0 <= yy < size:
                    fn[yy][xx] = True
    res(0, 0, 9, 9); res(size - 8, 0, 8, 9); res(0, size - 8, 9, 8); res(6, 0, 1, size); res(0, 6, size, 1)
    al = align_positions(v)
    near = lambda c: c == 6 or c == size - 7  # noqa: E731
    for cx in al:
        for cy in al:
            if near(cx) and near(cy) and not (cx == size - 7 and cy == size - 7):
                continue
            res(cx - 2, cy - 2, 5, 5)
    if v >= 7:
        res(size - 11, 0, 3, 6); res(0, size - 11, 6, 3)
    bits = []
    right = size - 1
    while right >= 1:
        if right == 6:
            right = 5
        up = ((right + 1) & 2) == 0
        for vert in range(size):
            y = size - 1 - vert if up else vert
            for x in (right, right - 1):
                if not fn[y][x]:
                    bits.append(m[y][x] != MASKS[mask](x, y))
        right -= 2
    total = total_codewords(v)
    cw = [sum((1 << (7 - j)) for j, bt in enumerate(bits[i * 8:i * 8 + 8]) if bt) for i in range(total)]
    nb, ecl = NB[v], ECC[v]
    short, short_len = nb - (total % nb), total // nb
    blocks = [{'d': [], 'e': [], 'len': short_len - ecl + (0 if i < short else 1)} for i in range(nb)]
    k = 0
    for i in range(short_len - ecl + 1):
        for bl in blocks:
            if i < bl['len']:
                bl['d'].append(cw[k]); k += 1
    for i in range(ecl):
        for bl in blocks:
            bl['e'].append(cw[k]); k += 1
    for bl in blocks:
        whole = bl['d'] + bl['e']
        for i in range(ecl):
            acc = 0
            for c in whole:
                acc = gmul(acc, EXP[i]) ^ c
            assert acc == 0, 'bloc abîmé (syndrome non nul)'
    dbits = [(byte >> (7 - i)) & 1 for bl in blocks for byte in bl['d'] for i in range(8)]
    pos = [0]

    def read(n):
        x = 0
        for _ in range(n):
            x = (x << 1) | dbits[pos[0]]; pos[0] += 1
        return x
    assert read(4) == 0b0100, 'mode octets'
    n = read(8 if v <= 9 else 16)
    return bytes(read(8) for _ in range(n)).decode('utf-8')


def read_qr(p, svg_sel):
    """Décode le QR code affiché (capture de l'élément SVG, lue au centre de chaque module)."""
    from PIL import Image
    loc = p.locator(svg_sel).first
    loc.scroll_into_view_if_needed()
    n = p.evaluate("(s) => document.querySelector(s).viewBox.baseVal.width", svg_sel)
    im = Image.open(io.BytesIO(loc.screenshot())).convert('L')
    w, h = im.size
    assert w / n >= 3, f'QR code trop petit : {w}px pour {n} modules'
    border, size = 4, int(n) - 8
    m = [[im.getpixel((min(w - 1, int((border + x + .5) * w / n)), min(h - 1, int((border + y + .5) * h / n)))) < 128 for x in range(size)] for y in range(size)]
    return qr_decode(m), w


# ------------------------------------------------------------------------------------------------ 1
@test('sondage éclair : julien (FR, 390) pose et vote, sarah vote depuis le bandeau, noah (EN, 1366) suit et ferme, écran de table sans nom, fil de la séance, main levée retirée', real=True)
def t_sondage(b):
    cN, pN, cid = open_as(b, 'noah', w=1366, h=900, lang='en')
    B = f'/api/campaigns/{cid}'
    reset(pN, cid)
    cJ, pJ, _ = open_as(b, 'julien')
    cS, pS, _ = open_as(b, 'sarah', lang='en')
    ctv = None
    try:
        names = [m.get('displayName') or m.get('username') for m in api(pN, 'GET', B + '/members')['body']['items']]
        s = api(pN, 'POST', B + '/sessions', {'title': 'Soirée sondage'})['body']
        tob = next(c for c in api(pJ, 'GET', B + '/characters')['body']['items'] if c['mine'] and c.get('sheet'))
        assert api(pJ, 'POST', f"{B}/sessions/{s['id']}/join", {'characterId': tob['id']})['status'] == 200
        tok = api(pN, 'POST', B + '/display-tokens', {'label': 'Salon'})['body']
        ctv, tv = new_page(b, w=1366, h=768, real=True, hash='#/tv/' + tok['token'])
        tv.wait_for_selector('.tv-top', timeout=10000)
        # ---- julien pose le sondage depuis le mode Soirée
        go(pJ, f'#/c/{cid}/dashboard')
        pJ.evaluate("(c) => window.__GDG.store.invalidate('/api/campaigns/' + c + '/sessions')", cid)
        pJ.wait_for_selector('.sv-mode', timeout=10000)
        pJ.click('.sv-headtools [data-a="pl-ask"]')
        pJ.wait_for_selector('dialog.sheet[open].pl-sheet', timeout=5000)
        pJ.fill('#pl-q', 'Le pont ou la forêt ?')
        pJ.fill('#pl-o-0', 'Le pont'); pJ.fill('#pl-o-1', 'La forêt')
        pJ.click('dialog.sheet[open] [data-pl-add]')
        pJ.wait_for_selector('#pl-o-2')
        pJ.fill('#pl-o-2', 'Le gué')
        pJ.check('dialog.sheet[open] input[name="duration"][value="120"]', force=True)
        assert pJ.is_checked('dialog.sheet[open] input[name="mode"][value="secret"]'), 'vote secret par défaut'
        no_overflow(pJ, 'feuille sondage 390')
        assert not low_contrast(pJ), low_contrast(pJ)
        shot(pJ, 'sondage_poser_390_fr')
        pJ.click('dialog.sheet[open] [data-ok]')
        pJ.wait_for_selector('[data-key="sv-poll"] [data-a="pl-vote"][data-n="1"]', timeout=8000)
        card = pJ.inner_text('[data-key="sv-poll"]')
        assert 'Le pont ou la forêt ?' in card and 'vote secret' in card and 'Touche une réponse' in card, card
        assert re.search(r'\b[0-2]:\d\d\b', card), f'compte à rebours : {card}'
        # vote d'un toucher : une cible large
        hb = pJ.locator('[data-key="sv-poll"] [data-a="pl-vote"][data-n="1"]').bounding_box()
        assert hb['height'] >= 44 and hb['width'] >= 300, hb
        pJ.click('[data-key="sv-poll"] [data-a="pl-vote"][data-n="1"]')
        pJ.wait_for_selector('[data-key="sv-poll"] [data-n="1"][aria-pressed="true"]', timeout=8000)
        assert 'Ton vote : Le pont' in pJ.inner_text('[data-key="sv-poll"]')
        # le bouton « Sondage » disparaît tant qu'un sondage est ouvert (un seul à la fois)
        assert pJ.locator('.sv-headtools [data-a="pl-ask"]').count() == 0
        no_overflow(pJ, 'mode Soirée avec sondage 390')
        assert not low_contrast(pJ, '[data-key="sv-poll"]'), low_contrast(pJ, '[data-key="sv-poll"]')
        shot(pJ, 'sondage_carte_390_fr')
        # ---- sarah : 4.0 (socle-v4) : le sondage ouvert est une pastille de l'en-tête, partout ailleurs (ici l'activité) ;
        # elle ouvre une feuille où l'on vote d'un toucher
        go(pS, f'#/c/{cid}/activite')
        pS.wait_for_selector('#top .pl-pill', timeout=10000)
        assert 'Le pont ou la forêt ?' in (pS.get_attribute('#top .pl-pill', 'aria-label') or ''), pS.get_attribute('#top .pl-pill', 'aria-label')
        hp = pS.locator('#top .pl-pill').bounding_box()
        assert hp['height'] >= 32, hp
        no_overflow(pS, 'pastille 390')
        pS.click('#top .pl-pill')
        pS.wait_for_selector('dialog.pl-sheet[open] [data-a="pl-vote"][data-n="2"]', timeout=8000)
        bar = pS.inner_text('dialog.pl-sheet[open]')
        assert 'Poll' in bar and 'Le pont ou la forêt ?' in bar, bar
        left = french_left(pS, 'dialog.pl-sheet[open]'); assert not left, f'feuille sarah : {left}'
        assert not low_contrast(pS, 'dialog.pl-sheet[open]'), low_contrast(pS, 'dialog.pl-sheet[open]')
        shot(pS, 'sondage_bandeau_390_en')
        pS.click('dialog.pl-sheet[open] [data-a="pl-vote"][data-n="2"]')
        pS.wait_for_function("!document.querySelector('#top .pl-pill') && !document.querySelector('dialog.pl-sheet[open]')", timeout=8000)
        # ---- noah (MJ) : l'écran du MJ montre le sondage dans le panneau des demandes de jet, il vote aussi
        go(pN, f'#/c/{cid}/ecran-mj')
        pN.wait_for_selector('.mj-p-rolls [data-key="mj-poll"]', timeout=10000)
        pN.wait_for_function("document.querySelector('[data-key=\"mj-poll\"]')?.innerText.includes('2 votes')", timeout=8000)
        pN.click('[data-key="mj-poll"] [data-a="pl-vote"][data-n="1"]')
        pN.wait_for_function("document.querySelector('[data-key=\"mj-poll\"]')?.innerText.includes('3 votes')", timeout=8000)
        blk = pN.inner_text('[data-key="mj-poll"]')
        assert 'secret vote' in blk and 'Asked by' in blk and 'Your vote: Le pont' in blk, blk
        assert pN.locator('[data-key="mj-poll"] .pl-voters').count() == 0, 'vote secret : aucun nom, pas même pour le MJ'
        left = french_left(pN, '.mj-p-rolls'); assert not left, f'écran du MJ : {left}'
        assert not low_contrast(pN, '.mj-p-rolls'), low_contrast(pN, '.mj-p-rolls')
        shot(pN, 'sondage_ecran_mj_1366_en')
        # ---- écran de table : question, compte à rebours, barres ; aucun nom
        tv.wait_for_selector('.tv-poll', timeout=10000)
        tv.wait_for_function("document.querySelector('.tv-poll')?.innerText.includes('3 votes')", timeout=10000)
        tt = tv.inner_text('.tv-poll')
        assert 'Le pont ou la forêt ?' in tt and 'Le gué' in tt and '67 %' in tt and '33 %' in tt, tt
        assert re.search(r'\b[0-2]:\d\d\b', tv.inner_text('.tv-plclock')), tv.inner_text('.tv-plclock')
        for nm in names:
            assert nm not in tt, f'nom sur l’écran de table : {nm}'
        fs = tv.evaluate("parseFloat(getComputedStyle(document.querySelector('.tv-plq')).fontSize)")
        assert fs >= 30, f'question lisible de loin : {fs}px'
        no_overflow(tv, 'écran de table sondage')
        shot(tv, 'sondage_tv_1366_fr')
        # ---- julien change d'avis : tout suit en direct
        pJ.click('[data-key="sv-poll"] [data-a="pl-vote"][data-n="2"]')
        pJ.wait_for_selector('[data-key="sv-poll"] [data-n="2"][aria-pressed="true"]', timeout=8000)
        tv.wait_for_function("(() => { const t = document.querySelector('.tv-poll')?.innerText || ''; return t.includes('2 · 67 %') && t.includes('1 · 33 %'); })()", timeout=10000)
        # ---- noah ferme : résultat partout
        pN.click('[data-key="mj-poll"] [data-a="pl-close"]')
        pN.wait_for_function("document.querySelector('[data-key=\"mj-poll\"]')?.innerText.includes('“La forêt” wins')", timeout=8000)
        tv.wait_for_function("document.querySelector('.tv-poll.tv-pldone')?.innerText.includes('« La forêt » l’emporte')", timeout=10000)
        assert tv.locator('.tv-poll .tv-plwin').count() == 1
        shot(tv, 'sondage_tv_resultat_1366_fr')
        # ambiance de nuit : lisible aussi
        tv.click('[data-a="ambient-toggle"]'); settle(tv, 300)
        assert not low_contrast(tv, '.tv-poll'), low_contrast(tv, '.tv-poll')
        shot(tv, 'sondage_tv_resultat_nuit_1366_fr')
        tv.click('[data-a="ambient-toggle"]'); settle(tv, 200)
        pJ.wait_for_function("document.querySelector('[data-key=\"sv-poll\"]')?.innerText.includes('« La forêt » l’emporte')", timeout=10000)
        assert pJ.locator('[data-key="sv-poll"] [data-a="pl-vote"]').count() == 0, 'fermé : plus de vote'
        shot(pJ, 'sondage_resultat_390_fr')
        # le sondage fermé reste dans le fil de la séance
        go(pJ, f'#/c/{cid}/session')
        pJ.wait_for_selector('.so-feed .so-k-poll', timeout=10000)
        assert '« La forêt » l’emporte' in pJ.inner_text('.so-feed .so-k-poll')
        no_overflow(pJ, 'fil de la séance 390')
        # ---- à main levée, posé par le MJ depuis son écran : les noms se voient ; puis retiré
        pN.click('.pl-gm [data-a="pl-ask"]')
        pN.wait_for_selector('dialog.sheet[open].pl-sheet', timeout=5000)
        pN.fill('#pl-q', 'Pizza break?')
        pN.click('dialog.sheet[open] [data-pl-preset="yesno"]')
        assert pN.input_value('#pl-o-0') == 'Yes' and pN.input_value('#pl-o-1') == 'No'
        pN.check('dialog.sheet[open] input[name="duration"][value="0"]', force=True)
        pN.check('dialog.sheet[open] input[name="mode"][value="hands"]', force=True)
        left = french_left(pN, 'dialog.sheet[open]'); assert not left, f'feuille MJ : {left}'
        shot(pN, 'sondage_poser_1366_en')
        pN.click('dialog.sheet[open] [data-ok]')
        pN.wait_for_selector('[data-key="mj-poll"] [data-a="pl-vote"]', timeout=8000)
        assert 'Pizza break?' in pN.inner_text('[data-key="mj-poll"]') and 'show of hands' in pN.inner_text('[data-key="mj-poll"]')
        go(pJ, f'#/c/{cid}/dashboard')
        pJ.wait_for_selector('[data-key="sv-poll"] [data-a="pl-vote"][data-n="1"]', timeout=10000)
        pJ.click('[data-key="sv-poll"] [data-a="pl-vote"][data-n="1"]')
        jname = api(pJ, 'GET', '/api/me')['body']['user']
        jname = jname.get('displayName') or jname.get('username')
        tv.wait_for_function("(n) => document.querySelector('.tv-poll .tv-plvoters')?.innerText.includes(n)", arg=jname, timeout=10000)
        pN.wait_for_function("(n) => document.querySelector('[data-key=\"mj-poll\"] .pl-voters')?.innerText.includes(n)", arg=jname, timeout=10000)
        pN.click('[data-key="mj-poll"] [data-a="pl-remove"]')
        pN.wait_for_selector('dialog.sheet[open] [data-ok]', timeout=5000)
        pN.click('dialog.sheet[open] [data-ok]')
        tv.wait_for_function("!document.querySelector('.tv-poll')", timeout=10000)
        pN.wait_for_function("!document.querySelector('[data-key=\"mj-poll\"]')", timeout=8000)
        # droits côté serveur : un sondage hors soirée est refusé, un vote fermé aussi
        polls = api(pN, 'GET', B + '/polls')['body']['items']
        assert len(polls) == 1 and polls[0]['closedAt'], polls
        assert api(pS, 'POST', f"{B}/polls/{polls[0]['id']}/vote", {'choice': 1})['status'] == 409
        for p, label in ((pJ, 'julien'), (pS, 'sarah'), (pN, 'noah'), (tv, 'tv')):
            clean(p); assert_clean(p, label)
        api(pN, 'DELETE', f"{B}/display-tokens/{tok['ref']}")
    finally:
        reset(pN, cid)
        if ctv:
            ctv.close()
        cS.close(); cJ.close(); cN.close()


# ------------------------------------------------------------------------------------------------ 2
@test('invitation par QR code : noah (EN, 1366) montre le QR code (décodé), l’envoie sur l’écran de table (décodé), le nouveau joueur scanne au téléphone, s’inscrit et crée son personnage dans l’accueil', real=True)
def t_qr(b):
    cN, pN, cid = open_as(b, 'noah', w=1366, h=900, lang='en')
    B = f'/api/campaigns/{cid}'
    reset(pN, cid)
    ctv = cNew = cN2 = None
    try:
        api(pN, 'POST', B + '/sessions', {'title': 'Soirée QR'})
        tok = api(pN, 'POST', B + '/display-tokens', {'label': 'Salon'})['body']
        ctv, tv = new_page(b, w=1366, h=768, real=True, hash='#/tv/' + tok['token'])
        tv.wait_for_selector('.tv-top', timeout=10000)
        # ---- Réglages → Membres : une invitation, puis « Show QR code »
        go(pN, f'#/c/{cid}/settings/campagne')
        pN.wait_for_selector('#ou-s-campagne', timeout=8000)
        pN.locator('form[data-form="ou-invite"]').scroll_into_view_if_needed()
        pN.click('form[data-form="ou-invite"] button[type="submit"]')
        pN.wait_for_selector('[data-key="inv-new"] [data-a="iq-show"]', timeout=8000)
        url = pN.inner_text('#ou-inv-url').strip()
        assert '#/invite/' in url, url
        # rien sur l'écran de table sans geste du MJ
        settle(tv, 1500)
        assert tv.locator('.tv-invite').count() == 0, 'QR code sur l’écran de table sans geste du MJ'
        pN.click('[data-key="inv-new"] [data-a="iq-show"]')
        pN.wait_for_selector('dialog.sheet[open].iq-sheet .iq-qr svg', timeout=5000)
        txt, px = read_qr(pN, 'dialog.sheet[open] .iq-qr svg')
        assert txt == url, (txt, url)
        assert px >= 300, f'QR code assez grand pour être lu à 1–2 m : {px}px'
        sheet = pN.inner_text('dialog.sheet[open]')
        assert url in sheet and 'Single use, until' in sheet and 'Role: Player' in sheet, sheet
        left = french_left(pN, 'dialog.sheet[open]'); assert not left, f'feuille QR : {left}'
        assert not low_contrast(pN), low_contrast(pN)
        shot(pN, 'qr_feuille_1366_en')
        # au téléphone du MJ aussi : plein écran, sans débordement, toujours lisible
        pN.set_viewport_size({'width': 390, 'height': 844}); settle(pN, 400)
        no_overflow(pN, 'feuille QR 390')
        txt2, px2 = read_qr(pN, 'dialog.sheet[open] .iq-qr svg')
        assert txt2 == url and px2 >= 280, (txt2, px2)
        shot(pN, 'qr_feuille_390_en')
        pN.set_viewport_size({'width': 1366, 'height': 900}); settle(pN, 400)
        # ---- sur l'écran de table (geste du MJ)
        pN.click('dialog.sheet[open] [data-iq-tv]')
        pN.wait_for_selector('dialog.sheet[open] [data-iq-tv][aria-pressed="true"]', timeout=8000)
        assert 'Remove from the table screen' in pN.inner_text('dialog.sheet[open] [data-iq-tv]')
        assert 'QR code shown on the table screen until' in pN.inner_text('dialog.sheet[open] [data-iq-state]')
        tv.wait_for_selector('.tv-invite .tv-iqqr svg', timeout=10000)
        ttxt, tpx = read_qr(tv, '.tv-invite .tv-iqqr svg')
        assert ttxt == url, (ttxt, url)
        assert tpx >= 400, f'QR code de l’écran de table : {tpx}px'
        tvt = tv.inner_text('.tv-invite')
        assert 'rejoindre la campagne' in tvt.lower() and 'Usage unique' in tvt and url in tvt, tvt
        no_overflow(tv, 'écran de table QR')
        shot(tv, 'qr_tv_1366_fr')
        # le jeton ne sort jamais de l'état lu par le MJ (seulement la référence)
        st = api(pN, 'GET', B + '/display/invite')['body']
        assert st['shown'] and 'token' not in st and 'url' not in st, st
        # l'écran du MJ (autre appareil) dit qu'un QR code est à l'écran de table, avec « Remove »
        cN2, pN2, _ = open_as(b, 'noah', w=1366, h=900, lang='en')
        go(pN2, f'#/c/{cid}/ecran-mj')
        pN2.wait_for_selector('.mj-p-tv .iq-gm [data-a="iq-tv-hide"]', timeout=10000)
        assert 'Invitation QR code on the table screen until' in pN2.inner_text('.mj-p-tv .iq-gm')
        # ---- le nouveau joueur « scanne » : le lien décodé, ouvert au téléphone
        assert ttxt.startswith(CFG['real']), (ttxt, CFG['real'])
        cNew, q = new_page(b, real=True, hash='#' + ttxt.split('#', 1)[1])
        q.wait_for_selector('form[data-form="register"]', timeout=10000)
        assert 'Mages de Toulouse' in q.inner_text('.auth-h')
        no_overflow(q, 'inscription 390')
        q.fill('#f-displayName', 'Camille'); q.fill('#f-username', 'camille-qr'); q.fill('#f-password', 'une phrase assez longue')
        shot(q, 'qr_inscription_390_fr')
        q.click('form[data-form="register"] button[type="submit"]')
        q.wait_for_selector('.view-accueil', timeout=12000)
        settle(q, 600)
        assert 'Bienvenue' in q.inner_text('#view') or 'Mages de Toulouse' in q.inner_text('#view h1'), q.inner_text('#view')[:300]
        assert q.locator('.ou-steps-bar li').count() == 4, 'accueil en quatre étapes'
        no_overflow(q, 'accueil étape 1')
        shot(q, 'qr_accueil_perso_390_fr')
        # étape 1 : création rapide du personnage
        q.fill('#ou-wc-name', 'Ilda')
        q.click('form[data-form="ou-wel-char"] button[type="submit"]')
        q.wait_for_selector('[data-key="wel-chars"]', timeout=10000)
        assert 'Ilda' in q.inner_text('[data-key="wel-chars"]')
        for i in range(3):
            q.click('[data-a="ou-wel-next"]'); settle(q, 400)
            no_overflow(q, f'accueil étape {i + 2}')
        q.wait_for_selector('[data-a="ou-wel-finish"]', timeout=5000)
        shot(q, 'qr_accueil_fin_390_fr')
        q.click('[data-a="ou-wel-finish"]')
        q.wait_for_function("location.hash.startsWith('#/c/') && !location.hash.includes('accueil')", timeout=10000)
        chars = [c for c in api(q, 'GET', B + '/characters')['body']['items'] if c['mine']]
        assert [c['name'] for c in chars] == ['Ilda'], chars
        # ---- le lien a servi : le QR code quitte l'écran de table, la feuille du MJ le dit
        tv.wait_for_function("!document.querySelector('.tv-invite')", timeout=12000)
        pN2.wait_for_function("!document.querySelector('.iq-gm')", timeout=12000)
        clean(pN2); assert_clean(pN2, 'noah, écran du MJ'); cN2.close(); cN2 = None
        pN.wait_for_selector('dialog.sheet[open] .iq-used', timeout=12000)
        assert pN.locator('dialog.sheet[open] .iq-qr').count() == 0
        assert api(pN, 'GET', B + '/display/invite')['body'] == {'shown': False}
        shot(pN, 'qr_utilise_1366_en')
        for p, label in ((pN, 'noah'), (tv, 'tv'), (q, 'nouveau joueur')):
            clean(p); assert_clean(p, label)
        api(pN, 'DELETE', f"{B}/display-tokens/{tok['ref']}")
    finally:
        reset(pN, cid)
        for c in (cNew, cN2, ctv, cN):
            if c:
                c.close()

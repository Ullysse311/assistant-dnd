# -*- coding: utf-8 -*-
"""Visuels des fiches de règles (4.0, chantier visuels) contre le VRAI serveur (run.py --real) : chaque fiche a son
icône game-icons teintée (vignette de la recherche, en grand sur la fiche, auteur dans la légende, page des crédits) ;
noah (MJ, anglais, PC) ajoute un visuel à l’Ours-hibou (Owlbear, le « Hibours » de la fiche) par la feuille d'envoi (image recadrée dans le
navigateur, crédit, licence) ; rémy (joueur, français, téléphone) le voit, puis propose un visuel pour le Sac sans
fond (Bag of Holding) ; noah, notifié, l'accepte depuis la fiche ; les deux le voient (fiche et vignette). Remis en
état à la fin (serveur partagé). Aucun débordement ; console propre ; captures « visuels_* »."""
import struct
import zlib
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean


def png(w=96, h=64, rgb=(180, 90, 40)):
    """Petite image PNG unie (sans bibliothèque)."""
    raw = b''.join(b'\x00' + bytes(rgb) * w for _ in range(h))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b'')


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def toast_text(p, needle, timeout=8000):
    p.wait_for_selector(f'.toast:has-text("{needle}")', timeout=timeout)
    return p.locator(f'.toast:has-text("{needle}")').last.inner_text()


def send_sheet(p, rgb, credit):
    """Remplit la feuille d'envoi ouverte : image, cadre carré, crédit, licence « œuvre de la table », puis valide."""
    sh = 'dialog.sheet[open]:not(.out)'
    p.wait_for_selector(f'{sh} #f-file', timeout=6000)
    p.set_input_files(f'{sh} #f-file', files=[{'name': 'visuel.png', 'mimeType': 'image/png', 'buffer': png(rgb=rgb)}])
    p.locator(f'{sh} input[name="cadre"][value="carre"]').check(force=True)
    p.wait_for_selector(f'{sh} .vis-prev canvas', timeout=6000)
    p.fill(f'{sh} #f-credit', credit)
    p.select_option(f'{sh} #f-license', 'own')
    p.locator(f'{sh} [data-ok]').click()


@test('visuels : icônes des fiches ; le MJ ajoute un visuel au Hibours ; un joueur en propose un, le MJ l’accepte', real=True)
def t_visuels(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    if pn.evaluate("location.hash.startsWith('#/campaigns')"):
        pn.click('a.ccard >> text=Mages de Toulouse')
    pn.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    before = api(pn, 'GET', f'/api/campaigns/{cid}')['body']['settings'].get('srdStats')
    api(pn, 'PATCH', f'/api/campaigns/{cid}', {'settings': {'srdStats': 'always'}})
    cj = None
    try:
        # l'icône par défaut du Hibours, teintée par le thème, son auteur dans la légende
        go(pn, f'#/c/{cid}/regles/monstre/owlbear')
        fig = '[data-key="vis-fig-monstre-owlbear"]'
        # 4.0.2 (visuels-fideles) : le Hibours a son croquis original (plus la tête d'ours de Delapouite)
        pn.wait_for_selector(f'{fig} use[href="/icones/croquis/hibours.svg#i"]', state='attached', timeout=10000); settle(pn, 500)
        cap = pn.inner_text(f'{fig} .vis-cap')
        assert 'Original sketch by the Grimoire' in cap and 'CC BY 3.0' not in cap, cap
        assert pn.evaluate('() => getComputedStyle(document.querySelector(\'[data-key="vis-fig-monstre-owlbear"] .vis-ico\')).fill') not in ('', 'none')
        shot(pn, 'visuels_icone_mj_en_1366')
        # Noah ajoute un visuel (feuille d'envoi : recadrage, crédit, licence)
        pn.locator(f'{fig} [data-a="vis-add"]').click()
        send_sheet(pn, (40, 120, 60), 'Noah')
        assert 'Picture saved' in toast_text(pn, 'Picture saved')
        pn.wait_for_selector(f'{fig}.has-img img[src*="/visuels/"]', timeout=8000); settle(pn, 500)
        cap = pn.inner_text(f'{fig} .vis-cap')
        assert 'Noah' in cap and 'Made at our table' in cap, cap
        # l'image a été recadrée en carré et réduite dans le navigateur avant l'envoi
        size = pn.evaluate(f'() => {{ const i = document.querySelector(\'{fig} img\'); return [i.naturalWidth, i.naturalHeight]; }}')
        assert size[0] == size[1] == 64, size
        no_overflow(pn, 'fiche avec visuel au PC')
        shot(pn, 'visuels_hibours_mj_en_1366')
        clean(pn); assert_clean(pn, 'noah ajoute')

        # Rémy (joueur, téléphone, français) voit le visuel du Hibours, puis propose un visuel pour le Sac sans fond
        cj, pj = new_page(b, w=390, h=844, real=True)
        login(pj, 'remy'); settle(pj, 800)
        go(pj, f'#/c/{cid}/regles/monstre/owlbear')
        pj.wait_for_selector(f'{fig}.has-img img', timeout=10000)
        assert pj.locator(f'{fig} [data-a="vis-add"]').count() == 0 and pj.locator(f'{fig} [data-a="vis-propose"]').count() == 0
        go(pj, f'#/c/{cid}/regles/objet/bag-of-holding')
        bag = '[data-key="vis-fig-objet-bag-of-holding"]'
        pj.wait_for_selector(f'{bag} use[href="/icones/swap-bag.svg#i"]', state='attached', timeout=10000); settle(pj, 400)
        pj.locator(f'{bag} [data-a="vis-propose"]').click()
        send_sheet(pj, (200, 160, 30), 'Rémy')
        assert 'Proposition envoyée au MJ' in toast_text(pj, 'Proposition envoyée')
        no_overflow(pj, 'proposition au téléphone')
        shot(pj, 'visuels_proposition_joueur_fr_390')

        # Noah est notifié et accepte depuis la fiche
        notes = api(pn, 'GET', f'/api/notifications?campaignId={cid}')['body']['items']
        assert any(n['kind'] == 'visual' and n['payload'].get('action') == 'proposed' and n['payload'].get('ref') == 'bag-of-holding' for n in notes), [n['kind'] for n in notes[:5]]
        go(pn, f'#/c/{cid}/regles/objet/bag-of-holding')
        pn.wait_for_selector(f'{bag} [data-key="vis-props"] [data-a="vis-accept"]', timeout=10000); settle(pn, 300)
        shot(pn, 'visuels_a_examiner_mj_en_1366')
        pn.locator(f'{bag} [data-a="vis-accept"]').click()
        assert 'Picture accepted' in toast_text(pn, 'Picture accepted')
        pn.wait_for_selector(f'{bag}.has-img img', timeout=8000)
        assert pn.locator(f'{bag} [data-key="vis-props"]').count() == 0

        # les deux le voient : fiche et vignette de la recherche ; Rémy a sa notification
        go(pj, f'#/c/{cid}/regles'); settle(pj, 300)
        go(pj, f'#/c/{cid}/regles/objet/bag-of-holding')
        pj.wait_for_selector(f'{bag}.has-img img', timeout=10000)
        notes = api(pj, 'GET', f'/api/notifications?campaignId={cid}')['body']['items']
        assert any(n['kind'] == 'visual' and n['payload'].get('action') == 'accepted' for n in notes)
        go(pj, f'#/c/{cid}/regles'); pj.wait_for_selector('#ou-srd-q', timeout=8000); settle(pj, 500)
        pj.fill('#ou-srd-q', 'sac sans fond'); settle(pj, 900)
        row = pj.locator('[data-key="r-objet-bag-of-holding"]')
        row.locator('.vis-thumb.vis-img img').wait_for(timeout=8000)
        pj.fill('#ou-srd-q', 'ours-hibou'); settle(pj, 900)
        pj.locator('[data-key="r-monstre-owlbear"] .vis-thumb.vis-img img').wait_for(timeout=8000)
        pj.fill('#ou-srd-q', 'boule de feu'); settle(pj, 900)
        assert pj.locator('[data-key="r-sort-fireball"] .vis-thumb use[href="/icones/fireball.svg#i"]').count() == 1
        no_overflow(pj, 'recherche avec vignettes au téléphone')
        shot(pj, 'visuels_recherche_joueur_fr_390')
        # page des crédits des icônes
        go(pj, f'#/c/{cid}/regles?tab=credits')
        pj.wait_for_selector('[data-key="vis-credits"] .vis-cr-list li', timeout=8000); settle(pj, 400)
        txt = pj.inner_text('[data-key="vis-credits"]')
        assert 'Crédits des icônes' in txt and 'Icônes de Lorc' in txt and 'Icônes de Delapouite' in txt, txt[:300]
        no_overflow(pj, 'crédits au téléphone')
        shot(pj, 'visuels_credits_fr_390')
        clean(pj); assert_clean(pj, 'remy')
        clean(pn); assert_clean(pn, 'noah accepte')
    finally:
        for v in (api(pn, 'GET', f'/api/campaigns/{cid}/visuels')['body'] or {}).get('items', []):
            if v['ref'] in ('owlbear', 'bag-of-holding'):
                api(pn, 'DELETE', f'/api/campaigns/{cid}/visuels/{v["id"]}')
        api(pn, 'PATCH', f'/api/campaigns/{cid}', {'settings': {'srdStats': before or 'revealed'}})
        if cj:
            cj.close()
        cn.close()

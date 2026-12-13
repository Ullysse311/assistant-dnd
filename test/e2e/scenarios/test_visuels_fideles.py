# -*- coding: utf-8 -*-
"""Visuels fidèles (4.0.2, chantier visuels-fideles) contre le VRAI serveur (run.py --real) : l'encyclopédie montre le
bon visuel pour cinq créatures (Molosse infernal, Combattant kobold, Corbeau, Guenaude verte, Nécronte) et trois
objets (Arme ardente, Bottes ailées, Cor du Valhalla) — croquis originaux du Grimoire ou icône précise de game-icons —
avec la bonne légende (« Croquis original du Grimoire » sans licence CC BY, ou l'auteur de l'icône) ; la recherche
montre le croquis en vignette ; la page des crédits liste les croquis à part des auteurs de game-icons.
noah (MJ, anglais, PC 1366) et rémy (joueur, français, téléphone 390). Rien n'est écrit sur le serveur partagé.
Aucun débordement ; console propre ; captures « visuels_fideles_* »."""
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

CREATURES = [('hell-hound', 'croquis/molosse-infernal'), ('kobold-warrior', 'croquis/kobold'), ('raven', 'raven'),
             ('green-hag', 'croquis/guenaude'), ('wight', 'croquis/necronte')]
OBJETS = [('objet', 'flame-tongue', 'croquis/arme-ardente'), ('objet', 'winged-boots', 'wingfoot'), ('objet', 'horn-of-valhalla', 'hunting-horn')]


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def fiche(p, cid, kind, ref, icone):
    """Ouvre la fiche et attend son visuel : l'icône attendue, chargée et dessinée (teintée par le thème). Rend la légende."""
    go(p, f'#/c/{cid}/regles/{kind}/{ref}')
    fig = f'[data-key="vis-fig-{kind}-{ref}"]'
    p.wait_for_selector(f'{fig} use[href="/icones/{icone}.svg#i"]', state='attached', timeout=10000); settle(p, 400)
    box = p.evaluate(f'''() => {{ const u = document.querySelector('{fig} .vis-ico use'); const r = u && u.getBBox ? u.getBBox() : null;
      return r ? [r.width, r.height] : null; }}''')
    assert box and box[0] > 100 and box[1] > 100, f'{ref} : icône non dessinée {box}'
    assert p.evaluate(f'''() => getComputedStyle(document.querySelector('{fig} .vis-ico')).fill''') not in ('', 'none')
    return p.inner_text(f'{fig} .vis-cap')


@test('visuels fidèles : cinq créatures et trois objets ont le bon visuel ; les crédits listent les croquis', real=True)
def t_visuels_fideles(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    cj = None
    try:
        login(pn, 'noah')
        if pn.evaluate("location.hash.startsWith('#/campaigns')"):
            pn.click('a.ccard >> text=Mages de Toulouse')
        pn.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000); settle(pn, 400)
        cid = pn.evaluate("location.hash.split('/')[2]")
        # chaque croquis est servi comme une image SVG du même site
        r = pn.evaluate('''async () => { const x = await fetch('/icones/croquis/molosse-infernal.svg'); return [x.status, x.headers.get('content-type'), (await x.text()).slice(0, 60)]; }''')
        assert r[0] == 200 and 'svg' in (r[1] or '') and r[2].startswith('<svg'), r

        # MJ, anglais : les cinq créatures
        for ref, icone in CREATURES:
            cap = fiche(pn, cid, 'monstre', ref, icone)
            if icone.startswith('croquis/'):
                assert 'Original sketch by the Grimoire' in cap and 'CC BY' not in cap and 'game-icons' not in cap, f'{ref} : {cap}'
            else:
                assert 'Icon: Lorc' in cap and 'CC BY 3.0' in cap, f'{ref} : {cap}'
            if ref == 'hell-hound':
                no_overflow(pn, 'fiche du molosse infernal au PC')
                shot(pn, 'visuels_fideles_molosse_mj_en_1366')
        shot(pn, 'visuels_fideles_necronte_mj_en_1366')
        clean(pn); assert_clean(pn, 'noah')

        # joueur, français, téléphone : les trois objets, la vignette de la recherche, la page des crédits
        cj, pj = new_page(b, w=390, h=844, real=True)
        login(pj, 'remy'); settle(pj, 800)
        for kind, ref, icone in OBJETS:
            cap = fiche(pj, cid, kind, ref, icone)
            if icone.startswith('croquis/'):
                assert 'Croquis original du Grimoire' in cap and 'CC BY' not in cap, f'{ref} : {cap}'
                no_overflow(pj, 'fiche de l’arme ardente au téléphone')
                shot(pj, 'visuels_fideles_arme_ardente_fr_390')
            else:
                assert 'Icône : Lorc' in cap and 'CC BY 3.0' in cap, f'{ref} : {cap}'
        go(pj, f'#/c/{cid}/regles'); pj.wait_for_selector('#ou-srd-q', timeout=8000); settle(pj, 500)
        pj.fill('#ou-srd-q', 'arme ardente'); settle(pj, 900)
        pj.locator('[data-key="r-objet-flame-tongue"] .vis-thumb use[href="/icones/croquis/arme-ardente.svg#i"]').wait_for(state='attached', timeout=8000)
        pj.fill('#ou-srd-q', 'tieffelin'); settle(pj, 900)
        pj.locator('[data-key="r-espece-tiefling"] .vis-thumb use[href="/icones/croquis/tieffelin.svg#i"]').wait_for(state='attached', timeout=8000)
        no_overflow(pj, 'recherche avec croquis au téléphone')
        shot(pj, 'visuels_fideles_recherche_fr_390')

        go(pj, f'#/c/{cid}/regles?tab=credits')
        sec = '[data-key="vis-credits"] [data-key="cr-croquis"]'
        pj.wait_for_selector(f'{sec} .vis-cr-list li', timeout=8000); settle(pj, 400)
        txt = pj.inner_text(sec)
        assert 'Croquis originaux du Grimoire' in txt and 'molosse-infernal' in txt and 'kobold' in txt, txt[:300]
        n = pj.locator(f'{sec} .vis-cr-list li').count()
        assert n >= 15, n
        assert pj.locator(f'{sec} use[href="/icones/croquis/hibours.svg#i"]').count() == 1
        # les croquis ne sont pas comptés parmi les icônes de game-icons.net ni rangés sous un de leurs auteurs
        tout = pj.inner_text('[data-key="vis-credits"]')
        assert 'Icônes de Lorc' in tout and 'Icônes de Grimoire' not in tout, tout[:200]
        pj.locator(sec).scroll_into_view_if_needed(); settle(pj, 300)
        no_overflow(pj, 'crédits des croquis au téléphone')
        shot(pj, 'visuels_fideles_credits_fr_390')
        clean(pj); assert_clean(pj, 'remy')
    finally:
        if cj:
            cj.close()
        cn.close()

# -*- coding: utf-8 -*-
"""Fiche complète imprimable (2.8, J9) et chronique du personnage (2.8, J7) contre le VRAI serveur (run.py --real).

Julien (joueur, français, téléphone 390) crée un clerc de test. Noah (MJ, anglais, PC 1366) ouvre une soirée avec lui
(date en jeu), Julien tombe à 0 PV puis reçoit un objet magique, Noah clôt la soirée et donne de l'XP. Julien ouvre la
section « Chronique » de sa fiche puis l'écran Chronique : la soirée en chapitre avec sa date en jeu, la chute, l'objet
et l'XP rangés dedans ; il ajoute une ligne, donne une légende à la chute, masque puis rend la ligne de l'objet. Il
imprime sa fiche complète depuis le menu de la fiche (deux ou trois pages A4, impression émulée, PDF compté), avec puis
sans la chronique, puis la chronique seule. Noah imprime la même fiche en anglais (aucun mot de français dans les
textes de l'appli), lit la chronique sans pouvoir la modifier et la retrouve en annexe du livre de campagne.
Aucun débordement ; console propre ; captures « fiche_chronique_* »."""
import os
import shutil
import subprocess
import tempfile
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

CLERIC = {
    'name': 'Brann (test chronique)',
    'shareGroup': 'status',
    'sheet': {
        'species': 'dwarf', 'background': 'Acolyte', 'alignment': 'Neutral Good', 'player': 'Julien',
        'classes': [{'id': 'cleric', 'level': 5, 'subclass': 'life-domain'}],
        'abilities': {'str': 14, 'dex': 10, 'con': 14, 'int': 10, 'wis': 17, 'cha': 12}, 'skills': {'insight': 1, 'religion': 1, 'medicine': 1},
        'hp': {'max': 38, 'current': 38}, 'languages': ['Common', 'Dwarvish'], 'feats': ['alert'],
        'spells': [
            {'id': 'guidance', 'n': 'Guidance', 'fr': 'Assistance', 'lvl': 0, 'classId': 'cleric'},
            {'id': 'sacred-flame', 'n': 'Sacred Flame', 'fr': 'Flamme sacrée', 'lvl': 0, 'classId': 'cleric'},
            {'id': 'bless', 'n': 'Bless', 'fr': 'Bénédiction', 'lvl': 1, 'classId': 'cleric', 'prepared': True},
            {'id': 'cure-wounds', 'n': 'Cure Wounds', 'fr': 'Soins', 'lvl': 1, 'classId': 'cleric', 'prepared': True},
            {'id': 'spiritual-weapon', 'n': 'Spiritual Weapon', 'fr': 'Arme spirituelle', 'lvl': 2, 'classId': 'cleric', 'prepared': True},
            {'id': 'spirit-guardians', 'n': 'Spirit Guardians', 'fr': 'Esprits gardiens', 'lvl': 3, 'classId': 'cleric', 'prepared': True},
        ],
        'inventory': [
            {'id': 'i1', 'name': 'Masse d’armes', 'nameEn': 'Mace', 'qty': 1, 'weight': 4, 'equipped': True, 'cat': 'weapon',
             'weapon': {'die': '1d6', 'dmgType': 'bludgeoning', 'category': 'simple', 'kind': 'melee', 'srd': 'mace'}},
            {'id': 'i2', 'name': 'Cape de protection', 'nameEn': 'Cloak of Protection', 'qty': 1, 'cat': 'magic', 'attunement': True, 'equipped': True},
            {'id': 'i3', 'name': 'Rations', 'nameEn': 'Rations', 'qty': 5, 'weight': 2},
        ],
        'attuned': ['i2'], 'money': {'gp': 120, 'sp': 15},
        'creatures': [{'id': 'cr1', 'kind': 'other', 'name': 'Corbeau', 'hp': {'max': 2, 'current': 2}, 'ac': 12}],
        'notes': 'Fidèle de la déesse des moissons ; cherche le reliquaire perdu de son ordre.',
    },
}
LINE = 'A juré fidélité au temple de la moisson.'
LEGEND = 'Sauvé de justesse par Mass.'


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def wait_doc(p, sel):
    p.wait_for_selector(f'.view-imprimer {sel}', timeout=12000)
    p.evaluate('document.fonts.ready.then(() => 1)')
    settle(p, 400)


def pdf_pages(p, name):
    """Rendu imprimé (même moteur que test_imprimer.py) : interface cachée ; pages du PDF A4 (None sans pdfinfo)."""
    p.emulate_media(media='print')
    try:
        assert not p.locator('.pr-tools').is_visible(), 'barre d’outils imprimée'
        path = os.path.join(tempfile.gettempdir(), f'{name}.pdf')
        p.pdf(path=path, prefer_css_page_size=True, print_background=False)
    finally:
        p.emulate_media(media='screen')
    if not shutil.which('pdfinfo'):
        return None
    out = subprocess.run(['pdfinfo', path], capture_output=True, text=True).stdout
    size = [ln for ln in out.splitlines() if ln.startswith('Page size')]
    assert size and '(A4)' in size[0], f'format A4 attendu : {size}'
    return int([ln for ln in out.splitlines() if ln.startswith('Pages:')][0].split()[-1])


def no_toasts(p):
    """Les toasts du bas de l'écran (« Chronique : ligne masquée »…) couvrent les boutons du bas sur téléphone."""
    p.evaluate("document.querySelectorAll('#toasts .toast').forEach((e) => e.remove())")


def act(p, cid, chid, action, args):
    r = api(p, 'POST', f'/api/campaigns/{cid}/characters/{chid}/actions', {'action': action, 'args': args})
    assert r['status'] == 200, (action, r)
    return r


def form_fill(p, values):
    """Remplit le formulaire de la feuille ouverte (champs f-<id>) puis valide."""
    p.wait_for_selector('dialog.sheet[open] form.form', timeout=5000)
    for k, v in values.items():
        p.fill(f'dialog.sheet[open] [name="{k}"]', v)
    p.click('dialog.sheet[open] [data-ok]')
    settle(p, 500)
    no_toasts(p)


@test('fiche complète imprimable (2 ou 3 pages A4) et chronique du personnage (frise, ajout, légende, masquage, livre)', real=True)
def t_fiche_chronique(b):
    cj, pj = new_page(b, real=True)
    login(pj, 'julien')
    pj.wait_for_selector('.view-dashboard, .view-accueil, .view-fiche', timeout=10000); settle(pj, 300)
    cid = pj.evaluate("location.hash.split('/')[2]")
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 300)
    r = api(pj, 'POST', f'/api/campaigns/{cid}/characters', CLERIC)
    assert r['status'] in (200, 201), r
    chid = r['body']['id']
    sid = None
    try:
        # une soirée du MJ avec Brann (date en jeu), ce qui s'y passe, puis la clôture et l'XP
        s = api(pn, 'POST', f'/api/campaigns/{cid}/sessions', {'title': 'Session 7 — Les moissons', 'number': 7, 'gameDate': {'year': 1492, 'dayOfYear': 120}, 'characterIds': [chid]})
        assert s['status'] == 201, s
        sid = s['body']['id']
        act(pj, cid, chid, 'damage', {'amount': 38})
        act(pj, cid, chid, 'heal', {'amount': 10})
        act(pj, cid, chid, 'itemAdd', {'name': 'Anneau de nage', 'nameEn': 'Ring of Swimming', 'cat': 'magic', 'qty': 1})
        assert api(pn, 'POST', f'/api/campaigns/{cid}/sessions/{sid}/end', {})['status'] == 200
        xp = api(pn, 'POST', f'/api/campaigns/{cid}/xp-awards', {'awards': [{'characterId': chid, 'amount': 450}], 'reason': 'Les moissons', 'sessionId': sid})
        assert xp['status'] == 201, xp

        # ---------------------------------------------------------------- Julien : section de la fiche, écran Chronique
        go(pj, f'#/c/{cid}/fiche/{chid}')
        pj.wait_for_selector('[data-key="chron"] .chr-counts', timeout=12000)
        sec = pj.inner_text('[data-key="chron"]')
        assert '1 chute à 0 PV' in sec and '1 objet magique' in sec, sec
        pj.locator('[data-key="chron"]').scroll_into_view_if_needed(); settle(pj, 200)
        shot(pj, 'fiche_chronique_section_fr_390')
        pj.click('[data-key="chron"] a[href*="/chronique/"]')
        pj.wait_for_selector('.view-chronique .chr-line', timeout=12000); settle(pj, 400)
        chap = pj.locator('.chr-it.k-session', has_text='Session 7')
        assert chap.count() == 1, pj.inner_text('.chr-line')
        t = chap.inner_text()
        assert '1492' in t, f'date en jeu de la soirée : {t}'
        for needle in ['Chute à 0 PV', 'Ring of Swimming (Anneau de nage)', '+450 XP']:
            assert needle in t, f'{needle!r} absent du chapitre : {t}'
        assert pj.locator('.chr-it.k-created').count() == 1
        assert pj.locator('[data-a="chr-add"]').count() == 1, 'le joueur enrichit sa chronique'
        no_overflow(pj, 'chronique 390')
        shot(pj, 'fiche_chronique_frise_fr_390')

        # une ligne écrite à la main (date en jeu libre)
        pj.click('[data-a="chr-add"]')
        form_fill(pj, {'text': LINE, 'game': '3e jour des moissons'})
        pj.wait_for_selector(f'.chr-it.k-manual:has-text("{LINE}")', timeout=8000)
        assert '3e jour des moissons' in pj.inner_text('.chr-it.k-manual')
        # une légende sous la chute
        no_toasts(pj)
        pj.click('.chr-it.k-fall [data-a="chr-line"]')
        pj.wait_for_selector('dialog.sheet[open].chr-menu', timeout=5000)
        pj.click('dialog.sheet[open].chr-menu [data-op="legend"]')
        form_fill(pj, {'text': LEGEND})
        pj.wait_for_selector(f'.chr-it.k-fall .chr-legend:has-text("{LEGEND}")', timeout=8000)
        # la ligne de l'objet masquée, puis rendue
        no_toasts(pj)
        pj.click('.chr-it.k-item [data-a="chr-line"]')
        pj.wait_for_selector('dialog.sheet[open].chr-menu', timeout=5000)
        pj.click('dialog.sheet[open].chr-menu [data-op="hide"]')
        pj.wait_for_selector('.chr-hidden summary:has-text("1 ligne masquée")', timeout=8000)
        assert pj.locator('.chr-it.k-item').count() == 0
        no_toasts(pj)
        pj.click('.chr-hidden summary'); settle(pj, 300)
        no_overflow(pj, 'chronique enrichie 390')
        shot(pj, 'fiche_chronique_enrichie_fr_390')
        no_toasts(pj)
        pj.click('[data-a="chr-show"]')
        pj.wait_for_selector('.chr-it.k-item', timeout=8000)
        assert pj.locator('.chr-hidden').count() == 0

        # ---------------------------------------------------------------- Julien : fiche complète imprimable
        go(pj, f'#/c/{cid}/fiche/{chid}')
        pj.wait_for_selector('[data-a="f-menu"]', timeout=10000)
        pj.click('[data-a="f-menu"]')
        pj.wait_for_selector('dialog.sheet[open].fd-fiche-menu', timeout=5000)
        pj.click('dialog.sheet[open].fd-fiche-menu [data-a="pr-go"][data-href*="/imprimer/fiche/"]')
        wait_doc(pj, '.pr-fx')
        t = pj.inner_text('.pr-doc')
        for needle in ['Brann (test chronique)', 'Cleric (Clerc) 5', 'Classe d’armure', 'Points de vie', 'Insight (Intuition)', 'Formation aux armures',
                       'Aptitudes et dons', 'Channel Divinity (Conduit divin)', 'Preserve Life (Survivance)', 'Alert (Vigilant)', 'Sorts', 'Bless (Bénédiction)',
                       'Inventaire et argent', 'Cape de protection', '120 po', 'Corbeau', 'Notes', 'reliquaire perdu', 'Acolyte']:
            assert needle.lower() in t.lower(), f'fiche complète : {needle!r} absent'
        assert 'A juré fidélité' not in t, 'la chronique ne s’imprime que sur demande'
        sheets = pj.locator('.pr-fx').count()
        assert 2 <= sheets <= 3, f'{sheets} feuilles'
        assert '38' in pj.inner_text('.pr-fx-vitals'), 'PV maximum'
        no_overflow(pj, 'fiche complète 390')
        no_toasts(pj)
        shot(pj, 'fiche_chronique_imprimer_fr_390')
        n = pdf_pages(pj, 'fiche-complete-fr')
        assert n is None or 2 <= n <= 3, f'{n} pages A4'
        # avec la chronique (lignes marquantes : pas l'XP)
        pj.click('label:has(input[data-a="pr-fx"][data-k="chron"])')
        pj.wait_for_selector('.pr-fx [data-key="b-chron"] .chr-line', timeout=10000); settle(pj, 300)
        tc = pj.inner_text('[data-key="b-chron"]')
        assert LINE in tc and LEGEND in tc and 'Chute à 0 PV' in tc and '+450 XP' not in tc, tc
        n2 = pdf_pages(pj, 'fiche-complete-chronique-fr')
        assert n2 is None or n <= n2 <= 4, (n, n2)
        # textes complets des aptitudes : autant de pages ou plus
        pj.click('label:has(input[data-k="fx_full"])'); settle(pj, 500)
        assert 'Disciple of Life' in pj.inner_text('[data-key="b-feats"]') and pj.locator('[data-key="b-feats"] .pr-ref').count() == 0
        n3 = pdf_pages(pj, 'fiche-complete-textes-fr')
        assert n3 is None or n3 >= n2, (n2, n3)
        pj.click('label:has(input[data-k="fx_full"])'); settle(pj, 300)
        # sans les sorts ni l'inventaire : moins de blocs
        pj.click('label:has(input[data-a="pr-fx"][data-k="magic"])'); settle(pj, 300)
        pj.click('label:has(input[data-a="pr-fx"][data-k="inv"])'); settle(pj, 300)
        assert pj.locator('[data-key="b-magic"]').count() == 0 and pj.locator('[data-key="b-inv"]').count() == 0
        # la chronique seule, depuis l'écran Chronique
        go(pj, f'#/c/{cid}/chronique/{chid}')
        pj.wait_for_selector('.view-chronique a[href*="/imprimer/chronique/"]', timeout=10000)
        pj.click('.view-chronique a[href*="/imprimer/chronique/"]')
        wait_doc(pj, '.pr-chron')
        assert LINE in pj.inner_text('.pr-chron') and '+450 XP' in pj.inner_text('.pr-chron')
        assert pj.locator('.pr-chron [data-a]').count() == 0, 'aucun bouton imprimé'
        no_toasts(pj)
        shot(pj, 'fiche_chronique_imprimer_chronique_fr_390')
        assert (pdf_pages(pj, 'chronique-fr') or 1) >= 1
        clean(pj)
        assert_clean(pj, 'julien')

        # ---------------------------------------------------------------- Noah (MJ, anglais, PC) : même fiche, chronique, livre
        go(pn, f'#/c/{cid}/imprimer/fiche/{chid}')
        wait_doc(pn, '.pr-fx')
        t = pn.inner_text('.pr-doc')
        for needle in ['Cleric 5', 'Armor Class', 'Skills', 'Insight', 'Armor Training', 'Features and feats', 'Channel Divinity', 'Spells', 'Bless', 'Inventory and money', '120 gp']:
            assert needle.lower() in t.lower(), f'full sheet: {needle!r} missing'
        # textes de l'appli : zéro français (le nom et les notes sont ceux du joueur)
        for fr in ['Classe d’armure', 'Compétences', 'Clerc', 'Bénédiction', 'Conduit divin', 'Aptitudes', 'Inventaire', '120 po', 'Joueur']:
            assert fr.lower() not in t.lower(), f'French in English sheet: {fr!r}'
        no_overflow(pn, 'full sheet 1366')
        shot(pn, 'fiche_chronique_imprimer_en_1366')
        n = pdf_pages(pn, 'fiche-complete-en')
        assert n is None or 2 <= n <= 3, f'{n} pages A4'
        go(pn, f'#/c/{cid}/chronique/{chid}')
        pn.wait_for_selector('.view-chronique .chr-line', timeout=12000); settle(pn, 400)
        t = pn.inner_text('.view-chronique')
        assert 'Dropped to 0 HP' in t and 'Session 7' in t and LINE in t and LEGEND in t, t
        assert pn.locator('[data-a="chr-add"]').count() == 0 and pn.locator('[data-a="chr-line"]').count() == 0, 'le MJ lit, le joueur écrit'
        for fr in ['Chute', 'Session de jeu', 'Début de l’aventure', 'Objet magique']:
            assert fr not in t, f'French in English chronicle: {fr!r}'
        no_overflow(pn, 'chronicle 1366')
        shot(pn, 'fiche_chronique_frise_en_1366')
        go(pn, f'#/c/{cid}/livre')
        pn.wait_for_selector('.view-livre [data-key="chronicles"]', timeout=12000); settle(pn, 300)
        assert pn.locator('.ou-bchr', has_text='Brann (test chronique)').count() == 1
        pn.locator('.ou-bchr', has_text='Brann (test chronique)').scroll_into_view_if_needed(); settle(pn, 200)
        shot(pn, 'fiche_chronique_livre_en_1366')
        clean(pn)
        assert_clean(pn, 'noah')
    finally:
        api(pj, 'DELETE', f'/api/campaigns/{cid}/characters/{chid}')
        if sid:
            api(pn, 'DELETE', f'/api/campaigns/{cid}/entries/{sid}')
        cj.close()
        cn.close()

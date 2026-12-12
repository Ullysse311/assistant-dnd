# -*- coding: utf-8 -*-
"""3.0 (lot 3, chantier palette-annuler) contre le VRAI serveur (run.py --real) :
- UX1 palette de commandes : Ctrl+K, aller à un écran, soigner, lancer 2d6+3, jet de Discrétion, chercher un PNJ,
  récents, combobox (aria-activedescendant, nombre annoncé), loupe de l'en-tête ; invité : navigation et recherche seules ;
- UX6 annuler partout : annuler / rétablir (Ctrl+Z, Ctrl+Maj+Z) sur la fiche, le wiki et le combat ; corbeille unique
  (supprimer puis restaurer, ancienne adresse wiki?trash=1, un joueur ne voit pas la corbeille d'un autre) ;
- UX15 mode « une main » au téléphone : bouton flottant selon l'écran, côté gaucher, jamais devant le clavier."""
import re
import time
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, PASSWORD

UNIQ = str(int(time.time()))[-6:]


def clean(p, extra=()):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 429' not in e
                   and not any(f'status of {s}' in e for s in extra)]


def list_text(p):
    """Texte de la liste de la palette (titres de groupe en capitales par la feuille de style : comparés en minuscules)."""
    return p.inner_text('#pal-list').lower()


def deleted(p, path):
    """L'auteur relit une entrée à la corbeille (deletedAt) ; les autres reçoivent 404."""
    r = api(p, 'GET', path)
    return r['status'] == 404 or bool((r['body'] or {}).get('deletedAt'))


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def open_as(b, user, w=1366, h=900, lang='fr', touch=False):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang, touch=touch)
    for attempt in range(4):
        p.wait_for_selector('form[data-form="login"]')
        p.fill('#f-username', user); p.fill('#f-password', PASSWORD)
        p.click('form[data-form="login"] button[type="submit"]')
        try:
            p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=8000)
            break
        except Exception:  # noqa: BLE001
            if attempt == 3:
                raise
            p.errors[:] = [e for e in p.errors if 'status of 429' not in e]
            p.wait_for_timeout(20000)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    settle(p, 500)
    return ctx, p, p.evaluate("location.hash.split('/')[2]")


def palette(p, text=None):
    """Ouvre la palette au clavier (Ctrl+K) et tape le texte."""
    p.keyboard.press('Control+k')
    p.wait_for_selector('dialog.sheet[open] #pal-q', timeout=5000); settle(p, 200)
    if text is not None:
        p.type('#pal-q', text, delay=15); settle(p, 350)


def hp_of(p, cid, char):
    return api(p, 'GET', f'/api/campaigns/{cid}/characters/{char}')['body']['sheet']['hp']['current']


def wait_hp(p, cid, char, value, label=''):
    for _ in range(30):
        if hp_of(p, cid, char) == value:
            return
        p.wait_for_timeout(200)
    assert hp_of(p, cid, char) == value, f'{label} : PV {hp_of(p, cid, char)} au lieu de {value}'


@test('palette (UX1) : Ctrl+K, combobox au clavier, aller à la carte, soigner, 2d6+3, jet de Discrétion, chercher un PNJ, récents, loupe', real=True)
def t_palette(b):
    ctx, p, cid = open_as(b, 'julien')
    B = f'/api/campaigns/{cid}'
    tobin = next(c for c in api(p, 'GET', f'{B}/characters')['body']['items'] if c.get('mine'))
    go(p, f'#/c/{cid}/wiki'); settle(p, 900)
    # combobox : rôle, liste reliée, option choisie suivie au clavier, nombre de résultats annoncé
    palette(p, 'r')
    q = p.locator('#pal-q')
    assert q.get_attribute('role') == 'combobox' and q.get_attribute('aria-controls') == 'pal-list'
    assert p.locator('#pal-list[role="listbox"] [role="option"]').count() >= 2
    assert q.get_attribute('aria-activedescendant') == 'pal-o-0'
    p.keyboard.press('ArrowDown'); settle(p, 100)
    assert q.get_attribute('aria-activedescendant') == 'pal-o-1'
    assert p.locator('#pal-o-1[aria-selected="true"]').count() == 1
    p.keyboard.press('ArrowUp'); settle(p, 100)
    assert q.get_attribute('aria-activedescendant') == 'pal-o-0'
    assert 'résultat' in p.inner_text('#pal-count')
    # aller à un écran par son nom
    p.fill('#pal-q', ''); p.type('#pal-q', 'carte', delay=15); settle(p, 300)
    assert 'aller à' in list_text(p) and 'Carte' in p.inner_text('#pal-o-0'), p.inner_text('#pal-list')
    shot(p, 'palette_aller_1366')
    p.keyboard.press('Enter'); settle(p, 900)
    assert p.locator('dialog.sheet[open] #pal-q').count() == 0, 'la palette se referme'
    assert p.evaluate("location.hash").endswith('/carte'), p.evaluate("location.hash")
    # soigner (commande de la fiche, même route que la fiche) : dégâts d'abord, puis « soigner 3 »
    hp0 = hp_of(p, cid, tobin['id'])
    palette(p, '-5 essai'); p.keyboard.press('Enter'); settle(p, 900)
    wait_hp(p, cid, tobin['id'], max(0, hp0 - 5), 'dégâts')
    palette(p, 'soigner 3')
    assert 'faire' in list_text(p) and '→' in p.inner_text('#esp-cmd-p-global')
    p.keyboard.press('Enter'); settle(p, 900)
    wait_hp(p, cid, tobin['id'], max(0, hp0 - 5) + 3, 'soins')
    palette(p, 'soin 2'); p.keyboard.press('Enter'); settle(p, 900)
    wait_hp(p, cid, tobin['id'], hp0, 'retour aux PV de départ')
    # dés : « 2d6+3 » dans le groupe Lancer, résultat en message
    palette(p, '2d6+3')
    assert 'lancer' in list_text(p) and '2d6+3' in p.inner_text('#pal-o-0')
    p.keyboard.press('Enter'); settle(p, 1000)
    assert re.search(r'2d6\+3.*→\s*\d+', p.inner_text('#toasts')), p.inner_text('#toasts')
    # jet de la fiche : « jet de Discrétion » avec le bonus de Tobin
    palette(p, 'jet de Discrétion')
    first = p.inner_text('#pal-o-0')
    assert 'Discrétion' in first and '1d20' in first, first
    p.keyboard.press('Enter'); settle(p, 1000)
    assert re.search(r'Discrétion.*→\s*\d+', p.inner_text('#toasts')), p.inner_text('#toasts')
    # chercher un PNJ : la recherche existante (serveur) dans le groupe Chercher
    palette(p, 'Wilma')
    p.wait_for_selector('#pal-list .pal-r', timeout=6000); settle(p, 200)
    assert 'chercher' in list_text(p)
    assert p.locator('#pal-q').get_attribute('aria-activedescendant') == 'pal-o-0'
    assert 'Wilma' in p.inner_text('#pal-o-0')
    shot(p, 'palette_chercher_1366')
    p.keyboard.press('Enter'); settle(p, 1200)
    assert '/wiki/' in p.evaluate("location.hash") and 'Wilma' in p.inner_text('.wk-head h1')
    # palette vide : les récents (dernier en tête), puis Échap la referme
    palette(p)
    assert p.locator('#pal-g-recent').count() == 1 and 'Wilma' in p.inner_text('#pal-o-0'), p.inner_text('#pal-list')
    p.keyboard.press('Escape'); settle(p, 300)
    assert p.locator('dialog.sheet[open] #pal-q').count() == 0
    # Maj+Entrée au PC (intégration du lot 3, UX17) : le résultat s'ouvre dans le panneau latéral, l'écran ne change pas
    here = p.evaluate("location.hash")
    palette(p, 'Wilma')
    p.wait_for_selector('#pal-list .pal-r', timeout=6000); settle(p, 200)
    p.keyboard.press('Shift+Enter')
    p.wait_for_selector('#panneau-gp:not([hidden]) iframe.gp-pn-cadre:not(.gp-pn-charge)', timeout=15000)
    assert p.locator('dialog.sheet[open] #pal-q').count() == 0, 'la palette se referme'
    assert p.evaluate("location.hash") == here, 'l’écran ne change pas'
    p.wait_for_function("(() => { const f = document.querySelector('#panneau-gp iframe'); try { return f.contentWindow.location.hash.includes('/wiki/') } catch (e) { return false } })()", timeout=10000)
    p.focus('#view'); p.keyboard.press('Escape')
    p.wait_for_function("!document.documentElement.classList.contains('gp-pn-ouvert')", timeout=4000)
    # texte inconnu : la palette reste ouverte, la barre le dit
    palette(p, 'zzz blabla')
    assert p.locator('#esp-cmd-p-global.warn').count() == 1
    p.keyboard.press('Enter'); settle(p, 600)
    assert p.locator('dialog.sheet[open] #pal-q').count() == 1
    p.keyboard.press('Escape'); settle(p, 300)
    # téléphone : deux actions dans l'en-tête, comme le prototype (4.0, premium-finitions) : avec quelque chose à annuler
    # (les PV ci-dessus), « Annuler » prend la place de la loupe et la recherche est dans le menu « … », d'où elle ouvre la
    # même palette ; rien à annuler (page rechargée : la pile vit dans l'onglet) → la loupe de l'en-tête ouvre la palette
    p.set_viewport_size({'width': 390, 'height': 844}); settle(p, 400)
    assert p.locator('#top [data-a="undo"]:not([disabled])').count() == 1 and p.locator('#top [data-key="find"]').count() == 0
    p.click('#top [data-a="menu-open"]'); p.wait_for_selector('dialog.sheet[open] .menu-sheet [data-a="palette-open"]', timeout=3000)
    p.click('dialog.sheet[open] .menu-sheet [data-a="palette-open"]'); settle(p, 400)
    assert p.locator('dialog.sheet[open] #pal-q').count() == 1, 'la recherche du menu ouvre la palette'
    p.keyboard.press('Escape'); settle(p, 300)
    p.reload(); p.wait_for_selector('#top [data-key="find"]', timeout=10000); settle(p, 600)
    assert p.locator('#top [data-a="undo"]').count() == 0
    p.click('#top [data-key="find"]'); settle(p, 400)
    assert p.locator('dialog.sheet[open] #pal-q').count() == 1
    p.type('#pal-q', 'sac', delay=15); settle(p, 300)
    no_overflow(p, 'palette 390')
    shot(p, 'palette_390')
    p.keyboard.press('Enter'); settle(p, 900)
    assert p.evaluate("location.hash").endswith('/sac')
    clean(p); assert_clean(p, 'julien palette')
    ctx.close()


@test('palette (UX1) : invité (navigation et recherche, ni commande ni dés) ; anglais sans mot français', real=True)
def t_palette_guest(b):
    ctx, p, cid = open_as(b, 'visiteur', w=390, h=844)
    p.click('#top [data-key="find"]'); settle(p, 400)
    assert p.locator('dialog.sheet[open] #pal-q').count() == 1
    assert p.locator('dialog.sheet[open] .esp-cmd').count() == 0, 'pas de barre de commande pour un invité'
    p.type('#pal-q', '2d6+3', delay=15); settle(p, 300)
    assert 'lancer' not in list_text(p)
    p.fill('#pal-q', ''); p.type('#pal-q', 'base commune', delay=15); settle(p, 300)
    assert 'Base commune' in p.inner_text('#pal-o-0')
    p.keyboard.press('Enter'); settle(p, 900)
    assert p.evaluate("location.hash").endswith('/wiki')
    clean(p); assert_clean(p, 'visiteur')
    ctx.close()
    ctx, p, cid = open_as(b, 'sarah', lang='en')
    palette(p, 'heal 2')
    txt = p.inner_text('dialog.sheet[open]')
    assert 'do' in list_text(p).split() and 'HP' in p.inner_text('#esp-cmd-p-global'), txt
    assert not re.search(r'[éèàùç]|\b(aller|faire|chercher|lancer|résultat)\b', txt.lower()), txt
    p.fill('#pal-q', ''); p.type('#pal-q', 'stealth check', delay=15); settle(p, 300)
    assert 'Stealth' in p.inner_text('#pal-o-0')
    shot(p, 'palette_en_1366')
    p.keyboard.press('Escape'); settle(p, 300)
    clean(p); assert_clean(p, 'sarah')
    ctx.close()


@test('annuler partout (UX6) : annuler puis rétablir sur la fiche, le wiki et le combat (Ctrl+Z, Ctrl+Maj+Z, « Annulé · Rétablir »)', real=True)
def t_undo(b):
    ctx, p, cid = open_as(b, 'julien')
    B = f'/api/campaigns/{cid}'
    tobin = next(c for c in api(p, 'GET', f'{B}/characters')['body']['items'] if c.get('mine'))
    # fiche : dégâts, Ctrl+Z, Ctrl+Maj+Z, puis Ctrl+Z pour revenir
    go(p, f'#/c/{cid}/fiche'); settle(p, 1200)
    hp0 = hp_of(p, cid, tobin['id'])
    palette(p, '-4 essai'); p.keyboard.press('Enter'); settle(p, 900)
    wait_hp(p, cid, tobin['id'], max(0, hp0 - 4), 'dégâts')
    p.keyboard.press('Control+z'); settle(p, 900)
    wait_hp(p, cid, tobin['id'], hp0, 'annuler (fiche)')
    assert 'Annulé' in p.inner_text('#toasts') and 'Rétablir' in p.inner_text('#toasts'), p.inner_text('#toasts')
    p.keyboard.press('Control+Shift+z'); settle(p, 900)
    wait_hp(p, cid, tobin['id'], max(0, hp0 - 4), 'rétablir (fiche)')
    assert 'Rétabli' in p.inner_text('#toasts')
    p.keyboard.press('Control+z'); settle(p, 900)
    wait_hp(p, cid, tobin['id'], hp0, 'annuler encore (fiche)')
    # wiki : modifier une page, annuler (texte d'avant), rétablir (texte d'après) ; menu « Rétablir »
    e = api(p, 'POST', f'{B}/entries', {'type': 'npc', 'title': f'PNJ annulable {UNIQ}', 'body': 'Texte d’origine.', 'visibility': 'private'})['body']
    go(p, f'#/c/{cid}/wiki/{e["id"]}'); settle(p, 1200)
    p.click('[data-a="wk-edit"]'); p.wait_for_selector('#wk-body')
    p.fill('#wk-body', 'Texte corrigé.')
    p.click('form[data-form="wk-save"] button[type="submit"]'); settle(p, 1200)
    assert api(p, 'GET', f'{B}/entries/{e["id"]}')['body']['body'] == 'Texte corrigé.'
    p.click('#top [data-a="undo"]'); settle(p, 1200)
    assert api(p, 'GET', f'{B}/entries/{e["id"]}')['body']['body'] == 'Texte d’origine.'
    p.click('#top [data-a="menu-open"]'); settle(p, 400)
    assert p.locator('dialog.sheet[open] [data-a="redo"]').count() == 1, 'menu : Rétablir'
    p.click('dialog.sheet[open] [data-a="redo"]'); settle(p, 1200)
    assert api(p, 'GET', f'{B}/entries/{e["id"]}')['body']['body'] == 'Texte corrigé.'
    # wiki : mettre à la corbeille, annuler (restaurée), rétablir (de nouveau à la corbeille)
    go(p, f'#/c/{cid}/wiki/{e["id"]}'); settle(p, 1000)
    p.click('[data-a="wk-trash"]'); settle(p, 400)
    if p.locator('dialog.sheet[open] [data-ok]').count():
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 900)
    assert deleted(p, f'{B}/entries/{e["id"]}'), 'à la corbeille'
    p.keyboard.press('Control+z'); settle(p, 1200)
    assert not deleted(p, f'{B}/entries/{e["id"]}'), 'annuler restaure la page'
    p.keyboard.press('Control+y'); settle(p, 1200)
    assert deleted(p, f'{B}/entries/{e["id"]}'), 'rétablir la remet à la corbeille'
    clean(p); assert_clean(p, 'julien annuler')
    ctx.close()
    # combat (MJ) : tour suivant, annuler (retour au combattant d'avant), rétablir ; depuis la palette
    ctx, p, cid = open_as(b, 'noah', lang='en')
    B = f'/api/campaigns/{cid}'
    cur = api(p, 'GET', f'{B}/combat')['body'].get('current')
    if cur:
        api(p, 'POST', f"{B}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})
    cb = api(p, 'POST', f'{B}/combats', {'name': f'Undo {UNIQ}', 'combatants': [{'kind': 'npc', 'name': f'Goblin {i}', 'init': 20 - i, 'hp': 7} for i in range(1, 4)]})
    assert cb['status'] == 201, cb
    go(p, f'#/c/{cid}/combat'); p.wait_for_selector('[data-a="cb-next"]', timeout=8000); settle(p, 600)
    t0 = api(p, 'GET', f'{B}/combat')['body']['current']['turnId']
    p.click('[data-a="cb-next"]'); settle(p, 1000)
    t1 = api(p, 'GET', f'{B}/combat')['body']['current']['turnId']
    assert t1 != t0
    p.keyboard.press('Control+z'); settle(p, 1200)
    assert api(p, 'GET', f'{B}/combat')['body']['current']['turnId'] == t0, 'annuler ramène le tour'
    assert 'Undone' in p.inner_text('#toasts') and 'Redo' in p.inner_text('#toasts'), p.inner_text('#toasts')
    p.keyboard.press('Control+Shift+z'); settle(p, 1200)
    assert api(p, 'GET', f'{B}/combat')['body']['current']['turnId'] == t1, 'rétablir refait le tour'
    # palette vide sur le combat : « Next turn » proposé
    palette(p)
    assert 'Next turn' in p.inner_text('#pal-list'), p.inner_text('#pal-list')
    p.locator('#pal-list [role="option"]', has_text='Next turn').click(); settle(p, 1200)
    assert api(p, 'GET', f'{B}/combat')['body']['current']['turnId'] not in (t0, t1)
    shot(p, 'annuler_combat_1366_en')
    cur = api(p, 'GET', f'{B}/combat')['body'].get('current')
    api(p, 'POST', f"{B}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})
    clean(p); assert_clean(p, 'noah combat')
    ctx.close()


@test('corbeille unique (UX6) : supprimer puis restaurer, supprimer pour de bon, ancienne adresse, un joueur ne voit pas la corbeille d’un autre', real=True)
def t_trash(b):
    ctx, p, cid = open_as(b, 'julien')
    B = f'/api/campaigns/{cid}'
    title = f'Note à jeter {UNIQ}'
    e = api(p, 'POST', f'{B}/entries', {'type': 'note', 'title': title, 'body': 'Brouillon.', 'visibility': 'private'})['body']
    assert api(p, 'DELETE', f'{B}/entries/{e["id"]}')['status'] in (200, 204)
    # ancienne adresse de la corbeille du wiki : elle mène à la corbeille unique
    go(p, f'#/c/{cid}/wiki?trash=1'); settle(p, 1500)
    assert p.evaluate("location.hash").endswith('/corbeille'), p.evaluate("location.hash")
    row = p.locator(f'li.tr-item:has-text("{title}")')
    assert row.count() == 1, p.inner_text('#view')
    assert 'jours' in row.inner_text() or 'dernier jour' in row.inner_text()
    shot(p, 'corbeille_1366')
    row.locator('[data-a="wk-restore"]').click(); settle(p, 1200)
    assert not deleted(p, f'{B}/entries/{e["id"]}'), 'restaurée'
    assert p.locator(f'li.tr-item:has-text("{title}")').count() == 0
    # Rémy (autre joueur) ne voit pas la corbeille de Julien
    assert api(p, 'DELETE', f'{B}/entries/{e["id"]}')['status'] in (200, 204)
    ctx2, p2, _ = open_as(b, 'remy', w=390, h=844)
    items = api(p2, 'GET', f'{B}/trash')['body']['items']
    assert not any(x['id'] == e['id'] for x in items), 'corbeille de Julien visible chez Rémy'
    assert api(p2, 'POST', f'{B}/trash/{e["id"]}/restore')['status'] == 404
    go(p2, f'#/c/{cid}/corbeille'); settle(p2, 1200)
    assert title not in p2.inner_text('#view')
    no_overflow(p2, 'corbeille 390')
    shot(p2, 'corbeille_remy_390')
    clean(p2, extra=(404,)); assert_clean(p2, 'remy corbeille')  # 404 : la restauration refusée ci-dessus
    ctx2.close()
    # supprimer pour de bon (confirmation)
    go(p, f'#/c/{cid}/corbeille'); settle(p, 1200)
    p.locator(f'li.tr-item:has-text("{title}") [data-a="wk-purge"]').click(); settle(p, 400)
    p.click('dialog.sheet[open] [data-ok]'); settle(p, 1200)
    assert not any(x['id'] == e['id'] for x in api(p, 'GET', f'{B}/trash')['body']['items'])
    # le menu du compte mène à la corbeille
    go(p, f'#/c/{cid}/wiki'); settle(p, 900)
    p.click('#top [data-a="menu-open"]'); settle(p, 400)
    p.click('dialog.sheet[open] a[href$="/corbeille"]'); settle(p, 1000)
    assert p.evaluate("location.hash").endswith('/corbeille')
    clean(p); assert_clean(p, 'julien corbeille')
    ctx.close()


def fab(p):
    return p.locator('#pouce .umain-fab')


def zone_libre(p):
    """Fait défiler jusqu'à une position où aucun champ ne passe sous le bouton (il s'y montre de nouveau). 4.0 : au
    téléphone, le pavé de PV d'un personnage blessé est juste sous le bouton en haut de la fiche ; le bouton s'y efface,
    comme devant tout champ."""
    h = p.evaluate('document.documentElement.scrollHeight - innerHeight')
    for y in range(0, max(1, int(h)) + 1, 60):
        p.evaluate('(y) => window.scrollTo(0, y)', y); settle(p, 250)
        if fab(p).is_visible():
            return y
    raise AssertionError('aucune position où le bouton se montre')


def wait_pref(p, key, value):
    for _ in range(30):
        if (api(p, 'GET', '/api/me')['body']['user'].get('prefs') or {}).get(key) == value:
            return
        p.wait_for_timeout(200)
    raise AssertionError(f'préférence {key} != {value}')


# hauteur de la première ligne de l'en-tête (titre, actions) : jusqu'aux onglets de l'espace ou au bandeau du personnage
# s'ils sont dessous (4.0 premium : les pilules de l'espace sont dans l'en-tête, entre la première ligne et le bandeau)
PREMIERE_LIGNE = """() => { const r = document.querySelector('#top .top-row'); const top = r.getBoundingClientRect().top;
  const sous = Array.from(r.querySelectorAll(':scope > #subnav, :scope > .top-hud')).filter((e) => e.offsetParent && e.getBoundingClientRect().top > top + 8).map((e) => e.getBoundingClientRect().top);
  return (sous.length ? Math.min(...sous) : r.getBoundingClientRect().bottom) - top; }"""


@test('mode une main (UX15) : réglage du compte, bouton sous le pouce selon l’écran (PV, noter, tour suivant du MJ), appui long, Maj+F10, gaucher, caché pendant la saisie, jamais sur l’écran de table', real=True)
def t_one_hand(b):
    ctx, p, cid = open_as(b, 'julien', w=390, h=844, touch=True)
    B = f'/api/campaigns/{cid}'
    tobin = next(c for c in api(p, 'GET', f'{B}/characters')['body']['items'] if c.get('mine'))
    # sans le réglage : aucun bouton (core/pouce.js n'est même pas chargé)
    go(p, f'#/c/{cid}/fiche'); settle(p, 1200)
    assert p.locator('#pouce').count() == 0
    top_h0 = p.evaluate(PREMIERE_LIGNE)
    shot(p, 'une_main_avant_390')
    # réglage du compte (Réglages > Apparence)
    go(p, f'#/c/{cid}/settings/apparence'); settle(p, 1500)
    sec = p.locator('[data-key="a-onehand"]')
    assert sec.count() == 1, 'réglage « Une main »'
    sec.locator('input[data-k="oneHand"]').check(); settle(p, 900)
    wait_pref(p, 'oneHand', True)
    assert p.evaluate("document.documentElement.classList.contains('une-main')")
    assert fab(p).is_visible(), 'bouton dès les réglages'
    shot(p, 'une_main_reglages_390')
    # fiche : « Soigner ou dégâts », à droite, sous le pouce ; il ouvre le pavé de PV
    go(p, f'#/c/{cid}/fiche'); settle(p, 1200)
    assert 'Soigner' in fab(p).get_attribute('aria-label'), fab(p).get_attribute('aria-label')
    box = fab(p).bounding_box()
    assert box['x'] > 390 / 2 and box['y'] > 844 * 0.7, box
    assert box['width'] >= 44 and box['height'] >= 44
    # 4.0 : le bandeau du personnage est la seconde ligne de l'en-tête (au téléphone) ; c'est la première, celle du
    # titre, que le mode une main resserre (la coquille de la 4.0 premium la fait déjà de 44 px au téléphone : le mode une
    # main la garde compacte, jamais plus haute)
    top_h = p.evaluate(PREMIERE_LIGNE)
    assert top_h <= 46 and top_h <= top_h0, f'en-tête compact : {top_h} (sans le réglage : {top_h0})'
    shot(p, 'une_main_fiche_390')
    hp0 = hp_of(p, cid, tobin['id'])
    fab(p).tap(); p.wait_for_selector('dialog.sheet.hp-sheet[open]', timeout=5000); settle(p, 300)
    p.fill('dialog.sheet.hp-sheet[open] #f-amount', '2')
    p.click('dialog.sheet.hp-sheet[open] [data-ok]'); settle(p, 900)
    wait_hp(p, cid, tobin['id'], max(0, hp0 - 2), 'dégâts depuis le bouton')
    # appui long : les autres actions, dont « Annuler » (la pile commune)
    libre = zone_libre(p)
    fb = fab(p).bounding_box()
    p.mouse.move(fb['x'] + fb['width'] / 2, fb['y'] + fb['height'] / 2)
    p.mouse.down(); p.wait_for_timeout(750); p.mouse.up(); settle(p, 400)
    p.wait_for_selector('dialog.sheet.umain-sheet[open]', timeout=4000)
    assert p.locator('dialog.sheet.hp-sheet[open]').count() == 0, 'l’appui long n’exécute pas l’action principale'
    acts = p.locator('dialog.sheet.umain-sheet[open] [data-pouce-act]')
    names = [acts.nth(i).get_attribute('data-pouce-act') for i in range(acts.count())]
    assert names[0] == 'hp' and 'undo' in names and 'palette' in names, names
    shot(p, 'une_main_autres_390')
    p.click('dialog.sheet.umain-sheet[open] [data-pouce-act="undo"]'); settle(p, 1200)
    wait_hp(p, cid, tobin['id'], hp0, 'annuler depuis le bouton')
    # jamais devant un champ : la barre de commande de la fiche (champ et bouton OK) passe sous le bouton en défilant, il s'efface
    p.evaluate("""() => { const i = document.querySelector('#view form.esp-cmd input[name="q"]'); const f = document.querySelector('#pouce .umain-fab');
      const a = i.getBoundingClientRect(), b = f.getBoundingClientRect(); window.scrollBy(0, (a.top + a.height / 2) - (b.top + b.height / 2)); }""")
    settle(p, 500)
    assert not fab(p).is_visible(), 'caché quand un champ passe dessous'
    p.evaluate("(y) => window.scrollTo(0, y)", libre); settle(p, 500)
    assert fab(p).is_visible(), 'de retour quand plus aucun champ n’est dessous'
    # clavier : Maj+F10 sur le bouton ouvre les mêmes actions ; Échap referme
    fab(p).focus(); p.keyboard.press('Shift+F10'); p.wait_for_selector('dialog.sheet.umain-sheet[open]', timeout=4000)
    p.keyboard.press('Escape'); settle(p, 400)
    # le petit bouton « ⋯ » est l'équivalent du geste
    p.click('#pouce .umain-plus'); p.wait_for_selector('dialog.sheet.umain-sheet[open]', timeout=4000)
    p.keyboard.press('Escape'); settle(p, 400)
    # wiki : « Noter » ; caché pendant la saisie (jamais devant un champ ni le clavier)
    go(p, f'#/c/{cid}/wiki'); settle(p, 1200)
    assert 'Noter' in fab(p).get_attribute('aria-label')
    p.focus('#wk-q'); settle(p, 400)
    assert not fab(p).is_visible(), 'caché pendant la saisie'
    p.evaluate("document.activeElement.blur()"); settle(p, 500)
    assert fab(p).is_visible()
    fab(p).tap(); p.wait_for_selector('dialog.sheet[open] #pal-q', timeout=5000); settle(p, 300)
    assert p.input_value('#pal-q').startswith('note'), p.input_value('#pal-q')
    p.keyboard.press('Escape'); settle(p, 400)
    # gaucher : le bouton passe à gauche
    go(p, f'#/c/{cid}/settings/apparence'); settle(p, 1200)
    p.locator('[data-key="a-onehand"] input[data-k="oneHandSide"][value="left"]').check(); settle(p, 900)
    wait_pref(p, 'oneHandSide', 'left')
    go(p, f'#/c/{cid}/dashboard'); settle(p, 1200)
    assert 'Lancer' in fab(p).get_attribute('aria-label')
    assert fab(p).bounding_box()['x'] < 100, fab(p).bounding_box()
    no_overflow(p, 'une main 390')
    shot(p, 'une_main_gaucher_390')
    # au PC (900 px et plus) : pas de bouton, le réglage dit « au téléphone »
    p.set_viewport_size({'width': 1366, 'height': 900}); settle(p, 600)
    assert not fab(p).is_visible(), 'pas de bouton au PC'
    p.set_viewport_size({'width': 390, 'height': 844}); settle(p, 600)
    # jamais sur l'écran de table
    go(p, '#/tv'); settle(p, 1200)
    assert p.locator('#pouce').count() == 0, 'pas de bouton sur l’écran de table'
    # remis comme avant (le compte de Julien sert à d'autres scénarios)
    api(p, 'PATCH', '/api/me', {'prefs': {'oneHand': False, 'oneHandSide': 'right'}})
    clean(p, extra=(404,)); assert_clean(p, 'julien une main')
    ctx.close()
    # MJ au combat : « Tour suivant »
    ctx, p, cid = open_as(b, 'noah', w=390, h=844, lang='en', touch=True)
    B = f'/api/campaigns/{cid}'
    api(p, 'PATCH', '/api/me', {'prefs': {'oneHand': True}})
    cur = api(p, 'GET', f'{B}/combat')['body'].get('current')
    if cur:
        api(p, 'POST', f"{B}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})
    cb = api(p, 'POST', f'{B}/combats', {'name': f'One hand {UNIQ}', 'combatants': [{'kind': 'npc', 'name': f'Goblin {i}', 'init': 20 - i, 'hp': 7} for i in range(1, 4)]})
    assert cb['status'] == 201, cb
    p.reload(); settle(p, 1500)
    go(p, f'#/c/{cid}/combat'); p.wait_for_selector('#pouce .umain-fab', timeout=8000); settle(p, 800)
    assert 'Next turn' in fab(p).get_attribute('aria-label'), fab(p).get_attribute('aria-label')
    t0 = api(p, 'GET', f'{B}/combat')['body']['current']['turnId']
    fab(p).tap(); settle(p, 1200)
    assert api(p, 'GET', f'{B}/combat')['body']['current']['turnId'] != t0, 'tour suivant depuis le bouton'
    shot(p, 'une_main_combat_390_en')
    cur = api(p, 'GET', f'{B}/combat')['body'].get('current')
    api(p, 'POST', f"{B}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})
    api(p, 'PATCH', '/api/me', {'prefs': {'oneHand': False}})
    clean(p); assert_clean(p, 'noah une main')
    ctx.close()

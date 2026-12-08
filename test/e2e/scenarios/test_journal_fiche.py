# -*- coding: utf-8 -*-
"""Chantier 3.1 « journal-fiche » (lot 5) contre le VRAI serveur (run.py --real) :
- frise de la fiche (JO5) : julien (français, téléphone 390) fait vivre un guerrier de test (objet, coup reçu, niveau 4,
  potion), ouvre la frise depuis l'historique de la fiche : grands moments par jour (le coup reçu seulement dans « Tous
  les gestes »), voit la fiche d'avant le niveau 4 (lecture seule), la compare à aujourd'hui, y revient (aperçu des
  changements, un seul geste) puis annule le retour depuis le message ; thème clair puis sombre ;
- objets non identifiés (JO11) : noah (MJ, anglais, PC 1366, thème sombre) donne depuis la fiche du personnage vue par
  le MJ un objet inconnu (vrai objet, ce qui se voit, effets actifs mais cachés, étude seulement) ; julien ne lit nulle
  part son vrai nom (fiche, frise, liste du MJ refusée), voit « Effet inconnu », l'identifie en l'étudiant pendant un
  repos court ; un second objet sans moyen laissé : julien ne peut pas, noah le révèle ;
- bilan d'un combat par combattant (BK4) : noah ouvre le bilan d'un combat terminé, lu dans le journal du combat
  (dégâts infligés au tour de chacun, reçus, soins), en anglais sans un mot de français.
Aucun débordement ; console propre ; captures « journal_fiche_* »."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, fiche_menu, set_prefs

S = 'dialog.sheet[open]:not(.out)'
SECRET = 'Lame-des-braises-SECRETE'
FRENCH_WORDS = ['Objets inconnus', 'Donner', 'Révéler', 'Reprendre', 'Caché', 'Identifié', 'Combattant', 'Infligés', 'Reçus', 'Soins',
                'Frise', 'Grands moments', 'Effets', 'Apparence', 'Catégorie', 'Rareté', 'Annuler', 'Fermer']

FIGHTER = {
    'name': 'Garance (test frise)',
    'shareGroup': 'status',
    'sheet': {
        'species': 'human', 'background': 'Soldier',
        'classes': [{'id': 'fighter', 'level': 3, 'subclass': 'champion'}],
        'abilities': {'str': 16, 'dex': 12, 'con': 14, 'int': 10, 'wis': 12, 'cha': 8},
        'hp': {'max': 28, 'current': 28}, 'money': {'gp': 15},
        'inventory': [{'id': 'i1', 'name': 'Épée longue', 'nameEn': 'Longsword', 'qty': 1, 'weight': 3, 'equipped': True, 'cat': 'weapon',
                       'weapon': {'die': '1d8', 'versatile': '1d10', 'dmgType': 'slashing', 'category': 'martial', 'kind': 'melee', 'srd': 'longsword'}}],
    },
}


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e and 'status of 403' not in e and 'status of 404' not in e]


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, path, body]) => { const r = await fetch(path, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: body ? JSON.stringify(body) : undefined });
      let j = null; try { j = await r.json(); } catch (e) { /* vide */ } return { status: r.status, body: j }; }""", [method, path, body])


def no_toasts(p):
    p.evaluate("document.querySelectorAll('#toasts .toast').forEach((e) => e.remove())")


def open_as(b, user, w=390, h=844, lang='fr'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang)
    login(p, user)
    p.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil, .view-fiche', timeout=10000)
    settle(p, 400)
    return ctx, p


def cid_of(p):
    return p.evaluate("location.hash.split('/')[2]")


def act(p, cid, chid, action, args):
    r = api(p, 'POST', f'/api/campaigns/{cid}/characters/{chid}/actions', {'action': action, 'args': args})
    assert r['status'] == 200, (action, r)
    return r


def get_char(p, cid, chid):
    r = api(p, 'GET', f'/api/campaigns/{cid}/characters/{chid}')
    assert r['status'] == 200, r
    return r['body']


def level_up(p, cid, chid, level, hp_max):
    c = get_char(p, cid, chid)
    s = c['sheet']
    s['classes'][0]['level'] = level
    s['hp']['max'] = hp_max
    s['hp']['current'] = min(s['hp']['current'], hp_max)
    r = api(p, 'PUT', f'/api/campaigns/{cid}/characters/{chid}/sheet', {'sheet': s, 'ifVersion': c.get('version'), 'label': f'Niveau {level}'})
    assert r['status'] == 200, r


def french_left(p, sel):
    txt = p.evaluate("(sel) => { const el = document.querySelector(sel); return el ? el.innerText + ' ' + Array.from(el.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('placeholder') || '')).join(' ') : ''; }", sel)
    return [w for w in FRENCH_WORDS if re.search(r'(?<![\wÀ-ÿ])' + re.escape(w) + r'(?![\wÀ-ÿ])', txt)]


def open_frise(p, cid, chid):
    go(p, f'#/c/{cid}/fiche/{chid}')
    p.wait_for_selector('.view-fiche', timeout=12000); settle(p, 500)
    fiche_menu(p, 'f-history')
    p.wait_for_selector(f'{S} [data-a="jf-frise"]', timeout=8000)
    p.click(f'{S} [data-a="jf-frise"]')
    p.wait_for_selector(f'{S}.jf-frise .jf-line', timeout=10000); settle(p, 400)


def identify(p, chid, item_id):
    """Le geste « Identifier » d'un objet inconnu du sac (data-a="jf-identify", posé par l'écran du sac) : un bouton
    éphémère qui porte la même action, touché aussitôt (la vue peut se redessiner)."""
    p.evaluate("""([c, i]) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.a = 'jf-identify'; b.dataset.char = c; b.dataset.item = i;
      b.textContent = 'Identifier'; document.body.appendChild(b); b.click(); b.remove(); }""", [chid, item_id])
    settle(p, 300)


def pick(p, text):
    """Ouvre le moment de la frise dont une pastille ou le titre contient `text`."""
    it = p.locator(f'{S}.jf-frise .jf-it', has_text=text).first
    it.locator('[data-jf="pick"]').click(); settle(p, 300)
    return it


# ------------------------------------------------------------------------------------------------ frise (JO5)
@test('journal-fiche : frise de la fiche (grands moments, tous les gestes, voir, comparer, revenir, annuler le retour), téléphone 390, clair et sombre', real=True)
def t_frise(b):
    cj, pj = open_as(b, 'julien')
    cid = cid_of(pj)
    r = api(pj, 'POST', f'/api/campaigns/{cid}/characters', FIGHTER)
    assert r['status'] in (200, 201), r
    chid = r['body']['id']
    try:
        set_prefs(pj, theme='registre')
        act(pj, cid, chid, 'itemAdd', {'name': 'Corde de soie', 'nameEn': 'Silk Rope', 'qty': 1, 'cat': 'gear', 'weight': 5})
        act(pj, cid, chid, 'damage', {'amount': 6})
        level_up(pj, cid, chid, 4, 36)
        act(pj, cid, chid, 'itemAdd', {'name': 'Potion de soins', 'nameEn': 'Potion of Healing', 'qty': 2, 'cat': 'consumable'})

        open_frise(pj, cid, chid)
        txt = pj.inner_text(f'{S}.jf-frise')
        for needle in ['Niveau 3 → 4', 'PV max 28 → 36', 'Corde de soie', 'Potion de soins', 'Création du personnage']:
            assert needle in txt, f'{needle!r} absent de la frise : {txt[:900]}'
        assert 'PV 28 → 22' not in txt, 'un coup reçu n’est pas un grand moment'
        no_overflow(pj, 'frise 390')
        shot(pj, 'journal_fiche_frise_fr_390')
        # tous les gestes : le coup reçu apparaît
        pj.click(f'{S}.jf-frise label:has(input[name="jf-tout"][value="1"])')
        pj.wait_for_selector(f'{S}.jf-frise .jf-it:has-text("PV 28 → 22")', timeout=8000)
        pj.click(f'{S}.jf-frise label:has(input[name="jf-tout"][value="0"])'); settle(pj, 600)

        # voir la fiche juste après la corde (avant le niveau 4) : lecture seule
        pick(pj, 'Corde de soie')
        pj.click(f'{S}.jf-frise .jf-it[data-key] [data-jf="see"]')
        pj.wait_for_selector(f'{S}.jf-frise .jf-kv', timeout=8000); settle(pj, 300)
        vue = pj.inner_text(f'{S}.jf-frise')
        assert 'Lecture seule' in vue and 'Corde de soie' in vue and 'Potion de soins' not in vue, vue[:800]
        assert re.search(r'Niveau\s*\n?\s*3', vue), vue[:600]
        assert pj.locator(f'{S}.jf-frise input:not([type="radio"]), {S}.jf-frise textarea').count() == 0, 'rien à saisir dans une fiche passée'
        no_overflow(pj, 'fiche passée 390')
        shot(pj, 'journal_fiche_moment_fr_390')
        # comparer ce moment à aujourd'hui
        pj.click(f'{S}.jf-frise [data-jf="cmp"]')
        pj.wait_for_selector(f'{S}.jf-frise .jf-changes', timeout=8000); settle(pj, 300)
        cmp = pj.inner_text(f'{S}.jf-frise .jf-changes')
        for needle in ['Niveau : 3 → 4', 'PV max : 28 → 36', 'Objet en plus : Potion of Healing (Potion de soins)']:
            assert needle in cmp, f'{needle!r} absent de la comparaison : {cmp}'
        shot(pj, 'journal_fiche_comparer_fr_390')
        # revenir à ce moment : aperçu (ce que la fiche perd), puis un seul geste
        pj.click(f'{S}.jf-frise [data-jf="revert"]')
        pj.wait_for_selector(f'{S}.jf-frise [data-jf="revert-ok"]', timeout=8000); settle(pj, 300)
        apercu = pj.inner_text(f'{S}.jf-frise')
        assert 'Niveau : 4 → 3' in apercu and 'Objet en moins : Potion of Healing (Potion de soins)' in apercu, apercu[:900]
        assert 'que tu peux annuler' in apercu
        no_overflow(pj, 'retour 390')
        shot(pj, 'journal_fiche_revenir_fr_390')
        pj.click(f'{S}.jf-frise [data-jf="revert-ok"]')
        pj.wait_for_selector('#toasts .toast:has-text("Fiche revenue")', timeout=8000)
        s = get_char(pj, cid, chid)['sheet']
        assert sum(x['level'] for x in s['classes']) == 3, s['classes']
        assert not any(i.get('name') == 'Potion de soins' for i in s['inventory']), s['inventory']
        assert any(i.get('name') == 'Corde de soie' for i in s['inventory'])
        # annuler le retour depuis le message
        pj.click('#toasts .toast:has-text("Fiche revenue") .toast-a')
        pj.wait_for_selector('#toasts .toast:has-text("Retour annulé")', timeout=8000)
        s = get_char(pj, cid, chid)['sheet']
        assert sum(x['level'] for x in s['classes']) == 4 and any(i.get('name') == 'Potion de soins' for i in s['inventory']), (s['classes'], s['inventory'])
        no_toasts(pj)

        # thème sombre (famille Forge) : la frise reste lisible
        set_prefs(pj, theme='forge')
        open_frise(pj, cid, chid)
        assert pj.locator(f'{S}.jf-frise .jf-it.k-revert').count() >= 1, 'le retour est un moment de la frise'
        no_overflow(pj, 'frise sombre 390')
        shot(pj, 'journal_fiche_frise_sombre_fr_390')
        pj.keyboard.press('Escape'); settle(pj, 200)
        clean(pj); assert_clean(pj, 'julien')
    finally:
        set_prefs(pj, theme='auto')
        api(pj, 'DELETE', f'/api/campaigns/{cid}/characters/{chid}')
        cj.close()


# ------------------------------------------------------------------------------------------------ objets inconnus (JO11)
@test('journal-fiche : objet inconnu donné par le MJ (anglais, 1366, sombre), rien ne fuit vers le joueur, identifié par le joueur (390), second révélé par le MJ', real=True)
def t_objets_inconnus(b):
    cj, pj = open_as(b, 'julien')
    cid = cid_of(pj)
    cn, pn = open_as(b, 'noah', w=1366, h=900, lang='en')
    r = api(pj, 'POST', f'/api/campaigns/{cid}/characters', {**FIGHTER, 'name': 'Garance (test objets)'})
    assert r['status'] in (200, 201), r
    chid = r['body']['id']
    B = f'/api/campaigns/{cid}'
    try:
        set_prefs(pn, theme='forge')
        set_prefs(pj, theme='registre')
        # ---------------------------------------------------------------- noah : la fiche vue par le MJ, objets inconnus
        go(pn, f'#/c/{cid}/ecran-mj'); settle(pn, 1200)
        pn.evaluate("(id) => document.querySelector(`[data-a=\"mh-pj-open\"][data-id=\"${id}\"]`)?.click()", chid)
        pn.wait_for_selector('dialog.sheet[open].mh-pj [data-inconnus]', timeout=10000)
        pn.click('dialog.sheet[open].mh-pj [data-inconnus]')
        pn.wait_for_selector(f'{S}.jf-inconnus [data-ju="give"]', timeout=10000); settle(pn, 300)
        assert 'No unknown item' in pn.inner_text(f'{S}.jf-inconnus')
        pn.click(f'{S}.jf-inconnus [data-ju="give"]')
        pn.wait_for_selector(f'{S}.jf-ugive form', timeout=8000); settle(pn, 300)
        F = f'{S}.jf-ugive'
        pn.fill(f'{F} [name="name"]', SECRET)
        pn.fill(f'{F} [name="desc"]', 'Flames along the blade. SECRET-DESC')
        pn.click(f'{F} [data-ju="adde"]'); settle(pn, 150)
        pn.select_option(f'{F} .jf-erow [name="eTarget"]', 'ac')
        pn.fill(f'{F} .jf-erow [name="eValue"]', '+1')
        pn.fill(f'{F} [name="lookDesc"]', 'A black blade, warm to the touch')
        pn.select_option(f'{F} [name="lookCat"]', 'weapon')
        pn.fill(f'{F} [name="base"]', 'Longsword')
        pn.click(f'{F} label:has(input[name="effects"][value="hidden"])')
        pn.click(f'{F} label:has(input[name="allow"][value="spell"])')  # étude seulement
        no_overflow(pn, 'formulaire objet inconnu 1366')
        shot(pn, 'journal_fiche_donner_en_1366')
        assert not french_left(pn, F), french_left(pn, F)
        pn.click(f'{F} [data-ju="send"]')
        pn.wait_for_selector(f'{S}.jf-inconnus .jf-urow.is-hidden', timeout=10000); settle(pn, 400)
        row = pn.inner_text(f'{S}.jf-inconnus .jf-urow')
        assert SECRET in row and 'Hidden' in row and 'effects active' in row, row
        assert not french_left(pn, f'{S}.jf-inconnus'), french_left(pn, f'{S}.jf-inconnus')
        no_overflow(pn, 'objets inconnus 1366')
        shot(pn, 'journal_fiche_inconnus_mj_en_1366')

        # ---------------------------------------------------------------- julien : rien ne fuit
        c = get_char(pj, cid, chid)
        raw = str(c)
        assert SECRET not in raw and 'SECRET-DESC' not in raw, 'le vrai objet ne doit jamais être dans la fiche du joueur'
        ph = next(i for i in c['sheet']['inventory'] if i.get('unidentified'))
        assert ph['name'] == 'Objet inconnu' and ph.get('identify') == ['study'], ph
        assert ph.get('weapon', {}).get('srd') == 'longsword', 'une épée reste une épée'
        assert any(bb.get('label') == 'Effet inconnu' and bb.get('target') == 'ac' for bb in c['sheet'].get('bonuses', [])), c['sheet'].get('bonuses')
        for path in [f'{B}/characters/{chid}/timeline?tout=1', f'{B}/characters/{chid}/history?limit=80']:
            rr = api(pj, 'GET', path)
            assert rr['status'] == 200 and SECRET not in str(rr['body']), (path, rr)
        assert api(pj, 'GET', f'{B}/unknown-items')['status'] in (403, 404), 'la liste du MJ est refusée au joueur'
        # julien identifie l'objet depuis son moment dans la frise (« Identifier » : data-a="jf-identify", le même geste
        # que le sac peut poser) ; le moment ne dit que « Objet inconnu »
        open_frise(pj, cid, chid)
        moment = pj.locator(f'{S}.jf-frise .jf-it', has_text='Objet inconnu').first
        assert SECRET not in pj.inner_text(f'{S}.jf-frise'), 'la frise ne nomme jamais le vrai objet'
        moment.locator(f'[data-a="jf-identify"][data-item="{ph["id"]}"]').click()
        pj.wait_for_selector(f'{S}.jf-identify [data-ju="identify"]', timeout=8000); settle(pj, 300)
        ident = pj.inner_text(f'{S}.jf-identify')
        assert 'Repos court' in ident or 'Short Rest' in ident, ident
        assert 'Identification' not in ident.replace("Identifier l’objet", ''), 'seul le moyen laissé par le MJ est proposé'
        no_overflow(pj, 'identifier 390')
        shot(pj, 'journal_fiche_identifier_fr_390')
        pj.click(f'{S}.jf-identify [data-ju="identify"]')
        pj.wait_for_selector(f'#toasts .toast:has-text("{SECRET}")', timeout=10000)
        c = get_char(pj, cid, chid)
        it = next(i for i in c['sheet']['inventory'] if i['id'] == ph['id'])
        assert it['name'] == SECRET and not it.get('unidentified'), it
        assert not any(bb.get('label') == 'Effet inconnu' for bb in c['sheet'].get('bonuses', [])), 'plus d’effet inconnu une fois identifié'
        no_toasts(pj)

        # ---------------------------------------------------------------- un second objet : seul le MJ le révèle
        g = api(pn, 'POST', f'{B}/characters/{chid}/unknown-items', {'item': {'name': 'Second-SECRET', 'cat': 'magic'}, 'look': {'desc': 'A small brass key'}, 'allow': []})
        assert g['status'] == 201, g
        c = get_char(pj, cid, chid)
        ph2 = next(i for i in c['sheet']['inventory'] if i.get('unidentified'))
        identify(pj, chid, ph2['id'])
        pj.wait_for_selector(f'{S}.jf-identify', timeout=8000); settle(pj, 300)
        assert 'Seul le MJ' in pj.inner_text(f'{S}.jf-identify') and pj.locator(f'{S}.jf-identify [data-ju="identify"]').count() == 0
        pj.keyboard.press('Escape'); settle(pj, 300)
        rr = api(pj, 'POST', f"{B}/unknown-items/{ph2['unknownId']}/identify", {'how': 'study'})
        assert rr['status'] == 403, rr
        # noah relit sa liste et révèle le second
        pn.keyboard.press('Escape'); settle(pn, 300)
        pn.click('dialog.sheet[open].mh-pj [data-inconnus]')
        pn.wait_for_selector(f'{S}.jf-inconnus .jf-urow.is-hidden', timeout=10000); settle(pn, 300)
        assert pn.locator(f'{S}.jf-inconnus .jf-urow.is-revealed').count() == 1, 'le premier est identifié'
        pn.click(f'{S}.jf-inconnus .jf-urow.is-hidden [data-ju="reveal"]')
        pn.wait_for_selector(f'{S} [data-ok]', timeout=5000)
        pn.click(f'{S} [data-ok]')
        pn.wait_for_function("document.querySelectorAll('dialog.sheet[open].jf-inconnus .jf-urow.is-revealed').length === 2", timeout=10000)
        settle(pn, 300)
        shot(pn, 'journal_fiche_inconnus_reveles_en_1366')
        c = get_char(pj, cid, chid)
        assert any(i.get('name') == 'Second-SECRET' for i in c['sheet']['inventory']), c['sheet']['inventory']
        clean(pj); assert_clean(pj, 'julien')
        clean(pn); assert_clean(pn, 'noah')
    finally:
        set_prefs(pn, theme='auto'); set_prefs(pj, theme='auto')
        api(pj, 'DELETE', f'{B}/characters/{chid}')
        cj.close(); cn.close()


# ------------------------------------------------------------------------------------------------ bilan (BK4)
@test('journal-fiche : bilan d’un combat par combattant (infligés au tour de chacun, reçus, soins), MJ anglais 1366 et téléphone 390', real=True)
def t_bilan_combat(b):
    cj, pj = open_as(b, 'julien')
    cid = cid_of(pj)
    cn, pn = open_as(b, 'noah', w=1366, h=900, lang='en')
    B = f'/api/campaigns/{cid}'
    r = api(pj, 'POST', f'{B}/characters', {**FIGHTER, 'name': 'Garance (test bilan)'})
    assert r['status'] in (200, 201), r
    chid = r['body']['id']
    try:
        cb = api(pn, 'POST', f'{B}/combats', {'name': 'Ledger ambush', 'combatants': [{'kind': 'npc', 'name': 'Goblin Ledger', 'init': 20, 'hp': 12, 'ac': 13}]})
        assert cb['status'] in (200, 201), cb
        cbid = cb['body']['id']
        j = api(pj, 'POST', f'{B}/combats/{cbid}/ops', {'action': 'join', 'args': {'characterId': chid, 'init': 5}})
        assert j['status'] == 200, j
        st = api(pn, 'GET', f'{B}/combats/{cbid}')['body']
        if st.get('turn', 0) and st['order'][st['turn']]['name'] != 'Goblin Ledger':
            api(pn, 'POST', f'{B}/combats/{cbid}/ops', {'action': 'next', 'args': {}})
        st = api(pn, 'GET', f'{B}/combats/{cbid}')['body']
        assert st['order'][st.get('turn', 0)]['name'] == 'Goblin Ledger', st['order']
        # tour du gobelin : il touche Garance (7), elle boit de quoi se soigner (3)
        act(pj, cid, chid, 'damage', {'amount': 7})
        act(pj, cid, chid, 'heal', {'amount': 3})
        api(pn, 'POST', f'{B}/combats/{cbid}/ops', {'action': 'next', 'args': {}})
        gob = next(x for x in api(pn, 'GET', f'{B}/combats/{cbid}')['body']['order'] if x['name'] == 'Goblin Ledger')
        # tour de Garance : 9 au gobelin
        assert api(pn, 'POST', f'{B}/combats/{cbid}/ops', {'action': 'update', 'args': {'id': gob['id'], 'damage': 9}})['status'] == 200
        assert api(pn, 'POST', f'{B}/combats/{cbid}/ops', {'action': 'end', 'args': {}})['status'] == 200
        rep = api(pn, 'GET', f'{B}/combats/{cbid}/report')
        assert rep['status'] == 200, rep
        rows = {x['nom']: x for x in rep['body']['combattants']}
        assert rows['Goblin Ledger']['infliges'] == 7 and rows['Goblin Ledger']['recus'] == 9, rows
        g = next(v for k, v in rows.items() if k.startswith('Garance'))
        assert g['infliges'] == 9 and g['recus'] == 7 and g['soins'] == 3, rows

        # noah : le bilan du combat terminé, vue Combat
        set_prefs(pn, theme='registre')
        go(pn, f'#/c/{cid}/combat'); settle(pn, 1000)
        pn.wait_for_selector(f'[data-a="cb-bilan"][data-id="{cbid}"]', timeout=10000)
        pn.click(f'[data-a="cb-bilan"][data-id="{cbid}"]')
        pn.wait_for_selector(f'{S} table.jf-bilan', timeout=10000); settle(pn, 400)
        tbl = pn.inner_text(f'{S} table.jf-bilan')
        assert re.search(r'Goblin Ledger\s+7\s+9\s+0', tbl), tbl
        assert re.search(r'Garance \(test bilan\)\s+9\s+7\s+3', tbl), tbl
        assert re.search(r'Total\s+16\s+16\s+3', tbl), tbl
        assert not french_left(pn, S), french_left(pn, S)
        pn.locator(f'{S} table.jf-bilan').scroll_into_view_if_needed(); settle(pn, 200)
        no_overflow(pn, 'bilan 1366')
        shot(pn, 'journal_fiche_bilan_en_1366')
        pn.keyboard.press('Escape'); settle(pn, 300)
        # le même bilan sur un téléphone (sombre)
        cm, pm = open_as(b, 'noah', w=390, h=844, lang='en')
        try:
            set_prefs(pm, theme='forge')
            go(pm, f'#/c/{cid}/combat'); settle(pm, 1000)
            pm.wait_for_selector(f'[data-a="cb-bilan"][data-id="{cbid}"]', timeout=10000)
            pm.click(f'[data-a="cb-bilan"][data-id="{cbid}"]')
            pm.wait_for_selector(f'{S} table.jf-bilan', timeout=10000); settle(pm, 400)
            pm.locator(f'{S} table.jf-bilan').scroll_into_view_if_needed(); settle(pm, 200)
            assert 'By combatant' in pm.inner_text(S), 'le MJ lit son interface en anglais'
            no_overflow(pm, 'bilan 390')
            shot(pm, 'journal_fiche_bilan_sombre_en_390')
            clean(pm); assert_clean(pm, 'noah 390')
        finally:
            set_prefs(pm, theme='auto')
            cm.close()
        clean(pj); assert_clean(pj, 'julien')
        clean(pn); assert_clean(pn, 'noah')
    finally:
        set_prefs(pn, theme='auto')
        api(pj, 'DELETE', f'{B}/characters/{chid}')
        cj.close(); cn.close()

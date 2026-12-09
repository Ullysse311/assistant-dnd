# -*- coding: utf-8 -*-
"""Interface personnalisable (2.2) contre le VRAI serveur (run.py --real) : julien (joueur, français, téléphone 390 px)
garde sa vue « Par défaut » telle quelle (disposition de la 2.1 relue), crée une vue, ajoute, réordonne (clavier et
boutons), replie, masque, recharge (tout est conservé côté serveur), choisit sa vue de départ, revient à la vue par
défaut, réorganise sa fiche, puis « Rétablir par défaut » ; noah (MJ, anglais, PC 1366 px) range l'écran du MJ
(glisser-déposer, clavier, masquer, taille), le duplique en vue « Combat » en colonnes, recharge, et propose une vue
au groupe ; julien la copie dans ses vues. Aucun débordement, aucun mot français côté anglais."""
import json, re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

ST = {}
TOP = 'dialog.sheet[open]:not(.out)'
V1 = {'v': 1, 'active': 'p1', 'pages': [{'id': 'p1', 'name': 'Principal', 'widgets': [
    {'id': 'wa', 'type': 'perso', 'size': 'l'}, {'id': 'wb', 'type': 'des', 'size': 'm'},
    {'id': 'wc', 'type': 'notes', 'size': 'm'}, {'id': 'wd', 'type': 'quetes', 'size': 'm'}]}]}


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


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
    settle(p, 400)
    ST['cid'] = p.evaluate("location.hash.split('/')[2]")
    return ctx, p


def prefs_url():
    return f"/api/campaigns/{ST['cid']}/prefs"


def top(p):
    p.wait_for_selector(TOP, timeout=6000)
    settle(p, 150)
    return p.locator(TOP).last


def form_name(p, name):
    t = top(p)
    t.locator('input[name="name"]').fill(name)
    t.locator('[data-ok]').click()
    settle(p, 500)


def order(p, sel='#dash-grid > [data-w]', attr='wType'):
    return p.evaluate(f"Array.from(document.querySelectorAll('{sel}')).map((e) => e.dataset.{attr})")


def dash(p):
    go(p, f"#/c/{ST['cid']}")
    p.wait_for_selector('.view-dashboard', timeout=8000)
    settle(p, 600)
    to_board(p)


def to_board(p):
    # soirée en cours (données de démonstration) : le joueur arrive en mode Soirée ; on passe au tableau de bord
    if p.locator('[data-a="sv-mode"][data-to="dash"]').count():
        p.click('[data-a="sv-mode"][data-to="dash"]'); settle(p, 600)


def reload(p, sel):
    p.reload()
    p.wait_for_selector('body.ready', timeout=15000)
    p.wait_for_selector(sel, timeout=10000)
    settle(p, 800)
    to_board(p)


def active_page(p):
    return p.evaluate("""(u) => fetch(u, { credentials: 'same-origin' }).then((r) => r.json()).then((x) => { const d = x.dashboard; return d && { start: d.start || null, names: d.pages.map((pg) => pg.name), active: d.pages.find((pg) => pg.id === d.active) }; })""", prefs_url())


def add_module(p, typ):
    p.click('.lay-bar [data-a="w-add-open"]')
    p.wait_for_selector(f'{TOP} .cat [data-a="w-add"][data-type="{typ}"]')
    p.click(f'{TOP} [data-a="w-add"][data-type="{typ}"]')
    settle(p, 500)


def french_left(p):
    """Texte de l'interface (vue, en-tête, feuilles ouvertes) : aucune chaîne du dictionnaire français absente de l'anglais."""
    return p.evaluate(r"""() => {
      const { DICTS } = window.__GDG.i18n; const fr = DICTS.fr, en = DICTS.en;
      const roots = [document.getElementById('view'), ...document.querySelectorAll('dialog.sheet[open]')].filter(Boolean);
      const txt = roots.map((r) => r.innerText + ' ' + Array.from(r.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => [e.getAttribute('aria-label'), e.getAttribute('title'), e.getAttribute('placeholder')].filter(Boolean).join(' ')).join(' ')).join(' ');
      const flat = (v) => (typeof v === 'object' && v ? Object.values(v).join(' ') : String(v ?? ''));
      const enAll = Object.values(en).map(flat).join('\n');
      const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const word = (x) => new RegExp('(^|[^\\wÀ-ÿ])' + esc(x) + '($|[^\\wÀ-ÿ])');
      const out = new Set();
      for (const [k, v] of Object.entries(fr)) {
        if (!/^(lay|dash|fd\.secs|pin)\./.test(k)) continue;
        for (const x of (typeof v === 'object' ? Object.values(v) : [v])) {
          if (typeof x !== 'string' || x.includes('{') || x.length < 4 || flat(en[k]).includes(x) || word(x).test(enAll)) continue;
          if (word(x).test(txt)) out.add(x);
        }
      }
      return Array.from(out).slice(0, 10);
    }""")


@test('vues : julien (FR, téléphone) — vue « Par défaut » inchangée, nouvelle vue, réordonner, replier, masquer, recharger, vue de départ, fiche, rétablir par défaut', real=True)
def t_vues_joueur(b):
    ctx, p = open_as(b, 'julien')
    saved = api(p, 'GET', prefs_url())['body'] or {}
    try:
        # disposition de la 2.1 (v1) : relue telle quelle, une seule vue « Par défaut », rien ne change à l'écran
        r = api(p, 'PATCH', prefs_url(), {'dashboard': V1, 'welcomed': True, 'ficheSections': None, 'navPins': None})
        assert r['status'] == 200 and r['body']['dashboard']['v'] == 2, r
        reload(p, '.view-dashboard')
        assert order(p) == ['perso', 'des', 'notes', 'quetes'], (order(p), p.evaluate('location.hash'), p.inner_text('#view')[:600])
        assert p.locator('.ptabs').count() == 0, 'une seule vue : pas d’onglets'
        assert p.locator('#dash-grid.lay-grid').count() == 1
        assert p.locator('[data-a="dash-edit"]').inner_text().strip() == 'Personnaliser'
        no_overflow(p, 'tableau de bord 390')

        # Personnaliser → nouvelle vue « Combat »
        p.click('[data-a="dash-edit"]'); settle(p, 400)
        assert p.locator('.dash.editing[data-lay-edit]').count() == 1
        assert 'Par défaut' in p.inner_text('.lay-editing')
        no_overflow(p, 'mode Personnaliser 390')
        shot(p, 'vues_edit_390', full_page=True)
        p.click('.lay-bar [data-a="page-add"]')
        form_name(p, 'Combat')
        assert p.locator('.ptabs [role="tab"]').count() == 2
        assert p.locator('.ptabs [aria-selected="true"]').inner_text().strip() == 'Combat'
        for typ in ('des', 'notes', 'perso'):
            add_module(p, typ)
        assert order(p) == ['des', 'notes', 'perso'], order(p)
        # clavier sur la poignée (Début) puis bouton ↓
        p.focus('#dash-grid [data-w-type="perso"] .wd-grip')
        p.keyboard.press('Home'); settle(p, 300)
        assert order(p) == ['perso', 'des', 'notes'], order(p)
        assert p.evaluate("document.activeElement.classList.contains('wd-grip')"), 'focus gardé sur la poignée'
        p.click('#dash-grid [data-w-type="des"] [data-a="w-move"][data-d="1"]'); settle(p, 300)
        assert order(p) == ['perso', 'notes', 'des'], order(p)
        # replier les dés, masquer les notes, taille S pour le personnage
        p.click('#dash-grid [data-w-type="des"] [data-a="w-fold"]'); settle(p, 300)
        assert p.locator('#dash-grid [data-w-type="des"].wd-folded').count() == 1
        p.click('#dash-grid [data-w-type="notes"] [data-a="w-hide"]'); settle(p, 300)
        assert p.locator('#dash-grid [data-w-type="notes"].wd-hidden').count() == 1
        assert p.get_attribute('#dash-grid [data-w-type="notes"] [data-a="w-hide"]', 'aria-pressed') == 'true'
        p.click('#dash-grid [data-w-type="perso"] label:has(input[value="m"])'); settle(p, 300)
        assert 'wd-m' in p.get_attribute('#dash-grid [data-w-type="perso"]', 'class')
        no_overflow(p, 'vue Combat en mode Personnaliser 390')
        p.click('[data-a="dash-edit"]'); settle(p, 500)
        # hors mode : le masqué n'est pas affiché, le replié n'a que son titre ; un toucher l'ouvre le temps de la visite
        assert order(p) == ['perso', 'des'], order(p)
        assert p.locator('.wd-tools:visible').count() == 0
        assert p.locator('#dash-grid [data-w-type="des"] .wd-b').count() == 0
        p.click('#dash-grid [data-w-type="des"] [data-a="w-peek"]'); settle(p, 400)
        assert p.locator('#dash-grid [data-w-type="des"] .wd-b').count() == 1, 'coup d’œil : le module s’ouvre'
        assert p.get_attribute('#dash-grid [data-w-type="des"] [data-a="w-peek"]', 'aria-expanded') == 'true'
        shot(p, 'vues_combat_390', full_page=True)
        p.wait_for_timeout(1500)  # envoi différé des préférences

        # recharger : tout est conservé (côté serveur)
        reload(p, '.view-dashboard')
        a = active_page(p)
        assert a['active']['name'] == 'Combat', a
        assert [(w['type'], w['size'], w.get('hidden', False), w.get('collapsed', False)) for w in a['active']['widgets']] == [
            ('perso', 'm', False, False), ('notes', 'm', True, False), ('des', 's', False, True)], a
        assert order(p) == ['perso', 'des'], order(p)
        assert p.locator('#dash-grid [data-w-type="des"].wd-folded').count() == 1, 'replié de nouveau après rechargement'
        assert p.locator('.ptabs [aria-selected="true"]').inner_text().strip() == 'Combat'

        # revenir à la vue par défaut d'un geste : la disposition d'origine
        p.click('.ptabs .ptab.def'); settle(p, 500)
        assert order(p) == ['perso', 'des', 'notes', 'quetes'], order(p)
        # Mes vues : vue de départ « Combat » ; au rechargement elle s'ouvre
        p.click('[data-a="views-open"]')
        t = top(p)
        assert t.locator('.lay-vlist li').count() == 2
        t.locator('.lay-start label:has-text("Combat") input').check(); settle(p, 600)
        p.keyboard.press('Escape'); settle(p, 300)
        p.wait_for_timeout(1500)
        reload(p, '.view-dashboard')
        assert active_page(p)['start'] is not None
        assert p.locator('.ptabs [aria-selected="true"]').inner_text().strip() == 'Combat', 'la vue de départ s’ouvre à l’arrivée'
        p.click('.ptabs .ptab.def'); settle(p, 400)
        assert order(p)[0] == 'perso'
        clean(p); assert_clean(p, 'vues joueur (tableau de bord)')

        # fiche : réorganiser (masquer une section, en replier une autre), puis rétablir
        go(p, f"#/c/{ST['cid']}/fiche"); p.wait_for_selector('.view-fiche', timeout=8000); settle(p, 900)
        p.click('[data-a="f-menu"]'); p.wait_for_selector('dialog.sheet[open].fd-fiche-menu', timeout=5000)
        if p.locator('dialog.sheet[open].fd-fiche-menu [data-a="fd-secs-open"]').count():
            assert p.locator('.fd-fold-x, .fd-folded').count() == 0, 'fiche par défaut : aucun bouton ajouté'
            p.click('dialog.sheet[open].fd-fiche-menu [data-a="fd-secs-open"]'); settle(p, 400)
            t = top(p)
            assert t.locator('.fd-secs li').count() >= 10
            t.locator('[data-a="fd-sec-show"][data-sec="say"]').uncheck(); settle(p, 300)
            t.locator('[data-a="fd-sec-col"][data-sec="abil"]').check(); settle(p, 300)
            t.locator('[data-a="fd-sec-move"][data-sec="skills"][data-d="-1"]').click(); settle(p, 300)
            no_overflow(p, 'Réorganiser la fiche 390')
            shot(p, 'vues_fiche_sections_390')
            p.keyboard.press('Escape'); settle(p, 400)
            assert p.locator('[data-key="fold-abil"] [data-a="fd-sec-peek"][aria-expanded="false"]').count() == 1, 'section repliée : une ligne'
            assert p.locator('.fd-secs-note').count() == 1, 'section masquée signalée'
            p.click('[data-key="fold-abil"] [data-a="fd-sec-peek"]'); settle(p, 400)
            assert p.locator('[data-a="fd-sec-peek"][data-sec="abil"][aria-expanded="true"]').count() == 1
            p.wait_for_timeout(1300)
            fs = api(p, 'GET', prefs_url())['body']['ficheSections']
            assert fs['hidden'] == ['say'] and fs['collapsed'] == ['abil'] and fs['order'], fs
            p.click('.fd-secs-note [data-a="fd-secs-open"]'); settle(p, 400)
            top(p).locator('[data-a="fd-secs-reset"]').click(); settle(p, 400)
            p.keyboard.press('Escape'); settle(p, 300)
            assert p.locator('.fd-folded, .fd-secs-note').count() == 0
        else:
            p.keyboard.press('Escape'); settle(p, 300)

        # Rétablir par défaut (Mes vues) : toutes les vues de l'écran effacées, annulable
        dash(p)
        p.click('[data-a="views-open"]')
        top(p).locator('[data-a="view-reset-all"]').click()
        top(p).locator('[data-ok]').click(); settle(p, 600)
        assert p.locator('.ptabs').count() == 0
        assert p.locator('[data-a="tpl-apply"]').count() >= 3, 'retour à l’affichage d’origine (modèles de départ)'
        p.locator('.toast [data-a], .toast button').first.click(); settle(p, 600)
        assert p.locator('.ptabs [role="tab"]').count() == 2, 'Annuler rend les vues'
        no_overflow(p, 'retour 390')
        clean(p); assert_clean(p, 'vues joueur')
    finally:
        api(p, 'PUT', prefs_url(), saved)
        ctx.close()


@test('vues : noah (MJ, EN, PC) — écran du MJ personnalisé (glisser, clavier, masquer), vue « Combat » en colonnes, vue proposée au groupe et copiée par julien', real=True)
def t_vues_mj(b):
    ctx, p = open_as(b, 'noah', w=1366, h=900, lang='en')
    saved = api(p, 'GET', prefs_url())['body'] or {}
    try:
        api(p, 'PATCH', prefs_url(), {'ecranMj': None, 'gmLanded': True})
        go(p, f"#/c/{ST['cid']}/ecran-mj"); p.wait_for_selector('.view-ecran-mj #mj-screen', timeout=8000); settle(p, 900)
        reload(p, '.view-ecran-mj #mj-screen')
        # vue par défaut : les quatorze panneaux (demandes de jet depuis la 2.3, scène en cours depuis la 2.9, régie de l'écran de
        # table depuis la 3.0, carnet de bord depuis la 3.2), trois colonnes au PC
        slots = order(p, '#mj-screen > [data-w]', 'layType')
        assert slots == ['init', 'party', 'scene', 'rolls', 'tools', 'time', 'inbox', 'reveals', 'enc', 'prep', 'tv', 'regie', 'srd', 'log'], slots
        lefts = p.evaluate("Array.from(document.querySelectorAll('#mj-screen > [data-w]')).slice(0, 4).map((e) => Math.round(e.getBoundingClientRect().left))")
        assert len(set(lefts[:3])) == 3 and lefts[3] == lefts[0], lefts
        assert p.locator('[data-key="p-tv"]').count() == 1
        assert p.locator('[data-a="dash-edit"]').inner_text().strip() == 'Customize'

        p.click('[data-a="dash-edit"]'); settle(p, 500)
        assert p.locator('.lay.editing[data-lay-edit] .wd-tools').count() == 14
        # clavier : Personnages en tête ; masquer le compendium ; Initiative en large
        p.focus('#mj-screen [data-lay-type="party"] .wd-grip'); p.keyboard.press('Home'); settle(p, 400)
        assert order(p, '#mj-screen > [data-w]', 'layType')[0] == 'party'
        p.click('#mj-screen [data-lay-type="srd"] [data-a="w-hide"]'); settle(p, 300)
        assert p.locator('#mj-screen [data-lay-type="srd"].wd-hidden').count() == 1
        p.click('#mj-screen [data-lay-type="init"] label:has(input[value="l"])'); settle(p, 300)
        # glisser-déposer : « Temps » avant « Personnages » (les deux à l'écran)
        p.set_viewport_size({'width': 1366, 'height': 2600}); p.evaluate("scrollTo(0, 0)"); settle(p, 300)
        src = p.locator('#mj-screen [data-lay-type="time"] .wd-grip').bounding_box()
        dst = p.locator('#mj-screen [data-lay-type="party"]').bounding_box()
        p.mouse.move(src['x'] + src['width'] / 2, src['y'] + src['height'] / 2)
        p.mouse.down()
        for i in range(1, 13):
            p.mouse.move(src['x'] + (dst['x'] + 30 - src['x']) * i / 12, src['y'] + (dst['y'] + dst['height'] / 2 - src['y']) * i / 12)
            p.wait_for_timeout(25)
        p.mouse.up(); settle(p, 500)
        p.set_viewport_size({'width': 1366, 'height': 900}); settle(p, 300)
        o = order(p, '#mj-screen > [data-w]', 'layType')
        assert o.index('time') < o.index('party'), o
        assert not french_left(p), french_left(p)
        shot(p, 'vues_mj_edit_1366')
        # thème sombre (thème automatique : Registre de nuit) : mêmes outils, rien ne déborde
        p.emulate_media(color_scheme='dark'); settle(p, 400)
        no_overflow(p, 'GM screen dark 1366')
        shot(p, 'vues_mj_edit_dark_1366')
        p.emulate_media(color_scheme='light'); settle(p, 300)
        # dupliquer en « Combat », en deux colonnes
        p.click('.lay-bar [data-a="view-dup"]')
        form_name(p, 'Combat')
        p.click('.lay-bar label:has(input[value="columns"])'); settle(p, 300)
        p.click('.lay-bar label:has(input[name^="lay-cols"][value="2"])'); settle(p, 300)
        assert p.locator('#mj-screen.lay-cols.lay-c2').count() == 1
        p.click('[data-a="dash-edit"]'); settle(p, 500)
        assert p.locator('#mj-screen [data-lay-type="srd"]').count() == 0, 'masqué : ni affiché ni chargé'
        no_overflow(p, 'GM screen 1366')
        p.wait_for_timeout(1500)
        reload(p, '.view-ecran-mj #mj-screen')
        assert p.locator('.ptabs [aria-selected="true"]').inner_text().strip() == 'Combat'
        assert p.locator('#mj-screen.lay-cols.lay-c2').count() == 1
        o = order(p, '#mj-screen > [data-w]', 'layType')
        assert 'srd' not in o and o.index('time') < o.index('party'), o
        p.click('.ptabs .ptab.def'); settle(p, 500)
        assert p.locator('#mj-screen.lay-grid').count() == 1
        assert not french_left(p), french_left(p)
        shot(p, 'vues_mj_1366')
        # téléphone : une colonne, même ordre, sans débordement
        p.set_viewport_size({'width': 390, 'height': 844}); settle(p, 500)
        no_overflow(p, 'GM screen 390')
        lefts = p.evaluate("Array.from(document.querySelectorAll('#mj-screen > [data-w]')).slice(0, 3).map((e) => Math.round(e.getBoundingClientRect().left))")
        assert len(set(lefts)) == 1, lefts
        p.set_viewport_size({'width': 1366, 'height': 900}); settle(p, 300)

        # proposer une vue au groupe depuis l'Accueil
        dash(p)
        if not p.locator('[data-a="dash-edit"]').count():
            p.click('[data-a="tpl-apply"][data-id="combat"]'); settle(p, 600)
        p.click('[data-a="dash-edit"]'); settle(p, 400)
        p.click('.lay-bar [data-a="page-add"]'); form_name(p, 'Table view')
        for typ in ('des', 'notes'):
            add_module(p, typ)
        p.click('.lay-bar [data-a="view-propose"]')
        t = top(p)
        t.locator('input[name="name"]').fill('Combat night')
        t.locator('[name="note"]').fill('Dice and notes up front')
        assert not french_left(p), french_left(p)
        t.locator('[data-ok]').click(); settle(p, 800)
        items = api(p, 'GET', f"/api/campaigns/{ST['cid']}/layouts/templates")['body']['items']
        mine = [x for x in items if x['name'] == 'Combat night']
        assert mine and [w['type'] for w in mine[0]['view']['widgets']] == ['des', 'notes'], items
        ST['tpl'] = mine[0]['id']
        p.click('[data-a="dash-edit"]'); settle(p, 300)
        p.click('[data-a="views-open"]')
        assert top(p).locator('[data-a="view-gm-remove"]').count() >= 1
        assert not french_left(p), french_left(p)
        p.keyboard.press('Escape'); settle(p, 300)
        clean(p); assert_clean(p, 'vues MJ')

        # julien voit la proposition, la copie dans ses vues ; la sienne, il la change librement
        c2, j = open_as(b, 'julien')
        jsaved = api(j, 'GET', prefs_url())['body'] or {}
        try:
            api(j, 'PATCH', prefs_url(), {'dashboard': V1, 'welcomed': True})
            reload(j, '.view-dashboard')
            assert j.locator('.lay-views-btn .pill').count() == 1, 'pastille : une vue proposée par le MJ'
            j.click('.lay-views-btn'); t = top(j)
            assert 'Combat night' in t.inner_text()
            t.locator(f'[data-a="view-copy-gm"][data-id="{ST["tpl"]}"]').click(); settle(j, 600)
            assert j.locator('.ptabs [aria-selected="true"]').inner_text().strip() == 'Combat night'
            assert order(j) == ['des', 'notes'], order(j)
            assert j.locator('.lay-views-btn .pill').count() == 0, 'copiée : plus de pastille'
            no_overflow(j, 'vue copiée 390')
            j.wait_for_timeout(1300)
            d = api(j, 'GET', prefs_url())['body']['dashboard']
            assert d['pages'][-1]['from'] == 'gm:' + ST['tpl'], d
            clean(j); assert_clean(j, 'vues julien')
            # le MJ ne lit pas les préférences des joueurs (il n'y a pas de route pour cela) ; un joueur ne propose rien
            assert api(j, 'POST', f"/api/campaigns/{ST['cid']}/layouts/templates", {'name': 'x', 'view': {'kind': 'grimoire-view', 'widgets': [{'type': 'des'}]}})['status'] == 403
        finally:
            api(j, 'PUT', prefs_url(), jsaved)
            c2.close()
    finally:
        if ST.get('tpl'):
            api(p, 'DELETE', f"/api/campaigns/{ST['cid']}/layouts/templates/{ST['tpl']}")
        api(p, 'PUT', prefs_url(), saved)
        ctx.close()


@test('vues : julien (FR puis EN, PC) — exporter en .json, importer le fichier et un texte collé (erreurs lisibles, module MJ laissé de côté), écrans épinglés (menu ☰, ordre, rail, limite de 8)', real=True)
def t_vues_import_epingles(b):
    import os, tempfile
    ctx, p = open_as(b, 'julien', w=1366, h=900)
    saved = api(p, 'GET', prefs_url())['body'] or {}
    tmp = tempfile.mkdtemp(prefix='gdg-vues-')
    try:
        api(p, 'PATCH', prefs_url(), {'dashboard': V1, 'welcomed': True, 'navPins': None})
        dash(p)
        reload(p, '.view-dashboard')
        assert order(p) == ['perso', 'des', 'notes', 'quetes'], order(p)

        # exporter la vue « Par défaut » : texte JSON lisible et fichier .json téléchargé
        p.click('[data-a="dash-edit"]'); settle(p, 400)
        p.click('.lay-bar [data-a="view-export"]')
        t = top(p)
        exported = json.loads(t.locator('textarea.lay-json').input_value())
        assert exported['kind'] == 'grimoire-view' and [w['type'] for w in exported['widgets']] == ['perso', 'des', 'notes', 'quetes'], exported
        with p.expect_download() as dl:
            t.locator('[data-lay-dl]').click()
        name = dl.value.suggested_filename
        assert name == 'par-defaut.json', name
        path = os.path.join(tmp, name)
        dl.value.save_as(path)
        p.keyboard.press('Escape'); settle(p, 300)

        # importer le fichier : le nom se remplit depuis le fichier s'il en a un ; ici on le donne
        p.click('.lay-bar [data-a="view-import"]')
        t = top(p)
        t.locator('[data-lay-file]').set_input_files(path); settle(p, 300)
        assert '"grimoire-view"' in t.locator('textarea.lay-json').input_value()
        t.locator('input[name="name"]').fill('Copie du fichier')
        t.locator('[data-ok]').click(); settle(p, 700)
        assert p.locator(TOP).count() == 0, 'feuille fermée après l’import'
        assert p.locator('.ptabs [aria-selected="true"]').inner_text().strip() == 'Copie du fichier'
        assert order(p) == ['perso', 'des', 'notes', 'quetes'], order(p)

        # texte collé : erreurs lisibles, la feuille reste ouverte
        p.click('.lay-bar [data-a="view-import"]')
        t = top(p)
        for bad, msg in (('{pas du json', 'JSON illisible'), ('{"kind":"autre","widgets":[]}', 'pas une vue du Grimoire'),
                         ('{"kind":"grimoire-view","surface":"ecranMj","widgets":[{"type":"init"}]}', 'autre écran'),
                         ('{"kind":"grimoire-view","widgets":[{"type":"prep"}]}', 'Aucun module')):
            t.locator('textarea.lay-json').fill(bad)
            t.locator('[data-ok]').click(); settle(p, 500)
            err = t.locator('.form-err').inner_text()
            assert msg in err, (bad, err)
            assert p.locator(TOP).count() == 1
        # une vue avec un module réservé au MJ : importée sans lui, et on le dit
        t.locator('textarea.lay-json').fill(json.dumps({'kind': 'grimoire-view', 'name': 'Collée', 'layout': 'columns', 'cols': 2,
                                                         'widgets': [{'type': 'des', 'size': 'l'}, {'type': 'prep'}, {'type': 'notes', 'collapsed': True}]}))
        t.locator('[data-ok]').click(); settle(p, 700)
        toasts = ' '.join(p.locator('.toast').all_inner_texts())
        assert 'Vue « Collée » importée (1 module indisponible ici laissé de côté)' in toasts, toasts
        assert p.locator('.ptabs [aria-selected="true"]').inner_text().strip() == 'Collée'
        assert p.locator('#dash-grid.lay-cols.lay-c2').count() == 1
        assert order(p) == ['des', 'notes'], order(p)
        no_overflow(p, 'vue importée 1366')
        p.click('[data-a="dash-edit"]'); settle(p, 400)
        p.wait_for_timeout(1500)
        reload(p, '.view-dashboard')
        a = active_page(p)
        assert a['names'][1:] == ['Copie du fichier', 'Collée'] and a['active']['name'] == 'Collée', a
        assert [(w['type'], w.get('collapsed', False)) for w in a['active']['widgets']] == [('des', False), ('notes', True)], a
        # les trois refus du serveur (400) sont attendus : la console du navigateur les note
        assert len([e for e in p.errors if 'status of 400' in e]) == 3, p.errors
        p.errors[:] = [e for e in p.errors if 'status of 400' not in e]
        clean(p); assert_clean(p, 'vues import')

        # écrans épinglés : menu ☰ → Épingler des écrans
        p.click('[data-a="menu-open"]')
        t = top(p)
        assert t.locator('.nav-pins a').count() == 0
        t.locator('[data-a="pins-edit"]').click(); settle(p, 400)
        p.wait_for_selector('dialog.sheet[open].pin-sheet', timeout=5000)
        boxes = p.locator('dialog.sheet[open].pin-sheet input[data-a="pin-toggle"]')
        ids = boxes.evaluate_all('(els) => els.map((e) => e.value)')
        assert len(ids) >= 9, ids
        assert 'ecran-mj' not in ids and 'preparation' not in ids, 'écrans du MJ absents pour un joueur'
        first, second = ids[1], ids[2]
        p.locator(f'dialog.sheet[open].pin-sheet input[value="{first}"]').check(); settle(p, 300)
        p.locator(f'dialog.sheet[open].pin-sheet input[value="{second}"]').check(); settle(p, 300)
        assert p.locator('dialog.sheet[open].pin-sheet .pin-list[data-key="pin-order"] li').count() == 2
        # ordre : le second monte en tête (le focus reste sur le bouton)
        p.click(f'dialog.sheet[open].pin-sheet [data-a="pin-move"][data-id="{second}"][data-d="-1"]'); settle(p, 400)
        lis = p.locator('dialog.sheet[open].pin-sheet [data-key="pin-order"] li').evaluate_all('(els) => els.map((e) => e.dataset.key)')
        assert lis == [f'po-{second}', f'po-{first}'], lis
        no_overflow(p, 'écrans épinglés 1366')
        shot(p, 'vues_epingles_1366')
        p.keyboard.press('Escape'); settle(p, 300)
        # rail du PC : les deux raccourcis, dans l'ordre ; un clic ouvre l'écran
        rail = p.locator('.rail-pins .rail-pin').evaluate_all('(els) => els.map((e) => e.dataset.key)')
        assert rail == [f'rp-{second}', f'rp-{first}'], rail
        p.click(f'.rail-pins [data-key="rp-{first}"]'); settle(p, 900)
        assert p.locator(f'.rail-pins [data-key="rp-{first}"].on').count() == 1, p.evaluate('location.hash')
        p.wait_for_timeout(1300)
        assert api(p, 'GET', prefs_url())['body']['navPins'] == [second, first]
        # limite : 8 épinglés, les autres cases grisées et un mot pour le dire
        p.click('[data-a="menu-open"]')
        t = top(p)
        assert t.locator('.nav-pins a').count() == 2
        t.locator('[data-a="pins-edit"]').click(); settle(p, 400)
        for v in [x for x in ids if x not in (first, second)][:6]:
            p.locator(f'dialog.sheet[open].pin-sheet input[value="{v}"]').check(); settle(p, 200)
        sheet = p.locator('dialog.sheet[open].pin-sheet')
        assert sheet.locator('[data-key="pin-order"] li').count() == 8
        assert sheet.locator('input[data-a="pin-toggle"]:not(:checked):not([disabled])').count() == 0, 'plus de case libre au-delà de 8'
        assert '8 écrans épinglés' in sheet.inner_text()
        # en anglais (feuille rouverte) : rien de français dans la feuille ni le rail
        p.keyboard.press('Escape'); settle(p, 300)
        p.evaluate("window.__GDG.i18n.setLang('en')"); settle(p, 500)
        p.click('[data-a="menu-open"]')
        top(p).locator('[data-a="pins-edit"]').click(); settle(p, 400)
        p.wait_for_selector('dialog.sheet[open].pin-sheet', timeout=5000)
        assert '8 pinned screens' in p.locator('dialog.sheet[open].pin-sheet').inner_text()
        assert not french_left(p), french_left(p)
        p.keyboard.press('Escape'); settle(p, 300)
        assert p.locator('.rail-pins .rail-pin').count() == 8
        no_overflow(p, 'rail avec 8 épinglés 1366')
        assert not french_left(p), french_left(p)
        p.evaluate("window.__GDG.i18n.setLang('fr')"); settle(p, 300)
        clean(p); assert_clean(p, 'vues épingles')
    finally:
        api(p, 'PUT', prefs_url(), saved)
        ctx.close()

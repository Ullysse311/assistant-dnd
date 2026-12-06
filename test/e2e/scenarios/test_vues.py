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
        # vue par défaut : les dix panneaux, trois colonnes au PC, comme avant la 2.2
        slots = order(p, '#mj-screen > [data-w]', 'layType')
        assert slots == ['init', 'party', 'tools', 'time', 'inbox', 'reveals', 'enc', 'prep', 'tv', 'srd'], slots
        lefts = p.evaluate("Array.from(document.querySelectorAll('#mj-screen > [data-w]')).slice(0, 4).map((e) => Math.round(e.getBoundingClientRect().left))")
        assert len(set(lefts[:3])) == 3 and lefts[3] == lefts[0], lefts
        assert p.locator('[data-key="p-tv"]').count() == 1
        assert p.locator('[data-a="dash-edit"]').inner_text().strip() == 'Customize'

        p.click('[data-a="dash-edit"]'); settle(p, 500)
        assert p.locator('.lay.editing[data-lay-edit] .wd-tools').count() == 10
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

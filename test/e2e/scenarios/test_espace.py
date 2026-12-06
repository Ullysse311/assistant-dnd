# -*- coding: utf-8 -*-
"""Équipe « Mon espace » contre le VRAI serveur (run.py --real) : vues moi, fiche, sac, carnet, collections,
objectifs et modules du tableau de bord, en français (julien) et en anglais (sarah : aucun mot français),
au téléphone (390 px) et sur PC (1366 px), dans plusieurs thèmes ; confidentialité et temps réel vérifiés
avec un second joueur (remy)."""
import json
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, set_prefs, fiche_menu

VIEWS = ['moi', 'fiche', 'sac', 'carnet', 'collections', 'objectifs']
# mots français qui ne doivent jamais apparaître dans la version anglaise (interface de l'espace)
FRENCH_WORDS = ['Réglages', 'Enregistrer', 'Annuler', 'Personnage', 'Rechercher', 'Accueil', 'Quêtes', 'Dés', 'Notes rapides',
                'Modifier', 'Thème', 'Privé', 'Groupe', 'Ouverte', 'En cours', 'Aucun', 'Aucune', 'Joueur', 'Taille', 'Lancer', 'Noter',
                'Dégâts', 'Soins', 'Ajouter', 'Mon espace', 'Fiche', 'Carnet', 'Sac', 'Objectifs', 'Bourse', 'Inventaire', 'Caractéristiques',
                'Compétences', 'Attaques', 'Repos court', 'Repos long', 'Suivi léger', 'Fiche complète', 'Ressources', 'Corbeille',
                'Épinglées', 'Publiées', 'Partagées', 'Rappels', 'Compteurs', 'Nouveau personnage', 'Nouvelle collection', 'Registre',
                'chaussures', 'Valeur', 'Statut', 'Propriétaire', 'Lieu', 'Odeur', 'pièce', 'pièces', 'États', 'Sorts', 'Historique',
                'Espèce', 'Niveau', 'Vitesse', 'Maîtrise', 'Monter de niveau', 'Barre de commande', 'Dicter', 'Gagner', 'Payer', 'Changer']


def clean(p):
    # le serveur n'autorise pas Google Fonts dans sa CSP (signalé au coordinateur) ; 401 attendu avant la session
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def french_left(p):
    txt = p.evaluate("document.body.innerText + ' ' + Array.from(document.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('placeholder') || '')).join(' ')")
    return [w for w in FRENCH_WORDS if re.search(r'(?<![\wÀ-ÿ])' + re.escape(w) + r'(?![\wÀ-ÿ])', txt)]


def cid(p):
    return p.evaluate("location.hash.split('/')[2]")


def view(p, name, extra=''):
    go(p, f'#/c/{cid(p)}/{name}{extra}')
    p.wait_for_selector(f'.view-{name}', timeout=8000)
    settle(p, 500)


def api(p, method, path, body=None):
    """Appel d'API avec la session du contexte (renvoie { status, body })."""
    return p.evaluate("""async ([m, path, body]) => { const r = await fetch(path, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: body ? JSON.stringify(body) : undefined });
      let j = null; try { j = await r.json(); } catch (e) { /* vide */ } return { status: r.status, body: j }; }""", [method, path, body])


def char_id(p, prefix):
    r = api(p, 'GET', f'/api/campaigns/{cid(p)}/characters?owner=me')
    return next(c['id'] for c in r['body']['items'] if c['name'].startswith(prefix))


def snapshot(p):
    """État du joueur avant un test (les autres équipes testent ensuite sur le même serveur) : à restaurer à la fin."""
    c = cid(p)
    ents = api(p, 'GET', f'/api/campaigns/{c}/entries?owner=me&withChildren=1&limit=500')['body']['items']
    trash = api(p, 'GET', f'/api/campaigns/{c}/entries?trash=1&withChildren=1&limit=500')['body']['items']
    chars = api(p, 'GET', f'/api/campaigns/{c}/characters?owner=me')['body']['items']
    return {'cid': c, 'cprefs': api(p, 'GET', f'/api/campaigns/{c}/prefs')['body'], 'uprefs': api(p, 'GET', '/api/me')['body']['user'].get('prefs') or {},
            'entries': {e['id']: e for e in ents}, 'trash': {e['id'] for e in trash}, 'chars': {x['id']: x for x in chars}}


def restore(p, snap):
    """Remet le joueur dans son état d'avant le test. La page quitte d'abord l'appli (les écritures différées,
    comme les préférences de campagne, partent à « pagehide ») ; la restauration passe ensuite par l'API seule."""
    base = re.match(r'(https?://[^/]+)', p.url).group(1)
    p.goto('about:blank'); p.wait_for_timeout(700)
    req = p.context.request

    def call(method, path, body=None):
        r = req.fetch(base + path, method=method, headers={'X-Grimoire': '1', 'Content-Type': 'application/json'}, data=json.dumps(body) if body is not None else None)
        try:
            return {'status': r.status, 'body': r.json()}
        except Exception:  # noqa: BLE001
            return {'status': r.status, 'body': None}
    c = snap['cid']
    for e in call('GET', f'/api/campaigns/{c}/entries?owner=me&withChildren=1&limit=500')['body']['items']:
        old = snap['entries'].get(e['id'])
        if not old:
            call('DELETE', f'/api/campaigns/{c}/entries/{e["id"]}')
        elif old['visibility'] != e['visibility'] or old['pinned'] != e['pinned']:
            call('POST', f'/api/campaigns/{c}/entries/{e["id"]}/visibility', {'visibility': old['visibility'], 'acl': old.get('acl') or []})
            if old['pinned'] != e['pinned']:
                call('PATCH', f'/api/campaigns/{c}/entries/{e["id"]}', {'pinned': old['pinned']})
    for e in call('GET', f'/api/campaigns/{c}/entries?trash=1&withChildren=1&limit=500')['body']['items']:
        if e['id'] in snap['entries']:
            call('POST', f'/api/campaigns/{c}/entries/{e["id"]}/restore')
        elif e['id'] not in snap['trash']:
            call('DELETE', f'/api/campaigns/{c}/entries/{e["id"]}/purge')
    for x in call('GET', f'/api/campaigns/{c}/characters?owner=me')['body']['items']:
        old = snap['chars'].get(x['id'])
        if not old:
            call('DELETE', f'/api/campaigns/{c}/characters/{x["id"]}')
            continue
        call('PUT', f'/api/campaigns/{c}/characters/{x["id"]}/sheet', {'sheet': old['sheet'], 'label': 'restauration après test'})
        call('PATCH', f'/api/campaigns/{c}/characters/{x["id"]}', {'status': old['status'], 'shareGroup': old['shareGroup'], 'shareGm': old['shareGm'], 'theme': old['theme']})
    call('PUT', f'/api/campaigns/{c}/prefs', snap['cprefs'] or {})
    defaults = {'theme': 'auto', 'themeFollowsCharacter': False, 'espaceGroupOk': False, 'groupOk': False, 'espaceRollVis': 'private', 'defaultVisibility': 'private'}
    keep = {k: snap['uprefs'].get(k, d) for k, d in defaults.items()}
    call('PATCH', '/api/me', {'prefs': {**keep, '_at': 0}})


def toast_text(p):
    return p.evaluate("Array.from(document.querySelectorAll('#toasts .toast-t')).map((e) => e.textContent).join(' | ')")


def sheet_open(p):
    p.wait_for_selector('dialog.sheet[open]', timeout=5000)


def esc_sheet(p):
    """Échap jusqu'à fermer la feuille : un aperçu ouvert au survol (état, sort…) se ferme d'abord (WCAG 1.4.13)."""
    for _ in range(3):
        if not p.locator('dialog.sheet[open]:not(.out)').count():
            return
        p.keyboard.press('Escape'); settle(p, 300)
    assert not p.locator('dialog.sheet[open]:not(.out)').count(), 'feuille restée ouverte'


def close_toasts(p):
    p.evaluate("document.querySelectorAll('#toasts .toast').forEach((e) => e.remove())")


def hp(p):
    return int(p.inner_text('.esp-hp-n'))


@test('espace (fr) : toutes les vues de julien, sans erreur ni débordement, 390 et 1366 px', real=True)
def t_espace_smoke(b):
    for w, h in [(390, 844), (1366, 900)]:
        ctx, p = new_page(b, w=w, h=h, real=True)
        login(p, 'julien')
        p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
        for name in VIEWS:
            view(p, name)
            assert p.locator('.wd-err, .view .bad').count() == 0, f'{name} : {p.inner_text("#view")[:400]}'
            assert 'Cet écran n’a pas pu s’afficher' not in p.inner_text('#view'), name
            no_overflow(p, f'{name} {w}')
            shot(p, f'espace_{name}_{w}', full_page=True)
        clean(p)
        assert_clean(p, f'smoke {w}')
        ctx.close()
    # invité : lecture seule, aucun bouton d'écriture dans l'espace
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'visiteur')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    for name in VIEWS:
        view(p, name)
        for sel in ['.esp-cmd', '#carnet-in', '[data-a="esp-new-char"]', '[data-a="col-new"]', '#col-in', 'form[data-form^="o-"]', '[data-a="esp-vis"]', '.esp-hpform']:
            assert p.locator(sel).count() == 0, f'invité, {name} : {sel}'
        no_overflow(p, f'invité {name}')
    clean(p)
    assert_clean(p, 'invité')
    ctx.close()


def new_char(p):
    """« Nouveau personnage » : dans le menu « ⋯ » de la fiche (2.0), ailleurs le bouton de l'écran."""
    if p.locator('[data-a="f-menu"]').count():
        fiche_menu(p, 'esp-new-char')
    else:
        p.click('[data-a="esp-new-char"] >> nth=0')
    sheet_open(p)


def new_char_full(p, name, species='elf', cls='wizard', level='3'):
    new_char(p)
    p.fill('dialog.sheet[open] #f-name', name)
    # 2.0 (G2) : la création guidée est proposée par défaut ; ce parcours teste la « Saisie libre » (personnage existant)
    p.click('dialog.sheet[open] label.esp-mode:has(input[value="full"])')
    p.click('dialog.sheet[open] [data-sa="next"]'); settle(p, 200)
    p.select_option('dialog.sheet[open] #w-species', species)
    p.select_option('dialog.sheet[open] #w-cls-0', cls); settle(p, 200)
    p.fill('dialog.sheet[open] #w-lvl-0', level)
    p.click('dialog.sheet[open] [data-sa="next"]'); settle(p, 200)
    p.click('dialog.sheet[open] [data-sa="std"]'); settle(p, 150)
    p.click('dialog.sheet[open] [data-sa="next"]')
    p.wait_for_function(f"document.querySelector('.esp-fiche-h h1')?.textContent === {json.dumps(name)}", timeout=8000)
    settle(p, 600)


def hp_act(p, kind, n):
    p.fill('#hp-amt', str(n))
    p.click({'damage': '.esp-dmg', 'heal': '.esp-heal', 'temp': '.esp-tmp'}[kind])
    settle(p, 900)


@test('espace (fr) : création complète et légère, dégâts, soins, PV temp., emplacement, concentration, repos, niveau, annulation', real=True)
def t_espace_fiche(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    snap = snapshot(p)
    try:
        view(p, 'fiche')
        assert 'Tobin' in p.inner_text('.esp-fiche-h h1')
        # --- création d'une fiche complète (magicienne niveau 3, tableau standard)
        new_char_full(p, 'Mirabelle')
        assert 'Wizard' in p.inner_text('.esp-fiche-h'), p.inner_text('.esp-fiche-h')
        assert p.locator('.esp-abils .esp-abil').count() == 6
        hp0 = hp(p)
        assert hp0 == 20, hp0
        # dégâts, soins, PV temporaires, annulation (moteur de règles + serveur)
        hp_act(p, 'damage', 5); assert hp(p) == 15, hp(p)
        hp_act(p, 'heal', 2); assert hp(p) == 17, hp(p)
        hp_act(p, 'temp', 4); assert '+4' in p.inner_text('.esp-hpblock'), p.inner_text('.esp-hpblock')
        p.click('#top [data-a="undo"]'); settle(p, 1000)
        assert '+4' not in p.inner_text('.esp-hpblock'), 'PV temporaires annulés'
        assert hp(p) == 17
        # emplacement de sort (niv. 1 : 4 → 3), puis récupération
        row = '.esp-slotrow[data-key="sl-1"]'
        assert p.inner_text(f'{row} small') == '4/4', p.inner_text(row)
        p.click(f'{row} .esp-pip-b.on >> nth=0'); settle(p, 900)
        assert p.inner_text(f'{row} small') == '3/4'
        p.click(f'{row} .esp-pip-b:not(.on) >> nth=0'); settle(p, 900)
        assert p.inner_text(f'{row} small') == '4/4'
        p.click(f'{row} .esp-pip-b.on >> nth=0'); settle(p, 900)
        # concentration, puis dégâts : jet de Constitution demandé
        p.click('[data-a="f-conc"]'); sheet_open(p)
        p.fill('dialog.sheet[open] #f-spell', 'Bouclier'); p.click('dialog.sheet[open] [data-ok]'); settle(p, 900)
        assert 'Bouclier' in p.inner_text('.esp-conc')
        close_toasts(p)
        hp_act(p, 'damage', 4)
        assert 'Concentration' in toast_text(p), toast_text(p)
        shot(p, 'espace_fiche_caster_390', full_page=True)
        # repos court guidé : un dé de vie lancé pour moi
        before = hp(p)
        p.click('[data-a="f-short"]'); sheet_open(p)
        p.click('dialog.sheet[open] [data-sa="inc"]'); settle(p, 150)
        shot(p, 'espace_fiche_shortrest_390')
        p.click('dialog.sheet[open] [data-sa="go"]'); settle(p, 1100)
        assert hp(p) > before, (before, hp(p))
        # repos long : PV max, emplacements rendus, concentration terminée
        p.click('[data-a="f-long"]'); sheet_open(p)
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 1100)
        assert hp(p) == hp0
        assert p.inner_text(f'{row} small') == '4/4'
        assert p.locator('.esp-conc').count() == 0
        # montée de niveau guidée (PV fixes)
        # 2.0 (G2) : montée de niveau par étapes (classe et PV, choix, sorts, récapitulatif avant → après)
        p.click('[data-a="f-lvl"]'); sheet_open(p); settle(p, 600)
        p.click('dialog.sheet[open] [data-sa="next"]'); settle(p, 300)
        p.click('dialog.sheet[open] label:has(input[name="feat"][value="later"])'); settle(p, 200)
        for _ in range(4):
            if p.locator('dialog.sheet[open] [data-sa="go"]').count():
                break
            p.click('dialog.sheet[open] [data-sa="next"]'); settle(p, 300)
        assert 'Avant → après' in p.inner_text('dialog.sheet[open]'), 'aperçu du niveau suivant'
        shot(p, 'espace_fiche_levelup_390')
        p.click('dialog.sheet[open] [data-sa="go"]'); settle(p, 1500)
        assert 'Wizard (Magicien) 4' in p.inner_text('.esp-fiche-h'), p.inner_text('.esp-fiche-h')
        assert hp(p) == hp0 + 6, hp(p)
        # historique
        fiche_menu(p, 'f-history'); sheet_open(p); settle(p, 600)
        assert p.locator('dialog.sheet[open] .esp-hist li').count() >= 5
        p.keyboard.press('Escape'); settle(p, 300)
        no_overflow(p, 'fiche complète 390')
        # --- suivi léger seulement
        new_char(p)
        p.fill('dialog.sheet[open] #f-name', 'Ombre')
        p.click('dialog.sheet[open] label.esp-mode:has(input[value="light"])')
        p.click('dialog.sheet[open] [data-sa="next"]'); settle(p, 200)
        p.fill('dialog.sheet[open] #f-hp', '20'); p.fill('dialog.sheet[open] #f-ac', '13')
        p.click('dialog.sheet[open] [data-sa="next"]')
        p.wait_for_function("document.querySelector('.esp-fiche-h h1')?.textContent === 'Ombre'", timeout=8000); settle(p, 600)
        assert p.locator('.esp-grid[data-mode="light"]').count() == 1, 'suivi léger'
        assert hp(p) == 20 and 'CA 13' in p.inner_text('.esp-vitals'), p.inner_text('.esp-vitals')
        assert p.locator('.esp-abils').count() == 0, 'suivi léger : pas de caractéristiques'
        # état, inspiration, ressource suivie
        p.click('[data-a="f-conds"]'); sheet_open(p)
        p.click('dialog.sheet[open] [data-sa="cond"][data-id="poisoned"]'); settle(p, 900)
        esc_sheet(p)
        assert 'Poisoned' in p.inner_text('.esp-condrow')
        p.click('[data-a="f-insp"]'); settle(p, 800)
        assert p.get_attribute('[data-a="f-insp"]', 'aria-pressed') == 'true'
        p.click('[data-a="f-res-add"] >> nth=0'); sheet_open(p)
        p.fill('dialog.sheet[open] #f-name', 'Chance'); p.fill('dialog.sheet[open] #f-max', '3'); p.click('dialog.sheet[open] [data-ok]'); settle(p, 900)
        try:
            p.wait_for_function("document.querySelectorAll('.esp-res .esp-pip-b.on').length === 3", timeout=10000)
        except Exception:
            raise AssertionError('pastilles : ' + str(p.evaluate("Array.from(document.querySelectorAll('.esp-res')).map(e => e.innerText.replace(/\\s+/g,' ') + ' | on=' + e.querySelectorAll('.esp-pip-b.on').length)")))
        p.click('.esp-res .esp-pip-b.on >> nth=0'); settle(p, 800)
        p.wait_for_function("document.querySelectorAll('.esp-res .esp-pip-b.on').length === 2", timeout=10000)
        shot(p, 'espace_fiche_light_390', full_page=True)
        no_overflow(p, 'fiche légère 390')
        # photo de la fiche papier : envoi (POST …/assets), bouton flottant, plein écran
        import base64, tempfile, os
        png = os.path.join(tempfile.mkdtemp(), 'fiche.png')
        with open(png, 'wb') as fh:
            fh.write(base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC'))
        p.click('[data-a="f-menu"]'); p.wait_for_selector('dialog.sheet[open].fd-fiche-menu')
        with p.expect_file_chooser() as fc:
            p.click('dialog.sheet[open].fd-fiche-menu [data-a="f-paper"]')
        fc.value.set_files(png); settle(p, 2000)
        p.wait_for_selector('.esp-fab', timeout=8000)
        p.click('.esp-fab'); sheet_open(p); settle(p, 800)
        assert p.evaluate("document.querySelector('dialog.sheet[open] .esp-photo img').naturalWidth") > 0, 'photo affichée'
        shot(p, 'espace_fiche_paper_390')
        p.keyboard.press('Escape'); settle(p, 300)
        # réglages : partage, statut mort avec épitaphe
        fiche_menu(p, 'f-settings'); sheet_open(p)
        p.click('dialog.sheet[open] label.esp-visopt:has(input[name="sg"][value="name"])')
        p.click('dialog.sheet[open] label:has(input[name="status"][value="dead"])'); settle(p, 300)
        p.fill('dialog.sheet[open] textarea[name="epitaph"]', 'Partie sans laisser de traces.')
        shot(p, 'espace_fiche_settings_390')
        p.click('dialog.sheet[open] [data-sa="save"]'); settle(p, 1200)
        me = next(c for c in api(p, 'GET', f'/api/campaigns/{cid(p)}/characters?owner=me')['body']['items'] if c['name'] == 'Ombre')
        assert me['shareGroup'] == 'name' and me['status'] == 'dead', me
        assert 'Partie sans laisser de traces' in p.inner_text('.esp-fiche-h'), p.inner_text('.esp-fiche-h')
        p.click('#top [data-a="undo"]'); settle(p, 1200)
        me = next(c for c in api(p, 'GET', f'/api/campaigns/{cid(p)}/characters?owner=me')['body']['items'] if c['name'] == 'Ombre')
        assert me['status'] == 'active' and me['shareGroup'] == 'status', me
        # barre de commande : « -3 » sur le personnage affiché
        p.fill('#esp-cmd-fiche', '-3 rat'); p.press('#esp-cmd-fiche', 'Enter'); settle(p, 900)
        assert hp(p) == 17, hp(p)
        clean(p)
        assert_clean(p, 'fiche')
    finally:
        restore(p, snap)
    ctx.close()

@test('espace (fr) : sac et bourse (gain, paiement avec monnaie, objets suivis, ajout, annulation)', real=True)
def t_espace_sac(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    snap = snapshot(p)
    try:
        view(p, 'sac', '/' + char_id(p, 'Tobin'))
        gp = lambda: int(p.inner_text('.esp-purse .esp-coin-gp b'))
        sp = lambda: int(p.inner_text('.esp-purse .esp-coin-sp b'))
        g0 = gp()
        p.click('[data-a="sac-money"][data-m="gain"]'); sheet_open(p)
        p.fill('dialog.sheet[open] #f-amount', '12'); p.fill('dialog.sheet[open] #f-reason', 'prime'); p.click('dialog.sheet[open] [data-ok]'); settle(p, 900)
        assert gp() == g0 + 12, gp()
        p.click('[data-a="sac-money"][data-m="pay"]'); sheet_open(p)
        p.fill('dialog.sheet[open] #f-amount', '3'); p.click('dialog.sheet[open] label:has(input[name="unit"][value="sp"])'); p.click('dialog.sheet[open] [data-ok]'); settle(p, 900)
        assert gp() == g0 + 11 and sp() == 7, (gp(), sp())
        # objet suivi : flèches −1 / +1
        tk = p.locator('.esp-track', has_text='Arrows')
        q0 = int(tk.locator('.esp-track-q').inner_text())
        tk.locator('[data-a="sac-use"]').click(); settle(p, 900)
        assert int(p.locator('.esp-track', has_text='Arrows').locator('.esp-track-q').inner_text()) == q0 - 1
        p.locator('.esp-track', has_text='Arrows').locator('[data-a="sac-plus"]').click(); settle(p, 900)
        assert int(p.locator('.esp-track', has_text='Arrows').locator('.esp-track-q').inner_text()) == q0
        # ajout en une ligne + Entrée, puis annulation
        p.fill('#sac-name', 'Corde de chanvre'); p.press('#sac-name', 'Enter'); settle(p, 900)
        assert p.locator('.esp-item', has_text='Corde de chanvre').count() == 1
        shot(p, 'espace_sac_390', full_page=True)
        p.click('#top [data-a="undo"]'); settle(p, 900)
        assert p.locator('.esp-item', has_text='Corde de chanvre').count() == 0
        no_overflow(p, 'sac 390')
        clean(p)
        assert_clean(p, 'sac')
    finally:
        restore(p, snap)
    ctx.close()

def entries(p, query):
    return api(p, 'GET', f'/api/campaigns/{cid(p)}/entries?{query}')['body']['items']


@test('espace (fr) : notes rapides, liens @Nom, passage publié, témoignage, dépublication ; remy ne voit rien de privé et voit la publication en direct', real=True)
def t_espace_carnet(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    snap = snapshot(p)
    try:
        view(p, 'carnet')
        # note rapide : une ligne + Entrée, privée, mot-clé
        p.fill('#carnet-in', 'Lionel regarde mes pieds #soupcon')
        p.press('#carnet-in', 'Enter'); settle(p, 1000)
        first = p.locator('.esp-note').first
        assert 'Lionel regarde mes pieds' in first.inner_text() and 'priv' in first.get_attribute('class')
        assert first.locator('.esp-tagchip').count() == 1
        secret_id = first.get_attribute('data-note')
        # lien @Nom vers une fiche existante (recherche) : la première suggestion est surlignée, Entrée la choisit
        p.click('#carnet-in'); p.keyboard.type('Vu @Lion', delay=30)
        p.wait_for_selector('.esp-sugg >> text=Lionel Windwalker', timeout=5000)
        shot(p, 'espace_carnet_suggest_390')
        p.keyboard.press('Enter'); settle(p, 300)
        assert '@Lionel Windwalker' in p.input_value('#carnet-in'), p.input_value('#carnet-in')
        p.keyboard.type('à Beregost', delay=10); p.keyboard.press('Enter'); settle(p, 1000)
        assert p.locator('.esp-note').first.locator('a.elink', has_text='Lionel Windwalker').count() == 1
        # création au passage d'un PNJ privé avec @
        p.click('#carnet-in'); p.keyboard.type('Croisé @Gaspard', delay=30)
        p.wait_for_selector('.esp-sugg-b >> text=Gaspard', timeout=5000)
        p.click('.esp-sugg-b:has-text("Gaspard")'); settle(p, 900)
        p.press('#carnet-in', 'Enter'); settle(p, 1000)
        gasp = [e for e in entries(p, 'type=npc&owner=me&limit=100') if e['title'] == 'Gaspard']
        assert gasp and gasp[0]['visibility'] == 'private', gasp
        # note longue (deux paragraphes), puis « publier un passage » : la note reste privée
        p.click('[data-a="c-big"]'); sheet_open(p)
        p.fill('dialog.sheet[open] textarea', 'Ce que je garde pour moi : la clé du coffre.\n\nLe forgeron de Maerin vend des bottes gauches à 3 po.')
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 1000)
        note = p.locator('.esp-note').first
        long_id = note.get_attribute('data-note')
        note.locator('[data-a="c-passage"]').click(); sheet_open(p)
        p.click('dialog.sheet[open] label.esp-passage >> nth=1'); settle(p, 100)
        assert 'forgeron' in p.input_value('dialog.sheet[open] #pp-title').lower()
        shot(p, 'espace_carnet_passage_390')
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 500)
        # première publication au groupe : confirmation
        p.wait_for_selector('dialog.sheet[open] [data-ok]'); p.click('dialog.sheet[open] [data-ok]'); settle(p, 1200)
        pub = [e for e in entries(p, 'type=note&visibility=group&limit=100&full=1') if 'forgeron' in (e.get('body') or '')]
        assert pub and pub[0]['mine'], pub
        orig = api(p, 'GET', f'/api/campaigns/{cid(p)}/entries/{long_id}')['body']
        assert orig['visibility'] == 'private' and 'clé du coffre' in orig['body'], 'la note d’origine reste privée'
        # témoignage : un PNJ « Lionel Windwalker » existe déjà dans la base commune (publié par Rémy)
        n_lionel = len([e for e in entries(p, 'type=npc&limit=100') if e['title'] == 'Lionel Windwalker'])
        p.fill('#carnet-in', 'Lionel porte une seule botte, la droite. Louche.')
        p.press('#carnet-in', 'Enter'); settle(p, 1000)
        p.locator('.esp-note').first.locator('[data-a="c-passage"]').click(); sheet_open(p)
        p.fill('dialog.sheet[open] #pp-title', 'Lionel Windwalker')
        p.select_option('dialog.sheet[open] select[name="type"]', 'npc')
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 800)
        p.wait_for_selector('dialog.sheet[open] [data-tm]', timeout=5000)
        shot(p, 'espace_carnet_testimony_390')
        p.click('dialog.sheet[open] [data-tm]'); settle(p, 1200)
        tm = []
        for lionel in [e for e in entries(p, 'type=npc&visibility=group&limit=50') if e['title'] == 'Lionel Windwalker']:
            full = api(p, 'GET', f'/api/campaigns/{cid(p)}/entries/{lionel["id"]}')['body']
            tm += [c for c in full['children'] if c.get('data', {}).get('testimony') and c['mine']]
        tm = [c for c in tm if 'seule botte' in (c.get('body') or '')]
        assert tm and tm[0]['visibility'] == 'group', tm
        dup = [e for e in entries(p, 'type=npc&limit=100') if e['title'] == 'Lionel Windwalker']
        assert len(dup) == n_lionel, 'pas de doublon'

        # conflit 409 : la note change ailleurs pendant que je l'édite → « garder la mienne »
        n = p.locator('.esp-note').first
        nid = n.get_attribute('data-note')
        n.locator('[data-a="c-edit"]').click(); sheet_open(p)
        cur = api(p, 'GET', f'/api/campaigns/{cid(p)}/entries/{nid}')['body']
        assert api(p, 'PATCH', f'/api/campaigns/{cid(p)}/entries/{nid}', {'body': 'Version d’un autre appareil', 'ifVersion': cur['version']})['status'] == 200
        p.fill('dialog.sheet[open] textarea', 'Lionel porte une seule botte, la droite. Louche. (ma version)')
        p.click('dialog.sheet[open] [data-ok]')
        p.wait_for_selector('dialog.sheet[open] [data-pick="mine"]', timeout=5000)
        shot(p, 'espace_carnet_conflict_390')
        p.click('dialog.sheet[open] [data-pick="mine"]'); settle(p, 1200)
        assert 'ma version' in api(p, 'GET', f'/api/campaigns/{cid(p)}/entries/{nid}')['body']['body']
        p.errors[:] = [e for e in p.errors if 'status of 409' not in e]  # le 409 attendu

        # second joueur : rien de privé, publication en direct
        ctx2, r = new_page(b, w=390, h=844, real=True)
        login(r, 'remy')
        r.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
        snap_r = snapshot(r)
        assert api(r, 'GET', f'/api/campaigns/{cid(r)}/entries/{secret_id}')['status'] == 404
        assert api(r, 'GET', f'/api/campaigns/{cid(r)}/entries/{long_id}')['status'] == 404
        r.errors[:] = [e for e in r.errors if 'status of 404' not in e]  # les deux 404 attendus ci-dessus
        view(r, 'carnet')
        r.click('[data-a="c-filter"][data-f="withme"]'); settle(r, 1000)
        txt = r.inner_text('#view')
        assert 'regarde mes pieds' not in txt and 'clé du coffre' not in txt, 'notes privées de julien invisibles'
        assert 'forgeron de Maerin' in txt, 'passage publié visible'
        # julien publie une note privée (puce de visibilité) → elle apparaît chez remy sans recharger
        p.fill('#carnet-in', 'Rendez-vous à la taverne du Pied Gauche ce soir')
        p.press('#carnet-in', 'Enter'); settle(p, 1000)
        n = p.locator('.esp-note').first
        n.locator('[data-a="esp-vis"]').click(); sheet_open(p)
        p.click('dialog.sheet[open] label.esp-visopt:has(input[value="group"])'); p.click('dialog.sheet[open] [data-ok]'); settle(p, 1000)
        assert 'Groupe' in p.locator('.esp-note').first.locator('.esp-vis').inner_text()
        r.wait_for_selector('.esp-note >> text=taverne du Pied Gauche', timeout=8000)
        shot(r, 'espace_carnet_remy_withme_390', full_page=True)
        # « Ce que je sais en privé » chez remy sur la note partagée
        r.locator('.esp-note', has_text='taverne du Pied Gauche').locator('[data-a="c-pn"]').click(); settle(r, 900)
        r.fill('.esp-pn input[name="body"]', 'Julien ment toujours sur l’heure.'); r.press('.esp-pn input[name="body"]', 'Enter'); settle(r, 1200)
        assert 'ment toujours' in r.inner_text('.esp-pn')
        # dépublication : la note disparaît chez remy
        p.locator('.esp-note').first.locator('[data-a="c-unpub"]').click(); settle(p, 1000)
        assert 'Privé' in p.locator('.esp-note').first.locator('.esp-vis').inner_text()
        r.wait_for_function("!document.body.innerText.includes('taverne du Pied Gauche')", timeout=8000)
        # épingler, corbeille et restauration
        p.locator('.esp-note').first.locator('[data-a="c-pin"]').click(); settle(p, 900)
        assert 'pinned' in p.locator('.esp-note').first.get_attribute('class')
        p.locator('.esp-note').first.locator('[data-a="c-trash"]').click(); settle(p, 900)
        p.click('[data-a="c-filter"][data-f="trash"]'); settle(p, 900)
        assert p.locator('.esp-note', has_text='taverne du Pied Gauche').count() == 1
        p.locator('.esp-note', has_text='taverne du Pied Gauche').locator('[data-a="c-restore"]').click(); settle(p, 900)
        p.click('[data-a="c-filter"][data-f="all"]'); settle(p, 900)
        assert p.locator('.esp-note', has_text='taverne du Pied Gauche').count() == 1
        # recherche
        p.fill('#carnet-q', 'forgeron'); settle(p, 1200)
        assert p.locator('.esp-note').count() >= 1 and all('forgeron' in t.lower() for t in p.locator('.esp-note').all_inner_texts())
        shot(p, 'espace_carnet_390', full_page=True)
        no_overflow(p, 'carnet 390'); no_overflow(r, 'carnet remy 390')
        clean(p); clean(r)
        assert_clean(p, 'carnet julien'); assert_clean(r, 'carnet remy')
        restore(r, snap_r)
        ctx2.close()
    finally:
        restore(p, snap)
    ctx.close()

@test('espace (fr) : Registre des chaussures gauches (ajout en 5 s, odeur, tri, barre de commande, publication au groupe), objectifs', real=True)
def t_espace_collections(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    snap = snapshot(p)
    try:
        view(p, 'collections')
        p.click('.esp-colcard:has-text("Registre des chaussures gauches")'); settle(p, 1000)
        count = lambda: int(re.search(r'\d+', p.inner_text('.esp-count')).group())
        n0 = count()
        # ajout en une ligne + Entrée
        p.fill('#col-in', 'Chaussure gauche de Lionel'); p.press('#col-in', 'Enter'); settle(p, 1200)
        assert count() == n0 + 1, (n0, count())
        assert p.locator('.esp-piece', has_text='Chaussure gauche de Lionel').count() == 1
        # odeur 4/5 et état
        p.click('.esp-piece:has-text("Chaussure gauche de Lionel")'); sheet_open(p)
        p.click('dialog.sheet[open] label:has(input[name="f_odeurNiv"][value="4"])')
        p.select_option('dialog.sheet[open] #f-f_etat', 'usee')
        p.fill('dialog.sheet[open] #f-f_proprietaire', 'Lionel Windwalker')
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 1200)
        card = p.locator('.esp-piece', has_text='Chaussure gauche de Lionel')
        assert card.locator('.esp-rating i.on').count() == 4, card.inner_html()
        assert 'Lionel Windwalker' in card.inner_text()
        # tri par odeur
        p.select_option('#col-sort', 'odeurNiv'); settle(p, 500)
        assert 'Chaussure gauche de Lionel' in p.locator('.esp-piece').first.inner_text()
        shot(p, 'espace_collection_lefty_390', full_page=True)
        no_overflow(p, 'collection 390')
        # barre de commande (Mon espace) : chaussure gauche, et refus poli d'une chaussure droite
        view(p, 'moi')
        p.keyboard.press('/')
        assert p.evaluate('document.activeElement.id') == 'esp-cmd-moi', 'la touche / mène à la barre de commande'
        p.fill('#esp-cmd-moi', 'chaussette gauche de Rémy'); p.press('#esp-cmd-moi', 'Enter'); settle(p, 1200)
        assert 'Chaussette gauche' in toast_text(p), toast_text(p)
        close_toasts(p)
        p.fill('#esp-cmd-moi', 'chaussure droite du forgeron'); p.press('#esp-cmd-moi', 'Enter'); settle(p, 600)
        assert 'DROITE' in toast_text(p), toast_text(p)
        # publication de la collection au groupe (ses pièces suivent)
        view(p, 'collections')
        p.click('.esp-colcard:has-text("Registre des chaussures gauches")'); settle(p, 1000)
        assert count() == n0 + 2
        p.click('[data-a="col-vis"]'); sheet_open(p)
        p.click('dialog.sheet[open] label.esp-visopt:has(input[value="group"])'); p.click('dialog.sheet[open] [data-ok]'); settle(p, 600)
        if p.locator('dialog.sheet[open] [data-ok]').count():  # première publication au groupe : confirmation
            p.click('dialog.sheet[open] [data-ok]')
        settle(p, 2000)
        ctx2, r = new_page(b, w=390, h=844, real=True)
        login(r, 'remy')
        r.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
        snap_r = snapshot(r)
        view(r, 'collections')
        r.click('.esp-colcard:has-text("Registre des chaussures gauches")'); settle(r, 1200)
        assert r.locator('.esp-piece', has_text='Chaussure gauche de Lionel').count() == 1, r.inner_text('#view')
        assert r.locator('#col-in').count() == 0, 'pas d’ajout dans la collection d’un autre'
        shot(r, 'espace_collection_remy_390', full_page=True)
        # nouvelle collection depuis un modèle
        view(p, 'collections')
        p.click('[data-a="col-new"] >> nth=0'); sheet_open(p)
        p.click('dialog.sheet[open] [data-tpl="boulangeries"]'); settle(p, 300)
        sheet_open(p); p.click('dialog.sheet[open] [data-ok]'); settle(p, 1500)
        p.wait_for_selector('#col-in')
        p.fill('#col-in', 'Tradition de la rue des Filatiers'); p.press('#col-in', 'Enter'); settle(p, 1200)
        assert p.locator('.esp-piece').count() == 1
        # objectifs : quête secrète, rappel daté, compteur
        view(p, 'objectifs')
        p.fill('#o-q', 'Retrouver la chaussette de Brandobaris'); p.check('input[name="secret"]'); p.press('#o-q', 'Enter'); settle(p, 1200)
        g = p.locator('.esp-goal', has_text='Retrouver la chaussette de Brandobaris')
        assert g.count() == 1 and 'Secret' in g.inner_text() and 'Privé' in g.inner_text()
        g.locator('label:has(input[value="done"])').click(); settle(p, 1000)
        assert 'done' in p.locator('.esp-goal', has_text='Retrouver la chaussette de Brandobaris').get_attribute('class')
        p.click('[data-a="o-tab"][data-t="rappels"]'); settle(p, 600)
        p.fill('#o-r', 'Demander les lingots à Noah'); p.fill('#o-rd', '2026-01-02'); p.press('#o-r', 'Enter'); settle(p, 1200)
        li = p.locator('.esp-rems li', has_text='Demander les lingots')
        assert 'En retard' in li.inner_text(), li.inner_text()
        li.locator('input[type="checkbox"]').check(); settle(p, 1000)
        p.click('[data-a="o-tab"][data-t="compteurs"]'); settle(p, 600)
        p.fill('#o-c', 'Gobelins assommés'); p.press('#o-c', 'Enter'); settle(p, 1200)
        c = p.locator('.esp-counter', has_text='Gobelins assommés')
        for _ in range(3):
            c.locator('[data-d="1"]').click()
        settle(p, 1600)
        assert p.locator('.esp-counter', has_text='Gobelins assommés').locator('.esp-counter-v').inner_text() == '3'
        shot(p, 'espace_objectifs_390', full_page=True)
        no_overflow(p, 'objectifs 390')
        clean(p); clean(r)
        assert_clean(p, 'collections julien'); assert_clean(r, 'collections remy')
        restore(r, snap_r)
        ctx2.close()
    finally:
        restore(p, snap)
    ctx.close()

MY_WIDGETS = ['perso', 'notes', 'etats', 'attaques', 'sorts', 'ressources', 'inventaire', 'bourse', 'collection', 'compteur', 'rappels', 'liste', 'lien']


def add_widgets(p, types):
    # 2.0 (chantier F) : julien est présent à la soirée de démonstration ; le tableau de bord reste à un toucher
    if p.locator('[data-a="sv-mode"][data-to="dash"]').count():
        p.click('[data-a="sv-mode"][data-to="dash"]'); settle(p, 600)
    if p.locator('.tpl[data-id="papier"]').count():
        p.click('[data-a="dash-blank"]'); settle(p, 600)
    elif not p.locator('.dash.editing').count():
        p.click('[data-a="dash-edit"]'); settle(p, 300)
    for t in types:
        p.click('.dash-bar [data-a="w-add-open"]'); p.wait_for_selector('dialog.sheet[open] .cat')
        p.click(f'dialog.sheet[open] [data-a="w-add"][data-type="{t}"]'); settle(p, 400)
    p.click('[data-a="dash-edit"]'); settle(p, 1200)


@test('espace (fr) : modules du tableau de bord (rendu, actions, petit format)', real=True)
def t_espace_widgets(b):
    ctx, p = new_page(b, w=1366, h=900, real=True)
    login(p, 'julien')
    p.wait_for_selector('.view-dashboard', timeout=10000); settle(p, 600)
    snap = snapshot(p)
    try:
        add_widgets(p, MY_WIDGETS)
        for t in MY_WIDGETS:
            assert p.locator(f'.wd[data-w-type="{t}"]').count() == 1, t
        assert p.locator('.wd-err').count() == 0, p.inner_text('#view')[:600]
        # états : une condition en un geste
        p.click('.wd[data-w-type="etats"] [data-a="ew-conds"]'); sheet_open(p)
        p.click('dialog.sheet[open] [data-sa="cond"][data-id="prone"]'); settle(p, 1000)
        esc_sheet(p)
        assert p.get_attribute('.wd[data-w-type="etats"] [data-a="ew-cond"][data-id="prone"]', 'aria-pressed') == 'true'
        # attaques : jet pour toucher
        p.click('.wd[data-w-type="attaques"] [data-a="wa-hit"] >> nth=0'); settle(p, 1000)
        assert p.locator('.wd[data-w-type="attaques"] .roll-n').count() == 1
        # inventaire −1
        q0 = int(p.locator('.wd[data-w-type="inventaire"] .esp-qty').first.inner_text())
        p.click('.wd[data-w-type="inventaire"] [data-a="wi-use"] >> nth=0'); settle(p, 1000)
        assert int(p.locator('.wd[data-w-type="inventaire"] .esp-qty').first.inner_text()) == q0 - 1
        # liste, lien
        p.fill('.wd[data-w-type="liste"] input[name="title"]', 'À demander au MJ'); p.press('.wd[data-w-type="liste"] input[name="title"]', 'Enter'); settle(p, 1200)
        p.fill('.wd[data-w-type="liste"] input[name="text"]', 'Prix des bottes'); p.press('.wd[data-w-type="liste"] input[name="text"]', 'Enter'); settle(p, 1200)
        assert 'Prix des bottes' in p.inner_text('.wd[data-w-type="liste"]')
        p.click('.wd[data-w-type="lien"] [data-a="wk-config"]'); sheet_open(p)
        p.fill('dialog.sheet[open] #f-url', 'example.org/playlist'); p.fill('dialog.sheet[open] #f-label', 'Playlist de la table'); p.click('dialog.sheet[open] [data-ok]'); settle(p, 900)
        p.wait_for_selector('.wd[data-w-type="lien"] a.esp-extlink[href="https://example.org/playlist"]', timeout=8000)
        a = p.locator('.wd[data-w-type="lien"] a.esp-extlink')
        assert a.get_attribute('rel') == 'noopener noreferrer' and a.get_attribute('href') == 'https://example.org/playlist'
        shot(p, 'espace_widgets_1366', full_page=True)
        no_overflow(p, 'modules 1366')
        p.set_viewport_size({'width': 390, 'height': 844}); settle(p, 600)
        no_overflow(p, 'modules 390')
        shot(p, 'espace_widgets_390', full_page=True)
        clean(p)
        assert_clean(p, 'modules')
    finally:
        restore(p, snap)
    ctx.close()

@test('espace (en) : sarah, version anglaise native (aucun mot français), 1366 et 390 px, actions et toasts', real=True)
def t_espace_english(b):
    for w, h in [(1366, 900), (390, 844)]:
        ctx, p = new_page(b, w=w, h=h, real=True, lang='en')
        login(p, 'sarah')
        p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
        snap = snapshot(p)
        assert p.evaluate('document.documentElement.lang') == 'en'
        for name in VIEWS:
            view(p, name)
            left = french_left(p); assert not left, f'{name} {w} : {left}'
            no_overflow(p, f'{name} en {w}')
            shot(p, f'espace_en_{name}_{w}', full_page=True)
        if w == 1366:
            # fiche : Saz (suivi léger dans les données de démo), puis création d'une clerc complète en anglais
            view(p, 'fiche')
            assert 'Saz' in p.inner_text('.esp-fiche-h h1')
            new_char(p)
            left = french_left(p); assert not left, f'assistant : {left}'
            p.keyboard.press('Escape'); settle(p, 300)
            new_char_full(p, 'Brother Oak', species='human', cls='cleric', level='3')
            assert 'Cleric 3' in p.inner_text('.esp-fiche-h'), p.inner_text('.esp-fiche-h')
            left = french_left(p); assert not left, f'fiche complète : {left}'
            hp0 = hp(p)
            hp_act(p, 'damage', 6); assert hp(p) == hp0 - 6
            left = french_left(p); assert not left, f'toast dégâts : {left} {toast_text(p)}'
            hp_act(p, 'heal', 6); assert hp(p) == hp0
            p.click('.esp-slotrow[data-key="sl-1"] .esp-pip-b.on >> nth=0'); settle(p, 900)
            assert 'Level 1 spell slot' in toast_text(p), toast_text(p)
            p.click('[data-a="f-conds"]'); sheet_open(p)
            left = french_left(p); assert not left, f'états : {left}'
            p.click('dialog.sheet[open] [data-sa="cond"][data-id="frightened"]'); settle(p, 900)
            esc_sheet(p)
            assert 'Frightened' in p.inner_text('.esp-condrow')
            for a in ['f-short', 'f-long', 'f-lvl', 'f-settings', 'f-history']:
                if a in ('f-settings', 'f-history'):
                    fiche_menu(p, a)  # 2.0 : menu « ⋯ » de la fiche
                else:
                    p.click(f'[data-a="{a}"]')
                sheet_open(p); settle(p, 500)
                left = french_left(p); assert not left, f'{a} : {left}'
                shot(p, f'espace_en_{a}')
                p.keyboard.press('Escape'); settle(p, 300)
            # barre de commande en anglais
            p.fill('#esp-cmd-fiche', 'temp 5'); p.press('#esp-cmd-fiche', 'Enter'); settle(p, 900)
            assert '+5' in p.inner_text('.esp-hpblock')
            p.click('[data-a="esp-cmd-help"]'); sheet_open(p)
            left = french_left(p); assert not left, f'aide : {left}'
            p.keyboard.press('Escape'); settle(p, 300)
            # carnet : note rapide, puce de visibilité
            view(p, 'carnet')
            p.fill('#carnet-in', 'The shepherd spirits whisper about a missing left boot')
            p.press('#carnet-in', 'Enter'); settle(p, 1000)
            assert 'Private' in p.locator('.esp-note').first.locator('.esp-vis').inner_text()
            p.locator('.esp-note').first.locator('[data-a="esp-vis"]').click(); sheet_open(p)
            left = french_left(p); assert not left, f'visibilité : {left}'
            p.keyboard.press('Escape'); settle(p, 300)
            left = french_left(p); assert not left, f'carnet après note : {left}'
            # collection : registre en anglais
            view(p, 'collections')
            p.click('[data-a="col-new"] >> nth=0'); sheet_open(p)
            left = french_left(p); assert not left, f'modèles : {left}'
            p.click('dialog.sheet[open] [data-tpl="lefty"]'); settle(p, 300)
            sheet_open(p); assert p.input_value('dialog.sheet[open] #f-title') == 'Left Shoe Registry'
            p.click('dialog.sheet[open] [data-ok]'); p.wait_for_selector('#col-in'); settle(p, 800)
            p.fill('#col-in', 'Dwarven work boot'); p.press('#col-in', 'Enter'); settle(p, 1200)
            p.click('.esp-piece:has-text("Dwarven work boot")'); sheet_open(p)
            left = french_left(p); assert not left, f'pièce : {left}'
            p.keyboard.press('Escape'); settle(p, 300)
            # sac
            view(p, 'sac')
            p.click('[data-a="sac-money"][data-m="gain"]'); sheet_open(p)
            left = french_left(p); assert not left, f'bourse : {left}'
            p.fill('dialog.sheet[open] #f-amount', '5'); p.click('dialog.sheet[open] [data-ok]'); settle(p, 900)
            assert 'gp' in toast_text(p), toast_text(p)
            left = french_left(p); assert not left, f'sac : {left}'
            # modules du tableau de bord
            go(p, f'#/c/{cid(p)}'); p.wait_for_selector('.view-dashboard'); settle(p, 600)
            add_widgets(p, MY_WIDGETS)
            assert p.locator('.wd-err').count() == 0
            left = french_left(p); assert not left, f'modules : {left}'
            shot(p, 'espace_en_widgets_1366', full_page=True)
            p.click('.dash-bar [data-a="w-add-open"]') if p.locator('.dash-bar').count() else None
        clean(p)
        assert_clean(p, f'anglais {w}')
        restore(p, snap)
        ctx.close()


@test('espace : thèmes tobin, grimoire, sombre (et quelques autres) sans débordement, 390 et 1366 px (captures)', real=True)
def t_espace_themes(b):
    for w, h in [(390, 844), (1366, 900)]:
        ctx, p = new_page(b, w=w, h=h, real=True)
        login(p, 'julien')
        p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
        snap = snapshot(p)
        for theme in ['tobin', 'grimoire', 'sombre', 'atelier-lefty', 'feerique', 'buttercup']:
            set_prefs(p, theme=theme, themeFollowsCharacter=False)
            for name in ['moi', 'fiche', 'carnet', 'collections']:
                view(p, name)
                if name == 'collections':
                    p.click('.esp-colcard >> nth=0'); settle(p, 900)
                assert f'theme-{theme}' in p.evaluate('document.documentElement.className')
                no_overflow(p, f'{theme} {name} {w}')
                if theme in ['tobin', 'grimoire', 'sombre'] or name == 'fiche':
                    shot(p, f'espace_theme_{theme}_{name}_{w}', full_page=(w == 1366))
        # l'interface suit le thème du personnage actif (Tobin → thème « tobin »)
        set_prefs(p, theme='clair', themeFollowsCharacter=True); view(p, 'moi')
        assert 'theme-tobin' in p.evaluate('document.documentElement.className')
        set_prefs(p, theme='auto', themeFollowsCharacter=False)
        clean(p)
        assert_clean(p, f'thèmes {w}')
        restore(p, snap)
        ctx.close()

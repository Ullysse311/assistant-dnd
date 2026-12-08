# -*- coding: utf-8 -*-
"""Équipe « Liens et accueil » contre le VRAI serveur (run.py --real) : liens @Nom / [[Nom]] (Entrée, Tab, toucher,
saisie rapide liée par le serveur, titre réel des liens), barre de commande (aperçu, fermeture, avantage, concentration),
expédition publiée et vue du MJ, inscription en trois champs puis accueil en quatre étapes, invité en lecture seule
(« Précédemment… », pas de bouton d'écriture ni de vues inutiles), Quoi de neuf regroupé, doublon de fiche, version
anglaise sans un mot de français (sarah). Téléphone 390 px et PC 1366 px, captures dans test/e2e/shots/liens_*."""
import re, time
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, CFG, PASSWORD, _block_fonts, nav_hrefs

UNIQ = str(int(time.time()))[-5:]
FRENCH = re.compile(r"\b(le|la|les|des|une|pour|avec|personnage|réglages|enregistrer|annuler|rechercher|quête|quêtes|butin|rumeur|"
                    r"fiche|fiches|témoignage|commentaire|historique|modifier|ajouter|publier|privé|groupe|nouvelle|nouveau|brouillon|"
                    r"expédition|lecture seule|précédemment|amical|alliée?|inconnue?|famille|sur|dans)\b|[éèêàùçôîœ]", re.I)
EXEMPT = {'Rémy', 'Château-Suif', 'Français', 'Maître', 'Élodie'}


def clean(p, extra=()):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e and 'status of 429' not in e
                   and not any(f'status of {s}' in e for s in extra)]


def login(p, user):
    """Connexion ; le serveur limite les tentatives (10 par minute et par adresse) : on patiente puis on réessaie."""
    for attempt in range(4):
        p.wait_for_selector('form[data-form="login"]')
        p.fill('#f-username', user)
        p.fill('#f-password', PASSWORD)
        p.click('form[data-form="login"] button[type="submit"]')
        try:
            p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=8000)
            settle(p)
            return
        except Exception:  # noqa: BLE001
            if attempt == 3:
                raise
            p.errors[:] = [e for e in p.errors if 'status of 429' not in e]
            p.wait_for_timeout(20000)


def cid(p):
    return p.evaluate("location.hash.split('/')[2]")


def open_campaign(p, view=''):
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse'); settle(p, 500)
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    if view:
        go(p, f'#/c/{cid(p)}/{view}')
    settle(p, 700)


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, path, body]) => { const r = await fetch(path, { method: m, headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: body ? JSON.stringify(body) : undefined });
      const t = await r.text(); try { return { status: r.status, body: JSON.parse(t) }; } catch (e) { return { status: r.status, body: t }; } }""", [method, path, body])


def confirm_if_asked(p):
    settle(p, 300)
    if p.locator('dialog.sheet[open] [data-ok]').count():
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 400)


def corpus(p):
    """Contenu écrit par les joueurs (titres, textes, noms) : il peut être en français, l'interface non. Les attitudes des
    PNJ n'en font PAS partie : elles doivent s'afficher traduites (liste fermée)."""
    return p.evaluate("""async (c) => { const out = new Set();
      const add = (v, k) => { if (k === 'attitude') return; if (typeof v === 'string') { out.add(v.trim()); for (const l of v.split('\\n')) { const x = l.trim(); if (x.length >= 2) { out.add(x); out.add(x.replace(/\\[\\[entry:[^|\\]]*\\|?([^\\]]*)\\]\\]/g, '$1')); out.add(x.replace(/[#*_>`\\[\\]()]/g, '').trim()); } } }
        else if (Array.isArray(v)) v.forEach((x) => add(x)); else if (v && typeof v === 'object') Object.entries(v).forEach(([kk, x]) => add(x, kk)); };
      for (const q of ['entries?limit=500&full=1&withChildren=1', 'members', 'characters', 'activity?limit=200']) {
        try { const r = await fetch(`/api/campaigns/${c}/${q}`); const j = await r.json(); add(j.items || j); } catch (e) {} }
      return [...out].filter((x) => x.length >= 2).sort((a, b) => b.length - a.length); }""", cid(p))


def french_left(p, sel='#view', words=None):
    txt = p.evaluate("""(s) => { const r = document.querySelector(s) || document.body; return r.innerText + ' ' + Array.from(r.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('placeholder') || '')).join(' ') + ' ' + (document.querySelector('#tabs')?.innerText || '') + ' ' + (document.querySelector('#top')?.innerText || '') + ' ' + Array.from(document.querySelectorAll('dialog[open], .toast')).map((d) => d.innerText).join(' ') }""", sel)
    for w in list(words or []) + list(EXEMPT):
        if w in txt:
            txt = txt.replace(w, ' ∅ ')
    return sorted(set(txt[max(0, m.start() - 25):m.end() + 25].replace('\n', ' ') for m in FRENCH.finditer(txt)))


def touch_page(b, real=True, w=390, h=844):
    """Comme new_page, mais un téléphone tactile (tap)."""
    ctx = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1, locale='fr-FR', has_touch=True, is_mobile=True,
                        reduced_motion='reduce', bypass_csp=True)
    ctx.route(re.compile(r'https://fonts\.(googleapis|gstatic)\.com/.*'), _block_fonts)
    p = ctx.new_page()
    p.errors = []
    p.on('console', lambda m: p.errors.append(m.text) if m.type == 'error' and 'favicon' not in m.text else None)
    p.on('pageerror', lambda e: p.errors.append('PAGEERROR ' + str(e)))
    p.goto(f"{CFG['real']}/?e2e=1#/login")
    p.wait_for_selector('body.ready', timeout=15000)
    return ctx, p


def last_note(p, c):
    items = api(p, 'GET', f'/api/campaigns/{c}/entries?type=note&owner=me&full=1&limit=5&sort=created')['body']['items']
    return items[0]


def entry_id(p, c, typ, title):
    items = api(p, 'GET', f'/api/campaigns/{c}/entries?type={typ}&limit=50&q={title}')['body']['items']
    return next(e['id'] for e in items if e['title'] == title)


def write_note(p, text):
    p.click('#carnet-in'); p.fill('#carnet-in', '')
    p.type('#carnet-in', text, delay=25)


@test('liens · carnet (fr, julien) : @Nom + Entrée ou Tab choisit la suggestion, saisie rapide liée par le serveur, [[Nom]], titre réel des liens', real=True)
def t_links_fr(b):
    ctx, p = new_page(b, real=True)
    login(p, 'julien'); open_campaign(p, 'carnet')
    c = cid(p)
    jacob = entry_id(p, c, 'npc', 'Jacob')
    lionel = entry_id(p, c, 'npc', 'Lionel Windwalker')
    # menu ouvert : Entrée choisit la première suggestion (sans envoyer), puis Entrée envoie
    write_note(p, f'Vu @Jaco')
    p.wait_for_selector('#carnet-sugg .esp-sugg-b >> text=Jacob', timeout=6000)
    assert p.get_attribute('#carnet-sugg li >> nth=0', 'aria-selected') == 'true', 'la première suggestion est surlignée'
    shot(p, 'liens_carnet_menu_390')
    p.keyboard.press('Enter'); settle(p, 500)
    assert p.input_value('#carnet-in') == 'Vu @Jacob ', p.input_value('#carnet-in')
    p.type('#carnet-in', f'au port {UNIQ}', delay=10)
    p.keyboard.press('Enter'); settle(p, 1200)
    n = last_note(p, c)
    assert f'[[entry:{jacob}|Jacob]]' in n['body'], n['body']
    # Tab choisit aussi (nom en plusieurs mots)
    write_note(p, 'Puis @lion')
    p.wait_for_selector('#carnet-sugg .esp-sugg-b >> text=Lionel Windwalker', timeout=6000)
    p.keyboard.press('Tab'); settle(p, 400)
    assert p.input_value('#carnet-in') == 'Puis @Lionel Windwalker ', p.input_value('#carnet-in')
    assert p.evaluate("document.activeElement.id") == 'carnet-in', 'Tab ne quitte pas le champ'
    p.keyboard.press('Enter'); settle(p, 1200)
    assert f'[[entry:{lionel}|Lionel Windwalker]]' in last_note(p, c)['body']
    # saisie rapide, sans menu (curseur après d'autres mots) : le serveur lie le titre exact, sans accents ni casse
    write_note(p, f'Rapide : @jacob est revenu, et [[lionel windwalker]] aussi {UNIQ}')
    assert p.locator('#carnet-sugg').count() == 0
    p.keyboard.press('Enter'); settle(p, 1200)
    body = last_note(p, c)['body']
    assert f'[[entry:{jacob}|jacob]] est revenu' in body and f'[[entry:{lionel}|lionel windwalker]]' in body, body
    # rendu : liens cliquables, et la note « Soupçons » ([[entry:ID]] sans libellé) montre le vrai titre
    p.wait_for_selector(f'.esp-note a.elink[href$="/wiki/{jacob}"]')
    sus = p.locator('.esp-note:has-text("Je n’ai pas confiance")')
    if not sus.count():
        p.fill('#carnet-q', 'confiance'); settle(p, 1200)
        sus = p.locator('.esp-note:has-text("Je n’ai pas confiance")')
    assert 'Lionel Windwalker' in sus.first.inner_text(), sus.first.inner_text()
    assert 'fiche liée' not in sus.first.inner_text()
    shot(p, 'liens_carnet_links_390', full_page=True)
    # la fiche de Jacob liste la note en rétrolien (chez Julien)
    go(p, f'#/c/{c}/wiki/{jacob}'); settle(p, 1000)
    assert p.locator('.wk-backlinks li').count() >= 1
    no_overflow(p, 'fiche Jacob')
    clean(p); assert_clean(p, 'julien carnet')
    ctx.close()


@test('liens · carnet au téléphone : toucher une suggestion la choisit (le champ garde le focus) ; micro seulement si permis', real=True)
def t_touch(b):
    ctx, p = touch_page(b)
    login(p, 'julien'); open_campaign(p, 'carnet')
    c = cid(p)
    jacob = entry_id(p, c, 'npc', 'Jacob')
    p.tap('#carnet-in')
    p.type('#carnet-in', 'Touché @Jac', delay=25)
    p.wait_for_selector('#carnet-sugg .esp-sugg-b >> text=Jacob', timeout=6000)
    p.tap('#carnet-sugg .esp-sugg-b >> text=Jacob'); settle(p, 500)
    assert p.input_value('#carnet-in') == 'Touché @Jacob ', p.input_value('#carnet-in')
    assert p.evaluate("document.activeElement.id") == 'carnet-in'
    p.type('#carnet-in', UNIQ, delay=10)
    p.tap('form[data-form="c-add"] button[type="submit"]'); settle(p, 1200)
    assert f'[[entry:{jacob}|Jacob]]' in last_note(p, c)['body']
    # micro : affiché seulement si l'API existe et que la politique de la page l'autorise
    allowed = p.evaluate("!!(window.SpeechRecognition || window.webkitSpeechRecognition) && ((document.permissionsPolicy || document.featurePolicy)?.allowsFeature?.('microphone') !== false)")
    assert (p.locator('[data-a="c-mic"]').count() > 0) == allowed
    shot(p, 'liens_carnet_touch_390')
    clean(p); assert_clean(p, 'julien tactile')
    ctx.close()


@test('liens · barre de commande Ctrl+K : aperçu avant Entrée, fermeture après succès, « avantage », concentration demande le sort, aide hors du focus', real=True)
def t_cmd(b):
    ctx, p = new_page(b, w=1366, h=900, real=True)
    login(p, 'julien'); open_campaign(p, 'wiki')
    p.keyboard.press('Control+k'); settle(p, 400)
    p.wait_for_selector('dialog.sheet[open] input[name="q"]')
    p.type('dialog.sheet[open] input[name="q"]', '-7 gobelin', delay=20); settle(p, 300)
    prev = p.inner_text('#esp-cmd-p-global')
    assert prev.startswith('→') and '−7 PV' in prev and re.search(r'\d+ → \d+', prev), prev
    # l'aide ne passe pas sous l'anneau de focus du champ
    form = p.locator('dialog.sheet[open] form.esp-cmd').bounding_box()
    hint = p.locator('dialog.sheet[open] .esp-cmd-prev').bounding_box()
    assert hint['y'] >= form['y'] + form['height'] + 4, (form, hint)
    shot(p, 'liens_cmd_preview_1366')
    p.keyboard.press('Enter'); settle(p, 1200)
    assert p.locator('dialog.sheet[open]').count() == 0, 'la barre se ferme après une commande réussie'
    p.keyboard.press('Control+k'); settle(p, 400)
    p.type('dialog.sheet[open] input[name="q"]', '+7', delay=20); settle(p, 200)
    p.keyboard.press('Enter'); settle(p, 1000)
    # jet avec avantage : le mot apparaît dans l'aperçu et dans le résultat
    p.keyboard.press('Control+k'); settle(p, 400)
    p.type('dialog.sheet[open] input[name="q"]', '1d20+6 adv', delay=20); settle(p, 300)
    assert 'avantage' in p.inner_text('#esp-cmd-p-global').lower()
    p.keyboard.press('Enter'); settle(p, 1200)
    assert p.locator('dialog.sheet[open]').count() == 0
    assert 'avantage' in p.inner_text('#toasts').lower(), p.inner_text('#toasts')
    # concentration sans nom : le sort est demandé (et non « sort »)
    p.keyboard.press('Control+k'); settle(p, 400)
    p.type('dialog.sheet[open] input[name="q"]', 'concentration', delay=20); settle(p, 300)
    assert 'sort' in p.inner_text('#esp-cmd-p-global')
    p.keyboard.press('Enter'); settle(p, 700)
    p.wait_for_selector('dialog.sheet[open] #f-spell')
    p.fill('dialog.sheet[open] #f-spell', 'Bénédiction'); p.click('dialog.sheet[open] [data-ok]'); settle(p, 1200)
    c = cid(p)
    tobin = next(x for x in api(p, 'GET', f'/api/campaigns/{c}/characters')['body']['items'] if x.get('mine'))
    assert (tobin['sheet'].get('concentration') or {}).get('spell') == 'Bénédiction', tobin['sheet'].get('concentration')
    p.keyboard.press('Control+k'); settle(p, 400)
    p.type('dialog.sheet[open] input[name="q"]', 'fin de concentration', delay=10); p.keyboard.press('Enter'); settle(p, 1000)
    assert p.locator('dialog.sheet[open]').count() == 0
    # commande inconnue : la barre reste ouverte
    p.keyboard.press('Control+k'); settle(p, 400)
    p.type('dialog.sheet[open] input[name="q"]', 'zzz blabla', delay=10); settle(p, 200)
    assert p.locator('#esp-cmd-p-global.warn').count() == 1
    p.keyboard.press('Enter'); settle(p, 600)
    assert p.locator('dialog.sheet[open]').count() == 1
    p.keyboard.press('Escape'); settle(p, 300)
    clean(p); assert_clean(p, 'julien Ctrl+K')
    ctx.close()


@test('liens · expédition : proposée au groupe (confirmation), inscrit d’office, vue et validée par le MJ (« Confirmed date ») ; brouillon marqué', real=True)
def t_expedition(b):
    ctx, p = new_page(b, real=True)
    login(p, 'julien'); open_campaign(p, 'expeditions')
    c = cid(p)
    title = f'Crique {UNIQ}'
    p.click('[data-a="exp-new"]'); settle(p, 400)
    p.fill('dialog.sheet[open] #f-title', title)
    p.fill('dialog.sheet[open] #f-goal', 'Retrouver la botte gauche du capitaine')
    assert p.is_checked('dialog.sheet[open] input[name="visibility"][value="group"]'), 'proposée au groupe par défaut'
    p.click('dialog.sheet[open] [data-ok]'); confirm_if_asked(p); settle(p, 900)
    exp = next(e for e in api(p, 'GET', f'/api/campaigns/{c}/entries?type=expedition&limit=100&full=1')['body']['items'] if e['title'] == title)
    assert exp['visibility'] == 'group', exp['visibility']
    assert [s['userId'] for s in exp['data']['signups']] == [exp['ownerId']], exp['data']['signups']
    card = p.locator(f'.mj-exp:has-text("{title}")')
    assert 'Tobin' in card.inner_text() and 'Publié par' in card.inner_text()
    shot(p, 'liens_exp_published_390')
    # brouillon : « Brouillon », pas « Publié par »
    draft = f'Brouillon {UNIQ}'
    p.click('[data-a="exp-new"]'); settle(p, 400)
    p.fill('dialog.sheet[open] #f-title', draft)
    p.click('dialog.sheet[open] label:has(input[name="visibility"][value="private"])')
    p.click('dialog.sheet[open] [data-ok]'); settle(p, 900)
    dcard = p.locator(f'.mj-exp:has-text("{draft}")').inner_text()
    assert 'Brouillon' in dcard and 'Publié par' not in dcard, dcard
    clean(p); assert_clean(p, 'julien expéditions')
    ctx.close()
    # le MJ (anglais) la voit et la valide : le champ dit « Confirmed date »
    ctx, p = new_page(b, w=1366, h=900, real=True, lang='en')
    login(p, 'noah'); open_campaign(p, 'expeditions')
    p.wait_for_selector(f'.mj-exp:has-text("{title}")')
    assert p.locator(f'.mj-exp:has-text("{draft}")').count() == 0, 'le brouillon reste privé'
    p.click(f'.mj-exp:has-text("{title}") [data-a="exp-approve"]'); settle(p, 400)
    label = p.inner_text('dialog.sheet[open] label[for="f-date"]')
    assert 'Confirmed date' in label and 'Preferred' not in label, label
    p.fill('dialog.sheet[open] #f-date', '2027-01-15'); p.click('dialog.sheet[open] [data-ok]'); settle(p, 900)
    if p.locator('dialog.sheet[open]').count():
        p.click('dialog.sheet[open] [data-close]'); settle(p, 300)
    shot(p, 'liens_exp_gm_1366')
    left = french_left(p, words=corpus(p)); assert not left, f'expéditions (noah) : {left}'
    clean(p); assert_clean(p, 'noah expéditions')
    ctx.close()


@test('liens · inscription en trois champs, puis accueil en quatre étapes (personnage + visibilité « Au MJ », écran + installation, thème, Claude + précédemment)', real=True)
def t_onboarding(b):
    gm_ctx, gm = new_page(b, real=True, lang='en')
    login(gm, 'noah'); open_campaign(gm)
    c = cid(gm)
    # une session terminée (résumé) et une session prévue : le précédemment montre la terminée
    # (terminée « maintenant » : une soirée finie plus tôt par un autre scénario ne passe pas devant)
    api(gm, 'POST', f'/api/campaigns/{c}/entries', {'type': 'session', 'title': f'Session 1 — Le départ {UNIQ}', 'body': f'Les crabes ont fui la plage. {UNIQ}', 'visibility': 'group', 'data': {'status': 'ended', 'number': 1, 'date': time.strftime('%Y-%m-%d', time.gmtime()), 'endedAt': time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime())}})
    api(gm, 'POST', f'/api/campaigns/{c}/entries', {'type': 'session', 'title': f'Session 9 — Plus tard {UNIQ}', 'visibility': 'group', 'data': {'status': 'planned', 'number': 9}})
    inv = api(gm, 'POST', f'/api/campaigns/{c}/invites', {'role': 'player', 'note': 'Lucie'})['body']
    gm_ctx.close()
    ctx, p = new_page(b, real=True, hash='#/invite/' + inv['url'].split('#/invite/')[1])
    p.wait_for_selector('form[data-form="register"]')
    fields = p.eval_on_selector_all('form[data-form="register"] input:not([type="hidden"]), form[data-form="register"] select, form[data-form="register"] textarea', 'els => els.length')
    buttons = p.eval_on_selector_all('form[data-form="register"] button', 'els => els.filter((e) => e.type === "submit").length')
    assert fields == 3 and buttons == 1, (fields, buttons)
    assert p.locator('.tcard').count() == 0, 'pas de choix de thème à l’inscription'
    shot(p, 'liens_invite_390', full_page=True)
    no_overflow(p, 'inscription')
    p.fill('#f-displayName', 'Lucie'); p.fill('#f-username', f'lucie{UNIQ}'); p.fill('#f-password', 'une phrase assez longue')
    p.click('form[data-form="register"] button[type="submit"]')
    p.wait_for_selector('.view-accueil', timeout=10000); settle(p, 600)
    assert p.locator('.ou-steps-bar li').count() == 4
    assert p.locator('.view-accueil input[name="lang"]').count() == 0, 'la langue n’est plus redemandée'
    # 1. personnage + visibilité par défaut (Au MJ proposé)
    p.fill('#ou-wc-name', 'Pip'); p.select_option('#ou-wc-class', 'bard')
    p.click('form[data-form="ou-wel-char"] button[type="submit"]'); settle(p, 1200)
    p.wait_for_selector('.view-accueil .pill.ok')
    assert p.locator('input[name="defaultVisibility"]').count() == 3
    p.click('label:has(input[name="defaultVisibility"][value="gm"])'); settle(p, 400)
    assert p.evaluate('window.__GDG.prefs.userPrefs().defaultVisibility') == 'gm'
    shot(p, 'liens_wel_1_390', full_page=True)
    # 2. écran + ajouter à l'écran d'accueil
    p.click('[data-a="ou-wel-next"]'); settle(p, 500)
    p.click('label.ou-tpl:has(input[value="papier"])'); settle(p, 600)
    btn = p.locator('[data-a="liens-install"], [data-a="liens-install-how"]')
    assert btn.count() == 1 and 'écran d’accueil' in btn.inner_text()
    if p.locator('[data-a="liens-install-how"]').count():
        p.click('[data-a="liens-install-how"]'); settle(p, 300)
        assert 'Partager' in p.inner_text('#liens-inst-how') and 'Installer' in p.inner_text('#liens-inst-how')
    shot(p, 'liens_wel_2_390', full_page=True)
    # 3. thème (cartes : la partie décorative est masquée aux lecteurs d'écran)
    p.click('[data-a="ou-wel-next"]'); settle(p, 500)
    assert p.locator('.tcard .tc-btns[aria-hidden="true"]').count() == p.locator('.tcard').count() > 0
    p.click('label.tcard:has(input[value="feerique"])'); settle(p, 500)
    assert 'theme-feerique' in p.evaluate('document.documentElement.className')
    # 4. Claude (facultatif) + précédemment : la dernière session TERMINÉE, avec son résumé
    p.click('[data-a="ou-wel-next"]'); settle(p, 900)
    assert p.inner_text('.view-accueil code').strip().endswith('/mcp')
    brief = p.inner_text('.liens-brief')
    assert 'Le départ' in brief and 'Les crabes ont fui' in brief and 'Plus tard' not in brief, brief
    shot(p, 'liens_wel_4_390', full_page=True)
    no_overflow(p, 'accueil')
    p.click('[data-a="ou-wel-finish"]')
    p.wait_for_selector('.view-dashboard', timeout=8000); settle(p, 600)
    clean(p); assert_clean(p, 'lucie')
    ctx.close()


GUEST_HIDDEN = ['moi', 'carnet', 'sac', 'collections', 'objectifs', 'boite', 'claude']


@test('liens · invité : « Précédemment… » en lecture seule, aucun bouton d’écriture, vues inutiles absentes, icônes distinctes', real=True)
def t_guest(b):
    ctx, p = new_page(b, real=True)
    login(p, 'visiteur'); open_campaign(p)
    c = cid(p)
    p.wait_for_selector('.liens-guest', timeout=8000)
    assert 'Lecture seule' in p.inner_text('#view') and 'Précédemment' in p.inner_text('#view')
    assert p.locator('#view [data-form], #view [data-esp-form], #view [data-a="dash-blank"], #view [data-a="tpl-apply"]').count() == 0
    shot(p, 'liens_guest_home_390', full_page=True)
    no_overflow(p, 'invité accueil')
    # navigation : espaces, onglets de l'espace et plan de la campagne du menu (2.0)
    hrefs = nav_hrefs(p)
    views = {h.split('/')[3] if len(h.split('/')) > 3 else 'dashboard' for h in hrefs if h and h.startswith('#/c/')}
    bad = [v for v in GUEST_HIDDEN if v in views]
    assert not bad, f'vues inutiles dans la navigation de l’invité : {bad}'
    # « Base commune » et « Règles » n'ont pas la même icône (3.0, UX2 : l'espace Compagnie mène à son hub, plus à
    # « Base commune » : on compare l'icône de l'espace, quelle que soit son adresse)
    icons = p.evaluate("""() => { const f = (v) => document.querySelector(`#tabs a[href$="/${v}"] svg`)?.innerHTML || ''; return [f('wiki') || f('compagnie'), f('regles')]; }""")
    assert icons[0] and icons[1] and icons[0] != icons[1], icons
    # carnet par lien direct : rien à écrire (plus de « Écrire une note »)
    go(p, f'#/c/{c}/carnet'); settle(p, 900)
    assert p.locator('#view [data-a="c-focus"], #view [data-form], #view [data-a="c-mic"]').count() == 0
    for v in ['expeditions', 'activite', 'wiki']:
        go(p, f'#/c/{c}/{v}'); settle(p, 900)
        assert p.locator('#view [data-a="exp-new"], #view [data-a="wk-new"], #view [data-form]').count() == 0, v
    # PC : le rail non plus
    p.set_viewport_size({'width': 1366, 'height': 900})
    go(p, f'#/c/{c}/dashboard'); settle(p, 900)
    rail = p.eval_on_selector_all('#rail a', 'els => els.map((e) => e.getAttribute("href") || "")')
    bad = [v for v in GUEST_HIDDEN if any(h.endswith('/' + v) for h in rail)]
    assert not bad, f'rail de l’invité : {bad}'
    shot(p, 'liens_guest_home_1366', full_page=True)
    clean(p); assert_clean(p, 'visiteur PC')
    ctx.close()


@test('liens · Quoi de neuf (fr) : actions répétées regroupées (×N), types traduits ; doublon de PNJ → témoignage ; attitudes traduites', real=True)
def t_activity_dup(b):
    ctx, p = new_page(b, w=1366, h=900, real=True)
    login(p, 'julien'); open_campaign(p, 'carnet')
    c = cid(p)
    note = api(p, 'POST', f'/api/campaigns/{c}/entries', {'type': 'note', 'title': f'Répétée {UNIQ}', 'body': 'a', 'visibility': 'group'})['body']
    v = note['version']
    for i in range(4):
        v = api(p, 'PATCH', f'/api/campaigns/{c}/entries/{note["id"]}', {'body': f'a{i}', 'ifVersion': v})['body']['version']
    go(p, f'#/c/{c}/activite'); settle(p, 1200)
    row = p.locator(f'.wk-act:has-text("Répétée {UNIQ}")')
    assert row.count() >= 1
    texts = [row.nth(i).inner_text() for i in range(row.count())]
    assert any('×4' in t for t in texts), texts
    acts = p.inner_text('#view')
    assert '(pnj)' not in acts and '(npc)' not in acts and 'question au mj)' not in acts, 'types traduits, sigles en majuscules'
    shot(p, 'liens_activite_1366', full_page=True)
    # doublon : « jacob » existe déjà → témoignage sur la fiche existante
    jacob = entry_id(p, c, 'npc', 'Jacob')
    go(p, f'#/c/{c}/wiki'); settle(p, 900)
    p.click('[data-a="wk-new"]'); settle(p, 400)
    p.fill('dialog.sheet[open] #f-title', 'jacob')
    p.fill('dialog.sheet[open] #f-body', f'Il m’a dit avoir triché aux dés. {UNIQ}')
    p.click('dialog.sheet[open] [data-ok]'); settle(p, 900)
    p.wait_for_selector('dialog.sheet[open] [data-pick="testimony"]')
    assert 'existe déjà' in p.inner_text('dialog.sheet[open]')
    shot(p, 'liens_dup_1366')
    p.click('dialog.sheet[open] [data-pick="testimony"]'); confirm_if_asked(p); settle(p, 1200)
    assert p.evaluate("location.hash").endswith(f'/wiki/{jacob}')
    p.wait_for_selector(f'.wk-testi:has-text("triché aux dés. {UNIQ}")', timeout=6000)
    npcs = api(p, 'GET', f'/api/campaigns/{c}/entries?type=npc&limit=200')['body']['items']
    assert sum(1 for e in npcs if e['title'].lower() == 'jacob') == 1, 'pas de deuxième fiche Jacob'
    # attitudes : liste fermée traduite
    go(p, f'#/c/{c}/wiki?type=npc'); settle(p, 1000)
    txt = p.inner_text('#view')
    assert 'Amical' in txt and 'Alliée' not in txt and 'Inconnue' not in txt, txt[:600]
    shot(p, 'liens_wiki_npc_1366', full_page=True)
    clean(p); assert_clean(p, 'julien activité')
    ctx.close()


@test('liens · version anglaise (sarah) : @Nom lié, aperçu de commande, accueil de la base, attitudes, activité, expéditions — aucun mot français', real=True)
def t_english(b):
    ctx, p = new_page(b, real=True, lang='en')
    login(p, 'sarah'); open_campaign(p, 'carnet')
    c = cid(p)
    lionel = entry_id(p, c, 'npc', 'Lionel Windwalker')
    write_note(p, '@Lione')
    p.wait_for_selector('#carnet-sugg .esp-sugg-b >> text=Lionel Windwalker', timeout=6000)
    words = corpus(p)
    left = french_left(p, words=words); assert not left, f'carnet (menu) : {left}'
    p.keyboard.press('Enter'); settle(p, 400)
    p.type('#carnet-in', f'owes us {UNIQ}', delay=10); p.keyboard.press('Enter'); settle(p, 1200)
    assert f'[[entry:{lionel}|Lionel Windwalker]]' in last_note(p, c)['body']
    write_note(p, f'Met [[lionel windwalker]] and @lionel windwalker today {UNIQ}')
    p.keyboard.press('Enter'); settle(p, 1200)
    assert last_note(p, c)['body'].count(f'[[entry:{lionel}|') == 2
    shot(p, 'liens_en_carnet_390', full_page=True)
    words = corpus(p)
    left = french_left(p, words=words); assert not left, f'carnet : {left}'
    for v in ['wiki?type=npc', 'activite', 'expeditions', 'moi', 'dashboard']:
        go(p, f'#/c/{c}/{v}'); settle(p, 1100)
        left = french_left(p, words=words)
        assert not left, f'{v} : {left}'
        no_overflow(p, v)
        shot(p, 'liens_en_' + v.split('?')[0] + '_390', full_page=True)
    # Ctrl+K (PC) : aperçu en anglais
    p.set_viewport_size({'width': 1366, 'height': 900}); settle(p, 300)
    p.keyboard.press('Control+k'); settle(p, 400)
    p.type('dialog.sheet[open] input[name="q"]', '1d20+3 adv', delay=15); settle(p, 300)
    prev = p.inner_text('#esp-cmd-p-global')
    assert 'Advantage' in prev and not FRENCH.search(prev), prev
    p.fill('dialog.sheet[open] input[name="q"]', ''); p.type('dialog.sheet[open] input[name="q"]', '-3', delay=15); settle(p, 300)
    prev = p.inner_text('#esp-cmd-p-global')
    assert 'HP' in prev and not FRENCH.search(prev), prev
    shot(p, 'liens_en_cmd_1366')
    p.keyboard.press('Escape'); settle(p, 300)
    clean(p); assert_clean(p, 'sarah')
    ctx.close()

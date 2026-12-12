# -*- coding: utf-8 -*-
"""Équipe « MJ et organisation » contre le VRAI serveur (run.py --real) : boîte « Au MJ », documents révélés, rencontres
lancées dans le combat partagé, expéditions (Slack intercepté), disponibilités, carte (repère caché puis révélé),
armoiries, écrans réservés au MJ ; noah (MJ) en anglais sans aucun mot français, julien et remy en français ;
téléphone 390 px et PC 1366 px sans débordement ; captures dans plusieurs thèmes."""
import json, os, re, tempfile, datetime
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, contact_sheet, SHOTS, nav_hrefs

ST = {}
MJ_VIEWS = ['ecran-mj', 'boite', 'documents', 'preparation', 'rencontres', 'generateurs', 'expeditions', 'dispos', 'carte', 'pantheon', 'succes', 'armoiries']
PLAYER_VIEWS = ['boite', 'documents', 'expeditions', 'dispos', 'carte', 'pantheon', 'succes', 'armoiries']
SHOT_FILES = []


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.googleapis.com' not in e and 'fonts.gstatic.com' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def png(name, color=(120, 90, 50), size=(640, 420)):
    from PIL import Image, ImageDraw
    path = os.path.join(tempfile.gettempdir(), name)
    im = Image.new('RGB', size, color)
    d = ImageDraw.Draw(im)
    for i in range(0, size[0], 40):
        d.line([(i, 0), (i, size[1])], fill=(color[0] + 40, color[1] + 40, color[2] + 40))
    d.ellipse([size[0] * .35, size[1] * .3, size[0] * .65, size[1] * .7], outline=(240, 230, 200), width=6)
    im.save(path)
    return path


def open_as(b, user, w=1366, h=900, lang='fr', nosw=False):
    # nosw : sans service worker (sinon Playwright ne peut pas intercepter les requêtes, ex. Slack)
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang, query='?e2e=1&nosw=1' if nosw else '')
    login(p, user)
    # à sa première connexion, le MJ arrive sur l'écran du MJ (et non sur « Compose ton tableau de bord »)
    p.wait_for_selector('.view-dashboard, .view-ecran-mj', timeout=10000)
    settle(p, 500)
    cid = p.evaluate("location.hash.split('/')[2]")
    ST['cid'] = cid
    return ctx, p, cid


def view(p, name, extra=''):
    go(p, f"#/c/{ST['cid']}/{name}{extra}")
    p.wait_for_selector(f'.view-{name}', timeout=8000)
    settle(p, 700)


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


TOP = 'dialog.sheet[open]:not(.out)'


def sheet_open(p):
    p.wait_for_selector(TOP, timeout=6000)
    settle(p, 150)
    return TOP


def top(p):
    """La feuille du dessus (une confirmation peut s'empiler sur un formulaire)."""
    sheet_open(p)
    return p.locator(TOP).last


def click_ok(p, sel='[data-ok]'):
    top(p).locator(sel).click()
    settle(p, 400)


PUBLISH_TITLES = ('Share with the group', 'Publier au groupe', 'Publier au groupe ?', 'Publish to the group?')


def maybe_confirm(p):
    """Confirmation de première publication (mémorisée sur l'appareil) : clique si elle est au-dessus."""
    settle(p, 400)
    loc = p.locator(TOP)
    if loc.count() and loc.last.get_attribute('aria-label') in PUBLISH_TITLES:
        loc.last.locator('[data-ok]').click()
        settle(p, 600)


def snap(p, name, full=False):
    SHOT_FILES.append(shot(p, 'mj_' + name, full_page=full))


def set_theme(p, theme):
    # on mémorise le thème d'origine du compte pour le rendre à la fin (serveur partagé avec les autres scénarios)
    u = p.evaluate('window.__GDG.app.me?.username')
    ST.setdefault('theme0', {}).setdefault(u, p.evaluate('window.__GDG.prefs.userPrefs().theme'))
    p.evaluate('(t) => window.__GDG.prefs.setUserPrefs({ theme: t })', theme)
    settle(p, 400)


def done(ctx, p):
    """Rend le thème d'origine du compte, puis ferme le contexte."""
    u = p.evaluate('window.__GDG.app.me?.username')
    t0 = ST.get('theme0', {}).get(u)
    if t0 and p.evaluate('window.__GDG.prefs.userPrefs().theme') != t0:
        p.evaluate('(t) => window.__GDG.prefs.setUserPrefs({ theme: t })', t0)
        settle(p, 900)
    ctx.close()


def french_left(p):
    """Texte de la vue (et des feuilles ouvertes) sans les données des utilisateurs : aucune chaîne française de l'interface.
    Une chaîne française qui existe aussi dans l'anglais (« Vert », « Document »…) n'est pas comptée."""
    return p.evaluate(r"""async () => {
      const { DICTS } = window.__GDG.i18n; const fr = DICTS.fr, en = DICTS.en;
      const cid = location.hash.split('/')[2];
      const j = async (u) => { try { return (await (await fetch(u, { credentials: 'same-origin' })).json()).items || []; } catch (e) { return []; } };
      const data = await j(`/api/campaigns/${cid}/entries?limit=500&full=1&withChildren=1`);
      const chars = await j(`/api/campaigns/${cid}/characters`);
      const roots = [document.getElementById('view'), ...document.querySelectorAll('dialog.sheet[open]')].filter(Boolean);
      let txt = roots.map((r) => r.innerText + ' ' + Array.from(r.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => [e.getAttribute('aria-label'), e.getAttribute('title'), e.getAttribute('placeholder')].filter(Boolean).join(' ')).join(' ')).join(' ');
      const user = [...data.flatMap((e) => [e.title, e.body, e.excerpt, e.ownerName, e.data?.goal, e.data?.place, e.data?.notes, e.data?.answer, ...(e.data?.items || []).map((x) => x.text), ...(e.data?.monsters || []).map((x) => x.name)]), ...chars.flatMap((c) => [c.name, c.ownerName, c.sheet?.arms?.motto])].filter(Boolean).map(String);
      for (const u of user.flatMap((x) => x.split('\n')).map((x) => x.replace(/[#*_>`]/g, '').trim()).filter((x) => x.length > 2).sort((a, b) => b.length - a.length)) txt = txt.split(u).join(' ');
      const flat = (v) => (typeof v === 'object' && v ? Object.values(v).join(' ') : String(v ?? ''));
      const enAll = Object.values(en).map(flat).join('\n');
      const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const word = (x) => new RegExp('(^|[^\\wÀ-ÿ])' + esc(x) + '($|[^\\wÀ-ÿ])');
      const vals = new Set();
      // un texte français du dictionnaire qui est aussi un nom propre des données (thème « Tobin « Lefty » » et
      // personnage « Tobin « Lefty » Sinistrel ») n'est pas du texte d'interface (QA B-21)
      const userAll = user.join('\n');
      for (const [k, v] of Object.entries(fr)) {
        for (const x of (typeof v === 'object' ? Object.values(v) : [v])) {
          if (typeof x !== 'string' || x.includes('{') || x.length < 4 || flat(en[k]).includes(x) || word(x).test(enAll) || userAll.includes(x)) continue;
          vals.add(x);
        }
      }
      return Array.from(vals).filter((x) => word(x).test(txt)).slice(0, 12);
    }""")


def missing(p):
    return p.evaluate('Array.from(window.__GDG.i18n.missing)')


def future(days):
    return (datetime.date.today() + datetime.timedelta(days=days)).isoformat()


# ---------------------------------------------------------------------------------------------------------------
@test('mj : boîte « Au MJ » — julien écrit (invisible pour remy), noah répond, julien voit la réponse et est notifié', real=True)
def t_box(b):
    cj, pj, cid = open_as(b, 'julien', w=390, h=844)
    set_theme(pj, 'grimoire')
    view(pj, 'boite')
    no_overflow(pj, 'boîte julien mobile')
    title = 'Puis-je pister le corbeau de nuit ?'
    pj.click('label:has(input[name="kind"][value="secret"])')
    pj.fill('#mj-q-title', title)
    pj.fill('#mj-q-body', 'Tobin suit les traces dans la boue, sans lanterne.')
    pj.click('form[data-form="box-write"] button[type="submit"]')
    pj.wait_for_selector(f'.mj-q:has-text("{title}")', timeout=8000)
    assert 'En attente' in pj.inner_text(f'.mj-q:has-text("{title}")')
    snap(pj, 'boite_julien_mobile_grimoire', full=True)
    # questions importées de Tobin HQ : brouillons privés, envoyés au MJ d'un geste
    drafts = api(pj, 'GET', f'/api/campaigns/{cid}/entries?type=question&owner=me&visibility=private&full=1')['body']['items']
    if drafts:
        d0 = drafts[0]
        assert pj.locator('.mj-q-draft').count() == len(drafts), 'brouillons signalés'
        pj.click(f'#q-{d0["id"]} [data-a="box-senddraft"]'); settle(pj, 1000)
        assert api(pj, 'GET', f'/api/campaigns/{cid}/entries/{d0["id"]}')['body']['visibility'] == 'gm'
        assert pj.locator(f'#q-{d0["id"]}.mj-q-pending').count() == 1

    # remy ne voit rien (ni dans l'API, ni à l'écran)
    cr, pr, _ = open_as(b, 'remy', w=390, h=844)
    r = api(pr, 'GET', f'/api/campaigns/{cid}/entries?type=question&limit=200&full=1')
    assert r['status'] == 200 and not [e for e in r['body']['items'] if e['title'] == title], 'remy ne voit pas la question'
    view(pr, 'boite')
    assert title not in pr.inner_text('#view')
    no_overflow(pr, 'boîte remy')
    clean(pr); assert_clean(pr, 'remy boîte'); cr.close()

    # noah (anglais) répond en privé
    cn, pn, _ = open_as(b, 'noah', lang='en')
    assert pn.evaluate('document.documentElement.lang') == 'en'
    set_theme(pn, 'antre-mj')
    view(pn, 'boite')
    card = f'.mj-q:has-text("{title}")'
    pn.wait_for_selector(card)
    assert pn.locator(f'{card}.mj-unread').count() == 1, 'non lue pour le MJ'
    assert 'Secret passive' in pn.inner_text(card)
    left = french_left(pn); assert not left, f'boîte MJ : {left}'
    snap(pn, 'boite_noah_desktop_antre')
    pn.click(f'{card} [data-a="box-answer"]')
    s = sheet_open(pn)
    pn.wait_for_selector(f'{s} #mj-ans')
    left = french_left(pn); assert not left, f'feuille de réponse : {left}'
    answer = 'Yes: make a Wisdom (Survival) check with Disadvantage without light.'
    pn.fill('#mj-ans', answer)
    pn.click(f'{s} [data-private]')
    settle(pn, 800)
    assert pn.locator(f'{card}.mj-unread').count() == 0, 'lue après réponse'
    # réponse publiée : page publique liée (la question reste privée), le joueur est prévenu
    seedq = '.mj-q:has-text("Inspiration héroïque : relance")'
    pn.click(f'{seedq} [data-a="box-answer"]')
    s = sheet_open(pn)
    pn.wait_for_selector(f'{s} #mj-ans')
    pn.fill('#mj-ans', 'Heroic Inspiration: reroll any one die, and you must use the new roll.')
    pn.click(f'{s} [data-publish]'); settle(pn, 400)
    top(pn).locator('#f-title').fill('Heroic Inspiration (table ruling)')
    click_ok(pn)
    maybe_confirm(pn); settle(pn, 800)

    # julien voit la réponse en temps réel et reçoit la notification
    pj.wait_for_selector(f'{card} .mj-answer:has-text("Wisdom (Survival)")', timeout=10000)
    pj.wait_for_selector('.mj-notice', timeout=8000)
    n = api(pj, 'GET', f'/api/notifications?campaign={cid}')
    assert any(x['kind'] == 'gm_answer' for x in n['body']['items']), n
    assert 'Répondu' in pj.inner_text(card)
    pub = [e for e in api(pj, 'GET', f'/api/campaigns/{cid}/entries?type=note&visibility=group&full=1')['body']['items'] if e['title'] == 'Heroic Inspiration (table ruling)']
    assert pub and pub[0]['data'].get('tags') == ['gm-answer'] and 'reroll' in pub[0]['body'], 'réponse publiée lisible par tous'
    snap(pj, 'boite_julien_answer_mobile')
    pj.click(f'{card} [data-a="box-resolve"]'); settle(pj, 1000)
    q = [e for e in api(pj, 'GET', f'/api/campaigns/{cid}/entries?type=question&owner=me&full=1')['body']['items'] if e['title'] == title][0]
    assert q['data']['resolved'] is True and 'Wisdom' in q['data']['answer'], q['data']
    pj.click('.mj-notice [data-a="box-seen"]'); settle(pj, 800)
    assert pj.locator('.mj-notice').count() == 0
    clean(pj); assert_clean(pj, 'julien boîte'); done(cj, pj)
    clean(pn); assert_clean(pn, 'noah boîte'); done(cn, pn)


@test('mj : documents — noah prépare puis révèle, remy le voit en temps réel (visionneuse, zoom)', real=True)
def t_docs(b):
    cn, pn, cid = open_as(b, 'noah', lang='en')
    view(pn, 'documents')
    pn.click('.view-h [data-a="doc-new"]')
    s = sheet_open(pn)
    title = 'Map of the smugglers’ cove'
    pn.fill('#doc-title', title)
    pn.click(f'{s} label:has(input[name="kind"][value="map"])')
    pn.fill('#doc-body', 'Inked on sailcloth; the X is under the third rock.')
    pn.set_input_files('#doc-file', png('mj-doc.png'))
    pn.fill('#doc-at', future(0))
    left = french_left(pn); assert not left, f'feuille document : {left}'
    top(pn).locator('[data-ok]').click()
    pn.wait_for_selector(f'section[data-key="ready"] .mj-doc:has-text("{title}")', timeout=10000)
    assert 'Due' in pn.inner_text(f'.mj-doc:has-text("{title}")')
    doc = [e for e in api(pn, 'GET', f'/api/campaigns/{cid}/entries?type=handout&owner=me&full=1')['body']['items'] if e['title'] == title][0]
    asset = doc['data']['assetId']
    assert doc['visibility'] == 'gm' and asset

    cr, pr, _ = open_as(b, 'remy', w=390, h=844)
    set_theme(pr, 'feerique')
    view(pr, 'documents')
    assert title not in pr.inner_text('#view'), 'secret avant la révélation'
    assert api(pr, 'GET', f'/api/campaigns/{cid}/assets/{asset}')['status'] == 404, 'fichier inaccessible avant la révélation'
    pr.errors[:] = [e for e in pr.errors if 'status of 404' not in e]  # attendu : la sonde ci-dessus
    snap(pr, 'documents_remy_before_mobile')

    pn.click(f'.mj-doc:has-text("{title}") [data-a="doc-reveal"]')
    click_ok(pn)
    pn.wait_for_selector(f'section[data-key="gal"] .mj-doc:has-text("{title}")', timeout=8000)

    pr.wait_for_selector(f'.mj-doc:has-text("{title}")', timeout=10000)
    assert 'Révélé par Noah' in pr.inner_text(f'.mj-doc:has-text("{title}")')
    no_overflow(pr, 'documents remy')
    n = api(pr, 'GET', f'/api/notifications?campaign={cid}')
    assert any(x['kind'] == 'revealed' and x['payload'].get('title') == title for x in n['body']['items']), 'remy est prévenu'
    pr.click(f'.mj-doc:has-text("{title}") .mj-doc-open')
    sheet_open(pr)
    pr.wait_for_selector('.mj-viewer .mj-pz img')
    pr.click('.mj-viewer [data-op="in"]'); pr.click('.mj-viewer [data-op="in"]'); settle(pr, 300)
    scale = pr.evaluate("getComputedStyle(document.querySelector('.mj-viewer .mj-pz-layer')).getPropertyValue('--pz-s')")
    assert float(scale) > 1.5, scale
    snap(pr, 'documents_remy_viewer_mobile')
    no_overflow(pr, 'visionneuse')
    pr.keyboard.press('Escape'); settle(pr, 300)
    snap(pr, 'documents_remy_after_mobile_feerique')
    clean(pr); assert_clean(pr, 'remy documents'); done(cr, pr)
    snap(pn, 'documents_noah_desktop')
    clean(pn); assert_clean(pn, 'noah documents'); cn.close()


@test('mj : rencontre préparée lancée dans le combat partagé, initiative sur l’écran du MJ', real=True)
def t_encounter(b):
    cn, pn, cid = open_as(b, 'noah', lang='en')
    view(pn, 'rencontres')
    pn.wait_for_selector('.view-h [data-a="enc-new"]:not([disabled])', timeout=10000)
    pn.click('.view-h [data-a="enc-new"]')
    s = sheet_open(pn)
    pn.fill('#enc-title', 'Crabs at low tide')
    pn.fill('#enc-q', 'giant crab')
    pn.wait_for_selector(f'{s} [data-add="giant-crab"]')
    pn.press('#enc-q', 'Enter')
    pn.wait_for_selector(f'{s} [data-step="1"][data-i="0"]')
    pn.click(f'{s} [data-step="1"][data-i="0"]'); settle(pn, 200)
    tot = pn.inner_text(f'{s} .mj-total')
    assert '50 XP' in tot, tot
    assert 'budget' in tot.lower(), 'aucune difficulté inventée sans table'
    left = french_left(pn); assert not left, f'composeur : {left}'
    snap(pn, 'rencontres_builder_desktop')
    top(pn).locator('[data-ok]').click()
    pn.wait_for_selector('.mj-enc:has-text("Crabs at low tide")', timeout=8000)
    assert '50 XP' in pn.inner_text('.mj-enc:has-text("Crabs at low tide")')
    pn.click('.mj-enc:has-text("Crabs at low tide") [data-a="enc-launch"]')
    s = sheet_open(pn)
    left = french_left(pn); assert not left, f'lancement : {left}'
    pn.click(f'{s} [data-go]')
    settle(pn, 1500)
    cur = api(pn, 'GET', f'/api/campaigns/{cid}/combat')['body']['current']
    assert cur and cur['status'] == 'active', cur
    names = [c['name'] for c in cur['order']]
    assert 'Giant Crab 1' in names and 'Giant Crab 2' in names, names
    enc = [e for e in api(pn, 'GET', f'/api/campaigns/{cid}/entries?type=encounter&owner=me&full=1')['body']['items'] if e['title'] == 'Crabs at low tide'][0]
    assert enc['data']['status'] == 'used'

    # l'écran du MJ montre l'initiative, et le tour suivant marche
    for theme in ['antre-mj', 'grimoire', 'sombre', 'taverne']:
        set_theme(pn, theme)
        view(pn, 'ecran-mj')
        pn.wait_for_selector('.mj-p-init .mj-order li', timeout=8000)
        no_overflow(pn, f'écran du MJ {theme}')
        snap(pn, f'ecran_mj_desktop_{theme}')
    assert pn.locator('.mj-p-init .mj-order li').count() >= 2
    left = french_left(pn); assert not left, f'écran du MJ : {left}'
    before = pn.inner_text('.mj-p-init .mj-turn')
    pn.click('.mj-p-init [data-a="mj-turn"][data-op="next"]'); settle(pn, 1200)
    assert pn.inner_text('.mj-p-init .mj-turn') != before, 'tour suivant'
    # compendium rapide
    pn.fill('#mj-srdq', 'wolf'); settle(pn, 900)
    pn.wait_for_selector('.mj-p-srd [data-a="mj-srd-open"]', timeout=6000)
    pn.click('.mj-p-srd [data-a="mj-srd-open"] >> nth=0')
    s = sheet_open(pn)
    pn.wait_for_selector(f'{s} .mj-attrib')
    assert 'CC-BY-4.0' in pn.inner_text(s) or 'Creative Commons' in pn.inner_text(s)
    left = french_left(pn); assert not left, f'fiche SRD : {left}'
    pn.keyboard.press('Escape'); settle(pn, 300)
    # tablette puis téléphone
    pn.set_viewport_size({'width': 820, 'height': 1180}); settle(pn, 500)
    no_overflow(pn, 'écran du MJ tablette'); snap(pn, 'ecran_mj_tablet_taverne')
    pn.set_viewport_size({'width': 390, 'height': 844}); settle(pn, 500)
    no_overflow(pn, 'écran du MJ téléphone'); snap(pn, 'ecran_mj_mobile_taverne')
    api(pn, 'POST', f"/api/campaigns/{cid}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})
    clean(pn); assert_clean(pn, 'noah rencontre'); done(cn, pn)


@test('mj : expédition proposée par remy, inscription de julien, validation par noah, Slack intercepté', real=True)
def t_expedition(b):
    cr, pr, cid = open_as(b, 'remy', w=390, h=844)
    view(pr, 'expeditions')
    pr.click('.view-h [data-a="exp-new"]')
    s = sheet_open(pr)
    title = 'Les grottes de la falaise'
    pr.fill('#f-title', title)
    pr.fill('#f-goal', 'Retrouver la caravane disparue')
    pr.fill('#f-place', 'Falaise de Beregost')
    pr.fill('#f-date', future(9))
    pr.fill('#f-max', '4')
    pr.click(f'{s} label:has(input[name="visibility"][value="group"])')
    no_overflow(pr, 'formulaire expédition mobile')
    top(pr).locator('[data-ok]').click()
    maybe_confirm(pr)
    card = f'.mj-exp:has-text("{title}")'
    pr.wait_for_selector(card, timeout=8000)
    assert 'Proposée' in pr.inner_text(card)
    # celui qui propose est inscrit d'office avec son personnage
    assert 'Mass Baf' in pr.inner_text(f'{card} .mj-signups') and '1 / 4' in pr.inner_text(card), pr.inner_text(card)
    snap(pr, 'expeditions_remy_mobile')

    cj, pj, _ = open_as(b, 'julien')
    view(pj, 'expeditions')
    pj.wait_for_selector(card)
    pj.click(f'{card} [data-a="exp-on"]'); settle(pj, 500)
    if pj.locator('dialog.sheet[open] #f-characterId').count():   # plusieurs personnages actifs : on choisit Tobin
        tob = pj.evaluate("Array.from(document.querySelectorAll('dialog.sheet[open] #f-characterId option')).find((o) => o.textContent.startsWith('Tobin'))?.value")
        pj.select_option('dialog.sheet[open] #f-characterId', tob)
        click_ok(pj)
    pj.wait_for_selector(f'{card} .mj-signups:has-text("Tobin")', timeout=8000)
    assert '2 / 4' in pj.inner_text(card)
    snap(pj, 'expeditions_julien_desktop')

    cn, pn, _ = open_as(b, 'noah', lang='en', nosw=True)
    slack = []

    def on_slack(route):
        if route.request.method == 'POST':
            slack.append(json.loads(route.request.post_data or '{}'))
            route.fulfill(status=200, body='{"ok":true}', headers={'Content-Type': 'application/json'})
        else:   # Slack « configuré » pour ce scénario (QA MJ-15 : sans webhook, l'appli ne propose aucune annonce)
            route.fulfill(status=200, body='{"configured":true}', headers={'Content-Type': 'application/json'})
    pn.route(re.compile(r'.*/api/campaigns/[^/]+/slack$'), on_slack)
    view(pn, 'expeditions')
    pn.wait_for_selector(card)
    left = french_left(pn); assert not left, f'expéditions (noah) : {left}'
    pn.click(f'{card} [data-a="exp-approve"]')
    s = sheet_open(pn)
    pn.fill('#f-time', '19:30')
    top(pn).locator('[data-ok]').click()
    settle(pn, 1200)
    s = sheet_open(pn)              # « Announce on Slack? » (confirmation)
    top(pn).locator('[data-ok]').click(); settle(pn, 500)
    s = sheet_open(pn)
    pn.wait_for_selector(f'{s} .mj-slack-text')
    text = pn.input_value(f'{s} .mj-slack-text')
    assert title in text and 'Tobin' in text and '19:30' in text, text
    left = french_left(pn); assert not left, f'feuille Slack : {left}'
    snap(pn, 'expedition_slack_confirm_desktop')
    assert slack == [], 'rien n’est envoyé avant la confirmation'
    pn.click(f'{s} [data-send]'); settle(pn, 1000)
    assert len(slack) == 1 and slack[0]['confirm'] is True and title in slack[0]['text'], slack
    pn.wait_for_selector(f'{card}.mj-exp-scheduled', timeout=8000)
    assert pn.locator(f'{card} a[download="grimoire.ics"]').count() == 1
    e = [x for x in api(pn, 'GET', f'/api/campaigns/{cid}/entries?type=expedition&full=1')['body']['items'] if x['title'] == title][0]
    assert e['data']['status'] == 'scheduled' and e['data']['gmApproved'] is True and e['data']['time'] == '19:30'
    assert len(e['data']['signups']) == 2
    ics = pn.evaluate(f"fetch('/api/campaigns/{cid}/export?format=ics&scope=readable').then((r) => r.text())")
    assert 'BEGIN:VEVENT' in ics and 'grottes' in ics, ics[:400]
    snap(pn, 'expeditions_noah_desktop')
    # julien voit la date confirmée
    pj.wait_for_selector(f'{card}.mj-exp-scheduled', timeout=8000)
    for p in (pr, pj, pn):
        clean(p); assert_clean(p, 'expédition')
    cr.close(); cj.close(); cn.close()


@test('mj : disponibilités — créneaux, réponses en un geste, choix → session planifiée', real=True)
def t_dispos(b):
    cn, pn, cid = open_as(b, 'noah', lang='en')
    view(pn, 'dispos')
    pn.click('.view-h [data-a="dispo-new"]')
    s = sheet_open(pn)
    pn.fill('#dp-title', 'Session 3 — The cove')
    pn.click(f'{s} label:has(input[name="vis"][value="group"])')
    left = french_left(pn); assert not left, f'créneaux : {left}'
    top(pn).locator('[data-ok]').click()
    maybe_confirm(pn)
    poll = '.mj-poll:has-text("Session 3")'
    pn.wait_for_selector(poll, timeout=8000)

    cj, pj, _ = open_as(b, 'julien', w=390, h=844)
    view(pj, 'dispos')
    pj.click(f'{poll} [data-a="dispo-ans"][data-i="0"][data-v="yes"]'); settle(pj, 900)
    pj.click(f'{poll} [data-a="dispo-ans"][data-i="1"][data-v="maybe"]'); settle(pj, 900)
    assert pj.locator(f'{poll} [data-i="0"][data-v="yes"][aria-pressed="true"]').count() == 1
    no_overflow(pj, 'disponibilités julien mobile')
    snap(pj, 'dispos_julien_mobile')
    cr, pr, _ = open_as(b, 'remy', w=390, h=844)
    view(pr, 'dispos')
    pr.click(f'{poll} [data-a="dispo-ans"][data-i="0"][data-v="yes"]'); settle(pr, 900)
    pr.click(f'{poll} [data-a="dispo-ans"][data-i="2"][data-v="no"]'); settle(pr, 900)
    e = [x for x in api(pr, 'GET', f'/api/campaigns/{cid}/entries?type=calendar&full=1')['body']['items'] if x['title'].startswith('Session 3')][0]
    assert len(e['data']['answers']) == 2, e['data']['answers']

    pn.wait_for_selector(f'{poll} .mj-slot.best[data-key="s-0"]', timeout=8000)
    pn.click(f'{poll} details.mj-recap summary'); settle(pn, 300)
    assert pn.locator(f'{poll} .mj-table tbody tr').count() >= 3
    snap(pn, 'dispos_noah_desktop', full=True)
    pn.click(f'{poll} [data-a="dispo-choose"][data-i="0"]')
    click_ok(pn)
    settle(pn, 1000)
    # pas de webhook Slack dans ce serveur de test : aucune proposition d'annonce (QA MJ-15)
    assert pn.locator(TOP).count() == 0, 'sans Slack configuré, « Announce on Slack? » ne doit pas s’ouvrir'
    ses = [x for x in api(pn, 'GET', f'/api/campaigns/{cid}/entries?type=session&full=1')['body']['items'] if x['title'].startswith('Session 3')]
    assert ses and ses[0]['data']['status'] == 'planned' and ses[0]['data']['date'] == e['data']['slots'][0]['date'], ses
    pn.wait_for_selector('.mj-poll .mj-slot.chosen', timeout=8000)
    assert pn.locator('[data-a="dispo-slack"]').count() == 0, 'bouton Slack sans webhook (QA MJ-15)'
    for p in (pn, pj, pr):
        clean(p); assert_clean(p, 'disponibilités')
    cn.close(); cj.close(); cr.close()


@test('mj : carte — repère caché du MJ invisible pour remy, puis révélé en temps réel ; zoom', real=True)
def t_map(b):
    cn, pn, cid = open_as(b, 'noah', lang='en')
    view(pn, 'carte')
    pn.click('.view-h [data-a="map-new"]')
    s = sheet_open(pn)
    pn.fill('#map-title', 'Sword Coast (south)')
    pn.set_input_files('#map-file', png('mj-map.png', (60, 110, 140), (900, 600)))
    pn.click(f'{s} label:has(input[name="vis"][value="group"])')
    top(pn).locator('[data-ok]').click()
    maybe_confirm(pn)
    pn.wait_for_selector('.mj-pz-map img.mj-map-img', timeout=10000)
    settle(pn, 600)
    # repère caché (par défaut pour le MJ)
    pn.click('[data-a="map-mode"][data-m="pin"]'); settle(pn, 300)
    box = pn.locator('.mj-pz-map').bounding_box()
    pn.mouse.click(box['x'] + box['width'] * .4, box['y'] + box['height'] * .5); settle(pn, 500)
    s = sheet_open(pn)
    pn.fill('#f-title', 'Hidden smugglers cave')
    assert pn.locator(f'{s} input[name="vis"][value="gm"]').is_checked(), 'caché par défaut pour le MJ'
    left = french_left(pn); assert not left, f'repère : {left}'
    top(pn).locator('[data-ok]').click(); settle(pn, 1000)
    pn.wait_for_selector('.mj-pin.hid', timeout=8000)
    pin = [x for x in api(pn, 'GET', f'/api/campaigns/{cid}/entries?type=pin&withChildren=1&owner=me&full=1')['body']['items'] if x['title'] == 'Hidden smugglers cave'][0]
    assert pin['visibility'] == 'gm' and pin['data']['revealed'] is False and 0.3 < pin['data']['x'] < 0.5, pin
    # un chemin visible
    pn.click('[data-a="map-mode"][data-m="path"]'); settle(pn, 300)
    for fx, fy in ((.2, .7), (.3, .6), (.45, .55)):
        pn.mouse.click(box['x'] + box['width'] * fx, box['y'] + box['height'] * fy); settle(pn, 250)
    pn.click('[data-a="map-path-done"]')
    s = sheet_open(pn)
    pn.fill('#f-title', 'Road we took')
    pn.click(f'{s} label:has(input[name="vis"][value="group"])')
    top(pn).locator('[data-ok]').click(); settle(pn, 1000)
    pn.wait_for_selector('polyline.mj-path:not(.hid)', timeout=8000)
    left = french_left(pn); assert not left, f'carte : {left}'
    snap(pn, 'carte_noah_desktop')

    cr, pr, _ = open_as(b, 'remy', w=390, h=844)
    set_theme(pr, 'forge')
    view(pr, 'carte')
    pr.wait_for_selector('.mj-pz-map', timeout=8000)
    assert 'Hidden smugglers cave' not in pr.inner_text('#view'), 'caché aux joueurs'
    assert 'Road we took' in pr.inner_text('.mj-map-side')
    pins = api(pr, 'GET', f"/api/campaigns/{cid}/entries?type=pin&parent={pin['parentId']}&full=1")['body']['items']
    assert not [x for x in pins if x['title'] == 'Hidden smugglers cave']
    no_overflow(pr, 'carte remy mobile')
    pr.click('[data-a="mj-pz"][data-op="in"]'); settle(pr, 200)
    assert float(pr.evaluate("getComputedStyle(document.querySelector('.mj-pz-map .mj-pz-layer')).getPropertyValue('--pz-s')")) > 1.2

    # révélation par le MJ
    pn.click('.mj-pin-list [data-a="map-focus"]:has-text("Hidden smugglers cave")'); settle(pn, 500)
    pn.click('[data-a="map-reveal"]')
    click_ok(pn); settle(pn, 800)
    pr.wait_for_selector('.mj-map-side :text("Hidden smugglers cave")', timeout=10000)
    assert pr.locator('.mj-pin:not(.hid)').count() >= 2
    snap(pr, 'carte_remy_mobile_forge')
    pr.set_viewport_size({'width': 1366, 'height': 900}); settle(pr, 500)
    no_overflow(pr, 'carte remy PC'); snap(pr, 'carte_remy_desktop_forge')
    for p in (pn, pr):
        clean(p); assert_clean(p, 'carte')
    cn.close(); done(cr, pr)


@test('mj : armoiries enregistrées (personnage de julien sur sa fiche, guilde par noah), export SVG', real=True)
def t_arms(b):
    cj, pj, cid = open_as(b, 'julien', w=390, h=844)
    view(pj, 'armoiries')
    pj.click('[data-a="arms-pick"]:has-text("Tobin")'); settle(pj, 300)
    pj.wait_for_selector('form[data-form="arms-save"]')
    pj.select_option('#arms-div', 'quarterly'); settle(pj, 300)
    pj.click('label.mj-swatch:has(input[name="t1"][value="gules"])'); settle(pj, 200)
    pj.select_option('#arms-ch', 'key'); settle(pj, 300)
    pj.fill('#arms-motto', 'Toujours debout'); settle(pj, 400)
    assert 'Toujours debout' in pj.inner_html('.mj-arms-preview')
    no_overflow(pj, 'armoiries mobile')
    snap(pj, 'armoiries_julien_mobile')
    pj.click('form[data-form="arms-save"] button[type="submit"]'); settle(pj, 1200)
    tobin = [c for c in api(pj, 'GET', f'/api/campaigns/{cid}/characters?owner=me')['body']['items'] if c['name'].startswith('Tobin')][0]
    arms = tobin['sheet'].get('arms')
    assert arms and arms['division'] == 'quarterly' and arms['charge'] == 'key' and arms['t1'] == 'gules' and arms['motto'] == 'Toujours debout', arms
    hist = api(pj, 'GET', f"/api/campaigns/{cid}/characters/{tobin['id']}/history")['body']['items']
    assert any('rmoiries' in (h['q'] or '') for h in hist), 'ligne d’historique'
    with pj.expect_download() as dl:
        pj.click('[data-a="arms-svg"]')
    assert dl.value.suggested_filename.endswith('.svg')
    clean(pj); assert_clean(pj, 'armoiries julien'); cj.close()

    cn, pn, _ = open_as(b, 'noah', lang='en')
    view(pn, 'armoiries')
    pn.click('[data-a="arms-pick"][data-id="guild"]'); settle(pn, 400)
    pn.select_option('#arms-ch', 'tankard'); settle(pn, 300)
    left = french_left(pn); assert not left, f'armoiries (noah) : {left}'
    pn.click('form[data-form="arms-save"] button[type="submit"]'); settle(pn, 1200)
    camp = api(pn, 'GET', f'/api/campaigns/{cid}')['body']
    assert camp['settings']['arms']['charge'] == 'tankard', camp['settings']
    snap(pn, 'armoiries_noah_desktop')
    clean(pn); assert_clean(pn, 'armoiries noah'); cn.close()


@test('mj : un joueur ne voit ni l’écran du MJ ni la préparation', real=True)
def t_player_hidden(b):
    for w in (1366, 390):
        cj, pj, cid = open_as(b, 'julien', w=w, h=900)
        hrefs = nav_hrefs(pj)  # 2.0 : espaces, onglets et plan de la campagne du menu de l'en-tête
        for v in ('ecran-mj', 'preparation', 'rencontres', 'generateurs'):
            assert not [h for h in hrefs if h and h.endswith('/' + v)], f'onglet {v} visible pour un joueur ({w})'
        for v in ('ecran-mj', 'preparation', 'rencontres', 'generateurs'):
            view(pj, v)
            assert pj.locator('[data-key="gm-only"]').count() == 1, v
            assert pj.locator('.mj-screen, .mj-prep, .mj-encs').count() == 0
        snap(pj, f'gm_only_julien_{w}')
        clean(pj); assert_clean(pj, 'joueur'); cj.close()


@test('mj : noah en anglais natif sur tous les écrans, PC et téléphone sans débordement ; julien en français', real=True)
def t_english_layout(b):
    cn, pn, cid = open_as(b, 'noah', lang='en')
    set_theme(pn, 'antre-mj')
    for v in MJ_VIEWS:
        view(pn, v)
        if v == 'generateurs':
            pn.click('[data-a="gen-roll"]'); settle(pn, 300)
            assert pn.locator('.mj-gen-r').count() == 5
            pn.click('.mj-gen-r [data-a="gen-save"] >> nth=0'); settle(pn, 800)
            assert pn.locator('.mj-gen-r .pill.ok').count() == 1
        if v == 'preparation':
            pn.fill('#pr-ck-new', 'Print the cove map'); pn.press('#pr-ck-new', 'Enter'); settle(pn, 1000)
            pn.wait_for_selector('.mj-check :text("Print the cove map")', timeout=6000)
            # note de préparation liée à une fiche du wiki (enfant privé de la fiche)
            pn.click('.view-h [data-a="prep-new"]')
            s = sheet_open(pn)
            pn.fill('#pn-title', 'Lionel knows about the metal')
            pn.fill('#pn-link', 'Lionel Windwalker')
            pn.fill('#pn-body', 'He sold the platinum ingots to B. **Reveal at session 4.**')
            top(pn).locator('[data-ok]').click(); settle(pn, 1000)
            pn.wait_for_selector('.mj-note:has-text("Lionel knows")', timeout=6000)
            assert pn.locator('.mj-note:has-text("Lionel knows") a:has-text("Lionel Windwalker")').count() == 1
            note = [e for e in api(pn, 'GET', f'/api/campaigns/{cid}/entries?type=note&owner=me&tag=prep&withChildren=1&full=1')['body']['items'] if e['title'].startswith('Lionel knows')][0]
            assert note['visibility'] == 'private' and note['parentId'], note
            ST['prepNote'] = note
        left = french_left(pn); assert not left, f'{v} (noah, PC) : {left}'
        no_overflow(pn, f'{v} noah PC')
        assert pn.locator('.view .banner.bad').count() == 0, f'erreur de chargement sur {v}'
        snap(pn, f'en_{v}_desktop_antre')
    assert not missing(pn), missing(pn)
    pn.set_viewport_size({'width': 390, 'height': 844}); settle(pn, 400)
    set_theme(pn, 'sombre')
    for v in MJ_VIEWS:
        view(pn, v)
        no_overflow(pn, f'{v} noah téléphone')
        left = french_left(pn); assert not left, f'{v} (noah, téléphone) : {left}'
        if v in ('ecran-mj', 'rencontres', 'preparation', 'generateurs'):
            snap(pn, f'en_{v}_mobile_sombre')
    # modules du tableau de bord (MJ)
    pn.set_viewport_size({'width': 1366, 'height': 900}); settle(pn, 300)
    set_theme(pn, 'grimoire')
    dash0 = api(pn, 'GET', f'/api/campaigns/{cid}/prefs')['body'].get('dashboard')
    pn.evaluate('''(cid) => window.__GDG.prefs.setCampaignPrefs(cid, { dashboard: { v: 1, active: 'pmj', pages: [{ id: 'pmj', name: 'GM', widgets:
      ['prep', 'boite', 'documents', 'expeditions', 'dispos', 'carte', 'succes', 'pantheon'].map((t, i) => ({ id: 'w' + i, type: t, size: t === 'carte' ? 'l' : 'm' })) }] } })''', cid)
    view(pn, 'dashboard')
    settle(pn, 1500)
    assert pn.locator('.wd-err').count() == 0, pn.inner_text('#view')[:500]
    snap(pn, 'widgets_noah_desktop_grimoire', full=True)
    assert pn.locator('.wd[data-w-type="prep"] .mj-check').count() == 1, pn.inner_text('.wd[data-w-type="prep"]') if pn.locator('.wd[data-w-type="prep"]').count() else pn.inner_text('#view')[:800]
    left = french_left(pn); assert not left, f'modules (noah) : {left}'
    snap(pn, 'widgets_noah_desktop_grimoire', full=True)
    pn.evaluate('([cid, d]) => window.__GDG.prefs.setCampaignPrefs(cid, { dashboard: d })', [cid, dash0]); settle(pn, 1200)
    clean(pn); assert_clean(pn, 'noah anglais'); done(cn, pn)

    cj, pj, cid = open_as(b, 'julien', w=390, h=844)
    n = ST.get('prepNote')
    if n:  # la note du MJ, enfant d'une fiche commune, reste invisible pour les joueurs
        kids = api(pj, 'GET', f"/api/campaigns/{cid}/entries/{n['parentId']}")['body'].get('children', [])
        assert not [k for k in kids if k['id'] == n['id']], 'note de préparation invisible'
        assert api(pj, 'GET', f"/api/campaigns/{cid}/entries/{n['id']}")['status'] == 404
        pj.errors[:] = [e for e in pj.errors if 'status of 404' not in e]
    set_theme(pj, 'clair')
    for v in PLAYER_VIEWS:
        view(pj, v)
        no_overflow(pj, f'{v} julien téléphone')
        assert pj.locator('.view .banner.bad').count() == 0, f'erreur de chargement sur {v}'
        snap(pj, f'fr_{v}_mobile_clair')
    dashj = api(pj, 'GET', f'/api/campaigns/{cid}/prefs')['body'].get('dashboard')
    pj.evaluate('''(cid) => window.__GDG.prefs.setCampaignPrefs(cid, { dashboard: { v: 1, active: 'pj', pages: [{ id: 'pj', name: 'Moi', widgets:
      ['boite', 'expeditions', 'dispos', 'documents', 'carte', 'succes'].map((t, i) => ({ id: 'w' + i, type: t, size: 'm' })) }] } })''', cid)
    view(pj, 'dashboard')
    settle(pj, 1500)
    assert pj.locator('.wd-err').count() == 0
    no_overflow(pj, 'modules julien')
    snap(pj, 'widgets_julien_mobile_clair', full=True)
    assert not missing(pj), missing(pj)
    pj.evaluate('([cid, d]) => window.__GDG.prefs.setCampaignPrefs(cid, { dashboard: d })', [cid, dashj]); settle(pj, 1200)
    assert api(pj, 'GET', f'/api/campaigns/{cid}/prefs')['body'].get('dashboard') == dashj, 'disposition de julien rendue'
    clean(pj); assert_clean(pj, 'julien français'); done(cj, pj)
    contact_sheet([f for f in SHOT_FILES if os.path.exists(f)], 'mj_planche', cols=6)

# -*- coding: utf-8 -*-
"""Base commune (équipe « wiki ») contre le VRAI serveur (run.py --real) : index et fiches, création d'une fiche commune,
modification collaborative écrite à plusieurs en direct (3.1 : plus de conflit 409 sur le texte), historique et restauration, témoignage, liens retour, invité sans bouton
d'écriture, note privée jamais visible des autres (liste, recherche, fiche), butin partagé avec dîme et dette soldée,
rumeur confirmée par le MJ, temps réel à deux, versions française et anglaise, téléphone 390 et PC 1366, thèmes."""
import json, re, time
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, set_prefs, contact_sheet

VIEWS = ['wiki', 'quetes', 'chronologie', 'butin', 'recherche', 'rumeurs', 'citations', 'relations', 'activite']
# mots français qui ne doivent jamais apparaître dans l'interface anglaise
FRENCH = re.compile(r"\b(le|la|les|des|une|pour|avec|personnage|réglages|enregistrer|annuler|rechercher|quête|quêtes|butin|rumeur|rumeurs|citation|fiche|fiches|"
                    r"témoignage|témoignages|commentaire|commentaires|historique|modifier|ajouter|publier|privé|groupe|nouvelle|nouveau|dette|dettes|"
                    r"coffre|chronologie|relations? des|tout voir|par [A-Z])\b|[éèêàùçôîœ]", re.I)
UNIQ = str(int(time.time()))[-6:]


def clean(p, extra=()):
    """Erreurs console attendues : polices bloquées par la CSP, 401 au démarrage, et les statuts listés (409 d'un conflit voulu…)."""
    p.errors[:] = [e for e in p.errors if 'fonts.googleapis.com' not in e and 'fonts.gstatic.com' not in e and 'Content Security Policy' not in e
                   and 'status of 401' not in e and not any(f'status of {s}' in e for s in extra)]


def cid(p):
    return p.evaluate("location.hash.split('/')[2]")


def goto(p, view, rest='', ms=900):
    go(p, f"#/c/{cid(p)}/{view}{rest}")
    settle(p, ms)


def api(p, method, path, body=None):
    """Appel direct de l'API depuis la page (cookie de session), pour préparer des données."""
    return p.evaluate("""async ([m, path, body]) => { const r = await fetch(path, { method: m, headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: body ? JSON.stringify(body) : undefined });
      const t = await r.text(); try { return { status: r.status, body: JSON.parse(t) }; } catch (e) { return { status: r.status, body: t }; } }""", [method, path, body])


def confirm_if_asked(p):
    """Première publication au groupe : une confirmation s'ouvre (une seule fois par personne et par appareil)."""
    settle(p, 250)
    if p.locator('dialog.sheet[open] [data-ok]').count():
        p.click('dialog.sheet[open] [data-ok]')
        settle(p, 300)


def view_text(p):
    return p.inner_text('#view')


def no_missing_keys(p):
    miss = p.evaluate("Array.from(window.__GDG.i18n.missing)")
    mine = [k for k in miss if k.startswith('wiki.') or k.startswith('nav.')]
    assert not mine, f'clés de traduction manquantes : {mine}'


@test('wiki · base commune : tous les écrans s’affichent (julien, téléphone puis PC, sans erreur ni débordement)', real=True)
def t_smoke(b):
    for w, h in ((390, 844), (1366, 900)):
        ctx, p = new_page(b, w=w, h=h, real=True)
        login(p, 'julien')
        settle(p, 600)
        for v in VIEWS:
            goto(p, v, ms=1100)
            assert p.locator(f'.view-{v}').count() == 1, f'{v} absent'
            assert p.locator('.view .card .bad').count() == 0 or v == 'recherche', f'{v} : erreur affichée : {view_text(p)[:300]}'
            no_overflow(p, f'{v} {w}px')
            shot(p, f'wiki_{v}_{w}', full_page=True)
        no_missing_keys(p)
        clean(p)
        assert_clean(p, f'julien {w}px')
        ctx.close()


def caret(p, ou, select=False):
    """Curseur de la zone de texte du wiki juste après `ou` (ou sélection de `ou` avec select=True)."""
    p.focus('#wk-body')
    p.evaluate("""([ou, sel]) => { const t = document.getElementById('wk-body'); const i = t.value.indexOf(ou);
      if (i < 0) throw new Error('introuvable : ' + ou); if (sel) t.setSelectionRange(i, i + ou.length); else t.setSelectionRange(i + ou.length, i + ou.length);
      t.dispatchEvent(new Event('select')); }""", [ou, select])


def sheet_ok(p):
    p.locator('dialog.sheet[open]:not(.out) [data-ok]').last.click()
    settle(p, 450)


def corpus(p):
    """Tout le contenu écrit par les joueurs (titres, textes, données, noms) : il peut être en français, l'interface non."""
    return p.evaluate("""async (c) => { const out = new Set();
      const add = (v) => { if (typeof v === 'string') { out.add(v.trim()); for (const l of v.split('\\n')) { const x = l.trim(); if (x.length >= 2) { out.add(x); out.add(x.replace(/[#*_>`\\[\\]()]/g, '').trim()); out.add(x.replace(/^[-•*]\\s+|^\\d+[.)]\\s+|^#+\\s+/, '').replace(/\\*\\*|`/g, '')); } } }
        else if (Array.isArray(v)) v.forEach(add); else if (v && typeof v === 'object') Object.values(v).forEach(add); };
      for (const q of ['entries?limit=500&full=1&withChildren=1', 'entries?limit=500&withChildren=1', 'members', 'characters', 'activity?limit=200']) {
        try { const r = await fetch(`/api/campaigns/${c}/${q}`); const j = await r.json(); add(j.items || j); } catch (e) {} }
      return [...out].filter((x) => x.length >= 2).sort((a, b) => b.length - a.length); }""", cid(p))


def french_leaks(p, words, sel='#view'):
    text = p.inner_text(sel)
    for s in words:
        if s in text:
            text = text.replace(s, ' ∅ ')
    found = []
    for m in FRENCH.finditer(text):
        found.append(text[max(0, m.start() - 30):m.end() + 30].replace('\n', ' '))
    return found


def check_overflow(p, label):
    """no_overflow, avec en cas d'échec les textes qui dépassent (nœuds de texte, que no_overflow ne liste pas)."""
    try:
        no_overflow(p, label)
    except AssertionError as e:
        texts = p.evaluate("""() => { const out = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
          while ((n = w.nextNode())) { const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(); if (b.right > innerWidth + 1 && !n.parentElement.closest('.sr')) out.push(n.textContent.slice(0, 60) + ' → ' + Math.round(b.right) + ' ' + n.parentElement.className); }
          return out.slice(0, 8); }""")
        raise AssertionError(f'{e} ; textes : {texts}')


def entry_id(p):
    return p.evaluate("location.hash.split('/')[4]")


@test('wiki · fiche commune : création, témoignage, note privée, liens retour, écriture à plusieurs sans conflit, historique et restauration, temps réel', real=True)
def t_collab(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien'); settle(p, 600)
    goto(p, 'wiki')
    title = f'Maître Corbin {UNIQ}'
    original = 'Ligne 1 : corbeaux dressés\nLigne 2 : vit à Nashkel\nLigne 3 : doit de l’argent à la guilde'
    p.click('[data-a="wk-new"]')
    p.wait_for_selector('dialog.sheet[open] #f-title')
    # 2.0 (QA B-12) : la visibilité par défaut du compte (« Privé » si rien n'est réglé) est présélectionnée ; on publie au groupe
    assert p.locator('dialog.sheet[open] input[name="visibility"][value="private"]').is_checked(), 'visibilité par défaut du compte proposée'
    p.click('dialog.sheet[open] label:has(input[name="visibility"][value="group"])')
    p.fill('#f-title', title)
    p.fill('#f-summary', 'Dresseur de corbeaux')
    p.fill('#f-body', original)
    p.fill('#f-tags', 'corbeaux, Nashkel')
    sheet_ok(p)
    # première publication au groupe : confirmation (2.0 : une seule fois par compte pour toute l'appli, core/publish.js ;
    # elle a pu être donnée dans un scénario précédent du même compte)
    settle(p, 300)
    if p.locator('dialog.sheet[open]:not(.out) [data-ok]').count() == 1:
        sheet_ok(p)
    p.wait_for_function("location.hash.includes('/wiki/')", timeout=8000)
    settle(p, 900)
    eid = entry_id(p)
    assert title in p.inner_text('.wk-head h1')
    assert 'Groupe' in p.inner_text('.wk-pills') and 'Page commune' in p.inner_text('.wk-pills')
    # témoignage public signé
    p.fill('#wk-testi-t', f'J’ai vu Corbin nourrir trois corbeaux {UNIQ}')
    p.click('form[data-form="wk-testi-add"] button[type="submit"]'); settle(p, 1200)
    assert 'nourrir trois corbeaux' in p.inner_text('.wk-testi') and 'Julien' in p.inner_text('.wk-testi')
    # note privée rattachée
    secret = f'Secret de Julien {UNIQ} : Corbin est un espion'
    p.fill('.wk-privbox form[data-esp-form="pn-add"] input[name="body"]', secret)
    p.click('.wk-privbox form[data-esp-form="pn-add"] button[type="submit"]'); settle(p, 1200)
    assert secret in p.inner_text('.wk-privbox')
    # lien retour : une autre fiche cite celle-ci
    other = api(p, 'POST', f'/api/campaigns/{cid(p)}/entries', {'type': 'place', 'title': f'Volière de Nashkel {UNIQ}', 'body': f'Tenue par [[entry:{eid}|Corbin]].', 'visibility': 'group'})
    assert other['status'] == 201, other
    p.wait_for_selector(f'.wk-backlinks >> text=Volière de Nashkel {UNIQ}', timeout=6000)
    no_overflow(p, 'fiche 390')
    shot(p, 'wiki_page_julien_390', full_page=True)

    # Rémy, sur PC, ouvre la même fiche
    ctx2, p2 = new_page(b, w=1366, h=900, real=True)
    login(p2, 'remy'); settle(p2, 600)
    go(p2, f'#/c/{cid(p)}/wiki/{eid}'); settle(p2, 1200)
    assert title in p2.inner_text('.wk-head h1')
    assert 'nourrir trois corbeaux' in p2.inner_text('.wk-testi')
    assert secret not in view_text(p2), 'la note privée de Julien ne doit jamais apparaître chez Rémy'
    assert 'Secret de Julien' not in p2.content()

    # Julien commence à écrire… (3.1, BK8 : l'édition à plusieurs en direct remplace « modifiée entre-temps » et le
    # conflit 409 du corps : ce que Rémy écrit arrive dans la zone de Julien, rien ne s'écrase)
    p.click('[data-a="wk-edit"]'); settle(p, 400)
    p.wait_for_selector('#wk-body')
    p.wait_for_function("document.querySelector('#cw-bar .cw-etat')", timeout=8000)
    # … Rémy complète la ligne 1 et enregistre avant lui
    p2.click('[data-a="wk-edit"]'); settle(p2, 400)
    p2.wait_for_function("document.querySelector('#cw-bar .cw-etat')", timeout=8000)
    caret(p2, 'corbeaux dressés')
    p2.keyboard.type(' (et une pie, selon Rémy)')
    p2.click('form[data-form="wk-save"] button[type="submit"]'); settle(p2, 1200)
    assert p2.locator('form[data-form="wk-save"]').count() == 0, 'Rémy a enregistré'
    assert 'une pie, selon Rémy' in p2.inner_text('.wk-body')
    # Julien voit le texte de Rémy arriver dans sa zone, sans avertissement ni conflit ; il complète la ligne 3
    p.wait_for_function("document.getElementById('wk-body').value.includes('une pie, selon Rémy')", timeout=8000)
    assert p.locator('.wk-edit [data-key="moved"]').count() == 0, 'plus d’avertissement « modifiée entre-temps »'
    caret(p, 'doit de l’argent', select=True)
    p.keyboard.type('doit 50 po')
    caret(p, 'à la guilde')
    p.keyboard.type(' (Julien)')
    p.click('form[data-form="wk-save"] button[type="submit"]')
    p.wait_for_selector('form[data-form="wk-save"]', state='detached', timeout=8000)
    assert p.locator('dialog.wk-conflict[open]').count() == 0, 'aucun conflit à résoudre'
    shot(p, 'wiki_collab_390')
    settle(p, 600)
    body = p.inner_text('.wk-body')
    assert 'une pie, selon Rémy' in body and '50 po à la guilde (Julien)' in body, body
    srv = api(p, 'GET', f'/api/campaigns/{cid(p)}/entries/{eid}')['body']
    assert 'selon Rémy' in srv['body'] and '(Julien)' in srv['body']
    # Rémy reçoit le texte de Julien en temps réel
    p2.wait_for_function("document.querySelector('.wk-body') && document.querySelector('.wk-body').innerText.includes('(Julien)')", timeout=8000)

    # historique : deux modifications, différence, restauration de la version d'origine
    p.click('[data-a="wk-history"]')
    p.wait_for_selector('dialog.wk-histsheet[open] .wk-hitem')
    items = p.locator('dialog.wk-histsheet[open] .wk-hitem')
    assert items.count() >= 2, items.count()
    assert 'Rémy' in p.inner_text('dialog.wk-histsheet[open] .wk-hlist') and 'Julien' in p.inner_text('dialog.wk-histsheet[open] .wk-hlist')
    assert p.locator('dialog.wk-histsheet[open] .wk-d-add').count() >= 1
    items.last.click(); settle(p, 300)
    shot(p, 'wiki_history_390')
    p.click('dialog.wk-histsheet[open] [data-restore]')
    sheet_ok(p)
    settle(p, 1200)
    srv = api(p, 'GET', f'/api/campaigns/{cid(p)}/entries/{eid}')['body']
    assert srv['body'] == original, srv['body']
    p2.wait_for_function("!document.querySelector('.wk-body').innerText.includes('selon Rémy')", timeout=8000)
    shot(p2, 'wiki_page_remy_1366', full_page=True)
    no_overflow(p2, 'fiche 1366')
    clean(p); assert_clean(p, 'julien')
    clean(p2); assert_clean(p2, 'remy')
    ctx2.close(); ctx.close()


@test('wiki · confidentialité : la note privée de Julien n’apparaît jamais chez Rémy (liste, recherche, fiche, activité)', real=True)
def t_privacy(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien'); settle(p, 500)
    c = cid(p)
    word = f'Zorglub{UNIQ}'
    npc = api(p, 'POST', f'/api/campaigns/{c}/entries', {'type': 'npc', 'title': f'Gardien {word} public', 'body': 'Garde le pont.', 'visibility': 'group'})['body']
    go(p, f'#/c/{c}/wiki/{npc["id"]}'); settle(p, 1000)
    p.fill('.wk-privbox form[data-esp-form="pn-add"] input[name="body"]', f'{word} cache un secret privé')
    p.click('.wk-privbox form[data-esp-form="pn-add"] button[type="submit"]'); settle(p, 1000)
    assert 'secret privé' in p.inner_text('.wk-privbox')
    note = api(p, 'POST', f'/api/campaigns/{c}/entries', {'type': 'note', 'title': f'Carnet {word} privé', 'body': f'{word} : à ne dire à personne', 'visibility': 'private'})['body']
    # Julien, lui, retrouve ses notes dans la recherche
    goto(p, 'recherche')
    p.fill('#wk-sq', word); settle(p, 1200)
    assert 'Carnet' in view_text(p) and 'à ne dire à personne' in view_text(p) or 'privé' in view_text(p), view_text(p)[:400]
    ctx2, p2 = new_page(b, w=390, h=844, real=True)
    login(p2, 'remy'); settle(p2, 500)
    goto(p2, 'wiki'); p2.fill('#wk-q', word); settle(p2, 1200)
    t = view_text(p2)
    assert 'secret privé' not in t and 'Carnet' not in t, t[:300]
    goto(p2, 'recherche'); p2.fill('#wk-sq', word); settle(p2, 1300)
    t = view_text(p2)
    assert f'Gardien {word} public' in t, 'la fiche publique est trouvée'
    assert 'secret privé' not in t and 'Carnet' not in t and 'ne dire à personne' not in t, t[:400]
    go(p2, f'#/c/{c}/wiki/{npc["id"]}'); settle(p2, 1000)
    assert 'secret privé' not in view_text(p2)
    go(p2, f'#/c/{c}/wiki/{note["id"]}'); settle(p2, 1000)
    assert p2.locator('.wk-gone').count() == 1 and 'ne dire à personne' not in view_text(p2)
    goto(p2, 'activite', ms=1200)
    p2.wait_for_selector('#view [data-view="activite"] [data-key="since"]', timeout=10000)  # écran à la demande dessiné (poids-3)
    assert f'Carnet {word}' not in view_text(p2)
    clean(p2, ('404',)); assert_clean(p2, 'remy')
    clean(p); assert_clean(p, 'julien')
    ctx2.close(); ctx.close()


WRITE_SELECTORS = ['[data-a="wk-new"]', '[data-a="wk-edit"]', '#view [data-form]', '#view [data-esp-form]', '[data-a="esp-pn-del"]', '[data-a="esp-vis"]', '[data-a="wk-q-new"]', '[data-a="wk-q-status"]', '[data-a="wk-q-join"]',
                   '[data-a="wk-loot-new"]', '[data-a="wk-loot-settle"]', '[data-a="wk-loot-edit"]', '[data-a="wk-stash-new"]', '[data-a="wk-stash-qty"]', '[data-a="wk-debt-settle"]',
                   'button.wk-vis', '[data-a="wk-vote"]', '[data-a="wk-r-status"]', '[data-a="wk-trash"]', '[data-a="wk-hide"]', '[data-a="wk-link-add"]',
                   '[data-a="wk-rel-set"]', '[data-a="wk-rel-new"]', '[data-a="wk-rep-set"]', '[data-a="wk-portrait"]', '[data-a="wk-child-del"]', '[data-a="wk-comment-del"]']


@test('wiki · invité (visiteur) : lecture seule, aucun bouton d’écriture sur aucun écran', real=True)
def t_guest(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'visiteur'); settle(p, 600)
    c = cid(p)
    lionel = p.evaluate("""async (c) => (await (await fetch(`/api/campaigns/${c}/entries?type=npc&visibility=group&q=Lionel`)).json()).items[0].id""", c)
    pages = [f'wiki/{lionel}'] + VIEWS
    for v in pages:
        go(p, f'#/c/{c}/{v}'); settle(p, 1100)
        if v == 'butin':
            for tab in ('stash', 'debts', 'magic', 'loot'):
                p.click(f'label:has(input[name="wktab"][value="{tab}"])'); settle(p, 500)
                bad = [s for s in WRITE_SELECTORS if p.locator('#view ' + s if not s.startswith('#view') else s).count()]
                assert not bad, f'invité, butin/{tab} : {bad}'
        bad = [s for s in WRITE_SELECTORS if p.locator('#view ' + s if not s.startswith('#view') else s).count()]
        assert not bad, f'invité, {v} : boutons d’écriture visibles {bad}'
    go(p, f'#/c/{c}/wiki/{lionel}'); settle(p, 900)
    shot(p, 'wiki_guest_page_390', full_page=True)
    clean(p); assert_clean(p, 'visiteur')
    ctx.close()


@test('wiki · butin : partage HAAG avec dîme de 10 %, réglé ; dette notée puis remboursée', real=True)
def t_loot(b):
    ctx, p = new_page(b, w=1366, h=900, real=True)
    login(p, 'julien'); settle(p, 500)
    c = cid(p)
    mem = {m['username']: m['id'] for m in api(p, 'GET', f'/api/campaigns/{c}/members')['body']['items']}
    goto(p, 'butin')
    p.click('[data-a="wk-loot-new"]')
    p.wait_for_selector('dialog.wk-lootsheet[open] #wl-title')
    title = f'Coffre du basilic {UNIQ}'
    p.fill('#wl-title', title)
    p.fill('dialog.wk-lootsheet[open] [name="c-gp"]', '100')
    p.click('dialog.wk-lootsheet[open] [data-wk="add-item"]'); settle(p, 200)
    p.fill('dialog.wk-lootsheet[open] [data-row="0"] [name="it-name"]', 'Gemme bleue')
    p.fill('dialog.wk-lootsheet[open] [data-row="0"] [name="it-qty"]', '2')
    p.fill('dialog.wk-lootsheet[open] [data-row="0"] [name="it-value"]', '50')
    p.check('dialog.wk-lootsheet[open] [data-row="0"] [name="it-magic"]')
    for u, on in mem.items():
        box = p.locator(f'dialog.wk-lootsheet[open] input[name="part"][value="{on}"]')
        if box.count():
            box.set_checked(u in ('julien', 'remy'))
    settle(p, 300)
    has200 = "(document.querySelector('dialog.wk-lootsheet[open] .wk-lootprev')?.innerText || '').includes('200 po')"
    for _ in range(2):
        try:
            p.wait_for_function(has200, timeout=6000)
            break
        except Exception:
            # sous charge, la ligne d'objet peut être redessinée pendant la saisie : on ressaisit (même valeur)
            p.fill('dialog.wk-lootsheet[open] [data-row="0"] [name="it-qty"]', '2')
            p.fill('dialog.wk-lootsheet[open] [data-row="0"] [name="it-value"]', '50')
            settle(p, 300)
    prev = p.inner_text('dialog.wk-lootsheet[open] .wk-lootprev')
    assert '200 po' in prev and '20 po' in prev and '90 po' in prev, prev
    shot(p, 'wiki_loot_form_1366')
    sheet_ok(p)
    confirm_if_asked(p)
    settle(p, 1000)
    card = p.locator(f'.wk-loot:has-text("{title}")')
    assert card.count() == 1
    assert card.locator('.wk-tithe').inner_text().strip() == '20 po', card.locator('.wk-tithe').inner_text()
    assert card.locator('.wk-share').inner_text().strip() == '90 po', card.locator('.wk-share').inner_text()
    assert 'HAAG' in card.inner_text()
    card.locator('[data-a="wk-loot-settle"]').click(); settle(p, 1200)
    assert 'Réglé' in card.inner_text()
    lid = p.evaluate(f"""async (c) => (await (await fetch(`/api/campaigns/${{c}}/entries?type=loot&limit=50&full=1`)).json()).items.find((x) => x.title === {json.dumps(title)})""", c)
    assert lid['data']['settled'] is True and lid['data']['split']['titheCp'] == 2000 and lid['data']['split']['shareCp'] == 9000, lid['data']
    # objets magiques
    p.click('label:has(input[name="wktab"][value="magic"])'); settle(p, 500)
    assert 'Gemme bleue' in view_text(p)
    # dette : Rémy doit 5 po à Julien, puis rembourse
    p.click('label:has(input[name="wktab"][value="debts"])'); settle(p, 600)
    f = 'form[data-form="wk-debt-add"]'
    p.select_option(f'{f} select[name="from"]', mem['remy'])
    p.select_option(f'{f} select[name="to"]', mem['julien'])
    p.fill(f'{f} input[name="amount"]', '5')
    p.fill(f'{f} input[name="reason"]', f'Potion {UNIQ}')
    p.click(f'{f} button[type="submit"]'); confirm_if_asked(p); settle(p, 1200)
    assert 'Rémy doit 5 po à Julien' in p.inner_text('.wk-bal'), p.inner_text('#view')[:600]
    shot(p, 'wiki_debts_1366', full_page=True)
    p.locator(f'.wk-debts li:has-text("Potion {UNIQ}") [data-a="wk-debt-settle"]').click(); settle(p, 1200)
    assert p.locator('.wk-allclear').count() == 1, p.inner_text('#view')[:500]
    assert 'Remboursée' in p.inner_text(f'.wk-debts li:has-text("Potion {UNIQ}")')
    p.set_viewport_size({'width': 390, 'height': 844}); settle(p, 300)
    p.click('label:has(input[name="wktab"][value="loot"])'); settle(p, 500)
    no_overflow(p, 'butin 390')
    shot(p, 'wiki_loot_390', full_page=True)
    clean(p); assert_clean(p, 'julien butin')
    ctx.close()


@test('wiki · rumeurs : Rémy propose, le MJ (Noah, en anglais) confirme ; seul le MJ voit les boutons ; modération et corbeille', real=True)
def t_rumor_gm(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'remy'); settle(p, 500)
    c = cid(p)
    goto(p, 'rumeurs')
    rumor = f'Le chef de caravane cache un œuf {UNIQ}'
    p.fill('#wk-r-t', rumor)
    p.fill('form[data-form="wk-r-add"] input[name="source"]', 'Taverne de Nashkel')
    p.click('form[data-form="wk-r-add"] button[type="submit"]'); confirm_if_asked(p); settle(p, 1200)
    assert rumor in view_text(p)
    assert p.locator('[data-a="wk-r-status"]').count() == 0, 'un joueur ne tranche pas'
    # vote
    p.locator(f'.wk-rumor:has-text("{UNIQ}") [data-a="wk-vote"][data-v="1"]').click(); settle(p, 800)
    assert p.locator(f'.wk-rumor:has-text("{UNIQ}") .wk-votes b').inner_text().strip() == '1'
    junk = api(p, 'POST', f'/api/campaigns/{c}/entries', {'type': 'npc', 'title': f'Fiche à modérer {UNIQ}', 'body': 'hors sujet', 'visibility': 'group'})['body']
    ctx2, p2 = new_page(b, w=1366, h=900, real=True, lang='en')
    login(p2, 'noah'); settle(p2, 600)
    goto(p2, 'rumeurs')
    card = p2.locator(f'.wk-rumor:has-text("{UNIQ}")')
    card.locator('[data-a="wk-r-status"][data-v="confirmed"]').click(); settle(p2, 1200)
    assert 'Confirmed' in card.inner_text(), card.inner_text()
    shot(p2, 'wiki_rumeurs_noah_1366', full_page=True)
    words = corpus(p2)
    leaks = french_leaks(p2, words)
    assert not leaks, f'français dans l’interface anglaise (rumeurs) : {leaks[:5]}'
    # Rémy voit le verdict en temps réel
    p.wait_for_selector(f'.wk-rumor.wk-st-confirmed:has-text("{UNIQ}")', timeout=8000)
    srv = api(p, 'GET', f"/api/campaigns/{c}/entries?type=rumor&limit=100")['body']['items']
    assert [x for x in srv if UNIQ in x['title']][0]['data']['status'] == 'confirmed'
    # modération : Noah masque une fiche de Rémy, qui la retrouve dans sa corbeille
    go(p2, f'#/c/{c}/wiki/{junk["id"]}'); settle(p2, 1000)
    p2.click('[data-a="wk-hide"]'); sheet_ok(p2); settle(p2, 1000)
    assert api(p2, 'GET', f"/api/campaigns/{c}/entries?type=npc&visibility=group&q=modérer")['body']['items'] == []
    go(p, f'#/c/{c}/wiki?trash=1'); settle(p, 1200)
    assert f'Fiche à modérer {UNIQ}' in view_text(p)
    p.locator(f'li:has-text("Fiche à modérer {UNIQ}") [data-a="wk-restore"]').click(); settle(p, 1000)
    # masquée par le MJ, l'auteur la retrouve mais PRIVÉE : il ne la remet pas seul dans la base commune (audit de
    # sécurité du 2 déc., docs/API.md « corbeille ») ; le scénario, plus ancien, attendait encore une page commune
    back = [x for x in api(p, 'GET', f"/api/campaigns/{c}/entries?type=npc&q={UNIQ}")['body']['items'] if f'Fiche à modérer {UNIQ}' in x['title']]
    assert len(back) == 1 and back[0]['visibility'] == 'private', back
    # (seulement cette fiche : d'autres scénarios du fichier publient des PNJ dont le titre porte aussi UNIQ)
    assert [x for x in api(p, 'GET', f"/api/campaigns/{c}/entries?type=npc&visibility=group&q={UNIQ}")['body']['items'] if f'Fiche à modérer {UNIQ}' in x['title']] == []
    clean(p); assert_clean(p, 'remy')
    clean(p2); assert_clean(p2, 'noah')
    ctx2.close(); ctx.close()


@test('wiki · quêtes : création, je participe, changement d’état (sélecteur et glisser-déposer), filtres', real=True)
def t_quests(b):
    ctx, p = new_page(b, w=1366, h=900, real=True)
    login(p, 'julien'); settle(p, 500)
    c = cid(p)
    goto(p, 'quetes')
    p.click('[data-a="wk-q-new"]')
    p.wait_for_selector('dialog.sheet[open] #f-title')
    q = f'Retrouver la pie de Corbin {UNIQ}'
    p.fill('#f-title', q)
    p.fill('#f-reward', '30 po')
    sheet_ok(p); confirm_if_asked(p); settle(p, 1200)
    card = p.locator(f'.wk-qcard:has-text("{UNIQ}")')
    assert card.count() == 1 and card.locator('xpath=ancestor::section[@data-status="open"]').count() == 1
    assert 'Julien' in card.inner_text(), 'je participe coché par défaut'
    # sélecteur d'état
    card.locator('select[data-a="wk-q-status"]').select_option('active'); settle(p, 1200)
    assert p.locator(f'section[data-status="active"] .wk-qcard:has-text("{UNIQ}")').count() == 1
    # glisser-déposer vers « terminées »
    p.locator(f'.wk-qcard:has-text("{UNIQ}")').drag_to(p.locator('section.wk-col[data-status="done"]')); settle(p, 1300)
    assert p.locator(f'section[data-status="done"] .wk-qcard:has-text("{UNIQ}")').count() == 1, 'glisser-déposer'
    items = api(p, 'GET', f'/api/campaigns/{c}/entries?type=quest&limit=100')['body']['items']
    assert [x for x in items if UNIQ in x['title']][0]['data']['status'] == 'done'
    shot(p, 'wiki_quetes_board_1366', full_page=True)
    # annulation (en-tête)
    p.click('#top [data-a="undo"]'); settle(p, 1300)
    assert p.locator(f'section[data-status="active"] .wk-qcard:has-text("{UNIQ}")').count() == 1, 'annulation du dernier changement'
    # filtre « mes quêtes »
    p.click('[data-a="wk-q-mine"]'); settle(p, 400)
    assert p.locator(f'.wk-qcard:has-text("{UNIQ}")').count() == 1
    # téléphone : une colonne à la fois
    p.set_viewport_size({'width': 390, 'height': 844}); settle(p, 400)
    p.click('label:has(input[name="wkcol"][value="active"])'); settle(p, 300)
    assert p.locator(f'.wk-col.on .wk-qcard:has-text("{UNIQ}")').is_visible()
    no_overflow(p, 'quêtes 390')
    clean(p); assert_clean(p, 'julien quêtes')
    ctx.close()


@test('wiki · citations et temps réel : Rémy ajoute une citation en cinq secondes, Julien la voit sans recharger', real=True)
def t_realtime(b):
    ctx, p = new_page(b, w=1366, h=900, real=True)
    login(p, 'julien'); settle(p, 500)
    goto(p, 'citations')
    ctx2, p2 = new_page(b, w=390, h=844, real=True)
    login(p2, 'remy'); settle(p2, 500)
    goto(p2, 'citations')
    quote = f'Je ne vole pas, j’emprunte à gauche ({UNIQ})'
    t0 = time.time()
    p2.fill('#wk-qa-t', quote)
    p2.fill('form[data-form="wk-quote-add"] input[name="author"]', 'Tobin')
    p2.focus('#wk-qa-t'); p2.keyboard.press('Enter')
    confirm_if_asked(p2)
    p2.wait_for_selector(f'.wk-quote:has-text("{UNIQ}")', timeout=5000)
    assert time.time() - t0 < 5, 'ajout en moins de cinq secondes'
    p.wait_for_selector(f'.wk-quote:has-text("{UNIQ}")', timeout=8000)
    p.locator(f'.wk-quote:has-text("{UNIQ}") [data-a="wk-vote"]').click(); settle(p, 900)
    p2.wait_for_function(f"""() => {{ const q = Array.from(document.querySelectorAll('.wk-quote')).find((x) => x.innerText.includes('{UNIQ}')); return q && q.querySelector('.wk-votes b').innerText.trim() === '1'; }}""", timeout=8000)
    shot(p, 'wiki_citations_1366', full_page=True)
    clean(p); assert_clean(p, 'julien'); clean(p2); assert_clean(p2, 'remy')
    ctx2.close(); ctx.close()


@test('wiki · recherche : raccourci « / », flèches et Entrée, surlignage', real=True)
def t_search(b):
    ctx, p = new_page(b, w=1366, h=900, real=True)
    login(p, 'julien'); settle(p, 500)
    goto(p, 'wiki')
    p.click('h1'); p.keyboard.press('/'); settle(p, 900)
    assert '/recherche' in p.evaluate('location.hash'), p.evaluate('location.hash')
    assert p.evaluate("document.activeElement.id") == 'wk-sq'
    p.keyboard.type('Lionel'); settle(p, 1300)
    assert p.locator('.wk-sr mark').count() >= 1
    assert p.locator('.wk-sr.on').count() == 1
    p.keyboard.press('ArrowDown'); settle(p, 200)
    p.keyboard.press('ArrowUp'); settle(p, 200)
    p.keyboard.press('Enter'); settle(p, 1100)
    assert '/wiki/' in p.evaluate('location.hash')
    assert 'Lionel' in p.inner_text('.wk-head h1')
    # route générique #/c/<cid>/e/<id> : même page
    eid = entry_id(p)
    go(p, f'#/c/{cid(p)}/e/{eid}'); settle(p, 900)
    assert p.locator('.view-e .wk-head h1').count() == 1 and 'Lionel' in p.inner_text('.wk-head h1')
    clean(p); assert_clean(p, 'julien recherche')
    ctx.close()


@test('wiki · version anglaise (sarah) : aucun mot français à l’écran, téléphone et PC, sans débordement', real=True)
def t_english(b):
    for w, h in ((390, 844), (1366, 900)):
        ctx, p = new_page(b, w=w, h=h, real=True, lang='en')
        login(p, 'sarah'); settle(p, 600)
        assert p.evaluate('document.documentElement.lang') == 'en'
        c = cid(p)
        words = corpus(p)
        lionel = p.evaluate("""async (c) => (await (await fetch(`/api/campaigns/${c}/entries?type=npc&visibility=group&q=Lionel`)).json()).items[0].id""", c)
        for v in VIEWS + [f'wiki/{lionel}']:
            go(p, f'#/c/{c}/{v}'); settle(p, 1200)
            if v == 'recherche':
                p.fill('#wk-sq', 'Lionel'); settle(p, 1200)
            if v == 'butin':
                for tab in ('loot', 'stash', 'debts', 'magic'):
                    p.click(f'label:has(input[name="wktab"][value="{tab}"])'); settle(p, 500)
                    leaks = french_leaks(p, words)
                    assert not leaks, f'butin/{tab} {w}px : {leaks[:5]}'
            leaks = french_leaks(p, words)
            assert not leaks, f'{v} {w}px : français à l’écran {leaks[:6]}'
            no_overflow(p, f'{v} {w}px (en)')
            shot(p, f'wiki_en_{v.split("/")[0]}_{w}', full_page=True)
        # feuilles : nouvelle fiche, historique, nouveau butin
        go(p, f'#/c/{c}/wiki'); settle(p, 900)
        p.click('[data-a="wk-new"]'); p.wait_for_selector('dialog.sheet[open] #f-title')
        leaks = french_leaks(p, words, 'dialog.sheet[open]')
        assert not leaks, f'nouvelle fiche : {leaks}'
        p.keyboard.press('Escape'); settle(p, 300)
        go(p, f'#/c/{c}/wiki/{lionel}'); settle(p, 1000)
        p.click('[data-a="wk-history"]'); p.wait_for_selector('dialog.wk-histsheet[open]'); settle(p, 600)
        leaks = french_leaks(p, words, 'dialog.wk-histsheet[open]')
        assert not leaks, f'historique : {leaks}'
        p.keyboard.press('Escape'); settle(p, 300)
        go(p, f'#/c/{c}/butin'); settle(p, 900)
        p.click('label:has(input[name="wktab"][value="loot"])'); settle(p, 400)
        p.click('[data-a="wk-loot-new"]'); p.wait_for_selector('dialog.wk-lootsheet[open]'); settle(p, 300)
        leaks = french_leaks(p, words, 'dialog.wk-lootsheet[open]')
        assert not leaks, f'nouveau butin : {leaks}'
        p.keyboard.press('Escape'); settle(p, 300)
        no_missing_keys(p)
        clean(p); assert_clean(p, f'sarah {w}px')
        ctx.close()


@test('wiki · thèmes : base commune, quêtes et butin dans grimoire, atlas, taverne, sombre', real=True)
def t_themes(b):
    files = []
    for th_ in ('grimoire', 'atlas', 'taverne', 'sombre'):
        for w, h in ((390, 844), (1366, 900)):
            ctx, p = new_page(b, w=w, h=h, real=True)
            login(p, 'julien'); settle(p, 500)
            set_prefs(p, theme=th_)
            c = cid(p)
            lionel = p.evaluate("""async (c) => (await (await fetch(`/api/campaigns/${c}/entries?type=npc&visibility=group&q=Lionel`)).json()).items[0].id""", c)
            for v in (f'wiki/{lionel}', 'quetes', 'butin', 'citations', 'relations'):
                go(p, f'#/c/{c}/{v}'); settle(p, 1000)
                no_overflow(p, f'{th_} {v} {w}')
                name = f'wiki_theme_{th_}_{v.split("/")[0]}_{w}'
                shot(p, name, full_page=(w == 390))
                files.append(f'{name}')
            clean(p); assert_clean(p, f'{th_} {w}')
            ctx.close()
    import os
    from lib import SHOTS
    contact_sheet([os.path.join(SHOTS, f + '.png') for f in files if f.endswith('_1366')], 'wiki_themes_1366', cols=5, width=300)


@test('wiki · relations et activité : attitude d’un PNJ notée (liste et matrice), marqueur « depuis ta dernière visite »', real=True)
def t_relations_activity(b):
    ctx, p = new_page(b, w=1366, h=900, real=True)
    login(p, 'julien'); settle(p, 500)
    c = cid(p)
    # première visite enregistrée ; 4.0 (poids-3) : l'écran est à la demande, la visite ne compte qu'une fois l'écran
    # dessiné (son morceau arrivé) : on attend son bandeau plutôt qu'un délai fixe (sous charge, il tardait)
    goto(p, 'activite', ms=300)
    p.wait_for_selector('#view [data-view="activite"] [data-key="since"]', timeout=10000); settle(p, 900)
    goto(p, 'relations')
    p.click('[data-a="wk-rel-all"]'); settle(p, 600)
    cell = p.locator('.wk-matrix [data-a="wk-rel-set"]').first
    label = cell.get_attribute('aria-label')
    cell.click(); p.wait_for_selector('dialog.sheet[open] .wk-attpick')
    p.click('dialog.sheet[open] label:has(input[name="att"][value="2"])')
    p.fill('#wk-rel-note', 'Lui doit une faveur')
    sheet_ok(p); confirm_if_asked(p); settle(p, 1200)
    assert p.locator('.wk-matrix .wk-att-ok').count() >= 1, p.inner_text('#view')[:500]
    assert p.locator('.wk-graph svg line').count() >= 1, 'petit graphe sur PC'
    shot(p, 'wiki_relations_1366', full_page=True)
    p.set_viewport_size({'width': 390, 'height': 844}); settle(p, 400)
    assert p.locator('.wk-relphone .wk-att-ok').count() >= 1 and p.locator('.wk-matrix').is_hidden()
    no_overflow(p, 'relations 390')
    shot(p, 'wiki_relations_390', full_page=True)
    # Rémy publie quelque chose ; à la visite suivante, Julien voit la nouveauté et le marqueur
    ctx2, p2 = new_page(b, w=390, h=844, real=True)
    login(p2, 'remy'); settle(p2, 400)
    api(p2, 'POST', f'/api/campaigns/{c}/entries', {'type': 'place', 'title': f'Gué des corbeaux {UNIQ}', 'visibility': 'group'})
    settle(p, 1500)
    goto(p, 'activite', ms=1300)
    t = view_text(p)
    assert f'Gué des corbeaux {UNIQ}' in t
    assert p.locator('[data-key="since"].ok').count() == 1, t[:400]
    assert p.locator('.wk-since').count() == 1, 'marqueur « déjà vu »'
    shot(p, 'wiki_activite_since_390', full_page=False)
    clean(p); assert_clean(p, 'julien'); clean(p2); assert_clean(p2, 'remy')
    ctx2.close(); ctx.close()


WIDGETS = [('journal', 'l'), ('quetes', 'm'), ('pnj', 'm'), ('chronologie', 'm'), ('butin', 's'), ('activite', 'm'), ('citations', 's'), ('rumeurs', 'm')]


@test('wiki · modules du tableau de bord (journal, quêtes, PNJ, chronologie, butin, activité, citation, rumeurs) en français et en anglais', real=True)
def t_widgets(b):
    for user, lang in (('julien', 'fr'), ('sarah', 'en')):
        for w, h in ((390, 844), (1366, 900)):
            ctx, p = new_page(b, w=w, h=h, real=True, lang=lang)
            login(p, user); settle(p, 600)
            c = cid(p)
            dash = {'v': 1, 'active': 'pw', 'pages': [{'id': 'pw', 'name': 'Wiki', 'widgets': [{'id': f'w{i}', 'type': t_, 'size': s} for i, (t_, s) in enumerate(WIDGETS)]}]}
            p.evaluate('([c, d]) => window.__GDG.prefs.setCampaignPrefs(c, { dashboard: d })', [c, dash])
            go(p, f'#/c/{c}'); settle(p, 1800)
            # 2.0 (chantier F) : julien est présent à la soirée de démonstration ; le tableau de bord reste à un toucher
            if p.locator('[data-a="sv-mode"][data-to="dash"]').count():
                p.click('[data-a="sv-mode"][data-to="dash"]'); settle(p, 800)
            for t_, _ in WIDGETS:
                assert p.locator(f'.wd[data-w-type="{t_}"]:not(.wd-placeholder)').count() == 1, f'module {t_} absent'
            assert p.locator('.wd-err').count() == 0, p.inner_text('#view')[:800]
            assert p.locator('.wd[data-w-type="quetes"] .list li').count() >= 1
            check_overflow(p, f'modules {user} {w}')
            if lang == 'en':
                leaks = french_leaks(p, corpus(p))
                assert not leaks, f'modules en anglais : {leaks[:5]}'
            else:
                p.locator('.wd[data-w-type="citations"] [data-a="wk-wquote-next"]').click() if p.locator('.wd[data-w-type="citations"] [data-a="wk-wquote-next"]').count() else None
            shot(p, f'wiki_widgets_{user}_{w}', full_page=True)
            no_missing_keys(p)
            clean(p); assert_clean(p, f'modules {user} {w}')
            ctx.close()

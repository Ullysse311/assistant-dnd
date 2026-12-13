# -*- coding: utf-8 -*-
"""4.0.2 (chantier revue-ecrans) : revue de tous les écrans, d'abord dans une campagne entre joueurs, contre le VRAI
serveur (run.py --real). Régressions des défauts relevés pendant la soirée de répétition :
1. Campagne entre joueurs (Sarah l'organise, MJ « Bastien » hors Grimoire), Rémy y joue (téléphone 390, sombre) : l'accueil
   ne saute pas au premier affichage (aucune carte : plus de place de carte ouverte puis refermée) ; « Poser un sondage »
   est une ligne de liste, pas un bouton gris du navigateur ; la citation tapée entre guillemets n'en a qu'une paire.
2. Personne ne lit ce qui est « réservé au MJ » : ni nouvelle page, ni ligne du fil, ni note ne le proposent ; « Au MJ »
   quitte la navigation et son adresse dit pourquoi ; l'espace du MJ dit « Réservé au MJ » ; les textes ne parlent plus
   d'un MJ qui tranche, publie ou révèle.
3. Combat au téléphone : « Dégâts » et « Soins » ne se coupent plus au milieu du mot.
4. Plateau : l'auteur de la carte lance le combat depuis la carte (comme depuis l'écran Combat).
5. En-tête au PC (Panthéon, Succès, Armoiries ; page du wiki) : les actions restent sur la première ligne, les vues
   groupées sont entières, le fil d'Ariane se tronque ou s'efface au lieu d'être écrasé.
Aucun débordement, pas d'erreur de console."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, low_contrast

TOP = 'dialog.sheet[open]'
CLS = """window.__shifts = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput)
  window.__shifts.push([e.startTime, Math.round(e.value * 1000) / 1000, (e.sources || []).map((s) => s.node && s.node.nodeType === 1 ? s.node.className : '?').join(' ')]); }).observe({ type: 'layout-shift', buffered: true }); } catch (e) {}"""


def clean(p):
    p.errors[:] = [e for e in p.errors if not re.search(r'status of (401|403|404|409)', e) and 'fonts.g' not in e and 'Content Security Policy' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) {} return { status: r.status, body: j }; }''', [method, path, body])


def gm_words(txt):
    return re.findall(r'\b(MJ|GM)\b', txt)


def campagne_entre_joueurs(b):
    """Sarah (droits donnés par julien) crée « Les Lanternes du Gué » entre joueurs ; Rémy la rejoint ; une session jouée."""
    ca, pa = new_page(b, real=True)
    login(pa, 'julien')
    users = api(pa, 'GET', '/api/admin/users')['body']
    items = users['items'] if isinstance(users, dict) else users
    sarah = next(u['id'] for u in items if u['username'] == 'sarah')
    assert api(pa, 'POST', f'/api/admin/campaign-rights/{sarah}', {'confirm': True, 'maxCampaigns': 2})['status'] == 200
    ca.close()
    cs, ps = new_page(b, w=1366, h=900, real=True, lang='en')
    login(ps, 'sarah')
    c = api(ps, 'POST', '/api/campaigns/entre-joueurs', {'name': 'Les Lanternes du Gué', 'mjHors': 'Bastien'})
    assert c['status'] == 201, c
    cid = c['body']['id']
    inv = api(ps, 'POST', f'/api/campaigns/{cid}/invites', {'role': 'player'})['body']
    s = api(ps, 'POST', f'/api/campaigns/{cid}/sessions', {'title': 'Le gué'})['body']['id']
    assert api(ps, 'POST', f'/api/campaigns/{cid}/sessions/{s}/end', {})['status'] == 200
    q = api(ps, 'POST', f'/api/campaigns/{cid}/entries', {'type': 'quote', 'title': '“Never trust a dry ferryman.”', 'body': '', 'data': {'author': 'Sarah'}, 'visibility': 'group'})
    assert q['status'] == 201, q
    return cs, ps, cid, inv['token']


@test('revue des écrans : campagne entre joueurs (accueil sans saut, sondage, citation, pas de « MJ » à qui personne ne lit, combat au téléphone)', real=True)
def t_revue_joueurs(b):
    cs, ps, cid, token = campagne_entre_joueurs(b)
    # ---- 1. Rémy, téléphone sombre : il rejoint, puis l'accueil au premier affichage (rechargé, rien en cache)
    cr, pr = new_page(b, w=390, h=844, real=True, scheme='dark', touch=True)
    login(pr, 'remy')
    assert api(pr, 'POST', f'/api/invites/{token}/accept', {})['status'] == 201
    # première visite de la campagne depuis l'accueil des campagnes (navigation dans l'appli, rien en cache)
    cr.add_init_script(CLS)
    go(pr, '#/campaigns'); settle(pr, 300)
    pr.reload(); pr.wait_for_selector('body.ready', timeout=15000); settle(pr, 800)
    t0 = pr.evaluate('performance.now()')
    go(pr, f'#/c/{cid}')
    pr.wait_for_selector('[data-key="mo-poll"] button', timeout=10000); settle(pr, 1500)
    # sauts de l'accueil lui-même (le passage de l'accueil des campagnes à la campagne change l'en-tête : pas compté)
    shifts = pr.evaluate(f"window.__shifts.filter((x) => x[0] > {t0} && /couv|card/.test(x[2]))")
    cls = sum(x[1] for x in shifts)
    assert cls < 0.05, f'accueil : saut de mise en page {cls:.3f} {shifts}'
    st = pr.evaluate("""() => { const b = document.querySelector('[data-key="mo-poll"] button'); const cs = getComputedStyle(b);
      return { bg: cs.backgroundColor, border: cs.borderTopWidth, align: cs.textAlign, w: Math.round(b.getBoundingClientRect().width), li: Math.round(b.closest('li').getBoundingClientRect().width) }; }""")
    assert st['bg'] in ('rgba(0, 0, 0, 0)', 'transparent') and st['border'] == '0px' and st['align'] in ('start', 'left'), st
    assert st['w'] >= st['li'] - 2, st
    bad = [x for x in low_contrast(pr, '.sv-molist') if 'mo-poll' in x or 'sondage' in x.lower()]
    assert not bad, bad
    cit = pr.inner_text('.couv-cit p')
    assert cit == '« Never trust a dry ferryman. »', cit
    no_overflow(pr, 'accueil entre joueurs (390)')
    shot(pr, 'revue_accueil_joueurs_390')
    # l'aide au premier passage (index des guides pas encore chargé : appli rouverte sur une autre page) : rien ne
    # descend quand il arrive
    go(pr, f'#/c/{cid}/quetes'); settle(pr, 300)
    pr.reload(); pr.wait_for_selector('body.ready', timeout=15000); settle(pr, 1200)
    t0 = pr.evaluate('performance.now()')
    go(pr, f'#/c/{cid}/aide')
    pr.wait_for_selector('.aide-guides', timeout=10000); settle(pr, 1200)
    shifts = pr.evaluate(f"window.__shifts.filter((x) => x[0] > {t0} && /aide|card/.test(x[2]))")
    cls = sum(x[1] for x in shifts)
    assert cls < 0.05, f'aide : saut de mise en page {cls:.3f} {shifts}'

    # ---- 2. personne ne lit « réservé au MJ »
    go(pr, f'#/c/{cid}/wiki'); settle(pr, 900)
    pr.click('[data-a="wk-new"]'); pr.wait_for_selector(TOP, timeout=6000); settle(pr, 300)
    vis = pr.evaluate(f"() => Array.from(document.querySelectorAll('{TOP} input[name=\"visibility\"]')).map((i) => i.value)")
    assert 'gm' not in vis and 'group' in vis and 'private' in vis, vis
    pr.keyboard.press('Escape'); settle(pr, 300)
    # fil de la session : Privé ou Groupe
    live = api(ps, 'POST', f'/api/campaigns/{cid}/sessions', {'title': 'La rivière'})['body']['id']
    go(pr, f'#/c/{cid}/session'); settle(pr, 1200)
    pr.wait_for_selector('form[data-form="so-feed"] .so-vis', timeout=8000)
    fv = pr.evaluate("() => Array.from(document.querySelectorAll('form[data-form=\"so-feed\"] .so-vis input')).map((i) => i.value)")
    assert fv == ['private', 'group'], fv
    # « Au MJ » : hors de la navigation et du hub ; son adresse dit pourquoi
    go(pr, f'#/c/{cid}/compagnie'); settle(pr, 1200)
    pr.wait_for_selector('.hub-i', timeout=8000)
    assert pr.locator('.hub-i[data-tab="boite"]').count() == 0
    go(pr, f'#/c/{cid}/boite'); settle(pr, 900)
    pr.wait_for_selector('[data-key="rv-boite"]', timeout=8000)
    assert 'Pas de MJ sur le Grimoire' in pr.inner_text('[data-key="rv-boite"]')
    assert pr.locator('form textarea').count() == 0
    # l'espace du MJ ouvert par un joueur
    go(pr, f'#/c/{cid}/mj'); settle(pr, 900)
    pr.wait_for_selector('[data-key="gm-only"]', timeout=8000)
    assert 'Réservé au MJ' in pr.inner_text('#view') and 'n’existe pas' not in pr.inner_text('#view')
    # textes : aucun MJ qui tranche, publie ou révèle
    for v, sel in (('rumeurs', '.view-h p'), ('documents', '#view'), ('corbeille', '.view-h p')):
        go(pr, f'#/c/{cid}/{v}'); settle(pr, 1000)
        pr.wait_for_selector(sel, timeout=8000)
        txt = pr.inner_text(sel)
        assert not gm_words(txt), (v, txt[:300])
    assert api(ps, 'POST', f'/api/campaigns/{cid}/sessions/{live}/end', {})['status'] == 200
    clean(pr); assert_clean(pr, 'Rémy, campagne entre joueurs (390)')

    # ---- 3. combat au téléphone : boutons de PV sans mot coupé
    ch = api(pr, 'POST', f'/api/campaigns/{cid}/characters', {'name': 'Brannoc', 'shareGroup': 'full', 'options': {'class': 'fighter', 'level': 4}})
    assert ch['status'] == 201, ch
    cb = api(pr, 'POST', f'/api/campaigns/{cid}/combats', {'name': 'Loups', 'combatants': [{'kind': 'pc', 'characterId': ch['body']['id'], 'init': 12}, {'kind': 'npc', 'name': 'Loup', 'init': 10}]})
    assert cb['status'] == 201, cb
    pr.reload(); pr.wait_for_selector('body.ready', timeout=15000)
    go(pr, f'#/c/{cid}/combat'); settle(pr, 1200)
    pr.wait_for_selector('.tb-hpbtns .tb-dmg', timeout=8000)
    lines = pr.evaluate("""() => Array.from(document.querySelectorAll('.tb-hpbtns .btn.lg > span')).map((s) => { const lh = parseFloat(getComputedStyle(s).lineHeight) || 18;
      return [s.textContent, Math.round(s.getBoundingClientRect().height / lh)]; })""")
    assert len(lines) == 2 and all(n == 1 for _, n in lines), lines
    hint = pr.inner_text('#view')
    no_overflow(pr, 'combat (390)')
    shot(pr, 'revue_combat_390')
    assert api(pr, 'POST', f"/api/campaigns/{cid}/combats/{cb['body']['id']}/ops", {'action': 'end'})['status'] == 200
    go(pr, f'#/c/{cid}/combat'); settle(pr, 1000)
    pr.wait_for_selector('[data-a="cb-start"]', timeout=8000)
    hint = pr.inner_text('[data-a="cb-start"] + .hint')
    assert not gm_words(hint), hint
    clean(pr); assert_clean(pr, 'Rémy, combat (390)')
    cr.close()
    cs.close()


def new_map(p, cid, title):
    p.click('.view-h [data-a="map-new"]')
    p.wait_for_selector(TOP, timeout=6000); settle(p, 200)
    p.fill('#map-title', title)
    p.click(f'{TOP} label:has(input[name="src"][value="dungeon"])'); settle(p, 400)
    p.wait_for_selector(f'{TOP} [data-ct-prev] svg', timeout=8000)
    p.fill(f'{TOP} #ct-seed', 'e2e-revue'); settle(p, 400)
    box = p.locator(f'{TOP} input[name="fog"]')
    if box.count() and box.is_checked():
        p.click(f'{TOP} label:has(input[name="fog"])')
    p.click(f'{TOP} label:has(input[name="vis"][value="group"])')
    p.locator(TOP).last.locator('[data-ok]').click(); settle(p, 900)
    if p.locator(f'{TOP} [data-ok]').count():
        p.locator(TOP).last.locator('[data-ok]').click()
    settle(p, 1200)
    items = api(p, 'GET', f'/api/campaigns/{cid}/entries?type=map&full=1')['body']['items']
    return [m for m in items if m['title'] == title][0]


@test('revue des écrans : plateau entre joueurs (l’auteur de la carte lance le combat depuis la carte)', real=True)
def t_revue_plateau(b):
    cs, ps, cid, token = campagne_entre_joueurs(b)
    ch = api(ps, 'POST', f'/api/campaigns/{cid}/characters', {'name': 'Mei Lin', 'shareGroup': 'full', 'options': {'class': 'monk', 'level': 4}})
    assert ch['status'] == 201, ch
    go(ps, f'#/c/{cid}/carte'); settle(ps, 1200)
    m = new_map(ps, cid, 'Willow Ford')
    room = max(m['data']['rooms'], key=lambda r: r['w'] * r['h'])
    cell = m['data']['grid']['cell']
    x, y = (room['x'] + 1.5) * cell, (room['y'] + 1.5) * cell
    r = api(ps, 'POST', f"/api/campaigns/{cid}/entries/{m['id']}/board", {'op': 'add', 'tokens': [{'id': 'revuepc0001', 'k': 'pc', 'charId': ch['body']['id'], 'name': 'Mei Lin', 'x': x, 'y': y}, {'id': 'revueloup01', 'k': 'monster', 'name': 'Wolf', 'x': x + cell, 'y': y}]})
    assert r['status'] == 200, r
    go(ps, f"#/c/{cid}/carte/{m['id']}"); settle(ps, 1500)
    ps.wait_for_selector('[data-a="bt-fight"]', timeout=8000)
    ps.click('[data-a="bt-fight"]')
    ps.wait_for_selector(f'{TOP} [data-ok]', timeout=6000); ps.locator(TOP).last.locator('[data-ok]').click(); settle(ps, 1500)
    cur = api(ps, 'GET', f'/api/campaigns/{cid}/combat')['body']['current']
    assert cur and sorted(c['name'] for c in cur['order']) == ['Mei Lin', 'Wolf'], cur
    bd = api(ps, 'GET', f"/api/campaigns/{cid}/entries/{m['id']}/board")['body']['board']
    assert all(t.get('combatantId') for t in bd['tokens']), bd['tokens']
    shot(ps, 'revue_plateau_combat_1366_en')
    api(ps, 'POST', f"/api/campaigns/{cid}/combats/{cur['id']}/ops", {'action': 'end'})
    clean(ps); assert_clean(ps, 'Sarah, plateau (1366)')
    cs.close()


ENTETE = """() => { const top = document.getElementById('top'); const r = top.querySelector(':scope > .top-row > .top-r');
  const fil = top.querySelector('#subnav .crumbs'); const fr = fil && fil.getClientRects().length ? fil.getBoundingClientRect() : null;
  const coupes = Array.from(top.querySelectorAll('#subnav .stab, #subnav .sseg')).filter((e) => e.getClientRects().length && (e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth + 1)).map((e) => e.textContent.trim());
  const tabs = top.querySelector('#subnav .subnav-tabs');
  const maillons = fil && fr && fr.width > 2 ? Array.from(fil.querySelectorAll('li:not(:last-child) :is(a, span[aria-current])')).filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent) : [];
  return { actionsHaut: Math.round(r.getBoundingClientRect().top - top.getBoundingClientRect().top), coupes, tabsDefile: tabs ? tabs.scrollWidth - tabs.clientWidth : 0, fil: fr ? Math.round(fr.width) : 0, maillons }; }"""


@test('revue des écrans : en-tête au PC (vues groupées entières, actions en haut, fil tronqué ou effacé, jamais écrasé)', real=True)
def t_revue_entete(b):
    for w in (1366, 1180, 960):
        c, p = new_page(b, w=w, h=900, real=True, scheme='dark')
        login(p, 'julien')
        if p.evaluate("location.hash.startsWith('#/campaigns')"):
            p.click('a.ccard >> text=Mages de Toulouse'); settle(p, 500)
        p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
        cid = p.evaluate("location.hash.split('/')[2]")
        wiki = api(p, 'GET', f'/api/campaigns/{cid}/entries?type=npc&visibility=group&limit=1')['body']['items'][0]['id']
        for v in ('pantheon', 'succes', 'armoiries', f'wiki/{wiki}', 'wiki', 'quetes'):
            go(p, f'#/c/{cid}/{v}'); settle(p, 1000)
            e = p.evaluate(ENTETE)
            assert e['actionsHaut'] < 24, (w, v, e)
            assert not e['coupes'] and e['tabsDefile'] <= 1, (w, v, e)
            assert e['fil'] <= 2 or e['fil'] >= 100, (w, v, e)  # effacé (1 px, lu par un lecteur d'écran) ou lisible
            assert not e['maillons'], (w, v, e)
            no_overflow(p, f'en-tête {v} ({w})')
            if v == 'pantheon':
                shot(p, f'revue_entete_pantheon_{w}')
        clean(p); assert_clean(p, f'en-tête ({w})')
        c.close()

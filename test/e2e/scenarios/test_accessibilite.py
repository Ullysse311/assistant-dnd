# -*- coding: utf-8 -*-
"""Accessibilité 3.2 (lot 10, UX9 ; chantier accessibilite-premiers-pas ; vrai serveur : run.py --real).
1. Réglages d'apparence (FR, téléphone) : « Grandes cibles (56 px) » et « Couleurs doublées de motifs », coupés par
   défaut ; une fois actifs, toutes les commandes des écrans clés font au moins 56 px, les jauges sont rayées ou
   quadrillées et les dés critiques marqués d'une forme ; gardés par le compte (rechargement).
2. Annonces du combat (FR au téléphone pour le joueur, EN au PC pour le MJ) : une région polie (role="log") dit le
   début du combat, à qui le tour, « C'est ton tour », les PV de mon personnage, un combattant à terre et la fin ;
   jamais un combattant caché ; plus d'alerte assertive pour le tour.
3. Carte au clavier (EN, PC, thème sombre) : jeton choisi au clavier et déplacé aux flèches, règle et gabarit aux
   flèches (Entrée, R), description pour les lecteurs d'écran ; les grandes cibles ne changent pas le dessin de la
   carte (rendu de la carte vivante intact).
Captures (après) : acces-* dans test/e2e/shots."""
import re
from lib import test, new_page, settle, go, shot, no_overflow, set_prefs, PASSWORD

TOP = 'dialog.sheet[open]:not(.out)'


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


def connecter(b, user, w=390, h=844, lang='fr', touch=True, scheme='light'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang, touch=touch, scheme=scheme)
    p.wait_for_selector('form[data-form="login"]')
    p.fill('#f-username', user); p.fill('#f-password', PASSWORD)
    p.click('form[data-form="login"] button[type="submit"]')
    p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=10000)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    settle(p, 500)
    clean(p)
    return ctx, p, p.evaluate("location.hash.split('/')[2]")


# cibles des écrans (même sélection que l'audit QA9 : test/forge/lib/affichage.py), hors dessin de la carte
CIBLES = r"""(min) => {
  const vis = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const roots = ['#top', '#subnav', '#view', '#tabs', '#rail'].map((s) => document.querySelector(s)).filter((e) => e && !e.hidden)
    .concat(Array.from(document.querySelectorAll('dialog.sheet[open]')));
  const out = [];
  for (const r of roots) for (const e of r.querySelectorAll('button, a.btn, [role="button"], select, .chip')) {
    if (!vis(e) || e.closest('.toast, .prose, #rail, .ct-pz') || e.matches('.top-help')) continue;
    const b = e.getBoundingClientRect();
    if (b.width > 0 && (b.width < min - .5 || b.height < min - .5)) out.push(`${Math.round(b.width)}×${Math.round(b.height)} ${e.tagName.toLowerCase()}.${String(e.className).trim().split(/\s+/).slice(0, 2).join('.')} « ${(e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 30)} »`);
  }
  return out;
}"""

# styles des motifs (daltonisme), lus sur des éléments posés dans la page : jauges, dés critiques
MOTIFS = r"""() => {
  const box = document.createElement('div');
  box.id = 'e2e-motifs';
  box.innerHTML = '<div class="bar warn"><i style="width:40%"></i></div><div class="bar bad"><i style="width:10%"></i></div><div class="bar"><i style="width:90%"></i></div>'
    + '<div class="roll crit"><span class="roll-n">20</span></div><div class="roll fumble"><span class="roll-n">1</span></div><b class="so-htotal ok">24</b><b class="so-htotal bad">2</b>';
  document.getElementById('view').appendChild(box);
  const q = (s) => box.querySelector(s);
  const bg = (s) => getComputedStyle(q(s)).backgroundImage;
  const apres = (s) => getComputedStyle(q(s), '::after').content;
  const out = { warn: bg('.bar.warn > i'), bad: bg('.bar.bad > i'), plein: bg('.bar:not(.warn):not(.bad) > i'),
    crit: apres('.roll.crit .roll-n'), fumble: apres('.roll.fumble .roll-n'), hok: apres('.so-htotal.ok'), hbad: apres('.so-htotal.bad'),
    critTrait: getComputedStyle(q('.roll.crit')).outlineStyle, fumbleTrait: getComputedStyle(q('.roll.fumble')).outlineStyle };
  box.remove();
  return out;
}"""


@test('accessibilite : grandes cibles (56 px) et couleurs doublées de motifs, coupées par défaut, gardées par le compte (FR, téléphone)', real=True)
def t_reglages(b):
    ctx, p, cid = connecter(b, 'remy')
    try:
        set_prefs(p, bigTargets=False, colorblind=False)
        go(p, f'#/c/{cid}/settings/apparence')
        p.wait_for_selector('[data-key="a-a11y"]', timeout=10000)
        sec = p.locator('[data-key="a-a11y"]')
        assert 'Accessibilité' in sec.inner_text() and 'Grandes cibles (56 px)' in sec.inner_text() and 'Couleurs doublées de motifs' in sec.inner_text(), sec.inner_text()
        assert not sec.locator('input[data-k="bigTargets"]').is_checked() and not sec.locator('input[data-k="colorblind"]').is_checked(), 'coupés par défaut'
        assert p.evaluate("!document.documentElement.dataset.cibles && !document.documentElement.dataset.daltonien")
        sans = p.evaluate(MOTIFS)
        assert sans['warn'] == 'none' and sans['crit'] in ('none', 'normal'), sans
        # « Grandes cibles » : 56 px partout (réglages, ce soir, dés, fiche, combat, cartes)
        sec.locator('label:has(input[data-k="bigTargets"])').click()
        p.wait_for_function("document.documentElement.dataset.cibles === '56'", timeout=5000)
        settle(p, 300)
        assert p.evaluate(CIBLES, 56) == [], p.evaluate(CIBLES, 56)
        no_overflow(p, 'réglages 56 px')
        shot(p, 'acces-reglages-fr-390')
        for vue in ('', '/des', '/fiche', '/combat', '/carte', '/wiki'):
            go(p, f'#/c/{cid}{vue}')
            settle(p, 900)
            petites = p.evaluate(CIBLES, 56)
            assert petites == [], (vue, petites)
            no_overflow(p, f'56 px {vue or "ce soir"}')
            if vue == '/des':
                shot(p, 'acces-56-des-fr-390')
        # « Couleurs doublées de motifs » : rayures, quadrillage, étoile et croix
        go(p, f'#/c/{cid}/settings/apparence')
        p.wait_for_selector('[data-key="a-a11y"]', timeout=10000)
        p.locator('[data-key="a-a11y"] label:has(input[data-k="colorblind"])').click()
        p.wait_for_function("document.documentElement.dataset.daltonien === '1'", timeout=5000)
        avec = p.evaluate(MOTIFS)
        assert 'repeating-linear-gradient' in avec['warn'] and avec['bad'].count('repeating-linear-gradient') == 2 and avec['plein'] == 'none', avec
        assert '★' in avec['crit'] and '✕' in avec['fumble'] and '★' in avec['hok'] and '✕' in avec['hbad'], avec
        assert avec['critTrait'] == 'solid' and avec['fumbleTrait'] == 'dashed', avec
        # gardés par le compte : relus du serveur après un rechargement
        settle(p, 800)
        prefs = api(p, 'GET', '/api/me')['body']['user']['prefs']
        assert prefs.get('bigTargets') is True and prefs.get('colorblind') is True, prefs
        p.reload()
        p.wait_for_selector('body.ready', timeout=20000)
        p.wait_for_function("document.documentElement.dataset.cibles === '56' && document.documentElement.dataset.daltonien === '1'", timeout=10000)
        # une valeur qui n'est pas un booléen vaut « non » (serveur)
        r = api(p, 'PATCH', '/api/me', {'prefs': {'bigTargets': 'oui', 'colorblind': 1}})
        assert r['status'] == 200 and r['body']['user']['prefs']['bigTargets'] is False and r['body']['user']['prefs']['colorblind'] is False, r
        clean(p)
        assert not p.errors, p.errors
    finally:
        set_prefs(p, bigTargets=False, colorblind=False)
        settle(p, 600)
        ctx.close()


def end_all(p, cid):
    B = f'/api/campaigns/{cid}'
    cur = api(p, 'GET', f'{B}/combat')['body'].get('current')
    if cur:
        api(p, 'POST', f"{B}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})


def region(p):
    return p.evaluate("() => { const r = document.getElementById('sr-combat'); return r ? r.innerText : ''; }")


def attendre(p, motif, timeout=12000):
    p.wait_for_function("(m) => { const r = document.getElementById('sr-combat'); return !!r && new RegExp(m).test(r.textContent); }", arg=motif, timeout=timeout)


@test('accessibilite : annonces du combat dans une région polie — début, à qui le tour, « C’est ton tour », PV, à terre, fin (FR et EN)', real=True)
def t_annonces(b):
    cN, pN, cid = connecter(b, 'noah', w=1366, h=900, lang='en', touch=False)
    cR, pR, _ = connecter(b, 'remy')
    B = f'/api/campaigns/{cid}'
    cb = None
    perso = None
    try:
        end_all(pN, cid)
        settle(pR, 1500)
        go(pR, f'#/c/{cid}/fiche')
        settle(pR, 800)
        r = pR.locator('#sr-combat')
        assert r.count() == 1 and r.get_attribute('role') == 'log' and r.get_attribute('aria-live') == 'polite', 'région polie présente avant toute annonce'
        assert r.get_attribute('aria-label') == 'Annonces du combat'
        perso = next(c for c in api(pR, 'GET', f'{B}/characters')['body']['items'] if c.get('mine') and c.get('status') == 'active')
        # le MJ lance un combat (un gobelin et une ombre cachée) ; rémy y entre avec son personnage
        cb = api(pN, 'POST', f'{B}/combats', {'name': 'Embuscade d’essai', 'combatants': [
            {'kind': 'npc', 'name': 'Gobelin', 'init': 18, 'hp': 7, 'ac': 13},
            {'kind': 'npc', 'name': 'Ombre furtive', 'init': 25, 'hp': 9, 'ac': 12, 'hidden': True}]})
        assert cb['status'] == 201, cb
        cb = cb['body']
        j = api(pR, 'POST', f"{B}/combats/{cb['id']}/ops", {'action': 'join', 'args': {'characterId': perso['id'], 'init': 10}})
        assert j['status'] == 200, j
        attendre(pR, 'Le combat commence : Embuscade d’essai\\.')
        attendre(pN, 'Combat begins: Embuscade d’essai\\.')
        # l'ombre cachée joue d'abord (initiative 25) : son tour n'est pas dit au joueur (il ne la voit pas)
        settle(pR, 600)
        assert 'Au tour de' not in region(pR), region(pR)
        attendre(pN, 'Ombre furtive’s turn\\.')
        # tour suivant : le gobelin, puis rémy : « C'est ton tour, <nom> », poliment (plus d'alerte assertive)
        assert api(pN, 'POST', f"{B}/combats/{cb['id']}/ops", {'action': 'next', 'args': {}})['status'] == 200
        attendre(pR, 'Au tour de Gobelin\\.')
        assert api(pN, 'POST', f"{B}/combats/{cb['id']}/ops", {'action': 'next', 'args': {}})['status'] == 200
        attendre(pR, f"C’est ton tour, {re.escape(perso['name'])}\\.")
        urgent = pR.evaluate("() => (document.getElementById('sr-live-urgent') || {}).textContent || ''")
        assert 'C’est à toi' not in urgent and 'ton tour' not in urgent, urgent
        # PV de son personnage : perdus puis rendus
        A = f"{B}/characters/{perso['id']}/actions"
        assert api(pR, 'POST', A, {'action': 'damage', 'args': {'amount': 2}})['status'] == 200
        attendre(pR, f"{re.escape(perso['name'])} perd 2 PV : \\d+ sur \\d+\\.")
        assert api(pR, 'POST', A, {'action': 'heal', 'args': {'amount': 2}})['status'] == 200
        attendre(pR, f"{re.escape(perso['name'])} récupère 2 PV")
        # le gobelin tombe : « à terre » (ou « a péri ») pour tous ceux qui le voient
        gob = next(c['id'] for c in api(pN, 'GET', f'{B}/combat')['body']['current']['order'] if c['name'] == 'Gobelin')
        assert api(pN, 'POST', f"{B}/combats/{cb['id']}/ops", {'action': 'update', 'args': {'id': gob, 'damage': 7}})['status'] == 200
        attendre(pR, 'Gobelin (est à terre|a péri)\\.')
        # fin du combat
        assert api(pN, 'POST', f"{B}/combats/{cb['id']}/ops", {'action': 'end', 'args': {}})['status'] == 200
        attendre(pR, 'Le combat est terminé\\.')
        attendre(pN, 'Combat is over\\.')
        texte = region(pR) + pR.evaluate("() => document.getElementById('sr-combat').textContent")
        assert 'Ombre' not in texte, 'jamais un combattant caché'
        assert pR.locator('#sr-combat p').count() <= 4, 'la région garde les quatre dernières phrases'
        assert pN.locator('#sr-combat').get_attribute('aria-label') == 'Combat announcements'
        clean(pR); clean(pN)
        assert not pR.errors, pR.errors
        assert not pN.errors, pN.errors
    finally:
        end_all(pN, cid)
        cR.close(); cN.close()


def top(p):
    p.wait_for_selector(TOP, timeout=6000)
    settle(p, 150)
    return p.locator(TOP).last


def nouvelle_carte(p, cid, titre):
    go(p, f'#/c/{cid}/carte')
    p.wait_for_selector('.view-carte', timeout=8000)
    settle(p, 600)
    p.click('.view-h [data-a="map-new"]')
    top(p)
    p.fill('#map-title', titre)
    p.click(f'{TOP} label:has(input[name="src"][value="dungeon"])'); settle(p, 400)
    p.wait_for_selector(f'{TOP} [data-ct-prev] svg', timeout=5000)
    p.fill(f'{TOP} #ct-seed', 'e2e-acces'); settle(p, 400)
    if p.locator(f'{TOP} input[name="fog"]').is_checked():
        p.click(f'{TOP} label:has(input[name="fog"])')
    p.locator(TOP).last.locator('[data-ok]').click()
    settle(p, 1200)
    if p.locator(TOP).count():
        p.locator(TOP).last.locator('[data-ok]').click()
        settle(p, 600)
    items = api(p, 'GET', f'/api/campaigns/{cid}/entries?type=map&full=1')['body']['items']
    return [m for m in items if m['title'] == titre][0]


def plateau(p, cid, mid):
    return api(p, 'GET', f'/api/campaigns/{cid}/entries/{mid}/board')['body']['board']


def lu(p):
    return p.evaluate("() => (document.getElementById('sr-live') || {}).textContent || ''")


@test('accessibilite : carte au clavier — jeton, règle et gabarit aux flèches, rendu de la carte inchangé (EN, PC, thème sombre)', real=True)
def t_carte_clavier(b):
    ctx, p, cid = connecter(b, 'noah', w=1366, h=900, lang='en', touch=False, scheme='dark')
    mid = None
    theme0 = p.evaluate('window.__GDG.prefs.userPrefs().theme')
    try:
        set_prefs(p, theme='forge', bigTargets=False)
        m = nouvelle_carte(p, cid, 'Keyboard crypt')
        mid = m['id']
        cell = m['data']['grid']['cell']
        go(p, f'#/c/{cid}/carte/{mid}')
        p.wait_for_selector('.ct-btools [data-a="bt-tool"][data-t="ruler"]', timeout=8000)
        settle(p, 500)
        # un jeton posé par le MJ (centre de la vue)
        p.click('[data-a="tok-add"]')
        sh = top(p)
        sh.locator('#tok-name').fill('Goblin Warrior')
        sh.locator('button[type="submit"]').click()
        settle(p, 900)
        desc = p.inner_text('#ct-desc')
        assert 'With a keyboard: Tab to a token, Enter to select it, arrows to move it' in desc, desc
        # Tab jusqu'au jeton, Entrée pour le choisir (le jeton posé l'est déjà : Entrée le relâche puis le reprend),
        # flèche droite : une case
        t0 = plateau(p, cid, mid)['tokens'][0]
        p.locator('.ct-tok').first.focus()
        if p.locator('.ct-tok.sel').count():
            p.keyboard.press('Enter'); settle(p, 400)
            assert p.locator('.ct-tokcard').count() == 0
            p.locator('.ct-tok').first.focus()
        p.keyboard.press('Enter'); settle(p, 400)
        p.wait_for_selector('.ct-tokcard', timeout=4000)
        p.locator('.ct-tok').first.focus()
        p.keyboard.press('ArrowRight'); settle(p, 900)
        t1 = plateau(p, cid, mid)['tokens'][0]
        assert t1['x'] == t0['x'] + cell and t1['y'] == t0['y'], (t0, t1)
        # grandes cibles : les outils grandissent, pas le dessin de la carte (jeton, scène)
        tok_avant = p.locator('.ct-tok').first.bounding_box()
        scene_avant = p.locator('.ct-pz').bounding_box()
        couche_avant = p.evaluate("() => document.querySelector('.ct-pz .mj-pz-layer').innerHTML.length")
        set_prefs(p, bigTargets=True)
        p.wait_for_function("document.documentElement.dataset.cibles === '56'", timeout=5000)
        settle(p, 500)
        tok_apres = p.locator('.ct-tok').first.bounding_box()
        scene_apres = p.locator('.ct-pz').bounding_box()
        assert (round(tok_avant['width'], 1), round(tok_avant['height'], 1)) == (round(tok_apres['width'], 1), round(tok_apres['height'], 1)), (tok_avant, tok_apres)
        assert round(scene_avant['width']) == round(scene_apres['width']), (scene_avant, scene_apres)
        assert p.evaluate("() => document.querySelector('.ct-pz .mj-pz-layer').innerHTML.length") == couche_avant, 'dessin de la carte inchangé'
        petites = [x for x in p.evaluate(CIBLES, 56) if 'ct-' in x or 'bt-' in x]
        assert petites == [], petites
        # règle : depuis le jeton choisi, trois flèches à droite = 3 cases (15 ft) ; Entrée repart du bout
        p.click('[data-a="bt-tool"][data-t="ruler"]'); settle(p, 300)
        assert 'With a keyboard: arrows from the selected token' in p.inner_text('.ct-rulerout')
        p.locator('.ct-pz').focus()
        for _ in range(3):
            p.keyboard.press('ArrowRight'); settle(p, 150)
        out = p.inner_text('.ct-rulerout')
        assert '3 squares' in out and '15 ft' in out, out
        assert p.locator('.ct-board-svg .ct-ruler, .ct-board-svg [class*="ruler"]').count() >= 1, 'règle dessinée comme au doigt'
        p.keyboard.press('Enter'); settle(p, 200)
        p.wait_for_function("() => /Measuring from [A-Z]+\\d+\\./.test((document.getElementById('sr-live') || {}).textContent || '')", timeout=3000)
        p.keyboard.press('ArrowDown', ); settle(p, 200)
        assert '1 square' in p.inner_text('.ct-rulerout'), p.inner_text('.ct-rulerout')
        shot(p, 'acces-carte-regle-en-1366-forge')
        # gabarit : cône, flèche pour l'origine, R pour tourner de 15°
        p.click('[data-a="bt-tool"][data-t="tpl"]'); settle(p, 300)
        p.click('label:has(input[name="bt-shape"][value="cone"])'); settle(p, 300)
        assert 'R rotates by 15°' in p.inner_text('.ct-tplbox')
        p.locator('.ct-pz').focus()
        p.keyboard.press('ArrowDown'); settle(p, 300)
        assert p.locator('.ct-board-svg .ct-tpl.draft').count() == 1
        p.keyboard.press('r'); settle(p, 300)
        p.wait_for_function("() => /facing 15°/.test((document.getElementById('sr-live') || {}).textContent || '')", timeout=3000)
        assert 'Cone' in lu(p) or 'cone' in lu(p).lower(), lu(p)
        p.keyboard.press('Shift+ArrowRight'); settle(p, 300)
        assert p.locator('.ct-board-svg .ct-tpl.draft').count() == 1
        shot(p, 'acces-carte-gabarit-en-1366-forge')
        # Échap : outil et brouillon quittés
        p.keyboard.press('Escape'); settle(p, 300)
        assert p.locator('.ct-board-svg .ct-tpl.draft').count() == 0 and p.locator('.ct-tplbox').count() == 0
        no_overflow(p, 'carte au clavier EN 1366')
        clean(p)
        assert not p.errors, p.errors
    finally:
        set_prefs(p, theme=theme0 or 'auto', bigTargets=False)
        if mid:
            api(p, 'DELETE', f'/api/campaigns/{cid}/entries/{mid}')
        settle(p, 500)
        ctx.close()

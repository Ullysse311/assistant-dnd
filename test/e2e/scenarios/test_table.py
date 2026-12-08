# -*- coding: utf-8 -*-
"""Équipe « Table de jeu » (vrai serveur : run.py --real). Deux contextes : julien (téléphone 390 px, français) et noah
(MJ, PC 1366 px, anglais : aucun mot français à l'écran).
1. Une seule vérité pour les PV et les états : julien prend des dégâts (pavé de PV, puis « -5 gobelin » dans la barre de
   commande) et noah voit 23/35 dans le combat ET sur l'écran du MJ sans recharger ; « Empoisonné » posé dans le combat
   apparaît sur la fiche, et inversement ; le MJ ne change pas les états d'un personnage joueur.
2. L'écran Combat suffit pendant mon tour : PV (mesure des touchers pour « prendre 7 dégâts »), états d'un toucher,
   épuisement, inspiration, attaques (toucher puis dégâts, Sneak Attack), rappel des actions bonus (Cunning Action).
3. « Tu es le prochain » un tour avant, puis « C'est à toi » partout (bandeau sous l'en-tête : PV, Voir le combat, Fin de
   mon tour) jusqu'au changement de tour ; touchers depuis le bandeau.
4. Pendant un combat actif, l'onglet « Ce soir » du téléphone devient « Combat » (pastille), puis redevient « Ce soir ».
5. Gestes du MJ (révélation, réponse) : toast avec « Ouvrir » ; une ligne « Butin » du fil ouvre un butin pré-rempli privé.
Captures dans les thèmes tobin, antre-mj, mimique, sombre."""
import json, re, subprocess
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, ROOT, CFG, PASSWORD

CID = {}
COOKIES = {}
_WORDS = []
MEASURES = {}


def clean(p, extra=()):
    p.errors[:] = [e for e in p.errors if 'fonts.googleapis.com' not in e and 'fonts.gstatic.com' not in e and 'Content Security Policy' not in e
                   and 'status of 401' not in e and not any(x in e for x in extra)]


def french_words():
    """Mots propres aux dictionnaires français des équipes soirée et table (jamais dans l'anglais)."""
    if _WORDS:
        return _WORDS
    words = lambda s: set(w for w in re.findall(r"[A-Za-zÀ-ÿœ’']+", re.sub(r'\{\w+\}', ' ', s)) if len(w) >= 4)  # noqa: E731
    flat = lambda v: ' '.join(v.values()) if isinstance(v, dict) else str(v)  # noqa: E731
    for part in ('soiree', 'table'):
        out = subprocess.run(['node', '-e', f"import('./web/src/i18n/parts/{part}.js').then((m) => console.log(JSON.stringify(m.default)))"], cwd=ROOT, capture_output=True, text=True, check=True)
        d = json.loads(out.stdout)
        en = set(w.lower() for v in d['en'].values() for w in words(flat(v)))
        fr = set(w for v in d['fr'].values() for w in words(flat(v)))
        _WORDS.extend(sorted(w for w in fr if w.lower() not in en and w.lower() not in ('rémy', 'tobin', 'combat', 'rounds', 'round')))
    _WORDS.extend(['Empoisonné', 'Épuisement', 'Dégâts', 'Soins', 'PV', 'Gobelin', 'Valider', 'Récents'])
    return sorted(set(_WORDS))


def french_left(p, scope='body'):
    """Mots français dans l'interface (hors contenus écrits par les joueurs : .prose, champs de saisie). scope : sélecteur(s)."""
    txt = p.evaluate("""(scope) => { const roots = Array.from(document.querySelectorAll(scope)); let out = '';
      for (const r of roots) { const b = r.cloneNode(true); b.querySelectorAll('.prose, .so-pre, textarea, input, select, option, .so-fi, .list .s, .so-present').forEach((e) => e.remove()); out += ' ' + (b.innerText || b.textContent);
        out += ' ' + Array.from(r.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('placeholder') || '')).join(' '); }
      return out; }""", scope)
    return [w for w in french_words() if re.search(r'(?<![\wÀ-ÿ])' + re.escape(w) + r'(?![\wÀ-ÿ])', txt)]


A11Y = r'''(sel) => {
  const roots = [...document.querySelectorAll(sel), ...document.querySelectorAll('dialog.sheet[open]')].filter(Boolean);
  const all = (q) => roots.flatMap((r) => Array.from(r.querySelectorAll(q)));
  const name = (e) => (e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') && document.getElementById(e.getAttribute('aria-labelledby'))?.textContent || e.textContent || e.getAttribute('title') || '').trim();
  const bad = [];
  for (const e of all('button, a[href]')) if (e.offsetParent !== null && !name(e)) bad.push('sans nom : ' + e.outerHTML.slice(0, 90));
  for (const e of all('input:not([type="hidden"]), select, textarea')) {
    const ok = e.labels?.length || e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.closest('label');
    if (!ok) bad.push('champ sans étiquette : ' + e.outerHTML.slice(0, 90));
  }
  for (const e of document.querySelectorAll('[id]')) if (document.querySelectorAll('#' + CSS.escape(e.id)).length > 1) bad.push('id en double : ' + e.id);
  const small = all('button, a.btn, .chip, .seg label').filter((e) => e.offsetParent !== null && !e.closest('.toast'))
    .map((e) => [e, e.getBoundingClientRect()]).filter(([e, r]) => r.height < 39.5 || r.width < 39.5).map(([e, r]) => `cible ${Math.round(r.width)}×${Math.round(r.height)} : ${e.outerHTML.slice(0, 70)}`);
  return Array.from(new Set(bad.concat(small)));
}'''


def a11y(p, label, sel='#view .tb-me, #top .top-banner'):
    issues = p.evaluate(A11Y, sel)
    assert not issues, f'{label} : {issues}'


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def login_retry(p, user):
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
            p.wait_for_timeout(20000)


def open_as(b, user, w=390, h=844, lang='fr'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang)
    if user in COOKIES and CID.get('id'):
        ctx.add_cookies(COOKIES[user])
        p.goto(f"{CFG['real']}/?e2e=1&again=1#/c/{CID['id']}/dashboard")
        p.wait_for_selector('body.ready', timeout=15000)
        p.wait_for_selector('.view-dashboard', timeout=10000)
    else:
        login_retry(p, user)
        if p.evaluate("location.hash.startsWith('#/campaigns')"):
            p.click('a.ccard >> text=Mages de Toulouse')
        p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
        CID['id'] = p.evaluate("location.hash.split('/')[2]")
        COOKIES[user] = ctx.cookies()
    settle(p, 400)
    return ctx, p


def page_as(ctx, user):
    """Deuxième onglet dans le même contexte (même compte)."""
    p = ctx.new_page()
    p.errors = []
    p.on('console', lambda m: p.errors.append(m.text) if m.type == 'error' and 'favicon' not in m.text else None)
    p.on('pageerror', lambda e: p.errors.append('PAGEERROR ' + str(e)))
    p.goto(f"{CFG['real']}/?e2e=1&tab=2#/c/{CID['id']}/dashboard")
    p.wait_for_selector('body.ready', timeout=15000)
    settle(p, 400)
    return p


def view(p, name, extra=''):
    go(p, f"#/c/{CID['id']}/{name}{extra}")
    p.wait_for_selector(f'.view-{name.split("/")[0]}', timeout=8000)
    settle(p, 500)


def tobin(p):
    chars = api(p, 'GET', f"/api/campaigns/{CID['id']}/characters")['body']['items']
    return next(c for c in chars if c['mine'] and c['name'].startswith('Tobin'))


def reset_tobin(p):
    """Tobin actif, 35/35 PV, sans état ni épuisement ni inspiration (données de démonstration)."""
    t = tobin(p)
    C = f"/api/campaigns/{CID['id']}/characters/{t['id']}"
    if t.get('status') != 'active':
        api(p, 'PATCH', C, {'status': 'active'})
    s = t['sheet']
    for c in s.get('conditions') or []:
        api(p, 'POST', C + '/actions', {'action': 'condition', 'args': {'id': c['id'], 'on': False} if not str(c['id']).startswith('x-') else {'name': c.get('name'), 'on': False}})
    if s.get('exhaustion'):
        api(p, 'POST', C + '/actions', {'action': 'exhaustion', 'args': {'value': 0}})
    if s.get('inspiration'):
        api(p, 'POST', C + '/actions', {'action': 'inspiration', 'args': {'on': False}})
    if s.get('concentration'):
        api(p, 'POST', C + '/actions', {'action': 'concentration', 'args': {'on': False}})
    api(p, 'POST', C + '/actions', {'action': 'setHp', 'args': {'value': 35}})
    p.evaluate("([c, id]) => window.__GDG.prefs.setCampaignPrefs(c, { activeCharacter: id })", [CID['id'], t['id']])
    p.evaluate("(c) => window.__GDG.store.invalidate('/api/campaigns/' + c + '/characters')", CID['id'])
    settle(p, 600)
    return t['id']


def reset_table(p):
    cid = CID['id']
    for s in api(p, 'GET', f'/api/campaigns/{cid}/sessions/live')['body']['items']:
        api(p, 'POST', f'/api/campaigns/{cid}/sessions/{s["id"]}/end', {})
    cur = api(p, 'GET', f'/api/campaigns/{cid}/combat')['body']['current']
    if cur:
        api(p, 'POST', f'/api/campaigns/{cid}/combats/{cur["id"]}/ops', {'action': 'end', 'args': {}})
    p.evaluate("(c) => window.__GDG.store.invalidate('/api/campaigns/' + c)", cid)
    settle(p, 300)


def store_get(p, key):
    return p.evaluate('(k) => window.__GDG.store.get(k)', key)


def counted(p, selectors, label):
    """Clique chaque sélecteur (un toucher chacun) ; renvoie le nombre de touchers."""
    n = 0
    for sel in selectors:
        p.wait_for_selector(sel, timeout=8000)
        p.click(sel)
        n += 1
        settle(p, 150)
    MEASURES[label] = n
    return n


def combat_start(pN, julien_init=15):
    """Combat de démonstration : deux gobelins (init 12), un loup caché ; Tobin inscrit par julien (via l'API)."""
    cid = CID['id']
    c = api(pN, 'POST', f'/api/campaigns/{cid}/combats', {'name': 'Bridge', 'combatants': [
        {'kind': 'npc', 'name': 'Goblin 1', 'init': 12, 'hp': 7, 'ac': 15}, {'kind': 'npc', 'name': 'Goblin 2', 'init': 12, 'hp': 7, 'ac': 15},
        {'kind': 'npc', 'name': 'Wolf', 'init': 3, 'hp': 11, 'ac': 13, 'hidden': True}]})['body']
    return c


# ------------------------------------------------------------------------------------------------ 1 et 2
@test('table : une seule vérité PV et états (julien 390 FR, noah 1366 EN, sans recharger) et l’écran Combat suffit pendant mon tour', real=True)
def t_truth(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    reset_table(pN)
    cJ, pJ = open_as(b, 'julien')
    tid = reset_tobin(pJ)
    c = combat_start(pN)
    api(pJ, 'POST', f"/api/campaigns/{CID['id']}/combats/{c['id']}/ops", {'action': 'join', 'args': {'characterId': tid, 'init': 15}})
    view(pN, 'combat')
    pN2 = page_as(cN, 'noah')
    view(pN2, 'ecran-mj')
    pN2.wait_for_selector('.mj-party', timeout=8000)
    view(pJ, 'combat')
    pJ.wait_for_selector('.tb-me', timeout=8000)
    assert '35' in pJ.inner_text('.tb-me .tb-hpn')
    a11y(pJ, 'carte Mon personnage')
    shot(pJ, 'table_combat_me_fr_mobile', full_page=True)
    no_overflow(pJ, 'combat julien 390')

    # « prendre 7 dégâts pendant mon tour » depuis l'écran Combat : PV → 7 → Valider
    n = counted(pJ, ['.tb-me [data-a="tb-hp"][data-k="damage"]', 'dialog.sheet[open] .hp-k[data-hpk="7"]', 'dialog.sheet[open] [data-ok]'], 'combat')
    assert n <= 3, n
    pJ.wait_for_function("document.querySelector('.tb-me .tb-hpn')?.textContent.trim() === '28'", timeout=8000)
    pN.wait_for_selector('.so-cb:has-text("Tobin") .so-hp:has-text("28")', timeout=8000)

    # barre de commande dans la carte : « -5 gobelin » → 23/35, vu par noah dans le combat ET sur l'écran du MJ, sans recharger
    pJ.fill('#esp-cmd-combat', '-5 gobelin')
    pJ.press('#esp-cmd-combat', 'Enter')
    pJ.wait_for_function("document.querySelector('.tb-me .tb-hpn')?.textContent.trim() === '23'", timeout=8000)
    pN.wait_for_selector('.so-cb:has-text("Tobin") .so-hp:has-text("23")', timeout=8000)
    assert '/35' in pN.inner_text('.so-cb:has-text("Tobin") .so-hp')
    pN2.wait_for_function("Array.from(document.querySelectorAll('.mj-party li')).some((li) => li.innerText.includes('Tobin') && /(^|\\s)23\\s*\\/\\s*35(\\s|$)/.test(li.innerText))", timeout=8000)
    pN2.wait_for_function("Array.from(document.querySelectorAll('.mj-order li')).some((li) => li.textContent.includes('Tobin') && li.textContent.includes('23/35'))", timeout=8000)

    # « Empoisonné » posé dans le combat (un toucher, sans « Enregistrer ») → sur la fiche, chez noah (anglais)
    # (QA joueur J-33 : sans état actif, les états sont repliés sous « États : aucun » ; un toucher les déplie)
    if not pJ.locator('.tb-me [data-key="tb-conds"][open]').count():
        pJ.click('.tb-me [data-key="tb-conds"] > summary'); settle(pJ, 300)
    pJ.click('.tb-me [data-a="cb-cond"][data-id="poisoned"]')
    pJ.wait_for_selector('.tb-me [data-a="cb-cond"][data-id="poisoned"][aria-pressed="true"]', timeout=8000)
    pN.wait_for_selector('.so-cb:has-text("Tobin") .so-conds >> text=Poisoned', timeout=8000)
    pN2.wait_for_selector('.mj-party li:has-text("Tobin") .mj-conds', timeout=8000)
    view(pJ, 'fiche')
    pJ.wait_for_selector('.esp-condrow [data-id="poisoned"]', timeout=8000)
    assert 'Poisoned' in pJ.inner_text('.esp-condrow'), pJ.inner_text('.esp-condrow')
    # … et inversement : retiré sur la fiche, « À terre » ajouté par la barre de commande de la fiche → dans le combat
    pJ.click('.esp-condrow [data-a="f-cond-off"][data-id="poisoned"]'); settle(pJ, 800)
    pJ.fill('#esp-cmd-fiche', 'à terre'); pJ.press('#esp-cmd-fiche', 'Enter'); settle(pJ, 900)
    pN.wait_for_selector('.so-cb:has-text("Tobin") .so-conds >> text=Prone', timeout=8000)
    assert 'Poisoned' not in pN.inner_text('.so-cb:has-text("Tobin")'), pN.inner_text('.so-cb:has-text("Tobin")')
    view(pJ, 'combat')
    pJ.wait_for_selector('.tb-me [data-a="cb-cond"][data-id="prone"][aria-pressed="true"]', timeout=8000)
    assert pJ.locator('.tb-me [data-a="cb-cond"][data-id="poisoned"][aria-pressed="true"]').count() == 0
    # épuisement (« Exhaustion » dans les états du combat), inspiration en un toucher
    pJ.click('.tb-me [data-a="cb-exh"][data-d="1"]'); settle(pJ, 700)
    pN.wait_for_selector('.so-cb:has-text("Tobin") .so-conds >> text=Exhaustion 1', timeout=8000)
    pJ.click('.tb-me [data-a="cb-insp"]')
    pJ.wait_for_selector('.tb-me [data-a="cb-insp"][aria-pressed="true"]', timeout=8000)
    assert tobin(pJ)['sheet']['inspiration'] is True
    pJ.click('.tb-me [data-a="cb-insp"]')
    pJ.wait_for_selector('.tb-me [data-a="cb-insp"][aria-pressed="false"]', timeout=8000)
    pJ.click('.tb-me [data-a="cb-exh"][data-d="-1"]'); settle(pJ, 700)
    # le MJ ne change pas les états d'un personnage joueur : pas de bouton, une explication
    pN.click('.so-cb:has-text("Tobin") [data-a="cb-edit"]')
    pN.wait_for_selector('dialog.sheet[open] .tb-pchint')
    assert pN.locator('dialog.sheet[open] [data-x="cond"]').count() == 0
    assert 'their player changes them' in pN.inner_text('dialog.sheet[open]')
    pN.keyboard.press('Escape'); settle(pN, 300)
    # pour le MJ, la liste des personnages joueurs s'appelle « Characters »
    assert pN.inner_text('#so-al-h').strip() == 'Characters', pN.inner_text('#so-al-h')

    # attaques en un toucher : jet pour toucher, puis dégâts avec Sneak Attack ; rappel Cunning Action
    pJ.wait_for_selector('.tb-me .tb-ba', timeout=8000)
    assert 'Cunning Action' in pJ.inner_text('.tb-me .tb-ba'), pJ.inner_text('.tb-me .tb-ba')
    pJ.click('.tb-me .tb-hit >> nth=0')
    pJ.wait_for_selector('.tb-me .tb-rollzone .roll', timeout=8000)
    assert pJ.locator('.tb-me .tb-wdmg.tb-next').count() == 1, 'les dégâts sont proposés juste après le jet pour toucher'
    sneak = pJ.locator('.tb-me .tb-sneak')
    assert sneak.count() == 1
    box = sneak.bounding_box(); assert box['height'] >= 40 and box['width'] >= 40, box
    sneak.click(); settle(pJ, 200)
    pJ.click('.tb-me .tb-wdmg >> nth=0')
    pJ.wait_for_function("document.querySelector('.tb-me .tb-rollzone .roll')?.textContent.includes('Sneak Attack')", timeout=8000)
    assert pJ.locator('.tb-me .tb-sneak[aria-pressed="false"]').count() == 1, 'Sneak Attack se retire après usage'
    # bouton « Fiche papier » et puce « Nouveau personnage » lisibles sur le fond (thèmes sombres à cartes claires)
    a11y(pJ, 'carte Mon personnage (après gestes)')
    shot(pJ, 'table_combat_me_after_fr_mobile', full_page=True)
    left = french_left(pN); assert not left, f'noah, combat : {left}'
    # écran du MJ : les panneaux Initiative et Personnages (la boîte « Au MJ » contient des questions écrites en français par julien)
    left = french_left(pN2, '#top, .mj-order, .mj-party'); assert not left, f'noah, écran du MJ : {left}'
    shot(pN, 'table_combat_gm_en_desktop', full_page=True)
    shot(pN2, 'table_gmscreen_en_desktop', full_page=True)
    no_overflow(pN, 'combat noah 1366')
    reset_table(pN)
    reset_tobin(pJ)
    for c_, p, label in ((cN, pN, 'noah'), (cN, pN2, 'noah (écran du MJ)'), (cJ, pJ, 'julien')):
        clean(p, ('status of 409',))
        assert_clean(p, label)
    cN.close(); cJ.close()


# ------------------------------------------------------------------------------------------------ 3 et 4
@test('table : « Tu es le prochain », bandeau « C’est à toi » partout, PV depuis le bandeau, onglet Combat avec pastille', real=True)
def t_banner(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    reset_table(pN)
    cJ, pJ = open_as(b, 'julien')
    tid = reset_tobin(pJ)
    view(pJ, 'des')
    tabs = pJ.inner_text('#tabs')
    assert 'Ce soir' in tabs and pJ.locator('#tabs .tab-dot').count() == 0, tabs
    c = combat_start(pN)
    api(pJ, 'POST', f"/api/campaigns/{CID['id']}/combats/{c['id']}/ops", {'action': 'join', 'args': {'characterId': tid, 'init': 5}})
    # onglet « Combat » avec pastille à la place de « Ce soir », sans recharger
    pJ.wait_for_selector('#tabs a.tab-live .tab-dot', timeout=8000)
    tabs = pJ.inner_text('#tabs')
    assert 'Combat' in tabs and 'Ce soir' not in tabs, tabs
    shot(pJ, 'table_tabs_live_fr_mobile')
    # ordre : Goblin 1, Goblin 2 (12), Tobin (5), [Wolf caché] ; tour 1 = Goblin 1 → Goblin 2 : julien est le prochain
    key = f"/api/campaigns/{CID['id']}/combat"
    pN.evaluate("(c) => window.__GDG.store.invalidate('/api/campaigns/' + c)", CID['id'])
    api(pN, 'POST', f"/api/campaigns/{CID['id']}/combats/{c['id']}/ops", {'action': 'next', 'args': {}})
    pJ.wait_for_selector('#top .tb-next', timeout=8000)
    assert 'Tu es le prochain' in pJ.inner_text('#top .tb-next'), pJ.inner_text('#top')
    shot(pJ, 'table_ondeck_fr_mobile')
    # au tour de Tobin : bandeau « C'est à toi ! » partout (ici : écran Dés), avec PV, Voir le combat, Fin de mon tour
    api(pN, 'POST', f"/api/campaigns/{CID['id']}/combats/{c['id']}/ops", {'action': 'next', 'args': {}})
    pJ.wait_for_selector('#top .tb-now', timeout=8000)
    txt = pJ.inner_text('#top .tb-now')
    assert 'C’est à toi' in txt and 'Voir le combat' in txt and 'Fin de mon tour' in txt, txt
    assert pJ.locator('#top .tb-next').count() == 0
    assert pJ.locator('.toast:has-text("C’est à toi")').count() == 0, 'plus de toast qui recouvre les boutons : le bandeau suffit'
    a11y(pJ, 'bandeau', '#top .top-banner')
    no_overflow(pJ, 'bandeau 390')
    shot(pJ, 'table_banner_fr_mobile')
    for v in ('dashboard', 'fiche', 'session'):
        view(pJ, v)
        assert pJ.locator('#top .tb-now').count() == 1, v
    # « prendre 7 dégâts pendant mon tour » depuis le bandeau : PV → 7 → Valider
    hp0 = tobin(pJ)['sheet']['hp']['current']
    n = counted(pJ, ['#top .tb-now [data-a="tb-hp"]', 'dialog.sheet[open] .hp-k[data-hpk="7"]', 'dialog.sheet[open] [data-ok]'], 'bandeau')
    assert n <= 3, n
    pJ.wait_for_function("(h) => { const t = (window.__GDG.store.get(location.hash.replace(/^#\\/c\\/([^/]+).*/, '/api/campaigns/$1/characters'))?.items || []).find((c) => c.mine && c.name.startsWith('Tobin')); return t && t.sheet.hp.current === h - 7; }", arg=hp0, timeout=8000)
    # valeurs récentes proposées au prochain usage
    pJ.click('#top .tb-now [data-a="tb-hp"]')
    pJ.wait_for_selector('dialog.sheet[open] .hp-rec:has-text("7")', timeout=4000)
    shot(pJ, 'table_hppad_fr_mobile')
    a11y(pJ, 'pavé de PV', 'dialog.sheet[open]')
    pJ.keyboard.press('Escape'); settle(pJ, 300)
    # sur l'écran Combat, le bandeau reste (sans « Voir le combat ») ; noah (anglais) ne voit pas de bandeau
    view(pJ, 'combat')
    assert pJ.locator('#top .tb-now [data-a="tb-end"]').count() == 1 and 'Voir le combat' not in pJ.inner_text('#top .tb-now')
    assert pN.locator('#top .top-banner').count() == 0
    view(pN, 'combat')
    left = french_left(pN); assert not left, f'noah : {left}'
    # « Fin de mon tour » : le bandeau disparaît chez julien, le tour passe
    view(pJ, 'des')
    pJ.click('#top .tb-now [data-a="tb-end"]')
    pJ.wait_for_selector('#top .tb-now', state='detached', timeout=8000)
    pN.wait_for_function("(k) => { const c = window.__GDG.store.get(k)?.current; const t = c && c.order.find((x) => x.id === c.turnId); return t && !t.name.startsWith('Tobin'); }", arg=key, timeout=8000)
    # captures dans quatre thèmes (bandeau, combat)
    api(pN, 'POST', f"/api/campaigns/{CID['id']}/combats/{c['id']}/ops", {'action': 'next', 'args': {}})
    for _ in range(4):
        cur = store_get(pJ, key)
        if cur and cur.get('current') and any(x['id'] == cur['current']['turnId'] and x['name'].startswith('Tobin') for x in cur['current']['order']):
            break
        api(pN, 'POST', f"/api/campaigns/{CID['id']}/combats/{c['id']}/ops", {'action': 'next', 'args': {}}); settle(pJ, 400)
    pJ.wait_for_selector('#top .tb-now', timeout=8000)
    for th in ('tobin', 'antre-mj', 'mimique', 'sombre'):
        pJ.evaluate('(t) => window.__GDG.prefs.setUserPrefs({ theme: t })', th); settle(pJ, 300)
        view(pJ, 'combat')
        no_overflow(pJ, f'combat {th}')
        shot(pJ, f'table_theme_{th}_combat', full_page=True)
        view(pJ, 'fiche')
        no_overflow(pJ, f'fiche {th}')
        shot(pJ, f'table_theme_{th}_fiche')
        # « Photo de la fiche » et « Nouveau personnage » lisibles sur le fond de page
        for sel in ('[data-a="f-paper"]', '.esp-switch [data-a="esp-new-char"]'):
            if pJ.locator(sel).count():
                ratio = pJ.evaluate(CONTRAST, sel)
                MEASURES.setdefault('contraste', {})[f'{th} {sel}'] = ratio
                assert ratio >= 3, f'{th} {sel} : contraste {ratio}'
    # les deux autres thèmes à fond sombre et cartes claires mesurés par la QA (contraste 1,0 à 1,7 avant)
    for th in ('atelier-lefty', 'john'):
        pJ.evaluate('(t) => window.__GDG.prefs.setUserPrefs({ theme: t })', th); settle(pJ, 300)
        view(pJ, 'fiche')
        for sel in ('[data-a="f-paper"]', '.esp-switch [data-a="esp-new-char"]'):
            if pJ.locator(sel).count():
                ratio = pJ.evaluate(CONTRAST, sel)
                MEASURES.setdefault('contraste', {})[f'{th} {sel}'] = ratio
                assert ratio >= 3, f'{th} {sel} : contraste {ratio}'
    pJ.evaluate("() => window.__GDG.prefs.setUserPrefs({ theme: 'auto' })")
    # fin du combat : l'onglet redevient « Ce soir », plus de bandeau
    reset_table(pN)
    pJ.wait_for_selector('#top .tb-now', state='detached', timeout=8000)
    pJ.wait_for_function("!document.querySelector('#tabs .tab-dot') && document.getElementById('tabs').innerText.includes('Ce soir')", timeout=8000)
    reset_tobin(pJ)
    for c_, p, label in ((cN, pN, 'noah'), (cJ, pJ, 'julien')):
        clean(p, ('status of 409',))
        assert_clean(p, label)
        c_.close()
    print(f"    mesures (touchers pour « prendre 7 dégâts pendant mon tour », contrastes) : {MEASURES}", flush=True)


# contraste texte / fond réel (premier fond opaque en remontant), WCAG
CONTRAST = r'''(sel) => {
  const el = document.querySelector(sel);
  const rgb = (s) => { const m = s.match(/[\d.]+/g) || [0, 0, 0, 0]; return m.map(Number); };
  const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  let bg = null; let n = el;
  while (n && n !== document.documentElement) { const c = rgb(getComputedStyle(n).backgroundColor); if (c.length < 4 || c[3] > 0.5) { if (c.length >= 3 && (c.length < 4 || c[3] > 0.5)) { bg = c; break; } } n = n.parentElement; }
  if (!bg) bg = rgb(getComputedStyle(document.documentElement).backgroundColor);
  const fg = rgb(getComputedStyle(el).color);
  const a = lum(fg), b = lum(bg);
  return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 10) / 10;
}'''


# ------------------------------------------------------------------------------------------------ 5 et 6
@test('table : gestes du MJ en toast avec « Ouvrir », butin pré-rempli depuis le fil, résumé avec le combat dans la langue de la campagne', real=True)
def t_gm_loot(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    reset_table(pN)
    cJ, pJ = open_as(b, 'julien')
    tid = reset_tobin(pJ)
    cid = CID['id']
    # révélation du MJ : toast avec « Ouvrir » chez julien (en plus de la cloche)
    view(pJ, 'des')
    h = api(pN, 'POST', f'/api/campaigns/{cid}/entries', {'type': 'handout', 'title': 'Map of the marsh', 'visibility': 'gm'})['body']
    api(pN, 'POST', f"/api/campaigns/{cid}/entries/{h['id']}/visibility", {'visibility': 'group'})
    pJ.wait_for_selector('.toast:has-text("Map of the marsh") button:has-text("Ouvrir")', timeout=8000)
    shot(pJ, 'table_toast_reveal_fr_mobile')
    pJ.click('.toast:has-text("Map of the marsh") button:has-text("Ouvrir")')
    pJ.wait_for_function(f"location.hash.includes({json.dumps(h['id'])})", timeout=8000)
    # réponse du MJ : le toast montre le début de la réponse
    q = api(pJ, 'POST', f'/api/campaigns/{cid}/entries', {'type': 'question', 'title': 'Relance ?', 'visibility': 'gm'})['body']
    view(pJ, 'des')
    api(pN, 'POST', f"/api/campaigns/{cid}/entries/{q['id']}/comments", {'body': 'Yes: reroll one die and keep the new result.'})
    pJ.wait_for_selector('.toast:has-text("reroll one die")', timeout=8000)
    pJ.click('.so-bell'); pJ.wait_for_selector('dialog.sheet[open] .so-notif', timeout=6000)
    assert 'reroll one die' in pJ.inner_text('dialog.sheet[open]')
    pJ.keyboard.press('Escape'); settle(pJ, 300)
    # soirée : combat (un gobelin vaincu), une ligne « Butin » → butin pré-rempli privé, résumé en anglais (langue de la campagne)
    s = api(pN, 'POST', f'/api/campaigns/{cid}/sessions', {'title': 'Marsh night'})['body']
    api(pJ, 'POST', f"/api/campaigns/{cid}/sessions/{s['id']}/join", {'characterId': tid})
    c = combat_start(pN)
    g1 = next(x for x in c['order'] if x['name'] == 'Goblin 1')
    api(pN, 'POST', f"/api/campaigns/{cid}/combats/{c['id']}/ops", {'action': 'update', 'args': {'id': g1['id'], 'damage': 7}})
    api(pJ, 'POST', f"/api/campaigns/{cid}/characters/{tid}/actions", {'action': 'damage', 'args': {'amount': 4}})
    api(pN, 'POST', f"/api/campaigns/{cid}/combats/{c['id']}/ops", {'action': 'end', 'args': {}})
    api(pJ, 'POST', f"/api/campaigns/{cid}/sessions/{s['id']}/feed", {'body': '40 po et 2 potions de soins', 'kind': 'loot'})
    view(pJ, 'session')
    pJ.wait_for_selector('.so-fi:has-text("40 po") [data-a="tb-loot"]', timeout=8000)
    pJ.click('.so-fi:has-text("40 po") [data-a="tb-loot"]')
    pJ.wait_for_selector('.view-butin', timeout=8000)
    loot = [x for x in api(pJ, 'GET', f'/api/campaigns/{cid}/entries?type=loot&session={s["id"]}&full=1')['body']['items'] if x['mine']][0]
    assert loot['visibility'] == 'private' and loot['data']['coins'] == {'gp': 40}, loot
    assert loot['data']['items'][0]['name'].startswith('potions') and loot['data']['items'][0]['qty'] == 2, loot['data']
    shot(pJ, 'table_loot_prefilled_fr_mobile', full_page=True)
    view(pJ, 'session')
    pJ.wait_for_selector('.so-fi:has-text("40 po") a:has-text("Voir le butin")', timeout=8000)
    pJ.click('[data-a="so-end-start"]')
    pJ.wait_for_selector('#so-sum', timeout=8000)
    tpl = pJ.input_value('#so-sum')
    assert '## Combat' in tpl and 'Goblin' in tpl and 'defeated' in tpl, tpl
    assert re.search(r'Damage taken: Tobin[^\n]* 4', tpl), tpl
    assert '## Loot' in tpl and '40 po' in tpl, tpl
    assert 'Map of the marsh' not in tpl, 'document révélé avant la session : absent'
    assert 'Résumé de la session' in pJ.inner_text('label[for="so-sum"]')
    assert 'anglais' in pJ.inner_text('#so-sum-h'), pJ.inner_text('#so-sum-h')
    shot(pJ, 'table_recap_en_template_fr_mobile', full_page=True)
    pJ.click('[data-a="so-end-cancel"]'); settle(pJ, 300)
    reset_table(pN)
    reset_tobin(pJ)
    for c_, p, label in ((cN, pN, 'noah'), (cJ, pJ, 'julien')):
        clean(p)
        assert_clean(p, label)
        c_.close()

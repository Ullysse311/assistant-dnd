# -*- coding: utf-8 -*-
"""4.0.2 (chantier accueil-campagnes) contre le VRAI serveur : l'accueil des campagnes habillé.
1. Un compte avec deux campagnes et un personnage : la campagne en direct d'abord, sa couverture (la carte de région
   publiée, dessinée), son personnage (nom, classe et niveau), « En direct » ; la seconde : son sceau et la prochaine
   session publiée. En-tête : salut selon l'heure, ligne du jour juste. 1366 sombre et 390 clair : rien ne déborde, aucun
   texte sous le contraste AA, les cartes au clavier, la première carte au-dessus de la ligne de flottaison au téléphone.
2. Un compte neuf : ce qu'est le Grimoire et deux chemins (créer, rejoindre), plus l'essai ; un lien d'invitation collé
   fait rejoindre la campagne avec ce compte ; un texte qui n'en est pas un est refusé. FR au téléphone, EN au PC.
3. En anglais (PC) : aucun mot français hors contenu des membres ; un rechargement ne fait rien sauter (CLS ≤ 0,003)."""
import json, re, subprocess
from datetime import date, timedelta
from lib import test, new_page, login, settle, go, shot, no_overflow, low_contrast, assert_clean, ROOT, PASSWORD


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, path, body]) => { const r = await fetch(path, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: body ? JSON.stringify(body) : undefined });
      let j = null; try { j = await r.json(); } catch (e) { /* vide */ } return { status: r.status, body: j }; }""", [method, path, body])


def clean(p):
    """La page de connexion demande /api/me avant de se connecter (401 attendu, comme dans les autres scénarios)."""
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e]


GEN = r"""
const R = process.argv[1];
const { generate, modelToData } = await import(R + '/shared/mapgen.js');
const { cellCenter } = await import(R + '/shared/mapdata.js');
const m = generate({ type: 'hex', cols: 36, rows: 27, seed: 'accueil-campagnes' });
let best = 0, bd = Infinity; for (let i = 0; i < m.n; i++) { if (m.cells[i] === 'w') continue;
  const [x, y] = cellCenter(m, i); const d = Math.hypot(x - m.width / 2, y - m.height / 2); if (d < bd) { bd = d; best = i; } }
process.stdout.write(JSON.stringify({ data: modelToData(m, { fog: false }), party: best }));
"""

# relevé des décalages de mise en page posé avant tout script (comme test_stabilite.py)
SONDE = r"""
window.__cls = [];
new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls.push([e.startTime, e.value,
  (e.sources || []).map((s) => (s.node && (s.node.id || s.node.className || s.node.nodeName)) || '?').join(' | ')]); })
  .observe({ type: 'layout-shift', buffered: true });
"""
CLS = r"""() => { let best = 0, cur = 0, start = null, last = null;
  for (const [t, v] of window.__cls.slice().sort((a, b) => a[0] - b[0])) {
    if (start === null || t - last > 1000 || t - start > 5000) { cur = 0; start = t; }
    cur += v; last = t; best = Math.max(best, cur); }
  return { cls: best, detail: window.__cls.slice(0, 6) }; }"""

FRENCH = re.compile(r'[éèêàùçôîœ«»]|\b(le|la|les|des|une|est|pas|pour|avec|campagne|Réglages|Rejoindre|Prochaine|joueurs)\b')

CARTES = """() => Array.from(document.querySelectorAll('.clist > a.ccard')).map((a) => ({ id: a.dataset.key, name: a.querySelector('.hl-nom')?.textContent,
  couv: a.querySelector('.hl-couv')?.className, couvH: Math.round(a.querySelector('.hl-couv')?.getBoundingClientRect().height || 0),
  carte: !!a.querySelector('.hl-couv-carte svg.couv-svg'), sceau: !!a.querySelector('.hl-sceau'), direct: a.querySelector('.hl-direct')?.textContent || null,
  perso: a.querySelector('.hl-perso')?.innerText || '', quand: a.querySelector('.hl-quand')?.innerText || '', faits: a.querySelector('.hl-faits')?.innerText || '',
  membres: a.querySelector('.hl-membres')?.getAttribute('aria-label') || '', act: a.querySelector('.hl-act')?.textContent || '' }))"""


def preparer(b):
    """Noah (MJ des Mages) publie une grande carte de région, compagnie posée ; Julien ouvre une seconde campagne (il en
    est le MJ) avec une session planifiée et publiée dans 3 jours à 20:30. Rend (id des Mages, id de la seconde, date)."""
    gen = json.loads(subprocess.run(['node', '--input-type=module', '-e', GEN, ROOT], capture_output=True, check=True, text=True).stdout)
    cn, pn = new_page(b, w=1366, h=900, real=True)
    login(pn, 'noah')
    mages = next(c['id'] for c in api(pn, 'GET', '/api/campaigns')['body']['items'] if c['name'] == 'Mages de Toulouse')
    r = api(pn, 'POST', f'/api/campaigns/{mages}/entries', {'type': 'map', 'title': 'La côte des Brumes', 'visibility': 'group', 'data': gen['data']})
    assert r['status'] == 201, r
    assert api(pn, 'POST', f"/api/campaigns/{mages}/entries/{r['body']['id']}/region", {'op': 'settings', 'on': True})['status'] == 200
    assert api(pn, 'POST', f"/api/campaigns/{mages}/entries/{r['body']['id']}/region", {'op': 'start', 'at': gen['party']})['status'] == 200
    clean(pn); assert_clean(pn, 'noah (préparation)')
    cn.close()
    cj, pj = new_page(b, w=1366, h=900, real=True)
    login(pj, 'julien')
    r = api(pj, 'POST', '/api/admin/campaigns', {'name': 'Les Brumes de l’Est', 'settings': {}, 'confirm': True})
    assert r['status'] == 201, r
    brumes = r['body']['id']
    jour = (date.today() + timedelta(days=3)).isoformat()
    r = api(pj, 'POST', f'/api/campaigns/{brumes}/entries', {'type': 'session', 'title': 'Session 1 — Le gué', 'visibility': 'group', 'data': {'status': 'planned', 'date': jour, 'time': '20:30'}})
    assert r['status'] == 201, r
    clean(pj); assert_clean(pj, 'julien (préparation)')
    cj.close()
    return mages, brumes, jour


def au_clavier(p, n=40):
    """Tab depuis le haut de la page jusqu'à la première carte de campagne ; rend son data-key et son contour."""
    p.evaluate("() => { document.activeElement?.blur?.(); window.scrollTo(0, 0); }")
    for _ in range(n):
        p.keyboard.press('Tab')
        k = p.evaluate("() => { const a = document.activeElement; return a && a.matches('a.ccard') ? [a.dataset.key, getComputedStyle(a).outlineStyle] : null; }")
        if k:
            return k
    return None


@test('accueil-campagnes : deux campagnes et un personnage — couverture, personnage, prochaine session (FR, PC sombre, téléphone clair)', real=True)
def t_deux_campagnes(b):
    mages, brumes, jour = preparer(b)
    for w, scheme in ((1366, 'dark'), (390, 'light')):
        ctx, p = new_page(b, w=w, h=900 if w > 600 else 844, scheme=scheme, real=True, touch=w < 600)
        login(p, 'julien')
        go(p, '#/campaigns')
        p.wait_for_selector(f'.clist > a.ccard[data-key="{mages}"] .hl-couv-carte svg.couv-svg', timeout=15000)
        settle(p, 600)
        cartes = p.evaluate(CARTES)
        assert [c['id'] for c in cartes] == [mages, brumes], ('en direct d’abord, puis la prochaine session', cartes)
        m, s = cartes
        # Mages : la carte de région dessinée, en direct, Tobin avec sa classe et son niveau
        assert m['carte'] and m['sceau'] and m['direct'] == 'En direct', m
        assert 'Tobin' in m['perso'] and re.search(r'Roublard|Rogue', m['perso']) and '4' in m['perso'], m
        assert 'Session en cours' in m['quand'] and 'La plage' in m['quand'], m
        assert 'Joueur' in m['faits'] and 'HAAG' in m['faits'], m
        assert m['membres'].startswith('Avec ') and 'Noah (MJ)' in m['membres'], m
        assert m['act'].startswith('Dernière activité'), m
        # Brumes : le sceau en couverture, la prochaine session publiée, « MJ »
        assert 'hl-couv-sceau' in s['couv'] and not s['carte'], s
        assert 'Prochaine session' in s['quand'] and 'à 20:30' in s['quand'], s
        assert p.get_attribute(f'a.ccard[data-key="{brumes}"] .hl-quand time', 'datetime').startswith(jour)
        assert 'MJ' in s['faits'], s
        assert p.locator(f'a.ccard[data-key="{brumes}"] .hl-couv-sceau .hl-s-ini').count() == 1
        # couvertures de même hauteur, fixée par la feuille (rien ne saute quand la carte se dessine)
        assert m['couvH'] == s['couvH'] == (176 if w > 720 else 136), (m['couvH'], s['couvH'])
        # en-tête : salut selon l'heure, ligne du jour (une session est en cours), table vue de dessus
        h1 = p.inner_text('.hl-tete h1')
        assert re.match(r'^(Bonjour|Bonsoir), Julien$', h1), h1
        assert 'Une session est en cours dans' in p.inner_text('.hl-ligne') and 'Mages de Toulouse' in p.inner_text('.hl-ligne')
        assert p.locator('.hl-tete svg.hl-illu[aria-hidden="true"]').count() == 1
        # actions : une autre table (créer, entre joueurs, rejoindre), l'essai, le compte en pied de page
        assert p.locator('.hl-autre [data-a="hl-join-open"]').count() == 1
        assert p.locator('.hl-suite .bac-offer').count() == 1
        assert p.locator('.hl-compte [data-a="camp-logout"].ghost').count() == 1
        assert p.locator('#view .btn.primary').count() == 0, 'les cartes sont le premier geste : aucun bouton plein'
        no_overflow(p, f'accueil des campagnes ({w})')
        low = low_contrast(p, '#view')
        assert not low, low
        if w < 600:
            top = p.evaluate(f"document.querySelector('a.ccard[data-key=\"{mages}\"]').getBoundingClientRect().top")
            assert top < 300, ('la première campagne reste au-dessus de la ligne de flottaison du téléphone', top)
            shot(p, 'accueil-campagnes-fr-390')
        else:
            k = au_clavier(p)
            assert k and k[0] == mages and k[1] != 'none', ('la première carte au clavier, contour visible', k)
            shot(p, 'accueil-campagnes-fr-1366-sombre')
        clean(p); assert_clean(p, f'julien ({w})')
        ctx.close()
    # la carte mène à la campagne
    ctx, p = new_page(b, w=1366, h=900, real=True)
    login(p, 'julien')
    go(p, '#/campaigns')
    p.click(f'a.ccard[data-key="{brumes}"]')
    p.wait_for_function("(c) => location.hash.startsWith('#/c/' + c)", arg=brumes, timeout=10000)
    clean(p); assert_clean(p, 'julien (entrée)')
    ctx.close()


def compte_neuf(b, lang, w):
    """Compte sans campagne (invitation « compte seul » de l'administrateur), connecté dans une page neuve."""
    cj, pj = new_page(b, w=1366, h=900, real=True)
    login(pj, 'julien')
    inv = api(pj, 'POST', '/api/admin/invites', {})
    assert inv['status'] == 201 and inv['body']['campaignId'] is None, inv
    mages = next(c['id'] for c in api(pj, 'GET', '/api/campaigns')['body']['items'] if c['name'] == 'Mages de Toulouse')
    lien = api(pj, 'POST', '/api/admin/invites', {'campaignId': mages, 'role': 'player'})
    assert lien['status'] == 201, lien
    clean(pj)
    cj.close()
    ctx, p = new_page(b, w=w, h=900 if w > 600 else 844, real=True, lang=lang, touch=w < 600)
    nom = 'Nouvelle recrue' if lang == 'fr' else 'New recruit'
    r = api(p, 'POST', f"/api/invites/{inv['body']['token']}/accept", {'username': f'recrue-{lang}', 'displayName': nom, 'password': PASSWORD + '-recrue', 'lang': lang})
    assert r['status'] == 201 and r['body']['campaignId'] is None, r
    p.reload(); p.wait_for_selector('body.ready', timeout=15000)
    go(p, '#/campaigns')
    p.wait_for_selector('.hl-vide', timeout=10000)
    settle(p, 500)
    return ctx, p, mages, lien['body']['url']


@test('accueil-campagnes : compte neuf — le Grimoire en deux phrases, deux chemins, rejoindre avec un lien collé (FR téléphone, EN PC)', real=True)
def t_compte_neuf(b):
    for lang, w in (('fr', 390), ('en', 1366)):
        ctx, p, mages, url = compte_neuf(b, lang, w)
        assert p.locator('.clist').count() == 0
        assert p.locator('.hl-chemin').count() == 2
        assert p.locator('.bac-offer[open], section.bac-offer').count() == 1, 'l’essai, déplié'
        assert p.locator('.hl-vide form.hl-join input[name="lien"]').count() == 1
        txt = p.inner_text('#view')
        if lang == 'fr':
            assert p.inner_text('.hl-ligne') == 'Bienvenue dans le Grimoire.'
            assert 'Le Grimoire est l’espace de ta table de jeu de rôle' in txt and 'Rejoindre une table' in txt, txt
        else:
            assert p.inner_text('.hl-ligne') == 'Welcome to the Grimoire.'
            assert 'The Grimoire is your role-playing table’s shared space' in txt and 'Join a table' in txt, txt
            left = sorted(set(txt[max(0, x.start() - 20):x.end() + 20] for x in FRENCH.finditer(txt.replace('New recruit', ''))))
            assert not left, left
        assert p.locator('#view .btn.primary').count() <= 1, 'un seul bouton plein'
        no_overflow(p, f'état vide ({lang}, {w})')
        low = low_contrast(p, '#view')
        assert not low, low
        shot(p, f'accueil-campagnes-vide-{lang}-{w}')
        # un texte qui n'est pas un lien d'invitation : refusé, rien ne change
        p.fill('.hl-vide input[name="lien"]', 'pas un lien')
        p.click('.hl-vide form.hl-join button[type="submit"]')
        p.wait_for_selector('.toast', timeout=5000)
        assert ('pas reconnu' if lang == 'fr' else 'isn’t recognised') in p.inner_text('.toast'), p.inner_text('.toast')
        assert p.evaluate("location.hash.startsWith('#/campaigns')")
        # le lien reçu, collé : le compte rejoint la campagne et y entre
        p.fill('.hl-vide input[name="lien"]', url)
        p.click('.hl-vide form.hl-join button[type="submit"]')
        p.wait_for_function("(c) => location.hash.startsWith('#/c/' + c)", arg=mages, timeout=10000)
        settle(p, 500)
        go(p, '#/campaigns')
        p.wait_for_selector(f'.clist > a.ccard[data-key="{mages}"]', timeout=10000)
        assert p.locator('.hl-vide').count() == 0
        clean(p)
        p.errors[:] = [e for e in p.errors if 'status of 400' not in e]
        assert_clean(p, f'compte neuf ({lang})')
        ctx.close()


@test('accueil-campagnes : en anglais au PC, aucun mot français ; rechargement sans saut de mise en page', real=True)
def t_anglais_stabilite(b):
    ctx, p = new_page(b, w=1366, h=900, real=True, lang='en', scheme='light')
    login(p, 'noah')
    go(p, '#/campaigns')
    p.wait_for_selector('.clist > a.ccard', timeout=10000)
    settle(p, 800)
    h1 = p.inner_text('.hl-tete h1')
    assert re.match(r'^(Hello|Good evening), Noah$', h1), h1
    c = p.evaluate(CARTES)[0]
    assert c['direct'] == 'Live' and 'GM' in c['faits'] and 'Session in progress' in c['quand'], c
    # contenu des membres (noms de campagne, de session, de personnages) mis à part
    txt = p.evaluate("() => { const v = document.querySelector('#view').cloneNode(true); v.querySelectorAll('.hl-m, .hl-ligne, svg').forEach((e) => e.remove()); return v.innerText; }")
    left = sorted(set(txt[max(0, x.start() - 20):x.end() + 20] for x in FRENCH.finditer(txt)))
    assert not left, left
    assert 'A session is in progress in “Mages de Toulouse”.' == p.inner_text('.hl-ligne')
    no_overflow(p, 'campaigns (EN)')
    shot(p, 'accueil-campagnes-en-1366')
    # rechargement de l'accueil : les données arrivent avant le premier dessin, couvertures de hauteur fixe
    p.add_init_script(SONDE)
    p.reload()
    p.wait_for_selector('body.ready', timeout=20000)
    p.wait_for_selector('.clist > a.ccard', timeout=10000)
    p.wait_for_timeout(2500)
    m = p.evaluate(CLS)
    assert m['cls'] <= 0.003, (round(m['cls'], 4), m['detail'])
    clean(p); assert_clean(p, 'noah (EN)')
    ctx.close()

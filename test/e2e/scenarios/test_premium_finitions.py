# -*- coding: utf-8 -*-
"""4.0 premium (chantier premium-finitions) contre le VRAI serveur : finitions de la charte haut de gamme.
1. Ce soir, carte héroïque : jamais plus de ~56 px par colonne ; une petite carte (6 × 5) s'affiche entière, une grande
   région (36 × 27) couvre le bandeau, cadrée sur la compagnie, avec au moins ~12 colonnes à l'écran.
2. Coquille : au téléphone (360) le titre n'est jamais coupé et l'en-tête garde deux actions plus « … » (la recherche est
   aussi dans « … ») ; au PC étroit (960) les onglets ne sont pas rognés et les actions restent sur la première ligne ;
   au PC (1366) la carte « moi » tient en une ligne « PV, CA », la campagne dit son type, « À la table » donne classe
   et niveau. En anglais, aucun mot français de ces textes.
(La fiche au PC sans rien de tronqué : test_mises_en_page.py, « mises en page : fiche ».)"""
import json, re, subprocess
from lib import test, new_page, settle, assert_clean, ROOT, PASSWORD


def open_as(b, user, w=390, h=844, lang='fr'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang, touch=w < 600)
    p.wait_for_selector('form[data-form="login"]')
    p.fill('#f-username', user); p.fill('#f-password', PASSWORD)
    p.click('form[data-form="login"] button[type="submit"]')
    p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=10000)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    settle(p, 400)
    return ctx, p, p.evaluate("location.hash.split('/')[2]")


def clean(p):
    """La page de connexion demande /api/me avant de se connecter (401 attendu, comme dans les autres scénarios)."""
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, path, body]) => { const r = await fetch(path, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: body ? JSON.stringify(body) : undefined });
      let j = null; try { j = await r.json(); } catch (e) { /* vide */ } return { status: r.status, body: j }; }""", [method, path, body])

GEN = r"""
const R = process.argv[1];
const { generate, modelToData } = await import(R + '/shared/mapgen.js');
const { cellCenter } = await import(R + '/shared/mapdata.js');
// case de la compagnie : la plus proche du centre qui ne soit pas de l'eau
const centre = (m) => { let best = 0, bd = Infinity; for (let i = 0; i < m.n; i++) { if (m.cells[i] === 'w') continue;
  const [x, y] = cellCenter(m, i); const d = Math.hypot(x - m.width / 2, y - m.height / 2); if (d < bd) { bd = d; best = i; } } return best; };
const out = {};
for (const [k, p] of [['petite', { type: 'hex', cols: 6, rows: 5, seed: 'pf-petite' }], ['grande', { type: 'hex', cols: 36, rows: 27, seed: 'pf-grande' }]]) {
  const m = generate(p);
  out[k] = { data: modelToData(m, { fog: false }), party: centre(m) };
}
process.stdout.write(JSON.stringify(out));
"""

# mesure de la carte héroïque : px par colonne, colonnes visibles, carte entière dans le bandeau
HEROS = """() => { const f = document.querySelector('.couv-heros .couv-fond'); const s = f && f.querySelector('svg.couv-svg');
  if (!s) return null; const n = parseFloat(getComputedStyle(s).getPropertyValue('--n')); const a = f.getBoundingClientRect(), b = s.getBoundingClientRect();
  const px = b.width / n; const vis = (Math.min(a.right, b.right) - Math.max(a.left, b.left)) / px;
  return { n, px: Math.round(px * 10) / 10, vis: Math.round(vis * 10) / 10, entiere: b.left >= a.left - 1 && b.right <= a.right + 1 && b.top >= a.top - 1 && b.bottom <= a.bottom + 1,
    bandeau: Math.round(a.height), inc: !!f.querySelector('svg.couv-inc') }; }"""

ENTETE = """() => { const vis = (e) => e && e.offsetParent && getComputedStyle(e).visibility !== 'hidden';
  const t = document.querySelector('#top .top-t b'); const row = document.querySelector('#top .top-row').getBoundingClientRect();
  const tabs = document.querySelector('#subnav .subnav-tabs'); const r = document.querySelector('#top .top-r');
  const coupes = tabs && vis(tabs) ? [...tabs.querySelectorAll('.stab')].filter((x) => { const a = x.getBoundingClientRect(), z = tabs.getBoundingClientRect(); return a.left < z.left - 1 || a.right > z.right + 1; }).map((x) => x.textContent.trim()) : [];
  return { titre: t && t.textContent, titreCoupe: !!t && (t.scrollWidth > t.clientWidth + 1 || getComputedStyle(t).textOverflow === 'ellipsis' && t.scrollWidth > t.clientWidth),
    actions: [...document.querySelectorAll('#top .top-r > *')].filter(vis).map((e) => e.dataset.key || e.dataset.a || e.className),
    actionsHaut: r ? Math.round(r.getBoundingClientRect().top - row.top) : null, ongletsRognes: coupes,
    debord: document.documentElement.scrollWidth > innerWidth + 1 }; }"""

RAIL = """() => { const vis = (e) => e && e.offsetParent; const txt = (s) => { const e = document.querySelector(s); return vis(e) ? e.textContent.trim() : null; };
  return { camp: txt('#rail .rail-camp-t small'), moi: txt('#rail .rail-moi-t small'),
    table: [...document.querySelectorAll('#rail .rail-perso-t small')].filter(vis).map((e) => e.textContent.trim()),
    portraits: [...document.querySelectorAll('#rail .rail-perso .portrait, #rail .rail-perso [class*="portrait"]')].filter(vis).map((e) => getComputedStyle(e).borderRadius).slice(0, 3) }; }"""


def cartes(pn, cid):
    """Les deux cartes d'essai, publiées à la table, compagnie posée ; toute autre carte est rendue au MJ."""
    gen = json.loads(subprocess.run(['node', '--input-type=module', '-e', GEN, ROOT], capture_output=True, check=True, text=True).stdout)
    B = f'/api/campaigns/{cid}'
    ids = {}
    for k, c in gen.items():
        r = api(pn, 'POST', f'{B}/entries', {'type': 'map', 'title': f'Essai {k}', 'visibility': 'gm', 'data': c['data']})
        assert r['status'] == 201, r
        ids[k] = r['body']['id']
        assert api(pn, 'POST', f"{B}/entries/{ids[k]}/region", {'op': 'settings', 'on': True})['status'] == 200
        assert api(pn, 'POST', f"{B}/entries/{ids[k]}/region", {'op': 'start', 'at': c['party']})['status'] == 200
    for e in api(pn, 'GET', f'{B}/entries?type=map&limit=100')['body']['items']:
        if e['id'] not in ids.values() and e.get('visibility') != 'gm':
            assert api(pn, 'PATCH', f"{B}/entries/{e['id']}", {'visibility': 'gm'})['status'] == 200
    return ids


def publier(pn, cid, ids, k):
    for kk, i in ids.items():
        assert api(pn, 'PATCH', f'/api/campaigns/{cid}/entries/{i}', {'visibility': 'group' if kk == k else 'gm'})['status'] == 200


def heros(p, cid):
    p.evaluate(f"location.hash = '#/c/{cid}'"); settle(p, 600)
    p.reload(); p.wait_for_selector('body.ready', timeout=20000)
    p.wait_for_selector('.couv-heros .couv-fond svg.couv-svg', timeout=15000); settle(p, 600)
    return p.evaluate(HEROS)


@test('premium-finitions : carte héroïque à 56 px par colonne au plus, petite carte entière dans sa grille « non levée », grande région cadrée sur au moins 12 colonnes', real=True)
def t_heros(b):
    cn, pn, cid = open_as(b, 'noah', w=1366, h=900)
    pages = []

    def remy(w=1366, h=900):
        # rémy arrive après la publication (une carte retirée pendant qu'il la regarde n'est pas le sujet ici)
        c, p, _ = open_as(b, 'remy', w=w, h=h)
        manquants = []
        p.on('response', lambda r: manquants.append(r.url) if r.status == 404 else None)
        pages.append(c)
        return p, manquants
    try:
        ids = cartes(pn, cid)
        publier(pn, cid, ids, 'petite')
        pr, manquants = remy()
        m = heros(pr, cid)
        assert m and m['n'] == 6, m
        assert m['px'] <= 57, f'petite carte : {m["px"]} px par colonne (56 au plus)'
        assert m['entiere'], f'petite carte : entière dans le bandeau ({m})'
        assert m['inc'], f'petite carte : la grille « non levée » continue autour ({m})'
        clean(pr); assert not manquants, manquants
        assert_clean(pr, 'remy')
        pages.pop().close()
        publier(pn, cid, ids, 'grande')
        pr, manquants = remy()
        m = heros(pr, cid)
        assert m and m['n'] == 36, m
        assert m['px'] <= 57, f'grande région : {m["px"]} px par colonne (56 au plus)'
        assert m['vis'] >= 11.5, f'grande région : {m["vis"]} colonnes à l’écran (12 au moins)'
        assert not m['inc'], 'grande région : elle couvre le bandeau, rien autour'
        # téléphone : même règle
        pr.set_viewport_size({'width': 390, 'height': 844}); settle(pr, 800)
        m = pr.evaluate(HEROS)
        assert m and m['px'] <= 57, f'téléphone : {m}'
        clean(pr); clean(pn)
        assert not manquants, manquants
        assert_clean(pr, 'remy'); assert_clean(pn, 'noah')
    finally:
        for c in pages:
            c.close()
        cn.close()


@test('premium-finitions : coquille au téléphone (360 : titre entier, deux actions et « … ») et au PC (960 : onglets entiers ; 1366 : « moi » en une ligne, type de campagne, classe et niveau)', real=True)
def t_coquille(b):
    for lang in ('fr', 'en'):
        user = 'remy' if lang == 'fr' else 'sarah'
        c, p, cid = open_as(b, user, w=360, h=780, lang=lang)
        try:
            for ecran in ('', '/fiche', '/wiki', '/compagnie', '/des', '/livre'):
                p.evaluate(f"location.hash = '#/c/{cid}{ecran}'"); settle(p, 900)
                e = p.evaluate(ENTETE)
                assert not e['titreCoupe'], f'{lang} 360 {ecran} : titre coupé ({e})'
                assert not e['debord'], f'{lang} 360 {ecran} : débordement'
                assert len(e['actions']) == 3 and e['actions'][-1] == 'menu', f'{lang} 360 {ecran} : deux actions et « … » ({e["actions"]})'
            # la recherche reste à portée dans « … »
            p.click('#top [data-key="menu"]')
            p.wait_for_selector('.menu-sheet [data-a="palette-open"]', timeout=5000)
            p.keyboard.press('Escape'); settle(p, 300)
            # PC étroit : onglets entiers, actions sur la première ligne
            p.set_viewport_size({'width': 960, 'height': 800}); settle(p, 900)
            for ecran in ('/fiche', '/wiki', ''):
                p.evaluate(f"location.hash = '#/c/{cid}{ecran}'"); settle(p, 900)
                e = p.evaluate(ENTETE)
                assert not e['ongletsRognes'], f'{lang} 960 {ecran} : onglets rognés {e["ongletsRognes"]}'
                assert e['actionsHaut'] is not None and e['actionsHaut'] < 24, f'{lang} 960 {ecran} : actions sur la première ligne ({e})'
                assert not e['debord'], f'{lang} 960 {ecran} : débordement'
            # PC : barre latérale
            p.set_viewport_size({'width': 1366, 'height': 900}); p.evaluate(f"location.hash = '#/c/{cid}'"); settle(p, 1200)
            r = p.evaluate(RAIL)
            pv, ca = ('PV', 'CA') if lang == 'fr' else ('HP', 'AC')
            assert r['moi'] and re.fullmatch(rf'\d+ / \d+ {pv}, {ca} \d+', r['moi']), f'{lang} : carte « moi » ({r})'
            assert r['camp'] in ('West Marches', 'Campagne classique', 'Classic campaign', 'Entre joueurs', 'Between players'), f'{lang} : type de campagne ({r})'
            assert r['table'] and all(re.search(r'\d+$', x) for x in r['table']), f'{lang} : classe et niveau à la table ({r})'
            if lang == 'en':
                assert not any(w in ' '.join([r['moi'], r['camp']] + r['table']) for w in ('PV', 'CA ', 'Campagne', 'Entre joueurs')), r
            clean(p)
            assert_clean(p, user)
        finally:
            c.close()


@test('premium-finitions : réglages, lien direct vers une section (bandeau des PV en haut) : la navigation interne la désigne', real=True)
def t_reglages_section(b):
    c, p, cid = open_as(b, 'remy', w=1366, h=900)
    try:
        for sec in ('apparence', 'notifications'):
            p.evaluate(f"location.hash = '#/c/{cid}/settings/{sec}'")
            p.wait_for_selector(f'#ou-s-{sec}', timeout=10000); settle(p, 1600)
            haut = p.evaluate(f"Math.round(document.getElementById('ou-s-{sec}').getBoundingClientRect().top)")
            assert haut < 260, f'{sec} : section amenée en haut ({haut} px)'
            cur = p.evaluate("[...document.querySelectorAll('.ou-subnav .ou-navi[aria-current=\"true\"]')].map((e) => e.dataset.id)")
            assert cur == [sec], f'{sec} : navigation interne sur {cur}'
        clean(p)
        assert_clean(p, 'remy')
    finally:
        c.close()

# -*- coding: utf-8 -*-
"""4.0 (chantier finitions-c) : défauts relevés après les apparences.
- Titre de page au téléphone (390 px) : un nom de 30 caractères passe à la ligne entre ses mots (ou à son trait d'union),
  aucun mot n'est coupé, dans les cinq apparences, de jour et de nuit (taille fluide selon la chasse de la police de titre).
- Portrait généré : son fond et son filet lisent la couleur du joueur (variables posées sur le portrait).
- Champ de recherche : le texte saisi commence après la loupe.
- --on-solid : l'encre des états pleins est celle du rôle --sur-etat (contrôlé), dans chaque apparence."""
from lib import test, new_page, login, settle, set_prefs, go, no_overflow, assert_clean, shot

APPS = ['topo', 'taille-douce', 'codex', 'enseigne', 'carnet']
NOM = 'Bartholomew Fizzlewick-Ombrage'


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


MESURE = """() => {
  const h = document.querySelector('.fd-fiche-h h1'); const t = h.firstChild; const coupes = []; let i = 0;
  // un « mot » s'arrête aux espaces et après un trait d'union (coupure permise) ; un mot sur deux lignes est coupé
  for (const w of t.data.split(/(\\s+|(?<=-))/)) {
    if (w && w.trim()) { const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + w.length);
      if (new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1) coupes.push(w); }
    i += (w || '').length;
  }
  const pt = document.querySelector('.fd-fiche-h .pt-gen'); const cs = getComputedStyle(pt);
  const root = getComputedStyle(document.documentElement);
  return { coupes, taille: parseFloat(getComputedStyle(h).fontSize), deborde: h.scrollWidth > h.clientWidth + 1,
    fond: cs.getPropertyValue('--portrait-fond').trim(), trait: cs.getPropertyValue('--portrait-trait').trim(), teinte: cs.getPropertyValue('--pt-teinte').trim(),
    peint: cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.backgroundImage !== 'none',
    onSolid: root.getPropertyValue('--on-solid').trim(), surEtat: root.getPropertyValue('--sur-etat').trim() };
}"""


@test('finitions-c : titre de page à 390 px avec un nom de 30 caractères, portrait à la couleur du joueur, dans les cinq apparences', real=True)
def t_titre_portrait(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    p.errors.clear()
    cid = p.evaluate("location.hash.split('/')[2]")
    chars = api(p, 'GET', f'/api/campaigns/{cid}/characters')['body']
    lst = chars.get('items', chars) if isinstance(chars, dict) else chars
    ch = next(c for c in lst if c['name'].startswith('Tobin'))
    assert len(NOM) == 30
    assert api(p, 'PATCH', f"/api/campaigns/{cid}/characters/{ch['id']}", {'name': NOM})['status'] == 200
    vus = {}
    for app in APPS:
        for mode in ('jour', 'nuit'):
            set_prefs(p, look={'jour': app, 'nuit': app, 'mode': mode, 'matiere': 2})
            go(p, f"#/c/{cid}/perso/{ch['id']}")
            p.wait_for_selector('.fd-fiche-h h1')
            p.wait_for_function("(a) => document.documentElement.dataset.apparence === a && document.fonts.status === 'loaded'", arg=app, timeout=10000)
            # la feuille de personnalité de l'apparence est chargée (le portrait y lit ses variables)
            p.wait_for_function("(a) => [...document.styleSheets].some((s) => (s.href || '').includes('apparence-' + a + '-perso'))", arg=app, timeout=10000)
            settle(p, 400)
            m = p.evaluate(MESURE)
            vus[f'{app}@{mode}'] = m
            assert not m['coupes'], f"{app} {mode} : mot coupé {m['coupes']} ({m['taille']} px)"
            assert not m['deborde'], f'{app} {mode} : le titre déborde'
            assert m['taille'] >= 19, f"{app} {mode} : titre trop petit ({m['taille']} px)"
            # portrait : le fond (ou le filet) suit la teinte du joueur, valeur calculée et peinte
            assert m['teinte'] and m['fond'] and m['trait'], f'{app} {mode} : variables du portrait vides {m}'
            assert m['peint'], f'{app} {mode} : portrait sans fond'
            assert m['onSolid'] == m['surEtat'], f'{app} {mode} : --on-solid = --sur-etat ({m})'
            no_overflow(p, f'fiche {app} {mode}')
            if mode == 'jour':
                shot(p, f'finitions_c_titre_{app}')
    # Topo (par défaut) : le fond du portrait est bien la teinte du joueur mêlée à la surface (le défaut : vide)
    assert 'color-mix' in vus['topo@jour']['fond'] or vus['topo@jour']['fond'].startswith('oklab'), vus['topo@jour']
    api(p, 'PATCH', f"/api/campaigns/{cid}/characters/{ch['id']}", {'name': ch['name']})
    set_prefs(p, look={'jour': 'topo', 'nuit': 'topo', 'mode': 'jour'})
    assert_clean(p, 'titres et portraits')
    ctx.close()


@test('finitions-c : le texte d\'un champ de recherche commence après sa loupe (wiki, règles, aide), dans chaque apparence', real=True)
def t_recherche(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    p.errors.clear()
    cid = p.evaluate("location.hash.split('/')[2]")
    for app in APPS:
        set_prefs(p, look={'jour': app, 'nuit': app, 'mode': 'jour'})
        for h, sel in ((f'#/c/{cid}/wiki', '#wk-q'), (f'#/c/{cid}/regles', '#ou-srd-q'), (f'#/c/{cid}/aide', '#aide-q')):
            go(p, h)
            p.wait_for_selector(sel, timeout=10000)
            p.fill(sel, 'Wagon')
            r = p.evaluate("""(s) => { const i = document.querySelector(s); const ic = i.parentElement.querySelector(':scope > .ic');
              const cs = getComputedStyle(i); const ir = i.getBoundingClientRect(), cr = ic.getBoundingClientRect();
              return { icone: cr.right, texte: ir.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft) }; }""", sel)
            assert r['texte'] >= r['icone'] + 4, f"{app} {sel} : le texte ({r['texte']}) passe sous la loupe ({r['icone']})"
        if app == 'topo':
            p.locator('.aide-search').first.screenshot(path=__import__('lib').SHOTS + '/finitions_c_recherche.png')
    set_prefs(p, look={'jour': 'topo', 'nuit': 'topo', 'mode': 'jour'})
    assert_clean(p, 'recherche')
    ctx.close()


@test('finitions-c : Taille-douce et Codex ont leurs propres crans de matière et aides dans les réglages, et chaque cran change la page', real=True)
def t_reglages_td_codex(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'remy')
    p.errors.clear()
    cid = p.evaluate("location.hash.split('/')[2]")
    attendu = {'taille-douce': ('Hachures', 'Ombres gravées', 'capitales gravées'), 'codex': ('Rubriques', 'Lettrines', 'pied de mouche')}
    for app, (c1, c2, ecr) in attendu.items():
        set_prefs(p, look={'jour': app, 'nuit': app, 'mode': 'jour', 'matiere': 2})
        go(p, f'#/c/{cid}/settings/apparence')
        p.wait_for_selector('.ap-apercus', timeout=10000)
        settle(p, 300)
        assert p.inner_text('.seg label:has(> input[name="look-matiere"][value="1"])').strip() == c1
        assert p.inner_text('.seg label:has(> input[name="look-matiere"][value="2"])').strip() == c2
        textes = p.evaluate("() => [...document.querySelectorAll('.hint, label.check small')].map((h) => h.textContent).join(' ')")
        assert 'balisage' not in textes.lower() and 'courbes' not in textes.lower(), textes
        assert ecr in p.inner_text('label.check:has(input[data-k="ecritures"]) small')
        shot(p, f'finitions_c_reglages_{app}')
    # Taille-douce : l'ombre hachurée à partir de la matière 2, la bande hachurée de l'en-tête en matière 3 ; écritures sobres : capitales droites
    go(p, f'#/c/{cid}/wiki')
    p.wait_for_selector('.view-h h1')
    for m, ombre, bande in ((1, False, False), (2, True, False), (3, True, True)):
        set_prefs(p, look={'jour': 'taille-douce', 'nuit': 'taille-douce', 'mode': 'jour', 'matiere': m})
        p.wait_for_function("(m) => document.documentElement.dataset.matiere === String(m)", arg=m)
        settle(p, 300)
        r = p.evaluate("""() => ({ ombre: getComputedStyle(document.documentElement).getPropertyValue('--heros-ombre-motif').trim(),
          bande: getComputedStyle(document.querySelector('.view-h'), '::after').content })""")
        assert (r['ombre'] not in ('', 'none')) == ombre, (m, r)
        assert (r['bande'] not in ('none', 'normal')) == bande, (m, r)
    set_prefs(p, look={'jour': 'taille-douce', 'nuit': 'taille-douce', 'mode': 'jour', 'matiere': 2, 'ecritures': False})
    settle(p, 300)
    assert p.evaluate("getComputedStyle(document.querySelector('.view-h h1')).fontVariationSettings") == 'normal'
    # Codex : la réglure de l'en-tête en matière 3 seulement
    for m, bande in ((2, False), (3, True)):
        set_prefs(p, look={'jour': 'codex', 'nuit': 'codex', 'mode': 'jour', 'matiere': m})
        p.wait_for_function("(m) => document.documentElement.dataset.matiere === String(m) && document.documentElement.dataset.apparence === 'codex'", arg=m)
        settle(p, 300)
        c = p.evaluate("getComputedStyle(document.querySelector('.view-h'), '::after').content")
        assert (c not in ('none', 'normal')) == bande, (m, c)
    shot(p, 'finitions_c_codex_matiere3')
    set_prefs(p, look={'jour': 'topo', 'nuit': 'topo', 'mode': 'jour'})
    assert_clean(p, 'réglages Taille-douce et Codex')
    ctx.close()

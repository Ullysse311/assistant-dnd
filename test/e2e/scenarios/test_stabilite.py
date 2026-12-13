# -*- coding: utf-8 -*-
"""4.0 (stabilité) : un rechargement ne fait pas sauter la page. L'attente du démarrage (#amorce) est posée à côté de la
coquille, cachée jusqu'à son premier dessin (aucune de ses boîtes ne glisse quand la barre latérale ou l'en-tête
arrivent), et le premier écran de la visite attend ses données (au plus 1,5 s) pour se dessiner d'un coup : pas de
squelette de la carte d'accueil remplacé par une carte bien plus haute, ni de bandeau du personnage qui pousse l'écran.
Mesure : décalages de mise en page (layout-shift, fenêtres de session comme web-vitals) au rechargement, < 0,1."""
import re
from lib import test, new_page, login, settle

# relevé posé avant tout script de la page : décalages hors geste, et squelettes apparus dans l'écran
SONDE = r"""
window.__cls = []; window.__squelettes = 0;
new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls.push([e.startTime, e.value,
  (e.sources || []).map((s) => (s.node && (s.node.id || s.node.className || s.node.nodeName)) || '?').join(' | ')]); })
  .observe({ type: 'layout-shift', buffered: true });
document.addEventListener('DOMContentLoaded', () => {
  const v = document.getElementById('view');
  if (v) new MutationObserver(() => { if (v.querySelector('.couv-attente, .lazy-wait')) window.__squelettes++; }).observe(v, { childList: true, subtree: true });
});
"""
# plus grande fenêtre de session (1 s sans décalage la ferme, 5 s au plus), comme la mesure CLS de web-vitals
CLS = r"""() => { let best = 0, cur = 0, start = null, last = null;
  for (const [t, v] of window.__cls.slice().sort((a, b) => a[0] - b[0])) {
    if (start === null || t - last > 1000 || t - start > 5000) { cur = 0; start = t; }
    cur += v; last = t; best = Math.max(best, cur); }
  return { cls: best, detail: window.__cls.filter((x) => x[1] > 0.01).slice(0, 4) }; }"""


def entrer(b, user, w, lang, query=''):
    ctx, p = new_page(b, w=w, h=844 if w < 600 else 900, real=True, lang=lang, touch=w < 600, query=query)
    login(p, user)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> nth=0')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    settle(p, 400)
    p.add_init_script(SONDE)
    return ctx, p, p.evaluate("location.hash.split('/')[2]")


def recharger(p, h):
    p.evaluate(f"location.hash = {h!r}")
    settle(p, 500)
    p.reload()
    p.wait_for_selector('body.ready', timeout=20000)
    p.wait_for_timeout(2500)
    return p.evaluate(CLS)


@test('stabilité : rechargement de Ce soir, de la fiche et des réglages sans saut de mise en page (téléphone FR, PC EN)', real=True)
def t_rechargement(b):
    for user, w, lang in (('remy', 390, 'fr'), ('remy', 1366, 'en'), ('noah', 1366, 'fr')):
        ctx, p, cid = entrer(b, user, w, lang)
        for ecran in ('', '/fiche', '/settings'):
            m = recharger(p, f'#/c/{cid}{ecran}')
            assert m['cls'] < 0.1, (user, w, ecran or 'Ce soir', round(m['cls'], 3), m['detail'])
            # l'attente du démarrage est partie et la coquille est visible
            assert p.evaluate("!document.getElementById('amorce') && !document.getElementById('app').hasAttribute('data-amorce')")
            if not ecran:
                # le premier écran s'est dessiné avec ses données : aucun squelette de la carte d'accueil
                assert p.evaluate('window.__squelettes') == 0, (user, w, 'squelette affiché au premier dessin')
                assert p.locator('.couv h1').count() == 1
        ctx.close()


@test('stabilité : données du premier écran très lentes — l’écran se dessine au plus tard après le plafond, squelette puis données', real=True)
def t_plafond(b):
    # sans service worker : sinon il fait lui-même la requête et la retenue plus bas ne passerait pas par page.route
    ctx, p, cid = entrer(b, 'remy', 1366, 'fr', query='?nosw=1')
    p.evaluate(f"location.hash = '#/c/{cid}'")
    settle(p, 500)
    retenues = []
    COUV = re.compile(r'.*/api/campaigns/[^/]+/couverture(\?.*)?$')
    p.route(COUV, lambda r: retenues.append(r))
    p.reload(wait_until='commit')
    t0 = p.evaluate('performance.now()')
    # la réponse de l'accueil est retenue : le premier écran n'attend pas plus que le plafond (1,5 s), avec son squelette
    p.wait_for_selector('#view .couv-attente', timeout=6000)
    t1 = p.evaluate('performance.now()')
    assert t1 < 4000, ('premier écran trop tard', t0, t1)
    assert p.evaluate("!document.getElementById('amorce')")
    assert p.locator('body.ready').count() == 1
    for r in retenues:
        r.continue_()
    p.unroute(COUV)
    p.wait_for_selector('.couv-heros:not(.couv-heros-attente) .couv-next:not(.couv-attente)', timeout=15000)
    ctx.close()
